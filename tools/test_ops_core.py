# -*- coding: utf-8 -*-
"""ops_core 自测：验证体检、迁移重放、补列、checksum 兼容性。

用真实 dev.db 副本构造各种故障态，断言修复结果。
"""
import os
import shutil
import sqlite3
import sys
import tempfile

sys.path.insert(0, "tools")
import ops_core as c

SRC_DB = "backend/data/dev.db"
PKG = "deploy-package"
MIG = "20261203090000_add_record_fault_description"

PASS, FAIL = [], []


def check(name, cond, detail=""):
    if cond:
        PASS.append(name)
        print(f"  [PASS] {name}")
    else:
        FAIL.append(f"{name} :: {detail}")
        print(f"  [FAIL] {name}  {detail}")


def make_env(tmp):
    """构造模拟服务器目录。"""
    root = os.path.join(tmp, "server")
    backend = os.path.join(root, "backend")
    os.makedirs(os.path.join(backend, "data"), exist_ok=True)
    os.makedirs(os.path.join(backend, "prisma", "migrations"), exist_ok=True)

    # 复制迁移目录
    src_mig = os.path.join(PKG, "backend", "prisma", "migrations")
    for name in os.listdir(src_mig):
        s = os.path.join(src_mig, name)
        if os.path.isdir(s):
            shutil.copytree(s, os.path.join(backend, "prisma", "migrations", name))
    shutil.copy2(os.path.join(PKG, "backend", "prisma", "schema.prisma"),
                 os.path.join(backend, "prisma", "schema.prisma"))
    shutil.copy2(os.path.join(PKG, "backend", "package.json"),
                 os.path.join(backend, "package.json"))

    with open(os.path.join(backend, ".env"), "w", encoding="utf-8") as f:
        f.write('DATABASE_URL="file:./data/dev.db"\nPORT=3000\nJWT_SECRET="x"\n')

    shutil.copy2(SRC_DB, os.path.join(backend, "data", "dev.db"))
    return root, os.path.join(backend, "data", "dev.db")


def break_db(db, mode):
    con = sqlite3.connect(db)
    cur = con.cursor()
    cur.execute('ALTER TABLE "AssetRecord" DROP COLUMN "faultDescription"')
    if mode == "no_ledger":
        cur.execute('DELETE FROM "_prisma_migrations" WHERE migration_name=?', (MIG,))
    elif mode == "failed_ledger":
        cur.execute('UPDATE "_prisma_migrations" SET finished_at=NULL, rolled_back_at=NULL '
                    'WHERE migration_name=?', (MIG,))
    con.commit()
    con.close()


def state(db):
    con = sqlite3.connect(db)
    cols = [r[1] for r in con.execute('PRAGMA table_info("AssetRecord")')]
    ledger = con.execute('SELECT finished_at, rolled_back_at FROM "_prisma_migrations" '
                         'WHERE migration_name=?', (MIG,)).fetchone()
    filled = con.execute('SELECT COUNT(*) FROM "AssetRecord" WHERE action=\'repair\' '
                         'AND "faultDescription" IS NOT NULL').fetchone()[0]
    total = con.execute('SELECT COUNT(*) FROM "AssetRecord"').fetchone()[0]
    integ = con.execute('PRAGMA integrity_check').fetchone()[0]
    con.close()
    return {"has_col": "faultDescription" in cols, "ledger": ledger,
            "filled": filled, "total": total, "integrity": integ}


print("=" * 60)
print("1. schema 解析与类型映射")
print("=" * 60)
models = c.read_prisma_schema_models(os.path.join(PKG, "backend", "prisma", "schema.prisma"))
check("解析出模型", len(models) > 10, f"got {len(models)}")
check("AssetRecord 含 faultDescription", "faultDescription" in models.get("AssetRecord", {}))
check("faultDescription 可空", models["AssetRecord"]["faultDescription"]["optional"] is True)
check("action 非空", models["AssetRecord"]["action"]["optional"] is False)
check("String 映射 TEXT", c.SQLITE_TYPE_BY_PRISMA["String"] == "TEXT")
check("DateTime 映射 DATETIME", c.SQLITE_TYPE_BY_PRISMA["DateTime"] == "DATETIME")

