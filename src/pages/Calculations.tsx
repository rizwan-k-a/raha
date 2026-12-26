// Admin page: every calculation behind RAHA's numbers. Definitions and formulas come from database/EXPLAINER.md,
// the ETL code (database/etl/*.py), the SQL (database/sql, database/app) and notebooks 01-05. Every number the
// database can return is read live; static figures from the last local build are labelled with their source file.
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, FileCode2, Fingerprint, Play, RefreshCw } from "lucide-react";
import { api, verifyEntries } from "@/data/api";
import type { Assess, Overview, Result, Stay } from "@/data/types";
import { Card, HeadingLevel, LoadState, PageHead, fmt, human, short, useAsync } from "@/ui/kit";
import { HEADS } from "./heads";
import "./admin.css";

// ---------------------------------------------------------------- shared helpers (also used by System.tsx)
export function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  document.getElementById(`${id}-h`)?.focus({ preventScroll: true });
}

export function AdminSection({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return <section className="calc-section" id={id} aria-labelledby={`${id}-h`}>
    <div className="calc-section-head">
      <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>
      {intro && <p>{intro}</p>}
    </div>
    <HeadingLevel.Provider value={3}>{children}</HeadingLevel.Provider>
  </section>;
}

export function Source({ children }: { children: ReactNode }) {
  return <p className="calc-source"><FileCode2 size={14} aria-hidden="true" /><span>{children}</span></p>;
}

export function Toc({ base, items }: { base: string; items: { id: string; title: string }[] }) {
  return <nav className="calc-toc" aria-label="On this page">
    <ol>
      {items.map((s, i) => <li key={s.id}>
        <a href={`${base}/${s.id}`} onClick={(e) => { e.preventDefault(); scrollToSection(s.id); }}>
          <span className="n" aria-hidden="true">{i + 1}</span><span>{s.title}</span>
        </a>
      </li>)}
    </ol>
  </nav>;
}

export const COHORT_ORDER = ["eicu", "mimic"];
export const COHORT_NAME: Record<string, string> = { eicu: "eICU", mimic: "MIMIC-IV" };
const MODEL: Record<string, string> = { gradient_boosting: "Gradient-boosted trees", logistic_regression: "Logistic regression", prevalence_baseline: "Prevalence baseline" };
const MODEL_ORDER = ["gradient_boosting", "logistic_regression", "prevalence_baseline"];
const COND: Record<string, string> = { as_of: "as_of", event_time: "event_time", no_filter: "no_filter", none: "none" };
const COND_TEXT: Record<string, string> = {
  as_of: "recorded by the prediction time (RAHA)", event_time: "happened by the prediction time, even if written later",
  no_filter: "everything up to discharge", none: "no features",
};
const COND_ORDER = ["as_of", "event_time", "no_filter", "none"];
const SPLIT: Record<string, string> = { cross_validation: "Cross-validation (development set)", held_out_test: "Locked test set" };
const SPLIT_SHORT: Record<string, string> = { cross_validation: "in cross-validation", held_out_test: "on the locked test set" };
const SPLIT_ORDER = ["cross_validation", "held_out_test"];

export const n0 = (x: number | null | undefined) => (x == null ? "—" : x.toLocaleString("en-GB"));
const dp = (x: number | null | undefined, d = 3) => (x == null || Number.isNaN(x) ? "—" : x.toFixed(d).replace("-", "−"));
const sg = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(3)}`;
const ciOf = (r?: Result) => (r && r.ci95_low != null && r.ci95_high != null ? `${dp(r.ci95_low)} to ${dp(r.ci95_high)}` : "");
const excludesZero = (r: Result) => r.ci95_low != null && r.ci95_high != null && (r.ci95_low > 0 || r.ci95_high < 0);
const mins = (m: number) => (Math.abs(m) < 120 ? `${dp(m, 0)} min` : Math.abs(m) < 2880 ? `${dp(m / 60, 1)} h` : `${dp(m / 1440, 1)} d`);

const pick = (rows: Result[], cohort: string, split: string, model: string, cond: string, on: string, metric: string) =>
  rows.find((r) => r.cohort === cohort && r.split === split && r.model === model && r.feature_condition === cond && r.scored_on === on && r.metric === metric);
export const cohortsOf = (ov: Overview) => {
  const seen = [...new Set([...ov.results.map((r) => r.cohort), ...ov.design.map((d) => d.cohort)])];
  return seen.sort((a, b) => (COHORT_ORDER.indexOf(a) + 99 * +(COHORT_ORDER.indexOf(a) < 0)) - (COHORT_ORDER.indexOf(b) + 99 * +(COHORT_ORDER.indexOf(b) < 0)));
};
const design = (ov: Overview, cohort: string, key: string) => ov.design.find((d) => d.cohort === cohort && d.key === key)?.value;
const parseSet = (v?: string) => {
  const m = v?.match(/(\d+) stays, (\d+) patients, (\d+) events/);
  return m ? { stays: +m[1], patients: +m[2], events: +m[3] } : null;
};

export const phqBand = (t: number) => (t < 5 ? "minimal" : t < 10 ? "mild" : t < 15 ? "moderate" : t < 20 ? "moderately severe" : "severe");
const gadBand = (t: number) => (t < 5 ? "minimal" : t < 10 ? "mild" : t < 15 ? "moderate" : "severe");
const quantile = (sorted: number[], p: number) => {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
// Hanley & McNeil (1982) standard error of an AUROC with n1 positives and n0 negatives.
const hanleySE = (a: number, n1: number, n0: number) => {
  const q1 = a / (2 - a), q2 = (2 * a * a) / (1 + a);
  return Math.sqrt((a * (1 - a) + (n1 - 1) * (q1 - a * a) + (n0 - 1) * (q2 - a * a)) / (n1 * n0));
};

function Match({ ok }: { ok: boolean }) {
  return ok ? <span className="tag green">matches</span> : <span className="tag red">differs</span>;
}

// ---------------------------------------------------------------- worked example stay
type Example = {
  stay: Stay; total: number; asOf: number; byEvent: number; leaked: number; leakByType: [string, number][];
  lag: { n: number; median: number; p90: number; over1h: number } | null;
};
function buildExample(stay: Stay): Example {
  const t = stay.index;
  const facts = stay.facts;
  const late = facts.filter((f) => f[4] <= t && f[5] > t);
  const byType = new Map<string, number>();
  late.forEach((f) => byType.set(f[0], (byType.get(f[0]) ?? 0) + 1));
  const lags = facts.filter((f) => f[0] === "observation").map((f) => (f[5] - f[4]) / 60000).sort((a, b) => a - b);
  return {
    stay, total: facts.length,
    asOf: facts.filter((f) => f[5] <= t).length,
    byEvent: facts.filter((f) => f[4] <= t).length,
    leaked: late.length, leakByType: [...byType.entries()].sort((a, b) => b[1] - a[1]),
    lag: lags.length ? { n: lags.length, median: quantile(lags, 0.5), p90: quantile(lags, 0.9), over1h: lags.filter((x) => x > 60).length / lags.length } : null,
  };
}

// ---------------------------------------------------------------- calculation catalogue
type Ctx = { ov: Overview; ex: Example | null };
type Calc = {
  id: string; title: string; ref?: string; what: ReactNode; formula: string; inputs: string[]; source: string[]; why: ReactNode;
  live?: (c: Ctx) => ReactNode; needsStay?: boolean; staticNote?: ReactNode;
};

function scoreLive(a: Assess | undefined, ex: Example, kind: "PHQ-9" | "GAD-7") {
  if (!a) return <span>Stay <code>{ex.stay.encounter_id}</code> has no {kind}. Pick another stay above.</span>;
  const total = a.item_scores.reduce((s, x) => s + x, 0);
  const band = kind === "PHQ-9" ? phqBand(total) : gadBand(total);
  return <>
    <span>Stay <code>{ex.stay.encounter_id}</code>, {kind} <code>{a.assessment_id}</code>: items <code>[{a.item_scores.join(", ")}]</code></span>
    <span>Summed in this browser: <b>{total}</b>, band <b>{band}</b>. Stored: total {a.total_score}, band {a.severity_band}. <Match ok={total === a.total_score && band === a.severity_band} /></span>
    <span className="muted">Provenance: {a.source_dataset === "nhanes_2017_2018" ? `linked, NHANES respondent SEQN ${a.donor_seqn}` : a.source_dataset === "raha_build" ? "filled by the build rule" : human(a.source_dataset ?? "unknown")}.</span>
  </>;
}

const CALCS: Calc[] = [
  {
    id: "phq9", title: "PHQ-9 total and severity band", ref: "Kroenke, Spitzer & Williams (2001), J Gen Intern Med 16:606–613",
    what: "Nine questions about the last two weeks, each answered 0 (not at all) to 3 (nearly every day). The total runs from 0 to 27; higher means more depressive symptoms.",
    formula: `total = item1 + item2 + … + item9        each item 0–3, total 0–27

