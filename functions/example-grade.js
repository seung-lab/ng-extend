'use strict';
// Example grader (Ames 2026-11-30: "build the per-edit grader"): how many of
// the example edits on an access request were right, by the Sandbox's answer
// key, so Celia and Marissa (and later an automatic gate) see a score out of
// the examples instead of judging each by eye.
//
// An access request's examples are cuts and merges the player made on the
// Sandbox (pinky_nf_v2). Each example is saved just before the player makes
// the edit, so each one is matched to the player's own edit nearest to its
// points, around the time it was saved (MATCH_BEFORE_MS / MATCH_AFTER_MS,
// within MATCH_VOX). The edit's details from the chunkedgraph name the exact
// supervoxels it cut apart or joined, and pinky_training (TRUTH, the same
// supervoxels, sandbox-match.js) says which true cell each belongs to:
//   merge  right when every joined pair is one true cell, else wrong.
//   cut    by what it took off, when the edit's two pieces can be read
//          (cutByPiece): the smaller piece is what the cut took off, and the
//          bigger one is mostly one true cell. The share of the piece that
//          belongs to that cell is what the cut took by mistake: at most
//          CUT_LOST_RIGHT is right, CUT_LOST_CLOSE
//          for close. Otherwise (no edit, or the pieces unreadable) by links:
//          the two sides (the red and blue supervoxels) must be different
//          true cells; then the share of the cut's broken links that run
//          between two true cells says where the line went:
//          CUT_RIGHT or more is right, CUT_CLOSE or more is close (it took
//          a little of a true cell with it), less is wrong. Sides in one
//          true cell is wrong: a cut through a single cell.
// A merge with no edit found falls back to its two points, when they carry
// supervoxels; a cut with no edit, or anything else, is not graded. Score = (right + close / 2) / graded, 0 to 100.
//
// The truth is only as good as pinky_training: away from proofread cells it
// can still hold its own errors, so the score informs a reviewer and never
// grants anything by itself. Admins only: the verdicts come from the answer
// key.

const {SANDBOX, TRUTH, cave} = require('./sandbox-match');

// Earlier players recorded examples after making the edits (Leonid, Nov 14), so
// edits up to MATCH_BEFORE_MS before a save count too, after-the-save first.
const MATCH_BEFORE_MS = 6 * 60 * 60 * 1000;
const MATCH_AFTER_MS = 60 * 60 * 1000;
/** Voxels (x and y in Sandbox voxels, z scaled to match). */
const MATCH_VOX = 400;
const Z_SCALE = 5;
const CUT_RIGHT = 0.8;
const CUT_CLOSE = 0.3;
/** By piece: at most this share of the piece cut off may belong to the cell it
 *  was cut off: right, then close. */
const CUT_LOST_RIGHT = 0.05;
const CUT_LOST_CLOSE = 0.2;
/** More than this share of the other cell still on the cell: close at best. */
const CUT_LEFT_MAX = 0.5;
/** A piece this small cut off its own cell is close, not wrong (the match
 *  score's tiny piece, MIN_PIECE in sandbox-match.js). */
const TINY = 50;
/** Supervoxels sampled from each piece a cut leaves. */
const SAMPLE = 3000;
const SV = /^\d{1,20}$/;
/** Roots in this chunkedgraph start 6485…; supervoxels never do. */
const isRoot = id => String(id).startsWith('648518346');

function fail(status, message) { const e = new Error(message); e.status = status; throw e; }

/** JSON with every integer past 2^53 kept as a string. */
function parseBig(text) {
  return JSON.parse(text.replace(/([\[,:]\s*)(\d{16,})(?=\s*[\],}])/g, '$1"$2"'));
}

function dist(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) * Z_SCALE);
}

function pointsOf(item) {
  const p = item && item.points || {};
  const list = item.kind === 'merge' ? (p.merge || []) : [...(p.red || []), ...(p.blue || [])];
  return list.filter(x => x && Array.isArray(x.position));
}

/** The edit each example was made with: same kind, near its points, around
 *  when it was saved; each edit serves one example at most. */
