/**
 * Holiday lights draped on a neuron (Ames 2026-11-27, from her picture of
 * white lights hung from branch to branch). In the holidays, while one of
 * the cells in util/holiday_trees.ts is on screen, a string of warm white
 * bulbs hangs from one of its dendrites to the next, sagging in a swag
 * between each pair, through hanging points in order.
 *
 * The bulbs are glowing points in the 3D scene (perspective_view/nge_props.ts,
 * as the Starship's trail), so the cell hides any bulb behind it and turning
 * the cell shows the string wrapped around it. They take no clicks. From
 * 7 December ornaments hang there too (util/ornaments.ts).
 *
 * The same switch as the top bar's lights turns them off (userPrefs.hideLights:
 * the bulb button by the chat box, or Settings > Holiday lights).
 *
 * Cost: a look every two seconds at which cells are shown. Nothing is redrawn
 * on a timer: the bulbs hold still, so they are drawn with the rest of the view.
 */
import {setNgeGlow, type NgeGlow} from 'neuroglancer/perspective_view/nge_props';
import {setNgeLantern, type NgeLantern} from 'neuroglancer/mesh/nge_lantern';
import {latestDescendants} from '../widgets/pcg_service';
import {useUserPreferencesStore} from '../store';
import {setStatedColor} from '../widgets/widget_utils';
import {baublesUp, hanukkahNight, holidaySeason} from './season';
import {aimOrnaments, hideOrnaments, onOrnamentShaken, showOrnaments, sway} from './ornaments';
import {puffAt, snowOn, snowTurned} from './snow';
import {BIG_TREE, FLY_TREE, MENORAH_TREE, SANDBOX_TREE, segKey, TREES, type HolidayTree} from './holiday_trees';
import {cameraAxes} from './starship';
import {Uint64} from 'neuroglancer/util/uint64';
import {findDatasetBySegName, switchToDataset} from '../datasets';
import {ref} from 'vue';
import {startForestMusic} from './forest_music';
import {FOREST_VIEW, forestCells, forestDress, forestFocus, forestFrame, loadForest, type ForestCell} from './forest';

/** How bright each bulb, its halo and its bloom are (added light).
 *  Ames 2026-11-30: "too bright", "too white": nothing reaches full white,
 *  so the bulbs keep their warm color, and crossing strings do not burn out. */
const CORE = 0.95;
const HALO = 0.3;
const BLOOM = 0.07;
/** A cell takes its color as it is dressed (purple in the Sandbox, Ames
 *  2026-11-27: "change the default color of the neuron to purple?"; the big
 *  tree green). Packed as neuroglancer wants it, 0xBBGGRR. Recoloring it
 *  after is left alone. */
const packed = (hex: number) => ((hex >> 16) & 0xff) | (hex & 0xff00) | ((hex & 0xff) << 16);
const painted = new Set<string>();
/** Warm white, as in Ames's picture: between white and gold (Ames
 *  2026-11-30: "too white", then "too warm, a little less warm"). */
const WARM: [number, number, number] = [1, 0.87, 0.64];
/** Rainbow string lights (Ames 2026-12-01: "maybe we should try rainbow
 *  string lights?"): the card's own bulb colors, in turn along the string.
 *  The lights card's switch goes back to warm white (userPrefs.whiteLights). */
const RAINBOW: [number, number, number][] = [
  [1, 0.22, 0.3],     // red
  [1, 0.74, 0.25],    // gold
  [0.25, 0.95, 0.55], // green
  [0.3, 0.62, 1],     // blue
  [1, 0.5, 0.18],     // orange
  [0.74, 0.45, 1],    // purple
];
function whiteLights(): boolean {
  try { return useUserPreferencesStore().prefs.whiteLights === true; } catch { return false; }
}
/** The string lights up from the bottom to the top, once the cell is drawn
 *  (Ames 2026-11-30: "load the neuron first, and then animate the lights in
 *  from the bottom to the top"). */
const STRING_IN_MS = 2600;
/** A cell whose mesh never comes (no sign in) still gets its lights. */
const MESH_WAIT_MS = 6000;
const MESH_SHARE = 0.6;
const GPU_MEMORY = 0;  // neuroglancer's ChunkState.GPU_MEMORY
const ROOT_EVERY_MS = 120_000;
const GROUP = 'neuron-lights';
const GLOW_GROUP = 'neuron-lights-glow';
const SV_KEY = 'nge.neuronLights.sv';
/** A trip to the lit neuron in progress (visitLitNeuron), across a page load. */
const TRIP_KEY = 'nge-lights-trip';

let viewer: any = null;
/** The share link, ?tree (Ames 2026-12-01: "we need a public share link"; then
 *  "you gotta hide this tho", "and hide chat"): the tree alone, no chat, no
 *  test panel, no segment list. Set as the page loads, before any of them opens. */
export const TREE_VIEW = (() => { try { return new URLSearchParams(location.search).has('tree'); } catch { return false; } })();
// On a holiday link, cells close in front of the camera are still drawn (perspective_view/panel.ts; Ames 2026-12-08).
if (TREE_VIEW) (globalThis as any).__ngeNearBound = 0.01;
// The forest is drawn without perspective, so zooming in never puts a cell behind the camera (perspective_view/panel.ts).
try { if (TREE_VIEW && (new URLSearchParams(location.search).get('tree') || '').toLowerCase() === 'forest') (globalThis as any).__ngeFlatForest = true; } catch { /* with perspective */ }
/** ?tree=fly (or ?tree=ct1): the same page on the fly's tree, FlyWire's CT1
 *  cell (Ames 2026-12-04: "a view of the flywire neuron as well and a link
 *  directly to it"). */
export const FLY_TREE_VIEW = TREE_VIEW && (() => { try { return ['fly', 'ct1'].includes((new URLSearchParams(location.search).get('tree') || '').toLowerCase()); } catch { return false; } })();
/** ?tree=menorah: the menorah of nine fly cells, lit to tonight's night of
 *  Hanukkah (Ames 2026-12-06). */
