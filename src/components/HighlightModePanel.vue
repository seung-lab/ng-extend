<script setup lang="ts">
/**
 * HighlightModePanel: stage 1 of Highlight mode (docs/highlight-mode-spec.md).
 * Hold H and click two points on a cell (or press "Pick two points" and just
 * click): the stretch between them is marked with a highlighter stroke, so a
 * proofreader can see which branches they have already checked.
 */
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { exitGrapheneTool } from '../widgets/graphene_tool_utils';
import ConfirmDialog from './ConfirmDialog.vue';
import { snapshotPanel, morphIntoSlim, revealWithBeam } from '../util/panel_collapse';
import { startLoader, type Live } from '../find_path_status';
import { claimTouchTaps } from '../util/touch_tap';
import { isTouchRef } from '../util/mobile';
import type { BranchWay } from '../util/branch_tree';
import { runPanelTrace, runParticleBurst, runPanelLap } from '../util/holo_trace';
import { pointParticlesOn } from '../util/point_particles';
import HighlightHelp from './HighlightHelp.vue';
import { highlightStyles, saveHighlightStyles, applyStyleColor, highlightNameTaken, MAX_HIGHLIGHT_STYLES, pickUnderMouse, addHighlight, addBranchHighlight, NeedsSomaSide, listHighlights, undoHighlight, handPointsToUndo, clearHighlights, clickModeOf, setClickModeOf, oneWayOf, setOneWayOf, type OneClickWay, reachNmOf, setReachNmOf, spotUmOf, setSpotUmOf, isDimmed, setDimmedOf, addPlainPoint, clickPointsOf, setClickPointsOf, addClickPoints, type HighlightClickMode, highlightsShown, setHighlightsShown, onLayersChanged, showStartMarker, showEndMarker, clearStartMarker, clearLatestHighlight, mecStyles, traceOffReason, addLabMark, addHighlightSpot, addHighlightAround, showChainPoint, showChainLine, removeChainGuide, latestHighlightMark, removeHighlightMark, sharedLabPick, confirmSomaAtStart, goToStart, addAxonHighlight, addEdgeMarks, workingRoot, teamHighlightOn, highlightPointOn, type Pick, type HighlightStyle } from '../util/highlight';
import { meshTraceOn } from '../util/mesh_path';
import { MEC_KINDS, isMec, mecCounts, somaXyz, startXyz, mecKindOfLayer, layerKey } from '../util/mec_marks';

const emit = defineEmits({ hide: null });
/** The (i): what each option does, as pictures. */
const helpOpen = ref(false);
const panelEl = ref<HTMLElement | null>(null);

// ── Colours: the built in three (any colour you like) and your own ────────
const styles = ref<HighlightStyle[]>(highlightStyles());
const styleKey = ref(styles.value[0].key);
// Opened from the Sandbox box on a color (sandbox_match.ts, startMarking).
function takePick(key: unknown) {
  styles.value = highlightStyles();
  if (typeof key === 'string' && styles.value.some(s => s.key === key)) styleKey.value = key;
}
takePick((window as any).__ngeHighlightPick);
(window as any).__ngeHighlightPick = null;
const onStylePick = (e: Event) => takePick((e as CustomEvent).detail?.key);
document.addEventListener('nge:highlight-style', onStylePick);
onBeforeUnmount(() => document.removeEventListener('nge:highlight-style', onStylePick));
// Joining or leaving a Race Team swaps the colors (util/highlight.ts, setTeamHighlight).
const onTeam = ref(teamHighlightOn());
const onStylesChanged = () => {
  onTeam.value = teamHighlightOn();
  styles.value = highlightStyles();
  if (!styles.value.some(s => s.key === styleKey.value)) styleKey.value = styles.value[0].key;
};
document.addEventListener('nge:highlight-styles-changed', onStylesChanged);
onBeforeUnmount(() => document.removeEventListener('nge:highlight-styles-changed', onStylesChanged));
const adding = ref(false);
const newName = ref('');
const newColor = ref('#b388ff');
const addError = ref('');
const isCustom = (s: HighlightStyle) => s.key.startsWith('c_');
function setColor(s: HighlightStyle, e: Event) {
  const hex = (e.target as HTMLInputElement).value;
  styles.value = styles.value.map(x => (x.key === s.key ? { ...x, color: hex } : x));
  saveHighlightStyles(styles.value);
  applyStyleColor({ ...s, color: hex });
}
function startAdding() {
  adding.value = true;
  addError.value = '';
  newName.value = '';
}
function addStyle() {
  const label = newName.value.trim().slice(0, 24);
  if (!label) { addError.value = 'Give the color a name.'; return; }
  if (highlightNameTaken(label, styles.value)) { addError.value = 'That name is already used by a layer or a color.'; return; }
  const s: HighlightStyle = { key: `c_${Date.now().toString(36)}`, label, layer: label, color: newColor.value };
  styles.value = [...styles.value, s];
  saveHighlightStyles(styles.value);
  styleKey.value = s.key;
  adding.value = false;
}
/** Take one of your own colours off the list. Its marks stay in the view. */
function removeStyle(s: HighlightStyle) {
  styles.value = styles.value.filter(x => x.key !== s.key);
  saveHighlightStyles(styles.value);
  if (styleKey.value === s.key) styleKey.value = styles.value[0].key;
}
// ── The lab's MEC marks (Ames 2026-10-24) ─────────────────────────────────
// On MEC the box also offers the lab's four marks: pick one, and one click
// on a branch end drops it. Axon first, as the lab proofreaders work: mark
// the AIS, color the axon, then mark its ends (Hits Edge can be found).
const mec = ref(isMec());
/** On MEC, the player's own colors sit under a Your colors heading that
 *  folds away, so they don't read as a second set of lab marks (Ames
 *  2026-12-05). Remembered in this browser. */
const COLORS_SHUT_KEY = 'nge_hl_mec_colors_shut';
const colorsShut = ref(localStorage.getItem(COLORS_SHUT_KEY) === '1');
function toggleColors() {
  colorsShut.value = !colorsShut.value;
  try { localStorage.setItem(COLORS_SHUT_KEY, colorsShut.value ? '1' : '0'); } catch { /* private mode */ }
}
/** The Lab marks fold away too (toknow, report 707), remembered the same way. */
const LAB_SHUT_KEY = 'nge_hl_mec_lab_shut';
const labShut = ref(localStorage.getItem(LAB_SHUT_KEY) === '1');
function toggleLab() {
  labShut.value = !labShut.value;
  try { localStorage.setItem(LAB_SHUT_KEY, labShut.value ? '1' : '0'); } catch { /* private mode */ }
}
/** The how-to lines at the top fold to one line too (Ames 2026-12-08: "We're
 *  trying to make this box smaller"), remembered the same way. */
const HOW_SHUT_KEY = 'nge_hl_mec_how_shut';
const howShut = ref(localStorage.getItem(HOW_SHUT_KEY) === '1');
function toggleHow() {
  howShut.value = !howShut.value;
  try { localStorage.setItem(HOW_SHUT_KEY, howShut.value ? '1' : '0'); } catch { /* private mode */ }
}
const labStyles = computed(() => (mec.value ? mecStyles() : []));
/** Set where the server must not trace (MEC): the lab marks only, as points. */
const noTrace = ref(traceOffReason());
/** Where the server can't trace, Two points and Chain follow the cell's 3D
 *  mesh instead, found in this browser (toknow, report 717). A test. */
const meshTrace = computed(() => !!noTrace.value && meshTraceOn());
/** The server can't trace and the mesh isn't used either: clicks are spots. */
const spotsOnly = computed(() => !!noTrace.value && !meshTrace.value);
const allStyles = computed(() => [...labStyles.value, ...styles.value]);
const labCounts = ref<Record<string, number>>(mecCounts());
const hintOf = (key: string) => MEC_KINDS.find(k => k.key === key)?.hint ?? '';
/** The cell clicked last: the one Color the axon and Find ends work on. */
const lastRoot = ref<string | null>(null);
// On MEC the box opens on a highlight color, picked and in sight (Ames
// 2026-12-08: "When highlight opens, it should automatically have a color
// selected"), unless a lab mark was picked in the Cell Library.
if (mec.value && sharedLabPick.value) styleKey.value = sharedLabPick.value;
/** Where the soma mark is, for the hint under the chips. */
const somaAt = ref<number[] | null>(somaXyz());
/** The cell's starting point (the nucleus), when the Cell Library knows it. */
const startAt = ref<number[] | null>(startXyz());
async function confirmSoma() {
  try {
    const p = await confirmSomaAtStart();
    refresh();
    say(`Soma marked at ${p.join(', ')}. Next: the AIS.`);
    if (!labCounts.value['mec:ais']) styleKey.value = 'mec:ais';
  } catch (e: any) { say(e?.message || 'Could not mark the soma.', true); }
}
function lookAtStart() { if (!goToStart()) say("Pyr doesn't know this cell's starting point.", true); }
const first = ref<Pick | null>(null);
/** Set while one more click is awaited, to say which side the soma is on. */
const branchWay = ref<BranchWay | null>(null);
const busy = ref(false);
const message = ref('');
const messageBad = ref(false);
/** A small count shown after the message, e.g. "74 points". */
const stat = ref('');
const markCount = ref(0);
/** Highlight marks by color, for the count at the foot of the box. */
const marksByKey = ref<Record<string, number>>({});
/** Points placed by hand this session: Undo takes them too (report 310). */
const handCount = ref(0);
const hHeld = ref(false);

// ── The path-search loader, across the top of the box while a path is traced
// (the one Find Path shows in the status bar; Ames 2026-10-02).
const loaderEl = ref<HTMLCanvasElement | null>(null);
let loaderLive: Live | null = null;
function stopLoader() {
  if (loaderLive) { cancelAnimationFrame(loaderLive.raf); loaderLive = null; }
}
const traceSecs = ref(0);
let traceTimer: ReturnType<typeof setInterval> | undefined;
// Set at once (not after the next render): Find Path's status line appears
// as soon as the request starts, and it reads this to step aside.
watch(busy, (on) => document.body.classList.toggle('nge-hl-tracing', on), { flush: 'sync' });
/** The band stays open a moment past the trace, for the lightning. */
const bandOn = ref(false);
/** Set by place() when the trace succeeded: the search ends on the bolt. */
let traceOk = false;
/** The trace is done and the band is showing its finish. */
const bandDone = ref(false);
/** What the finish says ("43 points"); it lands in the footer when the band closes. */
const doneStat = ref('');
/** A finish line of its own (Find ends says what it found), else "Highlight complete". */
const doneText = ref('');
const closeBand = () => {
  // The band's "Highlight complete" settles into the footer line as it closes.
  if (bandDone.value) say(doneText.value || 'Highlight complete', false, doneText.value ? '' : doneStat.value);
  bandDone.value = false;
  bandOn.value = false;
  stopLoader();
};
watch(busy, (on) => {
  if (traceTimer) { clearInterval(traceTimer); traceTimer = undefined; }
  if (!on) {
    // A finished trace always plays the winning route lighting up (Ames:
    // "it's too satisfying"). A failed or stopped one just closes.
    if (traceOk && loaderLive?.finish) { bandDone.value = true; loaderLive.finish(closeBand); }
    else { if (traceOk) bandDone.value = true; closeBand(); }
    return;
  }
  stopLoader();
  traceOk = false;
  bandDone.value = false;
  bandOn.value = true;
  traceSecs.value = 0;
  const t0 = Date.now();
  traceTimer = setInterval(() => { traceSecs.value = Math.round((Date.now() - t0) / 1000); }, 1000);
  requestAnimationFrame(() => {
    const cv = loaderEl.value;
    if (!cv || !busy.value) return;
    loaderLive = { raf: 0, timer: 0 };
    startLoader(cv, loaderLive, 136, 26);
  });
}, { flush: 'post' });

