<script setup lang="ts">
/**
 * Cilia Quest 2 (Ames 2026-12-01): the model's centrioles on this cell, each
 * with Jump and one choice of four: Basal body, Daughter, Not sure, or Not a
 * centriole (one step, not two: a researcher's idea, report 668). The
 * answers go to the sheet with Submit; a confirmed point goes into its layer
 * at once (src/annotation_quests.ts placeConfirmed).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import CentrioleDifference from './CentrioleDifference.vue';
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
/** The four choices, each kept as the two answers the sheet has always had:
 *  "Is it a centriole?" and, after a Yes, which one. */
const CHOICES = [
  { v: 'bb', t: 'Basal body', c: 'gold' },
  { v: 'dc', t: 'Daughter', c: 'red' },
  { v: 'unsure', t: 'Not sure', c: '' },
  { v: 'no', t: 'Not a centriole', c: '' },
];
function chosen(i: number): string {
  const k = checks.value[i];
  if (k.correct === CHECK_NO) return 'no';
  if (k.correct === CHECK_UNSURE) return 'unsure';
  if (k.correct === CHECK_YES) return k.is === ROLE_BASAL ? 'bb' : k.is === ROLE_DAUGHTER ? 'dc' : k.is === CHECK_UNSURE ? 'unsure' : '';
  return '';
}
function choose(i: number, v: string) {
  if (chosen(i) === v) setCheck(props.row, i, { correct: '', is: '' });
  else if (v === 'no') setCheck(props.row, i, { correct: CHECK_NO });
  else if (v === 'unsure') setCheck(props.row, i, { correct: CHECK_UNSURE });
  else {
    const is = v === 'bb' ? ROLE_BASAL : ROLE_DAUGHTER;
    setCheck(props.row, i, { correct: CHECK_YES, is });
    // A cell has one of each: the other centriole, if it was this one, becomes the other one.
    const j = 1 - i, k = checks.value[j];
    if (made.value.includes(j) && k.correct === CHECK_YES && k.is === is) setCheck(props.row, j, { is: is === ROLE_BASAL ? ROLE_DAUGHTER : ROLE_BASAL });
  }
  emit('changed');
}

/** The whole box folds from its title (Ames 2026-12-01), and stays as left. */
const FOLD = 'nge-centriole-check-folded';
const folded = ref((() => { try { return localStorage.getItem(FOLD) === '1'; } catch { return false; } })());
function fold() { folded.value = !folded.value; try { localStorage.setItem(FOLD, folded.value ? '1' : '0'); } catch { /* private window */ } }
const answered = computed(() => made.value.filter(i => checks.value[i].correct && (checks.value[i].correct !== CHECK_YES || checks.value[i].is)).length);
/** "What's the difference?" (CentrioleDifference.vue). */
const showDiff = ref(false);

/** Opened with a cell: brought into view, so the questions are not below the fold. */
const el = ref<HTMLElement | null>(null);
onMounted(() => { if (!props.slim) void nextTick(() => setTimeout(() => el.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 400)); });
</script>

<template>
  <div ref="el" class="nge-cc" :class="{ 'nge-cc--slim': slim }">
    <div class="nge-cc-head">
      <button class="nge-cc-fold" :aria-expanded="!folded" @click="fold" :title="folded ? 'Show the questions' : 'Fold this away'">
        <svg class="nge-cc-chev" :class="{ folded }" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="nge-cc-title">Check the model's centrioles</span>
        <span v-if="count" class="nge-cc-count">{{ answered }} of {{ count }}</span>
      </button>
      <button class="nge-cc-diff" @click="showDiff = true">What's the difference?</button>
    </div>
    <template v-if="!folded">
    <div v-for="i in made" :key="i" class="nge-cc-one" :data-centriole="i + 1">
      <div class="nge-cc-line">
        <span class="nge-cc-name">Centriole {{ i + 1 }}</span>
        <button class="nge-cc-jump" @click="goToPrediction(row, i)" :title="`Go to centriole ${i + 1}`"><svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 0v3M6 9v3M0 6h3M9 6h3" stroke="currentColor" stroke-width="1.6"/></svg>Jump</button>
        <span class="nge-cc-pills" role="group" :aria-label="`Centriole ${i + 1}: which is it?`">
          <button v-for="o in CHOICES" :key="o.v" class="nge-cc-pill" :class="{ on: chosen(i) === o.v }" :aria-pressed="chosen(i) === o.v" @click="choose(i, o.v)"><span v-if="o.c" class="nge-cc-dot" :class="'nge-cc-dot--' + o.c"></span>{{ o.t }}</button>
        </span>
      </div>
      <div v-if="checks[i].correct === CHECK_NO" class="nge-cc-note">Mark the right one in its layer.</div>
      <div v-if="i === 1 && weak && !checks[i].correct" class="nge-cc-note">The model was not sure about this one.</div>
    </div>
    <div v-if="clash" class="nge-cc-note nge-cc-note--bad">Only one can be the {{ checks[0].is === ROLE_BASAL ? 'basal body' : 'daughter centriole' }}.</div>
    <div v-if="note" class="nge-cc-note">{{ note }}</div>
    </template>
    <CentrioleDifference v-if="showDiff" @close="showDiff = false" />
  </div>
</template>

<style scoped>
.nge-cc { margin: 2px 6px 8px; padding: 9px 12px 10px; border: 1px solid rgba(126, 202, 255, 0.3); border-radius: 8px; background: rgba(10, 24, 44, 0.85); display: flex; flex-direction: column; gap: 7px; font-family: 'Inter', system-ui, sans-serif; }
.nge-cc--slim { margin: 6px 0 4px -40px; }
.nge-cc-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.nge-cc-title { color: #9fd8ff; font-weight: 600; font-size: 14px; }
.nge-cc-fold { display: inline-flex; align-items: center; gap: 8px; min-width: 0; padding: 0; border: none; background: none; color: #9fd8ff; font: inherit; cursor: pointer; text-align: left; }
.nge-cc-fold:hover .nge-cc-title { color: #eaf6ff; }
.nge-cc-chev { flex: 0 0 auto; transition: transform 0.15s; }
.nge-cc-chev.folded { transform: rotate(-90deg); }
.nge-cc-count { font-size: 12.5px; color: #93a9c2; white-space: nowrap; }
.nge-cc-diff { margin-left: auto; padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(126, 202, 255, 0.08); color: #cfe8ff; font: 600 12.5px 'Inter', sans-serif; cursor: pointer; white-space: nowrap; }
.nge-cc-diff:hover { background: rgba(126, 202, 255, 0.22); color: #fff; }
.nge-cc-one { display: flex; flex-direction: column; gap: 5px; padding-top: 6px; border-top: 1px solid rgba(126, 202, 255, 0.12); }
.nge-cc-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.nge-cc-name { font-size: 14px; font-weight: 600; color: #e4eefb; }
/* Jump is an action, square and filled; the four choices are round outlined pills (Ames 2026-12-02). */
.nge-cc-jump { display: inline-flex; align-items: center; gap: 5px; margin-right: 6px; padding: 3px 10px; border-radius: 4px; border: none; background: #2f7fd0; color: #fff; font: 600 12.5px 'Inter', sans-serif; cursor: pointer; box-shadow: 0 1px 0 rgba(0, 0, 0, 0.35); }
.nge-cc-jump:hover { background: #4a97e6; }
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
