import { ExternalLink } from "lucide-react";
import { Card, PageHead } from "../ui/kit";

type D = { id: string; file: string; title: string; text: string };
const GROUPS: { id: string; name: string; lede: string; items: D[] }[] = [
  { id: "uml", name: "UML", lede: "Structure and behaviour of the psychiatric record and the shift handover.", items: [
    { id: "cls", file: "uml-class.svg", title: "Class diagram",
      text: "The main domain classes with attributes, operations and multiplicities. Observation, Medication, Diagnosis, Assessment and SourceDocument are all Facts with two times, which is what makes as-of reads possible." },
    { id: "uc", file: "use-case.svg", title: "Use case diagram",
      text: "What each of the four roles can do. Writing a handover always includes reading the record as of a time." },
    { id: "act", file: "uml-activity.svg", title: "Activity diagram: check-in to accepted handover",
      text: "In swimlanes: a patient's PHQ-9 check-in is saved and sealed, a positive item 9 shows crisis lines and flags the stay, and the psychiatrist on shift hands over to the incoming psychiatrist." },
    { id: "seq", file: "handover-sequence.svg", title: "Sequence diagram: psychiatric shift handover",
      text: "The psychiatrist on shift reads the record as it stood at time t, writes an SBAR note and sends it. The database seals it in the audit chain. After the shift change the incoming psychiatrist reads exactly what was handed over and accepts it, which is sealed again." },
    { id: "st", file: "uml-state.svg", title: "State diagram: record entry and handover note",
      text: "A fact is invisible to as-of reads until it is recorded, can never be updated or deleted, and is corrected only by a new linked statement. A handover note is drafted, sealed on send and sealed again on acceptance." },
  ] },
  { id: "dfd", name: "DFD", lede: "How data moves, in Gane-Sarson notation: rounded boxes are processes, shaded squares are external entities, open boxes are data stores.", items: [
    { id: "dfd0", file: "dfd-level-0.svg", title: "DFD Level 0: context",
      text: "RAHA as one process. Four people use it (patient, psychiatrist on shift, incoming psychiatrist, review panel) and open research data feeds it." },
    { id: "dfd1", file: "dfd-level-1.svg", title: "DFD Level 1: processes and data stores",
      text: "Eight processes and seven data stores, each store named after its real tables. Every write by a person (check-in, handover, acceptance) also writes an audit entry to D5, the hash-chained vault." },
  ] },
  { id: "er", name: "ER", lede: "The live database on Supabase.", items: [
    { id: "erd", file: "er-diagram.svg", title: "ER diagram",
      text: "loom.patients is the hub; every clinical table keys to it, and most also to the stay in loom.encounters. Crow's foot marks the many side." },
  ] },
];

export function Flow() {
  return <>
    <PageHead eyebrow="Design" title="Flow"
      lede="UML, DFD and ER diagrams for RAHA, from a patient's check-in to a sealed psychiatric handover. Data stores and classes map to the real tables in the live database." />
    <nav className="flow-index" aria-label="Diagram groups">
      {GROUPS.map((g) => <a key={g.id} href={`#/flow/${g.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`flow-${g.id}`)?.scrollIntoView({ behavior: "smooth" }); }}>{g.name} · {g.items.length}</a>)}
    </nav>
    {GROUPS.map((g) => <section className="flow-group" id={`flow-${g.id}`} key={g.id}>
      <h2>{g.name}</h2>
      <p className="muted">{g.lede}</p>
      <div className="flow-list">
        {g.items.map((d) => <Card key={d.id} title={d.title} actions={<a className="small" href={`/flow/${d.file}`} target="_blank" rel="noreferrer">Open full size <ExternalLink size={13} style={{ verticalAlign: -2 }} /></a>}>
          <p className="small muted">{d.text}</p>
          <div className="flow-figure"><img src={`/flow/${d.file}`} alt={d.title} loading="lazy" /></div>
        </Card>)}
      </div>
    </section>)}
  </>;
}
