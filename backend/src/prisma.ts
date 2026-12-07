import { PrismaClient } from '@prisma/client'
import { PrismaLibSql } from '@prisma/adapter-libsql'

import { getEnv } from './utils/env'
import { logger } from './utils/logger'

// PrismaClient 在开发环境下避免重复创建（ts/tsx 可能触发多次加载）
const globalForPrisma = global as unknown as { prisma?: PrismaClient }

function createClient() {
  // 数据库客户端只依赖 DATABASE_URL。这里刻意不调用 getEnv()：它还会强制要求
  // JWT_SECRET，而只读工具（cli/repair-schema）不该因为缺少无关的密钥就无法运行。
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('[env] Missing required env var: DATABASE_URL')

  const base = new PrismaClient({
    adapter: new PrismaLibSql({ url: databaseUrl }),
    log: ['error', 'warn'],
  })

  // 仅在非生产环境启用慢查询监控，避免内网生产环境噪音
  const nodeEnv = process.env.NODE_ENV ?? 'development'
  const slowQueryMs = Number(process.env.SLOW_QUERY_MS ?? '200')
  const slowQueryEnabled = Number.isFinite(slowQueryMs) && slowQueryMs > 0

  if (nodeEnv !== 'production' && slowQueryEnabled) {
    return base.$extends({
      query: {
        $allModels: {
          async $allOperations({ operation, model, args, query }) {
            const start = Date.now()
            try {
              return await query(args)
            } finally {
              const elapsed = Date.now() - start
              if (elapsed > slowQueryMs) {
                logger.warn('slow prisma query', {
                  model,
                  operation,
                  elapsedMs: elapsed,
                })
              }
            }
          },
        },
      },
    }) as unknown as PrismaClient
  }

  return base
}

export const prisma = globalForPrisma.prisma ?? createClient()

if (!globalForPrisma.prisma) globalForPrisma.prisma = prisma

/** 供 getEnv() 复用：确保启动时仍会校验必需的 JWT_SECRET。 */
export function assertServerEnv(): void {
  getEnv()
}
