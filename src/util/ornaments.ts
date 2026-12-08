/**
 * Ornaments on the lit neuron (Ames 2026-12-01: "go, start on the baubles").
 * Round baubles with a gold zigzag and drop ornaments with a snowflake, after
 * her two pictures, and her icicles hang from the undersides of the branches.
 * The baubles and drops are small faceted models made here; the icicle is her
 * model (static/holidays/icicle.glb, under 200 KB). They are drawn in the 3D scene
 * (perspective_view/nge_props.ts), so branches hide what is behind them.
 *
 * They pop on one by one from the bottom up once the string of lights has
 * lit: one clock drives them all, as in a build animation. A plain click on
 * one (no drag, no key held) sets it swinging and rings it, and any ornament
 * close by stirs too. Clicks still reach the viewer: nothing is swallowed.
 *
 * neuron_lights.ts says when they show. Nothing is redrawn on a timer; frames
 * are asked for only while they pop on or swing. Calm screen and reduced
 * motion: they are simply there, and a click only rings.
 */
import {setNgeProps, type NgeProp, type NgePropMesh} from 'neuroglancer/perspective_view/nge_props';
import {mat4} from 'neuroglancer/util/geom';
import {cameraAxes} from './starship';
import {loadGlbModel} from './glb';
import type {HolidayTree} from './holiday_trees';
import {springFestival} from './season';

type V3 = [number, number, number];
const GROUP = 'ornaments';
const POP_MS = 420;
const POP_ALL_MS = 2400;
const popEvery = () => Math.min(110, POP_ALL_MS / Math.max(1, list.length));
/** A swing: its size at the start, its period and how long it takes to die away. */
const SWING = 0.62, PERIOD_S = 1.15, FADE_S = 1.5, SWING_MS = 7000;
const STIR_NM = 34000;

const calm = () => document.body.classList.contains('nge-calm') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ── the models ──────────────────────────────────────────────────────────
   Flat faces, each one color from a small strip. y up, the hook at the
   origin, the body below it; 1 unit is the whole ornament. */
interface Palette { body: string[]; trim: string[]; metal: string[]; thread: string }
const GOLD = ['#f7c331', '#eeb120', '#ffd451', '#d99a12'];
const SILVER = ['#c9cee0', '#b1b8ce', '#e2e6f2', '#9aa2bb'];
const PALETTES: Record<string, Palette> = {
  emerald: {body: ['#0f8f3a', '#0c7a31', '#17a648', '#0a6a2a'], trim: GOLD, metal: GOLD, thread: '#e8c35a'},
  ruby: {body: ['#d81f36', '#bd172d', '#ee3a4d', '#a31026'], trim: GOLD, metal: GOLD, thread: '#e8c35a'},
  violet: {body: ['#7a36d8', '#6929c0', '#9150ee', '#5a1fa8'], trim: GOLD, metal: GOLD, thread: '#e8c35a'},
  lantern: {body: ['#e8242c', '#d0161f', '#f4403f', '#bd0f1a'], trim: GOLD, metal: GOLD, thread: '#e8c35a'},
  snow: {body: ['#12a6f5', '#0b8fe0', '#31bdff', '#0a7ccb'], trim: ['#ffffff', '#f1f8ff', '#ffffff', '#e6f2ff'], metal: SILVER, thread: '#dfe6f5'},
};
/** Slots in the color strip: four body, four trim, four metal, the thread. */
const BODY = 0, TRIM = 4, METAL = 8, THREAD = 12, SLOTS = 13;

function strip(p: Palette): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SLOTS * 8; c.height = 8;
  const g = c.getContext('2d')!;
  [...p.body, ...p.trim, ...p.metal, p.thread].forEach((color, i) => { g.fillStyle = color; g.fillRect(i * 8, 0, 8, 8); });
  return c;
}

