<script setup lang="ts">
/**
 * The Race the Lab Awards (Ames 2026-12-02: "at the end of the event at 10 am
 * have Nurro do an awards ceremony to congratulate the players and award the
 * badges"). Nurro hosts, in four beats:
 *
 *   1 Nurro flies in and welcomes everyone
 *   2 the score counts up: Citizen science wins! (Pyr beat the lab! at 18)
 *   3 every racer and their cells, one at a time (Ames: "We don't have a top
 *     racer badge so how about just list each participant and how many cells
 *     they did?")
 *   4 the Race the Lab Achievement, and Visit the Science Fair
 *
 * It plays for every open Pyr at 10 am Eastern, when the race ends, and once
 * on the next visit for three days after. The Achievement itself is given at
 * the same moment by the database (supabase-race-the-lab-achievement.sql),
 * whose popup waits its turn behind this. A test site plays it with
 * ?raceawards.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { supabase } from '../supabase';
import { takeTurn } from '../util/popup_queue';
import { isCalm } from '../util/calm';
import { ON_TEST_SITE } from '../hunt';
import { RACE_ENDS, RACE_NAME, RACE_DATASET, RACE_CELLS } from '../data/race-the-lab';
import ConfettiCelebration from 'components/ConfettiCelebration.vue';
import nurroFly from '../../static/nurro/nurro-super-v2.png';
import nurroTrophy from '../../static/nurro/nurro-trophy-web.png';
import achievementArt from '../../static/images/champions/race-the-lab.png';

const SEEN = 'nge-race-awards-v1';
const DAYS = 3;
const asked = ON_TEST_SITE && /[?&]raceawards\b/.test(location.search);

interface Tier { cells: number; names: string[]; title: string; medal: string }
const open = ref(false);
const beat = ref(0);
const done = ref(0);
const shown = ref(0);          // the score as it counts up
const tiers = ref<Tier[]>([]);
const tiersIn = ref(0);        // how many tiers are on the podium so far
const said = ref('');           // Nurro's line, typed out
const racers = computed(() => tiers.value.reduce((a, t) => a + t.names.length, 0));
const sky = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
const fx = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
let timers: number[] = [];
const later = (f: () => void, ms: number) => { timers.push(window.setTimeout(f, ms)); };

const LINES = [
  "Welcome to the Race the Lab Awards! 18 Mystery Cells, two days, and one proofreading manager on vacation. Let's see how you did!",
  '',
  'And now, the racers!',
  'Every racer earns the Race the Lab Achievement. Thank you for racing, and for science!',
];

async function results(): Promise<boolean> {
  const { data, error } = await supabase.from('proofreading_tasks').select('assigned_to,status')
    .eq('dataset', RACE_DATASET).eq('quest_category', RACE_NAME);
  if (error) return false;
  const n = new Map<string, number>();
  for (const t of (data || []) as any[]) if (t.status === 'completed' && t.assigned_to) n.set(t.assigned_to, (n.get(t.assigned_to) || 0) + 1);
  done.value = [...n.values()].reduce((a, b) => a + b, 0);
  if (!n.size) return false;
  const { data: us } = await supabase.from('users').select('id,username,display_name').in('id', [...n.keys()]);
  const name = new Map(((us || []) as any[]).map(u => [u.id, String(u.username || u.display_name || 'A player')] as [string, string]));
  tiers.value = [...n].map(([id, c]) => ({ cells: c, names: [name.get(id) || 'A player'], title: '', medal: '' }))
    .sort((a, b) => b.cells - a.cells || a.names[0].toLowerCase().localeCompare(b.names[0].toLowerCase()));
  return true;
}

let typeTimer = 0;
function say(line: string) {
  clearInterval(typeTimer);
  said.value = '';
  if (!line) return;
  if (isCalm()) { said.value = line; return; }
  let i = 0;
  typeTimer = window.setInterval(() => { i += 2; said.value = line.slice(0, i); if (i >= line.length) clearInterval(typeTimer); }, 22);
}

function go(b: number) {
  timers.forEach(clearTimeout); timers = [];
  beat.value = b;
  say(LINES[b] ?? '');
  if (b === 1) {
    // the score counts up, then the fireworks
    shown.value = 0;
    const t0 = performance.now(), dur = 1600;
    const step = () => { const q = Math.min(1, (performance.now() - t0) / dur); shown.value = Math.round(done.value * (1 - Math.pow(1 - q, 3))); if (q < 1 && open.value) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    later(() => fireworks(), 1500);
    later(() => go(2), 6500);
  } else if (b === 2) {
    // a racer at a time, then confetti
    tiersIn.value = 0;
    const n = tiers.value.length;
    for (let k = 0; k < n; k++) later(() => { tiersIn.value = k + 1; if (k === n - 1) fx.value?.trigger('gold', 1); }, 900 + k * 550);
    later(() => go(3), 900 + n * 550 + 3500);
  } else if (b === 3) {
    fx.value?.trigger('champions', 1);
  } else if (b === 0) {
    later(() => go(1), 6000);
  }
}
const tierShown = (i: number) => i < tiersIn.value;

function fireworks() {
  if (isCalm()) return;
  const W = window.innerWidth, H = window.innerHeight;
  const at = (x: number, y: number, ms: number) => ({ x: W * x, y: H * y, at: ms });
  sky.value?.fireworks('champions', [at(0.18, 0.25, 0), at(0.82, 0.22, 350), at(0.3, 0.14, 900), at(0.7, 0.12, 1200)]);
  sky.value?.fireworks('gold', [at(0.12, 0.4, 1900), at(0.88, 0.38, 2100), at(0.5, 0.1, 2600)]);
}

async function play(test = false) {
  if (open.value) return;
  if (!(await results())) return;
  if (!(await takeTurn('race-awards', () => open.value, { priority: 5, maxWaitMs: 20 * 60_000 }))) return;
  if (!test) { try { localStorage.setItem(SEEN, '1'); } catch { /* shows again */ } }
  open.value = true;
  go(0);
}
function close() { timers.forEach(clearTimeout); timers = []; clearInterval(typeTimer); open.value = false; }
function toFair() { close(); document.dispatchEvent(new Event('nge:open-science-fair')); }
function next() { if (beat.value < 3) go(beat.value + 1); }
function onKey(e: KeyboardEvent) { if (open.value && e.key === 'Escape') close(); }

