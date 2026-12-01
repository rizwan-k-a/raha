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

// The loom, half automatic. When it comes into view the gold "as of" line weaves once from the
// beam to the crown and stops; after that the reader drives it (drag, tap or arrow keys) or presses
// "Weave again". As the line passes a thread, the thread is pulled straight and tied into the
// network of known facts. Threads that were later corrected or retracted are cut at the line,
// fade, and go to the archive: their path is removed from the tree but counted, never deleted.
// With reduced motion the line starts at "now" and waits for the reader.

const W = 560, H = 520, LO = 16, HI = 404, BASE_Y = 470, TRUNK_TOP = 300;
const TONES = ["#2D5E45", "#2F6A86", "#6D5290", "#6B6A5E", "#2D5E45", "#2F6A86"];
const PRUNED = new Set([3, 8, 13]); // corrected or retracted later: cut at the line, then archived

function buildBranches() {
  const r = rng(7);
  return Array.from({ length: 16 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const y0 = TRUNK_TOP + 10 - i * 12;
    const len = 90 + r() * 120;
    const ex = 280 + side * len;
    const ey = Math.max(40, y0 - 50 - r() * 110);
    return { i, x0: 272 + (i % 3), y0, ex, ey, side, tone: TONES[i % TONES.length], pruned: PRUNED.has(i) };
  });
}
const BRANCHES = buildBranches();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function useWeave() {
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [cut, setCut] = useState(still ? LO : HI);
  const [run, setRun] = useState(0); // bump to weave once
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const ref = useRef<SVGSVGElement>(null);
  const started = useRef(false);
  // start the first pass when the loom scrolls into view
  useEffect(() => {
    const el = ref.current;
    if (still || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !started.current) { started.current = true; setRun(1); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [still]);
  useEffect(() => {
    if (!run) return;
    setPlaying(true);
    const from = HI, dur = 9000, start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = clamp01((now - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setCut(lerp(from, LO, e)); setT(now - start);
      if (k < 1) raf = requestAnimationFrame(tick); else setPlaying(false);
    };
    setCut(from);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run]);
  return { cut, setCut: (y: number) => { setRun(0); setPlaying(false); setCut(Math.min(HI, Math.max(LO, y))); }, replay: () => setRun((n) => n + 1), playing, t, ref, still };
}

export function LoomTree() {
  const { cut, setCut, replay, playing, t, ref, still } = useWeave();
  const [dragging, setDragging] = useState(false);
  const toY = (clientY: number) => { const r = ref.current!.getBoundingClientRect(); return ((clientY - r.top) / r.height) * H; };
  const warps = Array.from({ length: 13 }, (_, i) => 90 + i * 31);
  const trunkX = (i: number) => 262 + i * 3;

  // how far each thread has been woven: 0 above the line, 1 once the line is 24 units past its knot
  const state = BRANCHES.map((b) => ({ ...b, w: clamp01((b.ey - cut) / 24) }));
  const live = state.filter((b) => !b.pruned && b.w > 0);
  const archived = state.filter((b) => b.pruned && b.w >= 1).length;
  const known = live.length;
  // network: each known knot ties to its nearest known neighbour on each side of the trunk and across it
  const ties: [typeof live[number], typeof live[number]][] = [];
  live.forEach((a) => {
    const near = live.filter((b) => b !== a).sort((p, q) => Math.hypot(p.ex - a.ex, p.ey - a.ey) - Math.hypot(q.ex - a.ex, q.ey - a.ey))[0];
    if (near && !ties.some(([x, y]) => (x === near && y === a))) ties.push([a, near]);
  });

  const hoursIn = ((HI - cut) / (HI - LO)) * 72;
  const at = 7.5 + hoursIn;
  const clock = `day ${Math.floor(at / 24) + 1}, ${String(Math.floor(at % 24)).padStart(2, "0")}:${String(Math.floor((at * 60) % 60)).padStart(2, "0")}`;
  const shuttle = playing ? 0.5 - 0.5 * Math.cos((t / 1300) * Math.PI) : 0;
  const labelBelow = cut + 44 < BASE_Y - 8;

  return <figure className="loom-figure">
    <svg ref={ref} className={`loom-art ${dragging ? "dragging" : ""}`} viewBox={`0 0 ${W} ${H}`} role="group"
      aria-label="A time loom. Drag the gold line through the stay: threads below it are written down and tied into the record; threads above are not yet recorded; corrected threads are cut and archived."
      onClick={(e) => { if (!dragging) setCut(toY(e.clientY)); }}
      onPointerMove={(e) => { if (dragging) setCut(toY(e.clientY)); }}
      onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}>
      <defs><clipPath id="loom-above"><rect x="0" y="0" width={W} height={cut} /></clipPath><clipPath id="loom-below"><rect x="0" y={cut} width={W} height={H - cut} /></clipPath></defs>
      <rect x="0" y="0" width={W} height={H} rx="12" fill="#FBF8F1" />
      <path d={`M0 ${cut} H${W} V${H - 12} a12 12 0 0 1 -12 12 H12 a12 12 0 0 1 -12 -12 Z`} fill="#EEE6D2" />

      {/* beam, shuttle and warp threads */}
      <rect x="70" y={BASE_Y} width="420" height="20" rx="4" fill="#1F4232" />
      <rect x="70" y={BASE_Y + 20} width="420" height="8" rx="4" fill="#C99A2E" />
      <g transform={`translate(${86 + shuttle * 360} ${BASE_Y + 10})`}>
        <path d="M-22 0 Q -12 -7 0 -7 H 18 Q 26 -7 30 0 Q 26 7 18 7 H 0 Q -12 7 -22 0 Z" fill="#C99A2E" />
        <rect x="-4" y="-2.5" width="16" height="5" rx="2.5" fill="#1F4232" />
      </g>
      <g fill="none" strokeLinecap="round">
        {warps.map((x, i) => <path key={i} d={`M${x} ${BASE_Y} C ${x} ${BASE_Y - 80}, ${trunkX(i)} ${TRUNK_TOP + 120}, ${trunkX(i)} ${TRUNK_TOP}`} stroke={i % 4 === 0 ? "#C99A2E" : "#2D5E45"} strokeWidth={i % 4 === 0 ? 2 : 1.6} />)}
      </g>

      {/* trunk: solid where written down, faint above */}
      <path d={`M262 ${TRUNK_TOP} L 280 ${TRUNK_TOP - 220}`} stroke="#1F4232" strokeWidth="9" strokeLinecap="round" clipPath="url(#loom-below)" />
      <path d={`M262 ${TRUNK_TOP} L 280 ${TRUNK_TOP - 220}`} stroke="#1F4232" strokeWidth="9" strokeLinecap="round" opacity="0.25" clipPath="url(#loom-above)" />

      {/* the network of known facts */}
      <g stroke="#C99A2E" strokeWidth="1.2" strokeDasharray="2 4" fill="none">
        {ties.map(([a, b]) => <line key={`${a.i}-${b.i}`} x1={a.ex} y1={a.ey} x2={b.ex} y2={b.ey} opacity={Math.min(a.w, b.w) * 0.9} />)}
      </g>

      {/* threads */}
      {state.map((b) => {
        if (b.pruned && b.w >= 1) return null; // archived: the path is removed from the tree
        const w = b.w;
        // a loose curve while unknown, pulled straight as it is woven in
        const c1x = lerp(280 + b.side * 40, lerp(b.x0, b.ex, 0.33), w), c1y = lerp(b.y0 - 30, lerp(b.y0, b.ey, 0.33), w);
        const c2x = lerp(b.ex - b.side * 30, lerp(b.x0, b.ex, 0.66), w), c2y = lerp(b.ey + 30, lerp(b.y0, b.ey, 0.66), w);
        const d = `M ${b.x0} ${b.y0} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.ex} ${b.ey}`;
        if (b.pruned && w > 0) {
          const fade = 1 - w;
          return <g key={b.i} opacity={fade}>
            <path d={d} stroke="#A23B2C" strokeWidth={2.4} strokeDasharray="5 5" fill="none" strokeLinecap="round" />
            <circle cx={b.ex} cy={b.ey} r={6.5} fill="#F7E0D9" stroke="#A23B2C" strokeWidth={2.4} />
            <path d={`M${b.ex - 4} ${b.ey - 4} l8 8 M${b.ex + 4} ${b.ey - 4} l-8 8`} stroke="#A23B2C" strokeWidth={2} strokeLinecap="round" />
          </g>;
        }
        return <g key={b.i} opacity={w > 0 ? 1 : 0.3}>
          <path d={d} stroke={b.tone} strokeWidth={w > 0 ? 2.4 : 2.2} fill="none" strokeLinecap="round" />
          <circle cx={b.ex} cy={b.ey} r={w > 0 ? 6.5 : 6} fill={w > 0 ? b.tone : "#FBF8F1"} stroke={b.tone} strokeWidth={2.4} />
          {w > 0 && w < 1 && <circle cx={b.ex} cy={b.ey} r={7 + (1 - w) * 10} fill="none" stroke="#C99A2E" strokeWidth={2} opacity={1 - w} />}
        </g>;
      })}

      {/* the as-of line: drag it */}
      <g className="loom-handle" role="slider" tabIndex={0} aria-label="As-of moment" aria-orientation="vertical"
        aria-valuemin={0} aria-valuemax={72} aria-valuenow={Math.round(hoursIn)} aria-valuetext={`as of ${clock}: ${known} written down, ${archived} archived`}
        onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); setDragging(true); setCut(toY(e.clientY)); }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 40 : 12;
          if (e.key === "ArrowUp") { e.preventDefault(); setCut(cut - step); }
          if (e.key === "ArrowDown") { e.preventDefault(); setCut(cut + step); }
          if (e.key === "Home") { e.preventDefault(); setCut(HI); }
          if (e.key === "End") { e.preventDefault(); setCut(LO); }
        }}>
        <rect x="0" y={cut - 24} width={W} height="48" fill="transparent" style={{ touchAction: "none", cursor: "ns-resize" }} />
        <line x1="34" x2={W - 34} y1={cut} y2={cut} stroke="#C99A2E" strokeWidth="3" />
        <g transform={`translate(${W - 34} ${cut})`} style={{ touchAction: "none", cursor: "ns-resize" }}>
          <rect x="-36" y="-14" width="36" height="28" rx="14" fill="#C99A2E" />
          <path d="M-18 -7 l-5 5 h10 z M-18 7 l-5 -5 h10 z" fill="#FBF8F1" />
        </g>
        <circle cx="34" cy={cut} r="7" fill="#C99A2E" />
        <circle cx="34" cy={cut} r="3" fill="#FBF8F1" />
      </g>
      <g style={{ fontFamily: "var(--font-text)", pointerEvents: "none", paintOrder: "stroke" }} stroke="#F4EEDF" strokeWidth="5" strokeLinejoin="round">
        <text x="48" y={cut < 60 ? cut + 22 : cut - 10} fontSize="15" fontWeight="600" fill="#7A5C0E">as of {clock}</text>
        <text x={W - 80} y={cut < 60 ? cut + 22 : cut - 10} fontSize="13" fontWeight="600" textAnchor="end" fill="#2D5E45" style={{ fontVariantNumeric: "tabular-nums" }}>{known} known · {archived} archived</text>
        {labelBelow && cut >= 60 && <>
          <text x="48" y={cut + 26} fontSize="13" fill="#4B5B51">written down and tied in:</text>
          <text x="48" y={cut + 44} fontSize="13" fill="#4B5B51">what a doctor could act on</text>
        </>}
        {cut > 70 && <text x="48" y="30" fontSize="13" fill="#5C6A60">not yet recorded: hidden from people and models</text>}
      </g>
    </svg>
    <figcaption className="loom-caption">
      <span><i className="sw" style={{ background: "#C99A2E" }} />Drag the gold line through the stay</span>
      <span><i className="sw" style={{ background: "#A23B2C" }} />Corrected threads are cut and archived</span>
      <button className="btn" onClick={replay} disabled={playing}>{playing ? "Weaving…" : "Weave again"}</button>
    </figcaption>
  </figure>;
}
