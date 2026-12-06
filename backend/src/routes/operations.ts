import { Router } from 'express'

import type { AccessAuth } from '../auth/accessContext'
import { assertCampusAccess } from '../auth/accessContext'
import { prisma } from '../prisma'
import { HttpError } from '../utils/httpError'
import { requireAuth, requirePermission } from '../middleware/auth'
import { validate } from '../middleware/validate'
import {
  runFlowOperation,
  updateAssetWithVersion,
  type FlowTx as TxOps,
} from './operations/_shared'
import {
  CheckOutSchema,
  AssignSchema,
  CancelAssignSchema,
  PickUpSchema,
  LendSchema,
  ReturnSchema,
  RepairSchema,
  RetireSchema,
  ConfirmSignatureSchema,
  ManualRecordSchema,
  ResetSignatureSchema,
} from './operations.schemas'

import { AssetStatus, AssetRecordAction, RepairResult } from '@prisma/client'
import { isSignTokenRequired, signRecordToken, verifyRecordToken } from '../utils/signToken'

function toInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n)) return Math.trunc(n)
  }
  return null
}

function badRequest(message: string, details?: unknown): never {
  throw { statusCode: 400, message, details }
}

function badNotFound(message: string): never {
  throw { statusCode: 404, message }
}

async function getConfigBoolean(key: string, defaultValue: boolean) {
  const cfg = await prisma.systemConfig.findUnique({ where: { configKey: key } })
  if (!cfg) return defaultValue
  return cfg.configValue === 'true' || cfg.configValue === '1'
}

function toBoolean(value: unknown): boolean {
  if (value === true) return true
  if (value === false) return false
  if (value === 'true') return true
  if (value === '1') return true
  return false
}

/** 一人一机冲突校验：当配置启用时，给某人重新分配/借出资产前确认其名下没有占用资产 */
async function assertNoOnePersonOneDeviceConflict(userName: string) {
  const enabled = await getConfigBoolean('one_person_one_device', false)
  if (!enabled) return
  const conflicts = await prisma.asset.findMany({
    where: {
      currentUserName: userName,
      status: {
        in: [
          AssetStatus.in_use,
          AssetStatus.waiting_pickup,
          AssetStatus.pending_confirmation,
          AssetStatus.borrowed,
          AssetStatus.in_repair,
        ],
      },
    },
    select: { id: true, assetCode: true, status: true },
  })
  if (conflicts.length > 0) {
    throw {
      statusCode: 409,
      message: 'One person one device conflict',
      code: 'ONE_PERSON_ONE_DEVICE_CONFLICT',
      details: { conflicts },
    }
  }
}

/** 7 个简单流转端点的日志动作名集中处。其他端点（transfer/repair 等）日志在各自 handler 内声明 */
const FLOW_LOG_ACTIONS = {
  check_out: '出库（直接领用）',
  assign: '分配（待领用）',
  cancel_assign: '取消分配',
  pick_up: '确认领用',
  lend: '借出',
  return: '归还',
  retire: '报废',
} as const

async function getUnassignedDepartmentIdForCampus(tx: TxOps, campusId: number) {
  const dept = await tx.department.findFirst({
    where: { name: '未分配', campusId, parentId: null },
  })
  if (!dept) badRequest(`缺少园区「未分配」部门（campusId=${campusId}）`)
  return dept.id
}

async function assertDeptCampus(tx: TxOps, access: AccessAuth, departmentId: number) {
  const d = await tx.department.findUnique({ where: { id: departmentId }, select: { campusId: true } })
  if (!d) badRequest('部门不存在')
  assertCampusAccess(access, d.campusId)
}

async function assertEmployeeAccess(tx: TxOps, access: AccessAuth, employeeId: number, departmentId?: number) {
  const e = await tx.employee.findUnique({ where: { id: employeeId }, select: { campusId: true, status: true } })
  if (!e) badRequest('员工不存在')
  if (e.status !== 'active') badRequest('该员工已离职，请选择其他员工或重新激活')
  assertCampusAccess(access, e.campusId)
  if (departmentId !== undefined) {
    const d = await tx.department.findUnique({ where: { id: departmentId }, select: { campusId: true } })
    if (d && d.campusId !== e.campusId) badRequest('员工所属园区与目标部门园区不一致')
  }
}

async function getActiveDeptCampusId(tx: TxOps, departmentId: number) {
  const d = await tx.department.findUnique({
    where: { id: departmentId },
    select: { campusId: true, isActive: true, campus: { select: { isActive: true } } },
  })
  if (!d || !d.isActive || !d.campus.isActive) badRequest('目标部门不存在或已停用')
  return d.campusId
}

