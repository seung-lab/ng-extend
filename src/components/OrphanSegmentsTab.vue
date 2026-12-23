<script setup lang="ts">
import bannerImg from '../images/lost-fragments-banner.jpg';
import neuronIcon from '../../static/badges/pyr/neuron-icon-white.png';
/**
 * OrphanSegmentsTab.vue
 * MOCKUP (Ames 2026-11-19, branch claude/orphan-segments, test site only).
 * Untracked Retina segments the lab found (internal nickname only; players
 * never read it). Four groups from the lab's preview states: Large, Smaller,
 * Glia-like, Soma-like (src/data/orphan-segments.ts). Pick one, jump to it,
 * work the checklist (splits and merges, ends, a point in the major dendrite
 * or soma, NucID if there is one), Submit.
 *
 * Submit (Ames 2026-11-19, "build everything you need to get it working"):
 * a point in CAVE tagged lost_fragment (lightbulb_service postLostFragmentPoint,
 * the player's own sign in), then the server (functions/lost-fragments.js)
 * keeps the answer in ew_lost_fragments and writes the researchers' sheet.
 * The first Submit of a fragment counts as a completed cell, the same
 * mark_complete row a Complete logs. Test sites share live data: a Submit
 * there is real.
 *
 * Players read it as "Lost Fragments" (Ames 2026-11-19), ORPHAN_NAME.
 */
import { computed, reactive, ref, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { play, stopPlay, startPlay } from '../util/play';
import { ON_TEST_SITE } from '../hunt';
import { Uint64 } from 'neuroglancer/util/uint64';
import { currentSegLayer, currentCellTypes, cellTypeLabel, findDatasetBySegName, currentSegLayerName } from '../datasets';
import { explainCellType } from '../data/cell_type_glossary';
import { useCellHistoryStore, useProofreadingBackendStore, useUserStatsStore } from '../store';
import { secureWrite } from '../secure_write';
import { postLostFragmentPoint, saveCellType, getCellStatus, activeCaveServer, getLastCellTypeProblem } from '../widgets/lightbulb_service';
import { cellAtCrosshair, supervoxelAtPlace } from '../util/crosshair_cell';
import { getRootFromSupervoxel, ancestorAmong } from '../widgets/pcg_service';
import { NURRO_IMAGES } from '../widgets/lightbulb_service';
import { getToolbarIconDef } from '../data/toolbar-icons';
import EditableText from './EditableText.vue';
import QuestInstructions from './QuestInstructions.vue';
import { FRAGMENT_HOWTO_LINES } from '../util/play_howto';
import NicknameField from './NicknameField.vue';
import { nicknameOf } from '../util/nicknames';
import { FRAGMENT_LIMIT, keptFragmentIds, setHeldFragments, markKept, dropHeld, heldFragments, pendingFragment, heldOf, localDrafts, saveLocalDraft, type FragmentDraft, type FragmentPiece, activeFragment, logLetGo, bestLink, autosaveFragmentView, firstViewSave, markViewSaved, fragmentInView, type BkStraight } from '../util/my_fragments';
import { openStartLink } from '../util/start_link';
import { snapshotDisplay, restoreDisplayAfterLoad, keepDisplayEnabled } from '../util/keep_display';
import { fragmentsDone, fragmentsToDo, nextMilestone, setFragmentsDone, addFragmentDone } from '../util/fragment_milestones';
import {
  ORPHANS_LARGE, ORPHANS_SMALLER, ORPHANS_GLIA, ORPHANS_SOMA, orphanName,
  type OrphanSeg, type OrphanFlag,
} from '../data/orphan-segments';
import { noteFragmentGroup } from '../util/my_fragments';
import { fragmentFocus, setFragmentFocus, BK_TITLE, ROGUE_TITLE, GLIA_CENSUS_TAB_TITLE } from '../util/fragment_focus';
import { GLIA_CENSUS_ROWS, GLIA_CENSUS_IDS, GLIA_SORTS, GLIA_HOWTO, gliaCensusServerOn, GLIA_CENSUS_PREVIEW_NOTE, type GliaSort } from '../util/glia_census';
import { showGliaExample, startGliaTutorial } from '../util/glia_examples';
import GliaStages from './GliaStages.vue';
import { gliaStage2ServerOn, GLIA_STAGE2_PREVIEW_NOTE } from '../glia_split';
import { ROGUE_ROWS, ROGUE_TYPES, ROGUE_HOWTO_LINES, rogueTypeLabel, openRogueExample, rogueServerOn, ROGUE_PREVIEW_NOTE } from '../util/rogue_nuclei';
import { rebindToolSoon } from '../util/keep_tool_across_views';

const props = defineProps<{ playTick?: number; slim?: boolean }>();

/** After five fragments a player knows the drill (Ames 2026-11-20: power
 *  players "not going to want to have to check fix splits and merges and
 *  check every end every time"): the first two ticks go away and count as done. */
const VETERAN_AT = 5;
/** The how-to, admins edit it in the game (EditableText, key howto.lost_fragments). */
// Short (Ames 2026-12-09: "let's make instructions more concise"; "we are not
// asking them to proofread the other cell"; "remove the one about highlights").
// Her saved in place text (site_texts howto.lost_fragments) matches.
const HOWTO_LINES = FRAGMENT_HOWTO_LINES; // src/util/play_howto.ts, shared with the Play window
/** The top bar's Highlight can, in place of the word (Ames 2026-11-20). */
const HIGHLIGHT_ICON = getToolbarIconDef('highlight')?.svg ?? '';
const name = orphanName();

type PoolKey = 'easy' | 'medium' | 'hard' | 'bk' | 'bk2' | 'bk3';
type GroupKey = PoolKey | 'large' | 'smaller' | 'glia' | 'soma' | 'stashed' | 'rogue' | 'gliadec';
const POOL_KEYS: PoolKey[] = ['easy', 'medium', 'hard', 'bk', 'bk2', 'bk3'];
/** The lab's list: B/K Dendrites moved out of its difficulty (Ames
 *  2026-12-09), so the totals add all four. The second B/K set is a
 *  collaborator's list, not the lab's: it counts as done, never in "the lab found". */
const DIFF_KEYS: PoolKey[] = ['easy', 'medium', 'hard', 'bk'];
/** The two B/K Dendrites sets (Ames 2026-12-10), shown together on the B/K tab. */
const BK_KEYS: PoolKey[] = ['bk', 'bk2', 'bk3'];
const isBkKey = (g: GroupKey) => g === 'bk' || g === 'bk2' || g === 'bk3';
/** The set's name on its button on the B/K tab. */
const BK_SET_NAME: Record<string, string> = { bk: 'First set', bk2: 'Second set', bk3: 'Third set' };
/** Each set's Achievement, for the line under its countdown. */
const BK_AWARD: Record<string, string> = { bk: 'Walk the Line', bk2: 'Whack a WAC', bk3: '' };
/** The collaborator's tier, as a player reads it. */
const TIER_WORDS: Record<string, string> = { high: 'very likely', med: 'likely', low: 'possibly' };
const isPool = (g: GroupKey): g is PoolKey => (POOL_KEYS as string[]).includes(g);
/** Cells players found attached to a fragment and stashed for proofreading
 *  (Ames 2026-11-20), from the server's list. Played like any fragment. */
const STASHED = reactive<OrphanSeg[]>([]);
/** The lab's hand-out list (Ames 2026-11-21: "This replaces the old list";
 *  "You want to work from the center of the volume outward"), in pages from
 *  the server (fragments.pool), most central first. */
const POOL_ROWS = { easy: reactive<OrphanSeg[]>([]), medium: reactive<OrphanSeg[]>([]), hard: reactive<OrphanSeg[]>([]), bk: reactive<OrphanSeg[]>([]), bk2: reactive<OrphanSeg[]>([]), bk3: reactive<OrphanSeg[]>([]) };
const GROUPS: { key: GroupKey; label: string; about: string; more?: string; blog?: string; color: string; rows: OrphanSeg[] }[] = [
  { key: 'easy',   label: 'Easy',   color: '#7ecaff', rows: POOL_ROWS.easy,
    about: 'Each probably has a cell body, which makes the cell easy to recognise and complete.' },
  { key: 'medium', label: 'Medium', color: '#9fb4ff', rows: POOL_ROWS.medium,
    about: 'Large pieces of neurite with no cell body.' },
  { key: 'hard',   label: 'Hard',   color: '#b9c7ff', rows: POOL_ROWS.hard,
    about: 'The smallest pieces, with no cell body. Fewer clues, so they can be harder to place.' },
  // A collaborator's wide-field amacrine review cells that are Lost Fragments
  // (Ames 2026-12-09). B/K WACs: Park et al. 2023, Lei, Clark and Demb 2024.
  { key: 'bk',     label: 'B/K Dendrites', color: '#5fe0e8', rows: POOL_ROWS.bk,
    about: 'Pieces of giant retina cells whose long, straight dendrites sense lines in what we see.',
    blog: 'https://connectome.quest/blog/bk-dendrites/' },
  // The second set (Ames 2026-12-10): fragments a B/K researcher found by
  // their synapses, in three tiers. Same question as the first set.
  { key: 'bk2',    label: 'B/K Dendrites, second set', color: '#7fd0ff', rows: POOL_ROWS.bk2,
    about: 'More pieces of giant retina cells, found by the cells they connect to.',
    blog: 'https://connectome.quest/blog/bk-dendrites/' },
  // The third set (Ames 2026-12-14): the rest of the researcher's collection.
  { key: 'bk3',    label: 'B/K Dendrites, third set', color: '#9fd8ff', rows: POOL_ROWS.bk3,
    about: 'The rest of a researcher\'s collection of B/K dendrite pieces, biggest first.',
    blog: 'https://connectome.quest/blog/bk-dendrites/' },
  // Rogue Nuclei (Ames 2026-12-18): the lab's nuclei with no cell, its own tab
  // and Play card. The list is in the game (util/rogue_nuclei.ts), not the pool.
  { key: 'rogue', label: 'Rogue Nuclei', color: '#c9a7ff', rows: ROGUE_ROWS,
    about: 'Nuclei in the inner nuclear layer with no cell attached. Find each one\'s cell and tell the lab what it is.' },
  // Glia Quest (Ames 2026-12-18): the lab's December glia, its own tab and
  // Play card. The list is in the game (util/glia_census.ts), not the pool.
  { key: 'gliadec', label: 'Glia Quest', color: '#7ee0c0', rows: GLIA_CENSUS_ROWS,
    about: 'Is it one glia, several fused together, or not a glia?' },
  { key: 'stashed', label: 'Stashed', color: '#ffd35a', rows: STASHED,
    about: 'Cells another player found attached to a fragment and saved for later. Proofread the whole cell.' },
];
/** The first sample list (2026-11-19), replaced: kept only so fragments
 *  players already hold still open. Never shown as groups. */
const OLD_GROUPS: { key: GroupKey; label: string; rows: OrphanSeg[] }[] = [
  { key: 'large', label: 'Large', rows: ORPHANS_LARGE }, { key: 'smaller', label: 'Small', rows: ORPHANS_SMALLER },
  { key: 'glia', label: 'Glia-like', rows: ORPHANS_GLIA }, { key: 'soma', label: 'Soma-like', rows: ORPHANS_SOMA },
];
/** Every fragment this page has seen, by ID. */
const ROWS = new Map<string, { g: GroupKey; row: OrphanSeg }>();
function remember(g: GroupKey, row: OrphanSeg) {
  ROWS.set(row.id, { g, row });
  if (!isPool(g)) noteFragmentGroup(row.id, GROUPS.find(x => x.key === g)?.label || OLD_GROUPS.find(x => x.key === g)?.label || '');
}
// A glia is in Glia Quest only (Ames 2026-12-20: "they should only be in one category").
for (const og of OLD_GROUPS) og.rows = og.rows.filter(r => !GLIA_CENSUS_IDS.has(r.id));
for (const og of OLD_GROUPS) for (const row of og.rows) if (!ROWS.has(row.id)) ROWS.set(row.id, { g: og.key, row });
for (const row of ROGUE_ROWS) { ROWS.set(row.id, { g: 'rogue', row }); noteFragmentGroup(row.id, ROGUE_TITLE); }
for (const row of GLIA_CENSUS_ROWS) { ROWS.set(row.id, { g: 'gliadec', row }); noteFragmentGroup(row.id, GLIA_CENSUS_TAB_TITLE); }
/** The server's row as the tab's. */
function fromPool(p: any): OrphanSeg {
  return { id: String(p.id), pt: p.pt, um3: Number(p.um3) || 0, flag: p.soma ? 's' : 'n', rank: p.rank, difficulty: p.difficulty,
    cls: p.cls, splitFrom: p.splitFrom || '', sheetIndex: p.sheetIndex || '', soma: !!p.soma, distUm: Number(p.distUm) || 0, bk: !!p.bk || p.difficulty === 'bk2' || p.difficulty === 'bk3',
    bkSet: p.difficulty === 'bk3' ? 3 : p.difficulty === 'bk2' ? 2 : p.bk ? 1 : 0, tier: p.tier || '' };
}
/** The group a server row plays in: its B/K set when it is one, else its difficulty. */
const poolGroupOf = (p: any): PoolKey => (p && (p.difficulty === 'bk2' || p.difficulty === 'bk3') ? p.difficulty : p && p.bk ? 'bk' : p.difficulty) as PoolKey;
/** The B/K set a fragment plays in. */
const bkKeyOf = (row: OrphanSeg): PoolKey => (row.bkSet === 3 || row.difficulty === 'bk3' ? 'bk3' : row.bkSet === 2 || row.difficulty === 'bk2' ? 'bk2' : 'bk');
/** A refused or failed read (Nseraf, report 764: the server answered "Please
 *  wait before sending another change" to a burst of reads, and the tab showed
 *  0/0, "being worked on by other players" and no Complete). The last good
 *  list stays on screen, and the read is tried again a little later. */
const RETRY_MS = [2000, 5000, 10000, 20000, 40000, 60000];
const retryTries: Record<string, number> = {};
const retryTimers: Record<string, ReturnType<typeof setTimeout>> = {};
let unmounted = false;
function retryLater(key: string, fn: () => void) {
  if (unmounted || retryTimers[key]) return;
  const n = retryTries[key] || 0;
  retryTries[key] = n + 1;
  retryTimers[key] = setTimeout(() => { delete retryTimers[key]; if (!unmounted) fn(); }, RETRY_MS[Math.min(n, RETRY_MS.length - 1)]);
}
const retryDone = (key: string) => { retryTries[key] = 0; };
onUnmounted(() => { unmounted = true; for (const k of Object.keys(retryTimers)) clearTimeout(retryTimers[k]); });
const pool = reactive({
  counts: {} as Record<string, { total: number; done: number }>,
  more: { easy: true, medium: true, hard: true, bk: true, bk2: true, bk3: true } as Record<PoolKey, boolean>,
  loading: { easy: false, medium: false, hard: false, bk: false, bk2: false, bk3: false } as Record<PoolKey, boolean>,
});
async function loadPage(g: PoolKey): Promise<boolean> {
  if (pool.loading[g] || !pool.more[g]) return true;
  pool.loading[g] = true;
  try {
    const rows = POOL_ROWS[g];
    const after = rows.length ? rows[rows.length - 1].rank || 0 : 0;
    const res = await secureWrite<{ rows: any[]; counts?: Record<string, { total: number; done: number }> }>('fragments.pool', { difficulty: g, after, n: 50 });
    if (res?.counts) pool.counts = res.counts;
    const add = (res?.rows || []).map(fromPool).filter(x => !rows.some(y => y.id === x.id));
    for (const row of add) { rows.push(row); remember(g, row); }
    if ((res?.rows || []).length < 50) pool.more[g] = false;
    retryDone('pool:' + g);
    return true;
  } catch (e: any) {
    // The server can't say: the list stays as it is. With no list or count
    // yet, it is read again shortly rather than left at 0/0 (Nseraf, report 764).
    if ((!POOL_ROWS[g].length || !pool.counts[g]) && e?.status !== 401 && e?.status !== 403) retryLater('pool:' + g, () => void loadPage(g));
    return false;
  }
  finally { pool.loading[g] = false; }
}
/** A fragment by ID, from this page or the server (My Cells, a reload). */
async function ensureRow(id: string): Promise<{ g: GroupKey; row: OrphanSeg } | null> {
  const have = findRow(id);
  if (have) return have;
  try {
    const res = await secureWrite<{ rows: any[] }>('fragments.get', { ids: [id] });
    const p = (res?.rows || [])[0];
    if (!p) return null;
    const row = fromPool(p);
    remember(poolGroupOf(p), row);
    return { g: poolGroupOf(p), row };
  } catch { return null; }
}
/** The groups to show: Stashed only once something is in it. */
/** B/K Dendrites in front (its own tab and Play card, Ames 2026-12-09): the tab shows that group only. */
const bkOnly = computed(() => fragmentFocus.group === 'bk');
/** Rogue Nuclei in front (Ames 2026-12-18): the tab shows that group only. */
const rogueOnly = computed(() => fragmentFocus.group === 'rogue');
/** Glia Quest in front (Ames 2026-12-18): the tab shows that group only. */
const gliaOnly = computed(() => fragmentFocus.group === 'gliadec');
/** A list kept in the game, not the pool, in front: Rogue Nuclei or Glia Quest. */
const listOnly = computed(() => rogueOnly.value || gliaOnly.value);
const shownGroups = computed(() => bkOnly.value ? GROUPS.filter(g => isBkKey(g.key))
  : rogueOnly.value ? GROUPS.filter(g => g.key === 'rogue')
  : gliaOnly.value ? GROUPS.filter(g => g.key === 'gliadec')
  : GROUPS.filter(g => !isBkKey(g.key) && g.key !== 'rogue' && g.key !== 'gliadec' && (g.key !== 'stashed' || STASHED.length > 0)));
/** Rogue Nuclei done, by anyone: the server's list of answered fragments. */
const rogueDone = computed(() => ROGUE_ROWS.filter(r => saves[r.id] || taken.has(r.id)).length);
const rogueLeft = computed(() => Math.max(0, ROGUE_ROWS.length - rogueDone.value));
/** Glia Quest done, by anyone. */
const gliaDone = computed(() => GLIA_CENSUS_ROWS.filter(r => saves[r.id] || taken.has(r.id)).length);
const gliaLeft = computed(() => Math.max(0, GLIA_CENSUS_ROWS.length - gliaDone.value));
/** The title on top: the group in front. */
const focusTitle = computed(() => bkOnly.value ? BK_TITLE : rogueOnly.value ? ROGUE_TITLE : gliaOnly.value ? GLIA_CENSUS_TAB_TITLE : 'Lost Fragments');
/** Fragments still to play in a B/K set, or null before the server has said. */
const bkOpenIn = (k: PoolKey): number | null => (pool.counts[k] ? Math.max(0, pool.counts[k].total - pool.counts[k].done) : null);
/** Still to do in the group in front, by the server's count, when Play has none to give: held by other players. */
const heldLeft = computed(() => { const k = isPool(group.value) ? group.value : null; return k && pool.counts[k] ? Math.max(0, pool.counts[k].total - pool.counts[k].done) : 0; });
/** The server has said how many the group in front has (Nseraf, report 764: a refused read showed 0/0). */
const countsKnown = computed(() => !isPool(group.value) || !!pool.counts[group.value]);
/** The first B/K set with something left to play (the last set when all are done). */
const firstOpenBk = (): PoolKey => BK_KEYS.find(k => pool.counts[k] && bkOpenIn(k)! > 0) || (pool.counts.bk3 ? 'bk3' : pool.counts.bk2 ? 'bk2' : 'bk');
/** The B/K set in front on the B/K tab. */
const bkKey = computed<PoolKey>(() => (group.value === 'bk2' || group.value === 'bk3' ? group.value : 'bk'));
const FLAG_WORDS: Record<OrphanFlag, string> = { n: 'no flag', s: 'soma', sg: 'soma, glia', g: 'glia' };
/** What the lab says of it, for the sheet's flag column. */
const labFlagOf = (row: OrphanSeg) => row.cls || FLAG_WORDS[row.flag];
const poolTotal = computed(() => DIFF_KEYS.reduce((a, k) => a + (pool.counts[k]?.total || 0), 0));
const poolOpen = computed(() => DIFF_KEYS.reduce((a, k) => a + Math.max(0, (pool.counts[k]?.total || 0) - (pool.counts[k]?.done || 0)), 0));
/** Done from the pool (both B/K sets too); the countdown also counts the first sample list. */
const poolDone = computed(() => [...DIFF_KEYS, 'bk2', 'bk3'].reduce((a, k) => a + (pool.counts[k]?.done || 0), 0));
watch(poolOpen, n => { if (poolTotal.value) fragmentsToDo.value = n; }, { immediate: true });
watch(() => [pool.counts.bk, pool.counts.bk2, pool.counts.bk3], () => {
  if (!pool.counts.bk && !pool.counts.bk2 && !pool.counts.bk3) return;
  fragmentFocus.bkOpen = BK_KEYS.reduce((a, k) => a + Math.max(0, (pool.counts[k]?.total || 0) - (pool.counts[k]?.done || 0)), 0);
}, { immediate: true });
/** Done counts move as soon as one is finished here (toknow #610: they waited
 *  for the next time the list was read). */
function countPoolDone(g: GroupKey, row?: OrphanSeg | null) {
  // A B/K fragment counts in B/K Dendrites only (it moved out of its difficulty).
  const keys = new Set<GroupKey>([row?.bk ? bkKeyOf(row) : g]);
  for (const k of keys) {
    if (!isPool(k)) continue;
    const c = pool.counts[k];
    if (c) pool.counts = { ...pool.counts, [k]: { ...c, done: Math.min(c.total, c.done + 1) } };
  }
}
/** The lab's clue for this fragment (HANDOVER-GAME.md): a cell it may belong to. */
function clueOf(row: OrphanSeg): string {
  if (row.cls === 'split_off_orphan' && row.splitFrom) return `It was cut off cell ${row.splitFrom.split(';').join(', ')} in the lab's sheets: it may belong to that cell.`;
  if (row.cls === 'split_off_orphan') return 'It was cut off a cell in the lab\'s sheets: it may belong to that cell.';
  if (row.cls === 'uncertain_orphan' && row.sheetIndex) {
    const ids = row.sheetIndex.split(';').filter(x => x && x !== 'None');
    return ids.length ? `It may already be ${ids.length > 1 ? 'one of cells ' + ids.join(', ') : 'cell ' + ids[0]} in the lab's sheets. Check before you redo it.`
      : 'It may already be a cell in the lab\'s sheets. Check before you redo it.';
  }
  if (row.cls === 'uncertain_orphan') return 'It may be part of a cell already in the lab\'s sheets.';
  return '';
}

const group = ref<GroupKey>('easy');
/** The (i) under the groups, open (B/K Dendrites has more to say). */
const aboutMore = ref(false);
const BK_OPTIONS: { key: Exclude<BkStraight, ''>; label: string }[] = [
  { key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }, { key: 'unsure', label: 'Not sure' },
];
const cur = computed(() => GROUPS.find(g => g.key === group.value) || GROUPS[0]);
const oldGroupLabel = computed(() => OLD_GROUPS.find(g => g.key === group.value)?.label || 'Lost Fragment');
const curPool = computed<PoolKey | null>(() => isPool(group.value) ? group.value : null);

// ── Answers: the server's copy, kept in this browser between loads ──────
const SAVE_KEY = 'nge_orphan_saves_v2';
interface OrphanSave {
  id: string; group: GroupKey; root: string | null;
  fixed: boolean; ends: boolean;
  where: 'dendrite' | 'soma'; point: [number, number, number] | null;
  nucId: string; noNucleus: boolean; note: string; at: number;
  /** The CAVE row; null while CAVE could not take it (sent again on load). */
  caveId?: number | null;
  /** The cell type the player chose, if any (Ames 2026-11-20). */
  cellType?: string;
  /** Other finished cells it split into, with their CAVE rows (report 614). */
  pieces?: (FragmentPiece & { caveId?: number | null })[];
  /** B/K Dendrites: does it look like a long, straight dendrite? */
  bkStraight?: BkStraight;
  /** Rogue Nuclei: the three answers. */
  rogueNucleus?: 'real' | 'none'; rogueType?: string; rogueTypeOther?: string; rogueLook?: 'normal' | 'abnormal';
}
/** Fragments someone else has answered: Play skips them. */
const taken = reactive(new Set<string>());
/** Fragments another player is playing (their claim): Play skips them too.
 *  Ames 2026-11-20: "play mode on a fragment should claim it as mine until I
 *  skip it". Claims stay in Supabase only, never the sheet. */
const held = reactive(new Set<string>());
/** The fragment this player holds, from the server: Play goes back to it. */
const myClaim = ref<string | null>(null);
/** The server answered: answers go to the lab. */
const serverOn = ref(false);
const sending = ref(false);
const sendError = ref('');
const lastSent = ref('');
const saves = reactive<Record<string, OrphanSave>>((() => {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch { return {}; }
})());
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saves)); } catch { /* private window */ } }
const doneIn = (g: GroupKey) => g === 'rogue' ? rogueDone.value : g === 'gliadec' ? gliaDone.value : isPool(g) ? (pool.counts[g]?.done || 0) : GROUPS.find(x => x.key === g)!.rows.filter(r => saves[r.id]).length;
const totalIn = (g: GroupKey) => isPool(g) ? (pool.counts[g]?.total || GROUPS.find(x => x.key === g)!.rows.length) : GROUPS.find(x => x.key === g)!.rows.length;

