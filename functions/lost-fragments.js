'use strict';
/**
 * Lost Fragments answers (Ames 2026-11-19: "a special lost fragment tag in our
 * cave table and backup in supabase", "eventually will write to a sheet",
 * "each fragment counts as a completed cell").
 *
 * The player's browser writes the CAVE point itself (tag lost_fragment in
 * eyewire_ii_cell_status_v2, with their own sign in) and hands the answer
 * here. This module:
 *   - keeps it in ew_lost_fragments (supabase-lost-fragments.sql), one row per
 *     player and fragment; Submit again updates the row;
 *   - reads the fragment's change log with the player's own CAVE sign in for
 *     their merges and cuts, and its size before and after for the volume;
 *   - writes the row to the researchers' sheet, "Pyr Lost Fragments results",
 *     columns A to P only (the lab's Q to U are never touched). Merges,
 *     cuts and volume stay in Supabase only, for points (Ames 2026-11-20).
 *
 *   fragments.submit   the answer; returns {first} so the game counts a
 *                      completed cell only once
 *   fragments.list     this player's answers, and which fragments anyone has
 *   fragments.caveId   the CAVE row for an answer saved while CAVE was down
 *   fragments.claim    Play landed on a fragment: it is this player's until
 *                      they Skip it or Submit it (Ames 2026-11-20). One claim
 *                      per player; a claim left alone for CLAIM_DAYS lapses
 *                      (a B/K piece: BK_CLAIM_HOURS).
 *   fragments.release  Skip: the fragment goes back to everyone.
 *   fragments.keep     the player edited the fragment: it stays theirs when
 *                      Play hands them the next one (Ames 2026-11-21: her
 *                      edited fragment went back to the pool). At most
 *                      KEEP_LIMIT at once; with that many, no new claims
 *                      until one is completed or skipped.
 *   fragments.progress the work so far on a claimed fragment (ticks, point,
 *                      type, note), its anchor supervoxel and current ID, as
 *                      the player goes (Ames 2026-11-21: treat it like a
 *                      claimed cell). Any work makes it a started (kept) one.
 *   fragments.glia     the fragment is a glia (Ames 2026-11-21: "If your cell is
 *                      a glia, mark it glia and do not proofread"): one glia,
 *                      or several cells fused together. Saved as an answer of
 *                      kind 'glia' (the lab's sheet says so), and the cell joins
 *                      the Muller Glia Quest's Stage 1 with this player's "yes":
 *                      that vote counts as a Quest, not a completed cell ("Glia
 *                      counts as a Quest"), and the cell waits there for the
 *                      quest's other players and, if fused, for splitting later.
 *   fragments.stash    part of a fragment belonged to another cell that is
 *                      not proofread yet: that cell goes into the Stashed
 *                      group for anyone to proofread, or the player keeps it
 *                      to proofread next (Ames 2026-11-20: "stash the other
 *                      cell for proofreading somehow - or let the player
 *                      choose to proofread it too"). Stashed cells are played
 *                      and answered like any fragment, group 'stashed'.
 *
 * Claims live only in ew_lost_fragment_claims, never in the sheet: players
 * skip through many fragments before settling on one, and the lab only
 * wants answers.
 */

const SHEET_ID = '1Ut0-X4ilf65enHs0SaLJf7CvZCs5wqVIZ5rmhgNGNi8';
const SHEET_TAB = 'Results';
const CG = 'https://minnie.microns-daf.com/segmentation/api/v1/table/stroeh_mouse_retina';
const L2 = 'https://minnie.microns-daf.com/l2cache/api/v1/table/stroeh_mouse_retina/attributes';
/** Players in the preview on live, beside admins (src/util/play.ts FRAGMENT_TESTERS). */
const TESTERS = new Set(['5bb0310a-b42d-4d13-937f-eab620794949']);  // Jan Lause
/** Open to every signed in player (Ames 2026-11-20: "let's get the Lost
 *  Fragments deployed!"). Play still asks for edit access on Retina. */
const OPEN = true;
const GROUPS = { easy: 'Easy', medium: 'Medium', hard: 'Hard', bk: 'B/K Dendrites', bk2: 'B/K Dendrites, second set', bk3: 'B/K Dendrites, third set', rogue: 'Rogue Nuclei', gliadec: 'Glia Quest', large: 'Large', smaller: 'Small', glia: 'Glia-like', soma: 'Soma-like', stashed: 'Stashed' };
/** The lab's hand-out list (Ames 2026-11-21: "This replaces the old list"),
 *  in ew_lost_fragment_pool (scripts/lost-fragments-import.py): played from
 *  the centre of the volume outward ("You want to work from the center of the
 *  volume outward"). */
const DIFFICULTIES = ['easy', 'medium', 'hard'];
/** B/K Dendrites (Ames 2026-12-09): pool fragments a collaborator's list of
 *  widefield amacrine review cells matched, tagged `bk` in the pool
 *  (supabase-lost-fragments-bk.sql). They MOVED there (Ames: "those lost
 *  fragments can move to the BK category"): Easy, Medium and Hard leave them out. */
const BK = 'bk';
/** The second B/K set (Ames 2026-12-10): fragments from the collaborator's
 *  three tiers of likely B/K dendrites (high, med, low), found by their
 *  synapses, that were not in Pyr yet. Pool rows with difficulty 'bk2' (and
 *  bk false, so code that knows only 'bk' never lists them); bk_tier holds the
 *  collaborator's tier. Same dendrite question as the first set. */
const BK2 = 'bk2';
/** The third B/K set (Ames 2026-12-14, "last batch of cells!"): the rest of
 *  the collaborator's WAC collection, new to Pyr, difficulty 'bk3' (bk false),
 *  played largest first. No tiers. */
const BK3 = 'bk3';
const BK_SETS = [BK, BK2, BK3];
const POOL_GROUPS = [...DIFFICULTIES, BK, BK2, BK3];
/** Each B/K set's Achievement (special_badges slug), given to everyone who
 *  completed a fragment in it, and Ames, once nothing playable is left
 *  (Ames 2026-12-10, names "B": Walk the Line, Whack a WAC). */
const SET_AWARDS = { [BK]: 'bk-walk-the-line', [BK2]: 'bk-whack-a-wac', [BK3]: 'bk-third-set' };
const AMES = '146a3fec-ee5c-46f9-b1ac-b1ea57501f81';
/** Rogue Nuclei (Ames 2026-12-18): the lab's 100 nuclei in the inner nuclear
 *  layer with no cell attached, from the sheet "Pyr Christmas INL nuclei"
 *  (rogue-nuclei.json, made by scripts/make-rogue-nuclei.py). The player starts
 *  at the nucleus, proofreads its cell, and says whether there is a real
 *  nucleus, the cell's INL type if they can tell, and whether the cell looks
 *  normal. A distinct cell fused onto it is cut off and added as one of the
 *  fragment's other finished cells (pieces), as in Lost Fragments. The list
 *  lives in the game, not in ew_lost_fragment_pool: the first three rows are
 *  the lab's own examples and are never played. */
const ROGUE = 'rogue';
const ROGUE_LIST = require('./rogue-nuclei.json');
const ROGUE_IDS = new Set(ROGUE_LIST.filter(r => !r.example).map(r => String(r.id)));
const ROGUE_SHEET_ID = '1D8Wnaaq4ZEwDMy72LUMTFSOMfnRBi7dDTqBkKpRZ-1w';
const ROGUE_TAB = 'Sheet1';
/** The sheet's own dropdowns (H, I, J), character for character. */
const ROGUE_NUCLEUS = { real: 'Real nucleus', none: 'No nucleus' };
const ROGUE_LOOK = { normal: 'Normal', abnormal: 'Not normal' };
const ROGUE_TYPES = ['Amacrine', 'dRGC', 'Bipolar', 'Muller', 'Vessel-related', 'Unknown', 'Glia', 'Horizontal', 'SAC'];
/** Rogue Nuclei finished (Ames 2026-12-20: "once they are all completed send a
 *  site-wide celebration and award achievements"): every playable nucleus has
 *  an answer, so everyone who sent one in, and Ames, gets the Achievement with
 *  a notice of their own, and the whole site gets one banner and one
 *  notification (track 'rogue', value = how many nuclei). Safe to run again:
 *  nobody gets it twice, and the milestone row is the record. */
