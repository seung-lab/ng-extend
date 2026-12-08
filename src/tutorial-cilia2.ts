/**
 * Tutorial 16 : Cilia Quest 2 Training
 * --------------------------------------------------------------
 * Its own training (Ames 2026-12-06: "we should have a separate Cilia Quest 2
 * training that focuses on skills needed for Quest 2"). Cilia Quest Training
 * (tutorial 14, tutorial-cilia.ts) teaches finding and marking by hand; this
 * one teaches checking what the model found:
 *   1. what a centriole is and how to tell the basal body from the daughter,
 *      in words, on the quest's own "What's the difference?" card, and on the
 *      lab's own "Cilium annotated" cell (Ames 2026-12-07: "what even is a
 *      centriole", "start with a Cilium annotated");
 *   2. three practice cells in the quest's own box (CentrioleCheck.vue; Ames
 *      2026-12-07: "this should show the real UI"): one with a cilium, one
 *      with none where the surface tells them apart, one where nobody can
 *      tell (Unsure);
 *   3. a cell where the model found only one, and what Not a centriole is for.
 * Nothing is claimed and nothing goes to the lab's sheet.
 *
 * The cells and their answers are real, from the first batch of Cilia Quest 2
 * (the lab sheet's centriole_predictions tab, read 2026-12-06). H963 was
 * checked by the lab (Paul Bonnie); F12041, H4295 and G2845 were checked by
 * players, and are here until the lab says otherwise.
 *
 * Started from the Cilia Quest 2 Training button, its Instructions and the
 * burger menu, by `nge:tutorial-start` with id 16 (startCilia2Tutorial).
 */
import { Step, useTutorialStore } from './store-pyr';
import { findDatasetByCanonical } from './datasets';
import { createApp, type App } from 'vue';
import { questWork, activeWorkId, questOnScreen, saveQuestWork, markQuestOnScreen, checksFor, setCheck, placeConfirmed, CHECK_YES, CHECK_NO, CHECK_UNSURE, ROLE_BASAL, ROLE_DAUGHTER, type QuestRow } from './annotation_quests';
import CentrioleCheck from './components/CentrioleCheck.vue';
import CentrioleDifference from './components/CentrioleDifference.vue';
import { stopWatching } from './tutorial-3';
import { flight, flyTo, flipbook, stopFlight } from './util/quest_flight';
import imgQuest2 from './images/cilia-quest2-annotated.jpg';
import { QUEST_EXAMPLES } from './annotation_quest_examples';

export const CILIA2_TUTORIAL = 16;

/** Start it the way every menu entry does (Tutorial.vue, tutorial-3.ts). */
export function startCilia2Tutorial() {
  document.dispatchEvent(new CustomEvent('nge:tutorial-start', { detail: { id: CILIA2_TUTORIAL } }));
}

// ── The cells ────────────────────────────────────────────────────────────
interface Cell { index: string; root: string; predictions: number[][]; centerline?: number[][] }
/** A clear cilium: the centriole it grows from is the basal body. */
const DEMO: Cell = {
  index: 'F12041', root: '720575940573702847',
  predictions: [[18833, 24171, 1883], [18792, 24153, 1893]],
  centerline: [[18782, 24155, 1891], [18755, 24165, 1883], [18739, 24175, 1878], [18723, 24182, 1872], [18707, 24197, 1863], [18693, 24212, 1854], [18673, 24238, 1843], [18660, 24262, 1836], [18652, 24279, 1827], [18644, 24297, 1815], [18640, 24319, 1805]],
};
/** No cilium, the two told apart by the surface: the lab's own answers. */
const LAB: Cell = { index: 'H963', root: '720575940554689161', predictions: [[23021, 25274, 588], [22986, 25335, 600]] };
/** A pair deep inside the cell, side by side. */
const DEEP: Cell = { index: 'H4295', root: '720575940555817258', predictions: [[59869, 47977, 477], [59805, 47999, 447]] };
/** The model found one. */
const ONE: Cell = { index: 'G2845', root: '720575940576206013', predictions: [[40672, 48126, 1500]] };

