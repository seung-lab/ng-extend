/**
 * Holiday lights draped on a neuron (Ames 2026-11-27, from her picture of
 * white lights hung from branch to branch). In the holidays, while the
 * Sandbox cell 648518346351212485 is on screen, a string of warm white
 * bulbs hangs from one of its dendrites to the next, sagging in a swag
 * between each pair, through the hanging points Ames placed in order.
 *
 * The bulbs are glowing points in the 3D scene (perspective_view/nge_props.ts,
 * as the Starship's trail), so the cell hides any bulb behind it and turning
 * the cell shows the string wrapped around it. They take no clicks.
 *
 * The same switch as the top bar's lights turns them off (userPrefs.hideLights:
 * the bulb button by the chat box, or Settings > Holiday lights).
 *
 * Cost: a look every two seconds at which cells are shown. Nothing is redrawn
 * on a timer: the bulbs hold still, so they are drawn with the rest of the view.
 */
import {setNgeGlow, type NgeGlow} from 'neuroglancer/perspective_view/nge_props';
import {getRootFromSupervoxel, latestDescendants} from '../widgets/pcg_service';
import {useUserPreferencesStore} from '../store';
import {setStatedColor} from '../widgets/widget_utils';
import {holidaySeason} from './season';
import {cameraAxes} from './starship';
import {Uint64} from 'neuroglancer/util/uint64';
import {findDatasetBySegName, switchToDataset} from '../datasets';

/** The cell, and its ids (Sandbox cells get new ids when edited, so the
 *  supervoxel at the first hanging point finds it again after any edit). */
const CELL_IDS = ['648518346351212485'];
/** Where the string hangs from, in order, in the viewer's coordinates
 *  (4 x 4 x 40 nm voxels): Ames's annotation points, first to last. */
const HANG: [number, number, number][] = [
  [80634, 40827, 978], [77109, 45476, 1902], [85711, 48741, 1985], [88115, 51296, 1140],
  [74062, 54988, 853], [60361, 51855, 832], [59941, 54979, 1794], [68231, 58664, 2082],
  [84325, 65492, 1709], [82822, 61723, 1074], [72303, 62305, 549], [60109, 63522, 1188],
  [79704, 68984, 1253],
];
/** A second string across the top branches (Ames 2026-11-30: "add some more
 *  lines at the top"), through her next five points, oldest to newest. */
const HANG_TOP: [number, number, number][] = [
  [80799, 41060, 1008], [77325, 40706, 617], [64220, 41295, 962], [74338, 42441, 1609], [71961, 36766, 1411],
];
const STRANDS = [HANG, HANG_TOP];
const ALL_POINTS = STRANDS.flat();
/** Nanometres between bulbs, and each bulb's size. */
const SPACING_NM = 4200;   // Ames 2026-11-27: "a little more spaced apart"
const BULB_NM = 3200;      // and "a little bit larger"
/** How bright each bulb, its halo and its bloom are (added light).
 *  Ames 2026-11-30: "too bright", "too white": nothing reaches full white,
 *  so the bulbs keep their warm color, and crossing strings do not burn out. */
const CORE = 0.95;
const HALO = 0.3;
const BLOOM = 0.07;
/** The cell's color while it wears the lights (Ames 2026-11-27: "change the
 *  default color of the neuron to purple?"): purple, so the warm white pops ("looks really nice with purple").
 *  Packed as neuroglancer wants it, 0xBBGGRR. Recoloring it after is left alone. */
const PURPLE = 0x9a42f0;   // the purple Ames tried on it
const packed = (hex: number) => ((hex >> 16) & 0xff) | (hex & 0xff00) | ((hex & 0xff) << 16);
const painted = new Set<string>();
/** How far a swag sags, as a share of the gap it spans. */
const SAG = 0.22;
/** Warm white, as in Ames's picture: between white and gold (Ames
 *  2026-11-30: "too white", then "too warm, a little less warm"). */
const WARM: [number, number, number] = [1, 0.87, 0.64];
/** The string lights up from the bottom to the top, once the cell is drawn
 *  (Ames 2026-11-30: "load the neuron first, and then animate the lights in
 *  from the bottom to the top"). */
const STRING_IN_MS = 2600;
/** A cell whose mesh never comes (no sign in) still gets its lights. */
const MESH_WAIT_MS = 6000;
const MESH_SHARE = 0.6;
const GPU_MEMORY = 0;  // neuroglancer's ChunkState.GPU_MEMORY
const SANDBOX_LAYER_URL = '/table/pinky_nf';
const ROOT_EVERY_MS = 120_000;
const GROUP = 'neuron-lights';
const GLOW_GROUP = 'neuron-lights-glow';
const SV_KEY = 'nge.neuronLights.sv';
const SANDBOX_LAYER = 'pinky_nf_v2';
/** A trip to the lit neuron in progress (visitLitNeuron), across a page load. */
const TRIP_KEY = 'nge-lights-trip';