class Builder {
  P: number[] = []; N: number[] = []; U: number[] = [];
  private k = 7;
  /** One face; `out` points to its outside. */
  tri(a: V3, b: V3, c: V3, slot: number, out: V3) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-9) return;
    n = n.map(x => x / l);
    // Wound counterclockwise as seen from outside, whatever order it came in.
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) { [b, c] = [c, b]; n = n.map(x => -x); }
    for (const p of [a, b, c]) { this.P.push(...p); this.N.push(n[0], n[1], n[2]); this.U.push((slot + 0.5) / SLOTS, 0.5); }
  }
  /** A face in one of a group's four shades, in an uneven order. */
  shade(a: V3, b: V3, c: V3, group: number, out: V3) {
    this.k = (Math.imul(this.k, 1103515245) + 12345) & 0x7fffffff;
    this.tri(a, b, c, group + ((this.k >> 12) & 3), out);
  }
  quad(a: V3, b: V3, c: V3, d: V3, group: number, out: V3) { this.shade(a, b, c, group, out); this.shade(a, c, d, group, out); }
  mesh(image: TexImageSource): NgePropMesh {
    const n = this.P.length / 3, indices = new Uint32Array(n);
    for (let i = 0; i < n; i++) indices[i] = i;
    return {key: {}, positions: Float32Array.from(this.P), normals: Float32Array.from(this.N), uvs: Float32Array.from(this.U), indices, image};
  }
}

const TURN = Math.PI * 2;
const at = (r: number, y: number, a: number): V3 => [r * Math.cos(a), y, r * Math.sin(a)];
const outward = (...ps: V3[]): V3 => [ps.reduce((s, p) => s + p[0], 0), 0, ps.reduce((s, p) => s + p[2], 0)];

/** The thread from the branch, the ring and the cap: `capTop` is the cap's
 *  shoulder, `foot` where its points end on the body. */
function hanger(b: Builder, capTop: number, foot: number, rTop: number, rFoot: number, points: number) {
  const R = 0.012, ringR = 0.062, ringY = capTop + ringR * 0.85;
  for (let i = 0; i < 3; i++) {
    const a = i * TURN / 3, c = a + TURN / 3;
    const p = [at(R, 0, a), at(R, 0, c), at(R, ringY + ringR * 0.8, c), at(R, ringY + ringR * 0.8, a)];
    b.tri(p[0], p[1], p[2], THREAD, outward(p[0], p[1]));
    b.tri(p[0], p[2], p[3], THREAD, outward(p[0], p[1]));
  }
  // the ring, facing +z
  const M = 9, T = 4, tube = 0.019;
  const ring = (i: number, j: number): V3 => {
    const a = i / M * TURN, t = (j + 0.5) / T * TURN, r = ringR + tube * Math.cos(t);
    return [r * Math.cos(a), ringY + r * Math.sin(a), tube * Math.sin(t)];
  };
  for (let i = 0; i < M; i++) for (let j = 0; j < T; j++) {
    const a = (i + 0.5) / M * TURN, t = (j + 1) / T * TURN;
    b.quad(ring(i, j), ring(i + 1, j), ring(i + 1, j + 1), ring(i, j + 1), METAL, [Math.cos(t) * Math.cos(a), Math.cos(t) * Math.sin(a), Math.sin(t)]);
  }
  // the cap: a flat top, sides, and a pointed hem
  const n = points * 2;
  const hem = (k: number) => at(rFoot, foot + (k % 2 ? 0.032 : -0.012), k / n * TURN);
  for (let i = 0; i < n; i++) {
    const p = at(rTop, capTop, i / n * TURN), q = at(rTop, capTop, (i + 1) / n * TURN);
    b.shade([0, capTop, 0], p, q, METAL, [0, 1, 0]);
    b.quad(p, q, hem(i + 1), hem(i), METAL, outward(p, q));
  }
}

function baubleMesh(p: Palette): NgePropMesh {
  const b = new Builder();
  const R = 0.31, cy = -1 + R;                       // the ball's bottom at -1
  hanger(b, cy + R * 1.34, cy + R * 0.9, 0.105, 0.145, 6);
  // the ball: an icosahedron split, its faces left flat
  const t = (1 + Math.sqrt(5)) / 2;
  const base: V3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const unit = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const mid = (u: V3, v: V3) => unit([u[0] + v[0], u[1] + v[1], u[2] + v[2]]);
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    .map(f => f.map(i => unit(base[i])))
    .flatMap(([u, v, w]) => { const x = mid(u, v), y = mid(v, w), z = mid(w, u); return [[u, x, z], [x, v, y], [z, y, w], [x, y, z]]; });
  for (const f of faces) {
    const [u, v, w] = f.map(q => [q[0] * R, cy + q[1] * R, q[2] * R] as V3);
    b.shade(u, v, w, BODY, [f[0][0] + f[1][0] + f[2][0], f[0][1] + f[1][1] + f[2][1], f[0][2] + f[1][2] + f[2][2]]);
  }
  // the gold zigzag round its middle, with a ridge along it
  const Z = 20, H = 0.062, W = 0.04;
  const on = (i: number, dy: number, lift: number): V3 => {
    const y = (i % 2 ? 1 : -1) * H * 0.55 - 0.02 + dy;
    return at(Math.sqrt(R * R - y * y) * lift, cy + y, i / Z * TURN);
  };
  for (let i = 0; i < Z; i++) {
    const out = outward(on(i, 0, 1), on(i + 1, 0, 1));
    b.quad(on(i, W, 1.005), on(i + 1, W, 1.005), on(i + 1, 0, 1.075), on(i, 0, 1.075), TRIM, out);
    b.quad(on(i, 0, 1.075), on(i + 1, 0, 1.075), on(i + 1, -W, 1.005), on(i, -W, 1.005), TRIM, out);
  }
  return b.mesh(strip(p));
}

