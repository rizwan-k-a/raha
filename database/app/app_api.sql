-- RAHA web app layer (schema app + public RPC functions for the Supabase REST API).
-- Additive only: it reads the loom / ygg / svault / rpt layers and never alters them.
-- Writes from the web app are limited to: patient check-ins for authored (demo) patients, handovers and
-- handover acceptances. Every write goes through svault.record_event or the existing audit triggers,
-- so it lands in the same hash chain as everything else.
-- Apply after the database is built:  psql -f database/app/app_api.sql  (or: python database/app/apply_app_layer.py)

CREATE SCHEMA IF NOT EXISTS app;

-- Stays the app lists first: a curated slice of the locked test set plus every authored case.
CREATE TABLE IF NOT EXISTS app.showcase (
    encounter_id TEXT PRIMARY KEY REFERENCES loom.encounters(encounter_id),
    ord          INT  NOT NULL,
    note         TEXT
);

-- Authored demonstration patients: written by the project team, never used to train or test a model.
CREATE TABLE IF NOT EXISTS app.authored_profiles (
    patient_id    TEXT PRIMARY KEY REFERENCES loom.patients(patient_id),
    display_name  TEXT NOT NULL,     -- fictional
    city          TEXT NOT NULL,
    religion      TEXT NOT NULL,     -- as the person describes it; not linked to any clinical rule
    languages     TEXT NOT NULL,
    occupation    TEXT NOT NULL,
    summary       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app.handovers (
    handover_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    encounter_id  TEXT NOT NULL REFERENCES loom.encounters(encounter_id),
    patient_id    TEXT NOT NULL REFERENCES loom.patients(patient_id),
    as_of         TIMESTAMPTZ NOT NULL,          -- the record moment the note was built from
    from_actor    TEXT NOT NULL,
    to_actor      TEXT NOT NULL,
    summary       TEXT NOT NULL,
    body          TEXT NOT NULL,                 -- JSON text of the note, hashed as written
    body_sha256   CHAR(64) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS handovers_enc ON app.handovers (encounter_id, handover_id);

CREATE TABLE IF NOT EXISTS app.handover_acceptances (
    acceptance_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    handover_id   BIGINT NOT NULL UNIQUE REFERENCES app.handovers(handover_id),
    actor         TEXT NOT NULL,
    note          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Which svault audit entry sealed each handover and acceptance.
CREATE TABLE IF NOT EXISTS app.handover_audit (
    handover_id   BIGINT NOT NULL REFERENCES app.handovers(handover_id),
    kind          TEXT NOT NULL CHECK (kind IN ('HANDOVER','ACCEPTANCE')),
    audit_id      BIGINT NOT NULL UNIQUE REFERENCES svault.audit_events(audit_id),
    PRIMARY KEY (handover_id, kind)
);

CREATE OR REPLACE TRIGGER handovers_append_only BEFORE UPDATE OR DELETE ON app.handovers
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();
CREATE OR REPLACE TRIGGER acceptances_append_only BEFORE UPDATE OR DELETE ON app.handover_acceptances
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();

-- No direct table access from the web: schema app is not exposed, RLS is on with no policies; only the functions below.
ALTER TABLE app.showcase ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.authored_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.handover_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.handover_audit ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE TRIGGER handover_audit_append_only BEFORE UPDATE OR DELETE ON app.handover_audit
    FOR EACH ROW EXECUTE FUNCTION loom.reject_change();

-- ------------------------------------------------------------------ helpers
CREATE OR REPLACE FUNCTION app.ms(t TIMESTAMPTZ) RETURNS BIGINT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT (extract(epoch FROM t) * 1000)::bigint $$;

-- Window of a stay: real stays use loom.outcomes; authored stays use the encounter (open stays run to now).
CREATE OR REPLACE FUNCTION app.stay_window(p_enc TEXT)
RETURNS TABLE (patient_id TEXT, admit TIMESTAMPTZ, index_time TIMESTAMPTZ, discharge TIMESTAMPTZ, authored BOOLEAN)
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT o.patient_id, o.admit_time, o.index_time, o.discharge_time, false
      FROM loom.outcomes o WHERE o.encounter_id = p_enc
    UNION ALL
    SELECT e.patient_id, e.start_time, LEAST(e.start_time + interval '24 hours', COALESCE(e.end_time, clock_timestamp())),
           COALESCE(e.end_time, GREATEST(clock_timestamp(), e.start_time + interval '1 hour')), true
      FROM loom.encounters e
     WHERE e.encounter_id = p_enc AND e.source_dataset = 'raha_authored'
       AND NOT EXISTS (SELECT 1 FROM loom.outcomes o WHERE o.encounter_id = p_enc)
$$;

-- ------------------------------------------------------------------ read API
CREATE OR REPLACE FUNCTION public.raha_overview() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT jsonb_build_object(
  'counts', jsonb_build_object(
      'patients',      (SELECT count(*) FROM loom.patients),
      'real_patients', (SELECT count(*) FROM loom.patients WHERE source_dataset IN ('mimic_iv_demo_fhir','eicu_crd_demo')),
      'authored_patients', (SELECT count(*) FROM loom.patients WHERE source_dataset = 'raha_authored'),
      'hospitals',     (SELECT count(DISTINCT hospital_id) FROM loom.patients WHERE source_dataset <> 'raha_authored'),
      'observations',  (SELECT count(*) FROM loom.observations),
      'stays',         (SELECT count(*) FROM loom.outcomes),
      'statements',    (SELECT count(*) FROM loom.evidence_records),
      'audit_events',  (SELECT count(*) FROM svault.audit_events),
      'checkpoints',   (SELECT count(*) FROM svault.asof_checkpoints),
      'handovers',     (SELECT count(*) FROM app.handovers)),
  'head', (SELECT jsonb_build_object('audit_id', audit_id, 'hash', current_hash, 'at', app.ms(occurred_at))
             FROM svault.audit_events ORDER BY audit_id DESC LIMIT 1),
  'results', (SELECT COALESCE(jsonb_agg(to_jsonb(r)), '[]') FROM (
       SELECT cohort, split, model, feature_condition, scored_on, metric, value, ci95_low, ci95_high
         FROM rpt.model_results WHERE metric IN ('auroc','auroc_validation_minus_deployment','brier')) r),
  'design', (SELECT COALESCE(jsonb_agg(to_jsonb(d)), '[]') FROM (SELECT cohort, key, value FROM rpt.model_design) d),
  'server_time', app.ms(clock_timestamp()))
$$;

CREATE OR REPLACE FUNCTION public.raha_stays() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT COALESCE(jsonb_agg(x ORDER BY x->>'authored' DESC, (x->>'ord')::int), '[]') FROM (
  SELECT jsonb_build_object(
    'encounter_id', s.encounter_id, 'ord', s.ord, 'patient_id', w.patient_id,
    'authored', w.authored,
    'cohort', CASE WHEN p.source_dataset = 'eicu_crd_demo' THEN 'eicu' WHEN p.source_dataset = 'raha_authored' THEN 'authored' ELSE 'mimic' END,
    'split', COALESCE(ds.split, CASE WHEN w.authored THEN 'authored_demo' END),
    'hospital_id', p.hospital_id, 'sex', p.sex,
    'age', (extract(year FROM w.admit) - p.birth_year)::int,
    'service', e.service,
    'admit', app.ms(w.admit), 'index', app.ms(w.index_time), 'discharge', app.ms(w.discharge),
    'open', e.end_time IS NULL,
    'name', ap.display_name, 'city', ap.city, 'summary', ap.summary,
    'statements', (SELECT count(*) FROM loom.evidence_records ev JOIN loom.source_documents d USING (document_id) WHERE d.encounter_id = s.encounter_id),
    'item9', EXISTS (SELECT 1 FROM loom.assessments a WHERE a.encounter_id = s.encounter_id AND a.item9_positive),
    'handovers', (SELECT count(*) FROM app.handovers h WHERE h.encounter_id = s.encounter_id),
    'pending', (SELECT count(*) FROM app.handovers h WHERE h.encounter_id = s.encounter_id
                  AND NOT EXISTS (SELECT 1 FROM app.handover_acceptances a WHERE a.handover_id = h.handover_id)),
    'recorded_by_hour', (SELECT jsonb_agg(COALESCE(b.c, 0) ORDER BY g) FROM generate_series(1, 24) g LEFT JOIN (
          SELECT width_bucket(extract(epoch FROM f.recorded_at), extract(epoch FROM w.admit), extract(epoch FROM w.discharge) + 1, 24) AS hr, count(*) AS c
            FROM loom.all_facts f
           WHERE f.patient_id = w.patient_id AND f.fact_type IN ('diagnosis','observation','medication','document','assessment')
             AND f.event_time BETWEEN w.admit AND w.discharge
           GROUP BY 1) b ON b.hr = g)
  ) AS x
  FROM app.showcase s
  CROSS JOIN LATERAL app.stay_window(s.encounter_id) w
  JOIN loom.patients p ON p.patient_id = w.patient_id
  JOIN loom.encounters e ON e.encounter_id = s.encounter_id
  LEFT JOIN rpt.data_split ds ON ds.patient_id = w.patient_id
  LEFT JOIN app.authored_profiles ap ON ap.patient_id = w.patient_id
) q
$$;

CREATE OR REPLACE FUNCTION public.raha_stay(p_encounter TEXT) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE w RECORD; p RECORD; o RECORD; e RECORD; ap RECORD; res JSONB;
BEGIN
  SELECT * INTO w FROM app.stay_window(p_encounter);
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown stay %', p_encounter; END IF;
  SELECT * INTO p FROM loom.patients WHERE patient_id = w.patient_id;
  SELECT * INTO o FROM loom.outcomes WHERE encounter_id = p_encounter;
  SELECT * INTO e FROM loom.encounters WHERE encounter_id = p_encounter;
  SELECT * INTO ap FROM app.authored_profiles WHERE patient_id = w.patient_id;
  res := jsonb_build_object(
    'encounter_id', p_encounter, 'patient_id', w.patient_id, 'authored', w.authored,
    'cohort', CASE WHEN p.source_dataset = 'eicu_crd_demo' THEN 'eicu' WHEN p.source_dataset = 'raha_authored' THEN 'authored' ELSE 'mimic' END,
    'split', COALESCE((SELECT split FROM rpt.data_split WHERE patient_id = w.patient_id), CASE WHEN w.authored THEN 'authored_demo' END),
    'hospital_id', p.hospital_id, 'sex', p.sex, 'age', (extract(year FROM w.admit) - p.birth_year)::int,
    'service', e.service, 'open', e.end_time IS NULL,
    'admit', app.ms(w.admit), 'index', app.ms(w.index_time), 'discharge', app.ms(w.discharge),
    'outcome_definition', o.outcome_definition, 'label', o.label, 'outcome_type', o.outcome_type,
    'profile', CASE WHEN ap.patient_id IS NULL THEN NULL ELSE to_jsonb(ap) END,
    'facts', (SELECT COALESCE(jsonb_agg(jsonb_build_array(f.fact_type, f.code, f.label, f.value_num, app.ms(f.event_time), app.ms(f.recorded_at)) ORDER BY f.event_time), '[]')
                FROM loom.all_facts f
               WHERE f.patient_id = w.patient_id AND f.fact_type IN ('diagnosis','observation','medication','document','assessment')
                 AND f.event_time BETWEEN w.admit AND w.discharge),
    'documents', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'document_id', d.document_id, 'document_type', d.document_type, 'title', d.title,
                    'author_actor_type', d.author_actor_type, 'author', c.job_title,
                    'event_time', app.ms(d.event_time), 'recorded_at', app.ms(d.recorded_at),
                    'text', left(d.content_text, 1400), 'source_dataset', d.source_dataset, 'link_rule', d.link_rule,
                    'content_sha256', d.content_sha256) ORDER BY d.recorded_at), '[]')
                    FROM loom.source_documents d JOIN loom.clinicians c ON c.user_id = d.author_id
                   WHERE d.encounter_id = p_encounter),
    'evidence', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'evidence_id', ev.evidence_id, 'document_id', ev.document_id, 'concept_code', ev.concept_code,
                    'assertion_status', ev.assertion_status, 'attributed_to', ev.attributed_to,
                    'text', left(ev.evidence_text, 260), 'event_time', app.ms(ev.event_time), 'recorded_at', app.ms(ev.recorded_at),
                    'source_dataset', d.source_dataset) ORDER BY ev.recorded_at, ev.evidence_id), '[]')
                    FROM loom.evidence_records ev JOIN loom.source_documents d USING (document_id)
                   WHERE d.encounter_id = p_encounter),
    'assessments', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'assessment_id', a.assessment_id, 'instrument', a.instrument, 'item_scores', a.item_scores,
                    'total_score', a.total_score, 'severity_band', a.severity_band, 'item9_positive', a.item9_positive,
                    'administered_at', app.ms(a.administered_at), 'recorded_at', app.ms(a.recorded_at),
                    'donor_seqn', a.donor_seqn, 'source_dataset', a.source_dataset) ORDER BY a.recorded_at), '[]')
                    FROM loom.assessments a WHERE a.encounter_id = p_encounter),
    'links', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'relationship_type', r.relationship_type, 'source_id', r.source_id, 'target_id', r.target_id,
                    'rule', r.rule, 'note', r.note, 'recorded_at', app.ms(r.recorded_at))), '[]')
                FROM ygg.relationships r
               WHERE r.patient_id = w.patient_id
                 AND (r.source_id IN (SELECT ev.evidence_id FROM loom.evidence_records ev JOIN loom.source_documents d USING (document_id) WHERE d.encounter_id = p_encounter)
                   OR r.source_id IN (SELECT a.assessment_id FROM loom.assessments a WHERE a.encounter_id = p_encounter)
                   OR r.source_id IN (SELECT d.document_id FROM loom.source_documents d WHERE d.encounter_id = p_encounter))),
    'risk', (SELECT COALESCE(jsonb_object_agg(m.feature_condition, jsonb_build_object('in_testing', m.risk_validation, 'in_use', m.risk_deployment)), '{}')
               FROM rpt.model_predictions m WHERE m.encounter_id = p_encounter AND m.model = 'gradient_boosting'),
    'server_time', app.ms(clock_timestamp()));
  RETURN res;
