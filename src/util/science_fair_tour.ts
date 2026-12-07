/**
 * Science Fair cells (Ames 2026-12-01): "an 'open all the science fair
 * cells' type button at the top that uses the rocket ship intro ability to
 * drop labels to put who did what cell plus the cell name and type", with
 * "status: complete / in progress".
 *
 * From the Race the Lab card, on Retina: all 18 race cells at once, seen from
 * above, each in its own color (its status dot gold complete, violet in
 * progress, cyan open). The Starship comes through its portal (the cameo the MICrONS warp
 * uses, src/util/starship.ts), then flies low over every cell body, and each
 * cell's label drops in as the ship passes over it. The labels are the Mind
 * Control game's cell tags, made taller: the cell's name, who did it, its
 * type and its status, on a leader line to the cell body; crowded ones move
 * apart. A click on a label flies in to that cell.
 *
 * The player's own cells, colors and view come back when it closes (Done,
 * Esc, or the card again).
 */
import {quat} from 'neuroglancer/util/geom';
import {Uint64} from 'neuroglancer/util/uint64';
import {setStatedColor} from '../widgets/widget_utils';
import {capturePage, CAPTURE_SKIP} from './page_capture';
import pyrIcon from '../../static/badges/pyr/pyr-icon.png';
import {clearStarship, setCameoSize, dockStarship, flyStarship, starshipAt, starshipEta, starshipHop, cameraAxes} from './starship';

type V3 = [number, number, number];
export interface FairCell {
  n: number;
  root: string;
  /** The cell body, in Retina voxels (16, 16, 40 nm). */
  point: [number, number, number];
  name: string;
  /** "Mystery 4", when the cell has a nickname. */
  formerly: string;
  type: string;
  state: 'done' | 'held' | 'open';
  who: string;
}

const LAYER_MATCH = 'stroeh_mouse_retina';
/** From above, turned a quarter: Retina's long y side across the screen. */
const VIEW = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
/** A color for each cell (Ames 2026-12-01: "color them all different so
 *  they're easier to tell apart"): bright and cheerful on the dark view, the
 *  hues taken round the wheel in big steps so neighbors in the list differ. */
const CELL_HEX = ['#ff6b6b', '#4dd0e1', '#ffd166', '#b388ff', '#7bed9f', '#ff9f43', '#5f9bff', '#ff7eb6', '#c6f05a',
  '#40c4aa', '#ffb3a0', '#9fa8ff', '#f9e26b', '#ff5fd2', '#6fe3ff', '#ffa07a', '#a3e48b', '#d59bff'];
const STATE_WORD: Record<FairCell['state'], string> = {done: 'Complete', held: 'In progress', open: 'Open'};
/** The ship's size: 3% of the view's height parked, and about the same in
 *  flight (5 um ship x 6 in a view about 1 mm high). Was a twentieth; Ames
 *  2026-12-02: "I need the ship a bit smaller". */
const CAMEO = 6, CAMEO_FRAC = 0.03;
/** The ship flies this far above the cell bodies, toward the camera (nm). */
const FLY_ABOVE = 25_000;

const viewerNow = (): any => (window as any).viewer;
function nmPerUnit(): V3 | null {
  const s = viewerNow()?.coordinateSpace?.value?.scales;
  return s && s.length >= 3 ? [0, 1, 2].map(i => (Number(s[i]) || 1e-9) * 1e9) as V3 : null;
}
function threeDPanel(): any {
  for (const pn of viewerNow()?.display?.panels ?? []) if (pn?.element?.classList?.contains('nge-3d-panel')) return pn;
  return null;
}
function toScreen(p: V3, nm: V3): [number, number] | null {
  const pn = threeDPanel();
  const vp = pn?.projectionParameters?.value?.viewProjectionMat;
  if (!vp) return null;
  const g = [p[0] / nm[0], p[1] / nm[1], p[2] / nm[2]];
  const w = vp[3] * g[0] + vp[7] * g[1] + vp[11] * g[2] + vp[15];
  if (w <= 0) return null;
  const x = (vp[0] * g[0] + vp[4] * g[1] + vp[8] * g[2] + vp[12]) / w, y = (vp[1] * g[0] + vp[5] * g[1] + vp[9] * g[2] + vp[13]) / w;
  const r = pn.element.getBoundingClientRect();
  return [r.left + (x + 1) / 2 * r.width, r.top + (1 - y) / 2 * r.height];
}
function segLayer(): any {
  return (viewerNow()?.layerManager?.managedLayers ?? []).find((m: any) => !m?.archived &&
    String(m?.layer?.dataSources?.[0]?.spec?.url ?? '').includes('graphene://') &&
    String(m?.layer?.dataSources?.[0]?.spec?.url ?? '').includes(LAYER_MATCH) &&
    m.layer?.displayState?.segmentationGroupState?.value?.visibleSegments);
}
const packed = (hex: number) => ((hex >> 16) & 0xff) | (hex & 0xff00) | ((hex & 0xff) << 16);
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const smooth = (t: number) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ── what is put back at the end ── */
interface Saved {
  ml: any; segments: string[]; colors: Map<string, number | undefined>;
  pos: Float32Array; scale: number; orient: number[]; layout: any; axis: boolean | null; boxes: boolean | null;
}
let saved: Saved | null = null;
let active = false;
let raf = 0, camRaf = 0;
let tags: {cell: FairCell; el: HTMLButtonElement; at: V3; dropped: boolean; w: number; h: number; size: Record<string, [number, number]>}[] = [];
/** Like a map zoomed out (Ames 2026-12-01: "how do maps handle labels when you
 *  are zoomed out?"): while the cell bodies crowd on screen each label is just
 *  its name, and the rest opens on hover; zoomed in, the full labels come back.
 *  Two thresholds, so it does not flicker between them. */