const ROGUE_AWARD = 'rogue-nuclei';
async function awardRogueIfDone(sb) {
  const ids = [...ROGUE_IDS];
  const done = [];
  for (let i = 0; i < ids.length; i += 50) {
    done.push(...await sb(`ew_lost_fragments?fragment_id=in.(${ids.slice(i, i + 50).join(',')})&select=fragment_id,user_id&limit=1000`));
  }
  const doneIds = new Set(done.map(r => String(r.fragment_id)));
  if (ids.some(id => !doneIds.has(id))) return 0;
  const badge = (await sb(`special_badges?slug=eq.${ROGUE_AWARD}&select=id,name,description,image_url,thumbnail_url&limit=1`))[0];
  if (!badge) return 0;
  const users = [...new Set([...done.map(r => String(r.user_id)), AMES])];
  const had = new Set((await sb(`special_badge_awards?badge_id=eq.${badge.id}&select=user_id&limit=1000`)).map(a => String(a.user_id)));
  const fresh = users.filter(u => !had.has(u));
  const art = badge.image_url || badge.thumbnail_url || null;
  if (fresh.length) {
    await sb('special_badge_awards?on_conflict=badge_id,user_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(fresh.map(user_id => ({ badge_id: badge.id, user_id, reason: 'Rogue Nuclei: every nucleus done' }))) });
    await sb('notifications', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fresh.map(target_id => ({
      title: `🏆 New Achievement: ${badge.name}`,
      body: `You helped finish Rogue Nuclei and earned the "${badge.name}" achievement. ${badge.description || ''}`.trim(),
      image_url: art, thumbnail_url: badge.thumbnail_url || art, target_type: 'user', target_id, send_at: new Date().toISOString(), post_to_chat: false,
    }))) }).catch(e => console.warn('[fragments] Rogue Nuclei award notes:', e && e.message));
  }
  await celebrateRogue(sb, ids.length, badge, art).catch(e => console.warn('[fragments] Rogue Nuclei celebration:', e && e.message));
  return users.length;
}
async function celebrateRogue(sb, n, badge, art) {
  if ((await sb(`community_milestones?track=eq.rogue&value=eq.${n}&select=value&limit=1`)).length) return false;
  const note = (await sb('notifications', { method: 'POST', body: JSON.stringify({
    title: '🎊 Congrats! Rogue Nuclei is complete',
    body: `Together we finished all ${n} Rogue Nuclei. Everyone who helped gets the ${badge.name} Achievement.\n\n[See the celebration again](#nge-milestone=rogue:${n})`,
    image_url: art, thumbnail_url: art, target_type: 'all', target_id: null, send_at: new Date().toISOString(), post_to_chat: false,
  }) }))[0];
  await sb('community_milestones?on_conflict=track,value', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ track: 'rogue', value: n, reached_at: new Date().toISOString(), banner: true, notification_id: note ? note.id : null }) });
  return true;
}
/** Glia Quest (Ames 2026-12-18: "Glia are ready!"): the lab's 1,833 December
 *  glia candidates, "Glia Dec 2026 Handover" (glia-dec.json, made by
 *  scripts/make-glia-dec.py), copied to the Google Sheet "Pyr Glia Dec 2026".
 *  Stage 1 is one question, is it a glia, yes or no (Ames: "we are looking for
 *  just saying, is it Glia, yes or no? Do not proofread yet"). A point in each
 *  trunk, or the cell type when it is not a glia, are optional. Stage 2 is
 *  proofreading (the lab's task B). A glia answer also goes into the Glia Quest's first stage, as fragments.glia does.
 *  The list lives in the game, not in ew_lost_fragment_pool. */
const GLIA_DEC = 'gliadec';
const GLIA_DEC_LIST = require('./glia-dec.json');   // [rank, sheet row, segment ID]
const GLIA_DEC_ROW = new Map(GLIA_DEC_LIST.map(r => [String(r[2]), r[1]]));
const GLIA_DEC_SHEET_ID = '17R-G3I4Zl1YvMcmhD_G1jZ2rPjqiVOjp1-8dnOh96Y4';
const GLIA_DEC_TAB = 'Sheet1';
const GLIA_TRUNK_MAX = 50;
/** Column J, Glia merge status (free text in the lab's sheet). */
const GLIA_DEC_SORT = { yes: 'Glia', one: 'One glia', several: 'Several glia merged', no: 'Not a glia' };
/** The player's answer to "Does it look like a long, straight dendrite?" */
const BK_STRAIGHT = { yes: 'Yes', no: 'No', unsure: 'Not sure' };
const POOL_COLS = 'fragment_id,rank,difficulty,cls,split_from,sheet_index,likely_soma,vol_ipl_um3,vol_total_um3,dist_um,anchor,bk,bk_tier';
function poolRow(p) {
  return { id: p.fragment_id, rank: p.rank, difficulty: p.difficulty, cls: p.cls, splitFrom: p.split_from || '', sheetIndex: p.sheet_index || '',
    soma: !!p.likely_soma, um3: Number(p.vol_total_um3) || 0, iplUm3: Number(p.vol_ipl_um3) || 0, distUm: Number(p.dist_um) || 0, pt: p.anchor,
    bk: !!p.bk || p.difficulty === BK2 || p.difficulty === BK3, bkSet: p.difficulty === BK3 ? 3 : p.difficulty === BK2 ? 2 : p.bk ? 1 : 0, tier: p.bk_tier || '' };
}
/** Which B/K set a pool row is in: 'bk', 'bk2', or '' for none. */
const bkSetOf = p => (p && (p.difficulty === BK2 || p.difficulty === BK3) ? p.difficulty : p && p.bk ? BK : '');
/** Gives a B/K set's Achievement once nothing playable is left in it: every
 *  fragment done, or edited outside Pyr since it was listed (stale, never
 *  served). Safe to call again: awards are unique per player. */
async function awardSetIfDone(sb, key) {
  const slug = SET_AWARDS[key];
  if (!slug) return 0;
  const which = key === BK ? 'bk=is.true' : `difficulty=eq.${key}`;
  const rows = await sb(`ew_lost_fragment_pool?${which}&select=fragment_id,stale&limit=2000`);
  if (!rows.length) return 0;
  const ids = rows.map(r => r.fragment_id);
  const done = [];
  for (let i = 0; i < ids.length; i += 100) {
    done.push(...await sb(`ew_lost_fragments?fragment_id=in.(${ids.slice(i, i + 100).join(',')})&select=fragment_id,user_id&limit=5000`));
  }
  const doneIds = new Set(done.map(r => r.fragment_id));
  if (rows.some(r => !r.stale && !doneIds.has(r.fragment_id))) return 0;
  const badge = (await sb(`special_badges?slug=eq.${slug}&select=id,name,description,image_url,thumbnail_url&limit=1`))[0];
  if (!badge) return 0;
  const users = [...new Set([...done.map(r => String(r.user_id)), AMES])];
  const had = new Set((await sb(`special_badge_awards?badge_id=eq.${badge.id}&select=user_id&limit=5000`)).map(a => String(a.user_id)));
  await sb('special_badge_awards?on_conflict=badge_id,user_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(users.map(user_id => ({ badge_id: badge.id, user_id, reason: `${GROUPS[key]}: every fragment done` }))) });
  // Each new holder hears about it, as when the game gives one (Ames 2026-12-11:
  // "why didn't I get it or see it!": the award alone was silent).
  const fresh = users.filter(u => !had.has(u));
  if (fresh.length) {
    const art = badge.image_url || badge.thumbnail_url || null;
    await sb('notifications', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fresh.map(target_id => ({
      title: `🏆 New Achievement: ${badge.name}`,
      body: `You helped finish the ${SET_WORDS[key].word} B/K Dendrites set and earned the "${badge.name}" achievement.${badge.description ? ' ' + String(badge.description).split('. For everyone')[0].replace(/\.?$/, '.') : ''}`,
      image_url: art, thumbnail_url: badge.thumbnail_url || art, target_type: 'user', target_id, send_at: new Date().toISOString(), post_to_chat: false,
    }))) }).catch(e => console.warn('[fragments] B/K award notes:', e && e.message));
  }
  await celebrateSet(sb, key).catch(e => console.warn('[fragments] B/K celebration:', e && e.message));
  return users.length;
}
/** The game's celebration for a finished B/K set (Ames 2026-12-10: "we have a
 *  game celebration when set 1 is finished"): the community banner with
 *  confetti (track 'bk', value = the set) and a notification for everyone that
 *  plays it again. Once per set: the milestone row is the record. */
const SET_WORDS = { [BK]: { n: 1, word: 'first', award: 'Walk the Line' }, [BK2]: { n: 2, word: 'second', award: 'Whack a WAC' }, [BK3]: { n: 3, word: 'third', award: '' } };
/** The first set's notification also launches the second set, with the WAC
 *  render (Ames 2026-12-11, "Send B when done"): one notification, not two. */
const SET_NOTES = {
  [BK]: {
    title: '🎊 Congrats! The first B/K Dendrites set is done',
    text: 'Together we finished every B/K Dendrite in the first set, and everyone who helped gets the Walk the Line Achievement. A second set is now live: 243 more pieces a B/K researcher found by the cells they connect to. Open Cell Library > B/K Dendrites > Second set.',
    image: 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/notifications/bk-wac-render.jpg',
  },
};
const MILESTONE_ART = 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/pyr-community-milestone.png';
async function celebrateSet(sb, key) {
  const w = SET_WORDS[key];
  if (!w) return false;
  if ((await sb(`community_milestones?track=eq.bk&value=eq.${w.n}&select=value&limit=1`)).length) return false;
  const line = `Together we finished every B/K Dendrite in the ${w.word} set.`;
  const own = SET_NOTES[key];
  const art = own ? own.image : MILESTONE_ART;
  const note = (await sb('notifications', { method: 'POST', body: JSON.stringify({
    title: own ? own.title : `🎊 Together we finished the ${w.word} B/K Dendrites set`,
    body: `${own ? own.text : `Congrats! ${line} Everyone who helped gets the ${w.award} Achievement.`}\n\n[See the celebration again](#nge-milestone=bk:${w.n})`,
    image_url: art, thumbnail_url: art, target_type: 'all', target_id: null, send_at: new Date().toISOString(), post_to_chat: false,
  }) }))[0];
  // A banner every time: this is rarer than the weekly community milestones.
  await sb('community_milestones?on_conflict=track,value', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ track: 'bk', value: w.n, reached_at: new Date().toISOString(), banner: true, notification_id: note ? note.id : null }) });
  return true;
}
/** Which of these IDs are still current, by the player's own CAVE sign in;
 *  null when the graph can't say (they are all played then). */