END $$;

-- Handover chain for one stay, with the exact audit entries so the browser can re-check every hash.
CREATE OR REPLACE FUNCTION public.raha_handovers(p_encounter TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'kind', x.kind, 'handover_id', x.handover_id, 'summary', x.summary, 'actor', x.actor, 'to_actor', x.to_actor,
    'as_of', app.ms(x.as_of), 'at', app.ms(ae.occurred_at), 'body', x.body,
    'audit_id', ae.audit_id, 'previous_hash', ae.previous_hash, 'current_hash', ae.current_hash,
    'payload', svault.event_payload(ae.previous_hash, ae.audit_id, ae.occurred_at, ae.actor_id, ae.action, ae.resource_type, ae.resource_id, ae.details),
    'accepted', x.accepted) ORDER BY ae.audit_id), '[]')
FROM (
  SELECT 'HANDOVER' AS kind, h.handover_id, h.summary, h.from_actor AS actor, h.to_actor, h.as_of, h.body, ha.audit_id,
         EXISTS (SELECT 1 FROM app.handover_acceptances a WHERE a.handover_id = h.handover_id) AS accepted
    FROM app.handovers h JOIN app.handover_audit ha ON ha.handover_id = h.handover_id AND ha.kind = 'HANDOVER'
   WHERE h.encounter_id = p_encounter
  UNION ALL
  SELECT 'ACCEPTANCE', a.handover_id, 'Accepted handover #' || a.handover_id || COALESCE(': ' || a.note, ''), a.actor, NULL, h.as_of, NULL, ha.audit_id, true
    FROM app.handover_acceptances a JOIN app.handovers h USING (handover_id)
    JOIN app.handover_audit ha ON ha.handover_id = a.handover_id AND ha.kind = 'ACCEPTANCE'
   WHERE h.encounter_id = p_encounter
) x JOIN svault.audit_events ae ON ae.audit_id = x.audit_id
$$;

