import { Router } from 'express'
import { AssetRecordAction } from '@prisma/client'

import type { AccessAuth } from '../auth/accessContext'
import { applyCampusScopeToRecordWhere } from '../auth/accessContext'
import { prisma } from '../prisma'
import { requireAuth, requirePermission } from '../middleware/auth'
import {
  attachDepartmentPathFields,
  type DepartmentWithCampus,
} from '../utils/departmentDisplay'
import { hasDateRange, parseDateRange } from '../utils/dateRange'
import { getDepartmentPathSnapshot } from '../utils/departmentPath'

function badRequest(message: string, details?: unknown): never {
  throw { statusCode: 400, message, details }
}

function toInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n)) return Math.trunc(n)
  }
  return null
}

export const recordsRouter = Router()

recordsRouter.get('/', requireAuth, requirePermission('records.read'), async (req, res) => {
  const access = (req as any).access as AccessAuth
  const assetCode = typeof req.query.assetCode === 'string' ? req.query.assetCode.trim() : ''
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : ''
  const userName = typeof req.query.userName === 'string' ? req.query.userName.trim() : ''
  const deviceType = typeof req.query.deviceType === 'string' ? req.query.deviceType.trim() : ''
  const campusId = toInt(req.query.campusId)
  const departmentId = toInt(req.query.departmentId)
  // 日期一律按服务器本地自然日解释，截止日取次日零点用 lt（否则 UTC+8 下会漏掉当天 8 点后的记录）
  const dateRange = parseDateRange(req.query.startDate, req.query.endDate)
  if (dateRange.invalid) badRequest('日期格式无效，请使用 YYYY-MM-DD')

  const page = Math.max(1, toInt(req.query.page) ?? 1)
  const pageSize = Math.min(100, Math.max(1, toInt(req.query.pageSize) ?? 20))

  const where: any = {}
  // 操作类型多选：支持 ?actions=a,b,c 或旧的单选 action=a
  const rawActions = req.query.actions
  const actionList: string[] = []
  if (typeof rawActions === 'string' && rawActions.trim()) {
    actionList.push(...rawActions.split(',').map((s) => s.trim()).filter(Boolean))
  } else if (Array.isArray(rawActions)) {
    actionList.push(...rawActions.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean))
  }
  // 兼容旧的单选 action 参数
  if (action && !actionList.includes(action)) actionList.push(action)

  if (actionList.length) {
    // 展开 check_out 为 check_out + pick_up（合并选项）
    const expanded: AssetRecordAction[] = []
    for (const a of actionList) {
      if (a === 'check_out' || a === 'pick_up') {
        if (!expanded.includes(AssetRecordAction.check_out)) expanded.push(AssetRecordAction.check_out)
        if (!expanded.includes(AssetRecordAction.pick_up)) expanded.push(AssetRecordAction.pick_up)
      } else if (Object.values(AssetRecordAction).includes(a as AssetRecordAction)) {
        const v = a as AssetRecordAction
        if (!expanded.includes(v)) expanded.push(v)
      }
    }
    where.action = expanded.length === 1 ? expanded[0] : { in: expanded }
  }
  if (userName) {
    where.userName = { contains: userName }
  }
  if (hasDateRange(dateRange)) {
    where.actionDate = {
      ...(dateRange.gte ? { gte: dateRange.gte } : {}),
      ...(dateRange.lt ? { lt: dateRange.lt } : {}),
    }
  }
  if (assetCode) {
    where.asset = {
      assetCode: { contains: assetCode },
    }
  }
  if (deviceType) {
    if (where.asset) {
      where.asset = { ...where.asset, deviceType }
    } else {
      where.asset = { deviceType }
    }
  }

  // 园区筛选
  if (campusId) {
    const existing = where.department
    if (existing && typeof existing === 'object' && existing !== null && !Array.isArray(existing)) {
      where.department = { AND: [existing, { campusId }] }
    } else {
      where.department = { campusId }
    }
  }
  // 部门筛选
  if (departmentId) {
    const existing = where.department
    if (existing && typeof existing === 'object' && existing !== null && !Array.isArray(existing)) {
      where.department = { AND: [existing, { id: departmentId }] }
    } else {
      where.department = { id: departmentId }
    }
  }

  applyCampusScopeToRecordWhere(where, access)

  const total = await prisma.assetRecord.count({ where })
  const items = await prisma.assetRecord.findMany({
    where,
    orderBy: { actionDate: 'desc' },
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: {
      asset: { select: { id: true, assetCode: true } },
      department: { include: { campus: true } },
      operator: { select: { id: true, username: true, realName: true } },
    },
  })

  const { pathMap: listPathMap } = await getDepartmentPathSnapshot()
  const enriched = items.map((rec) => ({
    ...rec,
    department: attachDepartmentPathFields(rec.department as DepartmentWithCampus | null, listPathMap) ?? null,
  }))

  res.json({ items: enriched, total, page, pageSize })
})

