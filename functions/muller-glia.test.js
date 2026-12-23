'use strict';
// The Muller Glia Quest rules (functions/muller-glia.js). node --test muller-glia.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {gliaAction, memDb, readUint64, UNLOCK_AFTER} = require('./muller-glia');

const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SEG_A = '720575940548399816', SEG_B = '720575940500000001';
function world() {
  const cells = [];
  for (let i = 0; i < 14; i++) cells.push({sheet_index: `F${i}`, segment_id: `7205759405${String(i).padStart(8, '0')}`, soma_coords: `${i},1,1`, guess: 'Muller', stage: 1});
  cells.push({sheet_index: 'F560', segment_id: SEG_A, soma_coords: '40856,35011,2024', stage: 2, pair_segment: SEG_A});
  cells.push({sheet_index: 'E758', segment_id: SEG_A, soma_coords: '39650,34032,421', stage: 2, pair_segment: SEG_A});
  cells.push({sheet_index: 'G1', segment_id: SEG_B, soma_coords: '1,2,3', stage: 2, pair_segment: SEG_B});
  cells.push({sheet_index: 'G2', segment_id: SEG_B, soma_coords: '4,5,6', stage: 2, pair_segment: SEG_B});
  cells.push({sheet_index: 'G3', segment_id: SEG_B, soma_coords: '7,8,9', stage: 2, pair_segment: SEG_B});
  const db = memDb({cells});
  let roots = {};
  const somaRoots = async somas => somas.map(s => roots[s] ?? null);
  const call = (who, action, args = {}, isAdmin = false) => gliaAction(action, args, {db, me: {id: U(who)}, isAdmin, somaRoots});
  return {db, call, setRoots: r => { roots = r; }};
}

test('no profile, no quest', async () => {
  const {db} = world();
  await assert.rejects(gliaAction('glia.status', {}, {db, me: null}), /No Pyr profile/);
  await assert.rejects(gliaAction('glia.status', {}, {db, me: {id: 'x'}}), /No Pyr profile/);
});

test('Stage 1: answers, one per player per cell, change and undo', async () => {
  const {call} = world();
  const {cells} = await call(1, 'glia.next', {n: 3});
  assert.equal(cells.length, 3);
  await assert.rejects(call(1, 'glia.answer', {cellId: cells[0].id, answer: 'maybe'}), /yes, no or not sure/);
  await assert.rejects(call(1, 'glia.answer', {cellId: 999, answer: 'yes'}), /not in the quest/);
  let r = await call(1, 'glia.answer', {cellId: cells[0].id, answer: 'yes'});
  assert.equal(r.answered, 1); assert.equal(r.cell.yes, 1);
  r = await call(1, 'glia.answer', {cellId: cells[0].id, answer: 'no'});
  assert.equal(r.answered, 1); assert.equal(r.cell.yes, 0); assert.equal(r.cell.no, 1);
  assert.ok(!(await call(1, 'glia.next', {n: 20})).cells.some(c => c.id === cells[0].id), 'an answered cell is not offered again');
  assert.equal((await call(1, 'glia.undo', {cellId: cells[0].id})).answered, 0);
  const mine = await call(1, 'glia.mine');
  assert.equal(mine.answers.length, 0);
});

test('verdicts: 3 yes confirms, 2 no flags; then the cell leaves the queue', async () => {
  const {call} = world();
  const id = (await call(1, 'glia.next', {n: 1})).cells[0].id;
  for (const p of [1, 2]) await call(p, 'glia.answer', {cellId: id, answer: 'yes'});
  // the next player is offered the cell closest to a verdict first
  assert.equal((await call(3, 'glia.next', {n: 1})).cells[0].id, id);
  assert.equal((await call(3, 'glia.answer', {cellId: id, answer: 'yes'})).cell.verdict, 'confirmed');
  assert.ok(!(await call(4, 'glia.next', {n: 20})).cells.some(c => c.id === id));
  await assert.rejects(call(4, 'glia.answer', {cellId: id, answer: 'no'}), /already has its answer/);
  // an earlier answerer may still change theirs
  await call(1, 'glia.answer', {cellId: id, answer: 'unsure'});
  const id2 = (await call(5, 'glia.next', {n: 1})).cells[0].id;
  await call(5, 'glia.answer', {cellId: id2, answer: 'no'});
  assert.equal((await call(6, 'glia.answer', {cellId: id2, answer: 'no'})).cell.verdict, 'flagged');
  const st = await call(1, 'glia.status');
  assert.equal(st.flagged, 1);
});

test('Stage 2 is open to everyone (Ames 2026-12-20)', async () => {
  const {call} = world();
  assert.equal(UNLOCK_AFTER, 0);
  assert.equal((await call(1, 'glia.status')).unlocked, true);
  const {pairs} = await call(1, 'glia.pairs');
  assert.deepEqual(pairs.map(p => p.glia.length), [2, 3], 'pairs first, then bigger groups');
});