function dropMesh(p: Palette): NgePropMesh {
  const b = new Builder();
  hanger(b, -0.2, -0.33, 0.085, 0.125, 5);
  // rings from the shoulder down, each turned half a side from the last, then the point
  const rings: [number, number][] = [[0.1, -0.3], [0.225, -0.46], [0.255, -0.6], [0.16, -0.8]];
  const S = 8;
  const v = (k: number, i: number) => at(rings[k][0], rings[k][1], (i + (k % 2) * 0.5) / S * TURN);
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < S; i++) {
    // the next ring's corner between this ring's i and i + 1
    const j = k % 2 ? i + 1 : i;
    const a = v(k, i), c = v(k, i + 1), d = v(k + 1, j), e = v(k + 1, j + 1);
    b.shade(a, c, d, BODY, outward(a, c, d));
    b.shade(c, d, e, BODY, outward(c, d, e));
  }
  for (let i = 0; i < S; i++) b.shade(v(3, i), v(3, i + 1), [0, -1, 0], BODY, outward(v(3, i), v(3, i + 1)));
  // a snowflake on each of its four sides, following the surface
  const radius = (y: number) => {
    for (let k = 0; k + 1 < rings.length; k++) {
      const [r0, y0] = rings[k], [r1, y1] = rings[k + 1];
      if (y <= y0 && y >= y1) return r0 + (r1 - r0) * (y - y0) / (y1 - y0);
    }
    return rings[0][0];
  };
  for (let side = 0; side < 4; side++) {
    const cs = Math.cos(side * TURN / 4), sn = Math.sin(side * TURN / 4);
    const q = (x: number, dy: number): V3 => {
      const y = dy - 0.56, r = radius(y) + 0.008, z = Math.sqrt(Math.max(0, r * r - x * x));
      return [x * cs + z * sn, y, z * cs - x * sn];
    };
    const bar = (x0: number, y0: number, x1: number, y1: number, w: number) => {
      const l = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / l * w, ny = (x1 - x0) / l * w;
      // in short pieces, so it bends with the surface
      const n = Math.max(1, Math.ceil(l / 0.025));
      for (let i = 0; i < n; i++) {
        const t = i / n, u = (i + 1) / n;
        const ax = x0 + (x1 - x0) * t, ay = y0 + (y1 - y0) * t, bx = x0 + (x1 - x0) * u, by = y0 + (y1 - y0) * u;
        b.quad(q(ax + nx, ay + ny), q(bx + nx, by + ny), q(bx - nx, by - ny), q(ax - nx, ay - ny), TRIM, [sn, 0, cs]);
      }
    };
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + Math.PI / 6, L = 0.115, ux = Math.cos(a), uy = Math.sin(a);
      bar(0, 0, ux * L, uy * L, 0.0115);
      for (const f of [0.5, 0.78]) for (const d of [0.95, -0.95]) {
        const len = f < 0.6 ? 0.045 : 0.03;
        bar(ux * L * f, uy * L * f, ux * L * f + Math.cos(a + d) * len, uy * L * f + Math.sin(a + d) * len, 0.009);
      }
    }
  }
  return b.mesh(strip(p));
}

/** A red lantern for Spring Festival (toknow's idea, 2026-12-08): a round red
 *  body with gold ribs, a gold cap above and below, and a tassel. */
