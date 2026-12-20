/**
 * The advent forest (Ames 2026-12-06: "decorate a new cell each day and add
 * it to a forest"; "put them in false position but at relative size"): a
 * share link, /?tree=forest, where one more decorated cell arrives each day of
 * December. /?tree=forest&day=8 opens on that day's cell, and from there the
 * whole forest (the day's notification is to link there).
 *
 * The cells are still copies made for it (static/holidays/forest, one id
 * each, from export_forest_web.py beside the holiday cards): mouse and fly
 * cells at their true sizes, stood side by side on one ground line. What each
 * one is, and where its bulbs, ornaments and snow go, is in forest.json
 * there, so a new cell is a new mesh and a new entry, with no new code.
 *
 * A cell is in the forest from its day of December on, by the clock of
 * whoever is looking, and all of them are there for the rest of the year.
 */
import {ref} from 'vue';
import {FLY_TREE, type HolidayTree} from './holiday_trees';

type V3 = [number, number, number];
export interface ForestCell {
  id: string; day: number; key: string; name: string;
  type: string; species: string; region: string; fn: string; by: string;
  color: number; bulbs: V3[]; hooks: V3[]; snow: V3[]; lo: V3; hi: V3;
  /** Its cell body (for more than one cell, the middle of them): where it grows from as it arrives. */
  soma?: V3;
  /** Lit by candles, not bulbs (Ames 2026-12-20, for Christmas Eve: "maybe like a candle lit neuron"). */
  candles?: boolean;
  /** What its line rests on: a title and an address (the science-reviewed list). */
  src?: [string, string];
}
const param = (k: string) => { try { return new URLSearchParams(location.search).get(k); } catch { return null; } };
/** The forest is open (Ames 2026-12-06: "deploy the forest and popup"). */
export const FOREST_OPEN = true;
export const FOREST_VIEW = FOREST_OPEN && (param('tree') || '').toLowerCase() === 'forest';
/** The first and last days of December a cell arrives. */
export const FOREST_FIRST = 1, FOREST_LAST = 31;   // Ames 2026-12-06: "we need to add cells for days 1-6 too"

/** The day of December it is; 99 the rest of the year (every cell is there).
 *  On the test server ?peek=12 looks ahead. */
export function forestToday(now = new Date()): number {
  if (location.hostname.startsWith('claude-christmas-lights-dot-') || location.hostname === 'localhost') {
    const p = parseInt(param('peek') || '', 10);
    if (p > 0) return p;
  }
  return now.getMonth() === 11 ? now.getDate() : 99;
}

/** The newest day of December whose cell has arrived: today's, or the last one before it while a day's cell is still
 *  being made (report 722, toknow 2026-12-08: "Calender says 8th cell is ready, but only 7 cells as I open"). 0 if
 *  it cannot be read. */
let newest: Promise<number> | null = null;
export function forestNewestDay(): Promise<number> {
  return newest ??= (async () => {
    try {
      const r = await fetch('/holidays/forest/forest.json', {cache: 'no-cache'});
      const today = forestToday();
      const days: number[] = (await r.json()).cells.map((c: ForestCell) => c.day).filter((d: number) => d <= today);
      return days.length ? Math.max(...days) : 0;
    } catch { newest = null; return 0; }
  })();
}

/** Every cell made so far, and the ones that have arrived. */
export const forestAll = ref<ForestCell[]>([]);
export const forestCells = ref<ForestCell[]>([]);
/** The cell in view; null is the whole forest. */
export const forestFocus = ref<ForestCell | null>(null);
/** A day asked for in the address whose cell is not here: the day has not come, or its cell is still being made. */
export const forestNotYet = ref(0);

/** Where to look to see a cell, or (null) all the forest. */
export function forestFrame(cell: ForestCell | null): {center: V3; viewNm: number} {
  const cells = cell ? [cell] : forestCells.value;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const c of cells) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.lo[k]); hi[k] = Math.max(hi[k], c.hi[k]); }
  const aspect = Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight));
  // The 3D view is a close camera: what stands nearer looms larger, so the grove's depth counts toward its width.
  const viewNm = Math.max((hi[1] - lo[1]) * 1.5, (hi[0] - lo[0] + (cell ? 0 : 0.9 * (hi[2] - lo[2]))) / aspect * 1.15);
  // a little low, so the row of days along the bottom covers none of it
  return {center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 + viewNm * 0.07, (lo[2] + hi[2]) / 2], viewNm};
}

let tree: HolidayTree | null = null;
/** The decorations in view: one cell's alone when it is looked at, so its
 *  neighbors do not cross it (Ames 2026-12-06: "fix the clutter"), or every
 *  arrived cell's for the whole forest. */
export function forestDress(cell: ForestCell | null) {
  if (!tree) return;
  const cells = cell ? [cell] : forestCells.value;
  const ct1 = cells.find(c => c.key === 'ct1');
  const move = (p: number[]) => p.map((x, k) => x + ct1!.lo[k] - 20000);
  tree.strands = (ct1 ? FLY_TREE.strands.map(s => ({taut: s.taut, p: s.p.map(move)})) : []) as HolidayTree['strands'];
  tree.bulbs = cells.flatMap(c => c.key === 'ct1' || c.candles ? [] : c.bulbs);
  tree.candles = cells.flatMap(c => c.candles ? c.snow : []);   // the places facing up: a candle stands there
  tree.hooks = cells.flatMap(c => c.hooks);
  tree.snow = cells.flatMap(c => c.snow);
}
/** Read the forest and make it one decorated thing: every arrived cell's
 *  bulbs, ornaments and snow together. Null if it cannot be read. */
export async function loadForest(): Promise<HolidayTree | null> {
  if (tree) return tree;
  try {
    const r = await fetch('/holidays/forest/forest.json', {cache: 'no-cache'});
    const all: ForestCell[] = (await r.json()).cells;
    const today = forestToday();
    const here = all.filter(c => c.day <= today);
    if (!here.length) return null;
    forestAll.value = all; forestCells.value = here;
    const day = parseInt(param('day') || '', 10);
    forestFocus.value = here.find(c => c.day === day) ?? null;
    if (day && !forestFocus.value && day >= FOREST_FIRST && day <= FOREST_LAST) forestNotYet.value = day;
    const f = forestFrame(forestFocus.value);
    // The fly tree wears the strings of its own link (Ames 2026-12-06: "use the one we did as a standalone"):
    // the same cell, which there stands 20 um clear of zero on every side.
    tree = {
      key: 'forest', layerUrl: '/holidays/forest', layerName: 'holiday_forest',
      ids: here.map(c => c.id), edited: false, color: 0x2f9e5a,
      colors: Object.fromEntries(here.map(c => [c.id, c.color])),
      strands: [], bulbs: [], sag: 0.18, spacingNm: 5600, bulbNm: 3000,
      hooks: [], ornamentNm: 6500, snow: [],
      top: Math.min(...here.map(c => c.lo[1])), bottom: Math.max(...here.map(c => c.hi[1])),
      center: f.center, viewNm: f.viewNm,
    };
    forestDress(forestFocus.value);
    return tree;
  } catch (e) { console.warn('[forest] could not be read:', e); return null; }
}
