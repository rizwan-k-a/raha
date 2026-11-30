"""Build the whole RAHA database in one command.

    python database/etl/run_all.py            # download (if needed), create, stage, build, evaluate, test
    python database/etl/run_all.py --no-eval  # skip the 2-minute leakage experiment

Needs: PostgreSQL 16 running, a user allowed to create databases, and PG* environment variables
(PGHOST, PGPORT, PGUSER, PGPASSWORD). The database named by PGDATABASE (default raha) is dropped and recreated.
"""
import os
import subprocess
import sys
import time

import psycopg2

from common import DB_DIR, ROOT, SQL_DIR, connect, run_sql_file

HERE = os.path.dirname(os.path.abspath(__file__))


def step(name, fn):
    t = time.time()
    print(f"\n== {name}")
    fn()
    print(f"   done in {time.time() - t:.1f}s")


def recreate():
    db = os.environ.get("PGDATABASE", "raha")
    admin = psycopg2.connect(dbname="postgres")
    admin.autocommit = True
    with admin.cursor() as cur:
        cur.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = %s AND pid <> pg_backend_pid()", (db,))
        cur.execute(f'DROP DATABASE IF EXISTS "{db}"')
        cur.execute(f'CREATE DATABASE "{db}"')
    admin.close()
    conn = connect()
    for f in sorted(SQL_DIR.glob("0*.sql")):
        print("   ", f.name)
        run_sql_file(conn, f)
    conn.close()


def py(script):
    def run():
        subprocess.run([sys.executable, os.path.join(HERE, script)], check=True)
    return run


if __name__ == "__main__":
    os.environ.setdefault("PGDATABASE", "raha")
    step("1. Download open datasets", py("download.py"))
    step("2. Create database and schemas", recreate)
    step("3. Load staging (raw public data)", py("stage.py"))
    step("4. Build Temporal Loom, Yggdrasil, Sovereign Vault", py("build.py"))
    if "--no-eval" not in sys.argv:
        step("5. Leakage experiment", py("evaluate.py"))
    step("6. Tests", lambda: subprocess.run([sys.executable, "-m", "pytest", str(DB_DIR / "tests"), "-q"], check=True))