function lanternMesh(p: Palette): NgePropMesh {
  const b = new Builder();
  hanger(b, -0.2, -0.275, 0.1, 0.125, 6);
  const cy = -0.52, RX = 0.3, RY = 0.27, S = 12, K = 6, open = 0.42;
  const on = (k: number, a: number, lift = 1): V3 => {
    const phi = open + (Math.PI - 2 * open) * k / K;
    return [RX * lift * Math.sin(phi) * Math.cos(a), cy + RY * Math.cos(phi), RX * lift * Math.sin(phi) * Math.sin(a)];
  };
  const from = (...ps: V3[]): V3 => [ps.reduce((s, q) => s + q[0], 0), ps.reduce((s, q) => s + q[1] - cy, 0) * 0.6, ps.reduce((s, q) => s + q[2], 0)];
  for (let k = 0; k < K; k++) for (let i = 0; i < S; i++) {
    const a = i / S * TURN, c = (i + 1) / S * TURN;
    const q = [on(k, a), on(k, c), on(k + 1, c), on(k + 1, a)];
    b.quad(q[0], q[1], q[2], q[3], BODY, from(...q));
    // a gold rib down each corner, standing a little proud
    const w = 0.04, r = [on(k, a - w, 1.035), on(k, a + w, 1.035), on(k + 1, a + w, 1.035), on(k + 1, a - w, 1.035)];
    b.quad(r[0], r[1], r[2], r[3], TRIM, from(...r));
  }
  // the foot: a gold band, closed below
  const top = cy - RY * Math.cos(open) + 0.012, foot = top - 0.065, rf = 0.115, n = 10;
  for (let i = 0; i < n; i++) {
    const u = at(rf, top, i / n * TURN), v = at(rf, top, (i + 1) / n * TURN), x = at(rf, foot, (i + 1) / n * TURN), y = at(rf, foot, i / n * TURN);
    b.quad(u, v, x, y, METAL, outward(u, v));
    b.shade([0, foot, 0], y, x, METAL, [0, -1, 0]);
  }
  // the tassel: a gold knot, then red threads spreading to the bottom
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TURN, c = (i + 1) / 6 * TURN;
    const u = at(0.035, foot, a), v = at(0.035, foot, c), x = at(0.035, foot - 0.045, c), y = at(0.035, foot - 0.045, a);
    b.quad(u, v, x, y, TRIM, outward(u, v));
    const e = at(0.07, -1, c + 0.26), f = at(0.07, -1, a + 0.26);
    b.quad(y, x, e, f, BODY, outward(y, x));
    b.shade([0, -1, 0], f, e, BODY, [0, -1, 0]);
  }
  return b.mesh(strip(p));
}

/** A Chinese knot (Ames 2026-12-08: "we need a couple chinese knots too"; toknow's
 *  list): red cords woven into a diamond, a loop at its top and sides, a gold
 *  bead and a long tassel. Flat, as the real ones are. */
