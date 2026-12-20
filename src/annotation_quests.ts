/**
 * Annotation Quests (Ames 2026-10-12): annotating a cell as a quest, apart
 * from completing it. Retina first: find and mark every cilium on a
 * starburst amacrine cell.
 *
 * The quest's record is a tab of the lab's Cilia sheet. Only the server
 * reads or writes it (ewSheetSync, functions/sheet-policy.js): the Start
 * Link and the cell's names are read for the list; the player's name is
 * written when they take a cell; their chosen status, split or merged, share
 * link, date and notes are written when they submit. Nothing here touches
 * the game's tables, stats or Achievements.
 */
import { reactive } from 'vue';
import { functionUrl } from './functions_base';
import { emitScriptEvent } from './script_api';
import { supabase } from './supabase';
import { makeLayer } from 'neuroglancer/layer';
import { parseRGBColorSpecification } from 'neuroglancer/util/color';
import imgCiliaAnnotated from './images/cilia-annotated.jpg';

export const QUEST_KEY = 'retina_cilia';
export const QUEST_DATASET = 'stroeh_mouse_retina';
export const QUEST_TITLE = 'Cilia Quest';
/** Cilia Quest 1 is retired (Ames 2026-12-18): Play, the Play window and the Quests
 *  tab lead to Cilia Quest 2 only. A Quest 1 cell already held can still be
 *  submitted or released from its tab; no new Quest 1 cells are claimed. */
export const QUEST_1_RETIRED = true;
/** The quests in the Quests tab. Cilia Quest 2 (Ames 2026-12-01): a model's
 *  centriole predictions come with each cell, and the player checks them
 *  before marking the cilium as in the first one. */
export type QuestKey = 'retina_cilia' | 'retina_cilia_v2';
export const QUEST_V2: QuestKey = 'retina_cilia_v2';
export const QUEST_V2_TITLE = 'Cilia Quest 2';
export const QUEST_V2_LEAD = 'A model marked this cell\'s centrioles. Check them, then trace the cilium.';
/** The lab's own words for the quest (Celia, 2026-10-13), shown under its name. */
export const QUEST_LEAD = 'We\'re on the hunt for primary cilia, important cellular appendages that receive and process environmental signals. Cilia serve as “antennas” that cells use to sense the chemistry of their environment. Each cell only has one primary cilium, will you be the one to find it?';
/** The lab's guide to locating and annotating cilia (opens without a sign in). */
export const QUEST_GUIDE_URL = 'https://unitc-my.sharepoint.com/:p:/g/personal/ojxjl01_cloud_uni-tuebingen_de/IQDBsH6sbIjZRY5Gc3Flt5iaAUvXSDf4QLsyamGQ72f8rOo';
/** The training video, on YouTube, starting where the cilia part begins
 *  (Ames 2026-10-13). Left empty, the instructions do not mention a video. */
/** The picture on the left of the Instructions box (Ames 2026-11-06: "an
 *  image on left that we can make/provide"): an annotated cilium on a real
 *  cell, its centerline and the two centrioles placed, Ames's screenshot of
 *  2026-11-06. Set to '' and the box shows the words across its width. */
export const QUEST_INSTRUCTIONS_IMAGE: string = imgCiliaAnnotated;
export const QUEST_INSTRUCTIONS_IMAGE_ALT = 'An annotated cilium: its basal body, daughter centriole and centerline marked in the quest\'s three layers';
export const QUEST_VIDEO_URL = 'https://www.youtube.com/watch?v=-l2-R-9vX6o&t=1525s';
/** The sheet says "ON SAC" and "OFF SAC"; players read "Starburst" (Ames 2026-10-13). */
export const cellTypeForPlayers = (t: string) => String(t || '').replace(/\bSACs?\b/g, 'Starburst');

/** The sheet's own dropdown options, character for character (read
 *  2026-10-12). The server keeps the same list and refuses anything else. */
export const QUEST_STATUSES = [
  'Cilium annotated',
  'Cilium annotated (fixation artifact)',
  'Need help',
  'Need help: One centriole missing',
  'No cilium',
  'No cilium (BB & DC clear)',
  'No cilium (BB & DC unclear; internal centriole pair)',
  'No cilium (one centriole)',
  'Skipped (low quality)',
];
export const QUEST_SPLIT_MERGED = ['Split', 'Merged'];
/** A quest that counts as done, on the profile and the leaderboard: the
 *  cilium was annotated, or there is none (Ames 2026-11-05). "Need help" and
 *  "Skipped" do not count. */
export const questCounts = (status: string | null | undefined) => /^\s*(cilium annotated|no cilium|skipped)/i.test(String(status ?? ''));
/** How many cells a player may hold at once, claimed and not completed
 *  (Ames 2026-10-13). The server keeps the same number and refuses the next. */
export const QUEST_CLAIM_LIMIT = 3;