let compact = false;
const COMPACT_BELOW = 170, FULL_ABOVE = 215;
let leads: SVGSVGElement | null = null;
/** The labels and their leaders sit on one low layer, just over the view, so
 *  the game's own boxes (the report form, the bell, chat) cover them
 *  (Krzysztof, report 670: the labels showed over the report form). */
let layer: HTMLDivElement | null = null;
let hud: HTMLElement | null = null;
let onKey: ((e: KeyboardEvent) => void) | null = null;
let onBack: (() => void) | null = null;

export function scienceFairOpen(): boolean { return active; }

/** Glide the camera (no sudden changes, as everywhere in Pyr's tours). */
function glide(toNm: V3, heightNm: number, orient: number[] | null, ms = 1600): Promise<void> {
  cancelAnimationFrame(camRaf);
  const v = viewerNow(), nm = nmPerUnit();
  if (!v || !nm) return Promise.resolve();
  const unit = Math.min(nm[0], nm[1], nm[2]);
  const p0 = Array.from(v.navigationState.position.value as Float32Array).map((x, i) => x * nm[i]) as V3;
  const s0 = v.projectionScale.value as number, s1 = heightNm / unit;
  const q0 = quat.clone(v.projectionOrientation.orientation), q1 = orient ? quat.fromValues(orient[0], orient[1], orient[2], orient[3]) : q0;
  if (reducedMotion()) ms = 1;
  const t0 = performance.now();
  return new Promise(done => {
    const step = (now: number) => {
      const e = smooth((now - t0) / ms);
      try {
        v.navigationState.position.value = Float32Array.from(p0.map((x, i) => (x + (toNm[i] - x) * e) / nm[i]));
        v.projectionScale.value = s0 * Math.pow(s1 / s0, e);
        v.projectionOrientation.restoreState(Array.from(quat.slerp(quat.create(), q0, q1, e)));
      } catch { /* the view went away */ }
      if (e < 1 && active) camRaf = requestAnimationFrame(step); else done();
    };
    camRaf = requestAnimationFrame(step);
  });
}

function tagHtml(c: FairCell): string {
  const who = c.state === 'done' ? `<span class="who">by ${esc(c.who || 'a player')}</span>` : c.state === 'held' && c.who ? `<span class="who">${esc(c.who)} is on it</span>` : '';
  return `<span class="nm"><i class="sd"></i>${esc(c.name)}</span>`
    + (c.formerly ? `<span class="was">${esc(c.formerly)}</span>` : '')
    + (c.type ? `<span class="ty">${esc(c.type.replace(/ cell\b/i, ''))}</span>` : '')
    + `<span class="st"><i></i>${STATE_WORD[c.state]}${who ? ' · ' : ''}${who}</span>`;
}

/** Each frame: labels over their cell bodies, crowded ones moved apart, each
 *  on a leader back to its body; a label drops in as the ship passes over. */
