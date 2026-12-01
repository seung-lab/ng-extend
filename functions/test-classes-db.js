'use strict';
// A real PostgreSQL in memory holding supabase-moderation.sql and
// supabase-classes.sql, with the few PostgREST reads and writes those server
// files make. For the tests and the local demo only; never deployed code.
const fs = require('fs'), path = require('path');
const {PGlite} = require('@electric-sql/pglite');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

async function makeDb() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text, display_name text, middleauth_email text, cave_user_id bigint, total_edits int DEFAULT 0);
    CREATE TABLE admins(id serial PRIMARY KEY, email text);
    CREATE TABLE pilot_members(email text PRIMARY KEY, enabled boolean NOT NULL DEFAULT true, created_at timestamptz DEFAULT now());
    CREATE TABLE chat_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, name text NOT NULL, rank text NOT NULL DEFAULT 'player', text text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), dataset text, notification_id bigint, reply_to uuid);
    CREATE TABLE chat_reactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), message_id uuid, user_id uuid, name text, emoji text, created_at timestamptz DEFAULT now());
    CREATE TABLE notifications(id bigserial PRIMARY KEY, title text, body text, target_type text, target_id text, send_at timestamptz, created_by uuid, created_at timestamptz DEFAULT now());
    CREATE TABLE edit_log(id bigserial PRIMARY KEY, user_id uuid, operation text, timestamp timestamptz DEFAULT now(), metadata jsonb, success boolean DEFAULT true, dataset text DEFAULT 'pinky_nf_v2');
    CREATE TABLE tutorial_completions(id bigserial PRIMARY KEY, user_id uuid, tutorial int, item text, practice_asked int DEFAULT 0, practice_made int DEFAULT 0, completed_at timestamptz DEFAULT now());
    CREATE TABLE tutorial_step_events(id bigserial PRIMARY KEY, user_id uuid, tutorial int, step int, seconds int, left_by text DEFAULT 'next', created_at timestamptz DEFAULT now());
    CREATE TABLE sandbox_match_scores(user_id uuid, task_id int, match int, best_match int, first_at timestamptz DEFAULT now(), PRIMARY KEY(user_id, task_id));
    CREATE TABLE user_group_members(group_id int, user_id uuid);
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;`);
  // Twice: the files say they are safe to run again.
  for (let i = 0; i < 2; i++) { await db.exec(read('supabase-moderation.sql')); await db.exec(read('supabase-classes.sql')); }
  return db;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
function where(q, params) {
  const out = [];
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'on_conflict', 'offset'].includes(k)) continue;
    if (k === 'or') {
      const parts = v.replace(/^\(|\)$/g, '').match(/([a-z_]+)\.ilike\."([^"]*)"/g) || [];
      out.push('(' + parts.map(p => { const m = p.match(/([a-z_]+)\.ilike\."([^"]*)"/); params.push(m[2].replace(/\*/g, '%')); return `${m[1]} ILIKE $${params.length}`; }).join(' OR ') + ')');
      continue;
    }
    if (!IDENT.test(k)) throw new Error('supabase 400');
    if (v === 'is.null') out.push(`${k} IS NULL`);
    else if (v === 'not.is.null') out.push(`${k} IS NOT NULL`);
    else if (v.startsWith('in.(')) { params.push(v.slice(4, -1).split(',')); out.push(`${k}::text = ANY($${params.length})`); }
    else if (v.startsWith('eq.')) { params.push(v.slice(3)); out.push(`${k}::text = $${params.length}`); }
    else throw new Error('supabase 400');
  }
  return out.length ? ' WHERE ' + out.join(' AND ') : '';
}
/** The server's `sb`: every statement runs as service_role, as in production. */
function makeSb(db) {
  let line = Promise.resolve();
  const run = fn => { const p = line.then(fn, fn); line = p.catch(() => {}); return p; };
  const asService = fn => run(async () => { await db.exec('SET ROLE service_role'); try { return await fn(); } finally { await db.exec('RESET ROLE'); } });
  const norm = rows => rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k,
    v instanceof Date ? (/(_on)$/.test(k) ? v.toISOString().slice(0, 10) : v.toISOString()) : typeof v === 'bigint' ? Number(v) : v])));
  return async (pathq, init = {}) => asService(async () => {
    const [table, qs = ''] = pathq.split(/\?(.*)/s), q = new URLSearchParams(qs), method = init.method || 'GET', body = init.body ? JSON.parse(init.body) : null;
    try {
      if (table.startsWith('rpc/')) {
        const fn = table.slice(4), keys = Object.keys(body || {});
        const r = await db.query(`SELECT * FROM public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, keys.map(k => body[k]));
        const rows = norm(r.rows);
        const single = r.fields.length === 1 && r.fields[0].name === fn;
        return single ? rows[0] && rows[0][fn] : rows;
      }
      const params = [];
      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body], keys = Object.keys(rows[0]), out = [];
        for (const row of rows) {
          const skip = /ignore-duplicates/.test((init.headers || {}).Prefer || '') ? ' ON CONFLICT DO NOTHING' : '';
          const r = await db.query(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})${skip} RETURNING *`, keys.map(k => row[k]));
          out.push(...r.rows);
        }
        return norm(out);
      }
      if (method === 'PATCH') {
        const keys = Object.keys(body); keys.forEach(k => params.push(body[k]));
        const set = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
        return norm((await db.query(`UPDATE ${table} SET ${set}${where(q, params)} RETURNING *`, params)).rows);
      }
      if (method === 'DELETE') { const w = where(q, params); return norm((await db.query(`DELETE FROM ${table}${w} RETURNING *`, params)).rows); }
      // The one joined read (classes.js chatOff).
      if (table === 'ew_class_members' && /ew_classes\(/.test(q.get('select') || '')) {
        const w = where(q, params).replace(/\b(user_id|left_at|removed_at)\b/g, 'm.$1');
        return norm((await db.query(`SELECT m.joined_at, json_build_object('status', c.status, 'chat_on', c.chat_on, 'ends_on', c.ends_on) AS ew_classes
          FROM ew_class_members m JOIN ew_classes c ON c.id = m.class_id${w}`, params)).rows);
      }
      const cols = q.get('select') || '*', order = (q.get('order') || '').split(',').filter(Boolean).map(o => { const [c, d] = o.split('.'); return `${c} ${d === 'desc' ? 'DESC' : 'ASC'}`; }).join(', ');
      const w = where(q, params);
      return norm((await db.query(`SELECT ${cols} FROM ${table}${w}${order ? ' ORDER BY ' + order : ''}${q.get('limit') ? ' LIMIT ' + Number(q.get('limit')) : ''}`, params)).rows);
    } catch (e) {
      if (/^supabase/.test(e.message)) throw e;
      if (table.startsWith('rpc/') && ['P0001', '42501'].includes(e.code) && !/^permission denied/.test(e.message)) throw Object.assign(new Error(e.message), {status: e.code === '42501' ? 403 : 409});
      throw new Error(e.code === '42P01' || e.code === '42883' ? 'supabase 404' : 'supabase 400 ' + e.message);
    }
  });
}
module.exports = {makeDb, makeSb};