function knotMesh(p: Palette): NgePropMesh {
  const b = new Builder();
  const cy = -0.38, D = 0.24, side = D * Math.SQRT2, h = Math.SQRT1_2;
  const add = (a: V3, c: V3, k = 1): V3 => [a[0] + c[0] * k, a[1] + c[1] * k, a[2] + c[2] * k];
  /** A bar: its middle, and half of its length, width and depth as arrows. */
  const box = (c: V3, l: V3, w: V3, t: V3, group: number) => {
    for (const [n, u, v] of [[l, w, t], [w, t, l], [t, l, w]] as [V3, V3, V3][]) for (const sgn of [1, -1]) {
      const m = add(c, n, sgn);
      b.quad(add(add(m, u), v), add(add(m, u, -1), v), add(add(m, u, -1), v, -1), add(add(m, u), v, -1), group, [n[0] * sgn, n[1] * sgn, n[2] * sgn]);
    }
  };
  /** A loop of cord facing the front. */
  const loop = (cx: number, y: number, R: number, tube: number, group: number) => {
    const M = 8, T = 4;
    const q = (i: number, j: number): V3 => {
      const a = i / M * TURN, t = (j + 0.5) / T * TURN, r = R + tube * Math.cos(t);
      return [cx + r * Math.cos(a), y + r * Math.sin(a), tube * Math.sin(t)];
    };
    for (let i = 0; i < M; i++) for (let j = 0; j < T; j++) {
      const a = (i + 0.5) / M * TURN, t = (j + 1) / T * TURN;
      b.quad(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1), group, [Math.cos(t) * Math.cos(a), Math.cos(t) * Math.sin(a), Math.sin(t)]);
    }
  };
  // the thread down to the top loop
  box([0, (cy + D + 0.09) / 2, 0], [0, -(cy + D + 0.09) / 2, 0], [0.011, 0, 0], [0, 0, 0.011], THREAD);
  loop(0, cy + D + 0.045, 0.048, 0.017, BODY);
  // the woven diamond: four cords each way, one set a little in front of the other
  const N = 4, gap = side / N, w = gap * 0.44, t = 0.03;
  for (let i = 0; i < N; i++) {
    const o = (i - (N - 1) / 2) * gap;
    box([-o * h, cy + o * h, 0.012], [h * side / 2, h * side / 2, 0], [-h * w, h * w, 0], [0, 0, t], BODY);
    box([o * h, cy + o * h, -0.012], [-h * side / 2, h * side / 2, 0], [h * w, h * w, 0], [0, 0, t], BODY);
  }
  // a loop at each side corner, and two small ones on each lower edge
  for (const sx of [-1, 1]) {
    loop(sx * (D + 0.04), cy, 0.046, 0.016, BODY);
    loop(sx * (D * 0.5 + 0.045), cy - D * 0.5 - 0.045, 0.034, 0.013, BODY);
    loop(sx * (D * 0.5 + 0.045), cy + D * 0.5 + 0.045, 0.034, 0.013, BODY);
  }
  // the gold bead under it
  const by = cy - D - 0.05, r = 0.05;
  const tips: V3[] = [[0, by + r, 0], [0, by - r, 0]];
  for (let i = 0; i < 6; i++) {
    const u = at(r, by, i / 6 * TURN), v = at(r, by, (i + 1) / 6 * TURN);
    for (const tip of tips) b.shade(u, v, tip, METAL, [u[0] + v[0], tip[1] - by, u[2] + v[2]]);
  }
  // the tassel: a gold band, then red threads spreading to the bottom
  const top = by - r, band = top - 0.04;
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TURN, c = (i + 1) / 6 * TURN;
    const u = at(0.034, top, a), v = at(0.034, top, c), x = at(0.034, band, c), y = at(0.034, band, a);
    b.quad(u, v, x, y, TRIM, outward(u, v));
    const e = at(0.075, -1, c + 0.26), f = at(0.075, -1, a + 0.26);
    b.quad(y, x, e, f, BODY, outward(y, x));
    b.shade([0, -1, 0], f, e, BODY, [0, -1, 0]);
  }
  return b.mesh(strip(p));
}

/* ── hanging them ───────────────────────────────────────────────────────── */
interface Ornament {
  /** nm */
  hook: V3;
  prop: NgeProp;
  yaw: number;
  size: number;
  /** When it last was set swinging, how hard, and which way (about y). */
  swungAt: number;
  push: number;
  dir: number;
  note: number;
  /** When its snow was shaken off, or 0. */
  shakenAt: number;
}
let viewer: any = null;
let list: Ornament[] = [];
let per: V3 | null = null;
let shown = false;
let popAt = 0;
let raf = 0;

const KINDS = ['emerald', 'ruby', 'icicle', 'violet', 'snow', 'ruby', 'icicle', 'emerald', 'snow'];
// C major pentatonic, two octaves: any two rung together sound well.
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1567.98];

