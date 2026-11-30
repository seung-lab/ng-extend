<script setup lang="ts">
/**
 * The holiday lights card (Ames 2026-11-30: "make this button have a pop-up,
 * sort of like the Smashing Pumpkins ones, that can take you to a neuron
 * that has Christmas lights on it, or can turn lights on the top. And later
 * on we can add snow and more stuff"). Opened by the bulb button beside the
 * chat box in December.
 *
 * Friendly and calm (Ames 2026-11-30: no bulb icon, no corner brackets, no
 * green outline, no gradient buttons, "make it look really cool, but also
 * friendly"): a soft night-sky card with a string of lights draped across
 * its top edge, lighting up one after another as it opens.
 *
 *  - See the lit neuron: off to the lit cell (util/neuron_lights.ts).
 *  - Top bar lights: a switch for the string along the top bar alone.
 *  - Lights out / Turn the lights on: every light off, or all back on,
 *    the top bar's too.
 * More holiday things (snow, ...) go in as more rows. Escape or a click
 * outside closes it.
 */
import { ref, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps<{ lightsOff: boolean; barOff: boolean }>();
const emit = defineEmits({ visit: null, toggle: null, bar: null, close: null });
const goEl = ref<HTMLButtonElement | null>(null);
/** The bulbs on the card's string: clear Christmas colors (Ames 2026-11-30). */
const BULBS = ['#ffcf5c', '#ff4f74', '#3ee89a', '#4fb0ff', '#ff9440', '#c98bff', '#ffcf5c', '#ff4f74', '#3ee89a', '#4fb0ff', '#c98bff', '#ff9440', '#ffcf5c'];
/** Each bulb's place along the wire's dip, 0..1 across the card. */
const at = (n: number) => n / (BULBS.length - 1);
const dip = (t: number) => { const u = (t * 2) % 1; return 4 + 56 * u * (1 - u); };   // on the wire's two swags
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); emit('close'); } };
onMounted(() => { goEl.value?.focus(); window.addEventListener('keydown', onKey, true); });
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <teleport to="body">
    <div class="nge-glow-backdrop" @click.self="emit('close')">
      <div class="nge-glow" :class="{ 'nge-glow--dark': props.lightsOff }" role="dialog" aria-modal="true" aria-label="Holiday lights">
        <!-- the string across the card's top edge -->
        <div class="nge-glow-string" aria-hidden="true">
          <svg class="nge-glow-wire" viewBox="0 0 100 24" preserveAspectRatio="none">
            <path d="M0 4 Q25 32 50 4 Q75 32 100 4" />
          </svg>
          <i v-for="(c, n) in BULBS" :key="n" class="nge-glow-pip"
             :style="{ '--n': n, '--c': c, left: `${at(n) * 100}%`, top: `${dip(at(n))}px`, '--tilt': `${(at(n) * 2 % 1 - 0.5) * -40}deg` }"></i>
        </div>
        <button class="nge-glow-x" aria-label="Close" title="Close" @click="emit('close')">×</button>

        <div class="nge-glow-row nge-glow-tag" style="--i: 0">Holiday lights</div>
        <div class="nge-glow-row nge-glow-title" style="--i: 1">A neuron is all lit up!</div>
        <p class="nge-glow-row nge-glow-text" style="--i: 2">
          Warm white lights hang from branch to branch on a <b>pyramidal cell</b> in the Sandbox. Only in December.
        </p>

        <div class="nge-glow-row nge-glow-btns" style="--i: 3">
          <button ref="goEl" class="nge-glow-go" @click="emit('visit')">
            <span class="nge-glow-go-bulbs" aria-hidden="true"><i style="--c: #e8264f"></i><i style="--c: #129a55"></i><i style="--c: #1f6fe0"></i></span>
            See the lit neuron
          </button>
        </div>

        <div class="nge-glow-row nge-glow-opts" style="--i: 4">
          <button class="nge-glow-switch" role="switch" :aria-checked="!props.lightsOff && !props.barOff"
                  :disabled="props.lightsOff" @click="emit('bar')"
                  :title="props.lightsOff ? 'Turn the lights on first' : (props.barOff ? 'Hang the lights along the top bar' : 'Take down the top bar lights')">
            <span class="nge-glow-switch-label">Top bar lights</span>
            <span class="nge-glow-switch-track"><span class="nge-glow-switch-knob"></span></span>
          </button>
          <button class="nge-glow-out" @click="emit('toggle')">
            <!-- lights out: a bulb gone dark; lights on: a bulb lit -->
            <svg viewBox="0 0 16 22" width="12" height="17" aria-hidden="true">
              <path d="M8 1.2C10.8 5 13.6 8.7 13.6 12c0 3.1-2.5 5-5.6 5s-5.6-1.9-5.6-5C2.4 8.7 5.2 5 8 1.2z"
                    :fill="props.lightsOff ? '#ffd46b' : 'none'" :stroke="props.lightsOff ? '#ffd46b' : 'currentColor'" stroke-width="1.4" />
              <rect x="5" y="16.6" width="6" height="4.4" rx="1" fill="currentColor" opacity=".7" />
            </svg>
            {{ props.lightsOff ? 'Turn the lights on' : 'Lights out' }}
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style>
.nge-glow-backdrop {
  position: fixed; inset: 0; z-index: 20000; display: flex; align-items: center; justify-content: center;
  background: rgba(2, 4, 12, 0.5); animation: nge-glow-fade 240ms ease both;
}
@keyframes nge-glow-fade { from { opacity: 0; } to { opacity: 1; } }

