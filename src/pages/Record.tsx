import { lazy, startTransition, Suspense, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowLeft, BadgeCheck, CalendarClock, FileText, FlaskConical, Lock, Pause, Pill, Play, ShieldAlert, ShieldCheck, Signature, Unlink2,
} from "lucide-react";
import { api, verifyEntries } from "../data/api";
import type { ChainEntry, Fact, Stay } from "../data/types";
import { recheck } from "../lib/nlp";
import { stayDoc } from "../lib/docs";
import { ExportMenu } from "../ui/ExportMenu";
import {
  ASSERT_TONE, Card, cohortLabel, fmt, hrs, human, LoadState, PageHead, pct, short, splitLabel, tzFor, tzLabel, useAsync, useToast, WhoTag,
} from "../ui/kit";
import type { Role } from "../App";

type Names = { onShift: string; incoming: string };

// Charts load on their own, so the record's text is not held back by the chart kit; each slot keeps the chart's size.
const RecordingChart = lazy(() => import("./RecordCharts").then((m) => ({ default: m.RecordingChart })));
const PhqChart = lazy(() => import("./RecordCharts").then((m) => ({ default: m.PhqChart })));
const RECORDING_RATIO = "4 / 1";
const PHQ_RATIO = "5 / 1";
const ChartSlot = ({ ratio }: { ratio: string }) => <div className="skeleton" style={{ width: "100%", aspectRatio: ratio }} aria-hidden="true" />;
const TYPES = ["diagnosis", "observation", "medication", "document", "assessment"] as const;
const PLURAL: Record<string, string> = { diagnosis: "Diagnoses", observation: "Results and scales", medication: "Medicine orders", document: "Notes", assessment: "Questionnaires" };
const RECORD_SECTIONS = [
  { id: "record-timeline", label: "Timeline" },
  { id: "record-safety", label: "Safety & flags" },
  { id: "record-results", label: "Results" },
  { id: "record-ratings", label: "Rating scales" },
  { id: "record-medicines", label: "Medicines" },
  { id: "record-statements", label: "Statements" },
  { id: "record-notes", label: "Notes" },
  { id: "record-handover", label: "Handover" },
] as const;

export function RecordPage({ encounter, role, names }: { encounter: string; role: Role; names: Names }) {
  const stay = useAsync(() => api.stay(encounter), [encounter]);
  const chain = useAsync(() => api.handovers(encounter), [encounter]);
  const back = <a className="btn" href={`#/${role}`}><ArrowLeft size={15} />{role === "incoming" ? "Handovers waiting" : "Caseload"}</a>;
  if (!stay.data) return <><PageHead title="Opening the record" lede={encounter}>{back}</PageHead><LoadState {...stay} what="this stay" retry={stay.reload} /></>;
  return <RecordView key={encounter} s={stay.data} role={role} names={names} back={back}
    chain={chain.data ?? []} chainError={chain.error} reloadChain={chain.reload} reloadStay={stay.reload} />;
}

