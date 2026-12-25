<script setup lang="ts">
/**
 * Presents under the tree (Ames 2026-12-24: "Absolutely!", then "make it more
 * cool sci-fi UI like a vibe"). On Christmas Day three holographic presents
 * hover on projector pads on top of the advent forest's bar (ForestBar.vue).
 * A click opens one: the lid lifts, a beam shoots up and a hologram panel
 * flickers in above it.
 *
 *  - Red: the player's own year in Pyr (user_edit_counts), when signed in.
 *  - Blue: what everybody mapped together this year.
 *  - Green: a Christmas cracker. Fireworks over the forest and a brain joke,
 *    with a button for another one.
 *
 * On the test server ?peek=25 or ?christmas shows them any day.
 */
import { ref } from 'vue';
import { forestToday } from '../util/forest';
import { christmasDay } from '../util/christmas';
import { isCalm } from '../util/calm';
import { useProofreadingBackendStore } from '../store';

const shown = forestToday() === 25 || christmasDay();
const backend = useProofreadingBackendStore();

interface Gift { key: string; c: string; ribbon: string; label: string; tag: string }
const GIFTS: Gift[] = [
  { key: 'mine', c: '#ff5c7a', ribbon: '#ffd75e', label: 'A present for you', tag: 'Gift 01 // For you' },
  { key: 'all', c: '#4db8ff', ribbon: '#e3f3ff', label: 'A present from everybody', tag: 'Gift 02 // From everybody' },
  { key: 'cracker', c: '#3dffa0', ribbon: '#ff9be0', label: 'A Christmas cracker', tag: 'Gift 03 // Christmas cracker' },
];
const opened = ref<Record<string, boolean>>({});
const note = ref<string | null>(null);
const showing = ref<Gift | null>(null);

const JOKES = [
  "What is a neuron's favorite Christmas carol? Jingle Cells!",
  'Why was the mitochondrion invited to every Christmas party? It is the powerhouse of the celebration.',
  'What did the axon say to the dendrite under the mistletoe? I think we have a connection.',
  'How does Santa map a brain so fast? He checks every synapse twice.',
  'What did the glial cell give the neuron for Christmas? Its support, like every year.',
  'Why did the neuron bring a sweater to the North Pole? It did not want to lose its myelin.',
  "Why don't neurons ever get lost on Christmas Eve? They always follow the signal.",
  'What do you call a reindeer made of neurons? Rudolph the Red Nosed Brain Cell.',
  'What kind of Christmas does a brain dream of? A white matter Christmas.',
  'How do neurons send their Christmas cards? By axon-press delivery.',
  'Which brain cell goes on top of the Christmas tree? The astrocyte. It is already shaped like a star.',
  'Why was the mitochondrion happy to get coal for Christmas? It can always use more fuel.',
  'What did the proofreader say about the broken candy cane? Looks like a split. Time to merge!',
  'Why did the neuron get sent home from the snowball fight? It would not stop firing.',
  'What do snowflakes and neurons have in common? They both have dendrites, and no two are alike.',
  'Why is the cortex so good at wrapping presents? It has had a lot of practice folding.',
  'What do you get when you mix dopamine with hot chocolate? Cocoa-pamine!',
  'Which animal helps Santa remember every address? The hippo-campus.',
  'What do a fruitcake and a messy brain map have in common? Way too many mergers.',
  "Why do microglia love the day after Christmas? They are the brain's cleanup crew.",
  'How does an action potential open its presents? All or nothing!',
  'What do you call a brain map drawn by gnomes in Santa hats? A connect-gnome.',
  'Why was the dendrite so brave on the sledding hill? It had thousands of spines.',
  'How do the two halves of a brain pull a Christmas cracker? One takes the left, one takes the right.',
  'Why did the neuron put extra salt on its Christmas cookies? It wanted a sodium rush.',
  'Why are neuron tracers so good at untangling Christmas lights? They follow one wire at a time.',
  "Who greets the neurotransmitters at Santa's workshop? The receptor-ist.",
  'Why was one neuron so quiet at the Christmas party? It was feeling a little inhibited.',
  'Which part of the brain is the best ice skater? The cerebellum. It has perfect balance.',
  'How does a synapse wrap its presents? In tiny bubbles called vesicles, no tape needed.',
  'Which brain cell keeps getting mistaken for a Christmas tree? The pyramidal cell. It has the shape for it.',
  'What does a neuron do after a big Christmas dinner? It returns to its resting potential.',
  'Why did the axon ask myelin to wrap all the gifts? Myelin always has it covered.',
  "Why did the amygdala hide on Christmas Eve? It is the brain's alarm, and someone was on the roof!",
  'What did the neuron give its friends for Christmas? Its undivided attention. Neurons almost never divide.',
  'How does a nerve signal go caroling? It hops from node to node and never misses a note.',
  'Why did the dendrite win the tree decorating contest? It really branched out this year.',
  'Why does the connectome mail so many Christmas cards? It has millions of connections.',
];
let joke = Math.floor(Math.random() * JOKES.length);

