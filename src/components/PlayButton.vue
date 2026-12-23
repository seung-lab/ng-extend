<script setup lang="ts">
/**
 * PlayButton.vue: the Play button at the top left of the view, and the card
 * that asks which kind of task to play (Ames 2026-11-09). See util/play.ts.
 *
 * The card compares the two kinds, mapping and annotation, so a player can
 * choose; mapping is picked to begin with ("we want them to check BCs as
 * default but I like choice"). Once chosen, Play goes straight in, and the
 * Play bar in the Cell Library can open the card again.
 *
 * Look (Ames 2026-11-10): the button is teal green and sits below the tabs.
 * The card is the Starship intro's transmission box itself, its own styles
 * and its circuit frame (src/util/intro_tour.ts), with the intro's command
 * key button, tall enough that nothing scrolls. Its words are site texts:
 * admins can Edit them, and Ames gets a note when someone else does.
 */
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { play, pressPlay, startPlay, stopPlay, savedKind, canQuest, canViewRetina, mappingWhere, retinaHub, openPlayMenu, onQuestDataset, playSpots, viewDataset, startMode, mappingDataset, mappingName, nextPlayLabel, settleAccess, playSets, setPlaySets, setsApply, SET_SIZE, type PlayKind, type PlaySpot, type PlayMode } from '../util/play';
import { playStats, loadCellStats, loadFragmentStats, loadQuestStats, loadRogueStats, loadGliaCensusStats, loadGliaSplitStats, loadGliaRecheckStats, cellsKey, ciliaLead } from '../util/play_stats';
import { gliaCensusHere, GLIA_HOWTO, GLIA_SPLIT_HOWTO, GLIA_CENSUS_TITLE, GLIA_SPLIT_TITLE } from '../util/glia_census';
import { gliaStage, gliaRecheckOn } from '../glia_split';
import { showGliaExample, startGliaTutorial } from '../util/glia_examples';
import { rogueHere, ROGUE_HOWTO_LINES, openRogueExample } from '../util/rogue_nuclei';
import { ROGUE_TITLE } from '../util/fragment_focus';
import PlayStats from './PlayStats.vue';
import { badgesForTrack, type BadgeTrack } from '../widgets/badge_definitions';
import { BADGE_IMAGE_MAP } from '../widgets/badge_images';
import { myQuests, refreshMyQuests } from '../util/my_quests';
import neuronArt from '../../static/badges/mini-michelangelo.png';
import QuestInstructions from './QuestInstructions.vue';
import CentrioleDifference from './CentrioleDifference.vue';
import { questHowTo, fragmentHowTo, mappingHowTo, type HowToProps } from '../util/play_howto';
import { openQuestExamples } from '../annotation_quest_examples';
import { startCiliaTutorial } from '../tutorial-cilia';
import { QUEST_KEY, QUEST_V2, QUEST_1_RETIRED } from '../annotation_quests';
import { fragmentFocus } from '../util/fragment_focus';
import { ensureIntroStyle, introFrameSvg, introPending } from '../util/intro_tour';
import { startLoader, type Live } from '../find_path_status';
import { useProofreadingBackendStore, useUserPreferencesStore } from '../store';
import EditableText from './EditableText.vue';
import { canonicalDataset, currentDatasetTag, segLayerName, type DatasetEntry } from '../datasets';

const backend = useProofreadingBackendStore();
const signedIn = computed(() => !!backend.userId);
/** The Retina hub (test sites, Ames 2026-11-19) adds Lost Fragments and
 *  Glia Quest beside BC Challenge and Cilia Quest. Those two open their Cell
 *  Library tab; Play's next task loop covers the first two only for now. */
type HubPick = PlayKind | 'glia' | 'quests2' | 'bk' | 'rogue' | 'gliadec' | 'gliasplit' | 'gliarecheck' | 'away';
const picked = ref<HubPick>('cells');
/** Which Cilia Quest its card is set to. */
const cilia = ref<'quests' | 'quests2'>(QUEST_1_RETIRED ? 'quests2' : 'quests');
let ciliaTouched = false;
function choose(k: 'quests' | 'quests2') { if (!questsOk.value) return; ciliaTouched = true; cilia.value = k; picked.value = k; void loadQuestStats(k); }
const questsOk = computed(() => canQuest());
/** Rogue Nuclei (Ames 2026-12-18): on test sites until its server code is deployed. */
const rogueOk = computed(() => rogueHere());
/** Glia Quest (Ames 2026-12-18): on test sites until its server code is deployed. */
const gliaCensusOk = computed(() => gliaCensusHere());
const hub = computed(() => retinaHub());
const glia1Ok = computed(() => canViewRetina());
/** Glia Quest is on its own branch (claude/muller-glia-quest) until merged here. */
const GLIA_HERE = false;
const okFor = (k: HubPick) => k === 'away' ? !!away.value : !emptyNow(k) && (k === 'cells' ? true : k === 'glia' ? glia1Ok.value && GLIA_HERE : questsOk.value);
// The Play menu (Ames 2026-12-04, 12-10): it opens on every dataset, its
// tiles carry numbers (util/play_stats.ts) with their words behind "How it
// works", and below them are the other datasets and a way to just look.
/** Is the menu on Retina, where the hub's tiles are? Read as it opens. */
const onRetina = ref(true);
/** Where mapping is played from here: the first tile off Retina. */
const mapDs = ref<DatasetEntry | undefined>();
const spots = ref<PlaySpot[]>([]);
// One block a dataset (Ames 2026-12-14: "organize it by data set, like
// EyeWire II and MEC versus having them in different places"): the dataset
// on screen first, with its full tiles; the others below with small tiles,
// each a mode to switch to and play.
const hereSpot = computed(() => spots.value.find(s => s.here));
/** The block the full tiles sit in: the dataset on screen when it is played
 *  on, else where mapping would take the player. */
const mainSpot = computed(() => hereSpot.value ?? spots.value.find(s => s.ds.id === mapDs.value?.id));
const awaySpots = computed(() => spots.value.filter(s => s.ds.id !== mainSpot.value?.ds.id));
interface AwayMode { key: string; ds: DatasetEntry; mode: PlayMode; name: string; n: string }
/** The small tile picked in another dataset's block. */
const away = ref<AwayMode | null>(null);
function awayModes(s: PlaySpot): AwayMode[] {
  const out: AwayMode[] = [];
  const add = (mode: PlayMode, name: string, st = playStats[mode]) => {
    if (st?.open === 0) return;
    out.push({ key: s.ds.id + ':' + mode, ds: s.ds, mode, name, n: st?.always ? 'Always open' : st?.open ? `${st.open.toLocaleString('en-US')} open` : '' });
  };
  add('cells', s.name, playStats[cellsKey(s.ds)]);
  if (s.ok && s.ds.id === 'stroeh_mouse_retina' && questsOk.value && hub.value) {
    add('fragments', 'Lost Fragments');
    if (playStats.bk) add('bk', 'B/K Dendrites');
    if (rogueOk.value) add('rogue', ROGUE_TITLE);
    if (gliaCensusOk.value) { if (playStats.gliadec?.open === 0) add('gliasplit', GLIA_SPLIT_TITLE); else add('gliadec', GLIA_CENSUS_TITLE); }
    add(ciliaLead(), 'Cilia Quest');
  }
  return out;
}
function pickAway(s: PlaySpot, m: AwayMode) { if (!s.ok) return; away.value = m; picked.value = 'away'; }
// The player's own tier beside each heading (Ames 2026-12-14: "Should we use
// icons here? Cell Completion tier and Quest Tier?"): the Achievement they
// hold in that track, or the first one, dimmed, before they have any.
function tierOf(track: BadgeTrack, n: number | null | undefined) {
  const list = badgesForTrack(track).slice().sort((a, b) => a.threshold - b.threshold);
  if (!list.length) return null;
  const held = list.filter(b => (n ?? 0) >= b.threshold).pop();
  const b = held ?? list[0];
  const img = BADGE_IMAGE_MAP[b.imageKey];
  if (!img) return null;
  const what = track === 'quests' ? 'Quest' : 'Cell Completion';
  return { img, held: !!held, tip: held ? `Your ${what} tier: ${b.name}` : `Your first ${what} Achievement will be ${b.name}` };
}
/** Map neurons carries a blue neuron, the Mini Michelangelo art (Ames 2026-12-15), the same for everyone. */
const mapTier = computed(() => ({ img: neuronArt, held: true, tip: 'Map neurons' }));
const questTier = computed(() => tierOf('quests', myQuests.value));
/** How it works opens the mode's full instructions box, the one its own tab
 *  opens (Ames 2026-12-15: "not this crappy fold out"). It sits over this
 *  window and closing it comes back here, so one popup still shows at a time. */
