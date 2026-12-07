import 'dotenv/config'

import fs from 'fs'
import path from 'path'

import { prisma } from '../prisma'
import {
  defaultSchemaPath,
  detectSchemaDrift,
  repairSchemaDrift,
  resolveDatabaseFilePath,
} from '../bootstrap/schemaGuard'

/**
 * 数据库结构自检 / 修复 CLI。
 *
 * 用法（在 backend 目录执行，读取同目录 .env）：
 *   node dist/cli/repair-schema.js            # 只体检，有差异则退出码 1
 *   node dist/cli/repair-schema.js --check    # 同上（部署脚本用这个）
 *   node dist/cli/repair-schema.js --fix      # 自动补齐可空列后复查
 *   node dist/cli/repair-schema.js --dry-run  # 只打印将执行的 ALTER 语句
 *
 * 存在的意义：`prisma migrate deploy` 只看 _prisma_migrations 账目。当账目
 * 显示已应用、真实库却缺列时，它会输出「No pending migrations to apply」
 * 并返回 0，部署脚本误判成功，随后所有全字段查询 500。
 */

type Mode = 'check' | 'fix' | 'dry-run'

function parseMode(argv: string[]): Mode {
  if (argv.includes('--fix')) return 'fix'
  if (argv.includes('--dry-run')) return 'dry-run'
  return 'check'
}

function readSchemaTextSafe(schemaPath: string): string | null {
  try {
    return fs.readFileSync(schemaPath, 'utf8')
  } catch {
    return null
  }
}

