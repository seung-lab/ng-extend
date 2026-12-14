/**
 * Completions from the Delta menu (Amy 2026-09-28: "use the Delta menu for
 * completions; write to the spreadsheet with the NG state link, ID, segID").
 *
 * "Mark as Proofread" in the Delta menu (and the Cell Profile) writes CAVE as
 * before. When the cell is a row of the dataset's Cell Library sheet it ALSO:
 *   1. finds that row, following the edit history when proofreading gave the
 *      cell a new root id (PCG lineage, see ancestorAmong),
 *   2. claims the row for you if nobody holds it (or uses your claim),
 *   3. marks the claim complete with the current root as the final segment,
 *   4. writes the sheet: Proofreader, Status, Date Complete, Final SegID and
 *      Final Link (a short link of your current view).
 *
 * planMenuCompletion runs BEFORE the CAVE write, so a row claimed by someone
 * else stops the whole completion instead of leaving CAVE and the sheet
 * disagreeing. finishMenuCompletion runs after CAVE succeeds.
 */
import { useIssueTagStore, useProofreadingBackendStore, useProofreadingQueueStore, type QueueItem, type ProofreadingTask } from '../store';
import { getDatasetCaveConfig } from '../config';
import { currentDatasetTag, currentSegLayer } from '../datasets';
import { removeHighlightsOfCells } from './highlight';
import { ancestorAmong, getRootFromSupervoxel } from '../widgets/pcg_service';
import { mintShortStateLink } from './state_link';
import { syncCellToSheet, completeStatusesFor, marksProofread, AXON_COMPLETE } from '../sheet_sync';
import { RACE_CELLS, RACE_NAME, RACE_DATASET, raceOpen } from '../data/race-the-lab';
import { announceRaceDone, announceRaceEnded } from './race_cheer';

export interface MenuCompletionPlan {
  /** Set when the completion must not go ahead; shown to the player. */
  blocked?: string;
  /** The sheet row, or undefined when the cell is not a Cell Library cell. */
  row?: QueueItem;
  task?: ProofreadingTask;
  dataset: string;
  segId: string;
  /** MEC: the menu was opened on a cell's NUCLEUS (its own segment there).
   *  This is the cell around it, which is what gets marked complete. */
  cellRoot?: string;
  /** A Cell Library cell that is in no sheet (Race the Lab): its claim is
   *  completed and nothing is written to the sheet. */
  noSheet?: boolean;
}

function viewerPoint(): [number, number, number] {
  const pos = (window as any)['viewer']?.navigationState?.position?.value;
  return pos && pos.length >= 3
    ? [Math.round(pos[0]), Math.round(pos[1]), Math.round(pos[2])]
    : [0, 0, 0];
}

function parsePoint(s: string): [number, number, number] | null {
  const n = (s || '').split(/[\s,]+/).map(Number).filter(v => !Number.isNaN(v));
  return n.length >= 3 ? [n[0], n[1], n[2]] : null;
}

