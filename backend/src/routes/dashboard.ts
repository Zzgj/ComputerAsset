import { Router } from 'express'
import { AssetStatus, AssetRecordAction } from '@prisma/client'

import type { AccessAuth } from '../auth/accessContext'
import { applyCampusScopeToAssetWhere, applyCampusScopeToRecordWhere } from '../auth/accessContext'
import { prisma } from '../prisma'
import { requireAuth, requirePermission } from '../middleware/auth'
import {
  attachDepartmentPathFields,
  computeDepartmentDisplayPath,
  type DepartmentWithCampus,
} from '../utils/departmentDisplay'
import { getDepartmentPathSnapshot } from '../utils/departmentPath'

/** 与「一人一机」一致：这些状态下资产记在某人名下 */
const HOLDER_STATUSES: AssetStatus[] = [
  AssetStatus.in_use,
  AssetStatus.waiting_pickup,
  AssetStatus.borrowed,
  AssetStatus.in_repair,
]

async function getConfigNumber(key: string, defaultValue: number) {
  const cfg = await prisma.systemConfig.findUnique({ where: { configKey: key } })
  if (!cfg) return defaultValue
  const n = Number(cfg.configValue)
  return Number.isFinite(n) ? n : defaultValue
}

export const dashboardRouter = Router()

function scopedAssetWhere(access: AccessAuth, extra: Record<string, unknown> = {}) {
  const w = { ...extra }
  applyCampusScopeToAssetWhere(w, access)
  return w
}

dashboardRouter.get('/stats', requireAuth, requirePermission('dashboard.view'), async (req, res) => {
  const access = (req as any).access as AccessAuth
  const [
    totalCount,
    inStockCount,
    waitingPickupCount,
    inUseCount,
    borrowedCount,
    inRepairCount,
  ] = await Promise.all([
    prisma.asset.count({ where: scopedAssetWhere(access) }),
    prisma.asset.count({ where: scopedAssetWhere(access, { status: AssetStatus.in_stock }) }),
    prisma.asset.count({ where: scopedAssetWhere(access, { status: AssetStatus.waiting_pickup }) }),
    prisma.asset.count({ where: scopedAssetWhere(access, { status: AssetStatus.in_use }) }),
    prisma.asset.count({ where: scopedAssetWhere(access, { status: AssetStatus.borrowed }) }),
    prisma.asset.count({ where: scopedAssetWhere(access, { status: AssetStatus.in_repair }) }),
  ])

  const statusPie = [
    { name: '在库', value: inStockCount },
    { name: '待领用', value: waitingPickupCount },
    { name: '使用中', value: inUseCount },
    { name: '借用中', value: borrowedCount },
    { name: '维修中', value: inRepairCount },
  ]

  const [inUseByDept, borrowedByDept, typeByType] = await Promise.all([
    prisma.asset.groupBy({
      by: ['departmentId'],
      where: scopedAssetWhere(access, { status: AssetStatus.in_use }),
      _count: { _all: true },
    }),
    prisma.asset.groupBy({
      by: ['departmentId'],
      where: scopedAssetWhere(access, { status: AssetStatus.borrowed }),
      _count: { _all: true },
    }),
    prisma.asset.groupBy({
      by: ['deviceType'],
      where: scopedAssetWhere(access),
      _count: { _all: true },
    }),
  ])

  const deptIds = new Set<number>([
    ...inUseByDept.map((x) => x.departmentId),
    ...borrowedByDept.map((x) => x.departmentId),
  ])
  const { pathRows: allDeptsForPath, pathMap } = await getDepartmentPathSnapshot()
  const deptById = new Map(allDeptsForPath.map((d) => [d.id, d]))
  const deptLabel = (id: number) => {
    const d = deptById.get(id)
    return d ? computeDepartmentDisplayPath(d as DepartmentWithCampus, pathMap) : String(id)
  }

  const departments = Array.from(deptIds).map((id) => {
    const u = inUseByDept.find((x) => x.departmentId === id)
    const b = borrowedByDept.find((x) => x.departmentId === id)
    return {
      departmentId: id,
      departmentName: deptLabel(id),
      inUse: u?._count._all ?? 0,
      borrowed: b?._count._all ?? 0,
    }
  })

  const deviceTypeDistribution = typeByType.map((x) => ({
    deviceType: x.deviceType,
    count: x._count._all,
  }))

  const multiGroups = await prisma.asset.groupBy({
    by: ['currentUserName'],
    where: scopedAssetWhere(access, {
      currentUserName: { not: '' },
      status: { in: HOLDER_STATUSES },
    }),
    _count: { _all: true },
  })
  const multiNameRows = multiGroups.filter((g) => g._count._all >= 2 && g.currentUserName.trim() !== '')
  const multiUserNames = multiNameRows.map((g) => g.currentUserName)

  let multiDeviceHolders: Array<{
    userName: string
    count: number
    assets: Array<{
      id: number
      assetCode: string
      status: AssetStatus
      departmentName: string
    }>
  }> = []

  if (multiUserNames.length > 0) {
    const holderAssets = await prisma.asset.findMany({
      where: scopedAssetWhere(access, {
        currentUserName: { in: multiUserNames },
        status: { in: HOLDER_STATUSES },
      }),
      include: {
        department: { include: { campus: true } },
      },
      orderBy: [{ currentUserName: 'asc' }, { assetCode: 'asc' }],
    })
    const byUser = new Map<string, typeof holderAssets>()
    for (const a of holderAssets) {
      const key = a.currentUserName
      const list = byUser.get(key)
      if (list) list.push(a)
      else byUser.set(key, [a])
    }
    multiDeviceHolders = multiNameRows
      .map((g) => ({
        userName: g.currentUserName,
        count: g._count._all,
        assets: (byUser.get(g.currentUserName) ?? []).map((a) => ({
          id: a.id,
          assetCode: a.assetCode,
          status: a.status,
          departmentName: a.department
            ? computeDepartmentDisplayPath(a.department as DepartmentWithCampus, pathMap)
            : '',
        })),
      }))
      .sort((a, b) => b.count - a.count || a.userName.localeCompare(b.userName, 'zh-CN'))
  }

  res.json({
    totalCount,
    inStockCount,
    waitingPickupCount,
    inUseCount,
    borrowedCount,
    inRepairCount,
    statusPie,
    departments,
    deviceTypeDistribution,
    multiDeviceHolders,
  })
})

