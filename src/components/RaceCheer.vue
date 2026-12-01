<script setup lang="ts">
/**
 * Race the Lab: confetti for the whole game when anyone completes a race
 * cell (Ames 2026-11-30: "a little game-wide confetti when one is done").
 *
 * The player who completes it tells everyone on a realtime broadcast channel
 * (no table, nothing stored). Every open Pyr gets a burst of gold confetti
 * and a small ribbon: "Nseraf completed Mystery Cell 4! 3/18 done", which
 * opens the race (Ames 2026-11-30: no huge banner each time, just confetti,
 * a little banner with the link and a stat; the chat line stays). The completer's own
 * page cheers too, after their usual cell celebration (one popup at a time).
 */
import { onMounted, onUnmounted, ref } from 'vue';
import { supabase } from '../supabase';
import { listenRace, listenRaceEnded } from '../util/race_cheer';
import ConfettiCelebration from 'components/ConfettiCelebration.vue';
import { takeTurn } from '../util/popup_queue';
import { raceOpen, RACE_CELLS, RACE_NAME, RACE_DATASET, RACE_FROM, RACE_ENDS } from '../data/race-the-lab';
import { flyNurroAcross } from '../util/nurro_fly';
import { isCalm } from '../util/calm';
import nurroArt from '../../static/nurro/nurro-super-v2.png';
import { ON_TEST_SITE } from '../hunt';

const confetti = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
const cheer = ref<{ name: string; n: number; done: number } | null>(null);
let stop: (() => void) | null = null;
let hideTimer = 0;
let stopEnded: (() => void) | null = null;

async function doneCount(): Promise<number> {
  try {
    const { count } = await supabase.from('proofreading_tasks').select('id', { count: 'exact', head: true })
      .eq('quest_category', 'Race the Lab').eq('status', 'completed');
    return count ?? 0;
  } catch { return 0; }
}

async function show(p: { name?: string; n?: number }) {
  const name = String(p.name || 'Someone').slice(0, 40);
  const n = Number(p.n) || 0;
  if (n < 1 || n > RACE_CELLS.length) return;
  // The count is a nicety: it fills in when it comes, never holds the cheer.
  const counting = doneCount();
  void counting.then(d => { if (d >= RACE_CELLS.length) void showWon(); });
  if (!(await takeTurn('race-cheer', () => !!cheer.value, { maxWaitMs: 60_000 }))) return;
  const shown = { name, n, done: 0 };
  cheer.value = shown;
  void counting.then(d => { if (cheer.value && cheer.value.name === shown.name && cheer.value.n === shown.n) cheer.value = { ...cheer.value, done: d }; });
  confetti.value?.trigger('gold', 1);
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => { cheer.value = null; }, 6500);
}

/* All 18 done before the lab is back: fireworks for the whole game (Ames
   2026-12-01: "can we have the game shoot fireworks"). Each player sees it
   once: live when the last cell ends, or the next time they open Pyr within a
   few days. A race finished after the bell is not a win. */