let viewer: any = null;
let supervoxel: string | null = (() => { try { return localStorage.getItem(SV_KEY); } catch { return null; } })();
let current: string[] = [];
let askedAt = 0;
/** The bulbs (oblong, shape 1) and their round glow, bottom bulb first. */
let bulbsGlow: NgeGlow | null = null;
let haloGlow: NgeGlow | null = null;
let bulbColors: Float32Array | null = null;
let haloColors: Float32Array | null = null;
let showing = false;
/** When the cell was first seen; when the string began to light. */
let seenAt = 0;
let stringAt = 0;
let raf = 0;
/** A quick look again while the cell's mesh is still coming. */
let soon: ReturnType<typeof setTimeout> | null = null;

function lightsHidden(): boolean {
  try { return useUserPreferencesStore().prefs.hideLights === true; } catch { return false; }
}

function sandboxLayers(): any[] {
  return (viewer?.layerManager?.managedLayers ?? []).filter((ml: any) => {
    const url: string = ml?.layer?.dataSources?.[0]?.spec?.url ?? '';
    return ml?.visible && !ml.archived && url.includes(SANDBOX_LAYER_URL) && ml.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
  });
}

function readSupervoxel(layers: any[]) {
  if (supervoxel) return;
  const p = Float32Array.from(HANG[0]);
  for (const ml of layers) for (const rl of ml.layer.renderLayers ?? []) {
    try {
      const got = rl.getValueAt?.(p);
      const sv = got == null ? '' : String(Array.isArray(got) ? got[0] : got);
      if (sv && sv !== '0' && Math.floor(Number(sv) / 2 ** 56) === 1) {
        supervoxel = sv;
        try { localStorage.setItem(SV_KEY, sv); } catch { /* private window */ }
        return;
      }
    } catch { /* not loaded yet */ }
  }
}

async function resolveCurrent() {
  askedAt = Date.now();
  try {
    if (supervoxel) { const r = await getRootFromSupervoxel(supervoxel); if (r) { current = [r]; return; } }
    const ends = await latestDescendants(CELL_IDS[0]);
    if (ends?.length) current = ends;
  } catch { /* keep the last answer */ }
}

/** Has enough of this cell's mesh arrived to be seen? (as util/pumpkin.ts) */
function meshDrawn(ml: any, seg: any): boolean {
  for (const rl of ml.layer.renderLayers ?? []) {
    const src = rl?.source;
    if (!src?.chunks?.get || !src.fragmentSource?.chunks?.get || typeof src.getFragmentKey !== 'function') continue;
    const key = `${seg.low},${seg.high}`;
    const ids: string[] = src.chunks.get(key)?.fragmentIds ?? [];
    if (!ids.length) continue;
    let drawn = 0;
    for (const id of ids) if (src.fragmentSource.chunks.get(src.getFragmentKey(key, id).key)?.state === GPU_MEMORY) drawn++;
    if (drawn / ids.length >= MESH_SHARE) return true;
  }
  return false;
}

/** The lit cell, if it is shown: its layer and id. */
function cellOnScreen(layers: any[]): {ml: any, seg: any} | null {
  readSupervoxel(layers);
  if (Date.now() - askedAt > ROOT_EVERY_MS) void resolveCurrent();
  const wanted = new Set([...CELL_IDS, ...current]);
  for (const ml of layers) for (const s of ml.layer.displayState.segmentationGroupState.value.visibleSegments) {
    const id = s.toString();
    if (!wanted.has(id)) continue;
    if (!painted.has(id)) {
      painted.add(id);
      try { setStatedColor(ml.layer.displayState.segmentationColorGroupState.value.segmentStatedColors, s, packed(PURPLE)); } catch { /* color stays */ }
    }
    return {ml, seg: s};
  }
  return null;
}

/** Nanometres per viewer unit on each axis. */
function nmPerUnit(): [number, number, number] | null {
  const scales = viewer?.coordinateSpace?.value?.scales;
  if (!scales || scales.length < 3) return null;
  return [0, 1, 2].map(i => (Number(scales[i]) || 1e-9) / 1e-9) as [number, number, number];
}

