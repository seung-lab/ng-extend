<script setup lang="ts">
/**
 * Cilia Quest 2 (Ames 2026-12-01): the model's centrioles on this cell, each
 * with Jump and one choice of four: Basal body, Daughter, Unsure, or Not a
 * centriole (one step, not two: a researcher's idea, report 668). The
 * answers go to the sheet with Submit; a confirmed point goes into its layer
 * at once (src/annotation_quests.ts placeConfirmed).
 */
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import CentrioleDifference from './CentrioleDifference.vue';
import { CHECK_YES, CHECK_NO, CHECK_UNSURE, ROLE_BASAL, ROLE_DAUGHTER, checksFor, setCheck, sameRole, pointOf, predictionCount, goToPrediction, type QuestRow } from '../annotation_quests';
import { flight, setFlight, answerNote, stepNote, finishNotes, flyTo, flipbook, stopFlight, watchHands, hasLayer, readyLayer, basalPoint, ciliumNow, pulse } from '../util/quest_flight';

/** live: this is the cell on screen, so Pyr flies, listens for 1 to 4 and
 *  measures the cilium (src/util/quest_flight.ts). */
const props = defineProps<{ row: QuestRow; slim?: boolean; live?: boolean }>();
const emit = defineEmits<{ (e: 'changed'): void; (e: 'cilium', status: string | null): void }>();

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
  { v: 'unsure', t: 'Unsure', c: '' },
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
  const off = chosen(i) === v;
  answerNote(off ? '' : v);
  if (off) setCheck(props.row, i, { correct: '', is: '' });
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
  if (!off) picked.value = null;   // on to the next step
  if (props.live && !off) onward(v);
}

// The run (Ames 2026-12-02).
/** The centriole to answer next. */
const cur = computed(() => made.value.find(i => !chosen(i)));
/** One at a time on the cell in hand (Ames 2026-12-02: "Centriole 1 first and
 *  Centriole 2 second rather than trying both at the same time"): the next
 *  one shows when the one before it is answered. */
/** One step on show (Ames 2026-12-04: "show one at a time and visually
 *  distinguish that A, B, C is done in the top bar"): a centriole or the
 *  cilium. It is the step in hand, unless a step's mark in the top bar was
 *  clicked to look at it again. */
