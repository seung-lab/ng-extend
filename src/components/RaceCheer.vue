<script setup lang="ts">
/**
 * Race the Lab: confetti for the whole game when anyone completes a race
 * cell (Ames 2026-11-30: "a little game-wide confetti when one is done").
 *
 * The player who completes it tells everyone on a realtime broadcast channel
 * (no table, nothing stored). Every open Pyr gets a burst of gold confetti
 * and a short ribbon: "Nseraf completed Mystery Cell 4!". The completer's own
 * page cheers too, after their usual cell celebration (one popup at a time).
 */
import { onMounted, onUnmounted, ref } from 'vue';
import { supabase } from '../supabase';
import { listenRace } from '../util/race_cheer';
import ConfettiCelebration from 'components/ConfettiCelebration.vue';
import { takeTurn } from '../util/popup_queue';
import { raceOpen, RACE_CELLS, RACE_NAME, RACE_DATASET } from '../data/race-the-lab';
import { ON_TEST_SITE } from '../hunt';

const confetti = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
const cheer = ref<{ name: string; n: number; done: number } | null>(null);
let stop: (() => void) | null = null;
let hideTimer = 0;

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
  if (!(await takeTurn('race-cheer', () => !!cheer.value, { maxWaitMs: 60_000 }))) return;
  const shown = { name, n, done: 0 };
  cheer.value = shown;
  void counting.then(d => { if (cheer.value && cheer.value.name === shown.name && cheer.value.n === shown.n) cheer.value = { ...cheer.value, done: d }; });
  confetti.value?.trigger('gold', 1);
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => { cheer.value = null; }, 6500);
}

/* The first race cells: one banner, once per player (Ames 2026-11-30: "launch
   some confetti with a special banner that says the first Race the Lab cells
   have been completed by, and then list the usernames ... plays one time"). */
const FIRST_SEEN = 'nge-race-first-cheer-v1';
const first = ref<string[] | null>(null);
let firstTimer = 0;
function seenFirst(): boolean { try { return localStorage.getItem(FIRST_SEEN) === '1'; } catch { return false; } }
function markFirst() { try { localStorage.setItem(FIRST_SEEN, '1'); } catch { /* shows again next time */ } }
async function completers(): Promise<string[]> {
  const { data } = await supabase.from('proofreading_tasks').select('assigned_to,updated_at')
    .eq('dataset', RACE_DATASET).eq('quest_category', RACE_NAME).eq('status', 'completed').order('updated_at', { ascending: true });
  const ids = [...new Set(((data || []) as any[]).map(t => t.assigned_to).filter(Boolean))] as string[];
  if (!ids.length) return [];
  const { data: us } = await supabase.from('users').select('id,username,display_name').in('id', ids);
  const by = new Map(((us || []) as any[]).map(u => [u.id, String(u.username || u.display_name || '')]));
  return ids.map(id => by.get(id) || '').filter(Boolean);
}
async function showFirst(force = false) {
  if (!force && seenFirst()) return;
  let list: string[] = [];
  try { list = await completers(); } catch { return; }
  if (!list.length) return;
  if (!(await takeTurn('race-first', () => !!first.value, { maxWaitMs: 10 * 60_000 }))) return;
  markFirst();
  first.value = list;
  confetti.value?.trigger('gold', 1.6);
  setTimeout(() => confetti.value?.trigger('champions', 1), 900);
  clearTimeout(firstTimer);
  firstTimer = window.setTimeout(() => { first.value = null; }, 9000);
}
function nameList(l: string[]): string {
  return l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
}
function firstToCard() { first.value = null; document.dispatchEvent(new Event('nge:open-race-the-lab')); }
function onFirstTest() { void showFirst(true); }

function onLocal(e: Event) { void show((e as CustomEvent).detail || {}); }

function openCard() {
  cheer.value = null;
  document.dispatchEvent(new Event('nge:open-race-the-lab'));
}

