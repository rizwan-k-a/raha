import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, Info } from "lucide-react";

// ---------------------------------------------------------------- formatting
const IST = "Asia/Kolkata";
export const fmt = (ms: number, tz?: string) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz ?? "UTC" });
export const fmtDate = (ms: number, tz?: string) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: tz ?? "UTC" });
export const tzFor = (authored: boolean) => (authored ? IST : "UTC");
export const tzLabel = (authored: boolean) => (authored ? "IST" : "UTC");
export const hrs = (ms: number) => {
  const h = ms / 3.6e6;
  return Math.abs(h) >= 48 ? `${h >= 0 ? "+" : "−"}${Math.abs(h / 24).toFixed(1)} d` : `${h >= 0 ? "+" : "−"}${Math.abs(h).toFixed(1)} h`;
};
export const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
export const human = (code: string) => {
  const s = code.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const short = (hash: string, n = 10) => hash.slice(0, n);

export const WHO: Record<string, { label: string; tone: string }> = {
  clinician_observed: { label: "Clinician", tone: "green" },
  patient_reported: { label: "Patient", tone: "river" },
  family_reported: { label: "Family", tone: "plum" },
  ai_generated: { label: "AI summary", tone: "stone" },
};
export const ASSERT_TONE: Record<string, string> = { present: "gold", negated: "line", possible: "plum", historical: "stone" };

export const splitLabel = (split: string | null | undefined, cohort: string) =>
  split === "held_out_test" ? (cohort === "eicu" ? "Locked test · unseen hospital" : "Locked test patient")
    : split === "authored_demo" ? "Authored case · not used by any model" : split === "development" ? "Development set" : "Not in a split";
export const cohortLabel = (cohort: string, hospital: string | null) =>
  cohort === "eicu" ? `eICU · ${String(hospital ?? "").replace("eicu_", "hospital ")}` : cohort === "mimic" ? "MIMIC-IV · BIDMC, Boston" : "RAHA authored case";

// ---------------------------------------------------------------- async data
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    set((s) => ({ ...s, loading: true, error: undefined }));
    fn().then((data) => live && set({ data, loading: false })).catch((e) => live && set({ error: String(e.message ?? e), loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

// ---------------------------------------------------------------- toast
type Toast = { id: number; text: string; tone: "ok" | "warn" | "info" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const notify = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    window.clearTimeout(timer.current);
    setToast({ id: Date.now(), text, tone });
    timer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);
  return <ToastCtx.Provider value={notify}>{children}
    {toast && <div className="toast" role="status" key={toast.id}>
      {toast.tone === "ok" ? <CheckCircle2 size={16} /> : toast.tone === "warn" ? <CircleAlert size={16} /> : <Info size={16} />}{toast.text}
    </div>}
  </ToastCtx.Provider>;
}
export const useToast = () => useContext(ToastCtx);

// ---------------------------------------------------------------- small pieces
// `eyebrow` is kept for callers but rendered as a context line under the title, not as a kicker above it.
export function PageHead({ eyebrow, title, lede, children }: { eyebrow?: ReactNode; title: string; lede?: ReactNode; children?: ReactNode }) {
  return <header className="page-head">
    <div><h1>{title}</h1>{eyebrow && <div className="page-context">{eyebrow}</div>}{lede && <p>{lede}</p>}</div>
    {children && <div className="btn-row">{children}</div>}
  </header>;
}

/** Card titles are h2 on a page whose next level is the card, and h3 inside a titled section, so heading levels never skip. */
export const HeadingLevel = createContext<2 | 3>(2);

export function Card({ title, sub, actions, children, className }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  const H = useContext(HeadingLevel) === 3 ? "h3" : "h2";
  return <section className={`card ${className ?? ""}`}>
    {(title || actions) && <div className="card-head"><div>{title && <H className="card-title">{title}</H>}{sub && <p>{sub}</p>}</div>{actions && <div className="btn-row">{actions}</div>}</div>}
    {children}
  </section>;
}

export function WhoTag({ who }: { who: string }) {
  const w = WHO[who] ?? { label: who, tone: "line" };
  return <span className={`tag ${w.tone}`}>{w.label}</span>;
}

export function LoadState({ error, loading, what, retry }: { error?: string; loading: boolean; what: string; retry?: () => void }) {
  if (error) return <div className="notice red"><CircleAlert size={16} /><div><b>Could not load {what} from the database.</b> {error}{retry && <> <button className="btn" style={{ marginLeft: "var(--s1)", minHeight: 30 }} onClick={retry}>Try again</button></>}</div></div>;
  if (loading) return <div className="stack"><div className="skeleton" style={{ height: 89 }} /><div className="skeleton" style={{ height: 233 }} /></div>;
  return null;
}
