/**
 * Snow at the lit neuron (Ames 2026-12-01: "make it snow the last week of
 * December", "yes let's have snow settle on things").
 *
 * While the lit neuron is on screen in the last week of December, snow falls
 * past it and slowly settles: the upward sides of the branches whiten (the
 * mesh shader, mesh/nge_snow.ts) and so do the tops of the ornaments
 * (util/ornaments.ts). A click on a snowy ornament shakes its snow off in a
 * puff (puffAt), and it settles again.
 *
 * The falling flakes are one canvas laid over each 3D view, taking no clicks:
 * three depths, near ones larger and quicker, a slow wind with a gust now and
 * then, and the mouse stirs the flakes near it. They are drawn over the cell,
 * not among its branches, so the 3D view itself is not redrawn for them. It
 * is redrawn a few times a second only while the snow is still settling.
 *
 * The Snow switch on the holiday lights card (userPrefs.hideSnow) clears it.
 * Calm screen and reduced motion: nothing falls; the snow simply lies there.
 *
 * neuron_lights.ts says when the lit neuron is shown and which cell it is.
 */
import {setNgeMeshSnow} from 'neuroglancer/mesh/nge_snow';
import {useUserPreferencesStore} from '../store';
import {snowSeason} from './season';
import {setOrnamentSnow} from './ornaments';

/** From the first flake to fully settled, and back when it is switched off. */
const SETTLE_MS = 50_000, MELT_MS = 2500;
const FRAME_MS = 1000 / 40;

let viewer: any = null;
let cellKey: string | null = null;
let amount = 0;
let on = false;
let raf = 0;
let last = 0, lastScene = 0, time = 0;

export function snowHidden(): boolean {
  try { return useUserPreferencesStore().prefs.hideSnow === true; } catch { return false; }
}
const calm = () => document.body.classList.contains('nge-calm') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ── flakes ─────────────────────────────────────────────────────────────── */
interface Flake { x: number; y: number; z: number; size: number; phase: number; vx: number; vy: number; life: number; kind: number }
interface Sheet { el: HTMLElement; cv: HTMLCanvasElement; g: CanvasRenderingContext2D; w: number; h: number; dpr: number; flakes: Flake[]; puffs: Flake[] }
let sheets: Sheet[] = [];
let sprites: HTMLCanvasElement[] = [];
const mouse = {x: -1e4, y: -1e4, vx: 0, vy: 0};

/** Two looks: a soft round flake, and a six armed one for the nearest. */
function makeSprites() {
  if (sprites.length) return;
  const make = (paint: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = c.height = 48;
    const g = c.getContext('2d')!;
    g.translate(24, 24);
    paint(g);
    return c;
  };
  const soft = (g: CanvasRenderingContext2D, r: number, a: number) => {
    const k = g.createRadialGradient(0, 0, 0, 0, 0, r);
    k.addColorStop(0, `rgba(255,255,255,${a})`);
    k.addColorStop(0.45, `rgba(240,247,255,${a * 0.75})`);
    k.addColorStop(1, 'rgba(225,238,255,0)');
    g.fillStyle = k;
    g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
  };
  sprites = [
    make(g => soft(g, 22, 1)),
    make(g => {
      soft(g, 20, 0.28);
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2.2; g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        g.rotate(Math.PI / 3);
        g.beginPath();
        g.moveTo(0, 0); g.lineTo(0, -17);
        g.moveTo(-4.5, -13.5); g.lineTo(0, -9); g.lineTo(4.5, -13.5);
        g.stroke();
      }
    }),
  ];
}

function newFlake(s: Sheet, anywhere: boolean): Flake {
  // z: 0 far, 1 near. Most are far.
  const z = Math.pow(Math.random(), 1.8);
  return {
    x: Math.random() * (s.w + 120) - 60, y: anywhere ? Math.random() * s.h : -12, z,
    size: 2 + 7.5 * z, phase: Math.random() * 6.283, vx: 0, vy: 0, life: 1,
    kind: z > 0.62 && Math.random() < 0.55 ? 1 : 0,
  };
}

