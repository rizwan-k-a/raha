"""Step 4: the leakage experiment on real outcomes in two cohorts, written into rpt tables.

Question: does a risk model look better in testing than it can be in use, when its features are not
filtered by the time they were recorded?

Cohorts (each with its own real outcome, never filled):
  mimic - 275 hospital stays of 100 MIMIC-IV demo patients; new hospital or ED visit, or death, within 30 days of discharge.
          Prediction time: 24 h after admission, or discharge if sooner.
  eicu  - hospital stays of eICU demo patients (186 US hospitals) still in hospital 24 h after ICU admission;
          death before hospital discharge. Prediction time: 24 h after the first ICU admission.
Feature conditions, same feature definitions:
  as_of       - facts whose recorded_at <= index (RAHA: what the system really knew)
  event_time  - facts whose event_time <= index (common shortcut: ignores late entry)
  no_filter   - every fact of the stay up to discharge (typical retrospective extract)
Splits:
  held-out test set, locked before any model is fitted and never used for training or model choice:
     mimic: 25 patients (seeded, stratified by whether they ever had the outcome)
     eicu : every patient of a group of whole hospitals (about 20% of stays): an external, unseen-hospital test
  development set: stratified group 5-fold CV by patient, repeated (mimic 20 times, eicu 10 times).
Models: L2 logistic regression (C=0.1), gradient-boosted trees (check), prevalence baseline.
Each model is scored on its own condition ("validation") and on as_of features ("deployment").
95% CIs: 1,000 patient-level bootstrap resamples.

Usage: python database/etl/evaluate.py
"""
import json

import numpy as np
import pandas as pd
from psycopg2.extras import execute_values
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from common import SEED, connect

CONDITIONS = ["as_of", "event_time", "no_filter"]
FOLDS, BOOT = 5, 1000
REPEATS = {"mimic": 20, "eicu": 10}
LABS = {   # feature name -> codes in MIMIC and eICU
    "creatinine": {"50912", "eicu:creatinine"}, "hemoglobin": {"51222", "eicu:Hgb"},
    "wbc": {"51301", "eicu:WBC x 1000"}, "sodium": {"50983", "eicu:sodium"},
}
HEART_RATE = {"220045", "eicu:Heart Rate"}
SYSTOLIC_BP = {"220179", "eicu:Non-Invasive BP Systolic"}
SPO2 = {"220277", "eicu:O2 Saturation"}


def load(cur, sql, args=None):
    cur.execute(sql, args)
    return pd.DataFrame(cur.fetchall(), columns=[d[0] for d in cur.description])


def visible(df, stays, cond, t_event="event_time", window_start=None):
    """Join facts to stays and keep those visible under a condition."""
    m = df.merge(stays[["encounter_id", "patient_id", "start_time", "index_time", "end_time"]], on="patient_id")
    if cond == "as_of":
        keep = m.recorded_at <= m.index_time
    elif cond == "event_time":
        keep = m[t_event] <= m.index_time
    else:
        keep = m[t_event] <= m.end_time
    if window_start:   # only facts from this stay
        keep &= m[t_event] >= m.start_time
    return m[keep]