function matchOps(items, ops) {
  const used = new Set();
  const out = new Map();
  const pairs = [];
  for (const it of items) {
    const saved = Date.parse(it.saved_at);
    const pts = pointsOf(it).map(x => x.position);
    for (const op of ops) {
      if ((it.kind === 'merge') !== (op.kind === 'merge')) continue;
      const at = Date.parse(op.at);
      if (!(at >= saved - MATCH_BEFORE_MS && at <= saved + MATCH_AFTER_MS)) continue;
      const coords = [...(op.source_coords || []), ...(op.sink_coords || [])];
      let d = Infinity;
      for (const a of pts) for (const b of coords) d = Math.min(d, dist(a, b));
      // The example is saved, then the edit made: the first nearby edit after
      // the save is the one (a minute's grace for clocks), before any earlier.
      if (d <= MATCH_VOX) pairs.push({it, op, d, after: at >= saved - 60000 ? 0 : 1, late: Math.abs(at - saved)});
    }
  }
  pairs.sort((a, b) => a.after - b.after || a.late - b.late || a.d - b.d);
  for (const {it, op} of pairs) {
    const k = `${it.kind}:${it.slot}`;
    if (out.has(k) || used.has(op.id)) continue;
    out.set(k, op); used.add(op.id);
  }
  return out;
}

/** One example's verdict from its edit's supervoxels and their true cells. */
function verdictOf(kind, {edges, sources, sinks}, truthOf) {
  const t = sv => truthOf.get(String(sv));
  if (kind === 'merge') {
    if (!edges.length) return {verdict: null, why: 'no joined pieces to check'};
    const wrong = edges.filter(([a, b]) => t(a) !== t(b)).length;
    return wrong ? {verdict: 'wrong', why: 'joined two different cells'} : {verdict: 'right', why: 'joined pieces of one cell'};
  }
  // Each side is the true cell most of its points are on: a stray red point
  // on the blue cell does not undo a cut that separated the two.
  const sideA = mostOf(sources.map(t)), sideB = mostOf(sinks.map(t));
  if (!sideA || !sideB) return {verdict: null, why: 'no sides to check'};
  if (sideA === sideB) {
    const crossing = edges.length ? Math.round(100 * edges.filter(([a, b]) => t(a) !== t(b)).length / edges.length) : null;
    return {verdict: 'wrong', why: 'cut through one cell', crossing, cells: [sideA]};
  }
  if (!edges.length) return {verdict: 'right', why: 'separated two cells', crossing: null};
  const crossing = edges.filter(([a, b]) => t(a) !== t(b)).length / edges.length;
  const share = Math.round(crossing * 100);
  const cells = [sideA, sideB];
  if (crossing >= CUT_RIGHT) return {verdict: 'right', why: 'separated two cells', crossing: share, cells};
  if (crossing >= CUT_CLOSE) return {verdict: 'close', why: 'separated two cells, the line took a little of one', crossing: share, cells};
  return {verdict: 'wrong', why: 'the line ran mostly through one cell', crossing: share, cells};
}

/** A cut by the piece it took off (Ames 2026-12-01: "fix the grader"). The
 *  share used to be of both pieces together, so beside a whole cell any small
 *  piece read as right whatever was in it. Now it is of the smaller piece:
 *    lost  the share of it that belongs to the cell it was cut off
 *    left  the other cell's supervoxels still on the cell, out of those and
 *          the ones cut off (leftCount, null when it could not be read)
 *  Pieces are given as {size, counts: Map(true cell -> sampled), n: sampled}. */
function cutByPiece(a, b, leftCount = null) {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  const host = mostOfCounts(big.counts), other = mostOfCounts(small.counts, host);
  if (!host || !small.n) return {verdict: null, why: 'no pieces to check'};
  const share = cell => (small.counts.get(cell) || 0) / small.n;
  const lost = share(host);
  const pct = x => Math.round(x * 1000) / 10;
  const cut = other ? small.size * share(other) : 0;
  const left = leftCount != null && cut > 0 ? leftCount / (leftCount + cut) : null;
  const out = {misplaced: pct(lost), left: left == null ? null : pct(left), size: small.size, cells: other ? [host, other] : [host]};
  if (lost > 0.5) {
    if (small.size < TINY) return {verdict: 'close', why: 'cut a tiny piece off a cell it belongs to', ...out};
    return {verdict: 'wrong', why: 'cut a piece off a cell it belongs to', ...out};
  }
  if (lost > CUT_LOST_CLOSE) return {verdict: 'wrong', why: 'took much of the cell along with the other one', ...out};
  if (lost > CUT_LOST_RIGHT) return {verdict: 'close', why: 'separated two cells, but took some of the cell along', ...out};
  if (left != null && left > CUT_LEFT_MAX) return {verdict: 'close', why: 'a clean cut, but most of the other cell is still attached', ...out};
  return {verdict: 'right', why: 'separated two cells', ...out};
}