print()
print("=" * 60)
print("2. DATABASE_URL 路径解析")
print("=" * 60)
tmp = tempfile.mkdtemp()
try:
    root, db = make_env(tmp)
    p, url, err = c.resolve_database_path(root)
    check("解析相对路径", err is None and p == os.path.normpath(db), f"{p} vs {db}")
    check("DATABASE_URL 正确", url == "file:./data/dev.db", url)

    print()
    print("=" * 60)
    print("3. 体检：故障态能被识别")
    print("=" * 60)
    break_db(db, "no_ledger")
    r = c.inspect_server(root, PKG)
    check("识别缺列", len(r["missing_columns"]) == 1,
          str([x["column"] for x in r["missing_columns"]]))
    check("识别待执行迁移", MIG in r["pending_migrations"], str(r["pending_migrations"]))
    check("integrity ok", r["integrity"] == "ok", str(r["integrity"]))
    check("读出版本", r["version"] == "1.6.6", str(r["version"]))
    check("数据量读取", r["counts"].get("AssetRecord") == 1023, str(r["counts"]))

    print()
    print("=" * 60)
    print("4. 修复：重放迁移（no_ledger 场景）")
    print("=" * 60)
    logs = []
    res = c.repair_server(root, log=logs.append, do_backup=True)
    check("修复成功", res["ok"] is True, str(res.get("error")))
    st = state(db)
    check("列已补", st["has_col"] is True)
    check("账目 finished_at 有值", st["ledger"] and st["ledger"][0] is not None, str(st["ledger"]))
    check("账目未回滚", st["ledger"] and st["ledger"][1] is None, str(st["ledger"]))
    check("历史回填 4 行", st["filled"] == 4, str(st["filled"]))
    check("数据量未变", st["total"] == 1023, str(st["total"]))
    check("integrity 仍 ok", st["integrity"] == "ok", st["integrity"])

    # checksum 必须与官方一致
    con = sqlite3.connect(db)
    ck = con.execute('SELECT checksum FROM "_prisma_migrations" WHERE migration_name=?',
                     (MIG,)).fetchone()[0]
    con.close()
    official = c.sha256_file(os.path.join(PKG, "backend", "prisma", "migrations", MIG,
                                          "migration.sql"))
    check("checksum 与官方一致", ck == official, f"{ck} vs {official}")

    print()
    print("=" * 60)
    print("5. 幂等：再修一次不应出错")
    print("=" * 60)
    res2 = c.repair_server(root, log=lambda m: None, do_backup=True)
    check("二次修复成功", res2["ok"] is True, str(res2.get("error")))
    st2 = state(db)
    check("二次修复后数据仍完整", st2["total"] == 1023, str(st2["total"]))
    check("二次修复后回填仍 4 行", st2["filled"] == 4, str(st2["filled"]))

    print()
    print("=" * 60)
    print("6. failed_ledger 场景（账目在但 finished_at 为空）")
    print("=" * 60)
    break_db(db, "failed_ledger")
    r3 = c.inspect_server(root, PKG)
    check("识别为待执行", MIG in r3["pending_migrations"], str(r3["pending_migrations"]))
    res3 = c.repair_server(root, log=lambda m: None, do_backup=True)
    st3 = state(db)
    check("failed_ledger 修复成功", res3["ok"] is True, str(res3.get("error")))
    check("failed_ledger 列已补", st3["has_col"] is True)
    check("failed_ledger 回填 4 行", st3["filled"] == 4, str(st3["filled"]))

    print()
    print("=" * 60)
    print("7. 健康库：体检应全部通过")
    print("=" * 60)
    healthy_root = os.path.join(tmp, "healthy")
    shutil.copytree(root, healthy_root)
    hdb = os.path.join(healthy_root, "backend", "data", "dev.db")
    # 用真实健康库替换
    shutil.copy2(SRC_DB, hdb)
    rh = c.inspect_server(healthy_root, PKG)
    check("健康库无缺列", len(rh["missing_columns"]) == 0, str(rh["missing_columns"]))
    check("健康库无待执行迁移", len(rh["pending_migrations"]) == 0, str(rh["pending_migrations"]))
    lines = c.summarize_report(rh)
    check("体检结论含『一致』", any("一致" in t for _, t in lines), str(lines))

    print()
    print("=" * 60)
    print("8. 路径不存在时的降级")
    print("=" * 60)
    bad = c.inspect_server(os.path.join(tmp, "nope"), PKG)
    check("不存在路径被识别", bad["exists"] is False)
    bad_lines = c.summarize_report(bad)
    check("给出错误结论", any(lv == "error" for lv, _ in bad_lines), str(bad_lines))

finally:
    shutil.rmtree(tmp, ignore_errors=True)

print()
print("=" * 60)
print(f"结果: {len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    for f in FAIL:
        print("  FAILED:", f)
    sys.exit(1)
print("=" * 60)