// ── Slim view (Ames 2026-10-05), like the Scout Tag strip and the slim Cell
// Library: one row with the colours as dots, what to do next, Undo and the
// count, so the box is out of the way while marking. The caret in the header
// shrinks it; the caret on the strip opens it again. Remembered.
const SLIM_KEY = 'nge_highlight_slim';
const slim = ref((() => { try { return localStorage.getItem(SLIM_KEY) === '1'; } catch { return false; } })());
async function setSlim(v: boolean) {
  if (slim.value === v) return;
  const el = panelEl.value;
  const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  try { localStorage.setItem(SLIM_KEY, v ? '1' : '0'); } catch { /* private mode */ }
  if (v) {
    // The box shrinks into the strip, and particles write the strip's parts.
    const ghost = el ? snapshotPanel(el) : null;
    adding.value = false;
    slim.value = true;
    pos.value = keptFor(true) ?? pos.value;
    await nextTick();
    clampPos();
    if (ghost && el) morphIntoSlim(ghost, el, Array.from(el.querySelectorAll('.nge-hl-slim > *')));
    return;
  }
  // Hidden until the beam draws it, so the full box never flashes in first.
  if (el && !reduce) el.style.clipPath = 'inset(0 0 100% 0)';
  slim.value = false;
  pos.value = keptFor(false) ?? pos.value;
  await nextTick();
  clampPos();
  if (el) revealWithBeam(el);
}
/** The one line the strip has room for. */
const slimStep = computed(() => {
  if (messageBad.value && message.value) return message.value;
  if (branchWay.value) return isTouchRef.value ? 'Tap the soma' : 'Ctrl + click the soma';
  if (labOn.value && !pointOn.value && !messageBad.value && !message.value) return `${isTouchRef.value ? 'Tap' : 'Ctrl + click'}: ${styleOf().label}`;
  if (pointOn.value && !message.value) return `${clickWord.value}: a point`;
  if (first.value && chainOn.value) return chainPending.value ? `Next point (${chainPending.value} tracing)` : 'Next point, or Done';
  if (somaMode.value && !first.value && !chainPending.value && !message.value) return `${clickWord.value}: to soma`;
  if (beyondMode.value && !first.value && !chainPending.value && !message.value) return `${clickWord.value}: beyond`;
  if (first.value) return 'Now the end';
  if (chainPending.value) return `${chainPending.value} tracing`;
  if (message.value === 'Highlight complete') return stat.value ? `Done, ${stat.value}` : 'Done';
  return isTouchRef.value ? 'Tap a start point' : 'Ctrl + click';
});

// ── Drag the box by its header; it remembers where it was put ─────────────
// The slim strip and the full box each keep their own place (Nseraf, report
// 515): opening the box pushed it up to fit the screen, and slimming it again
// left the strip there. Fitting the screen moves what is shown, never the
// place kept.
type Pos = { x: number; y: number };
const POS_KEY = 'nge_highlight_panel_pos';
const POS_SLIM_KEY = 'nge_highlight_panel_pos_slim';
const readPos = (key: string): Pos | null => {
  try { const p = JSON.parse(localStorage.getItem(key) || 'null'); return p && isFinite(p.x) && isFinite(p.y) ? p : null; } catch { return null; }
};
const kept: { full: Pos | null; slim: Pos | null } = { full: readPos(POS_KEY), slim: readPos(POS_SLIM_KEY) };
const keptFor = (isSlim: boolean) => (isSlim ? kept.slim ?? kept.full : kept.full ?? kept.slim);
const pos = ref<Pos | null>(keptFor(slim.value));
const dragging = ref(false);
const posStyle = computed(() => (pos.value ? { left: pos.value.x + 'px', top: pos.value.y + 'px', bottom: 'auto' } : {}));
function clampPos() {
  const el = panelEl.value;
  if (!el || !pos.value) return;
  const x = Math.max(8, Math.min(pos.value.x, window.innerWidth - el.offsetWidth - 8));
  const y = Math.max(44, Math.min(pos.value.y, window.innerHeight - el.offsetHeight - 8));
  if (x !== pos.value.x || y !== pos.value.y) pos.value = { x, y };
}
/** Keep clear of the Cell Library box (Ames 2026-11-17: the Highlight box
 *  slid under the slim library bar). Moves what is shown, never the place
 *  kept: below the library if it fits, else above, else beside it. */
function clearOfLibrary() {
  const el = panelEl.value;
  const lib = document.querySelector('.nge-cl-panel') as HTMLElement | null;
  if (!el || !lib || dragging.value) return;
  const a = el.getBoundingClientRect(), b = lib.getBoundingClientRect();
  if (!b.width || !b.height || a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom) return;
  if (b.bottom + 8 + a.height <= window.innerHeight - 8) pos.value = { x: a.left, y: b.bottom + 8 };
  else if (b.top - 8 - a.height >= 44) pos.value = { x: a.left, y: b.top - 8 - a.height };
  else if (b.right + 8 + a.width <= window.innerWidth - 8) pos.value = { x: b.right + 8, y: Math.max(44, a.top) };
}
let clearTimer: ReturnType<typeof setInterval> | null = null;
/** The slim strip drags from anywhere that is not a button, its edges too
 *  (Ames 2026-11-17: "impossible to grab this slim highlight bar"). */
