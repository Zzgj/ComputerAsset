# 服务器真实库修复指南（backend\data\dev.db）

> 更新时间：2026-12-06
> 真实数据库：`C:\ComputerAsset-releases\deploy-package\backend\data\dev.db`
> 桌面 `dev.db`：仅排查副本，**与线上无关，可忽略**

## 一、结论

桌面那份库我已经修好了，但那是副本，**线上还在报错**。
线上库 `backend\data\dev.db` 需要单独修一次，两种方式任选，都是几分钟的事：

- **方式 A（推荐）**：用升级工具整体升级，`upgrade.bat` 会自动跑迁移 + 结构校验
- **方式 B（最快）**：只跑 `fix-database.bat`，不动代码，只修库

两种方式的修复效果完全一致。

## 二、先做这一步：确认线上库到底缺什么

在服务器上执行：

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend
node dist\cli\repair-schema.js --check
```

它会打印真实数据库文件路径与缺失列。典型输出：

```text
ComputerAsset 数据库结构自检
  DATABASE_URL   file:./data/dev.db
  实际数据库文件 C:\ComputerAsset-releases\deploy-package\backend\data\dev.db
  schema.prisma  C:\ComputerAsset-releases\deploy-package\backend\prisma\schema.prisma

[错误] 缺少列（1）：
        - AssetRecord.faultDescription  String → TEXT  [可自动补]
          含历史数据回填（--fix 会按原迁移口径重放）

[提示] 加 --fix 可自动补齐这 1 个可空列
```

重点看「实际数据库文件」那一行，确认指向的是 `backend\data\dev.db`，不是别的地方。

> 如果这一步报 `Cannot find module` 或找不到 `dist\cli\repair-schema.js`，
> 说明服务器还是旧包，必须先升级（走方式 A），否则只能手工执行 SQL。

## 三、方式 A：用升级工具（推荐，一次到位）

### 步骤

1. **服务器停服务**

```bat
cd /d C:\ComputerAsset-releases\deploy-package
stop.bat
```

2. **本地打开升级工具**

双击 `D:\ComputerAsset\tools\dist\ComputerAsset运维工具.exe`

3. **填路径**

| 字段 | 填写 |
| --- | --- |
| 本地升级包路径 | `D:\ComputerAsset\deploy-package` |
| 服务器部署路径 | 服务器上的 `...\deploy-package` 目录 |

点「测试连接」确认能读到版本号（应显示 `1.6.6`）。

> 工具的默认本地路径是 `D:\ComputerAsset-server\...`，本机不存在，必须手动改。

4. **点升级**，等 12 个条目复制完（含新增的 `fix-database.bat`）

5. **服务器上跑 upgrade.bat**

```bat
cd /d C:\ComputerAsset-releases\deploy-package
upgrade.bat
```

关键步骤：

| 步骤 | 作用 |
| --- | --- |
| `[3/12]` | 自动备份旧 backend 到 `deploy-backup-<时间戳>` |
| `[5/12]` | 整体替换 `backend\prisma`，**补上缺失的迁移目录** |
| `[10/12]` | 跑 `prisma migrate deploy`，重放新迁移（补列 + 回填 + 写账目） |
| `[10b/12]` | 跑 `repair-schema.js --fix` 校验真实结构，不一致明确告警 |

`[5/12]` 是整个修复的核心：之前故障的根因就是服务器迁移目录停留在 15 个，
少了 `20261203090000_add_record_fault_description`，导致 `migrate deploy` 认为无事可做。

6. **验证**

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend
node dist\cli\repair-schema.js --check
```

应输出 `[OK] 数据库结构与 Prisma schema 一致`。

浏览器 Ctrl+F5 强制刷新，仪表盘应有数据。

## 四、方式 B：只修数据库（不动代码，最快）

把 `D:\ComputerAsset\deploy-package\fix-database.bat` 复制到服务器部署包根目录，双击运行。

脚本流程（本次已重写并实测）：

```text
[1/4] 停服务（调用同目录 stop.bat）
[2/4] 体检，打印真实数据库文件绝对路径
[3/4] 优先跑 prisma migrate deploy 重放官方迁移
        → 一次完成：补列 + 回填历史数据 + 写入 _prisma_migrations
[4/4] 迁移不可用时兜底：直接 ALTER 补列 + 回填
```

### 为什么优先重放迁移而不是直接补列

这是本次实测发现并修掉的坑：

只做 `ALTER TABLE ADD COLUMN` 而不写 `_prisma_migrations`，
下一次升级 `migrate deploy` 会尝试重放同一迁移，直接失败：

```text
Error: P3018
Migration name: 20261203090000_add_record_fault_description
Database error: duplicate column name: faultDescription
```