/** The bulbs along every swag, in viewer coordinates. Down is the data's +y.
 *  Two glows: the bulbs themselves, oblong Christmas bulbs hanging just below
 *  the wire (Ames 2026-11-30: "lights are not spheres ... oblong, shaped
 *  like Christmas lights"), and a round soft glow round each. Both run from
 *  the lowest bulb to the highest, for the string to light up in that order. */
function buildGlows(per: [number, number, number]) {
  const pts: number[][] = [];
  for (const HANG of STRANDS) for (let i = 0; i + 1 < HANG.length; i++) {
    const a = HANG[i].map((v, k) => v * per[k]), b = HANG[i + 1].map((v, k) => v * per[k]);
    const span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(2, Math.round(span / SPACING_NM));
    const sag = span * SAG;
    for (let j = i === 0 ? 0 : 1; j <= n; j++) {
      const t = j / n;
      const p = [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t);
      p[1] += sag * 4 * t * (1 - t);
      // a little uneven, as real bulbs are
      pts.push([...p, 0.8 + 0.2 * ((pts.length * 0.618) % 1)]);
    }
  }
  pts.sort((p, q) => q[1] - p[1]);   // the lowest (largest y) first
  const n = pts.length;
  const bp = new Float32Array(n * 3), hp = new Float32Array(n * 6);
  const bc = new Float32Array(n * 4), hc = new Float32Array(n * 8);
  const bs = new Float32Array(n), hs = new Float32Array(n * 2);
  pts.forEach(([x, y, z, b], i) => {
    // the bulb hangs from the wire: its middle a little below it
    const c = [x / per[0], (y + BULB_NM * 0.45) / per[1], z / per[2]];
    bp.set(c, i * 3);
    bc.set([WARM[0] * b * CORE, WARM[1] * b * CORE, WARM[2] * b * CORE, 1], i * 4);
    bs[i] = BULB_NM * 1.7;
    hp.set(c, i * 6); hp.set(c, i * 6 + 3);
    hc.set([WARM[0] * b * HALO, WARM[1] * b * HALO * 0.92, WARM[2] * b * HALO * 0.75, 1], i * 8);
    hc.set([WARM[0] * b * BLOOM, WARM[1] * b * BLOOM * 0.85, WARM[2] * b * BLOOM * 0.6, 1], i * 8 + 4);
    hs[i * 2] = BULB_NM * 3.2;
    hs[i * 2 + 1] = BULB_NM * 7;
  });
  bulbColors = bc; haloColors = hc;
  const right: [number, number, number] = [1 / per[0], 0, 0];
  bulbsGlow = {positions: bp, colors: new Float32Array(bc), sizesNm: bs, count: n, nmRight: right, shape: 1};
  haloGlow = {positions: hp, colors: new Float32Array(hc), sizesNm: hs, count: n * 2, nmRight: right};
}

/** Keep the bulbs' size on screen right as the view turns. */
function aim() {
  if (!bulbsGlow || !haloGlow) return;
  const per = nmPerUnit();
  const cam = per && cameraAxes(per);
  if (!per || !cam) return;
  bulbsGlow.nmRight = haloGlow.nmRight = [cam.right[0] / per[0], cam.right[1] / per[1], cam.right[2] / per[2]];
}

/** One frame of the string lighting up: each bulb fades in, lowest first. */
function stringFrame() {
  raf = 0;
  if (!showing || !bulbsGlow || !haloGlow || !bulbColors || !haloColors) return;
  const n = bulbsGlow.count;
  const lit = (performance.now() - stringAt) / STRING_IN_MS * (n + 6);
  for (let i = 0; i < n; i++) {
    const f = Math.max(0, Math.min(1, (lit - i) / 6));
    for (let k = 0; k < 3; k++) {
      bulbsGlow.colors[i * 4 + k] = bulbColors[i * 4 + k] * f;
      haloGlow.colors[i * 8 + k] = haloColors[i * 8 + k] * f;
      haloGlow.colors[i * 8 + 4 + k] = haloColors[i * 8 + 4 + k] * f;
    }
  }
  try { viewer.display?.scheduleRedraw(); } catch { /* fine */ }
  if (lit < n + 6) raf = requestAnimationFrame(stringFrame);
}

