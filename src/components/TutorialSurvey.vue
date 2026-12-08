<script setup lang="ts">
/**
 * TutorialSurvey.vue: four short questions after Get Started (Ames 2026-12-08).
 *
 * Get Started is the end of the new player introduction (the Starship tour,
 * then Get Started). When a player finishes it, this asks what was confusing,
 * what was irritating, what they liked and anything else, all optional, with
 * Send and Skip. Once per player: a browser that answered or skipped is not
 * asked again, and neither is an account that already sent one.
 *
 * Answers are a report like "Submit an issue": a site_issues row, category
 * Tutorial survey, written through the ewCommunityData gateway, which stamps
 * the player and the time. The Slack triage bridge files it on the Admin Hub
 * Triage board.
 *
 * It waits its turn (popup_queue.ts) after the Achievement and the username
 * prompt, and holds the Merge tutorial back until it closes
 * (tutorial_survey_gate.ts).
 */
import { computed, nextTick, ref } from 'vue';
import { takeTurn } from '../util/popup_queue';
import { setSurveyHold } from '../util/tutorial_survey_gate';
import { useProofreadingBackendStore } from '../store';
import pyrIcon from '../../static/badges/pyr/pyr-icon.png';

const backend = useProofreadingBackendStore();

const SURVEY_CATEGORY = 'Tutorial survey';
const DONE_KEY = 'nge-tutorial-survey-v1';
const MAX = 2000;

const QUESTIONS = [
  { key: 'confusing', label: 'What was confusing?', hint: 'A step, a word, a button you could not find…' },
  { key: 'irritating', label: 'What was irritating?', hint: 'Anything that slowed you down or bugged you' },
  { key: 'liked', label: 'What did you like?', hint: 'The parts that were fun or clicked for you' },
  { key: 'other', label: 'Any other feedback?', hint: 'Ideas, wishes, questions, anything at all' },
] as const;
type Key = typeof QUESTIONS[number]['key'];

const visible = ref(false);
const answers = ref<Record<Key, string>>({ confusing: '', irritating: '', liked: '', other: '' });
const sending = ref(false);
const sent = ref(false);
const error = ref('');
const anything = computed(() => Object.values(answers.value).some(v => v.trim()));

function done(): boolean { try { return !!localStorage.getItem(DONE_KEY); } catch { return false; } }
function markDone(how: 'sent' | 'skipped') { try { localStorage.setItem(DONE_KEY, `${how} ${new Date().toISOString()}`); } catch { /* storage blocked */ } }

/** Has this account sent one already, on any computer? A failed look counts as no. */
async function sentBefore(): Promise<boolean> {
  try {
    const { supabase } = await import('../supabase');
    const { data } = await supabase.from('site_issues').select('id')
      .eq('category', SURVEY_CATEGORY).eq('user_id', backend.userId).limit(1);
    return !!data?.length;
  } catch { return false; }
}

async function maybeOpen(e?: Event) {
  if (visible.value) return;
  const force = !!(e as CustomEvent)?.detail?.force;
  if (!force && (done() || !backend.userId)) return;
  setSurveyHold(true);
  try {
    if (!force && await sentBefore()) { markDone('sent'); return; }
    // One popup at a time (popup_queue.ts): after the Achievement and the username prompt.
    if (!(await takeTurn('tutorial-survey', () => visible.value, { maxWaitMs: 15 * 60_000 }))) return;
    answers.value = { confusing: '', irritating: '', liked: '', other: '' };
    sent.value = false; error.value = '';
    visible.value = true;
    await nextTick();
    // No keyboard pops up over the questions on a phone.
    if (window.innerWidth > 700) (document.querySelector('.nge-ts-box') as HTMLTextAreaElement | null)?.focus();
  } finally {
    if (!visible.value) setSurveyHold(false);
  }
}

function close() {
  visible.value = false;
  setSurveyHold(false);
}

function skip() {
  if (sending.value) return;
  if (!sent.value) markDone('skipped');
  close();
}

