<script setup lang="ts">
/**
 * Presents under the tree (Ames 2026-12-24: "Absolutely!"). On Christmas Day
 * three glowing presents sit on top of the advent forest's bar
 * (ForestBar.vue). A click opens one: the lid pops off in a burst of sparks
 * and a note rises out of it.
 *
 *  - Red: the player's own year in Pyr (user_edit_counts), when signed in.
 *  - Blue: what everybody mapped together this year.
 *  - Green: Santa flies by once more, with his bells (util/santa.ts).
 *
 * On the test server ?peek=25 or ?christmas shows them any day.
 */
import { computed, ref } from 'vue';
import { forestToday } from '../util/forest';
import { christmasDay } from '../util/christmas';
import { santaFlies } from '../util/santa';
import { useProofreadingBackendStore } from '../store';

const shown = forestToday() === 25 || christmasDay();
const backend = useProofreadingBackendStore();

interface Gift { key: string; box: string; boxDark: string; ribbon: string; label: string }
const GIFTS: Gift[] = [
  { key: 'mine', box: '#e8394d', boxDark: '#a81d33', ribbon: '#f5d142', label: 'A present for you' },
  { key: 'all', box: '#3d8bff', boxDark: '#2152b8', ribbon: '#e6f0ff', label: 'A present from everybody' },
  { key: 'santa', box: '#2fbf71', boxDark: '#17804a', ribbon: '#ff8fc8', label: 'A surprise' },
];
const opened = ref<Record<string, boolean>>({});
const note = ref<string | null>(null);
const showingKey = ref<string | null>(null);

const fmt = (n: number) => n.toLocaleString('en-US');
let totals: Promise<{ players: number; cells: number; edits: number; myCells: number; myEdits: number; me: boolean } | null> | null = null;
function loadTotals() {
  return totals ??= (async () => {
    try {
      const { supabase } = await import('../supabase');
      const { data, error } = await supabase.from('user_edit_counts').select('id, edits_alltime, completions_alltime').limit(10000);
      if (error || !data) return null;
      const me = backend.userId ? data.find((r: any) => r.id === backend.userId) : null;
      return {
        players: data.filter((r: any) => (r.edits_alltime || 0) > 0 || (r.completions_alltime || 0) > 0).length,
        cells: data.reduce((n: number, r: any) => n + (r.completions_alltime || 0), 0),
        edits: data.reduce((n: number, r: any) => n + (r.edits_alltime || 0), 0),
        myCells: me?.completions_alltime || 0, myEdits: me?.edits_alltime || 0, me: !!me,
      };
    } catch { totals = null; return null; }
  })();
}

async function open(g: Gift) {
  if (showingKey.value === g.key) { showingKey.value = null; return; }
  opened.value = { ...opened.value, [g.key]: true };
  showingKey.value = g.key;
  if (g.key === 'santa') {
    note.value = 'Ho ho ho! Santa is coming back around. Listen for his sleigh bells!';
    void santaFlies();
    return;
  }
  note.value = 'Opening…';
  const t = await loadTotals();
  if (showingKey.value !== g.key) return;
  if (g.key === 'mine') {
    note.value = t?.me && (t.myCells || t.myEdits)
      ? `Your 2026 in Pyr: ${fmt(t.myCells)} ${t.myCells === 1 ? 'cell' : 'cells'} completed and ${fmt(t.myEdits)} ${t.myEdits === 1 ? 'edit' : 'edits'}. Every one of them helps scientists see how brains are wired. Thank you!`
      : 'Every cell in this forest was mapped by people like you. Open Pyr and your next cell could light up a tree next year!';
  } else {
    note.value = t
      ? `Together this year, ${fmt(t.players)} players made ${fmt(t.edits)} edits and completed ${fmt(t.cells)} cells. Merry Christmas from the Pyr Team at Princeton!`
      : 'Together this year, players mapped thousands of real neurons. Merry Christmas from the Pyr Team at Princeton!';
  }
}
const noteFor = computed(() => showingKey.value);
// sparks thrown from the open box, each its own way
const sparks = Array.from({ length: 14 }, (_, i) => ({ a: -150 + (i * 300) / 13 + ((i * 37) % 11) - 5, d: 34 + ((i * 17) % 22), gold: i % 3 !== 0, delay: (i % 4) * 0.03 }));
</script>

