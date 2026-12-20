/**
 * Play (Ames 2026-11-09): one button that finds a player something to do and
 * keeps them doing it. "Rather than having to go to available cells and jump
 * to them and claim them, they could just hit play": Play claims a task, jumps
 * to it, and after Complete or Submit claims the next one of the same kind.
 *
 * Two kinds of task:
 *   cells   mapping: proofread a cell's shape (bipolar cells on Retina, or a
 *           Sandbox cell before edit access), Complete to finish it.
 *   quests  annotating: the Cilia Quest, Submit to finish it.
 *   fragments  Lost Fragments (Retina, test sites for now): Submit, then the next one.
 *
 * Where it starts: the Play button at the top left of the view (PlayButton),
 * "Play here" on the Cell Library's Available and Quests tabs, and the
 * Sandbox card's Start playing. The Cell Library does the work: while Play is
 * on it shows only the task in hand (the slim bar) with Skip and Stop.
 *
 * State: whether Play is on lives in this tab's session, so a dataset switch
 * that reloads the page keeps playing. The kind last chosen is kept in the
 * browser, so the next Play goes straight in. "Enter" is a one time note the
 * Cell Library takes once its cells are in: go to (or claim) a task now.
 */
import { reactive } from 'vue';
import { fragmentFocus, setFragmentFocus, focusTitleOf } from './fragment_focus';
import { setGliaStage, gliaStageTitle } from '../glia_split';
import { DATASETS, findDatasetBySegName, findDatasetByCanonical, currentSegLayerName, onTrainingCopy, canonicalDataset, segLayerName, switchToDataset, type DatasetEntry } from '../datasets';
import { datasetAccess, loadDatasetPermissions, refreshDatasetPermissions } from './dataset_access';
import { startDatasetTransition, transitionDone } from './dataset_transition';
import { skipNextViewRestoreOffer } from './view_autosave';
import { QUEST_DATASET, QUEST_V2, QUEST_TITLE, QUEST_V2_TITLE, QUEST_1_RETIRED, questPicked, pickQuest } from '../annotation_quests';
import { useProofreadingBackendStore } from '../store';
import { trainingLeft, openTraining } from './play_training';
import { ON_TEST_SITE } from '../hunt';

export type PlayKind = 'cells' | 'quests' | 'fragments';
const KINDS: PlayKind[] = ['cells', 'quests', 'fragments'];
const isKind = (v: unknown): v is PlayKind => KINDS.includes(v as PlayKind);

const KIND_KEY = 'nge-play-kind';
const ON_KEY = 'nge_play_on';
const ENTER_KEY = 'nge_play_enter';
const FRESH_MS = 3 * 60_000;  // a dataset switch can reload the page

function readOn(): PlayKind | null {
  try {
    const v = sessionStorage.getItem(ON_KEY);
    return isKind(v) ? v : null;
  } catch { return null; }
}

export const play = reactive({
  /** The kind being played, or null when Play is off. */
  on: readOn() as PlayKind | null,
  /** The choice card is open. */
  choosing: false,
});

export function savedKind(): PlayKind | null {
  try {
    const v = localStorage.getItem(KIND_KEY);
    return isKind(v) ? v : null;
  } catch { return null; }
}
function keepKind(k: PlayKind) { try { localStorage.setItem(KIND_KEY, k); } catch { /* private window */ } }

function setOn(k: PlayKind | null) {
  play.on = k;
  try { if (k) sessionStorage.setItem(ON_KEY, k); else sessionStorage.removeItem(ON_KEY); } catch { /* private window */ }
}

/** Stop: keep the task in hand, show the full Cell Library again. */
export function stopPlay() {
  setOn(null);
  document.dispatchEvent(new CustomEvent('nge:play-stopped'));
}

/** Ask the Cell Library to go to (or claim) a task of this kind. */
export function askEnter(k: PlayKind) {
  try { sessionStorage.setItem(ENTER_KEY, JSON.stringify({ kind: k, at: Date.now() })); } catch { /* the library just opens */ }
}
/** The Cell Library takes the note once: the kind to enter, or null. */
export function takePlayEnter(): PlayKind | null {
  try {
    const w = JSON.parse(sessionStorage.getItem(ENTER_KEY) || 'null');
    sessionStorage.removeItem(ENTER_KEY);
    if (!w || Date.now() - (w.at || 0) > FRESH_MS) return null;
    return isKind(w.kind) ? w.kind : null;
  } catch { return null; }
}