async function send() {
  if (!anything.value || sending.value) return;
  sending.value = true; error.value = '';
  const a = answers.value;
  const line = (label: string, v: string) => `${label}\n${v.trim() || '(left blank)'}`;
  const message = [
    line('What was confusing?', a.confusing),
    line('What was irritating?', a.irritating),
    line('What did you like?', a.liked),
    line('Any other feedback?', a.other),
  ].join('\n\n');
  try {
    const { supabase } = await import('../supabase');
    const { error: err } = await supabase.from('site_issues').insert({
      category: SURVEY_CATEGORY,
      title: 'Get Started survey',
      message,
      url: `${location.origin}${location.pathname}`,
    });
    if (err) throw err;
    markDone('sent');
    sent.value = true;
    setTimeout(close, 2600);
  } catch (e: any) {
    console.warn('[survey] could not send:', e);
    error.value = 'That did not go through. Please try Send again in a moment.';
  } finally {
    sending.value = false;
  }
}

// Tutorial.vue fires this when Get Started is finished. The test panel and
// the console can open it any time with { detail: { force: true } }.
document.addEventListener('nge:tutorial-survey', maybeOpen as EventListener);
</script>

<template>
  <Teleport to="body">
    <Transition name="nge-ts">
      <div v-if="visible" class="nge-ts-screen" @keydown.stop @keydown.esc="skip">
        <div class="nge-ts" role="dialog" aria-modal="true" aria-labelledby="nge-ts-title">
          <div class="nge-ts-glow" aria-hidden="true"></div>

          <template v-if="sent">
            <img :src="pyrIcon" class="nge-ts-icon nge-ts-icon--done" alt="" />
            <div class="nge-ts-title">Transmission received!</div>
            <p class="nge-ts-sub">Thank you. The Pyr team reads every answer, and yours will help the next new player.</p>
          </template>

          <template v-else>
            <button class="nge-ts-x" title="Skip" aria-label="Skip" @click="skip">×</button>
            <div class="nge-ts-kicker">Mission debrief</div>
            <img :src="pyrIcon" class="nge-ts-icon" alt="" />
            <div id="nge-ts-title" class="nge-ts-title">How was Get Started?</div>
            <p class="nge-ts-sub">
              You finished the Pyr introduction. Nice work! Tell us how it went so we can make it better.
              Every question is optional.
            </p>

            <label v-for="q in QUESTIONS" :key="q.key" class="nge-ts-q">
              <span class="nge-ts-label">{{ q.label }}</span>
              <textarea
                v-model="answers[q.key]"
                class="nge-ts-box"
                rows="2"
                :maxlength="MAX"
                :placeholder="q.hint"
              ></textarea>
            </label>

            <div v-if="error" class="nge-ts-error">{{ error }}</div>

            <div class="nge-ts-actions">
              <button class="nge-ts-send" :disabled="!anything || sending" @click="send">
                {{ sending ? 'Sending…' : 'Send' }}
              </button>
              <button class="nge-ts-skip" :disabled="sending" @click="skip">Skip</button>
            </div>
          </template>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Above the game's bars (merge bar, Training Sim), like the Race the Lab
   Awards. The screen scrolls and the card centers with margin auto, so a
   short window never cuts off Send. */