-- Latest audit entries (all kinds) for the integrity page.
CREATE OR REPLACE FUNCTION public.raha_audit_tail(p_limit INT DEFAULT 12) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'audit_id', audit_id, 'at', app.ms(occurred_at), 'actor', actor_id, 'action', action,
    'resource_type', resource_type, 'resource_id', resource_id,
    'previous_hash', previous_hash, 'current_hash', current_hash,
    'payload', svault.event_payload(previous_hash, audit_id, occurred_at, actor_id, action, resource_type, resource_id, details))
  ORDER BY audit_id DESC), '[]')
FROM (SELECT * FROM svault.audit_events ORDER BY audit_id DESC LIMIT LEAST(GREATEST(p_limit, 1), 50)) t
$$;

-- Full re-check of the audit chain inside the database (about a second for 15k entries).
CREATE OR REPLACE FUNCTION public.raha_verify_chain() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT jsonb_build_object('events', events, 'broken_entries', broken_entries, 'chain_valid', chain_valid,
                          'head_hash', head_hash, 'checked_at', app.ms(clock_timestamp()))
FROM svault.chain_status()
$$;

-- ------------------------------------------------------------------ write API (small, audited)
CREATE OR REPLACE FUNCTION public.raha_submit_checkin(p_encounter TEXT, p_phq9 INT[], p_text TEXT, p_statements JSONB)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE w RECORD; v_doc TEXT; v_ass TEXT; v_now TIMESTAMPTZ := clock_timestamp(); v_total INT; v_band TEXT;
        s JSONB; i INT := 0; v_sent TEXT; v_pos INT; v_today INT; v_text TEXT := btrim(COALESCE(p_text, ''));