async function createCrossCampusTransferNotifications(
  tx: TxOps,
  params: {
    assetId: number
    assetCode: string
    recordId: number
    fromCampusId: number
    toCampusId: number
    senderId: number
    message: string
  },
) {
  if (params.fromCampusId === params.toCampusId) return 0

  const recipients = await tx.user.findMany({
    where: {
      isActive: true,
      NOT: { id: params.senderId },
      accessRole: {
        OR: [
          { bypassAll: true },
          {
            permissions: { some: { key: 'operations.execute' } },
            OR: [
              { campusesAll: true },
              { campuses: { some: { campusId: params.toCampusId } } },
            ],
          },
        ],
      },
    },
    select: { id: true },
  })

  if (!recipients.length) return 0
  await tx.assetTransferNotification.createMany({
    data: recipients.map((u) => ({
      assetId: params.assetId,
      recordId: params.recordId,
      fromCampusId: params.fromCampusId,
      toCampusId: params.toCampusId,
      senderId: params.senderId,
      recipientId: u.id,
      message: params.message,
    })),
  })
  return recipients.length
}

export const operationsRouter = Router()

operationsRouter.post('/check-out', requireAuth, requirePermission('operations.execute'), validate({ body: CheckOutSchema }), async (req, res) => {
  const body = req.body as any
  const userName = body.userName.trim()
  const departmentId = body.departmentId
  const employeeId = typeof body.employeeId === 'number' ? body.employeeId : null
  const ignoreConflict = toBoolean(body.ignoreConflict)

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.check_out,
    recordAction: AssetRecordAction.check_out,
    preflight: ignoreConflict ? undefined : () => assertNoOnePersonOneDeviceConflict(userName),
    async mutate(asset, tx, { access }) {
      if (asset.status !== AssetStatus.in_stock) badRequest('Asset must be in_stock for check-out')
      await assertDeptCampus(tx, access, departmentId)
      if (employeeId !== null) await assertEmployeeAccess(tx, access, employeeId, departmentId)
      return {
        updateData: { status: AssetStatus.pending_confirmation, currentUserName: userName, currentEmployeeId: employeeId, departmentId },
        expectedStatus: AssetStatus.in_stock,
        recordData: {
          userName,
          employeeId,
          departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
      }
    },
  })
})

operationsRouter.post('/assign', requireAuth, requirePermission('operations.execute'), validate({ body: AssignSchema }), async (req, res) => {
  const body = req.body as any
  const departmentId = body.departmentId
  const employeeId = typeof body.employeeId === 'number' ? body.employeeId : null

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.assign,
    recordAction: AssetRecordAction.assign,
    async mutate(asset, tx, { access }) {
      if (asset.status !== AssetStatus.in_stock) badRequest('Asset must be in_stock for assign')
      await assertDeptCampus(tx, access, departmentId)
      if (employeeId !== null) await assertEmployeeAccess(tx, access, employeeId, departmentId)
      return {
        updateData: { status: AssetStatus.waiting_pickup, currentUserName: body.userName, currentEmployeeId: employeeId, departmentId },
        expectedStatus: AssetStatus.in_stock,
        recordData: {
          userName: body.userName,
          employeeId,
          departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
      }
    },
  })
})

operationsRouter.post('/cancel-assign', requireAuth, requirePermission('operations.execute'), validate({ body: CancelAssignSchema }), async (req, res) => {
  const body = req.body as any

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.cancel_assign,
    recordAction: AssetRecordAction.cancel_assign,
    async mutate(asset, tx) {
      if (asset.status !== AssetStatus.waiting_pickup) badRequest('Asset must be waiting_pickup for cancel-assign')
      const unassignedDepartmentId = await getUnassignedDepartmentIdForCampus(tx, asset.department.campusId)
      return {
        updateData: { status: AssetStatus.in_stock, currentUserName: '', currentEmployeeId: null, departmentId: unassignedDepartmentId },
        expectedStatus: AssetStatus.waiting_pickup,
        recordData: {
          userName: asset.currentUserName,
          employeeId: asset.currentEmployeeId,
          departmentId: asset.departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
      }
    },
  })
})

operationsRouter.post('/pick-up', requireAuth, requirePermission('operations.execute'), validate({ body: PickUpSchema }), async (req, res) => {
  const body = req.body as any

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.pick_up,
    recordAction: AssetRecordAction.pick_up,
    async mutate(asset) {
      if (asset.status !== AssetStatus.waiting_pickup) badRequest('Asset must be waiting_pickup for pick-up')
      return {
        updateData: { status: AssetStatus.pending_confirmation },
        expectedStatus: AssetStatus.waiting_pickup,
        recordData: {
          userName: asset.currentUserName,
          employeeId: asset.currentEmployeeId,
          departmentId: asset.departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
      }
    },
  })
})

operationsRouter.post('/lend', requireAuth, requirePermission('operations.execute'), validate({ body: LendSchema }), async (req, res) => {
  const body = req.body as any
  const userName = body.userName.trim()
  const departmentId = body.departmentId
  const employeeId = typeof body.employeeId === 'number' ? body.employeeId : null
  const ignoreConflict = toBoolean(body.ignoreConflict)

  const expectedReturnDate = new Date(body.expectedReturnDate as string)
  if (Number.isNaN(expectedReturnDate.getTime())) badRequest('expectedReturnDate is invalid')

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.lend,
    recordAction: AssetRecordAction.lend,
    preflight: ignoreConflict ? undefined : () => assertNoOnePersonOneDeviceConflict(userName),
    async mutate(asset, tx, { access }) {
      if (asset.status !== AssetStatus.in_stock) badRequest('Asset must be in_stock for lend')
      await assertDeptCampus(tx, access, departmentId)
      if (employeeId !== null) await assertEmployeeAccess(tx, access, employeeId, departmentId)
      return {
        updateData: { status: AssetStatus.pending_confirmation, currentUserName: userName, currentEmployeeId: employeeId, departmentId },
        expectedStatus: AssetStatus.in_stock,
        recordData: {
          userName,
          employeeId,
          departmentId,
          expectedReturnDate,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
        logDetail: { from: asset.status, to: AssetStatus.pending_confirmation, expectedReturnDate },
      }
    },
  })
})