function placeTags(nm: V3) {
  const pn = threeDPanel(), r = pn?.element?.getBoundingClientRect();
  if (!r) return;
  const ship = starshipAt(), sp = ship ? toScreen(ship, nm) : null;
  const boxes: {i: number; ax: number; ay: number; x: number; y: number; w: number; h: number}[] = [];
  tags.forEach((t, i) => {
    const s = toScreen(t.at, nm);
    if (!s || s[0] < r.left - 40 || s[0] > r.right + 40 || s[1] < r.top - 40 || s[1] > r.bottom + 40) { t.el.style.display = 'none'; return; }
    t.el.style.display = '';
    const mode = compact ? 'c' : 'f';
    if (!t.size[mode]) t.size[mode] = [t.el.offsetWidth, t.el.offsetHeight];
    [t.w, t.h] = t.size[mode];
    if (!t.dropped && sp && Math.hypot(sp[0] - s[0], sp[1] - s[1]) < 70) drop(t);
    boxes.push({i, ax: s[0], ay: s[1], x: 0, y: 0, w: t.w, h: t.h});
  });
  // how crowded: the mean distance from each cell body to its nearest one
  if (boxes.length > 1) {
    let sum = 0;
    for (const A of boxes) { let best = Infinity; for (const B of boxes) if (B !== A) best = Math.min(best, Math.hypot(A.ax - B.ax, A.ay - B.ay)); sum += best; }
    const nn = sum / boxes.length;
    const want = compact ? nn < FULL_ABOVE : nn < COMPACT_BELOW;
    if (want !== compact) {
      compact = want;
      for (const t of tags) t.el.classList.toggle('nge-fair-tag--compact', compact);
      return;   // measured again next frame, in the new size
    }
  }
  // each label starts out from the middle of the group, past its own cell
  // body, so the bodies stay clear and the labels use the empty space round
  // the cells (a column of labels over them, first try in the real view)
  const mx = boxes.reduce((a, B) => a + B.ax, 0) / Math.max(1, boxes.length), my = boxes.reduce((a, B) => a + B.ay, 0) / Math.max(1, boxes.length);
  for (const B of boxes) {
    let dx = B.ax - mx, dy = B.ay - my;
    const d = Math.hypot(dx, dy);
    if (d < 1) { dx = 0; dy = -1; } else { dx /= d; dy /= d; }
    B.x = B.ax + dx * (B.w / 2 + 40) - B.w / 2;
    B.y = B.ay + dy * (B.h / 2 + 34) - B.h / 2;
  }
  // never under the bar at the bottom
  const hr = hud?.getBoundingClientRect();
  const bottom = Math.min(r.bottom - 8, hr && hr.height ? hr.top - 8 : r.bottom - 70);
  // moved apart: a few rounds of pushing each overlapping pair away from each
  // other (the same start every frame, so nothing jitters)
  const pad = 6;
  for (let k = 0; k < 40; k++) {
    let moved = false;
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a], B = boxes[b];
      const ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x) + pad, oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y) + pad;
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (oy < ox * 1.6) { const d = oy / 2 * (A.y + A.h / 2 <= B.y + B.h / 2 ? 1 : -1); A.y -= d; B.y += d; }
      else { const d = ox / 2 * (A.x + A.w / 2 <= B.x + B.w / 2 ? 1 : -1); A.x -= d; B.x += d; }
    }
    for (const B of boxes) {
      B.x = Math.max(r.left + 8, Math.min(r.right - B.w - 8, B.x));
      B.y = Math.max(r.top + 56, Math.min(bottom - B.h, B.y));
    }
    if (!moved) break;
  }
  let svg = '';
  for (const B of boxes) {
    const t = tags[B.i];
    t.el.style.left = `${B.x.toFixed(1)}px`; t.el.style.top = `${B.y.toFixed(1)}px`;
    if (!t.dropped) continue;
    const hex = CELL_HEX[(t.cell.n - 1) % CELL_HEX.length];
    // from the nearest point of the label to its cell body
    const lx = Math.max(B.x, Math.min(B.x + B.w, B.ax)), ly = Math.max(B.y, Math.min(B.y + B.h, B.ay));
    if (Math.hypot(lx - B.ax, ly - B.ay) > 2) svg += `<line x1="${lx.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${B.ax.toFixed(1)}" y2="${B.ay.toFixed(1)}" stroke="${hex}"/>`;
    svg += `<circle cx="${B.ax.toFixed(1)}" cy="${B.ay.toFixed(1)}" r="3" fill="${hex}"/>`;
  }
  if (leads && leads.innerHTML !== svg) leads.innerHTML = svg;
}

function drop(t: typeof tags[number]) {
  if (t.dropped) return;
  t.dropped = true;
  t.el.classList.add('nge-fair-tag--in');
  updateHud();
}

function updateHud() {
  if (!hud) return;
  const shown = tags.filter(t => t.dropped).length;
  // no complete / in progress / open counts (Ames 2026-12-02: "remove this from
  // science fair"); only the label drop progress while the labels land
  (hud.querySelector('.nge-fair-sum') as HTMLElement).innerHTML =
    shown < tags.length ? `<span class="nge-fair-drop">Dropping labels ${shown}/${tags.length}</span>` : '';
}