BEGIN
  SELECT * INTO w FROM app.stay_window(p_encounter);
  IF NOT FOUND OR NOT w.authored THEN RAISE EXCEPTION 'check-ins are open only for authored demonstration patients'; END IF;
  IF p_phq9 IS NULL OR array_length(p_phq9, 1) <> 9 OR EXISTS (SELECT 1 FROM unnest(p_phq9) x WHERE x NOT BETWEEN 0 AND 3) THEN
    RAISE EXCEPTION 'PHQ-9 needs nine answers from 0 to 3'; END IF;
  IF length(v_text) > 1500 THEN RAISE EXCEPTION 'text is limited to 1500 characters'; END IF;
  IF jsonb_typeof(COALESCE(p_statements, '[]')) <> 'array' OR jsonb_array_length(COALESCE(p_statements, '[]')) > 40 THEN
    RAISE EXCEPTION 'too many statements'; END IF;
  SELECT count(*) INTO v_today FROM loom.source_documents d
   WHERE d.patient_id = w.patient_id AND d.source_dataset = 'raha_portal' AND d.recorded_at > v_now - interval '1 day';
  IF v_today >= 60 THEN RAISE EXCEPTION 'daily check-in limit reached for this demo patient'; END IF;

  PERFORM set_config('raha.actor', 'patient:' || w.patient_id, true);
  v_total := (SELECT sum(x) FROM unnest(p_phq9) x);
  v_band := CASE WHEN v_total < 5 THEN 'minimal' WHEN v_total < 10 THEN 'mild' WHEN v_total < 15 THEN 'moderate'
                 WHEN v_total < 20 THEN 'moderately severe' ELSE 'severe' END;
  v_ass := 'WP' || to_char(v_now, 'YYMMDDHH24MISSUS');
  INSERT INTO loom.assessments (assessment_id, patient_id, encounter_id, instrument, item_scores, total_score, severity_band,
                                item9_positive, administered_at, recorded_at, donor_seqn, source_dataset, link_rule)
  VALUES (v_ass, w.patient_id, p_encounter, 'PHQ-9', p_phq9::smallint[], v_total, v_band, p_phq9[9] > 0, v_now, v_now, NULL,
          'raha_portal', 'entered by the patient in the RAHA web portal');
  IF v_text <> '' THEN
    v_doc := 'WD' || to_char(v_now, 'YYMMDDHH24MISSUS');
    INSERT INTO loom.source_documents (document_id, patient_id, encounter_id, document_type, title, author_id, author_actor_type,
                                       event_time, recorded_at, content_text, content_sha256, source_dataset, source_ref, link_rule)
    VALUES (v_doc, w.patient_id, p_encounter, 'patient_statement', 'Patient portal check-in', 'PT', 'patient',
            v_now, v_now, v_text, encode(sha256(convert_to(v_text, 'UTF8')), 'hex'), 'raha_portal', NULL,
            'written by the patient in the RAHA web portal');
    FOR s IN SELECT * FROM jsonb_array_elements(COALESCE(p_statements, '[]')) LOOP
      i := i + 1;
      v_sent := left(COALESCE(s->>'text', ''), 400);
      v_pos := GREATEST(position(lower(COALESCE(s->>'term', '')) IN lower(v_text)) - 1, 0);
      IF (s->>'assertion') NOT IN ('present','negated','possible','historical') THEN CONTINUE; END IF;
      INSERT INTO loom.evidence_records (evidence_id, patient_id, document_id, sentence_index, span_start, span_end, evidence_text,
                                         concept_code, assertion_status, attributed_to, event_time, recorded_at, extraction_method, confidence)
      VALUES (v_doc || '-' || i, w.patient_id, v_doc, COALESCE((s->>'sentence')::int, 0), v_pos,
              v_pos + GREATEST(length(COALESCE(s->>'term', '')), 1), CASE WHEN v_sent = '' THEN v_text ELSE v_sent END,
              left(COALESCE(s->>'concept', 'unknown'), 60), s->>'assertion', 'patient_reported', v_now, v_now,
              'rule_lexicon_negex_web_v2', 0.800);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('assessment_id', v_ass, 'document_id', v_doc, 'statements', i, 'total', v_total, 'band', v_band,
                            'item9_positive', p_phq9[9] > 0, 'recorded_at', app.ms(v_now));