def build_features(cur, cohort):
    stays = load(cur, """SELECT o.encounter_id, o.patient_id, p.hospital_id, o.admit_time AS start_time, o.index_time,
                                o.discharge_time AS end_time, o.label::int AS y, p.sex,
                                (EXTRACT(YEAR FROM o.admit_time) - p.birth_year)::int AS age,
                                (SELECT count(*) FROM loom.encounters e WHERE e.patient_id = o.patient_id AND e.origin = 'hosp'
                                   AND e.end_time <= o.admit_time) AS prior_stays
                           FROM loom.outcomes o JOIN loom.patients p USING (patient_id)
                          WHERE o.cohort = %s ORDER BY o.encounter_id""", (cohort,))
    pids = tuple(stays.patient_id.unique())
    dx = load(cur, "SELECT patient_id, code, psych_group, event_time, recorded_at FROM loom.diagnoses WHERE patient_id IN %s", (pids,))
    obs = load(cur, """SELECT patient_id, origin, code, value_num, is_abnormal, event_time, recorded_at
                         FROM loom.observations WHERE origin IN ('lab','chart') AND value_num IS NOT NULL AND patient_id IN %s""", (pids,))
    med = load(cur, "SELECT patient_id, drug_class, event_time, recorded_at FROM loom.medications WHERE patient_id IN %s", (pids,))
    phq = load(cur, """SELECT patient_id, total_score, item9_positive, administered_at AS event_time, recorded_at
                         FROM loom.assessments WHERE instrument = 'PHQ-9' AND patient_id IN %s""", (pids,))
    ev = load(cur, """SELECT patient_id, concept_code, assertion_status, attributed_to, event_time, recorded_at
                        FROM loom.evidence_records WHERE patient_id IN %s""", (pids,))
    out, leak = {}, []
    for cond in CONDITIONS:
        f = stays[["encounter_id", "patient_id", "y", "age", "prior_stays"]].copy()
        f["male"] = (stays.sex == "male").astype(int)
        f["hours_observed"] = ((stays.end_time if cond == "no_filter" else stays.index_time) - stays.start_time).dt.total_seconds() / 3600
        d = visible(dx, stays, cond)
        g = d.groupby("encounter_id")
        f["n_diagnoses"] = f.encounter_id.map(g.size()).fillna(0)
        f["n_psych_diagnoses"] = f.encounter_id.map(d[d.psych_group.notna()].groupby("encounter_id").size()).fillna(0)
        for grp in ["depression", "alcohol_use", "self_harm_or_suicidal_ideation"]:
            f[f"dx_{grp}"] = f.encounter_id.isin(d[d.psych_group == grp].encounter_id).astype(int)
        o = visible(obs, stays, cond, window_start=True)
        f["n_results"] = f.encounter_id.map(o.groupby("encounter_id").size()).fillna(0)
        f["n_abnormal_labs"] = f.encounter_id.map(o[(o.origin == "lab") & (o.is_abnormal == True)].groupby("encounter_id").size()).fillna(0)
        for name, codes in LABS.items():
            last = o[o.code.isin(codes)].sort_values("event_time").groupby("encounter_id").value_num.last()
            f[f"last_{name}"] = f.encounter_id.map(last)
        f["max_heart_rate"] = f.encounter_id.map(o[o.code.isin(HEART_RATE)].groupby("encounter_id").value_num.max())
        f["min_systolic_bp"] = f.encounter_id.map(o[o.code.isin(SYSTOLIC_BP)].groupby("encounter_id").value_num.min())
        f["min_spo2"] = f.encounter_id.map(o[o.code.isin(SPO2)].groupby("encounter_id").value_num.min())
        mm = visible(med, stays, cond, window_start=True)
        f["n_med_orders"] = f.encounter_id.map(mm.groupby("encounter_id").size()).fillna(0)
        f["n_psychotropic_orders"] = f.encounter_id.map(mm[mm.drug_class.notna()].groupby("encounter_id").size()).fillna(0)
        pq = visible(phq, stays, cond).sort_values("event_time")
        f["phq9_last"] = f.encounter_id.map(pq.groupby("encounter_id").total_score.last())
        f["phq9_item9_any"] = f.encounter_id.isin(pq[pq.item9_positive == True].encounter_id).astype(int)
        e = visible(ev, stays, cond)
        pres = e[e.assertion_status == "present"]
        f["si_mentions"] = f.encounter_id.map(pres[pres.concept_code == "suicidal_ideation"].groupby("encounter_id").size()).fillna(0)
        f["alcohol_mentions"] = f.encounter_id.map(pres[pres.concept_code == "alcohol_use"].groupby("encounter_id").size()).fillna(0)
        f["n_evidence"] = f.encounter_id.map(e.groupby("encounter_id").size()).fillna(0)
        # leakage audit: facts this condition can see that were not yet recorded at index time
        for name, frame in [("diagnoses", d), ("observations", o), ("medications", mm), ("phq9", pq), ("evidence", e)]:
            late = frame[frame.recorded_at > frame.index_time]
            leak.append(dict(cohort=cohort, condition=cond, fact_type=name, facts_visible=len(frame),
                             facts_not_yet_recorded=len(late), stays_affected=late.encounter_id.nunique()))
        out[cond] = f
    return stays, out, leak


