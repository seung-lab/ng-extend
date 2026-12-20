<script setup lang="ts">
/**
 * Staging test (test sites only, never the live site): pretend to be a brand
 * new player and step through time, to see which top bar icons arrive when
 * (util/toolbar_staging.ts). The pretend player lives only in this browser;
 * nothing is saved to the account. Real tutorial steps reveal icons for the
 * pretend player too, so a tutorial can be played as a newcomer would.
 */
import { computed, nextTick, ref } from 'vue';
import { STAGE_MOMENTS, NEVER_AUTO, ALL_AUTO, simulating, simState, simHistory, setSimulating, resetSim, runMoment, simBack,
  simSnapshot, simRestore, announcement, checkTutorialWiring } from '../util/toolbar_staging';
import { getToolbarIconDef, DEFAULT_TOOLBAR_ORDER, resolveToolbarOrder } from '../data/toolbar-icons';
import { useUserPreferencesStore } from '../store';
import { useTutorialStore } from '../store-pyr';
import { IS_LIVE_SITE } from '../util/toolbar_staging';
import { FLIGHT_SVG } from '../data/toolbar-icons';
import { flyNurroAcross } from '../util/nurro_fly';
import RACE_IMAGE from '../../static/race/race-the-lab.jpg';
import nurroFlyingArt from '../../static/nurro/nurro-super-v2.png';
import { playIntro, jumpToIntroChoice, replayMicronsJump } from '../util/intro_tour';
import { playSignalController } from '../util/signal_controller';

/** The new player intro's Starship, launched by hand (Ames 2026-11-07: "give
 *  me a rocket ship icon"), for testing on a phone where there is no palette. */
function launchShip() {
  playIntro();
}
/** The Signal Controller mini game (2026-11-08), same reason. */
function launchSignal() {
  playSignalController();
}
const SIGNAL_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
/** Nurro's fly-by, by hand (Ames 2026-11-20: "hit me with a nurro icon"). */
function flyNurro() { void flyNurroAcross(); }
function openRace() { document.dispatchEvent(new Event('nge:open-race-the-lab')); }
/** The confetti everyone sees when a race cell is completed, on this page only. */
/** The fireworks when all 18 race cells are done, on this page only. */
function raceWon() { document.dispatchEvent(new Event('nge:race-won-test')); }
function raceCheer() { document.dispatchEvent(new CustomEvent('nge:race-cell-done', { detail: { name: 'Nseraf', n: 2 } })); }
/** The Race the Lab notification, as it will open full screen (Ames 2026-11-30). */
function raceNotif() {
  document.dispatchEvent(new CustomEvent('nge:play-takeover', { detail: { notif: { id: -1, title: 'Race the Lab is on!', image_url: RACE_IMAGE,
    body: "The proofreading manager is on vacation! Map as many as you can before she's back on **Wednesday at 10 am Eastern** and sends these off to the Princeton Tracers.\n\n[Race the Lab](#nge-race-the-lab)" } } }));
}
/** The Cilia Quest 1 retired announcement, as it will open full screen (Ames 2026-12-18). Its art comes from this build. */
function ciliaNotif() {
  document.dispatchEvent(new CustomEvent('nge:play-takeover', { detail: { notif: { id: -1, title: 'Cilia Quest 1 is retired. Thank you!', image_url: ciliaPioneerArt,
    body: 'Together, players checked **3,192 cells** for cilia. That is a huge help to the lab. Everyone who took part earns the **Cilia Pioneer** Achievement.\n\n**Now we need your help on Cilia Quest 2.** A model has marked the centrioles in each cell. Check them, then trace the cilium.\n\nPioneer Roll Call: Amy R. Sterling, Andrearwen, AzureJay, Celia D, Giedrius Trakimas, Iliyan Georgiev, Jingkai_Li, Kim Fenley, Krzysztof Kruk, Nseraf, st0ck53y, synapse123, tiikerikani, toknow, wolfryder101, 양동호\n\n[Play Cilia Quest 2](#nge-play=cilia-quest-2)' } } }));
}
import ciliaPioneerArt from '../../static/images/champions/cilia-quest-1.png';
import { steps as advancedSteps } from '../tutorial-2';
import { steps as mergeSteps } from '../tutorial-3';
import { steps as cutSteps } from '../tutorial-cut';
import { steps as sandboxSteps } from '../merger-sandbox';
import { extensionSteps } from '../extension-sandbox';
import { steps as testSteps } from '../proofreading-test';