function RecordView({ s, role, names, back, chain, chainError, reloadChain, reloadStay }: {
  s: Stay; role: Role; names: Names; back: React.ReactNode; chain: ChainEntry[]; chainError?: string; reloadChain: () => void; reloadStay: () => void;
}) {
  const tz = tzFor(s.authored);
  const span = Math.max(s.discharge - s.admit, 1);
  const [t, setT] = useState(s.authored ? s.discharge : s.index);
  const [playing, setPlaying] = useState(false);
  // Paint the header first; the long body follows as interruptible work, so the patient's name and
  // summary are on screen before the rest of the record is built.
  const [bodyReady, setBodyReady] = useState(false);
  useEffect(() => { startTransition(() => setBodyReady(true)); }, []);

  useEffect(() => {
    if (!playing) return;
    const step = span / 160;
    const id = window.setInterval(() => setT((v) => { const n = v + step; if (n >= s.discharge) { setPlaying(false); return s.discharge; } return n; }), 60);
    return () => window.clearInterval(id);
  }, [playing, span, s.discharge]);

  const v = useMemo(() => {
    const asof = s.facts.filter((f) => f[5] <= t);
    const evt = s.facts.filter((f) => f[4] <= t);
    const late = evt.filter((f) => f[5] > t).sort((a, b) => b[5] - b[4] - (a[5] - a[4]));
    const early = asof.filter((f) => f[4] > t); // ordered or written before it starts (orders, scheduled doses)
    const count = (fs: Fact[]) => fs.reduce<Record<string, number>>((m, f) => { m[f[0]] = (m[f[0]] ?? 0) + 1; return m; }, {});
    const ev = s.evidence.filter((e) => e.recorded_at <= t);
    const docs = s.documents.filter((d) => d.recorded_at <= t);
    const scores = s.assessments.filter((a) => a.recorded_at <= t).sort((a, b) => a.recorded_at - b.recorded_at);
    const phq = scores.filter((a) => a.instrument === "PHQ-9");
    const links = s.links.filter((l) => l.recorded_at <= t);
    return { asof, evt, late, early, a: count(asof), e: count(evt), ev, docs, scores, phq, links };
  }, [s, t]);

  const lastPhq = v.phq[v.phq.length - 1];
  const siPresent = v.ev.filter((e) => e.concept_code === "suicidal_ideation" && e.assertion_status === "present");
  const flags: { text: string; tone: "red" | "gold" }[] = [
    ...(lastPhq?.item9_positive ? [{ text: `PHQ-9 item 9 scored ${lastPhq.item_scores[8]} on ${fmt(lastPhq.recorded_at, tz)}: thoughts of being better off dead or of self-harm. Needs a same-day risk assessment.`, tone: "red" as const }] : []),
    ...(siPresent.length ? [{ text: `${siPresent.length} statement${siPresent.length > 1 ? "s" : ""} of suicidal ideation recorded as present (${[...new Set(siPresent.map((e) => e.attributed_to.split("_")[0]))].join(", ")}).`, tone: "red" as const }] : []),
    ...v.links.filter((l) => l.relationship_type === "contradicts").map((l) => ({ text: `Contradiction: ${l.note ?? l.rule}`, tone: "gold" as const })),
    ...v.links.filter((l) => l.relationship_type === "corrects").map((l) => ({ text: `Correction on record: ${l.note ?? l.rule}`, tone: "gold" as const })),
  ];
  const jumpTo = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const topbarHeight = document.querySelector(".topbar")?.getBoundingClientRect().height ?? 56;
    const controlHeight = document.querySelector(".record-control")?.getBoundingClientRect().height ?? 0;
    const top = window.scrollY + target.getBoundingClientRect().top - topbarHeight - controlHeight - 16;
    window.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    target.focus({ preventScroll: true });
  };

  const chart = useMemo(() => {
    const n = 48;
    return Array.from({ length: n + 1 }, (_, i) => {
      const x = s.admit + (span * i) / n;
      return { date: new Date(x), happened: s.facts.filter((f) => f[4] <= x).length, recorded: s.facts.filter((f) => f[5] <= x).length };
    });
  }, [s, span]);

  const p = ((t - s.admit) / span) * 100;
  const prof = s.profile;
  const title = prof ? prof.display_name : `${s.patient_id}`;
  const lede = prof
    ? `${s.age}, ${s.sex} · ${prof.city} · ${prof.religion} · speaks ${prof.languages} · ${prof.occupation}`
    : `${s.sex}, ${s.age ?? "age unknown"} · ${cohortLabel(s.cohort, s.hospital_id)} · ${s.service ?? "general psychiatry"}`;

  return <>
    <PageHead eyebrow={<>{role === "incoming" ? "Incoming psychiatrist" : "Psychiatrist on shift"} · {s.encounter_id}</>} title={title} lede={lede}>
      {back}
      <ExportMenu build={() => stayDoc(s, { asOf: t, audience: "doctor", handovers: chain })} fileName={`raha-stay-${s.encounter_id}`} />
    </PageHead>

    {!bodyReady ? <div className="stack" aria-busy="true"><div className="skeleton" style={{ height: 89 }} /><div className="skeleton" style={{ height: 233 }} /></div> : <div className="stack">
      <div className="btn-row" style={{ alignItems: "center" }}>
        <span className={`tag ${s.authored ? "plum" : s.split === "held_out_test" ? "gold" : "line"}`}>{splitLabel(s.split, s.cohort)}</span>
        {s.authored ? <span className="small muted">Authored by the RAHA team to show the workflow on present-day dates. Fictional person; never used to train or test a model.</span>
          : <span className="small muted">Real de-identified stay from an open research dataset. Dates are shifted by the dataset to protect privacy.</span>}
      </div>

      <section className="record-control" aria-label="Record timeline controls">
        <div className="record-control-head">
          <div>
            <div className="record-control-title"><CalendarClock size={16} /><strong>Read as of {fmt(t, tz)} {tzLabel(s.authored)}</strong></div>
            <p className="record-control-summary small muted">
              {v.asof.length.toLocaleString()} recorded · {v.late.length.toLocaleString()} event-time facts not yet recorded · {flags.length} flags to review
            </p>
          </div>
          <div className="btn-row record-control-actions">
            <button className="btn" aria-label={s.authored ? "Go to the first 24 hours" : "Go to prediction time (24 hours)"} onClick={() => { setPlaying(false); setT(s.index); }}>
              <span className="record-control-full">{s.authored ? "First 24 h" : "Prediction time (24 h)"}</span><span className="record-control-compact">24h</span>
            </button>
            <button className="btn" aria-label={s.open ? "Go to now" : "Go to discharge"} onClick={() => { setPlaying(false); setT(s.discharge); }}>
              <span className="record-control-full">{s.open ? "Now" : "Discharge"}</span><span className="record-control-compact">{s.open ? "Now" : "End"}</span>
            </button>
            <button className="btn" aria-label={playing ? "Pause the stay" : "Play the stay"} onClick={() => { if (t >= s.discharge) setT(s.admit); setPlaying(!playing); }}>
              {playing ? <Pause size={15} /> : <Play size={15} />}<span className="record-control-full">{playing ? "Pause" : "Play the stay"}</span><span className="record-control-compact">{playing ? "Pause" : "Play"}</span>
            </button>
          </div>
        </div>
        <div className="loom">
          <div className="knots" aria-hidden="true">
            {s.documents.map((d) => <i key={d.document_id} className="knot" style={{ left: `${((d.recorded_at - s.admit) / span) * 100}%` }} title={d.title} />)}
            {!s.authored && <span className="pin" style={{ left: `${((s.index - s.admit) / span) * 100}%` }}>prediction time</span>}
          </div>
          <input type="range" min={s.admit} max={s.discharge} step={60000} value={t} style={{ ["--p" as string]: `${p}%` }}
            onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} aria-label="Moment to read the record at"
            aria-valuetext={`As of ${fmt(t, tz)} ${tzLabel(s.authored)}; ${v.asof.length} facts recorded and ${v.late.length} event-time facts recorded later`} />
        </div>
        <div className="loom-ends"><span>Care began {fmt(s.admit, tz)}</span><span>Gold ticks: note recording times</span><span>{s.open ? "Now" : "Discharged"} {fmt(s.discharge, tz)}</span></div>
        <nav className="record-jumps" aria-label="Jump to record sections">
          {RECORD_SECTIONS.filter((section) => section.id !== "record-ratings" || v.scores.length > 0)
            .map((section) => <button key={section.id} type="button" onClick={() => jumpTo(section.id)}>{section.label}</button>)}
        </nav>
      </section>

      <div id="record-timeline" className="record-anchor" tabIndex={-1} aria-label="Event and recorded time chart">
        <Suspense fallback={<ChartSlot ratio={RECORDING_RATIO} />}>
          <RecordingChart data={chart} t={t} discharge={s.discharge} ratio={RECORDING_RATIO} />
        </Suspense>
        <p className="small muted">Gold: Event time. Green: Recorded time. At this moment, {v.evt.length.toLocaleString()} facts had reached their event time and {v.asof.length.toLocaleString()} had been recorded. The gap is information a model could not yet know; shading marks the part of the stay after the selected moment.</p>
      </div>

      <div className="compare">
        <div>
          <h3>As of this moment (what RAHA shows)</h3>
          <div className="stat"><b>{v.asof.length.toLocaleString()}</b><span>facts written down by {fmt(t, tz)}</span></div>
          <div style={{ marginTop: "var(--s2)" }}>{TYPES.map((k) => <div className="kv" key={k}><span>{PLURAL[k] ?? human(k)}</span><b>{v.a[k] ?? 0}</b></div>)}</div>
          {v.early.length > 0 && <p className="small muted" style={{ marginTop: "var(--s1)" }}>Includes {v.early.length} order{v.early.length > 1 ? "s" : ""} written before the dose was due, so this column can be larger than the other.</p>}
        </div>
        <div>
          <h3>Event-time shortcut (what a leaky model sees)</h3>
          <div className="stat gold"><b>{v.evt.length.toLocaleString()}</b><span>facts by event time, <b>{v.late.length}</b> not yet recorded</span></div>
          <div style={{ marginTop: "var(--s2)" }}>{TYPES.map((k) => <div className="kv" key={k}><span>{PLURAL[k] ?? human(k)}</span><b>{v.e[k] ?? 0}{(v.e[k] ?? 0) > (v.a[k] ?? 0) && <span className="tag gold" style={{ marginLeft: "var(--s-1)" }}>+{(v.e[k] ?? 0) - (v.a[k] ?? 0)} early</span>}</b></div>)}</div>
        </div>
      </div>

      {v.late.length > 0 && <Card title={<><AlertTriangle size={16} style={{ verticalAlign: -3, color: "var(--gold)" }} /> Seen too early by the shortcut</>} sub="Had happened by this moment but was not yet in the record. Longest delays first.">
        <div className="rows">{v.late.slice(0, 6).map((f, i) => <div key={i} className="kv" style={{ alignItems: "baseline" }}>
          <span><b>{f[2] ?? f[1]}</b> <span className="muted">· {f[0]}</span></span>
          <span className="small muted num">Event time: {fmt(f[4], tz)} · Recorded time: {fmt(f[5], tz)} ({hrs(f[5] - t)} from now)</span>
        </div>)}</div>
      </Card>}

      <div id="record-safety" className="record-anchor" tabIndex={-1}>
        <div className="grid-2">
          <Card title="Open flags" sub={`As of ${fmt(t, tz)} ${tzLabel(s.authored)}`}>
            <div className="stack" style={{ gap: "var(--s1)" }}>
              {flags.map((f, i) => <div key={i} className={`notice ${f.tone}`}><ShieldAlert size={16} /><span>{f.text}</span></div>)}
              {!flags.length && <div className="notice green"><BadgeCheck size={16} />No open safety flags in the record at this moment.</div>}
            </div>
          </Card>
          <RiskCard s={s} t={t} />
        </div>
      </div>

      <div className="grid-2">
        <div id="record-results" className="record-anchor" tabIndex={-1}><Measures s={s} t={t} /></div>
        <div id="record-medicines" className="record-anchor" tabIndex={-1}><Meds s={s} t={t} /></div>
      </div>

      {v.scores.length > 0 && <div id="record-ratings" className="record-anchor" tabIndex={-1}><Scores s={s} t={t} /></div>}

      <div id="record-statements" className="record-anchor" tabIndex={-1}><Statements s={s} t={t} /></div>

      <div id="record-notes" className="record-anchor" tabIndex={-1}><Documents s={s} t={t} /></div>

      <div id="record-handover" className="record-anchor" tabIndex={-1}>
        <Handover s={s} t={t} role={role} names={names} chain={chain} chainError={chainError} flags={flags.map((f) => f.text)}
          onChange={() => { reloadChain(); reloadStay(); }} />
      </div>
    </div>}
  </>;
}