export async function planMenuCompletion(segId: string): Promise<MenuCompletionPlan> {
  const dataset = currentDatasetTag();
  const plan: MenuCompletionPlan = { dataset, segId };
  const cfg = getDatasetCaveConfig(dataset);
  const sheetUrl = cfg.cellLibrarySheetUrl;
  if (!sheetUrl) {
    // No segment-ID sheet (MEC, Sandbox): the Cell Library tasks are the list.
    // MEC's server writes the sheet by the task's starting point (sheet-policy.js).
    if (cfg.annotationLog || cfg.cellsFromTasks) await planFromTasks(plan);
    return plan;
  }

  const queue = useProofreadingQueueStore();
  if (queue.sheetUrl !== sheetUrl || !queue.items.length) await queue.loadFromSheet(sheetUrl, dataset);
  const rows = queue.items;
  // Whether this is a Cell Library cell could not be worked out (the list or
  // the cell's edit history did not load). That used to be treated as "not a
  // Cell Library cell": the cell was marked proofread with no ending asked
  // for and nothing written to the sheet, and the player had to fill in the
  // date, ID and link by hand (Nseraf 2026-10-10). Stop instead, before
  // anything is saved, and say so. Every caller already shows `blocked`.
  const cannotTell = 'Could not check this cell against the cell list just now, so nothing was saved. Try again in a moment.';
  if (!rows.length) { plan.blocked = cannotTell; return plan; }
  // A Race the Lab cell first: it is in no sheet, so the Delta menu marked it
  // proofread and left its claim open (Krzysztof Kruk, report 658).
  if (await planRaceCell(plan) || plan.blocked) return plan;
  let row = rows.find(r => r.segId === segId || r.finalSegId === segId);
  if (!row) {
    // One of your own claims, by its current ID (kept up to date from the
    // claim's fixed point): no history lookup needed.
    const backend = useProofreadingBackendStore();
    const mine = backend.tasks.find(t => t.assigned_to === backend.userId
      && (t.status === 'assigned' || t.status === 'in_progress')
      && (backend.liveRoots[t.id] === segId || t.final_segment_id === segId));
    if (mine) row = rows.find(r => r.segId === mine.segment_id);
  }
  let viaAncestry = false;
  if (!row) {
    // Edited since it was listed: the sheet's Start SegID is an ancestor.
    // The lookup can fail for a moment; ask twice before giving up.
    let hit = await ancestorAmong(segId, rows.map(r => r.segId));
    if (hit === undefined) {
      await new Promise(r => setTimeout(r, 1200));
      hit = await ancestorAmong(segId, rows.map(r => r.segId));
    }
    if (hit === undefined) { plan.blocked = cannotTell; return plan; }
    if (hit) { row = rows.find(r => r.segId === hit); viaAncestry = !!row; }
  }
  if (!row) return plan;  // truly not a Cell Library cell: CAVE only
  plan.row = row;

  const backend = useProofreadingBackendStore();
  await backend.loadTasks(dataset);
  // A paged list (Retina) may not hold this cell's task yet.
  await backend.findTasks(dataset, [row.segId]);
  let task = backend.tasks.find(t => t.segment_id === row!.segId);
  if (!task && backend.tasks.some(t => t.assigned_to === backend.userId && backend.isTaskCell(t, segId))) {
    // My claim on this cell, still under a rewritten ID: put the listed ID
    // back first, or the cell was claimed a second time and the sheet refused
    // it (annkri, report 150).
    await backend.repairListedIds(rows.map(r => r.segId));
    task = backend.tasks.find(t => t.segment_id === row!.segId);
  }
  // Found only through the edit history: a listed cell merged into this one long ago (a glia, often)
  // left its row and task in this cell's past. It is this cell only if the task's own point is in
  // this cell now (Nseraf, report 759: "someone else has completed this cell" on Müller cells nobody
  // completed).
  if (viaAncestry && task?.supervoxel_id) {
    const now = await getRootFromSupervoxel(task.supervoxel_id).catch(() => null);
    if (now && now !== segId) { plan.row = undefined; return plan; }
  }
  plan.task = task;
  if (task?.status === 'completed') {
    plan.blocked = task.assigned_to === backend.userId ? undefined
      : 'Someone else already completed this cell in the Cell Library.';
  } else if (task && (task.status === 'assigned' || task.status === 'in_progress')
             && task.assigned_to && task.assigned_to !== backend.userId) {
    plan.blocked = 'Another player has claimed this cell. Ask them, or pick another cell.';
  }
  return plan;
}

/** MEC: find the Cell Library task for this cell (following edits back to the
 *  task's root) and present it as the row to complete. */
