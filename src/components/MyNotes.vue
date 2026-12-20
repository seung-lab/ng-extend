<script setup lang="ts">
/** My Notes, a prototype (util/my_notes.ts): notes that keep a view, to switch jobs in one tab. */
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { notes, loadNotes, addNote, keepViewIn, editNote, removeNote, moveNote, goToNote, goToItem, saveItem, datasetName, openNotes, MAX_TEXT, type MyNote } from '../util/my_notes';
import { itemsInView, itemsOnScreen, withoutNotes, ITEM_MAX, type NoteItem, type Pick } from '../util/note_items';
import { useProofreadingBackendStore } from '../store';

const backendStore = useProofreadingBackendStore();
// Notes are per account: load again when the sign-in changes.
watch(() => backendStore.userId, () => loadNotes(), { immediate: true });
const onOpen = () => openNotes();
onMounted(() => document.addEventListener('nge:open-notes', onOpen));
onUnmounted(() => document.removeEventListener('nge:open-notes', onOpen));

const help = ref(false);
/** A removal asks once, in the row. */
const confirmId = ref('');

function when(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
const onTitle = (n: MyNote, e: Event) => editNote(n, { title: (e.target as HTMLInputElement).value.trim() });
const onText = (n: MyNote, e: Event) => editNote(n, { text: (e.target as HTMLTextAreaElement).value });
function onAdd() {
  const n = addNote();
  if (n) void nextTick(() => (document.querySelector(`[data-note="${n.id}"] textarea`) as HTMLTextAreaElement | null)?.focus());
}

// The notes on each job's cells and annotations: read live for the job on
// screen, from the kept view for the others.
const live = shallowRef<NoteItem[]>([]);
const kept = computed(() => {
  const m: Record<string, NoteItem[]> = {};
  for (const n of notes.list) if (n.id !== notes.activeId) m[n.id] = itemsInView(n.view);
  return m;
});
const FEW = 5;
const showAll = ref<Record<string, boolean>>({});
const allItems = (n: MyNote) => (n.id === notes.activeId ? live.value : kept.value[n.id] ?? []);
const items = (n: MyNote) => (showAll.value[n.id] ? allItems(n) : allItems(n).slice(0, FEW));
let timer: ReturnType<typeof setTimeout> | null = null;
let stopWatching: (() => void) | null = null;
const readLive = () => { live.value = itemsOnScreen(); };
/** Only while the box is open, and at most a few times a second. */
function soon() { if (timer === null) timer = setTimeout(() => { timer = null; readLive(); }, 300); }
watch(() => notes.open, open => {
  stopWatching?.();
  stopWatching = null;
  if (!open) return;
  readLive();
  stopWatching = (window as any).viewer?.state?.changed?.add(soon) ?? null;
}, { immediate: true });
watch(() => notes.activeId, readLive);
onUnmounted(() => { stopWatching?.(); if (timer) clearTimeout(timer); });

/** The one note being written, in the job on screen. */
const editing = ref<NoteItem | null>(null);
const draft = ref('');
function edit(item: NoteItem) {
  editing.value = item;
  draft.value = item.text;
  void nextTick(() => box.value?.querySelector<HTMLTextAreaElement>('.nge-notes-edit textarea')?.focus());
}
function saveEdit(n: MyNote) {
  const item = editing.value;
  if (!item || (saveItem(n, item, draft.value) === false)) return;
  editing.value = null;
  readLive();
}
watch(() => notes.activeId, () => { editing.value = null; });
/** Choosing what a new note goes on. */
const picks = ref<Pick[] | null>(null);
const pickGroups = computed(() => {
  const m = new Map<string, Pick[]>();
  for (const p of picks.value ?? []) m.set(p.group, [...(m.get(p.group) ?? []), p]);
  return [...m];
});
watch(() => notes.activeId, () => { picks.value = null; });
function onPick(e: Event) {
  const hit = picks.value?.find(p => p.item.key === (e.target as HTMLSelectElement).value);
  picks.value = null;
  if (hit) edit(hit.item);
}

// Drag the box by its head, kept on screen. It stays where you left it.
const POS_KEY = 'nge_my_notes_pos';
const box = ref<HTMLElement | null>(null);
const pos = ref<{ left: number; top: number } | null>((() => {
  try { const v = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); return Number.isFinite(v?.left) && Number.isFinite(v?.top) ? v : null; } catch { return null; }
})());
function keepOnScreen(left: number, top: number) {
  const r = box.value?.getBoundingClientRect();
  return {
    left: Math.max(0, Math.min(left, window.innerWidth - (r?.width ?? 300))),
    top: Math.max(0, Math.min(top, window.innerHeight - 40)),
  };
}
function startDrag(e: MouseEvent) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button') || !box.value) return;
  e.preventDefault();
  const r = box.value.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  const move = (m: MouseEvent) => { pos.value = keepOnScreen(m.clientX - dx, m.clientY - dy); };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    try { localStorage.setItem(POS_KEY, JSON.stringify(pos.value)); } catch { /* blocked */ }
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}
watch(() => notes.open, open => { if (open && pos.value) void nextTick(() => { pos.value = keepOnScreen(pos.value!.left, pos.value!.top); }); });
</script>