// ── The one being worked on ──────────────────────────────────────────
const active = ref<OrphanSeg | null>(null);
const shownRoot = ref<string | null>(null);
const form = reactive({
  fixed: false, ends: false, where: 'dendrite' as 'dendrite' | 'soma',
  point: null as [number, number, number] | null, pointMsg: '', pointOk: false, checking: false,
  nucId: '', noNucleus: false, note: '', saved: false,
  cellType: '', cellTypeCustom: '',
  bkStraight: '' as BkStraight,
  // Rogue Nuclei (Ames: "default yes, they can also say there's no nucleus").
  rogueNucleus: 'real' as 'real' | 'none', rogueType: '', rogueLook: 'normal' as 'normal' | 'abnormal', rogueInfo: false,
  /** "Other" (the sheet's Unknown): what the player says it is. */
  rogueTypeOther: '',
});
/** The cell type, the same list and save as Complete in the Cell Library
 *  (Ames 2026-11-20: "add a way to label the cell class in Lost Frags? we
 *  have automated labeling but it's not run on all cells"). Optional. It goes
 *  to CAVE's cell type table and the game's log, as every type does. */
const cellTypes = computed(() => currentCellTypes());
const typeKnown = ref('');
const typeAnnId = ref<number | undefined>(undefined);
const typeNote = ref('');
/** Part of the fragment belonged to another cell (Ames 2026-11-20). The
 *  player puts the crosshairs in that cell: Pyr says whether it is already
 *  proofread, and if not, they proofread it too or stash it for later. */
const other = reactive({ open: false, checking: false, root: '' as string, pt: null as [number, number, number] | null,
  done: false, choice: '' as '' | 'stashed' | 'proofread', msg: '', err: false });
function resetOther() { Object.assign(other, { open: false, checking: false, root: '', pt: null, done: false, choice: '', msg: '', err: false }); }
async function checkOther() {
  const row = active.value;
  if (!row || other.checking) return;
  other.checking = true; other.msg = ''; other.err = false; other.root = ''; other.done = false; other.choice = '';
  try {
    const at = await cellAtCrosshair();
    if (!at.root) { other.msg = at.problem || 'There is no cell under the crosshairs.'; other.err = true; return; }
    // Only the fragment itself is refused, as in addPiece. The other cell has
    // the piece merged in by now, so its history leads back to the fragment
    // and the old ancestor check refused every cell (annkri, report 654).
    // Its ID now, after any edits, so a stale one does not let it through.
    const cur = await followRoot(row).catch(() => null);
    if (active.value?.id !== row.id) return;
    if (at.root === (cur || shownRoot.value || row.id)) { other.msg = 'The crosshairs are in this fragment. Put them in the other cell.'; other.err = true; return; }
    other.root = at.root; other.pt = at.position;
    const server = activeCaveServer();
    const st = server ? await getCellStatus(server, at.root).catch(() => null) : null;
    if (active.value?.id !== row.id) return;
    if (st?.isComplete) {
      other.done = true;
      other.msg = 'That cell is already proofread. Merge the piece into it, and that is all.';
    } else if (st?.unreachable || !st) {
      other.msg = 'Pyr could not ask whether that cell is proofread. Choose what to do with it.';
    } else {
      other.msg = 'That cell is not proofread yet. Proofread it too, or stash it for later?';
    }
  } finally { other.checking = false; }
}
const typeTitle = (t: string) => explainCellType(t).join(String.fromCharCode(10)) || undefined;
/** The fragment came apart into several whole cells (Nseraf, report 614,
 *  Ames 2026-11-22 "614 ok", "They need option to type those additional
 *  segs"): each one gets its own point and its own cell type, and they all
 *  count as this one fragment. */
const PIECE_MAX = 50;
const pieces = reactive({ open: false, info: false, checking: false, msg: '', err: false, list: [] as FragmentPiece[] });
function resetPieces(list: FragmentPiece[] = []) {
  Object.assign(pieces, { open: list.length > 0, info: false, checking: false, msg: '', err: false, list: list.map(p => ({ ...p })) });
}
async function addPiece() {
  const row = active.value;
  if (!row || pieces.checking) return;
  if (pieces.list.length >= PIECE_MAX) { pieces.msg = `${PIECE_MAX} cells at most. Say the rest in a note.`; pieces.err = true; return; }
  pieces.checking = true; pieces.msg = ''; pieces.err = false;
  try {
    const at = await cellAtCrosshair();
    if (active.value?.id !== row.id) return;
    if (!at.root) { pieces.msg = at.problem || 'There is no cell under the crosshairs.'; pieces.err = true; return; }
    // Only the main cell is refused. Every piece of a split grew out of the
    // fragment, so its edit history can't tell them apart (report 614 again,
    // 2026-11-22: every Add was refused).
    if (at.root === (shownRoot.value || row.id)) { pieces.msg = row.rogue ? 'The crosshairs are in this nucleus\'s cell. Put them in the fused cell.' : 'The crosshairs are in the main cell. Put them in one of the other cells.'; pieces.err = true; return; }
    if (pieces.list.some(p => p.root === at.root)) { pieces.msg = 'That cell is already on the list.'; pieces.err = true; return; }
    const p: FragmentPiece = { root: at.root, pt: at.position, cellType: '', cellTypeCustom: '' };
    pieces.list.push(p);
    pieces.msg = `Added. ${pieces.list.length} other ${pieces.list.length === 1 ? 'cell' : 'cells'}.`;
    // What CAVE already says it is, as for the fragment.
    const server = activeCaveServer();
    const st = server && cellTypes.value.length ? await getCellStatus(server, at.root).catch(() => null) : null;
    const got = pieces.list.find(x => x.root === at.root);
    if (st?.cellType && got && !got.cellType && !got.cellTypeCustom) {
      if (cellTypes.value.includes(st.cellType)) got.cellType = st.cellType; else got.cellTypeCustom = st.cellType;
    }
  } finally { pieces.checking = false; }
}
function dropPiece(i: number) {
  if (typeOpen.value && typeFor.value === i) typeOpen.value = false;
  pieces.list.splice(i, 1);
  pieces.msg = ''; pieces.err = false;
}
const pieceType = (p: FragmentPiece) => (p.cellTypeCustom.trim() || p.cellType).trim().slice(0, 120);

const typeOpen = ref(false);
/** Whose type the list sets: -1 the fragment, else that piece. */
const typeFor = ref(-1);
const typeBox = ref<HTMLElement | null>(null);
const typeTarget = () => (typeFor.value >= 0 && pieces.list[typeFor.value]) || form;
/** The Rogue Nucleus's own type: the lab's INL list, kept for the sheet only (not CAVE). */
const rogueTypeList = computed(() => typeFor.value < 0 && (!!active.value?.rogue || !!active.value?.gliaCensus));
/** Glia Quest, not a glia: the same INL list without the glia (Ames 2026-12-18: "Pick a type, done"). */
const CENSUS_TYPES = ROGUE_TYPES.filter(t => t.key !== 'Muller' && t.key !== 'Glia').map(t => t.key);
const typeShown = computed(() => rogueTypeList.value ? (active.value?.gliaCensus ? census.type : form.rogueType) : typeTarget().cellType);
const typeOptions = computed(() => rogueTypeList.value ? (active.value?.gliaCensus ? CENSUS_TYPES : ROGUE_TYPES.map(t => t.key)) : cellTypes.value);
const typeOptLabel = (t: string) => rogueTypeList.value ? rogueTypeLabel(t) : cellTypeLabel(t);
function toggleType(i: number, e: Event) {
  const box = (e.currentTarget as HTMLElement).parentElement;
  if (typeOpen.value && typeFor.value === i) { typeOpen.value = false; return; }
  typeOpen.value = false;
  typeFor.value = i; typeBox.value = box;
  void nextTick(() => { typeOpen.value = true; });
}
const typeList = ref<HTMLElement | null>(null);
/** The list floats over the page (the slim box would cut it off), under the
 *  button, or above it when there is no room below. */
const typeListPos = ref<Record<string, string>>({});
watch(typeOpen, open => {
  if (!open || !typeBox.value) return;
  const r = typeBox.value.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 12;
  const h = Math.min(280, Math.max(below, r.top - 12));
  typeListPos.value = below >= 200 || below >= r.top
    ? { top: `${Math.round(r.bottom + 4)}px`, left: `${Math.round(r.left)}px`, width: `${Math.round(Math.max(r.width, 220))}px`, maxHeight: `${Math.round(h)}px` }
    : { bottom: `${Math.round(window.innerHeight - r.top + 4)}px`, left: `${Math.round(r.left)}px`, width: `${Math.round(Math.max(r.width, 220))}px`, maxHeight: `${Math.round(h)}px` };
});
function pickType(t: string) {
  if (rogueTypeList.value && active.value?.gliaCensus) { census.type = t; typeOpen.value = false; return; }
  if (rogueTypeList.value) { form.rogueType = t; typeOpen.value = false; return; }
  const o = typeTarget(); o.cellType = t; o.cellTypeCustom = ''; typeOpen.value = false;
}
function onTypeKey(e: KeyboardEvent, who = -1) {
  if (e.key === 'Escape') { typeOpen.value = false; return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  if (who < 0 && active.value?.gliaCensus) {
    const cl = ['', ...CENSUS_TYPES];
    const j = cl.indexOf(census.type);
    census.type = cl[(j + (e.key === 'ArrowDown' ? 1 : -1) + cl.length) % cl.length];
    return;
  }
  if (who < 0 && active.value?.rogue) {
    const rl = ['', ...ROGUE_TYPES.map(t => t.key)];
    const j = rl.indexOf(form.rogueType);
    form.rogueType = rl[(j + (e.key === 'ArrowDown' ? 1 : -1) + rl.length) % rl.length];
    return;
  }
  const o = (who >= 0 && pieces.list[who]) || form;
  const list = ['', ...cellTypes.value];
  const i = list.indexOf(o.cellType);
  o.cellType = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
  o.cellTypeCustom = '';
}
function onTypeOutside(e: PointerEvent) {
  if (typeOpen.value && typeBox.value && !typeBox.value.contains(e.target as Node) && !typeList.value?.contains(e.target as Node)) typeOpen.value = false;
}
onMounted(() => document.addEventListener('pointerdown', onTypeOutside, true));
onUnmounted(() => document.removeEventListener('pointerdown', onTypeOutside, true));
function fillType(t: string) {
  if (!t || form.cellType || form.cellTypeCustom) return;
  if (cellTypes.value.includes(t)) form.cellType = t; else form.cellTypeCustom = t;
}
/** What CAVE already has for the fragment's cell, once the checklist opens. */
async function prefillType() {
  const root = shownRoot.value || active.value?.id;
  const server = activeCaveServer();
  if (!root || !server || !cellTypes.value.length) return;
  const st = await getCellStatus(server, root).catch(() => null);
  if (!st || (shownRoot.value || active.value?.id) !== root) return;
  typeAnnId.value = st.cellTypeAnnotationId;
  typeKnown.value = st.cellType || '';
  fillType(typeKnown.value);
}
/** The list a page at a time: Glia Quest has 1,833 rows. */
const listMore = ref(100);
watch(group, () => { listMore.value = 100; });
const listRows = computed(() => isPool(group.value) ? cur.value.rows : cur.value.rows.slice(0, Math.max(listMore.value, place.value + 1)));
const place = computed(() => active.value ? cur.value.rows.findIndex(r => r.id === active.value!.id) : -1);

function resetForm(s?: OrphanSave) {
  form.fixed = s?.fixed ?? false; form.ends = s?.ends ?? false;
  form.where = s?.where ?? (group.value === 'soma' || group.value === 'rogue' ? 'soma' : 'dendrite');
  form.point = s?.point ?? null; form.pointOk = !!s?.point;
  form.pointMsg = s?.point ? `Saved at ${s.point.join(', ')}.` : '';
  form.nucId = s?.nucId ?? ''; form.noNucleus = s?.noNucleus ?? false; form.note = s?.note ?? '';
  form.saved = !!s;
  form.cellType = ''; form.cellTypeCustom = '';
  form.bkStraight = s?.bkStraight || '';
  form.rogueNucleus = s?.rogueNucleus || 'real'; form.rogueType = s?.rogueType || ''; form.rogueLook = s?.rogueLook || 'normal'; form.rogueInfo = false; form.rogueTypeOther = s?.rogueTypeOther || '';
  typeKnown.value = ''; typeAnnId.value = undefined; typeNote.value = '';
  fillType(s?.cellType || '');
  resetOther();
  resetPieces(s?.pieces || []);
  resetGlia();
  resetCensus();
  nucMsg.value = '';
}

// The fragment open and its unsent answers, for this tab's session: the
// library closes and opens again (slim bar, Play), and the tab with it.
const DRAFT_KEY = 'nge_orph_draft_v1';
/** Nothing is saved until the fragment kept before has been read back: on B/K the group
 *  changes as the tab is set up, and that save wiped the open fragment, so the bar said
 *  "No fragment open" and Start playing showed again (wolfryder101, reports 733 and 734;
 *  Nseraf 737). */
let draftReady = false;
function saveDraft() {
  if (!draftReady) return;
  try {
    const a = active.value;
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ group: group.value, id: a?.id ?? null, root: shownRoot.value,
      form: a && !form.saved ? { fixed: form.fixed, ends: form.ends, where: form.where, point: form.point, pointOk: form.pointOk,
        pointMsg: form.pointMsg, nucId: form.nucId, noNucleus: form.noNucleus, note: form.note, bkStraight: form.bkStraight,
        rogueNucleus: form.rogueNucleus, rogueType: form.rogueType, rogueLook: form.rogueLook } : null }));
  } catch { /* private window */ }
}
async function restoreDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    if (!d) return;
    const f = d.id ? await ensureRow(d.id) : null;
    // Left open in another quest than the one now picked: it stays in My Cells
    // and does not take over (Ames 2026-12-20: "trying to play glia quest
    // still sends me to lost fragments").
    if (f ? !inFocus(f) : !GROUPS.some(g => g.key === d.group) || (gliaOnly.value && d.group !== 'gliadec') || (rogueOnly.value && d.group !== 'rogue') || (bkOnly.value && !isBkKey(d.group))) return;
    if (GROUPS.some(g => g.key === d.group)) group.value = d.group;
    if (!f || active.value) return;
    group.value = f.g;
    const row = f.row;
    active.value = row;
    shownRoot.value = d.root || row.id;
    resetForm(saves[row.id]);
    // The saved draft first: it has the split cells and the cell type, which
    // this tab's copy does not (Nseraf, report 639). Then this tab's ticks.
    if (!saves[row.id]) {
      applyDraft(row.id);
      if (d.form) Object.assign(form, d.form);
    }
    lastSnap.set(row.id, JSON.stringify(currentDraft()));
  } catch { /* nothing kept */ } finally { draftReady = true; saveDraft(); }
}
watch([group, active, shownRoot, () => ({ ...form })], saveDraft, { deep: true });

const history = useCellHistoryStore();
/** The jump opens neuroglancer's Selection panel on the right; it means
 *  nothing here (Ames 2026-11-19: "I don't want the selection window to
 *  appear"). Close it as it opens, the way Cilia Quest does. */
function closeSelectionPanel() {
  const shut = () => { try { const vis = (window as any).viewer?.selectionDetailsState?.location?.watchableVisible; if (vis && vis.value) vis.value = false; } catch { /* no such panel */ } };
  shut(); setTimeout(shut, 300); setTimeout(shut, 1200);
}
/** Slim: the fragment and what you are playing; Complete opens the checklist
 *  (Ames 2026-11-19: "when I'm ready to complete it, then I hit complete and
 *  then the rest of it folds down"). */
const finishing = ref(false);
/** Back to the lab's start point: the fragment is the piece there (report 663). */
function goStart() {
  const a = active.value;
  if (!a?.pt) return;
  // Only the view moves: the cells on screen (pieces being cut off) stay.
  try { (window as any).viewer.navigationState.position.value = Float32Array.from(a.pt); } catch { /* no viewer yet */ }
}
const startCopied = ref(false);
async function copyStart() {
  const a = active.value;
  if (!a?.pt) return;
  try { await navigator.clipboard.writeText(a.pt.join(', ')); startCopied.value = true; setTimeout(() => { startCopied.value = false; }, 1500); } catch { /* no clipboard */ }
}
async function open(row: OrphanSeg) {
  void flushProgress();
  // Recenter, or the one already open: only fly back to it. Its saved view
  // would throw away what was done since (as a claimed cell, report 325).
  // On screen already, as after a reload or Start playing: it is the one you
  // are working on, and the screen is newer than its saved view (Kim Fenley,
  // report 705: My Cells opened it fresh, her highlights and pieces gone).
  const here = !saves[row.id] && fragmentInView(row.id);
  if ((active.value?.id ?? activeFragment.id) === row.id || here) {
    if (active.value?.id !== row.id) {   // the tab opened again on the one you are working on
      active.value = row;
      if (here) shownRoot.value = heldOf(row.id)?.root || localDrafts()[row.id]?.root || row.id;
      resetForm(saves[row.id]);
      if (!saves[row.id]) applyDraft(row.id);
    }
    const wasActive = activeFragment.id === row.id;
    activeFragment.id = row.id;
    // Fly back with the cells on screen kept (pieces being cut off, highlights).
    if (!here) history.jumpToCell(shownRoot.value || row.id, row.pt, { keep: true });
    closeSelectionPanel();
    if (!wasActive && isMine(row.id)) void autosaveFragmentView(row.id);
    await followRoot(row);
    return;
  }
  // Leaving one of yours: its view is saved first, as a claimed cell's is.
  const leftId = active.value?.id ?? activeFragment.id;
  const leftMine = !!leftId && !saves[leftId] && isMine(leftId);
  if (leftId && leftMine) await autosaveFragmentView(leftId);
  const fresh = leftMine || freshNext;
  freshNext = false;
  active.value = row;
  shownRoot.value = row.id;
  resetForm(saves[row.id]);
  if (!saves[row.id]) applyDraft(row.id);
  finishing.value = false;
  claimMsg.value = '';
  progressNote.value = '';
  // Its own saved view (layers, annotations, Highlight marks, camera), or a
  // fresh start: the last fragment's marks are not this one's.
  const h = heldOf(row.id);
  const saved = !saves[row.id] && h ? bestLink(h).link : (!saves[row.id] ? localDrafts()[row.id]?.link || null : null);
  const opened = !!saved && openStartLink(saved);
  activeFragment.id = row.id;
  if (opened) {
    await new Promise(res => setTimeout(res, 1500));   // the view's layers load
    if (active.value?.id !== row.id) return;
  } else {
    // Fresh layers are made anew: the fragment is put into the new Retina
    // layer once it exists (Ames 2026-11-21: Skip "gives me empty 3D").
    if (fresh) { await freshLayers(); if (active.value?.id !== row.id) return; }
    history.jumpToCell(row.id, row.pt);
    // Just after fresh layers the viewer ignores a new position for a beat,
    // and the crosshairs stayed on the last fragment (Nseraf, report 698).
    if (fresh) await settleAt(row);
  }
  closeSelectionPanel();
  if (isMine(row.id) || saved) firstViewSave(row.id, !!saved);
  else setTimeout(() => { if (activeFragment.id === row.id && isMine(row.id)) firstViewSave(row.id, false); }, 1500);
  await followRoot(row);
}
/** Put the crosshairs on the fragment's start point, again until the viewer
 *  takes it (5 s at most): fresh layers leave it ignoring positions briefly. */
async function settleAt(row: OrphanSeg) {
  if (!row.pt) return;
  const v: any = (window as any).viewer;
  for (let i = 0; i < 50 && active.value?.id === row.id; i++) {
    try {
      const p = v.navigationState.position.value;
      if (p?.length === 3 && row.pt.every((n, k) => Math.abs(p[k] - n) < 1)) return;
      v.navigationState.position.value = Float32Array.from(row.pt);
    } catch { /* viewer busy */ }
    await new Promise(res => setTimeout(res, 100));
  }
}
/** Skip, Release or Complete: the next fragment starts without this one's marks. */
let freshNext = false;
/** The dataset's own layers, keeping the player's display settings, as a
 *  claimed cell with no view of its own starts (CellLibraryPanel freshLayersForClaim). */
