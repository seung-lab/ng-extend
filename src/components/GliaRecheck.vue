<script setup lang="ts">
/**
 * Glia Recheck (Ames 2026-12-20: "Add the recheck"): the glia tagged Yes
 * before One and Fused were two answers, each shown again. Pick One or
 * Fused, press Submit, and the next one opens. Each is a Quest for
 * the player, unless they tagged that glia themselves. Fused ones go on to
 * Glia Stage 2 (functions/lost-fragments.js fragments.gliaFused).
 */
import { onMounted, onUnmounted, ref } from 'vue';
import { Uint64 } from 'neuroglancer/util/uint64';
import { currentSegLayer } from '../datasets';
import { useProofreadingBackendStore } from '../store';
import { secureWrite } from '../secure_write';
import { GLIA_CENSUS_ROWS } from '../util/glia_census';
import { showGliaExample } from '../util/glia_examples';
import { gliaStage } from '../glia_split';
import GliaStages from './GliaStages.vue';
import neuronIcon from '../../static/badges/pyr/neuron-icon-white.png';
import bannerImg from '../images/lost-fragments-banner.jpg';

defineProps<{ slim?: boolean }>();
const backend = useProofreadingBackendStore();
const PT = new Map(GLIA_CENSUS_ROWS.map(r => [r.id, r.pt]));
const queue = ref<{ id: string; root: string }[]>([]);
/** Picked, not sent: only Submit sends (Ames 2026-12-20). */
const pick = ref<'' | 'one' | 'several'>('');
const loading = ref(true);
const busy = ref(false);
const error = ref('');
let gone = false;
onUnmounted(() => { gone = true; });

function show() {
  const c = queue.value[0];
  pick.value = '';
  gliaStage.recheckLeft = queue.value.length;
  if (!c || gone) return;
  const gs = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value;
  if (!gs?.visibleSegments) { error.value = 'No segmentation layer is open.'; return; }
  gs.visibleSegments.clear();
  gs.visibleSegments.add(Uint64.parseString(c.root));
  const pt = PT.get(c.id);
  try { if (pt) (window as any).viewer.navigationState.position.value = Float32Array.from(pt); } catch { /* the viewer is not ready */ }
}
async function load() {
  if (!backend.userId) { loading.value = false; return; }
  error.value = '';
  try {
    const r = await secureWrite<{ open: [string, string][] }>('fragments.gliaRecheck');
    const q = r.open.map(([id, root]) => ({ id, root }));
    // Each player in an order of their own, so two do not press on the same one.
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    queue.value = q;
    show();
  } catch (e: any) { error.value = e?.message || 'Pyr could not reach the server. Try again in a moment.'; }
  finally { loading.value = false; }
}
onMounted(load);
async function submit() {
  const c = queue.value[0], fused = pick.value;
  if (!c || !fused || busy.value) return;
  busy.value = true; error.value = '';
  try {
    const r = await secureWrite<{ saved: boolean; already: boolean; quest: boolean }>('fragments.gliaFused', { fragmentId: c.id, fused });
    if (r.quest) document.dispatchEvent(new CustomEvent('nge:quest-confetti', { detail: {} }));
    queue.value = queue.value.slice(1);
    show();
  } catch (e: any) { error.value = e?.message || 'Could not send it. Try again in a moment.'; }
  finally { busy.value = false; }
}
function skip() { if (queue.value.length > 1 && !busy.value) { queue.value = [...queue.value.slice(1), queue.value[0]]; show(); } }
</script>

