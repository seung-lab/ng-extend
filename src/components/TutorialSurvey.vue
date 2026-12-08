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
import { takeTurn, activePopup } from '../util/popup_queue';
import { setSurveyHold } from '../util/tutorial_survey_gate';
import { useProofreadingBackendStore } from '../store';

const backend = useProofreadingBackendStore();

const SURVEY_CATEGORY = 'Tutorial survey';
const DONE_KEY = 'nge-tutorial-survey-v1';
const MAX = 2000;

const QUESTIONS = [
  { key: 'confusing', label: 'What was confusing?', hint: 'A step, a word, a button you could not find…', mark: '?', color: '#5fe3ff' },
  { key: 'irritating', label: 'What was irritating?', hint: 'Anything that slowed you down or bugged you', mark: '!', color: '#ffc65c' },
  { key: 'liked', label: 'What did you like?', hint: 'The parts that were fun or clicked for you', mark: '♥', color: '#ff86c8' },
  { key: 'other', label: 'Any other feedback?', hint: 'Ideas, wishes, questions, anything at all', mark: '✦', color: '#b993ff' },
] as const;
type Key = typeof QUESTIONS[number]['key'];

const visible = ref(false);
const answers = ref<Record<Key, string>>({ confusing: '', irritating: '', liked: '', other: '' });
const sending = ref(false);
const sent = ref(false);
const error = ref('');
const anything = computed(() => Object.values(answers.value).some(v => v.trim()));
const lit = computed(() => QUESTIONS.map(q => !!answers.value[q.key].trim()));
const litCount = computed(() => lit.value.filter(Boolean).length);

/* ── The satisfying part (Ames 2026-12-08: "pretty and oddly satisfying") ──
 * Each question is a node on a little signal chain. A node lights when its
 * answer has words, the link between two lit nodes fills, every keystroke
 * gives its node a soft pulse, and Send charges up as more nodes light.
 * Sending bursts sparks from the button and draws a check. All of it is
 * still for players who ask for reduced motion. */
