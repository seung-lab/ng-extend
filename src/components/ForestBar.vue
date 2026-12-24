<script setup lang="ts">
/**
 * The advent forest's share link (util/forest.ts): a row of days along the
 * bottom of the screen. A day that has come glides to its cell; a day still
 * to come is dim. "The whole forest" pulls back to all of it (Ames 2026-12-06:
 * "open to reveal the cell and from there open the magical forest").
 *
 * No popup: it is part of the page, like the Cell scan card, and takes no turn
 * in the popup queue. It arrives after the forest itself.
 */
import { computed, ref, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { ensureIntroStyle, introFrameSvg } from '../util/intro_tour';
import { FOREST_FIRST, FOREST_LAST, forestAll, forestCells, forestFocus, forestNotYet, forestToday } from '../util/forest';
import { forestFly, forestIsWhole, forestLightsOn, toggleForestLights } from '../util/neuron_lights';
import { forestMusicPlaying as forestMusicOn, forestMusicWaiting, toggleForestMusic } from '../util/forest_music';
import ForestPresents from './ForestPresents.vue';

const arrived = ref(false);
const embedded = location.pathname === '/forest-embed';
/** Folded to its title alone (Ames 2026-12-06: "how much screen space it will take up ... a way to collapse to just
 *  title"): the player's own choice once made, kept on this computer; until then, folded on a short screen (a laptop). */
const KEY = embedded ? 'nge_forest_embed_folded' : 'nge_forest_bar_folded';
const folded = ref((() => {
  try { const v = localStorage.getItem(KEY); if (v !== null) return v === '1'; } catch { /* as the screen says */ }
  return !embedded && window.innerHeight < 800;
})());
function fold() {
  folded.value = !folded.value;
  try { localStorage.setItem(KEY, folded.value ? '1' : '0'); } catch { /* for this visit */ }
}
const days = computed(() => {
  const out: { day: number; cell: (typeof forestCells.value)[number] | null }[] = [];
  for (let d = FOREST_FIRST; d <= FOREST_LAST; d++) out.push({ day: d, cell: forestCells.value.find(c => c.day === d) ?? null });
  return out;
});
const title = computed(() => forestFocus.value ? `December ${forestFocus.value.day}: ${forestFocus.value.name}` : 'The Magical Neuron Forest');
const sub = computed(() => {
  if (forestNotYet.value && !forestFocus.value) {
    return forestNotYet.value > forestToday()
      ? `The cell for December ${forestNotYet.value} has not arrived yet. Come back that day.`
      : `The cell for December ${forestNotYet.value} is still on its way. Check back soon.`;   // report 722
  }
  const n = forestCells.value.length;
  // One cell: its type and species are on the Cell scan card, top right (Ames 2026-12-07: "we don't need this").
  if (forestFocus.value) return '';
  // every day's cell is there (Ames 2026-12-08: "no 'so far' here")
  if (forestCells.value.some(c => c.day >= FOREST_LAST)) return `${n} decorated cells, each at its true size.`;
  return `${n} decorated ${n === 1 ? 'cell' : 'cells'} so far, each at its true size. A new one arrives every day in December.`;
});
/** The link to what is on screen, the day's cell or the whole forest, with this row of days (Ames 2026-12-07:
 *  "how do I share link? ... to this view with the advent UI"). It opens for anyone, with no account. */
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;
async function copyLink() {
  // By way of the share page (static/advent.html), which gives the link its own picture and title where it is pasted.
  const url = `${location.origin}/advent.html${forestFocus.value ? `?day=${forestFocus.value.day}` : ''}`;
  try { await navigator.clipboard.writeText(url); }
  catch {
    const t = document.createElement('textarea'); t.value = url; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* shown in the address bar all the same */ } t.remove();
  }
  copied.value = true;
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { copied.value = false; }, 2200);
}
let timer: ReturnType<typeof setTimeout> | null = null;
/** The Starship intro's box (Ames 2026-12-07: "make that box have the cool circuit border like rocketship intro"):
 *  its glass plate and the circuit frame that draws itself in, drawn again whenever the bar changes size. */
