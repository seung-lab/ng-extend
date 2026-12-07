/**
 * The song of the holiday neurons (Ames 2026-12-07: "here is a new song for the
 * holiday neurons - turn it on ... when they go through the door"; "add this
 * music to the live link as well"): Microscopic Frost, her own track, plays on
 * the forest's share link once the forest is on screen, softly and round again.
 *
 * A browser may hold sound back until the visitor has pressed something; then it
 * starts at their first press or key. The note button on the forest's bar turns
 * it off and on, and the choice is kept on this computer. It is the page's own
 * small player, apart from Pyr Radio (which needs a signed-in player).
 */
import {ref} from 'vue';

const SRC = '/holidays/music/microscopic-frost.m4a';
const KEY = 'nge_forest_music_off';
export const forestMusicOn = ref((() => { try { return localStorage.getItem(KEY) !== '1'; } catch { return true; } })());
/** True once it is sounding. */
export const forestMusicPlaying = ref(false);

let audio: HTMLAudioElement | null = null;
let waiting = false;
function tryPlay() {
  if (!audio || !forestMusicOn.value) return;
  audio.play().then(() => { forestMusicPlaying.value = true; }).catch(() => {
    // held back until a press: the first one starts it
    if (waiting) return;
    waiting = true;
    const go = () => { waiting = false; window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true); tryPlay(); };
    window.addEventListener('pointerdown', go, true);
    window.addEventListener('keydown', go, true);
  });
}
/** The forest is on screen: the song begins. */
export function startForestMusic() {
  if (audio) return;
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
/** The note button. */
export function toggleForestMusic() {
  forestMusicOn.value = !forestMusicOn.value;
  try { localStorage.setItem(KEY, forestMusicOn.value ? '0' : '1'); } catch { /* for this visit */ }
  if (!audio) { if (forestMusicOn.value) startForestMusic(); return; }
  if (forestMusicOn.value) tryPlay(); else audio.pause();
}