const how = ref<HubPick | null>(null);
const toggleHow = (k: HubPick) => { how.value = k; };
const howProps = computed<HowToProps | null>(() => {
  const k = how.value;
  if (k === 'quests') return questHowTo(QUEST_1_RETIRED ? QUEST_V2 : QUEST_KEY);
  if (k === 'quests2') return questHowTo(QUEST_V2);
  if (k === 'fragments' || k === 'bk') return fragmentHowTo(k === 'bk');
  if (k === 'rogue') return { kicker: ROGUE_TITLE, title: 'How to do a Rogue Nucleus', steps: ROGUE_HOWTO_LINES, stepsKey: 'howto.rogue_nuclei', imageKey: 'howto.rogue_nuclei.image', legend: [], banner: true, circuit: true };
  if (k === 'gliadec') return GLIA_HOWTO;
  if (k === 'gliasplit') return GLIA_SPLIT_HOWTO;
  if (k === 'cells') return mappingHowTo(mapDs.value?.id) ?? { kicker: mapDs.value ? mappingName(mapDs.value) : 'Mapping', title: 'How to map a cell', steps: MAP_LINES, stepsKey: 'play.mapping', imageKey: 'play.mapping.image', legend: [] };
  if (k === 'glia') return { kicker: 'Glia Quest', title: 'How to do a Glia Quest', steps: GLIA_LINES, stepsKey: 'play.glia', imageKey: 'play.glia.image', legend: [] };
  return null;
});
/** The centriole demo, from the Cilia Quest 2 steps; the steps come back after. */
const showDiff = ref(false);
function onHowAction(name: string) {
  const ex = /^rogue-example-(\d)$/.exec(name);
  if (ex) { openRogueExample(Number(ex[1])); return; }
  if (name === 'glia-tutorial') { how.value = null; play.choosing = false; startGliaTutorial(); return; }
  if (name === 'see-glia') { showGliaExample('one'); return; }
  if (name === 'see-glia-fused') { showGliaExample('fused'); return; }
  if (name === 'examples') openQuestExamples();
  if (name === 'difference') { showDiff.value = true; }
  if (name === 'tutorial') { how.value = null; play.choosing = false; startCiliaTutorial(); }
}
const statOf = (k: HubPick) => k === 'cells' ? (mapDs.value ? playStats[cellsKey(mapDs.value)] : undefined) : k === 'glia' ? undefined : playStats[k];
/** Nothing left to take: the tile says so and cannot be started. */
function emptyNow(k: HubPick): boolean { return statOf(k)?.open === 0; }
const pctOf = (k: HubPick) => { const s = statOf(k); return s?.total && s.done != null ? Math.min(100, Math.round((s.done / s.total) * 100)) : null; };
const ringTip = (k: HubPick) => { const s = statOf(k); return s?.total && s.done != null ? `${s.done.toLocaleString('en-US')} of ${s.total.toLocaleString('en-US')} done` : ''; };
/** The count in a row's stat area: a number, or "Always" for the Sim. */
const openNum = (k: HubPick) => { const s = statOf(k); return s?.always ? 'Always' : s?.open ? s.open.toLocaleString('en-US') : ''; };
/** How many are done, beside the ring (Ames 2026-12-20: "add how many have been done in this menu instead of just the percentage"). */
const doneNum = (k: HubPick) => { const s = statOf(k); return s?.total && s.done ? s.done.toLocaleString('en-US') : ''; };
const openText = (k: HubPick) => { const s = statOf(k); return s?.always ? 'Always open' : s?.open ? `${s.open.toLocaleString('en-US')} open` : ''; };
function readMenu() {
  onRetina.value = onQuestDataset();
  mapDs.value = mappingDataset();
  spots.value = playSpots();
}
function loadStats() {
  if (mapDs.value) void loadCellStats(mapDs.value);
  for (const s of spots.value) if (s.ok && s.ds.id !== mapDs.value?.id) void loadCellStats(s.ds, false);
  if (onRetina.value && hub.value && questsOk.value) {
    void loadFragmentStats();
    if (rogueOk.value) void loadRogueStats();
    if (gliaCensusOk.value) { void loadGliaCensusStats(); void loadGliaSplitStats(); if (gliaRecheckOn()) void loadGliaRecheckStats(); }
    // The card leads with Cilia Quest 2; with nothing open there it shows Quest 1.
    void loadQuestStats(cilia.value).then(() => {
      if (QUEST_1_RETIRED || ciliaTouched || cilia.value !== 'quests2' || playStats.quests2?.open !== 0) return;
      cilia.value = 'quests';
      if (picked.value === 'quests2') picked.value = 'quests';
      void loadQuestStats('quests');
    });
  }
  // From another dataset, Retina's small tiles get the fragment counts; the
  // quest list has a daily read cap, so its tile goes without a number.
  else if (hub.value && questsOk.value) void loadFragmentStats(false);
}
// Play in sets (Annkri in chat 2026-12-18): for mapping, a choice between a
// new cell after every Complete and a set of 10 claimed at once, finished,
// then the next set. It changes Play at once, also mid game.
/** The dataset the picked mapping tile plays on, when sets apply to it. */
const setsDs = computed<DatasetEntry | undefined>(() => {
  const ds = picked.value === 'cells' ? mapDs.value : picked.value === 'away' && away.value?.mode === 'cells' ? away.value.ds : undefined;
  return setsApply(ds) ? ds : undefined;
});
const setN = computed(() => setsDs.value ? Math.min(SET_SIZE, backend.claimLimitFor(segLayerName(setsDs.value))) : SET_SIZE);
function resume(k: HubPick) { if (!okFor(k)) return; picked.value = k; void go(); }
/** What the Play button would start: "BC Challenge" beside the word Play. */
const nextLabel = ref('');
const where = computed(() => mappingWhere());
const busy = ref(false);
/** Settings, Screen: "Show the Play button" (Ames 2026-11-12). */
const prefs = useUserPreferencesStore();
/** Right-click hides it until the page reloads (annkri, report 652; Ames
 *  2026-11-30: it should mostly be there). Settings hides it for good. */
const hiddenNow = ref(false);
const hidden = computed(() => prefs.prefs.hidePlayButton === true || hiddenNow.value);
// On the Sandbox the button is big (Ames 2026-11-14: in EyeWire players said
// they did not know what to do), and it stays away while a tutorial is on
// screen, where the tutorial says what to do. Both read from the page, as the
// Cut overlay does for the tutorial.
const onSandbox = ref(false);
const tutorialOnScreen = ref(false);
/** The Sandbox's Playing box was closed with its X: Play opens it again
 *  (Ames 2026-11-14: new players want the Play button back). */
const boxClosed = ref(false);
// The Playing box reads this setting from the page: off, the box stays away.
watch(hidden, off => {
  document.body.classList.toggle('nge-play-off', off);
  document.dispatchEvent(new CustomEvent('nge:play-pref'));
}, { immediate: true });
let watchTimer: ReturnType<typeof setInterval> | null = null;
/** When a tutorial or the starship tour was last on screen: the button stays
 *  away a few seconds more, so it does not flash in between the tour and
 *  Get Started. */
let tutorialSeenAt = 0;
function readScreen() {
  onSandbox.value = canonicalDataset(currentDatasetTag()) === 'pinky_nf_v2';
  // The starship tour counts as a tutorial (Ames 2026-11-19: "We do not want
  // the play button to appear while new users are in the rocket ship demo"):
  // Play shows once the player has closed out of the tutorials.
  const now = !!document.querySelector('.introductionStep, .nge-intro, .nge-tour-loading')
    || document.body.classList.contains('nge-intro-on') || introPending();
  if (now) tutorialSeenAt = Date.now();
  tutorialOnScreen.value = now || Date.now() - tutorialSeenAt < 4000;
  boxClosed.value = document.body.classList.contains('nge-cm-closed');
  try { nextLabel.value = signedIn.value && !play.on ? nextPlayLabel() : ''; } catch { nextLabel.value = ''; }
}
const showDock = computed(() => signedIn.value && !hidden.value && !tutorialOnScreen.value
  && (!play.on || (onSandbox.value && boxClosed.value)));

// one line each on a laptop (Ames 2026-12-02, her shorter text)
const MAP_LINES = [
  '<b>You</b> map the cell.',
  '<b>Tools</b> Merge and Cut.',
  '<b>Finish</b> with Complete when the cell is done.',
  '<b>Good for</b> players who like neuron mapping.',
];
const FRAG_LINES = [
  '<b>You</b> tidy up a missing cell.',
  '<b>Finish</b> by marking its soma, then Submit.',
];
const BK_LINES = [
  '<b>You</b> rescue a piece of a giant cell whose long, straight dendrites sense lines.',
  '<b>Good for</b> players who like a mystery: a researcher picked these.',
];
const GLIA_LINES = [
  '<b>Stage 1</b> Is it a Müller glia? Yes or no.',
  '<b>Stage 2</b> Two glia stuck together: Cut them apart.',
];
const QUEST2_LINES = [
  "<b>You</b> check where a model put a cell's centrioles.",
  '<b>Tools</b> Yes or No, then trace the cilium.',
  '<b>Finish</b> with Submit and cilium status.',
  '<b>Good for</b> players who like looking closely.',
];
const QUEST_LINES = [
  '<b>You</b> find and mark the cilium, a tiny antenna.',
  '<b>Tools</b> Annotations and 2D sleuthing.',
  '<b>Finish</b> with Submit and cilium status.',
  '<b>Good for</b> players who like hunting for details.',
];

// The circuit frame is drawn to the card's real size, and again whenever
// that changes (an Edit box opening, the window narrowing).
const cardEl = ref<HTMLElement | null>(null);
const frameEl = ref<HTMLElement | null>(null);
let frameObs: ResizeObserver | null = null;
let fw = 0, fh = 0;
function drawFrame() {
  const c = cardEl.value, host = frameEl.value;
  if (!c || !host) return;
  const w = c.offsetWidth, h = c.offsetHeight;
  if (!w || !h || (w === fw && h === fh)) return;
  fw = w; fh = h;
  host.innerHTML = introFrameSvg(w, h, 18);
}

watch(() => play.choosing, async open => {
  frameObs?.disconnect(); frameObs = null;
  if (!open) { how.value = null; showDiff.value = false; return; }
  const k = savedKind();
  cilia.value = hub.value || QUEST_1_RETIRED ? ciliaLead() : 'quests';
  ciliaTouched = false;
  picked.value = k === 'quests' && questsOk.value ? (hub.value ? cilia.value : 'quests')
    : k === 'fragments' && questsOk.value && fragmentFocus.group === 'bk' ? 'bk'
    : k === 'fragments' && questsOk.value && rogueOk.value && fragmentFocus.group === 'rogue' ? 'rogue'
    : k === 'fragments' && questsOk.value && gliaCensusOk.value && fragmentFocus.group === 'gliadec' ? (gliaStage.n === 2 ? 'gliasplit' : gliaStage.n === 3 && gliaRecheckOn() ? 'gliarecheck' : 'gliadec')
    : k && k !== 'cells' && questsOk.value ? k : 'cells';
  how.value = null;
  away.value = null;
  void refreshMyQuests(backend.userId);
  readMenu();
  loadStats();
  // Access may not be known just after a load: read the rows again once it is.
  void settleAccess().then(() => { if (play.choosing) { readMenu(); loadStats(); } });
  ensureIntroStyle();
  await nextTick();
  fw = 0; fh = 0;
  drawFrame();
  try { frameObs = new ResizeObserver(drawFrame); if (cardEl.value) frameObs.observe(cardEl.value); } catch { /* drawn once */ }
});

