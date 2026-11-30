# RAHA on Supabase

The hosted copy of the database (project `raha`, region ap-south-1) used by Power BI and the app.

- `seed/` holds the built database (all schemas except `staging`) as gzip CSV, made by `export_seed.py`.
  The data comes from open datasets: MIMIC-IV demo and eICU demo (ODbL), MTSamples, Counsel Chat (MIT), NHANES (public domain).
  Their licences and file hashes are in `meta.sources`.
- `functions/raha-seed/` is the one-off loader that was deployed while loading and deleted afterwards.
  It reads the SQL files and seed files from this repository at a fixed commit and copies them in with `COPY`.

To load a fresh project: run `database/sql/01, 03, 04, 05, 06` in order, disable user triggers on the loom, ygg and svault tables,
copy every file in `seed/manifest.json` order, re-enable the triggers, then check `SELECT * FROM rpt.integrity_status`.