operationsRouter.post('/return', requireAuth, requirePermission('operations.execute'), validate({ body: ReturnSchema }), async (req, res) => {
  const body = req.body as any
  // 归还后设备状态：默认回到在库，可按实机状况直接转入维修中或报废
  const targetStatus: AssetStatus = body.targetStatus ?? AssetStatus.in_stock
  const faultDescription = typeof body.faultDescription === 'string' ? body.faultDescription.trim() : ''
  const repairVendor = typeof body.repairVendor === 'string' ? body.repairVendor.trim() : ''
  const userRemark = typeof body.remark === 'string' ? body.remark.trim() : ''

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.return,
    recordAction: AssetRecordAction.return,
    async mutate(asset, tx, { now }) {
      if (asset.status !== AssetStatus.in_use && asset.status !== AssetStatus.borrowed) {
        badRequest('Asset must be in_use or borrowed for return')
      }
      if (targetStatus === AssetStatus.in_repair && !faultDescription) {
        badRequest('归还后状态选择「维修中」时必须填写故障描述')
      }

      const unassignedDepartmentId = await getUnassignedDepartmentIdForCampus(tx, asset.department.campusId)

      if (targetStatus === AssetStatus.in_repair) {
        // 归还即送修：同事务补一条维修记录，否则后续「维修完成」找不到本次维修
        await tx.repairRecord.create({
          data: {
            assetId: asset.id,
            faultDescription,
            repairVendor: repairVendor || '待定',
            repairCost: 0,
            repairResult: RepairResult.fixed,
            startDate: now,
            endDate: now,
            remark: userRemark || undefined,
          },
        })
      }

      // 维修中保留原部门归属（便于按部门追溯在修设备），其余状态回到园区「未分配」
      const nextDepartmentId =
        targetStatus === AssetStatus.in_repair ? asset.departmentId : unassignedDepartmentId
      const statusNote =
        targetStatus === AssetStatus.in_repair
          ? '归还后状态：维修中'
          : targetStatus === AssetStatus.retired
            ? '归还后状态：已报废'
            : ''

      return {
        updateData: {
          status: targetStatus,
          currentUserName: '',
          currentEmployeeId: null,
          departmentId: nextDepartmentId,
        },
        expectedStatus: [AssetStatus.in_use, AssetStatus.borrowed],
        recordData: {
          userName: asset.currentUserName,
          employeeId: asset.currentEmployeeId,
          departmentId: asset.departmentId,
          remark: [userRemark, statusNote].filter(Boolean).join('；') || undefined,
          faultDescription: faultDescription || undefined,
        },
        logDetail: {
          from: asset.status,
          to: targetStatus,
          remark: userRemark || undefined,
          faultDescription: faultDescription || undefined,
          repairVendor: targetStatus === AssetStatus.in_repair ? repairVendor || '待定' : undefined,
        },
      }
    },
  })
})

operationsRouter.post('/transfer', requireAuth, requirePermission('operations.execute'), async (req, res) => {
  const access = req.access!
  const authUser = req.auth!
  const body = req.body as any
  if (typeof body.requestId !== 'string') badRequest('requestId is required')
  const assetId = toInt(body.assetId)
  if (!assetId) badRequest('assetId is required')
  if (typeof body.userName !== 'string' || body.userName.trim() === '') badRequest('userName is required')
  const departmentId = toInt(body.departmentId)
  if (!departmentId) badRequest('departmentId is required')
  const employeeId = typeof body.employeeId === 'number' ? body.employeeId : null

  const exist = await prisma.assetRecord.findUnique({ where: { requestId: body.requestId } })
  if (exist) return res.json({ alreadyProcessed: true, assetRecord: exist })

  const now = new Date()

  const result = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({
      where: { id: assetId },
      include: { department: { select: { campusId: true } } },
    })
    if (!asset) badNotFound('Asset not found')
    if (asset.status !== AssetStatus.in_use) badRequest('Asset must be in_use for transfer')
    const fromCampusId = asset.department.campusId
    assertCampusAccess(access, fromCampusId)
    const toCampusId = await getActiveDeptCampusId(tx, departmentId)
    if (employeeId !== null) await assertEmployeeAccess(tx, access, employeeId, departmentId)

    await updateAssetWithVersion(
      tx,
      asset,
      {
        status: AssetStatus.pending_confirmation,
        // 签字确认前仍显示原使用人/部门；确认后更新为目标人/部门
        currentUserName: asset.currentUserName,
        departmentId: asset.departmentId,
      },
      AssetStatus.in_use,
    )

    const assetRecord = await tx.assetRecord.create({
      data: {
        assetId,
        action: AssetRecordAction.transfer,
        userName: body.userName,
        employeeId: employeeId ?? undefined,
        departmentId,
        actionDate: now,
        expectedReturnDate: undefined,
        proofImage: undefined,
        remark: typeof body.remark === 'string' ? body.remark : undefined,
        operatorId: authUser.id,
        requestId: body.requestId,
      },
    })

    // 将选定的 employeeId 存入 OperationLog.detail，confirm-signature 时取用
    const notificationCount = await createCrossCampusTransferNotifications(tx, {
      assetId,
      assetCode: asset.assetCode,
      recordId: assetRecord.id,
      fromCampusId,
      toCampusId,
      senderId: authUser.id,
      message: `资产 ${asset.assetCode} 已跨园区调拨，请接收园区管理员关注并处理`,
    })

    await tx.operationLog.create({
      data: {
        operatorId: authUser.id,
        action: '调拨',
        targetType: 'Asset',
        targetId: assetId,
        detail: {
          fromUser: asset.currentUserName,
          // 记录原使用人的 employeeId，撤销调拨时一并恢复，
          // 否则会出现「姓名是 A、currentEmployeeId 指向 B」的不一致。
          fromEmployeeId: asset.currentEmployeeId,
          toUser: body.userName,
          toEmployeeId: typeof body.employeeId === 'number' ? body.employeeId : null,
          fromDept: asset.departmentId,
          toDept: departmentId,
          pendingSignature: true,
          notificationCount,
        },
        ipAddress: req.ip ?? 'unknown',
      },
    })

    return { assetId, assetRecord }
  })

  res.json(result)
})

