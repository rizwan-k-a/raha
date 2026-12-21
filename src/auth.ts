import { useSyncExternalStore } from "react";

/**
 * Demo sign-in for the three walkthrough accounts.
 *
 * This is a presentation gate, not a security boundary: the database is read
 * through a public anon key and its row-level security is what protects data.
 * Credentials are compared as SHA-256 digests so the passwords are not shipped
 * as plain text in the bundle.
 */

export type Account = "raha" | "doctor" | "patient";

export interface Session {
  account: Account;
  name: string;
  since: string;
}

export const ACCOUNTS: Record<Account, { name: string; title: string; detail: string; home: string }> = {
  raha: {
    name: "RAHA",
    title: "RAHA administrator",
    detail: "Every view, the system map and each calculation.",
    home: "#/panel/system",
  },
  doctor: {
    name: "DOCTOR",
    title: "Doctor",
    detail: "Caseload, patient records and shift handovers.",
    home: "#/doctor",
  },
  patient: {
    name: "PATIENT ZERO",
    title: "Patient",
    detail: "Weekly check-in and everything you have shared.",
    home: "#/patient",
  },
};

const DIGESTS: Record<string, Account> = {
  cde0c95bfd5ea6adfa5fe41cc4bd16bae1acd94066d79f6fa60cdc9c95addd46: "raha",
  "05cc93c630dbdfbd2748c110313fb37028abf80f36a7a7bdc8e56bcc78f93b7f": "doctor",
  "976260bd2a091528958558a0be85f7e1b873efd0f52ea3d1ec5d2eb07f007b3c": "patient",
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
    cached = parsed && parsed.account in ACCOUNTS ? parsed : null;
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

export async function signIn(username: string, password: string): Promise<Session | null> {
  if (!username.trim() || !password) return null;
  const account = DIGESTS[await digest(username, password)];
  if (!account) return null;
  const session: Session = { account, name: ACCOUNTS[account].name, since: new Date().toISOString() };
  write(session);
  return session;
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

/** Which accounts may open a route. The first hash segment decides. */
export function canOpen(account: Account, hash: string): boolean {
  if (account === "raha") return true;
  const seg = hash.replace(/^#\/?/, "").split("/")[0];
  if (account === "doctor") return seg === "doctor" || seg === "incoming" || /^#\/panel\/integrity(\/|$)/.test(hash);
  return seg === "patient";
}