后果比原来更严重：原来是「仪表盘 500」，现在变成「升级卡死」。
所以脚本先试 `migrate deploy`，只有它不可用时才退回补列。

### 如果服务器迁移目录还是旧的（15 个）

此时 `migrate deploy` 会输出 `No pending migrations to apply`，
因为目录里根本没有那个迁移，脚本会自动进入 `[4/4]` 兜底补列。
补列 + 回填能让接口立刻恢复 200，但账目里仍缺这条记录。

**这种情况建议后续补做一次升级（方式 A）**，让迁移目录与账目都对齐。
如果不补，下次升级会撞上 P3018，按下面第五节处理即可。

## 五、撞上 P3018 怎么办（duplicate column name）

现象：升级时 `migrate deploy` 报

```text
Error: P3018
A migration failed to apply.
Migration name: 20261203090000_add_record_fault_description
Database error: duplicate column name: faultDescription
```

原因：列已经被补上了（之前用过兜底补列），但 `_prisma_migrations` 里没有这条记录。

在服务器 `backend` 目录按顺序执行（**已实测有效**）：

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend

REM 1. 把该迁移标记为已应用，让账目与真实结构一致
node node_modules\prisma\build\index.js migrate resolve --applied 20261203090000_add_record_fault_description

REM 2. 复查，应输出 No pending migrations to apply
node node_modules\prisma\build\index.js migrate deploy

REM 3. 补齐历史数据回填（幂等，只处理 NULL 行）
node dist\cli\repair-schema.js --fix
```

实测验证结果：

- `resolve --applied` 后 `migrate deploy` 返回 `No pending migrations to apply`，退出码 0
- 后续再新增迁移能正常应用（我加了一个测试迁移验证，`Applying migration ... successfully applied`）
- 说明这一步不会造成永久卡死

> **不要用 `migrate resolve --rolled-back`**：那是给「执行失败」的迁移用的。
> 列已存在时重放仍会报 duplicate column，问题不会解决。这一点我也实测确认过。

## 六、修完怎么验证

### 数据库层

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend
node dist\cli\repair-schema.js --check
```

应输出 `[OK] 数据库结构与 Prisma schema 一致`。

### 数据层

```bat
REM 确认历史送修记录的故障描述已回填（应能看到具体文字，不是空）
node node_modules\prisma\build\index.js db execute --stdin
    SELECT id, assetId, faultDescription FROM "AssetRecord" WHERE action='repair';
```

### 接口层

登录系统后访问：

| 接口 | 修复前 | 修复后 |
| --- | --- | --- |
| `GET /api/dashboard/stats` | 500 | 200 |
| `GET /api/dashboard/notifications` | 500 | 200 |
| `GET /api/dashboard/recent-records` | 500 | 200 |
| `GET /api/records?page=1&pageSize=20` | 500 | 200 |
| `GET /api/assets?page=1&pageSize=20` | 200 | 200 |

浏览器 Ctrl+F5 强制刷新，仪表盘应有数据。

## 七、本次在本地做的验证（可复现）

为了确认脚本在服务器真实场景下可靠，我在本地搭了与服务器完全一致的模拟环境
（迁移目录只留 15 个 + 库缺列 + 账目 15 条），完整跑了一遍：

| 验证项 | 结果 |
| --- | --- |
| `fix-database.bat` 中文注释导致 CMD 崩溃 | 已修复（REM 行改纯 ASCII，实测通过） |
| 脚本 `[3/4]` 迁移重放 | 输出 `No pending migrations`（目录缺迁移，符合预期） |
| 脚本 `[4/4]` 兜底补列 | `ALTER TABLE` 成功，回填 4 行历史数据 |
| 兜底后账目状态 | 仍 15 条，缺该迁移记录（已知限制，已在脚本里提示） |
| 补上迁移目录后再 deploy | 报 `P3018 duplicate column name`（已复现） |
| `resolve --applied` 处置 | `migrate deploy` 恢复正常，退出码 0 |
| 处置后新增迁移 | 正常 `Applying migration ... successfully applied` |
| `resolve --rolled-back` 处置 | **无效**，重放仍报 duplicate column |

## 八、一句话操作建议

**最省事：直接走方式 A（升级工具 + upgrade.bat）。**
它同时修好三件事：迁移目录补齐、库结构对齐、账目写正确。
`fix-database.bat` 留作出问题时的应急工具，或不想动代码时用。

## 九、相关文档

- `docs\troubleshooting\dashboard-no-data.md` —— 症状 / 根因 / 三种修复方式
- `docs\troubleshooting\upgrade-with-tool-guide.md` —— 升级工具完整操作步骤
- `docs\troubleshooting\server-db-fix-report.md` —— 桌面副本修复记录（含数据校验）
- `fix-database-README.txt` —— 一键修复工具说明（含 P3018 章节）