// ---------------------------------------------------------------- risk
function RiskCard({ s, t }: { s: Stay; t: number }) {
  const r = s.risk;
  if (s.authored || !r.as_of) return <Card title="Model score" sub="Proof of concept on open ICU data: death before hospital discharge (eICU) or return within 30 days (MIMIC)">
    <div className="notice plain"><Lock size={16} /><span>{s.authored ? "No score. Authored cases are kept out of every model, so nothing here was learned from them or tested on them." : "No score was stored for this stay."}</span></div>
  </Card>;
  const done = t >= s.discharge;
  return <Card title="Model score at the prediction time" sub={s.outcome_definition ?? ""}>
    <div className="grid-3" style={{ gap: "var(--s2)" }}>
      <div className="stat"><b>{pct(r.as_of.in_use)}</b><span>RAHA model, built on the as-of record. Same in testing and in use.</span></div>
      <div className="stat gold"><b>{r.no_filter ? pct(r.no_filter.in_testing) : "–"}</b><span>Leaky model as it looked in testing (whole stay)</span></div>
      <div className="stat gold"><b>{r.no_filter ? pct(r.no_filter.in_use) : "–"}</b><span>Same leaky model in use (only what was known)</span></div>
    </div>
    <div className={`notice ${done ? "plain" : "plain"}`} style={{ marginTop: "var(--s2)" }}>
      {done ? <><BadgeCheck size={16} /><span>Real outcome: <b>{s.label ? (s.outcome_type ?? "event").replace(/_/g, " ") : "no event"}</b>, from the dataset's discharge record.</span></>
        : <><Lock size={16} /><span>The real outcome stays hidden until you move past discharge.</span></>}
    </div>
  </Card>;
}

