/**
 * Tutorial 16 : Cilia Quest 2 Training
 * --------------------------------------------------------------
 * Its own training (Ames 2026-12-06: "we should have a separate Cilia Quest 2
 * training that focuses on skills needed for Quest 2"). Cilia Quest Training
 * (tutorial 14, tutorial-cilia.ts) teaches finding and marking by hand; this
 * one teaches checking what the model found:
 *   1. the model goes first: a real cell with its two light blue predictions;
 *   2. basal body or daughter centriole, on that cell, with the quest's own
 *      four answers (click, or keys 1 to 4) and Pyr flipping the slices;
 *   3. a cell with no cilium, where the surface tells them apart;
 *   4. a cell where nobody can tell: Unsure;
 *   5. a cell where the model found only one, and what Not a centriole is for;
 *   6. the cilium after the last answer, then the controls and Submit.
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
import { questWork, activeWorkId, questOnScreen, saveQuestWork, markQuestOnScreen } from './annotation_quests';
import { stopWatching } from './tutorial-3';
import { flight, flyTo, flipbook, stopFlight, answerNote } from './util/quest_flight';
import imgQuest2 from './images/cilia-quest2-annotated.jpg';

export const CILIA2_TUTORIAL = 16;

/** Start it the way every menu entry does (Tutorial.vue, tutorial-3.ts). */
export function startCilia2Tutorial() {
  document.dispatchEvent(new CustomEvent('nge:tutorial-start', { detail: { id: CILIA2_TUTORIAL } }));
}

// ── The cells ────────────────────────────────────────────────────────────
type Answer = 'Basal body' | 'Daughter' | 'Unsure' | 'Not a centriole';
const CHOICES: Answer[] = ['Basal body', 'Daughter', 'Unsure', 'Not a centriole'];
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

// ── The viewer ───────────────────────────────────────────────────────────
const viewer = (): any => (window as any).viewer;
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

