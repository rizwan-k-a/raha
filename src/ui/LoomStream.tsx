import { useEffect, useRef } from "react";

/**
 * The first-screen loom. It opens on the problem: one patient's record as many timelines that
 * disagree, branch and break. Then the gold loom pulls every thread through its knot, and they
 * leave it as one thread: one record, every fact with its two clocks. Characters of the record
 * then flow along that thread. Decorative only; with reduced motion it draws the woven state once.
 *
 * Original canvas stand-in for React Bits Pro "ASCII Stream". With a licence key the Pro
 * component can replace it: npx shadcn@latest add @reactbits-starter/ascii-stream-tw
 */

const GLYPHS = "0123456789ABCDEF+=:/·<>*#RAHPQ".split("");
const CLASH = "!?×≠#%".split("");
const THREADS = 26;
const K = 48; // samples per thread; the knot of the loom is sample K / 2
const HALF = K / 2;
const CHAOS = 2.4; // seconds of disorder before the loom starts to pull
const WEAVE = 2.8; // seconds from the first thread pulled in to the last
const STAGGER = 1.1; // spread of start times across threads
const GROW = 2.2; // seconds for the single thread to rise from the knot to the top
const TONES = ["red", "gold-bright", "river", "plum", "red", "stone"];

type Pt = [number, number];
interface Thread { chaos: Pt[]; order: Pt[]; wob: number; fork: number; forkLen: number; forkDir: number; tone: number; start: number; dash: number[] }
interface Glyph { i: number; s: number; v: number; ch: string; flip: number; clash: boolean; side: number }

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
  const get = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return {
    brand: get("--brand", "#B8CF5A"),
    loom: get("--loom", "#F2C14E"),
    red: get("--red", "#F0715F"),
    tones: TONES.map((t) => get(`--${t}`, "#F0715F")),
    font: get("--font-mono", "monospace"),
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
    let threads: Thread[] = [];
    let glyphs: Glyph[] = [];
    const N1 = K + 1;
    const px = new Float32Array(THREADS * N1);
    const py = new Float32Array(THREADS * N1);
    const ease = new Float32Array(THREADS);
    const rnd = seeded(29);

    const seed = () => {
      const r = seeded(7);
      y0 = h * 0.56;
      knot = [w * 0.5, y0];
      const crown: Pt = [w * 0.54, -h * 0.08];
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
          tone: (r() * TONES.length) | 0,
          start: r() * STAGGER,
          dash: [8 + r() * 30, 3 + r() * 10],
        };
      });
      const n = Math.round(Math.min(240, Math.max(40, (w * h) / 2600)));
      glyphs = Array.from({ length: n }, (_, i) => ({
        i: i % THREADS, s: rnd(), v: 0.035 + rnd() * 0.05, ch: GLYPHS[(rnd() * GLYPHS.length) | 0],
        flip: rnd() * 2, clash: rnd() < 0.35, side: (rnd() - 0.5) * 9,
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

    // A broken signal: shift a band or two of the picture sideways.
    const glitch = () => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      const bands = 1 + ((rnd() * 2) | 0);
      for (let b = 0; b < bands; b++) {
        const y = Math.floor(rnd() * canvas.height);
        const hh = Math.max(2, Math.floor((4 + rnd() * 16) * dpr));
        const dx = Math.round((rnd() < 0.5 ? -1 : 1) * (3 + rnd() * 12) * dpr);
        ctx.drawImage(canvas, 0, y, canvas.width, hh, dx, y, canvas.width, hh);
      }
      ctx.restore();
    };

    const draw = (dt: number) => {
      const g = place();
      const mess = 1 - g;
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // 1. The loom: a broken, flickering line while the record is in pieces, then a steady gold line.
      const line = ctx.createLinearGradient(0, 0, w, 0);
      line.addColorStop(0, "transparent");
      line.addColorStop(0.18, c.loom);
      line.addColorStop(0.82, c.loom);
      line.addColorStop(1, "transparent");
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(mess > 0.5 ? [5, 9] : []);
      ctx.globalAlpha = mess > 0.5 ? 0.18 + 0.22 * Math.abs(Math.sin(T * 13)) : 0.35 + 0.55 * g;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.lineTo(w, y0);
      ctx.stroke();
      ctx.setLineDash([]);

      // 2. The problem: timelines that branch, break and disagree.
      if (mess > 0.01) {
        ctx.lineWidth = 1.6;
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

      // 3. The answer: every thread is drawn into the knot ...
      ctx.strokeStyle = c.brand;
      ctx.lineWidth = 1;
      for (let i = 0; i < THREADS; i++) {
        if (ease[i] <= 0.001) continue;
        ctx.globalAlpha = ease[i] * 0.24;
        strokeThread(i, 0, HALF);
      }
      // ... and leaves it as one thread that rises to the top.
      const rise = smooth(clamp01((T - CHAOS - 0.5) / GROW));
      if (rise > 0) {
        const ord = threads[0].order;
        const end = HALF + rise * HALF;
        const top = Math.min(K, Math.floor(end));
        const trace = () => {
          ctx.beginPath();
          ctx.moveTo(ord[HALF][0], ord[HALF][1]);
          for (let k = HALF + 1; k <= top; k++) ctx.lineTo(ord[k][0], ord[k][1]);
          if (top < K) {
            const t = end - top;
            ctx.lineTo(ord[top][0] + (ord[top + 1][0] - ord[top][0]) * t, ord[top][1] + (ord[top + 1][1] - ord[top][1]) * t);
          }
        };
        ctx.strokeStyle = c.brand;
        ctx.globalAlpha = 0.1 * rise;
        ctx.lineWidth = 14 + 10 * g;
        trace();
        ctx.stroke();
        ctx.globalAlpha = 0.95 * rise;
        ctx.lineWidth = 1.5 + 5 * g;
        trace();
        ctx.stroke();
      }

      // 4. The knot pulses while it weaves.
      const pulse = Math.sin(Math.PI * clamp01((T - CHAOS) / WEAVE));
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.loom;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], 3.5 + 3 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // 5. Characters of the record: clashing while unwoven, a steady stream once woven.
      const reach = HALF + rise * HALF;
      ctx.font = `500 11px ${c.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const gl of glyphs) {
        const e = ease[gl.i];
        gl.flip -= dt;
        if (gl.flip < 0) {
          gl.flip = e < 0.5 ? 0.08 + rnd() * 0.3 : 0.6 + rnd() * 2.4;
          gl.ch = e < 0.5 && gl.clash ? CLASH[(rnd() * CLASH.length) | 0] : GLYPHS[(rnd() * GLYPHS.length) | 0];
        }
        gl.s += gl.v * dt * (0.25 + e);
        if (gl.s > 1) gl.s -= 1;
        const above = gl.s * K > HALF;
        if (e >= 0.5 && above && gl.s * K > reach) continue; // the thread has not risen this far yet
        const [x, y] = pointAt(gl.i, gl.s);
        const edge = Math.min(1, gl.s * 8, (1 - gl.s) * 8);
        if (e < 0.5) {
          ctx.globalAlpha = edge * (1 - e * 2) * (0.5 + 0.5 * Math.abs(Math.sin(T * 9 + gl.side)));
          ctx.fillStyle = gl.clash ? c.red : c.tones[threads[gl.i].tone];
          ctx.fillText(gl.ch, x, y);
        } else {
          ctx.globalAlpha = edge * (e - 0.5) * 2 * (above ? 0.9 : 0.4);
          ctx.fillStyle = c.brand;
          ctx.fillText(gl.ch, above ? x + gl.side : x, y);
        }
      }

      // 6. A broken signal while the record is in pieces.
      if (mess > 0.6 && dt > 0 && rnd() < 0.2) glitch();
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
      draw(0);
    };

    const loop = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      T += dt;
      draw(dt);
      raf = requestAnimationFrame(loop);
    };
    const start = () => { if (!raf && visible && !still?.matches && !document.hidden) { last = 0; raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else stop(); });
    io.observe(canvas);
    const mo = new MutationObserver(() => { c = palette(); if (!raf) draw(0); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    const onMotion = () => {
      if (still?.matches) { stop(); T = Math.max(T, 99); draw(0); } else start();
    };
    still?.addEventListener("change", onMotion);
    document.fonts?.ready.then(() => { c = palette(); if (!raf) draw(0); });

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
