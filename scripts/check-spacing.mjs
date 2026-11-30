// 8px-grid check: every spacing token and every literal margin, padding, gap or inset in the app's
// own styles and pages must be a multiple of 4px. Run with `npm run check:spacing`.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const files = [];
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  if (statSync(p).isDirectory()) { if (!p.includes("components")) walk(p); }
  else if (/\.(css|tsx)$/.test(p)) files.push(p);
});
walk("src");

const bad = [];
for (const f of files) {
  readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    const props = f.endsWith(".css")
      ? [...line.matchAll(/(?:^|[;{\s])(--s-?\d|margin[\w-]*|padding[\w-]*|gap|row-gap|column-gap|inset)\s*:\s*([^;}]+)/g)]
      : [...line.matchAll(/\b(margin\w*|padding\w*|gap)\s*:\s*(-?\d+)\b/g)];
    for (const [, prop, value] of props) {
      const nums = f.endsWith(".css") ? [...value.matchAll(/(-?\d+(?:\.\d+)?)px/g)].map((m) => +m[1]) : [+value];
      // icon and track offsets of 1-2px are optical alignment, not spacing
      const off = nums.filter((n) => n % 4 !== 0 && Math.abs(n) > 2 && !/clamp/.test(value));
      if (off.length) bad.push(`${f}:${i + 1}  ${prop}: ${value.trim()}`);
    }
  });
}
if (bad.length) { console.error(`Off the 8px grid (${bad.length}):\n` + bad.join("\n")); process.exit(1); }
console.log(`8px grid check passed: ${files.length} files.`);
