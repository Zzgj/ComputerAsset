/**
 * 查询日期范围解析。
 *
 * 背景：前端 `el-date-picker` 用 `value-format="YYYY-MM-DD"` 传 `"2026-12-02"`，
 * 而 JS 的 `new Date('2026-12-02')` 按 **UTC 零点** 解析。在 UTC+8 环境下等于本地
 * `2026-12-02 08:00:00`，若直接把它当作 `lte` 上界，当天 8 点之后的记录全部查不到。
 *
 * 约定：所有「日期」参数一律按**服务器本地时区**的自然日解释，
 * 截止日取**次日零点**并用 `lt` 比较，保证「今天到今天」能覆盖完整一天。
 */

const YMD_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/

/**
 * 把 `YYYY-MM-DD` 解析为服务器本地时区的当日 00:00:00.000。
 * 非该格式时退回 `new Date(value)`；非法返回 null。
 */
export function parseLocalDayStart(value: unknown): Date | null {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (!raw) return null

  const m = YMD_RE.exec(raw)
  if (m) {
    const year = Number(m[1])
    const month = Number(m[2])
    const day = Number(m[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    const d = new Date(year, month - 1, day)
    // 防止 2026-02-31 这类溢出成 3 月
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null
    return d
  }

  // 兼容带时间的完整 ISO 串（如前端改用 datetime 选择器时）
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * 把 `YYYY-MM-DD` 解析为**次日** 00:00:00.000（本地时区），配合 `lt` 使用即为「包含当天」。
 * 带时间的 ISO 串则原样返回其解析值。
 */
export function parseLocalDayEndExclusive(value: unknown): Date | null {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (!raw) return null

  if (YMD_RE.test(raw)) {
    const start = parseLocalDayStart(raw)
    if (!start) return null
    return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
  }

  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export type DateRangeBounds = {
  gte?: Date
  lt?: Date
  /** 任一参数格式非法时为 true，调用方据此返回 400 */
  invalid: boolean
  /** 起止顺序颠倒（start > end）时为 true */
  reversed: boolean
}

/**
 * 统一生成 Prisma 日期过滤条件。
 * 用法：`const r = parseDateRange(req.query.startDate, req.query.endDate)`
 *       `if (r.invalid) badRequest(...)`
 *       `where.actionDate = { ...(r.gte ? { gte: r.gte } : {}), ...(r.lt ? { lt: r.lt } : {}) }`
 */
export function parseDateRange(startRaw: unknown, endRaw: unknown): DateRangeBounds {
  const hasStart = typeof startRaw === 'string' && startRaw.trim() !== ''
  const hasEnd = typeof endRaw === 'string' && endRaw.trim() !== ''

  const gte = hasStart ? parseLocalDayStart(startRaw) : undefined
  const lt = hasEnd ? parseLocalDayEndExclusive(endRaw) : undefined

  const invalid = (hasStart && !gte) || (hasEnd && !lt)
  const reversed = Boolean(gte && lt && gte.getTime() > lt.getTime())

  return {
    gte: gte ?? undefined,
    lt: lt ?? undefined,
    invalid,
    reversed,
  }
}

/** 判断是否传了日期参数（用于决定要不要加 where 条件） */
export function hasDateRange(bounds: DateRangeBounds): boolean {
  return Boolean(bounds.gte || bounds.lt)
}
