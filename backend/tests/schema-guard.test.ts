import { describe, expect, it, vi } from 'vitest'
import { Prisma } from '@prisma/client'

import {
  detectSchemaDrift,
  mapPrismaTypeToSqlite,
  parseSchemaFieldShapes,
  repairSchemaDrift,
  resolveDatabaseFilePath,
  type SchemaGuardClient,
} from '../src/bootstrap/schemaGuard'

/**
 * 锁定「迁移账目已应用、真实库缺列」的兜底逻辑。
 *
 * 现场事故：部署后仪表盘与出入库记录全部 500，报
 *   SQLITE_ERROR: no such column: main.AssetRecord.faultDescription
 * 而资产列表正常 —— 列表的 records 子查询只 select 了 actionDate/action，Prisma 只生成
 * 需要的列；仪表盘 recent-records / notifications 是 include 全字段，缺列必炸。
 * prisma migrate deploy 因账目已记该迁移为完成，输出「No pending migrations」直接返回 0。
 */

const SCHEMA_SNIPPET = `
model AssetRecord {
  id               Int                 @id @default(autoincrement())
  remark           String?
  proofImage       String?
  faultDescription String?
  requiredNote     String
}
`

/** 真实 DMMF 中 AssetRecord 的全部列名（枚举/scalar 都算列，关系字段不算） */
const REAL_ASSET_RECORD_COLUMNS = (
  Prisma.dmmf.datamodel.models.find((m) => m.name === 'AssetRecord')?.fields ?? []
)
  .filter((f) => f.kind !== 'object')
  .map((f) => f.name)

function columnsWithout(...dropped: string[]): string[] {
  return REAL_ASSET_RECORD_COLUMNS.filter((c) => !dropped.includes(c))
}

function fakeClient(existingColumns: Record<string, string[]>): SchemaGuardClient & {
  executed: string[]
} {
  const executed: string[] = []
  const client = {
    executed,
    async $queryRawUnsafe<T>(sql: string): Promise<T> {
      const table = sql.match(/PRAGMA table_info\("([^"]+)"\)/)?.[1]
      const cols = table ? existingColumns[table] : undefined
      return (cols ?? []).map((name) => ({ name })) as unknown as T
    },
    async $executeRawUnsafe(sql: string): Promise<number> {
      executed.push(sql)
      const m = sql.match(/ALTER TABLE "([^"]+)" ADD COLUMN "([^"]+)"/)
      if (m) {
        const [, table, column] = m
        existingColumns[table] = [...(existingColumns[table] ?? []), column]
      }
      // 回填语句返回受影响行数，便于断言
      return sql.trimStart().startsWith('UPDATE') ? 4 : 0
    },
  }
  return client as SchemaGuardClient & { executed: string[] }
}

describe('parseSchemaFieldShapes', () => {
  it('marks optional fields and skips block attributes', () => {
    const shapes = parseSchemaFieldShapes(SCHEMA_SNIPPET)
    expect(shapes.get('AssetRecord.remark')?.optional).toBe(true)
    expect(shapes.get('AssetRecord.faultDescription')?.optional).toBe(true)
    expect(shapes.get('AssetRecord.requiredNote')?.optional).toBe(false)
    expect(shapes.get('AssetRecord.id')?.hasDefault).toBe(true)
  })

  it('does not treat @@index as a field', () => {
    const shapes = parseSchemaFieldShapes(`
model Asset {
  id Int @id
  @@index([id])
}
`)
    expect(shapes.has('Asset.@@index')).toBe(false)
    expect(shapes.get('Asset.id')).toBeDefined()
  })
})

describe('mapPrismaTypeToSqlite', () => {
  it('maps scalars and enums to SQLite storage types', () => {
    expect(mapPrismaTypeToSqlite({ kind: 'scalar', type: 'String' })).toBe('TEXT')
    expect(mapPrismaTypeToSqlite({ kind: 'scalar', type: 'Int' })).toBe('INTEGER')
    expect(mapPrismaTypeToSqlite({ kind: 'scalar', type: 'DateTime' })).toBe('DATETIME')
    expect(mapPrismaTypeToSqlite({ kind: 'enum', type: 'AssetStatus' })).toBe('TEXT')
  })
})

describe('resolveDatabaseFilePath', () => {
  it('resolves relative file: urls against cwd and keeps absolute ones', () => {
    const rel = resolveDatabaseFilePath('file:./data/dev.db')
    expect(rel?.endsWith('data\\dev.db') || rel?.endsWith('data/dev.db')).toBe(true)
    expect(resolveDatabaseFilePath('file:/var/lib/app/dev.db')).toBe('/var/lib/app/dev.db')
  })

  it('returns null for non-sqlite urls', () => {
    expect(resolveDatabaseFilePath('postgresql://localhost/db')).toBeNull()
    expect(resolveDatabaseFilePath('')).toBeNull()
  })
})

