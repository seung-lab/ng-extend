/**
 * Active time per claim (Ames 2026-10-28). MEC's giant interneurons take a
 * player weeks of short visits, and the lab wants to know how long a cell
 * really takes. A second counts for a claim only while all of these hold:
 *   - the claimed cell is on screen (shown in the segmentation layer, under
 *     its listed ID or its ID after edits),
 *   - the Pyr tab is visible and in front,
 *   - the player did real work on it in the last 5 minutes (Ames 2026-10-28:
 *     "active means actually annotating or highlighting"): placed, moved or
 *     removed a point or a highlight in an annotation layer (the lab's marks
 *     are such points), merged or split, saved the view, or (since Ames
 *     2026-11-02) moved, turned or zoomed the view. A change counts only right
 *     after the player's own click or key, so what Pyr changes by itself
 *     never does.
 * Only one claim counts at a time: the claim being worked on when it is on
 * screen, else the first claim on screen. About once a minute the seconds go
 * to the server (supabase-interneuron-quests.sql, pilot_claim_time), which
 * caps each beat and adds them up across visits and devices.
 *
 * Achievements come later (Ames is making the art): onClaimMilestone hears
 * each hour milestone a claim passes (10, 25, 50, 100 hours, as the server
 * records them) and each finished interneuron quest.
 */
import { reactive } from 'vue';
import { taskAction } from '../pilot_actions';
import { canonicalDataset, currentDatasetTag, currentSegLayer } from '../datasets';
import { datasetKey } from './completion_rule';
import { weekPeriodET, monthStartET } from './recap_week';
import { Uint64 } from 'neuroglancer/util/uint64';

/** A claim the timer can count: the player's own, open. */
export interface TimedClaim { id: number; dataset: string; kind?: string | null; roots: string[] }

/** Which claims count time: every MEC claim, and every interneuron quest. */
export function countsTime(t: { dataset?: string | null; kind?: string | null }): boolean {
  return t.kind === 'interneuron' || canonicalDataset(t.dataset || '') === 'pni_mec';
}

export type ClaimMilestone =
  | { event: 'hours'; taskId: number; kind: string; hours: number; activeSeconds: number }
  | { event: 'complete'; taskId: number; kind: string; activeSeconds: number };
const milestoneFns = new Set<(m: ClaimMilestone) => void>();
/** The hook for Achievements: called on each milestone. Returns an unsubscribe. */
export function onClaimMilestone(fn: (m: ClaimMilestone) => void): () => void {
  milestoneFns.add(fn);
  return () => milestoneFns.delete(fn);
}
function emitMilestone(m: ClaimMilestone) {
  for (const fn of milestoneFns) { try { fn(m); } catch (e) { console.warn('[claim time] a milestone handler failed:', e); } }
  try { window.dispatchEvent(new CustomEvent('pyr:claim-milestone', { detail: m })); } catch { /* no window */ }
}

const IDLE_MS = 5 * 60 * 1000;
const BEAT_MS = 60 * 1000;
const BEAT_MAX = 90;          // the server takes at most this many seconds a beat
const PENDING_MAX = 900;      // a long outage keeps at most 15 minutes to send
const RELOAD_MS = 15 * 60 * 1000;

/** What the Cell Library shows: seconds per claim (the server's, plus the unsent). */
export const claimTime = reactive({
  seconds: {} as Record<number, number>,
  /** The claim counting right now, or null when paused. */
  running: null as number | null,
  /** When the player first worked on each claim (the first second counted), ISO. */
  startedAt: {} as Record<number, string>,
  /** Each claim's kind and its seconds by US Eastern day ("2026-10-28"), from
   *  the server, plus each beat sent since. dataset: the claim's, when known. */
  days: {} as Record<number, { kind: string; byDay: Record<string, number>; dataset?: string }>,
  /** The server's answer has come in at least once this visit. */
  loaded: false,
});

/** A day as the recaps count it: US Eastern, "2026-10-28". */
const etDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
/** Seconds on Super Quests from start up to end (My Week, Month and Year in Science). */
export function superQuestSecondsBetween(start: Date, end: Date): number {
  const from = etDay(start), to = etDay(end);
  let s = 0;
  for (const { kind, byDay } of Object.values(claimTime.days)) {
    if (kind !== 'interneuron') continue;
    for (const [day, secs] of Object.entries(byDay)) if (day >= from && day < to) s += Number(secs) || 0;
  }
  return s;
}
/** Hours and minutes on Quests in one stretch of time. */
export interface QuestTimeSplit { today: number; week: number; month: number; all: number }
/** A Super Quest is an interneuron claim; every other timed claim is a Quest. */
const isSuper = (kind: string) => kind === 'interneuron';
/**
 * Seconds on Quests and on Super Quests (Nseraf, report 525): today, this
 * week, this month and all time, by Pyr's awards calendar (US Eastern days,
 * weeks Monday to Sunday, months from the 1st). Only the signed-in player's
 * own time: it is what the server sends them. With a dataset, only claims on
 * it. Includes the seconds not sent yet, so the numbers move while playing.
 */
