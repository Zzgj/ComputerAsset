# ComputerAsset 项目认知指南（PROJECT_GUIDE）

> 生成时间：2026-12-02 ｜ 更新：2026-12-03 ｜ 分支：`refactor/stage-optimization` ｜ 版本：v1.6.5 ｜ 基线提交：`fca27ab`
> 用途：新功能开发与缺陷修复前的代码地图。凡是标注「铁律」的条目，改代码时必须遵守，否则会破坏既有业务不变量。

---

## 一、项目定位

企业电脑资产管理系统，覆盖电脑从**入库 → 分配/领用 → 借用 → 归还 → 调拨 → 维修 → 报废**的完整生命周期，附带园区/部门组织架构、员工档案与外部资源、细粒度 RBAC、扫码签字确认、审计日志、Excel 导入导出、SQLite 备份与 Windows 离线部署包。

两个互相独立的 pnpm 项目：`frontend/`（Vue 3 SPA）与 `backend/`（Express API + 托管前端静态产物）。根目录 `start.bat` / `start.sh` 负责一键启动，`deploy/` 负责生成内网离线部署包。

---

## 二、技术栈与运行形态

| 层 | 技术 | 关键版本 |
|---|---|---|
| 前端 | Vue 3 + TypeScript + Vite 7 + Element Plus + Pinia + Vue Router 5 + ECharts 6 | vue 3.5 / vite 7.3 |
| 后端 | Express 5 + TypeScript + Prisma 7 + SQLite + JWT + Zod 4 + Vitest 4 | express 5.2 / prisma 7.5 |
| 包管理 | pnpm 9+（本机 pnpm 10.33.0、Node v22.23.3 已验证可用） | — |

运行形态：开发态前端 5173（`/api` 由自定义 `http-proxy-middleware` 代理到 3000）+ 后端 3000；生产态 Express 直接托管 `frontend/dist`（`STATIC_DIR` 可覆盖）。

后端 Prisma 使用 **libSQL adapter**（`@prisma/adapter-libsql`）连接本地 SQLite 文件，不是默认的 better-sqlite3 引擎路径，排查连接问题时要看 `backend/src/prisma.ts`。

---

## 三、目录结构（顶层）

```text
ComputerAsset/
├── backend/            Express API
│   ├── prisma/         schema.prisma + 15 个迁移
│   ├── src/
│   │   ├── server.ts   启动入口（ensureSeed + 可选 AUTO_MIGRATE）
│   │   ├── app.ts      中间件链、静态托管、/api/excel/template 特例
│   │   ├── routes/     17 个路由模块（index.ts 统一挂载）
│   │   ├── auth/       permissions / accessContext / jwtAccess / loadAccessAuth
│   │   ├── middleware/ auth / errorHandler / requestId / validate
│   │   ├── bootstrap/  seed.ts（幂等初始化 + 一次性数据修复）
│   │   └── utils/      env / logger / httpError / departmentPath / ttlLruCache
│   ├── tests/          3 个测试文件，28 个用例
│   └── scripts/        merge-excel.js（历史数据整理脚本，非运行期）
├── frontend/
│   └── src/
│       ├── pages/      22 个页面（StubPage 已无引用）
│       ├── router/     index.ts（23 条路由 + 全局守卫）
│       ├── services/   api.ts（唯一 HTTP 出口）
│       ├── stores/     auth.ts（token + me 缓存 + can()）
│       ├── components/ DepartmentCascader / EmployeePicker
│       ├── composables/ useApi / useCountUp / useIdleTimer
│       └── lib/        publicBaseUrl（二维码/签名链接地址）等
├── deploy/             prepare.bat/sh + package-scripts(deploy/stop/restart/upgrade.bat)
├── tools/              ops_tool.py + ops_core.py + dist/ComputerAsset运维工具.exe
├── start.bat/sh  stop.bat  restart.bat
├── AGENTS.md           项目约定（最权威，改代码前必读）
└── README.md           功能清单 + 更新日志 + 部署说明
```

---

## 四、数据模型（16 model / 7 enum）

`backend/prisma/schema.prisma` 共 16 个模型，按职责分四组：

