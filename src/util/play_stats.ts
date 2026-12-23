/**
 * Numbers for the Play menu's tiles (Ames 2026-12-10: "can we put stats here
 * like # done/remaining type thing? A wall of text is boring"): how many are
 * open, how many are done out of how many, and the player's own.
 *
 * The menu opens on any dataset, with or without the Cell Library, so each
 * number is read here on its own, small and cached:
 *   cells      counts of the dataset's tasks (the Cell Library's own rule)
 *   fragments  the pool's counts, as the Lost Fragments tab reads them
 *   quests     the quest list, which has a daily read cap: reused from the
 *              page when it has it, and kept for a quarter of an hour here
 * A number that could not be read stays null and its tile just leaves it out.
 */
import { reactive } from 'vue';
import { canonicalDataset, segLayerName, type DatasetEntry } from '../datasets';
import { listQuests, nameKey, QUEST_KEY, QUEST_V2, QUEST_1_RETIRED, type QuestKey } from '../annotation_quests';
import { heldFragments, refreshHeldFragments, fragmentGroup, draftSteps, bestDraft } from './my_fragments';
import { BK_TITLE, ROGUE_TITLE, GLIA_CENSUS_TAB_TITLE } from './fragment_focus';
import { ROGUE_IDS } from './rogue_nuclei';
import { GLIA_CENSUS_IDS } from './glia_census';
import { useProofreadingBackendStore } from '../store';
import { questPicked } from '../annotation_quests';
import { play } from './play';

export interface ModeStats {
  /** Free to take now. */
  open: number | null;
  done: number | null;
  total: number | null;
  /** The player's own: finished, and in hand now. */
  mineDone: number | null;
  mineNow: number | null;
  /** "step 1 of 3" for a fragment in hand. */
  mineStep?: string;
  /** Practice with no finish line (the Training Sim): no count, no bar. */
  always?: boolean;
  /** The player's line, whole, where done and in progress do not say it. */
  mineLine?: string;
}
export type StatKey = string;  // 'cells:<dataset id>', 'fragments', 'bk', 'quests', 'quests2'
export const playStats = reactive<Record<StatKey, ModeStats | undefined>>({});
export const cellsKey = (ds: DatasetEntry) => 'cells:' + ds.id;

const CELL_ID_RE = '^ *[1-9][0-9]* *$';
const FRESH_MS = 60_000;
const QUEST_FRESH_MS = 15 * 60_000;
const readAt: Record<string, number> = {};
const reading: Record<string, Promise<void> | undefined> = {};

function once(key: string, fresh: number, read: () => Promise<void>): Promise<void> {
  if (reading[key]) return reading[key]!;
  if (Date.now() - (readAt[key] || 0) < fresh) return Promise.resolve();
  const p = read().then(() => { readAt[key] = Date.now(); }, () => { /* the tile leaves the number out */ })
    .finally(() => { reading[key] = undefined; });
  reading[key] = p;
  return p;
}
const uid = () => { try { return String(useProofreadingBackendStore().userId || ''); } catch { return ''; } };

/** Mapping on a dataset: BC Challenge, MEC mapping, the Training Sim. */
export function loadCellStats(ds: DatasetEntry, withMine = true): Promise<void> {
  const key = cellsKey(ds);
  return once(key + (withMine ? '' : ':lite'), FRESH_MS, async () => {
    // The Training Sim is practice: its cells are played again and again, so
    // "83 of 160 done" means nothing there (Ames 2026-12-11: "what happens
    // when sim is 200% done?"). It is always open, and the line is the
    // player's own accuracy.
    if (ds.section === 'sandbox') {
      let mineLine = '';
      if (withMine && uid()) {
        const m = await import('../sandbox_match').then(x => x.sandboxAccuracy()).catch(() => null);
        if (m && m.cells && m.accuracy != null) mineLine = `Your accuracy: ${m.accuracy}% over ${m.cells.toLocaleString('en-US')} sim ${m.cells === 1 ? 'cell' : 'cells'}`;
        else if (m) mineLine = "You haven't tried this yet";
      }
      playStats[key] = { open: null, done: null, total: null, mineDone: null, mineNow: null, always: true, mineLine: mineLine || playStats[key]?.mineLine };
      return;
    }
    const { supabase } = await import('../supabase');
    const tag = canonicalDataset(segLayerName(ds));
    const count = async (statuses: string[], mine = false) => {
      let q = supabase.from('proofreading_tasks').select('id', { count: 'exact', head: true })
        .eq('dataset', tag).filter('segment_id', 'match', CELL_ID_RE).in('status', statuses);
      if (mine) q = q.eq('assigned_to', uid());
      const r = await q;
      return r.error ? null : r.count ?? 0;
    };
    const me = withMine && uid();
    const [open, claimed, done, mineNow, mineDone] = await Promise.all([
      count(['pending']),
      withMine ? count(['assigned', 'in_progress']) : Promise.resolve(null),
      withMine ? count(['completed']) : Promise.resolve(null),
      me ? count(['assigned', 'in_progress'], true) : Promise.resolve(null),
      me ? import('./dataset_contribution').then(m => m.loadContribution(ds, me)).then(c => c.completions, () => null) : Promise.resolve(null),
    ]);
    const was = playStats[key];
    playStats[key] = {
      open,
      done: done ?? was?.done ?? null,
      total: open != null && claimed != null && done != null ? open + claimed + done : was?.total ?? null,
      mineNow: mineNow ?? was?.mineNow ?? null,
      mineDone: mineDone ?? was?.mineDone ?? null,
    };
  });
}

