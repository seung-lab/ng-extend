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
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { takeTurn } from '../util/popup_queue';
import { useProofreadingBackendStore } from '../store';
import { startPlay, startMode, canQuest, settleAccess } from '../util/play';
import { flyNurroAcross } from '../util/nurro_fly';
import { runPanelTrace } from '../util/holo_trace';
import { RACE_ENDS } from '../data/race-the-lab';
import ConfettiCelebration from 'components/ConfettiCelebration.vue';

const backend = useProofreadingBackendStore();
const PLAY_LINK = '#nge-play=lost-fragments';
/** Rogue Nuclei's announcement (Ames 2026-12-18): the same takeover, Play opens Rogue Nuclei. */
const ROGUE_LINK = '#nge-play=rogue-nuclei';
/** Cilia Quest 1 retired, on to Quest 2 (Ames 2026-12-18: "launch confetti with the
 *  achievement and make the button cooler"): confetti bursts from behind the Achievement. */
const CILIA_LINK = '#nge-play=cilia-quest-2';
/** Race the Lab (Ames 2026-11-30: "make the notif cool!"): the same full screen
 *  notification, with caped Nurro and the Race the Lab button, which opens its card. */
const RACE_LINK = '#nge-race-the-lab';
/** Glia Stage 2's announcement (Ames 2026-12-20): Play opens Glia Stage 2, in the Cilia Quest 2 button. */
const GLIA_LINK = '#nge-play=glia-stage-2';
const isLink = (b: string) => b.includes(PLAY_LINK) || b.includes(ROGUE_LINK) || b.includes(CILIA_LINK) || b.includes(RACE_LINK) || b.includes(GLIA_LINK);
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
  .split('\n').filter(l => !isLink(l) && !l.startsWith(ROLL)).join('\n').trim());
/** The Pioneer Roll Call (Ames 2026-12-18): a line "Pioneer Roll Call: name, name" in the
 *  body rises beside the Achievement like movie credits; under it on a narrow screen. */
const ROLL = 'Pioneer Roll Call:';
const roll = computed(() => (String(current.value?.body || '').split('\n').find(l => l.startsWith(ROLL)) || '')
  .slice(ROLL.length).split(',').map(n => n.trim()).filter(Boolean));
const rollLeft = computed(() => roll.value.filter((_, i) => i % 2 === 0));
const rollRight = computed(() => roll.value.filter((_, i) => i % 2 === 1));
const race = computed(() => String(current.value?.body || '').includes(RACE_LINK));
/** Rogue Nuclei's announcement: its own button words, and it snows (Ames 2026-12-18: "can you make it snow in the notification"). */
const rogue = computed(() => String(current.value?.body || '').includes(ROGUE_LINK));
const ciliaQuest = computed(() => String(current.value?.body || '').includes(CILIA_LINK));
const glia = computed(() => String(current.value?.body || '').includes(GLIA_LINK));
const modeName = computed(() => rogue.value ? 'Rogue Nuclei' : ciliaQuest.value ? 'Cilia Quest 2' : glia.value ? 'Glia Stage 2' : 'Lost Fragments');
const playName = computed(() => 'Play ' + modeName.value);
/** Confetti for the Achievement, from behind its picture: three bursts in its own colors, none with motion reduced. */
const confetti = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
const pictureEl = ref<HTMLElement | null>(null);
let bursts: ReturnType<typeof setTimeout>[] = [];
function stopBursts() { bursts.forEach(clearTimeout); bursts = []; }
function celebrate() {
  stopBursts();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const burst = (palette: string, intensity: number) => {
    const b = pictureEl.value?.getBoundingClientRect();
    confetti.value?.trigger(palette, intensity, b && b.height ? { x: b.left + b.width / 2, y: b.top + b.height * 0.45 } : undefined);
  };
  bursts = [setTimeout(() => burst('champions', 3), 350), setTimeout(() => burst('gold', 2), 900), setTimeout(() => burst('champions', 2.5), 1600)];
}
onUnmounted(stopBursts);
/** Snowflakes, placed once: across the screen, of three sizes, each falling at its own pace and drifting. */
const FLAKES = Array.from({ length: 140 }, (_, i) => {
  const r = (n: number) => { const x = Math.sin((i + 1) * 9301 + n * 49297) * 233280; return x - Math.floor(x); };
  const size = 3 + Math.round(r(1) * r(1) * 8);
  return { style: { left: `${(r(2) * 100).toFixed(2)}%`, width: `${size}px`, height: `${size}px`,
    opacity: (0.45 + r(3) * 0.5).toFixed(2), filter: size > 6 ? 'blur(0.6px)' : 'none',
    animationDuration: `${(7 + r(4) * 9).toFixed(1)}s, ${(3 + r(5) * 3).toFixed(1)}s`,
    animationDelay: `-${(r(6) * 16).toFixed(1)}s, -${(r(7) * 6).toFixed(1)}s` } };
});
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
  // A link to the blog opens it in a new tab (Ames 2026-12-20: "For more info, check out the blog").
  return esc.replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((https:\/\/connectome\.quest\/[^)\s]*)\)/g, '<a class="nge-tk-link" href="$2" target="_blank" rel="noopener">$1</a>');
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
    const mode = rogue.value ? 'rogue' : ciliaQuest.value ? 'quests2' : glia.value ? 'gliasplit' : 'fragments';
    close();
    void flyNurroAcross();
    void (mode === 'fragments' ? startPlay('fragments') : startMode(mode));
  } finally { busy.value = false; }
}
function openAccessForm() {
  close();
  document.dispatchEvent(new CustomEvent('nge:access-open'));
}
function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && current.value) { e.stopPropagation(); close(); } }
watch(current, c => {
  if (c) window.addEventListener('keydown', onKey, true); else window.removeEventListener('keydown', onKey, true);
  if (c && ciliaQuest.value) celebrate(); else stopBursts();
  if (c && glia.value) void traceGlia(c);
});
/** Glia Stage 2's picture gets the scifi-ui particle trace (Ames 2026-12-20: "make sure there is a
 *  particle trace on the popup"): once the picture has loaded and finished arriving, an arc of light
 *  runs its edge once and breaks into particles (holo_trace.ts). */
