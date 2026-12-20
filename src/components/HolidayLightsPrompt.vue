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
 *  - The Big Tree: its share link (?tree) in a new tab, the decked MEC cell (util/holiday_trees.ts).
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
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { FOREST_FIRST, FOREST_LAST, FOREST_OPEN, forestNewestDay, forestToday } from '../util/forest';
// The two trees wear their datasets' emblems, the ones under Datasets Unlocked on a profile (Ames 2026-12-06: "those are not the dataset icons").
import thumbMec from '../images/datasets/mec.png';
import thumbFlywire from '../images/datasets/flywire.png';
// The forest wears a picture of itself (Ames 2026-12-06). The menorah has no tile here: its link stays, but the game
// does not point to it (Ames 2026-12-07).
import forestArt from '../../static/images/holidays/forest-tile.jpg';
import frameArt from '../../static/images/advent-door/frame.png';
import leafL from '../../static/images/advent-door/leaf-left.png';
import leafR from '../../static/images/advent-door/leaf-right.png';
import { flurriesOn, setFlurries } from '../util/flurry';

const props = defineProps<{ lightsOff: boolean; barOff: boolean; snowOff: boolean | null; white: boolean }>();
const emit = defineEmits({ visit: null, tree: null, toggle: null, bar: null, rainbow: null, snow: null, close: null });
const goEl = ref<HTMLElement | null>(null);
/** The card takes the focus as it opens, so no tile wears a ring it was not given (Ames 2026-12-06: "why is there gold around the big tree"). */
const cardEl = ref<HTMLElement | null>(null);
/** A link that opens anyone straight on the big tree (Ames 2026-12-01). */
const copied = ref(false);
function copyLink() {
  const url = `${location.origin}/?tree`;
  const done = () => { copied.value = true; setTimeout(() => { copied.value = false; }, 2000); };
  try { navigator.clipboard.writeText(url).then(done, () => { window.prompt('Copy this link', url); }); } catch { window.prompt('Copy this link', url); }
}
/** The door in the forest: the newest day of December whose cell has arrived. That is today's, unless today's cell
 *  is still being made: then the door is the last one before it, and it does not say "today" (report 722, toknow
 *  2026-12-08: "Calender says 8th cell is ready, but only 7 cells as I open"). */
const today = forestToday();
const inSeason = FOREST_OPEN && today >= FOREST_FIRST && today <= FOREST_LAST;
const doorDay = ref(inSeason ? today : 0);
const doorKnown = ref(false);
if (inSeason) void forestNewestDay().then(d => { if (d) { doorDay.value = d; doorKnown.value = true; } });
const doorIsToday = computed(() => doorDay.value === today);
/** A press on today's door (Ames 2026-12-06: "think of a great click animation"): the doors fly open, light and
 *  sparks burst out across the tile, and then the day's cell opens in a new tab. */