const OPEN_KEY = 'nge-staging-panel-open';
// EyeWire Radio from here, for a phone, where its own control is hidden
const musicOn = ref(false);
window.addEventListener('nge-radio-state', (e: Event) => { musicOn.value = !!(e as CustomEvent).detail; });
function toggleMusic() { window.dispatchEvent(new Event('nge-radio-toggle')); }
let wasOpen = true;
try { wasOpen = localStorage.getItem(OPEN_KEY) !== '0'; } catch { /* no storage */ }
const open = ref(wasOpen);
function setOpen(v: boolean) {
  open.value = v;
  try { localStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch { /* no storage */ }
}

const moments = STAGE_MOMENTS.filter(m => m.key !== 'start');
const isDone = (key: string) => {
  const m = STAGE_MOMENTS.find(x => x.key === key)!;
  return simState.done.includes(key) || m.icons.every(id => simState.revealed.includes(id));
};
const nextMoment = computed(() => moments.find(m => !isDone(m.key)) || null);
// Every icon the default top bar holds (screenshot is added after batch).
const ALL = [...DEFAULT_TOOLBAR_ORDER.slice(0, DEFAULT_TOOLBAR_ORDER.indexOf('batch') + 1), 'screenshot', ...DEFAULT_TOOLBAR_ORDER.slice(DEFAULT_TOOLBAR_ORDER.indexOf('batch') + 1)];
const waiting = computed(() => ALL.filter(id => !simState.revealed.includes(id) && !NEVER_AUTO.includes(id)));
const def = (id: string) => getToolbarIconDef(id);
const nameOf = (id: string) => (def(id)?.label || id).split(' (')[0].split(':')[0];

// Each row shows only the icons it is the first to bring; the return days
// fill in whatever was skipped, so they mostly repeat rows above.
const newIcons: Record<string, string[]> = {};
{
  const seen = new Set(['notif']);
  for (const m of moments) {
    const icons = m.icons;
    newIcons[m.key] = icons.filter(id => !seen.has(id));
    icons.forEach(id => seen.add(id));
  }
}
const FILLS_IN = ['day2', 'day3', 'production'];

// ── The check: is staging still wired, and does the top bar follow it? ──
const STEPS: Record<number, any[]> = { 2: advancedSteps, 3: mergeSteps, 5: cutSteps, 9: sandboxSteps, 11: testSteps, 13: extensionSteps };
const checking = ref(false);
const results = ref<{ ok: boolean; text: string }[]>([]);
const problems = computed(() => results.value.filter(r => !r.ok).length);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

async function runCheck() {
  if (checking.value) return;
  checking.value = true;
  const out: { ok: boolean; text: string }[] = [];
  const snap = simSnapshot();
  try {
    // 1. Every tutorial step that should bring an icon still does.
    for (const r of checkTutorialWiring(n => STEPS[n])) {
      out.push(r.step
        ? { ok: true, text: `${r.name}, step ${r.step} brings ${nameOf(r.icon)}` }
        : { ok: false, text: `${r.name}: no step brings ${nameOf(r.icon)} any more` });
    }
    // 2. Walk every moment and read the real top bar after each.
    const bar = () => new Set([...document.querySelectorAll<HTMLElement>('#extensionBar .nge-toolbar-icons [data-icon-id]')].map(b => b.dataset.iconId!));
    if (!document.querySelector('#extensionBar .nge-toolbar-icons')) {
      out.push({ ok: false, text: 'The top bar is not showing (sign in first), so it could not be read' });
    } else {
      const p = useUserPreferencesStore().prefs;
      const kept = resolveToolbarOrder(p.toolbarIcons, p.toolbarIconsInjected); // icons you have not turned off
      const expected = new Set(['notif']);
      const look = async (label: string, card?: string) => {
        await nextTick(); await wait(120);
        const shown = bar();
        const missing = [...expected].filter(id => kept.includes(id) && !shown.has(id));
        const early = [...shown].filter(id => !expected.has(id));
        const bad: string[] = [];
        if (missing.length) bad.push('missing ' + missing.map(nameOf).join(', '));
        if (early.length) bad.push('too early ' + early.map(nameOf).join(', '));
        if (card !== undefined && announcement.value?.text !== card) bad.push("Nurro's card did not show");
        out.push(bad.length ? { ok: false, text: `${label}: ${bad.join('; ')}` } : { ok: true, text: `${label}: top bar right` + (card ? ', Nurro spoke' : '') });
        announcement.value = null;
      };
      resetSim();
      await look('First visit');
      for (const m of moments) {
        const icons = m.key === 'production' ? ALL_AUTO : m.icons;
        const fresh = icons.filter(id => !expected.has(id));
        runMoment(m.key);
        icons.forEach(id => expected.add(id));
        await look(m.label, m.nurro && fresh.length ? m.nurro : undefined);
      }
      // 3. Back undoes the last moment.
      simBack();
      await look('Back after production access');
    }
  } catch (e: any) {
    out.push({ ok: false, text: 'The check stopped: ' + (e?.message || e) });
  } finally {
    simRestore(snap);
    results.value = out;
    checking.value = false;
  }
}

function step(key: string) { runMoment(key); }
function stepNext() { if (nextMoment.value) runMoment(nextMoment.value.key); }
function startOver() { resetSim(); }
const lastStep = computed(() => simHistory.length ? simHistory[simHistory.length - 1].label : '');
function back() { simBack(); }
function toggleSim(e: Event) { setSimulating((e.target as HTMLInputElement).checked); }

// ── Reset my tutorials (Ames 2026-10-21): the one thing here that changes the
// account. Every tutorial back to unstarted, Get Started opens at its first
// box, and each tutorial Achievement celebrates again when earned (an
// Achievement already held stays held). This browser's copy and the account's
// are both set: the app keeps whichever is further along, so one alone would
// come back. Also starts the pretend new player from the first visit.
const resetAsk = ref(false);
const resetDone = ref(false);
function resetTutorials() {
  if (!resetAsk.value) { resetAsk.value = true; setTimeout(() => { resetAsk.value = false; }, 6000); return; }
  resetAsk.value = false;
  const t: any = useTutorialStore();
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) if (`tutorialStep${n}` in t) t[`tutorialStep${n}`] = -1;
  try {
    for (const k of ['nge-badge-citizen-scientist', 'nge-badge-advanced-operator', 'nge-badge-mini-michelangelo', 'nge-badge-safety-scissors']) localStorage.removeItem(k);
  } catch { /* no storage */ }
  resetSim();
  setSimulating(true);
  t.activeTutorial = 1;
  t.tutorialStep1 = -1;
  setTimeout(() => { t.setTutorialStep(0); }, 60);
  resetDone.value = true;
  setTimeout(() => { resetDone.value = false; }, 8000);
}
</script>