async function traceGlia(c: any) {
  await nextTick();
  const img = pictureEl.value?.querySelector('img');
  if (img && !img.complete) await new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); });
  await new Promise(r => setTimeout(r, 650));
  if (current.value === c && pictureEl.value) runPanelTrace(pictureEl.value, 14);
}
</script>

<template>
  <Teleport to="body">
    <Transition name="nge-tk">
      <div v-if="current" class="nge-tk" role="dialog" aria-modal="true" :aria-label="current.title" @click.self="close">
        <button class="nge-tk-close" aria-label="Close" title="Close" @click="close">
          <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
        <div v-if="rogue" class="nge-tk-snow" aria-hidden="true">
          <span v-for="(f, i) in FLAKES" :key="i" class="nge-tk-flake" :style="f.style"></span>
        </div>
        <ConfettiCelebration v-if="ciliaQuest" ref="confetti" inline />
        <div class="nge-tk-inner">
          <div class="nge-tk-stage" :class="{ 'nge-tk-stage--roll': roll.length }">
            <div v-if="roll.length" class="nge-tk-rollname">Pioneer Roll Call</div>
            <div v-if="roll.length" class="nge-tk-roll nge-tk-roll--side">
              <div class="nge-tk-roll-track" :style="{ animationDuration: rollLeft.length * 2.6 + 's' }">
                <ul v-for="n in 4" :key="n" :aria-hidden="n > 1 ? 'true' : undefined"><li v-for="name in rollLeft" :key="name">{{ name }}</li></ul>
              </div>
            </div>
          <button ref="pictureEl" class="nge-tk-picture" :class="{ 'nge-tk-picture--race': race, 'nge-tk-picture--award': ciliaQuest, 'nge-tk-picture--glia': glia }" :title="race ? 'Race the Lab' : playName" @click="race ? goRace() : play()">
            <img :src="current.image_url || current.thumbnail_url" :alt="current.title" />
          </button>
            <div v-if="roll.length" class="nge-tk-roll nge-tk-roll--side">
              <div class="nge-tk-roll-track" :style="{ animationDuration: rollRight.length * 2.6 + 's' }">
                <ul v-for="n in 4" :key="n" :aria-hidden="n > 1 ? 'true' : undefined"><li v-for="name in rollRight" :key="name">{{ name }}</li></ul>
              </div>
            </div>
            <div v-if="roll.length" class="nge-tk-roll nge-tk-roll--strip">
              <div class="nge-tk-roll-track" :style="{ animationDuration: roll.length * 2.6 + 's' }">
                <ul v-for="n in 4" :key="n" :aria-hidden="n > 1 ? 'true' : undefined"><li v-for="name in roll" :key="name">{{ name }}</li></ul>
              </div>
            </div>
          </div>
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
            <b>{{ modeName }} is open to players with edit access on Retina.</b>
            <span>To get it, send your test edits through the Dataset Access form. A reviewer checks them, and Retina opens for you.</span>
            <div class="nge-tk-row">
              <button class="nge-tk-go" @click="openAccessForm">Open the access form</button>
              <button class="nge-tk-later" @click="close">Not now</button>
            </div>
          </div>
          <div v-else class="nge-tk-row">
            <button v-if="rogue" class="nge-tk-play nge-tk-play--rogue" :disabled="busy" @click="play">
              <svg class="nge-tk-flakeicon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10"/><path d="M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5M3.6 10.2l3.4-1 -1-3.4M20.4 13.8l-3.4 1 1 3.4M3.6 13.8l3.4 1-1 3.4M20.4 10.2l-3.4-1 1-3.4"/></g></svg>
              <span>{{ playName }}</span>
              <svg width="16" height="16" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2l7 4-7 4z" fill="currentColor"/></svg>
            </button>
            <button v-else-if="ciliaQuest || glia" class="nge-tk-play nge-tk-play--cilia" :disabled="busy" @click="play">
              <span>{{ playName }}</span>
              <svg width="16" height="16" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2l7 4-7 4z" fill="currentColor"/></svg>
            </button>
            <button v-else class="nge-tk-play" :disabled="busy" @click="play">
              <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2l7 4-7 4z" fill="currentColor"/></svg>
              {{ playName }}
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
.nge-tk { position: fixed; inset: 0; z-index: 2147482500; display: flex; align-items: flex-start; justify-content: center; padding: 24px 16px; box-sizing: border-box;
  background: radial-gradient(ellipse at 50% 40%, rgba(10, 24, 54, 0.88), rgba(2, 5, 14, 0.96)); backdrop-filter: blur(6px); overflow-y: auto; }
