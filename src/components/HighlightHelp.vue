<script setup lang="ts">
/**
 * What each Highlight option does, as little pictures (Ames 2026-12-01:
 * "instead of all this text ... a little visual that shows each of the
 * highlight options"). Opened by the (i) in the Highlight box.
 */
import { onMounted, onUnmounted, ref } from 'vue';
const props = defineProps<{ touch?: boolean; color?: string }>();
const emit = defineEmits({ hide: null });
const closeEl = ref<HTMLElement | null>(null);

const click = props.touch ? 'Tap' : 'Ctrl + click';
type Kind = 'two' | 'chain' | 'one' | 'point' | 'colors' | 'soma' | 'beyond' | 'dim';
const CARDS: { kind: Kind; title: string; text: string }[] = [
  { kind: 'two', title: 'Two points', text: `${click} the start, then the end.` },
  { kind: 'chain', title: 'Chain', text: `${click} point after point. Done or Esc ends it.` },
  { kind: 'one', title: 'One click', text: 'Each click colors the branch around it.' },
  { kind: 'point', title: 'Point', text: 'Each click drops a plain point, no glow.' },
  { kind: 'soma', title: 'To soma', text: 'After one point: the way back to the soma.' },
  { kind: 'beyond', title: 'Beyond', text: 'After one point: every branch past it.' },
  { kind: 'dim', title: 'Dim', text: 'That color turns gray, so the rest stands out.' },
  { kind: 'colors', title: 'Your colors', text: 'Each one remembers its own Click, reach and Dim.' },
];
// One little cell, drawn the same in every card: a soma on the left, a trunk,
// and two branches at its end.
const TRUNK = 'M34 46 C58 38 74 56 98 46 S128 40 140 46';
const UP = 'M140 46 C156 44 168 30 190 22';
const DOWN = 'M140 46 C156 50 170 62 190 70';
/** What lights up, in order, and where the clicks land. `at`: seconds. */
const LIT: Record<Kind, { d: string; at: number; dim?: boolean; alt?: boolean }[]> = {
  point: [],
  colors: [{ d: 'M52 41.500 C62 40 68 45 78 47.500 C88 50 92 48 104 44.500', at: 1.2 }, { d: UP, at: 2.2, alt: true }],
  two: [{ d: 'M62 43 C76 46 84 51 98 46 S116 42 122 43', at: 1.5 }],
  chain: [{ d: 'M52 41.500 C62 40 68 45 78 47.500', at: 1.1 }, { d: 'M78 47.500 C88 49 92 48 104 44.500', at: 1.9 }, { d: 'M104 44.500 C118 41 130 42 140 46', at: 2.7 }],
  one: [{ d: 'M66 44 C76 48 84 50 94 47.500', at: 0.8 }, { d: 'M150 43 C158 40 164 35 172 30', at: 2 }],
  soma: [{ d: TRUNK, at: 1.2 }],
  beyond: [{ d: UP, at: 1.2 }, { d: DOWN, at: 1.2 }],
  dim: [{ d: TRUNK, at: 1, dim: true }],
};
const DOTS: Record<Kind, { x: number; y: number; at: number; stay?: boolean }[]> = {
  point: [{ x: 66, y: 44, at: 0.5, stay: true }, { x: 118, y: 43, at: 1.4, stay: true }, { x: 190, y: 70, at: 2.3, stay: true }],
  colors: [{ x: 52, y: 41.5, at: 0.4 }, { x: 104, y: 44.5, at: 1 }, { x: 165, y: 34, at: 2 }],
  two: [{ x: 62, y: 43, at: 0.5 }, { x: 122, y: 43, at: 1.2 }],
  chain: [{ x: 52, y: 41.5, at: 0.4 }, { x: 78, y: 47.5, at: 1 }, { x: 104, y: 44.5, at: 1.8 }, { x: 140, y: 46, at: 2.6 }],
  one: [{ x: 80, y: 49, at: 0.5 }, { x: 161, y: 37, at: 1.7 }],
  soma: [{ x: 140, y: 46, at: 0.5 }],
  beyond: [{ x: 140, y: 46, at: 0.5 }],
  dim: [],
};
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  e.preventDefault(); e.stopImmediatePropagation();
  emit('hide');
}
onMounted(() => { window.addEventListener('keydown', onKey, true); closeEl.value?.focus(); });
onUnmounted(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <Teleport to="body">
    <div class="nge-hlh-screen" @click.self="emit('hide')">
      <section class="ng-extend nge-hlh" role="dialog" aria-label="Highlight, what each option does" :style="{ '--hl': color || '#3dff9a' }" @wheel.stop @pointerdown.stop @keydown.stop>
        <header class="nge-hlh-head">
          <h2>Highlight</h2>
          <button ref="closeEl" class="nge-hlh-x" type="button" aria-label="Close" @click="emit('hide')">×</button>
        </header>
        <div class="nge-hlh-grid">
          <figure v-for="c in CARDS" :key="c.kind" class="nge-hlh-card">
            <svg viewBox="0 0 214 92" aria-hidden="true">
              <g class="nge-hlh-cell">
                <path d="M22 34 C14 24 10 20 6 14 M20 58 C14 66 10 70 6 78" /><path :d="TRUNK" /><path :d="UP" /><path :d="DOWN" />
                <ellipse cx="28" cy="46" rx="13" ry="11" />
              </g>
              <path v-for="(l, i) in LIT[c.kind]" :key="'l' + i" class="nge-hlh-lit" :class="{ 'nge-hlh-lit--dim': l.dim, 'nge-hlh-lit--alt': l.alt }" pathLength="100" :d="l.d" :style="{ '--at': l.at + 's' }" />
              <g v-for="(d, i) in DOTS[c.kind]" :key="'d' + i" class="nge-hlh-dot" :class="{ 'nge-hlh-dot--stay': d.stay }" :style="{ '--at': d.at + 's' }">
                <circle class="nge-hlh-ring" :cx="d.x" :cy="d.y" r="5" /><circle :cx="d.x" :cy="d.y" r="3.6" />
              </g>
            </svg>
            <figcaption><b>{{ c.title }}</b><span>{{ c.text }}</span></figcaption>
          </figure>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.nge-hlh-screen {
  position: fixed; inset: 0; z-index: 100003; display: flex; padding: 20px; overflow: auto;
  background: rgba(2, 6, 14, 0.6); backdrop-filter: blur(3px);
}
.nge-hlh {
  margin: auto; width: min(1000px, 100%); box-sizing: border-box; padding: 18px 22px 22px; pointer-events: auto;
  background: rgba(6, 10, 20, 0.97); border: 1px solid rgba(126, 224, 255, 0.35); border-radius: 14px;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.6), 0 0 26px rgba(126, 224, 255, 0.12);
  font-family: Inter, system-ui, sans-serif; color: #dce8f8;
  animation: nge-hlh-in 0.22s ease-out;
}
@keyframes nge-hlh-in { from { opacity: 0; transform: translateY(8px); } }
.nge-hlh-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.nge-hlh-head h2 { margin: 0; font: 700 20px 'Orbitron', Inter, sans-serif; letter-spacing: 0.1em; text-transform: uppercase; color: #f2f8ff; }
.nge-hlh-x { width: 36px; height: 36px; padding: 0; background: none; border: none; color: #9fb0c8; font-size: 24px; line-height: 1; cursor: pointer; }
.nge-hlh-x:hover { color: #fff; }
.nge-hlh-x:focus-visible { outline: 1px solid rgba(126, 224, 255, 0.7); border-radius: 8px; }
.nge-hlh-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(212px, 1fr)); gap: 12px; }
.nge-hlh-card { margin: 0; overflow: hidden; border: 1px solid rgba(126, 180, 240, 0.2); border-radius: 10px; background: rgba(10, 18, 34, 0.75); }
.nge-hlh-card svg { display: block; width: 100%; background: radial-gradient(ellipse at 50% 40%, rgba(30, 60, 110, 0.35), transparent 72%); }
.nge-hlh-cell path { fill: none; stroke: #56688c; stroke-width: 5; stroke-linecap: round; }
.nge-hlh-cell ellipse { fill: #56688c; }
.nge-hlh-card figcaption { display: flex; flex-direction: column; gap: 3px; padding: 9px 13px 12px; }
.nge-hlh-card b { font-size: 16px; color: #fff; }
.nge-hlh-card span { font-size: 15px; line-height: 1.35; color: #b9c9de; }
/* One 5 second loop: the clicks land, the stretch colors in, it holds. */
.nge-hlh-lit {
  fill: none; stroke: var(--hl); stroke-width: 6.5; stroke-linecap: round; stroke-dasharray: 100; stroke-dashoffset: 100;
  filter: drop-shadow(0 0 4px var(--hl)); animation: nge-hlh-draw 5s linear var(--at) infinite;
}
/* A second color, beside the one picked. */
.nge-hlh-lit--alt { --hl: #59b4ff; }
.nge-hlh-lit--dim { stroke-dashoffset: 0; animation: nge-hlh-dim 5s linear infinite; }
@keyframes nge-hlh-draw { 0% { stroke-dashoffset: 100; opacity: 1; } 12% { stroke-dashoffset: 0; } 42% { stroke-dashoffset: 0; opacity: 1; } 47%, 100% { stroke-dashoffset: 0; opacity: 0; } }
@keyframes nge-hlh-dim { 0%, 22% { stroke: var(--hl); filter: drop-shadow(0 0 4px var(--hl)); } 34%, 82% { stroke: #2c3548; filter: none; } 94%, 100% { stroke: var(--hl); } }
.nge-hlh-dot { opacity: 0; animation: nge-hlh-dot 5s linear var(--at) infinite; }
.nge-hlh-dot circle { fill: #fff; stroke: #0a1222; stroke-width: 1; }
.nge-hlh-dot .nge-hlh-ring { fill: none; stroke: #fff; stroke-width: 1.5; transform-box: fill-box; transform-origin: center; animation: nge-hlh-ring 5s linear var(--at) infinite; }
.nge-hlh-dot--stay { animation-name: nge-hlh-stay; }
.nge-hlh-dot--stay circle:not(.nge-hlh-ring) { fill: var(--hl); }
@keyframes nge-hlh-stay { 0% { opacity: 1; } 44% { opacity: 1; } 49%, 100% { opacity: 0; } }
@keyframes nge-hlh-dot { 0% { opacity: 1; } 15% { opacity: 1; } 22%, 100% { opacity: 0; } }
@keyframes nge-hlh-ring { 0% { transform: scale(0.6); opacity: 1; } 10%, 100% { transform: scale(2.2); opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .nge-hlh, .nge-hlh-dot .nge-hlh-ring { animation: none; }
  .nge-hlh-lit { animation: none; stroke-dashoffset: 0; }
  .nge-hlh-lit--dim { stroke: #2c3548; filter: none; }
  .nge-hlh-dot { animation: none; opacity: 1; }
  .nge-hlh-dot .nge-hlh-ring { display: none; }
}
</style>