export interface QuestRow {
  index: string;
  segmentId: string;
  soma: string;
  cellClass: string;
  cellType: string;
  startLink: string;
  status: string;
  splitMerged: string;
  link: string;
  annotator: string;
  date: string;
  notes: string;
  /** A reviewer sent this cell back and the player has not sent their update
   *  yet: it is left out of their quest counts until they do (Celia
   *  2026-11-06). Set by the server from the sheet's Review status. */
  held?: boolean;
  /** Cilia Quest 2: the cell's newest ID, the model's one or two points
   *  ("x, y, z", or '' for none), the sheet's Flag, and the answers so far. */
  latest?: string;
  predictions?: string[];
  flag?: string;
  checks?: CentrioleCheck[];
}
/** What a player says of one prediction, in the sheet's own options. */
export interface CentrioleCheck { correct: string; is: string }
/** One name for a quest cell in this browser and in saved views. The first
 *  Cilia Quest's is the cell's ID alone, as it always was; the two quests can
 *  hold the same cell, so the second's carries its quest. */
export const workId = (segmentId: string, quest: QuestKey = QUEST_KEY) => quest === QUEST_KEY ? segmentId : quest + '.' + segmentId;
export const activeWorkId = (a: { segmentId: string; quest?: QuestKey }) => workId(a.segmentId, a.quest);

/** Letters and digits only, lower case: the server matches names the same way. */
export const nameKey = (v: string | null | undefined) => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

async function call(quest: QuestKey, action: string, body: Record<string, unknown> = {}): Promise<any> {
  let token: string | null = null;
  try { token = JSON.parse(localStorage.getItem('auth_token_v2_https://global.daf-apis.com/sticky_auth') || '{}').accessToken || null; } catch { /* signed out */ }
  if (!token) throw new Error('Sign in to take a quest.');
  const response = await fetch(functionUrl('ewSheetSync'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ quest, action, token, ...body }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'The quest sheet could not be reached.');
  return result;
}

/** The last list read, shared by the Quests tab, the Cell Library's tab
 *  count and the profile, so one read serves all three. */
const freshState = () => reactive({ rows: [] as QuestRow[], you: '', loaded: false, counts: null as QuestCounts | null });
const questStates = { retina_cilia: freshState(), retina_cilia_v2: freshState() };
export const questState = questStates.retina_cilia;
/** The rows, and `you`: the name the sheet carries for this player (the
 *  server writes it, so it is the one to match rows against).
 *
 *  Callers that ask while a read is under way share it. The library's tab
 *  count and the Quests tab both ask as the library opens, and the server
 *  allows each player a limited number of reads a day (the anonymous tier,
 *  60), so one request must serve them all. For the same reason a read
 *  that finished within the last three seconds answers the next caller (the
 *  tab mounting just after the library's own read). A write starts the next
 *  read afresh, and only the newest read sets the shared state. */
/** The rest of the tab, counted (Ames 2026-11-20): the server sends only the
 *  first open cells and the player's own rows, so these say how many there are
 *  in all. `taken` and `done` are other players' cells. Null from a server
 *  that still sends every row: the rows are then the whole tab. */
export interface QuestCounts { open: number; taken: number; done: number; total: number }
type QuestList = { rows: QuestRow[]; you: string; counts: QuestCounts | null };
const countsFrom = (c: any): QuestCounts | null => c && typeof c === 'object' && ['open', 'taken', 'done', 'total'].every(k => Number.isFinite(c[k]))
  ? { open: c.open, taken: c.taken, done: c.done, total: c.total } : null;
type Reading = { listing: Promise<QuestList> | null; seq: number; last: { at: number; value: QuestList } | null };
const reading: Record<QuestKey, Reading> = { retina_cilia: { listing: null, seq: 0, last: null }, retina_cilia_v2: { listing: null, seq: 0, last: null } };
const LIST_REUSE_MS = 3000;
export function listQuests(quest: QuestKey = QUEST_KEY): Promise<QuestList> {
  const at = reading[quest], state = questStates[quest];
  if (at.listing) return at.listing;
  if (at.last && Date.now() - at.last.at < LIST_REUSE_MS) return Promise.resolve(at.last.value);
  const seq = ++at.seq;
  const mine: Promise<QuestList> = (async () => {
    const r = await call(quest, 'quest_list');
    const out = { rows: Array.isArray(r.rows) ? r.rows : [], you: typeof r.you === 'string' ? r.you : '', counts: countsFrom(r.counts) };
    if (seq === at.seq) {
      state.rows = out.rows;
      state.you = out.you;
      state.counts = out.counts;
      state.loaded = true;
      at.last = { at: Date.now(), value: out };
    }
    return out;
  })();
  at.listing = mine;
  const clear = () => { if (at.listing === mine) at.listing = null; };
  mine.then(clear, clear);
  return mine;
}
/** A read under way was started before this write: the next one starts afresh. */
async function writing<T>(quest: QuestKey, write: Promise<T>): Promise<T> {
  const fresh = () => { const at = reading[quest]; at.listing = null; at.last = null; at.seq++; };
  fresh();
  try { return await write; } finally { fresh(); }
}
/** Cells nobody holds and nobody has completed: what there is to claim. */
export function questOpenCount(): number {
  return questState.counts?.open ?? questState.rows.filter(r => !r.annotator && !r.status).length;
}
/** Player scripts hear quest claims, releases and submits like cell ones
 *  (toknow #611: a Cilia Quest claim sent no claim event). taskId is null:
 *  a quest cell has no task; kind says it is a quest. */
