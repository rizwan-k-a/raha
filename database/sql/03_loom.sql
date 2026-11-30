-- Temporal Loom: every fact keeps two times.
--   event_time  : when it happened in the patient's life (or the best estimate)
--   recorded_at : when the record system learned it
-- The as-of query filters on recorded_at only, so a model never sees what was not yet written down.

CREATE TABLE loom.patients (
    patient_id          TEXT PRIMARY KEY,           -- 'P' + MIMIC subject_id, or 'E' + eICU uniquepid
    mimic_subject_id    TEXT UNIQUE,                -- MIMIC patients only
    eicu_uniquepid      TEXT UNIQUE,                -- eICU patients only
    hospital_id         TEXT,                       -- eICU hospital (186 US hospitals in the demo); MIMIC patients: 'BIDMC'
    sex                 TEXT NOT NULL,
    birth_year          INT,
    race                TEXT,
    ethnicity           TEXT,
    marital_status      TEXT,
    deceased_date       DATE,
    first_seen_at       TIMESTAMPTZ,
    source_dataset      TEXT NOT NULL DEFAULT 'mimic_iv_demo_fhir'
);

CREATE TABLE loom.clinicians (
    user_id             TEXT PRIMARY KEY,
    display_name        TEXT NOT NULL,
    job_title           TEXT NOT NULL,
    actor_type          TEXT NOT NULL CHECK (actor_type IN ('clinician','ai_system','patient','family','system'))
);

CREATE TABLE loom.encounters (
    encounter_id          TEXT PRIMARY KEY,
    patient_id            TEXT NOT NULL REFERENCES loom.patients(patient_id),
    origin                TEXT NOT NULL CHECK (origin IN ('hosp','ed','icu')),
    class_code            TEXT,
    service               TEXT,
    start_time            TIMESTAMPTZ NOT NULL,
    end_time              TIMESTAMPTZ,
    discharge_disposition TEXT,
    part_of               TEXT REFERENCES loom.encounters(encounter_id),
    recorded_at           TIMESTAMPTZ NOT NULL,      -- registration time = start_time
    source_dataset        TEXT NOT NULL DEFAULT 'mimic_iv_demo_fhir'
);
CREATE INDEX ON loom.encounters (patient_id, start_time);

CREATE TABLE loom.diagnoses (
    diagnosis_id     TEXT PRIMARY KEY,
    patient_id       TEXT NOT NULL REFERENCES loom.patients(patient_id),
    encounter_id     TEXT REFERENCES loom.encounters(encounter_id),
    code_system      TEXT NOT NULL,
    code             TEXT NOT NULL,
    display          TEXT,
    psych_group      TEXT,                           -- NULL when not psychiatric
    event_time       TIMESTAMPTZ NOT NULL,           -- encounter start: condition present during the stay
    recorded_at      TIMESTAMPTZ NOT NULL,           -- encounter end: MIMIC codes are assigned at discharge
    source_dataset   TEXT NOT NULL DEFAULT 'mimic_iv_demo_fhir'
);
CREATE INDEX ON loom.diagnoses (patient_id, recorded_at);

CREATE TABLE loom.observations (
    obs_id           TEXT PRIMARY KEY,
    patient_id       TEXT NOT NULL REFERENCES loom.patients(patient_id),
    encounter_id     TEXT REFERENCES loom.encounters(encounter_id),
    origin           TEXT NOT NULL,                  -- lab | chart | ed_vital
    code             TEXT NOT NULL,
    display          TEXT,
    value_num        DOUBLE PRECISION,
    value_text       TEXT,
    unit             TEXT,
    ref_low          DOUBLE PRECISION,
    ref_high         DOUBLE PRECISION,
    is_abnormal      BOOLEAN,
    event_time       TIMESTAMPTZ NOT NULL,           -- MIMIC charttime
    recorded_at      TIMESTAMPTZ NOT NULL,           -- MIMIC storetime
    recording_lag_min DOUBLE PRECISION GENERATED ALWAYS AS (EXTRACT(EPOCH FROM (recorded_at - event_time)) / 60.0) STORED,
    source_dataset   TEXT NOT NULL DEFAULT 'mimic_iv_demo_fhir'
);
CREATE INDEX ON loom.observations (patient_id, recorded_at);
CREATE INDEX ON loom.observations (encounter_id);

CREATE TABLE loom.medications (
    med_id           TEXT PRIMARY KEY,
    patient_id       TEXT NOT NULL REFERENCES loom.patients(patient_id),
    encounter_id     TEXT REFERENCES loom.encounters(encounter_id),
    medication_name  TEXT,
    route            TEXT,
    drug_class       TEXT,                           -- psychotropic class, NULL otherwise
    event_time       TIMESTAMPTZ NOT NULL,           -- planned start of administration
    recorded_at      TIMESTAMPTZ NOT NULL,           -- order authored
    source_dataset   TEXT NOT NULL DEFAULT 'mimic_iv_demo_fhir'
);
CREATE INDEX ON loom.medications (patient_id, recorded_at);

