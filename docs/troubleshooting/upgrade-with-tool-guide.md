# 升级操作指南：用 D:\ComputerAsset\tools\dist 的工具完成本次部署

> **⚠ 历史存档（2026-12-07 标注）**
> 本文写于 2026-12-06，其中「服务器库就是桌面 `C:\Users\zhang_gujing\Desktop\dev.db`」
> 这一判断**后来被推翻**：桌面那份只是排查副本，线上真实库是
> `C:\ComputerAsset-releases\deploy-package\backend\data\dev.db`。
> 文中 `COPY_ITEMS` 也只列了当时的 12 项，现为 15 项（新增 legacy 修复脚本与 prisma-migrations）。
> **当前请以 [`ops-tool-guide.md`](./ops-tool-guide.md) 为准。**
> 保留本文仅为记录当时的排查思路。

> 编写时间：2026-12-06
> 升级包：`D:\ComputerAsset\deploy-package`（v1.6.6 + 本次数据库修复补丁）
> 服务器库：`C:\Users\zhang_gujing\Desktop\dev.db`（**已修复**，16 条迁移齐全）

## 一、结论先说

**可以，而且这就是最省事的做法。** 但必须按下面的顺序做，否则会白跑一趟。

关键结论来自源码核查（`tools/ops_core.py` 的 `COPY_ITEMS`）：

`COPY_ITEMS` 里**已经包含 `backend\prisma`**（第 31 行）：

```python
COPY_ITEMS = [
    (r"backend\dist", "dir"),
    (r"backend\prisma", "dir"),      # ← 迁移目录会整体替换，根因正是它
    (r"backend\package.json", "file"),
    (r"backend\prisma.config.ts", "file"),
    (r"backend\node_modules", "dir"),
    (r"frontend\dist", "dir"),
    (r"upgrade.bat", "file"),
    (r"deploy.bat", "file"),
    (r"stop.bat", "file"),
    (r"restart.bat", "file"),
    (r"fix-database.bat", "file"),           # ← 本次新增
    (r"fix-database-README.txt", "file"),    # ← 本次新增
]
```

也就是说，工具的 `backend\prisma` 整目录替换，正好补上服务器缺失的
`20261203090000_add_record_fault_description` 迁移目录 —— 这就是本次故障的根因。
所以工具能解决根本问题，不需要手工一个个拷文件。

`PROTECTED_ITEMS` 保护了 `backend\data` 与 `backend\.env`，**不会覆盖数据库和配置**，可以放心用。

## 二、现在需要做什么（按顺序）

### 第 0 步：先确认服务器服务已停

工具在开始复制前会探测服务器 3000 端口，**如果服务还在跑会直接拒绝升级**并提示：

```text
[警告] 服务器端口 3000 仍在监听，建议先停止服务再升级
  请在服务器上运行 stop.bat 停止服务后重试
```

所以先在服务器上执行：

```bat
cd /d C:\ComputerAsset-releases\deploy-package
stop.bat
```

### 第 1 步：打开升级工具

双击 `D:\ComputerAsset\tools\dist\ComputerAsset升级工具.exe`

> 本次已重新打包（12:45），新增了 `fix-database.bat` 的分发。体积 9592149 字节，
> 已用 PyInstaller CArchiveReader 验证包内 `ops_tool` 模块包含
> `fix-database` 与 `fix-database-README.txt` 两个条目。

### 第 2 步：填两个路径（关键，别用默认值）

**本地升级包路径** —— 默认值指向一个不存在的路径，必须手动改：

```text
默认（错）: D:\ComputerAsset-server\ComputerAsset-LocalOnline\ComputerAsset\deploy-package
实际（改）: D:\ComputerAsset\deploy-package
```

**服务器部署路径** —— 填服务器上实际的安装目录，通常是：

```text
\\<服务器IP或主机名>\C$\ComputerAsset-releases\deploy-package
或服务器本地：C:\ComputerAsset-releases\deploy-package
```

填完点「测试连接」，确认能连通、能读出服务器版本号。

### 第 3 步：确认版本对比区

- 本地应显示 `1.6.6`
- 服务器如果也显示 `1.6.6`，说明版本号没变（本次是补丁，版本号没动），**这是正常的，不影响升级**
- 如果服务器显示读不到版本，先检查路径是否填对

### 第 4 步：点升级，等复制完成

工具会依次复制 12 个条目（含新增的 2 个），进度条走完后弹窗提示：

```text
升级文件复制完成！

请前往服务器执行以下步骤：
  1. 以管理员身份打开 CMD
  2. cd /d "C:\ComputerAsset-releases\deploy-package"
  3. 运行 upgrade.bat
  4. 等待服务重启完成
```

### 第 5 步：在服务器上运行 upgrade.bat（这一步不能省）

工具**只负责复制文件，不执行迁移、不重启服务**。必须去服务器上跑：

```bat
cd /d C:\ComputerAsset-releases\deploy-package
upgrade.bat
```

`upgrade.bat` 会做 12 个步骤，其中和本次故障相关的关键三步：

