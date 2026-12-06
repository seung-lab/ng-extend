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
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { FOREST_FIRST, FOREST_LAST, forestAll, forestCells, forestFocus, forestNotYet } from '../util/forest';
import { forestFly } from '../util/neuron_lights';

const arrived = ref(false);
const days = computed(() => {
  const out: { day: number; cell: (typeof forestCells.value)[number] | null }[] = [];
  for (let d = FOREST_FIRST; d <= FOREST_LAST; d++) out.push({ day: d, cell: forestCells.value.find(c => c.day === d) ?? null });
  return out;
});
const title = computed(() => forestFocus.value ? `December ${forestFocus.value.day}: ${forestFocus.value.name}` : 'The Magical Neuron Forest');
const sub = computed(() => {
  if (forestNotYet.value && !forestFocus.value) return `The cell for December ${forestNotYet.value} has not arrived yet. Come back that day.`;
  const n = forestCells.value.length;
  return forestFocus.value ? `${forestFocus.value.type}, ${forestFocus.value.species.toLowerCase()}` : `${n} decorated ${n === 1 ? 'cell' : 'cells'} so far, each at its true size. A new one arrives every day in December.`;
});
let timer: ReturnType<typeof setTimeout> | null = null;
const arrive = () => { timer = setTimeout(() => { arrived.value = true; }, 900); };
onMounted(() => {
  if (document.body.classList.contains('nge-tree-ready')) arrive();
  else document.addEventListener('nge:tree-ready', arrive, { once: true });
});
onBeforeUnmount(() => { if (timer) clearTimeout(timer); document.removeEventListener('nge:tree-ready', arrive); });
</script>

<template>
  <teleport to="body">
    <nav v-if="arrived && forestAll.length" class="ng-extend nge-forest-bar" aria-label="The forest, day by day">
      <div class="nge-forest-title">{{ title }}</div>
      <div class="nge-forest-sub">{{ sub }}</div>
      <div class="nge-forest-days">
        <button class="nge-forest-all" type="button" :class="{ 'nge-forest-on': !forestFocus }" @click="forestFly(null)">
          {{ forestFocus ? 'Open the magical forest' : 'The whole forest' }}
        </button>
        <button v-for="d in days" :key="d.day" type="button" class="nge-forest-day"
                :class="{ 'nge-forest-on': forestFocus?.day === d.day, 'nge-forest-later': !d.cell }"
                :disabled="!d.cell" :title="d.cell ? `December ${d.day}: ${d.cell.name}` : `December ${d.day}: not yet`"
                :aria-label="d.cell ? `December ${d.day}: ${d.cell.name}` : `December ${d.day}: not yet`"
                @click="d.cell && forestFly(d.cell)">{{ d.day }}</button>
      </div>
    </nav>
  </teleport>
</template>

<style>
/* Bottom middle, above the page and below every popup. Sizes in em, the em
   following the window's width, as the Cell scan card (a giant screen). */
.nge-forest-bar { position: fixed; left: 50%; bottom: max(14px, 0.9vw); transform: translateX(-50%); z-index: 900; box-sizing: border-box;
  width: max-content; max-width: min(64em, calc(100vw - 24px)); padding: 0.9em 1.3em 1em; text-align: center;
  font: clamp(12px, 0.68vw, 56px)/1.35 'Inter', 'Roboto', sans-serif; color: #e6f3ff;
  border-radius: 1.2em; background: linear-gradient(180deg, rgba(10, 18, 44, 0.82), rgba(4, 8, 22, 0.9));
  box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.35), 0 0 2.2em rgba(60, 140, 255, 0.18); backdrop-filter: blur(6px);
  animation: nge-forest-in 800ms ease-out both; }
@keyframes nge-forest-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }
.nge-forest-title { font: 700 1.15em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.16em; text-transform: uppercase; color: #ffe6b3; text-shadow: 0 0 1em rgba(255, 190, 80, 0.5); }
.nge-forest-sub { margin: 0.25em 0 0.75em; color: #cfe0ff; }
.nge-forest-days { display: flex; flex-wrap: wrap; gap: 0.4em; justify-content: center; align-items: center; }
.nge-forest-bar button { font: 700 0.95em 'Inter', sans-serif; color: #e6f3ff; cursor: pointer; border: 0; min-width: 2.3em; height: 2.3em; padding: 0 0.5em; border-radius: 999px;
  background: rgba(126, 202, 255, 0.12); box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.45); transition: background 0.2s, box-shadow 0.2s, transform 0.2s, color 0.2s; }
.nge-forest-bar button:hover:not(:disabled) { background: rgba(126, 202, 255, 0.28); transform: translateY(-1px); color: #fff; }
.nge-forest-bar button.nge-forest-all { padding: 0 1.1em; margin-right: 0.5em; color: #ffe6b3; background: radial-gradient(120% 140% at 50% 120%, rgba(255, 190, 80, 0.3), rgba(20, 26, 50, 0.85) 75%);
  box-shadow: inset 0 0 0 1px rgba(255, 210, 130, 0.6), 0 0 1.2em rgba(255, 185, 70, 0.22); }
.nge-forest-bar button.nge-forest-on { color: #06101f; background: #ffd27a; box-shadow: 0 0 1.1em rgba(255, 200, 100, 0.6); }
.nge-forest-bar button.nge-forest-later { cursor: default; opacity: 0.32; box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.25); background: transparent; }
/* The forest's credit moves up out of the bar's way on a narrow window; the spin button too. */
body.nge-forest-view .nge-tree-credit { bottom: auto; top: 60px; }
@media (max-width: 760px) {
  .nge-forest-bar { padding: 0.7em 0.7em 0.8em; }
  .nge-forest-days { flex-wrap: nowrap; overflow-x: auto; justify-content: flex-start; padding-bottom: 2px; }
  .nge-forest-bar button { flex: 0 0 auto; }
  body.nge-forest-view .neuroglancer-data-panel-layout-controls { bottom: auto !important; top: 96px !important; }
}
@media (prefers-reduced-motion: reduce) { .nge-forest-bar { animation: none; } }
</style>
