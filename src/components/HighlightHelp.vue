<script setup lang="ts">
/**
 * What each Highlight option does, as little pictures (Ames 2026-12-01:
 * "instead of all this text ... a little visual that shows each of the
 * highlight options"). Opened by the (i) in the Highlight box.
 */
import { onMounted, onUnmounted, ref } from 'vue';
// Real captures from Pyr (Ames 2026-12-04: "This should be real images"):
// each mode done on Retina bipolar cell 720575940566208532, laid on its side.
import imgTwo from '../images/highlight-two.jpg';
import imgChain from '../images/highlight-chain.jpg';
import imgOne from '../images/highlight-one.jpg';
import imgSoma from '../images/highlight-soma.jpg';
import imgBeyond from '../images/highlight-beyond.jpg';
import imgDim from '../images/highlight-dim.jpg';
import imgPoint from '../images/highlight-point.jpg';
import imgColors from '../images/highlight-colors.jpg';
import { highlightPointOn } from '../util/highlight';
const props = defineProps<{ touch?: boolean; color?: string }>();
const emit = defineEmits({ hide: null });
const closeEl = ref<HTMLElement | null>(null);

const click = props.touch ? 'Tap' : 'Ctrl + click';
type Kind = 'two' | 'chain' | 'one' | 'point' | 'colors' | 'soma' | 'beyond' | 'dim';
const IMG: Record<Kind, string> = { two: imgTwo, chain: imgChain, one: imgOne, point: imgPoint, soma: imgSoma, beyond: imgBeyond, dim: imgDim, colors: imgColors };
const ALL_CARDS: { kind: Kind; title: string; text: string }[] = [
  { kind: 'two', title: 'Two points', text: `${click} the start, then the end.` },
  { kind: 'chain', title: 'Chain', text: `${click} point after point. Done or Esc ends it.` },
  { kind: 'one', title: 'One click', text: 'Each click colors the branch around it.' },
  { kind: 'point', title: 'Point', text: 'Each click drops a plain point. The cell is not colored.' },
  { kind: 'soma', title: 'To soma', text: 'After one point: the way back to the soma.' },
  { kind: 'beyond', title: 'Beyond', text: 'After one point: every branch past it.' },
  { kind: 'dim', title: 'Dim', text: 'That color turns gray, so the rest stands out.' },
  { kind: 'colors', title: 'Your colors', text: 'Each one remembers its own Click, reach, Spread, Marks and Dim.' },
];
// Point has a card only when its button is turned on in Settings.
const CARDS = ALL_CARDS.filter(c => c.kind !== 'point' || highlightPointOn());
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
      <section class="ng-extend nge-hlh" role="dialog" aria-label="Highlight, what each option does" @wheel.stop @pointerdown.stop @keydown.stop>
        <header class="nge-hlh-head">
          <h2>Highlight</h2>
          <button ref="closeEl" class="nge-hlh-x" type="button" aria-label="Close" @click="emit('hide')">×</button>
        </header>
        <div class="nge-hlh-grid">
          <figure v-for="c in CARDS" :key="c.kind" class="nge-hlh-card">
            <img class="nge-hlh-img" :src="IMG[c.kind]" alt="" />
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
/* Every picture the same shape (460 by 280). */
.nge-hlh-img { display: block; width: 100%; aspect-ratio: 460 / 280; object-fit: cover; background: #000; }
.nge-hlh-card figcaption { display: flex; flex-direction: column; gap: 3px; padding: 9px 13px 12px; }
.nge-hlh-card b { font-size: 16px; color: #fff; }
.nge-hlh-card span { font-size: 15px; line-height: 1.35; color: #b9c9de; }
@media (prefers-reduced-motion: reduce) { .nge-hlh { animation: none; } }
</style>
