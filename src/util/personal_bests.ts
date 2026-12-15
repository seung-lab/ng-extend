/**
 * Personal records (Nseraf, report 763): the player's own best single day
 * for cells completed, edits and annotations, on each dataset and over all
 * datasets together. Shown in Dataset Stats under Your part, to the player
 * only.
 *
 * Read from what the game already keeps, by the same rules as everywhere
 * else, so a record can never be bigger than the count beside it:
 *   cells        ew_cell_completions (the leaderboard's completed-cell rule)
 *   edits        ew_user_edit_hours (splits and merges that went through, by
 *                UTC hour; supabase-db-load.sql step 6)
 *   annotations  edit_log 'annotate' rows (metadata.count each), as
 *                ew_dataset_work counts them
 * A day is the player's own calendar day in this browser's time zone. Edits
 * are kept by the hour, so in a zone off the hour by 30 or 45 minutes an
 * edit near midnight can land on the next day.
 *
 * Each kind loads on its own and is null when it can not be read, so the
 * card can say "not available" and never show a zero it did not read.
 */
import { canonicalDataset } from '../datasets';
import { datasetKey } from './completion_rule';
import { editHours } from './player_summary';

export type RecordKind = 'cells' | 'edits' | 'annotations';
export const RECORD_KINDS: RecordKind[] = ['cells', 'edits', 'annotations'];

/** One best day: how many, and the day (YYYY-MM-DD, the player's calendar). */
export interface BestDay { value: number; day: string; }
/** Per kind: the best day, null when there is nothing yet. */
export type Bests = Record<RecordKind, BestDay | null>;
export interface PersonalBests {
  /** Kinds that could be read. A kind left out shows "not available". */
  read: Record<RecordKind, boolean>;
  /** By dataset key (statsKey in dataset_stats.ts). */
  byDataset: Map<string, Bests>;
  /** Every dataset added together, day by day. */
  all: Bests;
}

/** The same key Dataset Stats uses for a dataset (statsKey). */
function keyOf(raw: string | null | undefined): string {
  return datasetKey(canonicalDataset(raw ?? '') || raw || null);
}

let dayFmt: Intl.DateTimeFormat | null = null;
/** The player's calendar day for a moment, as YYYY-MM-DD. */
export function localDay(t: number | string): string {
  dayFmt ??= new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
  return dayFmt.format(new Date(t));
}

type Tally = Map<string, Map<string, number>>;          // dataset -> day -> count
function add(t: Tally, ds: string, day: string, n: number) {
  if (!(n > 0)) return;
  let m = t.get(ds);
  if (!m) t.set(ds, m = new Map());
  m.set(day, (m.get(day) ?? 0) + n);
}
/** The biggest day; on a tie, the first day it was reached. */
function best(days: Map<string, number> | undefined): BestDay | null {
  let out: BestDay | null = null;
  for (const [day, value] of days ?? []) {
    if (!out || value > out.value || (value === out.value && day < out.day)) out = { value, day };
  }
  return out;
}

async function pages(query: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: any }>): Promise<any[] | null> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error || !data) return null;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function cellsTally(uid: string): Promise<Tally | null> {
  try {
    const { supabase } = await import('../supabase');
    const rows = await pages((a, b) => supabase.from('ew_cell_completions').select('dataset,cell,done_at')
      .eq('user_id', uid).order('cell', { ascending: true }).range(a, b));
    if (!rows) return null;
    const t: Tally = new Map();
    for (const r of rows) if (r.done_at) add(t, keyOf(r.dataset), localDay(r.done_at), 1);
    return t;
  } catch { return null; }
}

async function editsTally(uid: string): Promise<Tally | null> {
  try {
    const hours = await editHours(uid);
    if (!hours) return null;
    const t: Tally = new Map();
    for (const h of hours) add(t, keyOf(h.dataset), localDay(h.hour), h.merges + h.splits);
    return t;
  } catch { return null; }
}

async function annotationsTally(uid: string): Promise<Tally | null> {
  try {
    const { supabase } = await import('../supabase');
    const rows = await pages((a, b) => supabase.from('edit_log').select('id,timestamp,dataset,metadata')
      .eq('user_id', uid).eq('operation', 'annotate').not('success', 'is', false)
      .order('timestamp', { ascending: true }).order('id', { ascending: true }).range(a, b));
    if (!rows) return null;
    const t: Tally = new Map();
    for (const r of rows) {
      // The tally rule of ew_dataset_work: a whole number of up to 6 digits.
      const c = String(r.metadata?.count ?? '');
      if (/^[0-9]{1,6}$/.test(c)) add(t, keyOf(r.dataset), localDay(r.timestamp), Number(c));
    }
    return t;
  } catch { return null; }
}

function build(tallies: Record<RecordKind, Tally | null>): PersonalBests {
  const byDataset = new Map<string, Bests>();
  const all = { cells: null, edits: null, annotations: null } as Bests;
  for (const kind of RECORD_KINDS) {
    const t = tallies[kind];
    if (!t) continue;
    const sum = new Map<string, number>();
    for (const [ds, days] of t) {
      let b = byDataset.get(ds);
      if (!b) byDataset.set(ds, b = { cells: null, edits: null, annotations: null });
      b[kind] = best(days);
      for (const [day, n] of days) sum.set(day, (sum.get(day) ?? 0) + n);
    }
    all[kind] = best(sum);
  }
  return {
    read: { cells: !!tallies.cells, edits: !!tallies.edits, annotations: !!tallies.annotations },
    byDataset, all,
  };
}

/** Kept for a minute: switching dataset tabs does not read again. */
let kept: { uid: string; at: number; p: Promise<PersonalBests> } | null = null;
export function loadPersonalBests(uid: string): Promise<PersonalBests> {
  if (kept && kept.uid === uid && Date.now() - kept.at < 60_000) return kept.p;
  const p = Promise.all([cellsTally(uid), editsTally(uid), annotationsTally(uid)])
    .then(([cells, edits, annotations]) => build({ cells, edits, annotations }));
  kept = { uid, at: Date.now(), p };
  return p;
}

/** For tests and the screenshot harness: records from per-day counts. */
export function bestsFromDays(days: Partial<Record<RecordKind, { dataset: string; day: string; n: number }[]>>): PersonalBests {
  const tallies = { cells: null, edits: null, annotations: null } as Record<RecordKind, Tally | null>;
  for (const kind of RECORD_KINDS) {
    const rows = days[kind];
    if (!rows) continue;
    const t: Tally = new Map();
    for (const r of rows) add(t, keyOf(r.dataset), r.day, r.n);
    tallies[kind] = t;
  }
  return build(tallies);
}
