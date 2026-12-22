import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import {
  Activity, Award, BookOpenText, Calculator, ChevronDown, ClipboardPen, Compass, Inbox, LayoutList, LogOut, Menu, Moon, Network, PanelLeftClose, PanelLeftOpen, ServerCog, ShieldCheck, Sun, Workflow,
} from "lucide-react";
import { api, DB_LABEL, prefetchStay } from "./data/api";
import { PageHead, ToastProvider, useAsync } from "./ui/kit";
import { HEADS, headFor, type Head } from "./pages/heads";
import { Mark } from "./pages/Art";
import { Login } from "./pages/Login";
import { ACCOUNTS, canOpen, signOut, useSession, type Account, type AccountRole } from "./auth";
import { toggleTheme, useTheme } from "./theme";

const Landing = lazy(() => import("./pages/Landing").then((m) => ({ default: m.Landing })));
const PatientPage = lazy(() => import("./pages/Patient").then((m) => ({ default: m.PatientPage })));
const Ward = lazy(() => import("./pages/Ward").then((m) => ({ default: m.Ward })));
const RecordPage = lazy(() => {
  // A record's own data is the slowest part of opening it, so it starts downloading alongside the page's code.
  const open = window.location.hash.match(/^#\/(?:doctor|incoming)\/stay\/([^/?#]+)/);
  if (open) prefetchStay(decodeURIComponent(open[1]));
  return import("./pages/Record").then((m) => ({ default: m.RecordPage }));
});
const Results = lazy(() => import("./pages/Results").then((m) => ({ default: m.Results })));
const Integrity = lazy(() => import("./pages/Integrity").then((m) => ({ default: m.Integrity })));
const HowItWorks = lazy(() => import("./pages/HowItWorks").then((m) => ({ default: m.HowItWorks })));
const Flow = lazy(() => import("./pages/Flow").then((m) => ({ default: m.Flow })));
const Tour = lazy(() => import("./pages/Tour").then((m) => ({ default: m.Tour })));
const Calculations = lazy(() => import("./pages/Calculations").then((m) => ({ default: m.Calculations })));
const System = lazy(() => import("./pages/System").then((m) => ({ default: m.System })));

export type Role = "patient" | "doctor" | "incoming" | "panel";


type NavItem = { href: string; label: string; icon: ComponentType<{ size?: number }> };
type NavGroup = { title: string; items: NavItem[]; collapsible?: boolean };

const CLINICAL: NavItem[] = [
  { href: "#/doctor", label: "Caseload", icon: LayoutList },
  { href: "#/incoming", label: "Handovers waiting", icon: Inbox },
  { href: "#/doctor/tour", label: "First shift tour", icon: Award },
];
const PATIENT: NavItem[] = [
  { href: "#/patient", label: "Check in", icon: ClipboardPen },
  { href: "#/patient/record", label: "What I have shared", icon: BookOpenText },
];

const NAV: Record<AccountRole, NavGroup[]> = {
  raha: [
    { title: "Overview", collapsible: true, items: [
      { href: "#/overview", label: "Overview", icon: Compass },
    ] },
    { title: "Research & evidence", collapsible: true, items: [
      { href: "#/panel", label: "Results", icon: Activity },
      { href: "#/panel/calc", label: "Calculations", icon: Calculator },
      { href: "#/panel/integrity", label: "Integrity", icon: ShieldCheck },
      { href: "#/panel/how", label: "How it works", icon: Network },
    ] },
    { title: "System & diagrams", collapsible: true, items: [
      { href: "#/panel/system", label: "System", icon: ServerCog },
      { href: "#/flow", label: "Diagrams", icon: Workflow },
    ] },
    { title: "Doctor demo", collapsible: true, items: CLINICAL },
    { title: "Patient demo", collapsible: true, items: PATIENT },
  ],
  doctor: [{ title: "Doctor", items: [...CLINICAL, { href: "#/panel/integrity", label: "Integrity check", icon: ShieldCheck }] }],
  patient: [{ title: "Patient", items: PATIENT }],
};

const TITLES: [RegExp, string][] = [
  [/^#\/panel\/system/, "System"], [/^#\/panel\/calc/, "Calculations"], [/^#\/panel\/integrity/, "Integrity"], [/^#\/panel\/how/, "How it works"],
  [/^#\/panel/, "Results"], [/^#\/flow/, "Diagrams"], [/^#\/overview/, "Overview"], [/^#\/doctor\/tour/, "First shift tour"],
  [/^#\/(doctor|incoming)\/stay\//, "Patient record"], [/^#\/doctor/, "Caseload"], [/^#\/incoming/, "Handovers"],
  [/^#\/patient\/record/, "What I have shared"], [/^#\/patient/, "Check in"],
];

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

function Status() {
  const { data, error, loading } = useAsync(() => api.overview(), []);
  if (error) return <span className="status"><i className="dot err" />Database unreachable</span>;
  if (loading || !data) return <span className="status"><i className="dot off" />Connecting to {DB_LABEL}</span>;
  return <span className="status" title={`Audit chain head ${data.head?.hash ?? ""}`}><i className="dot" /><span>Live<span className="more"> · {DB_LABEL}</span> · {data.counts.real_patients.toLocaleString()} real patients</span></span>;
}

function ThemeButton() {
  const theme = useTheme();
  const label = theme === "dark" ? "Switch to light theme (Asgard)" : "Switch to dark theme (Time Loom)";
  return <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={label} title={label}>
    {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
  </button>;
}

// While a page's code downloads, show its real header (same copy, same place) above a placeholder.
function PageFallback({ hash, account }: { hash: string; account: Account }) {
  const key = headFor(hash);
  const head: Head | null = key ? HEADS[key] : null;
  const patientHead = ACCOUNTS[account].role === "patient" && (key === "checkin" || key === "shared");
  return <div aria-busy="true">
    {head ? <PageHead {...head} eyebrow={patientHead ? "\u00a0" : head.eyebrow} />
      : <div className="skeleton" style={{ height: 56, maxWidth: 480, marginBottom: "var(--s4)" }} />}
    <div className="skeleton" style={{ height: 320 }} />
  </div>;
}

function NoAccess({ home }: { home: string }) {
  return <div className="card no-access">
    <h1>This view belongs to another account</h1>
    <p>You are signed in with an account that cannot open this page. Your own views are one click away.</p>
    <div className="btn-row"><a className="btn primary" href={home}>Go to my home</a><button className="btn" onClick={signOut}>Sign in as someone else</button></div>
  </div>;
}

function route(hash: string, account: Account, names: ReturnType<typeof useDoctorNames>) {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const seg = parts[0];
  if (seg === "patient") return <PatientPage view={parts[1] === "record" ? "record" : "checkin"} fixed={ACCOUNTS[account].role === "patient" ? ACCOUNTS[account].stay : undefined} />;
  if (seg === "doctor" && parts[1] === "tour") return <Tour />;
  if (seg === "doctor" || seg === "incoming") return parts[1] === "stay" && parts[2]
    ? <RecordPage encounter={decodeURIComponent(parts[2])} role={seg} names={names} />
    : <Ward role={seg} />;
  if (seg === "flow") return <Flow />;
  if (seg === "overview") return <Landing />;
  if (seg === "panel") {
    if (parts[1] === "system") return <System />;
    if (parts[1] === "calc") return <Calculations />;
    if (parts[1] === "integrity") return <Integrity />;
    if (parts[1] === "how") return <HowItWorks />;
    return <Results />;
  }
  return null;
}

export default function App() {
  const hash = useHash();
  const session = useSession();
  const names = useDoctorNames();
  const [navOpen, setNavOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const navToggle = useRef<HTMLButtonElement>(null);

  const home = session ? ACCOUNTS[session.account].home : "#/login";
  const atRoot = hash === "#/" || hash === "#" || hash.startsWith("#/login");

  useEffect(() => {
    if (session && atRoot) window.location.replace(home);
  }, [session, atRoot, home]);

  useEffect(() => { setNavOpen(false); }, [hash]);

  useEffect(() => {
    if (!session) return;
    const t = TITLES.find(([re]) => re.test(hash))?.[1];
    document.title = t ? `${t} · RAHA` : "RAHA · Record Attribution and Health Architecture";
  }, [hash, session]);

  if (!session) return <Login next={hash} />;

  const allowed = canOpen(session.account, hash);
  const page = atRoot ? null : allowed ? route(hash, session.account, names) : <NoAccess home={home} />;
  const seg = hash.replace(/^#\/?/, "").split("/")[0];
  const showNames = allowed && (seg === "doctor" || seg === "incoming");
  const role = ACCOUNTS[session.account].role;
  const groups = NAV[role];
  const isCurrent = (href: string) => hash === href
    || (href !== "#/panel" && href !== "#/doctor" && href !== "#/patient" && href !== "#/incoming" && hash.startsWith(href + "/"))
    || (href === "#/doctor" && hash.startsWith("#/doctor/stay"))
    || (href === "#/incoming" && hash.startsWith("#/incoming/stay"));
  const here = groups.flatMap((g) => g.items).find((n) => isCurrent(n.href));

  return <ToastProvider>
    <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
    <div className="shell">
      <header className="topbar">
        <a className="brand" href={home} aria-label="RAHA home"><Mark size={30} /><b>RAHA</b></a>
        <Status />
        <div className="bar-actions">
          <ThemeButton />
          <span className="who-chip">
            <span className="who-name">Signed in as <b>{session.name}</b></span>
            <button type="button" onClick={signOut}><LogOut size={16} /><span>Sign out</span></button>
          </span>
        </div>
      </header>
      <div className={`body${railCollapsed ? " rail-collapsed" : ""}`}>
        <aside className={`rail${navOpen ? " open" : ""}${railCollapsed ? " collapsed" : ""}`} aria-label="Sections"
          onKeyDown={(e) => { if (e.key === "Escape" && navOpen) { setNavOpen(false); navToggle.current?.focus(); } }}>
          <div className="rail-head">
            <span className="rail-title">Sections</span>
            <button type="button" className="rail-collapse" aria-label={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-pressed={railCollapsed} title={railCollapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setRailCollapsed((collapsed) => !collapsed)}>
              {railCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
          </div>
          <button ref={navToggle} type="button" className="rail-toggle" aria-expanded={navOpen} aria-controls="rail-groups" onClick={() => setNavOpen((o) => !o)}>
            <Menu size={18} /><span>{here?.label ?? "Sections"}</span><ChevronDown size={16} className="chev" />
          </button>
          <div id="rail-groups" className="rail-groups">
          {groups.map((g) => {
            const active = g.items.some((n) => isCurrent(n.href));
            const links = <nav aria-label={g.title}>{g.items.map((n) => <a key={n.href} href={n.href} aria-label={n.label} title={railCollapsed ? n.label : undefined} aria-current={isCurrent(n.href) ? "page" : undefined}><n.icon size={16} /><span className="rail-link-label">{n.label}</span></a>)}</nav>;
            return g.collapsible
              ? <details key={`${g.title}-${hash}-${railCollapsed}`} className="rail-group" open={railCollapsed || active}>
                <summary><span>{g.title}</span><ChevronDown size={14} aria-hidden="true" /></summary>
                {links}
              </details>
              : <div key={g.title} className="rail-group"><h4>{g.title}</h4>{links}</div>;
          })}
          {showNames && <div className="who">
            <div className="field"><label htmlFor="n1">Psychiatrist on shift</label><input id="n1" type="text" value={names.onShift} onChange={(e) => names.setOnShift(e.target.value)} /></div>
            <div className="field" style={{ marginTop: "var(--s1)" }}><label htmlFor="n2">Incoming psychiatrist</label><input id="n2" type="text" value={names.incoming} onChange={(e) => names.setIncoming(e.target.value)} /></div>
            <p className="small muted" style={{ marginTop: "var(--s1)" }}>Names go into the sealed handover.</p>
          </div>}
          {role === "patient" && <div className="who">You see only your own record.</div>}
          {role === "raha" && !showNames && <div className="who">Everything here is read live from {DB_LABEL}.</div>}
          </div>
        </aside>
        <main id="main" tabIndex={-1}><Suspense fallback={<PageFallback hash={hash} account={session.account} />}>{page}</Suspense></main>
      </div>
    </div>
  </ToastProvider>;
}