operationsRouter.post('/stock-transfer', requireAuth, requirePermission('operations.execute'), async (req, res) => {
  const access = req.access!
  const authUser = req.auth!
  const body = req.body as any
  if (typeof body.requestId !== 'string') badRequest('requestId is required')
  const assetId = toInt(body.assetId)
  if (!assetId) badRequest('assetId is required')
  const departmentId = toInt(body.departmentId)
  if (!departmentId) badRequest('departmentId is required')

  const exist = await prisma.assetRecord.findUnique({ where: { requestId: body.requestId } })
  if (exist) return res.json({ alreadyProcessed: true, assetRecord: exist })

  const now = new Date()

  const result = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({
      where: { id: assetId },
      include: { department: { select: { campusId: true } } },
    })
    if (!asset) badNotFound('Asset not found')
    if (asset.status !== AssetStatus.in_stock) badRequest('Asset must be in_stock for stock-transfer')
    const fromCampusId = asset.department.campusId
    assertCampusAccess(access, fromCampusId)
    const toCampusId = await getActiveDeptCampusId(tx, departmentId)
    if (asset.departmentId === departmentId) badRequest('目标部门与当前部门一致，无需调拨')

    await updateAssetWithVersion(
      tx,
      asset,
      { status: AssetStatus.in_stock, currentUserName: '', currentEmployeeId: null, departmentId },
      AssetStatus.in_stock,
    )

    const assetRecord = await tx.assetRecord.create({
      data: {
        assetId,
        action: AssetRecordAction.transfer,
        userName: '',
        departmentId,
        actionDate: now,
        expectedReturnDate: undefined,
        proofImage: undefined,
        remark: typeof body.remark === 'string' ? body.remark : undefined,
        operatorId: authUser.id,
        requestId: body.requestId,
      },
    })

    const notificationCount = await createCrossCampusTransferNotifications(tx, {
      assetId,
      assetCode: asset.assetCode,
      recordId: assetRecord.id,
      fromCampusId,
      toCampusId,
      senderId: authUser.id,
      message: `在库资产 ${asset.assetCode} 已跨园区调拨，请接收园区管理员关注并处理`,
    })

    await tx.operationLog.create({
      data: {
        operatorId: authUser.id,
        action: '在库调拨',
        targetType: 'Asset',
        targetId: assetId,
        detail: {
          fromStatus: asset.status,
          toStatus: AssetStatus.in_stock,
          fromUser: asset.currentUserName,
          fromEmployeeId: asset.currentEmployeeId,
          fromDept: asset.departmentId,
          toDept: departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
          notificationCount,
        },
        ipAddress: req.ip ?? 'unknown',
      },
    })

    return { assetId, assetRecord }
  })

  res.json(result)
})

