'use strict';
// node --test functions/lost-fragments.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { gliaDecCells, fragmentsAction, cleanAnswer, sheetRow, syncSheet, fragmentPoints, sizePoints } = require('./lost-fragments');

const ANSWER = { fragmentId: '720575940562452709', group: 'smaller', rootId: '720575940565514656', labFlag: 'no flag', labUm3: 153.37,
  fixed: true, ends: true, pointIn: 'dendrite', pt: [20849, 53747, 1111], nucleusId: '', noNucleus: false, note: 'odd tip', caveAnnotationId: 42 };
const ME = { id: 'u-1', display_name: 'Test Player' };

const { fakeDb } = require('./lost-fragments.fakedb');
function fakeSheets() {
  const calls = [];
  const sheets = async (path, init) => {
    calls.push({ path, init, values: JSON.parse(init.body).values });
    return /:append/.test(path) ? { updates: { updatedRange: 'Results!A7:P7' } } : {};
  };
  return { calls, sheets };
}

test('answers are checked before anything is saved', () => {
  assert.throws(() => cleanAnswer({ ...ANSWER, fragmentId: 'x' }), /fragment ID/);
  assert.throws(() => cleanAnswer({ ...ANSWER, fixed: false }), /both checks/);
  assert.throws(() => cleanAnswer({ ...ANSWER, pt: null }), /crosshairs/);
  assert.equal(cleanAnswer({ ...ANSWER, pointIn: 'soma' }).point_in, 'soma');  // the nucleus step is gone
  assert.equal(cleanAnswer({ ...ANSWER, pointIn: 'soma', noNucleus: true }).point_in, 'soma');
  assert.throws(() => cleanAnswer({ ...ANSWER, note: 'x'.repeat(2001) }), /too long/);
  assert.equal(cleanAnswer({ ...ANSWER, labFlag: '<b>' }).lab_flag, '');
});

test('open to every signed in player, and a profile is needed', async () => {
  const { sb } = fakeDb();
  const { OPEN } = require('./lost-fragments');
  assert.equal(OPEN, true);
  await fragmentsAction('fragments.list', {}, { sb, me: ME, isAdmin: false });
  await assert.rejects(fragmentsAction('fragments.list', {}, { sb, me: null, isAdmin: true }), /profile/);
});

test('the first Submit counts, a second updates the same row; the sheet job writes then rewrites its line', async () => {
  const { rows, sb } = fakeDb();
  const { calls, sheets } = fakeSheets();
  const io = { sb, me: ME, isAdmin: true, caveToken: '', caveId: 9 };
  const a = await fragmentsAction('fragments.submit', ANSWER, io);
  assert.equal(a.first, true);
  assert.equal(a.sheet, 'queued');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sheet_dirty, true);
  assert.equal(calls.length, 0, 'Submit itself never touches the sheet');
  assert.deepEqual(await syncSheet({ sb, sheets }), { waiting: 1, written: 1, failed: 0, wac: 0 });
  assert.equal(rows[0].sheet_row, 7);
  assert.equal(rows[0].sheet_dirty, false);
  assert.match(calls[0].path, /Results!A%3AP|Results!A:P|Results%21A%3AP/);
  assert.equal(calls[0].values[0][1], rows[0].player_name, 'the player is named on the line');
  assert.deepEqual(await syncSheet({ sb, sheets }), { waiting: 0, written: 0, failed: 0, wac: 0 }, 'nothing written twice');
  const b = await fragmentsAction('fragments.submit', { ...ANSWER, note: 'changed', caveAnnotationId: null }, io);
  assert.equal(b.first, false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].note, 'changed');
  assert.equal(rows[0].cave_annotation_id, 42, 'a resubmit keeps the CAVE row');
  await syncSheet({ sb, sheets });
  assert.match(decodeURIComponent(calls[1].path), /Results!A7:P7/);
  assert.equal(calls[1].init.method, 'PUT');
});

test('a sheet failure keeps the answer waiting for the next run', async () => {
  const { rows, sb } = fakeDb();
  await fragmentsAction('fragments.submit', ANSWER, { sb, me: ME, isAdmin: true });
  const out = await syncSheet({ sb, sheets: async () => { throw new Error('403'); } });
  assert.deepEqual(out, { waiting: 1, written: 0, failed: 1, wac: 0 });
  assert.equal(rows[0].sheet_dirty, true);
});

test('list gives my answers and the fragments others have', async () => {
  const { rows, sb } = fakeDb();
  rows.push({ id: 1, user_id: 'u-2', fragment_id: '720575940557202527', pt: [1, 2, 3] });
  rows.push({ id: 2, user_id: 'u-1', fragment_id: '720575940562452709', pt: [1, 2, 3] });
  const out = await fragmentsAction('fragments.list', {}, { sb, me: ME, isAdmin: true });
  assert.deepEqual(out.mine.map(r => r.fragment_id), ['720575940562452709']);
  assert.deepEqual(out.others, ['720575940557202527']);
});

test('the sheet line keeps IDs as text and leaves the lab columns alone', () => {
  const row = { ...cleanAnswer(ANSWER), merges: 2, cuts: 1, um3_added: 1.4, um3_removed: 0, updated_at: '2026-11-19T22:41:00Z' };
  const line = sheetRow(row, 'Test Player');
  assert.equal(line.length, 16, 'A to P only');
  assert.equal(line[15], 'odd tip', 'the note is the last column');
  assert.equal(line[3], "'720575940562452709");
  assert.equal(line[2], 'Small');
  assert.equal(line[9], 'Major dendrite');
});

test('Play claims a fragment until Skip or Submit, one per player, and claims never reach the sheet', async () => {
  const { tables, sb } = fakeDb();
  const { calls, sheets } = fakeSheets();
  const A = { sb, me: ME, isAdmin: true, sheets };
  const B = { sb, me: { id: 'u-2', display_name: 'Other' }, isAdmin: true, sheets };
  const F1 = ANSWER.fragmentId, F2 = '720575940557202527';
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: F1 }, A)).claimed, true);
  assert.deepEqual(await fragmentsAction('fragments.claim', { fragmentId: F1 }, B), { claimed: false, reason: 'held' });
  const seen = await fragmentsAction('fragments.list', {}, B);
  assert.deepEqual(seen.held, [F1]);
  assert.equal((await fragmentsAction('fragments.list', {}, A)).myClaim, F1);
  // Landing on another lets go of the first.
  await fragmentsAction('fragments.claim', { fragmentId: F2 }, A);
  assert.deepEqual(tables.ew_lost_fragment_claims.map(c => c.fragment_id), [F2]);
  // Skip gives it back.
  await fragmentsAction('fragments.release', { fragmentId: F2 }, A);
  assert.equal(tables.ew_lost_fragment_claims.length, 0);
  assert.equal(calls.length, 0, 'claims and skips write nothing to the sheet');
  // Submit clears the claim, and a done fragment can't be claimed by another.
  await fragmentsAction('fragments.claim', { fragmentId: F1 }, A);
  await fragmentsAction('fragments.submit', ANSWER, A);
  assert.equal(tables.ew_lost_fragment_claims.length, 0);
  assert.deepEqual(await fragmentsAction('fragments.claim', { fragmentId: F1 }, B), { claimed: false, reason: 'done' });
});

test('a claim left alone for two weeks lapses', async () => {
  const { tables, sb } = fakeDb();
  tables.ew_lost_fragment_claims.push({ fragment_id: ANSWER.fragmentId, user_id: 'u-2', claimed_at: new Date(Date.now() - 15 * 864e5).toISOString() });
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: ANSWER.fragmentId }, { sb, me: ME, isAdmin: true })).claimed, true);
  assert.deepEqual(tables.ew_lost_fragment_claims.map(c => c.user_id), ['u-1']);
});

