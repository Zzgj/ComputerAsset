@echo off
chcp 65001 >nul 2>&1
setlocal enabledelayedexpansion

REM ============================================================
REM  ComputerAsset Database Structure Repair
REM
REM  Symptom: asset list works, but dashboard / records are empty
REM           or return 500 with
REM           SQLITE_ERROR: no such column: main.AssetRecord.xxx
REM
REM  Cause: _prisma_migrations ledger does not match the real DB.
REM         (a) the migration is missing from the ledger entirely
REM             (server migrations folder was never updated)
REM         (b) ledger says applied, but the real table lacks the column
REM
REM  Strategy: run `prisma migrate deploy` first so the official
REM            migration adds the column, backfills history and writes
REM            the ledger entry in one step. Only fall back to a bare
REM            ALTER TABLE when migrations are unavailable.
REM            A bare ALTER without a ledger entry makes the next
REM            migrate deploy fail with P3018 duplicate column name,
REM            turning "API 500" into "upgrade blocked".
REM
REM  NOTE: keep every REM line ASCII-only. cmd.exe misparses this file
REM        when REM lines contain non-ASCII text under chcp 65001.
REM ============================================================

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

REM Locate backend dir. Works when placed in deploy-package root
REM or directly inside deploy-package\backend
if exist "%ROOT_DIR%\backend\dist\cli\repair-schema.js" (
    set "BACKEND_DIR=%ROOT_DIR%\backend"
) else if exist "%ROOT_DIR%\dist\cli\repair-schema.js" (
    set "BACKEND_DIR=%ROOT_DIR%"
) else (
    echo   [FAIL] Cannot find backend\dist\cli\repair-schema.js
    echo          Put this script in the deploy-package root, next to deploy.bat
    pause
    exit /b 1
)

cls
echo.
echo   +---------------------------------------------------+
echo   ^|   ComputerAsset 数据库结构体检 / 修复              ^|
echo   +---------------------------------------------------+
echo.
echo   Backend : %BACKEND_DIR%
echo.

if not exist "%BACKEND_DIR%\.env" (
    echo   [FAIL] backend\.env not found, cannot locate the database.
    pause
    exit /b 1
)

echo -----------------------------------------------------------
echo   [1/4] 停止服务（避免数据库被占用）
echo -----------------------------------------------------------
echo.
if exist "%ROOT_DIR%\stop.bat" (
    call "%ROOT_DIR%\stop.bat" nopause
) else (
    echo   [INFO] stop.bat not found, make sure the service is stopped
)
ping -n 3 127.0.0.1 >nul 2>&1

echo.
echo -----------------------------------------------------------
echo   [2/4] 体检（会打印真实数据库文件路径）
echo -----------------------------------------------------------
echo.
pushd "%BACKEND_DIR%"
node "%BACKEND_DIR%\dist\cli\repair-schema.js" --check
set "CHECK_RC=!errorlevel!"
popd

if !CHECK_RC! equ 0 (
    echo.
    echo   [OK] 数据库结构与 schema.prisma 一致，无需修复。
    echo        若页面仍无数据，请强制刷新浏览器（Ctrl+F5）后再看。
    echo.
    pause
    exit /b 0
)

echo.
echo -----------------------------------------------------------
echo   [3/4] 优先重放官方迁移（补列 + 回填 + 写账目）
echo -----------------------------------------------------------
echo.
echo   说明：migrate deploy 只执行账目里没有的迁移。
echo         若账目已记该迁移为完成、真实库却缺列，它会输出
echo         No pending migrations 并跳过，此时进入 [4/4] 兜底。
echo.
pushd "%BACKEND_DIR%"
if exist "%BACKEND_DIR%\node_modules\prisma\build\index.js" (
    node "%BACKEND_DIR%\node_modules\prisma\build\index.js" migrate deploy
    set "MIG_RC=!errorlevel!"
) else (
    echo   [WARN] prisma CLI not found, skip migration replay
    set "MIG_RC=99"
)
popd

if !MIG_RC! equ 0 (
    echo.
    echo   [OK] 迁移重放完成，复查结构 ...
    pushd "%BACKEND_DIR%"
    node "%BACKEND_DIR%\dist\cli\repair-schema.js" --check
    set "RECHECK_RC=!errorlevel!"
    popd
    if !RECHECK_RC! equ 0 (
        echo.
        echo   [OK] 修复完成。现在可以重新启动服务：
        echo        双击 deploy.bat（或 restart.bat）
        echo.
        pause
        exit /b 0
    )
    echo.
    echo   [INFO] 迁移已完成但结构仍有差异，进入兜底补列 ...
) else (
    echo.
    echo   [WARN] migrate deploy returned !MIG_RC!, fall back to ALTER
)

echo.
echo -----------------------------------------------------------
echo   [4/4] 兜底：直接补可空列并回填历史数据
echo -----------------------------------------------------------
echo.
echo   注意：这一步不会写入 _prisma_migrations。
echo         若后续升级再跑 migrate deploy 报 duplicate column name，
echo         说明账目缺该迁移记录，处理方式见
echo         fix-database-README.txt 的 P3018 一节。
echo.
pushd "%BACKEND_DIR%"
node "%BACKEND_DIR%\dist\cli\repair-schema.js" --fix
set "FIX_RC=!errorlevel!"
popd

echo.
if !FIX_RC! equ 0 (
    echo   [OK] 兜底修复完成。现在可以重新启动服务：
    echo        双击 deploy.bat（或 restart.bat）
) else (
    echo   [WARN] 仍有差异，请把上面的 [错误] / [FAIL] 内容反馈给维护人员。
    echo          参考文档：docs\troubleshooting\dashboard-no-data.md
)
echo.
pause