let tree: HolidayTree | null = null;
let icicle: Promise<NgePropMesh> | null = null;
let builtHooks: unknown = null;
function build(t: HolidayTree) {
  // The forest hangs one cell's ornaments or every cell's: the same tree, other hooks
  // (Ames 2026-12-06: "rogue floating ornaments" round a cell looked at alone).
  if (tree === t && builtHooks === t.hooks) return;
  tree = t; builtHooks = t.hooks;
  const meshes: Record<string, NgePropMesh> = {};
  // Spring Festival: every hook holds a red lantern, lit from inside.
  const festival = springFestival();
  if (festival) { meshes.lantern = lanternMesh(PALETTES.lantern); meshes.knot = knotMesh(PALETTES.lantern); }
  else for (const k of Object.keys(PALETTES)) if (k !== 'lantern') meshes[k] = k === 'snow' ? dropMesh(PALETTES[k]) : baubleMesh(PALETTES[k]);
  // a few knots among the lanterns
  const knot = (i: number) => festival && i % 9 === 4;
  // The lowest first: the order they pop on.
  const order = [...t.hooks].sort((a, b) => b[1] - a[1]);
  list = order.map((hook, i) => ({
    // a hook's fourth number, where it has one, is its ornament's size as a share of the tree's (a small cell in the forest)
    hook, yaw: Math.sin(i * 12.9898) * 0.7, size: (0.92 + 0.16 * ((i * 0.618) % 1)) * ((hook as number[])[3] ?? 1) * (festival ? (knot(i) ? 1.7 : 1.35) : 1),
    swungAt: -1e9, push: 0, dir: 0, shakenAt: 0, note: NOTES[(i * 4) % NOTES.length],
    prop: festival
      ? {mesh: knot(i) ? meshes.knot : meshes.lantern, modelMat: mat4.create(), alpha: 1, dissolve: 0, seed: i * 0.17,
        glow: knot(i) ? [0.2, 0.03, 0.03] : [0.42, 0.1, 0.05], rim: [0.6, 0.32, 0.12], shade: 1.1, gloss: 0.35} as NgeProp
      : {mesh: meshes[KINDS[i % KINDS.length]] ?? meshes.snow, modelMat: mat4.create(), alpha: 1, dissolve: 0, seed: i * 0.17,
        glow: [0.02, 0.02, 0.02], rim: [0.1, 0.1, 0.12], shade: 1.05, gloss: 0.9} as NgeProp,
  }));
  if (festival) return;
  // The icicles: a drop stands in for one until the model comes (it is asked
  // for as the string starts to light, so it is nearly always here first).
  icicle ??= loadGlbModel('holidays/icicle.glb').then(mesh => {
    // Hung by its ring: the top at the hook.
    for (let k = 1; k < mesh.positions.length; k += 3) mesh.positions[k] -= 0.5;
    return mesh;
  });
  icicle.then(mesh => {
    list.forEach((o, i) => {
      if (KINDS[i % KINDS.length] !== 'icicle') return;
      o.prop.mesh = mesh;
      o.prop.rim = [0.18, 0.3, 0.42];
    });
    try { viewer?.display?.scheduleRedraw(); } catch { /* fine */ }
  }, e => console.warn('[ornaments] the icicle could not be loaded:', e?.message));
}

/** Set one ornament where it is at this moment: popped on so far, swung so far. */
function place(o: Ornament, i: number, now: number, cam: ReturnType<typeof cameraAxes>) {
  if (!per) return;
  const t = Math.max(0, Math.min(1, (now - popAt - i * popEvery()) / POP_MS));
  // ease out with a little overshoot
  const pop = t <= 0 ? 0 : 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
  o.prop.alpha = t <= 0 ? 0 : 1;
  const ms = now - o.swungAt;
  const th = ms < SWING_MS ? o.push * SWING * Math.exp(-ms / 1000 / FADE_S) * Math.sin(ms / 1000 / PERIOD_S * TURN) : 0;
  // Model axes: x right, y up, z toward the front (the data's -z). Turned
  // about y, then swung about the hook, around a level axis.
  const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw);
  const ax = -Math.sin(o.dir), az = Math.cos(o.dir);
  const c = Math.cos(th), k = Math.sin(th), C = 1 - c;
  const R = [
    [c + ax * ax * C, -az * k, ax * az * C],
    [az * k, c, -ax * k],
    [ax * az * C, ax * k, c + az * az * C],
  ];
  const Y = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const M = R.map(r => [0, 1, 2].map(j => r[0] * Y[0][j] + r[1] * Y[1][j] + r[2] * Y[2][j]));
  const h = (tree?.ornamentNm ?? 10000) * o.size * pop;
  const flip = [1, -1, -1];
  const m = o.prop.modelMat as unknown as Float32Array;
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) m[col * 4 + row] = M[row][col] * flip[row] * h / per[row];
    m[col * 4 + 3] = 0;
  }
  m[12] = o.hook[0] / per[0]; m[13] = o.hook[1] / per[1]; m[14] = o.hook[2] / per[2]; m[15] = 1;
  if (cam) {
    const e = [0, 1, 2].map(a => cam.toEye[a] * flip[a]);
    o.prop.eye = [0, 1, 2].map(j => M[0][j] * e[0] + M[1][j] * e[1] + M[2][j] * e[2]) as V3;
  }
}

function placeAll(now = performance.now()) {
  const cam = per ? cameraAxes(per) : null;
  list.forEach((o, i) => place(o, i, now, cam));
}

