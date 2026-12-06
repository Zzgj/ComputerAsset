import { z } from 'zod'

const intish = z.coerce.number().int().positive()

const baseFlow = z.object({
  requestId: z.string().min(1),
  assetId: intish,
  remark: z.string().optional(),
})

export const CheckOutSchema = baseFlow.extend({
  userName: z.string().trim().min(1),
  departmentId: intish,
  employeeId: intish.optional(),
  ignoreConflict: z.union([z.boolean(), z.literal('true'), z.literal('1')]).optional(),
})

export const AssignSchema = baseFlow.extend({
  userName: z.string().trim().min(1),
  departmentId: intish,
  employeeId: intish.optional(),
})

export const CancelAssignSchema = baseFlow

export const PickUpSchema = baseFlow

export const LendSchema = baseFlow.extend({
  userName: z.string().trim().min(1),
  departmentId: intish,
  employeeId: intish.optional(),
  expectedReturnDate: z.string().min(1),
  ignoreConflict: z.union([z.boolean(), z.literal('true'), z.literal('1')]).optional(),
})

export const ReturnSchema = baseFlow.extend({
  /** 归还后设备状态：在库（默认）/ 维修中 / 已报废 */
  targetStatus: z.enum(['in_stock', 'in_repair', 'retired']).optional(),
  /** 转入维修中时的故障描述 */
  faultDescription: z.string().optional(),
  /** 转入维修中时的维修商，缺省记为「待定」 */
  repairVendor: z.string().optional(),
})

export const RepairSchema = baseFlow.extend({
  faultDescription: z.string().trim().min(1),
  repairVendor: z.string().trim().min(1),
})

export const RetireSchema = baseFlow

export const ConfirmSignatureSchema = z.object({
  recordId: intish,
  signatureImage: z.string().regex(/^data:image\//, 'Invalid signature image'),
  /** 签字链接携带的防枚举签名，见 utils/signToken.ts */
  signToken: z.string().optional(),
})

export const ManualRecordSchema = z.object({
  requestId: z.string().min(1),
  assetId: intish,
  userName: z.string().trim().min(1),
  departmentId: intish,
  employeeId: intish.optional(),
  actionDate: z.string().min(1),
  remark: z.string().optional(),
})

export const ResetSignatureSchema = z.object({
  requestId: z.string().min(1),
  recordId: intish,
  remark: z.string().optional(),
})
