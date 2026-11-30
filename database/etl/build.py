"""Step 3: build the three RAHA layers from staging.

  Sourced  : copied from MIMIC (patients, encounters, diagnoses, observations, medications)
  Linked   : MTSamples notes, Counsel Chat statements, NHANES PHQ-9 answers attached to MIMIC patients by rule
  Derived  : evidence extracted from text, Yggdrasil links, outcomes, psychiatric groupings
  Filled   : clinician identities, recording delays, AI summaries, corrections, GAD-7, all seeded (SEED=2026)

Usage: python database/etl/build.py
"""
import datetime as dt
import json
import re
from collections import defaultdict

import numpy as np
import pandas as pd
from psycopg2.extras import execute_values

from common import DB_DIR, SEED, connect, sha256_text

rng = np.random.default_rng(SEED)
LEXICON = json.loads((DB_DIR / "etl" / "lexicon.json").read_text())

# ---------------------------------------------------------------- psychiatric grouping (derived)
PSYCH_RULES = [   # (group, icd9 prefixes, icd10 prefixes); first match wins
    ("self_harm_or_suicidal_ideation", ["V6284", "E95"], ["R45851", "T1491", "X7", "X80", "X81", "X82", "X83"]),
    ("depression", ["2962", "2963", "311", "3004"], ["F32", "F33", "F341"]),
    ("bipolar", ["2960", "2961", "2964", "2965", "2966", "2967", "2968"], ["F31"]),
    ("anxiety", ["3000", "3002"], ["F40", "F41"]),
    ("trauma_stress", ["30981", "3093", "3089"], ["F43"]),
    ("psychosis", ["295", "297", "298"], ["F2"]),
    ("alcohol_use", ["291", "303", "3050"], ["F10"]),
    ("tobacco_use", ["3051"], ["F17"]),
    ("other_substance_use", ["292", "304", "3052", "3053", "3054", "3055", "3056", "3057", "3058", "3059"], ["F11", "F12", "F13", "F14", "F15", "F16", "F18", "F19"]),
    ("neurocognitive", ["290", "293", "294"], ["F0"]),
]


def psych_group(system, code):
    for group, p9, p10 in PSYCH_RULES:
        if any(code.startswith(p) for p in (p9 if system == "icd9" else p10)):
            return group
    if system == "icd9" and code[:3].isdigit() and 290 <= int(code[:3]) <= 319:
        return "other_psychiatric"
    if system == "icd10" and code.startswith("F"):
        return "other_psychiatric"
    return None


DRUG_CLASSES = [
    ("antidepressant_ssri", r"sertraline|fluoxetine|citalopram|escitalopram|paroxetine|fluvoxamine"),
    ("antidepressant_other", r"venlafaxine|duloxetine|bupropion|mirtazapine|trazodone|amitriptyline|nortriptyline"),
    ("antipsychotic", r"quetiapine|olanzapine|risperidone|haloperidol|aripiprazole|ziprasidone|clozapine|chlorpromazine"),
    ("benzodiazepine", r"lorazepam|diazepam|clonazepam|alprazolam|chlordiazepoxide|midazolam"),
    ("mood_stabiliser", r"lithium|valpro|divalproex|lamotrigine|carbamazepine"),
    ("alcohol_or_opioid_use_treatment", r"naltrexone|acamprosate|disulfiram|buprenorphine|methadone|thiamine"),
]


def drug_class(name):
    n = (name or "").lower()
    for cls, pat in DRUG_CLASSES:
        if re.search(pat, n):
            return cls
    return None


# ---------------------------------------------------------------- helpers
def q(cur, sql, args=None):
    cur.execute(sql, args)
    cols = [d[0] for d in cur.description]
    df = pd.DataFrame(cur.fetchall(), columns=cols)
    return df.astype(object).where(df.notna(), None)


def ins(cur, table, cols, rows, page=2000):
    rows = list(rows)
    if rows:
        execute_values(cur, f"INSERT INTO {table} ({', '.join(cols)}) VALUES %s", rows, page_size=page)
    return len(rows)


def bulk_audit(cur, table, id_col, n):
    """One audit event per bulk-loaded table, carrying the row count and a digest of ids and recorded times."""
    cur.execute(f"""SELECT svault.sha256_hex(string_agg({id_col} || '@' || recorded_at::text, ',' ORDER BY {id_col}))
                    FROM {table}""")
    digest = cur.fetchone()[0]
    cur.execute("SELECT svault.record_event('system:loader','BULK_LOAD',%s,%s,%s)",
                (table, "*", json.dumps({"rows": n, "digest": digest})))


def minutes(x):
    return dt.timedelta(minutes=float(x))


def lognormal_minutes(median, sigma, size=None):
    return rng.lognormal(np.log(median), sigma, size)


