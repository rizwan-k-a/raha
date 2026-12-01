import { useEffect, useMemo, useState, type ComponentType } from "react";
import {
  ArrowRight, Award, Bell, CheckCircle2, Circle, Gauge, Inbox, MessageSquareQuote, RotateCcw, ShieldAlert, ShieldCheck, Signature, UsersRound, History,
} from "lucide-react";
import { api } from "../data/api";
import type { StaySummary } from "../data/types";
import { LoadState, PageHead, useAsync } from "../ui/kit";

// A guided first shift for a new doctor. The alerts are built from the live caseload; the steps open
// real pages. Progress is kept in this browser only.

type Step = {
  id: string; title: string; points: number; icon: ComponentType<{ size?: number }>;
  why: string; check: string[]; how: string[]; href: (s: StaySummary[]) => string; go: string;
};

const DEMO = "AE0005";
const firstFlag = (s: StaySummary[]) => s.find((x) => x.item9)?.encounter_id ?? "AE0002";
const firstReal = (s: StaySummary[]) => s.find((x) => !x.authored && x.split === "held_out_test")?.encounter_id ?? s.find((x) => !x.authored)?.encounter_id ?? DEMO;
const stay = (id: string) => `#/doctor/stay/${encodeURIComponent(id)}`;

const STEPS: Step[] = [
  {
    id: "alerts", title: "Triage your alerts", points: 10, icon: Bell, go: "Open the caseload",
    why: "Alerts arrive in three kinds. Safety first, then handovers, then new words from patients.",
    check: ["Red: a PHQ-9 item 9 answered above zero", "Gold: a handover waiting for someone to accept it", "Blue: new statements from a patient, family or summary"],
    how: ["Read the live alerts on this page, top to bottom", "On the caseload, the “Safety flag” and “Handover waiting” filters show the same stays"],
    href: () => "#/doctor",
  },
  {
    id: "item9", title: "Answer an item 9 alert", points: 25, icon: ShieldAlert, go: "Open the flagged stay",
    why: "Item 9 is a screen, not a risk assessment. A positive answer means the patient is seen and asked directly, the same day.",
    check: ["The item 9 answer and the time the patient sent it", "The PHQ-9 total and how it has moved across check-ins", "What the patient wrote in their own words, next to it"],
    how: ["Open the stay and read “Rating scales”, then “Who said what”", "Assess in person and record a safety plan under your local protocol", "Share Tele-MANAS 14416 and 112 with the patient"],
    href: (s) => stay(firstFlag(s)),
  },
  {
    id: "who", title: "Find who said what", points: 15, icon: UsersRound, go: "Open Tenzin's stay",
    why: "A denial, a roommate's report and a urine screen are different kinds of evidence. Every statement keeps its speaker.",
    check: ["The colour tag on each statement: clinician, patient, family or AI summary", "Gold links that say one statement contradicts or supersedes another", "Whether a finding is present, denied or only possible"],
    how: ["In “Who said what”, read the cannabis statements in order", "Follow the link from the positive screen back to the denial"],
    href: () => stay(DEMO),
  },
  {
    id: "rewind", title: "Rewind the stay", points: 15, icon: History, go: "Open the as-of view",
    why: "To judge a decision fairly, read the record as it stood when the decision was made.",
    check: ["What was written down in the first 24 hours", "Which facts appear only later, even though they happened earlier", "Flags that were open at that moment"],
    how: ["Press “First 24 h”, then drag the thread forward", "Press “Play the stay” to watch facts arrive in the order they were recorded"],
    href: () => stay(DEMO),
  },
  {
    id: "score", title: "Read the model score honestly", points: 10, icon: Gauge, go: "Open a real ICU stay",
    why: "The score uses only facts written down by the prediction time. It is a research result, not a clinical decision.",
    check: ["The score and the moment it was made", "Which recorded facts it could see", "That the stay sits in the locked test set, so the model never trained on it"],
    how: ["Open a real stay and read “Model score at the prediction time”", "Compare it with what you see when you rewind to 24 hours"],
    href: (s) => stay(firstReal(s)),
  },
  {
    id: "handover", title: "Hand over with a sealed note", points: 20, icon: Signature, go: "Hand over a stay",
    why: "The incoming doctor should read exactly what you knew when you left, not what was added afterwards.",
    check: ["Situation, background, assessment and your recommendation", "The moment you are handing over, shown on the thread", "That the note is sealed and waits for acceptance"],
    how: ["Move the thread to now and add a recommendation", "Press “Hand over at this moment”; the incoming doctor accepts it from their list"],
    href: () => stay(DEMO),
  },
  {
    id: "chain", title: "Check nothing was changed", points: 10, icon: ShieldCheck, go: "Open the integrity check",
    why: "Records here are never edited. Corrections are new entries, and every write is sealed in a hash chain.",
    check: ["The chain reports “Intact”", "Your handover appears as a sealed entry with your name"],
    how: ["Press “Verify every entry”", "Try the tamper test: it edits only your browser's copy, and the check catches it"],
    href: () => "#/panel/integrity",
  },
];
const TOTAL = STEPS.reduce((a, s) => a + s.points, 0);
const RANKS = [
  { at: 0, name: "First day" },
  { at: 30, name: "On call" },
  { at: 70, name: "Steady hands" },
  { at: TOTAL, name: "Ready for clinic" },
];