operationsRouter.post('/repair', requireAuth, requirePermission('operations.execute'), validate({ body: RepairSchema }), async (req, res) => {
  const body = req.body as any
  const faultDescription = body.faultDescription.trim()
  const repairVendor = body.repairVendor.trim()

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: '送修',
    recordAction: AssetRecordAction.repair,
    async mutate(asset, tx, { now }) {
      if (asset.status === AssetStatus.retired) badRequest('已报废资产不能送修')
      if (asset.status === AssetStatus.in_repair) badRequest('资产已在维修中，请使用「维修完成」')
      // 待领用 / 待签字确认是未完成的流转中间态，直接送修会让签字记录永远悬空，
      // 必须先走完（或撤销）当前流程再送修。
      if (
        asset.status === AssetStatus.waiting_pickup ||
        asset.status === AssetStatus.pending_confirmation
      ) {
        badRequest('资产处于待领用 / 待签字确认流程中，请先完成或撤销该流程后再送修')
      }

      const repair = await tx.repairRecord.create({
        data: {
          assetId: asset.id,
          faultDescription,
          repairVendor,
          repairCost: 0,
          repairResult: RepairResult.fixed,
          startDate: now,
          endDate: now,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
      })

      return {
        updateData: { status: AssetStatus.in_repair },
        // 并发保护：状态在此期间被他人改动时返回 409，而不是静默覆盖
        expectedStatus: [
          AssetStatus.in_stock,
          AssetStatus.in_use,
          AssetStatus.borrowed,
        ],
        recordData: {
          userName: asset.currentUserName,
          employeeId: asset.currentEmployeeId,
          departmentId: asset.departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
          // 故障描述落到流转记录，资产详情时间线可直接展示
          faultDescription,
        },
        logDetail: {
          from: asset.status,
          to: AssetStatus.in_repair,
          faultDescription,
          repairId: repair.id,
        },
      }
    },
  })
})

operationsRouter.post('/repair-done', requireAuth, requirePermission('operations.execute'), async (req, res) => {
  const access = req.access!
  const authUser = req.auth!
  const body = req.body as any
  if (typeof body.requestId !== 'string') badRequest('requestId is required')
  const assetId = toInt(body.assetId)
  if (!assetId) badRequest('assetId is required')

  if (body.repairResult !== 'fixed' && body.repairResult !== 'unfixable') badRequest('repairResult must be fixed/unfixable')
  const repairResult = body.repairResult as RepairResult

  const repairCost = typeof body.repairCost === 'number' ? body.repairCost : Number(body.repairCost)
  if (!Number.isFinite(repairCost)) badRequest('repairCost is required')

  const exist = await prisma.assetRecord.findUnique({ where: { requestId: body.requestId } })
  if (exist) return res.json({ alreadyProcessed: true, assetRecord: exist })

  const now = new Date()

  const result = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({
      where: { id: assetId },
      include: { department: { select: { campusId: true } } },
    })
    if (!asset) badNotFound('Asset not found')
    if (asset.status !== AssetStatus.in_repair) badRequest('Asset must be in_repair for repair-done')
    assertCampusAccess(access, asset.department.campusId)

    const repair = await tx.repairRecord.findFirst({
      where: { assetId },
      // startDate 可能同毫秒（归还转维修与送修），加 id 兜底保证总是取最新一条
      orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    })
    if (!repair) badRequest('RepairRecord not found for this asset')

    await tx.repairRecord.update({
      where: { id: repair.id },
      data: {
        repairCost,
        repairResult,
        endDate: now,
        remark: typeof body.remark === 'string' ? body.remark : undefined,
      },
    })

    const toStatus = repairResult === RepairResult.fixed ? AssetStatus.in_stock : AssetStatus.retired

    const unassignedDepartmentId = await getUnassignedDepartmentIdForCampus(tx, asset.department.campusId)

    await updateAssetWithVersion(
      tx,
      asset,
      {
        status: toStatus,
        currentUserName: '',
        currentEmployeeId: null,
        departmentId: unassignedDepartmentId,
      },
      AssetStatus.in_repair,
    )

    const assetRecord = await tx.assetRecord.create({
      data: {
        assetId,
        action: AssetRecordAction.repair_done,
        userName: asset.currentUserName,
        employeeId: asset.currentEmployeeId,
        departmentId: asset.departmentId,
        actionDate: now,
        expectedReturnDate: undefined,
        proofImage: undefined,
        remark: typeof body.remark === 'string' ? body.remark : undefined,
        operatorId: authUser.id,
        requestId: body.requestId,
      },
    })

    await tx.operationLog.create({
      data: {
        operatorId: authUser.id,
        action: '维修完成',
        targetType: 'Asset',
        targetId: assetId,
        detail: { from: asset.status, to: toStatus, repairResult, repairCost },
        ipAddress: req.ip ?? 'unknown',
      },
    })

    return { assetId, repairId: repair.id, assetRecord, toStatus }
  })

  res.json(result)
})

operationsRouter.post('/retire', requireAuth, requirePermission('operations.execute'), validate({ body: RetireSchema }), async (req, res) => {
  const body = req.body as any

  await runFlowOperation(req, res, {
    requestId: body.requestId,
    assetId: body.assetId,
    logAction: FLOW_LOG_ACTIONS.retire,
    recordAction: AssetRecordAction.retire,
    async mutate(asset, tx) {
      if (asset.status === AssetStatus.retired) badRequest('Asset already retired')
      const unassignedDepartmentId = await getUnassignedDepartmentIdForCampus(tx, asset.department.campusId)
      return {
        updateData: { status: AssetStatus.retired, currentUserName: '', currentEmployeeId: null, departmentId: unassignedDepartmentId },
        recordData: {
          userName: asset.currentUserName,
          employeeId: asset.currentEmployeeId,
          departmentId: asset.departmentId,
          remark: typeof body.remark === 'string' ? body.remark : undefined,
        },
      }
    },
  })
})