**资产域**：`Asset`（核心，含 `status` / `version` 乐观锁 / `currentUserName` + `currentEmployeeId` 双写 / `departmentId` / `batchId`）、`AssetRecord`（流转流水，`requestId @unique` 做幂等）、`RepairRecord`（维修明细）、`AssetBatch`（批次，`batchNo` 形如 `BAT-YYYYMM-NNN`）、`AssetTemplate`（型号模板）。

**组织域**：`Campus`（园区，名称唯一，默认擎鼎/爱鼎/泰鼎）、`Department`（自引用树 `parentId`，每个园区必须有 `未分配` 根部门）、`Employee`（员工，`employeeNo` 唯一，`status` active/resigned）、`EmployeeResource`（手机卡/邮箱/域控/工牌/门禁/工位等，状态 active/closed）。

**权限域**：`User`（含 `sessionToken` 实现单设备登录）、`AccessRole`（`bypassAll` 超管旁路、`campusesAll` 全园区）、`AccessRolePermission`（权限键，`[roleId,key]` 唯一）、`AccessRoleCampus`（园区范围，`[roleId,campusId]` 唯一）。

**审计/配置域**：`OperationLog`（`detail` 为 JSON，`targetType` + `action` 中文文案，`ipAddress` 记录真实 IP）、`SystemConfig`（key-value，兼作一次性数据修复的「已执行」标记）、`AssetTransferNotification`（跨园区调拨消息，`[recordId,recipientId]` 唯一）。

**枚举**：`DeviceType`(laptop/desktop/aio/server/other)、`AssetStatus`(in_stock/waiting_pickup/pending_confirmation/in_use/borrowed/in_repair/retired)、`AssetRecordAction`(stock_in/assign/cancel_assign/pick_up/check_out/lend/return/transfer/repair/repair_done/retire/manual_note/signature_reset/transfer_undo)、`RepairResult`、`EmployeeStatus`、`EmployeeResourceType`、`EmployeeResourceStatus`。

注意两处历史包袱：`Asset.deviceType` 与 `AssetTemplate.deviceType` 都是 **String** 而非 `DeviceType` 枚举（v1.3 起支持自定义设备类型），只有 `DeviceType` 枚举本身保留给类型参考；`AssetStatus` 仍为真枚举，新增状态必须走迁移并同步前端 `statusLabel`。

**迁移**：15 个迁移，命名 `YYYYMMDDHHMMSS_描述`，其中 `20260515003000_seed_data_fixes`、`20261022000000_add_transfer_undo_action` 属于「枚举扩展 + 数据修复」型迁移，是新增枚举值时的参考模板。

---

## 五、后端路由清单（94 个端点，含 3 个健康检查）

挂载入口 `backend/src/routes/index.ts`，前缀统一 `/api`。业务端点 91 个，另有 `index.ts` 内直接定义的 3 个健康检查端点。

| 前缀 | 端点数 | 代表端点 |
|---|---|---|
| `/health` | 3 | `/health/live`（仅进程）、`/health/ready`（含 DB 探活，故障返 503）、`/health`（兼容，等同 ready） |
| `/auth` | 4 | `POST /login`、`GET /me`、`POST /logout`、`POST /change-password` |
| `/assets` | 10 | `GET /`（多状态/园区/部门树/曾用人/批次筛选）、`GET /generate-code`、`GET /:id`、`/:id/records`、`/:id/repairs`、`/:id/change-logs`、`POST /`（入库）、`PUT /:id`（乐观锁）、`DELETE /:id`、`DELETE /:id/manual-records` |
| `/operations` | 16 | 简单流转 7 个：`check-out`/`assign`/`cancel-assign`/`pick-up`/`lend`/`return`/`retire`；特殊流程：`transfer`、`stock-transfer`、`repair`、`repair-done`、`transfer-undo`、`reset-signature`、`manual-record`；公开签字：`confirm-signature`、`signature-record/:id`（无 requireAuth） |
| `/employees` | 12 | `GET /`、`GET /:id`、`POST /`、`POST /quick-create`、`PATCH /:id`、`PATCH /:id/campus`、`/:id/resources`(POST/PATCH/DELETE)、`/:id/return-assets`、`/:id/resign`、`/:id/reactivate` |
| `/departments` | 5 | `GET /`、`GET /transfer-targets`、POST/PUT/DELETE |
| `/campuses` | 3 | GET / POST（仅 bypassAll）/ DELETE（仅 bypassAll，校验资产/部门/角色引用） |
| `/templates` | 5 | `GET /`、`GET /all`、POST/PUT/DELETE |
| `/batches` | 6 | `GET /generate-no`（须在 `/:id` 之前）、`GET /`、`GET /:id`、POST/PATCH/DELETE |
| `/dashboard` | 4 | `/stats`、`/monthly-stats`、`/recent-records`、`/notifications`（三类到期提醒） |
| `/records` | 1 | `GET /`（check_out 与 pick_up 合并查询） |
| `/logs` | 2 | `/meta`（分类选项）、`GET /` |
| `/roles` | 6 | `/meta`、`GET /`、`GET /:id`、POST/PUT/DELETE |
| `/users` | 5 | GET / POST / PUT / `/:id/reset-password` / DELETE |
| `/config` | 3 | `GET /external-base-url`（免 config.manage）、GET /、PUT / |
| `/excel` | 3 | `POST /import`（multer 内存存储）、`GET /export`、`GET /template`（同时在 `app.ts` 直接挂载一次） |
| `/backup` | 3 | `POST /`、`GET /list`、`GET /download/:name` |
| `/transfer-notifications` | 3 | `GET /`、`GET /unread-count`、`POST /:id/read` |

