/**
 * My Notes, a prototype (Ames 2026-12-18, from Iliyan Georgiev's report 783
 * and Celia D's note on it): a small box of the player's own notes. Each note
 * can keep a view, its layers, points and camera, so a player can switch
 * between jobs in one tab: going to a note first keeps the view you are
 * leaving in the note you were on.
 *
 * Kept in this browser, per account. Notes only bring back a view: a quest's
 * Submit stays with that quest, so nothing is sent from here.
 */
import { reactive } from 'vue';
import { canonicalDataset, currentDatasetTag, findDatasetByCanonical, switchToDataset } from '../datasets';
import { useProofreadingBackendStore } from '../store';
import { flyToItem, writeItem, type NoteItem } from './note_items';

export interface MyNote {
  id: string;
  title: string;
  text: string;
  /** Canonical dataset tag of the kept view. */
  dataset: string;
  /** The viewer's state, as viewer.state.toJSON() gives it. */
  view: any | null;
  savedAt: string;
}

export const MAX_NOTES = 30;
export const MAX_TEXT = 500;

export const notes = reactive({
  open: false,
  list: [] as MyNote[],
  /** The note whose view is on screen, if any: its view is kept when you go to another. */
  activeId: '' as string,
  busy: false,
  msg: '',
});

const viewer = (): any => (window as any).viewer;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let loadedFor = '';
const keyFor = (uid: string) => `nge_my_notes_v1_${uid || 'guest'}`;

function userId(): string {
  try { return useProofreadingBackendStore().userId || ''; } catch { return ''; }
}

export function loadNotes() {
  const uid = userId();
  if (loadedFor === keyFor(uid)) return;
  loadedFor = keyFor(uid);
  let saved: any = null;
  try { saved = JSON.parse(localStorage.getItem(loadedFor) || 'null'); } catch { /* start empty */ }
  notes.list = Array.isArray(saved?.list) ? saved.list.filter((n: any) => n && typeof n.id === 'string') : [];
  notes.activeId = typeof saved?.activeId === 'string' ? saved.activeId : '';
}

function persist(): boolean {
  if (!loadedFor) loadNotes();
  try {
    localStorage.setItem(loadedFor, JSON.stringify({ list: notes.list, activeId: notes.activeId }));
    return true;
  } catch {
    say('This browser is out of room for notes. Remove a view you no longer need.');
    return false;
  }
}

let msgTimer: ReturnType<typeof setTimeout> | null = null;
function say(m: string) {
  notes.msg = m;
  if (msgTimer) clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { notes.msg = ''; }, 4000);
}

export function datasetName(tag: string): string {
  const ds: any = findDatasetByCanonical(canonicalDataset(tag));
  return ds?.shortLabel || ds?.name || tag || '';
}

function currentView(): any | null {
  try { return viewer()?.state?.toJSON() ?? null; } catch { return null; }
}

/** A new note, keeping the view on screen. */
export function addNote(): MyNote | null {
  loadNotes();
  if (notes.list.length >= MAX_NOTES) { say(`Up to ${MAX_NOTES} notes. Remove one to add another.`); return null; }
  const tag = currentDatasetTag();
  const n: MyNote = {
    id: newId(),
    title: `${datasetName(tag)} note ${notes.list.filter(x => x.dataset === tag).length + 1}`,
    text: '',
    dataset: tag,
    view: currentView(),
    savedAt: new Date().toISOString(),
  };
  notes.list.unshift(n);
  notes.activeId = n.id;
  persist();
  return n;
}

/** Keep the view on screen in this note. */
export function keepViewIn(n: MyNote, quiet = false) {
  const view = currentView();
  if (!view) { say('The view is not ready yet.'); return; }
  n.view = view;
  n.dataset = currentDatasetTag();
  n.savedAt = new Date().toISOString();
  notes.activeId = n.id;
  if (persist() && !quiet) say(`View kept in "${n.title}".`);
}

export function editNote(n: MyNote, patch: { title?: string; text?: string }) {
  if (patch.title !== undefined) n.title = patch.title.slice(0, 60) || n.title;
  if (patch.text !== undefined) n.text = patch.text.slice(0, MAX_TEXT);
  persist();
}

export function removeNote(n: MyNote) {
  notes.list = notes.list.filter(x => x.id !== n.id);
  if (notes.activeId === n.id) notes.activeId = '';
  persist();
}

export function moveNote(n: MyNote, by: number) {
  const i = notes.list.indexOf(n);
  const j = i + by;
  if (i < 0 || j < 0 || j >= notes.list.length) return;
  notes.list.splice(i, 1);
  notes.list.splice(j, 0, n);
  persist();
}

/**
 * Go to a note's view. The view you are leaving is kept first in the note you
 * were on, so coming back finds it as you left it.
 */
export async function goToNote(n: MyNote) {
  if (!n.view || notes.busy) return;
  const v0 = viewer();
  if (!v0?.state) { say('The viewer is not ready yet.'); return; }
  notes.busy = true;
  try {
    const from = notes.list.find(x => x.id === notes.activeId);
    if (from && from.id !== n.id) keepViewIn(from, true);
    const want = canonicalDataset(n.dataset);
    if (want && canonicalDataset(currentDatasetTag()) !== want) {
      const ds = findDatasetByCanonical(want);
      if (!ds) { say('This note is on a dataset this version of Pyr does not have.'); return; }
      say(`Switching to ${datasetName(want)}`);
      const ok = await switchToDataset(ds, { forJump: true });
      if (!ok) { say('Could not switch dataset.'); return; }
      for (let i = 0; i < 40 && canonicalDataset(currentDatasetTag()) !== want; i++) await new Promise(r => setTimeout(r, 250));
      if (canonicalDataset(currentDatasetTag()) !== want) { say('Still switching. Try again in a moment.'); return; }
      for (let i = 0; i < 40 && !viewer()?.state; i++) await new Promise(r => setTimeout(r, 250));
      await new Promise(r => setTimeout(r, 800));   // the new dataset's layers settle first
    }
    viewer().state.restoreState(n.view);
    notes.activeId = n.id;
    persist();
    say(from && from.id !== n.id ? `Kept your view in "${from.title}". Now on "${n.title}".` : `Now on "${n.title}".`);
  } catch (e: any) {
    console.warn('[my notes] could not open the view:', e);
    say('Could not open that view.');
  } finally {
    notes.busy = false;
  }
}

/** Go to a cell or annotation with a note: its job's view first, if that is not on screen. */
export async function goToItem(n: MyNote, item: NoteItem) {
  if (notes.busy) return;
  if (n.id !== notes.activeId) {
    await goToNote(n);
    if (notes.activeId !== n.id) return;   // it said why
  }
  if (await flyToItem(item) === 'no') {
    say(item.kind === 'cell' ? 'That cell has not loaded. Try again in a moment.' : 'That annotation is not in this view anymore.');
  }
}

/** Write a note on a cell or annotation on screen, and keep it in the job's view. */
export function saveItem(n: MyNote, item: NoteItem, text: string): boolean {
  if (n.id !== notes.activeId) return false;
  if (!writeItem(item, text)) { say('That could not be saved: it is not in this view anymore.'); return false; }
  keepViewIn(n, true);
  return true;
}

export function openNotes() { loadNotes(); notes.open = true; }
export function toggleNotes() { loadNotes(); notes.open = !notes.open; }