function tellScripts(event: 'claim' | 'release' | 'complete', segmentId: string) {
  emitScriptEvent(event, { taskId: null, cellId: String(segmentId), dataset: QUEST_DATASET, kind: 'quest' });
}
/** What the server needs to find the row: the second quest's rows are found by
 *  Index and Soma Coords, never by the segment ID, which changes with edits. */
const which = (r: QuestRow, quest: QuestKey) => quest === QUEST_KEY ? { segmentId: r.segmentId } : { segmentId: r.segmentId, index: r.index, soma: r.soma };
export async function claimQuest(r: QuestRow, quest: QuestKey = QUEST_KEY) {
  const out = await writing(quest, call(quest, 'quest_claim', which(r, quest)));
  tellScripts('claim', r.segmentId);
  return out;
}
export async function releaseQuest(r: QuestRow, quest: QuestKey = QUEST_KEY) {
  const out = await writing(quest, call(quest, 'quest_release', which(r, quest)));
  tellScripts('release', r.segmentId);
  // A released cell goes back to the queue as it came: claimed again, it
  // opens fresh, without the marks placed before (toknow, report 635).
  await forgetQuestWork(workId(r.segmentId, quest));
  if (quest === QUEST_V2) forgetChecks(r);
  return out;
}
export interface QuestAnswer { status: string; splitMerged: string; link: string; notes: string; checks?: CentrioleCheck[]; basal?: string; daughter?: string }
export async function submitQuest(r: QuestRow, done: QuestAnswer, quest: QuestKey = QUEST_KEY) {
  const out = await writing(quest, call(quest, 'quest_submit', { ...which(r, quest), ...done }));
  tellScripts('complete', r.segmentId);
  if (quest === QUEST_V2) forgetChecks(r);
  return out;
}

/**
 * The lab's Start Link opens with its own annotation layers (Basal body,
 * Daugther centriole, the lab's spelling). Once the state is in, the layers
 * get the game's colours, and a line layer for the cilium's centerline is
 * added when the view has none (Ames 2026-10-13: "we need the cilium
 * centerline annotation layer added as well, and nicer colours"). Nothing of
 * the lab's is removed; a share link carries the colours along. One layer is
 * renamed: the lab's "Daugther centriole" becomes "Daughter centriole"
 * (tiikerikani, report 689; Ames 2026-12-06: "deploy it"), in a cell just
 * opened and in saved work alike, so a share link submitted from now on
 * carries the corrected name. The game itself finds these layers by
 * /centriole/ and /basal/, never by the exact spelling.
 */
export const DAUGHTER_LAYER = 'Daughter centriole';
const DAUGHTER_TYPO = /daugther/i;
/** The colour key the top bar uses (src/data/toolbar-icons.ts): Highlight's
 *  green, the cut tool's red, the trophy gold (Ames 2026-10-13). In the order
 *  the layers are put in: centerline, daughter centriole, basal body. */
export const QUEST_LAYER_COLORS: { match: RegExp; color: string }[] = [
  { match: /cent(er|re)line|cilium/i, color: '#7CFFB2' }, // green
  // Not "Predicted centrioles", Cilia Quest 2's own layer: the swap and the
  // marks would take the model's points for the player's.
  { match: /^(?!.*(predict|unspecified)).*centriole/i, color: '#e06060' }, // red
  { match: /basal/i, color: '#f5d142' },                 // gold
];
/** The model's points (Cilia Quest 2), in the game's light blue. */
export const PREDICTED_LAYER = /predicted centriole/i;
export const PREDICTED_COLOR = '#7ecaff';
/** A prediction the player called an Unspecified Centriole: a centriole, but not
 *  clear which one (Celia D, report 769, from the lab's talk with Jan). Its own
 *  orange layer, made when one is first chosen, so the reviewers see it. */
export const UNSPECIFIED_LAYER_NAME = 'Unspecified centriole';
export const UNSPECIFIED_LAYER = /unspecified/i;
export const UNSPECIFIED_COLOR = '#ff9a3c';
/** What the sheet's Centriole N is... column says for one (Celia D, report 769). */
export const UNSPECIFIED_WORDS = 'Unspecified Centriole';
/** Spelled as the lab's own views spell it ("Cilium centerline", read from
 *  its example views 2026-10-13), so whatever of the lab's reads a share link
 *  by layer name finds the centerline where it expects it. */
export const CENTERLINE_LAYER = 'Cilium centerline';
/** The layers in the view right now, to tell the Start Link's fresh ones
 *  from what was there before it loaded (see dressQuestLayers). */
