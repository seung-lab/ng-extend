/**
 * The notes inside a view (Ames 2026-12-20, "the notes should be on each cell
 * / annotations etc"): what the player wrote on a cell (its Δ menu, Your note)
 * and on an annotation (its description). My Notes lists them under the job
 * they belong to. They are the same notes, read from where they already live
 * and written back there: nothing is stored twice.
 */
import { Uint64 } from 'neuroglancer/util/uint64';
import * as matrix from 'neuroglancer/util/matrix';
import { NOTE_MAX_LENGTH } from 'neuroglancer/ui/nge_segment_notes';

export const ITEM_MAX = NOTE_MAX_LENGTH;

export interface NoteItem {
  key: string;
  kind: 'cell' | 'mark';
  layer: string;
  /** The cell's ID or the annotation's id. */
  id: string;
  /** "Cell …4821", "Point". */
  label: string;
  text: string;
}

const viewer = (): any => (window as any).viewer;
const isSeg = (l: any) => l?.ngeNotes && l?.displayState?.segmentationGroupState;
/** Highlight strokes and their start and end: drawn by a tool, not notes. */
const drawnByTool = (id: string) => /^hl[_-]/.test(id);
const KIND: Record<string, string> = {
  point: 'Point', line: 'Line', axis_aligned_bounding_box: 'Box', ellipsoid: 'Sphere', polyline: 'Line',
};

const cellItem = (layer: string, id: string, text: string): NoteItem =>
  ({ key: `c:${layer}:${id}`, kind: 'cell', layer, id, label: `Cell …${id.slice(-4)}`, text });
const markItem = (layer: string, a: any, text: string): NoteItem =>
  ({ key: `a:${layer}:${a.id}`, kind: 'mark', layer, id: String(a.id), label: KIND[a.type] ?? 'Mark', text });

function fromLayers(layers: { name: string; notes: any; annotations: any }[]): NoteItem[] {
  const cells: NoteItem[] = [], marks: NoteItem[] = [];
  for (const l of layers) {
    if (l.notes && typeof l.notes === 'object') {
      for (const [id, text] of Object.entries(l.notes)) if (typeof text === 'string' && text) cells.push(cellItem(l.name, id, text));
    }
    if (Array.isArray(l.annotations)) {
      for (const a of l.annotations) {
        const text = typeof a?.description === 'string' ? a.description.trim() : '';
        if (text && a.id && !drawnByTool(String(a.id))) marks.push(markItem(l.name, a, text));
      }
    }
  }
  return [...cells, ...marks];
}

/** The notes in a kept view. */
export function itemsInView(view: any): NoteItem[] {
  const layers = Array.isArray(view?.layers) ? view.layers : [];
  return fromLayers(layers.map((l: any) => ({ name: String(l?.name ?? ''), notes: l?.ngeNotes, annotations: l?.annotations })));
}

const managed = (name: string) => (viewer()?.layerManager?.managedLayers ?? []).find((m: any) => m.name === name);

function liveNotes(layer: any) {
  if (!isSeg(layer)) return undefined;
  const { selectedSegments } = layer.displayState.segmentationGroupState.value;
  const u = new Uint64();
  return layer.ngeNotes.toJSON((id: string) => u.tryParseString(id) && selectedSegments.has(u));
}

/** The notes on screen now. Read from the layers, so no whole view is written out. */
export function itemsOnScreen(): NoteItem[] {
  try {
    return fromLayers((viewer()?.layerManager?.managedLayers ?? []).map((m: any) =>
      ({ name: m.name, notes: liveNotes(m.layer), annotations: m.layer?.localAnnotations?.toJSON?.() })));
  } catch { return []; }
}

