<script setup lang="ts">
/**
 * "What's the difference?" (Ames 2026-12-01): the basal body and the daughter
 * centriole on real EM, the lab's own annotated example (QUEST_EXAMPLES[0] in
 * annotation_quest_examples.ts, slices 737 to 760 of the retina). The player
 * scrubs through 24 slices, 40 nm each; the rings are the lab's own marks and
 * its traced cilium. How to tell them apart is Jan Lause's (2026-12-01). The
 * picture is made by scripts/make-centriole-slices.py.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { openQuestExamples } from '../annotation_quest_examples';
import slicesImg from '../images/centriole-slices.jpg';

const emit = defineEmits<{ (e: 'close'): void }>();
const Z0 = 737, N = 24, COLS = 6, CX = 17385, CY = 26098, HALF = 70;

interface Part { key: 'daughter' | 'basal' | 'cilium'; name: string; color: string; from: number; to: number; best: number; r: number; at: (z: number) => [number, number]; text: string }
const PARTS: Part[] = [
  { key: 'basal', name: 'Basal body', color: '#f5d142', from: 745, to: 749, best: 746, r: 17, at: () => [17389, 26089],
    text: 'Attached to the cilium, so usually closer to the surface. Here it is cut across: a ring.' },
  { key: 'daughter', name: 'Daughter centriole', color: '#e06060', from: 739, to: 744, best: 740, r: 21, at: () => [17339, 26124],
    text: 'The other one, deeper in the cell. Here it is cut lengthwise: two gray bars.' },
  { key: 'cilium', name: 'Cilium', color: '#7CFFB2', from: 751, to: 760, best: 757, r: 14, at: z => { const f = (z + 0.5 - 751.5) / 10; return [17404.8 + f * 29, 26084.1 - f * 9]; },
    text: 'The antenna that grows from the basal body.' },
];
const z = ref(740);
const here = computed(() => PARTS.find(p => z.value >= p.from && z.value <= p.to) ?? null);
const pct = (v: number, c: number) => (v - c + HALF) / (2 * HALF) * 100;
const ring = computed(() => {
  const p = here.value;
  if (!p) return null;
  const [x, y] = p.at(z.value);
  return { left: pct(x, CX) + '%', top: pct(y, CY) + '%', width: p.r / HALF * 100 + '%', borderColor: p.color };
});
const frame = computed(() => {
  const i = z.value - Z0;
  return { backgroundImage: `url(${slicesImg})`, backgroundSize: `${COLS * 100}% ${N / COLS * 100}%`, backgroundPosition: `${(i % COLS) / (COLS - 1) * 100}% ${Math.floor(i / COLS) / (N / COLS - 1) * 100}%` };
});
// It plays through slowly until touched.
let timer: ReturnType<typeof setInterval> | undefined;
let dir = 1;
const playing = ref(false);
function stop() { clearInterval(timer); timer = undefined; playing.value = false; }
function start() {
  stop(); playing.value = true;
  timer = setInterval(() => {
    if (z.value >= Z0 + N - 1) dir = -1; else if (z.value <= Z0) dir = 1;
    z.value += dir;
  }, 320);
}
function go(p: Part) { stop(); z.value = p.best; }
function wheel(e: WheelEvent) { stop(); z.value = Math.min(Z0 + N - 1, Math.max(Z0, z.value + (e.deltaY > 0 ? 1 : -1))); }
function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); emit('close'); } }
onMounted(() => {
  window.addEventListener('keydown', onKey, true);
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) start();
});
onUnmounted(() => { stop(); window.removeEventListener('keydown', onKey, true); });
</script>

<template>
  <Teleport to="body">
    <div class="nge-cd-screen" @click.self="emit('close')">
      <section class="nge-cd" role="dialog" aria-label="Basal body or daughter centriole?">
        <header class="nge-cd-head">
          <span class="nge-cd-title">Basal body or daughter centriole?</span>
          <button class="nge-cd-x" aria-label="Close" @click="emit('close')">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
        </header>
        <div class="nge-cd-body">
          <div class="nge-cd-left">
            <div class="nge-cd-em" :style="frame" @wheel.prevent="wheel" role="img" :aria-label="'EM slice ' + z + (here ? ': ' + here.name : '')">
              <span v-if="ring" class="nge-cd-ring" :style="ring"></span>
              <span v-if="here" class="nge-cd-tag" :style="{ color: here.color }">{{ here.name }}</span>
            </div>
            <div class="nge-cd-scrub">
              <button class="nge-cd-play" :aria-label="playing ? 'Pause' : 'Play'" @click="playing ? stop() : start()">
                <svg v-if="playing" width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2h2.2v8H3zM6.8 2H9v8H6.8z" fill="currentColor"/></svg>
                <svg v-else width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>
              </button>
              <input class="nge-cd-slider" type="range" :min="Z0" :max="Z0 + N - 1" v-model.number="z" aria-label="Slice" @input="stop" @pointerdown="stop" @keydown.stop />
            </div>
            <div class="nge-cd-src">Scroll through a real cell the lab marked.</div>
          </div>
          <div class="nge-cd-parts">
            <button v-for="p in PARTS" :key="p.key" class="nge-cd-part" :class="{ on: here?.key === p.key }" :style="{ '--c': p.color }" @click="go(p)">
              <span class="nge-cd-name"><span class="nge-cd-dot"></span>{{ p.name }}</span>
              <span class="nge-cd-text">{{ p.text }}</span>
            </button>
            <button class="nge-cd-3d" @click="openQuestExamples()" title="Opens the lab's examples in a new tab">See it in 3D</button>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.nge-cd-screen { position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center; padding: 60px 12px 12px; box-sizing: border-box; background: rgba(2, 6, 14, 0.5); }
.nge-cd { width: min(720px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; border: 1px solid rgba(126, 202, 255, 0.4); border-radius: 12px; background: rgba(8, 16, 32, 0.98); color: #dbe8f7; font: 14px/1.5 'Inter', system-ui, sans-serif; box-shadow: 0 18px 60px rgba(0, 0, 0, 0.6); }
.nge-cd-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; background: inherit; border-bottom: 1px solid rgba(126, 202, 255, 0.16); }
.nge-cd-title { font: 700 15px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.04em; color: #eaf6ff; }
.nge-cd-x { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.4); background: transparent; color: #9fd8ff; cursor: pointer; }
.nge-cd-x:hover { background: rgba(126, 202, 255, 0.18); color: #fff; }
.nge-cd-body { display: flex; flex-wrap: wrap; gap: 16px; padding: 16px; }
.nge-cd-left { flex: 0 1 auto; width: min(360px, 100%, calc(100vh - 260px)); min-width: 220px; }
.nge-cd-em { position: relative; width: 100%; aspect-ratio: 1; border-radius: 8px; overflow: hidden; background-color: #111; cursor: ns-resize; }
.nge-cd-ring { position: absolute; aspect-ratio: 1; transform: translate(-50%, -50%); border: 2px solid; border-radius: 50%; box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.55); pointer-events: none; }
.nge-cd-tag { position: absolute; left: 8px; bottom: 8px; padding: 2px 9px; border-radius: 999px; background: rgba(4, 10, 22, 0.82); font-weight: 600; font-size: 13px; pointer-events: none; }
.nge-cd-scrub { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.nge-cd-play { flex: 0 0 auto; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.5); background: rgba(126, 202, 255, 0.1); color: #cfe8ff; cursor: pointer; }
.nge-cd-play:hover { background: rgba(126, 202, 255, 0.25); }
.nge-cd-slider { flex: 1; min-width: 0; accent-color: #7ecaff; cursor: pointer; }
.nge-cd-src { margin-top: 6px; font-size: 12.5px; color: #93a9c2; }
.nge-cd-parts { flex: 1 1 220px; display: flex; flex-direction: column; gap: 8px; }
.nge-cd-part { display: flex; flex-direction: column; gap: 3px; text-align: left; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(126, 202, 255, 0.16); background: rgba(126, 202, 255, 0.03); color: inherit; font: inherit; cursor: pointer; white-space: normal; transition: border-color 0.15s, background 0.15s; }
.nge-cd-part:hover { border-color: rgba(126, 202, 255, 0.45); }
.nge-cd-part.on { border-color: var(--c); background: rgba(126, 202, 255, 0.09); }
.nge-cd-name { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14.5px; color: #f2f8ff; }
.nge-cd-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--c); }
.nge-cd-text { font-size: 13.5px; color: #b9cbe0; }
.nge-cd-3d { align-self: flex-start; margin-top: 2px; padding: 6px 14px; border-radius: 999px; border: 1px solid rgba(126, 202, 255, 0.5); background: rgba(126, 202, 255, 0.1); color: #cfe8ff; font: 600 13px 'Inter', sans-serif; cursor: pointer; }
.nge-cd-3d:hover { background: rgba(126, 202, 255, 0.24); color: #fff; }
</style>
