# 2026-12-07 仓库整理与上传记录

## 一、过期文件检查结果

| 检查项 | 发现 | 处理 |
| --- | --- | --- |
| 旧 v1 工具源码 `tools/upgrade_tool.py` | 已被 v2 `ops_core.py` + `ops_tool.py` 取代 | 删除（git 已记录） |
| 旧 v1 exe `ComputerAsset升级工具.exe` | 已被 v2.3 运维工具取代 | 删除（新 exe 以重命名形式入库，Git 识别相似度 88%） |
| `upgrade-with-tool-guide.md` | 结论已被推翻（误把桌面副本当线上库），`COPY_ITEMS` 只列 12 项（实际 15 项） | 顶部加历史存档声明，指向新文档 |
| `server-db-fix-report.md` | 目标库是桌面排查副本，非线上库 | 顶部加历史存档声明 |
| `server-real-db-fix-guide.md` | 第 59 行仍指向旧工具名 | 改为新工具名 |
| `tools/ops_tool.spec` | 被 `.gitignore` 误拦（打包配方应当入库） | 加 `!tools/*.spec` 放行 |
| 仓库根目录 `db-fix-legacy.zip` | 交付临时件散落在根目录 | 移入 `deploy/fix-tool/` |

## 二、本轮上传内容

提交：`8e5eb58 fix(db): 结构自检兜底 + 运维工具 v2.3`
分支：`refactor/stage-optimization`
变更规模：36 个文件，+5704 / −736

### 后端修复

- `backend/src/bootstrap/schemaGuard.ts`（新增，408 行）
  启动时用 PRAGMA 对比真实列与 `schema.prisma`，缺可空列自动补列并重放
  该迁移的幂等回填。非空且无默认值的列只告警，不擅自写 NULL。
- `backend/src/cli/repair-schema.ts`（新增，189 行）
  `--check` / `--dry-run` / `--fix` 三种模式，供现场体检与修复。
- `backend/tests/schema-guard.test.ts`（新增，226 行）
  覆盖类型映射、可空性判定、补列顺序、PRAGMA 失败处理等。
- `backend/src/server.ts`、`prisma.ts`、`logger.ts`
  启动接入结构自检；env 改为惰性读取，使只读 CLI 不依赖 `JWT_SECRET`。

### 运维工具 v2.3

- `tools/ops_core.py`（1011 行）纯逻辑层：体检、修复、升级
- `tools/ops_tool.py`（866 行）GUI + CLI
- `tools/ops_tool.spec`（54 行）PyInstaller 打包配方
- `tools/test_ops_core.py`（199 行，33 项断言）
- `tools/test_layout.py`（188 行，28 项 GUI 几何断言）
- `tools/dist/ComputerAsset运维工具.exe`（10.0 MB，免安装）

核心能力：直连 SQLite（含 UNC 路径），服务器不需要装 Node；
迁移 checksum 按 `sha256(migration.sql)` 计算，与 Prisma 账目逐字节一致；
修复前自动备份，DDL 在 `BEGIN IMMEDIATE` 事务内。

### 部署修复脚本

- `deploy/fix-tool/fix-database.bat`（155 行）优先重放迁移 + 兜底补列
- `deploy/fix-tool/fix-database-legacy.bat`（156 行）旧包场景，只补迁移目录
- `deploy/fix-tool/db-fix-legacy.zip`（4.6 KB）最小化修复包
- `deploy/package-scripts/deploy.bat` / `upgrade.bat` 追加结构校验步骤

### 文档

- `docs/troubleshooting/dashboard-no-data.md` 部署后 500 排障
- `docs/troubleshooting/module-not-found-fix.md` MODULE_NOT_FOUND 处置
- `docs/troubleshooting/ops-tool-guide.md` 工具使用说明（506 行）
- `docs/reviews/2026-12-06-schema-guard-adversarial-review.md` 审查报告（247 行）

## 三、`.gitignore` 调整

```diff
 tools/build/
 tools/__pycache__/
-tools/*.spec
+__pycache__/
+# PyInstaller spec 是可复现的打包配方，应当入库
+!tools/*.spec
+# 交付用的运维工具 exe 随仓库分发（与 v1 惯例一致）
+!tools/dist/
+!tools/dist/*.exe
+
+# 临时验证产物
+tmp_*/
+tmp_*.py
+tmp_*.txt
+tmp_*.png
+tmp_*.bmp
+tmp_*.raw
```

`deploy-package/`、`backend/data/*.db`、`.env` 等仍保持忽略 —— 这些是构建产物、
本地数据库和密钥，不应入库。

## 四、推送验证

```text
$ git push origin refactor/stage-optimization
To https://github.com/Zzgj/ComputerAsset.git
   3210eee..8e5eb58  refactor/stage-optimization -> refactor/stage-optimization

$ git rev-parse HEAD
8e5eb58df1451ee44d3fc01425fcf99599a6230e

$ git ls-remote --heads origin | grep refactor
8e5eb58df1451ee44d3fc01425fcf99599a6230e  refs/heads/refactor/stage-optimization
```

本地与远端哈希一致，工作区 0 个未提交变更。

远端文件清单已确认包含：`schemaGuard.ts`、`repair-schema.ts`、
`ops_core.py`、`ops_tool.py`、`ops_tool.spec`、`test_ops_core.py`、
`test_layout.py`、6 篇排障文档、审查报告、4 个修复脚本、运维工具 exe。

## 五、上传前回归

| 项目 | 结果 |
| --- | --- |
| 后端单测 | 78 passed / 8 files |
| TypeScript 编译 | 通过 |
| 工具核心单测 | 33 passed |
| GUI 布局断言 | 28 passed（4 种窗口尺寸） |

## 六、未入库的内容及原因

| 内容 | 原因 |
| --- | --- |
| `deploy-package/` | 组装产物，由 `deploy/prepare.bat` 重新生成 |
| `backend/data/*.db` | 本地开发数据库，含真实业务数据 |
| `backend/.env` | 含密钥 |
| `node_modules/` | 依赖，由 lockfile 还原 |
| `tools/build/` | PyInstaller 中间产物 |