.nge-ts-screen {
  position: fixed; inset: 0; z-index: 10640;
  display: flex; overflow-y: auto; padding: 16px; box-sizing: border-box;
  background: radial-gradient(ellipse at center, rgba(4, 18, 44, 0.78), rgba(0, 0, 8, 0.9));
  backdrop-filter: blur(5px) saturate(1.2);
  font-family: 'Inter', system-ui, sans-serif;
}
.nge-ts {
  position: relative; isolation: isolate; box-sizing: border-box;
  margin: auto; width: min(460px, 100%);
  padding: 22px 24px 20px; border-radius: 18px;
  background: linear-gradient(150deg, rgba(10, 16, 38, 0.97), rgba(14, 10, 40, 0.97));
  border: 1px solid rgba(120, 200, 255, 0.35);
  box-shadow: 0 0 0 1px rgba(190, 120, 255, 0.12) inset, 0 0 70px rgba(60, 180, 255, 0.16), 0 18px 50px rgba(0, 0, 0, 0.55);
  text-align: center;
}
.nge-ts-glow {
  position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none; overflow: hidden;
  background:
    radial-gradient(circle at 15% 0%, rgba(80, 220, 255, 0.16), transparent 45%),
    radial-gradient(circle at 90% 10%, rgba(200, 120, 255, 0.14), transparent 45%),
    radial-gradient(circle at 50% 110%, rgba(255, 200, 90, 0.08), transparent 50%);
}
.nge-ts-x {
  position: absolute; top: 8px; right: 12px;
  background: none; border: none; color: rgba(170, 195, 235, 0.65);
  font-size: 1.4em; line-height: 1; cursor: pointer; padding: 4px;
}
.nge-ts-x:hover { color: #e6f0ff; }
.nge-ts-kicker {
  display: inline-block; margin-bottom: 8px; padding: 3px 10px; border-radius: 999px;
  font-size: 0.68em; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;
  color: #8ff3ff; background: rgba(80, 220, 255, 0.1); border: 1px solid rgba(80, 220, 255, 0.3);
}
.nge-ts-icon {
  display: block; width: 50px; height: 50px; object-fit: contain; margin: 0 auto 8px;
  filter: drop-shadow(0 0 14px rgba(90, 200, 255, 0.55));
  animation: nge-ts-float 4s ease-in-out infinite;
}
.nge-ts-icon--done { width: 62px; height: 62px; margin-top: 6px; animation: nge-ts-pop 0.5s cubic-bezier(0.16, 1, 0.3, 1) both; }
@keyframes nge-ts-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
@keyframes nge-ts-pop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.1); opacity: 1; } 100% { transform: scale(1); } }
.nge-ts-title { font-size: 1.25em; font-weight: 700; color: #eef5ff; margin-bottom: 6px; }
.nge-ts-sub { font-size: 0.86em; line-height: 1.5; color: #9fb0cc; margin: 0 0 14px; }
.nge-ts-q { display: block; text-align: left; margin-bottom: 10px; }
.nge-ts-label { display: block; font-size: 0.84em; font-weight: 600; color: #cfe3ff; margin-bottom: 4px; }
.nge-ts-box {
  display: block; width: 100%; box-sizing: border-box; resize: vertical; min-height: 44px; max-height: 40vh;
  padding: 8px 10px; border-radius: 9px;
  background: rgba(0, 0, 0, 0.32); border: 1px solid rgba(255, 255, 255, 0.14);
  color: #e8eefa; font: inherit; font-size: 0.88em; line-height: 1.4; outline: none;
}
.nge-ts-box::placeholder { color: rgba(160, 175, 205, 0.5); }
.nge-ts-box:focus { border-color: rgba(90, 210, 255, 0.6); box-shadow: 0 0 0 3px rgba(90, 210, 255, 0.12); }
.nge-ts-error { margin-top: 4px; font-size: 0.8em; color: #ffb0a8; }
.nge-ts-actions { display: flex; gap: 8px; margin-top: 14px; }
.nge-ts-send {
  flex: 1; padding: 10px 0; border-radius: 10px; cursor: pointer;
  border: 1px solid rgba(90, 210, 255, 0.6);
  background: linear-gradient(135deg, rgba(60, 170, 255, 0.35), rgba(170, 100, 255, 0.3));
  color: #f2f8ff; font-weight: 700; font-size: 0.92em;
}
.nge-ts-send:hover:not(:disabled) { filter: brightness(1.2); }
.nge-ts-send:disabled { opacity: 0.45; cursor: default; }
.nge-ts-skip {
  padding: 10px 18px; border-radius: 10px; cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.18); background: none; color: #a8b3c8; font-size: 0.9em;
}
.nge-ts-skip:hover:not(:disabled) { background: rgba(255, 255, 255, 0.07); color: #dfe6f3; }
@media (max-width: 480px) {
  .nge-ts-screen { padding: 10px; }
  .nge-ts { padding: 18px 16px 16px; }
  .nge-ts-icon { width: 40px; height: 40px; }
  .nge-ts-sub { font-size: 0.82em; margin-bottom: 10px; }
}
.nge-ts-enter-active, .nge-ts-leave-active { transition: opacity 0.25s ease; }
.nge-ts-enter-from, .nge-ts-leave-to { opacity: 0; }
</style>
