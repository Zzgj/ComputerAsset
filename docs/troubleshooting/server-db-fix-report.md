# 服务器数据库修复报告

> **⚠ 历史存档（2026-12-07 标注）**
> 本文记录的是对 `C:\Users\zhang_gujing\Desktop\dev.db` 的修复，
> 该文件**只是排查副本，与线上无关**。线上真实库位于
> `C:\ComputerAsset-releases\deploy-package\backend\data\dev.db`，已另行修复。
> 文中「5 个接口全部恢复 200」是在副本上验证的结论。
> **当前请以 [`ops-tool-guide.md`](./ops-tool-guide.md) 为准。**
> 保留本文仅为记录根因分析过程（迁移账目与真实结构脱节）。

> 执行时间：2026-12-06 12:22 ~ 12:28
> 目标数据库：`C:\Users\zhang_gujing\Desktop\dev.db`
> 本地部署包：`D:\ComputerAsset\deploy-package`
> 结论：**已修复，5 个接口全部恢复 200，历史数据零丢失**

## 一、问题定位

### 真实原因（与首次判断不同）

服务器库的 `_prisma_migrations` 只有 **15 条**记录，**完全没有** `20261203090000_add_record_fault_description` 这一条。
也就是说，服务器上的 `backend\prisma\migrations` 目录没有随部署包更新。

`prisma migrate deploy` 的判定逻辑是「账目里没有的迁移才执行」——但它在读取迁移目录时，
如果目录里根本没有这个迁移文件夹，就会认为「16 个迁移都已应用」或「无待执行迁移」，
输出 `No pending migrations to apply` 并返回 **0**，部署脚本据此显示 `[OK] Migration done`。

所以故障链条是：

```text
升级时只替换了 backend\dist 与 node_modules
        ↓
backend\prisma\migrations 仍是旧的（15 个迁移）
        ↓
migrate deploy 认为无待执行迁移，返回 0
        ↓
deploy.bat 显示 [OK] Migration done
        ↓
Prisma Client 是新的（含 faultDescription），SQLite 库是旧的（无该列）
        ↓
全字段查询接口 500：SQLITE_ERROR: no such column: main.AssetRecord.faultDescription
        ↓
资产列表正常（records 子查询只 select actionDate/action），仪表盘全空
```

### 修复前实测数据

| 项目 | 修复前 |
| --- | --- |
| `AssetRecord` 列 | 无 `faultDescription` |
| `_prisma_migrations` 记录数 | 15 |
| 缺失的迁移 | `20261203090000_add_record_fault_description` |
| Asset / AssetRecord | 383 / 1025 |
| RepairRecord / User / OperationLog / Employee | 2 / 6 / 2431 / 314 |
| 文件 sha256 | `892b7b724cdc0de4791db7e1a655067e52f149af41efeba64431a3838f2e94fb` |

## 二、修复过程

### 安全措施

1. **同目录备份**：`C:\Users\zhang_gujing\Desktop\dev.db.bak.20261206122518`（6004736 字节，sha256 与原件完全一致）
2. **副本演练**：先在项目内副本上执行迁移并验证，确认无误后才动真实文件
3. **写回前确认无进程占用**：3000 端口运行的是本机开发服务，与桌面库无关
4. **写回后逐项校验**：重新从真实路径复制并读取，确认内容正确

### 执行的修复

使用部署包自带的 Prisma CLI，按官方迁移口径重放（**不是**手工补列）：

```bat
cd /d D:\ComputerAsset\deploy-package\backend
set DATABASE_URL=file:../../tmp_dbfix/target.db
node node_modules\prisma\build\index.js migrate deploy
```

输出：

```text
16 migrations found in prisma/migrations
Applying migration `20261203090000_add_record_fault_description`
All migrations have been successfully applied.
```

> 为什么必须重放迁移而不是只补列：
> 只 `ALTER TABLE ADD COLUMN` 会让 `_prisma_migrations` 仍缺这条记录。
> 下次部署包更新后 `migrate deploy` 会再次尝试执行该迁移，直接报
> `duplicate column name: faultDescription`，把问题从「接口 500」变成「迁移失败无法启动」。
> 重放迁移同时完成三件事：补列 + 回填历史数据 + 写入迁移账目。

### 迁移实际执行的动作

```sql
-- 1. 补列
ALTER TABLE "AssetRecord" ADD COLUMN "faultDescription" TEXT;

-- 2. 回填历史数据（按 assetId + startDate = actionDate 精确匹配）
UPDATE "AssetRecord"
SET "faultDescription" = (
  SELECT r."faultDescription" FROM "RepairRecord" r
  WHERE r."assetId" = "AssetRecord"."assetId"
    AND r."startDate" = "AssetRecord"."actionDate"
  ORDER BY r."id" DESC LIMIT 1
)
WHERE "AssetRecord"."action" = 'repair'
  AND "AssetRecord"."faultDescription" IS NULL;

-- 3. Prisma 自动写入 _prisma_migrations 记录
```

## 三、修复后验证

### 结构

| 项目 | 修复后 |
| --- | --- |
| `faultDescription` 列 | 存在（TEXT） |
| `_prisma_migrations` 记录数 | **16**（新增 `20261203090000_add_record_fault_description`，`finished_at` 有值、`rolled_back_at` 为 NULL） |

