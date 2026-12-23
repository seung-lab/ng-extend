<script setup lang="ts">
import { getDatasetCaveConfig, isRegisteredDataset } from '../config';
/**
 * DatasetSelectorPanel — lets users switch between known datasets at runtime.
 * Displays as a compact centred hologram panel with dataset cards.
 * Switching loads new neuroglancer layers + updates CAVE config automatically.
 */
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { DATASETS, DATASET_GROUPS, switchToDataset, currentSegLayerName, findDatasetBySegName, findDatasetByCanonical, canonicalDataset, segLayerName, type DatasetEntry, type DatasetSection, isDatasetShown } from '../datasets';
import { runPanelTrace } from '../util/holo_trace';
import { startDatasetTransition, transitionDone } from '../util/dataset_transition';
import { queueDatasetTour, runPendingDatasetTour } from '../dataset_tour';
import { loadDatasetPermissions, datasetAccess } from '../util/dataset_access';
import { QUEST_DATASET, questState, questOpenCount } from '../annotation_quests';
import { useProofreadingBackendStore } from '../store';
import { skipNextViewRestoreOffer } from '../util/view_autosave';
import { basicsDone } from '../util/start_playing';
import { startPlay, openMyCell, retinaHub, canQuest, startMode, mappingName, type PlayMode } from '../util/play';
import { gliaCensusHere, GLIA_CENSUS_TITLE, GLIA_SPLIT_TITLE } from '../util/glia_census';
import { playStats, loadCellStats, loadFragmentStats, loadGliaCensusStats, loadGliaSplitStats, cellsKey, ciliaLead, type ModeStats } from '../util/play_stats';
import RequestAccessButton from './RequestAccessButton.vue';
import lockIcon from '../images/lock-icon.png';
import { needsRetinaFirst } from '../dataset_access_request';

const emit = defineEmits({ hide: null });
const panelEl = ref<HTMLElement | null>(null);

// Particle trace on arrival (scifi-ui): the beam runs the panel boundary once.
onMounted(() => {
  setTimeout(() => { if (panelEl.value) runPanelTrace(panelEl.value); }, 60);
});

// ── Current dataset detection ───────────────────────────────────────────────

const currentDatasetId = ref('');

function detectCurrentDataset() {
  try {
    // Exact match on the ACTIVE (visible, non-archived) seg layer name.
    // The old scan walked every managed layer with a fuzzy URL match, so an
    // archived layer from a previous dataset (or a URL merely containing
    // the id, like minnie65_phase3_v1 containing "minnie65") stamped the
    // Active badge on the wrong card.
    const name = currentSegLayerName();
    const exact = findDatasetBySegName(name);
    if (exact) { currentDatasetId.value = exact.id; return; }
    const canonEntry = findDatasetByCanonical(canonicalDataset(name));
    if (canonEntry) { currentDatasetId.value = canonEntry.id; return; }
  } catch {}
  currentDatasetId.value = '';
}

onMounted(detectCurrentDataset);

// ── Access (from CAVE): locked cards are greyed and do not switch ───────────
onMounted(() => {
  void Promise.resolve(loadDatasetPermissions()).then(() => {
    // The counts on each card's play rows: small reads, and never the quest
    // list (it has a daily cap), whose number shows only when the page has it.
    for (const ds of DATASETS) if (ds.cellTasks && ds.section !== 'sandbox' && canClaim(ds)) void loadCellStats(ds, false);
    if (canQuest() && retinaHub()) { void loadFragmentStats(false); if (gliaCensusHere()) { void loadGliaCensusStats(); void loadGliaSplitStats(); } }
  });
});
/** After Merge and Cut the Sandbox card's button is "Start playing": a
 *  Sandbox cell of their own to edit (util/start_playing.ts). Before, it is
 *  "Start here", the tutorial they are on. */
const playing = computed(() => basicsDone());
/** A card's Start playing: mapping here, or on Retina what was played last,
 *  Cilia Quest or Lost Fragments (Ames 2026-11-21: "Even though I was most
 *  recently playing Lost Fragments, it still keeps defaulting me to BC Challenge"). */
// Each card lists what can be played there now (Ames 2026-12-08: "only show
// available here"): one row a mode, with its open count. Modes with nothing
// open, or not launched, are left off; the Play menu explains those.
interface CardMode { mode: PlayMode; name: string; n: string }
function cardModes(ds: DatasetEntry): CardMode[] {
  const out: CardMode[] = [];
  const add = (mode: PlayMode, name: string, s?: Pick<ModeStats, 'open'>) => {
    if (s?.open === 0) return;
    out.push({ mode, name, n: s?.open ? s.open.toLocaleString('en-US') + ' open' : '' });
  };
  if (ds.cellTasks) add('cells', mappingName(ds), playStats[cellsKey(ds)]);
  if (hasQuests(ds) && canQuest()) {
    if (retinaHub()) {
      add('fragments', 'Lost Fragments', playStats.fragments);
    }
    // One Cilia Quest button, the quest played last; choosing between 1 and
    // 2, and B/K Dendrites, are in the Play menu (Ames 2026-12-14: "cap it
    // at a grid of 4").
    if (ciliaLead() === 'quests2') add('quests2', 'Cilia Quest', playStats.quests2);
    else add('quests', 'Cilia Quest', playStats.quests ?? (questState.loaded ? { open: questOpenCount() } : undefined));
    // Glia Quest makes the four (Ames 2026-12-18: "I don't see it here"); View dataset moved to the card's corner.
    // Stage 1 is done (0 open), so the button plays Stage 2 (synapse123, report 802:
    // "Opening the menu doesn't show glia quests when I'm in BC mapping").
    if (retinaHub() && gliaCensusHere()) {
      if (playStats.gliadec?.open === 0) add('gliasplit', GLIA_SPLIT_TITLE, playStats.gliasplit);
      else add('gliadec', GLIA_CENSUS_TITLE, playStats.gliadec);
    }
  }
  return out;
}
/** The card, and View dataset: go there. With a cell claimed there, land on
 *  it, as Open active cell did (Ames 2026-12-14). */
