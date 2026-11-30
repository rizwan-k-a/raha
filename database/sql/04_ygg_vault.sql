-- Yggdrasil: typed links between statements, documents, scores and diagnoses.
CREATE TABLE ygg.relationships (
    relationship_id    TEXT PRIMARY KEY,
    patient_id         TEXT NOT NULL REFERENCES loom.patients(patient_id),
    source_kind        TEXT NOT NULL,   -- document | evidence | assessment | diagnosis
    source_id          TEXT NOT NULL,
    target_kind        TEXT NOT NULL,
    target_id          TEXT NOT NULL,
    relationship_type  TEXT NOT NULL CHECK (relationship_type IN
                        ('supports','contradicts','corrects','supersedes','derived_from','refers_to')),
    recorded_at        TIMESTAMPTZ NOT NULL,     -- the link exists from this moment
    created_by         TEXT NOT NULL REFERENCES loom.clinicians(user_id),
    rule               TEXT NOT NULL,            -- the rule that created the link
    note               TEXT
);
CREATE INDEX ON ygg.relationships (patient_id, recorded_at);
CREATE INDEX ON ygg.relationships (source_id);
CREATE INDEX ON ygg.relationships (target_id);

CREATE TRIGGER relationships_append_only BEFORE UPDATE OR DELETE ON ygg.relationships
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();

-- Sovereign Vault: append-only audit log where each entry carries the hash of the one before it.
CREATE TABLE svault.audit_events (
    audit_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    actor_id        TEXT NOT NULL,
    action          TEXT NOT NULL,
    resource_type   TEXT NOT NULL,
    resource_id     TEXT NOT NULL,
    details         JSONB NOT NULL DEFAULT '{}'::jsonb,
    previous_hash   CHAR(64) NOT NULL,
    current_hash    CHAR(64) NOT NULL UNIQUE
);

