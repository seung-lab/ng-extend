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
 *  - Today's door and The Magical Forest (once the forest is open), The
 *    Neuron Menorah, The Fly Tree: each a share link in a new tab (Ames
 *    2026-12-06: the popup with a tile for each place).
 *  - The Big Tree: off to the decked MEC cell (util/holiday_trees.ts).
 *  - The Sandbox neuron: off to the lit cell there.
 *  - Send it to friends and family: copies a link (?tree) that opens anyone
 *    straight on the tree, with no account; the one public way in to Pyr.
 *  - Top bar lights: a switch for the string along the top bar alone.
 *  - Rainbow lights: the neuron's string in rainbow colors, or warm white.
 *  - Snow: in the last week of December, a switch for the snow at the neuron.
 *  - Lights out / Turn the lights on: every light off, or all back on,
 *    the top bar's too.
 * More holiday things go in as more rows. Escape or a click
 * outside closes it (no close button: Ames 2026-11-30).
 */
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { FOREST_FIRST, FOREST_LAST, FOREST_OPEN, forestToday } from '../util/forest';
import { hanukkahNight, hanukkahNow } from '../util/season';
// The two trees wear their datasets' emblems, the ones under Datasets Unlocked on a profile (Ames 2026-12-06: "those are not the dataset icons").
import thumbMec from '../images/datasets/mec.png';
import thumbFlywire from '../images/datasets/flywire.png';
// The forest and the menorah wear pictures of themselves (Ames 2026-12-06).
import forestArt from '../../static/images/holidays/forest-tile.jpg';
import menorahArt from '../../static/images/holidays/menorah-tile.jpg';
import { flurriesOn, setFlurries } from '../util/flurry';

