ComputerAsset 最小化数据库修复（旧包可用）
==========================================

什么时候用
----------
在服务器上执行下面这条命令时报错：

    cd /d C:\ComputerAsset-releases\deploy-package\backend
    node dist\cli\repair-schema.js --check
    -> Error: Cannot find module ...\dist\cli\repair-schema.js

说明服务器上的 deploy-package 还是旧包，里面没有 repair-schema.js。
此时用 fix-database.bat 也不行（它也依赖 repair-schema.js）。
请改用本目录的 fix-database-legacy.bat。

它做了什么
----------
1. 停服务（调用同目录 stop.bat）
2. 备份 backend\data\dev.db 为 dev.db.bak.<时间戳>
3. 把 prisma-migrations\20261203090000_add_record_fault_description
   复制到 backend\prisma\migrations\
4. 执行 prisma migrate deploy
   -> 一次完成：补 faultDescription 列 + 回填历史故障描述 + 写入迁移账目
5. 用 prisma db execute 输出 AssetRecord 表结构，人工确认列已存在

只依赖 backend\node_modules\prisma（部署包一直带），不需要 dist\cli。

为什么这样就能修好
------------------
故障根因是服务器 backend\prisma\migrations 只有 15 个迁移目录，
缺少 20261203090000_add_record_fault_description。
迁移目录里没有这个迁移，prisma migrate deploy 就认为「无待执行迁移」，
输出 No pending migrations to apply 并返回 0，部署脚本误判成功。
把迁移目录补上再跑一次，它就会真正执行：补列 + 回填 + 写账目。

使用步骤
--------
1. 把本目录的 fix-database-legacy.bat 和 prisma-migrations 文件夹
   一起复制到服务器 deploy-package 根目录（与 deploy.bat 同级）
2. 双击 fix-database-legacy.bat
3. 看到 [5/5] 输出里有 faultDescription 即修复成功
4. 双击 deploy.bat 启动服务
5. 浏览器 Ctrl+F5 强制刷新

如果报 duplicate column name
----------------------------
说明列已经存在（之前手工补过），但迁移账目里缺这条记录。
在服务器 backend 目录执行：

    node node_modules\prisma\build\index.js migrate resolve --applied 20261203090000_add_record_fault_description

然后重新运行本脚本。

注意不要用 migrate resolve --rolled-back，那是给执行失败的迁移用的，
列已存在时重放仍会报 duplicate column，问题不会解决。

修复后建议
----------
本次是「只修库、不换代码」的应急方案。服务器代码仍是旧包，
仪表盘等接口会恢复正常，但缺少本次新增的启动自检能力。
建议后续找时间用升级工具整体升级一次，让代码、迁移目录、账目三者长期一致。
升级步骤见 docs\troubleshooting\upgrade-with-tool-guide.md
