-- Staging: raw public data, one table per source file, values as published.
-- Nothing here is edited after load. Row counts and file hashes are recorded in meta.sources.

CREATE TABLE staging.mimic_patient (
    patient_fhir_id     TEXT PRIMARY KEY,
    subject_id          TEXT NOT NULL,
    gender              TEXT,
    birth_date          DATE,          -- shifted by MIMIC de-identification
    deceased_date       DATE,
    race                TEXT,
    ethnicity           TEXT,
    marital_status      TEXT,
    language            TEXT
);

CREATE TABLE staging.mimic_encounter (
    encounter_fhir_id      TEXT PRIMARY KEY,
    patient_fhir_id        TEXT NOT NULL,
    origin                 TEXT NOT NULL,   -- hosp | ed | icu
    class_code             TEXT,
    service                TEXT,
    priority               TEXT,
    start_time             TIMESTAMPTZ,
    end_time               TIMESTAMPTZ,
    admit_source           TEXT,
    discharge_disposition  TEXT,
    part_of_fhir_id        TEXT,
    source_identifier      TEXT             -- hadm_id / stay_id in MIMIC
);

CREATE TABLE staging.mimic_condition (
    condition_fhir_id   TEXT PRIMARY KEY,
    patient_fhir_id     TEXT NOT NULL,
    encounter_fhir_id   TEXT,
    origin              TEXT NOT NULL,      -- hosp | ed
    code_system         TEXT,               -- icd9 | icd10
    code                TEXT,
    display             TEXT
);

CREATE TABLE staging.mimic_observation (
    obs_fhir_id         TEXT PRIMARY KEY,
    patient_fhir_id     TEXT NOT NULL,
    encounter_fhir_id   TEXT,
    origin              TEXT NOT NULL,      -- lab | chart | ed_vital
    code_system         TEXT,
    code                TEXT,
    display             TEXT,
    value_num           DOUBLE PRECISION,
    value_text          TEXT,
    unit                TEXT,
    ref_low             DOUBLE PRECISION,
    ref_high            DOUBLE PRECISION,
    effective_time      TIMESTAMPTZ,        -- when the sample was taken / the sign observed
    issued_time         TIMESTAMPTZ         -- when the result was stored (MIMIC storetime)
);

CREATE TABLE staging.mimic_medication_request (
    medreq_fhir_id      TEXT PRIMARY KEY,
    patient_fhir_id     TEXT NOT NULL,
    encounter_fhir_id   TEXT,
    authored_on         TIMESTAMPTZ,
    medication_name     TEXT,
    route               TEXT,
    status              TEXT,
    period_start        TIMESTAMPTZ,
    period_end          TIMESTAMPTZ
);

CREATE TABLE staging.mtsamples (
    sample_idx          INT PRIMARY KEY,
    description         TEXT,
    medical_specialty   TEXT,
    sample_name         TEXT,
    transcription       TEXT,
    keywords            TEXT
);

CREATE TABLE staging.counsel_chat_question (
    question_id         INT PRIMARY KEY,
    question_title      TEXT,
    question_text       TEXT,
    topic               TEXT
);

CREATE TABLE staging.nhanes_dpq (
    seqn    INT PRIMARY KEY,
    dpq010  SMALLINT, dpq020 SMALLINT, dpq030 SMALLINT, dpq040 SMALLINT, dpq050 SMALLINT,
    dpq060  SMALLINT, dpq070 SMALLINT, dpq080 SMALLINT, dpq090 SMALLINT, dpq100 SMALLINT
);

CREATE TABLE staging.nhanes_demo (
    seqn      INT PRIMARY KEY,
    riagendr  SMALLINT,   -- 1 male, 2 female
    ridageyr  SMALLINT    -- age in years at screening, top-coded at 80
);

-- eICU Collaborative Research Database Demo 2.0.1: selected columns, values as published.
-- Times are minutes from the patient's ICU admission ("offsets"); eICU publishes no calendar dates.
CREATE TABLE staging.eicu_patient (
    patientunitstayid         INT PRIMARY KEY,
    patienthealthsystemstayid INT NOT NULL,
    uniquepid                 TEXT NOT NULL,
    gender                    TEXT,
    age                       TEXT,           -- '> 89' for ages above 89
    ethnicity                 TEXT,
    hospitalid                INT,
    apacheadmissiondx         TEXT,
    hospitaladmittime24       TEXT,
    hospitaladmitoffset       INT,
    hospitaladmitsource       TEXT,
    hospitaldischargeyear     INT,
    hospitaldischargeoffset   INT,
    hospitaldischargelocation TEXT,
    hospitaldischargestatus   TEXT,           -- Alive | Expired
    unittype                  TEXT,
    unitadmitsource           TEXT,
    unitvisitnumber           INT,
    unitdischargeoffset       INT,
    unitdischargelocation     TEXT,
    unitdischargestatus       TEXT
);

CREATE TABLE staging.eicu_diagnosis (
    diagnosisid          INT PRIMARY KEY,
    patientunitstayid    INT NOT NULL,
    activeupondischarge  TEXT,
    diagnosisoffset      INT,                 -- when the diagnosis was entered
    diagnosisstring      TEXT,
    icd9code             TEXT,                -- 'ICD-9, ICD-10' when both are given
    diagnosispriority    TEXT
);

CREATE TABLE staging.eicu_lab (               -- core panel only (rule in stage.py)
    labid                  INT PRIMARY KEY,
    patientunitstayid      INT NOT NULL,
    labresultoffset        INT,               -- when the sample result applies
    labname                TEXT,
    labresult              DOUBLE PRECISION,
    labresulttext          TEXT,
    labmeasurenamesystem   TEXT,
    labresultrevisedoffset INT                -- when the result was last entered or revised
);

CREATE TABLE staging.eicu_vital (             -- nurse charting, core vital signs only (rule in stage.py)
    nursingchartid            BIGINT PRIMARY KEY,
    patientunitstayid         INT NOT NULL,
    nursingchartoffset        INT,            -- when it was measured
    nursingchartentryoffset   INT,            -- when the nurse entered it
    nursingchartcelltypevalname TEXT,
    nursingchartvalue         TEXT
);

CREATE TABLE staging.eicu_medication (
    medicationid        INT PRIMARY KEY,
    patientunitstayid   INT NOT NULL,
    drugorderoffset     INT,                  -- when it was ordered
    drugstartoffset     INT,                  -- when it was to start
    drugordercancelled  TEXT,
    drugname            TEXT,
    routeadmin          TEXT,
    drugstopoffset      INT
);