async function freshLayers() {
  const before = currentSegLayer();
  try {
    const ds = findDatasetBySegName(currentSegLayerName());
    const viewer: any = (window as any).viewer;
    if (!ds?.layers?.length || !viewer?.layerSpecification) return;
    const snap = keepDisplayEnabled() ? snapshotDisplay() : null;
    viewer.layerSpecification.restoreState(ds.layers);
    restoreDisplayAfterLoad(snap);
  } catch (e) { console.warn('[fragments] could not start with fresh layers:', e); return; }
  // Merge or cut, if on, moves to the new layer (report 737).
  rebindToolSoon(1500);
  // Wait (5 s at most) for the new segmentation layer to be ready to show cells.
  for (let i = 0; i < 50; i++) {
    const now = currentSegLayer();
    if (now && now !== before && now.layer?.displayState?.segmentationGroupState?.value?.visibleSegments) return;
    await new Promise(res => setTimeout(res, 100));
  }
}


const onHowTo = () => { helpOpen.value = true; };
onMounted(() => document.addEventListener('nge:fragments-howto', onHowTo));
onUnmounted(() => document.removeEventListener('nge:fragments-howto', onHowTo));
/** Released from My Cells: no longer yours here either. */
function onReleased(e: Event) {
  const id = (e as CustomEvent).detail?.id;
  if (!id) return;
  if (myClaim.value === id) myClaim.value = null;
  if (pending?.id === id) { pending = null; clearTimeout(saveTimer); }
  if (active.value?.id === id) freshNext = true;
}
onMounted(() => document.addEventListener('nge:fragment-released', onReleased));
onUnmounted(() => document.removeEventListener('nge:fragment-released', onReleased));


// ── A fragment is tracked like a claimed cell (Ames 2026-11-21: "a lost
// fragment is essentially a cell so you need to track the ID from the initial
// coordinates"). Its anchor is a supervoxel at the spot the lab listed it;
// that supervoxel's root is the fragment's ID now, after anyone's merges and
// cuts. The anchor and the ID are kept on the claim (fragments.progress).
const anchors: Record<string, string> = {};
/** The supervoxel at a place, from the stored volume or, failing that, from
 *  the chunks on screen once they load (as a cell claim's anchor is read). */
function loadedSupervoxelAt(pt: [number, number, number]): string | null {
  try {
    const v: any = (window as any).viewer;
    const p = Float32Array.from(pt);
    for (const ml of v?.layerManager?.managedLayers ?? []) {
      if (ml.archived || !ml.layer?.displayState?.segmentSelectionState) continue;
      for (const rl of ml.layer.renderLayers ?? []) {
        const got = rl.getValueAt?.(p);
        const sv = got == null ? '' : String(Array.isArray(got) ? got[0] : got);
        if (sv && sv !== '0' && Math.floor(Number(sv) / 2 ** 56) === 1) return sv;
      }
    }
  } catch { /* viewer not ready */ }
  return null;
}
async function anchorAt(row: OrphanSeg): Promise<string | null> {
  const direct = await supervoxelAtPlace(row.pt).catch(() => null);
  if (direct && direct !== '0') return direct;
  for (let i = 0; i < 14 && active.value?.id === row.id; i++) {
    const sv = loadedSupervoxelAt(row.pt);
    if (sv) return sv;
    await new Promise(res => setTimeout(res, 500));
  }
  return null;
}
/** The fragment's old IDs leave the segment list and its new one shows, as
 *  neuroglancer's own merge does. Taking an old ID out of the visible set
 *  alone left it listed with its eye off: after a merge in B/K Dendrites the
 *  old version stayed in the list, hidden, for the player to delete by hand
 *  (Nseraf, report 742). Out of the list (selectedSegments) takes it out of
 *  the visible set too. */
function swapShown(olds: (string | null | undefined)[], root: string) {
  try {
    const group = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value;
    if (!group?.visibleSegments) return;
    for (const old of olds) {
      if (!old || old === root) continue;
      const u = Uint64.parseString(old);
      group.visibleSegments.delete(u);
      group.selectedSegments?.delete(u);
    }
    group.visibleSegments.add(Uint64.parseString(root));
  } catch { /* layer went away */ }
}
function showRoot(row: OrphanSeg, root: string) {
  if (active.value?.id !== row.id || root === shownRoot.value) return;
  swapShown([shownRoot.value, row.id], root);
  shownRoot.value = root;
}
/** Each followRoot call in turn: an earlier one answering late (the ID of a
 *  merge halfway through a queue) must not show over a newer one (report 742). */
let followSeq = 0;
/** Find the fragment's current ID and show it. Returns it, or null. */
async function followRoot(row: OrphanSeg): Promise<string | null> {
  const seq = ++followSeq;
  const h = heldOf(row.id), loc = localDrafts()[row.id];
  let anchor = anchors[row.id] || h?.anchor || loc?.anchor || null;
  // The ID saved on the claim, at once, while the anchor is looked up. Only
  // while nothing newer shows: after an edit the saved ID is the old one, and
  // showing it again put it back in the list (report 742).
  if ((h?.root || loc?.root) && (!shownRoot.value || shownRoot.value === row.id)) showRoot(row, (h?.root || loc?.root)!);
  let root: string | null = null;
  if (anchor) root = await getRootFromSupervoxel(anchor).catch(() => null);
  if (!root) {
    const sv = await anchorAt(row);
    if (!sv || active.value?.id !== row.id) return null;
    root = await getRootFromSupervoxel(sv).catch(() => null);
    if (!root) return null;
    // A new anchor only when that spot is still this fragment (or what it became).
    const ours = root === row.id || !!(await ancestorAmong(root, [row.id]).catch(() => undefined));
    if (ours) anchor = sv;
  }
  if (active.value?.id !== row.id) return root;
  if (seq !== followSeq) return root;
  if (anchor) anchors[row.id] = anchor;
  showRoot(row, root);
  const known = h?.root || loc?.root || row.id;
  saveLocalDraft(row.id, { root, anchor });
  // Kept on the claim when it is this player's, so another computer finds it too.
  if (isMine(row.id) && (anchor !== (h?.anchor || null) || root !== known)) {
    void sendProgress(row.id, { anchorSv: anchor || undefined, rootId: root });
  }
  return root;
}
const isMine = (id: string) => myClaim.value === id || !!heldOf(id);

// ── The work so far, saved as the player goes: ticks, point, type and note
// come back after a reload, on another computer, and from My Cells.
const progressNote = ref('');
function currentDraft(): FragmentDraft {
  // A Rogue Nucleus's point starts at the nucleus by itself: that is not work,
  // and saving it would claim the nucleus as a started one just for looking.
  const r = active.value;
  const dflt = !!(r?.rogue && form.point && r.pt.every((n, i) => n === form.point![i]));
  // Nor is the cell type CAVE already has (prefillType): Rogue Nuclei asks its own.
  return { fixed: form.fixed, ends: form.ends, where: form.where, point: form.point && !dflt ? [...form.point] as [number, number, number] : null,
    pointOk: form.pointOk && !dflt, note: form.note, cellType: r?.rogue ? '' : form.cellType, cellTypeCustom: r?.rogue ? '' : form.cellTypeCustom,
    pieces: pieces.list.map(p => ({ root: p.root, pt: [...p.pt] as [number, number, number], cellType: p.cellType, cellTypeCustom: p.cellTypeCustom })),
    piecesOpen: pieces.open, nucId: form.nucId.trim(), noNucleus: form.noNucleus, bkStraight: form.bkStraight,
    ...(active.value?.rogue ? { rogueNucleus: form.rogueNucleus, rogueType: form.rogueType, rogueTypeOther: form.rogueTypeOther, rogueLook: form.rogueLook } : {}) };
}
const lastSnap = new Map<string, string>();
const draftWork = (d: FragmentDraft) => d.fixed || d.ends || !!d.point || !!d.note.trim() || !!d.cellType || !!d.cellTypeCustom.trim() || !!d.pieces?.length
  || !!d.nucId || !!d.noNucleus || !!d.bkStraight || !!d.rogueType || !!d.rogueTypeOther || d.rogueLook === 'abnormal' || d.rogueNucleus === 'none';
/** The newest saved work for a fragment, from the server's claim or this browser. */
function applyDraft(id: string) {
  const h = heldOf(id), loc = localDrafts()[id];
  const d = (loc?.draft && (loc.at || 0) > (h?.draftAt || 0)) ? loc.draft : (h?.draft || loc?.draft || null);
  if (d) {
    Object.assign(form, { fixed: !!d.fixed, ends: !!d.ends, where: d.where === 'soma' ? 'soma' : 'dendrite',
      point: d.point || null, pointOk: !!(d.point && d.pointOk), note: d.note || '',
      cellType: d.cellType || '', cellTypeCustom: d.cellTypeCustom || '',
      nucId: d.nucId || '', noNucleus: !!d.noNucleus,
      bkStraight: (['yes', 'no', 'unsure'].includes(d.bkStraight as string) ? d.bkStraight : '') as BkStraight,
      rogueNucleus: d.rogueNucleus === 'none' ? 'none' : 'real', rogueType: ROGUE_TYPES.some(t => t.key === d.rogueType) ? d.rogueType! : '',
      rogueLook: d.rogueLook === 'abnormal' ? 'abnormal' : 'normal', rogueTypeOther: String(d.rogueTypeOther || '') });
    resetPieces(Array.isArray(d.pieces) ? d.pieces : []);
    if (d.piecesOpen) pieces.open = true;
    form.pointMsg = d.point ? `Saved at ${d.point.join(', ')}.` : '';
  }
  lastSnap.set(id, JSON.stringify(currentDraft()));
}
let pending: { id: string; draft: FragmentDraft } | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function queueProgress() {
  const a = active.value;
  if (!a || saves[a.id] || form.saved) return;
  const d = currentDraft();
  const snap = JSON.stringify(d);
  if (snap === lastSnap.get(a.id)) return;
  lastSnap.set(a.id, snap);
  saveLocalDraft(a.id, { draft: d });   // this browser at once
  const h = heldOf(a.id);
  if (h) { h.draft = d; h.draftAt = Date.now(); }
  if (!draftWork(d) && !isMine(a.id)) return;
  pending = { id: a.id, draft: d };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushProgress(), 1200);
}
async function flushProgress() {
  clearTimeout(saveTimer);
  const p = pending; pending = null;
  if (!p) return;
  await sendProgress(p.id, { draft: p.draft, anchorSv: anchors[p.id], rootId: active.value?.id === p.id && shownRoot.value !== p.id ? shownRoot.value || undefined : undefined });
}
/** Saves on the claim; working on a fragment claims it, as Play would. */
/** When each was skipped or released here. */
const letGoAt = new Map<string, number>();
async function sendProgress(id: string, body: { draft?: FragmentDraft; anchorSv?: string; rootId?: string | null }) {
  const sentAt = performance.now();
  try {
    const res = await secureWrite<{ saved: boolean; kept?: boolean; reason?: string; keptIds?: string[] }>('fragments.progress', { fragmentId: id, ...body });
    if (res && res.saved) {
      // Skipped or released while this save was on its way: the server took it
      // for a new claim, so it is given back again (found 2026-12-20).
      if ((letGoAt.get(id) ?? -1) > sentAt) { void secureWrite('fragments.release', { fragmentId: id }).catch(() => undefined); return; }
      if (!heldOf(id)) heldFragments.list.push({ id, kept: !!res.kept, at: new Date().toISOString() });
      const h = heldOf(id)!;
      if (res.kept) markKept(id);
      if (body.draft) { h.draft = body.draft; h.draftAt = Date.now(); }
      if (body.anchorSv) h.anchor = body.anchorSv;
      if (body.rootId) h.root = body.rootId;
      if (active.value?.id === id) { progressNote.value = 'Progress saved.'; if (!myClaim.value) myClaim.value = id; }
      return;
    }
    if (active.value?.id !== id) return;
    progressNote.value = res && res.reason === 'full'
      ? `Saved in this browser only: you have ${FRAGMENT_LIMIT} Lost Fragments started. Complete or skip one in My Cells.`
      : res && res.reason === 'held' ? 'Saved in this browser only: another player is working on this one.'
      : res && res.reason === 'done' ? 'Someone has already completed this one.' : '';
  } catch {
    // A server without fragments.progress yet: an edit still keeps it (fragments.keep).
    if (body.rootId || (body.draft && draftWork(body.draft))) {
      void secureWrite<{ kept: boolean }>('fragments.keep', { fragmentId: id }).then(res => { if (res && res.kept) markKept(id); }).catch(() => undefined);
    }
    if (active.value?.id === id) progressNote.value = 'Saved in this browser.';
  }
}
watch(() => [form.fixed, form.ends, form.where, form.point, form.pointOk, form.note, form.cellType, form.cellTypeCustom,
  form.nucId, form.noNucleus, pieces.open, form.rogueNucleus, form.rogueType, form.rogueTypeOther, form.rogueLook,
  pieces.list.map(p => `${p.root}|${p.cellType}|${p.cellTypeCustom}`).join(',')], queueProgress);
onMounted(() => window.addEventListener('pagehide', flushProgress));
onUnmounted(() => { window.removeEventListener('pagehide', flushProgress); void flushProgress(); });
/** Open for the taking: nobody has completed or claimed it, this player included
 *  (report 656, Ames 2026-12-02: "we should do the assignment improvement"). */
function openForNext(r: OrphanSeg): boolean {
  return !saves[r.id] && !taken.has(r.id) && !held.has(r.id) && !heldFragments.list.some(f => f.id === r.id);
}
async function step(d: number) {
  const g = group.value;
  const rows = cur.value.rows;
  if (d > 0 && isPool(g) && place.value >= rows.length - 1 && pool.more[g]) await loadPage(g);
  if (!rows.length) return;
  if (d < 0) {
    const i = place.value < 0 ? rows.length - 1 : (place.value - 1 + rows.length) % rows.length;
    void open(rows[i]);
    return;
  }
  // Next skips the ones already completed or claimed, by anyone, loading more
  // of the lab's list as it goes; Previous still steps through every one.
  const from = place.value;
  for (let k = from + 1; ; k++) {
    if (k >= rows.length) {
      if (isPool(g) && pool.more[g]) {
        // A failed read is not "every one is taken" (Nseraf, report 764).
        if (!(await loadPage(g))) { claimMsg.value = 'Pyr could not reach the server for more fragments. Try again in a moment.'; return; }
        if (k < rows.length) { k--; continue; }
      }
      break;
    }
    if (openForNext(rows[k])) { void open(rows[k]); return; }
  }
  // Nothing open after this one: wrap around to the start of the list.
  for (let k = 0; k < Math.max(0, from); k++) if (openForNext(rows[k])) { void open(rows[k]); return; }
  claimMsg.value = 'Every fragment in this list is completed or claimed.';
}
// ── Play (util/play.ts): Submit, then the next one not yet done ─────
/** Fragments skipped on this page: Play does not hand them back. */
const skippedHere = reactive(new Set<string>());
/** The next fragment: a stashed one first when playing Stashed, else the
 *  server's most central one not done, held or edited, from this difficulty
 *  on (fragments.next). */
async function nextUndone(): Promise<{ g: GroupKey; row: OrphanSeg } | null | 'error'> {
  const free = (r: OrphanSeg) => !saves[r.id] && !taken.has(r.id) && !held.has(r.id) && !keptFragmentIds.value.includes(r.id) && r.id !== active.value?.id && !skippedHere.has(r.id);
  if (group.value === 'stashed') { const row = STASHED.find(free); if (row) return { g: 'stashed', row }; }
  // Rogue Nuclei stays in its own list, in the lab's order: none left is none left.
  if (group.value === 'rogue') { const row = ROGUE_ROWS.find(free); return row ? { g: 'rogue', row } : null; }
  // Glia Quest too, in the lab's Final Rank order.
  if (group.value === 'gliadec') { const row = GLIA_CENSUS_ROWS.find(free); return row ? { g: 'gliadec', row } : null; }
  try {
    const res = await secureWrite<{ row: any }>('fragments.next', {
      difficulties: isPool(group.value) ? [group.value] : [],
      skip: [...skippedHere, ...(active.value ? [active.value.id] : []), ...held, ...taken].slice(-400),
    });
    if (res?.row) {
      const row = fromPool(res.row);
      const g: PoolKey = isBkKey(group.value) && row.bk ? bkKeyOf(row) : res.row.difficulty as PoolKey;
      const rows = POOL_ROWS[g];
      if (!rows.some(x => x.id === row.id)) { rows.push(row); rows.sort((a, b) => (a.rank || 0) - (b.rank || 0)); }
      remember(g, rows.find(x => x.id === row.id)!);
      return { g, row: rows.find(x => x.id === row.id)! };
    }
  } catch {
    // The server can't say: that is not "none left" (Nseraf, reports 740, 753, 764).
    return 'error';
  }
  return null;
}
const allDone = ref(false);
/** Why Play has none to give. Rogue Nuclei said "You have answered every
 *  fragment here" with 8 of 97 still held by players (Ames 2026-12-20). */
const noneLeft = computed(() => {
  const list = group.value === 'rogue' ? ROGUE_ROWS : group.value === 'gliadec' ? GLIA_CENSUS_ROWS : null;
  if (!list) {
    const n = heldLeft.value;
    return n > 0 ? `The ${fmt(n)} left here ${n === 1 ? 'is' : 'are'} being worked on by other players. Thank you!` : 'You have answered every fragment here. Thank you!';
  }
  const left = list.filter(r => !saves[r.id] && !taken.has(r.id) && !isMine(r.id));
  const skipped = left.filter(r => skippedHere.has(r.id) && !held.has(r.id)).length;
  const others = left.length - skipped;
  if (others && skipped) return `No new ones right now: ${fmt(others)} ${others === 1 ? 'is' : 'are'} with other players, and you skipped ${fmt(skipped)}.`;
  if (others) return `The ${fmt(others)} left here ${others === 1 ? 'is' : 'are'} being worked on by other players. Thank you!`;
  if (skipped) return `Only the ${skipped === 1 ? 'one' : fmt(skipped)} you skipped ${skipped === 1 ? 'is' : 'are'} left. The full view lists ${skipped === 1 ? 'it' : 'them'}.`;
  return 'You have answered every fragment here. Thank you!';
});
/** Play could not ask the server for the next one: it asks again shortly. */
const waitNote = ref('');
/** Play landed here: hold it for this player. If someone got there first,
 *  move on to the next one. Without the server, play on unclaimed. */
async function claimHere(row: OrphanSeg) {
  try {
    const res = await secureWrite<{ claimed: boolean; reason?: string }>('fragments.claim', { fragmentId: row.id });
    if (res && res.claimed) {
      myClaim.value = row.id;
      // Landing here let go of the last one, unless it was kept.
      heldFragments.list = heldFragments.list.filter(f => f.kept || f.id === row.id);
      if (!heldFragments.list.some(f => f.id === row.id)) heldFragments.list.push({ id: row.id, kept: false, at: new Date().toISOString() });
      const h = heldOf(row.id)!;
      if (anchors[row.id] && h.anchor !== anchors[row.id]) {
        void sendProgress(row.id, { anchorSv: anchors[row.id], rootId: active.value?.id === row.id && shownRoot.value !== row.id ? shownRoot.value : undefined });
      }
      return;
    }
    // Five started already: back to those.
    if (res && res.claimed === false && res.reason === 'full') {
      setHeldFragments(((res as any).keptIds || []).map((id: string) => ({ fragment_id: id, kept: true })));
      // Only with one to go back to: otherwise the page and the server count
      // differently, and Next and claim chase each other (Nseraf, report 789).
      if (active.value?.id === row.id && playing.value) {
        if (nextKept()) void playNext();
        else claimMsg.value = `You have ${FRAGMENT_LIMIT} Lost Fragments started. Complete or skip one first: they are in My Cells.`;
      }
      return;
    }
    // Only a plain "someone has it" moves Play on; anything else plays on.
    if (!res || res.claimed !== false || (res.reason !== 'done' && res.reason !== 'held')) return;
    (res.reason === 'done' ? taken : held).add(row.id);
    if (active.value?.id === row.id && playing.value && !saves[row.id]) playNext();
  } catch { /* the server can't say; keep playing */ }
}
/** Claim from the full view, without Play (Ames 2026-11-20: "We do need a
 *  button for claim"). One claim per player, as with Play: claiming this one
 *  lets go of the last. */
const claimMsg = ref('');
const claiming = ref(false);
async function claimActive() {
  const a = active.value;
  if (!a || claiming.value) return;
  claiming.value = true; claimMsg.value = '';
  try {
    const res = await secureWrite<{ claimed: boolean; reason?: string }>('fragments.claim', { fragmentId: a.id });
    if (res && res.claimed) {
      myClaim.value = a.id; held.delete(a.id); claimMsg.value = 'Yours. Your progress saves as you go, until you skip or complete it.';
      if (!heldOf(a.id)) heldFragments.list.push({ id: a.id, kept: false, at: new Date().toISOString() });
      void sendProgress(a.id, { anchorSv: anchors[a.id], rootId: shownRoot.value !== a.id ? shownRoot.value : undefined, draft: currentDraft() });
      return;
    }
    if (res && res.claimed === false && res.reason === 'done') { taken.add(a.id); claimMsg.value = 'Someone has already completed this one.'; return; }
    if (res && res.claimed === false && res.reason === 'full') { claimMsg.value = `You have ${FRAGMENT_LIMIT} Lost Fragments started. Complete or skip one first: they are in My Cells.`; return; }
    if (res && res.claimed === false) { held.add(a.id); claimMsg.value = 'Another player is working on this one.'; return; }
    claimMsg.value = 'Could not claim it. Try again in a moment.';
  } catch (e: any) { claimMsg.value = e?.preview ? e.message : 'Could not claim it. Try again in a moment.'; }
  finally { claiming.value = false; }
}
async function releaseActive() {
  const a = active.value;
  if (!a || myClaim.value !== a.id) return;
  myClaim.value = null; claimMsg.value = 'Let go. Someone else can claim it now.';
  pending = null; clearTimeout(saveTimer);
  logLetGo(a.id, shownRoot.value);
  keepingNuclei.delete(a.id);
  letGoAt.set(a.id, performance.now());
  dropHeld(a.id);
  freshNext = true;
  await secureWrite('fragments.release', { fragmentId: a.id }).catch(() => undefined);
}
/** With FRAGMENT_LIMIT started, Play takes you to those, one after another,
 *  until one is completed or skipped (Ames 2026-11-21). */
