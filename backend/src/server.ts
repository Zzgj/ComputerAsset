import 'dotenv/config'

import path from 'path'
import { spawnSync } from 'child_process'

import { app } from './app'
import { getEnv } from './utils/env'
import { ensureSeed } from './bootstrap/seed'
import { ensureSchemaUpToDate } from './bootstrap/schemaGuard'
import { prisma } from './prisma'
import { logger, formatError } from './utils/logger'

const { PORT } = getEnv()

/**
 * 直接 `node dist/server.js` 启动时（如部署包脚本未先跑迁移），AUTO_MIGRATE=1 兜底跑一次
 * `prisma migrate deploy`，避免 schema 落后引起的运行时崩。
 *
 * 注意：migrate deploy 只比对 _prisma_migrations 账目。账目显示已应用、真实库却缺列时，
 * 它会输出「No pending migrations to apply」并返回 0，所以还需要 ensureSchemaUpToDate
 * 用 PRAGMA 对比真实结构兜底。
 */
function autoMigrate() {
  if (process.env.AUTO_MIGRATE !== '1') return
  const isWin = process.platform === 'win32'
  const cmd = path.resolve(__dirname, '..', 'node_modules', '.bin', isWin ? 'prisma.cmd' : 'prisma')
  logger.info('running prisma migrate deploy', { cmd })
  const result = spawnSync(cmd, ['migrate', 'deploy'], { stdio: 'inherit' })
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy exited with code ${result.status}`)
  }
}

async function main() {
  autoMigrate()

  // 启动即核对真实库结构：缺可空列时自动补齐，避免仪表盘/记录页全字段查询 500
  const schema = await ensureSchemaUpToDate()
  if (schema.missingTables.length > 0 || schema.missingColumns.length > 0) {
    logger.error('database schema is incomplete, related endpoints will fail', {
      databasePath: schema.databasePath,
      missingTables: schema.missingTables,
      missingColumns: schema.missingColumns.map((c) => `${c.table}.${c.column}`),
      hint: 'cd backend && node dist/cli/repair-schema.js --fix',
    })
  }

  await ensureSeed()

  const server = app.listen(PORT, () => {
    logger.info('backend listening', { port: PORT })
  })

  const shutdown = async (signal: string) => {
    logger.info('backend shutting down', { signal })
    server.close()
    await prisma.$disconnect()
    process.exit(0)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((e) => {
  logger.error('backend failed to start', { err: formatError(e) })
  process.exit(1)
})
