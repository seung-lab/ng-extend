/**
 * The song of the holiday neurons (Ames 2026-12-07: "here is a new song for the
 * holiday neurons - turn it on ... when they go through the door"; "add this
 * music to the live link as well"): Microscopic Frost, her own track, plays on
 * the forest's share link as it loads, softly and round again.
 *
 * A browser may hold sound back until the visitor has pressed something; then it
 * starts at their first press or key. The note button on the forest's bar turns
 * it off and on, and the choice is kept on this computer. It is the page's own
 * small player, apart from Pyr Radio (which needs a signed-in player).
 */
import {ref} from 'vue';

const SRC = '/holidays/music/microscopic-frost.m4a';
const KEY = 'nge_forest_music_off';
let enabled = (() => { try { return localStorage.getItem(KEY) !== '1'; } catch { return true; } })();
/** True once it is sounding. */
export const forestMusicPlaying = ref(false);
export const forestMusicWaiting = ref(false);

let audio: HTMLAudioElement | null = null;
const gestures = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'];
function waitForGesture(wait: boolean) {
  if (forestMusicWaiting.value === wait) return;
  forestMusicWaiting.value = wait;
  for (const type of gestures) {
    if (wait) window.addEventListener(type, resume, true);
    else window.removeEventListener(type, resume, true);
  }
}
function resume(event: Event) {
  // Let the note handle its own click. Starting in capture would make the
  // same tap pause the song and save a mute preference.
  if (event.target instanceof Element && event.target.closest('[data-holiday-music]')) return;
  if (event instanceof PointerEvent && event.type === 'pointerdown' && event.pointerType !== 'mouse') return;
  if (event instanceof KeyboardEvent && (event.repeat || event.key === 'Escape')) return;
  tryPlay();
}
function tryPlay() {
  if (!audio || !enabled || !audio.paused) return;
  waitForGesture(false);
  audio.play().catch(error => {
    if (enabled && audio?.paused && error.name === 'NotAllowedError') waitForGesture(true);
  });
}
/** Called at most once per player, even if the curtain lifts later. */
export function startForestMusic() {
  if (audio || !enabled) return;
  try {
    audio = new Audio(SRC);
    audio.loop = true;
    audio.volume = 0.45;
    audio.preload = 'auto';
    audio.addEventListener('pause', () => { forestMusicPlaying.value = false; });
    audio.addEventListener('playing', () => { forestMusicPlaying.value = true; });
    tryPlay();
  } catch { /* the forest is silent */ }
}
/** Has the visitor switched the song off? */
export function forestMusicOff(): boolean { return !enabled; }
/** The song drops low while something else sounds (Santa's bells), then comes back. */
let duckTimer: ReturnType<typeof setInterval> | null = null;
export function duckForestMusic(on: boolean) {
  if (!audio) return;
  if (duckTimer) clearInterval(duckTimer);
  const to = on ? 0.05 : 0.45;
  duckTimer = setInterval(() => {
    if (!audio) return;
    const left = to - audio.volume;
    audio.volume = Math.abs(left) < 0.03 ? to : Math.min(1, Math.max(0, audio.volume + Math.sign(left) * 0.03));
    if (audio.volume === to || Math.abs(to - audio.volume) < 0.001) { clearInterval(duckTimer!); duckTimer = null; }
  }, 60);
}
/** The note button. */
export function toggleForestMusic() {
  enabled = !audio || audio.paused;
  try { localStorage.setItem(KEY, enabled ? '0' : '1'); } catch { /* for this visit */ }
  if (!audio) { startForestMusic(); return; }
  if (enabled) tryPlay();
  else {
    waitForGesture(false);
    audio.pause();
  }
}
