<script setup lang="ts">
/**
 * Cilia Quest 2 (Ames 2026-12-01): the model's centrioles on this cell, each
 * with Jump and "Is it a centriole?", and after a Yes, which one it is. The
 * answers go to the sheet with Submit; a confirmed point goes into its layer
 * at once (src/annotation_quests.ts placeConfirmed).
 */
import { computed, ref } from 'vue';
import { CHECK_YES, CHECK_NO, CHECK_UNSURE, ROLE_BASAL, ROLE_DAUGHTER, checksFor, setCheck, sameRole, pointOf, predictionCount, goToPrediction, type QuestRow } from '../annotation_quests';

const props = defineProps<{ row: QuestRow; slim?: boolean }>();
const emit = defineEmits<{ (e: 'changed'): void }>();

const checks = computed(() => checksFor(props.row));
const made = computed(() => [0, 1].filter(i => !!pointOf(props.row.predictions?.[i])));
const count = computed(() => predictionCount(props.row));
const weak = computed(() => /weak/i.test(props.row.flag || ''));
const clash = computed(() => sameRole(props.row));
/** What the two marked layers still need, in one line. */
const note = computed(() => {
  if (!count.value) return 'The model found none here. Mark them yourself.';
  if (count.value === 1) return 'The model found one. Look for the other nearby.';
  return '';
});
const ANSWERS = [{ v: CHECK_YES, t: 'Yes' }, { v: CHECK_NO, t: 'No' }, { v: CHECK_UNSURE, t: 'Unsure' }];
const ROLES = [{ v: ROLE_BASAL, t: 'Basal body', c: 'gold' }, { v: ROLE_DAUGHTER, t: 'Daughter centriole', c: 'red' }, { v: CHECK_UNSURE, t: 'Unsure', c: '' }];

function answer(i: number, v: string) { setCheck(props.row, i, { correct: checks.value[i].correct === v ? '' : v }); emit('changed'); }
function role(i: number, v: string) { setCheck(props.row, i, { is: checks.value[i].is === v ? '' : v }); emit('changed'); }

/** The (i): open by itself the first time, then folded. */
const SEEN = 'nge-centriole-check-seen';
const about = ref((() => { try { return localStorage.getItem(SEEN) !== '1'; } catch { return false; } })());
function toggleAbout() { about.value = !about.value; if (!about.value) try { localStorage.setItem(SEEN, '1'); } catch { /* private window */ } }
</script>

<template>
  <div class="nge-cc" :class="{ 'nge-cc--slim': slim }">
    <div class="nge-cc-head">
      <span class="nge-cc-title">Check the model's centrioles</span>
      <button class="nge-cc-i" :class="{ on: about }" @click="toggleAbout" aria-label="About the predictions" title="About the predictions">i</button>
    </div>
    <div v-if="about" class="nge-cc-about">
      A computer model looked for this cell's two centrioles. You decide if it got them right. The basal body is the one the cilium grows from; the other is the daughter centriole. If a prediction is wrong, mark the right one in its layer.
      <button class="nge-cc-ok" @click="toggleAbout">Got it</button>
    </div>
    <div v-for="i in made" :key="i" class="nge-cc-one" :data-centriole="i + 1">
      <div class="nge-cc-line">
        <span class="nge-cc-name">Centriole {{ i + 1 }}</span>
        <button class="nge-cc-jump" @click="goToPrediction(row, i)" :title="`Go to centriole ${i + 1}`">Jump</button>
        <span class="nge-cc-ask">Is it a centriole?</span>
        <span class="nge-cc-pills">
          <button v-for="a in ANSWERS" :key="a.v" class="nge-cc-pill" :class="{ on: checks[i].correct === a.v }" :aria-pressed="checks[i].correct === a.v" @click="answer(i, a.v)">{{ a.t }}</button>
        </span>
      </div>
      <div v-if="checks[i].correct === CHECK_YES" class="nge-cc-line nge-cc-line--role">
        <span class="nge-cc-ask">It is the</span>
        <span class="nge-cc-pills">
          <button v-for="o in ROLES" :key="o.v" class="nge-cc-pill" :class="{ on: checks[i].is === o.v }" :aria-pressed="checks[i].is === o.v" @click="role(i, o.v)"><span v-if="o.c" class="nge-cc-dot" :class="'nge-cc-dot--' + o.c"></span>{{ o.t }}</button>
        </span>
      </div>
      <div v-else-if="checks[i].correct === CHECK_NO" class="nge-cc-note">Mark the right one in its layer.</div>
      <div v-if="i === 1 && weak && !checks[i].correct" class="nge-cc-note">The model was not sure about this one.</div>
    </div>
    <div v-if="clash" class="nge-cc-note nge-cc-note--bad">Only one can be the {{ checks[0].is === ROLE_BASAL ? 'basal body' : 'daughter centriole' }}.</div>
    <div v-if="note" class="nge-cc-note">{{ note }}</div>
  </div>
</template>

<style scoped>
.nge-cc { margin: 2px 6px 8px; padding: 9px 12px 10px; border: 1px solid rgba(126, 202, 255, 0.3); border-radius: 8px; background: rgba(10, 24, 44, 0.85); display: flex; flex-direction: column; gap: 7px; font-family: 'Inter', system-ui, sans-serif; }
.nge-cc--slim { margin: 6px 0 4px -40px; }
.nge-cc-head { display: flex; align-items: center; gap: 8px; }
.nge-cc-title { color: #9fd8ff; font-weight: 600; font-size: 14px; }
.nge-cc-i { width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.5); background: transparent; color: #9fd8ff; font: 700 11px/1 'Inter', sans-serif; cursor: pointer; padding: 0; }
.nge-cc-i:hover, .nge-cc-i.on { background: #7ecaff; color: #06111f; }
.nge-cc-about { font-size: 13px; line-height: 1.5; color: #b9cbe0; }
.nge-cc-ok { margin-left: 6px; padding: 1px 9px; border-radius: 999px; border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(126, 202, 255, 0.1); color: #cfe8ff; font: 600 12px 'Inter', sans-serif; cursor: pointer; }
.nge-cc-one { display: flex; flex-direction: column; gap: 5px; padding-top: 6px; border-top: 1px solid rgba(126, 202, 255, 0.12); }
.nge-cc-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.nge-cc-name { font-size: 14px; font-weight: 600; color: #e4eefb; }
.nge-cc-jump { padding: 2px 9px; border-radius: 5px; border: 1px solid rgba(126, 202, 255, 0.4); background: rgba(126, 202, 255, 0.08); color: #9fd8ff; font: 600 12.5px 'Inter', sans-serif; cursor: pointer; }
.nge-cc-jump:hover { background: rgba(126, 202, 255, 0.2); color: #eaf6ff; }
.nge-cc-ask { font-size: 13px; color: #a9b8cc; }
.nge-cc-pills { display: inline-flex; flex-wrap: wrap; gap: 5px; }
.nge-cc-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 11px; border-radius: 999px; cursor: pointer; font: 500 13px 'Inter', sans-serif; color: #b9c8e0; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14); }
.nge-cc-pill:hover { background: rgba(68, 170, 255, 0.1); border-color: rgba(68, 170, 255, 0.4); }
.nge-cc-pill.on { color: #fff; background: rgba(68, 170, 255, 0.22); border-color: #4af; }
.nge-cc-dot { width: 8px; height: 8px; border-radius: 50%; }
.nge-cc-dot--gold { background: #f5d142; }
.nge-cc-dot--red { background: #e06060; }
.nge-cc-note { font-size: 13px; color: #9fc4e6; }
.nge-cc-note--bad { color: #ff9a9a; }
</style>
