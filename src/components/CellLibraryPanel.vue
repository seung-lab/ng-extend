<script setup lang="ts">
import QuestInstructions from './QuestInstructions.vue';
import { fragmentFocus, setFragmentFocus, BK_TITLE, ROGUE_TITLE, GLIA_CENSUS_TAB_TITLE, focusTitleOf, type FragmentFocus } from '../util/fragment_focus';
import { rogueHere } from '../util/rogue_nuclei';
import { gliaCensusHere } from '../util/glia_census';
import NicknameField from './NicknameField.vue';
import { nicknameOf } from '../util/nicknames';
import { inProgress, activityVersion } from '../util/cell_activity';
import imgRetinaBipolar from '../images/retina-bipolar-cell.jpg';
import { datasetAccess } from '../util/dataset_access';
import { reportWriteFailure } from '../util/error_reporting';
import EditableText from './EditableText.vue';
import CrosshairHelp from './CrosshairHelp.vue';
import { otherTabCount } from '../util/tabs';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { snapshotPanel, morphIntoSlim, revealWithBeam, whenSettled } from '../util/panel_collapse';
import {
  useProofreadingBackendStore,
  useProofreadingQueueStore,
  useLoginStore,
  useCellHistoryStore,
  useHelpRequestStore,
  useUserStatsStore,
  useWorkingLinksStore,
  useIssueTagStore,
  useUserPreferencesStore,
  isModelTag,
  type IssueTag,
  type ProofreadingTask,
  type HelpRequest,
  type WorkingLink,
  type ClaimPoint,
  jumpAddsToView,
  LIVE_HELP,
  isLiveHelp,
  isQuestTask,
} from '../store';
import { claimTime, claimTimeLabel, claimStartedLabel, setTimerWorkingClaim } from '../util/claim_time';
import { showClaimNotice } from '../util/claim_congrats';
import { getDatasetCaveConfig, isRegisteredDataset } from '../config';
import { onTextEditAsked } from '../text_edit_links';
import { setCellComplete, activeCaveServer, getCellStatus, saveCellType, getLastCellTypeProblem, labelAxonComplete } from '../widgets/lightbulb_service';
import { explainCellType } from '../data/cell_type_glossary';
import { syncCellToSheet, completeStatusesFor, marksProofread, AXON_COMPLETE } from '../sheet_sync';
import { myAxonTaskIds } from '../util/dataset_contribution';
import { cellAtCrosshair, type CrosshairCell } from '../util/crosshair_cell';
import { getRootFromSupervoxel, ancestorAmong, latestDescendants } from '../widgets/pcg_service';
import { freshenClaimView } from '../util/fresh_claim_view';
import { mintShortStateLink, readStateLink, stateSegTable } from '../util/state_link';
import { fullViewUrl } from '../util/local_view';
import { teamAccess } from '../util/team_session';
import { teamsState, createTeam, teamsOnDataset } from '../util/teams';
import TeamsTab from './TeamsTab.vue';
import AnnotationQuestsTab from './AnnotationQuestsTab.vue';
import RetinaCastTab from './RetinaCastTab.vue';
// Orphan segments MOCKUP (Ames 2026-11-19): Retina, test sites only.
import OrphanSegmentsTab from './OrphanSegmentsTab.vue';
import GliaSplitStage from './GliaSplitStage.vue';
import { gliaStage, gliaStageTitle } from '../glia_split';
import GliaRecheck from './GliaRecheck.vue';
import { ON_TEST_SITE } from '../hunt';
import { orphanName } from '../data/orphan-segments';
import { fragmentsToDo } from '../util/fragment_milestones';
import { secureWrite as fragmentsWrite } from '../secure_write';
import { CAST, CAST_DATASET, setCastClaimHooks } from '../retina_cast';
import { QUEST_DATASET, QUEST_V2, questState, questOpenCount, listQuests, questWork, questOnScreen, activeWorkId, questPicked, pickQuest, type QuestKey } from '../annotation_quests';
import { pendingCompleteRequest } from '../util/complete_claim';
import { snapshotDisplay, restoreDisplayAfterLoad, keepDisplayEnabled } from '../util/keep_display';
import { ensureMecLayers, SUPER_QUEST_LAYERS, SUPER_QUEST_DROP } from '../util/mec_layers';
import { startRetinaClaimLight, addRetinaAnnotationLayers, retinaAnnotationLayersShown } from '../util/retina_layers';
import { onLayersChanged } from '../util/highlight';
import { retinaAnnotationLayersByDefault } from '../store';
import MecMarkStatus from './MecMarkStatus.vue';
import { mecKindOfLayer } from '../util/mec_marks';
import { buildState } from '../hunt_build';
import { openInNewTab } from '../util/new_tab';
import { cellLinkHref as cellHref, spotLinkHref as spotHref } from '../util/cell_link';
import { datasetLocked, findDatasetBySegName, findDatasetByCanonical, switchToDataset, canonicalDataset, segLayerName, currentSegLayerName, currentSegLayer, onTrainingCopy, currentCellTypes, currentDatasetTag, cellTypeLabel, datasetDisplayName, datasetAbbrev, DATASETS, DATASET_GROUPS, SPECIES_ICONS, type DatasetEntry } from '../datasets';
import { CONNECTOME_QUEST_RESOURCES } from '../data/connectome-quest';
import scytheIcon from '../../static/tags/scythe-icon.png';
import { scoutPinSvg } from '../data/toolbar-icons';

const tagPinSvg = scoutPinSvg();
import { runPanelTrace, flyPlusOne, runScytheSwing } from '../util/holo_trace';
import tracerIcon from '../../static/tags/tracer-icon.png';
import neuronIcon from '../../static/badges/pyr/neuron-icon-white.png';
import { applyShowcaseWhenLoaded } from '../showcase';
import { datasetHasTour, startDatasetTour } from '../dataset_tour';
import { Uint64 } from 'neuroglancer/util/uint64';
import ScreenshotDialog from './ScreenshotDialog.vue';
import { useDragBox } from '../util/drag_box';

const props = defineProps<{ initialTab?: string }>();
const emit = defineEmits({ hide: null });
const backend = useProofreadingBackendStore();
const queue = useProofreadingQueueStore();
const login = useLoginStore();
const history = useCellHistoryStore();
const helpStore = useHelpRequestStore();
const linksStore = useWorkingLinksStore();
const tagStore = useIssueTagStore();

// Particle trace on arrival (scifi-ui): the beam runs the panel boundary once.
const panelEl = ref<HTMLElement | null>(null);
onMounted(() => {
  // Trace the border the panel ends up with: wait until it has stopped
  // growing (the list fills in after it opens), or the light misses the
  // real edge (Ames 2026-10-01).
  setTimeout(() => {
    const el = panelEl.value;
    if (el) whenSettled(el, () => { if (panelEl.value && !slim.value) runPanelTrace(panelEl.value); });
  }, 60);
});

/** Resolve a tag: the orbital itself is the hero (Amy). It winds up around
 *  the button, two accelerating laps with the same behind-the-button
 *  occlusion as its idle orbit, then catapults to the profile with the
 *  existing comet. The store resolve waits for the catapult, because the
 *  row unmounts the moment the tag leaves the open list. */
const spinningTags = new Set<string>();
function resolveTagFun(tag: IssueTag, e: MouseEvent) {
  if (spinningTags.has(tag.id)) return;
  // Grim salutes: resolving a Cut tag gets the scythe swing.
  if (tag.tagType === 'merger') runScytheSwing(e.clientX, e.clientY, scytheIcon);
  // The moment of glory (Amy).
  tagSuccessToast.value = true;
  if (tagToastTimer) clearTimeout(tagToastTimer);
  tagToastTimer = setTimeout(() => { tagSuccessToast.value = false; }, 2100);
  const wrap = (e.currentTarget as HTMLElement | null)?.closest?.('.nge-orbit-wrap') as HTMLElement | null;
  const dot = wrap?.querySelector('.nge-orbit-dot') as HTMLElement | null;
  if (!dot || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    flyPlusOne(e.clientX, e.clientY, '●', '53,181,255');
    tagStore.resolve(tag.id);
    return;
  }
  spinningTags.add(tag.id);
  dot.style.animation = 'none';
  const t0 = performance.now();
  const SPIN = 640;
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / SPIN);
    const a = k * k * 720; // ease-in wind-up, two laps
    const behind = (a % 360) >= 180;
    dot.style.transform = `rotate(${a}deg) translateX(19px) scale(${behind ? 0.75 : 1})`;
    dot.style.zIndex = behind ? '0' : '2';
    dot.style.opacity = behind ? '0.55' : '1';
    if (k < 1) { requestAnimationFrame(step); return; }
    const r = dot.getBoundingClientRect();
    dot.style.visibility = 'hidden';
    flyPlusOne(r.left + r.width / 2, r.top + r.height / 2, '●', '53,181,255');
    spinningTags.delete(tag.id);
    tagStore.resolve(tag.id);
    setTimeout(() => {
      dot.style.visibility = ''; dot.style.animation = '';
      dot.style.transform = ''; dot.style.zIndex = ''; dot.style.opacity = '';
    }, 400);
  };
  requestAnimationFrame(step);
}
/** One rotating mote at a time around the JUMP buttons: one full loop,
 *  then on to the next row, relaying through every row in view (Amy).
 *  Each appearance is a fresh mount, so the orbit starts clean, does its
 *  lap, and hands off to the next row. */
useOrbitTick();   // read only by OrbitDot, so the tick redraws the dots, not this panel
const tagSuccessToast = ref(false);
let tagToastTimer: ReturnType<typeof setTimeout> | null = null;

/** Deleting a tag is destructive for everyone, so the trashcan asks first:
 *  first click arms the row's confirm, which auto-disarms after 4s. */
const confirmDeleteTagId = ref<string | null>(null);
let confirmDeleteTimer: ReturnType<typeof setTimeout> | null = null;
function askDeleteTag(tag: IssueTag) {
  confirmDeleteTagId.value = tag.id;
  if (confirmDeleteTimer) clearTimeout(confirmDeleteTimer);
  confirmDeleteTimer = setTimeout(() => { confirmDeleteTagId.value = null; }, 4000);
}
function confirmDeleteTag(tag: IssueTag) {
  tagStore.remove(tag.id);
  confirmDeleteTagId.value = null;
}

const loading = ref(false);
const filter = ref<'mine' | 'all' | 'available' | 'completed' | 'claimed' | 'hunt' | 'giants' | 'help' | 'links' | 'tags' | 'ai' | 'teams' | 'quests' | 'cast' | 'orphans'>(
  // A tab asked for by whoever opened the library, else the one the player
  // chose in Settings, else My Cells.
  // Lost Fragments open when the library closed (or being played) opens it
  // again there (Ames 2026-11-19: reopening took her to My Cells).
  (props.initialTab as any) || (orphansWereOpen() ? 'orphans' : '') || (questUnderWay() ? 'quests' : '') || useUserPreferencesStore().prefs.cellLibraryStartTab || 'mine',
);
/** A Cilia Quest cell is open on screen: the library opens on Quests, at that
 *  cell, ready to submit (wolfryder101, report 630). */
function questUnderWay(): boolean {
  const a = questWork.active;
  if (!a || play.on) return false;
  try { return canonicalDataset(getCurrentDatasetName()) === QUEST_DATASET && questOnScreen(activeWorkId(a)); } catch { return false; }
}
function orphansWereOpen(): boolean {
  if (play.on === 'fragments') return true;
  try { return sessionStorage.getItem('nge_cl_orphans_open') === '1'; } catch { return false; }
}
watch(filter, f => { try { if (f === 'orphans') sessionStorage.setItem('nge_cl_orphans_open', '1'); else sessionStorage.removeItem('nge_cl_orphans_open'); } catch { /* */ } });
const search = ref('');
const claimError = ref('');
let claimErrorTimer: ReturnType<typeof setTimeout> | null = null;

// ── Point-based root ID resolution ──────────────────────────────────
const resolving = ref(false);

/** Resolve all claimed tasks' claim points to current root IDs via PCG. */
async function resolveClaimPoints() {
  resolving.value = true;
  try {
    await backend.refreshSegmentIds();
    // Claims whose ID was rewritten to a later root get their listed ID back,
    // so they match their row again (annkri, report 150).
    if (queue.items.length) await backend.repairListedIds(queue.items.map(i => i.segId));
    await backend.refreshLiveRoots();
  } catch (e) {
    console.warn('[cellLibrary] point-based resolution failed:', e);
  }
  resolving.value = false;
}

const copiedId = ref<string | null>(null);
/** Last cell the user jumped to — highlighted in the list so it's easy to find
 *  again when the Available list is long. */
const jumpedSegId = ref<string | null>(null);
/** A Retina claim opens with one Checked Highlight layer; the annotation
 *  layers come from a button, or every time with the profile setting
 *  (Ames 2026-11-07: the bipolar cell guide allows Highlight OR annotations). */
const isRetinaCell = (cell: { dataset?: string }) => /retina/i.test(cell.dataset || canonicalDataset(activeDataset.value) || '');
const retinaAnnotShown = ref(false);
let offRetinaLayers: (() => void) | null = null;
onMounted(() => {
  const look = () => { try { retinaAnnotShown.value = retinaAnnotationLayersShown(); } catch { /* no viewer yet */ } };
  look();
  offRetinaLayers = onLayersChanged(look);
});
onBeforeUnmount(() => { try { offRetinaLayers?.(); } catch { /* gone */ } });
/** Bipolar cell claims only: Super Quests, and Cilia Quests (their own tab
 *  and layers), keep their annotation layers (Ames 2026-11-07). */
function openLight(_taskId: number | undefined, cell: { dataset?: string; segId: string; quest?: unknown }) {
  if (isRetinaCell(cell) && !cell.quest && !retinaAnnotationLayersByDefault()) startRetinaClaimLight(cell.segId);
}
function addAnnotationLayers(cell: { segId: string; startLink?: string }) {
  const n = addRetinaAnnotationLayers(cell.segId, cell.startLink);
  retinaAnnotShown.value = retinaAnnotationLayersShown();
  if (!n) retinaAnnotShown.value = true;
}
function copyId(id: string) {
  navigator.clipboard.writeText(id).then(() => {
    copiedId.value = id;
    setTimeout(() => { copiedId.value = null; }, 1200);
  });
}

// ── Data loading ─────────────────────────────────────────────────────
/** Load the Cell Library sheet for the currently-active dataset, tagging every
 *  cell with that dataset. Each dataset keeps its own sheet (config
 *  `cellLibrarySheetUrl`); we only (re)load when the active dataset's sheet
 *  isn't already the one in the queue. */
/** The active dataset's proofreading instructions, if it has any (MEC). */
const datasetInstructionsUrl = computed(() => getDatasetCaveConfig(activeDataset.value).instructionsUrl || '');
/** In-app how-to steps (Retina). When present, "instructions" opens these
 *  here instead of an external page. */
const datasetHowTo = computed(() => getDatasetCaveConfig(activeDataset.value).howToSteps || null);
const showHowTo = ref(false);
/** Instructions follow the tab you are on (Ames 2026-11-21: in Lost Fragments
 *  it opened the bipolar cell how to). Lost Fragments has its own, the same
 *  box its ? opens. */
function openHowTo() {
  if (filter.value === 'orphans') { showHowTo.value = false; document.dispatchEvent(new CustomEvent('nge:fragments-howto')); return; }
  showHowTo.value = !showHowTo.value;
}
/** The Available tab's name here: "BC Challenge" on the Retina, where every
 *  cell left to map is a bipolar cell (Ames 2026-11-09). Only a registered
 *  dataset's own config counts; the unregistered fallback is the Retina's. */
const availableLabel = computed(() => (isRegisteredDataset(activeDataset.value) && getDatasetCaveConfig(activeDataset.value).availableLabel) || 'Available');
const availableIsChallenge = computed(() => availableLabel.value !== 'Available');
/** The task's name on the slim bar: BC Challenge on Retina, else mapping. */
const slimTaskName = computed(() => availableIsChallenge.value ? availableLabel.value : 'Cell mapping');
const howToTitle = computed(() => (isRegisteredDataset(activeDataset.value) && getDatasetCaveConfig(activeDataset.value).howToTitle) || 'How to map a cell');
/** The picture beside the steps: a Retina bipolar cell (Ames 2026-11-08).
 *  Other datasets start without one; admins can add one in the box. */
const howToImage = computed(() => /retina/i.test(activeDataset.value || '') ? imgRetinaBipolar : '');
const howToImageAlt = 'A bipolar cell from the Retina dataset: the cell body at the top, one long stalk, and its branches spread at the bottom';
/** Where an admin's edit of the steps is kept (config howToKey, else by dataset). */
const datasetHowToKey = computed(() => getDatasetCaveConfig(activeDataset.value).howToKey || ('howto.' + (activeDataset.value || 'dataset').toLowerCase().replace(/[^a-z0-9_.-]/g, '_')).slice(0, 64));
/** A view with one example of each cell type (MEC), loaded in place. */
const datasetCellTypesState = computed(() => {
  const cfg = getDatasetCaveConfig(activeDataset.value);
  return cfg.cellTypesUrl || cfg.cellTypesState || null;
});
/** The dataset has a guided tour of its cell types (MEC), replayable here. */
const datasetTour = computed(() => datasetHasTour(activeDataset.value));
function openCellTypes() {
  const st = datasetCellTypesState.value;
  if (!st) return;
  if (typeof st === 'string') {
    // A registered showcase link: src/showcase.ts sets the view up once it
    // loads (3D only, Seg tab key, no leaderboard), on any route in.
    window.location.hash = '#!' + st;
    return;
  }
  const viewer: any = (window as any)['viewer'];
  const before = new Set(viewer?.layerManager?.managedLayers ?? []);
  window.location.hash = '#!' + encodeURIComponent(JSON.stringify(st));
  applyShowcaseWhenLoaded(before);
}

let datasetWait: ReturnType<typeof setTimeout> | null = null;
async function loadCellsForActiveDataset(tries = 0) {
  const dsName = getCurrentDatasetName();
  // Opened before the dataset's layer is there (a page still loading, a
  // switch under way): no dataset yet. It used to load the Retina sheet (the
  // default) and list every dataset's cells, so Play on the Sandbox took a
  // Retina claim and went to Retina (Ames 2026-11-13, two videos). Wait for
  // the layer instead, up to 15 s.
  if (!dsName && tries < 50) {
    if (datasetWait) clearTimeout(datasetWait);
    datasetWait = setTimeout(() => { datasetWait = null; void loadCellsForActiveDataset(tries + 1); }, 300);
    return;
  }
  activeDataset.value = dsName;
  const cfg = getDatasetCaveConfig(dsName);
  // No fallback sheet: borrowing the pinky sheet here tagged its rows with the
  // current dataset, so MEC listed pinky cells (6485... ids) that have no
  // segmentation in the MEC graph (Ames 2026-09-28). A dataset without its own
  // segment-ID sheet (MEC, Sandbox, MICrONS) lists only its Supabase tasks.
  const sheetUrl = cfg.cellLibrarySheetUrl;
  if (!sheetUrl) { queue.items = []; return; }
  if (queue.sheetUrl !== sheetUrl || queue.items.length === 0) {
    await queue.loadFromSheet(sheetUrl, canonicalDataset(dsName));
  } else {
    // The game reloads the last sheet as it starts, without its dataset (the
    // sheets have no dataset column), so every row came in untagged and a
    // Retina claim never opened with Highlight (Ames 2026-11-12). This is
    // that dataset's sheet: tag its rows.
    const tag = canonicalDataset(dsName);
    if (tag) for (const item of queue.items) if (!item.dataset) item.dataset = tag;
  }
}

// Follow the viewer's dataset while the panel is open. activeDataset used to
// be read once on mount, so switching datasets from the top bar left the
// panel on the old one: on Retina it still called MEC "CURRENT", and jumping
// to a MEC help request dropped MEC root IDs into the Retina layer
// (Amy 2026-09-25). layersChanged fires on every dataset switch.
function syncActiveDataset() {
  const live = getCurrentDatasetName();
  if (live && canonicalDataset(live) !== canonicalDataset(activeDataset.value)) {
    loadCellsForActiveDataset();
  }
}
let unsubLayers: (() => void) | null = null;
onMounted(() => {
  const lm = (window as any)['viewer']?.layerManager;
  if (lm?.layersChanged?.add) unsubLayers = lm.layersChanged.add(syncActiveDataset);
});
onBeforeUnmount(() => { unsubLayers?.(); });

onMounted(async () => {
  loading.value = true;
  // Load tasks from Supabase — these have claim/completion status
  await backend.loadTasks();
  // Load the cell list for the active dataset (each dataset has its own sheet)
  await loadCellsForActiveDataset();
  loading.value = false;
  // Fire-and-forget: resolve claim points to current root IDs via PCG
  resolveClaimPoints();
  // Refresh help requests from Supabase
  helpStore.load();
});

// ── Derived data ─────────────────────────────────────────────────────
const isLoggedIn = computed(() => !!backend.userId);

/** Merge queue items (from sheet) with backend tasks (from Supabase).
 *  Supabase tasks are the source of truth for status/assignment. */
/** Helper to extract claim point from a task. */
function taskClaimPoint(t: ProofreadingTask): ClaimPoint | null {
  if (t.claim_point_x != null && t.claim_point_y != null && t.claim_point_z != null) {
    return [t.claim_point_x, t.claim_point_y, t.claim_point_z];
  }
  return null;
}

/** Map a sheet 'Status' string (Stroeh sheet) to the cell status enum. Used
 *  for cells that have no Supabase task (their status lives in the sheet). */
function mapSheetStatus(s?: string): 'pending' | 'in_progress' | 'completed' {
  const t = (s || '').toLowerCase();
  if (!t) return 'pending';
  // 'Complete', 'Complete (cut off)', and 'Not BC' are all dispositioned —
  // treat as done so they don't show as available to claim.
  if (t.includes('complete') || t.includes('done') || t.includes('finished') || t.includes('not bc') || t.includes('notbc')) return 'completed';
  if (sheetHolds(s) || t.includes('progress') || t.includes('claim') || t.includes('working') || t.includes('started')) return 'in_progress';
  return 'pending';
}
/** A sheet status that means someone is still on the cell or it is waiting
 *  for a gamemaster: "Need Help", "WIP". Such a cell is never offered to
 *  claim, even when its claim in the game has been let go (it showed under
 *  Available and could be claimed over the player who asked for help,
 *  2026-10-08). It frees up when the status is cleared in the sheet. */
function sheetHolds(s?: string): boolean {
  // "Claimed" (Ames 2026-10-13): the sheet's word for a cell someone holds.
  return /needs?.{0,3}help|\bhelp\b|\bwip\b|work in progress|\bclaimed\b/i.test(s || '');
}

// Each claim by its id, built once per change of the list: the rows looked
// their claim up by searching the whole list, for every row (Nseraf #538).
const taskById = computed(() => new Map(backend.tasks.map(t => [t.id, t] as const)));
const cells = computed(() => {
  const taskMap = new Map<string, ProofreadingTask>();
  for (const t of backend.tasks) {
    taskMap.set(t.segment_id, t);
  }

  const sheetSegIds = new Set<string>();

  // Use queue items as the base list (from the Google Sheet)
  if (queue.items.length > 0) {
    const sheetCells = queue.items.map((item, idx) => {
      sheetSegIds.add(item.segId);
      const task = taskMap.get(item.segId);
      return {
        segId: task?.segment_id || item.segId,  // use resolved root from task if available
        index: item.index || String(idx + 1),
        nucCoords: item.nucCoords,
        somaCoords: task?.soma_coords || item.somaCoords || '',
        notes: item.notes,
        dataset: item.dataset || '',            // dataset this cell's sheet is for
        sheetAssignee: item.assignee || '',     // proofreader name from the sheet (display only)
        // Supabase task is source of truth for status/claim when it exists;
        // otherwise fall back to the sheet's own Status column (Stroeh).
        taskId: task?.id ?? null,
        // ...except a hold in the sheet ("Need Help", "WIP"), which keeps a cell
        // out of Available even after its claim here was let go.
        // The same goes for a cell the sheet has closed by hand (Complete, Not
        // BC, Can't Complete) while its claim here is merely let go: it is
        // closed, not available.
        status: (!task || task.status === 'pending') && mapSheetStatus(item.sheetStatus) !== 'pending'
          ? mapSheetStatus(item.sheetStatus) : (task?.status ?? 'pending'),
        sheetHold: sheetHolds(item.sheetStatus) ? (item.sheetStatus || '').trim() : '',
        assignedTo: task?.assigned_to ?? null,
        finalSegId: task?.final_segment_id ?? null,
        completedByName: null as string | null,
        // Point-in-space claim anchor
        claimPoint: task ? taskClaimPoint(task) : null,
        startLink: item.startLink || '',
        svId: task?.supervoxel_id ?? null,
        nucleusId: task?.final_nucleus_id ?? null,
        // The cell's ID after your edits, when it differs from the listed one.
        liveSegId: (task && backend.liveRoots[task.id] && backend.liveRoots[task.id] !== item.segId) ? backend.liveRoots[task.id] : null as string | null,
        // What the lab's AI predicts this cell is (the sheet's AI column).
        aiType: item.aiType || '',
        quest: isQuestTask(task),
        questCategory: task?.quest_category || '',
      };
    });

    // Include Supabase tasks not in the sheet (orphaned claims)
    const extraTasks = backend.tasks
      .filter(t => !sheetSegIds.has(t.segment_id))
      .map(t => ({
        segId: t.segment_id,
        index: '',
        nucCoords: t.nucleus_coords || '',
        somaCoords: t.soma_coords || '',
        notes: t.notes || '',
        dataset: (t as any).dataset || '',
        sheetAssignee: '',
        sheetHold: '',
        aiType: '',
        taskId: t.id,
        status: t.status,
        assignedTo: t.assigned_to,
        finalSegId: t.final_segment_id,
        completedByName: null as string | null,
        claimPoint: taskClaimPoint(t),
        startLink: '',
        svId: t.supervoxel_id ?? null,
        nucleusId: t.final_nucleus_id ?? null,
        // A quest has no sheet row: its ID after edits shows as on any claim.
        liveSegId: (backend.liveRoots[t.id] && backend.liveRoots[t.id] !== t.segment_id) ? backend.liveRoots[t.id] : null as string | null,
        quest: isQuestTask(t),
        questCategory: t.quest_category || '',
      }));

    // A paged list (Retina) holds only some of the tasks: the sheet rows it
    // shows are the ones whose task is loaded, so Load more adds to the list.
    return [...(backend.tasksPaged ? sheetCells.filter(c => c.taskId != null) : sheetCells), ...extraTasks];
  }

  // Fallback: use Supabase tasks directly
  return backend.tasks.map(t => ({
    segId: t.segment_id,
    index: '',
    nucCoords: t.nucleus_coords || '',
    somaCoords: t.soma_coords || '',
    notes: t.notes || '',
    dataset: (t as any).dataset || '',
    sheetAssignee: '',
    sheetHold: '',
    aiType: '',
    taskId: t.id,
    status: t.status,
    assignedTo: t.assigned_to,
    finalSegId: t.final_segment_id,
    completedByName: null as string | null,
    claimPoint: taskClaimPoint(t),
    startLink: '',
    svId: t.supervoxel_id ?? null,
    nucleusId: t.final_nucleus_id ?? null,
    quest: isQuestTask(t),
    questCategory: t.quest_category || '',
  }));
});

/** Cells scoped to the dataset currently in the viewer. When a dataset is
 *  active we hide cells tagged for a different dataset; untagged cells (no
 *  dataset value yet, pre-backfill) always show so nothing silently vanishes
 *  during the sheet migration. Tab counts and every filtered view derive from
 *  this so "Available (N)" always matches the list you can actually claim. */
const datasetScopedCells = computed(() => {
  const activeDs = canonicalDataset(activeDataset.value);
  // A Hunt being built (hunt_build.ts) is out of the Library for players: its cell, and any ID a planting touched.
  const building = backend.isAdmin ? null : new Set(buildState.cells.flatMap(c => c.protected));
  let shown = building?.size ? cells.value.filter(c => !building.has(c.segId) && !((c as any).liveSegId && building.has((c as any).liveSegId))) : cells.value;
  // Hunt candidates are for players with edit access (Level 1, the retina)
  // and admins; a Sandbox player never sees them (Ames 2026-10-28: "hunt
  // candidates shouldn't appear in cell library for sandbox users"). While
  // CAVE has not answered they stay hidden.
  if (!backend.isAdmin && datasetAccess('stroeh-mouse-retina') !== 'edit') shown = shown.filter(c => !isHuntCandidate(c));
  // The Sandbox's earlier cells stay hidden, on every tab (Ames 2026-11-01: replaced by the list of somas).
  if (getDatasetCaveConfig(activeDataset.value).cellsFromTasks) shown = shown.filter(c => c.status !== 'skipped');
  if (!activeDs) return shown;
  return shown.filter(c => {
    const cd = canonicalDataset(c.dataset);
    return !cd || cd === activeDs;
  });
});

/** A Hunt candidate (the Hunt Builder): a Sandbox task whose note starts "Hunt candidate" ("Hunt cell", the first 8). */
const isHuntCandidate = (c: { notes?: string | null }) => /^Hunt (cell|candidate)/.test(c.notes || '');
/** Hunt candidates on this dataset, every state: the Hunt chip shows only when there are some (Ames 2026-10-27). */
const huntCells = computed(() => datasetScopedCells.value.filter(isHuntCandidate));
const huntOpenCount = computed(() => huntCells.value.filter(c => c.status !== 'completed').length);
/** Interneuron quests (Ames 2026-10-28): giant MEC interneurons, a claim of
 *  their own kind, listed apart. The chip shows only on a dataset that has
 *  some. Yours comes first, then the open ones, then the rest. */
const questCells = computed(() => {
  const qs = datasetScopedCells.value.filter(c => c.quest && c.status !== 'skipped');
  const rank = (c: CellRow) => (isMyClaim(c) ? 0 : c.status === 'pending' ? 1 : c.status === 'completed' ? 3 : 2);
  // Within each, by category ("Pyramidal Target", "Non-Pyramidal Target").
  return qs.slice().sort((a, b) => rank(a) - rank(b) || (a.questCategory || '~').localeCompare(b.questCategory || '~'));
});
const questOpenHere = computed(() => questCells.value.filter(c => c.status === 'pending').length);
/** Every other cell: the ordinary tabs, counts and Claim a new cell. */
/** The blog post about Super Quests (docs/blog-super-quests.md, posted from the game's blog editor). */
// ── A Super Quest ending soon (Ames 2026-10-28: "a warning before a Super
// Quest ends"). In its last 7 days the row says so, and once a day a notice
// says it too. When it ends, the cell is let go (supabase-super-quest-two-months.sql).
const QUEST_WARN_DAYS = 7;
function questEndsSoon(cell: CellRow): string {
  if (!cell.quest || !isMyClaim(cell)) return '';
  const ends = taskById.value.get(cell.taskId as number)?.quest_ends_at;
  const d = ends ? new Date(ends) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const days = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  if (days > QUEST_WARN_DAYS) return '';
  const day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return days <= 1 ? `Ends ${day}, within a day. Finish it, or save your view so your work is kept.`
    : `Ends ${day}, in ${days} days. Finish it, or save your view so your work is kept.`;
}
// Set up once mounted: isMyClaim is defined further down this file.
onMounted(() => watch(() => datasetScopedCells.value.filter(c => c.quest && isMyClaim(c)).map(c => [c.taskId, questEndsSoon(c)] as const), rows => {
  for (const [id, line] of rows) {
    if (!line || !id) continue;
    const key = `nge_sq_warned_${id}`;
    const today = new Date().toDateString();
    try { if (localStorage.getItem(key) === today) continue; localStorage.setItem(key, today); } catch { /* private mode */ }
    showClaimNotice({ title: 'Your Super Quest ends soon', sub: line, image: false });
  }
}, { immediate: true }));

/** Marks' first line: when you started, and for a Super Quest, the day it is yours until. */
function marksStartLine(cell: CellRow): string {
  const started = claimStartedLabel(cell.taskId);
  const ends = cell.quest ? taskById.value.get(cell.taskId as number)?.quest_ends_at : null;
  const d = ends ? new Date(ends) : null;
  const until = d && !Number.isNaN(d.getTime()) ? `Yours until ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.` : '';
  return [started && started + '.', until].filter(Boolean).join(' ');
}
const SUPER_QUEST_BLOG = 'https://connectome.quest/blog/super-quests-mec-inhibitory-interneurons/';
const libraryCells = computed(() => datasetScopedCells.value.filter(c => !c.quest));
const filteredCells = computed(() => {
  let list = libraryCells.value;
  if (filter.value === 'hunt') {
    list = huntCells.value;
  } else if (filter.value === 'giants') {
    list = questCells.value;
  } else if (filter.value === 'mine') {
    // My claimed cells first, then my completed cells. My Super Quest leads:
    // its Marks show under it here too (Ames 2026-10-28).
    const myQuests = questCells.value.filter(c => isMyClaim(c));
    const myClaimed = list.filter(c => isMyClaim(c));
    // Completed: the latest first (annkri, report 352: they kept the cell
    // list's order). A completion stamps the claim's updated time.
    // Look each completion time up once (one pass, still tracked). A find over
    // the claims inside the sort's compare froze the page 6.4 s for a player
    // with many completed cells (Nseraf #538, Firefox profile).
    const doneAtById = new Map<unknown, string>();
    for (const t of backend.tasks) doneAtById.set(t.id, t.updated_at || '');
    const myCompleted = list.filter(c => c.status === 'completed' && c.assignedTo === backend.userId)
      .map(c => [c, doneAtById.get(c.taskId) || ''] as const)
      .sort((a, b) => b[1].localeCompare(a[1]))
      .map(([c]) => c);
    list = [...myQuests, ...myClaimed, ...myCompleted];
  } else if (filter.value === 'available') {
    list = list.filter(c => c.status === 'pending');
  } else if (filter.value === 'claimed') {
    list = list.filter(c => c.status === 'assigned' || c.status === 'in_progress');
  } else if (filter.value === 'completed') {
    list = list.filter(c => c.status === 'completed');
  }
  if (search.value.trim()) {
    const q = search.value.trim().toLowerCase();
    list = list.filter(c =>
      c.segId.toLowerCase().includes(q) ||
      (c.index || '').toLowerCase().includes(q) ||
      (c.notes || '').toLowerCase().includes(q) ||
      (history.getNickname(c.segId) || '').toLowerCase().includes(q),
    );
  }
  // Hunt candidates first (Ames 2026-10-27: "should I see Hunt Candidates here?"): the sheet's cells came first,
  // so the eight sat at the very bottom of the list.
  const hunt = list.filter(isHuntCandidate);
  return hunt.length ? [...hunt, ...list.filter(c => !isHuntCandidate(c))] : list;
});

// Draw the list a slice at a time: thousands of rows made the panel slow to
// open and to switch tabs (Ames 2026-10-01). Counts and search still cover
// every cell; only the drawing is capped.
const ROWS_STEP = 200;
const rowsShown = ref(ROWS_STEP);
watch([filter, search], () => { rowsShown.value = ROWS_STEP; });
const shownCells = computed(() => filteredCells.value.slice(0, rowsShown.value));

const myClaimCount = computed(() => datasetScopedCells.value.filter(c => isMyClaim(c)).length);

const isClaimedStatus = (s: string) => s === 'assigned' || s === 'in_progress';
/** A paged list counts on the server. A sheet hold ("WIP", "Complete" by
 *  hand) moves an available cell to Claimed or Completed here, so the loaded
 *  cells that are held move between the server's counts the same way. */
const heldShift = computed(() => {
  const status = new Map(backend.tasks.map(t => [t.id, t.status] as [number, string]));
  let claimed = 0, completed = 0;
  for (const c of datasetScopedCells.value) {
    if (c.taskId == null || status.get(c.taskId) !== 'pending' || c.status === 'pending') continue;
    if (c.status === 'completed') completed++; else if (isClaimedStatus(c.status)) claimed++;
  }
  return { claimed, completed };
});
const serverCounts = computed(() => (backend.tasksPaged ? backend.taskCounts : null));
const availableCount = computed(() => serverCounts.value
  ? Math.max(0, serverCounts.value.available - heldShift.value.claimed - heldShift.value.completed)
  : libraryCells.value.filter(c => c.status === 'pending').length);
const completedCount = computed(() => serverCounts.value
  ? serverCounts.value.completed + heldShift.value.completed
  : libraryCells.value.filter(c => c.status === 'completed').length);
const claimedCount = computed(() => serverCounts.value
  ? serverCounts.value.claimed + heldShift.value.claimed
  : libraryCells.value.filter(c => isClaimedStatus(c.status)).length);
const allCount = computed(() => serverCounts.value ? serverCounts.value.all : libraryCells.value.length);

// ── Paged list (Retina): Load more, tabs and search reach the server ─────
/** The server tab behind a cell tab; My Cells is always loaded in full. */
const PAGED_TABS: Record<string, 'available' | 'claimed' | 'completed' | 'all'> = {
  available: 'available', claimed: 'claimed', completed: 'completed', all: 'all',
};
const pagedTab = computed(() => (backend.tasksPaged ? PAGED_TABS[filter.value] ?? null : null));
/** More of this tab is on the server than is loaded. */
const serverHasMore = computed(() => !!pagedTab.value && !backend.taskPages[pagedTab.value].done);
const tabTotal = computed(() => {
  switch (filter.value) {
    case 'available': return availableCount.value;
    case 'claimed': return claimedCount.value;
    case 'completed': return completedCount.value;
    case 'all': return allCount.value;
    default: return filteredCells.value.length;
  }
});
async function loadMore() {
  if (filteredCells.value.length > shownCells.value.length) { rowsShown.value += ROWS_STEP; return; }
  const tab = pagedTab.value;
  if (!tab) return;
  await backend.loadMoreTasks(tab);
  rowsShown.value = Math.max(rowsShown.value, filteredCells.value.length);
}
// A tab opened for the first time reads its first page.
watch(pagedTab, tab => { if (tab && backend.taskPages[tab].next === 0) void backend.loadMoreTasks(tab); });
// A search asks the server for cells that are not loaded: the sheet rows
// whose number, notes or name match, and tasks whose IDs or notes do.
let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(search, q => {
  if (searchTimer) clearTimeout(searchTimer);
  if (!backend.tasksPaged || !q.trim()) return;
  searchTimer = setTimeout(() => {
    const term = q.trim().toLowerCase();
    const segIds = queue.items.filter(i =>
      i.segId.includes(term) || (i.index || '').toLowerCase().includes(term) ||
      (i.notes || '').toLowerCase().includes(term) || (history.getNickname(i.segId) || '').toLowerCase().includes(term),
    ).slice(0, 300).map(i => i.segId);
    void backend.findTasks(currentDatasetTag(), segIds, term);
  }, 350);
});

// ── Dataset labels for the empty-Available prompt ────────────────────
/** Friendly label of the dataset currently in the viewer. */
const currentDatasetLabel = computed(() => {
  const raw = activeDataset.value;
  const entry = findDatasetBySegName(raw)
    || DATASETS.find(d => canonicalDataset(segLayerName(d)) === canonicalDataset(raw));
  return entry?.label || raw || 'this dataset';
});
/** A known claimable dataset other than the current one — prefer EyeWire II
 *  Retina (the main cell library), else the first other known dataset. Used to
 *  tell the user where to go when the current dataset has no cells to claim. */
const suggestedClaimDataset = computed(() => {
  const curKey = canonicalDataset(activeDataset.value);
  const stroeh = DATASETS.find(d => d.id === 'stroeh_mouse_retina');
  if (stroeh && canonicalDataset(segLayerName(stroeh)) !== curKey) return stroeh.label;
  const other = DATASETS.find(d => canonicalDataset(segLayerName(d)) !== curKey);
  return other?.label || '';
});

// ── User name lookup (for claimed tab) ───────────────────────────────
const userNameCache = ref<Record<string, string>>({});
const pendingResolves = new Set<string>();
async function resolveUserName(userId: string): Promise<string> {
  if (userNameCache.value[userId]) return userNameCache.value[userId];
  if (pendingResolves.has(userId)) return userId.slice(0, 8);
  pendingResolves.add(userId);
  try {
    const { supabase } = await import('../supabase');
    const { data } = await supabase
      .from('users')
      .select('display_name, username')
      .eq('id', userId)
      .single();
    // Was falling back to the local part of middleauth_email, which pulled
    // other people's full addresses to the client just to derive a label.
    // The username is the public identifier, so use that instead.
    const name = data?.display_name || data?.username || userId.slice(0, 8);
    userNameCache.value = { ...userNameCache.value, [userId]: name };
    return name;
  } catch {
    const fallback = userId.slice(0, 8);
    userNameCache.value = { ...userNameCache.value, [userId]: fallback };
    return fallback;
  } finally {
    pendingResolves.delete(userId);
  }
}
/** Someone else edited this cell in the last half hour, in Pyr or any other
 *  tool (util/cell_activity). Read by any id the row is known by. */
function busyOf(cell: CellRow) {
  void activityVersion.value;
  return inProgress([cell.segId, cell.liveSegId, cell.finalSegId, cell.taskId ? backend.currentRoots[cell.taskId] : null]);
}
function getCachedUserName(userId: string): string {
  if (!userId) return '?';
  if (userId === backend.userId) return 'You';
  if (!userNameCache.value[userId]) {
    resolveUserName(userId);
    return '…';
  }
  return userNameCache.value[userId];
}

// ── Each claim keeps its own view (Amy 2026-09-28) ───────────────────
// Retina players annotate a cell in its own layers (Soma, True End, Can't Fix,
// Hits Edge, Notes), which live only in the viewer state. Moving to another
// claim first saves the current view to the claim you were working on, then
// loads the next claim's saved view (or its sheet Start link).
// Each tab keeps its own (sessionStorage, which a reload keeps): with two tabs
// open, a shared slot let one tab save its view into the other tab's claim
// (Ames 2026-10-20). The shared copy only seeds a tab opened when no other
// Pyr tab is open, so closing and reopening the browser still remembers it.
const WORKING_KEY = 'nge_cl_working_task';
const readWorking = (store: Storage) => {
  try { const v = Number(store.getItem(WORKING_KEY)); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; }
};
let workingTaskId: number | null = (() => {
  try { if (sessionStorage.getItem(WORKING_KEY) !== null) return readWorking(sessionStorage); } catch {}
  return null;
})();
let workingSet = false;
try { workingSet = sessionStorage.getItem(WORKING_KEY) !== null; } catch {}
// The other tabs answer within a moment of this one opening.
if (!workingSet) setTimeout(() => { if (!workingSet && !otherTabCount()) workingTaskId = readWorking(localStorage); }, 1200);
/** The claim last worked on, once none is: completed or released, it is no
 *  longer the working claim, but its marks are still on screen. The next
 *  claim opened counts as leaving it, and starts with fresh layers (Nseraf,
 *  report 393: completed a cell, claimed a Super Quest, and its annotations
 *  stayed on the new cell). */
let lastLeftId: number | null = null;
const leftClaimId = () => workingTaskId ?? lastLeftId;
function setWorkingTask(id: number | null) {
  if (id === null && workingTaskId !== null) { lastLeftId = workingTaskId; rememberLeftMarks(workingTaskId); }
  if (id !== null) { lastLeftId = null; forgetLeftMarks(); }
  workingTaskId = id;
  workingSet = true;
  setTimerWorkingClaim(id);
  // An MEC cell opens with the lab's AIS, True End, Can't Fix and Hits Edge
  // layers; a Super Quest with AIS only.
  if (id) {
    const quest = isQuestTask(taskById.value.get(id as number));
    ensureMecLayers(quest ? SUPER_QUEST_LAYERS : undefined, quest ? SUPER_QUEST_DROP : undefined);
  }
  try { sessionStorage.setItem(WORKING_KEY, id ? String(id) : ''); } catch {}
  try { id ? localStorage.setItem(WORKING_KEY, String(id)) : localStorage.removeItem(WORKING_KEY); } catch {}
}
/** The marks on screen when a claim ends, by dataset, kept past a reload:
 *  lastLeftId is forgotten on one, and the next claim then kept the last
 *  cell's marks (annkri, report 665). Only these marks are taken away, never
 *  one placed since. */
const LEFT_MARKS_KEY = 'nge_cl_left_marks_v1';
type LeftMarks = Record<string, { task: number; ids: string[] }>;
function readLeftMarks(): LeftMarks { try { return JSON.parse(localStorage.getItem(LEFT_MARKS_KEY) || '{}') || {}; } catch { return {}; } }
function writeLeftMarks(m: LeftMarks) { try { localStorage.setItem(LEFT_MARKS_KEY, JSON.stringify(m)); } catch { /* private window or full */ } }
function localMarkSources(): any[] {
  return ((window as any).viewer?.layerManager?.managedLayers ?? [])
    .filter((ml: any) => !ml.archived && ml.layer?.localAnnotations).map((ml: any) => ml.layer.localAnnotations);
}
function rememberLeftMarks(task: number) {
  try {
    const t = taskById.value.get(task);
    const here = canonicalDataset(currentDatasetTag());
    // Left while on another dataset: what is on screen is not that claim's.
    if (!here || (t?.dataset && canonicalDataset(t.dataset) !== here)) return;
    const ids: string[] = [];
    for (const src of localMarkSources()) for (const a of src) ids.push(String(a.id));
    writeLeftMarks({ ...readLeftMarks(), [here]: { task, ids: ids.slice(0, 5000) } });
  } catch { /* no viewer */ }
}
function forgetLeftMarks() {
  const m = readLeftMarks();
  const here = canonicalDataset(currentDatasetTag());
  if (m[here]) { delete m[here]; writeLeftMarks(m); }
}
/** Take the last claim's marks off the screen (not when this is that claim again). */
function clearRememberedMarks(nextTask: number | null | undefined) {
  const left = readLeftMarks()[canonicalDataset(currentDatasetTag())];
  if (!left || left.task === nextTask) return;
  const gone = new Set(left.ids);
  for (const src of localMarkSources()) {
    try {
      for (const a of [...src]) if (gone.has(String(a.id))) { const ref = src.getReference(a.id); try { src.delete(ref); } finally { ref.dispose(); } }
    } catch (e) { console.warn('[cell library] could not clear the marks left from the last claim:', e); }
  }
}
// The cast shows its cells over the player's view: the claim being worked on
// is saved first and stops being the open one, so a cast cell is never saved
// into it, and Back to my view makes it the open one again.
setCastClaimHooks({
  async leave() {
    const id = workingTaskId;
    if (!(await leaveCurrentWork(null))) return false;
    if (id) setWorkingTask(null);
    return id;
  },
  reopen(id) { setWorkingTask(id); },
});
/** The lab's MEC marks on screen belong to the claim just left (saved with
 *  it): a claim opened without a view of its own starts with none. They
 *  stayed, and counted under the new claim (wolfryder101, report 350: a Super
 *  Quest showed the 56 Checked of the cell before it). */
/** The claim just left was saved with its view; a claim with no view of its
 *  own (MEC has no curated start views) starts from the dataset's own fresh
 *  layers, not the last cell's (st0ck53y, report 373: "MEC managed layers do
 *  not reset when claiming a new cell"). The player's display settings stay. */
function freshLayersForClaim() {
  try {
    const ds = findDatasetBySegName(currentSegLayerName());
    const viewer: any = (window as any).viewer;
    if (!ds?.layers?.length || !viewer?.layerSpecification) { clearLeftMarks(); return; }
    const snap = keepDisplayEnabled() ? snapshotDisplay() : null;
    viewer.layerSpecification.restoreState(ds.layers);
    restoreDisplayAfterLoad(snap);
  } catch (e) {
    console.warn('[cell library] could not start the claim with fresh layers:', e);
    clearLeftMarks();
  }
}
function clearLeftMarks() {
  for (const ml of (window as any).viewer?.layerManager?.managedLayers ?? []) {
    if (ml.archived || !mecKindOfLayer(ml.name)) continue;
    const src = ml.layer?.localAnnotations;
    if (!src) continue;
    try {
      for (const a of [...src]) { const ref = src.getReference(a.id); try { src.delete(ref); } finally { ref.dispose(); } }
    } catch (e) { console.warn('[cell library] could not clear the marks left from the last claim:', e); }
  }
}
/** Save the view to the claim being worked on. False = stay put. */
/** Claims completed or released here: finished, whatever the list says yet. */
const endedClaims = new Set<number>();
async function leaveCurrentWork(nextTaskId: number | null): Promise<boolean> {
  // Nothing marked as the working claim, but one of yours is on screen: that
  // is the work, so it is saved too (annkri: lost a cell opening a help request).
  // Only when it is plainly that one, and never a claim just completed or let
  // go: the list may not have dropped it yet, and the server refuses a save on
  // it, which asked "could not be saved" over nothing (Nseraf, report 339).
  const onScreen = myOpenClaims.value.filter(c => c.taskId != null && !endedClaims.has(c.taskId) && claimInView(c));
  const id = workingTaskId ?? (onScreen.length === 1 ? onScreen[0].taskId : null);
  if (!id || id === nextTaskId) return true;
  const t = taskById.value.get(id as number);
  if (!t || t.assigned_to !== backend.userId || (t.status !== 'assigned' && t.status !== 'in_progress')) return true;
  const link = await mintShortStateLink();
  if (link && await backend.saveWorkingLink(id, link)) return true;
  const row = queue.items.find(i => i.segId === t.segment_id);
  return window.confirm(`Your work on ${row?.index || 'your current cell'} could not be saved. Switch anyway? Its unsaved annotations would be lost.`);
}
// ── Save view: keep this claim's annotations and layers on demand ──────────
// The view is also saved when you switch to another claim, but a reload, a
// dataset switch or opening a link would lose anything unsaved (Ames).
const savingView = ref<number | null>(null);
const savedViewAt = ref<Record<number, number>>({});
/** The MEC claim in view: its lab marks show under its row (MecMarkStatus). */
const showsMecMarks = (cell: CellRow) => canonicalDataset(cell.dataset) === 'pni_mec' && isWorkingClaim(cell) && cell.status !== 'completed';
// Only while its cell is on screen: after a reload with nothing loaded, the
// row said Active and offered Save view, which would have saved the empty
// view over the claim's own (toknow, report 699). ↗ opens it.
const isWorkingClaim = (cell: CellRow) =>
  !!cell.taskId && isMyClaim(cell) && (cell.taskId === workingTaskId || cell.segId === jumpedSegId.value)
  && (onScreenTick.value, claimInView(cell));
/** When a claim's view was last saved, for the My Cells row (toknow, report
 *  282). A save (by Save view, or the save made when you leave a claim) is
 *  what stamps the claim's updated time once it has a saved view. */
function savedAtLabel(cell: CellRow): { text: string; title: string } {
  const t = taskById.value.get(cell.taskId as number);
  if (!t?.working_link || !t.updated_at) return { text: 'Not saved yet', title: 'No view saved for this claim yet. Save view keeps your layers and camera with it.' };
  return { text: `Saved ${relativeTime(t.updated_at)}`, title: `View last saved ${new Date(t.updated_at).toLocaleString()}` };
}

async function saveClaimView(cell: CellRow) {
  if (!cell.taskId || savingView.value) return;
  // Only the cell's own dataset is saved as its view: a save made while
  // another dataset was on screen (during a switch) sent Play there later.
  if (cell.dataset && (canonicalDataset(cell.dataset) !== canonicalDataset(currentDatasetTag()) || (onTrainingCopy() && canonicalDataset(cell.dataset) === 'pinky_nf_v2'))) {
    console.warn('[cell library] not saving claim', cell.taskId, 'view: on', currentDatasetTag(), 'not', cell.dataset);
    return;
  }
  savingView.value = cell.taskId;
  claimError.value = '';
  try {
    const link = await mintShortStateLink();
    if (link && await backend.saveWorkingLink(cell.taskId, link)) {
      setWorkingTask(cell.taskId);
      savedViewAt.value = { ...savedViewAt.value, [cell.taskId]: Date.now() };
      setTimeout(() => { const n = { ...savedViewAt.value }; delete n[cell.taskId!]; savedViewAt.value = n; }, 2500);
    } else {
      claimError.value = 'Could not save this view. Try again in a moment.';
    }
  } catch (e: any) {
    claimError.value = e?.message || 'Could not save this view.';
  } finally {
    savingView.value = null;
  }
}

/** "Save and come back" in the Complete form (Ames 2026-11-13): save the
 *  view, close the form, and say the cell is kept for you. An ordinary claim
 *  has no time limit; a Super Quest is held for 2 months. */
async function saveAndComeBack(cell: CellRow) {
  await saveClaimView(cell);
  if (claimError.value) return;
  completing.value = null;
  const superQuest = questCells.value.some(c => c.segId === cell.segId);
  showStartNote('Your cell is saved', 6500,
    superQuest ? 'It is reserved for you for 2 months from when you claimed it.'
      : 'It is reserved for you until you complete or release it. Come back anytime.',
    'See you soon');
}

/** A claim you arrive on is saved straight away, a few seconds in, so it is
 *  never "Not saved yet" (Ames 2026-11-12: "should it autosave at the
 *  beginning?"). Only a claim with no saved view yet: a saved one keeps its
 *  own until you save again or move on. */
let firstSaveTimer: ReturnType<typeof setTimeout> | null = null;
// Started once the panel is set up: the cell list reads things defined further down.
onMounted(() => watch(() => {
  const c = datasetScopedCells.value.find(x => x.segId === jumpedSegId.value && isMyClaim(x) && x.status !== 'completed');
  return c?.taskId ?? null;
}, (id) => {
  if (firstSaveTimer) { clearTimeout(firstSaveTimer); firstSaveTimer = null; }
  if (id == null) return;
  let tries = 0;
  const firstSave = () => {
    firstSaveTimer = null;
    const c = datasetScopedCells.value.find(x => x.taskId === id && x.segId === jumpedSegId.value);
    if (!c || c.status === 'completed') return;
    if (taskById.value.get(id as number)?.working_link) return;
    // Only a view that shows the cell: the last cell's view, marks and all,
    // was saved as the new claim's (report 665).
    if (!claimInView(c)) { if (++tries < 6) firstSaveTimer = setTimeout(firstSave, 5000); return; }
    void saveClaimView(c);
  };
  firstSaveTimer = setTimeout(firstSave, 5000);
}));
onBeforeUnmount(() => { if (firstSaveTimer) clearTimeout(firstSaveTimer); });

/** Is any of this cell's IDs showing? */
function claimInView(cell: CellRow): boolean {
  // The Tutorial's training copy of the Sandbox never shows a Sandbox claim:
  // its IDs only look like the Sandbox's (Ames 2026-12-08).
  if (onTrainingCopy() && canonicalDataset(cell.dataset) === 'pinky_nf_v2') return false;
  try {
    const shown = new Set<string>();
    for (const id of currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments ?? []) shown.add(String(id));
    const now = cell.taskId ? backend.currentRoots[cell.taskId] : null;
    if ([cell.segId, cell.liveSegId, cell.finalSegId, now].some(id => !!id && shown.has(String(id)))) return true;
    // The cell after edits, as active time knows it: a claim whose cell was
    // cut since was taken for missing, and opening its saved view flew to the
    // soma (toknow, report 699).
    const t = cell.taskId ? taskById.value.get(cell.taskId) : undefined;
    if (t) for (const id of shown) if (backend.isTaskCell(t, id)) return true;
    return false;
  } catch { return true; }
}
/** Ticks every 1.5 s, so "Active" and Save view follow whether the claim is
 *  on screen (claimInView reads the viewer, which Vue does not watch). */
const onScreenTick = ref(0);
const onScreenTimer = setInterval(() => { if (!document.hidden) onScreenTick.value++; }, 1500);
onBeforeUnmount(() => clearInterval(onScreenTimer));

/** Go to one of your claims with its own layers. */
async function switchToClaim(cell: CellRow) {
  // Already working on this claim: its layers are loaded, so just move the
  // camera. Reloading its saved view would drop anything done since the save.
  // (Only if it IS on screen: a cell claimed after a Super Quest was added to
  // the quest's cell, Nseraf 2026-10-30. It replaces it now.)
  // The same with nothing marked as the working claim (a second tab, say): the
  // cell on screen IS the work. Opening its saved view over it threw away
  // everything since that save (toknow, report 325: "All edits and highlight
  // marks lost").
  if (!cell.taskId || ((cell.taskId === workingTaskId || !workingTaskId) && claimInView(cell))) {
    if (cell.taskId && !workingTaskId) setWorkingTask(cell.taskId);
    return jumpToCell(cell.segId, cell.nucCoords || cell.somaCoords, cell.nucleusId, true, cell.liveSegId);
  }
  // A quest on screen is saved and its layers put away BEFORE the claim's
  // view is saved or opened, so they never end up in the claim (annkri #145).
  document.dispatchEvent(new CustomEvent('nge:leaving-for-cell', { detail: { segId: cell.segId } }));
  const leftId = leftClaimId();
  if (!(await leaveCurrentWork(cell.taskId))) return;
  const t = taskById.value.get(cell.taskId as number);
  // A saved view of another dataset is not this cell's: it took Play on the
  // Sandbox to Retina (Ames 2026-11-13: "when I click Play Sandbox Practice it
  // takes me to retina"). It is passed over and the cell opened instead, as is
  // a saved view already found not to show the claim.
  const saved = t?.working_link && !isBadClaimView(cell.taskId, t.working_link) && await viewIsOnDataset(t.working_link, cell.dataset) ? t.working_link : null;
  const fromStart = !saved;
  const openedClaim = openStartLink(saved || cell.startLink);
  if (openedClaim && fromStart) openLight(cell.taskId ?? undefined, cell);
  // A saved view with the five empty annotation layers (a claim from before
  // Highlight) opens with Highlight too, as the player chose (Ames 2026-11-12).
  else if (openedClaim && isRetinaCell(cell) && !cell.quest && !retinaAnnotationLayersByDefault()) startRetinaClaimLight(cell.segId, true);
  if (!openedClaim) {
    if (leftId && leftId !== cell.taskId) freshLayersForClaim();
    else if (!leftId) clearRememberedMarks(cell.taskId);
    jumpToCell(cell.segId, cell.nucCoords || cell.somaCoords, cell.nucleusId, false, cell.liveSegId);
  }
  else { void backend.anchorClaimAt(cell.taskId).catch(() => null); void freshenClaimView(cell.taskId, backend); }
  jumpedSegId.value = cell.segId;
  setWorkingTask(cell.taskId);
  if (openedClaim && !fromStart) void checkSavedViewShowsClaim(cell);
}

/** A claim's saved view that does not show the claim: Play landed on an empty
 *  screen (Ames 2026-11-14, an MEC claim whose view was saved Nov 13, before
 *  views of another dataset stopped being saved). Once the view has had time
 *  to load: on another dataset, go back to the claim's own; with the claim not
 *  showing, add it and fly to its soma. The view's layers stay as they are. */
async function checkSavedViewShowsClaim(cell: CellRow) {
  const stillHere = () => jumpedSegId.value === cell.segId && workingTaskId === cell.taskId;
  for (let i = 0; i < 16; i++) {
    await new Promise(r => setTimeout(r, 500));
    if (!stillHere()) return;
    if (currentSegLayer()?.layer && claimInView(cell)) return;
  }
  if (!stillHere()) return;
  // The cell's later IDs may not be known yet in this visit: ask the server
  // before deciding the view does not show it (report 699).
  try { await backend.refreshLaterRoots(); } catch { /* lookup failed */ }
  if (!stillHere() || (currentSegLayer()?.layer && claimInView(cell))) return;
  const here = canonicalDataset(currentSegLayerName());
  // A view saved on the Tutorial's training copy is not the Sandbox either.
  const wrongDataset = (onTrainingCopy() && canonicalDataset(cell.dataset) === 'pinky_nf_v2')
    || (!!cell.dataset && !!here && here !== canonicalDataset(cell.dataset)
    && DATASETS.some(ds => canonicalDataset(segLayerName(ds)) === here));
  console.warn('[cell-library] the saved view of claim', cell.taskId, wrongDataset ? `is of ${here}` : 'does not show it', '- opening the cell');
  const link = taskById.value.get(cell.taskId as number)?.working_link;
  if (wrongDataset) {
    // Not this view again: the switch reloads the page, and the claim opens
    // there from its soma. Its next save replaces the view.
    if (link) rememberBadClaimView(cell.taskId, link);
    if (play.on === 'cells') askEnter('cells');
    rememberAfterSwitch(undefined, 'available');
    await ensureDataset(cell.dataset);
    return;
  }
  jumpToCell(cell.segId, cell.nucCoords || cell.somaCoords, cell.nucleusId, true, cell.liveSegId);
}

/** Saved views found not to show their claim, by task, in this browser.
 *  Only the exact link: a new save of the claim is opened as usual. */
const BAD_VIEWS_KEY = 'nge_bad_claim_views';
function badClaimViews(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(BAD_VIEWS_KEY) || '{}') || {}; } catch { return {}; }
}
function isBadClaimView(taskId: number | null | undefined, link: string): boolean {
  return taskId != null && badClaimViews()[String(taskId)] === link;
}
function rememberBadClaimView(taskId: number | null | undefined, link: string) {
  if (taskId == null) return;
  try { localStorage.setItem(BAD_VIEWS_KEY, JSON.stringify({ ...badClaimViews(), [String(taskId)]: link })); } catch { /* private window */ }
}


/** Does a saved view show this dataset? True when it cannot be told (the
 *  view is opened as before) or the claim has no dataset. */
async function viewIsOnDataset(link: string, dataset: string | undefined): Promise<boolean> {
  if (!dataset) return true;
  // A slow state server never holds the cell up: past 4 s the view opens as before.
  const state = await Promise.race([readStateLink(link), new Promise<null>(res => setTimeout(() => res(null), 4000))]);
  const table = state ? stateSegTable(state) : '';
  if (!table) return true;
  const same = canonicalDataset(table) === canonicalDataset(dataset);
  if (!same) console.warn('[cell library] saved view is on', table, 'not', dataset, ': opening the cell instead');
  return same;
}

// ── Actions ──────────────────────────────────────────────────────────
/** A jump replaces what is on screen with the target cell, so first save
 *  the claim being worked on (its extra segments and annotations) and stop
 *  treating it as loaded: its ↗ then brings the saved view back.
 *  keep = the target IS the claim being worked on, nothing is cleared.
 *  ok false = the save failed and the user chose to stay. */
async function prepareJump(segId: string): Promise<{ ok: boolean; keep: boolean }> {
  // Settings: jumps add to the view, so nothing is cleared or left behind.
  if (jumpAddsToView()) return { ok: true, keep: true };
  const t = workingTaskId ? taskById.value.get(workingTaskId as number) : null;
  if (t && String(t.segment_id) === segId) return { ok: true, keep: true };
  // As in switchToClaim: the quest goes before the working claim is saved.
  document.dispatchEvent(new CustomEvent('nge:leaving-for-cell', { detail: { segId } }));
  const onScreen = myOpenClaims.value.filter(c => c.taskId != null && !endedClaims.has(c.taskId) && claimInView(c));
  const leaving = workingTaskId ?? (onScreen.length === 1 ? onScreen[0].taskId as number : null);
  if (!(await leaveCurrentWork(null))) return { ok: false, keep: false };
  setWorkingTask(null);
  // The claim's marks were saved with its view, and go with it: they stayed
  // on screen over the next cell, and into the next claim (toknow, reports
  // 713 and 714). Its ↗ brings them back.
  if (leaving) { rememberLeftMarks(leaving); clearRememberedMarks(null); }
  return { ok: true, keep: false };
}
/** keep: add the cell to the view instead of replacing it (your own working claim). */
/** showSeg: the cell's current ID after edits. The row is still known by
 *  segId (its listed ID), so "viewing" and the slim view keep working. */
function jumpToCell(segId: string, coords: string, nucleusId?: string | null, keep = false, showSeg?: string | null) {
  const pos = parseCoords(coords);
  history.jumpToCell(showSeg || segId, pos[0] || pos[1] || pos[2] ? pos : undefined, { keep });
  if (!showSeg && (pos[0] || pos[1] || pos[2])) void settleClaimAfterJump(segId, pos);
  jumpedSegId.value = segId;
  // MEC: the nucleus is its own segment; show it too so the soma isn't hollow.
  if (nucleusId && nucleusId !== segId) setTimeout(() => {
    try { currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments?.add(Uint64.parseString(nucleusId)); } catch { /* layer not ready */ }
  }, 400);
}

/** One of my claims was opened by its listed ID because its current ID was
 *  not known (splits left several pieces). The viewer is now on its nucleus:
 *  read what is there, and if the cell has a newer ID, show that instead. */
async function settleClaimAfterJump(segId: string, pos: [number, number, number]) {
  const cell = cells.value.find(c => c.segId === segId);
  if (!cell?.taskId || !isMyClaim(cell) || cell.status === 'completed') return;
  const root = await backend.anchorClaimAt(cell.taskId, pos).catch(() => null);
  if (!root || root === segId || jumpedSegId.value !== segId) return;
  try {
    const visible = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    if (!visible) return;
    visible.delete(Uint64.parseString(segId));
    visible.add(Uint64.parseString(root));
  } catch { /* layer went away */ }
}

function parseCoords(s: string): [number, number, number] {
  if (!s) return [0, 0, 0];
  const parts = s.split(',').map(p => parseInt(p.trim(), 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

/** Cells being claimed right now: their Claim buttons show a spinner. */
const claiming = reactive(new Set<string>());
async function claimCell(cell: typeof cells.value[0]) {
  const key = cellKey(cell);
  if (claiming.has(key)) return;
  claiming.add(key);
  try { await claimCellNow(cell); } finally { claiming.delete(key); }
}

async function claimCellNow(cell: typeof cells.value[0]) {
  if (!isLoggedIn.value) return;
  claimError.value = '';
  // The limit is per dataset (10 on Retina, 8 elsewhere). An interneuron
  // quest has its own: one at a time, which the server checks.
  const held = cell.quest ? [] : heldHere(await backend.loadMyActiveClaims());
  if (held.length >= backend.claimLimitFor()) { pendingClaim = cell; showClaimLimit(held); return; }
  // Derive claim point: use cell's existing claim point, parse nucCoords, or use viewer position
  let point: ClaimPoint;
  if (cell.claimPoint) {
    point = cell.claimPoint;
  } else if (cell.nucCoords) {
    const parsed = parseCoords(cell.nucCoords);
    point = parsed[0] || parsed[1] || parsed[2] ? parsed : getViewerPos();
  } else {
    point = getViewerPos();
  }
  const result = cell.taskId
    ? { ok: await backend.claimTask(cell.taskId), reason: backend.error }
    : await backend.claimCell(point, cell.segId);
  if (!result.ok && /max \d+ claims/i.test(result.reason || '')) {
    pendingClaim = cell;
    showClaimLimit(await backend.loadMyActiveClaims());
    return;
  }
  if (!result.ok) {
    // The server's words for a second quest (supabase-interneuron-quests.sql), in the game's.
    claimError.value = /already hold an interneuron quest/i.test(result.reason || '')
      ? 'You already hold a Super Quest. Finish or release it first.'
      : result.reason || 'Claim failed';
    if (claimErrorTimer) clearTimeout(claimErrorTimer);
    claimErrorTimer = setTimeout(() => { claimError.value = ''; }, 5000);
    return;
  }
  // Write claim to Google Sheet (best-effort). A quest added by root ID has no row there.
  if (inSheet(cell)) syncCellToSheet('claim', cell.segId, undefined, cell.dataset).catch(showSheetError);
  await backend.loadTasks();
  // Open the cell's curated starting view (sheet "Start link", column E), so
  // the claimer lands with its Soma / True End / Can't Fix / Hits Edge / Notes
  // layers (Amy 2026-09-28). Save the claim you were on first.
  const claimed = backend.tasks.find(t => t.segment_id === cell.segId && t.assigned_to === backend.userId
    && (t.status === 'assigned' || t.status === 'in_progress'));
  const leftId = leftClaimId();
  if (await leaveCurrentWork(claimed?.id ?? null)) {
    // A quest, or a Hunt candidate, has no start view: go to the cell (a candidate's soma, the cell meant:
    // Ames 2026-10-28, report 279).
    // A cell with no start view (MEC) is opened too when you were on another
    // claim, so the new claim is on screen and not the last one (report 373),
    // and after a reload, which forgets that claim (report 665). Already
    // looking at the cell: stay there.
    const leftOther = !!leftId && leftId !== claimed?.id;
    const opened = openStartLink(cell.startLink);
    if (opened) { openLight(claimed?.id, cell); jumpedSegId.value = cell.segId; if (claimed) void freshenClaimView(claimed.id, backend); }
    if (!opened) clearRememberedMarks(claimed?.id);
    if (!opened && (cell.quest || ((isHuntCandidate(cell) || leftOther || !claimInView(cell)) && (cell.nucCoords || cell.somaCoords)))) {
      if (leftOther) freshLayersForClaim();
      jumpToCell(cell.segId, cell.nucCoords || cell.somaCoords, cell.nucleusId, false, cell.liveSegId);
    }
    if (claimed) setWorkingTask(claimed.id);
  }
  // Give the claim its soma anchor as soon as that part of the volume loads.
  if (claimed) void backend.anchorClaimAt(claimed.id).catch(() => null);
  // Claimed: show it in My Cells, its row open and in view (Ames 2026-11-09).
  // Quests stay in their own tab.
  if (claimed && !cell.quest) void showInMyCells(cell);
}
async function showInMyCells(cell: CellRow) {
  if (!jumpedSegId.value) jumpedSegId.value = cell.segId;
  filter.value = 'mine';
  const key = cellKey(cell);
  for (let i = 0; i < 20; i++) {
    await nextTick();
    // after the tab's own scroll to the top
    await new Promise(r => setTimeout(r, 150));
    const el = document.querySelector(`.nge-cl-panel .nge-cl-row[data-cell-key="${CSS.escape(key)}"]`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  }
}

// ── Claim limit: name every claim you hold, in any dataset, with Release ──
const claimLimit = ref<ProofreadingTask[] | null>(null);
/** The cell you tried to claim when the limit stopped you. Releasing a claim
 *  from the list claims it straight away, so the list collapsing under the
 *  mouse can't turn your next click into a claim on the wrong row. */
let pendingClaim: CellRow | null = null;
function dismissClaimLimit() { claimLimit.value = null; pendingClaim = null; }
function showClaimLimit(held: ProofreadingTask[]) {
  claimLimit.value = held.length ? held : null;
  if (!held.length) claimError.value = `Max ${backend.claimLimitFor()} claims reached`;
}
/** Your active claims in the dataset on screen (the limit is per dataset). */
function heldHere(held: ProofreadingTask[]): ProofreadingTask[] {
  const here = canonicalDataset(getCurrentDatasetName());
  return held.filter(t => canonicalDataset((t as any).dataset) === here && !isQuestTask(t));
}
/** An interneuron quest added by root ID is in no sheet: nothing is written there for it. */
/** Neither is a Race the Lab cell ("missing from the source sheet", Nseraf, report 659). */
const inSheet = (cell: { quest?: boolean; index?: string; questCategory?: string }) => cell.questCategory !== RACE_NAME && (!cell.quest || !!cell.index);

// ── Batch claim (Amy 2026-09-30): fill your claims in one click ─────────
// Claims the next available cells from the list, top down, up to your limit
// (10 on Retina). Each needs its own point: the sheet's soma coordinates.
const batchClaiming = ref<{ done: number; total: number } | null>(null);
const batchRoom = computed(() => Math.max(0, backend.claimLimitFor() - backend.myActiveClaimCount()));
/** A cell Claim N can take: available, with a point to claim it at. */
function claimable(c: CellRow): boolean {
  if (c.status !== 'pending' || !c.segId || c.quest) return false;
  const p = c.claimPoint ?? parseCoords(c.somaCoords || c.nucCoords);
  return !!(p[0] || p[1] || p[2]);
}
// Searching for one cell and pressing Claim N takes that cell AND the ones
// after it in the Available list (Krzysztof 2026-10-09: "search for a specific
// cell ... and claim that cell and the next n cells"). A search that finds
// one cell used to leave only that one to claim. A search that finds several
// (a cell type, say) still claims from the matches, as before.
const batchStart = computed<CellRow | null>(() => {
  if (filter.value !== 'available' || !search.value.trim()) return null;
  const found = filteredCells.value.filter(claimable);
  return found.length === 1 ? found[0] : null;
});
const batchCandidates = computed<CellRow[]>(() => {
  const start = batchStart.value;
  if (!start) return filteredCells.value.filter(claimable);
  const all = datasetScopedCells.value.filter(c => c.status === 'pending');
  const i = all.indexOf(start);
  return (i < 0 ? [start] : all.slice(i)).filter(claimable);
});
const batchStartName = computed(() => {
  const c = batchStart.value;
  return c ? (c.index || '…' + c.segId.slice(-6)) : '';
});
// "Claim this + next 9": the searched cell and as many after it as the
// player has room for (fewer when they already hold some, or the list ends).
const batchFromLabel = computed(() => {
  const n = Math.min(batchRoom.value, batchCandidates.value.length);
  return n > 1 ? `Claim this + next ${n - 1}` : 'Claim this';
});
async function batchClaim() {
  if (!isLoggedIn.value || batchClaiming.value) return;
  const room = heldHere(await backend.loadMyActiveClaims());
  const n = backend.claimLimitFor() - room.length;
  if (n <= 0) { showClaimLimit(room); return; }
  // A paged list reads the cells to claim first: the ones after a searched
  // cell, or more of Available when the loaded part has too few.
  if (backend.tasksPaged) {
    const start = batchStart.value;
    const startTask = start?.taskId != null ? taskById.value.get(start.taskId as number) : undefined;
    if (startTask) await backend.loadAvailableAfter(startTask, n);
    else if (!search.value.trim()) {
      for (let i = 0; i < 5 && batchCandidates.value.length < n && !backend.taskPages.available.done; i++) await backend.loadMoreTasks('available');
    }
  }
  // A cell someone else took a moment ago (or one held under a second row of
  // the same cell) is skipped and the next one tried, so Claim 10 still fills
  // all 10. Nseraf 2026-11-12: one taken cell left "Claimed 9 of 10. This cell
  // is already claimed", which read as if nothing had been claimed.
  const pool = batchCandidates.value.slice(0, n + 10);
  if (!pool.length) { claimError.value = 'No available cells with a starting point to claim.'; return; }
  const want = Math.min(n, pool.length);
  batchClaiming.value = { done: 0, total: want };
  let ok = 0, taken = 0, lastError = '';
  for (const c of pool) {
    if (ok >= want) break;
    const point = (c.claimPoint ?? parseCoords(c.somaCoords || c.nucCoords)) as ClaimPoint;
    const r = c.taskId ? { ok: await backend.claimTask(c.taskId), reason: backend.error } : await backend.claimCell(point, c.segId);
    if (r.ok) {
      ok++;
      syncCellToSheet('claim', c.segId, undefined, c.dataset).catch(showSheetError);
      batchClaiming.value = { done: ok, total: want };
    } else {
      lastError = r.reason || 'Claim failed';
      if (/max \d+ claims/i.test(lastError)) break;
      if (/already (claimed|completed)|claimed by another/i.test(lastError)) taken++;
    }
  }
  batchClaiming.value = null;
  await backend.loadTasks();
  filter.value = 'mine';
  if (ok < want) {
    claimError.value = ok
      ? `Claimed ${ok} ${ok === 1 ? 'cell' : 'cells'}, all in My Cells. ${want - ok} more could not be claimed: ${lastError}`
      : `No cells were claimed: ${lastError}`;
  }
  if (taken) console.info(`[cells] Claim ${n}: skipped ${taken} taken ${taken === 1 ? 'cell' : 'cells'}`);
}
// A tab opens at its top. The cell tabs (Available, Mine, ...) share one list
// element, so it kept the scroll position of the tab before: after "Claim 10"
// from far down Available, My Cells opened at its bottom, away from the new
// cells at the top (Annkri 2026-10-08).
watch(filter, async () => {
  await nextTick();
  document.querySelectorAll<HTMLElement>('.nge-cl-list').forEach(el => { el.scrollTop = 0; });
});
function heldLabel(t: ProofreadingTask): string {
  const row = queue.items.find(i => i.segId === t.segment_id);
  const name = row?.index || (t.segment_id ? '…' + t.segment_id.slice(-6) : 'a point claim');
  return `${name} on ${datasetDisplayName((t as any).dataset)}`;
}
async function releaseHeld(t: ProofreadingTask) {
  const key = String(t.id);
  if (releasing.has(key)) return;
  releasing.add(key);
  let ok = false;
  try { ok = await backend.releaseTaskById(t.id); } finally { releasing.delete(key); }
  if (ok) endedClaims.add(t.id);
  if (ok && workingTaskId === t.id) setWorkingTask(null);
  if (!ok) { claimError.value = backend.error || 'Could not release this claim.'; return; }
  const held = heldHere(await backend.loadMyActiveClaims());
  if (held.length >= backend.claimLimitFor()) { claimLimit.value = held; return; }
  claimLimit.value = null;
  const next = pendingClaim;
  pendingClaim = null;
  if (next) await claimCell(next);
}

/** Load a viewer link's state into this viewer. Only its "#!" state part is
 *  used (the host may be Spelunker), so the page never navigates away. */
function openStartLink(link?: string): boolean {
  if (!link) return false;
  try {
    const hash = new URL(link).hash;
    if (!hash.startsWith('#!')) return false;
    // Keep your own opacity, layout and so on over the cell view's (Settings).
    const snap = keepDisplayEnabled() ? snapshotDisplay() : null;
    window.location.hash = hash;
    restoreDisplayAfterLoad(snap);
    return true;
  } catch { return false; }
}

/** Get current viewer position as a ClaimPoint. */
function getViewerPos(): ClaimPoint {
  try {
    const viewer = (window as any)['viewer'];
    const pos = viewer?.navigationState?.position?.value;
    if (pos && pos.length >= 3) return [Math.round(pos[0]), Math.round(pos[1]), Math.round(pos[2])];
  } catch {}
  return [0, 0, 0];
}

// ── Complete: link + crosshairs-in-cell, then write (Amy 2026-09-28) ──────
type CellRow = typeof cells.value[0];
const completing = ref<{
  key: string; link: string; notes: string; status: string; minting: boolean;
  checking: boolean; ok: boolean; message: string; submitting: boolean;
  check: CrosshairCell | null;
  /** The cell's type, saved with the completion (Nseraf 2026-10-19): a pick
   *  from the list, or typed. Optional. `typeKnown` is the type the cell
   *  already had, so an unchanged type is not written again. */
  cellType: string; cellTypeCustom: string; typeKnown: string; typeAnnotationId?: number; typeNote: string;
  /** The lab's AI has a type for this cell: it stands, and nothing is saved,
   *  unless the player says it is wrong (Ames 2026-10-19). */
  correcting: boolean;
} | null>(null);

function cellKey(cell: CellRow): string { return String(cell.taskId ?? cell.segId); }

// "Mark as Proofread" elsewhere hands a claimed cell to this form. Match the
// segment you were on to one of your claims; after edits it may be a new root,
// so with several claims and no match, ask which one you finished.
const chooseClaim = ref(false);

function shortId(id: string) { return id.length > 10 ? '…' + id.slice(-6) : id; }
function linkLooksValid(link: string) { return /^https:\/\/[^\s"'<>]+$/i.test((link || '').trim()); }

// ── How the cell ended (Nseraf 2026-09-30) ─────────────────────────────────
// Retina's sheet has four endings and the form could only write "Complete".
// The proofreader picks one, every time: the last pick used to be offered
// again, and went in by mistake (toknow, report 237). A dataset with one
// ending shows no choice.
/** True when this cell's dataset asks for an ending and none is picked yet. */
/** Why Mark complete can't be pressed yet, or '' when it can. */
const triedWithoutEnding = ref(false);
const notesOpen = ref(false);
/** The notes box takes the cursor when it opens. */
const vFocusNew = { mounted: (el: HTMLElement) => { if (!(el as HTMLTextAreaElement).value) el.focus(); } };
/** The note under the buttons: the ending is asked for only once Complete was pressed without one. */
function completeWhy(cell: CellRow): string {
  const why = completeBlocked(cell);
  return why === 'Pick how the cell ended first (How did it end?).' && !triedWithoutEnding.value ? '' : why;
}
function completeBlocked(cell: CellRow): string {
  const c = completing.value;
  if (!c) return '';
  if (c.submitting || c.checking) return 'Working on it…';
  if (statusMissing(cell)) return 'Pick how the cell ended first (How did it end?).';
  if (!c.ok) return 'Move the crosshairs inside the finished cell, then press Check again.';
  if (!linkLooksValid(c.link)) return 'Add a link to your finished cell: press Use my current view.';
  return '';
}
const statusMissing = (cell: CellRow) => completeStatusesFor(cell.dataset).length > 0 && !completing.value?.status;

/** The type list, when the cell is on the dataset on screen and that
 *  dataset's types may be written here (as in the Cell Profile). */
function cellTypesFor(cell: CellRow): string[] {
  // A row of the cell list on screen carries no dataset of its own (''):
  // it is this dataset's. Only a cell of another dataset is left without the
  // picker. It was hidden for every list row, so a type could be set in the
  // Cell Profile but not on Complete (Nseraf, report 355).
  if (cell.dataset && canonicalDataset(cell.dataset) !== currentDatasetTag()) return [];
  if (getDatasetCaveConfig(currentSegLayerName()).cellTypeReadOnly) return [];
  return currentCellTypes();
}
const typeTitle = (t: string) => explainCellType(t).join(String.fromCharCode(10)) || undefined;
/** The AI tag's hover text: what it is, and the code spelled out. */
const aiTypeTitle = (t: string) => ["The type the lab's AI predicts for this cell, from the cell sheet.", ...explainCellType(t)].join(String.fromCharCode(10));

/** Fill the type in with what the cell already has, once its ID is known. */
async function prefillCellType(root: string) {
  const c = completing.value;
  const server = activeCaveServer();
  if (!c || !root || !server) return;
  const st = await getCellStatus(server, root).catch(() => null);
  if (completing.value !== c || !st) return;
  c.typeAnnotationId = st.cellTypeAnnotationId;
  c.typeKnown = st.cellType || '';
  if (!c.cellType && !c.cellTypeCustom && c.typeKnown) {
    if (currentCellTypes().includes(c.typeKnown)) c.cellType = c.typeKnown; else c.cellTypeCustom = c.typeKnown;
  }
}

/** The claim on screen now: its row opens the Complete form when clicked
 *  (Ames 2026-11-07). */
function isCurrentClaim(cell: CellRow): boolean {
  return isMyClaim(cell) && cell.status !== 'completed' && cell.segId === jumpedSegId.value;
}
function onRowClick(cell: CellRow, e: MouseEvent) {
  if (!isCurrentClaim(cell)) return;
  // The slim bar is one cell: a click anywhere on it, name too, opens or folds Complete (Ames 2026-11-12).
  if ((e.target as HTMLElement).closest(slim.value ? 'button, input, textarea, a, select' : 'button, input, textarea, a, select, .nge-cl-row-name')) return;
  if (completing.value?.key === cellKey(cell)) completing.value = null; else openComplete(cell);
}
/** With the Complete form open, its cell's row goes to the top of the list
 *  and stays there as a header (sticky), so the form below has the whole
 *  list to show in and is never cut off at the bottom (Ames 2026-11-07). */
const cellListEl = ref<HTMLElement | null>(null);
function scrollCompleteRowToTop(key: string) {
  void nextTick(() => {
    const list = cellListEl.value;
    if (!list || slim.value) return;
    const row = Array.from(list.querySelectorAll<HTMLElement>('.nge-cl-row')).find(r => r.dataset.cellKey === key);
    if (!row) return;
    const top = list.scrollTop + row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTo({ top, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}
function openComplete(cell: CellRow) {
  scrollCompleteRowToTop(cellKey(cell));
  chooseClaim.value = false;
  triedWithoutEnding.value = false;
  notesOpen.value = false;
  // No ending picked to start with: the last one carried over, and a player
  // who forgot to change it sent the wrong one (toknow, report 237).
  completing.value = { key: cellKey(cell), link: '', notes: '', status: '', minting: false, checking: false, ok: false, message: '', submitting: false, check: null,
    cellType: '', cellTypeCustom: '', typeKnown: '', typeNote: '', correcting: false };
  void runCrosshairCheck(cell).then(() => {
    const root = completing.value?.check?.root;
    if (root && cellTypesFor(cell).length) void prefillCellType(root);
  });
  void useCurrentViewLink();  // prefilled with the current view; editable (Amy 2026-09-28)
}

/** The link the Complete form made by itself when it opened. If it is still
 *  the one in the field when the cell is submitted, a fresh one is made then:
 *  highlights and points added while the form was open were missing from the
 *  Final Link in the sheet (2026-10-08). A link the player pasted is kept. */
let autoCompleteLink = '';
async function useCurrentViewLink() {
  const c = completing.value;
  if (!c) return;
  c.minting = true;
  const short = await mintShortStateLink();
  c.minting = false;
  if (short) { c.link = short; autoCompleteLink = short; }
  else c.message = 'Could not make a link of this view (sign in, or paste one).';
}

function isVisibleRoot(root: string): boolean {
  try {
    const vs = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    return !!vs?.has(Uint64.parseString(root));
  } catch { return false; }
}

/** The crosshairs must sit inside THIS cell. With a stored supervoxel we know
 *  the cell's current root exactly; otherwise accept its sheet or final id,
 *  or the cell you are viewing (it is recorded as the final segment). */
async function runCrosshairCheck(cell: CellRow) {
  const c = completing.value;
  if (!c) return;
  c.checking = true; c.ok = false; c.message = '';
  const at = await cellAtCrosshair();
  c.check = at;
  if (!at.root) {
    c.message = at.problem || 'Could not check the crosshairs.';
  } else {
    const expected = cell.svId ? await getRootFromSupervoxel(String(cell.svId)) : null;
    // MEC: crosshairs in the nucleus (its own segment there) mean this cell.
    // Record the cell around it, at its current root (Ames 2026-09-29).
    if (cell.nucleusId && at.root === cell.nucleusId) {
      const cellRoot = expected || cell.segId;
      c.check = { ...at, root: cellRoot };
      c.ok = true;
      c.message = `The crosshairs are in this cell's nucleus. The cell around it (${shortId(cellRoot)}) is recorded as the Final SegID.`;
      c.checking = false;
      return;
    }
    const known = [expected, cell.segId, cell.finalSegId].filter(Boolean) as string[];
    // Edits give the cell a new root id; its edit history still leads back to
    // the claim's Start SegID, so ask CAVE (Amy 2026-09-28).
    let lineage = known.includes(at.root) ? at.root : await ancestorAmong(at.root, known);
    // Asked the other way: what the claimed cell became. Ames could not
    // complete a Sandbox cell with the crosshairs in its own soma
    // (2026-11-10): the history read back from the new id did not reach
    // the claim, so read it forward from the claim too.
    if (lineage === null) {
      for (const k of known) {
        const ends = await latestDescendants(k);
        if (ends?.includes(at.root)) { lineage = k; break; }
      }
    }
    if (lineage) {
      c.ok = true;
      c.message = lineage === at.root
        ? `The crosshairs are inside this cell (${shortId(at.root)}).`
        : `The crosshairs are inside this cell. It has been edited since the claim, so its ID is now ${shortId(at.root)}; that is recorded as the Final SegID.`;
    } else if (lineage === undefined && (isVisibleRoot(at.root) || known.some(isVisibleRoot))) {
      // Could not reach the edit history (a test site, a server hiccup):
      // the cell Pyr took the player to is on screen, so accept it.
      // Could not reach the edit history: accept the cell on screen.
      c.ok = true;
      c.message = `The crosshairs are inside ${shortId(at.root)}, the cell on screen. It is recorded as the Final SegID.`;
    } else {
      c.message = `The crosshairs are inside ${shortId(at.root)}, which is not this cell and did not come from it. Move them into the cell and check again.`;
    }
  }
  c.checking = false;
}

async function submitComplete(cell: CellRow) {
  const c = completing.value;
  if (c && statusMissing(cell)) {
    // Said where the choice is: the line below the buttons was cut off at the
    // bottom of the box, so Mark complete looked dead (report 658).
    triedWithoutEnding.value = true;
    void nextTick(() => document.querySelector('.nge-cl-complete-statuses')?.scrollIntoView({ block: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    return;
  }
  if (!c || !linkLooksValid(c.link)) return;
  c.submitting = true;
  try {
    // The crosshairs may have moved since the check: check once more.
    await runCrosshairCheck(cell);
    if (!c.ok || !c.check?.root) return;
    if (c.link.trim() === autoCompleteLink) {
      const fresh = await mintShortStateLink().catch(() => null);
      if (fresh) { c.link = fresh; autoCompleteLink = fresh; }
    }
    // The type first: if it cannot be saved the form stays open and says why,
    // and nothing is completed yet.
    c.typeNote = '';
    // With an AI type, only a correction is saved: the AI's own guess is not
    // written as the player's.
    const type = cell.aiType && !c.correcting ? '' : (c.cellTypeCustom.trim() || c.cellType).trim().slice(0, 120);
    const server = activeCaveServer();
    if (type && type !== c.typeKnown && cellTypesFor(cell).length) {
      if (!server) { c.typeNote = 'The cell type could not be saved: no CAVE server for this dataset.'; return; }
      const saved = await saveCellType(server, c.check.root, type, c.typeAnnotationId, true, c.check.position as [number, number, number]);
      if (!saved) {
        c.typeNote = `The cell type was not saved${getLastCellTypeProblem() ? ': ' + getLastCellTypeProblem() : ''}. Press Mark complete to try again, or clear the type.`;
        return;
      }
      c.typeKnown = type;
      document.dispatchEvent(new CustomEvent('nge:seg-status-changed', { detail: { segId: c.check.root } }));
    }
    const claimsBefore = myOpenClaims.value;
    // Sandbox cells the Cell match HUD scores (Ames 2026-11-12): the review is
    // asked for now, while the cell is still the player's open claim, and
    // shown once it is complete, before any next cell.
    const review = cell.taskId && hasReview(cell.taskId) ? startReview(cell.taskId) : null;
    await completeCell(cell, {
      finalSegId: c.check.root,
      coords: c.check.position.join(', '),
      link: c.link.trim(),
      notes: c.notes.trim(),
      status: c.status || undefined,
      // The player's type, to the sheet's "CitSci Suggested Type" (Celia).
      cellType: type || undefined,
    });
    completing.value = null;
    if (review && cell.taskId && await showReview(cell.taskId, review, !!play.on) === 'stay') return;
    // Straight on to your next claim. With none left, the next cell is
    // claimed and you are taken there: the cell you land on is yours (Ames
    // 2026-11-09: "it should just take you there").
    // Playing in sets: the finished cell counts toward the set, and the last
    // one ends it with no new claim (Annkri 2026-12-18).
    const inSet = setsHere.value && cell.taskId != null && !!playSetRec.value?.ids.includes(cell.taskId as number);
    if (inSet) markSetDone(cell.taskId as number);
    const p = inSet ? countSet() : null;
    if (p && !p.left) finishSet(p.total);
    else if (await nextClaimAfter(cell, claimsBefore)) showStartNote(p ? `${p.done} of ${p.total} done. Your next cell` : 'Your next cell');
    // Only Play claims a new cell for you (annkri, report 652; Ames
    // 2026-11-30 "ok"): Mark complete outside Play leaves you with no claim,
    // for a break or another dataset.
    else if (!play.on) { if (slim.value) { slimSeg.value = null; slimEmpty.value = true; } }
    // Sets turned on mid game: the cell in hand was the last one, so a set starts.
    else if (setsHere.value) await playNextSet();
    else {
      await claimNewCell();
      if (myOpenClaims.value.length) showStartNote('Your new cell');
      else if (slim.value) { slimSeg.value = null; slimEmpty.value = true; }
    }
  } catch (e: any) {
    c.message = e?.message || 'Could not complete this cell.';
    c.ok = false;
  } finally {
    if (completing.value) completing.value.submitting = false;
  }
}

async function completeCell(cell: CellRow, done: { finalSegId: string; coords: string; link: string; notes?: string; status?: string; cellType?: string }) {
  if (!isLoggedIn.value || !cell.taskId) return;
  // CAVE and the claim are independent, so write them at the same time (the
  // Complete button used to wait for one, then the other). The sheet waits for
  // the claim: the server only syncs a completed claim.
  // Can't Complete: the claim ends, it counts as the player's completed cell
  // and the sheet says so, but the cell is not marked proofread in CAVE
  // (sheet_sync.ts marksProofread).
  const proofread = marksProofread(done.status);
  const cavePromise = proofread ? writeCaveCompletion(cell, done) : Promise.resolve(true);
  // The view it was finished in stays with the claim, for anyone jumping to
  // the completed cell (report 308). The server only takes it on an open claim.
  if (done.link) await backend.saveWorkingLink(cell.taskId, done.link).catch(() => false);
  // Axon complete is recorded as such, so it is counted as an axon
  // (ew_cell_completions.kind) and still as a completed cell (Ames 2026-11-14).
  await backend.completeTask(cell.taskId, done.finalSegId, done.coords, done.status === AXON_COMPLETE ? 'axon' : undefined);
  endedClaims.add(cell.taskId);
  if (workingTaskId === cell.taskId) setWorkingTask(null);
  // The list's "axon complete" label at once, before the log catches up.
  { const next = new Set(myAxonTasks.value); if (done.status === AXON_COMPLETE) next.add(cell.taskId); else next.delete(cell.taskId); myAxonTasks.value = next; }
  // Axon complete: labelled as such, not marked proofread (lightbulb_service).
  if (done.status === AXON_COMPLETE) {
    const nums = (done.coords || '').split(/[\s,]+/).map(Number).filter(n => !Number.isNaN(n));
    void labelAxonComplete(activeCaveServer() || '', done.finalSegId || cell.finalSegId || cell.segId,
      nums.length === 3 ? (nums as [number, number, number]) : undefined);
  }
  // Write completion to the source sheet, including the Final Link.
  if (inSheet(cell)) syncCellToSheet('complete', cell.segId, undefined, cell.dataset, done.link, done.notes, done.status, done.cellType).catch(showSheetError);
  const loggedViaCave = await cavePromise;
  if (!loggedViaCave && proofread) {
    // Log as mark_complete for stats (CAVE write didn't record it)
    await backend.logEdit({ operation: 'mark_complete', task_id: cell.taskId });
  }
  // Notify UI that status changed (claim is already cleared by completeTask)
  document.dispatchEvent(new CustomEvent('nge:seg-status-changed', { detail: { segmentId: cell.segId, status: 'completed' } }));
  void backend.loadTasks();  // incremental, in the background
  // Celebration! Axon complete counts as a completed cell, so it gets its
  // own (Ames 2026-11-14). Can't Complete stays quiet.
  // The last cell of a set gets the set's own celebration instead (finishSet).
  const endsSet = closesSet(cell.taskId);
  if (proofread && !endsSet) triggerCellCelebration(done.finalSegId);
  if (!proofread && cell.questCategory === RACE_NAME) void announceRaceEnded();
  // Race the Lab: confetti for everyone in the game (Ames 2026-11-30).
  if (proofread && cell.questCategory === 'Race the Lab' && raceNumber(cell.segId)) {
    void announceRaceDone(backend.chatHandle, Number(raceNumber(cell.segId)));
  }
  else if (done.status === AXON_COMPLETE && !endsSet) triggerCellCelebration(done.finalSegId, 'axon');
}

async function writeCaveCompletion(cell: CellRow, done: { finalSegId: string; coords: string }): Promise<boolean> {
  // Record the completion in CAVE (cell_status annotation) so it materializes
  // to the leaderboard — same path ProofreadingQueuePanel uses. The root is the
  // proofread final segment (fall back to the original). setCellComplete logs
  // the 'mark_complete' edit + activity internally on success, so we only log
  // here as a fallback — that keeps cells_completed incrementing exactly once.
  let loggedViaCave = false;
  try {
    const caveServer = activeCaveServer();
    const rootId = done.finalSegId || cell.finalSegId || cell.segId;
    if (caveServer && rootId) {
      const nums = (done.coords || cell.somaCoords || '').split(/[\s,]+/).map(Number).filter(n => !Number.isNaN(n));
      const pt = nums.length === 3 ? (nums as [number, number, number]) : undefined;
      // suppressCelebration: completeCell runs its own triggerCellCelebration()
      loggedViaCave = await setCellComplete(caveServer, rootId, true, undefined, pt, true);
    }
  } catch (e) {
    console.warn('[cellLibrary] CAVE completion write failed (non-blocking):', e);
  }
  return loggedViaCave;
}

import nurroSuccess from '../../static/nurro/nurro-success.png';
import nurroTrophy from '../../static/nurro/nurro-trophy.png';
import nurroCelebrate from '../../static/nurro/nurro-celebrate.png';
import nurroDance from '../../static/nurro/nurro-dance.png';
import nurroAtHome from '../../static/nurro/nurro-at-home.png';
import nurroConfetti from '../../static/nurro/nurro-confetti.png';
import nurroCelebrate2 from '../../static/nurro/nurro-celebrate2.png';
import nurroPopcorn from '../../static/nurro/nurro-popcorn.png';
import nurroCelebrate3 from '../../static/nurro/nurro-celebrate3.png';
import nurroExperiment from '../../static/nurro/nurro-experiment.png';
import { play, takePlayEnter, askEnter, startPlay, stopPlay, choosePlay, datasetHere, fragmentTester, mappingName, canQuest, type PlayKind, playSets, setPlaySets, setsApply, loadPlaySet, savePlaySet, SET_SIZE, type PlaySet } from '../util/play';
import { heldFragments, keptFragmentIds, FRAGMENT_LIMIT, refreshHeldFragments, fragmentGroup, openHeldFragment, releaseHeldFragment, draftSteps, bestDraft, bestRoot, bestLink, activeFragment, autosaveFragmentView } from '../util/my_fragments';
import { hasReview, startReview, showReview } from '../sandbox_match';
import OrbitDot from './OrbitDot.vue';
import { useOrbitTick } from '../util/orbit_tick';
const NURRO_IMAGES = [nurroSuccess, nurroTrophy, nurroCelebrate, nurroDance, nurroAtHome, nurroConfetti, nurroCelebrate2, nurroPopcorn, nurroCelebrate3, nurroExperiment];

async function triggerCellCelebration(segId?: string, kind?: 'axon') {
  await backend.loadUserStats(); // refresh from DB for accurate count
  const statsStore = useUserStatsStore();
  const total = statsStore.stats.cellsSubmitted;
  const nurro = NURRO_IMAGES[Math.floor(Math.random() * NURRO_IMAGES.length)];
  backend.pendingCellCelebration = {
    totalCells: total,
    imageUrl: nurro,
    segId,
    ...(kind ? { kind } : {}),
  };
}

/** Claims being released right now: their Release buttons show a spinner,
 *  since the round trip takes a moment (Amy 2026-09-28). */
const releasing = reactive(new Set<string>());
function releaseKey(cell: CellRow): string { return cell.taskId != null ? String(cell.taskId) : cellKey(cell); }

async function releaseCell(cell: typeof cells.value[0], stayOnBar = false) {
  const key = releaseKey(cell);
  if (releasing.has(key)) return;
  releasing.add(key);
  // By claim id first: a claim made on a point has no segment id, and the old
  // `if (!cell.segId) return` made Release do nothing, silently (Amy 2026-09-28).
  let ok = false;
  try {
    if (cell.taskId) ok = await backend.releaseTaskById(cell.taskId);
    else if (cell.claimPoint) ok = await backend.releaseCell(cell.claimPoint);
    else if (cell.segId) ok = await backend.releaseBySegment(cell.segId);
  } finally {
    releasing.delete(key);
  }
  if (!ok) {
    claimError.value = backend.error || 'Could not release this claim. Please try again.';
    if (claimErrorTimer) clearTimeout(claimErrorTimer);
    claimErrorTimer = setTimeout(() => { claimError.value = ''; }, 5000);
    return;
  }
  if (completing.value?.key === cellKey(cell)) completing.value = null;
  // Skip keeps the slim bar: the next cell lands on it (Ames 2026-11-13: the
  // full library opened and shut again on every Skip).
  if (slimSeg.value === cell.segId) {
    if (stayOnBar) { slimSeg.value = null; slimEmpty.value = true; }
    else expandFull();
  }
  if (cell.taskId) endedClaims.add(cell.taskId);
  if (cell.taskId && workingTaskId === cell.taskId) setWorkingTask(null);
  // Dispatch event so seg dot pips update
  document.dispatchEvent(new CustomEvent('nge:seg-status-changed', { detail: { segmentId: cell.segId, status: 'released' } }));
  if (!cell.taskId) await backend.loadTasks();  // releaseTaskById already synced
}

// The claim/completion is saved even if the source sheet is temporarily unavailable.
function showSheetError(error: Error) {
  claimError.value = error.message;
  console.warn('[cellLibrary] Sheet sync:', error.message);
  reportWriteFailure('sheet_sync', error.message || 'sheet write failed');
}

// ── Axon complete (MEC, Ames 2026-11-14) ─────────────────────────────
// A completed MEC cell finished as Axon complete reads "axon complete" in the
// list: yours from your own completion log (an upgrade to the whole cell
// takes it off), anyone's from the sheet's Status column.
const myAxonTasks = ref<Set<number>>(new Set());
async function refreshMyAxonTasks() {
  if (!backend.userId) { myAxonTasks.value = new Set(); return; }
  myAxonTasks.value = await myAxonTaskIds(backend.userId).catch(() => new Set<number>());
}
const sheetAxonSegs = computed(() => new Set(queue.items
  .filter(i => (i.sheetStatus || '').trim().toLowerCase() === AXON_COMPLETE.toLowerCase()).map(i => i.segId)));
function isAxonComplete(cell: CellRow): boolean {
  if (cell.status !== 'completed' || canonicalDataset(cell.dataset) !== 'pni_mec') return false;
  if (cell.taskId != null && cell.assignedTo === backend.userId) return myAxonTasks.value.has(cell.taskId);
  return sheetAxonSegs.value.has(cell.segId);
}
onMounted(() => {
  void refreshMyAxonTasks();
  document.addEventListener('nge:seg-status-changed', onAxonStatusChanged);
});
let axonRefreshTimer: ReturnType<typeof setTimeout> | null = null;
onBeforeUnmount(() => {
  document.removeEventListener('nge:seg-status-changed', onAxonStatusChanged);
  if (axonRefreshTimer) clearTimeout(axonRefreshTimer);
});
// The log takes a moment to hold the completion just made, and its read is
// kept for a minute: look once, after that (one timer, however many events).
function onAxonStatusChanged() {
  if (axonRefreshTimer) clearTimeout(axonRefreshTimer);
  axonRefreshTimer = setTimeout(() => { axonRefreshTimer = null; void refreshMyAxonTasks(); }, 65_000);
}

// ── Helpers ──────────────────────────────────────────────────────────
/** A claim of yours still being worked on. */
function mineInHand(cell: CellRow) { return isMyClaim(cell) && (cell.status === 'assigned' || cell.status === 'in_progress'); }
function statusLabel(status: string) {
  switch (status) {
    case 'pending': return 'available';
    case 'assigned': return 'claimed';
    case 'in_progress': return 'in progress';
    case 'completed': return 'completed';
    case 'skipped': return 'skipped';
    default: return status;
  }
}

function statusClass(status: string) {
  switch (status) {
    case 'pending': return 'nge-cl-status--available';
    case 'assigned': case 'in_progress': return 'nge-cl-status--claimed';
    case 'completed': return 'nge-cl-status--done';
    default: return '';
  }
}

const isMyClaim = (cell: typeof cells.value[0]) =>
  (cell.status === 'assigned' || cell.status === 'in_progress') && cell.assignedTo === backend.userId;

// Runs once your claims are in the list (the panel may have just opened).
// Started in onMounted, NOT during setup: an immediate watcher here evaluates
// datasetScopedCells before later declarations exist, which threw "Cannot
// access before initialization" and stopped the panel opening (2026-09-28).
onMounted(() => watch([pendingCompleteRequest, datasetScopedCells, () => backend.loading], async () => {
  const req = pendingCompleteRequest.value;
  if (!req) return;
  const mine = datasetScopedCells.value.filter(c => isMyClaim(c));
  if (!mine.length && backend.loading) return;
  pendingCompleteRequest.value = null;
  filter.value = 'mine';
  search.value = '';
  let match = mine.find(c => c.segId === req.segId || c.finalSegId === req.segId) ?? null;
  if (!match && mine.length) {
    // Edited since the claim: find the claim this cell descends from.
    const hit = await ancestorAmong(req.segId, mine.flatMap(c => [c.segId, c.finalSegId || '']).filter(Boolean));
    if (hit) match = mine.find(c => c.segId === hit || c.finalSegId === hit) ?? null;
  }
  if (!match && mine.length === 1) match = mine[0];
  if (match) openComplete(match);
  else chooseClaim.value = mine.length > 0;
}, { immediate: true }));
// ── Help request helpers ────────────────────────────────────────────
const showResolved = ref(false);
/** Open on one request and bring it into view: a help notification's "Open
 *  in Help tab" names it (helpStore.focusId, Ames 2026-10-24). */
async function focusHelpRequest(id: string) {
  filter.value = 'help';
  if (!helpStore.requests.some(r => r.id === id)) { try { await helpStore.load(); } catch { /* said below */ } }
  const req = helpStore.requests.find(r => r.id === id);
  if (!req) { flashJumpError('That help request is no longer there.'); return; }
  if (helpScope.value === 'mine' && !isMineReq(req)) helpScope.value = 'all';
  if (req.resolved) showResolved.value = true;
  else {
    // Its group stays open, also when the dataset on screen is learned a
    // moment later and the other groups fold for the first time.
    const key = canonicalDataset(req.dataset || '') || req.dataset || '';
    if (key) { autoFolded.add(key); collapsedDatasets.value.delete(key); }
  }
  activeHelpId.value = id;
  for (let i = 0; i < 30; i++) {
    await nextTick();
    const el = document.querySelector(`.nge-cl-panel [data-help-id="${id}"]`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    await new Promise(r => setTimeout(r, 150));
  }
}
onMounted(() => watch(() => helpStore.focusId, id => {
  if (!id) return;
  helpStore.focusId = null;
  void focusHelpRequest(id);
}, { immediate: true }));
const activeHelpId = ref<string | null>(null);
const pendingHelp = computed(() => helpStore.requests.filter(r => !r.resolved));
/** Everyone's requests or only yours (Ames 2026-10-24: "a way to see my help
 *  requests vs all"). Remembered in this browser. The Help tab's number
 *  stays everyone's open requests. */
const HELP_SCOPE_KEY = 'nge_cl_help_scope';
const helpScope = ref<'all' | 'mine'>((() => { try { return localStorage.getItem(HELP_SCOPE_KEY) === 'mine' ? 'mine' : 'all'; } catch { return 'all'; } })());
watch(helpScope, v => { try { localStorage.setItem(HELP_SCOPE_KEY, v); } catch { /* private window */ } });
const isMineReq = (r: HelpRequest) => !!backend.userId && r.userId === backend.userId;
const myOpenHelpCount = computed(() => pendingHelp.value.filter(isMineReq).length);
const scopedPendingHelp = computed(() => helpScope.value === 'mine' ? pendingHelp.value.filter(isMineReq) : pendingHelp.value);
const resolvedHelp = computed(() => helpStore.requests.filter(r => r.resolved && (helpScope.value === 'all' || isMineReq(r))));

// ── Dataset grouping for pending help requests ──────────────────────
// `activeDataset` holds the segmentation-layer name currently in the viewer.
// We group pending requests by their `dataset` field so users see only
// requests from the dataset they're actually looking at; cross-dataset
// requests are tucked under a collapsible header so they don't disappear.
const activeDataset = ref('');
const collapsedDatasets = ref<Set<string>>(new Set());
/** Groups already folded once. Another dataset's group starts folded, but
 *  only the first time: refolding on every recompute undid opening it (the
 *  header's own toggle, and a notification's jump to a request in it). */
const autoFolded = new Set<string>();

interface HelpDatasetGroup {
  dataset: string;
  label: string;
  isCurrent: boolean;
  requests: HelpRequest[];
}

const pendingHelpByDataset = computed<HelpDatasetGroup[]>(() => {
  // Bucket by canonical dataset key so legacy variants ('eyewire_ii',
  // 'minnie65_public_v117', etc.) collapse with their current sibling.
  const groups = new Map<string, { label: string; requests: HelpRequest[] }>();
  const currentRaw = activeDataset.value;
  const currentKey = canonicalDataset(currentRaw);

  for (const req of scopedPendingHelp.value) {
    // Treat empty/missing dataset as belonging to the current viewer dataset.
    const raw = req.dataset || currentRaw || 'Unknown';
    const key = canonicalDataset(raw) || raw;
    let g = groups.get(key);
    if (!g) {
      // Display label: prefer the current viewer's name when this is the
      // current dataset's bucket; otherwise show the first variant we saw.
      const label = (currentKey && key === currentKey && currentRaw) ? currentRaw : raw;
      g = { label, requests: [] };
      groups.set(key, g);
    }
    g.requests.push(req);
  }

  const result: HelpDatasetGroup[] = [];
  if (currentKey && groups.has(currentKey)) {
    const g = groups.get(currentKey)!;
    result.push({ dataset: currentKey, label: g.label, isCurrent: true, requests: g.requests });
    groups.delete(currentKey);
  }
  let firstFallback = true;
  for (const [key, g] of groups) {
    const isCurr = !currentKey && firstFallback;
    firstFallback = false;
    result.push({ dataset: key, label: g.label, isCurrent: isCurr, requests: g.requests });
    if (currentKey && key !== currentKey && !autoFolded.has(key)) {
      autoFolded.add(key);
      collapsedDatasets.value.add(key);
    }
  }
  return result;
});

const hasMultipleHelpDatasets = computed(() => pendingHelpByDataset.value.length > 1);

function toggleDatasetGroup(ds: string) {
  if (collapsedDatasets.value.has(ds)) collapsedDatasets.value.delete(ds);
  else collapsedDatasets.value.add(ds);
}

function isCrossDatasetReq(req: HelpRequest): boolean {
  if (!req.dataset || !activeDataset.value) return false;
  // Compare canonical keys so legacy aliases (eyewire_ii ⇄ stroeh_mouse_retina,
  // minnie65_public ⇄ minnie65_public_v117) aren't flagged as cross-dataset.
  return canonicalDataset(req.dataset) !== canonicalDataset(activeDataset.value);
}

// ── Cross-dataset jump confirmation ─────────────────────────────────
const jumpConfirmReq = ref<HelpRequest | null>(null);
const jumpConfirmTargetDs = ref<DatasetEntry | null>(null);
const jumpConfirmCopied = ref(false);

function copyJumpConfirmUrl() {
  try {
    navigator.clipboard.writeText(fullViewUrl());
    jumpConfirmCopied.value = true;
    setTimeout(() => { jumpConfirmCopied.value = false; }, 1500);
  } catch {}
}

function cancelJumpConfirm() {
  jumpConfirmReq.value = null;
  jumpConfirmTargetDs.value = null;
  jumpConfirmCopied.value = false;
  pendingLinkOpen.value = null;
}

async function confirmJump() {
  const req = jumpConfirmReq.value;
  const target = jumpConfirmTargetDs.value;
  const linkBeingOpened = pendingLinkOpen.value;
  if (!req) return cancelJumpConfirm();
  if (target) {
    const ok = await switchToDataset(target, {forJump: !linkBeingOpened});
    if (ok) {
      activeDataset.value = target.layers.find((l: any) => l.type === 'segmentation')?.name ?? '';
      // Give neuroglancer one tick to swap layers before navigating.
      await new Promise(r => setTimeout(r, 250));
    }
  }
  if (linkBeingOpened) {
    // For working-link opens, navigate to the link's saved URL (preserves the full state).
    cancelJumpConfirm();
    pendingLinkOpen.value = null;
    window.location.href = linkBeingOpened.url;
    return;
  }
  const leftA = await prepareJump(req.segId);
  if (!leftA.ok) { cancelJumpConfirm(); return; }
  activeHelpId.value = req.id;
  history.jumpToCell(req.segId, req.position, { keep: leftA.keep });
  cancelJumpConfirm();
}

/** Save the current view URL as a working link from the cross-dataset modal. */
async function saveCurrentAsLink() {
  if (!backend.userId) {
    alert('Log in to save working links.');
    return;
  }
  // The address is only a code for this browser (util/local_view.ts).
  const url = fullViewUrl();
  const pos = getViewerPosition();
  const ds = activeDataset.value || getCurrentDatasetName();
  await linksStore.add({
    title: `${ds || 'View'} · ${new Date().toLocaleString()}`,
    note: 'Saved before switching dataset',
    url,
    dataset: ds,
    position: pos.length === 3 ? [pos[0], pos[1], pos[2]] : undefined,
    visibleSegments: getVisibleSegmentIds(),
  });
  jumpConfirmCopied.value = true;
  setTimeout(() => { jumpConfirmCopied.value = false; }, 1500);
}

function jumpConfirmTargetServerHasAuth(): boolean {
  // Stroeh / pinky / minnie65 all share minnie.microns-daf.com — if any
  // auth_token_v2_* key exists for that host, we treat it as authed.
  // Returns true when no warning is needed.
  const target = jumpConfirmTargetDs.value;
  if (!target) return true;
  try {
    const segLayer = target.layers.find((l: any) => l.type === 'segmentation');
    const url: string = (typeof segLayer?.source === 'object' ? segLayer.source.url : segLayer?.source) ?? '';
    const m = url.match(/middleauth\+https?:\/\/([^/]+)/);
    if (!m) return true;
    const host = m[1];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      if (k.startsWith('auth_token_v2_') && k.includes(host)) return true;
    }
    return false;
  } catch { return true; }
}

function getCurrentUrl(): string {
  try { return fullViewUrl(); } catch { return ''; }
}

function selectInputContents(e: Event) {
  const t = e.target as HTMLInputElement | null;
  t?.select();
}

// ── Create help request (always-visible quick-add at top of the Help list) ──
const newHelpSegId = ref('');
/** Link to the requester's view (Amy 2026-09-29: the field is the view link,
 *  not a segment ID). Filled from the current view when the form opens;
 *  "Save link" refreshes it. The cell comes from the viewer selection. */
const newHelpLink = ref('');
const newHelpLinkMinting = ref(false);
/** The link the form made by itself. If it is still the one in the field
 *  when the request is sent, a fresh one is made then, so marks drawn after
 *  the form opened are in it. A link the player pasted is left alone. */
let autoHelpLink = '';
async function saveHelpLink() {
  newHelpLinkMinting.value = true;
  try {
    const link = await mintShortStateLink();
    if (link) { newHelpLink.value = link; autoHelpLink = link; newHelpError.value = ''; }
    else newHelpError.value = 'Could not make a link of this view. Sign in, or paste one.';
  } finally { newHelpLinkMinting.value = false; }
}
const newHelpIssue = ref('Unsure');
const newHelpNote = ref('');
const newHelpScreenshotUrl = ref('');
const newHelpError = ref('');
/** Which kind of request this is: one that waits for a written reply, or a
 *  live one that asks someone to join the asker's view now (Mentor mode). */
const newHelpLive = ref(false);
/** A normal request is also said in chat, with its Open view button, so
 *  someone can look and answer there without a live session (Ames
 *  2026-10-07). On unless the asker turns it off; remembered. A live request
 *  always goes to chat. */
const HELP_CHAT_KEY = 'nge_cl_help_to_chat_v1';
const newHelpToChat = ref((() => { try { return localStorage.getItem(HELP_CHAT_KEY) !== '0'; } catch { return true; } })());
watch(newHelpToChat, on => { try { localStorage.setItem(HELP_CHAT_KEY, on ? '1' : '0'); } catch { /* */ } });
const showHelpScreenshotDialog = ref(false);

/**
 * Whether the "Submit a help request" form is expanded.
 *
 * It used to sit permanently open at the top of the Help tab in pink, which
 * read as an error banner rather than an action you could take. Collapsed to a
 * button by default; the choice is remembered so anyone who files requests
 * constantly can leave it open.
 */
const HELP_FORM_KEY = 'nge_cl_help_form_open_v1';
const helpFormOpen = ref(localStorage.getItem(HELP_FORM_KEY) === '1');

function toggleHelpForm() {
  helpFormOpen.value = !helpFormOpen.value;
  try { localStorage.setItem(HELP_FORM_KEY, helpFormOpen.value ? '1' : '0'); } catch { /* ignore */ }
  // Prefill the view link when opening.
  if (helpFormOpen.value && !newHelpLink.value.trim()) void saveHelpLink();
}
/** Annotation layer attached to the INITIAL request (mirrors the reply form). */
const newHelpAnnotationLayer = ref('');
/** The annotation layers a new request points the helper at. All of them
 *  unless the player says otherwise, in one small dropdown so a view with many
 *  layers does not grow the form (Ames 2026-10-07: "default to attach all and
 *  make a dropdown where user can select one by one"). "All" is read when the
 *  request is sent, so a layer made after the form opened counts. */
const newHelpAllLayers = ref(true);
const newHelpLayers = ref<string[]>([]);
const helpLayersOpen = ref(false);
const helpLayersEl = ref<HTMLElement | null>(null);
function helpLayerOn(name: string): boolean {
  return newHelpAllLayers.value || newHelpLayers.value.includes(name);
}
function toggleHelpLayer(name: string) {
  const have = getAnnotationLayers();
  // Leaving "all": start from every layer ticked, then untick this one.
  const picked = new Set(newHelpAllLayers.value ? have : newHelpLayers.value.filter(n => have.includes(n)));
  if (picked.has(name)) picked.delete(name); else picked.add(name);
  newHelpAllLayers.value = have.length > 0 && have.every(n => picked.has(n));
  newHelpLayers.value = newHelpAllLayers.value ? [] : have.filter(n => picked.has(n));
}
function toggleAllHelpLayers() {
  newHelpAllLayers.value = !newHelpAllLayers.value;
  newHelpLayers.value = [];
}
/** What the closed dropdown reads. */
function helpLayersSummary(): string {
  const have = getAnnotationLayers();
  if (newHelpAllLayers.value) return `All ${have.length} annotation layers`.replace('All 1 annotation layers', 'Annotation layer: ' + (have[0] || ''));
  const picked = have.filter(n => newHelpLayers.value.includes(n));
  if (!picked.length) return 'No annotation layers';
  return picked.length === 1 ? 'Annotation layer: ' + picked[0] : `${picked.length} of ${have.length} annotation layers`;
}
/** What is saved on the request: the picked layers that still exist, by name. */
function pickedHelpLayers(): string {
  const have = getAnnotationLayers();
  if (newHelpAllLayers.value) return have.length > 1 ? 'All annotation layers' : (have[0] || '');
  return have.filter(n => newHelpLayers.value.includes(n)).join(', ');
}
function onHelpLayersOutside(e: Event) {
  if (helpLayersOpen.value && helpLayersEl.value && !helpLayersEl.value.contains(e.target as Node)) helpLayersOpen.value = false;
}
onMounted(() => document.addEventListener('mousedown', onHelpLayersOutside, true));
onBeforeUnmount(() => document.removeEventListener('mousedown', onHelpLayersOutside, true));
const HELP_ISSUE_TYPES = ['Unsure', 'Merge error', 'Split error', 'Missing branch', 'Other'];

// Pre-fill the segment ID from the current viewer selection when the Help tab
// opens, so the common case is one click. The user can still edit/paste any ID.
// The link is always filled in for you: when the Help tab is showing with the
// form open and the field is empty (first open, and again after a request is
// sent), it is made from the current view (Ames 2026-10-07: "I shouldn't need
// to click"). It is made afresh when the request is sent, so it is never stale.
watch([() => filter.value, helpFormOpen, newHelpLink], ([f, open, link]) => {
  if (f === 'help' && open && !String(link).trim() && !newHelpLinkMinting.value) void saveHelpLink();
}, { immediate: true });

function onHelpScreenshotAttached(payload: { url: string }) {
  newHelpScreenshotUrl.value = payload.url;
}
function clearHelpScreenshot() {
  newHelpScreenshotUrl.value = '';
}

/**
 * The cell a new help request is about. It used to be whatever segment the
 * mouse had last been over (neuroglancer's "selected segment" is the one
 * under the pointer), and only when the cell layer was the selected layer:
 * with an annotation layer selected a request saved no cell at all, and
 * otherwise it could save a stray one, so a jump opened "random segments"
 * (Celia 2026-10-07). Now: the one cell showing; or, with several showing,
 * the one under the pointer if it is one of them; otherwise none, and the
 * request is found by its position and its view.
 */
function getActiveSegId(): string {
  try {
    const layer = currentSegLayer()?.layer;
    const visible = layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    if (!visible) return '';
    const showing: string[] = [];
    for (const id of visible) { showing.push(id.toString()); if (showing.length > 400) break; }
    if (showing.length === 1) return showing[0];
    const hovered = layer.displayState?.segmentSelectionState?.selectedSegment?.toString?.() || '';
    if (hovered && layer.displayState?.segmentSelectionState?.hasSelectedSegment && showing.includes(hovered)) return hovered;
  } catch { /* layer not ready */ }
  return '';
}

function getViewerPosition(): number[] {
  try {
    const viewer = (window as any)['viewer'];
    const p = viewer?.navigationState?.position?.value;
    if (p) return [Math.round(p[0]), Math.round(p[1]), Math.round(p[2])];
  } catch {}
  return [];
}

function getCurrentDatasetName(): string {
  // Shared with the Dataset button so both report the same on-screen dataset
  // (visible, non-archived seg layer — see currentSegLayerName).
  return currentSegLayerName();
}

async function submitNewHelp() {
  // A request says what is wrong, in words or a picture. An empty note sent
  // on a stray Enter put "New help request from Nseraf (Unsure)" in chat
  // while he was replying to someone else (2026-10-24).
  if (!newHelpNote.value.trim() && !newHelpScreenshotUrl.value) {
    newHelpError.value = 'Say what looks wrong first, or attach a screenshot.';
    return;
  }
  // The cell is whatever is selected in the viewer; the link is the view.
  // Either one is enough to find the problem (Amy 2026-09-29).
  const selected = (newHelpSegId.value.trim() || getActiveSegId()).trim();
  const segId = /^\d{6,}$/.test(selected) ? selected : '';
  let link = newHelpLink.value.trim();
  if (!link || link === autoHelpLink) link = (await mintShortStateLink().catch(() => null)) || link;
  if (link && !/^https:\/\/[^\s"'<>]+$/i.test(link)) {
    newHelpError.value = 'The link must be a single https link.';
    return;
  }
  if (!segId && !link) {
    newHelpError.value = 'Select the cell in the viewer, or save a link to your view.';
    return;
  }
  newHelpError.value = '';
  await helpStore.add({
    segId,
    viewUrl: link || undefined,
    // Always where the requester was looking, cell selected or not, so a
    // helper can always jump there.
    position: getViewerPosition(),
    note: newHelpNote.value.trim(),
    issueType: newHelpLive.value ? `${LIVE_HELP} · ${newHelpIssue.value}` : newHelpIssue.value,
    dataset: getCurrentDatasetName(),
    cellType: '',
    nickname: '',
    screenshotUrl: newHelpScreenshotUrl.value || undefined,
    annotationLayer: pickedHelpLayers() || undefined,
  }, { chat: newHelpToChat.value });
  helpStore.refreshPending();
  newHelpSegId.value = '';
  newHelpLink.value = '';
  autoHelpLink = '';
  newHelpNote.value = '';
  newHelpIssue.value = 'Unsure';
  newHelpScreenshotUrl.value = '';
  newHelpAnnotationLayer.value = '';
  newHelpLive.value = false;
  newHelpLayers.value = [];
  newHelpAllLayers.value = true;
  helpLayersOpen.value = false;
}

// ── Help note expand state ──────────────────────────────────────────
const expandedNotes = reactive(new Set<string>());
function toggleNoteExpand(id: string) {
  if (expandedNotes.has(id)) expandedNotes.delete(id);
  else expandedNotes.add(id);
}

// ── Help response form state ────────────────────────────────────────
const respondingTo = ref<string | null>(null);
const responseNote = ref('');
const responseUrl = ref('');
const responseAnnotationLayer = ref('');
const responseScreenshotUrl = ref('');
const showResponseScreenshotDialog = ref(false);

function onResponseScreenshotAttached(payload: { url: string }) {
  responseScreenshotUrl.value = payload.url;
}
function clearResponseScreenshot() {
  responseScreenshotUrl.value = '';
}

function toggleResponseForm(reqId: string) {
  if (respondingTo.value === reqId) {
    respondingTo.value = null;
  } else {
    respondingTo.value = reqId;
    responseNote.value = '';
    responseUrl.value = '';
    responseAnnotationLayer.value = '';
    responseScreenshotUrl.value = '';
  }
}

/** Get available annotation layers from the viewer. */
function getAnnotationLayers(): string[] {
  try {
    const viewer = (window as any)['viewer'];
    if (!viewer?.layerManager?.managedLayers) return [];
    return viewer.layerManager.managedLayers
      .filter((l: any) => l.layer?.type === 'annotation')
      .map((l: any) => l.name) as string[];
  } catch { return []; }
}

async function submitResponse(req: HelpRequest, andResolve = false) {
  // A reply needs at least a note or a screenshot.
  if (!responseNote.value.trim() && !responseScreenshotUrl.value) return;
  // Each reply is its own row in help_responses, so its url / annotation layer /
  // screenshot accumulate instead of overwriting earlier replies.
  await helpStore.addResponse(req.id, {
    note: responseNote.value.trim() || undefined,
    url: responseUrl.value.trim() || undefined,
    annotationLayer: responseAnnotationLayer.value.trim() || undefined,
    screenshotUrl: responseScreenshotUrl.value || undefined,
    resolve: andResolve,
  });
  respondingTo.value = null;
  responseScreenshotUrl.value = '';
  helpStore.refreshPending();
  if (andResolve && helpStore.requests.find(r => r.id === req.id)?.resolved) showSolved(req.id);
}

// ── Pop-out: one help request in its own window ─────────────────────
// The list packs every request, its links and its buttons into one box, so
// the question itself got lost (annkri, report #227, 2026-10-24). The ⧉
// button opens just that request in a box of its own that can be moved and
// resized. It lives in the game, not a browser window, so Jump still flies
// the view. It is remembered for this tab, so a dataset switch (which
// reloads the page) brings it back.
const POPOUT_KEY = 'nge_help_popout';
const popoutEl = ref<HTMLElement | null>(null);
const poppedHelpId = ref<string | null>((() => { try { return sessionStorage.getItem(POPOUT_KEY); } catch { return null; } })());
const poppedReq = computed(() => helpStore.requests.find(r => r.id === poppedHelpId.value) ?? null);
const { dragging: popoutDragging, posStyle: popoutPosStyle, startDrag: startPopoutDrag } = useDragBox('nge_help_popout_pos', popoutEl);
function popOutReq(req: HelpRequest) {
  poppedHelpId.value = req.id;
  try { sessionStorage.setItem(POPOUT_KEY, req.id); } catch { /* private window */ }
}
function closePopout() {
  if (respondingTo.value === poppedHelpId.value) respondingTo.value = null;
  poppedHelpId.value = null;
  try { sessionStorage.removeItem(POPOUT_KEY); } catch { /* private window */ }
}
// Closing the library closes the pop-out too (it uses the library's buttons).
onBeforeUnmount(() => { try { sessionStorage.removeItem(POPOUT_KEY); } catch { /* */ } });

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/** DATASETS entry for any dataset tag a row may carry (raw layer name or
 *  canonical key). */
function datasetEntryFor(raw: string | undefined | null): DatasetEntry | undefined {
  if (!raw) return undefined;
  return findDatasetBySegName(raw) ?? findDatasetByCanonical(canonicalDataset(raw));
}
/** Heading for a dataset group: the same name the Dataset switcher shows. */
function datasetHeading(raw: string | undefined | null): string {
  const ds = datasetEntryFor(raw);
  return ds ? `${SPECIES_ICONS[ds.species]} ${ds.label}` : (datasetDisplayName(raw) || raw || 'Unknown dataset');
}

/**
 * If `raw` is not the dataset on screen, switch to it first. Reads the LIVE
 * viewer (never the cached activeDataset) so a stale value can't send a root
 * ID into the wrong dataset's layer. Returns false if it couldn't switch.
 */
async function ensureDataset(raw: string | undefined | null, forJump = true): Promise<boolean> {
  activeDataset.value = getCurrentDatasetName() || activeDataset.value;
  // The Tutorial's training copy is "Sandbox" by name only: switch to the real one.
  if (!raw || (canonicalDataset(raw) === canonicalDataset(activeDataset.value) && !(onTrainingCopy() && canonicalDataset(raw) === 'pinky_nf_v2'))) return true;
  const target = datasetEntryFor(raw);
  if (!target) return false;
  const ok = await switchToDataset(target, {forJump});
  if (!ok) return false;
  activeDataset.value = segLayerName(target);
  // Give neuroglancer a moment to swap layers before navigating.
  await new Promise(r => setTimeout(r, 400));
  return true;
}

/**
 * Switching datasets reloads the page, so anything meant to happen after a
 * switch has to be left where the next page finds it: reopen the Cell
 * Library on Help, and carry on to the request that was asked for
 * (Ames 2026-10-07: "switch here should reopen the cell library / jump me to
 * the help request"). Read by ExtensionBar (reopen) and here (the jump).
 * The Quests tab's own switch leaves `tab: 'quests'`, so the library comes
 * back open on Quests.
 */
const AFTER_SWITCH_KEY = 'nge_cl_after_switch';
function rememberAfterSwitch(reqId?: string, tab: string = 'help') {
  try { sessionStorage.setItem(AFTER_SWITCH_KEY, JSON.stringify({ tab, reqId: reqId || null, at: Date.now() })); } catch { /* private window */ }
}
function forgetAfterSwitch() { try { sessionStorage.removeItem(AFTER_SWITCH_KEY); } catch { /* */ } }
/** Asked for a tab while already open (the Switch Dataset window's chips on
 *  the dataset on screen): go to it. */
function onOpenAsked(e: Event) {
  // Opened out of sight by the Sandbox Playing box, to run its buttons.
  if ((e as CustomEvent).detail?.quiet) return;
  const tab = (e as CustomEvent).detail?.tab;
  // Lost Fragments is its own tab outside the list (Retina only).
  if (tab && (ALL_CL_TABS.some(t => t.key === tab) || (tab === 'orphans' && orphansHere.value))) {
    filter.value = tab;
    // Asked for a tab while slim: show the full library on it (the tab list
    // was out of sight, Ames 2026-11-13).
    if (slim.value) expandFull();
  }
  playIfAsked();
}
onMounted(() => document.addEventListener('nge:open-cell-library', onOpenAsked));
/** Open on a Lost Fragment in My Cells: to the Lost Fragments tab, which
 *  opens it (util/my_fragments.ts pendingFragment). */
function onOpenFragment() { filter.value = 'orphans'; if (slim.value) expandFull(); }
onMounted(() => document.addEventListener('nge:open-fragment', onOpenFragment));
onBeforeUnmount(() => document.removeEventListener('nge:open-fragment', onOpenFragment));
onBeforeUnmount(() => document.removeEventListener('nge:open-cell-library', onOpenAsked));
function isOnDataset(raw: string | undefined | null): boolean {
  return !raw || canonicalDataset(raw) === canonicalDataset(getCurrentDatasetName() || activeDataset.value);
}

/** Jump to a help request, switching dataset automatically when it lives on
 *  another one (Amy: "check dataset ID and automatically jump"). */
/** Off this dataset: open the cell or spot in a new tab (report 673), true when it did. */
function openElsewhere(dataset: string | null | undefined, segId: string | undefined, pos: ArrayLike<number> | null | undefined): boolean {
  if (!dataset || isOnDataset(dataset)) return false;
  const spot = pos && pos.length >= 3 && Array.from(pos).some(n => n) ? pos : null;
  if (!segId && !spot) return false;
  return openInNewTab(spot ? spotHref(spot, dataset, segId ? [segId] : []) : cellHref(segId!, dataset));
}

async function jumpToReq(req: HelpRequest) {
  if (openElsewhere(req.dataset, req.segId, req.position)) return;
  const crossing = !isOnDataset(req.dataset);
  if (crossing) rememberAfterSwitch(req.id);
  if (!(await ensureDataset(req.dataset))) {
    forgetAfterSwitch();
    flashJumpError(`Could not switch to ${datasetHeading(req.dataset)}.`);
    return;
  }
  // Still here: finish the jump now. The note is dropped a little later, not
  // at once: a reload that is on its way lets this line run first.
  if (crossing) setTimeout(forgetAfterSwitch, 8000);
  const pos = Array.isArray(req.position) && req.position.length >= 3 && req.position.some(n => n) ? req.position : null;
  if (!req.segId && !pos) {
    // Nothing to fly to: a request that saved only a view, or nothing.
    if (req.viewUrl) { openResponseUrl(req.viewUrl); return; }
    flashJumpError('This request did not save a cell or a place to jump to.');
    return;
  }
  if (!req.segId) {
    // No cell was saved: go to the place, and leave the cells in view alone.
    activeHelpId.value = req.id;
    try { (window as any)['viewer'].navigationState.position.value = Float32Array.from(pos as number[]); } catch { /* no viewer */ }
    return;
  }
  const left = await prepareJump(req.segId);
  if (!left.ok) return;
  activeHelpId.value = req.id;
  history.jumpToCell(req.segId, (pos ?? undefined) as any, { keep: left.keep });
}

/** After a switch reloaded the page: carry on to the request that was asked
 *  for, once the requests have loaded and the new dataset is on screen. */
onMounted(async () => {
  let want: { reqId?: string | null; at?: number } | null = null;
  try { want = JSON.parse(sessionStorage.getItem(AFTER_SWITCH_KEY) || 'null'); } catch { want = null; }
  forgetAfterSwitch();
  if (!want?.reqId || Date.now() - (want.at || 0) > 120_000) return;
  for (let i = 0; i < 60; i++) {
    const req = helpStore.requests.find(r => r.id === want!.reqId);
    if (req && isOnDataset(req.dataset) && currentSegLayer()?.layer) {
      await new Promise(r => setTimeout(r, 1200));
      void jumpToReq(req);
      return;
    }
    await new Promise(r => setTimeout(r, 500));
  }
});

/** Mentor mode: offer to join the view of whoever asked for help. The helper
 *  has to be on the same dataset first, since switching reloads the page. */
const offeredTo = reactive(new Set<string>());
async function offerToJoin(req: HelpRequest) {
  if (!req.userId) return;
  if (!isOnDataset(req.dataset)) {
    flashJumpError(`Switch to ${datasetHeading(req.dataset)} first, then press Join.`);
    return;
  }
  const { invite } = await import('../util/team_session');
  const note = req.note ? `About their request: ${req.note}`.slice(0, 140) : undefined;
  if (await invite({ id: req.userId, name: req.userName || 'Player' }, 'mentor', note)) offeredTo.add(req.id);
}
function teamUp() { document.dispatchEvent(new CustomEvent('nge:team-start')); }
/** A saved team on a cell this player has claimed (Ames 2026-10-07: "shouldn't
 *  that be via claimed cell?"). The claim gives the team its cell. */
const teamingUp = ref('');
const teamInvites = computed(() => teamsState.teams.filter(t => t.mine === 'invited').length);
async function teamUpOnClaim(cell: typeof cells.value[0]) {
  teamingUp.value = cellKey(cell);
  try {
    const pos = parseCoords(cell.coords || '');
    await createTeam({ dataset: cell.dataset || getCurrentDatasetName(), taskId: cell.taskId ?? null, segmentId: cell.segId,
      anchor: pos[0] || pos[1] || pos[2] ? pos : null, title: (cell as any).nickname || (cell as any).cellType || '' });
    filter.value = 'teams';
  } catch (e: any) {
    flashJumpError(e?.message || 'Could not start a team on that cell.');
  } finally { teamingUp.value = ''; }
}
/** Sessions are for players with production access: the buttons are not
 *  offered to someone known not to have it. */
const teamAllowed = computed(() => teamAccess() !== false);
/** Team play shows only on the dataset it is being tried on (util/teams.ts). */
const teamsHere = computed(() => teamAllowed.value && teamsOnDataset(activeDataset.value || getCurrentDatasetName()));
watch(teamsHere, here => { if (!here && filter.value === 'teams') filter.value = 'mine'; });
/** Annotation Quests live on one dataset for now (Retina: cilia on starburst
 *  amacrine cells, Ames 2026-10-12). The tab shows everywhere; elsewhere it
 *  says so and offers the switch (Ames 2026-10-13: "it's not clear that my
 *  tasks don't show up until I realize I'm in the wrong dataset"). */
const questsHere = computed(() => canonicalDataset(activeDataset.value || getCurrentDatasetName()) === QUEST_DATASET);
/** The cast of the retina (Ames 2026-10-24): one example of each cell type,
 *  on the Retina only. */
const raceShown = raceOpen() || ON_TEST_SITE;
function openRace() { document.dispatchEvent(new Event('nge:open-race-the-lab')); }
/** Map it on Race the Lab: open that claim as the working one, once its row is here. */
function takeRaceClaim() {
  const id = raceClaimToOpen.taskId;
  if (!id) return;
  const cell = cells.value.find(c => c.taskId === id);
  // Not here yet: bring in the player's claims. The watch below then opens it.
  if (!cell) { void backend.loadTasks().catch(() => null); return; }
  raceClaimToOpen.taskId = 0;
  void switchToClaim(cell);
}
watch(() => cells.value.length, () => takeRaceClaim());
onMounted(() => { document.addEventListener('nge:race-claim', takeRaceClaim); setTimeout(takeRaceClaim, 600); });
onBeforeUnmount(() => document.removeEventListener('nge:race-claim', takeRaceClaim));
function raceNumber(segId: string): string { const i = RACE_CELLS.findIndex(c => c.listed === segId || c.now === segId); return i < 0 ? '' : String(i + 1); }
/** The Quests tab's two buttons (Cilia Quest 2, Ames 2026-12-01). Picking one
 *  by hand is not Play: nothing is claimed by it. */
function showQuest(q: QuestKey) { questPlay.value = 0; pickQuest(q); }
const castHere = computed(() => canonicalDataset(activeDataset.value || getCurrentDatasetName()) === CAST_DATASET);
/** Orphan segments mockup: Retina, and never on the live site until Ames says so. */
// Lost Fragments: test sites, and admins on live (Ames 2026-11-19: "Admins only").
/** Your Lost Fragments in My Cells (Ames 2026-11-21: the one she had edited
 *  "was nowhere"): the one open now, and the ones you edited and kept. */
const fragViewSaving = ref<string | null>(null);
const fragViewSaved = ref<string | null>(null);
/** Save view on the fragment you are working on, as on a claimed cell. */
async function saveFragView(id: string) {
  if (fragViewSaving.value) return;
  fragViewSaving.value = id;
  try {
    const ok = await autosaveFragmentView(id);
    if (ok) { fragViewSaved.value = id; setTimeout(() => { if (fragViewSaved.value === id) fragViewSaved.value = null; }, 2500); }
    else claimError.value = 'Could not save this view. Open the fragment first, then try again.';
  } finally { fragViewSaving.value = null; }
}
const heldShown = computed(() => orphansHere.value && filter.value === 'mine' && !slim.value ? heldFragments.list : []);
const orphansHere = computed(() => (ON_TEST_SITE || backend.isAdmin || fragmentTester()) && castHere.value);
watch(() => orphansHere.value && filter.value === 'mine', on => { if (on) void refreshHeldFragments(); }, { immediate: true });
// Off Retina (or the live game) there is no Lost Fragments tab to stay on.
watch(orphansHere, here => { if (!here && filter.value === 'orphans') filter.value = 'mine'; });
const orphanTitle = orphanName().title;
/** Rogue Nuclei (Ames 2026-12-18): its own tab, on test sites until its server code is deployed. */
const rogueTabHere = computed(() => orphansHere.value && rogueHere());
// Only where the quest does not exist at all: while the page loads, access is not known yet and the pick must survive it.
watch(rogueTabHere, here => { if (!here && !rogueHere() && fragmentFocus.group === 'rogue') setFragmentFocus(''); }, { immediate: true });
/** Glia Quest (Ames 2026-12-18): its own tab too, on test sites until its server code is deployed. */
const gliaCensusTabHere = computed(() => orphansHere.value && gliaCensusHere());
watch(gliaCensusTabHere, here => { if (!here && !gliaCensusHere() && fragmentFocus.group === 'gliadec') setFragmentFocus(''); }, { immediate: true });
const focusName = () => fragmentFocus.group === 'gliadec' ? gliaStageTitle() : focusTitleOf(fragmentFocus.group);
/** Lost Fragments or B/K Dendrites in front (util/fragment_focus.ts). */
function openFragmentsTab(g: FragmentFocus) { setFragmentFocus(g); filter.value = 'orphans'; }
/** The lab's fragments still to do (toknow #610: it showed the first sample
 *  list's 151). Asked once when the tab is here; the tab keeps it current. */
const orphanCount = computed(() => fragmentsToDo.value == null ? '' : fragmentsToDo.value.toLocaleString());
let orphanCountAsked = false;
watch(orphansHere, here => {
  if (!here || orphanCountAsked || fragmentsToDo.value != null) return;
  orphanCountAsked = true;
  fragmentsWrite<{ counts?: Record<string, { total: number; done: number }> }>('fragments.pool', { difficulty: 'easy', n: 1 }).then(res => {
    if (!res?.counts || fragmentsToDo.value != null) return;
    fragmentsToDo.value = Object.values(res.counts).reduce((a, c) => a + Math.max(0, (c.total || 0) - (c.done || 0)), 0);
  }).catch(() => { orphanCountAsked = false; });
}, { immediate: true });
const questDatasetEntry = computed(() => findDatasetByCanonical(QUEST_DATASET));
/** No access to the quests' dataset: this button was a way around the lock
 *  on the dataset switcher (양동호, report 304). */
const questsLocked = computed(() => datasetLocked(questDatasetEntry.value));
/** The quests' dataset as the top bar names it, "Retina" (Ames 2026-10-13:
 *  "this should say Switch to Retina"; its longer name reads "EyeWire II"). */
const questDatasetName = computed(() => (questDatasetEntry.value && datasetAbbrev(questDatasetEntry.value.id)) || 'Retina');
// The number on the Quests tab (Ames 2026-10-13: "Quests doesn't have any
// number?"): cells open to claim, read once when the panel opens on Retina
// signed in; the tab's own reads refresh it through questState.
watch([questsHere, () => backend.userId], ([here, uid]) => {
  if (here && uid && !questState.loaded) void listQuests().catch(() => { /* the tab says why when opened */ });
}, { immediate: true });
async function switchToQuestDataset() {
  const ds = questDatasetEntry.value;
  if (!ds) return;
  // The switch reloads the page into the dataset's start view: leave word
  // for the next page to open the library on Quests again.
  rememberAfterSwitch(undefined, 'quests');
  const ok = await switchToDataset(ds);
  if (ok) {
    activeDataset.value = segLayerName(ds) || '';
    filter.value = 'quests';
  }
}

/** The dataset header's "switch here" (Amy: the old "jump switches" tag
 *  looked like a button and did nothing). Switch datasets and open the group. */
async function switchToDatasetGroup(group: HelpDatasetGroup) {
  rememberAfterSwitch();
  if (!(await ensureDataset(group.dataset, false))) {
    forgetAfterSwitch();
    flashJumpError(`Could not switch to ${datasetHeading(group.dataset)}.`);
    return;
  }
  setTimeout(forgetAfterSwitch, 8000);
  collapsedDatasets.value.delete(group.dataset);
}

const jumpError = ref('');
function flashJumpError(msg: string) {
  jumpError.value = msg;
  setTimeout(() => { if (jumpError.value === msg) jumpError.value = ''; }, 5000);
}

// ── Scout tags (Tags tab) ────────────────────────────────────────────
const showResolvedTags = ref(false);
const openTagsSorted = computed(() => tagStore.openTags);
const resolvedTags = computed(() => tagStore.tags.filter((t: IssueTag) =>
  t.status === 'resolved' && !isModelTag(t) && (showAllDatasetTags.value || !isCrossDatasetTag(t))));

function isCrossDatasetTag(tag: IssueTag): boolean {
  if (!activeDataset.value) return false;
  // Strict: a tag with no dataset stamp (legacy rows) is NOT assumed to be
  // everywhere; it only appears under the All datasets toggle. Unstamped
  // tags were leaking into every dataset's list (Amy, 2026-08-17).
  if (!tag.dataset) return true;
  return canonicalDataset(tag.dataset) !== canonicalDataset(activeDataset.value);
}


/** Pull the view to inspection zoom after a tag jump (Amy: "tag should
 *  zoom me in closer, default is far away"). Only ever zooms IN: someone
 *  already working close stays where they are. Targets sit near the
 *  dataset landing defaults (stroeh 3/15000, minnie 5/30000). */
function zoomToTagLevel() {
  try {
    const v: any = (window as any)['viewer'];
    if (v?.crossSectionScale && v.crossSectionScale.value > 5) v.crossSectionScale.value = 4;
    const proj = v?.perspectiveNavigationState?.zoomFactor;
    if (proj && proj.value > 25000) proj.value = 18000;
  } catch {}
}

async function jumpToTag(tag: IssueTag) {
  if (openElsewhere(tag.dataset, tag.segId, tag.position)) return;
  if (!(await ensureDataset(tag.dataset))) {
    flashJumpError(`Could not switch to ${datasetHeading(tag.dataset)}.`);
    return;
  }
  if (tag.segId) {
    const left = await prepareJump(tag.segId);
    if (!left.ok) return;
    history.jumpToCell(tag.segId, tag.position as [number, number, number], { keep: left.keep });
    zoomToTagLevel();
    return;
  }
  // Position-only tag: move the crosshair directly.
  try {
    const v: any = (window as any)['viewer'];
    if (v?.navigationState?.position && tag.position?.length === 3) {
      v.navigationState.position.value = Float32Array.from(tag.position);
    }
  } catch {}
  zoomToTagLevel();
}

const TAG_TYPE_META: Record<string, { label: string; pip: string }> = {
  merger: { label: 'Cut', pip: '#e06060' },
  missing_branch: { label: 'Extend', pip: '#60c060' },
  other: { label: 'Other', pip: '#f5d142' },
};
const TAG_SUBTYPE_LABELS: Record<string, string> = {
  snip: '✂️ Snip', hairball: '🧶 Hairball', twins: '👯 Twins', debris: '🗑 Debris',
};
function tagLabel(tag: IssueTag): string {
  if (tag.subtype && TAG_SUBTYPE_LABELS[tag.subtype]) return TAG_SUBTYPE_LABELS[tag.subtype];
  return TAG_TYPE_META[tag.tagType]?.label ?? tag.tagType;
}
/** Tags scope to the current dataset like every other Cell Library list;
 *  the globe chip widens to all datasets. */
const showAllDatasetTags = ref(false);
/** Human tags only; model candidates live in the AI tab. */
const humanOpenTags = computed(() => tagStore.openTags.filter((t: IssueTag) => !isModelTag(t)));
const datasetTags = computed(() =>
  showAllDatasetTags.value ? humanOpenTags.value : humanOpenTags.value.filter((t: IssueTag) => !isCrossDatasetTag(t)));
/** Lane filter: Scythes work mergers, Tracers work extensions. */
const tagLane = ref<'all' | 'merger' | 'missing_branch'>('all');
const laneFilteredTags = computed(() =>
  tagLane.value === 'all' ? datasetTags.value : datasetTags.value.filter((t: IssueTag) => t.tagType === tagLane.value));
const thisDatasetOpenTagCount = computed(() =>
  humanOpenTags.value.filter((t: IssueTag) => !isCrossDatasetTag(t)).length);
function laneCount(lane: 'merger' | 'missing_branch'): number {
  return datasetTags.value.filter((t: IssueTag) => t.tagType === lane).length;
}

// ── AI candidates (AI tab) ───────────────────────────────────────────
// Model-seeded merger candidates, sorted hottest first. Rows reuse the
// scout-tag row chrome; resolve/delete go through the same store.
const aiOpenTags = computed(() => tagStore.openTags.filter((t: IssueTag) => isModelTag(t)));
const aiDatasetTags = computed(() => aiOpenTags.value.filter((t: IssueTag) => !isCrossDatasetTag(t)));
const aiResolvedTags = computed(() => tagStore.tags.filter((t: IssueTag) => t.status === 'resolved' && isModelTag(t)));
const showResolvedAiTags = ref(false);

/** Candidates clustered by cell (Amy: errors should group per neuron).
 *  Groups sort biggest first; rows inside sort hottest first. */
const aiGroups = computed(() => {
  const by = new Map<string, IssueTag[]>();
  for (const t of aiDatasetTags.value) {
    const k = t.segId ?? 'unknown';
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(t);
  }
  const groups = [...by.entries()].map(([root, tags]) => ({
    root,
    tags: [...tags].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0)),
  }));
  groups.sort((a, b) => b.tags.length - a.tags.length);
  return groups;
});
/** Expanded cells; every group starts open on the first load. */
const aiExpandedRoots = ref<Set<string>>(new Set());
let aiExpandSeeded = false;
watch(aiGroups, gs => {
  if (!aiExpandSeeded && gs.length) {
    aiExpandedRoots.value = new Set(gs.map(g => g.root));
    aiExpandSeeded = true;
  }
}, { immediate: true });
function aiGroupExpanded(root: string): boolean {
  return aiExpandedRoots.value.has(root);
}
function toggleAiGroup(root: string) {
  const next = new Set(aiExpandedRoots.value);
  if (next.has(root)) next.delete(root); else next.add(root);
  aiExpandedRoots.value = next;
}

/** Badge color matching the marker shader's ramp: cool blue rising to
 *  golden yellow (Amy's palette; orange is banned). */
function confColor(conf?: number): string {
  const c = Math.max(0, Math.min(1, ((conf ?? 1) - 0.2) / 0.8));
  const ch = (a: number, b: number) => Math.round((a + (b - a) * c) * 255);
  return `rgb(${ch(0.35, 1.0)}, ${ch(0.65, 0.84)}, ${ch(1.0, 0.15)})`;
}

/** Category icon slot. The model does not emit categories yet; when it
 *  does (modelData.category), or when a human re-types the candidate
 *  (subtype), the icon follows. */
function aiCategoryIcon(tag: IssueTag): string {
  const cat = tag.modelData?.category ?? tag.subtype;
  const icons: Record<string, string> = { snip: '✂️', hairball: '🧶', twins: '👯', debris: '🗑' };
  return (cat && icons[cat]) || '🤖';
}

/** Other datasets holding open AI candidates, for the empty state's
 *  one-click switch (the demo batches are minnie65 only, so a user on the
 *  retina would otherwise find a bare tab and no pointer onward). */
const aiElsewhere = computed(() => {
  const byCanon = new Map<string, number>();
  for (const t of aiOpenTags.value) {
    if (!t.dataset || !isCrossDatasetTag(t)) continue;
    const c = canonicalDataset(t.dataset);
    byCanon.set(c, (byCanon.get(c) ?? 0) + 1);
  }
  const out: { ds: DatasetEntry; count: number }[] = [];
  for (const [canon, count] of byCanon) {
    // ONE entry per canonical tag, preferring Live: the model's roots only
    // draw meshes on the rolling graph, so offering the frozen public entry
    // as well was offering a dead end (Amy).
    const matches = DATASETS.filter(ds => canonicalDataset(segLayerName(ds)) === canon)
      .sort((a, b) => Number(b.id.includes('live')) - Number(a.id.includes('live')));
    if (matches.length) out.push({ ds: matches[0], count });
  }
  return out;
});

async function switchToAiDataset(ds: DatasetEntry) {
  const ok = await switchToDataset(ds);
  if (ok) {
    activeDataset.value = ds.layers.find((l: any) => l.type === 'segmentation')?.name ?? '';
  }
}

/** Make the candidate's root visible in the first segmentation layer.
 *  Retried on a schedule: the first attempt can be eaten by the middleauth
 *  login popup the graphene layer triggers on a cold jump. */
function ensureSegVisible(segId: string) {
  const attempt = () => {
    try {
      // The ACTIVE seg layer: the first-seg-layer heuristic used to add the
      // root to the archived layer left behind by a dataset switch.
      const segLayer = currentSegLayer();
      const groupState = segLayer?.layer?.displayState?.segmentationGroupState?.value;
      if (groupState?.visibleSegments) {
        const seg = Uint64.parseString(segId);
        if (!groupState.visibleSegments.has(seg)) groupState.visibleSegments.add(seg);
      }
    } catch {}
  };
  attempt();
  for (const ms of [1500, 4000, 9000]) setTimeout(attempt, ms);
}

/** Jump to the candidate and bring up its proposed-split constellation. */
function jumpToAiTag(tag: IssueTag) {
  if (isCrossDatasetTag(tag)) return;
  jumpToTag(tag);
  if (tag.segId) ensureSegVisible(tag.segId);
  if (tag.modelData?.posRelUm?.length && tagStore.activeSplitTagId !== tag.id) {
    tagStore.toggleSplitOverlay(tag);
  }
}

/** Who may close a help request: the player who asked, and admins. */
function canResolve(req: HelpRequest): boolean {
  return backend.showAdminUi || (!!req.userId && req.userId === backend.userId);
}
/** A note longer than its two shown lines gets a Show more button. */
function noteIsLong(note: string): boolean {
  return note.length > 90 || note.includes('\n');
}

async function resolveReq(req: HelpRequest) {
  const ok = await helpStore.resolve(req.id);
  helpStore.refreshPending();
  if (ok) showSolved(req.id);
}

// A small success moment when a request is marked solved (Ames 2026-10-27:
// "a little success state for marked solved"). The request moves to Resolved
// at once; this card says so for a few seconds, in the Help tab and, when it
// was solved there, in the pop-out.
const solvedFlash = ref<string | null>(null);
let solvedTimer: ReturnType<typeof setTimeout> | null = null;
function showSolved(id: string) {
  solvedFlash.value = id;
  if (solvedTimer) clearTimeout(solvedTimer);
  solvedTimer = setTimeout(() => { solvedFlash.value = null; }, 4200);
}
onBeforeUnmount(() => { if (solvedTimer) clearTimeout(solvedTimer); });

function openResponseUrl(url: string) {
  if (url.startsWith('http')) {
    window.open(url, '_blank');
  }
}

/** Copy current neuroglancer viewer state URL to the response URL field. */
async function copyCurrentState() {
  // A short link others can open: the address is only a code for a view
  // kept in this browser (util/local_view.ts).
  try {
    responseUrl.value = (await mintShortStateLink().catch(() => null)) || fullViewUrl();
  } catch {
    responseUrl.value = '';
  }
}

function removeReq(req: HelpRequest) {
  helpStore.remove(req.id);
  helpStore.refreshPending();
}

// ── Working Links tab ────────────────────────────────────────────────
const linksSearch = ref('');
const showSaveLinkForm = ref(false);
const newLinkTitle = ref('');
const newLinkNote = ref('');
const newLinkPublic = ref(false);
const newLinkScreenshotUrl = ref('');
const showLinkScreenshotDialog = ref(false);
function onLinkScreenshotAttached(payload: { url: string }) {
  newLinkScreenshotUrl.value = payload.url;
}
const renamingLinkId = ref<string | null>(null);
const renamingLinkValue = ref('');
const linksOwnershipFilter = ref<'all' | 'mine' | 'shared'>('all');

const visibleLinks = computed<WorkingLink[]>(() => {
  const q = linksSearch.value.trim().toLowerCase();
  let list = linksStore.links;
  if (linksOwnershipFilter.value === 'mine') list = list.filter(l => l.userId === backend.userId);
  else if (linksOwnershipFilter.value === 'shared') list = list.filter(l => l.userId !== backend.userId);
  if (q) {
    list = list.filter(l =>
      (l.title || '').toLowerCase().includes(q) ||
      (l.note || '').toLowerCase().includes(q) ||
      (l.dataset || '').toLowerCase().includes(q));
  }
  // Starred first, then most recent
  return [...list].sort((a, b) => {
    if (a.starred !== b.starred) return a.starred ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
});

function getVisibleSegmentIds(): string[] {
  try {
    const viewer = (window as any)['viewer'];
    for (const ml of viewer?.layerManager?.managedLayers ?? []) {
      const layer = ml.layer;
      if (!layer) continue;
      // by the layer's own type: class names are renamed in the production build
      if (!String(layer.type || '').startsWith('segmentation')) continue;
      const visible = layer.displayState?.segmentationGroupState?.value?.visibleSegments;
      if (!visible) continue;
      const ids: string[] = [];
      for (const seg of visible) ids.push(seg.toString());
      return ids;
    }
  } catch {}
  return [];
}

async function submitNewLink() {
  if (!backend.userId) {
    alert('Log in to save working links.');
    return;
  }
  // The address is only a code for this browser (util/local_view.ts).
  const url = fullViewUrl();
  const pos = getViewerPosition();
  const id = await linksStore.add({
    title: newLinkTitle.value.trim() || `${getCurrentDatasetName() || 'View'} · ${new Date().toLocaleString()}`,
    note: newLinkNote.value.trim(),
    url,
    dataset: getCurrentDatasetName(),
    position: pos.length === 3 ? [pos[0], pos[1], pos[2]] : undefined,
    visibleSegments: getVisibleSegmentIds(),
    isPublic: newLinkPublic.value,
    screenshotUrl: newLinkScreenshotUrl.value || null,
  });
  if (id) {
    showSaveLinkForm.value = false;
    newLinkTitle.value = '';
    newLinkNote.value = '';
    newLinkPublic.value = false;
    newLinkScreenshotUrl.value = '';
  }
}

function startRename(link: WorkingLink) {
  renamingLinkId.value = link.id;
  renamingLinkValue.value = link.title;
}

async function commitRename(link: WorkingLink) {
  const v = renamingLinkValue.value.trim();
  if (v && v !== link.title) await linksStore.update(link.id, { title: v });
  renamingLinkId.value = null;
}

/** Parse the state JSON out of a saved link's URL hash, if any. */
function linkHashState(link: WorkingLink): any | null {
  try {
    const h = new URL(link.url, window.location.href).hash;
    if (!h.startsWith('#!')) return null;
    return JSON.parse(decodeURIComponent(h.slice(2)));
  } catch { return null; }
}

/** Stale link rescue: rebuild the view from the structured fields saved
 *  alongside the URL (dataset, position, segments) instead of trusting a
 *  hash that no longer describes a working state. */
async function openLinkStructured(link: WorkingLink, targetDs: any) {
  if (link.dataset && openElsewhere(link.dataset, link.visibleSegments?.[0], link.position)) return;
  if (targetDs && link.dataset && link.dataset !== activeDataset.value) {
    const ok = await switchToDataset(targetDs, {forJump: true});
    if (ok) activeDataset.value = link.dataset;
    await new Promise(r => setTimeout(r, 250));
  }
  const seg = link.visibleSegments?.[0] ?? '';
  const pos = link.position && link.position.length === 3 ? link.position : undefined;
  if (seg || pos) history.jumpToCell(seg, pos as any);
}

function openLink(link: WorkingLink) {
  // Old links can carry a stale origin from an earlier deployment; keep the
  // saved state but always stay on this app.
  let linkUrl = link.url;
  try {
    const u = new URL(link.url, window.location.href);
    linkUrl = window.location.origin + u.pathname + u.search + u.hash;
  } catch {}
  // A link whose hash is missing, unparseable, or has no segmentation layer
  // is stale (Amy: an old saved link opened the wrong dataset). Fall back to
  // the structured restore rather than loading a broken state.
  const state = linkHashState(link);
  const hasSeg = ((state?.layers ?? []) as any[]).some(
    l => typeof l?.type === 'string' && l.type.startsWith('segmentation'));
  const targetDs = link.dataset && findDatasetBySegName(link.dataset);
  if (link.dataset && (!state || !hasSeg)) {
    void openLinkStructured(link, targetDs || null);
    return;
  }
  const current = activeDataset.value;
  if (link.dataset && current && link.dataset !== current && targetDs) {
    // Another dataset opens in a new tab, so the work here stays (report 673).
    if (openInNewTab(linkUrl)) return;
    // Reuse the cross-dataset confirmation pattern (synthesize a HelpRequest-shaped object).
    jumpConfirmReq.value = {
      id: `link:${link.id}`,
      segId: link.visibleSegments[0] ?? '',
      position: link.position ?? [0, 0, 0],
      note: link.note,
      issueType: '',
      createdAt: link.createdAt,
      resolved: false,
      dataset: link.dataset,
    } as HelpRequest;
    jumpConfirmTargetDs.value = targetDs;
    jumpConfirmCopied.value = false;
    // Override: continue should navigate via the URL itself, not just the segment.
    pendingLinkOpen.value = { ...link, url: linkUrl };
    return;
  }
  // Same dataset: open URL directly (replaces current state)
  window.location.href = linkUrl;
}

const pendingLinkOpen = ref<WorkingLink | null>(null);

async function shareLinkToChat(link: WorkingLink) {
  // Post the title + a SHORT link. Saved links carry the whole viewer state
  // in the URL (KB of encoded JSON), which flooded the chat (Amy 2026-09-28);
  // shortenViewerUrl posts that state to the state server, like Share does.
  try {
    const { shortenViewerUrl } = await import('../util/state_link');
    const short = await shortenViewerUrl(link.url);
    if (!short) {
      flashJumpError('Could not make a short link for this view (try again after signing in). Nothing was posted.');
      return;
    }
    const chat = (await import('../store')).useChatStore();
    chat.sendMessage(`📎 ${link.title}\n${short}`);
  } catch (e) {
    console.warn('[workingLinks] share to chat failed:', e);
  }
}

function relativeTimeShort(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

// ── Drag ─────────────────────────────────────────────────────────────
const isDragging = ref(false);
const dragOffset = ref({ x: 0, y: 0 });
// Position is persisted alongside size (Amy: "saving my resizing but not
// placement"). The old off-screen worry is handled by clamping into the
// CURRENT viewport on load instead of by refusing to save.
// Saved with the viewport it was saved in, so a panel parked against the
// right edge of a 13" laptop stays against the right edge of a big display
// (it used to keep its raw left px, and the old clamp let all but 120px of it
// sit off screen: Amy 2026-09-25, MacBook to Cinema Display).
const CL_POS_KEY = 'nge_cell_library_pos_v1';
const panelPos = ref((() => {
  const fallback = { x: window.innerWidth / 2 - 220, y: 80 };
  try {
    const saved = JSON.parse(localStorage.getItem(CL_POS_KEY) || 'null');
    if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return fallback;
    let { x, y } = saved;
    if (Number.isFinite(saved.vw) && Number.isFinite(saved.w) && saved.x + saved.w / 2 > saved.vw / 2) {
      x = window.innerWidth - (saved.vw - saved.x);  // keep the same gap to the right edge
    }
    return { x, y };  // clampPanelPos() below makes it fully visible
  } catch { return fallback; }
})());

/** Keep the WHOLE panel inside the viewport. */
function clampPanelPos() {
  const w = panelWidth.value;
  const h = panelEl.value?.offsetHeight ?? resizedHeight.value ?? 300;
  const maxX = Math.max(12, window.innerWidth - w - 12);
  const maxY = Math.max(40, window.innerHeight - Math.min(h, window.innerHeight - 52) - 12);
  const x = Math.max(12, Math.min(panelPos.value.x, maxX));
  const y = Math.max(40, Math.min(panelPos.value.y, maxY));
  if (x !== panelPos.value.x || y !== panelPos.value.y) panelPos.value = { x, y };
}
function persistPos() {
  try {
    localStorage.setItem(CL_POS_KEY, JSON.stringify({
      ...panelPos.value, w: panelWidth.value, vw: window.innerWidth, vh: window.innerHeight,
    }));
  } catch { /* ignore */ }
}

function startDrag(e: MouseEvent) {
  isDragging.value = true;
  dragOffset.value = { x: e.clientX - panelPos.value.x, y: e.clientY - panelPos.value.y };
  const move = (ev: MouseEvent) => {
    panelPos.value = { x: ev.clientX - dragOffset.value.x, y: ev.clientY - dragOffset.value.y };
  };
  const up = () => {
    isDragging.value = false;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    clampPanelPos();
    persistPos();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

// ── Tab visibility (the hub was getting crowded) ─────────────────────
// Users hide the tabs they never use from the panel's own little settings
// popover. The active tab and deep-link targets always render.
const CL_TABS_KEY = 'nge_cell_library_tabs_v1';
/** The tab rows fold into one header naming the tab you are on (Ames
 *  2026-11-20: "collapse the top section so that if I'm in lost fragments,
 *  then I see lost fragments as the header for the cell library"). Kept. */
const CL_TABS_FOLD_KEY = 'nge_cl_tabs_folded_v1';
const tabsFolded = ref<boolean>((() => { try { return localStorage.getItem(CL_TABS_FOLD_KEY) === '1'; } catch { return false; } })());
function setTabsFolded(v: boolean) {
  tabsFolded.value = v;
  try { localStorage.setItem(CL_TABS_FOLD_KEY, v ? '1' : '0'); } catch { /* private mode */ }
}
const ALL_CL_TABS: { key: string; label: string }[] = [
  { key: 'mine',      label: 'My Cells' },
  { key: 'available', label: 'Available' },
  { key: 'claimed',   label: 'Claimed' },
  { key: 'all',       label: 'All' },
  { key: 'completed', label: 'Completed' },
  { key: 'help',      label: 'Help' },
  { key: 'teams',     label: 'Teams' },
  { key: 'tags',      label: 'Tags' },
  { key: 'ai',        label: 'AI' },
  { key: 'links',     label: 'My Links' },
  // Annotation Quests (Ames 2026-10-12): shown on datasets that have one.
  { key: 'quests',    label: 'Quests' },
  // The cast of the retina (Ames 2026-10-24): Retina only.
  { key: 'cast',      label: 'Meet the cells' },
];
/** Hidden by default (still in the gear picker): the tab bar was cropping
 *  at 9 tabs, and Completed is the least-visited (Amy 2026-08-17). */
const DEFAULT_HIDDEN_CL_TABS = ['completed', 'ai'];
const visibleTabs = ref<string[]>((() => {
  try {
    const saved = JSON.parse(localStorage.getItem(CL_TABS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) {
      // AI was hidden for everyone on 2026-09-26 (Amy); do it once for tab
      // lists saved before then. It stays available in the gear picker.
      // Teams arrived 2026-10-08: a tab list saved before then gets it once.
      // It stays removable in the gear picker.
      if (!localStorage.getItem('nge_cl_tabs_teams_added_v1')) {
        localStorage.setItem('nge_cl_tabs_teams_added_v1', '1');
        if (!saved.includes('teams')) { saved.push('teams'); localStorage.setItem(CL_TABS_KEY, JSON.stringify(saved)); }
      }
      // Cast arrived 2026-10-24: a tab list saved before then gets it once.
      if (!localStorage.getItem('nge_cl_tabs_cast_added_v1')) {
        localStorage.setItem('nge_cl_tabs_cast_added_v1', '1');
        if (!saved.includes('cast')) { saved.push('cast'); localStorage.setItem(CL_TABS_KEY, JSON.stringify(saved)); }
      }
      // Quests arrived 2026-10-12: a tab list saved before then gets it once.
      if (!localStorage.getItem('nge_cl_tabs_quests_added_v1')) {
        localStorage.setItem('nge_cl_tabs_quests_added_v1', '1');
        if (!saved.includes('quests')) { saved.push('quests'); localStorage.setItem(CL_TABS_KEY, JSON.stringify(saved)); }
      }
      if (!localStorage.getItem('nge_cl_tabs_ai_hidden_v1')) {
        localStorage.setItem('nge_cl_tabs_ai_hidden_v1', '1');
        const next = saved.filter((k: string) => k !== 'ai');
        if (next.length) { localStorage.setItem(CL_TABS_KEY, JSON.stringify(next)); return next; }
      }
      return saved;
    }
  } catch {}
  return ALL_CL_TABS.map(t => t.key).filter(k => !DEFAULT_HIDDEN_CL_TABS.includes(k));
})());
const showTabSettings = ref(false);
function toggleTab(key: string) {
  const set = new Set(visibleTabs.value);
  if (set.has(key)) { if (set.size > 1) set.delete(key); } // never hide the last one
  else set.add(key);
  visibleTabs.value = ALL_CL_TABS.map(t => t.key).filter(k => set.has(k));
  try { localStorage.setItem(CL_TABS_KEY, JSON.stringify(visibleTabs.value)); } catch {}
}
function tabShown(key: string): boolean {
  if (viewOnlyDataset.value) return key === 'links';
  return visibleTabs.value.includes(key) || filter.value === (key as any);
}

// A View Only dataset has no cells to claim, no help queue and no scout
// tags, so its library is the player's own saved links and nothing else
// (Ames 2026-10-06). Whatever asks for another tab lands on My Links.
const viewOnlyDataset = computed(() => {
  const raw = activeDataset.value;
  if (!raw) return false;
  const entry = findDatasetBySegName(raw)
    || DATASETS.find(d => canonicalDataset(segLayerName(d)) === canonicalDataset(raw));
  if (!entry) return false;
  const section = entry.section || (entry.group ? DATASET_GROUPS[entry.group]?.section : undefined);
  return section === 'viewonly';
});
watch([viewOnlyDataset, filter], () => {
  if (viewOnlyDataset.value && filter.value !== 'links') filter.value = 'links';
  if (viewOnlyDataset.value) showTabSettings.value = false;
}, { immediate: true });

// ── Resize ───────────────────────────────────────────────────────────
const MIN_PANEL_W = 340;
const MIN_PANEL_H = 260;

/**
 * Remembered panel size.
 *
 * This is a working surface people keep open for a whole session, so being
 * made to re-drag it to a usable size on every reload is a real annoyance.
 * Size is persisted; position deliberately is NOT — a saved position can end
 * up off-screen after a monitor or resolution change, whereas the default
 * centring is always reachable.
 */
const CL_SIZE_KEY = 'nge_cell_library_size_v1';

function loadSavedSize(): { w: number; h: number | null } {
  try {
    const raw = localStorage.getItem(CL_SIZE_KEY);
    if (!raw) return { w: 480, h: null };
    const s = JSON.parse(raw);
    // Clamp to the CURRENT viewport: a size saved on a big monitor must not
    // strand the panel off the edge of a laptop screen.
    const w = Math.max(MIN_PANEL_W, Math.min(Number(s.w) || 480, window.innerWidth - 24));
    const h = s.h == null ? null
      : Math.max(MIN_PANEL_H, Math.min(Number(s.h), window.innerHeight - 24));
    return { w, h };
  } catch { return { w: 480, h: null }; }
}

const saved = loadSavedSize();
const panelWidth = ref(saved.w);
// null = let content drive the height (capped by CSS max-height) until the
// user drags the corner, at which point we take over with an explicit height.
const resizedHeight = ref<number | null>(saved.h);

function persistSize() {
  try {
    localStorage.setItem(CL_SIZE_KEY, JSON.stringify({
      w: panelWidth.value, h: resizedHeight.value,
    }));
  } catch { /* quota or private mode */ }
}

/** The slim Lost Fragments box's own size (Ames 2026-11-20: "I want to be
 *  able to resize this box, period"). Kept apart from the full panel's. */
const ORPH_SLIM_KEY = 'nge_orph_slim_size_v1';
const ORPH_SLIM_MIN_W = 360, ORPH_SLIM_MIN_H = 56;
const orphSlimSize = ref<{ w: number | null; h: number | null }>((() => {
  try { const v = JSON.parse(localStorage.getItem(ORPH_SLIM_KEY) || 'null'); if (v) return { w: Number(v.w) || null, h: v.h == null ? null : Number(v.h) || null }; } catch { /* none kept */ }
  return { w: null, h: null };
})());

/** The slim quest box's own size too (Ames 2026-12-04: "make this box
 *  resizeable"): narrower than the bar's usual width if she likes. */
const QUEST_SLIM_KEY = 'nge_quest_slim_size_v1';
const QUEST_SLIM_MIN_W = 420;
const questSlimSize = ref<{ w: number | null; h: number | null }>((() => {
  try { const v = JSON.parse(localStorage.getItem(QUEST_SLIM_KEY) || 'null'); if (v) return { w: Number(v.w) || null, h: v.h == null ? null : Number(v.h) || null }; } catch { /* none kept */ }
  return { w: null, h: null };
})());

function startResize(e: MouseEvent) {
  e.stopPropagation();
  e.preventDefault();
  const startX = e.clientX;
  const startY = e.clientY;
  if (slimOrphan.value || slimQuest.value) {
    const size = slimOrphan.value ? orphSlimSize : questSlimSize, key = slimOrphan.value ? ORPH_SLIM_KEY : QUEST_SLIM_KEY;
    const minW = slimOrphan.value ? ORPH_SLIM_MIN_W : QUEST_SLIM_MIN_W;
    const box = (e.currentTarget as HTMLElement).closest('.nge-cl-panel') as HTMLElement | null;
    const w0 = box?.offsetWidth ?? SLIM_MIN_WIDTH, h0 = box?.offsetHeight ?? 80;
    const moveO = (ev: MouseEvent) => {
      size.value = {
        w: Math.max(minW, Math.min(window.innerWidth - panelPos.value.x - 8, w0 + (ev.clientX - startX))),
        h: Math.max(ORPH_SLIM_MIN_H, Math.min(window.innerHeight - panelPos.value.y - 8, h0 + (ev.clientY - startY))),
      };
    };
    const upO = () => {
      window.removeEventListener('mousemove', moveO);
      window.removeEventListener('mouseup', upO);
      try { localStorage.setItem(key, JSON.stringify(size.value)); } catch { /* private mode */ }
    };
    window.addEventListener('mousemove', moveO);
    window.addEventListener('mouseup', upO);
    return;
  }
  const startW = panelWidth.value;
  const panelEl = (e.currentTarget as HTMLElement).closest('.nge-cl-panel') as HTMLElement | null;
  const startH = resizedHeight.value ?? panelEl?.offsetHeight ?? 420;
  const move = (ev: MouseEvent) => {
    const maxW = window.innerWidth - panelPos.value.x - 12;
    const maxH = window.innerHeight - panelPos.value.y - 12;
    panelWidth.value = Math.max(MIN_PANEL_W, Math.min(maxW, startW + (ev.clientX - startX)));
    resizedHeight.value = Math.max(MIN_PANEL_H, Math.min(maxH, startH + (ev.clientY - startY)));
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    // Save on release rather than on every mousemove frame.
    persistSize();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

// Clamp once the panel has a real height, and again whenever the window
// changes size (moving the browser between displays fires resize too).
onMounted(() => requestAnimationFrame(clampPanelPos));
window.addEventListener('resize', clampPanelPos);
onBeforeUnmount(() => window.removeEventListener('resize', clampPanelPos));

// ── Slim view (Ames 2026-10-01) ───────────────────────────────────────────
// Jump to a cell and the library shrinks to that cell's one row, out of the
// way of the work; the caret in the top bar does the same by hand. Complete
// (or release) the cell, or press the row's caret, and the full panel beams
// back. Same collapse and expand as the Scout tag panel.
const slimSeg = ref<string | null>(null);
const slimCell = computed<CellRow | null>(() => {
  const seg = slimSeg.value;
  if (!seg) return null;
  const all = datasetScopedCells.value.filter(c => c.segId === seg);
  return all.find(c => c.status !== 'completed') ?? all[0] ?? null;
});
/** The slim bar with no cell on it: nothing claimed or jumped to yet, or the
 *  last claim just completed. It offers "Claim a new cell" (Ames 2026-10-21,
 *  report 191: "slim view on" with nothing to shrink to left the panel full). */
const slimEmpty = ref(false);
// Opened by the Sandbox Playing box to run its Save view, Skip or Complete:
// open slim, which the box hides, so nothing pops up over the view.
if ((window as any).__ngeCmQuietLibrary) { (window as any).__ngeCmQuietLibrary = false; slimEmpty.value = true; }
/** Slim on the Quests tab: the bar shows the quest cell you are on (toknow,
 *  report 288: "show current Quest cell in slim Cell Library when I select
 *  Quests tab"). */
const slimQuest = ref(false);
/** Slim on Lost Fragments (Ames 2026-11-19: the caret took her out of it and
 *  into My Cells): the bar keeps the fragment you are on. */
const slimOrphan = ref(false);
const slim = computed(() => slimCell.value !== null || slimEmpty.value || slimQuest.value || slimOrphan.value);
// With slim view on, opening the Quests tab while a quest is under way goes
// straight to that cell's slim bar (toknow, report 288).
watch(filter, f => {
  if (f === 'quests' && slimMode.value && questWork.active) { slimQuest.value = true; void nextTick(clampPanelPos); }
  else if (f !== 'quests') slimQuest.value = false;
  if (f === 'orphans' && slimMode.value) { slimOrphan.value = true; void nextTick(clampPanelPos); }
  else if (f !== 'orphans') slimOrphan.value = false;
});
/** The rows the cell list draws: one in the slim view, none on the empty bar. */
// Slim with no cell of its own draws none: never the whole tab on the bar
// (Ames 2026-11-13: two cells showed on the slim bar).
const listCells = computed(() => (slimCell.value ? [slimCell.value] : slim.value ? [] : shownCells.value));
const CELL_TABS = ['mine', 'all', 'available', 'completed', 'claimed', 'hunt', 'giants'];
/** The cell the caret shrinks to: the one on screen, else the claim being
 *  worked on, else your first claim. */
function currentCell(): CellRow | null {
  const cs = datasetScopedCells.value;
  return cs.find(c => c.segId === jumpedSegId.value && c.status !== 'completed')
    ?? cs.find(c => c.taskId != null && c.taskId === workingTaskId)
    ?? cs.find(c => isMyClaim(c) && c.status !== 'completed')
    ?? cs.find(c => c.segId === jumpedSegId.value)
    ?? null;
}
// Slim view is a mode the top bar caret turns on: while it is on, a jump
// shrinks the library to that cell. The slim row's caret turns it off again,
// so the library then stays open through jumps (Ames 2026-10-01).
const SLIM_MODE_KEY = 'nge_cl_slim_mode';
const slimMode = ref((() => { try { return localStorage.getItem(SLIM_MODE_KEY) === '1'; } catch { return false; } })());
function setSlimMode(on: boolean) {
  slimMode.value = on;
  try { localStorage.setItem(SLIM_MODE_KEY, on ? '1' : '0'); } catch { /* private mode */ }
}
function collapseToCurrent() {
  setSlimMode(true);
  if (filter.value === 'orphans') {
    showTabSettings.value = false;
    showHowTo.value = false;
    slimOrphan.value = true;
    void nextTick(clampPanelPos);
    return;
  }
  if (filter.value === 'quests') {
    showTabSettings.value = false;
    showHowTo.value = false;
    slimQuest.value = true;
    void nextTick(clampPanelPos);
    return;
  }
  // Nothing to shrink to yet: the bar alone, with "Claim a new cell".
  void collapseTo(currentCell());
}
// The library opens the way it was left (st0ck53y, report 306): slim stays
// slim once the claims are in. Opened to a given tab, or to complete a cell,
// it stays full, since it was opened for that.
onMounted(() => {
  if (slimMode.value && filter.value === 'orphans') { slimOrphan.value = true; void nextTick(clampPanelPos); return; }
  if (!slimMode.value || props.initialTab) return;
  const go = () => {
    if (slim.value || pendingCompleteRequest.value || !CELL_TABS.includes(filter.value)) return;
    void collapseTo(currentCell());
  };
  if (!backend.loading) { void nextTick(go); return; }
  const stop = watch(() => backend.loading, loading => { if (!loading) { stop(); go(); } });
});
/** The next cell "Claim a new cell" takes: the top of the Available tab. */
const nextAvailableCell = computed(() => libraryCells.value.find(c => c.status === 'pending' && !playSkipped.value.has(c.segId)) ?? null);
/** Cells skipped in Play this visit: back on the Available list for everyone,
 *  but not handed straight back to the player who skipped them. */
const playSkipped = ref<Set<string>>(new Set());
/** A paged list may hold no available cell yet while the server has more. */
const canClaimNew = computed(() => !!nextAvailableCell.value || (backend.tasksPaged && !backend.taskPages.available.done));
/** The top available cell, reading more of the paged list when the loaded
 *  part has none left (all claimed meanwhile, or held in the sheet). */
async function findNextAvailable(): Promise<CellRow | null> {
  for (let i = 0; i < 5 && !nextAvailableCell.value && backend.tasksPaged && !backend.taskPages.available.done; i++) {
    await backend.loadMoreTasks('available');
  }
  return nextAvailableCell.value;
}
const claimingNew = ref(false);
async function claimNewCell() {
  if (!canClaimNew.value || claimingNew.value) return;
  claimingNew.value = true;
  try {
    // A cell someone else already holds (Ames 2026-11-17: the top Retina cell
    // was a second copy of one a player held, so Claim and Skip both stopped
    // on "This cell is already claimed") is passed over for this visit and
    // the next one tried.
    for (let tries = 0; tries < 6; tries++) {
    const cell = await findNextAvailable();
    if (!cell) return;
    await claimCell(cell);
    await nextTick();
    if (!myOpenClaims.value.some(c => c.segId === cell.segId)
        && /already (claimed|completed)|claimed by another/i.test(claimError.value)) {
      claimError.value = '';
      const passed = new Set(playSkipped.value); passed.add(cell.segId); playSkipped.value = passed;
      continue;
    }
    // Claimed: the bar shows the new cell. Not claimed: the reason shows above.
    if (myOpenClaims.value.some(c => c.segId === cell.segId)) {
      // A cell with a start view opened it; one without still takes you there.
      if (!cell.startLink) jumpToCell(cell.segId, cell.nucCoords || cell.somaCoords, cell.nucleusId, false, cell.liveSegId);
      jumpedSegId.value = cell.segId;
      slimEmpty.value = false;
      slimQuest.value = false;
      slimOrphan.value = false;
      slimSeg.value = cell.segId;
      await nextTick();
      clampPanelPos();
    }
    return;
    }
  } finally { claimingNew.value = false; }
}
/** A short line on the slim bar: what to do with the cell in hand. */
/** "Your new cell": a short flash over the view when Pyr lands you on a
 *  cell (Ames 2026-11-10: "it should maybe have a temporary 'your new cell'
 *  type UI thing"). It names the cell and goes by itself. */
const startNote = ref('');
// Open to edit, from Ames's note for an edit (src/text_edit_links.ts): this dataset's how-to opens.
let stopTextEdit: (() => void) | null = null;
onMounted(() => {
  stopTextEdit = onTextEditAsked(key => {
    if (!key.startsWith('howto.') || key === 'howto.hunt' || key === 'howto.2d_tools') return;
    if (key === datasetHowToKey.value) { showHowTo.value = true; startNote.value = ''; }
    else startNote.value = 'That how-to belongs to another dataset. Switch to it, then open instructions to edit.';
  });
});
onBeforeUnmount(() => stopTextEdit?.());
const startNoteCell = ref('');
const startNoteKicker = ref('Teleport complete');
const startNoteMs = ref(4200);
const startNoteN = ref(0);
/** Where the note sits: centered over the 3D view (Ames 2026-11-20: "please
 *  center it over the 3D"), else the middle of the page. */
const startNotePos = ref<{ left: string; top: string } | null>(null);
function placeStartNote() {
  // The 3D panel: the one with projection parameters (as markers.ts finds it).
  let el: HTMLElement | null = null;
  try {
    const panels: any[] = (window as any).viewer?.display?.panels ? [...(window as any).viewer.display.panels] : [];
    el = (panels.find(p => p.projectionParameters && p.element)?.element as HTMLElement | undefined) ?? null;
  } catch { el = null; }
  const r = el?.getBoundingClientRect();
  startNotePos.value = r && r.width > 120 && r.height > 80
    ? { left: `${Math.round(r.left + r.width / 2)}px`, top: `${Math.round(Math.max(96, r.top + 28))}px` }
    : null;
}
let startNoteTimer: ReturnType<typeof setTimeout> | null = null;
function showStartNote(text: string, ms = 4200, cellName?: string, kicker = 'Teleport complete') {
  startNote.value = text;
  startNoteKicker.value = kicker;
  startNoteMs.value = ms;
  const c = currentCell();
  startNoteCell.value = cellName ?? (c ? (history.getNickname(c.segId) || c.liveSegId || c.segId) : '');
  placeStartNote();
  startNoteN.value++;
  if (startNoteTimer) clearTimeout(startNoteTimer);
  startNoteTimer = setTimeout(() => { startNote.value = ''; startNoteTimer = null; }, ms);
}
/** Play (util/play.ts): asked to play, so once the cells are in, show only
 *  the task in hand (the slim bar). Mapping goes to the player's open cell
 *  here, or claims the next one. Quests go to the Quests tab, which does the
 *  same with its own cells (questPlay). */
const questPlay = ref(0);
/** The dataset on screen, once its layer is there (up to 6 s after a switch). */
async function liveDatasetName(): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const n = getCurrentDatasetName();
    if (n) return n;
    await new Promise(res => setTimeout(res, 200));
  }
  return '';
}
/** Play is finding the cell: the panel stays out of sight until it is the slim
 *  row, so the full library never flashes up first (Ames 2026-11-13: "it still
 *  loads the large cell library before zipping it away in the chip"). */
const playOpening = ref(false);
let playOpeningTimer: ReturnType<typeof setTimeout> | null = null;
function playOpened() {
  playOpening.value = false;
  if (playOpeningTimer) { clearTimeout(playOpeningTimer); playOpeningTimer = null; }
}
/** Play on Lost Fragments: the tab opens the next one at each tick. */
const fragmentPlay = ref(0);
function playIfAsked() {
  const k = takePlayEnter();
  if (!k) return;
  // Lost Fragments plays in its own tab, full size, not the slim row.
  // Play shows the slim bar, as for cells and quests (Ames 2026-11-13).
  if (k === 'fragments') { setSlimMode(true); filter.value = 'orphans'; slimOrphan.value = true; fragmentPlay.value++; void nextTick(clampPanelPos); return; }
  playOpening.value = true;
  if (playOpeningTimer) clearTimeout(playOpeningTimer);
  playOpeningTimer = setTimeout(playOpened, 20000);
  // Play opens the slim row only, at once; the full library is a click away
  // (Ames 2026-11-13: "just load the chip and I can expand if I want").
  setSlimMode(true);
  const go = async () => { try { await goPlay(); } finally { playOpened(); } };
  const goPlay = async () => {
    setSlimMode(true);
    showTabSettings.value = false;
    showHowTo.value = false;
    if (k === 'quests') {
      filter.value = 'quests';
      slimQuest.value = true;
      questPlay.value++;
      await nextTick();
      clampPanelPos();
      return;
    }
    if (!CELL_TABS.includes(filter.value)) filter.value = 'available';
    // Play right after a dataset switch: the library can still be on the
    // dataset left behind, and took a Retina claim as the cell to play on the
    // Sandbox, switching back to Retina for it (Ames 2026-11-13, the Switch
    // Dataset's Start playing). Wait for the new dataset, catch the list up,
    // and play only a claim of the dataset on screen.
    const live = await liveDatasetName();
    if (live && canonicalDataset(live) !== canonicalDataset(activeDataset.value)) await loadCellsForActiveDataset();
    const here = (c: CellRow | null | undefined) => !!c && (!c.dataset || !live || canonicalDataset(c.dataset) === canonicalDataset(live));
    // Playing in sets: with no set under way here, claim one first (Annkri 2026-12-18).
    let newSet = false;
    if (setsHere.value && !setProgress.value?.left) {
      showStartNote(`Claiming a set of ${setSize()}`, 20000, '', 'Play in sets');
      newSet = await startSet();
    }
    const cur = currentCell();
    const inSet = (c: CellRow) => !setsHere.value || !playSetRec.value || playSetRec.value.ids.includes(c.taskId as number);
    const mine = cur && isMyClaim(cur) && cur.status !== 'completed' && here(cur) && inSet(cur) ? cur
      : myOpenClaims.value.find(c => here(c) && inSet(c)) ?? myOpenClaims.value.find(here);
    if (mine) {
      await stepToClaim(mine);
      await collapseTo(mine);
    } else await claimNewCell();
    if (!myOpenClaims.value.length) { startNote.value = ''; await collapseTo(null); return; }  // nothing claimed: the reason shows already
    const p = setProgress.value;
    if (setsHere.value && p) showStartNote(newSet ? `Your set of ${p.total}: cell 1` : `Your set: ${p.done} of ${p.total} done`, 4200, undefined, newSet ? 'Set claimed' : 'Teleport complete');
    else showStartNote(mine ? 'Your cell' : 'Your new cell');
    await nextTick();
    clampPanelPos();
  };
  if (!backend.loading) { void nextTick(go); return; }
  const stop = watch(() => backend.loading, loading => { if (!loading) { stop(); void go(); } });
}
onMounted(playIfAsked);
/** Cilia Quest lands you on a cell too: the same flash (AnnotationQuestsTab). */
const onPlayLanded = (e: Event) => { const d = (e as CustomEvent).detail || {}; showStartNote(d.title || 'Your quest cell', 4200, d.cell || ''); };
onMounted(() => document.addEventListener('nge:play-landed', onPlayLanded));
onBeforeUnmount(() => document.removeEventListener('nge:play-landed', onPlayLanded));
/** "Play here" on the Available and Quests tabs: Play on the dataset on screen. */
function playHere(k: PlayKind) { void startPlay(k, k === 'cells' ? datasetHere() : undefined); }
/** The library's one Play bar: what this tab plays, or the Play menu on a
 *  tab that plays nothing itself. Same button, same place, every tab. */
const playBar = computed<{ label: string; hint: string; go: () => void } | null>(() => {
  if (slim.value || !isLoggedIn.value) return null;
  const f = filter.value;
  if (f === 'available' && !viewOnlyDataset.value && availableCount.value > 0) {
    const ds = datasetHere();
    return { label: ds ? 'Play ' + mappingName(ds) : 'Play here', hint: setsPickable.value && playSets.on ? setHint.value : 'Claims a cell and takes you there. After each Complete, the next one.', go: () => playHere('cells') };
  }
  if (f === 'quests' && questsHere.value && canQuest()) {
    return { label: 'Play ' + (questPicked.key === QUEST_V2 ? 'Cilia Quest 2' : 'Cilia Quest'), hint: 'Opens a quest cell for you. After each Submit, the next one.', go: () => { void startPlay('quests'); } };
  }
  if (f === 'orphans' && orphansHere.value) {
    return { label: 'Play ' + (focusName() || 'Lost Fragments'), hint: 'Back to your fragment, or on to the next. After each Complete, the next one.', go: () => { void startPlay('fragments'); } };
  }
  return { label: 'Play', hint: 'Choose what to play. Nothing starts until you pick.', go: () => choosePlay() };
});
/** Skip: the cell goes back on the Available list and the next one is claimed. */
const skipping = ref(false);
async function playSkip(which?: CellRow) {
  if (skipping.value) return;
  if (play.on === 'quests') { document.dispatchEvent(new CustomEvent('nge:play-skip-quest')); return; }
  if (play.on === 'fragments') { document.dispatchEvent(new CustomEvent('nge:play-skip-fragment')); return; }
  const cell = which ?? currentCell();
  if (!cell || !isMyClaim(cell) || cell.status === 'completed') { await claimNewCell(); return; }
  skipping.value = true;
  try {
    const skipped = new Set(playSkipped.value); skipped.add(cell.segId); playSkipped.value = skipped;
    await releaseCell(cell, true);
    if (myOpenClaims.value.some(c => c.segId === cell.segId)) return;  // not released: the reason shows
    // Playing in sets: Skip swaps the cell for a fresh one, so the set stays whole.
    if (setsHere.value && cell.taskId != null && playSetRec.value?.ids.includes(cell.taskId as number)) {
      await claimNewCell();
      const fresh = myOpenClaims.value.find(c => c.segId === slimSeg.value);
      swapInSet(cell.taskId as number, fresh?.taskId as number | undefined);
      if (fresh) showStartNote('A fresh cell for your set');
      else await collapseTo(null);
      return;
    }
    const rest = myOpenClaims.value[0];
    if (rest) { await stepToClaim(rest); await collapseTo(rest); }
    else await claimNewCell();
    if (myOpenClaims.value.length) showStartNote('Your new cell');
    else await collapseTo(null);
  } finally { skipping.value = false; }
}
/** Stop: keep the task in hand and open the full library again. */
function playStop() {
  stopPlay();
}
/** Play stopped from anywhere (the top bar's stop button, the choice card):
 *  the full library comes back, with the cell in hand still claimed. */
const onPlayStopped = () => {
  startNote.value = '';
  // On the Sandbox the Playing box held the cell and the library was only
  // there, out of sight, to run its buttons: it closes rather than opening
  // full (Ames 2026-11-17: Stop playing "loaded cell library").
  if (document.body.classList.contains('nge-cm-owns')) { document.dispatchEvent(new CustomEvent('nge:close-cell-library')); return; }
  if (slim.value) expandAndStay();
};
onMounted(() => document.addEventListener('nge:play-stopped', onPlayStopped));
onBeforeUnmount(() => document.removeEventListener('nge:play-stopped', onPlayStopped));

/** Your open claims in this dataset, in list order: what "next" steps through. */
const myOpenClaims = computed(() => datasetScopedCells.value.filter(c => isMyClaim(c) && c.status !== 'completed'));
const slimClaimIndex = computed(() => myOpenClaims.value.findIndex(c => c.segId === slimSeg.value));

// ── Play in sets (Annkri in chat 2026-12-18) ────────────────────────────
// Play claims a set of cells at once and works through them; the last
// Complete ends the set instead of claiming the next cell. util/play.ts keeps
// the choice and the set (its claims and the ones completed) per dataset.
const setDs = computed(() => canonicalDataset(activeDataset.value || getCurrentDatasetName() || ''));
const playSetRec = ref<PlaySet | null>(null);
watch(setDs, ds => { playSetRec.value = ds ? loadPlaySet(ds) : null; }, { immediate: true });
function keepSet(s: PlaySet | null) {
  playSetRec.value = s;
  if (setDs.value) savePlaySet(s, setDs.value);
}
/** Playing mapping in sets on this dataset. */
const setsHere = computed(() => playSets.on && play.on === 'cells' && !!setDs.value && setsApply(datasetHere()));
/** Sets can be chosen on this dataset, playing or not: the choice under the
 *  library's Play bar, and "Make it a set" on the playing bar (Ames
 *  2026-12-18: "where should I see it? We have a new unified cell library/play
 *  system"). */
const setsPickable = computed(() => isLoggedIn.value && !!setDs.value && setsApply(datasetHere()));
const setHint = computed(() => {
  const p = countSet();
  return p?.left ? `Takes you back to your set: ${p.done} of ${p.total} done.` : `Claims a set of ${setSize()} and takes you to the first. Finish them all, then claim the next set.`;
});
/** The playing bar offers a set while you play one after another. */
const setOffer = computed(() => slim.value && play.on === 'cells' && !playSets.on && setsPickable.value && !completing.value
  && !slimEmpty.value && !!slimCell.value && isMyClaim(slimCell.value) && slimCell.value.status !== 'completed' && !slimCell.value.quest
  && (canClaimNew.value || !!countSet()?.left || !!setClaiming.value));
/** "Make it a set": the cell in hand and the others held stay, new ones fill
 *  the set up, and you stay where you are. */
async function makeSet() {
  if (setClaiming.value) return;
  if (!countSet()?.left && !await startSet()) return;
  setPlaySets(true);
}
/** How many cells a set holds here: 10, or the claim limit when lower. */
const setSize = () => Math.min(SET_SIZE, backend.claimLimitFor());
/** The set's count: done of total, and how many are still open. A claim
 *  released from the full library leaves the set. Held still while the
 *  claims reload, so the count never blinks. */
let lastSetProgress: { done: number; total: number; left: number } | null = null;
const setProgress = computed(() => {
  const s = playSetRec.value;
  if (!s || !setsHere.value) return (lastSetProgress = null);
  if (backend.loading && lastSetProgress) return lastSetProgress;
  return (lastSetProgress = countSet());
});
/** The set counted right now, also while the claims reload. */
function countSet(): { done: number; total: number; left: number } | null {
  const s = playSetRec.value;
  if (!s) return null;
  const open = new Set(myOpenClaims.value.map(c => c.taskId));
  const left = s.ids.filter(id => !s.done.includes(id) && open.has(id)).length;
  return { done: s.done.length, total: s.done.length + left, left };
}
/** Is this the set's last open cell? Asked as it completes, when the list may
 *  or may not have dropped it yet. */
function closesSet(id: number | string | null | undefined): boolean {
  const s = playSetRec.value;
  if (id == null || !s || !setsHere.value || !s.ids.includes(id as number)) return false;
  return !myOpenClaims.value.some(c => c.taskId !== id && s.ids.includes(c.taskId as number) && !s.done.includes(c.taskId as number));
}
const setFinished = computed(() => !!setProgress.value && setProgress.value.total > 0 && setProgress.value.left === 0);
watch(setProgress, p => { playSets.done = p?.done ?? 0; playSets.total = p?.total ?? 0; }, { immediate: true });
function markSetDone(id: number) {
  const s = playSetRec.value;
  if (!s || s.done.includes(id)) return;
  keepSet({ ...s, done: [...s.done, id] });
}
function swapInSet(old: number, fresh: number | undefined) {
  const s = playSetRec.value;
  if (!s) return;
  keepSet({ ...s, ids: fresh != null && !s.ids.includes(fresh) ? s.ids.map(id => id === old ? fresh : id) : s.ids.filter(id => id !== old) });
}
/** Claiming a set: how far along, for the bar's button. */
const setClaiming = ref<{ done: number; total: number } | null>(null);
/** Start a set: the cells already held here, then the top of Available up to
 *  the set's size, as Claim 10 does (a cell taken meanwhile is passed over). */
async function startSet(): Promise<boolean> {
  if (!isLoggedIn.value || setClaiming.value) return false;
  const size = setSize();
  const held = heldHere(await backend.loadMyActiveClaims());
  const n = size - held.length;
  if (n > 0) {
    const pick = () => libraryCells.value.filter(c => claimable(c) && !playSkipped.value.has(c.segId));
    for (let i = 0; i < 5 && pick().length < n + 2 && backend.tasksPaged && !backend.taskPages.available.done; i++) await backend.loadMoreTasks('available');
    const pool = pick().slice(0, n + 10);
    const want = Math.min(n, pool.length);
    setClaiming.value = { done: 0, total: want };
    let ok = 0, lastError = '';
    try {
      for (const c of pool) {
        if (ok >= want) break;
        const point = (c.claimPoint ?? parseCoords(c.somaCoords || c.nucCoords)) as ClaimPoint;
        const r = c.taskId ? { ok: await backend.claimTask(c.taskId), reason: backend.error } : await backend.claimCell(point, c.segId);
        if (r.ok) {
          ok++;
          syncCellToSheet('claim', c.segId, undefined, c.dataset).catch(showSheetError);
          setClaiming.value = { done: ok, total: want };
        } else {
          lastError = r.reason || 'Claim failed';
          if (/max \d+ claims/i.test(lastError)) break;
        }
      }
    } finally { setClaiming.value = null; }
    await backend.loadTasks();
    if (ok < want && lastError) claimError.value = ok ? `Claimed ${ok} of ${want} for your set. ${lastError}` : `No cells were claimed: ${lastError}`;
  }
  await nextTick();
  const ids = myOpenClaims.value.filter(c => !c.quest && c.taskId != null).map(c => c.taskId as number).slice(0, size);
  if (!ids.length) { keepSet(null); return false; }
  keepSet({ ds: setDs.value, ids, done: [], at: Date.now() });
  return true;
}
/** The last cell of the set is done: no new claim, and a celebration of its
 *  own (Ames 2026-12-18: "we need some celebration for completing the set of
 *  10"), drawn by AchievementToast, which offers the next set. */
function finishSet(cells: number) {
  if (slim.value) { slimSeg.value = null; slimEmpty.value = true; }
  backend.pendingCellCelebration = {
    totalCells: useUserStatsStore().stats.cellsSubmitted, imageUrl: nurroTrophy, segId: 'set-' + (playSetRec.value?.at ?? 0), kind: 'set', setCells: cells,
  };
}
/** "Claim the next set" on the empty bar. */
async function playNextSet() {
  if (!await startSet()) return;
  const first = myOpenClaims.value.find(c => playSetRec.value?.ids.includes(c.taskId as number));
  if (!first) return;
  await stepToClaim(first);
  await collapseTo(first);
  const p = setProgress.value;
  showStartNote(p ? `Your set of ${p.total}: cell 1` : 'Your new cell', 4200, undefined, 'Set claimed');
}
/** Slim view: go to your next claimed cell without opening the library
 *  (Ames 2026-10-01). switchToClaim saves the claim being left first. */
const steppingClaim = ref(false);
async function nextClaim() {
  const mine = myOpenClaims.value;
  if (steppingClaim.value || mine.length < 2 && slimClaimIndex.value === 0) return;
  if (!mine.length) return;
  await stepToClaim(mine[(slimClaimIndex.value + 1) % mine.length]);
}
/** After a Complete: go to the claim that followed the finished one in
 *  `before` (the list may not have dropped it yet). False = no claim left,
 *  or the jump did not happen. The full view stays open. */
async function nextClaimAfter(done: CellRow, before: CellRow[]): Promise<boolean> {
  if (done.taskId == null) return false;  // completeCell wrote nothing
  const at = before.findIndex(c => c.taskId === done.taskId);
  const open = new Set(myOpenClaims.value.map(c => c.taskId));
  const rest = before.filter(c => c.taskId !== done.taskId && open.has(c.taskId));
  if (!rest.length) return false;
  return stepToClaim(rest[Math.max(at, 0) % rest.length]);
}
async function stepToClaim(next: CellRow): Promise<boolean> {
  if (steppingClaim.value) return false;
  steppingClaim.value = true;
  try {
    completing.value = null;
    await switchToClaim(next);
    const went = jumpedSegId.value === next.segId;
    if (went && slim.value) slimSeg.value = next.segId;
    return went;
  } finally { steppingClaim.value = false; }
}
/** The slim row's caret: open up and stay open. */
function expandAndStay() {
  setSlimMode(false);
  expandFull();
}

// ── Back as it was after a refresh (Nseraf, report 232) ─────────────────
// F5, Ctrl+F5, Pyr's gem or "Reload now": the library comes back open, on
// the same tab, slimmed to the same cell. The note lives in this tab only
// (sessionStorage), is written as the page goes, and is dropped when the
// library is closed, so a closed library stays closed. ExtensionBar reads
// it to reopen the library; the slim part is restored here.
const REFRESH_KEY = 'nge_cl_on_refresh';
function rememberForRefresh() {
  try {
    sessionStorage.setItem(REFRESH_KEY, JSON.stringify({
      tab: filter.value, slimSeg: slimSeg.value, slimEmpty: slimEmpty.value, at: Date.now(),
    }));
  } catch { /* private window */ }
}
window.addEventListener('pagehide', rememberForRefresh);
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', rememberForRefresh);
  try { sessionStorage.removeItem(REFRESH_KEY); } catch { /* */ }
});
onMounted(async () => {
  let want: { slimSeg?: string | null; slimEmpty?: boolean; at?: number } | null = null;
  try { want = JSON.parse(sessionStorage.getItem(REFRESH_KEY) || 'null'); } catch { want = null; }
  try { sessionStorage.removeItem(REFRESH_KEY); } catch { /* */ }
  if (!want || Date.now() - (want.at || 0) > 30 * 60_000) return;
  if (want.slimEmpty) {
    slimEmpty.value = true;
    await nextTick();
    clampPanelPos();
    return;
  }
  if (!want.slimSeg) return;
  // The cells load after the panel opens: wait for that one to be listed.
  // A paged list may not hold it: ask for it once the list is in.
  let asked = false;
  for (let i = 0; i < 60; i++) {
    if (datasetScopedCells.value.some(c => c.segId === want!.slimSeg)) {
      slimSeg.value = want.slimSeg;
      await nextTick();
      clampPanelPos();
      return;
    }
    if (!asked && backend.tasksPaged && !backend.loading) { asked = true; void backend.findTasks(currentDatasetTag(), [want.slimSeg]); }
    await new Promise(r => setTimeout(r, 500));
  }
});
async function collapseTo(cell: CellRow | null) {
  if (cell ? slimSeg.value === cell.segId : slimEmpty.value) return;
  const el = panelEl.value;
  // Already slim (jumping from the slim row itself): nothing to shrink.
  // Out of sight (Play still finding the cell, or the Sandbox box owns the
  // row): no picture of the full library zips into it (Ames 2026-11-17:
  // Start playing "is still momentarily loading the cell library").
  const unseen = playOpening.value || document.body.classList.contains('nge-cm-owns');
  const ghost = el && !slim.value && !unseen ? snapshotPanel(el, '.nge-cl-list') : null;
  if (!CELL_TABS.includes(filter.value)) filter.value = 'mine';
  showTabSettings.value = false;
  showHowTo.value = false;
  slimSeg.value = cell ? cell.segId : null;
  slimEmpty.value = !cell;
  slimQuest.value = false;
  slimOrphan.value = false;
  await nextTick();
  clampPanelPos();
  if (!ghost || !el) return;
  if (!slim.value) { ghost.ghost.remove(); return; }
  const row = el.querySelector('.nge-cl-row');
  const parts = row ? [
    ...Array.from(row.querySelectorAll('.nge-cl-row-left, .nge-cl-row-actions > *')),
    ...Array.from(el.querySelectorAll('.nge-cl-slim-expand')),
  ] : Array.from(el.querySelectorAll('.nge-cl-slim-expand, .nge-cl-slim-claim'));
  morphIntoSlim(ghost, el, parts);
}
function expandFull() {
  if (!slimSeg.value && !slimEmpty.value && !slimQuest.value && !slimOrphan.value) return;
  // Hide the slim row before the full list renders (a long list takes a
  // moment), so the panel never flashes open ahead of the beam.
  if (panelEl.value && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    panelEl.value.style.clipPath = 'inset(0 0 100% 0)';
  }
  slimSeg.value = null;
  slimEmpty.value = false;
  slimQuest.value = false;
  slimOrphan.value = false;
  void nextTick(() => {
    clampPanelPos();
    // revealWithBeam waits for the panel to settle (the clamp above moves it
    // on the next render), so the light lands on the real border.
    if (panelEl.value) revealWithBeam(panelEl.value);
  });
}
// The slim view grows with the Complete form (link, notes, crosshair check)
// and with any error banner; keep the taller panel on screen.
watch(() => [completing.value?.key, claimError.value, jumpError.value], () => {
  if (slim.value) void nextTick(clampPanelPos);
});
// The cell left the list (released elsewhere, dataset switched): open up.
watch(slimCell, (c) => { if (!c && slimSeg.value) expandFull(); });
/** Jump from a cell row, then shrink to that row if the jump happened. */
async function onRowJump(cell: CellRow) {
  if (isMyClaim(cell)) await switchToClaim(cell);
  else {
    const left = await prepareJump(cell.segId);
    if (!left.ok) return;
    // A completed cell opens as it was finished, not as it started (Nseraf,
    // report 308: two pyramids merged showed the merged segment, not the two
    // final ones): its saved view, else its final segment.
    const done = cell.status === 'completed';
    const view = done ? taskById.value.get(cell.taskId as number)?.working_link : null;
    if (view && openStartLink(view)) jumpedSegId.value = cell.segId;
    else jumpToCell(cell.segId, cell.nucCoords || cell.somaCoords, cell.nucleusId, left.keep, (done && cell.finalSegId) || cell.liveSegId);
  }
  if (slimMode.value && jumpedSegId.value === cell.segId) void collapseTo(cell);
}
/** The slim row is its own drag handle (there is no top bar to grab). */
function onSlimMouseDown(e: MouseEvent) {
  if (!slim.value) return;
  if ((e.target as HTMLElement).closest('button, input, textarea, a, select, .nge-cl-row-name, .nge-cl-complete')) return;
  startDrag(e);
}

// The slim bar is wider than the full panel can be (Ames 2026-10-20: "this
// should be wider"), so the cell's ID shows whole beside its buttons.
const SLIM_MIN_WIDTH = 640;
/** Playing, the bar is wider by the X's room, so the ID still shows whole. */
const slimMinWidth = computed(() => SLIM_MIN_WIDTH + (play.on ? 60 : 0));
/** The tab you are on, by the name its button shows: the folded header. */
const currentTabName = computed(() => {
  const f = filter.value;
  if (f === 'orphans') return focusName() || orphanTitle;
  if (f === 'available') return availableLabel.value;
  if (f === 'hunt') return 'Hunt';
  if (f === 'giants') return 'Super Quests';
  return (ALL_CL_TABS.find(t => t.key === f) || { label: 'Cell Library' }).label;
});
const panelStyle = computed(() => slimOrphan.value ? {
  left: panelPos.value.x + 'px',
  top: panelPos.value.y + 'px',
  width: Math.min(orphSlimSize.value.w ?? slimMinWidth.value, window.innerWidth - panelPos.value.x - 8) + 'px',
  // The height is a floor: the checklist opens below, and the box grows to
  // show it (Ames 2026-11-20: "it should expand it down so I can fill in the
  // appropriate boxes").
  ...(orphSlimSize.value.h != null ? { minHeight: orphSlimSize.value.h + 'px' } : {}),
} : slimQuest.value && questSlimSize.value.w != null ? {
  left: panelPos.value.x + 'px',
  top: panelPos.value.y + 'px',
  width: Math.min(questSlimSize.value.w, window.innerWidth - panelPos.value.x - 8) + 'px',
  ...(questSlimSize.value.h != null ? { minHeight: questSlimSize.value.h + 'px' } : {}),
} : ({
  left: panelPos.value.x + 'px',
  top: panelPos.value.y + 'px',
  width: (slim.value
    ? Math.min(Math.max(panelWidth.value, slimMinWidth.value), window.innerWidth - panelPos.value.x - 8)
    : panelWidth.value) + 'px',
  ...(resizedHeight.value != null && !slim.value
    ? { height: resizedHeight.value + 'px', maxHeight: 'none' }
    : {}),
}));

// ── The Sandbox Playing box (src/sandbox_match.ts) ─────────────────────────
// Ames 2026-11-14: "combine these boxes, especially for newer players": on the
// Sandbox the Playing box holds Save view, Skip and Complete, and the slim row
// steps aside. The box asks here, by event, so each action runs exactly as the
// row's own button does; and it hears back what the row would show.
const CM_ACTION = 'nge:cm-cell-action';
const CM_STATE = 'nge:cm-cell-state';
/** The cell the box is showing: it says so (nge:cm-cell-ask) each time it changes. */
let cmShown: number | null = null;
function cmCell(taskId: number): CellRow | undefined {
  return myOpenClaims.value.find(c => c.taskId === taskId);
}
function onCmAction(e: Event) {
  const d = (e as CustomEvent).detail || {};
  const taskId = Number(d.taskId);
  // The box asking about a cell is showing it, whatever this panel heard before.
  if (taskId > 0) cmShown = taskId;
  const cell = cmCell(taskId);
  if (!cell) { cmTell(taskId, 'That cell is not one of your open claims.'); return; }
  if (d.action === 'save') void saveClaimView(cell);
  else if (d.action === 'skip') void playSkip(cell);
  else if (d.action === 'complete-open') openComplete(cell);
  else if (d.action === 'complete-cancel') { if (completing.value?.key === cellKey(cell)) completing.value = null; }
  else if (d.action === 'complete-check') { if (completing.value?.key === cellKey(cell)) void runCrosshairCheck(cell); }
  else if (d.action === 'complete-soma') {
    // The box's "Put them in the soma": the crosshairs to the cell's own
    // point (where it was claimed, in its soma), then the check again.
    const p = cell.claimPoint ?? parseCoords(cell.somaCoords || cell.nucCoords);
    if (p && (p[0] || p[1] || p[2])) {
      try { (window as any).viewer.navigationState.position.value = Float32Array.from(p as number[]); } catch { /* no viewer */ }
    }
    if (completing.value?.key === cellKey(cell)) setTimeout(() => void runCrosshairCheck(cell), 400);
  }
  else if (d.action === 'complete-submit') {
    if (completing.value?.key !== cellKey(cell)) return;
    completing.value.notes = String(d.notes || '').slice(0, 2000);
    void submitComplete(cell);
  }
}
function cmTell(taskId: number | null, problem?: string) {
  const c = completing.value;
  const cell = taskId != null ? cmCell(taskId) : undefined;
  const mine = c && cell && c.key === cellKey(cell);
  document.dispatchEvent(new CustomEvent(CM_STATE, { detail: {
    taskId,
    saving: taskId != null && savingView.value === taskId,
    saved: taskId != null && !!savedViewAt.value[taskId],
    savedText: cell ? savedAtLabel(cell).text : '',
    skipping: skipping.value,
    problem: problem || '',
    completing: mine ? { checking: c!.checking, ok: c!.ok, message: c!.message, minting: c!.minting, submitting: c!.submitting, link: !!c!.link && linkLooksValid(c!.link) } : null,
  } }));
}
watch([completing, savingView, savedViewAt, skipping], () => { if (cmShown != null) cmTell(cmShown); }, { deep: true });
function onCmAsk(e: Event) { const t = Number((e as CustomEvent).detail?.taskId); cmShown = t > 0 ? t : null; if (cmShown != null) cmTell(cmShown); }
onMounted(() => {
  document.addEventListener(CM_ACTION, onCmAction);
  document.addEventListener('nge:cm-cell-ask', onCmAsk);
  // Mounted after the box said which cell it shows: ask it to say again.
  document.dispatchEvent(new CustomEvent('nge:cm-library-ready'));
  document.addEventListener('nge:cl-expand', onExpandAsked);
});
/** Asked to show while slim (the top bar button, the box's cell icon): full. */
function onExpandAsked() { expandFull(); }
onBeforeUnmount(() => document.removeEventListener('nge:cl-expand', onExpandAsked));
onBeforeUnmount(() => {
  document.removeEventListener(CM_ACTION, onCmAction);
  document.removeEventListener('nge:cm-cell-ask', onCmAsk);
  document.dispatchEvent(new CustomEvent('nge:cm-library-gone'));
});
import { raceOpen, RACE_CELLS, RACE_NAME, raceClaimToOpen } from '../data/race-the-lab';
import { announceRaceDone, announceRaceEnded } from '../util/race_cheer';
</script>

<template>
  <Teleport to="body">
    <Transition name="nge-cl" appear>
      <div ref="panelEl" class="nge-cl-panel" :class="{ 'nge-cl-panel--slim': slim, 'nge-cl-panel--slimquest': slimQuest || slimOrphan, 'nge-cl-panel--slimorph': slimOrphan, 'nge-cl-panel--playx': slim && !!play.on, 'nge-cl-panel--opening': playOpening && !slim }" :style="panelStyle" @mousedown="onSlimMouseDown">
    <!-- "Your new cell" (showStartNote): over the view, for a moment. -->
    <Teleport to="body">
      <div v-if="startNote" :key="startNoteN" class="nge-cl-newcell" :style="{ animationDuration: startNoteMs + 'ms', ...(startNotePos || {}) }" role="status" aria-live="polite" @click="startNote = ''">
        <span class="nge-cl-newcell-ring" aria-hidden="true"></span>
        <span class="nge-cl-newcell-kicker">{{ startNoteKicker }}</span>
        <span class="nge-cl-newcell-title">{{ startNote }}</span>
        <span v-if="startNoteCell" class="nge-cl-newcell-id">{{ startNoteCell }}</span>
      </div>
    </Teleport>

        <!-- Hide the collapsed library while playing, whatever is played (Ames
             2026-12-01). The pill in the top bar brings it back; nothing stops. -->
        <button v-if="slim && play.on" class="nge-cl-slim-close" type="button" title="Hide. The pill in the top bar brings it back, and you keep playing." aria-label="Hide the Cell Library" @mousedown.stop @click.stop="emit('hide')">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>

        <!-- Top bar -->
        <div class="nge-cl-topbar" @mousedown="startDrag" :class="{ 'nge-cl-dragging': isDragging }">
          <!-- Shrink on the left, where the slim bar keeps its expand arrow
               (Ames 2026-10-20: "the shrink/expand arrow should be
               consistently left") -->
          <button class="nge-cl-caret" :class="{ 'nge-cl-caret--on': slimMode }"
                  :title="slimMode ? 'Slim view is on: jumping to a cell shrinks the library to that cell. Click to shrink now.' : 'Slim view: shrink the library to the cell you are working on'"
                  aria-label="Slim view" :aria-pressed="slimMode ? 'true' : 'false'" @mousedown.stop @click="collapseToCurrent">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <!-- Tabs folded: the title names the tab, "Cell Library: Lost
               Fragments" (Ames 2026-11-20: "it just says cell library :
               lost fragments or whatever tab you're in"). -->
          <div class="nge-cl-title" :class="{ 'nge-cl-title--tab': tabsFolded }">
            <img :src="neuronIcon" class="nge-cl-icon" /> CELL LIBRARY<template v-if="tabsFolded"><span class="nge-cl-title-sep">:</span> <span class="nge-cl-tabshead-name">{{ currentTabName }}</span></template>
          </div>
          <button v-if="tabsFolded" class="nge-cl-tabsfold nge-cl-tabsfold--out" aria-expanded="false" title="Show all the tabs" @mousedown.stop @click="setTabsFolded(false)">
            All tabs
            <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button v-if="!viewOnlyDataset" class="nge-cl-gear" title="Choose which tabs show" @mousedown.stop @click="showTabSettings = !showTabSettings">⚙</button>
          <button class="nge-cl-close" title="Close (Shift+L)" aria-label="Close the Cell Library" @mousedown.stop @click="emit('hide')">×</button>
        </div>

        <!-- Resolve celebration -->
        <Transition name="nge-cl-tagwin">
          <div v-if="tagSuccessToast" class="nge-cl-tagwin" @click="tagSuccessToast = false">
            <div class="nge-cl-tagwin-glyph" v-html="tagPinSvg"></div>
            <div class="nge-cl-tagwin-title">Success!</div>
            <div class="nge-cl-tagwin-sub">You solved the tagged tangle!</div>
          </div>
        </Transition>

        <!-- Per-user tab picker -->
        <div v-if="showTabSettings" class="nge-cl-tabsettings" @mousedown.stop>
          <div class="nge-cl-tabsettings-title">Tabs on this panel</div>
          <label v-for="t in ALL_CL_TABS" :key="t.key" class="nge-cl-tabsettings-row">
            <input type="checkbox" :checked="visibleTabs.includes(t.key)" @change="toggleTab(t.key)" />
            <span>{{ t.key === 'available' ? availableLabel : t.label }}</span>
          </label>
        </div>

        <!-- How to proofread this dataset's cells (Retina). -->
        <!-- In a box of its own with a picture, as the Cilia Quest's
             instructions are (Ames 2026-11-08). Admins still edit the steps
             (Celia 2026-10-20) and the picture in the game. -->
        <QuestInstructions v-if="datasetHowTo && showHowTo" :steps="datasetHowTo"
          :kicker="'Cell Library'" :title="howToTitle" :steps-key="datasetHowToKey"
          :image-key="datasetHowToKey + '.image'" :image="howToImage" :image-alt="howToImageAlt" :legend="[]"
          @close="showHowTo = false" />

        <!-- Filter tabs -->
        <!-- Tabs in three coloured groups: cells (cyan), community (gold),
             yours (violet). AI and Completed live in the gear picker. -->
        <div v-if="!tabsFolded" class="nge-cl-filters nge-cl-filters--grouped nge-cl-filters--foldable">
          <button class="nge-cl-tabsfold nge-cl-tabsfold--in" aria-expanded="true" title="Fold the tabs away: the header shows the tab you are on" aria-label="Fold the tabs away" @click="setTabsFolded(true)">
            <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <div v-if="!viewOnlyDataset" class="nge-cl-tabgroup nge-cl-tabgroup--cells">
            <div class="nge-cl-tabgroup-head">
              <span class="nge-cl-tabgroup-label">Cells</span>
              <span v-if="datasetHowTo || datasetInstructionsUrl || datasetCellTypesState || datasetTour" class="nge-cl-headlinks">
              <a v-if="datasetTour" class="nge-cl-howto" href="#" @click.prevent="startDatasetTour(activeDataset)"
                 title="Replay the guided tour of this dataset's cell types">tour</a>
              <a v-if="datasetHowTo" class="nge-cl-howto" :class="{ 'nge-cl-howto--open': showHowTo }" href="#" @click.prevent="openHowTo"
                 :title="filter === 'orphans' ? 'How to rescue a Lost Fragment' : 'How to proofread cells in this dataset'">instructions</a>
              <a v-else-if="datasetInstructionsUrl" class="nge-cl-howto" :href="datasetInstructionsUrl" target="_blank" rel="noopener"
                 title="How to proofread cells in this dataset (opens in a new tab)">instructions</a>
              <a v-if="datasetCellTypesState" class="nge-cl-howto" href="#" @click.prevent="openCellTypes"
                 title="Open a view with one example of each cell type in this dataset">cell types</a>
              </span>
            </div>
            <div class="nge-cl-tabgroup-row">
              <!-- Hunt candidates (the Hunt Builder), only while there are some: cells that may become a Hunt. -->
              <button v-if="huntCells.length" :class="{ active: filter === 'hunt', 'nge-cl-hunt-tab': true }" @click="filter = 'hunt'"
                      title="Hunt candidates: cells that may become a Hunt. Proofread one fully, to every end. A claim on one is let go 24 hours after you claim it, so the cell is not held up.">
                Hunt <b>{{ huntOpenCount }}</b>
              </button>
              <!-- Super Quests (Ames 2026-10-28): giant MEC interneurons, only on a dataset that has some. -->
              <button v-if="questCells.length" :class="{ active: filter === 'giants', 'nge-cl-giants-tab': true }" @click="filter = 'giants'"
                      title="Super Quests: giant interneurons that have never been mapped before. One can take weeks. You hold one at a time, beside your other claims, for up to 2 months. The number is the Super Quests open to claim.">
                Super Quests <b>{{ questOpenHere }}</b>
              </button>
              <button v-if="tabShown('mine')" :class="{ active: filter === 'mine' }" @click="filter = 'mine'"
                      title="Cells you have claimed, and cells you completed">
                My Cells <b>{{ myClaimCount + (orphansHere ? heldFragments.list.length : 0) }}</b>
              </button>
              <button v-if="tabShown('available')" :class="{ active: filter === 'available' }" @click="filter = 'available'"
                      :title="availableIsChallenge ? 'Bipolar cells (BCs) nobody has claimed yet: pick one and map it' : 'Cells nobody has claimed yet'">
                {{ availableLabel }} <b>{{ availableCount }}</b>
              </button>
              <button v-if="tabShown('claimed')" :class="{ active: filter === 'claimed', 'nge-cl-claimed-tab': true }" @click="filter = 'claimed'"
                      title="Cells anyone has claimed and is working on, yours included">
                Claimed <b>{{ claimedCount }}</b>
              </button>
              <button v-if="tabShown('all')" :class="{ active: filter === 'all' }" @click="filter = 'all'" title="Every cell in this dataset">
                All <b>{{ allCount }}</b>
              </button>
              <!-- Quests are cells you claim, so they sit with the cells (Ames 2026-10-13). -->
              <button v-if="tabShown('quests')" :class="{ active: filter === 'quests', 'nge-cl-quests-tab': true }" @click="filter = 'quests'"
                      :title="questsHere ? 'Annotation quests: mark the cilia on a starburst amacrine cell, without completing it. The number is the cells open to claim.' : 'Annotation quests are on Retina for now'">
                Quests <b v-if="questsHere && questState.loaded">{{ questOpenCount() }}</b>
              </button>
              <button v-if="castHere && tabShown('cast')" :class="{ active: filter === 'cast', 'nge-cl-cast-tab': true }" @click="filter = 'cast'"
                      title="One example cell of each retinal type, to turn in 3D, alone or all together">
                Meet the cells <b>{{ CAST.length }}</b>
              </button>
              <button v-if="orphansHere" :class="{ active: filter === 'orphans' && !fragmentFocus.group, 'nge-cl-orphans-tab': true }" @click="openFragmentsTab('')"
                      title="Lost Fragments: pieces of the retina nobody has traced yet. Tidy one up and record what it is (test site preview)">
                {{ orphanTitle }} <b v-if="orphanCount" title="Still to do">{{ orphanCount }}</b>
              </button>
              <!-- B/K Dendrites (Ames 2026-12-09): its own tab, the Lost Fragments tab with B/K in front. -->
              <button v-if="orphansHere" :class="{ active: filter === 'orphans' && fragmentFocus.group === 'bk', 'nge-cl-orphans-tab': true, 'nge-cl-bk-tab': true }" @click="openFragmentsTab('bk')"
                      title="B/K Dendrites: Lost Fragments a researcher picked because they may be pieces of giant amacrine cells">
                {{ BK_TITLE }} <b v-if="fragmentFocus.bkOpen" title="Still to do">{{ fragmentFocus.bkOpen }}</b>
              </button>
              <!-- Rogue Nuclei (Ames 2026-12-18): its own tab, the Lost Fragments tab with the nuclei in front. -->
              <button v-if="rogueTabHere" :class="{ active: filter === 'orphans' && fragmentFocus.group === 'rogue', 'nge-cl-orphans-tab': true, 'nge-cl-bk-tab': true, 'nge-cl-rogue-tab': true }" @click="openFragmentsTab('rogue')"
                      title="Rogue Nuclei: nuclei with no cell attached. Find each one's cell and tell the lab what it is (test site preview)">
                {{ ROGUE_TITLE }} <b v-if="fragmentFocus.rogueOpen" title="Still to do">{{ fragmentFocus.rogueOpen }}</b>
              </button>
              <!-- Glia Quest (Ames 2026-12-18): the lab's December glia, sorted, a point in each trunk. -->
              <button v-if="gliaCensusTabHere" :class="{ active: filter === 'orphans' && fragmentFocus.group === 'gliadec', 'nge-cl-orphans-tab': true, 'nge-cl-bk-tab': true, 'nge-cl-gliadec-tab': true }" @click="openFragmentsTab('gliadec')"
                      title="Glia Quest: is it a glia, then cut the fused ones apart">
                {{ GLIA_CENSUS_TAB_TITLE }} <b v-if="fragmentFocus.gliaOpen" title="Still to do">{{ fragmentFocus.gliaOpen.toLocaleString('en-US') }}</b>
              </button>
              <!-- Race the Lab (Ames 2026-11-30), on Retina while it runs: opens its card. -->
              <button v-if="castHere && raceShown" class="nge-cl-race-tab" @click="openRace"
                      title="Race the Lab: 18 Mystery Cells in the ganglion cell layer, until Wednesday">
                <span class="nge-cl-race-flag" aria-hidden="true"></span>Race the Lab
              </button>
              <button v-if="tabShown('completed')" :class="{ active: filter === 'completed' }" @click="filter = 'completed'">
                Completed <b>{{ completedCount }}</b>
              </button>
            </div>
          </div>
          <div class="nge-cl-tabgroup nge-cl-tabgroup--community" v-if="tabShown('help') || tabShown('tags') || tabShown('ai')">
            <span class="nge-cl-tabgroup-label">Community</span>
            <div class="nge-cl-tabgroup-row">
              <button v-if="tabShown('help')" :class="{ active: filter === 'help', 'nge-cl-help-tab': true }" @click="filter = 'help'"
                      title="Questions from other proofreaders">
                Help <b>{{ pendingHelp.length }}</b>
              </button>
              <button v-if="teamsHere && tabShown('teams')" :class="{ active: filter === 'teams', 'nge-cl-teams-tab': true }" @click="filter = 'teams'"
                      title="Two to four players on one cell, each working when they can">
                Teams <b v-if="teamInvites">{{ teamInvites }}</b>
              </button>
              <button v-if="tabShown('tags')" :class="{ active: filter === 'tags', 'nge-cl-tags-tab': true }" @click="filter = 'tags'"
                      title="Scout tags: spots someone flagged to cut or extend">
                Tags <b>{{ datasetTags.length }}</b>
              </button>
              <button v-if="tabShown('ai')" :class="{ active: filter === 'ai', 'nge-cl-ai-tab': true }" @click="filter = 'ai'">
                AI <b>{{ aiDatasetTags.length }}</b>
              </button>
            </div>
          </div>
          <div class="nge-cl-tabgroup nge-cl-tabgroup--mine" v-if="tabShown('links')">
            <div class="nge-cl-tabgroup-head">
              <span class="nge-cl-tabgroup-label">Yours</span>
              <!-- the tour link lives with the cell tabs; here they are gone -->
              <span v-if="viewOnlyDataset && datasetTour" class="nge-cl-headlinks">
                <a class="nge-cl-howto" href="#" @click.prevent="startDatasetTour(activeDataset)"
                   title="Replay the guided tour of this dataset's cell types">tour</a>
              </span>
            </div>
            <div class="nge-cl-tabgroup-row">
              <button :class="{ active: filter === 'links', 'nge-cl-links-tab': true }" @click="filter = 'links'"
                      title="Links you saved">
                My Links <b>{{ linksStore.links.length }}</b>
              </button>
            </div>
          </div>
        </div>

        <!-- Play: one bar, in this one place, on every tab (Ames 2026-12-14: "The play button should be consistently placed and styled"). -->
        <div v-if="playBar" class="nge-cl-play-here-row nge-cl-play-one">
          <button class="nge-cl-play-here" @click="playBar.go()" :title="playBar.hint">
            <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>{{ playBar.label }}
          </button>
          <span class="nge-cl-play-here-hint">{{ playBar.hint }}</span>
        </div>
        <!-- One at a time, or a set of 10: the same choice as the Play menu's (Annkri, Ames 2026-12-18). -->
        <div v-if="playBar && filter === 'available' && setsPickable && availableCount > 0 && !viewOnlyDataset" class="nge-cl-setpick" role="radiogroup" aria-label="How Play hands you cells">
          <button type="button" role="radio" :aria-checked="!playSets.on ? 'true' : 'false'" :class="{ on: !playSets.on }" @click="setPlaySets(false)">One after another</button>
          <button type="button" role="radio" :aria-checked="playSets.on ? 'true' : 'false'" :class="{ on: playSets.on }" @click="setPlaySets(true)">A set of {{ setSize() }}</button>
        </div>

        <!-- Search (not shown on Help / Links tabs) -->
        <div v-if="filter !== 'help' && filter !== 'links' && filter !== 'tags' && filter !== 'ai' && filter !== 'teams' && filter !== 'cast' && filter !== 'orphans'" class="nge-cl-search">
          <input
            v-model="search"
            placeholder="Search by ID, name, or notes..."
            class="nge-cl-search-input"
            @keydown.stop @keyup.stop @keypress.stop
          />
          <button v-if="filter === 'available' && isLoggedIn && (batchRoom > 0 || batchClaiming)"
                  class="nge-cl-btn nge-cl-batch-claim" :disabled="!!batchClaiming" @click="batchClaim"
                  :title="batchStart
                    ? `Claim ${batchStartName} and the available cells after it, ${Math.min(batchRoom, batchCandidates.length)} in all (up to ${backend.claimLimitFor()} at a time)`
                    : `Claim the next ${batchRoom} available cells in this list (up to ${backend.claimLimitFor()} at a time)`">
            <span v-if="batchClaiming" class="nge-cl-spin" />{{ batchClaiming ? `Claiming ${batchClaiming.done}/${batchClaiming.total}…` : batchStart ? batchFromLabel : `Claim ${batchRoom}` }}
          </button>
        </div>

        <!-- Search on Links tab -->
        <div v-if="filter === 'links'" class="nge-cl-search">
          <input
            v-model="linksSearch"
            placeholder="Search links by title, note, or dataset..."
            class="nge-cl-search-input"
            @keydown.stop @keyup.stop @keypress.stop
          />
        </div>


        <!-- ═══ HELP TAB ═══ -->
        <div v-if="heldShown.length" class="nge-cl-list nge-cl-frag-rows">
          <!-- Your Lost Fragments, as rows like your claimed cells (Ames
               2026-11-21: "You need an indicator for lost fragments in my
               cells", and they save the same way). -->
          <div v-for="f in heldShown" :key="'frag-' + f.id" class="nge-cl-row nge-cl-row--mine nge-cl-row--frag"
               :class="{ 'nge-cl-row--current': activeFragment.id === f.id }">
            <div class="nge-cl-row-left">
              <span class="nge-cl-pip nge-cl-pip--frag"></span>
              <div class="nge-cl-row-info">
                <div class="nge-cl-row-name" @click="copyId(bestRoot(f))" :title="bestRoot(f) !== f.id ? `Click to copy ${bestRoot(f)}. Updated after edits; it started as ${f.id}` : 'Click to copy ' + f.id">
                  <span>{{ nicknameOf(f.id) || bestRoot(f) }}</span>
                  <span v-if="copiedId === bestRoot(f)" class="nge-cl-copied">copied</span>
                  <span v-if="activeFragment.id === f.id" class="nge-cl-active-pill" title="The Lost Fragment you are working on. Save view saves your view to it.">Active</span>
                </div>
                <div class="nge-cl-row-meta">
                  <span class="nge-cl-badge nge-cl-badge--frag" :title="`A Lost Fragment you hold. You can have ${FRAGMENT_LIMIT} started at once; you have ${keptFragmentIds.length}.`">lost fragment</span>
                  <span class="nge-cl-claimer nge-cl-frag-group">{{ fragmentGroup(f.id) }}<template v-if="draftSteps(bestDraft(f))"> · {{ draftSteps(bestDraft(f)) }} of 3 steps</template></span>
                </div>
              </div>
            </div>
            <div class="nge-cl-row-actions">
              <button v-if="activeFragment.id === f.id" class="nge-cl-btn nge-cl-btn--saveview" :class="{ 'nge-cl-btn--saved': fragViewSaved === f.id }"
                      :disabled="fragViewSaving === f.id" @click="saveFragView(f.id)"
                      title="Save your current view (annotations, Highlight marks, layers, camera) to this fragment. It also saves by itself as you work.">
                <span v-if="fragViewSaving === f.id" class="nge-cl-spin" />{{ fragViewSaving === f.id ? 'Saving…' : fragViewSaved === f.id ? 'Saved ✓' : 'Save view' }}</button>
              <span v-else class="nge-cl-saved-at" :title="bestLink(f).at ? `View last saved ${new Date(bestLink(f).at).toLocaleString()}` : 'No view saved yet. It saves by itself a few seconds after you open it.'">{{ bestLink(f).at ? `Saved ${relativeTime(new Date(bestLink(f).at).toISOString())}` : 'Not saved yet' }}</span>
              <button class="nge-cl-btn nge-cl-btn--jump" :class="{ 'nge-cl-btn--jump-active': activeFragment.id === f.id }" @click="openHeldFragment(f.id)"
                      :title="activeFragment.id === f.id ? 'Fly back to it' : 'Open it in Lost Fragments, with its saved view'">↗</button>
              <button class="nge-cl-btn nge-cl-btn--release" @click="releaseHeldFragment(f.id)" title="Give it back for anyone to do. Your edits stay in the cell.">Release</button>
              <button class="nge-cl-btn nge-cl-btn--complete" @click="openHeldFragment(f.id, true)" title="Open its checklist to complete it">Complete</button>
            </div>
          </div>
        </div>
        <div v-if="filter === 'help'" class="nge-cl-list">

          <!-- Team mode: two or more players on one cell, live. -->
          <button v-if="teamsHere" class="nge-cl-help-open-btn nge-cl-team-btn" @click="teamUp"
                  title="Work on the cell in your view together with other players, live. You invite them by name.">
            <span class="nge-cl-help-open-plus">👥</span> Team up on this cell
          </button>
          <!-- Always-visible quick-add: submit a new help request from the top -->
          <!-- Collapsed by default: a permanently-open form at the top of the
               tab read as an alert rather than an action. -->
<div v-if="solvedFlash" class="nge-cl-solved" role="status" aria-live="polite">
            <span class="nge-cl-solved-check" aria-hidden="true">✓</span>
            <img :src="nurroCelebrate" class="nge-cl-solved-nurro" alt="" />
            <span class="nge-cl-solved-text"><b>Solved!</b> Thanks for closing the loop. It moved to Resolved.</span>
          </div>
          <button
            v-if="!helpFormOpen"
            class="nge-cl-help-open-btn"
            @click="toggleHelpForm"
            title="Ask another proofreader to look at a cell"
          >
            <span class="nge-cl-help-open-plus">+</span> Submit a help request
          </button>

          <div v-else class="nge-cl-help-quickadd">
            <div class="nge-cl-help-quickadd-title">
              Submit a help request
              <button class="nge-cl-help-collapse" @click="toggleHelpForm" title="Collapse">▾</button>
            </div>
            <!-- Two kinds of request: one that waits for a reply, and a live
                 one that asks someone to join your view now (Mentor mode). -->
            <div class="nge-cl-help-kind" role="radiogroup" aria-label="Kind of help">
              <button type="button" role="radio" :aria-checked="!newHelpLive ? 'true' : 'false'" class="nge-cl-help-kind-opt"
                      title="Your request waits in the Help tab. Someone replies when they can." @click="newHelpLive = false">Leave a request</button>
              <button type="button" role="radio" :aria-checked="newHelpLive ? 'true' : 'false'" class="nge-cl-help-kind-opt nge-cl-help-kind-opt--live"
                      title="Asks in chat for a player to join your view and help you now. You choose whether to accept who offers." @click="newHelpLive = true">🤝 Live help now</button>
            </div>
            <div v-if="newHelpLive" class="nge-cl-help-kind-note">Posts to chat. A player with production access can offer to join your view, and you accept or decline.</div>
            <label v-else class="nge-cl-help-tochat" title="Your request is also said in chat with a button that opens your view, so someone can look and answer there.">
              <input type="checkbox" v-model="newHelpToChat" />
              <span>Also post to chat</span>
            </label>
            <div class="nge-cl-help-quickadd-row">
              <input
                v-model="newHelpLink"
                class="nge-cl-help-segid-input"
                placeholder="Your view is attached when you send"
                @keydown.stop @keyup.stop @keypress.stop
                @input="newHelpError = ''"
              />
              <button
                class="nge-cl-help-segid-use"
                :disabled="newHelpLinkMinting"
                @click="saveHelpLink"
                title="The link is filled in for you, and made again from what you are looking at when you send. Click to remake it now."
              >{{ newHelpLinkMinting ? 'Saving…' : 'Refresh link' }}</button>
              <select
                v-model="newHelpIssue"
                class="nge-cl-help-issue-select"
                @keydown.stop
                title="Issue type"
              >
                <option v-for="t in HELP_ISSUE_TYPES" :key="t" :value="t">{{ t }}</option>
              </select>
            </div>
            <!-- Which annotation layers hold your marks: all of them unless
                 you say otherwise, in one dropdown so many layers do not grow
                 the form. The request's view carries every layer either way;
                 this tells the helper where to look. -->
            <div v-if="getAnnotationLayers().length > 0" ref="helpLayersEl" class="nge-cl-help-layers" @keydown.esc.stop="helpLayersOpen = false">
              <button type="button" class="nge-cl-help-layers-toggle" :aria-expanded="helpLayersOpen ? 'true' : 'false'"
                      aria-haspopup="true" title="Choose which annotation layers to point the helper at"
                      @click="helpLayersOpen = !helpLayersOpen">
                <span class="nge-cl-help-layers-summary">📐 {{ helpLayersSummary() }}</span>
                <span class="nge-cl-help-layers-caret" aria-hidden="true">▾</span>
              </button>
              <div v-if="helpLayersOpen" class="nge-cl-help-layers-menu" role="group" aria-label="Annotation layers to point the helper at">
                <label class="nge-cl-help-layers-item nge-cl-help-layers-item--all">
                  <input type="checkbox" :checked="newHelpAllLayers" @change="toggleAllHelpLayers" />
                  <span>All annotation layers</span>
                </label>
                <label v-for="layer in getAnnotationLayers()" :key="layer" class="nge-cl-help-layers-item" :title="layer">
                  <input type="checkbox" :checked="helpLayerOn(layer)" @change="toggleHelpLayer(layer)" />
                  <span>{{ layer }}</span>
                </label>
              </div>
            </div>
            <div class="nge-cl-help-quickadd-row">
              <input
                v-model="newHelpNote"
                class="nge-cl-help-note-input"
                placeholder="Describe what looks wrong, then press Enter…"
                @keydown.stop @keyup.stop @keypress.stop
                @keydown.enter.prevent="submitNewHelp"
                @input="newHelpError = ''"
              />
              <button
                v-if="!newHelpScreenshotUrl"
                class="nge-cl-help-shot-icon"
                @click="showHelpScreenshotDialog = true"
                title="Attach a screenshot of the current view"
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
                     stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 8h3l2-2.5h8L18 8h3v11H3z"/>
                  <circle cx="12" cy="13.5" r="3.8"/>
                </svg>
              </button>
              <button
                v-else
                class="nge-cl-help-shot-icon nge-cl-help-shot-icon--attached"
                @click="clearHelpScreenshot"
                title="Screenshot attached — click to remove"
              >✓</button>
              <button class="nge-cl-help-quickadd-submit" @click="submitNewHelp"
                      :title="newHelpLive ? 'Ask in chat for someone to join your view and help now' : 'Submit help request'">{{ newHelpLive ? 'Ask now' : 'Submit' }}</button>
            </div>
            <div v-if="newHelpScreenshotUrl" class="nge-cl-help-shot-preview nge-cl-help-shot-preview--sm">
              <img :src="newHelpScreenshotUrl" alt="Attached screenshot" />
              <button class="nge-cl-help-shot-remove" @click="clearHelpScreenshot" title="Remove screenshot">×</button>
            </div>
            <div v-if="newHelpError" class="nge-cl-help-create-err">{{ newHelpError }}</div>
          </div>

          <!-- Everyone's requests or only yours -->
          <div v-if="isLoggedIn" class="nge-cl-help-scope" role="group" aria-label="Which help requests to show">
            <button type="button" :class="{ active: helpScope === 'all' }" :aria-pressed="helpScope === 'all' ? 'true' : 'false'" @click="helpScope = 'all'">All requests <b>{{ pendingHelp.length }}</b></button>
            <button type="button" :class="{ active: helpScope === 'mine' }" :aria-pressed="helpScope === 'mine' ? 'true' : 'false'" @click="helpScope = 'mine'">Mine <b>{{ myOpenHelpCount }}</b></button>
          </div>

          <!-- Pending help requests -->
          <div v-if="scopedPendingHelp.length === 0 && resolvedHelp.length === 0" class="nge-cl-empty">
            {{ helpScope === 'mine' ? 'You have no help requests. Use the box above to ask for help.' : 'No help requests yet. Use the box above to submit one.' }}
          </div>
          <div v-else-if="scopedPendingHelp.length === 0" class="nge-cl-no-results">{{ helpScope === 'mine' ? 'None of your requests are open' : 'No pending requests' }}</div>

          <div
            v-for="group in pendingHelpByDataset"
            :key="group.dataset"
            class="nge-cl-help-ds-group"
            :class="{ 'nge-cl-help-ds-group--cross': !group.isCurrent }"
          >
            <!-- Dataset section header: shown with multiple groups, and ALSO
                 for a lone non-current group. Without it, requests that all
                 live in one other dataset auto-collapsed with no header to
                 expand them: count said 2, list showed nothing (Amy). -->
            <div
              v-if="hasMultipleHelpDatasets || !group.isCurrent"
              class="nge-cl-help-ds-header"
              @click="toggleDatasetGroup(group.dataset)"
            >
              <span
                class="nge-cl-help-ds-arrow"
                :class="{ 'nge-cl-help-ds-arrow--collapsed': !group.isCurrent && collapsedDatasets.has(group.dataset) }"
              >▾</span>
              <span class="nge-cl-help-ds-name" :title="group.label">{{ datasetHeading(group.dataset) }}</span>
              <span v-if="group.isCurrent" class="nge-cl-help-ds-tag nge-cl-help-ds-tag--current">viewing now</span>
              <button v-else class="nge-cl-help-ds-tag nge-cl-help-ds-tag--other nge-cl-help-ds-switch"
                      title="Switch the viewer to this dataset"
                      @click.stop="switchToDatasetGroup(group)">switch here</button>
              <span class="nge-cl-help-ds-count">{{ group.requests.length }}</span>
            </div>

            <!-- Requests: current dataset always shown; others only when expanded -->
            <template v-if="group.isCurrent || !collapsedDatasets.has(group.dataset)">
              <div
                v-for="req in group.requests"
                :key="req.id"
                :data-help-id="req.id"
                class="nge-cl-help-item"
                :class="{
                  'nge-cl-help-item--active': activeHelpId === req.id,
                  'nge-cl-help-item--cross': !group.isCurrent,
                }"
              >
                <div class="nge-cl-row">
                  <div class="nge-cl-row-left">
                    <span class="nge-cl-pip nge-cl-status--help"></span>
                    <div class="nge-cl-row-info">
                      <div class="nge-cl-row-name" @click="copyId(req.segId)" :title="'Click to copy ' + req.segId">
                        {{ req.segId }}
                        <span v-if="copiedId === req.segId" class="nge-cl-copied">copied</span>
                      </div>
                      <div class="nge-cl-row-meta">
                        <span class="nge-cl-badge nge-cl-status--help" :class="{ 'nge-cl-badge--live': isLiveHelp(req) }">{{ isLiveHelp(req) ? '🤝 ' + req.issueType : req.issueType }}</span>
                        <span v-if="req.userName" class="nge-cl-notes">by {{ req.userName }}</span>
                        <span class="nge-cl-notes">{{ relativeTime(req.createdAt) }}</span>
                      </div>
                      <div v-if="req.note" class="nge-cl-help-note" :class="{ 'nge-cl-help-note--expanded': expandedNotes.has(req.id) }" @click="toggleNoteExpand(req.id)">{{ req.note }}</div>
                      <!-- A long note shows two lines; say it opens (Ames 2026-10-21). -->
                      <button v-if="req.note && noteIsLong(req.note)" class="nge-cl-help-note-more" @click="toggleNoteExpand(req.id)">{{ expandedNotes.has(req.id) ? 'Show less' : 'Show more' }}</button>
                      <a v-if="req.viewUrl" class="nge-cl-response-link" href="#" @click.prevent="openResponseUrl(req.viewUrl)"
                         title="Load the view they were looking at">↗ Open their view</a>
                      <span v-if="req.annotationLayer" class="nge-cl-response-layer"
                            :title="req.viewUrl ? 'Their marks are in this annotation layer. Open their view to see it.' : 'They pointed at this annotation layer, but this request did not save their view.'">📐 {{ req.annotationLayer === 'All annotation layers' ? req.annotationLayer : (req.annotationLayer.includes(', ') ? 'Layers: ' : 'Layer: ') + req.annotationLayer }}</span>
                      <a v-if="req.screenshotUrl" :href="req.screenshotUrl" target="_blank" rel="noopener"
                         class="nge-cl-help-shot-thumb" :title="'Open full screenshot'">
                        <img :src="req.screenshotUrl" alt="Help screenshot" />
                      </a>
                    </div>
                  </div>
                  <div class="nge-cl-row-actions">
                    <button class="nge-cl-btn nge-cl-btn--jump nge-cl-btn--popout" :class="{ 'nge-cl-btn--jump-active': poppedHelpId === req.id }"
                            title="Open this request in its own window, easy to read" aria-label="Open in its own window"
                            @click="popOutReq(req)">⧉</button>
                    <button
                      class="nge-cl-btn nge-cl-btn--jump"
                      @click="jumpToReq(req)"
                      :title="!group.isCurrent ? `Switch to ${group.label} and jump` : 'Jump to segment'"
                    >↗</button>
                    <!-- Mentor mode: offer to join the asker's view. They accept or decline. -->
                    <button v-if="teamAllowed && isLiveHelp(req) && req.userId && req.userId !== backend.userId" class="nge-cl-btn nge-cl-btn--join"
                            :disabled="offeredTo.has(req.id)"
                            :title="offeredTo.has(req.id) ? 'Offer sent. Waiting for them to accept.' : `Offer to join ${req.userName || 'their'} view and help, live. They choose whether to accept.`"
                            @click="offerToJoin(req)">{{ offeredTo.has(req.id) ? 'Offered' : 'Join' }}</button>
                    <button class="nge-cl-btn nge-cl-btn--respond" @click="toggleResponseForm(req.id)" :title="respondingTo === req.id ? 'Cancel' : 'Respond'">
                      {{ respondingTo === req.id ? '▾' : '💬' }}
                    </button>
                    <!-- Only the player who asked, or an admin, closes a request; the
                         bare "Resolve" read as something everyone should press (Ames 2026-10-21). -->
                    <button v-if="canResolve(req)" class="nge-cl-btn nge-cl-btn--complete" @click="resolveReq(req)"
                            :title="req.userId === backend.userId ? 'Your question is answered: move it to Resolved for everyone' : 'Close this request for everyone: it moves to Resolved'">Mark solved</button>
                  </div>
                </div>

            <!-- Reply thread: one entry per help_responses row (each keeps its
                 own link / annotation layer / screenshot). -->
            <div v-if="req.responses && req.responses.length" class="nge-cl-response-display">
              <div v-for="resp in req.responses" :key="resp.id" class="nge-cl-response-item">
                <div class="nge-cl-response-label">💬 {{ resp.userName || 'Response' }}<span v-if="resp.resolved"> · resolved</span>:</div>
                <div v-if="resp.note" class="nge-cl-response-text">{{ resp.note }}</div>
                <a v-if="resp.url" class="nge-cl-response-link" @click.prevent="openResponseUrl(resp.url)" href="#">↗ View linked state</a>
                <span v-if="resp.annotationLayer" class="nge-cl-response-layer">📐 Layer: {{ resp.annotationLayer }}</span>
                <a v-if="resp.screenshotUrl" :href="resp.screenshotUrl" target="_blank" rel="noopener"
                   class="nge-cl-help-shot-thumb" title="Open full screenshot">
                  <img :src="resp.screenshotUrl" alt="Reply screenshot" />
                </a>
              </div>
              <button v-if="respondingTo !== req.id" class="nge-cl-btn nge-cl-btn--reply" @click="toggleResponseForm(req.id)">↩ Reply</button>
            </div>

            <!-- Inline response form (below existing thread) -->
            <div v-if="respondingTo === req.id && poppedHelpId !== req.id" class="nge-cl-response-form">
              <textarea
                v-model="responseNote"
                placeholder="Write your response... (Enter to submit, Shift+Enter for newline)"
                class="nge-cl-response-textarea"
                rows="3"
                @keydown.stop @keyup.stop @keypress.stop
                @keydown.enter.exact.prevent="submitResponse(req)"
              ></textarea>
              <div class="nge-cl-response-url-row">
                <input
                  v-model="responseUrl"
                  placeholder="Neuroglancer state URL (optional)"
                  class="nge-cl-response-input"
                  @keydown.stop @keyup.stop @keypress.stop
                />
                <button class="nge-cl-btn nge-cl-btn--copy-state" @click="copyCurrentState" title="Copy current viewer state URL">📋 State</button>
              </div>
              <select
                v-if="getAnnotationLayers().length > 0"
                v-model="responseAnnotationLayer"
                class="nge-cl-response-input"
              >
                <option value="">Select annotation layer (optional)</option>
                <option v-for="layer in getAnnotationLayers()" :key="layer" :value="layer">{{ layer }}</option>
              </select>
              <!-- Attach an (optionally annotated) screenshot to the reply,
                   same flow as the initial request. -->
              <button
                v-if="!responseScreenshotUrl"
                class="nge-cl-btn nge-cl-help-shot-btn"
                @click="showResponseScreenshotDialog = true"
                title="Attach a screenshot of the current view"
              >📷 Attach screenshot</button>
              <div v-else class="nge-cl-help-shot-preview">
                <img :src="responseScreenshotUrl" alt="Reply screenshot" />
                <button class="nge-cl-help-shot-remove" @click="clearResponseScreenshot" title="Remove screenshot">×</button>
              </div>
              <button
                class="nge-cl-btn nge-cl-btn--submit-response"
                :disabled="!responseNote.trim() && !responseScreenshotUrl"
                @click="submitResponse(req)"
              >Submit Response</button>
              <button
                v-if="canResolve(req)"
                class="nge-cl-btn nge-cl-btn--submit-response nge-cl-btn--resolve"
                :disabled="!responseNote.trim() && !responseScreenshotUrl"
                title="Send the reply and move the request to Resolved for everyone"
                @click="submitResponse(req, true)"
              >Reply and mark solved</button>
            </div>
              </div>
            </template>
          </div>

          <!-- Resolved section -->
          <div v-if="resolvedHelp.length > 0" class="nge-cl-help-resolved-header" @click="showResolved = !showResolved">
            <span class="nge-cl-help-resolved-arrow" :class="{ 'nge-cl-help-resolved-arrow--open': showResolved }">▸</span>
            Resolved ({{ resolvedHelp.length }})
          </div>
          <template v-if="showResolved">
            <div
              v-for="req in resolvedHelp"
              :key="req.id"
              :data-help-id="req.id"
              class="nge-cl-help-item"
              :class="{ 'nge-cl-help-item--active': activeHelpId === req.id }"
            >
              <div class="nge-cl-row nge-cl-row--done">
                <div class="nge-cl-row-left">
                  <span class="nge-cl-pip" style="background: #556;"></span>
                  <div class="nge-cl-row-info">
                    <div class="nge-cl-row-name" @click="copyId(req.segId)" :title="'Click to copy ' + req.segId">
                      {{ req.segId }}
                    </div>
                    <div class="nge-cl-row-meta">
                      <span class="nge-cl-badge" style="background: rgba(85,102,119,0.15); color: #889;">{{ req.issueType }}</span>
                      <span v-if="req.resolvedByName" class="nge-cl-notes" style="color: #7f8;">✓ {{ req.resolvedByName }}</span>
                      <span class="nge-cl-notes">{{ relativeTime(req.createdAt) }}</span>
                    </div>
                  </div>
                </div>
                <div class="nge-cl-row-actions">
                  <button class="nge-cl-btn nge-cl-btn--jump nge-cl-btn--popout" :class="{ 'nge-cl-btn--jump-active': poppedHelpId === req.id }"
                          title="Open this request in its own window, easy to read" aria-label="Open in its own window"
                          @click="popOutReq(req)">⧉</button>
                  <button class="nge-cl-btn nge-cl-btn--jump" @click="jumpToReq(req)" title="Jump to segment">↗</button>
                  <button class="nge-cl-btn nge-cl-btn--release" @click="removeReq(req)" title="Remove">×</button>
                </div>
              </div>
              <!-- Response display: one entry per help_responses row -->
              <div v-if="req.responses && req.responses.length" class="nge-cl-response-display">
                <div v-for="resp in req.responses" :key="resp.id" class="nge-cl-response-item">
                  <div class="nge-cl-response-label">{{ resp.userName || 'Response' }}<span v-if="resp.resolved"> · resolved</span>:</div>
                  <div v-if="resp.note" class="nge-cl-response-text">{{ resp.note }}</div>
                  <a v-if="resp.url" class="nge-cl-response-link" @click.prevent="openResponseUrl(resp.url)" href="#">↗ View linked state</a>
                  <span v-if="resp.annotationLayer" class="nge-cl-response-layer">📐 Layer: {{ resp.annotationLayer }}</span>
                  <a v-if="resp.screenshotUrl" :href="resp.screenshotUrl" target="_blank" rel="noopener"
                     class="nge-cl-help-shot-thumb" title="Open full screenshot">
                    <img :src="resp.screenshotUrl" alt="Reply screenshot" />
                  </a>
                </div>
              </div>
            </div>
          </template>

          <!-- connectome.quest resources -->
          <div class="nge-cl-quest">
            <div class="nge-cl-quest-title">Learn more at connectome.quest</div>
            <div class="nge-cl-quest-grid">
              <a
                v-for="res in CONNECTOME_QUEST_RESOURCES"
                :key="res.id"
                class="nge-cl-quest-link"
                :href="res.url"
                target="_blank"
                rel="noopener"
                :title="res.description"
              >
                <span class="nge-cl-quest-icon">{{ res.icon }}</span>
                <span class="nge-cl-quest-label">{{ res.label }}</span>
              </a>
            </div>
          </div>
        </div>

        <!-- ═══ TEAMS TAB (saved teams: two to four players on one cell) ═══ -->
        <div v-else-if="filter === 'teams' && teamsHere" class="nge-cl-list">
          <teams-tab />
        </div>

        <!-- ═══ QUESTS TAB (annotate a cell, apart from completing it) ═══ -->
        <div v-else-if="filter === 'quests'" class="nge-cl-list">
          <div v-if="questsHere && !slimQuest" class="nge-cl-questpick">
            <!-- Quest 1 is retired (Ames 2026-12-18): Quest 2 leads; Quest 1 stays one click away for a cell still held. -->
            <button :class="{ on: questPicked.key === QUEST_V2 }" @click="showQuest(QUEST_V2)">Cilia Quest 2</button>
            <button :class="{ on: questPicked.key !== QUEST_V2 }" class="nge-cl-questpick-old" @click="showQuest('retina_cilia')">Cilia Quest 1 <span class="nge-cl-questpick-new">Retired</span></button>
          </div>
          <annotation-quests-tab v-if="questsHere" :key="questPicked.key" :quest="questPicked.key" :slim="slimQuest" :play-enter="questPlay" />
          <div v-else class="nge-cl-empty nge-cl-quests-elsewhere">
            <div class="nge-cl-quests-elsewhere-text">Quests are on <b>{{ questDatasetName }}</b> for now. You are on <b>{{ datasetDisplayName(activeDataset || getCurrentDatasetName()) || 'another dataset' }}</b>.</div>
            <div v-if="questsLocked" class="nge-cl-quests-elsewhere-text">Unlock Level 1 ({{ questDatasetName }}) to take them.</div>
            <button v-else-if="questDatasetEntry" class="nge-cl-btn nge-cl-btn--claim nge-cl-quests-switch" @click="switchToQuestDataset"
                    title="Switch this view to the quests' dataset">Switch to {{ questDatasetName }}</button>
          </div>
          <button v-if="slimQuest" class="nge-cl-slim-expand" title="Full view" aria-label="Full view" @click="expandAndStay">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>

        <!-- ═══ CAST TAB (one example of each retinal cell type) ═══ -->
        <div v-else-if="filter === 'cast' && castHere" class="nge-cl-list">
          <retina-cast-tab />
        </div>

        <!-- ═══ ORPHAN SEGMENTS (mockup, test sites only) ═══ -->
        <div v-else-if="filter === 'orphans' && orphansHere" class="nge-cl-list">
          <!-- Glia Quest Stage 2 (Ames 2026-12-20: "Split fused glia") takes the tab's place. -->
          <glia-recheck v-if="fragmentFocus.group === 'gliadec' && gliaStage.n === 3" :slim="slimOrphan" />
          <glia-split-stage v-else-if="fragmentFocus.group === 'gliadec' && gliaStage.n === 2" :slim="slimOrphan" />
          <orphan-segments-tab v-else :play-tick="fragmentPlay" :slim="slimOrphan" />
          <button v-if="slimOrphan" class="nge-cl-slim-expand" title="Full view" aria-label="Full view" @click="expandAndStay">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>

        <!-- ═══ TAGS TAB (Scout tags: mergers / missing branches) ═══ -->
        <div v-else-if="filter === 'tags'" class="nge-cl-list">
          <div class="nge-cl-quest" style="margin-top: 0;">
            <div class="nge-cl-quest-title"><span class="nge-cl-tag-pin" v-html="tagPinSvg"></span> Scout tags</div>
            <div class="nge-cl-tags-hint">
              Drop tags with the <span class="nge-cl-tag-pin" v-html="tagPinSvg"></span> Tag Mode toolbar button: center the crosshair
              on a merger or a suspected missing branch and pick the type. Scythes
              jump to each open tag from here, fix it, and mark it resolved.
            </div>
          </div>

          <!-- Two separate questions, two rows (Amy: "are all these my current
               dataset? The 16 are in other dataset or is other a category?").
               Row 1 is WHERE: this dataset or every dataset. Row 2 is WHAT:
               tag type, counted within the chosen scope. -->
          <!-- The old "Show tags on the map" switch is gone: tag layers exist
               only while Scout Tag mode is open (Amy 2026-09-28). -->
          <div class="nge-cl-tags-hint" style="margin-top: 6px; margin-bottom: 8px;">
            Tags appear on the map while <b>Scout Tag mode</b> is open. Jump ↗ takes you to any tag.
          </div>
          <div class="nge-cl-tags-lanes">
            <span class="nge-cl-lanes-label">Dataset</span>
            <button :class="{ 'nge-cl-lane--active': !showAllDatasetTags }" @click="showAllDatasetTags = false"
                    title="Open tags on the dataset you are viewing">{{ datasetDisplayName(activeDataset) || 'This dataset' }} ({{ thisDatasetOpenTagCount }})</button>
            <button :class="{ 'nge-cl-lane--active': showAllDatasetTags }" @click="showAllDatasetTags = true"
                    title="Open tags on every dataset, including this one">🌐 All datasets ({{ humanOpenTags.length }})</button>
          </div>
          <div class="nge-cl-tags-lanes">
            <span class="nge-cl-lanes-label">Type</span>
            <button :class="{ 'nge-cl-lane--active': tagLane === 'all' }" @click="tagLane = 'all'">Any ({{ datasetTags.length }})</button>
            <button :class="{ 'nge-cl-lane--active': tagLane === 'merger' }" @click="tagLane = 'merger'"><img :src="scytheIcon" class="nge-cl-lane-icon" alt="" /> For Scythes ({{ laneCount('merger') }})</button>
            <button :class="{ 'nge-cl-lane--active': tagLane === 'missing_branch' }" @click="tagLane = 'missing_branch'"><img :src="tracerIcon" class="nge-cl-lane-icon" alt="" /> For Tracers ({{ laneCount('missing_branch') }})</button>
          </div>

          <div v-if="!laneFilteredTags.length" class="nge-cl-tags-hint" style="padding: 10px 0;">
            No open tags in this lane. The volume is momentarily unsuspicious.
          </div>

          <div v-for="(tag, tagIdx) in laneFilteredTags" :key="tag.id" class="nge-cl-help-item nge-cl-tag-card"
               :style="{ '--tag-color': TAG_TYPE_META[tag.tagType]?.pip ?? '#889' }">
            <div class="nge-cl-row">
              <div class="nge-cl-row-left">
                <span class="nge-cl-pip" :style="{ background: TAG_TYPE_META[tag.tagType]?.pip ?? '#889' }"></span>
                <div class="nge-cl-row-info">
                  <div class="nge-cl-row-name">
                    {{ tagLabel(tag) }}
                    <span v-if="tag.segId" class="nge-cl-notes"> · seg …{{ tag.segId.slice(-6) }}</span>
                  </div>
                  <div class="nge-cl-row-meta">
                    <span class="nge-cl-notes">{{ tag.position.join(', ') }}</span>
                    <span v-if="isCrossDatasetTag(tag)" class="nge-cl-badge" style="background: rgba(245,209,66,0.12); color: #f5d142;">{{ datasetDisplayName(tag.dataset) }}</span>
                    <span class="nge-cl-notes">{{ tag.userName || 'Anonymous' }} · {{ relativeTime(tag.createdAt) }}</span>
                  </div>
                  <div v-if="tag.note" class="nge-cl-notes" style="margin-top: 2px;">{{ tag.note }}</div>
                  <div v-if="tag.annotationLayer" class="nge-cl-notes" style="margin-top: 2px;">📐 {{ tag.annotationLayer }}</div>
                  <a v-if="tag.screenshotUrl" :href="tag.screenshotUrl" target="_blank" rel="noopener"
                     class="nge-cl-help-shot-thumb" title="Open full screenshot">
                    <img :src="tag.screenshotUrl" alt="Tag screenshot" />
                  </a>
                </div>
              </div>
              <div class="nge-cl-row-actions">
                <span class="nge-orbit-wrap"><OrbitDot :idx="tagIdx" :len="laneFilteredTags.length" /><button class="nge-cl-btn nge-cl-btn--jump" @click="jumpToTag(tag)"
                        :title="isCrossDatasetTag(tag) ? 'Switch to ' + datasetHeading(tag.dataset) + ' and jump' : 'Jump to location'">↗</button></span>
                <button class="nge-cl-btn nge-cl-btn--complete nge-cl-btn--tagdone" @click="resolveTagFun(tag, $event)" title="I fixed this! Claim the tag">✓</button>
                <template v-if="confirmDeleteTagId === tag.id">
                  <button class="nge-cl-btn nge-cl-btn--confirmdel" @click="confirmDeleteTag(tag)" title="Yes, delete this tag for everyone">Delete?</button>
                  <button class="nge-cl-btn" @click="confirmDeleteTagId = null" title="Keep the tag">✕</button>
                </template>
                <button v-else class="nge-cl-btn nge-cl-btn--release" @click="askDeleteTag(tag)" title="Delete this tag for everyone (use ✓ if it was fixed)">🗑</button>
              </div>
            </div>
          </div>

          <div class="nge-cl-help-resolved-toggle" @click="showResolvedTags = !showResolvedTags">
            {{ showResolvedTags ? '▾' : '▸' }} Resolved ({{ resolvedTags.length }})
          </div>
          <template v-if="showResolvedTags">
            <div v-for="tag in resolvedTags" :key="tag.id" class="nge-cl-help-item">
              <div class="nge-cl-row nge-cl-row--done">
                <div class="nge-cl-row-left">
                  <span class="nge-cl-pip" style="background: #556;"></span>
                  <div class="nge-cl-row-info">
                    <div class="nge-cl-row-name">{{ tagLabel(tag) }}</div>
                    <div class="nge-cl-row-meta">
                      <span v-if="tag.resolvedByName" class="nge-cl-notes" style="color: #7f8;">✓ {{ tag.resolvedByName }}</span>
                      <span class="nge-cl-notes">{{ relativeTime(tag.createdAt) }}</span>
                    </div>
                  </div>
                </div>
                <div class="nge-cl-row-actions">
                  <template v-if="confirmDeleteTagId === tag.id">
                    <button class="nge-cl-btn nge-cl-btn--confirmdel" @click="confirmDeleteTag(tag)" title="Yes, delete this tag for everyone">Delete?</button>
                    <button class="nge-cl-btn" @click="confirmDeleteTagId = null" title="Keep the tag">✕</button>
                  </template>
                  <button v-else class="nge-cl-btn nge-cl-btn--release" @click="askDeleteTag(tag)" title="Delete this tag for everyone">🗑</button>
                </div>
              </div>
            </div>
          </template>
        </div>

        <!-- ═══ AI TAB (model-detected merge-error candidates) ═══ -->
        <div v-else-if="filter === 'ai'" class="nge-cl-list">
          <div class="nge-cl-quest" style="margin-top: 0;">
            <div class="nge-cl-quest-title">🤖 AI-predicted reconstruction errors</div>
            <div class="nge-cl-ai-credit">from the Dorkenwald and Fuming model</div>
            <div class="nge-cl-ai-scale">
              <span class="nge-cl-ai-dot nge-cl-ai-dot--cool"></span>
              <div class="nge-cl-ai-scale-bar"></div>
              <span class="nge-cl-ai-dot nge-cl-ai-dot--hot"></span>
            </div>
            <div class="nge-cl-ai-scale-labels">
              <span>less confident</span>
              <span>more confident</span>
            </div>
            <div class="nge-cl-tags-hint" style="margin-top: 8px;">
              Jump ↗ to a candidate to see the proposed split as a red and blue
              point constellation, fix it, and mark it resolved.
            </div>
          </div>

          <div class="nge-cl-tags-lanes">
            <span class="nge-cl-notes" style="align-self: center;">{{ aiDatasetTags.length }} candidates on {{ aiGroups.length }} {{ aiGroups.length === 1 ? 'cell' : 'cells' }}</span>
            <button :class="{ 'nge-cl-lane--active': tagStore.aiLayerOn }"
                    :title="tagStore.aiLayerOn ? 'Hide AI candidate markers in the viewer' : 'Show AI candidate markers in the viewer'"
                    @click="tagStore.setAiLayerOn(!tagStore.aiLayerOn)">📍 Markers</button>
          </div>

          <div v-if="!aiDatasetTags.length" class="nge-cl-tags-hint" style="padding: 10px 4px;">
            No open AI candidates for this dataset.
            <template v-if="!aiElsewhere.length"> The model finds no fault here.</template>
          </div>
          <div v-if="!aiDatasetTags.length && aiElsewhere.length" class="nge-cl-tags-lanes">
            <button v-for="e in aiElsewhere" :key="e.ds.id"
                    class="nge-cl-lane--active"
                    :title="'Switch the viewer to ' + e.ds.label"
                    @click="switchToAiDataset(e.ds)">
              {{ SPECIES_ICONS[e.ds.species] }} Switch to {{ e.ds.shortLabel }} ({{ e.count }} candidates)
            </button>
          </div>

          <template v-for="g in aiGroups" :key="g.root">
            <div class="nge-cl-ai-group" @click="toggleAiGroup(g.root)"
                 :title="aiGroupExpanded(g.root) ? 'Collapse this cell' : 'Expand this cell'">
              <span class="nge-cl-ai-group-caret">{{ aiGroupExpanded(g.root) ? '▾' : '▸' }}</span>
              <span class="nge-cl-ai-group-name">🧠 Cell …{{ g.root.slice(-6) }}</span>
              <span class="nge-cl-notes">{{ g.tags.length }} {{ g.tags.length === 1 ? 'candidate' : 'candidates' }}</span>
              <button class="nge-cl-ai-group-heat"
                      :class="{ 'nge-cl-lane--active': tagStore.activeHeatRoots.includes(g.root) }"
                      :disabled="tagStore.heatLoadingRoot === g.root"
                      title="Heat layer: every window the model scored on this cell, cool to hot"
                      @click.stop="tagStore.toggleHeatLayer(g.root)">
                {{ tagStore.heatLoadingRoot === g.root ? '⏳' : '🔥' }} Heat
              </button>
            </div>
          <div v-for="(tag, tagIdx) in g.tags" v-show="aiGroupExpanded(g.root)" :key="tag.id" class="nge-cl-help-item">
            <div class="nge-cl-row">
              <div class="nge-cl-row-left">
                <span class="nge-cl-pip" :style="{ background: confColor(tag.confidence) }"></span>
                <div class="nge-cl-row-info">
                  <div class="nge-cl-row-name">
                    {{ aiCategoryIcon(tag) }} Cut
                    <span class="nge-cl-ai-conf" :style="{ color: confColor(tag.confidence) }">{{ Math.round((tag.confidence ?? 0) * 100) }}%</span>
                    <span v-if="tag.segId" class="nge-cl-notes"> · seg …{{ tag.segId.slice(-6) }}</span>
                  </div>
                  <div class="nge-cl-row-meta">
                    <span class="nge-cl-notes">{{ tag.position.join(', ') }}</span>
                    <span v-if="isCrossDatasetTag(tag)" class="nge-cl-badge" style="background: rgba(245,209,66,0.12); color: #f5d142;">{{ datasetDisplayName(tag.dataset) }}</span>
                  </div>
                </div>
              </div>
              <div class="nge-cl-row-actions">
                <span class="nge-orbit-wrap"><OrbitDot :idx="tagIdx" :len="g.tags.length" /><button class="nge-cl-btn nge-cl-btn--jump" @click="jumpToAiTag(tag)"
                        :disabled="isCrossDatasetTag(tag)"
                        :title="isCrossDatasetTag(tag) ? 'Switch to ' + datasetDisplayName(tag.dataset) + ' first' : 'Jump to location and preview the proposed split'">↗</button></span>
                <button class="nge-cl-btn nge-cl-btn--split"
                        :class="{ 'nge-cl-btn--split-active': tagStore.activeSplitTagId === tag.id }"
                        :disabled="!tag.modelData?.posRelUm?.length"
                        title="Toggle the model's proposed split overlay"
                        @click="tagStore.toggleSplitOverlay(tag)">✂</button>
                <button class="nge-cl-btn nge-cl-btn--complete nge-cl-btn--tagdone" @click="resolveTagFun(tag, $event)" title="I fixed this! Claim the tag">✓</button>
                <template v-if="confirmDeleteTagId === tag.id">
                  <button class="nge-cl-btn nge-cl-btn--confirmdel" @click="confirmDeleteTag(tag)" title="Yes, delete this candidate for everyone">Delete?</button>
                  <button class="nge-cl-btn" @click="confirmDeleteTagId = null" title="Keep the candidate">✕</button>
                </template>
                <button v-else class="nge-cl-btn nge-cl-btn--release" @click="askDeleteTag(tag)" title="Delete this candidate for everyone (use ✓ if it was fixed)">🗑</button>
              </div>
            </div>
          </div>

          </template>

          <div class="nge-cl-help-resolved-toggle" @click="showResolvedAiTags = !showResolvedAiTags">
            {{ showResolvedAiTags ? '▾' : '▸' }} Resolved ({{ aiResolvedTags.length }})
          </div>
          <template v-if="showResolvedAiTags">
            <div v-for="tag in aiResolvedTags" :key="tag.id" class="nge-cl-help-item">
              <div class="nge-cl-row nge-cl-row--done">
                <div class="nge-cl-row-left">
                  <span class="nge-cl-pip" style="background: #556;"></span>
                  <div class="nge-cl-row-info">
                    <div class="nge-cl-row-name">{{ aiCategoryIcon(tag) }} Cut · {{ Math.round((tag.confidence ?? 0) * 100) }}%</div>
                    <div class="nge-cl-row-meta">
                      <span v-if="tag.resolvedByName" class="nge-cl-notes" style="color: #7f8;">✓ {{ tag.resolvedByName }}</span>
                      <span class="nge-cl-notes">{{ relativeTime(tag.createdAt) }}</span>
                    </div>
                  </div>
                </div>
                <div class="nge-cl-row-actions">
                  <template v-if="confirmDeleteTagId === tag.id">
                    <button class="nge-cl-btn nge-cl-btn--confirmdel" @click="confirmDeleteTag(tag)" title="Yes, delete this candidate for everyone">Delete?</button>
                    <button class="nge-cl-btn" @click="confirmDeleteTagId = null" title="Keep the candidate">✕</button>
                  </template>
                  <button v-else class="nge-cl-btn nge-cl-btn--release" @click="askDeleteTag(tag)" title="Delete this candidate for everyone">🗑</button>
                </div>
              </div>
            </div>
          </template>
        </div>

        <!-- ═══ LINKS TAB ═══ -->
        <div v-else-if="filter === 'links'" class="nge-cl-list">

          <!-- Save current view form -->
          <Transition name="nge-slide">
            <div v-if="showSaveLinkForm" class="nge-cl-help-create">
              <div class="nge-cl-help-create-title">Save Current View</div>
              <div class="nge-cl-help-create-hint">
                Captures the current URL, dataset, position, and visible segments.
              </div>
              <input
                v-model="newLinkTitle"
                class="nge-cl-search-input"
                placeholder="Title (e.g. 'Tricky merge near soma')"
                @keydown.stop @keyup.stop @keypress.stop
                @keydown.enter.exact.prevent="submitNewLink"
              />
              <textarea
                v-model="newLinkNote"
                class="nge-cl-help-create-note"
                placeholder="Optional note..."
                rows="2"
                @keydown.stop @keyup.stop @keypress.stop
              ></textarea>
              <label class="nge-cl-link-public-row">
                <input type="checkbox" v-model="newLinkPublic" />
                Make public (anyone in the lab can see)
              </label>
              <!-- Optional picture of the view (Amy 2026-09-28), same capture
                   and pen dialog as help requests. -->
              <div v-if="newLinkScreenshotUrl" class="nge-cl-help-shot-preview nge-cl-help-shot-preview--sm">
                <img :src="newLinkScreenshotUrl" alt="Attached screenshot" />
                <button class="nge-cl-help-shot-remove" @click="newLinkScreenshotUrl = ''" title="Remove screenshot">×</button>
              </div>
              <div class="nge-cl-help-create-actions">
                <button v-if="!newLinkScreenshotUrl" class="nge-cl-help-create-cancel" @click="showLinkScreenshotDialog = true"
                        title="Attach a screenshot of the current view">📸 Screenshot</button>
                <button class="nge-cl-help-create-submit" @click="submitNewLink">💾 Save Link</button>
                <button class="nge-cl-help-create-cancel" @click="showSaveLinkForm = false">Cancel</button>
              </div>
            </div>
          </Transition>

          <!-- Ownership filter chips + Save new -->
          <div class="nge-cl-link-ownership">
            <button
              class="nge-cl-link-save-new"
              :class="{ active: showSaveLinkForm }"
              @click="showSaveLinkForm = !showSaveLinkForm"
              title="Save the current view as a working link"
            >+ Save new</button>
            <span class="nge-cl-link-ownership-divider"></span>
            <button :class="{ active: linksOwnershipFilter === 'all' }" @click="linksOwnershipFilter = 'all'">All</button>
            <button :class="{ active: linksOwnershipFilter === 'mine' }" @click="linksOwnershipFilter = 'mine'">Mine</button>
            <button :class="{ active: linksOwnershipFilter === 'shared' }" @click="linksOwnershipFilter = 'shared'">Shared</button>
          </div>

          <!-- Empty state -->
          <div v-if="visibleLinks.length === 0 && !showSaveLinkForm" class="nge-cl-empty">
            No saved links yet. Click <strong>+</strong> above to save the current view.
          </div>

          <!-- Link rows -->
          <div
            v-for="link in visibleLinks"
            :key="link.id"
            class="nge-cl-help-item nge-cl-link-item"
            :class="{ 'nge-cl-link-item--starred': link.starred }"
          >
            <div class="nge-cl-row">
              <div class="nge-cl-row-left">
                <span class="nge-cl-pip" :style="{ background: link.starred ? '#f5d142' : '#557' }"></span>
                <div class="nge-cl-row-info">
                  <div v-if="renamingLinkId === link.id" class="nge-cl-link-rename">
                    <input
                      v-model="renamingLinkValue"
                      class="nge-cl-search-input"
                      @keydown.stop @keyup.stop @keypress.stop
                      @keydown.enter.exact.prevent="commitRename(link)"
                      @blur="commitRename(link)"
                      ref="renameInput"
                      autofocus
                    />
                  </div>
                  <div v-else class="nge-cl-row-name nge-cl-link-title" @dblclick="startRename(link)" :title="'Double-click to rename · ' + link.title">
                    {{ link.title }}
                  </div>
                  <div class="nge-cl-row-meta">
                    <span v-if="link.dataset" class="nge-cl-badge" :style="{ background: 'rgba(120,140,255,0.12)', color: '#abf' }">{{ link.dataset }}</span>
                    <span v-if="link.userId !== backend.userId && link.userName" class="nge-cl-notes">by {{ link.userName }}</span>
                    <span v-if="link.isPublic" class="nge-cl-notes" style="color:#7f8;">🌐 public</span>
                    <span class="nge-cl-notes">{{ relativeTimeShort(link.createdAt) }}</span>
                  </div>
                  <div v-if="link.note" class="nge-cl-help-note">{{ link.note }}</div>
                  <a v-if="link.screenshotUrl" :href="link.screenshotUrl" target="_blank" rel="noopener"
                     class="nge-cl-help-shot-thumb" title="Open full screenshot">
                    <img :src="link.screenshotUrl" alt="Screenshot of this view" />
                  </a>
                </div>
              </div>
              <div class="nge-cl-row-actions">
                <button class="nge-cl-btn nge-cl-btn--jump" @click="openLink(link)" title="Open link in viewer">↗</button>
                <button class="nge-cl-btn" @click="linksStore.toggleStar(link.id)" :title="link.starred ? 'Unstar' : 'Star'">
                  {{ link.starred ? '★' : '☆' }}
                </button>
                <button class="nge-cl-btn" @click="startRename(link)" title="Rename">✏️</button>
                <button class="nge-cl-btn" @click="shareLinkToChat(link)" title="Share to chat">💬</button>
                <button
                  v-if="link.userId === backend.userId"
                  class="nge-cl-btn nge-cl-btn--release"
                  @click="linksStore.remove(link.id)"
                  title="Delete"
                >×</button>
              </div>
            </div>
          </div>
        </div>

        <!-- ═══ CELL TABS ═══ -->
        <!-- Loading -->
        <div v-else-if="(loading || backend.loading) && cells.length === 0" class="nge-cl-loading">Loading cells...</div>

        <!-- Empty state -->
        <div v-else-if="cells.length === 0" class="nge-cl-empty">
          <p>No cells loaded yet.</p>
          <p v-if="!queue.sheetUrl" class="nge-cl-hint">Open Brain Quest first and load a quest sheet.</p>
        </div>

        <!-- Cell list -->
        <div v-else ref="cellListEl" class="nge-cl-list">
          <!-- Claim error banner -->
          <div v-if="jumpError" class="nge-cl-error-banner" @click="jumpError = ''">{{ jumpError }}</div>
          <div v-if="chooseClaim" class="nge-cl-limit">
            <div class="nge-cl-limit-head">
              Which of your claims did you finish? Click Complete on it below.
              <span class="nge-cl-error-dismiss" @click="chooseClaim = false">×</span>
            </div>
          </div>
          <div v-if="claimLimit" class="nge-cl-limit">
            <div class="nge-cl-limit-head">
              You hold {{ claimLimit.length }} claims, the most allowed. Release one to claim this cell.
              <span class="nge-cl-error-dismiss" @click="dismissClaimLimit">×</span>
            </div>
            <div v-for="t in claimLimit" :key="t.id" class="nge-cl-limit-row">
              <span>{{ heldLabel(t) }}</span>
              <button class="nge-cl-btn nge-cl-limit-release" :disabled="releasing.has(String(t.id))" @click="releaseHeld(t)">
                <span v-if="releasing.has(String(t.id))" class="nge-cl-spin" />{{ releasing.has(String(t.id)) ? 'Releasing…' : 'Release' }}
              </button>
            </div>
          </div>
          <div v-if="claimError" class="nge-cl-error-banner" @click="claimError = ''">
            {{ claimError }}
            <span class="nge-cl-error-dismiss">×</span>
          </div>
          <div v-if="backend.loading && filter !== 'mine'" class="nge-cl-more"><span><span class="nge-cl-spin" /> Loading the rest of the cells...</span></div>
          <div v-if="filteredCells.length === 0 && filter === 'mine' && !slim && !heldShown.length" class="nge-cl-no-results">
            No claimed cells yet. Claim cells from the All or {{ availableLabel }} tabs!
          </div>
          <div v-else-if="filteredCells.length === 0 && filter === 'available' && !search.trim() && !backend.loading && !slim" class="nge-cl-no-results">
            <template v-if="availableIsChallenge">No bipolar cells left to claim in <strong>{{ currentDatasetLabel }}</strong>.</template>
            <template v-else>No available cells in <strong>{{ currentDatasetLabel }}</strong>.</template>
            <template v-if="suggestedClaimDataset">
              <br />Switch to <strong>{{ suggestedClaimDataset }}</strong> to claim a cell.
            </template>
          </div>
          <div v-else-if="filteredCells.length === 0 && !backend.loading && !slim" class="nge-cl-no-results">No matching cells</div>

          <div v-if="filter === 'giants' && !slim" class="nge-cl-giants-intro">
            Help discover giant interneurons. These cell types have never been mapped before!
            You may hold one Super Quest at a time for up to 2 months.
            Pyr counts your active time on it, which helps the lab learn how long these cells take.
            For more info, see <a :href="SUPER_QUEST_BLOG" target="_blank" rel="noopener">the Super Quests blog post</a>.
          </div>
          <!-- The Cell Library's neuron stays on the slim bar (Ames 2026-10-20) -->
          <img v-if="slim" :src="neuronIcon" class="nge-cl-icon nge-cl-slim-icon" alt="" aria-hidden="true" />
          <button v-if="slim" class="nge-cl-slim-expand" title="Full view" aria-label="Full view" @click="expandAndStay">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button v-if="false" class="nge-cl-slim-next" :disabled="steppingClaim"
                  :title="slimClaimIndex >= 0 ? `Next claimed cell (this is ${slimClaimIndex + 1} of ${myOpenClaims.length})` : `Go to your claimed cells (${myOpenClaims.length})`"
                  aria-label="Next claimed cell" @click="nextClaim">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <!-- The empty slim bar: nothing to work on, so offer the next cell. -->
          <div v-if="slimEmpty && setsHere && (setFinished || !myOpenClaims.length)" class="nge-cl-slim-claim-row">
            <button class="nge-cl-btn nge-cl-btn--claim nge-cl-slim-claim" :disabled="!canClaimNew || !!setClaiming || !isLoggedIn"
                    :title="canClaimNew ? `Claims ${setSize()} cells from the top of the ${availableLabel} tab and takes you to the first` : `No unclaimed cells left in ${currentDatasetLabel}. Open the full view to switch datasets.`"
                    @click="playNextSet">{{ setClaiming ? `Claiming ${setClaiming.done} of ${setClaiming.total}…` : canClaimNew ? `＋ Claim the next ${setSize()}` : 'No cells left to claim here' }}</button>
          </div>
          <div v-else-if="slimEmpty && !myOpenClaims.length" class="nge-cl-slim-claim-row">
            <button class="nge-cl-btn nge-cl-btn--claim nge-cl-slim-claim" :disabled="!canClaimNew || claimingNew || !isLoggedIn"
                    :title="!isLoggedIn ? 'Sign in to claim cells'
                      : canClaimNew ? `Claims the next unclaimed cell in ${currentDatasetLabel} (the top of the ${availableLabel} tab) and takes you to it. Not for you? Release it from My Cells.`
                      : `No unclaimed cells left in ${currentDatasetLabel}. Open the full view to switch datasets.`"
                    @click="claimNewCell">{{ claimingNew ? 'Claiming…' : canClaimNew ? '＋ Claim a new cell' : 'No cells left to claim here' }}</button>
          </div>
          <template v-for="cell in listCells" :key="cell.taskId ?? cell.segId">
          <div
            class="nge-cl-row"
            :data-cell-key="cellKey(cell)"
            :class="{
              'nge-cl-row--done': cell.status === 'completed',
              'nge-cl-row--mine': isMyClaim(cell),
              'nge-cl-row--jumped': cell.segId === jumpedSegId,
              'nge-cl-row--current': isCurrentClaim(cell),
              'nge-cl-row--completing': completing?.key === cellKey(cell),
            }"
            :title="isCurrentClaim(cell) && completing?.key !== cellKey(cell) ? 'Click to complete this cell' : undefined"
            @click="onRowClick(cell, $event)"
          >
            <!-- Left: status pip + name -->
            <div class="nge-cl-row-left">
              <span class="nge-cl-pip" :class="statusClass(cell.status)"></span>
              <div class="nge-cl-row-info">
                <!-- The slim bar names the task, as Lost Fragments' and the Glia Quest's do (Nseraf, report 803). -->
                <div v-if="slim && !slimQuest && !slimOrphan" class="nge-cl-slim-task">{{ slimTaskName }}</div>
                <div class="nge-cl-row-name" @click="!slim && copyId(cell.segId)" :title="slim ? undefined : 'Click to copy ' + cell.segId">
                  <span :title="cell.liveSegId ? `Updated after edits. Listed as ${cell.segId}` : undefined">{{ history.getNickname(cell.segId) || cell.liveSegId || cell.segId }}</span>
                  <span v-if="copiedId === cell.segId" class="nge-cl-copied">copied</span>
                  <!-- The claim Save view saves to, marked as the Quests tab marks its
                       quest, so a view is not saved onto the wrong cell (GTrakimas
                       2026-11-17). -->
                  <span v-if="!slim && isWorkingClaim(cell) && cell.status !== 'completed'" class="nge-cl-active-pill"
                        title="The cell you are working on. Save view saves your view to this cell.">Active</span>
                </div>
                <div class="nge-cl-row-meta">
                  <!-- No "viewing" word: the green bar on the row says it (Ames 2026-10-20) -->
                  <span class="nge-cl-badge" :class="statusClass(cell.status)"
                        :title="isAxonComplete(cell) ? 'Axon complete: the axon is proofread to every end. The whole cell can still be completed.' : undefined">{{ isAxonComplete(cell) ? 'axon complete' : mineInHand(cell) ? 'my cell' : statusLabel(cell.status) }}</span>
                  <!-- Your own claim says "My cell", not "Claimed" and "You" (Ames 2026-11-19). -->
                  <span v-if="cell.assignedTo && !mineInHand(cell)" class="nge-cl-claimer">{{ getCachedUserName(cell.assignedTo) }}</span>
                  <span v-else-if="cell.sheetHold" class="nge-cl-claimer" title="Marked this way in the cell sheet, so it is not offered to claim. A gamemaster clears it there.">{{ cell.sheetAssignee ? cell.sheetAssignee + ' · ' : '' }}{{ cell.sheetHold }}</span>
                  <span v-if="busyOf(cell)" class="nge-cl-busy" title="Someone else is editing this cell right now, in Pyr or another tool."><i class="nge-cl-busy-dot"></i>{{ busyOf(cell)?.text }}</span>
                  <span v-if="cell.aiType" class="nge-cl-badge nge-cl-ai-type" :title="aiTypeTitle(cell.aiType)">AI: {{ cell.aiType }}</span>
                  <span v-if="cell.quest" class="nge-cl-badge nge-cl-giant-cell" title="A Super Quest: one at a time, for up to 2 months, and Pyr counts your active time on it.">Super Quest</span>
                  <span v-if="cell.quest && cell.questCategory" class="nge-cl-notes nge-cl-giant-cat" :title="cell.questCategory">{{ cell.questCategory }}</span>
                  <!-- A Race the Lab cell says so, and which one (Ames 2026-11-30: "it's not clear which cell is my Race the Lab cell"). -->
                  <span v-if="cell.questCategory === 'Race the Lab'" class="nge-cl-badge nge-cl-race-badge" title="A Race the Lab cell: open Race the Lab to see the race">
                    <span class="nge-cl-race-flag" aria-hidden="true"></span>Race the Lab · Mystery Cell {{ raceNumber(cell.segId) }}</span>
                  <span v-if="/^Hunt (cell|candidate)/.test(cell.notes || '')" class="nge-cl-badge nge-cl-hunt-cell" title="Proofread this one fully, to every end. It may become a Hunt. A claim on it is let go 24 hours after you claim it.">Hunt candidate</span>
                  <!-- The Hunt candidate tag says it (its tooltip has the note) -->
                  <span v-if="cell.notes && !/^Hunt (cell|candidate)/.test(cell.notes) && cell.questCategory !== 'Race the Lab'" class="nge-cl-notes">{{ cell.notes }}</span>
                </div>
                <div v-if="questEndsSoon(cell)" class="nge-cl-time nge-cl-quest-ends">{{ questEndsSoon(cell) }}</div>
                <div v-if="isMyClaim(cell) && claimTimeLabel(cell.taskId)" class="nge-cl-time" :class="{ 'nge-cl-time--on': claimTime.running === cell.taskId }"
                     title="Your active time on this cell: counted while the cell is in your segment list (shown or hidden), Pyr is in front, and you have worked on it in the last 5 minutes: moving, turning or zooming the view, a mark, a highlight, a merge or cut, or Save view.">Active time: {{ claimTimeLabel(cell.taskId) }}</div>
              </div>
            </div>

            <!-- Right: actions -->
            <div class="nge-cl-row-actions">
              <!-- Save view comes first: it shows on the claim being worked on
                   only, so the buttons after it stay put on every row (toknow,
                   report 236). -->
              <button
                v-if="isWorkingClaim(cell)"
                class="nge-cl-btn nge-cl-btn--saveview"
                :class="{ 'nge-cl-btn--saved': savedViewAt[cell.taskId] }"
                :disabled="savingView === cell.taskId"
                @click="saveClaimView(cell)"
                title="Save your current view (annotations, layers, camera) to this claim. The ↗ button opens it again."
              ><span v-if="savingView === cell.taskId" class="nge-cl-spin" />{{ savingView === cell.taskId ? 'Saving…' : savedViewAt[cell.taskId] ? 'Saved ✓' : 'Save view' }}</button>
              <!-- Your other open claims: when their view was last saved, in the
                   spot Save view takes on the one you are working on. -->
              <span v-else-if="isMyClaim(cell) && cell.taskId && cell.status !== 'completed'" class="nge-cl-saved-at"
                    :title="savedAtLabel(cell).title">{{ savedAtLabel(cell).text }}</span>

              <button
                class="nge-cl-btn nge-cl-btn--jump"
                :class="{ 'nge-cl-btn--jump-active': cell.segId === jumpedSegId }"
                @click="onRowJump(cell)"
                :title="isMyClaim(cell) && cell.status !== 'completed' ? 'Open this cell with your saved view' : cell.segId === jumpedSegId ? 'Currently viewing, jump again' : 'Jump to segment'"
              >↗</button>

              <button
                v-if="cell.status === 'pending' && isLoggedIn"
                class="nge-cl-btn nge-cl-btn--claim"
                :disabled="claiming.has(cellKey(cell))"
                @click="claimCell(cell)"
              ><span v-if="claiming.has(cellKey(cell))" class="nge-cl-spin" />{{ claiming.has(cellKey(cell)) ? 'Claiming…' : 'Claim' }}</button>

              <button
                v-if="isMyClaim(cell) && teamsHere && teamsOnDataset(cell.dataset) && cell.status !== 'completed'"
                class="nge-cl-btn nge-cl-btn--team"
                :disabled="teamingUp === cellKey(cell)"
                @click="teamUpOnClaim(cell)"
                title="Work on this cell with up to three other players, each when they can. Opens the Teams tab."
              >{{ teamingUp === cellKey(cell) ? 'Starting…' : '👥 Team up' }}</button>

              <button
                v-if="isMyClaim(cell) && isRetinaCell(cell) && cell.status !== 'completed' && cell.segId === jumpedSegId && !retinaAnnotShown"
                class="nge-cl-btn nge-cl-btn--annot"
                @click="addAnnotationLayers(cell)"
                title="Add the annotation layers to this cell: Soma, True End, Can't Fix, Hits Edge and Notes. To have them on every Retina claim, turn them on in Settings, Jumping and views."
              >+ Annotation</button>

              <button
                v-if="isMyClaim(cell) && !(play.on === 'cells' && cell.status !== 'completed')"
                class="nge-cl-btn nge-cl-btn--release"
                :disabled="releasing.has(releaseKey(cell))"
                @click="releaseCell(cell)"
                title="Release claim"
              ><span v-if="releasing.has(releaseKey(cell))" class="nge-cl-spin" />{{ releasing.has(releaseKey(cell)) ? 'Releasing…' : 'Release' }}</button>

              <!-- Playing: Release is Skip, which hands this cell back and takes you to the next (Ames 2026-11-10). -->
              <button
                v-if="play.on === 'cells' && isMyClaim(cell) && cell.status !== 'completed'"
                class="nge-cl-btn nge-cl-btn--skip"
                :disabled="skipping || releasing.has(releaseKey(cell))"
                @click="playSkip(cell)"
                :title="setsHere ? 'Not this one: it goes back on the list for someone else, and a fresh cell takes its place in your set' : 'Not this one: it goes back on the list for someone else, and Pyr takes you to your next cell'"
              >{{ skipping ? 'Skipping…' : 'Skip' }}</button>

              <button
                v-if="isMyClaim(cell) && completing?.key !== cellKey(cell)"
                class="nge-cl-btn nge-cl-btn--complete"
                :class="{ 'nge-cl-btn--complete-open': completing?.key === cellKey(cell) }"
                @click="completing?.key === cellKey(cell) ? (completing = null) : openComplete(cell)"
              >{{ hasReview(cell.taskId) ? 'Complete and Review' : 'Complete' }}</button>
            </div>
          </div>

          <!-- MEC: the lab marks on the cell in view, one line that opens
               into a checklist (Ames 2026-10-24). In the Complete form
               instead while that is open. -->
          <MecMarkStatus v-if="showsMecMarks(cell) && !(completing && completing.key === cellKey(cell))" :super-quest="cell.quest" :started="marksStartLine(cell)" />
          <!-- Complete: the finished cell's link, and the crosshairs inside it,
               before anything is written (Amy 2026-09-28). -->
          <div v-if="completing && completing.key === cellKey(cell)" class="nge-cl-complete">
            <div class="nge-cl-complete-title">Complete this cell
              <button class="nge-cl-complete-x" type="button" title="Fold this away (your cell stays claimed)" aria-label="Fold away" @click="completing = null">
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
            <MecMarkStatus v-if="showsMecMarks(cell)" start-open :super-quest="cell.quest" :started="marksStartLine(cell)" class="nge-cl-complete-marks" />
            <template v-if="completeStatusesFor(cell.dataset).length">
              <label class="nge-cl-complete-label">How did it end?</label>
              <div class="nge-cl-complete-statuses" :class="{ 'nge-cl-complete-statuses--need': triedWithoutEnding && statusMissing(cell) }" role="radiogroup" aria-label="How did it end?">
                <button
                  v-for="o in completeStatusesFor(cell.dataset)" :key="o.value" type="button" role="radio"
                  class="nge-cl-complete-status" :class="{ 'nge-cl-complete-status--on': completing.status === o.value }"
                  :aria-checked="completing.status === o.value ? 'true' : 'false'" :title="o.hint"
                  @click="completing.status = o.value"
                >{{ o.value }}</button>
              </div>
              <div v-if="triedWithoutEnding && statusMissing(cell)" class="nge-cl-complete-msg nge-cl-complete-msg--bad" role="alert">Pick one of these first, then press the button again.</div>
            </template>
            <!-- The cell's type, saved with the completion (Nseraf 2026-10-19):
                 the same list as the Cell Profile, or typed. Optional. -->
            <template v-if="cellTypesFor(cell).length">
              <label class="nge-cl-complete-label">Cell type (optional)</label>
              <!-- The lab's AI type stands; a player only says when it is wrong
                   (Ames 2026-10-19), and only that correction is saved. -->
              <div v-if="cell.aiType && !completing.correcting" class="nge-cl-complete-ai">
                <span :title="aiTypeTitle(cell.aiType)"><b>{{ cellTypeLabel(cell.aiType) }}</b>, the lab's AI prediction</span>
                <button type="button" class="nge-cl-btn" @click="completing.correcting = true"
                        title="Only if you are sure the AI is wrong. What you choose is saved as your correction.">Wrong? Correct it</button>
              </div>
              <template v-else>
                <div v-if="cell.aiType" class="nge-cl-complete-ai">
                  <span>The AI said <b :title="aiTypeTitle(cell.aiType)">{{ cellTypeLabel(cell.aiType) }}</b>. Your choice is saved as a correction.</span>
                  <button type="button" class="nge-cl-btn" @click="completing.correcting = false; completing.cellType = ''; completing.cellTypeCustom = ''">Keep the AI's type</button>
                </div>
                <div class="nge-cl-complete-typerow">
                  <select v-model="completing.cellType" class="nge-cl-search-input nge-cl-complete-type"
                          aria-label="Cell type" @change="completing.cellTypeCustom = ''"
                          @keydown.stop @keyup.stop @keypress.stop>
                    <option value="">Choose a type</option>
                    <option v-for="t in cellTypesFor(cell)" :key="t" :value="t" :title="typeTitle(t)">{{ cellTypeLabel(t) }}</option>
                  </select>
                  <input v-model="completing.cellTypeCustom" class="nge-cl-search-input nge-cl-complete-type"
                         placeholder="Or type your own" maxlength="120" aria-label="Or type your own cell type"
                         @input="completing.cellTypeCustom.trim() && (completing.cellType = '')"
                         @keydown.stop @keyup.stop @keypress.stop />
                </div>
              </template>
              <div v-if="completing.typeNote" class="nge-cl-complete-msg nge-cl-complete-msg--bad">{{ completing.typeNote }}</div>
            </template>
            <!-- Your own name for the cell, not a cell type (Nseraf, report 602). -->
            <NicknameField look="cl" :race="cell.questCategory === RACE_NAME" :seg-key="cell.segId" :ids="[cell.liveSegId, completing.check?.root]"
                           :anchor="cell.svId ? String(cell.svId) : completing.check?.supervoxel || null" :dataset="cell.dataset" />
            <label class="nge-cl-complete-label">Link to your finished cell</label>
            <div class="nge-cl-complete-linkrow">
              <input
                v-model="completing.link"
                class="nge-cl-search-input"
                placeholder="https://… (the view of your finished cell)"
                @keydown.stop @keyup.stop @keypress.stop
              />
              <button class="nge-cl-btn" :disabled="completing.minting" @click="useCurrentViewLink"
                      title="Make a short link of what you are looking at now">{{ completing.minting ? '…' : 'Use my current view' }}</button>
            </div>
            <div v-if="completing.link && !linkLooksValid(completing.link)" class="nge-cl-complete-msg nge-cl-complete-msg--bad">
              Paste a full https viewer link.
            </div>
            <!-- Notes fold away until asked for (Ames 2026-11-12: "click to expand to add notes?"). -->
            <button v-if="!notesOpen && !completing.notes" type="button" class="nge-cl-add-note" @click="notesOpen = true">+ Add a note</button>
            <label v-if="notesOpen || completing.notes" class="nge-cl-complete-label">Notes (optional)</label>
            <textarea
              v-if="notesOpen || completing.notes"
              v-model="completing.notes"
              v-focus-new
              class="nge-cl-search-input nge-cl-complete-notes"
              rows="2"
              maxlength="1000"
              placeholder="Anything the reviewers should know, e.g. axon cut off at the edge"
              @keydown.stop @keyup.stop @keypress.stop
            ></textarea>
            <!-- The crosshairs line across the whole box (Ames 2026-11-13: it was
                 squeezed into a narrow column beside the buttons), then Check
                 again on the left and the buttons on the right. -->
            <label class="nge-cl-complete-label">Crosshairs</label>
            <div class="nge-cl-complete-msg nge-cl-complete-xhmsg" :class="completing.checking ? '' : (completing.ok ? 'nge-cl-complete-msg--ok' : 'nge-cl-complete-msg--bad')">
              <template v-if="completing.checking">Checking where the crosshairs are…</template>
              <template v-else>{{ completing.ok ? '✓ ' : '✗ ' }}{{ completing.message }}<CrosshairHelp v-if="!completing.ok" /></template>
            </div>
            <div class="nge-cl-complete-xhrow">
            <div class="nge-cl-complete-xhcol">
            <button class="nge-cl-complete-recheck" :disabled="completing.checking" @click="runCrosshairCheck(cell)">Check again</button>
            </div>
            <div class="nge-cl-complete-actions">
              <button
                class="nge-cl-btn nge-cl-btn--complete"
                :disabled="!!completeBlocked(cell) && !statusMissing(cell)"
                :title="completeBlocked(cell) || undefined"
                @click="submitComplete(cell)"
              ><span v-if="completing.submitting" class="nge-cl-spin" />{{ completing.submitting ? (completing.checking ? 'Checking crosshairs…' : 'Saving…') : hasReview(cell.taskId) ? 'Complete and Review' : closesSet(cell.taskId) ? 'Complete the set' : play.on ? 'Complete and next' : 'Mark complete' }}</button>
              <!-- Not finished yet: keep it for later (Ames 2026-11-13). -->
              <button v-if="cell.taskId && isMyClaim(cell)" class="nge-cl-btn" :disabled="completing.submitting || savingView === cell.taskId"
                      title="Saves your view and keeps this cell claimed for you, so you can finish it later"
                      @click="saveAndComeBack(cell)">{{ savingView === cell.taskId ? 'Saving…' : 'Save and come back' }}</button>
              <button class="nge-cl-btn" :disabled="completing.submitting" @click="completing = null">Cancel</button>
            </div>
            </div>
            <!-- Why Mark complete can't be pressed yet, said plainly (a player
                 could not tell why it stayed grey, Ames 2026-11-05). -->
            <div v-if="completeWhy(cell) && !completing.submitting && !completing.checking" class="nge-cl-complete-msg nge-cl-complete-why">{{ completeWhy(cell) }}</div>
          </div>
          </template>
          <!-- Playing in sets: how far along, as pips (Annkri 2026-12-18). -->
          <div v-if="setOffer" class="nge-cl-setoffer">
            <span>One after another</span>
            <button type="button" class="nge-cl-btn" :disabled="!!setClaiming" :title="`Claims more cells until you hold ${setSize()}, this one included. Finish them all to complete the set.`"
                    @click="makeSet">{{ setClaiming ? `Claiming ${setClaiming.done} of ${setClaiming.total}…` : countSet()?.left ? 'Back to your set' : `Make it a set of ${setSize()}` }}</button>
          </div>
          <div v-if="slim && setProgress && !slimQuest && !slimOrphan" class="nge-cl-set" :class="{ 'nge-cl-set--done': setFinished }"
               :title="setFinished ? 'Set complete. Claim the next set when you are ready.' : `Your set: ${setProgress.done} of ${setProgress.total} cells done. To go back to one after another, open the full view.`">
            <span class="nge-cl-set-label">{{ setFinished ? 'Set complete' : 'Your set' }}</span>
            <span class="nge-cl-set-pips" aria-hidden="true"><i v-for="i in setProgress.total" :key="i" :class="{ on: i <= setProgress.done }" /></span>
            <b class="nge-cl-set-n">{{ setProgress.done }} of {{ setProgress.total }}</b>
          </div>
          <div v-if="!slimCell && (filteredCells.length > shownCells.length || (serverHasMore && !search.trim()))" class="nge-cl-more">
            <span>Showing {{ shownCells.length.toLocaleString() }} of {{ Math.max(tabTotal, filteredCells.length).toLocaleString() }}. Search finds any of them.</span>
            <button class="nge-cl-btn" :disabled="!!backend.loadingMore" @click="loadMore"><span v-if="backend.loadingMore" class="nge-cl-spin" />{{ backend.loadingMore ? 'Loading…' : 'Load more' }}</button>
          </div>
        </div>

        <!-- Login prompt -->
        <div v-if="!isLoggedIn && cells.length > 0" class="nge-cl-login-hint">
          Log in to claim and complete cells
        </div>

        <!-- Resize handle (bottom-right corner) -->
        <div class="nge-cl-resize" @mousedown="startResize" title="Drag to resize">
          <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2">
            <path d="M11 5 L5 11 M11 9 L9 11" />
          </svg>
        </div>

      </div>
    </Transition>
  </Teleport>

  <!-- One help request in its own window (⧉ on a request; annkri, #227). -->
  <Teleport to="body">
    <div v-if="poppedHelpId" ref="popoutEl" class="nge-cl-popout" :class="{ 'nge-cl-popout--dragging': popoutDragging }"
         :style="popoutPosStyle" role="dialog" aria-label="Help request">
      <div class="nge-cl-popout-head" title="Drag to move" @pointerdown="startPopoutDrag">
        <span class="nge-cl-title">HELP REQUEST</span>
        <button class="nge-cl-close" title="Close this window" aria-label="Close" @click="closePopout">×</button>
      </div>
      <div v-if="!poppedReq" class="nge-cl-popout-body nge-cl-popout-muted">
        {{ helpStore.requests.length ? 'This help request is no longer in the list.' : 'Loading…' }}
      </div>
      <div v-else class="nge-cl-popout-body">
        <div class="nge-cl-popout-who">
          <b>{{ poppedReq.userName || 'A player' }}</b> asked {{ relativeTime(poppedReq.createdAt) }}
          <span class="nge-cl-badge nge-cl-status--help" :class="{ 'nge-cl-badge--live': isLiveHelp(poppedReq) }">{{ poppedReq.issueType }}</span>
          <span v-if="poppedReq.resolved" class="nge-cl-popout-solved">✓ Solved{{ poppedReq.resolvedByName ? ' by ' + poppedReq.resolvedByName : '' }}</span>
        </div>
        <div class="nge-cl-popout-cell">
          <span v-if="poppedReq.segId" class="nge-cl-row-name" @click="copyId(poppedReq.segId)" :title="'Click to copy ' + poppedReq.segId">
            Cell {{ poppedReq.segId }}<span v-if="copiedId === poppedReq.segId" class="nge-cl-copied">copied</span>
          </span>
          <span v-if="poppedReq.dataset" class="nge-cl-popout-muted">{{ datasetHeading(poppedReq.dataset) }}</span>
        </div>
        <div v-if="poppedReq.note" class="nge-cl-popout-question">{{ poppedReq.note }}</div>
        <div v-else class="nge-cl-popout-question nge-cl-popout-muted">They did not write a question.</div>
        <a v-if="poppedReq.screenshotUrl" :href="poppedReq.screenshotUrl" target="_blank" rel="noopener"
           class="nge-cl-popout-shot" title="Open the full picture">
          <img :src="poppedReq.screenshotUrl" alt="Their picture" />
        </a>
        <div class="nge-cl-popout-links">
          <a v-if="poppedReq.viewUrl" class="nge-cl-response-link" href="#" @click.prevent="openResponseUrl(poppedReq.viewUrl)"
             title="Load the view they were looking at">↗ Open their view</a>
          <span v-if="poppedReq.annotationLayer" class="nge-cl-response-layer">📐 {{ poppedReq.annotationLayer === 'All annotation layers' ? poppedReq.annotationLayer : (poppedReq.annotationLayer.includes(', ') ? 'Layers: ' : 'Layer: ') + poppedReq.annotationLayer }}</span>
        </div>

        <div v-if="solvedFlash && solvedFlash === poppedReq.id" class="nge-cl-solved" role="status" aria-live="polite">
            <span class="nge-cl-solved-check" aria-hidden="true">✓</span>
            <img :src="nurroCelebrate" class="nge-cl-solved-nurro" alt="" />
            <span class="nge-cl-solved-text"><b>Solved!</b> Thanks for closing the loop. It moved to Resolved.</span>
          </div>
        <div class="nge-cl-popout-actions">
          <button class="nge-cl-btn" @click="jumpToReq(poppedReq)" title="Fly the view to this cell">↗ Jump to the cell</button>
          <button v-if="!poppedReq.resolved" class="nge-cl-btn" @click="toggleResponseForm(poppedReq.id)">{{ respondingTo === poppedReq.id ? 'Cancel reply' : '💬 Reply' }}</button>
          <button v-if="teamAllowed && !poppedReq.resolved && isLiveHelp(poppedReq) && poppedReq.userId && poppedReq.userId !== backend.userId" class="nge-cl-btn nge-cl-btn--join"
                  :disabled="offeredTo.has(poppedReq.id)" @click="offerToJoin(poppedReq)">{{ offeredTo.has(poppedReq.id) ? 'Offered' : 'Join' }}</button>
          <button v-if="!poppedReq.resolved && canResolve(poppedReq)" class="nge-cl-btn nge-cl-btn--complete" @click="resolveReq(poppedReq)"
                  :title="poppedReq.userId === backend.userId ? 'Your question is answered: move it to Resolved for everyone' : 'Close this request for everyone: it moves to Resolved'">Mark solved</button>
        </div>

        <div v-if="respondingTo === poppedReq.id" class="nge-cl-response-form nge-cl-popout-form">
          <textarea
            v-model="responseNote"
            placeholder="Write your reply... (Enter to send, Shift+Enter for a new line)"
            class="nge-cl-response-textarea"
            rows="3"
            @keydown.stop @keyup.stop @keypress.stop
            @keydown.enter.exact.prevent="submitResponse(poppedReq)"
          ></textarea>
          <div class="nge-cl-response-url-row">
            <input v-model="responseUrl" placeholder="Neuroglancer state URL (optional)" class="nge-cl-response-input" @keydown.stop @keyup.stop @keypress.stop />
            <button class="nge-cl-btn nge-cl-btn--copy-state" @click="copyCurrentState" title="Copy current viewer state URL">📋 State</button>
          </div>
          <select v-if="getAnnotationLayers().length > 0" v-model="responseAnnotationLayer" class="nge-cl-response-input">
            <option value="">Select annotation layer (optional)</option>
            <option v-for="layer in getAnnotationLayers()" :key="layer" :value="layer">{{ layer }}</option>
          </select>
          <button v-if="!responseScreenshotUrl" class="nge-cl-btn nge-cl-help-shot-btn" @click="showResponseScreenshotDialog = true"
                  title="Attach a screenshot of the current view">📷 Attach screenshot</button>
          <div v-else class="nge-cl-help-shot-preview">
            <img :src="responseScreenshotUrl" alt="Reply screenshot" />
            <button class="nge-cl-help-shot-remove" @click="clearResponseScreenshot" title="Remove screenshot">×</button>
          </div>
          <button class="nge-cl-btn nge-cl-btn--submit-response" :disabled="!responseNote.trim() && !responseScreenshotUrl"
                  @click="submitResponse(poppedReq)">Send reply</button>
          <button v-if="canResolve(poppedReq)" class="nge-cl-btn nge-cl-btn--submit-response nge-cl-btn--resolve"
                  :disabled="!responseNote.trim() && !responseScreenshotUrl"
                  title="Send the reply and move the request to Resolved for everyone"
                  @click="submitResponse(poppedReq, true)">Reply and mark solved</button>
        </div>

        <div class="nge-cl-popout-replies-title">{{ poppedReq.responses?.length ? (poppedReq.responses.length === 1 ? '1 reply' : poppedReq.responses.length + ' replies') : 'No replies yet' }}</div>
        <div v-for="resp in poppedReq.responses || []" :key="resp.id" class="nge-cl-popout-reply">
          <div class="nge-cl-response-label">💬 {{ resp.userName || 'Reply' }}<span v-if="resp.resolved"> · solved it</span></div>
          <div v-if="resp.note" class="nge-cl-popout-reply-text">{{ resp.note }}</div>
          <a v-if="resp.url" class="nge-cl-response-link" @click.prevent="openResponseUrl(resp.url)" href="#">↗ View linked state</a>
          <span v-if="resp.annotationLayer" class="nge-cl-response-layer">📐 Layer: {{ resp.annotationLayer }}</span>
          <a v-if="resp.screenshotUrl" :href="resp.screenshotUrl" target="_blank" rel="noopener" class="nge-cl-popout-shot" title="Open the full picture">
            <img :src="resp.screenshotUrl" alt="Reply picture" />
          </a>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- Cross-dataset jump confirmation modal -->
  <Teleport to="body">
    <div
      v-if="jumpConfirmReq"
      class="nge-cl-jumpconfirm-backdrop"
      @click.self="cancelJumpConfirm"
    >
      <div class="nge-cl-jumpconfirm">
        <div class="nge-cl-jumpconfirm-title">⚠ Switching dataset</div>
        <div class="nge-cl-jumpconfirm-body">
          This help request is on
          <strong>{{ jumpConfirmReq.dataset }}</strong>.
          You're currently viewing
          <strong>{{ activeDataset || 'an unknown dataset' }}</strong>.
          The viewer will reload with new layers — copy your current state URL first
          if you don't want to lose your spot.
        </div>
        <div v-if="!jumpConfirmTargetDs" class="nge-cl-jumpconfirm-warn">
          ⚠ This dataset isn't in the known dataset list. We'll jump to the segment
          but won't auto-switch layers — you may need to load it manually.
        </div>
        <div v-else-if="!jumpConfirmTargetServerHasAuth()" class="nge-cl-jumpconfirm-warn">
          ⚠ You haven't logged into this dataset's server yet. You'll be prompted
          to log in after the switch.
        </div>
        <div class="nge-cl-jumpconfirm-url-row">
          <input
            class="nge-cl-jumpconfirm-url"
            :value="getCurrentUrl()"
            readonly
            @click="selectInputContents"
            title="Click to select, then copy"
          />
          <button class="nge-cl-jumpconfirm-copy" @click="copyJumpConfirmUrl">
            {{ jumpConfirmCopied ? '✓ Copied' : '📋 Copy URL' }}
          </button>
        </div>
        <div class="nge-cl-jumpconfirm-save-row">
          <button class="nge-cl-jumpconfirm-save" @click="saveCurrentAsLink" :disabled="!backend.userId">
            💾 Save link before switching
          </button>
        </div>
        <div class="nge-cl-jumpconfirm-actions">
          <button class="nge-cl-jumpconfirm-cancel" @click="cancelJumpConfirm">Cancel</button>
          <button class="nge-cl-jumpconfirm-go" @click="confirmJump">
            {{ jumpConfirmTargetDs ? 'Switch & Jump' : 'Jump anyway' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- Screenshot attach dialog for help requests -->
  <ScreenshotDialog
    :show="showHelpScreenshotDialog"
    mode="attach"
    hide-opener=".nge-cl-panel"
    @close="showHelpScreenshotDialog = false"
    @attached="onHelpScreenshotAttached"
  />
  <ScreenshotDialog
    :show="showResponseScreenshotDialog"
    mode="attach"
    hide-opener=".nge-cl-panel"
    @close="showResponseScreenshotDialog = false"
    @attached="onResponseScreenshotAttached"
  />
  <ScreenshotDialog
    :show="showLinkScreenshotDialog"
    mode="attach"
    hide-opener=".nge-cl-panel"
    @close="showLinkScreenshotDialog = false"
    @attached="onLinkScreenshotAttached"
  />
</template>

<style scoped>
.nge-cl-panel {
  position: fixed;
  z-index: 10010;
  width: 480px;
  max-height: calc(70 * var(--nge-vh, 1vh));
  display: flex;
  flex-direction: column;
  /* scifi-ui .holopanel surface: dark gradient, soft rim, lit inset line.
     Body text in the UI sans; ids and coordinates keep a mono face below. */
  background: linear-gradient(158deg, rgba(15, 18, 24, 0.96) 0%, rgba(6, 10, 18, 0.98) 100%);
  border: 1px solid rgba(74, 150, 224, 0.30);
  border-radius: 14px;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5), 0 0 60px rgba(74, 150, 224, 0.06), inset 0 1px 0 rgba(196, 228, 255, 0.10);
  backdrop-filter: blur(10px) saturate(1.2);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  /* Readable base so the panel's em-scaled text doesn't inherit a tiny size and
     compound down (see the typography guideline in common.css). */
  font-size: var(--nge-fs-base);
  color: #ccd;
  overflow: hidden;
}

/* Enter/leave transition */
.nge-cl-enter-active, .nge-cl-leave-active { transition: opacity 0.2s, transform 0.2s; }
.nge-cl-enter-from, .nge-cl-leave-to { opacity: 0; transform: translateY(10px) scale(0.97); }

/* Resize handle — bottom-right corner. */
.nge-cl-resize {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  padding: 2px;
  cursor: nwse-resize;
  color: rgba(160, 175, 230, 0.5);
  z-index: 2;
}
.nge-cl-resize:hover { color: rgba(160, 175, 230, 0.9); }
/* A grip people can find: three lit diagonal lines in the corner. */
.nge-cl-resize {
  width: 22px; height: 22px; cursor: nwse-resize;
  background:
    linear-gradient(135deg, transparent 0 55%, rgba(120, 200, 255, 0.55) 55% 60%, transparent 60% 70%,
      rgba(120, 200, 255, 0.55) 70% 75%, transparent 75% 85%, rgba(120, 200, 255, 0.55) 85% 90%, transparent 90%);
  border-bottom-right-radius: 14px;
}
.nge-cl-resize:hover { filter: brightness(1.6); }

.nge-cl-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  background: rgba(30, 30, 60, 0.9);
  cursor: grab;
  user-select: none;
  border-bottom: 1px solid rgba(120, 140, 255, 0.08);
}
.nge-cl-dragging { cursor: grabbing; }
.nge-cl-lane-icon { width: 16px; height: 16px; vertical-align: -3px; margin-right: 2px; }
/* ── "Success! You solved the tagged tangle!" celebration ── */
.nge-cl-tagwin {
  position: absolute;
  top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  z-index: 30;
  text-align: center;
  padding: 20px 30px;
  border-radius: 14px;
  background: rgba(5, 10, 22, 0.96);
  border: 1px solid rgba(96, 224, 128, 0.5);
  box-shadow: 0 0 30px rgba(96, 224, 128, 0.18), 0 12px 40px rgba(0, 0, 0, 0.6);
  cursor: pointer;
}
.nge-cl-tagwin-glyph { font-size: 26px; margin-bottom: 6px; }
.nge-cl-tagwin-glyph svg { width: 30px; height: 30px; filter: drop-shadow(0 0 8px rgba(96, 224, 128, 0.6)); }
.nge-cl-tagwin-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 16px; font-weight: 700; letter-spacing: 0.12em;
  color: #a8f5c0;
}
.nge-cl-tagwin-sub { font-size: 12px; color: #cde; margin-top: 3px; }
.nge-cl-tagwin-enter-active { transition: opacity 0.25s ease, transform 0.25s cubic-bezier(0.16, 1, 0.3, 1); }
.nge-cl-tagwin-leave-active { transition: opacity 0.3s ease, transform 0.3s ease; }
.nge-cl-tagwin-enter-from { opacity: 0; transform: translate(-50%, -50%) scale(0.9); }
.nge-cl-tagwin-leave-to { opacity: 0; transform: translate(-50%, -56%) scale(0.97); }

/* ── The orbit: a mote circles the resolve button, ducking behind it on
   the back half of each lap (z-index steps sell the occlusion), and on
   resolve it flings to the profile. ── */
.nge-orbit-wrap { position: relative; display: inline-flex; }
.nge-orbit-wrap .nge-cl-btn {
  position: relative;
  z-index: 1;
  /* Opaque face so the mote truly disappears behind it. */
  background-color: #141830;
}
.nge-orbit-dot {
  position: absolute;
  top: 50%; left: 50%;
  width: 4px; height: 4px;
  margin: -2px 0 0 -2px;
  border-radius: 50%;
  background: #35b5ff;
  box-shadow: 0 0 6px rgba(53, 181, 255, 0.85);
  pointer-events: none;
  animation: nge-orbit 2.8s linear infinite;
}
@keyframes nge-orbit {
  0%    { transform: rotate(0deg)   translateX(19px) scale(1);    z-index: 2; opacity: 1; }
  49.9% { transform: rotate(180deg) translateX(19px) scale(1);    z-index: 2; opacity: 1; }
  50%   { transform: rotate(180deg) translateX(19px) scale(0.75); z-index: 0; opacity: 0.55; }
  99.9% { transform: rotate(360deg) translateX(19px) scale(0.75); z-index: 0; opacity: 0.55; }
  100%  { transform: rotate(360deg) translateX(19px) scale(1);    z-index: 2; opacity: 1; }
}

/* Armed delete confirm */
.nge-cl-btn--confirmdel {
  color: #ffb4b4 !important;
  border-color: rgba(224, 96, 96, 0.65) !important;
  background: rgba(224, 96, 96, 0.14) !important;
  font-size: 11px;
  white-space: nowrap;
}

.nge-cl-tag-pin { display: inline-flex; vertical-align: -2px; }
.nge-cl-tag-pin svg { filter: drop-shadow(0 0 4px rgba(53, 181, 255, 0.5)); }

/* Materialize on open, ported from scifi-ui hologram.css (holodialog):
   arrives blurred, overbright, slightly too large, settles through a soft
   overshoot at 60 per cent. Replaces the old fade transition. */
.nge-cl-panel {
  animation: nge-cl-materialize 0.8s cubic-bezier(0.16, 1, 0.3, 1) both;
}
@keyframes nge-cl-materialize {
  0%   { opacity: 0; transform: scale(1.04) translateY(-10px);
         filter: blur(20px) brightness(3); }
  30%  { opacity: 0.6; filter: blur(3px) brightness(1.5); }
  60%  { opacity: 1; transform: scale(0.99); filter: blur(0) brightness(1.1); }
  100% { opacity: 1; transform: scale(1) translateY(0);
         filter: blur(0) brightness(1); }
}
@media (prefers-reduced-motion: reduce) {
  .nge-cl-panel { animation: none; }
}

.nge-cl-gear {
  background: none; border: none; color: #7a8db0; font-size: 15px;
  cursor: pointer; padding: 0 6px; line-height: 1;
  transition: color 0.12s, transform 0.3s;
  /* Sit with the × on the right edge, not floating mid-bar. */
  margin-left: auto;
}
.nge-cl-gear:hover { color: #cfe0f5; transform: rotate(40deg); }

.nge-cl-tabsettings {
  position: absolute;
  top: 42px; right: 10px;
  z-index: 5;
  width: 180px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(6, 10, 20, 0.97);
  border: 1px solid rgba(100, 200, 255, 0.25);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.55);
  display: flex; flex-direction: column; gap: 6px;
  /* The panel clips its children (overflow hidden for rounded corners), so
     the popover scrolls inside the panel's height instead of getting cut. */
  max-height: calc(100% - 52px);
  overflow-y: auto;
  scrollbar-width: thin;
}
.nge-cl-tabsettings-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 9.5px; letter-spacing: 0.12em; text-transform: uppercase;
  color: rgba(100, 200, 255, 0.75);
  margin-bottom: 2px;
}
.nge-cl-tabsettings-row {
  display: flex; align-items: center; gap: 7px;
  font-size: 12px; color: #cde; cursor: pointer;
}
.nge-cl-tabsettings-row input { accent-color: #64c8ff; }

.nge-cl-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  letter-spacing: 0.12em;
  font-size: 12px;
  font-weight: 700;
  color: #eef;
}
.nge-cl-icon { width: 18px; height: 18px; object-fit: contain; vertical-align: middle; }
.nge-cl-close {
  background: none;
  border: none;
  color: #889;
  font-size: 1.4em;
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
}
.nge-cl-close:hover { color: #eef; }

/* The gear and the close cross at a size you can see and hit (Ames
   2026-10-20: "borderline microscopic"): 28px targets, the size of the
   shrink arrow beside the title. */
.nge-cl-topbar .nge-cl-gear,
.nge-cl-topbar .nge-cl-close {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 0; border-radius: 7px;
  color: #a9bbd8;
  transition: color 0.12s, background 0.12s, transform 0.3s;
}
.nge-cl-topbar .nge-cl-gear { font-size: 19px; }
.nge-cl-topbar .nge-cl-close { font-size: 26px; margin-left: 2px; }
.nge-cl-topbar .nge-cl-gear:hover,
.nge-cl-topbar .nge-cl-close:hover { color: #eef; background: rgba(100, 200, 255, 0.12); }

/* Filters */
.nge-cl-filters {
  display: flex;
  gap: 2px;
  padding: 8px 10px 4px;
  background: rgba(20, 20, 40, 0.6);
}
.nge-cl-filters button {
  flex: 1;
  padding: 5px 8px;
  border: 1px solid rgba(120, 140, 255, 0.1);
  border-radius: 6px;
  background: transparent;
  color: #889;
  font-size: 0.72em;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.12s;
}
.nge-cl-filters button.active {
  background: rgba(74, 158, 255, 0.12);
  color: #8bf;
  border-color: rgba(74, 158, 255, 0.25);
}
.nge-cl-filters button:hover:not(.active) { color: #bbf; }

/* Search */
.nge-cl-search { padding: 6px 10px; display: flex; align-items: center; }
.nge-cl-search .nge-cl-search-input { min-width: 0; }
.nge-cl-search-input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid rgba(120, 140, 255, 0.12);
  border-radius: 6px;
  background: rgba(10, 10, 30, 0.5);
  color: #ccd;
  font-size: 13.5px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
}
.nge-cl-search-input:focus {
  border-color: rgba(74, 158, 255, 0.3);
}
.nge-cl-search-input::placeholder { color: #556; }

/* List */
.nge-cl-list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 0;
}
.nge-cl-list::-webkit-scrollbar { width: 4px; }
.nge-cl-list::-webkit-scrollbar-thumb { background: rgba(120, 140, 255, 0.15); border-radius: 2px; }

.nge-cl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid rgba(120, 140, 255, 0.04);
  transition: background 0.1s;
}
.nge-cl-row:hover { background: rgba(74, 158, 255, 0.04); }
.nge-cl-row--done { opacity: 0.65; }
.nge-cl-more { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; font-size: 0.85em; color: rgba(204, 214, 235, 0.7); }
.nge-cl-row--mine { background: rgba(74, 158, 255, 0.06); }
/* The cell you last jumped to — stands out even in a long Available list. */
.nge-cl-row--jumped {
  background: rgba(0, 220, 160, 0.10);
  box-shadow: inset 3px 0 0 rgba(0, 230, 160, 0.9);
}
.nge-cl-row--jumped:hover { background: rgba(0, 220, 160, 0.14); }
.nge-cl-viewing {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.4px;
  color: #34e6a8;
  text-shadow: 0 0 6px rgba(0, 230, 160, 0.4);
  white-space: nowrap;
}

.nge-cl-row-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}
/* A row with many buttons (your current claim: Save view, jump, Annotation
   layers, Release, Complete) squeezed the name to nothing and its chips ran
   under the buttons (Ames 2026-11-07). The name keeps 170px; the buttons move
   to their own line, on the right, when they do not fit beside it. */
.nge-cl-panel .nge-cl-row { flex-wrap: wrap; row-gap: 6px; }
.nge-cl-panel .nge-cl-row-left { flex: 1 1 170px; }
.nge-cl-panel .nge-cl-row-actions { margin-left: auto; }
/* The collapsed library too, when the window's edge leaves it little room
   (Krzysztof, report 664): the cell on one line, its buttons on the next. */
/* 180px holds a full 18 digit cell ID (Ames 2026-12-04: at 220 the buttons
   took a row of their own in the usual width). */
.nge-cl-panel--slim .nge-cl-row-left { flex-basis: 180px; }
.nge-cl-panel--slim .nge-cl-row-actions { flex: 0 1 auto; flex-wrap: wrap; justify-content: flex-end; min-width: 0; }
.nge-cl-row--current { cursor: pointer; }
/* The cell being completed is the list's header while the form is open. */
.nge-cl-panel:not(.nge-cl-panel--slim) .nge-cl-row--completing {
  position: sticky; top: -4px; z-index: 3;
  background: linear-gradient(rgba(0, 220, 160, 0.10), rgba(0, 220, 160, 0.10)), #0d121a;
  border-bottom: 1px solid rgba(68, 170, 255, 0.3);
}
.nge-cl-panel:not(.nge-cl-panel--slim) .nge-cl-row--completing:hover {
  background: linear-gradient(rgba(0, 220, 160, 0.14), rgba(0, 220, 160, 0.14)), #0d121a;
}

.nge-cl-pip {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #556;
}
.nge-cl-status--available { background: #4a6; }
.nge-cl-status--claimed { background: #fa4; }
.nge-cl-status--done { background: #4af; }
.nge-cl-status--help { background: #f8a; }

.nge-cl-row-info {
  min-width: 0;
  flex: 1;
}
.nge-cl-row-name {
  /* Sizes in px from here down (Ames 2026-10-13: "what is the deal with
     tiny text"): the em chain made the list smaller than it read. */
  font-size: 14px;
  font-weight: 600;
  color: #dde;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nge-cl-row-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  /* A chip never breaks inside itself ("AI:" over "RBC", Ames 2026-10-20): a
     chip with no room moves whole to the next line, and the notes take what
     is left and end in "..." */
  flex-wrap: wrap;
  row-gap: 3px;
  min-width: 0;
}
.nge-cl-row-meta > .nge-cl-badge,
.nge-cl-row-meta > .nge-cl-claimer { flex: none; white-space: nowrap; }
.nge-cl-row-meta > .nge-cl-notes { flex: 1 1 60px; min-width: 0; }
.nge-cl-badge {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 4px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.nge-cl-badge.nge-cl-status--available { background: rgba(68, 170, 102, 0.15); color: #4a6; }
.nge-cl-badge.nge-cl-status--claimed { background: rgba(255, 170, 68, 0.15); color: #fa4; }
.nge-cl-badge.nge-cl-status--done { background: rgba(68, 170, 255, 0.15); color: #4af; }

.nge-cl-notes {
  font-size: 12.5px;
  color: #8a97ad;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nge-cl-row-name { cursor: pointer; }
.nge-cl-row-name:hover { color: #eef; }

.nge-cl-active-pill { display: inline-block; margin-left: 8px; padding: 0 8px; border-radius: 999px; font: 700 11px/18px 'Inter', 'Roboto', sans-serif; letter-spacing: 0.04em; color: #08140e; background: #7CFFB2; vertical-align: 1px; }
.nge-cl-copied {
  font-size: 0.75em;
  color: #4a6;
  margin-left: 6px;
  font-weight: 400;
}

/* Actions */
.nge-cl-row-actions {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
  margin-left: 8px;
}
.nge-cl-btn {
  padding: 5px 11px;
  border: 1px solid rgba(120, 140, 255, 0.15);
  border-radius: 5px;
  background: transparent;
  color: #8bf;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.12s;
}
.nge-cl-btn:hover { background: rgba(74, 158, 255, 0.1); }

.nge-cl-btn--jump {
  font-size: 0.85em;
  padding: 3px 7px;
  color: #889;
}
.nge-cl-btn--jump:hover { color: #bbf; }
.nge-cl-btn--jump-active {
  color: #34e6a8;
  border-color: rgba(0, 230, 160, 0.5);
  background: rgba(0, 220, 160, 0.12);
}

.nge-cl-btn--claim {
  border-color: rgba(68, 170, 102, 0.25);
  color: #4a6;
}
.nge-cl-btn--claim:hover { background: rgba(68, 170, 102, 0.12); }

.nge-cl-btn--complete {
  border-color: rgba(68, 170, 255, 0.25);
  color: #4af;
}
.nge-cl-btn--complete:hover { background: rgba(68, 170, 255, 0.12); }
.nge-cl-btn--complete-open { background: rgba(68, 170, 255, 0.16); border-color: rgba(68, 170, 255, 0.55); }
.nge-cl-btn:disabled { opacity: 0.45; cursor: default; }

/* Complete form: link + crosshairs check (Amy 2026-09-28) */
/* The marks checklist sits flush in the Complete form. */
.nge-cl-complete-marks { padding: 0 0 6px; }
.nge-cl-complete {
  margin: 2px 6px 8px;
  padding: 10px 12px;
  border: 1px solid rgba(68, 170, 255, 0.3);
  border-radius: 8px;
  background: rgba(10, 24, 44, 0.85);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.nge-cl-complete-title { color: #8cf; font-weight: 600; font-size: 0.9em; letter-spacing: 0.03em; display: flex !important; align-items: center; width: 100%; }
/* The fold-away arrow: the heading's own blue, no box (Ames 2026-11-10). */
.nge-cl-complete-title > button.nge-cl-complete-x { margin: 0 0 0 auto; width: 26px; height: 26px; min-width: 0; padding: 0;
  display: inline-grid; place-items: center; border: 0; border-radius: 50%; background: transparent; color: #8cf; cursor: pointer; box-shadow: none; }
.nge-cl-complete-title > button.nge-cl-complete-x svg { width: 15px; height: 15px; }
.nge-cl-complete-title > button.nge-cl-complete-x:hover { color: #eef; background: rgba(100, 200, 255, 0.12); }
/* Skip: a plain button; Complete is the one that stands out. */
.nge-cl-btn--skip { border-color: rgba(140, 160, 200, 0.3); color: #b4c0d6; }
.nge-cl-btn--skip:hover:not(:disabled) { background: rgba(140, 160, 200, 0.12); color: #e4e8f2; }
.nge-cl-add-note { align-self: flex-start; padding: 2px 0; border: 0; background: none; color: #7cc4ff; font: inherit; font-size: 0.82em; cursor: pointer; }
.nge-cl-add-note:hover { color: #b8e0ff; text-decoration: underline; }
.nge-cl-complete-label { color: #9ab; font-size: 0.72em; text-transform: uppercase; letter-spacing: 0.08em; margin-top: 2px; }
.nge-cl-complete-statuses { display: flex; flex-wrap: wrap; gap: 6px; }
.nge-cl-complete-statuses--need { border-radius: 10px; animation: nge-cl-need 0.9s ease-out 2; box-shadow: 0 0 0 5px rgba(255, 211, 110, 0.1), 0 0 0 6px rgba(255, 211, 110, 0.65); }
@keyframes nge-cl-need { 0%, 100% { box-shadow: 0 0 0 5px rgba(255, 211, 110, 0.1), 0 0 0 6px rgba(255, 211, 110, 0.65); } 50% { box-shadow: 0 0 0 5px rgba(255, 211, 110, 0.3), 0 0 14px 7px rgba(255, 211, 110, 0.8); } }
@media (prefers-reduced-motion: reduce) { .nge-cl-complete-statuses--need { animation: none; } }
.nge-cl-complete-status {
  padding: 4px 10px; border-radius: 999px; cursor: pointer;
  font: 500 0.82em Inter, system-ui, sans-serif; color: #b9c8e0;
  background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14);
  transition: background 0.12s, border-color 0.12s, color 0.12s;
}
.nge-cl-complete-status:hover { background: rgba(68, 170, 255, 0.1); border-color: rgba(68, 170, 255, 0.4); }
.nge-cl-complete-status--on {
  color: #fff; background: rgba(68, 170, 255, 0.2); border-color: #4af;
  box-shadow: 0 0 10px rgba(68, 170, 255, 0.3);
}
.nge-cl-complete-linkrow { display: flex; gap: 6px; align-items: center; }
.nge-cl-complete-typerow { display: flex; gap: 6px; }
.nge-cl-ai-type { background: rgba(178, 140, 255, 0.14); color: #c9b2ff; text-transform: none; }
.nge-cl-hunt-cell { background: rgba(66, 213, 236, 0.12); color: #7fe6f5; text-transform: none; }
.nge-cl-hunt-tab b { color: #7fe6f5; }
.nge-cl-giant-cell { background: rgba(196, 140, 255, 0.14); color: #d3b0ff; text-transform: none; }
.nge-cl-giant-cat { color: #d3b0ff; }
.nge-cl-giants-tab b { color: #d3b0ff; }
.nge-cl-giants-tab.active { border-color: rgba(196, 140, 255, 0.7) !important; }
.nge-cl-time { margin-top: 2px; font-size: 12px; color: #9fb3c8; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nge-cl-time--on { color: #8fe3a8; }
.nge-cl-quest-ends { color: #ffc46b; white-space: normal; }
.nge-cl-giants-intro { margin: 6px 0 12px; padding: 0 16px; font-size: 14px; line-height: 1.5; color: #c4d2e0; }
.nge-cl-giants-intro a { color: #d3b0ff; text-decoration: underline; }
.nge-cl-hunt-tab.active { border-color: rgba(66, 213, 236, 0.7) !important; }
.nge-cl-complete-ai { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 12px; color: rgba(214, 226, 245, 0.8); }
.nge-cl-complete-ai b { color: #c9b2ff; }
.nge-cl-complete-type { flex: 1 1 0; min-width: 0; }
.nge-cl-complete-linkrow .nge-cl-search-input { flex: 1; min-width: 0; }
.nge-cl-complete-linkrow .nge-cl-btn { white-space: nowrap; }
.nge-cl-complete-msg { font-size: 14px; line-height: 1.4; color: #bcd; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.nge-cl-complete-msg--ok { color: #6d9; }
.nge-cl-complete-msg--bad { color: #f98; }
.nge-cl-complete-why { color: #ffcf8a; margin-top: 6px; }
.nge-cl-complete-recheck {
  margin-left: auto;
  background: none;
  border: 1px solid rgba(160, 190, 220, 0.3);
  border-radius: 4px;
  color: #bcd;
  font-size: 0.9em;
  padding: 1px 8px;
  cursor: pointer;
}
.nge-cl-complete-recheck:hover:not(:disabled) { border-color: rgba(160, 190, 220, 0.6); }
.nge-cl-complete-notes { resize: vertical; min-height: 2.6em; font-family: inherit; width: 100%; box-sizing: border-box; }
.nge-cl-complete-actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 4px; }
.nge-cl-complete-xhrow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 6px; }
.nge-cl-complete-xhcol { flex: 0 0 auto; display: flex; align-items: center; }
.nge-cl-complete-xhmsg { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; }
.nge-cl-complete-xhrow .nge-cl-complete-recheck { margin-left: 0; font-size: 13px; padding: 2px 10px; }
.nge-cl-complete-xhrow .nge-cl-complete-actions { margin-top: 0; margin-left: auto; }

.nge-cl-btn--release {
  border-color: rgba(255, 170, 68, 0.2);
  color: #a86;
}
.nge-cl-btn--release:hover { background: rgba(255, 170, 68, 0.08); }
.nge-cl-saved-at { align-self: center; font-size: 11px; color: rgba(200, 212, 228, 0.6); white-space: nowrap; padding: 0 4px; }
.nge-cl-btn--saveview {
  border-color: rgba(100, 200, 255, 0.3);
  color: #8fd3ff;
  white-space: nowrap;
}
.nge-cl-btn--saveview:hover { background: rgba(100, 200, 255, 0.1); }
.nge-cl-btn--saved { border-color: rgba(68, 200, 120, 0.5); color: #6d9; }
.nge-cl-batch-claim {
  flex: 0 0 auto;
  margin-left: 8px;
  white-space: nowrap;
  border-color: rgba(68, 170, 102, 0.45);
  color: #6d9;
  font-weight: 600;
}
.nge-cl-batch-claim:hover:not(:disabled) { background: rgba(68, 170, 102, 0.12); }
/* Small spinner inside a busy button (Release). */
.nge-cl-spin {
  display: inline-block;
  width: 0.8em;
  height: 0.8em;
  margin-right: 5px;
  vertical-align: -0.1em;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: nge-cl-spin 0.7s linear infinite;
}
@keyframes nge-cl-spin { to { transform: rotate(360deg); } }

/* States */
.nge-cl-loading, .nge-cl-empty, .nge-cl-no-results {
  padding: 24px 16px;
  text-align: center;
  color: #8a97ad;
  font-size: 14px;
}
.nge-cl-hint { font-size: 12.5px; margin-top: 6px; color: #7f8aa0; }
/* The Quests tab on a dataset without quests: where they are, and the switch. */
.nge-cl-quests-elsewhere { display: flex; flex-direction: column; align-items: center; gap: 12px; font-size: 14px; color: #93a0b6; line-height: 1.5; }
.nge-cl-quests-elsewhere b { color: #dde; font-weight: 600; }
/* The Quests tab's number in green, apart from the cell counts (Ames 2026-10-13). */
.nge-cl-filters .nge-cl-quests-tab b, .nge-cl-filters .nge-cl-quests-tab.active b { color: #7cffb2; }
.nge-cl-quests-switch { font-size: 13px; padding: 6px 14px; }

.nge-cl-login-hint {
  padding: 8px 14px;
  text-align: center;
  font-size: 0.72em;
  color: #fa4;
  background: rgba(255, 170, 68, 0.05);
  border-top: 1px solid rgba(255, 170, 68, 0.1);
}

/* Help tab */
.nge-cl-help-tab.active {
  background: rgba(255, 136, 170, 0.12);
  color: #f8a;
  border-color: rgba(255, 136, 170, 0.25);
}
.nge-cl-badge.nge-cl-status--help {
  background: rgba(255, 136, 170, 0.15);
  color: #f8a;
}
.nge-cl-help-note {
  font-size: 13px;
  color: #99a;
  margin-top: 3px;
  line-height: 1.35;
  white-space: pre-wrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  cursor: pointer;
}
.nge-cl-help-note--expanded {
  -webkit-line-clamp: unset;
  display: block;
}
.nge-cl-help-note-more {
  display: block; background: none; border: none; padding: 2px 0 4px; cursor: pointer;
  color: #8bf; font: inherit; font-size: 12px;
}
.nge-cl-help-note-more:hover { color: #adf; text-decoration: underline; }
.nge-cl-help-resolved-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px 6px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #8b97ad;
  cursor: pointer;
  user-select: none;
}
.nge-cl-help-resolved-header:hover { color: #c9d3e6; }
.nge-cl-help-resolved-arrow {
  display: inline-block;
  transition: transform 0.15s;
  font-size: 0.9em;
}
.nge-cl-help-resolved-arrow--open {
  transform: rotate(90deg);
}

/* Claimed tab */
.nge-cl-claimed-tab.active {
  background: rgba(255, 215, 0, 0.12);
  color: #fd0;
  border-color: rgba(255, 215, 0, 0.25);
}
.nge-cl-claimer {
  font-size: 0.68em;
  color: #fd0;
  font-weight: 600;
}

/* In progress: someone else edited the cell in the last half hour. */
.nge-cl-busy {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  font-size: 0.68em;
  font-weight: 600;
  color: #ffb3df;
  background: rgba(255, 122, 200, 0.12);
  border: 1px solid rgba(255, 122, 200, 0.4);
  border-radius: 999px;
  padding: 1px 7px;
}
.nge-cl-busy-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #ff7ac8;
  animation: nge-cl-busy-pulse 1.6s ease-in-out infinite;
}
@keyframes nge-cl-busy-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .nge-cl-busy-dot { animation: none; } }

/* Claim error banner */
/* Play (util/play.ts): the bar on the slim view, and Play here on Available. */
.nge-cl-play-bar {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 10px 0;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(62, 236, 190, 0.45);
  background: rgba(62, 236, 190, 0.08);
  font-size: 13px;
}
.nge-cl-play-bar--quests { border-color: rgba(255, 211, 110, 0.4); background: rgba(255, 211, 110, 0.07); }
.nge-cl-play-label { display: inline-flex; align-items: center; gap: 6px; color: #dff6ff; font-weight: 600; letter-spacing: 0.04em; }
.nge-cl-play-label svg { color: #3eecbe; animation: nge-cl-play-pulse 1.6s ease-in-out infinite; }
@keyframes nge-cl-play-pulse { 50% { opacity: 0.45; } }
.nge-cl-play-link { background: none; border: none; padding: 0; color: #8fd4ff; font-size: 12px; cursor: pointer; text-decoration: underline; }
.nge-cl-play-gap { flex: 1; }
.nge-cl-play-skip, .nge-cl-play-stop { padding: 3px 10px; font-size: 12px; }
.nge-cl-play-here-row { display: flex; align-items: center; gap: 10px; margin: 6px 4px 8px; flex-wrap: wrap; }
.nge-cl-play-one { margin: 8px 10px 2px; flex-wrap: nowrap; }
.nge-cl-play-one .nge-cl-play-here { flex: none; white-space: nowrap; }
.nge-cl-play-one .nge-cl-play-here-hint { min-width: 0; line-height: 1.3; }
.nge-cl-play-here {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 5px 13px; border-radius: 999px; cursor: pointer;
  border: 1px solid rgba(62, 236, 190, 0.7);
  background: linear-gradient(135deg, rgba(8, 72, 64, 0.94), rgba(10, 48, 66, 0.94));
  color: #dcfff4; font: 700 12.5px/1 'Orbitron', Inter, system-ui, sans-serif; letter-spacing: 0.1em; text-transform: uppercase;
  text-shadow: 0 0 8px rgba(62, 236, 190, 0.6);
  box-shadow: 0 0 12px rgba(62, 236, 190, 0.3);
}
.nge-cl-play-here svg { color: #3eecbe; }
.nge-cl-play-here:hover { box-shadow: 0 0 18px rgba(62, 236, 190, 0.55); }
.nge-cl-play-here-hint { font-size: 12px; color: #9fb4cc; }
/* "Your new cell": a hologram flash at the top of the view, then gone. */
.nge-cl-newcell {
  position: fixed; top: 96px; left: 50%; z-index: 950; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 12px 34px 14px;
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  background: linear-gradient(160deg, rgba(10, 52, 52, 0.92), rgba(6, 14, 28, 0.94));
  box-shadow: inset 0 0 0 1px rgba(62, 236, 190, 0.55), inset 0 0 30px rgba(62, 236, 190, 0.12);
  color: #e6fff8; cursor: pointer; pointer-events: auto;
  animation: nge-cl-newcell 4200ms cubic-bezier(.16,1,.3,1) both;
}
@keyframes nge-cl-newcell {
  0% { opacity: 0; transform: translateX(-50%) scale(0.6, 0.05); filter: blur(6px) brightness(2.2); }
  10% { opacity: 1; transform: translateX(-50%) scale(1.04, 1); filter: blur(0) brightness(1.4); }
  16%, 85% { opacity: 1; transform: translateX(-50%) scale(1); filter: none; }
  100% { opacity: 0; transform: translateX(-50%) translateY(-10px) scale(0.96); filter: blur(3px); }
}
.nge-cl-newcell-ring { position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(160, 255, 230, 0.45), transparent); transform: translateX(-100%);
  animation: nge-cl-newcell-sweep 900ms ease-out 250ms both; }
@keyframes nge-cl-newcell-sweep { to { transform: translateX(100%); } }
.nge-cl-newcell-kicker { font: 600 10.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.26em; text-transform: uppercase; color: #3eecbe; }
.nge-cl-newcell-title { font: 700 24px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.04em; color: #fff; text-shadow: 0 0 14px rgba(62, 236, 190, 0.6); }
.nge-cl-newcell-id { font: 500 13px 'Inter', sans-serif; color: #9fe8d4; letter-spacing: 0.03em; max-width: 340px; text-align: center; }
@media (prefers-reduced-motion: reduce) { .nge-cl-newcell { animation: none; } .nge-cl-newcell-ring { display: none; } }
.nge-cl-error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: rgba(255, 80, 60, 0.12);
  border-bottom: 1px solid rgba(255, 80, 60, 0.2);
  color: #f86;
  font-size: 0.78em;
  cursor: pointer;
}
.nge-cl-error-dismiss {
  font-size: 1.1em;
  opacity: 0.6;
  margin-left: 8px;
}
.nge-cl-error-banner:hover .nge-cl-error-dismiss { opacity: 1; }
.nge-cl-limit {
  padding: 8px 14px;
  background: rgba(255, 170, 60, 0.1);
  border-bottom: 1px solid rgba(255, 170, 60, 0.25);
  color: #fc8;
  font-size: 0.8em;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.nge-cl-limit-head { display: flex; justify-content: space-between; gap: 8px; }
.nge-cl-limit-head .nge-cl-error-dismiss { cursor: pointer; opacity: 0.7; }
.nge-cl-limit-row { display: flex; justify-content: space-between; align-items: center; color: #dde; font-size: 1.05em; }
.nge-cl-limit-release {
  font-size: 1em;
  padding: 5px 14px;
  border-color: rgba(255, 170, 68, 0.5);
  color: #fc8;
}
.nge-cl-limit-release:hover { background: rgba(255, 170, 68, 0.15); }

/* Help response form */
.nge-cl-help-item {
  border-bottom: 1px solid rgba(120, 140, 255, 0.04);
}
.nge-cl-help-item--active {
  background: rgba(255, 136, 170, 0.08);
  border-left: 2px solid #f8a;
}
.nge-cl-help-item .nge-cl-row {
  border-bottom: none;
}
.nge-cl-btn--respond {
  font-size: 0.75em;
  padding: 3px 7px;
}
.nge-cl-response-form {
  padding: 6px 12px 10px 28px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.nge-cl-response-textarea {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid rgba(120, 140, 255, 0.15);
  border-radius: 6px;
  background: rgba(10, 10, 30, 0.6);
  color: #dde4f0;
  /* readable in a narrow panel (Ames 2026-10-24: "this text is way too small") */
  font-size: 14px;
  line-height: 1.45;
  font-family: inherit;
  resize: vertical;
  outline: none;
  box-sizing: border-box;
}
.nge-cl-response-textarea:focus {
  border-color: rgba(74, 158, 255, 0.3);
}
.nge-cl-response-input {
  width: 100%;
  padding: 5px 8px;
  border: 1px solid rgba(120, 140, 255, 0.12);
  border-radius: 5px;
  background: rgba(10, 10, 30, 0.5);
  color: #dde4f0;
  font-size: 13px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
}
.nge-cl-response-input:focus {
  border-color: rgba(74, 158, 255, 0.3);
}
.nge-cl-response-url-row {
  display: flex;
  gap: 4px;
  align-items: stretch;
}
.nge-cl-response-url-row .nge-cl-response-input {
  flex: 1;
  min-width: 0;
}
.nge-cl-btn--copy-state {
  font-size: 13px;
  padding: 4px 8px;
  white-space: nowrap;
  flex-shrink: 0;
}
.nge-cl-btn--submit-response {
  align-self: flex-end;
  border-color: rgba(68, 170, 102, 0.25);
  color: #4a6;
  padding: 6px 14px;
  font-size: 14px;
}
.nge-cl-btn--submit-response:hover { background: rgba(68, 170, 102, 0.12); }
.nge-cl-btn--submit-response:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* Response display on resolved items */
.nge-cl-response-display {
  padding: 4px 12px 8px 28px;
  font-size: 13px;
}
.nge-cl-response-label {
  color: #7f8;
  font-weight: 600;
  margin-bottom: 2px;
}
.nge-cl-response-text {
  color: #aab;
  line-height: 1.4;
  white-space: pre-wrap;
  margin-bottom: 3px;
}
.nge-cl-response-link {
  color: #8bf;
  cursor: pointer;
  text-decoration: none;
  margin-right: 10px;
}
.nge-cl-response-link:hover { color: #adf; text-decoration: underline; }
.nge-cl-response-layer {
  color: #889;
}
.nge-cl-btn--reply {
  display: inline-block;
  margin-top: 4px;
  font-size: 12px;
  padding: 3px 10px;
  color: #8cf;
  background: rgba(100, 180, 255, 0.1);
  border: 1px solid rgba(100, 180, 255, 0.2);
  border-radius: 4px;
  cursor: pointer;
}
.nge-cl-btn--reply:hover {
  background: rgba(100, 180, 255, 0.2);
}

/* ── Help Request Create Button ── */
.nge-cl-help-create-btn {
  background: rgba(255, 136, 170, 0.12);
  border: 1px solid rgba(255, 136, 170, 0.3);
  color: #f8a;
  font-size: 1.1em;
  font-weight: 700;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background 0.12s, transform 0.12s;
  flex-shrink: 0;
  line-height: 1;
}
.nge-cl-help-create-btn:hover {
  background: rgba(255, 136, 170, 0.22);
  transform: scale(1.1);
}
.nge-cl-help-create-btn.active {
  background: rgba(255, 136, 170, 0.28);
  color: #ffd0e0;
}

/* Prominent "New help request" call-to-action in the empty state. */
.nge-cl-help-create-cta {
  margin-top: 10px;
  padding: 7px 14px;
  font-size: 0.8em;
  font-weight: 600;
  color: #ffd0e0;
  background: rgba(255, 136, 170, 0.14);
  border: 1px solid rgba(255, 136, 170, 0.35);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.12s;
}
.nge-cl-help-create-cta:hover { background: rgba(255, 136, 170, 0.26); }

/* Segment-ID field in the create form. */
.nge-cl-help-segid-wrap {
  display: flex;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.nge-cl-help-segid-input {
  flex: 1;
  min-width: 0;
  background: rgba(0, 0, 0, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: #ccd;
  font-size: 0.78em;
  font-family: inherit;
  padding: 5px 8px;
}
.nge-cl-help-segid-input:focus {
  outline: none;
  border-color: rgba(255, 136, 170, 0.4);
}
.nge-cl-help-segid-input::placeholder { color: #556; }
.nge-cl-help-segid-use {
  flex-shrink: 0;
  font-size: 0.72em;
  padding: 4px 8px;
  color: #bcd;
  background: rgba(120, 140, 255, 0.1);
  border: 1px solid rgba(120, 140, 255, 0.22);
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
}
.nge-cl-help-segid-use:hover { background: rgba(120, 140, 255, 0.2); }
.nge-cl-help-create-err {
  color: #ff9d9d;
  font-size: 0.74em;
  margin: -2px 0 8px;
}

/* ── Help quick-add bar (always visible at top of Help list) ── */
/* Collapsed state: a quiet action button rather than a standing panel. */
.nge-cl-team-btn { margin-bottom: 6px; }
.nge-cl-btn--team { color: #9fe8c0; border-color: rgba(93, 255, 160, 0.35); }
.nge-cl-btn--annot { color: #9fd6ff; border-color: rgba(126, 202, 255, 0.4); }
.nge-cl-btn--join { color: #9fe8c0; border-color: rgba(93, 255, 160, 0.35); }
.nge-cl-btn--join:disabled { opacity: 0.6; cursor: default; }
.nge-cl-help-open-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  margin: 0 0 10px;
  padding: 8px 12px;
  background: rgba(74, 158, 255, 0.07);
  border: 1px dashed rgba(74, 158, 255, 0.28);
  border-radius: 8px;
  color: rgba(180, 200, 230, 0.9);
  font-size: 0.8em;
  font-weight: 600;
  letter-spacing: 0.02em;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.nge-cl-help-open-btn:hover {
  background: rgba(74, 158, 255, 0.14);
  border-color: rgba(74, 158, 255, 0.5);
  color: #e0ecff;
}
.nge-cl-help-open-plus { font-size: 1.15em; line-height: 1; opacity: 0.8; }

/* Expanded form. Recoloured from pink to the blue accent: the old
   rgba(255,136,170,…) treatment read as an error/alert sitting permanently at
   the top of the tab, rather than a form you could choose to use. */
.nge-cl-help-quickadd {
  background: rgba(74, 158, 255, 0.06);
  border: 1px solid rgba(74, 158, 255, 0.2);
  border-radius: 8px;
  padding: 10px 12px;
  margin: 0 0 10px;
}
.nge-cl-help-quickadd-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.8em;
  font-weight: 700;
  color: #9fc4f5;
  margin-bottom: 8px;
  letter-spacing: 0.02em;
}
.nge-cl-help-collapse {
  background: none;
  border: none;
  color: rgba(150, 175, 215, 0.7);
  font-size: 1em;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
}
.nge-cl-help-collapse:hover { color: #cfdcef; }
.nge-cl-help-quickadd-row {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 6px;
}
.nge-cl-help-quickadd-row:last-of-type { margin-bottom: 0; }
/* ── Themed <select> ──────────────────────────────────────────────────────
   The dropdown POPUP is drawn by the operating system, not by our CSS, so a
   dark-styled control still opened a light grey list with a blue highlight
   that looked nothing like the rest of the UI (and was hard to read).
   `color-scheme: dark` switches that native popup to dark chrome, and styling
   `option` sets the row colours Chrome honours. `appearance: none` plus a
   drawn chevron replaces the default OS arrow on the closed control. */
.nge-cl-help-issue-select,
select.nge-cl-response-input,
select.nge-cl-complete-type {
  color-scheme: dark;
  appearance: none;
  -webkit-appearance: none;
  background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.5l3.5 3.5 3.5-3.5' fill='none' stroke='%238fa6c8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 7px center;
  background-size: 11px;
  padding-right: 24px;
}
.nge-cl-help-issue-select option,
select.nge-cl-response-input option,
select.nge-cl-complete-type option {
  background: #0c1020;
  color: #cfdcef;
}
.nge-cl-help-issue-select:hover,
select.nge-cl-response-input:hover,
select.nge-cl-complete-type:hover {
  border-color: rgba(74, 158, 255, 0.35);
}

.nge-cl-help-kind { display: flex; gap: 4px; margin-bottom: 6px; }
.nge-cl-help-tochat { display: flex; align-items: center; gap: 6px; margin: -2px 0 6px; font-size: 0.74em; color: #9fb0c8; cursor: pointer; }
.nge-cl-help-tochat input { accent-color: #4a9eff; margin: 0; }
.nge-cl-help-kind-opt { flex: 1; background: rgba(0, 0, 0, 0.25); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; color: #9fb0c8; font: inherit; font-size: 0.76em; padding: 5px 6px; cursor: pointer; transition: border-color 0.15s, background 0.15s, color 0.15s; }
.nge-cl-help-kind-opt[aria-checked="true"] { background: rgba(70, 160, 255, 0.2); border-color: rgba(120, 190, 255, 0.8); color: #eaf4ff; }
.nge-cl-help-kind-opt--live[aria-checked="true"] { background: rgba(93, 255, 160, 0.16); border-color: rgba(93, 255, 160, 0.7); color: #d8ffe9; }
.nge-cl-help-kind-opt:focus-visible { outline: 2px solid #6cf; outline-offset: 1px; }
.nge-cl-help-kind-note { font-size: 0.72em; color: #9fe8c0; margin: -2px 0 6px; }
.nge-cl-badge--live { color: #9fe8c0 !important; border-color: rgba(93, 255, 160, 0.45) !important; }
.nge-cl-help-layers {
  position: relative;
  margin-top: 6px;
}
.nge-cl-help-layers-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  background-color: rgba(0, 0, 0, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: #cfdcef;
  font: inherit;
  font-size: 0.76em;
  padding: 5px 8px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s;
}
.nge-cl-help-layers-toggle:hover,
.nge-cl-help-layers-toggle[aria-expanded="true"] { border-color: rgba(120, 190, 255, 0.6); }
.nge-cl-help-layers-toggle:focus-visible { outline: 2px solid #6cf; outline-offset: 1px; }
.nge-cl-help-layers-summary { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.nge-cl-help-layers-caret { flex-shrink: 0; opacity: 0.7; }
.nge-cl-help-layers-menu {
  position: absolute;
  z-index: 5;
  left: 0;
  right: 0;
  top: calc(100% + 3px);
  max-height: 168px;
  overflow-y: auto;
  background: #0d1424;
  border: 1px solid rgba(120, 190, 255, 0.45);
  border-radius: 6px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  padding: 4px 0;
}
.nge-cl-help-layers-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 9px;
  font-size: 0.76em;
  color: #cfdcef;
  cursor: pointer;
}
.nge-cl-help-layers-item:hover { background: rgba(70, 160, 255, 0.14); }
.nge-cl-help-layers-item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.nge-cl-help-layers-item input { flex-shrink: 0; accent-color: #4a9eff; margin: 0; }
.nge-cl-help-layers-item--all { border-bottom: 1px solid rgba(255, 255, 255, 0.08); padding-bottom: 6px; margin-bottom: 2px; font-weight: 600; }
.nge-cl-help-issue-select {
  flex-shrink: 0;
  background-color: rgba(0, 0, 0, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  /* Was #ccd, which sat too dim against the panel. */
  color: #cfdcef;
  font-size: 0.76em;
  font-family: inherit;
  padding: 5px 6px;
  cursor: pointer;
  transition: border-color 0.15s;
}
.nge-cl-help-issue-select:focus { outline: none; border-color: rgba(74, 158, 255, 0.5); }
.nge-cl-help-note-input {
  flex: 1;
  min-width: 0;
  background: rgba(0, 0, 0, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: #ccd;
  font-size: 0.8em;
  font-family: inherit;
  padding: 6px 9px;
}
.nge-cl-help-note-input:focus { outline: none; border-color: rgba(255, 136, 170, 0.4); }
.nge-cl-help-note-input::placeholder { color: #667; }
.nge-cl-help-shot-icon {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: #bcd;
  background: rgba(120, 140, 255, 0.1);
  border: 1px solid rgba(120, 140, 255, 0.2);
  border-radius: 6px;
  cursor: pointer;
}
.nge-cl-help-shot-icon:hover { background: rgba(120, 140, 255, 0.2); color: #dde; }
.nge-cl-help-quickadd-submit {
  flex-shrink: 0;
  font-size: 0.78em;
  font-weight: 600;
  color: #fff;
  background: rgba(74, 158, 255, 0.85);
  border: 1px solid rgba(120, 185, 255, 0.7);
  border-radius: 6px;
  padding: 6px 14px;
  cursor: pointer;
}
.nge-cl-help-quickadd-submit:hover { background: rgba(96, 175, 255, 1); }
.nge-cl-help-shot-preview--sm { margin-top: 6px; }
.nge-cl-help-shot-preview--sm img { max-height: 48px; border-radius: 4px; }

/* ── Help Request Create Form ── */
.nge-cl-btn--tagdone {
  font-size: 16px;
  padding: 4px 12px;
  border-color: rgba(96, 192, 96, 0.5) !important;
}

.nge-cl-tags-lanes { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }

/* ── Grouped tab bar ── */
.nge-cl-filters--grouped { display: flex; flex-wrap: wrap; gap: 10px 14px; padding: 10px 12px 8px; background: transparent; }
/* Your Lost Fragments in My Cells, as rows like your claims (Ames 2026-11-21). */
.nge-cl-badge--frag { background: rgba(255, 211, 90, 0.14); border: 1px solid rgba(255, 211, 90, 0.45); color: #ffd35a; }
.nge-cl-pip--frag { background: #ffd35a; box-shadow: 0 0 6px rgba(255, 211, 90, 0.6); }
.nge-cl-frag-group { color: #a9c3e0; }
.nge-cl-frag-rows { flex: none; overflow: visible; padding-bottom: 0; }
.nge-cl-frags { margin: 4px 8px 8px; padding: 8px 10px; border-radius: 9px; border: 1px solid rgba(127, 190, 255, 0.25); background: rgba(74, 158, 255, 0.06); }
.nge-cl-frags-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; font: 600 11px 'Orbitron', Inter, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #8fd6ff; }
.nge-cl-frags-n { font: 500 12px Inter, sans-serif; letter-spacing: 0; text-transform: none; color: #a9c3e0; }
.nge-cl-frags-n.full { color: #ffd35a; font-weight: 600; }
.nge-cl-frag { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid rgba(127, 190, 255, 0.12); }
.nge-cl-frag:first-of-type { border-top: 0; }
.nge-cl-frag-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.nge-cl-frag-id { font: 600 13px 'JetBrains Mono', ui-monospace, monospace; color: #e6f0ff; }
.nge-cl-frag-meta { font-size: 12px; color: #a9c3e0; }
.nge-cl-frag-chip { display: inline-block; padding: 1px 6px; margin-right: 4px; border-radius: 4px; background: rgba(255, 211, 90, 0.14); border: 1px solid rgba(255, 211, 90, 0.45); color: #ffd35a; font: 700 10px Inter, sans-serif; letter-spacing: 0.06em; }
/* Folding the tabs (Ames 2026-11-20). */
.nge-cl-filters--foldable { position: relative; padding-right: 40px; }
.nge-cl-tabshead { display: flex; align-items: center; gap: 10px; padding: 10px 12px 8px; }
.nge-cl-title--tab { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.nge-cl-title-sep { color: rgba(127, 190, 255, 0.6); }
.nge-cl-tabshead-name { color: #8fd6ff; }
.nge-cl-tabsfold--out { flex: none; margin-left: 0 !important; margin-right: 4px; }
.nge-cl-filters .nge-cl-tabsfold, .nge-cl-tabsfold { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; padding: 4px 9px; min-width: 0;
  border: 1px solid rgba(127, 190, 255, 0.28); border-radius: 6px; background: transparent; color: #a9c3e0; font: 500 12px/1 Inter, system-ui, sans-serif; cursor: pointer; }
.nge-cl-filters .nge-cl-tabsfold:hover, .nge-cl-tabsfold:hover { border-color: rgba(127, 216, 255, 0.6); background: rgba(74, 158, 255, 0.12); color: #e6f0ff; }
.nge-cl-filters .nge-cl-tabsfold--in { position: absolute; top: 10px; right: 12px; padding: 5px 6px; }
.nge-cl-tabgroup { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.nge-cl-tabgroup--cells { flex: 1 1 100%; }
.nge-cl-tabgroup-label { font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; color: var(--grp); opacity: 0.85; }
.nge-cl-tabgroup-row { display: flex; gap: 4px; flex-wrap: wrap; }
/* Help: All requests or Mine, a small two way switch above the list. */
.nge-cl-help-scope { display: inline-flex; margin: 10px 12px 2px; border: 1px solid rgba(100, 200, 255, 0.28); border-radius: 7px; overflow: hidden; }
.nge-cl-help-scope button {
  background: transparent; border: 0; padding: 5px 12px; cursor: pointer;
  font: 600 12.5px 'Inter', 'Segoe UI', sans-serif; color: rgba(200, 225, 255, 0.7);
  transition: background 0.15s, color 0.15s;
}
.nge-cl-help-scope button + button { border-left: 1px solid rgba(100, 200, 255, 0.28); }
.nge-cl-help-scope button b { margin-left: 4px; color: #64c8ff; font-weight: 600; }
.nge-cl-help-scope button:hover { color: #e6f4ff; background: rgba(100, 200, 255, 0.08); }
.nge-cl-help-scope button.active { color: #fff; background: rgba(100, 200, 255, 0.18); }
.nge-cl-tabgroup-head { display: flex; align-items: center; gap: 10px; }
/* Dataset links (MEC): small HUD labels, a diamond marker each, a thin
   divider between, glow and a sweeping underline on hover (Ames: "not very
   scifi UI"; before that "just a little blue clickable word"). */
.nge-cl-headlinks { margin-left: auto; display: flex; align-items: center; }
.nge-cl-howto {
  position: relative; display: inline-flex; align-items: center; gap: 6px;
  padding: 2px 0; font-size: 9.5px; font-weight: 600; letter-spacing: 0.16em;
  text-transform: uppercase; color: rgba(126, 202, 255, 0.78); text-decoration: none;
  transition: color 0.15s, text-shadow 0.15s;
}
.nge-cl-howto + .nge-cl-howto { margin-left: 11px; padding-left: 11px; border-left: 1px solid rgba(126, 202, 255, 0.22); }
.nge-cl-howto::before {
  content: ''; width: 5px; height: 5px; flex: none; transform: rotate(45deg);
  border: 1px solid currentColor; transition: background 0.15s, box-shadow 0.15s;
}
.nge-cl-howto::after {
  content: ''; position: absolute; left: 11px; right: 0; bottom: -2px; height: 1px;
  background: linear-gradient(90deg, currentColor, transparent);
  transform: scaleX(0); transform-origin: left; transition: transform 0.22s ease-out;
}
.nge-cl-howto + .nge-cl-howto::after { left: 22px; }
.nge-cl-howto:hover { color: #e6f7ff; text-shadow: 0 0 8px rgba(126, 202, 255, 0.75); }
.nge-cl-howto:hover::before { background: currentColor; box-shadow: 0 0 6px rgba(126, 202, 255, 0.9); }
.nge-cl-howto:hover::after { transform: scaleX(1); }
.nge-cl-howto--open { color: #e6f7ff; }
.nge-cl-howto--open::before { background: currentColor; }
.nge-cl-howto-panel {
  margin: 4px 12px 10px;
  padding: 10px 12px 8px;
  border-radius: 10px;
  background: rgba(66, 213, 236, 0.06);
  border: 1px solid rgba(66, 213, 236, 0.28);
  animation: nge-cl-howto-in 0.2s ease-out both;
  /* Scrolls on a laptop screen instead of filling the panel (M Sorek, report 293). */
  max-height: min(42vh, 360px);
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(66, 213, 236, 0.4) transparent;
}
@keyframes nge-cl-howto-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.nge-cl-howto-panel-head {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 10.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;
  color: #7ee8ff; margin-bottom: 6px;
}
.nge-cl-howto-close {
  background: none; border: none; color: #8aa; font-size: 16px; line-height: 1; cursor: pointer; padding: 0 2px;
}
.nge-cl-howto-close:hover { color: #fff; }
:deep(.nge-cl-howto-steps) {
  margin: 0; padding-left: 20px;
  font-size: 12.5px; line-height: 1.5; color: #cfdcef;
}
:deep(.nge-cl-howto-steps li) { margin: 3px 0; padding-left: 2px; }
:deep(.nge-cl-howto-steps li::marker) { color: #42d5ec; font-weight: 700; }
:deep(.nge-cl-howto-steps b) { color: #fff; font-weight: 600; }
:deep(.nge-cl-howto-steps a) { color: #7ecaff; }
:deep(.nge-cl-howto-steps a:hover) { color: #fff; }
.nge-cl-tabgroup--cells { --grp: #42d5ec; }
.nge-cl-tabgroup--community { --grp: #e6c760; }
.nge-cl-tabgroup--mine { --grp: #c98bff; }
.nge-cl-filters--grouped button {
  flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px;
  padding: 5px 11px; border-radius: 8px; font-size: 12.5px; font-weight: 500;
  color: rgba(220, 232, 245, 0.78); background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.nge-cl-filters--grouped button b { font-weight: 700; font-size: 11.5px; color: var(--grp); }
.nge-cl-filters--grouped button:hover { border-color: color-mix(in srgb, var(--grp) 45%, transparent); color: #fff; }
.nge-cl-filters--grouped button.active {
  color: #fff; background: color-mix(in srgb, var(--grp) 16%, transparent);
  border-color: color-mix(in srgb, var(--grp) 60%, transparent);
  box-shadow: 0 0 14px color-mix(in srgb, var(--grp) 22%, transparent), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

/* ── Show tags on the map ── */
.nge-cl-map-switch {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; cursor: pointer;
  margin: 8px 0 10px; padding: 9px 12px; border-radius: 10px;
  background: rgba(230, 199, 96, 0.06); border: 1px solid rgba(230, 199, 96, 0.22);
  font-size: 13px; font-weight: 600; color: #f0e3b0;
}
.nge-cl-map-switch input { position: absolute; opacity: 0; pointer-events: none; }
.nge-cl-map-switch-track { width: 34px; height: 18px; border-radius: 10px; background: rgba(255, 255, 255, 0.14); position: relative; transition: background 0.15s; flex: 0 0 auto; }
.nge-cl-map-switch-track span { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #cfd8e3; transition: transform 0.15s; }
.nge-cl-map-switch--on .nge-cl-map-switch-track { background: #e6c760; }
.nge-cl-map-switch--on .nge-cl-map-switch-track span { transform: translateX(16px); background: #1a1405; }
.nge-cl-map-switch-note { flex-basis: 100%; font-size: 11.5px; font-weight: 400; color: rgba(240, 227, 176, 0.65); margin-left: 44px; margin-top: -4px; }

/* ── Tag rows as cards: a type-coloured stripe, readable text ── */
.nge-cl-tag-card {
  margin: 0 0 8px; border: 1px solid rgba(255, 255, 255, 0.07); border-left: 3px solid var(--tag-color);
  border-radius: 10px; background: linear-gradient(158deg, rgba(20, 26, 36, 0.9), rgba(10, 14, 22, 0.9));
  padding: 4px 2px;
}
.nge-cl-tag-card:hover { border-color: rgba(255, 255, 255, 0.14); border-left-color: var(--tag-color); }
.nge-cl-tag-card .nge-cl-row-name { font-size: 14px; font-weight: 700; color: #eef4fb; letter-spacing: 0.01em; }
.nge-cl-tag-card .nge-cl-row-name .nge-cl-notes { font-size: 11.5px; font-weight: 500; }
.nge-cl-tag-card .nge-cl-notes { font-size: 12px; color: rgba(190, 205, 222, 0.75); }
.nge-cl-tag-card .nge-cl-row-meta .nge-cl-notes:first-child {
  font-family: ui-monospace, 'SF Mono', 'Cascadia Code', monospace; font-size: 11px; color: rgba(150, 200, 240, 0.7);
}
.nge-cl-tag-card .nge-cl-pip { box-shadow: 0 0 8px var(--tag-color); }
.nge-cl-tags-lanes + .nge-cl-tags-lanes { margin-top: 6px; }
.nge-cl-lanes-label {
  width: 52px; flex: 0 0 auto;
  font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: rgba(170, 187, 204, 0.6);
}
.nge-cl-tags-lanes button {
  padding: 4px 10px; border-radius: 12px; font-size: 11.5px; cursor: pointer;
  background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); color: #abc;
}
.nge-cl-tags-lanes button.nge-cl-lane--active {
  background: rgba(245,209,66,0.14); border-color: rgba(245,209,66,0.5); color: #ffe9a0;
}

.nge-cl-tags-hint {
  font-size: 11.5px;
  color: rgba(255, 255, 255, 0.5);
  line-height: 1.45;
}

/* ── AI tab (model-detected candidates) ── */
.nge-cl-ai-conf {
  font-weight: 700;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 11.5px;
  margin-left: 2px;
}
.nge-cl-btn--split {
  font-size: 14px;
  border-color: rgba(255, 140, 60, 0.4) !important;
}
.nge-cl-btn--split-active {
  background: rgba(255, 140, 60, 0.2) !important;
  border-color: rgba(255, 160, 80, 0.8) !important;
}
.nge-cl-ai-credit {
  font-size: 10.5px;
  color: rgba(255, 255, 255, 0.45);
  margin: -4px 0 9px;
}
.nge-cl-ai-scale { display: flex; align-items: center; gap: 7px; }
.nge-cl-ai-scale-bar {
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: linear-gradient(90deg, #4a9eff, #ffd700);
}
.nge-cl-ai-dot { border-radius: 50%; flex-shrink: 0; }
.nge-cl-ai-dot--cool { width: 8px; height: 8px; background: #4a9eff; }
.nge-cl-ai-dot--hot {
  width: 14px; height: 14px;
  background: #ffd700;
  box-shadow: 0 0 7px rgba(255, 215, 0, 0.6);
}
.nge-cl-ai-scale-labels {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.4);
  margin-top: 3px;
}
.nge-cl-ai-group {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px 6px;
  margin-top: 8px;
  cursor: pointer;
  border-bottom: 1px solid rgba(100, 200, 255, 0.14);
  user-select: none;
}
.nge-cl-ai-group-caret { color: rgba(100, 200, 255, 0.7); width: 12px; }
.nge-cl-ai-group-name {
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: rgba(160, 215, 255, 0.9);
  font-family: 'Consolas', 'Monaco', monospace;
}
.nge-cl-ai-group-heat {
  margin-left: auto;
  padding: 3px 9px;
  border-radius: 11px;
  font-size: 11px;
  cursor: pointer;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.12);
  color: #abc;
}
.nge-cl-ai-group-heat.nge-cl-lane--active {
  background: rgba(245,209,66,0.14);
  border-color: rgba(245,209,66,0.5);
  color: #ffe9a0;
}

/* ── connectome.quest resources (Help tab footer) ── */
.nge-cl-quest {
  margin-top: 14px;
  padding: 12px 12px 10px;
  border: 1px solid rgba(100, 200, 255, 0.12);
  border-radius: 8px;
  background: rgba(100, 200, 255, 0.04);
}
.nge-cl-quest-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: rgba(100, 200, 255, 0.75);
  text-transform: uppercase;
  margin-bottom: 8px;
}
.nge-cl-quest-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 4px 10px;
}
.nge-cl-quest-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 6px;
  border-radius: 5px;
  color: rgba(255, 255, 255, 0.75);
  text-decoration: none;
  font-size: 12px;
  transition: background 0.12s ease, color 0.12s ease;
}
.nge-cl-quest-link:hover {
  background: rgba(100, 200, 255, 0.1);
  color: #fff;
}
.nge-cl-quest-icon { font-size: 13px; line-height: 1; }
.nge-cl-quest-label { white-space: nowrap; }

.nge-cl-help-create {
  background: rgba(255, 136, 170, 0.04);
  border: 1px solid rgba(255, 136, 170, 0.15);
  border-radius: 8px;
  padding: 12px 14px;
  margin-bottom: 10px;
}

.nge-cl-help-create-title {
  font-size: 0.88em;
  font-weight: 700;
  color: #f8a;
  margin-bottom: 4px;
}

.nge-cl-help-create-hint {
  font-size: 0.72em;
  color: #778;
  margin-bottom: 10px;
}

.nge-cl-help-create-row {
  margin-bottom: 8px;
}

.nge-cl-help-create-label {
  display: block;
  font-size: 0.72em;
  font-weight: 600;
  color: #99a;
  margin-bottom: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.nge-cl-help-create-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.nge-cl-help-chip {
  padding: 3px 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.04);
  color: #99a;
  font-size: 0.72em;
  cursor: pointer;
  transition: all 0.12s;
}
.nge-cl-help-chip:hover {
  background: rgba(255, 136, 170, 0.08);
  border-color: rgba(255, 136, 170, 0.2);
}
.nge-cl-help-chip--active {
  background: rgba(255, 136, 170, 0.15);
  border-color: rgba(255, 136, 170, 0.35);
  color: #f8a;
  font-weight: 600;
}

.nge-cl-help-create-note {
  width: 100%;
  /* border-box: width 100% plus padding and border poked past the form's
     right edge (fit audit 2026-09-28). */
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  color: #ccd;
  font-size: 0.78em;
  padding: 6px 8px;
  resize: vertical;
  margin-bottom: 8px;
  font-family: inherit;
}
.nge-cl-help-create-note:focus {
  outline: none;
  border-color: rgba(255, 136, 170, 0.3);
}

.nge-cl-help-shot-row {
  display: flex;
  align-items: flex-start;
  margin-bottom: 8px;
}
.nge-cl-help-shot-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid rgba(74, 158, 255, 0.3);
  background: rgba(74, 158, 255, 0.06);
  color: #8bf;
  font-size: var(--nge-fs-sm);
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s;
}
.nge-cl-help-shot-btn:hover {
  background: rgba(74, 158, 255, 0.14);
  border-color: rgba(74, 158, 255, 0.6);
}
.nge-cl-help-shot-preview {
  position: relative;
  display: inline-block;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid rgba(255, 136, 170, 0.3);
}
.nge-cl-help-shot-preview img {
  display: block;
  width: 110px;
  height: 62px;
  object-fit: cover;
}
.nge-cl-help-shot-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: none;
  background: rgba(0, 0, 0, 0.65);
  color: #fff;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}
.nge-cl-help-shot-remove:hover { background: rgba(255, 80, 80, 0.85); }

.nge-cl-help-shot-thumb {
  display: inline-block;
  margin-top: 4px;
  border-radius: 5px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  transition: border-color 0.15s, transform 0.1s;
}
.nge-cl-help-shot-thumb:hover {
  border-color: rgba(74, 200, 255, 0.55);
  transform: translateY(-1px);
}
.nge-cl-help-shot-thumb img {
  display: block;
  width: 192px;
  height: 108px;
  object-fit: cover;
}

.nge-cl-help-create-actions {
  display: flex;
  gap: 8px;
}

.nge-cl-help-create-submit {
  padding: 5px 14px;
  border-radius: 6px;
  border: 1px solid rgba(255, 136, 170, 0.3);
  background: rgba(255, 136, 170, 0.1);
  color: #f8a;
  font-size: 0.78em;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.12s;
}
.nge-cl-help-create-submit:hover {
  background: rgba(255, 136, 170, 0.2);
}

.nge-cl-help-create-cancel {
  padding: 5px 14px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: none;
  color: #778;
  font-size: 0.78em;
  cursor: pointer;
}
.nge-cl-help-create-cancel:hover {
  color: #aab;
}

/* Slide transition for create form */
.nge-slide-enter-active { transition: all 0.2s ease-out; }
.nge-slide-leave-active { transition: all 0.15s ease-in; }
.nge-slide-enter-from, .nge-slide-leave-to {
  opacity: 0;
  max-height: 0;
  margin-bottom: 0;
  padding-top: 0;
  padding-bottom: 0;
  overflow: hidden;
}
.nge-slide-enter-to, .nge-slide-leave-from {
  max-height: 250px;
}

/* Marked solved: a short, happy card (Ames 2026-10-27). */
.nge-cl-solved {
  display: flex; align-items: center; gap: 10px;
  margin: 6px 0 8px; padding: 8px 12px;
  border-radius: 10px; border: 1px solid rgba(111, 224, 160, 0.55);
  background: linear-gradient(90deg, rgba(111, 224, 160, 0.16), rgba(111, 224, 160, 0.05));
  color: #d8f7e6; font: 500 13px/1.35 'Inter', system-ui, sans-serif;
  animation: ngeSolvedIn 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) both, ngeSolvedOut 0.5s ease-in 3.7s both;
}
.nge-cl-solved b { color: #fff; }
.nge-cl-solved-check {
  flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; border-radius: 50%;
  background: #6fe0a0; color: #062014; font-weight: 800; font-size: 14px;
  box-shadow: 0 0 0 0 rgba(111, 224, 160, 0.6);
  animation: ngeSolvedRing 1.1s ease-out 0.25s;
}
.nge-cl-solved-nurro { width: 34px; height: 34px; object-fit: contain; flex-shrink: 0; }
@keyframes ngeSolvedIn { from { opacity: 0; transform: translateY(-6px) scale(0.96); } to { opacity: 1; transform: none; } }
@keyframes ngeSolvedOut { to { opacity: 0; } }
@keyframes ngeSolvedRing { to { box-shadow: 0 0 0 12px rgba(111, 224, 160, 0); } }
@media (prefers-reduced-motion: reduce) { .nge-cl-solved, .nge-cl-solved-check { animation: none; } }
body.nge-calm .nge-cl-solved, body.nge-calm .nge-cl-solved-check { animation: none; }
/* ── Dataset grouping for Help tab ── */
.nge-cl-help-ds-group {
  margin-bottom: 4px;
}
.nge-cl-help-ds-group--cross .nge-cl-help-item {
  opacity: 0.78;
}
.nge-cl-help-ds-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  margin: 6px 0 4px;
  border-radius: 5px;
  background: rgba(120, 140, 255, 0.04);
  border: 1px solid rgba(120, 140, 255, 0.1);
  cursor: pointer;
  user-select: none;
  transition: background 0.12s;
}
.nge-cl-help-ds-header:hover {
  background: rgba(120, 140, 255, 0.08);
}
.nge-cl-help-ds-arrow {
  font-size: 10px;
  color: #8b97ad;
  display: inline-block;
  transition: transform 0.15s;
  width: 8px;
  text-align: center;
}
.nge-cl-panel--opening { visibility: hidden; }
.nge-cl-help-ds-arrow--collapsed {
  transform: rotate(-90deg);
}
/* Readable at a glance (Ames 2026-10-26: "this text is too small"). */
.nge-cl-help-ds-name {
  font: 600 13px/1.3 'Inter', system-ui, sans-serif;
  color: #dce6f5;
  flex: 1;
}
.nge-cl-help-ds-tag {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  padding: 2px 6px;
  border-radius: 8px;
}
.nge-cl-help-ds-tag--current {
  background: rgba(127, 255, 136, 0.1);
  border: 1px solid rgba(127, 255, 136, 0.2);
  color: #7f8;
}
.nge-cl-help-ds-tag--other {
  background: rgba(245, 166, 35, 0.08);
  border: 1px solid rgba(245, 166, 35, 0.18);
  color: rgba(245, 166, 35, 0.85);
}
.nge-cl-help-ds-switch { cursor: pointer; font-family: inherit; font-size: 11px; }
.nge-cl-help-ds-switch:hover {
  background: rgba(245, 166, 35, 0.22);
  border-color: rgba(245, 166, 35, 0.5);
  color: #ffd27a;
}
.nge-cl-help-ds-count {
  font-size: 11px;
  font-weight: 700;
  color: #889;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  min-width: 20px;
  height: 18px;
  line-height: 18px;
  text-align: center;
  padding: 0 5px;
}
.nge-cl-help-item--cross {
  border-left: 2px solid rgba(245, 166, 35, 0.3);
}

/* ── Cross-dataset jump confirmation modal ── */
.nge-cl-jumpconfirm-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(5, 8, 16, 0.6);
  backdrop-filter: blur(4px);
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
}
.nge-cl-jumpconfirm {
  background: linear-gradient(180deg, #0f1626 0%, #0a1020 100%);
  border: 1px solid rgba(245, 166, 35, 0.3);
  border-radius: 10px;
  padding: 22px 24px;
  width: 460px;
  max-width: calc(92 * var(--nge-vw, 1vw));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5),
              0 0 40px rgba(245, 166, 35, 0.08) inset;
  color: #e0e0e0;
}
.nge-cl-jumpconfirm-title {
  font-size: 1.05em;
  font-weight: 700;
  color: #f5a623;
  margin-bottom: 10px;
}
.nge-cl-jumpconfirm-body {
  font-size: 0.88em;
  line-height: 1.5;
  color: #bcc;
  margin-bottom: 12px;
}
.nge-cl-jumpconfirm-body strong {
  color: #fff;
  font-family: ui-monospace, 'Cascadia Code', monospace;
}
.nge-cl-jumpconfirm-warn {
  font-size: 0.82em;
  color: #f5a623;
  background: rgba(245, 166, 35, 0.06);
  border: 1px solid rgba(245, 166, 35, 0.18);
  padding: 8px 10px;
  border-radius: 5px;
  margin-bottom: 12px;
  line-height: 1.4;
}
.nge-cl-jumpconfirm-url-row {
  display: flex;
  gap: 6px;
  margin-bottom: 16px;
}
.nge-cl-jumpconfirm-url {
  flex: 1;
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(120, 140, 255, 0.18);
  border-radius: 4px;
  padding: 6px 8px;
  color: #abc;
  font-family: ui-monospace, 'Cascadia Code', monospace;
  font-size: 0.78em;
  outline: none;
}
.nge-cl-jumpconfirm-url:focus {
  border-color: rgba(120, 140, 255, 0.4);
}
.nge-cl-jumpconfirm-copy {
  background: rgba(120, 140, 255, 0.1);
  border: 1px solid rgba(120, 140, 255, 0.25);
  border-radius: 4px;
  color: #abf;
  font-size: 0.85em;
  padding: 6px 12px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s;
}
.nge-cl-jumpconfirm-copy:hover {
  background: rgba(120, 140, 255, 0.2);
}
.nge-cl-jumpconfirm-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
.nge-cl-jumpconfirm-cancel,
.nge-cl-jumpconfirm-go {
  padding: 7px 16px;
  border-radius: 5px;
  font-size: 0.92em;
  cursor: pointer;
  transition: background 0.12s;
}
.nge-cl-jumpconfirm-cancel {
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #abc;
}
.nge-cl-jumpconfirm-cancel:hover {
  background: rgba(255, 255, 255, 0.05);
}
.nge-cl-jumpconfirm-go {
  background: rgba(245, 166, 35, 0.15);
  border: 1px solid rgba(245, 166, 35, 0.4);
  color: #f5a623;
  font-weight: 600;
}
.nge-cl-jumpconfirm-go:hover {
  background: rgba(245, 166, 35, 0.25);
}

/* ── Save-link row inside cross-dataset modal ── */
.nge-cl-jumpconfirm-save-row {
  display: flex;
  justify-content: center;
  margin-bottom: 12px;
}
.nge-cl-jumpconfirm-save {
  background: rgba(127, 255, 136, 0.08);
  border: 1px solid rgba(127, 255, 136, 0.25);
  color: #7f8;
  border-radius: 5px;
  padding: 7px 14px;
  font-size: 0.88em;
  cursor: pointer;
  transition: background 0.12s;
}
.nge-cl-jumpconfirm-save:hover:not(:disabled) {
  background: rgba(127, 255, 136, 0.18);
}
.nge-cl-jumpconfirm-save:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* ── Links tab ── */
.nge-cl-links-tab.active {
  background: rgba(120, 140, 255, 0.14);
  color: #abf;
  border-color: rgba(120, 140, 255, 0.28);
}
.nge-cl-link-ownership {
  display: flex;
  gap: 6px;
  padding: 6px 10px 4px;
}
.nge-cl-link-ownership button {
  background: transparent;
  border: 1px solid rgba(120, 140, 255, 0.18);
  color: #99a;
  border-radius: 12px;
  padding: 3px 10px;
  font-size: 0.78em;
  cursor: pointer;
  transition: background 0.12s;
}
.nge-cl-link-ownership button:hover {
  background: rgba(120, 140, 255, 0.08);
}
.nge-cl-link-ownership button.active {
  background: rgba(120, 140, 255, 0.16);
  color: #abf;
  border-color: rgba(120, 140, 255, 0.4);
}
.nge-cl-link-public-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82em;
  color: #99a;
  margin: 6px 0 4px;
  cursor: pointer;
  user-select: none;
}
.nge-cl-link-item--starred {
  background: rgba(245, 209, 66, 0.04);
}
.nge-cl-link-title {
  font-weight: 600;
  color: #cde;
}
.nge-cl-link-rename input {
  font-size: 0.95em;
}

/* ── Slim view: one row, no top bar, no tabs (Ames 2026-10-01) ── */
.nge-cl-caret, .nge-cl-slim-expand, .nge-cl-slim-next, .nge-cl-slim-close {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0; flex-shrink: 0;
  border-radius: 999px; cursor: pointer;
  color: #9fdcff; background: rgba(100, 200, 255, 0.12);
  border: 1px solid rgba(100, 200, 255, 0.4);
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}
.nge-cl-caret:hover, .nge-cl-slim-expand:hover, .nge-cl-slim-next:hover, .nge-cl-slim-close:hover {
  background: rgba(100, 200, 255, 0.22); border-color: rgba(100, 200, 255, 0.75); color: #d4f0ff;
  box-shadow: 0 0 10px rgba(79, 207, 255, 0.35);
}
.nge-cl-topbar .nge-cl-title { margin-right: auto; }
.nge-cl-topbar .nge-cl-gear { margin-left: 0; }
.nge-cl-caret { margin-right: 10px; }
.nge-cl-panel--slim { max-height: calc(100 * var(--nge-vh, 1vh) - 64px); cursor: grab; }
.nge-cl-panel--slim > :not(.nge-cl-list):not(.nge-cl-play-bar):not(.nge-cl-start-note):not(.nge-cl-slim-close) { display: none !important; }
/* The slim Lost Fragments box keeps its resize corner (Ames 2026-11-20: "I want to be able to resize this box, period"). */
.nge-cl-panel.nge-cl-panel--slim.nge-cl-panel--slimorph > .nge-cl-resize.nge-cl-resize,
.nge-cl-panel.nge-cl-panel--slim.nge-cl-panel--slimquest > .nge-cl-resize.nge-cl-resize { display: flex !important; }
.nge-cl-panel--slim .nge-cl-list {
  flex: 0 1 auto; overflow-y: auto; position: relative;
  /* The expand arrow on the left, where the full panel keeps its shrink
     arrow; the next cell arrow on the right (Ames 2026-10-20). */
  padding: 4px var(--slim-r, 14px) 4px 76px;
}
/* The one row needs no "this is the one" marking: no green wash or rail
   pressed against the caret, no "viewing" tag. */
.nge-cl-panel--slim .nge-cl-row,
.nge-cl-panel--slim .nge-cl-row:hover { background: none; box-shadow: none; padding-left: 4px; }
.nge-cl-panel--slim .nge-cl-viewing { display: none; }
/* Complete, in the slim view: part of the panel, not a box inside a box. */
.nge-cl-panel--slim .nge-cl-list > .nge-cl-complete {
  margin: 4px calc(-1 * var(--slim-r, 14px)) -4px -76px; padding: 12px 16px 16px;
  border: none; border-top: 1px solid rgba(74, 150, 224, 0.25); border-radius: 0;
  background: rgba(10, 24, 44, 0.55);
}
.nge-cl-caret--on {
  background: rgba(79, 207, 255, 0.26); border-color: #4fcfff; color: #e6f7ff;
  box-shadow: 0 0 10px rgba(79, 207, 255, 0.4);
}
/* Tags and AI tabs: the hint, filter rows and Resolved toggle sat flush
   against the panel edge (Ames 2026-10-01). */
.nge-cl-list > .nge-cl-tags-hint,
.nge-cl-list > .nge-cl-tags-lanes,
.nge-cl-list > .nge-cl-help-resolved-toggle { margin-left: 14px; margin-right: 14px; }
.nge-cl-list > .nge-cl-quest { margin-left: 10px; margin-right: 10px; }
/* Banners (errors, the claim limit) and the Complete form still show: the
   slim panel grows to fit them. */
.nge-cl-panel--slim .nge-cl-list > :not(.nge-cl-row):not(.nge-cl-slim-expand):not(.nge-cl-slim-next):not(.nge-cl-slim-icon):not(.nge-cl-slim-claim-row) { margin-left: -76px; margin-right: calc(-1 * var(--slim-r, 14px)); cursor: default; }
/* "Claim a new cell" on the empty slim bar: the library's own Claim button,
   a little stronger, so it reads as the next thing to do (Ames 2026-10-21). */
.nge-cl-setpick { display: inline-flex; align-self: flex-start; width: max-content; margin: 8px 10px 4px; border: 1px solid rgba(110, 190, 255, 0.4); border-radius: 999px; padding: 2px; background: rgba(8, 20, 40, 0.6); }
.nge-cl-setpick button { all: unset; cursor: pointer; padding: 4px 13px; border-radius: 999px; font: 500 12.5px Inter, sans-serif; color: #9fc3e6; transition: background 0.2s, color 0.2s; }
.nge-cl-setpick button:hover { color: #e6f4ff; }
.nge-cl-setpick button.on { background: rgba(80, 170, 255, 0.28); color: #fff; }
.nge-cl-setpick button:focus-visible { outline: 1px solid #6ec3ff; }
.nge-cl-setoffer { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 18px 9px 20px; border-top: 1px solid rgba(110, 190, 255, 0.14); font-size: 13px; color: #8fb0cc; }
.nge-cl-set { display: flex; align-items: center; gap: 10px; padding: 8px 18px 10px 20px; border-top: 1px solid rgba(110, 190, 255, 0.14); font-size: 13px; color: #8fb0cc; }
.nge-cl-set-label { letter-spacing: 0.04em; }
.nge-cl-set-pips { display: inline-flex; gap: 4px; }
.nge-cl-set-pips i { width: 9px; height: 9px; border-radius: 50%; border: 1px solid rgba(110, 190, 255, 0.55); background: transparent; transition: background 0.3s, box-shadow 0.3s; }
.nge-cl-set-pips i.on { background: #6ec3ff; border-color: #6ec3ff; box-shadow: 0 0 6px rgba(110, 195, 255, 0.7); }
.nge-cl-set-n { margin-left: auto; color: #cfe8ff; font-weight: 600; }
.nge-cl-set--done .nge-cl-set-label, .nge-cl-set--done .nge-cl-set-n { color: #ffd76e; }
.nge-cl-set--done .nge-cl-set-pips i.on { background: #ffd76e; border-color: #ffd76e; box-shadow: 0 0 7px rgba(255, 215, 110, 0.75); }
.nge-cl-slim-claim-row { display: flex; align-items: center; min-height: 52px; padding-left: 4px; }
.nge-cl-btn.nge-cl-slim-claim {
  padding: 6px 14px; color: #6fcf8f;
  border-color: rgba(68, 170, 102, 0.6); background: rgba(68, 170, 102, 0.1);
  box-shadow: 0 0 8px rgba(68, 170, 102, 0.25);
}
.nge-cl-btn.nge-cl-slim-claim:hover:not(:disabled) { color: #9be8b4; background: rgba(68, 170, 102, 0.2); box-shadow: 0 0 12px rgba(68, 170, 102, 0.45); }
.nge-cl-btn.nge-cl-slim-claim:disabled { box-shadow: none; }
.nge-cl-panel--slim .nge-cl-row { border-bottom: none; }
.nge-cl-slim-expand { position: absolute; left: 12px; top: 18px; }
/* The X on the collapsed library while playing: level with the caret, and the
   row leaves room for it on the right. */
.nge-cl-panel > .nge-cl-slim-close { position: absolute; right: 14px; top: 18px; z-index: 3; }
/* A bar with only a line of words is shorter: the X sits in its middle (Ames 2026-12-02: "this X is out of alignment"). */
.nge-cl-panel--slim:has(.nge-aq-empty--slim) > .nge-cl-slim-close { top: 50%; transform: translateY(-50%); }
.nge-cl-panel--playx { --slim-r: 50px; }
.nge-cl-panel--playx.nge-cl-panel--slimorph { --slim-r: 24px; } /* its row keeps 28px of its own */
/* The height the box was dragged to is for the checklist: the slim bar alone fits its row, never a tall empty box (Ames 2026-12-18, Rogue Nuclei's slim view). */
.nge-cl-panel--slimorph:not(:has(.nge-orph-task)) { min-height: 0 !important; }
/* A message at the top keeps its own × and its words clear of the X, the caret and the neuron. */
.nge-cl-panel--slim .nge-cl-list > :is(.nge-cl-error-banner, .nge-cl-limit) { padding-left: 80px; }
.nge-cl-panel--playx .nge-cl-list > :is(.nge-cl-error-banner, .nge-cl-limit) { padding-right: 54px; }
/* The quest and fragment rows reach the panel's edge: not under the X. */
.nge-cl-panel--slim.nge-cl-panel--slimquest.nge-cl-panel--playx .nge-cl-list > :not(.nge-cl-slim-expand) { margin-right: 0 !important; }
/* The slim bar, easier to read (Ames 2026-11-10: "TINY text"): bigger name
   and buttons, all one shape; no jump arrow (you are on the cell already);
   Complete in green, the thing to do. */
.nge-cl-panel--slim .nge-cl-row-name { font-size: 17px; }
.nge-cl-slim-task { font: 700 12px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #9fd0ff; line-height: 1.2; }
.nge-cl-panel--slim .nge-cl-row-meta { font-size: 13px; }
/* A little narrower, so the four buttons of a claim (Save view, + Annotation,
   Skip, Complete) fit beside the cell's name in the usual width instead of
   taking a row of their own (Ames 2026-12-04). */
.nge-cl-panel--slim .nge-cl-row .nge-cl-btn { font-size: 14px; padding: 7px 11px; border-radius: 6px; }
.nge-cl-panel--slim .nge-cl-row .nge-cl-btn--jump { display: none; }
.nge-cl-panel--slim .nge-cl-row .nge-cl-btn--complete { color: #d6ffe6; border-color: rgba(61, 220, 132, 0.6); background: rgba(61, 220, 132, 0.18); }
.nge-cl-panel--slim .nge-cl-row .nge-cl-btn--complete:hover { background: rgba(61, 220, 132, 0.3); }
/* Cilia Quest's slim bar: its row starts after the arrow, not under it, and
   the arrow is centered when the bar holds one line. */
.nge-cl-panel--slimquest .nge-cl-list { padding-left: 46px; }
/* !important: the slim bar's pull-left rule (many :not()s) outranks a plain selector. */
.nge-cl-panel--slim.nge-cl-panel--slimquest .nge-cl-list > :not(.nge-cl-slim-expand) { margin-left: 0 !important; }
.nge-cl-panel--slimquest .nge-cl-list:not(:has(.nge-aq-form)):not(:has(.nge-cc)) > .nge-cl-slim-expand { top: 50%; transform: translateY(-50%); }
/* Lost Fragments slim: the caret stays at the top, beside the row, when Complete opens the checklist. */
/* Lost Fragments: the caret stays by the header row when Complete opens the checklist (Ames 2026-12-06). */
.nge-cl-panel--slimquest.nge-cl-panel--slimorph .nge-cl-list:has(.nge-orph--slim) > .nge-cl-slim-expand.nge-cl-slim-expand { top: 16px; transform: none; }
/* Bigger, and no status dot beside it: the slim bar is always your cell (Ames 2026-10-20) */
.nge-cl-panel--slim .nge-cl-slim-icon { position: absolute; left: 44px; top: 17px; width: 26px; height: 26px; pointer-events: none; }
.nge-cl-panel--slim .nge-cl-row .nge-cl-pip { display: none; }
/* Next claimed cell: green, beside the Full view arrow at the right, and
   the row makes room for both (Ames 2026-10-04). */
.nge-cl-slim-next {
  position: absolute; right: 12px; top: 18px;
  color: #7ee2a8; background: rgba(61, 220, 132, 0.14); border-color: rgba(61, 220, 132, 0.5);
}
.nge-cl-slim-next:hover {
  color: #d6ffe6; background: rgba(61, 220, 132, 0.26); border-color: rgba(61, 220, 132, 0.85);
  box-shadow: 0 0 10px rgba(61, 220, 132, 0.4);
}
.nge-cl-slim-next:disabled { opacity: 0.45; cursor: default; }
.nge-cl-panel--slim .nge-cl-list:has(> .nge-cl-slim-next) { padding-right: 46px; }
.nge-cl-panel--slim .nge-cl-list:has(> .nge-cl-slim-next) > :not(.nge-cl-row):not(.nge-cl-slim-expand):not(.nge-cl-slim-next):not(.nge-cl-slim-icon) { margin-right: -46px; }
.nge-cl-panel--slim .nge-cl-list:has(> .nge-cl-slim-next) > .nge-cl-complete { margin-right: -46px; }

/* ── Pop-out: one help request in its own window (#227) ── */
.nge-cl-popout {
  position: fixed; right: 520px; top: 80px; z-index: 10011;
  width: 420px; height: 520px; min-width: 300px; min-height: 220px;
  max-width: calc(100 * var(--nge-vw, 1vw) - 16px); max-height: calc(100 * var(--nge-vh, 1vh) - 56px);
  resize: both; overflow: hidden; box-sizing: border-box;
  display: flex; flex-direction: column;
  background: linear-gradient(158deg, rgba(15, 18, 24, 0.97) 0%, rgba(6, 10, 18, 0.98) 100%);
  border: 1px solid rgba(74, 150, 224, 0.35);
  border-radius: 14px;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5), 0 0 60px rgba(74, 150, 224, 0.06), inset 0 1px 0 rgba(196, 228, 255, 0.10);
  backdrop-filter: blur(10px) saturate(1.2);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-size: var(--nge-fs-base);
  color: #ccd;
}
.nge-cl-popout-head {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 14px; background: rgba(30, 30, 60, 0.9);
  border-bottom: 1px solid rgba(120, 140, 255, 0.08);
  cursor: grab; user-select: none; touch-action: none; flex: none;
}
.nge-cl-popout--dragging .nge-cl-popout-head { cursor: grabbing; }
.nge-cl-popout-body { flex: 1; overflow-y: auto; padding: 12px 16px 16px; }
.nge-cl-popout-muted { color: #889; font-size: 13px; }
.nge-cl-popout-who { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; color: #aab; }
.nge-cl-popout-who b { color: #eef; }
.nge-cl-popout-solved { color: #7f8; font-size: 13px; }
.nge-cl-popout-cell { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px; margin-top: 6px; }
.nge-cl-popout-question {
  margin: 12px 0 4px; padding: 10px 12px;
  font-size: 16px; line-height: 1.5; color: #eef; white-space: pre-wrap; overflow-wrap: anywhere;
  background: rgba(74, 150, 224, 0.08); border-left: 3px solid rgba(74, 150, 224, 0.6); border-radius: 6px;
}
.nge-cl-popout-shot { display: block; margin-top: 8px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(255, 255, 255, 0.12); }
.nge-cl-popout-shot img { display: block; width: 100%; height: auto; max-height: 360px; object-fit: contain; background: #000; }
.nge-cl-popout-links { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
.nge-cl-popout-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(120, 140, 255, 0.1); }
.nge-cl-popout-form { margin-top: 10px; padding: 0; }
.nge-cl-popout-replies-title { margin-top: 14px; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #889; }
.nge-cl-popout-reply { margin-top: 8px; padding: 8px 10px; border-radius: 6px; background: rgba(255, 255, 255, 0.04); font-size: 14px; }
.nge-cl-popout-reply-text { color: #dde; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 960px) { .nge-cl-popout { right: 8px; } }
.ng-extend .nge-cl-race-tab { display: inline-flex; align-items: center; gap: 7px; color: #ffe3a3; border-color: rgba(255, 211, 110, 0.55);
  background: linear-gradient(100deg, rgba(255, 211, 110, 0.16), rgba(201, 166, 255, 0.1)); }
.ng-extend .nge-cl-race-tab:hover { border-color: #ffd36e; color: #fff; background: linear-gradient(100deg, rgba(255, 211, 110, 0.26), rgba(201, 166, 255, 0.16)); }
.nge-cl-race-flag { width: 14px; height: 11px; border-radius: 2px; transform: skewX(-12deg); background: conic-gradient(#fff 25%, #1a2140 0 50%, #fff 0 75%, #1a2140 0) 0 0 / 5.5px 5.5px; }
.ng-extend .nge-cl-race-badge { display: inline-flex; align-items: center; gap: 5px; color: #1a1430; background: linear-gradient(90deg, #ffd36e, #ffb36e); border-color: #ffd36e; font-weight: 700; }
.nge-cl-race-badge .nge-cl-race-flag { width: 11px; height: 8px; background: conic-gradient(#1a1430 25%, #fff 0 50%, #1a1430 0 75%, #fff 0) 0 0 / 4px 4px; }
/* Stays at the top as the list scrolls to the cell in hand (Ames 2026-12-01: "I don't see it"). */
.nge-cl-questpick { position: sticky; top: 0; z-index: 3; display: flex; gap: 6px; padding: 8px 12px 6px; background: rgba(9, 13, 28, 0.97); }
.nge-cl-questpick button { flex: 1; padding: 7px 10px; border-radius: 7px; cursor: pointer; border: 1px solid rgba(120, 140, 255, 0.18); background: transparent; color: #a9b8cc; font: 600 13px 'Inter', sans-serif; }
.nge-cl-questpick button.on { border-color: rgba(74, 158, 255, 0.7); background: rgba(74, 158, 255, 0.12); color: #e6f0ff; }
.nge-cl-questpick .nge-cl-questpick-old { flex: 0 1 auto; color: #7f8ea3; }
.nge-cl-questpick-new { margin-left: 4px; font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: #9fc4ff; }
</style>
