// Original artwork for RAHA: a loom whose threads gather into a tree of record branches.
// The gold line is the "as of" moment: below it, what was already written down; above it, what was not yet known.

export function Mark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="#F3E6BF" />
    <path d="M16 27V14M16 14l-6-6M16 14l6-6M16 19l-4-3M16 19l4-3M10 8V5M22 8V5" stroke="#1F4232" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    <path d="M7 21h18" stroke="#C99A2E" strokeWidth="1.6" strokeLinecap="round" />
  </svg>;
}

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function LoomTree() {
  const W = 560, H = 520, cut = 300; // cut = the as-of line
  const r = rng(7);
  const baseY = 470, trunkTop = 300;
  const warps = Array.from({ length: 13 }, (_, i) => 90 + i * 31);
  const trunkX = (i: number) => 262 + i * 3;
  // branches: [startY on trunk, end x, end y, speaker]
  const tones = ["#2D5E45", "#2F6A86", "#6D5290", "#6B6A5E", "#2D5E45", "#2F6A86"];
  const branches = Array.from({ length: 16 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const y0 = trunkTop + 10 - i * 12;
    const len = 90 + r() * 120;
    const ex = 280 + side * len;
    const ey = Math.max(40, y0 - 50 - r() * 110);
    return { y0, ex, ey, tone: tones[i % tones.length], side };
  });
  return <svg className="loom-art" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Threads from a loom gather into a tree of record branches; a gold line marks the moment the record is read.">
    <defs>
      <clipPath id="above"><rect x="0" y="0" width={W} height={cut} /></clipPath>
      <clipPath id="below"><rect x="0" y={cut} width={W} height={H - cut} /></clipPath>
    </defs>
    <rect x="0" y="0" width={W} height={H} rx="13" fill="#FBF8F1" />
    <rect x="0" y={cut} width={W} height={H - cut} rx="0" fill="#EEE6D2" />
    {/* loom beam */}
    <rect x="70" y={baseY} width="420" height="21" rx="5" fill="#1F4232" />
    <rect x="70" y={baseY + 21} width="420" height="8" rx="3" fill="#C99A2E" />
    {/* warp threads gathering into the trunk */}
    <g fill="none" strokeLinecap="round">
      {warps.map((x, i) => <path key={i} d={`M${x} ${baseY} C ${x} ${baseY - 80}, ${trunkX(i)} ${trunkTop + 120}, ${trunkX(i)} ${trunkTop}`} stroke={i % 4 === 0 ? "#C99A2E" : "#2D5E45"} strokeWidth={i % 4 === 0 ? 2 : 1.6} />)}
    </g>
    {/* branches: solid below the cut (known), faint above (not yet recorded) */}
    {(["below", "above"] as const).map((zone) => <g key={zone} clipPath={`url(#${zone})`} opacity={zone === "above" ? 0.32 : 1}>
      <path d={`M262 ${trunkTop} L 280 ${trunkTop - 220}`} stroke="#1F4232" strokeWidth="9" strokeLinecap="round" />
      {branches.map((b, i) => <g key={i}>
        <path d={`M ${272 + (i % 3)} ${b.y0} C ${280 + b.side * 40} ${b.y0 - 30}, ${b.ex - b.side * 30} ${b.ey + 30}, ${b.ex} ${b.ey}`} stroke={b.tone} strokeWidth={2.4} fill="none" strokeLinecap="round" />
        <circle cx={b.ex} cy={b.ey} r={6.5} fill="#FBF8F1" stroke={b.tone} strokeWidth={2.4} />
      </g>)}
    </g>)}
    {/* the as-of line */}
    <line x1="34" x2={W - 34} y1={cut} y2={cut} stroke="#C99A2E" strokeWidth="3" />
    <circle cx="34" cy={cut} r="6" fill="#C99A2E" />
    <text x="48" y={cut - 10} fontSize="15" fontWeight="700" fill="#8C6A12" style={{ fontFamily: "var(--font-text)" }}>as of this moment</text>
    <text x="48" y={cut + 26} fontSize="13" fill="#4B5B51" style={{ fontFamily: "var(--font-text)" }}>written down:</text>
    <text x="48" y={cut + 44} fontSize="13" fill="#4B5B51" style={{ fontFamily: "var(--font-text)" }}>what a doctor could act on</text>
    <text x="48" y="30" fontSize="13" fill="#6E7A70" style={{ fontFamily: "var(--font-text)" }}>not yet recorded: hidden from people and models</text>
  </svg>;
}
