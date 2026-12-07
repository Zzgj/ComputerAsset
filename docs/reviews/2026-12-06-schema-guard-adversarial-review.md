# ComputerAsset 数据库修复方案 · 对抗性代码审查报告

> 审查日期：2026-12-06
> 审查范围：v1.6.6 数据库结构自检补丁 + v2.x 运维工具
> 审查方式：真实库 + 真实服务 + 真实 exe，每条结论都有实测数据

## 一、总览

本次审查覆盖 6 个模块、约 2400 行代码，发现 **7 个真实缺陷**，其中 3 个 P0（会造成数据误判或部署假成功）、2 个 P1、2 个 P2。全部已修复并验证。

| 编号 | 级别 | 缺陷 | 状态 |
| --- | --- | --- | --- |
| D1 | P0 | `deploy.bat` 的 `[5b]` 缺 `pushd`，检查的不是真实库 | 已修复 |
| D2 | P0 | PRAGMA 全失败时静默跳过，输出「一致」并返回 0（假通过） | 已修复 |
| D3 | P0 | 运维工具在 P3018 状态下无法自愈（duplicate column 后卡死） | 已修复 |
| D4 | P1 | CLI 模式硬依赖 tkinter，无 tkinter 时连体检都跑不了 | 已修复 |
| D5 | P1 | `--check` 路径不存在时返回 0（脚本巡检假健康） | 已修复 |
| D6 | P2 | `--fix` 缺表时提示笼统，未引导 migrate deploy | 已修复 |
| D7 | P2 | 4 处 Python 字符串非法转义（`\C` `\d` `\c` `\p`） | 已修复 |

## 二、P0 缺陷详解

### D1 + D2：部署脚本检查了错误的库，且失败会伪装成成功

这是本次最严重的发现，两个缺陷叠加放大：

**D1 直接原因**：`deploy.bat` 的 `[5b]` 步骤直接调用

```bat
node "%BACKEND_DIR%\dist\cli\repair-schema.js" --fix
```

但没有先 `pushd "%BACKEND_DIR%"`。`deploy.bat` 从包根运行，所以 cwd 是包根。而 `.env` 里是 `DATABASE_URL="file:./data/dev.db"`，相对路径按 cwd 解析，于是指向了 `<包根>\data\dev.db` —— 一个不存在或全新的空库。

**D2 放大器**：`detectSchemaDrift` 在 PRAGMA 抛错时只 `logger.warn` + `continue`：

```ts
} catch (e) {
  logger.warn('schema drift: pragma failed', { table, error: ... })
  continue      // ← 所有表都跳过
}
```

所有表都因 `ConnectionFailed` 被跳过 → `missingTables` 和 `missingColumns` 都是空 → 判定「一致」→ 打印 `[OK]` → 退出码 0 → `deploy.bat` 显示 `[OK] Database structure verified`。

**实测证据**（同一个空库，只改 cwd）：

```text
错误 cwd（包根）：check EXIT=0    ← 假通过
正确 cwd（backend）：check EXIT=1  ← 正确报错
```

**为什么这条最危险**：它比「直接报错」糟得多。运维看到绿色的 `[OK] Database structure verified`，会认为结构已确认无误，而实际上连库都没连上。这与最初那个 bug（`migrate deploy` 说 `No pending` 却缺列）是**同一类错误的翻版** —— 我们又造了一个会假成功的检查。

**修复**：

1. `deploy.bat` 补 `pushd "%BACKEND_DIR%"` / `popd`，并用延迟变量捕获真实退出码
2. `detectSchemaDrift` 增加 `pragmaErrors` 收集，随结果返回
3. `repair-schema.ts` 把 `pragmaErrors` 纳入通过条件，并打印「这些表的结构未被验证，不能据此判定一致」
4. 全部 PRAGMA 失败时额外输出 `[错误] 无法读取数据库结构：全部 N 张表的 PRAGMA 均失败`

**设计权衡（重要）**：第一版修复我让 `detectSchemaDrift` 直接抛错，结果打挂了已有测试 `skips a table whose pragma throws instead of crashing the boot`。这个测试的意图是对的 —— 服务启动时不能因为一张表被锁就整个进程起不来。所以最终方案是：

- `detectSchemaDrift` **不抛错**，只返回 `pragmaErrors`
- 服务启动（`ensureSchemaUpToDate`）记 error 日志，服务继续启动
- CLI（`repair-schema.ts`）把 `pragmaErrors` 视为「未通过」，返回非 0

这样「服务不崩」和「检查不撒谎」两个目标同时满足。

### D3：P3018 状态下工具无法自愈

**场景**：列已存在，但 `_prisma_migrations` 里 `finished_at` 是 NULL（迁移中途失败被打标、或手工补过列）。这正是用户现场最可能遇到的中间状态。

