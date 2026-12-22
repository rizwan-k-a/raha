import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, LifeBuoy, LockKeyhole, Send, ShieldAlert } from "lucide-react";
import { LineChart, Line } from "@/components/charts/line-chart";
import { Grid } from "@/components/charts/grid";
import { XAxis } from "@/components/charts/x-axis";
import { ChartTooltip } from "@/components/charts/tooltip";
import { api } from "../data/api";
import type { StaySummary } from "../data/types";
import { extract } from "../lib/nlp";
import { patientSharedDoc } from "../lib/docs";
import { ExportMenu } from "../ui/ExportMenu";
import { ASSERT_TONE, Card, fmt, human, LoadState, PageHead, useAsync, useToast } from "../ui/kit";
import { HEADS } from "./heads";

// PHQ-9 (Kroenke, Spitzer and Williams, 2001). Free to reproduce; no permission needed.
const ITEMS = [
  "Little interest or pleasure in doing things",
  "Feeling down, depressed, or hopeless",
  "Trouble falling or staying asleep, or sleeping too much",
  "Feeling tired or having little energy",
  "Poor appetite or overeating",
  "Feeling bad about yourself, or that you are a failure or have let yourself or your family down",
  "Trouble concentrating on things, such as reading the newspaper or watching television",
  "Moving or speaking so slowly that other people could have noticed, or the opposite: being so fidgety or restless that you have been moving around a lot more than usual",
  "Thoughts that you would be better off dead, or of hurting yourself in some way",
];
const OPTS = ["Not at all", "Several days", "More than half the days", "Nearly every day"];
const band = (t: number) => (t < 5 ? "minimal" : t < 10 ? "mild" : t < 15 ? "moderate" : t < 20 ? "moderately severe" : "severe");

function useMe(fixed?: string) {
  const { data, error, loading, reload } = useAsync(() => api.stays(), []);
  const all = useMemo(() => (data ?? []).filter((s) => s.authored), [data]);
  const mine = useMemo(() => (fixed ? all.filter((s) => s.encounter_id === fixed) : all), [all, fixed]);
  const [enc, setEnc] = useState<string>(() => { if (fixed) return fixed; try { return localStorage.getItem("raha.patient") ?? ""; } catch { return ""; } });
  useEffect(() => { if (mine.length && !mine.some((s) => s.encounter_id === enc)) setEnc(mine[0].encounter_id); }, [mine, enc]);
  useEffect(() => { try { if (enc && !fixed) localStorage.setItem("raha.patient", enc); } catch { /* private mode */ } }, [enc, fixed]);
  return { mine, enc, setEnc, error, loading, reload, me: mine.find((s) => s.encounter_id === enc) };
}

function Picker({ mine, enc, setEnc }: { mine: StaySummary[]; enc: string; setEnc: (e: string) => void }) {
  return <div className="pick" role="group" aria-label="Choose a demo patient">
    {mine.map((s) => <button key={s.encounter_id} aria-pressed={s.encounter_id === enc} onClick={() => setEnc(s.encounter_id)}>
      <b>{s.name}</b><span>{s.age} · {s.city}</span>
    </button>)}
  </div>;
}

/** `fixed` binds the page to one stay (the PATIENT ZERO account); without it, the admin can pick a demo patient. */
export function PatientPage({ view, fixed }: { view: "checkin" | "record"; fixed?: string }) {
  const u = useMe(fixed);
  return <>
    <PageHead title={view === "checkin" ? HEADS.checkin.title : HEADS.shared.title}
      eyebrow={fixed ? (u.me ? `Signed in as ${u.me.name}` : "\u00a0") : undefined}
      lede={view === "checkin" ? HEADS.checkin.lede : HEADS.shared.lede} />
    <LoadState error={u.error} loading={u.loading} what="your record" retry={u.reload} />
    {u.mine.length > 0 && <div className="stack">
      {!fixed && <Picker mine={u.mine} enc={u.enc} setEnc={u.setEnc} />}
      {u.me && (view === "checkin" ? <CheckIn key={u.enc} me={u.me} /> : <Shared key={u.enc} me={u.me} />)}
    </div>}
    {!u.loading && !u.error && !u.mine.length && <div className="notice plain">The demo patients have not been loaded into the database yet.</div>}
  </>;
}