# ---------------------------------------------------------------- 1. sourced MIMIC layers
def build_sourced(cur):
    cur.execute("""
    INSERT INTO loom.patients (patient_id, mimic_subject_id, hospital_id, sex, birth_year, race, ethnicity, marital_status, deceased_date)
    SELECT 'P' || subject_id, subject_id, 'mimic_bidmc', gender, EXTRACT(YEAR FROM birth_date)::int, race, ethnicity, marital_status, deceased_date
      FROM staging.mimic_patient;

    CREATE TEMP TABLE enc_map AS
    SELECT encounter_fhir_id,
           CASE origin WHEN 'hosp' THEN 'H' WHEN 'ed' THEN 'ED' ELSE 'ICU' END || source_identifier AS encounter_id
      FROM staging.mimic_encounter;
    CREATE TEMP TABLE pat_map AS
    SELECT patient_fhir_id, 'P' || subject_id AS patient_id FROM staging.mimic_patient;

    INSERT INTO loom.encounters (encounter_id, patient_id, origin, class_code, service, start_time, end_time,
                                 discharge_disposition, part_of, recorded_at)
    SELECT m.encounter_id, p.patient_id, e.origin, e.class_code, e.service, e.start_time, e.end_time,
           e.discharge_disposition, NULL, e.start_time
      FROM staging.mimic_encounter e JOIN enc_map m USING (encounter_fhir_id) JOIN pat_map p USING (patient_fhir_id);
    UPDATE loom.encounters le SET part_of = m2.encounter_id
      FROM staging.mimic_encounter e JOIN enc_map m1 USING (encounter_fhir_id)
      JOIN enc_map m2 ON m2.encounter_fhir_id = e.part_of_fhir_id
     WHERE le.encounter_id = m1.encounter_id;

    UPDATE loom.patients pt SET first_seen_at = s.first_seen
      FROM (SELECT patient_id, min(start_time) first_seen FROM loom.encounters GROUP BY 1) s
     WHERE s.patient_id = pt.patient_id;
    """)
    conds = q(cur, """SELECT c.condition_fhir_id, p.patient_id, m.encounter_id, c.code_system, c.code, c.display,
                             e.start_time, e.end_time
                        FROM staging.mimic_condition c JOIN pat_map p USING (patient_fhir_id)
                        JOIN enc_map m ON m.encounter_fhir_id = c.encounter_fhir_id
                        JOIN loom.encounters e ON e.encounter_id = m.encounter_id""")
    n_dx = ins(cur, "loom.diagnoses",
               ["diagnosis_id", "patient_id", "encounter_id", "code_system", "code", "display", "psych_group", "event_time", "recorded_at"],
               ((r.condition_fhir_id, r.patient_id, r.encounter_id, r.code_system, r.code, r.display,
                 psych_group(r.code_system, r.code), r.start_time, r.end_time or r.start_time) for r in conds.itertuples()))
    cur.execute("""
    INSERT INTO loom.observations (obs_id, patient_id, encounter_id, origin, code, display, value_num, value_text, unit,
                                   ref_low, ref_high, is_abnormal, event_time, recorded_at)
    SELECT o.obs_fhir_id, p.patient_id, m.encounter_id, o.origin, o.code, o.display, o.value_num, o.value_text, o.unit,
           o.ref_low, o.ref_high,
           CASE WHEN o.value_num IS NULL OR o.ref_low IS NULL OR o.ref_high IS NULL THEN NULL
                ELSE o.value_num < o.ref_low OR o.value_num > o.ref_high END,
           o.effective_time, COALESCE(o.issued_time, o.effective_time)
      FROM staging.mimic_observation o JOIN pat_map p USING (patient_fhir_id)
      LEFT JOIN enc_map m ON m.encounter_fhir_id = o.encounter_fhir_id
     WHERE o.effective_time IS NOT NULL;
    """)
    n_obs = cur.rowcount
    meds = q(cur, """SELECT r.medreq_fhir_id, p.patient_id, m.encounter_id, r.medication_name, r.route,
                            COALESCE(r.period_start, r.authored_on) AS event_time, r.authored_on
                       FROM staging.mimic_medication_request r JOIN pat_map p USING (patient_fhir_id)
                       LEFT JOIN enc_map m ON m.encounter_fhir_id = r.encounter_fhir_id
                      WHERE r.authored_on IS NOT NULL""")
    n_med = ins(cur, "loom.medications",
                ["med_id", "patient_id", "encounter_id", "medication_name", "route", "drug_class", "event_time", "recorded_at"],
                ((r.medreq_fhir_id, r.patient_id, r.encounter_id, r.medication_name, r.route, drug_class(r.medication_name),
                  r.event_time, r.authored_on) for r in meds.itertuples()))
    for t, idc in [("loom.patients", "patient_id"), ("loom.encounters", "encounter_id")]:
        cur.execute(f"SELECT count(*) FROM {t}")
        n = cur.fetchone()[0]
        if t == "loom.patients":
            cur.execute("SELECT svault.record_event('system:loader','BULK_LOAD','loom.patients','*',%s)", (json.dumps({"rows": n}),))
        else:
            bulk_audit(cur, t, idc, n)
    bulk_audit(cur, "loom.diagnoses", "diagnosis_id", n_dx)
    bulk_audit(cur, "loom.observations", "obs_id", n_obs)
    bulk_audit(cur, "loom.medications", "med_id", n_med)
    print(f"  sourced: {n_dx:,} diagnoses, {n_obs:,} observations, {n_med:,} medication orders")


# ---------------------------------------------------------------- 1b. sourced eICU layers
EICU_PSYCH_WORDS = [   # used only when an eICU diagnosis has no ICD code; first match wins
    ("self_harm_or_suicidal_ideation", r"suicid|self.?harm|intentional"),
    ("other_substance_use", r"overdose|drug withdrawal|opioid|cocaine|substance"),
    ("alcohol_use", r"alcohol|ethanol|etoh|delirium tremens"),
    ("depression", r"depress"),
    ("bipolar", r"bipolar"),
    ("anxiety", r"anxiety|panic"),
    ("psychosis", r"psychos|schizo"),
    ("neurocognitive", r"dementia|delirium"),
]


def eicu_psych_group(icd9, icd10, text):
    for system, code in (("icd9", icd9), ("icd10", icd10)):
        if code:
            g = psych_group(system, code)
            if g:
                return g
    if not (icd9 or icd10):
        for g, pat in EICU_PSYCH_WORDS:
            if re.search(pat, text or "", re.I):
                return g
    return None