// ── Where each kind is played ───────────────────────────────────────────────
const isAdmin = () => { try { return !!useProofreadingBackendStore().isAdmin; } catch { return false; } };
const canClaimOn = (ds: DatasetEntry | undefined) => !!ds && (isAdmin() || datasetAccess(ds.caveDataset) === 'edit');
const RETINA = () => DATASETS.find(d => d.id === 'stroeh_mouse_retina');
const SANDBOX = () => DATASETS.find(d => d.id === 'pinky_sandbox');
/** The dataset on screen, by the same rule as the top bar's "Data:" name
 *  (datasetAbbrev): the exact layer name, else any name for the same dataset.
 *  A Sandbox view whose layer has another pinky name said "Data: Sandbox" up
 *  top while Play went to Retina (Ames 2026-11-12). */
export function datasetHere(): DatasetEntry | undefined {
  const name = currentSegLayerName();
  return findDatasetBySegName(name) ?? (name ? findDatasetByCanonical(canonicalDataset(name)) : undefined);
}
const isQuestDataset = (ds: DatasetEntry | undefined) => !!ds && canonicalDataset(segLayerName(ds)) === QUEST_DATASET;

/** Can this player annotate quests? They need edit access on Retina. */
export function canQuest(): boolean { return canClaimOn(RETINA()); }
/** Can this player see Retina at all? Glia Quest's first stage (is it a glia,
 *  yes or no) needs only view access (Ames 2026-11-19). */
export function canViewRetina(): boolean {
  const ds = RETINA();
  if (!ds) return false;
  if (isAdmin()) return true;
  const a = datasetAccess(ds.caveDataset);
  return a === 'edit' || a === 'view';
}
/** The Retina hub (Ames 2026-11-19: one "Start playing" card with BC
 *  Challenge, Lost Fragments, Cilia Quest and Glia Quest): every test site,
 *  and admins on live ("Admins only" while saves stay in the browser). */
export function retinaHub(): boolean { return ON_TEST_SITE || isAdmin() || fragmentTester(); }
/** Players let into the Lost Fragments preview on live, beside admins, by
 *  Pyr user id (Ames 2026-11-19: "open up Lost Fragments to Jan Lause"). */
const FRAGMENT_TESTERS = new Set<string>([
  '5bb0310a-b42d-4d13-937f-eab620794949',  // Jan Lause (jan_lause)
]);
/** Open to every player with edit access on Retina (Ames 2026-11-20: "let's
 *  get the Lost Fragments deployed!"). */
const FRAGMENTS_OPEN = true;
export function fragmentTester(): boolean {
  if (FRAGMENTS_OPEN && canQuest()) return true;
  try { return FRAGMENT_TESTERS.has(String(useProofreadingBackendStore().userId || '')); } catch { return false; }
}

/** Where mapping happens for this player: the dataset on screen when it has
 *  cells to claim and they may edit it (MEC, say), else Retina's bipolar
 *  cells, else the Sandbox before edit access. */
export function mappingDataset(): DatasetEntry | undefined {
  const here = datasetHere();
  // Before CAVE has answered, the cell dataset on screen is where to play:
  // "unknown" never locks anything (hi529 2026-11-14, just let into MEC, was
  // sent to Retina by Play while the answer was on its way).
  if (here?.cellTasks && here.section !== 'viewonly' && (canClaimOn(here) || datasetAccess(here.caveDataset) === 'unknown')) return here;
  const retina = RETINA();
  if (canClaimOn(retina)) return retina;
  return SANDBOX();
}

/** Hear from CAVE (at most 4 s each) before Play picks the dataset, and ask
 *  again when the cell dataset on screen is not editable by what this page
 *  heard: access may have been granted since (an MEC invite). */
export async function settleAccess() {
  const wait = (p: Promise<void>) => Promise.race([p, new Promise<void>(r => setTimeout(r, 4000))]);
  await wait(loadDatasetPermissions());
  const here = datasetHere();
  if (here?.cellTasks && here.section !== 'viewonly' && !canClaimOn(here)) await wait(refreshDatasetPermissions());
}

