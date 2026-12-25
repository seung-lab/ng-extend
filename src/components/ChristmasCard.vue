<script setup lang="ts">
/**
 * A Christmas card from the Pyr Team (Ames 2026-12-24: "Yes :) show me a
 * draft"). Once per browser on December 25 (util/christmas.ts), when the
 * player is in the game: the forest's picture, what everybody mapped in 2026
 * (user_edit_counts, the same totals as the weekly recap), the player's own
 * share, and a door to the presents under the tree (util/presents.ts).
 * One popup at a time (popup_queue.ts).
 *
 * On the test server ?christmascard shows it any day, as often as it is asked.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { takeTurn } from '../util/popup_queue';
import { christmasDay } from '../util/christmas';
import { useProofreadingBackendStore } from '../store';
import forestPic from '../../static/images/holidays/forest-banner.jpg';

const KEY = 'nge-christmas-card-2026';
const testServer = location.hostname.startsWith('claude-christmas-lights-dot-') || location.hostname === 'localhost';
const asked = testServer && (() => { try { return new URLSearchParams(location.search).has('christmascard'); } catch { return false; } })();

const showing = ref(false);
const totals = ref<{ players: number; edits: number; cells: number; mine: number } | null>(null);
const backend = useProofreadingBackendStore();
let waiting: ReturnType<typeof setInterval> | null = null;

const fmt = (n: number) => n.toLocaleString('en-US');
const mine = computed(() => totals.value?.mine ?? 0);

async function loadTotals() {
  try {
    const { supabase } = await import('../supabase');
    const { data, error } = await supabase.from('user_edit_counts').select('id, edits_alltime, completions_alltime').limit(10000);
    if (error || !data) return;
    const me = data.find((r: any) => r.id === backend.userId);
    totals.value = {
      players: data.filter((r: any) => (r.edits_alltime || 0) > 0 || (r.completions_alltime || 0) > 0).length,
      edits: data.reduce((n: number, r: any) => n + (r.edits_alltime || 0), 0),
      cells: data.reduce((n: number, r: any) => n + (r.completions_alltime || 0), 0),
      mine: me?.completions_alltime || 0,
    };
  } catch { /* the card still says Merry Christmas */ }
}

onMounted(() => {
  if (!asked) {
    if (!christmasDay()) return;
    try { if (localStorage.getItem(KEY)) return; } catch { return; }
  }
  // Only once the player can see it: signed in, and on this tab.
  waiting = setInterval(() => {
    if (document.hidden || document.querySelector('.nge-login-blocker')) return;
    if (waiting) { clearInterval(waiting); waiting = null; }
    void loadTotals();
    void takeTurn('christmas-card', () => showing.value, { priority: 6, maxWaitMs: 30 * 60_000 }).then(ok => {
      if (!ok || showing.value) return;
      if (!asked) { try { localStorage.setItem(KEY, '1'); } catch { /* shown anyway */ } }
      showing.value = true;
    });
  }, 2000);
});
onUnmounted(() => { if (waiting) clearInterval(waiting); });

function close() { showing.value = false; }
// The test server's ?christmas preview carries over as ?peek=25, so the
// forest there opens on Christmas Day's cell with its presents (Ames
// 2026-12-24 clicked through on the 24th and got the whole forest instead).
const presentsLink = `${location.origin}/?tree=forest&day=25${new URLSearchParams(location.search).has('christmas') ? '&peek=25&christmas' : ''}`;
</script>