**实测**：

```text
[迁移] 重放 20261203090000_add_record_fault_description ...
  [失败] 执行迁移失败: duplicate column name: faultDescription
```

修复失败后账目仍是未完成，工具每次检测都报错，用户只能手工 `migrate resolve --applied`。**工具在这个最需要它的场景下失效了。**

**修复**：`replay_migration` 增加三级幂等策略：

1. 账目已记完成 → 直接返回成功，不重复执行
2. **迁移涉及的 ADD COLUMN 全部已存在** → 跳过 DDL，只补账目 + 回填（`mode=ledger_only`）
3. 否则正常执行 SQL + 写账目

第 2 步通过正则解析 `ALTER TABLE ... ADD COLUMN`，逐列查 `PRAGMA table_info` 判断。

**验证**：

```text
[迁移] 重放 20261203090000_add_record_fault_description ...
  [OK] 迁移 20261203090000_add_record_fault_description 列已存在，仅补账目，回填 0 行
[完成] 数据库结构已与 schema.prisma 一致
```

修复后账目 `finished_at=1796537861946`、`rolled_back_at=None`、账目总数仍 16 条（无重复）、回填 4 行、integrity ok。

## 三、P1 缺陷

### D4：CLI 模式硬依赖 tkinter

`ops_tool.py` 在模块顶部 `import tkinter as tk`。服务器上的 Python 常常是精简安装，没有 tkinter。结果：

```text
$ python ops_tool.py --check --server ...
ModuleNotFoundError: No module named 'tkinter'
```

**这直接击穿了工具的核心卖点** —— 「服务器上不装 Node 也能体检」，结果连 Python 都跑不起来。

**修复**：改为延迟导入，`_load_tk()` 只在 GUI 模式调用。`OpsToolApp.__init__` 里也调一次做兜底，这样测试脚本直接构造也能用。

**验证**（用无 tkinter 的 Python）：

```text
$ /d/beta/resources/browser-harness/python/python.exe ops_tool.py --check --server ...
[OK]   版本 1.6.6
[OK]   数据库 ...（5.7 MB）
[OK]   迁移目录 16 个，全部已应用
```

### D5：路径不存在时 `--check` 返回 0

原逻辑只看 `missing_tables`/`missing_columns`/`pending_migrations`。服务器路径根本不存在时，这三项都是空 → 返回 0。

计划任务每天跑 `--check`，服务器路径写错或共享盘掉线，会一直收到「健康」。

**修复**：抽出 `_health_code()`，把 `exists`、`database_error`、`integrity` 一并纳入判定。

**验证**：

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 路径不存在 | 2 | 2 |
| 真健康库 | 0 | 0 |
| 缺列库 | 2 | 2 |

## 四、P2 缺陷

**D6**：`--fix` 在「只有缺表、无可补列」时只输出「请按上面的提示人工处理」，没告诉用户该跑 `migrate deploy`。已改为按场景给出具体命令。

**D7**：4 处 Python 字符串非法转义（模块 docstring 的 `\s`、`backend\data` 的 `\d`、`dist\cli` 的 `\c`、`node_modules\prisma` 的 `\p`）。Python 3.12 起会报 `SyntaxWarning`。已全部修正，`compile()` 严格检查 4 个文件均无警告。

## 五、已验证无问题的部分

审查中主动确认正常、避免后续重复排查的部分：

**后端**

- `schemaGuard` 的类型映射（`Int→INTEGER`、`String→TEXT`、枚举→`TEXT`）与 Prisma 实际生成一致
- 非空且无默认值的列**不会**被自动补（`repairable=false`），只告警并打印可执行 SQL —— 避免了往必填字段写 NULL
- 回填语句只处理 `IS NULL` 行，不覆盖新数据，重复执行安全
- 补列在回填之前（顺序反了会因列不存在失败）
- `logger.ts` / `prisma.ts` 改为惰性读取 env，使 `repair-schema` 不依赖 `JWT_SECRET` —— 这个改动是必要的，否则「库坏了连体检工具都起不来」
- `server.ts` 在 `ensureSeed()` 之前做结构自检，顺序正确
- 空库场景安全：16 张表全报缺失，不误 ALTER，`integrity_check` 仍 ok

**批处理**

- `deploy.bat` / `upgrade.bat` 都开了 `setlocal enabledelayedexpansion`，`!SCHEMA_RC!` 延迟变量用法正确
- `upgrade.bat` 的 `[10b]` 本来就有 `pushd`，无需修改
- 所有 REM 行都是纯 ASCII，避免 `chcp 65001` 下 cmd 解析崩溃

**GUI**