test('Stage 2 has every glia nobody has called one or fused; the fused ones come first', async () => {
  const [A, B, C, D] = ['1', '2', '3', '4'].map(n => '72057594051111111' + n);
  const f = (root_id, glia_fused) => ({root_id, glia_fused, pt: [5, 5, 5], glia_trunks: null, submitted_at: '2026-12-20T17:00:00Z', updated_at: '2026-12-20T17:00:00Z'});
  // B was called one; C one by a player and several by another: that one still needs a look.
  const db = memDb({cells: [{sheet_index: 'x', stage: 1, segment_id: A}], fused: [f(A, null), f(B, 'one'), f(B, null), f(C, 'one'), f(C, 'several'), f(D, 'several')]});
  const call = (who, action, args = {}) => gliaAction(action, args, {db, me: {id: U(who)}, somaRoots: async p => p.map(() => A)});
  assert.deepEqual((await call(1, 'glia.pairs')).pairs.map(p => [p.segmentId, p.sure]), [[C, true], [D, true], [A, false]]);
  await assert.rejects(call(1, 'glia.single', {pairSegment: B}), /not in the quest/);
  assert.deepEqual(await call(1, 'glia.single', {pairSegment: A}), {saved: true, quest: false});   // one glia is a completed cell now, not a Quest (Ames 2026-12-20)
  assert.equal(db._state.fused[0].glia_fused, 'one', 'and the lab hears it');
  assert.equal(db._state.answers.length, 0, 'no Quest: it is a completed cell');
  assert.equal((await call(1, 'glia.status')).oneAll, 1);
  assert.deepEqual((await call(1, 'glia.pairs')).pairs.map(p => p.segmentId), [C, D]);
});

test('Stage 2 check: split only when every soma has its own root; recorded once', async () => {
  const {call, setRoots, db} = world();
  await assert.rejects(call(9, 'glia.check', {pairSegment: 'abc'}, true), /Which segment/);
  await assert.rejects(call(9, 'glia.check', {pairSegment: '720575940599999999'}, true), /not in the quest/);
  setRoots({'40856,35011,2024': SEG_A, '39650,34032,421': SEG_A});
  assert.equal((await call(9, 'glia.check', {pairSegment: SEG_A}, true)).split, false);
  setRoots({'40856,35011,2024': '1'});
  assert.equal((await call(9, 'glia.check', {pairSegment: SEG_A}, true)).unreadable, true);
  setRoots({'40856,35011,2024': '1', '39650,34032,421': '2'});
  const r = await call(9, 'glia.check', {pairSegment: SEG_A}, true);
  assert.equal(r.split, true); assert.deepEqual(r.roots, ['1', '2']);
  assert.equal((await call(8, 'glia.check', {pairSegment: SEG_A}, true)).already, true);
  assert.equal(db._state.splits.length, 1);
  assert.equal(db._state.splits[0].user_id, U(9), 'credit goes to the first to split it');
  assert.deepEqual((await call(9, 'glia.pairs', {}, true)).pairs.map(p => p.segmentId), [SEG_B]);
  // three glia: two apart and one still joined is not done
  setRoots({'1,2,3': '5', '4,5,6': '6', '7,8,9': '6'});
  assert.equal((await call(9, 'glia.check', {pairSegment: SEG_B}, true)).split, false);
});

test('compressed_segmentation reader: one 8x8x8 block, 2 values at 1 bit', () => {
  // channel offset 1; block header at 1: value table at 1+2+? ; built by hand
  const chunk = [8, 8, 8], block = [8, 8, 8];
  const n = 512, bits = 1, words = n * bits / 32; // 16 words of encoded values
  const data = new Uint32Array(1 + 2 + words + 4);
  data[0] = 1;                                     // channel 0 starts at word 1
  const tableOffset = 2 + words;                   // relative to base
  data[1] = (bits << 24) | tableOffset;            // header word 0: bits, table offset
  data[2] = 2;                                     // header word 1: encoded values offset
  const idx = (x, y, z) => x + 8 * (y + 8 * z);
  const set = i => { data[1 + 2 + (i >> 5)] |= 1 << (i & 31); };
  set(idx(3, 4, 5));
  data[1 + tableOffset] = 7; data[1 + tableOffset + 1] = 0;          // value 0 = 7
  data[1 + tableOffset + 2] = 0x89abcdef; data[1 + tableOffset + 3] = 0xa000000; // value 1
  assert.equal(readUint64(data, 1, chunk, block, [0, 0, 0]), '7');
  assert.equal(readUint64(data, 1, chunk, block, [3, 4, 5]), ((0xa000000n << 32n) | 0x89abcdefn).toString());
});

test('the training pair is held out of Stage 2', async () => {
  const {TRAINING_PAIR} = require('./muller-glia');
  const cells = [
    {sheet_index: 'T1', segment_id: TRAINING_PAIR, soma_coords: '1,1,1', stage: 2, pair_segment: TRAINING_PAIR},
    {sheet_index: 'T2', segment_id: TRAINING_PAIR, soma_coords: '2,2,2', stage: 2, pair_segment: TRAINING_PAIR},
  ];
  const db = memDb({cells});
  const ctx = {db, me: {id: U(1)}, isAdmin: true, somaRoots: async s => s.map((_, i) => String(i + 1))};
  assert.equal((await gliaAction('glia.pairs', {}, ctx)).pairs.length, 0);
  await assert.rejects(gliaAction('glia.check', {pairSegment: TRAINING_PAIR}, ctx), /training pair/);
  assert.equal(db._state.splits.length, 0);
});