dashboardRouter.get('/monthly-stats', requireAuth, requirePermission('dashboard.view'), async (req, res) => {
  const access = (req as any).access as AccessAuth

  // 支持自定义日期范围，无参数时默认最近 30 天
  const startDateParam = typeof req.query.startDate === 'string' ? req.query.startDate : ''
  const endDateParam = typeof req.query.endDate === 'string' ? req.query.endDate : ''

  let startDate: Date
  let endDate: Date

  if (startDateParam && endDateParam) {
    startDate = new Date(startDateParam)
    endDate = new Date(endDateParam)
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      return res.status(400).json({ error: { message: 'Invalid date range' } })
    }
    // endDate 包含当天（加一天）
    endDate = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() + 1)
  } else {
    // 默认最近 30 天
    const now = new Date()
    endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    startDate = new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000)
  }

  // 判断跨度：超过 31 天按月汇总，否则按天
  const spanDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000))
  const useMonthly = spanDays > 31

  // 业务动作
  const businessActions: AssetRecordAction[] = [
    AssetRecordAction.stock_in,
    AssetRecordAction.check_out,
    AssetRecordAction.pick_up,
    AssetRecordAction.transfer,
    AssetRecordAction.lend,
    AssetRecordAction.return,
    AssetRecordAction.repair,
    AssetRecordAction.repair_done,
    AssetRecordAction.retire,
  ]

  const recWhere: Record<string, unknown> = {
    action: { in: businessActions },
    actionDate: { gte: startDate, lt: endDate },
  }
  applyCampusScopeToRecordWhere(recWhere, access)

  const rows = await prisma.assetRecord.findMany({
    where: recWhere as any,
    select: { actionDate: true, action: true },
  })

  // 生成桶 key 和 labels
  const labels: string[] = []
  const buckets: { key: string; start: Date; end: Date }[] = []

  if (useMonthly) {
    // 按月汇总
    let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1)
    const endMonth = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 1)
    while (cursor < endMonth) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
      labels.push(key)
      buckets.push({ key, start: cursor, end: new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1) })
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
    }
  } else {
    // 按天
    let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())
    while (cursor < endDate) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
      labels.push(key)
      buckets.push({ key, start: cursor, end: new Date(cursor.getTime() + 24 * 60 * 60 * 1000) })
      cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)
    }
  }

  // 归桶
  const countByKeyAction = new Map<string, number>()
  for (const r of rows) {
    const d = r.actionDate instanceof Date ? r.actionDate : new Date(r.actionDate as any)
    if (Number.isNaN(d.getTime())) continue
    let key: string
    if (useMonthly) {
      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    } else {
      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    if (!labels.includes(key)) continue
    const k = `${key}|${String(r.action)}`
    countByKeyAction.set(k, (countByKeyAction.get(k) ?? 0) + 1)
  }

  // 每个桶的统计
  const items = labels.map((label) => {
    const get = (...actions: AssetRecordAction[]) =>
      actions.reduce((sum, a) => sum + (countByKeyAction.get(`${label}|${a}`) ?? 0), 0)
    return {
      label,
      stockIn: get(AssetRecordAction.stock_in),
      checkOut: get(AssetRecordAction.check_out) + get(AssetRecordAction.pick_up),
      transfer: get(AssetRecordAction.transfer),
      lend: get(AssetRecordAction.lend),
      return: get(AssetRecordAction.return),
      repair: get(AssetRecordAction.repair) + get(AssetRecordAction.repair_done),
      retire: get(AssetRecordAction.retire),
    }
  })

  // 汇总
  const summary = {
    label: '汇总',
    stockIn: items.reduce((s, i) => s + i.stockIn, 0),
    checkOut: items.reduce((s, i) => s + i.checkOut, 0),
    transfer: items.reduce((s, i) => s + i.transfer, 0),
    lend: items.reduce((s, i) => s + i.lend, 0),
    return: items.reduce((s, i) => s + i.return, 0),
    repair: items.reduce((s, i) => s + i.repair, 0),
    retire: items.reduce((s, i) => s + i.retire, 0),
  }

  res.json({ items, summary, useMonthly })
})