function CheckIn({ me }: { me: StaySummary }) {
  const notify = useToast();
  const [ans, setAns] = useState<(number | null)[]>(Array(9).fill(null));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ total: number; band: string; at: number; statements: number; item9: boolean } | null>(null);
  const statements = useMemo(() => (text.trim() ? extract(text, "patient_statement") : []), [text]);
  const done = ans.every((a) => a !== null);
  const total = ans.reduce<number>((a, b) => a + (b ?? 0), 0);
  const item9 = (ans[8] ?? 0) > 0;

  async function submit() {
    if (!done) return;
    setBusy(true);
    try {
      const r = await api.submitCheckin(me.encounter_id, ans as number[], text.trim(), statements.slice(0, 40));
      setSent({ total: r.total, band: r.band, at: r.recorded_at, statements: r.statements, item9: r.item9_positive });
      notify("Sent. Your care team can see it now.");
    } catch (e) {
      notify(`Not sent: ${(e as Error).message}`, "warn");
    } finally { setBusy(false); }
  }

  if (sent) return <Card>
    <div className="notice green"><CheckCircle2 size={16} /><div><b>Recorded at {fmt(sent.at, "Asia/Kolkata")} IST.</b> PHQ-9 total {sent.total} ({sent.band}){sent.statements ? `, and ${sent.statements} statement${sent.statements === 1 ? "" : "s"} in your words` : ""}. It is now part of the record and cannot be changed, only added to.</div></div>
    {sent.item9 && <Crisis />}
    <div className="btn-row" style={{ marginTop: "var(--s2)" }}>
      <a className="btn primary" href="#/patient/record">See what I have shared</a>
      <button className="btn" onClick={() => { setSent(null); setAns(Array(9).fill(null)); setText(""); }}>Start another check-in</button>
    </div>
  </Card>;

  return <div className="split">
    <Card title="PHQ-9" sub="Over the last 2 weeks, how often have you been bothered by any of the following problems?">
      <form className="phq" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {ITEMS.map((q, i) => <fieldset key={i} className={i === 8 ? "item9" : undefined}>
          <legend>{i + 1}. {q}</legend>
          <div className="opts">
            {OPTS.map((o, v) => <label key={v} className={ans[i] === v ? "on" : undefined}>
              <input type="radio" name={`q${i}`} value={v} checked={ans[i] === v} onChange={() => setAns((a) => a.map((x, j) => (j === i ? v : x)))} />{o}
            </label>)}
          </div>
        </fieldset>)}
        {item9 && <Crisis />}
        <div className="field">
          <label htmlFor="words">In your own words (optional)</label>
          <textarea id="words" maxLength={1500} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="How have the last few days been? Sleep, mood, anything you are worried about." />
          <span className="small muted">{text.length} of 1,500 characters</span>
        </div>
        <div id="demo-submit-notice" className="notice plain" role="note"><LockKeyhole size={16} /><div><b>Demo only—not private clinical care.</b> This check-in is saved to the live RAHA database as {me.name}, a fictional patient, and may be read by the demo care team. Do not enter real personal or health details.</div></div>
        <div className="btn-row">
          <button className="btn primary" type="submit" disabled={!done || busy} aria-describedby="demo-submit-notice"><Send size={16} />{busy ? "Sending…" : "Send to my care team"}</button>
          {!done && <span className="small muted" style={{ alignSelf: "center" }}>{ans.filter((a) => a === null).length} question{ans.filter((a) => a === null).length === 1 ? "" : "s"} left</span>}
        </div>
      </form>
    </Card>
    <div className="stack">
      <Card title="Your score so far">
        <div className="stat"><b className="num">{total}</b><span>{done ? `out of 27 · ${band(total)}` : "Answer all nine to see the band"}</span></div>
      </Card>
      <Card title="What RAHA understood" sub="Read in your browser before anything is sent. Each line is saved as something you said, never as a doctor's finding.">
        {statements.length ? <div className="rows">{statements.map((s, i) => <div key={i} className="stmt live" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
          <div><span className="concept">{human(s.concept)}</span><p>“{s.text}”</p></div>
          <span className={`tag ${ASSERT_TONE[s.assertion]}`}>{s.assertion === "negated" ? "you said no" : s.assertion}</span>
        </div>)}</div> : <p className="small muted">Nothing yet. Words like sleep, worry, drinking or voices are picked up as you type, including when you say you do not have them.</p>}
      </Card>
    </div>
  </div>;
}

