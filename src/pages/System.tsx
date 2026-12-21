// Admin page: live connections, database counts, the audit chain and the data pipeline.
// Only read functions are called here; write functions are listed but never invoked.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, CircleAlert, CircleCheck, ExternalLink, RefreshCw } from "lucide-react";
import { api, DB_LABEL } from "@/data/api";
import type { AuditRow, Overview } from "@/data/types";
import { Card, PageHead, fmt, short } from "@/ui/kit";
import { HEADS } from "./heads";
import { AdminSection, Source, Toc, n0 } from "./Calculations";
import "./admin.css";

type Check = { name: string; fn: string; purpose: string; status: "pending" | "ok" | "error"; ms?: number; bytes?: number; rows?: string; error?: string };
type Verify = Awaited<ReturnType<typeof api.verifyChain>>;

const SECTIONS = [
  { id: "sys-connections", title: "Connections" },
  { id: "sys-glance", title: "Database at a glance" },
  { id: "sys-chain", title: "Audit chain" },
  { id: "sys-process", title: "Process" },
];

// Every read the page times, in display order. All six rows render from the first frame, so the
// table never grows or re-flows while the calls come back.
const PLAN: { name: string; fn: string; purpose: string }[] = [
  { name: "Overview", fn: "raha_overview", purpose: "Headline counts, audit head, model results and study design" },
  { name: "Stay list", fn: "raha_stays", purpose: "Ward list: showcase and authored stays" },
  { name: "Audit tail", fn: "raha_audit_tail", purpose: "Latest audit entries with hashes and payloads" },
  { name: "Verify chain", fn: "raha_verify_chain", purpose: "Walks every audit entry and re-hashes it in the database" },
  { name: "One stay", fn: "raha_stay", purpose: "Full record of the first authored stay: facts, documents, statements, scores, links, risk" },
  { name: "Handovers", fn: "raha_handovers", purpose: "Sealed handovers and acceptances for that stay" },
];
const pending = (): Check[] => PLAN.map((p) => ({ ...p, status: "pending" }));

const WRITES: [string, string][] = [
  ["raha_submit_checkin", "Patient check-in: PHQ-9, free text and extracted statements"],
  ["raha_hand_over", "Doctor seals a handover with the SHA-256 of its body"],
  ["raha_accept_handover", "Incoming doctor accepts a handover"],
];

const BARS: { key: string; label: string; tone: string }[] = [
  { key: "observations", label: "Lab and vital results", tone: "river" },
  { key: "audit_events", label: "Audit entries", tone: "gold" },
  { key: "checkpoints", label: "As-of checkpoints", tone: "plum" },
  { key: "statements", label: "Extracted statements", tone: "green" },
  { key: "stays", label: "Stays with an outcome", tone: "river" },
  { key: "patients", label: "Patients", tone: "green" },
  { key: "real_patients", label: "Real patients", tone: "green" },
  { key: "hospitals", label: "Hospitals", tone: "stone" },
  { key: "authored_patients", label: "Authored cases", tone: "stone" },
  { key: "handovers", label: "Sealed handovers", tone: "gold" },
];

