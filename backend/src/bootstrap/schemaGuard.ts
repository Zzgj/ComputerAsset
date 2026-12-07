import fs from 'fs'
import path from 'path'

import { Prisma } from '@prisma/client'

import { prisma } from '../prisma'
import { logger } from '../utils/logger'

/**
 * 数据库结构自检（schema drift guard）。
 *
 * 背景：Prisma Client 由 `schema.prisma` 生成，启动时不会校验 SQLite 真实列。
 * 一旦 `_prisma_migrations` 把某个迁移记为已应用、但库里实际缺列（手工改库、
 * 从旧库恢复、迁移中途失败后被打标等），`prisma migrate deploy` 只会输出
 * 「No pending migrations to apply」并返回 0，部署脚本于是显示成功，而所有
 * 全字段查询（仪表盘、出入库记录）都会 500：
 *   SQLITE_ERROR: no such column: main.AssetRecord.faultDescription
 *
 * 这里在启动时用 PRAGMA 对比真实列与 Prisma DMMF：
 *  - 可空列：自动 ALTER TABLE 补列，并重放该迁移的幂等数据回填（见 KNOWN_BACKFILLS）
 *  - 非空且无默认值的列：只报告不擅自动手，避免把 NULL 写进必填字段
 */

/** Prisma 标量类型 → SQLite 列类型；枚举在 SQLite 中存 TEXT。 */
const SQLITE_TYPE_BY_PRISMA_TYPE: Record<string, string> = {
  Int: 'INTEGER',
  BigInt: 'BIGINT',
  Float: 'REAL',
  Decimal: 'DECIMAL',
  Boolean: 'BOOLEAN',
  DateTime: 'DATETIME',
  String: 'TEXT',
  Json: 'JSONB',
  Bytes: 'BLOB',
}

const ENUM_SQLITE_TYPE = 'TEXT'

/**
 * 已知需要数据回填的列。
 *
 * 补列只能让查询不再报错，历史行的新列仍是 NULL。若原迁移里带 UPDATE 回填，
 * 这里必须按同样口径重放，否则「补列成功」会静默丢数据（送修记录的故障描述
 * 全部变成空）。语句必须幂等：只处理 IS NULL 的行，不覆盖新写入的值。
 */
const KNOWN_BACKFILLS: Record<string, string[]> = {
  'AssetRecord.faultDescription': [
    `UPDATE "AssetRecord"
SET "faultDescription" = (
  SELECT r."faultDescription"
  FROM "RepairRecord" r
  WHERE r."assetId" = "AssetRecord"."assetId"
    AND r."startDate" = "AssetRecord"."actionDate"
  ORDER BY r."id" DESC
  LIMIT 1
)
WHERE "AssetRecord"."action" = 'repair'
  AND "AssetRecord"."faultDescription" IS NULL`,
  ],
}

export type SchemaGuardClient = Pick<typeof prisma, '$queryRawUnsafe' | '$executeRawUnsafe'>

export type MissingColumn = {
  model: string
  table: string
  column: string
  prismaType: string
  sqlType: string
  /** 仅可空列允许自动补；非空无默认值的列必须走正式迁移并回填 */
  repairable: boolean
  reason?: string
  /** 补列后需要重放的幂等回填语句 */
  backfill: string[]
}

export type SchemaDrift = {
  missingTables: string[]
  missingColumns: MissingColumn[]
  /**
   * PRAGMA 探测失败的表。非空表示「无法确认结构」，
   * 调用方必须视为未通过，不能当成「一致」。
   */
  pragmaErrors: Array<{ table: string; error: string }>
}

export type BackfillOutcome = {
  column: string
  statement: string
  affected: number
}

export type SchemaGuardResult = {
  databasePath: string | null
  schemaPath: string
  schemaLoaded: boolean
  autoRepair: boolean
  missingTables: string[]
  missingColumns: MissingColumn[]
  /** 无法探测的表；非空表示结构未经验证 */
  pragmaErrors: Array<{ table: string; error: string }>
  repaired: string[]
  backfilled: BackfillOutcome[]
  repairFailed: Array<{ column: MissingColumn; error: string }>
}

type FieldShape = { optional: boolean; hasDefault: boolean }

/** 只解析模型字段的可空性与默认值，够用即可，不追求完整 Prisma 语法。 */
export function parseSchemaFieldShapes(schemaText: string): Map<string, FieldShape> {
  const shapes = new Map<string, FieldShape>()
  let model: string | null = null

  for (const rawLine of schemaText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('//')) continue

    const modelStart = line.match(/^model\s+(\w+)\s*\{/)
    if (modelStart) {
      model = modelStart[1]
      continue
    }
    if (model && line.startsWith('}')) {
      model = null
      continue
    }
    if (!model) continue

    // `name Type?` / `name Type[]` / `name Type @default(...)`；@@index 等以 @ 开头不会命中
    const field = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?/)
    if (!field) continue
    const [, name, , isList, isOptional] = field
    if (isList) continue

    shapes.set(`${model}.${name}`, {
      optional: Boolean(isOptional),
      hasDefault: /@default\(/.test(line),
    })
  }

  return shapes
}

