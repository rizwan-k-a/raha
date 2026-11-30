-- Reporting views: flat, named for Power BI and the API. Read-only.

CREATE OR REPLACE VIEW rpt.dim_patient AS
SELECT p.patient_id, p.source_dataset, p.hospital_id, p.sex, p.race, p.ethnicity, p.marital_status,
       (EXTRACT(YEAR FROM p.first_seen_at) - p.birth_year)::int AS age_at_first_visit,
       p.deceased_date IS NOT NULL AS deceased,
       g.groups AS psych_groups,
       g.groups IS NOT NULL AS has_psych_diagnosis,
       (SELECT count(*) FROM loom.encounters e WHERE e.patient_id = p.patient_id AND e.origin = 'hosp') AS hospital_stays
  FROM loom.patients p
  LEFT JOIN (SELECT patient_id, string_agg(DISTINCT psych_group, ', ' ORDER BY psych_group) AS groups
               FROM loom.diagnoses WHERE psych_group IS NOT NULL GROUP BY 1) g USING (patient_id);

CREATE OR REPLACE VIEW rpt.fact_stay AS
SELECT e.encounter_id, e.patient_id, e.class_code, e.service, e.start_time, e.end_time,
       round((EXTRACT(EPOCH FROM (e.end_time - e.start_time)) / 3600)::numeric, 1) AS length_of_stay_hours,
       e.discharge_disposition, o.index_time, o.cohort, o.outcome_definition, o.label, o.outcome_type, o.outcome_time,
       EXISTS (SELECT 1 FROM loom.diagnoses d WHERE d.encounter_id = e.encounter_id AND d.psych_group IS NOT NULL) AS psych_diagnosis_this_stay
  FROM loom.encounters e LEFT JOIN loom.outcomes o USING (encounter_id)
 WHERE e.origin = 'hosp';

CREATE OR REPLACE VIEW rpt.fact_diagnosis AS
SELECT diagnosis_id, patient_id, encounter_id, code_system, code, display,
       COALESCE(psych_group, 'not psychiatric') AS psych_group, event_time, recorded_at,
       round((EXTRACT(EPOCH FROM (recorded_at - event_time)) / 3600)::numeric, 1) AS hours_until_recorded
  FROM loom.diagnoses;

CREATE OR REPLACE VIEW rpt.recording_lag AS
SELECT source_dataset, origin, display AS test_name, count(*) AS results,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY recording_lag_min)::numeric, 1) AS median_lag_min,
       round(percentile_cont(0.9) WITHIN GROUP (ORDER BY recording_lag_min)::numeric, 1) AS p90_lag_min,
       round(100.0 * avg((recording_lag_min > 60)::int), 1) AS pct_over_1_hour,
       round(100.0 * avg((recording_lag_min > 1440)::int), 2) AS pct_over_1_day
  FROM loom.observations WHERE origin IN ('lab', 'chart')
 GROUP BY 1, 2, 3 HAVING count(*) >= 50;

CREATE OR REPLACE VIEW rpt.recording_lag_buckets AS
SELECT source_dataset, origin,
       CASE WHEN recording_lag_min < 15 THEN '1. under 15 min' WHEN recording_lag_min < 60 THEN '2. 15-60 min'
            WHEN recording_lag_min < 240 THEN '3. 1-4 h' WHEN recording_lag_min < 1440 THEN '4. 4-24 h'
            ELSE '5. over 24 h' END AS lag_bucket,
       count(*) AS results
  FROM loom.observations WHERE origin IN ('lab', 'chart')
 GROUP BY 1, 2, 3;

CREATE OR REPLACE VIEW rpt.fact_assessment AS
SELECT assessment_id, patient_id, encounter_id, instrument, total_score, severity_band, item9_positive,
       administered_at, recorded_at, donor_seqn, source_dataset,
       CASE source_dataset WHEN 'nhanes_2017_2018' THEN 'linked' ELSE 'filled' END AS provenance
  FROM loom.assessments;