/** One canvas in each 3D view now on the page. */
function findSheets() {
  const panels = Array.from(document.querySelectorAll<HTMLElement>('.nge-3d-panel')).filter(e => e.clientWidth > 60 && e.clientHeight > 60);
  sheets = sheets.filter(s => {
    if (panels.includes(s.el) && s.cv.isConnected) return true;
    s.cv.remove();
    return false;
  });
  for (const el of panels) {
    let s = sheets.find(q => q.el === el);
    if (!s) {
      const cv = document.createElement('canvas');
      cv.className = 'nge-snow';
      cv.setAttribute('aria-hidden', 'true');
      cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
      const g = cv.getContext('2d');
      if (!g) continue;
      el.appendChild(cv);
      s = {el, cv, g, w: 0, h: 0, dpr: 1, flakes: [], puffs: []};
      sheets.push(s);
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (s.w !== el.clientWidth || s.h !== el.clientHeight || s.dpr !== dpr) {
      s.w = el.clientWidth; s.h = el.clientHeight; s.dpr = dpr;
      s.cv.width = Math.round(s.w * dpr); s.cv.height = Math.round(s.h * dpr);
    }
  }
}

function step(s: Sheet, dt: number) {
  const want = Math.round(Math.min(220, s.w * s.h / 7500));
  // They thin in over the first seconds rather than all at once.
  if (s.flakes.length < want && Math.random() < dt * 30) s.flakes.push(newFlake(s, false));
  const rect = s.el.getBoundingClientRect();
  const mx = mouse.x - rect.left, my = mouse.y - rect.top;
  // a breath of wind, and a gust about every twenty seconds
  const gust = Math.pow(Math.max(0, Math.sin(time * 0.31)), 10);
  const wind = 9 * Math.sin(time * 0.23) + 5 * Math.sin(time * 0.61 + 2) + 85 * gust * Math.sign(Math.sin(time * 0.155) || 1);
  for (let i = s.flakes.length - 1; i >= 0; i--) {
    const f = s.flakes[i];
    const near = 0.35 + 0.65 * f.z;
    const dx = f.x - mx, dy = f.y - my, d = Math.hypot(dx, dy);
    if (d < 90 && d > 0.5) {
      const k = (1 - d / 90) * near * dt;
      f.vx += (dx / d * 60 + mouse.vx * 0.9) * k;
      f.vy += (dy / d * 40 + mouse.vy * 0.6) * k;
    }
    f.vx *= Math.exp(-dt * 1.6); f.vy *= Math.exp(-dt * 1.6);
    f.x += (wind * near + Math.sin(time * 1.1 + f.phase) * 10 * near + f.vx) * dt;
    f.y += ((16 + 42 * f.z) * (1 + 0.25 * gust) + f.vy) * dt;
    if (f.y > s.h + 14) {
      if (s.flakes.length > want) s.flakes.splice(i, 1); else Object.assign(f, newFlake(s, false));
    } else if (f.x > s.w + 70) f.x -= s.w + 130;
    else if (f.x < -70) f.x += s.w + 130;
  }
  for (let i = s.puffs.length - 1; i >= 0; i--) {
    const f = s.puffs[i];
    f.life -= dt / 1.5;
    if (f.life <= 0) { s.puffs.splice(i, 1); continue; }
    f.vx *= Math.exp(-dt * 2.2);
    f.vy = f.vy * Math.exp(-dt * 2.2) + 60 * dt;
    f.x += f.vx * dt; f.y += f.vy * dt;
  }
}

function paint(s: Sheet) {
  const g = s.g;
  g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
  g.clearRect(0, 0, s.w, s.h);
  const one = (f: Flake, alpha: number) => {
    g.globalAlpha = alpha;
    const r = f.size * (f.kind ? 1.35 : 1);
    if (f.kind) {
      g.save();
      g.translate(f.x, f.y);
      g.rotate(f.phase + time * (f.phase > 3 ? 0.5 : -0.5));
      g.drawImage(sprites[1], -r, -r, r * 2, r * 2);
      g.restore();
    } else g.drawImage(sprites[0], f.x - r, f.y - r, r * 2, r * 2);
  };
  for (const f of s.flakes) one(f, 0.3 + 0.5 * f.z);
  for (const f of s.puffs) one(f, Math.min(1, f.life * 1.6) * 0.9);
  g.globalAlpha = 1;
}

function clearSheets() {
  for (const s of sheets) s.cv.remove();
  sheets = [];
}

/** Snow shaken off something at this place on the page. */
export function puffAt(x: number, y: number, r: number) {
  if (!on || calm()) return;
  for (const s of sheets) {
    const rect = s.el.getBoundingClientRect();
    const px = x - rect.left, py = y - rect.top;
    if (px < 0 || py < 0 || px > s.w || py > s.h) continue;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.283, v = 25 + Math.random() * 95;
      s.puffs.push({
        x: px + Math.cos(a) * r * 0.5, y: py - r * 0.4 + Math.sin(a) * r * 0.3, z: 1, size: 1.6 + Math.random() * 3.6,
        phase: Math.random() * 6.283, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - 25, life: 0.6 + Math.random() * 0.4, kind: 0,
      });
    }
  }
  run();
}

