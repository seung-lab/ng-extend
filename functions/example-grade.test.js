'use strict';
// The example grader (example-grade.js) against a fake chunkedgraph and database.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('./example-grade');

// Supervoxels 1-9 belong to true cell A, 11-19 to true cell B.
const TRUE = sv => (Number(sv) < 10 ? 'A' : 'B');

test('big ids keep every digit', () => {
  const d = G.parseBig('{"7018": {"removed_edges": [[74380793455526115, 74380793455539602]], "roots": [648518346351325804]}}');
  assert.deepEqual(d['7018'].removed_edges[0], ['74380793455526115', '74380793455539602']);
  assert.equal(d['7018'].roots[0], '648518346351325804');
});

test('merge: right inside one cell, wrong across two', () => {
  const t = new Map([['1', 'A'], ['2', 'A'], ['11', 'B']]);
  assert.equal(G.verdictOf('merge', {edges: [['1', '2']], sources: [], sinks: []}, t).verdict, 'right');
  assert.equal(G.verdictOf('merge', {edges: [['1', '11']], sources: [], sinks: []}, t).verdict, 'wrong');
});

test('cut: right, close, wrong by where the line ran; sides by most of their points', () => {
  const t = new Map(['1', '2', '3', '11', '12', '13'].map(s => [s, TRUE(s)]));
  const all = [['1', '11'], ['2', '12'], ['3', '13'], ['1', '12'], ['2', '11']];
  assert.equal(G.verdictOf('cut', {edges: all, sources: ['1'], sinks: ['11']}, t).verdict, 'right');
  const close = G.verdictOf('cut', {edges: [['1', '11'], ['2', '12'], ['1', '2']], sources: ['1'], sinks: ['11']}, t);
  assert.equal(close.verdict, 'close');
  assert.equal(close.crossing, 67);
  assert.equal(G.verdictOf('cut', {edges: [['1', '2'], ['2', '3']], sources: ['1'], sinks: ['3']}, t).verdict, 'wrong');
  // A stray red point on the blue cell does not undo the cut.
  assert.equal(G.verdictOf('cut', {edges: all, sources: ['1', '2', '11'], sinks: ['12', '13']}, t).verdict, 'right');
});

test('cut by piece: what was taken off the cell by mistake, as a share of the piece', () => {
  const piece = (size, entries) => ({size, counts: new Map(entries), n: entries.reduce((s, [, c]) => s + c, 0)});
  const cell = piece(700000, [['A', 3000]]);
  assert.equal(G.cutByPiece(cell, piece(500, [['B', 98], ['A', 2]])).verdict, 'right');
  assert.equal(G.cutByPiece(cell, piece(500, [['B', 90], ['A', 10]])).verdict, 'close');
  // A small piece beside a whole cell: 40% of it is the cell's own (this read 0% and right).
  const bad = G.cutByPiece(cell, piece(500, [['B', 60], ['A', 40]]));
  assert.equal(bad.verdict, 'wrong'); assert.equal(bad.misplaced, 40);
  // A branch of the cell, under 5% of it, is wrong (it read close). Order does not matter.
  assert.equal(G.cutByPiece(piece(20000, [['A', 100]]), cell).verdict, 'wrong');
  assert.equal(G.cutByPiece(cell, piece(49, [['A', 49]])).verdict, 'close');
  // Most of the other cell still on it: close; under half or unknown: right.
  assert.equal(G.cutByPiece(cell, piece(500, [['B', 100]]), 5000).verdict, 'close');
  assert.equal(G.cutByPiece(cell, piece(500, [['B', 100]]), 400).verdict, 'right');
  // Several other cells cut off together is still a clean cut.
  assert.equal(G.cutByPiece(cell, piece(500, [['B', 40], ['C', 35], ['D', 22], ['A', 3]])).verdict, 'right');
  assert.equal(G.cutByPiece(piece(10, []), cell).verdict, null);
});

test('score: right 1, close a half, ungraded left out', () => {
  assert.equal(G.scoreOf([{verdict: 'right'}, {verdict: 'close'}, {verdict: 'wrong'}, {verdict: null}]), 50);
  assert.equal(G.scoreOf([{verdict: null}]), null);
});