export function layerSnapshot(): Set<any> {
  try { return new Set((window as any)['viewer']?.layerManager?.managedLayers ?? []); } catch { return new Set(); }
}
export async function dressQuestLayers(before?: Set<any>): Promise<{ colored: string[]; added: boolean }> {
  const out = { colored: [] as string[], added: false };
  const viewer: any = (window as any)['viewer'];
  if (!viewer?.layerManager) return out;
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const layers = (): any[] => viewer.layerManager.managedLayers ?? [];
  const isAnnotation = (ml: any) => ml?.layer?.type === 'annotation' || ml?.layer?.constructor?.type === 'annotation';
  const lab = () => layers().filter(ml => isAnnotation(ml) && /basal|centriole/i.test(ml.name));
  // The Start Link's state loads in the background and REPLACES every layer
  // with a fresh one, so colouring what is on screen at the moment of the
  // click is undone a moment later. Wait for lab layers that were not there
  // before the link was opened (or, when the view already had this very
  // state, give up waiting after six seconds and dress what is there).
  const fresh = () => { const f = lab(); return f.length > 0 && (!before || f.some(ml => !before.has(ml))); };
  for (let i = 0; i < 60 && !fresh(); i++) await sleep(100);
  await sleep(300);  // the restore makes its layers in one go; let it finish
  console.info('[quests] dressing layers:', layers().map(ml => `${ml.name}:${ml.layer?.type ?? ml.layer?.constructor?.type ?? '?'}`).join(', '), lab().length ? '' : '(no lab layers found)');
  // The lab's saved states open the Selection panel on the right (Ames
  // 2026-10-13: "it's opening a selection side panel when I claim"). Close
  // it; the layer's own panel, with the annotation list, stays as saved.
  try { const vis = viewer.selectionDetailsState?.location?.watchableVisible; if (vis && vis.value) vis.value = false; } catch { /* no such panel */ }
  if (!lab().length) return out;
  for (const ml of layers()) {
    if (!isAnnotation(ml)) continue;
    if (DAUGHTER_TYPO.test(ml.name) && !layers().some(o => o !== ml && o.name === DAUGHTER_LAYER)) {
      try { ml.name = DAUGHTER_LAYER; } catch (e) { console.warn('[quests] could not rename layer', ml.name, e); }
    }
    const rule = PREDICTED_LAYER.test(ml.name) ? { color: PREDICTED_COLOR } : UNSPECIFIED_LAYER.test(ml.name) ? { color: UNSPECIFIED_COLOR } : QUEST_LAYER_COLORS.find(q => q.match.test(ml.name));
    if (!rule) continue;
    try { ml.layer.annotationDisplayState.color.value = parseRGBColorSpecification(rule.color); out.colored.push(ml.name); }
    catch (e) { console.warn('[quests] could not colour layer', ml.name, e); }
  }
  if (!layers().some(ml => isAnnotation(ml) && /cent(er|re)line/i.test(ml.name))) {
    try {
      const managed = makeLayer(viewer.layerSpecification, CENTERLINE_LAYER, {
        type: 'annotation', source: 'local://annotations', annotations: [],
        // The centerline is a polyline, the lab's own annotation for it.
        annotationColor: QUEST_LAYER_COLORS[0].color, tool: 'annotatePolyline',
      });
      viewer.layerSpecification.add(managed);
      out.added = true;
    } catch (e) { console.warn('[quests] could not add the centerline layer:', e); }
  }
  // The order of the tabs: centerline, daughter centriole, basal body, from
  // the first of them onward; every other layer keeps its place.
  try {
    const all = layers();
    const quest = QUEST_LAYER_COLORS.map(q => all.find(ml => isAnnotation(ml) && q.match.test(ml.name))).filter(Boolean);
    if (quest.length > 1) {
      const base = Math.min(...quest.map(ml => all.indexOf(ml)));
      quest.forEach((ml, i) => {
        const now = viewer.layerManager.managedLayers.indexOf(ml);
        if (now >= 0 && now !== base + i) viewer.layerManager.reorderManagedLayer(now, base + i);
      });
    }
  } catch (e) { console.warn('[quests] could not order the layers:', e); }
  return out;
}

/** Annotation points in the view right now: the local annotation layers'
 *  points, lines and the rest, counted. A share link carries exactly these. */
export function annotationCountInView(): number {
  try {
    const viewer: any = (window as any)['viewer'];
    let n = 0;
    // The layers as they are, from the viewer itself.
    for (const ml of viewer?.layerManager?.managedLayers ?? []) {
      const layer = ml?.layer;
      // The model's points are not the player's.
      if (!layer || layer.type !== 'annotation' || PREDICTED_LAYER.test(ml.name)) continue;
      const local = layer.localAnnotations?.toJSON?.();
      const pending = Array.isArray(layer.localAnnotationsJson) ? layer.localAnnotationsJson.length : 0;
      n += Array.isArray(local) && local.length ? local.length : pending;
    }
    if (n > 0) return n;
    // Otherwise what a share link would carry: the saved state.
    const layers: any[] = viewer?.state?.toJSON?.()?.layers ?? [];
    return layers.filter(l => l && l.type === 'annotation' && Array.isArray(l.annotations) && !PREDICTED_LAYER.test(String(l.name)))
      .reduce((m, l) => m + l.annotations.length, 0);
  } catch { return 0; }
}