const plateEl = ref<HTMLElement | null>(null);
const frameEl = ref<HTMLElement | null>(null);
let obs: ResizeObserver | null = null;
let fw = 0, fh = 0;
function drawFrame() {
  const c = plateEl.value, host = frameEl.value;
  if (!c || !host) return;
  const w = c.offsetWidth, h = c.offsetHeight;
  if (!w || !h || (w === fw && h === fh)) return;
  fw = w; fh = h;
  host.innerHTML = introFrameSvg(w, h, Math.round(14 * Math.max(1, (parseFloat(getComputedStyle(c).fontSize) || 12) / 12)));
}
watch(plateEl, async el => {
  obs?.disconnect(); obs = null; fw = fh = 0;
  if (!el) return;
  await nextTick(); drawFrame();
  try { obs = new ResizeObserver(drawFrame); obs.observe(el); } catch { /* drawn once */ }
});
const arrive = () => { timer = setTimeout(() => { arrived.value = true; }, 900); };
onMounted(() => {
  ensureIntroStyle();
  if (document.body.classList.contains('nge-tree-ready')) arrive();
  else document.addEventListener('nge:tree-ready', arrive, { once: true });
});
onBeforeUnmount(() => { obs?.disconnect(); if (timer) clearTimeout(timer); document.removeEventListener('nge:tree-ready', arrive); });
</script>

<template>
  <teleport to="body">
    <nav v-if="arrived && forestAll.length" class="ng-extend nge-forest-bar" :class="{ 'nge-forest-bar--folded': folded, 'nge-forest-embed': embedded }" aria-label="The forest, day by day">
     <!-- presents under the tree on Christmas Day (Ames 2026-12-24) -->
     <forest-presents />
     <div ref="plateEl" class="nge-forest-plate nge-intro--in">
      <span class="nge-intro-plate-bg"></span><span ref="frameEl" class="nge-frame-host"></span><span class="nge-intro-scan"></span>
      <div class="nge-forest-head">
        <div class="nge-forest-title">{{ title }}</div>
        <!-- the forest's song on and off (Ames 2026-12-07) -->
        <button type="button" data-holiday-music class="nge-forest-fold nge-forest-music" :class="{ 'nge-forest-music--off': !forestMusicOn && !forestMusicWaiting }" :aria-pressed="forestMusicOn"
                :title="forestMusicOn ? 'Pause Microscopic Frost' : 'Play Microscopic Frost'" :aria-label="forestMusicOn ? 'Pause music' : 'Play music'" @click="toggleForestMusic">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 12.2V3.4l7-1.6v8.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /><circle cx="4.2" cy="12.2" r="1.9" fill="currentColor" /><circle cx="11.2" cy="10.4" r="1.9" fill="currentColor" /></svg>
        </button>
        <!-- the cells' lights off and on, to see them plain (toknow, report 715) -->
        <button type="button" class="nge-forest-fold nge-forest-music nge-forest-lights" :class="{ 'nge-forest-music--off': !forestLightsOn }" :aria-pressed="forestLightsOn"
                :title="forestLightsOn ? 'Lights off: see the cells plain' : 'Lights on'" :aria-label="forestLightsOn ? 'Turn the lights off' : 'Turn the lights on'" @click="toggleForestLights">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.6a4.2 4.2 0 0 0-2.4 7.6c.5.4.8.9.8 1.5v.6h3.2v-.6c0-.6.3-1.1.8-1.5A4.2 4.2 0 0 0 8 1.6Z" :fill="forestLightsOn ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" /><path d="M6.3 13.2h3.4M6.8 14.8h2.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
        </button>
        <button type="button" class="nge-forest-share" :title="forestFocus ? `Copy a link to December ${forestFocus.day}. Anyone can open it, with no account` : 'Copy a link to the forest. Anyone can open it, with no account'" @click="copyLink">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6.6 9.4a3 3 0 0 0 4.2 0l2.3-2.3a3 3 0 0 0-4.2-4.2l-.9.9M9.4 6.6a3 3 0 0 0-4.2 0L2.9 8.9a3 3 0 0 0 4.2 4.2l.9-.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
          {{ copied ? 'Link copied' : 'Copy link' }}
        </button>
        <button type="button" class="nge-forest-fold" :aria-expanded="!folded" :title="folded ? 'Show the days' : 'Fold this away'" :aria-label="folded ? 'Show the days' : 'Fold this away'" @click="fold">
          <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
      </div>
      <template v-if="!folded">
        <div v-if="sub" class="nge-forest-sub">{{ sub }}</div>
        <div v-else class="nge-forest-gap"></div>
        <div class="nge-forest-days">
          <button class="nge-forest-all" type="button" :class="{ 'nge-forest-on': !forestFocus }" @click="forestFly(null)">
            {{ forestFocus ? 'Open the magical forest' : 'The whole forest' }}
          </button>
          <button v-for="d in days" :key="d.day" type="button" class="nge-forest-day"
                  :class="{ 'nge-forest-on': forestFocus?.day === d.day, 'nge-forest-later': !d.cell }"
                  :disabled="!d.cell" :title="d.cell ? `December ${d.day}: ${d.cell.name}` : `December ${d.day}: not yet`"
                  :aria-label="d.cell ? `December ${d.day}: ${d.cell.name}` : `December ${d.day}: not yet`"
                  @click="d.cell && forestFly(d.cell, forestIsWhole())">{{ d.day }}</button>
        </div>
      </template>
     </div>
    </nav>
  </teleport>
