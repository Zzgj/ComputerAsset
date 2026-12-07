ComputerAsset 数据库结构一键修复
=====================================

适用症状
--------
升级后登录正常、资产列表有数据，但：
  - 仪表盘统计 / 通知 / 最近流转全空
  - 出入库记录页空白或报错
  - 后端日志反复出现
      prisma:error SQLITE_ERROR: no such column: main.AssetRecord.faultDescription

使用方法
--------
1. 把 fix-database.bat 复制到服务器 deploy-package 根目录
   （与 deploy.bat、stop.bat 同级）
2. 双击运行，按提示操作
3. 脚本会依次执行：
     [1/4] 停服务（调用同目录 stop.bat）
     [2/4] 体检，并打印「实际数据库文件」的绝对路径
     [3/4] 优先跑 prisma migrate deploy 重放官方迁移
     [4/4] 迁移不可用时兜底：直接补可空列 + 回填历史数据
4. 修复成功后重新运行 deploy.bat 启动服务
5. 浏览器 Ctrl+F5 强制刷新

为什么优先重放迁移
------------------
官方迁移一次性完成三件事：补列 + 回填历史数据 + 写入 _prisma_migrations 账目。
只做 ALTER 补列而不写账目，会让下一次升级的 migrate deploy 尝试重放同一迁移，
直接报 P3018 duplicate column name，把「接口 500」变成「升级卡死」。
所以脚本先试 migrate deploy，只有它不可用时才退回补列。

脚本体检时会打印真实数据库文件路径，例如：
      实际数据库文件 D:\ComputerAsset-releases\deploy-package\backend\data\dev.db
SQLite 的 DATABASE_URL="file:./data/dev.db" 是相对当前工作目录解析的，
这一行能确认服务到底读写哪个库，避免修错文件。

P3018 处置（duplicate column name）
-----------------------------------
如果升级时 migrate deploy 报：

    Error: P3018
    A migration failed to apply.
    Migration name: 20261203090000_add_record_fault_description
    Database error: duplicate column name: faultDescription

说明列已经被补上（之前用过兜底补列），但 _prisma_migrations 里缺这条记录。
在服务器 backend 目录按顺序执行：

    REM 1. 确认列确实存在（有输出即存在）
    node node_modules\prisma\build\index.js db execute --stdin
        PRAGMA table_info("AssetRecord");

    REM 2. 把该迁移标记为已应用，让账目与真实结构一致
    node node_modules\prisma\build\index.js migrate resolve --applied 20261203090000_add_record_fault_description

    REM 3. 复查，应无待执行迁移
    node node_modules\prisma\build\index.js migrate deploy

    REM 4. 补齐历史数据回填（幂等，只处理 NULL 行）
    node dist\cli\repair-schema.js --fix

注意不要用 migrate resolve --rolled-back：那是给「执行失败」的迁移用的，
列已存在时重放仍会报 duplicate column，问题不会解决。

脚本做了什么
------------
- 调用 backend\dist\cli\repair-schema.js --check 对比真实库与 schema.prisma
- 优先调用 prisma migrate deploy 重放官方迁移（补列 + 回填 + 写账目）
- 迁移不可用时兜底：ALTER TABLE 补可空列，并重放该迁移的幂等回填
  （只处理 NULL 行，不覆盖新数据），保证历史送修记录的「故障描述」不会丢
- 非空且无默认值的列不会自动补，只打印需要人工执行的 SQL
- 缺整张表时明确报错并指向 migrate deploy，不掩盖问题

前置条件
--------
- 服务器上已有 v1.6.6 或更新版本的 deploy-package
  （需要 backend\dist\cli\repair-schema.js 与 backend\node_modules\prisma）
- 若使用旧包，请先升级，或参考 docs\troubleshooting\dashboard-no-data.md
  手工执行 SQL

相关文档
--------
- docs\troubleshooting\dashboard-no-data.md     症状 / 根因 / 三种修复方式
- docs\troubleshooting\upgrade-with-tool-guide.md  用升级工具完成部署的完整步骤
- docs\troubleshooting\server-db-fix-report.md  2026-12-06 服务器库修复记录