function view(ds: DatasetEntry) {
  if (accessOf(ds) === 'none') return;
  if (claimsOn(ds) && ds.id !== currentDatasetId.value) { openActive(ds); return; }
  void switchTo(ds);
}
function playMode(ds: DatasetEntry, m: CardMode) {
  emit('hide');
  void startMode(m.mode, m.mode === 'cells' ? ds : undefined);
}
function openActive(ds: DatasetEntry) {
  emit('hide');
  void openMyCell(ds);
}
function startHere(ds: DatasetEntry) {
  if (playing.value) {
    // Play on this card's dataset (util/play.ts): a cell, then the next.
    emit('hide');
    void startPlay('cells', ds);
    return;
  }
  emit('hide');
  document.dispatchEvent(new CustomEvent('nge:start-here'));
}
// The retina request (Request access on its card) opens its own panel; this
// window would hide it (Ames 2026-10-28: "Request access didn't do anything").
const onAccessOpen = () => emit('hide');
onMounted(() => document.addEventListener('nge:access-open', onAccessOpen));
onUnmounted(() => document.removeEventListener('nge:access-open', onAccessOpen));
/** The dataset on screen is never shown locked, whatever the lookup says. */
const accessOf = (ds: DatasetEntry) => ds.id === currentDatasetId.value ? 'edit' : datasetAccess(ds.caveDataset);
const lockedTip = 'Your CAVE account does not have access to this dataset yet. Press Request access to ask the admins.';
const viewTip = 'You can look around here, but your CAVE account cannot save edits in this dataset.';

// ── Switch dataset ──────────────────────────────────────────────────────────

const switching = ref(false);

// ── Cards: single datasets, and one card per group (MICrONS) ──────────────
type Card = { kind: 'one'; ds: DatasetEntry } | { kind: 'group'; key: string; members: DatasetEntry[] };
const cards = computed<Card[]>(() => {
  const out: Card[] = [];
  const seen = new Set<string>();
  for (const ds of DATASETS) {
    if (ds.group && DATASET_GROUPS[ds.group]) {
      if (seen.has(ds.group)) continue;
      seen.add(ds.group);
      // A group lists every version, including ones hidden as their own card.
      out.push({ kind: 'group', key: ds.group, members: DATASETS.filter(d => d.group === ds.group) });
    } else if (isDatasetShown(ds) || ds.id === currentDatasetId.value) {
      out.push({ kind: 'one', ds });
    }
  }
  return out;
});
// ── Sections, one under the other (Ames 2026-12-18: "sandbox is at the
// bottom. It doesn't need like a whole column"): the live datasets with
// EyeWire II on top, then the Sandbox, then View Only, folded ──────────────
const sectionOf = (c: Card): DatasetSection =>
  (c.kind === 'group' ? DATASET_GROUPS[c.key].section : c.ds.section) ?? 'production';
const SECTIONS: Record<DatasetSection, { title: string; kicker: string; help: string }> = {
  sandbox: {
    title: 'Sandbox',
    kicker: 'Practice freely',
    help: 'A practice copy of real data. Split, merge and experiment as much as you like: nothing you do here touches the research datasets, so it is the place to learn the tools and try ideas.',
  },
  viewonly: {
    title: 'View Only',
    kicker: 'Explore published connectomes',
    help: 'Publicly available connectomes. Fly through them, look at cells, compare them with ours and share views, but edits are not saved here (unless your account has proofreading access for that dataset).',
  },
  production: {
    title: 'Production Data',
    kicker: 'Live science',
    help: 'Datasets actively undergoing proofreading. Every split, merge and completed cell goes into the real connectome. Claim a cell in the Cell Library, work carefully, and ask for a second opinion when unsure. Play carefully: this is really for science!',
  },
};
// View Only sits below the other two as one folded strip (Ames 2026-12-14:
// "tuck away view only datasets in a smaller section so we can dedicate more
// space to active datasets"). It opens by itself when you are in one of them.
const COLUMNS: DatasetSection[][] = [['production', 'sandbox', 'viewonly']];
/** EyeWire II, then MEC, then FlyWire (Ames 2026-12-18); anything else after, as listed. */
const ORDER = ['stroeh_mouse_retina', 'pni_mec', 'flywire_fafb_production'];
const placeOf = (c: Card) => { const i = c.kind === 'one' ? ORDER.indexOf(c.ds.id) : -1; return i < 0 ? ORDER.length : i; };
const TOP = ORDER[0];
const viewOpen = ref(false);
const folded = (s: DatasetSection) => s === 'viewonly' && !viewOpen.value;
onMounted(() => {
  const here = DATASETS.find(d => d.id === currentDatasetId.value);
  const sec = here && (here.section ?? (here.group ? DATASET_GROUPS[here.group]?.section : undefined));
  if (sec === 'viewonly') viewOpen.value = true;
});
const cardsIn = (s: DatasetSection) => cards.value.filter(c => sectionOf(c) === s).sort((a, b) => placeOf(a) - placeOf(b));
const helpOpen = ref<DatasetSection | null>(null);
/** The dataset's numbers live in DatasetStatsPanel; ExtensionBar listens,
 *  closes this panel and opens that one. */
function openDatasetStats() {
  document.dispatchEvent(new CustomEvent('nge:open-dataset-stats'));
}
function toggleHelp(s: DatasetSection) { helpOpen.value = helpOpen.value === s ? null : s; }
function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); emit('hide'); } }
onMounted(() => window.addEventListener('keydown', onKey, true));
onUnmounted(() => window.removeEventListener('keydown', onKey, true));

const openGroup = ref<string | null>(null);
const groupActive = (c: Card) => c.kind === 'group' && c.members.some(m => m.id === currentDatasetId.value);
function toggleGroup(key: string) { openGroup.value = openGroup.value === key ? null : key; }
onMounted(() => {
  // Open the group you are in, so its current version is visible.
  const here = DATASETS.find(d => d.id === currentDatasetId.value);
  if (here?.group) openGroup.value = here.group;
});