export const MENORAH_VIEW = TREE_VIEW && (() => { try { return (new URLSearchParams(location.search).get('tree') || '').toLowerCase() === 'menorah'; } catch { return false; } })();
/** The tree this share link opens on. */
const LINK_TREE = () => MENORAH_VIEW ? MENORAH_TREE : FLY_TREE_VIEW ? FLY_TREE : BIG_TREE;
if (TREE_VIEW) {
  // Catch the first tap even while the direct forest link is loading.
  // Embedded forests still wait for the curtain to lift.
  if (FOREST_VIEW && window.self === window.top && !location.pathname.startsWith('/forest-embed')) startForestMusic();
  try {
    document.body?.classList.add('nge-tree-view');
    if (MENORAH_VIEW) document.body?.classList.add('nge-menorah-view');
    if (FOREST_VIEW) document.body?.classList.add('nge-forest-view');
    const st = document.createElement('style');
    // Also no AI button, no position box, no layout button (Ames 2026-12-02:
    // "remove these buttons"); the spin button a warm pill, "stylize this".
    st.textContent = `
body.nge-tree-view .nge-radio, body.nge-tree-view .nge-chat-float, body.nge-tree-view .nge-stt, body.nge-tree-view .nge-stt-tab,
body.nge-tree-view .nge-ask-btn, body.nge-tree-view .nge-play-dock, body.nge-tree-view .neuroglancer-position-widget,
body.nge-tree-view .neuroglancer-layer-panel, body.nge-tree-view #insertNGTopBar .neuroglancer-icon[title*="Share"],
body.nge-tree-view [title="Show layer side panel"],
body.nge-tree-view .neuroglancer-data-panel-layout-controls > :not(.nge-spin-btn) { display: none !important; }
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn {
  display: inline-flex; align-items: center; gap: 7px; width: auto; height: auto; padding: 7px 15px 7px 12px;
  border: 0; border-radius: 999px; color: #ffe6b3; font: 600 13px 'Inter', 'Segoe UI', sans-serif; letter-spacing: 0.02em;
  background: radial-gradient(120% 140% at 50% 120%, rgba(255, 190, 80, 0.3), rgba(20, 26, 50, 0.85) 75%);
  box-shadow: inset 0 0 0 1px rgba(255, 210, 130, 0.55), 0 0 18px rgba(255, 185, 70, 0.22);
  transition: box-shadow 0.25s, transform 0.2s, color 0.25s;
}
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn::after { content: 'Spin the tree'; }
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn--on::after { content: 'Stop spinning'; }
body.nge-menorah-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn::after { content: 'Spin the menorah'; }
body.nge-forest-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn::after { content: 'Spin the forest'; }
body.nge-forest-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn--on::after { content: 'Stop spinning'; }
body.nge-menorah-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn--on::after { content: 'Stop spinning'; }
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn:hover {
  color: #fff8e8; transform: translateY(-1px);
  box-shadow: inset 0 0 0 1px rgba(255, 225, 160, 0.8), 0 0 28px rgba(255, 190, 80, 0.4);
}
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn svg { width: 14px; height: 14px; }
/* The spin button sits bottom right, clear of the Cell scan card (Ames 2026-12-04: "maybe put spin bottom right?"). */
body.nge-tree-view .neuroglancer-data-panel-layout-controls { top: auto !important; bottom: 18px !important; right: 16px !important; left: auto !important; }
/* The forest shows a scale bar in that corner: the button stands above it (Ames 2026-12-07: "this overlaps with scale bar"). */
body.nge-forest-view .neuroglancer-data-panel-layout-controls { bottom: 64px !important; }
/* The curtain: nothing of Pyr's own start (the login box, the first dataset) shows before the tree
   (Ames 2026-12-04: "stop it from loading all the crazy stuff before it loads the cell"). */
#nge-tree-curtain { position: fixed; inset: 0; z-index: 2147483000; background: radial-gradient(120% 90% at 50% 0%, #0b1330 0%, #03050d 55%, #000 100%);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.4em; opacity: 1; transition: opacity 700ms ease;
  font-size: clamp(13px, 1.15vw, 64px); color: #ffe6b3; }
#nge-tree-curtain.nge-tree-curtain--up { opacity: 0; pointer-events: none; }
/* A string of lights across the top, lit one bulb at a time (Ames 2026-12-04: "string lights across the top of the page as it loads"). */
#nge-tree-curtain .nge-tc-string { position: absolute; left: 0; right: 0; top: 0; height: clamp(28px, 3.2vw, 150px); }
#nge-tree-curtain .nge-tc-string svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
#nge-tree-curtain .nge-tc-bulb { position: absolute; font-size: 0.6em; width: 0.85em; height: 1.15em; margin: 0 0 0 -0.42em; border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%;
  background: var(--c); opacity: 0.16; animation: nge-tc-on 420ms ease-out forwards, nge-tc-twinkle 2.6s ease-in-out infinite; animation-delay: var(--d), calc(var(--d) + 600ms); }
#nge-tree-curtain .nge-tc-bulb::before { content: ''; position: absolute; left: 30%; right: 30%; top: -0.22em; height: 0.3em; border-radius: 0.1em; background: #3a4666; }
@keyframes nge-tc-on { from { opacity: 0.16; box-shadow: none; transform: scale(0.85); } 60% { transform: scale(1.18); } to { opacity: 1; box-shadow: 0 0 0.9em 0.15em var(--c), 0 0 2.4em 0.5em color-mix(in srgb, var(--c) 45%, transparent); transform: scale(1); } }
@keyframes nge-tc-twinkle { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.35); } }
#nge-tree-curtain .nge-tc-title { font: 700 1.25em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.22em; text-transform: uppercase; text-align: center; padding: 0 1em;
  text-shadow: 0 0 1.2em rgba(255, 190, 80, 0.55); animation: nge-tc-title 2.4s ease-in-out infinite; }
@keyframes nge-tc-title { 0%, 100% { opacity: 1; } 50% { opacity: 0.72; } }
#nge-tree-curtain .nge-tc-dots { display: flex; gap: 0.7em; }
#nge-tree-curtain .nge-tc-dots i { width: 0.55em; height: 0.55em; border-radius: 50%; background: var(--c); box-shadow: 0 0 0.8em var(--c); animation: nge-tc-dot 1.2s ease-in-out infinite; animation-delay: var(--d); }
@keyframes nge-tc-dot { 0%, 100% { opacity: 0.25; transform: scale(0.7); } 40% { opacity: 1; transform: scale(1.15); } }
/* The spin button grows with the window too, for a giant screen. */
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn { font-size: clamp(13px, 0.72vw, 56px); padding: 0.55em 1.15em 0.55em 0.95em; gap: 0.55em; }
body.nge-tree-view .neuroglancer-data-panel-layout-controls > button.nge-spin-btn svg { width: 1.1em; height: 1.1em; }
@media (prefers-reduced-motion: reduce) { #nge-tree-curtain .nge-tc-bulb { animation: none; opacity: 1; box-shadow: 0 0 0.9em 0.15em var(--c); } #nge-tree-curtain .nge-tc-title, #nge-tree-curtain .nge-tc-dots i { animation: none; opacity: 1; } }
`;
    document.head.appendChild(st);
    const cur = document.createElement('div');
    cur.id = 'nge-tree-curtain';
    // The wire hangs in five swags; the bulbs sit on it and light left to right.
    const COLORS = MENORAH_VIEW ? ['#6ec1ff', '#ffd27a', '#e8f2ff', '#4d8dff', '#ffd27a'] : ['#ff5a5a', '#ffd27a', '#5fe08a', '#6ec1ff', '#ff8ad8'], SWAGS = 5, BULBS = 25;
    let wire = 'M0 8';
    for (let k = 0; k < SWAGS; k++) wire += ` Q${(k + 0.5) * 1000 / SWAGS} 92 ${(k + 1) * 1000 / SWAGS} 8`;
    let bulbs = '';
    for (let k = 0; k < BULBS; k++) {
      const t = (k + 0.5) / BULBS, f = (t * SWAGS) % 1, y = 8 + 4 * 42 * f * (1 - f);
      bulbs += `<span class="nge-tc-bulb" style="left:${(t * 100).toFixed(2)}%;top:${y.toFixed(1)}%;--c:${COLORS[k % COLORS.length]};--d:${300 + k * 90}ms"></span>`;
    }
    cur.innerHTML = `<div class="nge-tc-string"><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path d="${wire}" fill="none" stroke="#3a4666" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>${bulbs}</div>`
      + `<div class="nge-tc-title">${MENORAH_VIEW ? 'Lighting the Neuron Menorah' : FOREST_VIEW ? 'Lighting the Neuron Forest' : 'Lighting the Neuron Tree'}</div>`
      + `<div class="nge-tc-dots">${COLORS.map((c, k) => `<i style="--c:${c};--d:${k * 160}ms"></i>`).join('')}</div>`;
    (document.body ?? document.documentElement).appendChild(cur);
    // Never stuck: up after 20 seconds whatever happened.
    setTimeout(() => liftTreeCurtain(), 20_000);
  } catch { /* shown as usual */ }
}
/** Through the door (Claude's own touch, offered by Ames 2026-12-06: "anything YOU would like to do or add? I
 *  gift you this prompt"): the advent door opens on a flood of teal light, and a cell opened by its day
 *  (&day=N) arrives out of that same light, so the door leads somewhere. One second, once; not on calm screen. */
