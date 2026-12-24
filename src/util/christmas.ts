/**
 * Christmas Day in Pyr (Ames 2026-12-24, yes to all three: presents under the
 * tree, a card from the Pyr Team, and snow over the game).
 *
 * This file has the day itself and the snow. Gentle snow falls over the whole
 * game all day on December 25, by the player's own clock: one see-through
 * canvas that takes no clicks, under pop-ups and menus. A slow wind leans it
 * now and then. The holiday card's Snow switch (userPrefs.hideSnow), Calm
 * screen and reduced motion keep it away, and nothing is drawn while Pyr is
 * in a background tab. The share links (?tree) have their own snow at the
 * cell (snow.ts), so none falls over them from here.
 *
 * The card is components/ChristmasCard.vue and the presents util/presents.ts.
 *
 * To see Christmas on another day: nge.seasonDate = 2026-12-25 in local
 * storage (season.ts), or ?christmas on the test server.
 */
import { useUserPreferencesStore } from '../store';
import { isCalm } from './calm';
import { seasonToday } from './season';

const param = (k: string) => { try { return new URLSearchParams(location.search).has(k); } catch { return false; } };
const testServer = () => location.hostname.startsWith('claude-christmas-lights-dot-') || location.hostname === 'localhost';

export function christmasDay(now = seasonToday()): boolean {
  if (testServer() && param('christmas')) return true;
  return now.getMonth() === 11 && now.getDate() === 25;
}

const TREE_LINK = param('tree');
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function snowHidden(): boolean {
  try { return useUserPreferencesStore().prefs.hideSnow === true; } catch { return false; }
}
const snowWanted = () => !snowHidden() && !isCalm() && !reduced() && !document.hidden;

interface Flake { x: number; y: number; r: number; v: number; sway: number; phase: number; a: number }
const FPS = 30, COUNT_PER_MPX = 55;

let cv: HTMLCanvasElement | null = null, ctx: CanvasRenderingContext2D | null = null;
let W = 0, H = 0, dpr = 1, flakes: Flake[] = [], last = 0, drawn = 0, raf = 0;

function flake(top: boolean): Flake {
  const depth = Math.random();   // 0 far, 1 near
  return {
    x: Math.random() * W, y: top ? -10 - Math.random() * 40 : Math.random() * H,
    r: 0.8 + depth * 2.4, v: 18 + depth * 46, sway: 6 + depth * 16, phase: Math.random() * 6.283,
    a: 0.35 + depth * 0.5,
  };
}

function fit() {
  if (cv && W === window.innerWidth && H === window.innerHeight) return;
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.className = 'nge-christmas-snow';
    cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    ctx = cv.getContext('2d');
  }
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cv.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;pointer-events:none;z-index:8990;`;
  const want = Math.round(Math.min(160, Math.max(40, W * H / 1e6 * COUNT_PER_MPX)));
  while (flakes.length < want) flakes.push(flake(false));
  flakes.length = want;
}

function stop() {
  cancelAnimationFrame(raf); raf = 0;
  cv?.remove(); cv = null; ctx = null; flakes = []; W = H = 0;
}

function frame(now: number) {
  raf = 0;
  if (!snowWanted()) { stop(); return; }
  raf = requestAnimationFrame(frame);
  if (now - drawn < 1000 / FPS - 2) return;
  drawn = now;
  const dt = Math.min(0.1, last ? (now - last) / 1000 : 0);
  last = now;
  fit();
  const c = ctx!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  const s = now / 1000;
  const wind = 10 * Math.sin(s / 9) + 6 * Math.sin(s / 3.7);
  c.fillStyle = '#ffffff';
  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i];
    f.y += f.v * dt;
    f.x += wind * (f.r / 3) * dt;
    if (f.y > H + 6) { flakes[i] = flake(true); continue; }
    if (f.x < -10) f.x += W + 20; else if (f.x > W + 10) f.x -= W + 20;
    const x = f.x + Math.sin(s * 0.8 + f.phase) * f.sway;
    c.globalAlpha = f.a;
    c.beginPath(); c.arc(x, f.y, f.r, 0, 6.283); c.fill();
  }
  c.globalAlpha = 1;
}

function check() {
  if (christmasDay() && snowWanted()) { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
  else if (cv) stop();
}

let started = false;
/** The snow over the game on Christmas Day. */
export function startChristmasSnow() {
  if (started || TREE_LINK) return;
  started = true;
  // Only around Christmas: a tab left open from the 24th still sees it begin.
  const d = seasonToday();
  if (!christmasDay() && !(d.getMonth() === 11 && d.getDate() >= 23 && d.getDate() <= 26)) return;
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5000);
  check();
  (window as any).__ngeChristmasSnow = () => !!cv;
}