- 后台线程只往 `queue` 里塞消息，所有控件操作都在 `_poll`（主线程）里做，无跨线程操作控件
- 所有 `messagebox` 调用都在主线程
- 关闭窗口：`_alive` 标志 + `after_cancel` + 捕获 `TclError`，连续开关 3 次无报错
- 布局：28 项自动断言（4 种窗口尺寸），按钮与进度条无重叠、无越界、文字不裁切

**工具核心**

- 迁移 `checksum` = `sha256(migration.sql)`，与 Prisma 写入账目的值逐字节一致（`a4930673...`）
- 账目字段格式：`id` 用 uuid4、`started_at`/`finished_at` 为 13 位毫秒整数、`applied_steps_count=1`
- 修复前自动备份到 `backend\data\backups\`
- DDL 在 `BEGIN IMMEDIATE` 事务内，失败回滚

## 六、回归基线

修复后完整跑通：

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 后端单测 | `cd backend && pnpm test` | **78 passed / 8 files** |
| TypeScript 编译 | `npx tsc -p tsconfig.build.json` | 通过，无错误 |
| 工具核心单测 | `python tools/test_ops_core.py` | **33 passed** |
| GUI 布局断言 | `cd tools && python test_layout.py` | **28 passed**（4 种尺寸） |
| Python 语法检查 | `compile()` 严格模式 | 4 个文件均无警告 |

**端到端验证**（真实库 + 真实服务）：

```text
[启动日志] {"level":"warn","msg":"database schema drift auto-repaired",
            "statements":["ALTER TABLE \"AssetRecord\" ADD COLUMN \"faultDescription\" TEXT"],
            "backfills":["AssetRecord.faultDescription: 4 row(s)"]}
[启动日志] {"level":"info","msg":"backend listening","port":3131}

[接口] /api/dashboard/stats   -> 200
[接口] /api/records           -> 200
[接口] /api/assets            -> 200
```

修复前这三个接口在缺列时全部 500。

**exe 验证**：

| 场景 | 期望退出码 | 实测 |
| --- | --- | --- |
| 路径不存在 | 2 | 2 |
| 健康库 | 0 | 0 |
| 缺列库 | 2 | 2 |
| P3018 状态 `--repair` | 成功 | 列已存在仅补账目，通过 |

## 七、修复清单

| 文件 | 改动 |
| --- | --- |
| `backend/src/bootstrap/schemaGuard.ts` | 增加 `pragmaErrors` 收集与返回；全失败时记 error 日志（不抛错）；`up to date` 判定排除 `pragmaErrors` |
| `backend/src/cli/repair-schema.ts` | 打印 cwd 与 backend 目录对比告警；`pragmaErrors` 纳入通过条件；缺表时引导 `migrate deploy`；打印具体 ALTER 语句 |
| `deploy/package-scripts/deploy.bat` | `[5b]` 补 `pushd`/`popd` + 延迟变量捕获退出码 |
| `tools/ops_core.py` | `replay_migration` 三级幂等（账目已存在 / 列已存在仅补账目 / 正常执行）；修正 2 处非法转义 |
| `tools/ops_tool.py` | tkinter 延迟导入 + `_load_tk()`；`OpsToolApp.__init__` 兜底加载；`_health_code()` 修正退出码；修正 2 处非法转义 |

## 八、经验教训

这次审查最有价值的部分不是找到 bug，而是**发现「检查本身会撒谎」这类缺陷**。

D1+D2 的本质与最初那个 bug 完全同构：

- 原 bug：`migrate deploy` 说「No pending migrations」，实际缺列
- 新 bug：`repair-schema --check` 说「结构与 schema 一致」，实际连库都没连上

我们写了一个修复工具，却在修复工具里复制了被修复的那个缺陷模式。原因是同一个：**把「没有发现差异」当成了「没有差异」**。

防御这类问题的通用做法：

1. 任何「检查通过」的判定，必须区分三种状态：确认无问题 / 确认有问题 / **无法确认**。第三种绝不能归入第一种。
2. 探测类操作（PRAGMA、文件读取、网络请求）失败时，必须留下痕迹并向上传递，不能 `continue` 掉。
3. 检查工具要跑在「已知有问题」的样本上验证它会报错 —— 这次 D5 就是靠「构造缺列库必须返回 2」测出来的。

另外两个工程细节也值得记：

- **cwd 是相对路径配置的隐形依赖**。`DATABASE_URL="file:./data/dev.db"` 只在 backend 目录下才指向正确的库。批处理里跨目录调用 Node 脚本必须 `pushd`，或者把路径改成基于脚本位置的绝对路径。
- **`__pycache__` 会让「改完没生效」伪装成「改了没用」**。这次 D3 修复后第一次验证仍失败，排查发现是旧 `.pyc`。改完 Python 代码、验证前先清缓存。
