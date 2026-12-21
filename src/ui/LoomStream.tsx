import { useEffect, useRef } from "react";

/**
 * Loom stream: characters of the record flow along ribbons of light, from the roots,
 * through the as-of knot, up into the crown. Below the gold line a glyph is written down
 * (bright); above it the glyph is not yet known (dim). Decorative only.
 *
 * Original canvas stand-in for React Bits Pro "ASCII Stream". With a licence key the Pro
 * component can replace it: npx shadcn@latest add @reactbits-starter/ascii-stream-tw
 */

const GLYPHS = "0123456789ABCDEF+=:/·<>*#RAHPQ".split("");
const RIBBONS = 18;
const SAMPLES = 72;

type Pt = [number, number];
interface Ribbon { pts: Pt[]; acc: number[]; len: number; phase: number }
interface Glyph { r: number; s: number; v: number; ch: string; flip: number }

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

function buildRibbons(w: number, h: number, knot: Pt): Ribbon[] {
  const rnd = seeded(11);
  return Array.from({ length: RIBBONS }, (_, i) => {
    const f = i / (RIBBONS - 1);
    const root: Pt = [w * (-0.1 + f * 1.2), h * (1.04 + rnd() * 0.06)];
    const crown: Pt = [w * (0.5 + (f - 0.5) * (1.1 + rnd() * 0.5)), h * (-0.06 + rnd() * 0.3)];
    const lower = Array.from({ length: SAMPLES / 2 }, (_, k) => cubic(root, [root[0], h * 0.86], [knot[0] + (f - 0.5) * w * 0.1, knot[1] + h * 0.16], knot, k / (SAMPLES / 2)));
    const upper = Array.from({ length: SAMPLES / 2 + 1 }, (_, k) => cubic(knot, [knot[0] + (f - 0.5) * w * 0.08, knot[1] - h * 0.2], [crown[0], crown[1] + h * 0.24], crown, k / (SAMPLES / 2)));
    const pts = [...lower, ...upper];
    const acc = [0];
    for (let k = 1; k < pts.length; k++) acc.push(acc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    return { pts, acc, len: acc[acc.length - 1], phase: rnd() };
  });
}

function at(rb: Ribbon, s: number): Pt {
  const d = s * rb.len;
  let lo = 0, hi = rb.acc.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (rb.acc[mid] < d) lo = mid; else hi = mid; }
  const span = rb.acc[hi] - rb.acc[lo] || 1;
  const t = (d - rb.acc[lo]) / span;
  return [rb.pts[lo][0] + (rb.pts[hi][0] - rb.pts[lo][0]) * t, rb.pts[lo][1] + (rb.pts[hi][1] - rb.pts[lo][1]) * t];
}

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const get = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return { brand: get("--brand", "#B8CF5A"), loom: get("--loom", "#F2C14E"), ink: get("--ink-3", "#9AA694"), font: get("--font-mono", "monospace") };
}

export function LoomStream({ className, density = 1 }: { className?: string; density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let colours = palette();
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, visible = true;
    let knot: Pt = [0, 0];
    let ribbons: Ribbon[] = [];
    let glyphs: Glyph[] = [];
    const rnd = seeded(29);

    const seed = () => {
      knot = [w * 0.5, h * 0.6];
      ribbons = buildRibbons(w, h, knot);
      const n = Math.round(Math.min(520, (w * h) / 2200) * density);
      glyphs = Array.from({ length: n }, (_, i) => ({ r: i % RIBBONS, s: rnd(), v: 0.018 + rnd() * 0.03, ch: GLYPHS[(rnd() * GLYPHS.length) | 0], flip: rnd() * 2 }));
    };

    const resize = () => {
      const box = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, box.width); h = Math.max(1, box.height);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
      draw(0);
    };

    const draw = (dt: number) => {
      ctx.clearRect(0, 0, w, h);
      const line = knot[1];
      ctx.lineWidth = 1;
      for (const rb of ribbons) {
        ctx.beginPath();
        rb.pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.strokeStyle = colours.brand;
        ctx.globalAlpha = 0.1;
        ctx.stroke();
      }
      ctx.font = `500 11px ${colours.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const g of glyphs) {
        g.s += g.v * dt;
        if (g.s > 1) { g.s -= 1; g.ch = GLYPHS[(rnd() * GLYPHS.length) | 0]; }
        g.flip -= dt;
        if (g.flip < 0) { g.flip = 0.6 + rnd() * 2.4; g.ch = GLYPHS[(rnd() * GLYPHS.length) | 0]; }
        const [x, y] = at(ribbons[g.r], g.s);
        const edge = Math.min(1, g.s * 6, (1 - g.s) * 6);
        const written = y >= line;
        ctx.globalAlpha = edge * (written ? 0.85 : 0.32);
        ctx.fillStyle = written ? colours.brand : colours.ink;
        ctx.fillText(g.ch, x, y);
      }
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "transparent");
      grad.addColorStop(0.2, colours.loom);
      grad.addColorStop(0.8, colours.loom);
      grad.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = grad;
      ctx.fillRect(0, line - 0.75, w, 1.5);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colours.loom;
      ctx.beginPath();
      ctx.arc(knot[0], knot[1], 4, 0, Math.PI * 2);
      ctx.fill();
    };

    const loop = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      draw(dt);
      raf = requestAnimationFrame(loop);
    };
    const start = () => { if (!raf && visible && !still?.matches && !document.hidden) { last = 0; raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else stop(); });
    io.observe(canvas);
    const mo = new MutationObserver(() => { colours = palette(); if (!raf) draw(0); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    const onMotion = () => (still?.matches ? (stop(), draw(0)) : start());
    still?.addEventListener("change", onMotion);
    document.fonts?.ready.then(() => { colours = palette(); if (!raf) draw(0); });

    resize();
    start();
    return () => {
      stop();
      ro.disconnect(); io.disconnect(); mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      still?.removeEventListener("change", onMotion);
    };
  }, [density]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