const WON_SEEN = 'nge-race-won-v1';
const WON_DAYS = 4;
const won = ref<{ name: string; cells: number }[] | null>(null);
/** Its own canvas, under the banner, so sparks never cover the names. */
const sky = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
let wonAsked = false;
let wonTimers: number[] = [];
function seenWon(): boolean { try { return localStorage.getItem(WON_SEEN) === '1'; } catch { return false; } }
function markWon() { try { localStorage.setItem(WON_SEEN, '1'); } catch { /* shows again next time */ } }
/** Who completed how many, most first; null when the race is not won. */
async function winners(): Promise<{ name: string; cells: number }[] | null> {
  const { data, error } = await supabase.from('proofreading_tasks').select('assigned_to,status,updated_at')
    .eq('dataset', RACE_DATASET).eq('quest_category', RACE_NAME);
  const all = (error ? [] : data || []) as any[];
  const done = all.filter(t => t.status === 'completed' && t.assigned_to && Date.parse(t.updated_at) < RACE_ENDS);
  if (done.length < RACE_CELLS.length) return null;
  const n = new Map<string, number>();
  for (const t of done) n.set(t.assigned_to, (n.get(t.assigned_to) || 0) + 1);
  const { data: us } = await supabase.from('users').select('id,username,display_name').in('id', [...n.keys()]);
  const by = new Map(((us || []) as any[]).map(u => [u.id, String(u.username || u.display_name || 'A player')] as [string, string]));
  return [...n].map(([id, cells]) => ({ name: by.get(id) || 'A player', cells })).sort((a, b) => b.cells - a.cells || a.name.localeCompare(b.name));
}
async function showWon(test?: { name: string; cells: number }[]) {
  if (!test && (wonAsked || seenWon())) return;
  wonAsked = true;
  let list = test || null;
  try { list = list || await winners(); } catch { list = null; }
  if (!list) { wonAsked = false; return; }
  if (!(await takeTurn('race-won', () => !!won.value, { maxWaitMs: 10 * 60_000 }))) { wonAsked = false; return; }
  if (!test) markWon();
  won.value = list;
  wonTimers.forEach(clearTimeout);
  wonTimers = [];
  fireworkShow();
  const later = (f: () => void, ms: number) => { wonTimers.push(window.setTimeout(f, ms)); };
  // Nurro flies by at every celebration; here, as the finale ends.
  later(() => { if (won.value) void flyNurroAcross(); }, 10_500);
  later(() => { won.value = null; }, 24_000);
}
/** Three waves, each bigger, then a finale: about 10 seconds. */
function fireworkShow() {
  if (isCalm()) return;
  const W = window.innerWidth, H = window.innerHeight;
  const at = (x: number, y: number, ms: number) => ({ x: W * x, y: H * y, at: ms });
  const jitter = () => (Math.random() - 0.5) * 0.05;
  const small = W < 700;
  sky.value?.trigger('gold', small ? 0.8 : 1.4);
  sky.value?.fireworks('champions', [at(0.16, 0.3, 300), at(0.84, 0.26, 700), at(0.3, 0.16, 1500), at(0.7, 0.14, 1800)]);
  sky.value?.fireworks('cyan', [at(0.1, 0.5, 2700), at(0.9, 0.46, 2950), at(0.22, 0.22, 3500), at(0.78, 0.2, 3700)]);
  sky.value?.fireworks('gold', [at(0.14, 0.36, 4500), at(0.86, 0.34, 4650), at(0.5, 0.1, 5100)]);
  const each = small ? 3 : 6;
  for (const palette of ['champions', 'cyan', 'gold']) {
    sky.value?.fireworks(palette, Array.from({ length: each }, (_, i) =>
      at((i % 2 ? 0.94 : 0.06) + (i % 2 ? -1 : 1) * 0.07 * i + jitter(), 0.12 + 0.34 * Math.random(), 6200 + 340 * i + Math.random() * 250)));
  }
  wonTimers.push(window.setTimeout(() => sky.value?.trigger('champions', small ? 0.8 : 1.4), 8600));
}
function closeWon() { won.value = null; }
function wonToCard() { closeWon(); document.dispatchEvent(new Event('nge:open-race-the-lab')); }
function onWonTest() { void showWon([{ name: 'Player one', cells: 9 }, { name: 'Player two', cells: 5 }, { name: 'Player three', cells: 3 }, { name: 'Player four', cells: 1 }]); }

function onLocal(e: Event) { void show((e as CustomEvent).detail || {}); }

function openCard() {
  cheer.value = null;
  document.dispatchEvent(new Event('nge:open-race-the-lab'));
}

onMounted(() => {
  document.addEventListener('nge:race-cell-done', onLocal);
  if (ON_TEST_SITE) document.addEventListener('nge:race-won-test', onWonTest);
  // Won while you were away: once, on your next visit.
  if (Date.now() >= RACE_FROM && Date.now() < RACE_ENDS + WON_DAYS * 86_400_000) wonTimers.push(window.setTimeout(() => { void showWon(); }, 6000));
  if (!raceOpen() && !ON_TEST_SITE) return;
  stop = listenRace(p => { void show(p); });
  stopEnded = listenRaceEnded(() => { void showWon(); });
});
onUnmounted(() => {
  document.removeEventListener('nge:race-cell-done', onLocal);
  clearTimeout(hideTimer);
  document.removeEventListener('nge:race-won-test', onWonTest);
  wonTimers.forEach(clearTimeout);
  stop?.();
  stopEnded?.();
});
</script>

<template>
  <ConfettiCelebration ref="confetti" />
  <ConfettiCelebration ref="sky" behind />
  <Transition name="nge-rc">
    <div v-if="cheer" class="ng-extend nge-rc" role="status" aria-live="polite" @click="openCard">
      <span class="nge-rc-flag" aria-hidden="true"></span>
      <span class="nge-rc-text"><b>{{ cheer.name }}</b> completed Mystery Cell {{ cheer.n }}!</span>
      <span v-if="cheer.done" class="nge-rc-count">{{ cheer.done }}/18 done</span>
      <span class="nge-rc-go">Race the Lab ➜</span>
    </div>
  </Transition>
  <Transition name="nge-rw">
    <div v-if="won" class="ng-extend nge-rw" role="status" aria-live="polite">
      <div class="nge-rw-band" aria-hidden="true"></div>
      <button class="nge-rw-x" type="button" aria-label="Close" @click="closeWon">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </button>
      <img class="nge-rw-nurro" :src="nurroArt" alt="" />
      <div class="nge-rw-kicker">Race the Lab</div>
      <div class="nge-rw-title">Pyr beat the lab!</div>
      <div class="nge-rw-sub">All 18 Mystery Cells, done before the proofreading manager got back.</div>
      <div class="nge-rw-names"><span v-for="w in won" :key="w.name" class="nge-rw-name">{{ w.name }} <b>{{ w.cells }}</b></span></div>
      <button class="nge-rw-go" type="button" @click="wonToCard">See the race ➜</button>
    </div>
  </Transition>
</template>