function pick(k: HubPick) { if (!okFor(k)) return; picked.value = k; away.value = null; }
async function go() {
  if (busy.value || !okFor(picked.value)) return;
  const k = picked.value;
  if (k === 'glia') {
    play.choosing = false;
    document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'quests' } }));
    return;
  }
  // The two Cilia Quests share Play's loop, and B/K Dendrites the Lost
  // Fragments one: startMode sets which, then plays.
  busy.value = true;
  try {
    if (k === 'away') { const a = away.value; if (a) await startMode(a.mode, a.mode === 'cells' ? a.ds : undefined); }
    else await startMode(k);
  } finally { busy.value = false; }
}
// Pressing Play (Ames 2026-11-17: "a very cool animation that plays when you
// hit it" and a loading one): a launch burst, the key flashing, rings and
// sparks going out from it and a comet running along the label; then, while
// Pyr fetches the cell, a turning arc on the key and a beam sweeping the
// label. The button stays on screen until the cell is up.
const launching = ref(false);
const loading = ref(false);
/** Pressed by the Training Sim box: the dock is not brought back for it. */
const fromBox = ref(false);
let launchSeq = 0;
const SPARKS = Array.from({ length: 12 }, (_, i) => ({ a: `${i * 30 + (i % 2 ? 9 : -6)}deg`, d: `${34 + (i % 3) * 12}px`, t: `${(i % 4) * 25}ms` }));
function onButton() {
  if (launching.value || loading.value) return;
  const seq = ++launchSeq;
  fromBox.value = Date.now() - ((window as any).__ngePlayFromBox || 0) < 500;
  launching.value = true;
  setTimeout(() => { if (seq === launchSeq) launching.value = false; }, 800);
  let p: Promise<unknown> | null = null;
  // The Playing box was closed: open it again, and play if not playing.
  const reopened = onSandbox.value && boxClosed.value;
  if (reopened) {
    (window as any).__ngeCellMatch?.openCard?.();
    boxClosed.value = false;
  }
  // Playing already: back to the task in hand.
  if (play.on) { if (!reopened) p = startPlay(play.on); }
  else p = pressPlay();
  // Every click shows the lightning, even when there is nothing to fetch.
  if (!p) p = new Promise(r => setTimeout(r, 700));
  // The lightning gets a moment to search before it strikes.
  const shown = new Promise(r => setTimeout(r, 650));
  loading.value = true;
  // The cell is up: the loader's route lights, then the button settles.
  const stop = () => {
    if (seq !== launchSeq) return;
    const l = loaderLive;
    loaderLive = null;
    if (l?.finish && searching.value) l.finish(() => { cancelAnimationFrame(l.raf); if (seq === launchSeq) loading.value = false; });
    else { if (l) cancelAnimationFrame(l.raf); loading.value = false; }
  };
  void Promise.all([Promise.race([p.catch(() => false), new Promise(r => setTimeout(r, 20000))]), shown]).then(stop);
}
const dockShown = computed(() => showDock.value || ((launching.value || loading.value) && !fromBox.value));
// While Pyr fetches the cell, Find Path's loader runs across the button, as
// Jump's does (Ames 2026-11-19: "can we use this same animation when user
// clicks play?").
// It starts on the click itself (Ames 2026-11-20: "I thought we were going to
// use the lightning bolt load thing on play button click?"); the key's burst
// plays alongside it.
const searching = computed(() => loading.value);
const loaderCv = ref<HTMLCanvasElement | null>(null);
let loaderLive: Live | null = null;
watch(searching, async on => {
  if (!on) return;
  await nextTick();
  const cv = loaderCv.value;
  if (!cv || !searching.value) return;
  loaderLive = { raf: 0, timer: 0 };
  startLoader(cv, loaderLive, Math.max(60, (cv.parentElement?.clientWidth ?? 120) - 4), 20);
});
// Escape closes the instructions box first, not this window under it.
function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && play.choosing && !document.querySelector('.nge-qi-backdrop, .nge-cd-screen')) { e.stopPropagation(); play.choosing = false; } }
onMounted(() => { document.addEventListener('keydown', onKey, true); readScreen(); watchTimer = setInterval(readScreen, 400); });
onUnmounted(() => { document.removeEventListener('keydown', onKey, true); frameObs?.disconnect(); if (watchTimer) clearInterval(watchTimer); });

</script>

