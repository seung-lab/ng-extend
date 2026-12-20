'use strict';
// node --test functions/lost-fragments-full.test.js
// Nseraf, reports 787 to 789 (2026-12-19): three started fragments, two
// finished ones whose claims came back, and Next and claim without end.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fragmentsAction } = require('./lost-fragments');
const { fakeDb } = require('./lost-fragments.fakedb');

const ME = { id: 'u-1', display_name: 'Test Player' };
const id = n => `7205759405000000${String(n).padStart(2, '0')}`;

function nserafsMorning() {
  const { tables, sb } = fakeDb();
  const now = new Date().toISOString();
  for (let n = 1; n <= 5; n++) tables.ew_lost_fragment_claims.push({ user_id: ME.id, fragment_id: id(n), kept: true, claimed_at: now });
  for (const n of [4, 5]) tables.ew_lost_fragments.push({ id: n, user_id: ME.id, fragment_id: id(n), pt: [1, 2, 3] });
  for (const n of [8, 9]) tables.ew_lost_fragment_pool.push({ fragment_id: id(n), rank: n, difficulty: 'bk3', bk: false, stale: false });
  return { tables, io: { sb, me: ME, isAdmin: false } };
}

test('finished fragments do not count as started: the next claim goes through', async () => {
  const { io } = nserafsMorning();
  const next = await fragmentsAction('fragments.next', { difficulties: ['bk3'] }, io);
  assert.equal(next.row.id || next.row.fragment_id, id(8));
  assert.deepEqual(await fragmentsAction('fragments.claim', { fragmentId: id(8) }, io), { claimed: true });
  assert.equal((await fragmentsAction('fragments.keep', { fragmentId: id(8) }, io)).kept, true);
  // Five really started: full, and the list says which, finished ones left out.
  await fragmentsAction('fragments.keep', { fragmentId: id(9) }, io);
  const full = await fragmentsAction('fragments.claim', { fragmentId: id(7) }, io);
  assert.equal(full.reason, 'full');
  assert.deepEqual([...full.keptIds].sort(), [1, 2, 3, 8, 9].map(id));
});

test('a save that arrives after Submit does not claim the fragment again', async () => {
  const { tables, io } = nserafsMorning();
  tables.ew_lost_fragment_claims = tables.ew_lost_fragment_claims.filter(c => c.fragment_id !== id(4));
  const r = await fragmentsAction('fragments.progress', { fragmentId: id(4), draft: { fixed: true } }, io);
  assert.deepEqual(r, { saved: false, reason: 'sent' });
  assert.ok(!tables.ew_lost_fragment_claims.some(c => c.fragment_id === id(4)));
});

test('My Cells lists only the unfinished ones', async () => {
  const { io } = nserafsMorning();
  const list = await fragmentsAction('fragments.list', {}, io);
  assert.deepEqual(list.myClaims.map(c => c.fragment_id).sort(), [1, 2, 3].map(id));
});
