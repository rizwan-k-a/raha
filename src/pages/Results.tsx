import { useMemo, useState } from "react";
import { CircleAlert, FlaskConical, Scale } from "lucide-react";
import { BarChart } from "@/components/charts/bar-chart";
import { Bar } from "@/components/charts/bar";
import { BarXAxis } from "@/components/charts/bar-x-axis";
import { Grid } from "@/components/charts/grid";
import { ChartTooltip } from "@/components/charts/tooltip";
import { api } from "../data/api";
import type { Result } from "../data/types";
import { Card, LoadState, PageHead, useAsync } from "../ui/kit";

const COND: Record<string, { label: string; text: string }> = {
  as_of: { label: "As of (RAHA)", text: "Only facts already written down at the prediction time" },
  event_time: { label: "Event-time shortcut", text: "Facts that happened before the prediction time, even if written later" },
  no_filter: { label: "No filter", text: "Everything in the stay, including what came after" },
};
const MODELS: Record<string, string> = { logistic_regression: "Logistic regression", gradient_boosting: "Gradient boosting" };
const COHORTS: Record<string, { label: string; task: string }> = {
  eicu: { label: "eICU · 1,621 patients, 186 hospitals", task: "Death before hospital discharge, predicted 24 hours into the ICU stay" },
  mimic: { label: "MIMIC-IV · 100 patients, one hospital", task: "Readmission or death within 30 days of discharge" },
};

function pick(rows: Result[], q: Partial<Result>) {
  return rows.find((r) => Object.entries(q).every(([k, v]) => (r as Record<string, unknown>)[k] === v));
}

export function Results() {
  const { data, error, loading, reload } = useAsync(() => api.overview(), []);
  const [cohort, setCohort] = useState<"eicu" | "mimic">("eicu");
  const [model, setModel] = useState("logistic_regression");
  const rows = useMemo(() => (data?.results ?? []).filter((r) => r.cohort === cohort), [data, cohort]);
  const design = useMemo(() => Object.fromEntries((data?.design ?? []).filter((d) => d.cohort === cohort).map((d) => [d.key, d.value])), [data, cohort]);

  const bars = Object.keys(COND).map((c) => ({
    name: COND[c].label,
    validation: pick(rows, { split: "cross_validation", model, feature_condition: c, scored_on: "validation", metric: "auroc" })?.value ?? 0,
    deployment: pick(rows, { split: "cross_validation", model, feature_condition: c, scored_on: "deployment", metric: "auroc" })?.value ?? 0,
  }));
  const gap = (c: string) => pick(rows, { split: "cross_validation", model, feature_condition: c, scored_on: "gap", metric: "auroc_validation_minus_deployment" });
  const g = gap("no_filter");

  return <>
    <PageHead eyebrow="Review panel · read live from rpt.model_results" title="What leakage does to a model"
      lede="Proof of concept on open hospital data, because no open dataset has psychiatric outcomes with both clocks. The same model, trained three ways. A model that peeks at facts written after the prediction time looks better in validation, then loses that edge on the day it is used. RAHA's as-of filter closes that gap.">
      <div className="filters" role="group" aria-label="Cohort">
        {(["eicu", "mimic"] as const).map((c) => <button key={c} className="chip" aria-pressed={cohort === c} onClick={() => setCohort(c)}>{c === "eicu" ? "eICU" : "MIMIC-IV"}</button>)}
      </div>
      <div className="filters" role="group" aria-label="Model">
        {Object.keys(MODELS).map((m) => <button key={m} className="chip" aria-pressed={model === m} onClick={() => setModel(m)}>{MODELS[m]}</button>)}
      </div>
    </PageHead>
    <LoadState error={error} loading={loading} what="the results" retry={reload} />
    {data && <div className="stack">
      <div className="grid-3">
        <div className="card stat"><b>{bars[2].validation.toFixed(3)}</b><span>AUROC in validation with no filter. It looks strong.</span></div>
        <div className="card stat red"><b>{bars[2].deployment.toFixed(3)}</b><span>The same model on the day of use, when later facts do not exist yet.</span></div>
        <div className="card stat gold"><b>{g ? `−${g.value.toFixed(3)}` : "–"}</b><span>{g?.ci95_low != null ? `Lost on deployment (95% CI ${g.ci95_low.toFixed(3)} to ${g.ci95_high!.toFixed(3)}).` : "Lost on deployment."} As of loses {(gap("as_of")?.value ?? 0).toFixed(3)}.</span></div>
      </div>

      <Card title="Validation against deployment" sub={`${COHORTS[cohort].task}. Cross-validated on the development set, ${MODELS[model].toLowerCase()}.`}>
        <BarChart data={bars} xDataKey="name" aspectRatio="2.618 / 1" margin={{ top: 21, right: 13, bottom: 34, left: 13 }} barGap={0.38}>
          <Grid horizontal />
          <Bar dataKey="validation" fill="var(--gold-bright)" lineCap={3} showValue valueLabelPosition="top" valueLabelFormatter={(v) => v.toFixed(3)} />
          <Bar dataKey="deployment" fill="var(--green)" lineCap={3} showValue valueLabelPosition="top" valueLabelFormatter={(v) => v.toFixed(3)} />
          <BarXAxis showAllLabels />
          <ChartTooltip rows={(pt) => [
            { color: "var(--gold-bright)", label: "Validation AUROC", value: Number(pt.validation).toFixed(3) },
            { color: "var(--green)", label: "Deployment AUROC", value: Number(pt.deployment).toFixed(3) },
          ]} />
        </BarChart>
        <div className="legend-row small muted">
          <span><i className="sw" style={{ background: "var(--gold-bright)" }} />Validation: scored with the same features it was trained on</span>
          <span><i className="sw" style={{ background: "var(--green)" }} />Deployment: scored only on what was written down by the prediction time</span>
        </div>
      </Card>

      <Card title="Locked test set, opened once" sub={cohort === "eicu" ? "Whole hospitals the model never saw. 95% intervals from 1,000 patient-level bootstrap resamples." : "Patients the model never saw. 95% intervals from 1,000 patient-level bootstrap resamples."}>
        <Forest rows={rows.filter((r) => r.split === "held_out_test" && r.metric === "auroc" && r.model === model)} />
        <p className="small muted" style={{ marginTop: "var(--s2)" }}>The test sets are small ({design.held_out_test ?? "see design"}), so the intervals are wide and overlap. Read them as direction, not a ranking. The cross-validated gap above is the sharper measure.</p>
      </Card>

      <div className="grid-2">
        <Card title={<><FlaskConical size={16} style={{ verticalAlign: -3 }} /> Study design</>} sub="Stored with the results, so the numbers carry their method.">
          {(["task", "index_time", "stays", "patients", "events", "prevalence", "development", "held_out_test", "held_out_rule", "cross_validation", "confidence_interval", "seed"] as const)
            .filter((k) => design[k]).map((k) => <div className="kv" key={k}><span className="muted">{k.replace(/_/g, " ")}</span><b style={{ textAlign: "right", maxWidth: "62%" }}>{design[k].length > 140 ? design[k].slice(0, 140) + "…" : design[k]}</b></div>)}
        </Card>
        <Card title={<><Scale size={16} style={{ verticalAlign: -3 }} /> Honest limits</>}>
          <div className="rows small">
            <div>These are open demo subsets: 100 MIMIC-IV patients and about 1,600 eICU patients. They are enough to show the leakage effect, not to claim a clinical model.</div>
            <div>The outcomes are hospital outcomes (death, readmission), not suicide or self-harm. Real psychiatric outcomes are rare and are not in open data.</div>
            <div>Documents for real stays are linked by a stated rule from MTSamples and Counsel Chat, because the demos hold no notes. They are labelled as linked wherever they appear.</div>
            <div>The five authored Indian cases are for the walk-through only. They have no outcome and no split, so no model ever sees them.</div>
          </div>
          <div className="notice gold" style={{ marginTop: "var(--s2)" }}><CircleAlert size={16} /><div>Not for clinical use. A research prototype for a final-year review.</div></div>
        </Card>
      </div>
    </div>}
  </>;
}

