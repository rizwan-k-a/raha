// Live record: real stays from the RAHA database (public/data/raha_live.json, made by database/app/export_app_data.py).
// The as-of rule runs here exactly as loom.record_as_of does in PostgreSQL: a fact is visible only if recorded_at <= T.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AlertTriangle, BadgeCheck, FileSignature, Hospital, Lock, Pause, Play, ShieldAlert, ShieldCheck, UserRound } from "lucide-react";
import { Extracted, makeExtractor, sha256 } from "./nlp";

type Fact = [string, string, string, number | null, number, number]; // type, code, label, value, event ms, recorded ms
type Doc = { document_id: string; document_type: string; title: string; author_actor_type: string; event_time: number; recorded_at: number; text: string; source_dataset: string; content_sha256: string };
type Ev = { evidence_id: string; document_id: string; concept_code: string; assertion_status: string; attributed_to: string; text: string; event_time: number; recorded_at: number };
type Assess = { assessment_id: string; instrument: string; item_scores: number[]; total_score: number; severity_band: string; item9_positive: boolean | null; administered_at: number; recorded_at: number; donor_seqn: number | null };
type Link = { relationship_type: string; source_id: string; target_id: string; rule: string; recorded_at: number };
type Risk = Record<string, { in_testing: number; in_use: number }>;
export type Stay = { encounter_id: string; patient_id: string; cohort: "mimic" | "eicu"; split: string; hospital_id: string; sex: string; age: number | null; service: string | null; admit: number; index: number; discharge: number; outcome_definition: string; label: boolean; outcome_type: string | null; facts: Fact[]; documents: Doc[]; evidence: Ev[]; assessments: Assess[]; links: Link[]; risk: Risk };
type Result = { cohort: string; split: string; model: string; feature_condition: string; scored_on: string; metric: string; value: number; ci95_low: number | null; ci95_high: number | null };
type LiveData = { stays: Stay[]; results: Result[]; design: { cohort: string; key: string; value: string }[]; integrity: Record<string, string | number | boolean>; counts: Record<string, number>; lexicon: Record<string, string> };

// ---------------------------------------------------------------- shared store: patient submissions and the audit chain
type Submission = { id: string; stay: string; at: number; phq: number[]; total: number; band: string; item9: boolean; text: string; extracted: Extracted[] };
type Seal = { id: number; at: number; kind: string; stay: string; summary: string; payload: string; prev: string; hash: string };
type Store = { submissions: Submission[]; chain: Seal[] };
let store: Store = { submissions: [], chain: [] };
const listeners = new Set<() => void>();
const setStore = (next: Store) => { store = next; listeners.forEach((l) => l()); };
const useStore = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => store);

async function seal(kind: string, stay: string, summary: string, payload: object) {
  const prev = store.chain.length ? store.chain[store.chain.length - 1].hash : "0".repeat(64);
  const id = store.chain.length + 1;
  const at = Date.now();
  const body = JSON.stringify(payload);
  const hash = await sha256([prev, id, at, kind, stay, body].join("|"));
  setStore({ ...store, chain: [...store.chain, { id, at, kind, stay, summary, payload: body, prev, hash }] });
}
async function verifyChain(chain: Seal[]) {
  let prev = "0".repeat(64);
  for (const s of chain) {
    const h = await sha256([prev, s.id, s.at, s.kind, s.stay, s.payload].join("|"));
    if (s.prev !== prev || h !== s.hash) return s.id;
    prev = s.hash;
  }
  return null;
}

// ---------------------------------------------------------------- data loading
let cache: Promise<LiveData> | null = null;
function useLiveData() {
  const [data, setData] = useState<LiveData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    cache ??= fetch(`${import.meta.env.BASE_URL}data/raha_live.json`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    cache.then(setData).catch((e) => setError(String(e)));
  }, []);
  return { data, error };
}

const fmt = (ms: number) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const hrs = (ms: number) => `${ms >= 0 ? "+" : "-"}${Math.abs(ms / 3.6e6).toFixed(1)} h`;
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const WHO: Record<string, [string, string]> = {
  clinician_observed: ["CLINICIAN", "who-clin"], patient_reported: ["PATIENT", "who-pat"],
  family_reported: ["FAMILY", "who-fam"], ai_generated: ["AI", "who-ai"],
};
const splitLabel = (s: Stay) => s.split === "held_out_test" ? (s.cohort === "eicu" ? "LOCKED TEST · UNSEEN HOSPITAL" : "LOCKED TEST PATIENT") : "DEVELOPMENT";
const cohortLabel = (s: Stay) => s.cohort === "eicu" ? `eICU · ${s.hospital_id.replace("eicu_", "hospital ")}` : "MIMIC-IV · BIDMC";

