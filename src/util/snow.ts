/**
 * Snow at the lit neuron (Ames 2026-12-01: "make it snow the last week of
 * December", "yes let's have snow settle on things").
 *
 * While the lit neuron is on screen in the last week of December, snow falls
 * past it and slowly settles: the upward sides of the branches whiten (the
 * mesh shader, mesh/nge_snow.ts) and so do the tops of the ornaments
 * (util/ornaments.ts), from the top down, once the first flakes have fallen as
 * far as its top (Ames 2026-12-01: "the snow collects on the neuron before it
 * even reaches the neuron"). Spinning or shaking the view flings the snow off
 * ("can I shake it to spin it off?"), and a click on a snowy ornament shakes its snow off in a
 * puff (puffAt); it settles again.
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
import {snowSeason, springFestival} from './season';
import {jostle, setOrnamentSnow} from './ornaments';
import type {HolidayTree} from './holiday_trees';

/** From the first flake to fully settled, and back when it is switched off. */
const SETTLE_MS = 50_000, MELT_MS = 2500;
const FRAME_MS = 1000 / 40;

let viewer: any = null;
let cellKey: string | null = null;
let tree: HolidayTree | null = null;
let per: [number, number, number] | null = null;
/** Settling waits until then. */
let settleFrom = 0;
let amount = 0;
let on = false;
let raf = 0;
let last = 0, lastScene = 0, time = 0;

export function snowHidden(): boolean {
  // The decorated neurons always have their snow (Ames 2026-12-06: "you shouldn't be able to turn off snow in
  // the decorated neurons"); an old choice to hide it no longer counts. Lights out still clears everything.
  return false;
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
    size: 1.4 + 5 * z, phase: Math.random() * 6.283, vx: 0, vy: 0, life: 1,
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
  const want = Math.round(Math.min(240, s.w * s.h / 6500));
  // They thin in over the first seconds rather than all at once.
  if (s.flakes.length < want && Math.random() < dt * 30) s.flakes.push(newFlake(s, false));
  const rect = s.el.getBoundingClientRect();
  const mx = mouse.x - rect.left, my = mouse.y - rect.top;
  // a breath of wind, and a gust about every twenty seconds
  const gust = Math.pow(Math.max(0, Math.sin(time * 0.31)), 10);
  const wind = 9 * Math.sin(time * 0.23) + 5 * Math.sin(time * 0.61 + 2) + 85 * gust * Math.sign(Math.sin(time * 0.155) || 1) + 520 * blow;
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
    f.y += ((26 + 52 * f.z) * (1 + 0.25 * gust) * (1 - 0.45 * Math.abs(blow)) + f.vy) * dt;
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
  setNgeMeshSnow(cellKey && tree && per && amount > 0.001 ? {only: cellKey, amount, top: tree.top, bottom: tree.bottom} : null);
  setOrnamentSnow(amount);
  try { viewer?.display?.scheduleRedraw(); } catch { /* fine */ }
}

/** A place in the cell, on this sheet. */
function onSheet(s: Sheet, p: [number, number, number]): {x: number; y: number} | null {
  if (!per) return null;
  for (const panel of viewer?.display?.panels ?? []) {
    if (panel?.element !== s.el) continue;
    const m = panel?.projectionParameters?.value?.viewProjectionMat;
    if (!m) return null;
    const w = [p[0] / per[0], p[1] / per[1], p[2] / per[2]];
    const cw = m[3] * w[0] + m[7] * w[1] + m[11] * w[2] + m[15];
    if (cw <= 0) return null;
    return {x: ((m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12]) / cw + 1) / 2 * s.w, y: (1 - (m[1] * w[0] + m[5] * w[1] + m[9] * w[2] + m[13]) / cw) / 2 * s.h};
  }
  return null;
}

