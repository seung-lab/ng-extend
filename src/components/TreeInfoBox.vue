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
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { ensureIntroStyle, introFrameSvg } from '../util/intro_tour';

const props = defineProps<{ fly: boolean }>();
type Row = [string, string[]];
const FLY: Row[] = [
  ['Cell type', ['CT1']],
  ['Species', ['Fruit fly']],
  ['Brain region', ['Optic lobe: medulla and lobula']],
  ['Function', ['Helps the fly see motion. Each of its thousands of branch tips works on its own.']],
  ['Synapses', ['69,948 inputs', '98,624 outputs']],
  ['Length', ['About 104 mm of branches']],
];
const MOUSE: Row[] = [
  ['Cell type', ['Pyramidal cell']],
  ['Species', ['Mouse']],
  ['Brain region', ['Medial entorhinal cortex']],
  ['Function', ["Part of the brain's map of where you are."]],
  ['Mapped by', ['Pyr players']],
];
const rows = props.fly ? FLY : MOUSE;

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
    shown.value = true;
    await nextTick();
    drawFrame();
    try { obs = new ResizeObserver(drawFrame); if (cardEl.value) obs.observe(cardEl.value); } catch { /* drawn once */ }
  }, 900);
}
onBeforeUnmount(() => { if (timer) clearTimeout(timer); obs?.disconnect(); document.removeEventListener('nge:tree-ready', arrive); });
</script>

<template>
  <teleport to="body">
    <section v-if="shown" ref="cardEl" class="ng-extend nge-tree-info nge-intro--in" aria-label="About this cell">
      <span class="nge-intro-plate-bg"></span><span ref="frameEl" class="nge-frame-host"></span><span class="nge-intro-ring"></span><span class="nge-intro-scan"></span>
      <div class="nge-intro-head"><span class="nge-intro-dot"></span>Cell scan
        <button class="nge-tree-info-x" type="button" aria-label="Close" @click="shown = false">
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </div>
      <dl class="nge-tree-info-rows">
        <template v-for="([k, v], n) in rows" :key="k">
          <dt :style="{ '--i': n }">{{ k }}</dt>
          <dd :style="{ '--i': n }"><span v-for="line in v" :key="line">{{ line }}</span></dd>
        </template>
      </dl>
    </section>
  </teleport>
</template>

<style>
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
</style>