/* ── the clock ──────────────────────────────────────────────────────────── */
function settle() {
  setNgeMeshSnow(cellKey && amount > 0.001 ? {only: cellKey, amount} : null);
  setOrnamentSnow(amount);
  try { viewer?.display?.scheduleRedraw(); } catch { /* fine */ }
}

function frame(now: number) {
  raf = 0;
  if (document.hidden) { last = 0; raf = requestAnimationFrame(frame); return; }
  if (now - last < FRAME_MS - 2) { raf = requestAnimationFrame(frame); return; }
  const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.016;
  const gap = last ? Math.min(400, now - last) : 16;
  last = now;
  time += dt;
  const still = calm();
  // Settling, or melting.
  const before = amount;
  if (on) amount = still ? 1 : Math.min(1, amount + gap / SETTLE_MS);
  else amount = Math.max(0, amount - (still ? 1 : gap / MELT_MS));
  if (amount !== before && (now - lastScene > (on ? 250 : 40) || amount === 0 || amount === 1)) { lastScene = now; settle(); }
  if (on && !still) {
    findSheets();
    for (const s of sheets) { step(s, dt); paint(s); }
    mouse.vx *= 0.85; mouse.vy *= 0.85;
  } else if (sheets.length) clearSheets();
  // Keep going while it falls, settles or melts.
  if ((on && !still) || amount !== (on ? 1 : 0)) raf = requestAnimationFrame(frame);
  else last = 0;
}
const run = () => { if (!raf) raf = requestAnimationFrame(frame); };

function onMouse(e: PointerEvent) {
  mouse.vx = Math.max(-500, Math.min(500, mouse.vx + (e.clientX - mouse.x) * (mouse.x < -1000 ? 0 : 6)));
  mouse.vy = Math.max(-500, Math.min(500, mouse.vy + (e.clientY - mouse.y) * (mouse.y < -1000 ? 0 : 6)));
  mouse.x = e.clientX; mouse.y = e.clientY;
}

/** The lit neuron is on screen (its segment's key), or is not (null). */
export function snowOn(v: any, key: string | null) {
  viewer = v;
  const want = key !== null && snowSeason() && !snowHidden();
  if (key !== null && key !== cellKey) { cellKey = key; if (amount > 0) settle(); }
  if (want === on) return;
  on = want;
  if (on) {
    makeSprites();
    window.addEventListener('pointermove', onMouse, {passive: true});
  } else {
    window.removeEventListener('pointermove', onMouse);
    // The neuron itself has gone: nothing left to melt.
    if (key === null) { amount = 0; cellKey = null; clearSheets(); settle(); }
  }
  (window as any).__ngeSnow = on;
  run();
}

/** For checks: how settled it is. */
(window as any).__ngeSnowAmount = (set?: number) => { if (set !== undefined) { amount = set; settle(); run(); } return amount; };