// ── The quest being worked on, and its saved work (2026-10-14) ───────────
// A player's report: "It's hard to tell which quest you are currently working
// on because there's no association between your cell ID and the Quest name.
// If you lay down points and then reopen the Quest you are on it will remove
// your work. Can we have it indicate which quest is currently active, and
// also be able to save the work on your current quest (like BCs have)?"
// Claimed cells keep a view per claim (CellLibraryPanel.vue, "Each claim
// keeps its own view"); quests now do the same:
//   * The active quest is the one last claimed or opened, kept per browser.
//   * Open on the active quest, with its layers on screen, only goes to the
//     cell: nothing is reloaded, so nothing placed is lost.
//   * Each quest cell's view is saved to the player's own private saved views
//     (user_views, the table "Pick up where you left off" uses) under the key
//     quest.<quest>.<cell>, which the data gateway already accepts. It is
//     saved when its annotations change (not on every camera move), before
//     another quest is opened, before Submit, and on Save.
//   * Open brings a cell's saved view back before the lab's Start Link.

export interface ActiveQuest { segmentId: string; index: string; label: string; quest?: QuestKey }
const ACTIVE_KEY = 'nge-quest-active';
/** Which quest this browser tab has on screen: set when one is opened, so a
 *  reload of the same tab still knows (the view itself is in the address). */
const ON_SCREEN_KEY = 'nge-quest-on-screen';
const WORK_PREFIX = 'quest.' + QUEST_KEY + '.';
const MAX_WORK_BYTES = 240 * 1024;  // the gateway's own limit for a saved view
const WORK_QUIET_MS = 4000;         // save this long after the last change
const WORK_MIN_GAP_MS = 15000;      // and at most this often

function readActive(): ActiveQuest | null {
  try {
    const v = JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null');
    return v && typeof v.segmentId === 'string' && /^\d+$/.test(v.segmentId) ? v : null;
  } catch { return null; }
}

export const questWork = reactive({
  active: readActive() as ActiveQuest | null,
  /** When each cell's saved work was last written (ms), as read or saved. */
  savedAt: {} as Record<string, number>,
  /** The cell being saved right now, or ''. */
  saving: '',
  /** The cell being opened right now, or ''. Nothing is saved meanwhile: the
   *  view on screen may still be the quest before it. */
  opening: '',
  error: '',
});

/** The quest the Quests tab and Play show: Cilia Quest 2, unless the player
 *  has since picked Quest 1 in the tab or on the Play card (Ames 2026-12-14:
 *  "we are defaulting everything to Cilia Quest 2 instead of 1"). The key is
 *  new, so picks made before then do not hold anyone on Quest 1; a Quest 1
 *  cell in hand stays the player's and is one click away. */
const PICK_KEY = 'nge_quest_pick_v2';
export const questPicked = reactive({ key: ((): QuestKey => {
  if (QUEST_1_RETIRED) return QUEST_V2;
  try { return localStorage.getItem(PICK_KEY) === 'cilia' ? QUEST_KEY : QUEST_V2; } catch { return QUEST_V2; }
})() });
export function pickQuest(key: QuestKey) {
  questPicked.key = key;
  try { localStorage.setItem(PICK_KEY, key === QUEST_V2 ? 'cilia2' : 'cilia'); } catch { /* private window */ }
}

const workKey = (id: string) => id.includes('.') ? 'quest.' + id : WORK_PREFIX + id;

export function setActiveQuest(a: ActiveQuest | null) {
  questWork.active = a;
  if (a) pickQuest(a.quest ?? QUEST_KEY);
  questWork.error = '';
  try { a ? localStorage.setItem(ACTIVE_KEY, JSON.stringify(a)) : localStorage.removeItem(ACTIVE_KEY); } catch { /* a private window */ }
}
export function markQuestOnScreen(segmentId: string | null) {
  try { segmentId ? sessionStorage.setItem(ON_SCREEN_KEY, segmentId) : sessionStorage.removeItem(ON_SCREEN_KEY); } catch { /* a private window */ }
}

/** This cell's quest is the one on screen: it was opened in this tab and the
 *  lab's layers are still in the view. */
export function questOnScreen(segmentId: string): boolean {
  try {
    if (sessionStorage.getItem(ON_SCREEN_KEY) !== segmentId) return false;
    const layers: any[] = (window as any)['viewer']?.layerManager?.managedLayers ?? [];
    return layers.some(ml => (ml?.layer?.type === 'annotation' || ml?.layer?.constructor?.type === 'annotation') && /basal|centriole/i.test(ml.name));
  } catch { return false; }
}

/** What has been placed: every local annotation layer's annotations. Camera
 *  moves do not change it, so they do not cause a save. */
function workSignature(): string {
  try {
    const parts: string[] = [];
    for (const ml of (window as any)['viewer']?.layerManager?.managedLayers ?? []) {
      const anns = ml?.layer?.localAnnotations?.toJSON?.();
      if (Array.isArray(anns)) parts.push(ml.name + ':' + JSON.stringify(anns));
    }
    return parts.join('|');
  } catch { return ''; }
}
let lastSavedSig = '';
/** The work on screen counts as saved as it is (just opened, or just restored). */
export function markQuestWorkClean() { lastSavedSig = workSignature(); }