function nextKept(): { g: GroupKey; row: OrphanSeg } | null {
  const ids = keptFragmentIds.value.filter(id => !saves[id]);
  if (ids.length < FRAGMENT_LIMIT) return null;
  const at = active.value ? ids.indexOf(active.value.id) : -1;
  let other: { g: GroupKey; row: OrphanSeg } | null = null;
  for (let k = 1; k <= ids.length; k++) {
    const f = findRow(ids[(at + k + ids.length) % ids.length]);
    if (!f || f.row.id === active.value?.id) continue;
    // On B/K, a B/K one first (report 737); on Rogue Nuclei, a nucleus.
    if (inFocus(f)) return f;
    other = other || f;
  }
  // Glia Quest is one press each and keeps nothing, so a full set of started
  // Lost Fragments does not stop it (Ames 2026-12-20).
  return gliaOnly.value ? null : other;
}
/** A B/K fragment this player holds and has not sent, if any. */
function heldBk(): { g: GroupKey; row: OrphanSeg } | null {
  for (const h of heldFragments.list) {
    const f = findRow(h.id);
    if (f && isBk(f) && !saves[f.row.id]) return f;
  }
  return null;
}
const isBk = (f: { g: GroupKey; row: OrphanSeg }) => isBkKey(f.g) || !!f.row.bk;
/** In the group in front: B/K on the B/K tab, Rogue Nuclei and Glia Quest on theirs, the rest on Lost Fragments. */
const inFocus = (f: { g: GroupKey; row: OrphanSeg }) => bkOnly.value ? isBk(f) : rogueOnly.value ? f.g === 'rogue' : gliaOnly.value ? f.g === 'gliadec' : f.g !== 'rogue' && f.g !== 'gliadec';
function heldInFocus(): { g: GroupKey; row: OrphanSeg } | null {
  for (const h of heldFragments.list) {
    const f = findRow(h.id);
    if (f && inFocus(f) && !saves[f.row.id]) return f;
  }
  return null;
}
/** One this player started in the group in front, other than the one open and the ones skipped here. */
function startedInFocus(): { g: GroupKey; row: OrphanSeg } | null {
  for (const h of heldFragments.list) {
    const f = findRow(h.id);
    if (f && inFocus(f) && !saves[f.row.id] && !taken.has(f.row.id) && !held.has(f.row.id) && f.row.id !== active.value?.id && !skippedHere.has(f.row.id)) return f;
  }
  return null;
}
/** The group a fragment shows in on the B/K tab: its own set. */
const bkGroupOf = (f: { g: GroupKey; row: OrphanSeg }): GroupKey => (isBkKey(f.g) ? f.g : bkKeyOf(f.row));
const fullNote = ref('');
async function playNext() {
  const kept = nextKept();
  if (kept) {
    allDone.value = false;
    fullNote.value = `You have ${FRAGMENT_LIMIT} Lost Fragments started. Complete or skip one, and Play gives you new ones again.`;
    group.value = bkOnly.value && isBk(kept) ? bkGroupOf(kept) : kept.g;
    void open(kept.row);
    void claimHere(kept.row);
    document.dispatchEvent(new CustomEvent('nge:play-landed', { detail: { title: 'Finish this one first', cell: 'Cell ID: ' + idNow(kept.row.id) } }));
    return;
  }
  fullNote.value = '';
  const at = active.value?.id;
  const n = await nextUndone();
  if (n === 'error') {
    allDone.value = false;
    waitNote.value = 'Pyr could not reach the server for the next fragment. Trying again in a moment…';
    retryLater('next', () => { if (playing.value && active.value?.id === at) void playNext(); else waitNote.value = ''; });
    return;
  }
  waitNote.value = ''; retryDone('next');
  if (!n) {
    if (active.value?.id !== at) return;
    // Nothing new, but one you started is still yours: back to that one.
    const mine = startedInFocus();
    if (mine) {
      allDone.value = false;
      group.value = bkOnly.value && isBk(mine) ? bkGroupOf(mine) : mine.g;
      void open(mine.row);
      void claimHere(mine.row);
      document.dispatchEvent(new CustomEvent('nge:play-landed', { detail: { title: 'Your Cell', cell: 'Cell ID: ' + idNow(mine.row.id) } }));
      return;
    }
    allDone.value = true;
    // Skipped, or another player's: it closes. It stayed on the bar, and Skip
    // looked dead (Ames 2026-12-20: "I can't skip", Rogue Nuclei).
    const a = active.value;
    if (a && !saves[a.id] && !isMine(a.id)) {
      if (activeFragment.id === a.id) activeFragment.id = null;
      active.value = null;
      finishing.value = false;
    }
    return;
  }
  allDone.value = false;
  group.value = n.g;
  void open(n.row);
  void claimHere(n.row);
  document.dispatchEvent(new CustomEvent('nge:play-landed', { detail: { title: 'Your Cell', cell: 'Cell ID: ' + idNow(n.row.id) } }));
}
/** Later (Ames 2026-11-21: "come back later and get another cell to be
 *  working on multiple cells at a time"; in the full view): this one stays
 *  yours, a started fragment in My Cells with its view saved, and you get the
 *  next. Up to FRAGMENT_LIMIT at once, as with any started fragment. */
const laterBusy = ref(false);
async function later() {
  const a = active.value;
  if (!a || saves[a.id] || laterBusy.value) return;
  laterBusy.value = true; claimMsg.value = '';
  try {
    if (!keptFragmentIds.value.includes(a.id)) {
      const res = await secureWrite<{ kept: boolean; reason?: string }>('fragments.keep', { fragmentId: a.id }).catch(() => null);
      if (!res || !res.kept) {
        claimMsg.value = res && res.reason === 'full'
          ? `You have ${FRAGMENT_LIMIT} Lost Fragments started. Complete or skip one first: they are in My Cells.`
          : res && res.reason === 'held' ? 'Another player is working on this one.'
          : 'Could not keep it for later. Try again in a moment.';
        return;
      }
      markKept(a.id);
      if (!myClaim.value) myClaim.value = a.id;
    }
    await flushProgress();
    // The view is saved as you leave it (open), and Play hands you the next.
    if (playing.value) { await playNext(); return; }
    const n = await nextUndone();
    if (n === 'error') { claimMsg.value = 'Kept for later. Pyr could not reach the server for the next one. Try again in a moment.'; return; }
    if (!n) { allDone.value = true; return; }
    group.value = n.g;
    await open(n.row);
    void claimHere(n.row);
  } finally { laterBusy.value = false; }
}
/** Skip: give the fragment back, then the next one. */
function skip() {
  const a = active.value;
  if (a && !saves[a.id]) {
    if (myClaim.value === a.id) myClaim.value = null;
    if (pending?.id === a.id) { pending = null; clearTimeout(saveTimer); }
    logLetGo(a.id, shownRoot.value);
    keepingNuclei.delete(a.id);
  letGoAt.set(a.id, performance.now());
    dropHeld(a.id);
    freshNext = true;
    skippedHere.add(a.id);
    void secureWrite('fragments.release', { fragmentId: a.id }).catch(() => undefined);
    // Nothing of it comes back on a reload: the ticks, notes and split cells go too.
    resetForm();
    lastSnap.set(a.id, JSON.stringify(currentDraft()));
    saveDraft();
  }
  void playNext();
}
const idNow = (id: string) => (active.value?.id === id && shownRoot.value) || heldOf(id)?.root || localDrafts()[id]?.root || id;
function findRow(id: string): { g: GroupKey; row: OrphanSeg } | null {
  const st = STASHED.find(r => r.id === id);
  if (st) return { g: 'stashed', row: st };
  return ROWS.get(id) || null;
}
// Pressing Play while a fragment is open and not yet submitted stays on it
// (Ames 2026-11-19: Play took her from Smaller back to Large, losing her note).
/** Where Start playing takes you back to (Ames 2026-11-21: "launch players
 *  back where they were"): the fragment open now if it is not sent, else the
 *  one you last worked on (the server's newest claim; saving work renews it),
 *  else none. */
const resumeId = computed(() => {
  const a = active.value;
  if (a && !saves[a.id]) return a.id;
  const m = myClaim.value;
  return m && !saves[m] && findRow(m) ? m : null;
});
let listLoad: Promise<void> | null = null;
async function playResume() {
  if (restoring) await restoring;
  // After a reload the server's list says which fragment was yours: wait for it.
  if (!heldFragments.loaded && !active.value) {
    listLoad = listLoad || loadAnswers();
    await Promise.race([listLoad, new Promise(res => setTimeout(res, 6000))]);
  }
  const a = active.value;
  const af = a ? findRow(a.id) : null;
  if (a && !saves[a.id] && (!af || inFocus(af))) {
    void claimHere(a);
    // Back on it after a reload: it autosaves again and My Cells says Active (report 705).
    if (activeFragment.id !== a.id && fragmentInView(a.id)) { activeFragment.id = a.id; firstViewSave(a.id, false); }
    document.dispatchEvent(new CustomEvent('nge:play-landed', { detail: { title: 'Your Cell', cell: 'Cell ID: ' + idNow(a.id) } }));
    return;
  }
  // The fragment this player holds, from another computer or an earlier visit.
  // On B/K, a B/K one: an Easy/Medium/Hard claim does not pull the player out of B/K (Nseraf, report 737).
  let mine = myClaim.value ? findRow(myClaim.value) : null;
  if (bkOnly.value && mine && !isBk(mine)) mine = heldBk();
  else if (mine && !inFocus(mine)) mine = heldInFocus();
  // The list to play from is the picked quest's own.
  if (gliaOnly.value) group.value = 'gliadec'; else if (rogueOnly.value) group.value = 'rogue';
  if (mine && !saves[mine.row.id]) {
    group.value = bkOnly.value && isBk(mine) ? bkGroupOf(mine) : mine.g;
    void open(mine.row);
    void claimHere(mine.row);
    document.dispatchEvent(new CustomEvent('nge:play-landed', { detail: { title: 'Your Cell', cell: 'Cell ID: ' + idNow(mine.row.id) } }));
    return;
  }
  playNext();
}
watch(() => props.playTick, t => { if (t && restoring) void playResume(); });
/** The fragment open before the library closed comes back first; Play waits for it. */
let restoring: Promise<void> | null = null;
onMounted(() => { restoring = restoreDraft(); void restoring.then(() => { if (props.playTick) void playResume(); }); });
const onSkip = () => skip();
onMounted(() => document.addEventListener('nge:play-skip-fragment', onSkip));
onUnmounted(() => document.removeEventListener('nge:play-skip-fragment', onSkip));
const playing = computed(() => play.on === 'fragments');

/** The group menu on the fragment line (Ames 2026-11-19: "How do I switch from
 *  large to medium to small?", the group buttons are hidden while playing). */
/** Highlight mode (Ames 2026-11-19: "make it easier to open highlight mode
 *  here"). It runs beside Merge and Cut: Ctrl+click goes to them, H+click to it. */
function openHighlight() { document.dispatchEvent(new CustomEvent('nge:open-highlight')); }
const copied = ref(false);
/** The slim bar keeps the note box closed until asked (Ames 2026-11-19: "this box is too big"). */
const noteOpen = ref(false);
const helpOpen = ref(false);
/** The instructions open by themselves the first time a player comes to
 *  Lost Fragments, in the same box as the Cilia Quest's (Ames 2026-11-20:
 *  "We need an instructions pop-up for lost fragments as well"); ? opens
 *  them again. */
const HOWTO_SEEN_KEY = 'nge-lf-howto-seen';
/** Rogue Nuclei has its own how to, shown the first time too (Ames 2026-12-18). */
const ROGUE_SEEN_KEY = 'nge-rogue-howto-seen';
const GLIA_CENSUS_SEEN_KEY = 'nge-glia-census-howto-seen';
const seenKey = () => (rogueOnly.value ? ROGUE_SEEN_KEY : gliaOnly.value ? GLIA_CENSUS_SEEN_KEY : HOWTO_SEEN_KEY);
function closeHelp() {
  helpOpen.value = false;
  try { localStorage.setItem(seenKey(), '1'); } catch { /* private window */ }
}
function maybeHowTo() {
  let seen = true;
  try { seen = localStorage.getItem(seenKey()) === '1'; } catch { /* storage blocked: do not nag */ }
  if (!seen) helpOpen.value = true;
}
onMounted(maybeHowTo);
watch(rogueOnly, on => { if (on) maybeHowTo(); });
watch(gliaOnly, on => { if (on) maybeHowTo(); });
/** Links in the how to: the glia examples (Ames 2026-11-21: "add a link that shows a glia"). */
function onHowtoAction(name: string) {
  const ex = /^rogue-example-(\d)$/.exec(name);
  if (ex) { openRogueExample(Number(ex[1])); return; }
  if (name === 'see-glia') showGliaExample('one');
  else if (name === 'see-glia-fused') showGliaExample('fused');
  else if (name === 'glia-tutorial') { closeHelp(); startGliaTutorial(); }
}
async function copyId(id: string) {
  try { await navigator.clipboard.writeText(id); copied.value = true; setTimeout(() => { copied.value = false; }, 1500); } catch { /* clipboard blocked */ }
}
function onGroupChange(e: Event) { switchGroup((e.target as HTMLSelectElement).value as GroupKey); }
function switchGroup(g: GroupKey) {
  if (g === group.value) return;
  pickGroup(g);
  if (playing.value) { active.value = null; playNext(); }
}
function pickGroup(g: GroupKey) {
  group.value = g;
  if (isPool(g) && !POOL_ROWS[g].length) void loadPage(g);
  if (active.value && !playing.value && !GROUPS.find(x => x.key === g)!.rows.some(r => r.id === active.value!.id)) active.value = null;
}
onMounted(() => { const g = group.value; if (isPool(g)) void loadPage(g); });
// The picked quest sets the list, in one step. It was one watcher per quest:
// from Rogue Nuclei to Glia Quest the first put the list on Easy before the
// second could set it, which read as "Lost Fragments picked" (Ames and illy
// 2026-12-20: "trying to play glia quest still sends me to lost fragments").
// What is open in another quest closes with it, also while playing; it stays
// yours, in My Cells.
watch(() => fragmentFocus.group, f => {
  if (f === 'bk') { if (!isBkKey(group.value)) pickGroup(firstOpenBk()); }
  else if (f) { if (group.value !== f) pickGroup(f); }
  else if (isBkKey(group.value) || group.value === 'rogue' || group.value === 'gliadec') pickGroup('easy');
  const a = active.value, at = a ? findRow(a.id) : null;
  if (at && !inFocus(at)) { void flushProgress(); active.value = null; }
}, { immediate: true });
// The first B/K set has nothing left to play: the tab opens on the second.
watch(() => [pool.counts.bk, pool.counts.bk2, pool.counts.bk3], () => {
  if (bkOnly.value && isBkKey(group.value) && !active.value && bkOpenIn(group.value as PoolKey) === 0 && firstOpenBk() !== group.value) pickGroup(firstOpenBk());
});
// A fragment from another group opened here (My Cells, a reload): Lost Fragments is in front again.
watch(group, g => { if ((bkOnly.value && !isBkKey(g)) || (rogueOnly.value && g !== 'rogue') || (gliaOnly.value && g !== 'gliadec')) setFragmentFocus(''); });
watch(rogueLeft, n => { fragmentFocus.rogueOpen = n; }, { immediate: true });
watch(gliaLeft, n => { fragmentFocus.gliaOpen = n; }, { immediate: true });
// One of these opened from My Cells: its own quest is in front, not Lost Fragments.
watch(group, g => { if (!fragmentFocus.group && (g === 'rogue' || g === 'gliadec')) setFragmentFocus(g); });

/** Complete opens the checklist and reads the crosshairs straight away, so
 *  the point is filled in if they already sit in the fragment (Ames
 *  2026-11-20: "when I hit complete, it pre-fills with the crosshair
 *  position"). A point already saved is kept. */
function openFinish() {
  finishing.value = true;
  // A Rogue Nucleus: the point is the nucleus, where the lab listed it (Ames 2026-12-18).
  const r = active.value;
  if (r?.rogue && !form.point) { form.point = [...r.pt] as [number, number, number]; form.pointOk = true; form.pointMsg = ''; return; }
  if (!form.point && !form.checking) void usePoint();
}
async function usePoint() {
  form.checking = true; form.pointMsg = '';
  try {
    const at = await cellAtCrosshair();
    if (!at.root) { form.pointOk = false; form.pointMsg = at.problem || 'Could not read the crosshairs.'; return; }
    if (pieces.list.some(p => p.root === at.root)) {
      form.pointOk = false; form.pointMsg = 'That cell is on the list of other cells. Put the crosshairs in the main one, or take it off the list.'; return;
    }
    form.point = at.position;
    const visible = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    let inShown = false;
    try { inShown = !!visible?.has(Uint64.parseString(at.root)); } catch { /* */ }
    // After merges and cuts the fragment has a new ID that the list on screen
    // may not have yet (Ames 2026-11-19: the check failed on her edited
    // fragment). Ask what the fragment's own start point belongs to now.
    const row = active.value;
    // Its edit history: the cell under the crosshairs grew out of this
    // fragment (Ames 2026-11-20: "Crosshair check is failing"; the start
    // point read below can't read Retina's segmentation, so it never matched).
    if (!inShown && row) {
      const from = await ancestorAmong(at.root, [shownRoot.value, row.id].filter(Boolean) as string[]).catch(() => undefined);
      if (from && active.value?.id === row.id) {
        inShown = true;
        swapShown([shownRoot.value], at.root);
        shownRoot.value = at.root;
      }
    }
    if (!inShown && row) {
      const sv = await supervoxelAtPlace(row.pt).catch(() => null);
      const now = sv && sv !== '0' ? await getRootFromSupervoxel(sv).catch(() => null) : null;
      if (now && now === at.root && active.value?.id === row.id) {
        inShown = true;
        swapShown([shownRoot.value], now);
        shownRoot.value = now;
      }
    }
    form.pointOk = inShown;
    form.pointMsg = inShown
      ? (row?.rogue ? `In the nucleus, at ${at.position.join(', ')}.` : `Inside the segment, at ${at.position.join(', ')}.`)
      : row?.rogue ? 'The crosshairs are not in this nucleus. Put them inside it and try again.'
      : `The crosshairs are in ${short(at.root)}, which is not on screen. Move them into the segment and try again.`;
  } finally { form.checking = false; }
}

/** Glia Quest Stage 1 (Ames 2026-12-18): is it a glia, yes or no. That alone
 *  can be sent; trunk points and the cell type are optional. No proofreading. */
const census = reactive({ sort: '' as GliaSort, trunks: [] as [number, number, number][], type: '', typeOther: '', msg: '', info: false });
function resetCensus() { Object.assign(census, { sort: '', trunks: [], type: '', typeOther: '', msg: '', info: false }); }
const isCensus = computed(() => !!active.value?.gliaCensus);
/** The crosshairs, read and checked as for any point, added as one trunk. */
async function addTrunk() {
  census.msg = '';
  await usePoint();
  if (!form.pointOk || !form.point) { census.msg = form.pointMsg; return; }
  const p = [...form.point] as [number, number, number];
  if (census.trunks.some(t => t.every((n, i) => n === p[i]))) { census.msg = 'That point is on the list already. Move to the next trunk.'; return; }
  census.trunks.push(p);
  form.pointMsg = '';
}
function dropTrunk(i: number) { census.trunks.splice(i, 1); census.msg = ''; }
function goToTrunk(p: [number, number, number]) {
  try { (window as any).viewer.navigationState.position.value = Float32Array.from(p); } catch { /* the viewer is not ready */ }
}
const censusMissing = computed(() => census.sort ? [] : ['say whether it is a glia']);
async function submitCensus() {
  const row = active.value;
  if (!row || censusMissing.value.length || sending.value) return;
  if (!gliaCensusServerOn()) { sendError.value = GLIA_CENSUS_PREVIEW_NOTE; return; }
  if (census.sort === 'several' && !gliaStage2ServerOn()) { sendError.value = GLIA_STAGE2_PREVIEW_NOTE; return; }
  sending.value = true; sendError.value = ''; lastSent.value = '';
  const glia = census.sort !== 'no';
  try {
    const res = await secureWrite<{ saved: boolean; first: boolean; quest: boolean }>('fragments.sortGlia', {
      fragmentId: row.id, rootId: shownRoot.value || row.id, sort: glia ? 'yes' : 'no', fused: glia ? census.sort : undefined,
      trunks: glia ? census.trunks : [], pt: row.pt, labUm3: row.um3, note: form.note.trim(),
      type: glia ? undefined : census.type || undefined, typeOther: !glia && census.type === 'Unknown' ? census.typeOther.trim() || undefined : undefined,
    });
    serverOn.value = true;
    saves[row.id] = {
      id: row.id, group: group.value, root: shownRoot.value || row.id, fixed: false, ends: false, where: 'soma',
      point: ((glia && census.trunks[0]) || row.pt) as [number, number, number], nucId: '', noNucleus: false, note: form.note.trim(), at: Date.now(),
    };
    persist();
    if (res && res.first) { countPoolDone(group.value, row); addFragmentDone(); }
    if (myClaim.value === row.id) myClaim.value = null;
    if (pending?.id === row.id) { pending = null; clearTimeout(saveTimer); }
    dropHeld(row.id);
    freshNext = true;
    if (res && res.quest && res.first) document.dispatchEvent(new CustomEvent('nge:quest-confetti', { detail: {} }));
    const fusedNow = census.sort === 'several' || (glia && census.trunks.length > 1);
    lastSent.value = !(res && res.quest) ? 'Sent to the lab. Thank you!' : fusedNow ? 'Tagged as fused glia. It counts as a Quest, and goes on to Stage 2.' : glia ? 'Tagged as glia. It counts as a Quest.' : 'Not a glia. It counts as a Quest.';
  } catch (e: any) {
    sendError.value = String((e && e.message) || 'Could not send it. Try again in a moment.');
    return;
  } finally { sending.value = false; }
  if (active.value?.id !== row.id) return;
  form.saved = true;
  finishing.value = false;
  if (playing.value) playNext();
}

const nucChecking = ref(false);
const nucMsg = ref('');
/** The nucleus under the crosshairs: its own segment, not the fragment. */
async function useNucleus() {
  nucChecking.value = true; nucMsg.value = '';
  try {
    const at = await cellAtCrosshair();
    if (!at.root) { nucMsg.value = at.problem || 'Could not read the crosshairs.'; return; }
    const mine = new Set([shownRoot.value, active.value?.id].filter(Boolean) as string[]);
    if (mine.has(at.root)) { form.nucId = ''; nucMsg.value = 'The crosshairs are in the fragment itself. Move them onto the nucleus inside the soma.'; return; }
    form.nucId = at.root;
    nucMsg.value = `Nucleus ${short(at.root)} saved. Check it sits inside this soma.`;
  } finally { nucChecking.value = false; }
}
const veteran = computed(() => Object.keys(saves).length >= VETERAN_AT);
const fixedOk = computed(() => form.fixed || veteran.value);
const endsOk = computed(() => form.ends || veteran.value);
/** A glia is labelled, not proofread (Ames 2026-11-21: "If your cell is a
 *  glia, mark it glia and do not proofread"; "if they mark it as glia instead
 *  of complete, it should be submit"; "a drop down for multiple cells fused
 *  together versus one"). It counts as a Quest and goes to the Glia Quest
 *  (functions/lost-fragments.js fragments.glia). */
