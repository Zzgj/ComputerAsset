import { createHmac, timingSafeEqual } from 'crypto'

import { getEnv } from './env'

/**
 * 签字链接的防枚举签名。
 *
 * 背景：`GET /api/operations/signature-record/:id` 与 `POST /confirm-signature`
 * 必须允许未登录的手机访问（扫码签字场景），但 `recordId` 是自增主键，匿名用户可以
 * 顺序遍历拿到员工姓名、部门、园区、资产编号。
 *
 * 方案：二维码里带一个 `signToken = HMAC-SHA256(recordId, JWT_SECRET)` 的前 16 字节，
 * 服务端校验通过才返回数据 / 接受签字。token 由持有 JWT_SECRET 的服务端生成，
 * 匿名用户无法伪造，也无法在不知道 secret 的情况下枚举其他 recordId。
 */

const TOKEN_BYTES = 16

function signKey(): string {
  return getEnv().JWT_SECRET
}

/** 为指定 recordId 生成签字 token（十六进制，32 字符） */
export function signRecordToken(recordId: number): string {
  return createHmac('sha256', signKey()).update(`sign-record:${recordId}`).digest('hex').slice(0, TOKEN_BYTES * 2)
}

/**
 * 校验签字 token。
 * 缺省（未传）时返回 false —— 调用方据此拒绝匿名裸 recordId 访问。
 */
export function verifyRecordToken(recordId: number, token: unknown): boolean {
  if (typeof token !== 'string') return false
  const provided = token.trim().toLowerCase()
  if (provided.length !== TOKEN_BYTES * 2) return false

  const expected = signRecordToken(recordId)
  try {
    return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
  } catch {
    return false
  }
}

/**
 * 兼容开关：`SIGN_LINK_STRICT=0` 可临时关闭校验（仅用于灰度升级期间的老二维码）。
 * 默认开启。
 */
export function isSignTokenRequired(): boolean {
  const raw = process.env.SIGN_LINK_STRICT
  if (raw == null || raw === '') return true
  return !['0', 'false', 'off', 'no'].includes(raw.trim().toLowerCase())
}