type Step = number | 'cil';
const picked = ref<Step | null>(null);
const step = computed<Step | null>(() => {
  if (!props.live) return null;
  const p = picked.value;
  if (p !== null && (p === 'cil' ? cil.there && cur.value === undefined : made.value.includes(p))) return p;
  if (cur.value !== undefined) return cur.value;
  return cil.there ? 'cil' : made.value[made.value.length - 1] ?? null;
});
const shown = computed(() => props.live ? made.value.filter(i => i === step.value) : made.value);
function pick(st: Step) {
  picked.value = st;
  if (st === 'cil') trace(); else jump(st);
}
const answerOf = (i: number) => CHOICES.find(c => c.v === chosen(i));
const point = (i: number) => pointOf(props.row.predictions?.[i]);
function flyToCentriole(i: number) { const p = point(i); if (p) flyTo(p, () => flipbook(p)); }
function jump(i: number) {
  stopFlight();
  goToPrediction(props.row, i);
  const p = point(i);
  if (props.live && flight.auto && p) flipbook(p);
}
/** After an answer: on to the next point, or to the cilium. */
function onward(v: string) {
  stopFlight();
  // With Autopilot off, a plain jump to the next point (wolfryder101, report 738: C2 was
  // picked, but the crosshair stayed at C1).
  if (cur.value !== undefined) { if (flight.auto) flyToCentriole(cur.value); else goToPrediction(props.row, cur.value); return; }
  // A centriole to mark by hand: its layer is made ready, when it is clear which.
  const roles = made.value.map(chosen);
  const missing = roles.includes('bb') && !roles.includes('dc') ? 'daughter' : roles.includes('dc') && !roles.includes('bb') ? 'basal' : '';
  if (v === 'no' && missing) { readyLayer(missing); return; }
  if (roles.includes('no') || roles.includes('unsure')) return;
  trace();
}
/** To the basal body, with the line tool ready. */
function trace() {
  stopFlight();
  readyLayer('centerline');
  const b = basalPoint();
  if (b) flyTo(b);
}
/** 1 to 4 answer the centriole in hand. */
function onKey(e: KeyboardEvent) {
  const i = step.value;
  if (closed.value || typeof i !== 'number' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const n = ['1', '2', '3', '4'].indexOf(e.key);
  if (n < 0) return;
  e.preventDefault(); e.stopPropagation();
  choose(i, CHOICES[n].v);
}
/** The cilium as it is drawn. */
const cil = reactive({ there: false, drawing: false, points: 0, um: 0, lines: 0 });
let cilTimer: ReturnType<typeof setInterval> | undefined, cilSeen = false;
function lookAtCilium() {
  const now = ciliumNow();
  if (cilSeen) {
    if (now.drawing && now.points > (cil.drawing ? cil.points : 0)) stepNote(now.points);
    if (!now.drawing && now.lines > cil.lines) { finishNotes(); pulse(); noCil.value = false; emit('cilium', 'Cilium annotated'); }   // on to Submit (Ames 2026-12-02: "it's not clear that I need to hit submit to proceed")
  }
  cilSeen = true;
  Object.assign(cil, now);
}
const cilLength = computed(() => (cil.um >= 10 ? cil.um.toFixed(0) : cil.um.toFixed(1)) + ' µm');
const noCil = ref(false);
const cilDone = computed(() => noCil.value || (!cil.drawing && cil.lines > 0));
/** This cell has none (Ames 2026-12-02: "no cilium on this cell"): the Submit
 *  form opens, with the lab's status for it where the answers settle which. */
function noCilium() {
  noCil.value = !noCil.value;
  answerNote(noCil.value ? 'unsure' : '');
  if (!noCil.value) { emit('cilium', null); return; }
  stopFlight();
  const roles = made.value.map(chosen);
  emit('cilium', roles.includes('bb') && roles.includes('dc') ? 'No cilium (BB & DC clear)' : roles.length === 2 && roles.every(r => r === 'unsure') ? 'No cilium (BB & DC unclear; internal centriole pair)' : '');
}
const cilHint = computed(() => noCil.value && !cil.drawing && !cil.lines ? 'Choose its status below, then Submit.' : cil.drawing ? (cil.points > 1 ? 'Enter to finish.' : 'Keep clicking along it.') : cil.lines ? 'Traced. Submit when it looks right.' : 'Hold Ctrl and click along it, then Enter.');
/** Once for each cell in a visit: to its first open point when the layers are in. */
const flown = ((window as any).__ngeQuestFlown ??= new Set<string>()) as Set<string>;
function firstFlight(tries = 0) {
  if (!props.live || !flight.auto || cur.value === undefined || flown.has(props.row.index)) return;
  if (!hasLayer('predicted')) { if (tries < 40) setTimeout(() => firstFlight(tries + 1), 500); return; }
  flown.add(props.row.index);
  setTimeout(() => { if (cur.value !== undefined && flight.auto) flyToCentriole(cur.value); }, 700);
}
// The cell can come on screen after this box does, and leave before it.
let going = false;
function start() {
  if (going) return; going = true;
  watchHands();
  document.addEventListener('keydown', onKey, true);
  cilSeen = false; cilTimer = setInterval(lookAtCilium, 150);
  firstFlight();
}
function stop() {
  if (!going) return; going = false;
  stopFlight(); document.removeEventListener('keydown', onKey, true); clearInterval(cilTimer);
}
watch(() => props.live, on => { if (on) start(); else stop(); }, { immediate: true });
onUnmounted(stop);

/** The whole box folds from its title (Ames 2026-12-01), and stays as left. */
const FOLD = 'nge-centriole-check-folded';
const folded = ref((() => { try { return localStorage.getItem(FOLD) === '1'; } catch { return false; } })());
function fold() { folded.value = !folded.value; try { localStorage.setItem(FOLD, folded.value ? '1' : '0'); } catch { /* private window */ } }
/** On the slim bar the steps sit in the cell's own row (the quest tab leaves
 *  a place for them), so the bar is two lines: the cell, its steps and Submit,
 *  then the step in hand (Ames 2026-12-04: "ideally fits in one line or maybe
 *  two"). The box is never folded there: it is one line already. */
const stepsSlot = ref<HTMLElement | null>(null);
const findSlot = () => void nextTick(() => { stepsSlot.value = props.slim ? document.getElementById('nge-cc-steps-slot') : null; });
watch(() => [props.slim, props.live], findSlot, { immediate: true });
onMounted(findSlot);
const closed = computed(() => folded.value && !props.slim);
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
      <button v-if="!slim" class="nge-cc-fold" :aria-expanded="!folded" @click="fold" :title="folded ? 'Show the questions' : 'Fold this away'">
        <svg class="nge-cc-chev" :class="{ folded }" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span v-if="!live" class="nge-cc-title">Check the model's centrioles</span>
        <span v-if="count && !live" class="nge-cc-count">{{ answered }} of {{ count }}</span>
      </button>
      <!-- The steps, each marked as it is done; a click goes back to one. -->
      <Teleport :to="stepsSlot || 'body'" :disabled="!stepsSlot">
      <span v-if="live" class="nge-cc-steps" role="group" aria-label="Check the model's centrioles: the steps">
        <button v-for="i in made" :key="i" class="nge-cc-step" :class="{ now: step === i, done: !!chosen(i) }" :data-step="i + 1" :aria-current="step === i ? 'step' : undefined"
                :title="chosen(i) ? `Centriole ${i + 1}: ${answerOf(i)?.t}. Click to change it.` : `Centriole ${i + 1}: not answered yet`" @click="pick(i)">
          <span v-if="answerOf(i)?.c" class="nge-cc-dot" :class="'nge-cc-dot--' + answerOf(i)?.c"></span>C{{ i + 1 }}<svg v-if="chosen(i)" class="nge-cc-tick" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5 5 9.5 10 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button v-if="cil.there" class="nge-cc-step nge-cc-step--cil" :class="{ now: step === 'cil', done: cilDone }" data-step="cilium" :disabled="cur !== undefined" :aria-current="step === 'cil' ? 'step' : undefined"
                :title="cur !== undefined ? 'The cilium comes after the centrioles' : cilDone ? 'Cilium: done. Click to go to it.' : 'Cilium: trace it, or say there is none'" @click="pick('cil')">
          Cilium<svg v-if="cilDone" class="nge-cc-tick" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5 5 9.5 10 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </span>
      </Teleport>
      <span class="nge-cc-switches">
        <template v-if="live">
          <button class="nge-cc-switch nge-cc-auto" :class="{ on: flight.auto }" :aria-pressed="flight.auto" :title="flight.auto ? 'Autopilot is on: Pyr flies you to each centriole, then to the cilium. Click to fly yourself.' : 'Autopilot is off: you fly. Click and Pyr flies you to each centriole.'" @click="setFlight('auto', !flight.auto)">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M14.5 1.5 1.5 6.6l5 1.9 1.9 5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M14.5 1.5 6.5 8.5" stroke="currentColor" stroke-width="1.5"/></svg>
            <span>Autopilot {{ flight.auto ? 'on' : 'off' }}</span>
          </button>
          <button class="nge-cc-switch" :class="{ on: flight.sound && !flight.quiet }" :aria-pressed="flight.sound && !flight.quiet" :title="flight.quiet ? 'The game is muted (the sound control, bottom right)' : flight.sound ? 'Quest sounds are on' : 'Quest sounds are off'" aria-label="Sound" @click="setFlight('sound', !flight.sound)">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h2.5L8 3v10L4.5 10H2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path v-if="flight.sound && !flight.quiet" d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.3 3.6a6 6 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path v-else d="m10.5 6 4 4m0-4-4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
          </button>
        </template>
        <button class="nge-cc-diff" @click="showDiff = true" title="Basal body or daughter centriole: what's the difference?" aria-label="What's the difference?"><span class="nge-cc-diff-long">What's the difference?</span><span class="nge-cc-diff-short" aria-hidden="true">?</span></button>
      </span>
    </div>
    <template v-if="!closed">
    <div v-for="i in shown" :key="i" class="nge-cc-one" :class="{ 'nge-cc-one--now': live && step === i, 'nge-cc-one--done': !!chosen(i) }" :data-centriole="i + 1">
      <div class="nge-cc-line">
        <span v-if="!live" class="nge-cc-name">Centriole {{ i + 1 }}<svg v-if="chosen(i)" class="nge-cc-tick" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5 5 9.5 10 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
        <button class="nge-cc-jump" @click="jump(i)" :title="`Jump to centriole ${i + 1}`" :aria-label="`Jump to centriole ${i + 1}`">↗</button>
        <span class="nge-cc-pills" role="group" :aria-label="`Centriole ${i + 1}: which is it?`">
          <button v-for="(o, n) in CHOICES" :key="o.v" class="nge-cc-pill" :data-key="n + 1" :class="{ on: chosen(i) === o.v }" :aria-pressed="chosen(i) === o.v" @click="choose(i, o.v)"><span v-if="o.c" class="nge-cc-dot" :class="'nge-cc-dot--' + o.c"></span>{{ o.t }}</button>
        </span>
      </div>
      <div v-if="i === 1 && weak && !checks[i].correct" class="nge-cc-note">The model was not sure about this one.</div>
    </div>
    <div v-if="live && step === 'cil'" class="nge-cc-cil" :class="{ 'nge-cc-cil--now': true, 'nge-cc-cil--done': !cil.drawing && cil.lines > 0 }">
      <button class="nge-cc-jump" @click="trace" title="Go to the basal body with the line tool ready" aria-label="Go to the basal body with the line tool ready">↗</button>
      <span v-if="cil.points > 1" class="nge-cc-len" :key="cil.points">{{ cilLength }}</span>
      <span class="nge-cc-ask">{{ cilHint }}</span>
      <button v-if="!cil.drawing && !cil.lines" class="nge-cc-pill nge-cc-none" :class="{ on: noCil }" :aria-pressed="noCil" title="This cell has no cilium" @click="noCilium">No cilium</button>
    </div>
    <div v-for="i in made.filter(n => checks[n].correct === CHECK_NO)" :key="'no' + i" class="nge-cc-note">Centriole {{ i + 1 }}: mark the right one in its layer.</div>
    <div v-if="clash" class="nge-cc-note nge-cc-note--bad">Only one can be the {{ checks[0].is === ROLE_BASAL ? 'basal body' : 'daughter centriole' }}.</div>
    <div v-if="note" class="nge-cc-note">{{ note }}</div>
    </template>
    <CentrioleDifference v-if="showDiff" @close="showDiff = false" />
  </div>
</template>

<style scoped>
.nge-cc { margin: 2px 6px 8px; padding: 9px 12px 10px; border: 1px solid rgba(126, 202, 255, 0.3); border-radius: 8px; background: rgba(10, 24, 44, 0.85); display: flex; flex-direction: column; gap: 7px; font-family: 'Inter', system-ui, sans-serif; }
.nge-cc--slim { margin: 4px 0 3px -40px; padding: 6px 10px 7px; gap: 5px; }
/* The slim bar: one line. The step in hand, then the switches at its right;
   a note, when there is one, goes below. The words on the switches show when
   the box is dragged wide enough for them. */
.nge-cc--slim { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 4px 8px; container-type: inline-size; }
.nge-cc--slim .nge-cc-head { display: contents; }
.nge-cc--slim .nge-cc-one, .nge-cc--slim .nge-cc-cil { order: 1; flex: 1 1 300px; min-width: 0; padding-top: 0; border-top: none; }
.nge-cc--slim .nge-cc-one--now::before, .nge-cc--slim .nge-cc-cil--now::before { display: none; }
.nge-cc--slim .nge-cc-switches { order: 2; margin-left: auto; }
.nge-cc--slim .nge-cc-note { order: 3; flex: 1 0 100%; }
.nge-cc--slim .nge-cc-pill { padding: 3px 9px; }
.nge-cc-diff-short { display: none; }
@container (max-width: 700px) {
  .nge-cc--slim .nge-cc-auto span, .nge-cc--slim .nge-cc-diff-long { display: none; }
  .nge-cc--slim .nge-cc-diff-short { display: inline; }
  .nge-cc--slim .nge-cc-auto { padding: 0 5px; }
  .nge-cc--slim .nge-cc-diff { width: 24px; height: 24px; padding: 0; border-radius: 50%; }
}
/* The steps in the top bar: dim until reached, lit while in hand, ticked green when done. */
.nge-cc-steps { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.nge-cc-step { display: inline-flex; align-items: center; gap: 5px; padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.04); color: #8fa3bb; font: 600 12.5px 'Inter', sans-serif; white-space: nowrap; cursor: pointer; }
.nge-cc-step:hover:not(:disabled) { border-color: rgba(68, 170, 255, 0.5); color: #eaf6ff; }
.nge-cc-step:disabled { opacity: 0.55; cursor: default; }
.nge-cc-step.done { color: #d6ffe6; border-color: rgba(124, 255, 178, 0.45); background: rgba(124, 255, 178, 0.09); }
.nge-cc-step.now { color: #fff; border-color: #4af; background: rgba(68, 170, 255, 0.2); box-shadow: 0 0 10px rgba(68, 170, 255, 0.45); }
.nge-cc-step .nge-cc-tick { margin-left: 0; }
.nge-cc-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; }
.nge-cc--slim .nge-cc-switches { gap: 3px; }
.nge-cc--slim .nge-cc-auto { padding: 0 6px 0 4px; }
.nge-cc-title { color: #9fd8ff; font-weight: 600; font-size: 14px; }
.nge-cc-fold { display: inline-flex; align-items: center; gap: 8px; min-width: 0; padding: 0; border: none; background: none; color: #9fd8ff; font: inherit; cursor: pointer; text-align: left; }
.nge-cc-fold:hover .nge-cc-title { color: #eaf6ff; }
.nge-cc-chev { flex: 0 0 auto; transition: transform 0.15s; }
.nge-cc-chev.folded { transform: rotate(-90deg); }
.nge-cc-count { font-size: 12.5px; color: #93a9c2; white-space: nowrap; }
.nge-cc-switches { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; }
.nge-cc-switch { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: none; border-radius: 50%; background: transparent; color: #6f8299; cursor: pointer; }
.nge-cc-switch:hover { background: rgba(126, 202, 255, 0.14); color: #cfe8ff; }
.nge-cc-switch.on { color: #9fd8ff; }
.nge-cc-auto { width: auto; gap: 5px; padding: 0 9px 0 7px; border-radius: 999px; font: 500 12.5px 'Inter', sans-serif; white-space: nowrap; }
.nge-cc-none { margin-left: auto; }
.nge-cc-diff { padding: 2px 10px; border-radius: 999px; border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(126, 202, 255, 0.08); color: #cfe8ff; font: 600 12.5px 'Inter', sans-serif; cursor: pointer; white-space: nowrap; }
.nge-cc-diff:hover { background: rgba(126, 202, 255, 0.22); color: #fff; }
.nge-cc-one { display: flex; flex-direction: column; gap: 5px; padding-top: 6px; border-top: 1px solid rgba(126, 202, 255, 0.12); }
.nge-cc-line { display: flex; align-items: flex-start; gap: 6px 8px; }
.nge-cc-line .nge-cc-name { white-space: nowrap; line-height: 24px; }
.nge-cc-pills { flex: 1 1 auto; min-width: 0; }
.nge-cc-name { font-size: 14px; font-weight: 600; color: #e4eefb; }
/* Jump is the game's own jump icon, as in the segment list; the four choices are round pills (Ames 2026-12-02). */
.nge-cc-jump { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; margin-right: 6px; padding: 0; border: none; border-radius: 4px; background: transparent; color: #9fd8ff; font: 600 15px/1 'Inter', sans-serif; cursor: pointer; transition: color 0.15s, background 0.15s, transform 0.15s; }
.nge-cc-jump:hover { color: #fff; background: rgba(74, 158, 255, 0.18); transform: scale(1.15); }
.nge-cc-jump:active { transform: scale(0.92); }
.nge-cc-ask { font-size: 13px; color: #a9b8cc; }
.nge-cc-pills { display: inline-flex; flex-wrap: wrap; gap: 5px; }
.nge-cc-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 11px; border-radius: 999px; cursor: pointer; font: 500 13px 'Inter', sans-serif; color: #b9c8e0; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14); }
.nge-cc-pill:hover { background: rgba(68, 170, 255, 0.1); border-color: rgba(68, 170, 255, 0.4); }
.nge-cc-pill.on { color: #fff; background: rgba(68, 170, 255, 0.22); border-color: #4af; }
.nge-cc-pill.on { animation: nge-cc-pop 0.28s ease-out; }
@keyframes nge-cc-pop { 0% { transform: scale(0.9); } 55% { transform: scale(1.12); box-shadow: 0 0 14px rgba(68, 170, 255, 0.7); } 100% { transform: scale(1); } }
/* The centriole in hand: a light down its side, and the keys that answer it. */
.nge-cc-one, .nge-cc-cil { position: relative; }
.nge-cc-one--now::before, .nge-cc-cil--now::before { content: ''; position: absolute; left: -9px; top: 6px; bottom: 0; width: 3px; border-radius: 2px; background: #4af; box-shadow: 0 0 10px #4af; animation: nge-cc-here 1.6s ease-in-out infinite; }
.nge-cc-cil--now::before { background: #7cffb2; box-shadow: 0 0 10px #7cffb2; }
@keyframes nge-cc-here { 50% { opacity: 0.35; } }
.nge-cc-one--now .nge-cc-pill::before { content: attr(data-key); margin-right: 1px; font: 600 10.5px 'Inter', sans-serif; color: #7f93ab; }
.nge-cc-tick { margin-left: 5px; color: #7cffb2; vertical-align: -1px; }
.nge-cc-cil { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding-top: 6px; border-top: 1px solid rgba(126, 202, 255, 0.12); }
.nge-cc-len { padding: 1px 9px; border-radius: 999px; background: rgba(124, 255, 178, 0.12); color: #7cffb2; font: 700 13.5px 'Inter', sans-serif; font-variant-numeric: tabular-nums; animation: nge-cc-pop 0.28s ease-out; }
.nge-cc-cil--done .nge-cc-len { box-shadow: 0 0 12px rgba(124, 255, 178, 0.45); }
@media (prefers-reduced-motion: reduce) { .nge-cc-pill.on, .nge-cc-len, .nge-cc-one--now::before, .nge-cc-cil--now::before { animation: none; } }
.nge-cc-dot { width: 8px; height: 8px; border-radius: 50%; }
.nge-cc-dot--gold { background: #f5d142; }
.nge-cc-dot--red { background: #e06060; }
.nge-cc-note { font-size: 13px; color: #9fc4e6; }
.nge-cc-note--bad { color: #ff9a9a; }
</style>