<style>
.nge-rc {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 10620;
  display: flex; align-items: center; gap: 10px; max-width: calc(100vw - 32px); box-sizing: border-box;
  padding: 10px 16px; border-radius: 999px; cursor: pointer;
  font: 500 14px/1.2 Roboto, Inter, sans-serif; color: #fff7de;
  background: linear-gradient(90deg, rgba(40, 28, 70, 0.96), rgba(18, 26, 60, 0.96));
  border: 1px solid #ffd36e; box-shadow: 0 0 24px rgba(255, 211, 110, 0.45), 0 10px 30px rgba(0, 0, 0, 0.5);
}
.nge-rc b { color: #ffd36e; }
.nge-rc-flag { flex: none; width: 18px; height: 13px; border-radius: 2px;
  background: conic-gradient(#1a1430 25%, #fff 0 50%, #1a1430 0 75%, #fff 0) 0 0 / 6px 6px; }
.nge-rc-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nge-rc-count { flex: none; font-weight: 700; color: #7fe0ff; }
.nge-rc-go { flex: none; font-size: 12px; font-weight: 700; color: #1a1430; background: #ffd36e; border-radius: 999px; padding: 4px 10px; }
/* The race is won */
.nge-rw {
  position: fixed; top: 24%; left: 50%; transform: translateX(-50%); z-index: 10600;
  width: min(520px, calc(100vw - 32px)); box-sizing: border-box; padding: 78px 26px 22px; border-radius: 18px;
  text-align: center; font-family: Roboto, Inter, sans-serif; color: #e9f2ff;
  background: linear-gradient(165deg, rgba(20, 48, 98, 0.97), rgba(10, 18, 46, 0.98) 60%, rgba(22, 24, 66, 0.97));
  border: 1px solid rgba(127, 224, 255, 0.7); box-shadow: 0 0 44px rgba(79, 175, 255, 0.45), 0 24px 70px rgba(0, 0, 0, 0.6);
}
.nge-rw-band { position: absolute; left: 0; right: 0; top: 0; height: 12px; border-radius: 17px 17px 0 0;
  background: conic-gradient(#fff 25%, #1a2140 0 50%, #fff 0 75%, #1a2140 0) 0 0 / 12px 12px; }
.ng-extend .nge-rw-x.nge-rw-x { position: absolute; right: 10px; top: 20px; width: 32px; height: 32px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: none; color: rgba(233, 242, 255, 0.8); cursor: pointer; }
.ng-extend .nge-rw-x.nge-rw-x:hover { background: rgba(127, 224, 255, 0.16); color: #fff; }
.nge-rw-nurro { position: absolute; left: 50%; top: -42px; width: 124px; height: 124px; object-fit: contain; transform: translateX(-50%) rotate(-8deg); filter: drop-shadow(0 0 16px rgba(127, 224, 255, 0.8)); animation: nge-rw-hover 2.4s ease-in-out 4; }
@keyframes nge-rw-hover { 50% { transform: translateX(-50%) translateY(-8px) rotate(-3deg); } }
.nge-rw-kicker { margin-top: 8px; font: 700 12px 'Orbitron', Inter, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: #7fe0ff; }
.nge-rw-title { margin-top: 8px; font: 800 32px/1.15 'Orbitron', Inter, sans-serif; color: #fff; text-shadow: 0 0 20px rgba(127, 224, 255, 0.65); }
.nge-rw-sub { margin-top: 10px; font-size: 15px; line-height: 1.45; color: rgba(233, 242, 255, 0.92); }
.nge-rw-names { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; margin-top: 14px; }
.nge-rw-name { padding: 4px 11px; border-radius: 99px; font-size: 13.5px; font-weight: 600; color: #e9f2ff; background: rgba(127, 224, 255, 0.12); border: 1px solid rgba(127, 224, 255, 0.4); overflow-wrap: anywhere; }
.nge-rw-name b { margin-left: 3px; color: #ffd36e; }
.ng-extend .nge-rw-go.nge-rw-go { margin-top: 18px; padding: 8px 18px; border: 0; border-radius: 99px; font: 700 13.5px/1.2 Roboto, Inter, sans-serif; color: #06183a; background: #7fe0ff; cursor: pointer; }
.ng-extend .nge-rw-go.nge-rw-go:hover { background: #b4eeff; }
.nge-rw-enter-active { transition: opacity 0.4s, transform 0.5s cubic-bezier(.2, 1.4, .4, 1); }
.nge-rw-leave-active { transition: opacity 0.4s; }
.nge-rw-enter-from { opacity: 0; transform: translate(-50%, 24px) scale(0.9); }
.nge-rw-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .nge-rw-nurro { animation: none; } }
.nge-rc-enter-active, .nge-rc-leave-active { transition: opacity 0.35s, transform 0.35s cubic-bezier(.2, 1.3, .4, 1); }
.nge-rc-enter-from, .nge-rc-leave-to { opacity: 0; transform: translate(-50%, -14px); }
@media (max-width: 600px) { .nge-rc-go { font-size: 0; padding: 4px 8px; } .nge-rc-go::after { content: "➜"; font-size: 12px; } }
</style>