/** Save the view on screen as this cell's quest work. */
export async function saveQuestWork(segmentId: string): Promise<boolean> {
  const viewer: any = (window as any)['viewer'];
  let state: any;
  try { state = viewer?.state?.toJSON?.(); } catch { state = null; }
  if (!state) return false;
  if (JSON.stringify(state).length > MAX_WORK_BYTES) { questWork.error = 'This view is too large to save.'; return false; }
  const sig = workSignature();
  questWork.saving = segmentId;
  try {
    const { error } = await supabase.from('user_views').upsert({ dataset: workKey(segmentId), state }, { onConflict: 'user_id,dataset' });
    if (error) throw new Error(error.message);
    questWork.savedAt = { ...questWork.savedAt, [segmentId]: Date.now() };
    questWork.error = '';
    lastSavedSig = sig;
    return true;
  } catch (e: any) {
    questWork.error = 'Your work could not be saved: ' + (e?.message || e);
    return false;
  } finally {
    if (questWork.saving === segmentId) questWork.saving = '';
  }
}

/** Drop this cell's saved quest work. Nothing breaks when it cannot be. */
export async function forgetQuestWork(segmentId: string): Promise<void> {
  try {
    await supabase.from('user_views').delete().eq('dataset', workKey(segmentId));
    const { [segmentId]: _gone, ...rest } = questWork.savedAt;
    questWork.savedAt = rest;
  } catch (e) { console.warn('[quests] saved work was not dropped:', e); }
}

/** This cell's saved quest work, or null when there is none. */
export async function loadQuestWork(segmentId: string): Promise<any | null> {
  const { data, error } = await supabase.from('user_views').select('state,updated_at').eq('dataset', workKey(segmentId)).maybeSingle();
  if (error) throw new Error(error.message);
  const st = (data as any)?.state;
  if (!st || typeof st !== 'object') return null;
  const at = Date.parse((data as any)?.updated_at || '');
  if (Number.isFinite(at)) questWork.savedAt = { ...questWork.savedAt, [segmentId]: at };
  return st;
}

/** When each cell's work was saved, for the list: one read, no views. */
export async function readSavedQuestWork(): Promise<void> {
  try {
    const { data, error } = await supabase.from('user_views').select('dataset,updated_at');
    if (error || !Array.isArray(data)) return;
    const next: Record<string, number> = {};
    for (const row of data as any[]) {
      if (typeof row?.dataset !== 'string') continue;
      const id = row.dataset.startsWith(WORK_PREFIX) ? row.dataset.slice(WORK_PREFIX.length)
        : row.dataset.startsWith('quest.' + QUEST_V2 + '.') ? row.dataset.slice('quest.'.length) : '';
      const at = Date.parse(row.updated_at || '');
      if (id && Number.isFinite(at)) next[id] = at;
    }
    questWork.savedAt = { ...next, ...Object.fromEntries(Object.entries(questWork.savedAt).filter(([k, v]) => !next[k] || v > next[k])) };
  } catch { /* the list still works without it */ }
}

/**
 * Leaving the quest on screen for another cell (annkri #142, reproduced by
 * Ames 2026-10-15). A jump to a claimed cell kept the quest's three layers,
 * so the quest still counted as on screen and its autosave went on saving
 * the other cell's view as the quest cell's work; reopening the quest then
 * brought back the wrong view. Now the quest work is saved as it is (the view
 * is read before anything changes), the quest's own annotation layers are
 * taken out, and the quest is marked off screen, which stops its autosave.
 * Reopening it from the Quests tab brings the saved work back as before.
 */
export function leaveQuestFor(segId: string | null | undefined) {
  const a = questWork.active;
  if (questWork.opening || (a && segId && segId === a.segmentId)) return;
  if (a && questOnScreen(activeWorkId(a))) {
    // saveQuestWork reads the view before its first await, so this is the quest.
    if (workSignature() !== lastSavedSig) void saveQuestWork(activeWorkId(a));
    markQuestOnScreen(null);
  }
  // The quest's layers go even when this tab does not count the quest as on
  // screen (a new tab, a link that carried them): annkri 2026-10-16 still had
  // them on cells she only looked at, and in a claim's saved view.
  try {
    const lm = (window as any)['viewer']?.layerManager;
    const isAnnotation = (ml: any) => ml?.layer?.type === 'annotation' || ml?.layer?.constructor?.type === 'annotation';
    for (const ml of [...(lm?.managedLayers ?? [])]) {
      if (isAnnotation(ml) && (PREDICTED_LAYER.test(ml.name) || QUEST_LAYER_COLORS.some(q => q.match.test(ml.name)))) lm.removeManagedLayer(ml);
    }
  } catch (e) { console.warn('[quests] could not take the quest layers out:', e); }
}

/** Save the active quest's work a few seconds after its annotations change,
 *  for as long as it is on screen. Started once, with the viewer (main.ts). */
let watching = false;
export function startQuestWorkWatch(viewer: any, userId: () => string | null) {
  if (watching || !viewer?.state?.changed) return;
  watching = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSaveAt = 0;
  const maybeSave = async () => {
    timer = null;
    const a = questWork.active;
    if (!a || !userId() || !questOnScreen(activeWorkId(a)) || questWork.saving || questWork.opening) return;
    const sig = workSignature();
    if (!sig || sig === lastSavedSig) return;
    const wait = WORK_MIN_GAP_MS - (Date.now() - lastSaveAt);
    if (wait > 0) { timer = setTimeout(maybeSave, wait); return; }
    lastSaveAt = Date.now();
    await saveQuestWork(activeWorkId(a));
  };
  // Any jump to another cell leaves the quest first (src/store.ts jumpToCell).
  document.addEventListener('nge:leaving-for-cell', (e: Event) => leaveQuestFor((e as CustomEvent).detail?.segId));
  viewer.state.changed.add(() => {
    const a = questWork.active;
    if (!a || !questOnScreen(activeWorkId(a))) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(maybeSave, WORK_QUIET_MS);
  });
}

