<script setup lang="ts">
/**
 * Lab meeting (Ames 2026-12-05): her Seung Lab meeting talk of December 7,
 * 2026 as a show inside Pyr, on the frame of the November 23 preview: the
 * holographic panel, the turning neuron, the Starship and Nurro. Opened from
 * the menu as "Lab meeting".
 *
 * The slides follow the Google Slides deck "Amy Lab Meeting Dec 7" in order
 * and wording. Every number is in TALK (util/lab_meeting_stats.ts), a
 * snapshot; nothing here reads the database.
 *
 * Two versions from the one list of scenes below: the full talk (admins),
 * and the player version, which shows only the scenes marked `players`.
 *
 * Keys: Right or Space for next, Left for back, P to play by itself,
 * Home and End, Esc to close. A slide stays until the presenter moves on.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { flyNurroAcross } from '../util/nurro_fly';
import shipUrl from '../../static/badges/pyr/center-art/exploration/starship.png';
import nurroSuper from '../../static/nurro/nurro-super-v2.png';
import nurroHome from '../../static/nurro/nurro-at-home.png';
import nurroLaser from '../../static/nurro/nurro-laser-teach.png';
import nurroCool from '../../static/nurro/nurro-success.png';
import nurroScope from '../../static/nurro/nurro-microscope.png';
import nurroInspect from '../../static/nurro/nurro-inspector.png';
import nurroBusy from '../../static/nurro/nurro-wheres.png';
import nurroSly from '../../static/nurro/nurro-experiment-recap.png';
import nurroBuild from '../../static/nurro/nurro-construction.png';
import reportArt from '../images/report-form.jpg';
import replyArt from '../images/report-reply.jpg';
import teamArt from '../images/team-play.jpg';
import accessRequestArt from '../images/access-request.jpg';
import accessDatasetsArt from '../images/access-datasets.jpg';
import simReviewArt from '../images/sim-review.jpg';
import simCellArt from '../images/sim-cell.jpg';
import nurroPopcorn from '../../static/nurro/nurro-popcorn-card.png';
import imgTwo from '../images/highlight-two.jpg';
import imgChain from '../images/highlight-chain.jpg';
import imgOne from '../images/highlight-one.jpg';
import imgSoma from '../images/highlight-soma.jpg';
import imgBeyond from '../images/highlight-beyond.jpg';
import imgDim from '../images/highlight-dim.jpg';
import imgPoint from '../images/highlight-point.jpg';
import imgColors from '../images/highlight-colors.jpg';
import { ensureIntroStyle, introFrameSvg } from '../util/intro_tour';
import { createNeuronLayer, type NeuronLayer } from '../util/lab_neuron';
import { TALK } from '../util/lab_meeting_stats';

/** full: the viewer may see the whole talk (an admin). Others get the player version. */
const props = defineProps<{ full?: boolean }>();
const emit = defineEmits<{ (e: 'hide'): void }>();

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const HL_IMG: Record<string, string> = { two: imgTwo, chain: imgChain, one: imgOne, point: imgPoint, soma: imgSoma, beyond: imgBeyond, dim: imgDim, colors: imgColors };

// ── Scenes, in the deck's order ─────────────────────────────────────────────
type SceneId = 'title' | 'whatIs' | 'infra' | 'security' | 'access' | 'features' | 'allTime' | 'weekly' | 'chat' | 'datasets' | 'play'
  | 'triageIntro' | 'triage' | 'triageFun' | 'onlyInPyr' | 'tutorials' | 'tutProgress' | 'trainingSim' | 'highlight' | 'inProgress' | 'teamPlay' | 'radio' | 'backup' | 'gates' | 'whoEdits' | 'retention' | 'loading2d' | 'lessWork';
interface Scene {
  id: SceneId;
  /** In the player version too. Leave false for anything not meant for players. */
  players: boolean;
  /** How bright the neuron is behind the slide. */
  glow: number;
  /** Mirror Nurro so his pointer aims up at the slide, not off the edge (Ames 2026-12-06). */
  flip?: boolean;
  /** A wide picture of Nurro gets more room. */
  wide?: boolean;
  /** Nurro's picture and words; no words, no Nurro. */
  pose?: string; say?: string;
  /** Sparks: [ms into the slide, element]. */
  bursts?: [number, string][];
}
/** The only slides the Starship crosses. */
/* None now: the Starship was taken out of the show (Ames 2026-12-06). */
const SHIP_SCENES: SceneId[] = [];
const ALL_SCENES: Scene[] = [
  { id: 'title', players: true, glow: 0.75, bursts: [[2800, '.lm-title']] },
  { id: 'whatIs', players: true, glow: 0.5, pose: nurroSuper, say: 'Real cells, real science!', bursts: [[2300, '.lm-duo-n']] },
  { id: 'infra', players: false, glow: 0.16 },
  { id: 'security', players: false, glow: 0.16, pose: nurroSly, say: 'Go on, try to break in!' },
  { id: 'access', players: false, glow: 0.16 },
  { id: 'features', players: false, glow: 0.16, pose: nurroBuild, wide: true, say: 'Under construction, always!' },
  { id: 'allTime', players: true, glow: 0.3, pose: nurroCool, say: 'Look at those numbers go!', bursts: [[2400, '.lm-card:nth-child(1)'], [2800, '.lm-card:nth-child(2)']] },
  { id: 'weekly', players: true, glow: 0.3, pose: nurroLaser, flip: true, say: 'Busy week after busy week!', bursts: [[2600, '.lm-card:nth-child(3)']] },
  { id: 'chat', players: true, glow: 0.3, pose: nurroPopcorn, say: 'Best crew in the galaxy!', bursts: [[2400, '.lm-card:nth-child(2)']] },
  { id: 'datasets', players: true, glow: 0.22, pose: nurroInspect, say: 'So many brains to explore!' },
  { id: 'play', bursts: [[1300, '.lm-hero-n']], players: true, glow: 0.22 },
  { id: 'triage', players: false, glow: 0.2 },
  { id: 'triageFun', players: false, glow: 0.2 },
  // The how-it-works slide comes after the numbers (Ames 2026-12-07).
  { id: 'triageIntro', players: false, glow: 0.16 },
  { id: 'onlyInPyr', players: true, glow: 0.6, bursts: [[900, '.lm-title']] },
  { id: 'tutorials', players: true, glow: 0.2 },
  { id: 'tutProgress', players: false, glow: 0.2 },
  { id: 'trainingSim', players: true, glow: 0.2 },
  { id: 'highlight', players: true, glow: 0.14, pose: nurroScope, say: 'Color a branch with one click!' },
  { id: 'inProgress', players: false, glow: 0.18 },
  { id: 'teamPlay', players: false, glow: 0.16 },
  { id: 'radio', players: true, glow: 0.24, bursts: [[1200, '.lm-radio .lm-card:nth-child(1)']] },
  { id: 'backup', players: false, glow: 0.7 },
  { id: 'gates', players: false, glow: 0.14 },
  { id: 'whoEdits', players: false, glow: 0.2 },
  { id: 'retention', players: false, glow: 0.2 },
  { id: 'loading2d', players: false, glow: 0.16, bursts: [[2200, '.lm-x']] },
  { id: 'lessWork', players: false, glow: 0.16 },
];
/** An admin opens the full talk and can look at the player version; a player has only theirs. */
const cut = ref<'full' | 'players'>(props.full ? 'full' : 'players');
const SCENES = computed(() => ALL_SCENES.filter(s => cut.value === 'full' || s.players));

const idx = ref(0);
const scene = computed(() => SCENES.value[Math.min(idx.value, SCENES.value.length - 1)]);
/** Playing by itself (P): each slide moves on after AUTO_MS. Off unless asked: a talk goes at the speaker's pace. */
const auto = ref(false);
const AUTO_MS = 16000;
const now = ref(performance.now());
const sceneStart = ref(performance.now());
/** Milliseconds since the slide began. */
const t = computed(() => now.value - sceneStart.value);

function go(i: number) {
  if (i < 0 || i >= SCENES.value.length) return;
  idx.value = i;
  sceneStart.value = performance.now();
  stickerAt.value = null;
  warp = 1;
  sceneEntered(SCENES.value[i].id);
}
/** The gold note on "what Pyr is" waits for a click (Ames 2026-12-06): ms into the slide when it was stuck on, or null. */
const stickerAt = ref<number | null>(null);
/** Slides whose last part waits for a click: the gold note, and the speed numbers under "How Pyr is built". */
const HAS_BUILD: SceneId[] = ['whatIs', 'infra', 'play'];
const afterBuild = (ms = 0) => stickerAt.value !== null && (reduced || t.value >= stickerAt.value + ms);
function showSticker() {
  stickerAt.value = t.value;
  if (scene.value.id === 'whatIs') setTimeout(() => { if (stickerAt.value !== null) burstAt('.lm-sticker', 60); }, 600);
}
const next = () => {
  if (HAS_BUILD.includes(scene.value.id) && stickerAt.value === null) showSticker();
  else if (idx.value >= SCENES.value.length - 1) auto.value = false;
  else go(idx.value + 1);
};
const prev = () => go(idx.value - 1);
function toggleAuto() { auto.value = !auto.value; if (auto.value) sceneStart.value = performance.now() - Math.min(t.value, 6000); }
function toggleCut() {
  if (!props.full) return;
  const id = scene.value.id;
  cut.value = cut.value === 'full' ? 'players' : 'full';
  const at = SCENES.value.findIndex(s => s.id === id);
  go(at >= 0 ? at : 0);
}

// ── Easing and counters ────────────────────────────────────────────────────
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
/** Counting numbers finish in half the time they are given (Ames 2026-12-06: finish sooner). */
const COUNT_SPEED = 0.5;
/** A number counting up to `to` over `dur` ms after `delay`; `dec` decimal places. */
function count(to: number, delay = 0, dur = 2000, dec = 0) {
  const q = reduced ? 1 : easeOut(clamp01((t.value - delay) / (dur * COUNT_SPEED)));
  return dec ? (to * q).toFixed(dec) : fmt(to * q);
}
const after = (ms: number) => reduced || t.value >= ms;
const pad2 = (n: number) => String(n).padStart(2, '0');
/** A line split into words and letters, each letter lighting up in turn. */
function lettered(words: { word: string; cls: string }[], step = 45) {
  let n = 0;
  return words.map(w => ({ ...w, letters: [...w.word].map(ch => ({ ch: ch === ' ' ? ' ' : ch, d: (n++) * step })) }));
}
const TAGLINE = lettered([{ word: TALK.title.tagline[0], cls: 'lm-tag-a' }, { word: TALK.title.tagline[1], cls: 'lm-tag-b' }]);

// Nurro's words, typed out.
const spoken = computed(() => {
  const s = scene.value.say ?? '';
  if (reduced) return s;
  return s.slice(0, Math.floor(clamp01((t.value - 1700) / (s.length * 32)) * s.length));
});

// ── The slides that share a shape ───────────────────────────────────────────
/** Four cut-corner stat cards: all time, edits a week, chat. */
const cardSlide = computed(() => {
  const id = scene.value.id;
  return id === 'allTime' ? TALK.allTime : id === 'weekly' ? TALK.weekly : id === 'chat' ? TALK.chat : null;
});
/** Edits week by week as a line, on the edits a week slide; null when there are no weeks to draw. */
const LINE_W = 800, LINE_H = 190;
const weekLine = computed(() => {
  const w = scene.value.id === 'weekly' ? TALK.weekly.weeks : [];
  if (w.length < 2) return null;
  const padX = 46, top = 30, base = LINE_H - 26, max = Math.max(...w.map(r => r.edits));
  const pts = w.map((r, i) => ({ ...r, x: padX + (LINE_W - padX * 2) * i / (w.length - 1), y: base - (base - top) * r.edits / max, top: r.edits === max }));
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  return { pts, path, area: `${path} L${pts[pts.length - 1].x} ${base} L${pts[0].x} ${base} Z`, grid: [0, 0.5, 1].map(q => ({ y: base - (base - top) * q })) };
});
/** Bars with a line of words above each, and a column of numbers beside them. */
interface Seg { w: number; c: string; }
interface BarRow { strong: string; gold: string; rest: string; segs: Seg[]; }
const CYAN = '#3fd8ff', SLATE = '#4a5f96', GOLD = '#ffcf4a', PALE = '#9fe9ff';
const rowSub = computed(() => (rowSlide.value as { sub?: string } | null)?.sub ?? '');
const rowSlide = computed(() => {
  const id = scene.value.id;
  if (id === 'datasets') {
    const d = TALK.datasets, max = Math.max(...d.rows.map(r => r.edits));
    return { ...d, key: [] as { c: string; label: string }[], rows: d.rows.map((r): BarRow => ({ strong: `${r.name}:`, gold: `${fmt(r.edits)} edits`, rest: `by ${r.players} players`, segs: [{ w: r.edits / max, c: CYAN }] })) };
  }
  if (id === 'triage') {
    const d = TALK.triage, max = Math.max(...d.rows.map(r => r.total));
    return { ...d, key: [{ c: CYAN, label: 'Done' }, { c: PALE, label: 'Reviewed and closed' }, { c: GOLD, label: 'Open' }],
      // A dismissed report was read and answered too: it counts as handled (Ames 2026-12-06).
      rows: d.rows.map((r): BarRow => ({ strong: `${r.total} ${r.name}:`, gold: `${r.done + r.dismissed} handled`, rest: ` (${r.done} done, ${r.dismissed} reviewed and closed), ${r.open} open`,
        segs: [{ w: r.done / max, c: CYAN }, { w: r.dismissed / max, c: PALE }, { w: r.open / max, c: GOLD }] })) };
  }
  if (id === 'whoEdits') {
    const d = TALK.whoEdits, max = Math.max(...d.rows.map(r => r.edits));
    return { ...d, key: [] as { c: string; label: string }[], rows: d.rows.map((r): BarRow => ({ strong: `${r.name}:`, gold: `${fmt(r.edits)} edits`, rest: `(${r.pct}%)`, segs: [{ w: r.edits / max, c: CYAN }] })) };
  }
  if (id === 'retention') {
    const d = TALK.retention, max = Math.max(...d.rows.map(r => r.still + r.quiet));
    return { ...d, key: [{ c: CYAN, label: 'Still editing' }, { c: SLATE, label: 'Quiet' }],
      rows: d.rows.map((r): BarRow => ({ strong: `${r.name}:`, gold: `${r.still} still editing`, rest: `, ${r.quiet} quiet`, segs: [{ w: r.still / max, c: CYAN }, { w: r.quiet / max, c: SLATE }] })) };
  }
  return null;
});
/** Lines of code by feature area, in two columns as on the slide. */
const featCols = computed(() => {
  const a = TALK.features.areas, max = Math.max(...a.map(r => r.lines)), half = Math.ceil(a.length / 2);
  const rows = a.map((r, i) => ({ ...r, w: r.lines / max, d: 500 + i * 110 }));
  return [rows.slice(0, half), rows.slice(half)];
});

// ── The sky: stars, nebula, the Starship and sparks, on one canvas ─────────
const sky = ref<HTMLCanvasElement | null>(null);
const root = ref<HTMLElement | null>(null);
/** The popup itself: everything is laid out and drawn inside it. */
const stage = ref<HTMLElement | null>(null);
/** The circuit frame from the Play popup (intro_tour.ts), drawn to the popup's size, a little larger in scale. */
const frameHost = ref<HTMLElement | null>(null);
const FRAME_SCALE = 1.6;
/** A real MICrONS neuron turning behind everything (Ames: "Need a neuron rotating in the background"). */
const neuronCv = ref<HTMLCanvasElement | null>(null);
let neuron: NeuronLayer | null = null, neuronAng = 0.4, neuronIn = 0;
let neuronGlow = 0.6;
let raf = 0, warp = 1, W = 0, H = 0, dpr = 1;
interface Star { x: number; y: number; z: number; px: number; py: number; }
interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number; c: string; }
let stars: Star[] = [];
let sparks: Spark[] = [];
const shipImg = new Image();
shipImg.src = shipUrl;
const SPARKS = ['#3fd8ff', '#ffcf4a', '#9fdcff', '#ffffff'];

function resize() {
  const cv = sky.value!;
  dpr = Math.min(2, devicePixelRatio || 1);
  W = stage.value?.clientWidth || innerWidth; H = stage.value?.clientHeight || innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  if (frameHost.value) frameHost.value.innerHTML = introFrameSvg(W / FRAME_SCALE, H / FRAME_SCALE, 18);
  neuron?.resize();
}
function newStar(far = false): Star {
  return { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: far ? 1 : Math.random(), px: NaN, py: NaN };
}

