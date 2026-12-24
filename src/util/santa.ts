/**
 * Santa goes by on Christmas Eve (Ames 2026-12-20: "maybe can we have Santa
 * and his sleigh go by on Christmas Eve once an hour?").
 *
 * On December 24, by the player's own clock, he crosses the sky once at the
 * top of every hour, in the game and on the forest's link. The forest's link
 * is often open for a minute or two, so there he also comes by once soon after
 * the forest has grown in, and in the game once 10 seconds after Pyr opens.
 *
 * He is drawn on one see-through canvas that ignores the mouse, so he is never
 * in the way and takes no clicks. The sleigh and team keep their shape and glide
 * together on a gentle rise and fall (Ames 2026-12-20, of a gallop that bent the
 * picture: "looks like made of jelly").
 * Gold sparks fall away behind, and Jingle Bells plays (santa_bells.ts).
 *
 * Cost: a look at the clock every 20 seconds in the week before, and nothing
 * on any other day. The
 * picture (static/holidays/santa/santa.webp) is fetched when he first comes.
 *
 * The holiday lights' Lights out (userPrefs.hideLights), Calm screen and
 * reduced motion keep him away.
 *
 * To see him any day: __ngeSanta() in the console, or ?santa in the address.
 */
import { useUserPreferencesStore } from '../store';
import { isCalm } from './calm';
import { seasonToday } from './season';
import { santaBells, scheduleBells } from './santa_bells';

const PICTURE = '/holidays/santa/santa.webp';
const CROSS_MS = 15_000;
/** Rudolph's nose, as shares of the picture. */
const NOSE: [number, number] = [0.958, 0.345];

const christmasEve = () => { const d = seasonToday(); return d.getMonth() === 11 && d.getDate() === 24; };
const onForest = () => { try { return new URLSearchParams(location.search).get('tree') === 'forest'; } catch { return false; } };
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function welcome(): boolean {
  if (isCalm() || reduced() || document.hidden || document.querySelector('.nge-login-blocker')) return false;
  try { return useUserPreferencesStore().prefs.hideLights !== true; } catch { return true; }
}

let picture: Promise<HTMLImageElement> | null = null;
function load(): Promise<HTMLImageElement> {
  if (picture) return picture;
  picture = new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => { picture = null; reject(new Error('santa.webp did not load')); };
    im.src = PICTURE;
  });
  return picture;
}

interface Spark { x: number; y: number; vx: number; vy: number; born: number; life: number; r: number; gold: boolean }
let flying = false;

