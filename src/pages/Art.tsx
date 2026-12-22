import { useEffect, useRef, useState } from "react";

// Original artwork for RAHA: a loom whose threads gather into a tree of record branches.
// The gold line is the "as of" moment: below it, what was already written down; above it, what was not yet known.

export function Mark({ size = 28 }: { size?: number }) {
  // Yggdrasil grown from loom threads: warp roots, a trunk, four record branches, and the gold "as of" line.
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <path d="M16 27V6M16 18c-3-1.5-5.6-4-6.5-8.5M16 18c3-1.5 5.6-4 6.5-8.5M16 12.5c-1.6-1.4-2.8-3.2-3.2-6M16 12.5c1.6-1.4 2.8-3.2 3.2-6M16 27c-3 .4-5.6 1.4-7.6 2.8M16 27c3 .4 5.6 1.4 7.6 2.8" />
    </g>
    <g fill="currentColor">
      <circle cx="9.5" cy="9.5" r="1.5" /><circle cx="22.5" cy="9.5" r="1.5" /><circle cx="12.8" cy="6.5" r="1.3" /><circle cx="19.2" cy="6.5" r="1.3" /><circle cx="16" cy="4.8" r="1.5" />
    </g>
    <path d="M4.5 21.5h23" style={{ stroke: "var(--loom)" }} strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="16" cy="21.5" r="2.3" style={{ fill: "var(--loom)" }} />
  </svg>;
}

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// The loom. It opens at "now", with every thread that was written down tied in; the reader drives the
// gold "as of" line (drag, tap or arrow keys) or presses "Weave from admission" to watch the stay
// being written. Multiple source threads meet at a brass tunnel, then continue as one record thread.
// Corrected or withdrawn threads split off to a separate archive path and remain visible.
// Nothing animates until the reader asks, so the page loads without a render loop.

const W = 560, H = 520, LO = 16, HI = 404, BASE_Y = 470, TRUNK_TOP = 300;
const TONES = ["gold", "amber", "bronze", "gold", "river", "amber", "green", "bronze"].map((n) => `var(--${n})`);
const c = (n: string) => `var(--${n})`;
const PRUNED = new Set([3, 8, 13]); // corrected or retracted later: cut at the line, then archived
const ARCHIVE_X = 522, ARCHIVE_Y = 450, ARCHIVE_R = 15;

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
  const [cut, setCut] = useState(LO);
  const [run, setRun] = useState(0); // bump to weave once
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const ref = useRef<SVGSVGElement>(null);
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
  return { cut, setCut: (y: number) => { setRun(0); setPlaying(false); setCut(Math.min(HI, Math.max(LO, y))); }, replay: () => setRun((n) => n + 1), playing, t, ref };
}