function onPanelMouseDown(e: MouseEvent) { if (slim.value) startDrag(e); }
function startDrag(e: MouseEvent) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
  const el = panelEl.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  dragging.value = true;
  e.preventDefault();
  const move = (ev: MouseEvent) => { pos.value = { x: ev.clientX - dx, y: ev.clientY - dy }; clampPos(); };
  const up = () => {
    dragging.value = false;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    if (!pos.value) return;
    const p = { ...pos.value };
    if (slim.value) kept.slim = p; else kept.full = p;
    try { localStorage.setItem(slim.value ? POS_SLIM_KEY : POS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

/** How far from the path the surface tint reaches, in micrometres. */
const tintUm = ref(reachNmOf(styleKey.value) / 1000);
function onTintInput(e: Event) {
  tintUm.value = Number((e.target as HTMLInputElement).value);
  setReachNmOf(styleKey.value, tintUm.value * 1000);
}
/** This color's stretches in their color, or dimmed so what is left stands out. */
const dimmed = ref(isDimmed(styleKey.value));
/** Highlight only, or Highlight + annotation: a point at each click too
 *  (Ames 2026-12-02). Each color remembers its own. */
const withPoints = ref(clickPointsOf(styleKey.value));
function setWithPoints(on: boolean) {
  withPoints.value = on;
  setClickPointsOf(styleKey.value, on);
}
function setDimmed(on: boolean) {
  dimmed.value = on;
  setDimmedOf(styleKey.value, on);
}
/** Whether your highlights are showing, in 2D and in 3D alike. It is the
 *  highlight layers being switched on, so it follows the layer tabs too. */
const shown = ref(highlightsShown());
function setShown(on: boolean) {
  shown.value = on;
  setHighlightsShown(on);
}
/** One click colors a stretch of the branch around it (Ames 2026-11-24),
 *  instead of a start point and an end point. */
// Chain (toknow, report 650): point after point, each one marking the stretch
// from the point before, traced in the background so the next point can be
// placed at once. A third way to click, beside Two points and One click.
// Point (annkri 2026-12-01): one click, a plain point with no glow.
type ClickMode = HighlightClickMode;
const clickMode = ref<ClickMode>(clickModeOf(styleKey.value));
const oneClick = computed(() => clickMode.value === 'one');
function setClickMode(m: ClickMode) {
  setClickModeOf(styleKey.value, m);
  useClickMode(m);
}
function useClickMode(m: ClickMode) {
  if (clickMode.value === m) return;
  if (clickMode.value === 'chain' && chainPts.value.length) endChain();
  clickMode.value = m;
  if (first.value && !busy.value) { first.value = null; branchWay.value = null; clearStartMarker(); }
  // A message about the old way to click goes with it ("Start placed" stayed
  // on under To soma, Ames 2026-12-08).
  if (!busy.value && !messageBad.value) say('');
}
const CLICK_MODES: ClickMode[] = ['two', 'chain', 'one', 'point'];
const CLICK_NAMES: Record<ClickMode, string> = { two: 'Two points', chain: 'Chain', one: 'One click', point: 'Point' };
// What One click does (Ames 2026-12-08: "under one click with a toggle"):
// the branch around the click, the way back to the soma, or all beyond it.
const oneWay = ref<OneClickWay>(oneWayOf(styleKey.value));
function setOneWay(w: OneClickWay) { oneWay.value = w; setOneWayOf(styleKey.value, w); if (!busy.value && !messageBad.value) say(''); }
const ONE_WAYS: OneClickWay[] = ['around', 'toward', 'away'];
const ONE_WAY_NAMES: Record<OneClickWay, string> = { around: 'Around', toward: 'To soma', away: 'Beyond' };
function oneWayTip(w: OneClickWay): string {
  const c = clickWord.value;
  if (w === 'around') return meshTrace.value && mecClicks.value ? `${c} to mark a spot in the color.` : `${c} once: the branch around it is colored, as far as Spread each way.`;
  if (w === 'toward') return `${c} once: the cell is colored from there back to the soma, and the soma too.${meshTrace.value && mecClicks.value ? ' Worked out from the 3D mesh.' : ''}`;
  return `${c} once: everything past that spot, away from the soma, is colored.${meshTrace.value && mecClicks.value ? ' Worked out from the 3D mesh.' : ''}`;
}
function stepOneWay(d: number) { const i = ONE_WAYS.indexOf(oneWay.value); setOneWay(ONE_WAYS[Math.max(0, Math.min(2, i + d))]); }
function stepClickMode(d: number) {
  const modes = clickModes.value, i = modes.indexOf(shownMode.value);
  setClickMode(modes[Math.max(0, Math.min(modes.length - 1, i + d))]);
}
const spotUm = ref(spotUmOf(styleKey.value));
function onSpotInput(e: Event) {
  const v = Number((e.target as HTMLInputElement).value);
  if (v > 0) { spotUm.value = v; setSpotUmOf(styleKey.value, v); }
}
/** Each color brings back its own Click, Color reach, Spread and Dim
 *  (annkri 2026-12-01). */
function useColorSettings() {
  const k = styleKey.value;
  useClickMode(clickModeOf(k));
  tintUm.value = reachNmOf(k) / 1000;
  spotUm.value = spotUmOf(k);
  dimmed.value = isDimmed(k);
  withPoints.value = clickPointsOf(k);
  oneWay.value = oneWayOf(k);
}
watch(styleKey, useColorSettings);
// A tutorial on Highlight starting or ending (setHighlightLesson).
const onLesson = () => { styles.value = highlightStyles(); useColorSettings(); };
document.addEventListener('nge:highlight-settings', onLesson);
onBeforeUnmount(() => document.removeEventListener('nge:highlight-settings', onLesson));

// The crosshair cursor shows while a click would place a point.
const ctrlHeld = ref(false);
watch([ctrlHeld, hHeld], () => document.body.classList.toggle('nge-highlight-armed', ctrlHeld.value || hHeld.value));

function say(text: string, bad = false, count = '') { message.value = text; messageBad.value = bad; stat.value = count; }
function refresh() {
  const hs = listHighlights();
  markCount.value = hs.length;
  const by: Record<string, number> = {};
  for (const h of hs) by[h.style.key] = (by[h.style.key] ?? 0) + 1;
  marksByKey.value = by;
  handCount.value = handPointsToUndo();
  shown.value = highlightsShown();
  mec.value = isMec();
  noTrace.value = traceOffReason();
  if (mec.value) { labCounts.value = mecCounts(); somaAt.value = somaXyz(); startAt.value = startXyz(); }
}
// A lab mark is dropped as a point (one click), or highlighted as a stretch
// in its color (Ames 2026-10-24: "an option to do this with highlight mode in
// addition to annotation layers"). A stretch goes in a highlight layer of its
// own, "True End highlight", so the lab's layer keeps only its points; a
// stretch made with two clicks also drops the point at the second click.
const LAB_AS_KEY = 'nge_highlight_lab_as';
const labAs = ref<'point' | 'stretch'>((() => { try { return localStorage.getItem(LAB_AS_KEY) === 'stretch' ? 'stretch' : 'point'; } catch { return 'point'; } })());
function setLabAs(v: 'point' | 'stretch') {
  labAs.value = v;
  try { localStorage.setItem(LAB_AS_KEY, v); } catch { /* private mode */ }
}
const picked = () => allStyles.value.find(s => s.key === styleKey.value) ?? styles.value[0];
/** The count at the foot of the box: the picked color's own. A color that
 *  draws into a lab layer on MEC counts that layer's points, as its chip and
 *  the layer list do; the total of Highlight marks read 2816 beside a Checked
 *  of 2828 (toknow, report 708; Ames 2026-12-07: "go for 708"). */
const footCount = computed(() => {
  const s = picked();
  const lab = mec.value ? (s.lab ? MEC_KINDS.find(k => k.key === s.key) : MEC_KINDS.find(k => layerKey(k.layer) === layerKey(s.layer))) : undefined;
  if (lab) return { n: labCounts.value[lab.key] ?? 0, label: s.label };
  return { n: marksByKey.value[s.key] ?? 0, label: s.label };
});
/** The lab mark picked, when its marks are stretches. */
const stretchKind = () => { const s = picked(); return s.lab && labAs.value === 'stretch' && !noTrace.value ? s : null; };
const styleOf = (): HighlightStyle => {
  const k = stretchKind();
  return k ? { key: `${k.key}:hl`, label: k.label, layer: `${k.label} highlight`, color: k.color } : picked();
};
/** One click drops a mark: a lab point, or anywhere the server can't trace
 *  (MEC), a highlight spot. */
// Come back is one click (Ames 2026-11-16: "a Special mode of one click and
// it will highlight a zone around that click"): a spot, lit around it.
const isOneClickStyle = (s: { key: string; label: string } | undefined) => !!s && (s.key === 'c_comeback' || s.label.trim().toLowerCase() === 'come back');
const labOn = computed(() => spotsOnly.value || isOneClickStyle(allStyles.value.find(s => s.key === styleKey.value))
  || (!!allStyles.value.find(s => s.key === styleKey.value)?.lab && labAs.value === 'point'));
/** Chain is on: Two points' stretches, joined end to end. Not for lab marks. */
const chainOn = computed(() => clickMode.value === 'chain' && !labOn.value && !picked().lab);
/** Point is on: a click drops a plain point. */
/** MEC can't trace (toknow, report 684): its Click row still offers the two
 *  ways that need no tracing, One click (a spot) and Point. */
const mecClicks = computed(() => !!noTrace.value && !picked().lab && !isOneClickStyle(allStyles.value.find(s => s.key === styleKey.value)));
// Point only with its setting on (Ames 2026-12-05); MEC always has it, as it can't trace.
const clickModes = computed<ClickMode[]>(() => (mecClicks.value ? (meshTrace.value ? ['two', 'chain', 'one', 'point'] : ['one', 'point']) : CLICK_MODES.filter(m => m !== 'point' || highlightPointOn())));
const shownMode = computed<ClickMode>(() => (clickModes.value.includes(clickMode.value) ? clickMode.value : clickModes.value[0]));
const pointOn = computed(() => clickMode.value === 'point' && clickModes.value.includes('point') && (!labOn.value || mecClicks.value) && !picked().lab);
/** On MEC with the mesh path, One click is still a spot: spreading along the
 *  branch needs the server. */
const meshSpot = computed(() => meshTrace.value && mecClicks.value && shownMode.value === 'one' && oneWay.value === 'around');
/** One click's switch shows: not for lab marks, nor where nothing can trace. */
const oneWayShown = computed(() => shownMode.value === 'one' && !labOn.value && !picked().lab && (!noTrace.value || meshTrace.value));
/** To soma is the Click: one click colors back to the soma. */
const somaMode = computed(() => oneWayShown.value && oneWay.value === 'toward');
/** One click, Beyond: everything past the click, away from the soma. */
const beyondMode = computed(() => oneWayShown.value && oneWay.value === 'away');
const clickGrid = computed(() => (mecClicks.value ? { gridTemplateColumns: 'repeat(2, 1fr)' } : undefined));
const clickWord = computed(() => (isTouchRef.value ? 'Tap' : 'Ctrl + click'));
/** Each Click button says what it does (toknow, report 677). */
function clickTip(m: ClickMode): string {
  const w = clickWord.value;
  if (m === 'two' && meshTrace.value) return `${w} where a stretch starts, then where it ends. Pyr follows the cell's 3D mesh between them, so show the cell in 3D first.`;
  if (m === 'chain' && meshTrace.value) return `${w} point after point, each colored back along the 3D mesh to the one before. Done or Esc ends it.`;
  if (m === 'two') return `${w} where a stretch starts, then where it ends. The branch between them is colored.`;
  if (m === 'chain') return `${w} point after point. Each one colors the branch back to the one before. Done or Esc ends it.`;
  if (m === 'one' && meshTrace.value && mecClicks.value) return `${w} once. The switch below picks what it colors: a spot, the way to the soma, or all beyond.`;
  if (m === 'one' && mecClicks.value) return `${w} to mark a spot in the color. MEC can't trace along a cell yet, so it is a spot, not a stretch.`;
  if (m === 'one') return `${w} once: the branch around it is colored, as far as Spread each way.`;
  return `${w} to drop a plain point. The cell is not colored.`;
}
const rgbOf = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',');

const TRACE_LIMIT_MS = 60000;
let stopTrace: (() => void) | null = null;
function stopTracing() { stopTrace?.(); }

// ── Chain ────────────────────────────────────────────────────────────────
// Each point after the first is joined to the one before by a straight line
// at once (like neuroglancer's line tool), and its stretch joins a queue that
// traces one at a time in the background. The line gives way to the colored
// stretch when it lands; earlier stretches keep their color.
interface ChainSeg {
  a: Pick; b: Pick; style: HighlightStyle;
  /** Its straight line's id in the start layer. */
  line: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'dropped';
  /** The mark it became, so Undo can take it. */
  mark?: string;
  /** The chain's first stretch. */
  first?: boolean;
}
/** The points of the chain being made: each one's gem, and the stretch that
 *  joins it to the point before (none for the first). Only the newest point
 *  shows its gem: a gem at every point hid the cell when zoomed out (Ames
 *  2026-12-01). */
const chainPts = ref<{ pick: Pick; gem: string; seg: ChainSeg | null }[]>([]);
/** Gems shown and taken away one after another, so a gem whose layer is still
 *  loading is never added after it was to go. */
let gemJobs: Promise<void> = Promise.resolve();
function showGem(p: { pick: Pick; gem: string }, style: ReturnType<typeof styleOf>) {
  gemJobs = gemJobs.then(() => showChainPoint(p.gem, p.pick, style)).catch(e => console.warn('[highlight] chain point failed:', e));
}
function hideGem(gem: string) {
  removeChainGuide(gem);
  gemJobs = gemJobs.then(() => removeChainGuide(gem));
}
/** Stretches still waiting or being traced. */
const chainPending = ref(0);
let chainQueue: ChainSeg[] = [];
let chainNow: ChainSeg | null = null;
let guideN = 0;
function updatePending() {
  chainPending.value = chainQueue.filter(s => s.state === 'queued').length + (chainNow?.state === 'running' ? 1 : 0);
}
function placeChain(pick: Pick) {
  const style = styleOf();
  let prev = chainPts.value[chainPts.value.length - 1];
  // A point on another cell starts a new chain there.
  let newCell = false;
  if (prev && prev.pick.root !== pick.root) { dropChainPoints(); prev = undefined as any; newCell = true; }
  const gem = `hl-chain-p-${++guideN}`;
  if (prev) hideGem(prev.gem);
  showGem({ pick, gem }, style);
  if (!prev) {
    chainPts.value = [{ pick, gem, seg: null }];
    first.value = pick;
    say(newCell ? `A new cell, so a new chain starts here. ${clickWord.value} the next spot.` : `Chain started. ${clickWord.value} the next spot.`);
    return;
  }
  const seg: ChainSeg = { a: prev.pick, b: pick, style, line: `hl-chain-l-${guideN}`, state: 'queued', first: !prev.seg };
  void showChainLine(seg.line, prev.pick, pick, style).catch(e => console.warn('[highlight] chain line failed:', e));
  chainPts.value = [...chainPts.value, { pick, gem, seg }];
  first.value = pick;
  say('');
  chainQueue.push(seg);
  updatePending();
  void runChain();
}
let chainRunning = false;
async function runChain() {
  if (chainRunning) return;
  chainRunning = true;
  let failed = false;
  try {
    while (chainQueue.length) {
      const seg = chainQueue.shift()!;
      if (seg.state !== 'queued') continue;
      seg.state = 'running';
      chainNow = seg;
      updatePending();
      const before = latestHighlightMark();
      let timer = 0;
      try {
        const limit = new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new Error('The server took too long on one stretch of the chain, so it was not marked.')), TRACE_LIMIT_MS);
        });
        await Promise.race([addHighlight(seg.a, seg.b, seg.style, () => seg.state === 'running'), limit]);
        const after = latestHighlightMark();
        const made = after && after !== before ? after : undefined;
        if (seg.state === 'running') {
          seg.state = 'done'; seg.mark = made;
          // The chain's first stretch carries its first click too.
          addClickPoints(seg.style, before, seg.first ? [seg.a, seg.b] : [seg.b]);
        }
        else if (made) removeHighlightMark(made);   // undone while it was traced
      } catch (e: any) {
        if (seg.state === 'running') {
          seg.state = 'failed';
          failed = true;
          const text = String(e?.message || '');
          say(/HTTP error 0|Network or CORS|Failed to fetch/i.test(text)
            ? 'The server did not answer, so one stretch of the chain was not marked.'
            : text || 'One stretch of the chain could not be marked.', true);
        }
      } finally {
        clearTimeout(timer);
        chainNow = null;
      }
      removeChainGuide(seg.line);
      updatePending();
      refresh();
    }
  } finally {
    chainRunning = false;
  }
  if (!failed && !messageBad.value) say(chainPts.value.length ? `All marked. ${clickWord.value} the next spot, or Done.` : 'Chain marked.');
}
/** Take the chain's points away; stretches already placed go on being traced. */
function dropChainPoints() {
  for (const p of chainPts.value) hideGem(p.gem);
  chainPts.value = [];
}
/** End the chain (Done, or Esc). Its stretches stay. */
function endChain() {
  const n = chainPts.value.length;
  dropChainPoints();
  first.value = null;
  say(chainPending.value ? 'Chain done. Its last stretches are still being traced.' : n > 1 ? 'Chain done.' : 'Chain cleared.');
}
/** Undo in a chain: the last point goes, with its stretch, traced or not. */
function undoChainPoint() {
  const pts = chainPts.value;
  const last = pts[pts.length - 1];
  if (!last) return;
  hideGem(last.gem);
  const before = pts[pts.length - 2];
  if (before) showGem(before, styleOf());
  const seg = last.seg;
  if (seg) {
    removeChainGuide(seg.line);
    if (seg.state === 'done' && seg.mark) removeHighlightMark(seg.mark);
    // A waiting one is skipped; one being traced is taken away when it lands.
    seg.state = 'dropped';
  }
  chainPts.value = pts.slice(0, -1);
  first.value = chainPts.value.length ? chainPts.value[chainPts.value.length - 1].pick : null;
  updatePending();
  refresh();
  say(chainPts.value.length ? 'Removed the last point.' : 'Chain cleared.');
}
/** Clear all: nothing still queued may land afterward. */
function dropChainQueue() {
  for (const s of chainQueue) s.state = 'dropped';
  if (chainNow) chainNow.state = 'dropped';
  chainQueue = [];
  updatePending();
}
// Whatever drops the start point (Cancel, a lab mark picked) ends the chain.
watch(first, v => { if (!v && chainPts.value.length) dropChainPoints(); });

async function place(x: number, y: number) {
  if (busy.value) return;
  const pick = pickUnderMouse();
  if ('error' in pick) { say(pick.error, true); return; }
  if (pointParticlesOn()) runParticleBurst(x, y, rgbOf(styleOf().color));
  lastRoot.value = pick.root;
  const style = styleOf();
  if (!style.lab && (spotsOnly.value || meshSpot.value || isOneClickStyle(style)) && !pointOn.value) {
    const before = latestHighlightMark();
    try { await addHighlightSpot(pick, style); addClickPoints(style, before, [pick]); refresh(); say(`${style.label} spot placed.`); }
    catch (e: any) { say(e?.message || 'Could not place that spot.', true); }
    return;
  }
  if (pointOn.value && !first.value) {
    try { await addPlainPoint(pick, style); refresh(); say(`${style.label} point placed.`); }
    catch (e: any) { say(e?.message || 'Could not place that point.', true); }
    return;
  }
  if (!style.lab && oneClick.value && !first.value && !somaMode.value && !beyondMode.value) {
    const before = latestHighlightMark();
    if (await trace(wanted => addHighlightAround(pick, style, spotUm.value * 1000).then(n => (wanted() ? n : 0)), 'pieces')) addClickPoints(style, before, [pick]);
    return;
  }
  if (style.lab) {
    try {
      await addLabMark(pick, style);
      const wasAis = style.key === 'mec:ais';
      refresh();
      if (style.key === 'mec:soma') {
        say(`Soma marked at ${somaAt.value?.join(', ') ?? 'this point'}. Next: the AIS.`);
        if (!labCounts.value['mec:ais']) styleKey.value = 'mec:ais';
      } else if (wasAis && labCounts.value['mec:ais'] === 1) {
        say('AIS marked. Next: Color the axon, then mark each of its ends.');
        styleKey.value = 'mec:end';
      } else say(`${style.label} marked.`);
    } catch (e: any) { say(e?.message || 'Could not place that mark.', true); }
    return;
  }
  if (chainOn.value && !branchWay.value) { placeChain(pick); return; }
  // To soma in one click: the click is the start, and To soma runs at once.
  if ((somaMode.value || beyondMode.value) && !branchWay.value) {
    first.value = pick;
    try { showStartMarker(pick, style); } catch (e) { console.warn('[highlight] start marker failed:', e); }
    await markBranch(somaMode.value ? 'toward' : 'away');
    return;
  }
  if (!first.value) {
    first.value = pick;
    try { showStartMarker(pick, styleOf()); } catch (e) { console.warn('[highlight] start marker failed:', e); }
    say(isTouchRef.value ? 'Start placed. Tap another spot to highlight between.' : 'Start placed. Ctrl + click another spot to highlight between.');
    return;
  }
  const a = first.value;
  // One more click was asked for, to say which side the soma is on.
  const way = branchWay.value;
  if (way) {
    branchWay.value = null;
    first.value = null;
    try { showEndMarker(pick); } catch (e) { console.warn('[highlight] end marker failed:', e); }
    const before = latestHighlightMark();
    if (await trace(wanted => addBranchHighlight(a, way, style, pick, wanted), 'pieces')) addClickPoints(style, before, [a]);
    return;
  }
  first.value = null;
  try { showEndMarker(pick); } catch (e) { console.warn('[highlight] end marker failed:', e); }
  const kind = stretchKind();
  const before = latestHighlightMark();
  const ok = await trace(wanted => addHighlight(a, pick, style, wanted), 'points');
  if (ok) addClickPoints(style, before, [a, pick]);
  // A lab stretch ends at its mark: the point goes where the stretch ends.
  if (ok && kind) {
    try { await addLabMark(pick, kind); refresh(); } catch (e) { console.warn('[highlight] lab point failed:', e); }
  }
}