<template>
  <Teleport to="body">
    <Transition name="nge-play-fade">
    <div v-if="dockShown" class="nge-play-dock" :class="{ 'nge-play-dock--big': onSandbox }">
    <button class="nge-play-btn" :class="{ 'is-launch': launching, 'is-loading': loading && !launching }" @click="onButton" @contextmenu.prevent="hiddenNow = true"
            :aria-busy="loading" :title="'Play' + (nextLabel ? ' ' + nextLabel : '') + ': Pyr takes you back to the cell you were last working on, or teleports you to a new one. Right-click to hide this button until you reload.'">
      <span class="nge-play-key" aria-hidden="true"><svg class="nge-play-icon" viewBox="0 0 12 12"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg></span>
      <span class="nge-play-label" :class="{ 'is-searching': searching }"><span class="nge-play-word">{{ searching ? 'Teleporting' : 'Play' }}<span v-if="!searching && nextLabel" class="nge-play-what">{{ nextLabel }}</span></span><canvas v-if="searching" ref="loaderCv" class="nge-play-loader" aria-hidden="true"></canvas></span>
      <span class="nge-play-fx" aria-hidden="true">
        <span class="nge-play-arc"></span>
        <span class="nge-play-ring"></span><span class="nge-play-ring nge-play-ring--2"></span>
        <i v-for="(k, i) in SPARKS" :key="i" class="nge-play-spark" :style="{ '--a': k.a, '--d': k.d, '--t': k.t }"></i>
      </span>
      <span class="nge-play-comet" aria-hidden="true"></span>
    </button>
    <!-- The second part (Ames 2026-12-04: "Two part play button is good idea"): the Play menu, and it starts nothing. -->
    <button v-if="!launching && !loading" class="nge-play-swap" type="button" @click="openPlayMenu()"
            title="See everything you can play. Nothing starts until you choose." aria-label="See everything you can play">
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4h7.5M7.5 2l2 2-2 2M10 8H2.5M4.5 6l-2 2 2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    </div>
    </Transition>

    <div v-if="play.choosing" class="nge-play-screen" @click.self="play.choosing = false">
      <section ref="cardEl" class="ng-extend nge-play-card nge-intro--in" role="dialog" aria-label="Choose what to play">
        <span class="nge-intro-plate-bg"></span><span ref="frameEl" class="nge-frame-host"></span><span class="nge-intro-ring"></span><span class="nge-intro-scan"></span>
        <div class="nge-intro-head"><span class="nge-intro-dot"></span>Transmission received · Play
          <button class="nge-intro-x" type="button" aria-label="Close" @click="play.choosing = false">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
        </div>
        <div class="nge-intro-title">What would you like to play?</div>

        <!-- the Race the Lab banner is retired (Ames 2026-12-04: "retire the banner from play mode switcher") -->
        <div v-if="mainSpot" class="nge-play-ds">
          <b>{{ mainSpot.ds.label }}</b><span v-if="mainSpot.here" class="nge-play-ds-here">You are here</span>
          <button v-else-if="mainSpot.view" type="button" class="nge-play-how" @click="viewDataset(mainSpot.ds)">View dataset</button>
        </div>
        <!-- Off Retina (the Sandbox, MEC): one tile, mapping here. -->
        <div v-if="!onRetina" class="nge-play-hub nge-play-hub--one" role="radiogroup" aria-label="Kind of task">
          <div role="radio" tabindex="0" class="nge-play-opt nge-play-opt--map" :class="{ 'nge-play-opt--on': picked === 'cells', 'nge-play-opt--off': emptyNow('cells') }"
               :aria-checked="picked === 'cells' ? 'true' : 'false'"
               @click="pick('cells')" @dblclick="go" @keydown.enter.self="go" @keydown.space.self.prevent="pick('cells')">
            <span class="nge-play-opt-name nge-play-opt-name--two">{{ mappingName(mapDs) }}</span>
            <span class="nge-play-opt-where">{{ where }}</span>
            <PlayStats :s="statOf('cells')" has-how :picked="picked === 'cells'" :can-play="okFor('cells')" @how="toggleHow('cells')" @resume="resume('cells')" />
            <span class="nge-play-gauge"><span v-if="openNum('cells')" class="nge-play-open"><b>{{ openNum('cells') }}</b><small>open</small></span><span v-if="doneNum('cells')" class="nge-play-open nge-play-done"><b>{{ doneNum('cells') }}</b><small>done</small></span><span v-if="pctOf('cells') != null" class="nge-play-pct" :style="{ '--p': pctOf('cells') }" role="img" :title="ringTip('cells')" :aria-label="ringTip('cells')"><span>{{ pctOf('cells') }}<small>%</small></span></span></span>
          </div>
        </div>

        <div v-else-if="!hub" class="nge-play-options" role="radiogroup" aria-label="Kind of task">
          <div role="radio" tabindex="0" class="nge-play-opt nge-play-opt--map" :class="{ 'nge-play-opt--on': picked === 'cells' }"
               :aria-checked="picked === 'cells' ? 'true' : 'false'"
               @click="pick('cells')" @dblclick="go" @keydown.enter.self="go" @keydown.space.self.prevent="pick('cells')">
            <span class="nge-play-opt-kind">Mapping</span>
            <span class="nge-play-opt-name">Map a neuron</span>
            <span class="nge-play-opt-where">{{ where }}</span>
            <EditableText text-key="play.mapping" :original="MAP_LINES" list-class="nge-play-opt-lines" notify quiet label="Play card: Mapping" />
          </div>
          <div role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--note"
               :class="{ 'nge-play-opt--on': picked === 'quests', 'nge-play-opt--off': !questsOk }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'quests' ? 'true' : 'false'"
               @click="pick('quests')" @dblclick="questsOk && go()" @keydown.enter.self="questsOk && go()" @keydown.space.self.prevent="pick('quests')">
            <span class="nge-play-opt-kind">Annotation</span>
            <span class="nge-play-opt-name">{{ QUEST_1_RETIRED ? 'Cilia Quest 2' : 'Cilia Quest' }}</span>
            <span class="nge-play-opt-where">{{ QUEST_1_RETIRED ? 'Amacrine cells on Retina' : 'Starburst cells on Retina' }}</span>
            <EditableText text-key="play.quests" :original="QUEST_LINES" list-class="nge-play-opt-lines" notify quiet label="Play card: Cilia Quest" />
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
        </div>

        <div v-else class="nge-play-hub" role="radiogroup" aria-label="Kind of task">
          <div class="nge-play-sec nge-play-sec--map" style="grid-column: 1; grid-row: 1"><img v-if="mapTier" class="nge-play-tier nge-play-tier--crop" :class="{ 'nge-play-tier--dim': !mapTier.held }" :src="mapTier.img" :title="mapTier.tip" :alt="mapTier.tip" />Map neurons</div>
          <div class="nge-play-sec nge-play-sec--note" style="grid-column: 2; grid-row: 1"><img v-if="questTier" class="nge-play-tier" :class="{ 'nge-play-tier--dim': !questTier.held }" :src="questTier.img" :title="questTier.tip" :alt="questTier.tip" />Quests</div>
          <div role="radio" tabindex="0" class="nge-play-opt nge-play-opt--map" style="grid-column: 1; grid-row: 2"
               :class="{ 'nge-play-opt--on': picked === 'cells', 'nge-play-opt--off': emptyNow('cells') }" :aria-checked="picked === 'cells' ? 'true' : 'false'"
               @click="pick('cells')" @dblclick="go" @keydown.enter.self="go" @keydown.space.self.prevent="pick('cells')">
            <span class="nge-play-opt-name nge-play-opt-name--two">BC Challenge</span>
            <span class="nge-play-opt-where">{{ where }}</span>
            <PlayStats :s="statOf('cells')" has-how :picked="picked === 'cells'" :can-play="okFor('cells')" @how="toggleHow('cells')" @resume="resume('cells')" />
            <span class="nge-play-gauge"><span v-if="openNum('cells')" class="nge-play-open"><b>{{ openNum('cells') }}</b><small>open</small></span><span v-if="doneNum('cells')" class="nge-play-open nge-play-done"><b>{{ doneNum('cells') }}</b><small>done</small></span><span v-if="pctOf('cells') != null" class="nge-play-pct" :style="{ '--p': pctOf('cells') }" role="img" :title="ringTip('cells')" :aria-label="ringTip('cells')"><span>{{ pctOf('cells') }}<small>%</small></span></span></span>
          </div>
          <div role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--map" style="grid-column: 1; grid-row: 3"
               :class="{ 'nge-play-opt--on': picked === 'fragments', 'nge-play-opt--off': !questsOk || emptyNow('fragments') }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'fragments' ? 'true' : 'false'"
               @click="pick('fragments')" @dblclick="go" @keydown.enter.self="go" @keydown.space.self.prevent="pick('fragments')">
            <span class="nge-play-opt-name nge-play-opt-name--two">Lost Fragments</span>
            <span class="nge-play-opt-where">Untraced pieces of Retina</span>
            <PlayStats :s="statOf('fragments')" has-how :picked="picked === 'fragments'" :can-play="okFor('fragments')" @how="toggleHow('fragments')" @resume="resume('fragments')" />
            <span class="nge-play-gauge"><span v-if="openNum('fragments')" class="nge-play-open"><b>{{ openNum('fragments') }}</b><small>open</small></span><span v-if="doneNum('fragments')" class="nge-play-open nge-play-done"><b>{{ doneNum('fragments') }}</b><small>done</small></span><span v-if="pctOf('fragments') != null" class="nge-play-pct" :style="{ '--p': pctOf('fragments') }" role="img" :title="ringTip('fragments')" :aria-label="ringTip('fragments')"><span>{{ pctOf('fragments') }}<small>%</small></span></span></span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <!-- B/K Dendrites (Ames 2026-12-09): its own card, the Lost Fragments loop with B/K in front. -->
          <div role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--map nge-play-opt--bk" style="grid-column: 1; grid-row: 4"
               :class="{ 'nge-play-opt--on': picked === 'bk', 'nge-play-opt--off': !questsOk || emptyNow('bk') }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'bk' ? 'true' : 'false'"
               @click="pick('bk')" @dblclick="questsOk && go()" @keydown.enter.self="questsOk && go()" @keydown.space.self.prevent="pick('bk')">
            <span class="nge-play-opt-name nge-play-opt-name--two"><span>B/K Dendrites <i class="nge-play-opt-new">New</i></span></span>
            <span class="nge-play-opt-where">Giant amacrine cells on Retina</span>
            <PlayStats :s="statOf('bk')" has-how :picked="picked === 'bk'" :can-play="okFor('bk')" @how="toggleHow('bk')" @resume="resume('bk')" />
            <span class="nge-play-gauge"><span v-if="openNum('bk')" class="nge-play-open"><b>{{ openNum('bk') }}</b><small>open</small></span><span v-if="doneNum('bk')" class="nge-play-open nge-play-done"><b>{{ doneNum('bk') }}</b><small>done</small></span><span v-if="pctOf('bk') != null" class="nge-play-pct" :style="{ '--p': pctOf('bk') }" role="img" :title="ringTip('bk')" :aria-label="ringTip('bk')"><span>{{ pctOf('bk') }}<small>%</small></span></span></span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <div role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--note" style="grid-column: 2; grid-row: 2"
               :class="{ 'nge-play-opt--on': picked === 'quests' || picked === 'quests2', 'nge-play-opt--off': !questsOk || emptyNow(cilia) }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'quests' || picked === 'quests2' ? 'true' : 'false'"
               @click="pick(cilia)" @dblclick="go" @keydown.enter.self="go" @keydown.space.self.prevent="pick(cilia)">
            <span class="nge-play-opt-name">Cilia Quest</span>
            <template v-if="cilia === 'quests'">
              <span class="nge-play-opt-where">Starburst cells on Retina</span>
              <PlayStats :s="statOf('quests')" has-how :picked="picked === 'quests'" :can-play="okFor('quests')" @how="toggleHow('quests')" @resume="resume('quests')" />
              <span class="nge-play-gauge"><span v-if="openNum('quests')" class="nge-play-open"><b>{{ openNum('quests') }}</b><small>open</small></span><span v-if="doneNum('quests')" class="nge-play-open nge-play-done"><b>{{ doneNum('quests') }}</b><small>done</small></span><span v-if="pctOf('quests') != null" class="nge-play-pct" :style="{ '--p': pctOf('quests') }" role="img" :title="ringTip('quests')" :aria-label="ringTip('quests')"><span>{{ pctOf('quests') }}<small>%</small></span></span></span>
            </template>
            <template v-else>
              <span class="nge-play-opt-where">Amacrine cells on Retina</span>
              <PlayStats :s="statOf('quests2')" has-how :picked="picked === 'quests2'" :can-play="okFor('quests2')" @how="toggleHow('quests2')" @resume="resume('quests2')" />
              <span class="nge-play-gauge"><span v-if="openNum('quests2')" class="nge-play-open"><b>{{ openNum('quests2') }}</b><small>open</small></span><span v-if="doneNum('quests2')" class="nge-play-open nge-play-done"><b>{{ doneNum('quests2') }}</b><small>done</small></span><span v-if="pctOf('quests2') != null" class="nge-play-pct" :style="{ '--p': pctOf('quests2') }" role="img" :title="ringTip('quests2')" :aria-label="ringTip('quests2')"><span>{{ pctOf('quests2') }}<small>%</small></span></span></span>
            </template>
            <!-- Which Cilia Quest (Ames 2026-12-01), on a line of its own so the name is never squeezed. -->
            <span v-if="!QUEST_1_RETIRED" class="nge-play-which">
              <span class="nge-play-two" role="group" aria-label="Which Cilia Quest">
                <button type="button" :class="{ on: cilia === 'quests' }" :disabled="!questsOk" :aria-pressed="cilia === 'quests'" @click.stop="choose('quests')">Quest 1</button>
                <button type="button" :class="{ on: cilia === 'quests2' }" :disabled="!questsOk" :aria-pressed="cilia === 'quests2'" @click.stop="choose('quests2')">Quest 2 <i>New</i></button>
              </span>
            </span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <!-- Rogue Nuclei (Ames 2026-12-18): the Lost Fragments loop with the lab's nuclei in front. -->
          <div v-if="rogueOk" role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--map nge-play-opt--rogue" style="grid-column: 1; grid-row: 5"
               :class="{ 'nge-play-opt--on': picked === 'rogue', 'nge-play-opt--off': !questsOk || emptyNow('rogue') }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'rogue' ? 'true' : 'false'"
               @click="pick('rogue')" @dblclick="questsOk && go()" @keydown.enter.self="questsOk && go()" @keydown.space.self.prevent="pick('rogue')">
            <span class="nge-play-opt-name nge-play-opt-name--two"><span>Rogue Nuclei <i class="nge-play-opt-new">New</i></span></span>
            <span class="nge-play-opt-where">Nuclei with no cell on Retina</span>
            <PlayStats :s="statOf('rogue')" has-how :picked="picked === 'rogue'" :can-play="okFor('rogue')" @how="toggleHow('rogue')" @resume="resume('rogue')" />
            <span class="nge-play-gauge"><span v-if="openNum('rogue')" class="nge-play-open"><b>{{ openNum('rogue') }}</b><small>open</small></span><span v-if="doneNum('rogue')" class="nge-play-open nge-play-done"><b>{{ doneNum('rogue') }}</b><small>done</small></span><span v-if="pctOf('rogue') != null" class="nge-play-pct" :style="{ '--p': pctOf('rogue') }" role="img" :title="ringTip('rogue')" :aria-label="ringTip('rogue')"><span>{{ pctOf('rogue') }}<small>%</small></span></span></span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <!-- Glia Quest (Ames 2026-12-18): the lab's December glia, sorted and a point in each trunk. A Quest, so under Quests. -->
          <div v-if="gliaCensusOk" role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--note nge-play-opt--gliadec" style="grid-column: 2; grid-row: 3"
               :class="{ 'nge-play-opt--on': picked === 'gliadec', 'nge-play-opt--off': !questsOk || emptyNow('gliadec') }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'gliadec' ? 'true' : 'false'"
               @click="pick('gliadec')" @dblclick="questsOk && go()" @keydown.enter.self="questsOk && go()" @keydown.space.self.prevent="pick('gliadec')">
            <span class="nge-play-opt-name nge-play-opt-name--two"><span>Glia Quest <i class="nge-play-opt-new">New</i></span></span>
            <span class="nge-play-opt-where">Stage 1. Is it a glia?</span>
            <PlayStats :s="statOf('gliadec')" has-how :picked="picked === 'gliadec'" :can-play="okFor('gliadec')" @how="toggleHow('gliadec')" @resume="resume('gliadec')" />
            <span class="nge-play-gauge"><span v-if="openNum('gliadec')" class="nge-play-open"><b>{{ openNum('gliadec') }}</b><small>open</small></span><span v-if="doneNum('gliadec')" class="nge-play-open nge-play-done"><b>{{ doneNum('gliadec') }}</b><small>done</small></span><span v-if="pctOf('gliadec') != null" class="nge-play-pct" :style="{ '--p': pctOf('gliadec') }" role="img" :title="ringTip('gliadec')" :aria-label="ringTip('gliadec')"><span>{{ pctOf('gliadec') }}<small>%</small></span></span></span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <!-- Its recheck (Ames 2026-12-20: "Add the recheck"), gone once none are left. -->
          <div v-if="gliaCensusOk && (openNum('gliarecheck') || picked === 'gliarecheck')" role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--note nge-play-opt--gliarecheck" style="grid-column: 2; grid-row: 4"
               :class="{ 'nge-play-opt--on': picked === 'gliarecheck', 'nge-play-opt--off': !questsOk || emptyNow('gliarecheck') }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'gliarecheck' ? 'true' : 'false'"
               @click="pick('gliarecheck')" @dblclick="questsOk && go()" @keydown.enter.self="questsOk && go()" @keydown.space.self.prevent="pick('gliarecheck')">
            <span class="nge-play-opt-name nge-play-opt-name--two"><span>Glia Recheck <i class="nge-play-opt-new">New</i></span></span>
            <span class="nge-play-opt-where">One glia, or fused?</span>
            <PlayStats :s="statOf('gliarecheck')" :picked="picked === 'gliarecheck'" :can-play="okFor('gliarecheck')" @how="toggleHow('gliarecheck')" @resume="resume('gliarecheck')" />
            <span class="nge-play-gauge"><span v-if="openNum('gliarecheck')" class="nge-play-open"><b>{{ openNum('gliarecheck') }}</b><small>open</small></span><span v-if="doneNum('gliarecheck')" class="nge-play-open nge-play-done"><b>{{ doneNum('gliarecheck') }}</b><small>done</small></span><span v-if="pctOf('gliarecheck') != null" class="nge-play-pct" :style="{ '--p': pctOf('gliarecheck') }" role="img" :title="ringTip('gliarecheck')" :aria-label="ringTip('gliarecheck')"><span>{{ pctOf('gliarecheck') }}<small>%</small></span></span></span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <!-- Glia Stage 2 splits fused glia: a completed cell, so under Map neurons (Ames 2026-12-20: "it's not a quest.. that counts toward cell complete"). -->
          <div v-if="gliaCensusOk" role="radio" :tabindex="questsOk ? 0 : -1" class="nge-play-opt nge-play-opt--map nge-play-opt--gliasplit" style="grid-column: 1; grid-row: 6"
               :class="{ 'nge-play-opt--on': picked === 'gliasplit', 'nge-play-opt--off': !questsOk || emptyNow('gliasplit') }"
               :aria-disabled="!questsOk ? 'true' : undefined" :aria-checked="picked === 'gliasplit' ? 'true' : 'false'"
               @click="pick('gliasplit')" @dblclick="questsOk && go()" @keydown.enter.self="questsOk && go()" @keydown.space.self.prevent="pick('gliasplit')">
            <span class="nge-play-opt-name nge-play-opt-name--two"><span>Glia Stage 2 <i class="nge-play-opt-new">New</i></span></span>
            <span class="nge-play-opt-where">Split fused glia on Retina</span>
            <PlayStats :s="statOf('gliasplit')" has-how :picked="picked === 'gliasplit'" :can-play="okFor('gliasplit')" @how="toggleHow('gliasplit')" @resume="resume('gliasplit')" />
            <span class="nge-play-gauge"><span v-if="openNum('gliasplit')" class="nge-play-open"><b>{{ openNum('gliasplit') }}</b><small>open</small></span><span v-if="doneNum('gliasplit')" class="nge-play-open nge-play-done"><b>{{ doneNum('gliasplit') }}</b><small>done</small></span><span v-if="pctOf('gliasplit') != null" class="nge-play-pct" :style="{ '--p': pctOf('gliasplit') }" role="img" :title="ringTip('gliasplit')" :aria-label="ringTip('gliasplit')"><span>{{ pctOf('gliasplit') }}<small>%</small></span></span></span>
            <span v-if="!questsOk" class="nge-play-opt-lock">Unlocks with edit access on Retina</span>
          </div>
          <!-- The old "Coming soon" card, only where the Glia Quest itself is not open yet. -->
          <div v-if="!gliaCensusOk" role="radio" :tabindex="okFor('glia') ? 0 : -1" class="nge-play-opt nge-play-opt--note" style="grid-column: 2; grid-row: 3"
               :class="{ 'nge-play-opt--on': picked === 'glia', 'nge-play-opt--off': !okFor('glia') }"
               :aria-disabled="!okFor('glia') ? 'true' : undefined" :aria-checked="picked === 'glia' ? 'true' : 'false'"
               @click="pick('glia')" @dblclick="go" @keydown.enter.self="go" @keydown.space.self.prevent="pick('glia')">
            <span class="nge-play-opt-name">Glia Quest</span>
            <span class="nge-play-opt-where">Müller glia on Retina</span>
            <EditableText v-if="GLIA_HERE" text-key="play.glia" :original="GLIA_LINES" list-class="nge-play-opt-lines" notify quiet label="Play card: Glia Quest" />
            <span v-if="!GLIA_HERE" class="nge-play-gauge"><b class="nge-play-soon">Coming soon</b></span>
            <span v-else-if="!glia1Ok" class="nge-play-opt-lock">Unlocks with view access on Retina</span>
            <span v-else-if="!questsOk" class="nge-play-opt-note">Stage 1 is open to you. Stage 2 unlocks with edit access.</span>
          </div>
        </div>

        <!-- The other datasets, a block each: small tiles to switch to and play, and View dataset to just look (Ames 2026-12-14). -->
        <div v-if="awaySpots.length" class="nge-play-sec nge-play-sec--other">Other datasets</div>
        <div v-for="s in awaySpots" :key="s.ds.id" class="nge-play-block" :class="{ 'nge-play-block--off': !s.ok }">
          <div class="nge-play-ds">
            <b>{{ s.ds.shortLabel || s.ds.label }}</b>
            <span v-if="!s.ok" class="nge-play-ds-why">{{ s.why }}</span>
            <button v-if="s.view" type="button" class="nge-play-how" title="Go there without playing. If you have a cell claimed there, you land on it." @click="viewDataset(s.ds)">View dataset</button>
          </div>
          <div class="nge-play-smalls" role="radiogroup" :aria-label="'Play on ' + s.ds.label">
            <button v-for="m in awayModes(s)" :key="m.key" type="button" role="radio" class="nge-play-small"
                    :class="{ 'nge-play-small--on': away?.key === m.key }" :aria-checked="away?.key === m.key ? 'true' : 'false'" :disabled="!s.ok"
                    @click="pickAway(s, m)" @dblclick="go">
              <span>{{ m.name }}</span><b v-if="m.n">{{ m.n }}</b>
            </button>
          </div>
        </div>

        <div v-if="setsDs" class="nge-play-sets">
          <span class="nge-play-sets-q">New cells</span>
          <div class="nge-play-sets-pick" role="radiogroup" aria-label="How Play hands you cells">
            <button type="button" role="radio" :aria-checked="!playSets.on ? 'true' : 'false'" :class="{ on: !playSets.on }" @click="setPlaySets(false)">One after another</button>
            <button type="button" role="radio" :aria-checked="playSets.on ? 'true' : 'false'" :class="{ on: playSets.on }" @click="setPlaySets(true)">A set of {{ setN }}</button>
          </div>
          <span class="nge-play-sets-why">{{ playSets.on ? `Claims ${setN} cells at once. Finish them all, then claim the next set.` : 'Each Complete takes you straight to a new cell.' }}</span>
        </div>
        <div class="nge-intro-row nge-play-actions">
          <span class="nge-play-note">{{ away ? 'Switches to ' + (away.ds.shortLabel || away.ds.label) + ' and starts ' + away.name + '.' : play.on ? 'The cell you have in hand stays yours when you switch.' : 'Nothing starts until you press Start playing.' }}</span>
          <button v-if="play.on" class="nge-go nge-go--alt" type="button" @click="stopPlay(); play.choosing = false"><span class="nge-go-label">Stop playing</span></button>
          <button v-else class="nge-go nge-go--alt" type="button" @click="play.choosing = false"><span class="nge-go-label">Not now</span></button>
          <button class="nge-go" type="button" :disabled="busy || !okFor(picked)" @click="go"><span class="nge-go-label">{{ busy ? 'Starting…' : away ? 'Switch and play' : play.on ? 'Play this' : 'Start playing' }}</span></button>
        </div>
      </section>
    </div>
    <QuestInstructions v-if="play.choosing && howProps && !showDiff" v-bind="howProps" @close="how = null" @action="onHowAction" />
    <CentrioleDifference v-if="play.choosing && showDiff" @close="showDiff = false" />
  </Teleport>
