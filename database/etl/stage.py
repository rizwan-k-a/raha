"""Step 2: load the raw files into the staging schema, values as published.

Usage: python database/etl/stage.py
"""
import csv
import datetime as dt
import gzip
import io
import json
import zipfile

import pandas as pd

from common import RAW, SOURCES, connect, sha256_file

VITAL_CHART_CODES = {   # MIMIC chartevents items kept: core vital signs and GCS
    "220045", "220210", "220277", "220179", "220180", "220181", "223761", "223762",
    "220739", "223900", "223901",
}


def copy_rows(cur, table, columns, rows):
    buf = io.StringIO()
    w = csv.writer(buf)
    n = 0
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
        n += 1
    buf.seek(0)
    cur.copy_expert(f"COPY {table} ({', '.join(columns)}) FROM STDIN WITH (FORMAT csv, NULL '')", buf)
    return n


def ref_id(ref):
    return ref["reference"].split("/", 1)[1] if ref else None


def fhir_rows(zf, name):
    member = next(m for m in zf.namelist() if m.endswith("/fhir/" + name))
    with zf.open(member) as raw, gzip.open(raw, "rt", encoding="utf-8") as f:
        for line in f:
            yield json.loads(line)


def first_code(r):
    c = r["code"]["coding"][0]
    return c.get("system", "").rsplit("/", 1)[-1], c.get("code"), c.get("display")


def stage_mimic(cur):
    zf = zipfile.ZipFile(RAW / "mimic_iv_demo_fhir" / "mimic-iv-fhir-demo-2.1.0.zip")
    counts = {}

    def ext(r, url_end):
        for e in r.get("extension", []):
            if e["url"].endswith(url_end):
                for sub in e.get("extension", []):
                    if sub["url"] == "text":
                        return sub["valueString"]
        return None

    counts["mimic_patient"] = copy_rows(cur, "staging.mimic_patient",
        ["patient_fhir_id", "subject_id", "gender", "birth_date", "deceased_date", "race", "ethnicity", "marital_status", "language"],
        ((r["id"], r["identifier"][0]["value"], r.get("gender"), r.get("birthDate"), (r.get("deceasedDateTime") or "")[:10] or None,
          ext(r, "us-core-race"), ext(r, "us-core-ethnicity"),
          (r.get("maritalStatus", {}).get("coding") or [{}])[0].get("code"),
          (r.get("communication") or [{}])[0].get("language", {}).get("coding", [{}])[0].get("code"))
         for r in fhir_rows(zf, "MimicPatient.ndjson.gz")))

    def enc_rows():
        for fname, origin in [("MimicEncounter.ndjson.gz", "hosp"), ("MimicEncounterED.ndjson.gz", "ed"), ("MimicEncounterICU.ndjson.gz", "icu")]:
            for r in fhir_rows(zf, fname):
                hosp = r.get("hospitalization", {})
                yield (r["id"], ref_id(r["subject"]), origin, r.get("class", {}).get("code"),
                       (r.get("serviceType", {}).get("coding") or [{}])[0].get("code"),
                       (r.get("priority", {}).get("coding") or [{}])[0].get("code"),
                       r.get("period", {}).get("start"), r.get("period", {}).get("end"),
                       (hosp.get("admitSource", {}).get("coding") or [{}])[0].get("code"),
                       (hosp.get("dischargeDisposition", {}).get("coding") or [{}])[0].get("code"),
                       ref_id(r.get("partOf")), (r.get("identifier") or [{}])[0].get("value"))
    counts["mimic_encounter"] = copy_rows(cur, "staging.mimic_encounter",
        ["encounter_fhir_id", "patient_fhir_id", "origin", "class_code", "service", "priority", "start_time", "end_time",
         "admit_source", "discharge_disposition", "part_of_fhir_id", "source_identifier"], enc_rows())

    def cond_rows():
        for fname, origin in [("MimicCondition.ndjson.gz", "hosp"), ("MimicConditionED.ndjson.gz", "ed")]:
            for r in fhir_rows(zf, fname):
                sysname, code, disp = first_code(r)
                system = "icd10" if "icd10" in sysname else "icd9" if "icd9" in sysname else sysname
                yield (r["id"], ref_id(r["subject"]), ref_id(r.get("encounter")), origin, system, code, disp)
    counts["mimic_condition"] = copy_rows(cur, "staging.mimic_condition",
        ["condition_fhir_id", "patient_fhir_id", "encounter_fhir_id", "origin", "code_system", "code", "display"], cond_rows())

    def obs_rows():
        for fname, origin in [("MimicObservationLabevents.ndjson.gz", "lab"),
                              ("MimicObservationChartevents.ndjson.gz", "chart"),
                              ("MimicObservationVitalSignsED.ndjson.gz", "ed_vital")]:
            for r in fhir_rows(zf, fname):
                sysname, code, disp = first_code(r)
                if origin == "chart" and code not in VITAL_CHART_CODES:
                    continue
                eff, iss = r.get("effectiveDateTime"), r.get("issued")
                if origin == "ed_vital" and "component" in r:   # blood pressure panel: one row per component
                    for i, c in enumerate(r["component"]):
                        cc = c["code"]["coding"][0]
                        q = c.get("valueQuantity", {})
                        yield (f"{r['id']}-{i}", ref_id(r["subject"]), ref_id(r.get("encounter")), origin, "loinc",
                               cc.get("code"), cc.get("display"), q.get("value"), None, q.get("unit"), None, None, eff, iss)
                    continue
                q = r.get("valueQuantity", {})
                rr = (r.get("referenceRange") or [{}])[0]
                yield (r["id"], ref_id(r["subject"]), ref_id(r.get("encounter")), origin, sysname, code, disp,
                       q.get("value"), r.get("valueString"), q.get("unit"),
                       rr.get("low", {}).get("value"), rr.get("high", {}).get("value"), eff, iss)
    counts["mimic_observation"] = copy_rows(cur, "staging.mimic_observation",
        ["obs_fhir_id", "patient_fhir_id", "encounter_fhir_id", "origin", "code_system", "code", "display", "value_num",
         "value_text", "unit", "ref_low", "ref_high", "effective_time", "issued_time"], obs_rows())

    names = {}
    for r in fhir_rows(zf, "MimicMedication.ndjson.gz"):
        nm = next((i["value"] for i in r.get("identifier", []) if i.get("system", "").endswith("mimic-medication-name")), None)
        names[r["id"]] = nm or (r.get("code", {}).get("coding") or [{}])[0].get("code")

    def med_rows():
        for r in fhir_rows(zf, "MimicMedicationRequest.ndjson.gz"):
            vp = r.get("dispenseRequest", {}).get("validityPeriod", {})
            route = ((r.get("dosageInstruction") or [{}])[0].get("route", {}).get("coding") or [{}])[0].get("code")
            yield (r["id"], ref_id(r["subject"]), ref_id(r.get("encounter")), r.get("authoredOn"),
                   names.get(ref_id(r.get("medicationReference"))), route, r.get("status"), vp.get("start"), vp.get("end"))
    counts["mimic_medication_request"] = copy_rows(cur, "staging.mimic_medication_request",
        ["medreq_fhir_id", "patient_fhir_id", "encounter_fhir_id", "authored_on", "medication_name", "route", "status",
         "period_start", "period_end"], med_rows())
    return counts