operationsRouter.post('/confirm-signature', validate({ body: ConfirmSignatureSchema }), async (req, res) => {
  const { recordId, signatureImage, signToken } = req.body as {
    recordId: number
    signatureImage: string
    signToken?: string
  }

  // 签字页必须允许匿名访问（扫码场景），因此用 HMAC token 而非登录态鉴权，
  // 防止 recordId 自增可枚举导致越权签字。
  if (isSignTokenRequired() && !verifyRecordToken(recordId, signToken)) {
    throw HttpError.forbidden('签字链接无效或已过期，请重新扫码')
  }

  const record = await prisma.assetRecord.findUnique({ where: { id: recordId } })
  if (!record) throw HttpError.notFound('Record not found')
  if (
    record.action !== AssetRecordAction.check_out &&
    record.action !== AssetRecordAction.pick_up &&
    record.action !== AssetRecordAction.lend &&
    record.action !== AssetRecordAction.transfer
  ) {
    throw HttpError.badRequest('This record type cannot be signed')
  }
  if (record.proofImage) {
    throw HttpError.badRequest('Already signed')
  }

  await prisma.$transaction(async (tx) => {
    const signed = await tx.assetRecord.updateMany({
      where: { id: recordId, proofImage: null },
      data: { proofImage: signatureImage },
    })
    if (signed.count !== 1) {
      throw new HttpError(409, '该签字已完成，请勿重复提交', { code: 'SIGNATURE_ALREADY_COMPLETED' })
    }

    const asset = await tx.asset.findUnique({ where: { id: record.assetId } })
    if (asset && asset.status === AssetStatus.pending_confirmation) {
      if (record.action === AssetRecordAction.transfer) {
        // 优先使用 record 中存储的 employeeId（调拨时选定），避免按 userName 重名误匹配
        let resolvedEmployeeId: number | null = record.employeeId ?? null
        if (resolvedEmployeeId === null) {
          const dept = await tx.department.findUnique({
            where: { id: record.departmentId },
            select: { campusId: true },
          })
          const matchedEmployee = dept
            ? await tx.employee.findFirst({
                where: { name: record.userName, campusId: dept.campusId, status: 'active' },
                orderBy: { id: 'asc' },
                select: { id: true },
              })
            : null
          resolvedEmployeeId = matchedEmployee?.id ?? null
        }
        await updateAssetWithVersion(
          tx,
          asset,
          {
            status: AssetStatus.in_use,
            currentUserName: record.userName,
            currentEmployeeId: resolvedEmployeeId,
            departmentId: record.departmentId,
          },
          AssetStatus.pending_confirmation,
        )
      } else {
        const targetStatus = record.action === AssetRecordAction.lend ? AssetStatus.borrowed : AssetStatus.in_use
        await updateAssetWithVersion(tx, asset, { status: targetStatus }, AssetStatus.pending_confirmation)
      }
    }
  })

  res.json({ ok: true })
})

operationsRouter.get('/signature-record/:id', async (req, res) => {
  const id = toInt(req.params.id)
  if (!id) return res.status(400).json({ error: { message: 'recordId is required' } })

  // 同 confirm-signature：必须带二维码里的 signToken，否则匿名用户可枚举 recordId
  // 拿到员工姓名 / 部门 / 园区 / 资产编号。
  if (isSignTokenRequired() && !verifyRecordToken(id, req.query.token)) {
    return res.status(403).json({ error: { message: '签字链接无效或已过期，请重新扫码' } })
  }

  const record = await prisma.assetRecord.findUnique({
    where: { id },
    include: {
      asset: { select: { id: true, assetCode: true, status: true } },
      department: { include: { campus: true } },
    },
  })
  if (!record) return res.status(404).json({ error: { message: 'Record not found' } })
  if (
    record.action !== AssetRecordAction.check_out &&
    record.action !== AssetRecordAction.pick_up &&
    record.action !== AssetRecordAction.lend &&
    record.action !== AssetRecordAction.transfer
  ) {
    return res.status(400).json({ error: { message: 'This record type cannot be signed' } })
  }

  // 只返回签字页真正需要的字段（原实现把 department 整行 + asset 全量返回，
  // 包含 campusId、parentId、isActive 等内部字段，属过度暴露）。
  res.json({
    record: {
      id: record.id,
      action: record.action,
      signed: Boolean(record.proofImage),
      userName: record.userName,
      department: record.department
        ? {
            name: record.department.name,
            campus: record.department.campus ? { name: record.department.campus.name } : null,
          }
        : null,
      actionDate: record.actionDate,
      remark: record.remark,
      asset: record.asset ? { id: record.asset.id, assetCode: record.asset.assetCode } : null,
    },
  })
})

// 供前端生成二维码时取签字 token（需登录 + 操作权限）
operationsRouter.get(
  '/sign-token/:recordId',
  requireAuth,
  requirePermission('operations.execute'),
  async (req, res) => {
    const access = req.access!
    const recordId = toInt(req.params.recordId)
    if (!recordId) badRequest('recordId is required')

    const record = await prisma.assetRecord.findUnique({
      where: { id: recordId },
      include: { asset: { include: { department: { select: { campusId: true } } } } },
    })
    if (!record) badNotFound('Record not found')
    const campusId = record.asset?.department?.campusId ?? null
    if (campusId != null) assertCampusAccess(access, campusId)

    res.json({ recordId, token: signRecordToken(recordId) })
  },
)

