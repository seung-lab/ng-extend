/**
 * The 3D view's slow spin (imm_radio, reports 651 and 653; Ames wants both):
 * - on page load the 3D view turns slowly around the screen's up line,
 *   through the middle of the view, until the player's first touch in the
 *   viewer (a press, a wheel turn, a key, a tap). Then it stops for good for
 *   this page load. It follows the "Turn cells slowly" setting (autoTurn), and
 *   calm screen or reduced motion leave it still.
 * - a spin button in the 3D view's top right corner starts and stops the same
 *   turn at any time. Holding the mouse down in the 3D view pauses it, so a
 *   drag by hand does not fight it.
 * Either way only the turn changes, never the zoom or the place in the cell,
 * and it stops as soon as an edit starts (the merge or cut bar opens, or an
 * edit is saved).
 *
 * It costs nothing while the 3D view is hidden: no turn, so no redraw, and the
 * loop only checks twice a second until the view is back.
 */
import { setNge3dControlsDecorator } from 'neuroglancer/nge_panel_controls';
import { useUserPreferencesStore } from '../store';
import { isCalm } from './calm';

/** One full turn in this many seconds (a gentle 30 to 40). */
const TURN_SECONDS = 36;
/** Someone else (the Starship tour, photo mode, the retina show) turned the
 *  view this recently: they have it, this spin stays out of the way. */
const OTHERS_MS = 300;

type Mode = 'load' | 'button';
let mode: Mode | null = null;
let raf = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let last = 0;
let pressed = false;
/** The player touched the viewer before the load spin began: it never does. */
let touchedEarly = false;
/** The last time this spin turned the view (to tell its turns from others'). */
let ownTurnAt = -1;
const buttons = new Set<HTMLButtonElement>();

const viewerNow = (): any => (window as any).viewer;

function shownPanel(): HTMLElement | null {
  for (const p of viewerNow()?.display?.panels ?? []) {
    const el = p?.element as HTMLElement | undefined;
    if (el?.classList?.contains('nge-3d-panel') && el.isConnected && el.offsetWidth > 0 && el.offsetHeight > 0) return el;
  }
  return null;
}

function reduced(): boolean {
  return isCalm() || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function autoTurnOn(): boolean {
  // not on phones: the turning cell renders poorly there (as the Starship's turn)
  if (window.matchMedia?.('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) < 820) return false;
  try { return useUserPreferencesStore().prefs.autoTurn !== false; } catch { return true; }
}

function paintButtons() {
  const on = mode !== null;
  buttons.forEach(b => {
    if (!b.isConnected) { buttons.delete(b); return; }
    b.classList.toggle('nge-spin-btn--on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function schedule() {
  if (raf || timer) return;
  if (document.hidden || !shownPanel()) {
    // nothing to draw into: look again in a moment, without a frame loop
    timer = setTimeout(() => { timer = null; last = 0; schedule(); }, 500);
    return;
  }
  raf = requestAnimationFrame(step);
}

function step(now: number) {
  raf = 0;
  if (!mode) return;
  if (document.body.classList.contains('nge-tool-bar-open')) { stopViewSpin(); return; }
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
  last = now;
  const othersAt = (window as any).__ngeAutoTurnAt || -1e9;
  const othersTurning = othersAt !== ownTurnAt && performance.now() - othersAt < OTHERS_MS;
  const photo = document.body.classList.contains('nge-photo-mode');
  if ((othersTurning || photo) && mode === 'load') { stopViewSpin(); return; }
  const v = viewerNow();
  if (dt > 0 && v && !othersTurning && !photo && !pressed) {
    try {
      v.perspectiveNavigationState.pose.rotateRelative(Float32Array.from([0, 1, 0]), 2 * Math.PI / TURN_SECONDS * dt);
      // the turn alone is not saved again (view_autosave.ts, url_hash_binding.ts)
      ownTurnAt = performance.now();
      (window as any).__ngeAutoTurnAt = ownTurnAt;
    } catch { /* no view yet */ }
  }
  schedule();
}

function begin(m: Mode) {
  mode = m;
  last = 0;
  pressed = false;
  paintButtons();
  schedule();
}

export function stopViewSpin() {
  mode = null;
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  if (timer) { clearTimeout(timer); timer = null; }
  paintButtons();
}

export function viewSpinning(): boolean { return mode !== null; }

/** The spin button's own action: start it, or stop it if it is going. */
export function toggleViewSpin() {
  if (mode) stopViewSpin(); else begin('button');
}

/* ── the player's hands ── */
const inViewer = (t: EventTarget | null) =>
  !!(t as HTMLElement | null)?.closest?.('.neuroglancer-panel, .nge-3d-panel, #neuroglancer-container canvas');
const onSpinButton = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('.nge-spin-btn');
const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

function onPress(e: Event) {
  if (!mode && inViewer(e.target) && !onSpinButton(e.target)) touchedEarly = true;
  if (!mode || onSpinButton(e.target) || !inViewer(e.target)) return;
  if (mode === 'load') { stopViewSpin(); return; }
  // the button's spin waits while the mouse is held, so a drag is not fought
  if (e.type === 'pointerdown' || e.type === 'touchstart') pressed = true;
}
function onRelease() { pressed = false; }
function onWheel(e: Event) {
  if (inViewer(e.target)) touchedEarly = true;
  if (mode === 'load' && inViewer(e.target)) stopViewSpin();
}
function onKey(e: KeyboardEvent) {
  if (mode !== 'load' || typing(e.target) || onSpinButton(e.target)) return;
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
  stopViewSpin();
}

/* ── the button in the 3D view's corner ── */
const ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4h-4"/></svg>';

function addButton(controls: HTMLElement) {
  if (controls.querySelector('.nge-spin-btn')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'nge-spin-btn';
  b.title = 'Spin the neuron';
  b.setAttribute('aria-label', 'Spin the neuron');
  b.innerHTML = ICON;
  // presses on it must not reach the 3D view under it
  for (const t of ['mousedown', 'pointerdown', 'dblclick', 'wheel']) b.addEventListener(t, e => e.stopPropagation());
  b.addEventListener('click', e => { e.stopPropagation(); toggleViewSpin(); b.blur(); });
  controls.insertBefore(b, controls.firstChild);
  buttons.add(b);
  paintButtons();
}

/** Called once at start up, after the view is read from the address. */
export function startViewSpin() {
  window.addEventListener('pointerdown', onPress, true);
  window.addEventListener('touchstart', onPress, { capture: true, passive: true });
  window.addEventListener('pointerup', onRelease, true);
  window.addEventListener('pointercancel', onRelease, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: true });
  window.addEventListener('keydown', onKey, true);
  // an edit stops it, whichever way it started
  window.addEventListener('nge:edit-logged', () => { if (mode) stopViewSpin(); });
  setNge3dControlsDecorator(addButton);
  // The load spin: a moment after the view is up, so the settings are read.
  setTimeout(() => {
    if (mode || touchedEarly || reduced() || !autoTurnOn()) return;
    if (document.body.classList.contains('nge-tool-bar-open')) return;
    begin('load');
  }, 800);
}
