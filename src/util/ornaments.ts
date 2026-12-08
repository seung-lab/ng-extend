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
import {setNgeGlow, setNgeProps, type NgeGlow, type NgeProp, type NgePropMesh} from 'neuroglancer/perspective_view/nge_props';
import {mat4} from 'neuroglancer/util/geom';
import {cameraAxes} from './starship';
import {runParticleBurst} from './holo_trace';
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
  sky: {body: ['#ff9a3c', '#f58a2a', '#ffab52', '#ee7d1f'], trim: ['#fff3b0', '#ffe98a', '#fffbe0', '#ffdf6b'], metal: ['#e4572e', '#d9481f', '#ee6a3c', '#c93f18'], thread: '#e8c35a'},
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
  /** One face with its own place in the picture at each corner. */
  raw(a: V3, b: V3, c: V3, ua: number[], ub: number[], uc: number[], n: V3) {
    for (const [p, u] of [[a, ua], [b, ub], [c, uc]] as [V3, number[]][]) { this.P.push(...p); this.N.push(...n); this.U.push(u[0], u[1]); }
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

/** A sky lantern, the kind that floats (Ames 2026-12-08: "these aren't the kind of lanterns that float tho?"):
 *  a tall paper shade, wider at its closed top, open below round a small flame. Its top is at the origin. */
function skyLanternMesh(p: Palette): NgePropMesh {
  const b = new Builder();
  const S = 10, rings: [number, number][] = [[0.2, 0], [0.36, -0.14], [0.37, -0.42], [0.25, -0.92]];
  for (let i = 0; i < S; i++) {
    const a = i / S * TURN, c = (i + 1) / S * TURN;
    b.shade([0, 0.03, 0], at(rings[0][0], rings[0][1], a), at(rings[0][0], rings[0][1], c), BODY, [0, 1, 0]);
    for (let k = 0; k + 1 < rings.length; k++) {
      const u = at(rings[k][0], rings[k][1], a), v = at(rings[k][0], rings[k][1], c), x = at(rings[k + 1][0], rings[k + 1][1], c), y = at(rings[k + 1][0], rings[k + 1][1], a);
      b.quad(u, v, x, y, BODY, [u[0] + v[0], k === 0 ? 0.5 : 0, u[2] + v[2]]);
    }
    // the rim round the opening
    const u = at(0.255, -0.92, a), v = at(0.255, -0.92, c), x = at(0.255, -0.97, c), y = at(0.255, -0.97, a);
    b.quad(u, v, x, y, METAL, outward(u, v));
  }
  // the flame in the opening
  for (let i = 0; i < 5; i++) {
    const u = at(0.085, -0.93, i / 5 * TURN), v = at(0.085, -0.93, (i + 1) / 5 * TURN);
    b.shade(u, v, [0, -0.74, 0], TRIM, outward(u, v));
    b.shade(u, v, [0, -1, 0], TRIM, outward(u, v));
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
  /** A length of round cord bent in an arc, flat to the front: about `c`, from angle a0 to a1, measured from ex toward ey. */
  const arc = (c: V3, ex: V3, ey: V3, R: number, tube: number, a0: number, a1: number, M: number) => {
    const T = 5;
    const q = (i: number, j: number): V3 => {
      const a = a0 + (a1 - a0) * i / M, t = (j + 0.5) / T * TURN, r = R + tube * Math.cos(t), cs = Math.cos(a) * r, sn = Math.sin(a) * r;
      return [c[0] + ex[0] * cs + ey[0] * sn, c[1] + ex[1] * cs + ey[1] * sn, c[2] + tube * Math.sin(t)];
    };
    for (let i = 0; i < M; i++) for (let j = 0; j < T; j++) {
      const a = a0 + (a1 - a0) * (i + 0.5) / M, t = (j + 1) / T * TURN, k = Math.cos(t);
      b.quad(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1), BODY,
        [(ex[0] * Math.cos(a) + ey[0] * Math.sin(a)) * k, (ex[1] * Math.cos(a) + ey[1] * Math.sin(a)) * k, Math.sin(t)]);
    }
  };
  const U: V3 = [h, h, 0], W: V3 = [-h, h, 0], neg = (v: V3): V3 => [-v[0], -v[1], -v[2]];
  const O: V3 = [0, cy, 0];
  // the loop it hangs by, on the top corner, and the thread to it
  const topY = cy + D + 0.05;
  arc([0, topY, 0], [1, 0, 0], [0, 1, 0], 0.05, 0.014, 0, TURN, 10);
  box([0, (topY + 0.05) / 2, 0], [0, -(topY + 0.05) / 2, 0], [0.011, 0, 0], [0, 0, 0.011], THREAD);
  // The woven diamond (Ames 2026-12-08: "this one doesn't look like a knot"): thin cords with gaps between
  // them, each going over one and under the next, and at every edge two cords turn back into one another in an ear.
  const N = 6, gap = side / N, w = gap * 0.27, t = 0.015, lift = 0.014;
  const o = (i: number) => (i - (N - 1) / 2) * gap;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const z = ((i + j) % 2 ? 1 : -1) * lift;
    // cord i along U crossing cord j along W, and the other way about
    box(add(add(add(O, W, o(i)), U, o(j)), [0, 0, 1], z), [U[0] * gap * 0.52, U[1] * gap * 0.52, 0], [W[0] * w, W[1] * w, 0], [0, 0, t], BODY);
    box(add(add(add(O, U, o(i)), W, o(j)), [0, 0, 1], -z), [W[0] * gap * 0.52, W[1] * gap * 0.52, 0], [U[0] * w, U[1] * w, 0], [0, 0, t], BODY);
  }
  for (let i = 0; i < N; i += 2) {
    const mid = (o(i) + o(i + 1)) / 2;
    for (const [along, across] of [[U, W], [neg(U), W], [W, U], [neg(W), U]] as [V3, V3][])
      arc(add(add(O, along, side / 2), across, mid), along, across, gap / 2, w * 0.9, -Math.PI / 2, Math.PI / 2, 6);
  }
  // a long ear at each side corner
  for (const sx of [-1, 1]) arc([sx * (D + 0.055), cy, 0], [1, 0, 0], [0, 1, 0], 0.05, 0.014, 0, TURN, 10);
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

/** A string of firecrackers (toknow's list; Ames 2026-12-08: "firecrackers def"): small red
 *  tubes with gold ends, wound down a cord. A click sets it off (pop below). */
function crackersMesh(p: Palette): NgePropMesh {
  const b = new Builder();
  const sub = (a: V3, c: V3): V3 => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
  /** A tube from a to c, its ends closed. */
  const tube = (a: V3, c: V3, r: number, sides: number, group: number) => {
    const d = sub(c, a), l = Math.hypot(d[0], d[1], d[2]), z: V3 = [d[0] / l, d[1] / l, d[2] / l];
    const h: V3 = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let x: V3 = [h[1] * z[2] - h[2] * z[1], h[2] * z[0] - h[0] * z[2], h[0] * z[1] - h[1] * z[0]];
    const xl = Math.hypot(x[0], x[1], x[2]); x = [x[0] / xl, x[1] / xl, x[2] / xl];
    const y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const ring = (o: V3, i: number): V3 => { const t = i / sides * TURN, cs = Math.cos(t) * r, sn = Math.sin(t) * r; return [o[0] + x[0] * cs + y[0] * sn, o[1] + x[1] * cs + y[1] * sn, o[2] + x[2] * cs + y[2] * sn]; };
    for (let i = 0; i < sides; i++) {
      const u = ring(a, i), v = ring(a, i + 1), w = ring(c, i + 1), q = ring(c, i);
      const out: V3 = [u[0] + v[0] - 2 * a[0], u[1] + v[1] - 2 * a[1], u[2] + v[2] - 2 * a[2]];
      b.quad(u, v, w, q, group, out);
      b.shade(a, u, v, group, [-z[0], -z[1], -z[2]]);
      b.shade(c, q, w, group, z);
    }
  };
  tube([0, 0, 0], [0, -0.93, 0], 0.011, 3, THREAD);
  const N = 15;
  for (let k = 0; k < N; k++) {
    const a = k * 2.4, y = -0.1 - k * 0.052, out = 0.72, down = -0.7, L = 0.17;
    const d: V3 = [Math.cos(a) * out, down, Math.sin(a) * out];
    const from: V3 = [d[0] * 0.02, y, d[2] * 0.02], pt = (s: number): V3 => [from[0] + d[0] * L * s, from[1] + d[1] * L * s, from[2] + d[2] * L * s];
    tube(pt(0), pt(0.14), 0.031, 6, TRIM);
    tube(pt(0.14), pt(0.86), 0.029, 6, BODY);
    tube(pt(0.86), pt(1), 0.031, 6, TRIM);
  }
  // a big one at the end
  tube([0, -0.86, 0], [0, -0.89, 0], 0.045, 6, TRIM);
  tube([0, -0.89, 0], [0, -0.985, 0], 0.042, 6, BODY);
  tube([0, -0.985, 0], [0, -1, 0], 0.045, 6, TRIM);
  return b.mesh(strip(p));
}

/** The character Fu, good fortune, in gold on a diamond of red paper (toknow's list;
 *  Ames 2026-12-08: "Fu"), hung upright. It reads the right way from both sides. */
function fuMesh(): NgePropMesh {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, S, S);
  g.fillStyle = '#d81c26'; g.fillRect(9, 9, S - 18, S - 18);
  g.strokeStyle = '#f7d264'; g.lineWidth = 3; g.strokeRect(21, 21, S - 42, S - 42);
  // the paper's top corner is the picture's top left corner: the character is drawn turned to stand upright on it
  g.translate(S / 2, S / 2); g.rotate(-Math.PI / 4);
  g.fillStyle = '#ffdf7a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = "700 138px 'KaiTi', 'STKaiti', 'Kaiti SC', 'BiauKai', 'Noto Serif CJK SC', 'Songti SC', 'SimSun', serif";
  g.fillText('\u798f', 0, 6);
  const b = new Builder();
  const cy = -0.45, D = 0.3, T: V3 = [0, cy + D, 0], R: V3 = [D, cy, 0], B: V3 = [0, cy - D, 0], L: V3 = [-D, cy, 0];
  const back = (v: V3): V3 => [v[0], v[1], -0.006];
  b.raw(T, B, R, [0, 0], [1, 1], [1, 0], [0, 0, 1]); b.raw(T, L, B, [0, 0], [0, 1], [1, 1], [0, 0, 1]);
  b.raw(back(T), back(R), back(B), [0, 0], [0, 1], [1, 1], [0, 0, -1]); b.raw(back(T), back(B), back(L), [0, 0], [1, 1], [1, 0], [0, 0, -1]);
  // the thread above and a tassel below, in the picture's gold and red
  const GOLD_UV = [0.012, 0.5], RED_UV = [0.055, 0.5];
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * TURN, e = (i + 1) / 3 * TURN, n = outward(at(1, 0, a), at(1, 0, e));
    const l = Math.hypot(n[0], n[2]), nn: V3 = [n[0] / l, 0, n[2] / l];
    b.raw(at(0.011, 0, a), at(0.011, cy + D, e), at(0.011, 0, e), GOLD_UV, GOLD_UV, GOLD_UV, nn);
    b.raw(at(0.011, 0, a), at(0.011, cy + D, a), at(0.011, cy + D, e), GOLD_UV, GOLD_UV, GOLD_UV, nn);
  }
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TURN, e = (i + 1) / 6 * TURN, n = outward(at(1, 0, a), at(1, 0, e));
    const l = Math.hypot(n[0], n[2]), nn: V3 = [n[0] / l, 0, n[2] / l];
    const top = cy - D + 0.01, band = top - 0.05;
    b.raw(at(0.03, top, a), at(0.03, band, e), at(0.03, top, e), GOLD_UV, GOLD_UV, GOLD_UV, nn);
    b.raw(at(0.03, top, a), at(0.03, band, a), at(0.03, band, e), GOLD_UV, GOLD_UV, GOLD_UV, nn);
    b.raw(at(0.03, band, a), at(0.065, -1, e + 0.26), at(0.03, band, e), RED_UV, RED_UV, RED_UV, nn);
    b.raw(at(0.03, band, a), at(0.065, -1, a + 0.26), at(0.065, -1, e + 0.26), RED_UV, RED_UV, RED_UV, nn);
  }
  return b.mesh(c);
}