<template>
  <div v-if="showing" class="nge-xmas" role="dialog" aria-label="A Christmas card from the Pyr Team" @click.self="close">
    <div class="nge-xmas-card">
      <button class="nge-xmas-x" type="button" aria-label="Close" @click="close">×</button>
      <div class="nge-xmas-pic"><img :src="forestPic" alt="The Pyr advent forest: decorated neurons glowing with lights"></div>
      <div class="nge-xmas-body">
        <div class="nge-xmas-eyebrow">December 25, 2026</div>
        <h2 class="nge-xmas-title">Merry Christmas from Pyr!</h2>
        <blockquote class="nge-xmas-amy">
          Thank you for being on this amazing brain mapping journey with us for all these years.
          <cite>Amy Sterling</cite>
        </blockquote>
        <p v-if="totals" class="nge-xmas-year">
          This year <b>{{ fmt(totals.players) }}</b> players made <b>{{ fmt(totals.edits) }}</b> edits
          and completed <b>{{ fmt(totals.cells) }}</b> cells, mapping real neurons for brain science.
        </p>
        <p v-else class="nge-xmas-year">This year, players like you mapped real neurons for brain science, one edit at a time.</p>
        <p v-if="mine > 0" class="nge-xmas-mine">{{ mine === 1 ? 'One of those cells was yours.' : `${fmt(mine)} of those cells were yours.` }}</p>
        <p class="nge-xmas-gift">There are presents waiting under the tree in today's advent forest.</p>
        <div class="nge-xmas-actions">
          <a class="nge-xmas-btn nge-xmas-btn--gold" :href="presentsLink" target="_blank" rel="noopener" @click="close">Open your presents</a>
          <button class="nge-xmas-btn" type="button" @click="close">Merry Christmas!</button>
        </div>
        <div class="nge-xmas-sign">For science,<br>the Pyr Team at Princeton</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nge-xmas {
  position: fixed; inset: 0; z-index: 9300; display: flex; align-items: center; justify-content: center;
  padding: 16px; background: rgba(2, 6, 16, 0.55); animation: nge-xmas-dim 0.4s ease;
}
.nge-xmas-card {
  position: relative; width: min(560px, 100%); max-height: calc(100vh - 32px); overflow-y: auto;
  border-radius: 18px; background: linear-gradient(180deg, #0f1a33 0%, #0a1224 100%);
  border: 1px solid rgba(245, 209, 66, 0.55); box-shadow: 0 0 50px rgba(245, 209, 66, 0.18), 0 20px 60px rgba(0, 0, 0, 0.5);
  animation: nge-xmas-in 0.6s cubic-bezier(0.2, 1.3, 0.4, 1);
}
.nge-xmas-x {
  position: absolute; top: 8px; right: 10px; z-index: 1; width: 32px; height: 32px; border: none; border-radius: 50%;
  background: rgba(5, 10, 22, 0.6); color: #dfe8f7; font-size: 22px; line-height: 1; cursor: pointer;
}
.nge-xmas-x:hover { background: rgba(5, 10, 22, 0.9); }
.nge-xmas-pic { height: clamp(120px, 26vh, 210px); overflow: hidden; border-radius: 18px 18px 0 0; }
.nge-xmas-pic img { width: 100%; height: 100%; object-fit: cover; object-position: center 55%; display: block; }
.nge-xmas-body { padding: 18px 26px 22px; text-align: center; }
.nge-xmas-eyebrow { font: 600 12px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.28em; text-transform: uppercase; color: #9fd0ff; }
.nge-xmas-title {
  margin: 6px 0 10px; font: 800 clamp(24px, 4.4vw, 34px) 'Orbitron', 'Inter', sans-serif; color: #fff;
  text-shadow: 0 0 18px rgba(245, 209, 66, 0.45);
}
.nge-xmas-year, .nge-xmas-mine, .nge-xmas-gift { margin: 0 auto 8px; max-width: 30em; font: 15px/1.5 'Inter', sans-serif; color: #cfdcef; }
.nge-xmas-year b { color: #f5d142; }
.nge-xmas-mine { color: #fff; }
.nge-xmas-gift { margin-top: 12px; color: #b9f0c9; }
.nge-xmas-actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin: 14px 0 16px; }
.nge-xmas-btn {
  padding: 9px 18px; border-radius: 999px; border: 1px solid rgba(159, 208, 255, 0.5); background: rgba(159, 208, 255, 0.1);
  color: #e6f0ff; font: 600 14px 'Inter', sans-serif; cursor: pointer; text-decoration: none;
}
.nge-xmas-btn:hover { background: rgba(159, 208, 255, 0.2); }
.nge-xmas-btn--gold { border-color: rgba(245, 209, 66, 0.8); background: rgba(245, 209, 66, 0.16); color: #ffe68a; }
.nge-xmas-btn--gold:hover { background: rgba(245, 209, 66, 0.28); }
.nge-xmas-amy {
  margin: 0 auto 14px; max-width: 28em; padding: 10px 14px; border-left: 3px solid #f5d142; border-radius: 6px;
  background: rgba(245, 209, 66, 0.08); font: italic 16px/1.5 'Inter', sans-serif; color: #fff; text-align: left;
}
.nge-xmas-amy cite { display: block; margin-top: 4px; font: 600 13px 'Inter', sans-serif; font-style: normal; color: #f5d142; text-align: right; }
.nge-xmas-sign { font: italic 14px/1.5 'Inter', sans-serif; color: #9fb3d1; }
@keyframes nge-xmas-dim { from { opacity: 0; } to { opacity: 1; } }
@keyframes nge-xmas-in { from { transform: translateY(24px) scale(0.92); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .nge-xmas, .nge-xmas-card { animation: none !important; } }
:global(body.nge-calm .nge-xmas), :global(body.nge-calm .nge-xmas-card) { animation: none !important; }
</style>