---

## 六、核心机制（改代码必须遵守）

### 1. 权限 = 权限键 + 园区范围（RBAC）

权限键清单唯一来源：`backend/src/auth/permissions.ts` 的 `PERMISSIONS`（22 个键）+ `PERMISSION_LABELS`。`bypassAll` 的角色跳过一切权限与园区校验；其余角色走 `permissions` Set + `campusIds`。

链路：登录时 `loadAccessAuthByUserId()` 读库 → `accessAuthToJwtClaims()` 压成 JWT 短键（`bu`/`p`/`ca`/`ci`）→ `requireAuth` 用 `jwtClaimsToAccessAuth()` 还原到 `req.access`。**所以改权限后用户必须重新登录，旧 token 里的 `p` 不会自动更新**——这是排查「改了角色没生效」的第一检查点。

中间件三件套：`requirePermission(...keys)` 是 **AND**（`every`），`requireAnyPermission(...keys)` 是 **OR**，`requireBypass` 只放行超管。

新增一个权限键的完整改动面（缺一不可）：
1. `backend/src/auth/permissions.ts` 的 `PERMISSIONS` + `PERMISSION_LABELS`（必要时 `PERMISSION_DESCRIPTIONS`）
2. 需要默认授予的角色：迁移里补 `AccessRolePermission`，或按现有模式在 `seed.ts` 加一次性回填（用 `SystemConfig` 打标，参考 `data_fix.backfill_batch_permissions_v1`）
3. 路由 `requirePermission('新键')`
4. 前端路由 `meta.permissions`
5. 前端 `App.vue` 的 `sectionXxx` 菜单项 `perm` 字段
6. 前端按钮可见性 `authStore.can('新键')`

### 2. 园区范围（campus scope）必须用 accessContext 助手

`backend/src/auth/accessContext.ts` 提供四个 where 注入器与一个断言：
- `applyCampusScopeToAssetWhere(where, auth)` — 走 `where.department.campusId`，已有 `where.department` 时用 `AND` 合并，无授权园区时塞 `where.id = -1`
- `applyCampusScopeToRecordWhere` — 同构，用于 `AssetRecord`
- `applyCampusScopeToEmployeeWhere` — 直接 `where.campusId`，若调用方已指定具体 campusId 则取交集
- `applyCampusScopeToAssetCountWhere` — 目前是 `applyCampusScopeToAssetWhere` 的别名
- `assertCampusAccess(auth, campusId)` — 单资源读写前抛 403「该资源不在您的园区权限范围内」

铁律：**任何受园区限制的列表查询必须注入 scope，任何单资源变更必须先 assert**。已接入的模块：`assets`(3+9)、`operations`(11)、`employees`(2+2+2+14)、`departments`(5)、`dashboard`(1+3)、`records`(2)。

当前**未接入** scope 的模块（已知缺口，改这些模块时优先补）：`excel.ts`（导入/导出完全不看园区）、`logs.ts`、`backup.ts`、`templates.ts`。