/**
 * The Basal body and Daughter centriole layers, when both are in the view
 * with something in them to trade. For the quest bar's swap button
 * (toknow's idea, report 622: a wrong guess at which centriole is which
 * meant deleting both points and placing them again).
 */
function centrioleSources(): { basal: any; daughter: any } | null {
  const viewer: any = (window as any)['viewer'];
  const layers: any[] = viewer?.layerManager?.managedLayers ?? [];
  const find = (re: RegExp) => layers.find(ml => !ml.archived && re.test(ml.name) && ml.layer?.localAnnotations)?.layer?.localAnnotations;
  const basal = find(/basal/i);
  const daughter = find(/^(?!.*(predict|unspecified)).*centriole/i);
  return basal && daughter ? { basal, daughter } : null;
}
/** The orange Unspecified centriole layer's annotations, made if `make` and not there yet. */
function unspecifiedSource(make: boolean): any {
  const viewer: any = (window as any)['viewer'];
  const layers: any[] = viewer?.layerManager?.managedLayers ?? [];
  const ml = layers.find(l => !l.archived && UNSPECIFIED_LAYER.test(l.name) && l.layer?.localAnnotations);
  if (ml || !make || !viewer?.layerSpecification) return ml?.layer?.localAnnotations ?? null;
  try {
    viewer.layerSpecification.add(makeLayer(viewer.layerSpecification, UNSPECIFIED_LAYER_NAME, {
      type: 'annotation', source: 'local://annotations', annotations: [], annotationColor: UNSPECIFIED_COLOR, tool: 'annotatePoint',
    }));
  } catch (e) { console.warn('[quests] could not add the Unspecified centriole layer:', e); return null; }
  return (viewer.layerManager.managedLayers as any[]).find(l => UNSPECIFIED_LAYER.test(l.name))?.layer?.localAnnotations ?? null;
}
function annotationsOf(src: any): any[] {
  const out: any[] = [];
  try { for (const a of src) out.push(a); } catch { /* none */ }
  return out;
}
/** Whether both layers are in the view (the swap button shows). */
export function hasCentrioleLayers(): boolean { return !!centrioleSources(); }
/** Whether the swap has anything to do: both layers there, a mark in at least one. */
export function canSwapCentrioles(): boolean {
  const s = centrioleSources();
  return !!s && (annotationsOf(s.basal).length + annotationsOf(s.daughter).length) > 0;
}
/** Trade every mark between the Basal body and Daughter centriole layers.
 *  Returns how many marks moved. */
export function swapCentrioles(): number {
  const s = centrioleSources();
  if (!s) return 0;
  const fromBasal = annotationsOf(s.basal);
  const fromDaughter = annotationsOf(s.daughter);
  // A layer's marks carry values for that layer's own properties; a mark
  // moved over takes the other layer's, at their defaults where they differ.
  const fit = (a: any, dest: any) => {
    const specs: any[] = dest.properties?.value ?? dest.properties ?? [];
    const same = Array.isArray(a.properties) && a.properties.length === specs.length;
    return { ...a, properties: same ? a.properties : specs.map((p: any) => p?.default ?? 0) };
  };
  const clear = (src: any, list: any[]) => {
    for (const a of list) { const ref = src.getReference(a.id); try { src.delete(ref); } finally { ref.dispose(); } }
  };
  clear(s.basal, fromBasal);
  clear(s.daughter, fromDaughter);
  for (const a of fromBasal) s.daughter.add(fit(a, s.daughter), true).dispose();
  for (const a of fromDaughter) s.basal.add(fit(a, s.basal), true).dispose();
  return fromBasal.length + fromDaughter.length;
}