// ---------------------------------------------------------------- labs and rating scales
function Measures({ s, t }: { s: Stay; t: number }) {
  const tz = tzFor(s.authored);
  const obs = s.facts.filter((f) => f[0] === "observation");
  const known = new Map<string, Fact>();
  for (const f of obs) if (f[5] <= t) known.set(f[2] || f[1], f);
  const pending = obs.filter((f) => f[4] <= t && f[5] > t);
  const latest = [...known.values()].sort((a, b) => b[5] - a[5]).slice(0, 8);
  return <Card title={<><FlaskConical size={16} style={{ verticalAlign: -3 }} /> Results and rating scales</>} sub="Latest value of each, as of this moment">
    <div className="rows">
      {latest.map((f, i) => <div key={i} className="kv">
        <span>{f[2] || f[1]}<span className="record-times small muted">Event time: {fmt(f[4], tz)}<br />Recorded time: {fmt(f[5], tz)}</span></span>
        <b>{f[3] ?? "reported"}</b>
      </div>)}
      {!latest.length && <span className="muted small">No results written down yet.</span>}
    </div>
    {pending.length > 0 && <div className="notice gold" style={{ marginTop: "var(--s2)" }}><CalendarClock size={16} />
      <span>{pending.length} sample{pending.length > 1 ? "s" : ""} taken but result not back yet: {[...new Set(pending.map((f) => f[2] || f[1]))].slice(0, 3).join(", ")}. A model using event time would already “know” {pending.length > 1 ? "these" : "this"}.</span></div>}
  </Card>;
}