### 3. 资产流转骨架 `runFlowOperation`

`backend/src/routes/operations/_shared.ts` 是流转类端点的公共骨架，内部依次完成：`requestId` 必填校验 → `assetId` 归一化 → `AssetRecord.requestId` 幂等查询（命中直接返回 `alreadyProcessed`）→ 可选 `preflight`（事务外，如一人一机冲突）→ `$transaction` 内 `findUnique` + `assertCampusAccess` → `mutate()` 算字段 → `updateAssetWithVersion` → `assetRecord.create` → `operationLog.create`。

`mutate` 返回 `{ updateData, expectedStatus?, recordData, logDetail? }`，其中 `expectedStatus` 会作为 `updateMany` 的额外 `where` 条件（状态机校验与乐观锁合并成一次原子更新）。

已收敛的 7 个端点：`check-out`、`assign`、`cancel-assign`、`pick-up`、`lend`、`return`、`retire`。

**刻意没走骨架**的端点（有额外副作用，改动时不要强行套）：`transfer` / `stock-transfer`（写 `AssetTransferNotification`）、`repair` / `repair-done`（写 `RepairRecord`）、`confirm-signature`（公开端点，流程不同）、`manual-record`（只写流水不改资产状态）、`transfer-undo`（读历史日志反推状态）、`reset-signature`（反置状态）。

### 4. 三条不变量：幂等 / 事务 / 乐观锁

- **幂等**：所有写操作端点都要求前端传 `requestId`（`AssetRecord.requestId` 全局 `@unique`）。`employees/:id/return-assets` 是批量场景，用 `${requestId}:${assetId}` 前缀复用同一唯一索引（`startsWith` 查询判重）。
- **事务**：跨表写入必须包在 `prisma.$transaction` 内（资产状态 + 流水 + 日志三件套永远同生共死）。
- **乐观锁**：`Asset.version` 单调递增。统一用 `updateAssetWithVersion(tx, asset, data, expectedStatus)`，它做 `updateMany({ where: { id, version, status? } })` 并检查 `count !== 1` → 抛 `409 ASSET_VERSION_CONFLICT`。**不要直接 `prisma.asset.update()`**（唯一例外：`manual-record` 仅 `updatedAt` 刷新，`assets` 编辑走自带 `where: { id, version }` 的 `updateMany`）。

前端配套：`AssetDetailPage.vue` / `StockOutPage.vue` 各自有 `uuid()` 生成 `requestId`，遇到 409 会给用户「刷新后重试」提示。

### 5. 状态机（AssetStatus 流转）

```text
in_stock --assign--> waiting_pickup --pick-up--> pending_confirmation --signature--> in_use
in_stock --check-out--> pending_confirmation --signature--> in_use
in_stock --lend--> pending_confirmation --signature--> borrowed
in_stock --stock-transfer--> in_stock（换部门，可跨园区）
in_use --transfer--> pending_confirmation --signature--> in_use（换人+换部门）
in_use/borrowed --return--> in_stock（回本园区「未分配」部门）
任意 --repair--> in_repair --repair-done--> in_stock
任意 --retire--> retired
in_use/borrowed --reset-signature--> pending_confirmation
pending_confirmation/in_use(已签) --transfer-undo--> in_use
```

所有「回到在库」的路径都会把 `currentUserName` 清空、`currentEmployeeId` 置 null、`departmentId` 指向本园区的 `未分配` 部门（`getUnassignedDepartmentIdForCampus`）。跨园区调拨时**签字前**保留原使用人/原部门，签字后才切到目标人/部门——这是 `transfer` + `confirm-signature` 的关键设计，改调拨逻辑务必保持。

### 6. 审计日志是业务的一部分

`OperationLog.action` 用**中文文案**（`'出库（直接领用）'`、`'撤销调拨'` 等），`utils/logCategories.ts` 靠这些文案做分类筛选（`ASSET_REGISTER_ACTIONS` / `ASSET_FLOW_ACTIONS` 数组），前端日志页的分类 tab 直接依赖它。**新增/修改 action 文案必须同步 `logCategories.ts`，否则日志页分类会漏**。