/** "Bipolar cells on Retina", "cells in the Sandbox", for the choice card. */
export function mappingWhere(): string {
  const ds = mappingDataset();
  if (!ds) return '';
  if (ds.id === 'pinky_sandbox') return 'Practice cells, scored for accuracy'; // not "Training Sim cells" under the Training Sim title (Ames 2026-12-15)
  if (ds.id === 'stroeh_mouse_retina') return 'Bipolar cells on Retina';
  return `Cells on ${ds.shortLabel || ds.label}`;
}

/**
 * Start playing a kind: remember it, then go to the dataset it is played on
 * and open the Cell Library there, which takes the task. A switch that
 * reloads the page carries the note across.
 */
export async function startPlay(k: PlayKind, on?: DatasetEntry, justOpen = false): Promise<boolean> {
  play.choosing = false;
  // Quest 1 is retired: Play always plays Cilia Quest 2.
  if (k === 'quests' && QUEST_1_RETIRED && questPicked.key !== QUEST_V2) pickQuest(QUEST_V2);
  if (!on && k === 'cells') await settleAccess();
  const onRetina = k === 'quests' || k === 'fragments';
  const target = on ?? (onRetina ? RETINA() : mappingDataset());
  if (!target) return false;
  // Just after a page load access is not known yet: wait for it, or Start
  // playing did nothing at all (Kim Fenley, report 702).
  if (onRetina && !canQuest()) await settleAccess();
  if (onRetina && !canQuest()) return false;
  if (k === 'fragments' && !retinaHub()) return false;
  // Tutorials still to do come first (Ames 2026-11-12): Play carries on the training.
  if (!justOpen) {
    const t = await trainingLeft();
    if (t != null) { openTraining(t); return true; }
  }
  if (!justOpen) { keepKind(k); setOn(k); }
  askEnter(k);
  const tab = k === 'quests' ? 'quests' : k === 'fragments' ? 'orphans' : 'available';
  const here = datasetHere();
  // The Tutorial's training copy says Sandbox but is not it: Play loads the
  // Sandbox itself, or the Training Sim cell went into the Tutorial's layer.
  const already = here && !onTrainingCopy() && (here.id === target.id || (onRetina && isQuestDataset(here)));
  if (already) {
    document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab, play: k } }));
    return true;
  }
  // As the dataset switcher does: close the library (it belongs to the
  // dataset being left), play "Now entering", and leave word for the next
  // page to open the library on this tab.
  try { sessionStorage.setItem('nge_cl_after_switch', JSON.stringify({ tab, reqId: null, at: Date.now() })); } catch { /* */ }
  skipNextViewRestoreOffer();
  document.dispatchEvent(new CustomEvent('nge:close-cell-library'));
  startDatasetTransition(target);
  await new Promise(r => setTimeout(r, 60));
  let leaving = false;
  const onLeave = () => { leaving = true; };
  window.addEventListener('beforeunload', onLeave);
  const ok = await switchToDataset(target);
  await new Promise(r => setTimeout(r, 1200));
  window.removeEventListener('beforeunload', onLeave);
  if (leaving) return true;
  try { sessionStorage.removeItem('nge_cl_after_switch'); } catch { /* */ }
  if (!ok) { skipNextViewRestoreOffer(false); setOn(null); return false; }
  await transitionDone();
  document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab, play: k } }));
  return true;
}

/** "Open active cell" on a dataset card: go there and open your cell, as
 *  Play does, without playing (Ames 2026-11-12). */
export function openMyCell(ds: DatasetEntry): Promise<boolean> { return startPlay('cells', ds, true); }

/** The name of mapping on a dataset: "BC Challenge", "Training Sim", "MEC mapping". */
export function mappingName(ds: DatasetEntry | undefined): string {
  if (ds?.id === 'stroeh_mouse_retina') return 'BC Challenge';
  if (ds?.id === 'pinky_sandbox') return 'Training Sim';
  return ds ? `${ds.shortLabel || ds.label} mapping` : 'Mapping';
}
function labelFor(k: PlayKind | null): string {
  if (k === 'quests') return questPicked.key === QUEST_V2 ? QUEST_V2_TITLE : QUEST_TITLE;
  if (k === 'fragments') return (fragmentFocus.group === 'gliadec' ? gliaStageTitle() : focusTitleOf(fragmentFocus.group)) || 'Lost Fragments';
  return mappingName(mappingDataset());
}
/** What is being played, for the top bar: "BC Challenge", "Cilia Quest". */
export function playLabel(): string {
  const base = labelFor(play.on);
  // Playing a set: "BC Challenge · 4 of 10".
  return play.on === 'cells' && playSets.on && playSets.total ? `${base} · ${playSets.done} of ${playSets.total}` : base;
}