def build_sourced_eicu(cur):
    """eICU publishes times as minutes from ICU admission. Intervals, time of day and order of events are sourced;
    only the calendar date of each hospital admission is filled (seeded), so eICU stays can sit on a timeline."""
    pt = q(cur, "SELECT * FROM staging.eicu_patient ORDER BY uniquepid, hospitaldischargeyear, patienthealthsystemstayid, unitvisitnumber")
    hs = pt.groupby("patienthealthsystemstayid", sort=False).first().reset_index()
    anchors = {}
    for upid, grp in hs.groupby("uniquepid", sort=False):
        for k, r in enumerate(grp.itertuples()):
            day = dt.datetime(int(r.hospitaldischargeyear or 2014), 1, 1, tzinfo=dt.timezone.utc) + dt.timedelta(days=75 * k + int(rng.integers(0, 30)))
            hh, mm, *_ = (r.hospitaladmittime24 or "12:00:00").split(":")
            anchors[r.patienthealthsystemstayid] = day.replace(hour=int(hh), minute=int(mm))
    pt["hosp_admit"] = pt.patienthealthsystemstayid.map(anchors)
    pt["unit_admit"] = pt.hosp_admit - pd.to_timedelta(pt.hospitaladmitoffset.astype(float), unit="m")
    pt["hosp_disch"] = pt.unit_admit + pd.to_timedelta(pt.hospitaldischargeoffset.astype(float), unit="m")
    pt["unit_disch"] = pt.unit_admit + pd.to_timedelta(pt.unitdischargeoffset.astype(float), unit="m")
    pt["age_n"] = pd.to_numeric(pt.age.replace({"> 89": "90"}), errors="coerce")
    pt["patient_id"] = "E" + pt.uniquepid

    first = pt.sort_values("hosp_admit").groupby("patient_id").first().reset_index()
    sex = {"Male": "male", "Female": "female"}
    expired = pt[pt.hospitaldischargestatus == "Expired"].groupby("patient_id").hosp_disch.max()
    ins(cur, "loom.patients", ["patient_id", "eicu_uniquepid", "hospital_id", "sex", "birth_year", "race", "deceased_date",
                               "first_seen_at", "source_dataset"],
        ((r.patient_id, r.uniquepid, f"eicu_{r.hospitalid}", sex.get(r.gender, "unknown"),
          None if pd.isna(r.age_n) else int(r.hosp_admit.year - r.age_n), r.ethnicity,
          expired[r.patient_id].date() if r.patient_id in expired.index else None, r.hosp_admit, "eicu_crd_demo")
         for r in first.itertuples()))
    hrow = pt.sort_values("unitvisitnumber").groupby("patienthealthsystemstayid").first().reset_index()
    ins(cur, "loom.encounters", ["encounter_id", "patient_id", "origin", "class_code", "service", "start_time", "end_time",
                                 "discharge_disposition", "part_of", "recorded_at", "source_dataset"],
        [(f"EH{r.patienthealthsystemstayid}", r.patient_id, "hosp", "IMP", r.apacheadmissiondx, r.hosp_admit,
          None if pd.isna(r.hosp_disch) else r.hosp_disch, r.hospitaldischargestatus, None, r.hosp_admit, "eicu_crd_demo")
         for r in hrow.itertuples()] +
        [(f"EU{r.patientunitstayid}", r.patient_id, "icu", "ICU", r.unittype, r.unit_admit,
          None if pd.isna(r.unit_disch) else r.unit_disch, r.unitdischargestatus, f"EH{r.patienthealthsystemstayid}",
          r.unit_admit, "eicu_crd_demo") for r in pt.itertuples()])

    cur.execute("CREATE TEMP TABLE eicu_unit (patientunitstayid INT PRIMARY KEY, patient_id TEXT, unit_admit TIMESTAMPTZ)")
    ins(cur, "eicu_unit", ["patientunitstayid", "patient_id", "unit_admit"],
        ((int(r.patientunitstayid), r.patient_id, r.unit_admit) for r in pt.itertuples()))

    dx = q(cur, """SELECT d.diagnosisid, u.patient_id, d.patientunitstayid, d.icd9code, d.diagnosisstring,
                          u.unit_admit, u.unit_admit + make_interval(mins => d.diagnosisoffset) AS entered
                     FROM staging.eicu_diagnosis d JOIN eicu_unit u USING (patientunitstayid)""")
    rows = []
    for r in dx.itertuples():
        codes = [c.strip().replace(".", "") for c in (r.icd9code or "").split(",") if c.strip()]
        icd9 = next((c for c in codes if c[:1].isdigit() or c[:1] in "VE"), None)
        icd10 = next((c for c in codes if c[:1].isalpha() and c[:1] not in "VE"), None)
        system, code = ("icd9", icd9) if icd9 else ("icd10", icd10) if icd10 else ("eicu_diagnosis_path", r.diagnosisstring.split("|")[-1][:60])
        # same rule as MIMIC: the condition is present from ICU admission; it is known when it was entered
        rows.append((f"ED{r.diagnosisid}", r.patient_id, f"EU{r.patientunitstayid}", system, code, r.diagnosisstring,
                     eicu_psych_group(icd9, icd10, r.diagnosisstring), min(r.unit_admit, r.entered), r.entered, "eicu_crd_demo"))
    n_dx = ins(cur, "loom.diagnoses", ["diagnosis_id", "patient_id", "encounter_id", "code_system", "code", "display", "psych_group",
                                       "event_time", "recorded_at", "source_dataset"], rows)
    cur.execute("""
    INSERT INTO loom.observations (obs_id, patient_id, encounter_id, origin, code, display, value_num, value_text, unit,
                                   event_time, recorded_at, source_dataset)
    SELECT 'EL' || l.labid, u.patient_id, 'EU' || l.patientunitstayid, 'lab', 'eicu:' || l.labname, l.labname, l.labresult,
           l.labresulttext, l.labmeasurenamesystem,
           u.unit_admit + make_interval(mins => l.labresultoffset),
           u.unit_admit + make_interval(mins => GREATEST(l.labresultoffset, COALESCE(l.labresultrevisedoffset, l.labresultoffset))),
           'eicu_crd_demo'
      FROM staging.eicu_lab l JOIN eicu_unit u USING (patientunitstayid);
    INSERT INTO loom.observations (obs_id, patient_id, encounter_id, origin, code, display, value_num, value_text,
                                   event_time, recorded_at, source_dataset)
    SELECT 'EV' || v.nursingchartid, u.patient_id, 'EU' || v.patientunitstayid, 'chart', 'eicu:' || v.nursingchartcelltypevalname,
           v.nursingchartcelltypevalname,
           CASE WHEN v.nursingchartvalue ~ '^-?[0-9]+([.][0-9]+)?$' THEN v.nursingchartvalue::double precision END,
           v.nursingchartvalue,
           u.unit_admit + make_interval(mins => v.nursingchartoffset),
           u.unit_admit + make_interval(mins => GREATEST(v.nursingchartoffset, COALESCE(v.nursingchartentryoffset, v.nursingchartoffset))),
           'eicu_crd_demo'
      FROM staging.eicu_vital v JOIN eicu_unit u USING (patientunitstayid);
    """)
    cur.execute("SELECT count(*) FROM loom.observations WHERE source_dataset = 'eicu_crd_demo'")
    n_obs = cur.fetchone()[0]
    meds = q(cur, """SELECT m.medicationid, u.patient_id, m.patientunitstayid, m.drugname, m.routeadmin,
                            u.unit_admit + make_interval(mins => COALESCE(m.drugstartoffset, m.drugorderoffset)) AS start_t,
                            u.unit_admit + make_interval(mins => m.drugorderoffset) AS order_t
                       FROM staging.eicu_medication m JOIN eicu_unit u USING (patientunitstayid)
                      WHERE COALESCE(m.drugordercancelled, 'No') <> 'Yes' AND m.drugorderoffset IS NOT NULL""")
    n_med = ins(cur, "loom.medications", ["med_id", "patient_id", "encounter_id", "medication_name", "route", "drug_class",
                                          "event_time", "recorded_at", "source_dataset"],
                ((f"EM{r.medicationid}", r.patient_id, f"EU{r.patientunitstayid}", r.drugname, r.routeadmin, drug_class(r.drugname),
                  r.start_t, r.order_t, "eicu_crd_demo") for r in meds.itertuples()))
    cur.execute("SELECT svault.record_event('system:loader','BULK_LOAD','loom.*','eicu_crd_demo',%s)",
                (json.dumps({"patients": len(first), "hospital_stays": len(hrow), "icu_stays": len(pt), "diagnoses": n_dx,
                             "observations": n_obs, "medications": n_med}),))
    print(f"  sourced eICU: {len(first):,} patients, {len(hrow):,} hospital stays, {len(pt):,} ICU stays, "
          f"{n_dx:,} diagnoses, {n_obs:,} observations, {n_med:,} medication orders")


