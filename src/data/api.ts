// One data layer for the whole app. It talks to the live Supabase database (project "raha", Mumbai)
// through the functions in database/app/app_api.sql. If the network or the database is unreachable it
// says so plainly; nothing on screen is invented.
import type { AuditRow, ChainEntry, Overview, Stay, StaySummary } from "./types";

// Publishable (anon) key: safe in the browser. It can only call the raha_* functions; tables are not exposed.
const URL = (import.meta.env.VITE_SUPABASE_URL ?? "https://vnnlqsvxraljspgkouwn.supabase.co").replace(/\/+$/, "");
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "sb_publishable_skPH6LtgozRco3kv4azVuA_WZVXpQm0";
const HEADERS = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", Accept: "application/json" };

export const DB_LABEL = "Supabase · raha · Mumbai";

const READS = new Set(["raha_overview", "raha_stays", "raha_stay", "raha_handovers", "raha_audit_tail", "raha_verify_chain"]);
const RETRYABLE = /statement timeout|fetch failed|Failed to fetch|network/i;

// The app only calls database functions, so it posts straight to PostgREST's /rpc endpoint instead of
// shipping the full Supabase SDK. A free-tier database can be slow on its first query after a quiet
// spell, so a read that times out or loses the network is tried once more.
async function rpc<T>(fn: string, args?: Record<string, unknown>, attempt = 0): Promise<T> {
  const again = attempt === 0 && READS.has(fn);
  let res: Response;
  try {
    res = await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: HEADERS, body: JSON.stringify(args ?? {}) });
  } catch (e) {
    if (again) return rpc<T>(fn, args, 1);
    throw new Error(`Failed to fetch: ${(e as Error).message}`);
  }
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* a gateway error page is not JSON */ }
  if (!res.ok) {
    const detail = body && typeof body === "object" && "message" in body ? String((body as { message: unknown }).message) : "";
    const message = detail || `${res.status} ${res.statusText || "error"}`;
    if (again && (RETRYABLE.test(message) || res.status === 502 || res.status === 503 || res.status === 504)) return rpc<T>(fn, args, 1);
    throw new Error(message);
  }
  if (text && body === null && text.trim() !== "null") throw new Error(`The database returned an unreadable reply to ${fn}.`);
  return body as T;
}

// Data a page will ask for first, requested while that page's code is still downloading (see App.tsx).
// The page's first matching call takes the request already on the wire; every later call, and any call
// marked fresh, goes to the database again.
const early = new Map<string, Promise<unknown>>();
function startEarly(key: string, start: () => Promise<unknown>) {
  if (early.has(key)) return;
  const p = start();
  p.catch(() => undefined);
  early.set(key, p);
  setTimeout(() => { if (early.get(key) === p) early.delete(key); }, 20_000);
}
function takeEarly<T>(key: string, start: () => Promise<T>, fresh?: boolean): Promise<T> {
  const p = early.get(key);
  early.delete(key);
  return p && !fresh ? (p as Promise<T>) : start();
}
const readStay = (encounter: string) => rpc<Stay>("raha_stay", { p_encounter: encounter });
const readHandovers = (encounter: string) => rpc<ChainEntry[]>("raha_handovers", { p_encounter: encounter });

/** Start loading a record and its handovers before the record page's code arrives. */
export function prefetchStay(encounter: string) {
  startEarly(`stay:${encounter}`, () => readStay(encounter));
  startEarly(`handovers:${encounter}`, () => readHandovers(encounter));
}

type ReadOpts = { fresh?: boolean };

export const api = {
  overview: () => rpc<Overview>("raha_overview"),
  stays: () => rpc<StaySummary[]>("raha_stays"),
  stay: (encounter: string, opts?: ReadOpts) => takeEarly(`stay:${encounter}`, () => readStay(encounter), opts?.fresh),
  handovers: (encounter: string, opts?: ReadOpts) => takeEarly(`handovers:${encounter}`, () => readHandovers(encounter), opts?.fresh),
  auditTail: (limit = 12) => rpc<AuditRow[]>("raha_audit_tail", { p_limit: limit }),
  verifyChain: () => rpc<{ events: number; broken_entries: number; chain_valid: boolean; head_hash: string; checked_at: number }>("raha_verify_chain"),
  submitCheckin: (encounter: string, phq9: number[], text: string, statements: unknown[]) =>
    rpc<{ assessment_id: string; document_id: string | null; statements: number; total: number; band: string; item9_positive: boolean; recorded_at: number }>(
      "raha_submit_checkin", { p_encounter: encounter, p_phq9: phq9, p_text: text, p_statements: statements }),
  handOver: (encounter: string, asOf: number, from: string, to: string, summary: string, body: string) =>
    rpc<{ handover_id: number; audit_id: number; body_sha256: string }>("raha_hand_over",
      { p_encounter: encounter, p_as_of: Math.round(asOf), p_from: from, p_to: to, p_summary: summary, p_body: body }),
  acceptHandover: (id: number, actor: string, note: string) =>
    rpc<{ acceptance_id: number; audit_id: number }>("raha_accept_handover", { p_handover: id, p_actor: actor, p_note: note }),
};

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Re-check a run of audit entries in the browser: each entry's hash must equal sha256(payload),
// and its previous_hash must be the hash of the entry before it (when that entry is in the list).
export async function verifyEntries<T extends { audit_id: number; previous_hash: string; current_hash: string; payload: string }>(rows: T[]) {
  const sorted = [...rows].sort((a, b) => a.audit_id - b.audit_id);
  const bad: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const h = await sha256(r.payload);
    const prevOk = i === 0 || sorted[i - 1].audit_id !== r.audit_id - 1 || sorted[i - 1].current_hash === r.previous_hash;
    const linkOk = r.payload.startsWith(r.previous_hash + "|");
    if (h !== r.current_hash || !prevOk || !linkOk) bad.push(r.audit_id);
  }
  return bad;
}
