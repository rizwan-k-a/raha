# RAHA: Record Attribution and Health Architecture

RAHA is a patient record that keeps **two clocks for every fact** (when it happened and when the system learned it), says **who said each statement** (clinician, patient, family or AI), and seals **every write in a hash chain**. Because models and screens read the record only "as of" a moment, a risk score that looks good in testing is the score it would get in real use.

- **Live app:** https://raha-mocha-mu.vercel.app
- **Data:** 1,941 real patients (MIMIC-IV demo and eICU demo, 187 hospitals) plus 5 authored Indian demo cases, in PostgreSQL on Supabase (Mumbai)
- **What every score and test means:** [`database/EXPLAINER.md`](database/EXPLAINER.md)
- **How the database is built:** [`database/README.md`](database/README.md)

> Research demo on de-identified public data. Not for clinical use. Sign-in is a demo: anyone can pick any role.

## Using the app

Open the site. The landing page explains the problem and has a live slider on one case. Use the role buttons in the top bar to switch between the four users. The dot at the top right shows whether the app is connected to the database ("Live · … real patients").

### Roles and pages

| Role | Page | What it does |
| --- | --- | --- |
| **Patient** | Check in (`#/patient`) | Pick one of the five demo patients. Answer the PHQ-9 (score and band update as you go) and write "in your own words". Before anything is sent, the app shows what it understood: each line is saved as something *the patient said*, never as a doctor's finding. If question 9 (thoughts of self-harm) is above 0, the Tele-MANAS helpline (14416) and 112 appear at once. |
| | What I have shared (`#/patient/record`) | PHQ-9 over time and every statement the patient sent, exactly as written, with when it arrived. Nothing can be edited; corrections are added as new entries. |
| **Doctor on shift** | Ward list (`#/doctor`) | The 5 authored cases, then real ICU and hospital stays (most from the locked test set). Filters: all, authored, locked test set, safety flag, handover waiting. Bars show when facts were written down across each stay. |
| | Stay record (`#/doctor/stay/<id>`) | Drag the time slider to read the record **as of** any moment. Side by side: what RAHA shows (only facts already recorded) and the "event-time shortcut" (facts that had happened but were not yet written down, longest delays first). Also: open flags, the model score at the 24 h prediction time, latest results and scales, and "who said what" with each statement's source. At the bottom, add a recommendation and press **Hand over at this moment**: the note is built from that moment only and sealed in the audit chain. |
| **Incoming doctor** | Handovers waiting (`#/incoming`) | Stays handed over to you. Open one, read exactly what was handed over, add an optional note and press **Accept handover**: the acceptance is sealed too. **Tamper test** edits a copy in your browser and shows the broken seal. |
| **Review panel** | Results (`#/panel`) | The leakage experiment, read live from `rpt.model_results`: choose cohort (eICU or MIMIC) and model; see validation AUROC against deployment AUROC for the as-of, event-time and no-filter records, and the locked test set with 95% intervals. |
| | Integrity (`#/panel/integrity`) | Latest audit entries, re-checked in your browser with Web Crypto. **Verify every entry** checks the whole chain inside the database. **Tamper test** edits one entry in the browser only and shows the check catching it; **Restore** reloads. |
| | How it works (`#/panel/how`) | The architecture from sources to screen: Loom (two times per fact), attributed statements, Yggdrasil links, the vault and sealed handovers. |

The two doctor names are typed in the left rail and go into the sealed handover. They are kept in this browser only.

### Demo walk-through (about 5 minutes)

1. **Patient:** pick *Fatima Shaikh*, answer the PHQ-9 with question 9 above 0, type a line such as "I can't sleep and I don't see the point", and press **Send to my care team**. The helpline appears, and the line is shown under *What I have shared*.
2. **Doctor on shift:** open the ward list, filter *Safety flag*, open Fatima's stay. Drag the slider back and forth and compare the as-of column with the event-time shortcut. Then open a real eICU stay from the locked test set to see real recording delays and the stored model score.
3. **Hand over:** on the stay, type a recommendation and press **Hand over at this moment**.
4. **Incoming doctor:** open *Handovers waiting*, read the note and press **Accept handover**. Run **Tamper test** to see the seal break.
5. **Review panel:** *Results* for the leakage gap (eICU, gradient boosting: 0.90 reported against 0.77 on what was known, at unseen hospitals), then *Integrity* and **Verify every entry**.

## Running it locally

Needs Node.js 20 or newer.

```bash
git clone https://github.com/rizwan-k-a/raha.git
cd raha
npm ci
npm run dev        # http://localhost:5173
```

The app talks to the hosted Supabase project through nine read/write database functions (`public.raha_*`, defined in [`database/app/app_api.sql`](database/app/app_api.sql)) using the public anon key, so it works without any setup. To point it at your own Supabase project, load the database (see [`database/README.md`](database/README.md) and [`database/supabase/README.md`](database/supabase/README.md)), apply `database/app/app_api.sql`, and create `.env.local`:

```bash
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_ANON_KEY=<your publishable key>
```

Other commands:

```bash
npm run build      # type-check and build to dist/
npm run preview    # serve the built app
```

Pushes to `main` deploy to Vercel; other branches get preview links.

## Repository layout

| Path | What is there |
| --- | --- |
| `src/` | React 19 + TypeScript + Vite app. `App.tsx` (roles and routing), `pages/` (one file per page), `data/api.ts` (database calls), `lib/nlp.ts` and `lexicon.json` (rule-based symptom, negation and speaker detection) |
| `database/` | Python ETL, SQL schemas, 18 tests, queries, Power BI notes, and the app's database functions |
| `notebooks/` | Jupyter notebooks for the analysis |
| `docs/` | Design notes |
| `legacy/` | The original synthetic mock-up screens, kept for reference |

## Honest limits

- The model predicts in-hospital death (eICU) or 30-day return (MIMIC), not a psychiatric outcome: no open dataset has psychiatric labels with both timestamps. It tests the method.
- Notes, patient statements and PHQ-9 answers are real text from other people, linked to patients by a stated rule; every column says whether it is sourced, linked, derived or filled.
- NLP accuracy on this text has not been measured yet (planned: 200 hand-labelled statements, Cohen's kappa).
- Sign-in is a demo; there are no per-user accounts or row-level access rules yet.