`detail` 是 JSON，且被反向业务读取：`transfer-undo` 通过 `detail.string_contains: '"undoneRecordId":N'` 判断是否已撤销，并从 `'调拨'/'在库调拨'` 日志里取 `fromUser`/`fromDept` 恢复状态。改 `detail` 结构会直接破坏撤销功能。

### 7. 部门路径缓存

`utils/departmentPath.ts` 是进程内单例缓存（`cached` + `inflight` 去重），读 `getDepartmentPathSnapshot()` 返回 `pathRows` + `pathMap`。**所有 department / campus 的写操作结束后必须调 `invalidateDepartmentPathCache()`**，现有 5 个调用点：`campuses.ts`(2)、`departments.ts`(3)、`excel.ts`(导入结束时 1)。新增部门写入点若忘记失效，列表里的 `displayPath` 会持续陈旧。

### 8. 单设备登录 + sessionToken 缓存

`User.sessionToken` 单值，登录时用 `randomBytes(32)` 覆盖写 → JWT 里带 `st` 声明。`requireAuth` 校验 `user.sessionToken === decoded.st`，不一致返回 `401 SESSION_REPLACED`（前端 `api.ts` 识别该 code 后跳登录页并提示「已在其他设备登录」）。为省 DB roundtrip，用 `TtlLruCache<string,true>(2000, 10_000)` 缓存 10 秒；`logout` 与重置密码时主动 `invalidateSessionCache()`。

### 9. 错误与校验契约

统一响应形状 `{ error: { message, code, details } }`。抛错有两种风格且都合法：`throw { statusCode, message, code?, details? }`（老代码）与 `throw HttpError.xxx()`（`utils/httpError.ts`，新代码优先）。`errorHandler` 负责翻译：`ZodError` → 400 `VALIDATION_FAILED` + 字段级 `issues`；Prisma `P2002` → 400 `DUPLICATE_ASSET_CODE`/`DUPLICATE_SERIAL_NUMBER`/`DUPLICATE_UNIQUE_FIELD`；multer `LIMIT_FILE_SIZE` → 400 `FILE_TOO_LARGE`；5xx 统一打 `logger.error` 并带 `requestId`。

Zod 校验统一用 `validate({ body, query, params })` 中间件（`middleware/validate.ts`），schema 集中在 `routes/*.schemas.ts`（`operations.schemas.ts`、`auth.schemas.ts`、`employees.schemas.ts`）。注意 `validate` 对 query 是 `Object.assign`，不是替换。

### 10. 前端 HTTP 契约

唯一出口 `frontend/src/services/api.ts` 的 `apiRequest<T>(path, { method, body, token, headers })`：自动注入 `Authorization: Bearer <localStorage.token>`、非 GET 自动 `Content-Type: application/json`、401 自动清 token 并跳 `/login`（`/auth/login` 自身除外）、抛出的错误形状为 `{ status, code, message, details }`。

**允许直接 `fetch` 的白名单只有下载/上传**：`ImportPage.vue`（`/api/excel/import` FormData、`/api/excel/template`、`/api/excel/export`）、`BackupPage.vue`（`/api/backup/download/:name`）。新增业务请求一律走 `apiRequest`。

错误提示样板收敛在 `composables/useApi.ts` 的 `useApi().run(fn, { silent?, errorPrefix? })`，返回 `loading` / `error` / `run`。

### 11. 路由守卫与 me 缓存

`router/index.ts` 的 `beforeEach`：public 直接放行 → 无 token 跳登录 → `authStore.fetchMe()`（内部 5 分钟缓存 `ME_TTL_MS`）→ **仅 401 才登出**，网络抖动/5xx 复用缓存 `me` 继续渲染 → `meta.permissions` 用 `some`（OR 语义）判断，无权限则 `ElMessage.warning` 并跳 `/dashboard`。

`authStore.can(permission)`：`me` 为空返回 false，`bypassAll` 返回 true，否则 `permissions.includes()`。

### 12. 签字流程（公开端点）

`POST /api/operations/confirm-signature` **没有 requireAuth**（领用人用手机扫码，可能未登录），靠 `recordId` + 一次性 `proofImage` 空值做保护：`updateMany({ where: { id, proofImage: null } })`，`count !== 1` 抛 `409 SIGNATURE_ALREADY_COMPLETED`。请求体单独放宽到 2MB（`app.ts` 里 `app.use('/api/operations/confirm-signature', express.json({ limit: '2mb' }))` 必须在全局 256KB 之前）。