async function planFromTasks(plan: MenuCompletionPlan) {
  const backend = useProofreadingBackendStore();
  await backend.loadTasks(plan.dataset);
  // MEC loads whole (under 1,000 tasks); a paged dataset at least has this cell.
  await backend.findTasks(plan.dataset, [plan.segId]);
  const tasks = backend.tasks.filter(t => t.segment_id && /^\d+$/.test(t.segment_id));
  let task = tasks.find(t => t.segment_id === plan.segId || t.final_segment_id === plan.segId);
  // Crosshairs in the nucleus (Ames 2026-09-29): complete the cell around it,
  // at its current root (the stored supervoxel follows it through edits).
  const byNucleus = !task && tasks.find(t => t.final_nucleus_id === plan.segId);
  if (byNucleus) {
    task = byNucleus;
    const root = byNucleus.supervoxel_id ? await getRootFromSupervoxel(String(byNucleus.supervoxel_id)).catch(() => null) : null;
    plan.cellRoot = root || byNucleus.segment_id;
    plan.segId = plan.cellRoot;
  }
  if (!task && tasks.length) {
    const hit = await ancestorAmong(plan.segId, tasks.map(t => t.segment_id));
    if (hit) task = tasks.find(t => t.segment_id === hit);
  }
  if (!task) return;  // not a Cell Library cell: logged only
  const index = (task.notes || '').match(/Sheet #([\w-]+)/)?.[1] ?? '';
  plan.task = task;
  plan.row = {
    segId: task.segment_id, index: index ? `#${index}` : '', nucCoords: task.nucleus_coords || '',
    somaCoords: task.soma_coords || '', finalSegId: task.final_segment_id || '', finalNucId: '',
    notes: task.notes || '', dataset: plan.dataset,
  };
  if (task.status === 'completed') {
    plan.blocked = task.assigned_to === backend.userId ? undefined
      : 'Someone else already completed this cell in the Cell Library.';
  } else if ((task.status === 'assigned' || task.status === 'in_progress') && task.assigned_to && task.assigned_to !== backend.userId) {
    plan.blocked = 'Another player has claimed this cell. Ask them, or pick another cell.';
  }
}

/** A Race the Lab cell: its claim is the row to complete. Your own open claim
 *  counts any time; one nobody holds only while the race is on. */
async function planRaceCell(plan: MenuCompletionPlan): Promise<boolean> {
  if (plan.dataset !== RACE_DATASET) return false;
  const backend = useProofreadingBackendStore();
  await backend.loadTasks(plan.dataset);
  if (raceOpen()) await backend.findTasks(plan.dataset, RACE_CELLS.map(c => c.now));
  const tasks = backend.tasks.filter(t => t.quest_category === RACE_NAME && /^\d+$/.test(String(t.segment_id || ''))
    && (raceOpen() || t.assigned_to === backend.userId));
  if (!tasks.length) return false;
  let task = tasks.find(t => t.segment_id === plan.segId || t.final_segment_id === plan.segId || backend.isTaskCell(t, plan.segId));
  if (!task) {
    // Your own claims by their fixed point: the cell there now, however it was
    // edited. Does not need the edit history, which fails at times.
    for (const t of tasks) {
      if (t.assigned_to !== backend.userId || !t.supervoxel_id) continue;
      const root = await getRootFromSupervoxel(String(t.supervoxel_id)).catch(() => null);
      if (root && root === plan.segId) { task = t; break; }
    }
  }
  if (!task) {
    // Edited since it was listed. One more try: the lookup can fail for a moment.
    let hit = await ancestorAmong(plan.segId, tasks.map(t => t.segment_id));
    if (hit === undefined) {
      await new Promise(r => setTimeout(r, 1200));
      hit = await ancestorAmong(plan.segId, tasks.map(t => t.segment_id));
    }
    if (hit === undefined) {
      // Cannot tell: with a race cell of your own still open, do not risk
      // marking it proofread without its claim.
      if (tasks.some(t => t.assigned_to === backend.userId && t.status !== 'completed'))
        plan.blocked = 'Could not check this cell against your Race the Lab cell just now, so nothing was saved. Try again in a moment.';
      return false;
    }
    if (hit) task = tasks.find(t => t.segment_id === hit);
  }
  if (!task) return false;
  plan.task = task;
  plan.noSheet = true;
  const n = RACE_CELLS.findIndex(c => c.now === task!.segment_id || c.listed === task!.segment_id) + 1;
  plan.row = {
    segId: task.segment_id, index: n ? `Mystery Cell ${n}` : '', nucCoords: task.nucleus_coords || '',
    somaCoords: task.soma_coords || '', finalSegId: task.final_segment_id || '', finalNucId: '',
    notes: '', dataset: plan.dataset,
  };
  if (task.status === 'completed') {
    plan.blocked = task.assigned_to === backend.userId ? undefined : 'Someone else already completed this Race the Lab cell.';
  } else if ((task.status === 'assigned' || task.status === 'in_progress') && task.assigned_to && task.assigned_to !== backend.userId) {
    plan.blocked = 'Another player is on this Race the Lab cell. Pick another one.';
  }
  return true;
}

/** The player's own completed Cell Library cell that this ID is, if any:
 *  by the ID it was completed as, the ID it was listed under, or its
 *  current ID. Unmarking such a cell reopens it. */
export function myCompletedTaskFor(segId: string): ProofreadingTask | undefined {
  const backend = useProofreadingBackendStore();
  const dataset = currentDatasetTag();
  return backend.tasks.find(t => t.status === 'completed' && t.assigned_to === backend.userId
    && (!(t as any).dataset || (t as any).dataset === dataset)
    && (t.final_segment_id === segId || t.segment_id === segId || backend.liveRoots[t.id] === segId));
}

/** After a cell was unmarked: if it is the player's own completed Cell
 *  Library cell, it goes back to being their open claim and the sheet row to
 *  WIP. Returns a short note for the menu ('' when it is not such a cell). */
export async function reopenAfterUnmark(segId: string): Promise<string> {
  const task = myCompletedTaskFor(segId);
  if (!task) return '';
  const problem = await useProofreadingBackendStore().reopenTask(task.id);
  // An expired Sandbox practice cell: the reason says it all.
  if (/back into play/i.test(problem)) return problem;
  return problem
    ? `Unmarked in CAVE, but the Cell Library still shows it completed: ${problem}`
    : 'Reopened: it is back in your claims, and its sheet row says WIP.';
}

/** Empty the player's own local annotation layers (points, lines, boxes,
 *  highlights) once a cell is complete, since that markup does not apply to
 *  the next cell. The layers stay; shared ones (Scout tags, AI candidates)
 *  are left alone, as are layers whose annotations come from a server.
 *
 *  `done`: the cell just completed (every id it is known by). With other
 *  cells still showing, their markup must survive: a player who marked
 *  several cells and then completed them one by one lost every mark after
 *  the first, so those cells reached the sheet with empty annotation layers
 *  (2026-10-08). Then only this cell's highlights go, and the rest stays
 *  until the last of those cells is completed. Without `done` (a batch,
 *  which completes everything on show) all of it is cleared. */
export function clearOwnAnnotations(done?: string[]) {
  if (done && othersShowing(done)) {
    try { removeHighlightsOfCells(done); } catch (e) { console.warn('[menuComplete] could not clear this cell\'s highlights', e); }
    return;
  }
  const issueTags = useIssueTagStore();
  for (const managed of (window as any)['viewer']?.layerManager?.managedLayers ?? []) {
    if (managed.archived || issueTags.isTagStoreLayer(managed.name)) continue;
    try { managed.layer?.localAnnotations?.clear(); } catch (e) {
      console.warn('[menuComplete] could not clear', managed.name, e);
    }
  }
}

/** True when a cell other than the completed one is showing in the view. If
 *  the view cannot be read, say yes: keeping markup is the safe mistake. */
function othersShowing(done: string[]): boolean {
  try {
    const visible = currentSegLayer()?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    if (!visible) return true;
    const mine = new Set(done.filter(Boolean).map(String));
    for (const id of visible) if (!mine.has(id.toString())) return true;
    return false;
  } catch { return true; }
}

/** For a batch (Batch Processor): the point captured on each cell, and one
 *  view link minted for the whole batch instead of one per cell. */
export interface FinishOptions {
  point?: [number, number, number];
  link?: string | null;
  /** Leave the player's markup for the caller to clear (a batch clears it
   *  once at the end, so a cell that fails keeps its points). */
  keepMarkup?: boolean;
  /** How the cell ended and the player's notes, as the Cell Library's own
   *  Complete form collects them (completion_details.ts). Written to the
   *  sheet's Status and Notes columns. */
  status?: string;
  notes?: string;
}

/** True when completing this plan writes the Cell Library sheet for the first
 *  time, so the ending and notes should be asked for before it goes ahead. */
export function needsCompletionDetails(plan: MenuCompletionPlan | null): boolean {
  return !!plan?.row && !plan.blocked && plan.task?.status !== 'completed';
}

/** Claim (if needed), complete the claim and write the sheet. Returns a short
 *  note for the menu, or throws with a plain-English message. */
export async function finishMenuCompletion(plan: MenuCompletionPlan, opts: FinishOptions = {}): Promise<string> {
  if (!plan.row) return '';
  const backend = useProofreadingBackendStore();
  const row = plan.row;
  let task = plan.task;
  const wasOpen = task?.status !== 'completed';
  const here = () => opts.point ?? viewerPoint();

  if (task?.status !== 'completed') {
    if (!task || task.assigned_to !== backend.userId) {
      const point = parsePoint(row.somaCoords) ?? parsePoint(row.nucCoords) ?? here();
      const claimed = task
        ? { ok: await backend.claimTask(task.id), reason: backend.error }
        : await backend.claimCell(point, row.segId);
      if (!claimed.ok) throw new Error(`Saved, but the sheet was not updated: ${claimed.reason || 'could not claim this cell'}.`);
      await backend.loadTasks(plan.dataset);
      await backend.findTasks(plan.dataset, [row.segId]);
      task = backend.tasks.find(t => t.segment_id === row.segId);
      if (!task) throw new Error('Saved, but the Cell Library claim could not be found.');
    }
    await backend.completeTask(task.id, plan.segId, here().join(', '), opts.status === AXON_COMPLETE ? 'axon' : undefined);
  } else if (opts.status !== AXON_COMPLETE && completeStatusesFor(plan.dataset).some(s => s.value === AXON_COMPLETE)) {
    // The player's own MEC cell, finished before (as Axon complete), now
    // completed as the whole cell: the upgrade (Ames 2026-11-14). Logged
    // against its claim so it stays the same cell even under a new root id
    // (MEC has no lineage check), and becomes a whole cell, counted once.
    await backend.logEdit({ operation: 'complete_task', task_id: task.id, dataset: plan.dataset,
      metadata: { final_segment_id: plan.segId, upgrade: 'cell' } });
  }

  const link = opts.link !== undefined ? opts.link : await mintShortStateLink();
  if (plan.noSheet) {
    if (!opts.keepMarkup) clearOwnAnnotations([plan.segId, row.segId, row.finalSegId, task?.final_segment_id ?? ''].filter(Boolean) as string[]);
    await backend.loadTasks(plan.dataset);
    const n = RACE_CELLS.findIndex(c => c.now === row.segId || c.listed === row.segId) + 1;
    if (n && marksProofread(opts.status) && wasOpen) void announceRaceDone(backend.chatHandle, n);
    else if (n && wasOpen) void announceRaceEnded();
    return 'Race the Lab: your cell is complete.';
  }
  await syncCellToSheet('complete', row.segId, undefined, plan.dataset, link || undefined, opts.notes, opts.status);
  // After the Final Link has captured it: the markup belonged to this cell.
  if (!opts.keepMarkup) clearOwnAnnotations([plan.segId, row.segId, row.finalSegId, plan.cellRoot ?? '', task?.final_segment_id ?? ''].filter(Boolean) as string[]);
  await backend.loadTasks(plan.dataset);
  return link
    ? `Written to the sheet${row.index ? ` (${row.index})` : ''}.`
    : `Written to the sheet${row.index ? ` (${row.index})` : ''}, without a link (sign in to make one).`;
}
