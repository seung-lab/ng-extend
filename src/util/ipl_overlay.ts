/**
 * Retina layers in the 3D view (Ames 2026-12-16: "add this to eyewire ii",
 * "Labels on the grid", from Celia D's grid of the INL, GCL and the layers
 * in between).
 *
 * A layers button in the 3D view's corner, on the Retina only, lays three
 * sheets over the cells: the INL's edge of the IPL, the line between its OFF
 * and ON halves, and the GCL's edge. Each is named where it meets the side of
 * the volume nearest the viewer's left, so the names read like a diagram of
 * the retina: INL, IPL (OFF), IPL (ON), GCL.
 *
 * Drawn on a canvas over the 3D panel, re-projected each frame with the
 * panel's own matrix (the way src/markers.ts places its pins), never as
 * annotation layers: nothing joins the saved view or a share link, and no
 * tab is added. The sheets come from src/data/retina_ipl_layers.ts.
 */
import { setNge3dControlsDecorator } from 'neuroglancer/nge_panel_controls';
import { IPL_LATTICE as N, IPL_STEP, IPL_SURFACES_B64 } from '../data/retina_ipl_layers';
import { currentDatasetTag, currentSegLayer } from '../datasets';

/* eslint-disable @typescript-eslint/no-explicit-any */
const KEY = 'nge-retina-layers';
const RETINA = 'stroeh_mouse_retina';

/** The two surfaces as [x, y, z] voxels, row by row (y outer, x inner). */
let A: number[][] | null = null, B: number[][] | null = null;
function surfaces() {
  if (A && B) return;
  const bin = atob(IPL_SURFACES_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const v = new Int16Array(bytes.buffer);
  const read = (start: number) => {
    const out: number[][] = [];
    for (let k = 0; k < N * N; k++) {
      const gx = k % N, gy = Math.floor(k / N), o = start + k * 3;
      out.push([gx * IPL_STEP + v[o], gy * IPL_STEP + v[o + 1], v[o + 2]]);
    }
    return out;
  };
  A = read(0);
  B = read(N * N * 3);
}
/** A point at depth t through the IPL: 0 the INL's edge, 1 the GCL's. */
function at(k: number, t: number): number[] {
  const a = A![k], b = B![k];
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
}

/** The sheets drawn, and the names. Colors from the lab's own grid (viridis, purple to lime). */
const SHEETS = [
  { t: 0, color: '167, 128, 255', alpha: 0.55, step: 2 },
  { t: 0.5, color: '45, 190, 170', alpha: 0.32, step: 4 },
  { t: 1, color: '200, 230, 70', alpha: 0.55, step: 2 },
];
const NAMES = [
  { t: -0.35, text: 'INL', sub: 'inner nuclear layer', color: '#b89cff' },
  { t: 0.25, text: 'IPL', sub: 'OFF half', color: '#6fc3e0' },
  { t: 0.75, text: 'IPL', sub: 'ON half', color: '#5fdcb0' },
  { t: 1.35, text: 'GCL', sub: 'ganglion cell layer', color: '#d4ec5c' },
];

function perspectivePanel(): any {
  const viewer: any = (window as any)['viewer'];
  const panels: any[] = viewer?.display?.panels ? [...viewer.display.panels] : [];
  return panels.find(p => p.projectionParameters && p.element?.querySelector?.('.perspective-panel-show-slice-views'))
    ?? panels.find(p => p.projectionParameters && p.element) ?? null;
}
function project(m: Float32Array, p: number[]): [number, number, number] {
  const [x, y, z] = p;
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / cw, (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw, cw];
}

let on = false;
let wrap: HTMLDivElement | null = null, canvas: HTMLCanvasElement | null = null, labels: HTMLDivElement[] = [];
let raf = 0, lastKey = '';
const buttons = new Set<HTMLButtonElement>();

const onRetina = () => { try { return !!currentSegLayer() && currentDatasetTag() === RETINA; } catch { return false; } };

function ensureStyle() {
  if (document.getElementById('nge-retina-layers-style')) return;
  const st = document.createElement('style');
  st.id = 'nge-retina-layers-style';
  st.textContent = `
    .nge-rl { position: absolute; inset: 0; pointer-events: none; z-index: 5; overflow: hidden; }
    .nge-rl canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
    .nge-rl-name { position: absolute; transform: translate(-100%, -50%); padding-right: 10px; display: none; text-align: right; white-space: nowrap;
      font: 700 13px/1.1 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.08em; text-shadow: 0 0 10px currentColor, 0 1px 3px #000; }
    .nge-rl-name small { display: block; margin-top: 2px; font: 500 10px/1 'Inter', sans-serif; letter-spacing: 0.04em; opacity: 0.85; text-shadow: 0 1px 3px #000; }
    
  `;
  document.head.appendChild(st);
}

function mount(panel: any) {
  if (!wrap) {
    ensureStyle();
    wrap = document.createElement('div');
    wrap.className = 'nge-rl';
    canvas = document.createElement('canvas');
    wrap.appendChild(canvas);
    labels = NAMES.map(n => {
      const d = document.createElement('div');
      d.className = 'nge-rl-name';
      d.style.color = n.color;
      d.textContent = n.text;
      const s = document.createElement('small');
      s.textContent = n.sub;
      d.appendChild(s);
      wrap!.appendChild(d);
      return d;
    });
  }
  if (wrap.parentElement !== panel.element) {
    panel.element.appendChild(wrap);
    if (getComputedStyle(panel.element).position === 'static') panel.element.style.position = 'relative';
    lastKey = '';
  }
}

function draw() {
  raf = 0;
  if (!on) return;
  const panel = perspectivePanel();
  const show = !!panel && onRetina();
  if (wrap) wrap.style.display = show ? '' : 'none';
  if (!show) { raf = requestAnimationFrame(draw); return; }
  mount(panel);
  const m: Float32Array = panel.projectionParameters.value.viewProjectionMat;
  const w = panel.element.clientWidth, h = panel.element.clientHeight, dpr = window.devicePixelRatio || 1;
  const key = `${w}x${h}@${dpr}:${Array.from(m).map(x => x.toFixed(5)).join(',')}`;
  if (key !== lastKey) {
    lastKey = key;
    surfaces();
    const cv = canvas!;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const px = (p: number[]): [number, number] | null => {
      const [nx, ny, cw] = project(m, p);
      return cw > 0 ? [(nx + 1) / 2 * w, (1 - ny) / 2 * h] : null;
    };
    for (const s of SHEETS) {
      g.strokeStyle = `rgba(${s.color}, ${s.alpha})`;
      g.lineWidth = 1;
      g.beginPath();
      // Lines along x, then along y, every `step` lattice points (and the edges).
      const keep = (i: number) => i % s.step === 0 || i === N - 1;
      for (let dir = 0; dir < 2; dir++) {
        for (let r = 0; r < N; r++) {
          if (!keep(r)) continue;
          let pen = false;
          for (let c = 0; c < N; c++) {
            const k = dir === 0 ? r * N + c : c * N + r;
            const q = px(at(k, s.t));
            if (!q) { pen = false; continue; }
            if (pen) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]);
            pen = true;
          }
        }
      }
      g.stroke();
    }
    // The names: where the grid is furthest left on screen, stacked by depth.
    // Zoomed in on a cell the sides are off screen: then the leftmost part
    // of the grid that is on screen, kept clear of the panel's left edge.
    let best = -1, bestX = Infinity;
    for (let k = 0; k < N * N; k++) {
      const q = px(at(k, 0.5));
      if (q && q[0] > 150 && q[0] < w - 20 && q[1] > 40 && q[1] < h - 40 && q[0] < bestX) { bestX = q[0]; best = k; }
    }
    if (best < 0) { labels.forEach(el => { el.style.display = 'none'; }); raf = requestAnimationFrame(draw); return; }
    // Seen from far off the IPL is a few pixels thick, so the names are
    // spread apart (in their order on screen) and each has a leader line to
    // its point on the side of the volume.
    const GAP = 30;
    const pts = NAMES.map(n => px(at(best, n.t)));
    if (pts.some(q => !q)) { labels.forEach(el => { el.style.display = 'none'; }); }
    else {
      const anchors = pts as [number, number][];
      const order = anchors.map((q, i) => i).sort((i, j) => anchors[i][1] - anchors[j][1]);
      const ys = order.map(i => anchors[i][1]);
      for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + GAP);
      const shift = (ys[0] + ys[ys.length - 1]) / 2 - (anchors[order[0]][1] + anchors[order[order.length - 1]][1]) / 2;
      const lx = Math.max(...anchors.map(q => q[0])) - 46;
      order.forEach((i, r) => {
        const el = labels[i], y = ys[r] - shift, q = anchors[i];
        if (lx < 60 || y < 10 || y > h - 10) { el.style.display = 'none'; return; }
        el.style.display = 'block';
        el.style.left = `${lx}px`;
        el.style.top = `${y}px`;
        g.strokeStyle = NAMES[i].color;
        g.globalAlpha = 0.7;
        g.beginPath(); g.moveTo(lx + 2, y); g.lineTo(q[0], q[1]); g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = NAMES[i].color;
        g.beginPath(); g.arc(q[0], q[1], 2, 0, Math.PI * 2); g.fill();
      });
    }
  }
  raf = requestAnimationFrame(draw);
}

