<script setup lang="ts">
/**
 * Race the Lab (Ames 2026-11-30): the card for the 18 ganglion cells the
 * Princeton Tracers get on Wednesday. Opened by `nge:open-race-the-lab`
 * (the Play card's banner, the test panel). Each cell is open, being
 * completed by someone, or completed and named for who did it. See
 * src/data/race-the-lab.ts.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { supabase } from '../supabase';
import { useProofreadingBackendStore, useCellHistoryStore } from '../store';
import { DATASETS, switchToDataset } from '../datasets';
import { datasetHere } from '../util/play';
import { ON_TEST_SITE } from '../hunt';
import { RACE_NAME, RACE_DATASET, RACE_ENDS, RACE_CELLS, type RaceCell } from '../data/race-the-lab';

const backend = useProofreadingBackendStore();
const history = useCellHistoryStore();
const open = ref(false);
const AFTER_SWITCH = 'nge-race-after-switch';

interface Row extends RaceCell { n: number; taskId: number | null; state: 'open' | 'held' | 'done'; who: string; mine: boolean; }
const tasks = ref<Map<string, { id: number; status: string; assigned_to: string | null }>>(new Map());
const names = ref<Map<string, string>>(new Map());
const loaded = ref(false);
/** No tasks yet (before supabase-race-the-lab.sql): a test site shows how it
 *  will look, with made-up progress. */
const preview = computed(() => loaded.value && tasks.value.size === 0);
const PREVIEW: Record<number, ['held' | 'done', string]> = { 2: ['done', 'Nseraf'], 5: ['done', 'kfay'], 9: ['held', 'azurejay'], 13: ['done', 'Annkri'] };

const rows = computed<Row[]>(() => RACE_CELLS.map((c, i) => {
  const n = i + 1;
  if (preview.value) {
    const p = PREVIEW[n];
    return { ...c, n, taskId: null, state: p ? p[0] : 'open', who: p ? p[1] : '', mine: false };
  }
  const t = tasks.value.get(c.listed) || tasks.value.get(c.now);
  const state = !t ? 'open' : t.status === 'completed' ? 'done' : (t.status === 'assigned' || t.status === 'in_progress') ? 'held' : 'open';
  const who = t?.assigned_to ? names.value.get(t.assigned_to) || 'a player' : '';
  return { ...c, n, taskId: t?.id ?? null, state, who, mine: !!t?.assigned_to && t.assigned_to === backend.userId };
}));
const done = computed(() => rows.value.filter(r => r.state === 'done').length);
const left = computed(() => rows.value.filter(r => r.state === 'open').length);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | undefined;
const countdown = computed(() => {
  const ms = RACE_ENDS - now.value;
  if (ms <= 0) return 'The class has these cells now';
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60;
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : `${h}h ${m}m left`;
});

async function load() {
  try {
    const ids = RACE_CELLS.flatMap(c => [c.listed, c.now]);
    const { data, error } = await supabase.from('proofreading_tasks').select('id,segment_id,status,assigned_to')
      .eq('dataset', RACE_DATASET).eq('quest_category', RACE_NAME).in('segment_id', [...new Set(ids)]);
    const m = new Map<string, { id: number; status: string; assigned_to: string | null }>();
    if (!error) for (const t of (data || []) as any[]) m.set(String(t.segment_id), t);
    tasks.value = m;
    const who = [...new Set([...m.values()].map(t => t.assigned_to).filter((x): x is string => !!x))];
    if (who.length) {
      const { data: us } = await supabase.from('users').select('id,display_name,username').in('id', who);
      names.value = new Map(((us || []) as any[]).map(u => [u.id, u.display_name || u.username || 'a player']));
    }
  } catch { tasks.value = new Map(); }
  loaded.value = true;
}

const onRetina = () => datasetHere()?.id === RACE_DATASET;
const busy = ref(0);
const note = ref('');
async function mapIt(r: Row) {
  note.value = '';
  if (!onRetina()) {
    const ds = DATASETS.find(d => d.id === RACE_DATASET);
    if (!ds) return;
    try { sessionStorage.setItem(AFTER_SWITCH, String(r.n)); } catch { /* */ }
    open.value = false;
    await switchToDataset(ds);
    return;
  }
  busy.value = r.n;
  try {
    if (r.state === 'open' && r.taskId != null) {
      if (!backend.userId) { note.value = 'Sign in to take a cell.'; return; }
      const ok = await backend.claimTask(r.taskId);
      if (!ok) { note.value = backend.error || 'Could not take this cell.'; return; }
      await load();
    } else if (r.state === 'open' && preview.value) {
      note.value = 'Preview: on the live site this takes the cell for you. Here it only flies you to it.';
    }
    history.jumpToCell(r.now, r.point);
    if (r.taskId != null && (r.mine || r.state === 'open')) {
      open.value = false;
      document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } }));
    }
  } finally { busy.value = 0; }
}

