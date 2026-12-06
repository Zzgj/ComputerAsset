import { describe, expect, it } from 'vitest'


import { RepairSchema, ReturnSchema } from '../src/routes/operations.schemas'

/**
 * 归还「选择设备状态」与送修「故障描述入流转记录」的契约测试。
 * 这些断言锁定 API 形状，防止前端已提交 targetStatus / faultDescription
 * 而后端 zod 把它们剥掉（zod 默认 strip，未声明字段会静默丢弃）。
 */
describe('ReturnSchema', () => {
  const base = { requestId: 'r-1', assetId: 1 }

  it('accepts a plain return without targetStatus (backward compatible)', () => {
    const parsed = ReturnSchema.parse(base)
    expect(parsed.targetStatus).toBeUndefined()
    expect(parsed.remark).toBeUndefined()
  })

  it('keeps targetStatus for in_stock / in_repair / retired', () => {
    for (const status of ['in_stock', 'in_repair', 'retired'] as const) {
      const parsed = ReturnSchema.parse({ ...base, targetStatus: status })
      expect(parsed.targetStatus).toBe(status)
    }
  })

  it('rejects a status outside the supported set', () => {
    expect(() => ReturnSchema.parse({ ...base, targetStatus: 'in_use' })).toThrow()
    expect(() => ReturnSchema.parse({ ...base, targetStatus: 'borrowed' })).toThrow()
  })

  it('keeps faultDescription and repairVendor for the in_repair path', () => {
    const parsed = ReturnSchema.parse({
      ...base,
      targetStatus: 'in_repair',
      faultDescription: '  屏幕碎  ',
      repairVendor: '半边天',
    })
    // 原样保留，由 handler trim；zod 只负责不被 strip
    expect(parsed.faultDescription).toBe('  屏幕碎  ')
    expect(parsed.repairVendor).toBe('半边天')
  })

  it('still requires requestId and a positive assetId', () => {
    expect(() => ReturnSchema.parse({ assetId: 1 })).toThrow()
    expect(() => ReturnSchema.parse({ requestId: 'r', assetId: 0 })).toThrow()
  })
})

describe('RepairSchema', () => {
  it('trims faultDescription and repairVendor', () => {
    const parsed = RepairSchema.parse({
      requestId: 'r-1',
      assetId: 3,
      faultDescription: '  无法开机  ',
      repairVendor: '  苏州光帆兆  ',
    })
    expect(parsed.faultDescription).toBe('无法开机')
    expect(parsed.repairVendor).toBe('苏州光帆兆')
  })

  it('rejects blank faultDescription or repairVendor', () => {
    expect(() =>
      RepairSchema.parse({ requestId: 'r', assetId: 1, faultDescription: '   ', repairVendor: 'v' }),
    ).toThrow()
    expect(() =>
      RepairSchema.parse({ requestId: 'r', assetId: 1, faultDescription: 'd', repairVendor: '  ' }),
    ).toThrow()
  })
})

describe('return target status semantics', () => {
  /** 与 operations.ts 中 handler 保持一致的纯函数镜像，锁定状态映射规则 */
  function resolveReturnPlan(targetStatus: string | undefined, faultDescription: string | undefined) {
    const status = targetStatus ?? 'in_stock'
    if (status === 'in_repair' && !String(faultDescription ?? '').trim()) {
      return { error: '归还后状态选择「维修中」时必须填写故障描述' }
    }
    const createsRepairRecord = status === 'in_repair'
    const keepsDepartment = status === 'in_repair'
    return { status, createsRepairRecord, keepsDepartment }
  }

  it('defaults to in_stock and releases the department', () => {
    expect(resolveReturnPlan(undefined, undefined)).toMatchObject({
      status: 'in_stock',
      createsRepairRecord: false,
      keepsDepartment: false,
    })
  })

  it('in_repair requires a fault description and creates a repair record', () => {
    expect(resolveReturnPlan('in_repair', '  ').error).toBeTruthy()
    expect(resolveReturnPlan('in_repair', '键盘失灵')).toMatchObject({
      status: 'in_repair',
      createsRepairRecord: true,
      keepsDepartment: true,
    })
  })

  it('retired keeps the audit trail but does not open a repair', () => {
    expect(resolveReturnPlan('retired', undefined)).toMatchObject({
      status: 'retired',
      createsRepairRecord: false,
      keepsDepartment: false,
    })
  })
})