const fmt = (n: number) => n.toLocaleString('en-US');
let totals: Promise<{ players: number; cells: number; edits: number; myCells: number; myEdits: number; me: boolean } | null> | null = null;
function loadTotals() {
  return totals ??= (async () => {
    try {
      const { supabase } = await import('../supabase');
      const { data, error } = await supabase.from('user_edit_counts').select('id, edits_alltime, completions_alltime').limit(10000);
      if (error || !data) return null;
      const me = backend.userId ? data.find((r: any) => r.id === backend.userId) : null;
      return {
        players: data.filter((r: any) => (r.edits_alltime || 0) > 0 || (r.completions_alltime || 0) > 0).length,
        cells: data.reduce((n: number, r: any) => n + (r.completions_alltime || 0), 0),
        edits: data.reduce((n: number, r: any) => n + (r.edits_alltime || 0), 0),
        myCells: me?.completions_alltime || 0, myEdits: me?.edits_alltime || 0, me: !!me,
      };
    } catch { totals = null; return null; }
  })();
}

function crack() {
  joke = (joke + 1) % JOKES.length;
  note.value = JOKES[joke];
  fireworks();
}

async function open(g: Gift) {
  if (showing.value?.key === g.key) { showing.value = null; return; }
  opened.value = { ...opened.value, [g.key]: true };
  showing.value = g;
  if (g.key === 'cracker') { crack(); return; }
  note.value = 'Receiving transmission…';
  const t = await loadTotals();
  if (showing.value?.key !== g.key) return;
  if (g.key === 'mine') {
    note.value = t?.me && (t.myCells || t.myEdits)
      ? `Your 2026 in Pyr: ${fmt(t.myCells)} ${t.myCells === 1 ? 'cell' : 'cells'} completed and ${fmt(t.myEdits)} ${t.myEdits === 1 ? 'edit' : 'edits'}. Every one of them helps scientists see how brains are wired. Thank you!`
      : 'Every cell in this forest was mapped by people like you. Open Pyr and your next cell could light up a tree next year!';
  } else {
    note.value = t
      ? `Together this year, ${fmt(t.players)} players made ${fmt(t.edits)} edits and completed ${fmt(t.cells)} cells. Merry Christmas from the Pyr Team at Princeton!`
      : 'Together this year, players mapped thousands of real neurons. Merry Christmas from the Pyr Team at Princeton!';
  }
}

