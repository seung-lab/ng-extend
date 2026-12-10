/**
 * Highlight's path along a cell, found from the cell's own 3D mesh, in the
 * browser (toknow, report 717: "offload the skeleton computation to players'
 * computers"). For datasets whose server can't trace (MEC). Nothing is sent
 * anywhere: the path is worked out here, used for the mark, and forgotten.
 *
 * The mesh's vertices are grouped into small cubes; two cubes are joined
 * where a triangle of the mesh crosses between them. The mesh comes in
 * pieces whose seams don't share vertices, and the cubes join them there.
 * The shortest way between the cubes nearest the two clicks runs along the
 * cell's surface, which the color reach covers.
 */
import { Uint64 } from 'neuroglancer/util/uint64';

/** Cube size: small enough that two branches touching side by side rarely
 *  share one, large enough to close the seams between mesh pieces. */
const BIN_NM = 400;
/** A click farther than this from any loaded mesh vertex is off the mesh. */
const NEAR_NM = 4000;

interface MeshGraph {
  /** Cube middles, x y z in nanometres. */
  pos: Float64Array;
  /** Neighbors of each cube, compressed: adj[start[i] .. start[i + 1]). */
  start: Int32Array;
  adj: Int32Array;
  pieces: number;
  loaded: number;
}

const cache = new Map<string, MeshGraph>();

/** The loaded mesh pieces of a cell, as vertex and index arrays. */
function meshPieces(root: string): { pieces: number; parts: { vp: Float32Array; ix: Uint16Array | Uint32Array; strips: boolean }[] } {
  const out = { pieces: 0, parts: [] as { vp: Float32Array; ix: Uint16Array | Uint32Array; strips: boolean }[] };
  const u = new Uint64();
  if (!u.tryParseString(root)) return out;
  const key = `${u.low},${u.high}`;
  for (const ml of (window as any).viewer?.layerManager?.managedLayers ?? []) {
    if (ml?.archived || ml?.layer?.type !== 'segmentation') continue;
    for (const rl of ml.layer.renderLayers ?? []) {
      const src = rl?.source;
      if (!src?.fragmentSource?.chunks || !src?.chunks || typeof src.getFragmentKey !== 'function') continue;
      const manifest = src.chunks.get(key);
      if (!manifest?.fragmentIds) continue;
      for (const fid of manifest.fragmentIds) {
        out.pieces++;
        const md = src.fragmentSource.chunks.get(src.getFragmentKey(key, fid).key)?.meshData;
        if (md?.vertexPositions instanceof Float32Array && md.indices) out.parts.push({ vp: md.vertexPositions, ix: md.indices, strips: !!md.strips });
      }
    }
  }
  return out;
}