const COLORS = { predicted: '#7ecaff', centerline: '#7CFFB2', daughter: '#e06060', basal: '#f5d142' };
const LAYER = { predicted: 'Predicted centrioles', centerline: 'Cilium centerline', daughter: 'Daughter centriole', basal: 'Basal body' };
const DIMENSIONS = { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] };
const center = (p: number[]) => p.map(v => Math.floor(v) + 0.5);
function annotationLayer(name: string, color: string, tool: string, annotations: any[]) {
  return {
    type: 'annotation', source: { url: 'local://annotations', transform: { outputDimensions: DIMENSIONS } },
    tab: 'annotations', name, annotationColor: color, tool, annotations,
  };
}
const point = (id: string, p: number[], description: string) => ({ type: 'point', id, point: center(p), description });
/** A view of one cell as a Cilia Quest 2 opens it: the predictions in light
 *  blue and the quest's three layers, empty or with what has been confirmed. */
function cellState(c: Cell, at: number, filled: { basal?: number; daughter?: number; line?: boolean } = {}) {
  const dataset = findDatasetByCanonical('stroeh_mouse_retina');
  const base = (dataset?.layers ?? []).map((l: any) =>
      typeof l?.type === 'string' && l.type.startsWith('segmentation')
        ? { ...l, segments: [c.root], objectAlpha: 0.35, selectedAlpha: 0.29 } : { ...l });
  return {
    dimensions: DIMENSIONS,
    position: center(c.predictions[at]),
    crossSectionScale: 0.3,
    projectionScale: 900,
    layout: 'xy-3d',
    showSlices: true,
    layers: [
      ...base,
      annotationLayer(LAYER.predicted, COLORS.predicted, 'annotatePoint',
          c.predictions.map((p, i) => point(`pred-${i + 1}`, p, `Prediction ${i + 1}`))),
      annotationLayer(LAYER.centerline, COLORS.centerline, 'annotatePolyline',
          filled.line && c.centerline ? [{ type: 'polyline', id: 'demo-centerline', points: c.centerline, description: 'Cilium centerline' }] : []),
      annotationLayer(LAYER.daughter, COLORS.daughter, 'annotatePoint',
          filled.daughter === undefined ? [] : [point('demo-daughter', c.predictions[filled.daughter], 'Daughter centriole')]),
      annotationLayer(LAYER.basal, COLORS.basal, 'annotatePoint',
          filled.basal === undefined ? [] : [point('demo-basal', c.predictions[filled.basal], 'Basal body')]),
    ],
    selectedLayer: { layer: LAYER.predicted, visible: false },
    selection: { visible: false },
  };
}

/** The lab's own "Cilium annotated" example, with its three marks in place and
 *  no predictions: what the two centrioles and the cilium look like (Ames
 *  2026-12-07: "this one should start with a Cilium annotated"). */
const SHOWN = QUEST_EXAMPLES[0];
function shownState() {
  const dataset = findDatasetByCanonical('stroeh_mouse_retina');
  const base = (dataset?.layers ?? []).map((l: any) =>
      typeof l?.type === 'string' && l.type.startsWith('segmentation')
        ? { ...l, segments: [SHOWN.root], objectAlpha: 0.35, selectedAlpha: 0.29 } : { ...l });
  return {
    dimensions: DIMENSIONS,
    position: center(SHOWN.basalBody),
    crossSectionScale: 0.3,
    projectionScale: SHOWN.projectionScale,
    ...(SHOWN.projectionOrientation ? { projectionOrientation: SHOWN.projectionOrientation } : {}),
    layout: 'xy-3d',
    showSlices: true,
    layers: [
      ...base,
      annotationLayer(LAYER.centerline, COLORS.centerline, 'annotatePolyline',
          SHOWN.centerline ? [{ type: 'polyline', id: 'shown-centerline', points: SHOWN.centerline, description: 'Cilium centerline' }] : []),
      annotationLayer(LAYER.daughter, COLORS.daughter, 'annotatePoint', [point('shown-daughter', SHOWN.daughterCentriole, 'Daughter centriole')]),
      annotationLayer(LAYER.basal, COLORS.basal, 'annotatePoint', [point('shown-basal', SHOWN.basalBody, 'Basal body')]),
    ],
    selectedLayer: { layer: LAYER.basal, visible: false },
    selection: { visible: false },
  };
}
const SHOWN_AT: Record<string, number[]> = {
  basal: SHOWN.basalBody, daughter: SHOWN.daughterCentriole,
  cilium: (SHOWN.centerline ?? [SHOWN.basalBody])[Math.floor((SHOWN.centerline?.length ?? 1) / 2)],
};