// ── To soma, and Beyond ───────────────────────────────────────────────────
// With one point placed: To soma marks the way back to the soma, Beyond
// marks every branch on the far side of the point (Krzysztof Kruk's idea,
// after the first EyeWire's highlight parents and children). When the soma
// is not known, one more click on the soma side says which way is which.
async function markBranch(way: BranchWay) {
  const a = first.value;
  if (!a || busy.value) return;
  try {
    first.value = null;
    const style = styleOf(), before = latestHighlightMark();
    if (await trace(wanted => addBranchHighlight(a, way, style, undefined, wanted), 'pieces', true)) addClickPoints(style, before, [a]);
  } catch (e) {
    if (!(e instanceof NeedsSomaSide)) throw e;
    // Keep the point, and wait for the click that orients it.
    first.value = a;
    branchWay.value = way;
    try { showStartMarker(a, styleOf()); } catch { /* shown already */ }
    say('');   // the line under the buttons asks for the soma
  }
}

/** Color everything beyond the AIS: the axon. */
async function colourAxon() {
  if (busy.value) return;
  await trace(async wanted => {
    const n = await addAxonHighlight(workingRoot(lastRoot.value), wanted);
    doneText.value = 'Axon colored. Now mark each of its ends.';
    return n;
  }, 'pieces');
}
// A lab mark is one click: a start point left from a stretch is dropped.
watch(styleKey, () => { if (labOn.value && first.value && !busy.value) { first.value = null; branchWay.value = null; clearStartMarker(); } });
// One picked lab mark for this box and the Cell Library's Marks.
watch(styleKey, k => { const lab = k.startsWith('mec:') ? k : null; if (sharedLabPick.value !== lab) sharedLabPick.value = lab; }, { immediate: true });
watch(sharedLabPick, k => { if (k && k !== styleKey.value) styleKey.value = k; });