export function mapPrismaTypeToSqlite(field: { kind: string; type: string }): string {
  if (field.kind === 'enum') return ENUM_SQLITE_TYPE
  return SQLITE_TYPE_BY_PRISMA_TYPE[field.type] ?? 'TEXT'
}

export function resolveDatabaseFilePath(databaseUrl: string): string | null {
  if (!databaseUrl.startsWith('file:')) return null
  const raw = databaseUrl.slice('file:'.length).split('?')[0]
  if (!raw) return null
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    decoded = raw
  }
  return path.isAbsolute(decoded) ? decoded : path.resolve(process.cwd(), decoded)
}

export function defaultSchemaPath(): string {
  return process.env.PRISMA_SCHEMA_PATH
    ? path.resolve(process.env.PRISMA_SCHEMA_PATH)
    : path.resolve(__dirname, '..', '..', 'prisma', 'schema.prisma')
}

function readSchemaText(schemaPath: string): string | null {
  try {
    return fs.readFileSync(schemaPath, 'utf8')
  } catch {
    return null
  }
}

/** 对比 Prisma DMMF 与 SQLite 真实结构。schemaText 为空时无法判断可空性，全部标记为不可自动修。 */
export async function detectSchemaDrift(
  client: SchemaGuardClient,
  schemaText?: string | null,
): Promise<SchemaDrift> {
  const shapes = schemaText ? parseSchemaFieldShapes(schemaText) : new Map<string, FieldShape>()
  const missingTables: string[] = []
  const missingColumns: MissingColumn[] = []
  const pragmaErrors: Array<{ table: string; error: string }> = []

  const models = Prisma.dmmf?.datamodel?.models ?? []
  for (const model of models) {
    const table = model.dbName ?? model.name
    let rows: Array<{ name?: unknown }> = []
    try {
      rows = await client.$queryRawUnsafe<Array<{ name?: unknown }>>(
        `PRAGMA table_info("${table}")`,
      )
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      pragmaErrors.push({ table, error: message })
      logger.warn('schema drift: pragma failed', { table, error: message })
      continue
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      missingTables.push(table)
      continue
    }

    const existing = new Set(rows.map((r) => String(r.name)))
    for (const field of model.fields) {
      if (field.kind === 'object') continue
      if (existing.has(field.name)) continue

      const shape = shapes.get(`${model.name}.${field.name}`)
      const sqlType = mapPrismaTypeToSqlite(field)
      const repairable = Boolean(shape?.optional)
      missingColumns.push({
        model: model.name,
        table,
        column: field.name,
        prismaType: field.type,
        sqlType,
        repairable,
        reason: repairable
          ? undefined
          : shape
            ? '非空列且无默认值，自动补列会写入 NULL，需手工迁移并回填'
            : '未读取到 schema.prisma，无法判断可空性',
        backfill: KNOWN_BACKFILLS[`${model.name}.${field.name}`] ?? [],
      })
    }
  }

  // 不抛错：服务启动时「库被临时锁住」不应导致整个进程起不来。
  // pragmaErrors 会随结果返回，由调用方决定如何处理：
  //   - ensureSchemaUpToDate：记 error 日志，服务继续启动
  //   - cli/repair-schema：视为「无法确认」，返回非 0，绝不打印 [OK]
  if (models.length > 0 && pragmaErrors.length === models.length) {
    logger.error('schema drift: all PRAGMA probes failed', {
      totalTables: models.length,
      firstError: pragmaErrors[0]?.error ?? 'unknown',
      hint: '检查 DATABASE_URL 是否指向可访问的库，并确认命令在 backend 目录执行',
    })
  }

  return { missingTables, missingColumns, pragmaErrors }
}

async function tableColumns(client: SchemaGuardClient, table: string): Promise<Set<string>> {
  const rows = await client.$queryRawUnsafe<Array<{ name?: unknown }>>(
    `PRAGMA table_info("${table}")`,
  )
  return new Set((Array.isArray(rows) ? rows : []).map((r) => String(r.name)))
}

/**
 * 幂等补列 + 回填。
 * 补列前重新确认列不存在；回填语句只处理 IS NULL 行，重复调用安全。
 */
