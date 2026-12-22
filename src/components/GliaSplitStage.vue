<script setup lang="ts">
/**
 * Glia Quest, Stage 2: split fused glia (Ames 2026-12-20: "Split fused
 * glia"). One fused segment at a time: visit each glia, cut them apart with
 * Cut Mode, press Check. The server reads the cell at every glia's point and
 * only a real split counts, as one completed cell (Ames 2026-11-21).
 *
 * The lab's own groups come with a point in each glia. A segment called fused
 * in Stage 1 may not: then the player marks one in each glia, before or after
 * cutting. Opening one holds it, so two players never cut the same segment.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { Uint64 } from 'neuroglancer/util/uint64';
import { currentSegLayer } from '../datasets';
import { useProofreadingBackendStore, useUserStatsStore } from '../store';
import { cellAtCrosshair } from '../util/crosshair_cell';
import { ancestorAmong } from '../widgets/pcg_service';
import { showGliaExample, startGliaTutorial } from '../util/glia_examples';
import { GLIA_SPLIT_TITLE, GLIA_SPLIT_HOWTO as HOW } from '../util/glia_census';
import { ON_TEST_SITE } from '../hunt';
import { NURRO_IMAGES } from '../widgets/lightbulb_service';
import QuestInstructions from './QuestInstructions.vue';
import GliaStages from './GliaStages.vue';
import neuronIcon from '../../static/badges/pyr/neuron-icon-white.png';
import bannerImg from '../images/lost-fragments-banner.jpg';
import { gliaStatus, gliaPairs, gliaOpen, gliaRelease, gliaSingle, gliaCheck, gliaStage2ServerOn, setGliaStage, type GliaPair, type GliaStatus } from '../glia_split';

defineProps<{ slim?: boolean }>();
const backend = useProofreadingBackendStore();
const status = ref<GliaStatus | null>(null);
const pairs = ref<GliaPair[]>([]);
const heldByOthers = ref(0);
const loading = ref(true);
const busy = ref(false);
const checking = ref(false);
const error = ref('');
const note = ref('');
const help = ref(false);
/** "Not fused" is only picked here; Submit sends it, as every answer in Pyr
 *  (Ames 2026-12-20: "We still need the submit button. I think that should be
 *  site-wide"). */
const notFused = ref(false);
const current = ref<GliaPair | null>(null);
const marks = ref<{ pt: [number, number, number]; root: string }[]>([]);
const shown = ref<string[]>([]);

function onHow(name: string) {
  if (name === 'see-glia-fused') showGliaExample('fused');
  else if (name === 'see-glia') showGliaExample('one');
  else if (name === 'glia-tutorial') { help.value = false; startGliaTutorial(); }
}

const known = computed(() => (current.value?.glia.length || 0) > 1);
const short = (id: string) => '…' + id.slice(-6);
const letter = (i: number) => String.fromCharCode(65 + i);
const fmt = (n: number) => n.toLocaleString('en-US');
const xyz = (at?: string) => (String(at || '').match(/\d+(?:\.\d+)?/g) || []).map(Number).slice(0, 3);
/** The one thing to do next, always on the bar (Ames 2026-12-20: "This is
 *  really confusing ... Is that how it's supposed to work?"). */
const nextStep = computed(() => {
  if (notFused.value) return 'Press Submit to send it as just one glia. Changed your mind? Press Not fused again.';
  if (known.value) return 'Cut them apart (C), then press Submit. The Glia buttons take you to each one.';
  const n = marks.value.length;
  if (!n) return 'Fused? Cut them apart (C), then put the crosshairs in each one and press Add glia. Just one glia? Press Not fused, then Submit.';
  if (n === 1) return 'One added. Put the crosshairs in the next one and add it too.';
  return `${n} glia added. Add any others, then press Submit.`;
});
const canCheck = computed(() => !!current.value && (known.value || marks.value.length > 1));

function goTo(p: number[]) {
  if (p.length !== 3) return;
  try { (window as any).viewer.navigationState.position.value = Float32Array.from(p); } catch { /* the viewer is not ready */ }
}
/** Only this segment, or what it is in now.
 *  fresh: a new one is opening, so the last one's cells leave the segment list
 *  altogether, the pieces cut off it too, not only the ones Pyr put there
 *  (synapse123 2026-12-21: "After submitting a cell, that cell stays hidden in
 *  the 'in view' section").
 *  keep: back after a reload, so what the player had on screen stays and the
 *  glia are only added (Nseraf 2026-12-21: "After refresh of page game
 *  auto-repositions cursor and hides segs"; annkri: "hide every visible
 *  segment except one"). */