/** Build the cube graph from vertex and index arrays (exported for tests). */
export function buildMeshGraph(parts: { vp: Float32Array; ix: Uint16Array | Uint32Array | number[]; strips?: boolean }[], binNm = BIN_NM): MeshGraph {
  const OFF = 1 << 17;
  const ids = new Map<number, number>();
  const sums: number[] = [];
  const counts: number[] = [];
  const edgeA: number[] = [], edgeB: number[] = [];
  for (const { vp, ix, strips } of parts) {
    const n = Math.floor(vp.length / 3);
    const node = new Int32Array(n);
    for (let v = 0; v < n; v++) {
      const x = vp[3 * v], y = vp[3 * v + 1], z = vp[3 * v + 2];
      const k = ((Math.floor(x / binNm) + OFF) * 2 ** 18 + (Math.floor(y / binNm) + OFF)) * 2 ** 18 + (Math.floor(z / binNm) + OFF);
      let id = ids.get(k);
      if (id === undefined) { id = counts.length; ids.set(k, id); counts.push(0); sums.push(0, 0, 0); }
      node[v] = id; counts[id]++; sums[3 * id] += x; sums[3 * id + 1] += y; sums[3 * id + 2] += z;
    }
    const link = (p: number, q: number) => { const a = node[p], b = node[q]; if (a !== b) { edgeA.push(a); edgeB.push(b); } };
    if (strips) {
      for (let t = 0; t + 2 < ix.length; t++) {
        const p = ix[t], q = ix[t + 1], r = ix[t + 2];
        if (p === q || q === r || p === r) continue;   // strip restart
        link(p, q); link(q, r); link(p, r);
      }
    } else {
      for (let t = 0; t + 2 < ix.length; t += 3) { link(ix[t], ix[t + 1]); link(ix[t + 1], ix[t + 2]); link(ix[t], ix[t + 2]); }
    }
  }
  const m = counts.length;
  const pos = new Float64Array(3 * m);
  for (let i = 0; i < m; i++) for (let d = 0; d < 3; d++) pos[3 * i + d] = sums[3 * i + d] / counts[i];
  // Neighbor lists, both ways, without repeats.
  const deg = new Int32Array(m + 1);
  for (let e = 0; e < edgeA.length; e++) { deg[edgeA[e]]++; deg[edgeB[e]]++; }
  const start = new Int32Array(m + 1);
  for (let i = 0; i < m; i++) start[i + 1] = start[i] + deg[i];
  const fill = start.slice(0, m);
  const raw = new Int32Array(start[m]);
  for (let e = 0; e < edgeA.length; e++) { raw[fill[edgeA[e]]++] = edgeB[e]; raw[fill[edgeB[e]]++] = edgeA[e]; }
  const outStart = new Int32Array(m + 1);
  const outAdj: number[] = [];
  for (let i = 0; i < m; i++) {
    const seen = new Set<number>();
    for (let j = start[i]; j < start[i + 1]; j++) if (!seen.has(raw[j])) { seen.add(raw[j]); outAdj.push(raw[j]); }
    outStart[i + 1] = outAdj.length;
  }
  return { pos, start: outStart, adj: Int32Array.from(outAdj), pieces: parts.length, loaded: parts.length };
}

function nearest(g: MeshGraph, p: number[]): { i: number; d: number } {
  let best = -1, bd = Infinity;
  for (let i = 0, n = g.pos.length / 3; i < n; i++) {
    const dx = g.pos[3 * i] - p[0], dy = g.pos[3 * i + 1] - p[1], dz = g.pos[3 * i + 2] - p[2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return { i: best, d: Math.sqrt(bd) };
}

/** Shortest way between two cubes (A*, straight-line distance as the guide). */
export function shortestPath(g: MeshGraph, from: number, to: number): number[] | null {
  const n = g.pos.length / 3;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const h = (i: number) => Math.hypot(g.pos[3 * i] - g.pos[3 * to], g.pos[3 * i + 1] - g.pos[3 * to + 1], g.pos[3 * i + 2] - g.pos[3 * to + 2]);
  // Binary heap of [f, node].
  const hf: number[] = [], hn: number[] = [];
  const push = (f: number, v: number) => {
    let k = hf.length; hf.push(f); hn.push(v);
    while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= hf[k]) break; [hf[p], hf[k]] = [hf[k], hf[p]]; [hn[p], hn[k]] = [hn[k], hn[p]]; k = p; }
  };
  const pop = (): number => {
    const top = hn[0]; const lf = hf.pop()!, ln = hn.pop()!;
    if (hf.length) {
      hf[0] = lf; hn[0] = ln; let k = 0;
      for (;;) { const l = 2 * k + 1, r = l + 1; let s = k;
        if (l < hf.length && hf[l] < hf[s]) s = l; if (r < hf.length && hf[r] < hf[s]) s = r;
        if (s === k) break; [hf[s], hf[k]] = [hf[k], hf[s]]; [hn[s], hn[k]] = [hn[k], hn[s]]; k = s; }
    }
    return top;
  };
  dist[from] = 0; push(h(from), from);
  while (hf.length) {
    const u = pop();
    if (done[u]) continue;
    if (u === to) break;
    done[u] = 1;
    for (let j = g.start[u]; j < g.start[u + 1]; j++) {
      const v = g.adj[j];
      if (done[v]) continue;
      const w = Math.hypot(g.pos[3 * u] - g.pos[3 * v], g.pos[3 * u + 1] - g.pos[3 * v + 1], g.pos[3 * u + 2] - g.pos[3 * v + 2]);
      const nd = dist[u] + w;
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push(nd + h(v), v); }
    }
  }
  if (!Number.isFinite(dist[to])) return null;
  const path: number[] = [];
  for (let v = to; v !== -1; v = prev[v]) path.push(v);
  return path.reverse();
}