band  = minimal             if total < 5
        mild                if total < 10
        moderate            if total < 15
        moderately severe   if total < 20
        severe              otherwise`,
    inputs: ["loom.assessments.item_scores", "loom.assessments.total_score", "loom.assessments.severity_band", "loom.assessments.donor_seqn → staging.nhanes_dpq.dpq010 … dpq090"],
    source: ["database/etl/build.py · phq_band(), pick_donor()", "database/app/app_api.sql · raha_submit_checkin (same bands for new check-ins)", "notebooks/01_data_sources.ipynb · donor identity proof", "database/tests/test_database.py · test_linked_phq9_matches_nhanes_donor"],
    why: <>The most widely used depression questionnaire; the trend over time is a core risk signal. At a cut-off of 10, sensitivity and specificity were both 88% for major depression (EXPLAINER §2). For real patients the nine answers are one NHANES 2017–18 respondent's real answers, matched by sex and age band (18–39, 40–59, 60–79, 80+); a patient with a depression, self-harm or bipolar diagnosis gets a respondent who scored 10 or more.</>,
    needsStay: true,
    live: ({ ex }) => ex && scoreLive(ex.stay.assessments.find((a) => a.instrument === "PHQ-9"), ex, "PHQ-9"),
  },
  {
    id: "item9", title: "PHQ-9 item 9 safety flag", ref: "Simon et al. (2013), Psychiatric Services 64:1195–1202",
    what: "Item 9 asks about thoughts of being better off dead or of hurting oneself. Any answer above 0 raises a flag.",
    formula: `item9_positive = (item 9 > 0)            Python: sc[8] > 0

Yggdrasil rule: item9_positive AND a note statement that records
"no suicidal ideation" in the same stay  →  'contradicts' link, "Needs same-day clinician review"`,
    inputs: ["loom.assessments.item_scores", "loom.assessments.item9_positive", "ygg.relationships (relationship_type = 'contradicts')"],
    source: ["database/etl/build.py · build_text_and_scores(), link rules", "database/app/app_api.sql · raha_submit_checkin"],
    why: "Item 9 answers predicted later suicide attempts and deaths (Simon 2013). A positive answer means someone asks follow-up safety questions the same day, so the flag is stored, not recomputed on screen.",
    needsStay: true,
    live: ({ ex }) => {
      const a = ex?.stay.assessments.find((x) => x.instrument === "PHQ-9");
      if (!ex) return null;
      if (!a) return <span>Stay <code>{ex.stay.encounter_id}</code> has no PHQ-9.</span>;
      const flag = (a.item_scores[8] ?? 0) > 0;
      return <span>Item 9 of <code>{a.assessment_id}</code> = <b>{a.item_scores[8]}</b>, so the flag is <b>{flag ? "raised" : "not raised"}</b>. Stored item9_positive: {String(a.item9_positive)}. <Match ok={flag === a.item9_positive} /></span>;
    },
  },
  {
    id: "gad7", title: "GAD-7 total and band", ref: "Spitzer et al. (2006), Arch Intern Med 166:1092–1097",
    what: "Seven questions about worry and nervousness, each 0–3, total 0–21. In this database GAD-7 values are filled by a stated rule; they show how a score is stored and dated, not a patient's own answers.",
    formula: `total = item1 + … + item7                 each item 0–3, total 0–21
band  = minimal if total < 5 · mild if < 10 · moderate if < 15 · severe otherwise

Filled rule (seed 2026), only for a stay with an anxiety diagnosis or PHQ-9 ≥ 10:
  mean   = min(3, PHQ-9 total / 9 + 0.6 if anxiety diagnosis, else + 0)
  item_i = clip(round(Normal(mean, sd 0.8)), 0, 3)`,
    inputs: ["loom.assessments.item_scores (instrument = 'GAD-7')", "loom.assessments.total_score", "loom.assessments.severity_band", "loom.diagnoses.psych_group"],
    source: ["database/etl/build.py · gad_band(), build_text_and_scores()", "database/meta/data_dictionary.csv · provenance 'filled'"],
    why: "Anxiety often comes with depression and changes risk. At a cut-off of 10, sensitivity was 89% and specificity 82% (EXPLAINER §2).",
    needsStay: true,
    live: ({ ex }) => ex && scoreLive(ex.stay.assessments.find((a) => a.instrument === "GAD-7"), ex, "GAD-7"),
  },
  {
    id: "lag", title: "Recording lag",
    what: "How long after something happened the hospital system knew about it: the gap between a result's event time and the time it was recorded.",
    formula: `recording_lag_min = (recorded_at − event_time) / 60 s      generated column on loom.observations

rpt.recording_lag, per dataset × origin × test with at least 50 results:
  median    = percentile_cont(0.5) of recording_lag_min
  p90       = percentile_cont(0.9) of recording_lag_min
  % over 1h = 100 × mean(recording_lag_min > 60)
  % over 1d = 100 × mean(recording_lag_min > 1440)`,
    inputs: ["loom.observations.event_time", "loom.observations.recorded_at", "loom.observations.recording_lag_min", "MIMIC: charttime → event_time, storetime → recorded_at", "eICU: nursingchartoffset / nursingchartentryoffset; labresultoffset / labresultrevisedoffset"],
    source: ["database/sql/03_loom.sql · generated column", "database/sql/06_reporting.sql · rpt.recording_lag, rpt.recording_lag_buckets", "notebooks/02_temporal_loom_as_of.ipynb"],
    why: "It shows on real data that event time and recorded time differ, which is the whole reason an as-of filter is needed.",
    staticNote: <>Last local build (database/README.md, “Prove each claim”): MIMIC labs stored a median of 65 minutes after the sample (90th percentile 3 hours); eICU vitals 90th percentile 72 minutes; MIMIC diagnoses only at discharge; half of all eICU diagnosis entries, repeats included, more than 22 hours after ICU admission (first entry of each diagnosis in a stay: median 1.6 hours). rpt.recording_lag is not exposed to the browser.</>,
    needsStay: true,
    live: ({ ex }) => {
      if (!ex) return null;
      if (!ex.lag) return <span>Stay <code>{ex.stay.encounter_id}</code> has no lab or vital results in its window.</span>;
      return <span>Stay <code>{ex.stay.encounter_id}</code>: {n0(ex.lag.n)} lab and vital results. Median lag <b>{mins(ex.lag.median)}</b>, 90th percentile <b>{mins(ex.lag.p90)}</b>, <b>{dp(ex.lag.over1h * 100, 1)}%</b> recorded more than an hour later (computed in this browser with the same percentile_cont rule).</span>;
    },
  },
  {
    id: "asof", title: "As-of reconstruction and reconstruction exactness",
    what: "Rebuild a patient's record exactly as it stood at a past moment: only facts already written down by then. A fingerprint saved on that date proves the rebuild is exact.",
    formula: `record_as_of(p, t)         = loom.all_facts WHERE patient_id = p AND recorded_at ≤ t
record_by_event_time(p, t) = loom.all_facts WHERE patient_id = p AND event_time  ≤ t   (the shortcut)

record_digest(p, t) = SHA-256( string_agg(fact_type ‖ ':' ‖ fact_id ‖ '@' ‖ recorded_at (UTC, to the second), ','
                               ORDER BY recorded_at, fact_type, fact_id) )   over record_as_of(p, t)

checkpoint = 4 random dates per patient between the first and last recorded_at; digest stored at build time
exact      = stored digest = digest rebuilt now        (svault.verify_checkpoints)`,
    inputs: ["loom.all_facts.event_time", "loom.all_facts.recorded_at", "svault.asof_checkpoints.(patient_id, as_of, fact_count, digest)"],
    source: ["database/sql/05_asof.sql · record_as_of, record_by_event_time, record_digest, verify_checkpoints", "database/etl/build.py · build_checkpoints()", "notebooks/02_temporal_loom_as_of.ipynb", "test_rebuild_matches_every_checkpoint, test_as_of_never_returns_future_rows"],
    why: "It proves a past screen, such as what a doctor saw at handover, can be rebuilt fact for fact and is not quietly mixed with later knowledge.",
    staticNote: <>svault.verify_checkpoints() matched every stored checkpoint at the last local build (database/README.md; notebook 02). The function is not exposed to the browser, so this page cannot re-run it.</>,
    needsStay: true,
    live: ({ ov, ex }) => <>
      <span><b>{n0(ov.counts.checkpoints)}</b> checkpoints stored now (svault.asof_checkpoints, live).</span>
      {ex && <span>Stay <code>{ex.stay.encounter_id}</code> at its prediction time {fmt(ex.stay.index)} UTC: as-of view <b>{n0(ex.asOf)}</b> facts, event-time view <b>{n0(ex.byEvent)}</b> facts, of {n0(ex.total)} in the stay window.</span>}
    </>,
  },
  {
    id: "leak", title: "Leak count",
    what: "How many facts a feature condition lets a model see that were not yet recorded at the prediction time.",
    formula: `leak(condition) = count of facts visible under the condition with recorded_at > index_time