// ── The checks ───────────────────────────────────────────────────────────
interface Check { cell: Cell; at: number; answer: Answer; right: string; hint: Partial<Record<Answer, string>> }
const IS_ONE = 'Flip through a few more slices: there is a small dark barrel here, and that is a centriole.';
const CHECKS: Record<string, Check> = {
  demo1: {
    cell: DEMO, at: 0, answer: 'Daughter',
    right: 'No cilium grows from this one, and it sits a little deeper in the cell. It is the <strong>daughter centriole</strong>, and Pyr has put a red point on it in that layer.',
    hint: {
      'Basal body': 'Not this one. The basal body is the one the cilium grows from. Look at the other prediction, then come back.',
      'Unsure': 'This cell has a clear cilium, so you can tell. The cilium grows from one of the two: which one?',
      'Not a centriole': IS_ONE,
    },
  },
  demo2: {
    cell: DEMO, at: 1, answer: 'Basal body',
    right: 'The cilium grows from this one, right at the cell\'s surface. It is the <strong>basal body</strong>, and Pyr has put a gold point on it.',
    hint: {
      'Daughter': 'Not this one. Follow the thin tube of the cilium back to where it starts: it starts here.',
      'Unsure': 'The cilium starts right here, so this one you can tell.',
      'Not a centriole': IS_ONE,
    },
  },
  lab: {
    cell: LAB, at: 0, answer: 'Basal body',
    right: 'There is no cilium here, but this centriole sits closer to the cell\'s surface than its partner, so it is the <strong>basal body</strong>. That is the lab\'s own answer for this cell.',
    hint: {
      'Daughter': 'Not this one. With no cilium, look at which of the two sits closer to the cell\'s surface. Compare it with prediction 2.',
      'Unsure': 'These two can be told apart: one sits closer to the cell\'s surface than the other. Compare it with prediction 2.',
      'Not a centriole': IS_ONE,
    },
  },
  deep: {
    cell: DEEP, at: 0, answer: 'Unsure',
    right: 'Both centrioles sit deep inside the cell, side by side, and there is no cilium. Nobody can tell which is which, so <strong>Unsure</strong> is the honest answer. The lab would rather have Unsure than a guess.',
    hint: {
      'Basal body': 'What makes it the basal body? There is no cilium, and neither one is closer to the surface. When you cannot tell, say so.',
      'Daughter': 'What makes it the daughter? There is no cilium, and neither one is closer to the surface. When you cannot tell, say so.',
      'Not a centriole': IS_ONE,
    },
  },
};
const note = (kind: 'ok' | 'warn' | '', html: string) => `<div class="nge-hud-note${kind ? ' nge-hud-note--' + kind : ''}">${html}</div>`;
/** The quest's four answers, with their keys, and a way back to the point. */
function check(id: keyof typeof CHECKS) {
  return `<div class="nge-cq-quiz nge-c2-quiz" data-nge-c2-check="${id}">`
    + CHOICES.map((c, i) => `<button type="button" class="nge-cq-choice" data-nge-c2-pick="${c}"><kbd class="nge-c2-key">${i + 1}</kbd> ${c}</button>`).join('')
    + `</div><div class="nge-c2-row"><button type="button" class="nge-hud-btn nge-hud-btn--sm" data-nge-c2-go="${id}" title="Go back to this prediction">↗ Go back to it</button></div>`
    + `<div data-nge-c2-feedback></div>`;
}
function checkStep(id: keyof typeof CHECKS) {
  return () => {
    (window as any).__ngeStepPending = true;
    const c = CHECKS[id];
    // The step's view is still loading as the box opens.
    setTimeout(() => { if (onCheck() === id) visit(c.cell.predictions[c.at]); }, 900);
  };
}
/** The check in the box on screen, if this training is showing one. */
function onCheck(): string {
  if (useTutorialStore().activeTutorial !== CILIA2_TUTORIAL) return '';
  return document.querySelector<HTMLElement>('.introductionStep [data-nge-c2-check]')?.dataset.ngeC2Check || '';
}
function answer(id: string, picked: Answer) {
  const c = CHECKS[id];
  const quiz = document.querySelector<HTMLElement>(`.introductionStep [data-nge-c2-check="${id}"]`);
  if (!c || !quiz) return;
  const right = picked === c.answer;
  quiz.querySelectorAll<HTMLElement>('.nge-cq-choice').forEach(b => {
    b.classList.remove('nge-cq-choice--right', 'nge-cq-choice--wrong');
    if (b.dataset.ngeC2Pick === picked) b.classList.add(right ? 'nge-cq-choice--right' : 'nge-cq-choice--wrong');
  });
  const fb = document.querySelector<HTMLElement>('.introductionStep [data-nge-c2-feedback]');
  if (fb) fb.innerHTML = right ? note('ok', `Right! ${c.right}`) : note('warn', c.hint[picked] || 'Not this one. Look again and try another.');
  if (right) {
    try { answerNote(picked); } catch { /* quiet */ }
    confirmPoint(c);
    (window as any).__ngeStepPending = false;
    document.querySelectorAll('.introductionStep .nge-tut-nudge').forEach(el => el.remove());
  }
}
/** As in the quest: a prediction called the basal body or the daughter gets
 *  its point in that layer. */
