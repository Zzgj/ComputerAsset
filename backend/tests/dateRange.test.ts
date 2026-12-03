import { describe, expect, it } from 'vitest'

import {
  hasDateRange,
  parseDateRange,
  parseLocalDayEndExclusive,
  parseLocalDayStart,
} from '../src/utils/dateRange'

describe('parseLocalDayStart', () => {
  it('把 YYYY-MM-DD 解析为服务器本地当日 00:00，而不是 UTC 零点', () => {
    const d = parseLocalDayStart('2026-12-02')!
    expect(d).toBeInstanceOf(Date)
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(11) // 0-based
    expect(d.getDate()).toBe(2)
    expect(d.getHours()).toBe(0)
    expect(d.getMinutes()).toBe(0)
    expect(d.getSeconds()).toBe(0)
    expect(d.getMilliseconds()).toBe(0)
  })

  it('非法日期返回 null（含 2 月 31 日这类溢出）', () => {
    expect(parseLocalDayStart('2026-02-31')).toBeNull()
    expect(parseLocalDayStart('2026-13-01')).toBeNull()
    expect(parseLocalDayStart('not-a-date')).toBeNull()
    expect(parseLocalDayStart('')).toBeNull()
    expect(parseLocalDayStart(undefined)).toBeNull()
    expect(parseLocalDayStart(123)).toBeNull()
  })

  it('兼容带时间的 ISO 串', () => {
    const d = parseLocalDayStart('2026-12-02T15:30:00.000Z')!
    expect(d.toISOString()).toBe('2026-12-02T15:30:00.000Z')
  })
})

describe('parseLocalDayEndExclusive', () => {
  it('返回次日零点，配合 lt 即为「包含当天」', () => {
    const d = parseLocalDayEndExclusive('2026-12-02')!
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(11)
    expect(d.getDate()).toBe(3)
    expect(d.getHours()).toBe(0)
  })

  it('跨月边界正确', () => {
    const d = parseLocalDayEndExclusive('2026-12-31')!
    expect(d.getFullYear()).toBe(2027)
    expect(d.getMonth()).toBe(0)
    expect(d.getDate()).toBe(1)
  })

  it('闰年 2 月正确', () => {
    const d = parseLocalDayEndExclusive('2028-02-28')!
    expect(d.getMonth()).toBe(1)
    expect(d.getDate()).toBe(29)
    const d2 = parseLocalDayEndExclusive('2028-02-29')!
    expect(d2.getMonth()).toBe(2)
    expect(d2.getDate()).toBe(1)
  })
})

describe('parseDateRange', () => {
  it('同日查询时 gte < lt，覆盖完整一天（这是 D1 的核心回归点）', () => {
    const r = parseDateRange('2026-12-02', '2026-12-02')
    expect(r.invalid).toBe(false)
    expect(r.gte).toBeDefined()
    expect(r.lt).toBeDefined()
    // 原实现里 gte 与 lte 相等，导致当天 8 点后的记录全丢
    expect(r.gte!.getTime()).toBeLessThan(r.lt!.getTime())
    // 跨度必须是整整 24 小时
    expect(r.lt!.getTime() - r.gte!.getTime()).toBe(24 * 60 * 60 * 1000)
  })

  it('只传 endDate 时不带 gte', () => {
    const r = parseDateRange(undefined, '2026-12-02')
    expect(r.gte).toBeUndefined()
    expect(r.lt).toBeDefined()
    expect(r.invalid).toBe(false)
  })

  it('只传 startDate 时不带 lt', () => {
    const r = parseDateRange('2026-12-02', undefined)
    expect(r.gte).toBeDefined()
    expect(r.lt).toBeUndefined()
    expect(r.invalid).toBe(false)
  })

  it('都为空时不产生任何边界', () => {
    const r = parseDateRange(undefined, undefined)
    expect(r.gte).toBeUndefined()
    expect(r.lt).toBeUndefined()
    expect(r.invalid).toBe(false)
    expect(hasDateRange(r)).toBe(false)
  })

  it('格式非法时 invalid=true', () => {
    expect(parseDateRange('2026-02-31', undefined).invalid).toBe(true)
    expect(parseDateRange(undefined, 'abc').invalid).toBe(true)
  })

  it('起止颠倒时 reversed=true', () => {
    const r = parseDateRange('2026-12-03', '2026-11-01')
    expect(r.reversed).toBe(true)
    expect(r.invalid).toBe(false)
  })

  it('hasDateRange 能识别任一边界', () => {
    expect(hasDateRange(parseDateRange('2026-12-02', '2026-12-02'))).toBe(true)
    expect(hasDateRange(parseDateRange(undefined, '2026-12-02'))).toBe(true)
    expect(hasDateRange(parseDateRange('2026-12-02', undefined))).toBe(true)
  })
})