function Loading({ error }: { error: string }) {
  return <div className="content"><div className="panel live-empty">{error ? `Could not load live data: ${error}` : "Loading real records..."}</div></div>;
}
function Head({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return <div className="page-header"><div><h1>{title}</h1><p>{description}</p></div><div className="page-actions">{children}</div></div>;
}

// ---------------------------------------------------------------- clinician view
export function ClinicianLive({ notify }: { notify: (m: string) => void }) {
  const { data, error } = useLiveData();
  const st = useStore();
  const [sel, setSel] = useState(0);
  const [t, setT] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState<number | null | undefined>(undefined);
  const stay = data?.stays[sel];
  const now = t ?? stay?.index ?? 0;

  useEffect(() => { if (stay) setT(stay.index); }, [sel, data]);
  useEffect(() => {
    if (!playing || !stay) return;
    const step = (stay.discharge - stay.admit) / 120;
    const id = window.setInterval(() => setT((v) => { const n = (v ?? stay.admit) + step; if (n >= stay.discharge) { setPlaying(false); return stay.discharge; } return n; }), 80);
    return () => window.clearInterval(id);
  }, [playing, stay]);

  const view = useMemo(() => {
    if (!stay) return null;
    const asof = stay.facts.filter((f) => f[5] <= now);
    const evt = stay.facts.filter((f) => f[4] <= now);
    const late = evt.filter((f) => f[5] > now).sort((a, b) => b[5] - b[4] - (a[5] - a[4]));
    const byType = (fs: Fact[]) => fs.reduce<Record<string, number>>((m, f) => { m[f[0]] = (m[f[0]] ?? 0) + 1; return m; }, {});
    const ev = stay.evidence.filter((e) => e.recorded_at <= now);
    const docs = stay.documents.filter((d) => d.recorded_at <= now);
    const phq = stay.assessments.filter((a) => a.instrument === "PHQ-9" && a.recorded_at <= now).sort((a, b) => a.recorded_at - b.recorded_at);
    const known = new Set([...ev.map((e) => e.evidence_id), ...stay.assessments.filter((a) => a.recorded_at <= now).map((a) => a.assessment_id)]);
    const contradictions = stay.links.filter((l) => l.relationship_type === "contradicts" && l.recorded_at <= now && known.has(l.source_id));
    const corrections = stay.links.filter((l) => l.relationship_type === "corrects" && l.recorded_at <= now);
    return { asof, evt, late, a: byType(asof), e: byType(evt), ev, docs, phq, contradictions, corrections };
  }, [stay, now]);

  if (!data || !stay || !view) return <Loading error={error} />;
  const subs = st.submissions.filter((s) => s.stay === stay.encounter_id);
  const lastPhq = view.phq[view.phq.length - 1];
  const si = view.ev.filter((e) => e.concept_code === "suicidal_ideation" && e.assertion_status === "present");
  const flags = [
    ...(lastPhq?.item9_positive ? [`PHQ-9 item 9 = ${lastPhq.item_scores[8]} (thoughts of self-harm)`] : []),
    ...subs.filter((s) => s.item9).map((s) => `Patient portal ${fmt(s.at)}: item 9 = ${s.phq[8]}`),
    ...(si.length ? [`${si.length} statement(s) of suicidal ideation present`] : []),
    ...(view.contradictions.length ? [`${view.contradictions.length} contradiction(s) need review`] : []),
  ];
  const r = stay.risk;
  const afterDischarge = now >= stay.discharge;
  const sealed = st.chain.filter((c) => c.stay === stay.encounter_id && c.kind === "HANDOVER");
  const lastHandover = sealed.length ? JSON.parse(sealed[sealed.length - 1].payload).as_of as number : stay.admit;

  const handover = async () => {
    const newEv = view.ev.filter((e) => e.recorded_at > lastHandover);
    const payload = {
      stay: stay.encounter_id, patient: stay.patient_id, as_of: now, previous_handover_as_of: lastHandover,
      facts_known: view.asof.length, new_statements: newEv.map((e) => ({ id: e.evidence_id, concept: e.concept_code, assertion: e.assertion_status, who: e.attributed_to })),
      open_flags: flags, latest_phq9: lastPhq ? { total: lastPhq.total_score, band: lastPhq.severity_band } : null,
      not_yet_recorded_at_handover: view.late.length,
    };
    await seal("HANDOVER", stay.encounter_id, `Handover as of ${fmt(now)}: ${newEv.length} new statements, ${flags.length} open flags`, payload);
    notify("Handover sealed in the audit chain");
  };
  const verify = async () => { const b = await verifyChain(store.chain); setBroken(b); notify(b ? `Chain broken at entry ${b}` : `Chain valid: ${store.chain.length} entries`); };
  const tamper = () => {
    if (!store.chain.length) return notify("Seal a handover first");
    const c = [...store.chain]; const i = Math.floor(c.length / 2);
    c[i] = { ...c[i], payload: c[i].payload.replace(/"open_flags":\[[^\]]*\]/, '"open_flags":[]') };
    setStore({ ...store, chain: c }); setBroken(undefined); notify(`Entry ${c[i].id} quietly edited: open flags removed`);
  };

  return <div className="content">
    <Head title="Doctor view: the record as of a moment" description="Real hospital stays. Move the time: the left column is what the system knew then (RAHA), the right is what a model trained on event time would see.">
      <span className="status-verified">{data.counts.patients.toLocaleString()} PATIENTS · {data.counts.hospitals} HOSPITALS</span>
    </Head>
    <div className="live-grid">
      <div className="panel live-stays">
        <div className="panel-head"><div><h2>STAYS</h2><span>{data.stays.length} REAL RECORDS</span></div></div>
        {data.stays.map((s, i) => <button key={s.encounter_id} className={`live-stay ${i === sel ? "selected" : ""}`} onClick={() => { setSel(i); setPlaying(false); setBroken(undefined); }}>
          <Hospital size={15} /><div><strong>{s.patient_id} · {s.sex}, {s.age ?? "?"}</strong><span>{cohortLabel(s)}</span><em className={s.split === "held_out_test" ? "status-review" : "status-uncertain"}>{splitLabel(s)}</em></div>
        </button>)}
      </div>

      <div className="live-main">
        <div className="panel">
          <div className="panel-head"><div><h2>TIME</h2><span>{fmt(now)} UTC · {hrs(now - stay.admit)} from admission</span></div>
            <div className="panel-tools">
              <button className="button quiet" onClick={() => { setT(stay.index); setPlaying(false); }}>PREDICTION TIME</button>
              <button className="button secondary" onClick={() => { if (now >= stay.discharge) setT(stay.admit); setPlaying(!playing); }}>{playing ? <Pause size={14} /> : <Play size={14} />}{playing ? "Pause" : "Play stay"}</button>
            </div>
          </div>
          <div className="live-slider">
            <input type="range" min={stay.admit} max={stay.discharge} step={60000} value={now} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} aria-label="Time in the stay" />
            <div className="live-marker" style={{ left: `calc(19px + (100% - 38px) * ${(stay.index - stay.admit) / (stay.discharge - stay.admit)})` }}><span>prediction time</span></div>
            <div className="live-ends"><span>admission {fmt(stay.admit)}</span><span>discharge {fmt(stay.discharge)}</span></div>
          </div>
          <div className="live-compare">
            <div><h3>AS-OF RECORD (RAHA)</h3><strong>{view.asof.length.toLocaleString()}</strong><span>facts recorded by now</span>
              <ul>{["diagnosis", "observation", "medication", "document", "assessment"].map((k) => <li key={k}><span>{k}</span><b>{view.a[k] ?? 0}</b></li>)}</ul></div>
            <div className="leak"><h3>EVENT-TIME SHORTCUT</h3><strong>{view.evt.length.toLocaleString()}</strong><span>facts that had happened, <b>{view.late.length}</b> not yet written down</span>
              <ul>{["diagnosis", "observation", "medication", "document", "assessment"].map((k) => <li key={k}><span>{k}</span><b>{view.e[k] ?? 0}</b>{(view.e[k] ?? 0) > (view.a[k] ?? 0) && <em>+{(view.e[k] ?? 0) - (view.a[k] ?? 0)} early</em>}</li>)}</ul></div>
          </div>
          {view.late.length > 0 && <div className="live-late"><h3><AlertTriangle size={14} /> Seen too early by the shortcut (top 6)</h3>
            {view.late.slice(0, 6).map((f, i) => <div key={i}><span>{f[0]}</span><strong>{f[2]}</strong><small>happened {fmt(f[4])} · recorded {fmt(f[5])} ({hrs(f[5] - now)} from now)</small></div>)}</div>}
        </div>

        <div className="live-two">
          <div className="panel">
            <div className="panel-head"><div><h2>RISK AT THE PREDICTION TIME</h2><span>{stay.outcome_definition}</span></div></div>
            <div className="live-risk">
              <div><span>RAHA model (as-of)</span><strong>{r.as_of ? pct(r.as_of.in_use) : "-"}</strong><small>same in testing and in use</small></div>
              <div className="leak"><span>Leaky model, in testing</span><strong>{r.no_filter ? pct(r.no_filter.in_testing) : "-"}</strong><small>used the whole stay</small></div>
              <div className="leak"><span>Same leaky model, in use</span><strong>{r.no_filter ? pct(r.no_filter.in_use) : "-"}</strong><small>only what was known</small></div>
            </div>
            <div className="live-outcome">{afterDischarge ? <><b>Outcome:</b> {stay.label ? (stay.outcome_type ?? "yes").replace(/_/g, " ") : "no event"} (real, from {stay.cohort === "eicu" ? "eICU discharge status" : "MIMIC encounters and deaths"})</> : <><Lock size={13} /> Outcome hidden until discharge</>}</div>
          </div>
          <div className="panel">
            <div className="panel-head"><div><h2>OPEN FLAGS</h2><span>as of {fmt(now)}</span></div></div>
            {flags.length ? flags.map((f) => <div className="live-flag" key={f}><ShieldAlert size={14} />{f}</div>) : <div className="live-muted">No open safety flags in the record yet.</div>}
            {lastPhq && <div className="live-muted">Latest PHQ-9: {lastPhq.total_score} ({lastPhq.severity_band}), NHANES respondent {lastPhq.donor_seqn}</div>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><div><h2>WHO SAID WHAT (NLP + ATTRIBUTION)</h2><span>{view.ev.length} statements recorded · {view.corrections.length} corrections · {view.contradictions.length} contradictions</span></div></div>
          <div className="live-ev">
            {[...subs.flatMap((s) => s.extracted.map((x, i) => ({ key: `${s.id}-${i}`, who: x.who, concept: x.concept, status: x.assertion, text: x.text, at: s.at, live: true }))),
              ...view.ev.slice(-14).reverse().map((e) => ({ key: e.evidence_id, who: e.attributed_to, concept: e.concept_code, status: e.assertion_status, text: e.text, at: e.recorded_at, live: false }))]
              .map((e) => <div key={e.key} className={`live-ev-row ${e.live ? "is-live" : ""}`}>
                <span className={`who ${WHO[e.who]?.[1]}`}>{WHO[e.who]?.[0] ?? e.who}</span>
                <div><strong>{e.concept.replace(/_/g, " ")} <em className={e.status === "present" ? "status-review" : "status-uncertain"}>{e.status}</em>{e.live && <em className="status-verified">JUST SUBMITTED</em>}</strong><p>{e.text}</p></div>
                <time>{fmt(e.at)}</time>
              </div>)}
            {!view.ev.length && !subs.length && <div className="live-muted">No statements recorded yet at this time.</div>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><div><h2>HANDOVER, SEALED IN THE AUDIT CHAIN</h2><span>{st.chain.length} entries · each hash covers the one before</span></div>
            <div className="panel-tools">
              <button className="button primary" onClick={handover}><FileSignature size={14} />Hand over at this time</button>
              <button className="button secondary" onClick={verify}><ShieldCheck size={14} />Verify chain</button>
              <button className="button danger" onClick={tamper}>Tamper test</button>
            </div>
          </div>
          {broken !== undefined && <div className={broken ? "live-flag" : "live-ok"}>{broken ? `Tampering detected at entry ${broken}: its hash no longer matches.` : "Chain valid: every entry matches its hash."}</div>}
          <div className="live-chain">{st.chain.slice().reverse().map((c) => <div key={c.id} className={broken === c.id ? "bad" : ""}>
            <b>#{c.id}</b><span>{c.kind}</span><p>{c.summary}</p><code>{c.prev.slice(0, 10)} → {c.hash.slice(0, 10)}</code></div>)}
            {!st.chain.length && <div className="live-muted">Move the time, then press "Hand over at this time". The note lists what is new since the last handover and the open flags, built only from the as-of record.</div>}
          </div>
        </div>
      </div>
    </div>
  </div>;
}

// ---------------------------------------------------------------- patient view
const PHQ_ITEMS = ["Little interest or pleasure in doing things", "Feeling down, depressed, or hopeless", "Trouble falling or staying asleep, or sleeping too much",
  "Feeling tired or having little energy", "Poor appetite or overeating", "Feeling bad about yourself, or that you are a failure",
  "Trouble concentrating on things", "Moving or speaking slowly, or being fidgety or restless", "Thoughts that you would be better off dead, or of hurting yourself"];
const ANSWERS = ["Not at all", "Several days", "More than half the days", "Nearly every day"];
const band = (t: number) => t < 5 ? "minimal" : t < 10 ? "mild" : t < 15 ? "moderate" : t < 20 ? "moderately severe" : "severe";

export function PatientLive({ notify }: { notify: (m: string) => void }) {
  const { data, error } = useLiveData();
  const st = useStore();
  const [sel, setSel] = useState(0);
  const [phq, setPhq] = useState<number[]>(Array(9).fill(-1));
  const [text, setText] = useState("");
  const extract = useMemo(() => data ? makeExtractor(data.lexicon) : null, [data]);
  const preview = useMemo(() => extract && text.trim() ? extract(text, "patient_statement") : [], [extract, text]);
  if (!data || !extract) return <Loading error={error} />;
  const stay = data.stays[sel];
  const done = phq.every((v) => v >= 0);
  const total = phq.reduce((a, b) => a + Math.max(b, 0), 0);

  const submit = async () => {
    const at = Date.now();
    const s: Submission = { id: `PT-${at}`, stay: stay.encounter_id, at, phq, total, band: band(total), item9: phq[8] > 0, text, extracted: extract(text, "patient_statement") };
    setStore({ ...store, submissions: [...store.submissions, s] });
    await seal("PATIENT_SUBMISSION", stay.encounter_id, `PHQ-9 ${total} (${band(total)}), ${s.extracted.length} statements, item 9 = ${phq[8]}`,
      { stay: stay.encounter_id, recorded_at: at, phq9: phq, statements: s.extracted.map((x) => ({ concept: x.concept, assertion: x.assertion })), text_sha256: await sha256(text) });
    notify(s.item9 ? "Submitted. A safety flag is now on the doctor's view." : "Submitted and sealed in the audit chain");
    setPhq(Array(9).fill(-1)); setText("");
  };

  return <div className="content">
    <Head title="Patient view: how are you feeling?" description="The patient answers the PHQ-9 and writes in their own words. RAHA stamps the time it was recorded, tags each statement as patient-reported, and seals it." />
    <div className="live-two">
      <div className="panel">
        <div className="panel-head"><div><h2>PATIENT</h2><span>choose whose portal this is</span></div></div>
        <select className="live-select" value={sel} onChange={(e) => setSel(Number(e.target.value))}>{data.stays.map((s, i) => <option key={s.encounter_id} value={i}>{s.patient_id} · {cohortLabel(s)}</option>)}</select>
        <div className="live-phq">{PHQ_ITEMS.map((q, i) => <fieldset key={q} className={i === 8 ? "item9" : ""}><legend>{i + 1}. {q}</legend>
          <div>{ANSWERS.map((a, v) => <label key={a} className={phq[i] === v ? "on" : ""}><input type="radio" name={`q${i}`} checked={phq[i] === v} onChange={() => setPhq(phq.map((x, j) => j === i ? v : x))} />{a}</label>)}</div></fieldset>)}</div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h2>IN YOUR OWN WORDS</h2><span>optional</span></div></div>
        <textarea className="live-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: I can't sleep and I feel hopeless. I don't drink alcohol." />
        <div className="live-muted">What RAHA reads from it (rule-based NLP, runs in your browser):</div>
        <div className="live-ev">{preview.map((x, i) => <div key={i} className="live-ev-row"><span className="who who-pat">PATIENT</span><div><strong>{x.concept.replace(/_/g, " ")} <em className={x.assertion === "present" ? "status-review" : "status-uncertain"}>{x.assertion}</em></strong><p>matched "{x.term}"</p></div></div>)}
          {!preview.length && <div className="live-muted">Nothing recognised yet.</div>}</div>
        <div className="live-score"><span>PHQ-9 total</span><strong>{done ? total : "-"}</strong><small>{done ? band(total) : "answer all nine"}</small></div>
        {done && phq[8] > 0 && <div className="live-flag"><ShieldAlert size={14} />You said you have had thoughts of hurting yourself. A clinician will contact you today. If you are in danger now, call Tele-MANAS 14416 or 112.</div>}
        <button className="button primary" disabled={!done} onClick={submit}><UserRound size={14} />Submit to my care team</button>
        <div className="live-muted">{st.submissions.length} submission(s) this session. Open the doctor view to see them arrive.</div>
      </div>
    </div>
  </div>;
}

// ---------------------------------------------------------------- results
export function ResultsLive() {
  const { data, error } = useLiveData();
  if (!data) return <Loading error={error} />;
  const get = (cohort: string, split: string, cond: string, scored: string) => data.results.find((r) => r.cohort === cohort && r.split === split && r.model === "gradient_boosting" && r.feature_condition === cond && r.metric === "auroc" && r.scored_on === scored);
  const rows = (["cross_validation", "held_out_test"] as const).flatMap((split) => (["as_of", "event_time", "no_filter"] as const).map((cond) => ({ split, cond, v: get("eicu", split, cond, "validation"), d: get("eicu", split, cond, "deployment") })));
  const x = (v: number) => ((v - 0.5) / 0.5) * 100;
  const ig = data.integrity;
  return <div className="content">
    <Head title="Results: what leakage costs" description="eICU in-hospital death, gradient-boosted trees. Cyan: score reported in testing. Gold: score on what was known 24 h after ICU admission. Lines are 95% intervals." />
    <div className="panel live-results">
      {rows.map((r) => r.v && r.d && <div className="live-res-row" key={r.split + r.cond}>
        <span>{r.split === "held_out_test" ? "Unseen hospitals" : "Cross-validation"} · {r.cond.replace("_", "-")}</span>
        <div className="live-axis">
          {[r.v, r.d].map((m, i) => <div key={i} className={i ? "dep" : "val"}><i style={{ left: `${x(m.ci95_low ?? m.value)}%`, width: `${x(m.ci95_high ?? m.value) - x(m.ci95_low ?? m.value)}%` }} /><b style={{ left: `${x(m.value)}%` }} title={m.value.toFixed(3)} /></div>)}
        </div>
        <strong>{r.v.value.toFixed(2)} → {r.d.value.toFixed(2)}</strong>
      </div>)}
      <div className="live-res-scale"><span>0.5 coin toss</span><span>0.75</span><span>1.0 perfect</span></div>
    </div>
    <div className="live-two">
      <div className="panel"><div className="panel-head"><div><h2>SOVEREIGN VAULT</h2><span>checked {String(ig.checked_at).slice(0, 16)}</span></div></div>
        <div className="live-muted">{ig.chain_valid ? <BadgeCheck size={14} /> : <ShieldAlert size={14} />} Audit chain valid: {String(ig.chain_valid)} · {Number(ig.audit_events).toLocaleString()} events</div>
        <div className="live-muted">As-of checkpoints rebuilt exactly: {String(ig.checkpoints_exact)} of {String(ig.checkpoints)}</div>
        <div className="live-muted">Documents with a changed hash: {String(ig.documents_with_hash_mismatch)}</div></div>
      <div className="panel"><div className="panel-head"><div><h2>DESIGN</h2><span>locked before any model was fitted</span></div></div>
        {data.design.filter((d) => ["development", "held_out_test"].includes(d.key)).map((d) => <div className="live-muted" key={d.cohort + d.key}><b>{d.cohort.toUpperCase()} {d.key.replace(/_/g, " ")}:</b> {d.value}</div>)}</div>
    </div>
  </div>;
}
