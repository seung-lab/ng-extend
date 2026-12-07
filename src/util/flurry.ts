/**
 * Snow flurries across the game (Ames 2026-12-06: "a snowflake icon as well to
 * trigger occasional snow drifts in the game"). The holiday lights card's
 * Snow flurries switch starts one at once; while it is on, another drifts by
 * every few minutes through the holiday season. Each lasts about 15 seconds.
 *
 * Cost: nothing while no flurry is passing. A flurry is some sixty small
 * marks moved by CSS alone, over the page, never in the way of a click, and
 * gone when it ends. Calm screen and reduced motion: no flurry.
 * The choice is kept on this computer.
 */
import {ref} from 'vue';
import {holidaySeason} from './season';

const KEY = 'nge_snow_flurries';
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const flurriesOn = ref(read());

const calm = () => document.body.classList.contains('nge-calm') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = `
.nge-flurry { position: fixed; inset: 0; z-index: 15000; pointer-events: none; overflow: hidden; }
.nge-flurry i { position: absolute; top: -6vh; font-style: normal; color: #fff; text-shadow: 0 0 6px rgba(190, 225, 255, 0.9); opacity: 0; will-change: transform;
  animation: nge-flurry-fall var(--t) linear var(--d) 1 both; }
@keyframes nge-flurry-fall {
  0% { transform: translate3d(0, 0, 0) rotate(0deg); opacity: 0; }
  8% { opacity: var(--o); }
  50% { transform: translate3d(calc(var(--x) * 0.65), 56vh, 0) rotate(160deg); }
  92% { opacity: var(--o); }
  100% { transform: translate3d(var(--x), 114vh, 0) rotate(320deg); opacity: 0; }
}`;
  document.head.appendChild(st);
}

let passing = false;
/** One flurry, now: flakes blown across from one side. */
export function flurry() {
  if (passing || calm() || document.hidden) return;
  passing = true;
  style();
  const box = document.createElement('div');
  box.className = 'nge-flurry';
  box.setAttribute('aria-hidden', 'true');
  const wind = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 22);   // vw it drifts across
  let html = '';
  for (let n = 0; n < 64; n++) {
    const big = Math.random() < 0.3;
    html += `<i style="left:${(-20 + Math.random() * 140).toFixed(1)}vw;font-size:${(big ? 14 + Math.random() * 12 : 5 + Math.random() * 6).toFixed(0)}px;`
      + `--t:${(6 + Math.random() * 5).toFixed(1)}s;--d:${(Math.random() * 6).toFixed(2)}s;--x:${(wind * (0.7 + Math.random() * 0.6)).toFixed(1)}vw;--o:${(0.55 + Math.random() * 0.4).toFixed(2)}">${big ? '❄' : '•'}</i>`;
  }
  box.innerHTML = html;
  document.body.appendChild(box);
  setTimeout(() => { box.remove(); passing = false; }, 17_500);
}

let timer: ReturnType<typeof setTimeout> | null = null;
function next() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!flurriesOn.value || !holidaySeason()) return;
  // the next one in four to eight minutes
  timer = setTimeout(() => { flurry(); next(); }, (4 + Math.random() * 4) * 60_000);
}
/** The switch: on starts a flurry at once. */
export function setFlurries(on: boolean) {
  flurriesOn.value = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* for this visit only */ }
  if (on) flurry();
  next();
}
// A player who left them on: they go on drifting by.
try { next(); } catch { /* none */ }
