<script setup lang="ts">
/**
 * Lightning for a finished Glia Quest (Ames 2026-12-20: "trigger lightning
 * bolts and fireworks and nurro flying across the screen as well"). Branching
 * bolts come down around the banner, drawn on a canvas under it. The sky only
 * glows softly, and bolts land well under three a second, so nothing strobes;
 * players who ask for reduced motion get none.
 */
import { onUnmounted, ref } from 'vue';

const cv = ref<HTMLCanvasElement | null>(null);
const on = ref(false);
type P = { x: number; y: number };
interface Bolt { at: number; paths: { pts: P[]; w: number }[]; hue: string; end: P }
const HUES = ['120, 210, 255', '176, 150, 255', '90, 240, 255', '255, 214, 110'];
const LIFE = 620;
let raf = 0;

/** A jagged line between two points: the middle is pushed aside, again and again. */
function jag(a: P, b: P, rough: number): P[] {
  let pts = [a, b];
  for (let r = rough; r > 3; r *= 0.52) {
    const next: P[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], d = (Math.random() - 0.5) * r, len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      next.push({ x: (p.x + q.x) / 2 - (q.y - p.y) / len * d, y: (p.y + q.y) / 2 + (q.x - p.x) / len * d }, q);
    }
    pts = next;
  }
  return pts;
}
function bolt(at: number, from: P, to: P, hue: string): Bolt {
  const main = jag(from, to, Math.hypot(to.x - from.x, to.y - from.y) * 0.28);
  const paths = [{ pts: main, w: 3.4 }];
  for (let k = 0; k < 5; k++) {
    const s = main[Math.floor(main.length * (0.15 + Math.random() * 0.6))], side = Math.random() < 0.5 ? -1 : 1, l = 70 + Math.random() * 170;
    paths.push({ pts: jag(s, { x: s.x + side * l * 0.8, y: s.y + l }, l * 0.3), w: 1.4 });
  }
  return { at, paths, hue, end: to };
}
/** Find Path's lightning across the whole sky (Ames 2026-12-20: "we want the
 *  trace path LIGHTNING across the sky"; src/find_path_status.ts startLoader):
 *  violet explorers wander from the green dot to the pink one, then the first
 *  route there strikes white, surges with sparks and turns green. */