async function switchTo(ds: DatasetEntry): Promise<boolean> {
  if (ds.id === currentDatasetId.value) return true;
  if (accessOf(ds) === 'none') return false;
  // Close the switcher and play "Now entering" (it survives the reload a
  // curated dataset triggers). Let it paint before the switch blocks.
  // Close the Cell Library first (Amy 2026-09-30): it belongs to the dataset
  // being left, and reloading under it mid-switch showed the wrong cells.
  document.dispatchEvent(new CustomEvent('nge:close-cell-library'));
  startDatasetTransition(ds);
  // First visit to a dataset with a guided tour (MEC): play it on arrival.
  queueDatasetTour(ds.id);
  emit('hide');
  await new Promise(r => setTimeout(r, 60));
  switching.value = true;
  const ok = await switchToDataset(ds);
  if (ok) { currentDatasetId.value = ds.id; runPendingDatasetTour(); }
  switching.value = false;
  return ok;
}

// ── Straight to the work (a player's idea, Ames 2026-10-23) ─────────────────
// A card with cells to claim offers its Cell Library tabs, so a player goes
// from here to Available cells, Quests or their own cells in one click
// instead of switching, opening the library and finding the tab.
type TaskTab = 'available' | 'mine' | 'quests';
const hasQuests = (ds: DatasetEntry) => canonicalDataset(segLayerName(ds)) === QUEST_DATASET;
/** Claiming needs edit access (Ames 2026-10-24: "It should not show their
 *  options for Claiming cells if they don't have edit access"). Read from
 *  CAVE as it is, not accessOf, which calls the dataset on screen "edit"
 *  whatever CAVE says. Signed out, or before CAVE answers: no chips yet.
 *  Admins always. Sandbox gives every signed in account edit. */
const canClaim = (ds: DatasetEntry) => !!backend.isAdmin || datasetAccess(ds.caveDataset) === 'edit';
/** The Cell Library's name for a dataset's Available tab (Retina: BC Challenge). */
const availableLabelOf = (ds: DatasetEntry) => (isRegisteredDataset(ds.id) && getDatasetCaveConfig(ds.id).availableLabel) || '';
const showTasks = (ds: DatasetEntry) => canClaim(ds) && (!!ds.cellTasks || hasQuests(ds));

// Your claims per dataset: one small read when the window opens (a player
// holds at most a few), so My cells shows only where you have cells.
const backend = useProofreadingBackendStore();
const myClaims = ref<Record<string, number>>({});
onMounted(async () => {
  if (!backend.userId) return;
  const counts: Record<string, number> = {};
  for (const t of await backend.loadMyActiveClaims()) {
    const key = canonicalDataset(t.dataset);
    if (key) counts[key] = (counts[key] || 0) + 1;
  }
  myClaims.value = counts;
});
const claimsOn = (ds: DatasetEntry) => myClaims.value[canonicalDataset(segLayerName(ds))] || 0;
/** The quests' open count, only when this page has already read it: the
 *  list has a daily read cap, so the window never reads it for a number. */
const questCount = computed(() => questState.loaded ? questOpenCount() : 0);

// A switch reloads the page when the dataset has a start view. The Cell
// Library's note (CellLibraryPanel AFTER_SWITCH_KEY, read by ExtensionBar)
// reopens it on the tab after the reload.
const AFTER_SWITCH_KEY = 'nge_cl_after_switch';
function openLibrary(tab: TaskTab) {
  document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab } }));
}
async function openTask(ds: DatasetEntry, tab: TaskTab) {
  if (accessOf(ds) === 'none' || switching.value) return;
  if (ds.id === currentDatasetId.value) {
    emit('hide');
    openLibrary(tab);
    return;
  }
  try { sessionStorage.setItem(AFTER_SWITCH_KEY, JSON.stringify({ tab, reqId: null, at: Date.now() })); } catch { /* private window */ }
  // Going straight to the work: no "Pick up where you left off?" on arrival.
  skipNextViewRestoreOffer();
  let leaving = false;
  const onLeave = () => { leaving = true; };
  window.addEventListener('beforeunload', onLeave);
  const ok = await switchTo(ds);
  // No reload came (no start view for this dataset): open it here.
  await new Promise(r => setTimeout(r, 1200));
  window.removeEventListener('beforeunload', onLeave);
  if (leaving) return;
  try { sessionStorage.removeItem(AFTER_SWITCH_KEY); } catch { /* */ }
  if (!ok) { skipNextViewRestoreOffer(false); return; }
  // After "Now entering" has played, never on top of it.
  await transitionDone();
  openLibrary(tab);
}
</script>