/** One crossing, left to right. True if he flew. */
export async function santaFlies(): Promise<boolean> {
  if (flying) return false;
  flying = true;
  let cv: HTMLCanvasElement | null = null;
  let bellsEnd = () => {};
  try {
    const im = await load();
    const W = window.innerWidth, H = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(Math.max(300, Math.min(620, W * 0.36))), h = w * im.height / im.width;
    cv = document.createElement('canvas');
    cv.className = 'nge-santa';
    cv.setAttribute('aria-hidden', 'true');
    // Only the band of sky he crosses, not the whole screen. Under pop-ups and menus, over the cells.
    const top = Math.max(56, H * 0.1), tall = Math.round(h * 1.5 + H * 0.16 + 60);
    cv.style.cssText = `position:fixed;left:0;top:${Math.round(top)}px;width:${W}px;height:${tall}px;pointer-events:none;z-index:890;`;
    cv.width = Math.round(W * dpr); cv.height = Math.round(tall * dpr);
    document.body.append(cv);
    const c = cv.getContext('2d')!;
    const sparks: Spark[] = [];
    bellsEnd = santaBells(CROSS_MS / 1000);
    const t0 = performance.now();
    let last = t0, owed = 0, landed = false;
    await new Promise<void>(done => {
      const step = (now: number) => {
        const t = now - t0, u = t / CROSS_MS, dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (u >= 1 && !landed) { landed = true; bellsEnd(); bellsEnd = () => {}; }
        if (!cv!.isConnected || isCalm() || (u >= 1 && !sparks.length) || t > CROSS_MS + 4000) { done(); return; }
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, W, tall);
        const x = -w + (W + w) * u;
        // A long shallow arc over the cells, nose up as he climbs and down as he goes.
        const y = h * 0.2 + H * 0.16 * (1 - Math.sin(Math.PI * Math.min(1, u)));
        const tilt = -Math.cos(Math.PI * Math.min(1, u)) * 0.09;
        const s = now / 1000;
        if (u < 1) {
          // sparks fall from behind the runners
          owed += dt * 46;
          while (owed >= 1) {
            owed--;
            const a = Math.random();
            sparks.push({ x: x + w * 0.06 * a, y: y + h * (0.55 + 0.45 * Math.random()), vx: -12 - 30 * Math.random(), vy: 6 + 22 * Math.random(), born: now, life: 900 + 1600 * Math.random(), r: 0.8 + 1.8 * Math.random(), gold: Math.random() < 0.75 });
          }
        }
        c.globalCompositeOperation = 'lighter';
        for (let i = sparks.length - 1; i >= 0; i--) {
          const p = sparks[i], q = (now - p.born) / p.life;
          if (q >= 1) { sparks.splice(i, 1); continue; }
          p.x += p.vx * dt; p.y += p.vy * dt;
          const a = (1 - q) * (0.65 + 0.35 * Math.sin(now / 70 + i * 1.7));
          c.fillStyle = p.gold ? `rgba(255,205,96,${a})` : `rgba(160,226,255,${a})`;
          c.beginPath(); c.arc(p.x, p.y, p.r, 0, 6.283); c.fill();
          c.globalAlpha = a * 0.22;
          c.beginPath(); c.arc(p.x, p.y, p.r * 3.4, 0, 6.283); c.fill();
          c.globalAlpha = 1;
        }
        c.globalCompositeOperation = 'source-over';
        if (u < 1) {
          const lift = Math.sin(s * 1.9) * h * 0.035;
          c.save();
          c.translate(x + w / 2, y + h / 2 + lift);
          c.rotate(tilt);
          c.translate(-w / 2, -h / 2);
          c.drawImage(im, 0, 0, w, h);
          const nx = NOSE[0] * w, ny = NOSE[1] * h, R = h * (0.2 + 0.03 * Math.sin(s * 5));
          const g = c.createRadialGradient(nx, ny, 0, nx, ny, R);
          g.addColorStop(0, 'rgba(255,90,70,0.85)'); g.addColorStop(0.25, 'rgba(255,50,40,0.4)'); g.addColorStop(1, 'rgba(255,30,20,0)');
          c.globalCompositeOperation = 'lighter';
          c.fillStyle = g;
          c.fillRect(nx - R, ny - R, R * 2, R * 2);
          c.restore();
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    return true;
  } catch { return false; } finally {
    cv?.remove();
    bellsEnd();
    flying = false;
  }
}

/** The hour he last came by, so one hour is one visit. */
let lastHour = -1;
function topOfHour() {
  const d = new Date();
  // A tab in the background may wake late: he still comes in the first few minutes of the hour.
  if (!christmasEve() || d.getMinutes() > 4 || d.getHours() === lastHour || !welcome()) return;
  lastHour = d.getHours();
  void santaFlies();
}

let started = false;
export function startSanta() {
  if (started) return;
  started = true;
  (window as any).__ngeSanta = santaFlies;
  (window as any).__ngeSantaBells = scheduleBells;   // for hearing them on their own, and for tests
  let asked = false;
  try { asked = new URLSearchParams(location.search).has('santa'); } catch { /* no */ }
  if (asked || (onForest() && christmasEve())) {
    const go = () => setTimeout(() => {
      if (!welcome()) return;
      const d = new Date();
      if (d.getMinutes() <= 4) lastHour = d.getHours();
      void santaFlies();
    }, 9000);
    if (onForest() && !document.body.classList.contains('nge-tree-ready')) document.addEventListener('nge:tree-ready', go, { once: true });
    else go();
  } else if (christmasEve()) {
    // Opening Pyr on Christmas Eve brings him by once, 10 seconds in (Ames 2026-12-24,
    // who logged in between hours and missed him). A tab opened in the background
    // waits until it is first looked at.
    // Not behind the sign-in screen: he waits until the player is in the game.
    const hello = () => {
      if (document.hidden) { document.addEventListener('visibilitychange', hello, { once: true }); return; }
      if (document.querySelector('.nge-login-blocker')) { setTimeout(hello, 1500); return; }
      setTimeout(() => {
        if (!welcome()) return;
        const d = new Date();
        if (d.getMinutes() <= 4) lastHour = d.getHours();
        void santaFlies();
      }, 10_000);
    };
    hello();
  }
  // Looked at every 20 seconds, but only around Christmas Eve: a page left open since the 23rd still sees him.
  const d = seasonToday();
  if (d.getMonth() === 11 && d.getDate() >= 17 && d.getDate() <= 24) setInterval(topOfHour, 20_000);
}