// ── The viewer ───────────────────────────────────────────────────────────
const viewer = (): any => (window as any).viewer;
/** The EM beside the 3D view, as the quest opens (Ames 2026-12-07: "this needs
 *  to open split screen"). A player who was in 3D only stayed there. Asked
 *  again a moment later, in case the view they left is still settling. */
function splitScreen() {
  const go = () => {
    if (useTutorialStore().activeTutorial !== CILIA2_TUTORIAL) return;
    try {
      const v = viewer(), l = v?.layout?.toJSON?.(), name = typeof l === 'string' ? l : l?.type;
      if (name === '3d') v.layout.restoreState('xy-3d');
    } catch { /* no viewer */ }
  };
  go(); [300, 1200, 2500].forEach(ms => setTimeout(go, ms));
}
/** Go to a prediction the way the quest does: fly there and flip through its
 *  slices with the paper plane on, or just land on it with it off. */
function visit(p: number[]) {
  const nav = viewer()?.navigationState?.position;
  if (!nav) return;
  if (flight.auto) flyTo(p, () => flipbook(p));
  else { stopFlight(); try { nav.value = Float32Array.from(center(p)); } catch { /* the view stays */ } }
}

/** A Cilia Quest open in this tab is saved and marked off screen before the
 *  training's view replaces it (as tutorial-cilia.ts does). */
function leaveQuestScreen() {
  const a = questWork.active;
  if (a && questOnScreen(activeWorkId(a))) void saveQuestWork(activeWorkId(a));
  markQuestOnScreen(null);
}
function toolsOff() {
  stopWatching();
  document.querySelectorAll('.introductionStepAnchor .nge-practice-status, .introductionStepAnchor .nge-practice-helprow').forEach(el => el.remove());
  const v = viewer();
  try { v?.globalToolBinder?.activeTool_?.cancel?.(); } catch { /* */ }
  try { v?.toolBinder?.activeTool_?.cancel?.(); } catch { /* */ }
}
document.addEventListener('nge:tutorial-start', (e: Event) => {
  if (Number((e as CustomEvent).detail?.id) !== CILIA2_TUTORIAL) return;
  leaveQuestScreen();
  toolsOff();
});

// ── The checks, in the quest's own box ───────────────────────────────────
// The real thing (Ames 2026-12-07: "this should show the real UI"): the box a
// Cilia Quest 2 cell shows (CentrioleCheck.vue), on a practice cell. It flies,
// takes keys 1 to 4, ticks C1 and C2 and moves on to the cilium, as in a
// quest. Its answers are kept under a name no quest cell has and go nowhere.
type Pick = 'bb' | 'dc' | 'unsure' | 'no';
interface Practice { cell: Cell; want: Pick[]; right: string[]; hint: Array<Partial<Record<Pick, string>>>; after: string }
const IS_ONE = 'There is a centriole here. Scroll a few slices up and down: look for a faint gray ring, or two short gray bars side by side.';
const PRACTICE: Record<string, Practice> = {
  demo: {
    cell: DEMO, want: ['dc', 'bb'],
    right: [
      'Nothing is attached to this one. It is the <strong>daughter centriole</strong>. On to C2.',
      'The cilium is attached to this one. It is the <strong>basal body</strong>.',
    ],
    hint: [
      { bb: 'Not this one. The cilium is attached to only one of the two, and it is not this one. Look at both before you choose.', unsure: 'This cell has a cilium, so the two can be told apart. Find the thin tube of the cilium and see which centriole it is attached to.', no: IS_ONE },
      { dc: 'Not this one. Follow the thin tube of the cilium back into the cell: this is where it ends.', unsure: 'This cell has a cilium, so the two can be told apart. See which centriole the cilium is attached to.', no: IS_ONE },
    ],
    after: 'Both checked. The box has moved on to <strong>Cilium</strong> and taken you to the basal body with the line tool ready. Try it: hold <strong>Ctrl</strong> and click along the middle of the cilium, base to tip, then press <strong>Enter</strong>. Or press Next.',
  },
  lab: {
    cell: LAB, want: ['bb', 'dc'],
    right: [
      'This one sits closer to the cell\'s surface than its partner, so it is the <strong>basal body</strong>. That is the lab\'s own answer for this cell.',
      'The one deeper in the cell is the <strong>daughter centriole</strong>.',
    ],
    hint: [
      { dc: 'Not this one. With no cilium, compare how close each one sits to the cell\'s surface. Look at both.', unsure: 'These two can be told apart: one sits closer to the cell\'s surface than the other. Look at both.', no: IS_ONE },
      { bb: 'Not this one. It sits deeper in the cell than C1.', unsure: 'This one can be told: it sits deeper in the cell than C1.', no: IS_ONE },
    ],
    after: 'Both checked. This cell has no cilium to trace, so in a quest you would press <strong>No cilium</strong> in the box, and Submit opens for you.',
  },
  deep: {
    cell: DEEP, want: ['unsure', 'unsure'],
    right: [
      'Both sit deep inside the cell, side by side, with no cilium. Nobody can tell which is which, so <strong>Unsure</strong> is the honest answer.',
      '<strong>Unsure</strong> again. The lab would rather have Unsure than a guess.',
    ],
    hint: [
      { bb: 'What makes it the basal body? There is no cilium, and neither one is closer to the surface. When you cannot tell, say so.', dc: 'What makes it the daughter? There is no cilium, and neither one is closer to the surface. When you cannot tell, say so.', no: IS_ONE },
      { bb: 'Same as C1: nothing here says which one it is.', dc: 'Same as C1: nothing here says which one it is.', no: IS_ONE },
    ],
    after: 'Both checked.',
  },
  // The box to try freely on the last step: nothing is marked right or wrong.
  tour: { cell: DEMO, want: [], right: [], hint: [], after: '' },
};
const note = (kind: 'ok' | 'warn' | '', html: string) => `<div class="nge-hud-note${kind ? ' nge-hud-note--' + kind : ''}">${html}</div>`;
const rowOf = (c: Cell): QuestRow => ({
  index: `training-${c.index}`, segmentId: c.root, latest: c.root, status: '', flag: '',
  predictions: c.predictions.map(p => p.join(', ')),
} as unknown as QuestRow);
const pickOf = (k: { correct: string; is: string }): Pick | '' =>
  k.correct === CHECK_NO ? 'no' : k.correct === CHECK_UNSURE ? 'unsure'
    : k.correct === CHECK_YES ? (k.is === ROLE_BASAL ? 'bb' : k.is === ROLE_DAUGHTER ? 'dc' : '') : '';