.nge-tk-inner { margin: auto 0; width: min(1100px, 100%); display: flex; flex-direction: column; align-items: center; gap: 18px; }
.nge-tk-picture { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: pointer; line-height: 0;
  filter: drop-shadow(0 0 40px rgba(74, 158, 255, 0.35)); transition: transform 0.25s ease, filter 0.25s ease; }
.nge-tk-picture:hover { transform: scale(1.01); filter: drop-shadow(0 0 56px rgba(110, 200, 255, 0.55)); }
.nge-tk-picture img { width: 100%; max-height: min(62vh, calc(100vh - 340px)); min-height: 160px; object-fit: contain; }
.nge-tk-text { width: min(860px, 100%); text-align: center; color: #cfe4fa; }
.nge-tk-title { margin: 0 0 10px; font: 700 26px/1.25 'Orbitron', Inter, sans-serif; letter-spacing: 0.03em; color: #fff; text-shadow: 0 0 16px rgba(126, 210, 255, 0.5); }
.nge-tk-p { margin: 0 0 8px; font: 400 16px/1.55 Inter, system-ui, sans-serif; }
.nge-tk-p :deep(.nge-tk-link) { color: #8fd6ff; text-decoration: underline; text-underline-offset: 3px; }
.nge-tk-p :deep(.nge-tk-link:hover) { color: #fff; }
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
/* Rogue Nuclei's button: frosted ice, a gleam across it, a slow glow (Ames 2026-12-18: "can you make the button styled cool"). */
.nge-tk-play--rogue { position: relative; overflow: hidden; gap: 12px; padding: 17px 34px; border: 0; border-radius: 0;
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  background:
    radial-gradient(circle at 9% 28%, rgba(255, 255, 255, 0.95) 0 1.6px, transparent 2.2px) 0 0 / 150px 54px,
    radial-gradient(circle at 34% 78%, rgba(255, 255, 255, 0.7) 0 1px, transparent 1.6px) 0 0 / 150px 54px,
    radial-gradient(circle at 57% 18%, rgba(255, 255, 255, 0.85) 0 1.3px, transparent 1.9px) 0 0 / 150px 54px,
    radial-gradient(circle at 81% 64%, rgba(255, 255, 255, 0.6) 0 2px, transparent 2.8px) 0 0 / 150px 54px,
    radial-gradient(circle at 93% 12%, rgba(255, 255, 255, 0.8) 0 0.9px, transparent 1.5px) 0 0 / 150px 54px,
    linear-gradient(100deg, #f2fbff 0%, #a9e6ff 38%, #5fb8ff 72%, #3d86f5 100%);
  color: #061430; font: 700 17px/1 'Orbitron', Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase;
  box-shadow: none; filter: drop-shadow(0 0 14px rgba(126, 210, 255, 0.75)) drop-shadow(0 6px 22px rgba(74, 158, 255, 0.45));
  animation: nge-tk-icepulse 2.6s ease-in-out infinite; }
.nge-tk-play--rogue::before { content: ''; position: absolute; inset: 2px; pointer-events: none;
  clip-path: polygon(13px 0, 100% 0, 100% calc(100% - 13px), calc(100% - 13px) 100%, 0 100%, 0 13px);
  box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.85), inset 0 -10px 18px rgba(30, 90, 200, 0.25); }
.nge-tk-play--rogue::after { content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(110deg, transparent 35%, rgba(255, 255, 255, 0.85) 50%, transparent 65%); background-size: 250% 100%;
  animation: nge-tk-gleam 3.2s ease-in-out infinite; }
.nge-tk-play--rogue > * { position: relative; z-index: 1; }
.nge-tk-play--rogue:hover:not(:disabled) { transform: translateY(-2px) scale(1.02); }
.nge-tk-flakeicon { animation: nge-tk-spin 9s linear infinite; }
@keyframes nge-tk-spin { to { transform: rotate(360deg); } }
@keyframes nge-tk-icepulse { 50% { filter: drop-shadow(0 0 24px rgba(160, 225, 255, 0.95)) drop-shadow(0 6px 28px rgba(74, 158, 255, 0.6)); } }
@media (prefers-reduced-motion: reduce) { .nge-tk-play--rogue, .nge-tk-play--rogue::after, .nge-tk-flakeicon { animation: none; } }
/* Glia Stage 2: the picture's box hugs the image, so the particle trace runs its real edge. */
.nge-tk-picture--glia { position: relative; width: auto; max-width: 100%; border-radius: 6px; }
.nge-tk-picture--glia img { width: auto; max-width: 100%; border-radius: 6px; }
/* Cilia Quest 2's button, in the Achievement's colors: blue into violet, a gold
   edge and a gleam (Ames 2026-12-18: "make the button cooler"). */
.nge-tk-picture--award img { max-height: min(46vh, calc(100vh - 400px)); }
.nge-tk-stage { display: contents; }
.nge-tk-stage--roll + .nge-tk-text .nge-tk-p { text-wrap: balance; }
/* The Pioneer Roll Call: names rise on both sides of the Achievement and fade at the ends. */
.nge-tk-stage--roll { display: grid; width: 100%; grid-template-columns: 1fr auto 1fr; column-gap: 20px; row-gap: 8px; }
.nge-tk-stage--roll .nge-tk-picture { width: auto; }
.nge-tk-stage--roll .nge-tk-picture img { width: auto; max-width: 100%; max-height: min(44vh, calc(100vh - 430px)); }
.nge-tk-rollname { grid-column: 1 / -1; text-align: center; font: 700 15px/1.3 'Orbitron', Inter, sans-serif; letter-spacing: 0.2em; text-transform: uppercase; color: #ffd35a; text-shadow: 0 0 14px rgba(255, 211, 90, 0.5); }
.nge-tk-roll { position: relative; overflow: hidden; min-width: 0;
  -webkit-mask-image: linear-gradient(180deg, transparent, #000 24%, #000 76%, transparent); mask-image: linear-gradient(180deg, transparent, #000 24%, #000 76%, transparent); }
.nge-tk-roll-track { position: absolute; inset: 0 0 auto; animation: nge-tk-credits 20s linear infinite; }
.nge-tk-roll ul { list-style: none; margin: 0; padding: 0; }
.nge-tk-roll li { height: 54px; display: flex; align-items: center; justify-content: center; text-align: center; font: 600 20px/1.2 Inter, system-ui, sans-serif; color: #fff;
  text-shadow: 0 0 14px rgba(110, 170, 255, 0.95), 0 0 30px rgba(170, 90, 255, 0.6); overflow-wrap: anywhere; }
.nge-tk-roll--strip { display: none; }
@keyframes nge-tk-credits { to { transform: translateY(-25%); } }
@media (max-width: 800px) {
  .nge-tk-stage--roll { grid-template-columns: 100%; justify-items: center; }
  .nge-tk-roll--side { display: none; }
  .nge-tk-roll--strip { display: block; width: 100%; height: 96px; }
  .nge-tk-roll--strip li { height: 32px; font-size: 17px; }
  .nge-tk-stage--roll .nge-tk-picture img { max-height: min(36vh, calc(100vh - 520px)); }
}
/* With motion reduced the names stand still, all of them readable. */
@media (prefers-reduced-motion: reduce) {
  .nge-tk-stage--roll { grid-template-columns: 100%; justify-items: center; }
  .nge-tk-roll--side { display: none; }
  .nge-tk-roll--strip { display: block; width: min(760px, 100%); height: auto; -webkit-mask-image: none; mask-image: none; }
  .nge-tk-roll-track { position: static; animation: none; }
  .nge-tk-roll ul[aria-hidden] { display: none; }
  .nge-tk-roll ul { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px 18px; }
  .nge-tk-roll li, .nge-tk-roll--strip li { height: auto; font-size: 15px; }
  .nge-tk-stage--roll .nge-tk-picture img { max-height: min(36vh, calc(100vh - 520px)); }
}
.nge-tk-play--cilia { position: relative; overflow: hidden; gap: 14px; padding: 15px 30px; border: 0; border-radius: 0;
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  background: linear-gradient(100deg, #ffe9a0, #ffb92e 50%, #ffe9a0); color: #fff; font: 700 17px/1 'Orbitron', Inter, sans-serif; letter-spacing: 0.1em; text-transform: uppercase;
  text-shadow: 0 1px 3px rgba(5, 12, 50, 0.6); box-shadow: none; filter: drop-shadow(0 0 14px rgba(90, 130, 255, 0.8)) drop-shadow(0 6px 24px rgba(170, 60, 230, 0.5));
  animation: nge-tk-ciliapulse 2.6s ease-in-out infinite; }
.nge-tk-play--cilia::before { content: ''; position: absolute; inset: 2px; pointer-events: none;
  clip-path: polygon(13px 0, 100% 0, 100% calc(100% - 13px), calc(100% - 13px) 100%, 0 100%, 0 13px);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.2), transparent 45%), linear-gradient(100deg, #0a62c9 0%, #3f46df 52%, #a022cf 100%); }
.nge-tk-play--cilia::after { content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(110deg, transparent 38%, rgba(160, 240, 255, 0.55) 50%, transparent 62%); background-size: 250% 100%;
  animation: nge-tk-gleam 3.2s ease-in-out infinite; }
.nge-tk-play--cilia > * { position: relative; z-index: 1; }
.nge-tk-play--cilia:hover:not(:disabled) { transform: translateY(-2px) scale(1.03); }
.nge-tk-play--cilia:focus-visible::before { inset: 4px; }
@keyframes nge-tk-ciliapulse { 50% { filter: drop-shadow(0 0 24px rgba(110, 170, 255, 0.95)) drop-shadow(0 6px 30px rgba(200, 80, 250, 0.7)); } }
@media (max-width: 600px) { .nge-tk-play--cilia { font-size: 14px; padding: 13px 20px; gap: 10px; } }
@media (prefers-reduced-motion: reduce) { .nge-tk-play--cilia, .nge-tk-play--cilia::after { animation: none; } }
/* Rogue Nuclei: snow falls behind the picture and words, never in the way of a click. */
.nge-tk-snow { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 0; }
.nge-tk-inner { position: relative; z-index: 1; }
.nge-tk-flake { position: absolute; top: -10px; border-radius: 50%; background: #fff; box-shadow: 0 0 8px 1px rgba(220, 238, 255, 0.7);
  animation-name: nge-tk-fall, nge-tk-sway; animation-timing-function: linear, ease-in-out; animation-iteration-count: infinite, infinite; animation-direction: normal, alternate; }
@keyframes nge-tk-fall { to { top: calc(100% + 10px); } }
@keyframes nge-tk-sway { from { margin-left: -18px; } to { margin-left: 18px; } }
@media (prefers-reduced-motion: reduce) { .nge-tk-snow { display: none; } }
@media (prefers-reduced-motion: reduce) { .nge-tk-race::after, .nge-tk-race-live, .nge-tk-cape { animation: none; } }
</style>
