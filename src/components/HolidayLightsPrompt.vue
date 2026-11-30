<script setup lang="ts">
/**
 * The holiday lights card (Ames 2026-11-30: "make this button have a pop-up,
 * sort of like the Smashing Pumpkins ones, that can take you to a neuron
 * that has Christmas lights on it, or can turn lights on the top. And later
 * on we can add snow and more stuff"). Opened by the bulb button beside the
 * chat box in December.
 *
 * Built as the pumpkin patch card is (PumpkinPatchPrompt.vue): the holopanel
 * surface, one lap of light round the border, corner brackets, rows that
 * settle in turn. Here in pine green and warm white, with a little string of
 * bulbs that light one after another. More holiday things (snow, ...) go in
 * as more rows of buttons. Escape or a click outside closes it.
 */
import { ref, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps<{ lightsOff: boolean }>();
const emit = defineEmits({ visit: null, toggle: null, close: null });
const goEl = ref<HTMLButtonElement | null>(null);
/** The bulbs along the card's string: deep, clear Christmas colors (Ames 2026-11-30: "these lights are not great colors"). */
const BULBS = ['#ffcf5c', '#ff3d6e', '#36f59a', '#45a8ff', '#ff8c2e', '#c77dff', '#ffcf5c', '#ff3d6e', '#36f59a', '#45a8ff', '#c77dff'];
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); emit('close'); } };
onMounted(() => { goEl.value?.focus(); window.addEventListener('keydown', onKey, true); });
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <teleport to="body">
    <div class="nge-glow-backdrop" @click.self="emit('close')">
      <div class="nge-glow" role="dialog" aria-modal="true" aria-label="Holiday lights">
        <span class="nge-glow-beam" aria-hidden="true"></span>
        <i class="nge-glow-brk tl" aria-hidden="true"></i><i class="nge-glow-brk tr" aria-hidden="true"></i>
        <i class="nge-glow-brk bl" aria-hidden="true"></i><i class="nge-glow-brk br" aria-hidden="true"></i>
        <button class="nge-glow-x" aria-label="Close" title="Close" @click="emit('close')">×</button>

        <div class="nge-glow-row nge-glow-head" style="--i: 0">
          <svg class="nge-glow-bulb" viewBox="0 0 24 32" aria-hidden="true">
            <defs><radialGradient id="nge-glow-glass" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#eafff2"/><stop offset=".45" stop-color="#4dff9a"/><stop offset="1" stop-color="#0f9a52"/></radialGradient></defs>
            <path d="M12 1.5C6.2 7.5 3.6 12.6 3.6 16.8c0 4.4 3.6 7.4 8.4 7.4s8.4-3 8.4-7.4c0-4.2-2.6-9.3-8.4-15.3z" fill="url(#nge-glow-glass)"/>
            <rect x="7.2" y="23.4" width="9.6" height="7" rx="1.6" fill="#a9b4c2"/>
            <path d="M7.2 26h9.6M7.2 28.3h9.6" stroke="#7d8896" stroke-width="1"/>
          </svg>
          <span>
            <span class="nge-glow-tag">Holiday lights</span>
            <span class="nge-glow-title">A neuron is all lit up!</span>
          </span>
        </div>
        <div class="nge-glow-row nge-glow-string" style="--i: 1" aria-hidden="true">
          <svg class="nge-glow-wire" viewBox="0 0 300 20" preserveAspectRatio="none"><path d="M0 2 Q75 18 150 6 T300 4" /></svg>
          <i v-for="(c, n) in BULBS" :key="n" class="nge-glow-pip" :style="{ '--n': n, '--c': c }"></i>
        </div>
        <p class="nge-glow-row nge-glow-text" style="--i: 2">
          Warm white lights hang from branch to branch on a <b>pyramidal cell</b> in the Sandbox. Only in December.
        </p>
        <div class="nge-glow-row nge-glow-btns" style="--i: 3">
          <button ref="goEl" class="nge-glow-go" @click="emit('visit')">See the lit neuron</button>
          <button class="nge-glow-no" @click="emit('toggle')">{{ props.lightsOff ? 'Turn the lights on' : 'Turn the lights off' }}</button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style>