function Forest({ rows }: { rows: Result[] }) {
  const lo = 0.5, hi = 1;
  const x = (v: number) => `${((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * 100}%`;
  const order = ["as_of", "event_time", "no_filter"];
  const tone: Record<string, string> = { validation: "var(--gold-bright)", deployment: "var(--green)" };
  const list = order.flatMap((c) => ["validation", "deployment"].map((s) => rows.find((r) => r.feature_condition === c && r.scored_on === s)).filter(Boolean) as Result[]);
  if (!list.length) return <p className="muted small">No test-set rows for this model.</p>;
  return <div>
    {list.map((r) => <div className="ci-row" key={r.feature_condition + r.scored_on}>
      <div><b>{COND[r.feature_condition]?.label}</b><div className="muted">{r.scored_on === "validation" ? "Validation" : "Deployment"}</div></div>
      <div className="ci-track" aria-label={`${r.value.toFixed(3)}, 95% CI ${r.ci95_low?.toFixed(3)} to ${r.ci95_high?.toFixed(3)}`}>
        <div className="axis" />
        {r.ci95_low != null && r.ci95_high != null && <div className="ci-bar" style={{ left: x(r.ci95_low), width: `calc(${x(r.ci95_high)} - ${x(r.ci95_low)})`, top: 15, background: tone[r.scored_on] }} />}
        <div className="ci-dot" style={{ left: x(r.value), top: 15, background: tone[r.scored_on] }} />
      </div>
      <div className="num"><b>{r.value.toFixed(3)}</b><div className="muted">{r.ci95_low?.toFixed(2)}–{r.ci95_high?.toFixed(2)}</div></div>
    </div>)}
    <div className="ci-scale"><span /><div><span>0.50 chance</span><span>0.75</span><span>1.00</span></div><span /></div>
  </div>;
}
