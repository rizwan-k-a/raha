"""Fallback for Power BI: export every rpt view and table to database/powerbi/csv/*.csv."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "etl"))
from common import connect  # noqa: E402

out = Path(__file__).resolve().parent / "csv"
out.mkdir(exist_ok=True)
conn = connect()
cur = conn.cursor()
cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'rpt' ORDER BY 1")
for (name,) in cur.fetchall():
    with open(out / f"{name}.csv", "w", encoding="utf-8", newline="") as f:
        cur.copy_expert(f"COPY (SELECT * FROM rpt.{name}) TO STDOUT WITH CSV HEADER", f)
    print("  wrote", name)
