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
import { computed, onMounted, ref } from 'vue';
import { Uint64 } from 'neuroglancer/util/uint64';
import { currentSegLayer } from '../datasets';
import { useProofreadingBackendStore, useUserStatsStore } from '../store';
import { cellAtCrosshair } from '../util/crosshair_cell';
import { showGliaExample, startGliaTutorial } from '../util/glia_examples';
import { GLIA_CENSUS_TITLE } from '../util/glia_census';
import { ON_TEST_SITE } from '../hunt';
import QuestInstructions from './QuestInstructions.vue';
import GliaStages from './GliaStages.vue';
import neuronIcon from '../../static/badges/pyr/neuron-icon-white.png';
import bannerImg from '../images/lost-fragments-banner.jpg';
import gliaImg from '../images/glia-quest-howto.png';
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
const current = ref<GliaPair | null>(null);
const marks = ref<[number, number, number][]>([]);
const shown = ref<string[]>([]);

const HOW = {
  kicker: GLIA_CENSUS_TITLE, title: 'How to split fused glia',
  lead: '<b>This is Stage 2: cut fused glia apart.</b> Each one is two or more glia stuck together. Your cuts are real edits.', leadKey: 'howto.glia_split.lead',
  steps: [
    '<b>Visit each glia.</b> Every glia is its own tall column, so count the columns. <a href="#" data-nge-action="see-glia-fused">See glia fused together</a>.',
    '<b>Find the join.</b> Press <b>F</b> for Find Path, <b>Ctrl+click</b> one glia and then the other, and press <b>Enter</b>. The path runs through the join.',
    '<b>Cut it.</b> Press <b>C</b> for Cut Mode. Put red points on one glia and blue on the other, near the join.',
    '<b>Press Check.</b> Glia often join in more than one place. If they are still together, find the next join.',
    '<b>New to this?</b> <a href="#" data-nge-action="glia-tutorial">Take the tutorial</a>.',
  ], stepsKey: 'howto.glia_split',
  imageKey: 'howto.glia_split.image', image: gliaImg, imageAlt: 'A Müller glia in 3D: one tall purple column with little projections all the way down',
  legend: [] as { name: string; color: string }[], tall: true, circuit: true,
};
function onHow(name: string) {
  if (name === 'see-glia-fused') showGliaExample('fused');
  else if (name === 'see-glia') showGliaExample('one');
  else if (name === 'glia-tutorial') { help.value = false; startGliaTutorial(); }
}

const known = computed(() => (current.value?.glia.length || 0) > 1);
const letter = (i: number) => String.fromCharCode(65 + i);
const fmt = (n: number) => n.toLocaleString('en-US');
const xyz = (at?: string) => (String(at || '').match(/\d+(?:\.\d+)?/g) || []).map(Number).slice(0, 3);
const canCheck = computed(() => !!current.value && (known.value || marks.value.length > 1));

