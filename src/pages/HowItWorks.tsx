import { Clock3, Database, GitBranch, ShieldCheck } from "lucide-react";
import { Card, PageHead } from "../ui/kit";

const COLS = [
  { h: "Sources", boxes: [
    { b: "MIMIC-IV demo (FHIR)", t: "100 de-identified patients from BIDMC, Boston. Open on PhysioNet." },
    { b: "eICU-CRD demo", t: "About 1,800 ICU patients from 186 US hospitals. Open on PhysioNet." },
    { b: "MTSamples, Counsel Chat, NHANES", t: "Notes, patient messages and PHQ-9 answers, linked to stays by a stated rule because the demos hold none." },
    { b: "Five authored Indian cases", t: "Written for the walk-through. No outcome, no split, never seen by a model." },
  ] },
  { h: "Loom: the bitemporal record", db: true, boxes: [
    { b: "Two times on every fact", t: "event_time is when it happened; recorded_at is when it was written down." },
    { b: "Append-only tables", t: "A trigger refuses UPDATE and DELETE on patients, encounters, notes, results, scores and statements." },
    { b: "Attributed statements", t: "Rules read each note and save every finding with who said it: clinician, patient, family or AI summary." },
  ] },
  { h: "Yggdrasil and the vault", db: true, boxes: [
    { b: "Links between statements", t: "corrects, contradicts, supersedes, refers to. The old statement stays; the link explains it." },
    { b: "Hash-chained audit", t: "Every insert writes an entry sealed with SHA-256 over its contents and the previous seal." },
    { b: "Sealed handovers", t: "The SBAR note is hashed and chained when sent, and again when the incoming doctor accepts it." },
  ] },
  { h: "What people see", boxes: [
    { b: "Psychiatrist on shift", t: "Slide through a stay and see only what was written down by that moment." },
    { b: "Incoming psychiatrist", t: "Read exactly what was handed over, then accept it on the record." },
    { b: "Patient", t: "PHQ-9 and own words, saved as patient-reported with the time sent." },
    { b: "Review panel", t: "Model results with intervals, and the live chain check." },
  ] },
];

export function HowItWorks() {
  return <>
    <PageHead eyebrow="Review panel · architecture" title="How RAHA is built"
      lede="A loom of records, a tree of links between them, and a vault that seals every write. The website talks to one live PostgreSQL database on Supabase in Mumbai through nine named functions; it cannot read or change tables directly." />
    <Card title="From source to screen">
      <div className="arch">
        {COLS.map((c) => <div className="col" key={c.h}>
          <h4>{c.h}</h4>
          {c.boxes.map((x) => <div key={x.b} className={`box ${c.db ? "db" : ""}`}><b>{x.b}</b>{x.t}</div>)}
        </div>)}
      </div>
    </Card>
    <div className="grid-2" style={{ marginTop: "var(--s3)" }}>
      <Card title={<><Clock3 size={16} style={{ verticalAlign: -3 }} /> The one rule that matters</>}>
        <p>To know what a doctor or a model could have known at time <i style={{ fontStyle: "normal", fontWeight: 600 }}>t</i>, keep only facts with <code>recorded_at ≤ t</code>.</p>
        <p className="small muted" style={{ marginTop: "var(--s1)" }}>The common shortcut keeps facts with <code>event_time ≤ t</code>. That lets in a lab drawn at 2 a.m. but resulted at 9 a.m., or a diagnosis coded at discharge. The model learns from information nobody had yet, and looks better than it will be in use. The Results page measures that gap.</p>
      </Card>
      <Card title={<><GitBranch size={16} style={{ verticalAlign: -3 }} /> Who said it</>}>
        <p>A patient's denial, a relative's worry and an AI summary are not the same evidence as a clinician's observation. RAHA stores the speaker with every statement and shows it in colour wherever the statement appears.</p>
        <p className="small muted" style={{ marginTop: "var(--s1)" }}>When a statement is wrong, it is not edited. A new statement corrects it, and a link records why. Both stay visible.</p>
      </Card>
      <Card title={<><Database size={16} style={{ verticalAlign: -3 }} /> Stack</>}>
        <div className="rows small">
          <div>PostgreSQL on Supabase (ap-south-1, Mumbai). Schemas loom, ygg, svault, rpt and app.</div>
          <div>Python ETL and scikit-learn notebooks build the database and the results; tests check counts, append-only rules and the chain.</div>
          <div>React and TypeScript with Vite. Charts from Bklit UI. Icons from Lucide. Two typefaces: Cinzel for titles, Atkinson Hyperlegible Next for reading.</div>
        </div>
      </Card>
      <Card title={<><ShieldCheck size={16} style={{ verticalAlign: -3 }} /> Safety and privacy</>}>
        <div className="rows small">
          <div>The browser holds only a publishable key. Row-level security is on and no table is exposed; nine SECURITY DEFINER functions are the whole interface, each with input checks and rate limits.</div>
          <div>All real data is de-identified open research data. Authored patients are fictional and clearly marked.</div>
          <div>A positive PHQ-9 item 9 shows crisis lines straight away (Tele-MANAS 14416, emergency 112) and flags the stay for the care team.</div>
        </div>
      </Card>
    </div>
  </>;
}