function frame() {
  raf = 0;
  if (!shown) return;
  const now = performance.now();
  placeAll(now);
  try { viewer?.display?.scheduleRedraw(); } catch { /* fine */ }
  const popping = now < popAt + list.length * popEvery() + POP_MS;
  if (popping || list.some(o => now - o.swungAt < SWING_MS + 100)) raf = requestAnimationFrame(frame);
}
const run = () => { if (!raf && shown) raf = requestAnimationFrame(frame); };

/** Snow settles from the top down: how settled it is this far down (0 the top,
 *  1 the bottom) when it is `amount` settled in all. The mesh shader's own
 *  line (mesh/frontend.ts) is the same. */
export const localSnow = (amount: number, down: number) => Math.max(0, Math.min(1, amount * 1.8 - 0.8 * Math.max(0, Math.min(1, down))));

/** How settled the snow is, 0 to 1 (util/snow.ts). One just shaken starts bare. */
let snow = 0;
const RESETTLE_MS = 30_000;
let resettling: ReturnType<typeof setTimeout> | null = null;
export function setOrnamentSnow(amount: number) {
  snow = amount;
  const now = performance.now();
  let again = false;
  for (const o of list) {
    const back = o.shakenAt ? Math.min(1, (now - o.shakenAt) / RESETTLE_MS) : 1;
    if (back >= 1) o.shakenAt = 0; else again = true;
    o.prop.snow = localSnow(snow, tree ? (o.hook[1] - tree.top) / (tree.bottom - tree.top) : 0) * back;
  }
  // Coming back on the shaken ones, a step at a time.
  if (again && shown && !resettling) {
    resettling = setTimeout(() => {
      resettling = null;
      setOrnamentSnow(snow);
      try { viewer?.display?.scheduleRedraw(); } catch { /* fine */ }
    }, 400);
  }
}

/** The view turned: the light on them follows. */
export function aimOrnaments() { if (shown) placeAll(); }

/** Hang them, the first `delay` ms from now. */
export function showOrnaments(v: any, nmPer: V3, delay: number, t: HolidayTree) {
  if (shown) return;
  viewer = v;
  per = nmPer;
  build(t);
  shown = true;
  popAt = calm() ? -1e9 : performance.now() + delay;
  placeAll();
  setNgeProps(list.map(o => o.prop), GROUP);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointerup', onUp, true);
  (window as any).__ngeOrnaments = list.length;
  // for checks: where ornament i hangs, in the viewer's own units
  (window as any).__ngeOrnamentAt = (i: number) => list[i] && per ? list[i].hook.slice(0, 3).map((x, k) => x / per![k]) : null;
  run();
}

export function hideOrnaments() {
  if (!shown) return;
  shown = false;
  for (const o of list) o.swungAt = -1e9;
  setNgeProps([], GROUP);
  window.removeEventListener('pointerdown', onDown, true);
  window.removeEventListener('pointerup', onUp, true);
  (window as any).__ngeOrnaments = 0;
}

/** The view is spun hard: every ornament swings. No sound (Ames 2026-12-04:
 *  "I don't like the sound effects on the fly tree rotation"); one clicked still rings. */
let jostledAt = 0;
export function jostle(strength: number) {
  if (!shown || calm()) return;
  const now = performance.now();
  if (now - jostledAt < 650) return;
  jostledAt = now;
  const dir = Math.random() * TURN;
  list.forEach(o => {
    o.swungAt = now - Math.random() * 120; o.push = Math.min(1.1, strength) * (0.6 + 0.4 * Math.random()); o.dir = dir + (Math.random() - 0.5) * 0.8;
  });
  run();
}

/** The view is turned by hand: the ornaments swing a little, without a sound
 *  (Ames 2026-12-04: "make the ornaments swing a little when I rotate the
 *  cell"). One already swinging harder is left to it. */
let swayedAt = 0;
export function sway(strength: number) {
  if (!shown || calm()) return;
  const now = performance.now();
  if (now - swayedAt < 900) return;
  swayedAt = now;
  const dir = Math.random() * TURN;
  for (const o of list) {
    const ms = now - o.swungAt;
    if (ms < SWING_MS && o.push * Math.exp(-ms / 1000 / FADE_S) > strength) continue;
    o.swungAt = now - Math.random() * 150; o.push = strength * (0.7 + 0.3 * Math.random()); o.dir = dir + (Math.random() - 0.5) * 0.8;
  }
  run();
}