def stage_text(cur):
    counts = {}
    m = pd.read_csv(RAW / "mtsamples" / "mtsamples.csv")
    m = m.rename(columns={"Unnamed: 0": "sample_idx"})
    counts["mtsamples"] = copy_rows(cur, "staging.mtsamples",
        ["sample_idx", "description", "medical_specialty", "sample_name", "transcription", "keywords"],
        m[["sample_idx", "description", "medical_specialty", "sample_name", "transcription", "keywords"]]
        .astype(object).where(m.notna(), None).itertuples(index=False))
    c = pd.read_csv(RAW / "counsel_chat" / "counsel_chat.csv")
    q = c.drop_duplicates("questionID")[["questionID", "questionTitle", "questionText", "topic"]]
    counts["counsel_chat_question"] = copy_rows(cur, "staging.counsel_chat_question",
        ["question_id", "question_title", "question_text", "topic"],
        q.astype(object).where(q.notna(), None).itertuples(index=False))
    return counts


def stage_nhanes(cur):
    counts = {}
    d = pd.read_sas(RAW / "nhanes_2017_2018" / "DPQ_J.xpt", format="xport")
    cols = ["SEQN"] + [f"DPQ0{i}0" for i in range(1, 10)] + ["DPQ100"]
    d = d[cols].round().astype("Int64")
    counts["nhanes_dpq"] = copy_rows(cur, "staging.nhanes_dpq", [c.lower() for c in cols],
        ([None if pd.isna(v) else int(v) for v in row] for row in d.itertuples(index=False)))
    m = pd.read_sas(RAW / "nhanes_2017_2018" / "DEMO_J.xpt", format="xport")[["SEQN", "RIAGENDR", "RIDAGEYR"]].round().astype("Int64")
    counts["nhanes_demo"] = copy_rows(cur, "staging.nhanes_demo", ["seqn", "riagendr", "ridageyr"],
        ([None if pd.isna(v) else int(v) for v in row] for row in m.itertuples(index=False)))
    return counts


