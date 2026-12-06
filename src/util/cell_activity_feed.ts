/**
 * The plain rules behind "In progress" (util/cell_activity.ts): which edits
 * count, whose, and which cell ids they belong to. No browser, no network,
 * so they can be checked on their own.
 */

/** One edit from the chunked graph's operation_details. */
export interface FeedOp {
  id: number;
  /** When it was made, ms. */
  at: number;
  /** The lab login (CAVE user id) that made it. */
  user: string;
  /** The cell ids the edit made. Empty when the edit failed. */
  roots: string[];
}

/** The newest edit known for a cell id. */
export interface CellActivity {
  at: number;
  user: string;
  opId: number;
}

/** An edit this recent means someone is on the cell (Ames 2026-11-30). */
export const IN_PROGRESS_MS = 30 * 60_000;
/** Edits are kept this long, so a row's id from earlier today still matches. */
export const KEEP_MS = 3 * 3600_000;
/** More edits than this in one minute is a script, not a person at a cell
 *  (seen 2026-11-24: one MEC login made 160 a minute). */
export const BULK_PER_MINUTE = 20;

const stamp = (value: unknown): number => {
  if (typeof value === 'number') return value < 1e11 ? value * 1000 : value;
  if (typeof value !== 'string') return NaN;
  const iso = value.trim().replace(' ', 'T');
  return Date.parse(iso + (/[zZ]$|[+-]\d\d:?\d\d$/.test(iso) ? '' : 'Z'));
};

/** The successful edits in an operation_details answer (already read with
 *  long numbers as text), oldest first, and the highest id it held. */
export function readOps(data: any): { ops: FeedOp[]; top: number } {
  const ops: FeedOp[] = [];
  let top = 0;
  for (const [key, row] of Object.entries((data && typeof data === 'object') ? data as Record<string, any> : {})) {
    const id = Number(key);
    if (!Number.isSafeInteger(id) || id <= 0 || !row || typeof row !== 'object') continue;
    top = Math.max(top, id);
    const at = stamp(row.timestamp ?? row.operation_ts);
    const roots = (Array.isArray(row.roots) ? row.roots : []).map(String).filter((r: string) => /^\d{6,}$/.test(r));
    if (Number(row.operation_status) !== 0 || !roots.length || !Number.isFinite(at) || row.user == null) continue;
    ops.push({ id, at, user: String(row.user), roots });
  }
  ops.sort((a, b) => a.id - b.id);
  return { ops, top };
}

/** Logins that edited faster than a person does, in any one minute. */
export function bulkUsers(ops: FeedOp[], perMinute = BULK_PER_MINUTE): Set<string> {
  const counts = new Map<string, number>();
  const out = new Set<string>();
  for (const op of ops) {
    const key = `${op.user}|${Math.floor(op.at / 60_000)}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > perMinute) out.add(op.user);
  }
  return out;
}

/** Each earlier id of a cell, from a lineage_graph answer's links
 *  ({source: earlier, target: later}): for every id, the ids it came from,
 *  however many edits back. */
export function ancestorsOf(links: { source: string; target: string }[], roots: string[]): Map<string, string[]> {
  const before = new Map<string, string[]>();
  for (const l of links) {
    const list = before.get(String(l.target));
    if (list) list.push(String(l.source)); else before.set(String(l.target), [String(l.source)]);
  }
  const out = new Map<string, string[]>();
  for (const root of roots) {
    const seen = new Set<string>();
    const todo = [root];
    while (todo.length && seen.size < 5000) {
      for (const prev of before.get(todo.pop() as string) ?? []) {
        if (!seen.has(prev) && prev !== root) { seen.add(prev); todo.push(prev); }
      }
    }
    out.set(root, [...seen]);
  }
  return out;
}

/** The newest edit per cell id: the ids each edit made, and every earlier id
 *  of those cells (`earlier`), so a list still showing an old id matches.
 *  Edits by `skip` logins (scripts) are left out. */
export function activityByCell(ops: FeedOp[], earlier: Map<string, string[]>, skip: Set<string>): Map<string, CellActivity> {
  const out = new Map<string, CellActivity>();
  const put = (id: string, a: CellActivity) => {
    const had = out.get(id);
    if (!had || a.at > had.at) out.set(id, a);
  };
  for (const op of ops) {
    if (skip.has(op.user)) continue;
    const a = { at: op.at, user: op.user, opId: op.id };
    for (const root of op.roots) {
      put(root, a);
      for (const old of earlier.get(root) ?? []) put(old, a);
    }
  }
  return out;
}

/** "just now", "4 min ago". */
export function agoText(at: number, now: number): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000);
  return min < 1 ? 'just now' : `${min} min ago`;
}

/** A Pyr player let a cell go (skipped it, released the claim, handed a quest
 *  back): `user` is their CAVE id, `ids` the cell's ids they had. */
export interface LetGo { user: string; at: number; ids: string[] }

/** The cell's editor let it go after their last edit on it, so it is no
 *  longer in progress (Ames 2026-12-06). An edit after that brings it back. */
export function letGoSince(rows: LetGo[], user: string, at: number, cellIds: Set<string>): boolean {
  return rows.some(r => r.user === user && r.at >= at && r.ids.some(id => cellIds.has(id)));
}