/** Where the ship is at time s (ms into the scene), or null when away. */
type Flight = { from: number; ms: number; at: (q: number) => [number, number]; scale: number };
let flights: Flight[] = [];
/** Title slide (Ames 2026-12-06): Nurro flies across and off the page with his jets (the game's
 *  own fly-by), then comes back in from the left and settles in his corner. No flip. */
const titleLanded = ref(false);
let titleFlyTimer = 0;
/** Where the title's baseline sits, in ems from its top, so the traced
 *  outline lies exactly on the letters (measured, since it depends on the font). */
const titleEl = ref<HTMLElement | null>(null);
const titleBase = ref(0.86);
function measureTitle() {
  const h = titleEl.value, probe = h?.querySelector('.lm-title-probe');
  if (!h || !probe) return;
  const size = parseFloat(getComputedStyle(h).fontSize), box = h.getBoundingClientRect();
  // offsetHeight is the laid out height; the ratio undoes any scaling of the stage
  const k = h.offsetHeight ? box.height / h.offsetHeight : 1;
  if (size && k) titleBase.value = (probe.getBoundingClientRect().top - box.top) / k / size;
}
function sceneEntered(id: SceneId) {
  flights = [];
  if (id === 'title') {
    void nextTick(measureTitle);
    setTimeout(measureTitle, 600);
    void (document as any).fonts?.ready?.then?.(measureTitle);
  }
  clearTimeout(titleFlyTimer);
  titleLanded.value = false;
  if (id === 'title') {
    titleFlyTimer = window.setTimeout(() => {
      void flyNurroAcross(undefined, 'loop').then(() => { if (scene.value.id === 'title') titleLanded.value = true; });
    }, 2600);
  }
  const arc = (x0: number, y0: number, x1: number, y1: number, lift: number) =>
    (q: number): [number, number] => [x0 + (x1 - x0) * q, y0 + (y1 - y0) * q - Math.sin(q * Math.PI) * lift];
  if (id === 'title') {
    // No Starship on the title slide (Ames 2026-12-06).
  } else if (SHIP_SCENES.includes(id)) {   // only on a few calm slides: she asked for less Starship, and none over numbers (Ames 2026-12-06)
    // A quick pass across the screen, alternating sides.
    const path = idx.value % 2 === 1 ? arc(-0.1, 0.85, 1.1, 0.12, 0.1) : arc(1.1, 0.8, -0.1, 0.18, 0.1);
    flights.push({ from: 150, ms: 2300, scale: 0.75, at: q => { const [x, y] = path(q); return [x * W, y * H]; } });
  }
}
function burst(x: number, y: number, n: number, colors: string[], speed = 1) {
  if (reduced) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (120 + Math.random() * 380) * speed;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.9 + Math.random() * 0.9, r: 1.5 + Math.random() * 2.5, c: colors[i % colors.length] });
  }
}
/** Sparks from the middle of an element, in the scene's colors. */
function burstAt(sel: string, n = 70) {
  const el = root.value?.querySelector(sel) as HTMLElement | null;
  if (!el) return;
  const b = el.getBoundingClientRect(), o = stage.value!.getBoundingClientRect();
  burst(b.left - o.left + b.width / 2, b.top - o.top + b.height / 2, n, SPARKS);
}