/** A red envelope (toknow's list; Ames 2026-12-08: "red envelope with a greeting and a Year of the Goat
 *  Achievement"): red paper with a gold flap and the character Fu on its seal. A click opens it (openEnvelope). */
function envelopeMesh(): NgePropMesh {
  const W = 192, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, W, H);
  const red = g.createLinearGradient(0, 0, W, H); red.addColorStop(0, '#e8242c'); red.addColorStop(1, '#c4121c');
  g.fillStyle = red; g.fillRect(6, 6, W - 12, H - 12);
  // the flap: a shallow curve from the top corners, edged in gold
  g.beginPath(); g.moveTo(6, 6); g.lineTo(W - 6, 6); g.quadraticCurveTo(W / 2, 150, 6, 6); g.closePath();
  g.fillStyle = '#d81c26'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#f7d264'; g.stroke();
  // the seal, with Fu on it
  g.beginPath(); g.arc(W / 2, 82, 30, 0, TURN); g.fillStyle = '#f7d264'; g.fill();
  g.fillStyle = '#c4121c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = "700 40px 'KaiTi', 'STKaiti', 'Kaiti SC', 'BiauKai', 'Noto Serif CJK SC', 'Songti SC', 'SimSun', serif";
  g.fillText('\u798f', W / 2, 85);
  g.strokeStyle = 'rgba(247, 210, 100, 0.55)'; g.lineWidth = 2; g.strokeRect(18, 170, W - 36, 62);
  const b = new Builder();
  const top = -0.3, bot = -0.98, hw = 0.255;
  const TL: V3 = [-hw, top, 0], TR: V3 = [hw, top, 0], BR: V3 = [hw, bot, 0], BL: V3 = [-hw, bot, 0];
  const back = (v: V3): V3 => [v[0], v[1], -0.012];
  b.raw(TL, BR, TR, [0, 0], [1, 1], [1, 0], [0, 0, 1]); b.raw(TL, BL, BR, [0, 0], [0, 1], [1, 1], [0, 0, 1]);
  b.raw(back(TL), back(TR), back(BR), [1, 0], [0, 0], [0, 1], [0, 0, -1]); b.raw(back(TL), back(BR), back(BL), [1, 0], [0, 1], [1, 1], [0, 0, -1]);
  const GOLD_UV = [0.012, 0.5];
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * TURN, e = (i + 1) / 3 * TURN, n = outward(at(1, 0, a), at(1, 0, e));
    const l = Math.hypot(n[0], n[2]), nn: V3 = [n[0] / l, 0, n[2] / l];
    b.raw(at(0.011, 0, a), at(0.011, top, e), at(0.011, 0, e), GOLD_UV, GOLD_UV, GOLD_UV, nn);
    b.raw(at(0.011, 0, a), at(0.011, top, a), at(0.011, top, e), GOLD_UV, GOLD_UV, GOLD_UV, nn);
  }
  return b.mesh(c);
}

