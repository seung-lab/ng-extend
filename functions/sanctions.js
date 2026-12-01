'use strict';
// Mutes, bans and hellbans as the server applies them (Ames 2026-12-01). The
// rules about who may set one are in the database (supabase-moderation.sql).
//
// One short copy of the list in force, kept 15 seconds by each server
// instance, so a mute takes hold within 15 seconds and costs almost nothing.
// Until the SQL is run there is no list, and everything is as before.
const KEEP_MS = 15 * 1000, ABSENT_MS = 5 * 60 * 1000, STALE_MS = 10 * 60 * 1000;
const state = {rows: null, at: 0, absentAt: 0, asking: null};

async function ask(sb, now) {
  try {
    const rows = await sb('rpc/ew_active_sanctions', {method: 'POST', body: '{}'});
    state.rows = Array.isArray(rows) ? rows : []; state.at = now; state.absentAt = 0;
  } catch (e) {
    // Not installed (404): remembered, so it is not asked on every request.
    if (/supabase 404/.test(String(e && e.message))) { state.rows = []; state.at = now; state.absentAt = now; return; }
    // Could not be read. A copy up to ten minutes old still stands; past that
    // nobody can tell who is muted or banned, so the request is refused.
    if (!state.rows || now - state.at > STALE_MS) throw Object.assign(new Error('Please try again in a moment.'), {status: 503});
  }
}
async function activeSanctions(sb, now = Date.now()) {
  if (state.rows && (state.absentAt ? now - state.absentAt < ABSENT_MS : now - state.at < KEEP_MS)) return state.rows;
  if (!state.asking) state.asking = ask(sb, now).finally(() => { state.asking = null; });
  await state.asking;
  return state.rows || [];
}
/** This sign-in's, by profile, email or CAVE id: {ban, hellban, mute}. */
function sanctionsOf(rows, who, me, now = Date.now()) {
  const email = String(who && who.email || '').toLowerCase(), cave = who && who.caveId != null ? String(who.caveId) : null;
  const out = {ban: null, hellban: null, mute: null};
  for (const r of rows || []) {
    if (!['ban', 'hellban', 'mute'].includes(r.kind)) continue;
    if (r.until && Date.parse(r.until) <= now) continue;
    if ((me && r.user_id === me.id) || (email && String(r.email).toLowerCase() === email) || (cave && r.cave_id != null && String(r.cave_id) === cave)) {
      out[r.kind] = {until: r.until || null, reason: r.reason || ''};
    }
  }
  return out;
}
/** A change was just made here: the next request reads the list again. */
function forget() { state.rows = null; state.at = 0; state.absentAt = 0; }

module.exports = {activeSanctions, sanctionsOf, forget};