test('points beta: big fragments pay more than in proportion; edits, growth and the nucleus add', async () => {
  assert.deepEqual([153.29, 400, 1054.57, 1592.08].map(sizePoints), [87, 179, 370, 504]);
  assert.equal(sizePoints(1e9), sizePoints(3000), 'size is capped');
  assert.deepEqual(fragmentPoints({ um3: 400, merges: 3, cuts: 2, um3Added: 12.4, nucleus: true }),
    { size: 179, edits: 40, grown: 12, nucleus: 50, total: 281 });
  assert.equal(fragmentPoints({ um3: 0, merges: 500, cuts: 500 }).edits, 500, 'at most 50 edits count');
  assert.equal(fragmentPoints({ um3: 0, um3Added: 1e6 }).grown, 500, 'growth is capped');
  const { rows, sb } = fakeDb();
  const out = await fragmentsAction('fragments.submit', ANSWER, { sb, me: ME, isAdmin: true });
  assert.equal(out.points.size, sizePoints(rows[0].lab_um3), 'with no CAVE measure, the lab volume sets the size');
  assert.equal(rows[0].points, out.points.total);
  assert.equal(rows[0]._before, undefined, 'the measure helper field is not stored');
});

test('stash: another cell goes into Stashed once, and Proofread it too claims it', async () => {
  const { tables, sb } = fakeDb();
  const OTHER_ID = '720575940570249357';
  await assert.rejects(fragmentsAction('fragments.stash', { rootId: OTHER_ID, fromFragmentId: ANSWER.fragmentId }, { sb, me: ME, isAdmin: false }), /crosshairs/);
  await fragmentsAction('fragments.stash', { rootId: OTHER_ID, fromFragmentId: ANSWER.fragmentId, pt: [1, 2, 3] }, { sb, me: ME, isAdmin: false });
  const again = await fragmentsAction('fragments.stash', { rootId: OTHER_ID, fromFragmentId: ANSWER.fragmentId, pt: [4, 5, 6], choice: 'proofread' }, { sb, me: ME, isAdmin: false });
  assert.equal(tables.ew_lost_fragment_stash.length, 1);
  assert.deepEqual(tables.ew_lost_fragment_stash[0].pt, [1, 2, 3]);
  assert.equal(again.claimed, true);
  const list = await fragmentsAction('fragments.list', {}, { sb, me: ME, isAdmin: false });
  assert.equal(list.stash.length, 1);
  assert.equal(list.myClaim, OTHER_ID);
});

test('an answer carries the other cell; the sheet says it in the note column, A to P only', async () => {
  const a = cleanAnswer({ ...ANSWER, group: 'stashed', otherRoot: '720575940570249357', otherStatus: 'stashed', note: 'odd' });
  assert.equal(a.group_key, 'stashed');
  assert.equal(a.other_status, 'stashed');
  const row = sheetRow({ ...a, updated_at: '2026-11-20T12:00:00Z' }, 'P');
  assert.equal(row.length, 16);
  assert.match(row[15], /^odd Part belonged to cell 720575940570249357, stashed for later\.$/);
  assert.equal(cleanAnswer({ ...ANSWER, otherRoot: '720575940570249357', otherStatus: 'nonsense' }).other_root, null);
});

test('an edited fragment stays yours when you land on the next; five at most, then finish or skip one', async () => {
  const { tables, sb } = fakeDb();
  const io = { sb, me: ME, isAdmin: false };
  const ids = ['720575940500000001', '720575940500000002', '720575940500000003', '720575940500000004', '720575940500000005', '720575940500000006'];
  for (const id of ids.slice(0, 5)) {
    assert.equal((await fragmentsAction('fragments.claim', { fragmentId: id }, io)).claimed, true);
    assert.equal((await fragmentsAction('fragments.keep', { fragmentId: id }, io)).kept, true);
  }
  assert.equal(tables.ew_lost_fragment_claims.length, 5);
  const full = await fragmentsAction('fragments.claim', { fragmentId: ids[5] }, io);
  assert.equal(full.claimed, false);
  assert.equal(full.reason, 'full');
  // One of your own: fine, and nothing is let go.
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: ids[2] }, io)).claimed, true);
  assert.equal(tables.ew_lost_fragment_claims.length, 5);
  await fragmentsAction('fragments.release', { fragmentId: ids[0] }, io);
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: ids[5] }, io)).claimed, true);
  const list = await fragmentsAction('fragments.list', {}, io);
  assert.equal(list.myClaims.length, 5);
  assert.equal(list.keepLimit, 5);
});

test('progress is saved on the claim like a claimed cell, and work makes it a started one', async () => {
  const { tables, sb } = fakeDb();
  const io = { sb, me: ME, isAdmin: false };
  const F = '720575940500000011', G = '720575940500000012';
  // Only an anchor: claimed, not started.
  let r = await fragmentsAction('fragments.progress', { fragmentId: F, anchorSv: '88123456789012345' }, io);
  assert.deepEqual(r, { saved: true, kept: false });
  assert.equal(tables.ew_lost_fragment_claims[0].anchor_sv, '88123456789012345');
  // A tick: started, and the draft is kept, cleaned.
  r = await fragmentsAction('fragments.progress', { fragmentId: F, draft: { fixed: true, ends: 'yes', point: [1.4, 2, 3], pointOk: true, note: 'tip', where: 'x' } }, io);
  assert.deepEqual(r, { saved: true, kept: true });
  const row = tables.ew_lost_fragment_claims.find(c => c.fragment_id === F);
  assert.equal(row.anchor_sv, '88123456789012345');
  assert.deepEqual(row.draft, { fixed: true, ends: false, where: 'dendrite', point: [1, 2, 3], pointOk: true, note: 'tip', cellType: '', cellTypeCustom: '' });
  // A new ID from a merge: saved too.
  await fragmentsAction('fragments.progress', { fragmentId: F, rootId: '720575940599999999' }, io);
  assert.equal(row.root_id, '720575940599999999');
  // Landing on the next one keeps it.
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: G }, io)).claimed, true);
  const list = await fragmentsAction('fragments.list', {}, io);
  const mine = list.myClaims.find(c => c.fragment_id === F);
  assert.equal(mine.kept, true);
  assert.equal(mine.root_id, '720575940599999999');
  assert.equal(mine.draft.note, 'tip');
  // Someone else's fragment: not saved.
  const B = { sb, me: { id: 'u-2', display_name: 'B' }, isAdmin: false };
  r = await fragmentsAction('fragments.progress', { fragmentId: F, draft: { fixed: true } }, B);
  assert.equal(r.saved, false);
  assert.equal(r.reason, 'held');
  assert.throws(() => require('./lost-fragments').cleanProgress({ rootId: 'nope' }), /segment ID/);
});

test('the fragment view saves on the claim like a claimed cell', async () => {
  const { tables, sb } = fakeDb();
  const io = { sb, me: ME, isAdmin: false };
  const F = '720575940500000021';
  const link = 'https://eyewire-ii-community-dot-brain-wire-dot-seung-lab.ue.r.appspot.com/#!middleauth+https://global.brain-wire-test.org/nglstate/api/v1/123';
  const r = await fragmentsAction('fragments.progress', { fragmentId: F, workingLink: link }, io);
  assert.deepEqual(r, { saved: true, kept: false });
  assert.equal(tables.ew_lost_fragment_claims[0].working_link, link);
  const mine = (await fragmentsAction('fragments.list', {}, io)).myClaims[0];
  assert.equal(mine.working_link, link);
  assert.ok(mine.view_at);
  const { cleanProgress } = require('./lost-fragments');
  assert.throws(() => cleanProgress({ workingLink: 'javascript:alert(1)' }), /view link/);
  assert.throws(() => cleanProgress({ workingLink: 'https://x.org/no-state' }), /view link/);
});