function goTo(p: number[]) {
  if (p.length !== 3) return;
  try { (window as any).viewer.navigationState.position.value = Float32Array.from(p); } catch { /* the viewer is not ready */ }
}
/** Only this segment, or what it is in now. */
function showRoots(roots: string[]) {
  const gs = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value;
  if (!gs?.visibleSegments) { error.value = 'No segmentation layer is open.'; return; }
  shown.value = [...new Set(roots)];
  gs.visibleSegments.clear();
  for (const r of shown.value) gs.visibleSegments.add(Uint64.parseString(r));
}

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
  current.value = null; marks.value = [];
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
    showRoots(roots.length ? roots : [p.segmentId]);
    goTo(xyz(p.glia[0]?.at || p.at));
    return;
  }
}
async function mark() {
  busy.value = true; note.value = ''; error.value = '';
  try {
    const at = await cellAtCrosshair();
    if (!at.root) { error.value = at.problem || 'Could not read the crosshairs.'; return; }
    const visible = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    let on = shown.value.includes(at.root);
    try { on = on || !!visible?.has(Uint64.parseString(at.root)); } catch { /* */ }
    if (!on) { error.value = 'The crosshairs are not in these glia. Move them into a trunk and try again.'; return; }
    if (marks.value.some(m => m.every((n, i) => n === at.position[i]))) { error.value = 'That point is marked already. Move to the next glia.'; return; }
    marks.value.push(at.position);
  } finally { busy.value = false; }
}
async function skip() {
  const p = current.value;
  if (!p || busy.value) return;
  busy.value = true; note.value = ''; error.value = '';
  try {
    if (gliaStage2ServerOn()) await gliaRelease(p.segmentId).catch(() => undefined);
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
    await gliaSingle(p.segmentId);
    pairs.value = pairs.value.filter(x => x !== p);
    note.value = 'Saved as one glia. On to the next one!';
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
  } catch { /* the split is saved either way */ }
}
async function check() {
  const p = current.value;
  if (!p || !canCheck.value || checking.value) return;
  checking.value = true; note.value = ''; error.value = '';
  try {
    const r = await gliaCheck(p.segmentId, known.value ? undefined : marks.value);
    if (r.split) {
      if (!r.already) {
        countCompleted(p, r.roots[0], known.value ? xyz(p.glia[0].at) : marks.value[0]);
        if (status.value) { status.value.split += 1; status.value.splitAll += 1; }
        document.dispatchEvent(new CustomEvent('nge:quest-confetti', { detail: {} }));
      }
      pairs.value = pairs.value.filter(x => x !== p);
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
      <div class="nge-gsplit-banner" :style="{ backgroundImage: `url(${bannerImg})` }" role="img" aria-label="Blue cubes tumbling apart with gold neuron branches running through them"><span>{{ GLIA_CENSUS_TITLE }}</span></div>
      <GliaStages />
      <div v-if="ON_TEST_SITE" class="nge-gsplit-test">Test site: cuts and Check here are real.</div>
    </template>
    <div class="nge-gsplit-row">
      <img v-if="slim" :src="neuronIcon" class="nge-gsplit-icon" alt="" aria-hidden="true" />
      <div class="nge-gsplit-title">
        <b>{{ slim ? GLIA_CENSUS_TITLE : 'Cut them apart, then press Check.' }}</b>
        <button v-if="slim" class="nge-gsplit-link" title="Back to Stage 1: is it a glia?" @click="setGliaStage(1)">Stage 2. Split fused glia</button>
      </div>
      <button class="nge-gsplit-q" :class="{ on: help }" title="How to split fused glia" aria-label="How to split fused glia" @click="help = !help">?</button>
      <template v-if="current">
        <template v-if="known">
          <button v-for="(g, i) in current.glia" :key="g.index" class="nge-gsplit-btn nge-gsplit-glia" :title="`Go to ${g.index}`" @click="goTo(xyz(g.at))">Glia {{ letter(i) }}</button>
        </template>
        <template v-else>
          <span v-for="(m, i) in marks" :key="m.join()" class="nge-gsplit-mark">
            <button class="nge-gsplit-btn nge-gsplit-glia" :title="`Go to glia ${letter(i)}: ${m.join(', ')}`" @click="goTo(m)">Glia {{ letter(i) }}</button>
            <button class="nge-gsplit-x" :aria-label="`Remove glia ${letter(i)}`" title="Remove this point" @click="marks.splice(i, 1)">&times;</button>
          </span>
          <button class="nge-gsplit-btn" :disabled="busy" title="Put the crosshairs in a glia's trunk, then press this. One point in each glia." @click="mark">Mark a glia</button>
        </template>
        <span class="nge-gsplit-end">
          <button v-if="current.from === 'quest'" class="nge-gsplit-btn" :disabled="busy" title="It is not fused: one glia, nothing to cut" @click="single">It is one glia</button>
          <button class="nge-gsplit-btn" :disabled="busy || checking" title="Give this one back and go to the next" @click="skip">Skip</button>
          <button class="nge-gsplit-btn nge-gsplit-check" :disabled="!canCheck || checking || busy" :title="canCheck ? 'Pyr checks that each glia is its own cell now' : 'Mark a point in each glia first, two or more'" @click="check">{{ checking ? 'Checking…' : 'Check' }}</button>
        </span>
      </template>
    </div>
    <div v-if="error" class="nge-gsplit-msg nge-gsplit-msg--bad" role="alert">{{ error }}</div>
    <div v-else-if="note" class="nge-gsplit-msg" role="status">{{ note }}</div>
    <div v-if="!backend.userId" class="nge-gsplit-empty">Sign in to take a quest.</div>
    <div v-else-if="loading" class="nge-gsplit-empty">Finding fused glia…</div>
    <div v-else-if="status && !status.unlocked" class="nge-gsplit-empty">Stage 2 opens after {{ status.unlockAfter }} answers in Stage 1. You have {{ status.answered }}.</div>
    <div v-else-if="status && !current && !error" class="nge-gsplit-empty">{{ heldByOthers ? `The ${fmt(heldByOthers)} left ${heldByOthers === 1 ? 'is' : 'are'} with other players. Thank you!` : 'Every fused glia is split. Thank you!' }}</div>
    <div v-if="!slim && status?.unlocked" class="nge-gsplit-foot"><b>{{ fmt(pairs.length) }}</b> to split. You split {{ fmt(status.split) }}, everyone {{ fmt(status.splitAll) }}.</div>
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
.nge-gsplit-glia { border-color: rgba(103, 245, 203, 0.4); color: #a6ffd6; }
.nge-gsplit-check { border-color: #3eecbe; background: #0c3a30; color: #eafff7; }
.nge-gsplit-check:hover:not(:disabled) { background: #11503f; border-color: #8ff7d6; }
.nge-gsplit-mark { display: inline-flex; align-items: center; gap: 2px; }
.nge-gsplit-x { padding: 0 4px; border: 0; background: none; color: #93a0b6; font-size: 15px; line-height: 1; cursor: pointer; }
.nge-gsplit-x:hover { color: #fff; }
.nge-gsplit-end { display: inline-flex; gap: 8px; margin-left: auto; }
.nge-gsplit-msg { padding: 4px 0; color: #a6ffd6; font-size: 13px; }
.nge-gsplit-msg--bad { color: #ffb4c8; }
.nge-gsplit-empty { padding: 10px 0; color: #93a0b6; }
.nge-gsplit-foot { padding-top: 8px; color: #93a0b6; font-size: 12.5px; }
.nge-gsplit-foot b { color: #ffd35a; }
</style>