/** Show the cells and fly the ship over them. `back` reopens the card. */
export async function showScienceFair(cells: FairCell[], back?: () => void): Promise<boolean> {
  endScienceFair();
  compact = false;
  const v = viewerNow(), nm = nmPerUnit(), ml = segLayer();
  if (!v || !nm || !ml || !cells.length) return false;
  ensureStyle();
  active = true;
  onBack = back ?? null;
  document.dispatchEvent(new CustomEvent('nge:close-all-panels'));
  document.dispatchEvent(new CustomEvent('nge:close-cell-library'));

  // what to put back
  const group = ml.layer.displayState.segmentationGroupState.value;
  const colorMap = ml.layer.displayState.segmentationColorGroupState?.value?.segmentStatedColors;
  const colors = new Map<string, number | undefined>();
  for (const c of cells) {
    try { const tmp = new Uint64(); colors.set(c.root, colorMap?.get(Uint64.parseString(c.root), tmp) ? tmp.low : undefined); } catch { colors.set(c.root, undefined); }
  }
  let layout: any = null;
  try { layout = v.layout.toJSON(); } catch { /* keep it */ }
  saved = {
    ml, colors, layout,
    segments: [...group.visibleSegments].map((s: any) => s.toString()),
    pos: Float32Array.from(v.navigationState.position.value), scale: v.projectionScale.value,
    orient: Array.from(v.projectionOrientation.orientation as Float32Array),
    axis: v.showAxisLines?.value ?? null, boxes: v.showDefaultAnnotations?.value ?? null,
  };

  // the 18 cells, in their card colors
  try {
    group.visibleSegments.clear();
    for (const c of cells) {
      const seg = Uint64.parseString(c.root);
      try { if (colorMap) setStatedColor(colorMap, seg, packed(parseInt(CELL_HEX[(c.n - 1) % CELL_HEX.length].slice(1), 16))); } catch { /* its own color */ }
      group.visibleSegments.add(seg);
    }
    ml.setVisible?.(true);
    v.layout.restoreState('3d');
    v.showAxisLines.value = false;
    v.showDefaultAnnotations.value = false;
    v.selectedLayer.visible = false;
  } catch (e) { console.warn('[science fair] could not show the cells:', e); }

  // seen from above, every cell body in the frame with room for its branches
  const somas = cells.map(c => c.point.map((x, i) => x * [16, 16, 40][i]) as V3);
  const lo = [0, 1, 2].map(i => Math.min(...somas.map(p => p[i]))), hi = [0, 1, 2].map(i => Math.max(...somas.map(p => p[i])));
  const ctr = [0, 1, 2].map(i => (lo[i] + hi[i]) / 2) as V3;
  const pr = threeDPanel()?.element?.getBoundingClientRect();
  const aspect = pr && pr.height > 50 ? pr.width / pr.height : window.innerWidth / Math.max(1, window.innerHeight);
  // A quarter turn (Ames's first look: the labels piled up in a column): the
  // patch is longer in y than in x, so its long side runs across the screen.
  const heightNm = Math.max(hi[0] - lo[0], (hi[1] - lo[1]) / aspect) * 1.25 + 160_000;

  // the labels, waiting for the ship
  leads = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  leads.setAttribute('class', 'ng-extend nge-fair-leads'); leads.setAttribute('aria-hidden', 'true');
  layer = document.createElement('div');
  layer.className = 'ng-extend nge-fair-layer';
  document.body.appendChild(layer);
  layer.appendChild(leads);
  tags = cells.map((c, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `ng-extend nge-fair-tag nge-fair-tag--${c.state}`;
    el.style.setProperty('--c', CELL_HEX[(c.n - 1) % CELL_HEX.length]);
    el.innerHTML = tagHtml(c);
    // no title: the browser's own tooltip sat on top of the label (Ames 2026-12-02:
    // "I just wanted to remove the additional tooltip that showed on top of the box")
    el.setAttribute('aria-label', `${c.name}${c.type ? ', ' + c.type : ''}, ${STATE_WORD[c.state]}${c.who ? ', ' + c.who : ''}. Fly in to this cell`);
    el.onclick = () => { void glide(somas[i], 220_000, null, 1400); el.blur(); };
    layer!.appendChild(el);
    if (compact) el.classList.add('nge-fair-tag--compact');
    return {cell: c, el, at: somas[i], dropped: false, w: 0, h: 0, size: {}};
  });

  // the bar at the bottom: the count, share, a picture, back to the card, done
  hud = document.createElement('div');
  hud.className = 'ng-extend nge-fair-hud';
  hud.setAttribute('role', 'region');
  hud.setAttribute('aria-label', 'Science Fair');
  hud.innerHTML = `<span class="nge-fair-title"><img class="nge-fair-pyr" src="${pyrIcon}" alt="" />Science Fair</span><span class="nge-fair-sum"></span>
    <span class="nge-fair-btns"><button type="button" class="nge-fair-btn nge-fair-share" title="Copy a link that opens the Science Fair, labels and all"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.6 9.4 9.4 6.6M7.4 4.6l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7l-1.2 1.2M8.6 11.4l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2" /></svg>Share</button><button type="button" class="nge-fair-btn nge-fair-shot" title="Save a picture of the Science Fair, labels and all" aria-label="Screenshot"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h2.2l1.1-1.6h4.4l1.1 1.6h2.2v6.8h-11z" /><circle cx="8" cy="8.7" r="2.2" /></svg><span class="nge-fair-lbl">Screenshot</span></button>${back ? '<button type="button" class="nge-fair-btn nge-fair-back">Race the Lab</button>' : ''}<button type="button" class="nge-fair-btn nge-fair-done">Done</button></span>`;
  document.body.appendChild(hud);
  (hud.querySelector('.nge-fair-done') as HTMLElement).onclick = () => endScienceFair();
  (hud.querySelector('.nge-fair-share') as HTMLButtonElement).onclick = e => void shareLink(e.currentTarget as HTMLButtonElement);
  (hud.querySelector('.nge-fair-shot') as HTMLButtonElement).onclick = e => void screenshot(e.currentTarget as HTMLButtonElement);
  const backBtn = hud.querySelector('.nge-fair-back') as HTMLElement | null;
  if (backBtn) backBtn.onclick = () => { const b = onBack; endScienceFair(); b?.(); };
  updateHud();
  onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); endScienceFair(); } };
  window.addEventListener('keydown', onKey, true);

  const tick = () => {
    if (!active) return;
    if (!segLayer()) { endScienceFair(false); return; }   // left Retina
    placeTags(nm);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  await glide(ctr, heightNm, VIEW, 1800);
  if (!active) return true;
  if (reducedMotion()) { tags.forEach(drop); return true; }
  void flyOver(somas);
  return true;
}