interface Trace { at: number; s: P; t: P; walks: P[][]; won: P[] }
const SEARCH = 1000, HIT = 240, HOLD = 1150, TEND = 1700;
function trace(at: number, y: number, W: number, H: number, back: boolean): Trace {
  const s = { x: back ? W - 26 : 26, y: H * y }, t = { x: back ? 26 : W - 26, y: H * y + (Math.random() - 0.5) * 90 };
  const step = W / 78, band = Math.min(150, H * 0.15);
  const walks = Array.from({ length: 8 }, () => {
    const pts = [s]; let { x, y: py } = s, a = Math.atan2(t.y - py, t.x - x) + (Math.random() - 0.5) * 2.2;
    for (let i = 0; i < 400 && Math.hypot(t.x - x, t.y - py) > step * 1.5; i++) {
      const to = Math.atan2(t.y - py, t.x - x); let d = to - a; d = Math.atan2(Math.sin(d), Math.cos(d));
      a += d * 0.16 + (Math.random() - 0.5) * 1.5;
      x += Math.cos(a) * step; py += Math.sin(a) * step;
      if (Math.abs(py - s.y) > band) { a = -a * 0.8; py = s.y + Math.sign(py - s.y) * band * (0.9 + Math.random() * 0.1); }
      pts.push({ x, y: py });
    }
    return pts;
  }).sort((p, q) => p.length - q.length);
  return { at, s, t, walks, won: [...walks[0], t] };
}
function drawTrace(g: CanvasRenderingContext2D, tr: Trace, a: number) {
  const path = (pts: P[], n: number, j = 0) => { const p = new Path2D(); for (let i = 0; i < n; i++) { const x = pts[i].x + (j ? (Math.random() - 0.5) * j : 0), y = pts[i].y + (j ? (Math.random() - 0.5) * j : 0); if (i) p.lineTo(x, y); else p.moveTo(x, y); } return p; };
  const dot = (p: P, c: string, r: number) => { g.fillStyle = c; g.shadowColor = c; g.shadowBlur = 22; g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0; };
  g.lineCap = g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
  const k = Math.min(1, a / SEARCH), b = a - SEARCH, fade = b > HOLD ? Math.max(0, 1 - (b - HOLD) / (TEND - HOLD)) : 1;
  const ghosts = b < 0 ? 1 : Math.max(0, 1 - b / 420);
  if (ghosts > 0) for (const w of tr.walks) {
    const n = Math.max(2, Math.min(w.length, Math.floor(tr.walks[0].length * k)));
    g.strokeStyle = `rgba(200, 164, 255, ${0.16 * ghosts})`; g.lineWidth = 7; const p = path(w, n); g.stroke(p);
    g.strokeStyle = `rgba(200, 164, 255, ${0.7 * ghosts})`; g.lineWidth = 1.6; g.stroke(p);
  }
  if (b >= 0) {
    const n = Math.max(2, Math.floor(tr.won.length * Math.min(1, b / HIT))), c = Math.max(0, Math.min(1, (b - HIT) / 450));
    const rgb = `${Math.round(235 - 111 * c)}, ${Math.round(220 + 35 * c)}, ${Math.round(255 - 77 * c)}`, p = path(tr.won, n);
    for (const [w, o] of [[26, 0.1], [12, 0.28], [4.5, 1]]) { g.lineWidth = w; g.strokeStyle = `rgba(${rgb}, ${o * fade})`; g.stroke(p); }
    g.lineWidth = 1.6; g.strokeStyle = `rgba(255, 255, 255, ${fade})`; g.stroke(p);
    if (b > HIT && b < HOLD) {
      g.lineWidth = 2; g.strokeStyle = `rgba(${rgb}, 0.6)`; g.stroke(path(tr.won, n, 22));
      g.lineWidth = 1.2; g.strokeStyle = `rgba(${rgb}, 0.4)`; g.stroke(path(tr.won, n, 40));
      g.lineWidth = 1.8; g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      for (let i = 0; i < 12; i++) { const q = tr.won[Math.floor(Math.random() * tr.won.length)], r = Math.random() * 6.283, l = 14 + Math.random() * 34; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x + Math.cos(r) * l, q.y + Math.sin(r) * l); g.stroke(); }
    }
    if (b > HIT) { const r = Math.min(1, (b - HIT) / 600); g.strokeStyle = `rgba(124, 255, 178, ${(1 - r) * 0.9})`; g.lineWidth = 3; g.beginPath(); g.arc(tr.t.x, tr.t.y, 10 + r * 90, 0, 6.283); g.stroke(); }
  }
  if (fade > 0.05) { dot(tr.s, '#7cffb2', 7 * fade); dot(tr.t, b > HIT ? '#7cffb2' : '#ff8fcf', 8 * fade); }
  g.globalCompositeOperation = 'source-over';
}
/** Strike around the screen, first on both sides of the banner. */
function storm() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  cancelAnimationFrame(raf);
  on.value = true;
  requestAnimationFrame(() => {
    const c = cv.value, g = c?.getContext('2d');
    if (!c || !g) { on.value = false; return; }
    const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const X = [0.14, 0.86, 0.3, 0.72, 0.08, 0.93, 0.22, 0.8, 0.12, 0.88], T = [500, 1700, 2400, 3100, 4600, 5200, 6000, 7300, 7900, 8500];
    const bolts = T.map((t, i) => bolt(t, { x: W * X[i] + (Math.random() - 0.5) * 80, y: -10 }, { x: W * X[i] + (Math.random() - 0.5) * 160, y: H * (0.62 + Math.random() * 0.3) }, HUES[i % HUES.length]));
    const traces = [trace(150, 0.6, W, H, false), trace(3000, 0.14, W, H, true), trace(5600, 0.78, W, H, false)];
    const t0 = performance.now();
    const frame = (now: number) => {
      const t = now - t0;
      g.clearRect(0, 0, W, H);
      for (const tr of traces) if (t >= tr.at && t < tr.at + SEARCH + TEND) drawTrace(g, tr, t - tr.at);
      for (const b of bolts) {
        const a = t - b.at;
        if (a < 0 || a > LIFE) continue;
        // Down in 90 ms, a short second glow, then it fades.
        const grow = Math.min(1, a / 90), light = a < 90 ? 1 : Math.max(0, 1 - (a - 90) / (LIFE - 90)) * (a > 170 && a < 230 ? 0.55 : 1);
        g.fillStyle = `rgba(${b.hue}, ${(0.09 * light).toFixed(3)})`; g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'lighter'; g.lineCap = g.lineJoin = 'round';
        for (const p of b.paths) {
          const n = Math.max(2, Math.ceil(p.pts.length * grow));
          const line = new Path2D(); line.moveTo(p.pts[0].x, p.pts[0].y);
          for (let i = 1; i < n; i++) line.lineTo(p.pts[i].x, p.pts[i].y);
          for (const [w, o, col] of [[p.w * 7, 0.12, b.hue], [p.w * 3, 0.35, b.hue], [p.w, 1, '255, 255, 255']] as [number, number, string][]) {
            g.lineWidth = w; g.strokeStyle = `rgba(${col}, ${(o * light).toFixed(3)})`; g.stroke(line);
          }
        }
        if (grow === 1) {
          const r = 60 + a * 0.12, s = g.createRadialGradient(b.end.x, b.end.y, 0, b.end.x, b.end.y, r);
          s.addColorStop(0, `rgba(255, 255, 255, ${(0.75 * light).toFixed(3)})`); s.addColorStop(0.3, `rgba(${b.hue}, ${(0.45 * light).toFixed(3)})`); s.addColorStop(1, `rgba(${b.hue}, 0)`);
          g.fillStyle = s; g.fillRect(b.end.x - r, b.end.y - r, r * 2, r * 2);
        }
        g.globalCompositeOperation = 'source-over';
      }
      if (t < T[T.length - 1] + LIFE) raf = requestAnimationFrame(frame); else on.value = false;
    };
    raf = requestAnimationFrame(frame);
  });
}
onUnmounted(() => cancelAnimationFrame(raf));
defineExpose({ storm });
</script>

<template><canvas v-if="on" ref="cv" class="nge-storm" aria-hidden="true" /></template>

<style scoped>
.nge-storm { position: fixed; inset: 0; width: 100vw; height: 100vh; z-index: 10580; pointer-events: none; }
</style>