type Alert = { id: string; tone: "red" | "gold" | "river" | "green"; icon: ComponentType<{ size?: number }>; title: string; who: string; href: string };
function alertsFrom(stays: StaySummary[]): Alert[] {
  const who = (s: StaySummary) => s.name ?? `${s.patient_id} · ${s.sex}${s.age ? `, ${s.age}` : ""}`;
  const out: Alert[] = [];
  stays.filter((s) => s.item9).forEach((s) => out.push({ id: `9-${s.encounter_id}`, tone: "red", icon: ShieldAlert, title: "PHQ-9 item 9 answered above zero", who: who(s), href: stay(s.encounter_id) }));
  stays.filter((s) => s.pending > 0).forEach((s) => out.push({ id: `h-${s.encounter_id}`, tone: "gold", icon: Inbox, title: `${s.pending} handover${s.pending === 1 ? "" : "s"} waiting to be accepted`, who: who(s), href: `#/incoming/stay/${encodeURIComponent(s.encounter_id)}` }));
  stays.filter((s) => s.authored && !s.item9 && s.statements > 0).forEach((s) => out.push({ id: `w-${s.encounter_id}`, tone: "river", icon: MessageSquareQuote, title: `${s.statements} attributed statements on record`, who: who(s), href: stay(s.encounter_id) }));
  stays.filter((s) => !s.authored && s.split === "held_out_test").slice(0, 2).forEach((s) => out.push({ id: `m-${s.encounter_id}`, tone: "green", icon: Gauge, title: "Model score at 24 hours ready to read", who: who(s), href: stay(s.encounter_id) }));
  return out;
}

function useDone() {
  const [done, setDone] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("raha.tour") ?? "[]"); } catch { return []; } });
  useEffect(() => { try { localStorage.setItem("raha.tour", JSON.stringify(done)); } catch { /* private mode */ } }, [done]);
  return [done, setDone] as const;
}