async function latest(token, ids) {
  if (!token || !ids.length) return null;
  try {
    const r = await cg(token, `${CG}/is_latest_roots?int64_as_str=1`, { method: 'POST', body: JSON.stringify({ node_ids: ids }) });
    const flags = r && (r.is_latest || r);
    return Array.isArray(flags) && flags.length === ids.length ? flags.map(Boolean) : null;
  } catch (e) { console.warn('[fragments] is_latest_roots:', e && e.message); return null; }
}
/** What became of the other cell a fragment was attached to. */
const OTHER = { done: 'already proofread', stashed: 'stashed for later', proofread: 'proofreading it too' };
const FLAGS = ['no flag', 'soma', 'glia', 'soma, glia', 'orphan', 'split_off_orphan', 'uncertain_orphan'];
const ID = /^\d{15,20}$/;
const MAX_L2 = 6000;
const CLAIM_DAYS = 14;
/** Started fragments a player may hold at once (Ames 2026-11-21: "it should force me to complete or skip them after say 5 fragments"). */
const KEEP_LIMIT = 5;
const claimCutoff = () => new Date(Date.now() - CLAIM_DAYS * 864e5).toISOString();  // a fragment past this is not sized (a whole cell merged in)
/** A B/K piece is small, so its hold lapses sooner (Ames 2026-12-15: "For
 *  these smaller cells, they should be released after 48 hours"): 48 hours
 *  after the player last saved work on it. */
const BK_CLAIM_HOURS = 48;
const bkClaimCutoff = () => new Date(Date.now() - BK_CLAIM_HOURS * 36e5).toISOString();
/** Every row of a read, page by page: the database answers at most 1,000
 *  rows a request, whatever the limit asks (report 787: 1,487 B/K pieces in
 *  sets 2 and 3, so some went on the 14-day hold, not 48 hours, and Next kept
 *  offering pieces the claim then refused as held). */
async function readAll(sb, q) {
  const out = [];
  for (let off = 0; off < 200000; off += 1000) {
    const page = await sb(`${q}&limit=1000&offset=${off}`);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}
/** The B/K pieces of every set, read at most every 10 minutes. */
let bkIdCache = null;
async function bkPieceIds(sb) {
  if (bkIdCache && Date.now() - bkIdCache.at < 10 * 60e3) return bkIdCache.ids;
  const [a, b] = await Promise.all([
    readAll(sb, 'ew_lost_fragment_pool?bk=is.true&select=fragment_id&order=fragment_id'),
    readAll(sb, 'ew_lost_fragment_pool?difficulty=in.(bk2,bk3)&select=fragment_id&order=fragment_id')]);
  const ids = new Set([...a, ...b].map(p => String(p.fragment_id)));
  bkIdCache = { at: Date.now(), ids };
  return ids;
}
/** When a claim on this fragment lapses, as an ISO cutoff: claimed_at must be after it. */
const cutoffFor = (fragmentId, bkIds) => (bkIds.has(String(fragmentId)) || ROGUE_IDS.has(String(fragmentId)) ? bkClaimCutoff() : claimCutoff());
/** Claims that still hold. */
const holding = (claims, bkIds) => claims.filter(c => c.claimed_at > cutoffFor(c.fragment_id, bkIds));
/** This player's claims, less the fragments they have already completed. A
 *  save arriving just after Submit put the claim back, and two of those with
 *  three started ones made five: the claim said "full" while the page counted
 *  three, so Next and claim chased each other without end (Nseraf, reports
 *  787 to 789, 2026-12-19). */
async function unfinished(sb, me, claims) {
  if (!claims.length) return claims;
  const done = await sb(`ew_lost_fragments?user_id=${eq(me.id)}&fragment_id=in.(${claims.map(c => c.fragment_id).join(',')})&select=fragment_id`);
  const ids = new Set(done.map(d => String(d.fragment_id)));
  return claims.filter(c => !ids.has(String(c.fragment_id)));
}

// ── Points, a beta (Ames 2026-11-20: "we want players to start with larger
// segs even though small ones would be easier"). Size pays more than in
// proportion; edits and what you grow it by add to that. Kept in step with
// src/util/fragment_points.ts, the estimate players see before they pick.
// Saved with the answer only: not in stats, the leaderboard or the sheet.
const POINTS = { sizeScale: 2, sizePower: 0.75, maxUm3: 3000, merge: 10, cut: 5, maxEdits: 50, perUm3Grown: 1, maxGrown: 500, nucleus: 50 };
function sizePoints(um3) {
  const v = Math.min(Math.max(Number(um3) || 0, 0), POINTS.maxUm3);
  return Math.round(POINTS.sizeScale * Math.pow(v, POINTS.sizePower));
}
function fragmentPoints({ um3, merges, cuts, um3Added, nucleus }) {
  const size = sizePoints(um3);
  const m = Math.min(Math.max(Number(merges) || 0, 0), POINTS.maxEdits);
  const c = Math.min(Math.max(Number(cuts) || 0, 0), POINTS.maxEdits - m);
  const edits = m * POINTS.merge + c * POINTS.cut;
  const grown = Math.round(Math.min(Math.max(Number(um3Added) || 0, 0), POINTS.maxGrown) * POINTS.perUm3Grown);
  const nuc = nucleus ? POINTS.nucleus : 0;
  return { size, edits, grown, nucleus: nuc, total: size + edits + grown + nuc };
}

/** A glia answer is a "yes" vote in the Glia Quest's first stage, on the
 *  cell it already has for this segment or a new one: a Quest. */
async function gliaQuestYes(sb, me, { fragmentId, rootId, pt, fused, now, from = 'Lost Fragments', answer = 'yes' }) {
  try {
    let cell = (await sb(`muller_glia_cells?segment_id=${eq(rootId)}&stage=eq.1&select=id&limit=1`))[0];
    if (!cell) {
      const made = await sb('muller_glia_cells?on_conflict=sheet_index', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({ sheet_index: `LF-${fragmentId}`, segment_id: rootId, soma_coords: pt.join(','), stage: 1,
          guess: answer === 'no' ? `${from}: not a glia` : fused === 'several' ? `${from}: several cells fused` : fused === 'one' ? `${from}: one glia` : `${from}: glia` }) });
      cell = (made && made[0]) || (await sb(`muller_glia_cells?sheet_index=${eq(`LF-${fragmentId}`)}&select=id&limit=1`))[0];
    }
    if (!cell) return false;
    await sb('muller_glia_answers?on_conflict=cell_id,user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ cell_id: cell.id, user_id: me.id, answer, answered_at: now }) });
    return true;
  } catch (e) { console.warn('[fragments] glia quest:', e && e.message); return false; }
}

function bad(message, status = 400) { const e = new Error(message); e.status = status; return e; }
const eq = v => 'eq.' + encodeURIComponent(String(v));

/** The answer as stored, or throws a 400 the player reads. */
function cleanAnswer(a) {
  a = a && typeof a === 'object' ? a : {};
  const fragmentId = String(a.fragmentId || '');
  if (!ID.test(fragmentId)) throw bad('Not a fragment ID.');
  if (!GROUPS[a.group]) throw bad('Unknown fragment group.');
  const rootId = a.rootId == null || a.rootId === '' ? null : String(a.rootId);
  if (rootId !== null && !ID.test(rootId)) throw bad('Not a segment ID.');
  if (a.fixed !== true || a.ends !== true) throw bad('Tick both checks before you submit.');
  if (a.pointIn !== 'dendrite' && a.pointIn !== 'soma') throw bad('The point is in the dendrite or the soma.');
  const pt = Array.isArray(a.pt) && a.pt.length === 3 && a.pt.every(n => Number.isFinite(n) && Math.abs(n) < 1e7) ? a.pt.map(n => Math.round(n)) : null;
  if (!pt) throw bad('Use crosshairs to record the point first.');
  const nucleusId = String(a.nucleusId || '').trim();
  if (nucleusId && !/^\d{1,20}$/.test(nucleusId)) throw bad('A nucleus ID is a number.');
  const noNucleus = a.noNucleus === true;
  // The nucleus step is gone from the game (Ames 2026-11-20: "get rid of
  // this!"); an ID sent by an older page is still kept.
  const note = String(a.note || '').trim();
  if (note.length > 2000) throw bad('The note is too long (2,000 characters at most).');
  const labFlag = FLAGS.includes(a.labFlag) ? a.labFlag : '';
  const labUm3 = Number.isFinite(Number(a.labUm3)) ? Math.round(Number(a.labUm3) * 100) / 100 : null;
  const cave = a.caveAnnotationId == null ? null : Number(a.caveAnnotationId);
  if (cave !== null && !(Number.isSafeInteger(cave) && cave > 0)) throw bad('Bad CAVE row.');
  const otherRoot = a.otherRoot == null || a.otherRoot === '' ? null : String(a.otherRoot);
  if (otherRoot !== null && !ID.test(otherRoot)) throw bad('Not a segment ID for the other cell.');
  const otherStatus = otherRoot && OTHER[a.otherStatus] ? a.otherStatus : null;
  const pieces = cleanPieces(a.pieces, [fragmentId, rootId, otherRoot]);
  const bkStraight = BK_STRAIGHT[a.bkStraight] ? a.bkStraight : null;
  let rogue = { rogue_nucleus: null, rogue_type: null, rogue_type_other: null, rogue_look: null };
  if (a.group === ROGUE) {
    if (!ROGUE_IDS.has(fragmentId)) throw bad('That nucleus is not on the Rogue Nuclei list.');
    if (!ROGUE_NUCLEUS[a.rogueNucleus]) throw bad('Say whether there is a real nucleus.');
    if (!ROGUE_LOOK[a.rogueLook]) throw bad('Say whether the cell looks normal.');
    const t = a.rogueType == null || a.rogueType === '' ? null : String(a.rogueType);
    if (t !== null && !ROGUE_TYPES.includes(t)) throw bad('Pick a cell type from the list, or leave it empty.');
    // Other (the sheet's Unknown): what the player says it is (Ames 2026-12-18).
    const other = t === 'Unknown' ? String(a.rogueTypeOther || '').trim().slice(0, 120) || null : null;
    rogue = { rogue_nucleus: a.rogueNucleus, rogue_type: t, rogue_type_other: other, rogue_look: a.rogueLook };
  }
  return { fragment_id: fragmentId, group_key: a.group, root_id: rootId, lab_flag: labFlag, lab_um3: labUm3,
    fixed: true, ends: true, point_in: a.pointIn, pt, nucleus_id: nucleusId, no_nucleus: noNucleus, note, cave_annotation_id: cave,
    other_root: otherStatus ? otherRoot : null, other_status: otherStatus, pieces: pieces.length ? pieces : null, bk_straight: bkStraight, ...rogue };
}
/** Other finished cells the fragment split into (Nseraf, report 614): each
 *  its own root, point and cell type. They count as the one fragment. */
const PIECE_MAX = 50;
const okPt = p => Array.isArray(p) && p.length === 3 && p.every(n => Number.isFinite(n) && Math.abs(n) < 1e7);
function cleanPieces(list, not = []) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw bad('Bad list of other cells.');
  if (list.length > PIECE_MAX) throw bad(`${PIECE_MAX} other cells at most. Say the rest in a note.`);
  const seen = new Set(not.filter(Boolean).map(String));
  const out = [];
  for (const p of list) {
    const root = String((p && p.root) || '');
    if (!ID.test(root)) throw bad('Not a segment ID for one of the other cells.');
    if (seen.has(root)) continue;
    if (!okPt(p.pt)) throw bad(`No point for cell ${root}.`);
    const cave = p.cave == null ? null : Number(p.cave);
    seen.add(root);
    out.push({ root, pt: p.pt.map(n => Math.round(n)), type: String(p.type || '').trim().slice(0, 120),
      cave: Number.isSafeInteger(cave) && cave > 0 ? cave : null });
  }
  return out;
}