test('Stage 2 takes the glia players called fused: their own points, held by one player at a time', async () => {
  const {HOLD_HOURS} = require('./muller-glia');
  const F1 = '720575940511111111', F2 = '720575940522222222';
  const at = '2026-12-20T17:00:00Z';
  const db = memDb({fused: [
    {root_id: F1, pt: [5, 5, 5], glia_trunks: null, submitted_at: at, updated_at: at},
    {root_id: F2, pt: [9, 9, 9], glia_trunks: [[1, 1, 1], [2, 2, 2]], submitted_at: at, updated_at: at},
  ]});
  let now = {}, before = {}; const asked = [];
  const somaRoots = async (places, since) => { asked.push(since); return places.map(p => (since ? before : now)[p] ?? null); };
  const call = (who, action, args = {}) => gliaAction(action, args, {db, me: {id: U(who)}, isAdmin: true, somaRoots});
  const {pairs} = await call(1, 'glia.pairs');
  assert.deepEqual(pairs.map(p => [p.segmentId, p.from, p.glia.length]), [[F1, 'quest', 0], [F2, 'quest', 2]]);
  // Opening holds it: the next player is not offered it, and cannot open it.
  now = {'5,5,5': F1};
  assert.deepEqual(await call(1, 'glia.open', {pairSegment: F1}), {done: false, roots: [F1]});
  const two = await call(2, 'glia.pairs');
  assert.deepEqual([two.pairs.map(p => p.segmentId), two.heldByOthers], [[F2], 1]);
  await assert.rejects(call(2, 'glia.open', {pairSegment: F1}), e => e.status === 409);
  await assert.rejects(call(2, 'glia.single', {pairSegment: F1}), e => e.status === 409);
  assert.equal((await call(1, 'glia.pairs')).pairs[0].mine, true, 'a player comes back to their own');
  // Two points at least, and each one was in this segment when it was called fused.
  await assert.rejects(call(1, 'glia.check', {pairSegment: F1, points: [[6, 6, 6]]}), /two or more/);
  before = {'5,5,5': F1, '6,6,6': F1, '7,7,7': 'elsewhere'};
  await assert.rejects(call(1, 'glia.check', {pairSegment: F1, points: [[6, 6, 6], [7, 7, 7]]}), /Point 2 was not part/);
  assert.ok(asked.includes(at), 'read as it was when it was called fused');
  before['7,7,7'] = F1;
  now = {'6,6,6': 'x', '7,7,7': 'x'};
  assert.equal((await call(1, 'glia.check', {pairSegment: F1, points: [[6, 6, 6], [7, 7, 7]]})).split, false);
  now = {'6,6,6': 'x', '7,7,7': 'y'};
  const r = await call(1, 'glia.check', {pairSegment: F1, points: [[6, 6, 6], [7, 7, 7]]});
  assert.deepEqual([r.split, r.roots], [true, ['x', 'y']]);
  assert.deepEqual(db._state.splits[0].points, ['6,6,6', '7,7,7']);
  assert.equal(db._state.holds.length, 0);
  assert.equal((await call(1, 'glia.status')).split, 1);
  // A hold lapses.
  now = {'1,1,1': 'z', '2,2,2': 'z'};
  await call(1, 'glia.open', {pairSegment: F2});
  await assert.rejects(call(2, 'glia.open', {pairSegment: F2}), e => e.status === 409);
  db._state.holds[0].held_at = new Date(Date.now() - (HOLD_HOURS + 1) * 36e5).toISOString();
  assert.equal((await call(2, 'glia.open', {pairSegment: F2})).done, false);
  await call(2, 'glia.release', {pairSegment: F2});
  // Already apart when opened: off the list, and nobody's split.
  now = {'1,1,1': 'p', '2,2,2': 'q'};
  assert.equal((await call(2, 'glia.open', {pairSegment: F2})).done, true);
  assert.equal((await call(2, 'glia.status')).split, 0);
  assert.equal((await call(2, 'glia.pairs')).pairs.length, 0);
});

test('Stage 2: one glia after all leaves the list and is not a split; the lab\'s own groups cannot', async () => {
  const F1 = '720575940511111111';
  const {db, call} = world();
  db._state.fused.push({root_id: F1, pt: [5, 5, 5], submitted_at: '2026-12-20T17:00:00Z'});
  await assert.rejects(call(9, 'glia.single', {pairSegment: SEG_A}, true), /more than one glia/);
  assert.equal((await call(9, 'glia.single', {pairSegment: F1}, true)).saved, true);
  assert.ok(!(await call(9, 'glia.pairs', {}, true)).pairs.some(p => p.segmentId === F1));
  assert.deepEqual([(await call(9, 'glia.status', {}, true)).split, (await call(9, 'glia.status', {}, true)).splitAll], [0, 0]);
});