@property --glow-beam { syntax: '<angle>'; initial-value: 0deg; inherits: false; }

.nge-glow-backdrop {
  position: fixed; inset: 0; z-index: 20000; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.5); animation: nge-glow-fade 240ms ease both;
}
@keyframes nge-glow-fade { from { opacity: 0; } to { opacity: 1; } }

.nge-glow {
  position: relative; width: 390px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 18px 20px 16px;
  border-radius: 12px;
  background:
    linear-gradient(180deg, rgba(77, 255, 154, 0.08), transparent 38%),
    linear-gradient(160deg, rgba(8, 20, 16, 0.97), rgba(9, 12, 22, 0.97));
  border: 1px solid rgba(77, 255, 154, 0.36);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.6), 0 0 28px rgba(77, 255, 154, 0.13), inset 0 1px 0 rgba(200, 255, 225, 0.22);
  color: #d8e2f0; font-family: 'Inter', 'Segoe UI', sans-serif; font-size: 15px; line-height: 1.5;
  animation: nge-glow-in 520ms cubic-bezier(.16, 1, .3, 1) both;
}
@keyframes nge-glow-in {
  0%   { opacity: 0; transform: translateY(8px) scale(0.82, 0.55); filter: blur(6px) brightness(2.4); clip-path: inset(40% 0 40% 0 round 12px); }
  20%  { opacity: 1; filter: blur(2px) brightness(1.8); }
  50%  { filter: blur(0) brightness(1.25); clip-path: inset(8% 0 8% 0 round 12px); }
  72%  { transform: translateY(0) scale(1.012); clip-path: inset(0 round 12px); }
  100% { opacity: 1; transform: none; filter: none; clip-path: inset(-40px round 12px); }
}
.nge-glow-beam {
  position: absolute; inset: -1px; border-radius: inherit; padding: 1.5px; pointer-events: none;
  background: conic-gradient(from var(--glow-beam), transparent 0 62%, rgba(77, 255, 154, 0.35) 78%, rgba(255, 241, 201, 0.95) 94%, #fff 98.5%, transparent 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
  filter: drop-shadow(0 0 5px rgba(77, 255, 154, 0.8));
  opacity: 0;
  animation: nge-glow-beam 950ms cubic-bezier(.45, 0, .2, 1) 140ms both;
}
@keyframes nge-glow-beam {
  0% { --glow-beam: 40deg; opacity: 0; } 12% { opacity: 1; } 80% { opacity: 1; } 100% { --glow-beam: 400deg; opacity: 0; }
}
.nge-glow-brk { position: absolute; width: 10px; height: 10px; pointer-events: none; border: 0 solid rgba(160, 255, 200, 0.85); opacity: 0; animation: nge-glow-brk 480ms cubic-bezier(.16, 1, .3, 1) 220ms both; }
.nge-glow-brk.tl { left: 0; top: 0; border-width: 1.5px 0 0 1.5px; --bx: -1; --by: -1; border-top-left-radius: 4px; }
.nge-glow-brk.tr { right: 0; top: 0; border-width: 1.5px 1.5px 0 0; --bx: 1; --by: -1; border-top-right-radius: 4px; }
.nge-glow-brk.bl { left: 0; bottom: 0; border-width: 0 0 1.5px 1.5px; --bx: -1; --by: 1; border-bottom-left-radius: 4px; }
.nge-glow-brk.br { right: 0; bottom: 0; border-width: 0 1.5px 1.5px 0; --bx: 1; --by: 1; border-bottom-right-radius: 4px; }
@keyframes nge-glow-brk {
  0% { opacity: 0; transform: translate(calc(var(--bx) * -4px), calc(var(--by) * -4px)); }
  60% { opacity: 1; transform: translate(calc(var(--bx) * 7px), calc(var(--by) * 7px)); }
  100% { opacity: 0.85; transform: translate(calc(var(--bx) * 4px), calc(var(--by) * 4px)); }
}
.nge-glow-row { animation: nge-glow-row 420ms cubic-bezier(.16, 1, .3, 1) calc(200ms + var(--i) * 75ms) both; }
@keyframes nge-glow-row { 0% { opacity: 0; transform: translateY(7px); filter: blur(3px); } 100% { opacity: 1; transform: none; filter: none; } }

.nge-glow-head { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
.nge-glow-bulb { width: 30px; height: 40px; flex: 0 0 auto; filter: drop-shadow(0 0 8px rgba(77, 255, 154, 0.7)); animation: nge-glow-sway 3s ease-in-out 900ms infinite; transform-origin: 50% 100%; }
@keyframes nge-glow-sway { 50% { transform: rotate(-6deg); } }
.nge-glow-tag { display: block; font-size: 12px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #6fd6a0; }
.nge-glow-title { display: block; font-size: 20px; font-weight: 700; color: #fff1c9; }

/* a little string of lights, lit one after another */
.nge-glow-string { position: relative; display: flex; justify-content: space-between; align-items: flex-start; height: 24px; margin: 0 4px 10px; }
.nge-glow-wire { position: absolute; left: 0; right: 0; top: 0; width: 100%; height: 20px; overflow: visible; }
.nge-glow-wire path { fill: none; stroke: rgba(120, 150, 140, 0.55); stroke-width: 1.4; vector-effect: non-scaling-stroke; }
.nge-glow-pip {
  position: relative; width: 9px; height: 13px; margin-top: calc(4px + 6px * sin(var(--n) * 0.57rad)); border-radius: 50% 50% 45% 45%;
  background: rgba(255, 255, 255, 0.12);
  animation: nge-glow-pip 420ms cubic-bezier(.2, 1.5, .4, 1) calc(380ms + var(--n) * 90ms) both,
             nge-glow-twinkle 3.4s ease-in-out calc(1.6s + var(--n) * 0.37s) infinite;
}
@keyframes nge-glow-pip {
  0% { background: rgba(255, 255, 255, 0.12); transform: scale(1); }
  40% { background: #fff; transform: scale(1.5); box-shadow: 0 0 12px #fff; }
  100% { background: radial-gradient(circle at 45% 38%, #fff 0 16%, var(--c) 58%); transform: scale(1); box-shadow: 0 0 4px var(--c), 0 0 12px var(--c); }
}
@keyframes nge-glow-twinkle { 50% { opacity: 0.78; } }

.nge-glow-text { margin: 0 0 16px; color: #d4dcea; font-size: 15.5px; }
.nge-glow-text b { color: #b98cff; font-weight: 600; white-space: nowrap; }
.nge-glow-x {
  position: absolute; top: 8px; right: 10px; z-index: 2; padding: 0 4px; font-size: 20px; line-height: 1;
  color: #9fbcae; background: none; border: 0; cursor: pointer;
}
.nge-glow-x:hover { color: #eafff2; }
.nge-glow-btns { display: flex; flex-direction: column; gap: 8px; }
/* Ice buttons (Ames 2026-11-30: "make the buttons look crystal? or like
   ice?"): clear frosted glass with cut facets that catch the light, and a
   glint that runs across once as the card opens and again on hover. */
.nge-glow-go, .nge-glow-no {
  position: relative; overflow: hidden; isolation: isolate;
  font: inherit; font-size: 15px; padding: 9px 14px; border-radius: 9px; cursor: pointer; white-space: nowrap;
  transition: transform 0.15s, box-shadow 0.2s, filter 0.2s;
}
.nge-glow-go {
  color: #062433; font-weight: 700; letter-spacing: 0.01em;
  background: linear-gradient(160deg, #f4fdff 0%, #c4efff 30%, #8fd8f7 55%, #b9ecff 78%, #effcff 100%);
  border: 1px solid rgba(255, 255, 255, 0.95);
  box-shadow: inset 0 1px 0 #fff, inset 0 -3px 8px rgba(40, 140, 200, 0.35), 0 0 18px rgba(140, 220, 255, 0.45);
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.6);
}
.nge-glow-no {
  color: #e4f6ff;
  background: linear-gradient(160deg, rgba(210, 245, 255, 0.16), rgba(120, 190, 235, 0.06) 55%, rgba(210, 245, 255, 0.12));
  border: 1px solid rgba(190, 235, 255, 0.5);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -2px 8px rgba(120, 200, 255, 0.12), 0 0 10px rgba(140, 220, 255, 0.12);
  -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
}
/* the cut facets */
.nge-glow-go::before, .nge-glow-no::before {
  content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background:
    linear-gradient(118deg, transparent 0 22%, rgba(255, 255, 255, 0.5) 23%, transparent 34%),
    linear-gradient(118deg, transparent 0 58%, rgba(255, 255, 255, 0.32) 59%, transparent 66%),
    linear-gradient(62deg, transparent 0 78%, rgba(255, 255, 255, 0.28) 79%, transparent 88%);
}
.nge-glow-no::before { opacity: 0.45; }
/* the glint */
.nge-glow-go::after, .nge-glow-no::after {
  content: ''; position: absolute; top: -20%; bottom: -20%; left: -40%; width: 30%; z-index: -1; pointer-events: none;
  background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.85), transparent);
  transform: translateX(-120%) skewX(-18deg); opacity: 0;
  animation: nge-glow-glint 1.1s cubic-bezier(.3, 0, .2, 1) 900ms both;
}
.nge-glow-no::after { animation-delay: 1050ms; background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.4), transparent); }
.nge-glow-go:hover::after, .nge-glow-no:hover::after { animation: nge-glow-glint 0.9s cubic-bezier(.3, 0, .2, 1) both; }
@keyframes nge-glow-glint { 0% { transform: translateX(0) skewX(-18deg); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateX(560%) skewX(-18deg); opacity: 0; } }
.nge-glow-go:hover { filter: brightness(1.06); box-shadow: inset 0 1px 0 #fff, inset 0 -3px 8px rgba(40, 140, 200, 0.35), 0 0 26px rgba(150, 225, 255, 0.7); }
.nge-glow-no:hover { background: linear-gradient(160deg, rgba(210, 245, 255, 0.24), rgba(120, 190, 235, 0.1) 55%, rgba(210, 245, 255, 0.18)); border-color: rgba(210, 245, 255, 0.75); }
.nge-glow-go:active, .nge-glow-no:active { transform: translateY(1px); }
.nge-glow-go:focus-visible, .nge-glow-no:focus-visible { outline: 2px solid #eafcff; outline-offset: 2px; }

@media (prefers-reduced-motion: reduce) {
  .nge-glow, .nge-glow-backdrop, .nge-glow-row, .nge-glow-brk, .nge-glow-bulb { animation: none; }
  .nge-glow-brk { opacity: 0.85; transform: translate(calc(var(--bx) * 4px), calc(var(--by) * 4px)); }
  .nge-glow-beam { display: none; }
  .nge-glow-go::after, .nge-glow-no::after { display: none; }
  .nge-glow-pip { animation: none; background: radial-gradient(circle at 45% 38%, #fff 0 16%, var(--c) 58%); box-shadow: 0 0 4px var(--c), 0 0 12px var(--c); }
}
body.nge-calm .nge-glow-pip { animation: none; background: radial-gradient(circle at 45% 38%, #fff 0 16%, var(--c) 58%); box-shadow: 0 0 4px var(--c), 0 0 12px var(--c); }
body.nge-calm .nge-glow-bulb { animation: none; }
body.nge-calm .nge-glow-go::after, body.nge-calm .nge-glow-no::after { display: none; }
</style>