/** The work on a claimed fragment so far, saved as the player goes (Ames
 *  2026-11-21: a player closed Chrome and lost the ticks, point and note; "a
 *  lost fragment is essentially a cell", so it is tracked like a claimed
 *  cell). anchor_sv is a supervoxel inside the fragment where it was listed:
 *  its root is the fragment's current ID, whatever merges and cuts did.
 *  Only the fields sent are changed. */
function cleanProgress(a) {
  a = a && typeof a === 'object' ? a : {};
  const out = {};
  if (a.anchorSv != null && a.anchorSv !== '') {
    if (!/^\d{1,20}$/.test(String(a.anchorSv))) throw bad('Bad supervoxel.');
    out.anchor_sv = String(a.anchorSv);
  }
  if (a.rootId != null && a.rootId !== '') {
    if (!ID.test(String(a.rootId))) throw bad('Not a segment ID.');
    out.root_id = String(a.rootId);
  }
  // The view, as a claimed cell's Save view keeps it (Ames 2026-11-21: "saving
  // my cell is supposed to also include highlighter annotation points"): a
  // short state link with the layers, annotations, marks and camera.
  if (a.workingLink != null && a.workingLink !== '') {
    const link = String(a.workingLink);
    if (link.length > 1000 || !/^https:\/\/[^\s]+#!\S+$/.test(link)) throw bad('Bad view link.');
    out.working_link = link;
    out.view_at = new Date().toISOString();
  }
  if (a.draft && typeof a.draft === 'object') {
    const d = a.draft;
    const pt = Array.isArray(d.point) && d.point.length === 3 && d.point.every(n => Number.isFinite(n) && Math.abs(n) < 1e7) ? d.point.map(n => Math.round(n)) : null;
    out.draft = {
      fixed: d.fixed === true, ends: d.ends === true,
      where: d.where === 'soma' ? 'soma' : 'dendrite',
      point: pt, pointOk: !!pt && d.pointOk === true,
      note: String(d.note || '').slice(0, 2000),
      cellType: String(d.cellType || '').slice(0, 120),
      cellTypeCustom: String(d.cellTypeCustom || '').slice(0, 120),
    };
    if (Array.isArray(d.pieces) && d.pieces.length) {
      out.draft.pieces = d.pieces.slice(0, PIECE_MAX).filter(p => p && ID.test(String(p.root)) && okPt(p.pt)).map(p => ({
        root: String(p.root), pt: p.pt.map(n => Math.round(n)),
        cellType: String(p.cellType || '').slice(0, 120), cellTypeCustom: String(p.cellTypeCustom || '').slice(0, 120) }));
    }
    // The split cells box left open with none added yet, and the nucleus
    // answer, so a reload comes back as it was (Nseraf, report 639).
    if (d.piecesOpen === true) out.draft.piecesOpen = true;
    const nuc = String(d.nucId || '').trim();
    if (/^\d{1,20}$/.test(nuc)) out.draft.nucId = nuc;
    if (d.noNucleus === true) out.draft.noNucleus = true;
    if (BK_STRAIGHT[d.bkStraight]) out.draft.bkStraight = d.bkStraight;
    if (ROGUE_NUCLEUS[d.rogueNucleus]) out.draft.rogueNucleus = d.rogueNucleus;
    if (ROGUE_TYPES.includes(d.rogueType)) out.draft.rogueType = d.rogueType;
    if (d.rogueTypeOther) out.draft.rogueTypeOther = String(d.rogueTypeOther).slice(0, 120);
    if (ROGUE_LOOK[d.rogueLook]) out.draft.rogueLook = d.rogueLook;
    out.draft_at = new Date().toISOString();
  }
  return out;
}
const draftHasWork = d => !!(d && (d.fixed || d.ends || d.point || d.note.trim() || d.cellType || d.cellTypeCustom.trim() || d.nucId || d.noNucleus || (d.pieces && d.pieces.length) || d.rogueType || d.rogueLook === 'abnormal' || d.rogueNucleus === 'none'));

// ── Merges, cuts and volume, read with the player's own CAVE sign in ────────
async function cg(token, path, init = {}) {
  const r = await fetch(path, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`graph server ${r.status}`);
  return r.json();
}
/** Cubic micrometers, from the L2 cache; null when it can't say. */
async function volume(token, root) {
  const leaves = await cg(token, `${CG}/node/${root}/leaves?stop_layer=2&int64_as_str=1`);
  const ids = (leaves.leaf_ids || []).map(String);
  if (!ids.length || ids.length > MAX_L2) return null;
  const data = await cg(token, `${L2}?attribute_names=size_nm3`, { method: 'POST', body: JSON.stringify({ l2_ids: ids }) });
  let nm3 = 0;
  for (const id of ids) nm3 += Number((data[id] || {}).size_nm3) || 0;
  return nm3 / 1e9;
}
/** The player's merges and cuts on this segment, and how its size moved
 *  since the lab listed it. The size change is net: a fragment that gained
 *  10 and lost 40 shows 30 removed. Any failure leaves the numbers empty. */
async function measure(token, caveId, fragmentId, rootId) {
  const out = { merges: null, cuts: null, um3_added: null, um3_removed: null, _before: null };
  if (!token || !rootId) return out;
  try {
    const log = await cg(token, `${CG}/root/${rootId}/change_log`);
    const mine = (log.user_info || {})[String(caveId)] || { n_mergers: 0, n_splits: 0 };
    out.merges = Number(mine.n_mergers) || 0;
    out.cuts = Number(mine.n_splits) || 0;
  } catch (e) { console.warn('[fragments] change log:', e && e.message); }
  try {
    const [before, after] = await Promise.all([volume(token, fragmentId), rootId === fragmentId ? null : volume(token, rootId)]);
    if (before != null) {
      out._before = before;
      const now = rootId === fragmentId ? before : after;
      if (now != null) {
        const d = Math.round((now - before) * 100) / 100;
        out.um3_added = Math.max(0, d);
        out.um3_removed = Math.max(0, -d);
      }
    }
  } catch (e) { console.warn('[fragments] volume:', e && e.message); }
  return out;
}

// ── The researchers' sheet ───────────────────────────────────────────────────
function sheetRow(row, playerName) {
  const yes = b => (b ? 'Yes' : 'No');
  const at = new Date(row.updated_at || Date.now()).toISOString().replace('T', ' ').slice(0, 16);
  const n = v => (v == null ? '' : v);
  return [at, playerName, GROUPS[row.group_key], "'" + row.fragment_id, row.root_id ? "'" + row.root_id : '', row.lab_flag, n(row.lab_um3),
    yes(row.fixed), yes(row.ends), row.point_in === 'soma' ? 'Soma' : row.point_in === 'glia' ? 'Glia' : 'Major dendrite', row.pt[0], row.pt[1], row.pt[2],
    row.nucleus_id ? "'" + row.nucleus_id : '', yes(row.no_nucleus),
    [row.kind === 'glia' ? (row.glia_fused === 'several' ? `Glia: several cells fused together${row.glia_count ? `, about ${row.glia_count}` : ''}${row.glia_trunk ? ', the point is in one of the trunks' : ''}.` : row.glia_trunk ? 'Glia: one cell, the point is in its main trunk.' : 'Glia: one cell.') : '',
      row.note, row.other_root && OTHER[row.other_status] ? `Part belonged to cell ${row.other_root}, ${OTHER[row.other_status]}.` : '',
      piecesNote(row.pieces), rogueNote(row), row.bk_straight && BK_STRAIGHT[row.bk_straight] ? `B/K: looks like a long, straight dendrite: ${BK_STRAIGHT[row.bk_straight]}.` : ''].filter(Boolean).join(' ')];
}
function rogueNote(row) {
  if (!ROGUE_NUCLEUS[row.rogue_nucleus]) return '';
  const type = row.rogue_type === 'Unknown' && row.rogue_type_other ? `Other: ${row.rogue_type_other}` : row.rogue_type || 'type not given';
  return `Rogue Nuclei: ${ROGUE_NUCLEUS[row.rogue_nucleus]}, ${type}, ${ROGUE_LOOK[row.rogue_look] || ''}.`;
}
function piecesNote(list) {
  if (!Array.isArray(list) || !list.length) return '';
  const one = p => `${p.root}${p.type ? ` (${p.type})` : ''} at ${p.pt.join(', ')}`;
  return `Also split into ${list.length} more finished ${list.length === 1 ? 'cell' : 'cells'}: ${list.map(one).join('; ')}.`;
}
/** Writes the row; returns the sheet row number it is on. */
// OVERWRITE: a new line goes into the next empty row, which keeps the sheet's
// own look; inserting a row copied the header's white text (Ames 2026-11-20).
async function writeSheet(sheets, row, playerName) {
  const values = [sheetRow(row, playerName)];
  if (row.sheet_row) {
    await sheets(`${SHEET_ID}/values/${encodeURIComponent(`${SHEET_TAB}!A${row.sheet_row}:P${row.sheet_row}`)}?valueInputOption=USER_ENTERED`,
      { method: 'PUT', body: JSON.stringify({ values }) });
    return row.sheet_row;
  }
  const r = await sheets(`${SHEET_ID}/values/${encodeURIComponent(`${SHEET_TAB}!A:P`)}:append?valueInputOption=USER_ENTERED&insertDataOption=OVERWRITE`,
    { method: 'POST', body: JSON.stringify({ values }) });
  const m = /![A-Z]+(\d+)/.exec(String((r && r.updates && r.updates.updatedRange) || ''));
  return m ? Number(m[1]) : null;
}

// ── Actions ──────────────────────────────────────────────────────────────────
/** io: { sb, me, isAdmin, caveToken, caveId, sheets } */
async function fragmentsAction(action, args, io) {
  const { sb, me } = io;
  if (!me || !me.id) throw bad('Your Pyr profile is not ready yet. Reload the page, then try again.', 403);
  if (!OPEN && !io.isAdmin && !TESTERS.has(String(me.id))) throw bad('Lost Fragments is not open to you yet.', 403);
  const playerName = String(me.display_name || me.username || 'Player').slice(0, 80);

  if (action === 'fragments.list') {
    const mine = await sb(`ew_lost_fragments?user_id=${eq(me.id)}&select=fragment_id,group_key,root_id,point_in,pt,nucleus_id,no_nucleus,note,cave_annotation_id,pieces,submitted_at,updated_at,points,bk_straight,rogue_nucleus,rogue_type,rogue_type_other,rogue_look,kind,glia_fused,glia_trunks,glia_type,glia_type_other&limit=2000`);
    const all = await readAll(sb, 'ew_lost_fragments?select=fragment_id&order=id');
    const others = [...new Set(all.map(r => r.fragment_id))].filter(id => !mine.some(m => m.fragment_id === id));
    const claims = holding(await sb(`ew_lost_fragment_claims?claimed_at=gt.${encodeURIComponent(claimCutoff())}&select=fragment_id,user_id,kept,claimed_at&order=claimed_at.desc&limit=20000`), await bkPieceIds(sb));
    const mineIds = new Set(mine.map(m => String(m.fragment_id)));
    const mineClaims = claims.filter(c => String(c.user_id) === String(me.id) && !mineIds.has(String(c.fragment_id)));
    const myClaim = (mineClaims[0] || {}).fragment_id || null;
    // The progress columns are read for this player's claims only.
    const progress = mineClaims.length
      ? await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&select=fragment_id,anchor_sv,root_id,draft,draft_at,working_link,view_at`).catch(() => [])
      : [];
    const byId = new Map(progress.map(p => [p.fragment_id, p]));
    const myClaims = mineClaims.map(c => {
      const p = byId.get(c.fragment_id) || {};
      return { fragment_id: c.fragment_id, kept: !!c.kept, claimed_at: c.claimed_at,
        anchor_sv: p.anchor_sv || null, root_id: p.root_id || null, draft: p.draft || null, draft_at: p.draft_at || null,
        working_link: p.working_link || null, view_at: p.view_at || null };
    });
    const held = claims.filter(c => String(c.user_id) !== String(me.id)).map(c => c.fragment_id);
    const stash = await sb('ew_lost_fragment_stash?select=root_id,pt,from_fragment_id,player_name,choice,created_at&order=created_at.asc&limit=2000');
    return { mine, others, held, myClaim, myClaims, keepLimit: KEEP_LIMIT, stash };
  }

  // ── The lab's list ──────────────────────────────────────────────────────
  if (action === 'fragments.pool') {
    const d = POOL_GROUPS.includes(args && args.difficulty) ? args.difficulty : 'easy';
    const after = Math.max(0, parseInt(args && args.after, 10) || 0);
    const n = Math.min(Math.max(parseInt(args && args.n, 10) || 50, 1), 100);
    const which = d === BK ? 'bk=is.true' : `difficulty=eq.${d}&bk=is.false`;  // 'bk2' rows are bk=false
    const rows = await sb(`ew_lost_fragment_pool?${which}&rank=gt.${after}&order=rank.asc&limit=${n}&select=${POOL_COLS}`);
    const out = { rows: rows.map(poolRow) };
    if (!after) {
      const counts = await sb('rpc/lost_fragment_counts', { method: 'POST', body: '{}' }).catch(() => []);
      out.counts = Object.fromEntries((counts || []).map(c => [c.difficulty, { total: c.total, done: c.done }]));
    }
    return out;
  }
  if (action === 'fragments.get') {
    const ids = (Array.isArray(args && args.ids) ? args.ids : [args && args.fragmentId]).map(String).filter(x => ID.test(x)).slice(0, 50);
    if (!ids.length) return { rows: [] };
    const rows = await sb(`ew_lost_fragment_pool?fragment_id=in.(${ids.join(',')})&select=${POOL_COLS}`);
    return { rows: rows.map(poolRow) };
  }
  if (action === 'fragments.next') {
    // The next fragment from the centre outward: not done, not anyone's, and
    // still as the lab listed it (an edited one has a new ID: someone has
    // started on it, so it is marked and passed over, HANDOVER-GAME.md).
    const order = (Array.isArray(args && args.difficulties) ? args.difficulties : []).filter(d => POOL_GROUPS.includes(d));
    // B/K Dendrites stays in its own group: when it runs out, Next says so.
    // B/K sets go on into the next set, never back into Easy, Medium and Hard.
    const ds = BK_SETS.includes(order[0]) ? BK_SETS.slice(BK_SETS.indexOf(order[0])) : order.length ? [...new Set([...order, ...DIFFICULTIES])] : DIFFICULTIES;
    const after = Math.max(0, parseInt(args && args.after, 10) || 0);
    const skip = new Set((Array.isArray(args && args.skip) ? args.skip : []).map(String));
    for (const [k, d] of ds.entries()) {
      let from = k === 0 ? after : 0;
      for (let tries = 0; tries < 4; tries++) {
        const cands = (await sb('rpc/lost_fragment_next', { method: 'POST', body: JSON.stringify({ p_user: me.id, p_difficulty: d, p_after: from, p_n: 8 }) })) || [];
        if (!cands.length) break;
        const fresh = cands.filter(c => !skip.has(c.fragment_id));
        const ok = await latest(io.caveToken, fresh.map(c => c.fragment_id));
        const stale = ok ? fresh.filter((c, i) => !ok[i]).map(c => c.fragment_id) : [];
        if (stale.length) await sb(`ew_lost_fragment_pool?fragment_id=in.(${stale.join(',')})`, { method: 'PATCH', body: JSON.stringify({ stale: true }) }).catch(() => undefined);
        const pick = fresh.find((c, i) => !ok || ok[i]);
        if (pick) return { row: poolRow(pick) };
        from = cands[cands.length - 1].rank;
      }
    }
    return { row: null };
  }

  if (action === 'fragments.keep') {
    const fragmentId = String(args && args.fragmentId || '');
    if (!ID.test(fragmentId)) throw bad('Not a fragment ID.');
    const mineNow = holding(await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&claimed_at=gt.${encodeURIComponent(claimCutoff())}&select=fragment_id,kept,claimed_at`), await bkPieceIds(sb));
    if (mineNow.some(c => c.fragment_id === fragmentId && c.kept)) return { kept: true };
    const kept = (await unfinished(sb, me, mineNow.filter(c => c.kept))).map(c => c.fragment_id);
    if (kept.length >= KEEP_LIMIT) return { kept: false, reason: 'full', keptIds: kept };
    if (mineNow.some(c => c.fragment_id === fragmentId)) {
      await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}`, { method: 'PATCH', body: JSON.stringify({ kept: true }) });
      return { kept: true };
    }
    const c = await fragmentsAction('fragments.claim', { fragmentId }, io);
    if (!c.claimed) return { kept: false, reason: c.reason };
    await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}`, { method: 'PATCH', body: JSON.stringify({ kept: true }) });
    return { kept: true };
  }

  if (action === 'fragments.progress') {
    const fragmentId = String(args && args.fragmentId || '');
    if (!ID.test(fragmentId)) throw bad('Not a fragment ID.');
    const fields = cleanProgress(args);
    // The work so far makes it a started fragment, like an edit does.
    const started = !!(fields.root_id && fields.root_id !== fragmentId) || draftHasWork(fields.draft);
    const mineNow = (await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}&select=fragment_id,kept`))[0];
    let kept = !!(mineNow && mineNow.kept);
    if (!mineNow) {
      // Already completed by this player: a late save must not claim it again.
      if (!(await unfinished(sb, me, [{ fragment_id: fragmentId }])).length) return { saved: false, reason: 'sent' };
      const c = started ? await fragmentsAction('fragments.keep', { fragmentId }, io) : await fragmentsAction('fragments.claim', { fragmentId }, io);
      if (started ? !c.kept : !c.claimed) return { saved: false, reason: c.reason, keptIds: c.keptIds };
      kept = started;
    } else if (started && !kept) {
      const c = await fragmentsAction('fragments.keep', { fragmentId }, io);
      kept = !!c.kept;
    }
    // Working on it keeps it yours: the claim lapses CLAIM_DAYS (a B/K piece: BK_CLAIM_HOURS) after the last save.
    await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}`,
      { method: 'PATCH', body: JSON.stringify({ ...fields, claimed_at: new Date().toISOString() }) });
    return { saved: true, kept };
  }

  if (action === 'fragments.claim' || action === 'fragments.release') {
    const fragmentId = String(args && args.fragmentId || '');
    if (!ID.test(fragmentId)) throw bad('Not a fragment ID.');
    if (action === 'fragments.release') {
      await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}`, { method: 'DELETE' });
      return { released: true };
    }
    const done = await sb(`ew_lost_fragments?fragment_id=${eq(fragmentId)}&user_id=neq.${encodeURIComponent(me.id)}&select=id&limit=1`);
    if (done.length) return { claimed: false, reason: 'done' };
    const holder = (await sb(`ew_lost_fragment_claims?fragment_id=${eq(fragmentId)}&select=user_id,claimed_at&limit=1`))[0];
    const bkIds = await bkPieceIds(sb);
    const cut = cutoffFor(fragmentId, bkIds);
    if (holder && String(holder.user_id) !== String(me.id) && holder.claimed_at > cut) return { claimed: false, reason: 'held' };
    // Landing on a new one lets go of the last, unless that one was edited
    // (kept). With KEEP_LIMIT kept, finish or skip one first.
    const keptIds = (await unfinished(sb, me, holding(await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&kept=eq.true&claimed_at=gt.${encodeURIComponent(claimCutoff())}&select=fragment_id,claimed_at`), bkIds)))
      .map(c => c.fragment_id).filter(id => id !== fragmentId);
    const mineAlready = holder && String(holder.user_id) === String(me.id);
    if (!mineAlready && keptIds.length >= KEEP_LIMIT) return { claimed: false, reason: 'full', keptIds };
    await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&kept=eq.false&fragment_id=neq.${encodeURIComponent(fragmentId)}`, { method: 'DELETE' });
    if (mineAlready) return { claimed: true };
    if (holder && String(holder.user_id) !== String(me.id)) await sb(`ew_lost_fragment_claims?fragment_id=${eq(fragmentId)}&claimed_at=lte.${encodeURIComponent(cut)}`, { method: 'DELETE' });
    try {
      await sb('ew_lost_fragment_claims', { method: 'POST', body: JSON.stringify({ fragment_id: fragmentId, user_id: me.id }) });
    } catch (e) {
      return { claimed: false, reason: 'held' };  // someone landed on it a moment before
    }
    return { claimed: true };
  }

  if (action === 'fragments.stash') {
    const rootId = String(args && args.rootId || '');
    if (!ID.test(rootId)) throw bad('Not a segment ID.');
    const from = String(args && args.fromFragmentId || '');
    if (!ID.test(from)) throw bad('Not a fragment ID.');
    const choice = args && args.choice === 'proofread' ? 'proofread' : 'stash';
    const p = args && args.pt;
    const pt = Array.isArray(p) && p.length === 3 && p.every(n => Number.isFinite(n) && Math.abs(n) < 1e7) ? p.map(n => Math.round(n)) : null;
    if (!pt) throw bad('Put the crosshairs in the other cell first.');
    // Once per cell: a second player finding the same cell changes nothing.
    await sb('ew_lost_fragment_stash?on_conflict=root_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ root_id: rootId, pt, from_fragment_id: from, user_id: me.id, player_name: playerName, choice }) });
    // Proofread it too: it is this player's, as Play's claim would make it.
    if (choice === 'proofread') {
      const c = await fragmentsAction('fragments.claim', { fragmentId: rootId }, io);
      return { stashed: true, claimed: !!c.claimed, reason: c.reason };
    }
    return { stashed: true };
  }

  // Glia Quest recheck (Ames 2026-12-20: "Add the recheck"): the glia called
  // Yes before One and Fused were two answers, each shown again for one press.
  //   fragments.gliaRecheck            the ones still without the word
  //   fragments.gliaFused {fragmentId, fused}   one, several, or null to take
  //                                    back this player's own answer
  // The Stage 1 row keeps its player and date; glia_fused_by says who answered
  // here. A player's answer is their vote on that glia, so a Quest, once.
  if (action === 'fragments.gliaRecheck') {
    const rows = await readAll(sb, `ew_lost_fragments?group_key=eq.${GLIA_DEC}&kind=eq.glia&select=fragment_id,root_id,glia_fused&order=id`);
    const said = new Set(rows.filter(r => r.glia_fused).map(r => String(r.fragment_id)));
    const open = new Map();
    for (const r of rows) if (!said.has(String(r.fragment_id)) && GLIA_DEC_ROW.has(String(r.fragment_id))) open.set(String(r.fragment_id), String(r.root_id || r.fragment_id));
    return { open: [...open], done: (await readAll(sb, `ew_lost_fragments?group_key=eq.${GLIA_DEC}&glia_fused_by=not.is.null&select=fragment_id&order=id`)).length };
  }
  if (action === 'fragments.gliaFused') {
    const fragmentId = String(args && args.fragmentId || '');
    if (!GLIA_DEC_ROW.has(fragmentId)) throw bad('That segment is not on the Glia Quest list.');
    const fused = args.fused === null ? null : args.fused === 'one' || args.fused === 'several' ? args.fused : undefined;
    if (fused === undefined) throw bad('One glia, or fused?');
    const rows = await sb(`ew_lost_fragments?group_key=eq.${GLIA_DEC}&kind=eq.glia&fragment_id=${eq(fragmentId)}&select=id,root_id,pt,glia_fused,glia_fused_by&order=id&limit=50`);
    if (!rows.length) throw bad('That one is not tagged as a glia.', 404);
    const mine = rows.some(r => r.glia_fused_by && String(r.glia_fused_by) === String(me.id));
    if (!mine && (fused === null || rows.some(r => r.glia_fused))) return { saved: false, already: true, quest: false };
    for (const r of rows) {
      if (r.glia_fused_by && String(r.glia_fused_by) !== String(me.id)) continue;
      if (r.glia_fused && !r.glia_fused_by) continue;
      await sb(`ew_lost_fragments?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify({ glia_fused: fused, glia_fused_by: fused ? me.id : null, sheet_dirty: true }) });
    }
    const quest = fused ? await gliaQuestYes(sb, me, { fragmentId, rootId: String(rows[0].root_id || fragmentId), pt: rows[0].pt, fused, now: new Date().toISOString(), from: 'Glia Quest' }) : false;
    return { saved: true, already: false, quest };
  }

  // Glia Quest Stage 1: is it a glia, yes or no; trunk points and, for a no,
  // the cell type are optional. Saved as a finished fragment; a glia is a Quest.
  if (action === 'fragments.sortGlia') {
    const fragmentId = String(args && args.fragmentId || '');
    if (!ID.test(fragmentId)) throw bad('Not a fragment ID.');
    if (!GLIA_DEC_ROW.has(fragmentId)) throw bad('That segment is not on the Glia Quest list.');
    // Stage 1 is yes or no (Ames 2026-12-18); trunks and the type are extra.
    const sort = args.sort === 'yes' || args.sort === 'no' ? args.sort : null;
    if (!sort) throw bad('Is it a glia, yes or no?');
    const rootId = args.rootId && ID.test(String(args.rootId)) ? String(args.rootId) : fragmentId;
    const raw = Array.isArray(args.trunks) ? args.trunks : [];
    if (raw.length > GLIA_TRUNK_MAX) throw bad(`${GLIA_TRUNK_MAX} trunks at most. Say the rest in a note.`);
    const trunks = [];
    for (const t of raw) {
      if (!okPt(t)) throw bad('A trunk point is not a place.');
      const q = t.map(n => Math.round(n));
      if (!trunks.some(o => o[0] === q[0] && o[1] === q[1] && o[2] === q[2])) trunks.push(q);
    }
    let type = null, typeOther = null;
    if (sort === 'no') {
      type = args.type == null || args.type === '' ? null : String(args.type);
      if (type !== null && !ROGUE_TYPES.includes(type)) throw bad('Pick a cell type from the list, or leave it empty.');
      typeOther = type === 'Unknown' ? String(args.typeOther || '').trim().slice(0, 120) || null : null;
    }
    const p = args.pt;
    const pt = (sort === 'yes' && trunks[0]) || (okPt(p) ? p.map(n => Math.round(n)) : null);
    if (!pt) throw bad('No place for this segment.');
    const note = String(args.note || '').trim().slice(0, 2000);
    const had = (await sb(`ew_lost_fragments?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}&select=id&limit=1`))[0];
    const now = new Date().toISOString();
    const glia = sort === 'yes';
    // One, or several fused (Ames 2026-12-20): the fused ones go on to Stage 2.
    // Two trunks or more is several whatever was pressed; Not sure is null.
    const said = args.fused === 'one' || args.fused === 'several' ? args.fused : null;
    const fused = !glia ? null : trunks.length > 1 ? 'several' : said;
    const fields = { fragment_id: fragmentId, group_key: GLIA_DEC, root_id: rootId, lab_flag: '',
      lab_um3: Number.isFinite(Number(args.labUm3)) ? Math.round(Number(args.labUm3) * 100) / 100 : null,
      fixed: false, ends: false, point_in: glia ? 'glia' : 'soma', pt, nucleus_id: '', no_nucleus: false, note,
      kind: glia ? 'glia' : 'not_glia', glia_fused: fused, glia_count: glia && trunks.length ? trunks.length : null, glia_trunk: glia && trunks.length > 0,
      glia_trunks: glia && trunks.length ? trunks : null, glia_type: type, glia_type_other: typeOther, points: null, points_detail: null,
      updated_at: now, player_name: playerName, sheet_dirty: true };
    if (had) await sb(`ew_lost_fragments?id=eq.${had.id}`, { method: 'PATCH', body: JSON.stringify(fields) });
    else await sb('ew_lost_fragments', { method: 'POST', body: JSON.stringify({ user_id: me.id, ...fields, submitted_at: now }) });
    await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}`, { method: 'DELETE' }).catch(() => undefined);
    // Yes or no, the answer is a Quest (Ames 2026-12-01: "a yes/no glia answer counts as 1 full Quest everywhere").
    const quest = await gliaQuestYes(sb, me, { fragmentId, rootId, pt, fused, now, from: 'Glia Quest', answer: sort });
    return { saved: true, first: !had, quest };
  }

  if (action === 'fragments.glia') {
    const fragmentId = String(args && args.fragmentId || '');
    if (!ID.test(fragmentId)) throw bad('Not a fragment ID.');
    if (!GROUPS[args.group]) throw bad('Unknown fragment group.');
    const fused = args.fused === 'several' ? 'several' : args.fused === 'one' ? 'one' : null;
    if (!fused) throw bad('Is it one glia, or several cells fused together?');
    const count = fused === 'several' && Number.isInteger(args.count) && args.count >= 2 && args.count <= 50 ? args.count : null;
    const rootId = args.rootId && ID.test(String(args.rootId)) ? String(args.rootId) : fragmentId;
    const p = args.pt;
    const pt = Array.isArray(p) && p.length === 3 && p.every(n => Number.isFinite(n) && Math.abs(n) < 1e7) ? p.map(n => Math.round(n)) : null;
    if (!pt) throw bad('No place for this fragment.');
    const note = String(args.note || '').trim().slice(0, 2000);
    const had = (await sb(`ew_lost_fragments?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}&select=id&limit=1`))[0];
    const now = new Date().toISOString();
    const fields = { fragment_id: fragmentId, group_key: args.group, root_id: rootId, lab_flag: FLAGS.includes(args.labFlag) ? args.labFlag : '',
      lab_um3: Number.isFinite(Number(args.labUm3)) ? Math.round(Number(args.labUm3) * 100) / 100 : null,
      fixed: false, ends: false, point_in: 'glia', pt, nucleus_id: '', no_nucleus: false, note,
      kind: 'glia', glia_fused: fused, glia_count: count, glia_trunk: args.trunk === true, points: null, points_detail: null,
      updated_at: now, player_name: playerName, sheet_dirty: true };
    if (had) await sb(`ew_lost_fragments?id=eq.${had.id}`, { method: 'PATCH', body: JSON.stringify(fields) });
    else await sb('ew_lost_fragments', { method: 'POST', body: JSON.stringify({ user_id: me.id, ...fields, submitted_at: now }) });
    await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}`, { method: 'DELETE' }).catch(() => undefined);
    // Into the Glia Quest: the cell it already has for this segment, or a new
    // Stage 1 cell; this player's "yes" is a vote there, and a Quest.
    const quest = await gliaQuestYes(sb, me, { fragmentId, rootId, pt, fused, now });
    return { saved: true, first: !had, quest };
  }

  if (action === 'fragments.caveId') {
    const fragmentId = String(args && args.fragmentId || '');
    const cave = Number(args && args.caveAnnotationId);
    if (!ID.test(fragmentId) || !(Number.isSafeInteger(cave) && cave > 0)) throw bad('Bad CAVE row.');
    await sb(`ew_lost_fragments?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}&cave_annotation_id=is.null`,
      { method: 'PATCH', body: JSON.stringify({ cave_annotation_id: cave }) });
    return { saved: true };
  }

  // A split piece's CAVE row, for an answer saved while CAVE was down.
  if (action === 'fragments.pieceCave') {
    const fragmentId = String(args && args.fragmentId || '');
    const root = String(args && args.root || '');
    const cave = Number(args && args.caveAnnotationId);
    if (!ID.test(fragmentId) || !ID.test(root) || !(Number.isSafeInteger(cave) && cave > 0)) throw bad('Bad CAVE row.');
    const row = (await sb(`ew_lost_fragments?user_id=${eq(me.id)}&fragment_id=${eq(fragmentId)}&select=id,pieces&limit=1`))[0];
    const list = row && Array.isArray(row.pieces) ? row.pieces : [];
    const p = list.find(x => x && x.root === root && x.cave == null);
    if (!p) return { saved: false };
    p.cave = cave;
    await sb(`ew_lost_fragments?id=${eq(row.id)}`, { method: 'PATCH', body: JSON.stringify({ pieces: list }) });
    return { saved: true };
  }

  if (action === 'fragments.submit') {
    const answer = cleanAnswer(args);
    const had = (await sb(`ew_lost_fragments?user_id=${eq(me.id)}&fragment_id=${eq(answer.fragment_id)}&select=id,sheet_row,cave_annotation_id&limit=1`))[0];
    const { _before, ...counts } = await measure(io.caveToken, io.caveId, answer.fragment_id, answer.root_id || answer.fragment_id);
    // Size from the server's own measure of the fragment as the lab listed it;
    // the lab's number only when the L2 cache can't say (capped either way).
    const points = fragmentPoints({ um3: _before ?? answer.lab_um3, merges: counts.merges, cuts: counts.cuts, um3Added: counts.um3_added,
      nucleus: answer.point_in === 'soma' && !answer.no_nucleus && !!answer.nucleus_id });
    const now = new Date().toISOString();
    // The sheet line is written by ewLostFragmentsSheet (syncSheet below),
    // which runs as the sheet identity; this function can't (Ames 2026-11-20:
    // "I don't see my lost fragment completions" in the sheet, a 403).
    const fields = { ...answer, ...counts, updated_at: now, player_name: playerName, sheet_dirty: true, points: points.total, points_detail: points,
      cave_annotation_id: answer.cave_annotation_id ?? (had ? had.cave_annotation_id : null) };
    let row;
    if (had) row = (await sb(`ew_lost_fragments?id=eq.${had.id}`, { method: 'PATCH', body: JSON.stringify(fields) }))[0];
    else row = (await sb('ew_lost_fragments', { method: 'POST', body: JSON.stringify({ user_id: me.id, ...fields, submitted_at: now }) }))[0];
    await sb(`ew_lost_fragment_claims?user_id=${eq(me.id)}&fragment_id=${eq(answer.fragment_id)}`, { method: 'DELETE' }).catch(() => undefined);
    // The last playable fragment of a B/K set gives its Achievement.
    let award = 0;
    if (!had && row) {
      try {
        const p = (await sb(`ew_lost_fragment_pool?fragment_id=${eq(answer.fragment_id)}&select=difficulty,bk&limit=1`))[0];
        if (bkSetOf(p)) award = await awardSetIfDone(sb, bkSetOf(p));
      } catch (e) { console.warn('[fragments] B/K award:', e && e.message); }
    }
    // The last Rogue Nucleus gives everyone who helped theirs.
    if (row && ROGUE_IDS.has(String(answer.fragment_id))) {
      try { award = await awardRogueIfDone(sb); } catch (e) { console.warn('[fragments] Rogue Nuclei award:', e && e.message); }
    }
    return { saved: true, first: !had, points, award: award > 0, sheet: row ? 'queued' : 'failed', merges: counts.merges, cuts: counts.cuts, um3Added: counts.um3_added, um3Removed: counts.um3_removed };
  }

  throw bad(`unknown action ${action}`);
}