/** Fewer points along the same line: drop any point within tolNm of the
 *  straight line between its neighbors that are kept. */
function simplify(pts: number[][], tolNm: number): number[][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b], d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
    let far = -1, fd = tolNm;
    for (let i = a + 1; i < b; i++) {
      const p = pts[i];
      let t = ((p[0] - A[0]) * d[0] + (p[1] - A[1]) * d[1] + (p[2] - A[2]) * d[2]) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const e = Math.hypot(p[0] - A[0] - t * d[0], p[1] - A[1] - t * d[1], p[2] - A[2] - t * d[2]);
      if (e > fd) { fd = e; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** The path between two points on a graph, in nanometres (exported for tests). */
export function pathOnGraph(g: MeshGraph, aNm: number[], bNm: number[], nearBNm = NEAR_NM): number[][] {
  const na = nearest(g, aNm), nb = nearest(g, bNm);
  if (na.i < 0 || nb.i < 0) throw new Error("This cell's 3D mesh isn't loaded yet. Show the cell in 3D and try again.");
  if (na.d > NEAR_NM || nb.d > nearBNm) throw new Error("The cell's 3D mesh hasn't loaded where you clicked. Show it in 3D, wait a moment and try again.");
  const ids = shortestPath(g, na.i, nb.i);
  if (!ids) throw new Error("The cell's 3D mesh has a gap between those points, so Pyr can't follow it. Try two points closer together.");
  const raw = ids.map(i => [g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2]]);
  // Smooth the cube-to-cube staircase a little, then thin it out.
  const smooth = raw.map((p, i) => {
    if (i === 0 || i === raw.length - 1) return p;
    const q = raw[i - 1], r = raw[i + 1];
    return [0, 1, 2].map(d => (q[d] + 2 * p[d] + r[d]) / 4);
  });
  return [aNm, ...simplify(smooth, 150), bNm];
}

/** The cube graph of one cell's loaded mesh, built again when more has loaded. */
function graphOf(root: string): MeshGraph {
  const { pieces, parts } = meshPieces(root);
  if (!parts.length) throw new Error("This cell's 3D mesh isn't loaded yet. Show the cell in 3D and try again.");
  let g = cache.get(root);
  if (!g || g.loaded !== parts.length || g.pieces !== pieces) {
    g = buildMeshGraph(parts);
    g.pieces = pieces;
    g.loaded = parts.length;
    cache.set(root, g);
    if (cache.size > 6) cache.delete(cache.keys().next().value as string);
  }
  return g;
}

/** The path along one cell's loaded mesh between two points, in nanometres.
 *  `nearBNm`: how far the second point may lie from the mesh (a soma mark
 *  sits inside the soma, well away from its surface). */
export function meshPath(root: string, aNm: number[], bNm: number[], nearBNm = NEAR_NM): number[][] {
  const t0 = performance.now();
  const g = graphOf(root);
  const path = pathOnGraph(g, aNm, bNm, nearBNm);
  (window as any).__ngeMeshPath = { root, cubes: g.pos.length / 3, pieces: g.pieces, loaded: g.loaded, points: path.length, ms: Math.round(performance.now() - t0) };
  return path;
}

/** How far a point (nanometres) lies from one cell's loaded mesh. */
export function meshDistance(root: string, pNm: number[]): number {
  return nearest(graphOf(root), pNm).d;
}

// ── Beyond, along the mesh (Ames 2026-12-08) ─────────────────────────────
// Everything on the far side of a click, away from the soma. How far each
// cube is from the soma along the mesh says which side is which. A small
// ball around the click is cut out of the cell, grown until the branch's far
// side comes loose from the soma; what came loose is "beyond". It is drawn
// as a skeleton: the cubes in rings by their distance from the click, each
// ring's pieces one point, joined ring to ring.

/** Ball sizes tried, smallest first: a thin branch is cut by a small ball,
 *  a thick one needs a bigger one. */
const CUT_RADII_NM = [700, 1000, 1400, 1900, 2500, 3200, 4000, 5000];
/** Rings of the skeleton, this far apart along the mesh. */
const RING_NM = 1500;
const MAX_BEYOND_SEGMENTS = 6000;

/** Distances along the graph from one cube to every cube; `inside` limits
 *  the walk to the cubes marked 1. */
function distancesFrom(g: MeshGraph, from: number, inside?: Uint8Array): Float64Array {
  const n = g.pos.length / 3;
  const dist = new Float64Array(n).fill(Infinity);
  const hf: number[] = [], hn: number[] = [];
  const push = (f: number, v: number) => {
    let k = hf.length; hf.push(f); hn.push(v);
    while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= hf[k]) break; [hf[p], hf[k]] = [hf[k], hf[p]]; [hn[p], hn[k]] = [hn[k], hn[p]]; k = p; }
  };
  const pop = (): [number, number] => {
    const top: [number, number] = [hf[0], hn[0]]; const lf = hf.pop()!, ln = hn.pop()!;
    if (hf.length) {
      hf[0] = lf; hn[0] = ln; let k = 0;
      for (;;) { const l = 2 * k + 1, r = l + 1; let s = k;
        if (l < hf.length && hf[l] < hf[s]) s = l; if (r < hf.length && hf[r] < hf[s]) s = r;
        if (s === k) break; [hf[s], hf[k]] = [hf[k], hf[s]]; [hn[s], hn[k]] = [hn[k], hn[s]]; k = s; }
    }
    return top;
  };
  dist[from] = 0; push(0, from);
  while (hf.length) {
    const [d, u] = pop();
    if (d > dist[u]) continue;
    for (let j = g.start[u]; j < g.start[u + 1]; j++) {
      const v = g.adj[j];
      if (inside && !inside[v]) continue;
      const nd = d + Math.hypot(g.pos[3 * u] - g.pos[3 * v], g.pos[3 * u + 1] - g.pos[3 * v + 1], g.pos[3 * u + 2] - g.pos[3 * v + 2]);
      if (nd < dist[v]) { dist[v] = nd; push(nd, v); }
    }
  }
  return dist;
}