/** The link to the Science Fair itself (Ames 2026-12-02: "how do I share a link
 *  to the science fair", "share button doesn't include the labels"): Pyr's own
 *  Share keeps the view, not this. ?sciencefair opens the whole thing,
 *  Starship and labels (RaceTheLabCard.vue). */
export function scienceFairLink(): string { return `${location.origin}${location.pathname}?sciencefair`; }
async function shareLink(btn: HTMLButtonElement) {
  const label = btn.lastChild as Text;
  try { await navigator.clipboard.writeText(scienceFairLink()); label.textContent = 'Link copied'; }
  catch { window.prompt('Copy this link to the Science Fair:', scienceFairLink()); }
  setTimeout(() => { if (btn.isConnected) label.textContent = 'Share'; }, 1800);
}

/** A picture of the view and its labels (Ames 2026-12-02: "maybe we should add
 *  a screenshot button"), drawn by Pyr itself like the camera button's, so
 *  there is nothing to approve: just the 3D view, without Pyr's bars, panels,
 *  chat or this bar, with a small caption, saved as a PNG. */
async function screenshot(btn: HTMLButtonElement) {
  const pn = threeDPanel()?.element as HTMLElement | undefined, gl = viewerNow()?.display?.canvas as HTMLElement | undefined;
  if (!pn || btn.disabled) return;
  const label = btn.lastChild as Text;
  btn.disabled = true; label.textContent = 'Saving';
  // everything but the view and the labels stays out of the picture: each
  // sibling along the way from the page down to the view and its canvas
  const keep = new Set<Element>();
  for (const start of [pn, gl]) for (let el: Element | null = start ?? null; el; el = el.parentElement) keep.add(el);
  for (const t of tags) keep.add(t.el);
  if (leads) keep.add(leads);
  if (layer) keep.add(layer);
  const marked: Element[] = [];
  for (const el of keep) for (const sib of Array.from(el.parentElement?.children ?? [])) {
    if (!keep.has(sib) && !sib.hasAttribute(CAPTURE_SKIP) && sib.tagName !== 'SCRIPT' && sib.tagName !== 'STYLE') { sib.setAttribute(CAPTURE_SKIP, ''); marked.push(sib); }
  }
  try {
    const page = await capturePage(15000);
    const r = pn.getBoundingClientRect(), k = page.width / window.innerWidth;
    const out = document.createElement('canvas');
    out.width = Math.round(r.width * k); out.height = Math.round(r.height * k);
    const g = out.getContext('2d')!;
    g.drawImage(page, r.left * k, r.top * k, r.width * k, r.height * k, 0, 0, out.width, out.height);
    // the caption, bottom left
    const done = tags.filter(t => t.cell.state === 'done').length;
    g.font = `700 ${Math.round(15 * k)}px Orbitron, Inter, sans-serif`;
    g.fillStyle = '#bff1ff'; g.shadowColor = 'rgba(126, 224, 255, 0.8)'; g.shadowBlur = 8 * k;
    // the Pyr icon (Ames 2026-12-02: "Pyr icon instead of star")
    const icon = await new Promise<HTMLImageElement | null>(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = pyrIcon; });
    const isz = 20 * k;
    if (icon) g.drawImage(icon, 18 * k, out.height - 34 * k - isz * 0.8, isz, isz);
    g.fillText('PYR SCIENCE FAIR', (icon ? 24 : 0) * k + 18 * k, out.height - 34 * k);
    g.font = `500 ${Math.round(12 * k)}px Inter, Roboto, sans-serif`;
    g.fillStyle = '#d8e8f8'; g.shadowBlur = 0;
    g.fillText(`Race the Lab · Retina · ${done} of ${tags.length} cells completed by Pyr players`, 18 * k, out.height - 15 * k);
    const blob = await new Promise<Blob | null>(res => out.toBlob(res, 'image/png'));
    if (!blob) throw new Error('no picture');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'pyr-science-fair.png';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    label.textContent = 'Saved';
  } catch (e) {
    console.warn('[science fair] screenshot:', e);
    label.textContent = 'Try again';
  } finally {
    for (const el of marked) el.removeAttribute(CAPTURE_SKIP);
    setTimeout(() => { if (btn.isConnected) { btn.disabled = false; label.textContent = 'Screenshot'; } }, 1600);
  }
}

/** The ship comes through its portal, parks, then flies low over each cell
 *  body in turn (nearest first) and parks again at the side. */
