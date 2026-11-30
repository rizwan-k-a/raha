"""Shared settings for the RAHA database build.

Connection settings come from the standard PostgreSQL environment variables:
PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE (default database: raha).
"""
import hashlib
import os
from pathlib import Path

import psycopg2

ROOT = Path(__file__).resolve().parents[2]          # repository root
DB_DIR = ROOT / "database"
SQL_DIR = DB_DIR / "sql"
RAW = Path(os.environ.get("RAHA_RAW_DIR", ROOT / "data" / "raw"))
SEED = 2026                                          # every filled value is drawn from this seed

# Every open dataset used. 'files' maps local name -> list of URLs tried in order.
SOURCES = {
    "mimic_iv_demo_fhir": {
        "title": "MIMIC-IV Clinical Database Demo on FHIR",
        "publisher": "PhysioNet (MIT Laboratory for Computational Physiology)",
        "version": "2.1.0",
        "url": "https://physionet.org/content/mimic-iv-fhir-demo/2.1.0/",
        "licence": "Open Data Commons Open Database License v1.0 (ODbL)",
        "used_for": "Patients, hospital/ED/ICU encounters, ICD diagnoses, labs and vital signs with event time and storage time, medication orders, deaths, 30-day outcomes",
        "files": {"mimic-iv-fhir-demo-2.1.0.zip": [
            "https://physionet-open.s3.amazonaws.com/mimic-iv-fhir-demo/mimic-iv-fhir-demo-2.1.0.zip",
            "https://physionet.org/static/published-projects/mimic-iv-fhir-demo/mimic-iv-clinical-database-demo-on-fhir-2.1.0.zip"]},
    },
    "mtsamples": {
        "title": "MTSamples transcribed medical reports (Kaggle compilation by T. Boyle)",
        "publisher": "mtsamples.com, mirrored in github.com/socd06/medical-nlp",
        "version": "Kaggle 2018 compilation",
        "url": "https://www.mtsamples.com/",
        "licence": "Public sample reports; mirror repository under GPL-3.0",
        "used_for": "Real clinician-written report text (Psychiatry / Psychology, SOAP, discharge summaries) used as note text",
        "files": {"mtsamples.csv": [
            "https://raw.githubusercontent.com/socd06/medical-nlp/master/data/mtsamples.csv"]},
    },
    "counsel_chat": {
        "title": "Counsel Chat: questions to licensed therapists",
        "publisher": "N. Bertagnolli, github.com/nbertagnolli/counsel-chat",
        "version": "2020-03-25",
        "url": "https://github.com/nbertagnolli/counsel-chat",
        "licence": "MIT",
        "used_for": "Real help-seeking text written by members of the public, used as patient-voice statements",
        "files": {"counsel_chat.csv": [
            "https://raw.githubusercontent.com/nbertagnolli/counsel-chat/master/data/20200325_counsel_chat.csv"]},
    },
    "nhanes_2017_2018": {
        "title": "NHANES 2017-2018 Mental Health - Depression Screener (DPQ_J) and Demographics (DEMO_J)",
        "publisher": "US CDC National Center for Health Statistics",
        "version": "2017-2018 cycle",
        "url": "https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DPQ_J.htm",
        "licence": "US Government work, public domain",
        "used_for": "Real PHQ-9 item answers from the US population, attached to patients by sex and age band",
        "files": {
            "DPQ_J.xpt": ["https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DPQ_J.xpt"],
            "DEMO_J.xpt": ["https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEMO_J.xpt"],
        },
    },
    "eicu_crd_demo": {
        "title": "eICU Collaborative Research Database Demo",
        "publisher": "PhysioNet (MIT Laboratory for Computational Physiology and Philips eICU Research Institute)",
        "version": "2.0.1",
        "url": "https://physionet.org/content/eicu-crd-demo/2.0.1/",
        "licence": "Open Data Commons Open Database License v1.0 (ODbL)",
        "used_for": "A second, larger real cohort: 1,841 ICU patients from 186 US hospitals (2014-2015), diagnoses with entry time, labs with result and revision time, nurse-charted vital signs with chart time and entry time, medication orders, in-hospital death",
        "files": {f"{n}.csv.gz": [f"https://physionet.org/files/eicu-crd-demo/2.0.1/{n}.csv.gz"]
                  for n in ["patient", "diagnosis", "lab", "medication", "nurseCharting"]},
    },
}


def connect(dbname=None):
    return psycopg2.connect(dbname=dbname or os.environ.get("PGDATABASE", "raha"))


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def run_sql_file(conn, path):
    with conn.cursor() as cur:
        cur.execute(Path(path).read_text(encoding="utf-8"))
    conn.commit()
