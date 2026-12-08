/**
 * Cilia Quest 2, the run (Ames 2026-12-02: "make it more fun to go through
 * the model's points and then to annotate the cilia", after GTrakimas said
 * the fun of the hunt was gone). Pyr flies the player to each point, flips
 * through the slices around it, plays a note for each answer, then goes to
 * the basal body with the line tool ready and measures the cilium as it is
 * drawn. Nothing here changes what is submitted.
 */
import { reactive } from 'vue';

const SOUND = 'nge-quest-sound', AUTO = 'nge-quest-autopilot';
const pref = (k: string) => { try { return localStorage.getItem(k) !== '0'; } catch { return true; } };
/** The player's two switches. */
export const flight = reactive({ sound: pref(SOUND), auto: pref(AUTO), quiet: !!(window as any).__ngeGameQuiet });
// The game's own sound control (the radio, bottom right) rules: with it off
// or at zero, the quest is silent too (Ames 2026-12-02: "no sound if I have
// the game muted").
window.addEventListener('nge-game-quiet', e => { flight.quiet = !!(e as CustomEvent).detail; });
export function setFlight(k: 'sound' | 'auto', on: boolean) {
  flight[k] = on;
  try { localStorage.setItem(k === 'sound' ? SOUND : AUTO, on ? '1' : '0'); } catch { /* a private window */ }
  if (k === 'auto' && !on) stopFlight();
}

const viewer = (): any => (window as any)['viewer'];
const calm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// ── Sound: a few soft notes, made here, no files ────────────────────────────
let ctx: AudioContext | null = null;
function tone(freq: number, after = 0, dur = 0.4, vol = 0.1, type: OscillatorType = 'sine') {
  if (!flight.sound || flight.quiet) return;
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    ctx = ctx ?? new Ctx();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + after, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.05);
  } catch { /* no sound */ }
}
/** One answer. Every answer is a find, so none of them sounds like a mistake. */
export function answerNote(v: string) {
  if (v === 'bb') { tone(523.25); tone(783.99, 0.07); }
  else if (v === 'dc') { tone(440); tone(659.25, 0.07); }
  else if (v === 'no') { tone(392, 0, 0.3, 0.09, 'triangle'); tone(587.33, 0.08, 0.35, 0.09, 'triangle'); }
  else if (v === 'unsure') tone(349.23, 0, 0.5, 0.08);
  else tone(293.66, 0, 0.2, 0.05);
}
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
/** The cilium's nth point: each one a step higher. */
export function stepNote(n: number) { tone(SCALE[Math.min(SCALE.length - 1, Math.max(0, n - 1))], 0, 0.3, 0.08, 'triangle'); }
/** The cilium is finished. */
export function finishNotes() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.9, 0.09)); tone(2093, 0.36, 1.1, 0.03, 'triangle'); }

// ── The camera ──────────────────────────────────────────────────────────────
let run = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Whatever Pyr is doing with the camera stops, where it is. */
export function stopFlight() { run++; clearTimeout(timer); }
const center = (p: number[]) => p.map(v => Math.floor(v) + 0.5);
/** Glide to a point, then call back. */
export function flyTo(p: number[], then?: () => void) {
  stopFlight();
  const id = run, nav = viewer()?.navigationState?.position;
  if (!nav) return;
  const to = center(p), from = Array.from(nav.value as ArrayLike<number>);
  if (calm() || from.length !== 3 || from.some(v => !Number.isFinite(v))) { nav.value = Float32Array.from(to); then?.(); return; }
  const t0 = performance.now(), D = 900;
  // A timer, not animation frames: those never come while the view is hidden.
  const step = () => {
    if (id !== run) return;
    const k = Math.min(1, (performance.now() - t0) / D), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    nav.value = Float32Array.from(to.map((v, i) => from[i] + (v - from[i]) * e));
    if (k < 1) timer = setTimeout(step, 16); else then?.();
  };
  step();
}
/** Flip through the slices around a point, there and back twice, and end on it. */
export function flipbook(p: number[], span = 4) {
  if (calm()) return;
  clearTimeout(timer);
  const id = run, nav = viewer()?.navigationState?.position;
  if (!nav) return;
  const c = center(p), loop = 4 * span;
  let n = 0, waited = 0;
  // A slice that has not loaded yet draws blurry, then sharp: flipped at this
  // pace a new cell flashed (Ames 2026-12-08: "There's flashing when this
  // loads for the first time"). Each step waits for the picture, a short while.
  // The test covers the 3D view too, which can take long: 3 seconds in all.
  const loaded = () => { try { return viewer()?.display?.isReady?.() !== false; } catch { return true; } };
  const tick = () => {
    if (id !== run) return;
    if (!loaded() && waited < 3000) { waited += 80; timer = setTimeout(tick, 80); return; }
    n++;
    const ph = n % loop, off = ph <= span ? ph : ph <= 3 * span ? 2 * span - ph : ph - loop;
    nav.value = Float32Array.from([c[0], c[1], c[2] + off]);
    if (n < 2 * loop) timer = setTimeout(tick, 130);
  };
  timer = setTimeout(tick, 500);
}
// The player's own hand on the view always wins.
let watching = false;
export function watchHands() {
  if (watching) return;
  watching = true;
  const inView = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('.neuroglancer-rendered-data-panel, .neuroglancer-panel');
  document.addEventListener('pointerdown', e => { if (inView(e)) stopFlight(); }, true);
  document.addEventListener('wheel', e => { if (inView(e)) stopFlight(); }, { capture: true, passive: true });
}