onMounted(() => {
  window.addEventListener('keydown', onKey);
  document.addEventListener('nge:race-awards-test', () => void play(true));
  let seen = false;
  try { seen = localStorage.getItem(SEEN) === '1'; } catch { /* */ }
  if (asked) { later(() => void play(true), 7000); return; }
  if (seen) return;
  const now = Date.now();
  if (now >= RACE_ENDS && now < RACE_ENDS + DAYS * 86_400_000) later(() => void play(), 8000);
  // open at 10 am: it starts as the race ends (a few seconds after, so the
  // last completions are in)
  else if (now < RACE_ENDS && RACE_ENDS - now < 2 * 86_400_000) later(() => void play(), RACE_ENDS - now + 5000);
});
onUnmounted(() => { window.removeEventListener('keydown', onKey); close(); });
</script>

<template>
  <ConfettiCelebration ref="sky" behind />
  <ConfettiCelebration ref="fx" />
  <Teleport to="body">
    <Transition name="nge-aw">
      <div v-if="open" class="ng-extend nge-aw-screen" @click.self="next">
        <section class="nge-aw" role="dialog" aria-label="The Race the Lab Awards" @click="next">
          <span class="nge-aw-lights" aria-hidden="true"></span>
          <button class="nge-aw-x" type="button" aria-label="Close" @click.stop="close">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
          <div class="nge-aw-kicker"><span class="nge-aw-flag" aria-hidden="true"></span>The Race the Lab Awards</div>

          <!-- Nurro hosts: on the stage, saying his lines -->
          <div class="nge-aw-host">
            <img class="nge-aw-nurro" :class="{ 'is-trophy': beat >= 2 }" :src="beat >= 2 ? nurroTrophy : nurroFly" alt="Nurro" />
            <p class="nge-aw-say" :class="{ 'is-empty': !said }" aria-live="polite">{{ said }}</p>
          </div>

          <!-- 2: the score -->
          <div v-if="beat === 1" class="nge-aw-score">
            <div class="nge-aw-num"><b>{{ shown }}</b><span>/{{ RACE_CELLS.length }}</span></div>
            <div class="nge-aw-win">{{ done >= RACE_CELLS.length ? 'Pyr beat the lab!' : 'Citizen science wins!' }}</div>
            <div class="nge-aw-sub">Mystery Cells completed in Pyr by {{ racers }} {{ racers === 1 ? 'racer' : 'racers' }} before the lab got back</div>
          </div>

          <!-- 3: every racer and their cells -->
          <ol v-if="beat === 2" class="nge-aw-racers">
            <li v-for="(t, i) in tiers" :key="t.names[0]" class="nge-aw-racer" :class="{ 'is-in': tierShown(i) }">
              <span class="nge-aw-name">{{ t.names[0] }}</span>
              <span class="nge-aw-cells"><b>{{ t.cells }}</b> {{ t.cells === 1 ? 'cell' : 'cells' }}</span>
            </li>
          </ol>

          <!-- 4: the Achievement -->
          <div v-if="beat === 3" class="nge-aw-ach">
            <img class="nge-aw-art" :src="achievementArt" alt="The Race the Lab Achievement" />
            <div class="nge-aw-achname">Race the Lab</div>
            <div class="nge-aw-achtext">You completed a Mystery Cell before the Princeton Tracers got to it. You beat the lab!</div>
            <div class="nge-aw-btns">
              <button class="nge-aw-go" type="button" @click.stop="toFair">Visit the Science Fair ➜</button>
              <button class="nge-aw-quiet" type="button" @click.stop="close">Close</button>
            </div>
          </div>

          <div class="nge-aw-dots" aria-hidden="true"><i v-for="k in 4" :key="k" :class="{ on: beat === k - 1 }"></i></div>
          <button v-if="beat < 3" class="nge-aw-next" type="button" @click.stop="next">Next ➜</button>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style>