onMounted(() => {
  document.addEventListener('nge:race-cell-done', onLocal);
  document.addEventListener('nge:race-first-test', onFirstTest);
  if (!raceOpen() && !ON_TEST_SITE) return;
  stop = listenRace(p => { void show(p); });
  if (raceOpen()) setTimeout(() => { void showFirst(); }, 4000);
});
onUnmounted(() => {
  document.removeEventListener('nge:race-cell-done', onLocal);
  document.removeEventListener('nge:race-first-test', onFirstTest);
  clearTimeout(firstTimer);
  clearTimeout(hideTimer);
  stop?.();
});
</script>

<template>
  <ConfettiCelebration ref="confetti" />
  <Transition name="nge-rc">
    <div v-if="cheer" class="ng-extend nge-rc" role="status" aria-live="polite" @click="openCard">
      <span class="nge-rc-flag" aria-hidden="true"></span>
      <span class="nge-rc-text"><b>{{ cheer.name }}</b> completed Mystery Cell {{ cheer.n }}!</span>
      <span v-if="cheer.done" class="nge-rc-count">{{ cheer.done }}/18</span>
      <span class="nge-rc-go">Race the Lab ➜</span>
    </div>
  </Transition>
  <Transition name="nge-rf">
    <div v-if="first" class="ng-extend nge-rf" role="status" aria-live="polite" @click="firstToCard">
      <div class="nge-rf-band" aria-hidden="true"></div>
      <div class="nge-rf-kicker">Race the Lab</div>
      <div class="nge-rf-title">The first Race the Lab cells have been completed by</div>
      <div class="nge-rf-names">{{ nameList(first) }}!</div>
      <div class="nge-rf-go">See the race ➜</div>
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
.nge-rc-enter-active, .nge-rc-leave-active { transition: opacity 0.35s, transform 0.35s cubic-bezier(.2, 1.3, .4, 1); }
.nge-rc-enter-from, .nge-rc-leave-to { opacity: 0; transform: translate(-50%, -14px); }
@media (max-width: 600px) { .nge-rc-go { display: none; } }
.nge-rf {
  position: fixed; top: 22%; left: 50%; transform: translateX(-50%); z-index: 10620;
  width: min(560px, calc(100vw - 32px)); box-sizing: border-box; padding: 26px 26px 20px; border-radius: 18px;
  text-align: center; cursor: pointer; overflow: hidden; font-family: Roboto, Inter, sans-serif; color: #e9f2ff;
  background: linear-gradient(165deg, rgba(24, 40, 82, 0.97), rgba(12, 18, 44, 0.98) 55%, rgba(30, 20, 60, 0.97));
  border: 1px solid #ffd36e; box-shadow: 0 0 40px rgba(255, 211, 110, 0.4), 0 24px 70px rgba(0, 0, 0, 0.6);
}
.nge-rf-band { position: absolute; left: 0; right: 0; top: 0; height: 10px;
  background: conic-gradient(#1a1430 25%, #fff 0 50%, #1a1430 0 75%, #fff 0) 0 0 / 10px 10px; }
.nge-rf-kicker { margin-top: 6px; font: 700 12px 'Orbitron', Inter, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: #7fe0ff; }
.nge-rf-title { margin-top: 10px; font-size: 18px; font-weight: 500; }
.nge-rf-names { margin-top: 8px; font: 800 28px/1.2 'Orbitron', Inter, sans-serif; color: #ffd36e; text-shadow: 0 0 18px rgba(255, 211, 110, 0.5); overflow-wrap: anywhere; }
.nge-rf-go { display: inline-block; margin-top: 16px; font-size: 13px; font-weight: 700; color: #1a1430; background: #ffd36e; border-radius: 999px; padding: 6px 14px; }
.nge-rf-enter-active { transition: opacity 0.4s, transform 0.5s cubic-bezier(.2, 1.4, .4, 1); }
.nge-rf-leave-active { transition: opacity 0.5s, transform 0.5s; }
.nge-rf-enter-from { opacity: 0; transform: translate(-50%, 20px) scale(0.9); }
.nge-rf-leave-to { opacity: 0; transform: translate(-50%, -10px); }
</style>