let box: { app: App; el: HTMLElement; timer: ReturnType<typeof setInterval> } | null = null;
function closeBox() {
  if (!box) return;
  clearInterval(box.timer);
  try { box.app.unmount(); } catch { /* gone already */ }
  box = null;
}
/** Put the quest's box in the step on screen, on this practice cell. */
function openBox(id: keyof typeof PRACTICE, tries = 0) {
  closeBox();
  const p = PRACTICE[id];
  const el = document.querySelector<HTMLElement>(`.introductionStep [data-nge-c2-box="${id}"]`);
  // The step's words are drawn once its view has loaded.
  if (!el) { if (tries < 40 && useTutorialStore().activeTutorial === CILIA2_TUTORIAL) setTimeout(() => openBox(id, tries + 1), 250); return; }
  const row = rowOf(p.cell);
  // A clean start each time, and a first flight each time.
  [0, 1].forEach(i => setCheck(row, i, { correct: '', is: '' }));
  try { ((window as any).__ngeQuestFlown as Set<string> | undefined)?.delete(row.index); } catch { /* none yet */ }
  const fb = () => document.querySelector<HTMLElement>('.introductionStep [data-nge-c2-feedback]');
  const seen: Array<Pick | ''> = ['', ''];
  const onChanged = () => {
    const now = checksFor(row).map(pickOf);
    let said = '';
    if (!p.want.length) { try { placeConfirmed(row); } catch { /* the layers are still loading */ } return; }
    p.cell.predictions.forEach((_, i) => {
      if (now[i] === seen[i]) return;
      if (now[i] && now[i] !== p.want[i]) {
        said = note('warn', p.hint[i][now[i] as Pick] || 'Not this one. Look again and try another.');
        setCheck(row, i, { correct: '', is: '' });   // the box stays on this one
        now[i] = '';
      } else if (now[i]) said = note('ok', `Right! ${p.right[i]}`);
      seen[i] = now[i];
    });
    try { placeConfirmed(row); } catch { /* the layers are still loading */ }
    const done = p.cell.predictions.every((_, i) => seen[i] === p.want[i]);
    if (done) {
      said += note('', p.after);
      (window as any).__ngeStepPending = false;
      document.querySelectorAll('.introductionStep .nge-tut-nudge').forEach(n => n.remove());
    }
    const f = fb();
    if (f && said) f.innerHTML = said;
  };
  const app = createApp(CentrioleCheck, { row, live: true, onChanged, onCilium: () => {} });
  app.mount(el);
  // The box goes when its step does.
  const timer = setInterval(() => { if (!el.isConnected || useTutorialStore().activeTutorial !== CILIA2_TUTORIAL) closeBox(); }, 400);
  box = { app, el, timer };
}
function practiceStep(id: keyof typeof PRACTICE) {
  return () => {
    (window as any).__ngeStepPending = true;
    // The step's view is still loading as the box opens: the quest's box waits for the layers, then flies.
    setTimeout(() => openBox(id), 300);
  };
}
const practice = (id: keyof typeof PRACTICE) => `<div class="nge-c2-box" data-nge-c2-box="${id}"></div><div data-nge-c2-feedback></div>`;

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement | null;
  if (t?.closest?.('[data-nge-c2-diff]')) { e.preventDefault(); openDifference(); return; }
  const go = t?.closest?.('[data-nge-c2-go]') as HTMLElement | null;
  if (!go) return;
  e.preventDefault();
  const what = go.dataset.ngeC2Go || '';
  if (what.startsWith('shown:') && SHOWN_AT[what.slice(6)]) { visit(SHOWN_AT[what.slice(6)]); return; }
  if (/^(demo|lab|deep|one):\d$/.test(what)) {
    const [k, i] = what.split(':');
    const cell = ({ demo: DEMO, lab: LAB, deep: DEEP, one: ONE } as Record<string, Cell>)[k];
    if (cell.predictions[Number(i)]) visit(cell.predictions[Number(i)]);
  }
}, true);
/** The quest's own "What's the difference?" card: real EM to scroll through. */
let diff: App | null = null;
function openDifference() {
  if (diff) return;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const close = () => { try { diff?.unmount(); } catch { /* gone */ } diff = null; host.remove(); };
  diff = createApp(CentrioleDifference, { onClose: close });
  diff.mount(host);
}

