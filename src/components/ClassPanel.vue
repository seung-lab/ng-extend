<script setup lang="ts">
/**
 * ClassPanel: a class in Pyr (Ames 2026-12-01). The join screen a class link
 * opens, a student's own page, the teacher's page, and the admins' list.
 * Everything shown is what the server sent for this person; nothing is hidden
 * here that the browser holds.
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { callClasses, classState, loadClassState, joinCode, forgetJoin, joinLink, classCsv, FLAGS, demoAs, type ClassPage } from '../classes';
import { useProofreadingBackendStore } from '../store';
import { betaGate } from '../beta_gate';

const props = defineProps<{ start?: 'join' | 'mine' | 'admin' }>();
const emit = defineEmits({ hide: null });
const backend = useProofreadingBackendStore();
const signedIn = computed(() => !!demoAs || !!backend.userId);

const view = ref<'join' | 'class' | 'admin' | 'pick'>('pick');
const busy = ref('');
const error = ref('');
const note = ref('');
const page = ref<ClassPage | null>(null);
async function run<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
  if (busy.value) return null;
  busy.value = what; error.value = ''; note.value = '';
  try { return await fn(); } catch (e: any) { error.value = e?.message || 'That did not go through. Please try again.'; return null; }
  finally { busy.value = ''; }
}

// ── Joining ──
const preview = ref<any>(null);
const adult = ref(false);
const agree = ref(false);
const more = ref(false);
async function loadPreview() { preview.value = await run('preview', () => callClasses('class.preview', { code: joinCode.value })); }
async function join() {
  const out = await run('join', () => callClasses('class.join', { code: joinCode.value, adult: adult.value, agree: agree.value }));
  if (!out) return;
  forgetJoin();
  // Let in by joining: Pyr opens from a fresh page.
  if (betaGate.value === 'out') { window.location.reload(); return; }
  await loadClassState();
  await open(out.id);
}

// ── A class ──
const fmtDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet');
const editing = ref(false);
const form = ref<any>({});
const link = ref('');
const copied = ref(false);
async function open(id: string, refresh = false) {
  const p = await run(refresh ? 'refresh' : 'page', () => callClasses<ClassPage>('class.page', { id, refresh }));
  if (!p) return;
  page.value = p; view.value = 'class'; link.value = '';
  form.value = { tutorials: p.class.goal.tutorials, cells: p.class.goal.cells, match: p.class.goal.match, note: p.class.note, ranking: p.class.ranking, chat: p.class.chat, seats: p.class.seats, domain: p.class.domain || '' };
}
const staff = computed(() => page.value?.role === 'teacher' || page.value?.role === 'admin');
type Key = 'name' | 'tutorials' | 'cells_ok' | 'best_match' | 'verified_edits' | 'days';
const sortBy = ref<Key>('cells_ok');
const rows = computed(() => [...(page.value?.students ?? [])].sort((a, b) => sortBy.value === 'name' ? a.name.localeCompare(b.name) : (Number(b[sortBy.value]) - Number(a[sortBy.value])) || a.name.localeCompare(b.name)));
const COLS: { key: Key; label: string; title: string }[] = [
  { key: 'name', label: 'Player', title: 'Pyr username' },
  { key: 'tutorials', label: 'Tutorials', title: 'Different tutorials finished, as the browser reported them, with the minutes spent' },
  { key: 'cells_ok', label: 'Sandbox cells', title: 'Cells that reached the Match goal, of the cells tried. Worked out by the server.' },
  { key: 'best_match', label: 'Best Match', title: 'Highest Match on one Sandbox cell' },
  { key: 'verified_edits', label: 'Edits', title: 'Merges and cuts the graph server confirmed are theirs' },
  { key: 'days', label: 'Days', title: 'Days active, between the class dates' },
];
async function save() {
  const f: any = { tutorials: form.value.tutorials, cells: form.value.cells, match: form.value.match, note: form.value.note, ranking: form.value.ranking };
  if (page.value?.role === 'admin') Object.assign(f, { chat: form.value.chat, seats: form.value.seats, domain: form.value.domain });
  const id = page.value!.class.id;
  if (await run('save', () => callClasses('class.update', { id, fields: f }))) { editing.value = false; await open(id); note.value = 'Saved.'; }
}
async function newLink() {
  if (page.value!.class.hasLink && !window.confirm('Make a new link? The old one stops working.')) return;
  const out = await run('link', () => callClasses<{ code: string }>('class.link', { id: page.value!.class.id }));
  if (out) { link.value = joinLink(out.code); page.value!.class.hasLink = true; copied.value = false; }
}
async function copyLink() { try { await navigator.clipboard.writeText(link.value); copied.value = true; } catch { /* select and copy by hand */ } }
async function stopLink() { if (await run('stop', () => callClasses('class.stopLink', { id: page.value!.class.id }))) { page.value!.class.hasLink = false; link.value = ''; } }
async function act(action: 'remove' | 'restore', s: { user_id: string; name: string }) {
  if (action === 'remove' && !window.confirm(`Take ${s.name} out of this class?`)) return;
  const id = page.value!.class.id;
  if (await run(action, () => callClasses(`class.${action}`, { id, userId: s.user_id }))) await open(id, true);
}
async function leave() {
  if (!window.confirm('Leave this class? Your teacher will no longer see your work. Your Pyr account stays.')) return;
  if (await run('leave', () => callClasses('class.leave', { id: page.value!.class.id }))) { await loadClassState(); emit('hide'); }
}
async function close() {
  if (!window.confirm('Close this class? Nobody can join, and the list is deleted 30 days after the end date.')) return;
  const id = page.value!.class.id;
  if (await run('close', () => callClasses('class.close', { id }))) await open(id, true);
}
function download() {
  const url = URL.createObjectURL(new Blob(['﻿' + classCsv(page.value!)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'pyr-class.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ── Admins ──
const admin = ref<any>(null);
const approve = ref<Record<number, { name: string; seats: number; domain: string }>>({});
async function loadAdmin() {
  const d = await run('admin', () => callClasses('class.admin'));
  if (!d) return;
  admin.value = d; view.value = 'admin';
  for (const r of d.requests) if (!approve.value[r.id]) { const dom = String(r.teacher_email).split('@')[1] || ''; approve.value[r.id] = { name: '', seats: r.size, domain: /^(gmail|outlook|hotmail|yahoo|icloud)\./.test(dom) ? '' : dom }; }
}
async function decide(r: any, yes: boolean) {
  const a = approve.value[r.id];
  if (!yes && !window.confirm('Decline this request?')) return;
  const out = await run('decide', () => callClasses(yes ? 'class.approve' : 'class.decline', { requestId: r.id, ...(yes ? a : {}) }));
  if (out) { await loadAdmin(); note.value = yes ? `${out.name} is ready. ${out.teacherEmail} is let in: write to them, then they sign in and make the class link.` : 'Declined.'; }
}

function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !busy.value) emit('hide'); }
onMounted(() => {
  document.addEventListener('keydown', onKey);
  if (props.start === 'join') { view.value = 'join'; if (signedIn.value) void loadPreview(); }
  else if (props.start === 'admin') void loadAdmin();
  else if (classState.classes.length) void open(classState.classes[0].id);
});
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div class="nge-cls-back" @mousedown.self="emit('hide')">
      <section class="nge-cls" :class="{ 'nge-cls--small': view === 'join' }" role="dialog" aria-modal="true" aria-label="Class">
        <header class="nge-cls-head">
          <button v-if="view === 'class' && page?.role === 'admin'" class="nge-cls-btn" @click="loadAdmin">← All classes</button>
          <div>
            <h2>{{ view === 'join' ? 'Join a class' : view === 'admin' ? 'Classes' : page?.class.name || 'Class' }}</h2>
            <p v-if="view === 'class' && page" class="nge-cls-sub">{{ page.class.school }} · {{ fmtDay(page.class.starts) }} to {{ fmtDay(page.class.ends) }}<span v-if="page.class.status === 'closed'"> · closed</span></p>
          </div>
          <span v-if="demoAs" class="nge-cls-demo">Sample data</span>
          <button class="nge-cls-x" aria-label="Close" @click="emit('hide')">×</button>
        </header>
        <p v-if="error" class="nge-cls-err" role="alert">{{ error }}</p>
        <p v-if="note" class="nge-cls-ok" role="status">{{ note }}</p>

        <!-- Join -->
        <template v-if="view === 'join'">
          <p v-if="!signedIn" class="nge-cls-p">Sign in with Google first. Your class link is kept.</p>
          <template v-else-if="preview">
            <p class="nge-cls-big">{{ preview.name }}</p>
            <p class="nge-cls-sub">{{ preview.school }} · {{ fmtDay(preview.starts) }} to {{ fmtDay(preview.ends) }}</p>
            <p class="nge-cls-p">Your teacher will see your Pyr username and what you do in Pyr between these dates. <button class="nge-cls-i" :aria-expanded="more" aria-label="More about this" @click="more = !more">i</button></p>
            <ul v-if="more" class="nge-cls-list">
              <li>They see tutorials, Sandbox cells, Match, edits and days active. Never your email.</li>
              <li>{{ preview.ranking ? 'Classmates can see a top 10: username and Sandbox cells.' : 'Classmates do not see your numbers.' }}</li>
              <li>Pyr usernames and edits are public, as for every player. Choose one that is not your real name if you like.</li>
              <li>You can leave at any time. The class list is deleted 30 days after the end date. Your account stays.</li>
              <li v-if="preview.domain">Sign in with your {{ preview.domain }} account.</li>
            </ul>
            <label class="nge-cls-check"><input type="checkbox" v-model="adult" /> I am 18 or older.</label>
            <label class="nge-cls-check"><input type="checkbox" v-model="agree" /> <span>My teacher may see this, and I agree to the <a href="https://connectome.quest/terms/" target="_blank" rel="noopener">Terms and Principles</a>.</span></label>
            <div class="nge-cls-row">
              <button class="nge-cls-btn nge-cls-btn--go" :disabled="!adult || !agree || !!busy" @click="join">{{ busy === 'join' ? 'Joining…' : 'Join class' }}</button>
              <button class="nge-cls-btn" @click="forgetJoin(); emit('hide')">Not now</button>
            </div>
          </template>
          <p v-else-if="busy" class="nge-cls-p">Looking up your class…</p>
        </template>

        <!-- A class -->
        <template v-else-if="view === 'class' && page">
          <nav v-if="classState.classes.length > 1 && page.role !== 'admin'" class="nge-cls-row">
            <button v-for="c in classState.classes" :key="c.id" class="nge-cls-btn" :class="{ 'nge-cls-btn--on': c.id === page.class.id }" @click="open(c.id)">{{ c.name }}</button>
          </nav>
          <div class="nge-cls-stats">
            <div><b>{{ page.totals.met }} of {{ page.totals.students }}</b><span>met the goal</span></div>
            <div><b>{{ page.totals.cells }}</b><span>Sandbox cells</span></div>
            <div><b>{{ page.totals.tutorials }}</b><span>tutorials</span></div>
            <div><b>{{ page.totals.edits.toLocaleString('en-US') }}</b><span>edits</span></div>
          </div>
          <p class="nge-cls-goal">Goal: {{ page.class.goal.tutorials }} tutorials and {{ page.class.goal.cells }} Sandbox cells at {{ page.class.goal.match }}% Match or better</p>
          <p v-if="page.class.note" class="nge-cls-note">{{ page.class.note }}</p>

          <template v-if="!staff">
            <div v-if="page.mine" class="nge-cls-mine" :class="{ 'nge-cls-mine--met': page.mine.met }">
              <p class="nge-cls-big">{{ page.mine.met ? 'You met the goal!' : 'Your progress' }}</p>
              <div class="nge-cls-bar"><span>Tutorials</span><i><em :style="{ width: Math.min(100, 100 * page.mine.tutorials / Math.max(1, page.class.goal.tutorials)) + '%' }"></em></i><b>{{ page.mine.tutorials }} of {{ page.class.goal.tutorials }}</b></div>
              <div class="nge-cls-bar"><span>Sandbox cells</span><i><em :style="{ width: Math.min(100, 100 * page.mine.cells_ok / Math.max(1, page.class.goal.cells)) + '%' }"></em></i><b>{{ page.mine.cells_ok }} of {{ page.class.goal.cells }}</b></div>
              <p class="nge-cls-sub">Best Match {{ page.mine.best_match }}% · {{ page.mine.verified_edits }} edits · {{ page.mine.days }} {{ page.mine.days === 1 ? 'day' : 'days' }} active</p>
            </div>
            <template v-if="page.ranking?.length">
              <h3>Class top 10</h3>
              <ol class="nge-cls-top"><li v-for="r in page.ranking" :key="r.name" :class="{ 'nge-cls-me': r.name === page.mine?.name }"><span>{{ r.name }}</span><b>{{ r.cells }}</b></li></ol>
            </template>
            <div class="nge-cls-row"><button class="nge-cls-btn" @click="leave">Leave class</button></div>
          </template>

          <template v-else>
            <div class="nge-cls-row">
              <button class="nge-cls-btn nge-cls-btn--go" :disabled="!!busy || page.class.status !== 'open'" @click="newLink">{{ page.class.hasLink ? 'New class link' : 'Make a class link' }}</button>
              <button v-if="page.class.hasLink" class="nge-cls-btn" @click="stopLink">Stop the link</button>
              <button class="nge-cls-btn" @click="editing = !editing" :aria-expanded="editing">Goal and settings</button>
              <button class="nge-cls-btn" @click="download">Download CSV</button>
              <button class="nge-cls-btn" :disabled="!!busy" @click="open(page.class.id, true)">{{ busy === 'refresh' ? 'Refreshing…' : 'Refresh' }}</button>
              <span class="nge-cls-sub nge-cls-right">As of {{ when(page.at) }} · {{ page.totals.students }} of {{ page.class.seats }} seats</span>
            </div>
            <div v-if="link" class="nge-cls-linkbox">
              <input readonly :value="link" aria-label="Class link" @focus="$event.target.select()" />
              <button class="nge-cls-btn" @click="copyLink">{{ copied ? 'Copied' : 'Copy' }}</button>
              <p class="nge-cls-sub">Shown once. Post it where only your students can see it.</p>
            </div>
            <form v-if="editing" class="nge-cls-form" @submit.prevent="save">
              <label>Tutorials <input type="number" min="0" max="20" v-model.number="form.tutorials" /></label>
              <label>Sandbox cells <input type="number" min="0" max="100" v-model.number="form.cells" /></label>
              <label>Match at least, % <input type="number" min="0" max="100" v-model.number="form.match" /></label>
              <label class="nge-cls-wide">Note to the class <textarea rows="2" maxlength="600" v-model="form.note"></textarea></label>
              <label class="nge-cls-check nge-cls-wide"><input type="checkbox" v-model="form.ranking" /> Show classmates a top 10</label>
              <template v-if="page.role === 'admin'">
                <label>Seats <input type="number" min="1" max="300" v-model.number="form.seats" /></label>
                <label>School email ending <input v-model="form.domain" placeholder="school.edu" /></label>
                <label class="nge-cls-check nge-cls-wide"><input type="checkbox" v-model="form.chat" /> Students may post in chat</label>
              </template>
              <div class="nge-cls-row nge-cls-wide"><button class="nge-cls-btn nge-cls-btn--go" :disabled="!!busy">Save</button>
                <button v-if="page.class.status === 'open'" type="button" class="nge-cls-btn nge-cls-btn--end" @click="close">Close class</button></div>
            </form>
            <div class="nge-cls-scroll">
              <table class="nge-cls-table">
                <thead><tr><th v-for="c in COLS" :key="c.key" :title="c.title" :aria-sort="sortBy === c.key ? 'descending' : 'none'"><button @click="sortBy = c.key">{{ c.label }}{{ sortBy === c.key ? ' ▾' : '' }}</button></th><th>Last active</th><th title="Worth a look. Never counted against a student by itself.">Check</th><th></th></tr></thead>
                <tbody>
                  <tr v-for="s in rows" :key="s.user_id">
                    <td><span v-if="s.met" class="nge-cls-tick" title="Met the goal">✓</span>{{ s.name }}</td>
                    <td>{{ s.tutorials }} <small>{{ s.tutorial_minutes }} min</small></td>
                    <td>{{ s.cells_ok }} <small>of {{ s.cells_tried }}</small></td>
                    <td>{{ s.best_match }}%</td>
                    <td>{{ s.verified_edits }}</td>
                    <td>{{ s.days }}</td>
                    <td>{{ when(s.last_at) }}</td>
                    <td><span v-if="s.flags.length" class="nge-cls-flag" :title="s.flags.map(f => FLAGS[f] || f).join('. ')">Look</span></td>
                    <td><button class="nge-cls-mini" :title="`Take ${s.name} out of this class`" @click="act('remove', s)">Remove</button></td>
                  </tr>
                  <tr v-if="!rows.length"><td :colspan="9">Nobody has joined yet. Share the class link.</td></tr>
                </tbody>
              </table>
            </div>
            <p v-if="page.removed?.length" class="nge-cls-sub">Removed: <button v-for="r in page.removed" :key="r.user_id" class="nge-cls-mini" :title="`Let ${r.name} back in`" @click="act('restore', r)">{{ r.name }} ↩</button></p>
          </template>
        </template>

        <!-- Admins -->
        <template v-else-if="view === 'admin' && admin">
          <h3>Requests ({{ admin.requests.length }})</h3>
          <p v-if="!admin.requests.length" class="nge-cls-p">None waiting.</p>
          <article v-for="r in admin.requests" :key="r.id" class="nge-cls-card">
            <p><b>{{ r.teacher_name }}</b>, {{ r.school }} · {{ r.teacher_email }}</p>
            <p class="nge-cls-sub">{{ r.size }} students · {{ fmtDay(r.starts_on) }} to {{ fmtDay(r.ends_on) }}</p>
            <p v-if="r.counts || r.note" class="nge-cls-note">{{ [r.counts, r.note].filter(Boolean).join('\n') }}</p>
            <div class="nge-cls-form">
              <label>Class name <input v-model="approve[r.id].name" maxlength="80" placeholder="Intro Biology, Spring" /></label>
              <label>Seats <input type="number" min="1" max="300" v-model.number="approve[r.id].seats" /></label>
              <label>School email ending <input v-model="approve[r.id].domain" placeholder="school.edu" /></label>
            </div>
            <div class="nge-cls-row"><button class="nge-cls-btn nge-cls-btn--go" :disabled="!!busy || approve[r.id].name.trim().length < 3" @click="decide(r, true)">Approve</button><button class="nge-cls-btn" :disabled="!!busy" @click="decide(r, false)">Decline</button></div>
          </article>
          <h3>Classes ({{ admin.classes.length }})</h3>
          <button v-for="c in admin.classes" :key="c.id" class="nge-cls-card nge-cls-card--btn" @click="open(c.id)"><b>{{ c.name }}</b> {{ c.school }} · {{ fmtDay(c.starts_on) }} to {{ fmtDay(c.ends_on) }} · {{ c.seats }} seats · {{ c.status }}</button>
        </template>
        <p v-else-if="busy" class="nge-cls-p">Loading…</p>
        <p v-else-if="view === 'pick' && !error" class="nge-cls-p">You are not in a class.</p>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
/* Above the phone's welcome sheet (10500) and the beta popup (10001). */
.nge-cls-back { position: fixed; inset: 0; z-index: 10550; background: rgba(2, 8, 20, 0.72); display: flex; align-items: center; justify-content: center; padding: 12px; box-sizing: border-box; }
.nge-cls { width: min(1080px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 18px 22px 22px; background: rgba(6, 14, 32, 0.98); border: 1px solid rgba(90, 170, 255, 0.45); border-radius: 14px; color: #dce8fa; font: 15px/1.45 'Inter', 'Segoe UI', sans-serif; box-shadow: 0 10px 50px rgba(0, 60, 160, 0.35); }
.nge-cls--small { width: min(500px, 100%); }
.nge-cls-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 10px; }
.nge-cls h2 { margin: 0; font-size: 21px; font-weight: 600; color: #8cc8ff; }
.nge-cls h3 { margin: 16px 0 8px; font-size: 16px; font-weight: 600; color: #8cc8ff; }
.nge-cls p { margin: 6px 0; }
.nge-cls-demo { margin-left: auto; font-size: 13px; color: #aee0ff; border: 1px dashed rgba(140, 200, 255, 0.6); border-radius: 6px; padding: 2px 8px; white-space: nowrap; }
.nge-cls-x { margin-left: auto; background: none; border: none; color: rgba(255, 255, 255, 0.65); font-size: 26px; line-height: 1; cursor: pointer; padding: 0 4px; }
.nge-cls-demo + .nge-cls-x { margin-left: 0; }
.nge-cls-x:hover { color: #fff; }
.nge-cls-sub { font-size: 14px; color: rgba(210, 226, 250, 0.75); }
.nge-cls-big { font-size: 19px; font-weight: 600; color: #fff; }
.nge-cls-goal { color: #bfe0ff; }
.nge-cls-err { color: #ffb3c1; border: 1px solid rgba(255, 120, 150, 0.5); border-radius: 8px; padding: 8px 10px; }
.nge-cls-ok { color: #a6f0d8; border: 1px solid rgba(100, 230, 190, 0.45); border-radius: 8px; padding: 8px 10px; }
.nge-cls-note { white-space: pre-wrap; overflow-wrap: anywhere; border-left: 2px solid rgba(90, 170, 255, 0.6); padding: 2px 10px; color: #e9f2ff; }
.nge-cls-list { margin: 4px 0 8px; padding-left: 20px; font-size: 14px; color: rgba(220, 234, 252, 0.85); }
.nge-cls-i { width: 20px; height: 20px; border-radius: 50%; border: 1px solid rgba(140, 200, 255, 0.7); background: none; color: #8cc8ff; font: italic 13px Georgia, serif; cursor: pointer; padding: 0; }
.nge-cls-check { display: flex; gap: 8px; align-items: flex-start; margin: 8px 0; }
.nge-cls-check input { margin-top: 4px; accent-color: #3d9bff; }
.nge-cls a { color: #8cc8ff; }
.nge-cls-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0; }
.nge-cls-right { margin-left: auto; }
.nge-cls-btn { font: inherit; font-size: 14px; color: #dce8fa; background: rgba(60, 140, 255, 0.1); border: 1px solid rgba(90, 170, 255, 0.4); border-radius: 8px; padding: 6px 13px; cursor: pointer; }
.nge-cls-btn:hover:not(:disabled) { border-color: #8cc8ff; color: #fff; }
.nge-cls-btn:disabled { opacity: 0.45; cursor: default; }
.nge-cls-btn--go { background: #1f6fe0; border-color: #4a9bff; color: #fff; font-weight: 600; }
.nge-cls-btn--on { border-color: #8cc8ff; color: #fff; background: rgba(60, 140, 255, 0.3); }
.nge-cls-btn--end { margin-left: auto; }
.nge-cls-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin: 10px 0; }
.nge-cls-stats div { border: 1px solid rgba(90, 170, 255, 0.28); border-radius: 10px; padding: 9px 12px; background: rgba(40, 110, 220, 0.1); }
.nge-cls-stats b { display: block; font-size: 21px; color: #fff; font-variant-numeric: tabular-nums; }
.nge-cls-stats span { font-size: 13px; color: rgba(210, 226, 250, 0.75); }
.nge-cls-mine { border: 1px solid rgba(90, 170, 255, 0.4); border-radius: 10px; padding: 10px 14px; margin: 12px 0; }
.nge-cls-mine--met { border-color: rgba(100, 230, 190, 0.7); }
.nge-cls-bar { display: grid; grid-template-columns: 110px 1fr 70px; gap: 10px; align-items: center; margin: 6px 0; }
.nge-cls-bar i { height: 9px; border-radius: 5px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
.nge-cls-bar em { display: block; height: 100%; background: linear-gradient(90deg, #2d86ff, #6fd3ff); border-radius: 5px; }
.nge-cls-bar b { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
.nge-cls-top { margin: 0; padding-left: 28px; max-width: 360px; }
.nge-cls-top li span { display: inline-block; min-width: 200px; }
.nge-cls-me { color: #8cc8ff; font-weight: 600; }
.nge-cls-linkbox { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; border: 1px solid rgba(90, 170, 255, 0.5); border-radius: 10px; padding: 10px; }
.nge-cls-linkbox input { flex: 1; min-width: 200px; }
.nge-cls-linkbox p { flex-basis: 100%; margin: 0; }
.nge-cls input:not([type=checkbox]), .nge-cls textarea { font: inherit; font-size: 14px; color: #fff; background: rgba(0, 20, 50, 0.7); border: 1px solid rgba(90, 170, 255, 0.4); border-radius: 7px; padding: 6px 9px; box-sizing: border-box; }
.nge-cls-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px 14px; margin: 10px 0; }
.nge-cls-form label:not(.nge-cls-check) { display: flex; flex-direction: column; gap: 3px; font-size: 14px; color: rgba(210, 226, 250, 0.85); }
.nge-cls-wide { grid-column: 1 / -1; }
.nge-cls-scroll { overflow-x: auto; }
.nge-cls-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.nge-cls-table th, .nge-cls-table td { text-align: left; padding: 6px 10px; border-bottom: 1px solid rgba(90, 170, 255, 0.16); white-space: nowrap; font-variant-numeric: tabular-nums; }
.nge-cls-table th { color: #8cc8ff; font-weight: 600; }
.nge-cls-table th button { all: unset; cursor: pointer; }
.nge-cls-table th button:focus-visible { outline: 2px solid #8cc8ff; border-radius: 3px; }
.nge-cls-table small { color: rgba(210, 226, 250, 0.6); font-size: 12.5px; }
.nge-cls-tick { color: #6fe6c0; margin-right: 6px; }
.nge-cls-flag { border: 1px solid rgba(245, 220, 110, 0.65); color: #f7e39a; border-radius: 6px; padding: 0 7px; cursor: help; }
.nge-cls-mini { font: inherit; font-size: 13px; background: none; border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 6px; color: rgba(220, 234, 252, 0.75); padding: 0 8px; cursor: pointer; margin-right: 4px; }
.nge-cls-mini:hover { color: #fff; border-color: rgba(255, 255, 255, 0.5); }
.nge-cls-card { display: block; width: 100%; box-sizing: border-box; text-align: left; border: 1px solid rgba(90, 170, 255, 0.35); border-radius: 10px; padding: 10px 14px; margin: 8px 0; background: rgba(40, 110, 220, 0.07); }
.nge-cls-card--btn { font: inherit; color: inherit; cursor: pointer; }
.nge-cls-card--btn:hover { border-color: #8cc8ff; }
@media (max-width: 600px) { .nge-cls { padding: 14px; } .nge-cls-bar { grid-template-columns: 1fr 70px; } .nge-cls-bar i { grid-column: 1 / -1; grid-row: 2; } .nge-cls-right { margin-left: 0; } }
</style>