# ---------------------------------------------------------------- 2. outcomes (derived from sourced)
def build_outcomes(cur):
    cur.execute("""
    INSERT INTO loom.outcomes (encounter_id, patient_id, admit_time, index_time, discharge_time, cohort, outcome_definition,
                               label, outcome_type, outcome_time)
    SELECT h.encounter_id, h.patient_id, h.start_time, LEAST(h.start_time + interval '24 hours', h.end_time), h.end_time,
           'mimic', 'new hospital or ED encounter, or death, within 30 days of discharge',
           nxt.t IS NOT NULL, nxt.kind, nxt.t
      FROM loom.encounters h
      LEFT JOIN LATERAL (
            SELECT t, kind FROM (
                SELECT e.start_time AS t, CASE WHEN e.origin = 'hosp' THEN 'readmission' ELSE 'ed_return' END AS kind
                  FROM loom.encounters e
                 WHERE e.patient_id = h.patient_id AND e.origin IN ('hosp','ed')
                   AND e.start_time > h.end_time AND e.start_time <= h.end_time + interval '30 days'
                   AND COALESCE(e.part_of, '') <> h.encounter_id
                UNION ALL
                SELECT p.deceased_date::timestamptz, 'death' FROM loom.patients p
                 WHERE p.patient_id = h.patient_id AND p.deceased_date >= h.end_time::date
                   AND p.deceased_date <= (h.end_time + interval '30 days')::date
            ) c ORDER BY t LIMIT 1) nxt ON true
     WHERE h.origin = 'hosp' AND h.end_time IS NOT NULL AND h.source_dataset = 'mimic_iv_demo_fhir';

    -- eICU: in-hospital death, predicted 24 h after the first ICU admission of the hospital stay.
    -- Only stays still in hospital at that moment are eligible (otherwise there is nothing left to predict).
    INSERT INTO loom.outcomes (encounter_id, patient_id, admit_time, index_time, discharge_time, cohort, outcome_definition,
                               label, outcome_type, outcome_time)
    SELECT h.encounter_id, h.patient_id, h.start_time, u.first_icu + interval '24 hours', h.end_time,
           'eicu', 'death before hospital discharge, after the prediction time',
           h.discharge_disposition = 'Expired', CASE WHEN h.discharge_disposition = 'Expired' THEN 'in_hospital_death' END,
           CASE WHEN h.discharge_disposition = 'Expired' THEN h.end_time END
      FROM loom.encounters h
      JOIN (SELECT part_of, min(start_time) first_icu FROM loom.encounters WHERE origin = 'icu' GROUP BY 1) u
        ON u.part_of = h.encounter_id
     WHERE h.origin = 'hosp' AND h.source_dataset = 'eicu_crd_demo' AND h.end_time > u.first_icu + interval '24 hours'
       AND h.discharge_disposition IN ('Alive', 'Expired');
    """)
    cur.execute("SELECT cohort, count(*), sum(label::int) FROM loom.outcomes GROUP BY 1 ORDER BY 1")
    for cohort, n, pos in cur.fetchall():
        print(f"  outcomes [{cohort}]: {n} hospital stays, {pos} with the outcome ({pos / n:.1%})")


# ---------------------------------------------------------------- 3. people (filled)
CLINICIANS = [
    ("C01", "Clinician 01", "Consultant psychiatrist", "clinician"),
    ("C02", "Clinician 02", "Psychiatry resident", "clinician"),
    ("C03", "Clinician 03", "Emergency physician", "clinician"),
    ("C04", "Clinician 04", "Hospitalist", "clinician"),
    ("C05", "Clinician 05", "Psychiatric nurse", "clinician"),
    ("C06", "Clinician 06", "Clinical psychologist", "clinician"),
    ("C07", "Clinician 07", "Social worker", "clinician"),
    ("C08", "Clinician 08", "Hospitalist", "clinician"),
    ("AI01", "RAHA summariser (rule-based, demo)", "Automated summary system", "ai_system"),
    ("PT", "Patient (self-report)", "Patient", "patient"),
    ("SYS", "RAHA loader", "System process", "system"),
]


# ---------------------------------------------------------------- 4. text: linked notes and statements
SENT_SPLIT = re.compile(r"(?<=[.!?])\s+(?=[A-Z])")
EXTRA_TERMS = {
    "depression": "low_mood", "depressed": "low_mood", "suicidal ideation": "suicidal_ideation",
    "suicidal thoughts": "suicidal_ideation", "suicidal": "suicidal_ideation", "kill himself": "suicidal_ideation",
    "kill herself": "suicidal_ideation", "homicidal": "homicidal_ideation", "hallucinations": "hallucinations",
    "alcohol": "alcohol_use", "drinking": "alcohol_use", "marijuana": "cannabis_use", "cocaine": "cocaine_use",
    "anxious": "anxiety", "panic attacks": "panic", "insomnia": "insomnia", "poor sleep": "insomnia",
    "trouble sleeping": "insomnia", "hopeless": "hopelessness", "worthless": "worthlessness",
    "self-harm": "self_harm", "cutting": "self_harm", "overdose": "overdose", "psychosis": "psychosis",
    "paranoid": "paranoid_ideation", "mania": "elevated_mood", "manic": "elevated_mood", "crying": "low_mood",
    "withdrawal": "substance_withdrawal", "agitation": "agitation", "agitated": "agitation", "confusion": "confusion",
}
TERMS = {**{k.lower(): v for k, v in LEXICON.items()}, **EXTRA_TERMS}
TERM_RE = re.compile(r"\b(" + "|".join(sorted(map(re.escape, TERMS), key=len, reverse=True)) + r")\b", re.I)
NEG_RE = re.compile(r"\b(no|not|denies|denied|deny|negative for|without|free of|never)\b[^.;:]{0,40}$", re.I)
POSS_RE = re.compile(r"\b(possible|possibly|probable|likely|rule out|r/o|questionable|suspected)\b[^.;:]{0,40}$", re.I)
HIST_RE = re.compile(r"\b(history of|h/o|past|previous|prior|in the past)\b[^.;:]{0,40}$", re.I)
FAMILY_RE = re.compile(r"\b(mother|father|wife|husband|daughter|son|sister|brother|family|friend|partner|girlfriend|boyfriend|collateral)\b[^.]{0,30}\b(reports?|reported|states?|stated|says|said|notes?|noted|describes?|is concerned)\b", re.I)
PATIENT_RE = re.compile(r"\b(patient|pt|he|she|they)\b[^.]{0,20}\b(reports?|reported|states?|stated|says|said|complains?|complained|endorses?|endorsed|denies|denied|describes?|feels|admits?)\b", re.I)