/** Everything beyond a click, away from the soma, as line pieces in
 *  nanometres (exported for tests). */
export function beyondOnGraph(g: MeshGraph, clickNm: number[], somaNm: number[], nearSomaNm = NEAR_NM, somaMarginNm = 1500): [number[], number[]][] {
  const n = g.pos.length / 3;
  const nc = nearest(g, clickNm), ns = nearest(g, somaNm);
  if (nc.i < 0) throw new Error("This cell's 3D mesh isn't loaded yet. Show the cell in 3D and try again.");
  if (nc.d > NEAR_NM) throw new Error("The cell's 3D mesh hasn't loaded where you clicked. Show it in 3D, wait a moment and try again.");
  if (ns.d > nearSomaNm) throw new Error("The soma mark isn't on this cell's loaded 3D mesh. Show the whole cell in 3D and try again.");
  const ci = nc.i, si = ns.i;
  // The soma mark is inside the soma, about its radius from the surface: a
  // click about that close to it is on the soma.
  if (Math.hypot(clickNm[0] - somaNm[0], clickNm[1] - somaNm[1], clickNm[2] - somaNm[2]) <= ns.d + somaMarginNm) {
    throw new Error("That spot is on the soma, so nothing is beyond it. Click farther out along a branch.");
  }
  const dS = distancesFrom(g, si);
  if (!Number.isFinite(dS[ci])) throw new Error("The cell's 3D mesh has a gap between that point and the soma, so Pyr can't tell which way is away from it.");
  const near = (v: number, r: number) => Math.hypot(g.pos[3 * v] - g.pos[3 * ci], g.pos[3 * v + 1] - g.pos[3 * ci + 1], g.pos[3 * v + 2] - g.pos[3 * ci + 2]) <= r;
  let region: Uint8Array | null = null;
  for (const r of CUT_RADII_NM) {
    // The ball: cubes within r of the click, reached without leaving it, so
    // a branch that only passes close by is not cut too.
    const cut = new Uint8Array(n); const inCut = [ci]; cut[ci] = 1;
    for (let k = 0; k < inCut.length; k++) {
      const u = inCut[k];
      for (let j = g.start[u]; j < g.start[u + 1]; j++) { const v = g.adj[j]; if (!cut[v] && near(v, r)) { cut[v] = 1; inCut.push(v); } }
    }
    if (cut[si]) throw new Error("That spot is on the soma, so nothing is beyond it. Click farther out along a branch.");
    // The far side starts where the ball's edge is farther from the soma
    // than the click; it is cut off when the soma can't reach it.
    const seeds: number[] = [];
    for (const u of inCut) for (let j = g.start[u]; j < g.start[u + 1]; j++) { const v = g.adj[j]; if (!cut[v] && dS[v] > dS[ci]) seeds.push(v); }
    const fromSoma = new Uint8Array(n); const q = [si]; fromSoma[si] = 1;
    for (let k = 0; k < q.length; k++) {
      const u = q[k];
      for (let j = g.start[u]; j < g.start[u + 1]; j++) { const v = g.adj[j]; if (!cut[v] && !fromSoma[v]) { fromSoma[v] = 1; q.push(v); } }
    }
    if (seeds.some(v => fromSoma[v])) continue;
    // Beyond: the ball's far half, and all that came loose.
    region = new Uint8Array(n);
    for (const u of inCut) if (dS[u] >= dS[ci]) region[u] = 1;
    const stack = seeds.filter(v => !region![v]); for (const v of stack) region[v] = 1;
    while (stack.length) {
      const u = stack.pop()!;
      for (let j = g.start[u]; j < g.start[u + 1]; j++) { const v = g.adj[j]; if (!cut[v] && !region[v]) { region[v] = 1; stack.push(v); } }
    }
    break;
  }
  if (!region) throw new Error("Near here this branch touches another part of the cell, so Pyr can't tell which way is away from the soma. Try a spot a little farther along the branch.");
  // The skeleton: rings by distance from the click, within the region.
  region[ci] = 1;
  const dC = distancesFrom(g, ci, region);
  const ring = (u: number) => Math.floor(dC[u] / RING_NM);
  const parent = new Int32Array(n).fill(-1);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const members: number[] = [];
  for (let u = 0; u < n; u++) if (region[u] && Number.isFinite(dC[u])) { parent[u] = u; members.push(u); }
  for (const u of members) for (let j = g.start[u]; j < g.start[u + 1]; j++) {
    const v = g.adj[j];
    if (parent[v] >= 0 && ring(v) === ring(u)) { const a = find(u), b = find(v); if (a !== b) parent[a] = b; }
  }
  const sum = new Map<number, number[]>();
  for (const u of members) { const k = find(u); const s = sum.get(k) ?? [0, 0, 0, 0]; s[0] += g.pos[3 * u]; s[1] += g.pos[3 * u + 1]; s[2] += g.pos[3 * u + 2]; s[3]++; sum.set(k, s); }
  const mid = (k: number) => { const s = sum.get(k)!; return [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; };
  const links = new Set<string>();
  const segments: [number[], number[]][] = [[clickNm, mid(find(ci))]];
  for (const u of members) for (let j = g.start[u]; j < g.start[u + 1]; j++) {
    const v = g.adj[j];
    if (parent[v] < 0 || ring(v) !== ring(u) + 1) continue;
    const a = find(u), b = find(v), key = `${a},${b}`;
    if (links.has(key)) continue;
    links.add(key);
    segments.push([mid(a), mid(b)]);
    if (segments.length > MAX_BEYOND_SEGMENTS) throw new Error('That is too much of the cell to mark at once. Pick a point farther out along the branch.');
  }
  return segments;
}

/** Everything beyond a click along one cell's loaded mesh, away from the
 *  soma point, as line pieces in nanometres. */
export function meshBeyond(root: string, clickNm: number[], somaNm: number[], nearSomaNm = NEAR_NM, somaMarginNm = 1500): [number[], number[]][] {
  const t0 = performance.now();
  const g = graphOf(root);
  const segments = beyondOnGraph(g, clickNm, somaNm, nearSomaNm, somaMarginNm);
  (window as any).__ngeMeshPath = { root, beyond: true, cubes: g.pos.length / 3, pieces: g.pieces, loaded: g.loaded, segments: segments.length, ms: Math.round(performance.now() - t0) };
  return segments;
}

/** Mesh tracing on datasets the server can't trace: on unless turned off in
 *  this browser (localStorage nge_mesh_trace = 0). A test, for now. */
export function meshTraceOn(): boolean {
  try { return localStorage.getItem('nge_mesh_trace') !== '0'; } catch { return true; }
}