export function questTimeSplit(dataset?: string): { quest: QuestTimeSplit; superQuest: QuestTimeSplit } {
  const zero = (): QuestTimeSplit => ({ today: 0, week: 0, month: 0, all: 0 });
  const out = { quest: zero(), superQuest: zero() };
  const today = etDay(new Date());
  const week = etDay(weekPeriodET(null).start), month = etDay(monthStartET());
  const want = dataset ? datasetKey(canonicalDataset(dataset)) : '';
  for (const [key, { kind, byDay, dataset: ds }] of Object.entries(claimTime.days)) {
    const id = Number(key);
    // Every timed claim is on MEC unless the server or the open claim says
    // otherwise (ordinary claims count only on MEC; Super Quests are MEC's).
    const where = datasetKey(canonicalDataset(ds || deps?.claims().find(c => c.id === id)?.dataset || 'pni_mec'));
    if (want && where !== want) continue;
    const t = isSuper(kind) ? out.superQuest : out.quest;
    let counted = 0;
    for (const [day, v] of Object.entries(byDay)) {
      const secs = Number(v) || 0;
      counted += secs;
      if (day === today) t.today += secs;
      if (day >= week) t.week += secs;
      if (day >= month) t.month += secs;
    }
    // Not sent yet: counted today. All time is the server's total plus that,
    // which also holds time older than the days the server sends.
    const unsent = Math.max(0, (claimTime.seconds[id] ?? 0) - (serverSecs[id] ?? 0));
    t.today += unsent; t.week += unsent; t.month += unsent;
    t.all += Math.max(counted, serverSecs[id] ?? 0) + unsent;
  }
  return out;
}
/** "3 h 05 min", "12 min", "0 min". */
export function questTimeLabel(secs: number): string {
  const m = Math.floor(secs / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}
/** Read the totals if they are not fresh (the profile on open): at most one
 *  small read every 15 minutes, shared with the timer's own. */
export function ensureClaimTimes(): Promise<void> { return loadTotals(false); }
/** Ask the server for the latest totals and days now. */
export function refreshClaimTimes(): Promise<void> { return loadTotals(true); }

interface Deps { claims: () => TimedClaim[]; signedIn: () => boolean }
let deps: Deps | null = null;
let workingId: number | null = null;
let lastInput = 0;
/** The last real work on a cell: a point or highlight, an edit, a saved view. */
let lastWork = 0;
/** A change within this long of the player's own click or key is theirs. */
const OWN_MS = 4000;
function work(own = false) { if (own || Date.now() - lastInput < OWN_MS) lastWork = Date.now(); }
/** Looking counts as work too (Ames 2026-11-02: "count looking and moving as
 *  active time"): the player moving, zooming or turning the view themself, in
 *  2D or 3D. A view that moves on its own (a spin, a jump) does not count:
 *  only a change within OWN_MS of their own click, key or scroll. */
let navWatched: any = null;
function watchNavigation() {
  const v = (window as any).viewer;
  if (!v || navWatched === v) return;
  navWatched = v;
  for (const state of [v.navigationState, v.perspectiveNavigationState]) {
    try { state?.changed?.add(() => work()); } catch { /* not a signal */ }
  }
}
/** Annotation layers already listened to. */
const watched = new WeakSet<object>();
function watchAnnotationLayers() {
  for (const ml of (window as any).viewer?.layerManager?.managedLayers ?? []) {
    const src = ml?.layer?.localAnnotations;
    if (!src?.changed || watched.has(src)) continue;
    watched.add(src);
    try { src.changed.add(() => work()); } catch { /* not a signal */ }
  }
}
const serverSecs: Record<number, number> = {};
const pending: Record<number, { secs: number; edits: number; saves: number }> = {};
/** IDs an edit just gave a claim's cell, until the claim's own ID catches up. */
const aliases: Record<number, { roots: string[]; until: number }> = {};
let loadedFor = '';
let loadedAt = 0;
let sending = false;
/** The server has no time counting yet (the SQL is not run): stop for this visit. */
let stopped = false;

/** The Cell Library says which claim is being worked on. */
export function setTimerWorkingClaim(id: number | null) { workingId = id; }
/** A Save view on a claim (one of the lab's extra signals). */
export function noteClaimSave(taskId: number) { bucket(taskId).saves++; work(true); }
/** A finished claim: the hook for "finished an interneuron" Achievements. */
export function noteClaimFinished(taskId: number, kind?: string | null) {
  void flush().finally(() => {
    emitMilestone({ event: 'complete', taskId, kind: kind || 'cell', activeSeconds: claimTime.seconds[taskId] ?? 0 });
  });
}

/** "14 h 20 min so far"; '' under a minute. */
export function claimTimeLabel(taskId: number | null | undefined): string {
  const s = taskId ? claimTime.seconds[taskId] ?? 0 : 0;
  if (s < 60) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h} h ` : ''}${m} min so far`;
}