def extract(text, doc_type):
    """Rule-based extraction: lexicon match + NegEx-style assertion + attribution cues. Returns evidence dicts."""
    out = []
    pos = 0
    for si, sent in enumerate(SENT_SPLIT.split(text)):
        start = text.find(sent, pos)
        pos = start + len(sent)
        if doc_type == "ai_summary":
            who = "ai_generated"
        elif doc_type == "patient_statement":
            who = "patient_reported"
        elif FAMILY_RE.search(sent):
            who = "family_reported"
        elif PATIENT_RE.search(sent):
            who = "patient_reported"
        else:
            who = "clinician_observed"
        seen = set()
        for m in TERM_RE.finditer(sent):
            concept = TERMS[m.group(1).lower()]
            if concept in seen:
                continue
            seen.add(concept)
            before = sent[:m.start()]
            status = ("negated" if NEG_RE.search(before) else "possible" if POSS_RE.search(before)
                      else "historical" if HIST_RE.search(before) else "present")
            conf = 0.9 if who in ("clinician_observed", "ai_generated") else 0.75
            out.append(dict(sentence_index=si, span_start=start + m.start(), span_end=start + m.end(),
                            text=sent.strip()[:500], concept=concept, status=status, who=who, conf=conf))
    return out


def sex_of_text(t):
    t = " " + t.lower() + " "
    male = sum(t.count(w) for w in (" he ", " his ", " him ", " male ", " man "))
    female = sum(t.count(w) for w in (" she ", " her ", " female ", " woman "))
    return "male" if male > female else "female" if female > male else "unknown"


GROUP_KEYWORDS = {
    "depression": r"depress", "self_harm_or_suicidal_ideation": r"suicid|overdose|self.harm",
    "bipolar": r"bipolar|mania|manic", "anxiety": r"anxi|panic", "trauma_stress": r"ptsd|trauma",
    "psychosis": r"psychos|schizo|hallucinat", "alcohol_use": r"alcohol|etoh|drink",
    "other_substance_use": r"cocaine|heroin|opiate|substance|marijuana", "neurocognitive": r"dementia|delirium|confus",
}
COUNSEL_TOPICS = {
    "depression": ["depression"], "self_harm_or_suicidal_ideation": ["self-harm", "depression"],
    "anxiety": ["anxiety", "stress"], "trauma_stress": ["trauma", "grief-and-loss"],
    "alcohol_use": ["substance-abuse", "addiction"], "other_substance_use": ["substance-abuse", "addiction"],
    "bipolar": ["depression", "diagnosis"], "psychosis": ["diagnosis"], "tobacco_use": ["behavioral-change"],
    "neurocognitive": ["family-conflict"], "other_psychiatric": ["depression", "anxiety"],
}


def phq_band(total):
    return ("minimal" if total < 5 else "mild" if total < 10 else "moderate" if total < 15
            else "moderately severe" if total < 20 else "severe")


def gad_band(total):
    return "minimal" if total < 5 else "mild" if total < 10 else "moderate" if total < 15 else "severe"