export function Tour() {
  const { data, error, loading, reload } = useAsync(() => api.stays(), []);
  const stays = data ?? [];
  const alerts = useMemo(() => alertsFrom(stays), [stays]);
  const [done, setDone] = useDone();
  const points = STEPS.filter((s) => done.includes(s.id)).reduce((a, s) => a + s.points, 0);
  const rank = [...RANKS].reverse().find((r) => points >= r.at)!;
  const next = RANKS.find((r) => r.at > points);
  const upNext = STEPS.find((s) => !done.includes(s.id));
  const [open, setOpen] = useState<string | null>(null);
  const shown = open ?? upNext?.id ?? null;
  const toggle = (id: string) => setDone((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  return <>
    <PageHead eyebrow="Psychiatrist on shift · first shift" title="Your first shift, step by step"
      lede="Seven short checks that cover everything RAHA asks of a doctor: what each alert means, what to look at, and where to click. Each step opens the real page; tick it off when you have done it." />

    <div className="tour-score card" aria-live="polite">
      <div className="tour-badge"><Award size={26} /></div>
      <div className="tour-score-main">
        <div className="tour-score-top"><b>{rank.name}</b><span className="num">{points} of {TOTAL} points · {done.length} of {STEPS.length} checks</span></div>
        <div className="tour-bar" role="progressbar" aria-valuemin={0} aria-valuemax={TOTAL} aria-valuenow={points} aria-label="Tour progress"><i style={{ width: `${(points / TOTAL) * 100}%` }} /></div>
        <span className="small muted">{next ? `${next.at - points} points to “${next.name}”.` : "Every check done. You know where everything is."}</span>
      </div>
      {done.length > 0 && <button className="btn" onClick={() => { setDone([]); setOpen(null); }}><RotateCcw size={15} />Start over</button>}
    </div>

    <div className="tour">
      <section className="card tour-inbox" aria-labelledby="inbox-h">
        <div className="card-head"><h3 id="inbox-h"><Bell size={16} style={{ verticalAlign: -3 }} /> Your alerts right now</h3><span className="tag line num">{alerts.length}</span></div>
        <p className="small muted" style={{ marginTop: "calc(-1 * var(--s1))", marginBottom: "var(--s2)" }}>Built from the live caseload, most urgent first</p>
        <LoadState error={error} loading={loading} what="your alerts" retry={reload} />
        <div className="tour-alerts">
          {alerts.map((a, i) => <a key={a.id} href={a.href} className={`tour-alert ${a.tone}`} style={{ animationDelay: `${i * 60}ms` }}>
            <span className="ic"><a.icon size={16} /></span>
            <span><b>{a.title}</b><span className="small">{a.who}</span></span>
            <ArrowRight size={15} />
          </a>)}
          {data && !alerts.length && <p className="small muted">No alerts on the caseload right now.</p>}
        </div>
        <div className="tour-key small">
          <span><i className="sw red" />Safety</span><span><i className="sw gold" />Handover</span><span><i className="sw river" />Patient words</span><span><i className="sw green" />Model</span>
        </div>
      </section>

      <ol className="tour-steps">
        {STEPS.map((s, i) => {
          const isDone = done.includes(s.id);
          const isOpen = shown === s.id;
          return <li key={s.id} className={`tour-step ${isDone ? "done" : ""} ${isOpen ? "open" : ""} ${upNext?.id === s.id ? "next" : ""}`}>
            <button className="tour-step-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : s.id)}>
              <span className="tour-num">{isDone ? <CheckCircle2 size={22} /> : <span>{i + 1}</span>}</span>
              <span className="tour-step-title"><b>{s.title}</b><span className="small muted">{s.why}</span></span>
              <span className="tag gold num">+{s.points}</span>
            </button>
            {isOpen && <div className="tour-step-body">
              <div className="tour-cols">
                <div><h4>What to check</h4><ul>{s.check.map((c) => <li key={c}><Circle size={8} />{c}</li>)}</ul></div>
                <div><h4>How to check it</h4><ol>{s.how.map((c) => <li key={c}>{c}</li>)}</ol></div>
              </div>
              <div className="btn-row">
                <a className="btn primary" href={s.href(stays)}><s.icon size={15} />{s.go}</a>
                <button className="btn" onClick={() => { toggle(s.id); if (!isDone) setOpen(null); }}>{isDone ? "Mark as not done" : <><CheckCircle2 size={15} />I checked it</>}</button>
              </div>
            </div>}
          </li>;
        })}
      </ol>
    </div>
  </>;
}