| 步骤 | 做什么 | 为什么重要 |
| --- | --- | --- |
| `[5/12]` | 删掉旧 `backend\prisma`，整体替换成新的 | **根因修复**：补上缺失的迁移目录 |
| `[10/12]` | 执行 `prisma migrate deploy` | 重放新迁移（库已修好，会输出 No pending，正常） |
| `[10b/12]` | 执行 `repair-schema.js --fix` 校验真实结构 | 本次新增：结构不一致会明确告警，不再假成功 |

另外 `[3/12]` 会自动备份旧 backend 到 `deploy-backup-<时间戳>`（排除 `node_modules` 与 `data`），出问题可回滚。

### 第 6 步：验证

在服务器上执行：

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend
node dist\cli\repair-schema.js --check
```

预期输出：

```text
[OK] 数据库结构与 Prisma schema 一致
```

然后浏览器打开系统，**Ctrl+F5 强制刷新**，确认仪表盘有数据、出入库记录能正常打开。

## 三、一个重要提醒：数据库位置

你给的服务器数据文件在 `C:\Users\zhang_gujing\Desktop\dev.db`，但部署包的 `.env.example` 写的是：

```text
DATABASE_URL="file:./data/dev.db"
```

SQLite 的 `file:./data/dev.db` 是相对**当前工作目录**解析的。这意味着：

- 如果服务从 `C:\ComputerAsset-releases\deploy-package\backend` 启动，
  实际用的是 `...\backend\data\dev.db`，**不是**桌面上那个文件
- 桌面上的 `dev.db` 可能是你手工备份/拷出来排查用的副本

**请务必确认服务器 `backend\.env` 里的 `DATABASE_URL` 到底指向哪个文件**：

```bat
cd /d C:\ComputerAsset-releases\deploy-package\backend
type .env | findstr DATABASE_URL
```

- 如果指向 `./data/dev.db` → 真正在用的库是 `backend\data\dev.db`，**那个库也要检查一遍**
- 如果指向桌面绝对路径 → 桌面上这个已修复的库就是正在用的

可以用一条命令快速判定哪个库缺列（在有新 dist 的前提下）：

```bat
node dist\cli\repair-schema.js --check
```

它会打印「实际数据库文件」的绝对路径，一眼就能看出服务到底读哪个库。

> 本次我修复的是 `C:\Users\zhang_gujing\Desktop\dev.db`（你明确给出的路径）。
> 如果服务器实际用的是 `backend\data\dev.db`，那个库同样需要修复，
> 直接双击 `fix-database.bat` 即可（它会自动读 `.env` 定位真实库）。

## 四、备选方案（不想用 GUI 工具时）

### 方案 A：直接双击 fix-database.bat（只修数据库，不升级代码）

适合「代码已经是最新，只想修数据库」的场景。把 `deploy-package\fix-database.bat`
拷到服务器部署包根目录，双击运行。它会自动：停服务 → 体检 → 补列并回填 → 提示重启。

### 方案 B：手工命令（最可控）

```bat
REM 1. 停服务
cd /d C:\ComputerAsset-releases\deploy-package
stop.bat

REM 2. 用新的迁移目录跑迁移
cd backend
node node_modules\prisma\build\index.js migrate deploy

REM 3. 校验真实结构（关键，migrate deploy 可能静默跳过）
node dist\cli\repair-schema.js --check
REM 若有差异再执行：
node dist\cli\repair-schema.js --fix

REM 4. 启动
cd ..
deploy.bat
```

## 五、为什么这次升级不会再出同样的问题

本次已落地三层防线：

1. **升级工具**：`backend\prisma` 整目录替换，迁移目录不会再落后（本来就有，现在确认有效）
2. **升级脚本**：`upgrade.bat` 新增 `[10b/12]` 步骤，用 PRAGMA 对比真实列与 schema，
   不一致时计入 `FAIL` 并打印告警，不再出现「显示 [OK] 但接口 500」
3. **服务启动自检**：`schemaGuard` 在启动时自动比对，缺可空列自动补列 + 回填历史数据；
   本次已实测（缺列库启动 → 自动补列 + 回填 2 条记录 → 5 个接口全部 200）

## 六、升级前检查清单

- [ ] 服务器服务已停（`stop.bat`），3000 端口无监听
- [ ] 已确认服务器 `backend\.env` 的 `DATABASE_URL` 指向哪个文件
- [ ] 若真实库不是桌面那个，已用 `fix-database.bat` 修复该库
- [ ] GUI 里「本地升级包路径」改成 `D:\ComputerAsset\deploy-package`
- [ ] GUI 里「服务器部署路径」填写正确并「测试连接」通过
- [ ] 升级后在服务器跑 `upgrade.bat`（不能只在本地复制完就结束）
- [ ] 升级后执行 `repair-schema.js --check` 确认结构一致
- [ ] 浏览器 Ctrl+F5 强制刷新验证仪表盘

## 七、出问题怎么回滚

`upgrade.bat` 的 `[3/12]` 步骤会把旧 backend 备份到：

```text
C:\ComputerAsset-releases\deploy-backup-<时间戳>\
```

回滚方式：停服务 → 把该目录下的 `backend` 与 `frontend` 覆盖回 `deploy-package` → 重启。

数据库回滚（仅当确认数据异常）：

```text
C:\Users\zhang_gujing\Desktop\dev.db.bak.20261206122518   ← 修复前完整备份
```

注意：回滚数据库会让接口重新报 `no such column`，因为那是未修复版本。