def build_text_and_scores(cur):
    ins(cur, "loom.clinicians", ["user_id", "display_name", "job_title", "actor_type"], CLINICIANS)
    hosp = q(cur, """SELECT e.encounter_id, e.patient_id, e.start_time, e.end_time, e.class_code, p.sex,
                            (EXTRACT(YEAR FROM e.start_time) - p.birth_year)::int AS age
                       FROM loom.encounters e JOIN loom.patients p USING (patient_id)
                      WHERE e.origin = 'hosp' ORDER BY e.patient_id, e.start_time""")
    groups = q(cur, """SELECT patient_id, encounter_id, psych_group FROM loom.diagnoses WHERE psych_group IS NOT NULL""")
    enc_groups = groups.groupby("encounter_id")["psych_group"].apply(set).to_dict()
    pat_groups = groups.groupby("patient_id")["psych_group"].apply(set).to_dict()

    notes = q(cur, "SELECT sample_idx, medical_specialty, sample_name, description, transcription FROM staging.mtsamples WHERE transcription IS NOT NULL")
    notes["sex"] = notes.transcription.map(sex_of_text)
    general_specs = ["SOAP / Chart / Progress Notes", "Discharge Summary", "Emergency Room Reports", "Consult - History and Phy."]
    spec = notes.medical_specialty.str.strip()
    psych_text = notes.transcription.str.contains(r"depress|suicid|psychiatr|alcohol abuse|etoh abuse|anxiety disorder|bipolar|schizo|overdose", case=False, regex=True)
    # Psychiatry reports, plus general reports whose text is about a psychiatric or substance problem
    psych_notes = notes[(spec == "Psychiatry / Psychology") | (spec.isin(general_specs) & psych_text)]
    general_notes = notes[spec.isin(general_specs[:3]) & ~psych_text]
    used_notes = set()
    counsel = q(cur, "SELECT question_id, question_title, question_text, topic FROM staging.counsel_chat_question WHERE question_text IS NOT NULL")
    used_q = set()

    donors = q(cur, """SELECT d.*, CASE m.riagendr WHEN 1 THEN 'male' ELSE 'female' END AS sex, m.ridageyr AS age
                         FROM staging.nhanes_dpq d JOIN staging.nhanes_demo m USING (seqn)
                        WHERE m.ridageyr >= 18""")
    items = [f"dpq0{i}0" for i in range(1, 10)]
    donors = donors.dropna(subset=items)
    donors = donors[(donors[items] <= 3).all(axis=1)].copy()
    donors["total"] = donors[items].sum(axis=1).astype(int)
    donors["band"] = pd.cut(donors.age, [17, 39, 59, 79, 200], labels=["18-39", "40-59", "60-79", "80+"]).astype(str)
    used_donors = set()

    docs, phq, gad = [], [], []
    doc_n = 0

    def pick_note(pool, sex, pattern=None):
        cand = pool[~pool.sample_idx.isin(used_notes)]
        if pattern:
            hit = cand[cand.transcription.str.contains(pattern, case=False, regex=True)]
            cand = hit if len(hit) else cand
        same = cand[cand.sex == sex]
        cand = same if len(same) else cand
        if not len(cand):  # pool exhausted: allow reuse
            cand = pool
        row = cand.iloc[int(rng.integers(len(cand)))]
        used_notes.add(row.sample_idx)
        return row

    def pick_donor(sex, age, depressed):
        band = "18-39" if age < 40 else "40-59" if age < 60 else "60-79" if age < 80 else "80+"
        cand = donors[(donors.sex == sex) & (donors.band == band) & (~donors.seqn.isin(used_donors))]
        if not len(cand):   # sex not recorded, or band used up: any unused adult respondent
            cand = donors[~donors.seqn.isin(used_donors)]
        strat = cand[cand.total >= 10] if depressed else cand[cand.total < 10]
        rule = ("same sex and age band, PHQ-9 >= 10 because the patient has a depression or self-harm diagnosis"
                if depressed else "same sex and age band, PHQ-9 < 10 (no depression diagnosis)")
        if not len(strat):
            strat, rule = cand, "same sex and age band (no donor left in the score stratum)"
        row = strat.iloc[int(rng.integers(len(strat)))]
        used_donors.add(row.seqn)
        return row, rule

    for e in hosp.itertuples():
        stay_h = max(((e.end_time - e.start_time).total_seconds() / 3600) if e.end_time else 24, 2)
        eg = enc_groups.get(e.encounter_id, set())
        pg = pat_groups.get(e.patient_id, set())
        is_psych = bool(eg - {"tobacco_use"}) or bool(pg - {"tobacco_use"})

        # clinician note (linked MTSamples text; times filled)
        if is_psych:
            target = next((g for g in ["self_harm_or_suicidal_ideation", "depression", "bipolar", "psychosis", "alcohol_use",
                                       "other_substance_use", "anxiety", "trauma_stress", "neurocognitive"] if g in (eg or pg)), None)
            note = pick_note(psych_notes, e.sex, GROUP_KEYWORDS.get(target))
            dtype, author = "psychiatric_note", ["C01", "C02", "C06"][int(rng.integers(3))]
            rule = f"MTSamples {note.medical_specialty.strip()} report with psychiatric content; patient has psychiatric diagnosis group '{target or sorted(pg)[0]}'; keyword and pronoun matched"
        else:
            note = pick_note(general_notes, e.sex)
            dtype, author = "clinical_note", ["C03", "C04", "C08"][int(rng.integers(3))]
            rule = "General report (SOAP, discharge or ER); patient has no psychiatric diagnosis; pronoun matched"
        ev_t = e.start_time + dt.timedelta(hours=float(rng.uniform(0.5, min(stay_h, 12))))
        late = rng.random() < 0.15   # 15% of notes are signed days later (filled rule)
        lag = minutes(lognormal_minutes(2 * 24 * 60, 0.6) if late else lognormal_minutes(180, 0.8))
        doc_n += 1
        note_id = f"D{doc_n:05d}"
        text = note.transcription.strip()
        docs.append(dict(document_id=note_id, patient_id=e.patient_id, encounter_id=e.encounter_id, document_type=dtype,
                         title=f"{note.sample_name.strip()} ({note.medical_specialty.strip()})", author_id=author,
                         author_actor_type="clinician", event_time=ev_t, recorded_at=ev_t + lag, content_text=text,
                         source_dataset="mtsamples", source_ref=str(note.sample_idx), link_rule=rule))

        # patient statement (linked Counsel Chat text) for some psychiatric stays
        if is_psych and rng.random() < 0.6:
            topics = sorted({t for g in (eg or pg) for t in COUNSEL_TOPICS.get(g, [])}) or ["depression"]
            cand = counsel[counsel.topic.isin(topics) & ~counsel.question_id.isin(used_q)]
            if len(cand):
                qrow = cand.iloc[int(rng.integers(len(cand)))]
                used_q.add(qrow.question_id)
                st = e.start_time + dt.timedelta(hours=float(rng.uniform(0, min(stay_h, 6))))
                doc_n += 1
                docs.append(dict(document_id=f"D{doc_n:05d}", patient_id=e.patient_id, encounter_id=e.encounter_id,
                                 document_type="patient_statement", title=f"Patient statement: {str(qrow.question_title)[:80]}",
                                 author_id="PT", author_actor_type="patient", event_time=st,
                                 recorded_at=st + minutes(rng.uniform(2, 30)), content_text=str(qrow.question_text).strip(),
                                 source_dataset="counsel_chat", source_ref=str(qrow.question_id),
                                 link_rule=f"Counsel Chat question with topic '{qrow.topic}', matched to diagnosis groups {sorted(eg or pg)}"))

        # PHQ-9 (linked NHANES answers) for psychiatric stays and 30% of others as screening
        if is_psych or rng.random() < 0.3:
            depressed = bool({"depression", "self_harm_or_suicidal_ideation", "bipolar"} & (eg | pg))
            d, rule = pick_donor(e.sex, int(e.age) if e.age is not None else 50, depressed)
            sc = [int(d[i]) for i in items]
            at = e.start_time + dt.timedelta(hours=float(rng.uniform(0.25, min(stay_h, 8))))
            rec = at + minutes(lognormal_minutes(45, 1.0))
            phq.append((f"A{len(phq) + len(gad) + 1:05d}", e.patient_id, e.encounter_id, "PHQ-9", sc, sum(sc), phq_band(sum(sc)),
                        sc[8] > 0, at, rec, int(d.seqn), "nhanes_2017_2018", "NHANES 2017-2018 respondent: " + rule))
            # GAD-7 (filled) when anxiety is diagnosed or PHQ-9 is 10+: items drawn around the PHQ-9 item mean
            if "anxiety" in (eg | pg) or sum(sc) >= 10:
                mean = min(3, sum(sc) / 9 + (0.6 if "anxiety" in (eg | pg) else 0))
                g = [int(np.clip(round(rng.normal(mean, 0.8)), 0, 3)) for _ in range(7)]
                gad.append((f"A{len(phq) + len(gad) + 1:05d}", e.patient_id, e.encounter_id, "GAD-7", g, sum(g), gad_band(sum(g)),
                            None, at, rec, None, "raha_build", "Filled: items drawn from N(PHQ-9 item mean (+0.6 if anxiety diagnosis), 0.8), seed 2026"))

    ins(cur, "loom.source_documents", list(docs[0].keys()) + ["content_sha256"],
        (tuple(d.values()) + (sha256_text(d["content_text"]),) for d in docs))
    ins(cur, "loom.assessments", ["assessment_id", "patient_id", "encounter_id", "instrument", "item_scores", "total_score",
                                  "severity_band", "item9_positive", "administered_at", "recorded_at", "donor_seqn",
                                  "source_dataset", "link_rule"], phq + gad)
    print(f"  linked: {sum(d['source_dataset'] == 'mtsamples' for d in docs)} notes, "
          f"{sum(d['source_dataset'] == 'counsel_chat' for d in docs)} patient statements, {len(phq)} PHQ-9; filled: {len(gad)} GAD-7")
    return docs