function paint() {
  const retina = onRetina();
  for (const b of buttons) {
    if (!b.isConnected) { buttons.delete(b); continue; }
    b.style.display = retina ? '' : 'none';
    b.classList.toggle('nge-rl-btn--on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

export function setIplOverlay(next: boolean) {
  on = next;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private window */ }
  if (on) { lastKey = ''; if (!raf) raf = requestAnimationFrame(draw); }
  else { if (raf) cancelAnimationFrame(raf); raf = 0; wrap?.remove(); }
  paint();
}

const ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 8 12 13l9.5-5z"/><path d="m2.5 12.5 9.5 5 9.5-5"/><path d="m2.5 17 9.5 5 9.5-5"/></svg>';

function addButton(controls: HTMLElement) {
  if (controls.querySelector('.nge-rl-btn')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'nge-rl-btn';
  b.title = 'Retina layers: show where the INL, IPL and GCL are';
  b.setAttribute('aria-label', 'Retina layers');
  b.innerHTML = ICON;
  for (const t of ['mousedown', 'pointerdown', 'dblclick', 'wheel']) b.addEventListener(t, e => e.stopPropagation());
  b.addEventListener('click', e => { e.stopPropagation(); setIplOverlay(!on); b.blur(); });
  controls.insertBefore(b, controls.firstChild);
  buttons.add(b);
  paint();
}

/** Called once at start up. */
export function startIplOverlay() {
  setNge3dControlsDecorator(addButton);
  // The button shows on the Retina only; the dataset can change at any time.
  setInterval(paint, 1500);
  let saved = false;
  try { saved = localStorage.getItem(KEY) === '1'; } catch { /* */ }
  if (saved) setIplOverlay(true);
}