<template>
  <div v-if="!open" class="ng-extend nge-stt-dock">
    <button class="nge-stt-tab" @click="setOpen(true)" title="Intro test: see the new player intro">
      Intro test<span v-if="simulating" class="nge-stt-dot" aria-label="pretend new player is on"></span>
    </button>
    <button class="nge-stt-tab nge-stt-rocket" @click="launchShip" title="Play the new player intro" aria-label="Fly the Axon Runner" v-html="FLIGHT_SVG"></button>
    <button class="nge-stt-tab nge-stt-rocket" @click="launchSignal" title="Play Mind Control" aria-label="Play Mind Control" v-html="SIGNAL_SVG"></button>
    <button class="nge-stt-tab nge-stt-nurro" @click="flyNurro" title="Nurro flies across the page" aria-label="Fly Nurro across"><img :src="nurroFlyingArt" alt="" /></button>
  </div>
  <aside v-else class="ng-extend nge-stt" aria-label="Intro test">
    <header class="nge-stt-head">
      <span class="nge-stt-title">Intro test</span>
      <button class="nge-stt-x" @click="setOpen(false)" title="Fold away" aria-label="Fold away">×</button>
    </header>
    <p class="nge-stt-note">{{ IS_LIVE_SITE ? 'Admins only.' : 'Test site only.' }} The new player intro, as it is built. Pretend to be a brand new player and it plays when the page opens; the rocket flies it again any time. Nothing here is saved to your account, except Reset my tutorials.</p>
    <button class="nge-hud-btn nge-hud-btn--go nge-stt-launch" @click="launchShip"><span class="nge-stt-rocket-ic" v-html="FLIGHT_SVG"></span> Play the intro</button>
    <button class="nge-hud-btn nge-hud-btn--go nge-stt-launch" @click="launchSignal"><span class="nge-stt-rocket-ic" v-html="SIGNAL_SVG"></span> Play Mind Control</button>
    <button class="nge-hud-btn nge-stt-launch" @click="flyNurro"><img class="nge-stt-nurro-ic" :src="nurroFlyingArt" alt="" /> Fly Nurro across</button>
    <button class="nge-hud-btn nge-stt-launch" @click="openRace">Race the Lab</button>
    <button class="nge-hud-btn nge-stt-launch" @click="raceNotif">Race the Lab notification</button>
    <button class="nge-hud-btn nge-stt-launch" @click="ciliaNotif">Cilia Quest 1 retired</button>
    <button class="nge-hud-btn nge-stt-launch" @click="raceCheer">Race the Lab cheer</button>
    <button class="nge-hud-btn nge-stt-launch" @click="raceWon">Race the Lab fireworks</button>
    <button class="nge-hud-btn nge-stt-launch" @click="jumpToIntroChoice">Jump to Choose your next adventure</button>
    <button class="nge-hud-btn nge-stt-launch" @click="replayMicronsJump">Replay the warp to MICrONS</button>
    <button class="nge-hud-btn nge-stt-launch" @click="toggleMusic">{{ musicOn ? 'Turn the music off' : 'Turn the music on' }}</button>
    <label class="nge-stt-switch">
      <input id="nge-stt-sim" type="checkbox" :checked="simulating" @change="toggleSim" />
      <span>Pretend I am a new player</span>
    </label>

    <button id="nge-stt-reset-tut" class="nge-hud-btn nge-hud-btn--quiet nge-stt-reset" @click="resetTutorials">{{ resetAsk ? 'Click again to reset every tutorial' : 'Reset my tutorials' }}</button>
    <p v-if="resetDone" class="nge-stt-note nge-stt-reset-done">Tutorials reset. Get Started is open, and you are a brand new player again.</p>

    <!-- The top bar staging steps that lived here are shipped (Ames
         2026-11-07: "I've already deployed the buttons"); this panel now
         tests the new player intro. -->
  </aside>