def split_held_out(stays, cohort, rng):
    """Lock the test set before any model is fitted."""
    if cohort == "mimic":   # 25 patients, stratified by whether the patient ever had the outcome
        pt = stays.groupby("patient_id").y.max()
        pos, neg = pt[pt == 1].index.values, pt[pt == 0].index.values
        n_pos = round(25 * len(pos) / len(pt))
        test = set(rng.choice(pos, n_pos, replace=False)) | set(rng.choice(neg, 25 - n_pos, replace=False))
        rule = "25 patients drawn at random (seed 2026), stratified by whether the patient ever had the outcome"
    else:                   # whole hospitals until about 20% of stays: no test hospital is seen in training
        hosp = stays.groupby("hospital_id").size()
        order = rng.permutation(hosp.index.values)
        chosen, n = [], 0
        for h in order:
            if n >= 0.2 * len(stays):
                break
            chosen.append(h)
            n += hosp[h]
        test = set(stays[stays.hospital_id.isin(chosen)].patient_id)
        rule = f"all patients of {len(chosen)} whole hospitals drawn at random (seed 2026) until 20% of stays: {', '.join(sorted(chosen))}"
    return stays.patient_id.isin(test).values, rule


def models():
    return {
        "logistic_regression": lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=2000)),
        "gradient_boosting": lambda: GradientBoostingClassifier(n_estimators=150, max_depth=2, learning_rate=0.05, subsample=0.8, random_state=SEED),
    }