</template>

<style>
/* The button: the site's own pill, as the "Playing" chip in the top bar and
   "Play here" in the Cell Library (Ames 2026-11-12: "doesn't match the site"). */
.nge-play-dock { position: fixed; top: 72px; left: 10px; z-index: 60; display: flex; align-items: center; gap: 6px; }
/* A command key, like the intro's Let's go (Ames 2026-11-17: the pill was
   "ugly"): a bright teal key holding the play mark, joined on a slant to a
   glass label with a fine teal edge. Touched, the glass fills with light
   from the key's side and the mark slides on. */
.nge-play-btn {
  --h: 38px; --cut: 7px;
  position: relative; isolation: isolate; display: inline-flex; align-items: stretch; height: var(--h); padding: 0;
  border: 0; background: none; cursor: pointer; color: #e4fff7;
  filter: drop-shadow(0 0 7px rgba(62, 236, 190, 0.35)); transition: filter 0.25s, transform 0.12s;
}
.nge-play-key {
  position: relative; z-index: 1; display: grid; place-items: center; width: calc(var(--h) + 4px);
  clip-path: polygon(var(--cut) 0, 100% 0, calc(100% - 10px) 100%, 0 100%, 0 var(--cut));
  background: linear-gradient(135deg, #d4fff2 0%, #5ef0c6 45%, #19b9a0 100%); color: #032a24;
}
.nge-play-icon { position: relative; z-index: 1; width: 40%; height: 40%; }
/* Hovered, a shine sweeps across the key once; pressed, the key brightens.
   The mark stays put (Ames 2026-11-17 chose this over darkening). */
.nge-play-key { overflow: hidden; transition: filter 0.2s; }
.nge-play-key::after { content: ''; position: absolute; top: 0; bottom: 0; left: -60%; width: 40%; pointer-events: none;
  background: linear-gradient(100deg, rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0)); transform: skewX(-20deg); }
