import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowRight, Eye, EyeOff, LoaderCircle, Moon, ShieldCheck, Stethoscope, Sun, UserRound } from "lucide-react";
import { ACCOUNTS, canOpen, signIn, type Account } from "../auth";
import { toggleTheme, useTheme } from "../theme";
import { LoomStream } from "../ui/LoomStream";
import { Mark } from "./Art";

const CHOICES: { id: Account; icon: typeof UserRound }[] = [
  { id: "doctor", icon: Stethoscope },
  { id: "patient", icon: UserRound },
  { id: "raha", icon: ShieldCheck },
];

export function Login({ next }: { next: string }) {
  const theme = useTheme();
  const [account, setAccount] = useState<Account | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pwRef = useRef<HTMLInputElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const errId = useId();

  useEffect(() => { document.title = "Sign in · RAHA"; userRef.current?.focus({ preventScroll: true }); }, []);

  function choose(id: Account) {
    setAccount(id);
    setUsername(ACCOUNTS[id].name);
    setError("");
    pwRef.current?.focus();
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
    const wanted = next && next !== "#/" && !next.startsWith("#/login") ? next : "";
    window.location.hash = wanted && canOpen(session.account, wanted) ? wanted : ACCOUNTS[session.account].home;
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  return <div className="login">
    <section className="login-art" aria-hidden="true">
      <LoomStream className="login-canvas" />
      <div className="login-art-copy">
        <p>Every fact keeps two times: when it happened, and when it was written down.</p>
        <span>The gold line is now. Above it, nothing is known yet.</span>
      </div>
    </section>

    <main className="login-panel">
      <button type="button" className="login-theme btn" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
        {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}{theme === "dark" ? "Light" : "Dark"}
      </button>
      <div className="login-card">
        <header className="login-head">
          <span className="login-mark"><Mark size={44} /></span>
          <h1>RAHA</h1>
          <p>Record Attribution and Health Architecture. The psychiatric record that remembers who said what, and when it was written down.</p>
        </header>

        <fieldset className="login-accounts">
          <legend>Who is signing in?</legend>
          {CHOICES.map(({ id, icon: Icon }) => <button type="button" key={id} aria-pressed={account === id} onClick={() => choose(id)}>
            <span className="ic"><Icon size={18} /></span>
            <span><b>{ACCOUNTS[id].title}</b><small>{ACCOUNTS[id].detail}</small></span>
          </button>)}
        </fieldset>

        <form className="login-form" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="login-user">Username</label>
            <input ref={userRef} id="login-user" name="username" type="text" autoComplete="username" autoCapitalize="characters" spellCheck={false}
              value={username} onChange={(e) => { setUsername(e.target.value); setAccount(null); setError(""); }} onKeyUp={onKey}
              aria-invalid={!!error} aria-describedby={error ? errId : undefined} />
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

        <p className="login-foot">Demo sign-in only controls which views open; it does not secure the public database API. Use demo data only, never real personal details. In crisis in India, call Tele-MANAS <a href="tel:14416">14416</a> or <a href="tel:112">112</a>.</p>
      </div>
    </main>
  </div>;
}