// ── The boxes ────────────────────────────────────────────────────────────
const MIDDLE = { element: 'body', x: 0.5, y: 0.5 };
const OVER_3D = { element: '.neuroglancer-rendered-data-panel.nge-3d-panel', x: 0.5, y: 0.03 };
const BOX_W = '460px';
const shownChip = (name: string, color: string, what: string) =>
  `<span class="nge-hud-chip nge-cq-go" data-nge-c2-go="shown:${what}" title="Click to go to it" style="border-color:${color};color:${color}">${name}</span>`;
const DIFF = `<button type="button" class="nge-hud-btn nge-hud-btn--sm" data-nge-c2-diff>See them on real EM</button>`;

const allSteps: Step[] = [
  {
    part: 'What you are looking for',
    title: 'Cilia Quest 2 Training',
    image: imgQuest2,
    modal: true,
    position: MIDDLE,
    width: '620px',
    text: `In **Cilia Quest 2** a computer model has already looked at each cell and put a point where it thinks each of the two **centrioles** is. You don't hunt for them. You say what each one is, then trace the cilium.

This training takes about four minutes, on real cells, in the quest's own box. Nothing here goes to the lab.`,
    nextLabel: 'Start',
    onEnter: leaveQuestScreen,
  },
  {
    part: 'What you are looking for',
    title: 'What is a centriole?',
    modal: true,
    position: MIDDLE,
    width: '620px',
    html: `A <strong>centriole</strong> is a tiny barrel inside the cell, about a fifth of a micron across. In the EM it is faint: a <strong>gray ring</strong> where it is cut across, or <strong>two short gray bars</strong> where it is cut lengthwise. Each cell has two, close together:
<ul>
<li><strong style="color:${COLORS.basal}">Basal body</strong>: the one the <strong>cilium</strong> is attached to. The cilium is the cell's antenna, a thin tube that leaves the cell, so the basal body is usually the one closer to the cell's surface.</li>
<li><strong style="color:${COLORS.daughter}">Daughter centriole</strong>: the other one, usually deeper in the cell. Nothing is attached to it.</li>
</ul>
<p>${DIFF} This is the quest's own <strong>What's the difference?</strong> card. It is in the quest box whenever you want it.</p>`,
  },
  {
    part: 'What you are looking for',
    title: 'On a real cell',
    state: shownState(),
    position: OVER_3D,
    width: BOX_W,
    html: `The lab marked this cell. Click each one to go to it, and scroll through the slices to see its shape.
<ul>
<li>${shownChip('Basal body', COLORS.basal, 'basal')} a gray ring, with the cilium starting on it</li>
<li>${shownChip('Daughter centriole', COLORS.daughter, 'daughter')} two gray bars, a little deeper</li>
<li>${shownChip('Cilium', COLORS.centerline, 'cilium')} the thin tube, traced in green</li>
</ul>
<p><strong>To tell the two apart:</strong> find the cilium and see which one it is attached to. With no cilium, look at which one is closer to the cell's surface.</p>`,
    onEnter() { setTimeout(() => visit(SHOWN.basalBody), 900); },
  },
  {
    part: 'Check the centrioles',
    title: 'Your turn',
    state: cellState(DEMO, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `A new cell, as a Cilia Quest 2 opens it. The light blue points are the model's guesses. It does not say which is which: that is your job. Below is the <strong>real quest box</strong>.
<p>Pyr flies you to <strong>C1</strong> and flips through its slices. Choose what it is, or press <strong>1</strong> to <strong>4</strong>. Then it takes you to <strong>C2</strong>. This cell has a cilium.</p>
${practice('demo')}`,
    onEnter: practiceStep('demo'),
  },
  {
    part: 'Check the centrioles',
    title: 'No cilium? Look at the surface',
    state: cellState(LAB, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `This cell has <strong>no cilium</strong>. You can often still tell: the basal body sits <strong>closer to the cell's surface</strong>, the daughter deeper. Click <strong>C1</strong> and <strong>C2</strong> in the box to look at both before you answer.
${practice('lab')}`,
    onEnter: practiceStep('lab'),
  },
  {
    part: 'Check the centrioles',
    title: 'When you can\'t tell',
    state: cellState(DEEP, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `Another cell with no cilium. Look at both, then answer each one.
${practice('deep')}`,
    onEnter: practiceStep('deep'),
  },
  {
    part: 'When the model is wrong',
    title: 'The model can miss',
    state: cellState(ONE, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `The model is not always right. On this cell it found only <strong>one</strong> centriole.
<ul>
<li><strong>It found fewer than two.</strong> Check the one it found, then look close by for its partner. If you can't find it, Submit with <strong>Need help: One centriole missing</strong>.</li>
<li><strong>It marked something else.</strong> If you scroll through the slices and there is no ring and no pair of bars, choose <strong>Not a centriole</strong>. Pyr takes that point out.</li>
</ul>
<p>Marking a centriole the model missed is the one time you place a point yourself: the box tells you which layer to click, then <strong>Ctrl+click</strong> on the centriole.</p>`,
    onEnter() { setTimeout(() => visit(ONE.predictions[0]), 900); },
  },
  {
    part: 'When the model is wrong',
    title: 'Handy to know',
    state: cellState(DEMO, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `Here is the quest box once more, on the first practice cell. Try each part:
${practice('tour')}
<ul>
<li><strong>C1</strong>, <strong>C2</strong> and <strong>Cilium</strong> get a green tick as each is done. Click one to go back and change your answer.</li>
<li>The <strong>arrow</strong> takes you back to the point. <strong>Autopilot</strong> turns the flying and slice flipping off, and the <strong>speaker</strong> turns the sounds off.</li>
<li>Hold <kbd>D</kbd> to hide the cell colors in 2D and see the EM underneath. Let go and they come back.</li>
<li>If you give both the same name, the other one switches for you.</li>
<li>In a quest, <strong>Submit</strong> comes after the cilium: you choose the <strong>cilium status</strong> there.</li>
</ul>
<p>You can hold three cells at a time, and <strong>Release</strong> sends one back. Ready for a real one?</p>`,
    nextLabel: 'Open Cilia Quest 2',
    notNowLabel: 'Not now',
    onEnter() { setTimeout(() => openBox('tour'), 300); },
  },
];
/** Every box over the viewer opens with the EM beside the 3D view. */
export const steps: Step[] = allSteps.map(st => st.modal ? { ...st, onEnter() { closeBox(); return st.onEnter?.(); } } : {
  ...st,
  onEnter() { closeBox(); splitScreen(); return st.onEnter?.(); },
});