/** Have the first flakes fallen as far as the top of the cell? */
let reached = false;
function flakesReached(): boolean {
  if (reached) return true;
  for (const s of sheets) {
    const top = tree ? tree.snow.map(p => onSheet(s, p)).filter(Boolean).reduce((y, p) => Math.min(y, p!.y), Infinity) : Infinity;
    const line = Number.isFinite(top) ? Math.max(40, Math.min(s.h * 0.75, top)) : s.h * 0.4;
    if (s.flakes.filter(f => f.y > line).length >= 6) return (reached = true);
  }
  return false;
}

/* Spinning it off. How fast the view is turning is measured from one frame to
   the next (radians a second, smoothed); past a brisk turn the snow comes off,
   quicker the faster it spins. A fast shake to and fro counts the same. */
const SPIN_FREE = 1.8;
let spin = 0, spinDir = 0, turnAt = 0;
let lastQ: number[] | null = null;
/** The view turned: look again at the next frame. */
export function snowTurned() { if (on && amount > 0.02) run(); }
function measure(now: number) {
  const q = viewer?.projectionOrientation?.orientation;
  if (!q) return;
  const cur = [q[0], q[1], q[2], q[3]];
  const dt = (now - turnAt) / 1000;
  if (lastQ && dt > 0.005 && dt < 0.4) {
    const dot = Math.min(1, Math.abs(cur[0] * lastQ[0] + cur[1] * lastQ[1] + cur[2] * lastQ[2] + cur[3] * lastQ[3]));
    const k = 1 - Math.exp(-dt / 0.1);
    spin += (Math.min(14, 2 * Math.acos(dot) / dt) - spin) * k;
    // which way things move across the screen: the turn about the vertical
    const about = 2 * (lastQ[3] * cur[1] - lastQ[1] * cur[3]);
    spinDir += ((Math.abs(about) > 1e-4 ? Math.sign(about) : 0) - spinDir) * k;
  } else spin = 0;
  lastQ = cur;
  turnAt = now;
}

function fling(dt: number, now: number) {
  measure(now);
  if (!on || calm() || spin < SPIN_FREE) return;
  jostle((spin - SPIN_FREE) / 4 + 0.25);
  if (amount <= 0.02) return;
  const hard = Math.min(1, (spin - SPIN_FREE) / 5);
  const before = amount;
  amount = Math.max(0, amount - (0.35 + 1.5 * hard) * dt);
  settleFrom = now + 6000;
  // What comes off leaves from where the snow lay.
  for (const s of sheets) {
    const n = Math.min(60, Math.round((before - amount) * 900 * Math.random() * 2));
    const c = tree ? onSheet(s, tree.center) : null;
    for (let i = 0; i < n && tree && c && s.puffs.length < 900; i++) {
      const p = onSheet(s, tree.snow[Math.floor(Math.random() * tree.snow.length)]);
      if (!p) continue;
      const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy) || 1;
      const v = (60 + 260 * Math.random()) * (0.5 + hard);
      s.puffs.push({
        x: p.x + (Math.random() - 0.5) * 22, y: p.y + (Math.random() - 0.5) * 12, z: 1, size: 1.4 + Math.random() * 3.4, phase: Math.random() * 6.283,
        vx: dx / d * v + spinDir * 160 * hard + (Math.random() - 0.5) * 60, vy: dy / d * v * 0.5 - 40 + (Math.random() - 0.5) * 50,
        life: 0.8 + Math.random() * 0.5, kind: 0,
      });
    }
  }
}

/* A big wind now and then (Ames 2026-12-04: "a wind occasionally blow by that
   blows the snow off the cell"): once the snow has mostly settled, every
   minute or two a wind crosses the view for a few seconds, the flakes stream
   sideways, the settled snow leaves the branches in that direction and the
   ornaments swing. It settles again afterwards. */