EICU_LABS = ["creatinine", "Hgb", "WBC x 1000", "sodium", "potassium", "glucose", "BUN", "lactate", "platelets x 1000", "bicarbonate"]
EICU_VITALS = ["Heart Rate", "Non-Invasive BP Systolic", "O2 Saturation", "GCS Total"]


def stage_eicu(cur):
    """eICU demo: every patient, diagnosis and medication row; labs limited to a 10-test core panel and nurse charting
    limited to 4 vital signs, to keep the database within a free hosted plan. Values are copied as published."""
    d, counts = RAW / "eicu_crd_demo", {}

    def load(name, table, cols, keep=None, **kw):
        df = pd.read_csv(d / f"{name}.csv.gz", low_memory=False, **kw)
        if keep is not None:
            df = df[keep(df)]
        df = df[cols].copy()
        for c in cols:   # integer columns read as float because of blanks: write them back as integers
            if df[c].dtype.kind == "f" and c not in ("labresult",) and (df[c].dropna() % 1 == 0).all():
                df[c] = df[c].astype("Int64")
        df = df.astype(object).where(df.notna(), None)
        counts[table.split(".")[1]] = copy_rows(cur, table, cols, df.itertuples(index=False, name=None))

    load("patient", "staging.eicu_patient",
         ["patientunitstayid", "patienthealthsystemstayid", "uniquepid", "gender", "age", "ethnicity", "hospitalid",
          "apacheadmissiondx", "hospitaladmittime24", "hospitaladmitoffset", "hospitaladmitsource", "hospitaldischargeyear",
          "hospitaldischargeoffset", "hospitaldischargelocation", "hospitaldischargestatus", "unittype", "unitadmitsource",
          "unitvisitnumber", "unitdischargeoffset", "unitdischargelocation", "unitdischargestatus"], dtype={"age": str})
    load("diagnosis", "staging.eicu_diagnosis", ["diagnosisid", "patientunitstayid", "activeupondischarge", "diagnosisoffset",
                                                 "diagnosisstring", "icd9code", "diagnosispriority"])
    load("lab", "staging.eicu_lab", ["labid", "patientunitstayid", "labresultoffset", "labname", "labresult", "labresulttext",
                                     "labmeasurenamesystem", "labresultrevisedoffset"], keep=lambda x: x.labname.isin(EICU_LABS))
    load("nurseCharting", "staging.eicu_vital", ["nursingchartid", "patientunitstayid", "nursingchartoffset",
                                                 "nursingchartentryoffset", "nursingchartcelltypevalname", "nursingchartvalue"],
         keep=lambda x: x.nursingchartcelltypevalname.isin(EICU_VITALS))
    load("medication", "staging.eicu_medication", ["medicationid", "patientunitstayid", "drugorderoffset", "drugstartoffset",
                                                   "drugordercancelled", "drugname", "routeadmin", "drugstopoffset"])
    return counts


def record_sources(cur, counts):
    file_rows = {"mimic_iv_demo_fhir": ["mimic_patient", "mimic_encounter", "mimic_condition", "mimic_observation", "mimic_medication_request"],
                 "mtsamples": ["mtsamples"], "counsel_chat": ["counsel_chat_question"], "nhanes_2017_2018": ["nhanes_dpq", "nhanes_demo"],
                 "eicu_crd_demo": ["eicu_patient", "eicu_diagnosis", "eicu_lab", "eicu_vital", "eicu_medication"]}
    for sid, src in SOURCES.items():
        files = list(src["files"])
        hashes = ";".join(sha256_file(RAW / sid / f) for f in files)
        cur.execute("""INSERT INTO meta.sources (source_id, title, publisher, version, url, licence, access, used_for,
                       file_name, file_sha256, rows_loaded, loaded_at)
                       VALUES (%s,%s,%s,%s,%s,%s,'open',%s,%s,%s,%s,now())""",
                    (sid, src["title"], src["publisher"], src["version"], src["url"], src["licence"], src["used_for"],
                     ";".join(files), hashes[:64] if len(files) == 1 else None,
                     sum(counts.get(t, 0) for t in file_rows[sid])))
    cur.execute("""INSERT INTO meta.sources VALUES ('raha_build','Values generated by the RAHA build script','This project',
                   'seed 2026','database/etl/build.py','Same as this repository','generated',
                   'Clinician identities, recording delays, corrections, AI summaries, GAD-7 scores, follow-up PHQ-9 scores',
                   NULL, NULL, NULL, now())""")


def main():
    conn = connect()
    with conn.cursor() as cur:
        counts = {}
        counts.update(stage_mimic(cur))
        counts.update(stage_text(cur))
        counts.update(stage_nhanes(cur))
        counts.update(stage_eicu(cur))
        record_sources(cur, counts)
    conn.commit()
    for k, v in counts.items():
        print(f"  staging.{k:<26} {v:>8,} rows")


if __name__ == "__main__":
    main()
