"""Export a small, real slice of the RAHA database for the React demo (public/data/raha_live.json).

The app runs offline: it receives every fact of a few hospital stays with both times, and applies the as-of rule
(recorded_at <= chosen time) in the browser, exactly as loom.record_as_of does in the database.
Stays come mostly from the locked test set (patients and hospitals no model was trained on).

Usage: python database/app/export_app_data.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "etl"))
from common import DB_DIR, ROOT, connect  # noqa: E402

OUT = ROOT / "public" / "data" / "raha_live.json"


def rows(cur, sql, args=None):
    cur.execute(sql, args)
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def ms(t):
    return int(t.timestamp() * 1000) if t else None


def main():
    cur = connect().cursor()
    pick = rows(cur, """
      WITH s AS (
        SELECT o.encounter_id, o.cohort, d.split, o.label,
               (SELECT count(*) FROM loom.evidence_records e JOIN loom.source_documents sd USING (document_id)
                 WHERE sd.encounter_id = o.encounter_id) AS ev,
               EXISTS (SELECT 1 FROM loom.assessments a WHERE a.encounter_id = o.encounter_id AND a.item9_positive) AS i9,
               (SELECT count(*) FROM loom.observations ob WHERE ob.patient_id = o.patient_id
                  AND ob.event_time BETWEEN o.admit_time AND o.discharge_time) AS obs
          FROM loom.outcomes o JOIN rpt.data_split d USING (patient_id)
         WHERE o.discharge_time - o.admit_time BETWEEN interval '30 hours' AND interval '12 days')
      (SELECT encounter_id FROM s WHERE cohort = 'eicu' AND split = 'held_out_test' AND ev >= 8 AND obs BETWEEN 50 AND 2500 ORDER BY label DESC, ev DESC LIMIT 6)
      UNION ALL
      (SELECT encounter_id FROM s WHERE cohort = 'mimic' AND split = 'held_out_test' AND ev >= 8 AND obs BETWEEN 20 AND 2500 ORDER BY ev DESC LIMIT 3)
      UNION ALL
      (SELECT encounter_id FROM s WHERE split = 'development' AND i9 AND obs BETWEEN 10 AND 2500 ORDER BY ev DESC LIMIT 3)""")
    stays = []
    for p in pick:
        enc = p["encounter_id"]
        st = rows(cur, """SELECT o.*, d.split, pt.sex, pt.hospital_id, pt.source_dataset,
                                 (EXTRACT(YEAR FROM o.admit_time) - pt.birth_year)::int AS age, e.service
                            FROM loom.outcomes o JOIN rpt.data_split d USING (patient_id) JOIN loom.patients pt USING (patient_id)
                            JOIN loom.encounters e USING (encounter_id) WHERE o.encounter_id = %s""", (enc,))[0]
        win = (st["admit_time"], st["discharge_time"])
        facts = rows(cur, """SELECT fact_type, fact_id, code, label, value_num, event_time, recorded_at FROM loom.all_facts
                              WHERE patient_id = %s AND fact_type IN ('diagnosis','observation','medication','document','assessment')
                                AND event_time BETWEEN %s AND %s ORDER BY event_time""", (st["patient_id"], *win))
        docs = rows(cur, """SELECT document_id, document_type, title, author_actor_type, event_time, recorded_at,
                                   left(content_text, 900) AS text, source_dataset, content_sha256
                              FROM loom.source_documents WHERE encounter_id = %s ORDER BY recorded_at""", (enc,))
        ev = rows(cur, """SELECT e.evidence_id, e.document_id, e.concept_code, e.assertion_status, e.attributed_to,
                                 left(e.evidence_text, 220) AS text, e.event_time, e.recorded_at
                            FROM loom.evidence_records e JOIN loom.source_documents d USING (document_id)
                           WHERE d.encounter_id = %s ORDER BY e.recorded_at""", (enc,))
        phq = rows(cur, """SELECT assessment_id, instrument, item_scores, total_score, severity_band, item9_positive,
                                  administered_at, recorded_at, donor_seqn FROM loom.assessments WHERE encounter_id = %s""", (enc,))
        links = rows(cur, """SELECT relationship_type, source_id, target_id, rule, recorded_at FROM ygg.relationships r
                              WHERE r.source_id IN (SELECT evidence_id FROM loom.evidence_records e JOIN loom.source_documents d USING (document_id) WHERE d.encounter_id = %s
                                                    UNION SELECT assessment_id FROM loom.assessments WHERE encounter_id = %s)""", (enc, enc))
        risk = rows(cur, """SELECT feature_condition, risk_validation, risk_deployment FROM rpt.model_predictions
                             WHERE encounter_id = %s AND model = 'gradient_boosting'""", (enc,))
        stays.append({
            "encounter_id": enc, "patient_id": st["patient_id"], "cohort": st["cohort"], "split": st["split"],
            "hospital_id": st["hospital_id"], "sex": st["sex"], "age": st["age"], "service": st["service"],
            "admit": ms(st["admit_time"]), "index": ms(st["index_time"]), "discharge": ms(st["discharge_time"]),
            "outcome_definition": st["outcome_definition"], "label": st["label"], "outcome_type": st["outcome_type"],
            "facts": [[f["fact_type"], f["code"], f["label"], f["value_num"], ms(f["event_time"]), ms(f["recorded_at"])] for f in facts],
            "documents": [{**d, "event_time": ms(d["event_time"]), "recorded_at": ms(d["recorded_at"])} for d in docs],
            "evidence": [{**e, "event_time": ms(e["event_time"]), "recorded_at": ms(e["recorded_at"])} for e in ev],
            "assessments": [{**a, "administered_at": ms(a["administered_at"]), "recorded_at": ms(a["recorded_at"])} for a in phq],
            "links": [{**l, "recorded_at": ms(l["recorded_at"])} for l in links],
            "risk": {r["feature_condition"]: {"in_testing": r["risk_validation"], "in_use": r["risk_deployment"]} for r in risk},
        })
    results = rows(cur, """SELECT cohort, split, model, feature_condition, scored_on, metric, value, ci95_low, ci95_high
                             FROM rpt.model_results WHERE metric IN ('auroc', 'auroc_validation_minus_deployment', 'brier')""")
    design = rows(cur, "SELECT cohort, key, value FROM rpt.model_design")
    integrity = rows(cur, "SELECT * FROM rpt.integrity_status")[0]
    integrity["checked_at"] = str(integrity["checked_at"])
    counts = rows(cur, """SELECT (SELECT count(*) FROM loom.patients) patients, (SELECT count(DISTINCT hospital_id) FROM loom.patients) hospitals,
                                 (SELECT count(*) FROM loom.observations) observations, (SELECT count(*) FROM loom.outcomes) stays""")[0]
    lex = json.loads((DB_DIR / "etl" / "lexicon.json").read_text())
    OUT.write_text(json.dumps({"stays": stays, "results": results, "design": design, "integrity": integrity,
                               "counts": counts, "lexicon": lex}, default=str, separators=(",", ":")))
    print(f"{len(stays)} stays, {sum(len(s['facts']) for s in stays):,} facts, {OUT.stat().st_size / 1e6:.2f} MB -> {OUT}")


if __name__ == "__main__":
    main()
