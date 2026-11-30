"""Database tests for the RAHA claims. Run after the build:  python -m pytest database/tests -v

Each test restores the database to its prior state (transactions are rolled back).
"""
import os

import psycopg2
import pytest


@pytest.fixture()
def cur():
    conn = psycopg2.connect(dbname=os.environ.get("PGDATABASE", "raha"))
    c = conn.cursor()
    yield c
    conn.rollback()
    conn.close()


def one(cur, sql, args=None):
    cur.execute(sql, args)
    return cur.fetchone()


def test_sourced_counts_match_staging(cur):
    """Sourced tables hold every staged MIMIC and eICU row: nothing silently dropped."""
    assert one(cur, "SELECT count(*) FROM loom.patients WHERE source_dataset = 'mimic_iv_demo_fhir'")[0] == one(cur, "SELECT count(*) FROM staging.mimic_patient")[0] == 100
    assert one(cur, "SELECT count(*) FROM loom.patients WHERE source_dataset = 'eicu_crd_demo'")[0] == one(cur, "SELECT count(DISTINCT uniquepid) FROM staging.eicu_patient")[0]
    assert one(cur, "SELECT count(*) FROM loom.patients")[0] >= 313
    assert one(cur, "SELECT count(*) FROM loom.encounters WHERE source_dataset = 'mimic_iv_demo_fhir'")[0] == one(cur, "SELECT count(*) FROM staging.mimic_encounter")[0]
    assert one(cur, "SELECT count(*) FROM loom.encounters WHERE origin = 'icu' AND source_dataset = 'eicu_crd_demo'")[0] == one(cur, "SELECT count(*) FROM staging.eicu_patient")[0]
    assert one(cur, "SELECT count(*) FROM loom.observations WHERE source_dataset = 'mimic_iv_demo_fhir'")[0] == one(cur, "SELECT count(*) FROM staging.mimic_observation WHERE effective_time IS NOT NULL")[0]
    assert one(cur, "SELECT count(*) FROM loom.observations WHERE source_dataset = 'eicu_crd_demo'")[0] == one(cur, "SELECT (SELECT count(*) FROM staging.eicu_lab) + (SELECT count(*) FROM staging.eicu_vital)")[0]
    assert one(cur, "SELECT count(*) FROM loom.diagnoses WHERE source_dataset = 'eicu_crd_demo'")[0] == one(cur, "SELECT count(*) FROM staging.eicu_diagnosis")[0]


def test_as_of_never_returns_future_rows(cur):
    """For every patient at 20 dates, the as-of record contains nothing recorded after that date."""
    leaked = one(cur, """
        WITH pts AS (SELECT patient_id, min(recorded_at) lo, max(recorded_at) hi FROM loom.all_facts GROUP BY 1),
             dates AS (SELECT patient_id, lo + (hi - lo) * (g / 20.0) AS ts FROM pts, generate_series(0, 19) g)
        SELECT count(*) FROM dates d CROSS JOIN LATERAL loom.record_as_of(d.patient_id, d.ts) f WHERE f.recorded_at > d.ts""")[0]
    assert leaked == 0


def test_event_time_shortcut_does_leak(cur):
    """Control: filtering by event time instead lets in facts recorded later (proves the test above can fail)."""
    leaked = one(cur, """SELECT count(*) FROM loom.outcomes o
                         CROSS JOIN LATERAL loom.record_by_event_time(o.patient_id, o.index_time) f
                         WHERE f.recorded_at > o.index_time""")[0]
    assert leaked > 0


def test_rebuild_matches_every_checkpoint(cur):
    total, exact = one(cur, "SELECT count(*), count(*) FILTER (WHERE exact_match) FROM svault.verify_checkpoints()")
    assert total >= 400 and exact == total


def test_correction_adds_rows_and_keeps_original(cur):
    before = one(cur, "SELECT count(*) FROM loom.evidence_records")[0]
    cur.execute("SET raha.actor = 'test:clinician'")
    cur.execute("""INSERT INTO loom.source_documents (document_id, patient_id, encounter_id, document_type, title, author_id,
                   author_actor_type, event_time, recorded_at, content_text, content_sha256, source_dataset)
                   SELECT 'DTEST', patient_id, encounter_id, 'addendum_correction', 'test addendum', 'C01', 'clinician',
                          event_time, now(), 'Test correction', svault.sha256_hex('Test correction'), 'raha_build'
                     FROM loom.source_documents WHERE document_id = 'D00003'""")
    cur.execute("""INSERT INTO loom.evidence_records SELECT 'EVTEST', patient_id, 'DTEST', 0, 0, 5, evidence_text, concept_code,
                   assertion_status, 'family_reported', event_time, now(), 'test', 0.9
                   FROM loom.evidence_records WHERE document_id = 'D00003' LIMIT 1""")
    assert one(cur, "SELECT count(*) FROM loom.evidence_records")[0] == before + 1
    assert one(cur, "SELECT count(*) FROM loom.evidence_records WHERE document_id = 'D00003'")[0] >= 1