visible(as_of)      : recorded_at ≤ index_time
visible(event_time) : event_time  ≤ index_time
visible(no_filter)  : event_time  ≤ discharge_time`,
    inputs: ["loom.all_facts.(event_time, recorded_at)", "loom.outcomes.(index_time, discharge_time)", "rpt.leakage_audit.(facts_visible, facts_not_yet_recorded, stays_affected)"],
    source: ["database/etl/evaluate.py · visible(), build_features()", "notebooks/05_leakage_experiment.ipynb", "test_as_of_never_returns_future_rows (every patient × 20 dates), test_event_time_shortcut_does_leak"],
    why: "Any number above 0 means a model could see the future. The as-of condition must be 0; the shortcut test proves the check is able to fail.",
    needsStay: true,
    live: ({ ex }) => ex && <span>Stay <code>{ex.stay.encounter_id}</code>: the event-time shortcut shows <b>{n0(ex.leaked)}</b> facts that were not yet recorded at {fmt(ex.stay.index)} UTC{ex.leakByType.length ? ` (${ex.leakByType.map(([t, n]) => `${n} ${t}`).join(", ")})` : ""}; as-of shows 0 by construction. Facts are limited to the stay window returned by raha_stay.</span>,
  },
  {
    id: "auroc", title: "AUROC", ref: "Hanley & McNeil (1982), Radiology 143:29–36",
    what: "Take one stay that had the outcome and one that did not. AUROC is how often the model gives the first a higher risk. 0.5 is a coin toss, 1.0 is perfect.",
    formula: `AUROC = P(score of a random positive > score of a random negative), ties count ½
      = 1 / (n1 · n0) · Σ_pos Σ_neg [ 1(s_i > s_j) + ½ · 1(s_i = s_j) ]          sklearn roc_auc_score

Hanley–McNeil standard error (shown for comparison; stored intervals are bootstrap):
  Q1 = A / (2 − A)      Q2 = 2A² / (1 + A)
  SE = √[ (A(1 − A) + (n1 − 1)(Q1 − A²) + (n0 − 1)(Q2 − A²)) / (n1 · n0) ]`,
    inputs: ["rpt.model_predictions.(y, risk_validation, risk_deployment)", "rpt.model_results (metric = 'auroc')"],
    source: ["database/etl/evaluate.py · score()", "notebooks/05_leakage_experiment.ipynb"],
    why: "It measures how well a model ranks people by risk, the number most papers report. It says nothing about whether the probabilities are believable, so the Brier score sits beside it.",
    live: ({ ov }) => cohortsOf(ov).map((c) => {
      const r = pick(ov.results, c, "held_out_test", "gradient_boosting", "as_of", "deployment", "auroc");
      const t = parseSet(design(ov, c, "held_out_test"));
      if (!r) return null;
      const se = t ? hanleySE(r.value, t.events, t.stays - t.events) : NaN;
      return <span key={c}>{COHORT_NAME[c] ?? c}, gradient-boosted trees, as_of, locked test: AUROC <b>{dp(r.value)}</b> (bootstrap 95% CI {ciOf(r)}).
        {t && <> Hanley–McNeil with {t.events} positives and {t.stays - t.events} negatives: SE {dp(se)}, A ± 1.96·SE = {dp(r.value - 1.96 * se)} to {dp(r.value + 1.96 * se)} (computed here).</>}</span>;
    }),
  },
  {
    id: "brier", title: "Brier score", ref: "Brier (1950), Monthly Weather Review 78:1–3",
    what: "The average squared gap between the predicted chance and what happened. Lower is better.",
    formula: `Brier = (1 / n) · Σ (p_i − y_i)²          p_i predicted risk, y_i ∈ {0, 1}          sklearn brier_score_loss`,
    inputs: ["rpt.model_predictions.(y, risk_validation, risk_deployment)", "rpt.model_results (metric = 'brier')"],
    source: ["database/etl/evaluate.py · score()"],
    why: "AUROC ignores whether the probabilities are believable. Always compare with the prevalence baseline, which predicts the average rate for everyone.",
    live: ({ ov }) => cohortsOf(ov).flatMap((c) => SPLIT_ORDER.map((s) => {
      const m = pick(ov.results, c, s, "gradient_boosting", "as_of", "deployment", "brier");
      const b = pick(ov.results, c, s, "prevalence_baseline", "none", "validation", "brier");
      if (!m || !b) return null;
      return <span key={c + s}>{COHORT_NAME[c] ?? c} {SPLIT_SHORT[s]}: gradient-boosted trees (as_of) <b>{dp(m.value)}</b> vs baseline <b>{dp(b.value)}</b>, {m.value < b.value ? "better than" : "worse than"} predicting the average.</span>;
    })),
  },
  {
    id: "calibration", title: "Calibration slope", ref: "Van Calster et al. (2019), BMC Medicine 17:230",
    what: "Whether predicted risks are too extreme or too timid. A model can rank well and still overstate risk.",
    formula: `p' = clip(p, 10⁻⁶, 1 − 10⁻⁶)
fit   logit P(y = 1) = a + b · log(p' / (1 − p'))       LogisticRegression, C = 10⁶ (practically unpenalised)
slope = b          1.0 ideal · below 1: predictions too extreme · above 1: too timid`,
    inputs: ["rpt.model_predictions.(y, risk_validation, risk_deployment)", "rpt.model_results (metric = 'calibration_slope')"],
    source: ["database/etl/evaluate.py · calib_slope(), score()"],
    why: "A leaky model looks confident in testing and is over-confident when used for real.",
    staticNote: <>Not live: raha_overview returns only AUROC, Brier and the gap. Last local build (database/EXPLAINER.md §6): as-of gradient-boosted trees 0.91 in cross-validation and 1.04 on the eICU locked test; leaky models used for real 0.51 to 0.63.</>,
  },
  {
    id: "gap", title: "Leakage gap", ref: "Kaufman, Rosset & Perlich (2012), ACM TKDD 6(4):15",
    what: "RAHA's main claim in one number: the score a model reports in testing minus its score on only what was known at the prediction time.",
    formula: `gap = AUROC(validation) − AUROC(deployment)

validation = the model scored on features built under its own condition      ("in testing")
deployment = the same model scored on as_of features                         ("on what was known")
as_of      : validation = deployment, so the gap is 0 by design`,
    inputs: ["rpt.model_results (scored_on = 'gap', metric = 'auroc_validation_minus_deployment')", "rpt.model_predictions.(risk_validation, risk_deployment)"],
    source: ["database/etl/evaluate.py · score()", "notebooks/05_leakage_experiment.ipynb"],
    why: "A big gap means the test was quietly cheating: a team would promise more than the model delivers.",
    live: ({ ov }) => cohortsOf(ov).flatMap((c) => SPLIT_ORDER.map((s) => {
      const g = pick(ov.results, c, s, "gradient_boosting", "no_filter", "gap", "auroc_validation_minus_deployment");
      if (!g) return null;
      return <span key={c + s}>{COHORT_NAME[c] ?? c} {SPLIT_SHORT[s]}, gradient-boosted trees, no_filter: gap <b>{sg(g.value)}</b> (95% CI {ciOf(g)}){excludesZero(g) ? ", interval excludes 0" : ", interval includes 0"}.</span>;
    })),
  },
  {
    id: "ci", title: "95% confidence interval (patient-level bootstrap)", ref: "Efron (1979), Annals of Statistics 7:1–26",
    what: "How sure we can be with a finite sample: if the study were repeated on new patients like these, the true value would usually fall in this range.",
    formula: `repeat B times:
  draw patients with replacement (as many as the set has)
  take every stay of each drawn patient
  skip the draw if it holds only one outcome class
  compute the metric on the drawn stays