.nge-glow {
  position: relative; width: 380px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 44px 24px 20px;
  border-radius: 18px;
  /* a clear winter night: deep blue, a soft warm light from the string above */
  background:
    radial-gradient(120% 60% at 50% 0%, rgba(255, 214, 140, 0.13), transparent 60%),
    linear-gradient(180deg, #121a33, #0b1024);
  border: 1px solid rgba(255, 255, 255, 0.07);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55), 0 2px 0 rgba(255, 255, 255, 0.04) inset;
  color: #dfe7f5; font-family: 'Inter', 'Segoe UI', sans-serif; font-size: 15px; line-height: 1.5; text-align: center;
  animation: nge-glow-in 460ms cubic-bezier(.2, 1.3, .4, 1) both;
}
.nge-glow--dark { background: radial-gradient(120% 60% at 50% 0%, rgba(160, 180, 230, 0.06), transparent 60%), linear-gradient(180deg, #10162b, #0a0e1f); }
@keyframes nge-glow-in { from { opacity: 0; transform: translateY(10px) scale(0.96); } to { opacity: 1; transform: none; } }

/* the string of lights draped across the top */
.nge-glow-string { position: absolute; left: 22px; right: 50px; top: 6px; height: 34px; pointer-events: none; }
.nge-glow-wire { position: absolute; inset: 0 0 auto 0; width: 100%; height: 24px; overflow: visible; }
.nge-glow-wire path { fill: none; stroke: rgba(140, 160, 190, 0.5); stroke-width: 1.3; vector-effect: non-scaling-stroke; }
.nge-glow-pip {
  position: absolute; width: 8px; height: 13px; margin-left: -4px; transform-origin: 50% 0; transform: rotate(var(--tilt));
  border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%;
  background: rgba(255, 255, 255, 0.1);
  animation: nge-glow-pip 420ms cubic-bezier(.2, 1.5, .4, 1) calc(250ms + var(--n) * 80ms) both,
             nge-glow-twinkle 3.6s ease-in-out calc(1.8s + var(--n) * 0.41s) infinite;
}
.nge-glow-pip::before { /* the socket */
  content: ''; position: absolute; left: 1.5px; top: -3px; width: 5px; height: 4px; border-radius: 1px; background: #5b6880;
}
@keyframes nge-glow-pip {
  0% { background: rgba(255, 255, 255, 0.1); }
  45% { background: #fff; box-shadow: 0 0 14px #fff; }
  100% { background: radial-gradient(circle at 45% 40%, #fff 0 14%, var(--c) 60%); box-shadow: 0 2px 8px var(--c), 0 0 16px color-mix(in srgb, var(--c) 55%, transparent); }
}
@keyframes nge-glow-twinkle { 50% { opacity: 0.75; } }
.nge-glow--dark .nge-glow-pip { animation: none; background: rgba(150, 165, 195, 0.22); box-shadow: none; }

.nge-glow-row { animation: nge-glow-row 380ms cubic-bezier(.16, 1, .3, 1) calc(160ms + var(--i) * 60ms) both; }
@keyframes nge-glow-row { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }

.nge-glow-tag { font-size: 11.5px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: #ffd27a; }
.nge-glow-title { margin-top: 2px; font-size: 21px; font-weight: 700; color: #fff; }
.nge-glow-text { margin: 8px 0 18px; color: #b9c6dc; font-size: 15px; }
.nge-glow-text b { color: #c99bff; font-weight: 600; white-space: nowrap; }

.nge-glow-x {
  position: absolute; top: 10px; right: 12px; z-index: 2; width: 28px; height: 28px; padding: 0; border-radius: 50%;
  font-size: 18px; line-height: 1; color: #8f9cb6; background: none; border: 0; cursor: pointer;
}
.nge-glow-x:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }

/* the main button: a lit bulb's warm gold, with its own little string of
   lights that glow brighter on hover (Ames 2026-11-30: the blue one
   "looks generic") */
.nge-glow-btns { display: flex; }
.nge-glow-go {
  flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 10px;
  font: inherit; font-size: 15.5px; font-weight: 700; padding: 11px 16px; border-radius: 999px; cursor: pointer;
  color: #2a1600; background: #ffd27a; border: 0;
  box-shadow: 0 0 0 1px rgba(255, 236, 190, 0.6) inset, 0 0 22px rgba(255, 200, 100, 0.35), 0 6px 16px rgba(0, 0, 0, 0.35);
  transition: background 0.15s, transform 0.15s, box-shadow 0.2s;
}
.nge-glow-go:hover { background: #ffdc92; transform: translateY(-1px); box-shadow: 0 0 0 1px rgba(255, 240, 200, 0.8) inset, 0 0 32px rgba(255, 205, 110, 0.6), 0 8px 20px rgba(0, 0, 0, 0.35); }
.nge-glow-go:active { transform: none; }
.nge-glow-go-bulbs { display: inline-flex; gap: 4px; align-items: flex-end; }
.nge-glow-go-bulbs i { width: 6px; height: 9px; border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%; background: var(--c); box-shadow: 0 0 4px var(--c); transition: box-shadow 0.2s; }
.nge-glow-go-bulbs i:nth-child(2) { transform: translateY(2px); }
.nge-glow-go:hover .nge-glow-go-bulbs i { box-shadow: 0 0 9px var(--c), 0 0 3px #fff; }

/* the quieter controls below it */
.nge-glow-opts { display: flex; gap: 10px; margin-top: 12px; }
.nge-glow-switch, .nge-glow-out {
  flex: 1 1 0; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  font: inherit; font-size: 14px; padding: 9px 12px; border-radius: 12px; cursor: pointer; white-space: nowrap;
  color: #dfe7f5; background: rgba(255, 255, 255, 0.06); border: 0;
  transition: background 0.15s;
}
.nge-glow-switch:hover:not(:disabled), .nge-glow-out:hover { background: rgba(255, 255, 255, 0.11); }
.nge-glow-switch { justify-content: space-between; }
.nge-glow-switch:disabled { opacity: 0.45; cursor: default; }
.nge-glow-switch-track {
  position: relative; width: 32px; height: 18px; border-radius: 9px; flex: 0 0 auto;
  background: rgba(255, 255, 255, 0.18); transition: background 0.2s;
}
.nge-glow-switch-knob {
  position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff;
  transition: transform 0.2s cubic-bezier(.3, 1.4, .5, 1);
}
.nge-glow-switch[aria-checked="true"] .nge-glow-switch-track { background: #ffc94d; box-shadow: 0 0 10px rgba(255, 201, 77, 0.5); }
.nge-glow-switch[aria-checked="true"] .nge-glow-switch-knob { transform: translateX(14px); }
.nge-glow-go:focus-visible, .nge-glow-switch:focus-visible, .nge-glow-out:focus-visible, .nge-glow-x:focus-visible { outline: 2px solid #ffe7a8; outline-offset: 2px; }

@media (prefers-reduced-motion: reduce) {
  .nge-glow, .nge-glow-backdrop, .nge-glow-row { animation: none; }
  .nge-glow-pip { animation: none; background: radial-gradient(circle at 45% 40%, #fff 0 14%, var(--c) 60%); box-shadow: 0 2px 8px var(--c); }
}
body.nge-calm .nge-glow-pip { animation: none; background: radial-gradient(circle at 45% 40%, #fff 0 14%, var(--c) 60%); box-shadow: 0 2px 8px var(--c); }
body.nge-calm .nge-glow--dark .nge-glow-pip, .nge-glow--dark .nge-glow-pip { background: rgba(150, 165, 195, 0.22); box-shadow: none; }
</style>