<template>
  <Teleport to="body">
    <div class="nge-ds-screen" @click.self="emit('hide')">
      <div ref="panelEl" class="nge-dataset-panel" role="dialog" aria-label="Switch dataset">
        <div class="nge-ds-header">
          <div class="nge-ds-heading">
            <span class="nge-ds-title">Switch Dataset</span>
            <span class="nge-ds-sub">Choose where to work. Production data is live science.</span>
          </div>
          <button class="nge-ds-stats-link" @click="openDatasetStats" title="What has been done on each dataset so far">
            <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><path d="M2 11.5V7M6.5 11.5V2.5M11 11.5V5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg>
            Dataset stats<span class="nge-ds-stats-arrow" aria-hidden="true">›</span>
          </button>
          <button class="nge-ds-close" aria-label="Close" @click="emit('hide')">×</button>
        </div>
        <div class="nge-ds-columns">
          <div v-for="(col, ci) in COLUMNS" :key="ci" class="nge-ds-col">
            <section v-for="sec in col" :key="sec" class="nge-ds-section" :class="['nge-ds-section--' + sec, { 'nge-ds-section--folded': folded(sec) }]">
              <header class="nge-ds-section-head" :class="{ 'nge-ds-section-head--fold': sec === 'viewonly' }"
                      :role="sec === 'viewonly' ? 'button' : undefined" :tabindex="sec === 'viewonly' ? 0 : undefined"
                      :aria-expanded="sec === 'viewonly' ? (viewOpen ? 'true' : 'false') : undefined"
                      @click="sec === 'viewonly' && (viewOpen = !viewOpen)" @keydown.enter.self="sec === 'viewonly' && (viewOpen = !viewOpen)">
                <span class="nge-ds-section-dot" aria-hidden="true"></span>
                <span class="nge-ds-section-title">{{ SECTIONS[sec].title }}</span>
                <span class="nge-ds-section-kicker">{{ SECTIONS[sec].kicker }}</span>
                <span v-if="sec === 'viewonly'" class="nge-ds-fold">{{ viewOpen ? 'Hide' : 'Show ' + cardsIn(sec).length }}
                  <svg class="nge-ds-chevron" :class="{ 'nge-ds-chevron--up': viewOpen }" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </span>
                <button
                  class="nge-ds-help"
                  :class="{ 'nge-ds-help--on': helpOpen === sec }"
                  :aria-expanded="helpOpen === sec ? 'true' : 'false'"
                  :aria-label="'What is ' + SECTIONS[sec].title + '?'"
                  @click.stop="toggleHelp(sec)"
                >?</button>
              </header>
              <p v-if="helpOpen === sec" class="nge-ds-help-text">{{ SECTIONS[sec].help }}</p>
              <div v-show="!folded(sec)" class="nge-ds-list">
                <template v-for="c in cardsIn(sec)" :key="c.kind === 'group' ? 'g:' + c.key : c.ds.id">
                <div v-if="c.kind === 'group'" class="nge-ds-group" :class="{ 'nge-ds-group--open': openGroup === c.key }">
                  <div
                    class="nge-ds-card nge-ds-group-card"
                    :class="{ 'nge-ds-active': groupActive(c) }"
                    role="button"
                    :aria-expanded="openGroup === c.key ? 'true' : 'false'"
                    @click="toggleGroup(c.key)"
                  >
                    <img v-if="DATASET_GROUPS[c.key].thumbnail" :src="DATASET_GROUPS[c.key].thumbnail" class="nge-ds-card-thumb" alt="" loading="lazy" />
                    <div class="nge-ds-card-text">
                      <div class="nge-ds-card-label">{{ DATASET_GROUPS[c.key].label }}</div>
                      <div class="nge-ds-card-desc">{{ DATASET_GROUPS[c.key].description }}</div>
                      <div v-if="DATASET_GROUPS[c.key].origin" class="nge-ds-origin">From {{ DATASET_GROUPS[c.key].origin }}</div>
                    </div>
                    <div v-if="groupActive(c)" class="nge-ds-badge">Active</div>
                    <span class="nge-ds-versions" :title="`${c.members.length} versions`" :aria-label="`${c.members.length} versions`">
                      <svg class="nge-ds-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    </span>
                  </div>
                  <div v-if="openGroup === c.key" class="nge-ds-variants">
                    <div
                      v-for="ds in c.members"
                      :key="ds.id"
                      class="nge-ds-variant"
                      :class="{
                        'nge-ds-active': ds.id === currentDatasetId,
                        'nge-ds-switching': switching,
                        'nge-ds-locked': accessOf(ds) === 'none',
                      }"
                      :title="accessOf(ds) === 'none' ? lockedTip : accessOf(ds) === 'view' ? viewTip : undefined"
                      :aria-disabled="accessOf(ds) === 'none' ? 'true' : undefined"
                      @click="switchTo(ds)"
                    >
                      <div class="nge-ds-variant-text">
                        <div class="nge-ds-variant-label">{{ ds.variantLabel || ds.label }}</div>
                        <div class="nge-ds-card-desc">{{ ds.description }}</div>
                        <div v-if="accessOf(ds) === 'none' && needsRetinaFirst(ds)" class="nge-ds-request nge-ds-request--locked"><img :src="lockIcon" class="nge-ds-lock" alt="" aria-hidden="true" /> Unlock Level 1 (Retina) before moving to {{ ds.shortLabel || ds.label }}.</div>
                        <div v-else-if="accessOf(ds) === 'none'" class="nge-ds-request"><RequestAccessButton :ds="ds" /></div>
                      </div>
                      <div v-if="ds.id === currentDatasetId" class="nge-ds-tag">Active</div>
                      <div v-else-if="accessOf(ds) === 'none'" class="nge-ds-tag nge-ds-badge--locked"><img :src="lockIcon" class="nge-ds-lock" alt="" aria-hidden="true" /> No access</div>
                      <div v-else-if="accessOf(ds) === 'view'" class="nge-ds-tag nge-ds-badge--view">View only</div>
                    </div>
                  </div>
                </div>
                <template v-else><div
                  v-for="ds in [c.ds]"
                  :key="ds.id"
                  class="nge-ds-card"
                  :class="{
                    'nge-ds-card--top': ds.id === TOP,
                    'nge-ds-active': ds.id === currentDatasetId,
                    'nge-ds-switching': switching,
                    'nge-ds-locked': accessOf(ds) === 'none',
                  }"
                  :title="accessOf(ds) === 'none' ? lockedTip : accessOf(ds) === 'view' ? viewTip : undefined"
                  :aria-disabled="accessOf(ds) === 'none' ? 'true' : undefined"
                  @click="view(ds)"
                >
                  <img v-if="ds.thumbnail" :src="ds.thumbnail" class="nge-ds-card-thumb" alt="" loading="lazy" />
                  <div class="nge-ds-card-text">
                  <div class="nge-ds-card-label">{{ ds.label }}<span v-if="ds.level" class="nge-ds-level" :title="ds.level === 1 ? 'Level 1: unlocked with retina edit access' : `Level ${ds.level}: ask for it once Level ${ds.level - 1} is unlocked`">Level {{ ds.level }}</span></div>
                  <div class="nge-ds-card-desc">{{ ds.description }}</div>
                  <div v-if="ds.origin" class="nge-ds-origin">From {{ ds.origin }}</div>
                  <div v-if="accessOf(ds) === 'none' && needsRetinaFirst(ds)" class="nge-ds-request nge-ds-request--locked"><img :src="lockIcon" class="nge-ds-lock" alt="" aria-hidden="true" /> Unlock Level 1 (Retina) before moving to {{ ds.shortLabel || ds.label }}.</div>
                  <div v-else-if="accessOf(ds) === 'none'" class="nge-ds-request"><RequestAccessButton :ds="ds" /></div>
                  <!-- The Sandbox: one way in, the tutorial you are on (Ames 2026-10-28). -->
                  <div v-if="ds.section === 'sandbox'" class="nge-ds-tasks">
                    <button class="nge-ds-task" @click.stop="startHere(ds)"
                            :title="playing ? 'Takes you to a Sandbox cell of your own to proofread' : 'Open the tutorial you are on, or the next one'">
                      {{ playing ? 'Start playing' : 'Start here' }}<span class="nge-ds-task-arrow" aria-hidden="true">›</span>
                    </button>
                    <button v-if="ds.id !== currentDatasetId" class="nge-ds-task nge-ds-task--view" @click.stop="view(ds)"
                            title="Go to the Sandbox to look around. Nothing starts.">View dataset</button>
                  </div>
                  <div v-else-if="showTasks(ds)" class="nge-ds-tasks" :class="{ 'nge-ds-tasks--grid': ds.cellTasks }">
                    <!-- Two ways in (Ames 2026-11-12): play, or back to the cell you were on. -->
                    <template v-if="ds.cellTasks">
                      <button v-for="m in cardModes(ds)" :key="m.mode" class="nge-ds-task nge-ds-task--mode" @click.stop="playMode(ds, m)"
                              :title="'Play ' + m.name + ': Pyr takes you to one to work on. After each one, the next.' + (ds.id === currentDatasetId ? '' : ' Switches here first.')">
                        <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg><span class="nge-ds-task-name">{{ m.name }}</span><b v-if="m.n" class="nge-ds-task-n">{{ m.n }}</b>
                      </button>
                    </template>
                    <button v-else-if="hasQuests(ds)" class="nge-ds-task" @click.stop="openTask(ds, 'quests')"
                            :title="'Open the Quests: mark the cilia on a starburst amacrine cell' + (ds.id === currentDatasetId ? '' : ', after switching here')">
                      Quests<b v-if="questCount" class="nge-ds-task-n">{{ questCount }} open</b><span class="nge-ds-task-arrow" aria-hidden="true">›</span>
                    </button>
                    <!-- Go there without playing (Ames 2026-12-08); with a cell claimed there, straight to it (2026-12-14). The card itself does the same. -->
                    <button v-if="ds.id !== currentDatasetId" class="nge-ds-task nge-ds-task--view nge-ds-task--corner" @click.stop="view(ds)"
                            :title="claimsOn(ds) ? 'Go there, to the cell you have claimed. Play stays off.' : 'Go there to look around. Nothing is claimed and Play stays off.'">View dataset</button>
                  </div>
                  </div>
                  <div v-if="ds.id === currentDatasetId" class="nge-ds-badge">Active</div>
                  <div v-else-if="accessOf(ds) === 'none'" class="nge-ds-badge nge-ds-badge--locked"><img :src="lockIcon" class="nge-ds-lock" alt="" aria-hidden="true" /> No access</div>
                  <div v-else-if="accessOf(ds) === 'view'" class="nge-ds-badge nge-ds-badge--view">View only</div>
                </div></template>
                </template>

                <div v-if="!cardsIn(sec).length" class="nge-ds-empty">Nothing here yet.</div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Full screen (Ames 2026-09-30): Sandbox and View Only on the left,
   Production on the right. Hologram frame and materialize from scifi-ui. */