<template>
  <div v-if="notes.open" ref="box" class="nge-notes" :style="pos ? { left: pos.left + 'px', top: pos.top + 'px' } : undefined" @keydown.stop @keyup.stop @keypress.stop>
    <div class="nge-notes-head" title="Drag to move" @mousedown="startDrag">
      <span class="nge-notes-title">My Notes <span class="nge-notes-tag">prototype</span></span>
      <button type="button" class="nge-notes-info" :class="{ 'nge-notes-info--on': help }" :aria-expanded="help" title="How this works" @click="help = !help">i</button>
      <button type="button" class="nge-notes-x" aria-label="Close" @click="notes.open = false">×</button>
    </div>

    <div v-if="help" class="nge-notes-help">
      <p>Write down what you're working on, and keep the view with it: layers, points and where you are.</p>
      <p><b>Go</b> brings a note's view back in this tab. Your current view is kept first in the note you were on, so you can switch between jobs and come back to each one as you left it.</p>
      <p>Notes you write on cells and annotations are listed under the job they belong to. Click one to go to it. The pencil changes it, here and where you wrote it.</p>
      <p><b>Keep view</b> saves the view on screen in that note. Quests still submit from their own Submit button.</p>
    </div>

    <button type="button" class="nge-notes-btn nge-notes-btn--wide" :disabled="notes.busy" @click="onAdd">+ New note, with this view</button>

    <div v-if="!notes.list.length" class="nge-notes-empty">No notes yet. Add one for the job you're on, then add another when you switch.</div>

    <div v-for="(n, i) in notes.list" :key="n.id" class="nge-notes-card" :class="{ 'nge-notes-card--on': n.id === notes.activeId }" :data-note="n.id">
      <div class="nge-notes-row">
        <input class="nge-notes-name" :value="n.title" maxlength="60" aria-label="Note title" @change="onTitle(n, $event)" />
        <button type="button" class="nge-notes-arrow" :disabled="i === 0" aria-label="Move up" title="Move up" @click="moveNote(n, -1)">▲</button>
        <button type="button" class="nge-notes-arrow" :disabled="i === notes.list.length - 1" aria-label="Move down" title="Move down" @click="moveNote(n, 1)">▼</button>
      </div>
      <textarea class="nge-notes-text" :value="n.text" :maxlength="MAX_TEXT" rows="2" placeholder="What to do next…" aria-label="Note" @change="onText(n, $event)"></textarea>
      <ul v-if="allItems(n).length" class="nge-notes-items">
        <li v-for="it in items(n)" :key="it.key" class="nge-notes-item">
          <button type="button" class="nge-notes-line" :disabled="notes.busy" :title="it.text" @click="goToItem(n, it)">
            <span class="nge-notes-kind" :class="'nge-notes-kind--' + it.kind">{{ it.label }}</span> {{ it.text }}
          </button>
          <button v-if="n.id === notes.activeId" type="button" class="nge-notes-x nge-notes-pencil" :aria-label="'Change the note on ' + it.label" title="Change this note" @click="edit(it)">✎</button>
        </li>
        <li v-if="allItems(n).length > FEW">
          <button type="button" class="nge-notes-more" @click="showAll = { ...showAll, [n.id]: !showAll[n.id] }">{{ showAll[n.id] ? 'Show fewer' : `Show all ${allItems(n).length}` }}</button>
        </li>
      </ul>
      <template v-if="n.id === notes.activeId">
        <div v-if="editing" class="nge-notes-edit">
          <div class="nge-notes-kind" :class="'nge-notes-kind--' + editing.kind">{{ editing.label }}</div>
          <textarea v-model="draft" class="nge-notes-text" rows="2" :maxlength="Math.max(ITEM_MAX, editing.text.length)" :aria-label="'Note on ' + editing.label" @keydown.enter.prevent="saveEdit(n)" @keydown.esc="editing = null"></textarea>
          <div class="nge-notes-row">
            <button type="button" class="nge-notes-btn nge-notes-btn--go" @click="saveEdit(n)">Save</button>
            <button type="button" class="nge-notes-btn" @click="editing = null">Cancel</button>
          </div>
        </div>
        <template v-else-if="picks">
          <div v-if="!picks.length" class="nge-notes-empty">No cell or annotation here is waiting for a note. Add one to the view first.</div>
          <select v-else class="nge-notes-pick" aria-label="Choose a cell or annotation" @change="onPick">
            <option value="">Choose a cell or annotation…</option>
            <optgroup v-for="[g, list] in pickGroups" :key="g" :label="g">
              <option v-for="p in list" :key="p.item.key" :value="p.item.key">{{ p.item.label }}</option>
            </optgroup>
          </select>
        </template>
        <button v-else type="button" class="nge-notes-more" @click="picks = withoutNotes()">+ Note on a cell or annotation</button>
      </template>
      <div class="nge-notes-meta">
        <span>{{ datasetName(n.dataset) }}<template v-if="n.view"> · view kept {{ when(n.savedAt) }}</template></span>
        <span v-if="n.id === notes.activeId" class="nge-notes-here">on screen</span>
      </div>
      <div class="nge-notes-row">
        <button type="button" class="nge-notes-btn nge-notes-btn--go" :disabled="!n.view || notes.busy || n.id === notes.activeId" :title="n.id === notes.activeId ? 'This view is on screen' : 'Open this view here'" @click="goToNote(n)">Go</button>
        <button type="button" class="nge-notes-btn" :disabled="notes.busy" title="Save the view on screen in this note" @click="keepViewIn(n)">Keep view</button>
        <span class="nge-notes-spacer"></span>
        <template v-if="confirmId === n.id">
          <button type="button" class="nge-notes-btn nge-notes-btn--del" @click="removeNote(n); confirmId = ''">Remove</button>
          <button type="button" class="nge-notes-btn" @click="confirmId = ''">Keep</button>
        </template>
        <button v-else type="button" class="nge-notes-x" :aria-label="'Remove ' + n.title" title="Remove" @click="confirmId = n.id">×</button>
      </div>
    </div>

    <div v-if="notes.msg" class="nge-notes-msg" role="status">{{ notes.msg }}</div>
    <div class="nge-notes-small">Kept in this browser. Ctrl+K, "My Notes", opens this box.</div>
  </div>
