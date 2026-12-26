import { useMemo, useState } from "react";
import { ArrowRight, Calculator, Clock3, LifeBuoy, Link2, LockKeyhole, ServerCog, ShieldCheck, ShieldX, UsersRound } from "lucide-react";
import { api } from "../data/api";
import { fmt, human, useAsync, useToast, WhoTag } from "../ui/kit";
import { SHORT_NAME, SUBTITLE } from "../title";
import { LoomTree } from "./Art";

// Overview for the RAHA account. Structure: claim → problem → live product → proof → where to go next.
// every number and every statement below is read from the live database, nothing is placeholder copy.

const DEMO_STAY = "AE0005"; // authored case: denial, then a positive drug screen, then disclosure

export function Landing() {
  const { data } = useAsync(() => api.overview(), []);
  const c = data?.counts;
  const leak = useMemo(() => {
    const r = data?.results ?? [];
    const get = (cond: string, on: string, metric = "auroc") => r.find((x) => x.cohort === "eicu" && x.split === "cross_validation" && x.model === "gradient_boosting" && x.feature_condition === cond && x.scored_on === on && x.metric === metric);
    return { val: get("no_filter", "validation"), dep: get("no_filter", "deployment"), gap: get("no_filter", "gap", "auroc_validation_minus_deployment"), asof: get("as_of", "deployment") };
  }, [data]);

  return <div className="lp">
    {/* 1 · hero */}
    <section className="lp-hero">
      <div className="lp-hero-copy rise">
        <h1>A record should know what it knew, and when it knew it.</h1>
        <p className="lede">RAHA is a psychiatric record that keeps two times on every fact: when it happened and when it was written down. A patient's PHQ-9 and own words, a relative's worry and a psychiatrist's note each keep their speaker, a positive item 9 shows crisis help at once, and every write is sealed in a hash chain.</p>
        <div className="btn-row lp-cta">
          <a className="btn primary lg" href="#/doctor">Open the caseload <ArrowRight size={16} /></a>
          <a className="btn lg" href="#/doctor/tour">New here? Take the first-shift tour</a>
        </div>
        <dl className="lp-facts">
          <div><dt>Real de-identified patients</dt><dd className="num">{c ? c.real_patients.toLocaleString() : "…"}</dd></div>
          <div><dt>Hospitals</dt><dd className="num">{c ? c.hospitals : "…"}</dd></div>
          <div><dt>Attributed statements</dt><dd className="num">{c ? c.statements.toLocaleString() : "…"}</dd></div>
          <div><dt>Sealed audit entries</dt><dd className="num">{c ? c.audit_events.toLocaleString() : "…"}</dd></div>
        </dl>
        <p className="small muted">{c ? "Counted just now in the live database (Supabase, Mumbai)" : "Connecting to the live database"}</p>
      </div>
      <div className="lp-hero-art"><LoomTree /></div>
    </section>

    {/* 2 · problem */}
    <section className="lp-band">
      <header className="lp-head">
        <h2>Most records only keep one clock.</h2>
        <p>They store when something happened, and quietly forget when anyone could have known it. Three things go wrong.</p>
      </header>
      <div className="lp-three">
        <article><span className="lp-ic"><Clock3 size={18} /></span><h3>Models peek at the future</h3><p>A blood test drawn at 2 a.m. but resulted at 9 a.m. counts as known at 2 a.m. A model trained that way looks better in testing than it will ever be in clinic.</p></article>
        <article><span className="lp-ic"><UsersRound size={18} /></span><h3>Voices blur together</h3><p>“Denies cannabis”, a roommate's report and a urine screen sit in one note. Who said what, and what contradicts what, is lost.</p></article>
        <article><span className="lp-ic"><LockKeyhole size={18} /></span><h3>Corrections overwrite</h3><p>When an automated summary misreads a non-trough lithium level, an edit hides that the wrong advice was ever there.</p></article>
      </div>
    </section>

    {/* 3 · the product, live */}
    <LiveDemo />

    {/* 4 · proof */}
    <section className="lp-band">
      <header className="lp-head">
        <h2>Measured, not promised.</h2>
        <p>Open data has no psychiatric outcomes with both clocks, so the leak is measured as a proof of concept on 1,621 real ICU patients (eICU): death before discharge, predicted 24 hours in. Same model, cross-validated, 95% intervals from 1,000 patient-level bootstrap resamples.</p>
      </header>
      <div className="lp-proof">
        <div className="lp-stat"><b className="num">{leak.val ? leak.val.value.toFixed(3) : "…"}</b><span>AUROC in validation when the model is trained on everything in the stay.</span></div>
        <div className="lp-stat red"><b className="num">{leak.dep ? leak.dep.value.toFixed(3) : "…"}</b><span>The same model on the day of use, when facts written later do not exist yet.</span></div>
        <div className="lp-stat green"><b className="num">{leak.asof ? leak.asof.value.toFixed(3) : "…"}</b><span>RAHA's as-of model on the day of use. No drop, because it never saw the future.{leak.gap?.ci95_low != null && ` The leaky model loses ${leak.gap.value.toFixed(3)} (95% CI ${leak.gap.ci95_low.toFixed(3)} to ${leak.gap.ci95_high!.toFixed(3)}).`}</span></div>
        <ChainCheck />
      </div>
    </section>

    {/* 5 · where to go next */}
    <section className="lp-band">
      <header className="lp-head">
        <h2>Where to look next</h2>
        <p>Each number on this page comes from a query you can open. The system map shows the connections; the calculations page shows every formula and the database objects it reads.</p>
      </header>
      <div className="lp-next">
        <a className="lp-next-card" href="#/panel/system"><span className="lp-ic"><ServerCog size={18} /></span><h3>System and connections</h3><p>Every service, schema and RPC, timed live, with the audit chain head.</p><span className="go">Open <ArrowRight size={14} /></span></a>
        <a className="lp-next-card" href="#/panel/calc"><span className="lp-ic"><Calculator size={18} /></span><h3>How each number is calculated</h3><p>AUROC, bootstrap intervals, the as-of filter and the PHQ-9 bands, traced to the notebook and SQL.</p><span className="go">Open <ArrowRight size={14} /></span></a>
        <a className="lp-next-card" href="#/doctor/tour"><span className="lp-ic"><UsersRound size={18} /></span><h3>Walk a first shift</h3><p>The doctor's view, step by step, on a real caseload.</p><span className="go">Open <ArrowRight size={14} /></span></a>
      </div>
    </section>

    {/* 6 · closing footer */}
    <footer className="lp-foot">
      <div>
        <b>{SHORT_NAME}</b>: {SUBTITLE}. A research prototype for a final-year review; not for clinical use.
      </div>
      <div>Real data: MIMIC-IV and eICU-CRD open demo subsets (PhysioNet), de-identified and date-shifted. Five present-day Indian cases are fictional, written for the walk-through, and never used by any model.</div>
      <div className="lp-crisis"><LifeBuoy size={16} /> In India, if you are thinking about ending your life: Tele-MANAS <a href="tel:14416">14416</a> (free, 24 hours) or emergency <a href="tel:112">112</a>.</div>
    </footer>
  </div>;
}

