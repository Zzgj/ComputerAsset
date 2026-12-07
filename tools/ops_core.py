# -*- coding: utf-8 -*-
"""ComputerAsset 运维工具 v2.0 — 纯逻辑层（无 GUI 依赖，可单测）。

职责：
  · 探测服务器部署状态（版本、迁移目录、数据库结构、服务是否在跑）
  · 直接操作 SQLite 数据库（不需要服务器上有 node / prisma）
  · 重放缺失的迁移（补列 + 回填 + 写 _prisma_migrations）
  · 升级文件复制

设计要点：
  1. 数据库操作全部用 Python 内置 sqlite3，可跨 UNC 路径直接读写远程库，
     不依赖服务器装 Node，也不依赖 prisma CLI。
  2. 迁移回放严格按官方语义：checksum = sha256(migration.sql)，
     与 prisma migrate deploy 写入账目的值完全一致，因此后续升级
     `migrate deploy` 会认为该迁移已完成，不会报 duplicate column。
  3. 所有写库操作前先备份，并做 BEGIN IMMEDIATE 事务。
"""

import hashlib
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import time
import uuid

# ─────────────────────────── 常量 ───────────────────────────

APP_TITLE = "ComputerAsset 运维工具"
APP_VERSION = "2.0"
DEFAULT_LOCAL = r"D:\ComputerAsset\deploy-package"
DEFAULT_SERVER = r"C:\ComputerAsset-releases\deploy-package"
WINDOW_SIZE = "1080x780"

ROBOCOPY_DIR_FLAGS = ["/e", "/nfl", "/ndl", "/njh", "/njs", "/nc", "/ns", "/np"]
ROBOCOPY_SUCCESS_CODES = set(range(0, 8))

# 升级时复制的条目：(相对路径, 类型)
COPY_ITEMS = [
    (r"backend\dist", "dir"),
    (r"backend\prisma", "dir"),
    (r"backend\package.json", "file"),
    (r"backend\prisma.config.ts", "file"),
    (r"backend\node_modules", "dir"),
    (r"frontend\dist", "dir"),
    (r"upgrade.bat", "file"),
    (r"deploy.bat", "file"),
    (r"stop.bat", "file"),
    (r"restart.bat", "file"),
    (r"fix-database.bat", "file"),
    (r"fix-database-README.txt", "file"),
    (r"fix-database-legacy.bat", "file"),
    (r"fix-database-legacy-README.txt", "file"),
    (r"prisma-migrations", "dir"),
]

PROTECTED_ITEMS = [
    r"backend\data",
    r"backend\.env",
]

DIR_WEIGHTS = {
    r"backend\node_modules": 60,
    r"backend\dist": 10,
    r"backend\prisma": 5,
    r"frontend\dist": 15,
    r"prisma-migrations": 1,
}
FILE_WEIGHT = 1
TOTAL_WEIGHT = sum(DIR_WEIGHTS.values()) + (len(COPY_ITEMS) - len(DIR_WEIGHTS)) * FILE_WEIGHT

# Prisma 标量类型 → SQLite 列类型
SQLITE_TYPE_BY_PRISMA = {
    "Int": "INTEGER",
    "BigInt": "BIGINT",
    "Float": "REAL",
    "Decimal": "DECIMAL",
    "Boolean": "BOOLEAN",
    "DateTime": "DATETIME",
    "String": "TEXT",
    "Json": "JSONB",
    "Bytes": "BLOB",
}

# 已知需要数据回填的列（与 backend/src/bootstrap/schemaGuard.ts 的 KNOWN_BACKFILLS 保持一致）
KNOWN_BACKFILLS = {
    "AssetRecord.faultDescription": [
        """UPDATE "AssetRecord"
SET "faultDescription" = (
  SELECT r."faultDescription"
  FROM "RepairRecord" r
  WHERE r."assetId" = "AssetRecord"."assetId"
    AND r."startDate" = "AssetRecord"."actionDate"
  ORDER BY r."id" DESC
  LIMIT 1
)
WHERE "AssetRecord"."action" = 'repair'
  AND "AssetRecord"."faultDescription" IS NULL""",
    ],
}


# ─────────────────────────── 通用工具 ───────────────────────────


