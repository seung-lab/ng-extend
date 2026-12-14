<script setup lang="ts">
/**
 * AnnotationQuestsTab.vue
 * The Quests tab of the Cell Library (Ames 2026-10-12): annotating a cell as
 * a quest, apart from completing it. Retina first: find and mark every
 * cilium on a starburst amacrine cell. The lab's Cilia sheet is the record,
 * read and written only by the server (src/annotation_quests.ts). A player
 * takes a cell (their name goes on its row), opens its start view, marks the
 * cilia with annotation points, and submits: the sheet's own status choices,
 * split or merged, a note, and a share link of the view as it is.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { play, startPlay, choosePlay } from '../util/play';
import { useProofreadingBackendStore } from '../store';
import { onTextEditAsked } from '../text_edit_links';
import { QUEST_TITLE, QUEST_LEAD, QUEST_KEY, QUEST_V2, QUEST_V2_TITLE, QUEST_V2_LEAD, workId, activeWorkId, checksFor, checksProblem, placeConfirmed, ownMarks, type QuestKey, QUEST_GUIDE_URL, QUEST_VIDEO_URL, QUEST_STATUSES, QUEST_SPLIT_MERGED, QUEST_CLAIM_LIMIT, listQuests, claimQuest, releaseQuest, submitQuest, annotationCountInView, dressQuestLayers, layerSnapshot, nameKey, cellTypeForPlayers, type QuestRow, type QuestCounts } from '../annotation_quests';
import { questNickname } from '../util/quest_nickname';
import { StatusMessage } from 'neuroglancer/status';
import { openStartLink } from '../util/start_link';
import CrosshairHelp from './CrosshairHelp.vue';
import CentrioleCheck from './CentrioleCheck.vue';
import SplitMergedHelp from './SplitMergedHelp.vue';
import { canSwapCentrioles, hasCentrioleLayers, swapCentrioles } from '../annotation_quests';
import { questWork, setActiveQuest, markQuestOnScreen, questOnScreen, saveQuestWork, loadQuestWork, readSavedQuestWork, markQuestWorkClean } from '../annotation_quests';
import { snapshotDisplay, restoreDisplayAfterLoad, keepDisplayEnabled } from '../util/keep_display';
import { mintShortStateLink } from '../util/state_link';
import { runPanelLap } from '../util/holo_trace';
import { QUEST_STATUS_GUIDE, openQuestExamples } from '../annotation_quest_examples';
import EditableText from './EditableText.vue';
import QuestInstructions from './QuestInstructions.vue';
import CentrioleDifference from './CentrioleDifference.vue';
import imgQuest2 from '../images/cilia-quest2-annotated.jpg';
import { sendWaitingReviews, isQuestReview, reviewSegment, reviewLinkIn, replyToReview } from '../quest_review';
import { startCiliaTutorial } from '../tutorial-cilia';
import { supabase } from '../supabase';
import { currentSegLayer } from '../datasets';
import { Uint64 } from 'neuroglancer/util/uint64';
import { cellAtCrosshair } from '../util/crosshair_cell';
import { ancestorAmong } from '../widgets/pcg_service';

const backend = useProofreadingBackendStore();

/** Admins: the reviews marked "Send Review" go out now (src/quest_review.ts). */
const sendingReviews = ref(false);
async function sendReviews() {
  sendingReviews.value = true; error.value = ''; message.value = '';
  try {
    const out = await sendWaitingReviews(props.quest);
    const sent = out.results.filter(r => r.sent);
    const left = out.results.filter(r => !r.sent).map(r => `${r.index || 'row ' + r.row} (${r.why})`);
    message.value = !out.checked ? 'No reviews are marked Send Review.'
      : `Sent ${sent.length} of ${out.checked}${sent.length ? ': ' + sent.map(r => r.index || 'row ' + r.row).join(', ') : ''}.${left.length ? ' Not sent: ' + left.join('; ') + '.' : ''}`;
  } catch (e: any) {
    error.value = e?.message || 'The reviews could not be sent.';
  } finally {
    sendingReviews.value = false;
  }
}
const rows = ref<QuestRow[]>([]);
/** The tab's counts from the server, or null when it sent every row (an older server). */
const counts = ref<QuestCounts | null>(null);
const loading = ref(false);
const error = ref('');
/** Segment ID of the row being written, or ''. */
const busy = ref('');
/** Segment ID whose submit form is open, or ''. */
const open = ref('');
const form = ref({ status: '', splitMerged: '', notes: '' });
const points = ref(0);
const message = ref('');
/** The name the sheet carries for this player, from the server. */
const you = ref('');
/** The row last clicked, opened or jumped to (Ames 2026-10-13: "I have no
 *  idea what cell I'm on"). */
const current = ref('');
/** The Cell Library's slim bar (toknow, report 288): only the quest cell you
 *  are on (the active one, else the one you last opened, else your first). */
const props = withDefaults(defineProps<{ slim?: boolean; playEnter?: number; quest?: QuestKey }>(), { quest: 'retina_cilia' });
/** Cilia Quest 2: the model's centrioles are checked too (Ames 2026-12-01). */
const isV2 = computed(() => props.quest === QUEST_V2);
const title = computed(() => isV2.value ? QUEST_V2_TITLE : QUEST_TITLE);
const lead = computed(() => isV2.value ? QUEST_V2_LEAD : QUEST_LEAD);
const textKey = (part: string) => `quest.${props.quest}.${part}`;
/** This quest's name for a cell: the two quests can hold the same one. */
const wid = (r: QuestRow) => workId(r.segmentId, props.quest);

const myKeys = computed(() => new Set([you.value, backend.userName, backend.username].map(nameKey).filter(Boolean)));
const isMine = (r: QuestRow) => !!r.annotator && myKeys.value.has(nameKey(r.annotator));
const isDone = (r: QuestRow) => !!r.status;
const mine = computed(() => rows.value.filter(r => isMine(r) && !isDone(r)));
const mineShown = computed(() => {
  if (!props.slim) return mine.value;
  const pick = mine.value.find(isActive) ?? mine.value.find(r => r.segmentId === current.value) ?? mine.value[0];
  return pick ? [pick] : [];
});
/** When to use the status chosen, in the lab's words (its reference sheet). */
const statusHint = computed(() => QUEST_STATUS_GUIDE[form.value.status] || '');
/** At the limit of cells held at once: Claim waits for a Submit or a Release. */
const atLimit = computed(() => mine.value.length >= QUEST_CLAIM_LIMIT);
/** Cells this player has completed (Ames 2026-10-13: "a count of how many I
 *  have completed"), from the sheet rows that carry their name and a status. */
// A cell a reviewer sent back counts again once the player sends their
// update (Celia 2026-11-06), as on the leaderboard and profile.
const mineDone = computed(() => rows.value.filter(r => isMine(r) && isDone(r) && !r.held).length);
const mineHeld = computed(() => rows.value.filter(r => isMine(r) && isDone(r) && r.held).length);
// A player's first quests go to the lab's reviewers (the server marks them
// "New Player", functions/sheet-policy.js NEW_PLAYER_QUESTS), and it is said
// plainly (Ames 2026-12-08: "something that clearly states that your first 10
// quests are sent for expert review and you'll get a note with feedback and
// tips").
const FIRST_QUESTS = 10;
const sentSoFar = computed(() => mineDone.value + mineHeld.value);
const firstTen = computed(() => hasCells.value && sentSoFar.value < FIRST_QUESTS);
// Needs your update (toknow #483, 2026-11-12: "Players can open and update
// annotations more conveniently than open cell from the notification msg"):
// the cells a reviewer sent back sit in their own group at the top, with the
// review, the reviewer's view and the update form right there. The same reply
// as the notification's (src/quest_review.ts).
const needsUpdate = computed(() => rows.value.filter(r => isMine(r) && isDone(r) && r.held));
/** The newest review notification for this cell, if it has reached the bell. */
function reviewNote(r: QuestRow): any {
  const mine = (backend.notifications as any[]).filter(n => isQuestReview(n) && n.target_id === backend.userId && reviewSegment(n.body) === r.segmentId);
  return mine.sort((a, b) => String(b.send_at).localeCompare(String(a.send_at)))[0] || null;
}
function readReview(r: QuestRow) {
  const n = reviewNote(r);
  if (n) document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: { id: n.id } }));
}
function openReviewerView(r: QuestRow) {
  const link = reviewLinkIn(reviewNote(r)?.body);
  current.value = r.segmentId;
  if (link && !openStartLink(link)) window.open(link, '_blank', 'noopener');
}
const updating = ref('');
const upLink = ref('');
const upNotes = ref('');
const upSending = ref(false);
const upError = ref('');
const upLinkOk = computed(() => !upLink.value.trim() || /^https:\/\/[^\s"'<>]+$/i.test(upLink.value.trim()));
function startUpdate(r: QuestRow) {
  updating.value = updating.value === r.segmentId ? '' : r.segmentId;
  upLink.value = ''; upNotes.value = ''; upError.value = '';
}
async function upUseMyView() {
  upError.value = '';
  const link = await Promise.race([mintShortStateLink().catch(() => null), new Promise<null>(res => setTimeout(() => res(null), 8000))]);
  if (link) upLink.value = link;
  else upError.value = 'A link to your view could not be made. Use Share in the top bar and paste the link here.';
}
async function sendUpdate(r: QuestRow) {
  if (upSending.value || !upLinkOk.value || !(upLink.value.trim() || upNotes.value.trim())) return;
  upSending.value = true; upError.value = ''; message.value = '';
  try {
    await replyToReview(r.segmentId, upLink.value.trim(), upNotes.value.trim());
    updating.value = '';
    message.value = `Your update on ${label(r)} went to the reviewer. It counts again now.`;
    await load();
  } catch (e: any) { upError.value = `Your update was not sent: ${e?.message ?? 'please try again'}`; }
  finally { upSending.value = false; }
}
const available = computed(() => rows.value.filter(r => !r.annotator && !r.status));
/** No cell left to give (Ames 2026-12-02: "when players select it says ~ all
 *  have been completed. More coming soon!"). "Completed" only when every cell
 *  is; while some are still in other players' hands it says so. */
const noneLeft = computed(() => hasCells.value && !loading.value && !available.value.length && openCount.value === 0);
const noneLeftLine = computed(() => takenCount.value === 0 && !mine.value.length
  ? `All ${counts.value?.total ?? rows.value.length} ${title.value} cells have been completed. More coming soon!`
  : `All ${title.value} cells are claimed or completed. More coming soon!`);
/** Open cells listed: the first ones, as the server sends them (Ames 2026-11-20). */
const OPEN_SHOWN = 50;
const availableShown = computed(() => available.value.slice(0, OPEN_SHOWN));
// Other players' cells are counted, not listed: the server no longer sends
// their rows. An older server sends them; they are counted the same way.
const openCount = computed(() => counts.value?.open ?? available.value.length);
const takenCount = computed(() => counts.value?.taken ?? rows.value.filter(r => !!r.annotator && !isMine(r) && !isDone(r)).length);
const doneByOthers = computed(() => counts.value?.done ?? rows.value.filter(r => isDone(r) && !isMine(r)).length);
// Newest first (toknow, report 623): by the sheet's date, and among the same
// date (or none that reads) the one further down the sheet, submitted later.
const done = computed(() => rows.value
  .map((r, i) => ({ r, i, t: Date.parse(r.date) }))
  .filter(({ r }) => isDone(r) && isMine(r) && !r.held)
  .sort((a, b) => ((Number.isFinite(b.t) ? b.t : 0) - (Number.isFinite(a.t) ? a.t : 0)) || b.i - a.i)
  .map(({ r }) => r));
/** The sheet has cells, though none of them may be in the list. */
const hasCells = computed(() => rows.value.length > 0 || (counts.value?.total ?? 0) > 0);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const r = await listQuests(props.quest); rows.value = r.rows; counts.value = r.counts; if (r.you) you.value = r.you;
    void readSavedQuestWork();
    // Submitted or released somewhere else: it is no longer the one being worked on.
    const a = questWork.active;
    if (a && (a.quest ?? QUEST_KEY) === props.quest && rows.value.length && !mine.value.some(m => m.segmentId === a.segmentId)) setActiveQuest(null);
  }
  catch (e: any) { error.value = e?.message || String(e); }
  finally { loading.value = false; }
  void playNow();
}
onMounted(() => { if (backend.userId) void load().then(() => { focusActive(); return maybePlayTraining(); }); });
/** Opened to submit (wolfryder101, report 630): the list opens at the cell
 *  you are working on, scrolled to it and lit for a moment, not at its top. */
