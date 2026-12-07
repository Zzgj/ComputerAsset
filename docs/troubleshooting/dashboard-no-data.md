# 部署后仪表盘无数据 / 500 排障（SQLITE_ERROR: no such column）

> 适用版本：v1.6.6 及之后
> 典型现象：登录正常、**资产列表能看到数据**，但仪表盘空白、出入库记录页报错。

## 一、现象与日志

浏览器端表现：

- 仪表盘统计卡片、通知、最近流转全空
- 出入库记录页（流转记录）列表为空或报错
- 资产列表、资产详情正常

后端控制台日志：

```text
prisma:error SQLITE_ERROR: no such column: main.AssetRecord.faultDescription
[error] request failed {
  method: 'GET',
  path: '/api/dashboard/notifications',
  statusCode: 500,
  message: 'SQLITE_ERROR: no such column: main.AssetRecord.faultDescription'
}
```

同时 `deploy.bat` / `upgrade.bat` 显示 `[OK] Migration done`，看起来一切正常。

## 二、根因

`AssetRecord` 在 v1.6.6 新增了可空列 `faultDescription`（迁移 `20261203090000_add_record_fault_description`）。
Prisma Client 由 `schema.prisma` 生成，**启动时不校验真实库的列**，于是出现下面的错位：

| 层面 | 状态 |
| --- | --- |
| Prisma Client | 已包含 `faultDescription`，`include` 全字段查询会 SELECT 该列 |
| `_prisma_migrations` 账目 | 该迁移记为已应用（`finished_at` 有值、`rolled_back_at` 为 NULL） |
| 真实 SQLite 库 | **没有** `faultDescription` 列 |

此时执行 `prisma migrate deploy` 只会输出：

```text
16 migrations found in prisma/migrations
No pending migrations to apply.
```

并以退出码 0 结束 —— 部署脚本据此判定迁移成功。已实测确认：账目已应用而真实列缺失时，`migrate deploy` **不会**自愈，也不会报错。

### 为什么资产列表正常，仪表盘却 500

Prisma 只为查询实际用到的字段生成 SELECT 列表：

- `GET /api/assets`（资产列表）：`records` 子查询写了 `select: { actionDate, action }`，SQL 里没有 `faultDescription` → 正常
- `GET /api/dashboard/recent-records`、`/api/dashboard/notifications`：`include` 全字段 → SQL 里带 `faultDescription` → 500
- `GET /api/records`（出入库记录）：`include` 全字段 → 同样 500

所以「资产列表有数据、仪表盘没数据」不是前端问题，而是**部分接口命中缺失列**。

### 为什么会缺列

常见来源：

1. 服务器上先跑了旧版本，`_prisma_migrations` 已记录该迁移，但库文件是从更早的备份恢复的
2. 升级时只替换了 `backend\dist` 与 `node_modules`，没有替换 `backend\prisma`（迁移文件缺失 → 无迁移可跑）
3. 迁移执行到一半失败，被人为 `migrate resolve --applied` 打标，实际 SQL 未落库
4. 手工改库 / 用工具删除过列

## 三、修复方式

### 方式一：应用内置自检（v1.6.6+ 已默认启用）

v1.6.6 起，服务启动时会自动比对真实库结构与 `schema.prisma`：

- 缺**可空列**：自动 `ALTER TABLE` 补列，并重放该迁移的幂等回填（只处理 `IS NULL` 行）
- 缺**非空无默认值列**：只打印错误与可执行 SQL，不擅自写入 NULL
- 缺**整张表**：打印错误并提示 `migrate deploy`，不掩盖问题

启动日志会出现：

```json
{"level":"warn","msg":"database schema drift auto-repaired",
 "statements":["ALTER TABLE \"AssetRecord\" ADD COLUMN \"faultDescription\" TEXT"],
 "backfills":["AssetRecord.faultDescription: 4 row(s)"]}
```

只要重启一次服务即可自愈，无需手工改库。

### 方式二：命令行体检 / 修复

在服务器 `backend` 目录执行：

```bat
REM 只体检（有差异返回退出码 1，适合放进部署流水线）
node dist\cli\repair-schema.js --check

REM 查看将执行哪些 SQL，不改库
node dist\cli\repair-schema.js --dry-run

REM 自动补齐可空列并回填历史数据
node dist\cli\repair-schema.js --fix
```

输出示例：