/** For Ames: the class list in two parts, to paste. */
const copied = ref(false);
async function copyClassList() {
  const fair = rows.value.filter(r => r.state === 'done').map(r => `${r.now}\t${r.who}`);
  const rest = rows.value.filter(r => r.state !== 'done').map(r => r.now);
  const text = `Science Fair (completed in Pyr)\n${fair.join('\n') || '(none yet)'}\n\nTo trace\n${rest.join('\n')}\n`;
  try { await navigator.clipboard.writeText(text); copied.value = true; setTimeout(() => { copied.value = false; }, 1800); } catch { /* */ }
}

function show() { open.value = true; now.value = Date.now(); void load(); }
onMounted(() => {
  document.addEventListener('nge:open-race-the-lab', show);
  tick = setInterval(() => { now.value = Date.now(); }, 30000);
  // Came from "Map it" on another dataset: open the card on that cell.
  let n = 0;
  try { n = Number(sessionStorage.getItem(AFTER_SWITCH) || 0); sessionStorage.removeItem(AFTER_SWITCH); } catch { /* */ }
  if (n) setTimeout(async () => { show(); await load(); const r = rows.value[n - 1]; if (r && onRetina()) void mapIt(r); }, 2500);
});
onUnmounted(() => { document.removeEventListener('nge:open-race-the-lab', show); if (tick) clearInterval(tick); });
const short = (id: string) => '…' + id.slice(-6);
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="nge-race-screen" @click.self="open = false">
      <section class="ng-extend nge-race" role="dialog" aria-label="Race the Lab">
        <button class="nge-race-x" type="button" aria-label="Close" @click="open = false">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
        <div class="nge-race-kicker">Retina · Ganglion cell layer · {{ countdown }}</div>
        <h2 class="nge-race-title">Race the Lab</h2>
        <p class="nge-race-blurb">These cells need proofreading, but the proofreading manager is on vacation! Map as many as you can before she's back on Wednesday and sends these off to the Princeton Tracers.</p>
        <p class="nge-race-blurb nge-race-blurb--small">Every cell you complete is named for you, and goes on the class list as a Science Fair cell, done in Pyr.</p>

        <div class="nge-race-progress" :aria-label="`${done} of 18 completed`">
          <div class="nge-race-bar"><i :style="{ width: (done / 18 * 100) + '%' }"></i></div>
          <span><b>{{ done }}</b> of 18 completed · {{ left }} open</span>
        </div>

        <div v-if="preview && ON_TEST_SITE" class="nge-race-preview">Preview with made-up progress: the cells are not in the Cell Library yet.</div>
        <div v-if="note" class="nge-race-note">{{ note }}</div>

        <ol class="nge-race-grid">
          <li v-for="r in rows" :key="r.listed" class="nge-race-cell" :class="'nge-race-cell--' + r.state">
            <span class="nge-race-n">{{ r.n }}</span>
            <span class="nge-race-name">{{ r.state === 'done' ? `${r.who}'s cell` : `Ganglion ${r.n}` }}</span>
            <span class="nge-race-id" :title="r.now">{{ short(r.now) }}</span>
            <span v-if="r.state === 'done'" class="nge-race-state">Completed</span>
            <span v-else-if="r.state === 'held'" class="nge-race-state">{{ r.mine ? 'Yours' : r.who + ' is on it' }}</span>
            <button v-if="r.state === 'open' || r.mine" class="nge-race-go" type="button" :disabled="busy === r.n" @click="mapIt(r)">
              {{ r.mine ? 'Go to it' : 'Map it' }}
            </button>
          </li>
        </ol>

        <div v-if="backend.isAdmin" class="nge-race-admin">
          <button type="button" class="nge-race-copy" @click="copyClassList">{{ copied ? 'Copied' : 'Copy the class list' }}</button>
          <span>Science Fair cells first, then the ones still to trace.</span>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style>