/** What the Play button would start, for its label: the kind last chosen
 *  where it can be played, else mapping here. Empty when Play would open the
 *  menu instead (Retina, nothing chosen yet). */
export function nextPlayLabel(): string {
  if (!offersChoice()) return mappingName(mappingDataset());
  const k = savedKind();
  if (k && canQuest() && (k !== 'fragments' || retinaHub())) return labelFor(k);
  if (k === 'cells' && !retinaHub()) return labelFor('cells');
  return '';
}

/** The Play menu (the choice card), from the small arrows beside the Play
 *  button and the top bar's pill: on every dataset, and it starts nothing. */
export function openPlayMenu() { play.choosing = true; }
/** Is the dataset on screen the one with the quests (Retina)? */
export function onQuestDataset(): boolean { return isQuestDataset(datasetHere()); }

/** Everything Play can start. The two Cilia Quests share the quests loop and
 *  B/K Dendrites the Lost Fragments one; which is the pick each keeps. */
export type PlayMode = PlayKind | 'quests2' | 'bk' | 'rogue' | 'gliadec' | 'gliasplit' | 'gliarecheck';
export function startMode(m: PlayMode, on?: DatasetEntry): Promise<boolean> {
  if (m === 'quests' || m === 'quests2') pickQuest(m === 'quests2' || QUEST_1_RETIRED ? QUEST_V2 : 'retina_cilia');
  // Glia Quest's two stages are two cards and one tab (Ames 2026-12-20: "Where should I see Glia stage 2?").
  if (m === 'gliadec' || m === 'gliasplit' || m === 'gliarecheck') { setGliaStage(m === 'gliasplit' ? 2 : m === 'gliarecheck' ? 3 : 1); setFragmentFocus('gliadec'); }
  else if (m === 'bk' || m === 'rogue' || m === 'fragments') setFragmentFocus(m === 'fragments' ? '' : m);
  return startPlay(m === 'quests2' ? 'quests' : m === 'bk' || m === 'rogue' || m === 'gliadec' || m === 'gliasplit' || m === 'gliarecheck' ? 'fragments' : m, on);
}

/** The datasets with cells to map, for the Play menu's "On other datasets"
 *  rows: where the player may play, and why not where they may not. */
export interface PlaySpot { ds: DatasetEntry; name: string; here: boolean; ok: boolean; view: boolean; why: string }
export function playSpots(): PlaySpot[] {
  const here = datasetHere();
  const out: PlaySpot[] = [];
  for (const ds of DATASETS) {
    if (!ds.cellTasks || ds.section === 'viewonly') continue;
    const sandbox = ds.section === 'sandbox';
    const a = datasetAccess(ds.caveDataset);
    const ok = sandbox || canClaimOn(ds);
    out.push({
      ds, name: mappingName(ds), here: !!here && here.id === ds.id, ok,
      view: sandbox || ok || a === 'view',
      why: ok ? '' : ds.id === 'stroeh_mouse_retina' ? 'Unlocks with edit access on Retina'
        : ds.level && ds.level > 1 ? `Level ${ds.level}: opens after Retina` : 'Unlocks with edit access',
    });
  }
  // The Sandbox last (Ames 2026-12-14: "Put MEC above sandbox. Players with
  // retina access are probably not going to want to go into the sandbox much").
  out.sort((a, b) => Number(a.ds.section === 'sandbox') - Number(b.ds.section === 'sandbox'));
  return out;
}

/** Does the player hold a claimed cell on this dataset? One small read. */
export async function hasClaimOn(ds: DatasetEntry): Promise<boolean> {
  try {
    const b = useProofreadingBackendStore();
    if (!b.userId) return false;
    const key = canonicalDataset(segLayerName(ds));
    return (await b.loadMyActiveClaims()).some((t: { dataset: string }) => canonicalDataset(t.dataset) === key);
  } catch { return false; }
}