.nge-ds-screen {
  position: fixed;
  inset: 0;
  z-index: 10015; /* above the Cell Library (10010), which sits behind this window */
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background:
    radial-gradient(ellipse at 50% 40%, rgba(20, 60, 110, 0.35), transparent 65%),
    rgba(2, 5, 12, 0.86);
  backdrop-filter: blur(6px);
  animation: nge-ds-fade 0.35s ease both;
}
@keyframes nge-ds-fade { from { opacity: 0; } to { opacity: 1; } }
.nge-dataset-panel {
  position: relative;
  width: min(920px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  background: rgba(6, 10, 20, 0.92);
  border: 1px solid rgba(53, 181, 255, 0.35);
  border-radius: 14px;
  box-shadow: 0 10px 50px rgba(0, 0, 0, 0.6), 0 0 30px rgba(53, 181, 255, 0.12), inset 0 0 40px rgba(53, 181, 255, 0.04);
  overflow: hidden;
  font-family: 'Inter', 'Segoe UI', sans-serif;
  animation: nge-ds-materialize 0.8s cubic-bezier(0.16, 1, 0.3, 1) both;
}
/* Corner brackets, the scifi-ui frame mark. */
.nge-dataset-panel::before, .nge-dataset-panel::after {
  content: '';
  position: absolute;
  width: 18px; height: 18px;
  border: 2px solid rgba(79, 207, 255, 0.7);
  pointer-events: none;
}
.nge-dataset-panel::before { top: 6px; left: 6px; border-right: none; border-bottom: none; border-top-left-radius: 8px; }
.nge-dataset-panel::after { bottom: 6px; right: 6px; border-left: none; border-top: none; border-bottom-right-radius: 8px; }
@keyframes nge-ds-materialize {
  0%   { opacity: 0; transform: scale(1.02) translateY(-8px); filter: blur(14px); }
  60%  { opacity: 1; transform: scale(0.997); filter: blur(0); }
  100% { opacity: 1; transform: none; filter: blur(0); }
}
@media (prefers-reduced-motion: reduce) {
  .nge-dataset-panel, .nge-ds-screen { animation: none; }
}
.nge-ds-heading { display: flex; flex-direction: column; gap: 3px; }
.nge-ds-sub { font-size: 12px; color: rgba(190, 215, 245, 0.6); }
.nge-ds-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px 22px;
  padding: 18px 22px 22px;
  overflow-y: auto;
  min-height: 0;
}
.nge-ds-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
@media (max-width: 820px) {
  .nge-ds-screen { padding: 0; }
  .nge-dataset-panel { max-height: 100%; border-radius: 0; }
  .nge-ds-columns { grid-template-columns: minmax(0, 1fr); padding: 12px; }
}
.nge-ds-section {
  --sec: 79, 207, 255;
  position: relative;
  padding: 12px;
  border: 1px solid rgba(var(--sec), 0.22);
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(var(--sec), 0.06), rgba(var(--sec), 0.015));
}
.nge-ds-section--sandbox { --sec: 61, 220, 151; }
.nge-ds-section--viewonly { --sec: 232, 196, 106; }
/* View Only: one folded strip across the foot; open, small cards side by side. */
.nge-ds-section-head--fold { cursor: pointer; }
.nge-ds-section--folded { padding-top: 9px; padding-bottom: 9px; }
.nge-ds-section--folded .nge-ds-section-head { margin-bottom: 0; }
.nge-ds-fold { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; font: 600 11px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.08em; text-transform: uppercase; color: rgb(var(--sec)); }
.nge-ds-section-head--fold .nge-ds-help { margin-left: 8px; }
.nge-ds-chevron--up { transform: rotate(180deg); }
.nge-ds-section--viewonly .nge-ds-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 8px; align-items: start; }
.nge-ds-section--production { --sec: 79, 207, 255; flex: 1; box-shadow: 0 0 22px rgba(79, 207, 255, 0.08); }
.nge-ds-section-head { display: flex; align-items: center; gap: 9px; margin: 0 2px 10px; }
.nge-ds-section-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: rgb(var(--sec));
  box-shadow: 0 0 8px rgba(var(--sec), 0.9);
}
.nge-ds-section-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 12px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase;
  color: rgb(var(--sec));
}
.nge-ds-section-kicker { font-size: 11.5px; color: rgba(200, 220, 245, 0.55); flex: 1; min-width: 0; }
.nge-ds-help {
  flex-shrink: 0;
  width: 22px; height: 22px; padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(var(--sec), 0.5);
  background: rgba(var(--sec), 0.08);
  color: rgb(var(--sec));
  font: 700 12px/20px 'Inter', sans-serif;
  cursor: pointer;
  transition: background 0.15s, box-shadow 0.15s;
}
.nge-ds-help:hover, .nge-ds-help--on { background: rgba(var(--sec), 0.22); box-shadow: 0 0 10px rgba(var(--sec), 0.45); }
.nge-ds-help-text {
  margin: -2px 2px 12px;
  padding: 10px 12px;
  border-left: 2px solid rgb(var(--sec));
  border-radius: 0 8px 8px 0;
  background: rgba(var(--sec), 0.08);
  font-size: 12.5px; line-height: 1.5;
  color: rgba(225, 238, 255, 0.88);
}
.nge-ds-empty { font-size: 12px; color: rgba(255, 255, 255, 0.35); padding: 6px 4px; }