const found = ref('');
let foundTimer: ReturnType<typeof setTimeout> | undefined;
function focusActive() {
  if (props.slim) return;
  const r = mine.value.find(isActive);
  if (!r) return;
  current.value = r.segmentId;
  void nextTick(() => {
    const el = document.querySelector<HTMLElement>(`.nge-aq-row[data-seg="${r.segmentId}"]`);
    if (!el) return;
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { el.scrollIntoView(); }
    found.value = r.segmentId;
    clearTimeout(foundTimer);
    foundTimer = setTimeout(() => { found.value = ''; }, 1800);
  });
}
// The full view again, from the slim bar: to the cell you are on.
watch(() => props.slim, s => { if (!s) focusActive(); });
// Asked for Quests while the library is already open on it.
const onLibraryAsked = (e: Event) => { if ((e as CustomEvent).detail?.tab === 'quests' && !loading.value) setTimeout(focusActive, 50); };
onMounted(() => document.addEventListener('nge:open-cell-library', onLibraryAsked));
onUnmounted(() => { document.removeEventListener('nge:open-cell-library', onLibraryAsked); clearTimeout(foundTimer); });
/** The first time a new player opens Cilia Quests, Cilia Quest Training
 *  plays by itself (Ames 2026-11-10). Only for a player with no quest held
 *  or done and no finished training, and once per browser. */
const TRAINING_KEY = 'nge-cilia-training-autoplayed';
async function maybePlayTraining() {
  if (props.slim || error.value || isV2.value) return;
  try { if (localStorage.getItem(TRAINING_KEY) === '1') return; } catch { return; }
  if (mine.value.length || mineDone.value || mineHeld.value) return;
  try {
    const { data } = await supabase.from('tutorial_completions')
      .select('tutorial').eq('user_id', backend.userId).eq('tutorial', 14).limit(1);
    if (data?.length) return;
  } catch { /* play it: the record could not be read */ }
  try { localStorage.setItem(TRAINING_KEY, '1'); } catch { return; }
  startTutorial();
}

// ── Play (util/play.ts) ─────────────────────────────────────────────────────
// Asked to play: once the sheet is read, open the quest cell you hold, or
// claim the next open one. Skipped cells go back to the list for others, and
// are not handed straight back to you.
let playWanted = false;
/** What the two buttons mean, on hover; the (i) beside them opens SplitMergedHelp, with real pictures (tiikerikani, report 688: had to rerun the tutorial to check; Ames 2026-12-06: an (i) rather than a written line). */
const showSplitMerged = ref(false);
const showDiff = ref(false);
const SPLIT_MERGED_HINT: Record<string, string> = { Split: 'Split: part of the cilium is cut off into another segment', Merged: 'Merged: the cilium is joined to something that is not this cell', Neither: 'Neither: the cilium is whole and only this cell' };
/** Split or Merged is asked only when there is a cilium, and then one must be picked; Neither goes to the sheet as an
 *  empty cell, as before (Celia, report 750; toknow, report 754; Ames 2026-12-14: "Have Split/Merged options only
 *  appear if there is a cilium present. Require selection of Split/Merged before submit when cilium is present"). */
const SPLIT_MERGED_CHOICES = [...QUEST_SPLIT_MERGED, 'Neither'];
const hasCilium = computed(() => /^\s*cilium annotated/i.test(form.value.status));
const splitMergedMissing = computed(() => hasCilium.value && !form.value.splitMerged);
watch(() => form.value.status, () => { if (!hasCilium.value) form.value.splitMerged = ''; });
const skippedHere = new Set<string>();
watch(() => props.playEnter, n => { if (n) { playWanted = true; void playNow(); } }, { immediate: true });
const nextOpen = () => available.value.find(r => !skippedHere.has(r.segmentId));
async function playNow() {
  if (!playWanted || loading.value || !hasCells.value || busy.value) return;
  playWanted = false;
  findingCell.value = true;
  try { await playStep(); } finally { findingCell.value = false; }
}
/** Play is claiming or opening your cell: the slim bar says so, not "no cell
 *  of yours" (Ames 2026-12-04: "It showed no cells available for quite some time"). */
const findingCell = ref(false);
async function playStep() {
  const held = mine.value.find(isActive) ?? mine.value[0];
  if (held) { await openCell(held); message.value = `${label(held)} is open. Mark the cilium, then press Submit. The next cell will be waiting.`; landed('Your quest cell', held); return; }
  const r = nextOpen();
  if (r) { await take(r); if (mine.value.some(m => m.segmentId === r.segmentId)) landed('Your new quest cell', r); }
  else message.value = 'No quest cells are open right now. Try mapping instead.';
}
/** While Skip hands one cell back and takes the next, the bar says so. */
const skippingQuest = ref(false);
async function playSkip(which?: QuestRow) {
  if (busy.value || skippingQuest.value) return;
  skippingQuest.value = true;
  try {
    const r = which ?? mine.value.find(isActive) ?? mine.value[0];
    if (r) { skippedHere.add(r.segmentId); await letGo(r); }
    const rest = mine.value[0];
    if (rest) { await openCell(rest); landed('Your next quest cell', rest); return; }
    const next = nextOpen();
    if (next) { await take(next); if (mine.value.some(m => m.segmentId === next.segmentId)) landed('Your new quest cell', next); }
    else message.value = 'No more quest cells are open right now.';
  } finally { skippingQuest.value = false; }
}
/** The "Teleport complete" flash over the view (CellLibraryPanel shows it). */
function landed(title: string, r: QuestRow) {
  document.dispatchEvent(new CustomEvent('nge:play-landed', { detail: { title, cell: `${label(r)}, ${cellTypeForPlayers(r.cellType || r.cellClass) || r.index}` } }));
  // Saved as you arrive, so the bar never says "Not saved yet" (Ames 2026-11-12).
  setTimeout(() => {
    if (!questWork.savedAt[wid(r)] && questOnScreen(wid(r))) void saveQuestWork(wid(r));
  }, 5000);
}
const onPlaySkip = () => { void playSkip(); };
onMounted(() => document.addEventListener('nge:play-skip-quest', onPlaySkip));
onUnmounted(() => document.removeEventListener('nge:play-skip-quest', onPlaySkip));

/** The cell's nickname, the same for every player (Ames 2026-12-01). */
function label(r: QuestRow) { return questNickname(r.index || r.segmentId); }
/** A click on a cell's name or ID copies it (toknow, report 679). */
async function copyText(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); StatusMessage.showTemporaryMessage(`Copied ${what}: ${text}`, 2500); }
  catch { window.prompt(`Copy the ${what}:`, text); }
}
/** "H23 (F9011)": the cell's type, and its index in the sheet. Always shown
 *  under the nickname, never hidden by it (Ames 2026-12-01). */
function sheetName(r: QuestRow) {
  const kind = cellTypeForPlayers(r.cellType || r.cellClass), index = r.index || r.segmentId;
  return kind ? `Cell type: ${kind} (${index})` : index;
}
/** The quest's steps as the code has them (Celia, 2026-10-13). An admin can
 *  change them in the game (EditableText, key quest.retina_cilia.steps). The
 *  sentence on the centerline's keys is ours: the polyline tool is new here. */
const V2_STEPS: string[] = [
  // Shortened (Ames 2026-12-06: "shorten the instructions if possible").
  `Press <b>Start Playing</b> and Pyr gives you a cell, with the model's <b>Predicted centrioles</b> in light blue. New here? <a href="#" data-nge-action="tutorial">Try Cilia Quest Training</a> first.`,
  'Pyr flies you to each prediction. Choose <b>Basal body</b>, <b>Daughter</b>, <b>Unsure</b> or <b>Not a centriole</b>, or press <b>1</b> to <b>4</b>.',
  'The <b>basal body</b> is attached to the cilium. The <b>daughter centriole</b> is the other one, deeper in the cell. <a href="#" data-nge-action="difference">See both on a real example</a>.',
  'If the model missed one, mark it yourself in the Basal body or Daughter centriole layer.',
  `Trace the cilium in <b>Cilium centerline</b>: hold <b>Ctrl</b> and click along it, then press <b>Enter</b>. No cilium to see? <a href="#" data-nge-action="examples">Here's a reference</a>.`,
  'Press <b>Submit</b> and choose a cilium status. You can hold three cells at a time. <b>Release</b> sends one back.',
];
/** Cilia Quest 2's own picture (Ames 2026-12-06: the first quest's had no
 *  blue predictions in it). Real: cell F12041 of the first batch, the model's
 *  two predictions, the basal body and daughter centriole a player confirmed
 *  on them, and the cilium that player traced. */
const V2_IMAGE_ALT = 'A Cilia Quest 2 cell: two light blue predicted centrioles, one confirmed as the basal body and one as the daughter centriole, and the traced cilium';
const V2_LEGEND = [
  { name: 'Predicted centrioles', color: '#7ecaff' },
  { name: 'Basal body', color: '#f5d142' },
  { name: 'Daughter centriole', color: '#e06060' },
  { name: 'Cilium centerline', color: '#7CFFB2' },
];
const QUEST_STEPS: string[] = [
  '<b>Claim</b> a cell. Its view opens with three annotation layers: <b>Basal body, Daughter centriole, and Cilium centerline.</b>',
  `New to Cilia Quests? <a href="#" data-nge-action="tutorial">Try Cilia Quest Training</a>: it walks you through a real example and checks your marks. ` +
    `Use <a href="${QUEST_GUIDE_URL}" target="_blank" rel="noopener">this guide</a> to learn how to locate and annotate cilia.` +
    (QUEST_VIDEO_URL ? ` Check out this <a href="${QUEST_VIDEO_URL}" target="_blank" rel="noopener">training video</a> as well!` : ''),
  `Find the cilium, an appendage that projects from the cell's soma. Annotate its centerline, basal body, and daughter centriole in each of their respective layers. For the centerline, hold <b>Ctrl</b> and click along the cilium, then press <b>Enter</b>.`,
  `Some cells will not have a visible cilium. You may still be able to find their internal basal body and daughter centriole. <a href="#" data-nge-action="examples">Here's a reference</a> for a variety of cilia states you may encounter.`,
  'Press <b>Submit</b>, and choose a cilium status from the list. The lab will receive your view as a share link.',
  'You can hold three cells at a time. <b>Release</b> will send your cell back to the queue.',
];
/** The Instructions box's words: the first quest's are its own defaults. */
const helpProps = computed(() => isV2.value
  ? { lead: QUEST_V2_LEAD, steps: V2_STEPS, kicker: QUEST_V2_TITLE, title: 'How to do a Cilia Quest 2', leadKey: textKey('lead'), stepsKey: textKey('steps'), imageKey: textKey('image'), image: imgQuest2, imageAlt: V2_IMAGE_ALT, legend: V2_LEGEND }
  : { lead: QUEST_LEAD, steps: QUEST_STEPS });
