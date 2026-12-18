<script setup lang="ts">
/**
 * A notification that fills the screen and takes the player straight to a
 * mode (Ames 2026-11-20, the Lost Fragments notification: "I want this to be
 * a full screen notification you click [and] it takes you to lost frags").
 *
 * Any unread notification with a picture and a play link in its body,
 * "[Play Lost Fragments](#nge-play=lost-fragments)", opens like this once,
 * by itself, when the player arrives. Clicking the picture or the button
 * plays; closing it marks it read. It stays in the bell like any other.
 * Without edit access on Retina it says so and points to the access form.
 */
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import { takeTurn } from '../util/popup_queue';
import { useProofreadingBackendStore } from '../store';
import { startPlay, startMode, canQuest, settleAccess } from '../util/play';
import { flyNurroAcross } from '../util/nurro_fly';
import { RACE_ENDS } from '../data/race-the-lab';

const backend = useProofreadingBackendStore();
const PLAY_LINK = '#nge-play=lost-fragments';
/** Rogue Nuclei's announcement (Ames 2026-12-18): the same takeover, Play opens Rogue Nuclei. */
const ROGUE_LINK = '#nge-play=rogue-nuclei';
/** Race the Lab (Ames 2026-11-30: "make the notif cool!"): the same full screen
 *  notification, with caped Nurro and the Race the Lab button, which opens its card. */
const RACE_LINK = '#nge-race-the-lab';
const isLink = (b: string) => b.includes(PLAY_LINK) || b.includes(ROGUE_LINK) || b.includes(RACE_LINK);
const SHOWN_KEY = 'nge-takeover-shown-v1';
function shownIds(): number[] {
  try { return JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]'); } catch { return []; }
}
function markShown(id: number) {
  try { localStorage.setItem(SHOWN_KEY, JSON.stringify([...new Set([...shownIds(), id])].slice(-50))); } catch { /* private window */ }
}

const current = ref<any | null>(null);
const blocked = ref(false);
const busy = ref(false);

/** The newest unread one, not shown in this browser yet. */
const waiting = computed(() => {
  const seen = new Set(shownIds());
  return (backend.notifications as any[]).find(n => n && n.id != null && (n.image_url || n.thumbnail_url)
    && isLink(String(n.body || '')) && !backend.notifRead(n) && !seen.has(n.id)) || null;
});
// From the bell: open it again, full screen.
function onAsk(e: Event) {
  const n = (e as CustomEvent).detail?.notif;
  if (n) { current.value = n; blocked.value = false; }
}
onMounted(() => document.addEventListener('nge:play-takeover', onAsk));
onUnmounted(() => document.removeEventListener('nge:play-takeover', onAsk));
// One popup at a time (popup_queue.ts): it waits for its turn.
let queued: any = null;
watch(waiting, n => {
  if (!n || current.value || queued) return;
  queued = n;
  void takeTurn('play-takeover', () => current.value === n || (current.value?.id != null && current.value.id === n.id)).then(ok => {
    queued = null;
    if (ok && !current.value && waiting.value?.id === n.id) { current.value = n; blocked.value = false; markShown(n.id); }
  });
}, { immediate: true });

/** The words above the button: the body without its play link line. */
const words = computed(() => String(current.value?.body || '')
  .split('\n').filter(l => !isLink(l)).join('\n').trim());
const race = computed(() => String(current.value?.body || '').includes(RACE_LINK));
const raceLeft = computed(() => { const ms = Math.max(0, RACE_ENDS - Date.now()); const h = Math.floor(ms / 3600000); return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : `${h}h left`; });
function goRace() {
  close();
  void flyNurroAcross();
  document.dispatchEvent(new Event('nge:open-race-the-lab'));
}
const paragraphs = computed(() => words.value.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean));
/** A paragraph with its **bold** shown bold (the Lost Fragments 2.0 one showed
 *  the stars, 2026-11-23). Everything is escaped first, so nothing else is HTML. */
