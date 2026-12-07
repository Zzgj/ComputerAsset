@echo off
chcp 65001 >nul 2>&1
setlocal enabledelayedexpansion

REM ============================================================
REM  ComputerAsset Minimal Database Repair (legacy package safe)
REM
REM  Use this when `node dist\cli\repair-schema.js` reports
REM  MODULE_NOT_FOUND, i.e. the server still runs an older
REM  deploy-package that lacks the schema-guard CLI.
REM
REM  What it does:
REM    1. stop the service
REM    2. back up backend\data\dev.db
REM    3. copy the missing migration folder from this package
REM    4. run prisma migrate deploy (adds column + backfills + ledger)
REM    5. verify the column really exists
REM
REM  Requires: node_modules\prisma\build\index.js present in backend.
REM  NOTE: keep every REM line ASCII-only. cmd.exe misparses the file
REM        when REM lines contain non-ASCII text under chcp 65001.
REM ============================================================

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

if exist "%ROOT_DIR%\backend\dist\server.js" (
    set "BACKEND_DIR=%ROOT_DIR%\backend"
) else if exist "%ROOT_DIR%\dist\server.js" (
    set "BACKEND_DIR=%ROOT_DIR%"
) else (
    echo   [FAIL] Cannot find backend\dist\server.js
    echo          Put this script in the deploy-package root, next to deploy.bat
    pause
    exit /b 1
)

set "MIG_NAME=20261203090000_add_record_fault_description"
set "MIG_SRC=%ROOT_DIR%\prisma-migrations\%MIG_NAME%"

cls
echo.
echo   +---------------------------------------------------+
echo   ^|   ComputerAsset 最小化数据库修复（旧包可用）        ^|
echo   +---------------------------------------------------+
echo.
echo   Backend : %BACKEND_DIR%
echo   Migration: %MIG_NAME%
echo.

if not exist "%BACKEND_DIR%\.env" (
    echo   [FAIL] backend\.env not found, cannot locate the database.
    pause
    exit /b 1
)

if not exist "%BACKEND_DIR%\node_modules\prisma\build\index.js" (
    echo   [FAIL] backend\node_modules\prisma\build\index.js not found.
    echo          Cannot run migrations without the prisma CLI.
    pause
    exit /b 1
)

echo -----------------------------------------------------------
echo   [1/5] 停止服务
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
echo   [2/5] 备份数据库
echo -----------------------------------------------------------
echo.
for /f "tokens=1-4 delims=/: " %%a in ("%date% %time%") do set "TS=%%a%%b%%c%%d"
set "TS=!TS: =0!"
set "DB_FILE=%BACKEND_DIR%\data\dev.db"
if exist "!DB_FILE!" (
    copy /y "!DB_FILE!" "!DB_FILE!.bak.!TS!" >nul 2>&1
    if errorlevel 1 (
        echo   [WARN] Backup failed. Stop the service first, then rerun.
        echo          Continuing is risky - press Ctrl+C to abort.
        pause
    ) else (
        echo   [OK] Backup: !DB_FILE!.bak.!TS!
    )
) else (
    echo   [WARN] !DB_FILE! not found. Check DATABASE_URL in backend\.env
    pause
)

echo.
echo -----------------------------------------------------------
echo   [3/5] 补齐缺失的迁移目录
echo -----------------------------------------------------------
echo.
if exist "%BACKEND_DIR%\prisma\migrations\%MIG_NAME%" (
    echo   [OK] Migration folder already present
) else if exist "%MIG_SRC%" (
    xcopy "%MIG_SRC%" "%BACKEND_DIR%\prisma\migrations\%MIG_NAME%\" /e /i /y >nul 2>&1
    if errorlevel 1 (
        echo   [FAIL] Copy failed. Check write permission on backend\prisma.
        pause
        exit /b 1
    )
    echo   [OK] Copied %MIG_NAME%
) else (
    echo   [FAIL] Migration source not found: %MIG_SRC%
    echo          Make sure this script ships with the prisma-migrations folder.
    pause
    exit /b 1
)

echo.
echo -----------------------------------------------------------
echo   [4/5] 执行 prisma migrate deploy
echo -----------------------------------------------------------
echo.
pushd "%BACKEND_DIR%"
node node_modules\prisma\build\index.js migrate deploy
set "MIG_RC=!errorlevel!"
popd

if not !MIG_RC! equ 0 (
    echo.
    echo   [FAIL] migrate deploy failed with code !MIG_RC!
    echo          If it says "duplicate column name", the column already
    echo          exists but the ledger is missing the row. Run:
    echo            node node_modules\prisma\build\index.js migrate resolve --applied %MIG_NAME%
    echo          then run this script again.
    pause
    exit /b 1
)

echo.
echo -----------------------------------------------------------
echo   [5/5] 验证
echo -----------------------------------------------------------
echo.
echo   Checking the column through prisma db execute ...
pushd "%BACKEND_DIR%"
echo PRAGMA table_info("AssetRecord"); | node node_modules\prisma\build\index.js db execute --stdin
popd

echo.
echo   Please confirm the output above lists faultDescription.
echo   Then start the service:
echo       double-click deploy.bat  (or restart.bat)
echo   Finally press Ctrl+F5 in the browser.
echo.
pause