dashboardRouter.get('/recent-records', requireAuth, requirePermission('dashboard.view'), async (req, res) => {
  const access = (req as any).access as AccessAuth
  const allowed: AssetRecordAction[] = [
    AssetRecordAction.stock_in,
    AssetRecordAction.check_out,
    AssetRecordAction.assign,
    AssetRecordAction.cancel_assign,
    AssetRecordAction.pick_up,
    AssetRecordAction.lend,
    AssetRecordAction.return,
    AssetRecordAction.transfer,
    AssetRecordAction.repair_done,
    AssetRecordAction.retire,
  ]

  const recWhere: Record<string, unknown> = { action: { in: allowed } }
  applyCampusScopeToRecordWhere(recWhere, access)
  const records = await prisma.assetRecord.findMany({
    where: recWhere as any,
    orderBy: { actionDate: 'desc' },
    take: 10,
    include: {
      asset: true,
      department: { include: { campus: true } },
      operator: { select: { id: true, username: true, realName: true } },
    },
  })

  const { pathMap: listPathMap } = await getDepartmentPathSnapshot()
  const enriched = records.map((rec) => ({
    ...rec,
    department: attachDepartmentPathFields(rec.department as DepartmentWithCampus | null, listPathMap) ?? null,
  }))

  res.json({ records: enriched })
})

dashboardRouter.get('/notifications', requireAuth, requirePermission('dashboard.view'), async (req, res) => {
  const access = (req as any).access as AccessAuth
  const borrowAdvanceAlertDays = await getConfigNumber('borrow_advance_alert_days', 1)
  const waitingPickupAlertDays = await getConfigNumber('waiting_pickup_alert_days', 3)

  const today = new Date()
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())

  const borrowedAssets = await prisma.asset.findMany({
    where: scopedAssetWhere(access, { status: AssetStatus.borrowed }),
    include: {
      department: { include: { campus: true } },
      records: {
        where: { action: AssetRecordAction.lend },
        orderBy: { actionDate: 'desc' },
        take: 1,
      },
    },
  })

  const overdue: any[] = []
  const dueSoon: any[] = []

  const { pathMap: notifPathMap } = await getDepartmentPathSnapshot()

  for (const a of borrowedAssets) {
    const rec = a.records[0]
    const expected = rec?.expectedReturnDate
    if (!expected) continue
    const diffDays = Math.ceil((expected.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24))
    if (diffDays < 0) {
      overdue.push({
        assetId: a.id,
        assetCode: a.assetCode,
        currentUserName: a.currentUserName,
        departmentId: a.departmentId,
        departmentName: a.department
          ? computeDepartmentDisplayPath(a.department as DepartmentWithCampus, notifPathMap)
          : '',
        expectedReturnDate: rec.expectedReturnDate,
        daysOverdue: Math.abs(diffDays),
      })
    } else if (diffDays <= borrowAdvanceAlertDays) {
      dueSoon.push({
        assetId: a.id,
        assetCode: a.assetCode,
        currentUserName: a.currentUserName,
        departmentId: a.departmentId,
        departmentName: a.department
          ? computeDepartmentDisplayPath(a.department as DepartmentWithCampus, notifPathMap)
          : '',
        expectedReturnDate: rec.expectedReturnDate,
        daysRemaining: diffDays,
      })
    }
  }

  const waitingAssets = await prisma.asset.findMany({
    where: scopedAssetWhere(access, { status: AssetStatus.waiting_pickup }),
    include: {
      department: { include: { campus: true } },
      records: {
        where: { action: AssetRecordAction.assign },
        orderBy: { actionDate: 'desc' },
        take: 1,
      },
    },
  })

  const waitingPickupTimeout: any[] = []
  for (const a of waitingAssets) {
    const rec = a.records[0]
    const assignedAt = rec?.actionDate
    if (!assignedAt) continue
    const diffDays = Math.ceil((startOfToday.getTime() - assignedAt.getTime()) / (1000 * 60 * 60 * 24))
    if (diffDays > waitingPickupAlertDays) {
      waitingPickupTimeout.push({
        assetId: a.id,
        assetCode: a.assetCode,
        currentUserName: a.currentUserName,
        departmentId: a.departmentId,
        departmentName: a.department
          ? computeDepartmentDisplayPath(a.department as DepartmentWithCampus, notifPathMap)
          : '',
        assignedAt: rec.actionDate,
        daysWaiting: diffDays,
      })
    }
  }

  res.json({
    overdue,
    dueSoon,
    waitingPickupTimeout,
  })
})