签名链接地址由 `lib/publicBaseUrl.ts` 决定：默认跟随浏览器 `window.location.origin`；`VITE_PUBLIC_BASE_URL`（部署时从 `frontend/env.deployment` 注入）可固定；`SystemConfig.external_base_url` 提供「外网模式」切换（`GET /api/config/external-base-url` 免 `config.manage` 权限）。

### 13. 启动期 seed 与一次性数据修复

`server.ts` 在 `listen` 之前 `await ensureSeed()`。`bootstrap/seed.ts` 逻辑分两类：
- **幂等基础数据**：`user` 表空则建 `admin/admin123`（`mustChangePass: true`，`accessRoleId: 1`）；`SystemConfig` 空则写 5 个默认配置；三个默认园区 upsert；每园区补 `未分配` 部门。
- **一次性修复**：靠 `SystemConfig` 里写入标记键实现「只跑一次」，现有 4 个：`data_fix.split_paren_named_departments`、`data_fix.bootstrap_employees_from_assets_v1`、`data_fix.backfill_batch_permissions_v1`、`data_fix.backfill_employee_permissions_v1`。

新增数据修复时**必须**沿用「先查标记键 → 执行 → 写标记键」模式，且尽量优先写成 SQL 迁移（v1.5.0 已把 `in_user` 拼写修复与泰鼎部门归位迁到迁移里）。

### 14. 前端菜单 / 路由 / 权限三处对齐

新增一个页面需要同时改：`pages/XxxPage.vue` → `router/index.ts` 加路由（懒加载 + `meta.permissions` + `title`）→ `App.vue` 的 `sectionCommon/Business/Manage/System` 数组加 `NavItem`（`path`/`label`/`perm`/`icon`，icon 需在 `navIcons` 里补 SVG）。`navVisible()` 对 `/import` 有特例（`excel.import` 或 `excel.export` 任一即可）。

---

## 七、热点文件（改动风险最高）

| 文件 | 行数 | 为什么危险 |
|---|---|---|
| `backend/src/routes/excel.ts` | 1756 | 导入/导出全流程：模板匹配（名称→品牌+型号→模糊）、部门路径自动建树、序列号冲突处理、`dryRun` 预校验、`importBackupRecords` 历史流水导入、`clampCell` 截断。单一文件承载 60+ 内部函数，改导入规则必须同时看 `dryRunImportBackupRecords` 与 `importBackupRecordsInTx` 两条路径是否一致 |
| `frontend/src/pages/AssetDetailPage.vue` | 1731 | 资产详情 + 全部流转弹窗 + 二维码/签名链接 + 时间线合并（`flow` + `edits` 按时间倒序）+ 补录/撤销/重置签字。`timelineItems` computed 同时消费 `records` / `changeLogs` / `asset.purchaseDate` 三个数据源 |
| `backend/src/routes/operations.ts` | 1102 | 16 个端点，7 个走骨架 9 个手写。`transfer`/`stock-transfer`/`repair`/`confirm-signature`/`transfer-undo` 各自有独立事务体，逻辑互不共享 |
| `frontend/src/pages/StockOutPage.vue` | 971 | 出库/借用/分配/确认领用/取消分配五合一，含冲突重试（`ignoreConflict` 二次提交用新 `requestId`） |
| `frontend/src/pages/EmployeeDetailPage.vue` | 889 | 员工详情 + 外部资源 CRUD + 离职办理（资源勾选关闭 + 资产一键归还 + 强制完成） |
| `frontend/src/App.vue` | 865 | 布局 + 侧栏菜单（4 组 18 项）+ 内联 SVG 图标表 + 版本公告抽屉 + 空闲退出 |
| `backend/src/routes/employees.ts` | 795 | 12 个端点，`assertCampusAccess` 出现 14 次，`return-assets` 是唯一的批量流转实现 |
| `backend/src/routes/assets.ts` | 663 | 列表筛选组合（`statusIn`/`departmentId`+后代/`campusId`/`deviceType`/`historicalUser`/`batchId`）+ 编号生成 + 入库事务 + 乐观锁编辑 + 关键信息变更前后值日志 |
| `frontend/src/pages/DashboardPage.vue` | 642 | 统计卡 + 三类通知表 + 月度流转统计 + 部门分布图 |
| `frontend/src/pages/SignaturePage.vue` | 595 | 公开签名页，全屏手写画板 + 调拨红字横幅 + 已完成态校验 |