// ---- fireworks over the forest, for the cracker -------------------------------
let fwCanvas: HTMLCanvasElement | null = null;
let fwRockets = 0;
function fireworks() {
  if (isCalm() || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  fwRockets += 7;
  if (fwCanvas) return;
  const cv = document.createElement('canvas');
  cv.className = 'nge-presents-fireworks';
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:8995';
  document.body.appendChild(cv);
  fwCanvas = cv;
  const ctx = cv.getContext('2d')!;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  size();
  const COLORS = ['#ff5c7a', '#ffd75e', '#4db8ff', '#3dffa0', '#ff9be0', '#ffffff', '#b98cff'];
  type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; r: number; tw: boolean };
  type R = { x: number; y: number; vy: number; ty: number; c: string };
  const parts: P[] = []; const rockets: R[] = [];
  let next = 0; let last = performance.now();
  const step = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!cv.isConnected) { fwCanvas = null; return; }
    if (fwRockets > 0 && now >= next) {
      fwRockets--; next = now + 280 + Math.random() * 320;
      const W = innerWidth, H = innerHeight;
      rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H, vy: -H * (0.9 + Math.random() * 0.3), ty: H * (0.12 + Math.random() * 0.3), c: COLORS[Math.floor(Math.random() * COLORS.length)] });
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.y += r.vy * dt;
      ctx.fillStyle = r.c; ctx.beginPath(); ctx.arc(r.x, r.y, 2.2, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,240,200,0.35)'; ctx.fillRect(r.x - 0.8, r.y, 1.6, 26);
      if (r.y <= r.ty) {
        rockets.splice(i, 1);
        const n = 70 + Math.floor(Math.random() * 40); const speed = 120 + Math.random() * 110;
        const c2 = Math.random() < 0.5 ? r.c : COLORS[Math.floor(Math.random() * COLORS.length)];
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.1; const s = speed * (0.55 + Math.random() * 0.45);
          const max = 1.2 + Math.random() * 0.8;
          parts.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: max, max, c: k % 3 ? r.c : c2, r: 1.4 + Math.random() * 1.4, tw: Math.random() < 0.35 });
        }
      }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.vx *= 1 - 1.6 * dt; p.vy = p.vy * (1 - 1.6 * dt) + 90 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const f = p.life / p.max;
      ctx.globalAlpha = p.tw ? f * (0.4 + 0.6 * Math.abs(Math.sin(now / 60 + i))) : f;
      ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.6 + 0.4 * f), 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (!fwRockets && !rockets.length && !parts.length) { cv.remove(); fwCanvas = null; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
</script>

<template>
  <div v-if="shown" class="nge-presents" aria-label="Presents under the tree">
    <div v-if="note && showing" :key="showing.key" class="nge-holo" role="status" :style="{ '--c': showing.c }">
      <div class="nge-holo-head">
        <span class="nge-holo-tag">{{ showing.tag }}</span>
        <button type="button" class="nge-holo-x" aria-label="Close" @click="showing = null">×</button>
      </div>
      <div class="nge-holo-body">{{ note }}</div>
      <button v-if="showing.key === 'cracker'" type="button" class="nge-holo-btn" @click="crack">Another joke</button>
    </div>
    <button v-for="(g, i) in GIFTS" :key="g.key" type="button" class="nge-present"
            :class="{ 'nge-present--open': opened[g.key], 'nge-present--on': showing?.key === g.key }"
            :style="{ '--c': g.c, '--d': (i * 0.45) + 's' }" :title="g.label" :aria-label="g.label" @click="open(g)">
      <span class="nge-present-beam" aria-hidden="true"></span>
      <svg viewBox="0 0 64 74" aria-hidden="true">
        <defs>
          <pattern :id="`nge-scan-${g.key}`" width="4" height="3" patternUnits="userSpaceOnUse"><rect width="4" height="1.2" :fill="g.c" opacity="0.35" /></pattern>
          <linearGradient :id="`nge-cone-${g.key}`" x1="0" y1="1" x2="0" y2="0"><stop offset="0" :stop-color="g.c" stop-opacity="0.45" /><stop offset="1" :stop-color="g.c" stop-opacity="0" /></linearGradient>
        </defs>
        <!-- projector pad and its light -->
        <path d="M14 68 L8 22 L56 22 L50 68 Z" :fill="`url(#nge-cone-${g.key})`" />
        <ellipse cx="32" cy="68" rx="22" ry="4.2" fill="none" :stroke="g.c" stroke-width="1.4" opacity="0.9" />
        <ellipse class="nge-present-pad" cx="32" cy="68" rx="15" ry="2.6" :fill="g.c" opacity="0.5" />
        <g class="nge-present-float">
          <g class="nge-present-box">
            <rect x="12" y="30" width="40" height="30" rx="2" :fill="g.c" fill-opacity="0.16" :stroke="g.c" stroke-width="1.6" />
            <rect x="12" y="30" width="40" height="30" rx="2" :fill="`url(#nge-scan-${g.key})`" />
            <!-- circuit traces -->
            <path d="M16 36 h6 v6 h4 M48 54 h-6 v-5 h-4 M16 55 h5 l3 -3" fill="none" :stroke="g.c" stroke-width="0.8" opacity="0.7" />
            <circle cx="26" cy="42" r="1.1" :fill="g.c" /><circle cx="38" cy="49" r="1.1" :fill="g.c" />
            <rect x="29.5" y="30" width="5" height="30" :fill="g.ribbon" opacity="0.85" />
          </g>
          <g class="nge-present-lid">
            <rect x="9" y="23" width="46" height="8" rx="2" :fill="g.c" fill-opacity="0.28" :stroke="g.c" stroke-width="1.6" />
            <rect x="29.5" y="23" width="5" height="8" :fill="g.ribbon" opacity="0.85" />
            <path d="M32 23 C25 12 16 14 21 22 Z M32 23 C39 12 48 14 43 22 Z" fill="none" :stroke="g.ribbon" stroke-width="1.8" />
            <circle cx="32" cy="22.5" r="2.4" :fill="g.ribbon" />
          </g>
        </g>
      </svg>
    </button>
  </div>
</template>

<style scoped>
.nge-presents {
  position: absolute; left: 50%; bottom: calc(100% + 0.2em); transform: translateX(-50%);
  display: flex; gap: 0.9em; align-items: flex-end; pointer-events: auto;
}
.nge-present {
  position: relative; width: clamp(62px, 5.8em, 98px); height: clamp(72px, 6.7em, 113px); padding: 0; cursor: pointer;
  /* not the forest bar's round buttons */
  border: 0 !important; border-radius: 0 !important; background: none !important; box-shadow: none !important;
  filter: drop-shadow(0 0 6px var(--c)); transition: filter 0.25s;
}
.nge-present svg { width: 100%; height: 100%; overflow: visible; }
.nge-present:hover, .nge-present--on { filter: drop-shadow(0 0 12px var(--c)) brightness(1.2); }
.nge-present:focus-visible { outline: 2px solid #9fd0ff; outline-offset: 3px; border-radius: 8px !important; }
.nge-present-float { animation: nge-present-hover 3.2s ease-in-out infinite; animation-delay: var(--d); }
.nge-present-box { animation: nge-present-flicker 6s steps(1) infinite; animation-delay: var(--d); }
.nge-present-pad { animation: nge-present-pulse 2.4s ease-in-out infinite; }
.nge-present-lid { transform-box: fill-box; transform-origin: 50% 100%; transition: transform 0.6s cubic-bezier(0.2, 1.4, 0.4, 1); }
.nge-present--open .nge-present-lid { transform: translate(0, -15px) rotate(-8deg); }
/* the beam that carries the hologram up */
.nge-present-beam {
  position: absolute; left: 50%; bottom: 55%; width: 4px; margin-left: -2px; height: 0; pointer-events: none;
  background: linear-gradient(to top, var(--c), transparent); box-shadow: 0 0 10px var(--c); opacity: 0; border-radius: 2px;
}
.nge-present--on .nge-present-beam { animation: nge-present-beam 0.45s ease-out forwards; }

.nge-holo {
  --c: #4db8ff;
  position: absolute; left: 50%; bottom: calc(100% + 0.4em); transform: translateX(-50%);
  width: max-content; max-width: min(27em, calc(100vw - 32px)); padding: 0.7em 1.1em 0.9em;
  background:
    repeating-linear-gradient(to bottom, rgba(255, 255, 255, 0.045) 0 1px, transparent 1px 3px),
    linear-gradient(160deg, color-mix(in srgb, var(--c) 22%, rgba(6, 14, 28, 0.82)), rgba(6, 14, 28, 0.86));
  border: 1px solid color-mix(in srgb, var(--c) 70%, transparent);
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  box-shadow: inset 0 0 22px color-mix(in srgb, var(--c) 30%, transparent);
  backdrop-filter: blur(6px); color: #eef6ff; text-align: left;
  animation: nge-holo-in 0.55s ease-out both;
}
.nge-holo::before, .nge-holo::after {
  content: ''; position: absolute; width: 18px; height: 18px; border: 2px solid var(--c); pointer-events: none;
}
.nge-holo::before { top: 5px; right: 5px; border-left: 0; border-bottom: 0; }
.nge-holo::after { bottom: 5px; left: 5px; border-right: 0; border-top: 0; }
.nge-holo-head { display: flex; align-items: center; gap: 1em; margin-bottom: 0.45em; padding-bottom: 0.4em; border-bottom: 1px dashed color-mix(in srgb, var(--c) 55%, transparent); }
.nge-holo-tag { flex: 1; font: 700 10.5px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.2em; text-transform: uppercase; color: var(--c); text-shadow: 0 0 8px var(--c); }
.nge-holo-tag::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 0.6em; border-radius: 50%; background: var(--c); box-shadow: 0 0 6px var(--c); vertical-align: 1px; animation: nge-present-pulse 1.2s ease-in-out infinite; }
.nge-holo-x {
  all: unset; cursor: pointer; width: 1.5em; height: 1.5em; line-height: 1.4em; text-align: center; font-size: 15px;
  color: var(--c); border: 1px solid color-mix(in srgb, var(--c) 60%, transparent) !important; border-radius: 3px !important;
}
.nge-holo-x:hover { background: color-mix(in srgb, var(--c) 25%, transparent) !important; }
.nge-holo-body { font: 14.5px/1.5 'Inter', sans-serif; text-shadow: 0 0 10px color-mix(in srgb, var(--c) 45%, transparent); }
.nge-holo-btn {
  all: unset; cursor: pointer; display: inline-block; margin-top: 0.7em; padding: 0.35em 1em;
  font: 700 11px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #04140c;
  background: var(--c) !important; border-radius: 3px !important; box-shadow: 0 0 12px var(--c) !important;
}
.nge-holo-btn:hover { filter: brightness(1.15); }

@keyframes nge-present-hover { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3.5px); } }
@keyframes nge-present-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 0.85; } }
@keyframes nge-present-flicker { 0%, 96%, 100% { opacity: 1; } 97% { opacity: 0.45; } 98% { opacity: 0.9; } 99% { opacity: 0.6; } }
@keyframes nge-present-beam { 0% { height: 0; opacity: 0; } 30% { opacity: 1; } 100% { height: 160%; opacity: 0.55; } }
@keyframes nge-holo-in {
  0% { opacity: 0; transform: translate(-50%, 10px) scaleY(0.04); filter: brightness(2.5); }
  35% { opacity: 1; transform: translate(-50%, 0) scaleY(0.04); }
  55% { opacity: 0.6; }
  70% { transform: translate(-50%, 0) scaleY(1); opacity: 1; }
  80% { opacity: 0.7; }
  100% { opacity: 1; transform: translate(-50%, 0) scaleY(1); filter: none; }
}
@media (prefers-reduced-motion: reduce) {
  .nge-present-float, .nge-present-box, .nge-present-pad, .nge-holo, .nge-holo-tag::before { animation: none !important; }
  .nge-present--on .nge-present-beam { animation: none; opacity: 0.55; height: 160%; }
}
:global(body.nge-calm .nge-present-float), :global(body.nge-calm .nge-present-box), :global(body.nge-calm .nge-holo) { animation: none !important; }
</style>