CI = 2.5th and 97.5th percentiles of the kept values
For the gap, both risk columns are resampled together and the difference is recomputed per draw.`,
    inputs: ["rpt.model_predictions.patient_id (the resampling unit)", "rpt.model_predictions.(y, risk_validation, risk_deployment)", "rpt.model_results.(ci95_low, ci95_high)"],
    source: ["database/etl/evaluate.py · boot_ci()"],
    why: "Stays of the same patient are not independent, so patients, not stays, are resampled; otherwise intervals would be too narrow.",
    live: ({ ov }) => cohortsOf(ov).map((c) => <span key={c}>{COHORT_NAME[c] ?? c}: {design(ov, c, "confidence_interval") ?? "—"} <span className="muted">(rpt.model_design)</span></span>),
  },
  {
    id: "cv", title: "Cross-validation and the locked test set",
    what: "How each point estimate is produced without the test set ever influencing the model.",
    formula: `locked test set drawn first (rule in rpt.model_design.held_out_rule); never used for fitting or tuning
missing values filled with medians from the development set (as_of features) only

for r in 1 … R:
  split development patients into 5 folds, stratified by outcome, grouped by patient
  (StratifiedGroupKFold, random_state = seed + r); fit on 4 folds, predict the 5th
cross-validation estimate = metric of the out-of-fold risk averaged over the R repeats
locked-test estimate      = one model fitted on all development data, scored once

models: logistic regression (StandardScaler, L2, C = 0.1, max_iter 2000)
        gradient-boosted trees (150 trees, depth 2, learning rate 0.05, subsample 0.8)`,
    inputs: ["rpt.data_split.(patient_id, cohort, hospital_id, split)", "rpt.model_design (cross_validation, held_out_rule, development, held_out_test)", "rpt.model_features"],
    source: ["database/etl/evaluate.py · split_held_out(), run_cohort(), models()"],
    why: "Grouping by patient stops the same person appearing in training and scoring; whole unseen hospitals in the eICU test check that results travel.",
    live: ({ ov }) => cohortsOf(ov).map((c) => <span key={c}>{COHORT_NAME[c] ?? c}: {design(ov, c, "cross_validation") ?? "—"}. Development {design(ov, c, "development") ?? "—"}; locked test {design(ov, c, "held_out_test") ?? "—"}.</span>),
  },
  {
    id: "baseline", title: "Prevalence baseline",
    what: "A model that knows nothing: it predicts the development-set outcome rate for every stay. Any real model must beat it.",
    formula: `p_dev = development events / development stays
prediction for every stay = p_dev        →  AUROC = 0.5 (it cannot rank)
Brier, cross-validation = p_dev · (1 − p_dev)
Brier, locked test      = q · (1 − p_dev)² + (1 − q) · p_dev²        q = test events / test stays`,
    inputs: ["rpt.model_design (development, held_out_test)", "rpt.model_results (model = 'prevalence_baseline')"],
    source: ["database/etl/evaluate.py · run_cohort()"],
    why: "Brier scores only mean something next to this number; a model with a worse Brier than the baseline is not useful, however good its AUROC looks.",
    live: ({ ov }) => cohortsOf(ov).map((c) => {
      const dev = parseSet(design(ov, c, "development")), test = parseSet(design(ov, c, "held_out_test"));
      const bcv = pick(ov.results, c, "cross_validation", "prevalence_baseline", "none", "validation", "brier");
      const bt = pick(ov.results, c, "held_out_test", "prevalence_baseline", "none", "validation", "brier");
      if (!dev || !bcv) return null;
      const p = dev.events / dev.stays;
      const cv = p * (1 - p);
      const q = test ? test.events / test.stays : NaN;
      const tb = q * (1 - p) ** 2 + (1 - q) * p * p;
      return <span key={c}>{COHORT_NAME[c] ?? c}: p_dev = {dev.events}/{dev.stays} = {dp(p, 4)}. Recomputed here: Brier {dp(cv, 4)} (cross-validation){test && bt ? `, ${dp(tb, 4)} (locked test)` : ""}; stored {dp(bcv.value, 4)}{bt ? ` and ${dp(bt.value, 4)}` : ""}. <Match ok={Math.abs(cv - bcv.value) < 5e-4 && (!bt || !test || Math.abs(tb - bt.value) < 5e-4)} /></span>;
    }),
  },
  {
    id: "risk", title: "Risk for one stay: in use vs in testing",
    what: "For one stay in the experiment, the gradient-boosted trees' predicted risk under each feature condition, as a paper would report it and as a live system would see it.",
    formula: `for feature condition c ∈ {as_of, event_time, no_filter}:
  in_testing(c) = risk_validation   model trained under c, fed features built under c
  in_use(c)     = risk_deployment   the same model, fed as_of features (what was known)
as_of: in_testing = in_use
development stays: out-of-fold risk averaged over repeats; locked-test stays: the one final model`,
    inputs: ["rpt.model_predictions.(encounter_id, model = 'gradient_boosting', feature_condition, risk_validation, risk_deployment)"],
    source: ["database/etl/evaluate.py · run_cohort() (preds_store)", "database/app/app_api.sql · raha_stay → risk"],
    why: "It turns the leakage gap into one person's number. Authored demonstration cases have no outcome and no split, so they have no risk.",
    needsStay: true,
    live: ({ ex }) => {
      if (!ex) return null;
      const keys = COND_ORDER.filter((k) => ex.stay.risk[k]);
      if (!keys.length) return <span>Stay <code>{ex.stay.encounter_id}</code> has no stored prediction.</span>;
      return keys.map((k) => {
        const r = ex.stay.risk[k];
        return <span key={k}><code>{k}</code>: in testing <b>{dp(r.in_testing * 100, 1)}%</b>, in use <b>{dp(r.in_use * 100, 1)}%</b>, difference {dp((r.in_testing - r.in_use) * 100, 1)} points.</span>;
      });
    },
  },
  {
    id: "outcome", title: "Outcome labels (never filled)",
    what: "The real outcome each stay is scored against, and the moment the prediction is made.",
    formula: `MIMIC-IV : label = new hospital or ED encounter, or death, within 30 days of discharge
           index_time = min(admit_time + 24 h, discharge_time)
eICU     : label = death before hospital discharge (published discharge status)
           index_time = first ICU admission + 24 h; only stays still in hospital then`,
    inputs: ["loom.outcomes.(label, outcome_type, admit_time, index_time, discharge_time, cohort)", "loom.encounters", "staging.eicu_patient"],
    source: ["database/etl/build.py", "test_outcomes_are_never_filled"],
    why: "If outcomes were generated, every score above would be meaningless. The test recomputes every MIMIC label and checks every eICU label against the published file.",
    needsStay: true,
    live: ({ ov, ex }) => <>
      {cohortsOf(ov).map((c) => <span key={c}>{COHORT_NAME[c] ?? c}: {design(ov, c, "task") ?? "—"}; prediction at {design(ov, c, "index_time") ?? "—"}.</span>)}
      {ex && <span>Stay <code>{ex.stay.encounter_id}</code>: label <b>{ex.stay.label == null ? "none" : String(ex.stay.label)}</b>{ex.stay.outcome_type ? ` (${human(ex.stay.outcome_type)})` : ""}.</span>}
    </>,
  },
  {
    id: "attribution", title: "Statement attribution",
    what: "Each statement extracted from a note or check-in is labelled with what it is about, whether it is asserted or negated, and who said it.",
    formula: `per sentence of a source document:
  concept_code     = lexicon match (e.g. suicidal_ideation, alcohol_use)
  assertion_status = present | negated | possible | historical      cue rules (NegEx-style)
  attributed_to    = clinician_observed | patient_reported | family_reported | ai_generated
  confidence       = 0.9 if clinician_observed or ai_generated, otherwise 0.75`,
    inputs: ["loom.evidence_records.(concept_code, assertion_status, attributed_to, confidence, extraction_method)", "loom.source_documents.content_text"],
    source: ["database/etl/build.py · extract()", "notebooks/03_yggdrasil_links.ipynb"],
    why: "A patient's own report and a clinician's note can disagree; the record keeps who said what so the disagreement stays visible.",
    staticNote: <>Accuracy on this real text is not measured yet: MTSamples and Counsel Chat have no gold labels (database/EXPLAINER.md §8).</>,
    needsStay: true,
    live: ({ ov, ex }) => <>
      <span><b>{n0(ov.counts.statements)}</b> statements in loom.evidence_records (live).</span>
      {ex && <span>Stay <code>{ex.stay.encounter_id}</code>: {ex.stay.evidence.length ? Object.entries(ex.stay.evidence.reduce<Record<string, number>>((m, e) => ({ ...m, [e.attributed_to]: (m[e.attributed_to] ?? 0) + 1 }), {})).map(([k, v]) => `${v} ${human(k).toLowerCase()}`).join(", ") : "no extracted statements"}.</span>}
    </>,
  },
  {
    id: "chain", title: "Audit hash chain", ref: "Haber & Stornetta (1991), J Cryptology 3:99–111",
    what: "Every write adds an entry to an append-only log, and each entry carries a fingerprint of the one before it, so changing any old entry breaks every fingerprint after it.",
    formula: `payload_n       = previous_hash | audit_id | occurred_at (UTC, microseconds) | actor_id | action
                  | resource_type | resource_id | details (JSON)