test('a glia is labelled, not proofread: an answer of kind glia, and a Glia Quest vote', async () => {
  const { tables, sb } = fakeDb();
  tables.muller_glia_cells = []; tables.muller_glia_answers = [];
  const io = { sb, me: ME, isAdmin: false };
  const F = '720575940500000041';
  await assert.rejects(fragmentsAction('fragments.glia', { fragmentId: F, group: 'glia', pt: [1, 2, 3] }, io), /one glia/);
  const r = await fragmentsAction('fragments.glia', { fragmentId: F, group: 'glia', rootId: '720575940599999941', fused: 'several', count: 3, pt: [10, 20, 30], labFlag: 'glia' }, io);
  assert.deepEqual(r, { saved: true, first: true, quest: true });
  const row = tables.ew_lost_fragments[0];
  assert.equal(row.kind, 'glia');
  assert.equal(row.point_in, 'glia');
  assert.equal(row.glia_fused, 'several');
  assert.equal(row.glia_count, 3);
  assert.equal(row.points, null);
  assert.equal(tables.muller_glia_cells[0].segment_id, '720575940599999941');
  assert.equal(tables.muller_glia_cells[0].stage, 1);
  assert.equal(tables.muller_glia_answers[0].answer, 'yes');
  const sheet = sheetRow({ ...row, updated_at: '2026-11-21T12:00:00Z' }, 'P');
  assert.equal(sheet[9], 'Glia');
  assert.match(sheet[15], /^Glia: several cells fused together, about 3\.$/);
  // Again: the same cell and vote, not a second.
  await fragmentsAction('fragments.glia', { fragmentId: F, group: 'glia', rootId: '720575940599999941', fused: 'one', pt: [10, 20, 30] }, io);
  assert.equal(tables.muller_glia_cells.length, 1);
  assert.equal(tables.muller_glia_answers.length, 1);
  assert.equal(tables.ew_lost_fragments.length, 1);
  // One glia with a point in its trunk: the sheet says so.
  await fragmentsAction('fragments.glia', { fragmentId: F, group: 'glia', fused: 'one', trunk: true, pt: [11, 21, 31] }, io);
  const one = tables.ew_lost_fragments[0];
  assert.equal(one.glia_trunk, true);
  assert.deepEqual(one.pt, [11, 21, 31]);
  assert.match(sheetRow({ ...one, updated_at: '2026-11-21T12:00:00Z' }, 'P')[15], /^Glia: one cell, the point is in its main trunk\.$/);
});

test('the lab list plays from the centre outward, past done, held and edited fragments', async () => {
  const { tables, sb } = fakeDb();
  const mk = (id, rank, difficulty) => ({ fragment_id: id, rank, difficulty, cls: 'orphan', split_from: rank === 2 ? 'I6226' : '', sheet_index: '', likely_soma: difficulty === 'easy',
    vol_ipl_um3: 100, vol_total_um3: 300, dist_um: rank * 10, anchor: [1, 2, rank], stale: false });
  tables.ew_lost_fragment_pool.push(mk('720575940500000101', 5, 'easy'), mk('720575940500000102', 2, 'easy'), mk('720575940500000103', 9, 'easy'), mk('720575940500000104', 1, 'medium'));
  const io = { sb, me: ME, isAdmin: false };
  // Page: by rank, with counts.
  const page = await fragmentsAction('fragments.pool', { difficulty: 'easy' }, io);
  assert.deepEqual(page.rows.map(r => r.rank), [2, 5, 9]);
  assert.equal(page.rows[0].splitFrom, 'I6226');
  assert.deepEqual(page.counts.easy, { total: 3, done: 0 });
  // Next: the most central one.
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['easy'] }, io)).row.rank, 2);
  // Someone else holds rank 2; rank 5 was edited (not current): rank 9.
  tables.ew_lost_fragment_claims.push({ fragment_id: '720575940500000102', user_id: 'u-2', kept: false, claimed_at: new Date().toISOString() });
  const graph = global.fetch;
  global.fetch = async (url, init) => ({ ok: true, json: async () => ({ is_latest: JSON.parse(init.body).node_ids.map(id => id !== '720575940500000101') }) });
  try {
    const next = await fragmentsAction('fragments.next', { difficulties: ['easy'] }, { ...io, caveToken: 't' });
    assert.equal(next.row.rank, 9);
    assert.equal(tables.ew_lost_fragment_pool.find(p => p.fragment_id === '720575940500000101').stale, true);
  } finally { global.fetch = graph; }
  // Easy all used up: Medium next.
  tables.ew_lost_fragments.push({ fragment_id: '720575940500000103', user_id: 'u-3' });
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['easy'] }, io)).row.difficulty, 'medium');
  assert.equal((await fragmentsAction('fragments.get', { ids: ['720575940500000104'] }, io)).rows[0].rank, 1);
});

test('split pieces: cleaned, deduped, and written to the sheet note (report 614)', () => {
  const { cleanAnswer, sheetRow } = require('./lost-fragments.js');
  const base = { fragmentId: '720575940600000001', group: 'easy', rootId: '720575940600000002', fixed: true, ends: true, pointIn: 'dendrite', pt: [1, 2, 3] };
  const a = cleanAnswer({ ...base, pieces: [
    { root: '720575940600000003', pt: [10.4, 20, 30], type: 'Müller glia', cave: 7 },
    { root: '720575940600000003', pt: [1, 1, 1] },
    { root: '720575940600000002', pt: [1, 1, 1] },
    { root: '720575940600000004', pt: [4, 5, 6] }] });
  assert.equal(a.pieces.length, 2);
  assert.deepEqual(a.pieces[0], { root: '720575940600000003', pt: [10, 20, 30], type: 'Müller glia', cave: 7 });
  assert.equal(cleanAnswer(base).pieces, null);
  assert.throws(() => cleanAnswer({ ...base, pieces: [{ root: 'x', pt: [1, 2, 3] }] }));
  assert.throws(() => cleanAnswer({ ...base, pieces: [{ root: '720575940600000005' }] }));
  const note = sheetRow({ ...a, updated_at: '2026-11-22T00:00:00Z' }, 'p').at(-1);
  assert.match(note, /Also split into 2 more finished cells: 720575940600000003 \(Müller glia\) at 10, 20, 30; 720575940600000004 at 4, 5, 6\./);
  // 20 was too few (Ames 2026-11-30); 50 now (Ames 2026-12-01).
  const many = n => Array.from({ length: n }, (_, i) => ({ root: String(720575940700000000n + BigInt(i)), pt: [i, i, i] }));
  assert.equal(cleanAnswer({ ...base, pieces: many(50) }).pieces.length, 50);
  assert.throws(() => cleanAnswer({ ...base, pieces: many(51) }), /50 other cells at most/);
});