function showRoots(roots: string[], how: 'fresh' | 'keep' | 'same' = 'same') {
  const gs = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value;
  if (!gs?.visibleSegments) { error.value = 'No segmentation layer is open.'; return; }
  const next = [...new Set(roots)];
  if (how === 'keep') {
    shown.value = next;
    for (const r of next) { try { gs.visibleSegments.add(Uint64.parseString(r)); } catch { /* not an id */ } }
    return;
  }
  if (how === 'fresh') { try { gs.selectedSegments?.clear(); } catch { /* older viewer */ } }
  else for (const r of shown.value) if (!next.includes(r)) { try { gs.selectedSegments?.delete(Uint64.parseString(r)); } catch { /* not there */ } }
  shown.value = next;
  gs.visibleSegments.clear();
  for (const r of shown.value) gs.visibleSegments.add(Uint64.parseString(r));
}
/** The first one opened on this page: if it is still this player's, they were
 *  working on it before a reload. */
let firstOpen = true;
const OPEN_KEY = 'nge-gsplit-open';

async function load() {
  if (!backend.userId) { loading.value = false; return; }
  loading.value = true; error.value = '';
  try {
    status.value = await gliaStatus();
    if (!status.value.installed || !status.value.unlocked) return;
    const r = await gliaPairs();
    pairs.value = r.pairs; heldByOthers.value = r.heldByOthers || 0;
    await next();
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { loading.value = false; }
}
onMounted(load);

/** Open the first one nobody else has. */
async function next() {
  current.value = null; marks.value = []; notFused.value = false;
  while (pairs.value.length) {
    const p = pairs.value[0];
    let roots: string[] = [];
    if (gliaStage2ServerOn()) {
      try {
        const r = await gliaOpen(p.segmentId);
        if (r.done) { pairs.value = pairs.value.slice(1); continue; }
        roots = r.roots.filter(Boolean) as string[];
      } catch (e: any) {
        if (e?.status !== 409 && e?.status !== 404) throw e;
        pairs.value = pairs.value.slice(1); continue;
      }
    }
    current.value = p;
    // Glia added before a reload come back (Nseraf 2026-12-20: "added glias are lost if/when F5").
    marks.value = loadMarks(p.segmentId);
    // Back after a reload: leave the camera and the segments where they were.
    const want = [...(roots.length ? roots : [p.segmentId]), ...marks.value.map(m => m.root)];
    // This tab had it open before (sessionStorage lives through a reload, not a new tab).
    let lastOpen = '';
    try { lastOpen = sessionStorage.getItem(OPEN_KEY) || ''; sessionStorage.setItem(OPEN_KEY, p.segmentId); } catch { /* private window */ }
    const resumed = firstOpen && !!p.mine && lastOpen === p.segmentId;
    firstOpen = false;
    showRoots(want, resumed ? 'keep' : 'fresh');
    if (!resumed) goTo(xyz(p.glia[0]?.at || p.at));
    return;
  }
}
/** The glia added on each one, kept in this browser until it is sent or skipped. */
const MARKS_KEY = 'nge-glia-split-marks-v1';
function allMarks(): Record<string, { pt: [number, number, number]; root: string }[]> {
  try { return JSON.parse(localStorage.getItem(MARKS_KEY) || '{}') || {}; } catch { return {}; }
}
function loadMarks(seg: string) { const m = allMarks()[seg]; return Array.isArray(m) ? m.filter(x => x && x.root && Array.isArray(x.pt)) : []; }
function saveMarks(seg: string, m: { pt: [number, number, number]; root: string }[]) {
  try { const all = allMarks(); if (m.length) all[seg] = m; else delete all[seg]; localStorage.setItem(MARKS_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}
watch(marks, m => { if (current.value) saveMarks(current.value.segmentId, m); }, { deep: true });
function onScreen(root: string): boolean {
  if (shown.value.includes(root)) return true;
  try { return !!currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments?.has(Uint64.parseString(root)); } catch { return false; }
}
/** Add the finished cell at the crosshairs, as Lost Fragments' other cells
 *  (Ames 2026-12-20: "In lost fragments, you can add multiple segments, use
 *  that system"). The crosshairs must be inside it, and each one added is a
 *  cell of its own: the same cell twice means they are not cut apart yet. */
async function mark() {
  const p = current.value;
  if (!p || busy.value) return;
  busy.value = true; note.value = ''; error.value = '';
  try {
    let at = await cellAtCrosshair();
    // The 2D may still be loading at this spot: ask again for a moment.
    for (let i = 0; i < 4 && !at.supervoxel; i++) { await new Promise(r => setTimeout(r, 500)); at = await cellAtCrosshair(); }
    if (!at.root) { error.value = 'The crosshairs are not inside a glia. Right-click inside one to bring them there, then press Add glia.'; return; }
    const root = at.root;
    if (marks.value.some(m => m.root === root)) { error.value = `That is the same cell as ${short(root)}, already added. Cut them apart first, then add the other one.`; return; }
    if (!onScreen(root) && !(await ancestorAmong(root, [p.segmentId, ...shown.value]).catch(() => undefined))) { error.value = `The crosshairs are in ${short(root)}, which is not part of these glia. Right-click inside one of them.`; return; }
    if (!onScreen(root)) showRoots([...shown.value, root]);
    marks.value.push({ pt: at.position, root });
  } finally { busy.value = false; }
}
async function skip() {
  const p = current.value;
  if (!p || busy.value) return;
  busy.value = true; note.value = ''; error.value = '';
  try {
    if (gliaStage2ServerOn()) await gliaRelease(p.segmentId).catch(() => undefined);
    saveMarks(p.segmentId, []);
    pairs.value = [...pairs.value.filter(x => x !== p), { ...p, mine: false }];
    await next();
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { busy.value = false; }
}
async function single() {
  const p = current.value;
  if (!p || busy.value) return;
  busy.value = true; note.value = ''; error.value = '';
  try {
    const r = await gliaSingle(p.segmentId);
    // One glia is a completed cell (Ames 2026-12-20: "one glia is always a completed cell").
    if (!r.already) countCompleted(p, p.segmentId, xyz(p.at));
    saveMarks(p.segmentId, []); pairs.value = pairs.value.filter(x => x !== p);
    note.value = r.already ? 'Someone already answered that one. Here is the next.' : 'Saved as one glia. That counts as a completed cell.';
    await next();
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { busy.value = false; }
}
/** A checked split is one completed cell: the mark_complete row Lost
 *  Fragments' Complete logs, on the first glia's new root. */
function countCompleted(p: GliaPair, root: string | null, at: number[]) {
  try {
    if (!root || !backend.userId) return;
    backend.logEdit({ operation: 'mark_complete', segment_after: root, coordinates: at.join(', '), metadata: { root_id: root, muller_glia_split: p.segmentId } });
    const stats = useUserStatsStore();
    stats.setStats({ cellsSubmitted: stats.stats.cellsSubmitted + 1 });
    stats.logDailyCellComplete();
    // The completed cell celebration, not a Quest's (Ames 2026-12-20: "that counts toward cell complete").
    backend.pendingCellCelebration = { totalCells: stats.stats.cellsSubmitted, imageUrl: NURRO_IMAGES[Math.floor(Math.random() * NURRO_IMAGES.length)], segId: root };
  } catch { /* the split is saved either way */ }
}
async function check() {
  const p = current.value;
  if (!p || !canCheck.value || checking.value) return;
  checking.value = true; note.value = ''; error.value = '';
  try {
    const r = await gliaCheck(p.segmentId, known.value ? undefined : marks.value.map(m => m.pt));
    if (r.split) {
      if (!r.already) {
        countCompleted(p, r.roots[0], known.value ? xyz(p.glia[0].at) : marks.value[0].pt);
        if (status.value) { status.value.split += 1; status.value.splitAll += 1; }
      }
      saveMarks(p.segmentId, []); pairs.value = pairs.value.filter(x => x !== p);
      note.value = r.already ? 'Someone already split that one. Here is the next.' : 'Split! That counts as a completed cell. Here is the next one.';
      await next();
    } else if (r.unreadable) error.value = 'Could not read the cell at one of the points. Try again in a moment.';
    else {
      const roots = r.roots.filter(Boolean) as string[];
      if (roots.length) showRoots(roots);
      error.value = 'Some glia are still joined. Run Find Path between them to find the next join.';
    }
  } catch (e: any) { error.value = e?.message || String(e); }
  finally { checking.value = false; }
}
</script>

<template>
  <div class="nge-gsplit" :class="{ 'nge-gsplit--slim': slim }">
    <QuestInstructions v-if="help" v-bind="HOW" @close="help = false" @action="onHow" />
    <template v-if="!slim">
      <div class="nge-gsplit-banner" :style="{ backgroundImage: `url(${bannerImg})` }" role="img" aria-label="Blue cubes tumbling apart with gold neuron branches running through them"><span>{{ GLIA_SPLIT_TITLE }}</span></div>
      <GliaStages />
      <div v-if="ON_TEST_SITE" class="nge-gsplit-test">Test site: cuts and Submit here are real.</div>
    </template>
    <div class="nge-gsplit-row">
      <img v-if="slim" :src="neuronIcon" class="nge-gsplit-icon" alt="" aria-hidden="true" />
      <div class="nge-gsplit-title">
        <b>{{ slim ? GLIA_SPLIT_TITLE : 'One glia, or fused?' }}</b>
        <button v-if="slim" class="nge-gsplit-link" title="Back to Stage 1: is it a glia?" @click="setGliaStage(1)">Split fused glia</button>
      </div>
      <button class="nge-gsplit-q" :class="{ on: help }" title="How to split fused glia" aria-label="How to split fused glia" @click="help = !help">?</button>
      <template v-if="current">
        <template v-if="known">
          <button v-for="(g, i) in current.glia" :key="g.index" class="nge-gsplit-btn nge-gsplit-glia" :title="`Go to ${g.index}`" @click="goTo(xyz(g.at))">Glia {{ letter(i) }}</button>
        </template>
        <template v-else>
          <span v-for="(m, i) in marks" :key="m.root" class="nge-gsplit-mark">
            <button class="nge-gsplit-btn nge-gsplit-glia" :title="`Cell ${m.root}. Go to it`" @click="goTo(m.pt)">{{ short(m.root) }}</button>
            <button class="nge-gsplit-x" :aria-label="`Remove ${m.root}`" title="Take it off the list" @click="marks.splice(i, 1)">&times;</button>
          </span>
          <button class="nge-gsplit-btn" :disabled="busy" title="Put the crosshairs inside one glia, then press this. One point in each glia, so Pyr can check they are separate." @click="mark">{{ marks.length ? 'Add another glia' : 'Add glia' }}</button>
        </template>
        <span class="nge-gsplit-end">
          <button v-if="current.from === 'quest'" class="nge-gsplit-btn" :disabled="busy" title="It is not fused: one glia, nothing to cut" :aria-pressed="notFused ? 'true' : 'false'" :class="{ on: notFused }" @click="notFused = !notFused">Not fused</button>
          <button class="nge-gsplit-btn" :disabled="busy || checking" title="Give this one back and go to the next" @click="skip">Skip</button>
          <button class="nge-gsplit-btn nge-gsplit-check" :disabled="!(notFused || canCheck) || checking || busy" :title="notFused ? 'Send it as one glia' : canCheck ? 'Pyr checks that each glia is its own cell now' : 'Add each glia first, two or more'" @click="notFused ? single() : check()">{{ checking ? 'Checking…' : 'Submit' }}</button>
        </span>
      </template>
    </div>
    <div v-if="error" class="nge-gsplit-msg nge-gsplit-msg--bad" role="alert">{{ error }}</div>
    <div v-else-if="current" class="nge-gsplit-step" role="status"><div v-if="note" class="nge-gsplit-msg">{{ note }}</div>{{ nextStep }}</div>
    <div v-else-if="note" class="nge-gsplit-msg" role="status">{{ note }}</div>
    <div v-if="!backend.userId" class="nge-gsplit-empty">Sign in to take a quest.</div>
    <div v-else-if="loading" class="nge-gsplit-empty">Finding fused glia…</div>
    <div v-else-if="status && !status.unlocked" class="nge-gsplit-empty">Stage 2 opens after {{ status.unlockAfter }} answers in Stage 1. You have {{ status.answered }}.</div>
    <div v-else-if="status && !current && !error" class="nge-gsplit-empty">{{ heldByOthers ? `The ${fmt(heldByOthers)} left ${heldByOthers === 1 ? 'is' : 'are'} with other players. Thank you!` : 'Every glia is done. Thank you!' }}</div>
    <div v-if="!slim && status?.unlocked" class="nge-gsplit-foot"><b>{{ fmt(pairs.length) }}</b> to go. You split {{ fmt(status.split) }}, everyone {{ fmt(status.splitAll) }}.</div>
  </div>
</template>

<style scoped>
.nge-gsplit { padding: 10px 12px; color: #c9d6ea; font: 14px/1.45 'Inter', system-ui, sans-serif; }
.nge-gsplit--slim { padding: 0; }
.nge-gsplit-banner { position: relative; height: 92px; margin: -10px -12px 8px; background-size: cover; background-position: center 30%; display: flex; align-items: flex-end; padding: 0 14px 9px; }
.nge-gsplit-banner::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(8, 12, 24, 0) 35%, rgba(8, 12, 24, 0.85) 100%); pointer-events: none; }
.nge-gsplit-banner span { position: relative; z-index: 1; font: 700 16px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #eef; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.8); }
.nge-gsplit-test { margin: 0 0 8px; padding: 5px 8px; border: 1px dashed rgba(126, 202, 255, 0.35); border-radius: 6px; background: rgba(74, 158, 255, 0.08); color: #9fd0ff; font-size: 12.5px; }
.nge-gsplit-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 36px; padding: 4px 0; }
.nge-gsplit--slim .nge-gsplit-row { padding: 6px 28px 6px 2px; }
.nge-gsplit-icon { flex: 0 0 26px; width: 26px; height: 26px; object-fit: contain; filter: drop-shadow(0 0 3px rgba(79, 207, 255, 0.5)); }
.nge-gsplit-title { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; color: #fff; }
.nge-gsplit--slim .nge-gsplit-title b { font: 700 13.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #9fd0ff; }
.nge-gsplit-link { padding: 0; border: 0; background: none; color: #a9b8cc; font: 12px 'Inter', sans-serif; cursor: pointer; white-space: nowrap; }
.nge-gsplit-link:hover { color: #fff; text-decoration: underline; }
.nge-gsplit-q { width: 22px; height: 22px; padding: 0; border-radius: 50%; border: 1px solid rgba(127, 190, 255, 0.5); background: transparent; color: #9fd0ff; font: 700 12px 'Inter', sans-serif; cursor: pointer; }
.nge-gsplit-q:hover, .nge-gsplit-q.on { background: rgba(74, 158, 255, 0.3); color: #fff; }
.nge-gsplit-btn { padding: 6px 11px; border: 1px solid rgba(120, 160, 255, 0.35); border-radius: 6px; background: transparent; color: #a8d1ff; font: 600 13px 'Inter', sans-serif; cursor: pointer; white-space: nowrap; }
.nge-gsplit-btn:hover:not(:disabled) { color: #fff; border-color: #7fd8ff; background: rgba(74, 158, 255, 0.14); }
.nge-gsplit-btn:disabled { opacity: 0.5; cursor: default; }
.nge-gsplit-btn.on { color: #fff; background: rgba(74, 158, 255, 0.4); border-color: #7fd8ff; box-shadow: 0 0 12px rgba(74, 158, 255, 0.4); }
.nge-gsplit-glia { border-color: rgba(103, 245, 203, 0.4); color: #a6ffd6; }
.nge-gsplit-check { border-color: #3eecbe; background: #0c3a30; color: #eafff7; }
.nge-gsplit-check:hover:not(:disabled) { background: #11503f; border-color: #8ff7d6; }
.nge-gsplit-mark { display: inline-flex; align-items: center; gap: 2px; }
.nge-gsplit-x { padding: 0 4px; border: 0; background: none; color: #93a0b6; font-size: 15px; line-height: 1; cursor: pointer; }
.nge-gsplit-x:hover { color: #fff; }
.nge-gsplit-end { display: inline-flex; gap: 8px; margin-left: auto; }
.nge-gsplit-step { padding: 2px 28px 6px 2px; color: #bcd8f5; font-size: 13px; }
.nge-gsplit-msg { padding: 4px 0; color: #a6ffd6; font-size: 13px; }
.nge-gsplit-msg--bad { color: #ffb4c8; }
.nge-gsplit-empty { padding: 10px 0; color: #93a0b6; }
.nge-gsplit-foot { padding-top: 8px; color: #93a0b6; font-size: 12.5px; }
.nge-gsplit-foot b { color: #ffd35a; }
</style>