export async function repairSchemaDrift(
  client: SchemaGuardClient,
  drift: SchemaDrift,
  options: { dryRun?: boolean } = {},
): Promise<{
  applied: string[]
  backfilled: BackfillOutcome[]
  failed: Array<{ column: MissingColumn; error: string }>
}> {
  const applied: string[] = []
  const backfilled: BackfillOutcome[] = []
  const failed: Array<{ column: MissingColumn; error: string }> = []
  const targets = drift.missingColumns.filter((c) => c.repairable)
  if (!targets.length) return { applied, backfilled, failed }

  const columnsByTable = new Map<string, Set<string>>()

  for (const target of targets) {
    if (!columnsByTable.has(target.table)) {
      columnsByTable.set(target.table, await tableColumns(client, target.table))
    }
    const columns = columnsByTable.get(target.table) as Set<string>
    if (columns.has(target.column)) continue

    const sql = `ALTER TABLE "${target.table}" ADD COLUMN "${target.column}" ${target.sqlType}`
    if (options.dryRun) {
      applied.push(sql)
      for (const statement of target.backfill) {
        backfilled.push({ column: `${target.table}.${target.column}`, statement, affected: 0 })
      }
      continue
    }

    try {
      await client.$executeRawUnsafe(sql)
      applied.push(sql)
      columns.add(target.column)
    } catch (e) {
      failed.push({ column: target, error: e instanceof Error ? e.message : String(e) })
      continue
    }

    // 补列成功后再回填：顺序反过来会因列不存在而失败
    for (const statement of target.backfill) {
      try {
        const affected = await client.$executeRawUnsafe(statement)
        backfilled.push({
          column: `${target.table}.${target.column}`,
          statement,
          affected: typeof affected === 'number' ? affected : 0,
        })
      } catch (e) {
        failed.push({ column: target, error: e instanceof Error ? e.message : String(e) })
      }
    }
  }

  return { applied, backfilled, failed }
}

/** 供 server.ts 启动时调用：检测 → 自动补齐可空列并回填 → 复查 → 结构化日志。 */
export async function ensureSchemaUpToDate(
  options: {
    client?: SchemaGuardClient
    schemaPath?: string
    autoRepair?: boolean
  } = {},
): Promise<SchemaGuardResult> {
  const client = options.client ?? prisma
  const schemaPath = options.schemaPath ?? defaultSchemaPath()
  const schemaText = readSchemaText(schemaPath)
  const autoRepair = options.autoRepair ?? process.env.SCHEMA_AUTO_REPAIR !== '0'
  const databasePath = resolveDatabaseFilePath(process.env.DATABASE_URL ?? '')

  let drift = await detectSchemaDrift(client, schemaText)
  const missingTables = drift.missingTables
  const missingColumns = drift.missingColumns
  const repaired: string[] = []
  const backfilled: BackfillOutcome[] = []
  let repairFailed: Array<{ column: MissingColumn; error: string }> = []

  if (missingColumns.some((c) => c.repairable) && autoRepair) {
    const result = await repairSchemaDrift(client, drift)
    repaired.push(...result.applied)
    backfilled.push(...result.backfilled)
    repairFailed = result.failed
    if (result.applied.length > 0) {
      logger.warn('database schema drift auto-repaired', {
        databasePath,
        statements: result.applied,
        backfills: result.backfilled.map((b) => `${b.column}: ${b.affected} row(s)`),
      })
      drift = await detectSchemaDrift(client, schemaText)
    }
  }

  if (drift.pragmaErrors.length > 0) {
    logger.error('database schema could not be fully verified', {
      databasePath,
      failedTables: drift.pragmaErrors.length,
      tables: drift.pragmaErrors.slice(0, 5).map((p) => p.table),
    })
  }

  if (missingTables.length > 0) {
    logger.error('database is missing whole tables', {
      databasePath,
      tables: missingTables,
      hint: 'run `node node_modules/prisma/build/index.js migrate deploy` against the same DATABASE_URL',
    })
  }

  const stillMissing = drift.missingColumns
  if (stillMissing.length > 0) {
    logger.error('database schema still out of date', {
      databasePath,
      columns: stillMissing.map((c) => `${c.table}.${c.column}`),
      // 无论能否自动修，都把可直接执行的 SQL 打出来，便于现场手工处理
      statements: stillMissing.map(
        (c) => `ALTER TABLE "${c.table}" ADD COLUMN "${c.column}" ${c.sqlType};`,
      ),
      needsManualWork: stillMissing.filter((c) => !c.repairable).map((c) => c.reason),
      hint: 'run `node dist/cli/repair-schema.js --fix` on the server for details',
    })
  } else if (
    missingTables.length === 0 &&
    repaired.length === 0 &&
    drift.pragmaErrors.length === 0
  ) {
    logger.debug('database schema is up to date', { databasePath })
  }

  if (repairFailed.length > 0) {
    logger.error('schema drift repair failed', {
      databasePath,
      failures: repairFailed.map((f) => `${f.column.table}.${f.column.column}: ${f.error}`),
    })
  }

  return {
    databasePath,
    schemaPath,
    schemaLoaded: schemaText != null,
    autoRepair,
    missingTables,
    missingColumns: stillMissing,
    pragmaErrors: drift.pragmaErrors,
    repaired,
    backfilled,
    repairFailed,
  }
}