test('B/K answers also fill the review sheet shared with the researcher (Ames 2026-12-09)', async () => {
  const { tables, sb } = fakeDb();
  tables.ew_lost_fragment_pool.push({ fragment_id: '720575940500000301', rank: 1, difficulty: 'hard', bk: true, stale: false });
  tables.ew_lost_fragments.push(
    { id: 1, fragment_id: '720575940500000301', group_key: 'bk', root_id: '720575940500000399', player_name: 'P', bk_straight: 'yes', sheet_dirty: true,
      updated_at: '2026-12-09T12:00:00Z', submitted_at: '2026-12-09T12:00:00Z', pt: [1, 2, 3], fixed: true, ends: true, point_in: 'dendrite' },
    { id: 2, fragment_id: '720575940500000302', group_key: 'easy', root_id: null, player_name: 'Q', sheet_dirty: true,
      updated_at: '2026-12-09T12:00:00Z', submitted_at: '2026-12-09T12:01:00Z', pt: [1, 2, 3], fixed: true, ends: true, point_in: 'dendrite' });
  const calls = [];
  const sheets = async (path, init = {}) => {
    calls.push([decodeURIComponent(path), init.method || 'GET', init.body ? JSON.parse(init.body) : null]);
    if (/G2:G2000/.test(decodeURIComponent(path))) return { values: [['720575940500000777'], ['720575940500000301 720575940500000555'], [''], ['720575940500000301']] };
    return { updates: { updatedRange: 'Results!A9:P9' } };
  };
  const out = await syncSheet({ sb, sheets });
  assert.equal(out.wac, 2);
  const puts = calls.filter(c => /WAC x Lost Fragments!O/.test(c[0]));
  assert.deepEqual(puts.map(c => c[0].match(/O(\d+):R/)[1]), ['3', '5']);
  assert.deepEqual(puts[0][2].values[0], ['P', '2026-12-09', "'720575940500000399", 'Yes']);
  // Not a B/K fragment: the review sheet is not touched for it.
  assert.equal(calls.filter(c => /G2:G2000/.test(c[0])).length, 1);
});

test('B/K Dendrites: its own group in the pool, Next stays in it, the answer reaches the sheet (Ames 2026-12-09)', async () => {
  const { tables, sb } = fakeDb();
  const mk = (id, rank, difficulty, bk) => ({ fragment_id: id, rank, difficulty, cls: 'orphan', split_from: '', sheet_index: '', likely_soma: false,
    vol_ipl_um3: 100, vol_total_um3: 300, dist_um: rank, anchor: [1, 2, rank], stale: false, bk });
  tables.ew_lost_fragment_pool.push(mk('720575940500000201', 1, 'hard', false), mk('720575940500000202', 3, 'hard', true),
    mk('720575940500000203', 2, 'medium', true), mk('720575940500000204', 4, 'easy', false));
  const io = { sb, me: ME, isAdmin: false };
  const page = await fragmentsAction('fragments.pool', { difficulty: 'bk' }, io);
  assert.deepEqual(page.rows.map(r => r.id), ['720575940500000203', '720575940500000202']);
  assert.ok(page.rows.every(r => r.bk === true));
  assert.deepEqual(page.counts.bk, { total: 2, done: 0 });
  // Moved, not copied: Hard leaves the B/K one out.
  assert.deepEqual(page.counts.hard, { total: 1, done: 0 });
  assert.deepEqual((await fragmentsAction('fragments.pool', { difficulty: 'hard' }, io)).rows.map(r => r.id), ['720575940500000201']);
  // Next in B/K: its own rows only, and nothing once they are done.
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk'] }, io)).row.id, '720575940500000203');
  tables.ew_lost_fragments.push({ fragment_id: '720575940500000203', user_id: 'u-3' }, { fragment_id: '720575940500000202', user_id: 'u-3' });
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk'] }, io)).row, null);
  // The group name and the answer.
  const a = cleanAnswer({ ...ANSWER, group: 'bk', bkStraight: 'yes' });
  assert.equal(a.bk_straight, 'yes');
  assert.equal(cleanAnswer({ ...ANSWER, group: 'bk', bkStraight: 'maybe' }).bk_straight, null);
  assert.equal(cleanAnswer(ANSWER).bk_straight, null);
  const line = sheetRow({ ...a, pt: [1, 2, 3], updated_at: '2026-12-09T12:00:00Z' }, 'P');
  assert.equal(line[2], 'B/K Dendrites');
  assert.match(line[15], /B\/K: looks like a long, straight dendrite: Yes\.$/);
  assert.match(sheetRow({ ...a, bk_straight: 'unsure', note: '', pt: [1, 2, 3] }, 'P')[15], /^B\/K: looks like a long, straight dendrite: Not sure\.$/);
});