export interface Pick { item: NoteItem; group: string }
const MAX_PICKS = 200;
/** Cells and annotations on screen with no note yet, to write one on. */
export function withoutNotes(): Pick[] {
  const out: Pick[] = [];
  try {
    for (const m of viewer()?.layerManager?.managedLayers ?? []) {
      const l = m.layer;
      let n = 0;
      if (isSeg(l)) {
        const group = l.displayState.segmentationGroupState.value;
        // The cells showing first, as in the Seg panel.
        const ids = new Set<string>();
        for (const set of [group.visibleSegments, group.selectedSegments]) for (const s of set) { ids.add(String(s)); if (ids.size >= MAX_PICKS) break; }
        for (const id of ids) if (!l.ngeNotes.get(id)) out.push({ group: `Cells in ${m.name}`, item: { ...cellItem(m.name, id, ''), label: `Cell ${id}` } });
      }
      const anns = l?.localAnnotations?.toJSON?.() ?? [];
      for (let i = anns.length - 1; i >= 0 && n < MAX_PICKS; i--) {   // newest first
        const a = anns[i];
        if (a.description?.trim() || drawnByTool(String(a.id))) continue;
        const at = (a.point ?? a.center ?? a.pointA ?? a.points?.[0])?.slice(0, 3).map((v: number) => Math.round(v)).join(', ');
        const it = markItem(m.name, a, '');
        out.push({ group: m.name, item: { ...it, label: at ? `${it.label} at ${at}` : it.label } });
        n++;
      }
    }
  } catch { /* a layer is still loading */ }
  return out;
}

/** Write a note where it lives. Empty text removes the note, never the cell or the annotation. */
export function writeItem(item: NoteItem, text: string): boolean {
  const layer = managed(item.layer)?.layer;
  if (!layer) return false;
  const clean = text.trim().slice(0, Math.max(ITEM_MAX, item.text.length));
  if (item.kind === 'cell') {
    if (!isSeg(layer)) return false;
    layer.ngeNotes.set(item.id, clean);
    return true;
  }
  const src = layer.localAnnotations;
  if (!src || src.readonly || !src.get(item.id)) return false;
  const ref = src.getReference(item.id);
  try {
    src.update(ref, { ...ref.value, description: clean || undefined });
    src.commit(ref);
  } finally { ref.dispose(); }
  return true;
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Where an annotation is: its point, or its middle. */
function middle(a: any): number[] | null {
  if (a.point) return Array.from(a.point as Float32Array);
  if (a.center) return Array.from(a.center as Float32Array);
  const [p, q] = a.pointA ? [a.pointA, a.pointB] : [a.points?.[0], a.points?.[1]];
  if (!p) return null;
  return Array.from(p as Float32Array, (v: number, i) => (q ? (v + q[i]) / 2 : v));
}

function flyToMark(item: NoteItem): boolean {
  const layer = managed(item.layer)?.layer;
  const a = layer?.localAnnotations?.get(item.id);
  const state = (layer?.annotationStates?.states ?? []).find((s: any) => s.source === layer.localAnnotations);
  const ct = state?.chunkTransform?.value;
  const c = a && middle(a);
  if (!c || !ct || ct.error !== undefined) return false;
  const rank = ct.layerRank;
  const at = new Float32Array(rank);
  matrix.transformPoint(at, ct.chunkToLayerTransform, rank + 1, Float32Array.from(c), rank);
  layer.selectAnnotation(state, item.id, true);
  layer.setLayerPosition(ct.modelTransform, at);
  return true;
}

function flyToCell(item: NoteItem): boolean {
  const layer = managed(item.layer)?.layer;
  const group = layer?.displayState?.segmentationGroupState?.value;
  if (!group) return false;
  const seg = Uint64.parseString(item.id);
  if (!group.visibleSegments.has(seg)) group.visibleSegments.add(seg);
  // Its place is known once some of its shape has loaded.
  if (!(layer.renderLayers ?? []).some((r: any) => { try { return r.getObjectPosition?.(seg) !== undefined; } catch { return false; } })) return false;
  layer.moveToSegment(seg);
  return true;
}

let flight = 0;
/** Go to the cell or annotation, waiting up to 8 s for it to load. 'stopped' if another was clicked meanwhile. */
export async function flyToItem(item: NoteItem): Promise<'ok' | 'stopped' | 'no'> {
  const mine = ++flight;
  for (let i = 0; i < 32; i++) {
    try { if (item.kind === 'cell' ? flyToCell(item) : flyToMark(item)) return 'ok'; } catch { /* still loading */ }
    await wait(250);
    if (mine !== flight) return 'stopped';
  }
  return 'no';
}