current_hash_n  = SHA-256(payload_n)                64 hex characters
previous_hash_n = current_hash_(n−1)                first entry: 64 zeros

verify_chain: walk every entry in audit_id order; an entry is broken if
  previous_hash ≠ the prior entry's current_hash, or current_hash ≠ SHA-256(payload)`,
    inputs: ["svault.audit_events.(audit_id, occurred_at, actor_id, action, resource_type, resource_id, details, previous_hash, current_hash)"],
    source: ["database/sql/04_ygg_vault.sql · event_payload, sha256_hex, chain_before_insert (advisory lock), verify_chain, chain_status", "database/app/app_api.sql · raha_verify_chain", "notebooks/04_sovereign_vault_tamper.ipynb", "test_audit_chain_is_valid, test_tampering_with_audit_entry_is_detected"],
    why: "An edit cannot hide: the check names the first broken entry. UPDATE, DELETE and TRUNCATE on the log are rejected by triggers.",
    staticNote: <>Notebook 04 (last local build): 30 of 30 random edits were detected at the exact entry.</>,
    live: ({ ov }) => ov.head
      ? <span>Head entry <b>#{n0(ov.head.audit_id)}</b> at {fmt(ov.head.at)} UTC, hash <code>{short(ov.head.hash, 16)}…</code>. Run the full check in <a href="#/panel/calc/calc-chain" onClick={(e) => { e.preventDefault(); scrollToSection("calc-chain"); }}>Chain check</a>.</span>
      : <span>The audit log is empty.</span>,
  },
];

// ---------------------------------------------------------------- static tables (labelled with their source)
const SCHEMAS: { name: string; layer: string; purpose: string; tables: string[]; counts: [string, string][]; filled: string; read: string }[] = [
  { name: "staging", layer: "Raw landing", purpose: "The public files exactly as downloaded, so every later row can be traced back.", tables: ["mimic_patient", "mimic_encounter", "mimic_condition", "mimic_observation", "mimic_medication_request", "eicu_patient", "eicu_diagnosis", "eicu_lab", "eicu_vital", "eicu_medication", "mtsamples", "counsel_chat_question", "nhanes_dpq", "nhanes_demo"], counts: [], filled: "sql/02_staging.sql, etl/download.py, etl/stage.py", read: "01_data_sources (identity proofs)" },
  { name: "meta", layer: "Provenance", purpose: "Source list with licences and file hashes; a data dictionary that labels every column sourced, linked, derived or filled.", tables: ["sources", "data_dictionary", "build_info"], counts: [], filled: "sql/01_schemas.sql, etl/build.py", read: "01_data_sources" },
  { name: "loom", layer: "Temporal Loom", purpose: "Patients, stays, diagnoses, labs and vitals, medications, notes, PHQ-9 and GAD-7, extracted statements and outcomes. Every fact has event_time and recorded_at; documents, assessments and statements are append-only.", tables: ["patients", "clinicians", "encounters", "diagnoses", "observations", "medications", "source_documents", "assessments", "evidence_records", "outcomes", "all_facts (view)", "record_as_of()", "record_by_event_time()", "record_digest()"], counts: [["patients", "loom.patients"], ["stays", "loom.outcomes"], ["observations", "loom.observations"], ["statements", "loom.evidence_records"]], filled: "sql/03_loom.sql, sql/05_asof.sql, etl/build.py; check-ins via raha_submit_checkin", read: "02_temporal_loom_as_of, 03_yggdrasil_links" },
  { name: "ygg", layer: "Yggdrasil", purpose: "Typed, append-only links between facts: supports, contradicts, corrects, supersedes, derived_from, refers_to.", tables: ["relationships"], counts: [], filled: "sql/04_ygg_vault.sql, etl/build.py", read: "03_yggdrasil_links" },
  { name: "svault", layer: "Sovereign Vault", purpose: "Hash-chained, append-only audit log written by triggers; document hash manifests; as-of checkpoints and the functions that verify them.", tables: ["audit_events", "integrity_manifests", "asof_checkpoints", "verify_chain()", "chain_status()", "verify_documents()", "verify_checkpoints()"], counts: [["audit_events", "svault.audit_events"], ["checkpoints", "svault.asof_checkpoints"]], filled: "sql/04_ygg_vault.sql (triggers), sql/05_asof.sql, etl/build.py", read: "04_sovereign_vault_tamper, 02_temporal_loom_as_of" },
  { name: "rpt", layer: "Reporting", purpose: "Flat views for Power BI and the API, plus the leakage experiment's result tables.", tables: ["dim_patient", "fact_stay", "fact_diagnosis", "fact_assessment", "fact_document", "fact_evidence", "fact_relationship", "recording_lag", "recording_lag_buckets", "provenance_rows", "integrity_status", "patient_timeline", "model_results", "model_predictions", "model_design", "model_features", "leakage_audit", "data_split"], counts: [], filled: "sql/06_reporting.sql (views), etl/evaluate.py (model_* tables)", read: "05_leakage_experiment, Power BI" },
  { name: "app", layer: "Web app layer", purpose: "Tables only this website writes, behind row-level security; the browser reaches the data only through nine raha_* functions.", tables: ["showcase", "authored_profiles", "handovers", "handover_acceptances", "handover_audit", "stay_hours", "stay_window()", "raha_* (9 functions)"], counts: [["handovers", "app.handovers"]], filled: "app/app_api.sql, authored/authored_cases.sql", read: "This website (Supabase RPC)" },
];

const COUNTS: { key: string; label: string; what: string; sql: string; why: string }[] = [
  { key: "patients", label: "Patients", what: "Everyone in the record: real MIMIC-IV and eICU patients plus the authored demonstration cases.", sql: "SELECT count(*) FROM loom.patients", why: "The denominator for every per-patient check, such as 4 checkpoints per patient." },
  { key: "real_patients", label: "Real patients", what: "Patients copied unchanged from the two public datasets.", sql: "… WHERE source_dataset IN ('mimic_iv_demo_fhir', 'eicu_crd_demo')", why: "Only these patients can enter the leakage experiment; nothing about their outcomes is invented." },
  { key: "authored_patients", label: "Authored cases", what: "Indian demonstration patients written for the app.", sql: "… WHERE source_dataset = 'raha_authored'", why: "They have no outcome and no split, so no model ever trains or tests on them." },
  { key: "hospitals", label: "Hospitals", what: "Distinct hospitals the real patients came from (eICU hospitals plus BIDMC for MIMIC-IV).", sql: "SELECT count(DISTINCT hospital_id) FROM loom.patients WHERE source_dataset <> 'raha_authored'", why: "Lets the eICU locked test use whole hospitals the model never saw." },
  { key: "stays", label: "Stays with an outcome", what: "Hospital stays with a real outcome label and a prediction time.", sql: "SELECT count(*) FROM loom.outcomes", why: "The unit every model is scored on; labels are derived from sourced data and never filled." },
  { key: "observations", label: "Lab and vital results", what: "Results with two real timestamps: when measured and when recorded.", sql: "SELECT count(*) FROM loom.observations", why: "The two timestamps make recording lag and the as-of filter measurable on real data." },
  { key: "statements", label: "Extracted statements", what: "Statements pulled from notes and check-ins, each attributed to who said it.", sql: "SELECT count(*) FROM loom.evidence_records", why: "Evidence a clinician can trace to its document, author and time." },
  { key: "checkpoints", label: "As-of checkpoints", what: "Saved fingerprints of a patient's record on a past date.", sql: "SELECT count(*) FROM svault.asof_checkpoints", why: "verify_checkpoints() rebuilds each one; all must match exactly." },
  { key: "audit_events", label: "Audit entries", what: "Entries in the hash-chained audit log.", sql: "SELECT count(*) FROM svault.audit_events", why: "Every load step, check-in and handover adds one; the chain check walks all of them." },
  { key: "handovers", label: "Sealed handovers", what: "Handovers written from the doctor screen, each with a SHA-256 of its body.", sql: "SELECT count(*) FROM app.handovers", why: "Shows that writes from the app land in the same audited chain." },
];

