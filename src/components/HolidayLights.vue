<script setup lang="ts">
/**
 * A string of colored holiday lights along the top bar (Ames 2026-11-24:
 * "maybe we could start with a string of colored lights along the top bar").
 * From 1 December to New Year's Day (src/util/season.ts holidaySeason), the
 * wire swags along the bar's top edge and the bulbs hang in the gaps between
 * its buttons, never over one,
 * glowing softly up and down, each at its own slow pace. It never takes a click. Settings > Holiday lights turns
 * it off (userPrefs.hideLights); calm screen and reduced motion keep the
 * bulbs lit but still.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useUserPreferencesStore } from '../store';
import { holidaySeason } from '../util/season';

const prefs = useUserPreferencesStore();
const inSeason = holidaySeason();
// All the lights off (hideLights), or only this string (hideBarLights, the lights card's switch).
const on = computed(() => inSeason && prefs.prefs.hideLights !== true && prefs.prefs.hideBarLights !== true);

const SPAN = 40;                      // px between bulbs
const COLORS = ['#ff4d6d', '#ffd24a', '#3ee08f', '#4fb6ff', '#c77dff', '#ff9f43'];
const width = ref(window.innerWidth);
/** Where the top bar's buttons are, left and right edges in px: no bulb hangs
 *  over one, so the icons stay clear (Ames 2026-11-27: "it looks kind of busy
 *  up here, especially with the lights overlapping with the icons"). */
const busy = ref<[number, number][]>([]);
const root = ref<HTMLElement | null>(null);
/** Nothing hangs until the buttons have been found, so no swag crosses one. */
const measured = ref(false);
function measure() {
  width.value = window.innerWidth;
  const bar = root.value?.parentElement;
  if (!bar) return;
  const { top, left } = bar.getBoundingClientRect();
  // What is drawn at each point along the row, looked at directly, so a
  // button from anywhere counts (Share is not one of the bar's own).
  // Anything narrower than most of the screen is a button or icon; the bar
  // and its wide wrappers are free space.
  const spans: [number, number][] = [];
  let from = -1;
  // Only real controls count: a button, link, icon or labelled thing no
  // wider than a big button. A wide wrapper (the neuroglancer row, whose
  // width changes with what it holds) used to count as one huge button,
  // and then no gap was left and the lights vanished (Ames 2026-11-30:
  // "top bar lights keep disappearing").
  const CONTROL = 'button, a, input, select, img, svg, [role="button"], [title], .neuroglancer-icon';
  for (let x = 0; x <= width.value; x += 4) {
    const taken = [12, 28].some(y => {
      const hit = document.elementsFromPoint(left + x, top + y)[0] as HTMLElement | undefined;
      const el = hit?.closest?.(CONTROL) as HTMLElement | null;
      return !!el && bar.contains(el) && el.getBoundingClientRect().width < 360;
    });
    if (taken && from < 0) from = x;
    if (!taken && from >= 0) { spans.push([from - 8, x + 8]); from = -1; }
  }
  if (from >= 0) spans.push([from - 8, width.value + 8]);
  // Something laid over the bar for a moment (a menu, a popup) can make it
  // look full: keep the last good hanging rather than take the lights down.
  const covered = spans.reduce((a, [l, r]) => a + (r - l), 0);
  if (measured.value && covered > width.value * 0.85) return;
  busy.value = spans;
  measured.value = true;
}
let every: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  window.addEventListener('resize', measure);
  setTimeout(measure, 500);
  every = setInterval(measure, 5000);   // buttons come and go (sign in, a new badge)
});
onUnmounted(() => { window.removeEventListener('resize', measure); if (every) clearInterval(every); });

/** The garland: one swag in each gap between the bar's buttons, hung from
 *  button to button and dipping lower the wider the gap (Ames 2026-11-27:
 *  "we like swag"). Nothing hangs over a button. */