.nge-play-btn:hover .nge-play-key::after, .nge-play-btn:focus-visible .nge-play-key::after { animation: nge-play-shine 0.6s ease-out; }
.nge-play-btn:active .nge-play-key { filter: brightness(1.35); transition-duration: 0.05s; }
@keyframes nge-play-shine { to { left: 120%; } }
.nge-play-label {
  position: relative; display: flex; align-items: center; margin-left: -6px; padding: 0 20px 0 18px; overflow: hidden;
  font: 700 13px/1 'Orbitron', 'Inter', system-ui, sans-serif; letter-spacing: 0.3em; text-transform: uppercase;
  clip-path: polygon(10px 0, 100% 0, 100% calc(100% - var(--cut)), calc(100% - var(--cut)) 100%, 0 100%);
  background: linear-gradient(180deg, rgba(110, 245, 205, 0.16), rgba(20, 120, 110, 0.14)), rgba(4, 16, 22, 0.78);
}
.nge-play-label::before {
  content: ''; position: absolute; inset: 0; padding: 1px; clip-path: inherit;
  background: linear-gradient(90deg, rgba(94, 240, 198, 0.9), rgba(94, 240, 198, 0.35));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); mask-composite: exclude;
}
.nge-play-label::after {
  content: ''; position: absolute; inset: 0; z-index: -1; transform: scaleX(0); transform-origin: 0 50%;
  background: linear-gradient(90deg, rgba(94, 240, 198, 0.45), rgba(94, 240, 198, 0.06)); transition: transform 0.3s cubic-bezier(.2,.8,.2,1);
}
.nge-play-btn:hover { filter: drop-shadow(0 0 14px rgba(94, 240, 198, 0.75)); }
.nge-play-btn:hover .nge-play-label::after, .nge-play-btn:focus-visible .nge-play-label::after { transform: scaleX(1); }
.nge-play-btn:active { transform: translateY(1px) scale(0.98); }
.nge-play-btn:focus-visible { outline: 2px solid #5ef0c6; outline-offset: 4px; }
/* The Sandbox: larger, so a new player sees where to start. No idle pulse (Ames 2026-11-23: "remove the pulsing glow on the play button"). */
.nge-play-dock--big { top: 80px; left: 14px; }
.nge-play-dock--big .nge-play-btn { --h: 52px; --cut: 9px; }
.nge-play-dock--big .nge-play-label { font-size: 17px; padding: 0 28px 0 22px; }
@keyframes nge-play-glow { 50% { filter: drop-shadow(0 0 18px rgba(94, 240, 198, 0.8)); } }
@media (prefers-reduced-motion: reduce) { .nge-play-dock--big .nge-play-btn, .nge-play-key::after { animation: none !important; } }

/* -- Pressing Play: the launch -- */
.nge-play-word { position: relative; }
.nge-play-fx { position: absolute; left: calc((var(--h) + 4px) / 2); top: 50%; width: 0; height: 0; pointer-events: none; z-index: 3; }
.nge-play-ring { position: absolute; left: calc(var(--h) * -0.5); top: calc(var(--h) * -0.5); width: var(--h); height: var(--h);
  border-radius: 50%; border: 2px solid #8ff7d8; opacity: 0; box-sizing: border-box; }
.nge-play-spark { position: absolute; left: -3px; top: -3px; width: 6px; height: 6px; border-radius: 50%;
  background: #fff; box-shadow: 0 0 8px #8ff7d8, 0 0 16px #5ef0c6; opacity: 0; }
.nge-play-comet { position: absolute; top: 50%; left: 0; width: 46px; height: 4px; margin-top: -2px; border-radius: 2px; opacity: 0; z-index: 3; pointer-events: none;
  background: linear-gradient(90deg, rgba(94, 240, 198, 0), #eafff8 80%, #fff); box-shadow: 0 0 10px #5ef0c6, 0 0 20px rgba(94, 240, 198, 0.7); }
.nge-play-btn.is-launch { animation: nge-play-kick 0.5s cubic-bezier(.2,.8,.2,1); }
.nge-play-btn.is-launch .nge-play-key { animation: nge-play-keyflash 0.55s ease-out; }
.nge-play-btn.is-launch .nge-play-icon { animation: nge-play-iconpop 0.55s cubic-bezier(.2,.8,.2,1); }
.nge-play-btn.is-launch .nge-play-label::after { transform: scaleX(1); animation: nge-play-fill 0.75s ease-out both; }
.nge-play-btn.is-launch .nge-play-ring { animation: nge-play-ring 0.65s cubic-bezier(.1,.7,.3,1) both; }
.nge-play-btn.is-launch .nge-play-ring--2 { animation-delay: 0.12s; border-width: 1px; }
.nge-play-btn.is-launch .nge-play-spark { animation: nge-play-spark 0.6s cubic-bezier(.1,.7,.3,1) var(--t) both; }
.nge-play-btn.is-launch .nge-play-comet { animation: nge-play-comet 0.5s cubic-bezier(.5,0,.2,1) 0.06s both; }
@keyframes nge-play-kick { 0% { transform: scale(1); } 18% { transform: scale(0.94); } 55% { transform: scale(1.05); } 100% { transform: scale(1); } }
@keyframes nge-play-keyflash { 0% { filter: brightness(1); } 20% { filter: brightness(2.2) saturate(0.6); } 100% { filter: brightness(1); } }
@keyframes nge-play-iconpop { 0% { transform: none; } 25% { transform: scale(0.7); } 50% { transform: scale(1.25); } 100% { transform: none; } }
@keyframes nge-play-fill { 0% { opacity: 0; } 25% { opacity: 1; filter: brightness(1.8); } 100% { opacity: 0.35; } }
@keyframes nge-play-ring { 0% { opacity: 0.95; transform: scale(0.5); } 100% { opacity: 0; transform: scale(2.8); } }
@keyframes nge-play-spark { 0% { opacity: 1; transform: rotate(var(--a)) translateX(6px) scale(1.2); } 100% { opacity: 0; transform: rotate(var(--a)) translateX(var(--d)) scale(0.3); } }
@keyframes nge-play-comet { 0% { opacity: 0; left: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { opacity: 0; left: calc(100% - 20px); } }

/* -- While the cell loads -- */
.nge-play-arc { position: absolute; left: calc(var(--h) * -0.36); top: calc(var(--h) * -0.36); width: calc(var(--h) * 0.72); height: calc(var(--h) * 0.72);
  box-sizing: border-box; border-radius: 50%; border: 2px solid transparent; border-top-color: #032a24; border-right-color: rgba(3, 42, 36, 0.4); opacity: 0; }
.nge-play-btn.is-loading { cursor: progress; animation: nge-play-glow 1.3s ease-in-out infinite; }
.nge-play-btn.is-loading .nge-play-arc { opacity: 1; animation: nge-play-spin 0.8s linear infinite; }
.nge-play-btn.is-loading .nge-play-icon { animation: nge-play-throb 0.8s ease-in-out infinite; }
.nge-play-btn.is-loading .nge-play-label { letter-spacing: 0.2em; }
.nge-play-label.is-searching .nge-play-word { visibility: hidden; }
.nge-play-btn .nge-play-label.is-searching::after { animation: none; transform: scaleX(0); }
.nge-play-btn.is-launch:has(.is-searching) .nge-play-comet { animation: none; opacity: 0; }
.nge-play-loader { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none; }
.nge-play-beam { position: absolute; top: 0; bottom: 0; left: -45%; width: 45%; opacity: 0;
  background: linear-gradient(90deg, rgba(94, 240, 198, 0), rgba(94, 240, 198, 0.5), rgba(94, 240, 198, 0)); }
.nge-play-btn.is-loading .nge-play-beam { opacity: 1; animation: nge-play-beam 1.1s cubic-bezier(.4,0,.6,1) infinite; }
.nge-play-dots { position: relative; display: inline-flex; gap: 3px; margin-left: 4px; }
.nge-play-dots b { width: 3px; height: 3px; border-radius: 50%; background: currentColor; animation: nge-play-dot 0.9s ease-in-out infinite; }
.nge-play-dots b:nth-child(2) { animation-delay: 0.15s; }
.nge-play-dots b:nth-child(3) { animation-delay: 0.3s; }
@keyframes nge-play-spin { to { transform: rotate(360deg); } }
@keyframes nge-play-throb { 50% { transform: scale(0.8); opacity: 0.7; } }
@keyframes nge-play-beam { to { left: 100%; } }
@keyframes nge-play-dot { 0%, 100% { opacity: 0.25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-2px); } }
.nge-play-fade-leave-active { transition: opacity 0.3s, transform 0.3s; }
.nge-play-fade-leave-to { opacity: 0; transform: translateX(-8px); }
@media (prefers-reduced-motion: reduce) {
  .nge-play-btn.is-launch, .nge-play-btn.is-launch *, .nge-play-btn.is-loading, .nge-play-btn.is-loading * { animation: none !important; }
  .nge-play-btn.is-loading .nge-play-arc { opacity: 0; }
}
.nge-play-x { width: 22px; height: 22px; padding: 0; border: 1px solid rgba(62, 236, 190, 0.4); border-radius: 50%;
  background: rgba(6, 20, 30, 0.85); color: #9fe8d4; font: 400 15px/1 Inter, system-ui, sans-serif; cursor: pointer; display: grid; place-items: center; }
.nge-play-x:hover { color: #fff; border-color: #3eecbe; background: rgba(12, 60, 56, 0.95); }
@keyframes nge-play-pulse { 50% { opacity: 0.45; } }

/* The card: the transmission box (intro_tour.ts styles), placed in the
   middle and tall enough for its words, so it never scrolls (Ames). */
.nge-play-screen {
  position: fixed; inset: 0; z-index: 10020; /* above the Cell Library (10010), whose Play button opens this */
  background: rgba(2, 6, 14, 0.55);
  display: flex; align-items: center; justify-content: center;
  padding: 16px;
}
.nge-play-card {
  position: relative; isolation: isolate; box-sizing: border-box;
  width: min(940px, 100%); /* wide enough for one line per card line (Ames 2026-12-02) */
  padding: 18px 24px 20px;
  color: #e6f3ff; font: 16.5px/1.5 'Inter', 'Roboto', sans-serif;
}
/* only a very short window gets a scroll, and then the page does it */
/* auto margins keep it centered when it fits and let it start at the top when it doesn't */
/* at any height: the card grew past the old 860px limit and Start playing was cut off (2026-12-20) */
.nge-play-screen { align-items: flex-start; overflow-y: auto; }
.nge-play-card { margin: auto 0; }
.nge-play-card .nge-intro-x { margin-left: auto; }
.nge-play-sub { font-size: 17px; color: #d6e8fb; }
.nge-play-card > .nge-edtext { margin-bottom: 14px; }
.nge-play-options { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
@media (max-width: 620px) { .nge-play-options { grid-template-columns: 1fr; } }
/* Soft Console (Ames 2026-12-14 chose it from the design study): rows kept
   apart by fine lines, no boxes. The picked row lights a short marker on its
   left and gets a soft wash; progress is a small ring at the right with the
   percent inside. Blue for mapping, green for quests. */
.nge-play-opt {
  --tint: 126, 202, 255;
  /* words on the left, the stat area on the right through every line (Ames 2026-12-15: "the numbers are all crowded together") */
  position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 20px; row-gap: 0; align-content: start; text-align: left;
  padding: 14px 20px 14px 20px; min-height: 84px; box-sizing: border-box; cursor: pointer; outline: none;
  background: none; transition: background 0.18s;
}
.nge-play-opt--note { --tint: 62, 236, 190; }
.nge-play-opt::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; border-radius: 0;
  background: rgb(var(--tint)); box-shadow: 0 0 10px rgb(var(--tint)); transform: scaleY(0); transition: transform 0.2s; }
.nge-play-opt:hover:not(.nge-play-opt--off) { background: linear-gradient(90deg, rgba(var(--tint), 0.08), rgba(var(--tint), 0.03)); }
.nge-play-opt:focus-visible { background: linear-gradient(90deg, rgba(var(--tint), 0.1), rgba(var(--tint), 0.04)); box-shadow: 0 0 0 2px rgba(var(--tint), 0.7); }
.nge-play-opt--on, .nge-play-opt--on:hover:not(.nge-play-opt--off) { background: linear-gradient(90deg, rgba(var(--tint), 0.16), rgba(var(--tint), 0.06)); }
.nge-play-opt--on::before { transform: scaleY(1); }
/* a fine line between rows of one column: every row but the first */
.nge-play-hub .nge-play-opt:not([style*="grid-row: 2"]), .nge-play-options .nge-play-opt + .nge-play-opt { box-shadow: 0 -1px 0 rgba(126, 202, 255, 0.14); }
/* one gauge per row, same place on every row: percent done in the ring, the open count under it */
.nge-play-opt > * { grid-column: 1; }
.nge-play-opt > * + * { margin-top: 3px; }
.nge-play-opt > .nge-play-gauge { grid-column: 2; grid-row: 1 / span 8; align-self: center; margin: 0; display: flex; align-items: center; gap: 10px; }
/* the open count: the number big, "open" small under it, right aligned */
.nge-play-open { display: flex; flex-direction: column; align-items: flex-end; min-width: 64px; line-height: 1.1; }
.nge-play-open b { font: 700 17px 'Orbitron', Inter, sans-serif; letter-spacing: 0.02em; color: #3eecbe; text-shadow: 0 0 10px rgba(62, 236, 190, 0.4); }
.nge-play-open small { margin-top: 3px; font: 600 10.5px 'Inter', sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #8fb4d4; }
.nge-play-done { min-width: 44px; }
.nge-play-done b { color: #8fd0ff; text-shadow: 0 0 10px rgba(74, 158, 255, 0.4); }
/* the ring: percent done, one line inside */
.nge-play-pct { position: relative; flex: none; width: 52px; height: 52px; display: grid; place-items: center; }
.nge-play-pct > span { position: relative; font: 700 13px 'Orbitron', Inter, sans-serif; color: #e6f3ff; white-space: nowrap; }
.nge-play-pct small { font-size: 9px; margin-left: 1px; }
.nge-play-soon { font: 600 12px 'Inter', sans-serif; letter-spacing: 0.04em; color: #9fd6ff; white-space: nowrap; }
.nge-play-which { display: flex; margin-top: 8px !important; }
.nge-play-acts { display: flex; flex-wrap: nowrap; gap: 8px; margin-top: 10px; }
.nge-play-acts > button { flex: none; }
.nge-play-pct::before { content: ''; position: absolute; inset: 0; border-radius: 50%;
  background: conic-gradient(rgb(var(--tint)) calc(var(--p) * 1%), rgba(126, 202, 255, 0.16) 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4px)); mask: radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4px)); }
@media (prefers-reduced-motion: reduce) { .nge-play-opt, .nge-play-opt::before { transition: none; } }
.nge-play-opt--off { opacity: 0.55; cursor: not-allowed; }
.nge-play-opt-kind { font: 600 11.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; }
.nge-play-opt--map .nge-play-opt-kind { color: #7ecaff; }
.nge-play-opt--note .nge-play-opt-kind { color: #3eecbe; }
.nge-play-opt-name { font: 700 19px 'Orbitron', Inter, sans-serif; letter-spacing: 0.02em; color: #fff; }
.nge-play-opt-where { font-size: 14px; color: #8fb4d4; margin-bottom: 6px; }
.nge-play-opt-lines { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.nge-play-opt-lines li { font-size: 15px; line-height: 1.45; color: #cfe0f2; }
.nge-play-opt-lines li b { color: #fff; font-weight: 600; margin-right: 4px; }
.nge-play-opt-lock { margin-top: 6px; font-size: 14px; color: #ffb38a; }
/* The Retina hub: Map neurons on the left, Quests on the right (Ames 2026-12-18, was Find and label). */
.nge-play-hub { display: grid; grid-template-columns: 1fr 1fr; gap: 0 26px; align-items: start; }
@media (max-width: 620px) { .nge-play-hub { grid-template-columns: 1fr; } .nge-play-hub > * { grid-column: 1 !important; grid-row: auto !important; } }
.nge-play-sec { font: 600 11.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; padding-left: 2px; }
.nge-play-sec--map { color: #7ecaff; }
.nge-play-sec { display: flex; align-items: center; gap: 12px; padding: 16px 2px 12px; } /* room above and below (Ames 2026-12-15) */
.nge-play-sec--other { color: #9fd6ff; margin-top: 14px; padding-top: 18px; border-top: 1px solid rgba(126, 202, 255, 0.16); }
/* heading icons at a size that reads (Ames 2026-12-15) */
.nge-play-tier { width: 44px; height: 44px; margin: -8px 0; object-fit: contain; filter: drop-shadow(0 0 6px rgba(126, 202, 255, 0.45)); }
.nge-play-tier--crop { filter: drop-shadow(0 0 6px rgba(126, 202, 255, 0.6)) brightness(1.2); } /* the same box as Quests' icon (Ames 2026-12-15: the zoomed one spilled over) */
.nge-play-tier--dim { opacity: 0.4; filter: grayscale(0.6); }
.nge-play-sec--note { color: #3eecbe; }
/* (row spacing comes from the row grid) */
.nge-play-hub .nge-play-opt-name { font-size: 17px; }
.nge-play-hub .nge-play-opt-where { font-size: 13px; margin-bottom: 0; }
.nge-play-hub .nge-play-opt-lines li { font-size: 14px; line-height: 1.4; }
.nge-play-opt-name--two { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.nge-play-two { display: inline-flex; border: 1px solid rgba(126, 202, 255, 0.4); border-radius: 999px; overflow: hidden; }
/* the game's general button rule would flatten these */
.nge-play-card .nge-play-two button { display: inline-flex; align-items: center; min-width: 0; height: 26px; margin: 0; padding: 0 12px; border: none; border-radius: 0; background: transparent; color: #a9c8e4; font: 600 13px 'Inter', sans-serif; line-height: 26px; cursor: pointer; }
.nge-play-card .nge-play-two button:hover:not(:disabled) { background: rgba(126, 202, 255, 0.14); color: #fff; }
.nge-play-card .nge-play-two button.on { background: rgba(126, 202, 255, 0.3); color: #fff; }
.nge-play-opt-new { margin-left: 6px; vertical-align: 3px; font-style: normal; font: 600 10px 'Inter', sans-serif; letter-spacing: 0.08em; text-transform: uppercase; color: #9fd6ff; }
.nge-play-two i { margin-left: 5px; font-style: normal !important; font: 600 10px 'Inter', sans-serif; letter-spacing: 0.08em; text-transform: uppercase; color: #9fd6ff; }
.nge-play-opt-note { margin-top: 6px; font-size: 13.5px; color: #9fd6ff; }
.nge-play-opt-lock--soon { color: #9fd6ff; }
/* -- Numbers on the tiles (Ames 2026-12-10), PlayStats.vue -- */
.nge-play-hub--one { grid-template-columns: 1fr; }
.nge-play-opt-count { margin-left: auto; white-space: nowrap; font: 700 13.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.04em; color: #3eecbe; text-shadow: 0 0 10px rgba(62, 236, 190, 0.5); }
.nge-play-opt-where--two { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.nge-play-stats { display: flex; flex-direction: column; }
.nge-play-you { display: flex; align-items: center; gap: 10px; min-height: 20px; margin-top: 1px; font-size: 13.5px; color: #c9bcff; }

/* the game's general button rule would flatten these */
/* a real button, the twin of Resume in blue (Ames 2026-12-15: "how it works is not styled at all") */
.nge-play-card .nge-play-opt .nge-play-how { display: inline-flex; align-items: center; min-width: 0; height: 28px; margin: 0; padding: 0 12px; border-radius: 2px; white-space: nowrap; cursor: pointer;
  border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(126, 202, 255, 0.08); color: #dcebff; font: 600 12.5px/26px 'Inter', sans-serif; text-decoration: none; }
.nge-play-card .nge-play-opt .nge-play-how:hover { background: rgba(126, 202, 255, 0.2); color: #fff; }
.nge-play-card .nge-play-how { display: inline; min-width: 0; height: auto; margin: 0; padding: 0; border: 0; background: none; color: #7ecaff; font: 400 13px 'Inter', sans-serif; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap; cursor: pointer; }
.nge-play-card .nge-play-how:hover { color: #fff; }
.nge-play-card .nge-play-resume, .nge-play-card .nge-play-mini { display: inline-flex; align-items: center; min-width: 0; height: 28px; margin: 0; padding: 0 12px; border-radius: 2px; white-space: nowrap; cursor: pointer;
  border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(126, 202, 255, 0.08); color: #dcebff; font: 600 12.5px 'Inter', sans-serif; line-height: 26px; }
.nge-play-card .nge-play-resume { border-color: rgba(62, 236, 190, 0.7); background: rgba(62, 236, 190, 0.16); color: #dcfff4; }
.nge-play-card .nge-play-resume:hover, .nge-play-card .nge-play-mini:hover:not(:disabled) { background: rgba(126, 202, 255, 0.2); color: #fff; }
.nge-play-card .nge-play-mini:disabled { opacity: 0.5; cursor: default; }
.nge-play-stats + .nge-edtext, .nge-play-stats + .nge-play-opt-lines { margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(126, 202, 255, 0.25); }
/* -- One block a dataset -- */
.nge-play-ds { display: flex; align-items: baseline; gap: 12px; margin: 2px 0 6px; font: 600 13px 'Orbitron', Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #cfe6ff; }
.nge-play-ds-here { font: 600 11px 'Inter', sans-serif; letter-spacing: 0.04em; text-transform: none; color: #3eecbe; border: 1px solid rgba(62, 236, 190, 0.5); border-radius: 999px; padding: 1px 8px; }
.nge-play-ds-why { font: 400 13px 'Inter', sans-serif; letter-spacing: 0; text-transform: none; color: #9fd6ff; }
/* View dataset sits right beside what it belongs to, an outlined pill next to the play pills (Ames 2026-12-15) */
.nge-play-card .nge-play-ds .nge-play-how { display: inline-flex; align-items: center; height: 26px; padding: 0 12px; border: 1px solid rgba(126, 202, 255, 0.45); border-radius: 999px;
  background: transparent; color: #9fd6ff; font: 600 12px/24px 'Inter', sans-serif; letter-spacing: 0; text-transform: none; text-decoration: none; align-self: center; }
.nge-play-card .nge-play-ds .nge-play-how:hover { background: rgba(126, 202, 255, 0.14); color: #fff; }
/* Each other dataset is one line: its name, its modes as pills, View dataset at the end. */
.nge-play-block { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 8px; }
.nge-play-block { min-height: 40px; }
.nge-play-block--off { opacity: 0.75; }
.nge-play-block .nge-play-ds { display: contents; }
/* the dataset's name reads as a title, not a faint label */
.nge-play-block .nge-play-ds > b { min-width: 120px; font: 700 15px 'Orbitron', Inter, sans-serif; letter-spacing: 0.04em; text-transform: none; color: #fff; }
.nge-play-block .nge-play-ds-why { order: 2; }
.nge-play-card .nge-play-block .nge-play-how { order: 3; height: 34px; padding: 0 15px; line-height: 32px; }
.nge-play-smalls { order: 1; display: flex; flex-wrap: wrap; gap: 8px; }
/* the game's general button rule would flatten these */
.nge-play-card .nge-play-small { display: inline-flex; flex-direction: row; align-items: baseline; gap: 8px; min-width: 0; height: 34px; margin: 0; padding: 0 15px; border: 0; border-radius: 999px; line-height: 34px; cursor: pointer;
  background: rgba(126, 202, 255, 0.07); color: #fff; transition: background 0.18s, box-shadow 0.18s; }
/* line height in the shorthand, or it resets to normal and the words ride the top of the pill */
.nge-play-card .nge-play-small span { font: 600 13px/34px 'Inter', sans-serif; white-space: nowrap; }
.nge-play-card .nge-play-small b { font: 600 12.5px/34px 'Inter', sans-serif; color: #3eecbe; white-space: nowrap; }
.nge-play-card .nge-play-small:hover:not(:disabled) { background: rgba(126, 202, 255, 0.14); }
.nge-play-card .nge-play-small--on, .nge-play-card .nge-play-small--on:hover:not(:disabled) { background: rgba(126, 202, 255, 0.22); box-shadow: 0 0 0 1px rgba(126, 202, 255, 0.65), 0 0 14px rgba(126, 202, 255, 0.18); }
.nge-play-card .nge-play-small:disabled { cursor: not-allowed; opacity: 0.6; }
/* -- The Play button's second part: the menu -- */
.nge-play-swap { display: grid; place-items: center; width: 30px; height: 38px; margin-left: -2px; padding: 0; border: 0; cursor: pointer; color: #8ff7d8;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%);
  background: linear-gradient(180deg, rgba(110, 245, 205, 0.22), rgba(20, 120, 110, 0.2)), rgba(4, 16, 22, 0.82);
  box-shadow: inset 0 0 0 1px rgba(94, 240, 198, 0.55); filter: drop-shadow(0 0 6px rgba(62, 236, 190, 0.3)); transition: color 0.15s, filter 0.2s; }
.nge-play-swap svg { width: 14px; height: 14px; }
.nge-play-swap:hover, .nge-play-swap:focus-visible { color: #fff; filter: drop-shadow(0 0 12px rgba(94, 240, 198, 0.7)); outline: none; }
.nge-play-dock--big .nge-play-swap { width: 38px; height: 52px; }
.nge-play-dock--big .nge-play-swap svg { width: 17px; height: 17px; }
.nge-play-what { margin-left: 10px; font: 500 12px 'Inter', sans-serif; letter-spacing: 0.01em; text-transform: none; color: #b8e9dc; }
.nge-play-dock--big .nge-play-what { font-size: 14px; }
.nge-play-card .nge-edtext-btn { font-size: 12px; }
.nge-play-sets { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; margin-top: 14px; }
.nge-play-sets-q { font: 600 12px 'Orbitron', Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #cfe6ff; }
.nge-play-sets-pick { display: inline-flex; border: 1px solid rgba(110, 190, 255, 0.4); border-radius: 999px; padding: 2px; background: rgba(8, 20, 40, 0.6); }
.nge-play-card .nge-play-sets-pick button { all: unset; cursor: pointer; padding: 5px 14px; border-radius: 999px; font: 500 13px Inter, sans-serif; color: #9fc3e6; transition: background 0.2s, color 0.2s; }
.nge-play-card .nge-play-sets-pick button:hover { color: #e6f4ff; }
.nge-play-card .nge-play-sets-pick button.on { background: rgba(80, 170, 255, 0.28); color: #fff; box-shadow: 0 0 10px rgba(80, 170, 255, 0.35); }
.nge-play-card .nge-play-sets-pick button:focus-visible { outline: 1px solid #6ec3ff; }
.nge-play-sets-why { flex: 1 0 100%; font-size: 13px; color: #8fb0cc; }
.nge-play-actions { margin-top: 18px; flex-wrap: wrap; row-gap: 10px; }
/* The note on its own line, the two keys together below it on the right (Ames 2026-11-10: they were split across two lines). */
.nge-play-note { flex: 1 0 100%; font-size: 14px; color: #8fb0cc; }
.nge-play-actions .nge-go--alt { margin-left: auto; }
.nge-play-actions .nge-go--alt + .nge-go { margin-left: 10px; }
/* the game's general button rule would make these blocks, flattening the label */
.nge-play-card .nge-go { display: inline-flex; flex-direction: row; align-items: stretch; height: 50px; }
.nge-play-card .nge-go .nge-go-label { display: flex; align-items: center; }
.nge-play-actions .nge-go:disabled { opacity: 0.6; cursor: default; }
</style>