// ── Cilia Quest 2: the model's centrioles, checked (Ames 2026-12-01) ────────
// Each prediction is answered Yes, No or Unspecified Centriole (kept as "unsure"); a Yes says which centriole it
// is (one choice of four on screen, CentrioleCheck.vue). A confirmed one is put into its layer for the player, under an id of its
// own, so changing the answer moves it or takes it out again. Answers are kept
// in this browser until the quest is submitted.
export const CHECK_YES = 'Yes', CHECK_NO = 'No', CHECK_UNSURE = 'unsure';
export const ROLE_BASAL = 'The basal body', ROLE_DAUGHTER = 'The daughter centriole';
const CHECKS_KEY = 'nge-quest-checks-v1';
const readChecks = (): Record<string, CentrioleCheck[]> => {
  try { const v = JSON.parse(localStorage.getItem(CHECKS_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
};
const checkDrafts = reactive<Record<string, CentrioleCheck[]>>(readChecks());
function keepChecks() { try { localStorage.setItem(CHECKS_KEY, JSON.stringify(checkDrafts)); } catch { /* a private window */ } }
function forgetChecks(r: QuestRow) { if (r.index in checkDrafts) { delete checkDrafts[r.index]; keepChecks(); } }
/** The answers for a cell: this browser's, else the sheet's once the cell is
 *  submitted, else none. Before a submit the sheet's are not the player's:
 *  the Main tab comes with "unsure" in every row, which showed C1 and C2 as
 *  answered on a cell just opened (toknow, report 693). */
export function checksFor(r: QuestRow): CentrioleCheck[] {
  const kept = Array.isArray(checkDrafts[r.index]) ? checkDrafts[r.index] : r.status ? r.checks ?? [] : [];
  return [0, 1].map(i => ({ correct: kept[i]?.correct || '', is: kept[i]?.is || '' }));
}
export function setCheck(r: QuestRow, i: number, change: Partial<CentrioleCheck>) {
  const all = checksFor(r);
  all[i] = { ...all[i], ...change };
  if (all[i].correct !== CHECK_YES) all[i].is = '';
  checkDrafts[r.index] = all;
  keepChecks();
}
/** "x, y, z" as numbers, or null. */
export function pointOf(v: string | undefined): number[] | null {
  const n = String(v ?? '').match(/\d+(?:\.\d+)?/g);
  return n && n.length === 3 ? n.map(Number) : null;
}
export const predictionCount = (r: QuestRow) => (r.predictions ?? []).filter(p => !!pointOf(p)).length;
/** Two Yeses given the same role. */
export function sameRole(r: QuestRow): boolean {
  const [a, b] = checksFor(r);
  return !!a.is && a.is === b.is && a.is !== CHECK_UNSURE;
}
/** What is still to answer before this cell can be submitted, or ''. */
export function checksProblem(r: QuestRow): string {
  const all = checksFor(r);
  for (let i = 0; i < 2; i++) {
    if (!pointOf(r.predictions?.[i])) continue;
    if (!all[i].correct) return `Still to check: centriole ${i + 1}.`;
    if (all[i].correct === CHECK_YES && !all[i].is) return `Still to say: which one centriole ${i + 1} is.`;
  }
  return sameRole(r) ? `Only one can be the ${all[0].is === ROLE_BASAL ? 'basal body' : 'daughter centriole'}.` : '';
}
const confirmedId = (i: number) => `pyr-centriole-${i + 1}`;
/** Go to a prediction: its center, as the lab's link places it. */
export function goToPrediction(r: QuestRow, i: number) {
  const p = pointOf(r.predictions?.[i]);
  try { if (p) (window as any)['viewer'].navigationState.position.value = Float32Array.from(p.map(v => Math.floor(v) + 0.5)); } catch { /* the view stays */ }
}
/** Put each confirmed prediction in its layer, and take out any that no longer
 *  belongs there. False when the layers are not in yet. One the player moved
 *  stays where they put it. */
export function placeConfirmed(r: QuestRow, tries = 0): boolean {
  const s = centrioleSources();
  if (!s) return false;
  const all = checksFor(r);
  let notReady = false;
  for (let i = 0; i < 2; i++) {
    const p = pointOf(r.predictions?.[i]), id = confirmedId(i);
    const unspec = !!p && all[i].correct === CHECK_UNSURE;
    const u = unspecifiedSource(unspec);
    // A layer just made has no annotations to write to for a moment; come back for it
    // (the point used to vanish: out of Daughter, never into orange; found 2026-12-18).
    if (unspec && !u) { notReady = true; continue; }
    const home = !p ? null : unspec ? u : all[i].correct !== CHECK_YES ? null : all[i].is === ROLE_BASAL ? s.basal : all[i].is === ROLE_DAUGHTER ? s.daughter : null;
    for (const src of [s.basal, s.daughter, u]) {
      if (!src || src === home || !src.get(id)) continue;
      const ref = src.getReference(id);
      try { src.delete(ref); } finally { ref.dispose(); }
    }
    if (!home || !p || home.get(id)) continue;
    const specs: any[] = home.properties?.value ?? home.properties ?? [];
    home.add({
      type: 0 /* a point */, id, point: Float32Array.from(p.map(v => Math.floor(v) + 0.5)),
      relatedSegments: (home.relationships ?? []).map(() => []), properties: specs.map((q: any) => q?.default ?? 0),
    }, true).dispose();
  }
  if (notReady && tries < 15) setTimeout(() => placeConfirmed(r, tries + 1), 200);
  return true;
}
/** The player's own marks in each layer, "x, y, z" ("; " between several):
 *  every point that is not a confirmed prediction where the model put it. */
export function ownMarks(r: QuestRow): { basal: string; daughter: string } {
  const s = centrioleSources();
  const read = (src: any) => annotationsOf(src)
    .filter(a => a?.point && a.point.length === 3)
    .filter(a => {
      const i = [0, 1].find(n => confirmedId(n) === a.id);
      const p = i === undefined ? null : pointOf(r.predictions?.[i]);
      return !p || p.some((v, k) => Math.floor(a.point[k]) !== Math.floor(v));
    })
    .slice(0, 4).map(a => Array.from(a.point as ArrayLike<number>).map(v => Math.max(0, Math.floor(v))).join(', ')).join('; ');
  return s ? { basal: read(s.basal), daughter: read(s.daughter) } : { basal: '', daughter: '' };
}