### 历史数据回填

两条历史送修流转记录的故障描述已从 `RepairRecord` 精确回填：

| AssetRecord.id | assetId | faultDescription |
| --- | --- | --- |
| 1577 | 486 | 显示屏偏色，A壳损坏 |
| 1578 | 627 | 硬盘问题 |

### 完整性

- `PRAGMA integrity_check` → **ok**
- `PRAGMA foreign_key_check` → **no orphans**（无孤儿记录）

### 数据量（与修复前逐项对比）

| 表 | 修复前 | 修复后 | 结论 |
| --- | --- | --- | --- |
| Asset | 383 | 383 | 不变 |
| AssetRecord | 1025 | 1025 | 不变 |
| RepairRecord | 2 | 2 | 不变 |
| User | 6 | 6 | 不变 |
| OperationLog | 2431 | 2432 | +1（本次登录验证产生，正常审计） |
| Employee | 314 | 314 | 不变 |

### 接口验证（用修复后的真实库启动服务）

| 接口 | 修复前 | 修复后 |
| --- | --- | --- |
| `GET /api/health` | 200 | 200 |
| `POST /api/auth/login` | 200 | 200 |
| `GET /api/dashboard/stats` | 500 | **200** |
| `GET /api/dashboard/notifications` | 500 | **200** |
| `GET /api/dashboard/recent-records` | 500 | **200**（10 条） |
| `GET /api/records?page=1&pageSize=20` | 500 | **200**（20 条） |
| `GET /api/assets?page=1&pageSize=5` | 200 | **200**（5 条） |

启动日志无 schema drift 告警，说明结构已与 Prisma schema 完全一致。

## 四、服务器上必须同步做的事

数据库已修好，但**服务器上的迁移目录仍是旧的**，这是根因所在。如果不补，下次升级还会复发。

### 必须替换的文件（从本地 `D:\ComputerAsset\deploy-package` 复制到服务器）

```text
deploy-package\backend\prisma\migrations\20261203090000_add_record_fault_description\
        →  服务器 backend\prisma\migrations\20261203090000_add_record_fault_description\
```

整个 `backend\prisma\migrations` 目录一起覆盖更稳妥。

### 同时建议替换（含本次新增的自检能力）

```text
deploy-package\backend\dist\                      →  服务器 backend\dist\
deploy-package\backend\node_modules\.prisma\      →  服务器 backend\node_modules\.prisma\
deploy-package\backend\.env.example               →  服务器 backend\.env.example（新增 SCHEMA_AUTO_REPAIR 说明）
deploy-package\deploy.bat                         →  服务器 deploy.bat（新增结构校验步骤）
deploy-package\upgrade.bat                        →  服务器 upgrade.bat（新增结构校验步骤）
deploy-package\fix-database.bat                   →  服务器根目录（一键修复工具）
deploy-package\fix-database-README.txt            →  服务器根目录
```

> 注意：`backend\data\` 与 `backend\.env` 不要覆盖，那是数据与配置。

### 替换后验证

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend
node dist\cli\repair-schema.js --check
```

预期输出：`[OK] 数据库结构与 Prisma schema 一致`

## 五、后续避免复发

1. **升级必须整体替换 `backend\prisma`**：只换 `dist` 与 `node_modules` 会导致「代码新、迁移目录旧、库更旧」
2. **部署脚本已加固**：`deploy.bat` 的 `[5b]` 与 `upgrade.bat` 的 `[10b]` 步骤会用 PRAGMA 校验真实结构，不一致时计入 `FAIL` 并明确告警，不再「假成功」
3. **服务启动自检**：v1.6.6+ 启动时自动比对真实列与 schema，缺可空列自动补列 + 回填；本次已实测生效
4. **一键修复工具**：`fix-database.bat` 放在部署包根目录，出问题双击即可体检并修复
5. **定期备份**：本次修复前已生成 `dev.db.bak.20261206122518`，建议保留到确认业务正常后再清理

## 六、遗留备份文件

| 文件 | 位置 | 说明 |
| --- | --- | --- |
| `dev.db.bak.20261206122518` | `C:\Users\zhang_gujing\Desktop\` | 修复前完整备份，sha256 `892b7b72...`，可回滚 |

回滚方式（如业务验证发现异常）：停止服务 → 把该备份改名为 `dev.db` 覆盖 → 重启。
注意回滚后接口会重新报 `no such column`，因为回滚的是未修复版本。

## 七、过程中发现的环境问题（重要）

沙箱工具链存在**绝对路径重定向**：

- bash 的 `/c/Users/...` 映射到真实 `C:\Users\...`（正常）
- Python / Node 里写 `C:\Users\...` 会被解析为 `D:\c\Users\...`（错误）

本次因此产生过一个误建的空库 `D:\c\Users\zhang_gujing\Desktop\dev.db`（266KB，已删除），
真实桌面库全程未被误改（sha256 与 mtime 已多次交叉确认）。

**后续操作建议**：处理项目外数据库时，一律「复制进项目 → 用相对路径处理 → 写回」，
不要直接把 `C:\...` 绝对路径传给 Prisma / Python。
