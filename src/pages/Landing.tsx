import { ArrowLeftRight, Stethoscope, UserRound, UsersRound } from "lucide-react";
import { api } from "../data/api";
import { useAsync } from "../ui/kit";
import { LoomTree } from "./Art";

const CARDS = [
  { href: "#/patient", icon: UserRound, title: "I am a patient", text: "Answer the PHQ-9 and say how you are in your own words. Your care team sees it, stamped with the time you sent it." },
  { href: "#/doctor", icon: Stethoscope, title: "I am the doctor on shift", text: "Read a stay as it stood at any moment, see who said what, and hand over with a sealed note." },
  { href: "#/incoming", icon: ArrowLeftRight, title: "I am taking over", text: "Open the handovers waiting for you, read what you were told, and accept them on the record." },
  { href: "#/panel", icon: UsersRound, title: "I am reviewing the project", text: "Results with confidence intervals, the live audit chain, and how the system is built." },
];

export function Landing() {
  const { data } = useAsync(() => api.overview(), []);
  const c = data?.counts;
  return <div className="landing">
    <div>
      <div className="eyebrow">Psychiatric records that remember who said what, and when</div>
      <h1>Who are you today?</h1>
      <p className="lede">RAHA keeps two times for every fact: when it happened and when it was written down. Pick a role to begin. You can switch at any time from the bar above.</p>
      <div className="role-cards">
        {CARDS.map((c) => <a key={c.href} className="role-card" href={c.href}>
          <span className="ic"><c.icon size={18} /></span><h3>{c.title}</h3><p>{c.text}</p>
        </a>)}
      </div>
      <p className="small muted" style={{ marginTop: 21 }}>
        {c ? <>Live from the database: {c.real_patients.toLocaleString()} real de-identified patients from {c.hospitals} hospitals (MIMIC-IV and eICU open demos), {c.statements.toLocaleString()} attributed statements, and {c.audit_events.toLocaleString()} sealed audit entries. Plus {c.authored_patients} authored Indian cases for the walk-through, never used by any model.</> : "Connecting to the live database…"}
      </p>
    </div>
    <div className="art"><LoomTree /></div>
  </div>;
}