test('B/K Dendrites second set: its own group, Next goes on from set 1, tiers, and each set gives its Achievement once nothing playable is left (Ames 2026-12-10)', async () => {
  const { tables, sb } = fakeDb();
  const { awardSetIfDone, poolRow } = require('./lost-fragments');
  const mk = (id, rank, difficulty, bk, extra = {}) => ({ fragment_id: id, rank, difficulty, cls: 'orphan', split_from: '', sheet_index: '', likely_soma: false,
    vol_ipl_um3: 100, vol_total_um3: 100, dist_um: 0, anchor: [1, 2, rank], stale: false, bk, ...extra });
  tables.ew_lost_fragment_pool.push(mk('720575940500000301', 1, 'hard', true), mk('720575940500000302', 2, 'hard', true, { stale: true }),
    mk('720575940500000311', 20001, 'bk2', false, { bk_tier: 'high' }), mk('720575940500000312', 20002, 'bk2', false, { bk_tier: 'low' }),
    mk('720575940500000320', 5, 'easy', false));
  tables.special_badges.push({ id: 7, slug: 'bk-walk-the-line', name: 'Walk the Line', description: '152 dendrites, not one detour. For everyone who finished a fragment in the first B/K Dendrites set.', image_url: 'x.png' },
    { id: 8, slug: 'bk-whack-a-wac', name: 'Whack a WAC', description: 'They kept popping up. You kept tidying them. For everyone who finished a fragment in the second B/K Dendrites set.', image_url: 'y.png' });
  const io = { sb, me: ME, isAdmin: false };
  // Set 2 lists only its own rows, with the tier, and plays as B/K.
  const page = await fragmentsAction('fragments.pool', { difficulty: 'bk2' }, io);
  assert.deepEqual(page.rows.map(r => [r.id, r.bk, r.bkSet, r.tier]), [['720575940500000311', true, 2, 'high'], ['720575940500000312', true, 2, 'low']]);
  // Set 1 and Easy leave set 2 out (code that knows only 'bk' never sees it).
  assert.deepEqual((await fragmentsAction('fragments.pool', { difficulty: 'bk' }, io)).rows.map(r => r.id), ['720575940500000301', '720575940500000302']);
  assert.deepEqual((await fragmentsAction('fragments.pool', { difficulty: 'easy' }, io)).rows.map(r => r.id), ['720575940500000320']);
  assert.equal(poolRow(mk('1', 1, 'hard', true)).bkSet, 1);
  // Next on set 1 goes on into set 2 once set 1 has nothing to play; set 2 stays in set 2.
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk'] }, io)).row.id, '720575940500000301');
  tables.ew_lost_fragments.push({ fragment_id: '720575940500000301', user_id: 'u-3' });
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk'] }, io)).row.id, '720575940500000311');
  assert.equal(cleanAnswer({ ...ANSWER, group: 'bk2', bkStraight: 'no' }).bk_straight, 'no');
  // Set 1: the only other fragment is stale (never served), so it is finished: u-3 and Ames.
  assert.equal(await awardSetIfDone(sb, 'bk'), 2);
  assert.deepEqual(tables.special_badge_awards.map(a => [a.badge_id, a.user_id]).sort(), [[7, '146a3fec-ee5c-46f9-b1ac-b1ea57501f81'], [7, 'u-3']]);
  // Set 2 is not finished yet; then it is, from a submit; again changes nothing.
  assert.equal(await awardSetIfDone(sb, 'bk2'), 0);
  tables.ew_lost_fragments.push({ fragment_id: '720575940500000311', user_id: 'u-4' });
  const r = await fragmentsAction('fragments.submit', { ...ANSWER, fragmentId: '720575940500000312', rootId: '720575940500000312', group: 'bk2', bkStraight: 'yes' }, io);
  assert.equal(r.award, true);
  assert.deepEqual(tables.special_badge_awards.filter(a => a.badge_id === 8).map(a => a.user_id).sort(), ['146a3fec-ee5c-46f9-b1ac-b1ea57501f81', 'u-1', 'u-4']);
  assert.equal(await awardSetIfDone(sb, 'bk2'), 3);
  assert.equal(tables.special_badge_awards.length, 5);
  // Each finished set is celebrated once: a banner for everyone and a notification that plays it again.
  assert.deepEqual(tables.community_milestones.map(m => [m.track, m.value, m.banner]), [['bk', 1, true], ['bk', 2, true]]);
  // Each new holder gets their own notice, once (2 for set 1, 3 for set 2), beside the two community ones.
  const mine = tables.notifications.filter(n => n.target_type === 'user');
  assert.equal(mine.length, 5);
  assert.equal(mine[0].title, '🏆 New Achievement: Walk the Line');
  assert.equal(mine[0].body, 'You helped finish the first B/K Dendrites set and earned the "Walk the Line" achievement. 152 dendrites, not one detour.');
  tables.notifications.splice(0, tables.notifications.length, ...tables.notifications.filter(n => n.target_type !== 'user'));
  assert.equal(tables.notifications.length, 2);
  assert.equal(tables.notifications[0].title, '🎊 Congrats! The first B/K Dendrites set is done');
  assert.match(tables.notifications[0].body, /Walk the Line Achievement\. A second set is now live: 243 more pieces[\s\S]*#nge-milestone=bk:1\)$/);
  assert.match(tables.notifications[0].image_url, /notifications\/bk-wac-render\.jpg$/);
  assert.match(tables.notifications[1].body, /every B\/K Dendrite in the second set\. Everyone who helped gets the Whack a WAC Achievement/);
  assert.ok(!/[\u2013\u2014]/.test(tables.notifications.map(n => n.title + n.body).join('')), 'no dashes');
});

test('Rogue Nuclei: the last nucleus gives everyone who helped the Achievement and the site one celebration (Ames 2026-12-20)', async () => {
  const { tables, sb } = fakeDb();
  const { awardRogueIfDone, ROGUE_IDS } = require('./lost-fragments');
  const ids = [...ROGUE_IDS];
  assert.equal(ids.length, 97);
  tables.special_badges.push({ id: 9, slug: 'rogue-nuclei', name: 'Rogue Nuclei', description: '97 nuclei went rogue. You brought them in.', image_url: 'r.png' });
  ids.slice(0, 95).forEach((id, i) => tables.ew_lost_fragments.push({ fragment_id: id, user_id: i < 90 ? 'u-3' : 'u-4' }));
  const io = { sb, me: ME, isAdmin: false };
  const send = id => fragmentsAction('fragments.submit', { ...ANSWER, fragmentId: id, rootId: id, group: 'rogue', rogueNucleus: 'real', rogueLook: 'normal' }, io);
  // One still to go: nothing is given and nothing is sent.
  assert.equal((await send(ids[95])).award, false);
  assert.equal(tables.special_badge_awards.length + tables.notifications.length + tables.community_milestones.length, 0);
  assert.equal((await send(ids[96])).award, true);
  assert.deepEqual(tables.special_badge_awards.map(a => a.user_id).sort(), ['146a3fec-ee5c-46f9-b1ac-b1ea57501f81', 'u-1', 'u-3', 'u-4']);
  assert.deepEqual(tables.community_milestones.map(m => [m.track, m.value, m.banner]), [['rogue', 97, true]]);
  const all = tables.notifications.filter(n => n.target_type === 'all'), own = tables.notifications.filter(n => n.target_type === 'user');
  assert.equal(all.length, 1); assert.equal(own.length, 4);
  assert.match(all[0].body, /all 97 Rogue Nuclei\. Everyone who helped gets the Rogue Nuclei Achievement\.[\s\S]*#nge-milestone=rogue:97\)$/);
  assert.equal(own[0].body, 'You helped finish Rogue Nuclei and earned the "Rogue Nuclei" achievement. 97 nuclei went rogue. You brought them in.');
  assert.ok(!/[\u2013\u2014]/.test(tables.notifications.map(n => n.title + n.body).join('')), 'no dashes');
  // An answer sent again, or a second run, sends nothing more.
  await send(ids[96]); await awardRogueIfDone(sb);
  assert.equal(tables.notifications.length, 5); assert.equal(tables.special_badge_awards.length, 4); assert.equal(tables.community_milestones.length, 1);
});

test('A Rogue Nucleus left alone for 48 hours is free again, as a B/K piece is', async () => {
  const { tables, sb } = fakeDb();
  const { ROGUE_IDS } = require('./lost-fragments');
  const [a, b] = [...ROGUE_IDS], ago = h => new Date(Date.now() - h * 36e5).toISOString();
  tables.ew_lost_fragment_claims.push({ fragment_id: a, user_id: 'u-9', claimed_at: ago(49), kept: true }, { fragment_id: b, user_id: 'u-9', claimed_at: ago(47), kept: false });
  const io = { sb, me: ME, isAdmin: false };
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: b }, io)).reason, 'held');
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: a }, io)).claimed, true);
});

test('B/K second set answers reach their own tab of the shared sheet', async () => {
  const { tables, sb } = fakeDb();
  tables.ew_lost_fragment_pool.push({ fragment_id: '720575940500000311', difficulty: 'bk2', bk: false, rank: 1 });
  tables.ew_lost_fragments.push({ id: 1, fragment_id: '720575940500000311', group_key: 'bk2', root_id: '720575940500000399', player_name: 'P', bk_straight: 'yes',
    sheet_dirty: true, submitted_at: '2026-12-10T12:00:00Z', updated_at: '2026-12-10T12:00:00Z', pt: [1, 2, 3], user_id: 'u-1' });
  const calls = [];
  const sheets = async (path, init) => {
    calls.push(decodeURIComponent(path));
    if (/WAC tiers x Pyr!C2:C2000/.test(decodeURIComponent(path))) return { values: [["'720575940500000999"], ["'720575940500000311"]] };
    if (/WAC x Lost Fragments!G2/.test(decodeURIComponent(path))) return { values: [] };
    return /:append/.test(path) ? { updates: { updatedRange: 'Results!A7:P7' } } : {};
  };
  const out = await syncSheet({ sb, sheets });
  assert.equal(out.wac, 1);
  assert.ok(calls.some(c => c.includes('WAC tiers x Pyr!E3:H3')), calls.join('\n'));
});

test('B/K third set: its own group, Next goes on from the second set into it, and never back to Easy (Ames 2026-12-14)', async () => {
  const { tables, sb } = fakeDb();
  const mk = (id, rank, difficulty, bk) => ({ fragment_id: id, rank, difficulty, cls: 'orphan', split_from: '', sheet_index: '', likely_soma: false,
    vol_ipl_um3: 100, vol_total_um3: 100, dist_um: 0, anchor: [1, 2, rank], stale: false, bk });
  tables.ew_lost_fragment_pool.push(mk('720575940500000411', 20001, 'bk2', false), mk('720575940500000421', 30001, 'bk3', false), mk('720575940500000431', 1, 'easy', false));
  const io = { sb, me: ME, isAdmin: false };
  const page = await fragmentsAction('fragments.pool', { difficulty: 'bk3' }, io);
  assert.deepEqual(page.rows.map(r => [r.id, r.bk, r.bkSet]), [['720575940500000421', true, 3]]);
  assert.deepEqual((await fragmentsAction('fragments.pool', { difficulty: 'bk2' }, io)).rows.map(r => r.id), ['720575940500000411']);
  tables.ew_lost_fragments.push({ fragment_id: '720575940500000411', user_id: 'u-3' });
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk2'] }, io)).row.id, '720575940500000421');
  tables.ew_lost_fragments.push({ fragment_id: '720575940500000421', user_id: 'u-3' });
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk'] }, io)).row, null);
  assert.equal(cleanAnswer({ ...ANSWER, group: 'bk3', bkStraight: 'yes' }).bk_straight, 'yes');
});

