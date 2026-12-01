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
import { listenRace } from '../util/race_cheer';
import ConfettiCelebration from 'components/ConfettiCelebration.vue';
import { takeTurn } from '../util/popup_queue';
import { raceOpen, RACE_CELLS } from '../data/race-the-lab';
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

function onLocal(e: Event) { void show((e as CustomEvent).detail || {}); }

function openCard() {
  cheer.value = null;
  document.dispatchEvent(new Event('nge:open-race-the-lab'));
}

onMounted(() => {
  document.addEventListener('nge:race-cell-done', onLocal);
  if (!raceOpen() && !ON_TEST_SITE) return;
  stop = listenRace(p => { void show(p); });
});
onUnmounted(() => {
  document.removeEventListener('nge:race-cell-done', onLocal);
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
      <span v-if="cheer.done" class="nge-rc-count">{{ cheer.done }}/18 done</span>
      <span class="nge-rc-go">Race the Lab ➜</span>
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
@media (max-width: 600px) { .nge-rc-go { font-size: 0; padding: 4px 8px; } .nge-rc-go::after { content: "➜"; font-size: 12px; } }
</style>