CREATE TABLE loom.source_documents (
    document_id         TEXT PRIMARY KEY,
    patient_id          TEXT NOT NULL REFERENCES loom.patients(patient_id),
    encounter_id        TEXT REFERENCES loom.encounters(encounter_id),
    document_type       TEXT NOT NULL CHECK (document_type IN
                         ('psychiatric_note','clinical_note','patient_statement','ai_summary','addendum_correction')),
    title               TEXT NOT NULL,
    author_id           TEXT NOT NULL REFERENCES loom.clinicians(user_id),
    author_actor_type   TEXT NOT NULL,
    event_time          TIMESTAMPTZ NOT NULL,        -- the moment the document describes
    recorded_at         TIMESTAMPTZ NOT NULL,        -- when it was signed into the record
    content_text        TEXT NOT NULL,
    content_sha256      CHAR(64) NOT NULL,
    source_dataset      TEXT NOT NULL,               -- mtsamples | counsel_chat | raha_build
    source_ref          TEXT,                        -- row id in the source dataset
    link_rule           TEXT                         -- why this text was attached to this patient
);
CREATE INDEX ON loom.source_documents (patient_id, recorded_at);

CREATE TABLE loom.assessments (
    assessment_id     TEXT PRIMARY KEY,
    patient_id        TEXT NOT NULL REFERENCES loom.patients(patient_id),
    encounter_id      TEXT REFERENCES loom.encounters(encounter_id),
    instrument        TEXT NOT NULL CHECK (instrument IN ('PHQ-9','GAD-7')),
    item_scores       SMALLINT[] NOT NULL,
    total_score       SMALLINT NOT NULL,
    severity_band     TEXT NOT NULL,
    item9_positive    BOOLEAN,                        -- PHQ-9 only: thoughts of self-harm
    administered_at   TIMESTAMPTZ NOT NULL,           -- event time
    recorded_at       TIMESTAMPTZ NOT NULL,
    donor_seqn        INT,                            -- NHANES respondent, when linked
    source_dataset    TEXT NOT NULL,                  -- nhanes_2017_2018 | raha_build
    link_rule         TEXT NOT NULL
);
CREATE INDEX ON loom.assessments (patient_id, recorded_at);

CREATE TABLE loom.evidence_records (
    evidence_id           TEXT PRIMARY KEY,
    patient_id            TEXT NOT NULL REFERENCES loom.patients(patient_id),
    document_id           TEXT NOT NULL REFERENCES loom.source_documents(document_id),
    sentence_index        INT NOT NULL,
    span_start            INT NOT NULL,
    span_end              INT NOT NULL CHECK (span_end > span_start),
    evidence_text         TEXT NOT NULL,
    concept_code          TEXT NOT NULL,
    assertion_status      TEXT NOT NULL CHECK (assertion_status IN ('present','negated','possible','historical')),
    attributed_to         TEXT NOT NULL CHECK (attributed_to IN
                           ('clinician_observed','patient_reported','family_reported','ai_generated')),
    event_time            TIMESTAMPTZ NOT NULL,
    recorded_at           TIMESTAMPTZ NOT NULL,
    extraction_method     TEXT NOT NULL,
    confidence            NUMERIC(4,3) NOT NULL
);
CREATE INDEX ON loom.evidence_records (patient_id, recorded_at);
CREATE INDEX ON loom.evidence_records (concept_code);

-- Prediction targets: real outcomes from MIMIC and eICU, never filled.
CREATE TABLE loom.outcomes (
    encounter_id       TEXT PRIMARY KEY REFERENCES loom.encounters(encounter_id),
    patient_id         TEXT NOT NULL REFERENCES loom.patients(patient_id),
    admit_time         TIMESTAMPTZ NOT NULL,
    index_time         TIMESTAMPTZ NOT NULL,          -- admission + 24 h, or discharge if sooner
    discharge_time     TIMESTAMPTZ NOT NULL,
    cohort             TEXT NOT NULL,                 -- mimic | eicu (each cohort has its own outcome)
    outcome_definition TEXT NOT NULL,
    label              BOOLEAN NOT NULL,
    outcome_type       TEXT,                          -- readmission | ed_return | death | in_hospital_death
    outcome_time       TIMESTAMPTZ
);

-- Append-only guard: corrections are new rows plus a Yggdrasil link, never edits.
CREATE OR REPLACE FUNCTION loom.reject_change() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '% is append-only: add a correction instead of editing', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER source_documents_append_only BEFORE UPDATE OR DELETE ON loom.source_documents
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();
CREATE TRIGGER assessments_append_only BEFORE UPDATE OR DELETE ON loom.assessments
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();
CREATE TRIGGER evidence_append_only BEFORE UPDATE OR DELETE ON loom.evidence_records
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();
