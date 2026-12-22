import { useSyncExternalStore } from "react";

/**
 * Demo sign-in for the walkthrough: one reviewer, two doctors and three patients.
 *
 * This is a presentation gate, not a security boundary: the database functions are public and
 * anyone with the publishable key can call them. Typed credentials are compared as SHA-256
 * digests so the passwords are not shipped as plain text; every account can also sign in with
 * one click from the sign-in screen.
 */

export type Account = "doctor1" | "doctor2" | "patient0" | "patient1" | "patient2" | "raha";
export type AccountRole = "raha" | "doctor" | "patient";

export interface Session {
  account: Account;
  name: string;
  since: string;
}

export interface AccountInfo {
  /** The username; the password is the same text. */
  name: string;
  role: AccountRole;
  /** Who the account is, as shown on the sign-in card and in the top bar. */
  person: string;
  /** Second line of the sign-in card. */
  detail: string;
  home: string;
  /** Patients only: the authored stay the account is bound to. */
  stay?: string;
}

export const ACCOUNTS: Record<Account, AccountInfo> = {
  doctor1: { name: "DOCTOR", role: "doctor", person: "Dr Kavya Rao", detail: "On shift", home: "#/doctor" },
  doctor2: { name: "DOCTOR TWO", role: "doctor", person: "Dr Samuel Fernandes", detail: "Taking over", home: "#/incoming" },
  patient0: { name: "PATIENT ZERO", role: "patient", person: "Arjun Menon", detail: "De-addiction ward", home: "#/patient", stay: "AE0001" },
  patient1: { name: "PATIENT ONE", role: "patient", person: "Fatima Shaikh", detail: "Perinatal clinic", home: "#/patient", stay: "AE0002" },
  patient2: { name: "PATIENT TWO", role: "patient", person: "Harpreet Kaur", detail: "Outpatient clinic", home: "#/patient", stay: "AE0003" },
  raha: { name: "RAHA", role: "raha", person: "RAHA administrator", detail: "System and every view", home: "#/panel/system" },
};

const DIGESTS: Record<string, Account> = {
  cde0c95bfd5ea6adfa5fe41cc4bd16bae1acd94066d79f6fa60cdc9c95addd46: "raha",
  "05cc93c630dbdfbd2748c110313fb37028abf80f36a7a7bdc8e56bcc78f93b7f": "doctor1",
  "873ae1a40c21e4e8caf4ec9bf4757fc072a1fba2ac13a2797c5589e9af15239f": "doctor2",
  "976260bd2a091528958558a0be85f7e1b873efd0f52ea3d1ec5d2eb07f007b3c": "patient0",
  c4fed1ab5b7e8d2fc0699d9d8304074f8db5da79292a6c1b678b4854e268ef29: "patient1",
  "82781869c90bf7af4dda59295ab581fb8e85851e7ec2b052470ef4ef6973aba8": "patient2",
};

const KEY = "raha.session";
const listeners = new Set<() => void>();
let cached: Session | null | undefined;

export function normalise(value: string): string {
  return value.normalize("NFKC").trim().replace(/[\s_-]+/g, " ").toUpperCase();
}

async function digest(username: string, password: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${normalise(username)}\u0000${normalise(password)}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

function read(): Session | null {
  if (cached !== undefined) return cached;
  try {
    const raw = sessionStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Session) : null;
    // A session saved by an older build names an account that no longer exists: treat it as signed out.
    cached = parsed && Object.prototype.hasOwnProperty.call(ACCOUNTS, parsed.account) ? parsed : null;
  } catch {
    cached = null;
  }
  return cached;
}

function write(next: Session | null) {
  cached = next;
  try {
    if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage can be unavailable in private modes; the in-memory session still works */
  }
  listeners.forEach((fn) => fn());
}

function start(account: Account): Session {
  const session: Session = { account, name: ACCOUNTS[account].person, since: new Date().toISOString() };
  write(session);
  return session;
}

/** Typed sign-in: the username and password must match one account. */
export async function signIn(username: string, password: string): Promise<Session | null> {
  if (!username.trim() || !password) return null;
  const account = DIGESTS[await digest(username, password)];
  return account ? start(account) : null;
}

/** One-click sign-in from an account card. */
export function signInAs(account: Account): Session {
  return start(account);
}

export function signOut() {
  write(null);
  window.location.hash = "#/";
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

/** Which accounts may open a route. The account's role and the first hash segment decide. */
export function canOpen(account: Account, hash: string): boolean {
  const role = ACCOUNTS[account].role;
  if (role === "raha") return true;
  const seg = hash.replace(/^#\/?/, "").split("/")[0];
  if (role === "doctor") return seg === "doctor" || seg === "incoming" || /^#\/panel\/integrity(\/|$)/.test(hash);
  return seg === "patient";
}