operationsRouter.post('/manual-record', requireAuth, requirePermission('assets.write'), validate({ body: ManualRecordSchema }), async (req, res) => {
  const access = req.access!
  const authUser = req.auth!
  const { requestId, assetId, userName, employeeId, departmentId, actionDate: actionDateStr, remark } = req.body as {
    requestId: string
    assetId: number
    userName: string
    employeeId?: number
    departmentId: number
    actionDate: string
    remark?: string
  }

  const exist = await prisma.assetRecord.findUnique({ where: { requestId } })
  if (exist) {
    res.json({ alreadyProcessed: true, assetRecord: exist })
    return
  }

  const actionDate = new Date(actionDateStr)
  if (Number.isNaN(actionDate.getTime())) badRequest('actionDate is invalid')
  if (actionDate.getTime() > Date.now()) badRequest('actionDate 不能是未来日期')

  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: { department: { select: { campusId: true } } },
  })
  if (!asset) badNotFound('Asset not found')
  assertCampusAccess(access, asset.department.campusId)

  const dept = await prisma.department.findUnique({
    where: { id: departmentId },
    select: { campusId: true },
  })
  if (!dept) badRequest('部门不存在')
  // 防止跨园区伪造历史：目标部门也要在调用者的园区授权范围内。
  assertCampusAccess(access, dept.campusId)
  if (employeeId) await assertEmployeeAccess(prisma, access, employeeId, departmentId)

  const result = await prisma.$transaction(async (tx) => {
    const assetRecord = await tx.assetRecord.create({
      data: {
        assetId,
        action: AssetRecordAction.manual_note,
        userName,
        employeeId: employeeId ?? undefined,
        departmentId,
        actionDate,
        remark: remark || undefined,
        operatorId: authUser.id,
        requestId,
      },
    })

    await tx.operationLog.create({
      data: {
        operatorId: authUser.id,
        action: '手动补录流转历史',
        targetType: 'Asset',
        targetId: assetId,
        detail: { userName, departmentId, actionDate: actionDateStr, remark: remark || null },
        ipAddress: req.ip ?? 'unknown',
      },
    })

    await tx.asset.update({ where: { id: assetId }, data: { updatedAt: new Date() } })

    return { assetId, assetRecord }
  })

  res.json(result)
})

operationsRouter.post('/transfer-undo', requireAuth, requirePermission('operations.transfer_undo'), async (req, res) => {
  const access = req.access!
  const authUser = req.auth!
  const body = req.body as any
  if (typeof body.requestId !== 'string') badRequest('requestId is required')
  const assetId = toInt(body.assetId)
  if (!assetId) badRequest('assetId is required')

  const exist = await prisma.assetRecord.findUnique({ where: { requestId: body.requestId } })
  if (exist) return res.json({ alreadyProcessed: true, assetRecord: exist })

  const result = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({
      where: { id: assetId },
      include: { department: { select: { campusId: true } } },
    })
    if (!asset) badNotFound('Asset not found')

    // 找到该资产最近的 transfer 类型 AssetRecord
    const transferRecord = await tx.assetRecord.findFirst({
      where: {
        assetId,
        action: { in: [AssetRecordAction.transfer, AssetRecordAction.transfer_undo] },
      },
      orderBy: { createdAt: 'desc' },
    })
    if (!transferRecord) badRequest('未找到可撤销的调拨记录')
    // 如果最近的记录已经是 transfer_undo，说明已被撤销
    if (transferRecord.action === AssetRecordAction.transfer_undo) {
      badRequest('该调拨记录已被撤销')
    }

    assertCampusAccess(access, asset.department.campusId)

    // 将 transfer 记录的 action 改为 transfer_undo，使其在流转历史中显示为「撤销调拨」
    if (asset.status === AssetStatus.pending_confirmation) {
      // 待签字的调拨：撤销调拨，回到调拨前状态
      await updateAssetWithVersion(
        tx,
        asset,
        {
          status: AssetStatus.in_use,
        },
        AssetStatus.pending_confirmation,
      )

      // 清除调拨通知
      await tx.assetTransferNotification.deleteMany({
        where: { recordId: transferRecord.id },
      })

      // 将 transfer 记录改为 transfer_undo
      await tx.assetRecord.update({
        where: { id: transferRecord.id },
        data: { action: AssetRecordAction.transfer_undo },
      })

      await tx.operationLog.create({
        data: {
          operatorId: authUser.id,
          action: '撤销调拨',
          targetType: 'Asset',
          targetId: assetId,
          detail: {
            undoneRecordId: transferRecord.id,
            description: '撤销待签字调拨，资产恢复为使用中',
          },
          ipAddress: req.ip ?? 'unknown',
        },
      })

      return { assetId, undone: true }
    } else if (asset.status === AssetStatus.in_use) {
      // 已签字的调拨：资产状态为 in_use，恢复为调拨前的使用人和部门
      const transferLog = await tx.operationLog.findFirst({
        where: {
          targetType: 'Asset',
          targetId: assetId,
          action: { in: ['调拨', '在库调拨'] },
        },
        orderBy: { createdAt: 'desc' },
      })

      const logDetail = (transferLog?.detail ?? {}) as any
      const fromUser = logDetail.fromUser ?? asset.currentUserName
      const fromDept = logDetail.fromDept ?? asset.departmentId
      // 已签字的调拨在 confirm-signature 里把 currentEmployeeId 换成了目标员工，
      // 撤销时必须恢复原 employeeId，否则姓名与员工ID会不一致
      // （表现为资产显示使用人是 A，但员工详情页挂在 B 名下）。
      // 老日志没有 fromEmployeeId 时按 fromUser + 园区反查兜底。
      let fromEmployeeId: number | null =
        typeof logDetail.fromEmployeeId === 'number' ? logDetail.fromEmployeeId : null
      if (fromEmployeeId == null && fromUser) {
        const dept = fromDept
          ? await tx.department.findUnique({ where: { id: fromDept }, select: { campusId: true } })
          : null
        const matched = await tx.employee.findFirst({
          where: {
            name: fromUser,
            status: 'active',
            ...(dept ? { campusId: dept.campusId } : {}),
          },
          orderBy: { id: 'asc' },
          select: { id: true },
        })
        fromEmployeeId = matched?.id ?? null
      }

      await updateAssetWithVersion(
        tx,
        asset,
        {
          status: AssetStatus.in_use,
          currentUserName: fromUser,
          currentEmployeeId: fromEmployeeId,
          departmentId: fromDept,
        },
        AssetStatus.in_use,
      )

      // 将 transfer 记录改为 transfer_undo
      await tx.assetRecord.update({
        where: { id: transferRecord.id },
        data: { action: AssetRecordAction.transfer_undo },
      })

      await tx.operationLog.create({
        data: {
          operatorId: authUser.id,
          action: '撤销调拨',
          targetType: 'Asset',
          targetId: assetId,
          detail: {
            undoneRecordId: transferRecord.id,
            description: '撤销已签字调拨，资产恢复为调拨前使用人',
            fromUser: logDetail.toUser ?? transferRecord.userName,
            toUser: fromUser,
            fromDept: logDetail.toDept ?? transferRecord.departmentId,
            toDept: fromDept,
          },
          ipAddress: req.ip ?? 'unknown',
        },
      })

      return { assetId, undone: true }
    } else {
      badRequest(`当前资产状态为 ${asset.status}，无法撤销调拨（仅支持 in_use 和 pending_confirmation 状态）`)
    }
  })

  res.json(result)
})