const LEAK_AUDIT: [string, string, string, string, string, string][] = [
  ["both", "as_of", "0", "0", "0", "0"],
  ["MIMIC-IV", "event_time", "4,200", "871", "36", "409"],
  ["MIMIC-IV", "no_filter", "4,210", "121,989", "9,759", "409"],
  ["eICU", "event_time", "10,832", "2,465", "151", "349"],
  ["eICU", "no_filter", "13,055", "386,036", "25,520", "369"],
];

const TESTS: [string, string][] = [
  ["test_sourced_counts_match_staging", "No MIMIC or eICU row is silently dropped between staging and loom."],
  ["test_as_of_never_returns_future_rows", "Every patient × 20 dates: the as-of view returns 0 rows recorded after the date."],
  ["test_event_time_shortcut_does_leak", "Control: the event-time shortcut does return later-recorded facts, so the leak test can fail."],
  ["test_rebuild_matches_every_checkpoint", "Every stored as-of checkpoint is rebuilt exactly."],
  ["test_correction_adds_rows_and_keeps_original", "A correction appends a new row and a corrects link; the original stays."],
  ["test_history_cannot_be_edited [UPDATE loom.source_documents]", "Editing a note's text is rejected."],
  ["test_history_cannot_be_edited [DELETE loom.evidence_records]", "Deleting an extracted statement is rejected."],
  ["test_history_cannot_be_edited [UPDATE ygg.relationships]", "Changing a link's type is rejected."],
  ["test_history_cannot_be_edited [UPDATE svault.audit_events]", "Editing an audit entry is rejected."],
  ["test_history_cannot_be_edited [DELETE svault.audit_events]", "Deleting an audit entry is rejected."],
  ["test_history_cannot_be_edited [TRUNCATE svault.audit_events]", "Emptying the audit log is rejected."],
  ["test_audit_chain_is_valid", "Every hash links to the one before."],
  ["test_tampering_with_audit_entry_is_detected", "Bypassing the trigger and editing entry 500 is caught, and entry 500 is named."],
  ["test_tampering_with_document_is_detected", "Editing one note's text is caught, and that note is named."],
  ["test_every_column_has_provenance", "Every loom, ygg and svault column is in the data dictionary."],
  ["test_outcomes_are_never_filled", "Every MIMIC label is recomputed from encounters and deaths; every eICU label equals the published discharge status."],
  ["test_linked_phq9_matches_nhanes_donor", "Every PHQ-9 equals its NHANES respondent's published answers."],
  ["test_linked_text_is_unchanged", "Every note equals its MTSamples source text."],
];

const DESIGN_LABEL: Record<string, string> = {
  task: "Outcome (real, never filled)", index_time: "Prediction time", stays: "Stays", patients: "Patients", events: "Stays with the outcome",
  prevalence: "Outcome rate", development: "Development set", held_out_test: "Locked test set", held_out_rule: "How the locked test was drawn",
  cross_validation: "Cross-validation", point_estimate: "Point estimate", confidence_interval: "95% confidence interval", features: "Features", seed: "Random seed",
};
const DESIGN_ORDER = Object.keys(DESIGN_LABEL);

export const SECTIONS = [
  { id: "calc-sources", title: "Where the numbers come from" },
  { id: "calc-schemas", title: "The database, table by table" },
  { id: "calc-counts", title: "Every number on screen" },
  { id: "calc-formulas", title: "Calculations" },
  { id: "calc-design", title: "Study design" },
  { id: "calc-results", title: "Results, explained" },
  { id: "calc-leakage", title: "Leakage audit" },
  { id: "calc-tests", title: "The 18 database tests" },
  { id: "calc-chain", title: "Chain check" },
];

// ---------------------------------------------------------------- computed findings
function findings(rows: Result[], cohort: string): string[] {
  const out: string[] = [];
  const gaps = SPLIT_ORDER.map((s) => [s, pick(rows, cohort, s, "gradient_boosting", "no_filter", "gap", "auroc_validation_minus_deployment")] as const)
    .filter((x): x is readonly [string, Result] => !!x[1]);
  if (gaps.length) {
    const parts = gaps.map(([s, r], i) => `${i ? "and by " : "by "}${sg(r.value)} (95% CI ${ciOf(r)}) ${SPLIT_SHORT[s]}`);
    const verb = gaps[0][1].value >= 0 ? "inflated" : "lowered";
    const ex = gaps.filter(([, r]) => excludesZero(r));
    const tail = ex.length === gaps.length ? (gaps.length > 1 ? "Both intervals exclude zero." : "The interval excludes zero.")
      : ex.length ? `Only the ${ex.map(([s]) => (s === "cross_validation" ? "cross-validation" : "locked-test")).join(" and ")} interval excludes zero.`
        : "No interval excludes zero, so this cohort cannot show the gap on its own.";
    out.push(`Ignoring recording time (no_filter) ${verb} gradient-boosted trees' AUROC ${parts.join(" ")}. ${tail}`);
  }
  const honest = SPLIT_ORDER.map((s) => [s, pick(rows, cohort, s, "gradient_boosting", "as_of", "deployment", "auroc")] as const)
    .filter((x): x is readonly [string, Result] => !!x[1]);
  if (honest.length) {
    const txt = honest.map(([s, r]) => `${dp(r.value)} (${ciOf(r)}) ${SPLIT_SHORT[s]}`).join(" and ");
    const chance = honest.filter(([, r]) => r.ci95_low != null && r.ci95_low <= 0.5);
    out.push(`Scored only on what was recorded by the prediction time (as_of), the same model reached AUROC ${txt}; ${chance.length === 0 ? "every interval sits above 0.5, so it ranks better than chance."
      : `the ${chance.map(([s]) => (s === "cross_validation" ? "cross-validation" : "locked-test")).join(" and ")} interval includes 0.5, so it is not clearly better than chance.`}`);
  }
  const et = rows.filter((r) => r.cohort === cohort && r.feature_condition === "event_time" && r.scored_on === "gap");
  if (et.length) {
    const max = Math.max(...et.map((r) => Math.abs(r.value)));
    const ex = et.filter(excludesZero).length;
    out.push(`The event-time shortcut moved AUROC by at most ${dp(max)} across ${et.length} model and split combinations; ${ex === 0 ? "every interval includes zero" : `${ex} of ${et.length} intervals exclude zero`}.`);
  }
  const briers = SPLIT_ORDER.map((s) => [s, pick(rows, cohort, s, "gradient_boosting", "as_of", "deployment", "brier"), pick(rows, cohort, s, "prevalence_baseline", "none", "validation", "brier")] as const);
  const bt = briers.filter(([, m, b]) => m && b).map(([s, m, b]) => `${dp(m!.value)} vs ${dp(b!.value)} ${SPLIT_SHORT[s]}`);
  if (bt.length) out.push(`Brier score of the as-of model against the prevalence baseline (lower is better): ${bt.join("; ")}.`);
  return out;
}