CREATE OR REPLACE VIEW rpt.fact_document AS
SELECT document_id, patient_id, encounter_id, document_type, title, author_id, author_actor_type,
       event_time, recorded_at,
       round((EXTRACT(EPOCH FROM (recorded_at - event_time)) / 3600)::numeric, 1) AS hours_until_signed,
       length(content_text) AS characters, source_dataset,
       CASE source_dataset WHEN 'raha_build' THEN 'filled' ELSE 'linked' END AS provenance
  FROM loom.source_documents;

CREATE OR REPLACE VIEW rpt.fact_evidence AS
SELECT e.evidence_id, e.patient_id, e.document_id, d.document_type, e.concept_code, e.assertion_status,
       e.attributed_to, d.author_actor_type AS document_author_type, e.recorded_at, e.extraction_method
  FROM loom.evidence_records e JOIN loom.source_documents d USING (document_id);

CREATE OR REPLACE VIEW rpt.fact_relationship AS
SELECT relationship_id, patient_id, source_kind, source_id, target_kind, target_id, relationship_type,
       recorded_at, created_by, rule
  FROM ygg.relationships;

-- One row per table and provenance kind: how much of the database is sourced, linked, derived or filled.
CREATE OR REPLACE VIEW rpt.provenance_rows AS
SELECT 'loom.patients' AS table_name, 'sourced' AS provenance, count(*) AS rows_count FROM loom.patients
UNION ALL SELECT 'loom.encounters', 'sourced', count(*) FROM loom.encounters
UNION ALL SELECT 'loom.diagnoses', 'sourced', count(*) FROM loom.diagnoses
UNION ALL SELECT 'loom.observations', 'sourced', count(*) FROM loom.observations
UNION ALL SELECT 'loom.medications', 'sourced', count(*) FROM loom.medications
UNION ALL SELECT 'loom.source_documents', CASE source_dataset WHEN 'raha_build' THEN 'filled' ELSE 'linked' END, count(*)
            FROM loom.source_documents GROUP BY 2
UNION ALL SELECT 'loom.assessments', CASE source_dataset WHEN 'raha_build' THEN 'filled' ELSE 'linked' END, count(*)
            FROM loom.assessments GROUP BY 2
UNION ALL SELECT 'loom.evidence_records', 'derived', count(*) FROM loom.evidence_records
UNION ALL SELECT 'loom.outcomes', 'derived', count(*) FROM loom.outcomes
UNION ALL SELECT 'ygg.relationships', 'derived', count(*) FROM ygg.relationships;

CREATE OR REPLACE VIEW rpt.data_dictionary AS SELECT * FROM meta.data_dictionary;
CREATE OR REPLACE VIEW rpt.sources AS SELECT * FROM meta.sources;

CREATE OR REPLACE VIEW rpt.integrity_status AS
SELECT now() AS checked_at,
       s.events AS audit_events, s.chain_valid, s.broken_entries, s.head_hash,
       (SELECT count(*) FROM svault.verify_documents()) AS documents_with_hash_mismatch,
       (SELECT count(*) FROM svault.asof_checkpoints) AS checkpoints,
       (SELECT count(*) FILTER (WHERE exact_match) FROM svault.verify_checkpoints()) AS checkpoints_exact
  FROM svault.chain_status() s;

-- Every fact with both times, for the patient timeline page (filter by patient in the report).
CREATE OR REPLACE VIEW rpt.patient_timeline AS
SELECT patient_id, fact_type, fact_id, encounter_id, code, label, value_num, event_time, recorded_at,
       round((EXTRACT(EPOCH FROM (recorded_at - event_time)) / 3600)::numeric, 2) AS hours_until_recorded,
       source_dataset
  FROM loom.all_facts
 WHERE fact_type <> 'observation' OR code IN ('50912','50971','50983','51222','51301','220045','220179','220277');