test('B/K holds lapse after 48 hours without a save, other holds after 14 days (Ames 2026-12-15)', async () => {
  require('./lost-fragments')._resetBkIds();
  const { tables, sb } = fakeDb();
  const mk = (id, rank, difficulty, bk) => ({ fragment_id: id, rank, difficulty, cls: 'orphan', split_from: '', sheet_index: '', likely_soma: false,
    vol_ipl_um3: 100, vol_total_um3: 100, dist_um: 0, anchor: [1, 2, rank], stale: false, bk });
  tables.ew_lost_fragment_pool.push(mk('720575940500000511', 20001, 'bk2', false), mk('720575940500000512', 20002, 'bk2', false),
    mk('720575940500000513', 10, 'hard', false), mk('720575940500000514', 1, 'bk', true));
  const ago = h => new Date(Date.now() - h * 36e5).toISOString();
  tables.ew_lost_fragment_claims.push(
    { fragment_id: '720575940500000511', user_id: 'u-7', kept: true, claimed_at: ago(50) },   // B/K, past 48 hours: open
    { fragment_id: '720575940500000512', user_id: 'u-7', kept: true, claimed_at: ago(30) },   // B/K, saved 30 hours ago: still held
    { fragment_id: '720575940500000513', user_id: 'u-7', kept: true, claimed_at: ago(50) },   // Hard, 50 hours: still held (14 days)
    { fragment_id: '720575940500000514', user_id: 'u-7', kept: true, claimed_at: ago(49) });  // first set B/K, past 48 hours: open
  const io = { sb, me: ME, isAdmin: false };
  const list = await fragmentsAction('fragments.list', {}, io);
  assert.deepEqual(list.held.sort(), ['720575940500000512', '720575940500000513']);
  assert.equal((await fragmentsAction('fragments.next', { difficulties: ['bk2'] }, io)).row.id, '720575940500000511');  // Play hands out the lapsed one
  assert.deepEqual((await fragmentsAction('fragments.claim', { fragmentId: '720575940500000512' }, io)), { claimed: false, reason: 'held' });
  assert.deepEqual((await fragmentsAction('fragments.claim', { fragmentId: '720575940500000513' }, io)), { claimed: false, reason: 'held' });
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: '720575940500000511' }, io)).claimed, true);
  const now = tables.ew_lost_fragment_claims.filter(c => c.fragment_id === '720575940500000511');
  assert.deepEqual(now.map(c => c.user_id), ['u-1']);  // the lapsed hold is gone, the new player has it
  // The holder's own list no longer counts the lapsed piece as kept.
  const theirs = await fragmentsAction('fragments.list', {}, { sb, me: { id: 'u-7', display_name: 'Seven' }, isAdmin: false });
  assert.deepEqual(theirs.myClaims.map(c => c.fragment_id).sort(), ['720575940500000512', '720575940500000513']);
});

// ── Rogue Nuclei (Ames 2026-12-18) ─────────────────────────────────────────
test('Rogue Nuclei: the three answers are checked, and only listed nuclei count', () => {
  const { ROGUE_IDS } = require('./lost-fragments');
  const list = require('./rogue-nuclei.json');
  assert.equal(list.length, 100);
  assert.equal(ROGUE_IDS.size, 97);  // the lab's three examples are not played
  assert.ok(!ROGUE_IDS.has('720575940562884691'));  // rank 1, the blob example
  const R = { ...ANSWER, group: 'rogue', fragmentId: '720575940567194554', rootId: '720575940567194554', pointIn: 'soma',
    rogueNucleus: 'real', rogueLook: 'normal' };
  const a = cleanAnswer(R);
  assert.deepEqual([a.rogue_nucleus, a.rogue_type, a.rogue_look, a.group_key], ['real', null, 'normal', 'rogue']);
  assert.equal(cleanAnswer({ ...R, rogueType: 'Bipolar', rogueLook: 'abnormal', rogueNucleus: 'none' }).rogue_type, 'Bipolar');
  assert.throws(() => cleanAnswer({ ...R, rogueType: 'Starburst' }), /from the list/);
  // Other (the sheet's Unknown) carries the player's own words; other types do not.
  assert.equal(cleanAnswer({ ...R, rogueType: 'Unknown', rogueTypeOther: ' Weird glia ' }).rogue_type_other, 'Weird glia');
  assert.equal(cleanAnswer({ ...R, rogueType: 'Bipolar', rogueTypeOther: 'x' }).rogue_type_other, null);
  assert.throws(() => cleanAnswer({ ...R, rogueNucleus: undefined }), /real nucleus/);
  assert.throws(() => cleanAnswer({ ...R, rogueLook: 'odd' }), /looks normal/);
  assert.throws(() => cleanAnswer({ ...R, fragmentId: '720575940562884691' }), /not on the Rogue Nuclei list/);
  assert.throws(() => cleanAnswer({ ...R, fragmentId: '720575940500000999' }), /not on the Rogue Nuclei list/);
  // Other groups carry no Rogue answers.
  assert.equal(cleanAnswer({ ...ANSWER, rogueNucleus: 'real', rogueLook: 'normal' }).rogue_nucleus, null);
  // A Lost Fragments sheet line says it too.
  assert.match(sheetRow({ ...a, rogue_type: 'Bipolar', note: '', pt: [1, 2, 3] }, 'P')[15], /Rogue Nuclei: Real nucleus, Bipolar, Normal\./);
});

test('Rogue Nuclei: a Complete fills H to K, N, O, R and S of its row in the lab sheet, nothing else', async () => {
  const { tables, sb } = fakeDb();
  tables.ew_lost_fragments.push({ id: 1, fragment_id: '720575940567194554', group_key: 'rogue', root_id: '720575940567194999', player_name: 'Kim',
    rogue_nucleus: 'none', rogue_type: 'Unknown', rogue_type_other: 'Weird glia', rogue_look: 'abnormal', note: 'looks eaten',
    pieces: [{ root: '720575940567190001', pt: [4, 5, 6], type: 'Bipolar' }], sheet_dirty: true,
    updated_at: '2026-12-18T15:00:00Z', submitted_at: '2026-12-18T15:00:00Z', pt: [1, 2, 3], fixed: true, ends: true, point_in: 'soma' });
  const calls = [];
  const sheets = async (path, init = {}) => {
    calls.push([decodeURIComponent(path), init.method || 'GET', init.body ? JSON.parse(init.body) : null]);
    if (/Sheet1!E1:E400/.test(decodeURIComponent(path))) return { values: [[''], ['Nucleus ID'], ['720575940562884691'], ['720575940558821373'], ['720575940541360179'], ["'720575940567194554"]] };
    return { updates: { updatedRange: 'Results!A9:P9' } };
  };
  const out = await syncSheet({ sb, sheets });
  assert.equal(out.written, 1);
  const batch = calls.find(c => /values:batchUpdate/.test(c[0]));
  assert.ok(batch, 'the nuclei sheet was written');
  assert.ok(batch[0].startsWith('1D8Wnaaq4ZEwDMy72LUMTFSOMfnRBi7dDTqBkKpRZ-1w/'));
  assert.deepEqual(batch[2].data.map(d => d.range), ['Sheet1!H6:K6', 'Sheet1!N6:O6', 'Sheet1!Q6:S6']);
  assert.deepEqual(batch[2].data[0].values[0], ['No nucleus', 'Unknown', 'Not normal', 'Kim']);   // the sheet's own word
  assert.deepEqual(batch[2].data[1].values[0], ['Complete', '2026-12-18']);
  assert.equal(batch[2].data[2].values[0][0], '');   // no nucleus: Q stays empty
  assert.equal(batch[2].data[2].values[0][1], "'720575940567194999");
  assert.match(batch[2].data[2].values[0][2], /^Type: Weird glia\. looks eaten Also split into 1 more finished cell: 720575940567190001 \(Bipolar\)/);
  assert.equal(tables.ew_lost_fragments[0].sheet_dirty, false);
});