// ---------------------------------------------------------------- page
export function Calculations() {
  const ov = useAsync(() => api.overview(), []);
  // The sections below are long; rendering them as deferred work keeps the main thread free while they build.
  const ovShown = useDeferredValue(ov.data);
  const stays = useAsync(() => api.stays(), []);
  const real = useMemo(() => (stays.data ?? []).filter((s) => !s.authored), [stays.data]);
  const [enc, setEnc] = useState<string | null>(null);
  const chosen = enc ?? (real.find((s) => s.cohort === "mimic") ?? real[0])?.encounter_id ?? null;
  const stay = useAsync(() => (chosen ? api.stay(chosen) : Promise.resolve(null)), [chosen]);
  const ex = useMemo(() => (stay.data ? buildExample(stay.data) : null), [stay.data]);

  return <div className="calc-page">
    <PageHead {...HEADS.calc} />
    <Toc base="#/panel/calc" items={SECTIONS} />

    <AdminSection id="calc-sources" title="Where the numbers come from"
      intro="Five public datasets are downloaded, loaded and checked by the build scripts into a PostgreSQL database. The browser reads that database only through read functions; this page then recomputes what it can in front of you.">
      <ol className="calc-pipe" aria-label="From raw data to this page">
        <li><b>Public data</b><span>MIMIC-IV demo (FHIR), eICU demo, MTSamples, Counsel Chat, NHANES 2017–18. etl/download.py records each file's SHA-256.</span></li>
        <li><b>Build</b><span>etl/stage.py → build.py → evaluate.py fill staging, loom, ygg, svault, rpt and meta; app/app_api.sql adds the app schema.</span></li>
        <li><b>Notebooks 01–05</b><span>Read the same tables and prove each claim step by step. They do not write to the database.</span></li>
        <li><b>Read functions</b><span>raha_overview, raha_stays, raha_stay, raha_handovers, raha_audit_tail, raha_verify_chain on Supabase.</span></li>
        <li><b>This page</b><span>Shows the live values and recomputes checks (scores, lags, baselines, hashes) in your browser.</span></li>
      </ol>
      <Source>Static figures on this page come from database/EXPLAINER.md, database/README.md, the notebooks or the test file, and say so beside them. Everything else is read live.</Source>
    </AdminSection>

    {(ov.error || ov.loading || (ov.data && !ovShown)) && <LoadState error={ov.error} loading={ov.loading || !ovShown} what="the overview" retry={ov.reload} />}
    {ovShown && <OverviewSections ov={ovShown} ex={ex} exPicker={
      <Card title="Worked example stay" sub="Live examples below that need one stay use this one. Only real stays have a prediction.">
        {stays.error && <LoadState error={stays.error} loading={false} what="the stay list" retry={stays.reload} />}
        {real.length > 0 && <div className="stack">
          <label className="small" htmlFor="calc-stay">Stay</label>
          <select id="calc-stay" className="btn" value={chosen ?? ""} onChange={(e) => setEnc(e.target.value)}>
            {real.map((s) => <option key={s.encounter_id} value={s.encounter_id}>{s.encounter_id} · {COHORT_NAME[s.cohort] ?? s.cohort} · {s.split === "held_out_test" ? "locked test" : human(s.split ?? "no split")}</option>)}
          </select>
        </div>}
        <div aria-live="polite" className="small muted">
          {stay.loading && chosen ? `Loading ${chosen}…` : stay.error ? `Could not load the stay: ${stay.error}` : ex ? `${ex.stay.encounter_id}: ${n0(ex.total)} facts in the stay window, prediction time ${fmt(ex.stay.index)} UTC.` : ""}
        </div>
      </Card>} />}

    <AdminSection id="calc-chain" title="Chain check"
      intro="Ask the database to walk the whole audit log now, or re-hash the latest entries in this browser with the same rule.">
      <ChainCheck />
    </AdminSection>
  </div>;
}

