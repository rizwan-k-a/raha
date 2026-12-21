import { useEffect, useRef } from "react";

/**
 * The first-screen loom. It opens on the problem: one patient's record as many timelines that
 * disagree, branch and break. Then the gold loom pulls every thread through its knot, and they
 * leave it as one thread: one record, every fact with its two clocks. Illustrative note fragments
 * flow along the colored threads. Decorative only; with reduced motion it draws the woven state once.
 */

const THREADS = 26;
const K = 48; // samples per thread; the knot of the loom is sample K / 2
const HALF = K / 2;
const CHAOS = 2.4; // seconds of disorder before the loom starts to pull
const WEAVE = 2.8; // seconds from the first thread pulled in to the last
const STAGGER = 1.1; // spread of start times across threads
const GROW = 2.2; // seconds for the single thread to rise from the knot to the top
const TONES = ["red", "gold-bright", "river", "plum", "green", "stone"];
const FRAGMENTS = [
  { text: "Patient reports poor sleep.", tone: 2 },
  { text: "Clinician notes follow-up.", tone: 4 },
  { text: "Family notes low appetite.", tone: 3 },
  { text: "Medication added at 14:32.", tone: 5 },
];

type Pt = [number, number];
interface Thread { chaos: Pt[]; order: Pt[]; wob: number; fork: number; forkLen: number; forkDir: number; tone: number; start: number; dash: number[] }
interface RecordFragment { text: string; tone: number; thread: number }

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
    brand: get("--brand"),
    loom: get("--loom"),
    ground: get("--parchment"),
    tones: TONES.map((t) => get(`--${t}`)),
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
        const amp = w * (0.05 + r() * 0.17), freq = 1 + r() * 3, ph = r() * Math.PI * 2;
        const chaos: Pt[] = [];
        let drift = 0;
        for (let k = 0; k <= K; k++) {
          const u = k / K;
          drift += (r() - 0.5) * w * 0.04;
          chaos.push([x0 + (x1 - x0) * u + Math.sin(u * freq * Math.PI * 2 + ph) * amp + drift, h * (1.06 - u * 1.14)]);
        }
        return {
          chaos, order, wob: r() * Math.PI * 2,
          fork: r() < 0.45 ? Math.round(K * (0.2 + r() * 0.5)) : -1,
          forkLen: Math.round(K * (0.12 + r() * 0.22)),
          forkDir: r() < 0.5 ? -1 : 1,
          tone: i % TONES.length,
          start: r() * STAGGER,
          dash: [8 + r() * 30, 3 + r() * 10],
        };
      });
      fragments = FRAGMENTS.map((fragment, i) => ({
        ...fragment,
        thread: Math.round(i * (THREADS - 1) / (FRAGMENTS.length - 1)),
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
        const jit = (1 - e) * w * 0.012;
        for (let k = 0; k <= K; k++) {
          const a = th.chaos[k], b = th.order[k], at = i * N1 + k;
          const ax = jit ? a[0] + Math.sin(T * 7.3 + k * 0.9 + th.wob) * jit : a[0];
          const ay = jit ? a[1] + Math.cos(T * 5.1 + k * 0.7 + th.wob) * jit * 0.4 : a[1];
          px[at] = ax + (b[0] - ax) * e;
          py[at] = ay + (b[1] - ay) * e;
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

    const pointAt = (i: number, s: number): Pt => {
      const f = Math.min(K - 1e-6, Math.max(0, s * K)), k = f | 0, t = f - k, o = i * N1 + k;
      return [px[o] + (px[o + 1] - px[o]) * t, py[o] + (py[o + 1] - py[o]) * t];
    };

    const braidPoint = (strand: number, t: number): Pt => {
      const phase = strand < 0 ? 0 : (strand / TONES.length) * Math.PI * 2;
      const spread = (7 + 4 * Math.sin(t * Math.PI * 4)) * Math.min(1, t * 5);
      return [
        knot[0] + Math.sin(t * Math.PI * 6 + phase) * spread,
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
      ctx.globalAlpha = mess > 0.5 ? 0.18 + 0.22 * Math.abs(Math.sin(T * 13)) : 0.35 + 0.55 * g;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.lineTo(w, y0);
      ctx.stroke();
      ctx.setLineDash([]);

      // 2. Color-coded statements enter on separate, imperfect timelines.
      if (mess > 0.01) {
        ctx.lineWidth = 1.8;
        for (let i = 0; i < THREADS; i++) {
          const th = threads[i], e = ease[i];
          if (e >= 0.999) continue;
          const flick = 0.55 + 0.45 * Math.sin(T * (8 + (i % 5)) + th.wob);
          ctx.strokeStyle = c.tones[th.tone];
          ctx.globalAlpha = (1 - e) * 0.9 * flick;
          ctx.setLineDash(e < 0.5 ? th.dash : []);
          strokeThread(i, 0, K);
          const len = th.fork < 0 ? 0 : Math.round(th.forkLen * (1 - e));
          if (len > 1) {
            const o = i * N1;
            ctx.beginPath();
            ctx.moveTo(px[o + th.fork], py[o + th.fork]);
            for (let j = 1; j <= len && th.fork + j <= K; j++) {
              ctx.lineTo(px[o + th.fork + j] + th.forkDir * j * w * 0.02, py[o + th.fork + j] + j * h * 0.004);
            }
            ctx.globalAlpha *= 0.7;
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      // 3. Each source keeps its color as the lower threads are pinned into the loom.
      ctx.lineWidth = 1.35;
      for (let i = 0; i < THREADS; i++) {
        if (ease[i] <= 0.001) continue;
        ctx.strokeStyle = c.tones[threads[i].tone];
        ctx.globalAlpha = ease[i] * (0.2 + 0.12 * g);
        strokeThread(i, 0, HALF);
      }

      // 4. A tight, six-color braid leaves the shuttle as one joined record.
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
        trace(-1);
        ctx.stroke();
        for (let i = 0; i < TONES.length; i++) {
          ctx.strokeStyle = c.tones[i];
          ctx.globalAlpha = 0.96 * rise;
          ctx.lineWidth = 3.2;
          trace(i);
          ctx.stroke();
        }
      }

      // 5. Pins and the shuttle make the convergence point read as a real loom.
      const pulse = Math.sin(Math.PI * clamp01((T - CHAOS) / WEAVE));
      const radius = Math.max(26, Math.min(38, w * 0.045));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.loom;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], radius, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < TONES.length; i++) {
        const angle = (i / TONES.length) * Math.PI * 2 - Math.PI / 2;
        ctx.fillStyle = c.tones[i];
        ctx.beginPath();
        ctx.arc(knot[0] + Math.cos(angle) * radius, knot[1] + Math.sin(angle) * radius, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = c.loom;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], 3.5 + 3 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `500 ${Math.max(11, Math.min(12, w / 55))}px ${c.font}`;
      for (let i = 0; i < fragments.length; i++) {
        const fragment = fragments[i];
        const e = ease[fragment.thread];
        const labelWidth = Math.min(ctx.measureText(fragment.text).width, w * 0.46);
        const labelX = w * (i % 2 ? 0.75 : 0.25);
        const labelY = Math.min(h - (h < 500 ? 40 : 96), y0 + radius + 10 + Math.floor(i / 2) * 18);
        ctx.save();
        ctx.translate(labelX, labelY);
        ctx.globalAlpha = 0.92 - 0.08 * e;
        ctx.strokeStyle = c.ground;
        ctx.lineWidth = 3.5;
        ctx.strokeText(fragment.text, 0, 0, labelWidth);
        ctx.fillStyle = c.tones[fragment.tone];
        ctx.fillText(fragment.text, 0, 0, labelWidth);
        ctx.restore();
      }

      ctx.globalAlpha = 1;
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
