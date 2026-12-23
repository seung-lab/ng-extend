'use strict';
// The in-memory Supabase the Lost Fragments tests use (lost-fragments.test.js,
// scripts/rogue-nuclei.test.cjs).
const assert = require('node:assert/strict');
/** A tiny Supabase in memory, answering the REST paths the module uses. */
function fakeDb() {
  const tables = { ew_lost_fragments: [], ew_lost_fragment_claims: [], ew_lost_fragment_stash: [], muller_glia_cells: [], muller_glia_answers: [], ew_lost_fragment_pool: [], special_badges: [], special_badge_awards: [], notifications: [], community_milestones: [] }; let next = 1;
  const sb = async (path, init = {}) => {
    const [table, q = ''] = path.split('?');
    if (table === 'rpc/lost_fragment_next') {
      const b = JSON.parse(init.body);
      const cutFor = p => new Date(Date.now() - (p.bk || p.difficulty === 'bk2' || p.difficulty === 'bk3' ? 48 * 36e5 : 14 * 864e5)).toISOString();
      return tables.ew_lost_fragment_pool.filter(p => (b.p_difficulty === 'bk' ? !!p.bk : p.difficulty === b.p_difficulty && !p.bk) && p.rank > (b.p_after || 0) && !p.stale
        && !tables.ew_lost_fragments.some(f => f.fragment_id === p.fragment_id)
        && !tables.ew_lost_fragment_claims.some(c => c.fragment_id === p.fragment_id && c.claimed_at > cutFor(p) && (String(c.user_id) !== String(b.p_user) || c.kept)))
        .sort((x, y) => x.rank - y.rank).slice(0, b.p_n || 5).map(p => ({ ...p }));
    }
    if (table === 'rpc/lost_fragment_counts') {
      const by = {};
      for (const p of tables.ew_lost_fragment_pool) { if (p.bk) continue; by[p.difficulty] = by[p.difficulty] || { difficulty: p.difficulty, total: 0, done: 0 }; by[p.difficulty].total++; if (tables.ew_lost_fragments.some(f => f.fragment_id === p.fragment_id)) by[p.difficulty].done++; }
      const bk = tables.ew_lost_fragment_pool.filter(p => p.bk);
      if (bk.length) by.bk = { difficulty: 'bk', total: bk.length, done: bk.filter(p => tables.ew_lost_fragments.some(f => f.fragment_id === p.fragment_id)).length };
      return Object.values(by);
    }
    const rows = tables[table];
    assert.ok(rows, 'unknown table ' + table);
    const p = new URLSearchParams(q);
    const match = r => [...p.entries()].every(([k, v]) => {
      if (['select', 'limit', 'offset', 'order', 'on_conflict'].includes(k)) return true;
      if (v === 'is.null') return r[k] == null;
      if (v === 'not.is.null') return r[k] != null;
      if (v === 'is.true') return r[k] === true;
      if (v === 'is.false') return !r[k];
      const [op, ...rest] = v.split('.'); const want = decodeURIComponent(rest.join('.'));
      if (op === 'eq') return String(r[k]) === want;
      if (op === 'neq') return String(r[k]) !== want;
      if (op === 'eq' && (want === 'true' || want === 'false')) return String(!!r[k]) === want;
      if (op === 'gt') return typeof r[k] === 'number' ? r[k] > Number(want) : String(r[k]) > want;
      if (op === 'in') return want.replace(/^\(|\)$/g, '').split(',').includes(String(r[k]));
      if (op === 'lte') return String(r[k]) <= want;
      throw new Error('op ' + op);
    });
    if (!init.method) {
      const hit = rows.filter(match).map(r => ({ ...r }));
      if (p.get('order') === 'rank.asc') hit.sort((x, y) => x.rank - y.rank);
      // Like the real database: at most 1,000 rows a request, and pages by offset (report 787).
      const off = Number(p.get('offset') || 0), lim = Math.min(Number(p.get('limit') || 1000), 1000);
      return hit.slice(off, off + lim);
    }
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      if (table === 'ew_lost_fragment_stash') {
        if (rows.some(r => r.root_id === body.root_id)) return [];
        const r = { created_at: new Date().toISOString(), ...body }; rows.push(r); return [{ ...r }];
      }
      if (table === 'muller_glia_cells') {
        if (rows.some(r => r.sheet_index === body.sheet_index)) return [];
        const r = { id: next++, ...body }; rows.push(r); return [{ ...r }];
      }
      if (table === 'muller_glia_answers') {
        const i = rows.findIndex(r => r.cell_id === body.cell_id && r.user_id === body.user_id);
        if (i >= 0) rows[i] = body; else rows.push(body); return [];
      }
      if (table === 'special_badge_awards') {
        for (const b of [].concat(body)) if (!rows.some(r => r.badge_id === b.badge_id && r.user_id === b.user_id)) rows.push({ ...b });
        return [];
      }
      if (table === 'ew_lost_fragment_claims') {
        if (rows.some(r => r.fragment_id === body.fragment_id)) throw new Error('409 duplicate');
        const r = { claimed_at: new Date().toISOString(), kept: false, ...body }; rows.push(r); return [{ ...r }];
      }
      if (Array.isArray(body)) { const out = body.map(b => ({ id: next++, ...b })); rows.push(...out); return out.map(r => ({ ...r })); }
      const r = { id: next++, sheet_row: null, ...body }; rows.push(r); return [{ ...r }];
    }
    if (init.method === 'PATCH') { const hit = rows.filter(match); hit.forEach(r => Object.assign(r, JSON.parse(init.body))); return hit.map(r => ({ ...r })); }
    if (init.method === 'DELETE') { const hit = rows.filter(match); tables[table] = rows.filter(r => !hit.includes(r)); return hit; }
    throw new Error('unexpected ' + init.method);
  };
  return { rows: tables.ew_lost_fragments, tables, sb };
}
module.exports = { fakeDb };