const glia = reactive({ on: false, fused: '' as '' | 'one' | 'several', count: '', open: false, info: false });
const GLIA_FUSED: { key: 'one' | 'several'; label: string }[] = [
  { key: 'one', label: 'One glia' },
  { key: 'several', label: 'Several cells fused together' },
];
const gliaLabel = computed(() => GLIA_FUSED.find(g => g.key === glia.fused)?.label || 'One glia, or several fused?');
watch(() => glia.fused, f => { if (f && glia.on && !form.pointOk && !form.checking) void usePoint(); });
function resetGlia() { Object.assign(glia, { on: false, fused: '', count: '', open: false, info: false }); }
const gliaBox = ref<HTMLElement | null>(null);
const gliaListPos = ref<Record<string, string>>({});
watch(() => glia.open, open => {
  if (!open || !gliaBox.value) return;
  const b = gliaBox.value.getBoundingClientRect();
  gliaListPos.value = { top: `${Math.round(b.bottom + 4)}px`, left: `${Math.round(b.left)}px`, width: `${Math.round(Math.max(b.width, 240))}px` };
});
function onGliaOutside(e: PointerEvent) {
  if (glia.open && gliaBox.value && !gliaBox.value.contains(e.target as Node) && !(e.target as HTMLElement)?.closest?.('.nge-orph-glialist')) glia.open = false;
}
onMounted(() => document.addEventListener('pointerdown', onGliaOutside, true));
onUnmounted(() => document.removeEventListener('pointerdown', onGliaOutside, true));
async function submitGlia() {
  const row = active.value;
  if (!row || !glia.fused || sending.value) return;
  if (!form.pointOk) {
    await usePoint();
    if (!form.pointOk || active.value?.id !== row.id) return;   // the note under the point says why
  }
  sending.value = true; sendError.value = ''; lastSent.value = '';
  const count = glia.fused === 'several' ? parseInt(glia.count, 10) : NaN;
  try {
    const res = await secureWrite<{ saved: boolean; first: boolean; quest: boolean }>('fragments.glia', {
      fragmentId: row.id, group: group.value, rootId: shownRoot.value || row.id, fused: glia.fused,
      count: Number.isInteger(count) ? count : undefined,
      // One glia: the player's point in its main trunk when they placed one (Ames 2026-11-21).
      pt: form.pointOk && form.point ? form.point : row.pt, trunk: form.pointOk && !!form.point,
      labFlag: labFlagOf(row), labUm3: row.um3, note: form.note.trim(),
    });
    serverOn.value = true;
    saves[row.id] = {
      id: row.id, group: group.value, root: shownRoot.value || row.id, fixed: false, ends: false, where: 'dendrite',
      point: (form.point || row.pt) as [number, number, number], nucId: '', noNucleus: false, note: form.note.trim(), at: Date.now(),
    };
    persist();
    if (res && res.first) { countPoolDone(group.value, row); addFragmentDone(); }
    if (myClaim.value === row.id) myClaim.value = null;
    if (pending?.id === row.id) { pending = null; clearTimeout(saveTimer); }
    dropHeld(row.id);
    freshNext = true;
    // A Quest, so it gets the Quest confetti (Ames 2026-12-01).
    if (res && res.quest && res.first) document.dispatchEvent(new CustomEvent('nge:quest-confetti', { detail: {} }));
    lastSent.value = res && res.quest ? 'Labeled glia. It counts as a Quest, and it goes to the Glia Quest.' : 'Labeled glia. Sent to the lab.';
  } catch (e: any) {
    sendError.value = String((e && e.message) || 'Could not send it. Try again in a moment.');
    return;
  } finally { sending.value = false; }
  if (active.value?.id !== row.id) return;
  form.saved = true;
  finishing.value = false;
  if (playing.value) playNext();
}
const completeLabel = computed(() => isCensus.value && !form.saved ? (playing.value ? 'Submit and next' : 'Submit')
  : glia.on && !form.saved ? (playing.value ? 'Submit glia and next' : 'Submit glia')
  : form.saved ? 'Send again' : playing.value ? 'Complete and next' : 'Complete');
const canSubmit = computed(() => isCensus.value ? !censusMissing.value.length && !form.checking : glia.on ? !!glia.fused && !form.checking : fixedOk.value && endsOk.value && form.pointOk && !!form.point);
const missing = computed(() => {
  if (isCensus.value) return censusMissing.value;
  const m: string[] = [];
  if (glia.on) {
    if (!glia.fused) m.push('say whether it is one glia or several cells fused together');
    else if (!form.pointOk) m.push('put the crosshairs in a trunk (Submit glia reads them)');
    return m;
  }
  if (!fixedOk.value) m.push('fix the splits and merges');
  if (!endsOk.value) m.push('check the ends');
  if (!form.pointOk) m.push(active.value?.rogue ? 'put the crosshairs in the nucleus' : `put a point in the ${form.where === 'soma' ? 'soma' : 'major dendrite'}`);
  return m;
});
/** Counts the fragment as a completed cell: the same row a Complete logs. */
function countCompleted(root: string, pt: [number, number, number], fragmentId: string) {
  try {
    const backend = useProofreadingBackendStore();
    if (!backend.userId) return;
    backend.logEdit({ operation: 'mark_complete', segment_after: root, coordinates: `${pt[0]}, ${pt[1]}, ${pt[2]}`,
      metadata: { root_id: root, lost_fragment: fragmentId } });
    const stats = useUserStatsStore();
    stats.setStats({ cellsSubmitted: stats.stats.cellsSubmitted + 1 });
    stats.logDailyCellComplete();
    backend.pendingCellCelebration = {
      totalCells: stats.stats.cellsSubmitted,
      imageUrl: NURRO_IMAGES[Math.floor(Math.random() * NURRO_IMAGES.length)],
      segId: root,
    };
  } catch { /* the answer is saved either way */ }
}
async function submit() {
  if (isCensus.value) { await submitCensus(); return; }
  if (glia.on) { await submitGlia(); return; }
  const row = active.value;
  if (!row || !canSubmit.value || !form.point || sending.value) return;
  // The preview sends nothing: not the CAVE point, not a cell type (util/rogue_nuclei.ts).
  if (row.rogue && !rogueServerOn()) { sendError.value = ROGUE_PREVIEW_NOTE; return; }
  sending.value = true; sendError.value = ''; lastSent.value = '';
  const pt = [...form.point] as [number, number, number];
  const root = shownRoot.value || row.id;
  // A Rogue Nucleus's type is the lab's INL word, for the sheet only: CAVE's type table is not touched.
  const type = row.rogue ? '' : (form.cellTypeCustom.trim() || form.cellType).trim().slice(0, 120);
  typeNote.value = '';
  if (type && type !== typeKnown.value) {
    const server = activeCaveServer();
    const ok = server ? await saveCellType(server, root, type, typeAnnId.value, true, pt).catch(() => false) : false;
    if (!ok) {
      typeNote.value = getLastCellTypeProblem() || 'The cell type could not be saved. Try again, or leave it empty.';
      sending.value = false;
      return;
    }
    typeKnown.value = type;
  }
  if (other.root && !other.done && !other.choice) {
    sendError.value = 'Choose what to do with the other cell: proofread it too, or stash it.';
    sending.value = false;
    return;
  }
  let proofreadNext = '';
  if (other.root && other.choice) {
    try {
      const st = await secureWrite<{ stashed: boolean; claimed?: boolean }>('fragments.stash',
        { rootId: other.root, fromFragmentId: row.id, pt: other.pt, choice: other.choice === 'proofread' ? 'proofread' : 'stash' });
      if (other.choice === 'proofread' && st && st.claimed) proofreadNext = other.root;
    } catch (e: any) {
      sendError.value = String((e && e.message) || 'The other cell could not be stashed. Try again in a moment.');
      sending.value = false;
      return;
    }
  }
  const otherRoot = other.root && (other.done || other.choice) ? other.root : '';
  const otherStatus = other.done ? 'done' : other.choice;
  // The other finished cells: a type in CAVE when one is given, and a point each.
  const sentPieces: { root: string; pt: [number, number, number]; type: string; cave: number | null }[] = [];
  const before = saves[row.id]?.pieces || [];
  for (const p of pieces.list) {
    const t = pieceType(p);
    const old = before.find(b => b.root === p.root);
    if (t && t !== (old ? pieceType(old) : '')) {
      const server = activeCaveServer();
      const ok = server ? await saveCellType(server, p.root, t, undefined, true, p.pt).catch(() => false) : false;
      if (!ok) {
        typeNote.value = `The cell type for ${short(p.root)} could not be saved. ${getLastCellTypeProblem() || 'Try again, or leave it empty.'}`;
        sending.value = false;
        return;
      }
    }
    const cave = old?.caveId ?? await postLostFragmentPoint(p.pt);
    sentPieces.push({ root: p.root, pt: [...p.pt] as [number, number, number], type: t, cave });
  }
  try {
    // CAVE first, once per fragment; a resubmit keeps the row it has.
    let caveId = saves[row.id]?.caveId ?? null;
    if (caveId == null) caveId = await postLostFragmentPoint(pt);
    const res = await secureWrite<{ first: boolean; sheet: string }>('fragments.submit', {
      fragmentId: row.id, group: group.value, rootId: root, labFlag: labFlagOf(row), labUm3: row.um3,
      fixed: fixedOk.value, ends: endsOk.value, pointIn: form.where, pt,
      nucleusId: form.where === 'soma' && !form.noNucleus ? form.nucId.trim() : '', noNucleus: form.noNucleus,
      note: form.note.trim(), caveAnnotationId: caveId,
      otherRoot, otherStatus,
      pieces: sentPieces,
      bkStraight: row.bk && form.bkStraight ? form.bkStraight : undefined,
      ...(row.rogue ? { rogueNucleus: form.rogueNucleus, rogueType: form.rogueType || undefined, rogueLook: form.rogueLook,
        rogueTypeOther: form.rogueType === 'Unknown' ? form.rogueTypeOther.trim() || undefined : undefined } : {}),
    });
    serverOn.value = true;
    saves[row.id] = {
      id: row.id, group: group.value, root, fixed: fixedOk.value, ends: endsOk.value, where: form.where, point: pt,
      nucId: form.nucId.trim(), noNucleus: form.noNucleus, note: form.note.trim(), at: Date.now(), caveId,
      cellType: type || saves[row.id]?.cellType || '',
      bkStraight: row.bk ? form.bkStraight : undefined,
      ...(row.rogue ? { rogueNucleus: form.rogueNucleus, rogueType: form.rogueType, rogueTypeOther: form.rogueTypeOther, rogueLook: form.rogueLook } : {}),
      pieces: sentPieces.map(p => ({ root: p.root, pt: p.pt, cellType: pieces.list.find(x => x.root === p.root)?.cellType || '',
        cellTypeCustom: pieces.list.find(x => x.root === p.root)?.cellTypeCustom || '', caveId: p.cave })),
    };
    persist();
    if (res && res.first) { countCompleted(root, pt, row.id); countPoolDone(group.value, row); addFragmentDone(); }
    if (myClaim.value === row.id) myClaim.value = null;
    if (pending?.id === row.id) { pending = null; clearTimeout(saveTimer); }
    dropHeld(row.id);
    freshNext = true;
    lastSent.value = res && res.sheet === 'failed' ? 'Sent to the lab. The sheet will catch up.' : 'Sent to the lab.';
    if (sentPieces.length) lastSent.value += ` With ${sentPieces.length} other finished ${sentPieces.length === 1 ? 'cell' : 'cells'}.`;
    if (caveId == null || sentPieces.some(p => p.cave == null)) lastSent.value += ' CAVE was busy, so Pyr sends the point again later.';
  } catch (e: any) {
    sendError.value = String((e && e.message) || 'Could not send it. Try again in a moment.');
    return;
  } finally { sending.value = false; }
  if (active.value?.id !== row.id) return;
  form.saved = true;
  finishing.value = false;
  // Proofread it too: the stashed cell is theirs, and opens next.
  if (proofreadNext) {
    await loadAnswers();
    const next = STASHED.find(x => x.id === proofreadNext);
    if (next) { group.value = 'stashed'; myClaim.value = next.id; void open(next); return; }
  }
  if (playing.value) playNext();
}

/** Who stashed each stashed cell, for its row. */
const stashBy = reactive<Record<string, string>>({});
function loadStash(list: any[]) {
  const rows: OrphanSeg[] = [];
  for (const x of list) {
    if (!x || !/^\d{15,20}$/.test(String(x.root_id)) || !Array.isArray(x.pt) || x.pt.length !== 3) continue;
    rows.push({ id: String(x.root_id), pt: x.pt.map(Number) as [number, number, number], um3: 0, flag: 'n' });
    stashBy[String(x.root_id)] = String(x.player_name || '');
  }
  STASHED.splice(0, STASHED.length, ...rows);
}
/** The server's answers for this player, and fragments others have done.
 *  Answers whose CAVE point did not go in are sent again here. */
/** The list has come back at least once: a later failed read keeps it and Complete stays on. */
let listOk = false;
async function loadAnswers() {
  let got = false;
  try {
    const res = await secureWrite<{ mine: any[]; others: string[]; held?: string[]; myClaim?: string | null; stash?: any[] }>('fragments.list');
    got = true; listOk = true; retryDone('list');
    loadStash(res.stash || []);
    setHeldFragments((res as any).myClaims || []);
    serverOn.value = true;
    {
      const want = heldFragments.list.map(f => f.id).filter(id => !findRow(id));
      if (want.length) {
        const got = await secureWrite<{ rows: any[] }>('fragments.get', { ids: want }).catch(() => null);
        for (const p of got?.rows || []) remember(poolGroupOf(p), fromPool(p));
      }
    }
    {
      const a = active.value;
      if (a && !saves[a.id] && !draftWork(currentDraft())) applyDraft(a.id);
      if (a && heldOf(a.id)?.anchor && !anchors[a.id]) void followRoot(a);
    }
    for (const k of Object.keys(saves)) delete saves[k];
    for (const m of res.mine || []) {
      const g = findRow(m.fragment_id);
      saves[m.fragment_id] = {
        id: m.fragment_id, group: (g ? g.g : (m.group_key || 'easy')) as GroupKey, root: m.root_id, fixed: true, ends: true,
        where: m.point_in, point: m.pt, nucId: m.nucleus_id || '', noNucleus: !!m.no_nucleus, note: m.note || '',
        at: Date.parse(m.updated_at) || Date.now(), caveId: m.cave_annotation_id ?? null,
        cellType: saves[m.fragment_id]?.cellType || '',
        bkStraight: (['yes', 'no', 'unsure'].includes(m.bk_straight) ? m.bk_straight : '') as BkStraight,
        ...(m.rogue_nucleus ? { rogueNucleus: m.rogue_nucleus, rogueType: m.rogue_type || '', rogueTypeOther: m.rogue_type_other || '', rogueLook: m.rogue_look || 'normal' } : {}),
        pieces: Array.isArray(m.pieces) ? m.pieces.map((p: any) => {
          const t = String(p.type || '');
          return { root: String(p.root), pt: p.pt, cellType: cellTypes.value.includes(t) ? t : '', cellTypeCustom: cellTypes.value.includes(t) ? '' : t, caveId: p.cave ?? null };
        }) : undefined,
      };
    }
    persist();
    taken.clear();
    for (const id of res.others || []) taken.add(id);
    setFragmentsDone((res.mine || []).length + (res.others || []).length);
    held.clear();
    for (const id of res.held || []) held.add(id);
    myClaim.value = res.myClaim ?? null;
    if (active.value && saves[active.value.id] && !finishing.value) resetForm(saves[active.value.id]);
    for (const m of res.mine || []) {
      if (m.cave_annotation_id != null || !Array.isArray(m.pt)) continue;
      const id = await postLostFragmentPoint(m.pt as [number, number, number]);
      if (id == null) break;  // CAVE still busy: the next load tries again
      await secureWrite('fragments.caveId', { fragmentId: m.fragment_id, caveAnnotationId: id }).catch(() => undefined);
      if (saves[m.fragment_id]) { saves[m.fragment_id].caveId = id; persist(); }
    }
    // The split pieces' points, the same way (report 614).
    outer: for (const m of res.mine || []) {
      for (const p of Array.isArray(m.pieces) ? m.pieces : []) {
        if (p.cave != null || !Array.isArray(p.pt)) continue;
        const id = await postLostFragmentPoint(p.pt as [number, number, number]);
        if (id == null) break outer;
        await secureWrite('fragments.pieceCave', { fragmentId: m.fragment_id, root: p.root, caveAnnotationId: id }).catch(() => undefined);
        const s = saves[m.fragment_id]?.pieces?.find(x => x.root === p.root);
        if (s) { s.caveId = id; persist(); }
      }
    }
  } catch (e: any) {
    // A refused read (the server's "Please wait", Nseraf, report 764) is not
    // an unreachable server: the last good list stays, and it is read again.
    if (!listOk) serverOn.value = false;
    if (!got && e?.status !== 401 && e?.status !== 403) retryLater('list', () => void loadAnswers());
  }
}
onMounted(() => { listLoad = listLoad || loadAnswers(); });

/** A Rogue Nucleus is its own segment, so a merge or cut in the cell around it
 *  never changes its ID, and the server took it for one only looked at: the
 *  player's hold went with the next claim (found 2026-12-18). Kept by name
 *  instead, at once, so moving on quickly does not lose it either. */
const keepingNuclei = new Set<string>();
async function keepNucleus(id: string) {
  if (keptFragmentIds.value.includes(id) || keepingNuclei.has(id)) return;
  keepingNuclei.add(id);
  const res = await secureWrite<{ kept: boolean; reason?: string }>('fragments.keep', { fragmentId: id }).catch(() => null);
  // Skipped, released or sent while that was on its way: it stays let go.
  if (!keepingNuclei.delete(id) || saves[id]) {
    if (res?.kept) void secureWrite('fragments.release', { fragmentId: id }).catch(() => undefined);
    return;
  }
  if (res?.kept) { markKept(id); if (active.value?.id === id && !myClaim.value) myClaim.value = id; return; }
  if (active.value?.id !== id) return;
  if (res?.reason === 'full') claimMsg.value = `You have ${FRAGMENT_LIMIT} Lost Fragments started. Complete or skip one first: they are in My Cells.`;
  else if (res?.reason === 'held') claimMsg.value = 'Another player is working on this one.';
}
/** A merge or cut while a fragment is open and not yet sent: it stays yours
 *  when Play hands you the next one (Ames 2026-11-21). */
function onEditLogged(e: Event) {
  const op = (e as CustomEvent).detail?.operation;
  const a = active.value;
  if (!a || saves[a.id] || (op !== 'merge' && op !== 'split')) return;
  if (a.rogue) void keepNucleus(a.id);
  const mine = isMine(a.id);
  // Its new ID, from the anchor, once the graph has the edit.
  setTimeout(async () => {
    // Moved on, or released since the edit: it is not taken back.
    if (active.value?.id !== a.id || (mine && !isMine(a.id))) return;
    const before = shownRoot.value;
    const root = await followRoot(a);
    // followRoot saved a changed ID; an edit that left the ID as it was still makes it started.
    if (!root || root === before) void sendProgress(a.id, { anchorSv: anchors[a.id], rootId: root || before || undefined });
    setTimeout(() => { if (activeFragment.id === a.id) void autosaveFragmentView(a.id, true); }, 6000);
  }, 1500);
}
onMounted(() => document.addEventListener('nge:edit-logged', onEditLogged));
onUnmounted(() => document.removeEventListener('nge:edit-logged', onEditLogged));
/** "Open" on a fragment in My Cells (util/my_fragments.ts). */
async function openPending() {
  const id = pendingFragment.id;
  if (!id) return;
  const f = await ensureRow(id);
  if (!f || pendingFragment.id !== id) return;   // the Stashed list may not be loaded yet; tried again after it is
  pendingFragment.id = null;
  const finish = !!pendingFragment.finish;
  pendingFragment.finish = false;
  group.value = f.g;
  void open(f.row).then(() => { if (finish && active.value?.id === f.row.id) openFinish(); });
  void claimHere(f.row);
}
watch(() => [pendingFragment.id, STASHED.length], () => void openPending(), { immediate: true });
// The cell type CAVE already has, when the checklist is on screen for a fragment.
// Opening the full view from the slim box goes to your fragment, not the top
// of the tab (Ames 2026-12-06: "scroll to my view vs the whole lost fragments thing").
const rootEl = ref<HTMLElement | null>(null);
watch(() => props.slim, (now, was) => {
  if (!was || now || !active.value) return;
  void nextTick(() => requestAnimationFrame(() => {
    rootEl.value?.querySelector('.nge-orph-task')?.scrollIntoView({ block: 'start' });
  }));
});
watch(() => [active.value?.id, shownRoot.value, finishing.value || !props.slim] as const, ([id, , shown]) => {
  const r = active.value;
  if (id && shown && r?.rogue && !form.point && !form.saved) { form.point = [...r.pt] as [number, number, number]; form.pointOk = true; form.pointMsg = ''; }
  if (id && shown) void prefillType();
}, { immediate: true });

const short = (id: string) => id.length > 8 ? '…' + id.slice(-6) : id;
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
</script>