const sizeOf = (x: unknown) => new TextEncoder().encode(JSON.stringify(x) ?? "").length;
const kb = (b?: number) => (b == null ? "—" : b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} kB`);
const host = (() => { try { return import.meta.env.VITE_SUPABASE_URL ? new URL(import.meta.env.VITE_SUPABASE_URL).host : null; } catch { return null; } })();

export function System() {
  const [checks, setChecks] = useState<Check[]>(pending);
  const [running, setRunning] = useState(false);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [ov, setOv] = useState<Overview | null>(null);
  const [tail, setTail] = useState<AuditRow[] | null>(null);
  const [verify, setVerify] = useState<Verify | null>(null);
  const runId = useRef(0);

  const run = useCallback(async () => {
    const id = ++runId.current;
    setRunning(true);
    const list = pending();
    if (id === runId.current) setChecks([...list]);
    const put = (fn: string, patch: Partial<Check>) => {
      const i = list.findIndex((x) => x.fn === fn);
      list[i] = { ...list[i], ...patch };
      if (id === runId.current) setChecks([...list]);
    };
    async function time<T>(fn: string, call: () => Promise<T>, rows: (d: T) => string): Promise<T | null> {
      const t0 = performance.now();
      try {
        const d = await call();
        put(fn, { status: "ok", ms: performance.now() - t0, bytes: sizeOf(d), rows: rows(d) });
        return d;
      } catch (e) {
        put(fn, { status: "error", ms: performance.now() - t0, error: (e as Error).message });
        return null;
      }
    }
    const [o, stays, t, v] = await Promise.all([
      time("raha_overview", () => api.overview(), (d) => `${Object.keys(d.counts).length} counts, ${d.results.length} results, ${d.design.length} design rows`),
      time("raha_stays", () => api.stays(), (d) => `${d.length} stays`),
      time("raha_audit_tail", () => api.auditTail(20), (d) => `${d.length} entries`),
      time("raha_verify_chain", () => api.verifyChain(), (d) => `${n0(d.events)} entries walked, ${n0(d.broken_entries)} broken`),
    ]);
    const first = stays?.find((s) => s.authored)?.encounter_id ?? stays?.[0]?.encounter_id;
    if (first) {
      await Promise.all([
        time("raha_stay", () => api.stay(first, { fresh: true }), (d) => `${first}: ${d.facts.length} facts, ${d.documents.length} documents, ${d.evidence.length} statements`),
        time("raha_handovers", () => api.handovers(first, { fresh: true }), (d) => `${first}: ${d.length} entries`),
      ]);
    } else {
      put("raha_stay", { status: "error", error: "No stay available to test" });
      put("raha_handovers", { status: "error", error: "No stay available to test" });
    }
    if (id !== runId.current) return;
    if (o) setOv(o);
    if (t) setTail(t);
    if (v) setVerify(v);
    setRanAt(Date.now());
    setRunning(false);
  }, []);

  useEffect(() => { void run(); return () => { runId.current++; }; }, [run]);

  const ok = checks.filter((c) => c.status === "ok").length;
  const failed = checks.filter((c) => c.status === "error").length;
  const max = Math.max(1, ...BARS.map((b) => ov?.counts[b.key] ?? 0));
  const logW = (n: number) => (n <= 0 ? 0 : Math.max(2, (Math.log10(n + 1) / Math.log10(max + 1)) * 100));

  return <div className="sys-page">
    <PageHead {...HEADS.system} />
    <Toc base="#/panel/system" items={SECTIONS} />

    <AdminSection id="sys-connections" title="Connections" intro="Every read function the app uses, called from this browser and timed with performance.now(). Write functions are listed but not called.">
      <Card title="Read functions" sub={<>{DB_LABEL}{host ? <> · <code>{host}</code></> : null}</>}
        actions={<button className="btn primary" onClick={() => void run()} disabled={running}><RefreshCw size={16} aria-hidden="true" />{running ? "Checking…" : "Re-run checks"}</button>}>
        <p className="small muted" role="status" aria-live="polite">
          {running ? `Running ${PLAN.length} checks…` : ranAt ? `${ok} of ${checks.length} calls succeeded${failed ? `, ${failed} failed` : ""} · finished ${fmt(ranAt)} UTC` : "Starting…"}
        </p>
        <div className="scroll-x">
          <table className="ward-table calc-table sys-checks">
            <caption>Read functions: status, latency and size of the reply</caption>
            <colgroup><col className="c-call" /><col className="c-purpose" /><col className="c-status" /><col className="c-num" /><col className="c-num" /><col className="c-ret" /></colgroup>
            <thead><tr><th scope="col">Call</th><th scope="col">Purpose</th><th scope="col">Status</th><th scope="col" className="num">Latency</th><th scope="col" className="num">Size</th><th scope="col">Returned</th></tr></thead>
            <tbody>{checks.map((c) => <tr key={c.fn}>
              <th scope="row">{c.name}<span className="calc-ci"><code>{c.fn}</code></span></th>
              <td className="calc-wide">{c.purpose}</td>
              <td>{c.status === "ok" ? <span className="tag green">ok</span> : c.status === "error" ? <span className="tag red">error</span> : <span className="tag line">running</span>}
                {c.error && <span className="calc-ci">{c.error}</span>}</td>
              <td className="num">{c.ms == null ? "—" : `${c.ms.toFixed(0)} ms`}</td>
              <td className="num">{kb(c.bytes)}</td>
              <td className="calc-wide">{c.rows ?? "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </Card>
      <Card title="Write functions" sub="Write: exercised from the doctor and patient screens, not called here">
        <div className="rows">{WRITES.map(([fn, what]) => <div key={fn} className="kv"><span><code>{fn}</code></span><span className="muted">{what}</span></div>)}</div>
      </Card>
      <Source>Functions: database/app/app_api.sql; client wrappers: src/data/api.ts (a read that times out is retried once, so a slow first call can include one retry).</Source>
    </AdminSection>

    <AdminSection id="sys-glance" title="Database at a glance" intro="Live counts from raha_overview. Bar length uses a log scale because lab and vital results outnumber everything else by far.">
      <Card title="Row counts" sub={ov ? `Read at ${fmt(ov.server_time)} UTC` : "Waiting for raha_overview"}>
        {ov ? <ul className="sys-bars" aria-label="Row counts, log scale">
          {BARS.filter((b) => ov.counts[b.key] != null).map((b) => <li className="sys-bar" key={b.key}>
            <span className="label">{b.label}</span>
            <span className="sys-track" aria-hidden="true"><span className={`sys-fill ${b.tone}`} style={{ display: "block", width: `${logW(ov.counts[b.key])}%` }} /></span>
            <span className="value">{n0(ov.counts[b.key])}</span>
          </li>)}
        </ul> : <div className="skeleton" style={{ height: 233 }} />}
      </Card>
      <Source>What each count measures and its SQL: <a href="#/panel/calc">Calculations</a> → Every number on screen.</Source>
    </AdminSection>

    <AdminSection id="sys-chain" title="Audit chain" intro="The newest entries of the hash-chained audit log and the database's own check of the whole chain.">
      <div className="grid-2">
        <Card title="Head of the chain">
          {ov?.head ? <div>
            <div className="kv"><span>Latest entry</span><b>#{n0(ov.head.audit_id)}</b></div>
            <div className="kv"><span>Last event</span><b>{fmt(ov.head.at)} UTC</b></div>
            <div className="kv"><span>Entries in the log</span><b>{n0(ov.counts.audit_events)}</b></div>
            <p className="small muted">Head hash</p>
            <p className="calc-hash">{ov.head.hash}</p>
          </div> : <p className="small muted">{ov ? "The audit log is empty." : "Waiting for raha_overview."}</p>}
        </Card>
        <Card title="Verify result">
          {verify ? <div className={`notice ${verify.chain_valid ? "green" : "red"}`}>
            {verify.chain_valid ? <CircleCheck size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
            <div>
              <b>{verify.chain_valid ? `All ${n0(verify.events)} entries check out.` : `${n0(verify.broken_entries)} of ${n0(verify.events)} entries do not match.`}</b>
              <div className="kv"><span>Broken entries</span><b>{n0(verify.broken_entries)}</b></div>
              <div className="kv"><span>Checked at</span><b>{fmt(verify.checked_at)} UTC</b></div>
              <div className="kv"><span>Head hash</span><b className="calc-mono">{short(verify.head_hash, 16)}…</b></div>
            </div>
          </div> : <p className="small muted">Waiting for raha_verify_chain.</p>}
        </Card>
      </div>
      <Card title="Latest audit entries" sub="raha_audit_tail(20)">
        {tail ? <div className="scroll-x"><table className="ward-table calc-table">
          <caption>Latest {tail.length} audit entries, newest first</caption>
          <thead><tr><th scope="col" className="num">Entry</th><th scope="col">When (UTC)</th><th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Resource</th><th scope="col">Previous hash</th><th scope="col">Hash</th></tr></thead>
          <tbody>{tail.map((r) => <tr key={r.audit_id}>
            <td className="num">#{n0(r.audit_id)}</td><td>{fmt(r.at)}</td><td>{r.actor}</td><td><code>{r.action}</code></td>
            <td><code>{r.resource_type}</code><span className="calc-ci">{r.resource_id}</span></td>
            <td><code>{short(r.previous_hash, 12)}</code></td><td><code>{short(r.current_hash, 12)}</code></td>
          </tr>)}</tbody>
        </table></div> : <p className="small muted">Waiting for raha_audit_tail.</p>}
      </Card>
      <Source>Rule: current_hash = SHA-256(previous_hash | audit_id | time | actor | action | resource | details), database/sql/04_ygg_vault.sql. Formula details: <a href="#/panel/calc">Calculations</a> → Audit hash chain.</Source>
    </AdminSection>

    <AdminSection id="sys-process" title="Process" intro="From public files to the screens. The notebooks read the database to prove each claim; the build scripts are what write it.">
      <Card title="Pipeline">
        <div className="sys-flow">
          <FlowRow label="1. Raw data" nodes={[["MIMIC-IV demo (FHIR)", "Stays, labs and vitals with two real timestamps"], ["eICU demo", "ICU patients from many hospitals"], ["MTSamples · Counsel Chat · NHANES", "Real note text, patient questions, PHQ-9 answers"]]} />
          <Arrow />
          <FlowRow label="2. Build" nodes={[["etl/download.py", "Fetches files, records SHA-256"], ["etl/stage.py", "Raw files → staging"], ["etl/build.py", "staging → loom, ygg, svault; checkpoints"], ["etl/evaluate.py", "Leakage experiment → rpt.model_*"]]} />
          <Arrow />
          <FlowRow label="3. Schemas" nodes={[["staging · meta", "Raw landing, provenance"], ["loom", "Temporal Loom: every fact has two times"], ["ygg", "Yggdrasil links"], ["svault", "Hash-chained audit, checkpoints"], ["rpt · app", "Reporting, web app tables"]]} />
          <Arrow />
          <FlowRow label="4. Notebooks" nodes={[["01 data sources", "Provenance, identity proofs"], ["02 temporal loom", "Recording lag, as-of vs shortcut"], ["03 yggdrasil", "Attribution, links, corrections"], ["04 vault", "Tamper tests"], ["05 leakage", "Design, results, calibration"]]} />
          <Arrow />
          <FlowRow label="5. Read functions" nodes={[["raha_overview · raha_stays · raha_stay", "Counts, ward list, one record"], ["raha_handovers · raha_audit_tail · raha_verify_chain", "Handovers and audit"]]} />
          <Arrow />
          <FlowRow label="6. Screens" nodes={[["Patient and doctor screens", "Check-ins, records, handovers (also write)"], ["Results · Integrity", "Experiment and audit"], ["Calculations · System", "These admin pages"]]} />
        </div>
      </Card>
      <div className="btn-row">
        <a className="btn" href="#/flow"><ExternalLink size={16} aria-hidden="true" />UML, DFD and ER diagrams</a>
        <a className="btn" href="#/panel/calc"><ExternalLink size={16} aria-hidden="true" />How every number is calculated</a>
      </div>
      <Source>Pipeline: database/README.md and database/etl/run_all.py; notebooks: notebooks/make_notebooks.py.</Source>
    </AdminSection>
  </div>;
}

function FlowRow({ label, nodes }: { label: string; nodes: [string, string][] }) {
  return <div className="sys-flow-row">
    <b>{label}</b>
    <ul className="sys-nodes">{nodes.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ul>
  </div>;
}

function Arrow() {
  return <div className="sys-arrow" aria-hidden="true"><ArrowDown size={16} /></div>;
}