/** How many of sorted set a are in sorted set b. */
function countIn(a, b) {
  let i = 0, j = 0, n = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { n++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  }
  return n;
}

function mostOfCounts(counts, except = null) {
  let best = null, top = 0;
  for (const [v, c] of counts) if (v && v !== '0' && v !== except && c > top) { best = v; top = c; }
  return best;
}

/** Up to n supervoxels spread evenly through a sorted set. */
function sampleOf(set, n = SAMPLE) {
  if (set.length <= n) return Array.from(set, String);
  const out = [], step = set.length / n;
  for (let i = 0; i < n; i++) out.push(String(set[Math.floor(i * step)]));
  return out;
}

/** The most common value (ties: the first seen), or null. */
function mostOf(list) {
  const n = new Map();
  for (const v of list) if (v) n.set(v, (n.get(v) || 0) + 1);
  let best = null, top = 0;
  for (const [v, c] of n) if (c > top) { best = v; top = c; }
  return best;
}

function uniqueEdges(list) {
  const seen = new Set(), out = [];
  for (const e of list || []) {
    if (!Array.isArray(e) || e.length < 2) continue;
    const a = String(e[0]), b = String(e[1]);
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push([a, b]);
  }
  return out;
}

function scoreOf(rows) {
  const graded = rows.filter(r => r.verdict);
  if (!graded.length) return null;
  const pts = graded.reduce((s, r) => s + (r.verdict === 'right' ? 1 : r.verdict === 'close' ? 0.5 : 0), 0);
  return Math.round(100 * pts / graded.length);
}

async function operationDetails(io, ids) {
  if (!ids.length) return {};
  const url = `${SANDBOX.server}/segmentation/api/v1/table/${SANDBOX.table}/operation_details?operation_ids=${encodeURIComponent(JSON.stringify(ids.map(Number)))}`;
  const r = await io.fetch(url, {headers: {Authorization: `Bearer ${io.caveToken}`}, redirect: 'error', signal: AbortSignal.timeout(30000)});
  if (!r.ok) throw new Error(`CAVE answered ${r.status} for operation_details`);
  return parseBig(await r.text());
}

/** Grades by request and its examples' save times: an edit never changes,
 *  so the same examples grade the same (this function instance only). */
const memo = new Map();
const MEMO_MAX = 100;

