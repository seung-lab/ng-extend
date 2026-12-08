// A reminder to sign in, with a clear unsubscribe (Ames 2026-12-07).
const test = require('node:test');
const assert = require('node:assert');
const { handle, remindOff, REMIND_AFTER_DAYS } = require('./access-request');

const DAY = 86400000;
const ago = d => new Date(Date.now() - d * DAY).toISOString();
const PEOPLE = {
  'late@x.org': { email: 'late@x.org', name: 'Kayla Stafford', pilot_enabled: true, let_in_at: ago(6), joined_at: null, is_admin: false },
  'new@x.org': { email: 'new@x.org', name: 'New', pilot_enabled: true, let_in_at: ago(2), joined_at: null, is_admin: false },
  'in@x.org': { email: 'in@x.org', name: 'In', pilot_enabled: true, let_in_at: ago(9), joined_at: ago(8), is_admin: false },
  'out@x.org': { email: 'out@x.org', name: 'Out', pilot_enabled: null, let_in_at: null, joined_at: null, is_admin: false },
};
const store = () => { const m = {}; return { m, get: async e => m[e] || null, set: async (e, v) => { m[e] = { email: e, ...v }; }, all: async () => m }; };
function io(extra = {}) {
  const sent = [];
  const remindSent = store(), remindOffS = store();
  let n = 0;
  return {
    sent, remindSent, remindOffS,
    io: { isAdmin: true, who: { email: 'admin@x.org' },
      sb: async q => { const e = decodeURIComponent((q.match(/email=eq\.([^&]+)/) || [])[1] || ''); return PEOPLE[e] ? [PEOPLE[e]] : []; },
      sendEmail: async m => { sent.push(m); return { ok: true, id: 'r1' }; },
      remindSent, remindOff: remindOffS, newKey: () => `key${++n}`, ...extra },
  };
}

test(`the reminder goes once, only ${REMIND_AFTER_DAYS}+ days after being let in, with a one click unsubscribe`, async () => {
  const t = io();
  const d = await handle('access.remindEmail', { email: 'Late@x.org', name: 'Kayla Stafford', preview: true }, t.io);
  assert.strictEqual(t.sent.length, 0, 'a preview sends nothing');
  assert.strictEqual(d.subject, 'Your Pyr beta invitation is waiting');
  assert.match(d.text, /^Hi Kayla,/);
  assert.match(d.text, /\(late@x\.org\)/);
  assert.match(d.text, /https:\/\/connectome\.quest\/play\//);
  assert.match(d.text, /Amy Sterling and the Pyr Team at Princeton/);
  assert.match(d.text, /Unsubscribe in one click: https:\/\/\S+action=remind-off&e=late%40x\.org&k=\S+$/);
  assert.doesNotMatch(d.text, /Ames|—|–/);

  const r = await handle('access.remindEmail', { email: 'late@x.org', name: 'Kayla Stafford' }, t.io);
  assert.strictEqual(r.sent, true);
  const m = t.sent[0];
  assert.deepStrictEqual([m.from, m.reply_to, m.to], ['Amy at Pyr <welcome@connectome.quest>', 'support@eyewire.org', ['late@x.org']]);
  assert.strictEqual(m.bcc, undefined, 'no copies of a bulk reminder');
  const key = t.remindSent.m['late@x.org'].key;
  assert.ok(m.text.includes(`k=${key}`), 'the link carries the key kept for them');
  assert.strictEqual(m.headers['List-Unsubscribe'], `<https://us-central1-eyewire-ii-e4d52.cloudfunctions.net/ewAccessRequest?action=remind-off&e=late%40x.org&k=${key}>`);
  assert.strictEqual(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  const again = await handle('access.remindEmail', { email: 'late@x.org', name: 'K' }, t.io);
  assert.deepStrictEqual([again.sent, again.reason, t.sent.length], [false, 'already sent', 1]);

  for (const [e, why] of [['new@x.org', /less than 4 days/], ['in@x.org', /already signed in/], ['out@x.org', /not been let in/]]) {
    const x = await handle('access.remindEmail', { email: e, name: 'X' }, t.io);
    assert.strictEqual(x.sent, false); assert.match(x.reason, why);
  }
  assert.strictEqual(t.sent.length, 1);
  await assert.rejects(handle('access.remindEmail', { email: 'late@x.org', preview: true }, io({ isAdmin: false }).io));
});

test('the unsubscribe link takes them off for good, and a wrong key does nothing', async () => {
  const t = io();
  await handle('access.remindEmail', { email: 'late@x.org', name: 'K' }, t.io);
  const key = t.remindSent.m['late@x.org'].key;
  const pair = { remindSent: t.remindSent, remindOff: t.remindOffS };
  await assert.rejects(remindOff({ e: 'late@x.org', k: 'nope' }, pair), /does not work/);
  await assert.rejects(remindOff({ e: 'nobody@x.org', k: key }, pair), /does not work/);
  assert.deepStrictEqual(await remindOff({ e: 'late@x.org', k: key }, pair), { off: true });
  const x = await handle('access.remindEmail', { email: 'late@x.org', name: 'K', again: true }, t.io);
  assert.deepStrictEqual([x.sent, x.reason, t.sent.length], [false, 'unsubscribed', 1]);
  const all = await handle('access.remindSent', {}, t.io);
  assert.ok(all.sent['late@x.org'] && all.off['late@x.org']);
});