---

## 八、验证命令

环境：Node ≥ 20.19（或 ≥ 22.12），pnpm ≥ 9。当前仓库**未安装** `node_modules`、**无** `backend/.env`（只有 `.env.example`），首次运行需先 `pnpm install` 并复制 `.env`。

```bash
# 首次准备
cd backend && cp .env.example .env && pnpm install && pnpm exec prisma migrate deploy && cd ..
cd frontend && pnpm install && cd ..

# 一键启动（推荐）
./start.sh          # macOS/Linux
start.bat           # Windows

# 分别启动
cd backend  && pnpm dev          # tsx watch，默认 3000
cd frontend && pnpm dev          # vite，默认 5173

# 验证
cd backend  && pnpm test         # vitest run，28 个用例
cd backend  && pnpm build        # tsc -p tsconfig.build.json
cd frontend && pnpm build        # run-p type-check + vite build
cd frontend && pnpm lint && pnpm format   # oxlint + eslint --fix + prettier

# 迁移
cd backend && pnpm prisma:migrate:dev     # 开发期生成+应用
cd backend && pnpm prisma:migrate:deploy  # 生产期仅应用
```

注意：`backend/package.json` 的 `prestart` 会先跑 `build`，直接 `pnpm start` 等于先编译；`AUTO_MIGRATE=1` 才会在 `node dist/server.js` 启动时兜底迁移。

同一子项目内不要并发跑多个 pnpm 命令（会导致 `.bin` 瞬态 `ENOENT`）。

---

## 九、入手路径（新增功能的标准动作清单）

### A. 新增一个资产流转操作（如「外借转赠」）

1. `backend/prisma/schema.prisma`：若需新流水类型，在 `enum AssetRecordAction` 加值
2. 新迁移：`backend/prisma/migrations/<ts>_add_xxx_action/migration.sql`（SQLite 枚举实为 TEXT，通常只需 `SELECT 1` 或数据修复语句，参考 `20261022000000_add_transfer_undo_action`）
3. `backend/src/routes/operations.schemas.ts`：加 `XxxSchema`
4. `backend/src/routes/operations.ts`：优先用 `runFlowOperation`，在 `FLOW_LOG_ACTIONS` 加中文日志名；有额外副作用（通知/维修单）则手写事务
5. `backend/src/utils/logCategories.ts`：把新 action 文案加入 `ASSET_FLOW_ACTIONS`
6. `frontend/src/pages/AssetDetailPage.vue`：弹窗 + 提交（`requestId: uuid()`）+ `reload()`；时间线 `timelineItems` 补标签
7. 权限：沿用 `operations.execute`；若需独立权限，按「六.1」六处改全
8. 验证：`cd backend && pnpm test && pnpm build`，`cd frontend && pnpm build`，再手动走一遍流转

### B. 新增一个权限键

见「六.1」的 6 步清单。务必确认老角色是否需要补权（迁移或 seed 回填），并提醒用户重新登录。

### C. 新增一个页面

见「六.14」：页面 → 路由（懒加载 + meta）→ App.vue 菜单 + icon → 权限键 → 后端路由 + `requirePermission` + 园区 scope。

### D. 新增一个数据模型 / 字段

1. 改 `schema.prisma`
2. `cd backend && pnpm prisma:migrate:dev --name xxx`（生成并应用）
3. 迁移文件必须入库（`.gitignore` 不忽略 `prisma/migrations`）
4. 若影响既有数据，迁移里写 `UPDATE` 语句或加 seed 一次性修复
5. 若新表参与列表查询，补 `@@index`
6. 相关接口补 `applyCampusScope*`（若受园区限制）

### E. 修 bug 的定位顺序

