import { useEffect, useRef, useState } from "react";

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

// The cut sweeps up and down the tree like a time loom being rewound and replayed. Branches below the
// cut are drawn solid (written down), branches above stay faint (not yet recorded); a knot flashes gold
// the moment the cut passes it. Warp threads flow toward the trunk and a shuttle runs along the beam.
// With reduced motion the picture holds still at one moment.
function useSweep(lo: number, hi: number, period = 16000) {
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [t, setT] = useState(0);
  const ref = useRef<SVGSVGElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (still || !visible) return;
    let raf = 0, last = 0;
    const start = performance.now();
    const tick = (now: number) => {
      if (now - last > 33) { last = now; setT(now - start); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [still, visible]);
  if (still) return { cut: 300, t: 0, still: true, ref };
  const phase = (t % period) / period; // 0..1
  const ease = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2); // 0 → 1 → 0
  return { cut: hi - (hi - lo) * ease, t, still: false, ref };
}

export function LoomTree() {
  const W = 560, H = 520;
  const { cut, t, still, ref } = useSweep(118, 404);
  const r = rng(7);
  const baseY = 470, trunkTop = 300;
  const warps = Array.from({ length: 13 }, (_, i) => 90 + i * 31);
  const trunkX = (i: number) => 262 + i * 3;
  const tones = ["#2D5E45", "#2F6A86", "#6D5290", "#6B6A5E", "#2D5E45", "#2F6A86"];
  const branches = Array.from({ length: 16 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const y0 = trunkTop + 10 - i * 12;
    const len = 90 + r() * 120;
    const ex = 280 + side * len;
    const ey = Math.max(40, y0 - 50 - r() * 110);
    return { y0, ex, ey, tone: tones[i % tones.length], side };
  });
  // the clock on the line: higher cut = later in the stay (about 3 days top to bottom)
  const hoursIn = ((404 - cut) / (404 - 118)) * 72;
  const at = 7.5 + hoursIn; // the stay opens at 07:30 on day 1
  const clock = `day ${Math.floor(at / 24) + 1}, ${String(Math.floor(at % 24)).padStart(2, "0")}:${String(Math.floor((at * 60) % 60)).padStart(2, "0")}`;
  const known = branches.filter((b) => b.ey >= cut).length;
  const shuttle = still ? 0 : 0.5 - 0.5 * Math.cos((t / 2600) * Math.PI);
  const labelBelow = cut + 44 < baseY - 8;
  return <svg ref={ref} className="loom-art" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="A time loom: threads gather into a tree of record branches, and a gold line sweeps through time. Branches below the line were written down by that moment; branches above were not yet recorded.">
    <defs>
      <clipPath id="above"><rect x="0" y="0" width={W} height={cut} /></clipPath>
      <clipPath id="below"><rect x="0" y={cut} width={W} height={H - cut} /></clipPath>
    </defs>
    <rect x="0" y="0" width={W} height={H} rx="13" fill="#FBF8F1" />
    <path d={`M0 ${cut} H${W} V${H - 13} a13 13 0 0 1 -13 13 H13 a13 13 0 0 1 -13 -13 Z`} fill="#EEE6D2" />
    {/* loom beam and the shuttle that runs along it */}
    <rect x="70" y={baseY} width="420" height="21" rx="5" fill="#1F4232" />
    <rect x="70" y={baseY + 21} width="420" height="8" rx="3" fill="#C99A2E" />
    <g transform={`translate(${86 + shuttle * 360} ${baseY + 10.5})`}>
      <path d="M-22 0 Q -12 -7 0 -7 H 18 Q 26 -7 30 0 Q 26 7 18 7 H 0 Q -12 7 -22 0 Z" fill="#C99A2E" />
      <rect x="-4" y="-2.5" width="16" height="5" rx="2.5" fill="#1F4232" />
    </g>
    {/* warp threads gathering into the trunk; the dashes travel upward like thread being fed */}
    <g fill="none" strokeLinecap="round">
      {warps.map((x, i) => {
        const d = `M${x} ${baseY} C ${x} ${baseY - 80}, ${trunkX(i)} ${trunkTop + 120}, ${trunkX(i)} ${trunkTop}`;
        const gold = i % 4 === 0;
        return <g key={i}>
          <path d={d} stroke={gold ? "#C99A2E" : "#2D5E45"} strokeWidth={gold ? 2 : 1.6} />
          {!still && <path d={d} stroke={gold ? "#F3E6BF" : "#DCE8DA"} strokeWidth={1.2} strokeDasharray="6 34" strokeDashoffset={-(t / 40 + i * 7) % 40} opacity={0.9} />}
        </g>;
      })}
    </g>
    {/* branches: solid below the cut (known), faint above (not yet recorded) */}
    {(["below", "above"] as const).map((zone) => <g key={zone} clipPath={`url(#${zone})`} opacity={zone === "above" ? 0.3 : 1}>
      <path d={`M262 ${trunkTop} L 280 ${trunkTop - 220}`} stroke="#1F4232" strokeWidth="9" strokeLinecap="round" />
      {branches.map((b, i) => <g key={i}>
        <path d={`M ${272 + (i % 3)} ${b.y0} C ${280 + b.side * 40} ${b.y0 - 30}, ${b.ex - b.side * 30} ${b.ey + 30}, ${b.ex} ${b.ey}`} stroke={b.tone} strokeWidth={2.4} fill="none" strokeLinecap="round" />
        <circle cx={b.ex} cy={b.ey} r={6.5} fill={zone === "below" ? b.tone : "#FBF8F1"} stroke={b.tone} strokeWidth={2.4} />
      </g>)}
    </g>)}
    {/* a gold ring flashes on each knot as the cut crosses it */}
    {!still && branches.map((b, i) => {
      const dist = Math.abs(b.ey - cut);
      return dist < 22 ? <circle key={i} cx={b.ex} cy={b.ey} r={7 + (22 - dist) * 0.45} fill="none" stroke="#C99A2E" strokeWidth={2} opacity={(22 - dist) / 22} /> : null;
    })}
    {/* the as-of line */}
    <line x1="34" x2={W - 34} y1={cut} y2={cut} stroke="#C99A2E" strokeWidth="3" />
    <circle cx="34" cy={cut} r="7" fill="#C99A2E" />
    <circle cx="34" cy={cut} r="3" fill="#FBF8F1" />
    <text x="48" y={cut - 10} fontSize="15" fontWeight="600" fill="#7A5C0E" style={{ fontFamily: "var(--font-text)" }}>as of {still ? "this moment" : clock}</text>
    <text x={W - 48} y={cut - 10} fontSize="13" fontWeight="600" textAnchor="end" fill="#2D5E45" style={{ fontFamily: "var(--font-text)", fontVariantNumeric: "tabular-nums" }}>{known} of {branches.length} known</text>
    {labelBelow && <>
      <text x="48" y={cut + 26} fontSize="13" fill="#4B5B51" style={{ fontFamily: "var(--font-text)" }}>written down:</text>
      <text x="48" y={cut + 44} fontSize="13" fill="#4B5B51" style={{ fontFamily: "var(--font-text)" }}>what a doctor could act on</text>
    </>}
    {cut > 70 && <text x="48" y="30" fontSize="13" fill="#6E7A70" style={{ fontFamily: "var(--font-text)" }}>not yet recorded: hidden from people and models</text>}
  </svg>;
}
