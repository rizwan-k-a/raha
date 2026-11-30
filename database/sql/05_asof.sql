-- As-of queries: the record exactly as the system knew it at a moment in time.
-- These functions are the only path from the database to model features.

-- One flat view of every fact, with both times. Used by the as-of functions and the reports.
CREATE OR REPLACE VIEW loom.all_facts AS
    SELECT patient_id, 'diagnosis'::text AS fact_type, diagnosis_id AS fact_id, encounter_id,
           code_system || ':' || code AS code, display AS label, NULL::double precision AS value_num,
           event_time, recorded_at, source_dataset
      FROM loom.diagnoses
    UNION ALL
    SELECT patient_id, 'observation', obs_id, encounter_id, code, display, value_num,
           event_time, recorded_at, source_dataset
      FROM loom.observations
    UNION ALL
    SELECT patient_id, 'medication', med_id, encounter_id, COALESCE(drug_class, 'other'), medication_name, NULL,
           event_time, recorded_at, source_dataset
      FROM loom.medications
    UNION ALL
    SELECT patient_id, 'document', document_id, encounter_id, document_type, title, NULL,
           event_time, recorded_at, source_dataset
      FROM loom.source_documents
    UNION ALL
    SELECT patient_id, 'assessment', assessment_id, encounter_id, instrument, severity_band, total_score,
           administered_at, recorded_at, source_dataset
      FROM loom.assessments
    UNION ALL
    SELECT patient_id, 'evidence', evidence_id, NULL, concept_code, assertion_status || ' / ' || attributed_to, NULL,
           event_time, recorded_at, 'derived'
      FROM loom.evidence_records
    UNION ALL
    SELECT patient_id, 'relationship', relationship_id, NULL, relationship_type, source_id || ' -> ' || target_id, NULL,
           recorded_at, recorded_at, 'derived'
      FROM ygg.relationships;

-- Everything recorded for a patient on or before p_as_of.
CREATE OR REPLACE FUNCTION loom.record_as_of(p_patient TEXT, p_as_of TIMESTAMPTZ)
RETURNS SETOF loom.all_facts AS $$
    SELECT * FROM loom.all_facts
     WHERE patient_id = p_patient AND recorded_at <= p_as_of
     ORDER BY recorded_at, fact_type, fact_id;
$$ LANGUAGE sql STABLE;

-- The same filter written the common, wrong way: by when things happened, not when they were known.
CREATE OR REPLACE FUNCTION loom.record_by_event_time(p_patient TEXT, p_as_of TIMESTAMPTZ)
RETURNS SETOF loom.all_facts AS $$
    SELECT * FROM loom.all_facts
     WHERE patient_id = p_patient AND event_time <= p_as_of
     ORDER BY recorded_at, fact_type, fact_id;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION loom.evidence_as_of(p_patient TEXT, p_as_of TIMESTAMPTZ)
RETURNS SETOF loom.evidence_records AS $$
    SELECT * FROM loom.evidence_records
     WHERE patient_id = p_patient AND recorded_at <= p_as_of
     ORDER BY recorded_at, evidence_id;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION loom.observations_as_of(p_patient TEXT, p_as_of TIMESTAMPTZ)
RETURNS SETOF loom.observations AS $$
    SELECT * FROM loom.observations
     WHERE patient_id = p_patient AND recorded_at <= p_as_of
     ORDER BY recorded_at, obs_id;
$$ LANGUAGE sql STABLE;

-- A fingerprint of the as-of record: same facts, same order -> same digest.
CREATE OR REPLACE FUNCTION loom.record_digest(p_patient TEXT, p_as_of TIMESTAMPTZ)
RETURNS TABLE (fact_count INT, digest CHAR(64)) AS $$
    SELECT count(*)::int,
           svault.sha256_hex(COALESCE(string_agg(fact_type || ':' || fact_id || '@' ||
               to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' ORDER BY recorded_at, fact_type, fact_id), ''))
      FROM loom.record_as_of(p_patient, p_as_of);
$$ LANGUAGE sql STABLE;

-- Re-run every stored checkpoint and compare with the digest taken at build time.
CREATE OR REPLACE FUNCTION svault.verify_checkpoints()
RETURNS TABLE (patient_id TEXT, as_of TIMESTAMPTZ, stored_count INT, rebuilt_count INT, exact_match BOOLEAN) AS $$
    SELECT c.patient_id, c.as_of, c.fact_count, d.fact_count, c.digest = d.digest
      FROM svault.asof_checkpoints c
      CROSS JOIN LATERAL loom.record_digest(c.patient_id, c.as_of) d;
$$ LANGUAGE sql STABLE;