function Meds({ s, t }: { s: Stay; t: number }) {
  const tz = tzFor(s.authored);
  const meds = s.facts.filter((f) => f[0] === "medication" && f[5] <= t);
  const byName = new Map<string, Fact>();
  for (const m of meds) byName.set(m[2], m);
  const list = [...byName.values()].sort((a, b) => b[5] - a[5]).slice(0, 8);
  return <Card title={<><Pill size={16} style={{ verticalAlign: -3 }} /> Medicines ordered</>} sub={`${byName.size} distinct order${byName.size === 1 ? "" : "s"} as of this moment`}>
    <div className="rows">
      {list.map((m, i) => <div key={i} className="kv">
        <span>{m[2]}{m[1] !== "other" && <span className="muted"> · {human(m[1])}</span>}
          <span className="record-times small muted">Event time: {fmt(m[4], tz)}<br />Recorded time: {fmt(m[5], tz)}</span>
        </span>
        <b className="small">{m[4] > t ? <span className="tag line">starts later</span> : <span className="muted">ordered</span>}</b>
      </div>)}
      {!list.length && <span className="muted small">No medicine orders written down yet.</span>}
    </div>
  </Card>;
}

// ---------------------------------------------------------------- scores over time
function Scores({ s, t }: { s: Stay; t: number }) {
  const tz = tzFor(s.authored);
  const all = s.assessments.filter((a) => a.recorded_at <= t).sort((a, b) => a.recorded_at - b.recorded_at);
  const phq = all.filter((a) => a.instrument === "PHQ-9");
  return <Card title="Rating scales" sub="PHQ-9 (depression, 0 to 27) and GAD-7 (anxiety, 0 to 21). Item 9 asks about thoughts of death or self-harm. The chart follows recorded time; each row shows both clocks.">
    {phq.length >= 2 && <div style={{ marginBottom: "var(--s2)" }}>
      <Suspense fallback={<ChartSlot ratio={PHQ_RATIO} />}>
        <PhqChart data={phq.map((a) => ({ date: new Date(a.recorded_at), score: a.total_score }))} ratio={PHQ_RATIO} />
      </Suspense>
    </div>}
    <div className="rows">{all.map((a) => <div key={a.assessment_id} className="kv" style={{ alignItems: "center" }}>
      <span><b>{a.instrument} {a.total_score}</b> <span className="muted">· {a.severity_band}</span>
        {a.item9_positive && <span className="tag red" style={{ marginLeft: "var(--s-1)" }}>item 9 = {a.item_scores[8]}</span>}</span>
      <span className="small muted">{a.source_dataset === "raha_portal" ? "Patient portal" : a.donor_seqn ? `NHANES answers linked by rule (respondent ${a.donor_seqn})` : "Recorded by the care team"} · Event time: {fmt(a.administered_at, tz)} · Recorded time: {fmt(a.recorded_at, tz)}</span>
    </div>)}</div>
  </Card>;
}

// ---------------------------------------------------------------- who said what
const LINK_LABEL: Record<string, string> = { contradicts: "contradicted", corrects: "corrected", supersedes: "superseded", supports: "supported", refers_to: "linked", derived_from: "derived" };

