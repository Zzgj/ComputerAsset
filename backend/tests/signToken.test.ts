import { describe, expect, it } from 'vitest'

import { isSignTokenRequired, signRecordToken, verifyRecordToken } from '../src/utils/signToken'

describe('signRecordToken', () => {
  it('同一 recordId 生成稳定 token', () => {
    expect(signRecordToken(1582)).toBe(signRecordToken(1582))
  })

  it('不同 recordId 生成不同 token', () => {
    expect(signRecordToken(1)).not.toBe(signRecordToken(2))
  })

  it('token 为 32 位十六进制', () => {
    expect(signRecordToken(42)).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('verifyRecordToken', () => {
  it('正确 token 通过校验', () => {
    const id = 1582
    expect(verifyRecordToken(id, signRecordToken(id))).toBe(true)
  })

  it('大小写不敏感', () => {
    const id = 7
    expect(verifyRecordToken(id, signRecordToken(id).toUpperCase())).toBe(true)
  })

  it('错误 token 被拒绝', () => {
    expect(verifyRecordToken(1582, signRecordToken(1583))).toBe(false)
    expect(verifyRecordToken(1582, 'deadbeef')).toBe(false)
    expect(verifyRecordToken(1582, '')).toBe(false)
  })

  it('缺省 / 非字符串一律拒绝（这是防枚举的关键）', () => {
    expect(verifyRecordToken(1582, undefined)).toBe(false)
    expect(verifyRecordToken(1582, null)).toBe(false)
    expect(verifyRecordToken(1582, 123)).toBe(false)
  })
})

describe('isSignTokenRequired', () => {
  it('默认开启', () => {
    const prev = process.env.SIGN_LINK_STRICT
    delete process.env.SIGN_LINK_STRICT
    expect(isSignTokenRequired()).toBe(true)
    if (prev !== undefined) process.env.SIGN_LINK_STRICT = prev
  })

  it('SIGN_LINK_STRICT=0 可临时关闭（灰度升级用）', () => {
    const prev = process.env.SIGN_LINK_STRICT
    process.env.SIGN_LINK_STRICT = '0'
    expect(isSignTokenRequired()).toBe(false)
    process.env.SIGN_LINK_STRICT = 'false'
    expect(isSignTokenRequired()).toBe(false)
    if (prev === undefined) delete process.env.SIGN_LINK_STRICT
    else process.env.SIGN_LINK_STRICT = prev
  })
})