.nge-aw-screen { position: fixed; inset: 0; z-index: 10640; display: flex; align-items: center; justify-content: center; padding: 16px; box-sizing: border-box;
  background: radial-gradient(ellipse at 50% 30%, rgba(60, 50, 130, 0.45), rgba(4, 8, 20, 0.78)); backdrop-filter: blur(3px); }
.nge-aw { position: relative; box-sizing: border-box; width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow-y: auto; padding: 26px 30px 22px; border-radius: 20px; isolation: isolate; cursor: pointer;
  font-family: Roboto, Inter, sans-serif; color: #e9f2ff; text-align: center;
  background: linear-gradient(165deg, rgba(30, 40, 92, 0.97), rgba(12, 16, 44, 0.98) 55%, rgba(40, 22, 70, 0.97));
  border: 1px solid rgba(255, 211, 110, 0.6); box-shadow: 0 0 0 1px rgba(127, 224, 255, 0.15) inset, 0 24px 70px rgba(0, 0, 0, 0.6), 0 0 60px rgba(255, 211, 110, 0.2); }
/* stage lights: two soft beams from the top corners */
.nge-aw-lights { position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none;
  background: conic-gradient(from 160deg at 12% -10%, transparent 0 8deg, rgba(255, 230, 160, 0.13) 14deg, transparent 22deg),
              conic-gradient(from 178deg at 88% -10%, transparent 0 8deg, rgba(160, 225, 255, 0.13) 14deg, transparent 22deg); }
