import { useEffect, useRef } from "react";

/**
 * The first-screen loom. It opens on the problem: one patient's record as many timelines that
 * disagree, branch and break. Then the gold loom pulls every thread through its knot, and they
 * leave it as one record: every fact keeps its two clocks. Illustrative medical notes stay pinned
 * to their source strands. Decorative only; with reduced motion it draws the woven state once.
 */

const THREADS = 26;
const K = 48; // samples per thread; the knot of the loom is sample K / 2
const HALF = K / 2;
const FLOW_ENVELOPE = Array.from({ length: K + 1 }, (_, k) => Math.sin(Math.PI * Math.min(k, K - k) / HALF));
const CHAOS = 0.35; // seconds before the loom starts to pull
const WEAVE = 2.2; // seconds from the first thread pulled in to the last
const STAGGER = 0.7; // spread of start times across threads
const GROW = 1.7; // seconds for the single thread to rise from the knot to the top
const TONES = ["gold-bright", "bronze", "gold", "amber", "bronze", "river", "gold", "green"];
const SOURCE_PULSES = [3, 8, 13, 18, 23];
const FRAGMENTS = [
  { speaker: "PATIENT", text: "Reports poor sleep.", tone: 0, anchor: 0.38 },
  { speaker: "FAMILY", text: "Appetite has declined.", tone: 5, anchor: 0.29 },
  { speaker: "CLINICIAN", text: "Follow-up scheduled today.", tone: 1, anchor: 0.38 },
  { speaker: "CLINICIAN", text: "Medication updated at 14:32.", tone: 3, anchor: 0.29 },
];
const NOTE_THREADS = [3, 22, 7, 18];

type Pt = [number, number];
interface Thread { chaos: Pt[]; order: Pt[]; wob: number; fork: number; forkLen: number; forkDir: number; tone: number; start: number; dash: number[]; width: number; sheen: boolean }
interface RecordFragment { speaker: string; text: string; tone: number; anchor: number; thread: number }

function cubic(a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
  ];
}

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const get = (n: string) => cs.getPropertyValue(n).trim();
  return {
    light: document.documentElement.dataset.theme === "light",
    brand: get("--loom-art-brand"),
    loom: get("--loom-art-now"),
    amber: get("--loom-art-amber"),
    bronze: get("--loom-art-bronze"),
    core: get("--loom-art-core"),
    ground: get("--parchment"),
    surface: get("--surface"),
    ink: get("--ink"),
    tones: TONES.map((t) => get(`--loom-art-${t}`)),
    font: get("--font-text"),
  };
}