```text
ComputerAsset 数据库结构自检
  DATABASE_URL   "file:./data/dev.db"
  实际数据库文件 D:\ComputerAsset\backend\data\dev.db
  schema.prisma  D:\ComputerAsset\backend\prisma\schema.prisma

[错误] 缺少列（1）：
        - AssetRecord.faultDescription  String → TEXT  [可自动补]
          含历史数据回填（--fix 会按原迁移口径重放）

[修复] 正在补齐可空列 ...
        [OK]   ALTER TABLE "AssetRecord" ADD COLUMN "faultDescription" TEXT
        [OK]   AssetRecord.faultDescription 回填 4 行历史数据

[OK] 已补齐 1 个列、回填 4 行历史数据，结构与 Prisma schema 一致
```

> 注意「实际数据库文件」这一行。SQLite 的 `file:./data/dev.db` 是相对**当前工作目录**解析的，
> 从别的目录启动会指向另一个库文件，这也是「迁移说成功、数据却没变」的常见原因。

### 方式三：手工执行 SQL（无法使用上面两种方式时）

停服务后，用任意 SQLite 工具（如 DB Browser for SQLite）打开 `backend\data\dev.db` 执行：

```sql
ALTER TABLE "AssetRecord" ADD COLUMN "faultDescription" TEXT;

UPDATE "AssetRecord"
SET "faultDescription" = (
  SELECT r."faultDescription"
  FROM "RepairRecord" r
  WHERE r."assetId" = "AssetRecord"."assetId"
    AND r."startDate" = "AssetRecord"."actionDate"
  ORDER BY r."id" DESC
  LIMIT 1
)
WHERE "AssetRecord"."action" = 'repair'
  AND "AssetRecord"."faultDescription" IS NULL;
```

也可以让 Prisma 代跑（在 `backend` 目录）：

```bat
echo ALTER TABLE "AssetRecord" ADD COLUMN "faultDescription" TEXT; > fix.sql
node node_modules\prisma\build\index.js db execute --file fix.sql
del fix.sql
```

**只补列不回填**会让历史送修记录的「故障描述」显示为空（数据本身没丢，仍在 `RepairRecord`），
所以务必把上面的 `UPDATE` 一起执行。

### 不要用的做法

```bat
REM 对「已完成」的迁移无效：报 P3012 cannot be rolled back because it is not in a failed state
node node_modules\prisma\build\index.js migrate resolve --rolled-back 20261203090000_add_record_fault_description
```

`migrate resolve --rolled-back` 只对 `finished_at` 为 NULL 的失败迁移有效。账目已完成时它会直接报错，
需要先用 `migrate resolve --applied` 之外的手段修正账目，成本高且易错，因此优先用上面的自检。

## 四、验证修复

```bat
REM 1) 结构一致
node dist\cli\repair-schema.js --check

REM 2) 接口恢复（登录后带 token）
curl -H "Authorization: Bearer <token>" http://127.0.0.1:3000/api/dashboard/recent-records
curl -H "Authorization: Bearer <token>" http://127.0.0.1:3000/api/dashboard/notifications
curl -H "Authorization: Bearer <token>" "http://127.0.0.1:3000/api/records?page=1&pageSize=20"
```

三个接口都返回 200 且带数据即修复完成；浏览器强制刷新（Ctrl+F5）后仪表盘恢复。

## 五、如何避免再次发生

- 升级时**必须整体替换** `backend\prisma`（迁移目录）与 `backend\node_modules\.prisma`（Client），
  只换 `dist` 会导致「代码新、库旧」
- 部署/升级脚本已内置 `repair-schema.js --fix` 校验步骤，出现 `[WARN] Database structure still differs`
  时不要忽略，先按提示处理再启动服务
- 迁移文件一旦发布不要再修改；需要调整时新增迁移
- 定期备份 `backend\data\dev.db`，恢复备份后先跑一次 `repair-schema.js --check`

## 六、相关配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `SCHEMA_AUTO_REPAIR` | 开启 | 设为 `0` 时启动只检测并打印错误，不自动补列 |
| `AUTO_MIGRATE` | 关闭 | 设为 `1` 时启动先跑 `prisma migrate deploy` |
| `PRISMA_SCHEMA_PATH` | `backend/prisma/schema.prisma` | 自检比对用的 schema 路径 |

## 七、本次修复涉及的文件

- `backend/src/bootstrap/schemaGuard.ts`：结构检测 + 幂等补列 + 回填
- `backend/src/cli/repair-schema.ts`：`--check` / `--dry-run` / `--fix` 命令行
- `backend/src/server.ts`：启动时接入自检
- `backend/tests/schema-guard.test.ts`：14 项契约测试
- `deploy/package-scripts/deploy.bat`、`upgrade.bat`：迁移后增加真实结构校验步骤