// The ask for the soma lights up as it arrives: one head of light laps its
// border and a few sparks leave it, in the soma layer's amber. Once.
const askEl = ref<HTMLElement | null>(null);
watch(branchWay, async way => {
  if (!way) return;
  await nextTick();
  const el = askEl.value;
  if (!el || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  try {
    runPanelLap(el);
    const r = el.getBoundingClientRect();
    runParticleBurst(r.left + 18, r.top + r.height / 2, '255,210,77');
  } catch (e) { console.warn('[highlight] ask animation failed:', e); }
});

/**
 * Run one marking job behind the search band, with the same limits whatever
 * is being marked. The request has no time limit of its own, so a server
 * that never answers left the panel on "Tracing" for good (Krzysztof
 * 2026-10-02): give up after TRACE_LIMIT_MS, or when the player presses
 * Stop. `passSomaAsk` lets the "soma not known" answer through to the caller.
 */
async function trace(job: (stillWanted: () => boolean) => Promise<number>, unit: string, passSomaAsk = false): Promise<boolean> {
  busy.value = true;
  say('');   // the band at the foot of the box says it is tracing
  let wanted = true;
  let timer = 0;
  let asked: NeedsSomaSide | null = null;
  let ok = false;
  doneText.value = '';
  const gaveUp = new Promise<never>((_, reject) => {
    stopTrace = () => reject(new Error('Stopped. Nothing was marked.'));
    timer = window.setTimeout(() => reject(new Error('The server took too long. Nothing was marked. Try again, or pick two closer points.')), TRACE_LIMIT_MS);
  });
  try {
    const n = await Promise.race([job(() => wanted), gaveUp]);
    // The band announces it first; closeBand() then writes the footer line.
    doneStat.value = `${n.toLocaleString()} ${n === 1 ? unit.replace(/s$/, '') : unit}`;
    traceOk = n > 0;
    ok = traceOk;
    if (!traceOk) say(doneText.value || 'Highlight complete', false, doneText.value ? '' : doneStat.value);
  } catch (e: any) {
    if (passSomaAsk && e instanceof NeedsSomaSide) asked = e;
    else {
      const text = String(e?.message || '');
      say(/HTTP error 0|Network or CORS|Failed to fetch/i.test(text)
        ? 'The server did not answer, so nothing was marked. Try again in a moment.'
        : text || 'Could not mark that stretch.', true);
    }
  } finally {
    wanted = false;
    stopTrace = null;
    clearTimeout(timer);
    busy.value = false;
    // The clicked point stays in sight after its mark is made, until the next
    // point is placed (Ames 2026-10-10). A mark that failed leaves nothing.
    if (!asked && !ok) clearStartMarker();
    refresh();
  }
  if (asked) throw asked;
  return ok;
}

function isTypingTarget(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}
// A quick tap of H closes the mode, as it opened it (synapse123, report 660;
// Ames 2026-12-01). Held, or with a click while it is down, H places points.
const TAP_MS = 350;
let hDownAt = 0;
function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Control' || e.key === 'Meta') { ctrlHeld.value = true; return; }
  // Shift+H opens and closes the mode (ExtensionBar): not a held H.
  if (isTypingTarget(e) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (e.key === 'h' || e.key === 'H') {
    e.stopImmediatePropagation();
    e.preventDefault();
    if (!e.repeat) hDownAt = hHeld.value ? 0 : e.timeStamp;
    hHeld.value = true;
  } else if (e.key === 'Escape' && first.value) {
    if (chainOn.value) endChain(); else cancelPick();
  } else if ((e.key === 's' || e.key === 'S' || e.key === 'b' || e.key === 'B') && first.value && !busy.value && !branchWay.value && !labOn.value && !chainOn.value && (!noTrace.value || meshTrace.value)) {
    // S for To soma, B for Beyond, while their buttons show (Ames 2026-11-13).
    // Only then: S and B keep their usual jobs the rest of the time.
    e.stopImmediatePropagation();
    e.preventDefault();
    void markBranch(e.key.toLowerCase() === 's' ? 'toward' : 'away');
  }
}
function onKeyUp(e: KeyboardEvent) {
  if (e.key === 'Control' || e.key === 'Meta') { ctrlHeld.value = false; return; }
  if (e.key === 'h' || e.key === 'H') {
    if (!isTypingTarget(e)) e.stopImmediatePropagation();
    const tapped = hDownAt > 0 && e.timeStamp - hDownAt < TAP_MS && !isTypingTarget(e);
    hDownAt = 0;
    hHeld.value = false;
    if (tapped) emit('hide');
  }
}
const onBlur = () => { ctrlHeld.value = false; hHeld.value = false; hDownAt = 0; };
const inViewer = (t: HTMLElement | null) =>
  !t?.closest?.('.nge-hl-panel') && !!t?.closest?.('.neuroglancer-rendered-data-panel, .neuroglancer-panel');
// Ctrl+click (Cmd+click on a Mac) or H+click places a point. A plain click
// or drag is left alone, so the view can be turned and moved between the
// two points (Ames 2026-10-01). Capture phase: neuroglancer handles
// mousedown itself, and Ctrl+click is otherwise its "annotate" gesture.
// Merge, Cut and Find Path place their own points with Ctrl+click. With one
// of them open, that click is theirs: this box took it, so merging and
// cutting did nothing while Highlight was open (annkri 2026-10-06). H+click
// still places a highlight point, so both can be used side by side.
const editToolOpen = () => !!document.querySelector('.graphene-tool-status');
let toldAboutH = false;
function onPointerCapture(e: PointerEvent) {
  hDownAt = 0;  // a click while H is down: not a tap
  if (e.button !== 0 || !(e.ctrlKey || e.metaKey || hHeld.value)) return;
  if (!inViewer(e.target as HTMLElement | null)) return;
  if (!hHeld.value && editToolOpen()) {
    if (!toldAboutH) { toldAboutH = true; say('Merge or Cut is open, so Ctrl+click goes to it. Hold H and click to highlight.'); }
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  void place(e.clientX, e.clientY);
}
// On a Mac, Ctrl+click also asks for the context menu.
function onContextMenu(e: MouseEvent) {
  if (e.ctrlKey && !editToolOpen() && inViewer(e.target as HTMLElement | null)) { e.preventDefault(); e.stopPropagation(); }
}
/** Drop the start point of the mark being made; finished marks are untouched. */
function cancelPick() {
  first.value = null;
  branchWay.value = null;
  clearStartMarker();
  say('Cancelled. Your finished marks are untouched.');
}
function undo() {
  if (chainPts.value.length) { undoChainPoint(); return; }
  if (first.value) { first.value = null; branchWay.value = null; clearStartMarker(); say('Start point cleared.'); return; }
  say(undoHighlight() ? 'Removed the last mark.' : 'Nothing to undo.');
  refresh();
}
// Clear all asks first, in Pyr's own red confirm box with Cancel picked
// (Ames 2026-11-13: "should have an are you sure warning"). The browser's
// own box was easy to click through.
const clearAsk = ref(0);
function clearAll() {
  const n = listHighlights().filter(m => !m.style.lab).length;
  if (!n) { say(markCount.value ? 'Clear all leaves the lab marks. Undo or the annotation list removes one.' : 'Nothing to clear.'); return; }
  clearAsk.value = n;
}
function clearAllYes() {
  clearAsk.value = 0;
  dropChainQueue();
  clearHighlights();
  first.value = null;
  clearStartMarker();
  say('All marks removed.');
  refresh();
}

let stopLayerWatch = () => { /* set on mount */ };
// Points placed by hand in the lab's layers count too.
let countTimer: ReturnType<typeof setInterval> | undefined;
// A touch screen has no Ctrl: while this box is open one tap places a point,
// as Ctrl+click does (report 135). With Merge, Cut or Find Path open the tap
// is theirs, as Ctrl+click is.
let stopTouchTaps = () => { /* set on mount */ };

// ── The colour and the layer tab go together on MEC (Nseraf, report 295:
// "when I change a colour in highlight it also changes the annotation tab
// and vice versa"). Picking a colour selects its layer's tab, when the view
// has it; clicking a mark's tab picks its colour.
/** The layer a colour's points go in, when the view has it. */
function layerOfStyle(key: string): any {
  const v = (window as any).viewer;
  const s = allStyles.value.find(x => x.key === key);
  if (!v || !s) return null;
  return (v.layerManager.managedLayers as any[]).find(l => !l.archived
    && (s.lab ? mecKindOfLayer(l.name)?.key === s.key : l.name === s.layer)) ?? null;
}
watch(styleKey, k => {
  if (!mec.value) return;
  try {
    const v = (window as any).viewer;
    const ml = layerOfStyle(k);
    if (ml && v.selectedLayer.layer !== ml) v.selectedLayer.layer = ml;
  } catch { /* no viewer yet */ }
});
function onSelectedLayer() {
  if (!mec.value) return;
  const name = (window as any).viewer?.selectedLayer?.layer?.name;
  if (!name) return;
  // Your Checked paints into the lab's Checked layer: that layer coming up
  // (a chain's first click selects it) keeps your color, never swaps it for
  // the lab's one click mark (Ames 2026-12-08: Chain went back to one point).
  const mine = styles.value.find(x => x.key === styleKey.value);
  if (mine && layerKey(mine.layer) === layerKey(name)) return;
  const lab = mecKindOfLayer(name);
  const s = lab ? allStyles.value.find(x => x.key === lab.key) : styles.value.find(x => x.layer === name);
  if (s && s.key !== styleKey.value) styleKey.value = s.key;
}
let stopSelectedWatch = () => { /* set on mount */ };
onMounted(() => {
  try {
    const sel = (window as any).viewer.selectedLayer.changed;
    sel.add(onSelectedLayer);
    stopSelectedWatch = () => sel.remove(onSelectedLayer);
    // A tab picked while Highlight was off wins when it comes back on: the
    // colour follows the tab, never the tab the old colour (Nseraf #477,
    // 2026-11-11: "it is back on the tab I left it").
    onSelectedLayer();
  } catch { /* no viewer yet */ }
  // Opening Highlight closes Find Path, whose Ctrl+click would otherwise take
  // every point (Ames 2026-10-18: "highlight doesn't work"). Merge and Cut
  // stay open, with H+click for highlights.
  if (document.querySelector('.graphene-find-path')) exitGrapheneTool();
  // Opening Highlight shows your highlights (Ames 2026-11-24: it kept opening
  // on Hide). Hide still works while the box is open.
  if (!highlightsShown()) setShown(true);
  refresh();
  stopTouchTaps = claimTouchTaps((x, y) => (editToolOpen() ? null : () => { void place(x, y); }));
  stopLayerWatch = onLayersChanged(() => { shown.value = highlightsShown(); refresh(); });
  countTimer = setInterval(() => { if (mec.value || isMec()) refresh(); }, 1500);
  requestAnimationFrame(() => { if (panelEl.value) runPanelTrace(panelEl.value); });
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('pointerdown', onPointerCapture, true);
  window.addEventListener('contextmenu', onContextMenu, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', clampPos);
  requestAnimationFrame(clampPos);
  clearTimer = setInterval(clearOfLibrary, 700);
});
onBeforeUnmount(() => {
  stopSelectedWatch();
  stopLayerWatch();
  stopTouchTaps();
  if (countTimer) clearInterval(countTimer);
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('keyup', onKeyUp, true);
  window.removeEventListener('pointerdown', onPointerCapture, true);
  window.removeEventListener('contextmenu', onContextMenu, true);
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('resize', clampPos);
  if (clearTimer) clearInterval(clearTimer);
  stopLoader();
  if (traceTimer) clearInterval(traceTimer);
  document.body.classList.remove('nge-hl-tracing');
  clearStartMarker(true);
  clearLatestHighlight();
  document.body.classList.remove('nge-highlight-armed');
});
</script>

<template>
  <Teleport to="body">
    <div ref="panelEl" class="nge-hl-panel" :class="{ 'nge-hl-panel--placed': pos, 'nge-hl-panel--dragging': dragging, 'nge-hl-panel--slim': slim }" :style="posStyle" role="dialog" aria-label="Highlight mode" @mousedown="onPanelMouseDown">
      <!-- Slim: one row. Drag it by any empty part. -->
      <div v-if="slim" class="nge-hl-slim" title="Drag to move">
        <span class="nge-hl-grip" aria-hidden="true">⠿</span>
        <button class="nge-hl-caret" type="button" title="Open the full Highlight box" aria-label="Open the full Highlight box" @click="setSlim(false)">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <span class="nge-hl-dots" role="radiogroup" aria-label="Mark as">
          <button
            v-for="s in allStyles" :key="s.key" type="button" role="radio" class="nge-hl-dot"
            :class="{ 'nge-hl-dot--on': styleKey === s.key }" :style="{ '--hl': s.color }"
            :aria-checked="styleKey === s.key ? 'true' : 'false'" :title="s.label" :aria-label="s.label"
            @click="styleKey = s.key"
          ></button>
        </span>
        <button v-if="first && chainOn" class="nge-hl-btn nge-hl-btn--sm nge-hl-btn--armed" type="button" @click="endChain"
                title="End this chain. Its stretches stay. (Esc)">Done</button>
        <button v-else-if="first" class="nge-hl-btn nge-hl-btn--sm nge-hl-btn--armed" type="button" :disabled="busy" @click="cancelPick"
                title="Drop the start point you placed. Finished marks stay. (Esc)">Cancel</button>
        <button v-else-if="busy" class="nge-hl-btn nge-hl-btn--sm" type="button" @click="stopTracing"
                title="Stop waiting for this path. Nothing is marked.">Stop</button>
        <template v-if="first && !busy && !branchWay && !labOn && !chainOn && (!noTrace || meshTrace)">
          <button class="nge-hl-btn nge-hl-btn--sm" type="button" title="Mark the way from this point back to the soma. (S)" @click="markBranch('toward')">To soma</button>
          <button class="nge-hl-btn nge-hl-btn--sm" type="button" title="Mark every branch beyond this point, away from the soma. Where two cells are wrongly joined, the other cell can be marked too. (B)" @click="markBranch('away')">Beyond</button>
        </template>
        <span class="nge-hl-slim-step" :class="{ 'nge-hl-bad': messageBad }" :title="slimStep">{{ busy ? 'Tracing' : slimStep }}</span>
        <button class="nge-hl-btn nge-hl-btn--sm" type="button" :disabled="busy || (!markCount && !handCount && !first)" :title="chainPts.length ? 'Remove the last point of the chain, and its stretch.' : 'Remove the last mark.'" @click="undo">Undo</button>
        <span class="nge-hl-count" :title="`${footCount.n} ${footCount.label}`">{{ footCount.n }}</span>
        <button class="nge-hl-close" type="button" aria-label="Close" @click="emit('hide')">×</button>
      </div>
      <template v-else>
      <div class="nge-hl-head" title="Drag to move" @mousedown="startDrag">
        <!-- The slim button stays at the left, where it is in the slim strip (toknow, report 283). -->
        <button class="nge-hl-caret" type="button" title="Shrink to a slim strip" aria-label="Shrink to a slim strip" @mousedown.stop @click="setSlim(true)">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <span class="nge-hl-title">Highlight</span>
        <!-- What each option does, as pictures (Ames 2026-12-01, instead of two paragraphs). -->
        <button class="nge-hl-info" type="button" title="What each Highlight option does" aria-label="What each Highlight option does" @mousedown.stop @click="helpOpen = true">i</button>
        <HighlightHelp v-if="helpOpen" :touch="isTouchRef" :color="styleOf().color" @hide="helpOpen = false" />
        <button class="nge-hl-close" aria-label="Close" @click="emit('hide')">×</button>
      </div>
      <button v-if="mec" type="button" class="nge-hl-how nge-hl-how--fold" :class="{ 'nge-hl-how--shut': howShut }" :aria-expanded="howShut ? 'false' : 'true'"
              :title="howShut ? 'Show how to use this box' : 'Fold this away'" @click="toggleHow">
        <span class="nge-hl-colors-chev" :class="{ 'nge-hl-colors-chev--shut': howShut }" aria-hidden="true">▾</span>
        <span class="nge-hl-how-text">
          Pick a lab mark, then {{ isTouchRef ? 'tap' : 'Ctrl + click' }} the cell to drop it.
          <template v-if="meshTrace">Or pick a highlight color and mark a stretch along the 3D mesh.</template>
          <template v-else-if="noTrace">Or pick a highlight color to mark a spot.<br v-if="!howShut"><span class="nge-hl-dim">{{ noTrace }}</span></template>
          <template v-else>Or pick a highlight color and mark a checked stretch.</template>
        </span>
      </button>
      <div v-if="mec" class="nge-hl-mec">
        <div class="nge-hl-mec-head">
          <button type="button" class="nge-hl-colors-head nge-hl-lab-head" :aria-expanded="labShut ? 'false' : 'true'" aria-controls="nge-hl-lab"
                  :title="labShut ? 'Show the lab marks' : 'Fold away the lab marks'" @click="toggleLab">
            <span class="nge-hl-colors-chev" :class="{ 'nge-hl-colors-chev--shut': labShut }" aria-hidden="true">▾</span>Lab marks
          </button><span class="nge-hl-mec-sub">axon first</span>
          <div v-if="!noTrace" class="nge-hl-switch nge-hl-mec-as" role="radiogroup" aria-label="Lab marks as" :data-on="labAs === 'point' ? 'show' : 'hide'"
               title="Point: one click drops the lab's mark. Stretch: highlight a stretch in the mark's color, and its end gets the mark.">
            <button type="button" role="radio" :aria-checked="labAs === 'point' ? 'true' : 'false'" class="nge-hl-switch-opt" @click="setLabAs('point')">Point</button>
            <button type="button" role="radio" :aria-checked="labAs === 'stretch' ? 'true' : 'false'" class="nge-hl-switch-opt" @click="setLabAs('stretch')">Stretch</button>
          </div>
        </div>
        <div v-show="!labShut" id="nge-hl-lab" class="nge-hl-styles" role="radiogroup" aria-label="Lab mark">
          <span
            v-for="s in labStyles" :key="s.key" role="radio" tabindex="0" :aria-checked="styleKey === s.key ? 'true' : 'false'"
            class="nge-hl-style" :class="{ 'nge-hl-style--on': styleKey === s.key }" :style="{ '--hl': s.color }" :title="hintOf(s.key)"
            @click="styleKey = s.key" @keydown.enter.prevent="styleKey = s.key" @keydown.space.prevent="styleKey = s.key"
          >
            <span class="nge-hl-swatch nge-hl-swatch--fixed"></span>
            {{ s.label }}
            <span class="nge-hl-mec-n" :aria-label="`${labCounts[s.key] ?? 0} placed`">{{ labCounts[s.key] ?? 0 }}</span>
          </span>
        </div>
        <p v-if="!labShut" class="nge-hl-mec-hint">{{ noTrace && !picked().lab && (spotsOnly || meshSpot) ? (pointOn ? 'A highlight color is picked: one click drops a plain point.' : 'A highlight color is picked: one click marks a spot.') : labOn && styleKey === 'mec:soma' && somaAt ? `Soma at ${somaAt.join(', ')}. Click again to move it.` : labOn ? hintOf(styleKey) : stretchKind() ? `${hintOf(styleKey)} Click where the stretch starts, then its end: the end gets the mark.` : 'A highlight color is picked: clicks mark a stretch.' }}</p>
        <div v-if="!labShut && styleKey === 'mec:soma' && startAt" class="nge-hl-mec-actions">
          <button class="nge-hl-btn" type="button" title="Move the view to the cell's starting point, to see it is in the soma." @click="lookAtStart">Go to the starting point</button>
          <button class="nge-hl-btn nge-hl-btn--ok" type="button" :disabled="busy" title="Put the Soma mark where the crosshairs are. Go to the starting point first to use the nucleus." @click="confirmSoma">{{ somaAt ? 'Move soma here' : 'Confirm soma here' }}</button>
        </div>
        <div v-else-if="!labShut" class="nge-hl-mec-actions">
          <button v-if="!noTrace" class="nge-hl-btn" type="button" :disabled="busy || !labCounts['mec:ais']" @click="colourAxon"
                  :title="labCounts['mec:ais'] ? 'Color everything beyond the AIS, away from the soma: the axon.' : 'Mark the AIS first: the axon is everything beyond it.'">Color the axon</button>
        </div>
      </div>
      <div v-if="onTeam" class="nge-hl-team" title="Your race team shares these two. Everyone on the team sees what anyone marks, live.">Team highlight, shared with your team</div>
      <button v-if="mec" type="button" class="nge-hl-colors-head" :aria-expanded="colorsShut ? 'false' : 'true'" aria-controls="nge-hl-mine"
              :title="colorsShut ? 'Show your own highlight colors' : 'Fold away your own highlight colors'" @click="toggleColors">
        <span class="nge-hl-colors-chev" :class="{ 'nge-hl-colors-chev--shut': colorsShut }" aria-hidden="true">▾</span>Your colors
      </button>
      <div v-show="!mec || !colorsShut" id="nge-hl-mine" class="nge-hl-styles nge-hl-styles--mine" role="radiogroup" aria-label="Mark as">
        <span
          v-for="s in styles" :key="s.key" role="radio" tabindex="0" :aria-checked="styleKey === s.key ? 'true' : 'false'"
          class="nge-hl-style" :class="{ 'nge-hl-style--on': styleKey === s.key }" :style="{ '--hl': s.color }"
          @click="styleKey = s.key" @keydown.enter.prevent="styleKey = s.key" @keydown.space.prevent="styleKey = s.key"
        >
          <label v-if="!onTeam" class="nge-hl-swatch" :title="`Change the color of ${s.label}`" @click.stop>
            <input type="color" :value="s.color" :aria-label="`Color of ${s.label}`" @input="setColor(s, $event)" />
          </label>
          <span v-else class="nge-hl-swatch" style="cursor: default" aria-hidden="true"></span>
          {{ s.label }}
          <button v-if="isCustom(s) && styleKey === s.key" class="nge-hl-style-x" type="button"
                  :title="`Remove ${s.label} from your colors (marks already made stay)`" :aria-label="`Remove ${s.label}`"
                  @click.stop="removeStyle(s)">×</button>
        </span>
        <button v-if="!onTeam && !adding && styles.length < MAX_HIGHLIGHT_STYLES" class="nge-hl-style nge-hl-style--add" type="button"
                title="Add a color of your own" @click="startAdding">+ Add</button>
      </div>
      <div v-if="adding && !(mec && colorsShut)" class="nge-hl-add">
        <label class="nge-hl-swatch nge-hl-swatch--big" :style="{ '--hl': newColor }" title="Pick the color">
          <input type="color" v-model="newColor" aria-label="New color" />
        </label>
        <input v-model="newName" class="nge-hl-add-name" type="text" maxlength="24" placeholder="Name, e.g. Axon"
               @keydown.stop @keydown.enter.prevent="addStyle" @keydown.esc.prevent="adding = false" />
        <button class="nge-hl-btn" type="button" @click="addStyle">Add</button>
        <button class="nge-hl-btn" type="button" @click="adding = false">Cancel</button>
        <div v-if="addError" class="nge-hl-add-error">{{ addError }}</div>
      </div>
      <!-- One mark placed: say what comes next on a line of its own, and offer
           the way back quietly (Ames 2026-10-27: "click another spot to
           highlight between" and a less bold "cancel this mark"). -->
      <div v-if="first && chainOn" class="nge-hl-next">{{ clickWord }} the next spot. {{ chainPts.length }} {{ chainPts.length === 1 ? 'point' : 'points' }} so far.</div>
      <div v-else-if="first" class="nge-hl-next">{{ isTouchRef ? 'Tap' : 'Ctrl + click' }} another spot to highlight between</div>
      <div class="nge-hl-actions">
        <button v-if="first && chainOn" class="nge-hl-btn nge-hl-btn--main nge-hl-btn--done" @click="endChain"
                title="End this chain. Its stretches stay. (Esc)">Done</button>
        <button v-else-if="first" class="nge-hl-btn nge-hl-btn--quiet" :disabled="busy" @click="cancelPick"
                title="Drop the start point you placed. Finished marks stay. (Esc)">Cancel this mark</button>
        <button v-else-if="busy" class="nge-hl-btn nge-hl-btn--main" @click="stopTracing"
                title="Stop waiting for this path. Nothing is marked.">Stop tracing</button>
        <span v-else class="nge-hl-step">{{ pointOn ? `${clickWord} to drop a point` : labOn ? `${isTouchRef ? 'Tap' : 'Ctrl + click'} to mark ${styleOf().label}` : somaMode ? `${clickWord} a spot to color to the soma` : beyondMode ? `${clickWord} a spot to color all beyond it` : oneClick ? (isTouchRef ? 'Tap the branch' : 'Ctrl + click the branch') : chainOn ? `${clickWord} the first point` : isTouchRef ? 'Tap the start' : 'Ctrl + click the start' }}</span>
        <button class="nge-hl-btn" :disabled="busy || (!markCount && !handCount && !first)" :title="chainPts.length ? 'Remove the last point of the chain, and its stretch.' : 'Remove the last mark.'" @click="undo">Undo</button>
        <button class="nge-hl-btn nge-hl-btn--danger" :disabled="busy || !markCount" @click="clearAll"
                title="Remove every highlight mark in this view. Asks first. Your segments and lab marks stay.">Clear all</button>
        <ConfirmDialog v-if="clearAsk" title="Clear all highlights?" enter-yes
          text="Are you sure you want to clear all highlights in this view? This cannot be undone."
          yes="OK" @yes="clearAllYes" @no="clearAsk = 0" />
      </div>
      <label class="nge-hl-width" title="How far out from the middle of the branch the color reaches. Wider covers thick branches and their spines; narrower keeps the color off neighboring branches.">
        <span>Color reach</span>
        <input type="range" min="0.5" max="8" step="0.5" :value="tintUm" @input="onTintInput" />
        <span class="nge-hl-width-val">{{ tintUm }} <span class="nge-hl-unit">µm</span></span>
      </label>
      <div v-if="!labOn || mecClicks" class="nge-hl-show3d nge-hl-show3d--wrap">
        <div class="nge-hl-switch nge-hl-switch--3" :class="{ 'nge-hl-switch--4': clickModes.length === 4 }" role="radiogroup" aria-label="Click" :data-on="oneClick ? 'hide' : 'show'" :style="clickGrid">
          <button v-for="m in clickModes" :key="m" type="button" role="radio" :aria-checked="shownMode === m ? 'true' : 'false'" :tabindex="shownMode === m ? 0 : -1"
                  class="nge-hl-switch-opt" :title="clickTip(m)" @click="setClickMode(m)"
                  @keydown.right.prevent.stop="stepClickMode(1)" @keydown.left.prevent.stop="stepClickMode(-1)">{{ CLICK_NAMES[m] }}</button>
        </div>
        <div v-if="oneWayShown" class="nge-hl-oneway">
          <span id="nge-hl-oneway-label">One click</span>
          <div class="nge-hl-switch nge-hl-switch--3" role="radiogroup" aria-labelledby="nge-hl-oneway-label">
            <button v-for="w in ONE_WAYS" :key="w" type="button" role="radio" :aria-checked="oneWay === w ? 'true' : 'false'" :tabindex="oneWay === w ? 0 : -1"
                    class="nge-hl-switch-opt" :title="oneWayTip(w)" @click="setOneWay(w)"
                    @keydown.right.prevent.stop="stepOneWay(1)" @keydown.left.prevent.stop="stepOneWay(-1)">{{ ONE_WAY_NAMES[w] }}</button>
          </div>
        </div>
        <p v-if="mecClicks && !meshTrace" class="nge-hl-notrace">Two points, Chain, To soma and Beyond trace along the cell, which MEC can't do yet.</p>
      </div>
      <label v-if="oneClick && !labOn && !meshSpot && !somaMode && !beyondMode" class="nge-hl-width" title="How far along the branch one click colors, each way from the click.">
        <span>Spread</span>
        <input type="range" min="1" max="15" step="1" :value="spotUm" @input="onSpotInput" />
        <span class="nge-hl-width-val">{{ spotUm }} <span class="nge-hl-unit">µm</span></span>
      </label>
      <!-- Dim checked (Ames 2026-11-02: "hide what's done"): Checked stretches
           go a dim grey on the cell, so what is left to check stands out. -->
      <div v-if="!picked().lab" class="nge-hl-show3d" :title="`Dim turns the ${picked().label} stretches a dim gray on the cell, so the rest stands out. With the Lantern on, they stay dim in its light too.`">
        <span id="nge-hl-dim-label" class="nge-hl-dim-label">{{ picked().label }}</span>
        <div class="nge-hl-switch" role="radiogroup" aria-labelledby="nge-hl-dim-label" :data-on="dimmed ? 'hide' : 'show'">
          <button type="button" role="radio" :aria-checked="dimmed ? 'false' : 'true'" :tabindex="dimmed ? -1 : 0"
                  class="nge-hl-switch-opt" @click="setDimmed(false)"
                  @keydown.right.prevent.stop="setDimmed(true)" @keydown.left.prevent.stop="setDimmed(false)">Color</button>
          <button type="button" role="radio" :aria-checked="dimmed ? 'true' : 'false'" :tabindex="dimmed ? 0 : -1"
                  class="nge-hl-switch-opt nge-hl-switch-opt--hide" @click="setDimmed(true)"
                  @keydown.right.prevent.stop="setDimmed(true)" @keydown.left.prevent.stop="setDimmed(false)">Dim</button>
        </div>
      </div>
      <!-- Highlight only, or + annotation: a point at each click too (Ames
           2026-12-02). Point mode is points already, so it has no choice. -->
      <div v-if="!picked().lab && !pointOn" class="nge-hl-show3d" :title="`With + Points, each click that marks ${picked().label} also leaves a point there, shown in 2D and 3D. Undo takes the point with its mark.`">
        <span id="nge-hl-pts-label">Marks</span>
        <div class="nge-hl-switch" role="radiogroup" aria-labelledby="nge-hl-pts-label" :data-on="withPoints ? 'hide' : 'show'">
          <button type="button" role="radio" :aria-checked="withPoints ? 'false' : 'true'" :tabindex="withPoints ? -1 : 0"
                  class="nge-hl-switch-opt" @click="setWithPoints(false)"
                  @keydown.right.prevent.stop="setWithPoints(true)" @keydown.left.prevent.stop="setWithPoints(false)">Highlight</button>
          <button type="button" role="radio" :aria-checked="withPoints ? 'true' : 'false'" :tabindex="withPoints ? 0 : -1"
                  class="nge-hl-switch-opt nge-hl-switch-opt--hide" @click="setWithPoints(true)"
                  @keydown.right.prevent.stop="setWithPoints(true)" @keydown.left.prevent.stop="setWithPoints(false)">+ Points</button>
        </div>
      </div>
      <!-- Show / Hide for every highlight at once, in 2D and 3D (Ames
           2026-10-07: "keep the hide/show highlight slider in highlight").
           The side that is lit is how things are now. -->
      <div class="nge-hl-show3d" title="Hide takes your highlights out of view, in 2D and in 3D. Nothing is deleted. You can also hide one highlight from its own layer tab.">
        <span id="nge-hl-show3d-label">Highlight</span>
        <!-- One switch, not a Show and a Hide button (toknow, report 710). -->
        <button type="button" role="switch" class="nge-hl-onoff" :aria-checked="shown ? 'true' : 'false'"
                aria-labelledby="nge-hl-show3d-label" @click="setShown(!shown)">
          <span class="nge-hl-onoff-track" aria-hidden="true"><span class="nge-hl-onoff-knob"></span></span>
          <span class="nge-hl-onoff-word">{{ shown ? 'Shown' : 'Hidden' }}</span>
        </button>
      </div>
      <!-- The foot of the box reads like a stats line: what just happened, a
           count or two, quietly (Ames 2026-10-02). -->
      <div class="nge-hl-status">
        <span v-if="message" :class="{ 'nge-hl-bad': messageBad }">{{ message }}</span>
        <span v-else-if="!busy && !bandOn" class="nge-hl-dim">{{ branchWay ? '' : first ? (chainOn ? 'Chain started.' : 'Start placed. Ctrl + click another spot to highlight between.') : pointOn ? 'One click drops a plain point.' : labOn ? 'One click drops the mark.' : 'No point placed yet.' }}</span>
        <span v-if="stat && !busy" class="nge-hl-stat">{{ stat }}</span>
        <span v-if="chainPending" class="nge-hl-chain-q" :title="`${chainPending} ${chainPending === 1 ? 'stretch' : 'stretches'} of the chain still being traced`"><span class="nge-hl-spin" aria-hidden="true"></span>{{ chainPending }} tracing</span>
        <span class="nge-hl-count" :title="`${footCount.n} ${footCount.label}, the color picked`">{{ footCount.n }} {{ footCount.label }}</span>
      </div>
      </template>
      <!-- The path search, as the bottom edge of the box, its label beside it. -->
      <div class="nge-hl-loader-wrap" :class="{ 'nge-hl-loader-wrap--on': bandOn, 'nge-hl-loader-wrap--done': bandDone }" :aria-hidden="bandOn ? 'false' : 'true'">
        <canvas v-if="bandOn" ref="loaderEl" class="nge-hl-loader"></canvas>
        <span v-if="bandOn" class="nge-hl-loader-label"><template v-if="!bandDone">Tracing path <b>{{ traceSecs }}s</b></template><template v-else>Highlight complete</template></span>
      </div>
      <!-- With one point placed: the way back to the soma, or everything
           beyond the point (Krzysztof Kruk's idea, 2026-10-09). -->
      <div v-if="first && !busy && !branchWay && !labOn && !chainOn && (!noTrace || meshTrace)" class="nge-hl-branch">
        <span class="nge-hl-branch-label">From here</span>
        <button class="nge-hl-btn" type="button" :title="noTrace ? 'Mark the way from this point back to the soma, along the 3D mesh to the Soma mark. (S)' : 'Mark the way from this point back to the soma. (S)'" @click="markBranch('toward')">To soma</button>
        <button class="nge-hl-btn" type="button" title="Mark every branch beyond this point, away from the soma. Where two cells are wrongly joined, the other cell can be marked too. (B)" @click="markBranch('away')">Beyond</button>
      </div>
      <!-- The soma is not on record: one clear ask, lit as it arrives so the
           eye goes to it (Ames 2026-10-10). -->
      <div v-if="first && !busy && branchWay" class="nge-hl-ask" role="status"
           title="This cell's soma is not on record yet. Your click is kept as a point in a Soma layer, so you are asked once per cell.">
        <span class="nge-hl-ask-gem" aria-hidden="true"></span>
        <span><kbd>Ctrl</kbd> + click the soma</span>
      </div>
    </div>
  </Teleport>
  <!-- The soma ask, also at the top middle of the screen, where it is seen
       (Ames 2026-12-08: "pop up at the top ... to make it more obvious"). -->
  <Teleport to="body">
    <div v-if="first && !busy && branchWay" ref="askEl" class="nge-hl-ask nge-hl-ask--top" role="alert">
      <span class="nge-hl-ask-gem" aria-hidden="true"></span>
      <span class="nge-hl-ask-text">
        <span><kbd>Ctrl</kbd> + click the soma</span>
        <span class="nge-hl-ask-sub">{{ branchWay === 'toward' ? 'To soma' : 'Beyond' }} needs to know where this cell's soma is. Pyr remembers it for the cell. Esc to cancel.</span>
      </span>
    </div>
  </Teleport>
</template>

<style scoped>
.nge-hl-dim-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nge-hl-info {
  width: 20px; height: 20px; padding: 0; margin-right: auto; border-radius: 50%; cursor: pointer; flex: none;
  font: italic 700 13px/1 Georgia, serif; color: #bff5d8; background: rgba(61, 255, 154, 0.08); border: 1px solid rgba(61, 255, 154, 0.5);
}
.nge-hl-info:hover { color: #fff; background: rgba(61, 255, 154, 0.25); }
.nge-hl-panel {
  position: fixed; left: 16px; bottom: 56px; z-index: 9000;
  width: 320px; max-width: calc(100vw - 24px); box-sizing: border-box;
  padding: 12px 14px 12px;
  background: rgba(6, 10, 20, 0.95);
  border: 1px solid rgba(61, 255, 154, 0.35);
  border-radius: 12px;
  box-shadow: 0 6px 28px rgba(0, 0, 0, 0.55), 0 0 18px rgba(61, 255, 154, 0.1);
  backdrop-filter: blur(8px);
  font-family: 'Inter', 'Segoe UI', sans-serif; color: #dce6f5;
  animation: nge-hl-in 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
}
@keyframes nge-hl-in { from { opacity: 0; transform: translateY(8px); filter: blur(6px); } to { opacity: 1; transform: none; filter: blur(0); } }
@media (prefers-reduced-motion: reduce) { .nge-hl-panel { animation: none; } }
.nge-hl-head { display: flex; align-items: center; gap: 8px; cursor: grab; user-select: none; }
.nge-hl-panel--dragging .nge-hl-head { cursor: grabbing; }
/* Once dragged, it sits where it was put (no slide-in from the corner). */
.nge-hl-panel--placed { animation: none; }
/* A band across the foot of the box (it bleeds through the padding and
   takes the box's bottom corners), open only while a path is being traced:
   the search on the left, "Tracing path" and the seconds beside it. */
.nge-hl-loader-wrap {
  display: flex; align-items: center; gap: 10px;
  height: 0; overflow: hidden; padding: 0 14px;
  margin: 0 -14px; border-radius: 0 0 11px 11px;
  background: rgba(20, 12, 36, 0.75);
  transition: height 0.2s ease, margin 0.2s ease;
}
.nge-hl-loader-wrap--on { height: 38px; margin: 10px -14px -12px; border-top: 1px solid rgba(200, 164, 255, 0.28); }
/* The finish: the band takes the success colour and pulses once with the surge. */
.nge-hl-loader-wrap--done { border-top-color: rgba(124, 255, 178, 0.6); animation: nge-hl-done 1.5s ease-out both; }
.nge-hl-loader-wrap--done .nge-hl-loader { border-color: rgba(124, 255, 178, 0.55); transition: border-color 0.4s ease; }
/* Tighter tracking so it fits beside the canvas; the count goes to the footer. */
.nge-hl-loader-wrap--done .nge-hl-loader-label { color: #9dffc9; letter-spacing: 0.08em; text-shadow: 0 0 10px rgba(124, 255, 178, 0.55); }
.nge-hl-loader-wrap--done .nge-hl-loader-label b { color: rgba(200, 235, 215, 0.75); }
@keyframes nge-hl-done {
  0% { background: rgba(20, 12, 36, 0.75); box-shadow: inset 0 0 0 rgba(124, 255, 178, 0); }
  22% { background: rgba(18, 60, 40, 0.9); box-shadow: inset 0 0 26px rgba(124, 255, 178, 0.45); }
  100% { background: rgba(10, 30, 22, 0.75); box-shadow: inset 0 0 10px rgba(124, 255, 178, 0.12); }
}
@media (prefers-reduced-motion: reduce) { .nge-hl-loader-wrap--done { animation: none; } }
.nge-hl-loader { display: block; flex-shrink: 0; border-radius: 13px; background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(200, 164, 255, 0.25); }
.nge-hl-loader-label {
  font: 700 10.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #eadcff;
  white-space: nowrap;
}
.nge-hl-loader-label b { margin-left: 6px; color: #c8a4ff; font: 600 11px ui-monospace, 'Consolas', monospace; letter-spacing: 0; text-transform: none; }
.nge-hl-title { font: 600 12px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.1em; text-transform: uppercase; color: #9dffc9; }
/* ── Slim view ── */
.nge-hl-caret {
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
  width: 22px; height: 22px; padding: 0; border-radius: 999px; cursor: pointer;
  color: #9dffc9; background: rgba(124, 255, 178, 0.1); border: 1px solid rgba(124, 255, 178, 0.4);
  transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}
.nge-hl-caret:hover { background: rgba(124, 255, 178, 0.22); border-color: rgba(124, 255, 178, 0.75); box-shadow: 0 0 10px rgba(124, 255, 178, 0.35); }
.nge-hl-panel--slim { width: auto; min-width: 0; padding: 7px 10px; }
.nge-hl-slim { display: flex; align-items: center; gap: 8px; cursor: grab; user-select: none; }
.nge-hl-panel--slim { cursor: grab; }
.nge-hl-panel--dragging .nge-hl-slim, .nge-hl-panel--slim.nge-hl-panel--dragging { cursor: grabbing; }
/* A grip at the left edge: where to take hold of the strip. */
.nge-hl-grip { margin: -6px -2px -6px -6px; padding: 6px 2px 6px 4px; font-size: 15px; line-height: 1; color: rgba(160, 255, 210, 0.55); }
.nge-hl-slim:hover .nge-hl-grip { color: #a0ffd2; }
.nge-hl-dots { display: inline-flex; align-items: center; gap: 5px; }
.nge-hl-dot {
  width: 16px; height: 16px; padding: 0; border-radius: 50%; cursor: pointer;
  background: var(--hl); border: 2px solid rgba(6, 10, 20, 0.95);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.2);
  transition: box-shadow 0.12s ease, transform 0.12s ease;
}
.nge-hl-dot:hover { transform: scale(1.12); }
.nge-hl-dot--on { box-shadow: 0 0 0 2px var(--hl), 0 0 10px var(--hl); }
.nge-hl-btn--sm { padding: 3px 8px; font-size: 11px; }
.nge-hl-slim-step {
  max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 11.5px; color: #9dffc9;
}
.nge-hl-slim-step.nge-hl-bad { color: #ff9aa8; }
.nge-hl-slim .nge-hl-count { margin-left: 2px; }
.nge-hl-slim .nge-hl-close { margin-left: 0; }
/* The search band keeps to the slim box's own padding, and the box is wide
   enough for it while it shows. */
.nge-hl-panel--slim .nge-hl-loader-wrap { margin: 0 -10px; padding: 0 10px; }
.nge-hl-panel--slim .nge-hl-loader-wrap--on { margin: 7px -10px -7px; min-width: 268px; }
.nge-hl-close { margin-left: auto; background: none; border: none; color: rgba(255, 255, 255, 0.55); font-size: 18px; line-height: 1; cursor: pointer; padding: 0 2px; }
.nge-hl-close:hover { color: #fff; }
.nge-hl-how { margin: 8px 0 10px; font-size: 13px; line-height: 1.45; color: rgba(220, 230, 245, 0.72); }
.nge-hl-how--fold { display: flex; align-items: baseline; gap: 6px; width: 100%; padding: 0; border: 0; background: none; text-align: left; font: inherit; font-size: 13px; cursor: pointer; }
.nge-hl-how--fold:hover .nge-hl-colors-chev, .nge-hl-how--fold:focus-visible .nge-hl-colors-chev { color: #d6f7ff; }
.nge-hl-how-text { min-width: 0; }
.nge-hl-how--shut { margin-bottom: 6px; }
.nge-hl-how--shut .nge-hl-how-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nge-hl-how kbd { padding: 0 5px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.08); font: 600 11px 'JetBrains Mono', 'Consolas', monospace; color: #fff; }
.nge-hl-styles { display: flex; gap: 6px; flex-wrap: wrap; }
.nge-hl-styles--mine { margin-top: 10px; }
.nge-hl-colors-head {
  display: flex; align-items: center; gap: 6px; margin-top: 12px; padding: 2px 0; border: 0; background: transparent; cursor: pointer;
  font: 600 10.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.1em; text-transform: uppercase; color: #a8eefa;
}
.nge-hl-colors-head:hover, .nge-hl-colors-head:focus-visible { color: #d6f7ff; }
.nge-hl-colors-head + .nge-hl-styles--mine { margin-top: 6px; }
.nge-hl-colors-chev { display: inline-block; font-size: 12px; transition: transform 0.15s ease; }
.nge-hl-colors-chev--shut { transform: rotate(-90deg); }
.nge-hl-style {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; cursor: pointer;
  font-size: 11.5px; color: #c9d6ea; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14);
}
.nge-hl-style--on { color: #fff; border-color: var(--hl); background: color-mix(in srgb, var(--hl) 16%, transparent); box-shadow: 0 0 10px color-mix(in srgb, var(--hl) 35%, transparent); }
.nge-hl-style { user-select: none; }
/* The swatch is the color picker: click it to change the color. */
.nge-hl-swatch { position: relative; display: inline-block; width: 14px; height: 10px; border-radius: 3px; background: var(--hl); box-shadow: 0 0 6px var(--hl); cursor: pointer; overflow: hidden; }
.nge-hl-swatch:hover { outline: 1px solid rgba(255, 255, 255, 0.7); outline-offset: 1px; }
.nge-hl-swatch input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; padding: 0; border: 0; }
.nge-hl-swatch--big { width: 26px; height: 24px; border-radius: 6px; flex-shrink: 0; }
.nge-hl-style-x { margin-left: 2px; padding: 0 2px; border: 0; background: none; color: rgba(255, 255, 255, 0.6); font-size: 13px; line-height: 1; cursor: pointer; }
.nge-hl-style-x:hover { color: #ff9aa8; }
.nge-hl-style--add { border-style: dashed; color: #9dffc9; }
.nge-hl-style--add:hover { background: rgba(124, 255, 178, 0.1); border-color: rgba(124, 255, 178, 0.5); }
.nge-hl-add { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; padding: 8px; border-radius: 8px; border: 1px dashed rgba(124, 255, 178, 0.3); background: rgba(124, 255, 178, 0.04); }
.nge-hl-add-name { flex: 1; min-width: 90px; padding: 4px 8px; border-radius: 6px; font: 12px 'Inter', sans-serif; color: #e6f0ff; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.16); outline: none; }
.nge-hl-add-name:focus { border-color: rgba(124, 255, 178, 0.6); }
.nge-hl-add-error { flex-basis: 100%; font-size: 11px; color: #ff9aa8; }
.nge-hl-actions { display: flex; gap: 6px; margin-top: 10px; }
/* The lab's MEC marks: a section of its own above the highlight colors. */
.nge-hl-mec { margin: 0 0 10px; padding: 8px 9px 9px; border-radius: 8px; background: rgba(77, 216, 240, 0.05); border: 1px solid rgba(77, 216, 240, 0.22); }
.nge-hl-mec-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; font: 600 10.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.1em; text-transform: uppercase; color: #a8eefa; }
.nge-hl-mec-as { margin-left: auto; }
.nge-hl-lab-head { margin-top: 0; white-space: nowrap; flex: 0 0 auto; }
.nge-hl-btn--ok { color: #2a2205; background: #ffd24d; border-color: #ffd24d; }
.nge-hl-btn--ok:hover:not(:disabled) { background: #ffe07f; }
.nge-hl-mec-sub { font: 500 11px 'Inter', sans-serif; letter-spacing: 0; text-transform: none; color: rgba(200, 212, 228, 0.55); }
.nge-hl-mec-n { min-width: 14px; text-align: right; font-variant-numeric: tabular-nums; color: rgba(220, 230, 245, 0.6); }
.nge-hl-style--on .nge-hl-mec-n { color: #fff; }
.nge-hl-swatch--fixed { width: 9px; height: 9px; border-radius: 50%; cursor: inherit; }
.nge-hl-swatch--fixed:hover { outline: none; }
.nge-hl-mec-hint { margin: 7px 0 0; min-height: 16px; font-size: 12px; line-height: 1.4; color: rgba(220, 230, 245, 0.72); }
.nge-hl-mec-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.nge-hl-branch { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
.nge-hl-branch-label { flex: 1; font-size: 13px; color: #b9c8da; }
.nge-hl-branch .nge-hl-btn { font-size: 13px; }
.nge-hl-ask {
  position: relative; display: flex; align-items: center; gap: 10px; margin-top: 8px; padding: 9px 12px;
  border-radius: 8px; font-size: 14px; font-weight: 600; color: #ffe9a8;
  background: rgba(255, 210, 77, 0.09); border: 1px solid rgba(255, 210, 77, 0.45);
  animation: nge-hl-ask-in 0.42s cubic-bezier(0.2, 0.9, 0.25, 1.2) both;
}
.nge-hl-ask--top {
  position: fixed; top: 64px; left: 50%; z-index: 2147483000; margin: 0; max-width: min(520px, calc(100vw - 24px));
  translate: -50% 0; padding: 12px 18px; font-size: 16px; pointer-events: none;
  background: rgba(30, 24, 8, 0.92); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5);
}
.nge-hl-ask-text { display: flex; flex-direction: column; gap: 3px; }
.nge-hl-ask-sub { font-size: 12px; font-weight: 500; color: rgba(255, 233, 168, 0.75); }
.nge-hl-ask kbd { padding: 0 5px; border-radius: 4px; border: 1px solid rgba(255, 233, 168, 0.4); background: rgba(255, 210, 77, 0.14); font: 600 12px 'JetBrains Mono', 'Consolas', monospace; color: #fff; }
/* A small gem, the soma marker's shape, that settles after one pulse. */
.nge-hl-ask-gem {
  flex: 0 0 auto; width: 12px; height: 12px; transform: rotate(45deg); border-radius: 2px;
  background: #ffd24d; box-shadow: 0 0 10px rgba(255, 210, 77, 0.8);
  animation: nge-hl-ask-gem 0.9s ease-out both;
}
@keyframes nge-hl-ask-in {
  0% { opacity: 0; transform: translateY(6px) scale(0.96); box-shadow: 0 0 0 rgba(255, 210, 77, 0); }
  60% { opacity: 1; box-shadow: 0 0 22px rgba(255, 210, 77, 0.45); }
  100% { opacity: 1; transform: none; box-shadow: 0 0 0 rgba(255, 210, 77, 0); }
}
@keyframes nge-hl-ask-gem {
  0% { transform: rotate(45deg) scale(0.2); opacity: 0; }
  45% { transform: rotate(225deg) scale(1.5); opacity: 1; }
  100% { transform: rotate(405deg) scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) { .nge-hl-ask, .nge-hl-ask-gem { animation: none; } }
.nge-hl-btn {
  padding: 5px 10px; border-radius: 7px; cursor: pointer; font: 600 11.5px 'Inter', sans-serif;
  color: #cfe6ff; background: rgba(74, 158, 255, 0.1); border: 1px solid rgba(74, 158, 255, 0.3);
}
.nge-hl-btn:hover:not(:disabled) { background: rgba(74, 158, 255, 0.2); }
/* Clear all: gray, apart from Undo, and red on hover. */
.nge-hl-btn--danger { color: rgba(220, 228, 240, 0.7); background: rgba(255, 255, 255, 0.04); border-color: rgba(255, 255, 255, 0.16); }
.nge-hl-btn--danger:hover:not(:disabled) { color: #ffb3bd; background: rgba(255, 93, 115, 0.12); border-color: rgba(255, 93, 115, 0.5); }
.nge-hl-btn:disabled { opacity: 0.4; cursor: default; }
.nge-hl-btn--main { flex: 1; color: #06140c; background: #7cffb2; border-color: #7cffb2; }
.nge-hl-btn--main:hover:not(:disabled) { background: #a5ffca; }
.nge-hl-btn--armed { background: #ffd24d; border-color: #ffd24d; }
.nge-hl-step { flex: 1; align-self: center; font-size: 11.5px; color: #9dffc9; }
.nge-hl-next { margin-top: 10px; font-size: 12.5px; font-weight: 600; color: #b8ffd6; }
.nge-hl-btn--quiet, .nge-hl-btn--done { margin-right: auto; }
.nge-hl-how--chain { margin-top: 4px; color: #b8ffd6; }
.nge-hl-chain-q { display: inline-flex; align-items: center; gap: 5px; color: #9dffc9; font-variant-numeric: tabular-nums; }
/* Cancel this mark: there when needed, not the loudest thing in the box. */
.nge-hl-btn--quiet { background: none; border-color: transparent; font-weight: 400; color: rgba(220, 230, 245, 0.7); text-decoration: underline; text-underline-offset: 2px; }
.nge-hl-btn--quiet:hover:not(:disabled) { background: rgba(255, 255, 255, 0.06); color: #fff; }
.nge-hl-width { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 11.5px; color: rgba(220, 230, 245, 0.72); }
.nge-hl-width input { flex: 1; min-width: 0; accent-color: #7cffb2; }
.nge-hl-width-val { width: 52px; text-align: right; font-variant-numeric: tabular-nums; color: #dce6f5; }
.nge-hl-unit { text-transform: none; }
.nge-hl-show3d { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; font-size: 11.5px; color: rgba(220, 230, 245, 0.72); user-select: none; }
/* A two way switch in the site's own language (scifi-ui, SCIFIIFY.md): the
   leaderboard's Edits / Cells lettering (Orbitron, tracked, squared corners),
   and the library's mark for "this one is on" (a tinted field with an inner
   glow, keyed off the same aria attribute a screen reader reads, not a class).
   One lit field slides between the two words: it chases to the new state
   rather than jumping, runs once, and under reduced motion simply sits where
   the state is. Both words are always in sight. */
.nge-hl-switch {
  --sw: 124 255 178;                       /* the box's green while marks show */
  position: relative; display: inline-grid; grid-template-columns: 1fr 1fr; flex: 0 0 auto;
  border-radius: 3px; overflow: hidden;
  background: transparent;
  /* Quiet (Ames 2026-10-10: "too bold"): a setting, not a call to action. */
  border: 1px solid rgb(var(--sw) / 0.16);
  transition: border-color 0.2s ease;
}
.nge-hl-switch[data-on="hide"] { --sw: 150 178 214; }   /* hidden is a quieter, cooler state */
.nge-hl-switch::after {
  content: ''; position: absolute; top: 0; bottom: 0; left: 0; width: 50%; pointer-events: none;
  background: rgb(var(--sw) / 0.08);
  box-shadow: inset 0 -1px 0 rgb(var(--sw) / 0.55);
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), background 0.2s ease, box-shadow 0.2s ease;
}
.nge-hl-switch[data-on="hide"]::after { transform: translateX(100%); }
/* Three ways to click (Two points, Chain, One click): the words differ in
   length, so the lit field sits on the chosen word itself. */
.nge-hl-switch--3 { grid-template-columns: auto auto auto; }
.nge-hl-switch--3::after { display: none; }
.nge-hl-switch--3 .nge-hl-switch-opt { min-width: 0; padding: 3px 7px 4px; letter-spacing: 0.14em; transition: color 0.15s ease, background 0.2s ease, box-shadow 0.2s ease; }
.nge-hl-switch--3 .nge-hl-switch-opt[aria-checked="true"] { background: rgb(var(--sw) / 0.08); box-shadow: inset 0 -1px 0 rgb(var(--sw) / 0.55); }
/* Each way to click is its own boxed button, easy to read, the chosen one
   filled green (toknow, report 667; Ames 2026-12-02 picked "A"). */
.nge-hl-switch--3 { border: 0; gap: 4px; overflow: visible; }
.nge-hl-switch--3 .nge-hl-switch-opt { border: 1px solid rgba(160, 195, 230, 0.35); border-radius: 3px; padding: 4px 7px 5px; font-size: 9.5px; letter-spacing: 0.1em; color: rgba(200, 222, 245, 0.72); }
.nge-hl-switch--3 .nge-hl-switch-opt:hover, .nge-hl-switch--3 .nge-hl-switch-opt:focus-visible { color: rgba(226, 240, 252, 0.95); border-color: rgba(180, 212, 240, 0.6); }
.nge-hl-switch--3 .nge-hl-switch-opt[aria-checked="true"] { border-color: rgb(124 255 178 / 0.85); background: rgb(124 255 178 / 0.16); color: #eafff3; box-shadow: none; }
.nge-hl-show3d--wrap { flex-wrap: wrap; }
/* Show / Hide as one on/off switch (toknow, report 710): green and lit while
   your highlights show, a quiet gray when hidden. */
.nge-hl-onoff { display: inline-flex; align-items: center; gap: 7px; padding: 3px 4px; background: none; border: 0; cursor: pointer;
  font-family: Orbitron, sans-serif; font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(200, 222, 245, 0.72); }
.nge-hl-onoff-track { position: relative; width: 28px; height: 14px; border-radius: 999px; flex: 0 0 auto;
  background: rgba(150, 178, 214, 0.18); border: 1px solid rgba(150, 178, 214, 0.45); transition: background 0.2s ease, border-color 0.2s ease; }
.nge-hl-onoff-knob { position: absolute; top: 1px; left: 1px; width: 10px; height: 10px; border-radius: 50%;
  background: rgba(200, 220, 240, 0.85); transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), background 0.2s ease, box-shadow 0.2s ease; }
.nge-hl-onoff[aria-checked="true"] { color: #eafff3; }
.nge-hl-onoff[aria-checked="true"] .nge-hl-onoff-track { background: rgb(124 255 178 / 0.22); border-color: rgb(124 255 178 / 0.85); }
.nge-hl-onoff[aria-checked="true"] .nge-hl-onoff-knob { transform: translateX(14px); background: #7cffb2; box-shadow: 0 0 6px rgb(124 255 178 / 0.7); }
.nge-hl-onoff:hover .nge-hl-onoff-track, .nge-hl-onoff:focus-visible .nge-hl-onoff-track { border-color: rgba(180, 212, 240, 0.8); }
.nge-hl-onoff-word { min-width: 4.6em; text-align: left; }
/* Four ways to click: a row of their own, big enough to read. */
.nge-hl-switch--4 { grid-template-columns: repeat(4, auto); flex: 1 1 100%; }
.nge-hl-oneway { flex: 1 1 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; font-size: 12px; color: rgba(200, 222, 245, 0.8); }
.nge-hl-oneway .nge-hl-switch--3 { grid-template-columns: repeat(3, auto); }
.nge-hl-notrace { flex: 1 1 100%; margin: 4px 0 0; font-size: 12px; line-height: 1.35; color: rgba(190, 210, 232, 0.7); }
.nge-hl-switch--4 .nge-hl-switch-opt { padding: 5px 4px 6px; font-size: 10.5px; letter-spacing: 0.06em; white-space: nowrap; }
.nge-hl-switch-opt {
  position: relative; z-index: 1; min-width: 42px; padding: 3px 9px 4px; border: 0; cursor: pointer; background: transparent;
  font: 500 8.5px 'Orbitron', 'Rajdhani', 'Inter', sans-serif; letter-spacing: 0.18em; text-transform: uppercase;
  color: rgba(160, 195, 230, 0.42);
  transition: color 0.15s ease;
}
.nge-hl-switch-opt:hover, .nge-hl-switch-opt:focus-visible { color: rgba(214, 232, 250, 0.92); }
.nge-hl-switch-opt[aria-checked="true"] { color: rgba(222, 240, 232, 0.86); }
.nge-hl-switch-opt:focus-visible { outline: 1px solid rgb(var(--sw) / 0.9); outline-offset: -2px; }
.nge-hl-switch-opt:active { transform: translateY(1px); }
@media (prefers-reduced-motion: reduce) { .nge-hl-switch, .nge-hl-switch::after, .nge-hl-switch-opt { transition: none; } }
.nge-hl-status { display: flex; align-items: baseline; gap: 8px; margin-top: 10px; min-height: 18px; font-size: 11px; color: rgba(200, 212, 228, 0.62); }
.nge-hl-dim { color: rgba(200, 212, 228, 0.42); }
.nge-hl-team { margin: 2px 0 4px; font: 600 10px/1.2 ui-monospace, 'Cascadia Code', monospace; letter-spacing: 0.12em; text-transform: uppercase; color: #8fc7ff; }
.nge-hl-stat { color: rgba(200, 212, 228, 0.4); font-variant-numeric: tabular-nums; }
.nge-hl-bad { color: #ff9aa8; }
.nge-hl-count { margin-left: auto; flex-shrink: 0; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: rgba(200, 212, 228, 0.4); font-variant-numeric: tabular-nums; }
.nge-hl-spin { width: 10px; height: 10px; border-radius: 50%; border: 2px solid rgba(124, 255, 178, 0.3); border-top-color: #7cffb2; animation: nge-hl-spin 0.7s linear infinite; }
@keyframes nge-hl-spin { to { transform: rotate(360deg); } }
</style>

<style>
/* While a click will place a highlight point, say so with the cursor. */
body.nge-highlight-armed .neuroglancer-rendered-data-panel { cursor: crosshair !important; }
</style>