/** The red envelope opened: a greeting, and how the Year of the Goat Achievement is earned. Opened by the
 *  player's own click, so it takes no turn in the popup queue; it fits any screen and closes on its button,
 *  a click outside it or Escape. */
function openEnvelope() {
  if (document.getElementById('nge-red-envelope')) return;
  if (!document.getElementById('nge-red-envelope-style')) {
    const st = document.createElement('style');
    st.id = 'nge-red-envelope-style';
    st.textContent = `#nge-red-envelope { position: fixed; inset: 0; z-index: 2147482500; display: flex; align-items: center; justify-content: center; padding: 16px; box-sizing: border-box;
  background: rgba(10, 2, 4, 0.55); animation: nge-re-in 260ms ease-out both; font: clamp(13px, 0.8vw, 56px)/1.45 'Inter', 'Roboto', sans-serif; }
#nge-red-envelope .nge-re-card { box-sizing: border-box; width: min(27em, 100%); max-height: 100%; overflow: auto; padding: 2em 2.2em 1.8em; border-radius: 0.8em; text-align: center; color: #fff3da;
  background: linear-gradient(160deg, #e4222b, #b80f1a); box-shadow: inset 0 0 0 2px rgba(255, 214, 120, 0.85), inset 0 0 0 0.5em #c8141f, inset 0 0 0 calc(0.5em + 1px) rgba(255, 214, 120, 0.5), 0 1em 3em rgba(0, 0, 0, 0.6), 0 0 4em rgba(255, 90, 50, 0.3);
  animation: nge-re-pop 420ms cubic-bezier(.2, 1.3, .4, 1) both; }
#nge-red-envelope .nge-re-zh { font: 700 3em/1.2 'KaiTi', 'STKaiti', 'Kaiti SC', 'BiauKai', 'Noto Serif CJK SC', 'Songti SC', 'SimSun', serif; color: #ffe08a; letter-spacing: 0.12em; text-shadow: 0 0 0.5em rgba(255, 200, 90, 0.5); }
#nge-red-envelope .nge-re-say { margin-top: 0.2em; font-size: 0.85em; color: #ffd98a; }
#nge-red-envelope h2 { margin: 0.9em 0 0.4em; font: 700 1.35em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.08em; text-transform: uppercase; color: #fff; }
#nge-red-envelope p { margin: 0.6em 0 0; }
#nge-red-envelope .nge-re-award { margin-top: 1.1em; padding: 0.8em 1em; border-radius: 0.6em; background: rgba(90, 0, 8, 0.4); box-shadow: inset 0 0 0 1px rgba(255, 214, 120, 0.55); color: #ffe9b8; }
#nge-red-envelope button { margin-top: 1.4em; padding: 0.6em 1.6em; border: 0; border-radius: 999px; cursor: pointer; font: 700 1em 'Inter', sans-serif; color: #7a0810; background: linear-gradient(#ffe08a, #f2c230); box-shadow: 0 0.2em 0.8em rgba(0, 0, 0, 0.35); }
#nge-red-envelope button:hover { filter: brightness(1.08); }
@keyframes nge-re-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes nge-re-pop { from { transform: scale(0.7) translateY(1em); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { #nge-red-envelope, #nge-red-envelope .nge-re-card { animation: none; } }
body.nge-calm #nge-red-envelope, body.nge-calm #nge-red-envelope .nge-re-card { animation: none; }`;
    document.head.appendChild(st);
  }
  const el = document.createElement('div');
  el.id = 'nge-red-envelope';
  el.className = 'ng-extend';
  el.innerHTML = `<div class="nge-re-card" role="dialog" aria-modal="true" aria-label="A red envelope for you">
<div class="nge-re-zh" lang="zh-Hans">\u65b0\u5e74\u5feb\u4e50</div>
<div class="nge-re-say">X\u012bnni\u00e1n ku\u00e0il\u00e8: Happy New Year</div>
<h2>Happy Year of the Goat</h2>
<p>A red envelope for you, with our thanks. May the new year bring you good fortune, good health and many happy hours among the neurons.</p>
<p class="nge-re-award">Play Pyr on New Year's Day, February 6, to earn the Year of the Goat Achievement.</p>
<button type="button">Thank you</button></div>`;
  const close = () => { el.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  el.addEventListener('pointerdown', e => { if (e.target === el) close(); });
  el.querySelector('button')!.addEventListener('click', close);
  document.addEventListener('keydown', key, true);
  document.body.appendChild(el);
  (el.querySelector('button') as HTMLElement).focus();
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
  /** Spring Festival: what hangs here ('' the rest of the year). */
  kind: '' | 'lantern' | 'knot' | 'crackers' | 'fu' | 'envelope';
  /** Firecrackers: when they were last set off. */
  poppedAt: number;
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
  if (festival) { meshes.lantern = lanternMesh(PALETTES.lantern); meshes.knot = knotMesh(PALETTES.lantern); meshes.crackers = crackersMesh(PALETTES.lantern); meshes.fu = fuMesh(); meshes.envelope = envelopeMesh(); }
  else for (const k of Object.keys(PALETTES)) if (k !== 'lantern') meshes[k] = k === 'snow' ? dropMesh(PALETTES[k]) : baubleMesh(PALETTES[k]);
  // a few knots, strings of firecrackers and Fu among the lanterns
  const kindOf = (i: number): Ornament['kind'] => !festival ? '' : i % 9 === 4 ? 'knot' : i % 9 === 8 ? 'crackers' : i % 9 === 1 ? 'fu' : i % 15 === 6 ? 'envelope' : 'lantern';
  const SIZE = {'': 1, lantern: 1.35, knot: 1.7, crackers: 2.3, fu: 1.6, envelope: 1.9};
  // The lowest first: the order they pop on.
  const order = [...t.hooks].sort((a, b) => b[1] - a[1]);
  list = order.map((hook, i) => ({
    // a hook's fourth number, where it has one, is its ornament's size as a share of the tree's (a small cell in the forest)
    hook, kind: kindOf(i), poppedAt: -1e9, yaw: Math.sin(i * 12.9898) * 0.7, size: (0.92 + 0.16 * ((i * 0.618) % 1)) * ((hook as number[])[3] ?? 1) * SIZE[kindOf(i)],
    swungAt: -1e9, push: 0, dir: 0, shakenAt: 0, note: NOTES[(i * 4) % NOTES.length],
    prop: festival
      ? {mesh: meshes[kindOf(i)], modelMat: mat4.create(), alpha: 1, dissolve: 0, seed: i * 0.17,
        glow: kindOf(i) === 'lantern' ? [0.42, 0.1, 0.05] : [0.2, 0.04, 0.03], rim: [0.6, 0.32, 0.12], shade: 1.1, gloss: kindOf(i) === 'fu' || kindOf(i) === 'envelope' ? 0.1 : 0.35} as NgeProp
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
  // Firecrackers set off: they fly apart, are gone a while, then come back out of sparks.
  if (o.kind === 'crackers') {
    const p = now - o.poppedAt;
    o.prop.shatter = p < BANG_MS ? 0.02 + 0.98 * p / BANG_MS : 0;
    if (p < BANG_MS) o.prop.alpha = Math.min(1, (BANG_MS - p) / 300);
    else if (p < BACK_MS) o.prop.alpha = 0;
    o.prop.dissolve = p >= BACK_MS && p < BACK_MS + 700 ? 1 - (p - BACK_MS) / 700 : 0;
  }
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
  // the sky lanterns: on their way up, or all out of sight
  if (releasedAt && now - releasedAt > RISE_MS + SKY_SPREAD_MS + 300) { releasedAt = 0; sky = []; skyGlow = null; setNgeProps([], SKY_GROUP); setNgeGlow(null, SKY_GLOW); }
  else if (releasedAt) skyPlace(now);
  if (popping || releasedAt || list.some(o => now - o.swungAt < SWING_MS + 100 || now - o.poppedAt < BACK_MS + 800)) raf = requestAnimationFrame(frame);
}
const run = () => { if (!raf && shown) raf = requestAnimationFrame(frame); };

/* ── Spring Festival: firecrackers and the lanterns let go ───────────────── */
const BANG_MS = 950, BACK_MS = 5200, RISE_MS = 15000, SKY_SPREAD_MS = 6500, SKY_GROUP = 'sky-lanterns';
let releasedAt = 0;
interface Sky { prop: NgeProp; from: V3; delay: number; size: number; sway: number }
let sky: Sky[] = [];
let skyMesh: NgePropMesh | null = null;
let skyGlow: NgeGlow | null = null;
const SKY_GLOW = 'sky-lanterns-glow';
/** Each sky lantern where it is now: rising from among the low branches, drifting, small in the distance at the end. */
function skyPlace(now: number) {
  if (!per || !tree) return;
  const cam = cameraAxes(per), flip = [1, -1, -1];
  if (skyGlow && cam) skyGlow.nmRight = [cam.right[0] / per[0], cam.right[1] / per[1], cam.right[2] / per[2]];
  for (const [n, s] of sky.entries()) {
    const u = Math.max(0, Math.min(1, (now - releasedAt - s.delay) / RISE_MS));
    const h = tree.ornamentNm * s.size * Math.min(1, u * 14);
    const m = s.prop.modelMat as unknown as Float32Array;
    m.fill(0);
    for (let a = 0; a < 3; a++) m[a * 4 + a] = flip[a] * h / per[a];
    m[12] = (s.from[0] + Math.sin(u * 7 + s.sway) * tree.ornamentNm * 3.5 * u) / per[0];
    m[13] = (s.from[1] - tree.viewNm * 1.02 * (0.4 * u + 0.6 * u * u)) / per[1];
    m[14] = s.from[2] / per[2]; m[15] = 1;
    s.prop.alpha = u <= 0 ? 0 : u > 0.85 ? Math.max(0, (1 - u) / 0.15) : 1;
    if (cam) s.prop.eye = [0, 1, 2].map(a => cam.toEye[a] * flip[a]) as V3;
    // its glow (Ames 2026-12-08: "they need to be glowing"): a warm heart at the flame and a wide soft light round the paper
    if (skyGlow) {
      const flick = 0.85 + 0.15 * Math.sin(now / 170 + s.sway * 5), a = s.prop.alpha * flick;
      skyGlow.positions.set([m[12], m[13] + h * 0.55 / per[1], m[14]], n * 6);
      skyGlow.positions.set([m[12], m[13] + h * 0.8 / per[1], m[14]], n * 6 + 3);
      skyGlow.colors.set([0.5 * a, 0.24 * a, 0.05 * a, 1], n * 8);
      skyGlow.colors.set([0.9 * a, 0.6 * a, 0.22 * a, 1], n * 8 + 4);
      skyGlow.sizesNm[n * 2] = h * 3.4; skyGlow.sizesNm[n * 2 + 1] = h * 0.9;
    }
  }
}
/** Are the lanterns on their way up? */
export const lanternsAway = () => releasedAt > 0;
/** The Lantern Festival's finale (Ames 2026-12-08: "finale yes!"): sky lanterns rise from among
 *  the low branches into the sky. The red lanterns stay hung: they are not the kind that floats.
 *  Calm screen: nothing moves. */
export function releaseLanterns(): boolean {
  if (!shown || releasedAt || calm() || !tree || !list.some(o => o.kind === 'lantern')) return false;
  const t = tree;
  skyMesh ??= skyLanternMesh(PALETTES.sky);
  const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  sky = Array.from({length: 30}, (_, i) => ({
    // from below the bottom of the screen (Ames 2026-12-08), anywhere across it: the view spins, so a disc round the cell
    from: [t.center[0] + Math.cos(rnd(i) * TURN) * Math.sqrt(rnd(i + 100)) * t.viewNm * 0.6, t.center[1] + t.viewNm * (0.46 + rnd(i + 50) * 0.05), t.center[2] + Math.sin(rnd(i) * TURN) * Math.sqrt(rnd(i + 100)) * t.viewNm * 0.6] as V3,
    delay: rnd(i + 150) * SKY_SPREAD_MS, size: 1.25 + rnd(i + 200) * 0.7, sway: rnd(i + 250) * TURN,
    prop: {mesh: skyMesh!, modelMat: mat4.create(), alpha: 0, dissolve: 0, seed: i * 0.13,
      glow: [0.5, 0.2, 0.03], rim: [1, 0.6, 0.2], shade: 0.95, gloss: 0.1} as NgeProp,
  }));
  skyGlow = {positions: new Float32Array(sky.length * 6), colors: new Float32Array(sky.length * 8), sizesNm: new Float32Array(sky.length * 2), count: sky.length * 2, nmRight: [1 / per![0], 0, 0]};
  releasedAt = performance.now();
  skyPlace(releasedAt);
  setNgeProps(sky.map(s => s.prop), SKY_GROUP);
  setNgeGlow(skyGlow, SKY_GLOW);
  [0, 2, 4, 5, 7].forEach((n, k) => setTimeout(() => chime(NOTES[n], 0.5), k * 260));
  run();
  return true;
}
/** A string of firecrackers going off: a run of short cracks. */
function crackle() {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx: AudioContext = ac ?? (ac = new AC());
    void ctx.resume?.();
    const len = Math.floor(ctx.sampleRate * 0.05), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    for (let k = 0; k < 14; k++) {
      const src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      src.buffer = buf; src.playbackRate.value = 0.7 + Math.random() * 0.9;
      f.type = 'highpass'; f.frequency.value = 900;
      g.gain.value = 0.05 + Math.random() * 0.05;
      src.connect(f).connect(g).connect(ctx.destination);
      src.start(ctx.currentTime + k * 0.06 + Math.random() * 0.04);
    }
  } catch { /* no sound */ }
}
/** Set off the string under the pointer: cracks, sparks in red and gold, and it flies apart. */
function pop(o: Ornament, x: number, y: number) {
  const now = performance.now();
  if (now - o.poppedAt < BACK_MS + 800) return;
  crackle();
  if (calm()) return;
  o.poppedAt = now;
  for (let k = 0; k < 7; k++) setTimeout(() => {
    try { runParticleBurst(x + (Math.random() - 0.5) * 50, y + (Math.random() - 0.3) * 90, k % 2 ? '255,90,60' : '255,205,90', 0.55 + Math.random() * 0.35); } catch { /* no sparks */ }
  }, k * 110);
  run();
}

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
  for (const o of list) { o.swungAt = -1e9; o.poppedAt = -1e9; }
  releasedAt = 0; sky = []; skyGlow = null;
  setNgeProps([], SKY_GROUP); setNgeGlow(null, SKY_GLOW);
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
  if (o?.kind === 'crackers') { pop(o, e.clientX, e.clientY); return; }
  if (o?.kind === 'envelope') { ring(d.hit); openEnvelope(); return; }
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
