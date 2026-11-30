# Power BI on the RAHA database: a beginner's guide

The database lives in Supabase (project **raha**, region Mumbai). Power BI reads the `rpt` views, which are flat tables made for reporting.
Nothing in Power BI changes the database.

## Step 1. Get the connection details from Supabase (2 minutes)

1. Open <https://supabase.com/dashboard>, open project **raha**.
2. Click **Connect** (top bar). Choose the **Session pooler** tab. You will see:
   - Host: something like `aws-1-ap-south-1.pooler.supabase.com`
   - Port: `5432`
   - Database: `postgres`
   - User: `postgres.vnnlqsvxraljspgkouwn`
   Use the **session pooler**, not the direct connection: the direct host needs IPv6, which most home networks do not have.
3. You need the database password. If you do not know it: **Project Settings > Database > Reset database password**, and save the new one in a safe place.

## Step 2. Connect Power BI Desktop (3 minutes)

1. Open Power BI Desktop. **Home > Get data > More... > Database > PostgreSQL database > Connect**.
2. **Server**: the host and port together, for example `aws-1-ap-south-1.pooler.supabase.com:5432`.
   **Database**: `postgres`. **Data Connectivity mode**: **Import**. Click **OK**.
3. Choose **Database** on the left, enter the user `postgres.vnnlqsvxraljspgkouwn` and your password. Click **Connect**.
4. If Power BI says the certificate is not trusted: in Supabase, **Project Settings > Database > SSL Configuration > Download certificate**,
   double-click the file in Windows, **Install Certificate > Local Machine > Trusted Root Certification Authorities**, then try again.

**No internet at the venue?** Use the local copy instead: Server `localhost`, Database `raha` (after restoring `raha_database.dump`),
or **Get data > Folder** on `database/powerbi/csv` (made by `python database/powerbi/export_csv.py`).

## Step 3. Pick the tables (1 minute)

In the Navigator, expand **rpt** and tick:

| Tick this | What it holds |
| --- | --- |
| `rpt.dim_patient` | one row per patient (both cohorts) |
| `rpt.fact_stay` | one row per hospital stay, with the real outcome |
| `rpt.fact_diagnosis`, `rpt.fact_assessment`, `rpt.fact_document`, `rpt.fact_evidence`, `rpt.fact_relationship` | the RAHA layers |
| `rpt.recording_lag`, `rpt.recording_lag_buckets` | how late facts were written down |
| `rpt.provenance_rows`, `rpt.data_dictionary`, `rpt.sources` | what is sourced, linked, derived, filled |
| `rpt.integrity_status` | Sovereign Vault checks |
| `rpt.model_results`, `rpt.leakage_audit`, `rpt.model_design`, `rpt.data_split` | the leakage experiment and the locked test set |

Click **Load**. Skip `rpt.patient_timeline` unless you need page 4 (it is large).

## Step 4. Connect the tables (2 minutes)

Click the **Model view** icon (left side, third icon). Drag `patient_id` from `rpt dim_patient` onto `patient_id` in each `fact_*` table
and in `rpt data_split`. Power BI shows a line with **1** on the patient side and **\*** on the other side. That is correct.

## Step 5. Add the measures (copy and paste)

In **Report view**, select `rpt fact_stay`, then **Home > New measure**, paste one line, press Enter. Repeat for each line.

```
Stays = COUNTROWS('rpt fact_stay')
Outcome rate = DIVIDE(CALCULATE(COUNTROWS('rpt fact_stay'), 'rpt fact_stay'[label] = TRUE()), CALCULATE(COUNTROWS('rpt fact_stay'), NOT ISBLANK('rpt fact_stay'[label])))
Patients = COUNTROWS('rpt dim_patient')
Psych patients % = DIVIDE(CALCULATE(COUNTROWS('rpt dim_patient'), 'rpt dim_patient'[has_psych_diagnosis] = TRUE()), COUNTROWS('rpt dim_patient'))
```

Format the two rate measures as percentages: select the measure, **Measure tools > %**.

## Step 6. Build the pages

To add a visual: click an empty area of the page, pick the visual in the **Visualizations** pane, then drag fields from the **Data** pane into its wells.
Add a slicer on `dim_patient[source_dataset]` to every page so you can switch between MIMIC and eICU.

| Page | Visuals (visual: fields) | What it tells the panel |
| --- | --- | --- |
| 1. Data and provenance | Stacked bar: Y = `provenance_rows[table_name]`, X = `rows_count`, Legend = `provenance`. Table: `sources` (title, licence, rows_loaded) | What is real, linked, derived or filled |
| 2. Cohorts | Cards: `Patients`, `Stays`, `Outcome rate`, `Psych patients %`. Bar: `fact_stay[cohort]` by `Outcome rate`. Bar: `fact_assessment[severity_band]` by count | Who is in the data, per cohort |
| 3. Temporal Loom | Clustered column: X = `recording_lag_buckets[lag_bucket]`, Y = `results`, Legend = `origin`, slicer `source_dataset`. Table: `recording_lag` | Event time and recorded time really differ |
| 4. Yggdrasil | Bar: `fact_relationship[relationship_type]` by count. Bar: `fact_evidence[attributed_to]` by count | Who said what, and the contradictions |
| 5. Sovereign Vault | Cards from `integrity_status` | Nothing has been altered |
| 6. Leakage | Filter the page to `model_results[metric] = auroc` and `model = gradient_boosting`. Clustered bar: Y = `feature_condition`, X = `value`, Legend = `scored_on`, small multiples = `split`. Slicer: `cohort`. Table: `leakage_audit` | Test score vs real-use score, on the locked test set too |

Tip: **View > Themes** and pick one theme for all pages; keep at most four visuals per page.

## Should Power BI go through MCP?

No. The built-in PostgreSQL connector is the reliable path. Microsoft's Power BI Modeling MCP server (preview) can help write
relationships and DAX inside a model, but it does not replace the database connection. Jupyter notebooks show the process;
Power BI shows the results.
