// One-off loader: copies the RAHA schema and seed files from this repository (at a fixed commit) into the
// Supabase database. Deployed only while loading, then deleted. Callers must send a one-time token whose
// SHA-256 is stored in raha_loader.token (dropped after loading).
import postgres from "npm:postgres@3.4.5";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const SQL_FILES = ["01_schemas.sql", "03_loom.sql", "04_ygg_vault.sql", "05_asof.sql", "06_reporting.sql"];

Deno.serve(async (req) => {
  const { action, file, commit, token } = await req.json();
  // one connection per request, so parallel loads never share a COPY stream
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
  try {
    return await handle(sql, action, file, commit, token);
  } finally {
    await sql.end({ timeout: 5 });
  }
});

async function handle(sql: postgres.Sql, action: string, file: string, commit: string, token: string) {
  const ok = token ? await sql`SELECT 1 FROM raha_loader.token WHERE hash = encode(sha256(convert_to(${token}, 'UTF8')), 'hex')` : [];
  if (!ok.length) return new Response("forbidden", { status: 403 });
  if (!/^[0-9a-f]{40}$/.test(commit ?? "")) return new Response("commit must be a full sha", { status: 400 });
  const base = `https://raw.githubusercontent.com/rz-ka/raha/${commit}/database/`;
  try {
    if (action === "schema") {
      if (!SQL_FILES.includes(file)) return new Response("unknown sql file", { status: 400 });
      const text = await (await fetch(base + "sql/" + file)).text();
      await sql.unsafe(text);
      return Response.json({ ok: true, file });
    }
    if (action === "load") {
      const manifest = await (await fetch(base + "supabase/seed/manifest.json")).json();
      const m = manifest.find((x: { file: string }) => x.file === file);
      if (!m) return new Response("unknown seed file", { status: 400 });
      const res = await fetch(base + "supabase/seed/" + file);
      if (!res.ok || !res.body) return new Response("fetch failed " + res.status, { status: 502 });
      const csv = res.body.pipeThrough(new DecompressionStream("gzip"));
      const writable = await sql.unsafe(`COPY ${m.table} (${m.columns.join(", ")}) FROM STDIN WITH (FORMAT csv)`).writable();
      await pipeline(Readable.fromWeb(csv as any), writable);
      return Response.json({ ok: true, file, rows: m.rows });
    }
    return new Response("unknown action", { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, file, error: String(e) }, { status: 500 });
  }
}