const calm = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();
const nodes = ref<Record<string, HTMLElement>>({});
function setNode(key: string, el: unknown) { if (el) nodes.value[key] = el as HTMLElement; }
function onType(key: Key) {
  error.value = '';
  const el = nodes.value[key];
  if (calm || !el?.animate) return;
  el.animate([
    { transform: 'scale(1)' }, { transform: 'scale(1.28)', offset: 0.35 }, { transform: 'scale(1)' },
  ], { duration: 320, easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)' });
}
const sendBtn = ref<HTMLElement | null>(null);
const card = ref<HTMLElement | null>(null);
function burst() {
  const b = sendBtn.value, c = card.value;
  if (calm || !b || !c || !b.animate) return;
  const br = b.getBoundingClientRect(), cr = c.getBoundingClientRect();
  const x = br.left + br.width / 2 - cr.left, y = br.top + br.height / 2 - cr.top;
  const colors = QUESTIONS.map(q => q.color);
  const N = 46;
  for (let i = 0; i < N; i++) {
    const s = document.createElement('span');
    s.className = 'nge-ts-spark';
    const size = 6 + Math.random() * 8;
    Object.assign(s.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px`, background: colors[i % colors.length], color: colors[i % colors.length] });
    c.appendChild(s);
    const a = (i / N) * Math.PI * 2 + Math.random() * 0.3;
    const d = 90 + Math.random() * 170;
    s.animate([
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d - 30}px)) scale(0.2)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 600, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' }).onfinish = () => s.remove();
  }
}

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

/** Resolve once no Achievement celebration is up or pending (60 s ceiling). */
async function afterCelebration(maxMs = 60_000) {
  const start = Date.now();
  const busy = () => !!backend.pendingBadgeCelebration || activePopup.value === 'achievement' ||
    !!document.querySelector('.nge-hero-overlay, .nge-cell-overlay, .nge-batch-overlay');
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  await wait(1500);
  while (Date.now() - start < maxMs) {
    if (!busy()) { await wait(2500); if (!busy()) return; }
    await wait(500);
  }
}

async function maybeOpen(e?: Event) {
  if (visible.value) return;
  const force = !!(e as CustomEvent)?.detail?.force;
  if (!force && (done() || !backend.userId)) return;
  setSurveyHold(true);
  try {
    if (!force && await sentBefore()) { markDone('sent'); return; }
    // Never over the Achievement (Ames 2026-12-08: "make sure it doesn't
    // overlap with achievements"): wait for its celebration to clear, then
    // a breath longer than the username prompt waits, so that prompt queues
    // first; priority -1 keeps anything else that asks in the meantime ahead.
    await afterCelebration();
    // One popup at a time (popup_queue.ts): after the Achievement and the username prompt.
    if (!(await takeTurn('tutorial-survey', () => visible.value, { priority: -1, maxWaitMs: 15 * 60_000 }))) return;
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
  burst();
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
    setTimeout(close, 3200);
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
        <div ref="card" class="nge-ts" :class="{ 'nge-ts--sent': sent }" role="dialog" aria-modal="true" aria-labelledby="nge-ts-title">
          <div class="nge-ts-glow" aria-hidden="true"></div>

          <template v-if="sent">
            <div class="nge-ts-done" aria-hidden="true">
              <span class="nge-ts-ring"></span><span class="nge-ts-ring nge-ts-ring--2"></span>
              <svg viewBox="0 0 52 52" class="nge-ts-check"><circle cx="26" cy="26" r="23" /><path d="M15 27 l8 8 l15 -17" /></svg>
            </div>
            <div class="nge-ts-title">Transmission received!</div>
            <p class="nge-ts-sub">Thank you. The Pyr team reads every answer, and yours will help the next new player.</p>
          </template>

          <template v-else>
            <button class="nge-ts-x" title="Skip" aria-label="Skip" @click="skip">×</button>
            <div class="nge-ts-kicker">Mission debrief</div>
            <div id="nge-ts-title" class="nge-ts-title">How is your experience in Pyr so far?</div>
            <p class="nge-ts-sub">
              You finished the Pyr introduction. Nice work! Tell us how it is going so we can make Pyr even better.
              Every question is optional.
            </p>

            <div class="nge-ts-chain" aria-hidden="true">
              <template v-for="(q, i) in QUESTIONS" :key="q.key">
                <span v-if="i" class="nge-ts-link" :class="{ on: lit[i - 1] && lit[i] }"
                  :style="{ '--a': QUESTIONS[i - 1].color, '--b': q.color }"><i></i></span>
                <span :ref="el => setNode(q.key, el)" class="nge-ts-node" :class="{ on: lit[i] }" :style="{ '--c': q.color }">{{ q.mark }}</span>
              </template>
            </div>

            <label v-for="(q, i) in QUESTIONS" :key="q.key" class="nge-ts-q" :class="{ on: lit[i] }" :style="{ '--c': q.color }">
              <span class="nge-ts-label"><span class="nge-ts-dot">{{ q.mark }}</span>{{ q.label }}</span>
              <textarea
                v-model="answers[q.key]"
                class="nge-ts-box"
                rows="2"
                :maxlength="MAX"
                :placeholder="q.hint"
                @input="onType(q.key)"
              ></textarea>
            </label>

            <div v-if="error" class="nge-ts-error">{{ error }}</div>

            <div class="nge-ts-actions">
              <button ref="sendBtn" class="nge-ts-send" :class="{ full: litCount === 4 }" :disabled="!anything || sending"
                :style="{ '--charge': `${litCount * 25}%` }" @click="send">
                <span class="nge-ts-charge" aria-hidden="true"></span>
                <span class="nge-ts-send-text">{{ sending ? 'Sending…' : 'Send' }}</span>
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
  margin: auto; width: min(470px, 100%);
  padding: 22px 24px 20px; border-radius: 20px;
  background: linear-gradient(150deg, rgba(10, 16, 38, 0.97), rgba(16, 10, 42, 0.97));
  border: 1px solid rgba(120, 200, 255, 0.35);
  box-shadow: 0 0 0 1px rgba(190, 120, 255, 0.12) inset, 0 0 70px rgba(60, 180, 255, 0.16), 0 18px 50px rgba(0, 0, 0, 0.55);
  text-align: center;
  animation: nge-ts-in 0.5s cubic-bezier(0.16, 1.2, 0.3, 1) both;
}
@keyframes nge-ts-in { from { transform: translateY(14px) scale(0.96); opacity: 0; } }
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
  display: inline-block; margin-bottom: 10px; padding: 3px 10px; border-radius: 999px;
  font-size: 0.68em; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;
  color: #8ff3ff; background: rgba(80, 220, 255, 0.1); border: 1px solid rgba(80, 220, 255, 0.3);
}
.nge-ts-title { font-size: 1.3em; font-weight: 700; color: #eef5ff; margin-bottom: 6px; }
.nge-ts-sub { font-size: 0.86em; line-height: 1.5; color: #9fb0cc; margin: 0 0 14px; }

/* The signal chain: four nodes and the links between them. */
.nge-ts-chain { display: flex; align-items: center; justify-content: center; margin: 2px 0 16px; }
.nge-ts-node {
  --c: #5fe3ff;
  flex: none; width: 30px; height: 30px; border-radius: 50%;
  display: grid; place-items: center; font-size: 0.85em; font-weight: 800;
  color: rgba(200, 215, 240, 0.35); background: rgba(255, 255, 255, 0.04);
  border: 1.5px solid rgba(255, 255, 255, 0.16);
  transition: color 0.3s, background 0.35s, border-color 0.3s, box-shadow 0.45s, transform 0.45s cubic-bezier(0.2, 1.6, 0.4, 1);
}
.nge-ts-node.on {
  color: #08101f; background: var(--c); border-color: var(--c); transform: scale(1.08);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--c) 22%, transparent), 0 0 20px var(--c);
}
.nge-ts-link {
  flex: 1; max-width: 70px; height: 3px; margin: 0 5px; border-radius: 3px; overflow: hidden;
  background: rgba(255, 255, 255, 0.1);
}
.nge-ts-link i {
  display: block; height: 100%; width: 0; border-radius: inherit;
  background: linear-gradient(90deg, var(--a), var(--b));
  box-shadow: 0 0 10px var(--b);
  transition: width 0.55s cubic-bezier(0.65, 0, 0.35, 1);
}
.nge-ts-link.on i { width: 100%; }

.nge-ts-q { --c: #5fe3ff; display: block; text-align: left; margin-bottom: 10px; }
.nge-ts-label { display: flex; align-items: center; gap: 7px; font-size: 0.85em; font-weight: 600; color: #cfe3ff; margin-bottom: 5px; }
.nge-ts-dot {
  flex: none; width: 17px; height: 17px; border-radius: 50%; display: grid; place-items: center;
  font-size: 0.72em; font-weight: 800; color: var(--c);
  border: 1px solid color-mix(in srgb, var(--c) 55%, transparent);
  transition: background 0.3s, color 0.3s, box-shadow 0.3s;
}
.nge-ts-q.on .nge-ts-dot { background: var(--c); color: #08101f; box-shadow: 0 0 10px var(--c); }
.nge-ts-box {
  display: block; width: 100%; box-sizing: border-box; resize: vertical; min-height: 44px; max-height: 40vh;
  padding: 8px 10px; border-radius: 10px;
  background: rgba(0, 0, 0, 0.32); border: 1px solid rgba(255, 255, 255, 0.14);
  color: #e8eefa; font: inherit; font-size: 0.88em; line-height: 1.4; outline: none;
  transition: border-color 0.25s, box-shadow 0.25s, background 0.25s;
}
.nge-ts-box::placeholder { color: rgba(160, 175, 205, 0.5); }
.nge-ts-box:focus { border-color: color-mix(in srgb, var(--c) 70%, transparent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 16%, transparent); }
.nge-ts-q.on .nge-ts-box { border-color: color-mix(in srgb, var(--c) 45%, transparent); background: color-mix(in srgb, var(--c) 5%, rgba(0, 0, 0, 0.32)); }
.nge-ts-error { margin-top: 4px; font-size: 0.8em; color: #ffb0a8; }

.nge-ts-actions { display: flex; gap: 8px; margin-top: 14px; }
/* Send charges up, a quarter for every question answered. */
.nge-ts-send {
  --charge: 0%;
  position: relative; overflow: hidden; isolation: isolate;
  flex: 1; padding: 11px 0; border-radius: 12px; cursor: pointer;
  border: 1px solid rgba(90, 210, 255, 0.6);
  background: rgba(40, 90, 160, 0.25);
  color: #f2f8ff; font-weight: 700; font-size: 0.95em; letter-spacing: 0.02em;
  transition: transform 0.15s, box-shadow 0.3s, filter 0.2s;
}
.nge-ts-charge {
  position: absolute; inset: 0; right: auto; width: var(--charge); z-index: -1;
  background: linear-gradient(90deg, #3fb6ff, #8f7bff, #ff86c8);
  transition: width 0.6s cubic-bezier(0.65, 0, 0.35, 1);
}
.nge-ts-send.full { box-shadow: 0 0 24px rgba(150, 130, 255, 0.45); }
.nge-ts-send.full .nge-ts-charge::after {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, 0.45) 50%, transparent 70%);
  background-size: 250% 100%; animation: nge-ts-shine 2.2s ease-in-out infinite;
}
@keyframes nge-ts-shine { from { background-position: 150% 0; } to { background-position: -100% 0; } }
.nge-ts-send:hover:not(:disabled) { filter: brightness(1.15); }
.nge-ts-send:active:not(:disabled) { transform: scale(0.96); }
.nge-ts-send:disabled { opacity: 0.5; cursor: default; }
.nge-ts-skip {
  padding: 11px 18px; border-radius: 12px; cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.18); background: none; color: #a8b3c8; font-size: 0.9em;
}
.nge-ts-skip:hover:not(:disabled) { background: rgba(255, 255, 255, 0.07); color: #dfe6f3; }

/* Sparks (made in burst()). Not scoped: they are added by hand. */
:global(.nge-ts-spark) { position: absolute; border-radius: 50%; pointer-events: none; z-index: 5; box-shadow: 0 0 10px 2px currentColor, 0 0 3px #fff inset; }

/* Sent: rings ripple out and the check draws itself. */
.nge-ts-done { position: relative; width: 74px; height: 74px; margin: 22px auto 16px; border-radius: 50%;
  background: radial-gradient(circle, rgba(120, 220, 255, 0.22), rgba(185, 147, 255, 0.08) 60%, transparent 72%); }
.nge-ts-check { position: relative; width: 100%; height: 100%; fill: none; stroke-linecap: round; stroke-linejoin: round; }
.nge-ts-check circle { stroke: #7fe8ff; stroke-width: 2.5; stroke-dasharray: 145; stroke-dashoffset: 145; animation: nge-ts-draw 0.6s cubic-bezier(0.65, 0, 0.45, 1) forwards; }
.nge-ts-check path { stroke: #eafcff; stroke-width: 4; stroke-dasharray: 40; stroke-dashoffset: 40; animation: nge-ts-draw 0.35s 0.5s cubic-bezier(0.65, 0, 0.45, 1) forwards; }
@keyframes nge-ts-draw { to { stroke-dashoffset: 0; } }
.nge-ts-ring { position: absolute; inset: 0; border-radius: 50%; border: 2px solid #8fe9ff; opacity: 0; animation: nge-ts-ripple 1.3s 0.45s ease-out; }
.nge-ts-ring--2 { border-color: #ff9ad2; animation-delay: 0.65s; }
@keyframes nge-ts-ripple { from { transform: scale(0.8); opacity: 0.9; } to { transform: scale(2.1); opacity: 0; } }

@media (max-width: 480px) {
  .nge-ts-screen { padding: 10px; }
  .nge-ts { padding: 18px 16px 16px; }
  .nge-ts-sub { font-size: 0.82em; margin-bottom: 10px; }
  .nge-ts-chain { margin-bottom: 12px; }
}
/* Short windows (1366x600): tighter, so Send shows without scrolling. */
@media (max-height: 720px) {
  .nge-ts { padding-top: 16px; padding-bottom: 14px; }
  .nge-ts-kicker { margin-bottom: 6px; }
  .nge-ts-title { font-size: 1.15em; margin-bottom: 4px; }
  .nge-ts-sub { margin-bottom: 10px; }
  .nge-ts-chain { margin-bottom: 10px; }
  .nge-ts-node { width: 26px; height: 26px; }
  .nge-ts-q { margin-bottom: 7px; }
  .nge-ts-box { min-height: 38px; height: 42px; padding: 7px 10px; }
  .nge-ts-actions { margin-top: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .nge-ts, .nge-ts-ring, .nge-ts-send.full .nge-ts-charge::after { animation: none; }
  .nge-ts-check circle, .nge-ts-check path { animation: none; stroke-dashoffset: 0; }
}
.nge-ts-enter-active, .nge-ts-leave-active { transition: opacity 0.25s ease; }
.nge-ts-enter-from, .nge-ts-leave-to { opacity: 0; }
</style>