def calib_slope(y, p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    lr = LogisticRegression(C=1e6, max_iter=1000).fit(np.log(p / (1 - p)).reshape(-1, 1), y)
    return float(lr.coef_[0][0])


def boot_ci(y, preds, groups, fn, rng):
    """Patient-level (cluster) bootstrap of a metric; preds is a dict of named prediction vectors."""
    ug = np.unique(groups)
    idx_by = {g: np.where(groups == g)[0] for g in ug}
    vals = []
    for _ in range(BOOT):
        take = np.concatenate([idx_by[g] for g in rng.choice(ug, size=len(ug), replace=True)])
        if len(np.unique(y[take])) < 2:
            continue
        vals.append(fn(y[take], {k: v[take] for k, v in preds.items()}))
    return np.percentile(vals, [2.5, 97.5])


def score(results, cohort, split, mname, cond, y, pv, pd_, groups, rng):
    for scored_on, p in [("validation", pv), ("deployment", pd_)]:
        for metric, fn in [("auroc", roc_auc_score), ("brier", brier_score_loss), ("calibration_slope", calib_slope)]:
            lo, hi = boot_ci(y, {"p": p}, groups, lambda yy, pp: fn(yy, pp["p"]), rng)
            results.append((cohort, split, mname, cond, scored_on, metric, float(fn(y, p)), float(lo), float(hi)))
        results.append((cohort, split, mname, cond, scored_on, "mean_predicted_risk", float(p.mean()), None, None))
    gap = roc_auc_score(y, pv) - roc_auc_score(y, pd_)
    lo, hi = boot_ci(y, {"v": pv, "d": pd_}, groups, lambda yy, pp: roc_auc_score(yy, pp["v"]) - roc_auc_score(yy, pp["d"]), rng)
    results.append((cohort, split, mname, cond, "gap", "auroc_validation_minus_deployment", float(gap), float(lo), float(hi)))
    print(f"  [{cohort} {split:16s}] {mname:20s} {cond:10s} AUROC validation {roc_auc_score(y, pv):.3f}  "
          f"deployment {roc_auc_score(y, pd_):.3f}  gap {gap:+.3f} [{lo:+.3f}, {hi:+.3f}]")


def run_cohort(cur, cohort, results, preds_store, split_rows, design, frows):
    rng = np.random.default_rng(SEED)
    stays, feats, leak = build_features(cur, cohort)
    cols = [c for c in feats["as_of"].columns if c not in ("encounter_id", "patient_id", "y")]
    test, rule = split_held_out(stays, cohort, rng)
    dev = ~test
    y, groups = stays.y.values, stays.patient_id.values
    med = feats["as_of"].loc[dev, cols].median()   # imputation values learned on development data only
    X = {c: feats[c][cols].fillna(med).values for c in CONDITIONS}
    for pid, hid, t in stays[["patient_id", "hospital_id"]].assign(t=test).drop_duplicates("patient_id").itertuples(index=False):
        split_rows.append((pid, cohort, hid, "held_out_test" if t else "development"))
    R = REPEATS[cohort]
    for mname, make in models().items():
        for cond in CONDITIONS:
            # 1. development: repeated grouped cross-validation (model choice happens here)
            yd, Xd, Xa, gd = y[dev], X[cond][dev], X["as_of"][dev], groups[dev]
            oof_val, oof_dep = np.zeros((R, len(yd))), np.zeros((R, len(yd)))
            fold_auc = []
            for r in range(R):
                cv = StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=SEED + r)
                for tr, te in cv.split(Xd, yd, gd):
                    m = make().fit(Xd[tr], yd[tr])
                    oof_val[r, te] = m.predict_proba(Xd[te])[:, 1]
                    oof_dep[r, te] = m.predict_proba(Xa[te])[:, 1]
                fold_auc.append(roc_auc_score(yd, oof_val[r]))
            pv, pdp = oof_val.mean(0), oof_dep.mean(0)
            score(results, cohort, "cross_validation", mname, cond, yd, pv, pdp, gd, rng)
            results.append((cohort, "cross_validation", mname, cond, "validation", "auroc_sd_across_repeats", float(np.std(fold_auc)), None, None))
            # 2. held-out test: one model fitted on all development data, scored once on the locked test set
            m = make().fit(Xd, yd)
            tv, td = m.predict_proba(X[cond][test])[:, 1], m.predict_proba(X["as_of"][test])[:, 1]
            score(results, cohort, "held_out_test", mname, cond, y[test], tv, td, groups[test], rng)
            for i, (enc, pid) in enumerate(zip(stays.encounter_id[dev], gd)):
                preds_store.append((cohort, "cross_validation", mname, cond, enc, pid, int(yd[i]), float(pv[i]), float(pdp[i])))
            for i, (enc, pid) in enumerate(zip(stays.encounter_id[test], groups[test])):
                preds_store.append((cohort, "held_out_test", mname, cond, enc, pid, int(y[test][i]), float(tv[i]), float(td[i])))
    for split, mask in [("cross_validation", dev), ("held_out_test", test)]:
        prev = y[dev].mean()   # the baseline predicts the development prevalence for everyone
        results.append((cohort, split, "prevalence_baseline", "none", "validation", "auroc", 0.5, None, None))
        results.append((cohort, split, "prevalence_baseline", "none", "validation", "brier",
                        float(brier_score_loss(y[mask], np.full(mask.sum(), prev))), None, None))
    for cond in CONDITIONS:
        f = feats[cond]
        for c in cols:
            diff = (f[c].fillna(-999).values != feats["as_of"][c].fillna(-999).values).mean() * 100
            frows.append((cohort, c, cond, float(f.loc[f.y == 1, c].mean()), float(f.loc[f.y == 0, c].mean()), float(diff)))
    cur.execute("SELECT outcome_definition FROM loom.outcomes WHERE cohort = %s LIMIT 1", (cohort,))
    design += [(cohort, k, v) for k, v in {
        "task": cur.fetchone()[0],
        "index_time": "24 hours after admission, or discharge if sooner" if cohort == "mimic" else "24 hours after the first ICU admission",
        "stays": str(len(y)), "patients": str(len(np.unique(groups))), "events": str(int(y.sum())),
        "prevalence": f"{y.mean():.3f}",
        "development": f"{dev.sum()} stays, {len(np.unique(groups[dev]))} patients, {int(y[dev].sum())} events",
        "held_out_test": f"{test.sum()} stays, {len(np.unique(groups[test]))} patients, {int(y[test].sum())} events",
        "held_out_rule": rule,
        "cross_validation": f"StratifiedGroupKFold by patient, {FOLDS} folds x {R} repeats, development set only",
        "point_estimate": "cross-validation: metric of the out-of-fold prediction averaged over repeats; test: one model fitted on all development data",
        "confidence_interval": f"{BOOT} patient-level bootstrap resamples, 2.5th and 97.5th percentiles",
        "features": ", ".join(cols),
        "seed": str(SEED),
    }.items()]
    return pd.DataFrame(leak)