function onQuestTextAction(name: string) {
  if (name === 'examples') void openQuestExamples();
  if (name === 'tutorial') { showHelp.value = false; startTutorial(); }
  // The basal body and the daughter centriole, on real EM (Ames 2026-12-06:
  // "a link to the interactive demo of the two kinds here"). One box at a
  // time: the Instructions come back when it closes.
  if (name === 'difference') { showHelp.value = false; showDiff.value = true; }
}
/** The Cilia Quest tutorial (src/tutorial-cilia.ts, Ames 2026-11-10). */
function startTutorial() {
  nudging.value = false;
  markIntroSeen();
  // The library would sit over the tutorial's boxes; it opens again at the end.
  document.dispatchEvent(new CustomEvent('nge:close-cell-library'));
  startCiliaTutorial();
}
/** The Instructions box with the lab's steps (Ames 2026-10-13), in a box of
 *  its own with room for a picture since 2026-11-06 (QuestInstructions). */
const showHelp = ref(false);
// Open to edit, from Ames's note for an edit (src/text_edit_links.ts).
let stopTextEdit: (() => void) | null = null;
onMounted(() => { stopTextEdit = onTextEditAsked(key => { if (key === textKey('steps')) showHelp.value = true; }); });
onUnmounted(() => stopTextEdit?.());
/** The first time a player opens the tab, the Instructions button is lit
 *  once, a few seconds in, so it is not missed (Ames 2026-10-13). Once per
 *  browser: it plays one time and never loops. */
// The glow moved to the Tutorial button (2026-11-10), under a new key, so
// players who saw the Instructions glow see this one once too.
const INTRO_KEY = 'nge-cilia-tutorial-intro-seen';
const infoEl = ref<HTMLElement | null>(null);
const nudging = ref(false);
function introSeen(): boolean { try { return localStorage.getItem(INTRO_KEY) === '1'; } catch { return true; } }
function markIntroSeen() { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* a private window */ } }
function toggleHelp() {
  showHelp.value = !showHelp.value;
  nudging.value = false;
  markIntroSeen();
}
let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
let nudgeOffTimer: ReturnType<typeof setTimeout> | null = null;
onMounted(() => {
  if (introSeen()) return;
  nudgeTimer = setTimeout(() => {
    nudgeTimer = null;
    const el = infoEl.value;
    if (!el || showHelp.value) return;
    markIntroSeen();
    nudging.value = true;
    try { runPanelLap(el, 900); } catch { /* the light is decoration */ }
    nudgeOffTimer = setTimeout(() => { nudging.value = false; nudgeOffTimer = null; }, 2600);
  }, 3000);
});
onUnmounted(() => {
  if (nudgeTimer) clearTimeout(nudgeTimer);
  if (nudgeOffTimer) clearTimeout(nudgeOffTimer);
});
/** The quest you are working on (a player's report, 2026-10-14: "Can we have
 *  it indicate which quest is currently active"). */