.nge-race-screen { position: fixed; inset: 0; z-index: 10050; background: rgba(4, 8, 20, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
.nge-race { position: relative; width: min(640px, 100%); max-height: calc(100vh - 32px); overflow: auto; padding: 22px 24px 20px; border-radius: 16px;
  background: linear-gradient(160deg, rgba(20, 34, 66, 0.97), rgba(12, 20, 44, 0.97)); border: 1px solid rgba(127, 224, 255, 0.35);
  box-shadow: 0 0 0 1px rgba(255, 200, 90, 0.12) inset, 0 18px 60px rgba(0, 0, 0, 0.5), 0 0 40px rgba(127, 224, 255, 0.12); color: #e6f0ff; font-family: inherit; }
.nge-race-x { position: absolute; top: 12px; right: 12px; background: none; border: 0; color: rgba(230, 240, 255, 0.7); cursor: pointer; padding: 6px; border-radius: 6px; }
.nge-race-x:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
.nge-race-kicker { font: 600 10px/1.2 ui-monospace, 'Cascadia Code', monospace; letter-spacing: 0.14em; text-transform: uppercase; color: rgb(255, 205, 110); }
.nge-race-title { margin: 6px 0 8px; font-size: 26px; font-weight: 800; letter-spacing: 0.01em;
  background: linear-gradient(90deg, #7fe0ff, #ffd36e); -webkit-background-clip: text; background-clip: text; color: transparent; }
.nge-race-blurb { margin: 0 0 8px; font-size: 14px; line-height: 1.45; color: rgba(230, 240, 255, 0.92); }
.nge-race-blurb--small { font-size: 12.5px; color: rgba(200, 215, 235, 0.75); }
.nge-race-progress { display: flex; align-items: center; gap: 12px; margin: 14px 0 10px; font-size: 12.5px; color: rgba(200, 215, 235, 0.85); }
.nge-race-progress b { color: #ffd36e; font-size: 15px; }
.nge-race-bar { flex: 1; height: 8px; border-radius: 99px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
.nge-race-bar i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, #7fe0ff, #ffd36e); transition: width 0.4s; }
.nge-race-preview, .nge-race-note { margin: 0 0 10px; padding: 7px 10px; border-radius: 8px; font-size: 12px; background: rgba(255, 211, 110, 0.1); border: 1px dashed rgba(255, 211, 110, 0.4); color: rgb(255, 225, 160); }
.nge-race-note { background: rgba(127, 224, 255, 0.08); border-color: rgba(127, 224, 255, 0.35); color: #cdeeff; }
.nge-race-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.nge-race-cell { position: relative; display: flex; flex-direction: column; gap: 3px; padding: 9px 10px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(127, 224, 255, 0.16); min-width: 0; }
.nge-race-cell--done { background: rgba(255, 211, 110, 0.09); border-color: rgba(255, 211, 110, 0.45); }
.nge-race-cell--held { border-color: rgba(127, 224, 255, 0.45); }
.nge-race-n { position: absolute; top: 8px; right: 10px; font: 600 10px/1 ui-monospace, monospace; color: rgba(200, 215, 235, 0.45); }
.nge-race-name { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 18px; }
.nge-race-cell--done .nge-race-name { color: #ffd36e; }
.nge-race-id { font: 500 10.5px/1 ui-monospace, monospace; color: rgba(200, 215, 235, 0.55); }
.nge-race-state { font-size: 11px; color: rgba(200, 215, 235, 0.8); }
.nge-race-cell--done .nge-race-state { color: rgb(255, 225, 160); }
.nge-race-go { margin-top: 4px; align-self: flex-start; padding: 4px 12px; border-radius: 99px; border: 1px solid rgba(127, 224, 255, 0.6); background: rgba(127, 224, 255, 0.14); color: #dff6ff; font-size: 12px; font-weight: 700; cursor: pointer; }
.nge-race-go:hover:not(:disabled) { background: rgba(127, 224, 255, 0.28); }
.nge-race-go:disabled { opacity: 0.5; cursor: wait; }
.nge-race-admin { display: flex; align-items: center; gap: 10px; margin-top: 14px; font-size: 11.5px; color: rgba(200, 215, 235, 0.65); }
.nge-race-copy { padding: 5px 12px; border-radius: 8px; border: 1px solid rgba(255, 211, 110, 0.5); background: rgba(255, 211, 110, 0.1); color: #ffe3a3; font-size: 12px; cursor: pointer; }
@media (max-width: 560px) { .nge-race-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .nge-race { padding: 18px 16px; } }
</style>