-- The exact text that is hashed for one event. Kept in one place so verify uses the same rule.
CREATE OR REPLACE FUNCTION svault.event_payload(
    p_prev TEXT, p_id BIGINT, p_at TIMESTAMPTZ, p_actor TEXT, p_action TEXT,
    p_rtype TEXT, p_rid TEXT, p_details JSONB) RETURNS TEXT AS $$
    SELECT concat_ws('|', p_prev, p_id::text,
                     to_char(p_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
                     p_actor, p_action, p_rtype, p_rid, p_details::text);
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION svault.sha256_hex(p TEXT) RETURNS CHAR(64) AS $$
    SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex');
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION svault.chain_before_insert() RETURNS trigger AS $$
DECLARE prev TEXT;
BEGIN
    PERFORM pg_advisory_xact_lock(424242);   -- one writer at a time keeps the chain linear
    SELECT current_hash INTO prev FROM svault.audit_events ORDER BY audit_id DESC LIMIT 1;
    NEW.previous_hash := COALESCE(prev, repeat('0', 64));
    NEW.current_hash  := svault.sha256_hex(svault.event_payload(NEW.previous_hash, NEW.audit_id, NEW.occurred_at,
                           NEW.actor_id, NEW.action, NEW.resource_type, NEW.resource_id, NEW.details));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_chain BEFORE INSERT ON svault.audit_events
    FOR EACH ROW EXECUTE FUNCTION svault.chain_before_insert();

CREATE OR REPLACE FUNCTION svault.reject_audit_change() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'svault.audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON svault.audit_events
    FOR EACH ROW EXECUTE FUNCTION svault.reject_audit_change();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON svault.audit_events
    FOR EACH STATEMENT EXECUTE FUNCTION svault.reject_audit_change();

CREATE OR REPLACE FUNCTION svault.record_event(p_actor TEXT, p_action TEXT, p_rtype TEXT, p_rid TEXT, p_details JSONB)
RETURNS BIGINT AS $$
    INSERT INTO svault.audit_events (actor_id, action, resource_type, resource_id, details)
    VALUES (p_actor, p_action, p_rtype, p_rid, COALESCE(p_details, '{}'::jsonb))
    RETURNING audit_id;
$$ LANGUAGE sql;

-- Row-level audit for clinical statements: every new document, score, evidence row and link is logged.
CREATE OR REPLACE FUNCTION svault.audit_row_insert() RETURNS trigger AS $$
DECLARE rid TEXT; det JSONB; j JSONB := to_jsonb(NEW);
BEGIN
    rid := j ->> TG_ARGV[0];
    det := jsonb_build_object('patient_id', j->>'patient_id', 'recorded_at', j->>'recorded_at');
    IF TG_TABLE_NAME = 'source_documents' THEN
        det := det || jsonb_build_object('content_sha256', j->>'content_sha256', 'document_type', j->>'document_type');
    END IF;
    PERFORM svault.record_event(
        COALESCE(current_setting('raha.actor', true), 'system:loader'),
        'INSERT', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, rid, det);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_documents AFTER INSERT ON loom.source_documents FOR EACH ROW EXECUTE FUNCTION svault.audit_row_insert('document_id');
CREATE TRIGGER audit_assessments AFTER INSERT ON loom.assessments FOR EACH ROW EXECUTE FUNCTION svault.audit_row_insert('assessment_id');
CREATE TRIGGER audit_evidence AFTER INSERT ON loom.evidence_records FOR EACH ROW EXECUTE FUNCTION svault.audit_row_insert('evidence_id');
CREATE TRIGGER audit_relationships AFTER INSERT ON ygg.relationships FOR EACH ROW EXECUTE FUNCTION svault.audit_row_insert('relationship_id');

-- Walk the chain and report every event whose stored hash no longer matches.
CREATE OR REPLACE FUNCTION svault.verify_chain()
RETURNS TABLE (audit_id BIGINT, problem TEXT, stored_hash TEXT, expected_hash TEXT) AS $$
DECLARE r RECORD; prev TEXT := repeat('0', 64); expect TEXT;
BEGIN
    FOR r IN SELECT * FROM svault.audit_events e ORDER BY e.audit_id LOOP
        IF r.previous_hash <> prev THEN
            audit_id := r.audit_id; problem := 'previous_hash does not match the prior entry';
            stored_hash := r.previous_hash; expected_hash := prev; RETURN NEXT;
        END IF;
        expect := svault.sha256_hex(svault.event_payload(r.previous_hash, r.audit_id, r.occurred_at,
                    r.actor_id, r.action, r.resource_type, r.resource_id, r.details));
        IF r.current_hash <> expect THEN
            audit_id := r.audit_id; problem := 'entry content changed after it was written';
            stored_hash := r.current_hash; expected_hash := expect; RETURN NEXT;
        END IF;
        prev := r.current_hash;
    END LOOP;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION svault.chain_status()
RETURNS TABLE (events BIGINT, broken_entries BIGINT, chain_valid BOOLEAN, head_hash TEXT) AS $$
    SELECT (SELECT count(*) FROM svault.audit_events),
           (SELECT count(*) FROM svault.verify_chain()),
           (SELECT count(*) = 0 FROM svault.verify_chain()),
           (SELECT current_hash FROM svault.audit_events ORDER BY audit_id DESC LIMIT 1);
$$ LANGUAGE sql STABLE;

-- Documents: recompute each text's SHA-256 and compare with the hash stored, and logged, at insert.
CREATE OR REPLACE FUNCTION svault.verify_documents()
RETURNS TABLE (document_id TEXT, stored_hash TEXT, actual_hash TEXT, logged_hash TEXT) AS $$
    SELECT d.document_id, d.content_sha256, svault.sha256_hex(d.content_text), a.details->>'content_sha256'
    FROM loom.source_documents d
    LEFT JOIN svault.audit_events a
           ON a.resource_type = 'loom.source_documents' AND a.resource_id = d.document_id AND a.action = 'INSERT'
    WHERE d.content_sha256 <> svault.sha256_hex(d.content_text)
       OR a.details->>'content_sha256' IS DISTINCT FROM d.content_sha256;
$$ LANGUAGE sql STABLE;

CREATE TABLE svault.integrity_manifests (
    manifest_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    scope             TEXT NOT NULL,
    row_count         BIGINT NOT NULL,
    digest            CHAR(64) NOT NULL,
    audit_head_id     BIGINT REFERENCES svault.audit_events(audit_id),
    audit_head_hash   CHAR(64)
);

-- Snapshots of the as-of record, taken at build time, used to prove later rebuilds are exact.
CREATE TABLE svault.asof_checkpoints (
    patient_id   TEXT NOT NULL REFERENCES loom.patients(patient_id),
    as_of        TIMESTAMPTZ NOT NULL,
    fact_count   INT NOT NULL,
    digest       CHAR(64) NOT NULL,
    taken_at     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (patient_id, as_of)
);
