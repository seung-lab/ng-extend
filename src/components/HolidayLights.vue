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
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useUserPreferencesStore } from '../store';
import { holidaySeason, springFestival } from '../util/season';

const prefs = useUserPreferencesStore();
/** Spring Festival: small red lanterns hang there, not Christmas bulbs (Ames 2026-12-08). */
const festival = springFestival();
const inSeason = holidaySeason() || festival;
// All the lights off (hideLights), or only this string (hideBarLights, the lights card's switch).
const on = computed(() => inSeason && prefs.prefs.hideLights !== true && prefs.prefs.hideBarLights !== true);

const SPAN = 40;                      // px between bulbs
const COLORS = festival ? ['#ff3b30', '#f5282e', '#ff4a36'] : ['#ff4d6d', '#ffd24a', '#3ee08f', '#4fb6ff', '#c77dff', '#ff9f43'];
const width = ref(window.innerWidth);
/** Where the top bar's buttons are, left and right edges in px: no bulb hangs
 *  over one, so the icons stay clear (Ames 2026-11-27: "it looks kind of busy
 *  up here, especially with the lights overlapping with the icons"). */
const busy = ref<[number, number][]>([]);
const root = ref<HTMLElement | null>(null);
/** Nothing hangs until the buttons have been found, so no swag crosses one. */
const measured = ref(false);
/** Real controls: a button, link, icon or labelled thing no wider than a big
 *  button (a wide wrapper once counted as one huge button and the lights
 *  vanished, Ames 2026-11-30). */
const CONTROL = 'button, a, input, select, img, svg, [role="button"], [title], .neuroglancer-icon';
function measure() {
  const bar = root.value?.parentElement;
  if (!bar) return;
  const b = bar.getBoundingClientRect();
  if (!b.width) return;
  width.value = Math.round(b.width);
  // Read from the bar itself, not from what is on top at each point: a popup
  // or card over the bar hid the buttons from that test, and the string ran
  // straight across them (Ames 2026-12-01: "sometimes floating at different widths").
  const spans: [number, number][] = [];
  for (const el of bar.querySelectorAll<HTMLElement>(CONTROL)) {
    if (root.value!.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.width >= 360) continue;
    if (r.top > b.top + 34 || r.bottom < b.top + 4) continue;   // a menu hanging below
    if (getComputedStyle(el).visibility === 'hidden') continue;
    spans.push([r.left - b.left - 6, r.right - b.left + 6]);
  }
  busy.value = spans;
  measured.value = true;
}
let every: ReturnType<typeof setInterval> | null = null;
let soon: ReturnType<typeof setTimeout> | null = null;
const seen = new ResizeObserver(() => later());
const changed = new MutationObserver(list => { if (list.some(m => !root.value?.contains(m.target))) later(); });
/** At once after the bar changes (signing in, a new badge, the window), not up to 5 s later. */
function later() { if (!soon) soon = setTimeout(() => { soon = null; measure(); }, 300); }
function watchBar(bar: HTMLElement | null | undefined) {
  seen.disconnect(); changed.disconnect();
  if (!bar) return;
  seen.observe(bar);
  changed.observe(bar, { childList: true, subtree: true });
  later();
}
onMounted(() => {
  watch(root, el => watchBar(el?.parentElement), { immediate: true, flush: 'post' });
  every = setInterval(measure, 5000);   // a button that only moved or changed its width
});
onUnmounted(() => { seen.disconnect(); changed.disconnect(); if (soon) clearTimeout(soon); if (every) clearInterval(every); });

/** The garland: every swag about the same width and the same depth, whatever
 *  the gap, so it reads as one string (Ames 2026-12-01: "floating at different
 *  widths"). Wide gaps hold several swags, pinned up between them. Along the
 *  buttons the wire runs straight on the top edge, with no bulbs, so the string
 *  never just stops in the air and nothing hangs over a button. */
const SWAG = 160, DIP = 4;
const swags = computed(() => {
  const spans = [...busy.value].sort((a, b) => a[0] - b[0]);
  const out: { l: number; r: number; dip: number; bare: boolean }[] = [];
  let x = 0;
  for (const [l, r] of [...spans, [width.value, width.value] as [number, number]]) {
    const to = Math.min(l, width.value), gap = to - x;
    if (gap >= 36) {
      const k = Math.max(1, Math.round(gap / SWAG));
      for (let j = 0; j < k; j++) out.push({ l: x + gap * j / k, r: x + gap * (j + 1) / k, dip: Math.min(DIP, gap / k * 0.04), bare: false });
      x = to;
    }
    if (r > x && r <= width.value + 8) { if (l < width.value) out.push({ l: x, r: Math.min(r, width.value), dip: 0, bare: true }); x = Math.max(x, r); }
  }
  return out;
});
const wire = computed(() => swags.value.map((g, i) => `${i ? 'L' : 'M'}${g.l} 1 Q${(g.l + g.r) / 2} ${1 + 2 * g.dip} ${g.r} 1`).join(' '));
/** Bulbs along each swag, about every SPAN px, hanging from the wire. */
const bulbs = computed(() => {
  const out: { x: number; y: number; color: string; delay: string; dur: string; tilt: number }[] = [];
  let i = 0;
  for (const g of swags.value) {
    if (g.bare) continue;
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
  <div v-if="on" ref="root" class="nge-holiday-lights" :class="{ 'nge-holiday-lights--festival': festival }" aria-hidden="true">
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
.nge-holiday-bulb::before { content: ''; position: absolute; left: 0.5px; top: -3px; width: 4px; height: 4px; border-radius: 1px; background: #2c6b46; }
.nge-holiday-lights--festival .nge-holiday-wire path { stroke: #8a1c22; }
.nge-holiday-lights--festival .nge-holiday-bulb { width: 8px; height: 7px; margin-left: -4px; border-radius: 50% / 46%; }
.nge-holiday-lights--festival .nge-holiday-bulb::before { left: 2px; top: -2px; width: 4px; height: 2px; background: #f2c230; }
.nge-holiday-lights--festival .nge-holiday-bulb::after { content: ''; position: absolute; left: 3.5px; bottom: -3px; width: 1px; height: 3px; background: #f2c230; }
@keyframes nge-holiday-twinkle {
  0%, 100% { opacity: 1; filter: brightness(1.15); }
  50% { opacity: 0.78; filter: brightness(0.9); }
}
@media (prefers-reduced-motion: reduce) { .nge-holiday-bulb { animation: none; } }
:global(body.nge-calm .nge-holiday-bulb) { animation: none; }
</style>