async function flyOver(somas: V3[]) {
  const nm = nmPerUnit()!;
  // the labels all drop anyway, should anything hold the ship up
  const fallback = setTimeout(() => { if (active) tags.forEach((t, k) => setTimeout(() => { if (active) drop(t); }, k * 90)); }, 30_000);
  try {
    setCameoSize(CAMEO_FRAC, true);
    void flyStarship(undefined, true, CAMEO).catch(() => { /* the labels drop on their own */ });
    // out of its portal and straight on to the cells, one smooth curve: it no
    // longer glides down to park first and then swings round (Ames 2026-12-02:
    // "it goes up then down then swoops through the cells, can you smooth it")
    const t0 = performance.now();
    for (let k = 0; k < 80 && active && (!starshipAt() || performance.now() - t0 < 2600); k++) await new Promise(r => setTimeout(r, 100));
    if (!active) return;
    const ship = starshipAt(), cam = cameraAxes(nm);
    if (!ship || !cam) { tags.forEach(drop); return; }
    // the route as it was (nearest first), from the bottom right cell, where
    // the ship used to park: out of the portal it curves down and left
    // straight into it, no stop and no swing round (Ames 2026-12-02: "the
    // original route through cells was good", "it's just the entrance")
    const sx = (q: number[]) => q[0] * cam.right[0] + q[1] * cam.right[1] + q[2] * cam.right[2];
    const sy = (q: number[]) => q[0] * cam.up[0] + q[1] * cam.up[1] + q[2] * cam.up[2];
    const left = somas.map((_, i) => i), order: number[] = [];
    let first = 0;
    left.forEach((i, k) => { if (sx(somas[i]) - sy(somas[i]) > sx(somas[left[first]]) - sy(somas[left[first]])) first = k; });
    order.push(left.splice(first, 1)[0]);
    let at: V3 = somas[order[0]];
    while (left.length) {
      let best = 0, bd = Infinity;
      left.forEach((i, k) => { const d = Math.hypot(somas[i][0] - at[0], somas[i][1] - at[1]); if (d < bd) { bd = d; best = k; } });
      const i = left.splice(best, 1)[0]; order.push(i); at = somas[i];
    }
    const lift = cam.toEye.map(x => x * FLY_ABOVE);
    const route = order.map(i => somas[i].map((x, k) => x + lift[k]));
    let len = 0;
    for (let k = 1; k < route.length; k++) len += Math.hypot(route[k][0] - route[k - 1][0], route[k][1] - route[k - 1][1], route[k][2] - route[k - 1][2]);
    starshipHop(route, Math.max(12, Math.min(22, len / 160_000)), undefined, {noTurn: true});
    for (let k = 0; k < 300 && active && starshipEta() > 0; k++) await new Promise(r => setTimeout(r, 100));
    if (!active) return;
    tags.forEach(drop);
    dockStarship(0.62, -0.3, 2600);
  } finally { clearTimeout(fallback); }
}

/** Take it all away and put the player's view back (restore: false when the
 *  dataset itself has gone). */
export function endScienceFair(restore = true) {
  if (!active && !tags.length && !hud) return;
  active = false;
  cancelAnimationFrame(raf); cancelAnimationFrame(camRaf);
  if (onKey) { window.removeEventListener('keydown', onKey, true); onKey = null; }
  for (const t of tags) t.el.remove();
  tags = [];
  leads?.remove(); leads = null;
  layer?.remove(); layer = null;
  hud?.remove(); hud = null;
  clearStarship();
  setCameoSize();
  const s = saved, v = viewerNow();
  saved = null;
  if (!restore || !s || !v) return;
  try {
    const group = s.ml.layer.displayState.segmentationGroupState.value;
    const colorMap = s.ml.layer.displayState.segmentationColorGroupState?.value?.segmentStatedColors;
    if (colorMap) for (const [root, was] of s.colors) {
      const seg = Uint64.parseString(root);
      try { if (was === undefined) colorMap.delete(seg); else setStatedColor(colorMap, seg, was); } catch { /* leave it */ }
    }
    group.visibleSegments.clear();
    for (const id of s.segments) group.visibleSegments.add(Uint64.parseString(id));
    if (s.layout) v.layout.restoreState(s.layout);
    v.navigationState.position.value = s.pos;
    v.projectionScale.value = s.scale;
    v.projectionOrientation.restoreState(s.orient);
    if (s.axis !== null) v.showAxisLines.value = s.axis;
    if (s.boxes !== null) v.showDefaultAnnotations.value = s.boxes;
  } catch (e) { console.warn('[science fair] could not put the view back:', e); }
}