async function gradeRequest(io, {requestId, isAdmin}) {
  if (!isAdmin) fail(403, 'Admins only.');
  const id = Number(requestId);
  if (!Number.isInteger(id) || id <= 0) fail(400, 'Which request?');
  const [rq] = await io.sb(`access_requests?id=eq.${id}&select=id,user_id&limit=1`);
  if (!rq) fail(404, 'No such request.');
  const items = (await io.sb(`access_request_items?request_id=eq.${id}&select=kind,slot,dataset,points,saved_at&order=kind.asc,slot.asc`) || [])
    .filter(it => it.dataset === SANDBOX.table && (it.kind === 'cut' || it.kind === 'merge'));
  const memoKey = `${id}:${items.map(it => `${it.kind}${it.slot}@${it.saved_at}`).join(',')}`;
  if (memo.has(memoKey)) return memo.get(memoKey);
  const examples = items.map(it => ({kind: it.kind, slot: it.slot}));
  if (!items.length) return {requestId: id, score: null, graded: 0, total: 0, examples, note: 'No Sandbox examples to grade.'};

  const times = items.map(it => Date.parse(it.saved_at)).filter(Number.isFinite);
  const from = new Date(Math.min(...times) - MATCH_BEFORE_MS).toISOString();
  const to = new Date(Math.max(...times) + MATCH_AFTER_MS).toISOString();
  const logs = rq.user_id ? await io.sb(`edit_log?user_id=eq.${rq.user_id}&dataset=eq.${SANDBOX.table}&operation=in.(merge,split)&success=eq.true&timestamp=gte.${encodeURIComponent(from)}&timestamp=lte.${encodeURIComponent(to)}&select=operation,timestamp,metadata&order=timestamp.asc&limit=300`) : [];
  const opIds = [...new Set((logs || []).map(l => l.metadata && String(l.metadata.operation_id || '')).filter(x => /^\d{1,12}$/.test(x)))];
  const details = await operationDetails(io, opIds);
  const ops = opIds.map(op => {
    const d = details[op] || {};
    if (d.operation_status != null && Number(d.operation_status) !== 0) return null;
    return {id: op, kind: d.added_edges ? 'merge' : 'split', at: String(d.timestamp || d.operation_ts || '').replace(' ', 'T'),
      source_coords: d.source_coords, sink_coords: d.sink_coords,
      sources: (d.source_ids || []).map(String), sinks: (d.sink_ids || []).map(String),
      edges: uniqueEdges(d.added_edges || d.removed_edges), roots: (d.roots || []).map(String)};
  }).filter(Boolean);
  const matched = matchOps(items, ops);

  // What each example is graded on: its edit, or failing that its own points.
  const plans = items.map(it => {
    const op = matched.get(`${it.kind}:${it.slot}`);
    if (op) return {it, op, edges: op.edges, sources: op.sources, sinks: op.sinks};
    const p = it.points || {};
    const svs = list => (list || []).map(x => String(x && x.segmentId || '')).filter(s => SV.test(s) && !isRoot(s));
    if (it.kind === 'merge') {
      const m = svs(p.merge);
      return {it, op: null, edges: m.length >= 2 ? [[m[0], m[1]]] : [], sources: [], sinks: []};
    }
    // A cut is never judged from its points alone: they sit where the cells
    // touch, where a point can land on either one (Ames 2026-11-30, "how do
    // you determine that she is wrong on cut 6?").
    return {it, op: null, edges: [], sources: [], sinks: []};
  });
  const all = [...new Set(plans.flatMap(p => [...p.edges.flat(), ...p.sources, ...p.sinks]))];
  const roots = all.length ? await cave(io).roots(TRUTH, all, TRUTH.at) : [];
  const truthOf = new Map(all.map((sv, i) => [sv, roots[i]]));

  // A cut with its two pieces is judged by the piece it took off; anything else by its links.
  const cg = cave(io);
  const byPiece = new Map();
  // Three cuts at a time (Ames 2026-11-30: "grading takes a while eh?").
  const cuts = plans.filter(({it, op}) => it.kind === 'cut' && op && op.roots.length === 2);
  for (let i = 0; i < cuts.length; i += 3) await Promise.all(cuts.slice(i, i + 3).map(async ({it, op}) => {
    try {
      const pieces = await Promise.all(op.roots.map(r => cg.leaves(SANDBOX, r)));
      const samples = pieces.map(set => sampleOf(set));
      const flat = samples.flat();
      const truth = await cg.roots(TRUTH, flat, TRUTH.at);
      let k = 0;
      const [a, b] = samples.map((smp, i) => {
        const counts = new Map();
        for (let j = 0; j < smp.length; j++, k++) counts.set(truth[k], (counts.get(truth[k]) || 0) + 1);
        return {size: pieces[i].length, counts, n: smp.length};
      });
      // The rest of the other cell, counted exactly: a sample of a whole
      // neuron cannot see a small piece of another cell on it.
      const [small, bigSet] = a.size <= b.size ? [a, pieces[1]] : [b, pieces[0]];
      const other = mostOfCounts(small.counts, mostOfCounts((small === a ? b : a).counts));
      let left = null;
      if (other) try { left = countIn(await cg.leaves(TRUTH, other), bigSet); } catch (e) { console.warn('[example-grade] no rest', op.id, e.message); }
      byPiece.set(`${it.kind}:${it.slot}`, cutByPiece(a, b, left));
    } catch (e) { console.warn('[example-grade] by piece failed', op.id, e.message); }
  }));
  const rows = plans.map(({it, op, edges, sources, sinks}) => {
    const v = byPiece.get(`${it.kind}:${it.slot}`) || ((op || edges.length || (sources.length && sinks.length))
      ? verdictOf(it.kind, {edges, sources, sinks}, truthOf)
      : {verdict: null, why: 'no edit found for this example'});
    return {kind: it.kind, slot: it.slot, operation: op ? op.id : null, from: op ? 'edit' : 'points', ...v};
  });
  const graded = rows.filter(r => r.verdict).length;
  const out = {requestId: id, score: scoreOf(rows), graded, total: rows.length,
    right: rows.filter(r => r.verdict === 'right').length, close: rows.filter(r => r.verdict === 'close').length,
    wrong: rows.filter(r => r.verdict === 'wrong').length, examples: rows, truthAt: TRUTH.at};
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(memoKey, out);
  return out;
}

module.exports = {_reset() { memo.clear(); }, gradeRequest, matchOps, verdictOf, cutByPiece, sampleOf, uniqueEdges, scoreOf, parseBig, CUT_RIGHT, CUT_CLOSE, MATCH_VOX};
