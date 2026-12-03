<div align="center">

# ComputerAsset

### 企业电脑资产管理系统

[English](README.en.md) | 中文

覆盖电脑资产从入库到报废的完整生命周期，提供可视化仪表盘、细粒度权限控制与完整的审计追踪。

[![Version](https://img.shields.io/badge/version-1.6.5-blue.svg)](https://github.com/Zzgj/ComputerAsset)
[![License](https://img.shields.io/badge/license-ISC-green.svg)](https://opensource.org/licenses/ISC)
[![Node](https://img.shields.io/badge/node-%3E%3D20.19.0-brightgreen.svg)](https://nodejs.org/)
[![Vue](https://img.shields.io/badge/Vue-3.5-4FC08D.svg?logo=vue.js)](https://vuejs.org/)
[![Express](https://img.shields.io/badge/Express-5-000000.svg?logo=express)](https://expressjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748.svg?logo=prisma)](https://www.prisma.io/)

</div>

---

## 目录

- [功能特性](#功能特性)
- [技术栈](#技术栈)
- [项目结构](#项目结构)
- [快速开始](#快速开始)
- [Windows 本地与服务器一键运行](#windows-本地与服务器一键运行)
- [环境变量配置](#环境变量配置)
- [生产环境部署](#生产环境部署)
- [资产状态流转](#资产状态流转)
- [权限模型](#权限模型)
- [API 接口概览](#api-接口概览)
- [Excel 导入规则](#excel-导入规则)
- [更新日志](#更新日志)
- [贡献指南](#贡献指南)
- [许可证](#许可证)

---

## 项目界面
<img width="1920" height="919" alt="6f46b0aac925df5dc872d96a1b4a6e6a" src="https://github.com/user-attachments/assets/c8690746-31ba-4e9c-a10a-b3062148f2cf" />
<img width="1920" height="919" alt="4808d898e3d43bae25eb7416c9fae4d3" src="https://github.com/user-attachments/assets/bad4d7fd-15c1-4412-bf09-a290dc568c7d" />
<img width="1920" height="919" alt="8f73e9ae716c360bc5f493a3303e27c5" src="https://github.com/user-attachments/assets/a389ed42-3e31-40ed-9aa3-8134b51a6126" />

---

## 功能特性

### 资产全流程管理

- **入库管理** — 支持设备模板自动填充，批量 Excel 导入
- **批次管理** — 可将一批同时入库的电脑标记为同一批次（自动生成批次号 `BAT-YYYYMM-NNN`），便于后期追溯
- **出库 / 领用** — 直接出库或分配待领用，确认领用后需扫码签署领用单
- **借用 / 归还** — 完整的借用与归还流转
- **调拨** — 跨部门 / 跨园区资产调拨，附扫码签字确认与跨园区消息提醒
- **维修管理** — 送修 / 维修完成，记录维修结果
- **报废处理** — 资产退役与报废登记
- **历史补录** — 手动补录历史使用人记录（适用于 Excel 导入数据缺少完整流转历史的场景）
- **精准筛选** — 资产列表支持多状态、园区联动部门树及上级部门包含全部子部门

### 可视化仪表盘

- 资产总量统计与状态分布图表
- 部门资产分布概览
- 三类到期提醒（借用逾期 / 即将到期 / 待领用超时），支持点击编号跳转资产详情
- "一人多名下资产"风险提示

### 审计与追踪

- 出入库记录查询（支持分页、搜索、日期范围筛选）
- 完整操作日志（摘要 + 结构化详情弹窗），按业务类别分组
- 资产详情时间线（含全部历史流转与关键信息变更前后值，手动补录记录以橙色节点区分）
- 曾用人卡片自动汇总历史使用过该资产的所有人员
- 员工详情保留历史持有电脑，资产归还后仍可按员工追溯
- 员工改名后自动同步更新资产名和流转历史中的旧名称

### 系统管理

- **角色权限** — 基于权限键 + 园区范围的细粒度 RBAC（默认 `super_admin` / `admin` / `viewer`，可自定义）
- **用户管理** — 账号创建、停用、密码重置；有审计历史的账号仅可停用，不可物理删除
- **部门管理** — 组织架构维护
- **设备模板** — 型号模板管理，关联资产数统计
- **系统配置** — 一人一机策略、提醒天数等
- **数据备份** — SQLite 数据库文件下载备份，自动按数量轮转
- **Excel 导入导出** — 批量数据操作，支持预校验与无效行分析
- **健康检查** — `/api/health/live`（进程存活）与 `/api/health/ready`（含 DB 探活）双探针

---

## 技术栈

| 层级 | 技术 | 说明 |
|------|------|------|
| **前端框架** | Vue 3 + TypeScript | 组合式 API，类型安全 |
| **构建工具** | Vite 7 | 极速 HMR，高效构建 |
| **UI 组件库** | Element Plus | 企业级 Vue 3 组件库 |
| **图表** | ECharts + vue-echarts | 数据可视化 |
| **状态管理** | Pinia | 下一代 Vue 状态管理 |
| **路由** | Vue Router 5 | 支持路由级权限守卫 |
| **后端框架** | Express 5 | 高性能 Node.js Web 框架 |
| **ORM** | Prisma 7 | 类型安全的数据库访问层 |
| **数据库** | SQLite | 零配置、嵌入式关系型数据库 |
| **认证** | JWT + bcryptjs | 无状态令牌认证，密码哈希存储 |
| **代码质量** | ESLint + Oxlint + Prettier | 多层级代码检查与格式化 |
| **包管理** | pnpm | 高效磁盘利用，严格依赖管理 |

---

## 项目结构

```text
ComputerAsset/
├── frontend/                     # 前端应用
│   ├── src/
│   │   ├── main.ts               # 应用入口
│   │   ├── App.vue               # 根组件
│   │   ├── router/               # 路由配置（含权限守卫）
│   │   ├── stores/               # Pinia 状态仓库
│   │   ├── pages/                # 页面组件
│   │   │   ├── BatchesPage.vue   # 批次管理
│   │   │   └── ...
│   │   ├── components/           # 公共组件
│   │   └── services/api.ts       # API 请求封装
│   ├── package.json
│   └── vite.config.ts
│
├── backend/                      # 后端 API 服务
│   ├── src/
│   │   ├── server.ts             # 服务启动入口
│   │   ├── app.ts                # Express 应用配置
│   │   ├── prisma.ts             # Prisma 客户端实例
│   │   ├── routes/               # 路由模块
│   │   │   ├── batches.ts        # 批次管理
│   │   │   └── ...
│   │   ├── middleware/           # 中间件（认证、权限）
│   │   ├── auth/                 # 认证逻辑
│   │   ├── bootstrap/seed.ts     # 初始数据填充
│   │   └── utils/                # 工具函数
│   ├── prisma/
│   │   ├── schema.prisma         # 数据库模型定义
│   │   └── migrations/           # 数据库迁移文件
│   ├── .env.example              # 环境变量模板
│   └── package.json
│
├── deploy/                   # Windows 离线部署：prepare、deploy、stop、restart
├── start.sh                  # 一键启动脚本（macOS / Linux）
├── start.bat                 # 一键启动脚本（Windows）
├── stop.bat                  # 结束 backend/.env 中 PORT 的监听（本地开发）
├── restart.bat               # stop.bat nopause 后执行 start.bat
├── .gitignore
└── README.md
```

---

## 快速开始

### 前置条件

- [Node.js](https://nodejs.org/) >= 20.19.0（推荐 LTS 版本）
- [pnpm](https://pnpm.io/) >= 9（推荐使用 `corepack enable` 启用）

### 1. 克隆仓库

```bash
git clone https://github.com/Zzgj/ComputerAsset.git
cd ComputerAsset
```

### 2. 一键启动（推荐）

项目提供一键启动脚本，会自动完成环境检查、依赖安装、数据库迁移和服务启动：

**macOS / Linux：**

```bash
./start.sh
```

**Windows（双击或命令行）：**

```cmd
start.bat
```

启动脚本会依次执行以下可视化检查：

| 阶段 | 检查项 |
|------|--------|
| 环境检查 | Node.js 版本、pnpm 安装、项目目录、网络连通性 |
| 依赖与配置 | `.env` 配置文件、后端/前端依赖、数据库迁移 |
| 端口检查 | 后端端口 3000、前端端口 5173 是否被占用 |
| 启动服务 | 后端 → 等待就绪 → 前端 → 输出访问地址 |

所有检查通过后，前后端将同时启动，按 `Ctrl+C` 可一键停止所有服务。

### 3. 手动启动（可选）

如需分别启动前后端：

**启动后端：**

```bash
cd backend
cp .env.example .env          # 首次运行需复制环境变量
pnpm install                  # 安装依赖
pnpm exec prisma migrate deploy   # 执行数据库迁移
pnpm run dev                  # 启动开发服务器
```

后端默认地址：`http://127.0.0.1:3000`

**启动前端：**

```bash
cd frontend
pnpm install                  # 安装依赖
pnpm run dev                  # 启动开发服务器
```

前端默认地址：`http://localhost:5173`

> 开发模式下，前端 `/api` 请求会自动代理到后端服务。

### 4. 登录系统

首次启动时，系统会自动创建默认管理员账号：

| 字段 | 值 |
|------|------|
| 用户名 | `admin` |
| 密码 | `admin123` |
| 角色 | `super_admin` |

> **安全提醒**：该默认账号仅供开发和测试使用，部署到生产环境前请务必修改密码。

---


## Windows 本地与服务器一键运行

本仓库可在 **Windows 开发机** 上日常开发，也可在 **仅安装 Node.js 的服务器** 上通过部署包运行（与原先 `deploy/windows-server` 分支能力一致，现已合并到 `main`）。

### 仓库根目录（本地开发，需 pnpm）

| 脚本 | 说明 |
|------|------|
| `start.bat` / `start.sh` | 一键检查环境、安装依赖、迁移数据库并启动后端（3000）+ 前端 Vite（5173） |
| `stop.bat` | 结束占用 **后端端口**（默认 `3000`，读取 `backend\\.env` 中 `PORT=`）的监听进程，便于释放端口后再次启动 |
| `restart.bat` | 先调用 `stop.bat`（无暂停），再启动 `start.bat` |

> 开发模式下前后端为两个窗口；`stop.bat` 只处理 **后端端口**，前端 Vite 若仍占用 5173，请在对应窗口关闭或任务管理器中结束。

### 部署包目录 `deploy-package/`（内网服务器，无需 pnpm）

在有网络的机器上于仓库根目录执行 `deploy\\prepare.bat` 或 `bash deploy/prepare.sh`，生成 `deploy-package/`，拷贝到服务器后：

| 文件 | 说明 |
|------|------|
| `deploy.bat` | 检查环境、初始化 `.env`、迁移数据库并启动服务（生产模式：后端托管 `frontend/dist`） |
| `stop.bat` | 停止当前部署包所在端口上的服务 |
| `restart.bat` | 先 `stop.bat` 再 `deploy.bat`（修改 `backend\\.env` 后常用） |

纯文本说明见同目录 **`deploy/README.txt`**。

---

## 环境变量配置

后端环境变量通过 `backend/.env` 文件配置，参考 `.env.example`：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3000` | 后端服务端口 |
| `DATABASE_URL` | `file:./data/dev.db` | SQLite 数据库文件路径 |
| `JWT_SECRET` | — | JWT 签名密钥（**生产环境必须修改**） |
| `JWT_EXPIRES_IN` | `24h` | JWT 令牌有效期 |
| `BACKUP_DIR` | `backup` | 数据库备份目录（相对于 backend/） |
| `BACKUP_RETENTION_COUNT` | `30` | 自动备份保留份数，0 表示不清理 |
| `EXCEL_IMPORT_MAX_MB` | `20` | Excel 导入文件大小上限（MB），设为 `0` 不限制 |
| `TRUST_PROXY` | `loopback` | 反代后真实客户端 IP 识别策略，详见 Express trust proxy 文档 |
| `SLOW_QUERY_MS` | `200` | Prisma 慢查询阈值（毫秒），仅 dev 环境生效；0 表示关闭 |
| `LOG_LEVEL` | dev=`debug` / prod=`info` | 日志级别：debug / info / warn / error |
| `AUTO_MIGRATE` | — | 设为 `1` 时启动期自动跑 `prisma migrate deploy`（仅在直接 `node dist/server.js` 启动且部署脚本未先迁移时打开） |
| `external_base_url` | — | 外网访问地址（系统配置中设置），设置后签字二维码可切换外网模式 |

> `external_base_url` 通过系统配置页面管理，存储在 `SystemConfig` 表中，而非 `.env` 文件。

前端开发环境可在 `frontend/.env.development` 中配置 API 代理目标：

```env
VITE_API_PROXY_TARGET=http://127.0.0.1:3000
```

打包 **Windows 离线部署** 时，签名二维码 / 复制签名链接默认会跟随浏览器当前访问地址生成。例如用 `http://10.2.254.29:3000` 打开系统，二维码也会自动使用该地址。若需要固定为域名或反向代理地址，可编辑 **`frontend/env.deployment`** 中的 **`VITE_PUBLIC_BASE_URL`**（如 `https://assets.example.com`）。运行 `deploy/prepare.bat` 或 `deploy/prepare.sh` 时会将其复制为 `frontend/.env.production.local` 再构建前端。详见 [生产环境部署](#生产环境部署)。

---

## 生产环境部署

### 方式一：本机构建后由 Node 直接运行（适合已有运维体系）

```bash
# 构建前端
cd frontend
pnpm run build                # 输出到 frontend/dist/

# 构建后端
cd backend
pnpm run build                # 输出到 backend/dist/
```

```bash
cd backend
pnpm exec prisma migrate deploy   # 确保数据库结构最新
pnpm run start                    # 启动生产服务器（默认读取 frontend/dist 托管静态页，见 backend/src/app.ts）
```

> **部署建议**：
> - 使用反向代理（如 Nginx）将前端静态文件和后端 API 统一为同一域名
> - 通过 PM2 或 systemd 守护后端进程
> - 生产环境务必设置高强度的 `JWT_SECRET`
> - 定期通过系统内置功能备份 SQLite 数据库文件

### 方式二：Windows 离线部署包（内网、仅需 Node.js）

适用于 **Windows Server** 或无法安装 pnpm 的环境：在一台可联网电脑克隆本仓库后执行 **`deploy\prepare.bat`**（Windows）或 **`bash deploy/prepare.sh`**（macOS/Linux），得到 **`deploy-package/`** 文件夹，整体拷贝到目标机后双击 **`deploy.bat`** 即可。

| 步骤 | 内容 |
|------|------|
| 检查环境 | 验证 Node.js（>= 20） |
| 安装与构建 | 后端 `pnpm build`、前端 `pnpm build`，部署包内用 **npm** 安装后端生产依赖 |
| 组装 | 复制 `backend/dist`、`frontend/dist`、Prisma 迁移与脚本到 `deploy-package/` |
| 前端变量 | 若存在 **`frontend/env.deployment`**，构建前会复制为 **`frontend/.env.production.local`**，用于注入 `VITE_PUBLIC_BASE_URL` |

#### 签名链接与二维码：自动跟随访问地址

出库、借出后的二维码与「复制签名链接」默认使用当前浏览器访问系统的地址生成。例如服务器 IP 为 `10.2.254.29`，在局域网电脑上访问 `http://10.2.254.29:3000`，生成的二维码也会是 `http://10.2.254.29:3000/sign?...`。

如需固定为域名或反向代理地址：

1. 编辑 **`frontend/env.deployment`** 中的 **`VITE_PUBLIC_BASE_URL`**（不要末尾 `/`；端口需与实际访问端口一致）。
2. 修改后重新运行 **`deploy/prepare.bat`** 或 **`deploy/prepare.sh`**，再拷贝新的 `deploy-package` 到服务器并执行 **`deploy.bat`**。

服务器上日常运维：`stop.bat` 停止服务，`restart.bat` 先停止再启动。更细的说明见 **`deploy/README.txt`** 与 [Windows 本地与服务器一键运行](#windows-本地与服务器一键运行)。


---

## 资产状态流转

```text
┌──────┐    分配     ┌────────┐   确认领用   ┌────────┐   签字   ┌───────┐
│ 在库 │ ──────────▶ │ 待领用 │ ──────────▶ │ 待签字 │ ──────▶ │ 使用中 │
└──┬───┘             └────┬───┘              └────────┘          └───┬───┘
   │                      │ 取消分配                                  │
   │                      ▼                                          │ 归还
   │                    在库                                         ▼
   │   直接出库 / 借出 ─────▶ 待签字 ──────▶ 使用中 / 借用中 ──────▶ 在库
   │
   ▼ (任意状态)
┌────────┐   维修完成   ┌──────┐
│ 维修中 │ ──────────▶ │ 在库 │
└────┬───┘              └──────┘
     │ 无法修复
     ▼
┌────────┐
│ 已报废 │ ◀──────── (任意状态均可直接报废)
└────────┘
```

---

## 权限模型

系统内置三种角色，实际授权以权限键和园区范围为准：

| 功能模块 | super_admin | admin | viewer |
|----------|:-----------:|:-----:|:------:|
| 仪表盘 / 资产列表 / 资产详情 / 记录查看 | ✅ | ✅ | ✅ |
| 入库 / 出库 / 借用 / 归还 / 调拨 / 维修 / 报废 | ✅ | ✅ | ❌ |
| 部门管理 / 设备模板管理 / 导入导出 | ✅ | ✅ | ❌ |
| 用户管理 / 角色管理 / 系统配置 / 数据备份 | ✅ | ✅ | ❌ |
| 删除资产 / 清空手动补录 | ✅ | ✅（需 `assets.delete`） | ❌ |
| 批次管理（新建/编辑/删除） | ✅ | ✅（需 `batches.manage`） | ❌ |
| 撤销调拨（v1.6.5 起独立权限） | ✅ | ✅（需 `operations.transfer_undo`） | ❌ |
| 编辑资产关键信息（编号 / 序列号 / 品牌等） | ✅（需二次确认） | ✅ | ❌ |

---

## API 接口概览

所有接口以 `/api` 为前缀，主要分组如下：

| 路由前缀 | 功能说明 |
|----------|----------|
| `/api/auth` | 认证（登录 / 登出 / 令牌刷新） |
| `/api/assets` | 资产 CRUD |
| `/api/batches` | 资产批次管理 |
| `/api/operations` | 业务操作（出库、借用、归还、调拨、维修、报废、手动补录等） |
| `/api/dashboard` | 仪表盘统计数据 |
| `/api/records` | 出入库记录 |
| `/api/logs` | 操作日志 |
| `/api/templates` | 设备模板管理 |
| `/api/departments` | 部门管理 |
| `/api/users` | 用户管理 |
| `/api/roles` | 角色管理 |
| `/api/config` | 系统配置 |
| `/api/excel` | Excel 导入导出 |
| `/api/backup` | 数据库备份 |
| `/api/transfer-notifications` | 跨园区调拨消息 |
| `/api/health` `/api/health/live` `/api/health/ready` | 健康检查（live 仅进程；ready 含 DB） |

---

## Excel 导入规则

### 基本规则

- 仅读取 Excel 文件第一个工作表
- 空白尾行自动忽略
- **电脑编号**为必填字段，缺失则判定为无效行并跳过

### 模板匹配

1. 优先按「模板名称」精确匹配已登记模板
2. 若未命中，则按「品牌 + 型号」组合匹配
3. 未登记型号将提示选择：创建模板并导入，或仅导入资产

### 数据校验

| 校验项 | 规则 |
|--------|------|
| 状态与人员 | 待领用 / 使用中 / 借用中状态时，「现定人」必填；在库状态自动清空 |
| 序列号唯一性 | 同批次内不可重复；与库内已有资产不可冲突；为空时自动填充 `暂无-电脑编号` |
| 日期格式 | 采购日期、保修到期日格式非法时，该行判定无效并跳过 |

### 预校验

导入前系统会执行预校验，展示检测条数、可导入条数、无效条数，以及无效原因分组统计与明细（行号 + 原因），正式导入时无效行自动跳过。

---

## 更新日志

### v1.6.5

> 发布日期：2026-12-03 ｜ 本版本包含新功能开发 + 三轮对抗性代码审查修复

**新功能**
- 撤销调拨：新增独立权限 `operations.transfer_undo`，可在角色权限页面单独配置
- 流转统计：仪表盘新增流转统计图表，支持自定义日期范围
  - 日期跨度 ≤31 天按天显示明细，>31 天按月汇总
  - 始终在末尾追加「汇总」列（半透明样式区分）
  - 默认显示最近 30 天
- 出入库记录导出：按模板格式重构，增加电脑类型列，支持 Excel 样式（标题合并居中、表头蓝色背景、边框、合计行）
- 导出引入 xlsx-js-style 支持完整单元格样式
- 签字链接防枚举令牌：扫码链接携带 HMAC 令牌，未持有效令牌一律拒绝，防止按记录 ID 遍历
- Excel 导入结果分级：区分「新建 / 覆盖已有 / 重复跳过」，覆盖已有资产时明确告警

**重要修复**
- 日期筛选边界：截止日当天 8 点之后的记录全部查不到（`new Date('YYYY-MM-DD')` 按 UTC 解析导致），改为按本地自然日解析、截止日取次日零点
- 生产启动崩溃：`pnpm start` / `node dist/server.js` 因缺少 `@prisma/client-runtime-utils` 直接退出，开发模式（tsx）无法暴露该问题
- Excel 园区越权：导入导出完全绕过园区范围，受限账号可读写其他园区数据；导入时还可凭空创建新园区
- 签字接口越权：签字记录接口无鉴权且记录 ID 自增可枚举，匿名可获取员工姓名、部门、资产编号
- 日志筛选误匹配：按操作类型筛选用模糊匹配，「调拨」混入「调拨通知已读」等无关动作，改为精确匹配
- 导出序号错误：出入库记录导出「序号」列输出毫秒时间戳，改为递增序号
- 日志筛选项失效：前端 5 个筛选项与后端实际动作名不一致（如「出库」vs「出库（直接领用）」），精确匹配后恒为空
- 重复导入整批失败：同一文件二次导入因流水号唯一冲突整批回滚，改为行级跳过并提示原因
- 空批次不可见：新建批次在列表中查不到，导致无法继续往批次入库
- 签字链接缺令牌：资产详情页「复制签名链接」生成的链接不含令牌，打开即被拒
- 权限缺失：运维管理员角色缺少「Excel 导入」「删除资产」，导入直接 403
- 未知分类静默失效：非法日志分类参数不加过滤、返回全部日志
- 批次园区隔离：批次列表与详情可看到其他园区的批次资产
- 撤销调拨一致性：撤销后资产使用人姓名与员工 ID 不一致
- 导入审计缺失：Excel 导入不写操作日志，无法追溯导入行为
- 导入幂等缺失：流水号每次随机，同一文件重复导入无法去重
- 日志组合筛选：分类与设备类型互斥时恒为 0 条，前端已禁用该组合并给出提示

**其他修复**
- 撤销调拨逻辑修复：根据资产状态（in_use/pending_confirmation）而非 proofImage 判断分支
- 撤销调拨将原 transfer 记录改为 transfer_undo，流转历史自动显示「撤销调拨」并隐藏按钮
- 撤销调拨操作日志增加 description 字段说明撤销情况
- 撤销调拨防重复检查改为查最近记录的 action 是否为 transfer_undo
- 角色权限页面 UI 修复：删除悬浮「说明」标签，说明文字直接显示在权限名称下方对齐
- upgrade.bat 修复 `^^` 双重转义导致的服务器闪退问题
- 升级工具 exe 推送到 GitHub 仓库

**代码质量**
- 清理 11 处未使用的导入、变量与死函数
- 日志页面与导入页面类型化，消除多处 `any`
- 新增 22 个单元测试（日期边界 13 个 + 签字令牌 9 个），后端测试总数 28 → 50

### v1.6.4

**新功能**
- 调拨撤销：管理员可撤销最近的调拨操作，资产恢复为调拨前状态（撤销记录仅在操作日志中显示，不在流转历史中保存）
- 操作日志支持操作类型多选筛选和操作人搜索
- 出入库记录新增园区、部门筛选；合并「领用」和「出库/领用」为统一「出库」选项

**修复**
- 导出完整备份、出入库记录时因单元格超 32767 字符报错：新增 clampCell 截断
- 导出资产清单为空表格时无表头：改为返回带表头的空表格
- 撤销调拨 employeeId 使用调拨目标 ID 的错误

### v1.6.3

**新功能**
- 资产批次管理 — 可标记一批同时入库的电脑为同一批次，便于后期追溯（自动生成批次号 `BAT-YYYYMM-NNN`）
- 入库登记、资产详情编辑、资产列表筛选均支持批次选择
- 系统配置支持设置外网地址，生成签字二维码时可切换内网/外网
- 手机端签字页支持全屏签名模式，获得更大书写区域

**修复优化**
- 员工改名后自动同步更新资产名和流转历史中的旧名称
- 版本公告补充 v1.0.0~v1.4.5 历史版本记录

### v1.6.2

**新功能**
- 员工离职办理页新增名下资产一键归还，批量归还至各园区「未分配」部门并记录完整审计日志
- 员工详情新增历史持有资产，归还后仍可查看电脑、当时部门和最近关联日期
- 拥有 `assets.delete` 权限的管理员可删除错误资产的全部业务数据，或仅清空手动补录历史

**流程与体验优化**
- 待领用资产点击「确认领用」后进入待签字，弹出二维码，签署领用单后才进入使用中
- 资产列表默认按最近处理时间倒序，支持多状态同时筛选
- 部门筛选改为园区联动的部门树；选择上级部门时自动包含全部下级部门
- 快速新建员工的园区上下文改为由目标部门决定，页面明确提示切换方式

**修复**
- 删除已有业务记录的用户时，明确提示审计外键保护及停用方式，不再向前端暴露 Prisma 错误

### v1.6.1

**修复**
- 快速新建员工对话框未锁定当前操作所在园区，跨园区选择会导致后续提交被 `assertEmployeeAccess` 拒绝并污染员工数据
- 签字重置后原签名图片丢失：新建的 `signature_reset` 记录现在保留原 `proofImage`，资产详情时间线显示为「原领用签名（已作废）」
- 路由守卫遇到网络抖动 / 5xx 时强制踢出登录：现仅在 401 时登出，其他错误复用缓存 `me` 继续渲染
- 版本公告抽屉仅展示前 5 条历史版本：改为完整展示全部历史

### v1.6.0

**新功能**
- 员工管理模块：新增员工档案（员工编号、姓名、所属园区/部门、状态），支持新建、编辑、跨园区调拨
- 员工外部资源记录：手机卡 / 邮箱 / 域控账号 / 工牌 / 门禁卡 / 工位等，统一记录 active / closed 状态
- 员工离职办理：聚合外部资源勾选关闭 + 未归还 IT 资产清单提示 + 强制完成 + 操作日志全留痕
- 出库 / 借用 / 调拨页员工选择器：双模式（园区内员工远程搜索 + 找不到时快速新建）
- 资产详情与列表展示员工链接，可一键跳转员工详情页
- 历史数据自动回填员工档案（首启自动从 `Asset.currentUserName` 生成 `AUTO-{n}` 工号，统一归属泰鼎）
- 调拨私下交接提醒：调拨对话框与签字确认页增加红字横幅，签字页增加「我已知晓」勾选框
- 签字重置功能：IT 人员可在资产详情页对已签字记录执行「重新签收」，原签名作废、资产回到待签字状态
- 版本升级公告：侧边栏铃铛图标 + 红点提醒，弹窗展示最新 5 个版本更新内容，已读状态存 localStorage

**修复**
- 自定义角色看到「补录历史」按钮但无法使用（按钮改为同时要求 `assets.write` + `operations.execute`）
- 改密接口允许全空格密码（增加 trim 后长度校验）
- `manual-record` 端点缺少目标部门的园区权限校验

### v1.5.3

**修复**
- `deploy.bat` 的 `MIGRATE_EXIT` 判断在 `enabledelayedexpansion` 模式下被 `set` 重置为 0，导致 migration 失败时仍报 `[OK] Migration done`、成功时反报 `[FAIL]`；改用 `errorlevel` 直接判断
- `deploy.bat` 排查清单补充"Windows TEMP 目录缺失"场景（如 `C:\Users\...\Temp\2` 不存在导致 Prisma CLI 启动崩溃）
- 调拨消息页 tab 切换时 `el-empty` 与 `el-table` 互斥切换造成的导航栏闪烁；改用 `el-table` 的 `#empty` 插槽统一蒙层

### v1.5.2

**修复**
- 部署脚本 `deploy/package-scripts/deploy.bat`：Prisma migrate 失败不再被静默吞为 WARN，提示具体排查方向并询问是否继续启动；避免了"deploy 看似成功、运行时缺表 500"的误导
- 文档：在升级离线部署包时，若旧 `data/dev.db` 存在但 migration 不完整，需手动跑 `node node_modules/prisma/build/index.js migrate deploy` 补齐

### v1.5.1

**修复**
- 修复流转历史时间线中补录记录的位置错乱：入库记录改为按 `asset.purchaseDate` 排序，让"采购日期早于补录日期"的入库记录正确显示在补录之下

### v1.5.0

**架构重构（六阶段渐进交付）**

聚焦健壮性、性能、可维护性，全部改动保持业务功能与 API 契约不变；每阶段独立可验证、可回滚。

**阶段 1 — 基础加固与可观测性**
- `app.set('trust proxy')`：反代后 `OperationLog.ipAddress` 反映真实客户端 IP
- 全请求 `X-Request-Id` 注入与回写，跨日志/前端 trace 关联
- 轻量结构化日志（dev 文本 / prod JSON），errorHandler 5xx 统一上报
- `/health/live`、`/health/ready`、`/health` 三级健康检查（含 DB 探活）
- 备份目录按 `BACKUP_RETENTION_COUNT` 轮转（默认保留 30 份）
- Prisma 慢查询日志（仅 dev，>200ms 打 warn）

**阶段 2 — 数据层正确性**
- 新增 6 个查询索引：`Asset` 的 status/deviceType/currentUserName/(departmentId,status)；`AssetRecord` 的 (assetId,createdAt)/userName
- 高频查询从 `SCAN` 切换为 `SEARCH USING INDEX`
- `in_user` 拼写修复 + 泰鼎部门归位迁移到 SQL migration，启动期不再重扫全表
- `splitParenNamedDepartments` 用 `SystemConfig` 标记一次性化
- `AUTO_MIGRATE=1` 启动兜底（直接 `node dist/server.js` 也能自动迁移）
- JSON 请求体分级：全局 256KB、签字端点 2MB

**阶段 3 — 性能与流程抽象**
- 部门路径进程内缓存（`getDepartmentPathSnapshot`），9 处 routes 复用、5 处写入点失效
- `requireAuth` LRU 缓存 sessionToken（10s TTL，max 2000），每受保护请求 DB roundtrip 显著下降
- `runFlowOperation` 高阶函数收敛 7 个简单流转端点，operations.ts 1056→761 行
- Dashboard 借出/待领用通知合并为单次查询（`include: { records: { take: 1 } }`）
- 顺手修复 logout 后旧 token 仍可用的 bug

**阶段 4 — 类型与校验收敛**
- `HttpError` 类 + 静态工厂（badRequest/unauthorized/forbidden/notFound/conflict）
- `Express.Request` 类型扩展（access/auth/requestId）消除 `(req as any)`
- 引入 zod + `validate` 中间件，覆盖 auth 与 operations 11 个端点
- errorHandler 识别 ZodError → 400 + `VALIDATION_FAILED` + 字段级 details
- 引入 vitest，28 个单测覆盖纯函数 + HttpError + LRU 缓存

**阶段 5 — 前端体验**
- 路由懒加载：19 页中 15 页改 dynamic import，14 个独立 chunk 拆出
- `useApi` composable：统一 loading + ElMessage 错误处理样板
- `fetchMe` 5 分钟缓存：路由切换不再重复请求 `/api/auth/me`

**阶段 6 — 仪表盘通知与流转历史补录**
- 仪表盘三类通知（逾期 / 即将到期 / 待领用超时）全部展开详情表格，电脑编号可点击跳转资产详情
- 资产详情页流转历史卡片新增"补录历史"功能，可手动补录 Excel 导入前的历史使用人记录
- 新增 `AssetRecordAction.manual_note` 枚举值，时间线以橙色节点 + 标签区分手动补录
- 曾用人卡片自动反映补录数据

### v1.4.5

**跨园区调拨消息提醒**
- 新增调拨消息中心，支持查看「我收到的」和「我发出的」跨园区调拨通知
- 使用中资产调拨、在库资产调拨跨园区时自动通知目标园区资产管理员
- 接收方可标记已读，发送方可追踪接收人和已读时间，减少交接争议
- 登录后自动提醒未读跨园区调拨消息，侧边栏显示未读数量
- 调拨目标部门选择支持跨园区，同时保留来源资产园区权限校验

### v1.4.4

**资产流转与审计增强**
- 资产流转操作增加乐观锁校验，避免多人同时操作同一资产时互相覆盖
- 新增在库调拨入口，支持在库电脑直接跨园区/部门调整归属
- 签字确认增加已完成状态校验，刷新或重复打开签字页时显示链接已失效
- 资产备注纳入关键信息变更日志，流转历史可查看具体修改前后内容
- 归还登记统计改为按筛选条件统计总量，不再仅统计当前分页
- 优化仪表盘一人多资产状态展示与操作日志详情中文可读性

### v1.4.3

**调拨签字**
- 调拨提交后资产进入「待签字确认」，新使用人扫码签名确认后落账（更新使用人、目标部门）；资产详情支持调拨后的二维码弹窗与复制签名链接
- 签名页支持 `kind=transfer` 时显示「调拨确认」文案

### v1.4.2

**仓库统一**
- 将原 `deploy/windows-server` 分支的部署脚本、生产静态托管与文档合并至 **`main`**，单分支维护开发与部署能力。

**部署与内网体验**
- 部署构建注入 `VITE_PUBLIC_BASE_URL`（见 `frontend/env.deployment`），签名链接与二维码指向可访问的服务器地址。
- 生产构建关闭 Vue DevTools、移除 Google Fonts 外链；剪贴板复制增加降级方案。
- 根目录与部署包增加 **`stop.bat`**、**`restart.bat`**，便于 Windows 下停止与重启服务。

**功能与界面**
- 入库设备类型与型号管理中自定义类型对齐；侧栏与登录页显示版本号。

### v1.4.1

**Bug 修复与功能增强**
- 修复设备模板自定义设备类型保存时提示 `deviceType is invalid` 的问题（后端放宽枚举校验）
- 出库/借出后资产状态改为「待签字确认」，领用人/借用人扫码签名后自动转为「使用中」或「借用中」
- 签名页改为独立页面，不显示侧边栏和导航，避免影响主账号
- 借出操作增加扫码签名确认功能，与出库流程一致
- 资产详情页流转记录中显示手写签名图片，未签名的出库/借出记录标注「未签名确认」
- 新增 `pending_confirmation`（待签字确认）资产状态，资产列表支持按此状态筛选

### v1.4.0

**出库签名确认**
- 直接领用出库后自动生成二维码，领用人扫码进入签名页
- 签名页展示完整领用信息（资产编号、领用人、部门、时间、备注）
- 手写签名画板支持鼠标和触屏操作，签名存储为图片附在流转记录中
- 支持复制签名链接，可通过微信等方式分享给领用人

**单账号登录限制**
- 同一账号同时只能在一处登录，新登录自动踢掉旧会话
- 被踢出后跳转登录页并显示「已在其他设备登录」提示
- 退出登录时清除会话令牌

**仪表盘增强**
- 统计卡片（资产总数/在库/使用中/借用中）点击直接跳转到资产列表并按状态筛选

**借用归还时间**
- 借用中资产在详情页显示预计归还日期提示
- 流转时间线中借出记录标注预计归还日期

**曾用人搜索**
- 资产列表新增「曾用人搜索」，可搜索历史上曾使用过某资产的人员
- 支持模糊匹配，适用于离职人员设备追溯场景

**归还登记分页**
- 归还登记页从固定显示 100 条改为分页（20/50/100 可选），显示总数

**角色管理审计**
- 新建、编辑、删除角色操作均写入操作日志

**设备模板优化**
- 设备类型支持自定义输入（保留预设选项，也可输入自定义类型）
- 移除排序号字段，简化模板管理

**搜索修复**
- 修复资产列表中文搜索无反应（IME 组合输入不触发搜索）

### v1.3.0

**设备类型与入库**

- 设备类型新增「其他」，与后端 Prisma 枚举一致；模板检索支持「其他 / other」关键词
- 入库页支持先选设备类型；型号模板改为可选，可手动填写品牌、型号、操作系统、CPU、内存、存储
- 「其他」类型下品牌、型号可为空；非其他类型仍校验品牌、型号
- 资产编号生成支持按设备类型区分前缀（如笔记本/台式 `PC`、一体机 `AIO`、服务器 `SRV`、其他 `OTH`）
- 文案统一为「资产编号」；重复入库提示与列表筛选、路由查询参数联动

**资产列表**

- 新增按设备类型筛选
- 新增「列设置」：可显隐设备类型、品牌、型号、序列号、状态、使用人、园区、部门、设备模板等列；偏好保存在本机浏览器

**园区管理**

- 超级管理员可新增园区、删除当前园区（删除前校验关联资产、部门、角色园区范围）
- 部门管理页展示全部园区（不再仅显示前若干条）

**角色管理**

- 新建角色时由后端自动分配唯一 `slug`，无需手填
- 角色列表「园区范围」展示具体园区名称

**资产详情**

- 仅当品牌、型号、操作系统、CPU、内存、存储等模板相关字段变更时才解除模板关联；仅改编号或序列号不再强制解绑

**升级说明**

- 本版本扩展了设备类型枚举；升级时请在 `backend` 目录执行 Prisma 迁移（开发环境可用 `pnpm exec prisma migrate dev` 生成并应用；生产环境在已有迁移文件的前提下执行 `pnpm exec prisma migrate deploy`）

### v1.2.0

**全新 UI 设计**
- 建立全局 CSS 设计系统（Indigo/Violet 主色调、Inter 字体、统一阴影/圆角/动画）
- 登录页重新设计为左右分栏布局，左侧品牌展示面板 + 右侧登录表单
- 侧边栏深色渐变主题（用户头像、发光导航指示器、SVG 图标按钮）
- 仪表盘四色渐变统计卡、环形饼图、统一配色柱状图
- 全部 16 个页面统一标题样式、入场动画、卡片间距、表格头样式
- 引入 Element Plus 中文语言包

**一键启动脚本**
- 新增 `start.sh`（macOS/Linux）和 `start.bat`（Windows）
- 四阶段可视化预检：环境、依赖、端口、服务启动
- 端口冲突自动检测占用进程并提示终止
- 后端启动失败时显示故障排查指南
- Prisma 生成失败自动重试
- Ctrl+C 一键优雅停止所有服务

**空闲自动退出**
- 10 分钟无操作自动退出登录，保障账号安全
- 退出前 60 秒弹出预警对话框（动画时钟 + 倒计时）
- 用户可点击「继续使用」重置计时器
- 活动事件 2 秒节流，避免高频触发

**代码质量优化**
- API 层增加 401 自动跳转登录、响应解析容错
- 路由守卫 `await logout()` 修复竞态；权限不足时显示提示
- 仪表盘、出库页、资产详情页补全错误处理和加载状态
- 资产详情校验无效 ID，防止 NaN 请求
- 后端 CORS 支持配置白名单（`CORS_ORIGINS` 环境变量）
- JSON 请求体限制从 20MB 降至 2MB（Excel 走 multipart 不受影响）
- 服务端增加 SIGINT/SIGTERM 优雅退出
- 密码重置日志不再记录明文密码

**其他**
- 引入 Windows Server 离线部署脚本与 `deploy-package` 工作流（后续在 v1.4.2 与 `main` 合并统一）
- README.md 全面重构，增加徽章、目录、部署指南、贡献规范
- 新增 `pnpm-workspace.yaml` 预配置原生模块构建权限

### v1.1.x

**导入导出增强**
- 导入预校验增加统计提示（检测 / 有效 / 无效）
- 新增无效原因分组统计与行级明细展示
- 修复空白尾行误报「缺少电脑编号」
- 序列号冲突行自动跳过，不再整批失败
- 增加状态与人员联动校验

**模板与资产关联**
- 设备模板页新增「关联资产数」列
- 资产列表及详情显示设备模板来源（模板名 / 自定义）
- 手动修改关键信息自动解除模板关联

**记录与日志优化**
- 出入库记录支持分页与多维度搜索
- 操作日志改为摘要 + 详情弹窗结构化展示
- 资产时间线支持展示关键信息变更前后值

**高权限资产改号流程**
- 关键信息编辑权限收敛为 `super_admin`
- 编辑前增加高风险确认提示
- 修改详情写入操作日志，支持审计追溯

---

## 贡献指南

欢迎提交 Issue 和 Pull Request 参与项目改进。

1. Fork 本仓库
2. 创建功能分支：`git checkout -b feature/your-feature`
3. 提交变更：`git commit -m "feat: add your feature"`
4. 推送分支：`git push origin feature/your-feature`
5. 创建 Pull Request

**提交规范**建议遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

| 前缀 | 用途 |
|------|------|
| `feat` | 新功能 |
| `fix` | 修复缺陷 |
| `docs` | 文档更新 |
| `style` | 代码格式（不影响逻辑） |
| `refactor` | 重构 |
| `chore` | 构建 / 工具链变更 |

---

## 许可证

本项目基于 [ISC 许可证](https://opensource.org/licenses/ISC) 开源发布。

---

<div align="center">

**[⬆ 回到顶部](#computerasset)**

</div>