/** "View dataset": go there without playing or claiming anything. Play
 *  stops; the cell in hand stays the player's. A player with a cell claimed
 *  there lands on it (Ames 2026-12-14: "Doesn't jump to the dataset load my
 *  active cell?"), so there is no separate Open active cell. */
export async function viewDataset(ds: DatasetEntry): Promise<boolean> {
  play.choosing = false;
  if (play.on) stopPlay();
  if (await hasClaimOn(ds)) return openMyCell(ds);
  if (datasetHere()?.id === ds.id) return true;
  document.dispatchEvent(new CustomEvent('nge:close-cell-library'));
  startDatasetTransition(ds);
  await new Promise(r => setTimeout(r, 60));
  return switchToDataset(ds);
}

/** The choice between mapping and Cilia Quest is only ever offered on Retina,
 *  where the quests are, to a player who may do them. On any other dataset
 *  (the Sandbox, MEC) Play just starts mapping there (Ames 2026-11-12: "if I'm
 *  in the sandbox ... it should just start me playing in the sandbox"). */
export function offersChoice(): boolean {
  return isQuestDataset(datasetHere()) && (canQuest() || (retinaHub() && canViewRetina()));
}

/** The Play button: straight in with the kind last chosen, else the card. */
export function pressPlay(): Promise<boolean> | null {
  // Just after a page load the player's access is not known yet: wait for it,
  // or Lost Fragments and Cilia Quest fell back to BC Challenge (Ames 2026-11-21).
  const was = savedKind();
  if (was && was !== 'cells' && !canQuest() && !accessSettled) {
    return settleAccess().then(() => { accessSettled = true; return pressPlay() ?? false; });
  }
  if (!offersChoice()) return startPlay('cells');
  const k = savedKind();
  // A view only player in the hub sees the card: Glia Quest is theirs to play.
  if (k && canQuest() && (k !== 'fragments' || retinaHub())) return startPlay(k);
  if (k === 'cells' && !retinaHub()) return startPlay(k);
  play.choosing = true;
  return null;
}
/** Open the choice card to change the kind; off Retina, just play here. */
let accessSettled = false;
export function choosePlay() { play.choosing = true; }

// ── Play in sets (Annkri in chat 2026-12-18) ────────────────────────────────
// "getting my list of 10 cells finished is a kind of reward instead of just
// working on an endless list". With sets on, Play claims a set of cells at
// once (10, or the dataset's claim limit when that is lower: 8 on MEC), takes
// the player through them, and after the last Complete stops and celebrates
// instead of claiming the next cell. "Claim the next set" starts another.
// Off (the default), Play claims one cell after another as before. Mapping
// only: quests and Lost Fragments keep their own loops, and the Sandbox's
// Training Sim stays one cell at a time.
export const SET_SIZE = 10;
const SETS_KEY = 'nge-play-sets';
const SET_KEY = 'nge_play_set_v1';
/** The set being played on a dataset: its claims, and the ones completed. */
export interface PlaySet { ds: string; ids: number[]; done: number[]; at: number }

export const playSets = reactive({
  /** Sets on: the player's choice, kept in this browser. */
  on: (() => { try { return localStorage.getItem(SETS_KEY) === '1'; } catch { return false; } })(),
  /** The set in hand, as the Cell Library counts it, for the top bar's pill. */
  done: 0,
  total: 0,
});
export function setPlaySets(on: boolean) {
  playSets.on = on;
  try { if (on) localStorage.setItem(SETS_KEY, '1'); else localStorage.removeItem(SETS_KEY); } catch { /* private window */ }
}
/** Do sets apply to this dataset? Mapping off the Sandbox. */
export function setsApply(ds: DatasetEntry | undefined): boolean { return !!ds && ds.section !== 'sandbox'; }
function readSets(): Record<string, PlaySet> {
  try { const v = JSON.parse(localStorage.getItem(SET_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
/** The set kept for a dataset (canonical name), or null. */
export function loadPlaySet(ds: string): PlaySet | null {
  const s = readSets()[ds];
  return s && Array.isArray(s.ids) && Array.isArray(s.done) ? s : null;
}
export function savePlaySet(s: PlaySet | null, ds: string) {
  const all = readSets();
  if (s) all[ds] = s; else delete all[ds];
  try { localStorage.setItem(SET_KEY, JSON.stringify(all)); } catch { /* private window */ }
}