</template>

<style scoped>
.nge-stt-dock { position: fixed; left: 12px; bottom: 56px; z-index: 140; display: flex; gap: 8px; }
.nge-stt-tab {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 7px 12px; border-radius: 8px;
  border: 1px solid rgba(74, 150, 224, 0.45);
  background: rgba(8, 13, 24, 0.94); color: #cfe6ff;
  font: 600 12px 'Roboto', 'Inter', sans-serif; letter-spacing: 0.04em; cursor: pointer;
}
.nge-stt-tab:focus-visible, .nge-stt-x:focus-visible, .nge-stt-step:focus-visible { outline: 2px solid #7ecaff; outline-offset: 2px; }
.nge-stt-rocket { padding: 7px 10px; font-size: 16px; }
.nge-stt-nurro { padding: 3px 6px; line-height: 0; }
.nge-stt-nurro img { width: 26px; height: 26px; object-fit: contain; }
.nge-stt-nurro-ic { width: 18px; height: 18px; object-fit: contain; vertical-align: middle; margin-right: 4px; }
.nge-stt-rocket :deep(svg), .nge-stt-rocket-ic :deep(svg) { color: #7ecaff !important; }
.nge-stt-launch { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; }
.nge-stt-dot { width: 8px; height: 8px; border-radius: 50%; background: #7cffb2; }
.nge-stt {
  position: fixed; left: 12px; top: 58px; z-index: 140;
  width: 300px; max-width: calc(100vw - 24px); max-height: calc(100vh - 120px); overflow-y: auto;
  display: flex; flex-direction: column; gap: 10px;
  padding: 12px 14px 14px; border-radius: 10px;
  border: 1px solid rgba(74, 150, 224, 0.4);
  background: rgba(8, 13, 24, 0.96);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
  color: rgba(226, 238, 251, 0.92);
  font: 13px/1.45 'Roboto', 'Inter', sans-serif;
}
.nge-stt-head { display: flex; align-items: center; justify-content: space-between; }
.nge-stt-title { font-family: 'Orbitron', 'Inter', sans-serif; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: #7ecaff; }
.nge-stt-x { background: none; border: 0; color: #9fb4d0; font-size: 20px; line-height: 1; cursor: pointer; padding: 0 4px; }
.nge-stt-note { margin: 0; color: #9fb4d0; font-size: 12px; }
.nge-stt-switch { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; }
.nge-stt-switch input { width: 16px; height: 16px; accent-color: #4a9eff; }
.nge-stt-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.nge-stt-actions .nge-hud-btn { white-space: normal; text-align: left; }
.nge-stt-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.nge-stt-row {
  display: grid; grid-template-columns: 16px 1fr auto auto; align-items: center; gap: 8px;
  padding: 5px 6px; border-radius: 6px;
}
.nge-stt-row:hover { background: rgba(126, 224, 255, 0.05); }
.nge-stt-row--done .nge-stt-label { color: #8aa0bd; }
.nge-stt-mark { color: #7cffb2; font-weight: 700; }
.nge-stt-label { min-width: 0; }
.nge-stt-icons { display: inline-flex; flex-wrap: wrap; gap: 4px; font-size: 15px; }
.nge-stt-ic { display: inline-flex; width: 18px; height: 18px; align-items: center; justify-content: center; }
.nge-stt-step {
  border: 1px solid rgba(74, 150, 224, 0.5); background: rgba(74, 158, 255, 0.12);
  color: #cfe6ff; border-radius: 5px; padding: 2px 8px; font-size: 12px; cursor: pointer;
}
.nge-stt-step:hover { background: rgba(74, 158, 255, 0.25); }
.nge-stt-sub { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #9fb4d0; margin-top: 4px; }
.nge-stt-waiting { gap: 6px; font-size: 17px; }
.nge-stt-waiting .nge-stt-ic { width: 22px; height: 22px; }
.nge-stt-none { font-size: 12px; color: #9fb4d0; }
.nge-stt-fill { display: block; font-size: 11px; color: #9fb4d0; }
.nge-stt-reset { align-self: flex-start; }
.nge-stt-reset-done { color: #7cffb2; }
.nge-stt-results { border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; }
.nge-stt-results--ok { border: 1px solid rgba(124, 255, 178, 0.5); background: rgba(124, 255, 178, 0.06); }
.nge-stt-results--bad { border: 1px solid rgba(255, 120, 120, 0.6); background: rgba(255, 120, 120, 0.08); }
.nge-stt-verdict { font-weight: 700; }
.nge-stt-results ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; font-size: 12px; max-height: 260px; overflow-y: auto; }
.nge-stt-results li { display: grid; grid-template-columns: 16px 1fr; gap: 6px; }
.nge-stt-fail { color: #ffb4b4; }
.nge-stt-fail .nge-stt-mark { color: #ff7878; }
.nge-stt-results .nge-stt-step { align-self: flex-start; }
</style>