test('each example takes the first nearby edit of its kind after it was saved', () => {
  const items = [
    {kind: 'cut', slot: 1, saved_at: '2026-11-25T20:56:00Z', points: {red: [{position: [100, 100, 10]}], blue: [{position: [110, 100, 10]}]}},
    {kind: 'merge', slot: 1, saved_at: '2026-11-25T20:56:00Z', points: {merge: [{position: [100, 100, 10]}, {position: [105, 100, 10]}]}},
  ];
  const ops = [
    {id: 'early', kind: 'split', at: '2026-11-25T20:50:00Z', source_coords: [[100, 100, 10]]},
    {id: 'first', kind: 'split', at: '2026-11-25T20:59:00Z', source_coords: [[150, 100, 10]]},
    {id: 'later', kind: 'split', at: '2026-11-25T21:20:00Z', source_coords: [[100, 100, 10]]},
    {id: 'far', kind: 'merge', at: '2026-11-25T20:57:00Z', source_coords: [[9000, 100, 10]]},
    {id: 'm', kind: 'merge', at: '2026-11-25T20:58:00Z', source_coords: [[101, 100, 10]]},
  ];
  const m = G.matchOps(items, ops);
  assert.equal(m.get('cut:1').id, 'first');
  assert.equal(m.get('merge:1').id, 'm');
});

test('gradeRequest: admins only, grades from the edits, falls back to points', async () => {
  const items = [
    {kind: 'cut', slot: 1, dataset: 'pinky_nf_v2', saved_at: '2026-11-25T20:22:00Z', points: {red: [{position: [100, 100, 10], segmentId: '1'}], blue: [{position: [101, 100, 10], segmentId: '11'}]}},
    {kind: 'merge', slot: 1, dataset: 'pinky_nf_v2', saved_at: '2026-11-25T20:30:00Z', points: {merge: [{position: [500, 500, 10], segmentId: '2'}, {position: [501, 500, 10], segmentId: '12'}]}},
    {kind: 'merge', slot: 2, dataset: 'pinky_nf_v2', saved_at: '2026-11-25T20:40:00Z', points: {merge: [{position: [900, 900, 10], segmentId: '648518346354434296'}, {position: [901, 900, 10], segmentId: '648518346351288432'}]}},
  ];
  const details = '{"7018": {"operation_status": 0, "timestamp": "2026-11-25 20:23:00+00:00", "removed_edges": [[1, 11], [2, 12]], "source_ids": [1], "sink_ids": [11], "source_coords": [[100, 100, 10]], "sink_coords": [[101, 100, 10]], "roots": [648518346300000900, 648518346300000901]}}';
  let leavesRead = 0;
  const io = {
    caveToken: 't',
    sb: async p => p.startsWith('access_requests') ? [{id: 18, user_id: 'u'}]
      : p.startsWith('access_request_items') ? items
      : p.startsWith('edit_log') ? [{operation: 'split', timestamp: '2026-11-25T20:23:00Z', metadata: {operation_id: '7018'}}] : [],
    fetch: async (url, init) => {
      if (url.includes('operation_details')) return {ok: true, text: async () => details};
      if (url.includes('/leaves')) { leavesRead++; return {ok: true, json: async () => ({leaf_ids: url.includes('0900/') ? ['1', '2', '3'] : ['11', '12']})}; }
      if (url.includes('roots_binary')) {
        const body = init.body, n = body.length / 8, out = Buffer.alloc(n * 8);
        for (let i = 0; i < n; i++) out.writeBigUInt64LE(TRUE(body.readBigUInt64LE(i * 8)) === 'A' ? 1000n : 2000n, i * 8);
        return {ok: true, arrayBuffer: async () => out};
      }
      throw new Error('unexpected ' + url);
    },
  };
  await assert.rejects(G.gradeRequest(io, {requestId: 18, isAdmin: false}), /Admins only/);
  const r = await G.gradeRequest(io, {requestId: 18, isAdmin: true});
  assert.equal(r.total, 3);
  assert.equal(r.graded, 2);
  const [cut, merge1, merge2] = r.examples;
  assert.equal(cut.operation, '7018'); assert.equal(cut.verdict, 'right'); assert.equal(cut.misplaced, 0);
  assert.equal(leavesRead, 3, 'the cut is judged by its two pieces and the rest of the other cell');
  assert.equal(merge1.from, 'points'); assert.equal(merge1.verdict, 'wrong');
  assert.equal(merge2.verdict, null);
  assert.equal(r.score, 50);
});