function check() {
  if (document.hidden || !viewer) return;
  const cell = holidaySeason() && !lightsHidden() ? cellOnScreen(sandboxLayers()) : null;
  // The neuron first, then its lights.
  let want = false;
  if (cell) {
    if (!seenAt) seenAt = Date.now();
    want = showing || meshDrawn(cell.ml, cell.seg) || Date.now() - seenAt > MESH_WAIT_MS;
    if (!want) { if (!soon) soon = setTimeout(() => { soon = null; check(); }, 400); return; }
  } else {
    seenAt = 0;
  }
  if (want === showing) { if (want) aim(); return; }
  showing = want;
  if (want) {
    const per = nmPerUnit();
    if (!per) { showing = false; return; }
    if (!bulbsGlow) buildGlows(per);
    aim();
    setNgeGlow(haloGlow, GLOW_GROUP);
    setNgeGlow(bulbsGlow, GROUP);
    stringAt = performance.now();
    // Calm screen and reduced motion: the string is simply lit.
    const calm = document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (calm) stringAt -= STRING_IN_MS * 2;
    if (!raf) raf = requestAnimationFrame(stringFrame);
  } else {
    setNgeGlow(null, GROUP);
    setNgeGlow(null, GLOW_GROUP);
  }
  (window as any).__ngeNeuronLights = showing ? bulbsGlow?.count ?? 0 : 0;
  try { viewer.display?.scheduleRedraw(); } catch { /* nothing to redraw */ }
}

/** Take the player to the lit neuron (Ames 2026-11-30: "a pop-up that can
 *  take you to a neuron that has Christmas lights on it"): to the Sandbox if
 *  need be, the cell alone, the 3D view full screen, the whole string in view
 *  and the right way up (the bulbs hang down). Turns the lights on if off. */
export async function visitLitNeuron(): Promise<boolean> {
  try { sessionStorage.setItem(TRIP_KEY, String(Date.now())); } catch { /* fine */ }
  try { if (lightsHidden()) useUserPreferencesStore().save({ hideLights: false }); } catch { /* not signed in */ }
  const isSandbox = (ml: any) => !ml?.archived && String(ml?.layer?.dataSources?.[0]?.spec?.url ?? '').includes(SANDBOX_LAYER_URL);
  if (!viewer?.layerManager?.managedLayers?.some(isSandbox)) {
    const ds = findDatasetBySegName(SANDBOX_LAYER);
    if (!ds || !(await switchToDataset(ds, {forJump: true}))) return false;
  }
  for (let tries = 0; tries < 40; tries++) {
    const ml = (viewer?.layerManager?.managedLayers ?? []).find((m: any) => isSandbox(m) && m.layer?.displayState?.segmentationGroupState?.value?.visibleSegments);
    if (ml) {
      await Promise.race([resolveCurrent(), new Promise(r => setTimeout(r, 4000))]);
      try {
        ml.setVisible?.(true);
        const g = ml.layer.displayState.segmentationGroupState.value;
        g.visibleSegments.clear();
        // The string lights up again once the cell has drawn.
        showing = false; seenAt = 0;
        setNgeGlow(null, GROUP); setNgeGlow(null, GLOW_GROUP);
        for (const id of current.length ? current : CELL_IDS) g.visibleSegments.add(Uint64.parseString(id));
        viewer.layout.restoreState('3d');
        viewer.projectionOrientation.restoreState([0, 0, 0, 1]);
        const lo = [0, 1, 2].map(k => Math.min(...ALL_POINTS.map(p => p[k]))), hi = [0, 1, 2].map(k => Math.max(...ALL_POINTS.map(p => p[k])));
        viewer.navigationState.position.value = Float32Array.from([0, 1, 2].map(k => (lo[k] + hi[k]) / 2 + (k === 1 ? 2500 : 0)));
        viewer.projectionScale.value = 85000;  // the whole string, filling the view
      } catch (e) { console.warn('[lights] could not open the lit neuron:', e); return false; }
      try { sessionStorage.removeItem(TRIP_KEY); } catch { /* fine */ }
      setTimeout(check, 300);
      return true;
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

/** Call once the viewer exists. */
export function startNeuronLights(v: any) {
  if (viewer) return;
  viewer = v;
  // A trip that switched datasets, cut short by the page loading again.
  try {
    const at = Number(sessionStorage.getItem(TRIP_KEY) || 0);
    sessionStorage.removeItem(TRIP_KEY);
    if (at && Date.now() - at < 60_000 && holidaySeason()) setTimeout(() => { void visitLitNeuron(); }, 1500);
  } catch { /* fine */ }
  check();
  setInterval(check, 2000);
  document.addEventListener('visibilitychange', check);
  // Turning the view: the bulbs keep their size.
  try { v.projectionOrientation.changed.add(() => { if (showing) aim(); }); } catch { /* sizes from the last look */ }
  // The lights switch: off or on at once, not at the next look.
  try { useUserPreferencesStore().$subscribe(() => check()); } catch { /* the next look catches it */ }
}
