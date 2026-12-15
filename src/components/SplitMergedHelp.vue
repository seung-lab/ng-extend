<script setup lang="ts">
/**
 * "Split or Merged?" (Ames 2026-12-06, tiikerikani's report 688: "rather have
 * an (i) there than the written line - (i) can have a popup with examples in
 * EM /3D"). Opened by the (i) beside the two buttons on a Cilia Quest Submit
 * form.
 *
 * The Split pictures are a real retina cell, H20 amacrine F10888 of the first
 * Cilia Quest 2 batch: its cilium is a segment of its own, so it is shown in a
 * second color. 3D is the two real meshes; EM is the real images cut along
 * the cilium with the two segments tinted. Nothing in them is drawn.
 *
 * Merged has no picture yet. Since Celia's report 769 (2026-12-15) the two
 * are only Split (part or all of the cilium detached from the cell) and
 * Merged (all of it attached); there is no Neither.
 */
import { onMounted, onUnmounted } from 'vue';
import EditableText from './EditableText.vue';
import { findDatasetByCanonical } from '../datasets';
import splitImg from '../images/cilium-split.jpg';

const emit = defineEmits<{ (e: 'close'): void }>();

/** The Split example: the cell, and its cilium's own segment. */
const SPLIT = { cell: '720575940580834925', cilium: '720575940558719289', position: [33912, 25628, 1665] };
const CELL = '#46aaff', PIECE = '#b48cff';

/** Open the Split example in a new tab, so the cell in hand stays as it is. */
function openSplit() {
  const dataset = findDatasetByCanonical('stroeh_mouse_retina');
  const layers = (dataset?.layers ?? []).map((l: any) =>
      typeof l?.type === 'string' && l.type.startsWith('segmentation') ?
          { ...l, segments: [SPLIT.cell, SPLIT.cilium], segmentColors: { [SPLIT.cell]: CELL, [SPLIT.cilium]: PIECE } } :
          { ...l });
  const state = {
    dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] },
    position: SPLIT.position, crossSectionScale: 0.4, projectionScale: 420, layout: 'xy-3d', layers,
  };
  window.open(`${window.location.origin}${window.location.pathname}#!${encodeURIComponent(JSON.stringify(state))}`, '_blank', 'noopener');
}
function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); emit('close'); } }
onMounted(() => window.addEventListener('keydown', onKey, true));
onUnmounted(() => window.removeEventListener('keydown', onKey, true));
const pic = (i: number) => ({ backgroundImage: `url(${splitImg})`, backgroundSize: '200% 100%', backgroundPosition: `${i * 100}% 0` });
</script>

<template>
  <Teleport to="body">
    <div class="nge-sm-screen" @click.self="emit('close')">
      <section class="nge-sm" role="dialog" aria-label="Split or Merged?">
        <header class="nge-sm-head">
          <span class="nge-sm-title">Split or Merged?</span>
          <button class="nge-sm-x" aria-label="Close" @click="emit('close')">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
        </header>
        <div class="nge-sm-body">
          <div class="nge-sm-card">
            <div class="nge-sm-name">Split</div>
            <!-- Celia's words (report 769, 2026-12-15); admins can change them here. -->
            <EditableText text-key="quest.split_merged.split" original="Part or all of the cilium is detached from the cell. Click the cell and the cilium, or part of it, stays out: missing in 3D, gray in EM." text-class="nge-sm-text" notify label="Split or Merged box: Split" />
            <div class="nge-sm-pics">
              <figure class="nge-sm-fig">
                <div class="nge-sm-pic" :style="pic(0)" role="img" aria-label="3D: a blue cell with its cilium in purple, a separate segment lying on it"><span class="nge-sm-tag">3D</span></div>
              </figure>
              <figure class="nge-sm-fig">
                <div class="nge-sm-pic" :style="pic(1)" role="img" aria-label="EM: the cell tinted blue stops where the cilium, tinted purple, begins"><span class="nge-sm-tag">EM</span></div>
              </figure>
            </div>
            <div class="nge-sm-key">
              <span><i :style="{ background: CELL }"></i>The cell</span>
              <span><i :style="{ background: PIECE }"></i>Its cilium, a separate segment</span>
            </div>
            <button class="nge-sm-3d" @click="openSplit" title="Opens this cell in a new tab">See this one in 3D</button>
          </div>
          <div class="nge-sm-card">
            <div class="nge-sm-name">Merged</div>
            <EditableText text-key="quest.split_merged.merged" original="All of the cilium is attached to the cell. Click the cell and the whole cilium comes with it, in 3D and in EM." text-class="nge-sm-text" notify label="Split or Merged box: Merged" />
          </div>
        </div>
        <footer class="nge-sm-foot">When there is a cilium, choose one of the two.</footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.nge-sm-screen { position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center; padding: 60px 12px 12px; box-sizing: border-box; background: rgba(2, 6, 14, 0.5); }
.nge-sm { width: min(760px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; border: 1px solid rgba(126, 202, 255, 0.4); border-radius: 12px; background: rgba(8, 16, 32, 0.98); color: #dbe8f7; font: 14px/1.5 'Inter', system-ui, sans-serif; box-shadow: 0 18px 60px rgba(0, 0, 0, 0.6); }
.nge-sm-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; background: inherit; border-bottom: 1px solid rgba(126, 202, 255, 0.16); }
.nge-sm-title { font: 700 15px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.04em; color: #eaf6ff; }
.nge-sm-x { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.4); background: transparent; color: #9fd8ff; cursor: pointer; }
.nge-sm-x:hover { background: rgba(126, 202, 255, 0.18); color: #fff; }
.nge-sm-body { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px 8px; }
.nge-sm-card { padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(126, 202, 255, 0.16); background: rgba(126, 202, 255, 0.03); }
.nge-sm-name { font-weight: 700; font-size: 15px; color: #f2f8ff; }
.nge-sm-text { margin: 2px 0 0; font-size: 13.5px; color: #b9cbe0; }
.nge-sm-pics { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
.nge-sm-fig { flex: 1 1 240px; min-width: 0; margin: 0; }
.nge-sm-pic { position: relative; width: 100%; aspect-ratio: 3 / 2; border-radius: 8px; overflow: hidden; background-color: #05080f; background-repeat: no-repeat; }
.nge-sm-tag { position: absolute; left: 8px; top: 8px; padding: 1px 9px; border-radius: 999px; background: rgba(4, 10, 22, 0.82); color: #cfe8ff; font-weight: 600; font-size: 12.5px; }
.nge-sm-key { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 8px; font-size: 13px; color: #b9cbe0; }
.nge-sm-key span { display: inline-flex; align-items: center; gap: 7px; }
.nge-sm-key i { width: 10px; height: 10px; border-radius: 50%; }
.nge-sm-3d { margin-top: 10px; padding: 6px 14px; border-radius: 999px; border: 1px solid rgba(126, 202, 255, 0.5); background: rgba(126, 202, 255, 0.1); color: #cfe8ff; font: 600 13px 'Inter', sans-serif; cursor: pointer; }
.nge-sm-3d:hover { background: rgba(126, 202, 255, 0.24); color: #fff; }
.nge-sm-foot { padding: 4px 16px 14px; font-size: 13.5px; color: #cfe3f5; }
</style>