<template>
  <div ref="rootEl" class="nge-orph" :class="{ 'nge-orph--slim': slim }">
    <QuestInstructions v-if="helpOpen && rogueOnly" :kicker="ROGUE_TITLE" title="How to do a Rogue Nucleus"
      :steps="ROGUE_HOWTO_LINES" steps-key="howto.rogue_nuclei"
      image-key="howto.rogue_nuclei.image" :image="bannerImg" image-alt="Blue cubes tumbling apart with gold neuron branches running through them"
      :legend="[]" banner circuit @close="closeHelp" @action="onHowtoAction" />
    <QuestInstructions v-else-if="helpOpen && gliaOnly" v-bind="GLIA_HOWTO" @close="closeHelp" @action="onHowtoAction" />
    <QuestInstructions v-else-if="helpOpen" kicker="Lost Fragments" title="How to rescue a Lost Fragment"
      :steps="HOWTO_LINES" steps-key="howto.lost_fragments"
      image-key="howto.lost_fragments.image" :image="bannerImg" image-alt="Blue cubes tumbling apart with gold neuron branches running through them"
      :legend="[]" banner circuit @close="closeHelp" @action="onHowtoAction" />
    <div v-if="!slim" class="nge-orph-head">
      <!-- The banner (Ames 2026-11-19): her render of EyeWire cubes with
           gold branches running through them, the title over it. -->
      <div class="nge-orph-banner" :style="{ backgroundImage: `url(${bannerImg})` }" role="img" aria-label="Blue cubes tumbling apart with gold neuron branches running through them">
        <div class="nge-orph-title">{{ bkOnly ? BK_TITLE : rogueOnly ? ROGUE_TITLE : gliaOnly ? GLIA_CENSUS_TAB_TITLE : name.title }}</div>
      </div>
      <!-- How many are open, in the lead for everyone (Ames 2026-11-20: keep
           saying about 150 of 13,000, "add that to the text up at the top"). -->
      <div v-if="!active && !bkOnly && !listOnly" class="nge-orph-lead">{{ name.lead }} <template v-if="poolTotal">{{ fmt(poolOpen) }} of the {{ fmt(poolTotal) }} the lab found are still to do, from the center of the retina outward, and each one counts as a completed cell.</template></div>
      <!-- B/K Dendrites counts its own group only (Ames 2026-12-10, "These numbers
           don't make sense": the game wide Lost Fragments countdown sat over the
           B/K "of 152"). -->
      <!-- Each B/K set counts itself, and names its Achievement (Ames 2026-12-10). -->
      <div v-if="bkOnly && pool.counts[bkKey]" class="nge-orph-countdown">Together we have finished <b>{{ fmt(Math.min(pool.counts[bkKey].done, pool.counts[bkKey].total)) }}</b> of {{ fmt(pool.counts[bkKey].total) }}. <b class="nge-orph-countdown-num">{{ fmt(Math.max(0, pool.counts[bkKey].total - pool.counts[bkKey].done)) }}</b> to go!
        <span v-if="BK_AWARD[bkKey]" class="nge-orph-award" :title="`When the set is finished, everyone who completed a fragment in it gets the ${BK_AWARD[bkKey]} Achievement.`">Finish the set: {{ BK_AWARD[bkKey] }} Achievement for all who helped.</span></div>
      <!-- Rogue Nuclei counts its own list (Ames 2026-12-18). -->
      <div v-else-if="rogueOnly" class="nge-orph-countdown">Together we have finished <b>{{ fmt(rogueDone) }}</b> of {{ fmt(ROGUE_ROWS.length) }}. <b class="nge-orph-countdown-num">{{ fmt(rogueLeft) }}</b> to go!</div>
      <!-- Glia Quest counts its own list (Ames 2026-12-18). -->
      <div v-else-if="gliaOnly" class="nge-orph-countdown">Together we have sorted <b>{{ fmt(gliaDone) }}</b> of {{ fmt(GLIA_CENSUS_ROWS.length) }}. <b class="nge-orph-countdown-num">{{ fmt(gliaLeft) }}</b> to go!</div>
      <div v-else-if="!bkOnly && fragmentsDone != null" class="nge-orph-countdown">Together we have completed <b>{{ fmt(fragmentsDone) }}</b><template v-if="poolTotal && fragmentsDone > poolDone">, counting {{ fmt(fragmentsDone - poolDone) }} from the first sample list</template>. <b class="nge-orph-countdown-num">{{ fmt(nextMilestone(fragmentsDone) - fragmentsDone) }}</b> to go until we celebrate {{ fmt(nextMilestone(fragmentsDone)) }}!</div>
      <GliaStages v-if="gliaOnly" />
      <div v-if="rogueOnly && !rogueServerOn()" class="nge-orph-mock">{{ ROGUE_PREVIEW_NOTE }}</div>
      <div v-else-if="gliaOnly && !gliaCensusServerOn()" class="nge-orph-mock">{{ GLIA_CENSUS_PREVIEW_NOTE }}</div>
      <div v-else-if="ON_TEST_SITE || !serverOn" class="nge-orph-mock">{{ !serverOn ? 'Pyr could not reach the server, so Complete will not save yet.' : 'Test site: Complete here is real. It goes to the lab and counts as a completed cell.' }}</div>
    </div>

    <div v-if="!slim && !listOnly && (!bkOnly || pool.counts.bk2)" class="nge-orph-groups">
      <button v-for="g in shownGroups" :key="g.key" class="nge-orph-group" :class="{ 'nge-orph-group--on': group === g.key }"
              :style="{ '--g': g.color }" @click="pickGroup(g.key)" :title="g.about">
        <span class="nge-orph-group-name">{{ bkOnly ? BK_SET_NAME[g.key] : g.label }}</span>
        <span class="nge-orph-group-n">{{ isPool(g.key) && !pool.counts[g.key] ? '…' : `${fmt(doneIn(g.key))} / ${fmt(totalIn(g.key))}` }}</span>
      </button>
    </div>
    <div v-if="!slim" class="nge-orph-about">{{ cur.about }}
      <a v-if="cur.blog" class="nge-orph-blog" :href="cur.blog" target="_blank" rel="noopener">Read more</a>
      <button v-if="cur.more" type="button" class="nge-orph-info" :class="{ on: aboutMore }" :aria-expanded="aboutMore ? 'true' : 'false'"
              :title="aboutMore ? 'Less' : 'More about this group'" @click="aboutMore = !aboutMore">i</button>
      <div v-if="cur.more && aboutMore" class="nge-orph-aboutmore">{{ cur.more }}</div>
    </div>
    <!-- Start playing is the Cell Library's one Play bar now, in the same place on every tab (Ames 2026-12-14). -->
    <div v-if="slim && !active && !(playing && allDone)" class="nge-orph-note nge-orph-slim-empty">No fragment open. Open the full view to pick one.</div>

    <!-- Nothing left to hand out is not the same as nothing left (Nseraf 2026-12-11:
         B/K said "answered every fragment" with some still to go, held by other players). -->
    <!-- Only once the server has answered: a refused read is not "all done" (Nseraf, report 764). -->
    <div v-if="playing && waitNote && !allDone" class="nge-orph-note">{{ waitNote }}</div>
    <div v-if="playing && allDone && countsKnown" class="nge-orph-note nge-orph-note--ok" :class="{ 'nge-orph-noneleft': slim && !active }">{{ noneLeft }}</div>
    <!-- The slim bar's header (Ames 2026-11-19: "needs a header"). -->
    <!-- Slim: one row, like the BC Challenge slim row (Ames 2026-11-19: "make
         it styled ACTUALLY slim"); Complete opens the checklist under it. -->
    <!-- Ames 2026-11-20: no group menu, ID, Playing chip or previous and next
         here; Skip moves on, and the full view has the rest. -->
    <div v-if="slim && active" class="nge-orph-slimrow" :class="{ 'nge-orph-slimrow--census': active.gliaCensus }" :data-id="shownRoot || active.id">
      <img :src="neuronIcon" class="nge-orph-slimicon" alt="" aria-hidden="true" />
      <div class="nge-orph-slimid">
        <div class="nge-orph-slimtop"><span class="nge-orph-slimlabel">{{ focusTitle }}</span></div>
        <!-- No Easy, Medium or Hard on the bar (Ames 2026-12-01): they are for picking a group. -->
        <div v-if="group === 'stashed'" class="nge-orph-slimmeta" :style="{ color: cur.color }">{{ cur.label }}</div>
        <div v-if="active.gliaCensus" class="nge-orph-slimmeta nge-orph-slimstage" title="Fused glia are cut apart in Stage 2">Stage 1. No cutting yet</div>
      </div>
      <!-- Glia Quest's one question is in the bar itself, nothing under it (Ames
           2026-12-18: "Slim is supposed to be like a very slim bar"). Trunks,
           cell type, note and Later are in the full view. -->
      <template v-if="active.gliaCensus">
        <b class="nge-orph-slimq">Is it a glia?</b>
        <span class="nge-orph-censusyn" role="radiogroup" aria-label="Is it a glia?">
          <button v-for="o in GLIA_SORTS" :key="o.key" type="button" role="radio" :aria-checked="census.sort === o.key ? 'true' : 'false'" :class="{ on: census.sort === o.key }" :title="o.tip" :disabled="form.saved"
                  @click="census.sort = o.key; census.msg = ''">{{ o.short }}</button>
        </span>
        <button class="nge-orph-help-btn" :class="{ on: helpOpen }" title="How to do a Glia Quest" aria-label="How to do a Glia Quest" @click="helpOpen = !helpOpen">?</button>
      </template>
      <div class="nge-orph-slimbtns">
        <button v-if="playing" class="nge-orph-btn nge-orph-skip" @click="skip" title="Give this one back and go to the next fragment"><span class="nge-orph-label">Skip</span></button>
        <!-- One button (Ames 2026-11-20: "we have one complete and next
             button"): Complete opens the checklist, then sends it. -->
        <button v-if="active.gliaCensus" class="nge-orph-btn nge-orph-complete on" :disabled="!canSubmit || sending || form.saved" :title="missing.length ? `Still to do: ${missing.join(', ')}.` : 'Send your answer'" @click="submit"><span class="nge-orph-label">{{ sending ? 'Sending…' : form.saved ? 'Submitted' : 'Submit' }}</span></button>
        <button v-else-if="!finishing" class="nge-orph-btn nge-orph-complete" @click="openFinish" title="Done with this fragment? Open the checklist."><span class="nge-orph-label">{{ form.saved ? 'Completed' : 'Complete' }}</span></button>
        <button v-else class="nge-orph-btn nge-orph-complete on" :disabled="!canSubmit || sending" :title="missing.length ? `Still to do: ${missing.join(', ')}.` : 'Send it to the lab'" @click="submit"><span class="nge-orph-label">{{ sending ? 'Sending…' : completeLabel }}</span></button>
      </div>
    </div>
    <!-- Only when something needs saying: one thin line, gone by itself with the next segment. -->
    <div v-if="slim && active?.gliaCensus && (sendError || fullNote)" class="nge-orph-note nge-orph-slimnote" :class="{ 'nge-orph-note--err': sendError }">{{ sendError || fullNote }}</div>
    <div v-if="active && (!slim || (finishing && !active.gliaCensus))" class="nge-orph-task" :class="{ 'nge-orph-task--rogue': active.rogue || active.gliaCensus }">
      <div v-if="!slim" class="nge-orph-task-top">
        <div>
          <div class="nge-orph-task-name">
            <span class="nge-orph-task-id" :title="nicknameOf(active.id) ? `Your nickname. Its ID is ${shownRoot || active.id}` : undefined">{{ nicknameOf(active.id) || shownRoot || active.id }}</span>
            <button class="nge-orph-copy" :title="copied ? 'Copied' : 'Copy the segment ID'" @click="copyId(shownRoot || active.id)">{{ copied ? 'Copied' : 'Copy' }}</button>
          </div>
          <div class="nge-orph-task-meta">
            <span v-if="!GROUPS.some(g => g.key === group)" class="nge-orph-sub">{{ oldGroupLabel }}</span>
            <select v-else class="nge-orph-groupsel" :value="group" :style="{ color: cur.color }" aria-label="Fragment group"
                    title="Switch group" @change="onGroupChange">
              <option v-for="g in shownGroups" :key="g.key" :value="g.key">{{ g.label }}</option>
            </select>,
            <template v-if="group === 'stashed'">{{ place + 1 }} of {{ cur.rows.length }}, stashed by {{ stashBy[active.id] || 'a player' }}</template>
            <template v-else-if="active.rogue">nucleus {{ fmt(active.um3) }} µm³, {{ fmt(active.distUm || 0) }} µm from the center</template>
            <template v-else-if="active.rank">{{ fmt(active.um3) }} µm³<template v-if="active.soma">, has a cell body</template>, {{ fmt(active.distUm || 0) }} µm from the center</template>
            <template v-else>{{ fmt(active.um3) }} µm³, lab flag: {{ FLAG_WORDS[active.flag] }}</template>
          </div>
          <!-- The lab's start point (report 663, Ames 2026-12-04: "the fragment you're
               proofreading is the one inside the coordinates"). -->
          <div v-if="active.pt" class="nge-orph-start">
            <span :title="active.rogue ? 'The nucleus is at this point' : 'Your fragment is the piece at this point'">Start: <b>{{ active.pt.join(', ') }}</b></span>
            <button class="nge-orph-copy" title="Fly back to the start point, with the crosshairs on your fragment" @click="goStart">Go to start</button>
            <button class="nge-orph-copy" :title="startCopied ? 'Copied' : 'Copy the coordinates'" @click="copyStart">{{ startCopied ? 'Copied' : 'Copy' }}</button>
          </div>
          <div v-if="clueOf(active)" class="nge-orph-note nge-orph-clue">{{ clueOf(active) }}</div>
          <div v-if="shownRoot && shownRoot !== active.id" class="nge-orph-note">Merges and cuts gave it this new ID. Pyr follows it for you; it started as {{ active.id }}.</div>
        </div>
      </div>
      <div v-if="!slim" class="nge-orph-controls">
        <button class="nge-orph-btn" @click="step(-1)" title="Previous fragment">&lsaquo;<template v-if="!slim"> Previous</template></button>
        <button class="nge-orph-btn" @click="step(1)" title="Next fragment"><template v-if="!slim">Next </template>&rsaquo;</button>
        <button class="nge-orph-btn" @click="open(active)" title="Fly the view back to this fragment, if you moved away">Recenter</button>
        <button v-if="!saves[active.id]" class="nge-orph-btn nge-orph-claimbtn" :class="{ 'nge-orph-claimbtn--mine': myClaim === active.id }" :disabled="claiming"
                :title="myClaim === active.id ? 'You hold this fragment. Press to let it go.' : 'Hold this fragment for you, so Play does not give it to anyone else'"
                @click="myClaim === active.id ? releaseActive() : claimActive()">{{ claiming ? 'Claiming…' : myClaim === active.id ? 'Release' : 'Claim' }}</button>
        <button v-if="!saves[active.id]" class="nge-orph-btn nge-orph-later" :disabled="laterBusy" @click="later"
                :title="`Keep this one in My Cells and play another. Up to ${FRAGMENT_LIMIT} at a time.`">{{ laterBusy ? 'Keeping…' : 'Later' }}</button>
        <button v-if="playing" class="nge-orph-btn" @click="skip" title="Give this one back and go to the next fragment">Skip</button>
        <button v-else class="nge-orph-btn nge-orph-playbtn" @click="startPlay('fragments')" title="Play: after Submit, the next fragment opens by itself">&#9654; Play</button>
        <button class="nge-orph-help-btn" :class="{ on: helpOpen }" :aria-expanded="helpOpen ? 'true' : 'false'" title="How to do a fragment" @click="helpOpen = !helpOpen">?</button>
        <button v-if="playing" class="nge-orph-link nge-orph-stop" @click="stopPlay" title="Stop playing: Submit stays on this fragment">Stop</button>
      </div>

      <div v-if="!slim && claimMsg" class="nge-orph-note">{{ claimMsg }}</div>
      <div v-if="progressNote && !form.saved && (!slim || finishing)" class="nge-orph-note nge-orph-progress">{{ progressNote }}</div>
      <div v-if="fullNote && playing" class="nge-orph-note">{{ fullNote }}</div>
      <div v-if="slim" class="nge-orph-row nge-orph-finishhead"><b>Before you complete</b><button v-if="!saves[active.id]" class="nge-orph-btn nge-orph-later nge-orph-later--slim" :disabled="laterBusy" @click="later" :title="`Not done yet? Keep this one in My Cells and play another. Up to ${FRAGMENT_LIMIT} at a time.`">{{ laterBusy ? 'Keeping…' : 'Later' }}</button><button class="nge-orph-help-btn" :class="{ on: helpOpen }" title="How to do a fragment" @click="helpOpen = !helpOpen">?</button><button class="nge-orph-help-btn nge-orph-fold" title="Fold the checklist away" aria-label="Fold the checklist away" @click="finishing = false">&times;</button></div>
      <template v-if="!slim || finishing">
      <!-- A glia is labelled, not proofread (Ames 2026-11-21). -->
      <div v-if="!form.saved && !active.rogue && !active.gliaCensus" class="nge-orph-row nge-orph-gliaswitch">
        <span class="nge-orph-seg">
          <button :class="{ on: !glia.on }" @click="glia.on = false" title="Proofread the fragment">Proofread it</button>
          <button :class="{ on: glia.on }" @click="glia.on = true" title="A glia is not proofread here: label it, and it goes to the Glia Quest">Glia</button>
        </span>
      </div>
      <div v-if="glia.on && !form.saved" class="nge-orph-glia">
        <div class="nge-orph-row nge-orph-gliahead">
          <span class="nge-orph-sub">No proofreading. Label it, then submit.</span>
          <button class="nge-orph-help-btn nge-orph-info" :class="{ on: glia.info }" :aria-expanded="glia.info ? 'true' : 'false'" title="About glia" @click="glia.info = !glia.info">i</button>
        </div>
        <div v-if="glia.info" class="nge-orph-row nge-orph-sub nge-orph-gliainfo">
          <span>Each glia is one column rising up, covered in little barb-like projections. It counts as a Quest, and it goes to the Glia Quest.
            <button class="nge-orph-link" @click="showGliaExample('one')" title="Opens a Müller glia in a new tab">See a glia</button>
            <button class="nge-orph-link" @click="showGliaExample('fused')" title="Opens Müller glia fused together, in a new tab">See glia fused together</button></span>
        </div>
        <div class="nge-orph-row nge-orph-typerow">
          <div ref="gliaBox" class="nge-orph-typepick" :class="{ open: glia.open }">
            <button type="button" class="nge-orph-input nge-orph-type nge-orph-typebtn" aria-label="One glia or several fused" aria-haspopup="listbox" :aria-expanded="glia.open ? 'true' : 'false'"
                    @click="glia.open = !glia.open" @keydown.stop @keyup.stop @keypress.stop>
              <span :class="{ 'nge-orph-typeph': !glia.fused }">{{ gliaLabel }}</span>
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <Teleport to="body">
            <div v-if="glia.open" class="nge-orph-typelist nge-orph-glialist" :style="gliaListPos" role="listbox" aria-label="One glia or several fused">
              <button v-for="g in GLIA_FUSED" :key="g.key" type="button" role="option" class="nge-orph-typeopt" :class="{ on: glia.fused === g.key }"
                      :aria-selected="glia.fused === g.key ? 'true' : 'false'" @click="glia.fused = g.key; glia.open = false">
                <span>{{ g.label }}</span>
                <svg v-if="glia.fused === g.key" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.6l4.5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
            </Teleport>
          </div>
          <input v-if="glia.fused === 'several'" v-model="glia.count" class="nge-orph-input nge-orph-type nge-orph-gliacount" inputmode="numeric" maxlength="2"
                 placeholder="How many columns? (optional)" aria-label="How many glia, one per column" @keydown.stop @keyup.stop @keypress.stop />
        </div>
        <!-- A point in the trunk, required (Ames 2026-11-21: "Crosshairs not optional"; Jan: the lab's own
             coordinate can be anywhere in the cell, even a part cut off later). -->
        <template v-if="glia.fused">
          <div class="nge-orph-row">
            <span><b>{{ glia.fused === 'one' ? 'Crosshairs in its main trunk' : 'Crosshairs in one trunk' }}</b></span>
            <button class="nge-orph-btn" :disabled="form.checking" @click="usePoint" title="Pyr reads the crosshairs by itself. To change the point, put them inside a trunk, the column a glia rises up, and press this.">{{ form.checking ? 'Checking…' : form.pointOk ? 'Read again' : 'Use crosshairs' }}</button>
          </div>
          <div v-if="form.pointMsg" class="nge-orph-row"><span class="nge-orph-note" :class="{ 'nge-orph-note--err': !form.pointOk }">{{ form.pointMsg }}</span></div>
        </template>
      </div>
      <!-- Glia Quest (Ames 2026-12-18): one glia, several, or not a glia; a point in each trunk. No proofreading. -->
      <div v-if="active.gliaCensus && !form.saved" class="nge-orph-census">
        <div class="nge-orph-censusq">
          <b>Is it a glia?</b>
          <span class="nge-orph-censusyn" role="radiogroup" aria-label="Is it a glia?">
            <button v-for="o in GLIA_SORTS" :key="o.key" type="button" role="radio" :aria-checked="census.sort === o.key ? 'true' : 'false'" :class="{ on: census.sort === o.key }" :title="o.tip"
                    @click="census.sort = o.key; census.msg = ''">{{ o.label }}</button>
          </span>
          <button class="nge-orph-help-btn nge-orph-info" :class="{ on: census.info }" :aria-expanded="census.info ? 'true' : 'false'" title="What a glia looks like" @click="census.info = !census.info">i</button>
        </div>
        <div class="nge-orph-censusno">Do not cut or proofread yet. Fused glia are cut apart in Stage 2.</div>
        <div v-if="census.info" class="nge-orph-censusinfo">
          A glia is one tall column, covered in little barb-like projections. Two or more columns stuck together are fused glia.
          <div class="nge-orph-rlinks">
            <button class="nge-orph-link" @click="showGliaExample('one')" title="Opens a Müller glia in a new tab">See a glia</button>
            <button class="nge-orph-link" @click="showGliaExample('fused')" title="Opens Müller glia fused together, in a new tab">See glia fused together</button>
          </div>
        </div>
        <!-- Optional: a point in each glia's trunk. -->
        <div v-if="census.sort === 'one' || census.sort === 'several'" class="nge-orph-censusmore">
          <div class="nge-orph-censusrow">
            <span class="nge-orph-censuslbl">Trunks <i>optional</i></span>
            <button class="nge-orph-btn nge-orph-addtrunk" :disabled="form.checking" @click="addTrunk"
                    title="Put the crosshairs in a trunk, the column a glia rises up, and press this. Fused glia: one point per trunk.">{{ form.checking ? 'Checking…' : 'Add trunk' }}</button>
            <!-- Each point beside the button (Ames 2026-12-18: "put the coordinates on the same line"). -->
            <span v-for="(t, i) in census.trunks" :key="t.join(',')" class="nge-orph-trunk">
              <button class="nge-orph-link nge-orph-trunkpt" :title="`Trunk ${i + 1}: fly to this point`" @click="goToTrunk(t)">{{ t.join(', ') }}</button>
              <button class="nge-orph-x" :aria-label="`Remove trunk ${i + 1}`" title="Remove this point" @click="dropTrunk(i)">&times;</button>
            </span>
          </div>
          <div v-if="census.msg" class="nge-orph-note">{{ census.msg }}</div>
        </div>
        <!-- Optional: what kind of cell it is. -->
        <div v-if="census.sort === 'no'" class="nge-orph-censusmore">
          <div class="nge-orph-censusrow">
            <span class="nge-orph-censuslbl">Cell type <i>optional</i></span>
            <div class="nge-orph-typepick nge-orph-rpick" :class="{ open: typeOpen && typeFor < 0 }">
              <button type="button" class="nge-orph-input nge-orph-type nge-orph-typebtn" aria-label="Cell type" aria-haspopup="listbox" :aria-expanded="typeOpen && typeFor < 0 ? 'true' : 'false'"
                      @click="toggleType(-1, $event)" @keydown.stop="onTypeKey($event)" @keyup.stop @keypress.stop>
                <span :class="{ 'nge-orph-typeph': !census.type }">{{ census.type ? rogueTypeLabel(census.type) : 'Not sure' }}</span>
                <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
          <div v-if="census.type === 'Unknown'" class="nge-orph-censusrow">
            <span class="nge-orph-censuslbl" aria-hidden="true"></span>
            <input v-model="census.typeOther" class="nge-orph-input nge-orph-type nge-orph-rpick nge-orph-rother" placeholder="What kind of cell is it?" maxlength="120"
                   aria-label="What kind of cell is it?" @keydown.stop @keyup.stop @keypress.stop />
          </div>
        </div>
      </div>
      <ol v-if="(!glia.on || form.saved) && !active.gliaCensus" class="nge-orph-check" :class="{ 'nge-orph-check--rogue': active.rogue }">
        <li v-if="!veteran" :class="{ done: form.fixed }">
          <label title="Cut off anything that belongs to another cell and merge in missing pieces."><input type="checkbox" v-model="form.fixed" /> <b>Fix splits and merges</b></label>
        </li>
        <li v-if="!veteran" :class="{ done: form.ends }">
          <label title="Follow each branch to its tip and extend it where it was cut short."><input type="checkbox" v-model="form.ends" /> <b>Check every end</b></label>
        </li>
        <!-- Rogue Nuclei: the point is the nucleus, always (Ames 2026-12-18: "crosshairs default into nuclei, period"). -->
        <li v-if="active.rogue" class="nge-orph-nonum" :class="{ done: form.pointOk }">
          <div class="nge-orph-row nge-orph-rrow">
            <b class="nge-orph-lbl">Crosshairs</b>
            <span class="nge-orph-rval">in the nucleus</span>
            <button class="nge-orph-btn" :disabled="form.checking" @click="usePoint" title="The point starts at the nucleus. To move it, put the crosshairs inside the nucleus and press this.">{{ form.checking ? 'Checking…' : 'Use crosshairs' }}</button>
          </div>
          <div v-if="form.pointMsg" class="nge-orph-row nge-orph-rsub"><span class="nge-orph-note" :class="{ 'nge-orph-note--err': !form.pointOk }">{{ form.pointMsg }}</span></div>
        </li>
        <li v-else :class="{ done: form.pointOk }">
          <div class="nge-orph-row"><span><b>Crosshairs in</b></span>
            <span class="nge-orph-seg">
              <button :class="{ on: form.where === 'dendrite' }" @click="form.where = 'dendrite'">major dendrite</button>
              <button :class="{ on: form.where === 'soma' }" @click="form.where = 'soma'">soma</button>
            </span>
            <button class="nge-orph-btn" :disabled="form.checking" @click="usePoint" :title="`Put the crosshairs inside the ${form.where === 'soma' ? 'soma' : 'thickest dendrite'}, then press this.`">{{ form.checking ? 'Checking…' : 'Use crosshairs' }}</button>
          </div>
          <div v-if="form.pointMsg" class="nge-orph-row">
            <span v-if="form.pointMsg" class="nge-orph-note" :class="{ 'nge-orph-note--err': !form.pointOk }">{{ form.pointMsg }}</span>
          </div>
        </li>
        <li v-if="active.bk" class="nge-orph-nonum nge-orph-bkli" :class="{ done: !!form.bkStraight }">
          <div class="nge-orph-row" title="B/K dendrites run long and mostly straight, with few branches. Answer once you have proofread it, and note any branch you did not expect.">
            <b>Does it look like a long, straight dendrite?</b> <span class="nge-orph-sub">optional</span>
          </div>
          <div v-if="active.tier && TIER_WORDS[active.tier]" class="nge-orph-row nge-orph-sub nge-orph-tier"
               title="From the synapses a B/K researcher found on it. Your answer helps either way.">A researcher thinks it is {{ TIER_WORDS[active.tier] }} a B/K dendrite.</div>
          <div class="nge-orph-row">
            <span class="nge-orph-seg nge-orph-bkseg" role="radiogroup" aria-label="Does it look like a long, straight dendrite?">
              <button v-for="o in BK_OPTIONS" :key="o.key" type="button" role="radio" :aria-checked="form.bkStraight === o.key ? 'true' : 'false'"
                      :class="{ on: form.bkStraight === o.key }" @click="form.bkStraight = form.bkStraight === o.key ? '' : o.key">{{ o.label }}</button>
            </span>
          </div>
        </li>
        <!-- Rogue Nuclei (Ames 2026-12-18): the sheet's questions, one short line each. -->
        <li v-if="active.rogue" class="nge-orph-nonum nge-orph-rogueli done">
          <div class="nge-orph-row nge-orph-rrow">
            <b class="nge-orph-lbl">Real nucleus?</b>
            <span class="nge-orph-seg" role="radiogroup" aria-label="Is the start point a real nucleus?">
              <button type="button" role="radio" :aria-checked="form.rogueNucleus === 'real' ? 'true' : 'false'" :class="{ on: form.rogueNucleus === 'real' }" @click="form.rogueNucleus = 'real'">Yes</button>
              <button type="button" role="radio" :aria-checked="form.rogueNucleus === 'none' ? 'true' : 'false'" :class="{ on: form.rogueNucleus === 'none' }" @click="form.rogueNucleus = 'none'">No nucleus</button>
            </span>
          </div>
          <div class="nge-orph-row nge-orph-rrow">
            <b class="nge-orph-lbl">Cell looks</b>
            <span class="nge-orph-seg" role="radiogroup" aria-label="Does the cell look normal?">
              <button type="button" role="radio" :aria-checked="form.rogueLook === 'normal' ? 'true' : 'false'" :class="{ on: form.rogueLook === 'normal' }" @click="form.rogueLook = 'normal'">Normal</button>
              <button type="button" role="radio" :aria-checked="form.rogueLook === 'abnormal' ? 'true' : 'false'" :class="{ on: form.rogueLook === 'abnormal' }" @click="form.rogueLook = 'abnormal'">Abnormal</button>
            </span>
            <button class="nge-orph-help-btn nge-orph-info" :class="{ on: form.rogueInfo }" :aria-expanded="form.rogueInfo ? 'true' : 'false'" title="What abnormal looks like" @click="form.rogueInfo = !form.rogueInfo">i</button>
          </div>
          <div v-if="form.rogueInfo" class="nge-orph-rinfo">
            <p>Some cells look wrong. The lab's first example is a blob, likely a dead cell being digested by a Müller glia.</p>
            <div class="nge-orph-rlinks">
              <button class="nge-orph-link" @click="openRogueExample(1)" title="Opens the lab's example in a new tab">See the blob</button>
              <button class="nge-orph-link" @click="openRogueExample(2)" title="Opens the lab's example in a new tab">Another odd one</button>
              <button class="nge-orph-link" @click="openRogueExample(3)" title="Opens the lab's example in a new tab">A normal amacrine</button>
            </div>
          </div>
          <!-- Cell type on the same left edge as the two questions above. -->
          <div class="nge-orph-row nge-orph-rrow" title="The lab's list of cells in the inner nuclear layer. Leave it on Not sure if you cannot tell.">
            <b class="nge-orph-lbl">Cell type</b>
            <div class="nge-orph-typepick nge-orph-rpick" :class="{ open: typeOpen && typeFor < 0 }">
              <button type="button" class="nge-orph-input nge-orph-type nge-orph-typebtn" aria-label="Cell type" aria-haspopup="listbox" :aria-expanded="typeOpen && typeFor < 0 ? 'true' : 'false'"
                      @click="toggleType(-1, $event)" @keydown.stop="onTypeKey($event)" @keyup.stop @keypress.stop>
                <span :class="{ 'nge-orph-typeph': !form.rogueType }">{{ form.rogueType ? rogueTypeLabel(form.rogueType) : 'Not sure (optional)' }}</span>
                <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
          <!-- Other: the player says what it is (Ames 2026-12-18). -->
          <div v-if="form.rogueType === 'Unknown'" class="nge-orph-row nge-orph-rrow">
            <span class="nge-orph-lbl" aria-hidden="true"></span>
            <input v-model="form.rogueTypeOther" class="nge-orph-input nge-orph-type nge-orph-rpick nge-orph-rother" placeholder="What kind of cell is it?" maxlength="120"
                   aria-label="What kind of cell is it?" @keydown.stop @keyup.stop @keypress.stop />
          </div>
          <NicknameField look="orph" :seg-key="active.id" :ids="[shownRoot]" :anchor="anchors[active.id]" dataset="stroeh_mouse_retina" />
        </li>
        <li v-if="cellTypes.length && !active.rogue" class="nge-orph-typeli nge-orph-nonum" :class="{ done: !!(form.cellType || form.cellTypeCustom.trim()) }">
          <div class="nge-orph-row" :title="active.rogue ? 'The lab\'s list of cells in the inner nuclear layer. Leave it on Not sure if you cannot tell.' : 'If you can tell what kind of cell this piece is from. Leave it empty if you are not sure.'">
            <b>Cell type</b> <span class="nge-orph-sub">optional</span>
          </div>
          <div class="nge-orph-row nge-orph-typerow">
            <!-- A Pyr list, not the browser's grey one (Ames 2026-11-20: "Stylize this dropdown"). -->
            <div class="nge-orph-typepick" :class="{ open: typeOpen && typeFor < 0 }">
              <button type="button" class="nge-orph-input nge-orph-type nge-orph-typebtn" aria-label="Cell type" aria-haspopup="listbox" :aria-expanded="typeOpen && typeFor < 0 ? 'true' : 'false'"
                      @click="toggleType(-1, $event)" @keydown.stop="onTypeKey($event)" @keyup.stop @keypress.stop>
                <span v-if="active.rogue" :class="{ 'nge-orph-typeph': !form.rogueType }">{{ form.rogueType ? rogueTypeLabel(form.rogueType) : 'Not sure' }}</span>
                <span v-else :class="{ 'nge-orph-typeph': !form.cellType }">{{ form.cellType ? cellTypeLabel(form.cellType) : 'Not sure' }}</span>
                <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
            <input v-if="!active.rogue" v-model="form.cellTypeCustom" class="nge-orph-input nge-orph-type" placeholder="Or type your own" maxlength="120"
                   aria-label="Or type your own cell type" @input="form.cellTypeCustom.trim() && (form.cellType = '')"
                   @keydown.stop @keyup.stop @keypress.stop />
          </div>
          <div v-if="typeNote" class="nge-orph-row"><span class="nge-orph-note nge-orph-note--err">{{ typeNote }}</span></div>
          <!-- Your own name for it, not a cell type (Nseraf, report 602). -->
          <NicknameField look="orph" :seg-key="active.id" :ids="[shownRoot]" :anchor="anchors[active.id]" dataset="stroeh_mouse_retina" />
        </li>
        <!-- One box for another cell on a Rogue Nucleus (Ames 2026-12-18: "Isn't one of these sufficient?"): the fused cell is added below. -->
        <li v-if="!active.rogue" class="nge-orph-nonum nge-orph-otherli">
          <button v-if="!other.open" class="nge-orph-link" @click="other.open = true">Part of it belongs to another cell?</button>
          <template v-else>
            <div class="nge-orph-row"><b>Another cell</b> <span class="nge-orph-sub">Cut that part off and merge it into its own cell. Then put the crosshairs in that cell.</span></div>
            <div class="nge-orph-row">
              <button class="nge-orph-btn" :disabled="other.checking" @click="checkOther">{{ other.checking ? 'Checking…' : 'Check that cell' }}</button>
              <span v-if="other.root" class="nge-orph-nucid" :title="other.root">{{ short(other.root) }}</span>
              <button class="nge-orph-link" @click="resetOther()">No other cell</button>
            </div>
            <div v-if="other.msg" class="nge-orph-row"><span class="nge-orph-note" :class="{ 'nge-orph-note--err': other.err, 'nge-orph-note--ok': other.done }">{{ other.msg }}</span></div>
            <div v-if="other.root && !other.done" class="nge-orph-row nge-orph-otherpick">
              <button class="nge-orph-btn" :class="{ on: other.choice === 'proofread' }" @click="other.choice = 'proofread'"
                      title="After you submit this fragment, that cell opens next. It counts as a completed cell of its own.">Proofread it too</button>
              <button class="nge-orph-btn" :class="{ on: other.choice === 'stashed' }" @click="other.choice = 'stashed'"
                      title="It goes into the Stashed group, for anyone to proofread later.">Stash it for later</button>
            </div>
          </template>
        </li>
        <li class="nge-orph-nonum nge-orph-piecesli">
          <button v-if="!pieces.open" class="nge-orph-link" @click="pieces.open = true">{{ active.rogue ? 'Another cell fused onto it?' : 'It split into several cells?' }}</button>
          <template v-else>
            <div class="nge-orph-row nge-orph-gliahead">
              <span><b>Other finished cells</b> <span class="nge-orph-sub">crosshairs in each, then Add</span></span>
              <button class="nge-orph-help-btn nge-orph-info" :class="{ on: pieces.info }" :aria-expanded="pieces.info ? 'true' : 'false'" title="About split cells" @click="pieces.info = !pieces.info">i</button>
            </div>
            <div v-if="pieces.info" class="nge-orph-row nge-orph-sub nge-orph-gliainfo">
              <span v-if="active.rogue">If a distinct cell, a bipolar for example, is fused onto this one, cut it off, proofread it, and add it here. It goes to the lab as its own completed cell.</span>
              <span v-else>When this fragment comes apart into several whole cells, add each one here. Each gets its own point for the lab and its own cell type if you know it. They all count as this one fragment.</span>
            </div>
            <div v-for="(p, i) in pieces.list" :key="p.root" class="nge-orph-row nge-orph-piece">
              <span class="nge-orph-nucid" :title="`${p.root} at ${p.pt.join(', ')}`">{{ short(p.root) }}</span>
              <div v-if="cellTypes.length" class="nge-orph-typepick" :class="{ open: typeOpen && typeFor === i }">
                <button type="button" class="nge-orph-input nge-orph-type nge-orph-typebtn" :aria-label="`Cell type of ${p.root}`" aria-haspopup="listbox" :aria-expanded="typeOpen && typeFor === i ? 'true' : 'false'"
                        @click="toggleType(i, $event)" @keydown.stop="onTypeKey($event, i)" @keyup.stop @keypress.stop>
                  <span :class="{ 'nge-orph-typeph': !p.cellType }">{{ p.cellType ? cellTypeLabel(p.cellType) : 'Not sure' }}</span>
                  <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
              </div>
              <input v-model="p.cellTypeCustom" class="nge-orph-input nge-orph-type" :placeholder="cellTypes.length ? 'Or type your own' : 'Cell type, if you know it'" maxlength="120"
                     :aria-label="`Type your own cell type for ${p.root}`" @input="p.cellTypeCustom.trim() && (p.cellType = '')"
                     @keydown.stop @keyup.stop @keypress.stop />
              <button class="nge-orph-link nge-orph-piecex" :title="`Take ${short(p.root)} off the list`" :aria-label="`Remove ${p.root}`" @click="dropPiece(i)">✕</button>
            </div>
            <div class="nge-orph-row">
              <button class="nge-orph-btn" :disabled="pieces.checking" @click="addPiece" title="Put the crosshairs inside one of the other cells, then press this.">{{ pieces.checking ? 'Checking…' : 'Add the cell at the crosshairs' }}</button>
              <button v-if="!pieces.list.length" class="nge-orph-link" @click="resetPieces()">No other cells</button>
            </div>
            <div v-if="pieces.msg" class="nge-orph-row"><span class="nge-orph-note" :class="{ 'nge-orph-note--err': pieces.err }">{{ pieces.msg }}</span></div>
          </template>
        </li>
      </ol>
      <!-- One cell type list for the fragment and every piece: it floats over the page. -->
      <Teleport to="body">
      <div v-if="typeOpen" ref="typeList" class="nge-orph-typelist" :style="typeListPos" role="listbox" aria-label="Cell type">
        <button v-for="t in ['', ...typeOptions]" :key="t || 'none'" type="button" role="option" class="nge-orph-typeopt"
                :class="{ on: typeShown === t, dim: !t }" :aria-selected="typeShown === t ? 'true' : 'false'" :title="t && !rogueTypeList ? typeTitle(t) : undefined"
                @click="pickType(t)">
          <span>{{ t ? typeOptLabel(t) : 'Not sure' }}</span>
          <svg v-if="typeShown === t" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.6l4.5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      </Teleport>
      <textarea v-if="noteOpen || form.note" v-model="form.note" class="nge-orph-input nge-orph-notes" :rows="slim ? 1 : 2" placeholder="Notes for the lab (optional): what you think it is, anything odd"></textarea>

      <div class="nge-orph-row">
        <button v-if="!slim" class="nge-orph-btn nge-orph-submit" :disabled="!canSubmit || sending" :title="missing.length ? `Still to do: ${missing.join(', ')}.` : ''" @click="submit">{{ sending ? 'Sending…' : completeLabel }}</button>
        <button v-if="form.saved" class="nge-orph-btn" @click="step(1)">Next segment &rsaquo;</button>
        <button v-if="!noteOpen && !form.note" class="nge-orph-link" @click="noteOpen = true">Add a note</button>
      </div>
      <div v-if="sendError" class="nge-orph-note nge-orph-note--err">{{ sendError }}</div>
      <div v-else-if="form.saved" class="nge-orph-note nge-orph-note--ok">{{ lastSent || 'Sent to the lab. Send again to change your answer.' }}</div>
      <div v-else-if="missing.length" class="nge-orph-note">Still to do: {{ missing.join(', ') }}.</div>
      </template>
    </div>

    <div v-if="!slim" class="nge-orph-list">
      <button v-for="(r, i) in listRows" :key="r.id" class="nge-orph-item" :class="{ 'nge-orph-item--on': active?.id === r.id, 'nge-orph-item--done': !!saves[r.id], 'nge-orph-item--held': !saves[r.id] && (held.has(r.id) || taken.has(r.id)) }"
              @click="open(r)" :title="`Jump to segment ${r.id}`">
        <span class="nge-orph-item-i">{{ i + 1 }}</span>
        <span class="nge-orph-item-id">{{ r.id }}</span>
        <span class="nge-orph-item-flag">{{ group === 'stashed' ? 'stashed' : r.rogue ? 'nucleus' : r.gliaCensus ? (r.soma ? 'glia, cell body' : 'glia') : r.soma ? 'cell body' : r.cls === 'split_off_orphan' ? 'cut off a cell' : r.cls === 'uncertain_orphan' ? 'maybe listed' : '' }}</span>
        <span class="nge-orph-item-v">{{ group === 'stashed' ? (stashBy[r.id] || '') : fmt(r.um3) + ' µm³' }}</span>
        <span class="nge-orph-item-s">{{ saves[r.id] ? '✓' : '' }}</span>
      </button>
      <button v-if="listRows.length < cur.rows.length && !isPool(group)" class="nge-orph-link nge-orph-more" @click="listMore += 100">Show 100 more</button>
      <button v-if="curPool && pool.more[curPool]" class="nge-orph-link nge-orph-more" :disabled="pool.loading[curPool]" @click="loadPage(curPool)">{{ pool.loading[curPool] ? 'Loading…' : 'Show 50 more' }}</button>
    </div>
  </div>
</template>

<style scoped>
.nge-orph--slim .nge-orph-task { margin-top: 8px; }
.nge-orph-slim-empty { padding: 10px 12px; }
/* Alone on the slim bar: as tall as the bar's round buttons need. */
.nge-orph-noneleft { display: flex; align-items: center; min-height: 58px; margin: 0; padding: 4px 12px; box-sizing: border-box; }
.nge-orph--slim .nge-orph-task { margin: 4px 6px 6px; padding: 7px 9px; gap: 5px; }
/* The checklist runs under the open caret too, no empty strip beside it (Ames 2026-12-06: "this is wasted space"). */
.nge-orph--slim .nge-orph-task { margin-left: -40px; }
.nge-orph--slim .nge-orph-task-name { font-size: 14px; }
.nge-orph--slim .nge-orph-task-id { font-size: 13px; }
.nge-orph--slim .nge-orph-task-meta { font-size: 12px; }
.nge-orph--slim .nge-orph-btn { padding: 3px 8px; font-size: 12px; }
.nge-orph--slim .nge-orph-check { gap: 4px; font-size: 12.5px; line-height: 1.35; padding-left: 18px; }
.nge-orph--slim .nge-orph-input { height: 24px; font-size: 12px; width: 120px; }
.nge-orph--slim .nge-orph-notes { width: auto; height: auto; }
.nge-orph-task-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.nge-orph-task-id { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 14.5px; user-select: all; }
.nge-orph-copy { font: 600 11.5px Inter, sans-serif; padding: 2px 8px; border-radius: 5px; cursor: pointer; color: #9fd0ff; background: rgba(74, 158, 255, 0.1); border: 1px solid rgba(126, 202, 255, 0.35); }
.nge-orph-copy:hover { background: rgba(74, 158, 255, 0.2); }
.nge-orph-slimrow { display: flex; align-items: center; gap: 10px; padding: 8px 6px 8px 2px; }
.nge-orph-slimid { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 0 1 auto; }
.nge-orph-slimtop { display: flex; align-items: center; gap: 6px; }
.nge-orph-slimicon { flex: 0 0 26px; width: 26px; height: 26px; object-fit: contain; filter: drop-shadow(0 0 3px rgba(79, 207, 255, 0.5)); }
.nge-orph-slimlabel { font: 700 13.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #9fd0ff; }
.nge-orph-slimmeta { font-size: 12px; color: #a9b8cc; white-space: nowrap; }
.nge-orph-slimrow--census { flex-wrap: wrap; row-gap: 6px; min-height: 36px; padding-top: 6px; padding-bottom: 6px; }
.nge-orph-slimstage { white-space: nowrap; color: #ffd36e; font-size: 11.5px; line-height: 1.2; }
.nge-orph-slimq { font: 700 14px/1.2 Inter, system-ui, sans-serif; color: #fff; white-space: nowrap; margin-left: 4px; }
.nge-orph-slimrow--census .nge-orph-censusyn { gap: 6px; }
.nge-orph-slimrow--census .nge-orph-censusyn button { min-width: 48px; padding: 6px 11px; font-size: 13px; white-space: nowrap; }
.nge-orph-slimrow--census .nge-orph-slimbtns { flex-wrap: nowrap; }
.nge-orph-slimnote { margin: 0 12px 6px 4px; font-size: 12px; }
.nge-orph-slimbtns { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; justify-content: flex-end; }
.nge-orph-slimrow .nge-orph-btn { padding: 6px 11px; font-size: 13px; }
.nge-orph-complete { color: #c8fbea !important; border-color: rgba(62, 236, 190, 0.6) !important; background: rgba(20, 90, 70, 0.35) !important; }
.nge-orph-complete.on { background: rgba(20, 110, 85, 0.6) !important; }
.nge-orph-finishhead { justify-content: flex-start; font-size: 13px; color: #eef; }
.nge-orph-finishhead > button:first-of-type { margin-left: auto; }
.nge-orph-complete { padding: 4px 14px; }
.nge-orph-playbtn { color: #9ff5da; border-color: rgba(62, 236, 190, 0.5); }
.nge-orph-help-btn { width: 24px; height: 24px; border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.45); background: transparent; color: #9fd0ff; font: 700 13px 'Inter', sans-serif; cursor: pointer; padding: 0; }
.nge-orph-help-btn.on, .nge-orph-help-btn:hover { background: rgba(74, 158, 255, 0.18); color: #fff; }
.nge-orph-help { font-size: 12.5px; line-height: 1.45; color: #c3d0e2; background: rgba(10, 18, 32, 0.7); border: 1px solid rgba(126, 202, 255, 0.25); border-radius: 8px; padding: 7px 10px; display: flex; flex-direction: column; gap: 5px; }
.nge-orph-help p { margin: 0; }
.nge-orph-help :deep(.nge-orph-help-list) { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; }
.nge-orph-help :deep(.nge-orph-help-list b) { color: #eef; }
.nge-orph-help b { color: #eef; }
.nge-orph-stop { margin-left: auto; align-self: center; }
.nge-orph-groupsel { font: inherit; font-weight: 600; background: rgba(10, 18, 32, 0.9); border: 1px solid rgba(126, 202, 255, 0.35); border-radius: 5px; padding: 0 2px; cursor: pointer; }
.nge-orph-groupsel option { color: #dce6f5; background: #0b1220; }
.nge-orph-gliaswitch { margin-bottom: 4px; }
.nge-orph-clue { color: #ffe19a; }
.nge-orph-more { display: block; margin: 8px auto 4px; }
.nge-orph-glia { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 8px; padding: 10px 12px; border-radius: 9px;
  border: 1px solid rgba(111, 224, 208, 0.35); background: rgba(111, 224, 208, 0.06); }
.nge-orph-glia .nge-orph-sub { line-height: 1.4; }
.nge-orph-start { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 4px; font-size: 12px; color: #b9c7e6; }
.nge-orph-start b { color: #eaf6ff; font-variant-numeric: tabular-nums; }
.nge-orph-gliacount { max-width: 210px; }
.nge-orph-gliahead { justify-content: space-between; }
.nge-orph-piece { gap: 6px; align-items: center; flex-wrap: nowrap; }
.nge-orph-piece .nge-orph-typepick { min-width: 0; flex: 1.5 1 0; }
.nge-orph-piece .nge-orph-typepick .nge-orph-type { width: 100%; }
.nge-orph-piece > .nge-orph-type { min-width: 0; flex: 1 1 0; }
.nge-orph-piecex { flex: none; padding: 0 4px; }
.nge-orph-info { font-style: normal; font-weight: 700; }
.nge-orph-gliainfo { line-height: 1.45; }
.nge-orph-gliainfo .nge-orph-link { margin-left: 8px; }
.nge-orph-later--slim { margin-left: auto; padding: 3px 12px; font-size: 12px; }
.nge-orph-finishhead .nge-orph-later--slim + .nge-orph-help-btn { margin-left: 6px; }
.nge-orph-playhere-row { display: flex; align-items: center; gap: 10px; margin: 2px 12px 8px; flex-wrap: wrap; }
.nge-orph-playhere { display: inline-flex; align-items: center; gap: 6px; padding: 5px 13px; border-radius: 999px; cursor: pointer;
  border: 1px solid rgba(62, 236, 190, 0.7); background: linear-gradient(135deg, rgba(8, 72, 64, 0.94), rgba(10, 48, 66, 0.94));
  color: #dcfff4; font: 700 12.5px/1 'Orbitron', Inter, system-ui, sans-serif; letter-spacing: 0.1em; text-transform: uppercase;
  text-shadow: 0 0 8px rgba(62, 236, 190, 0.6); box-shadow: 0 0 12px rgba(62, 236, 190, 0.3); }
.nge-orph-playhere svg { color: #3eecbe; }
.nge-orph-playhere:hover { box-shadow: 0 0 18px rgba(62, 236, 190, 0.55); }
.nge-orph-playhere-hint { font-size: 12px; color: #9fb4cc; }
/* In the Cell Library's own colors and sizes (see RetinaCastTab). */
.nge-orph { display: flex; flex-direction: column; }
.nge-orph-banner { position: relative; height: 92px; margin: -10px -12px 4px; background-size: cover; background-position: center 30%; display: flex; align-items: flex-end; padding: 0 14px 9px; }
.nge-orph-banner::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(8, 12, 24, 0) 35%, rgba(8, 12, 24, 0.85) 100%); pointer-events: none; }
.nge-orph-banner .nge-orph-title { position: relative; z-index: 1; font-size: 16px; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.8); }
.nge-orph-head { padding: 10px 12px 8px; display: flex; flex-direction: column; gap: 5px; }
.nge-orph-title { font-family: 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; font-size: 14px; font-weight: 700; color: #eef; text-transform: uppercase; }
.nge-orph-lead { font-size: 14px; line-height: 1.5; color: #b3c0d3; }
.nge-orph-mock { font-size: 12.5px; line-height: 1.45; color: #9fd0ff; background: rgba(74, 158, 255, 0.08); border: 1px dashed rgba(126, 202, 255, 0.35); border-radius: 6px; padding: 5px 8px; }

.nge-orph-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; padding: 2px 12px 6px; }
.nge-orph-group { --g: #7ecaff; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 6px 8px; border-radius: 8px; border: 1px solid rgba(120, 140, 255, 0.2); background: transparent; color: #b3c0d3; cursor: pointer; font: inherit; text-align: left; }
.nge-orph-group:hover { border-color: var(--g); color: #eef; }
.nge-orph-group--on { border-color: var(--g); background: color-mix(in srgb, var(--g) 14%, transparent); color: #fff; }
.nge-orph-group-name { font: 700 13px 'Inter', sans-serif; color: var(--g); }
.nge-orph-group-n { font-size: 12px; font-variant-numeric: tabular-nums; }
.nge-orph-about { padding: 0 12px 8px; font-size: 13px; line-height: 1.5; color: #cfdcef; }
.nge-orph-info { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; margin-left: 4px; padding: 0; vertical-align: 1px;
  border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.5); background: transparent; color: #9fd0ff; font: italic 700 11px Georgia, serif; cursor: pointer; }
.nge-orph-info:hover, .nge-orph-info.on { background: rgba(74, 158, 255, 0.2); color: #fff; }
.nge-orph-aboutmore { margin-top: 6px; padding: 8px 10px; border-radius: 6px; background: rgba(74, 158, 255, 0.08); border: 1px solid rgba(126, 202, 255, 0.2); color: #dbe6f5; }
.nge-orph-bkseg { margin-left: 0; }
.nge-orph-blog { margin-left: 6px; color: #7ecaff; font-weight: 600; text-decoration: underline; }

.nge-orph-task { margin: 0 10px 8px; padding: 10px 12px; border-radius: 10px; background: rgba(66, 213, 236, 0.06); border: 1px solid rgba(66, 213, 236, 0.28); display: flex; flex-direction: column; gap: 8px; }
.nge-orph-task-name { font-size: 17px; font-weight: 700; color: #fff; }
.nge-orph-task-meta { font-size: 13px; color: #a9b8cc; }
.nge-orph-controls, .nge-orph-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.nge-orph-btn { padding: 5px 11px; border: 1px solid rgba(120, 140, 255, 0.25); border-radius: 5px; background: transparent; color: #8bf; font: 600 13px 'Inter', sans-serif; cursor: pointer; white-space: nowrap; }
.nge-orph-btn:hover:not(:disabled) { background: rgba(74, 158, 255, 0.1); border-color: rgba(126, 202, 255, 0.5); }
.nge-orph-btn:disabled { opacity: 0.45; cursor: default; }
.nge-orph-submit:not(:disabled) { background: rgba(74, 158, 255, 0.22); border-color: rgba(126, 202, 255, 0.7); color: #eaf6ff; }
.nge-orph-link { background: none; border: none; color: #93a0b6; font: 12.5px 'Inter', sans-serif; text-decoration: underline; cursor: pointer; }

.nge-orph-check { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 9px; font-size: 13.5px; line-height: 1.45; color: #cfdcef; }
.nge-orph-check li::marker { color: #7ecaff; font-weight: 700; }
.nge-orph-check li.done::marker { color: #6fe0d0; }
.nge-orph-check b { color: #eef; }
.nge-orph-typerow { flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.nge-orph .nge-orph-type { flex: 1 1 150px; min-width: 0; width: auto; }
.nge-orph-typepick { position: relative; flex: 1 1 170px; min-width: 0; display: flex; }
.nge-orph .nge-orph-typebtn { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left; cursor: pointer;
  color: #e6f0ff; background: rgba(10, 22, 44, 0.85); border: 1px solid rgba(127, 190, 255, 0.35); }
.nge-orph-typebtn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nge-orph-typebtn svg { flex: none; color: #8fd6ff; transition: transform 0.15s; }
.nge-orph-typepick.open .nge-orph-typebtn { border-color: rgba(143, 214, 255, 0.8); box-shadow: 0 0 0 2px rgba(74, 158, 255, 0.18); }
.nge-orph-typepick.open .nge-orph-typebtn svg { transform: rotate(180deg); }
.nge-orph-typeph { color: #8ea6c4; }
.nge-orph-typelist { position: fixed; z-index: 10050; box-sizing: border-box; overflow-y: auto; padding: 4px;
  background: linear-gradient(160deg, rgba(14, 30, 62, 0.98), rgba(7, 13, 30, 0.98)); border: 1px solid rgba(111, 196, 255, 0.5); border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55), 0 0 18px rgba(74, 158, 255, 0.18); scrollbar-width: thin; scrollbar-color: rgba(127, 190, 255, 0.4) transparent; }
.nge-orph-typeopt { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px; border: 0; border-radius: 5px;
  background: transparent; color: #d6e6fa; font: 500 13px/1.3 Inter, system-ui, sans-serif; text-align: left; cursor: pointer; }
.nge-orph-typeopt:hover { background: rgba(74, 158, 255, 0.18); color: #fff; }
.nge-orph-typeopt.on { background: rgba(74, 158, 255, 0.26); color: #fff; }
.nge-orph-typeopt.on svg { color: #8fd6ff; flex: none; }
.nge-orph-typeopt.dim { color: #8ea6c4; }
/* The nucleus (part of the soma point) and the optional type carry no
   number (Ames 2026-11-20: "we don't need (4) here"). */
.nge-orph-check li.nge-orph-nonum { list-style: none; }
/* Rogue Nuclei: one left edge for every line, labels in one column (Ames 2026-12-18: "be mindful of layout and text alignment"). */
.nge-orph-check--rogue { padding-left: 0; }
.nge-orph--slim .nge-orph-check--rogue { padding-left: 0; }
.nge-orph-check--rogue > li { list-style: none; }
.nge-orph-rrow { flex-wrap: nowrap; }
.nge-orph-lbl { flex: 0 0 104px; width: 104px; }
.nge-orph-rval { color: #cfdcef; }
.nge-orph-rrow .nge-orph-btn { margin-left: auto; }
.nge-orph-rrow .nge-orph-seg { margin-left: 0; }
.nge-orph-check--rogue input[type=checkbox] { margin-left: 0; }
.nge-orph-rsub { padding-left: 110px; }
.nge-orph-rpick { flex: 1 1 auto; min-width: 0; }
/* Glia Quest Stage 1: one big question, the extras small under it on one left edge. */
.nge-orph-censusq { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; }
.nge-orph-censusq > b { font: 700 17px/1.3 Inter, system-ui, sans-serif; color: #fff; }
.nge-orph-censusyn { display: inline-flex; gap: 8px; }
.nge-orph-censusyn button { min-width: 84px; padding: 7px 16px; border-radius: 7px; cursor: pointer; font: 700 14px/1.2 Inter, system-ui, sans-serif;
  color: #cfe4fa; background: rgba(74, 158, 255, 0.1); border: 1px solid rgba(127, 190, 255, 0.4); }
.nge-orph-censusyn button:hover { color: #fff; border-color: #7fd8ff; }
.nge-orph-censusyn button.on { color: #fff; background: rgba(74, 158, 255, 0.4); border-color: #7fd8ff; box-shadow: 0 0 12px rgba(74, 158, 255, 0.4); }
.nge-orph-censusno { margin-top: 5px; font: 600 13px/1.4 Inter, system-ui, sans-serif; color: #ffd36e; }
.nge-orph-censusinfo { margin-top: 6px; font-size: 12.5px; line-height: 1.45; color: #a9b8ce; }
.nge-orph-censusmore { margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(127, 190, 255, 0.16); display: flex; flex-direction: column; gap: 4px; }
.nge-orph-censusrow { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; min-height: 24px; }
.nge-orph-trunk { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.nge-orph-censuslbl { flex: 0 0 112px; font: 600 12.5px Inter, sans-serif; color: #cfe4fa; }
.nge-orph-censuslbl i { margin-left: 4px; font-style: normal; font-weight: 400; color: #93a0b6; }
.nge-orph-census .nge-orph-addtrunk, .nge-orph-census .nge-orph-typepick { margin-left: 0; }
.nge-orph-trunkpt { padding: 0; font: 500 12.5px 'JetBrains Mono', ui-monospace, monospace; color: #9fd0ff; }
.nge-orph-x { width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 1px solid rgba(127, 190, 255, 0.3); background: transparent; color: #a9c3e0; cursor: pointer; line-height: 1; font-size: 14px; }
.nge-orph-x:hover { color: #fff; border-color: #ff8fa3; background: rgba(255, 107, 139, 0.15); }
.nge-orph-rinfo { margin: 2px 0 2px 110px; font-size: 12.5px; line-height: 1.45; color: #93a0b6; }
.nge-orph-rinfo p { margin: 0 0 4px; }
.nge-orph-rlinks { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.nge-orph-task--rogue .nge-orph-link { padding: 0; margin: 0; text-align: left; }
.nge-orph-otherpick .nge-orph-btn.on { border-color: #ffd35a !important; color: #ffe9a6 !important; background: rgba(255, 211, 90, 0.12) !important; }
.nge-orph-check input[type=checkbox] { accent-color: #4a9eff; vertical-align: -2px; }
.nge-orph-sub { font-size: 12.5px; color: #93a0b6; }
.nge-orph-seg { display: inline-flex; margin-left: 4px; border: 1px solid rgba(120, 140, 255, 0.25); border-radius: 5px; overflow: hidden; vertical-align: 1px; }
.nge-orph-seg button { padding: 2px 8px; background: transparent; border: none; color: #8bf; font: 600 12.5px 'Inter', sans-serif; cursor: pointer; }
.nge-orph-seg button.on { background: rgba(74, 158, 255, 0.25); color: #eaf6ff; }
.nge-orph-input { height: 28px; padding: 0 8px; border-radius: 6px; border: 1px solid rgba(120, 140, 255, 0.2); background: rgba(10, 16, 30, 0.6); color: #eef; font: 13px 'Inter', sans-serif; width: 160px; }
.nge-orph-input:focus { outline: none; border-color: rgba(126, 202, 255, 0.6); }
.nge-orph-notes { width: auto; height: auto; padding: 6px 8px; resize: vertical; }
.nge-orph-note { font-size: 12.5px; color: #93a0b6; line-height: 1.4; }
.nge-orph-note--err { color: #ff9b9b; }
.nge-orph-note--ok { color: #a6ffd6; }

.nge-orph-list { display: flex; flex-direction: column; padding: 0 6px 8px; }
.nge-orph-item { display: grid; grid-template-columns: 22px 1fr auto auto 14px; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; background: transparent; border: 1px solid transparent; color: #cfdcef; cursor: pointer; text-align: left; font: 13px 'Inter', sans-serif; }
.nge-orph-item:hover { background: rgba(74, 158, 255, 0.08); }
.nge-orph-item--held { opacity: 0.45; }
.nge-orph-countdown { margin: 4px 0 8px; font-size: 12.5px; color: #a9c3e0; }
.nge-orph-countdown b { color: #e6f0ff; }
.nge-orph-countdown .nge-orph-countdown-num { color: #ffd35a; }
.nge-orph-award { display: block; margin-top: 2px; font-size: 11.5px; color: #8fb3d9; }
.nge-orph-tier { margin-top: 2px; font-size: 11.5px; color: #8fb3d9; }
.nge-orph-claimbtn { color: #9be8b4 !important; border-color: rgba(68, 170, 102, 0.55) !important; }
.nge-orph-claimbtn--mine { color: #a9c3e0 !important; border-color: rgba(127, 190, 255, 0.3) !important; }
/* Training Sim's look (Ames 2026-11-20). Quiet buttons: thin edge, soft words. */
.nge-orph--slim .nge-orph-task .nge-orph-btn { padding: 5px 9px; border: 1px solid rgba(127, 190, 255, 0.22); border-radius: 6px; background: transparent; color: #a9c3e0; font: 500 12px/1 Inter, system-ui, sans-serif; }
.nge-orph--slim .nge-orph-task .nge-orph-btn:hover:not(:disabled) { border-color: rgba(127, 216, 255, 0.55); background: rgba(74, 158, 255, 0.12); color: #e6f0ff; }
/* Action buttons in the checklist: filled blue, as Training Sim's. */
.nge-orph--slim .nge-orph-check .nge-orph-btn { border-color: #7fd8ff; background: rgba(74, 158, 255, 0.3); color: #fff; font-weight: 600; }
.nge-orph--slim .nge-orph-check .nge-orph-btn:hover:not(:disabled) { background: rgba(74, 158, 255, 0.45); border-color: #a8e4ff; color: #fff; }
.nge-orph-seg { border-color: rgba(127, 190, 255, 0.35); border-radius: 6px; }
.nge-orph-seg button { color: #a9c3e0; font: 600 12px/1.3 Inter, system-ui, sans-serif; padding: 4px 9px; }
.nge-orph-seg button.on { background: rgba(74, 158, 255, 0.3); color: #fff; box-shadow: inset 0 0 0 1px #7fd8ff; }
.nge-orph-finishhead b { font: 600 12px/1 Orbitron, Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #d6e2f5; }
/* The selected layer tab's border (Ames 2026-11-20: "the top bar of the
   layers tab that's active has the line with the circle and then the gap and
   then another circle and then the line continues ... that's the border"):
   a solid edge all round, no fade, and on Skip and Complete the top edge
   breaks at two pads three quarters across. 3px of headroom above the edge
   holds the pads, which sit half above it. */
.nge-orph-slimbtns { gap: 10px !important; }
.nge-orph-slimrow { padding-right: 28px !important; }
.nge-orph-slimrow .nge-orph-btn { --edge: rgba(74, 158, 255, 0.6); --face: #0a1326; --pad: var(--edge);
  position: relative; isolation: isolate; height: 33px; box-sizing: border-box; display: inline-flex; align-items: center;
  padding: 1px 16px 0 13px !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
  background: linear-gradient(var(--edge), var(--edge)) left bottom / 100% calc(100% - 3px) no-repeat !important;
  clip-path: polygon(0 3px, calc(100% - 9px) 3px, 100% 12px, 100% 100%, 7px 100%, 0 calc(100% - 7px));
  color: #cfe2f7 !important; font: 600 13px/1 Inter, system-ui, sans-serif !important; }
.nge-orph-slimrow .nge-orph-btn::before { content: ''; position: absolute; inset: 4px 1px 1px 1px; z-index: -1; pointer-events: none; background: var(--face);
  clip-path: polygon(0 0, calc(100% - 8.6px) 0, 100% 8.6px, 100% 100%, 6.6px 100%, 0 calc(100% - 6.6px)); }
.nge-orph-slimrow .nge-orph-btn:hover:not(:disabled) { --edge: #8fd6ff; --face: #0f1d3a; color: #fff !important; }
.nge-orph-slimrow .nge-orph-btn:focus-visible { outline: none; --edge: #ffffff; }
/* Skip and Complete: the two pads and the gap in the top edge, three quarters
   across, or clear of the cut corner on a narrow button. */
.nge-orph-slimrow .nge-orph-skip, .nge-orph-slimrow .nge-orph-complete { --px: min(75%, calc(100% - 26px));
  clip-path: polygon(0 3px, calc(var(--px) - 8px) 3px, calc(var(--px) - 8px) 0, calc(var(--px) + 8px) 0, calc(var(--px) + 8px) 3px,
    calc(100% - 9px) 3px, 100% 12px, 100% 100%, 7px 100%, 0 calc(100% - 7px)); }
.nge-orph-slimrow .nge-orph-skip::after, .nge-orph-slimrow .nge-orph-complete::after { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 8px; z-index: 1; pointer-events: none;
  background:
    radial-gradient(circle at calc(var(--px) - 4.5px) 3.5px, var(--face) 0 0.9px, var(--pad) 1.3px 2.1px, transparent 2.5px),
    radial-gradient(circle at calc(var(--px) + 4.5px) 3.5px, var(--face) 0 0.9px, var(--pad) 1.3px 2.1px, transparent 2.5px),
    linear-gradient(90deg, transparent calc(var(--px) - 2.6px), var(--face) calc(var(--px) - 2.6px), var(--face) calc(var(--px) + 2.6px), transparent calc(var(--px) + 2.6px)) left 0 top 3px / 100% 1px no-repeat; }
.nge-orph-slimrow .nge-orph-skip { --edge: #6fc4ff; --pad: #c9f3ff; padding: 1px 16px 0 13px !important; }
.nge-orph-slimrow .nge-orph-complete { --edge: #3eecbe; --face: #0c3a30; --pad: #b9ffe6; color: #eafff7 !important; padding: 1px 18px 0 14px !important; }
.nge-orph-slimrow .nge-orph-complete:hover:not(:disabled), .nge-orph-slimrow .nge-orph-complete.on:not(:disabled) { --edge: #8ff7d6; --face: #11503f; }
.nge-orph-slimrow .nge-orph-btn:disabled { opacity: 0.55; }
.nge-orph-slimrow .nge-orph-hl { width: 34px; justify-content: center; padding: 3px 3px 0 0 !important; }
.nge-orph-slimrow .nge-orph-hl :deep(svg) { width: 18px !important; height: 18px !important; }
/* Highlight: the icon alone, no outline (Ames 2026-11-20). */
.nge-orph-slimrow .nge-orph-hl { background: none !important; clip-path: none; border-radius: 6px !important; padding: 0 !important; height: 30px; }
.nge-orph-slimrow .nge-orph-hl::before { display: none; }
.nge-orph-slimrow .nge-orph-hl:hover:not(:disabled) { background: rgba(74, 158, 255, 0.14) !important; }
.nge-orph-slimrow .nge-orph-hl:focus-visible { outline: 2px solid #7fd8ff; outline-offset: 1px; }
.nge-orph-nucid { font: 600 12px 'JetBrains Mono', ui-monospace, monospace; color: #cfe6ff; }
.nge-orph-item--on { background: rgba(74, 158, 255, 0.14); border-color: rgba(126, 202, 255, 0.35); }
.nge-orph-item-i { color: #6c7a90; font-variant-numeric: tabular-nums; text-align: right; }
.nge-orph-item-id { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 12px; color: #eef; overflow: hidden; text-overflow: ellipsis; }
.nge-orph-item-flag { font-size: 11.5px; color: #93a0b6; }
.nge-orph-item-v { font-size: 12px; color: #a9b8cc; font-variant-numeric: tabular-nums; }
.nge-orph-item-s { color: #6fe0d0; font-weight: 700; }
.nge-orph-item--done .nge-orph-item-id { color: #a6ffd6; }
</style>