/** Lost Fragments and B/K Dendrites: one read of the pool's counts serves both. */
export function loadFragmentStats(withMine = true): Promise<void> {
  return once(withMine ? 'fragments' : 'fragments:lite', FRESH_MS, async () => {
    const { secureWrite } = await import('../secure_write');
    const res = await secureWrite<{ counts?: Record<string, { total: number; done: number }> }>('fragments.pool' as any, { difficulty: 'easy', n: 1 });
    const c = res?.counts || {};
    const sum = (keys: string[]) => keys.reduce((a, k) => ({ total: a.total + (c[k]?.total || 0), done: a.done + (c[k]?.done || 0) }), { total: 0, done: 0 });
    // B/K Dendrites has two sets (bk, bk2): both are its tile, neither is Lost Fragments'.
    const BK_KEYS = ['bk', 'bk2'];
    const lost = sum(Object.keys(c).filter(k => !BK_KEYS.includes(k)));
    const bk = sum(BK_KEYS);
    if (withMine && !heldFragments.loaded) await refreshHeldFragments().catch(() => { /* no "in progress" line */ });
    const held = heldFragments.loaded ? heldFragments.list : null;
    const isBk = (id: string) => fragmentGroup(id) === BK_TITLE || /b\/k/i.test(fragmentGroup(id));
    // A Rogue Nucleus in hand is its own tile's, not Lost Fragments'.
    const isRogue = (id: string) => ROGUE_IDS.has(id) || fragmentGroup(id) === ROGUE_TITLE || GLIA_CENSUS_IDS.has(id) || fragmentGroup(id) === GLIA_CENSUS_TAB_TITLE;
    const mine = (wantBk: boolean) => {
      if (!held) return { mineNow: null as number | null, mineStep: undefined as string | undefined };
      const list = held.filter(f => isBk(f.id) === wantBk && !isRogue(f.id));
      const steps = list.length ? draftSteps(bestDraft(list[0])) : 0;
      return { mineNow: list.length, mineStep: list.length === 1 && steps ? `step ${steps} of 3` : undefined };
    };
    const make = (t: { total: number; done: number }, wantBk: boolean): ModeStats | undefined => t.total
      ? { open: Math.max(0, t.total - t.done), done: t.done, total: t.total, mineDone: null, ...mine(wantBk) } : undefined;
    playStats.fragments = make(lost, false);
    playStats.bk = make(bk, true);
  });
}

/** Rogue Nuclei (Ames 2026-12-18): its list is in the game, so done and held
 *  come from the server's answers and claims (fragments.list). */
export function loadRogueStats(): Promise<void> {
  return once('rogue', FRESH_MS, async () => {
    const { secureWrite } = await import('../secure_write');
    const res = await secureWrite<{ mine?: { fragment_id: string }[]; others?: string[]; held?: string[]; myClaims?: { fragment_id: string }[] }>('fragments.list' as any);
    const done = new Set([...(res?.mine || []).map(m => String(m.fragment_id)), ...(res?.others || []).map(String)].filter(id => ROGUE_IDS.has(id)));
    const heldByOthers = (res?.held || []).map(String).filter(id => ROGUE_IDS.has(id) && !done.has(id)).length;
    const mineNow = (res?.myClaims || []).filter(c => ROGUE_IDS.has(String(c.fragment_id)) && !done.has(String(c.fragment_id))).length;
    const mineDone = (res?.mine || []).filter(m => ROGUE_IDS.has(String(m.fragment_id))).length;
    playStats.rogue = { open: Math.max(0, ROGUE_IDS.size - done.size - heldByOthers - mineNow), done: done.size, total: ROGUE_IDS.size, mineDone, mineNow };
  });
}
/** Glia Quest (Ames 2026-12-18), as Rogue Nuclei: its list is in the game, so done and held
 *  come from the server's answers and claims (fragments.list). */