const isActive = (r: QuestRow) => questWork.active?.segmentId === r.segmentId && (questWork.active.quest ?? QUEST_KEY) === props.quest;
/** Go to the cell's soma, with nothing else changed. */
function goToSoma(r: QuestRow) {
  try {
    const xyz = (r.soma.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (xyz.length === 3) (window as any)['viewer'].navigationState.position.value = Float32Array.from(xyz);
  } catch { /* the view stays where it is */ }
}
/** Open a quest cell to work on it (player report 2026-10-14: "If you lay
 *  down points and then reopen the Quest you are on it will remove your
 *  work"). The quest already on screen is not reloaded, only gone to. Another
 *  quest on screen is saved first. A cell with saved work opens on it; one
 *  without, on the lab's Start Link. */
async function openCell(r: QuestRow) {
  current.value = r.segmentId;
  error.value = '';
  doneOnScreen.value = '';
  if (isActive(r) && questOnScreen(wid(r))) {
    goToSoma(r);
    message.value = `You are on ${label(r)}. Your work is as you left it.`;
    return;
  }
  const was = questWork.active;
  if (was && activeWorkId(was) !== wid(r) && questOnScreen(activeWorkId(was))) {
    const ok = await saveQuestWork(activeWorkId(was));
    if (!ok && !window.confirm(`Your work on ${was.index ? questNickname(was.index) : 'your current quest'} could not be saved. Open ${label(r)} anyway? Anything not saved would be lost.`)) return;
  }
  questWork.opening = wid(r);
  try {
    let saved: any = null;
    try { saved = await loadQuestWork(wid(r)); } catch (e: any) { console.warn('[quests] could not read saved work:', e); }
    setActiveQuest({ segmentId: r.segmentId, index: r.index, label: label(r), quest: props.quest });
    markQuestOnScreen(wid(r));
    const before = layerSnapshot();
    if (saved) {
      const snap = keepDisplayEnabled() ? snapshotDisplay() : null;
      try { (window as any)['viewer'].state.restoreState(saved); }
      catch (e: any) { error.value = `Your saved work could not be opened: ${e?.message || e}`; return; }
      restoreDisplayAfterLoad(snap);
      message.value = `Your saved work on ${label(r)} is back.`;
    } else if (!openStartLink(r.startLink)) {
      error.value = 'This cell has no start link in the sheet.';
      return;
    }
    // Once the layers are in: the game's colours, plus the centerline layer.
    await dressQuestLayers(before);
    if (isV2.value) await putConfirmed(r);
    markQuestWorkClean();
  } finally {
    questWork.opening = '';
  }
}
/** Cilia Quest 2: the confirmed predictions, in their layers once they are in. */
async function putConfirmed(r: QuestRow) {
  for (let i = 0; i < 12 && isActive(r) && questOnScreen(wid(r)); i++) {
    if (placeConfirmed(r)) return;
    await new Promise(res => setTimeout(res, 250));
  }
}
/** Save now (the work is also saved as annotations are placed). */
async function saveNow(r: QuestRow) {
  error.value = '';
  if (!questOnScreen(wid(r))) { error.value = `${label(r)} is not on screen. Press Open first.`; return; }
  if (await saveQuestWork(wid(r))) message.value = `Your work on ${label(r)} is saved.`;
}
// Swap the Basal body and Daughter centriole marks (toknow's idea, report
// 622): shown once there is something in those layers to trade.
const swapReady = ref(false);
const swapShown = ref(false);
const swapNote = ref('');
let swapTimer: ReturnType<typeof setInterval> | undefined;
let swapNoteTimer: ReturnType<typeof setTimeout> | undefined;
// Shown once there is a mark to swap (Ames 2026-11-24: "only once you've
// labeled them, as you originally had it").
const swapLook = () => { swapShown.value = hasCentrioleLayers(); swapReady.value = canSwapCentrioles(); };
onMounted(() => { swapLook(); swapTimer = setInterval(swapLook, 1000); });
onUnmounted(() => { clearInterval(swapTimer); clearTimeout(swapNoteTimer); });
function swapBbDc() {
  const n = swapCentrioles();
  swapNote.value = n ? 'Swapped' : '';
  clearTimeout(swapNoteTimer);
  swapNoteTimer = setTimeout(() => { swapNote.value = ''; }, 1800);
}

/** "Saved: 2:02 pm", or what is happening to it. */
function savedLine(r: QuestRow): string {
  if (questWork.saving === wid(r)) return 'Saving your work…';
  if (isActive(r) && questWork.error) return questWork.error;
  const at = questWork.savedAt[wid(r)];
  if (at) {
    const d = new Date(at);
    const today = d.toDateString() === new Date().toDateString();
    // Shorter (Ames 2026-11-12): "Saved: 10:55 pm".
    return 'Saved: ' + (today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase() : d.toLocaleDateString([], { month: 'short', day: 'numeric' }));
  }
  return isActive(r) ? 'Not saved yet' : 'Yours to annotate';
}
/** Show only this cell and go to its soma (Ames 2026-10-13: "hide other
 *  segIDs in view and show only that one"). The layers stay as they are;
 *  every other segment in the view is hidden, whatever the jump preference. */
function showOnly(r: QuestRow) {
  error.value = '';
  if (!isActive(r)) void leaveQuestOnScreen();
  current.value = r.segmentId;
  try {
    const viewer: any = (window as any)['viewer'];
    const groupState = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value;
    if (!viewer || !groupState?.visibleSegments) { error.value = 'No segmentation layer is open.'; return; }
    const seg = Uint64.parseString(r.latest || r.segmentId);
    groupState.visibleSegments.clear();
    groupState.visibleSegments.add(seg);
    const xyz = (r.soma.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (xyz.length === 3) viewer.navigationState.position.value = Float32Array.from(xyz);
  } catch (e: any) { error.value = `Could not show this cell: ${e?.message || e}`; }
}
/** Another cell's view is about to replace the quest on screen (toknow,
 *  report 634: after View on a submitted cell, going back to the active
 *  cell only moved the crosshairs and left the other cell in 3D). The
 *  quest's work is saved as it is and the quest is marked off screen, so
 *  opening it again brings its whole view back. */
async function leaveQuestOnScreen() {
  const a = questWork.active;
  if (a && questOnScreen(activeWorkId(a))) await saveQuestWork(activeWorkId(a));
  markQuestOnScreen(null);
}
/** The submitted cell whose view is on screen, for Again. */
const doneOnScreen = ref('');
async function viewDone(r: QuestRow): Promise<boolean> {
  current.value = r.segmentId;
  await leaveQuestOnScreen();
  if (!openStartLink(r.link) && !openStartLink(r.startLink)) { error.value = 'This cell has no link to open.'; return false; }
  doneOnScreen.value = r.segmentId;
  return true;
}
/** Again on a submitted cell: its submitted view opens first, unless it is
 *  on screen already, so the fix, the check and the new share link are all
 *  on that cell (toknow, reports 625 and 634). */
async function again(r: QuestRow) {
  if (open.value === r.segmentId) { open.value = ''; return; }
  if (doneOnScreen.value !== r.segmentId) {
    if (!await viewDone(r)) return;
    startSubmit(r, true);
    check.value = { busy: true, ok: false, message: 'Opening your submitted view…' };
    await new Promise(res => setTimeout(res, 2500));
    if (open.value === r.segmentId) recount(r);
    return;
  }
  startSubmit(r);
}
async function take(r: QuestRow) {
  busy.value = r.segmentId; error.value = ''; message.value = '';
  current.value = r.segmentId;
  try {
    await claimQuest(r, props.quest);
    await openCell(r);
    message.value = `${label(r)} is yours. Mark what you find in its layers, then press Submit.`;
    await load();
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { busy.value = ''; }
}
/** How many more cells "Claim next" would take: up to the limit, as many as are open. */
const nextRoom = computed(() => Math.max(0, Math.min(QUEST_CLAIM_LIMIT - mine.value.length, available.value.length)));
/** Claim the next open cells in the sheet's order, up to the limit, in one
 *  press (toknow, report 213). A cell someone else took a moment ago is
 *  passed over for the one after it. The first one claimed opens. */
async function takeNext() {
  const want = nextRoom.value;
  if (want <= 0 || busy.value) return;
  busy.value = 'next'; error.value = ''; message.value = '';
  const got: QuestRow[] = [];
  let problem = '';
  try {
    for (const r of available.value.slice(0, want + 5)) {
      if (got.length >= want) break;
      try { await claimQuest(r, props.quest); got.push(r); }
      catch (e: any) { problem = e?.message || String(e); }
    }
    if (got.length) {
      current.value = got[0].segmentId;
      await openCell(got[0]);
      const names = got.map(r => label(r)).join(', ');
      message.value = got.length === 1
        ? `${names} is yours. Mark what you find in its layers, then press Submit.`
        : `${names} are yours. ${label(got[0])} is open. Mark what you find in its layers, then press Submit.`;
    } else error.value = problem || 'No cell could be claimed. Try again.';
    await load();
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { busy.value = ''; }
}
async function letGo(r: QuestRow) {
  busy.value = r.segmentId; error.value = ''; message.value = '';
  try {
    await releaseQuest(r, props.quest);
    if (open.value === r.segmentId) open.value = '';
    delete drafts[wid(r)];
    if (isActive(r)) { setActiveQuest(null); markQuestOnScreen(null); }
    message.value = `${label(r)} is open for someone else.`;
    await load();
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { busy.value = ''; }
}
/** The crosshairs must sit inside this cell, as Complete asks (Ames
 *  2026-10-13), so the share link opens on it. The sheet's ID may be older
 *  than the cell: an edited cell's current root is accepted when the sheet's
 *  ID is in its history. */
const check = ref<{ busy: boolean; ok: boolean; message: string; other?: boolean }>({ busy: false, ok: false, message: '' });
/** Crosshairs inside another segment are allowed with a reason in Notes
 *  (Jingkai_Li, report 415: the daughter centriole was in another segment,
 *  so the crosshairs on it never passed). Empty space still blocks (Ames
 *  2026-11-12, as the Cilia Quest blog says: the crosshairs go inside the
 *  cell; a basal body outside every segment gets the crosshairs in the cell
 *  nearby and a note). */
const explained = computed(() => !!check.value.other && !!form.value.notes.trim());
const canSubmit = computed(() => check.value.ok || explained.value);
/** The crosshairs' cell is the one shown in this cell's own view (its
 *  quest work, or its submitted view): an edit can give a cell an ID whose
 *  history the sheet's ID is not found in (toknow, report 625). */
function shownInOwnView(r: QuestRow, root: string): boolean {
  if (!questOnScreen(wid(r)) && doneOnScreen.value !== r.segmentId) return false;
  try {
    const shown = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    if (!shown) return false;
    for (const id of shown) if (String(id) === root) return true;
  } catch { /* not shown */ }
  return false;
}
async function runCheck(r: QuestRow) {
  check.value = { busy: true, ok: false, message: 'Checking the crosshairs…' };
  try {
    const at = await cellAtCrosshair();
    if (!at.root && at.supervoxel === '0') { check.value = { busy: false, ok: false, message: 'The crosshairs are on empty space. Place them inside the cell. If what you marked is outside the cell, put the crosshairs in the cell nearby and say so in Notes.' }; return; }
    if (!at.root) { check.value = { busy: false, ok: false, message: at.problem || 'Could not check the crosshairs.' }; return; }
    if (at.root === r.segmentId || at.root === r.latest) { check.value = { busy: false, ok: true, message: 'The crosshairs are inside this cell.' }; return; }
    const hit = await ancestorAmong(at.root, [r.segmentId]) || shownInOwnView(r, at.root);
    if (hit) { check.value = { busy: false, ok: true, message: `The crosshairs are inside this cell. It has been edited since the sheet was made, so its ID is now ${at.root}.` }; return; }
    check.value = { busy: false, ok: false, other: true, message: `The crosshairs are inside ${at.root}, not this cell. If that's on purpose, say why in Notes (for example, the daughter centriole is in another segment), then Submit.` };
  } catch (e: any) { check.value = { busy: false, ok: false, message: `Could not check the crosshairs: ${e?.message || e}` }; }
}
/** Slim bar: the row opens or folds the Submit form (Ames 2026-11-12). */
let slimDownAt: { x: number; y: number } | null = null;
function onSlimRowDown(e: MouseEvent) { slimDownAt = { x: e.screenX, y: e.screenY }; }
function onSlimRowClick(r: QuestRow, e: MouseEvent) {
  // The bar was dragged, not clicked (Ames 2026-12-01: "every time I move the
  // box, it's switching to collapsed versus expanded").
  if (slimDownAt && Math.hypot(e.screenX - slimDownAt.x, e.screenY - slimDownAt.y) > 4) return;
  if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
  if (open.value === r.segmentId) open.value = ''; else startSubmit(r);
}
/** What was chosen in a Submit form not sent yet, per cell: folding the form
 *  away keeps it (Ames 2026-12-01: "it's erasing my selection"). */
const drafts: Record<string, { status: string; splitMerged: string; notes: string }> = {};
function startSubmit(r: QuestRow, later = false) {
  open.value = r.segmentId;
  form.value = drafts[wid(r)] ??= { status: r.status || '', splitMerged: r.splitMerged || '', notes: r.notes || '' };
  points.value = annotationCountInView();
  if (!later) void runCheck(r);
}
function recount(r: QuestRow) { points.value = annotationCountInView(); void runCheck(r); }
async function send(r: QuestRow, e?: Event) {
  if (!form.value.status || busy.value || checkProblem(r)) return;
  // Where the confetti starts: the Complete button itself (Ames 2026-10-13).
  let origin: { x: number; y: number } | undefined;
  try { const b = (e?.currentTarget as HTMLElement | null)?.getBoundingClientRect(); if (b) origin = { x: b.left + b.width / 2, y: b.top + b.height / 2 }; } catch { /* no button */ }
  busy.value = r.segmentId; error.value = ''; message.value = '';
  // The confetti goes on the click itself (Ames 2026-10-13: it took too long
  // to appear); the card with the counts follows once the sheet has it.
  document.dispatchEvent(new CustomEvent('nge:quest-confetti', { detail: { origin } }));
  try {
    // The crosshairs may have moved since the check: check once more.
    await runCheck(r);
    if (!canSubmit.value) throw new Error(check.value.message);
    if (splitMergedMissing.value) throw new Error('Choose Split, Merged or Neither for the cilium.');
    // The work is kept with the cell too, should it be needed again.
    if (questOnScreen(wid(r))) await saveQuestWork(wid(r));
    // The share link is the view as it is now, with the annotation layers.
    const link = await mintShortStateLink();
    if (!link) throw new Error('A share link of this view could not be made. Sign in and try again.');
    const at = mine.value.findIndex(m => m.segmentId === r.segmentId);
    const afterThis = [...mine.value.slice(at + 1), ...mine.value.slice(0, Math.max(at, 0))];
    await submitQuest(r, { status: form.value.status, splitMerged: form.value.splitMerged === 'Neither' ? '' : form.value.splitMerged, link, notes: form.value.notes,
      ...(isV2.value ? { checks: checksFor(r), ...ownMarks(r) } : {}) }, props.quest);
    open.value = '';
    delete drafts[wid(r)];
    if (isActive(r)) { setActiveQuest(null); markQuestOnScreen(null); }
    message.value = `${label(r)} is submitted. Thank you.`;
    await load();
    // The celebration: a toast with the counts, and confetti (AchievementToast.vue).
    document.dispatchEvent(new CustomEvent('nge:quest-complete', { detail: { index: label(r), kind: sheetName(r), title: title.value, done: mineDone.value, total: await allQuests(), origin } }));
    // On to your next claimed cell (toknow, report 326), the one after this in
    // your list. With none left, the view stays where it is.
    const next = afterThis.find(x => mine.value.some(m => m.segmentId === x.segmentId));
    if (next) {
      message.value = `${label(r)} is submitted. Thank you. Opening ${label(next)}.`;
      try { await openCell(next); } catch (e) { console.warn('[quests] the next cell did not open:', e); }
    } else if (play.on === 'quests') {
      // Playing: the next open cell is claimed and opened (Ames 2026-11-09).
      const fresh = nextOpen();
      busy.value = '';
      if (fresh) { await take(fresh); message.value = `${label(r)} is submitted. Thank you. ${label(fresh)} is yours now.`; }
    }
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { busy.value = ''; }
}
/** Cilia Quest 2: what is left to answer about the predictions, or ''. */
const checkProblem = (r: QuestRow) => isV2.value ? checksProblem(r) : '';
/** The check panel: on the cell being worked on, and where Submit is open. */
const showCheck = (r: QuestRow) => isV2.value && (isActive(r) || open.value === r.segmentId);
/** An answer changed: its point goes in, or comes out, if this cell is on screen. */
function onChecked(r: QuestRow) {
  if ((isActive(r) && questOnScreen(wid(r))) || doneOnScreen.value === r.segmentId) { placeConfirmed(r); points.value = annotationCountInView(); }
}
/** "No cilium" in the check box: the Submit form opens with that status, or
 *  with none where the answers do not settle which (Ames 2026-12-02). */
function onCilium(r: QuestRow, status: string | null) {
  if (status === null) { if (open.value === r.segmentId && form.value.status.startsWith('No cilium')) form.value.status = ''; return; }
  if (open.value !== r.segmentId) startSubmit(r);
  // A traced cilium does not undo a status the player chose themselves.
  if (status === 'Cilium annotated') { if (!form.value.status || form.value.status.startsWith('No cilium')) form.value.status = status; }
  else if (status || form.value.status.startsWith('Cilium annotated')) form.value.status = status;
}
/** Every quest of this player's, as the leaderboard counts them, or 0 when it
 *  does not answer soon. */
async function allQuests(): Promise<number> {
  try {
    const { data } = await Promise.race([supabase.rpc('ew_quest_board', { p_quest: 'all' }), new Promise<any>(res => setTimeout(() => res({ data: null }), 2500))]);
    return ((data ?? []) as any[]).filter(x => myKeys.value.has(nameKey(x.name))).reduce((n, x) => n + (x.alltime | 0), 0);
  } catch { return 0; }
}
const noPoints = computed(() => points.value === 0 && form.value.status.startsWith('Cilium annotated'));
</script>

<template>
  <div class="nge-aq" :class="{ 'nge-aq--slim': slim }">
    <div v-if="!slim" class="nge-aq-head">
      <div class="nge-aq-titlerow">
        <div class="nge-aq-title">{{ title }}</div>
        <span class="nge-aq-titlebtns">
          <button ref="infoEl" class="nge-aq-info nge-aq-info--tut" :class="{ 'nge-aq-info--nudge': nudging }" @click="startTutorial" title="Cilia Quest Training: learn on an example cell, with your marks checked">
            <span class="nge-aq-info-i" aria-hidden="true">▶</span><span class="nge-aq-info-word">Training</span>
          </button>
          <button class="nge-aq-info" :class="{ 'nge-aq-info--open': showHelp }" @click="toggleHelp" :title="'How to do a ' + title">
            <span class="nge-aq-info-i" aria-hidden="true">i</span><span class="nge-aq-info-word">Instructions</span>
          </button>
        </span>
      </div>
      <EditableText :text-key="textKey('lead')" :original="lead" text-class="nge-aq-lead" @action="onQuestTextAction" />
      <QuestInstructions v-if="showHelp" v-bind="helpProps" @close="showHelp = false" @action="onQuestTextAction" />
      <div v-if="backend.userId" class="nge-aq-headrow">
        <button v-if="!play.on && available.length" class="nge-aq-play" @click="startPlay('quests')"
                title="Play: claims a quest cell for you and opens it. After Submit, the next one.">
          <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>Play here
        </button>
        <button class="nge-aq-btn nge-aq-refresh" :disabled="loading" @click="load" title="Read the quest sheet again">{{ loading ? 'Reading…' : 'Refresh' }}</button>
        <span v-if="hasCells" class="nge-aq-tally" title="Cells you have submitted on this quest">Submitted by you: <b>{{ mineDone }}</b></span>
        <span v-if="mineHeld" class="nge-aq-tally nge-aq-tally--held" title="A reviewer sent these back. Send your update from Needs your update below, and they count again.">Waiting on your update: <b>{{ mineHeld }}</b></span>
        <span v-if="hasCells" class="nge-aq-tally" :class="{ 'nge-aq-tally--full': atLimit }" :title="`You can hold ${QUEST_CLAIM_LIMIT} cells at a time`">Holding <b>{{ mine.length }}</b> of {{ QUEST_CLAIM_LIMIT }}</span>
        <button v-if="backend.showAdminUi" class="nge-aq-btn" :disabled="sendingReviews" @click="sendReviews"
                title="Admins: send every review marked Send Review in the sheet now. Pyr also does this at 8 am and 4 pm Eastern.">{{ sendingReviews ? 'Sending…' : 'Send waiting reviews now' }}</button>
      </div>
    </div>

    <div v-if="!backend.userId" class="nge-aq-empty">Sign in to take a quest.</div>
    <template v-else>
      <div v-if="error" class="nge-aq-error">{{ error }}</div>
      <div v-if="loading && !hasCells" class="nge-aq-empty">Reading the quest sheet…</div>
      <template v-else-if="hasCells">
        <div v-if="noneLeft && !slim" class="nge-aq-noneleft"><span aria-hidden="true">✦</span>{{ noneLeftLine }}</div>
        <div v-if="firstTen && !slim" class="nge-aq-review-note" data-nge-first-ten>
          <b>Your first {{ FIRST_QUESTS }} quests are sent for expert review.</b>
          You'll get a note with feedback and tips. Sent so far: <b>{{ sentSoFar }}</b> of {{ FIRST_QUESTS }}. You can do as many quests as you like: only your first {{ FIRST_QUESTS }} are reviewed.
        </div>
        <!-- Needs your update: cells a reviewer sent back (toknow #483) -->
        <template v-if="needsUpdate.length">
          <div class="nge-aq-section nge-aq-section--update">Needs your update <span class="nge-aq-count">{{ needsUpdate.length }}</span></div>
          <template v-for="r in needsUpdate" :key="r.segmentId">
            <div class="nge-aq-row nge-aq-row--mine nge-aq-row--update" :class="{ 'nge-aq-row--current': current === r.segmentId }">
              <div class="nge-aq-row-left">
                <span class="nge-aq-pip nge-aq-pip--update"></span>
                <div class="nge-aq-row-info">
                  <div class="nge-aq-row-name"><span class="nge-aq-copy" title="Click to copy the name" @click.stop="copyText(label(r), 'name')">{{ label(r) }}</span></div>
              <div class="nge-aq-row-meta nge-aq-sheetname" :title="`${sheetName(r)}, in the lab's sheet`">{{ sheetName(r) }}</div>
                  <div class="nge-aq-row-held">{{ reviewNote(r) ? 'A reviewer asked for an update.' : 'A review is on its way to your notifications.' }}</div>
                </div>
              </div>
              <div class="nge-aq-row-actions">
                <button class="nge-aq-btn nge-aq-btn--jump" @click="showOnly(r)" title="Show only this cell and go to its soma">↗</button>
                <button v-if="reviewNote(r)" class="nge-aq-btn" @click="readReview(r)" title="Read the reviewer's notes">Review</button>
                <button v-if="reviewLinkIn(reviewNote(r)?.body)" class="nge-aq-btn" @click="openReviewerView(r)" title="Open the view the reviewer sent, to fix your annotations in it">Reviewer's view</button>
                <button v-else class="nge-aq-btn" @click="viewDone(r)" title="Open your submitted view, to fix your annotations in it">Open</button>
                <button v-if="reviewNote(r)" class="nge-aq-btn nge-aq-btn--submit" :class="{ 'nge-aq-btn--submit-open': updating === r.segmentId }" @click="startUpdate(r)" title="Send the reviewer your updated view and notes">Send update</button>
              </div>
            </div>
            <div v-if="updating === r.segmentId" class="nge-aq-form">
              <div class="nge-aq-form-title">Your update on {{ label(r) }}</div>
              <div class="nge-aq-form-label">Link to your updated view</div>
              <div class="nge-aq-update-link">
                <input v-model="upLink" class="nge-aq-notes nge-aq-update-input" placeholder="https://…" @keydown.stop @keyup.stop @keypress.stop />
                <button class="nge-aq-btn" @click="upUseMyView" title="Use a share link of the view on screen now">Use my view</button>
              </div>
              <div v-if="!upLinkOk" class="nge-aq-form-msg nge-aq-form-msg--bad">The link must be a single https link.</div>
              <div class="nge-aq-form-label">Notes for the reviewer</div>
              <textarea v-model="upNotes" class="nge-aq-notes" rows="2" maxlength="1000" placeholder="What you changed" @keydown.stop @keyup.stop @keypress.stop></textarea>
              <div v-if="upError" class="nge-aq-form-msg nge-aq-form-msg--bad">{{ upError }}</div>
              <div class="nge-aq-form-actions">
                <button class="nge-aq-btn" @click="updating = ''">Cancel</button>
                <button class="nge-aq-btn nge-aq-btn--submit" :disabled="upSending || !upLinkOk || !(upLink.trim() || upNotes.trim())" @click="sendUpdate(r)">{{ upSending ? 'Sending…' : 'Send update' }}</button>
              </div>
            </div>
          </template>
        </template>
        <!-- Yours: taken, not yet submitted -->
        <div v-if="slim && !mineShown.length" class="nge-aq-empty nge-aq-empty--tight nge-aq-empty--slim">
          <template v-if="skippingQuest || findingCell || loading">Finding your next cell…</template>
          <!-- None left to give (Ames 2026-12-02: Skip "did not give me a new" one, and no way on). -->
          <template v-else-if="noneLeft">{{ noneLeftLine }} <button class="nge-aq-else" @click="choosePlay()">Play something else</button></template>
          <template v-else>No quest cell of yours yet. Open the full view to claim one.</template>
        </div>
        <template v-if="mineShown.length">
          <div v-if="!slim" class="nge-aq-section">Yours</div>
          <template v-for="r in mineShown" :key="r.segmentId">
            <div class="nge-aq-row nge-aq-row--mine" :data-seg="r.segmentId" :class="{ 'nge-aq-row--current': current === r.segmentId && !isActive(r), 'nge-aq-row--active': isActive(r), 'nge-aq-row--clickable': slim, 'nge-aq-row--found': found === r.segmentId }"
                 :title="slim ? (open === r.segmentId ? 'Click to fold the form away' : 'Click to submit this quest') : undefined"
                 @mousedown="slim && onSlimRowDown($event)" @click="slim && onSlimRowClick(r, $event)">
              <div class="nge-aq-row-left">
                <span v-if="!slim" class="nge-aq-pip nge-aq-pip--claimed"></span>
                <div class="nge-aq-row-info">
                  <div class="nge-aq-row-name" :title="slim ? `${sheetName(r)} in the lab's sheet. Cell ID ${r.segmentId}` : undefined"><span :class="{ 'nge-aq-copy': !slim }" :title="slim ? undefined : 'Click to copy the name'" @click="!slim && ($event.stopPropagation(), copyText(label(r), 'name'))">{{ label(r) }}</span><span v-if="isActive(r) && !slim" class="nge-aq-active-pill" title="The quest you are working on">Active</span></div>
                  <div class="nge-aq-row-meta nge-aq-sheetname" :title="`${sheetName(r)}, in the lab's sheet`">{{ sheetName(r) }}</div>
                  <!-- Slim view: the essentials on one line (toknow, report 387).
                       The cell ID is the name's tooltip; the save line sits with the buttons. -->
                  <div v-if="!slim" class="nge-aq-row-meta nge-aq-cellid">Cell <span class="nge-aq-copy" title="This quest's cell, as the segment list shows it. Click to copy the ID" @click.stop="copyText(r.segmentId, 'cell ID')">{{ r.segmentId }}</span></div>
                  <div v-if="!slim" class="nge-aq-row-meta nge-aq-saved" :class="{ 'nge-aq-saved--bad': isActive(r) && !!questWork.error && questWork.saving !== wid(r) }">
                    <span>{{ savedLine(r) }}</span>
                    <button v-if="isActive(r)" class="nge-aq-save" :disabled="questWork.saving === wid(r)" @click="saveNow(r)" title="Save your work on this quest now. It is also saved as you place annotations.">Save now</button>
                  </div>
                </div>
              </div>
              <!-- Cilia Quest 2's steps, each ticked as it is done, sit here on the slim bar (CentrioleCheck puts them in). -->
              <span v-if="slim && isV2" id="nge-cc-steps-slot" class="nge-aq-steps-slot"></span>
              <div class="nge-aq-row-actions">
                <!-- The instructions, on the slim bar too (Ames 2026-11-17: Play hid them). -->
                <button v-if="slim" class="nge-aq-info nge-aq-info--slim" :class="{ 'nge-aq-info--open': showHelp }" @click="toggleHelp" :title="'How to do a ' + title" aria-label="Instructions"><span class="nge-aq-info-i" aria-hidden="true">i</span></button>
                <span v-if="slim" class="nge-aq-saved nge-aq-saved--slim" :class="{ 'nge-aq-saved--bad': isActive(r) && !!questWork.error && questWork.saving !== wid(r) }" :title="savedLine(r)">
                  <span>{{ savedLine(r) }}</span>
                  <button v-if="isActive(r)" class="nge-aq-save" :disabled="questWork.saving === wid(r)" @click="saveNow(r)" title="Save your work on this quest now. It is also saved as you place annotations.">Save</button>
                </span>
                <button v-if="isActive(r) && swapReady && !isV2" class="nge-aq-btn nge-aq-btn--swap" @click.stop="swapBbDc"
                        title="Swap the Basal body and Daughter centriole marks" aria-label="Swap the Basal body and Daughter centriole marks">
                  <svg class="nge-aq-swap-icon" width="34" height="18" viewBox="0 0 34 18" aria-hidden="true">
                    <defs>
                      <radialGradient id="nge-swap-gold" cx="35%" cy="35%" r="70%"><stop offset="0" stop-color="#fff6c4"/><stop offset="0.45" stop-color="#f5d142"/><stop offset="1" stop-color="#c79a12"/></radialGradient>
                      <radialGradient id="nge-swap-red" cx="35%" cy="35%" r="70%"><stop offset="0" stop-color="#ffd0cc"/><stop offset="0.45" stop-color="#ec6a6a"/><stop offset="1" stop-color="#b23a3a"/></radialGradient>
                    </defs>
                    <path d="M10.5 5.2 C14 1.6 20 1.6 23.5 5.2" fill="none" stroke="#9fd8ff" stroke-width="1.3" stroke-linecap="round"/>
                    <path d="M24.6 6.4 L24.2 2.9 L21 4.4 Z" fill="#9fd8ff"/>
                    <path d="M23.5 12.8 C20 16.4 14 16.4 10.5 12.8" fill="none" stroke="#9fd8ff" stroke-width="1.3" stroke-linecap="round"/>
                    <path d="M9.4 11.6 L9.8 15.1 L13 13.6 Z" fill="#9fd8ff"/>
                    <circle cx="6" cy="9" r="4.6" fill="url(#nge-swap-gold)"/>
                    <circle cx="28" cy="9" r="4.6" fill="url(#nge-swap-red)"/>
                  </svg>
                  <span v-if="swapNote" class="nge-aq-swap-note">{{ swapNote }}</span>
                </button>
                <!-- Submit shows on the slim bar too (Kim_OZ 2026-11-12: players did not know the row opens it). -->
                <!-- One "go to it" button, Open (Ames 2026-11-10: "why is there a jump and an open button?"),
                     then Skip (or Release), then Submit last, in green. -->
                <button v-if="!(slim && isActive(r))" class="nge-aq-btn" @click="openCell(r)" :title="isActive(r) ? 'Go to this cell. Your work stays as it is.' : 'Open this cell with your saved work, or its start view'">Open</button>
                <button v-if="play.on !== 'quests'" class="nge-aq-btn nge-aq-btn--release" :disabled="busy === r.segmentId" @click="letGo(r)" title="Take your name off this cell">Release</button>
                <button v-else class="nge-aq-btn nge-aq-btn--skip" :disabled="!!busy || skippingQuest" @click="playSkip(r)" title="Not this one: it goes back on the list, and Pyr takes you to your next quest cell">Skip</button>
                <button class="nge-aq-btn nge-aq-btn--submit" :class="{ 'nge-aq-btn--submit-open': open === r.segmentId }" @click="open === r.segmentId ? (open = '') : startSubmit(r)" title="Submit this quest: your answer and a share link of this view go to the sheet">Submit</button>
              </div>
            </div>
            <CentrioleCheck v-if="showCheck(r)" :row="r" :slim="slim" :live="isActive(r) && questOnScreen(wid(r))" @changed="onChecked(r)" @cilium="onCilium(r, $event)" />
            <div v-if="open === r.segmentId" class="nge-aq-form">
              <div class="nge-aq-form-title">Submit {{ label(r) }}</div>
              <div class="nge-aq-form-label">Cilium status</div>
              <select v-model="form.status" class="nge-aq-select" :title="statusHint || 'Cilium status'" aria-label="Cilium status" @keydown.stop @keyup.stop @keypress.stop>
                <option value="" disabled>Choose one</option>
                <option v-for="s in QUEST_STATUSES" :key="s" :value="s">{{ s }}</option>
              </select>
              <div v-if="statusHint" class="nge-aq-status-hint">{{ statusHint }}</div>
              <template v-if="hasCilium">
                <div class="nge-aq-form-label">Cilium split or merged? <span :class="{ 'nge-aq-need': splitMergedMissing }">Choose one</span></div>
                <div class="nge-aq-pills">
                  <button v-for="s in SPLIT_MERGED_CHOICES" :key="s" class="nge-aq-pill" :class="{ 'nge-aq-pill--on': form.splitMerged === s }" @click="form.splitMerged = s" :title="SPLIT_MERGED_HINT[s]">{{ s }}</button>
                  <button class="nge-aq-pill-info" title="What do Split and Merged mean?" aria-label="What do Split and Merged mean?" @click="showSplitMerged = true">i</button>
                </div>
                <div class="nge-aq-status-hint">Split: part of the cilium is cut off into another segment. Merged: the cilium is joined to something that is not this cell. Neither: the cilium is whole and only this cell.</div>
              </template>
              <div class="nge-aq-form-label">Notes</div>
              <textarea v-model="form.notes" class="nge-aq-notes" rows="1" placeholder="Anything the reviewers should know" @keydown.stop @keyup.stop @keypress.stop></textarea>
              <div class="nge-aq-form-msg" :class="{ 'nge-aq-form-msg--bad': !canSubmit && !check.busy, 'nge-aq-form-msg--ok': canSubmit }">
                <span><span v-if="canSubmit && !check.busy" class="nge-aq-tick" aria-hidden="true">✓</span>{{ check.message }}<CrosshairHelp v-if="!canSubmit && !check.busy" /></span>
                <button class="nge-aq-recheck" :disabled="check.busy" @click="recount(r)" title="Check the crosshairs and count the annotation points again">Check again</button>
              </div>
              <div class="nge-aq-form-msg nge-aq-form-facts" :class="{ 'nge-aq-form-msg--bad': noPoints }">
                <span title="The share link is made from the view as it is when you submit">Share link: current view</span>
                <span>Annotation points: {{ points }}</span>
              </div>
              <div v-if="form.status && checkProblem(r)" class="nge-aq-form-msg nge-aq-form-todo">{{ checkProblem(r) }}</div>
              <div v-if="firstTen" class="nge-aq-form-msg nge-aq-review-line">Quest {{ sentSoFar + 1 }} of your first {{ FIRST_QUESTS }}: it goes to an expert for review, and you'll get a note with feedback and tips.</div>
              <div class="nge-aq-form-actions">
                <button class="nge-aq-btn" @click="open = ''">Not now</button>
                <button class="nge-aq-btn nge-aq-btn--send" :disabled="!form.status || splitMergedMissing || !canSubmit || !!checkProblem(r) || busy === r.segmentId" @click="send(r, $event)">{{ busy === r.segmentId ? 'Submitting…' : play.on === 'quests' ? 'Submit and next' : 'Submit' }}</button>
              </div>
            </div>
          </template>
        </template>

        <template v-if="!slim">
        <!-- Open: nobody's yet -->
        <div class="nge-aq-section">Open <span class="nge-aq-count">{{ openCount }}</span>
          <button v-if="nextRoom > 0" class="nge-aq-btn nge-aq-btn--take nge-aq-btn--next" :disabled="!!busy" @click="takeNext"
                  :title="`Claim the next ${nextRoom === 1 ? 'open cell' : nextRoom + ' open cells'} in the list. The first one opens.`">{{ busy === 'next' ? 'Claiming…' : `Claim next ${nextRoom}` }}</button>
        </div>
        <div v-if="!available.length" class="nge-aq-empty nge-aq-empty--tight">None open right now.</div>
        <div v-for="r in availableShown" :key="r.segmentId" class="nge-aq-row" :class="{ 'nge-aq-row--current': current === r.segmentId }">
          <div class="nge-aq-row-left">
            <span class="nge-aq-pip nge-aq-pip--available"></span>
            <div class="nge-aq-row-info">
              <div class="nge-aq-row-name"><span class="nge-aq-copy" title="Click to copy the name" @click.stop="copyText(label(r), 'name')">{{ label(r) }}</span></div>
              <div class="nge-aq-row-meta nge-aq-sheetname" :title="`${sheetName(r)}, in the lab's sheet`">{{ sheetName(r) }}</div>
              <div class="nge-aq-row-meta">{{ r.soma ? 'Soma at ' + r.soma : 'Open' }}</div>
            </div>
          </div>
          <div class="nge-aq-row-actions">
            <button class="nge-aq-btn nge-aq-btn--jump" @click="showOnly(r)" title="Show only this cell and go to its soma">↗</button>
            <button class="nge-aq-btn nge-aq-btn--take" :disabled="busy === r.segmentId || !!busy || atLimit" @click="take(r)"
                    :title="atLimit ? `You hold ${QUEST_CLAIM_LIMIT} quests already. Submit or release one first.` : 'Put your name on this cell and open its start view'">{{ busy === r.segmentId ? 'Claiming…' : 'Claim' }}</button>
          </div>
        </div>

        <div v-if="openCount > availableShown.length" class="nge-aq-empty nge-aq-empty--tight">And {{ openCount - availableShown.length }} more. The next ones show as these are claimed.</div>

        <!-- Taken by other players: counted, not listed -->
        <div v-if="takenCount" class="nge-aq-section">Taken by other players <span class="nge-aq-count">{{ takenCount }}</span></div>

        <!-- Submitted -->
        <template v-if="done.length || doneByOthers">
          <div class="nge-aq-section">Submitted <span class="nge-aq-count">{{ done.length + doneByOthers }}</span></div>
          <div v-if="doneByOthers" class="nge-aq-empty nge-aq-empty--tight">{{ done.length ? `Yours are below. ${doneByOthers} more by other players.` : `${doneByOthers} by other players.` }}</div>
          <template v-for="r in done" :key="r.segmentId">
            <div class="nge-aq-row nge-aq-row--done" :class="{ 'nge-aq-row--mine': isMine(r), 'nge-aq-row--current': current === r.segmentId }">
              <div class="nge-aq-row-left">
                <span class="nge-aq-pip nge-aq-pip--done"></span>
                <div class="nge-aq-row-info">
                  <div class="nge-aq-row-name"><span class="nge-aq-copy" title="Click to copy the name" @click.stop="copyText(label(r), 'name')">{{ label(r) }}</span></div>
              <div class="nge-aq-row-meta nge-aq-sheetname" :title="`${sheetName(r)}, in the lab's sheet`">{{ sheetName(r) }}</div>
                  <div class="nge-aq-row-meta">{{ r.status }}{{ r.annotator ? ', ' + (isMine(r) ? 'you' : r.annotator) : '' }}{{ r.date ? ', ' + r.date : '' }}</div>
                  <div v-if="r.held && isMine(r)" class="nge-aq-row-held">A review is waiting for your update. Open it from your notifications.</div>
                </div>
              </div>
              <div class="nge-aq-row-actions">
                <button class="nge-aq-btn nge-aq-btn--jump" @click="showOnly(r)" title="Show only this cell and go to its soma">↗</button>
                <button class="nge-aq-btn" @click="viewDone(r)" title="Open the submitted view">View</button>
                <button v-if="isMine(r)" class="nge-aq-btn nge-aq-btn--submit" :class="{ 'nge-aq-btn--submit-open': open === r.segmentId }" @click="again(r)" title="Open your submitted view and submit this cell again with a new answer">Again</button>
              </div>
            </div>
            <CentrioleCheck v-if="isV2 && open === r.segmentId" :row="r" @changed="onChecked(r)" />
            <div v-if="open === r.segmentId" class="nge-aq-form">
              <div class="nge-aq-form-title">Submit {{ label(r) }} again</div>
              <div class="nge-aq-form-label">Cilium status</div>
              <select v-model="form.status" class="nge-aq-select" :title="statusHint || 'Cilium status'" aria-label="Cilium status" @keydown.stop @keyup.stop @keypress.stop>
                <option value="" disabled>Choose one</option>
                <option v-for="s in QUEST_STATUSES" :key="s" :value="s">{{ s }}</option>
              </select>
              <div v-if="statusHint" class="nge-aq-status-hint">{{ statusHint }}</div>
              <template v-if="hasCilium">
                <div class="nge-aq-form-label">Cilium split or merged? <span :class="{ 'nge-aq-need': splitMergedMissing }">Choose one</span></div>
                <div class="nge-aq-pills">
                  <button v-for="s in SPLIT_MERGED_CHOICES" :key="s" class="nge-aq-pill" :class="{ 'nge-aq-pill--on': form.splitMerged === s }" @click="form.splitMerged = s" :title="SPLIT_MERGED_HINT[s]">{{ s }}</button>
                  <button class="nge-aq-pill-info" title="What do Split and Merged mean?" aria-label="What do Split and Merged mean?" @click="showSplitMerged = true">i</button>
                </div>
                <div class="nge-aq-status-hint">Split: part of the cilium is cut off into another segment. Merged: the cilium is joined to something that is not this cell. Neither: the cilium is whole and only this cell.</div>
              </template>
              <div class="nge-aq-form-label">Notes</div>
              <textarea v-model="form.notes" class="nge-aq-notes" rows="1" placeholder="Anything the reviewers should know" @keydown.stop @keyup.stop @keypress.stop></textarea>
              <div class="nge-aq-form-msg" :class="{ 'nge-aq-form-msg--bad': !canSubmit && !check.busy, 'nge-aq-form-msg--ok': canSubmit }">
                <span><span v-if="canSubmit && !check.busy" class="nge-aq-tick" aria-hidden="true">✓</span>{{ check.message }}<CrosshairHelp v-if="!canSubmit && !check.busy" /></span>
                <button class="nge-aq-recheck" :disabled="check.busy" @click="recount(r)" title="Check the crosshairs and count the annotation points again">Check again</button>
              </div>
              <div class="nge-aq-form-msg nge-aq-form-facts" :class="{ 'nge-aq-form-msg--bad': noPoints }">
                <span title="The share link is made from the view as it is when you submit">Share link: current view</span>
                <span>Annotation points: {{ points }}</span>
              </div>
              <div v-if="form.status && checkProblem(r)" class="nge-aq-form-msg nge-aq-form-todo">{{ checkProblem(r) }}</div>
              <div v-if="firstTen" class="nge-aq-form-msg nge-aq-review-line">Quest {{ sentSoFar + 1 }} of your first {{ FIRST_QUESTS }}: it goes to an expert for review, and you'll get a note with feedback and tips.</div>
              <div class="nge-aq-form-actions">
                <button class="nge-aq-btn" @click="open = ''">Not now</button>
                <button class="nge-aq-btn nge-aq-btn--send" :disabled="!form.status || splitMergedMissing || !canSubmit || !!checkProblem(r) || busy === r.segmentId" @click="send(r, $event)">{{ busy === r.segmentId ? 'Submitting…' : 'Submit' }}</button>
              </div>
            </div>
          </template>
        </template>
        </template>
      </template>
      <div v-else-if="!loading && !error" class="nge-aq-empty">The quest sheet has no cells yet.</div>
      <QuestInstructions v-if="slim && showHelp" v-bind="helpProps" @close="showHelp = false" @action="onQuestTextAction" />
      <div v-if="message && !slim" class="nge-aq-msg">{{ message }}</div>
    </template>
    <SplitMergedHelp v-if="showSplitMerged" @close="showSplitMerged = false" />
    <CentrioleDifference v-if="showDiff" @close="showDiff = false; showHelp = true" />
  </div>
</template>

<style scoped>
/* The Cell Library's own rows, pips and buttons, with their values, so the
   Quests tab reads as part of the same panel. */
.nge-aq { display: flex; flex-direction: column; font-family: 'Inter', system-ui, sans-serif; }
/* The slim quest bar sits over the view, where the page's own monospace
   showed through ("why does this player have this weird type?", 2026-11-24). */
.nge-aq-btn--swap { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; color: #cfe4fa; }
.nge-aq-swap-icon { display: block; filter: drop-shadow(0 0 3px rgba(126, 202, 255, 0.25)); transition: transform 0.2s ease; }
.nge-aq-btn--swap:hover:not(:disabled) .nge-aq-swap-icon { transform: scale(1.08); filter: drop-shadow(0 0 5px rgba(126, 202, 255, 0.5)); }
.nge-aq-swap-note { font-size: 12px; color: #a6ffd6; }
.nge-aq-btn--swap:disabled { opacity: 0.45; cursor: default; }
.nge-aq-head { padding: 10px 12px 8px; border-bottom: 1px solid rgba(120, 140, 255, 0.08); display: flex; flex-direction: column; gap: 5px; }
/* Sizes are in px (Ames 2026-10-13: "font is so tiny"): the panel's em
   chain made them smaller than they looked in the stylesheet. */
.nge-aq-title { font-family: 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; font-size: 14px; font-weight: 700; color: #eef; }
:deep(.nge-aq-lead) { font-size: 14px; line-height: 1.5; color: #b3c0d3; }
.nge-aq-headrow { display: flex; align-items: center; gap: 12px; margin-top: 2px; }
.nge-aq-refresh { align-self: flex-start; }
.nge-aq-tally { font-size: 13px; color: #a9b8cc; }
.nge-aq-tally b { color: #a6ffd6; font-weight: 700; }
.nge-aq-tally--full b { color: #ffd24d; }
/* The (i) and its box, drawn as the Cell Library's own instructions box. */
/* the name on the left, Instructions at the right edge (Ames 2026-10-13: "move Instructions to the right") */
.nge-aq-titlerow { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.nge-aq-info {
  position: relative;
  display: inline-flex; align-items: center; gap: 6px;
  height: 24px; padding: 0 10px 0 4px; border-radius: 999px;
  font: 600 12.5px/1 'Inter', sans-serif; letter-spacing: 0.02em; color: #9fd8ff;
  background: rgba(126, 202, 255, 0.08); border: 1px solid rgba(126, 202, 255, 0.45);
  cursor: pointer; transition: background 0.15s, color 0.15s, box-shadow 0.15s, border-color 0.15s;
}
.nge-aq-titlebtns { display: inline-flex; gap: 6px; flex-shrink: 0; }
.nge-aq-info--slim { padding: 0 3px; margin-right: 6px; flex-shrink: 0; }
.nge-aq-info--tut .nge-aq-info-i { font-size: 8px; padding-left: 1px; }
.nge-aq-info-i {
  width: 16px; height: 16px; border-radius: 50%;
  display: inline-flex; align-items: center; justify-content: center;
  font: 700 11px/1 'Inter', sans-serif; color: #06111f; background: #7ecaff;
}
.nge-aq-info:hover, .nge-aq-info--open { color: #eaf6ff; background: rgba(126, 202, 255, 0.2); border-color: #7ecaff; box-shadow: 0 0 10px rgba(126, 202, 255, 0.4); }
/* The one time nudge: lit, with a glow that swells and settles once. */
.nge-aq-info--nudge { color: #eaf6ff; border-color: #7ecaff; background: rgba(126, 202, 255, 0.22); animation: nge-aq-info-nudge 2.4s ease-out 1 both; }
@keyframes nge-aq-info-nudge {
  0%   { box-shadow: 0 0 0 0 rgba(126, 202, 255, 0.0); transform: scale(1); }
  18%  { box-shadow: 0 0 0 5px rgba(126, 202, 255, 0.35), 0 0 22px rgba(126, 202, 255, 0.7); transform: scale(1.08); }
  45%  { box-shadow: 0 0 0 2px rgba(126, 202, 255, 0.2), 0 0 14px rgba(126, 202, 255, 0.5); transform: scale(1); }
  100% { box-shadow: 0 0 10px rgba(126, 202, 255, 0.4); transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) { .nge-aq-info--nudge { animation: none; box-shadow: 0 0 0 2px rgba(126, 202, 255, 0.5); } }
.nge-aq-section {
  padding: 10px 12px 4px;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase;
  color: rgba(100, 200, 255, 0.8);
  display: flex; align-items: center; gap: 6px;
}
.nge-aq-count { font-family: 'Inter', sans-serif; font-size: 13px; letter-spacing: 0; color: #8bf; }
.nge-aq-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid rgba(120, 140, 255, 0.04);
  transition: background 0.1s;
}
.nge-aq-row:hover { background: rgba(74, 158, 255, 0.04); }
.nge-aq-row--mine { background: rgba(74, 158, 255, 0.06); }
.nge-aq-row--done { opacity: 0.8; }
/* The row last clicked, opened or jumped to, marked as the Cell Library marks
   the cell you last jumped to. */
.nge-aq-row--current { background: rgba(0, 220, 160, 0.10); box-shadow: inset 3px 0 0 rgba(0, 230, 160, 0.9); }
.nge-aq-row--current:hover { background: rgba(0, 220, 160, 0.14); }
.nge-aq-row--dim { opacity: 0.65; }
/* The quest being worked on: Highlight's green, the colour key's (player report 2026-10-14). */
.nge-aq-row--active { background: rgba(124, 255, 178, 0.09); box-shadow: inset 3px 0 0 #7CFFB2; }
.nge-aq-row--active:hover { background: rgba(124, 255, 178, 0.13); }
.nge-aq-row--found { animation: nge-aq-found 1.6s ease-out; }
@keyframes nge-aq-found { 0%, 40% { background: rgba(124, 255, 178, 0.28); } 100% { background: rgba(124, 255, 178, 0.09); } }
@media (prefers-reduced-motion: reduce) { .nge-aq-row--found { animation: none; } }
/* The slim bar is always the cell in hand: no green edge, and the Submit form
   runs the full width under it, past the fold arrow (Ames 2026-11-12). */
.nge-aq--slim .nge-aq-row--active { box-shadow: none; background: transparent; }
/* No light on the slim bar when you point at it (Ames 2026-12-01). */
.nge-aq--slim .nge-aq-row--mine, .nge-aq--slim .nge-aq-row--mine:hover { background: transparent; box-shadow: none; }
.nge-aq-sheetname { color: #b4c8de; }
.nge-aq--slim .nge-aq-sheetname { margin-top: 0; font-size: 12px; }
.nge-aq--slim .nge-aq-form { margin: 6px 0 4px -40px; }
/* On the slim bar the form is two short rows, not a window (Ames 2026-12-02:
   "it's taking up my ENTIRE window"): status and split or merged, then notes
   and Submit. The lines that only say all is well stay away; a problem shows. */
.nge-aq--slim .nge-aq-form { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 8px 10px; }
.nge-aq--slim .nge-aq-form-title, .nge-aq--slim .nge-aq-form-label, .nge-aq--slim .nge-aq-status-hint,
.nge-aq--slim .nge-aq-form-msg:not(.nge-aq-form-msg--bad):not(.nge-aq-form-todo) { display: none; }
.nge-aq--slim .nge-aq-form .nge-aq-select { flex: 1 1 240px; width: auto; min-width: 0; }
.nge-aq--slim .nge-aq-form .nge-aq-pills { flex: 0 0 auto; align-items: center; }
.nge-aq--slim .nge-aq-form .nge-aq-pills::before { content: 'Cilium:'; color: #9ab; font-size: 12.5px; }
.nge-aq--slim .nge-aq-form .nge-aq-notes { flex: 1 1 260px; width: auto; min-width: 0; }
.nge-aq--slim .nge-aq-form .nge-aq-form-msg { flex: 1 1 100%; order: 2; font-size: 13px; }
.nge-aq--slim .nge-aq-form .nge-aq-form-actions { flex: 0 0 auto; margin: 0 0 0 auto; }
.nge-aq-row--clickable { cursor: pointer; }
.nge-aq-active-pill { display: inline-block; margin-left: 8px; padding: 0 8px; border-radius: 999px; font: 700 11px/18px 'Inter', 'Roboto', sans-serif; letter-spacing: 0.04em; color: #08140e; background: #7CFFB2; vertical-align: 2px; }
.nge-aq-cellid { font-family: 'JetBrains Mono', 'Consolas', monospace; color: #b4c8de; user-select: text; }
.nge-aq-saved { display: flex; align-items: baseline; gap: 8px; color: #8fb3cf; }
.nge-aq-saved > span { overflow: hidden; text-overflow: ellipsis; }
.nge-aq-saved--bad { color: #ff9a9a; }
.nge-aq-save { flex-shrink: 0; padding: 0; border: none; background: none; font: 600 13px 'Inter', 'Roboto', sans-serif; color: #7ecaff; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.nge-aq-save:hover { color: #d6efff; }
.nge-aq-save:disabled { opacity: 0.5; cursor: default; }
.nge-aq-row-left { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.nge-aq-pip { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: #556; }
.nge-aq-pip--available { background: #4a6; }
.nge-aq-pip--claimed { background: #fa4; }
.nge-aq-pip--done { background: #4af; }
.nge-aq-row-info { min-width: 0; flex: 1; }
.nge-aq-copy { cursor: copy; border-radius: 2px; }
.nge-aq-copy:hover { background: rgba(140, 190, 240, 0.14); color: #ffffff; }
.nge-aq-row-name { font-size: 15px; font-weight: 600; color: #e4e8f2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nge-aq-row-held { font-size: 12px; color: #ffd27a; margin-top: 2px; }
.nge-aq-section--update { color: #ffd27a; }
.nge-aq-row--update { border-left: 2px solid #ffd27a; }
.nge-aq-pip--update { background: #ffd27a; }
.nge-aq-update-link { display: flex; gap: 6px; align-items: center; }
.nge-aq-update-input { flex: 1; min-width: 0; resize: none; }
.nge-aq-tally--held b { color: #ffd27a; }
.nge-aq-review-note { margin: 8px 0 10px; padding: 9px 12px; border: 1px solid rgba(110, 190, 255, 0.45); border-radius: 10px; background: rgba(40, 110, 190, 0.18); color: #d6ebff; font-size: 13.5px; line-height: 1.45; }
.nge-aq-review-note b { color: #fff; }
.nge-aq-review-line { color: #a9d6ff; }
.nge-aq-row-meta { font-size: 13px; color: #93a0b6; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nge-aq-row-actions { display: flex; gap: 4px; flex-shrink: 0; margin-left: 8px; align-items: center; }
.nge-aq-steps-slot { display: inline-flex; align-items: center; flex: 1 0 auto; margin: 0 8px; }
.nge-aq-steps-slot :deep(.nge-cc-steps) { flex-wrap: nowrap; }
.nge-aq-steps-slot:empty { display: none; }
/* With the steps in the row, the save line is its Save link alone (the line is its tooltip), and the name keeps its room. */
.nge-aq-row:has(.nge-aq-steps-slot:not(:empty)) .nge-aq-saved--slim > span { display: none; }
.nge-aq-row:has(.nge-aq-steps-slot:not(:empty)) .nge-aq-row-left { flex: 0 1 auto; min-width: 120px; }
.nge-aq-saved--slim { align-items: center; margin-right: 6px; font-size: 12px; max-width: 160px; white-space: nowrap; }
.nge-aq-saved--slim .nge-aq-save { font-size: 12px; }
.nge-aq-btn {
  padding: 5px 11px;
  border: 1px solid rgba(120, 140, 255, 0.15);
  border-radius: 5px;
  background: transparent;
  color: #8bf;
  font-size: 13px; font-weight: 600; font-family: inherit;
  cursor: pointer; white-space: nowrap;
  transition: all 0.12s;
}
.nge-aq-btn:hover { background: rgba(74, 158, 255, 0.1); }
.nge-aq-btn:disabled { opacity: 0.45; cursor: default; }
.nge-aq-btn--jump { font-size: 13px; padding: 4px 8px; color: #889; }
.nge-aq-btn--jump:hover { color: #bbf; }
.nge-aq-btn--take { border-color: rgba(68, 170, 102, 0.25); color: #4a6; }
.nge-aq-btn--take:hover:not(:disabled) { background: rgba(68, 170, 102, 0.12); }
/* "Claim next 3": in the Open heading, at its right end, in the buttons' own face */
.nge-aq-btn--next { margin-left: auto; padding: 3px 10px; font-family: 'Inter', sans-serif; font-size: 12px; letter-spacing: 0; text-transform: none; }
.nge-aq-btn--submit { border-color: rgba(68, 170, 255, 0.25); color: #4af; }
.nge-aq-btn--submit:hover { background: rgba(68, 170, 255, 0.12); }
.nge-aq-btn--submit-open { background: rgba(68, 170, 255, 0.16); border-color: rgba(68, 170, 255, 0.55); }
.nge-aq-btn--release { border-color: rgba(255, 170, 68, 0.2); color: #a86; }
.nge-aq-btn--skip { border-color: rgba(140, 160, 200, 0.3); color: #b4c0d6; }
.nge-aq-btn--skip:hover:not(:disabled) { background: rgba(140, 160, 200, 0.12); color: #e4e8f2; }
/* Submit: green, the thing to do (Ames 2026-11-10). */
.nge-aq-btn--submit, .nge-aq-btn--submit-open { color: #d6ffe6; border-color: rgba(61, 220, 132, 0.6); background: rgba(61, 220, 132, 0.18); }
.nge-aq-btn--submit:hover { background: rgba(61, 220, 132, 0.3); }
.nge-aq-btn--release:hover:not(:disabled) { background: rgba(255, 170, 68, 0.08); }
.nge-aq-btn--send { border-color: rgba(68, 170, 255, 0.55); color: #fff; background: rgba(68, 170, 255, 0.2); }
.nge-aq-btn--send:hover:not(:disabled) { background: rgba(68, 170, 255, 0.3); }
/* The submit form, as the Complete form is drawn. */
.nge-aq-form {
  margin: 2px 6px 8px;
  padding: 10px 12px;
  border: 1px solid rgba(68, 170, 255, 0.3);
  border-radius: 8px;
  background: rgba(10, 24, 44, 0.85);
  display: flex; flex-direction: column; gap: 6px;
}
.nge-aq-form-title { color: #8cf; font-weight: 600; font-size: 15px; letter-spacing: 0.03em; }
.nge-aq-form-label { color: #9ab; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; margin-top: 2px; }
/* The status dropdown, drawn as the Cell Library draws its own: dark popup
   (color-scheme), the OS arrow replaced by a chevron. */
.nge-aq-select {
  width: 100%; box-sizing: border-box;
  padding: 7px 28px 7px 10px;
  border: 1px solid rgba(120, 140, 255, 0.2); border-radius: 6px;
  background: rgba(10, 10, 30, 0.5); color: #dde;
  font-size: 14px; font-family: inherit;
  color-scheme: dark; appearance: none; -webkit-appearance: none;
  background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.5l3.5 3.5 3.5-3.5' fill='none' stroke='%238fa6c8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 8px center; background-size: 12px;
  cursor: pointer;
}
.nge-aq-select option { background: #0c1020; color: #cfdcef; }
/* when to use the status chosen, in the lab's words */
.nge-aq-status-hint { font-size: 13px; line-height: 1.45; color: #a9c4dd; padding: 2px 2px 0; }
.nge-aq-need { color: #ffc98a; font-weight: 600; }
.nge-aq-select:hover { border-color: rgba(74, 158, 255, 0.35); }
.nge-aq-select:focus { outline: none; border-color: rgba(68, 170, 255, 0.5); }
.nge-aq-pills { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.nge-aq-pill-info { flex: 0 0 auto; width: 22px; height: 22px; margin-left: 2px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.5); background: rgba(126, 202, 255, 0.08); color: #9fd8ff; font: italic 700 13px Georgia, 'Times New Roman', serif; cursor: pointer; }
.nge-aq-pill-info:hover { background: rgba(126, 202, 255, 0.25); color: #fff; }
.nge-aq-pill {
  padding: 5px 12px; border-radius: 999px; cursor: pointer;
  font: 500 13.5px Inter, system-ui, sans-serif; color: #b9c8e0;
  background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14);
  transition: background 0.12s, border-color 0.12s, color 0.12s;
  text-align: left;
}
.nge-aq-pill:hover { background: rgba(68, 170, 255, 0.1); border-color: rgba(68, 170, 255, 0.4); }
.nge-aq-pill--on { color: #fff; background: rgba(68, 170, 255, 0.2); border-color: #4af; box-shadow: 0 0 10px rgba(68, 170, 255, 0.3); }
/* One line to start, smaller; the corner drags it taller (Ames 2026-11-12). */
.nge-aq-notes {
  resize: vertical; min-height: 2em; width: 100%; box-sizing: border-box;
  font-family: inherit; font-size: 13px; color: #dde;
  padding: 6px 8px; border-radius: 6px;
  background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(120, 140, 255, 0.2);
}
.nge-aq-notes:focus { outline: none; border-color: rgba(68, 170, 255, 0.5); }
.nge-aq-form-msg { font-size: 14px; line-height: 1.4; color: #bcd; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.nge-aq-form-msg--bad { color: #f98; }
.nge-aq-form-todo { color: #9fc4e6; }
.nge-aq-form-msg--ok { color: #6d9; }
.nge-aq-tick { font-weight: 700; margin-right: 6px; }
.nge-aq-form-facts { flex-direction: column; align-items: flex-start; gap: 2px; }
.nge-aq-recheck {
  margin-left: auto; background: none;
  border: 1px solid rgba(160, 190, 220, 0.3); border-radius: 4px;
  color: #bcd; font-size: 13px; padding: 2px 9px; cursor: pointer;
}
.nge-aq-recheck:hover:not(:disabled) { border-color: rgba(160, 190, 220, 0.6); }
.nge-aq-recheck:disabled { opacity: 0.5; cursor: default; }
.nge-aq-form-actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 4px; }
.nge-aq-empty { padding: 24px 16px; text-align: center; color: #93a0b6; font-size: 14px; }
.nge-aq-empty--tight { padding: 8px 16px 10px; }
.nge-aq-noneleft { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 8px 6px 4px; padding: 10px 14px; border: 1px solid rgba(126, 202, 255, 0.4); border-radius: 8px; background: linear-gradient(90deg, rgba(68, 170, 255, 0.16), rgba(124, 255, 178, 0.1)); color: #eaf6ff; font: 600 14.5px 'Inter', sans-serif; text-align: center; }
.nge-aq-noneleft > span { color: #7cffb2; }
.nge-aq-else { margin-left: 8px; padding: 3px 12px; border-radius: 999px; border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(126, 202, 255, 0.1); color: #cfe8ff; font: 600 13px 'Inter', sans-serif; cursor: pointer; }
.nge-aq-else:hover { background: rgba(126, 202, 255, 0.24); color: #fff; }
.nge-aq-error { margin: 8px 12px 0; padding: 8px 10px; border-radius: 6px; font-size: 14px; line-height: 1.4; color: #ffb0b0; background: rgba(255, 80, 80, 0.08); border: 1px solid rgba(255, 90, 90, 0.25); }
.nge-aq-msg { margin: 8px 12px; padding: 8px 10px; border-radius: 6px; font-size: 14px; line-height: 1.4; color: #a6ffd6; background: rgba(0, 220, 120, 0.08); border: 1px solid rgba(0, 220, 120, 0.25); }

/* Play here (util/play.ts) */
.nge-aq-play {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 12px; border-radius: 999px; cursor: pointer;
  border: 1px solid #ffd36e;
  background: linear-gradient(135deg, rgba(140, 100, 20, 0.8), rgba(74, 58, 168, 0.8));
  color: #fff; font: 700 11.5px/1 Inter, system-ui, sans-serif; letter-spacing: 0.05em; text-transform: uppercase;
  box-shadow: 0 0 12px rgba(255, 211, 110, 0.3);
}
.nge-aq-play:hover { box-shadow: 0 0 18px rgba(255, 211, 110, 0.5); }
</style>
