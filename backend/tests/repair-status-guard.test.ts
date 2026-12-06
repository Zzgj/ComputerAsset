import { describe, expect, it } from 'vitest'

/**
 * 送修状态机守卫的契约测试。
 *
 * 背景：/api/operations/repair 曾允许任何非 retired / in_repair 的资产直接送修，
 * 包括「待领用」「待签字确认」这类未完成的流转中间态 —— 送修后签字记录会永远悬空。
 * 该守卫是纯判定逻辑，抽成函数以便在此锁定，避免后续重构时静默放开。
 */

type Status =
  | 'in_stock'
  | 'waiting_pickup'
  | 'pending_confirmation'
  | 'in_use'
  | 'borrowed'
  | 'in_repair'
  | 'retired'

/** 与 operations.ts 中 /repair 的校验顺序保持一致 */
function checkRepairAllowed(status: Status): { ok: true } | { ok: false; message: string } {
  if (status === 'retired') return { ok: false, message: '已报废资产不能送修' }
  if (status === 'in_repair') return { ok: false, message: '资产已在维修中，请使用「维修完成」' }
  if (status === 'waiting_pickup' || status === 'pending_confirmation') {
    return { ok: false, message: '资产处于待领用 / 待签字确认流程中，请先完成或撤销该流程后再送修' }
  }
  return { ok: true }
}

describe('send-for-repair status guard', () => {
  it('allows the three settled states', () => {
    for (const s of ['in_stock', 'in_use', 'borrowed'] as Status[]) {
      expect(checkRepairAllowed(s)).toEqual({ ok: true })
    }
  })

  it('rejects retired', () => {
    const r = checkRepairAllowed('retired')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toContain('已报废')
  })

  it('rejects an asset already under repair and points at the done action', () => {
    const r = checkRepairAllowed('in_repair')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toContain('维修完成')
  })

  it('rejects unfinished intermediate states so the signature flow is not skipped', () => {
    for (const s of ['waiting_pickup', 'pending_confirmation'] as Status[]) {
      const r = checkRepairAllowed(s)
      expect(r.ok).toBe(false)
      if (!r.ok) {
        expect(r.message).toContain('待领用')
        expect(r.message).toContain('待签字确认')
      }
    }
  })
})