function boldOnly(p: string): string {
  const esc = p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return esc.replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>');
}

function close() {
  if (current.value) backend.markNotificationRead(current.value.id);
  current.value = null;
}
async function play() {
  if (!current.value || busy.value) return;
  busy.value = true;
  try {
    if (!canQuest()) await settleAccess().catch(() => undefined);
    if (!canQuest()) { blocked.value = true; return; }
    const rogue = String(current.value.body || '').includes(ROGUE_LINK);
    close();
    void flyNurroAcross();
    void (rogue ? startMode('rogue') : startPlay('fragments'));
  } finally { busy.value = false; }
}
function openAccessForm() {
  close();
  document.dispatchEvent(new CustomEvent('nge:access-open'));
}
function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && current.value) { e.stopPropagation(); close(); } }
watch(current, c => {
  if (c) window.addEventListener('keydown', onKey, true); else window.removeEventListener('keydown', onKey, true);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="nge-tk">
      <div v-if="current" class="nge-tk" role="dialog" aria-modal="true" :aria-label="current.title" @click.self="close">
        <button class="nge-tk-close" aria-label="Close" title="Close" @click="close">
          <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
        <div class="nge-tk-inner">
          <button class="nge-tk-picture" :class="{ 'nge-tk-picture--race': race }" :title="race ? 'Race the Lab' : 'Play Lost Fragments'" @click="race ? goRace() : play()">
            <img :src="current.image_url || current.thumbnail_url" :alt="current.title" />
          </button>
          <div class="nge-tk-text">
            <h2 class="nge-tk-title">{{ current.title }}</h2>
            <p v-for="(p, i) in paragraphs" :key="i" class="nge-tk-p" v-html="boldOnly(p)"></p>
          </div>
          <div v-if="race" class="nge-tk-row nge-tk-row--race">
            <button class="nge-tk-race" @click="goRace">
              <span class="nge-tk-race-flag" aria-hidden="true"></span>
              <span class="nge-tk-race-body">
                <span class="nge-tk-race-kicker"><span class="nge-tk-race-live"></span>Special event · until Wednesday</span>
                <span class="nge-tk-race-name">Race the Lab</span>
                <span class="nge-tk-race-text">18 cells in the ganglion cell layer. Complete one before the Princeton Tracers jump in on Wednesday!</span>
              </span>
              <span class="nge-tk-race-go">{{ raceLeft }} <b>Race ➜</b></span>
            </button>
            <button class="nge-tk-later" @click="close">Later</button>
          </div>
          <div v-else-if="blocked" class="nge-tk-blocked" role="alert">
            <b>Lost Fragments is open to players with edit access on Retina.</b>
            <span>To get it, send your test edits through the Dataset Access form. A reviewer checks them, and Retina opens for you.</span>
            <div class="nge-tk-row">
              <button class="nge-tk-go" @click="openAccessForm">Open the access form</button>
              <button class="nge-tk-later" @click="close">Not now</button>
            </div>
          </div>
          <div v-else class="nge-tk-row">
            <button class="nge-tk-play" :disabled="busy" @click="play">
              <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2l7 4-7 4z" fill="currentColor"/></svg>
              Play Lost Fragments
            </button>
            <button class="nge-tk-later" @click="close">Later</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Above every bar and panel (merge bar, Training Sim), and it scrolls: on a
   1920x1080 screen the bottom with the Play button was out of reach (Kfay, report 633). */
.nge-tk { position: fixed; inset: 0; z-index: 100002; display: flex; align-items: flex-start; justify-content: center; padding: 24px 16px; box-sizing: border-box;
  background: radial-gradient(ellipse at 50% 40%, rgba(10, 24, 54, 0.88), rgba(2, 5, 14, 0.96)); backdrop-filter: blur(6px); overflow-y: auto; }
.nge-tk-inner { margin: auto 0; width: min(1100px, 100%); display: flex; flex-direction: column; align-items: center; gap: 18px; }
.nge-tk-picture { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: pointer; line-height: 0;
  filter: drop-shadow(0 0 40px rgba(74, 158, 255, 0.35)); transition: transform 0.25s ease, filter 0.25s ease; }
.nge-tk-picture:hover { transform: scale(1.01); filter: drop-shadow(0 0 56px rgba(110, 200, 255, 0.55)); }
.nge-tk-picture img { width: 100%; max-height: min(62vh, calc(100vh - 340px)); min-height: 160px; object-fit: contain; }
.nge-tk-text { width: min(860px, 100%); text-align: center; color: #cfe4fa; }
.nge-tk-title { margin: 0 0 10px; font: 700 26px/1.25 'Orbitron', Inter, sans-serif; letter-spacing: 0.03em; color: #fff; text-shadow: 0 0 16px rgba(126, 210, 255, 0.5); }
.nge-tk-p { margin: 0 0 8px; font: 400 16px/1.55 Inter, system-ui, sans-serif; }
.nge-tk-row { display: flex; gap: 12px; align-items: center; justify-content: center; flex-wrap: wrap; }
.nge-tk-play { display: inline-flex; align-items: center; gap: 10px; padding: 14px 30px; border-radius: 12px; border: 1px solid rgba(255, 211, 90, 0.85);
  background: linear-gradient(180deg, #ffd35a, #e6a91f); color: #1a1203; font: 700 18px/1 Inter, system-ui, sans-serif; cursor: pointer;
  box-shadow: 0 0 0 4px rgba(255, 211, 90, 0.15), 0 8px 30px rgba(255, 190, 40, 0.45); transition: transform 0.15s ease; }
.nge-tk-play:hover:not(:disabled) { transform: translateY(-2px); }
.nge-tk-later { padding: 12px 18px; border-radius: 10px; border: 1px solid rgba(127, 190, 255, 0.3); background: transparent; color: #a9c3e0; font: 500 15px Inter, sans-serif; cursor: pointer; }
.nge-tk-later:hover { color: #fff; border-color: rgba(143, 214, 255, 0.7); }
.nge-tk-close { position: fixed; top: 18px; right: 18px; width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%;
  border: 1px solid rgba(127, 190, 255, 0.4); background: rgba(8, 16, 34, 0.8); color: #cfe4fa; cursor: pointer; z-index: 1; }
.nge-tk-close:hover { color: #fff; border-color: rgba(143, 214, 255, 0.8); }
.nge-tk-blocked { width: min(640px, 100%); display: flex; flex-direction: column; gap: 6px; padding: 16px 18px; border-radius: 12px;
  border: 1px solid rgba(126, 202, 255, 0.5); background: rgba(74, 158, 255, 0.12); color: #cfe4fa; font: 400 15px/1.5 Inter, sans-serif; text-align: center; }
.nge-tk-blocked b { color: #fff; }
.nge-tk-go { padding: 10px 18px; border-radius: 10px; border: 1px solid rgba(143, 214, 255, 0.75); background: rgba(74, 158, 255, 0.28); color: #fff; font: 600 15px Inter, sans-serif; cursor: pointer; }
.nge-tk-enter-active { transition: opacity 0.4s ease; }
.nge-tk-enter-active .nge-tk-picture { animation: nge-tk-in 700ms cubic-bezier(0.16, 1, 0.3, 1) both; }
.nge-tk-leave-active { transition: opacity 0.25s ease; }
.nge-tk-enter-from, .nge-tk-leave-to { opacity: 0; }
@keyframes nge-tk-in { 0% { opacity: 0; transform: scale(0.94); filter: blur(10px) brightness(2); } 100% { opacity: 1; transform: none; filter: none; } }
@media (max-width: 600px) { .nge-tk-title { font-size: 20px; } .nge-tk-p { font-size: 14px; } }
.nge-tk-picture--race { position: relative; }
.nge-tk-picture--race > img:first-child { max-height: min(52vh, calc(100vh - 380px)); }
.nge-tk-cape { position: absolute; right: 4%; bottom: -6%; width: clamp(120px, 22%, 240px) !important; height: auto; min-height: 0 !important; max-height: none !important;
  filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.5)); animation: nge-tk-cape 2.4s ease-in-out infinite; }
@keyframes nge-tk-cape { 50% { transform: translate(-6px, -10px) rotate(-3deg); } }
.nge-tk-row--race { flex-direction: column; gap: 10px; width: min(760px, 100%); }
.nge-tk-race { position: relative; overflow: hidden; width: 100%; display: flex; align-items: center; gap: 16px; padding: 14px 18px; cursor: pointer; text-align: left; border: 0; color: #e6f3ff;
  clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
  background: linear-gradient(100deg, rgba(255, 211, 110, 0.18), rgba(201, 166, 255, 0.12) 55%, rgba(126, 224, 255, 0.12));
  box-shadow: inset 0 0 0 1.5px rgba(255, 211, 110, 0.75), inset 0 0 30px rgba(255, 211, 110, 0.16); transition: background 0.15s, box-shadow 0.15s, transform 0.15s; }
.nge-tk-race::after { content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(110deg, transparent 38%, rgba(255, 240, 200, 0.18) 50%, transparent 62%); background-size: 250% 100%; animation: nge-tk-gleam 4s ease-in-out infinite; }
@keyframes nge-tk-gleam { from { background-position: 150% 0; } to { background-position: -100% 0; } }
.nge-tk-race:hover { transform: translateY(-2px); background: linear-gradient(100deg, rgba(255, 211, 110, 0.26), rgba(201, 166, 255, 0.18) 55%, rgba(126, 224, 255, 0.18));
  box-shadow: inset 0 0 0 1.5px #ffd36e, inset 0 0 34px rgba(255, 211, 110, 0.24); }
.nge-tk-race-flag { flex: none; width: 40px; height: 30px; border-radius: 3px; transform: skewX(-12deg);
  background: conic-gradient(#fff 25%, #1a2140 0 50%, #fff 0 75%, #1a2140 0) 0 0 / 15px 15px; box-shadow: 0 0 12px rgba(255, 255, 255, 0.3); }
.nge-tk-race-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.nge-tk-race-kicker { display: flex; align-items: center; gap: 7px; font: 600 11.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: #ffd36e; }
.nge-tk-race-live { width: 7px; height: 7px; border-radius: 50%; background: #ff6b8b; box-shadow: 0 0 8px #ff6b8b; animation: nge-tk-blink 1.2s ease-in-out infinite; }
@keyframes nge-tk-blink { 50% { opacity: 0.25; } }
.nge-tk-race-name { font: 700 24px 'Orbitron', Inter, sans-serif; letter-spacing: 0.02em; color: #fff; text-shadow: 0 0 14px rgba(255, 211, 110, 0.45); }
.nge-tk-race-text { font: 400 15px/1.4 Inter, system-ui, sans-serif; color: #d6e8fb; }
.nge-tk-race-go { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; font: 600 11.5px ui-monospace, 'Cascadia Code', monospace; letter-spacing: 0.08em; color: #8fb4d4; }
.nge-tk-race-go b { padding: 8px 18px; font: 700 13px 'Orbitron', Inter, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #1a1430;
  background: linear-gradient(90deg, #ffd36e, #ffb36e); clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px); }
@media (max-width: 600px) { .nge-tk-race-go { display: none; } .nge-tk-race-name { font-size: 19px; } }
@media (prefers-reduced-motion: reduce) { .nge-tk-race::after, .nge-tk-race-live, .nge-tk-cape { animation: none; } }
</style>