function confirmPoint(c: Check) {
  if (c.answer !== 'Basal body' && c.answer !== 'Daughter') return;
  const name = c.answer === 'Basal body' ? LAYER.basal : LAYER.daughter;
  try {
    const ml = (viewer()?.layerManager?.managedLayers ?? []).find((l: any) => l.name === name);
    const home = ml?.layer?.localAnnotations;
    if (!home || [...home].length) return;
    const specs: any[] = home.properties?.value ?? home.properties ?? [];
    // The same call the quest makes (annotation_quests.ts placeConfirmed).
    home.add({
      type: 0 /* a point */, id: `mine-${c.at}`, point: Float32Array.from(center(c.cell.predictions[c.at])),
      relatedSegments: (home.relationships ?? []).map(() => []), properties: specs.map((q: any) => q?.default ?? 0),
    }, true).dispose();
  } catch { /* the next box shows it */ }
}
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement | null;
  const go = t?.closest?.('[data-nge-c2-go]') as HTMLElement | null;
  if (go) {
    e.preventDefault();
    const what = go.dataset.ngeC2Go || '';
    const c = CHECKS[what];
    if (c) visit(c.cell.predictions[c.at]);
    else if (/^(demo|lab|deep|one):\d$/.test(what)) {
      const [k, i] = what.split(':');
      const cell = ({ demo: DEMO, lab: LAB, deep: DEEP, one: ONE } as Record<string, Cell>)[k];
      if (cell.predictions[Number(i)]) visit(cell.predictions[Number(i)]);
    }
    return;
  }
  const pick = t?.closest?.('[data-nge-c2-pick]') as HTMLElement | null;
  if (!pick) return;
  e.preventDefault();
  const id = (pick.closest('[data-nge-c2-check]') as HTMLElement | null)?.dataset.ngeC2Check || '';
  answer(id, pick.dataset.ngeC2Pick as Answer);
}, true);
// Keys 1 to 4, as in the quest, while a check is on screen.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key)) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
  const id = onCheck();
  if (!id) return;
  e.preventDefault(); e.stopPropagation();
  answer(id, CHOICES[Number(e.key) - 1]);
}, true);

// ── The boxes ────────────────────────────────────────────────────────────
const MIDDLE = { element: 'body', x: 0.5, y: 0.5 };
const OVER_3D = { element: '.neuroglancer-rendered-data-panel.nge-3d-panel', x: 0.5, y: 0.03 };
const BOX_W = '400px';
const chip = (name: string, color: string) => `<span class="nge-hud-chip" style="border-color:${color};color:${color}">${name}</span>`;
const goChip = (name: string, what: string) =>
  `<span class="nge-hud-chip nge-cq-go" data-nge-c2-go="${what}" title="Click to go to it" style="border-color:${COLORS.predicted};color:${COLORS.predicted}">${name}</span>`;
const PRED = chip('Predicted centrioles', COLORS.predicted), BB = chip('Basal body', COLORS.basal), DC = chip('Daughter centriole', COLORS.daughter), CL = chip('Cilium centerline', COLORS.centerline);