export function loadGliaCensusStats(): Promise<void> {
  return once('gliadec', FRESH_MS, async () => {
    const { secureWrite } = await import('../secure_write');
    const res = await secureWrite<{ mine?: { fragment_id: string }[]; others?: string[]; held?: string[]; myClaims?: { fragment_id: string }[] }>('fragments.list' as any);
    const done = new Set([...(res?.mine || []).map(m => String(m.fragment_id)), ...(res?.others || []).map(String)].filter(id => GLIA_CENSUS_IDS.has(id)));
    const heldByOthers = (res?.held || []).map(String).filter(id => GLIA_CENSUS_IDS.has(id) && !done.has(id)).length;
    const mineNow = (res?.myClaims || []).filter(c => GLIA_CENSUS_IDS.has(String(c.fragment_id)) && !done.has(String(c.fragment_id))).length;
    const mineDone = (res?.mine || []).filter(m => GLIA_CENSUS_IDS.has(String(m.fragment_id))).length;
    playStats.gliadec = { open: Math.max(0, GLIA_CENSUS_IDS.size - done.size - heldByOthers - mineNow), done: done.size, total: GLIA_CENSUS_IDS.size, mineDone, mineNow };
  });
}

/** The Glia Quest recheck: one or fused (Ames 2026-12-20). */
export function loadGliaRecheckStats(): Promise<void> {
  return once('gliarecheck', FRESH_MS, async () => {
    const { secureWrite } = await import('../secure_write');
    const r = await secureWrite<{ open: [string, string][]; done: number }>('fragments.gliaRecheck');
    playStats.gliarecheck = { open: r.open.length, done: r.done, total: r.open.length + r.done } as ModeStats;
  });
}
/** Glia Quest Stage 2, fused glia to cut apart. */
export function loadGliaSplitStats(): Promise<void> {
  return once('gliasplit', FRESH_MS, async () => {
    const { gliaStatus, gliaPairs } = await import('../glia_split');
    const st = await gliaStatus();
    if (!st.installed) return;
    if (!st.unlocked) { playStats.gliasplit = { mineLine: `Opens after ${st.unlockAfter} answers in Stage 1. You have ${st.answered}.` } as ModeStats; return; }
    const r = await gliaPairs();
    const mineNow = r.pairs.filter(p => p.mine).length, open = r.pairs.length - mineNow;
    playStats.gliasplit = { open: open || (mineNow ? null : 0), done: st.splitAll + (st.oneAll || 0), total: r.pairs.length + (r.heldByOthers || 0) + st.splitAll + (st.oneAll || 0), mineDone: st.split, mineNow } as ModeStats;
  });
}

/** A Cilia Quest. The list has a daily read cap, so it is read rarely. */
export function loadQuestStats(mode: 'quests' | 'quests2'): Promise<void> {
  const quest: QuestKey = mode === 'quests2' ? QUEST_V2 : QUEST_KEY;
  return once(mode, QUEST_FRESH_MS, async () => {
    const r = await listQuests(quest);
    let names: string[] = [r.you];
    try { const b = useProofreadingBackendStore() as any; names = [r.you, b.userName, b.username]; } catch { /* the sheet's name alone */ }
    const keys = new Set(names.map(nameKey).filter(Boolean));
    const mine = r.rows.filter(x => !!x.annotator && keys.has(nameKey(x.annotator)));
    const mineDone = mine.filter(x => !!x.status).length;
    const mineNow = mine.length - mineDone;
    const c = r.counts;
    playStats[mode] = c
      ? { open: c.open, done: c.done + mineDone, total: c.total, mineDone, mineNow }
      : { open: r.rows.filter(x => !x.annotator && !x.status).length, done: r.rows.filter(x => !!x.status).length, total: r.rows.length, mineDone, mineNow };
  });
}

/** Which Cilia Quest the Play menu and the dataset cards lead with: Quest 2
 *  (Ames 2026-12-14: "Default the view to Cilia Quest 2"), unless the player
 *  is in Quest 1 right now or Quest 2 has nothing open. */
export function ciliaLead(): 'quests' | 'quests2' {
  if (QUEST_1_RETIRED) return 'quests2';
  if (play.on === 'quests') return questPicked.key === QUEST_V2 ? 'quests2' : 'quests';
  return playStats.quests2?.open === 0 ? 'quests' : 'quests2';
}

/** After a Complete, Submit or claim the numbers are stale: read again next time. */
export function forgetPlayStats() { for (const k of Object.keys(readAt)) delete readAt[k]; }
try {
  document.addEventListener('nge:play-stopped', forgetPlayStats);
} catch { /* no page */ }