function Crisis() {
  return <div className="notice red" role="alert"><LifeBuoy size={16} /><div>
    <b>Thank you for telling us. You do not have to wait for your next appointment.</b> If you feel you might act on these thoughts, call Tele-MANAS on <a href="tel:14416">14416</a> (free, 24 hours, many Indian languages) or emergency services on <a href="tel:112">112</a>, or go to the nearest emergency department. Your answer is flagged for your care team as soon as you send it.
  </div></div>;
}

function Shared({ me }: { me: StaySummary }) {
  const { data, error, loading, reload } = useAsync(() => api.stay(me.encounter_id), [me.encounter_id]);
  const phq = (data?.assessments ?? []).filter((a) => a.instrument === "PHQ-9").sort((a, b) => a.recorded_at - b.recorded_at);
  const mine = (data?.documents ?? []).filter((d) => d.author_actor_type === "patient").sort((a, b) => b.recorded_at - a.recorded_at);
  return <>
    <LoadState error={error} loading={loading} what="your record" retry={reload} />
    {data && <div className="stack">
      <div className="btn-row" style={{ justifyContent: "flex-end" }}>
        <ExportMenu build={() => patientSharedDoc(data)} fileName="raha-my-shared-record" />
      </div>
      {data.profile && <Card title={data.profile.display_name} sub={`${data.profile.city} · ${data.profile.languages} · ${data.profile.occupation}`}>
        <p className="small">{data.profile.summary}</p>
        <p className="small muted" style={{ marginTop: "var(--s1)" }}>A fictional person written for this demonstration. Not used to train or test any model.</p>
      </Card>}
      <Card title="PHQ-9 over time" sub="0 to 4 minimal, 5 to 9 mild, 10 to 14 moderate, 15 to 19 moderately severe, 20 and above severe. The chart follows recorded time; each score shows both clocks below.">
        {phq.length >= 2 ? <LineChart data={phq.map((a) => ({ date: new Date(a.recorded_at), score: a.total_score }))} aspectRatio="3.618 / 1" margin={{ top: 21, right: 21, bottom: 34, left: 21 }}>
          <Grid horizontal />
          <Line dataKey="score" stroke="var(--river)" strokeWidth={2.5} showMarkers />
          <XAxis />
          <ChartTooltip rows={(pt) => [{ color: "var(--river)", label: "PHQ-9 total", value: Number(pt.score) }]} />
        </LineChart> : <p className="small muted">{phq.length === 1 ? `One score so far: ${phq[0].total_score}. A line appears after your next check-in.` : "No scores yet."}</p>}
        <div className="rows" style={{ marginTop: "var(--s2)" }}>
          {[...phq].reverse().map((a) => <div key={a.assessment_id} className="kv" style={{ borderTop: 0 }}>
            <span>Event time: {fmt(a.administered_at, "Asia/Kolkata")} IST · Recorded time: {fmt(a.recorded_at, "Asia/Kolkata")} IST {a.item9_positive && <span className="tag red"><ShieldAlert size={12} />item 9</span>}</span>
            <b>{a.total_score} · {a.severity_band}</b>
          </div>)}
        </div>
      </Card>
      <Card title="In my own words" sub="Exactly as you wrote them. Nothing here can be edited, by you or anyone else; corrections are added as new entries.">
        {mine.length ? <div className="rows">{mine.map((d) => <div key={d.document_id}>
          <div className="small muted">Event time: {fmt(d.event_time, "Asia/Kolkata")} IST · Recorded time: {fmt(d.recorded_at, "Asia/Kolkata")} IST · {d.title}</div>
          <p style={{ marginTop: "var(--s-1)", whiteSpace: "pre-wrap" }}>{d.text}</p>
        </div>)}</div> : <p className="small muted">Nothing written yet. <a href="#/patient">Check in</a> to add something.</p>}
      </Card>
    </div>}
  </>;
}