export function LoomTree() {
  const { cut, setCut, replay, playing, t, ref } = useWeave();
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
  const trunk = `M262 ${TRUNK_TOP} L 280 ${TRUNK_TOP - 220}`;

  return <figure className="loom-figure">
    <svg ref={ref} className={`loom-art ${dragging ? "dragging" : ""}`} viewBox={`0 0 ${W} ${H}`} role="group"
      aria-label="A time loom. Source threads pass through a brass tunnel and continue as one record thread. Corrected or withdrawn threads remain separate in the archive."
      onClick={(e) => { if (!dragging) setCut(toY(e.clientY)); }}
      onPointerMove={(e) => { if (dragging) setCut(toY(e.clientY)); }}
      onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}>
      <defs><clipPath id="loom-above"><rect x="0" y="0" width={W} height={cut} /></clipPath><clipPath id="loom-below"><rect x="0" y={cut} width={W} height={H - cut} /></clipPath></defs>
      <rect x="0" y="0" width={W} height={H} rx="12" style={{ fill: c("surface") }} />
      <path d={`M0 ${cut} H${W} V${H - 12} a12 12 0 0 1 -12 12 H12 a12 12 0 0 1 -12 -12 Z`} style={{ fill: c("surface-2") }} />

      {/* beam, shuttle and warp threads */}
      <rect x="70" y={BASE_Y} width="420" height="20" rx="4" style={{ fill: c("line-strong") }} />
      <rect x="70" y={BASE_Y + 20} width="420" height="8" rx="4" style={{ fill: c("loom") }} />
      <g transform={`translate(${86 + shuttle * 360} ${BASE_Y + 10})`}>
        <path d="M-22 0 Q -12 -7 0 -7 H 18 Q 26 -7 30 0 Q 26 7 18 7 H 0 Q -12 7 -22 0 Z" style={{ fill: c("loom") }} />
        <rect x="-4" y="-2.5" width="16" height="5" rx="2.5" style={{ fill: c("bar-bg") }} />
      </g>
      <g fill="none" strokeLinecap="round">
        {warps.map((x, i) => {
          const d = `M${x} ${BASE_Y} C ${x} ${BASE_Y - 80}, ${trunkX(i)} ${TRUNK_TOP + 120}, ${trunkX(i)} ${TRUNK_TOP}`;
          const tone = TONES[(i * 3) % TONES.length];
          return <g key={i}>
            <path d={d} style={{ stroke: tone }} strokeWidth="6" opacity="0.11" />
            <path d={d} style={{ stroke: tone }} strokeWidth={i % 4 === 0 ? 2.3 : 1.6} />
            <path d={d} style={{ stroke: c("thread-core") }} strokeWidth="0.7" opacity="0.6" />
          </g>;
        })}
      </g>

      {/* trunk: solid where written down, faint above */}
      <path d={trunk} style={{ stroke: c("gold") }} strokeWidth="16" strokeLinecap="round" opacity="0.13" clipPath="url(#loom-below)" />
      <path d={trunk} style={{ stroke: c("gold") }} strokeWidth="9" strokeLinecap="round" clipPath="url(#loom-below)" />
      <path d={trunk} style={{ stroke: c("thread-core") }} strokeWidth="2" strokeLinecap="round" opacity="0.85" clipPath="url(#loom-below)" />
      <path d={trunk} style={{ stroke: c("gold") }} strokeWidth="16" strokeLinecap="round" opacity="0.1" clipPath="url(#loom-above)" />
      <path d={trunk} style={{ stroke: c("gold") }} strokeWidth="9" strokeLinecap="round" opacity="0.25" clipPath="url(#loom-above)" />

      {/* the network of tied-in statements */}
      <g style={{ stroke: c("loom") }} strokeWidth="1.2" strokeDasharray="2 4" fill="none">
        {ties.map(([a, b]) => {
          const bend = (a.i + b.i) % 2 ? 12 : -12;
          return <path key={`${a.i}-${b.i}`}
            d={`M${a.ex} ${a.ey} Q ${(a.ex + b.ex) / 2 + bend} ${(a.ey + b.ey) / 2 - bend} ${b.ex} ${b.ey}`}
            opacity={Math.min(a.w, b.w) * 0.9} />;
        })}
      </g>

      {/* threads */}
      {state.map((b) => {
        const w = b.w;
        // a loose curve while unknown, pulled straight as it is woven in
        const c1x = lerp(280 + b.side * 40, lerp(b.x0, b.ex, 0.33), w), c1y = lerp(b.y0 - 30, lerp(b.y0, b.ey, 0.33), w);
        const c2x = lerp(b.ex - b.side * 30, lerp(b.x0, b.ex, 0.66), w), c2y = lerp(b.ey + 30, lerp(b.y0, b.ey, 0.66), w);
        const d = `M ${b.x0} ${b.y0} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.ex} ${b.ey}`;
        if (b.pruned && w > 0) {
          const archivePath = `M ${b.ex} ${b.ey} C ${b.ex + b.side * 24} ${b.ey + 62}, ${ARCHIVE_X - 52} ${ARCHIVE_Y - 46}, ${ARCHIVE_X - ARCHIVE_R} ${ARCHIVE_Y}`;
          return <g key={b.i}>
            <path d={d} style={{ stroke: c("red") }} strokeWidth="6" opacity={0.12 * (1 - w)} fill="none" strokeLinecap="round" />
            <path d={d} style={{ stroke: c("red") }} strokeWidth="2.4" strokeDasharray="5 5" opacity={0.65 * (1 - w)} fill="none" strokeLinecap="round" />
            <path d={archivePath} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - w}
              style={{ stroke: c("red") }} strokeWidth="3" opacity={w} fill="none" strokeLinecap="round" />
            <path d={archivePath} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - w}
              style={{ stroke: c("thread-core") }} strokeWidth="0.8" opacity={0.55 * w} fill="none" strokeLinecap="round" />
            <circle cx={b.ex} cy={b.ey} r="6.5" style={{ fill: c("red-soft"), stroke: c("red") }} strokeWidth="2.4" opacity={w} />
            <path d={`M${b.ex - 4} ${b.ey - 4} l8 8 M${b.ex + 4} ${b.ey - 4} l-8 8`}
              style={{ stroke: c("red") }} strokeWidth="2" strokeLinecap="round" opacity={1 - w} />
          </g>;
        }
        return <g key={b.i} opacity={w > 0 ? 1 : 0.3}>
          <path d={d} style={{ stroke: b.tone }} strokeWidth="7" opacity="0.12" fill="none" strokeLinecap="round" />
          <path d={d} style={{ stroke: b.tone }} strokeWidth={w > 0 ? 2.8 : 2.2} fill="none" strokeLinecap="round" />
          <path d={d} style={{ stroke: c("thread-core") }} strokeWidth="0.8" opacity="0.55" fill="none" strokeLinecap="round" />
          <circle cx={b.ex} cy={b.ey} r={w > 0 ? 6.5 : 6} style={{ fill: w > 0 ? b.tone : c("surface"), stroke: b.tone }} strokeWidth={2.4} />
          {w > 0 && w < 1 && <circle cx={b.ex} cy={b.ey} r={7 + (1 - w) * 10} fill="none" style={{ stroke: c("loom") }} strokeWidth={2} opacity={1 - w} />}
        </g>;
      })}

      {/* the brass tunnel gathers many source strands into the single record thread */}
      <g aria-hidden="true">
        <ellipse cx="271" cy={TRUNK_TOP} rx="42" ry="19" style={{ fill: c("surface"), stroke: c("bronze") }} strokeWidth="2" />
        <ellipse cx="271" cy={TRUNK_TOP} rx="31" ry="13" fill="none" style={{ stroke: c("gold") }} strokeWidth="2" />
        <ellipse cx="271" cy={TRUNK_TOP} rx="19" ry="7" fill="none" style={{ stroke: c("thread-core") }} strokeWidth="1.5" />
        <circle cx="271" cy={TRUNK_TOP} r="3" style={{ fill: c("thread-core") }} />
      </g>

      {/* corrected or withdrawn strands remain separate and visible at the archive spool */}
      <g aria-hidden="true">
        <circle cx={ARCHIVE_X} cy={ARCHIVE_Y} r={ARCHIVE_R} style={{ fill: c("red-soft"), stroke: c("red") }} strokeWidth="1.8" />
        <circle cx={ARCHIVE_X} cy={ARCHIVE_Y} r="8" fill="none" style={{ stroke: c("red") }} strokeWidth="1.4" />
        <circle cx={ARCHIVE_X} cy={ARCHIVE_Y} r="3" style={{ fill: c("thread-core") }} />
      </g>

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
        <line x1="34" x2={W - 34} y1={cut} y2={cut} style={{ stroke: c("loom") }} strokeWidth="3" />
        <g transform={`translate(${W - 34} ${cut})`} style={{ touchAction: "none", cursor: "ns-resize" }}>
          <rect x="-36" y="-14" width="36" height="28" rx="14" style={{ fill: c("loom") }} />
          <path d="M-18 -7 l-5 5 h10 z M-18 7 l-5 -5 h10 z" style={{ fill: c("bar-bg") }} />
        </g>
        <circle cx="34" cy={cut} r="7" style={{ fill: c("loom") }} />
        <circle cx="34" cy={cut} r="3" style={{ fill: c("surface") }} />
      </g>
      <g style={{ fontFamily: "var(--font-text)", pointerEvents: "none", paintOrder: "stroke", stroke: c("surface") }} strokeWidth="5" strokeLinejoin="round">
        <text x="48" y={cut < 60 ? cut + 22 : cut - 10} fontSize="15" fontWeight="600" style={{ fill: c("gold") }}>as of {clock}</text>
        <text x={W - 80} y={cut < 60 ? cut + 22 : cut - 10} fontSize="13" fontWeight="600" textAnchor="end" style={{ fill: c("green"), fontVariantNumeric: "tabular-nums" }}>{known} known · {archived} archived</text>
        {labelBelow && cut >= 60 && <>
          <text x="48" y={cut + 26} fontSize="13" style={{ fill: c("ink-2") }}>written down and tied in:</text>
          <text x="48" y={cut + 44} fontSize="13" style={{ fill: c("ink-2") }}>what a doctor could act on</text>
        </>}
        {cut > 70 && <text x="48" y="30" fontSize="13" style={{ fill: c("ink-3") }}>not yet recorded: hidden from people and models</text>}
      </g>
    </svg>
    <figcaption className="loom-caption">
      <span><i className="sw" style={{ background: "var(--loom)" }} />Drag the as-of line; one main thread carries the record</span>
      <span><i className="sw" style={{ background: "var(--red)" }} />Corrected or withdrawn threads stay separate in the archive</span>
      <button className="btn" onClick={replay} disabled={playing}>{playing ? "Weaving…" : "Weave from admission"}</button>
    </figcaption>
  </figure>;
}