/** Writes every answer waiting for the sheet (new, or sent again), oldest
 *  first. Runs every few minutes as the sheet identity. An answer sent again
 *  while it writes stays waiting, so the next run writes the newer one. */
// ── The B/K review sheet (Ames 2026-12-09: "I shared your sheet with him",
// Josh Singer). One row per WAC review ID; column G lists the Lost Fragment
// IDs that row matched. A B/K answer fills O:R on every row that lists its
// fragment: player, date, the cell ID after proofreading, and the dendrite answer.
const WAC_SHEET_ID = '1cisXKMpdFRiZHQDDwv4jhI95LLF026-Cl6RFUJ0Yrig';
const WAC_TAB = 'WAC x Lost Fragments';
function wacCells(row) {
  const day = String(row.updated_at || row.submitted_at || new Date().toISOString()).slice(0, 10);
  return [row.player_name || 'Player', day, row.root_id ? "'" + row.root_id : "'" + row.fragment_id,
    row.bk_straight && BK_STRAIGHT[row.bk_straight] ? BK_STRAIGHT[row.bk_straight] : ''];
}
/** Rows of the B/K sheet that list this fragment, from its column G (read once a run). */
async function wacRowsFor(sheets, cache, fragmentId) {
  if (!cache.g) {
    const r = await sheets(`${WAC_SHEET_ID}/values/${encodeURIComponent(`${WAC_TAB}!G2:G2000`)}`);
    cache.g = ((r && r.values) || []).map(v => String((v && v[0]) || '').split(/\s+/).filter(Boolean));
  }
  const out = [];
  cache.g.forEach((ids, i) => { if (ids.includes(String(fragmentId))) out.push(i + 2); });
  return out;
}
async function writeWacSheet(sheets, cache, row) {
  const at = await wacRowsFor(sheets, cache, row.fragment_id);
  for (const n of at) {
    await sheets(`${WAC_SHEET_ID}/values/${encodeURIComponent(`${WAC_TAB}!O${n}:R${n}`)}?valueInputOption=USER_ENTERED`,
      { method: 'PUT', body: JSON.stringify({ values: [wacCells(row)] }) });
  }
  return at.length;
}