@pytest.mark.parametrize("sql", [
    "UPDATE loom.source_documents SET content_text = 'edited' WHERE document_id = 'D00001'",
    "DELETE FROM loom.evidence_records WHERE evidence_id = 'EV000001'",
    "UPDATE ygg.relationships SET relationship_type = 'supports' WHERE relationship_id = 'R000001'",
    "UPDATE svault.audit_events SET action = 'X' WHERE audit_id = 1",
    "DELETE FROM svault.audit_events WHERE audit_id = 1",
    "TRUNCATE svault.audit_events CASCADE",
])
def test_history_cannot_be_edited(cur, sql):
    with pytest.raises(psycopg2.errors.RaiseException):
        cur.execute(sql)


def test_audit_chain_is_valid(cur):
    events, broken, valid = one(cur, "SELECT events, broken_entries, chain_valid FROM svault.chain_status()")
    assert events > 1000 and broken == 0 and valid


def test_tampering_with_audit_entry_is_detected(cur):
    """Bypass the append-only trigger (as a superuser could) and change one old entry: verify_chain must name it."""
    cur.execute("ALTER TABLE svault.audit_events DISABLE TRIGGER audit_events_append_only")
    cur.execute("UPDATE svault.audit_events SET details = details || '{\"tampered\": true}' WHERE audit_id = 500")
    cur.execute("SELECT audit_id, problem FROM svault.verify_chain()")
    rows = cur.fetchall()
    assert rows and rows[0][0] == 500


def test_tampering_with_document_is_detected(cur):
    cur.execute("ALTER TABLE loom.source_documents DISABLE TRIGGER source_documents_append_only")
    cur.execute("UPDATE loom.source_documents SET content_text = content_text || ' (altered)' WHERE document_id = 'D00010'")
    cur.execute("SELECT document_id FROM svault.verify_documents()")
    assert [r[0] for r in cur.fetchall()] == ["D00010"]


def test_every_column_has_provenance(cur):
    missing = one(cur, """SELECT count(*) FROM information_schema.columns c
                          WHERE c.table_schema IN ('loom','ygg','svault')
                            AND c.table_name IN (SELECT table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE'
                                                 AND table_schema IN ('loom','ygg','svault'))
                            AND NOT EXISTS (SELECT 1 FROM meta.data_dictionary d WHERE d.table_schema = c.table_schema
                                            AND d.table_name = c.table_name AND d.column_name = c.column_name)""")[0]
    assert missing == 0


def test_outcomes_are_never_filled(cur):
    """Outcome labels come only from MIMIC encounters and death dates, and from the eICU hospital discharge status."""
    assert one(cur, "SELECT kind FROM meta.data_dictionary WHERE table_name = 'outcomes' AND column_name = 'label'")[0] == "derived"
    mismatched = one(cur, """SELECT count(*) FROM loom.outcomes o WHERE o.cohort = 'mimic' AND o.label <> (
        EXISTS (SELECT 1 FROM loom.encounters e WHERE e.patient_id = o.patient_id AND e.origin IN ('hosp','ed')
                AND e.start_time > o.discharge_time AND e.start_time <= o.discharge_time + interval '30 days'
                AND COALESCE(e.part_of, '') <> o.encounter_id)
        OR EXISTS (SELECT 1 FROM loom.patients p WHERE p.patient_id = o.patient_id AND p.deceased_date >= o.discharge_time::date
                AND p.deceased_date <= (o.discharge_time + interval '30 days')::date))""")[0]
    assert mismatched == 0
    mismatched = one(cur, """SELECT count(*) FROM loom.outcomes o
        JOIN (SELECT DISTINCT 'EH' || patienthealthsystemstayid AS encounter_id, hospitaldischargestatus FROM staging.eicu_patient) s
          USING (encounter_id)
        WHERE o.cohort = 'eicu' AND o.label <> (s.hospitaldischargestatus = 'Expired')""")[0]
    assert mismatched == 0
    assert one(cur, "SELECT count(*) FROM loom.outcomes WHERE cohort = 'eicu'")[0] > 1000


def test_linked_phq9_matches_nhanes_donor(cur):
    """Every linked PHQ-9 equals the published answers of its NHANES respondent."""
    bad = one(cur, """SELECT count(*) FROM loom.assessments a JOIN staging.nhanes_dpq d ON d.seqn = a.donor_seqn
                      WHERE a.instrument = 'PHQ-9'
                        AND a.item_scores <> ARRAY[d.dpq010,d.dpq020,d.dpq030,d.dpq040,d.dpq050,d.dpq060,d.dpq070,d.dpq080,d.dpq090]::smallint[]""")[0]
    assert bad == 0
    assert one(cur, "SELECT count(*) FROM loom.assessments WHERE instrument = 'PHQ-9' AND donor_seqn IS NULL")[0] == 0


def test_linked_text_is_unchanged(cur):
    bad = one(cur, """SELECT count(*) FROM loom.source_documents d JOIN staging.mtsamples m ON m.sample_idx::text = d.source_ref
                      WHERE d.source_dataset = 'mtsamples' AND d.content_text <> btrim(m.transcription)""")[0]
    assert bad == 0