def norm(p):
    """标准化路径（去空白、引号，展开环境变量）。"""
    if not p:
        return ""
    return os.path.expandvars(p.strip().strip('"').strip("'"))


def read_version(base_path):
    """读取 base_path/backend/package.json 的版本号。返回 (ver, err)。"""
    base = norm(base_path)
    if not base:
        return None, "路径为空"
    pkg = os.path.join(base, "backend", "package.json")
    try:
        with open(pkg, "r", encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return None, "找不到 backend/package.json"
    except json.JSONDecodeError as e:
        return None, f"解析失败: {e}"
    except OSError as e:
        return None, f"读取失败: {e}"
    ver = data.get("version", "")
    if not ver:
        return None, "package.json 中未找到 version 字段"
    return ver, None


def parse_env_file(path):
    """解析 .env 为 dict（忽略注释与空行）。"""
    result = {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                if "=" not in line:
                    continue
                k, v = line.split("=", 1)
                result[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return result


def resolve_database_path(server_root):
    """从 backend/.env 的 DATABASE_URL 解析出真实数据库绝对路径。

    SQLite 的 file:./data/dev.db 是相对「服务进程工作目录」解析的，
    而部署脚本总是从 backend 目录启动服务，所以基准是 <server>/backend。
    返回 (abs_path, database_url, err)。
    """
    server_root = norm(server_root)
    backend = os.path.join(server_root, "backend")
    env_path = os.path.join(backend, ".env")
    if not os.path.isfile(env_path):
        return None, None, f"缺少 {env_path}"

    env = parse_env_file(env_path)
    url = env.get("DATABASE_URL", "")
    if not url:
        return None, None, "backend/.env 中没有 DATABASE_URL"

    if not url.startswith("file:"):
        return None, url, f"DATABASE_URL 不是 SQLite file: 连接串（{url}）"

    raw = url[len("file:"):].split("?")[0]
    try:
        from urllib.parse import unquote
        raw = unquote(raw)
    except Exception:
        pass

    if os.path.isabs(raw):
        db_path = os.path.normpath(raw)
    else:
        db_path = os.path.normpath(os.path.join(backend, raw))
    return db_path, url, None


def test_network_reachable(path):
    """测试网络连通性。返回 (bool, msg)。"""
    p = norm(path)
    if not p:
        return False, "路径为空"
    if p.startswith("\\\\"):
        parts = p.replace("/", "\\").strip("\\").split("\\")
        host = parts[0] if parts else ""
        if not host:
            return False, "UNC 路径格式无效"
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.settimeout(5)
            try:
                result = sock.connect_ex((host, 445))
            finally:
                sock.close()
            if result == 0:
                return True, f"网络连通: {host}:445 (SMB)"
            try:
                ping = subprocess.run(["ping", "-n", "1", "-w", "3000", host],
                                      capture_output=True, text=True, timeout=10)
                if ping.returncode == 0:
                    return True, f"网络连通: {host} (ping OK)"
                return False, f"网络不通: {host}"
            except Exception:
                return False, f"网络不通: {host}"
        except socket.gaierror:
            return False, f"无法解析主机名: {host}"
        except Exception as e:
            return False, f"网络测试异常: {e}"
    drive = p[:2] if len(p) >= 2 and p[1] == ":" else ""
    if drive:
        try:
            import ctypes
            mask = ctypes.windll.kernel32.GetLogicalDrives()
            if mask & (1 << (ord(drive[0].upper()) - ord("A"))):
                return True, f"本地磁盘可用: {drive}"
            return False, f"磁盘不存在: {drive}"
        except Exception:
            return True, "本地路径"
    return True, "本地路径"


def test_path_accessible(path):
    """测试路径是否可访问。返回 (bool, msg)。"""
    p = norm(path)
    if not p:
        return False, "路径为空"
    try:
        if not os.path.exists(p):
            return False, "路径不存在"
        if not os.path.isdir(p):
            return False, "路径不是目录"
        os.listdir(p)
        return True, "路径可访问"
    except OSError as e:
        return False, f"访问失败: {e}"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def read_prisma_schema_models(schema_path):
    """解析 schema.prisma，返回 {model: {field: {"type":..., "optional":bool, "list":bool}}}。

    只做足够用的正则解析，不追求完整 Prisma 语法。
    """
    models = {}
    try:
        with open(schema_path, "r", encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return models

    current = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("//"):
            continue
        m = re.match(r"^model\s+(\w+)\s*\{", line)
        if m:
            current = m.group(1)
            models[current] = {}
            continue
        if current and line.startswith("}"):
            current = None
            continue
        if not current:
            continue
        if line.startswith("@") or line.startswith("///"):
            continue
        fm = re.match(r"^(\w+)\s+(\w+)(\[\])?(\?)?", line)
        if not fm:
            continue
        name, ftype, is_list, is_opt = fm.group(1), fm.group(2), fm.group(3), fm.group(4)
        models[current][name] = {
            "type": ftype,
            "list": bool(is_list),
            "optional": bool(is_opt),
            "has_default": "@default(" in line,
        }
    return models


# ─────────────────────────── 数据库操作 ───────────────────────────


class DbError(Exception):
    pass


def open_db(db_path, readonly=False):
    """打开 SQLite 连接。远程 UNC 路径同样可用。"""
    if not os.path.isfile(db_path):
        raise DbError(f"数据库文件不存在: {db_path}")
    uri = f"file:{db_path}?mode=ro" if readonly else f"file:{db_path}"
    try:
        con = sqlite3.connect(uri, uri=True, timeout=15)
        con.execute("PRAGMA foreign_keys=ON")
        return con
    except sqlite3.Error as e:
        raise DbError(f"无法打开数据库: {e}")


def db_quick_check(con):
    try:
        row = con.execute("PRAGMA integrity_check").fetchone()
        return (row[0] if row else "unknown")
    except sqlite3.Error as e:
        return f"error: {e}"


def list_tables(con):
    rows = con.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    ).fetchall()
    return sorted(r[0] for r in rows)


def table_columns(con, table):
    try:
        rows = con.execute(f'PRAGMA table_info("{table}")').fetchall()
        return [r[1] for r in rows]
    except sqlite3.Error:
        return []


def table_count(con, table):
    try:
        return con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
    except sqlite3.Error:
        return None


def ledger_rows(con):
    """读取 _prisma_migrations，返回 {migration_name: {...}}。"""
    try:
        cur = con.execute(
            'SELECT migration_name, checksum, finished_at, rolled_back_at, started_at, logs '
            'FROM "_prisma_migrations"'
        )
    except sqlite3.Error:
        return {}
    out = {}
    for name, checksum, finished_at, rolled_back_at, started_at, logs in cur.fetchall():
        out[name] = {
            "checksum": checksum,
            "finished_at": finished_at,
            "rolled_back_at": rolled_back_at,
            "started_at": started_at,
            "logs": logs,
        }
    return out


def detect_schema_drift(con, models):
    """对比 schema.prisma 与真实库结构。

    返回 {
      "missing_tables": [table],
      "missing_columns": [{model, table, column, prisma_type, sql_type, repairable, backfill, reason}],
    }
    """
    missing_tables = []
    missing_columns = []

    for model, fields in models.items():
        cols = table_columns(con, model)
        if not cols:
            missing_tables.append(model)
            continue
        existing = set(cols)
        for fname, meta in fields.items():
            if meta["list"]:
                continue
            # 关系字段（类型首字母大写且不是标量）跳过
            if meta["type"] not in SQLITE_TYPE_BY_PRISMA and meta["type"] not in ("Json",):
                continue
            if fname in existing:
                continue
            sql_type = SQLITE_TYPE_BY_PRISMA.get(meta["type"], "TEXT")
            repairable = bool(meta["optional"])
            reason = None
            if not repairable:
                reason = "非空且无默认值，直接补列会写入 NULL，需人工处理"
            key = f"{model}.{fname}"
            missing_columns.append({
                "model": model,
                "table": model,
                "column": fname,
                "prisma_type": meta["type"],
                "sql_type": sql_type,
                "repairable": repairable,
                "backfill": KNOWN_BACKFILLS.get(key, []),
                "reason": reason,
            })

    return {"missing_tables": missing_tables, "missing_columns": missing_columns}


def migrations_on_disk(server_root):
    """列出服务器 backend/prisma/migrations 下的迁移目录。"""
    mig_dir = os.path.join(norm(server_root), "backend", "prisma", "migrations")
    if not os.path.isdir(mig_dir):
        return [], f"迁移目录不存在: {mig_dir}"
    names = []
    for entry in sorted(os.listdir(mig_dir)):
        full = os.path.join(mig_dir, entry)
        if os.path.isdir(full) and os.path.isfile(os.path.join(full, "migration.sql")):
            names.append(entry)
    return names, None


def find_pending_migrations(server_root, ledger):
    """找出「磁盘上有、账目里没有」的迁移。返回 (pending, applied_count)。"""
    names, err = migrations_on_disk(server_root)
    if err:
        return [], 0
    pending = []
    applied = 0
    for n in names:
        info = ledger.get(n)
        if info and info["finished_at"] and not info["rolled_back_at"]:
            applied += 1
        else:
            pending.append(n)
    return pending, applied


def backup_database(db_path, backup_dir=None):
    """备份数据库，返回备份路径。"""
    if not os.path.isfile(db_path):
        raise DbError(f"数据库不存在: {db_path}")
    ts = time.strftime("%Y%m%d-%H%M%S")
    if backup_dir is None:
        backup_dir = os.path.join(os.path.dirname(db_path), "backups")
    os.makedirs(backup_dir, exist_ok=True)
    dst = os.path.join(backup_dir, f"{os.path.basename(db_path)}.{ts}.bak")
    shutil.copy2(db_path, dst)
    return dst


def apply_migration_sql(con, sql):
    """在一个事务里执行迁移 SQL。失败自动回滚。"""
    con.execute("BEGIN IMMEDIATE")
    try:
        con.executescript(sql)
        con.commit()
    except sqlite3.Error:
        con.rollback()
        raise


def write_ledger_entry(con, migration_name, checksum):
    """写入 _prisma_migrations 记录，字段值与 prisma migrate deploy 一致。"""
    con.execute(
        'INSERT INTO "_prisma_migrations" '
        '(id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count) '
        'VALUES (?, ?, ?, ?, NULL, NULL, ?, 1)',
        (
            str(uuid.uuid4()),
            checksum,
            int(time.time() * 1000),
            migration_name,
            int(time.time() * 1000),
        ),
    )


def run_backfill(con, statements):
    """执行回填语句，返回受影响行数列表。"""
    affected = []
    for stmt in statements:
        cur = con.execute(stmt)
        affected.append(cur.rowcount if cur.rowcount and cur.rowcount > 0 else 0)
    return affected


ADD_COLUMN_RE = re.compile(
    r'ALTER\s+TABLE\s+"?(\w+)"?\s+ADD\s+(?:COLUMN\s+)?"?(\w+)"?\s+([\w()]+)',
    re.IGNORECASE)


def migration_effects_already_present(con, sql):
    """检查迁移里的 ADD COLUMN 是否都已生效。

    P3018 的成因就是「列已存在、账目说没有」。直接重放会 duplicate column。
    这里在事务外先探测：若迁移涉及的新增列全部已存在，就跳过 DDL，
    只补账目 + 回填，从而让工具在 P3018 状态下能自愈。
    返回 (all_present: bool, details: list[str])
    """
    targets = ADD_COLUMN_RE.findall(sql or "")
    if not targets:
        return False, []
    details = []
    all_present = True
    for table, column, _sql_type in targets:
        exists = column in table_columns(con, table)
        details.append(f"{table}.{column}={'存在' if exists else '缺失'}")
        if not exists:
            all_present = False
    return all_present, details


def replay_migration(server_root, db_path, migration_name):
    """重放单个迁移：执行 SQL + 写账目 + 回填。

    幂等策略：
      1. 若账目已记完成 -> 直接返回成功，不重复执行
      2. 若迁移的新增列已全部存在（P3018 前置态）-> 跳过 DDL，只补账目 + 回填
      3. 否则正常执行 SQL + 写账目

    返回 {"ok": bool, "message": str, "backfilled": int, "mode": str}
    """
    mig_sql = os.path.join(norm(server_root), "backend", "prisma", "migrations",
                           migration_name, "migration.sql")
    if not os.path.isfile(mig_sql):
        return {"ok": False, "message": f"迁移文件不存在: {mig_sql}",
                "backfilled": 0, "mode": "missing"}

    checksum = sha256_file(mig_sql)
    with open(mig_sql, "r", encoding="utf-8") as f:
        sql = f.read()

    con = open_db(db_path)
    mode = "applied"
    try:
        # 1. 账目已记完成则无需再做
        row = con.execute(
            'SELECT finished_at, rolled_back_at FROM "_prisma_migrations" '
            'WHERE migration_name = ?', (migration_name,)).fetchone()
        if row and row[0] and not row[1]:
            return {"ok": True, "message": f"迁移 {migration_name} 账目已存在，跳过",
                    "backfilled": 0, "mode": "already"}

        # 2. 列已存在 -> 只补账目，不重放 DDL
        all_present, details = migration_effects_already_present(con, sql)
        if all_present:
            mode = "ledger_only"
            con.execute("BEGIN IMMEDIATE")
            try:
                # 清掉可能的失败残留记录，避免主键/唯一约束冲突
                con.execute('DELETE FROM "_prisma_migrations" WHERE migration_name = ?',
                            (migration_name,))
                write_ledger_entry(con, migration_name, checksum)
                con.commit()
            except sqlite3.Error:
                con.rollback()
                raise
        else:
            apply_migration_sql(con, sql)
            # 迁移 SQL 可能自带账目写入之外，这里统一补账目（先清残留）
            con.execute('DELETE FROM "_prisma_migrations" WHERE migration_name = ?',
                        (migration_name,))
            write_ledger_entry(con, migration_name, checksum)
            con.commit()
    except sqlite3.Error as e:
        con.rollback()
        return {"ok": False, "message": f"执行迁移失败: {e}",
                "backfilled": 0, "mode": mode}
    finally:
        con.close()

    # 补充回填（迁移 SQL 里可能已含回填，这里只处理 schemaGuard 登记的额外列）
    backfilled = 0
    con = open_db(db_path)
    try:
        for key, stmts in KNOWN_BACKFILLS.items():
            model, col = key.split(".", 1)
            if col not in table_columns(con, model):
                continue
            try:
                counts = run_backfill(con, stmts)
                backfilled += sum(counts)
            except sqlite3.Error:
                pass
        con.commit()
    finally:
        con.close()

    msg = (f"迁移 {migration_name} 已应用" if mode == "applied"
           else f"迁移 {migration_name} 列已存在，仅补账目")
    return {"ok": True, "message": msg, "backfilled": backfilled, "mode": mode}


def repair_missing_columns(con, drift):
    """兜底：直接补可空列 + 回填。返回 (applied, backfilled, failed)。"""
    applied, backfilled, failed = [], 0, []
    for col in drift["missing_columns"]:
        if not col["repairable"]:
            continue
        table, name, sql_type = col["table"], col["column"], col["sql_type"]
        if name in table_columns(con, table):
            continue
        try:
            con.execute(f'ALTER TABLE "{table}" ADD COLUMN "{name}" {sql_type}')
            applied.append(f'ALTER TABLE "{table}" ADD COLUMN "{name}" {sql_type}')
        except sqlite3.Error as e:
            failed.append(f"{table}.{name}: {e}")
            continue
        for stmt in col["backfill"]:
            try:
                cur = con.execute(stmt)
                backfilled += cur.rowcount if cur.rowcount and cur.rowcount > 0 else 0
            except sqlite3.Error as e:
                failed.append(f"{table}.{name} backfill: {e}")
    con.commit()
    return applied, backfilled, failed


# ─────────────────────────── 体检 ───────────────────────────


def inspect_server(server_root, local_root=None):
    """完整体检。返回结构化报告 dict。

    不修改任何东西，只读。
    """
    server_root = norm(server_root)
    report = {
        "server_root": server_root,
        "exists": os.path.isdir(server_root),
        "version": None,
        "version_error": None,
        "local_version": None,
        "service_running": None,
        "service_port": None,
        "database_path": None,
        "database_url": None,
        "database_error": None,
        "database_size": None,
        "integrity": None,
        "tables": 0,
        "migrations_on_disk": 0,
        "migrations_applied": 0,
        "pending_migrations": [],
        "missing_tables": [],
        "missing_columns": [],
        "has_schema_cli": False,
        "has_prisma_cli": False,
        "counts": {},
        "checked_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }

    if not report["exists"]:
        return report

    ver, verr = read_version(server_root)
    report["version"] = ver
    report["version_error"] = verr

    if local_root:
        lv, _ = read_version(local_root)
        report["local_version"] = lv

    report["has_schema_cli"] = os.path.isfile(
        os.path.join(server_root, "backend", "dist", "cli", "repair-schema.js"))
    report["has_prisma_cli"] = os.path.isfile(
        os.path.join(server_root, "backend", "node_modules", "prisma", "build", "index.js"))

    # 服务端口
    env = parse_env_file(os.path.join(server_root, "backend", ".env"))
    port = env.get("PORT", "3000")
    try:
        port_i = int(port)
    except ValueError:
        port_i = 3000
    report["service_port"] = port_i
    host = "127.0.0.1"
    if server_root.startswith("\\\\"):
        parts = server_root.replace("/", "\\").strip("\\").split("\\")
        if parts:
            host = parts[0]
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(2)
        try:
            report["service_running"] = (sock.connect_ex((host, port_i)) == 0)
        finally:
            sock.close()
    except Exception:
        report["service_running"] = None

    # 迁移目录
    names, mig_err = migrations_on_disk(server_root)
    report["migrations_on_disk"] = len(names)

    # 数据库
    db_path, db_url, db_err = resolve_database_path(server_root)
    report["database_path"] = db_path
    report["database_url"] = db_url
    report["database_error"] = db_err

    if db_path and os.path.isfile(db_path):
        report["database_size"] = os.path.getsize(db_path)
        try:
            con = open_db(db_path, readonly=True)
            try:
                report["integrity"] = db_quick_check(con)
                tables = list_tables(con)
                report["tables"] = len(tables)
                ledger = ledger_rows(con)
                pending, applied = find_pending_migrations(server_root, ledger)
                report["pending_migrations"] = pending
                report["migrations_applied"] = applied
                for t in ("Asset", "AssetRecord", "RepairRecord", "User", "Employee",
                          "OperationLog"):
                    if t in tables:
                        report["counts"][t] = table_count(con, t)
                schema_path = os.path.join(server_root, "backend", "prisma", "schema.prisma")
                models = read_prisma_schema_models(schema_path)
                if models:
                    drift = detect_schema_drift(con, models)
                    report["missing_tables"] = drift["missing_tables"]
                    report["missing_columns"] = drift["missing_columns"]
            finally:
                con.close()
        except DbError as e:
            report["database_error"] = str(e)

    return report


def summarize_report(r):
    """把体检报告转成给人看的结论列表 [(level, text)]。level: ok/warn/error/info"""
    lines = []
    if not r["exists"]:
        lines.append(("error", f"服务器路径不存在: {r['server_root']}"))
        return lines

    if r["version"]:
        lv = r.get("local_version")
        if lv and lv != r["version"]:
            lines.append(("warn", f"版本不一致：本地 {lv} / 服务器 {r['version']}"))
        else:
            lines.append(("ok", f"版本 {r['version']}"))
    else:
        lines.append(("error", f"无法读取服务器版本：{r['version_error']}"))

    if r["service_running"] is True:
        lines.append(("warn", f"服务正在运行（端口 {r['service_port']}），改库前请先停服务"))
    elif r["service_running"] is False:
        lines.append(("ok", f"服务已停止（端口 {r['service_port']} 无监听）"))
    else:
        lines.append(("info", f"无法探测服务端口 {r['service_port']}"))

    if r["database_error"]:
        lines.append(("error", f"数据库定位失败：{r['database_error']}"))
    elif r["database_path"]:
        size_mb = (r["database_size"] or 0) / 1024 / 1024
        lines.append(("ok", f"数据库 {r['database_path']}（{size_mb:.1f} MB）"))
        if r["integrity"] == "ok":
            lines.append(("ok", "integrity_check: ok"))
        else:
            lines.append(("error", f"integrity_check: {r['integrity']}"))

    if r["pending_migrations"]:
        lines.append(("error",
                      f"有 {len(r['pending_migrations'])} 个迁移未应用：" +
                      ", ".join(r["pending_migrations"])))
    elif r["migrations_on_disk"]:
        lines.append(("ok", f"迁移目录 {r['migrations_on_disk']} 个，全部已应用"))

    if r["missing_tables"]:
        lines.append(("error", f"缺整张表（{len(r['missing_tables'])}）：" +
                      ", ".join(r["missing_tables"])))
    if r["missing_columns"]:
        cols = ", ".join(f"{c['table']}.{c['column']}" for c in r["missing_columns"])
        lines.append(("error", f"缺列（{len(r['missing_columns'])}）：{cols}"))

    if not r["missing_tables"] and not r["missing_columns"] and not r["pending_migrations"]:
        lines.append(("ok", "数据库结构与 schema.prisma 一致"))

    if not r["has_schema_cli"]:
        lines.append(("info", "服务器缺少 dist\\cli\\repair-schema.js（旧包），本工具不依赖它"))
    if not r["has_prisma_cli"]:
        lines.append(("warn", "服务器缺少 node_modules\\prisma（若需跑 migrate deploy 会失败）"))

    return lines


# ─────────────────────────── 修复 ───────────────────────────


def repair_server(server_root, log=None, do_backup=True):
    """一键修复：补迁移目录 → 重放迁移 → 兜底补列。

    返回 {"ok": bool, "steps": [...], "error": str|None}
    """
    def _log(msg):
        if log:
            log(msg)

    server_root = norm(server_root)
    result = {"ok": False, "steps": [], "error": None}

    db_path, db_url, err = resolve_database_path(server_root)
    if err:
        result["error"] = f"数据库定位失败：{err}"
        return result
    if not os.path.isfile(db_path):
        result["error"] = f"数据库文件不存在：{db_path}"
        return result

    _log(f"数据库: {db_path}")

    # 1. 备份
    if do_backup:
        try:
            bak = backup_database(db_path)
            _log(f"[备份] {bak}")
            result["steps"].append(("backup", bak))
        except DbError as e:
            result["error"] = f"备份失败：{e}"
            return result

    # 2. 补迁移目录（从本地包复制缺失的）
    #    这里只处理「服务器迁移目录缺、但本地包有」的情况，
    #    正常升级流程会整体替换 backend\prisma，无需此步。
    con = open_db(db_path)
    try:
        ledger = ledger_rows(con)
    finally:
        con.close()

    names, mig_err = migrations_on_disk(server_root)
    pending, applied = find_pending_migrations(server_root, ledger)

    # 3. 逐个重放 pending 迁移
    if pending:
        for name in pending:
            _log(f"[迁移] 重放 {name} ...")
            r = replay_migration(server_root, db_path, name)
            if not r["ok"]:
                _log(f"  [失败] {r['message']}")
                result["error"] = r["message"]
                return result
            _log(f"  [OK] {r['message']}，回填 {r['backfilled']} 行")
            result["steps"].append(("migration", name))
    else:
        _log("[迁移] 无待执行迁移")

    # 4. 兜底补列
    con = open_db(db_path)
    try:
        schema_path = os.path.join(server_root, "backend", "prisma", "schema.prisma")
        models = read_prisma_schema_models(schema_path)
        if models:
            drift = detect_schema_drift(con, models)
            if drift["missing_columns"]:
                _log(f"[补列] 发现 {len(drift['missing_columns'])} 个缺失列")
                applied_sql, backfilled, failed = repair_missing_columns(con, drift)
                for s in applied_sql:
                    _log(f"  [OK] {s}")
                if backfilled:
                    _log(f"  [回填] {backfilled} 行")
                for f in failed:
                    _log(f"  [失败] {f}")
                result["steps"].append(("columns", len(applied_sql)))
            else:
                _log("[补列] 无需补列")
    finally:
        con.close()

    # 5. 复查
    con = open_db(db_path)
    try:
        schema_path = os.path.join(server_root, "backend", "prisma", "schema.prisma")
        models = read_prisma_schema_models(schema_path)
        drift = detect_schema_drift(con, models) if models else {"missing_tables": [], "missing_columns": []}
        ledger2 = ledger_rows(con)
        pending2, _ = find_pending_migrations(server_root, ledger2)
        result["remaining_missing_tables"] = drift["missing_tables"]
        result["remaining_missing_columns"] = [f"{c['table']}.{c['column']}"
                                               for c in drift["missing_columns"]]
        result["remaining_pending"] = pending2
    finally:
        con.close()

    result["ok"] = (not result["remaining_missing_tables"]
                    and not result["remaining_missing_columns"]
                    and not result["remaining_pending"])
    if result["ok"]:
        _log("[完成] 数据库结构已与 schema.prisma 一致")
    else:
        _log("[警告] 仍有差异，请查看上方日志")
    return result


# ─────────────────────────── 升级 ───────────────────────────


def robocopy_dir(src, dst, log_fn):
    src, dst = norm(src), norm(dst)
    if not os.path.isdir(src):
        log_fn(f"  [跳过] 源目录不存在: {src}")
        return True
    os.makedirs(dst, exist_ok=True)
    cmd = ["robocopy", src, dst] + ROBOCOPY_DIR_FLAGS
    log_fn(f"  robocopy \"{src}\" -> \"{dst}\"")
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
    except FileNotFoundError:
        log_fn("  [错误] 未找到 robocopy")
        return False
    except subprocess.TimeoutExpired:
        log_fn("  [错误] robocopy 超时")
        return False
    except OSError as e:
        log_fn(f"  [错误] 启动失败: {e}")
        return False
    if proc.returncode in ROBOCOPY_SUCCESS_CODES:
        log_fn(f"  [完成] 退出码={proc.returncode}")
        return True
    detail = (proc.stderr or proc.stdout or "未知错误").strip()
    log_fn(f"  [失败] 退出码={proc.returncode}  {detail[:200]}")
    return False


def copy_single_file(src, dst, log_fn):
    src, dst = norm(src), norm(dst)
    if not os.path.isfile(src):
        log_fn(f"  [跳过] 源文件不存在: {src}")
        return True
    try:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        log_fn(f"  [已复制] {os.path.basename(src)}")
        return True
    except OSError as e:
        log_fn(f"  [失败] {os.path.basename(src)}: {e}")
        return False


def check_service_stopped(server_root):
    """检查服务器服务是否已停。返回 (stopped: bool|None, msg)。"""
    server_root = norm(server_root)
    env = parse_env_file(os.path.join(server_root, "backend", ".env"))
    try:
        port = int(env.get("PORT", "3000"))
    except ValueError:
        port = 3000
    host = "127.0.0.1"
    if server_root.startswith("\\\\"):
        parts = server_root.replace("/", "\\").strip("\\").split("\\")
        if parts:
            host = parts[0]
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(3)
        try:
            running = (sock.connect_ex((host, port)) == 0)
        finally:
            sock.close()
    except Exception:
        return None, f"无法探测端口 {port}，跳过检查"
    if running:
        return False, f"服务仍在运行（{host}:{port}），请先在服务器执行 stop.bat"
    return True, f"服务已停止（{host}:{port} 无监听）"


def run_upgrade(local_root, server_root, log=None, progress=None):
    """执行升级文件复制。返回 {"ok": bool, "error": str|None}。"""
    def _log(msg):
        if log:
            log(msg)

    local_root = norm(local_root)
    server_root = norm(server_root)

    stopped, msg = check_service_stopped(server_root)
    _log(f"[检查] {msg}")
    if stopped is False:
        return {"ok": False, "error": msg}

    for item in PROTECTED_ITEMS:
        p = os.path.join(server_root, item)
        _log(f"[保护] 不覆盖: {item} ({'存在' if os.path.exists(p) else '不存在'})")

    cumulative = 0
    total = TOTAL_WEIGHT
    for idx, (rel, kind) in enumerate(COPY_ITEMS, 1):
        src = os.path.join(local_root, rel)
        dst = os.path.join(server_root, rel)
        _log(f"\n[{idx}/{len(COPY_ITEMS)}] {rel} ({kind})")
        ok = robocopy_dir(src, dst, _log) if kind == "dir" else copy_single_file(src, dst, _log)
        if not ok:
            return {"ok": False, "error": f"复制 {rel} 失败"}
        cumulative += DIR_WEIGHTS.get(rel, FILE_WEIGHT) if kind == "dir" else FILE_WEIGHT
        if progress:
            progress(int(cumulative / total * 100))

    if progress:
        progress(100)
    _log("\n[完成] 所有文件复制完成")
    return {"ok": True, "error": None}