def main():
    conn = connect()
    cur = conn.cursor()
    results, preds_store, split_rows, design, frows, leaks = [], [], [], [], [], []
    for cohort in ["mimic", "eicu"]:
        leaks.append(run_cohort(cur, cohort, results, preds_store, split_rows, design, frows))
    leak = pd.concat(leaks)
    cur.execute("""
    DROP TABLE IF EXISTS rpt.model_results, rpt.model_predictions, rpt.leakage_audit, rpt.model_design, rpt.model_features, rpt.data_split;
    CREATE TABLE rpt.model_results (cohort TEXT, split TEXT, model TEXT, feature_condition TEXT, scored_on TEXT, metric TEXT,
                                    value DOUBLE PRECISION, ci95_low DOUBLE PRECISION, ci95_high DOUBLE PRECISION);
    CREATE TABLE rpt.model_predictions (cohort TEXT, split TEXT, model TEXT, feature_condition TEXT, encounter_id TEXT, patient_id TEXT,
                                        label INT, risk_validation DOUBLE PRECISION, risk_deployment DOUBLE PRECISION);
    CREATE TABLE rpt.leakage_audit (cohort TEXT, feature_condition TEXT, fact_type TEXT, facts_visible INT, facts_not_yet_recorded INT, stays_affected INT);
    CREATE TABLE rpt.model_design (cohort TEXT, key TEXT, value TEXT);
    CREATE TABLE rpt.model_features (cohort TEXT, feature TEXT, feature_condition TEXT, mean_with_outcome DOUBLE PRECISION,
                                     mean_without_outcome DOUBLE PRECISION, pct_stays_differs_from_as_of DOUBLE PRECISION);
    CREATE TABLE rpt.data_split (patient_id TEXT PRIMARY KEY, cohort TEXT, hospital_id TEXT, split TEXT);
    """)
    execute_values(cur, "INSERT INTO rpt.model_results VALUES %s", results)
    execute_values(cur, "INSERT INTO rpt.model_predictions VALUES %s", preds_store, page_size=5000)
    execute_values(cur, "INSERT INTO rpt.leakage_audit VALUES %s",
                   leak[["cohort", "condition", "fact_type", "facts_visible", "facts_not_yet_recorded", "stays_affected"]].itertuples(index=False, name=None))
    execute_values(cur, "INSERT INTO rpt.model_features VALUES %s", frows)
    execute_values(cur, "INSERT INTO rpt.model_design VALUES %s", design)
    execute_values(cur, "INSERT INTO rpt.data_split VALUES %s", split_rows)
    cur.execute("SELECT svault.record_event('system:evaluate','EVALUATION','rpt.model_results','*',%s)",
                (json.dumps({"rows": len(results), "cohorts": ["mimic", "eicu"]}),))
    conn.commit()
    print(leak.to_string(index=False))


if __name__ == "__main__":
    main()