async function main(): Promise<number> {
  const mode = parseMode(process.argv.slice(2))
  const databaseUrl = process.env.DATABASE_URL ?? ''
  const databasePath = resolveDatabaseFilePath(databaseUrl)
  const schemaPath = defaultSchemaPath()
  const schemaText = readSchemaTextSafe(schemaPath)

  console.log('ComputerAsset 数据库结构自检')
  console.log(`  DATABASE_URL   ${databaseUrl || '(未设置)'}`)
  console.log(`  实际数据库文件 ${databasePath ?? '(非 file: 连接串)'}`)
  console.log(`  schema.prisma  ${schemaPath}${schemaText ? '' : '  [未读取到]'}`)
  console.log(`  当前工作目录   ${process.cwd()}`)
  console.log('')
  // DATABASE_URL 里的相对路径按 cwd 解析。若不在 backend 目录执行，
  // ./data/dev.db 会指向包根下的另一个文件（通常是空库或不存在），
  // 导致体检结果与真实库无关。
  const backendDir = path.resolve(__dirname, '..', '..')
  if (path.resolve(process.cwd()) !== backendDir) {
    console.log(`[警告] 当前不在 backend 目录（应为 ${backendDir}）`)
    console.log('       DATABASE_URL 若为相对路径，将按当前目录解析，可能连到错误的库。')
    console.log('       建议：cd backend 后再执行本命令。')
    console.log('')
  }

  if (databasePath && !fs.existsSync(databasePath)) {
    console.log(`[警告] 数据库文件不存在：${databasePath}`)
    console.log('       服务启动时会创建空库，届时所有表都会被判为缺失。')
    console.log('       请确认 backend/.env 的 DATABASE_URL 与服务实际使用的库一致。')
    console.log('')
  }

  const drift = await detectSchemaDrift(prisma, schemaText)

  if (drift.pragmaErrors.length > 0) {
    console.log(`[错误] 有 ${drift.pragmaErrors.length} 张表无法探测结构：`)
    for (const p of drift.pragmaErrors.slice(0, 5)) {
      console.log(`        - ${p.table}: ${p.error}`)
    }
    if (drift.pragmaErrors.length > 5) {
      console.log(`        ...（其余 ${drift.pragmaErrors.length - 5} 张省略）`)
    }
    console.log('       说明：这些表的结构未被验证，不能据此判定「一致」。')
    console.log('')
  }

  if (
    drift.missingTables.length === 0 &&
    drift.missingColumns.length === 0 &&
    drift.pragmaErrors.length === 0
  ) {
    console.log('[OK] 数据库结构与 Prisma schema 一致')
    return 0
  }

  if (drift.missingTables.length > 0) {
    console.log(`[错误] 缺少整张表（${drift.missingTables.length}）：`)
    for (const t of drift.missingTables) console.log(`        - ${t}`)
    console.log('       处理：确认 DATABASE_URL 指向正确的库；空库请执行 prisma migrate deploy')
    console.log('')
  }

  if (drift.missingColumns.length > 0) {
    console.log(`[错误] 缺少列（${drift.missingColumns.length}）：`)
    for (const c of drift.missingColumns) {
      console.log(
        `        - ${c.table}.${c.column}  ${c.prismaType} → ${c.sqlType}  [${c.repairable ? '可自动补' : '需人工处理'}]`,
      )
      if (c.reason) console.log(`          ${c.reason}`)
      if (c.backfill.length > 0) console.log('          含历史数据回填（--fix 会按原迁移口径重放）')
    }
    console.log('')
    console.log('       典型症状：SQLITE_ERROR: no such column: main.<表>.<列>')
    console.log('       迁移账目显示已应用、真实库却缺列时，migrate deploy 会静默跳过。')
    console.log('')
  }

  const repairable = drift.missingColumns.filter((c) => c.repairable)

  if (mode === 'dry-run') {
    const { applied, backfilled } = await repairSchemaDrift(prisma, drift, { dryRun: true })
    console.log('[演练] 将执行以下语句（未实际修改）：')
    for (const sql of applied) console.log(`        ${sql};`)
    for (const b of backfilled) {
      console.log(`        -- ${b.column} 数据回填（幂等，仅处理 NULL 行）：`)
      for (const line of b.statement.split('\n')) console.log(`        ${line}`)
    }
    return 1
  }

  if (mode === 'fix') {
    if (repairable.length === 0) {
      if (drift.missingTables.length > 0) {
        console.log('[修复] 缺少整张表，--fix 只补列不建表。请先执行迁移：')
        console.log('       cd backend && node node_modules\\prisma\\build\\index.js migrate deploy')
        console.log('       再运行本命令复查。')
      } else if (drift.missingColumns.length > 0) {
        console.log('[修复] 缺失的列均为非空或无法判定可空性，需人工迁移并回填：')
        for (const c of drift.missingColumns) {
          console.log(`       ALTER TABLE "${c.table}" ADD COLUMN "${c.column}" ${c.sqlType};`)
        }
      } else {
        console.log('[修复] 没有可自动补齐的可空列，请按上面的提示人工处理')
      }
      return 1
    }
    console.log('[修复] 正在补齐可空列 ...')
    const { applied, backfilled, failed } = await repairSchemaDrift(prisma, drift)
    for (const sql of applied) console.log(`        [OK]   ${sql}`)
    for (const b of backfilled) {
      console.log(`        [OK]   ${b.column} 回填 ${b.affected} 行历史数据`)
    }
    for (const f of failed) console.log(`        [FAIL] ${f.column.table}.${f.column.column}: ${f.error}`)

    const after = await detectSchemaDrift(prisma, schemaText)
    console.log('')
    if (
      after.missingTables.length === 0 &&
      after.missingColumns.length === 0 &&
      after.pragmaErrors.length === 0
    ) {
      const rows = backfilled.reduce((sum, b) => sum + b.affected, 0)
      console.log(
        `[OK] 已补齐 ${applied.length} 个列、回填 ${rows} 行历史数据，结构与 Prisma schema 一致`,
      )
      return 0
    }
    console.log('[警告] 仍存在差异，请按上面的提示人工处理')
    return 1
  }

  if (repairable.length > 0) {
    console.log(`[提示] 加 --fix 可自动补齐这 ${repairable.length} 个可空列`)
  }
  return 1
}

main()
  .then(async (code) => {
    await prisma.$disconnect().catch(() => undefined)
    process.exitCode = code
  })
  .catch(async (e) => {
    console.error('[错误]', e instanceof Error ? e.message : String(e))
    await prisma.$disconnect().catch(() => undefined)
    process.exit(1)
  })