const doorOpening = ref(false);
function openDoor(e: MouseEvent) {
  const calm = document.body.classList.contains('nge-calm') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (calm || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) { emit('close'); return; }   // the link as it is
  e.preventDefault();
  if (doorOpening.value) return;
  doorOpening.value = true;
  const url = `${location.origin}/?tree=forest&day=${doorDay.value}`;
  setTimeout(() => {
    // a new tab only: the game stays as it is behind the card (Ames 2026-12-06)
    const w = window.open(url, '_blank');
    if (w) { try { w.opener = null; } catch { /* its own business */ } }
    emit('close');
  }, 820);
}
/** The week of little doors on the calendar's tile, today's in the middle where the month allows. */
const calDays = computed(() => {
  const C = ['#ff4f74', '#ffcf5c', '#3ee89a', '#4fb0ff', '#c98bff', '#ff9440'];
  const first = Math.max(FOREST_FIRST, Math.min(doorDay.value - 3, FOREST_LAST - 6));
  return Array.from({ length: 7 }, (_, k) => ({ day: first + k, c: C[(first + k) % C.length] }));
});
/** The bulbs on the card's string: clear Christmas colors (Ames 2026-11-30). */
const BULBS = ['#ffcf5c', '#ff4f74', '#3ee89a', '#4fb0ff', '#ff9440', '#c98bff', '#ffcf5c', '#ff4f74', '#3ee89a', '#4fb0ff', '#c98bff', '#ff9440', '#ffcf5c'];
/** Each bulb's place along the wire's dip, 0..1 across the card. */
const at = (n: number) => n / (BULBS.length - 1);
const dip = (t: number) => { const u = (t * 2) % 1; return 4 + 56 * u * (1 - u); };   // on the wire's two swags
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); emit('close'); } };
onMounted(() => { cardEl.value?.focus(); window.addEventListener('keydown', onKey, true); });
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <teleport to="body">
    <div class="nge-glow-backdrop" @click.self="emit('close')">
      <div ref="cardEl" tabindex="-1" class="nge-glow" :class="{ 'nge-glow--dark': props.lightsOff }" role="dialog" aria-modal="true" aria-label="Holiday lights">
        <!-- the string across the card's top edge -->
        <div class="nge-glow-string" aria-hidden="true">
          <svg class="nge-glow-wire" viewBox="0 0 100 24" preserveAspectRatio="none">
            <path d="M0 4 Q25 32 50 4 Q75 32 100 4" />
          </svg>
          <i v-for="(c, n) in BULBS" :key="n" class="nge-glow-pip"
             :style="{ '--n': n, '--c': c, left: `${at(n) * 100}%`, top: `${dip(at(n))}px`, '--tilt': `${(at(n) * 2 % 1 - 0.5) * -40}deg` }"></i>
        </div>

        <div class="nge-glow-row nge-glow-tag" style="--i: 0">Holiday lights</div>
        <!-- No line of text under the title (Ames 2026-12-06). -->
        <div class="nge-glow-row nge-glow-title nge-glow-title--cal" style="--i: 1">The neurons are all lit up!</div>

        <!-- The places (Ames 2026-12-06: "build ... the lightbulb popup"): today's door on top, then a tile each. -->
        <div class="nge-glow-row nge-glow-tiles" style="--i: 3">
          <!-- The Pyr Advent Calendar (Ames 2026-12-06: "this needs more STYLE"): her door, glowing; the week's doors
               along the bottom, each opened one a way back to its cell, today's the bright one. -->
          <div v-if="doorDay" class="nge-glow-tile nge-glow-today">
            <a class="nge-glow-cal-head" :class="{ 'nge-glow-cal-head--open': doorOpening }" :href="`/?tree=forest&day=${doorDay}`" target="_blank" rel="noopener" @click="openDoor">
              <!-- her door in layers: the light behind (only once the doors part), the two leaves, the frame over them, and the sparks of a press -->
              <span class="nge-glow-cal-place" aria-hidden="true"><span class="nge-glow-cal-door">
                <span class="nge-glow-cal-light"></span>
                <img class="nge-glow-cal-leaf nge-glow-cal-leaf--l" :src="leafL" alt="">
                <img class="nge-glow-cal-leaf nge-glow-cal-leaf--r" :src="leafR" alt="">
                <img class="nge-glow-cal-frame" :src="frameArt" alt="">
                <i v-for="n in 12" :key="n" class="nge-glow-cal-spark" :style="{ '--a': `${n * 30 + (n % 2) * 11}deg`, '--r': `${30 + (n * 37) % 26}px`, '--d': `${(n % 4) * 40}ms` }"></i>
              </span></span>
              <span class="nge-glow-today-words"><span class="nge-glow-cal-kicker">{{ doorKnown ? `December ${doorDay}` : 'December' }}</span><b>Pyr Advent Calendar</b><span>{{ !doorKnown ? `A neuron is waiting behind the door` : doorIsToday && doorDay === 24 ? `A candlelit neuron for Christmas Eve` : doorIsToday ? `Today's neuron is waiting behind the door` : `The newest neuron is waiting behind the door` }}</span></span>
            </a>
            <span class="nge-glow-cal">
              <template v-for="d in calDays" :key="d.day">
                <a v-if="d.day <= doorDay" :href="`/?tree=forest&day=${d.day}`" target="_blank" rel="noopener" @click="emit('close')"
                   :class="{ 'nge-glow-cal--open': d.day < doorDay, 'nge-glow-cal--today': d.day === doorDay }"
                   :title="d.day === doorDay ? (doorIsToday ? `Open today's door` : `Open the newest door`) : `See December ${d.day}'s neuron again`">{{ d.day }}</a>
                <i v-else :title="d.day <= today ? `December ${d.day}: on its way` : `December ${d.day}: not yet`">{{ d.day }}</i>
              </template>
            </span>
          </div>
          <a v-if="FOREST_OPEN" class="nge-glow-tile nge-glow-scene" href="/?tree=forest" target="_blank" rel="noopener" @click="emit('close')"
             :style="{ backgroundImage: `linear-gradient(180deg, rgba(8, 14, 34, 0) 30%, rgba(8, 14, 34, 0.9) 100%), url(${forestArt})` }">
            <i class="nge-glow-new">New</i>
            <b>The Magical Forest</b><span>Every holiday neuron</span>
          </a>
          <!-- A new tab like the other tiles, so the player's own cells stay where they were (annkri 2026-12-08:
               "not opening as a popup", no way back to normal play; Ames: "Yes, new tab"). -->
          <a ref="goEl" class="nge-glow-tile" href="/?tree" target="_blank" rel="noopener" @click="emit('close')">
            <img class="nge-glow-thumb" :src="thumbMec" alt="">
            <b>The Big Tree</b><span>A mouse pyramidal cell</span>
          </a>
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
          <!-- Snow flurries across the game, now and then (Ames 2026-12-06). -->
          <button class="nge-glow-switch nge-glow-switch--snow" role="switch" :aria-checked="flurriesOn" @click="setFlurries(!flurriesOn)"
                  :title="flurriesOn ? 'Weather report in Pyr: periodic flurries' : 'Weather report in Pyr: clear skies. Flip for snow flurries'">
            <span class="nge-glow-switch-label"><span aria-hidden="true">❄</span> Snow</span>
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
.nge-glow-title--cal { margin-bottom: 16px; }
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
/* a bead of light runs round a tile's edge under the pointer, as on the Race the Lab card (Ames 2026-12-06) */
.nge-glow .nge-glow-tile { overflow: hidden; }
.nge-glow .nge-glow-tile::before { content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 1.5px; pointer-events: none; z-index: 3; opacity: 0; transition: opacity 0.3s;
  background: conic-gradient(from var(--glow-run), transparent 0 60%, rgba(var(--edge, 255, 220, 150), 0.3) 74%, rgb(var(--edge, 255, 220, 150)) 92%, #fff 97%, transparent 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
.nge-glow .nge-glow-tile:hover::before { opacity: 1; animation: nge-glow-run 1.1s linear infinite; }
.nge-glow:focus { outline: none; }
body.nge-calm .nge-glow .nge-glow-tile:hover::before { animation: none; }
@media (prefers-reduced-motion: reduce) { .nge-glow .nge-glow-tile:hover::before { animation: none; } }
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
/* the Pyr Advent Calendar (Ames 2026-12-06: no yellow bar; "not cute cool or on par with our aesthetic"; "more STYLE"):
   dark glass in the door's own colors, teal light and warm gold, her door glowing at its left, and a rail of the week's doors. */
.nge-glow .nge-glow-today { grid-column: 1 / -1; display: block; padding: 0; cursor: default; --edge: 127, 240, 255;
  background-color: #0a1430;
  background-image: radial-gradient(70% 120% at 0% 40%, rgba(60, 220, 240, 0.26), transparent 62%), radial-gradient(60% 100% at 100% 0%, rgba(255, 196, 110, 0.16), transparent 60%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0) 40%);
  box-shadow: inset 0 0 0 1px rgba(140, 235, 255, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 10px 30px rgba(0, 0, 0, 0.35), 0 0 26px rgba(60, 220, 240, 0.12); }
.nge-glow .nge-glow-today:hover { background-color: #0a1430; transform: none; box-shadow: inset 0 0 0 1px rgba(140, 235, 255, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 12px 34px rgba(0, 0, 0, 0.4), 0 0 34px rgba(60, 220, 240, 0.22); }
.nge-glow-cal-head { position: relative; display: flex; align-items: center; gap: 16px; padding: 12px 14px 6px 14px; text-decoration: none; color: inherit; }
/* the door's little place: a snowy night, stars over it, a drift of snow under its feet */
.nge-glow-cal-place { position: relative; flex: 0 0 auto; width: 92px; height: 92px; border-radius: 14px; overflow: hidden; display: flex; align-items: flex-end; justify-content: center;
  background:
    radial-gradient(1.4px 1.4px at 16% 18%, #fff 50%, transparent 52%), radial-gradient(1.2px 1.2px at 82% 12%, #cfe6ff 50%, transparent 52%), radial-gradient(1.5px 1.5px at 90% 44%, #ffe9b0 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 8% 52%, #fff 50%, transparent 52%), radial-gradient(1.2px 1.2px at 30% 8%, #fff 50%, transparent 52%),
    radial-gradient(80% 50% at 70% -10%, rgba(70, 255, 190, 0.3), transparent 70%), radial-gradient(70% 50% at 20% -10%, rgba(150, 120, 255, 0.32), transparent 70%),
    linear-gradient(180deg, #050a22 0%, #0b1d4c 62%, #17407a 100%);
  box-shadow: inset 0 0 0 1px rgba(160, 220, 255, 0.28); }
.nge-glow-cal-place::after { content: ''; position: absolute; left: -20%; right: -20%; bottom: -22px; height: 36px; border-radius: 50%; background: radial-gradient(ellipse at 50% 0%, #ffffff 0%, #e3f0ff 45%, #a9c9ef 100%); }
.nge-glow-cal-place .nge-glow-cal-door { z-index: 1; margin-bottom: 7px; }
/* the door: shut and unlit at rest; under the pointer its leaves part on a teal light; a press flings them wide,
   and light and sparks burst across the tile. It neither grows nor tilts (Ames 2026-12-06). */
.nge-glow-cal-door { position: relative; flex: 0 0 auto; width: 58px; aspect-ratio: 1096 / 1435; perspective: 260px; }
.nge-glow-cal-frame { position: absolute; inset: 0; width: 100%; height: 100%; }
.nge-glow-cal-light { position: absolute; left: 22.628%; top: 27.875%; width: 54.745%; height: 66.341%; border-radius: 50% 50% 0 0 / 16.8% 16.8% 0 0; opacity: 0;
  transition: opacity 0.3s; }
/* inside the door: a slow swirl of teal, violet and gold light with a bright heart and a few stars (Ames 2026-12-06:
   "the inside of the door needs to look more magical") */
.nge-glow-cal-light { overflow: hidden; background: #04142e; }
.nge-glow-cal-light::before { content: ''; position: absolute; inset: -45%; filter: blur(2.5px); animation: nge-portal-swirl 7s linear infinite;
  background: conic-gradient(from 0deg at 50% 52%, #0a2a78, #19e3ff, #7b5cff, #ff9de6, #19e3ff, #fff3c4, #2ad0ff, #6a4cff, #19e3ff, #0a2a78); }
.nge-glow-cal-light::after { content: ''; position: absolute; inset: 0; animation: nge-portal-stars 2.4s ease-in-out infinite alternate;
  background: radial-gradient(circle at 50% 56%, #ffffff 0%, rgba(255, 255, 255, 0.9) 7%, rgba(170, 246, 255, 0.55) 20%, transparent 52%),
    radial-gradient(2.2% 1.3% at 24% 30%, #fff 45%, transparent 55%), radial-gradient(1.8% 1.1% at 72% 22%, #fff 45%, transparent 55%), radial-gradient(2% 1.2% at 64% 74%, #fff6c9 45%, transparent 55%),
    radial-gradient(1.6% 1% at 30% 80%, #fff 45%, transparent 55%), radial-gradient(1.8% 1.1% at 82% 52%, #c9fbff 45%, transparent 55%), radial-gradient(1.6% 1% at 16% 56%, #fff6c9 45%, transparent 55%); }
@keyframes nge-portal-swirl { to { transform: rotate(360deg); } }
@keyframes nge-portal-stars { from { opacity: 0.75; } to { opacity: 1; } }
body.nge-calm .nge-glow-cal-light::before, body.nge-calm .nge-glow-cal-light::after { animation: none; }
.nge-glow-cal-leaf { position: absolute; top: 27.875%; height: 66.341%; width: 27.372%; backface-visibility: hidden; transition: transform 0.45s cubic-bezier(.3, 1.3, .5, 1); }
.nge-glow-cal-leaf--l { left: 22.628%; transform-origin: 0 50%; }
.nge-glow-cal-leaf--r { left: 50%; transform-origin: 100% 50%; }
.nge-glow-cal-head:hover .nge-glow-cal-light { opacity: 1; }
.nge-glow-cal-head:hover .nge-glow-cal-leaf--l { transform: rotateY(-32deg); }
.nge-glow-cal-head:hover .nge-glow-cal-leaf--r { transform: rotateY(32deg); }
/* the press */
.nge-glow-cal-head--open .nge-glow-cal-light { opacity: 1; animation: nge-glow-cal-burst 0.8s cubic-bezier(.2, .7, .2, 1) both; }
.nge-glow-cal-head--open .nge-glow-cal-leaf--l, .nge-glow-cal-head--open:hover .nge-glow-cal-leaf--l { transform: rotateY(-112deg); transition: transform 0.38s cubic-bezier(.3, 1.5, .5, 1); }
.nge-glow-cal-head--open .nge-glow-cal-leaf--r, .nge-glow-cal-head--open:hover .nge-glow-cal-leaf--r { transform: rotateY(112deg); transition: transform 0.38s cubic-bezier(.3, 1.5, .5, 1); }
/* the light stays at the door: a soft halo that swells and settles, never a wash over the tile (Ames 2026-12-06:
   "I don't like how the whole bar gets white") */
@keyframes nge-glow-cal-burst { 0% { box-shadow: 0 0 0 0 rgba(200, 250, 255, 0.9); }
  40% { box-shadow: 0 0 16px 9px rgba(200, 250, 255, 0.75), 0 0 34px 18px rgba(95, 227, 242, 0.4); }
  100% { box-shadow: 0 0 12px 5px rgba(200, 250, 255, 0.55), 0 0 26px 12px rgba(95, 227, 242, 0.28); } }
.nge-glow-cal-spark { position: absolute; left: 50%; top: 62%; width: 5px; height: 5px; margin: -2.5px; border-radius: 50%; opacity: 0; pointer-events: none; z-index: 4;
  background: #fff; box-shadow: 0 0 6px 2px #9ff3ff, 0 0 12px 4px rgba(255, 220, 150, 0.6); }
.nge-glow-cal-head--open .nge-glow-cal-spark { animation: nge-glow-cal-spark 0.7s cubic-bezier(.15, .7, .3, 1) var(--d) both; }
@keyframes nge-glow-cal-spark { 0% { opacity: 0; transform: rotate(var(--a)) translateX(0) scale(0.4); } 15% { opacity: 1; }
  100% { opacity: 0; transform: rotate(var(--a)) translateX(var(--r)) scale(1.1); } }
.nge-glow-today-words { flex: 1; min-width: 0; }
.nge-glow-cal-kicker { display: block; font: 700 10.5px 'Inter', sans-serif; letter-spacing: 0.2em; text-transform: uppercase; color: #7feaf7; }
.nge-glow-today b { margin: 2px 0 0; font-size: 18px; font-weight: 800; letter-spacing: -0.01em;
  background: linear-gradient(90deg, #ffffff 0%, #fff0c9 55%, #ffd27a 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.nge-glow-today b + span { margin-top: 1px; color: #a9bddc; }
.nge-glow-cal-go { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 7px; padding: 9px 15px; border-radius: 999px; white-space: nowrap; font-size: 13.5px; font-weight: 800; color: #062029;
  background: linear-gradient(180deg, #b6f6ff, #5fe3f2); box-shadow: 0 0 18px rgba(95, 227, 242, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.7); transition: transform 0.25s cubic-bezier(.3, 1.6, .5, 1), box-shadow 0.25s; }
.nge-glow-cal-go i { font-style: normal; transition: transform 0.25s; }
.nge-glow-cal-head:hover .nge-glow-cal-go { transform: translateY(-1px); box-shadow: 0 0 26px rgba(95, 227, 242, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.8); }
.nge-glow-cal-head:hover .nge-glow-cal-go i { transform: translateX(3px); }
/* the rail of doors */
.nge-glow-cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; padding: 8px 12px 12px; }
.nge-glow-cal a, .nge-glow-cal i { height: 34px; border-radius: 10px; font: 700 13.5px/34px 'Inter', sans-serif; font-style: normal; text-align: center; text-decoration: none; font-variant-numeric: tabular-nums;
  color: rgba(223, 231, 245, 0.32); background: rgba(255, 255, 255, 0.025); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08); transition: transform 0.25s cubic-bezier(.3, 1.6, .5, 1), background 0.2s, box-shadow 0.2s, color 0.2s; }
/* a door already opened: lit teal glass, and a way back to its cell */
.nge-glow-cal a.nge-glow-cal--open { color: #c9f7ff; background: rgba(95, 227, 242, 0.12); box-shadow: inset 0 0 0 1px rgba(127, 240, 255, 0.4); cursor: pointer; }
.nge-glow-cal a.nge-glow-cal--open:hover { transform: translateY(-2px); color: #fff; background: rgba(95, 227, 242, 0.26); box-shadow: inset 0 0 0 1px rgba(160, 245, 255, 0.85), 0 0 14px rgba(95, 227, 242, 0.4); }
/* today's: warm gold, glowing */
.nge-glow-cal a.nge-glow-cal--today { color: #2a1403; font-weight: 800; font-size: 15px; cursor: pointer; background: linear-gradient(180deg, #fff3cf, #ffd27a 55%, #ffb347);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 0 0 1px #ffe6b3, 0 0 16px rgba(255, 190, 80, 0.55); animation: nge-glow-cal-today 2.6s ease-in-out infinite; }
@keyframes nge-glow-cal-today { 50% { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 0 0 1px #fff3cf, 0 0 26px rgba(255, 200, 100, 0.95); } }
.nge-glow-cal a.nge-glow-cal--today:hover { transform: translateY(-2px) scale(1.06); }
.nge-glow-cal a:focus-visible, .nge-glow-cal-head:focus-visible { outline: 2px solid #ffe7a8; outline-offset: 2px; border-radius: 10px; }
body.nge-calm .nge-glow-cal--today { animation: none; }
@media (prefers-reduced-motion: reduce) { .nge-glow-cal--today { animation: none; } .nge-glow-cal a, .nge-glow-cal-leaf { transition: none; } }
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
/* the snow switch is ice blue (Ames 2026-12-06) */
.nge-glow-switch--snow[aria-checked="true"] .nge-glow-switch-track { background: #6ecbff; box-shadow: 0 0 10px rgba(110, 203, 255, 0.6); }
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