<template>
  <div v-if="shown" class="nge-presents" aria-label="Presents under the tree">
    <div v-if="note && noteFor" class="nge-presents-note" role="status" @click="showingKey = null">{{ note }}</div>
    <button v-for="(g, i) in GIFTS" :key="g.key" type="button" class="nge-present"
            :class="{ 'nge-present--open': opened[g.key], 'nge-present--on': showingKey === g.key }"
            :style="{ animationDelay: (i * 0.45) + 's' }" :title="g.label" :aria-label="g.label" @click="open(g)">
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <defs>
          <linearGradient :id="`nge-pg-${g.key}`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" :stop-color="g.box" /><stop offset="1" :stop-color="g.boxDark" /></linearGradient>
        </defs>
        <!-- light from inside once it is open -->
        <ellipse class="nge-present-light" cx="32" cy="27" rx="20" ry="6" fill="#fff4c2" />
        <g class="nge-present-box">
          <rect x="10" y="28" width="44" height="32" rx="3" :fill="`url(#nge-pg-${g.key})`" />
          <rect x="28.5" y="28" width="7" height="32" :fill="g.ribbon" />
        </g>
        <g class="nge-present-lid">
          <rect x="7" y="20" width="50" height="10" rx="3" :fill="g.box" />
          <rect x="28.5" y="20" width="7" height="10" :fill="g.ribbon" />
          <path d="M32 20 C24 8 14 12 20 19 Z M32 20 C40 8 50 12 44 19 Z" :fill="g.ribbon" />
          <circle cx="32" cy="19.5" r="3" :fill="g.ribbon" />
        </g>
      </svg>
      <span v-if="opened[g.key]" class="nge-present-sparks" aria-hidden="true">
        <i v-for="(s, k) in sparks" :key="k" :class="{ gold: s.gold }" :style="{ '--a': s.a + 'deg', '--d': s.d + 'px', animationDelay: s.delay + 's' }"></i>
      </span>
    </button>
  </div>
</template>

<style scoped>
.nge-presents {
  position: absolute; left: 50%; bottom: calc(100% + 0.4em); transform: translateX(-50%);
  display: flex; gap: 0.9em; align-items: flex-end; pointer-events: auto;
}
.nge-present {
  position: relative; width: clamp(60px, 5.6em, 96px); height: clamp(60px, 5.6em, 96px); padding: 0; cursor: pointer;
  /* not the forest bar's round buttons */
  border: 0 !important; border-radius: 0 !important; background: none !important; box-shadow: none !important;
  filter: drop-shadow(0 0 8px rgba(255, 220, 140, 0.45)); animation: nge-present-bob 3.2s ease-in-out infinite;
}
.nge-present svg { width: 100%; height: 100%; overflow: visible; }
.nge-present:hover { filter: drop-shadow(0 0 14px rgba(255, 230, 150, 0.8)); }
.nge-present:focus-visible { outline: 2px solid #9fd0ff; outline-offset: 3px; border-radius: 8px; }
.nge-present-lid { transform-box: fill-box; transform-origin: 50% 100%; transition: transform 0.6s cubic-bezier(0.2, 1.4, 0.4, 1); }
.nge-present--open .nge-present-lid { transform: translate(14px, -16px) rotate(28deg); }
.nge-present-light { opacity: 0; transition: opacity 0.5s 0.15s; }
.nge-present--open .nge-present-light { opacity: 0.85; animation: nge-present-glow 1.8s ease-in-out infinite; }
.nge-present--on { filter: drop-shadow(0 0 16px rgba(255, 230, 150, 0.95)); }
.nge-present-sparks { position: absolute; left: 50%; top: 40%; pointer-events: none; }
.nge-present-sparks i {
  position: absolute; width: 5px; height: 5px; margin: -2.5px; border-radius: 50%; background: #a8e4ff; box-shadow: 0 0 6px #a8e4ff;
  animation: nge-present-spark 0.9s ease-out forwards;
}
.nge-present-sparks i.gold { background: #ffd56b; box-shadow: 0 0 6px #ffd56b; }
.nge-presents-note {
  position: absolute; left: 50%; bottom: calc(100% + 0.6em); transform: translateX(-50%); width: max-content; max-width: min(26em, calc(100vw - 32px));
  padding: 0.8em 1.1em; border-radius: 0.8em; border: 1px solid rgba(245, 209, 66, 0.6); background: rgba(8, 14, 30, 0.94);
  color: #eef4ff; font: 14px/1.45 'Inter', sans-serif; text-align: center; cursor: pointer;
  box-shadow: 0 0 24px rgba(245, 209, 66, 0.25); animation: nge-present-note 0.5s cubic-bezier(0.2, 1.4, 0.4, 1);
}
@keyframes nge-present-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
@keyframes nge-present-glow { 0%, 100% { opacity: 0.6; } 50% { opacity: 1; } }
@keyframes nge-present-spark {
  from { transform: rotate(var(--a)) translateX(0); opacity: 1; }
  to { transform: rotate(var(--a)) translateX(var(--d)); opacity: 0; }
}
@keyframes nge-present-note { from { transform: translate(-50%, 12px) scale(0.9); opacity: 0; } to { transform: translate(-50%, 0); opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .nge-present, .nge-present-light, .nge-presents-note { animation: none !important; }
  .nge-present-sparks { display: none; }
}
:global(body.nge-calm .nge-present), :global(body.nge-calm .nge-presents-note) { animation: none !important; }
:global(body.nge-calm .nge-present-sparks) { display: none; }
</style>