function portalArrive() {
  try {
    if (!FOREST_VIEW || !new URLSearchParams(location.search).has('day')) return;
    if (document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const st = document.createElement('style');
    st.textContent = `.nge-portal-arrive { position: fixed; inset: 0; z-index: 2147482000; pointer-events: none;
  background: radial-gradient(circle at 50% 50%, #ffffff 0%, rgba(210, 250, 255, 0.95) 22%, rgba(110, 232, 250, 0.7) 48%, rgba(20, 110, 150, 0) 78%);
  animation: nge-portal-arrive 1.3s cubic-bezier(.2, .7, .2, 1) both; }
@keyframes nge-portal-arrive { 0% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(2.6); } }`;
    document.head.appendChild(st);
    const el = document.createElement('div');
    el.className = 'nge-portal-arrive';
    document.body.appendChild(el);
    setTimeout(() => { el.remove(); st.remove(); }, 1500);
  } catch { /* the cell is there all the same */ }
}
let curtainUp = false;
/** The share link's curtain goes up: the tree is on screen (or will not be). */
function liftTreeCurtain() {
  if (curtainUp || !TREE_VIEW) return;
  curtainUp = true;
  try {
    const cur = document.getElementById('nge-tree-curtain');
    cur?.classList.add('nge-tree-curtain--up');
    setTimeout(() => cur?.remove(), 900);
    document.body.classList.add('nge-tree-ready');
    document.dispatchEvent(new CustomEvent('nge:tree-ready'));
    portalArrive();
    startForestMusic();   // every holiday link: this runs only on a ?tree page (Ames 2026-12-07)
  } catch { /* fine */ }
}
// The cell is followed by its lineage alone (Ames 2026-11-30: "lost the
// neuron"): the supervoxel read at the first hanging point could belong to
// a neighbor, and the trip then showed that neighbor's id instead. The old
// stored supervoxel is cleared.
try { localStorage.removeItem(SV_KEY); } catch { /* fine */ }
/** The Sandbox cell's ids now. */
let current: string[] = [];
/** The tree the bulbs were made for, and the units they were made in. */
let builtFor: HolidayTree | null = null;
let builtPer = '';
let askedAt = 0;
/** The bulbs (oblong, shape 1) and their round glow, bottom bulb first. */
let bulbsGlow: NgeGlow | null = null;
let haloGlow: NgeGlow | null = null;
let bulbColors: Float32Array | null = null;
let haloColors: Float32Array | null = null;
/** The Christmas Eve cell's candles (shape 2) and the warm light round each flame. */
let candleGlow: NgeGlow | null = null;
let candleHalo: NgeGlow | null = null;
let showing = false;
/** When the cell was first seen; when the string began to light. */
let seenAt = 0;
let stringAt = 0;
let raf = 0;
/** A quick look again while the cell's mesh is still coming. */
let soon: ReturnType<typeof setTimeout> | null = null;

/** The forest's own lights switch, on its row of days (toknow, report 715: "so players can see undecorated
 *  cells"). For this visit only: it works without an account and leaves the game's Lights out as it is. */
export const forestLightsOn = ref(true);
export function toggleForestLights() { forestLightsOn.value = !forestLightsOn.value; check(); }
function lightsHidden(): boolean {
  try { return useUserPreferencesStore().prefs.hideLights === true; } catch { return false; }
}

function treeLayers(tree: HolidayTree): any[] {
  return (viewer?.layerManager?.managedLayers ?? []).filter((ml: any) => {
    const url: string = ml?.layer?.dataSources?.[0]?.spec?.url ?? '';
    return ml?.visible && !ml.archived && url.includes(tree.layerUrl) && ml.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
  });
}

async function resolveCurrent() {
  askedAt = Date.now();
  try {
    const ends = await latestDescendants(SANDBOX_TREE.ids[0]);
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

/** The decorated cell on screen, if one is: its layer and id. */
function cellOnScreen(): {ml: any, seg: any, tree: HolidayTree} | null {
  for (const tree of TREES) {
    const layers = treeLayers(tree);
    if (!layers.length) continue;
    if (tree.edited && Date.now() - askedAt > ROOT_EVERY_MS) void resolveCurrent();
    const wanted = new Set(tree.edited ? [...tree.ids, ...current] : tree.ids);
    let found: {ml: any, seg: any, tree: HolidayTree} | null = null;
    for (const ml of layers) for (const s of ml.layer.displayState.segmentationGroupState.value.visibleSegments) {
      const id = s.toString();
      if (!wanted.has(id)) continue;
      if (!painted.has(id)) {
        painted.add(id);
        try { setStatedColor(ml.layer.displayState.segmentationColorGroupState.value.segmentStatedColors, s, packed(tree.colors?.[id] ?? tree.color)); } catch { /* color stays */ }
      }
      if (tree.colors) { found ??= {ml, seg: s, tree}; continue; }   // every id of it takes its color
      return {ml, seg: s, tree};
    }
    if (found) return found;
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
function buildGlows(per: [number, number, number], tree: HolidayTree) {
  buildCandles(per, tree);
  if (tree.flames) { buildFlames(per, tree); return; }
  const pts: number[][] = [];
  const BULB_NM = tree.bulbNm;
  // a little uneven, as real bulbs are; and its turn in the colors, along the string
  // A bulb's fourth number, where it has one, is its size as a share of the tree's: a small cell in the forest wears
  // small bulbs (Ames 2026-12-08, of the little bipolar cell: "The lights look a little weird here").
  const add = (p: number[]) => pts.push([p[0], p[1], p[2], 0.8 + 0.2 * ((pts.length * 0.618) % 1), pts.length, p[3] ?? 1]);
  const white = whiteLights();
  for (const p of tree.bulbs ?? []) add(p);
  for (const {taut, p: line} of tree.strands) {
    if (taut) {
      // Round the apical dendrite: a bulb every so far along the line.
      let left = tree.spacingNm;
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], b = line[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        let s = left;
        for (; s <= len; s += tree.spacingNm) add([0, 1, 2].map(k => a[k] + (b[k] - a[k]) * s / len));
        left = s - len;
      }
      continue;
    }
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1];
      const span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const n = Math.max(2, Math.round(span / tree.spacingNm));
      const sag = span * tree.sag;
      for (let j = i === 0 ? 0 : 1; j <= n; j++) {
        const t = j / n;
        const p = [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t);
        p[1] += sag * 4 * t * (1 - t);
        add(p);
      }
    }
  }
  pts.sort((p, q) => q[1] - p[1]);   // the lowest (largest y) first
  const n = pts.length;
  const bp = new Float32Array(n * 3), hp = new Float32Array(n * 6);
  const bc = new Float32Array(n * 4), hc = new Float32Array(n * 8);
  const bs = new Float32Array(n), hs = new Float32Array(n * 2);
  pts.forEach(([x, y, z, b, turn, size], i) => {
    const BULB_NM = tree.bulbNm * size;
    // the bulb hangs from the wire: its middle a little below it
    const c = [x / per[0], (y + BULB_NM * 0.45) / per[1], z / per[2]];
    bp.set(c, i * 3);
    bs[i] = BULB_NM * 1.7;
    hp.set(c, i * 6); hp.set(c, i * 6 + 3);
    if (!white) {
      const c = RAINBOW[turn % RAINBOW.length];
      // a colored bulb: its core a little paler, its glow the full color
      bc.set([0, 1, 2].map(k => (0.75 * c[k] + 0.25) * b * CORE).concat(1), i * 4);
      hc.set([0, 1, 2].map(k => c[k] * b * HALO * 1.1).concat(1), i * 8);
      hc.set([0, 1, 2].map(k => c[k] * b * BLOOM * 1.2).concat(1), i * 8 + 4);
    } else {
    bc.set([WARM[0] * b * CORE, WARM[1] * b * CORE, WARM[2] * b * CORE, 1], i * 4);
    hc.set([WARM[0] * b * HALO, WARM[1] * b * HALO * 0.92, WARM[2] * b * HALO * 0.75, 1], i * 8);
    hc.set([WARM[0] * b * BLOOM, WARM[1] * b * BLOOM * 0.85, WARM[2] * b * BLOOM * 0.6, 1], i * 8 + 4);
    }
    hs[i * 2] = BULB_NM * 3.2;
    hs[i * 2 + 1] = BULB_NM * 7;
  });
  bulbColors = bc; haloColors = hc;
  const right: [number, number, number] = [1 / per[0], 0, 0];
  bulbsGlow = {positions: bp, colors: new Float32Array(bc), sizesNm: bs, count: n, nmRight: right, shape: 1};
  haloGlow = {positions: hp, colors: new Float32Array(hc), sizesNm: hs, count: n * 2, nmRight: right};
}

/** Candles standing on the branches of the Christmas Eve cell (Ames 2026-12-20: "something fun for Christmas Eve, maybe
 *  like a candle lit neuron"). They light one after another from the lowest, then each flame flickers on its own. Only
 *  where the cell is looked at alone: among the whole forest they burn still, so the view is not redrawn for them. */
const CANDLES = 'holiday-candles', CANDLE_GLOW = 'holiday-candle-glow';
const CANDLE_NM = 8500, CANDLE_GAP_NM = 5200, CANDLES_IN_MS = 4500;
const FLAME = [1, 0.6, 0.16];
let candleRaf = 0, candleLast = 0;
function buildCandles(per: [number, number, number], tree: HolidayTree) {
  candleGlow = candleHalo = null;
  // Candles are wider apart than bulbs: one at each place with room for it.
  const at: number[][] = [];
  for (const p of tree.candles ?? []) {
    if (at.every(q => Math.hypot(q[0] - p[0], q[1] - p[1], (q[2] - p[2]) * 0.4) > CANDLE_GAP_NM)) at.push(p);
  }
  if (!at.length) return;
  at.sort((p, q) => q[1] - p[1]);
  const n = at.length;
  const cp = new Float32Array(n * 3), hp = new Float32Array(n * 6), cs = new Float32Array(n).fill(CANDLE_NM), hs = new Float32Array(n * 2);
  at.forEach(([x, y, z], i) => {
    cp.set([x / per[0], (y - CANDLE_NM * 0.46) / per[1], z / per[2]], i * 3);   // its foot on the branch
    const flame = [x / per[0], (y - CANDLE_NM * 0.66) / per[1], z / per[2]];
    hp.set(flame, i * 6); hp.set(flame, i * 6 + 3);
    hs[i * 2] = CANDLE_NM * 1.5; hs[i * 2 + 1] = CANDLE_NM * 3.6;
  });
  const right: [number, number, number] = [1 / per[0], 0, 0];
  candleGlow = {positions: cp, colors: new Float32Array(n * 4).fill(1), sizesNm: cs, count: n, nmRight: right, shape: 2};
  candleHalo = {positions: hp, colors: new Float32Array(n * 8).fill(1), sizesNm: hs, count: n * 2, nmRight: right};
  paintCandles(performance.now());
}
/** Each candle's light now. True while any is still to be lit. */
function paintCandles(now: number): boolean {
  if (!candleGlow || !candleHalo) return false;
  const n = candleGlow.count, s = now / 1000;
  const calm = document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let waiting = false;
  for (let i = 0; i < n; i++) {
    const u = calm ? 1 : (now - stringAt - 300 - i / n * CANDLES_IN_MS) / 450;
    if (u < 1) waiting = true;
    const lit = u <= 0 ? 0 : u < 1 ? u * (1.5 - 0.5 * u) : 1;
    const fl = calm || !forestFocus.value ? 1 : 0.87 + 0.08 * Math.sin(s * 6.1 + i * 2.1) + 0.05 * Math.sin(s * 11.7 + i * 5.3);
    const f = lit * fl;
    for (let k = 0; k < 3; k++) {
      candleGlow.colors[i * 4 + k] = FLAME[k] * f;
      candleHalo.colors[i * 8 + k] = [1, 0.62, 0.22][k] * 0.34 * f;
      candleHalo.colors[i * 8 + 4 + k] = [1, 0.5, 0.16][k] * 0.13 * f;
    }
  }
  return waiting || (!calm && !!forestFocus.value);
}
function candleFrame(now: number) {
  candleRaf = 0;
  if (!showing || !candleGlow) return;
  if (now - candleLast >= 50) {
    candleLast = now;
    const more = paintCandles(now);
    try { viewer.display?.scheduleRedraw(); } catch { /* fine */ }
    if (!more) return;
  }
  candleRaf = requestAnimationFrame(candleFrame);
}
/** The candles go into the view, unlit ones unlit, and begin to burn. */
function showCandles() {
  paintCandles(performance.now());
  setNgeGlow(candleHalo, CANDLE_GLOW);
  setNgeGlow(candleGlow, CANDLES);
  if (candleGlow && !candleRaf) candleRaf = requestAnimationFrame(candleFrame);
}

/** The menorah's flames: the shamash and tonight's candles, each a tall
 *  warm flame with a pale heart and a soft glow round it. They are made in
 *  the order they are lit: the shamash, then the newest candle first.
 *
 *  The shamash lights itself. Tonight's candles are lit by the viewer, one a
 *  press of "Light a candle" (components/MenorahBar.vue; Ames 2026-12-06). */
let flameCount = 0;
/** How many of tonight's candles the viewer has lit. */
export const candlesLit = ref(0);
/** When each flame was lit (by its place in the lighting order); none: unlit. */
let litAt: (number | undefined)[] = [], litNight = -1;
export function lightCandle() {
  if (candlesLit.value >= flameCount - 1) return;
  litAt[++candlesLit.value] = performance.now();
  if (showing && !flameRaf) flameRaf = requestAnimationFrame(flameFrame);
}
/** Every candle but the shamash goes out, to be lit again. */
export function snuffCandles() { litAt = []; candlesLit.value = 0; }
function buildFlames(per: [number, number, number], tree: HolidayTree) {
  const night = hanukkahNight();
  if (night !== litNight) { litNight = night; snuffCandles(); }
  const all = tree.flames!;
  const order = [0];
  for (let k = Math.min(night, all.length - 1); k >= 1; k--) order.push(k);
  const n = order.length, S = tree.bulbNm;
  flameCount = n;
  // each flame: its body and its heart (bulbs), and two glows
  const bp = new Float32Array(n * 6), bc = new Float32Array(n * 8), bs = new Float32Array(n * 2);
  const hp = new Float32Array(n * 6), hc = new Float32Array(n * 8), hs = new Float32Array(n * 2);
  order.forEach((k, i) => {
    const [x, y, z] = all[k];
    const body = [x / per[0], (y - S * 1.15) / per[1], z / per[2]], heart = [x / per[0], (y - S * 0.75) / per[1], z / per[2]];
    bp.set(body, i * 6); bp.set(heart, i * 6 + 3);
    bs[i * 2] = S * 2.6; bs[i * 2 + 1] = S * 1.25;
    bc.set([1 * CORE, 0.62 * CORE, 0.16 * CORE, 1], i * 8);
    bc.set([1 * CORE, 0.95 * CORE, 0.72 * CORE, 1], i * 8 + 4);
    hp.set(body, i * 6); hp.set(body, i * 6 + 3);
    hs[i * 2] = S * 5; hs[i * 2 + 1] = S * 12;
    hc.set([1 * HALO * 1.3, 0.66 * HALO * 1.3, 0.22 * HALO * 1.3, 1], i * 8);
    hc.set([1 * BLOOM * 1.6, 0.7 * BLOOM * 1.6, 0.3 * BLOOM * 1.6, 1], i * 8 + 4);
  });
  bulbColors = bc; haloColors = hc;
  const right: [number, number, number] = [1 / per[0], 0, 0];
  bulbsGlow = {positions: bp, colors: new Float32Array(bc), sizesNm: bs, count: n * 2, nmRight: right, shape: 1};
  haloGlow = {positions: hp, colors: new Float32Array(hc), sizesNm: hs, count: n * 2, nmRight: right};
}
/** The candles are lit one at a time, then every flame flickers on its own. */
let flameRaf = 0, flameLast = 0;
function flameFrame(now: number) {
  flameRaf = 0;
  if (!showing || !shownTree?.flames || !bulbsGlow || !haloGlow || !bulbColors || !haloColors) return;
  flameRaf = requestAnimationFrame(flameFrame);
  if (now - flameLast < 50) return;
  flameLast = now;
  const t = now - stringAt, s = now / 1000;
  const calm = document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  for (let i = 0; i < flameCount; i++) {
    // catching: a quick flare as the candle takes, then its steady flame
    const at = litAt[i];
    const u = i === 0 ? (t - 500) / 450 : at === undefined ? 0 : calm ? 1 : (now - at) / 450;
    const lit = u <= 0 ? 0 : u < 1 ? u * (1.5 - 0.5 * u) : 1;
    const fl = calm ? 1 : 0.86 + 0.09 * Math.sin(s * 7.3 + i * 2.1) + 0.06 * Math.sin(s * 13.7 + i * 5.3) + 0.04 * Math.sin(s * 23.1 + i);
    const f = lit * fl, g = lit * (0.92 + 0.5 * (fl - 0.86));
    for (let k = 0; k < 3; k++) {
      bulbsGlow.colors[i * 8 + k] = bulbColors[i * 8 + k] * f;
      bulbsGlow.colors[i * 8 + 4 + k] = bulbColors[i * 8 + 4 + k] * f;
      haloGlow.colors[i * 8 + k] = haloColors[i * 8 + k] * g;
      haloGlow.colors[i * 8 + 4 + k] = haloColors[i * 8 + 4 + k] * g;
    }
  }
  try { viewer.display?.scheduleRedraw(); } catch { /* fine */ }
}

/** Keep the bulbs' size on screen right as the view turns. */
function aim() {
  aimOrnaments();
  if (!bulbsGlow || !haloGlow) return;
  const per = nmPerUnit();
  const cam = per && cameraAxes(per);
  if (!per || !cam) return;
  bulbsGlow.nmRight = haloGlow.nmRight = [cam.right[0] / per[0], cam.right[1] / per[1], cam.right[2] / per[2]];
  if (candleGlow && candleHalo) candleGlow.nmRight = candleHalo.nmRight = bulbsGlow.nmRight;
}

/** One frame of the string lighting up: each bulb fades in, lowest first. */
function stringFrame() {
  raf = 0;
  if (!showing || !bulbsGlow || !haloGlow || !bulbColors || !haloColors) return;
  if (shownTree?.flames) { if (!flameRaf) flameRaf = requestAnimationFrame(flameFrame); return; }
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

/** A forest cell arrives growing out from its cell body (Ames 2026-12-07: "can you have it grow from the soma
 *  outward?"). The mesh shader's lantern light (mesh/nge_lantern.ts) does it: with no light left in the shadow, the
 *  cell is black on the black sky beyond the light's reach, and the reach widens from the cell body to the tips.
 *  growId is the cell waiting to grow or growing; its lights wait for it (check). */
let growId = '';
let growRaf = 0;
let growEnd: ReturnType<typeof setTimeout> | null = null;
let growLight: NgeLantern | null = null;
let growCells: ForestCell[] = [];
const GROW_MS = 2800, GROW_GAP_MS = 320;
/** What is to grow: one day's cell, or every cell of the whole forest, each from its own cell body, one after
 *  another (Ames 2026-12-07: "I want the cells in the forest to build in with the cool animation"). */
const growKey = () => forestFocus.value ? forestFocus.value.id : 'all';
function growStop() {
  if (growRaf) cancelAnimationFrame(growRaf);
  if (growEnd) clearTimeout(growEnd);
  growRaf = 0; growEnd = null; growId = ''; growCells = [];
  try { document.body.classList.remove('nge-tree-growing'); } catch { /* fine */ }
  if (growLight) { growLight = null; setNgeLantern(null); }
}
/** Before the cells are shown: they start unseen, so none flashes whole. */
function growHide(cell: ForestCell | null) {
  growStop();
  const per = nmPerUnit();
  const calm = document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const cells = (cell ? [cell] : forestCells.value).filter(c => c.soma);
  if (!cells.length || !per || calm) return;
  growId = growKey(); growCells = cells;
  // The Cell scan card waits for it (TreeInfoBox.vue).
  try { document.body.classList.add('nge-tree-growing'); } catch { /* fine */ }
  // each cell has its own light, at its cell body (mesh/nge_lantern.ts `per`: where, nm, and how far it reaches)
  const each = new Map<string, Float32Array>();
  for (const c of cells) each.set(`${c.id},0`, Float32Array.from([c.soma![0], c.soma![1], c.soma![2], 1]));
  growLight = {center: Float32Array.from(cells[0].soma!.map((x, k) => x / per[k])), scaleNm: Float32Array.from(per), radiusNm: 1, heightNm: 0, intensity: 1, shadow: 0, mask: null, per: each};
  setNgeLantern(growLight);
}
/** The cells have drawn: each light spreads out, then the cells are as they always are and their lights go on. */
function growStart() {
  if (growRaf || growEnd || !growLight?.per) return;
  const cells = growCells, each = growLight.per, id = growId;
  const far = cells.map(c => Math.hypot(...[0, 1, 2].map(k => Math.max(Math.abs(c.lo[k] - c.soma![k]), Math.abs(c.hi[k] - c.soma![k])))));
  // On arrival the curtain is still fading away: the growth waits for it, so its start is seen.
  const wait = TREE_VIEW && !curtainUp ? 800 : 0;
  const t0 = performance.now() + wait, total = GROW_MS + GROW_GAP_MS * (cells.length - 1);
  const done = () => { if (growId !== id) return; growStop(); check(); };
  const step = () => {
    if (growId !== id || !growLight) return;
    const t = performance.now() - t0;
    cells.forEach((c, n) => {
      const u = Math.max(0, Math.min(1, (t - n * GROW_GAP_MS) / GROW_MS));
      // the light fades out between 0.8 and 1.2 of its reach: all of the cell is inside 0.8 at the end
      each.get(`${c.id},0`)![3] = 1 + (far[n] / 0.8) * u * u * (3 - 2 * u);
    });
    try { viewer.display?.scheduleRedraw(); } catch { /* fine */ }
    if (t < total) growRaf = requestAnimationFrame(step); else done();
  };
  growRaf = requestAnimationFrame(step);
  // a page that draws no frames (a tab in the background) still ends with the whole cells
  growEnd = setTimeout(done, total + wait + 1200);
}
let shownTree: HolidayTree | null = null;
function takeDown() {
  showing = false;
  shownTree = null;
  hideOrnaments();
  setNgeGlow(null, GROUP);
  setNgeGlow(null, GLOW_GROUP);
  setNgeGlow(null, CANDLES);
  setNgeGlow(null, CANDLE_GLOW);
}
function check() {
  if (document.hidden || !viewer) return;
  const cell = holidaySeason() && !lightsHidden() ? cellOnScreen() : null;
  // From one decorated cell to the other: the first one's things come down.
  if (showing && cell && cell.tree !== shownTree) takeDown();
  // The neuron first, then its lights.
  let want = false;
  if (cell) {
    if (!seenAt) seenAt = Date.now();
    want = showing || meshDrawn(cell.ml, cell.seg) || Date.now() - seenAt > (cell.tree.edited ? MESH_WAIT_MS : 2500);
    // A forest cell grows out from its cell body first; the curtain is up for it, and its lights follow.
    if (want && growId) {
      if (growKey() === growId) { growStart(); liftTreeCurtain(); want = false; }
      else growStop();
    }
    if (!want) { if (!soon) soon = setTimeout(() => { soon = null; check(); }, 400); return; }
  } else {
    seenAt = 0;
  }
  // Forest lights off: the cells have grown in and stand plain, with no lights, ornaments or snow on them.
  if (want && cell && cell.tree.key === 'forest' && !forestLightsOn.value) { liftTreeCurtain(); want = false; }
  snowOn(viewer, want && cell && !cell.tree.flames ? {key: cell.tree.key === 'forest' ? '*' : segKey(cell.seg), tree: cell.tree, per: nmPerUnit()} : null);
  // The color switch: the string changes at once, already lit.
  if (want && showing && cell && builtPer !== `${nmPerUnit()?.join()}|${whiteLights()}|${hanukkahNight()}`) {
    const per = nmPerUnit()!;
    buildGlows(per, cell.tree); builtFor = cell.tree; builtPer = `${per.join()}|${whiteLights()}|${hanukkahNight()}`;
    if (cell.tree.flames) stringAt = performance.now();   // a new night: the candles are lit again
    // Built at full brightness: brought to where the string is now (all lit, or partway through lighting up) before
    // it is drawn, so a change in the middle of the lighting does not flash the whole string on.
    else { if (raf) { cancelAnimationFrame(raf); raf = 0; } stringFrame(); }
    aim();
    setNgeGlow(haloGlow, GLOW_GROUP);
    setNgeGlow(bulbsGlow, GROUP);
    showCandles();
    try { viewer.display?.scheduleRedraw(); } catch { /* fine */ }
  }
  if (want === showing) { if (want) aim(); return; }
  showing = want;
  if (want && cell) {
    const per = nmPerUnit();
    if (!per) { showing = false; return; }
    shownTree = cell.tree;
    const key = `${per.join()}|${whiteLights()}|${hanukkahNight()}`;
    if (builtFor !== cell.tree || builtPer !== key) { buildGlows(per, cell.tree); builtFor = cell.tree; builtPer = key; }
    stringAt = performance.now();
    // Calm screen and reduced motion: the string is simply lit.
    const calm = document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (calm) stringAt -= STRING_IN_MS * 2;
    // The bulbs are built at full brightness. They are put out before the view is given them, not on the next frame:
    // the view drew one frame of the whole string lit first (Ames 2026-12-16: "before the lights animated in, they
    // flashed on and then off, and then they animated in").
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    stringFrame();
    aim();
    setNgeGlow(haloGlow, GLOW_GROUP);
    setNgeGlow(bulbsGlow, GROUP);
    showCandles();
    if (baublesUp() && cell.tree.hooks.length) showOrnaments(viewer, per, STRING_IN_MS + 200, cell.tree);
  } else {
    takeDown();
  }
  if (showing) liftTreeCurtain();
  (window as any).__ngeNeuronLights = showing ? bulbsGlow?.count ?? 0 : 0;
  (window as any).__ngeCandles = showing ? candleGlow?.count ?? 0 : 0;
  (window as any).__ngeFlames = showing && shownTree?.flames ? flameCount : 0;
  try { viewer.display?.scheduleRedraw(); } catch { /* nothing to redraw */ }
}

/** Take the player to the lit neuron (Ames 2026-11-30: "a pop-up that can
 *  take you to a neuron that has Christmas lights on it"): to the Sandbox if
 *  need be, the cell alone, the 3D view full screen, the whole string in view
 *  and the right way up (the bulbs hang down). Turns the lights on if off. */
export async function visitLitNeuron(tree: HolidayTree = SANDBOX_TREE): Promise<boolean> {
  try { sessionStorage.setItem(TRIP_KEY, JSON.stringify({key: tree.key, at: Date.now()})); } catch { /* fine */ }
  try { if (lightsHidden()) useUserPreferencesStore().save({ hideLights: false }); } catch { /* not signed in */ }
  const isIts = (ml: any) => !ml?.archived && String(ml?.layer?.dataSources?.[0]?.spec?.url ?? '').includes(tree.layerUrl);
  if (!viewer?.layerManager?.managedLayers?.some(isIts)) {
    const ds = findDatasetBySegName(tree.layerName);
    // The dataset Pyr opens on next time stays the player's own.
    let keep: string | null = null;
    try { keep = localStorage.getItem('nge_dataset_preference'); } catch { /* fine */ }
    if (!ds || !(await switchToDataset(ds, {forJump: true, noPanel: !tree.edited}))) return false;
    try { if (!tree.edited && keep) localStorage.setItem('nge_dataset_preference', keep); } catch { /* fine */ }
  }
  for (let tries = 0; tries < 40; tries++) {
    const ml = (viewer?.layerManager?.managedLayers ?? []).find((m: any) => isIts(m) && m.layer?.displayState?.segmentationGroupState?.value?.visibleSegments);
    if (ml && nmPerUnit()) {
      if (tree.edited) await Promise.race([resolveCurrent(), new Promise(r => setTimeout(r, 4000))]);
      // The layer settles its own camera just after it mounts.
      else await new Promise(r => setTimeout(r, 500));
      const per = nmPerUnit();
      try {
        ml.setVisible?.(true);
        const g = ml.layer.displayState.segmentationGroupState.value;
        g.visibleSegments.clear();
        // The string lights up again once the cell has drawn.
        seenAt = 0;
        takeDown();
        // The forest opened on one day: that cell alone.
        const shown = tree.key === 'forest' && forestFocus.value ? [forestFocus.value.id] : tree.edited && current.length ? current : tree.ids;
        if (tree.key === 'forest') growHide(forestFocus.value);
        for (const id of shown) g.visibleSegments.add(Uint64.parseString(id));
        // The forest is seen without perspective, so nearer cells do not loom: every cell at one scale,
        // and the view's own scale bar shows (Ames 2026-12-06: "are these really drawn to scale?").
        viewer.layout.restoreState(tree.key === 'forest' ? {type: '3d', orthographicProjection: true} : '3d');
        // No axis lines across the decked cell (Ames 2026-12-01: "turn the axis lines off").
        try { viewer.showAxisLines.value = false; } catch { /* drawn as they were */ }
        viewer.projectionOrientation.restoreState([0, 0, 0, 1]);
        viewer.navigationState.position.value = Float32Array.from([0, 1, 2].map(k => tree.center[k] / per![k]));
        viewer.projectionScale.value = tree.viewNm / Math.min(per![0], per![1], per![2]);  // the whole of it, filling the view
      } catch (e) { console.warn('[lights] could not open the lit neuron:', e); return false; }
      try { sessionStorage.removeItem(TRIP_KEY); } catch { /* fine */ }
      // The share link: the tree alone, the layer's side panel shut, also
      // when the page's own start opens it a moment later.
      if (TREE_VIEW) for (const ms of [0, 1500, 4000, 8000]) setTimeout(() => { try { viewer.selectedLayer.visible = false; } catch { /* fine */ } }, ms);
      setTimeout(check, 300);
      return true;
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}
/** The forest's link: glide to one of its cells, or (null) out to all of it. */
let glide = 0;
/** A cell picked by a click in the whole forest: the forest stays as it is around it (forestFly with keep). */
let forestKept = false;
/** The last move only glided: nothing was drawn again (the card comes straight up, TreeInfoBox.vue). */
let forestGlided = false;
export const forestStays = () => forestGlided;
/** Every cell of the forest is on screen now: the whole forest, or a cell picked in it. */
export const forestIsWhole = () => !forestFocus.value || forestKept;
/** keep: the whole forest stays on screen as it is, nothing fades or is drawn again; the view centers on the cell
 *  and its card comes up (Ames 2026-12-08: "When I click a cell, I don't need all the other cells to fade away and
 *  to reload the cell and redraw it ... update the UI box with information about that cell and ... center the view
 *  on that cell"). Back to the whole forest from there is a glide too. */
export function forestFly(cell: ForestCell | null, keep = false) {
  const stay = keep || (forestKept && !cell);
  forestKept = keep && !!cell;
  forestGlided = stay;
  forestFocus.value = cell;
  // The address follows, so it can be shared or refreshed as it is (Ames 2026-12-07: "how do I share link?").
  try {
    const q = new URLSearchParams(location.search);
    if (cell) q.set('day', String(cell.day)); else q.delete('day');
    history.replaceState(history.state, '', `${location.pathname}?${q.toString()}${location.hash}`);
  } catch { /* the bar's Copy link has it */ }
  const per = nmPerUnit();
  if (!viewer || !per) return;
  // One cell looked at stands alone, in its own lights; the whole forest brings every cell back.
  const forest = TREES.find(t => t.key === 'forest');
  if (forest && !stay) {
    forestDress(cell);
    growHide(cell);
    try {
      for (const ml of treeLayers(forest)) {
        const vs = ml.layer.displayState.segmentationGroupState.value.visibleSegments;
        vs.clear();
        for (const id of cell ? [cell.id] : forest.ids) vs.add(Uint64.parseString(id));
      }
    } catch { /* every cell stays */ }
    takeDown(); builtFor = null; seenAt = 0;
    setTimeout(check, 60);
  }
  const to = forestFrame(cell);
  const p0 = Array.from(viewer.navigationState.position.value as Float32Array).slice(0, 3);
  const p1 = [0, 1, 2].map(k => to.center[k] / per[k]);
  const s0 = viewer.projectionScale.value as number, s1 = to.viewNm / Math.min(per[0], per[1], per[2]);
  const calm = document.body.classList.contains('nge-calm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now(), MS = calm ? 1 : 1500, mine = ++glide;
  // Face on again, as the forest was planted (a cell picked by a click keeps the way the forest is turned).
  if (!stay || !cell) { try { viewer.projectionOrientation.restoreState([0, 0, 0, 1]); } catch { /* as it is */ } }
  const step = () => {
    if (mine !== glide) return;
    const u = Math.min(1, (performance.now() - t0) / MS), e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
    try {
      viewer.navigationState.position.value = Float32Array.from([0, 1, 2].map(k => p0[k] + (p1[k] - p0[k]) * e));
      viewer.projectionScale.value = s0 * Math.pow(s1 / s0, e);
    } catch { return; }
    if (u < 1) requestAnimationFrame(step);
  };
  step();
}
/** In the whole forest, a click on a cell opens it: the view glides to that cell and its card follows (Ames
 *  2026-12-07: "click a mesh to load its info card and center view on that cell"). A drag still turns the forest. */
function forestCellUnderMouse(): ForestCell | null {
  const forest = TREES.find(t => t.key === 'forest');
  if (!forest || !viewer?.mouseState) return null;
  // what is under the mouse is read again now: the view only looks when it next draws
  try { viewer.mouseState.updateUnconditionally(); } catch { /* as it last was */ }
  if (!viewer.mouseState.active) return null;
  for (const ml of treeLayers(forest)) {
    try {
      const picked = viewer.mouseState.pickedRenderLayer;
      if (picked && !ml.layer.renderLayers.includes(picked)) continue;
      const sel = ml.layer.displayState.segmentSelectionState;
      if (!sel?.hasSelectedSegment) continue;
      const id = String(sel.selectedSegment);
      const cell = forestCells.value.find(c => c.id === id);
      if (cell) return cell;
    } catch { /* nothing under the mouse */ }
  }
  return null;
}
function startForestClicks() {
  let down: {x: number; y: number; t: number; cell: ForestCell | null} | null = null;
  const inView = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('.neuroglancer-rendered-data-panel');
  window.addEventListener('pointerdown', e => { down = e.button === 0 && inView(e) ? {x: e.clientX, y: e.clientY, t: Date.now(), cell: forestCellUnderMouse()} : null; }, true);
  window.addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!d || (forestFocus.value && !forestKept) || !inView(e)) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || Date.now() - d.t > 600) return;   // a drag, or a long press
    // read as the button went down: the view lets go of what is under the mouse while it is pressed
    const cell = d.cell ?? forestCellUnderMouse() ?? (seen && Math.hypot(e.clientX - seen.x, e.clientY - seen.y) < 6 ? seen.cell : null);
    if (cell && cell !== forestFocus.value) forestFly(cell, true);
  }, true);
  // a hand over a cell that can be opened
  let last = 0;
  /** The cell last seen under the mouse, and where: a click that has not moved from there opens it. */
  let seen: {x: number; y: number; cell: ForestCell} | null = null;
  window.addEventListener('pointermove', e => {
    if (e.buttons || Date.now() - last < 120) return;
    last = Date.now();
    const panel = (e.target as HTMLElement | null)?.closest?.('.neuroglancer-rendered-data-panel') as HTMLElement | null;
    if (!panel) return;
    const cell = forestFocus.value && !forestKept ? null : forestCellUnderMouse();
    seen = cell ? {x: e.clientX, y: e.clientY, cell} : null;
    panel.style.cursor = cell ? 'pointer' : '';
  }, true);
}
(window as any).__ngeForest = () => ({cells: forestCells.value.length, focus: forestFocus.value?.key ?? null});

/** The big tree: the MEC cell. */
export const visitBigTree = () => visitLitNeuron(BIG_TREE);

/** Call once the viewer exists. */
export function startNeuronLights(v: any) {
  if (viewer) return;
  viewer = v;
  if (TREE_VIEW) try { document.body.classList.add('nge-tree-view'); } catch { /* fine */ }
  onOrnamentShaken(puffAt);
  // A trip that switched datasets, cut short by the page loading again.
  try {
    const trip = JSON.parse(sessionStorage.getItem(TRIP_KEY) || 'null');
    sessionStorage.removeItem(TRIP_KEY);
    const tree = TREES.find(t => t.key === trip?.key);
    if (tree && Date.now() - trip.at < 60_000 && holidaySeason()) setTimeout(() => { void visitLitNeuron(tree); }, 1500);
  } catch { /* fine */ }
  // The share link (Ames 2026-12-01: "we need a public share link"): ?tree
  // opens straight on the big tree, signed in or not, past the login box.
  try {
    if (holidaySeason() && TREE_VIEW) {
      document.dispatchEvent(new CustomEvent('nge:dismiss-login'));
      setTimeout(async () => {
        document.dispatchEvent(new CustomEvent('nge:dismiss-login'));
        let tree = LINK_TREE();
        if (FOREST_VIEW) {
          const forest = await loadForest();
          if (forest) { TREES.push(forest); tree = forest; startForestClicks(); }
        }
        void visitLitNeuron(tree).then(ok => { if (!ok) liftTreeCurtain(); });
      }, 1500);
      // ?tree stays in the address: a refresh opens the tree again, and
      // the datasets are not reached from here (ExtensionBar.vue sends the
      // Dataset button to the sign up).
    } else liftTreeCurtain();
  } catch { /* the card still goes there */ }
  check();
  setInterval(check, 2000);
  document.addEventListener('visibilitychange', check);
  // Turning the view: the bulbs keep their size.
  // Turned by hand (quicker than the slow spin's 0.17 radians a second): the
  // ornaments swing a little.
  let lastQ: number[] | null = null, lastAt = 0;
  const turned = () => {
    const q = v.projectionOrientation?.orientation; if (!q) return;
    const now = performance.now(), dt = (now - lastAt) / 1000;
    if (lastQ && dt > 0.005 && dt < 0.3) {
      const dot = Math.min(1, Math.abs(q[0] * lastQ[0] + q[1] * lastQ[1] + q[2] * lastQ[2] + q[3] * lastQ[3]));
      const rate = 2 * Math.acos(dot) / dt;
      if (rate > 0.6) sway(Math.min(0.5, 0.18 + rate / 10));
    }
    lastQ = [q[0], q[1], q[2], q[3]]; lastAt = now;
  };
  try { v.projectionOrientation.changed.add(() => { if (showing) { aim(); snowTurned(); turned(); } }); } catch { /* sizes from the last look */ }
  // The lights switch: off or on at once, not at the next look.
  try { useUserPreferencesStore().$subscribe(() => check()); } catch { /* the next look catches it */ }
}