export function LoomStream({ className, onWoven }: { className?: string; onWoven?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const woven = useRef(onWoven);
  useEffect(() => { woven.current = onWoven; }, [onWoven]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let c = palette();
    const shadowBlur = (blur: number) => c.light ? Math.min(1.5, blur * 0.2) : blur;
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, visible = true, told = false;
    let T = still?.matches ? 99 : 0; // seconds of the story played; reduced motion starts at the end
    let y0 = 0;
    let knot: Pt = [0, 0];
    let crown: Pt = [0, 0];
    let threads: Thread[] = [];
    let fragments: RecordFragment[] = [];
    const N1 = K + 1;
    const px = new Float32Array(THREADS * N1);
    const py = new Float32Array(THREADS * N1);
    const ease = new Float32Array(THREADS);
    const seed = () => {
      const r = seeded(7);
      y0 = h * 0.56;
      knot = [w * 0.5, y0];
      crown = [w * 0.5, -h * 0.08];
      threads = Array.from({ length: THREADS }, (_, i) => {
        const f = i / (THREADS - 1);
        const root: Pt = [w * (-0.06 + f * 1.12), h * 1.05];
        // Woven: every root runs into the knot, and above it every thread follows the same rising path.
        const order: Pt[] = [];
        for (let k = 0; k <= K; k++) order.push(k <= HALF
          ? cubic(root, [root[0], h * 0.9], [knot[0] + (f - 0.5) * w * 0.16, y0 + h * 0.16], knot, k / HALF)
          : cubic(knot, [knot[0] - w * 0.06, y0 - h * 0.2], [knot[0] + w * 0.1, h * 0.2], crown, (k - HALF) / HALF));
        // Unwoven: a timeline on its own clock that wanders across the others.
        const x0 = w * (r() * 1.3 - 0.15), x1 = w * (r() * 1.3 - 0.15);
        const amp = w * (0.045 + r() * 0.1), freq = 0.8 + r() * 1.4, ph = r() * Math.PI * 2;
        const amp2 = w * (0.012 + r() * 0.025), freq2 = 1.8 + r() * 1.4, ph2 = r() * Math.PI * 2;
        const chaos: Pt[] = [];
        for (let k = 0; k <= K; k++) {
          const u = k / K;
          const wave = Math.sin(u * freq * Math.PI * 2 + ph);
          chaos.push([
            x0 + (x1 - x0) * u + wave * amp + Math.sin(u * freq2 * Math.PI * 2 + ph2) * amp2,
            h * (1.06 - u * 1.14) + wave * h * 0.014,
          ]);
        }
        return {
          chaos, order, wob: r() * Math.PI * 2,
          fork: r() < 0.45 ? Math.round(K * (0.2 + r() * 0.5)) : -1,
          forkLen: Math.round(K * (0.12 + r() * 0.22)),
          forkDir: r() < 0.5 ? -1 : 1,
          tone: i % TONES.length,
          start: r() * STAGGER,
          dash: [8 + r() * 30, 3 + r() * 10],
          width: 1.15 + r() * 1.25,
          sheen: r() < 0.72,
        };
      });
      fragments = FRAGMENTS.map((fragment, i) => ({
        ...fragment,
        thread: NOTE_THREADS[i],
      }));
    };

    // Move every sample between its unwoven and woven place; returns the share of the record woven in.
    const place = () => {
      let sum = 0;
      for (let i = 0; i < THREADS; i++) {
        const th = threads[i];
        const e = smooth(clamp01((T - CHAOS - th.start) / (WEAVE - STAGGER)));
        ease[i] = e;
        sum += e;
        const jit = (1 - e) * w * 0.008;
        const swayX = e > 0 ? Math.sin(T * 1.15 + th.wob) : 0;
        const swayY = e > 0 ? Math.cos(T * 0.9 + th.wob) : 0;
        for (let k = 0; k <= K; k++) {
          const a = th.chaos[k], b = th.order[k], at = i * N1 + k;
          const drift = T * 0.95 + k * 0.12 + th.wob;
          const ax = jit ? a[0] + Math.sin(drift) * jit : a[0];
          const ay = jit ? a[1] + Math.cos(drift * 0.72) * jit * 0.6 : a[1];
          const flow = e * FLOW_ENVELOPE[k];
          px[at] = ax + (b[0] - ax) * e + swayX * w * 0.003 * flow;
          py[at] = ay + (b[1] - ay) * e + swayY * h * 0.0012 * flow;
        }
      }
      return sum / THREADS;
    };

    const strokeThread = (i: number, from: number, to: number) => {
      const o = i * N1;
      ctx.beginPath();
      ctx.moveTo(px[o + from], py[o + from]);
      for (let k = from + 1; k <= to; k++) ctx.lineTo(px[o + k], py[o + k]);
      ctx.stroke();
    };

    const strokeCable = (i: number, from: number, to: number, alpha: number) => {
      const th = threads[i], tone = c.tones[th.tone];
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 1;
      ctx.globalAlpha = alpha * (c.light ? 0.16 : 0.2);
      ctx.strokeStyle = tone;
      ctx.lineWidth = th.width + 4;
      strokeThread(i, from, to);
      ctx.globalAlpha = alpha * (c.light ? 0.98 : 0.92);
      ctx.strokeStyle = tone;
      ctx.lineWidth = th.width;
      ctx.shadowOffsetY = 0;
      strokeThread(i, from, to);
      if (th.sheen) {
        ctx.globalAlpha = alpha * (c.light ? 0.75 : 0.52);
        ctx.strokeStyle = c.core;
        ctx.lineWidth = Math.max(0.55, th.width * 0.24);
        ctx.shadowBlur = 0;
        strokeThread(i, from, to);
      }
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    };

    const pointAt = (i: number, s: number): Pt => {
      const f = Math.min(K - 1e-6, Math.max(0, s * K)), k = f | 0, t = f - k, o = i * N1 + k;
      return [px[o] + (px[o + 1] - px[o]) * t, py[o] + (py[o + 1] - py[o]) * t];
    };

    const braidPoint = (strand: number, t: number): Pt => {
      const phase = strand < 0 ? 0 : (strand / TONES.length) * Math.PI * 2;
      const spread = (7 + 4 * Math.sin(t * Math.PI * 4 + T * 0.35)) * Math.min(1, t * 5);
      return [
        knot[0] + Math.sin(t * Math.PI * 6 + phase + T * 0.95) * spread,
        knot[1] + (crown[1] - knot[1]) * t,
      ];
    };

    const draw = () => {
      const g = place();
      const mess = 1 - g;
      const rise = smooth(clamp01((T - CHAOS - 0.5) / GROW));
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // 1. The gold clock stays visible while the record is gathered.
      const line = ctx.createLinearGradient(0, 0, w, 0);
      line.addColorStop(0, "transparent");
      line.addColorStop(0.18, c.loom);
      line.addColorStop(0.82, c.loom);
      line.addColorStop(1, "transparent");
      ctx.strokeStyle = line;
      ctx.lineWidth = 2;
      ctx.setLineDash(mess > 0.5 ? [5, 9] : []);
      ctx.globalAlpha = mess > 0.5 ? 0.2 + 0.1 * (0.5 + 0.5 * Math.sin(T * 1.1)) : 0.35 + 0.55 * g;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.lineTo(w, y0);
      ctx.stroke();
      ctx.setLineDash([]);

      // 2. Layered cables enter on separate, imperfect timelines.
      if (mess > 0.01) {
        for (let i = 0; i < THREADS; i++) {
          const th = threads[i], e = ease[i];
          if (e >= 0.999) continue;
          const flick = 0.9 + 0.1 * Math.sin(T * (0.7 + (i % 3) * 0.08) + th.wob);
          ctx.setLineDash(e < 0.5 ? th.dash : []);
          strokeCable(i, 0, K, (1 - e) * 0.9 * flick);
          const len = th.fork < 0 ? 0 : Math.round(th.forkLen * (1 - e));
          if (len > 1) {
            const o = i * N1;
            ctx.beginPath();
            ctx.moveTo(px[o + th.fork], py[o + th.fork]);
            for (let j = 1; j <= len && th.fork + j <= K; j++) {
              ctx.lineTo(px[o + th.fork + j] + th.forkDir * j * w * 0.02, py[o + th.fork + j] + j * h * 0.004);
            }
            ctx.strokeStyle = c.tones[th.tone];
            ctx.lineWidth = 1.15;
            ctx.globalAlpha *= 0.7;
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      // 3. Each source keeps its color and polished core as it reaches the junction.
      for (let i = 0; i < THREADS; i++) {
        if (ease[i] <= 0.001) continue;
        strokeCable(i, 0, HALF, ease[i] * (c.light ? 0.28 + 0.2 * g : 0.2 + 0.12 * g));
      }

      // 4. The merged cable keeps a warm, layered core with a few cool filaments.
      if (rise > 0) {
        const trace = (strand: number) => {
          const steps = Math.max(1, Math.ceil(K * rise));
          ctx.beginPath();
          for (let j = 0; j <= steps; j++) {
            const [x, y] = braidPoint(strand, rise * (j / steps));
            if (j === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        };
        ctx.strokeStyle = c.brand;
        ctx.globalAlpha = 0.14 * rise;
        ctx.lineWidth = 26 + 8 * g;
        ctx.shadowColor = c.amber;
        ctx.shadowBlur = shadowBlur(8);
        trace(-1);
        ctx.stroke();
        ctx.shadowBlur = 0;
        for (let i = 0; i < TONES.length; i++) {
          ctx.strokeStyle = c.tones[i];
          ctx.globalAlpha = (c.light ? 0.14 : 0.16) * rise;
          ctx.lineWidth = 5;
          trace(i);
          ctx.stroke();
          ctx.globalAlpha = (c.light ? 0.98 : 0.94) * rise;
          ctx.lineWidth = 2.2;
          trace(i);
          ctx.stroke();
          ctx.strokeStyle = c.core;
          ctx.globalAlpha = (c.light ? 0.78 : 0.4) * rise;
          ctx.lineWidth = 0.7;
          ctx.shadowBlur = 0;
          trace(i);
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
      }

      // Traveling glints make the source strands feed the knot and the joined record.
      for (let i = 0; i < SOURCE_PULSES.length; i++) {
        const strand = SOURCE_PULSES[i];
        if (ease[strand] < 0.6) continue;
        const progress = (T * 0.28 + i / SOURCE_PULSES.length) % 1;
        const fade = Math.min(1, progress * 8, (1 - progress) * 8);
        const [x, y] = pointAt(strand, progress * 0.5);
        const [tailX, tailY] = pointAt(strand, Math.max(0, progress * 0.5 - 0.035));
        const tone = c.tones[threads[strand].tone];
        ctx.strokeStyle = tone;
        ctx.shadowColor = tone;
        ctx.shadowBlur = shadowBlur(7);
        ctx.lineWidth = 2.4;
        ctx.globalAlpha = ease[strand] * fade * 0.82;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = c.core;
        ctx.globalAlpha = ease[strand] * fade * 0.92;
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (rise > 0.8) {
        for (let i = 0; i < 2; i++) {
          const progress = (T * 0.22 + i * 0.5) % 1;
          const fade = Math.min(1, progress * 8, (1 - progress) * 8);
          const [x, y] = braidPoint(-1, progress);
          const [tailX, tailY] = braidPoint(-1, Math.max(0, progress - 0.055));
          const tone = i === 0 ? c.core : c.amber;
          ctx.strokeStyle = tone;
          ctx.shadowColor = tone;
          ctx.shadowBlur = shadowBlur(i === 0 ? 10 : 7);
          ctx.lineWidth = i === 0 ? 2.7 : 2;
          ctx.globalAlpha = rise * fade * (0.78 + 0.12 * Math.sin(T * 1.4 + i));
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.fillStyle = tone;
          ctx.globalAlpha = rise * fade * (0.78 + 0.12 * Math.sin(T * 1.4 + i));
          ctx.beginPath();
          ctx.arc(x, y, i === 0 ? 2.8 : 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;

      // 5. Medical notes pin to individual source strands.
      const radius = Math.max(32, Math.min(46, w * 0.055));
      const compact = h < 500;
      const noteHeight = compact ? 40 : 48, noteRow = noteHeight + (compact ? 6 : 10);
      const noteBottom = h - (compact ? 40 : 96);
      const noteStart = compact
        ? y0 - radius - noteHeight - 8 - noteRow
        : Math.min(y0 + radius + 8, noteBottom - noteHeight - noteRow);
      const noteWidth = Math.min(264, w * (compact ? 0.46 : 0.44));
      const notePositions = fragments.map((fragment, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const center = col ? 0.75 : 0.25;
        return {
          fragment,
          col,
          x: w * center - noteWidth / 2,
          y: noteStart + row * noteRow,
          node: pointAt(fragment.thread, fragment.anchor),
        };
      });
      for (const { fragment, col, x, y, node } of notePositions) {
        const edgeX = col ? x : x + noteWidth;
        const edgeY = y + noteHeight / 2;
        const tone = c.tones[fragment.tone];

        ctx.beginPath();
        ctx.moveTo(node[0], node[1]);
        ctx.quadraticCurveTo((node[0] + edgeX) / 2, (node[1] + edgeY) / 2 - 6, edgeX, edgeY);
        ctx.strokeStyle = tone;
        ctx.globalAlpha = 0.62;
        ctx.lineWidth = 1.1;
        ctx.stroke();

        ctx.save();
        ctx.shadowColor = tone;
        ctx.shadowBlur = shadowBlur(8);
        ctx.fillStyle = c.surface;
        ctx.strokeStyle = tone;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(node[0], node[1], 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.arc(node[0], node[1], 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. Concentric brass rings, timing hands, fine marks, and live connection pins.
      ctx.save();
      ctx.translate(knot[0], knot[1]);
      ctx.rotate(g * Math.PI * 2);
      ctx.translate(-knot[0], -knot[1]);
      ctx.globalAlpha = 1;
      const glow = 0.72 + 0.18 * Math.sin(T * 0.8);
      ctx.shadowColor = c.amber;
      ctx.shadowBlur = shadowBlur(11);
      for (const [ring, color, lineWidth] of [
        [radius, c.bronze, 1.5],
        [radius * 0.76, c.amber, 1],
        [radius * 0.48, c.bronze, 0.8],
      ] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.globalAlpha = 0.5 + glow * 0.4;
        ctx.beginPath();
        ctx.arc(knot[0], knot[1], ring, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.shadowBlur = 0;
      for (let i = 0; i < 48; i++) {
        const angle = (i / 48) * Math.PI * 2;
        const major = i % 4 === 0;
        const inner = radius * (major ? 0.79 : 0.85);
        ctx.strokeStyle = major ? c.amber : c.bronze;
        ctx.globalAlpha = major ? 0.94 : 0.6;
        ctx.lineWidth = major ? 1.1 : 0.65;
        ctx.beginPath();
        ctx.moveTo(knot[0] + Math.cos(angle) * inner, knot[1] + Math.sin(angle) * inner);
        ctx.lineTo(knot[0] + Math.cos(angle) * radius * 0.96, knot[1] + Math.sin(angle) * radius * 0.96);
        ctx.stroke();
      }

      const pins = [0, 5, 1, 7, 3, 0, 4, 5];
      for (let i = 0; i < pins.length; i++) {
        const angle = (i / pins.length) * Math.PI * 2 - Math.PI / 2;
        const x = knot[0] + Math.cos(angle) * radius * 0.9;
        const y = knot[1] + Math.sin(angle) * radius * 0.9;
        ctx.fillStyle = c.tones[pins[i]];
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = shadowBlur(10);
        ctx.globalAlpha = 0.8 + 0.2 * glow;
        ctx.beginPath();
        ctx.arc(x, y, i % 2 ? 2.2 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = c.surface;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], radius * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c.amber;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], radius * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      const hand = (angle: number, length: number, color: string, width: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.shadowColor = color;
        ctx.shadowBlur = shadowBlur(4);
        ctx.beginPath();
        ctx.moveTo(knot[0], knot[1]);
        ctx.lineTo(knot[0] + Math.cos(angle) * length, knot[1] + Math.sin(angle) * length);
        ctx.stroke();
      };
      hand(-Math.PI / 2, radius * 0.24, c.amber, 1.8);
      hand(-Math.PI / 2 + 1.2, radius * 0.17, c.tones[5], 1.2);
      ctx.shadowColor = c.core;
      ctx.shadowBlur = shadowBlur(9);
      ctx.fillStyle = c.core;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      ctx.shadowBlur = 0;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (const { fragment, x, y } of notePositions) {
        const tone = c.tones[fragment.tone];
        // A soft halo of the page color quiets the threads behind the card before its solid face is drawn.
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = c.ground;
        ctx.shadowColor = c.ground;
        ctx.shadowBlur = 16 * dpr;
        ctx.beginPath();
        ctx.roundRect(x - 5, y - 5, noteWidth + 10, noteHeight + 10, 10);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.roundRect(x, y, noteWidth, noteHeight, 6);
        ctx.fillStyle = c.surface;
        ctx.globalAlpha = 1;
        ctx.fill();
        ctx.strokeStyle = tone;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.arc(x + 13, y + noteHeight * 0.31, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 ${compact ? 10 : 11}px ${c.font}`;
        ctx.fillStyle = c.ink;
        ctx.fillText(fragment.speaker, x + 21, y + noteHeight * 0.31);
        ctx.font = `500 ${compact ? 12 : 15}px ${c.font}`;
        ctx.fillText(fragment.text, x + 10, y + noteHeight * 0.69, noteWidth - 20);
      }

      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      if (!told && g > 0.985) {
        told = true;
        woven.current?.();
      }
    };

    const resize = () => {
      const box = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, box.width);
      h = Math.max(1, box.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
      draw();
    };

    const loop = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      T += dt;
      draw();
      raf = requestAnimationFrame(loop);
    };
    const start = () => { if (!raf && visible && !still?.matches && !document.hidden) { last = 0; raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else stop(); });
    io.observe(canvas);
    const mo = new MutationObserver(() => { c = palette(); if (!raf) draw(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    const onMotion = () => {
      if (still?.matches) { stop(); T = Math.max(T, 99); draw(); } else start();
    };
    still?.addEventListener("change", onMotion);
    document.fonts?.ready.then(() => { c = palette(); if (!raf) draw(); });

    resize();
    start();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      still?.removeEventListener("change", onMotion);
    };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
