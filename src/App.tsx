import { useEffect, useState, type ComponentType } from "react";
import {
  Activity, ArrowLeftRight, Workflow, Award, BookOpenText, ClipboardPen, Inbox, LayoutList, Network, ShieldCheck, Stethoscope, UserRound, UsersRound,
} from "lucide-react";
import { api, DB_LABEL } from "./data/api";
import { ToastProvider, useAsync } from "./ui/kit";
import { Landing } from "./pages/Landing";
import { PatientPage } from "./pages/Patient";
import { Ward } from "./pages/Ward";
import { RecordPage } from "./pages/Record";
import { Results } from "./pages/Results";
import { Integrity } from "./pages/Integrity";
import { HowItWorks } from "./pages/HowItWorks";
import { Flow } from "./pages/Flow";
import { Tour } from "./pages/Tour";
import { Mark } from "./pages/Art";

export type Role = "patient" | "doctor" | "incoming" | "panel";
export const ROLES: { id: Role; label: string; icon: ComponentType<{ size?: number }>; home: string }[] = [
  { id: "patient", label: "Patient", icon: UserRound, home: "#/patient" },
  { id: "doctor", label: "Psychiatrist on shift", icon: Stethoscope, home: "#/doctor" },
  { id: "incoming", label: "Incoming psychiatrist", icon: ArrowLeftRight, home: "#/incoming" },
  { id: "panel", label: "Review panel", icon: UsersRound, home: "#/panel" },
];

type NavItem = { href: string; label: string; icon: ComponentType<{ size?: number }> };
const NAV: Record<Role, NavItem[]> = {
  patient: [
    { href: "#/patient", label: "Check in", icon: ClipboardPen },
    { href: "#/patient/record", label: "What I have shared", icon: BookOpenText },
  ],
  doctor: [
    { href: "#/doctor", label: "Caseload", icon: LayoutList },
    { href: "#/doctor/tour", label: "First shift tour", icon: Award },
  ],
  incoming: [{ href: "#/incoming", label: "Handovers waiting", icon: Inbox }],
  panel: [
    { href: "#/panel", label: "Results", icon: Activity },
    { href: "#/panel/integrity", label: "Integrity", icon: ShieldCheck },
    { href: "#/panel/how", label: "How it works", icon: Network },
  ],
};

// Names the demo uses for the two doctors; editable in the side rail and kept in this browser only.
export function useDoctorNames() {
  const read = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const [onShift, setOnShift] = useState(() => read("raha.onShift", "Dr Kavya Rao"));
  const [incoming, setIncoming] = useState(() => read("raha.incoming", "Dr Samuel Fernandes"));
  useEffect(() => { try { localStorage.setItem("raha.onShift", onShift); localStorage.setItem("raha.incoming", incoming); } catch { /* private mode */ } }, [onShift, incoming]);
  return { onShift, setOnShift, incoming, setIncoming };
}

function useHash() {
  const [hash, setHash] = useState(() => window.location.hash || "#/");
  useEffect(() => {
    const on = () => { setHash(window.location.hash || "#/"); window.scrollTo({ top: 0 }); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function roleOf(hash: string): Role | null {
  const head = hash.replace(/^#\//, "").split("/")[0];
  return (["patient", "doctor", "incoming", "panel"] as Role[]).includes(head as Role) ? (head as Role) : null;
}

function Status() {
  const { data, error, loading } = useAsync(() => api.overview(), []);
  if (error) return <span className="status"><i className="dot err" />Database unreachable</span>;
  if (loading || !data) return <span className="status"><i className="dot off" />Connecting to {DB_LABEL}</span>;
  return <span className="status" title={`Audit chain head ${data.head?.hash ?? ""}`}><i className="dot" /><span>Live<span className="more"> · {DB_LABEL}</span> · {data.counts.real_patients.toLocaleString()} real patients</span></span>;
}

export default function App() {
  const hash = useHash();
  const role = roleOf(hash);
  const names = useDoctorNames();
  const parts = hash.replace(/^#\//, "").split("/");

  let page;
  if (parts[0] === "flow") page = <Flow />;
  else if (!role) page = <Landing />;
  else if (role === "patient") page = <PatientPage view={parts[1] === "record" ? "record" : "checkin"} />;
  else if (role === "doctor" && parts[1] === "tour") page = <Tour />;
  else if (role === "doctor" || role === "incoming") page = parts[1] === "stay" && parts[2]
    ? <RecordPage encounter={decodeURIComponent(parts[2])} role={role} names={names} />
    : <Ward role={role} />;
  else page = parts[1] === "integrity" ? <Integrity /> : parts[1] === "how" ? <HowItWorks /> : <Results />;

  return <ToastProvider>
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#/" aria-label="RAHA home"><Mark size={30} /><b>RAHA</b></a>
        <nav className="roles" aria-label="Switch user or open Flow">
          {ROLES.map((r) => <button key={r.id} aria-pressed={role === r.id} onClick={() => { window.location.hash = r.home; }}>
            <r.icon size={15} />{r.label}</button>)}
          <i className="sep" aria-hidden="true" />
          <button aria-pressed={parts[0] === "flow"} onClick={() => { window.location.hash = "#/flow"; }}><Workflow size={15} />Flow</button>
        </nav>
        <Status />
      </header>
      {role ? <div className="body">
        <aside className="rail">
          <div><h4>{ROLES.find((r) => r.id === role)?.label}</h4>
            <nav>{NAV[role].map((n) => {
              const current = hash === n.href || (n.href !== `#/${role}` && hash.startsWith(n.href)) || (n.href === `#/${role}` && hash.startsWith(`#/${role}/stay`));
              return <a key={n.href} href={n.href} aria-current={current ? "page" : undefined}><n.icon size={16} />{n.label}</a>;
            })}</nav>
          </div>
          {(role === "doctor" || role === "incoming") && <div className="who">
            <div className="field"><label htmlFor="n1">Psychiatrist on shift</label><input id="n1" type="text" value={names.onShift} onChange={(e) => names.setOnShift(e.target.value)} /></div>
            <div className="field" style={{ marginTop: "var(--s1)" }}><label htmlFor="n2">Incoming psychiatrist</label><input id="n2" type="text" value={names.incoming} onChange={(e) => names.setIncoming(e.target.value)} /></div>
            <p className="small muted" style={{ marginTop: "var(--s1)" }}>Names go into the sealed handover. Demo sign-in only.</p>
          </div>}
          {role === "patient" && <div className="who">Patients see only their own record. This demo lets you pick one of the five authored patients.</div>}
          {role === "panel" && <div className="who">Everything on these pages is read live from the database.</div>}
        </aside>
        <main id="main">{page}</main>
      </div> : <main id="main" style={{ margin: "0 auto" }}>{page}</main>}
    </div>
  </ToastProvider>;
}