/** "Started Oct 28, 11:52 AM": when the player first worked on the claim; '' before that. */
export function claimStartedLabel(taskId: number | null | undefined): string {
  const at = taskId ? claimTime.startedAt[taskId] : '';
  if (!at) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return 'Started ' + d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function bucket(id: number) { return (pending[id] ??= { secs: 0, edits: 0, saves: 0 }); }
function show(id: number) { claimTime.seconds[id] = (serverSecs[id] ?? 0) + (pending[id]?.secs ?? 0); }

/** The claim whose cell is on screen now, or null. */
function claimOnScreen(): number | null {
  const ds = canonicalDataset(currentDatasetTag());
  const mine = deps!.claims().filter(c => countsTime(c) && canonicalDataset(c.dataset) === ds);
  if (!mine.length) return null;
  const ml = currentSegLayer();
  if (!ml || ml.visible === false || ml.archived) return null;
  // Listed counts, shown or hidden: hiding your own cell to look at the pieces around it is
  // still work on it (synapse123, report 732: "if it's hidden, the active time counter stops").
  const g = ml.layer?.displayState?.segmentationGroupState?.value;
  const vis = g?.selectedSegments ?? g?.visibleSegments;
  if (!vis) return null;
  const now = Date.now();
  const shown = (c: TimedClaim) => {
    const extra = aliases[c.id] && aliases[c.id].until > now ? aliases[c.id].roots : [];
    for (const r of [...c.roots, ...extra]) {
      if (!/^\d+$/.test(r)) continue;
      try { if (vis.has(Uint64.parseString(r))) return true; } catch { /* not an ID */ }
    }
    return false;
  };
  const work = mine.find(c => c.id === workingId);
  if (work && shown(work)) return work.id;
  return mine.find(shown)?.id ?? null;
}

/**
 * Why the time is not counting, in the console (Krzysztof, report 576: 15
 * minutes counted over 22 days of work on a Super Quest). Only while the
 * player is working: a warning, which a bug report attaches, when they work
 * on this dataset and none of their timed claims is found on screen, saying
 * what was looked for; at most once every 5 minutes, and a line when the
 * counting picks up again.
 */
let pauseSaid = 0;
let pausedNow = false;
function notePause(id: number | null) {
  if (id != null) {
    if (pausedNow) console.info(`[claim time] counting again on claim ${id}`);
    pausedNow = false;
    return;
  }
  try {
    const ds = canonicalDataset(currentDatasetTag());
    const mine = deps!.claims().filter(c => countsTime(c) && canonicalDataset(c.dataset) === ds);
    if (!mine.length) return;
    pausedNow = true;
    const now = Date.now();
    if (now - pauseSaid < IDLE_MS) return;
    pauseSaid = now;
    const ml = currentSegLayer();
    const vis = ml?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    const why = !ml ? 'no segmentation layer'
      : ml.visible === false || ml.archived ? `the layer "${ml.name}" is hidden`
      : !vis ? `the layer "${ml.name}" has no segment list`
      : `none of the claim's IDs is shown in "${ml.name}" (${vis.size ?? '?'} shown)`;
    const claims = mine.map(c => {
      const extra = aliases[c.id] && aliases[c.id].until > now ? aliases[c.id].roots.length : 0;
      return `claim ${c.id}${c.id === workingId ? ' (working)' : ''}: ${c.roots.length} known IDs [${c.roots.slice(0, 3).join(', ')}${c.roots.length > 3 ? ', …' : ''}], ${extra} from edits this visit`;
    }).join('; ');
    console.warn(`[claim time] not counting while you work: ${why}. ${claims}`);
  } catch { /* the note must never stop the timer */ }
}

function tick() {
  if (!deps || !deps.signedIn()) { claimTime.running = null; return; }
  const now = Date.now();
  watchAnnotationLayers();
  watchNavigation();
  const active = document.visibilityState === 'visible' && document.hasFocus() && now - lastWork < IDLE_MS;
  const id = active ? claimOnScreen() : null;
  claimTime.running = id;
  if (active) notePause(id);
  if (id == null) return;
  const b = bucket(id);
  if (b.secs < PENDING_MAX) b.secs++;
  show(id);
}

/** Send what has been counted. */
async function flush(): Promise<void> {
  if (sending || !deps?.signedIn()) return;
  sending = true;
  try {
    for (const key of Object.keys(pending)) {
      const id = Number(key), b = pending[id];
      if (!b || (!b.secs && !b.edits && !b.saves)) continue;
      const sent = { secs: Math.min(b.secs, BEAT_MAX), edits: b.edits, saves: b.saves };
      try {
        const r: any = await taskAction('time', { step: 'beat', id, seconds: sent.secs, edits: sent.edits, saves: sent.saves });
        b.secs -= sent.secs; b.edits -= sent.edits; b.saves -= sent.saves;
        if (r && typeof r.active_seconds === 'number') serverSecs[id] = r.active_seconds;
        // The day's seconds too, so today, this week and this month keep up
        // between reads (the server adds the beat to the same ET day).
        if (sent.secs > 0) {
          const d = (claimTime.days[id] ??= { kind: String(r?.kind || ''), byDay: {}, dataset: deps?.claims().find(c => c.id === id)?.dataset });
          const day = etDay(new Date());
          d.byDay[day] = (Number(d.byDay[day]) || 0) + sent.secs;
        }
        if (r?.first_at && !claimTime.startedAt[id]) claimTime.startedAt[id] = r.first_at;
        show(id);
        for (const h of Array.isArray(r?.passed) ? r.passed : []) {
          emitMilestone({ event: 'hours', taskId: id, kind: r.kind || 'cell', hours: Number(h), activeSeconds: r.active_seconds });
        }
      } catch (e: any) {
        const why = String(e?.message || e);
        // The claim ended (finished, let go): nothing more to send for it.
        if (/no longer active|no such claim|invalid claim/i.test(why)) delete pending[id];
        // Not installed yet (the SQL or the function): stop trying this visit.
        else if (/pilot_claim_time|unknown pilot action|could not find the function/i.test(why)) { console.info('[claim time] not switched on yet'); stopped = true; return; }
        else console.warn('[claim time] not sent, kept for the next beat:', why);
      }
    }
  } finally { sending = false; }
}

/** The server's totals for the player's claims: on start, on a new claim, and now and then. */
async function loadTotals(force = false): Promise<void> {
  if (!deps?.signedIn() || stopped) return;
  const ids = deps.claims().filter(countsTime).map(c => c.id).sort().join(',');
  if (!force && ids === loadedFor && Date.now() - loadedAt < RELOAD_MS) return;
  loadedFor = ids; loadedAt = Date.now();
  try {
    const rows: any[] = await taskAction('time', { step: 'mine' });
    for (const r of Array.isArray(rows) ? rows : []) {
      serverSecs[Number(r.task_id)] = Number(r.active_seconds) || 0;
      if (r.first_at) claimTime.startedAt[Number(r.task_id)] = r.first_at;
      if (r.by_day) claimTime.days[Number(r.task_id)] = { kind: String(r.kind || ''), byDay: r.by_day, dataset: r.dataset || deps?.claims().find(c => c.id === Number(r.task_id))?.dataset };
      show(Number(r.task_id));
    }
    claimTime.loaded = true;
  } catch (e: any) {
    if (/pilot_claim_time|unknown pilot action|could not find the function/i.test(String(e?.message))) stopped = true;
  }
}

/** Start counting, once, for the life of the page. */
export function startClaimTimer(d: Deps) {
  if (deps) { deps = d; return; }
  deps = d;
  const touch = () => { lastInput = Date.now(); };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(ev, touch, { capture: true, passive: true });
  }
  // An edit on the cell being counted: one more edit for the claim, and the
  // cell's new IDs keep counting until the claim's own ID catches up.
  window.addEventListener('nge-graph-edit', ((e: CustomEvent) => {
    work(true);
    // The claim on screen, even when the timer was paused (the first edit
    // after a break): its new IDs must still be known, or it never resumes.
    const id = claimTime.running ?? (deps ? claimOnScreen() : null) ?? workingId;
    if (id == null) return;
    const d = e.detail || {};
    if (d.kind !== 'merge' && d.kind !== 'split') return;
    bucket(id).edits++;
    const roots: string[] = Array.isArray(d.roots) ? d.roots.map(String) : [];
    // Until the claim's own ids catch up, which can take a while after a split
    // (report 344): 60 s was sometimes not enough, and the time stopped. Kept
    // for the visit: an old ID is simply no longer on screen.
    if (roots.length) aliases[id] = { roots: [...new Set([...(aliases[id] && aliases[id].until > Date.now() ? aliases[id].roots : []), ...roots])], until: Date.now() + 12 * 3600_000 };
  }) as EventListener);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
    else void loadTotals();
  });
  setInterval(tick, 1000);
  setInterval(() => { if (!stopped) { void flush(); void loadTotals(); } }, BEAT_MS);
  setTimeout(() => void loadTotals(true), 5000);
}