.nge-ds-section--production .nge-ds-card-label { font-size: 14px; }
.nge-ds-section--production .nge-ds-card-desc { font-size: 12px; }

.nge-ds-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 22px 14px;
  border-bottom: 1px solid rgba(79, 207, 255, 0.18);
}

.nge-ds-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 16px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
  letter-spacing: 0.08em;
}

/* The way to Dataset Stats, in the dialog's own voice (Ames 2026-10-06:
   "needs better style"): an angular chip in the title's lettering, with a
   small bar chart and a chevron that leans forward on hover. */
.nge-ds-stats-link {
  margin-left: auto;
  margin-right: 12px;
  display: inline-flex; align-items: center; gap: 8px;
  white-space: nowrap;
  height: 30px;
  padding: 0 14px 0 12px;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 10.5px; font-weight: 600; letter-spacing: 0.16em; text-transform: uppercase;
  color: #9fe6ff;
  background: #7ee0ff;                      /* the 1px edge, shown round the fill below */
  border: 0;
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  position: relative; isolation: isolate;
  cursor: pointer;
  opacity: 0.86;
  transition: opacity 0.16s ease, color 0.16s ease;
}
.nge-ds-stats-link::before {
  content: ''; position: absolute; inset: 1px; z-index: -1;
  background: linear-gradient(180deg, #12233f, #0a1428);
  clip-path: polygon(6.4px 0, 100% 0, 100% calc(100% - 6.4px), calc(100% - 6.4px) 100%, 0 100%, 0 6.4px);
  transition: background 0.16s ease;
}
.nge-ds-stats-link svg { flex: none; }
.nge-ds-stats-arrow { display: inline-block; transition: transform 0.18s ease; }
.nge-ds-stats-link:hover, .nge-ds-stats-link:focus-visible { opacity: 1; color: #ffffff; outline: none; }
.nge-ds-stats-link:hover::before, .nge-ds-stats-link:focus-visible::before { background: linear-gradient(180deg, #1a3a66, #0d1d3a); }
.nge-ds-stats-link:hover .nge-ds-stats-arrow { transform: translateX(3px); }
@media (prefers-reduced-motion: reduce) { .nge-ds-stats-link, .nge-ds-stats-arrow { transition: none; } }
.nge-ds-close {
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.5);
  font-size: 24px;
  cursor: pointer;
  padding: 0 6px;
  line-height: 1;
}
.nge-ds-close:hover { color: #fff; }

.nge-ds-list {
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
/* Never a sideways scrollbar: long names and descriptions wrap. */
.nge-ds-columns { overflow-x: hidden; }
.nge-ds-card-text, .nge-ds-variant-text { min-width: 0; overflow-wrap: anywhere; }

/* A group (MICrONS): one card that opens into a plain list of versions. */
.nge-ds-group { display: flex; flex-direction: column; gap: 4px; }
.nge-ds-group-card { padding-right: 46px; }
/* The open/close control: just the caret (Amy 2026-09-30: the "3 versions"
   pill overlapped the description). The count is in its tooltip. */
.nge-ds-versions {
  position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0; border-radius: 999px;
  color: #9fdcff; background: rgba(100, 200, 255, 0.12);
  border: 1px solid rgba(100, 200, 255, 0.4);
  transition: background 0.15s ease, border-color 0.15s ease;
}
.nge-ds-group-card:hover .nge-ds-versions { background: rgba(100, 200, 255, 0.2); border-color: rgba(100, 200, 255, 0.7); color: #d4f0ff; }
.nge-ds-chevron { transition: transform 0.2s ease; }
.nge-ds-group--open .nge-ds-chevron { transform: rotate(180deg); }
/* The Active badge sits above the pill on a group card. */
.nge-ds-group-card .nge-ds-badge { top: 8px; right: 10px; }
.nge-ds-group-card:has(.nge-ds-badge) .nge-ds-versions { top: auto; bottom: 8px; transform: none; }
.nge-ds-variants {
  display: flex; flex-direction: column; gap: 2px;
  margin-left: 14px; padding-left: 10px;
  border-left: 1px solid rgba(100, 200, 255, 0.25);
}
.nge-ds-variant {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 7px 10px; border-radius: 5px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.nge-ds-variant:hover:not(.nge-ds-active):not(.nge-ds-locked) { background: rgba(100, 200, 255, 0.06); border-color: rgba(100, 200, 255, 0.2); }
.nge-ds-variant.nge-ds-active { background: rgba(100, 200, 255, 0.1); border-color: rgba(100, 200, 255, 0.35); cursor: default; }
.nge-ds-variant.nge-ds-locked { cursor: not-allowed; }
.nge-ds-variant.nge-ds-locked .nge-ds-variant-text > :not(.nge-ds-request) { opacity: 0.45; }
.nge-ds-variant-text { flex: 1; }
.nge-ds-variant-label { font-size: 12px; font-weight: 600; color: rgba(255, 255, 255, 0.88); margin-bottom: 2px; }
.nge-ds-tag {
  flex-shrink: 0; font-size: 10px; font-weight: 600; white-space: nowrap;
  color: #64c8ff; background: rgba(100, 200, 255, 0.12);
  padding: 1px 6px; border-radius: 3px; margin-top: 1px;
}

.nge-ds-card {
  position: relative;
  padding: 10px 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.nge-ds-card:hover:not(.nge-ds-active) {
  background: rgba(100, 200, 255, 0.06);
  border-color: rgba(100, 200, 255, 0.2);
}
.nge-ds-active {
  background: rgba(100, 200, 255, 0.1);
  border-color: rgba(100, 200, 255, 0.4);
  cursor: default;
}
.nge-ds-switching {
  opacity: 0.5;
  pointer-events: none;
}
/* No CAVE access: greyed, not clickable, the reason in the tooltip. */
.nge-ds-locked { cursor: not-allowed; }
.nge-ds-locked .nge-ds-card-thumb { filter: grayscale(1) brightness(0.55); }
.nge-ds-locked .nge-ds-card-text > :not(.nge-ds-request) { opacity: 0.45; }
/* The way in stays bright on a locked card (Ames 2026-10-28). */
.nge-ds-request { margin-top: 8px; cursor: default; }
.nge-ds-request--locked { font-size: 12px; color: #b6c4d4; opacity: 0.85; display: flex; align-items: center; gap: 6px; }
/* The padlock (Ames 2026-10-28), in place of the emoji. */
.nge-ds-lock { width: 16px; height: 16px; object-fit: contain; vertical-align: -3px; flex: none; }
.nge-ds-level { margin-left: 8px; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; vertical-align: middle;
  color: #9fd3ff; background: rgba(100, 200, 255, 0.12); border: 1px solid rgba(100, 200, 255, 0.35); }
.nge-ds-locked .nge-ds-level { opacity: 1; }
.nge-ds-card.nge-ds-locked:hover { background: none; border-color: rgba(255, 255, 255, 0.08); }
.nge-ds-badge--locked { color: #c9ccd4; background: rgba(255, 255, 255, 0.08); }
.nge-ds-badge--view { color: #e8c46a; background: rgba(232, 196, 106, 0.12); }

.nge-ds-card:has(.nge-ds-card-thumb) {
  display: grid;
  grid-template-columns: 104px 1fr;
  gap: 12px;
  align-items: center;
}
.nge-ds-card-text { min-width: 0; }
.nge-ds-card-thumb {
  width: 104px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.nge-ds-card-label {
  font-size: 12.5px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
  margin-bottom: 3px;
}

/* Where the dataset came from (Ames 2026-10-12). */
.nge-ds-origin {
  margin-top: 3px;
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: rgba(143, 184, 232, 0.9);
}
.nge-ds-card-desc {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.45);
  line-height: 1.35;
}

.nge-ds-badge {
  position: absolute;
  top: 8px;
  right: 10px;
  font-size: 10px;
  font-weight: 600;
  color: #64c8ff;
  background: rgba(100, 200, 255, 0.12);
  padding: 1px 6px;
  border-radius: 3px;
  letter-spacing: 0.03em;
}

/* Straight to the work: chips in the Dataset Stats button's own
   voice (angular edge, title lettering), quieter so the card stays calm. */
.nge-ds-tasks { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; animation: nge-ds-tasks-in 0.35s ease backwards; }
/* The chips wait for CAVE's answer on access: they fade in, never pop. */
@keyframes nge-ds-tasks-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .nge-ds-tasks { animation: none; } }
.nge-ds-task {
  display: inline-flex; align-items: center; gap: 5px;
  height: 30px; padding: 0 9px 0 10px;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 11px; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase;
  white-space: nowrap;
  color: #9fe6ff;
  background: rgba(126, 224, 255, 0.55);   /* the 1px edge, shown round the fill below */
  border: 0;
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  position: relative; isolation: isolate;
  cursor: pointer;
  opacity: 0.9;
  transition: opacity 0.16s ease, color 0.16s ease;
}
.nge-ds-task::before {
  content: ''; position: absolute; inset: 1px; z-index: -1;
  background: linear-gradient(180deg, #0f1f38, #0a1428);
  clip-path: polygon(6.4px 0, 100% 0, 100% calc(100% - 6.4px), calc(100% - 6.4px) 100%, 0 100%, 0 6.4px);
  transition: background 0.16s ease;
}
.nge-ds-task:hover, .nge-ds-task:focus-visible { opacity: 1; color: #fff; outline: none; }
.nge-ds-task:hover::before, .nge-ds-task:focus-visible::before { background: linear-gradient(180deg, #1a3a66, #0d1d3a); }
.nge-ds-task-n { font-family: 'Inter', sans-serif; font-size: 12.5px; font-weight: 600; letter-spacing: 0; text-transform: none; color: #8fd8ff; }
.nge-ds-task-arrow { display: inline-block; transition: transform 0.18s ease; }
.nge-ds-task--mode svg { color: #3eecbe; flex: none; }
.nge-ds-task--mode .nge-ds-task-n { color: #7df0d0; margin-left: 3px; }
.nge-ds-task--view { color: #8fa9c6; background: rgba(143, 169, 198, 0.4); }
/* At most four, two by two, each the same width (Ames 2026-12-14). */
.nge-ds-tasks--grid { display: grid; grid-template-columns: 1fr 1fr; }
/* Each button the same size; a mode's count sits under its name, on the
   name's own left edge (Ames 2026-12-14: "This stats placement is not great"). */
.nge-ds-tasks--grid .nge-ds-task { display: grid; grid-template-columns: auto minmax(0, 1fr); align-content: center; justify-content: start; column-gap: 6px; row-gap: 2px; min-width: 0; height: 44px; text-align: left; }
.nge-ds-tasks--grid .nge-ds-task-name { overflow: hidden; text-overflow: ellipsis; }
.nge-ds-tasks--grid .nge-ds-task-n { grid-column: 2; margin: 0; font-size: 11.5px; font-weight: 500; line-height: 1; white-space: nowrap; }
.nge-ds-tasks--grid .nge-ds-task--view { display: flex; align-items: center; }
.nge-ds-task:hover .nge-ds-task-arrow { transform: translateX(2px); }
/* My cells arrives a moment after the window opens (your claims are read
   then): it fades in rather than popping. */
.nge-ds-task--in { animation: nge-ds-task-in 0.35s ease backwards; }
@keyframes nge-ds-task-in { from { opacity: 0; } to { opacity: 0.9; } }
@media (prefers-reduced-motion: reduce) { .nge-ds-task, .nge-ds-task-arrow { transition: none; } .nge-ds-task--in { animation: none; } }

/* View dataset sits in the card's corner, so the play buttons are a grid of four. */
.nge-ds-tasks--grid .nge-ds-task--corner { position: absolute; top: 12px; right: 12px; height: 26px; padding: 0 10px; font-size: 10px; }
.nge-ds-card:has(.nge-ds-task--corner) .nge-ds-card-label { padding-right: 130px; }

/* Section card sizes. Last in the file on purpose: they override the base
   card grid above (same specificity, so order decides). */
.nge-ds-section .nge-ds-card:has(.nge-ds-card-thumb) { grid-template-columns: 132px minmax(0, 1fr); }
.nge-ds-section .nge-ds-card-thumb { width: 132px; }
.nge-ds-section--production .nge-ds-card:has(.nge-ds-card-thumb) { grid-template-columns: 200px minmax(0, 1fr); padding: 16px; gap: 18px; }
.nge-ds-section--production .nge-ds-card-thumb { width: 200px; }
.nge-ds-section--production .nge-ds-list { gap: 10px; }
/* EyeWire II leads (Ames 2026-12-18: "highlighting" it at the top): bigger, lit. */
.nge-ds-section--production .nge-ds-card--top:has(.nge-ds-card-thumb) { grid-template-columns: 250px minmax(0, 1fr); border-color: rgba(79, 207, 255, 0.5);
  background: linear-gradient(100deg, rgba(74, 158, 255, 0.16), rgba(74, 158, 255, 0.04)); box-shadow: 0 0 24px rgba(79, 207, 255, 0.14), inset 0 0 30px rgba(79, 207, 255, 0.05); }
.nge-ds-section--production .nge-ds-card--top .nge-ds-card-thumb { width: 250px; }
.nge-ds-section--production .nge-ds-card--top .nge-ds-card-label { font-size: 16px; color: #fff; }
.nge-ds-section--production .nge-ds-card:not(.nge-ds-card--top):has(.nge-ds-card-thumb) { grid-template-columns: 150px minmax(0, 1fr); padding: 12px; gap: 16px; }
.nge-ds-section--production .nge-ds-card:not(.nge-ds-card--top) .nge-ds-card-thumb { width: 150px; }
@media (max-width: 820px) {
  .nge-ds-section--production .nge-ds-card.nge-ds-card--top:has(.nge-ds-card-thumb), .nge-ds-section--production .nge-ds-card:not(.nge-ds-card--top):has(.nge-ds-card-thumb) { grid-template-columns: 96px minmax(0, 1fr); padding: 10px; gap: 12px; }
  .nge-ds-section--production .nge-ds-card.nge-ds-card--top .nge-ds-card-thumb, .nge-ds-section--production .nge-ds-card:not(.nge-ds-card--top) .nge-ds-card-thumb { width: 96px; }
  .nge-ds-section .nge-ds-card:has(.nge-ds-card-thumb),
  .nge-ds-section--production .nge-ds-card:has(.nge-ds-card-thumb) { grid-template-columns: 96px minmax(0, 1fr); padding: 10px; gap: 12px; }
  .nge-ds-section .nge-ds-card-thumb,
  .nge-ds-section--production .nge-ds-card-thumb { width: 96px; }
  .nge-ds-section--production .nge-ds-card-label { font-size: 13px; }
}
</style>