export const steps: Step[] = [
  {
    part: 'The model goes first',
    title: 'Cilia Quest 2 Training',
    image: imgQuest2,
    modal: true,
    position: MIDDLE,
    width: '620px',
    text: `In **Cilia Quest 2** a computer model has already looked at each cell and marked where it thinks the two **centrioles** are. You don't hunt for them. You **check** them, then trace the cilium.

This training takes about four minutes. You'll check the model's predictions on real cells and we'll tell you how you did. Nothing here goes to the lab.

New to cilia? **Cilia Quest Training** in the menu shows what a cilium and its centrioles look like, and how to mark them by hand.`,
    nextLabel: 'Start',
    onEnter: leaveQuestScreen,
  },
  {
    part: 'The model goes first',
    title: 'A cell with its predictions',
    state: cellState(DEMO, 1),
    position: OVER_3D,
    width: BOX_W,
    html: `This is how a Cilia Quest 2 cell opens. The light blue points are the model's ${PRED}:
<ul>
<li>${goChip('Prediction 1', 'demo:0')}</li>
<li>${goChip('Prediction 2', 'demo:1')}</li>
</ul>
Click one to go to it. Pyr flies there and flips through the slices around it, so you can see the whole centriole: a small dark barrel.
<p>The three empty layers are yours to fill: ${BB}, ${DC} and ${CL}.</p>`,
    onEnter() { setTimeout(() => visit(DEMO.predictions[1]), 900); },
  },
  {
    part: 'Check the centrioles',
    title: 'Which one is this?',
    state: cellState(DEMO, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `Pyr has taken you to <strong>prediction 1</strong>. Each prediction gets one of four answers. Click one, or press <strong>1</strong> to <strong>4</strong>.
<p>The <strong>basal body</strong> is the centriole the cilium grows from. The <strong>daughter centriole</strong> is its partner, with no cilium. This cell has a cilium: does it grow from this one?</p>
${check('demo1')}`,
    onEnter: checkStep('demo1'),
  },
  {
    part: 'Check the centrioles',
    title: 'And the other one',
    state: cellState(DEMO, 1, { daughter: 0 }),
    position: OVER_3D,
    width: BOX_W,
    html: `Now <strong>prediction 2</strong>. Your first answer is in the ${DC} layer, in red.
${check('demo2')}`,
    onEnter: checkStep('demo2'),
  },
  {
    part: 'Check the centrioles',
    title: 'No cilium? Look at the surface',
    state: cellState(LAB, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `A new cell, and this one has <strong>no cilium</strong>. You can often still tell the two apart: the basal body sits <strong>closer to the cell's surface</strong>, and the daughter sits deeper.
<p>This is prediction 1. Compare it with ${goChip('prediction 2', 'lab:1')}, then answer.</p>
${check('lab')}`,
    onEnter: checkStep('lab'),
  },
  {
    part: 'Check the centrioles',
    title: 'When you can\'t tell',
    state: cellState(DEEP, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `Another cell with no cilium. Look at both: this is prediction 1, and here is ${goChip('prediction 2', 'deep:1')}. Which one is prediction 1?
${check('deep')}`,
    onEnter: checkStep('deep'),
  },
  {
    part: 'When the model is wrong',
    title: 'The model can miss',
    state: cellState(ONE, 0),
    position: OVER_3D,
    width: BOX_W,
    html: `The model is not always right. On this cell it found only <strong>one</strong> centriole.
<ul>
<li><strong>It found fewer than two.</strong> Check the one it found, then look close by for its partner. If you find it, select its layer, ${BB} or ${DC}, and <strong>Ctrl+click</strong> on it. If you can't, Submit with <strong>Need help: One centriole missing</strong>.</li>
<li><strong>It marked something else.</strong> If you flip through the slices and there is no dark barrel, choose <strong>Not a centriole</strong>. Pyr takes that point out, and you mark the real one by hand if you can find it.</li>
</ul>`,
    onEnter() { setTimeout(() => visit(ONE.predictions[0]), 900); },
  },
  {
    part: 'Then the cilium',
    title: 'Trace the cilium',
    state: { ...cellState(DEMO, 1, { daughter: 0, basal: 1, line: true }), crossSectionScale: 0.6, selectedLayer: { layer: LAYER.centerline, visible: false } },
    position: OVER_3D,
    width: BOX_W,
    html: `Back on the first cell, with both centrioles confirmed. After your last answer Pyr takes you to the <strong>basal body</strong> with the line tool ready in the ${CL} layer.
<p>Hold <strong>Ctrl</strong> and click along the middle of the cilium, base to tip, then press <strong>Enter</strong>. The quest box shows its length as you go. Here is the finished line, in green.</p>
<p>No cilium to trace? Press <strong>No cilium</strong> in the quest box and it opens Submit for you.</p>`,
  },
  {
    part: 'Then the cilium',
    title: 'Handy to know',
    position: MIDDLE,
    modal: true,
    width: '560px',
    html: `In a real Cilia Quest 2:
<ul>
<li>The quest box's top bar shows <strong>C1</strong>, <strong>C2</strong> and <strong>Cilium</strong>, with a green tick as each is done. Click one to go back and change your answer.</li>
<li>The <strong>↗</strong> arrow takes you back to a prediction. The <strong>paper plane</strong> turns the flying and slice flipping off, and the <strong>speaker</strong> turns the sounds off.</li>
<li>If you give both predictions the same name, the other one switches for you.</li>
<li>Press <strong>Submit</strong> and choose the <strong>cilium status</strong>. The small <strong>i</strong> beside Split and Merged shows what those mean.</li>
</ul>
<p>You can hold three cells at a time, and <strong>Release</strong> sends one back. Ready for a real one?</p>`,
    nextLabel: 'Open Cilia Quest 2',
    notNowLabel: 'Not now',
  },
];