.ng-extend .nge-aw-x.nge-aw-x { position: absolute; top: 12px; right: 12px; width: 32px; height: 32px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: none; color: rgba(233, 242, 255, 0.75); cursor: pointer; }
.ng-extend .nge-aw-x.nge-aw-x:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.nge-aw-kicker { display: inline-flex; align-items: center; gap: 9px; font: 700 12px/1 'Orbitron', Inter, sans-serif; letter-spacing: 0.2em; text-transform: uppercase; color: #ffd36e; text-shadow: 0 0 10px rgba(255, 211, 110, 0.6); }
.nge-aw-flag { width: 20px; height: 14px; border-radius: 2px; transform: skewX(-12deg); background: conic-gradient(#fff 25%, #1a2140 0 50%, #fff 0 75%, #1a2140 0) 0 0 / 7px 7px; }
.nge-aw-host { display: flex; align-items: center; gap: 14px; margin: 16px 0 6px; text-align: left; min-height: 104px; }
.nge-aw-nurro { flex: none; width: 104px; height: 104px; object-fit: contain; filter: drop-shadow(0 0 14px rgba(127, 224, 255, 0.6)); animation: nge-aw-flyin 0.9s cubic-bezier(.2, .9, .3, 1.2) both, nge-aw-bob 2.6s ease-in-out 0.9s infinite; }
.nge-aw-nurro.is-trophy { filter: drop-shadow(0 0 16px rgba(255, 211, 110, 0.7)); animation: nge-aw-bob 2.6s ease-in-out infinite; }
@keyframes nge-aw-flyin { from { transform: translate(-260px, -40px) rotate(-20deg) scale(0.6); opacity: 0; } }
@keyframes nge-aw-bob { 50% { transform: translateY(-6px) rotate(2deg); } }
.nge-aw-say { position: relative; flex: 1; margin: 0; padding: 12px 16px; min-height: 22px; border-radius: 14px; font-size: 15px; line-height: 1.45; color: #f4f8ff;
  background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(127, 224, 255, 0.35); }
.nge-aw-say::before { content: ''; position: absolute; left: -7px; top: 50%; width: 12px; height: 12px; transform: translateY(-50%) rotate(45deg); background: inherit; border-left: inherit; border-bottom: inherit; backdrop-filter: none; }
.nge-aw-say.is-empty { visibility: hidden; }
.nge-aw-score { margin: 12px 0 4px; animation: nge-aw-up 0.5s ease-out; }
.nge-aw-num b { font: 800 92px/1 ui-monospace, 'Cascadia Code', monospace; color: #ffd36e; text-shadow: 0 0 30px rgba(255, 211, 110, 0.7); }
.nge-aw-num span { font: 700 34px/1 ui-monospace, monospace; color: rgba(255, 227, 163, 0.7); }
.nge-aw-win { margin-top: 6px; font: 900 34px/1.1 Roboto, Inter, sans-serif; background: linear-gradient(90deg, #ffd36e, #ffb3d9 35%, #c9a6ff 60%, #7fe0ff 85%, #ffd36e); background-size: 200% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent; animation: nge-aw-shine 3s linear infinite; }
@keyframes nge-aw-shine { to { background-position: -200% 0; } }
.nge-aw-sub { margin-top: 8px; font-size: 14px; color: rgba(220, 232, 248, 0.85); }
@keyframes nge-aw-up { from { opacity: 0; transform: translateY(12px); } }
.nge-aw-racers { list-style: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 12px 0 4px; padding: 0; text-align: left; }
.nge-aw-racer { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 10px 14px; border-radius: 12px; opacity: 0; transform: translateY(12px) scale(0.96);
  transition: opacity 0.45s, transform 0.45s cubic-bezier(.2, 1.4, .4, 1); background: linear-gradient(100deg, rgba(255, 211, 110, 0.16), rgba(201, 166, 255, 0.08)); border: 1px solid rgba(255, 211, 110, 0.5); }
.nge-aw-racer.is-in { opacity: 1; transform: none; }
.nge-aw-racer .nge-aw-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; font-weight: 800; color: #fff; }
.nge-aw-cells { flex: none; font-size: 13px; color: rgba(255, 227, 163, 0.85); }
.nge-aw-cells b { font: 800 18px/1 ui-monospace, 'Cascadia Code', monospace; color: #ffd36e; }
@media (max-width: 600px) { .nge-aw-racers { grid-template-columns: 1fr; } }
.nge-aw-podium { list-style: none; display: grid; gap: 10px; margin: 12px 0 4px; padding: 0; text-align: left; }
.nge-aw-tier { display: flex; align-items: center; gap: 14px; padding: 12px 16px; border-radius: 14px; opacity: 0; transform: translateY(14px) scale(0.97); transition: opacity 0.5s, transform 0.5s cubic-bezier(.2, 1.4, .4, 1);
  background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(200, 215, 235, 0.25); }
.nge-aw-tier.is-in { opacity: 1; transform: none; }
.nge-aw-tier--0 { background: linear-gradient(100deg, rgba(255, 211, 110, 0.24), rgba(255, 160, 80, 0.08)); border-color: rgba(255, 211, 110, 0.8); box-shadow: 0 0 22px rgba(255, 211, 110, 0.25); }
.nge-aw-tier--1 { background: linear-gradient(100deg, rgba(200, 220, 240, 0.16), rgba(200, 220, 240, 0.04)); border-color: rgba(210, 225, 245, 0.6); }
.nge-aw-tier--2 { background: linear-gradient(100deg, rgba(230, 150, 90, 0.16), rgba(230, 150, 90, 0.04)); border-color: rgba(230, 160, 100, 0.55); }
.nge-aw-medal { flex: none; font-size: 34px; line-height: 1; filter: drop-shadow(0 0 8px rgba(255, 211, 110, 0.5)); }
.nge-aw-tier--0 .nge-aw-medal { font-size: 44px; }
.nge-aw-tiertext { display: grid; gap: 5px; min-width: 0; }
.nge-aw-tiertitle { font: 700 13px/1.2 'Orbitron', Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #ffe3a3; }
.nge-aw-tiertitle small { margin-left: 6px; font: 600 12px/1 Roboto, Inter, sans-serif; letter-spacing: 0; text-transform: none; color: rgba(220, 232, 248, 0.8); }
.nge-aw-names { display: flex; flex-wrap: wrap; gap: 6px 14px; }
.nge-aw-name { font-size: 16px; font-weight: 800; color: #fff; }
.nge-aw-tier--0 .nge-aw-name { font-size: 22px; color: #ffd36e; text-shadow: 0 0 12px rgba(255, 211, 110, 0.6); }
.nge-aw-ach { margin: 8px 0 2px; animation: nge-aw-up 0.5s ease-out; }
.nge-aw-art { width: 140px; height: 140px; object-fit: contain; filter: drop-shadow(0 0 22px rgba(127, 224, 255, 0.6)); animation: nge-aw-spin 1.1s cubic-bezier(.2, .9, .3, 1.1); }
@keyframes nge-aw-spin { from { transform: rotateY(540deg) scale(0.3); opacity: 0; } }
.nge-aw-achname { margin-top: 4px; font: 700 20px/1.2 'Orbitron', Inter, sans-serif; letter-spacing: 0.08em; text-transform: uppercase; color: #bff1ff; text-shadow: 0 0 12px rgba(126, 224, 255, 0.7); }
.nge-aw-achtext { margin: 6px auto 0; max-width: 420px; font-size: 14px; line-height: 1.45; color: rgba(220, 232, 248, 0.9); }
.nge-aw-btns { display: flex; justify-content: center; gap: 10px; flex-wrap: wrap; margin-top: 16px; }
.ng-extend .nge-aw-go { height: auto; padding: 10px 20px; border-radius: 99px; cursor: pointer; font: 800 14px/1.2 Roboto, Inter, sans-serif; text-transform: none; color: #1a1430; border: 0;
  background: linear-gradient(90deg, #ffd36e, #ffb86b); box-shadow: 0 0 18px rgba(255, 211, 110, 0.5); }
.ng-extend .nge-aw-go:hover { box-shadow: 0 0 26px rgba(255, 211, 110, 0.8); }
.ng-extend .nge-aw-quiet { height: auto; padding: 10px 18px; border-radius: 99px; cursor: pointer; font: 700 14px/1.2 Roboto, Inter, sans-serif; text-transform: none; color: #dfe9f6; background: transparent; border: 1px solid rgba(200, 215, 235, 0.45); }
.nge-aw-dots { display: flex; justify-content: center; gap: 6px; margin-top: 16px; }
.nge-aw-dots i { width: 7px; height: 7px; border-radius: 50%; background: rgba(200, 215, 235, 0.3); }
.nge-aw-dots i.on { background: #ffd36e; box-shadow: 0 0 8px #ffd36e; }
.ng-extend .nge-aw-next { position: absolute; right: 18px; bottom: 14px; height: auto; padding: 5px 12px; border-radius: 99px; cursor: pointer; font: 700 12px/1.2 Roboto, Inter, sans-serif; text-transform: none; color: #ffe3a3; background: rgba(255, 211, 110, 0.1); border: 1px solid rgba(255, 211, 110, 0.5); }
.nge-aw-enter-active, .nge-aw-leave-active { transition: opacity 0.3s; }
.nge-aw-enter-from, .nge-aw-leave-to { opacity: 0; }
@media (max-width: 600px) { .nge-aw { padding: 22px 18px 18px; } .nge-aw-nurro { width: 76px; height: 76px; } .nge-aw-num b { font-size: 70px; } .nge-aw-win { font-size: 26px; } }
@media (prefers-reduced-motion: reduce) { .nge-aw *, .nge-aw-nurro { animation: none !important; transition: none !important; } .nge-aw-tier { opacity: 1; transform: none; } }
</style>
