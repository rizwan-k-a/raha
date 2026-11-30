-- RAHA sample queries. Run in psql, pgAdmin or DBeaver against the raha database.
-- Each one demonstrates one claim of the architecture on the loaded data.

-- 1. What is in the database, and where did it come from?
SELECT * FROM rpt.provenance_rows ORDER BY table_name, provenance;
SELECT source_id, title, licence, rows_loaded FROM meta.sources ORDER BY source_id;
SELECT kind, count(*) AS columns FROM meta.data_dictionary GROUP BY kind ORDER BY kind;

-- 2. Real recording delays in MIMIC: lab results are stored a median of about an hour after the sample.
SELECT * FROM rpt.recording_lag ORDER BY results DESC LIMIT 15;

-- 3. Pick a psychiatric patient with several stays.
SELECT patient_id, psych_groups, hospital_stays FROM rpt.dim_patient
 WHERE has_psych_diagnosis ORDER BY hospital_stays DESC LIMIT 10;

-- 4. Temporal Loom: the same patient on the same date, two ways.
--    Replace P10000032 and the timestamp with any patient and date from query 3.
WITH t AS (SELECT 'P10000032'::text AS pid, (SELECT index_time FROM loom.outcomes WHERE patient_id = 'P10000032' ORDER BY admit_time LIMIT 1) AS ts)
SELECT 'as-of (recorded by then)' AS view_kind, fact_type, count(*) FROM t, loom.record_as_of(t.pid, t.ts) GROUP BY fact_type
UNION ALL
SELECT 'by event time (shortcut)', fact_type, count(*) FROM t, loom.record_by_event_time(t.pid, t.ts) GROUP BY fact_type
ORDER BY 2, 1;

-- 5. Facts the shortcut would show that were not yet written down at that moment.
WITH t AS (SELECT patient_id AS pid, index_time AS ts FROM loom.outcomes WHERE patient_id = 'P10000032' ORDER BY admit_time LIMIT 1)
SELECT f.fact_type, f.label, f.event_time, f.recorded_at, f.recorded_at - t.ts AS known_this_much_later
  FROM t, loom.record_by_event_time(t.pid, t.ts) f
 WHERE f.recorded_at > t.ts
 ORDER BY f.recorded_at LIMIT 20;

-- 6. Diagnoses are coded at discharge: how long after admission they become visible.
SELECT psych_group, count(*), round(avg(hours_until_recorded), 1) AS avg_hours_after_admission
  FROM rpt.fact_diagnosis GROUP BY 1 ORDER BY 2 DESC;

-- 7. Yggdrasil: every link touching one patient, by type.
SELECT relationship_type, rule, count(*) FROM ygg.relationships WHERE patient_id = 'P10000032' GROUP BY 1, 2;

-- 8. Contradictions that need review: PHQ-9 item 9 positive but a note says no suicidal ideation.
SELECT r.patient_id, a.total_score AS phq9, a.administered_at, e.evidence_text
  FROM ygg.relationships r
  JOIN loom.assessments a ON a.assessment_id = r.source_id
  JOIN loom.evidence_records e ON e.evidence_id = r.target_id
 WHERE r.relationship_type = 'contradicts' AND r.source_kind = 'assessment'
 LIMIT 10;

-- 9. A correction never overwrites: the original statement and its correction side by side.
SELECT orig.evidence_id AS original, orig.attributed_to AS originally_attributed_to, orig.recorded_at AS original_recorded,
       corr.evidence_id AS correction, corr.attributed_to AS corrected_to, corr.recorded_at AS corrected_at,
       left(orig.evidence_text, 100) AS statement
  FROM ygg.relationships r
  JOIN loom.evidence_records corr ON corr.evidence_id = r.source_id
  JOIN loom.evidence_records orig ON orig.evidence_id = r.target_id
 WHERE r.relationship_type = 'corrects' LIMIT 10;

-- 10. Try to edit history (both fail by design):
-- UPDATE loom.source_documents SET content_text = 'edited' WHERE document_id = 'D00001';
-- DELETE FROM svault.audit_events WHERE audit_id = 1;

-- 11. Sovereign Vault: is the audit chain intact? Do stored documents still match their hashes?
SELECT * FROM rpt.integrity_status;
SELECT * FROM svault.verify_chain();          -- empty result = no broken link
SELECT * FROM svault.verify_documents();      -- empty result = no altered document

-- 12. Exact reconstruction: re-run every as-of checkpoint saved at build time.
SELECT count(*) AS checkpoints, count(*) FILTER (WHERE exact_match) AS exact FROM svault.verify_checkpoints();

-- 13. Leakage experiment (after running etl/evaluate.py).
SELECT * FROM rpt.model_design;
SELECT model, feature_condition, scored_on, metric, round(value::numeric, 3) AS value,
       round(ci95_low::numeric, 3) AS ci_low, round(ci95_high::numeric, 3) AS ci_high
  FROM rpt.model_results WHERE metric IN ('auroc', 'auroc_validation_minus_deployment', 'brier')
 ORDER BY model, feature_condition, scored_on, metric;
SELECT * FROM rpt.leakage_audit ORDER BY feature_condition, fact_type;