// ── Layers ──────────────────────────────────────────────────────────────────
const KINDS = { centerline: /cent(er|re)line/i, basal: /basal/i, daughter: /^(?!.*predict).*centriole/i, predicted: /predict/i };
type Kind = keyof typeof KINDS;
function managed(kind: Kind): any {
  const layers: any[] = viewer()?.layerManager?.managedLayers ?? [];
  return layers.find(ml => !ml.archived && KINDS[kind].test(ml.name) && ml.layer?.localAnnotations);
}
export const hasLayer = (kind: Kind) => !!managed(kind);
/** Make a layer the one Ctrl + click draws in. */
export function readyLayer(kind: 'centerline' | 'basal' | 'daughter'): boolean {
  const ml = managed(kind), v = viewer();
  if (!ml || !v) return false;
  try {
    if (v.selectedLayer.layer !== ml) v.selectedLayer.layer = ml;
    if (!ml.layer.tool?.value) ml.layer.tool?.restoreState?.(kind === 'centerline' ? 'annotatePolyline' : 'annotatePoint');
  } catch { /* the layer stays as it was */ }
  return true;
}
function each(src: any): any[] { const out: any[] = []; try { for (const a of src) out.push(a); } catch { /* none */ } return out; }
/** Where the basal body is marked, if it is. */
export function basalPoint(): number[] | null {
  const a = each(managed('basal')?.layer?.localAnnotations).find(x => x?.point?.length === 3);
  return a ? Array.from(a.point as ArrayLike<number>) : null;
}
export interface CiliumNow { there: boolean; drawing: boolean; points: number; um: number; lines: number }
/** The cilium as drawn so far: the line in hand, else the longest finished one. */
export function ciliumNow(): CiliumNow {
  const ml = managed('centerline');
  const none = { there: !!ml, drawing: false, points: 0, um: 0, lines: 0 };
  if (!ml) return none;
  const scales: ArrayLike<number> = viewer()?.coordinateSpace?.value?.scales ?? [];
  const um = (pts: ArrayLike<number>[]) => {
    let d = 0;
    for (let i = 1; i < pts.length; i++) d += Math.hypot(...[0, 1, 2].map(k => (pts[i][k] - pts[i - 1][k]) * (Number(scales[k]) || 0) * 1e6));
    return d;
  };
  let inHand: string | undefined;
  try { inHand = ml.layer.tool?.value?.inProgressAnnotation?.value?.reference?.id; } catch { /* no line in hand */ }
  let best = none;
  for (const a of each(ml.layer.localAnnotations)) {
    const all: ArrayLike<number>[] | null = Array.isArray(a?.points) ? a.points : a?.pointA && a?.pointB ? [a.pointA, a.pointB] : null;
    if (!all) continue;
    // The last point of a line in hand only follows the mouse.
    if (inHand !== undefined && a.id === inHand) return { there: true, drawing: true, points: all.length - 1, um: um(all.slice(0, -1)), lines: best.lines };
    const one = { there: true, drawing: false, points: all.length, um: um(all), lines: best.lines + 1 };
    best = one.um >= best.um ? one : { ...best, lines: one.lines };
  }
  return best;
}
/** The finished cilium lights up three times: an antenna switched on. */
export function pulse() {
  const color = managed('centerline')?.layer?.annotationDisplayState?.color;
  if (!color || calm()) return;
  let base: Float32Array;
  try { base = Float32Array.from(color.value as ArrayLike<number>); } catch { return; }
  const t0 = performance.now(), D = 1500;
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / D), glow = k < 1 ? Math.pow(Math.sin(k * Math.PI * 3), 2) : 0;
    try { color.value = Float32Array.from(base, v => v + (1 - v) * glow); } catch { return; }
    if (k < 1) setTimeout(step, 30);
  };
  step();
}