const swags = computed(() => {
  const spans = [...busy.value].sort((a, b) => a[0] - b[0]);
  const out: { l: number; r: number; dip: number }[] = [];
  let x = 0;
  for (const [l, r] of [...spans, [width.value + 1, width.value + 1] as [number, number]]) {
    if (l - x >= 36) out.push({ l: x, r: Math.min(l, width.value), dip: Math.min(5, 2 + (l - x) * 0.012) });   // shallow: a garland along the top edge, clear of what is below (Ames 2026-11-30: "they cover up a lot")
    x = Math.max(x, r);
  }
  return out;
});
const wire = computed(() => swags.value.map(g => `M${g.l} 1 Q${(g.l + g.r) / 2} ${1 + 2 * g.dip} ${g.r} 1`).join(' '));
/** Bulbs along each swag, about every SPAN px, hanging from the wire. */
const bulbs = computed(() => {
  const out: { x: number; y: number; color: string; delay: string; dur: string; tilt: number }[] = [];
  let i = 0;
  for (const g of swags.value) {
    const k = Math.max(1, Math.round((g.r - g.l) / SPAN));
    for (let j = 0; j < k; j++) {
      const t = (j + 0.5) / k;
      const x = g.l + (g.r - g.l) * t, y = 1 + 2 * g.dip * 2 * t * (1 - t);   // on the quadratic
      out.push({
        x, y, color: COLORS[i % COLORS.length],
        // slow and soft (Ames 2026-11-27: "less twinkling, more gentle"), each its own pace
        delay: -((i * 1.7) % 9).toFixed(2) + 's',
        dur: (6 + ((i * 7) % 5) * 0.8).toFixed(2) + 's',
        tilt: Math.round((1 - 2 * t) * -14 + ((i * 13) % 7) - 3),   // leaning with the wire
      });
      i++;
    }
  }
  return out;
});
</script>

<template>
  <div v-if="on" ref="root" class="nge-holiday-lights" aria-hidden="true">
    <svg v-if="measured" class="nge-holiday-wire" :width="width" height="48" :viewBox="`0 0 ${width} 48`">
      <path :d="wire" />
    </svg>
    <span v-for="b in (measured ? bulbs : [])" :key="b.x" class="nge-holiday-bulb"
          :style="{ left: b.x + 'px', top: (b.y + 2) + 'px', '--c': b.color, animationDelay: b.delay, animationDuration: b.dur, rotate: b.tilt + 'deg' }"></span>
  </div>
</template>

<style scoped>
.nge-holiday-lights { position: absolute; left: 0; right: 0; top: 0; height: 48px; overflow: hidden; pointer-events: none; z-index: -1; }   /* along the top edge, behind the buttons */
.nge-holiday-wire { position: absolute; left: 0; top: 0; }
.nge-holiday-wire path { fill: none; stroke: #1f5a3a; stroke-width: 1.2; }
/* a bulb: a small glass drop on a dark cap, hung from the low point of its swag */
.nge-holiday-bulb {
  position: absolute; width: 5px; height: 7px; margin-left: -2.5px;
  border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%; transform-origin: 50% -2px;
  background: radial-gradient(circle at 40% 35%, #fff 0 12%, var(--c) 45%, color-mix(in srgb, var(--c) 70%, #000) 100%);
  box-shadow: 0 0 4px 1px var(--c), 0 0 10px 1px color-mix(in srgb, var(--c) 40%, transparent);
  animation: nge-holiday-twinkle ease-in-out infinite;
}
.nge-holiday-bulb::before { content: ''; position: absolute; left: 0.5px; top: -2px; width: 4px; height: 2px; border-radius: 1px; background: #2c3a32; }
@keyframes nge-holiday-twinkle {
  0%, 100% { opacity: 1; filter: brightness(1.15); }
  50% { opacity: 0.78; filter: brightness(0.9); }
}
@media (prefers-reduced-motion: reduce) { .nge-holiday-bulb { animation: none; } }
:global(body.nge-calm .nge-holiday-bulb) { animation: none; }
</style>
