import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowRight, ChevronDown, Eye, EyeOff, LoaderCircle, Moon, ShieldCheck, Stethoscope, Sun, UserRound, type LucideIcon } from "lucide-react";
import { ACCOUNTS, canOpen, signIn, signInAs, type Account, type Session } from "../auth";
import { toggleTheme, useTheme } from "../theme";
import { LoomStream } from "../ui/LoomStream";
import { SUBTITLE } from "../title";
import { Mark } from "./Art";

const GROUPS: { id: string; title: string; icon: LucideIcon; accounts: Account[] }[] = [
  { id: "doctors", title: "Doctors", icon: Stethoscope, accounts: ["doctor1", "doctor2"] },
  { id: "patients", title: "Patients", icon: UserRound, accounts: ["patient0", "patient1", "patient2"] },
  { id: "review", title: "Review", icon: ShieldCheck, accounts: ["raha"] },
];
const USERNAMES = GROUPS.flatMap((g) => g.accounts.map((id) => ACCOUNTS[id].name));

export function Login({ next }: { next: string }) {
  const theme = useTheme();
  const [woven, setWoven] = useState(false);
  const [pending, setPending] = useState<Account | null>(null);
  const [manual, setManual] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pwRef = useRef<HTMLInputElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const errId = useId();
  const hintId = useId();

  useEffect(() => { document.title = "Sign in · RAHA"; }, []);
  useEffect(() => { if (manual) userRef.current?.focus({ preventScroll: true }); }, [manual]);

  function enter(session: Session) {
    const wanted = next && next !== "#/" && !next.startsWith("#/login") ? next : "";
    window.location.hash = wanted && canOpen(session.account, wanted) ? wanted : ACCOUNTS[session.account].home;
  }

  function quick(id: Account) {
    if (pending) return;
    setPending(id);
    enter(signInAs(id));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(!username.trim() ? "Enter your username." : "Enter your password.");
      (!username.trim() ? userRef : pwRef).current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    const session = await signIn(username, password);
    setBusy(false);
    if (!session) {
      setError("That username and password do not match an account. Check both and try again.");
      setPassword("");
      pwRef.current?.focus();
      return;
    }
    enter(session);
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  return <div className="login">
    <section className={`login-art${woven ? " woven" : ""}`} aria-hidden="true">
      <LoomStream className="login-canvas" onWoven={() => setWoven(true)} />
      <div className="login-art-copy">
        <div className="before">
          <p>Medical notes disagree about what happened, and when.</p>
          <span>Many clocks, many versions, no single timeline.</span>
        </div>
        <div className="after">
          <p>One record. One timeline.</p>
          <span>Every fact keeps two times: when it happened, and when it was written down.</span>
        </div>
      </div>
    </section>

    <main className="login-panel">
      <button type="button" className="login-theme btn" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
        {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}<span>{theme === "dark" ? "Light" : "Dark"}</span>
      </button>
      <div className="login-card">
        <header className="login-head">
          <span className="login-mark"><Mark size={40} /></span>
          <h1>RAHA</h1>
          <p className="login-purpose">Psychiatric risk prediction that uses only what was known at the time.</p>
          <p className="login-title">{SUBTITLE}</p>
        </header>

        <section className="login-quick" aria-labelledby="login-quick-h">
          <h2 id="login-quick-h" className="login-label">Sign in with one click</h2>
          {GROUPS.map((g) => <div key={g.id} className="login-group" role="group" aria-labelledby={`login-group-${g.id}`}>
            <h3 id={`login-group-${g.id}`} className="login-group-title"><g.icon size={14} aria-hidden="true" />{g.title}</h3>
            <ul className="login-grid">
              {g.accounts.map((id) => {
                const a = ACCOUNTS[id];
                return <li key={id}>
                  <button type="button" className="login-acct" onClick={() => quick(id)}
                    disabled={pending !== null && pending !== id} aria-busy={pending === id || undefined}>
                    <span className="sr">Sign in as </span><b>{a.person}</b><small>{a.detail}</small>
                    {pending === id && <LoaderCircle size={16} className="spin" aria-hidden="true" />}
                  </button>
                </li>;
              })}
            </ul>
          </div>)}
        </section>

        <details className="login-manual" open={manual} onToggle={(e) => setManual(e.currentTarget.open)}>
          <summary>Type a username and password<ChevronDown size={16} className="chev" aria-hidden="true" /></summary>
          <form className="login-form" onSubmit={submit} noValidate>
            <p id={hintId} className="login-hint">Usernames: {USERNAMES.join(", ")}. Each password is the same as its username; case and spaces do not matter.</p>
            <div className="field">
              <label htmlFor="login-user">Username</label>
              <input ref={userRef} id="login-user" name="username" type="text" autoComplete="username" autoCapitalize="characters" spellCheck={false}
                value={username} onChange={(e) => { setUsername(e.target.value); setError(""); }} onKeyUp={onKey}
                aria-invalid={!!error} aria-describedby={error ? `${errId} ${hintId}` : hintId} />
            </div>
            <div className="field">
              <label htmlFor="login-pass">Password</label>
              <div className="pw">
                <input ref={pwRef} id="login-pass" name="password" type={show ? "text" : "password"} autoComplete="current-password" spellCheck={false}
                  value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} onKeyUp={onKey} onKeyDown={onKey}
                  aria-invalid={!!error} aria-describedby={error ? errId : undefined} />
                <button type="button" className="pw-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {caps && <span className="small login-caps">Caps Lock is on. Passwords here are not case sensitive.</span>}
            </div>
            <p id={errId} className="login-error" role="alert">{error}</p>
            <button className="btn primary lg login-submit" type="submit" disabled={busy}>
              {busy ? <LoaderCircle size={18} className="spin" /> : <ArrowRight size={18} />}{busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </details>

        <p className="login-foot">Demo sign-in only controls which views open; it does not secure the public database API. Use demo data only, never real personal details. In crisis in India, call Tele-MANAS <a href="tel:14416">14416</a> or <a href="tel:112">112</a>.</p>
      </div>
    </main>
  </div>;
}