<template>
  <div class="nge-grec" :class="{ 'nge-grec--slim': slim }">
    <template v-if="!slim">
      <div class="nge-grec-banner" :style="{ backgroundImage: `url(${bannerImg})` }" role="img" aria-label="Blue cubes tumbling apart with gold neuron branches running through them"><span>Glia Recheck</span></div>
      <GliaStages />
    </template>
    <div class="nge-grec-row">
      <img v-if="slim" :src="neuronIcon" class="nge-grec-icon" alt="" aria-hidden="true" />
      <div v-if="slim" class="nge-grec-title"><b>Glia Recheck</b><span>{{ queue.length ? `${queue.length.toLocaleString('en-US')} to go` : 'All done' }}</span></div>
      <template v-if="queue.length">
        <b class="nge-grec-q">One glia, or fused?</b>
        <button class="nge-grec-btn nge-grec-one" :disabled="busy" title="One glia: one tall column" :aria-pressed="pick === 'one' ? 'true' : 'false'" :class="{ on: pick === 'one' }" @click="pick = 'one'">One</button>
        <button class="nge-grec-btn nge-grec-fused" :disabled="busy" title="Two or more columns stuck together. It goes on to Glia Stage 2, to be cut apart" :aria-pressed="pick === 'several' ? 'true' : 'false'" :class="{ on: pick === 'several' }" @click="pick = 'several'">Fused</button>
        <span class="nge-grec-end">
          <button class="nge-grec-btn" :disabled="busy || queue.length < 2" title="Not sure: go to the next one" @click="skip">Skip</button>
          <button class="nge-grec-btn nge-grec-submit" :disabled="!pick || busy" :title="pick ? 'Send your answer' : 'Pick One or Fused first'" @click="submit">Submit</button>
        </span>
      </template>
    </div>
    <div v-if="error" class="nge-grec-bad" role="alert">{{ error }}</div>
    <div v-if="!backend.userId" class="nge-grec-empty">Sign in to take a quest.</div>
    <div v-else-if="loading" class="nge-grec-empty">Finding glia to recheck…</div>
    <div v-else-if="!queue.length && !error" class="nge-grec-empty">Every glia is rechecked. Thank you!</div>
    <div v-else-if="!slim && queue.length" class="nge-grec-empty"><b>{{ queue.length.toLocaleString('en-US') }}</b> to go. Count the columns: two or more stuck together are fused. <button class="nge-grec-link" @click="showGliaExample('fused')">See glia fused together</button></div>
  </div>
</template>

<style scoped>
.nge-grec { padding: 10px 12px; color: #c9d6ea; font: 14px/1.45 'Inter', system-ui, sans-serif; }
.nge-grec--slim { padding: 0; }
.nge-grec-banner { position: relative; height: 92px; margin: -10px -12px 8px; background-size: cover; background-position: center 30%; display: flex; align-items: flex-end; padding: 0 14px 9px; }
.nge-grec-banner::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(8, 12, 24, 0) 35%, rgba(8, 12, 24, 0.85) 100%); pointer-events: none; }
.nge-grec-banner span { position: relative; z-index: 1; font: 700 16px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #eef; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.8); }
.nge-grec-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 36px; padding: 4px 0; }
.nge-grec--slim .nge-grec-row { padding: 6px 28px 6px 2px; }
.nge-grec-icon { flex: 0 0 26px; width: 26px; height: 26px; object-fit: contain; filter: drop-shadow(0 0 3px rgba(79, 207, 255, 0.5)); }
.nge-grec-title { display: flex; flex-direction: column; gap: 2px; margin-right: 6px; }
.nge-grec-title b { font: 700 13.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #9fd0ff; white-space: nowrap; }
.nge-grec-title span { font-size: 12px; color: #a9b8cc; }
.nge-grec-q { color: #fff; white-space: nowrap; }
.nge-grec-btn { padding: 6px 12px; border: 1px solid rgba(120, 160, 255, 0.35); border-radius: 6px; background: transparent; color: #a8d1ff; font: 600 13px 'Inter', sans-serif; cursor: pointer; white-space: nowrap; }
.nge-grec-btn:hover:not(:disabled) { color: #fff; border-color: #7fd8ff; background: rgba(74, 158, 255, 0.14); }
.nge-grec-btn:disabled { opacity: 0.45; cursor: default; }
.nge-grec-one, .nge-grec-fused { min-width: 68px; color: #fff; font-weight: 700; }
.nge-grec-btn.on { color: #fff; background: rgba(74, 158, 255, 0.4); border-color: #7fd8ff; box-shadow: 0 0 12px rgba(74, 158, 255, 0.4); }
.nge-grec-submit { border-color: #3eecbe; background: #0c3a30; color: #eafff7; }
.nge-grec-submit:hover:not(:disabled) { background: #11503f; border-color: #8ff7d6; }
.nge-grec-end { display: inline-flex; gap: 8px; margin-left: auto; }
.nge-grec-empty { padding: 8px 0; color: #93a0b6; }
.nge-grec-empty b { color: #ffd35a; }
.nge-grec-bad { padding: 4px 0; color: #ffb4c8; font-size: 13px; }
.nge-grec-link { padding: 0; border: 0; background: none; color: #7ecaff; font: inherit; text-decoration: underline; cursor: pointer; }
</style>
