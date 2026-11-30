"""Export the built RAHA database (without the staging schema) as gzip CSV chunks for loading into Supabase.

Usage: python database/supabase/export_seed.py      (after database/etl/run_all.py)
Writes database/supabase/seed/*.csv.gz and seed/manifest.json (load order, table, columns, file).
Generated columns are left out; Postgres recomputes them on load.
"""
import gzip
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "etl"))
from common import connect  # noqa: E402

OUT = Path(__file__).resolve().parent / "seed"
CHUNK = 40000
ORDER = ["meta.sources", "meta.data_dictionary", "meta.build_info",
         "loom.patients", "loom.clinicians", "loom.encounters", "loom.diagnoses", "loom.observations", "loom.medications",
         "loom.source_documents", "loom.assessments", "loom.evidence_records", "loom.outcomes",
         "ygg.relationships", "svault.audit_events", "svault.integrity_manifests", "svault.asof_checkpoints"]


def main():
    OUT.mkdir(exist_ok=True)
    for f in OUT.glob("*.csv.gz"):
        f.unlink()
    conn = connect()
    cur = conn.cursor()
    cur.execute("""SELECT table_schema || '.' || table_name FROM information_schema.tables
                    WHERE table_schema = 'rpt' AND table_type = 'BASE TABLE' ORDER BY 1""")
    tables = ORDER + [r[0] for r in cur.fetchall()]
    manifest = []
    for t in tables:
        s, n = t.split(".")
        cur.execute("""SELECT column_name FROM information_schema.columns WHERE table_schema = %s AND table_name = %s
                        AND is_generated = 'NEVER' ORDER BY ordinal_position""", (s, n))
        cols = [r[0] for r in cur.fetchall()]
        buf = io.StringIO()
        cur.copy_expert(f"COPY (SELECT {', '.join(cols)} FROM {t} ORDER BY 1) TO STDOUT WITH (FORMAT csv)", buf)
        lines = buf.getvalue().splitlines(keepends=True)
        # a CSV value can hold a newline: re-join physical lines into records by counting quotes
        records, cur_rec, quotes = [], "", 0
        for ln in lines:
            cur_rec += ln
            quotes += ln.count('"')
            if quotes % 2 == 0:
                records.append(cur_rec)
                cur_rec, quotes = "", 0
        for i in range(0, max(len(records), 1), CHUNK):
            name = f"{t}.{i // CHUNK:03d}.csv.gz"
            with gzip.open(OUT / name, "wt", encoding="utf-8", compresslevel=9) as f:
                f.write("".join(records[i:i + CHUNK]))
            manifest.append({"table": t, "columns": cols, "file": name, "rows": len(records[i:i + CHUNK])})
        print(f"  {t:36s} {len(records):>9,} rows")
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(f"{len(manifest)} files, {sum(p.stat().st_size for p in OUT.glob('*.gz')) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