</template>

<style>
/* Bottom middle, above the page and below every popup. Sizes in em, the em
   following the window's width, as the Cell scan card (a giant screen). */
/* on a phone it stands on the row of tabs along the bottom, not under it (Ames 2026-12-08) */
body.nge-mobile .nge-forest-bar { bottom: calc(66px + env(safe-area-inset-bottom, 0px)); }
.nge-forest-bar { position: fixed; left: 50%; bottom: max(14px, 0.9vw); transform: translateX(-50%); z-index: 900; box-sizing: border-box;
  width: max-content; max-width: min(64em, calc(100vw - 24px)); text-align: center;
  font: clamp(12px, 0.68vw, 56px)/1.35 'Inter', 'Roboto', sans-serif; color: #e6f3ff; }
/* the Starship intro's plate: glass, and a circuit frame that draws itself in */
.nge-forest-plate { position: relative; isolation: isolate; box-sizing: border-box; padding: 1.1em 1.7em 1.2em; }
@keyframes nge-forest-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }
/* the title and its fold button on one line; folded, the bar is that line alone */
.nge-forest-head { display: flex; align-items: center; justify-content: center; gap: 0.8em; }
.nge-forest-bar .nge-forest-fold { min-width: 0; width: 2em; height: 2em; padding: 0; display: inline-flex; align-items: center; justify-content: center; color: #9fd0ff; background: rgba(126, 202, 255, 0.1); }
.nge-forest-fold svg { transition: transform 0.25s; }
.nge-forest-bar .nge-forest-share { display: inline-flex; align-items: center; gap: 0.45em; height: 2em; padding: 0 0.85em; font-size: 0.85em; color: #9fd0ff; background: rgba(126, 202, 255, 0.1); white-space: nowrap; }
.nge-forest-gap { height: 0.7em; }
.nge-forest-bar .nge-forest-music { color: #bfe6ff; margin-right: -0.4em; }
.nge-forest-bar .nge-forest-music--off { color: rgba(159, 208, 255, 0.45); }
.nge-forest-bar .nge-forest-lights:not(.nge-forest-music--off) { color: #ffd76a; }
/* Only the fold arrow turns over; the music note shares its button style and
   was flipping with it, as the later rule won (synapse123, report 720). */
.nge-forest-bar--folded .nge-forest-fold:not(.nge-forest-music) svg { transform: rotate(180deg); }
.nge-forest-bar--folded .nge-forest-plate { padding: 0.55em 0.8em 0.55em 1.5em; }
/* folded to its title, the bar is too small for the circuit: its lines ran through the words and buttons (Ames 2026-12-07: "overlapping too much on small screen"). A plain glass pill with a thin lit rim. */
.nge-forest-bar--folded .nge-frame-host, .nge-forest-bar--folded .nge-intro-scan { display: none; }
.nge-forest-bar--folded .nge-intro-plate-bg { clip-path: none; border-radius: 999px; box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.5), inset 0 0 1.6em rgba(80, 180, 255, 0.12), 0 0 1.4em rgba(60, 140, 255, 0.22); }
/* a slim bar where the screen is short (a laptop): smaller days, on one line that scrolls sideways */
@media (max-height: 860px) {
  .nge-forest-plate { padding: 0.8em 1.3em 0.9em; }
  .nge-forest-bar--folded .nge-forest-plate { padding: 0.6em 1em 0.6em 1.4em; }
  .nge-forest-bar .nge-forest-sub, .nge-forest-bar .nge-forest-gap { display: none; }
  .nge-forest-head { margin-bottom: 0.5em; }
  .nge-forest-bar--folded .nge-forest-head { margin-bottom: 0; }
  /* the days stay whole and in rows, only smaller: one sliding line squashed them behind a scrollbar (report 716's picture; Ames 2026-12-07: "that bottom bar is NO GOOD") */
  .nge-forest-bar .nge-forest-days { gap: 0.3em; }
  .nge-forest-bar .nge-forest-days button { min-width: 2.2em; height: 2.2em; font-size: 0.86em; }
  .nge-forest-bar { max-width: min(64em, calc(100vw - 24px)); }
}
.nge-forest-title { font: 700 1.15em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.16em; text-transform: uppercase; color: #fff; text-shadow: 0 0 1em rgba(126, 210, 255, 0.65); }
.nge-forest-sub { margin: 0.25em 0 0.75em; color: #cfe0ff; }
.nge-forest-days { display: flex; flex-wrap: wrap; gap: 0.4em; justify-content: center; align-items: center; }
.nge-forest-bar button { font: 700 0.95em 'Inter', sans-serif; color: #e6f3ff; cursor: pointer; border: 0; min-width: 2.3em; height: 2.3em; padding: 0 0.5em; border-radius: 999px;
  background: rgba(126, 202, 255, 0.12); box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.45); transition: background 0.2s, box-shadow 0.2s, transform 0.2s, color 0.2s; }
.nge-forest-bar button:hover:not(:disabled) { background: rgba(126, 202, 255, 0.28); transform: translateY(-1px); color: #fff; }
.nge-forest-bar button.nge-forest-all { padding: 0 1.1em; margin-right: 0.5em; color: #dff3ff; background: radial-gradient(120% 140% at 50% 120%, rgba(90, 190, 255, 0.34), rgba(14, 22, 50, 0.85) 75%);
  box-shadow: inset 0 0 0 1px rgba(140, 215, 255, 0.7), 0 0 1.2em rgba(80, 170, 255, 0.28); }
.nge-forest-bar button.nge-forest-on { color: #04101f; background: linear-gradient(180deg, #c9f1ff, #6fc8ff); box-shadow: 0 0 1.1em rgba(110, 200, 255, 0.75); }
/* hover keeps each button's own look and only lifts its light: the plain hover swapped the lit button's fill for a dim one (Ames 2026-12-07: "hover state here is jarring") */
.nge-forest-bar button.nge-forest-all:hover:not(:disabled) { color: #fff; background: radial-gradient(120% 140% at 50% 120%, rgba(110, 205, 255, 0.46), rgba(14, 22, 50, 0.85) 75%); box-shadow: inset 0 0 0 1px rgba(170, 228, 255, 0.9), 0 0 1.4em rgba(90, 180, 255, 0.4); transform: none; }
.nge-forest-bar button.nge-forest-on:hover:not(:disabled) { color: #04101f; background: linear-gradient(180deg, #dcf6ff, #86d2ff); box-shadow: 0 0 1.3em rgba(120, 205, 255, 0.85); transform: none; }
.nge-forest-bar button.nge-forest-later { cursor: default; opacity: 0.32; box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.25); background: transparent; }
/* The forest's credit moves up out of the bar's way on a narrow window; the spin button too. */
body.nge-forest-view .nge-tree-credit { bottom: auto; top: 60px; }
@media (max-width: 760px) {
  .nge-forest-plate { padding: 0.8em 0.9em 0.9em; }
  .nge-forest-days { flex-wrap: nowrap; overflow-x: auto; justify-content: flex-start; padding-bottom: 2px; }
  .nge-forest-bar button { flex: 0 0 auto; }
  body.nge-forest-view .neuroglancer-data-panel-layout-controls { bottom: auto !important; top: 96px !important; }
}
@media (prefers-reduced-motion: reduce) { .nge-forest-plate { animation: none; } }
/* The homepage iframe has less room than the full Pyr window. */
.nge-forest-bar.nge-forest-embed { font-size: 16px; max-width: min(56rem, calc(100vw - 24px)); }
.nge-forest-embed .nge-forest-head { flex-wrap: wrap; gap: 8px; }
.nge-forest-embed .nge-forest-title { font-size: 16px; letter-spacing: .06em; }
.nge-forest-embed .nge-forest-share, .nge-forest-embed .nge-forest-days button { font-size: 16px; }
.nge-forest-embed .nge-forest-music { margin-right: 0; }
.nge-forest-embed .nge-forest-days button.nge-forest-later { opacity: .72; }
@media (max-width: 1050px) {
  .nge-forest-embed .nge-forest-days { flex-wrap: nowrap; justify-content: flex-start; overflow-x: auto; padding: 3px 2px 8px; }
  .nge-forest-embed .nge-forest-days button { flex: none; }
  .nge-forest-embed .nge-forest-title { width: 100%; }
  .nge-forest-embed .nge-forest-plate { padding: 12px; }
}
</style>