test('Rogue Nuclei: when the nuclei sheet refuses, the answer waits for the next run', async () => {
  const { tables, sb } = fakeDb();
  tables.ew_lost_fragments.push({ id: 1, fragment_id: '720575940567194554', group_key: 'rogue', root_id: null, player_name: 'Kim',
    rogue_nucleus: 'real', rogue_type: null, rogue_look: 'normal', note: '', sheet_dirty: true,
    updated_at: '2026-12-18T15:00:00Z', submitted_at: '2026-12-18T15:00:00Z', pt: [1, 2, 3], fixed: true, ends: true, point_in: 'soma' });
  const sheets = async (path) => { if (/1D8Wnaaq/.test(path)) throw new Error('403 not shared'); return { updates: { updatedRange: 'Results!A9:P9' } }; };
  const out = await syncSheet({ sb, sheets });
  assert.deepEqual([out.written, out.failed], [0, 1]);
  assert.equal(tables.ew_lost_fragments[0].sheet_dirty, true);
});

test('Rogue Nuclei: the draft keeps the three answers', () => {
  const { cleanProgress } = require('./lost-fragments');
  const d = cleanProgress({ draft: { note: '', rogueNucleus: 'none', rogueType: 'Glia', rogueLook: 'abnormal' } }).draft;
  assert.deepEqual([d.rogueNucleus, d.rogueType, d.rogueLook], ['none', 'Glia', 'abnormal']);
  const bad = cleanProgress({ draft: { note: '', rogueNucleus: 'maybe', rogueType: 'Starburst', rogueLook: 'odd' } }).draft;
  assert.deepEqual([bad.rogueNucleus, bad.rogueType, bad.rogueLook], [undefined, undefined, undefined]);
});

// ── Glia Quest (Ames 2026-12-18) ──────────────────────────────────────────
const GLIA1 = '720575940564969697';   // Final Rank 1, sheet row 3
test('Glia Quest: the list is the lab\'s 1,833 segments, each on its sheet row', () => {
  const { GLIA_DEC_ROW } = require('./lost-fragments');
  assert.equal(GLIA_DEC_ROW.size, 1833);
  assert.equal(GLIA_DEC_ROW.get(GLIA1), 3);
  assert.equal(GLIA_DEC_ROW.get('720575940570607135'), 4);
});

test('Glia Quest Stage 1: yes or no is enough; trunks and the type are extra', async () => {
  const { tables, sb } = fakeDb();
  const io = { sb, me: ME, isAdmin: false };
  const go = a => fragmentsAction('fragments.sortGlia', { fragmentId: GLIA1, rootId: GLIA1, pt: [37329, 40669, 1674], ...a }, io);
  await assert.rejects(go({}), /yes or no/);
  await assert.rejects(go({ sort: 'one' }), /yes or no/);
  await assert.rejects(go({ sort: 'no', type: 'Starburst' }), /from the list/);
  await assert.rejects(go({ sort: 'yes', trunks: [[1, 2]] }), /not a place/);
  await assert.rejects(fragmentsAction('fragments.sortGlia', { fragmentId: '720575940500000999', sort: 'no', pt: [1, 2, 3] }, io), /not on the Glia Quest list/);
  assert.equal(tables.ew_lost_fragments.length, 0);
  // Several: every trunk kept, and a Quest in the Glia Quest's first stage.
  const r = await go({ sort: 'yes', trunks: [[10, 20, 30], [11.4, 21, 31], [12, 22, 32]], note: ' big one ' });
  assert.deepEqual([r.saved, r.first, r.quest], [true, true, true]);
  const row = tables.ew_lost_fragments[0];
  assert.deepEqual([row.group_key, row.kind, row.glia_fused, row.glia_count, row.point_in, row.sheet_dirty, row.note], ['gliadec', 'glia', 'several', 3, 'glia', true, 'big one']);
  assert.deepEqual(row.glia_trunks, [[10, 20, 30], [11, 21, 31], [12, 22, 32]]);
  assert.deepEqual(row.pt, [10, 20, 30]);
  assert.equal(tables.muller_glia_cells.length, 1);
  assert.equal(tables.muller_glia_cells[0].guess, 'Glia Quest: several cells fused');
  assert.equal(tables.muller_glia_answers[0].answer, 'yes');
  // Changed to not a glia: the same row, its type, no trunks; no new Quest.
  const r2 = await go({ sort: 'no', type: 'Unknown', typeOther: ' a pericyte ' });
  assert.deepEqual([r2.first, r2.quest], [false, true]);
  assert.deepEqual(tables.muller_glia_answers.map(a => a.answer), ['no'], 'a No is a Quest too, and the Yes it replaces is not kept beside it');
  assert.equal(tables.ew_lost_fragments.length, 1);
  const n = tables.ew_lost_fragments[0];
  assert.deepEqual([n.kind, n.glia_fused, n.glia_trunks, n.glia_type, n.glia_type_other, n.point_in], ['not_glia', null, null, 'Unknown', 'a pericyte', 'soma']);
  assert.deepEqual(n.pt, [37329, 40669, 1674]);
  // Just yes, and just no: nothing else needed. The lab's own point is kept.
  await go({ sort: 'yes' });
  const y = tables.ew_lost_fragments[0];
  assert.deepEqual([y.kind, y.glia_fused, y.glia_count, y.glia_trunk, y.glia_trunks, y.pt], ['glia', null, null, false, null, [37329, 40669, 1674]]);
  assert.deepEqual(gliaDecCells({ ...y, player_name: 'Kim' }).hk, ['', '', 'Glia', 'Kim']);
  // One, or several fused, in one press; anything else is not kept.
  await go({ sort: 'yes', fused: 'several' });
  assert.deepEqual([tables.ew_lost_fragments[0].glia_fused, tables.ew_lost_fragments[0].glia_trunks], ['several', null]);
  await go({ sort: 'yes', fused: 'one' });
  assert.equal(tables.ew_lost_fragments[0].glia_fused, 'one');
  assert.equal(gliaDecCells({ ...tables.ew_lost_fragments[0], player_name: 'Kim' }).hk[2], 'One glia');
  await go({ sort: 'yes', fused: 'one', trunks: [[1, 2, 3], [4, 5, 6]] });
  assert.equal(tables.ew_lost_fragments[0].glia_fused, 'several', 'two trunks are two glia');
  await go({ sort: 'yes', fused: 'lots' });
  assert.equal(tables.ew_lost_fragments[0].glia_fused, null);
  await go({ sort: 'no', fused: 'several' });
  assert.equal(tables.ew_lost_fragments[0].glia_fused, null);
  await go({ sort: 'no' });
  assert.deepEqual([tables.ew_lost_fragments[0].kind, tables.ew_lost_fragments[0].glia_type], ['not_glia', null]);
});

