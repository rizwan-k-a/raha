# RAHA: start here

This folder holds:

- `raha\` : the full project (React app, `database\` with SQL, loaders, tests, notebooks to come)
- `raha_database.dump` : the ready-built PostgreSQL database (fastest way to get going)
- `powerbi_csv.zip` : the same reporting tables as CSV, already extracted to `raha\database\powerbi\csv\`

## Fastest: restore the ready-built database (2 minutes)

1. Install PostgreSQL 16 for Windows (https://www.postgresql.org/download/windows/). Keep port 5432; remember the `postgres` password.
2. Open "SQL Shell (psql)" or a terminal in this folder and run:

```
"C:\Program Files\PostgreSQL\16\bin\createdb.exe" -U postgres raha
"C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -U postgres -d raha --no-owner --disable-triggers raha_database.dump
```

   (`--disable-triggers` matters: it stops the audit triggers from logging the restore as new events.)

3. Check it: open pgAdmin, connect to `raha`, and run `SELECT * FROM rpt.integrity_status;`
   You should see `chain_valid = true` and `checkpoints_exact = 400`.

## Or rebuild everything from the public sources (about 3 minutes)

```
cd raha
pip install -r database\requirements.txt
set PGHOST=localhost
set PGUSER=postgres
set PGPASSWORD=<your password>
python database\etl\run_all.py
```

It downloads the MIMIC-IV demo (52 MB) from PhysioNet's open bucket; the other files are already in `raha\data\raw\`.

## Then

- Sample queries: `raha\database\queries\sample_queries.sql`
- Power BI: `raha\database\powerbi\POWERBI.md`
- What every score and test means: `raha\database\EXPLAINER.md`
- Data sources and setup: `raha\database\README.md`