END $$;

CREATE OR REPLACE FUNCTION public.raha_hand_over(p_encounter TEXT, p_as_of BIGINT, p_from TEXT, p_to TEXT, p_summary TEXT, p_body TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE w RECORD; v_id BIGINT; v_audit BIGINT; v_sha TEXT; v_recent INT;
BEGIN
  SELECT * INTO w FROM app.stay_window(p_encounter);
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown stay %', p_encounter; END IF;
  IF length(COALESCE(p_body, '')) > 20000 OR length(COALESCE(p_summary, '')) > 300 THEN RAISE EXCEPTION 'handover too long'; END IF;
  IF length(btrim(COALESCE(p_from, ''))) = 0 OR length(p_from) > 80 OR length(btrim(COALESCE(p_to, ''))) = 0 OR length(p_to) > 80 THEN
    RAISE EXCEPTION 'name the outgoing and incoming doctor'; END IF;
  SELECT count(*) INTO v_recent FROM app.handovers WHERE created_at > clock_timestamp() - interval '1 hour';
  IF v_recent >= 200 THEN RAISE EXCEPTION 'handover limit reached, try later'; END IF;
  v_sha := encode(sha256(convert_to(p_body, 'UTF8')), 'hex');
  INSERT INTO app.handovers (encounter_id, patient_id, as_of, from_actor, to_actor, summary, body, body_sha256)
  VALUES (p_encounter, w.patient_id, to_timestamp(p_as_of / 1000.0), p_from, p_to, p_summary, p_body, v_sha)
  RETURNING handover_id INTO v_id;
  v_audit := svault.record_event('doctor:' || p_from, 'HANDOVER', 'app.handovers', v_id::text,
              jsonb_build_object('encounter_id', p_encounter, 'patient_id', w.patient_id, 'as_of', p_as_of,
                                 'to', p_to, 'body_sha256', v_sha));
  INSERT INTO app.handover_audit (handover_id, kind, audit_id) VALUES (v_id, 'HANDOVER', v_audit);
  RETURN jsonb_build_object('handover_id', v_id, 'audit_id', v_audit, 'body_sha256', v_sha);
END $$;

CREATE OR REPLACE FUNCTION public.raha_accept_handover(p_handover BIGINT, p_actor TEXT, p_note TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE h RECORD; v_id BIGINT; v_audit BIGINT;
BEGIN
  SELECT * INTO h FROM app.handovers WHERE handover_id = p_handover;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown handover %', p_handover; END IF;
  IF EXISTS (SELECT 1 FROM app.handover_acceptances WHERE handover_id = p_handover) THEN RAISE EXCEPTION 'already accepted'; END IF;
  IF length(btrim(COALESCE(p_actor, ''))) = 0 OR length(p_actor) > 80 OR length(COALESCE(p_note, '')) > 500 THEN RAISE EXCEPTION 'check the name and note'; END IF;
  INSERT INTO app.handover_acceptances (handover_id, actor, note) VALUES (p_handover, p_actor, NULLIF(btrim(p_note), '')) RETURNING acceptance_id INTO v_id;
  v_audit := svault.record_event('doctor:' || p_actor, 'HANDOVER_ACCEPTED', 'app.handovers', p_handover::text,
              jsonb_build_object('encounter_id', h.encounter_id, 'acceptance_id', v_id, 'body_sha256', h.body_sha256));
  INSERT INTO app.handover_audit (handover_id, kind, audit_id) VALUES (p_handover, 'ACCEPTANCE', v_audit);
  RETURN jsonb_build_object('acceptance_id', v_id, 'audit_id', v_audit);
END $$;

-- ------------------------------------------------------------------ grants: the web (anon) can call these functions only
REVOKE ALL ON FUNCTION public.raha_overview(), public.raha_stays(), public.raha_stay(TEXT), public.raha_handovers(TEXT),
  public.raha_audit_tail(INT), public.raha_verify_chain(), public.raha_submit_checkin(TEXT, INT[], TEXT, JSONB),
  public.raha_hand_over(TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT), public.raha_accept_handover(BIGINT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.raha_overview(), public.raha_stays(), public.raha_stay(TEXT), public.raha_handovers(TEXT),
  public.raha_audit_tail(INT), public.raha_verify_chain(), public.raha_submit_checkin(TEXT, INT[], TEXT, JSONB),
  public.raha_hand_over(TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT), public.raha_accept_handover(BIGINT, TEXT, TEXT) TO anon, authenticated;

-- Curated real stays shown first in the ward list (locked test set first, then development stays with a positive item 9).
INSERT INTO app.showcase (encounter_id, ord, note)
SELECT v.enc, v.ord + 100, 'real stay' FROM (VALUES ('EH1246993',1),('EH1410514',2),('EH2531712',3),('EH2532663',4),('EH2295866',5),('EH2350685',6),('H25508812',7),('H29279905',8),('H22756440',9),('H29820177',10),('H25826145',11),('EH322045',12)) AS v(enc, ord)
WHERE EXISTS (SELECT 1 FROM loom.encounters e WHERE e.encounter_id = v.enc)
ON CONFLICT DO NOTHING;

-- Lookup indexes for the per-stay reads above (additive).
CREATE INDEX IF NOT EXISTS source_documents_encounter_id_idx ON loom.source_documents (encounter_id);
CREATE INDEX IF NOT EXISTS assessments_encounter_id_idx ON loom.assessments (encounter_id);
CREATE INDEX IF NOT EXISTS evidence_records_document_id_idx ON loom.evidence_records (document_id);

-- ===== cache for raha_stays (applied as migration raha_stay_hours_cache, 1 Dec 2026) =====
-- Speed up raha_stays on a cold free-tier database: the per-hour recording histogram for the
-- twelve real showcase stays never changes (their source data is fixed), so it is computed once
-- into app.stay_hours. Authored stays, which take new check-ins, are still counted live.
CREATE TABLE IF NOT EXISTS app.stay_hours (encounter_id text PRIMARY KEY, hours jsonb NOT NULL, computed_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE app.stay_hours ENABLE ROW LEVEL SECURITY;

INSERT INTO app.stay_hours (encounter_id, hours)
SELECT s.encounter_id,
  (SELECT jsonb_agg(COALESCE(b.c, 0) ORDER BY g) FROM generate_series(1, 24) g LEFT JOIN (
      SELECT width_bucket(extract(epoch FROM f.recorded_at), extract(epoch FROM w.admit), extract(epoch FROM w.discharge) + 1, 24) AS hr, count(*) AS c
        FROM loom.all_facts f
       WHERE f.patient_id = w.patient_id AND f.fact_type IN ('diagnosis','observation','medication','document','assessment')
         AND f.event_time BETWEEN w.admit AND w.discharge
       GROUP BY 1) b ON b.hr = g)
FROM app.showcase s
CROSS JOIN LATERAL app.stay_window(s.encounter_id) w
WHERE NOT w.authored
ON CONFLICT (encounter_id) DO UPDATE SET hours = EXCLUDED.hours, computed_at = now();

CREATE OR REPLACE FUNCTION public.raha_stays()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
SELECT COALESCE(jsonb_agg(x ORDER BY x->>'authored' DESC, (x->>'ord')::int), '[]') FROM (
  SELECT jsonb_build_object(
    'encounter_id', s.encounter_id, 'ord', s.ord, 'patient_id', w.patient_id,
    'authored', w.authored,
    'cohort', CASE WHEN p.source_dataset = 'eicu_crd_demo' THEN 'eicu' WHEN p.source_dataset = 'raha_authored' THEN 'authored' ELSE 'mimic' END,
    'split', COALESCE(ds.split, CASE WHEN w.authored THEN 'authored_demo' END),
    'hospital_id', p.hospital_id, 'sex', p.sex,
    'age', (extract(year FROM w.admit) - p.birth_year)::int,
    'service', e.service,
    'admit', app.ms(w.admit), 'index', app.ms(w.index_time), 'discharge', app.ms(w.discharge),
    'open', e.end_time IS NULL,
    'name', ap.display_name, 'city', ap.city, 'summary', ap.summary,
    'statements', (SELECT count(*) FROM loom.evidence_records ev JOIN loom.source_documents d USING (document_id) WHERE d.encounter_id = s.encounter_id),
    'item9', EXISTS (SELECT 1 FROM loom.assessments a WHERE a.encounter_id = s.encounter_id AND a.item9_positive),
    'handovers', (SELECT count(*) FROM app.handovers h WHERE h.encounter_id = s.encounter_id),
    'pending', (SELECT count(*) FROM app.handovers h WHERE h.encounter_id = s.encounter_id
                  AND NOT EXISTS (SELECT 1 FROM app.handover_acceptances a WHERE a.handover_id = h.handover_id)),
    'recorded_by_hour', COALESCE(
      (SELECT sh.hours FROM app.stay_hours sh WHERE sh.encounter_id = s.encounter_id),
      (SELECT jsonb_agg(COALESCE(b.c, 0) ORDER BY g) FROM generate_series(1, 24) g LEFT JOIN (
          SELECT width_bucket(extract(epoch FROM f.recorded_at), extract(epoch FROM w.admit), extract(epoch FROM w.discharge) + 1, 24) AS hr, count(*) AS c
            FROM loom.all_facts f
           WHERE f.patient_id = w.patient_id AND f.fact_type IN ('diagnosis','observation','medication','document','assessment')
             AND f.event_time BETWEEN w.admit AND w.discharge
           GROUP BY 1) b ON b.hr = g))
  ) AS x
  FROM app.showcase s
  CROSS JOIN LATERAL app.stay_window(s.encounter_id) w
  JOIN loom.patients p ON p.patient_id = w.patient_id
  JOIN loom.encounters e ON e.encounter_id = s.encounter_id
  LEFT JOIN rpt.data_split ds ON ds.patient_id = w.patient_id
  LEFT JOIN app.authored_profiles ap ON ap.patient_id = w.patient_id
) q
$function$;
