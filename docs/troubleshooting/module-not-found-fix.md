# MODULE_NOT_FOUND 处置：服务器是旧包，用最小化修复

> 更新时间：2026-12-06
> 报错：`Error: Cannot find module 'C:\ComputerAsset-releases\deploy-package\backend\dist\cli\repair-schema.js'`

## 一、这个报错说明什么

`repair-schema.js` 是本次补丁新增的自检工具。服务器上找不到它，只有一种可能：
**服务器上的 deploy-package 还是旧包，没被替换过。**

这同时也印证了故障根因：服务器不只是缺 `dist\cli`，
更关键的是 `backend\prisma\migrations` 也只有 15 个迁移目录，
缺 `20261203090000_add_record_fault_description`。

所以现在的处境是：

| 项目 | 服务器现状 | 说明 |
| --- | --- | --- |
| `dist\cli\repair-schema.js` | 不存在 | 旧包没有这个文件 |
| `prisma\migrations` | 15 个 | 缺新迁移，是根因 |
| 数据库 `AssetRecord` | 缺 `faultDescription` 列 | 接口 500 的直接原因 |
| `node_modules\prisma` | 存在 | 部署包一直带，可以用来跑迁移 |

好消息：**不需要全量升级也能修好。** 缺的只是一个迁移目录。

## 二、最快的修法（3 分钟，不动代码）

我用你服务器的情况做了完整模拟验证（旧包 + 15 个迁移 + 库缺列），
确认下面这个流程可行。交付包已生成：`db-fix-legacy.zip`（4760 字节）。

### 步骤

1. **停服务**

```bat
cd /d C:\ComputerAsset-releases\deploy-package
stop.bat
```

2. **把交付包内容解压到服务器 deploy-package 根目录**

解压后目录应与 `deploy.bat` 同级：

```text
C:\ComputerAsset-releases\deploy-package\
    ├─ deploy.bat
    ├─ stop.bat
    ├─ backend\
    ├─ fix-database-legacy.bat          ← 新增
    ├─ fix-database-legacy-README.txt   ← 新增
    └─ prisma-migrations\               ← 新增
        └─ 20261203090000_add_record_fault_description\
            └─ migration.sql
```

3. **双击 `fix-database-legacy.bat`**

脚本会依次执行：

```text
[1/5] 停服务（调用同目录 stop.bat）
[2/5] 备份 backend\data\dev.db 为 dev.db.bak.<时间戳>
[3/5] 把 prisma-migrations\20261203090000_... 复制到 backend\prisma\migrations\
[4/5] 执行 prisma migrate deploy
        → 补 faultDescription 列 + 回填历史故障描述 + 写入迁移账目
[5/5] 用 prisma db execute 输出 AssetRecord 表结构，人工确认列已存在
```

4. **确认 `[5/5]` 输出里有 `faultDescription`**

5. **启动服务并刷新**

```bat
cd /d C:\ComputerAsset-releases\deploy-package
deploy.bat
```

浏览器 Ctrl+F5 强制刷新，仪表盘应有数据。

## 三、我在旧包环境实测的结果

模拟环境严格对齐你的服务器：删除 `dist\cli`、迁移目录只留 15 个、库删掉该列、账目删掉该记录。

脚本实际输出（节选）：

```text
[2/5] 备份数据库
  [OK] Backup: ...\backend\data\dev.db.bak.2026-12-06130546.30

[3/5] 补齐缺失的迁移目录
  [OK] Copied 20261203090000_add_record_fault_description

[4/5] 执行 prisma migrate deploy
  16 migrations found in prisma/migrations
  Applying migration `20261203090000_add_record_fault_description`
  All migrations have been successfully applied.
```

执行后数据库状态：

| 检查项 | 结果 |
| --- | --- |
| `faultDescription` 列 | 存在（TEXT） |
| `_prisma_migrations` 记录数 | 15 → **16** |
| 该迁移账目 | `finished_at` 有值、`rolled_back_at` 为 NULL |
| 历史故障描述回填 | 4 条全部回填成功 |
| `PRAGMA integrity_check` | **ok** |

回填的具体数据：

```text
(1577, '显示屏偏色，A壳损坏')
(1578, '硬盘问题')
(1592, '123123123')
(1601, '123123123')
```

## 四、为什么这样能修好

`prisma migrate deploy` 的判定逻辑是：**账目里没有的迁移才执行**。
服务器迁移目录里根本没有那个迁移文件夹，所以它认为「无事可做」，
输出 `No pending migrations to apply` 并返回 0 —— 部署脚本据此显示成功。

把迁移目录补上再跑，它就会真正执行 `migration.sql`：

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

-- 3. Prisma 自动写入 _prisma_migrations
```

一次完成三件事：补列 + 回填 + 写账目。
这也是为什么不用手工 `ALTER TABLE` —— 只补列不写账目，
下次升级会报 `P3018 duplicate column name`。

## 五、如果报 duplicate column name

说明列之前已经被手工补过了，但账目里缺这条记录。在服务器 `backend` 目录执行：

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend

REM 标记为已应用，让账目与真实结构一致
node node_modules\prisma\build\index.js migrate resolve --applied 20261203090000_add_record_fault_description

REM 复查，应输出 No pending migrations to apply
node node_modules\prisma\build\index.js migrate deploy
```

实测确认：这一步之后 `migrate deploy` 恢复正常（退出码 0），
并且后续新增迁移能正常应用，不会造成永久卡死。

> 不要用 `migrate resolve --rolled-back`：列已存在时重放仍会报 duplicate column，无效。

## 六、修完之后的建议

这次是「只修库、不换代码」的应急方案。修完后：

- 仪表盘、出入库记录等接口恢复正常
- 但服务器代码仍是旧包，缺少本次新增的两层防护：
  - 启动时自动结构自检（`schemaGuard`）
  - `upgrade.bat` 的 `[10b/12]` 真实结构校验

**建议后续找时间用升级工具整体升级一次**，让代码、迁移目录、账目三者长期一致。
升级步骤见 `docs\troubleshooting\upgrade-with-tool-guide.md`。

升级时注意：`upgrade.bat` 的 `[5/12]` 会整体替换 `backend\prisma`，
本次手工补的迁移目录会被覆盖成新包里的版本，内容一致，不会冲突。

## 七、文件清单

| 文件 | 用途 |
| --- | --- |
| `db-fix-legacy.zip` | 完整交付包（脚本 + 迁移 SQL），解压到服务器根目录即可 |
| `fix-database-legacy.bat` | 最小化修复脚本（旧包可用，不依赖 `dist\cli`） |
| `fix-database-legacy-README.txt` | 脚本自带说明 |
| `prisma-migrations\20261203090000_...\migration.sql` | 官方迁移 SQL，补列 + 回填 |

## 八、为什么不直接用 fix-database.bat

`fix-database.bat` 依赖 `dist\cli\repair-schema.js` 做结构体检，
在你服务器上会同样报 `MODULE_NOT_FOUND`。

两个脚本的分工：

| 脚本 | 适用场景 | 依赖 |
| --- | --- | --- |
| `fix-database-legacy.bat` | **当前情况**：旧包，无 `dist\cli` | 仅需 `node_modules\prisma` |
| `fix-database.bat` | 已升级到新包，后续再出结构问题 | 需要 `dist\cli\repair-schema.js` |

升级完成后，后续优先用 `fix-database.bat`，它有结构体检和回填能力，更全面。
