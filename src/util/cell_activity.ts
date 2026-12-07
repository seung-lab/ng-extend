/**
 * In progress (Ames 2026-11-24, 2026-11-30): show that someone is editing a
 * cell right now, whichever tool they use. Many tracers never open Pyr, so
 * Pyr's own claims cannot say it.
 *
 * Every merge and cut, from Pyr, plain neuroglancer or a script, is one
 * numbered operation on the dataset's chunked graph, and the numbers run in
 * order. Asking for "the 200 numbers after the last one I saw" is one small
 * request that returns every new edit on the whole dataset with who made it,
 * when, and the cell ids it made. That is read once a minute while the tab
 * is showing. A second request, only when there were new edits, gives the
 * ids those cells had before, so a list still showing an older id matches.
 *
 * A cell is in progress when someone else made a successful edit on it in
 * the last 30 minutes. Scripts (more than 20 edits a minute) do not count.
 *
 * Names: a Pyr player shows by Pyr name. Anyone else is "a Princeton
 * tracer" (Ames 2026-11-30); admins see the lab login's name.
 *
 * A Pyr player who edits a cell and then lets it go (Skip in Play or Quests,
 * Release in the Cell Library) ends its In progress: the release is logged
 * with the cell's ids, and every browser reads those beside the edits
 * (Ames 2026-12-06). In a team session it is off: teammates edit one cell
 * together (Ames 2026-12-06).
 *
 * Retina, and MEC since 2026-12-06 (Ames); add a table to TABLES to turn
 * another dataset on.
 */
import { ref } from 'vue';
import { authHeaders, getPcgInfo } from '../widgets/pcg_service';
import { activeGrapheneToolKind } from '../widgets/graphene_tool_utils';
import { supabase } from '../supabase';
import { useProofreadingBackendStore } from '../store';
import { parseBigJson } from './cell_history_steps';
import { visibleSegIds } from './cell_link';
import { takeTurn } from './popup_queue';
import { team } from './team_session';
import {
  readOps, bulkUsers, ancestorsOf, activityByCell, agoText, letGoSince,
  IN_PROGRESS_MS, KEEP_MS, type FeedOp, type CellActivity, type LetGo,
} from './cell_activity_feed';

/** Chunked graph tables this runs on, with an operation number known to
 *  exist (2026-11-30), where the search for the newest one starts the first
 *  time a browser looks. */
const TABLES: Record<string, number> = {
  stroeh_mouse_retina: 3_216_000,
  // MEC (hc.himc-cave.com), newest edit 8_582_468 on 2026-12-07.
  pni_mec: 8_580_000,
};
const POLL_MS = 60_000;
const BLOCK = 200;
/** How far back a cell's earlier ids are asked for. */
const LINEAGE_BACK_S = 3 * 86_400;
const HEAD_KEY = 'nge_cell_activity_head_v1';
const OTHER_TRACER = 'a Princeton tracer';

interface TableState {
  key: string;
  server: string;
  table: string;
  head: number;
  ops: FeedOp[];
  earlier: Map<string, string[]>;
  byCell: Map<string, CellActivity>;
  ready: boolean;
  busy: boolean;
  lastPoll: number;
  /** Cells Pyr players let go in the last few hours. */
  letGo: LetGo[];
}

const states = new Map<string, TableState>();
/** Goes up whenever what is known changes (and once a minute, so "4 min
 *  ago" keeps counting). Vue reads it to redraw. */
export const activityVersion = ref(0);
const listeners = new Set<() => void>();
/** Called whenever what is known changes. */
export function onActivityChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function changed() {
  activityVersion.value++;
  for (const fn of listeners) { try { fn(); } catch { /* a listener's own trouble */ } }
}

// ─── Reading the edits ──────────────────────────────────────────────────────

function currentState(): TableState | null {
  const pcg = getPcgInfo();
  if (!pcg || !(pcg.table in TABLES)) return null;
  const key = `${pcg.server}|${pcg.table}`;
  let st = states.get(key);
  if (!st) {
    st = { key, server: pcg.server, table: pcg.table, head: 0, ops: [], earlier: new Map(), byCell: new Map(), ready: false, busy: false, lastPoll: 0, letGo: [] };
    states.set(key, st);
  }
  return st;
}

async function block(st: TableState, from: number): Promise<{ ops: FeedOp[]; top: number }> {
  const ids: number[] = [];
  for (let i = 0; i < BLOCK; i++) if (from + i > 0) ids.push(from + i);
  const res = await fetch(
    `${st.server}/segmentation/api/v1/table/${st.table}/operation_details?operation_ids=${encodeURIComponent(JSON.stringify(ids))}`,
    { headers: authHeaders(st.server) });
  if (!res.ok) throw Error(`operation_details ${res.status}`);
  return readOps(parseBigJson(await res.text()));
}