</template>

<style>
.nge-notes { position: fixed; right: 70px; top: 100px; z-index: 900; width: 300px; max-height: calc(100vh - 170px); overflow-y: auto; padding: 10px 12px; font: 12px/1.4 system-ui, sans-serif; color: #e8eef5; background: rgba(8, 14, 26, 0.95); border: 1px solid rgba(126, 224, 255, 0.35); border-radius: 10px; box-shadow: 0 8px 26px rgba(0, 0, 0, 0.5); }
.nge-notes-head { cursor: move; user-select: none; display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.nge-notes-title { font-weight: 700; font-size: 13px; }
.nge-notes-tag { margin-left: 4px; padding: 0 5px; font-size: 10px; font-weight: 600; color: #ffd24d; border: 1px solid rgba(255, 210, 77, 0.5); border-radius: 8px; }
.nge-notes button.nge-notes-info { width: 18px; height: 18px; margin-left: auto; margin-right: 6px; padding: 0; font: italic 700 11px/16px Georgia, serif; color: #7ee0ff; background: none; border: 1px solid rgba(126, 224, 255, 0.55); border-radius: 50%; cursor: pointer; }
.nge-notes button.nge-notes-info--on, .nge-notes button.nge-notes-info:hover { color: #05080f; background: #7ee0ff; }
.nge-notes-help { padding: 6px 0 8px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
.nge-notes-help p { margin: 0 0 6px; }
.nge-notes button.nge-notes-btn { padding: 3px 9px; font: inherit; color: #e8eef5; background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 5px; cursor: pointer; white-space: nowrap; }
.nge-notes button.nge-notes-btn:hover:not(:disabled) { background: rgba(126, 224, 255, 0.18); }
.nge-notes button.nge-notes-btn:disabled { opacity: 0.4; cursor: default; }
.nge-notes button.nge-notes-btn--wide { width: 100%; margin-bottom: 8px; }
.nge-notes button.nge-notes-btn--go { color: #05080f; font-weight: 700; background: #7ee0ff; border-color: #7ee0ff; }
.nge-notes button.nge-notes-btn--go:hover:not(:disabled) { background: #b5efff; }
.nge-notes button.nge-notes-btn--del { color: #ffb3bd; border-color: rgba(255, 93, 115, 0.6); }
.nge-notes button.nge-notes-x { padding: 0 4px; font-size: 15px; line-height: 1; color: #9fb4c9; background: none; border: 0; cursor: pointer; }
.nge-notes button.nge-notes-x:hover { color: #fff; }
.nge-notes button.nge-notes-arrow { padding: 0 3px; font-size: 9px; color: #9fb4c9; background: none; border: 0; cursor: pointer; }
.nge-notes button.nge-notes-arrow:disabled { opacity: 0.25; cursor: default; }
.nge-notes-empty { padding: 6px 2px 8px; color: #9fb4c9; }
.nge-notes-card { margin-bottom: 7px; padding: 7px 8px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 8px; }
.nge-notes-card--on { border-color: rgba(126, 224, 255, 0.7); box-shadow: inset 3px 0 0 #7ee0ff; }
.nge-notes-row { display: flex; align-items: center; gap: 5px; }
.nge-notes-spacer { flex: 1; }
.nge-notes-name { flex: 1 1 auto; min-width: 0; padding: 2px 5px; font: 600 12.5px system-ui, sans-serif; color: inherit; background: transparent; border: 1px solid transparent; border-radius: 4px; }
.nge-notes-name:hover, .nge-notes-name:focus { background: rgba(255, 255, 255, 0.06); border-color: rgba(255, 255, 255, 0.15); outline: none; }
.nge-notes-text { display: block; box-sizing: border-box; width: 100%; margin: 5px 0; padding: 4px 6px; font: 12px/1.4 system-ui, sans-serif; color: inherit; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 5px; resize: vertical; }
.nge-notes-text:focus { outline: none; border-color: rgba(126, 224, 255, 0.6); }
.nge-notes-meta { display: flex; justify-content: space-between; gap: 6px; margin-bottom: 5px; font-size: 11px; color: #9fb4c9; }
.nge-notes-here { color: #7ee0ff; font-weight: 600; }
.nge-notes-items { margin: 2px 0 4px; padding: 0; list-style: none; }
.nge-notes-item { display: flex; align-items: center; }
.nge-notes button.nge-notes-line { flex: 1; min-width: 0; padding: 3px 5px; overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; font: inherit; color: inherit; background: none; border: 0; border-radius: 4px; cursor: pointer; }
.nge-notes button.nge-notes-line:hover:not(:disabled) { background: rgba(126, 224, 255, 0.14); }
.nge-notes-kind { margin-right: 4px; font-weight: 600; color: #ffd24d; }
.nge-notes-kind--cell { color: #7ee0ff; }
.nge-notes button.nge-notes-pencil { font-size: 13px; }
.nge-notes button.nge-notes-more { padding: 2px 5px; font: inherit; font-size: 11.5px; color: #7ee0ff; background: none; border: 0; cursor: pointer; }
.nge-notes button.nge-notes-more:hover { text-decoration: underline; }
.nge-notes-pick { box-sizing: border-box; width: 100%; margin: 3px 0; padding: 4px; font: inherit; color: #e8eef5; background: #101a2c; border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 5px; }
.nge-notes-edit { margin: 4px 0 6px; }
.nge-notes-meta { margin-top: 5px; }
.nge-notes-msg { margin: 4px 0; color: #ffd24d; }
.nge-notes-small { margin-top: 4px; font-size: 11px; color: #9fb4c9; }
</style>
