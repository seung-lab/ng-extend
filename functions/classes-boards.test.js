// supabase-classes-boards.sql on the live counting rules: class students leave
// the boards, everyone else's numbers stay the same, and it runs twice.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
test('class students are off the boards and nobody else moves', async () => {
  const db = new PGlite();
  const base = fs.readFileSync(path.join(__dirname, 'db-load.test.js'), 'utf8').match(/await db\.exec\(`(CREATE ROLE anon[\s\S]*?)`\);/)[1];
  await db.exec(base.replace(/\$\{[^}]*\}/g, ''));
  for (const f of ['supabase-leaderboard-accuracy.sql', 'supabase-completions-same-cell.sql', 'supabase-leaderboard-board.sql']) await db.exec(read(f));
  await db.exec(`ALTER VIEW user_edit_counts RENAME TO user_edit_counts_live;
    CREATE TABLE ew_class_hidden(user_id uuid);
    INSERT INTO edit_log(user_id,operation,success) SELECT ('00000000-0000-4000-8000-'||lpad((1+g%6)::text,12,'0'))::uuid,'merge',true FROM generate_series(1,65) g;`);
  const before = (await db.query('SELECT * FROM user_edit_counts_live ORDER BY id')).rows;
  await db.exec(read('supabase-classes-boards.sql')); await db.exec(read('supabase-classes-boards.sql'));
  assert.deepEqual((await db.query('SELECT * FROM user_edit_counts_live ORDER BY id')).rows, before);
  await db.query('INSERT INTO ew_class_hidden VALUES($1)', [uid(2)]);
  assert.deepEqual((await db.query('SELECT * FROM user_edit_counts_live ORDER BY id')).rows, before.filter(r => r.id !== uid(2)));
  await db.close();
});