const props = defineProps<{ lightsOff: boolean; barOff: boolean; snowOff: boolean | null; white: boolean }>();
const emit = defineEmits({ visit: null, tree: null, toggle: null, bar: null, rainbow: null, snow: null, close: null });
const goEl = ref<HTMLElement | null>(null);
/** A link that opens anyone straight on the big tree (Ames 2026-12-01). */
const copied = ref(false);
function copyLink() {
  const url = `${location.origin}/?tree`;
  const done = () => { copied.value = true; setTimeout(() => { copied.value = false; }, 2000); };
  try { navigator.clipboard.writeText(url).then(done, () => { window.prompt('Copy this link', url); }); } catch { window.prompt('Copy this link', url); }
}
/** Today's door in the forest: the day of December, while its cells are arriving. */
const today = forestToday();
const doorDay = FOREST_OPEN && today >= FOREST_FIRST && today <= FOREST_LAST ? today : 0;
/** The colored lights round the little door's arch: up one side, over, and down the other. */
const DOOR_W = 54, DOOR_H = 72;
const doorLights = (() => {
  const R = DOOR_W / 2, out: { x: number; y: number; c: string }[] = [], C = ['#ff4f74', '#ffcf5c', '#3ee89a', '#4fb0ff', '#c98bff', '#ff9440'];
  const add = (x: number, y: number) => out.push({ x, y, c: C[out.length % C.length] });
  for (let i = 0; i < 3; i++) add(0, DOOR_H - 6 - i * (DOOR_H - R - 6) / 2.6);
  for (let i = 1; i < 7; i++) { const a = Math.PI - i * Math.PI / 7; add(R + R * Math.cos(a), R - R * Math.sin(a)); }
  for (let i = 0; i < 3; i++) add(DOOR_W, R + 4 + i * (DOOR_H - R - 6) / 2.6);
  return out;
})();
/** The menorah's tile: the night it is. */
const night = hanukkahNight();
const menorahLine = hanukkahNow() && night ? `Night ${night}. Light a candle` : 'Light all eight candles';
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

        <div class="nge-glow-row nge-glow-tag" style="--i: 0">Holiday lights</div>
        <div class="nge-glow-row nge-glow-title" style="--i: 1">The neurons are all lit up!</div>
        <p class="nge-glow-row nge-glow-text" style="--i: 2">
          {{ FOREST_OPEN ? 'Four places to visit this December. A new cell arrives in the forest every day.' : 'Three places to visit this December.' }}
        </p>

        <!-- The places (Ames 2026-12-06: "build ... the lightbulb popup"): today's door on top, then a tile each. -->
        <div class="nge-glow-row nge-glow-tiles" style="--i: 3">
          <a v-if="doorDay" class="nge-glow-tile nge-glow-today" :href="`/?tree=forest&day=${doorDay}`" target="_blank" rel="noopener" @click="emit('close')">
            <!-- a little front door in the snow, lights round its arch, as in the day's notification -->
            <span class="nge-glow-door" aria-hidden="true">
              <span class="nge-glow-door-leaf"><i class="nge-glow-wreath"></i><em>{{ doorDay }}</em></span>
              <i v-for="(l, n) in doorLights" :key="n" class="nge-glow-door-light" :style="{ left: `${l.x}px`, top: `${l.y}px`, '--c': l.c, '--n': n }"></i>
            </span>
            <span class="nge-glow-today-words"><b>Open today's door</b><span>December {{ doorDay }}: a new neuron joined the Magical Forest</span></span>
            <span class="nge-glow-today-go" aria-hidden="true">›</span>
          </a>
          <a v-if="FOREST_OPEN" class="nge-glow-tile nge-glow-scene" href="/?tree=forest" target="_blank" rel="noopener" @click="emit('close')"
             :style="{ backgroundImage: `linear-gradient(180deg, rgba(8, 14, 34, 0) 30%, rgba(8, 14, 34, 0.9) 100%), url(${forestArt})` }">
            <i class="nge-glow-new">New</i>
            <b>The Magical Forest</b><span>Every cell so far, at its true size</span>
          </a>
          <a class="nge-glow-tile nge-glow-wide" href="/?tree=menorah" target="_blank" rel="noopener" @click="emit('close')">
            <i class="nge-glow-new">New</i>
            <img class="nge-glow-pic" :src="menorahArt" alt="">
            <span><b>The Neuron Menorah</b><span>{{ menorahLine }}</span></span>
          </a>
          <button ref="goEl" class="nge-glow-tile" @click="emit('tree')">
            <img class="nge-glow-thumb" :src="thumbMec" alt="">
            <b>The Big Tree</b><span>A mouse pyramidal cell</span>
          </button>
          <a class="nge-glow-tile" href="/?tree=fly" target="_blank" rel="noopener" @click="emit('close')">
            <img class="nge-glow-thumb" :src="thumbFlywire" alt="">
            <b>The Fly Tree</b><span>CT1 from FlyWire</span>
          </a>
        </div>

        <!-- The share link (Ames 2026-12-06: "make it clearer that this is the ONLY public viewable neuron link
             from Pyr? Send to friends and family"). -->
        <div class="nge-glow-row nge-glow-share" style="--i: 4">
          <span class="nge-glow-share-words"><b>Send it to friends and family</b><span>The tree link is the one part of Pyr anyone can open, with no account.</span></span>
          <button class="nge-glow-share-btn" @click="copyLink">{{ copied ? 'Link copied!' : 'Copy the link' }}</button>
        </div>

        <div class="nge-glow-row nge-glow-opts" style="--i: 5">
          <button class="nge-glow-out" @click="emit('visit')">Visit the Sandbox neuron</button>
          <button class="nge-glow-switch" role="switch" :aria-checked="!props.lightsOff && !props.barOff"
                  :disabled="props.lightsOff" @click="emit('bar')"
                  :title="props.lightsOff ? 'Turn the lights on first' : (props.barOff ? 'Hang the lights along the top bar' : 'Take down the top bar lights')">
            <span class="nge-glow-switch-label">Top bar lights</span>
            <span class="nge-glow-switch-track"><span class="nge-glow-switch-knob"></span></span>
          </button>
          <button class="nge-glow-switch" role="switch" :aria-checked="!props.lightsOff && !props.white"
                  :disabled="props.lightsOff" @click="emit('rainbow')"
                  :title="props.lightsOff ? 'Turn the lights on first' : (props.white ? 'Rainbow colors on the neuron' : 'Warm white lights on the neuron')">
            <span class="nge-glow-switch-label">Rainbow lights</span>
            <span class="nge-glow-switch-track"><span class="nge-glow-switch-knob"></span></span>
          </button>
          <button v-if="props.snowOff !== null" class="nge-glow-switch" role="switch" :aria-checked="!props.lightsOff && !props.snowOff"
                  :disabled="props.lightsOff" @click="emit('snow')"
                  :title="props.lightsOff ? 'Turn the lights on first' : (props.snowOff ? 'Let it snow at the decked neuron' : 'Clear the snow')">
            <span class="nge-glow-switch-label">Snow</span>
            <span class="nge-glow-switch-track"><span class="nge-glow-switch-knob"></span></span>
          </button>
          <!-- Snow flurries across the game, now and then (Ames 2026-12-06). -->
          <button class="nge-glow-switch" role="switch" :aria-checked="flurriesOn" @click="setFlurries(!flurriesOn)"
                  :title="flurriesOn ? 'Stop the snow flurries' : 'A snow flurry now, and another every few minutes'">
            <span class="nge-glow-switch-label"><span aria-hidden="true">❄</span> Snow flurries</span>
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
  position: relative; width: 440px; max-width: calc(100vw - 32px); max-height: calc(100dvh - 24px); overflow-y: auto; box-sizing: border-box; padding: 44px 24px 20px;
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
.nge-glow-string { position: absolute; left: 22px; right: 22px; top: 6px; height: 34px; pointer-events: none; }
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


/* the main button (Ames 2026-11-30: "can you make the button beautiful?"):
   a pill of warm light. At rest a thin gold rim and a soft glow inside;
   on hover a bead of light runs round the rim and the inside warms; a press
   gives a little squeeze and a ring of light spreads from the fingertip. */
@property --glow-run { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
.nge-glow-btns { display: flex; }
.nge-glow-go {
  flex: 1; position: relative; overflow: hidden; isolation: isolate;
  padding: 13px 18px; border-radius: 999px; border: 0; cursor: pointer;
  font: inherit; font-size: 15.5px; font-weight: 600; letter-spacing: 0.02em; color: #ffe6b3;
  background: radial-gradient(120% 140% at 50% 120%, rgba(255, 190, 80, 0.28), rgba(255, 190, 80, 0.08) 70%);
  box-shadow: inset 0 0 0 1px rgba(255, 210, 130, 0.5), inset 0 1px 0 rgba(255, 245, 220, 0.18), 0 0 24px rgba(255, 185, 70, 0.18);
  transition: transform 0.25s cubic-bezier(.3, 1.6, .5, 1), box-shadow 0.3s, color 0.3s, background 0.3s;
}
/* the bead of light round the rim */
.nge-glow-go::before {
  content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 1.5px; pointer-events: none; z-index: 1;
  background: conic-gradient(from var(--glow-run), transparent 0 70%, rgba(255, 220, 150, 0.9) 88%, #fff 96%, transparent 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
  opacity: 0; transition: opacity 0.3s;
}
.nge-glow-go-label { position: relative; z-index: 2; }
.nge-glow-go:hover {
  color: #fff8e8;
  background: radial-gradient(120% 140% at 50% 120%, rgba(255, 196, 90, 0.45), rgba(255, 190, 80, 0.14) 72%);
  box-shadow: inset 0 0 0 1px rgba(255, 220, 150, 0.7), inset 0 1px 0 rgba(255, 245, 220, 0.25), 0 0 34px rgba(255, 190, 80, 0.38);
  transform: translateY(-1px);
}
.nge-glow-go:hover::before { opacity: 1; animation: nge-glow-run 2.2s linear infinite; }
@keyframes nge-glow-run { to { --glow-run: 360deg; } }
.nge-glow-go:active { transform: scale(0.97); transition-duration: 0.08s; }
/* the ring of light from the press */
.nge-glow-go::after {
  content: ''; position: absolute; left: var(--px, 50%); top: var(--py, 50%); width: 12px; height: 12px; margin: -6px 0 0 -6px;
  border-radius: 50%; pointer-events: none; z-index: 0; opacity: 0;
  background: radial-gradient(circle, rgba(255, 240, 200, 0.9), rgba(255, 200, 100, 0.35) 45%, transparent 70%);
}
.nge-glow-go--pop::after { animation: nge-glow-pop 0.6s cubic-bezier(.2, .8, .3, 1) both; }
@keyframes nge-glow-pop { 0% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(40); } }

/* the places: a tile each, today's door across the top */
.nge-glow-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.nge-glow .nge-glow-tile { position: relative; display: block; box-sizing: border-box; min-width: 0; padding: 13px 12px 12px; border-radius: 14px; text-align: left; text-decoration: none; cursor: pointer;
  font: inherit; color: #dfe7f5; background-color: rgba(255, 255, 255, 0.05); border: 0; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.09);
  transition: background 0.15s, box-shadow 0.15s, transform 0.2s cubic-bezier(.3, 1.6, .5, 1); }
.nge-glow .nge-glow-tile:hover { background-color: rgba(255, 255, 255, 0.1); box-shadow: inset 0 0 0 1px rgba(255, 210, 130, 0.55); transform: translateY(-1px); }
.nge-glow .nge-glow-tile:active { transform: scale(0.98); }
.nge-glow-tile:focus-visible { outline: 2px solid #ffe7a8; outline-offset: 2px; }
.nge-glow-em { display: block; font-size: 25px; line-height: 32px; height: 32px; }
.nge-glow-thumb { display: block; width: 44px; height: 44px; object-fit: contain; }   /* no glow (Ames 2026-12-06) */
.nge-glow-tile b { display: block; margin-top: 8px; font-size: 15px; font-weight: 700; color: #fff; }
.nge-glow-tile b + span { display: block; margin-top: 2px; font-size: 12.5px; line-height: 1.35; color: #9fb0cf; }
/* the forest: a picture of it behind its name; the menorah: its picture beside its name */
.nge-glow .nge-glow-scene { grid-column: 1 / -1; min-height: 132px; display: flex; flex-direction: column; justify-content: flex-end; background-size: cover; background-position: 50% 40%; box-shadow: inset 0 0 0 1px rgba(160, 200, 255, 0.28); }
.nge-glow .nge-glow-scene:hover { box-shadow: inset 0 0 0 1px rgba(255, 210, 130, 0.7), 0 0 22px rgba(120, 180, 255, 0.25); }
.nge-glow-scene b, .nge-glow-scene b + span { text-shadow: 0 1px 6px #000; }
.nge-glow-scene b + span { color: #d5e2f7; }
.nge-glow .nge-glow-wide { grid-column: 1 / -1; display: flex; align-items: center; gap: 14px; padding: 8px 12px 8px 8px; }
.nge-glow-wide b { margin: 0; }
.nge-glow-pic { flex: 0 0 auto; width: 92px; height: 80px; object-fit: cover; border-radius: 10px; background: #000; box-shadow: 0 0 0 1px rgba(255, 210, 130, 0.3); }
.nge-glow-new { position: absolute; right: 10px; top: 10px; padding: 2px 8px; border-radius: 999px; background: #3ee89a; color: #04210f; font: 800 10.5px 'Inter', sans-serif; letter-spacing: 0.08em; text-transform: uppercase; }
/* today's door (Ames 2026-12-06: "that yellow bar is not gonna fly", then "this needs to look better"):
   a winter night with a soft aurora, snow on the ground, and a little lit front door with a wreath. */
.nge-glow .nge-glow-today { grid-column: 1 / -1; display: flex; align-items: center; gap: 18px; overflow: hidden; min-height: 104px; padding: 12px 14px 12px 22px;
  background:
    radial-gradient(90px 80px at 49px 62%, rgba(255, 190, 90, 0.5), transparent 70%),
    radial-gradient(60% 90% at 78% -20%, rgba(70, 255, 190, 0.2), transparent 70%),
    radial-gradient(50% 80% at 40% -30%, rgba(150, 120, 255, 0.22), transparent 70%),
    linear-gradient(180deg, #060b22 0%, #0b1b48 60%, #14356c 100%);
  box-shadow: inset 0 0 0 1px rgba(255, 215, 140, 0.6), 0 0 26px rgba(255, 185, 70, 0.18); }
.nge-glow .nge-glow-today::before { /* stars */ content: ''; position: absolute; inset: 0; pointer-events: none; opacity: 0.8;
  background-image: radial-gradient(1.4px 1.4px at 34% 18%, #fff 50%, transparent 52%), radial-gradient(1.2px 1.2px at 52% 34%, #cfe6ff 50%, transparent 52%), radial-gradient(1.6px 1.6px at 66% 14%, #ffe9b0 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 81% 40%, #fff 50%, transparent 52%), radial-gradient(1.4px 1.4px at 93% 20%, #fff 50%, transparent 52%), radial-gradient(1.2px 1.2px at 44% 58%, #fff 50%, transparent 52%); }
.nge-glow .nge-glow-today::after { /* the snow it stands on */ content: ''; position: absolute; left: -10%; right: -10%; bottom: -34px; height: 52px; border-radius: 50%; pointer-events: none;
  background: radial-gradient(ellipse at 22% 0%, #fff6e0 0%, #e3f0ff 30%, #a9c9ef 100%); }
.nge-glow .nge-glow-today:hover { box-shadow: inset 0 0 0 1px rgba(255, 232, 180, 0.95), 0 0 34px rgba(255, 190, 80, 0.4); }
.nge-glow-door { position: relative; z-index: 1; flex: 0 0 auto; width: 54px; height: 72px; margin-bottom: 2px; }
.nge-glow-door-leaf { position: absolute; inset: 0; box-sizing: border-box; border-radius: 27px 27px 3px 3px; border: 3px solid #f2f8ff; border-bottom-width: 0;
  background: radial-gradient(95% 75% at 50% 62%, #fffbe6 0%, #ffe08a 40%, #ffb347 78%, #e88a2a 100%); box-shadow: inset 0 0 0 1.5px #b8641a, 0 0 22px 4px rgba(255, 184, 71, 0.55);
  display: flex; flex-direction: column; align-items: center; transition: transform 0.35s cubic-bezier(.3, 1.4, .5, 1); transform-origin: 0 50%; }
.nge-glow-today:hover .nge-glow-door-leaf { transform: perspective(160px) rotateY(-24deg); }
.nge-glow-wreath { margin-top: 7px; width: 17px; height: 17px; box-sizing: border-box; border-radius: 50%; border: 4.5px solid #1f9a55; box-shadow: 0 0 0 1px #14713d, 0 6px 0 -4.5px #e8324f; }
.nge-glow-door-leaf em { margin-top: 3px; font: 800 23px/1 'Inter', sans-serif; font-style: normal; color: #3a1c02; }
.nge-glow-door-light { position: absolute; width: 6px; height: 6px; margin: -3px 0 0 -3px; border-radius: 50%; background: var(--c); box-shadow: 0 0 7px 1.5px var(--c);
  animation: nge-glow-twinkle 2.8s ease-in-out calc(var(--n) * 0.23s) infinite; }
.nge-glow-today-words { position: relative; z-index: 1; min-width: 0; }
.nge-glow-today b { margin: 0; font: 700 16.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.06em; color: #ffe6b3; text-shadow: 0 0 14px rgba(255, 180, 70, 0.55), 0 1px 6px #000; }
.nge-glow-today b + span { margin-top: 4px; color: #d5e2f7; text-shadow: 0 1px 6px #000; }
.nge-glow-today-go { position: relative; z-index: 1; margin-left: auto; flex: 0 0 auto; width: 30px; height: 30px; border-radius: 50%; text-align: center; font: 700 22px/27px 'Inter', sans-serif; color: #1a1002;
  background: #ffd27a; box-shadow: 0 0 14px rgba(255, 200, 100, 0.6); transition: transform 0.2s; }
.nge-glow-today:hover .nge-glow-today-go { transform: translateX(3px); }
body.nge-calm .nge-glow-door-light { animation: none; }
@media (prefers-reduced-motion: reduce) { .nge-glow-door-light { animation: none; } .nge-glow-door-leaf { transition: none; } }
@media (max-width: 380px) { .nge-glow-tiles { grid-template-columns: 1fr; } }

/* the share strip: the one public way in */
.nge-glow-share { display: flex; align-items: center; gap: 12px; margin-top: 12px; padding: 11px 12px 11px 14px; border-radius: 14px; text-align: left;
  background: rgba(126, 202, 255, 0.08); box-shadow: inset 0 0 0 1px rgba(126, 202, 255, 0.3); }
.nge-glow-share-words { flex: 1; min-width: 0; }
.nge-glow-share-words b { display: block; font-size: 14.5px; font-weight: 700; color: #fff; }
.nge-glow-share-words b + span { display: block; margin-top: 2px; font-size: 12.5px; line-height: 1.35; color: #a9bddc; }
.nge-glow .nge-glow-share-btn { flex: 0 0 auto; font: inherit; font-size: 13.5px; font-weight: 700; padding: 9px 14px; border-radius: 999px; border: 0; cursor: pointer; white-space: nowrap;
  color: #06101f; background: #7ecaff; box-shadow: 0 0 14px rgba(126, 202, 255, 0.35); transition: background 0.15s, transform 0.2s; }
.nge-glow .nge-glow-share-btn:hover { background: #a6dbff; transform: translateY(-1px); }
.nge-glow-share-btn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

/* the quieter controls below it */
.nge-glow-opts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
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
.nge-glow-go:focus-visible { outline: 2px solid #fff3cf; outline-offset: 3px; }
.nge-glow-switch:focus-visible, .nge-glow-out:focus-visible { outline: 2px solid #ffe7a8; outline-offset: 2px; }

@media (prefers-reduced-motion: reduce) {
  .nge-glow, .nge-glow-backdrop, .nge-glow-row { animation: none; }
  .nge-glow-go::before, .nge-glow-go::after { animation: none !important; }
  .nge-glow-pip { animation: none; background: radial-gradient(circle at 45% 40%, #fff 0 14%, var(--c) 60%); box-shadow: 0 2px 8px var(--c); }
}
body.nge-calm .nge-glow-pip { animation: none; background: radial-gradient(circle at 45% 40%, #fff 0 14%, var(--c) 60%); box-shadow: 0 2px 8px var(--c); }
body.nge-calm .nge-glow--dark .nge-glow-pip, .nge-glow--dark .nge-glow-pip { background: rgba(150, 165, 195, 0.22); box-shadow: none; }
</style>