const BLOW_MS = 2800;
let blowAt = 0, blowEnd = 0, blowDir = 1, blow = 0;
function bigWind(gapS: number, now: number) {
  blow = 0;
  if (!on || calm()) return;
  if (!blowAt) blowAt = now + 50_000 + Math.random() * 30_000;
  if (now >= blowAt && now >= blowEnd && amount > 0.55) {
    blowEnd = now + BLOW_MS;
    blowDir = Math.random() < 0.5 ? -1 : 1;
    blowAt = now + 75_000 + Math.random() * 50_000;
  }
  if (now >= blowEnd) return;
  const k = Math.sin(Math.PI * (1 - (blowEnd - now) / BLOW_MS));
  blow = k * blowDir;
  jostle(0.15 + 0.35 * k);
  const before = amount;
  amount = Math.max(0.03, amount - 0.62 * k * gapS);
  settleFrom = now + 5000;
  for (const s of sheets) {
    const n = Math.min(50, Math.round((before - amount) * 1400 * Math.random() * 2));
    for (let i = 0; i < n && tree && s.puffs.length < 900; i++) {
      const p = onSheet(s, tree.snow[Math.floor(Math.random() * tree.snow.length)]);
      if (!p) continue;
      s.puffs.push({
        x: p.x + (Math.random() - 0.5) * 24, y: p.y + (Math.random() - 0.5) * 14, z: 1, size: 1.4 + Math.random() * 3.6, phase: Math.random() * 6.283,
        vx: blowDir * (160 + 300 * Math.random()) * (0.4 + k), vy: -30 + (Math.random() - 0.5) * 70,
        life: 0.9 + Math.random() * 0.6, kind: 0,
      });
    }
  }
}
/** For checks: the big wind now. */
(window as any).__ngeSnowWind = () => { blowAt = 1; run(); };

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
  fling(dt, now);
  bigWind(gap / 1000, now);
  if (on) amount = still ? 1 : (now > settleFrom && flakesReached() ? Math.min(1, amount + gap / SETTLE_MS) : amount);
  else amount = Math.max(0, amount - (still ? 1 : gap / MELT_MS));
  if (amount !== before && (now - lastScene > (on && spin < SPIN_FREE && !blow ? 250 : 40) || amount === 0 || amount === 1)) { lastScene = now; settle(); }
  if (on && !still) {
    findSheets();
    for (const s of sheets) { step(s, dt); paint(s); }
    mouse.vx *= 0.85; mouse.vy *= 0.85;
  } else if (sheets.length) clearSheets();
  // Keep going while it falls, settles or melts.
  if ((on && !still) || (amount !== (on ? 1 : 0) && (on || amount > 0))) raf = requestAnimationFrame(frame);
  else last = 0;
}
const run = () => { if (!raf) raf = requestAnimationFrame(frame); };

function onMouse(e: PointerEvent) {
  mouse.vx = Math.max(-500, Math.min(500, mouse.vx + (e.clientX - mouse.x) * (mouse.x < -1000 ? 0 : 6)));
  mouse.vy = Math.max(-500, Math.min(500, mouse.vy + (e.clientY - mouse.y) * (mouse.y < -1000 ? 0 : 6)));
  mouse.x = e.clientX; mouse.y = e.clientY;
}

/** A decorated neuron is on screen (its segment's key, its tree and the view's
 *  units), or is not (null). */
export function snowOn(v: any, cell: {key: string; tree: HolidayTree; per: [number, number, number] | null} | null) {
  viewer = v;
  const key = cell?.key ?? null;
  const want = key !== null && snowSeason() && !springFestival() && !snowHidden();
  if (cell) {
    per = cell.per;
    if (cell.tree !== tree) { tree = cell.tree; amount = 0; reached = false; for (const s of sheets) s.flakes = []; }
    if (key !== cellKey) { cellKey = key; settle(); }
  }
  if (want === on) return;
  on = want;
  if (on) {
    makeSprites();
    reached = false;
    window.addEventListener('pointermove', onMouse, {passive: true});
  } else {
    window.removeEventListener('pointermove', onMouse);
    // The neuron itself has gone: nothing left to melt.
    if (key === null) { amount = 0; cellKey = null; tree = null; clearSheets(); settle(); }
  }
  (window as any).__ngeSnow = on;
  run();
}

/** For checks: how settled it is. */
(window as any).__ngeSnowAmount = (set?: number) => { if (set !== undefined) { amount = set; settle(); run(); } return amount; };