const NEBULA: [number, number, number][] = [[40, 110, 230], [30, 80, 190], [50, 150, 240]];
let lastFrame = performance.now(), lastShip: [number, number] | null = null;
function frame(nowMs: number) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (nowMs - lastFrame) / 1000);
  lastFrame = nowMs;
  now.value = nowMs;
  const cv = sky.value;
  if (!cv) return;
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Nebula.
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  const tt = nowMs / 1000;
  const blobs: [number, number, number][] = [
    [0.22 + Math.sin(tt * 0.05) * 0.05, 0.3, 0.55],
    [0.8, 0.7 + Math.cos(tt * 0.04) * 0.05, 0.6],
    [0.6 + Math.cos(tt * 0.03) * 0.08, 0.15, 0.4],
  ];
  ctx.globalCompositeOperation = 'lighter';
  blobs.forEach(([bx, by, br], i) => {
    // One steady Pyr blue, no colored nebulas per scene (Ames: "I don't like that gradient color").
    const [r, g, b] = NEBULA[i];
    const gr = ctx.createRadialGradient(bx * W, by * H, 0, bx * W, by * H, br * Math.max(W, H));
    gr.addColorStop(0, `rgba(${r | 0},${g | 0},${b | 0},0.14)`);
    gr.addColorStop(1, `rgba(${r | 0},${g | 0},${b | 0},0)`);
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
  });
  // The neuron, turning; it spins up with the warp at each scene change.
  if (neuron) {
    neuronIn = Math.min(1, neuronIn + dt / 2.5);
    if (!reduced) neuronAng += dt * (0.02 + warp * warp * 0.7);
    neuronGlow += (scene.value.glow - neuronGlow) * Math.min(1, dt * 1.2);
    // Always the cool blues of Pyr, never the scene's pinks (Ames: "too creepy").
    neuron.draw(neuronAng, [120, 210, 255], [200, 235, 255], neuronGlow * neuronIn * 0.8, 0);
  }
  // Stars flying toward us; a warp on every scene change.
  warp = Math.max(0, warp - dt * 1.1);
  const speed = reduced ? 0 : 0.06 + warp * warp * 1.6;
  const f = Math.min(W, H) * 0.9, cx = W / 2, cy = H / 2;
  for (const s of stars) {
    s.z -= speed * dt;
    if (s.z <= 0.02) { Object.assign(s, newStar(true)); continue; }
    const sx = cx + (s.x / s.z) * f, sy = cy + (s.y / s.z) * f;
    if (sx < -50 || sx > W + 50 || sy < -50 || sy > H + 50) { Object.assign(s, newStar(true)); continue; }
    const a = Math.min(1, (1 - s.z) * 1.4), w = Math.max(0.6, (1 - s.z) * 2.4);
    ctx.strokeStyle = `rgba(220,235,255,${a})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    if (warp > 0.08 && !Number.isNaN(s.px)) ctx.moveTo(s.px, s.py); else ctx.moveTo(sx - 0.01, sy);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    s.px = sx; s.py = sy;
  }
  // The Starship and its engine light.
  const st = t.value;
  let shipAt: [number, number] | null = null, shipScale = 1;
  for (const fl of flights) {
    const q = (st - fl.from) / fl.ms;
    if (q >= 0 && q <= 1) { shipAt = fl.at(q); shipScale = fl.scale; }
  }
  if (shipAt && !reduced) {
    const size = Math.max(70, Math.min(150, W * 0.075)) * shipScale;
    const [x, y] = shipAt;
    const [px, py] = lastShip ?? [x - 1, y];
    const ang = Math.atan2(y - py, x - px);
    for (let k = 0; k < 5; k++) {
      const side = (k % 2 ? 1 : -1) * size * 0.17, back = size * 0.4;
      sparks.push({
        x: x - Math.cos(ang) * back - Math.sin(ang) * side, y: y - Math.sin(ang) * back + Math.cos(ang) * side,
        vx: -Math.cos(ang) * 60 + (Math.random() - 0.5) * 40, vy: -Math.sin(ang) * 60 + (Math.random() - 0.5) * 40,
        age: 0, life: 0.5 + Math.random() * 0.4, r: size * (0.02 + Math.random() * 0.03), c: k % 3 ? '#5fd0ff' : '#ffffff',
      });
    }
    if (shipImg.complete) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(x, y);
      // A halo first, pulsing a little, so the ship glows.
      const pulse = 0.85 + Math.sin(nowMs / 180) * 0.15;
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.95);
      halo.addColorStop(0, `rgba(140,225,255,${0.55 * pulse})`);
      halo.addColorStop(0.45, `rgba(70,160,255,${0.25 * pulse})`);
      halo.addColorStop(1, 'rgba(70,160,255,0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(0, 0, size * 0.95, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      // The picture's nose points down, so turn it to lead along the path.
      ctx.rotate(ang - Math.PI / 2);
      ctx.shadowColor = 'rgba(120,215,255,1)'; ctx.shadowBlur = 34 * pulse;
      ctx.drawImage(shipImg, -size / 2, -size / 2, size, size);
      ctx.shadowBlur = 14; ctx.globalAlpha = 0.35; ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(shipImg, -size / 2, -size / 2, size, size);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }
    lastShip = shipAt;
  } else lastShip = null;
  // Sparks.
  ctx.globalCompositeOperation = 'lighter';
  sparks = sparks.filter(p => (p.age += dt) < p.life);
  for (const p of sparks) {
    p.vx *= 1 - dt * 1.6; p.vy = p.vy * (1 - dt * 1.6) + 60 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const a = 1 - p.age / p.life;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Playing by itself.
  if (auto.value && st > AUTO_MS) next();
}

// Sparks when a big number lands.
let fired = new Set<string>();
watch([idx, cut], () => { fired = new Set(); });
watch(t, v => {
  // Playing by itself, nobody clicks: the note comes on its own.
  if (auto.value && HAS_BUILD.includes(scene.value.id) && stickerAt.value === null && v >= 4500) showSticker();
  for (const [at, sel] of scene.value.bursts ?? []) {
    const key = `${at}${sel}`;
    if (v >= at && !fired.has(key)) { fired.add(key); burstAt(sel, 60); }
  }
});

// ── Keys and lifetime ──────────────────────────────────────────────────────
function onKey(e: KeyboardEvent) {
  const k = e.key;
  if (k === 'Escape') { close(); }
  else if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'Enter') next();
  else if (k === 'ArrowLeft' || k === 'PageUp') prev();
  else if (k === 'p' || k === 'P') toggleAuto();
  else if (k === 'Home') go(0);
  else if (k === 'End') go(SCENES.value.length - 1);
  else return;
  e.preventDefault();
  e.stopPropagation();
}
const ICONS: Record<string, string> = {
  back: 'M14.5 6l-6 6 6 6',
  next: 'M9.5 6l6 6-6 6',
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M8 5.5h3v13H8zM13 5.5h3v13h-3z',
  close: 'M7 7l10 10M17 7L7 17',
};
/** The controls: round glass keys with icons. */
const keys = computed(() => [
  { id: 'back', title: 'Back (Left)', act: prev, big: false },
  { id: auto.value ? 'pause' : 'play', title: auto.value ? 'Stop playing by itself (P)' : 'Play by itself (P)', act: toggleAuto, big: true },
  { id: 'next', title: 'Next (Right or Space)', act: next, big: false },
  { id: 'close', title: 'Close (Esc)', act: close, big: false },
].map(k => ({ ...k, d: ICONS[k.id], filled: k.id === 'play' || k.id === 'pause' })));
let hudTimer = 0;
const hudOn = ref(true);
function poke() {
  hudOn.value = true;
  clearTimeout(hudTimer);
  hudTimer = window.setTimeout(() => { hudOn.value = false; }, 2500);
}
function close() {
  emit('hide');
}

onMounted(() => {
  document.body.classList.add('nge-lab-show-on');
  ensureIntroStyle(); // the circuit frame's styles, from the Starship tour
  resize();
  stars = Array.from({ length: Math.round(Math.min(700, W * H / 3000)) }, () => newStar());
  addEventListener('resize', resize);
  addEventListener('keydown', onKey, true);
  go(0);
  poke();
  raf = requestAnimationFrame(frame);
  if (neuronCv.value) void createNeuronLayer(neuronCv.value).then(l => { neuron = l; }, () => { /* no neuron: the sky alone */ });
});
onUnmounted(() => {
  document.body.classList.remove('nge-lab-show-on');
  cancelAnimationFrame(raf);
  neuron?.dispose(); neuron = null;
  removeEventListener('resize', resize);
  removeEventListener('keydown', onKey, true);
  clearTimeout(hudTimer);
  clearTimeout(titleFlyTimer);
});
</script>

<template>
  <div ref="root" class="lm-root" :class="{ 'lm-reduced': reduced }" role="dialog" aria-label="Lab meeting" @mousemove="poke" @click="poke">
   <div ref="stage" class="lm-stage nge-intro--in">
    <span class="lm-stage-bg" /><span ref="frameHost" class="nge-frame-host lm-frame" /><span class="nge-intro-ring" /><span class="nge-intro-scan" />
    <canvas ref="neuronCv" class="lm-neuron" aria-hidden="true" />
    <canvas ref="sky" class="lm-sky" aria-hidden="true" />

    <transition name="lm-scene" mode="out-in">
      <!-- Title -->
      <section v-if="scene.id === 'title'" key="title" class="lm-scene lm-center">
        <div class="lm-kicker" :class="{ on: after(600) }">{{ TALK.title.kicker }}</div>
        <!-- edge trace (Ames 2026-12-07: "an edge trace type text reveal animation ... something super slick"):
             a bright line draws the letters' outlines, then the fill and glow come in. It ends on the same look as before. -->
        <h1 ref="titleEl" class="lm-title lm-title--trace" :class="{ on: after(1500), lit: after(2700) }" :aria-label="TALK.title.name">
          <span class="lm-title-fill" aria-hidden="true">{{ TALK.title.name }}</span><span class="lm-title-probe" aria-hidden="true"></span>
          <svg class="lm-title-svg" aria-hidden="true">
            <text class="lm-title-line" x="0" :y="titleBase + 'em'">{{ TALK.title.name }}</text>
            <text class="lm-title-head" x="0" :y="titleBase + 'em'">{{ TALK.title.name }}</text>
          </svg>
        </h1>
        <div class="lm-tagline" :class="{ on: after(3400) }">
          <svg class="lm-trace lm-trace--l" viewBox="0 0 220 24" aria-hidden="true"><path d="M218 12 H120 L104 4 H6" pathLength="1" /><circle cx="6" cy="4" r="3.2" /><circle cx="218" cy="12" r="2.4" /></svg>
          <span class="lm-tag-words">
            <span v-for="w in TAGLINE" :key="w.word" class="lm-tag-word" :class="w.cls">
              <span v-for="(l, i) in w.letters" :key="i" class="lm-tag-l" :style="{ transitionDelay: `${l.d}ms` }">{{ l.ch }}</span>
            </span>
          </span>
          <svg class="lm-trace lm-trace--r" viewBox="0 0 220 24" aria-hidden="true"><path d="M2 12 H100 L116 4 H214" pathLength="1" /><circle cx="214" cy="4" r="3.2" /><circle cx="2" cy="12" r="2.4" /></svg>
        </div>
        <!-- the name arrives letter by letter, the gold rule draws out from its middle, then the line under it settles in (Ames 2026-12-07) -->
        <div class="lm-who lm-who--in" :class="{ on: after(5000) }">
          <b :aria-label="TALK.title.who"><span v-for="(ch, i) in TALK.title.who.split('')" :key="i" class="lm-who-l" aria-hidden="true" :style="{ transitionDelay: `${i * 55}ms` }">{{ ch === ' ' ? ' ' : ch }}</span></b>
          <i aria-hidden="true"></i><span class="lm-who-where">{{ TALK.title.where }}</span>
        </div>
      </section>

      <!-- What Pyr is -->
      <section v-else-if="scene.id === 'whatIs'" key="whatIs" class="lm-scene lm-split">
        <div class="lm-copy">
          <div class="lm-kicker on">{{ TALK.whatIs.kicker }}</div>
          <h2 class="lm-h lm-h--left on">{{ TALK.whatIs.title }}</h2>
          <ul class="lm-bullets">
            <li v-for="(b, i) in TALK.whatIs.bullets" :key="b" :class="{ on: after(700 + i * 450) }">{{ b }}</li>
          </ul>
        </div>
        <div class="lm-duo-wrap">
          <div class="lm-duo">
            <div class="lm-duo-item" :class="{ on: after(900) }"><div class="lm-duo-n lm-hold"><span class="lm-hold-size" aria-hidden="true">{{ fmt(TALK.whatIs.commits) }}</span><span>{{ count(TALK.whatIs.commits, 900, 2200) }}</span></div><div class="lm-duo-l">commits</div></div>
            <div class="lm-duo-item" :class="{ on: after(1300) }"><div class="lm-duo-n lm-hold"><span class="lm-hold-size" aria-hidden="true">{{ fmt(TALK.whatIs.deploys) }}</span><span>{{ count(TALK.whatIs.deploys, 1300, 2200) }}</span></div><div class="lm-duo-l">deploys</div></div>
          </div>
          <div class="lm-sticker" :class="{ on: stickerAt !== null }">+ {{ count(TALK.whatIs.reportsTriaged, stickerAt ?? 1e12, 1400) }} player reports triaged&nbsp; XD</div>
        </div>
      </section>

      <!-- How Pyr is built -->
      <section v-else-if="scene.id === 'infra'" key="infra" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.infra.kicker }}</div><h2 class="lm-h on">{{ TALK.infra.title }}</h2></div>
        <div class="lm-infra">
          <div class="lm-box lm-box--main" :class="{ on: after(350) }">
            <div class="lm-box-k">{{ TALK.infra.browser.name }}</div>
            <p v-for="l in TALK.infra.browser.lines" :key="l">{{ l }}</p>
          </div>
          <svg class="lm-wires" :class="{ on: after(1100) }" viewBox="0 0 60 200" preserveAspectRatio="none" aria-hidden="true">
            <path d="M2 55 H58" pathLength="1" /><path d="M2 145 H58" pathLength="1" />
            <path class="lm-wire-pulse" d="M2 55 H58" pathLength="1" /><path class="lm-wire-pulse" d="M2 145 H58" pathLength="1" />
            <circle cx="2" cy="55" r="3" /><circle cx="58" cy="55" r="3" /><circle cx="2" cy="145" r="3" /><circle cx="58" cy="145" r="3" />
          </svg>
          <div class="lm-services">
            <div v-for="(s, i) in TALK.infra.services" :key="s.name" class="lm-box" :class="{ on: after(1750 + (i % 2) * 420 + (i >> 1) * 140) }">
              <div class="lm-box-k">{{ s.name }}</div><p>{{ s.text }}</p>
            </div>
            <span class="lm-link lm-link--a" :class="{ on: after(2300) }" aria-hidden="true"><i></i></span>
            <span class="lm-link lm-link--b" :class="{ on: after(2300) }" aria-hidden="true"><i></i></span>
          </div>
        </div>
        <div class="lm-faster">
          <div class="lm-faster-k" :class="{ on: afterBuild() }">{{ TALK.infra.fasterKicker }}</div>
          <div class="lm-faster-row">
            <div v-for="(f, i) in TALK.infra.faster" :key="f.label" class="lm-faster-item" :class="{ on: afterBuild(300 + i * 300) }">
              <b>{{ f.from }} <i>→</i> {{ f.to }}</b><span>{{ f.label }}</span>
            </div>
          </div>
          <div class="lm-sizes" :class="{ on: afterBuild(1300) }">
            <div class="lm-sizes-k">{{ TALK.infra.sizes.lead }}</div>
            <div class="lm-sizes-row">
              <div v-for="(z, i) in TALK.infra.sizes.rows" :key="z.name" class="lm-size">
                <span>{{ z.name }}</span>
                <div class="lm-size-bar" :class="{ raw: z.raw }" :style="{ width: (afterBuild(1500 + i * 200) ? z.mb / TALK.infra.sizes.max * 100 : 0) + '%' }"></div>
                <b>{{ z.mb }} MB</b>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- What it adds to Neuroglancer -->
      <section v-else-if="scene.id === 'features'" key="features" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.features.kicker }}</div><h2 class="lm-h on"><b class="lm-gold">{{ count(TALK.features.totalLines, 300, 2000) }}</b> {{ TALK.features.titleRest }}</h2></div>
        <div class="lm-feat">
          <div v-for="(col, c) in featCols" :key="c" class="lm-feat-col">
            <div v-for="r in col" :key="r.name" class="lm-feat-row" :class="{ on: after(r.d), named: r.named }">
              <span class="lm-feat-name">{{ r.name }}</span>
              <span class="lm-feat-track"><span class="lm-feat-fill" :style="{ width: after(r.d) ? `${r.w * 100}%` : '0%' }" /></span>
              <span class="lm-feat-n">{{ count(r.lines, r.d, 1200) }}</span>
            </div>
            <div v-if="c === 1" class="lm-key" :class="{ on: after(2800) }"><span><i :style="{ background: CYAN }" />{{ TALK.features.legend[0] }}</span><span><i :style="{ background: SLATE }" />{{ TALK.features.legend[1] }}</span></div>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(3200) }">{{ TALK.features.note }}</p>
      </section>

      <!-- Four stat cards: all time, edits a week, chat -->
      <section v-else-if="cardSlide" :key="scene.id" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ cardSlide.kicker }}</div><h2 v-if="cardSlide.title" class="lm-h on">{{ cardSlide.title }}</h2></div>
        <div class="lm-cards" :class="{ 'lm-cards--3': cardSlide.cards.length === 3 }">
          <div v-for="(c, i) in cardSlide.cards" :key="c.label" class="lm-card" :class="{ on: after(500 + i * 380) }">
            <div class="lm-card-tag">{{ pad2(i + 1) }} / {{ c.tag }}</div>
            <div class="lm-card-n" :class="{ 'lm-card-n--m': cardSlide.cards.length === 3 }">{{ count(c.n, 400 + i * 200, 2000) }}</div>
            <div class="lm-card-l">{{ c.label }}</div>
            <div v-if="'sub' in c && c.sub" class="lm-card-sub">{{ c.sub }}</div>
          </div>
          <!-- What players talk about, on the chat slide -->
          <div v-if="scene.id === 'chat'" class="lm-card lm-card--topics" :class="{ on: after(1400) }">
            <div class="lm-card-tag">{{ pad2(TALK.chat.cards.length + 1) }} / {{ TALK.chat.topicsTag }}</div>
            <ul class="lm-topics">
              <li v-for="(tp, i) in TALK.chat.topics" :key="tp.text" :class="{ on: after(1900 + i * 450) }"><span>{{ tp.text }}</span><b>{{ tp.share }}</b></li>
            </ul>
          </div>
        </div>
        <!-- Edits week by week: the line draws itself, then each week's number lands. -->
        <svg v-if="weekLine" class="lm-line" :class="{ on: after(1900) }" :viewBox="`0 0 ${LINE_W} ${LINE_H}`" role="img" aria-label="Edits each week">
          <line v-for="g in weekLine.grid" :key="g.y" class="lm-line-grid" x1="0" :x2="LINE_W" :y1="g.y" :y2="g.y" />
          <path class="lm-line-area" :d="weekLine.area" />
          <path class="lm-line-path" :d="weekLine.path" pathLength="1" />
          <g v-for="(p, i) in weekLine.pts" :key="p.label" class="lm-line-pt" :class="{ on: after(2300 + i * 260), top: p.top }">
            <circle :cx="p.x" :cy="p.y" r="4.5" />
            <text class="lm-line-v" :x="p.x" :y="p.y - 12" text-anchor="middle">{{ fmt(p.edits) }}</text>
            <text class="lm-line-x" :x="p.x" :y="LINE_H - 4" text-anchor="middle">{{ p.label }}</text>
          </g>
        </svg>
        <p class="lm-note" :class="{ on: after(2600) }">{{ cardSlide.note }}</p>
      </section>

      <!-- Bars and side numbers: datasets, triage, who edits, retention -->
      <section v-else-if="rowSlide" :key="scene.id" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ rowSlide.kicker }}</div><h2 class="lm-h on">{{ rowSlide.title }}</h2><p v-if="rowSub" class="lm-sub on">{{ rowSub }}</p></div>
        <div class="lm-rows-wrap" :class="{ 'lm-rows-wrap--solo': !rowSlide.stats.length }">
          <div class="lm-rows">
            <div v-for="(r, i) in rowSlide.rows" :key="r.strong" class="lm-row" :class="{ on: after(500 + i * 450) }">
              <div class="lm-row-l"><b>{{ r.strong }}</b> <em>{{ r.gold }}</em><template v-if="!r.rest.startsWith(',')">&nbsp;</template>{{ r.rest }}</div>
              <div class="lm-row-track"><span v-for="(s, k) in r.segs" :key="k" class="lm-row-fill" :style="{ width: after(500 + i * 450) ? `${s.w * 100}%` : '0%', background: s.c, transitionDelay: `${k * 250}ms` }" /></div>
            </div>
            <div v-if="rowSlide.key.length" class="lm-key" :class="{ on: after(2200) }"><span v-for="k in rowSlide.key" :key="k.label"><i :style="{ background: k.c }" />{{ k.label }}</span></div>
          </div>
          <div v-if="rowSlide.stats.length" class="lm-side">
            <div v-for="(s, i) in rowSlide.stats" :key="s.label" class="lm-side-item" :class="{ on: after(1500 + i * 350) }"><b>{{ s.big }}</b><span>{{ s.label }}</span></div>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(3200) }">{{ rowSlide.note }}</p>
      </section>

      <!-- Ways to play -->
      <section v-else-if="scene.id === 'play'" key="play" class="lm-scene lm-stack">
        <div class="lm-kicker on">{{ TALK.play.kicker }}</div>
        <!-- The cells count is the opening header; a click folds it away and the two boxes rise to the top. -->
        <div class="lm-play-top" :class="{ gone: stickerAt !== null }">
          <div class="lm-hero lm-lock" :class="{ on: after(300) }" role="heading" aria-level="2" :aria-label="`${fmt(TALK.play.hero.n)} ${TALK.play.lockup}`">
            <b class="lm-hero-n lm-lock-n"><span aria-hidden="true">{{ fmt(TALK.play.hero.n) }}</span><em>{{ count(TALK.play.hero.n, 300, 2000) }}</em></b>
            <div class="lm-lock-l" aria-hidden="true"><span v-for="(ch, i) in TALK.play.lockup.split('')" :key="i" :class="{ sp: ch === ' ' }">{{ ch }}</span></div>
            <div v-if="TALK.play.hero.label" class="lm-hero-l">{{ TALK.play.hero.label }}</div>
            <div v-if="TALK.play.hero.tag" class="lm-hero-tag">{{ TALK.play.hero.tag }}</div>
          </div>
          <div class="lm-plays-k" :class="{ on: after(1300) }"><i></i><span>{{ TALK.play.waysTitle }}</span><i></i></div>
        </div>
        <div class="lm-ways">
          <div v-for="(w, k) in TALK.play.ways" :key="w.name" class="lm-way">
            <div class="lm-card lm-way-head" :class="{ on: after(1600 + k * 300) }">
              <div class="lm-way-name">{{ w.name }}</div>
              <div class="lm-way-text">{{ w.text }}</div>
            </div>
            <div class="lm-way-modes">
              <div v-for="(c, i) in w.modes" :key="c.name" class="lm-card lm-card--play" :class="{ on: afterBuild(150 + (k * 2 + i) * 160) }">
                <div class="lm-play-name">{{ c.name }}</div>
                <div class="lm-play-n">{{ count(c.n, (stickerAt ?? 1e12) + 150 + (k * 2 + i) * 160, 1400) }}</div>
                <div class="lm-play-l">{{ c.text }}</div>
                <div class="lm-play-when">{{ c.when }}</div>
              </div>
            </div>
            <div class="lm-play-next" :class="{ on: afterBuild(1100) }"><template v-if="w.next"><b>{{ w.next.when }}: {{ w.next.name }}</b> {{ w.next.text }}</template>&nbsp;</div>
          </div>
        </div>
        <p v-if="TALK.play.note" class="lm-note" :class="{ on: afterBuild(1500) }">{{ TALK.play.note }}</p>
      </section>

      <!-- Tutorials -->
      <section v-else-if="scene.id === 'tutorials'" key="tutorials" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.tutorials.kicker }}</div><h2 class="lm-h on">{{ TALK.tutorials.title }}</h2></div>
        <div class="lm-cards lm-cards--4">
          <div v-for="(g, i) in TALK.tutorials.groups" :key="g.tag" class="lm-card lm-card--tut" :class="{ on: after(400 + i * 250) }">
            <div class="lm-card-tag">{{ pad2(i + 1) }} / {{ g.tag }}</div>
            <ul class="lm-tut">
              <li v-for="(r, j) in g.rows" :key="r.name" :class="{ on: after(800 + i * 250 + j * 160) }">
                <span>{{ r.name }}</span><small v-if="r.text">{{ r.text }}</small>
              </li>
            </ul>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(2600) }">{{ TALK.tutorials.note }}</p>
      </section>

      <!-- How far players get through the tutorials -->
      <section v-else-if="scene.id === 'tutProgress'" key="tutProgress" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.tutProgress.kicker }}</div><h2 class="lm-h on">{{ TALK.tutProgress.title }}</h2></div>
        <div class="lm-prog">
          <div v-for="(g, k) in TALK.tutProgress.groups" :key="g.tag" class="lm-prog-col">
            <div class="lm-card-tag">{{ g.tag }}</div>
            <div v-for="(r, i) in g.rows" :key="r.name" class="lm-prog-row" :class="{ on: after(400 + (k * 5 + i) * 130) }">
              <div class="lm-prog-t"><b>{{ r.name }}</b><span><em>{{ count(r.players, 400 + (k * 5 + i) * 130, 1200) }}</em> players<template v-if="r.runs > r.players">, {{ r.runs }} finishes</template></span></div>
              <div class="lm-prog-bar"><i :style="{ width: (after(500 + (k * 5 + i) * 130) ? r.players / TALK.tutProgress.max * 100 : 0) + '%' }"></i><u v-if="r.runs > r.players" :style="{ width: (after(900 + (k * 5 + i) * 130) ? Math.min(100, r.runs / TALK.tutProgress.max * 100) : 0) + '%' }"></u></div>
            </div>
          </div>
        </div>
        <div class="lm-play-next" :class="{ on: after(2500) }"><b>{{ TALK.tutProgress.access.head }}</b> {{ TALK.tutProgress.access.text }}</div>
        <div class="lm-key" :class="{ on: after(2200) }"><span><i style="background:#3fd8ff"></i>Players who finished</span><span><i style="background:rgba(255,207,74,.55)"></i>Finishes, repeats included</span></div>
        <p class="lm-note" :class="{ on: after(2800) }">{{ TALK.tutProgress.note }}</p>
      </section>

      <!-- Training Sim -->
      <section v-else-if="scene.id === 'trainingSim'" key="trainingSim" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.trainingSim.kicker }}</div><h2 class="lm-h on">{{ TALK.trainingSim.title }}</h2></div>
        <div class="lm-sim-top">
          <img class="lm-sim-art" :class="{ on: after(300) }" :src="simCellArt" :alt="TALK.trainingSim.artAlt" draggable="false" />
          <img class="lm-sim-art lm-sim-review" :class="{ on: after(700) }" :src="simReviewArt" :alt="TALK.trainingSim.reviewAlt" draggable="false" />
          <ol class="lm-sim-steps">
            <li v-for="(f, i) in TALK.trainingSim.flow" :key="f" :class="{ on: after(1400 + i * 260) }"><b>{{ i + 1 }}</b>{{ f }}</li>
          </ol>
        </div>
        <div class="lm-cards lm-cards--3 lm-sim-cards">
          <div v-for="(c, i) in TALK.trainingSim.cards" :key="c.tag" class="lm-card lm-card--text" :class="{ on: after(2700 + i * 300) }">
            <div class="lm-card-h">{{ c.head }}</div>
          </div>
        </div>
        <div class="lm-sim-how" :class="{ on: after(3600) }">
          <b>{{ TALK.trainingSim.how.head }}</b>
          <div v-for="(row, r) in TALK.trainingSim.how.rows" :key="r"><span v-for="l in row" :key="l.k"><em>{{ l.k }}</em> {{ l.t }}</span></div>
        </div>
        <p class="lm-note" :class="{ on: after(3900) }">{{ TALK.trainingSim.note }}</p>
      </section>

      <!-- Highlight mode -->
      <section v-else-if="scene.id === 'highlight'" key="highlight" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.highlight.kicker }}</div><h2 class="lm-h on">{{ TALK.highlight.title }}</h2></div>
        <div class="lm-hl">
          <figure v-for="(c, i) in TALK.highlight.cards" :key="c.kind" class="lm-hl-card" :class="{ on: after(400 + i * 220) }">
            <img :src="HL_IMG[c.kind]" alt="" draggable="false" />
            <figcaption><b>{{ c.title }}</b><span>{{ c.text }}</span></figcaption>
          </figure>
        </div>
      </section>

      <!-- Backup -->
      <section v-else-if="scene.id === 'triageFun'" key="triageFun" class="lm-scene lm-stack">
        <div v-if="TALK.triageFun.pin" class="lm-fun-pin" :class="{ on: after(300) }"><b>{{ TALK.triageFun.pinWho }}</b> {{ TALK.triageFun.pin }} <strong>{{ TALK.triageFun.pinEnd }}</strong></div>
        <h2 class="lm-h lm-fun-h" :class="{ on: after(500) }">{{ TALK.triageFun.title }}<img :src="nurroBusy" alt="" draggable="false" /></h2>
        <div class="lm-fun" :class="{ 'lm-fun--solo': !TALK.triageFun.kinds.length }">
          <div class="lm-fun-big" :class="{ on: after(2300) }">
            <span class="lm-hero-n">{{ count(TALK.triageFun.perWeek, 2400, 2400) }}</span>
            <b>{{ TALK.triageFun.perWeekLabel }}</b>
            <small>{{ TALK.triageFun.perWeekSub }}</small>
            <em v-if="TALK.triageFun.extra">{{ TALK.triageFun.extra }}</em>
          </div>
          <div v-if="TALK.triageFun.kinds.length" class="lm-fun-side">
            <div class="lm-fun-kinds">
              <div v-for="(k, i) in TALK.triageFun.kinds" :key="k.label" :class="{ on: after(3300 + i * 250) }"><b :style="{ color: k.color }">{{ count(k.n, 3300 + i * 250, 1400) }}</b><span>{{ k.label }}</span></div>
            </div>
            <div v-if="TALK.triageFun.rates.length" class="lm-fun-bars" :class="{ on: after(4300) }">
              <div class="lm-fun-rows">
                <div v-for="r in TALK.triageFun.rates" :key="r.label">
                  <span>{{ r.label }}</span>
                  <div class="lm-fun-bar"><i :style="{ width: (after(4500) ? r.pct : 0) + '%', background: r.color }"><em>{{ r.rate }}</em></i></div>
                </div>
              </div>
              <div class="lm-fun-drop"><b>{{ TALK.triageFun.drop }}</b><span>{{ TALK.triageFun.dropLabel }}</span></div>
            </div>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(5200) }">{{ TALK.triageFun.note }}</p>
      </section>

      <section v-else-if="scene.id === 'onlyInPyr'" key="onlyInPyr" class="lm-scene lm-center">
        <div class="lm-kicker on">{{ TALK.onlyInPyr.kicker }}</div>
        <h2 class="lm-title lm-title--s" :class="{ on: after(300) }">{{ TALK.onlyInPyr.title }}</h2>
        <div class="lm-songs lm-only">
          <span v-for="(n, i) in TALK.onlyInPyr.items" :key="n" :class="{ on: after(1100 + i * 260) }">{{ n }}</span>
        </div>
      </section>

      <section v-else-if="scene.id === 'backup'" key="backup" class="lm-scene lm-center">
        <h2 class="lm-title lm-title--s" :class="{ on: after(300) }">{{ TALK.backup.title }}</h2>
        <div class="lm-who" :class="{ on: after(1400) }"><span>{{ TALK.backup.sub }}</span></div>
      </section>

      <!-- Claude builds the fix. A person opens every gate. -->
      <!-- Security: the two-AI review loop and the safeguards -->
      <section v-else-if="scene.id === 'security'" key="security" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.security.kicker }}</div><h2 class="lm-h on">{{ TALK.security.title }}</h2></div>
        <div class="lm-sec">
          <div class="lm-sec-loop">
            <div class="lm-sec-duo" :class="{ on: after(400) }">
              <div class="lm-sec-ai">Claude<small>builds Pyr</small></div>
              <svg class="lm-wires lm-sec-wires" :class="{ on: after(900) }" viewBox="0 0 60 200" preserveAspectRatio="none" aria-hidden="true">
                <path d="M2 70 H58" pathLength="1" /><path d="M58 130 H2" pathLength="1" />
                <path class="lm-wire-pulse" d="M2 70 H58" pathLength="1" /><path class="lm-wire-pulse" d="M58 130 H2" pathLength="1" />
              </svg>
              <div class="lm-sec-ai lm-sec-ai--b">ChatGPT<small>attacks it</small></div>
            </div>
            <ol class="lm-sec-steps">
              <li v-for="(st, i) in TALK.security.protocol" :key="st" :class="{ on: after(1500 + i * 450) }"><b>{{ i + 1 }}</b><span>{{ st }}</span></li>
            </ol>
          </div>
          <div class="lm-box lm-sec-safe" :class="{ on: after(1200) }">
            <div class="lm-box-k">{{ TALK.security.safeKicker }}</div>
            <ul>
              <li v-for="(g, i) in TALK.security.safeguards" :key="g.head" :class="{ on: after(2000 + i * 300) }"><b>{{ g.head }}</b> {{ g.text }}</li>
            </ul>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(4200) }">{{ TALK.security.note }}</p>
      </section>

      <!-- In progress cells -->
      <!-- Team play: three players on one cell -->
      <section v-else-if="scene.id === 'access'" key="access" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.access.kicker }}</div><h2 class="lm-h on">{{ TALK.access.title }}</h2></div>
        <div class="lm-acc-pics">
          <figure v-for="(p, i) in TALK.access.pics" :key="p.cap" :class="{ on: after(300 + i * 450) }">
            <img :src="i === 0 ? accessRequestArt : accessDatasetsArt" :alt="p.cap" draggable="false" />
            <figcaption>{{ p.cap }}</figcaption>
          </figure>
        </div>
        <ol class="lm-acc-steps">
          <li v-for="(st, i) in TALK.access.steps" :key="st.head" :class="{ on: after(1400 + i * 400) }"><b>{{ i + 1 }}</b><div><strong>{{ st.head }}</strong><span>{{ st.text }}</span></div></li>
        </ol>
        <p class="lm-note" :class="{ on: after(3200) }">{{ TALK.access.note }}</p>
      </section>

      <section v-else-if="scene.id === 'teamPlay'" key="teamPlay" class="lm-scene lm-stack">
        <div class="lm-team">
          <img class="lm-sim-art lm-team-art" :class="{ on: after(300) }" :src="teamArt" :alt="TALK.teamPlay.artAlt" draggable="false" />
          <div class="lm-team-copy">
            <div class="lm-kicker on">{{ TALK.teamPlay.kicker }}</div>
            <h2 class="lm-h lm-h--left on">{{ TALK.teamPlay.title }}</h2>
            <div class="lm-songs lm-team-places">
              <span v-for="(c, i) in TALK.teamPlay.places" :key="c" :class="{ on: after(900 + i * 350) }">{{ c }}</span>
            </div>
            <ul class="lm-bullets">
              <li v-for="(b, i) in TALK.teamPlay.bullets" :key="b" :class="{ on: after(2200 + i * 450) }">{{ b }}</li>
            </ul>
          </div>
        </div>
      </section>

      <section v-else-if="scene.id === 'inProgress'" key="inProgress" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.inProgress.kicker }}</div><h2 class="lm-h on">{{ TALK.inProgress.title }}</h2></div>
        <div class="lm-inprog" :class="{ on: after(500) }"><i></i><b>{{ TALK.inProgress.pill }}</b><span>{{ TALK.inProgress.pillWho }}</span></div>
        <div class="lm-flow">
          <template v-for="(f, i) in TALK.inProgress.flow" :key="f">
            <i v-if="i" :class="{ on: after(900 + i * 300) }">→</i>
            <span :class="{ on: after(1000 + i * 300) }">{{ f }}</span>
          </template>
        </div>
        <div class="lm-cards lm-inprog-cards">
          <div v-for="(c, i) in TALK.inProgress.cards" :key="c.tag" class="lm-card lm-card--text" :class="{ on: after(2300 + i * 300) }">
            <div class="lm-card-tag">{{ pad2(i + 1) }} / {{ c.tag }}</div>
            <div class="lm-card-h">{{ c.head }}</div>
            <div class="lm-card-l">{{ c.text }}</div>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(3400) }">{{ TALK.inProgress.note }}</p>
      </section>

      <!-- Pyr Radio -->
      <section v-else-if="scene.id === 'radio'" key="radio" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.radio.kicker }}</div><h2 class="lm-h on">{{ TALK.radio.title }}</h2></div>
        <div class="lm-eq" :class="{ on: after(300) }" aria-hidden="true"><i v-for="k in 24" :key="k" :style="{ animationDelay: (-(k * 137) % 900) + 'ms', animationDuration: (700 + (k * 53) % 500) + 'ms' }"></i></div>
        <div class="lm-cards lm-cards--3 lm-radio">
          <div v-for="(c, i) in TALK.radio.cards" :key="c.label" class="lm-card" :class="{ on: after(400 + i * 200) }">
            <div class="lm-card-tag">{{ pad2(i + 1) }} / {{ c.tag }}</div>
            <div class="lm-card-n lm-card-n--m">{{ count(c.n, 400 + i * 200, 1600) }}</div>
            <div class="lm-card-l">{{ c.label }}</div>
          </div>
        </div>
        <div class="lm-songs">
          <span v-for="(n, i) in TALK.radio.songs" :key="n" :class="{ on: after(1300 + i * 90) }">{{ n }}</span>
        </div>
        <p class="lm-note" :class="{ on: after(3200) }">{{ TALK.radio.note }}</p>
      </section>

      <!-- What triage is, before its numbers -->
      <section v-else-if="scene.id === 'triageIntro'" key="triageIntro" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.triageIntro.kicker }}</div><h2 class="lm-h on">{{ TALK.triageIntro.title }}</h2></div>
        <div class="lm-flow">
          <template v-for="(f, i) in TALK.gates.flow" :key="f.step">
            <i v-if="i" :class="{ on: after(400 + i * 260) }">→</i>
            <span :class="{ on: after(500 + i * 260), person: f.person }">{{ f.step }}</span>
          </template>
        </div>
        <div class="lm-tri">
          <img class="lm-sim-art lm-tri-art" :class="{ on: after(1400) }" :src="reportArt" alt="The Submit an issue form in Pyr: Bug, Idea or Other, a description, a screenshot and a video" draggable="false" />
        <div class="lm-tri-right">
        <div class="lm-cards lm-tri-cards">
          <div v-for="(c, i) in TALK.triageIntro.cards" :key="c.tag" class="lm-card lm-card--text" :class="{ on: after(2200 + i * 300) }">
            <div class="lm-card-tag">{{ pad2(i + 1) }} / {{ c.tag }}</div>
            <div class="lm-card-h">{{ c.head }}</div>
            <div class="lm-card-l">{{ c.text }}</div>
          </div>
        </div>
        <img class="lm-sim-art lm-tri-reply" :class="{ on: after(3200) }" :src="replyArt" alt="An example of the notification a player gets back: An update on your report" draggable="false" />
        </div>
        </div>
        <p class="lm-note" :class="{ on: after(3400) }">{{ TALK.triageIntro.note }}</p>
      </section>

      <section v-else-if="scene.id === 'gates'" key="gates" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.gates.kicker }}</div><h2 v-if="TALK.gates.title" class="lm-h on">{{ TALK.gates.title }}</h2></div>
        <div class="lm-flow">
          <template v-for="(f, i) in TALK.gates.flow" :key="f.step">
            <i v-if="i" :class="{ on: after(400 + i * 320) }">→</i>
            <span :class="{ on: after(500 + i * 320), person: f.person }">{{ f.step }}</span>
          </template>
        </div>
        <div class="lm-cards lm-cards--3">
          <div v-for="(c, i) in TALK.gates.cards" :key="c.tag" class="lm-card lm-card--text" :class="{ on: after(2600 + i * 320), 'lm-card--gold': c.person }">
            <div class="lm-card-tag">{{ pad2(i + 1) }} / {{ c.tag }}</div>
            <div class="lm-card-h">{{ c.head }}</div>
            <div class="lm-card-l">{{ c.text }}</div>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(4800) }">{{ TALK.gates.note }}</p>
      </section>

      <!-- Less fetching, faster 2D -->
      <section v-else-if="scene.id === 'loading2d'" key="loading2d" class="lm-scene lm-stack">
        <div class="lm-perf">
          <div class="lm-perf-copy">
            <div class="lm-kicker on">{{ TALK.loading2d.kicker }}</div>
            <h2 class="lm-h lm-h--left on">{{ TALK.loading2d.title[0] }}<br />{{ TALK.loading2d.title[1] }}</h2>
            <div class="lm-x">{{ count(TALK.loading2d.big, 500, 1800, 1) }}×</div>
            <div class="lm-x-l" :class="{ on: after(1600) }">{{ TALK.loading2d.bigLabel }}<br /><b>{{ TALK.loading2d.bigDetail }}</b></div>
            <div class="lm-also" :class="{ on: after(3600) }">
              <div class="lm-box-k">{{ TALK.loading2d.alsoKicker }}</div>
              <p v-for="a in TALK.loading2d.also" :key="a">{{ a }}</p>
            </div>
          </div>
          <div class="lm-perf-rows">
            <div v-for="(r, i) in TALK.loading2d.rows" :key="r.name" class="lm-perf-row" :class="{ on: after(700 + i * 380) }">
              <div class="lm-perf-name"><b>{{ r.name }}</b><span>{{ r.how }}</span></div>
              <div class="lm-perf-bars">
                <div><span class="lm-perf-bar lm-perf-bar--b" :style="{ width: after(700 + i * 380) ? `${r.scale * 100}%` : '0%' }" /><em>{{ r.before }}</em></div>
                <div><span class="lm-perf-bar lm-perf-bar--a" :style="{ width: after(1100 + i * 380) ? `${r.scale * r.w * 100}%` : '0%' }" /><em class="lm-gold">{{ r.after }}</em></div>
              </div>
            </div>
            <div class="lm-key" :class="{ on: after(3200) }"><span><i :style="{ background: SLATE }" />{{ TALK.loading2d.legend[0] }}</span><span><i :style="{ background: CYAN }" />{{ TALK.loading2d.legend[1] }}</span></div>
          </div>
        </div>
        <p class="lm-note" :class="{ on: after(4200) }">{{ TALK.loading2d.note }}</p>
      </section>

      <!-- Less work per tab and per edit -->
      <section v-else key="lessWork" class="lm-scene lm-stack">
        <div class="lm-head"><div class="lm-kicker on">{{ TALK.lessWork.kicker }}</div><h2 class="lm-h on">{{ TALK.lessWork.title }}</h2></div>
        <div class="lm-cards lm-cards--3">
          <div v-for="(c, i) in TALK.lessWork.cols" :key="c.name" class="lm-card lm-card--text lm-card--col" :class="{ on: after(500 + i * 400) }">
            <div class="lm-card-tag">{{ c.name }}</div>
            <div class="lm-card-n lm-card-n--s">{{ c.big }} <small>{{ c.was }}</small></div>
            <div class="lm-card-l">{{ c.label }}</div>
            <ul><li v-for="l in c.lines" :key="l">{{ l }}</li></ul>
          </div>
        </div>
        <div class="lm-open" :class="{ on: after(2400) }"><b>{{ TALK.lessWork.openKicker }}</b> {{ TALK.lessWork.open }}</div>
        <p class="lm-note" :class="{ on: after(3200) }">{{ TALK.lessWork.note }}</p>
      </section>
    </transition>

    <!-- Nurro, the guide -->
    <!-- Title slide: Nurro flies across, comes back and lands in the corner where he guides from (Ames 2026-12-06). -->
    <img v-if="scene.id === 'title' && titleLanded" class="lm-flyby" :src="nurroSuper" alt="" draggable="false" />
    <transition name="lm-nurro" mode="out-in">
      <div v-if="scene.say" :key="scene.id" class="lm-guide" :class="{ 'lm-guide--flip': scene.flip, 'lm-guide--wide': scene.wide }">
        <img class="lm-guide-pic" :src="scene.pose" alt="" draggable="false" />
        <div v-if="spoken" class="lm-bubble"><div class="lm-bubble-text">{{ spoken }}</div></div>
      </div>
    </transition>

    <!-- Controls, shown when the mouse moves -->
    <div class="lm-hud" :class="{ on: hudOn }">
      <button v-if="props.full" type="button" class="lm-cut" :title="cut === 'full' ? 'Showing the full talk. Click to see the player version.' : 'Showing the player version. Click for the full talk.'" @click.stop="toggleCut">{{ cut === 'full' ? 'Full talk' : 'Player version' }}</button>
      <span class="lm-count">{{ idx + 1 }} / {{ SCENES.length }}</span>
      <span class="lm-dots">
        <button v-for="(s, i) in SCENES" :key="s.id" type="button" class="lm-dot" :class="{ on: i === idx, done: i < idx }" :aria-label="`Slide ${i + 1}`" @click.stop="go(i)">
          <i v-if="i === idx && auto" :style="{ width: `${clamp01(t / AUTO_MS) * 100}%` }" />
        </button>
      </span>
      <button v-for="k in keys" :key="k.title" type="button" class="lm-ikey" :class="{ 'lm-ikey--big': k.big, 'lm-ikey--close': k.id === 'close' }" :title="k.title" :aria-label="k.title" @click.stop="k.act()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="k.d" :class="{ filled: k.filled }" /></svg>
      </button>
    </div>
   </div>
  </div>
</template>

<style scoped>
.lm-root {
  position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center;
  background: radial-gradient(ellipse at center, rgba(3, 6, 20, .15), rgba(3, 6, 20, .55));
  color: #eef9ff; cursor: default; font-family: Inter, system-ui, sans-serif; user-select: none;
  animation: lm-fade .6s ease both;
}
/* A popup in front of Pyr: Pyr and its neuron show around it and through it.
   --u is the show's unit: every size is a multiple of it, so the whole slide
   scales with the panel like a slide does. */
.lm-stage {
  position: relative; overflow: hidden; container-type: size; --u: 1cqw;
  width: min(92vw, 163vh); height: min(51.75vw, 92vh);
  isolation: isolate; filter: drop-shadow(0 0 40px rgba(70, 160, 255, .28));
  animation: lm-pop-in .8s cubic-bezier(.2, 1.3, .4, 1) both;
}
/* The glass, cut at two corners like Pyr's transmission boxes. */
.lm-stage-bg { position: absolute; inset: 0; z-index: -2; pointer-events: none;
  clip-path: polygon(29px 0, 100% 0, 100% calc(100% - 29px), calc(100% - 29px) 100%, 0 100%, 0 29px);
  background: linear-gradient(160deg, rgba(6, 12, 34, .93), rgba(4, 8, 24, .92) 60%, rgba(10, 10, 32, .93)); }
.lm-stage-bg::after { content: ''; position: absolute; inset: 0; opacity: .35; background: repeating-linear-gradient(0deg, rgba(126, 224, 255, .05) 0 1px, transparent 1px 3px); }
.lm-stage .lm-frame :deep(svg) { width: 100%; height: 100%; }
.lm-stage .nge-intro-ring, .lm-stage .nge-intro-scan { z-index: 3; pointer-events: none; }
@keyframes lm-fade { from { opacity: 0; } }
@keyframes lm-pop-in { from { opacity: 0; transform: scale(.85); } }
.lm-sky { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.lm-neuron { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; mix-blend-mode: screen; }

/* Scenes. A slide that is taller than the panel scrolls. */
.lm-scene { position: absolute; inset: 0 0 6.2cqw; display: flex; padding: calc(var(--u) * 3) calc(var(--u) * 6) 0; box-sizing: border-box;
  overflow: hidden auto; scrollbar-width: thin; scrollbar-color: rgba(126, 224, 255, .4) transparent; }
.lm-scene > * { flex-shrink: 0; }
.lm-center { flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.lm-split { align-items: center; justify-content: space-between; gap: calc(var(--u) * 4); }
.lm-stack { flex-direction: column; align-items: center; justify-content: safe center; gap: calc(var(--u) * 1.5); }
.lm-scene-enter-active { transition: opacity .7s ease, transform .9s cubic-bezier(.2, .9, .2, 1), filter .7s; }
.lm-scene-leave-active { transition: opacity .35s ease, transform .4s ease-in, filter .35s; }
.lm-scene-enter-from { opacity: 0; transform: scale(.82) translateZ(0); filter: blur(14px); }
.lm-scene-leave-to { opacity: 0; transform: scale(1.25); filter: blur(10px); }

.lm-kicker {
  font: 600 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; letter-spacing: .34em; text-transform: uppercase;
  color: #9fdcff; opacity: 0; transform: translateY(10px); transition: all .8s ease;
}
.lm-kicker.on { opacity: 1; transform: none; }
.lm-title {
  margin: calc(var(--u) * .6) 0 0; font: 900 calc(var(--u) * 15)/1 Orbitron, Inter, sans-serif; letter-spacing: .12em;
  color: #f4fbff; -webkit-text-stroke: 1px rgba(160, 230, 255, .9); paint-order: stroke fill;   /* fill over the stroke: no outline where the R's leg crosses its bowl */
  text-shadow: 0 0 18px rgba(120, 215, 255, .85), 0 0 60px rgba(60, 150, 255, .55), 5px 5px 0 rgba(60, 150, 255, .35);
  opacity: 0; transform: scale(.6); transition: opacity 1s, transform 1.4s cubic-bezier(.2, 1.4, .3, 1);
}
.lm-title--s { font-size: calc(var(--u) * 9); text-transform: uppercase; }
.lm-title.on { opacity: 1; transform: none; }
/* The title slide's edge trace: outline drawn by a bright line with a hot head, then the fill arrives. */
.lm-title--trace { position: relative; opacity: 1; transform: none; transition: none; white-space: nowrap; }
.lm-title-fill { display: inline-block; opacity: 0; transform: scale(1.04); filter: brightness(2.2); transition: opacity .55s ease-out, transform .9s cubic-bezier(.2, .9, .2, 1), filter 1.1s ease-out; }
.lm-title--trace.lit .lm-title-fill { opacity: 1; transform: none; filter: none; }
.lm-title-probe { display: inline-block; width: 0; height: 0; vertical-align: baseline; }
.lm-title-svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; transition: opacity .7s ease-out .25s; }
.lm-title--trace.lit .lm-title-svg { opacity: 0; }
.lm-title-svg text { font: inherit; letter-spacing: inherit; fill: none; stroke-linejoin: round; stroke-linecap: round; -webkit-text-stroke: 0; text-shadow: none; }
.lm-title-line { stroke: #9fe6ff; stroke-width: 2px; stroke-dasharray: 1300; stroke-dashoffset: 1300; filter: drop-shadow(0 0 6px rgba(110, 215, 255, .9)); }
.lm-title--trace.on .lm-title-line { stroke-dashoffset: 0; transition: stroke-dashoffset 1.5s cubic-bezier(.45, 0, .2, 1); }
.lm-title-head { stroke: #ffffff; stroke-width: 3.5px; stroke-dasharray: 46 2554; stroke-dashoffset: 46; opacity: 0; filter: drop-shadow(0 0 8px #ffffff) drop-shadow(0 0 18px rgba(110, 215, 255, 1)); }
.lm-title--trace.on .lm-title-head { stroke-dashoffset: -1254; opacity: 1; transition: stroke-dashoffset 1.5s cubic-bezier(.45, 0, .2, 1), opacity .2s; }
.lm-reduced .lm-title-svg { display: none; }
/* The tagline: a circuit lockup, its letters lighting up one by one. */
.lm-tagline { display: flex; align-items: center; gap: calc(var(--u) * 1.4); margin-top: calc(var(--u) * 1.6); }
.lm-trace { width: calc(var(--u) * 10); height: auto; overflow: visible; }
.lm-trace path { fill: none; stroke: rgba(126, 224, 255, .75); stroke-width: 1.6; stroke-dasharray: 1; stroke-dashoffset: 1; filter: drop-shadow(0 0 4px rgba(126, 224, 255, .8)); }
.lm-tagline.on .lm-trace path { stroke-dashoffset: 0; transition: stroke-dashoffset 1.3s cubic-bezier(.5, 0, .2, 1) .2s; }
.lm-trace circle { fill: #0a1834; stroke: #9fe9ff; stroke-width: 1.6; opacity: 0; transition: opacity .4s 1.3s; }
.lm-tagline.on .lm-trace circle { opacity: 1; }
.lm-tag-words { display: flex; flex-wrap: wrap; justify-content: center; gap: .7em; font: 700 calc(var(--u) * 1.9) Orbitron, Inter, sans-serif; letter-spacing: .3em; text-transform: uppercase; white-space: nowrap; }
.lm-tag-l { display: inline-block; opacity: 0; transform: translateY(.4em); filter: blur(6px); transition: opacity .35s, transform .5s cubic-bezier(.2, 1.5, .4, 1), filter .4s; }
.lm-tagline.on .lm-tag-l { opacity: 1; transform: none; filter: none; }
.lm-tag-a { color: #eef9ff; text-shadow: 0 0 12px rgba(140, 210, 255, .5); }
.lm-tag-b { color: #7ee0ff; text-shadow: 0 0 14px rgba(70, 200, 255, .9), 0 0 34px rgba(60, 150, 255, .5); }
.lm-who { margin-top: calc(var(--u) * 2.6); display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * .7); font: 600 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; letter-spacing: .26em; text-transform: uppercase; color: #7fe0ff;
  opacity: 0; transform: translateY(10px); transition: all .9s ease; }
.lm-who b { font: 800 max(16px, calc(var(--u) * 2.5)) Inter, sans-serif; letter-spacing: .01em; text-transform: none; color: #ffffff; text-shadow: 0 0 18px rgba(126, 224, 255, .45); }
.lm-who i { display: block; width: calc(var(--u) * 7); height: 2px; border-radius: 2px; background: #ffcf4a; box-shadow: 0 0 10px rgba(255, 207, 74, .7); }
.lm-who span { padding-left: .26em; }
.lm-who.on { opacity: 1; transform: none; }
.lm-who--in { opacity: 1; transform: none; }
.lm-who--in .lm-who-l { display: inline-block; padding: 0; opacity: 0; transform: translateY(.55em) scale(1.25); filter: blur(8px); transition: opacity .45s, transform .7s cubic-bezier(.2, 1.4, .4, 1), filter .5s; }
.lm-who--in.on .lm-who-l { opacity: 1; transform: none; filter: none; }
.lm-who--in.on b { animation: lm-who-shine 1.6s ease-out 1.1s both; }
@keyframes lm-who-shine { 0% { text-shadow: 0 0 18px rgba(126, 224, 255, .45); } 35% { text-shadow: 0 0 26px rgba(255, 255, 255, .95), 0 0 60px rgba(126, 224, 255, .9); } 100% { text-shadow: 0 0 18px rgba(126, 224, 255, .45); } }
.lm-who--in i { transform: scaleX(0); transition: transform .8s cubic-bezier(.3, 0, .2, 1) .85s; }
.lm-who--in.on i { transform: none; }
.lm-who--in .lm-who-where { opacity: 0; letter-spacing: .6em; transition: opacity .9s ease 1.4s, letter-spacing 1.2s cubic-bezier(.2, .8, .2, 1) 1.4s; }
.lm-who--in.on .lm-who-where { opacity: 1; letter-spacing: .26em; }

/* A slide's heading, centered on the panel. */
.lm-head { text-align: center; }
.lm-h { margin: calc(var(--u) * .7) 0 0; font: 700 calc(var(--u) * 3.3)/1.15 Inter, sans-serif; color: #eef9ff; text-wrap: balance;
  opacity: 0; transform: translateY(12px); transition: all .8s ease .15s; }
.lm-h.on { opacity: 1; transform: none; }
.lm-h--left { text-align: left; }
.lm-sub { margin: calc(var(--u) * .7) 0 0; font: 500 max(12px, calc(var(--u) * 1.6))/1.35 Inter, sans-serif; color: #cfe3ff; text-align: center; }
.lm-gold { color: #ffcf4a; font-family: Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; }
.lm-note { margin: 0; max-width: calc(var(--u) * 84); font: 400 max(9.5px, calc(var(--u) * .92))/1.45 Inter, sans-serif; color: #9fb6d8; text-align: center;
  opacity: 0; transition: opacity .8s; }
.lm-note.on { opacity: 1; }
.lm-key { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 2); font: 600 max(9.5px, calc(var(--u) * .95)) Orbitron, Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #cfe3ff; opacity: 0; transition: opacity .7s; }
.lm-key.on { opacity: 1; }
.lm-key span { display: inline-flex; align-items: center; gap: .6em; }
.lm-key i { width: .8em; height: .8em; border-radius: 2px; }

/* What Pyr is */
/* Fixed widths: the words must not rewrap while the numbers beside them count up. */
.lm-copy { flex: 0 0 48%; min-width: 0; }
.lm-bullets { list-style: none; margin: calc(var(--u) * 2.2) 0 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.lm-copy .lm-h { padding-bottom: calc(var(--u) * 2.4); }
.lm-bullets li { position: relative; padding-left: 1.3em; font: 500 max(12px, calc(var(--u) * 1.6))/1.35 Inter, sans-serif; color: #cfe3ff;
  opacity: 0; transform: translateX(-18px); transition: all .7s cubic-bezier(.2, .9, .2, 1); }
.lm-bullets li::before { content: ''; position: absolute; left: 0; top: .5em; width: .42em; height: .42em; border-radius: 50%; background: #3fd8ff; box-shadow: 0 0 8px #3fd8ff; }
.lm-bullets li.on { opacity: 1; transform: none; }
.lm-duo-wrap { flex: 0 0 46%; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 3); }
.lm-duo { display: flex; gap: calc(var(--u) * 5); }
.lm-duo-item { opacity: 0; transform: translateY(16px); transition: all .7s; }
.lm-duo-item.on { opacity: 1; transform: none; }
.lm-duo-n { font: 800 calc(var(--u) * 6)/1 Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #eef9ff;
  text-shadow: 0 0 22px rgba(110, 210, 255, .75), 0 0 60px rgba(60, 150, 255, .4); }
/* A number that counts up keeps the room of its final value, so nothing beside it shifts while it runs (Ames 2026-12-07). */
.lm-hold { display: grid; justify-items: start; }
.lm-hold > * { grid-area: 1 / 1; white-space: nowrap; }
.lm-hold-size { visibility: hidden; }
.lm-duo-l { margin-top: .3em; font: 500 max(12px, calc(var(--u) * 1.8)) Inter, sans-serif; color: #9fdcff; }
/* The gold note, stuck on at a tilt: it drops in, overshoots and settles. */
.lm-sticker { padding: .65em 1.3em; border-radius: calc(var(--u) * .7); background: #ffcf4a; color: #060c22;
  font: 800 max(13px, calc(var(--u) * 2)) Inter, sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap;
  box-shadow: 0 10px 30px rgba(0, 0, 0, .45), 0 0 34px rgba(255, 207, 74, .45);
  opacity: 0; transform: rotate(-3deg) scale(0); }
.lm-sticker.on { opacity: 1; transform: rotate(-3deg); animation: lm-stick .9s cubic-bezier(.2, 1.5, .35, 1) both, lm-wiggle 3.2s ease-in-out 1.2s infinite; }
@keyframes lm-stick { 0% { opacity: 0; transform: rotate(14deg) scale(2.4) translateY(-40%); } 55% { opacity: 1; transform: rotate(-7deg) scale(.92); } 100% { opacity: 1; transform: rotate(-3deg) scale(1); } }
@keyframes lm-wiggle { 0%, 100% { transform: rotate(-3deg); } 50% { transform: rotate(-1.4deg) translateY(-3px); } }

/* Cut-corner stat cards with a thin circuit trace. */
.lm-cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: calc(var(--u) * 1.5); width: 100%; max-width: calc(var(--u) * 80); }
.lm-cards--3 { grid-template-columns: repeat(3, 1fr); }
.lm-card { --edge: #3fd8ff; --cut: calc(var(--u) * 1.7); position: relative; isolation: isolate; box-sizing: border-box; padding: calc(var(--u) * 1.3) calc(var(--u) * 2.2) calc(var(--u) * 1.4);
  opacity: 0; transform: translateY(26px) scale(.94); transition: opacity .6s, transform .7s cubic-bezier(.2, 1.4, .4, 1); }
.lm-card.on { opacity: 1; transform: none; }
.lm-card::before, .lm-card::after { content: ''; position: absolute; z-index: -1;
  clip-path: polygon(0 0, calc(100% - var(--cut)) 0, 100% var(--cut), 100% 100%, var(--cut) 100%, 0 calc(100% - var(--cut))); }
.lm-card::before { inset: 0; background: var(--edge); opacity: .9; }
.lm-card::after { inset: 1.5px; background: linear-gradient(160deg, #101d44, #0a1330); }
.lm-card--gold { --edge: #ffcf4a; }
.lm-card-tag { font: 600 max(9px, calc(var(--u) * .85)) Orbitron, Inter, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: #3fd8ff; }
.lm-card--gold .lm-card-tag { color: #ffcf4a; }
.lm-card-n { margin: .12em 0 .06em; font: 800 calc(var(--u) * 5.2)/1.05 Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #ffcf4a; text-shadow: 0 0 20px rgba(255, 207, 74, .35); }
.lm-card-n--s { font-size: calc(var(--u) * 3.4); }
.lm-card-n--m { font-size: calc(var(--u) * 3.9); }
.lm-card--topics { grid-column: 1 / -1; }
.lm-topics { list-style: none; margin: calc(var(--u) * .7) 0 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--u) * .55); }
.lm-topics li { display: flex; justify-content: space-between; align-items: baseline; gap: calc(var(--u) * 2); font: 500 max(11.5px, calc(var(--u) * 1.45))/1.35 Inter, sans-serif; color: #cfe3ff;
  opacity: 0; transform: translateX(-14px); transition: all .6s cubic-bezier(.2, .9, .2, 1); }
.lm-topics li.on { opacity: 1; transform: none; }
.lm-topics b { flex: none; font-weight: 700; color: #ffcf4a; white-space: nowrap; }
/* Edits week by week */
.lm-line { width: 100%; max-width: calc(var(--u) * 80); height: auto; overflow: visible; }
.lm-line-grid { stroke: rgba(126, 224, 255, .14); stroke-width: 1; }
.lm-line-area { fill: rgba(63, 216, 255, .1); opacity: 0; transition: opacity 1.2s ease 1.6s; }
.lm-line-path { fill: none; stroke: #3fd8ff; stroke-width: 3; stroke-linejoin: round; stroke-linecap: round; stroke-dasharray: 1; stroke-dashoffset: 1; filter: drop-shadow(0 0 6px rgba(63, 216, 255, .8)); }
.lm-line.on .lm-line-path { stroke-dashoffset: 0; transition: stroke-dashoffset 2.6s cubic-bezier(.4, 0, .2, 1); }
.lm-line.on .lm-line-area { opacity: 1; }
.lm-line-pt { opacity: 0; transition: opacity .5s; }
.lm-line-pt.on { opacity: 1; }
.lm-line-pt circle { fill: #0a1330; stroke: #9fe9ff; stroke-width: 2.5; }
.lm-line-v { font: 600 12px Orbitron, Inter, sans-serif; fill: #cfe3ff; }
.lm-line-x { font: 500 12px Inter, sans-serif; fill: #9fb6d8; }
.lm-line-pt.top circle { fill: #ffcf4a; stroke: #ffcf4a; }
.lm-line-pt.top .lm-line-v { fill: #ffcf4a; }
.lm-card-n small { font: 500 max(11px, calc(var(--u) * 1.2)) Inter, sans-serif; color: #9fb6d8; text-shadow: none; }
.lm-card-l { font: 500 max(11.5px, calc(var(--u) * 1.45))/1.35 Inter, sans-serif; color: #cfe3ff; }
.lm-card-h { margin: .25em 0 .2em; font: 700 max(13px, calc(var(--u) * 1.9))/1.2 Inter, sans-serif; color: #ffcf4a; }
.lm-card--text { text-align: center; padding: calc(var(--u) * 1.2) calc(var(--u) * 1.6) calc(var(--u) * 1.5); }
.lm-card-sub { margin-top: .35em; font: 400 max(10px, calc(var(--u) * 1.1))/1.35 Inter, sans-serif; color: #9fb6d8; }
.lm-card--text .lm-card-l { font-size: max(11px, calc(var(--u) * 1.3)); }
.lm-card--col { text-align: left; }
.lm-card--col ul { margin: calc(var(--u) * .9) 0 0; padding: calc(var(--u) * .8) 0 0 1.1em; border-top: 1px solid rgba(63, 216, 255, .3); font: 400 max(10.5px, calc(var(--u) * 1.15))/1.4 Inter, sans-serif; color: #cfe3ff; }
.lm-card--col li + li { margin-top: .3em; }

/* Ways to play */
/* Two ways to play side by side; a click splits each into its modes underneath. */
.lm-ways { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 2.4); width: 100%; max-width: calc(var(--u) * 88); }
.lm-way { display: flex; flex-direction: column; gap: calc(var(--u) * .9); min-width: 0; }
.lm-way-head { text-align: center; padding: calc(var(--u) * 1.1) calc(var(--u) * 1.6) calc(var(--u) * 1.2); }
.lm-way-name { font: 800 calc(var(--u) * 2.2) Orbitron, Inter, sans-serif; letter-spacing: .04em; color: #ffcf4a; }
.lm-way-text { margin-top: calc(var(--u) * .3); font: 500 max(11px, calc(var(--u) * 1.3))/1.3 Inter, sans-serif; color: #eef9ff; }
.lm-way-modes { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); }
.lm-play-top { display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 1.3); width: 100%; max-height: calc(var(--u) * 34); overflow: hidden; transition: max-height .8s cubic-bezier(.5, 0, .2, 1), opacity .45s, margin .8s cubic-bezier(.5, 0, .2, 1); }
.lm-play-top.gone { max-height: 0; opacity: 0; margin-bottom: calc(var(--u) * -1.5); }
/* The second title, shown on a click with the mode boxes */
.lm-plays-k { display: flex; align-items: center; gap: calc(var(--u) * 1.6); width: calc(var(--u) * 88); max-width: 100%; margin-top: calc(var(--u) * 4.2); font: 700 max(13px, calc(var(--u) * 1.7)) Orbitron, Inter, sans-serif; letter-spacing: .2em; text-transform: uppercase; color: #7fe0ff; text-align: center; opacity: 0; transform: translateY(10px); transition: all .5s; }
.lm-plays-k.on { opacity: 1; transform: none; }
.lm-plays-k i { flex: 1; height: 1px; background: rgba(63, 216, 255, .45); }
/* The big count above the ways to play: the one gold number on the slide */
.lm-hero { text-align: center; opacity: 0; transform: scale(.9); transition: all .6s cubic-bezier(.2, .9, .2, 1); }
.lm-hero.on { opacity: 1; transform: none; }
.lm-hero-n { display: block; font: 800 calc(var(--u) * 6.6)/1 Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #ffcf4a; text-shadow: 0 0 28px rgba(255, 207, 74, .45); }
.lm-hero-l { margin-top: calc(var(--u) * .5); font: 600 max(14px, calc(var(--u) * 2.1)) Inter, sans-serif; color: #eef9ff; }
.lm-lock { display: inline-flex; flex-direction: column; align-items: stretch; margin-top: calc(var(--u) * .6); }
.lm-lock-n { display: grid; font-size: calc(var(--u) * 10); }
.lm-lock-n > * { grid-area: 1 / 1; font-style: normal; text-align: center; }
.lm-lock-n > span { visibility: hidden; }
.lm-lock-l { display: flex; justify-content: space-between; width: 0; min-width: 100%; box-sizing: border-box; padding: 0 .35em; margin-top: calc(var(--u) * .5); font: 700 max(13px, calc(var(--u) * 2.1))/1 Orbitron, Inter, sans-serif; text-transform: uppercase; color: #eef9ff; }
.lm-lock-l .sp { width: .5em; }
.lm-hero-tag { margin-top: calc(var(--u) * .3); font: 500 max(9.5px, calc(var(--u) * 1)) Inter, sans-serif; color: #9fb6d8; }
.lm-card--play { display: flex; flex-direction: column; padding: calc(var(--u) * 1.2) calc(var(--u) * 1.5) calc(var(--u) * 1.3); text-align: center; }
.lm-play-name { font: 700 max(11px, calc(var(--u) * 1.25)) Orbitron, Inter, sans-serif; letter-spacing: .06em; color: #3fd8ff; }
.lm-play-n { margin-top: calc(var(--u) * .4); font: 800 calc(var(--u) * 2.7)/1.1 Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #eef9ff; }
.lm-play-l { margin-top: calc(var(--u) * .3); font: 500 max(10.5px, calc(var(--u) * 1.15))/1.3 Inter, sans-serif; color: #cfe3ff; }
.lm-play-when { margin-top: auto; padding-top: calc(var(--u) * .6); font: 500 max(9px, calc(var(--u) * .85)) Inter, sans-serif; color: #9fb6d8; }
.lm-play-next { font: 500 max(11px, calc(var(--u) * 1.25))/1.35 Inter, sans-serif; color: #cfe3ff; text-align: center; opacity: 0; transition: opacity .6s; }
.lm-play-next.on { opacity: 1; }
.lm-play-next b { color: #ffcf4a; font-weight: 700; margin-right: .4em; }
/* Pyr Radio: a row of bouncing bars, and the song names as chips */
.lm-eq { display: flex; align-items: flex-end; justify-content: center; gap: calc(var(--u) * .45); height: calc(var(--u) * 4); opacity: 0; transition: opacity .6s; }
.lm-eq.on { opacity: 1; }
.lm-eq i { width: calc(var(--u) * .7); height: 100%; border-radius: 99px 99px 0 0; background: #3fd8ff; transform-origin: bottom; animation: lm-eq-bounce 900ms ease-in-out infinite alternate; }
.lm-eq i:nth-child(3n) { background: #ffcf4a; }
@keyframes lm-eq-bounce { from { transform: scaleY(.18); } to { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) { .lm-eq i { animation: none; transform: scaleY(.6); } }
.lm-songs { display: flex; flex-wrap: wrap; justify-content: center; gap: calc(var(--u) * .7); width: 100%; max-width: calc(var(--u) * 84); }
.lm-songs span { padding: .35em .9em; border-radius: 99px; border: 1px solid rgba(63, 216, 255, .5); background: rgba(16, 29, 68, .82); font: 500 max(10.5px, calc(var(--u) * 1.15)) Inter, sans-serif; color: #eef9ff; opacity: 0; transform: translateY(8px) scale(.9); transition: all .4s cubic-bezier(.2, 1.4, .4, 1); }
.lm-songs span.on { opacity: 1; transform: none; }
.lm-fun.lm-fun--solo { grid-template-columns: 1fr; max-width: calc(var(--u) * 44); }
.lm-fun--solo .lm-fun-big { align-items: center; text-align: center; padding: calc(var(--u) * 2.4) calc(var(--u) * 3); }
.lm-fun--solo .lm-fun-big .lm-hero-n { font-size: calc(var(--u) * 13); }
.lm-fun-pin { padding: .5em 1.1em; border-radius: calc(var(--u) * .9); border: 1px solid rgba(63, 216, 255, .5); background: rgba(16, 29, 68, .82); font: 500 max(11px, calc(var(--u) * 1.35)) Inter, sans-serif; color: #cfe3ff; opacity: 0; transform: translateY(-8px); transition: all .6s; }
.lm-fun-pin.on { opacity: 1; transform: none; }
.lm-fun-pin b { color: #7fe0ff; }
.lm-fun-pin strong { color: #ffffff; }
.lm-fun-h { color: #ffcf4a; opacity: 0; transform: scale(.92); transition: all .6s cubic-bezier(.2, 1.4, .4, 1); }
.lm-fun-h.on { opacity: 1; transform: none; }
.lm-fun-h { display: flex; align-items: center; justify-content: center; gap: calc(var(--u) * 1); }
.lm-fun-h img { height: calc(var(--u) * 7.5); width: auto; filter: drop-shadow(0 4px 8px rgba(0, 0, 0, .5)); }
.lm-fun { display: grid; grid-template-columns: 1fr 1.7fr; gap: calc(var(--u) * 1.6); width: 100%; max-width: calc(var(--u) * 84); align-items: stretch; }
.lm-fun-big, .lm-fun-kinds > div, .lm-fun-bars { border-radius: calc(var(--u) * 1.3); border: 1px solid rgba(63, 216, 255, .4); background: rgba(16, 29, 68, .82); opacity: 0; transform: translateY(10px); transition: all .55s; }
.lm-fun-big.on, .lm-fun-kinds > div.on, .lm-fun-bars.on { opacity: 1; transform: none; }
.lm-fun-big { display: flex; flex-direction: column; justify-content: center; gap: calc(var(--u) * .5); padding: calc(var(--u) * 1.8) calc(var(--u) * 2.2); border-color: rgba(255, 207, 74, .6); text-align: left; }
.lm-fun-big .lm-hero-n { font-size: calc(var(--u) * 9); }
.lm-fun-big b { font: 700 max(13px, calc(var(--u) * 1.9)) Inter, sans-serif; color: #ffffff; }
.lm-fun-big small { font: 500 max(10.5px, calc(var(--u) * 1.2))/1.4 Inter, sans-serif; color: #cfe3ff; }
.lm-fun-big em { margin-top: calc(var(--u) * .6); font: 700 max(11.5px, calc(var(--u) * 1.5)) Inter, sans-serif; font-style: normal; color: #7fe0ff; }
.lm-fun-side { display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); min-width: 0; }
.lm-fun-kinds { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(var(--u) * 1.2); }
.lm-fun-kinds { flex: 1; }
.lm-fun-kinds > div { display: flex; flex-direction: column; justify-content: center; padding: calc(var(--u) * 1.1) calc(var(--u) * 1.5); text-align: left; }
.lm-fun-kinds b { display: block; font: 800 calc(var(--u) * 3.4)/1.1 Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; }
.lm-fun-kinds span { font: 600 max(11px, calc(var(--u) * 1.3)) Inter, sans-serif; color: #eef9ff; }
.lm-fun-bars { display: flex; align-items: center; gap: calc(var(--u) * 2); padding: calc(var(--u) * 1.3) calc(var(--u) * 1.6); }
.lm-fun-rows { flex: 1; display: flex; flex-direction: column; gap: calc(var(--u) * .8); min-width: 0; text-align: left; }
.lm-fun-rows span { font: 600 max(10.5px, calc(var(--u) * 1.15)) Inter, sans-serif; color: #cfe3ff; }
.lm-fun-bar { margin-top: calc(var(--u) * .3); height: calc(var(--u) * 1.7); border-radius: 99px; background: rgba(63, 216, 255, .1); overflow: hidden; }
.lm-fun-bar i { display: flex; align-items: center; justify-content: flex-end; height: 100%; width: 0; border-radius: 99px; transition: width 1.4s cubic-bezier(.2, .8, .2, 1); }
.lm-fun-bar em { padding-right: .8em; font: 700 max(10px, calc(var(--u) * 1.05)) Inter, sans-serif; font-style: normal; color: #0a1834; white-space: nowrap; }
.lm-fun-drop { flex: none; text-align: center; }
.lm-fun-drop b { display: block; font: 800 calc(var(--u) * 3.6)/1.1 Orbitron, Inter, sans-serif; color: #5ee6b0; }
.lm-fun-drop span { font: 600 max(10.5px, calc(var(--u) * 1.15)) Inter, sans-serif; color: #5ee6b0; }
.lm-team { display: grid; grid-template-columns: auto 1fr; gap: calc(var(--u) * 3.5); align-items: center; width: 100%; max-width: calc(var(--u) * 84); }
.lm-team .lm-team-art { width: auto; height: calc(var(--u) * 38); object-fit: contain; }
.lm-team-copy { display: flex; flex-direction: column; align-items: flex-start; gap: calc(var(--u) * 1.4); min-width: 0; text-align: left; }
.lm-team-places { justify-content: flex-start; }
.lm-team-places span { font-size: max(12px, calc(var(--u) * 1.6)); font-weight: 700; color: #ffcf4a; border-color: rgba(255, 207, 74, .6); }
/* In progress: the pink tag a cell gets while someone else is editing it */
.lm-inprog { display: inline-flex; align-items: center; gap: .6em; padding: .5em 1.2em; border-radius: 99px; border: 1px solid #ff8ccf; background: rgba(255, 110, 190, .16); font: 500 max(12px, calc(var(--u) * 1.5)) Inter, sans-serif; color: #ffe3f3; opacity: 0; transform: scale(.85); transition: all .6s cubic-bezier(.2, 1.5, .4, 1); box-shadow: 0 0 22px rgba(255, 110, 190, .35); }
.lm-inprog.on { opacity: 1; transform: none; }
.lm-inprog i { width: .7em; height: .7em; border-radius: 50%; background: #ff8ccf; animation: lm-inprog-pulse 1.4s ease-in-out infinite; }
.lm-inprog b { font-weight: 800; color: #ff9fd6; }
@keyframes lm-inprog-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(255, 140, 207, .7); } 50% { box-shadow: 0 0 0 .5em rgba(255, 140, 207, 0); } }
@media (prefers-reduced-motion: reduce) { .lm-inprog i { animation: none; } }
.lm-inprog-cards { grid-template-columns: 1fr 1fr; max-width: calc(var(--u) * 70); }
/* Tutorial progress: one bar per tutorial, players in cyan over finishes in gold */
.lm-prog { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * .4) calc(var(--u) * 4); width: 100%; max-width: calc(var(--u) * 86); }
.lm-prog-col { display: flex; flex-direction: column; gap: calc(var(--u) * .7); min-width: 0; }
.lm-prog-row { opacity: 0; transform: translateX(calc(var(--u) * -1)); transition: all .45s; }
.lm-prog-row.on { opacity: 1; transform: none; }
.lm-prog-t { display: flex; justify-content: space-between; align-items: baseline; gap: 1em; font: 400 max(10.5px, calc(var(--u) * 1.15)) Inter, sans-serif; color: #cfe3ff; }
.lm-prog-t b { font-weight: 700; color: #eef9ff; font-size: max(11.5px, calc(var(--u) * 1.3)); }
.lm-prog-t em { font: 700 max(11.5px, calc(var(--u) * 1.3)) Orbitron, Inter, sans-serif; font-style: normal; color: #ffcf4a; }
.lm-prog-bar { position: relative; height: calc(var(--u) * .8); margin-top: calc(var(--u) * .25); border-radius: 99px; background: rgba(63, 216, 255, .1); overflow: hidden; }
.lm-prog-bar i, .lm-prog-bar u { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 99px; transition: width .9s cubic-bezier(.2, .8, .2, 1); }
.lm-prog-bar u { background: rgba(255, 207, 74, .55); }
.lm-prog-bar i { background: #3fd8ff; z-index: 1; }
/* Training Sim: the score bar filling, as it does in the game */
.lm-score { width: 100%; max-width: calc(var(--u) * 46); opacity: 0; transition: opacity .5s; }
.lm-score.on { opacity: 1; }
.lm-score-t { display: flex; justify-content: space-between; align-items: baseline; font: 500 max(11px, calc(var(--u) * 1.2)) Inter, sans-serif; color: #cfe3ff; }
.lm-score-t b { font: 800 calc(var(--u) * 2.4) Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #ffcf4a; }
.lm-score-bar { height: calc(var(--u) * 1.1); margin-top: calc(var(--u) * .3); border-radius: 99px; background: rgba(63, 216, 255, .12); border: 1px solid rgba(63, 216, 255, .45); overflow: hidden; }
.lm-score-bar i { display: block; height: 100%; width: 0; border-radius: 99px; background: #3fd8ff; box-shadow: 0 0 14px rgba(63, 216, 255, .7); transition: width 1.5s cubic-bezier(.2, .8, .2, 1); }
.lm-sim-top { display: grid; grid-template-columns: auto auto 1fr; gap: calc(var(--u) * 2); align-items: center; width: 100%; max-width: calc(var(--u) * 84); }
.lm-sim-top .lm-sim-art { width: auto; height: calc(var(--u) * 21); object-fit: contain; }
.lm-sim-cards .lm-card--text { padding: calc(var(--u) * .9) calc(var(--u) * 1.4); }
.lm-sim-cards .lm-card-h { margin: 0; font-size: max(12px, calc(var(--u) * 1.6)); }
.lm-sim-how { display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * .3); width: 100%; max-width: calc(var(--u) * 84); font: 500 max(10.5px, calc(var(--u) * 1.2))/1.4 Inter, sans-serif; color: #cfe3ff; text-align: center; opacity: 0; transition: opacity .6s; }
.lm-sim-how.on { opacity: 1; }
.lm-sim-how div { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 calc(var(--u) * 2); }
.lm-sim-how b { flex-basis: 100%; font: 600 max(9px, calc(var(--u) * .9)) Orbitron, Inter, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: #3fd8ff; }
.lm-sim-how em { font-style: normal; font-weight: 700; color: #ffcf4a; }
.lm-sim-art { width: 100%; height: calc(var(--u) * 15); object-fit: cover; border-radius: calc(var(--u) * 1.2); border: 1px solid rgba(63, 216, 255, .55); box-shadow: 0 0 26px rgba(63, 216, 255, .25); opacity: 0; transform: scale(.94); transition: all .7s cubic-bezier(.2, .9, .2, 1); }
.lm-sim-art.on { opacity: 1; transform: none; }
.lm-tri { display: grid; grid-template-columns: auto 1fr; gap: calc(var(--u) * 2.4); align-items: center; width: 100%; max-width: calc(var(--u) * 84); }
.lm-tri-art { width: auto; height: calc(var(--u) * 25); object-fit: contain; }
.lm-tri-right { display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 1); min-width: 0; }
.lm-tri-reply { width: calc(var(--u) * 44); max-width: 100%; height: auto; object-fit: contain; }
.lm-tri-cards { grid-template-columns: 1fr; gap: calc(var(--u) * .7); }
.lm-tri-cards .lm-card--text { padding: calc(var(--u) * .7) calc(var(--u) * 1.6) calc(var(--u) * .8); }
.lm-tri-cards .lm-card-tag { display: none; }
.lm-tri-cards .lm-card-h { margin: 0 0 .1em; font-size: max(12px, calc(var(--u) * 1.6)); }
.lm-tri-cards .lm-card-l { font-size: max(10.5px, calc(var(--u) * 1.2)); }
.lm-sim-side { display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); min-width: 0; }
.lm-sim-side--row { flex-direction: row; align-items: center; gap: calc(var(--u) * 2); }
.lm-sim-review { width: auto; height: calc(var(--u) * 15); object-fit: contain; flex: none; }
.lm-sim-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--u) * .55); }
.lm-sim-steps li { display: flex; align-items: center; gap: calc(var(--u) * .9); font: 600 max(11px, calc(var(--u) * 1.3)) Inter, sans-serif; color: #eef9ff; opacity: 0; transform: translateX(calc(var(--u) * 1.2)); transition: all .45s; }
.lm-sim-steps li.on { opacity: 1; transform: none; }
.lm-sim-steps b { flex: none; width: 1.7em; height: 1.7em; display: inline-grid; place-items: center; border-radius: 50%; border: 1px solid #3fd8ff; font: 700 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; color: #3fd8ff; }
/* Security */
.lm-sec { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 2.4); width: 100%; max-width: calc(var(--u) * 88); align-items: start; }
.lm-sec-duo { display: grid; grid-template-columns: 1fr calc(var(--u) * 9) 1fr; align-items: center; opacity: 0; transform: scale(.94); transition: all .6s cubic-bezier(.2, .9, .2, 1); }
.lm-sec-duo.on { opacity: 1; transform: none; }
.lm-sec-ai { padding: calc(var(--u) * 1.1) calc(var(--u) * 1); border-radius: calc(var(--u) * 1.4); border: 1px solid #3fd8ff; background: rgba(16, 29, 68, .86); text-align: center; font: 800 calc(var(--u) * 2) Orbitron, Inter, sans-serif; color: #eef9ff; box-shadow: 0 0 18px rgba(63, 216, 255, .3); }
.lm-sec-ai small { display: block; margin-top: .3em; font: 500 max(10px, calc(var(--u) * 1.05)) Inter, sans-serif; color: #cfe3ff; }
.lm-sec-ai--b { border-color: #ffcf4a; box-shadow: 0 0 18px rgba(255, 207, 74, .3); }
.lm-sec-duo .lm-sec-wires { height: calc(var(--u) * 5.4); align-self: center; }
.lm-sec-steps { list-style: none; margin: calc(var(--u) * 1.3) 0 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--u) * .7); }
.lm-sec-steps li { display: flex; gap: calc(var(--u) * 1); align-items: baseline; font: 500 max(11px, calc(var(--u) * 1.3))/1.35 Inter, sans-serif; color: #eef9ff; opacity: 0; transform: translateX(calc(var(--u) * -1.2)); transition: all .5s; }
.lm-sec-steps li.on { opacity: 1; transform: none; }
.lm-sec-steps b { flex: none; width: 1.7em; height: 1.7em; display: inline-grid; place-items: center; border-radius: 50%; border: 1px solid #ffcf4a; font: 700 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; color: #ffcf4a; }
.lm-sec-safe ul { list-style: none; margin: calc(var(--u) * .7) 0 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--u) * .7); }
.lm-sec-safe li { font: 400 max(10.5px, calc(var(--u) * 1.15))/1.35 Inter, sans-serif; color: #cfe3ff; opacity: 0; transform: translateY(6px); transition: all .45s; }
.lm-sec-safe li.on { opacity: 1; transform: none; }
.lm-sec-safe li b { color: #eef9ff; font-weight: 700; }
/* Tutorials */
.lm-cards--4 { grid-template-columns: repeat(4, 1fr); max-width: calc(var(--u) * 86); }
.lm-card--tut { padding: calc(var(--u) * 1.2) calc(var(--u) * 1.5) calc(var(--u) * 1.4); }
.lm-tut { list-style: none; margin: calc(var(--u) * .8) 0 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--u) * .6); }
.lm-tut li { display: block; opacity: 0; transform: translateY(8px); transition: all .5s; }
.lm-tut li.on { opacity: 1; transform: none; }
.lm-tut span { display: block; font: 700 max(11.5px, calc(var(--u) * 1.3))/1.3 Inter, sans-serif; color: #ffcf4a; }
.lm-tut small { display: block; margin-top: .1em; font: 400 max(10px, calc(var(--u) * 1.02))/1.35 Inter, sans-serif; color: #cfe3ff; }
/* Only in Pyr: the feature names, large */
.lm-only { margin-top: calc(var(--u) * 2.4); gap: calc(var(--u) * 1.2); max-width: calc(var(--u) * 70); }
.lm-only span { font: 700 max(13px, calc(var(--u) * 1.9)) Orbitron, Inter, sans-serif; letter-spacing: .04em; color: #ffcf4a; border-color: rgba(255, 207, 74, .6); padding: .5em 1.1em; }

/* How Pyr is built */
.lm-infra { display: grid; grid-template-columns: 30% calc(var(--u) * 5) 1fr; align-items: stretch; width: 100%; max-width: calc(var(--u) * 84); }
.lm-services { position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1.2) calc(var(--u) * 3); }
.lm-link { position: absolute; left: calc(50% - var(--u) * 1.5); width: calc(var(--u) * 3); height: 1.5px; background: #3fd8ff; transform: scaleX(0); transform-origin: left; transition: transform .6s ease; }
.lm-link.on { transform: none; }
.lm-link--a { top: 27.5%; }
.lm-link--b { top: 72.5%; }
.lm-link::before, .lm-link::after { content: ''; position: absolute; top: 50%; width: 6px; height: 6px; margin: -3px; border-radius: 50%; background: #3fd8ff; }
.lm-link::before { left: 0; }
.lm-link::after { left: 100%; }
.lm-link i { position: absolute; top: -1px; left: 0; width: 34%; height: 3.5px; border-radius: 3px; background: #eaffff; box-shadow: 0 0 6px #3fd8ff; opacity: 0; }
.lm-link.on i { animation: lm-link-run 1.9s linear 1.65s infinite; }
.lm-link--b.on i { animation-delay: 2.45s; }
@keyframes lm-link-run { 0% { left: 0; opacity: 0; } 8% { opacity: 1; } 45% { left: 66%; opacity: 1; } 55%, 100% { left: 66%; opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .lm-link i { display: none; } }
/* Each box powers on: wipes open from the wire side, flashes, then its words arrive. */
.lm-box { box-sizing: border-box; padding: calc(var(--u) * 1.2) calc(var(--u) * 1.5); border-radius: calc(var(--u) * 1.4); border: 1px solid rgba(63, 216, 255, .55); background: rgba(16, 29, 68, .82);
  opacity: 0; clip-path: inset(0 100% 0 0 round calc(var(--u) * 1.4)); transform: translateX(calc(var(--u) * -1.2)); transition: opacity .25s, clip-path .55s cubic-bezier(.2, .8, .2, 1), transform .55s cubic-bezier(.2, .8, .2, 1); }
.lm-box.on { opacity: 1; clip-path: inset(calc(var(--u) * -2) calc(var(--u) * -2) calc(var(--u) * -2) calc(var(--u) * -2) round calc(var(--u) * 1.4)); transform: none; animation: lm-box-boot 1.1s ease-out both; }
.lm-box > * { opacity: 0; transform: translateY(6px); transition: opacity .45s, transform .45s; }
.lm-box.on > * { opacity: 1; transform: none; }
.lm-box.on > :nth-child(1) { transition-delay: .3s; }
.lm-box.on > :nth-child(2) { transition-delay: .5s; }
.lm-box.on > :nth-child(3) { transition-delay: .75s; }
.lm-box.on > :nth-child(4) { transition-delay: 1s; }
@keyframes lm-box-boot {
  0% { box-shadow: 0 0 0 rgba(63, 216, 255, 0); border-color: rgba(63, 216, 255, .55); }
  35% { box-shadow: 0 0 26px rgba(63, 216, 255, .75), inset 0 0 22px rgba(63, 216, 255, .28); border-color: #bff3ff; }
  100% { box-shadow: 0 0 10px rgba(63, 216, 255, .18); border-color: rgba(63, 216, 255, .55); }
}
.lm-box--main { border-radius: calc(var(--u) * 2.4); display: flex; flex-direction: column; justify-content: center; }
.lm-box-k { font: 600 max(9.5px, calc(var(--u) * .95)) Orbitron, Inter, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #3fd8ff; }
.lm-box p, .lm-also p { margin: .5em 0 0; font: 400 max(11px, calc(var(--u) * 1.25))/1.35 Inter, sans-serif; color: #cfe3ff; }
.lm-wires { width: 100%; height: 100%; overflow: visible; }
.lm-wires path { fill: none; stroke: #3fd8ff; stroke-width: 1.5; vector-effect: non-scaling-stroke; stroke-dasharray: 1; stroke-dashoffset: 1; }
.lm-wires.on path { stroke-dashoffset: 0; transition: stroke-dashoffset .9s ease; }
.lm-wires circle { fill: #3fd8ff; opacity: 0; transition: opacity .4s .8s; }
.lm-wires.on circle { opacity: 1; }
/* A bright packet keeps running from the browser to the servers once the wires are drawn. */
.lm-wires path.lm-wire-pulse { stroke: #eaffff; stroke-width: 3; stroke-linecap: round; stroke-dasharray: .16 .84; stroke-dashoffset: .16; opacity: 0; filter: drop-shadow(0 0 4px #3fd8ff); }
.lm-wires.on path.lm-wire-pulse { opacity: 1; transition: opacity .3s .7s; animation: lm-wire-run 1.9s linear .7s infinite; }
.lm-wires.on path.lm-wire-pulse + .lm-wire-pulse { animation-delay: 1.5s; }
@keyframes lm-wire-run { from { stroke-dashoffset: .16; } to { stroke-dashoffset: -.84; } }
@media (prefers-reduced-motion: reduce) { .lm-box.on, .lm-wires.on path.lm-wire-pulse { animation: none; } .lm-wires path.lm-wire-pulse { display: none; } }
.lm-faster { width: 100%; max-width: calc(var(--u) * 84); }
.lm-faster-k { font: 700 max(10px, calc(var(--u) * 1)) Orbitron, Inter, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #ffcf4a; opacity: 0; transition: opacity .6s; }
.lm-faster-k.on { opacity: 1; }
.lm-faster-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(var(--u) * 1.5); margin-top: calc(var(--u) * .6); }
.lm-faster-item { opacity: 0; transform: translateY(12px); transition: all .6s; }
.lm-faster-item.on { opacity: 1; transform: none; }
.lm-faster-item b { display: block; font: 700 calc(var(--u) * 2.1) Orbitron, Inter, sans-serif; color: #eef9ff; white-space: nowrap; }
.lm-faster-item b i { font-style: normal; color: #3fd8ff; }
.lm-faster-item span { font: 400 max(10.5px, calc(var(--u) * 1.15)) Inter, sans-serif; color: #cfe3ff; }
/* Why the Sandbox is the slow one: its images are not compressed. One bar per dataset, same view size. */
.lm-sizes { margin-top: calc(var(--u) * 1.1); opacity: 0; transition: opacity .6s; }
.lm-sizes.on { opacity: 1; }
.lm-sizes-k { font: 600 max(11px, calc(var(--u) * 1.25)) Inter, sans-serif; color: #eef9ff; }
.lm-sizes-row { display: flex; flex-direction: column; gap: calc(var(--u) * .35); margin-top: calc(var(--u) * .5); }
.lm-size { display: grid; grid-template-columns: calc(var(--u) * 24) 1fr calc(var(--u) * 8); align-items: center; gap: calc(var(--u) * 1); font: 400 max(10.5px, calc(var(--u) * 1.1)) Inter, sans-serif; color: #cfe3ff; }
.lm-size-bar { height: calc(var(--u) * .9); border-radius: 99px; background: #3fd8ff; transition: width .9s cubic-bezier(.2, .8, .2, 1); min-width: 2px; }
.lm-size-bar.raw { background: #ffcf4a; }
.lm-size b { font: 700 max(11px, calc(var(--u) * 1.2)) Orbitron, Inter, sans-serif; color: #eef9ff; white-space: nowrap; }

/* Lines of code by feature */
.lm-feat { display: grid; grid-template-columns: 1fr 1fr; gap: 0 calc(var(--u) * 3); width: 100%; max-width: calc(var(--u) * 86); }
.lm-feat-col { display: flex; flex-direction: column; gap: calc(var(--u) * .62); }
.lm-feat-row { display: grid; grid-template-columns: 54% 1fr calc(var(--u) * 5.4); align-items: center; gap: calc(var(--u) * .9); opacity: 0; transform: translateX(20px); transition: all .5s cubic-bezier(.2, .9, .2, 1); }
.lm-feat-row.on { opacity: 1; transform: none; }
.lm-feat-name { font: 400 max(10.5px, calc(var(--u) * 1.28)) Inter, sans-serif; color: #cfe3ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lm-feat-track { height: calc(var(--u) * 1.05); }
.lm-feat-fill { display: block; height: 100%; background: #4a5f96; transition: width 1.2s cubic-bezier(.2, .9, .2, 1); }
.lm-feat-n { font: 600 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #cfe3ff; }
.lm-feat-row.named .lm-feat-name { font-weight: 700; color: #eef9ff; }
.lm-feat-row.named .lm-feat-fill { background: #3fd8ff; box-shadow: 0 0 12px rgba(63, 216, 255, .6); }
.lm-feat-row.named .lm-feat-n { color: #ffcf4a; }
.lm-feat .lm-key { margin-top: calc(var(--u) * .7); }

/* Bars with words above, numbers beside */
.lm-rows-wrap { display: grid; grid-template-columns: 1fr 30%; gap: calc(var(--u) * 4); align-items: center; width: 100%; max-width: calc(var(--u) * 84); }
.lm-rows { display: flex; flex-direction: column; gap: calc(var(--u) * 1.8); min-width: 0; }
.lm-row { opacity: 0; transform: translateX(-20px); transition: all .6s cubic-bezier(.2, .9, .2, 1); }
.lm-row.on { opacity: 1; transform: none; }
.lm-row-l { font: 400 max(12px, calc(var(--u) * 1.7)) Inter, sans-serif; color: #cfe3ff; }
.lm-row-l b { color: #eef9ff; font-weight: 700; }
.lm-row-l em { font-style: normal; font-weight: 700; color: #ffcf4a; }
.lm-row-track { display: flex; gap: 2px; height: calc(var(--u) * 2); margin-top: calc(var(--u) * .6); }
.lm-row-fill { display: block; height: 100%; width: 0; min-width: 0; transition: width 1.3s cubic-bezier(.2, .9, .2, 1); }
.lm-row-fill:first-child { box-shadow: 0 0 14px rgba(63, 216, 255, .5); }
.lm-rows-wrap--solo { grid-template-columns: 1fr; max-width: calc(var(--u) * 66); margin-top: calc(var(--u) * 3.4); }
/* Access control: two pictures, then the four steps */
.lm-acc-pics { display: grid; grid-template-columns: auto auto; justify-content: center; gap: calc(var(--u) * 2.4); width: 100%; max-width: calc(var(--u) * 88); }
.lm-acc-pics figure { margin: 0; opacity: 0; transform: scale(.95); transition: all .7s cubic-bezier(.2, .9, .2, 1); }
.lm-acc-pics figure.on { opacity: 1; transform: none; }
.lm-acc-pics img { display: block; height: calc(var(--u) * 22); width: auto; max-width: 100%; border-radius: calc(var(--u) * 1.1); border: 1px solid rgba(63, 216, 255, .55); box-shadow: 0 0 26px rgba(63, 216, 255, .25); }
.lm-acc-pics figcaption { margin-top: calc(var(--u) * .6); font: 600 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #3fd8ff; text-align: center; }
.lm-acc-steps { list-style: none; margin: calc(var(--u) * .6) 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--u) * 1.6); width: 100%; max-width: calc(var(--u) * 88); }
.lm-acc-steps li { display: flex; gap: calc(var(--u) * .8); align-items: flex-start; text-align: left; opacity: 0; transform: translateY(8px); transition: all .5s; }
.lm-acc-steps li.on { opacity: 1; transform: none; }
.lm-acc-steps b { flex: none; width: 1.7em; height: 1.7em; display: inline-grid; place-items: center; border-radius: 50%; border: 1px solid #ffcf4a; font: 700 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; color: #ffcf4a; }
.lm-acc-steps strong { display: block; font: 700 max(11px, calc(var(--u) * 1.3))/1.25 Inter, sans-serif; color: #ffcf4a; }
.lm-acc-steps span { display: block; margin-top: .25em; font: 400 max(10.5px, calc(var(--u) * 1.12))/1.38 Inter, sans-serif; color: #cfe3ff; }
.lm-side { display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); padding-left: calc(var(--u) * 2.4); border-left: 1px solid rgba(63, 216, 255, .4); }
.lm-side-item { opacity: 0; transform: translateY(12px); transition: all .6s; }
.lm-side-item.on { opacity: 1; transform: none; }
.lm-side-item b { display: block; font: 800 calc(var(--u) * 2.7)/1.1 Orbitron, Inter, sans-serif; color: #ffcf4a; text-shadow: 0 0 18px rgba(255, 207, 74, .3); }
.lm-side-item span { font: 400 max(11px, calc(var(--u) * 1.25))/1.3 Inter, sans-serif; color: #cfe3ff; }

/* Highlight */
.lm-hl { display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--u) * .9); width: 100%; max-width: calc(var(--u) * 78); }
.lm-hl-card { margin: 0; border: 1px solid rgba(63, 216, 255, .35); border-radius: calc(var(--u) * .8); overflow: hidden; background: rgba(8, 14, 34, .9);
  opacity: 0; transform: scale(.85); transition: opacity .5s, transform .6s cubic-bezier(.2, 1.4, .4, 1); }
.lm-hl-card.on { opacity: 1; transform: none; }
.lm-hl-card img { display: block; width: 100%; aspect-ratio: 16 / 9.4; object-fit: cover; }
.lm-hl-card figcaption { padding: calc(var(--u) * .6) calc(var(--u) * .9) calc(var(--u) * .8); }
.lm-hl-card b { display: block; font: 700 max(11px, calc(var(--u) * 1.15)) Inter, sans-serif; color: #eef9ff; }
.lm-hl-card span { font: 400 max(10px, calc(var(--u) * 1))/1.35 Inter, sans-serif; color: #cfe3ff; }

/* Claude builds the fix */
.lm-flow { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .5em .9em; font: 600 max(10px, calc(var(--u) * 1.15)) Orbitron, Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; }
.lm-flow span { color: #3fd8ff; opacity: 0; transform: translateX(-10px); transition: all .5s; }
.lm-flow span.person { color: #ffcf4a; text-shadow: 0 0 12px rgba(255, 207, 74, .5); }
.lm-flow i { font-style: normal; color: #9fb6d8; opacity: 0; transition: opacity .4s; }
.lm-flow .on { opacity: 1; transform: none; }

/* Faster 2D */
.lm-perf { display: grid; grid-template-columns: 33% 1fr; gap: calc(var(--u) * 3.5); align-items: center; width: 100%; max-width: calc(var(--u) * 86); }
.lm-perf-copy { padding-right: calc(var(--u) * 3); border-right: 1px solid rgba(63, 216, 255, .4); }
.lm-x { margin-top: calc(var(--u) * .8); font: 800 calc(var(--u) * 7.5)/1 Orbitron, Inter, sans-serif; font-variant-numeric: tabular-nums; color: #ffcf4a; text-shadow: 0 0 26px rgba(255, 207, 74, .4); }
.lm-x-l { margin-top: .4em; font: 400 max(11.5px, calc(var(--u) * 1.35))/1.4 Inter, sans-serif; color: #cfe3ff; opacity: 0; transition: opacity .7s; }
.lm-x-l b { font: 700 calc(var(--u) * 1.4) Orbitron, Inter, sans-serif; color: #eef9ff; }
.lm-x-l.on, .lm-also.on { opacity: 1; }
.lm-also { margin-top: calc(var(--u) * 1.6); opacity: 0; transition: opacity .8s; }
.lm-also p { margin-top: .32em; }
.lm-perf-rows { display: flex; flex-direction: column; gap: calc(var(--u) * 1.05); min-width: 0; }
.lm-perf-row { display: grid; grid-template-columns: 44% 1fr; gap: calc(var(--u) * 1.5); align-items: center; opacity: 0; transform: translateX(20px); transition: all .6s cubic-bezier(.2, .9, .2, 1); }
.lm-perf-row.on { opacity: 1; transform: none; }
.lm-perf-name b { display: block; font: 700 max(11.5px, calc(var(--u) * 1.4)) Inter, sans-serif; color: #eef9ff; }
.lm-perf-name span { font: 400 max(10px, calc(var(--u) * 1.08)) Inter, sans-serif; color: #9fb6d8; }
.lm-perf-bars > div { display: flex; align-items: center; gap: calc(var(--u) * .8); height: calc(var(--u) * 1.5); }
.lm-perf-bar { display: block; height: calc(var(--u) * .95); flex: 0 0 auto; max-width: 62%; transition: width 1.2s cubic-bezier(.2, .9, .2, 1); }
.lm-perf-bar--b { background: #4a5f96; }
.lm-perf-bar--a { background: #3fd8ff; box-shadow: 0 0 12px rgba(63, 216, 255, .6); }
.lm-perf-bars em { font: 600 max(10px, calc(var(--u) * 1.05)) Orbitron, Inter, sans-serif; font-style: normal; color: #cfe3ff; white-space: nowrap; }

/* Less work */
.lm-open { max-width: calc(var(--u) * 80); font: 400 max(11px, calc(var(--u) * 1.25))/1.4 Inter, sans-serif; color: #cfe3ff; text-align: center; opacity: 0; transition: opacity .8s; }
.lm-open b { font: 700 max(10px, calc(var(--u) * 1)) Orbitron, Inter, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #ffcf4a; margin-right: .6em; }
.lm-open.on { opacity: 1; }

/* Nurro */
.lm-guide { position: absolute; left: 1.6cqw; bottom: 1cqw; display: flex; align-items: flex-end; gap: 6px; pointer-events: none; z-index: 2; }
.lm-guide-pic { width: 6.6cqw; height: auto; filter: drop-shadow(0 6px 10px rgba(0, 0, 0, .5)); }
.lm-flyby { position: absolute; left: 1.6cqw; bottom: 1cqw; width: 4.6cqw; height: auto; z-index: 2; pointer-events: none; filter: drop-shadow(0 6px 10px rgba(0, 0, 0, .5)); animation: lm-flyby 1.7s cubic-bezier(.2, .8, .3, 1) both; }
@keyframes lm-flyby {
  0% { left: -8%; bottom: 14%; rotate: 10deg; }
  75% { left: 1.9cqw; bottom: 1.4cqw; rotate: 2deg; }
  100% { left: 1.6cqw; bottom: 1cqw; rotate: 0deg; }
}
@media (prefers-reduced-motion: reduce) { .lm-flyby { animation: none; } }
.lm-guide--wide .lm-guide-pic { width: 11cqw; }
.lm-guide--flip .lm-guide-pic { transform: scaleX(-1) rotate(16deg); width: 8.4cqw; margin-bottom: 1.4cqw; }
.lm-guide--flip .lm-bubble { margin-bottom: .4cqw; margin-left: -3.4cqw; border-radius: 14px; }
.lm-bubble {
  position: relative; margin-bottom: 3.2cqw; padding: .5em .9em .55em; border-radius: 14px 14px 14px 3px;
  background: rgba(10, 22, 58, .88); border: 1px solid rgba(140, 210, 255, .45); backdrop-filter: blur(8px);
  box-shadow: 0 0 24px rgba(60, 170, 255, .25); white-space: nowrap;
}
.lm-bubble-text { font: 700 max(11px, 1.15cqw)/1.4 Inter, sans-serif; color: #fff; }
.lm-nurro-enter-active { transition: opacity .4s 1.2s, transform .8s cubic-bezier(.2, 1.7, .4, 1) 1.2s; }
.lm-nurro-leave-active { transition: opacity .3s, transform .3s; }
.lm-nurro-enter-from { opacity: 0; transform: translate(-40px, 60px) scale(.5) rotate(-12deg); }
.lm-nurro-leave-to { opacity: 0; transform: translate(-30px, 20px); }

/* Controls */
.lm-hud {
  position: absolute; right: 2.2cqw; bottom: 1.5cqw; z-index: 4; display: flex; align-items: center; gap: 10px;
  opacity: 0; transition: opacity .6s;
}
.lm-hud.on, .lm-hud:focus-within { opacity: 1; }
.lm-count { font: 600 11px Orbitron, Inter, sans-serif; letter-spacing: .1em; color: #9fdcff; font-variant-numeric: tabular-nums; white-space: nowrap; }
.lm-cut { all: unset; box-sizing: border-box; cursor: pointer; padding: 5px 10px; border-radius: 999px; border: 1px solid rgba(255, 207, 74, .6); background: rgba(255, 207, 74, .1);
  font: 600 10.5px Orbitron, Inter, sans-serif; letter-spacing: .1em; text-transform: uppercase; color: #ffcf4a; white-space: nowrap; }
.lm-cut:hover { background: rgba(255, 207, 74, .22); }
.lm-cut:focus-visible { outline: 2px solid #ffcf4a; outline-offset: 2px; }
/* Round glass keys with icons, Pyr's cyan edge, a glow on hover. */
.lm-ikey { all: unset; box-sizing: border-box; cursor: pointer; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; flex: 0 0 auto;
  color: #cfefff; background: radial-gradient(circle at 35% 30%, rgba(126, 224, 255, .22), rgba(10, 26, 58, .75) 70%);
  border: 1px solid rgba(126, 224, 255, .55); box-shadow: 0 0 12px rgba(70, 190, 255, .25), inset 0 0 10px rgba(126, 224, 255, .12);
  transition: transform .15s, box-shadow .25s, color .2s; }
.lm-ikey svg { width: 15px; height: 15px; }
.lm-ikey path { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.lm-ikey path.filled { fill: currentColor; stroke: none; }
.lm-ikey:hover { color: #fff; transform: scale(1.08); box-shadow: 0 0 22px rgba(110, 215, 255, .7), inset 0 0 12px rgba(126, 224, 255, .25); }
.lm-ikey:active { transform: scale(.95); }
.lm-ikey:focus-visible { outline: 2px solid #7ecaff; outline-offset: 3px; }
.lm-ikey--big { width: 36px; height: 36px; color: #04172b; border-color: rgba(201, 246, 255, .9);
  background: linear-gradient(135deg, #c9f6ff 0%, #5fd4ff 50%, #3a8cff 100%); box-shadow: 0 0 18px rgba(95, 212, 255, .6); }
.lm-ikey--big:hover { color: #04172b; }
.lm-ikey--big svg { width: 16px; height: 16px; }
.lm-ikey--close { color: #ffb3cc; border-color: rgba(255, 140, 180, .5); }
.lm-dots { display: flex; gap: 4px; }
.lm-dot { all: unset; cursor: pointer; position: relative; width: 12px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, .2); overflow: hidden; }
.lm-dot.done { background: rgba(159, 220, 255, .7); }
.lm-dot.on { width: 26px; background: rgba(255, 255, 255, .45); }
.lm-dot i { position: absolute; inset: 0 auto 0 0; background: #ffcf4a; }

/* A tall screen (a phone held upright): the panel fills the screen, each
   slide becomes one column and scrolls, and Nurro steps aside. */
@media (max-aspect-ratio: 5/6) {
  .lm-stage { --u: 2.5cqw; width: 96vw; height: 94vh; height: 94dvh; }
  .lm-scene { inset: 0 0 58px; padding: calc(var(--u) * 3) calc(var(--u) * 2.4) calc(var(--u) * 2); }
  .lm-stack { justify-content: flex-start; }
  .lm-split { flex-direction: column; justify-content: flex-start; align-items: stretch; }
  .lm-title { font-size: 24cqw; }
  .lm-title--s { font-size: 15cqw; }
  .lm-trace { display: none; }
  .lm-cards, .lm-cards--3, .lm-cards--4, .lm-feat, .lm-rows-wrap, .lm-perf, .lm-infra, .lm-services, .lm-sec, .lm-prog, .lm-sim-top, .lm-tri, .lm-team, .lm-fun, .lm-acc-pics, .lm-acc-steps { grid-template-columns: 1fr; }
  .lm-team-art { height: calc(var(--u) * 46); justify-self: center; }
  .lm-tri-art { height: calc(var(--u) * 20); justify-self: center; }
  .lm-ways { grid-template-columns: 1fr; }
  .lm-faster-row, .lm-hl { grid-template-columns: 1fr 1fr; }
  .lm-wires, .lm-link { display: none; }
  .lm-feat-name { white-space: normal; }
  .lm-infra, .lm-feat { gap: calc(var(--u) * 1.2); }
  .lm-side { padding: calc(var(--u) * 2) 0 0; border-left: 0; border-top: 1px solid rgba(63, 216, 255, .4); }
  .lm-perf-copy { padding: 0 0 calc(var(--u) * 2); border-right: 0; border-bottom: 1px solid rgba(63, 216, 255, .4); }
  .lm-copy, .lm-duo-wrap { flex: 0 0 auto; }
  .lm-duo-wrap { align-items: flex-start; }
  .lm-topics li { flex-direction: column; gap: 0; }
  .lm-duo { gap: calc(var(--u) * 3); }
  .lm-duo-n { font-size: calc(var(--u) * 4.2); }
  .lm-sticker { white-space: normal; }
  .lm-guide, .lm-flyby { display: none; }
  .lm-hud { left: 10px; right: 10px; bottom: 12px; justify-content: center; flex-wrap: wrap; gap: 8px; opacity: 1; }
  .lm-dots { display: none; }
}

.lm-reduced *, .lm-reduced *::before { animation: none !important; transition: none !important; }
</style>

<style>
/* Pyr's Play button hides while the lab meeting show is up. */
body.nge-lab-show-on .nge-play-dock { display: none !important; }
</style>