let styled = false;
function ensureStyle() {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = `
/* the Mind Control cell tags (nge-sig-tag), taller: name, type, status */
.ng-extend.nge-fair-tag { --c: #7fe0ff; position: fixed; z-index: 9400; display: grid; justify-items: start; gap: 1px; margin: 0; padding: 4px 9px 5px 8px; max-width: 190px; height: auto; min-width: 0;
  border: 1px solid color-mix(in srgb, var(--c) 70%, transparent); border-radius: 4px; background: rgba(6, 12, 28, 0.8); color: var(--c); cursor: pointer; text-align: left; text-transform: none; box-shadow: none;
  font: 600 10px/1.3 'Inter', Roboto, sans-serif; letter-spacing: 0; white-space: nowrap;
  opacity: 0; pointer-events: none; transform: translateY(-26px) scale(0.85); }
.ng-extend.nge-fair-tag { --s: #7fe0ff; } .ng-extend.nge-fair-tag--done { --s: #ffd36e; } .ng-extend.nge-fair-tag--held { --s: #c9a6ff; }
.ng-extend.nge-fair-tag--in { opacity: 1; pointer-events: auto; transform: none; animation: nge-fair-drop 0.55s cubic-bezier(.2, 1.4, .4, 1); }
@keyframes nge-fair-drop { 0% { opacity: 0; transform: translateY(-26px) scale(0.85); } 60% { opacity: 1; } 100% { transform: none; } }
.ng-extend.nge-fair-tag .nm { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font: 700 11px/1.3 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.06em; text-shadow: 0 0 6px color-mix(in srgb, var(--c) 60%, transparent); }
.ng-extend.nge-fair-tag .was { color: #c9dcf0; font-weight: 500; }
.ng-extend.nge-fair-tag .ty { color: #9fe6ff; }
.ng-extend.nge-fair-tag .st { display: inline-flex; align-items: center; gap: 5px; color: #e4eefa; }
.ng-extend.nge-fair-tag .sd { display: none; }
/* zoomed out: just the name, with its status dot; the rest on hover */
.ng-extend.nge-fair-tag--compact { padding: 2px 8px 3px 7px; }
.ng-extend.nge-fair-tag--compact .nm { display: inline-flex; align-items: center; gap: 5px; font-size: 10px; }
.ng-extend.nge-fair-tag--compact .sd { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--s); box-shadow: 0 0 6px var(--s); }
.ng-extend.nge-fair-tag--compact:not(:hover):not(:focus-visible) .was, .ng-extend.nge-fair-tag--compact:not(:hover):not(:focus-visible) .ty, .ng-extend.nge-fair-tag--compact:not(:hover):not(:focus-visible) .st { display: none; }
.ng-extend.nge-fair-tag--compact:hover .sd, .ng-extend.nge-fair-tag--compact:focus-visible .sd { display: none; }
.ng-extend.nge-fair-tag .st i { width: 6px; height: 6px; border-radius: 50%; background: var(--s); box-shadow: 0 0 6px var(--s); }
.ng-extend.nge-fair-tag--done .st { color: #ffe3a3; } .ng-extend.nge-fair-tag--held .st { color: #dcc9ff; }
.ng-extend.nge-fair-tag .who { color: #c9dcf0; font-weight: 500; }
.ng-extend.nge-fair-tag:hover, .ng-extend.nge-fair-tag:focus-visible { z-index: 9401; background: rgba(10, 24, 50, 0.94); box-shadow: 0 0 12px color-mix(in srgb, var(--c) 50%, transparent); outline: none; }
/* 3: just over the view (.neuroglancer-viewer is 2), under every box of the game */
.ng-extend.nge-fair-layer { position: fixed; inset: 0; z-index: 3; pointer-events: none; }
.ng-extend.nge-fair-leads { position: fixed; inset: 0; width: 100vw; height: 100vh; z-index: 9399; pointer-events: none; }
.ng-extend.nge-fair-leads line { stroke-width: 1; stroke-dasharray: 3 3; opacity: 0.8; }
.ng-extend.nge-fair-leads circle { filter: drop-shadow(0 0 4px currentColor); }
/* one line (Ames 2026-12-02): left: 50% left it only half the screen to fit in, so it wrapped */
.ng-extend.nge-fair-hud { position: fixed; left: 50%; bottom: 74px; transform: translateX(-50%); z-index: 9402; display: flex; align-items: center; gap: 16px; flex-wrap: nowrap; white-space: nowrap; width: max-content; justify-content: center;
  max-width: calc(100vw - 24px); box-sizing: border-box; padding: 9px 12px 9px 18px; color: #e9f2ff; font: 500 12.5px/1 Roboto, Inter, sans-serif;
  /* a hologram plate: cut corners, a fine cyan rim, scan lines, a slow light along the top (the intro panels' look) */
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  background: repeating-linear-gradient(0deg, rgba(126, 224, 255, 0.06) 0 1px, transparent 1px 3px), linear-gradient(160deg, rgba(30, 110, 200, 0.42), rgba(8, 30, 80, 0.62) 60%, rgba(30, 60, 150, 0.5));
  backdrop-filter: blur(6px); animation: nge-fair-hud-in 0.5s cubic-bezier(.2, .8, .2, 1); }
.ng-extend.nge-fair-hud::before { content: ''; position: absolute; inset: 0; padding: 1px; pointer-events: none; clip-path: inherit;
  background: linear-gradient(135deg, rgba(126, 224, 255, 0.9), rgba(126, 224, 255, 0.25) 40%, rgba(180, 150, 255, 0.7));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
.ng-extend.nge-fair-hud::after { content: ''; position: absolute; left: 0; top: 0; height: 1px; width: 30%; pointer-events: none;
  background: linear-gradient(90deg, transparent, #c9f6ff, transparent); animation: nge-fair-sweep 4s ease-in-out infinite; }
@keyframes nge-fair-sweep { 0% { transform: translateX(-100%); } 60%, 100% { transform: translateX(380%); } }
@keyframes nge-fair-hud-in { from { opacity: 0; transform: translate(-50%, 12px); } }
.nge-fair-title { display: inline-flex; align-items: center; gap: 7px; font: 700 12px/1 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #bff1ff; text-shadow: 0 0 8px rgba(126, 224, 255, 0.8); white-space: nowrap; }
.nge-fair-pyr { width: 18px; height: 18px; object-fit: contain; filter: drop-shadow(0 0 5px rgba(126, 224, 255, 0.8)); }
.nge-fair-sum { display: inline-flex; align-items: center; gap: 7px; flex-wrap: nowrap; color: rgba(210, 232, 250, 0.85); font: 500 12px/1 Roboto, Inter, sans-serif; }
.nge-fair-sum b { color: #fff; font: 700 13px/1 ui-monospace, 'Cascadia Code', monospace; }
.nge-fair-sum:empty { display: none; }
.nge-fair-drop { color: #9fe6ff; font: 600 11px/1 ui-monospace, 'Cascadia Code', monospace; letter-spacing: 0.06em; }
.nge-fair-btns { display: inline-flex; align-items: center; gap: 6px; }
/* cut-corner keys, text in the middle (Ames 2026-12-02: "the button text is not vertically aligned") */
.ng-extend.nge-fair-hud .nge-fair-btn { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; height: 28px; min-width: 0; margin: 0; padding: 0 14px; border-radius: 0; cursor: pointer;
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  font: 700 10.5px/1 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.1em; text-transform: uppercase; vertical-align: middle;
  color: #dff7ff; border: 0; background: linear-gradient(180deg, rgba(126, 224, 255, 0.22), rgba(40, 110, 200, 0.18)); box-shadow: inset 0 0 0 1px rgba(126, 224, 255, 0.55); transition: background 0.15s, color 0.15s; }
.ng-extend.nge-fair-hud .nge-fair-btn:hover, .ng-extend.nge-fair-hud .nge-fair-btn:focus-visible { color: #fff; background: linear-gradient(180deg, rgba(126, 224, 255, 0.42), rgba(40, 110, 200, 0.34)); box-shadow: inset 0 0 0 1px #9fefff, 0 0 10px rgba(126, 224, 255, 0.5); outline: none; }
.ng-extend.nge-fair-hud .nge-fair-shot, .ng-extend.nge-fair-hud .nge-fair-share { gap: 6px; }
.ng-extend.nge-fair-hud .nge-fair-share svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.ng-extend.nge-fair-hud .nge-fair-shot svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linejoin: round; }
.ng-extend.nge-fair-hud .nge-fair-btn:disabled { opacity: 0.7; cursor: wait; }
.ng-extend.nge-fair-hud .nge-fair-done { color: #ffe3a3; background: linear-gradient(180deg, rgba(255, 211, 110, 0.24), rgba(200, 140, 40, 0.16)); box-shadow: inset 0 0 0 1px rgba(255, 211, 110, 0.65); }
.ng-extend.nge-fair-hud .nge-fair-done:hover, .ng-extend.nge-fair-hud .nge-fair-done:focus-visible { color: #fff; background: linear-gradient(180deg, rgba(255, 211, 110, 0.42), rgba(200, 140, 40, 0.3)); box-shadow: inset 0 0 0 1px #ffd36e, 0 0 10px rgba(255, 211, 110, 0.5); }
@media (prefers-reduced-motion: reduce) { .ng-extend.nge-fair-hud, .ng-extend.nge-fair-hud::after { animation: none; } }
@media (max-width: 1100px) { .ng-extend.nge-fair-hud { flex-wrap: wrap; white-space: normal; } }
@media (max-width: 700px) { .ng-extend.nge-fair-tag { max-width: 140px; } .ng-extend.nge-fair-tag .was, .ng-extend.nge-fair-tag .who { display: none; } .ng-extend.nge-fair-hud { bottom: 84px; gap: 8px; } }
/* phones (Ames 2026-12-02: "make sure it will work on a small screen"): the whole
   width, title and counts on top, the five keys in a grid below, none cut off */
@media (max-width: 600px) {
  .ng-extend.nge-fair-hud { left: 8px; right: 8px; width: auto; max-width: none; transform: none; bottom: 96px; display: grid; grid-template-columns: 1fr; gap: 8px; padding: 10px 10px 10px 14px; animation-name: nge-fair-hud-in-phone; }
  .ng-extend.nge-fair-hud .nge-fair-sum { grid-column: 1 / -1; flex-wrap: wrap; justify-content: flex-start; gap: 4px 7px; font-size: 11.5px; white-space: nowrap; }
  /* one row (Ames 2026-12-02: "fewer buttons on phone - 1 row"): Share, a camera, Done */
  .ng-extend.nge-fair-hud .nge-fair-btns { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr auto 1fr; gap: 6px; }
  .ng-extend.nge-fair-hud .nge-fair-back { display: none; }
  .ng-extend.nge-fair-hud .nge-fair-shot { width: 44px; padding: 0; }
  .ng-extend.nge-fair-hud .nge-fair-shot .nge-fair-lbl { display: none; }
  .ng-extend.nge-fair-hud .nge-fair-shot svg { width: 18px; height: 18px; }
  .ng-extend.nge-fair-hud .nge-fair-btn { padding: 0 6px; font-size: 10px; letter-spacing: 0.06em; }
}
@keyframes nge-fair-hud-in-phone { from { opacity: 0; transform: translateY(12px); } }
@media (prefers-reduced-motion: reduce) { .ng-extend.nge-fair-tag--in { animation: none; } }
`;
  document.head.appendChild(st);
}