/* ── swinging and ringing ───────────────────────────────────────────────── */
/** A chime: a few partials of one note, dying away. Each a little different. */
let ac: AudioContext | null = null;
let voices = 0;
function chime(note: number, loud: number) {
  if (voices >= 6) return;
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx: AudioContext = ac ?? (ac = new AC());
    void ctx.resume?.();
    const t = ctx.currentTime, f = note * (1 + (Math.random() - 0.5) * 0.006);
    const out = ctx.createGain();
    out.gain.value = 0.09 * loud;
    out.connect(ctx.destination);
    voices++;
    let left = 3;
    [[1, 1, 1.5], [2.76, 0.4, 0.7], [5.4, 0.16, 0.35]].forEach(([mul, amp, len]) => {
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.frequency.value = f * mul;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + len);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + len + 0.02);
      osc.onended = () => { if (--left === 0) { voices--; out.disconnect(); } };
    });
  } catch { /* no sound */ }
}

/** Told where on the page a snowy one was shaken (snow.ts puffs there). */
let shaken: ((x: number, y: number, r: number) => void) | null = null;
export function onOrnamentShaken(f: typeof shaken) { shaken = f; }

let down: {x: number; y: number; hit: number} | null = null;
const plain = (e: PointerEvent) => e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;

/** Which ornament is under the pointer, the nearest to the eye. */
function under(e: PointerEvent): number {
  const target = e.target as HTMLElement | null;
  for (const panel of viewer?.display?.panels ?? []) {
    const el: HTMLElement | undefined = panel?.element, m = panel?.projectionParameters?.value?.viewProjectionMat;
    if (!m || !el || !target || !el.contains(target) || !el.classList.contains('nge-3d-panel')) continue;
    const rect = el.getBoundingClientRect();
    const project = (w: V3) => {
      const cw = m[3] * w[0] + m[7] * w[1] + m[11] * w[2] + m[15];
      if (cw <= 0) return null;
      return {
        x: rect.left + ((m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12]) / cw + 1) / 2 * rect.width,
        y: rect.top + (1 - (m[1] * w[0] + m[5] * w[1] + m[9] * w[2] + m[13]) / cw) / 2 * rect.height,
        z: (m[2] * w[0] + m[6] * w[1] + m[10] * w[2] + m[14]) / cw,
      };
    };
    let best = -1, bz = Infinity;
    list.forEach((o, i) => {
      if (o.prop.alpha <= 0) return;
      const mm = o.prop.modelMat as unknown as Float32Array;
      const point = (x: number, y: number): V3 => [0, 1, 2].map(k => mm[k] * x + mm[4 + k] * y + mm[12 + k]) as V3;
      const c = project(point(0, -0.66)), t = project(point(0, -0.33)), b = project(point(0, -0.99)), s = project(point(0.31, -0.66));
      if (!c || !t || !b || !s) return;
      const r = Math.max(9, Math.hypot(t.x - b.x, t.y - b.y) / 2, Math.hypot(s.x - c.x, s.y - c.y));
      if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < r && c.z < bz) { best = i; bz = c.z; }
    });
    return best;
  }
  return -1;
}

function onDown(e: PointerEvent) { down = plain(e) ? {x: e.clientX, y: e.clientY, hit: under(e)} : null; }
function onUp(e: PointerEvent) {
  const d = down;
  down = null;
  if (!d || d.hit < 0 || !plain(e) || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
  const o = list[d.hit];
  if ((o?.prop.snow ?? 0) > 0.25) {
    shaken?.(e.clientX, e.clientY, 16);
    if (!calm()) { o.shakenAt = performance.now(); setOrnamentSnow(snow); }
  }
  ring(d.hit);
}

function ring(i: number) {
  const o = list[i];
  if (!o || !per) return;
  chime(o.note, 1);
  if (calm()) return;
  o.swungAt = performance.now(); o.push = 1; o.dir = Math.random() * TURN;
  const a = o.hook;
  // One close by is knocked a moment later, away from this one.
  for (const q of list) {
    if (q === o) continue;
    const b = q.hook, d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d > STIR_NM) continue;
    setTimeout(() => {
      if (!shown || performance.now() - q.swungAt < 900) return;
      q.swungAt = performance.now(); q.push = 0.45 * (1 - d / STIR_NM) + 0.1;
      q.dir = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
      chime(q.note, 0.3);
      run();
    }, 140 + d / 160);
  }
  run();
}