describe('detectSchemaDrift', () => {
  it('reports the missing nullable column as repairable (the field incident)', async () => {
    const client = fakeClient({ AssetRecord: columnsWithout('faultDescription') })
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)
    const missing = drift.missingColumns.filter((c) => c.table === 'AssetRecord')
    expect(missing.map((c) => c.column)).toEqual(['faultDescription'])
    expect(missing[0].repairable).toBe(true)
    expect(missing[0].sqlType).toBe('TEXT')
  })

  it('reports whole missing tables separately', async () => {
    const client = fakeClient({})
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)
    expect(drift.missingTables).toContain('AssetRecord')
    expect(drift.missingColumns).toHaveLength(0)
  })
})

describe('repairSchemaDrift', () => {
  it('adds the missing nullable column once and is idempotent', async () => {
    const client = fakeClient({ AssetRecord: columnsWithout('faultDescription') })
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)

    const first = await repairSchemaDrift(client, drift)
    expect(first.applied).toEqual([
      'ALTER TABLE "AssetRecord" ADD COLUMN "faultDescription" TEXT',
    ])

    const second = await repairSchemaDrift(client, drift)
    expect(second.applied).toHaveLength(0)
    // 列已存在，第二次不会再 ALTER，也不会再跑回填
    expect(client.executed.filter((s) => s.startsWith('ALTER'))).toHaveLength(1)
  })

  it('replays the migration backfill after adding the column, so history is not lost', async () => {
    const client = fakeClient({ AssetRecord: columnsWithout('faultDescription') })
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)

    const result = await repairSchemaDrift(client, drift)
    expect(result.backfilled).toHaveLength(1)
    expect(result.backfilled[0].column).toBe('AssetRecord.faultDescription')
    expect(result.backfilled[0].affected).toBe(4)

    // 顺序很关键：先 ADD COLUMN，再 UPDATE 回填
    const alterIndex = client.executed.findIndex((s) => s.startsWith('ALTER TABLE'))
    const updateIndex = client.executed.findIndex((s) => s.trimStart().startsWith('UPDATE'))
    expect(alterIndex).toBeGreaterThanOrEqual(0)
    expect(updateIndex).toBeGreaterThan(alterIndex)
    // 回填必须幂等：只处理 NULL 行
    expect(client.executed[updateIndex]).toContain('"faultDescription" IS NULL')
  })

  it('never auto-adds a NOT NULL column without default', async () => {
    // action 在 schema 中是枚举且非空，缺列时必须人工迁移
    const client = fakeClient({ AssetRecord: columnsWithout('action') })
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)
    expect(drift.missingColumns.find((c) => c.column === 'action')?.repairable).toBe(false)
    const result = await repairSchemaDrift(client, drift)
    expect(result.applied).toHaveLength(0)
    expect(client.executed).toHaveLength(0)
  })

  it('dry run reports the SQL without touching the database', async () => {
    const client = fakeClient({ AssetRecord: columnsWithout('faultDescription') })
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)
    const result = await repairSchemaDrift(client, drift, { dryRun: true })
    expect(result.applied).toHaveLength(1)
    expect(result.backfilled).toHaveLength(1)
    expect(client.executed).toHaveLength(0)
  })

  it('keeps going and reports the error when one ALTER fails', async () => {
    const client = fakeClient({ AssetRecord: columnsWithout('faultDescription', 'proofImage') })
    const failing: SchemaGuardClient = {
      $queryRawUnsafe: client.$queryRawUnsafe.bind(client),
      async $executeRawUnsafe(sql: string) {
        if (sql.includes('"proofImage"')) throw new Error('duplicate column name: proofImage')
        return client.$executeRawUnsafe(sql)
      },
    }
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)
    const result = await repairSchemaDrift(failing, drift)
    expect(result.applied).toHaveLength(1)
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0].column.column).toBe('proofImage')
  })
})

describe('detectSchemaDrift without schema file', () => {
  it('marks unknown columns as not auto-repairable instead of guessing', async () => {
    const client = fakeClient({ AssetRecord: columnsWithout('faultDescription') })
    const drift = await detectSchemaDrift(client, null)
    const fault = drift.missingColumns.find((c) => c.column === 'faultDescription')
    expect(fault?.repairable).toBe(false)
    expect(fault?.reason).toContain('schema.prisma')
  })
})

describe('PRAGMA failure handling', () => {
  it('skips a table whose pragma throws instead of crashing the boot', async () => {
    const client: SchemaGuardClient = {
      async $queryRawUnsafe() {
        throw new Error('database is locked')
      },
      async $executeRawUnsafe() {
        return 0
      },
    }
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const drift = await detectSchemaDrift(client, SCHEMA_SNIPPET)
    expect(drift.missingTables).toHaveLength(0)
    expect(drift.missingColumns).toHaveLength(0)
    spy.mockRestore()
  })
})