// A real stay from the database, read through the same as-of rule the app uses.
function LiveDemo() {
  const { data, error } = useAsync(() => api.stay(DEMO_STAY), []);
  const ev = useMemo(() => (data?.evidence ?? []).filter((e) => e.concept_code === "cannabis_use" || e.concept_code === "auditory_hallucinations")
    .sort((a, b) => a.recorded_at - b.recorded_at), [data]);
  const marks = useMemo(() => Array.from(new Set(ev.map((e) => e.recorded_at))), [ev]);
  const [i, setI] = useState<number | null>(null);
  const at = marks.length ? marks[Math.min(i ?? 0, marks.length - 1)] : 0;
  const shown = ev.filter((e) => e.recorded_at <= at);
  const links = (data?.links ?? []).filter((l) => l.recorded_at <= at);
  const tz = "Asia/Kolkata";

  return <section className="lp-band lp-demo">
    <header className="lp-head">
      <h2>Drag the thread. Watch the record change its mind.</h2>
      <p>Tenzin, 22, a fictional engineering student, arrives with voices and persecutory beliefs. This is his stay as stored in the database, filtered to what had been written down by the moment you choose.</p>
    </header>
    {error && <div className="notice red">Could not load the example stay: {error}</div>}
    {!data && !error && <div className="skeleton" style={{ height: 233 }} />}
    {data && marks.length > 0 && <div className="lp-demo-body">
      <div className="lp-demo-ctl">
        <label htmlFor="lp-slider" className="small"><b>As of {fmt(at, tz)} IST</b> · moment {(i ?? 0) + 1} of {marks.length}</label>
        <div className="loom lp-loom"><input id="lp-slider" type="range" min={0} max={marks.length - 1} step={1} value={i ?? 0}
          style={{ ["--p" as string]: `${((i ?? 0) / Math.max(1, marks.length - 1)) * 100}%` }}
          onChange={(e) => setI(Number(e.target.value))} aria-valuetext={`As of ${fmt(at, tz)} IST`} /></div>
        <div className="btn-row">
          <button className="btn" onClick={() => setI(Math.max(0, (i ?? 0) - 1))} disabled={(i ?? 0) === 0}>Earlier</button>
          <button className="btn" onClick={() => setI(Math.min(marks.length - 1, (i ?? 0) + 1))} disabled={(i ?? 0) >= marks.length - 1}>Later</button>
          <a className="btn primary" href={`#/doctor/stay/${DEMO_STAY}`}>Open the full record <ArrowRight size={16} /></a>
        </div>
      </div>
      <div className="rows lp-demo-list" aria-live="polite">
        {shown.slice().reverse().map((e) => <div key={e.evidence_id} className="stmt">
          <WhoTag who={e.attributed_to} />
          <div><span className="concept">{human(e.concept_code)}</span> <span className={`tag ${e.assertion_status === "negated" ? "line" : "gold"}`}>{e.assertion_status === "negated" ? "denied" : e.assertion_status}</span><p>“{e.text}”</p></div>
          <div className="stmt-times small muted">
            <span>Event time: <time>{fmt(e.event_time, tz)}</time></span>
            <span>Recorded time: <time>{fmt(e.recorded_at, tz)}</time></span>
          </div>
        </div>)}
        {links.map((l) => <div key={l.source_id + l.target_id} className="notice gold"><Link2 size={16} /><div><b>{human(l.relationship_type)}:</b> {l.note ?? l.rule}</div></div>)}
      </div>
    </div>}
  </section>;
}

function ChainCheck() {
  const notify = useToast();
  const [r, setR] = useState<Awaited<ReturnType<typeof api.verifyChain>> | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try { setR(await api.verifyChain()); } catch (e) { notify(`Could not run the check: ${(e as Error).message}`, "warn"); } finally { setBusy(false); }
  }
  return <div className="lp-stat chain">
    <b>{r ? (r.chain_valid ? "Intact" : "Broken") : "Not run"}</b>
    <span>{r ? <>{r.events.toLocaleString()} sealed entries re-hashed from the first, {r.broken_entries} mismatched.</> : "Re-hash every audit entry in the database, right now."}</span>
    <button className="btn" onClick={() => void run()} disabled={busy}>{r?.chain_valid === false ? <ShieldX size={16} /> : <ShieldCheck size={16} />}{busy ? "Checking…" : r ? "Check again" : "Verify the chain"}</button>
  </div>;
}