test('Glia Quest: the sheet row gets H to K, N, O, R and S, and only if column F still holds the segment', async () => {
  const { tables, sb } = fakeDb();
  const base = { group_key: 'gliadec', player_name: 'Kim', sheet_dirty: true, updated_at: '2026-12-18T15:00:00Z', submitted_at: '2026-12-18T15:00:00Z', fixed: false, ends: false };
  tables.ew_lost_fragments.push({ id: 1, fragment_id: GLIA1, root_id: '720575940564969000', kind: 'glia', glia_fused: 'several', glia_count: 2,
    glia_trunks: [[1, 2, 3], [4, 5, 6]], note: 'two columns', pt: [1, 2, 3], point_in: 'glia', ...base });
  tables.ew_lost_fragments.push({ id: 2, fragment_id: '720575940570607135', root_id: null, kind: 'not_glia', glia_type: 'Bipolar', note: '', pt: [7, 8, 9], point_in: 'soma', ...base });
  const calls = [];
  const sheets = async (path, init = {}) => {
    calls.push([decodeURIComponent(path), init.method || 'GET', init.body ? JSON.parse(init.body) : null]);
    if (/Sheet1!F1:F2000/.test(decodeURIComponent(path))) return { values: [[''], ['Segment ID'], [GLIA1], ['720575940570607135']] };
    if (path.startsWith('17R-G3I4Zl1YvMcmhD_G1jZ2rPjqiVOjp1-8dnOh96Y4/')) return {};
    throw new Error('the Lost Fragments Results sheet is not written for Glia Quest');
  };
  const out = await syncSheet({ sb, sheets });
  assert.deepEqual([out.written, out.failed], [2, 0]);
  const batches = calls.filter(c => /values:batchUpdate/.test(c[0]));
  assert.equal(batches.length, 2);
  assert.ok(batches.every(b => b[0].startsWith('17R-G3I4Zl1YvMcmhD_G1jZ2rPjqiVOjp1-8dnOh96Y4/')));
  const [g, ng] = batches.map(b => b[2].data);
  assert.deepEqual(g.map(d => d.range), ['Sheet1!H3:K3', 'Sheet1!N3:O3', 'Sheet1!R3:S3']);
  assert.deepEqual(g[0].values[0], ['2', '', 'Several glia merged', 'Kim']);
  assert.deepEqual(g[1].values[0], ['Complete', '2026-12-18']);
  assert.deepEqual(g[2].values[0], ["'720575940564969000", 'Trunk points: (1, 2, 3); (4, 5, 6). two columns']);
  assert.deepEqual(ng.map(d => d.range), ['Sheet1!H4:K4', 'Sheet1!N4:O4', 'Sheet1!R4:S4']);
  assert.deepEqual(ng[0].values[0], ['0', 'Bipolar', 'Not a glia', 'Kim']);
  assert.deepEqual(ng[1].values[0], ['Wrong Type', '2026-12-18']);
  assert.deepEqual(tables.ew_lost_fragments.map(r => r.sheet_dirty), [false, false]);
  // A row that no longer holds the segment is never written over: the answer waits.
  const t2 = fakeDb();
  t2.tables.ew_lost_fragments.push({ ...tables.ew_lost_fragments[0], sheet_dirty: true });
  const sheets2 = async (path) => /F1:F2000/.test(decodeURIComponent(path)) ? { values: [[''], [''], ['720575940500000001']] } : assert.fail('wrote a moved row');
  const out2 = await syncSheet({ sb: t2.sb, sheets: sheets2 });
  assert.deepEqual([out2.written, out2.failed], [0, 1]);
  assert.equal(t2.tables.ew_lost_fragments[0].sheet_dirty, true);
});

test('B/K pieces past the first 1,000 still lapse after 48 hours (report 787)', async () => {
  require('./lost-fragments')._resetBkIds();
  const { tables, sb } = fakeDb();
  const mk = (n) => ({ fragment_id: String(720575940600000000n + BigInt(n)), rank: 30000 + n, difficulty: 'bk3', cls: 'orphan', split_from: '', sheet_index: '', likely_soma: false,
    vol_ipl_um3: 100, vol_total_um3: 100, dist_um: 0, anchor: [1, 2, n], stale: false, bk: false });
  for (let n = 0; n < 1300; n++) tables.ew_lost_fragment_pool.push(mk(n));
  const last = mk(1299).fragment_id;
  tables.ew_lost_fragment_claims.push({ fragment_id: last, user_id: 'u-7', kept: true, claimed_at: new Date(Date.now() - 50 * 36e5).toISOString() });
  const io = { sb, me: ME, isAdmin: false };
  assert.equal((await fragmentsAction('fragments.claim', { fragmentId: last }, io)).claimed, true);  // was refused as held: Next offered it again and again
});

test('Glia Quest recheck: one or fused, for the glia tagged Yes before that was asked', async () => {
  const { tables, sb } = fakeDb();
  const as = id => ({ sb, me: { id, display_name: id }, isAdmin: false });
  const G2 = '720575940570607135';
  const sort = (who, fragmentId, a) => fragmentsAction('fragments.sortGlia', { fragmentId, rootId: fragmentId, pt: [1, 2, 3], sort: 'yes', ...a }, as(who));
  await sort('u1', GLIA1, {}); await sort('u1', G2, { fused: 'one' });
  tables.ew_lost_fragments.forEach(r => { r.sheet_dirty = false; });
  const list = who => fragmentsAction('fragments.gliaRecheck', {}, as(who));
  const say = (who, fragmentId, fused) => fragmentsAction('fragments.gliaFused', { fragmentId, fused }, as(who));
  assert.deepEqual(await list('u2'), { open: [[GLIA1, GLIA1]], done: 0 });
  await assert.rejects(say('u2', GLIA1, 'maybe'), /One glia, or fused/);
  await assert.rejects(say('u2', '720575940500000999', 'one'), /not on the Glia Quest list/);
  assert.deepEqual(await say('u2', GLIA1, 'several'), { saved: true, already: false, quest: true });
  const row = tables.ew_lost_fragments.find(r => r.fragment_id === GLIA1);
  assert.deepEqual([row.user_id, row.glia_fused, row.glia_fused_by, row.sheet_dirty], ['u1', 'several', 'u2', true], 'the Stage 1 row keeps its player, and the sheet is written again');
  assert.deepEqual(tables.muller_glia_answers.filter(a => a.user_id === 'u2').map(a => a.answer), ['yes'], 'a Quest for the player who rechecked it');
  assert.deepEqual(await list('u2'), { open: [], done: 1 });
  // Someone else got there first, or it was said in Stage 1: nothing changes.
  assert.equal((await say('u3', GLIA1, 'one')).already, true);
  assert.equal((await say('u3', G2, 'several')).already, true);
  assert.equal((await say('u3', GLIA1, null)).already, true);
  assert.equal(row.glia_fused === 'several' && tables.ew_lost_fragments.find(r => r.fragment_id === G2).glia_fused === 'one', true);
  // The player's own answer can be changed, or taken back.
  await say('u2', GLIA1, 'one');
  assert.equal(tables.ew_lost_fragments.find(r => r.fragment_id === GLIA1).glia_fused, 'one');
  await say('u2', GLIA1, null);
  assert.deepEqual((await list('u1')).open, [[GLIA1, GLIA1]]);
  assert.equal(tables.muller_glia_answers.filter(a => a.user_id === 'u2').length, 1, 'never a second Quest for the same glia');
});
