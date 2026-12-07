<script setup lang="ts">
/**
 * The tree's share link: a small card in the top right corner that says what
 * the cell is (Ames 2026-12-04: "a little info box in one of the top corners,
 * styled like our rocket ship thing with the circuit and subtle animation that
 * says cell type, species, location within brain, and synapses, and length if
 * we have it").
 *
 * It is the Starship intro's box itself (src/util/intro_tour.ts): the glass
 * plate, the circuit that draws in and its sparks, the scan line. It arrives
 * a moment after the page (small, and not at all on a phone: Ames 2026-12-04,
 * "the box is too big, and hide it on mobile"), opens itself to nobody's surprise (it is no popup:
 * it covers a corner and takes no turn in the popup queue), and its X puts it
 * away until the page loads again.
 *
 * The numbers are FlyWire's public release (v783, Codex's data files): every
 * synapse of the cell, weak connections included (69,948 in, 98,624 out), and
 * Codex's own length for it, 103.7 mm. It scales with the window, for a giant
 * screen (Ames 2026-12-04: "make sure this will scale to display on a giant
 * screen"): every size is in em, and the em grows with the window's width.
 */
import { computed, ref, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { ensureIntroStyle, introFrameSvg } from '../util/intro_tour';
import { MENORAH_VIEW } from '../util/neuron_lights';
import { hanukkahNight, hanukkahNow } from '../util/season';
import { FOREST_VIEW, forestCells, forestFocus } from '../util/forest';
import { forestMusicOn, toggleForestMusic } from '../util/forest_music';

const props = defineProps<{ fly: boolean }>();
type Row = [string, string[]];
const FLY: Row[] = [
  ['Cell type', ['CT1']],
  ['Species', ['Fruit fly']],
  ['Brain region', ['Optic lobe: medulla and lobula']],
  ['Function', ["Helps the fly's motion detectors work out which way things are moving"]],
  ['Neurotransmitter', ['GABA (inhibitory)']],
  ['Synapses', ['69,948 inputs', '98,624 outputs']],
  ['Length', ['About 10 cm of branches']],
];
const MOUSE: Row[] = [
  ['Cell type', ['Pyramidal cell']],
  ['Species', ['Mouse']],
  ['Brain region', ['Medial entorhinal cortex']],
  ['Function', ['A neuron in a brain region that helps the mouse keep track of where it is']],
  ['Mapped by', ['Pyr players']],
];
// The menorah (Ames 2026-12-06): nine Mi1 cells, and which night it is.
const night = hanukkahNight();
const MENORAH: Row[] = [
  ['Cell type', ['Mi1, nine of them']],
  ['Species', ['Fruit fly']],
  ['Brain region', ['Optic lobe: medulla']],
  ['Function', ["Passes signals about brightening to the fly's motion detectors"]],
  ['Neurotransmitter', ['Acetylcholine (excitatory)']],
  ['Candles lit', [hanukkahNow() || night < 8 ? (night ? `Night ${night} of Hanukkah` : 'The shamash, the helper candle') : 'All eight nights']],
];
// The forest (Ames 2026-12-06): the cell in view, or the forest as a whole.
const rows = computed<Row[]>(() => {
  if (!FOREST_VIEW) return MENORAH_VIEW ? MENORAH : props.fly ? FLY : MOUSE;
  const c = forestFocus.value;
  if (c) return [['Cell type', [c.type]], ['Species', [c.species]], ['Brain region', [c.region]], ['Function', [c.fn]], ['Thanks to', [c.by.replace(/^Mapped (by|in) /, '')]]];
  const kinds = [...new Set(forestCells.value.map(x => x.species))];
  return [
    ['Cells', [`${forestCells.value.length} so far`]],
    ['Species', [kinds.join(' and ').replace(/ and (?=.* and )/g, ', ') || 'Mouse and fruit fly']],
    ['Sizes', ['Every cell at its true size, stood side by side']],
    ['Next', ['A new cell every day in December']],
  ];
});
/** The forest cell's source, from the science-reviewed list (Ames 2026-12-07). */
const source = computed(() => FOREST_VIEW ? forestFocus.value?.src ?? null : null);
const head = computed(() => FOREST_VIEW && !forestFocus.value ? 'Forest scan' : 'Cell scan');
const greeting = MENORAH_VIEW ? 'Happy Hanukkah' : 'Happy Holidays';

// Bottom left: who it is from, and where to go next (Ames 2026-12-04).
const credit = FOREST_VIEW
  ? { from: 'Amy Sterling, Seung & Murthy Labs, Princeton University', link: 'connectome.quest', href: 'https://connectome.quest' }
  : props.fly || MENORAH_VIEW
  ? { from: 'Amy Sterling, Seung & Murthy Labs, Princeton University', link: 'flywire.ai', href: 'https://flywire.ai' }
  : { from: 'Amy Sterling, Seung Lab, Princeton University', link: 'connectome.quest', href: 'https://connectome.quest' };
const arrived = ref(false);
const shown = ref(false);
const cardEl = ref<HTMLElement | null>(null);
const frameEl = ref<HTMLElement | null>(null);
let obs: ResizeObserver | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let fw = 0, fh = 0;
function drawFrame() {
  const c = cardEl.value, host = frameEl.value;
  if (!c || !host) return;
  const w = c.offsetWidth, h = c.offsetHeight;
  if (!w || !h || (w === fw && h === fh)) return;
  fw = w; fh = h;
  host.innerHTML = introFrameSvg(w, h, Math.round(18 * Math.max(1, (parseFloat(getComputedStyle(c).fontSize) || 12) / 12)));
}
onMounted(() => {
  ensureIntroStyle();
  // After the tree itself: the page's curtain goes up first (neuron_lights.ts).
  if (document.body.classList.contains('nge-tree-ready')) arrive();
  else document.addEventListener('nge:tree-ready', arrive, { once: true });
});
function arrive() {
  timer = setTimeout(async () => {
    shown.value = true; arrived.value = true;
    await nextTick();
    drawFrame();
    try { obs = new ResizeObserver(drawFrame); if (cardEl.value) obs.observe(cardEl.value); } catch { /* drawn once */ }
    // After the cell and every animation on it: the string lights itself bottom to top (2.6 s), then the ornaments
    // pop on (Ames 2026-12-06: "wait to load the [card] in until AFTER ... ALL the animations on the cell load").
    // The menorah has no string; calm screen has no animations.
  }, MENORAH_VIEW || document.body.classList.contains('nge-calm') ? 900 : 5200);
}
onBeforeUnmount(() => { if (timer) clearTimeout(timer); obs?.disconnect(); document.removeEventListener('nge:tree-ready', arrive); });
</script>

<template>
  <teleport to="body">
    <section v-if="shown" ref="cardEl" class="ng-extend nge-tree-info nge-intro--in" aria-label="About this cell">
      <span class="nge-intro-plate-bg"></span><span ref="frameEl" class="nge-frame-host"></span><span class="nge-intro-ring"></span><span class="nge-intro-scan"></span>
      <div class="nge-intro-head"><span class="nge-intro-dot"></span>{{ head }}
        <button class="nge-tree-info-x" type="button" aria-label="Close" @click="shown = false">
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </div>
      <dl class="nge-tree-info-rows">
        <template v-for="([k, v], n) in rows" :key="k + v[0]">
          <dt :style="{ '--i': n }">{{ k }}</dt>
          <dd :style="{ '--i': n }"><span v-for="line in v" :key="line">{{ line }}</span></dd>
        </template>
      </dl>
      <a v-if="source" class="nge-tree-info-src" :href="source[1]" target="_blank" rel="noopener" :title="source[0]">Source: {{ source[0] }}</a>
    </section>
    <div v-if="arrived" class="ng-extend nge-tree-credit">
      <b>{{ greeting }}</b>
      <span>from {{ credit.from }}</span>
      <a :href="credit.href" target="_blank" rel="noopener">{{ credit.link }}</a>
      <!-- The holiday song on and off (Ames 2026-12-07: "microscopic frost should play on all the holiday links").
           The forest has this button on its row of days. -->
      <button type="button" class="nge-tree-music" :class="{ 'nge-tree-music--off': !forestMusicOn }" :aria-pressed="forestMusicOn"
              :title="forestMusicOn ? 'Music on: Microscopic Frost. Press to turn it off' : 'Music off. Press to turn it on'" @click="toggleForestMusic">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6 12.2V3.4l7-1.6v8.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /><circle cx="4.2" cy="12.2" r="1.9" fill="currentColor" /><circle cx="11.2" cy="10.4" r="1.9" fill="currentColor" /></svg>
        {{ forestMusicOn ? 'Music on' : 'Music off' }}
      </button>
    </div>
  </teleport>
</template>

<style>
.nge-tree-info .nge-tree-info-src { position: relative; z-index: 1; display: block; margin-top: 0.9em; padding-top: 0.7em; border-top: 1px solid rgba(126, 202, 255, 0.22); font-size: 0.82em; line-height: 1.35; color: #9fd0ff; text-decoration: underline; text-decoration-color: rgba(126, 202, 255, 0.5); text-underline-offset: 2px; }
.nge-tree-info .nge-tree-info-src:hover { color: #fff; }
/* Top right, under the top bar; below every popup. Every size is in em and
   the em follows the window's width, so it reads the same on a giant screen. */
.nge-tree-info {
  position: fixed; top: 60px; right: max(16px, 1vw); z-index: 900; isolation: isolate; box-sizing: border-box;
  font: clamp(12px, 0.68vw, 56px)/1.35 'Inter', 'Roboto', sans-serif;
  width: 19em; max-height: calc(100vh - 76px); overflow: visible;
  padding: 1.5em 1.8em 1.7em; color: #e6f3ff;
}
.nge-tree-info .nge-intro-head { font-size: 0.72em; gap: 0.7em; }
.nge-tree-info .nge-intro-dot { width: 0.7em; height: 0.7em; }
.nge-tree-info .nge-intro-dot { animation: nge-tree-info-dot 2.8s ease-in-out infinite; }
@keyframes nge-tree-info-dot { 0%, 100% { opacity: 1; box-shadow: 0 0 8px #7ecaff; } 50% { opacity: 0.55; box-shadow: 0 0 3px #7ecaff; } }
.nge-tree-info .nge-intro-head .nge-tree-info-x { margin: 0 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 1.9em; height: 1.9em; min-width: 0; padding: 0;
  border: none; border-radius: 0.4em; background: transparent; color: #7ecaff; cursor: pointer; opacity: 0.7; font-size: 1em; }
.nge-tree-info .nge-intro-head .nge-tree-info-x svg { width: 1.15em; height: 1.15em; }
.nge-tree-info .nge-intro-head .nge-tree-info-x:hover { opacity: 1; background: rgba(126, 202, 255, 0.14); color: #fff; }
.nge-tree-info-rows { margin: 1em 0 0; display: grid; grid-template-columns: 1fr; row-gap: 0; }
.nge-tree-info-rows dt { margin: 1.5em 0 0.25em; font: 600 0.64em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.2em; text-transform: uppercase; color: #7ecaff; opacity: 0;
  animation: nge-tree-info-row 420ms ease-out both; animation-delay: calc(900ms + var(--i) * 140ms); }
.nge-tree-info-rows dt:first-child { margin-top: 0; }
.nge-tree-info-rows dd { margin: 0; font: 600 1em/1.35 'Inter', 'Roboto', sans-serif; color: #fff; text-shadow: 0 0 10px rgba(126, 210, 255, 0.35); opacity: 0;
  animation: nge-tree-info-row 420ms ease-out both; animation-delay: calc(960ms + var(--i) * 140ms); }
.nge-tree-info-rows dd span { display: block; }
@keyframes nge-tree-info-row { from { opacity: 0; transform: translateX(6px); } to { opacity: 1; transform: none; } }
/* Phones and narrow windows: no card, the tree has the whole screen (Ames 2026-12-04). */
@media (max-width: 760px), (max-height: 480px) { .nge-tree-info { display: none; } }
@media (prefers-reduced-motion: reduce) { .nge-tree-info .nge-intro-dot, .nge-tree-info-rows dt, .nge-tree-info-rows dd { animation: none; opacity: 1; } }
.nge-tree-credit { position: fixed; left: max(16px, 1vw); bottom: max(16px, 1vw); z-index: 900; max-width: min(34em, calc(100vw - 32px));
  display: flex; flex-direction: column; gap: 0.2em; font: clamp(12px, 0.68vw, 56px)/1.35 'Inter', 'Roboto', sans-serif; color: #cfe0ff;
  text-shadow: 0 0 0.6em #000, 0 0 1.2em #000; animation: nge-tree-credit-in 900ms ease-out both; }
.nge-tree-credit b { font: 700 1.15em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.16em; text-transform: uppercase; color: #ffe6b3; text-shadow: 0 0 1em rgba(255, 190, 80, 0.55); }
.nge-tree-credit a { align-self: flex-start; margin-top: 0.15em; font-weight: 700; color: #7ecaff; text-decoration: none; border-bottom: 1px solid rgba(126, 202, 255, 0.5); }
.nge-tree-credit .nge-tree-music { align-self: flex-start; display: inline-flex; align-items: center; gap: 0.5em; margin-top: 0.6em; padding: 0.35em 0.8em; border: 0; border-radius: 999px; cursor: pointer;
  font: 600 0.92em 'Inter', sans-serif; color: #ffe6b3; background: rgba(255, 190, 80, 0.12); box-shadow: inset 0 0 0 1px rgba(255, 210, 130, 0.45); }
.nge-tree-credit .nge-tree-music:hover { background: rgba(255, 190, 80, 0.24); }
.nge-tree-credit .nge-tree-music--off { color: #9fb0cf; background: rgba(255, 255, 255, 0.06); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18); }
.nge-tree-credit a:hover { color: #fff; border-bottom-color: #fff; }
@keyframes nge-tree-credit-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
/* Phones: the spin button has the bottom right, so the words stay left of it. */
@media (max-width: 760px) { .nge-tree-credit { max-width: calc(100vw - 190px); font-size: 11px; } }
@media (prefers-reduced-motion: reduce) { .nge-tree-credit { animation: none; } }
</style>