function Statements({ s, t }: { s: Stay; t: number }) {
  const tz = tzFor(s.authored);
  const ev = s.evidence.filter((e) => e.recorded_at <= t).slice().reverse();
  const [all, setAll] = useState(false);
  const shown = all ? ev : ev.slice(0, 14);
  const linkedTo = (id: string) => s.links.filter((l) => l.recorded_at <= t && (l.target_id === id || l.source_id === id));
  const byWho = ev.reduce<Record<string, number>>((m, e) => { m[e.attributed_to] = (m[e.attributed_to] ?? 0) + 1; return m; }, {});
  return <Card title="Who said what" sub={`${ev.length} statements read from the notes by rule-based NLP, each tagged with its speaker: ${Object.entries(byWho).map(([k, n]) => `${n} ${k.split("_")[0]}`).join(", ") || "none yet"}.`}
    actions={ev.length > 14 && <button className="btn" onClick={() => setAll(!all)}>{all ? "Show latest 14" : `Show all ${ev.length}`}</button>}>
    <div className="rows">
      {shown.map((e) => {
        const again = recheck(e.text, e.concept_code, e.assertion_status);
        const links = linkedTo(e.evidence_id);
        return <div key={e.evidence_id} className={`stmt ${e.source_dataset === "raha_portal" ? "live" : ""}`}>
          <div><WhoTag who={e.attributed_to} /></div>
          <div>
            <span className="concept">{human(e.concept_code)}</span> <span className={`tag ${ASSERT_TONE[e.assertion_status] ?? "line"}`}>{e.assertion_status}</span>
            {e.source_dataset === "raha_portal" && <span className="tag river" style={{ marginLeft: "var(--s-1)" }}>sent from the patient portal</span>}
            {links.map((l, i) => <span key={i} className="tag gold" style={{ marginLeft: "var(--s-1)" }} title={l.note ?? l.rule}><Unlink2 size={11} />{l.source_id === e.evidence_id ? l.relationship_type.replace("_", " ") : LINK_LABEL[l.relationship_type]}</span>)}
            <p>“{e.text}”</p>
            {again && <p className="small" style={{ color: "var(--gold)" }}>Re-read with today's rules: {again}. The stored row is never edited; flagged for review.</p>}
          </div>
          <div className="stmt-times small muted">
            <span>Event time: <time>{fmt(e.event_time, tz)}</time></span>
            <span>Recorded time: <time>{fmt(e.recorded_at, tz)}</time></span>
          </div>
        </div>;
      })}
      {!ev.length && <span className="muted small">No statements written down yet at this moment.</span>}
    </div>
  </Card>;
}

// ---------------------------------------------------------------- documents
const SOURCE_NOTE: Record<string, { tone: string; text: string }> = {
  mtsamples: { tone: "gold", text: "Linked by rule: a real transcribed note (MTSamples), not this patient's own" },
  counsel_chat: { tone: "gold", text: "Linked by rule: a real public question (Counsel Chat), not this patient's own words" },
  raha_build: { tone: "stone", text: "Generated by the RAHA build from structured data" },
  raha_authored: { tone: "plum", text: "Authored case: written by the RAHA team" },
  raha_portal: { tone: "river", text: "Written by the patient in the RAHA portal" },
};

function Documents({ s, t }: { s: Stay; t: number }) {
  const tz = tzFor(s.authored);
  const docs = s.documents.filter((d) => d.recorded_at <= t).slice().reverse();
  const hidden = s.documents.length - docs.length;
  return <Card className="record-documents" title={<><FileText size={16} style={{ verticalAlign: -3 }} /> Notes and statements</>} sub={`${docs.length} signed by this moment${hidden ? `, ${hidden} more later in the stay` : ""}. Each is stored with a SHA-256 fingerprint.`}>
    <div className="rows">
      {docs.map((d) => {
        const src = SOURCE_NOTE[d.source_dataset] ?? { tone: "line", text: d.source_dataset };
        return <details key={d.document_id}>
          <summary style={{ cursor: "pointer", listStyle: "none" }}>
            <div className="kv" style={{ borderTop: 0, alignItems: "baseline" }}>
              <span><b>{d.title}</b> <span className="muted">· {d.author ?? d.author_actor_type}</span></span>
              <span className="small muted num">Event time: {fmt(d.event_time, tz)} · Recorded time: {fmt(d.recorded_at, tz)}</span>
            </div>
            <span className={`tag ${src.tone}`}>{src.text}</span>
          </summary>
          <p style={{ marginTop: "var(--s1)", fontSize: "var(--fs-0)", whiteSpace: "pre-wrap", color: "var(--ink-2)" }}>{d.text}</p>
          <p className="small muted" style={{ marginTop: "var(--s-1)", overflowWrap: "anywhere" }}>sha256 {d.content_sha256}</p>
        </details>;
      })}
      {!docs.length && <span className="muted small">No notes signed yet at this moment.</span>}
    </div>
  </Card>;
}

// ---------------------------------------------------------------- handover
function Handover({ s, t, role, names, chain, chainError, flags, onChange }: {
  s: Stay; t: number; role: Role; names: Names; chain: ChainEntry[]; chainError?: string; flags: string[]; onChange: () => void;
}) {
  const notify = useToast();
  const tz = tzFor(s.authored);
  const [rec, setRec] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [copy, setCopy] = useState<ChainEntry[] | null>(null); // local copy for the tamper test
  const [bad, setBad] = useState<number[] | null>(null);
  const shown = copy ?? chain;
  const handovers = chain.filter((c) => c.kind === "HANDOVER");
  const lastAsOf = handovers.length ? handovers[handovers.length - 1].as_of : s.admit;
  const pending = handovers.filter((h) => !h.accepted);

  const build = () => {
    const newEv = s.evidence.filter((e) => e.recorded_at <= t && e.recorded_at > lastAsOf);
    const scores = s.assessments.filter((a) => a.recorded_at <= t);
    const last = scores[scores.length - 1];
    const meds = [...new Set(s.facts.filter((f) => f[0] === "medication" && f[5] <= t).map((f) => f[2]))];
    const pendingLabs = [...new Set(s.facts.filter((f) => f[0] === "observation" && f[4] <= t && f[5] > t).map((f) => f[2] || f[1]))];
    const sbar = {
      situation: `${s.profile?.display_name ?? s.patient_id}, ${s.age ?? "?"} ${s.sex}, ${s.service ?? "under care"}; ${hrs(t - s.admit)} into the stay.`,
      background: s.facts.filter((f) => f[0] === "diagnosis" && f[5] <= t).map((f) => f[2]).slice(0, 4),
      assessment: { open_flags: flags, latest_score: last ? `${last.instrument} ${last.total_score} (${last.severity_band})` : null,
        new_statements: newEv.map((e) => `${human(e.concept_code)} ${e.assertion_status} (${e.attributed_to.split("_")[0]})`) },
      recommendation: rec.trim() || null,
      medicines: meds.slice(0, 10), results_pending: pendingLabs,
    };
    return {
      summary: `Handover as of ${fmt(t, tz)} ${tzLabel(s.authored)}: ${newEv.length} new statements, ${flags.length} open flags${pendingLabs.length ? `, ${pendingLabs.length} results pending` : ""}`,
      body: JSON.stringify({ encounter: s.encounter_id, patient: s.patient_id, as_of: Math.round(t), since: Math.round(lastAsOf), from: names.onShift, to: names.incoming, sbar }),
    };
  };

  const handOver = async () => {
    setBusy(true);
    try {
      const { summary, body } = build();
      const r = await api.handOver(s.encounter_id, t, names.onShift, names.incoming, summary, body);
      notify(`Handover sealed as audit entry #${r.audit_id}. ${names.incoming} will see it waiting.`);
      setRec(""); setCopy(null); setBad(null); onChange();
    } catch (e) { notify(String((e as Error).message), "warn"); } finally { setBusy(false); }
  };
  const accept = async (id: number) => {
    setBusy(true);
    try {
      const r = await api.acceptHandover(id, names.incoming, note);
      notify(`Accepted by ${names.incoming}. Sealed as audit entry #${r.audit_id}.`);
      setNote(""); setCopy(null); setBad(null); onChange();
    } catch (e) { notify(String((e as Error).message), "warn"); } finally { setBusy(false); }
  };
  const verify = async () => { const b = await verifyEntries(shown); setBad(b); notify(b.length ? `Mismatch at audit entry #${b.join(", #")}` : `All ${shown.length} entries match their hashes`, b.length ? "warn" : "ok"); };
  const tamper = () => {
    if (!chain.length) return notify("Seal a handover first", "info");
    const c = chain.map((x) => ({ ...x }));
    const i = Math.floor((c.length - 1) / 2);
    c[i].payload = c[i].payload.replace(/"body_sha256": "([0-9a-f]{6})/, (_m, h: string) => `"body_sha256": "${h.split("").reverse().join("")}`);
    c[i].summary = c[i].summary.replace(/\d+ open flags/, "0 open flags");
    setCopy(c); setBad(null);
    notify(`Your browser's copy of entry #${c[i].audit_id} was quietly edited. Now press Verify.`, "info");
  };

  return <Card title={<><Signature size={16} style={{ verticalAlign: -3 }} /> Handover, sealed in the audit chain</>}
    sub="Built only from the record as of the moment above, in SBAR order. Each seal is an entry in the database's SHA-256 chain, so nobody can later change what the next doctor was told."
    actions={<>
      <button className="btn" onClick={verify} disabled={!shown.length}><ShieldCheck size={15} />Verify</button>
      <button className="btn danger" onClick={tamper} disabled={!chain.length}>Tamper test</button>
      {copy && <button className="btn" onClick={() => { setCopy(null); setBad(null); }}>Restore</button>}
    </>}>
    {role === "doctor" && <div className="split" style={{ marginBottom: "var(--s2)" }}>
      <div className="field"><label htmlFor="rec">Recommendation for {names.incoming} (optional)</label>
        <textarea id="rec" style={{ minHeight: 89 }} value={rec} onChange={(e) => setRec(e.target.value)} placeholder="For example: repeat CIWA-Ar every 4 hours; call if score is 15 or more. Review lithium trough before any dose change." /></div>
      <div className="stack" style={{ gap: "var(--s1)", alignContent: "end" }}>
        <p className="small muted">From <b>{names.onShift}</b> to <b>{names.incoming}</b>, as of {fmt(t, tz)} {tzLabel(s.authored)}.</p>
        <button className="btn primary" disabled={busy} onClick={handOver}><Signature size={15} />Hand over at this moment</button>
      </div>
    </div>}
    {role === "incoming" && pending.length > 0 && <div className="notice gold" style={{ marginBottom: "var(--s2)", display: "grid", gap: "var(--s1)" }}>
      <span><b>{pending.length} handover{pending.length > 1 ? "s" : ""} waiting for you.</b> Read the note below, then accept it on the record.</span>
      <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note, e.g. 'Seen patient at 21:30, agree with plan'" aria-label="Acceptance note" />
      <div className="btn-row">{pending.map((h) => <button key={h.handover_id} className="btn primary" disabled={busy} onClick={() => accept(h.handover_id)}><BadgeCheck size={15} />Accept handover #{h.handover_id} as {names.incoming}</button>)}</div>
    </div>}
    {chainError && <div className="notice red">Could not load the handover chain: {chainError}</div>}
    {bad && <div className={`notice ${bad.length ? "red" : "green"}`} style={{ marginBottom: "var(--s1)" }}>{bad.length ? <><ShieldAlert size={16} />Tampering found at audit entry #{bad.join(", #")}: its fingerprint no longer matches what was sealed.</> : <><ShieldCheck size={16} />Every entry matches its SHA-256 fingerprint and links to the one before it.</>}</div>}
    <div className="chain">
      {shown.slice().reverse().map((c) => <HandoverEntry key={c.audit_id} c={c} bad={!!bad?.includes(c.audit_id)} tz={tz} authored={s.authored} />)}
      {!shown.length && <p className="muted small">No handover yet for this stay. {role === "doctor" ? "Move the thread to the moment you are handing over, add a recommendation if you like, then press the button." : "The doctor on shift has not handed this stay over yet."}</p>}
    </div>
    <p className="small muted" style={{ marginTop: "var(--s2)" }}>Verify re-computes each fingerprint in your browser from the exact text the database hashed. Tamper test edits only your browser's copy; the database itself refuses edits to sealed rows.</p>
  </Card>;
}

function HandoverEntry({ c, bad, tz, authored }: { c: ChainEntry; bad: boolean; tz: string; authored: boolean }) {
  let sbar: { situation?: string; recommendation?: string | null; assessment?: { open_flags?: string[] }; results_pending?: string[] } | null = null;
  try { sbar = c.body ? JSON.parse(c.body).sbar : null; } catch { sbar = null; }
  return <div className={`seal ${bad ? "bad" : ""}`}>
    <span className="n">#{c.audit_id % 1000}</span>
    <div>
      <b>{c.kind === "HANDOVER" ? `${c.actor} → ${c.to_actor}` : `${c.actor} accepted`}</b> <span className={`tag ${c.kind === "HANDOVER" ? (c.accepted ? "green" : "gold") : "green"}`}>{c.kind === "HANDOVER" ? (c.accepted ? "accepted" : "waiting") : "acceptance"}</span>
      <p>{c.summary}</p>
      {sbar?.recommendation && <p><b>Recommendation:</b> {sbar.recommendation}</p>}
      {sbar?.assessment?.open_flags?.length ? <p><b>Flags handed over:</b> {sbar.assessment.open_flags.length}</p> : null}
      <p className="muted">Sealed {fmt(c.at, "Asia/Kolkata")} IST{c.kind === "HANDOVER" ? ` · record as of ${fmt(c.as_of, tz)} ${tzLabel(authored)}` : ""}</p>
    </div>
    <code>audit #{c.audit_id}<br />{short(c.previous_hash)} → {short(c.current_hash)}</code>
  </div>;
}