# ---------------------------------------------------------------- 5. evidence, AI summaries, corrections, links
def build_evidence_and_links(cur, docs):
    ev_rows, ev_by_doc = [], defaultdict(list)
    n = 0

    def add_evidence(doc, items):
        nonlocal n
        for it in items:
            n += 1
            eid = f"EV{n:06d}"
            row = (eid, doc["patient_id"], doc["document_id"], it["sentence_index"], it["span_start"], it["span_end"],
                   it["text"], it["concept"], it["status"], it["who"], doc["event_time"], doc["recorded_at"],
                   "rule_lexicon_negex_v1", it["conf"])
            ev_rows.append(row)
            ev_by_doc[doc["document_id"]].append(dict(zip(["evidence_id", "patient_id", "document_id", "sentence_index", "span_start",
                                                           "span_end", "text", "concept", "status", "who", "event_time",
                                                           "recorded_at", "method", "conf"], row)))

    for d in docs:
        add_evidence(d, extract(d["content_text"], d["document_type"]))

    # AI summaries (filled): one per stay with a clinician note, written from the extracted evidence
    new_docs, links = [], []
    by_enc = defaultdict(list)
    for d in docs:
        by_enc[d["encounter_id"]].append(d)
    doc_n = len(docs)
    for enc, ds in by_enc.items():
        notes = [d for d in ds if d["document_type"] in ("psychiatric_note", "clinical_note")]
        if not notes:
            continue
        src = notes[0]
        evs = [x for d in ds for x in ev_by_doc[d["document_id"]]]
        present = sorted({x["concept"] for x in evs if x["status"] == "present"})[:8]
        negated = sorted({x["concept"] for x in evs if x["status"] == "negated"})[:5]
        parts = [f"Automated summary of {len(ds)} document(s) for this stay."]
        if present:
            parts.append("Findings noted: " + ", ".join(c.replace("_", " ") for c in present) + ".")
        if negated:
            parts.append("Documented as absent: no " + ", no ".join(c.replace("_", " ") for c in negated) + ".")
        parts.append("This summary was generated by software and has not been reviewed by a clinician.")
        text = " ".join(parts)
        t = max(d["recorded_at"] for d in ds) + minutes(rng.uniform(5, 60))
        doc_n += 1
        ai = dict(document_id=f"D{doc_n:05d}", patient_id=src["patient_id"], encounter_id=enc, document_type="ai_summary",
                  title="Automated stay summary", author_id="AI01", author_actor_type="ai_system", event_time=src["event_time"],
                  recorded_at=t, content_text=text, source_dataset="raha_build", source_ref=None,
                  link_rule="Filled: summary generated by the build script from extracted evidence of this stay")
        new_docs.append(ai)
        for d in ds:
            links.append((ai["document_id"], "document", d["document_id"], "document", "derived_from", t, "AI01",
                          "AI summary lists the documents it was generated from", None, ai["patient_id"]))

    # Corrections (filled): 12% of clinician-observed statements in notes are later re-attributed to family or patient
    corr_candidates = [x for d in docs if d["document_type"] in ("psychiatric_note", "clinical_note")
                       for x in ev_by_doc[d["document_id"]] if x["who"] == "clinician_observed" and x["status"] == "present"]
    k = int(len(corr_candidates) * 0.12)
    chosen = [corr_candidates[i] for i in sorted(rng.choice(len(corr_candidates), size=k, replace=False))] if k else []
    doc_of = {d["document_id"]: d for d in docs}
    for x in chosen:
        orig = doc_of[x["document_id"]]
        new_who = "family_reported" if rng.random() < 0.5 else "patient_reported"
        t = orig["recorded_at"] + dt.timedelta(days=float(rng.uniform(0.5, 10)))
        doc_n += 1
        text = (f"Addendum to note {orig['document_id']}: the statement \"{x['text'][:160]}\" was "
                f"{'reported by a family member' if new_who == 'family_reported' else 'reported by the patient'}, "
                f"not directly observed. The original entry is kept unchanged.")
        cd = dict(document_id=f"D{doc_n:05d}", patient_id=orig["patient_id"], encounter_id=orig["encounter_id"],
                  document_type="addendum_correction", title=f"Addendum correcting attribution in {orig['document_id']}",
                  author_id=orig["author_id"], author_actor_type="clinician", event_time=orig["event_time"], recorded_at=t,
                  content_text=text, source_dataset="raha_build", source_ref=None,
                  link_rule="Filled: 12% of clinician-observed statements re-attributed later, seed 2026")
        new_docs.append(cd)
        n += 1
        new_ev = (f"EV{n:06d}", cd["patient_id"], cd["document_id"], 0, 0, len(text), x["text"], x["concept"], "present", new_who,
                  cd["event_time"], t, "addendum_reattribution", 0.95)
        ev_rows.append(new_ev)
        links.append((new_ev[0], "evidence", x["evidence_id"], "evidence", "corrects", t, cd["author_id"],
                      "Addendum re-attributes the original statement; the original row is kept", None, cd["patient_id"]))

    for d in new_docs:
        if d["document_type"] == "ai_summary":
            for it in extract(d["content_text"], "ai_summary"):
                n += 1
                ev_rows.append((f"EV{n:06d}", d["patient_id"], d["document_id"], it["sentence_index"], it["span_start"],
                                it["span_end"], it["text"], it["concept"], it["status"], "ai_generated", d["event_time"],
                                d["recorded_at"], "rule_lexicon_negex_v1", it["conf"]))

    ins(cur, "loom.source_documents", list(new_docs[0].keys()) + ["content_sha256"],
        (tuple(d.values()) + (sha256_text(d["content_text"]),) for d in new_docs))
    ins(cur, "loom.evidence_records", ["evidence_id", "patient_id", "document_id", "sentence_index", "span_start", "span_end",
                                       "evidence_text", "concept_code", "assertion_status", "attributed_to", "event_time",
                                       "recorded_at", "extraction_method", "confidence"], ev_rows)
    ins(cur, "ygg.relationships", ["source_id", "source_kind", "target_id", "target_kind", "relationship_type", "recorded_at",
                                   "created_by", "rule", "note", "patient_id", "relationship_id"],
        (l + (f"R{i + 1:06d}",) for i, l in enumerate(links)))

    # Derived links written in SQL so the rules are visible in one place
    cur.execute("""
    CREATE TEMP SEQUENCE rel_seq START 1;
    SELECT setval('rel_seq', (SELECT count(*) FROM ygg.relationships));
    -- PHQ-9 of 10+ supports a depression diagnosis of the same stay
    INSERT INTO ygg.relationships (relationship_id, patient_id, source_kind, source_id, target_kind, target_id,
                                   relationship_type, recorded_at, created_by, rule)
    SELECT 'R' || lpad(nextval('rel_seq')::text, 6, '0'), a.patient_id, 'assessment', a.assessment_id, 'diagnosis', d.diagnosis_id,
           'supports', GREATEST(a.recorded_at, d.recorded_at), 'SYS', 'PHQ-9 total >= 10 supports a depression diagnosis in the same stay'
      FROM loom.assessments a JOIN loom.diagnoses d USING (patient_id, encounter_id)
     WHERE a.instrument = 'PHQ-9' AND a.total_score >= 10 AND d.psych_group = 'depression';
    -- PHQ-9 item 9 above 0 contradicts a note that records no suicidal ideation in the same stay
    INSERT INTO ygg.relationships (relationship_id, patient_id, source_kind, source_id, target_kind, target_id,
                                   relationship_type, recorded_at, created_by, rule, note)
    SELECT 'R' || lpad(nextval('rel_seq')::text, 6, '0'), a.patient_id, 'assessment', a.assessment_id, 'evidence', e.evidence_id,
           'contradicts', GREATEST(a.recorded_at, e.recorded_at), 'SYS',
           'PHQ-9 item 9 > 0 (thoughts of self-harm) contradicts a statement recording no suicidal ideation in the same stay',
           'Needs same-day clinician review'
      FROM loom.assessments a
      JOIN loom.source_documents sd ON sd.encounter_id = a.encounter_id
      JOIN loom.evidence_records e ON e.document_id = sd.document_id
     WHERE a.instrument = 'PHQ-9' AND a.item9_positive AND e.concept_code = 'suicidal_ideation' AND e.assertion_status = 'negated';
    -- A patient's own statement of a symptom contradicts a clinician entry negating it in the same stay
    INSERT INTO ygg.relationships (relationship_id, patient_id, source_kind, source_id, target_kind, target_id,
                                   relationship_type, recorded_at, created_by, rule)
    SELECT 'R' || lpad(nextval('rel_seq')::text, 6, '0'), p.patient_id, 'evidence', p.evidence_id, 'evidence', c.evidence_id,
           'contradicts', GREATEST(p.recorded_at, c.recorded_at), 'SYS',
           'Patient reports a symptom that a clinician entry in the same stay records as absent'
      FROM loom.evidence_records p JOIN loom.source_documents pd ON pd.document_id = p.document_id
      JOIN loom.source_documents cd ON cd.encounter_id = pd.encounter_id AND cd.document_type IN ('psychiatric_note','clinical_note')
      JOIN loom.evidence_records c ON c.document_id = cd.document_id AND c.concept_code = p.concept_code
     WHERE p.attributed_to = 'patient_reported' AND p.assertion_status = 'present' AND c.assertion_status = 'negated';
    -- Present symptoms in notes support a psychiatric diagnosis of the same stay
    INSERT INTO ygg.relationships (relationship_id, patient_id, source_kind, source_id, target_kind, target_id,
                                   relationship_type, recorded_at, created_by, rule)
    SELECT 'R' || lpad(nextval('rel_seq')::text, 6, '0'), e.patient_id, 'evidence', e.evidence_id, 'diagnosis', d.diagnosis_id,
           'supports', GREATEST(e.recorded_at, d.recorded_at), 'SYS', 'Symptom present in a note supports the matching diagnosis group in the same stay'
      FROM loom.evidence_records e JOIN loom.source_documents sd ON sd.document_id = e.document_id
      JOIN loom.diagnoses d ON d.encounter_id = sd.encounter_id
     WHERE e.assertion_status = 'present' AND e.attributed_to <> 'ai_generated'
       AND ((e.concept_code IN ('low_mood','anhedonia','hopelessness','worthlessness','major_depressive_disorder') AND d.psych_group = 'depression')
         OR (e.concept_code IN ('anxiety','panic','generalized_anxiety_disorder','panic_disorder') AND d.psych_group = 'anxiety')
         OR (e.concept_code IN ('alcohol_use','alcohol_use_disorder','substance_withdrawal') AND d.psych_group = 'alcohol_use')
         OR (e.concept_code IN ('suicidal_ideation','self_harm','overdose') AND d.psych_group = 'self_harm_or_suicidal_ideation')
         OR (e.concept_code IN ('auditory_hallucinations','hallucinations','psychosis','paranoid_ideation') AND d.psych_group = 'psychosis'));
    """)
    cur.execute("SELECT relationship_type, count(*) FROM ygg.relationships GROUP BY 1 ORDER BY 1")
    print("  evidence:", len(ev_rows), "rows; links:", dict(cur.fetchall()))


