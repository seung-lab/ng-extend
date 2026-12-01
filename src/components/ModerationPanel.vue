<script setup lang="ts">
/**
 * ModerationPanel: reports, mutes, bans, moderators and the log (Ames
 * 2026-12-01). For moderators and admins. The server and the database decide
 * what each may do (supabase-moderation.sql); buttons they may not use are
 * left out here only to keep it simple.
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { callClasses, demoAs } from '../classes';

const props = defineProps<{ target?: { id: string; name: string } | null }>();
const emit = defineEmits({ hide: null });
const board = ref<any>(null);
const busy = ref(false);
const error = ref('');
const note = ref('');
const admin = computed(() => board.value?.role === 'admin');
const tab = ref<'reports' | 'active' | 'team' | 'log'>('reports');

async function run(fn: () => Promise<any>, done = '') {
  if (busy.value) return false;
  busy.value = true; error.value = ''; note.value = '';
  try { await fn(); note.value = done; return true; } catch (e: any) { error.value = e?.message || 'That did not go through. Please try again.'; return false; }
  finally { busy.value = false; }
}
async function load() { await run(async () => { board.value = await callClasses('mod.board'); }); }
async function act(fn: () => Promise<any>, done: string) { if (await run(fn)) { await load(); note.value = done; } }

// ── Choosing a player ──
const who = ref<{ id: string; name: string } | null>(props.target ?? null);
const q = ref('');
const found = ref<{ id: string; name: string }[]>([]);
let timer: ReturnType<typeof setTimeout> | null = null;
function look() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => { try { found.value = q.value.trim().length < 2 ? [] : await callClasses('mod.find', { q: q.value.trim() }); } catch { found.value = []; } }, 300);
}
function choose(p: { id: string; name: string }) { who.value = p; q.value = ''; found.value = []; kind.value = 'mute'; }
const kind = ref<'mute' | 'ban' | 'hellban'>('mute');
const LENGTHS = [{ m: 60, t: '1 hour' }, { m: 1440, t: '1 day' }, { m: 4320, t: '3 days' }, { m: 10080, t: '7 days' }];
const minutes = ref<number | null>(1440);
const KIND_LIST: ('mute' | 'hellban' | 'ban')[] = ['mute', 'hellban', 'ban'];
const reason = ref('');
const KINDS = { mute: 'Cannot chat or post. Can still play. They are told why.', ban: 'Closed out of Pyr at once. They see "This account is suspended."', hellban: 'They see their own chat. Nobody else does. They are not told.' };
async function apply() {
  const t = who.value!;
  if (kind.value === 'ban' && !window.confirm(`Ban ${t.name}? They are closed out of Pyr at once.`)) return;
  const k = kind.value;
  await act(() => callClasses('mod.sanction', { userId: t.id, kind: k, minutes: minutes.value, reason: reason.value }),
    k === 'ban' ? `${t.name} is banned. If they can edit a real dataset, take them out of its CAVE group too: CAVE does not know about Pyr bans.` : `${t.name} is ${k === 'mute' ? 'muted' : 'hellbanned'}.`);
  if (!error.value) { who.value = null; reason.value = ''; kind.value = 'mute'; minutes.value = 1440; }
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const WORD: Record<string, string> = { mute: 'muted', ban: 'banned', hellban: 'hellbanned', lift_mute: 'unmuted', lift_ban: 'unbanned', lift_hellban: 'lifted the hellban on', remove: 'removed a message from', appoint: 'made a moderator of', unappoint: 'took moderator from', fine: 'closed a report' };
// Appointing
const modQ = ref('');
const modFound = ref<{ id: string; name: string }[]>([]);
async function lookMod() { try { modFound.value = modQ.value.trim().length < 2 ? [] : await callClasses('mod.find', { q: modQ.value.trim() }); } catch { modFound.value = []; } }

function onKey(e: KeyboardEvent) { if (e.key === 'Escape') emit('hide'); }
onMounted(() => { document.addEventListener('keydown', onKey); void load(); });
onBeforeUnmount(() => { document.removeEventListener('keydown', onKey); if (timer) clearTimeout(timer); });
</script>

<template>
  <Teleport to="body">
    <div class="nge-mod-back" @mousedown.self="emit('hide')">
      <section class="nge-mod" role="dialog" aria-modal="true" aria-label="Moderation">
        <header class="nge-mod-head"><h2>Moderation</h2><span v-if="demoAs" class="nge-mod-demo">Sample data</span><button class="nge-mod-x" aria-label="Close" @click="emit('hide')">×</button></header>
        <p v-if="error" class="nge-mod-err" role="alert">{{ error }}</p>
        <p v-if="note" class="nge-mod-ok" role="status">{{ note }}</p>

        <div class="nge-mod-act">
          <template v-if="!who">
            <label class="nge-mod-find">Find a player <input v-model="q" placeholder="username" maxlength="40" @input="look" /></label>
            <div v-if="found.length" class="nge-mod-row"><button v-for="p in found" :key="p.id" class="nge-mod-btn" @click="choose(p)">{{ p.name }}</button></div>
          </template>
          <form v-else @submit.prevent="apply">
            <p class="nge-mod-who">{{ who.name }} <button type="button" class="nge-mod-mini" @click="who = null">change</button></p>
            <div v-if="admin" class="nge-mod-row" role="radiogroup" aria-label="What to do">
              <button v-for="k in KIND_LIST" :key="k" type="button" role="radio" :aria-checked="kind === k" class="nge-mod-btn" :class="{ 'nge-mod-btn--on': kind === k }" @click="kind = k">{{ k[0].toUpperCase() + k.slice(1) }}</button>
            </div>
            <p class="nge-mod-sub">{{ KINDS[kind] }}</p>
            <div class="nge-mod-row" role="radiogroup" aria-label="For how long">
              <button v-for="l in LENGTHS" :key="l.m" type="button" role="radio" :aria-checked="minutes === l.m" class="nge-mod-btn" :class="{ 'nge-mod-btn--on': minutes === l.m }" @click="minutes = l.m">{{ l.t }}</button>
              <button v-if="admin" type="button" role="radio" :aria-checked="minutes === null" class="nge-mod-btn" :class="{ 'nge-mod-btn--on': minutes === null }" @click="minutes = null">Until lifted</button>
            </div>
            <label class="nge-mod-find">Reason<template v-if="kind === 'mute'"> (they see this)</template> <input v-model="reason" maxlength="500" /></label>
            <button class="nge-mod-btn nge-mod-btn--go" :disabled="busy || reason.trim().length < 3">{{ kind === 'mute' ? 'Mute' : kind === 'ban' ? 'Ban' : 'Hellban' }} {{ who.name }}</button>
          </form>
        </div>

        <nav v-if="board" class="nge-mod-tabs" role="tablist">
          <button role="tab" :aria-selected="tab === 'reports'" @click="tab = 'reports'">Reports ({{ board.reports.length }})</button>
          <button role="tab" :aria-selected="tab === 'active'" @click="tab = 'active'">In force ({{ board.active.length }})</button>
          <button v-if="admin" role="tab" :aria-selected="tab === 'team'" @click="tab = 'team'">Moderators ({{ board.moderators.length }})</button>
          <button role="tab" :aria-selected="tab === 'log'" @click="tab = 'log'">Log</button>
        </nav>
        <template v-if="board">
          <template v-if="tab === 'reports'">
            <p v-if="!board.reports.length" class="nge-mod-sub">Nothing reported.</p>
            <article v-for="r in board.reports" :key="r.message_id" class="nge-mod-card">
              <p><b>{{ r.said_by_name }}</b> <span class="nge-mod-sub">{{ when(r.at) }}</span></p>
              <p class="nge-mod-said">{{ r.said }}</p>
              <p class="nge-mod-sub">Reported: {{ r.reasons.join('; ') }}</p>
              <div v-if="!r.mine" class="nge-mod-row">
                <button class="nge-mod-btn" :disabled="busy" @click="act(() => callClasses('mod.remove', { messageId: r.message_id, reason: r.reasons[0] }), 'Message removed.')">Remove message</button>
                <button v-if="r.said_by" class="nge-mod-btn" @click="choose({ id: r.said_by, name: r.said_by_name })">Mute…</button>
                <button class="nge-mod-btn" :disabled="busy" @click="act(() => callClasses('mod.closeReport', { messageId: r.message_id }), 'Report closed.')">It is fine</button>
              </div>
              <p v-else class="nge-mod-sub">This one is about you. Another moderator will look.</p>
            </article>
          </template>
          <template v-else-if="tab === 'active'">
            <p v-if="!board.active.length" class="nge-mod-sub">Nobody is muted.</p>
            <article v-for="s in board.active" :key="s.id" class="nge-mod-card nge-mod-line">
              <div><p><b>{{ s.name }}</b> {{ WORD[s.kind] }} {{ s.until ? `until ${when(s.until)}` : 'until lifted' }}</p><p class="nge-mod-sub">{{ s.reason }} · by {{ s.by_name }}, {{ when(s.created_at) }}</p></div>
              <button v-if="admin || s.by_role === 'moderator'" class="nge-mod-btn" :disabled="busy" @click="act(() => callClasses('mod.lift', { id: s.id, note: '' }), 'Lifted.')">Lift</button>
            </article>
          </template>
          <template v-else-if="tab === 'team' && admin">
            <p class="nge-mod-sub">Moderators mute for up to 7 days and remove messages. They cannot ban, and cannot act on admins or each other. Admins get a bell for everything they do.</p>
            <label class="nge-mod-find">Make a moderator <input v-model="modQ" placeholder="username" maxlength="40" @input="lookMod" /></label>
            <div v-if="modFound.length" class="nge-mod-row"><button v-for="p in modFound" :key="p.id" class="nge-mod-btn" :disabled="busy" @click="act(() => callClasses('mod.appoint', { userId: p.id, on: true }), `${p.name} is a moderator.`); modQ = ''; modFound = []">{{ p.name }}</button></div>
            <article v-for="m in board.moderators" :key="m.user_id" class="nge-mod-card nge-mod-line">
              <div><p><b>{{ m.name }}</b></p><p class="nge-mod-sub">by {{ m.appointed_by_name }}, {{ when(m.appointed_at) }}</p></div>
              <button class="nge-mod-btn" :disabled="busy" @click="act(() => callClasses('mod.appoint', { userId: m.user_id, on: false }), `${m.name} is no longer a moderator.`)">Remove</button>
            </article>
          </template>
          <ul v-else class="nge-mod-log">
            <li v-for="l in board.log" :key="l.id"><span class="nge-mod-sub">{{ when(l.at) }}</span> <b>{{ l.by }}</b> {{ WORD[l.action] || l.action }} {{ l.name }}<span v-if="l.reason" class="nge-mod-sub"> · {{ l.reason }}</span><span v-if="l.text" class="nge-mod-said">{{ l.text }}</span></li>
          </ul>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
/* Above the phone's welcome sheet (10500) and the beta popup (10001). */
.nge-mod-back { position: fixed; inset: 0; z-index: 10550; background: rgba(2, 8, 20, 0.72); display: flex; align-items: center; justify-content: center; padding: 12px; box-sizing: border-box; }
.nge-mod { width: min(720px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 18px 22px 22px; background: rgba(6, 14, 32, 0.98); border: 1px solid rgba(90, 170, 255, 0.45); border-radius: 14px; color: #dce8fa; font: 15px/1.45 'Inter', 'Segoe UI', sans-serif; box-shadow: 0 10px 50px rgba(0, 60, 160, 0.35); }
.nge-mod p { margin: 4px 0; }
.nge-mod-head { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
.nge-mod h2 { margin: 0; font-size: 21px; font-weight: 600; color: #8cc8ff; }
.nge-mod-demo { margin-left: auto; font-size: 13px; color: #aee0ff; border: 1px dashed rgba(140, 200, 255, 0.6); border-radius: 6px; padding: 2px 8px; }
.nge-mod-x { margin-left: auto; background: none; border: none; color: rgba(255, 255, 255, 0.65); font-size: 26px; line-height: 1; cursor: pointer; }
.nge-mod-demo + .nge-mod-x { margin-left: 0; }
.nge-mod-sub { font-size: 14px; color: rgba(210, 226, 250, 0.75); }
.nge-mod-err { color: #ffb3c1; border: 1px solid rgba(255, 120, 150, 0.5); border-radius: 8px; padding: 8px 10px; }
.nge-mod-ok { color: #a6f0d8; border: 1px solid rgba(100, 230, 190, 0.45); border-radius: 8px; padding: 8px 10px; }
.nge-mod-act { border: 1px solid rgba(90, 170, 255, 0.35); border-radius: 10px; padding: 10px 14px; background: rgba(40, 110, 220, 0.08); }
.nge-mod-who { font-size: 18px; font-weight: 600; color: #fff; }
.nge-mod-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
.nge-mod-find { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0; font-size: 14px; }
.nge-mod-find input { flex: 1; min-width: 160px; font: inherit; color: #fff; background: rgba(0, 20, 50, 0.7); border: 1px solid rgba(90, 170, 255, 0.4); border-radius: 7px; padding: 6px 9px; }
.nge-mod-btn { font: inherit; font-size: 14px; color: #dce8fa; background: rgba(60, 140, 255, 0.1); border: 1px solid rgba(90, 170, 255, 0.4); border-radius: 8px; padding: 5px 12px; cursor: pointer; }
.nge-mod-btn:hover:not(:disabled) { border-color: #8cc8ff; color: #fff; }
.nge-mod-btn:disabled { opacity: 0.45; cursor: default; }
.nge-mod-btn--on { background: rgba(60, 140, 255, 0.35); border-color: #8cc8ff; color: #fff; }
.nge-mod-btn--go { background: #1f6fe0; border-color: #4a9bff; color: #fff; font-weight: 600; }
.nge-mod-mini { font: inherit; font-size: 13px; font-weight: 400; background: none; border: none; color: #8cc8ff; cursor: pointer; text-decoration: underline; }
.nge-mod-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 14px 0 8px; border-bottom: 1px solid rgba(90, 170, 255, 0.3); }
.nge-mod-tabs button { font: inherit; font-size: 14px; color: rgba(210, 226, 250, 0.8); background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px; cursor: pointer; }
.nge-mod-tabs button[aria-selected=true] { color: #fff; border-bottom-color: #4a9bff; }
.nge-mod-card { border: 1px solid rgba(90, 170, 255, 0.28); border-radius: 10px; padding: 8px 14px; margin: 8px 0; }
.nge-mod-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.nge-mod-said { display: block; white-space: pre-wrap; overflow-wrap: anywhere; border-left: 2px solid rgba(90, 170, 255, 0.6); padding: 2px 10px; color: #fff; }
.nge-mod-log { list-style: none; margin: 0; padding: 0; }
.nge-mod-log li { padding: 6px 0; border-bottom: 1px solid rgba(90, 170, 255, 0.14); }
</style>
