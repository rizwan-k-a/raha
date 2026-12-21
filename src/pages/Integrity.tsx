import { useEffect, useState } from "react";
import { FlaskConical, Link2, RotateCcw, ShieldCheck, ShieldX } from "lucide-react";
import { api, verifyEntries } from "../data/api";
import type { AuditRow } from "../data/types";
import { Card, fmt, LoadState, PageHead, short, useAsync, useToast } from "../ui/kit";
import { HEADS } from "./heads";
import { integrityDoc } from "../lib/docs";
import { ExportMenu } from "../ui/ExportMenu";

export function Integrity() {
  const notify = useToast();
  const ov = useAsync(() => api.overview(), []);
  const tail = useAsync(() => api.auditTail(13), []);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [bad, setBad] = useState<number[] | null>(null);
  const [tampered, setTampered] = useState<number | null>(null);
  const [full, setFull] = useState<Awaited<ReturnType<typeof api.verifyChain>> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (tail.data) { setRows(tail.data); setBad(null); setTampered(null); } }, [tail.data]);

  async function checkHere(list = rows) { const b = await verifyEntries(list); setBad(b); return b; }
  async function checkAll() {
    setBusy(true);
    try { const r = await api.verifyChain(); setFull(r); notify(r.chain_valid ? `All ${r.events.toLocaleString()} entries check out.` : `${r.broken_entries} entries do not match.`, r.chain_valid ? "ok" : "warn"); }
    catch (e) { notify(`Could not run the check: ${(e as Error).message}`, "warn"); }
    finally { setBusy(false); }
  }
  async function tamper() {
    if (!rows.length) return;
    const target = rows[Math.min(3, rows.length - 1)];
    const next = rows.map((r) => r.audit_id === target.audit_id ? { ...r, payload: r.payload.replace(/\|([^|]*)$/, (_m, d) => `|${d} (edited)`) } : r);
    setRows(next); setTampered(target.audit_id);
    const b = await checkHere(next);
    notify(`Entry ${target.audit_id} edited in this browser only. ${b.length ? "The check catches it." : ""}`, "info");
  }

  const c = ov.data?.counts;
  return <>
    <PageHead {...HEADS.integrity}>
      {(ov.data || tail.data) && <ExportMenu fileName="raha-audit-trail"
        build={() => integrityDoc({ counts: ov.data?.counts, head: ov.data?.head, rows: tail.data ?? [], mismatched: bad, tampered, chain: full })} />}
    </PageHead>
    <LoadState error={ov.error} loading={ov.loading} what="the audit counts" retry={ov.reload} />
    {c && <div className="grid-3">
      <div className="card stat"><b className="num">{c.audit_events.toLocaleString()}</b><span>sealed audit entries</span></div>
      <div className="card stat"><b className="num">{c.statements.toLocaleString()}</b><span>attributed statements, each with who said it</span></div>
      <div className="card stat gold"><b className="num">{(c.handovers ?? 0).toLocaleString()}</b><span>handovers sealed from this website</span></div>
    </div>}

    <div className="split" style={{ marginTop: "var(--s3)" }}>
      <Card title="Latest entries" sub="Fetched live, then re-checked here in your browser with the Web Crypto API."
        actions={<>
          <button className="btn" onClick={() => void checkHere()} disabled={!rows.length}><ShieldCheck size={16} />Check in browser</button>
          <button className="btn danger" onClick={() => void tamper()} disabled={!rows.length || tampered !== null}><FlaskConical size={16} />Tamper test</button>
          {tampered !== null && <button className="btn" onClick={() => tail.reload()}><RotateCcw size={16} />Restore</button>}
        </>}>
        <LoadState error={tail.error} loading={tail.loading} what="the audit trail" retry={tail.reload} />
        {bad && <div className={`notice ${bad.length ? "red" : "green"}`} style={{ marginBottom: "var(--s2)" }}>
          {bad.length ? <ShieldX size={16} /> : <ShieldCheck size={16} />}
          <div>{bad.length ? <><b>{bad.length} entr{bad.length === 1 ? "y does" : "ies do"} not match.</b> Entry {bad.join(", ")} no longer hashes to its stored seal. Only this browser's copy was changed; the database refuses edits.</> : <><b>All {rows.length} entries check out.</b> Each hash matches its contents and links to the one before.</>}</div>
        </div>}
        <div className="chain">
          {[...rows].sort((a, b) => b.audit_id - a.audit_id).map((r) => <div key={r.audit_id} className={`seal ${bad?.includes(r.audit_id) ? "bad" : ""}`}>
            <span className="n">{r.audit_id % 1000}</span>
            <div style={{ minWidth: 0 }}>
              <p><b>{r.action}</b> {r.resource_type} {r.resource_id} · {r.actor}</p>
              <code><Link2 size={11} style={{ verticalAlign: -1 }} /> {short(r.previous_hash, 12)} → {short(r.current_hash, 12)}</code>
            </div>
            <span className="small muted num">{fmt(r.at)} UTC</span>
          </div>)}
        </div>
      </Card>
      <div className="stack">
        <Card title="Check the whole chain" sub="Runs svault.chain_status inside the database: every entry, from the first.">
          <button className="btn primary" onClick={() => void checkAll()} disabled={busy}><ShieldCheck size={16} />{busy ? "Checking…" : "Verify every entry"}</button>
          {full && <div className={`notice ${full.chain_valid ? "green" : "red"}`} style={{ marginTop: "var(--s2)" }}>
            {full.chain_valid ? <ShieldCheck size={16} /> : <ShieldX size={16} />}
            <div><b>{full.chain_valid ? "Intact." : "Broken."}</b> {full.events.toLocaleString()} entries, {full.broken_entries} mismatched. Head {short(full.head_hash, 16)}. Checked {fmt(full.checked_at)} UTC.</div>
          </div>}
        </Card>
        <Card title="What the seal proves">
          <div className="rows small">
            <div><b>Nothing was quietly changed.</b> A record, a statement or a handover cannot be edited after the fact without the chain showing it.</div>
            <div><b>Who wrote it.</b> Every entry names its actor: a clinician, the patient, the AI summariser or the loader.</div>
            <div><b>What it does not prove.</b> That a fact is true. A wrong note stays wrong; it is corrected by a new, linked entry, and both remain.</div>
          </div>
        </Card>
      </div>
    </div>
  </>;
}
