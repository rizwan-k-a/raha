import { useMemo, useState } from "react";
import { BedDouble, FlaskConical, ShieldAlert } from "lucide-react";
import { BarSparkline } from "@/components/charts/sparkline";
import { api } from "../data/api";
import type { StaySummary } from "../data/types";
import { cohortLabel, fmtDate, LoadState, PageHead, splitLabel, tzFor, useAsync } from "../ui/kit";
import { HEADS } from "./heads";
import { wardDoc } from "../lib/docs";
import { ExportMenu } from "../ui/ExportMenu";
import type { Role } from "../App";

const FILTERS = [
  { id: "all", label: "All stays" },
  { id: "authored", label: "Authored Indian cases" },
  { id: "test", label: "Locked test set" },
  { id: "flag", label: "Safety flag" },
  { id: "pending", label: "Handover waiting" },
] as const;

export function Ward({ role }: { role: Role }) {
  const { data, error, loading, reload } = useAsync(() => api.stays(), []);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>(role === "incoming" ? "pending" : "all");
  const rows = useMemo(() => (data ?? []).filter((s) =>
    filter === "all" ? true : filter === "authored" ? s.authored : filter === "test" ? s.split === "held_out_test"
      : filter === "flag" ? s.item9 : s.pending > 0), [data, filter]);
  const incoming = role === "incoming";
  const pendingTotal = (data ?? []).reduce((a, s) => a + s.pending, 0);

  return <>
    <PageHead eyebrow={incoming ? "Incoming psychiatrist" : HEADS.caseload.eyebrow}
      title={incoming ? "Handovers waiting for you" : HEADS.caseload.title}
      lede={incoming
        ? `${pendingTotal} handover${pendingTotal === 1 ? "" : "s"} not yet accepted. Open a stay to read exactly what you were told, then accept it on the record.`
        : HEADS.caseload.lede}>
      <div className="filters" role="group" aria-label="Filter stays">
        {FILTERS.map((f) => <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
      </div>
      {data && <ExportMenu fileName={incoming ? "raha-handovers-waiting" : "raha-caseload"}
        build={() => wardDoc(rows, { title: incoming ? "Handovers waiting" : "Caseload", view: FILTERS.find((f) => f.id === filter)?.label })} />}
    </PageHead>
    <LoadState error={error} loading={loading} what="the caseload" retry={reload} />
    {data && <div className="card scroll-x" role="region" aria-label={incoming ? "Handovers waiting table" : "Caseload table"} tabIndex={0}>
      <p className="scroll-hint small muted">Scroll horizontally to see all caseload details.</p>
      <table className="ward-table">
        <thead><tr><th>Patient</th><th>Stay</th><th>Source and split</th><th style={{ minWidth: 144 }}>Recording across the stay</th><th>Flags</th><th>Handover</th></tr></thead>
        <tbody>
          {rows.map((s) => <Row key={s.encounter_id} s={s} role={role} />)}
          {!rows.length && <tr><td colSpan={6} className="muted" style={{ padding: "var(--s3)" }}>Nothing here right now.{incoming && " When the doctor on shift hands over a stay, it appears in this list."}</td></tr>}
        </tbody>
      </table>
    </div>}
  </>;
}

function Row({ s, role }: { s: StaySummary; role: Role }) {
  const href = `#/${role}/stay/${encodeURIComponent(s.encounter_id)}`;
  const bars = (s.recorded_by_hour ?? []).map((v, i) => ({ i, v }));
  return <tr tabIndex={0} aria-label={`Open ${s.name ?? s.patient_id} record`} aria-keyshortcuts="Enter Space"
    onClick={() => { window.location.hash = href; }}
    onKeyDown={(e) => {
      if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      window.location.hash = href;
    }}>
    <td>
      <a href={href} className="pid" style={{ color: "var(--ink)", textDecoration: "none" }}>{s.name ?? s.patient_id}</a>
      <div className="muted">{s.authored ? `${s.age} · ${s.sex} · ${s.city}` : `${s.patient_id} · ${s.sex}, ${s.age ?? "age unknown"}`}</div>
    </td>
    <td>
      <div style={{ display: "flex", gap: "var(--s-1)", alignItems: "center" }}><BedDouble size={14} />{s.service ? s.service.slice(0, 48) + (s.service.length > 48 ? "…" : "") : "General psychiatry"}</div>
      <div className="muted num">{fmtDate(s.admit, tzFor(s.authored))}{s.open ? " · care ongoing" : ` to ${fmtDate(s.discharge, tzFor(s.authored))}`}</div>
    </td>
    <td>
      <div>{cohortLabel(s.cohort, s.hospital_id)}</div>
      <span className={`tag ${s.authored ? "plum" : s.split === "held_out_test" ? "gold" : "line"}`}>{splitLabel(s.split, s.cohort)}</span>
    </td>
    <td style={{ width: 160 }}>{bars.length > 0 && <BarSparkline data={bars} dataKey="v" height={34} color="var(--green)" barGap={1} barRadius={1} interactive={false} aria-label="Facts written down per twenty-fourth of the stay" />}</td>
    <td>
      {s.item9 && <span className="tag red"><ShieldAlert size={12} />PHQ-9 item 9</span>}
      {!s.item9 && <span className="muted">None</span>}
      <div className="muted small"><FlaskConical size={12} style={{ verticalAlign: -2 }} /> {s.statements} statements</div>
    </td>
    <td>{s.pending > 0 ? <span className="tag gold">{s.pending} waiting</span> : s.handovers > 0 ? <span className="tag green">{s.handovers} accepted</span> : <span className="muted">None yet</span>}</td>
  </tr>;
}
