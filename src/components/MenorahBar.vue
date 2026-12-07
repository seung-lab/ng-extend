<script setup lang="ts">
/**
 * The menorah's share link (?tree=menorah): "Light a candle" (Ames 2026-12-06:
 * "Can you add a 'light a candle' button?"). The shamash is lit when the page
 * opens; each press lights one more of tonight's candles, the newest first,
 * until the night's count is reached. Then the button offers to light them again.
 *
 * No popup: it is part of the page, like the Cell scan card, and takes no turn
 * in the popup queue. It arrives after the menorah itself.
 */
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { candlesLit, lightCandle, snuffCandles } from '../util/neuron_lights';
import { hanukkahNight, hanukkahNow } from '../util/season';

const tonight = Math.min(8, hanukkahNight());
const arrived = ref(false);
const done = computed(() => candlesLit.value >= tonight);
const title = hanukkahNow() || tonight < 8 ? `Night ${tonight} of Hanukkah` : 'All eight nights';
const sub = computed(() => done.value ? 'Happy Hanukkah! Every candle for tonight is lit.'
  : candlesLit.value ? `${candlesLit.value} of ${tonight} ${tonight === 1 ? 'candle' : 'candles'} lit`
  : `The shamash is lit. Light ${tonight === 1 ? "tonight's candle" : `tonight's ${tonight} candles`}.`);
let timer: ReturnType<typeof setTimeout> | null = null;
const arrive = () => { timer = setTimeout(() => { arrived.value = true; }, 1600); };
onMounted(() => {
  if (document.body.classList.contains('nge-tree-ready')) arrive();
  else document.addEventListener('nge:tree-ready', arrive, { once: true });
});
onBeforeUnmount(() => { if (timer) clearTimeout(timer); document.removeEventListener('nge:tree-ready', arrive); });
</script>

<template>
  <teleport to="body">
    <div v-if="arrived && tonight > 0" class="ng-extend nge-menorah-bar" role="group" aria-label="Light the menorah">
      <div class="nge-menorah-title">{{ title }}</div>
      <div class="nge-menorah-sub" aria-live="polite">{{ sub }}</div>
      <button v-if="!done" type="button" class="nge-menorah-light" @click="lightCandle()">
        <span class="nge-menorah-flame" aria-hidden="true"></span>Light a candle
      </button>
      <button v-else type="button" class="nge-menorah-again" @click="snuffCandles()">Light them again</button>
    </div>
  </teleport>
</template>

<style>
/* Bottom middle, above the page and below every popup. Sizes in em, the em
   following the window's width, as the Cell scan card (a giant screen). */
.nge-menorah-bar { position: fixed; left: 50%; bottom: max(14px, 0.9vw); transform: translateX(-50%); z-index: 900; box-sizing: border-box;
  width: max-content; max-width: calc(100vw - 24px); padding: 0.8em 1.5em 0.95em; text-align: center;
  font: clamp(12px, 0.68vw, 56px)/1.35 'Inter', 'Roboto', sans-serif; color: #e6f3ff;
  border-radius: 1.2em; background: linear-gradient(180deg, rgba(10, 18, 44, 0.82), rgba(4, 8, 22, 0.9));
  box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.35), 0 0 2.2em rgba(60, 140, 255, 0.18); backdrop-filter: blur(6px);
  animation: nge-menorah-in 800ms ease-out both; }
@keyframes nge-menorah-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }
.nge-menorah-title { font: 700 1.15em 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.16em; text-transform: uppercase; color: #ffe6b3; text-shadow: 0 0 1em rgba(255, 190, 80, 0.5); }
.nge-menorah-sub { margin: 0.25em 0 0.7em; color: #cfe0ff; }
.ng-extend.nge-menorah-bar button { display: inline-flex; align-items: center; gap: 0.65em; font: 700 1.2em 'Inter', sans-serif; letter-spacing: 0.02em; cursor: pointer; border: 0; height: 2.9em; padding: 0 1.9em; border-radius: 999px;
  transition: background 0.2s, box-shadow 0.2s, transform 0.2s, color 0.2s; }
.ng-extend.nge-menorah-bar button.nge-menorah-light { color: #1a1002; background: linear-gradient(180deg, #fff0c2 0%, #ffd27a 45%, #ffb347 100%); box-shadow: inset 0 0 0 1px rgba(255, 244, 210, 0.9), 0 0 1.4em rgba(255, 200, 100, 0.55); animation: nge-menorah-pulse 2.4s ease-in-out infinite; }
.ng-extend.nge-menorah-bar button.nge-menorah-light:hover { background: linear-gradient(180deg, #fff7dc 0%, #ffdd94 45%, #ffbe5c 100%); transform: translateY(-1px); box-shadow: 0 0 2em rgba(255, 210, 120, 0.85); }
.ng-extend.nge-menorah-bar button.nge-menorah-light:active { transform: translateY(1px); }
@keyframes nge-menorah-pulse { 0%, 100% { box-shadow: inset 0 0 0 1px rgba(255, 244, 210, 0.9), 0 0 1.1em rgba(255, 200, 100, 0.4); } 50% { box-shadow: inset 0 0 0 1px rgba(255, 244, 210, 0.9), 0 0 2.2em rgba(255, 210, 120, 0.85); } }
.nge-menorah-flame { flex: 0 0 auto; width: 0.7em; height: 1.05em; border-radius: 50% 50% 50% 50% / 62% 62% 38% 38%; background: radial-gradient(60% 55% at 50% 68%, #fff6d8 0%, #ff9a2e 70%, #e8641a 100%); }
.ng-extend.nge-menorah-bar button.nge-menorah-again { color: #e6f3ff; background: rgba(126, 202, 255, 0.14); box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.6); }
.ng-extend.nge-menorah-bar button.nge-menorah-again:hover { background: rgba(126, 202, 255, 0.28); color: #fff; }
/* The credit moves up out of the bar's way on a narrow window; the spin button too. */
@media (max-width: 900px) {
  body.nge-menorah-view .nge-tree-credit { bottom: auto; top: 60px; }
  body.nge-menorah-view .neuroglancer-data-panel-layout-controls { bottom: auto !important; top: 96px !important; }
}
@media (prefers-reduced-motion: reduce) { .nge-menorah-bar, .nge-menorah-light { animation: none; } }
</style>