1. `git log --oneline` 看最近改动是否相关（当前分支最近提交集中在调拨撤销、导出、仪表盘月度统计）
2. 前端现象 → `services/api.ts` 看错误码 → 对应 `pages/*.vue` 的提交函数
3. 后端 500 → 日志带 `requestId`，`errorHandler` 会打 `method`/`path`/`stack`
4. 权限类问题 → 先确认 token 里的 `p` 是否过期（改权限需重登）
5. 园区类问题 → 查是否漏了 `applyCampusScope*` 或 `assertCampusAccess`
6. 状态冲突 409 → 查 `updateAssetWithVersion` 的 `expectedStatus` 与实际 `Asset.status`

---

## 十、已知技术债与待修点

**权限/安全**
1. `frontend/src/pages/AssetDetailPage.vue:799` — `isSuperAdmin` 判断里用了 `authStore.can('users.write')`，但权限键表里**没有** `users.write`（正确是 `users.manage`）。导致「撤销调拨」按钮对非 `assets.delete` 用户可能不显示，属真实 bug。
2. `excel.ts` 导入/导出完全未接入园区范围：任何有 `excel.import`/`excel.export` 的受限园区用户可导出**全部园区**资产（`GET /api/excel/export` 直接 `prisma.asset.findMany()` 无 scope）。这是当前最明显的越权面。
3. `logs.ts`、`backup.ts`、`templates.ts` 同样未接园区 scope（影响面小于 excel）。
4. `POST /api/operations/confirm-signature` 与 `GET /signature-record/:id` 无鉴权，仅靠 `recordId` 不可猜 + `proofImage` 一次性保护；`signature-record/:id` 会返回资产编号、使用人、部门等，`recordId` 自增可枚举，建议加签名 token。
5. `routes/campuses.ts` 的 POST/DELETE 只用 `access.bypassAll` 硬判超管，未走 `requireBypass` 中间件（行为等价，但不一致）。

**代码质量**
6. 前端 lint 基线债：3 个 oxlint 错误 + 185 个 eslint 错误（历史 `any`）。改文件时不要新增，也不要顺手全量 `--fix` 造成大面积 diff。
7. `frontend/src/pages/StubPage.vue` 已无任何引用，可删。
8. `requireAuth` 之后仍有大量 `(req as any).access` 写法（`express.d.ts` 已提供类型），`assets.ts`/`records.ts`/`dashboard.ts`/`campuses.ts`/`roles.ts` 尤其多。
9. `operations.ts` 1102 行，9 个手写端点存在重复的 `requestId 校验 + 幂等查询 + findUnique + assertCampusAccess` 前置样板，可继续抽 `runFlowOperation` 的变体。
10. `excel.ts` 1756 行单文件，建议按「模板匹配 / 资产行解析 / 流水行解析 / 导出」拆分。

**功能一致性**
11. 版本号文案已统一为 v1.6.5（原 start.bat / start.sh 写 v1.4.5、deploy/README.txt 写 v1.6.2，已于 2026-12-03 修正）。
12. `records.ts` 里 `check_out` 与 `pick_up` 双向都映射到同一 `in` 数组，是 v1.6.4「合并领用与出库」的有意为之，但筛选语义容易误解。
13. `AssetRecordAction.transfer_undo` 枚举已定义但 `transfer-undo` 端点**刻意不写** `AssetRecord`（只在 `OperationLog` 记录，见提交 `cc36bbf`）。改撤销逻辑时不要「顺手补上流水」，会破坏时间线。
14. `tools/` 下 Python 运维工具（`ops_tool.py` GUI/CLI + `ops_core.py` 纯逻辑层，33 项自测见 `test_ops_core.py`）与打包好的 exe 与主业务无关，独立维护。该工具可直连 SQLite 完成检测/修复/升级，不依赖服务器 Node。

---

## 十一、改动前的三条自检

1. **是不是动了状态机？** → 检查 `expectedStatus`、`AssetRecordAction`、`logCategories.ts`、前端 `statusLabel` 四处是否同步。
2. **是不是动了权限/园区？** → 检查后端 `requirePermission` + `applyCampusScope*`/`assertCampusAccess` + 前端 `meta.permissions` + 菜单 `perm` + `authStore.can()` 五处。
3. **是不是动了 schema？** → 迁移文件是否入库、是否给了历史数据策略、`pnpm test` 与两侧 `build` 是否都过。