// The second B/K set (Ames 2026-12-10) has its own tab in the same sheet:
// one row per fragment, tier in A, the collaborator's ID in B, the Pyr
// fragment in C; an answer fills E:H (player, date, cell ID, dendrite answer).
const TIERS_TAB = 'WAC tiers x Pyr';
async function tierRowsFor(sheets, cache, fragmentId) {
  if (!cache.c) {
    const r = await sheets(`${WAC_SHEET_ID}/values/${encodeURIComponent(`${TIERS_TAB}!C2:C2000`)}`);
    cache.c = ((r && r.values) || []).map(v => String((v && v[0]) || '').replace(/^'/, '').trim());
  }
  const out = [];
  cache.c.forEach((id, i) => { if (id === String(fragmentId)) out.push(i + 2); });
  return out;
}
async function writeTiersSheet(sheets, cache, row) {
  const at = await tierRowsFor(sheets, cache, row.fragment_id);
  for (const n of at) {
    await sheets(`${WAC_SHEET_ID}/values/${encodeURIComponent(`${TIERS_TAB}!E${n}:H${n}`)}?valueInputOption=USER_ENTERED`,
      { method: 'PUT', body: JSON.stringify({ values: [wacCells(row)] }) });
  }
  return at.length;
}

// ── The Rogue Nuclei sheet (Ames 2026-12-18: answers go back to the sheet,
// as the Cilia Quest's do). One row per nucleus, found by its Nucleus ID in
// column E. A Complete fills H Is Starting position a real Nucleus?, I
// Celltype Guess, J Cell looking abnormal?, K Proofreader 1, N Status, O Date
// Completed, Q Proofread NucID (the nucleus, when it is a real one: Retina
// keeps each nucleus as its own segment), R Proofread SegID (the cell around
// it) and S Proofreading Notes. L, M and P, and every lab column after S, are
// never touched.
function rogueCells(row) {
  const day = String(row.updated_at || row.submitted_at || new Date().toISOString()).slice(0, 10);
  // Column I takes only the sheet's own words: an Other type the player wrote goes in the notes.
  const typed = row.rogue_type === 'Unknown' && row.rogue_type_other ? `Type: ${row.rogue_type_other}.` : '';
  const notes = [typed, row.note, piecesNote(row.pieces)].filter(Boolean).join(' ');
  return {
    hk: [ROGUE_NUCLEUS[row.rogue_nucleus] || '', row.rogue_type || '', ROGUE_LOOK[row.rogue_look] || '', row.player_name || 'Player'],
    no: ['Complete', day],
    qs: [row.rogue_nucleus === 'real' ? "'" + row.fragment_id : '', row.root_id ? "'" + row.root_id : "'" + row.fragment_id, notes],
  };
}
async function rogueRowsFor(sheets, cache, fragmentId) {
  if (!cache.e) {
    const r = await sheets(`${ROGUE_SHEET_ID}/values/${encodeURIComponent(`${ROGUE_TAB}!E1:E400`)}`);
    cache.e = ((r && r.values) || []).map(v => String((v && v[0]) || '').replace(/^'/, '').trim());
  }
  const out = [];
  cache.e.forEach((id, i) => { if (id === String(fragmentId)) out.push(i + 1); });
  return out;
}
async function writeRogueSheet(sheets, cache, row) {
  const at = await rogueRowsFor(sheets, cache, row.fragment_id);
  const c = rogueCells(row);
  for (const n of at) {
    await sheets(`${ROGUE_SHEET_ID}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: [
      { range: `${ROGUE_TAB}!H${n}:K${n}`, values: [c.hk] },
      { range: `${ROGUE_TAB}!N${n}:O${n}`, values: [c.no] },
      { range: `${ROGUE_TAB}!Q${n}:S${n}`, values: [c.qs] },
    ] }) });
  }
  return at.length;
}

// ── Glia Quest: the lab's sheet "Pyr Glia Dec 2026" ───────────────────────
// Each segment is on its own row (glia-dec.json gives it), checked against
// column F, Segment ID, before anything is written. A Complete fills H Glia
// number (the trunks marked), I Celltype Guess (not a glia only, the sheet's
// own word), J Glia merge status, K Proofreader 1, N Status (Complete, or
// Wrong Type for not a glia), O Date Completed, R Proofread SegID and
// S Proofreading Notes (each trunk's point, then the player's words). Every
// other column is the lab's and never touched.
const ptText = p => `(${p.join(', ')})`;
function gliaDecCells(row) {
  const day = String(row.updated_at || row.submitted_at || new Date().toISOString()).slice(0, 10);
  const glia = row.kind !== 'not_glia';
  const sort = !glia ? 'no' : row.glia_fused === 'several' ? 'several' : row.glia_fused === 'one' ? 'one' : 'yes';
  const trunks = Array.isArray(row.glia_trunks) ? row.glia_trunks : [];
  const notes = [
    glia && trunks.length ? `${trunks.length === 1 ? 'Trunk point' : 'Trunk points'}: ${trunks.map(ptText).join('; ')}.` : '',
    !glia && row.glia_type === 'Unknown' && row.glia_type_other ? `Type: ${row.glia_type_other}.` : '',
    row.note || ''].filter(Boolean).join(' ');
  return {
    hk: [glia ? String(trunks.length || row.glia_count || '') : '0', glia ? '' : row.glia_type || '', GLIA_DEC_SORT[sort] || '', row.player_name || 'Player'],
    no: [glia ? 'Complete' : 'Wrong Type', day],
    rs: [row.root_id ? "'" + row.root_id : "'" + row.fragment_id, notes],
  };
}
async function writeGliaDecSheet(sheets, cache, row) {
  const n = GLIA_DEC_ROW.get(String(row.fragment_id));
  if (!n) return 0;
  if (!cache.f) {
    const r = await sheets(`${GLIA_DEC_SHEET_ID}/values/${encodeURIComponent(`${GLIA_DEC_TAB}!F1:F2000`)}`);
    cache.f = ((r && r.values) || []).map(v => String((v && v[0]) || '').replace(/^'/, '').trim());
  }
  // The row must still hold this segment: never write over another one.
  if (cache.f[n - 1] !== String(row.fragment_id)) throw new Error(`Glia sheet row ${n} is not ${row.fragment_id}`);
  const c = gliaDecCells(row);
  await sheets(`${GLIA_DEC_SHEET_ID}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: [
    { range: `${GLIA_DEC_TAB}!H${n}:K${n}`, values: [c.hk] },
    { range: `${GLIA_DEC_TAB}!N${n}:O${n}`, values: [c.no] },
    { range: `${GLIA_DEC_TAB}!R${n}:S${n}`, values: [c.rs] },
  ] }) });
  return 1;
}

async function syncSheet({ sb, sheets }) {
  const rows = await sb('ew_lost_fragments?sheet_dirty=eq.true&select=*&order=submitted_at.asc&limit=200');
  let written = 0, failed = 0, wac = 0;
  const bk = rows.length ? new Set((await sb('ew_lost_fragment_pool?bk=is.true&select=fragment_id&limit=2000').catch(() => [])).map(p => p.fragment_id)) : new Set();
  const bk2 = rows.length ? new Set((await readAll(sb, `ew_lost_fragment_pool?difficulty=in.(${BK2},${BK3})&select=fragment_id&order=fragment_id`).catch(() => [])).map(p => p.fragment_id)) : new Set();
  const cache = {}, tierCache = {}, rogueCache = {}, gliaCache = {};
  for (const row of rows) {
    try {
      if (bk.has(row.fragment_id) || row.group_key === BK) {
        try { wac += await writeWacSheet(sheets, cache, row); } catch (e) { console.warn('[fragments] B/K sheet:', e && e.message); }
      }
      if (bk2.has(row.fragment_id) || row.group_key === BK2 || row.group_key === BK3) {
        try { wac += await writeTiersSheet(sheets, tierCache, row); } catch (e) { console.warn('[fragments] B/K tiers sheet:', e && e.message); }
      }
      // A Rogue Nucleus goes to the lab's nuclei sheet; if that write fails the
      // answer stays waiting, so the sheet is never left behind.
      if (row.group_key === ROGUE || ROGUE_IDS.has(String(row.fragment_id))) wac += await writeRogueSheet(sheets, rogueCache, row);
      // Glia Quest goes to its own sheet only, not the Lost Fragments Results.
      if (row.group_key === GLIA_DEC) {
        wac += await writeGliaDecSheet(sheets, gliaCache, row);
        await sb(`ew_lost_fragments?id=eq.${row.id}&updated_at=${eq(row.updated_at)}`, { method: 'PATCH', body: JSON.stringify({ sheet_dirty: false }) });
        written++;
        continue;
      }
      const at = await writeSheet(sheets, row, row.player_name || 'Player');
      if (at && at !== row.sheet_row) await sb(`ew_lost_fragments?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ sheet_row: at }) });
      await sb(`ew_lost_fragments?id=eq.${row.id}&updated_at=${eq(row.updated_at)}`, { method: 'PATCH', body: JSON.stringify({ sheet_dirty: false }) });
      written++;
    } catch (e) {
      console.warn('[fragments] sheet:', e && e.message);
      failed++;
    }
  }
  return { waiting: rows.length, written, failed, wac };
}

module.exports = { gliaDecCells, writeGliaDecSheet, GLIA_DEC_ROW, rogueCells, writeRogueSheet, ROGUE_IDS, ROGUE_TYPES, wacCells, poolRow, awardSetIfDone, celebrateSet, awardRogueIfDone, bkSetOf, SET_AWARDS, DIFFICULTIES, cleanProgress, fragmentPoints, sizePoints, POINTS, syncSheet, fragmentsAction, cleanAnswer, sheetRow, measure, TESTERS, OPEN, CLAIM_DAYS, BK_CLAIM_HOURS, OTHER, KEEP_LIMIT, _resetBkIds: () => { bkIdCache = null; } };