# ---------------------------------------------------------------- 6. integrity manifest and as-of checkpoints
def build_checkpoints(cur):
    cur.execute("""
    INSERT INTO svault.integrity_manifests (scope, row_count, digest, audit_head_id, audit_head_hash)
    SELECT 'loom.source_documents', count(*), svault.sha256_hex(string_agg(document_id || ':' || content_sha256, ',' ORDER BY document_id)),
           (SELECT max(audit_id) FROM svault.audit_events),
           (SELECT current_hash FROM svault.audit_events ORDER BY audit_id DESC LIMIT 1)
      FROM loom.source_documents;
    """)
    pats = q(cur, "SELECT patient_id, min(recorded_at) lo, max(recorded_at) hi FROM loom.all_facts GROUP BY 1 ORDER BY 1")
    rows = []
    for p in pats.itertuples():
        span = (p.hi - p.lo).total_seconds()
        for f in sorted(rng.uniform(0, 1, 4)):
            rows.append((p.patient_id, p.lo + dt.timedelta(seconds=span * float(f))))
    execute_values(cur, """INSERT INTO svault.asof_checkpoints (patient_id, as_of, fact_count, digest)
                           SELECT v.pid, v.t::timestamptz, d.fact_count, d.digest
                             FROM (VALUES %s) v(pid, t) CROSS JOIN LATERAL loom.record_digest(v.pid, v.t::timestamptz) d""", rows)
    cur.execute("SELECT svault.record_event('system:loader','CHECKPOINT','svault.asof_checkpoints','*',%s)",
                (json.dumps({"checkpoints": len(rows)}),))
    print(f"  svault: {len(rows)} as-of checkpoints stored")


def load_dictionary(cur):
    d = pd.read_csv(DB_DIR / "meta" / "data_dictionary.csv")
    d = d.astype(object).where(d.notna(), None)
    ins(cur, "meta.data_dictionary", ["table_schema", "table_name", "column_name", "kind", "source_id", "source_field", "rule", "description"],
        d[["table_schema", "table_name", "column_name", "kind", "source_id", "source_field", "rule", "description"]].itertuples(index=False, name=None))
    cur.execute("""UPDATE meta.data_dictionary dd SET data_type = c.data_type FROM information_schema.columns c
                    WHERE c.table_schema = dd.table_schema AND c.table_name = dd.table_name AND c.column_name = dd.column_name""")
    print(f"  data dictionary: {len(d)} columns described")


def main():
    conn = connect()
    with conn.cursor() as cur:
        cur.execute("SET raha.actor = 'system:loader'")
        build_sourced(cur)
        build_sourced_eicu(cur)
        build_outcomes(cur)
        docs = build_text_and_scores(cur)
        build_evidence_and_links(cur, docs)
        build_checkpoints(cur)
        load_dictionary(cur)
        cur.execute("INSERT INTO meta.build_info VALUES ('seed', %s), ('built_at', now()::text) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", (str(SEED),))
    conn.commit()


if __name__ == "__main__":
    main()