operationsRouter.post('/reset-signature', requireAuth, requirePermission('operations.execute'), validate({ body: ResetSignatureSchema }), async (req, res) => {
  const access = req.access!
  const authUser = req.auth!
  const { requestId, recordId, remark } = req.body as { requestId: string; recordId: number; remark?: string }

  const exist = await prisma.assetRecord.findUnique({ where: { requestId } })
  if (exist) {
    res.json({ alreadyProcessed: true })
    return
  }

  const record = await prisma.assetRecord.findUnique({
    where: { id: recordId },
    include: { asset: { include: { department: true } } },
  })
  if (!record) badNotFound('签字记录不存在')
  if (
    record.action !== AssetRecordAction.check_out &&
    record.action !== AssetRecordAction.pick_up &&
    record.action !== AssetRecordAction.lend &&
    record.action !== AssetRecordAction.transfer
  ) {
    badRequest('该记录类型不支持重置签字')
  }
  if (!record.proofImage) {
    badRequest('该记录尚未签字，无需重置')
  }

  assertCampusAccess(access, record.asset.department.campusId)

  const result = await prisma.$transaction(async (tx) => {
    const originalProofImage = record.proofImage

    await tx.assetRecord.update({
      where: { id: recordId },
      data: { proofImage: null },
    })

    const asset = await tx.asset.findUnique({ where: { id: record.assetId } })
    if (asset) {
      if (asset.status === AssetStatus.in_use) {
        await updateAssetWithVersion(tx, asset, { status: AssetStatus.pending_confirmation }, AssetStatus.in_use)
      } else if (asset.status === AssetStatus.borrowed) {
        await updateAssetWithVersion(tx, asset, { status: AssetStatus.pending_confirmation }, AssetStatus.borrowed)
      }
    }

    const resetRecord = await tx.assetRecord.create({
      data: {
        assetId: record.assetId,
        action: AssetRecordAction.signature_reset,
        userName: record.userName,
        employeeId: record.employeeId,
        departmentId: record.departmentId,
        actionDate: new Date(),
        remark: remark || `重置签字（原记录 #${recordId}）`,
        proofImage: originalProofImage,
        operatorId: authUser.id,
        requestId,
      },
    })

    await tx.operationLog.create({
      data: {
        operatorId: authUser.id,
        action: '重置签字',
        targetType: 'Asset',
        targetId: record.assetId,
        detail: { recordId, remark: remark || null },
        ipAddress: req.ip ?? 'unknown',
      },
    })

    return { resetRecord }
  })

  res.json(result)
})
