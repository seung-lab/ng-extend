<script setup lang="ts">
/** Glia Quest's two stages, the switch at the top of its tab (Ames 2026-12-20). */
import { gliaStage, setGliaStage, gliaRecheckOn } from '../glia_split';
</script>

<template>
  <div class="nge-gstages" role="tablist" aria-label="Glia Quest stages">
    <button type="button" role="tab" :aria-selected="gliaStage.n === 1 ? 'true' : 'false'" :class="{ on: gliaStage.n === 1 }" @click="setGliaStage(1)"><b>1</b> Is it a glia?</button>
    <button v-if="gliaRecheckOn() && gliaStage.recheckLeft !== 0" type="button" role="tab" :aria-selected="gliaStage.n === 3 ? 'true' : 'false'" :class="{ on: gliaStage.n === 3 }" @click="setGliaStage(3)">Recheck: one or fused?</button>
    <button type="button" role="tab" :aria-selected="gliaStage.n === 2 ? 'true' : 'false'" :class="{ on: gliaStage.n === 2 }" @click="setGliaStage(2)"><b>2</b> Split fused glia</button>
  </div>
</template>

<style scoped>
.nge-gstages { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 6px; }
.nge-gstages button { flex: 1 1 auto; display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 7px; cursor: pointer; text-align: left;
  border: 1px solid rgba(120, 140, 255, 0.2); background: transparent; color: #a9b8cc; font: 600 13px 'Inter', sans-serif; }
.nge-gstages button:hover { color: #fff; border-color: #7fd8ff; }
.nge-gstages button.on { border-color: rgba(74, 158, 255, 0.7); background: rgba(74, 158, 255, 0.14); color: #e6f0ff; }
.nge-gstages b { display: inline-flex; width: 20px; height: 20px; border-radius: 50%; align-items: center; justify-content: center; font-size: 12px; background: rgba(74, 158, 255, 0.25); color: #dbe9ff; }
</style>
