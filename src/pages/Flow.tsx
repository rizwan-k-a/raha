import { ExternalLink } from "lucide-react";
import { Card, PageHead } from "../ui/kit";

const DIAGRAMS = [
  { id: "dfd0", file: "dfd-level-0.svg", title: "DFD Level 0: context",
    text: "RAHA as one process. Four people use it (patient, psychiatrist on shift, incoming psychiatrist, review panel) and open research data feeds it. Gane-Sarson notation: rounded boxes are processes, shaded squares are external entities." },
  { id: "dfd1", file: "dfd-level-1.svg", title: "DFD Level 1: processes and data stores",
    text: "Eight processes and seven data stores, each store named after its real tables. Every write by a person (check-in, handover, acceptance) also writes an audit entry to D5, the hash-chained vault." },
  { id: "er", file: "er-diagram.svg", title: "ER diagram",
    text: "The live schema on Supabase. loom.patients is the hub; every clinical table keys to it, and most also to the stay in loom.encounters. Crow's foot marks the many side." },
  { id: "seq", file: "handover-sequence.svg", title: "Sequence: psychiatric shift handover",
    text: "The psychiatrist on shift reads the record as it stood at time t, writes an SBAR note and sends it. The database seals it in the audit chain. After the shift change the incoming psychiatrist reads exactly what was handed over and accepts it, which is sealed again." },
  { id: "uc", file: "use-case.svg", title: "Use cases",
    text: "What each of the four roles can do. Writing a handover always includes reading the record as of a time." },
];

export function Flow() {
  return <>
    <PageHead eyebrow="Design" title="Flow"
      lede="How data moves through RAHA, from a patient's check-in to a sealed psychiatric handover. Data stores map to the real tables in the live database." />
    <nav className="flow-index" aria-label="Diagrams">
      {DIAGRAMS.map((d) => <a key={d.id} href={`#/flow/${d.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`flow-${d.id}`)?.scrollIntoView({ behavior: "smooth" }); }}>{d.title.split(":")[0]}</a>)}
    </nav>
    <div className="flow-list">
      {DIAGRAMS.map((d) => <section id={`flow-${d.id}`} key={d.id}>
        <Card title={d.title} actions={<a className="small" href={`/flow/${d.file}`} target="_blank" rel="noreferrer">Open full size <ExternalLink size={13} style={{ verticalAlign: -2 }} /></a>}>
          <p className="small muted">{d.text}</p>
          <div className="flow-figure"><img src={`/flow/${d.file}`} alt={d.title} loading="lazy" /></div>
        </Card>
      </section>)}
    </div>
  </>;
}