function OverviewSections({ ov, ex, exPicker }: { ov: Overview; ex: Example | null; exPicker: ReactNode }) {
  const cohorts = cohortsOf(ov);
  const designKeys = [...DESIGN_ORDER.filter((k) => ov.design.some((d) => d.key === k)), ...[...new Set(ov.design.map((d) => d.key))].filter((k) => !DESIGN_ORDER.includes(k))];
  const sumOk = ov.counts.patients === (ov.counts.real_patients ?? 0) + (ov.counts.authored_patients ?? 0);

  return <>
    <AdminSection id="calc-schemas" title="The database, table by table"
      intro="Seven schemas, one per layer. Counts are live where raha_overview returns them; other tables are not exposed to the browser.">
      <div className="calc-schemas">
        {SCHEMAS.map((s) => <Card key={s.name} title={<><code>{s.name}</code> · {s.layer}</>}>
          <p className="calc-prose small">{s.purpose}</p>
          <ul className="calc-chips" aria-label={`Key tables in ${s.name}`}>{s.tables.map((t) => <li key={t}><code>{t}</code></li>)}</ul>
          {s.counts.length > 0 && <div>{s.counts.map(([k, t]) => <div className="kv" key={k}><span><code>{t}</code></span><b>{n0(ov.counts[k])}</b></div>)}</div>}
          <dl className="calc-dl">
            <dt>Filled by</dt><dd>{s.filled}</dd>
            <dt>Read in notebook</dt><dd>{s.read}</dd>
          </dl>
        </Card>)}
      </div>
      <Source>Schema purposes and table lists: database/README.md and database/sql/01–06, database/app/app_api.sql.</Source>
    </AdminSection>

    <AdminSection id="calc-counts" title="Every number on screen"
      intro={`The headline counts used across RAHA, read live from raha_overview at ${fmt(ov.server_time)} UTC.`}>
      <div className="card scroll-x">
        <table className="ward-table calc-table">
          <caption>Headline counts: live value, what it counts, where it comes from and why it matters</caption>
          <thead><tr><th scope="col">Number</th><th scope="col" className="num">Live value</th><th scope="col">What it counts</th><th scope="col">SQL in raha_overview</th><th scope="col">Why it matters</th></tr></thead>
          <tbody>
            {COUNTS.map((c) => <tr key={c.key}>
              <th scope="row">{c.label}</th>
              <td className="num">{n0(ov.counts[c.key])}</td>
              <td className="calc-wide">{c.what}</td>
              <td className="calc-wide"><code>{c.sql}</code></td>
              <td className="calc-wide">{c.why}</td>
            </tr>)}
            <tr>
              <th scope="row">Result rows</th>
              <td className="num">{n0(ov.results.length)}</td>
              <td className="calc-wide">Rows of the leakage experiment returned to the browser.</td>
              <td className="calc-wide"><code>rpt.model_results WHERE metric IN ('auroc', 'brier', 'auroc_validation_minus_deployment')</code></td>
              <td className="calc-wide">Feeds the Results page and the tables below.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="calc-prose small">Check: patients ({n0(ov.counts.patients)}) = real ({n0(ov.counts.real_patients)}) + authored ({n0(ov.counts.authored_patients)}) <Match ok={sumOk} />{ov.head && <> · audit head entry #{n0(ov.head.audit_id)} vs {n0(ov.counts.audit_events)} entries <Match ok={ov.head.audit_id === ov.counts.audit_events} /></>}</p>
    </AdminSection>

    <AdminSection id="calc-formulas" title="Calculations"
      intro="One entry per calculation in the notebooks, build code and SQL. Each gives the formula, the exact columns it reads, where the code lives, why it matters and a live value.">
      {exPicker}
      <div className="calc-list">
        {CALCS.map((c) => <CalcCard key={c.id} c={c} ctx={{ ov, ex }} />)}
      </div>
    </AdminSection>

    <AdminSection id="calc-design" title="Study design"
      intro="The leakage experiment's design, read live from rpt.model_design. The eICU cohort is the main result; MIMIC-IV is small.">
      <div className="card scroll-x">
        <table className="ward-table calc-table">
          <caption>Study design by cohort (rpt.model_design)</caption>
          <thead><tr><th scope="col">Item</th>{cohorts.map((c) => <th scope="col" key={c}>{COHORT_NAME[c] ?? c}</th>)}</tr></thead>
          <tbody>
            {designKeys.map((k) => <tr key={k}>
              <th scope="row">{DESIGN_LABEL[k] ?? human(k)}<span className="calc-ci"><code>{k}</code></span></th>
              {cohorts.map((c) => {
                const v = design(ov, c, k);
                const isNum = v != null && /^\d+(\.\d+)?$/.test(v);
                return <td key={c} className={isNum ? "num" : "calc-wide"}>{v == null ? "—" : k === "prevalence" ? `${dp(+v * 100, 1)}% (${v})` : k === "features" ? <>{v.split(", ").length} features: {v}</> : isNum && k !== "seed" ? n0(+v) : v}</td>;
              })}
            </tr>)}
          </tbody>
        </table>
      </div>
    </AdminSection>

    <AdminSection id="calc-results" title="Results, explained"
      intro="“In testing” (validation) is the score a paper would report: the model fed features built under its own condition. “On what was known” (deployment) feeds the same model as_of features. The gap is the difference. Sentences are generated from the rows below.">
      {cohorts.map((c) => <Card key={c} title={`${COHORT_NAME[c] ?? c}: ${design(ov, c, "task") ?? ""}`} sub={`Development ${design(ov, c, "development") ?? "—"} · locked test ${design(ov, c, "held_out_test") ?? "—"}`}>
        <ul className="calc-findings">{findings(ov.results, c).map((f, i) => <li key={i}>{f}</li>)}</ul>
        <div className="scroll-x"><ResultsTable rows={ov.results} cohort={c} /></div>
      </Card>)}
      <Source>Rows: rpt.model_results via raha_overview (live). Bold gaps have a 95% interval that excludes zero.</Source>
    </AdminSection>

    <AdminSection id="calc-leakage" title="Leakage audit"
      intro="Facts each feature condition can see that were not yet recorded at the prediction time. The as-of condition must be zero everywhere.">
      <div className="card scroll-x">
        <table className="ward-table calc-table">
          <caption>Facts not yet recorded at the prediction time, by condition (rpt.leakage_audit, last local build)</caption>
          <thead><tr><th scope="col">Cohort</th><th scope="col">Condition</th><th scope="col" className="num">Diagnoses</th><th scope="col" className="num">Lab and vital results</th><th scope="col" className="num">Medication orders</th><th scope="col" className="num">Note statements</th></tr></thead>
          <tbody>{LEAK_AUDIT.map((r) => <tr key={r[0] + r[1]}><th scope="row">{r[0]}</th><td><code>{r[1]}</code></td>{r.slice(2).map((v, i) => <td className="num" key={i}>{v}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="calc-prose small">The event-time shortcut looks safe but still lets in thousands of diagnoses: MIMIC codes diagnoses at discharge, and in eICU half of all diagnosis entries, repeats included, are made more than 22 hours after ICU admission (the first entry of each diagnosis in a stay has a median of 1.6 hours, and 10% come after 24 hours).{ex && <> Live, for stay <code>{ex.stay.encounter_id}</code>: the shortcut shows {n0(ex.leaked)} not-yet-recorded facts (see Leak count above).</>}</p>
      <Source>Static: database/EXPLAINER.md §5 and notebooks/05_leakage_experiment.ipynb (rpt.leakage_audit). raha_overview does not return this table.</Source>
    </AdminSection>

    <AdminSection id="calc-tests" title="The 18 database tests"
      intro="Run with python -m pytest database/tests -v against a local build; each test rolls back its changes. All 18 passed at the last local build.">
      <div className="card scroll-x">
        <table className="ward-table calc-table">
          <caption>Database tests and what each proves</caption>
          <thead><tr><th scope="col" className="num">#</th><th scope="col">Test</th><th scope="col">What it proves</th></tr></thead>
          <tbody>{TESTS.map(([t, w], i) => <tr key={t}><td className="num">{i + 1}</td><th scope="row"><code>{t}</code></th><td className="calc-wide">{w}</td></tr>)}</tbody>
        </table>
      </div>
      <Source>Static: database/tests/test_database.py and database/EXPLAINER.md §7. The browser cannot run these tests; the live chain check below covers the audit-chain test.</Source>
    </AdminSection>
  </>;
}

function CalcCard({ c, ctx }: { c: Calc; ctx: Ctx }) {
  const live = c.live?.(ctx);
  return <Card title={c.title} sub={c.ref} className="calc-item">
    <dl className="calc-dl">
      <dt>What it is</dt><dd>{c.what}</dd>
      <dt>Formula</dt><dd><pre className="calc-formula"><code>{c.formula}</code></pre></dd>
      <dt>Inputs</dt><dd><ul>{c.inputs.map((i) => <li key={i}><code>{i}</code></li>)}</ul></dd>
      <dt>Source</dt><dd><ul>{c.source.map((s) => <li key={s}>{s}</li>)}</ul></dd>
      <dt>Why it matters</dt><dd>{c.why}</dd>
      {c.live && <><dt>Live value</dt><dd><div className="calc-live">{c.needsStay && !ctx.ex && !live ? <span className="muted">Waiting for the example stay…</span> : live}</div></dd></>}
      {c.staticNote && <><dt>Static figure</dt><dd><Source>{c.staticNote}</Source></dd></>}
    </dl>
  </Card>;
}

function ResultsTable({ rows, cohort }: { rows: Result[]; cohort: string }) {
  const cell = (r?: Result, signed = false, bold = false) => r
    ? <td className="num">{bold ? <span className="calc-hit">{signed ? sg(r.value) : dp(r.value)}</span> : signed ? sg(r.value) : dp(r.value)}{r.ci95_low != null && <span className="calc-ci">{ciOf(r)}</span>}{bold && <span className="sr"> (interval excludes zero)</span>}</td>
    : <td className="num">—</td>;
  return <table className="ward-table calc-table">
    <caption>{COHORT_NAME[cohort] ?? cohort}: AUROC and Brier by split, model and feature condition, with 95% intervals</caption>
    <thead><tr>
      <th scope="col">Model</th><th scope="col">Features</th>
      <th scope="col" className="num">AUROC in testing</th><th scope="col" className="num">AUROC on what was known</th><th scope="col" className="num">Gap</th>
      <th scope="col" className="num">Brier in testing</th><th scope="col" className="num">Brier on what was known</th>
    </tr></thead>
    {SPLIT_ORDER.filter((s) => rows.some((r) => r.cohort === cohort && r.split === s)).map((s) => <tbody key={s}>
      <tr><th scope="rowgroup" colSpan={7}>{SPLIT[s] ?? human(s)}</th></tr>
      {MODEL_ORDER.flatMap((m) => COND_ORDER.filter((c) => rows.some((r) => r.cohort === cohort && r.split === s && r.model === m && r.feature_condition === c)).map((c) => {
        const g = pick(rows, cohort, s, m, c, "gap", "auroc_validation_minus_deployment");
        return <tr key={m + c}>
          <th scope="row">{MODEL[m] ?? human(m)}</th>
          <td><code>{COND[c] ?? c}</code><span className="calc-ci">{COND_TEXT[c] ?? ""}</span></td>
          {cell(pick(rows, cohort, s, m, c, "validation", "auroc"))}
          {cell(pick(rows, cohort, s, m, c, "deployment", "auroc"))}
          {cell(g, true, !!g && excludesZero(g))}
          {cell(pick(rows, cohort, s, m, c, "validation", "brier"))}
          {cell(pick(rows, cohort, s, m, c, "deployment", "brier"))}
        </tr>;
      }))}
    </tbody>)}
  </table>;
}

type Verify = Awaited<ReturnType<typeof api.verifyChain>> & { ms: number };
function ChainCheck() {
  const [full, setFull] = useState<Verify | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [local, setLocal] = useState<{ n: number; bad: number[]; from: number; to: number } | null>(null);
  const [busyLocal, setBusyLocal] = useState(false);

  const run = async () => {
    setBusy(true); setErr(null);
    const t0 = performance.now();
    try { const r = await api.verifyChain(); setFull({ ...r, ms: performance.now() - t0 }); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const rehash = async () => {
    setBusyLocal(true); setErr(null);
    try {
      const rows = await api.auditTail(12);
      const bad = await verifyEntries(rows);
      const ids = rows.map((r) => r.audit_id);
      setLocal({ n: rows.length, bad, from: Math.min(...ids), to: Math.max(...ids) });
    } catch (e) { setErr((e as Error).message); }
    finally { setBusyLocal(false); }
  };

  return <Card title="Audit chain" sub="svault.verify_chain() through raha_verify_chain; browser re-hash uses raha_audit_tail and SHA-256 from the Web Crypto API"
    actions={<>
      <button className="btn primary" onClick={run} disabled={busy}>{busy ? <RefreshCw size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{busy ? "Checking every entry…" : "Run full chain check"}</button>
      <button className="btn" onClick={rehash} disabled={busyLocal}><Fingerprint size={16} aria-hidden="true" />{busyLocal ? "Re-hashing…" : "Re-hash latest 12 here"}</button>
    </>}>
    <div className="calc-chain" role="status" aria-live="polite">
      {err && <div className="notice red"><CircleAlert size={16} aria-hidden="true" /><div>Could not run the check: {err}</div></div>}
      {!full && !local && !err && <p className="small muted">No check run yet on this visit.</p>}
      {full && <div className={`notice ${full.chain_valid ? "green" : "red"}`}>
        {full.chain_valid ? <CircleCheck size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
        <div className="stack">
          <b>{full.chain_valid ? `All ${n0(full.events)} entries check out.` : `${n0(full.broken_entries)} of ${n0(full.events)} entries do not match.`}</b>
          <div>
            <div className="kv"><span>Entries walked</span><b>{n0(full.events)}</b></div>
            <div className="kv"><span>Broken entries</span><b>{n0(full.broken_entries)}</b></div>
            <div className="kv"><span>Checked at</span><b>{fmt(full.checked_at)} UTC</b></div>
            <div className="kv"><span>Round trip</span><b>{dp(full.ms, 0)} ms</b></div>
          </div>
          <div><span className="small">Head hash</span><div className="calc-hash">{full.head_hash}</div></div>
        </div>
      </div>}
      {local && <div className={`notice ${local.bad.length ? "red" : "plain"}`}>
        {local.bad.length ? <CircleAlert size={16} aria-hidden="true" /> : <CircleCheck size={16} aria-hidden="true" />}
        <div>Re-hashed entries #{n0(local.from)}–#{n0(local.to)} in this browser: {local.bad.length ? `${local.bad.length} of ${local.n} do not match (${local.bad.join(", ")}).` : `all ${local.n} match SHA-256(payload) and link to the entry before.`}</div>
      </div>}
    </div>
  </Card>;
}
