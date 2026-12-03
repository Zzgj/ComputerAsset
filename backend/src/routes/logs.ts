import type { Prisma } from '@prisma/client'
import { Router } from 'express'

import { prisma } from '../prisma'
import { requireAuth, requirePermission } from '../middleware/auth'
import { hasDateRange, parseDateRange } from '../utils/dateRange'
import { LOG_CATEGORY_OPTIONS, operationLogWhereForCategory } from '../utils/logCategories'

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

export const logsRouter = Router()

logsRouter.get('/meta', requireAuth, requirePermission('logs.read'), async (_req, res) => {
  res.json({ categories: LOG_CATEGORY_OPTIONS })
})

logsRouter.get('/', requireAuth, requirePermission('logs.read'), async (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category : undefined
  // 日期一律按服务器本地自然日解释，截止日取次日零点用 lt（否则 UTC+8 下会漏掉当天 8 点后的记录）
  const dateRange = parseDateRange(req.query.startDate, req.query.endDate)
  const operator = typeof req.query.operator === 'string' ? req.query.operator.trim() : ''
  const deviceType = typeof req.query.deviceType === 'string' ? req.query.deviceType.trim() : ''

  // 操作类型多选：支持 ?actions=a,b,c 或重复 ?action=a&action=b
  const rawActions = req.query.actions
  const actionList: string[] = []
  if (typeof rawActions === 'string' && rawActions.trim()) {
    actionList.push(...rawActions.split(',').map((s) => s.trim()).filter(Boolean))
  } else if (Array.isArray(rawActions)) {
    actionList.push(...rawActions.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean))
  }
  // 兼容旧的单选 action 参数
  const singleAction = typeof req.query.action === 'string' ? req.query.action.trim() : ''
  if (singleAction && !actionList.includes(singleAction)) actionList.push(singleAction)

  if (dateRange.invalid) badRequest('日期格式无效，请使用 YYYY-MM-DD')

  const page = Math.max(1, toInt(req.query.page) ?? 1)
  const pageSize = Math.min(100, Math.max(1, toInt(req.query.pageSize) ?? 20))

  const parts: Prisma.OperationLogWhereInput[] = []
  const catWhere = operationLogWhereForCategory(category)
  if (catWhere) parts.push(catWhere)
  // 精确匹配：action 存的是中文文案（'调拨' / '在库调拨' / '调拨通知已读' 是三个不同动作），
  // 用 contains 会把它们混在一起（实测选「调拨」会多出 57 条无关记录）。
  if (actionList.length) {
    parts.push({ action: { in: actionList } })
  }
  if (hasDateRange(dateRange)) {
    parts.push({
      createdAt: {
        ...(dateRange.gte ? { gte: dateRange.gte } : {}),
        ...(dateRange.lt ? { lt: dateRange.lt } : {}),
      },
    })
  }
  if (operator) {
    parts.push({
      operator: {
        OR: [
          { username: { contains: operator } },
          { realName: { contains: operator } },
        ],
      },
    })
  }
  if (deviceType) {
    // 查出该设备类型的所有资产 ID，用 targetId 过滤日志
    const matchedAssets = await prisma.asset.findMany({
      where: { deviceType },
      select: { id: true },
    })
    const assetIds = matchedAssets.map((a) => a.id)
    parts.push({
      targetType: 'Asset',
      targetId: { in: assetIds },
    })
  }

  const where: Prisma.OperationLogWhereInput =
    parts.length === 0 ? {} : parts.length === 1 ? parts[0]! : { AND: parts }

  const total = await prisma.operationLog.count({ where })
  const items = await prisma.operationLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: {
      operator: {
        select: {
          id: true,
          username: true,
          realName: true,
          accessRole: { select: { name: true, slug: true } },
        },
      },
    },
  })

  res.json({ items, total, page, pageSize })
})