function savedHead(st: TableState): number {
  try { return Number(JSON.parse(localStorage.getItem(HEAD_KEY) || '{}')[st.key]) || 0; } catch { return 0; }
}
function saveHead(st: TableState) {
  try {
    const all = JSON.parse(localStorage.getItem(HEAD_KEY) || '{}');
    all[st.key] = st.head;
    localStorage.setItem(HEAD_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the search runs again next visit */ }
}

/** The newest operation number. Numbers run in order with only small gaps,
 *  so "does this block of 200 hold any" is true up to the newest and false
 *  after it: step out in doubling strides, then halve back in. */
async function findHead(st: TableState): Promise<number> {
  let lo = Math.max(savedHead(st), TABLES[st.table]);
  let first = await block(st, lo);
  if (!first.top) {
    // Nothing at the start (a rebuilt table): look from the beginning.
    lo = 1;
    first = await block(st, lo);
    if (!first.top) return 0;
  }
  let top = first.top;
  let stride = BLOCK;
  let hi = lo + stride;
  for (let i = 0; i < 40; i++) {
    const b = await block(st, hi);
    if (!b.top) break;
    top = b.top; lo = hi; stride *= 2; hi = lo + stride;
  }
  while (hi - lo > BLOCK) {
    const mid = lo + Math.floor((hi - lo) / (2 * BLOCK)) * BLOCK;
    const b = await block(st, mid);
    if (b.top) { lo = mid; top = b.top; } else hi = mid;
  }
  return top;
}

async function addEarlierIds(st: TableState, roots: string[]) {
  const ask = [...new Set(roots)].filter(r => !st.earlier.has(r)).slice(0, 400);
  if (!ask.length) return;
  try {
    const past = Math.floor(Date.now() / 1000) - LINEAGE_BACK_S;
    // The ids go out as bare numbers, written by hand: JSON.stringify would
    // round an 18 digit id.
    const res = await fetch(
      `${st.server}/segmentation/api/v1/table/${st.table}/lineage_graph_multiple?timestamp_past=${past}`,
      { method: 'POST', headers: authHeaders(st.server), body: `{"root_ids":[${ask.join(',')}]}` });
    if (!res.ok) throw Error(`lineage ${res.status}`);
    const graph = parseBigJson(await res.text());
    for (const [root, list] of ancestorsOf(graph?.links ?? [], ask)) st.earlier.set(root, list);
  } catch (e) {
    // Without them a cell still matches by its current id; asked again when
    // its next edit comes in.
    console.info('[activity] earlier ids not read:', e);
  }
}

/** Pyr player id -> CAVE id, for the let go rows. */
const caveOfPlayer = new Map<string, string>();

/** Cells Pyr players let go lately, read from the activity log (release_task
 *  rows carry the cell's id, and a quest's the cells on screen). */
async function readLetGo(st: TableState) {
  try {
    const since = new Date(Date.now() - KEEP_MS).toISOString();
    const { data, error } = await supabase.from('edit_log')
      .select('user_id,segment_before,metadata,timestamp')
      .eq('operation', 'release_task').eq('dataset', st.table)
      .gte('timestamp', since).order('timestamp', { ascending: false }).limit(500);
    if (error || !data) return;
    const rows = data as any[];
    const ask = [...new Set(rows.map(r => String(r.user_id || '')))].filter(u => u && !caveOfPlayer.has(u));
    if (ask.length) {
      const { data: users } = await supabase.from('users').select('id, cave_user_id').in('id', ask);
      for (const u of (users ?? []) as any[]) caveOfPlayer.set(String(u.id), u.cave_user_id == null ? '' : String(u.cave_user_id));
    }
    st.letGo = rows.flatMap(r => {
      const user = caveOfPlayer.get(String(r.user_id || ''));
      const at = Date.parse(r.timestamp);
      const ids = [r.segment_before, ...(Array.isArray(r.metadata?.roots) ? r.metadata.roots : [])]
        .flatMap(x => String(x ?? '').split(/[^0-9]+/)).filter(x => x.length > 5);
      return user && Number.isFinite(at) && ids.length ? [{ user, at, ids }] : [];
    });
  } catch { /* the cells stay as they were */ }
}

function rebuild(st: TableState) {
  const cutoff = Date.now() - KEEP_MS;
  st.ops = st.ops.filter(op => op.at >= cutoff);
  const live = new Set(st.ops.flatMap(op => op.roots));
  for (const root of [...st.earlier.keys()]) if (!live.has(root)) st.earlier.delete(root);
  st.byCell = activityByCell(st.ops, st.earlier, bulkUsers(st.ops));
}

async function poll(st: TableState) {
  if (st.busy) return;
  st.busy = true;
  try {
    const fresh: FeedOp[] = [];
    if (!st.ready) {
      st.head = await findHead(st);
      // Back from the newest until the edits are older than the window.
      const since = Date.now() - IN_PROGRESS_MS;
      for (let from = st.head - BLOCK + 1, i = 0; i < 6 && from + BLOCK > 0; from -= BLOCK, i++) {
        const b = await block(st, from);
        fresh.push(...b.ops);
        if (!b.ops.length || Math.min(...b.ops.map(op => op.at)) < since) break;
      }
      st.ready = true;
    } else {
      for (let i = 0; i < 5; i++) {
        const b = await block(st, st.head + 1);
        if (!b.top) break;
        st.head = b.top;
        fresh.push(...b.ops);
      }
    }
    saveHead(st);
    st.lastPoll = Date.now();
    if (fresh.length) {
      const known = new Set(st.ops.map(op => op.id));
      st.ops.push(...fresh.filter(op => !known.has(op.id)));
      st.ops.sort((a, b) => a.id - b.id);
      const skip = bulkUsers(st.ops);
      await addEarlierIds(st, fresh.filter(op => !skip.has(op.user)).flatMap(op => op.roots));
      void learnNames(fresh.map(op => op.user));
    }
    await readLetGo(st);
    rebuild(st);
  } catch (e) {
    console.info('[activity] edits not read:', e);
  } finally {
    st.busy = false;
    changed();
  }
}

// ─── Who ────────────────────────────────────────────────────────────────────

let myCaveId: string | null = null;
let myCaveIdAsked = false;
async function learnMyCaveId() {
  if (myCaveIdAsked) return;
  myCaveIdAsked = true;
  try {
    const cached = sessionStorage.getItem('nge_my_cave_id');
    if (cached) { myCaveId = cached; return; }
    const res = await fetch('https://global.daf-apis.com/auth/api/v1/user/me', { headers: authHeaders('https://global.daf-apis.com') });
    if (!res.ok) throw Error(String(res.status));
    const id = (await res.json())?.id;
    if (id != null) {
      myCaveId = String(id);
      try { sessionStorage.setItem('nge_my_cave_id', myCaveId); } catch { /* */ }
    }
  } catch { myCaveIdAsked = false; /* asked again on the next read */ }
}

const pyrNames = new Map<string, string>();
const labNames = new Map<string, string>();
const namesAsked = new Set<string>();
async function learnNames(users: string[]) {
  const ask = [...new Set(users)].filter(u => /^\d+$/.test(u) && !namesAsked.has(u));
  if (!ask.length) return;
  ask.forEach(u => namesAsked.add(u));
  try {
    const { data } = await supabase.from('users').select('cave_user_id, username').in('cave_user_id', ask.map(Number));
    for (const row of (data ?? []) as any[]) {
      if (row?.cave_user_id != null && row.username) pyrNames.set(String(row.cave_user_id), String(row.username));
    }
  } catch { /* they read as a tracer */ }
  // Lab login names are for admins only: they can be a person's full name.
  const rest = ask.filter(u => !pyrNames.has(u));
  if (rest.length && useProofreadingBackendStore().isAdmin) {
    try {
      const res = await fetch(`https://global.daf-apis.com/auth/api/v1/username?id=${rest.join(',')}`,
        { headers: authHeaders('https://global.daf-apis.com') });
      if (res.ok) for (const row of await res.json()) if (row?.id != null && row.name) labNames.set(String(row.id), String(row.name));
    } catch { /* */ }
  }
  changed();
}

/** Who to say made an edit. */
export function editorLabel(user: string): string {
  return pyrNames.get(user) || (useProofreadingBackendStore().isAdmin && labNames.get(user)) || OTHER_TRACER;
}

// ─── Asking ─────────────────────────────────────────────────────────────────

export interface InProgress extends CellActivity {
  /** "Nseraf" or "a Princeton tracer". */
  who: string;
  /** "4 min ago". */
  ago: string;
  /** "In progress · Nseraf · 4 min ago". */
  text: string;
}

/** Someone else's edit on this cell in the last 30 minutes, by any of the
 *  ids it is known by. Null when there is none, when the newest edit is
 *  your own, or on a dataset this does not run on. */
export function inProgress(ids: (string | null | undefined)[]): InProgress | null {
  const st = currentState();
  if (!st?.ready || team.room) return null;
  let best: CellActivity | null = null;
  for (const id of ids) {
    const a = id ? st.byCell.get(String(id)) : undefined;
    if (a && (!best || a.at > best.at)) best = a;
  }
  const now = Date.now();
  if (!best || now - best.at > IN_PROGRESS_MS) return null;
  if (myCaveId && best.user === myCaveId) return null;
  if (st.letGo.length) {
    const cell = new Set(ids.filter(Boolean).map(String));
    const op = st.ops.find(o => o.id === best!.opId);
    for (const root of op?.roots ?? []) { cell.add(root); for (const e of st.earlier.get(root) ?? []) cell.add(e); }
    if (letGoSince(st.letGo, best.user, best.at, cell)) return null;
  }
  const who = editorLabel(best.user);
  const ago = agoText(best.at, now);
  return { ...best, who, ago, text: `In progress · ${who} · ${ago}` };
}

// ─── A word before you edit someone's cell ─────────────────────────────────

const warned = new Set<string>();
let noticeEl: HTMLElement | null = null;
let lastTool: string | null | undefined = null;

function closeNotice() {
  noticeEl?.remove();
  noticeEl = null;
}

async function warnIfBusy() {
  const tool = activeGrapheneToolKind();
  const entered = !!tool && tool !== lastTool;
  lastTool = tool;
  if (!entered || noticeEl) return;
  for (const id of visibleSegIds(40)) {
    const busy = inProgress([id]);
    if (!busy) continue;
    const key = `${busy.user}|${id}`;
    if (warned.has(key)) continue;
    warned.add(key);
    if (!(await takeTurn('cell-in-progress', () => !!noticeEl, { maxWaitMs: 8000 }))) return;
    // Still true after the wait?
    const now = inProgress([id]);
    if (!now || !activeGrapheneToolKind()) return;
    const el = document.createElement('div');
    el.className = 'nge-cip-notice';
    el.setAttribute('role', 'status');
    const who = now.who.charAt(0).toUpperCase() + now.who.slice(1);
    const line = document.createElement('div');
    line.className = 'nge-cip-notice-line';
    line.textContent = `${who} edited this cell ${now.ago}.`;
    const sub = document.createElement('div');
    sub.className = 'nge-cip-notice-sub';
    sub.textContent = 'You may both be working on it. Your edits still save.';
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.textContent = 'Got it';
    ok.addEventListener('click', closeNotice);
    el.append(line, sub, ok);
    document.body.appendChild(el);
    noticeEl = el;
    window.setTimeout(() => { if (noticeEl === el) closeNotice(); }, 14_000);
    return;
  }
}

// ─── The Delta button on a segment row ──────────────────────────────────────

function markDeltaButtons() {
  const st = currentState();
  document.body.classList.toggle('nge-cip-on', !!st);
  for (const btn of document.querySelectorAll<HTMLElement>('.nge-lb-btn[data-segment-id]')) {
    const busy = st?.ready ? inProgress([btn.dataset.segmentId]) : null;
    btn.classList.toggle('nge-lb-busy', !!busy);
    if (busy) {
      btn.dataset.ngeBusy = busy.text;
      btn.title = `${busy.text}. Click for proofreading and annotation status.`;
    } else if (btn.dataset.ngeBusy) {
      delete btn.dataset.ngeBusy;
      btn.title = 'Click for proofreading and annotation status';
    }
  }
}

// ─── Running ────────────────────────────────────────────────────────────────

let started = false;
/** Start reading. Safe to call more than once. */
export function startCellActivity() {
  if (started) return;
  started = true;
  let lastMinute = 0;
  const tick = () => {
    try {
      if (document.visibilityState === 'hidden') return;
      const st = currentState();
      if (st && useProofreadingBackendStore().userId) {
        void learnMyCaveId();
        if (Date.now() - st.lastPoll >= POLL_MS && !st.busy) {
          // Count from the try, not the answer: a server that is down is
          // asked once a minute, not every tick.
          st.lastPoll = Date.now();
          void poll(st);
        }
      }
      const minute = Math.floor(Date.now() / 60_000);
      if (minute !== lastMinute) { lastMinute = minute; changed(); }
      markDeltaButtons();
      void warnIfBusy();
    } catch { /* next tick */ }
  };
  window.setInterval(tick, 2500);
  window.setTimeout(tick, 4000);
  // A quest handed back is logged here, with the cells on screen (a quest's
  // sheet id can be older than its cell). Cell Library releases log their own.
  window.addEventListener('eyewire:release', (e: Event) => {
    const d = (e as CustomEvent).detail ?? {};
    if (d.kind !== 'quest' || !d.cellId) return;
    void useProofreadingBackendStore().logEdit({
      operation: 'release_task', task_id: null, segment_before: String(d.cellId), dataset: String(d.dataset || ''),
      metadata: { let_go: true, kind: 'quest', roots: visibleSegIds(10) },
    });
  });
}

/** For the test page and the console: what is known now. */
export function cellActivityDebug() {
  const st = currentState();
  return st ? { table: st.table, ready: st.ready, head: st.head, ops: st.ops.length, cells: st.byCell.size, myCaveId: !!myCaveId } : null;
}
