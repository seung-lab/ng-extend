<script setup lang="ts">
/**
 * Race the Lab (Ames 2026-11-30): the card for the 18 ganglion cells the
 * Princeton Tracers get on Wednesday. Opened by `nge:open-race-the-lab`
 * (the Play card's banner, the test panel). Each cell is open, being
 * completed by someone, or completed and named for who did it. See
 * src/data/race-the-lab.ts.
 */
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { supabase } from '../supabase';
import { useProofreadingBackendStore, useCellHistoryStore } from '../store';
import { DATASETS, switchToDataset } from '../datasets';
import { datasetHere } from '../util/play';
import { getCellStatus, activeCaveServer } from '../widgets/lightbulb_service';
import { ON_TEST_SITE } from '../hunt';
import { RACE_NAME, RACE_DATASET, RACE_ENDS, RACE_FROM, RACE_CELLS, raceClaimToOpen, type RaceCell } from '../data/race-the-lab';
import { getRootFromSupervoxel, isLatestRoots, latestDescendants } from '../widgets/pcg_service';
import { nicknameOf, nicknameKeyOf, setNickname, ensureNicknames, NICKNAME_MAX } from '../util/nicknames';
import nurroArt from '../../static/nurro/nurro-super-v2.png';
import ConfettiCelebration from './ConfettiCelebration.vue';
import { FLIGHT_SVG } from '../data/toolbar-icons';
import { showScienceFair, endScienceFair, scienceFairOpen, scienceFairLink } from '../util/science_fair_tour';
import { openInNewTab } from '../util/new_tab';
import { team, startRaceTeam, joinRaceTeam, raceRoomOf } from '../util/team_session';

const backend = useProofreadingBackendStore();
const history = useCellHistoryStore();
const open = ref(false);
const AFTER_SWITCH = 'nge-race-after-switch';
const FAIR_TRIES = 'nge-race-fair-tries';
/** Until the camera and the side panel have held still for 2.5 s (at most 15 s). */
async function viewSettled(anyDataset = false) {
  let last = '', since = Date.now();
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const v = (window as any).viewer;
    let k = '';
    try { k = JSON.stringify([Array.from(v.navigationState.position.value as Float32Array).map(x => Math.round(x)), Math.round(v.projectionScale.value), !!v.selectedLayer?.visible, v.layout?.toJSON?.()]); } catch { /* not yet */ }
    if (k !== last) { last = k; since = Date.now(); } else if (k && (anyDataset || onRetina()) && Date.now() - since > 2500) return;
    await new Promise(r => setTimeout(r, 300));
  }
}

interface Row extends RaceCell { n: number; taskId: number | null; state: 'open' | 'held' | 'done'; who: string; holder: string; mine: boolean; type: string; nick: string; segId: string; root: string; mates: string[]; }
interface TaskRow { id: number; segment_id: string; final_segment_id: string | null; status: string; assigned_to: string | null; supervoxel_id?: string | null; }
const tasks = ref<Map<string, TaskRow>>(new Map());
/** The cell type a player gave it in CAVE (Ames: "if player can ID the cell the ID type will show up"), by root. */
const types = ref<Map<string, string>>(new Map());
/** The completer's nickname for their cell, by task (race_the_lab_names). */
const nicks = ref<Map<number, string>>(new Map());
const names = ref<Map<string, string>>(new Map());
/** Each cell's ID now, by the ID Ames listed. Every edit gives a cell a new ID,
 *  so the Nov 30 ones are old for any cell somebody has worked on. */
const current = ref<Map<string, string>>(new Map());
let finding: Promise<void> | null = null;
function findCurrent(): Promise<void> {
  return finding ??= lookUp().catch(() => { /* the last IDs Pyr has */ }).finally(() => { finding = null; });
}
async function lookUp() {
  if (!onRetina()) return;
  const base = (c: RaceCell) => { const t = tasks.value.get(c.listed) || tasks.value.get(c.now); return { t, id: t?.final_segment_id || t?.segment_id || c.now }; };
  const latest = await isLatestRoots(RACE_CELLS.map(c => base(c).id));
  const out = new Map<string, string>();
  await Promise.all(RACE_CELLS.map(async c => {
    const { t, id } = base(c);
    if (latest?.get(id)) { out.set(c.listed, id); return; }
    const ends = await latestDescendants(id);
    if (ends?.length === 1) { out.set(c.listed, ends[0]); return; }
    // Cut into pieces: the one its claim is anchored in.
    const here = ends?.length && t?.supervoxel_id ? await getRootFromSupervoxel(t.supervoxel_id) : null;
    if (here && ends!.includes(here)) out.set(c.listed, here);
  }));
  current.value = out;
}
/** Never hold a click up for long. */
const soon = () => Promise.race([findCurrent(), new Promise<void>(res => setTimeout(res, 2500))]);
const loaded = ref(false);
/** No tasks yet (before supabase-race-the-lab.sql): a test site shows how it
 *  will look, with made-up progress. */
const askedPreview = ON_TEST_SITE && /[?&]racepreview\b/.test(location.search);
const preview = computed(() => loaded.value && (tasks.value.size === 0 || askedPreview));
const PREVIEW: Record<number, ['held' | 'done', string, string, string]> = { 2: ['done', 'Nseraf', 'ON alpha', 'Sparkle'], 5: ['done', 'kfay', '', ''], 9: ['held', 'azurejay', '', ''], 13: ['done', 'Annkri', 'J-RGC', 'Old Faithful'] };

const rows = computed<Row[]>(() => RACE_CELLS.map((c, i) => {
  const n = i + 1;
  if (preview.value) {
    const p = PREVIEW[n];
    return { ...c, n, taskId: null, state: p ? p[0] : 'open', who: p ? p[1] : '', holder: '', mine: false, type: p ? p[2] : '', nick: p ? p[3] : '', segId: c.now, root: c.now, mates: n === 13 ? ['Nseraf', 'kfay'] : [] };
  }
  const t = tasks.value.get(c.listed) || tasks.value.get(c.now);
  const state = !t ? 'open' : t.status === 'completed' ? 'done' : (t.status === 'assigned' || t.status === 'in_progress') ? 'held' : 'open';
  const who = t?.assigned_to ? names.value.get(t.assigned_to) || 'a player' : '';
  const root = current.value.get(c.listed) || t?.final_segment_id || c.now;
  const mine = !!t?.assigned_to && t.assigned_to === backend.userId;
  // Your own nickname shows at once, from this browser; everyone else's once the server has it.
  const own = mine ? ownName(t!.segment_id, root, c) : '';
  const mates = (teams.value.get(raceRoomOf(c.listed)) || []).filter(x => x !== who);
  return { ...c, n, taskId: t?.id ?? null, state, who, holder: t?.assigned_to || '', mine, type: types.value.get(root) || '', nick: own || (t && nicks.value.get(t.id)) || '', segId: t?.segment_id || c.now, root, mates };
}));
function ownName(segId: string, root: string, c: RaceCell): string {
  for (const id of [segId, root, c.now, c.listed]) { const n = nicknameOf(id); if (n) return n; }
  return history.cells.find(h => h.segId === root || h.segId === c.now)?.nickname || '';
}
/** Naming your own cell here (Ames 2026-12-01: "Aren't the players supposed to
 *  be able to nickname these cells?"): the same nickname as the Complete form's. */
const naming = ref(0);
const nameText = ref('');
const nameBusy = ref(false);
async function startNaming(r: Row) {
  naming.value = r.n; nameText.value = r.nick; note.value = '';
  await nextTick();
  const el = document.querySelector<HTMLInputElement>('.nge-race-nameinput');
  el?.focus(); el?.select();
}
async function saveName(r: Row) {
  if (naming.value !== r.n || nameBusy.value) return;
  const name = nameText.value.replace(/\s+/g, ' ').trim();
  if (name === r.nick) { naming.value = 0; return; }
  nameBusy.value = true;
  try {
    const key = [r.segId, r.root, r.now, r.listed].map(id => nicknameKeyOf(id)).find(Boolean) || r.segId;
    const ok = await setNickname(key, name, { ids: [r.segId, r.root], dataset: RACE_DATASET });
    for (const h of history.cells) if (h.segId === r.root || h.segId === r.now) h.nickname = name || undefined;
    if (r.taskId != null) { const m = new Map(nicks.value); m.delete(r.taskId); nicks.value = m; }
    naming.value = 0;
    if (!ok) note.value = 'Pyr could not reach the server, so this name is only in this browser for now.';
  } finally { nameBusy.value = false; }
}
/** Fits the card (Ames 2026-12-01): "Starburst Amacrine Cell" says "Starburst Amacrine". */
const shortType = (t: string) => t.replace(/ cell\b/i, '');
/** The race is over: the card shows the results (a test site can ask for them
 *  early with ?raceresults). */
const askedResults = ON_TEST_SITE && /[?&]raceresults\b/.test(location.search);
const ended = computed(() => askedResults || now.value >= RACE_ENDS);
const confetti = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
const done = computed(() => rows.value.filter(r => r.state === 'done').length);
const left = computed(() => rows.value.filter(r => r.state === 'open').length);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | undefined;
const countdown = computed(() => {
  const ms = RACE_ENDS - now.value;
  if (ms <= 0) return 'The class has these cells now';
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60;
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : `${h}h ${m}m left`;
});

async function load() {
  try {
    const ids = RACE_CELLS.flatMap(c => [c.listed, c.now]);
    const { data, error } = await supabase.from('proofreading_tasks').select('id,segment_id,final_segment_id,status,assigned_to,supervoxel_id')
      .eq('dataset', RACE_DATASET).eq('quest_category', RACE_NAME).in('segment_id', [...new Set(ids)]);
    const m = new Map<string, TaskRow>();
    if (!error) for (const t of (data || []) as any[]) m.set(String(t.segment_id), t);
    tasks.value = m;
    const who = [...new Set([...m.values()].map(t => t.assigned_to).filter((x): x is string => !!x))];
    if (who.length) {
      const { data: us } = await supabase.from('users').select('id,display_name,username').in('id', who);
      names.value = new Map(((us || []) as any[]).map(u => [u.id, u.display_name || u.username || 'a player']));
    }
  } catch { tasks.value = new Map(); }
  loaded.value = true;
  void loadNames();
  void loadTeams();
  void findCurrent().then(loadTypes);
}
async function loadNames() {
  try {
    const { data, error } = await supabase.rpc('race_the_lab_names');
    if (!error) nicks.value = new Map(((data || []) as any[]).filter(r => r.nickname).map(r => [Number(r.task_id), String(r.nickname)]));
  } catch { /* before supabase-race-the-lab-names.sql */ }
}
/** Who raced each cell as a team (Race Team, Ames 2026-12-02), by race room:
 *  each teammate's credit for the completed cell is kept with the room's name. */
const teams = ref<Map<string, string[]>>(new Map());
async function loadTeams() {
  try {
    const { data, error } = await supabase.from('edit_log').select('user_id,metadata')
      .eq('operation', 'mark_complete').like('metadata->>team_room', 'race-%').limit(500);
    if (error || !data?.length) return;
    const ids = [...new Set((data as any[]).map(d => d.user_id).filter(Boolean))];
    const { data: us } = await supabase.from('users').select('id,display_name,username').in('id', ids);
    const name = new Map(((us || []) as any[]).map(u => [u.id, u.display_name || u.username || 'a player']));
    const out = new Map<string, string[]>();
    for (const d of data as any[]) {
      const room = String(d.metadata?.team_room || ''), who = name.get(d.user_id);
      if (!room || !who) continue;
      const list = out.get(room) || [];
      if (!list.includes(who)) list.push(who);
      out.set(room, list);
    }
    teams.value = out;
  } catch { /* named without their teams */ }
}

/** Cell types from CAVE: only on Retina, where the viewer reads its tables. */
async function loadTypes() {
  if (!onRetina()) return;
  const roots = rows.value.map(r => r.root);
  const out = new Map(types.value);
  await Promise.all(roots.map(async root => {
    try { const st = await getCellStatus(activeCaveServer(), root); if (st?.cellType) out.set(root, st.cellType); } catch { /* */ }
  }));
  types.value = out;
}

const onRetina = () => datasetHere()?.id === RACE_DATASET;
const busy = ref(0);
const note = ref('');
/** True while this tab is finishing a race step it was opened for: it then
 *  goes to Retina itself, never opening yet another tab. */
let landing = false;
/** Off Retina: go there first, and do the rest when the page is back. From a
 *  click on another dataset that is a new tab, so the work here stays put
 *  (annkri, report 673; Ames 2026-12-02: "Yes, new tab"). */
async function toRetina(after: string): Promise<boolean> {
  if (onRetina()) return false;
  const ds = DATASETS.find(d => d.id === RACE_DATASET);
  if (!ds) return true;
  const url = after === 'all' ? scienceFairLink() : `${location.origin}${location.pathname}?racelab=${encodeURIComponent(after)}`;
  if (!landing && openInNewTab(url)) { open.value = false; return true; }
  try { sessionStorage.setItem(AFTER_SWITCH, after); } catch { /* */ }
  open.value = false;
  await switchToDataset(ds);
  return true;
}
/** Jump (Ames 2026-11-30: "if they want to see before claiming"): fly to the cell, take nothing. */
async function jumpTo(r: Row) {
  note.value = '';
  if (await toRetina('j' + r.n)) return;
  open.value = false;
  if (!current.value.has(r.listed)) await soon();
  history.jumpToCell(rows.value[r.n - 1].root, r.point);
}
async function mapIt(r: Row) {
  note.value = '';
  if (await toRetina(String(r.n))) return;
  busy.value = r.n;
  try {
    if (r.state === 'open' && r.taskId != null) {
      if (!backend.userId) { note.value = 'Sign in to take a cell.'; return; }
      const ok = await backend.claimTask(r.taskId);
      if (!ok) { note.value = backend.error || 'Could not take this cell.'; return; }
      await load();
    } else if (r.state === 'open' && preview.value) {
      note.value = 'Preview: on the live site this takes the cell for you. Here it only flies you to it.';
    }
    if (r.taskId != null && (r.mine || r.state === 'open')) {
      // The claim's row, as yours, before the Cell Library looks for it: it was
      // not in My Cells and nothing jumped (Nseraf, report 659).
      await backend.loadTasks(RACE_DATASET).catch(() => null);
      await backend.findTasks(RACE_DATASET, [r.now]).catch(() => null);
      // The Cell Library opens it as your working claim, as its own ↗ does:
      // saves the cell you were on, then shows this one, marked Active.
      open.value = false;
      raceClaimToOpen.taskId = r.taskId;
      document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } }));
      document.dispatchEvent(new Event('nge:race-claim'));
    } else history.jumpToCell(r.root, r.point);
  } finally { busy.value = 0; }
}

/** Race as a team (Ames 2026-12-02): take the cell as Map it does, and open a
 *  team on it that others join from this card. */
async function raceAsTeam(r: Row) {
  note.value = '';
  if (await toRetina('t' + r.n)) return;
  await mapIt(r);
  const now = rows.value[r.n - 1];
  if (now?.mine || preview.value) await startRaceTeam({ n: r.n, label: r.nick || `Mystery Cell ${r.n}`, listed: r.listed });
}
/** Join the team (Ames 2026-12-02, "a join the team button here that would let
 *  them jump in to work together"): the player holding the cell is asked in
 *  their game, and once they say yes this player's view goes to the cell. */
async function joinTeam(r: Row) {
  note.value = '';
  if (!backend.userId) { note.value = 'Sign in to join a race team.'; return; }
  if (!r.holder) { note.value = 'Preview: on the live site this asks the player on this cell to let you join.'; return; }
  if (await toRetina('k' + r.n)) return;
  open.value = false;
  // Off to the cell at once; the team's marks and its newest ID arrive once they say yes.
  if (!current.value.has(r.listed)) await soon();
  history.jumpToCell(rows.value[r.n - 1].root, r.point);
  await joinRaceTeam({ n: r.n, label: r.nick || `Mystery Cell ${r.n}`, listed: r.listed }, { id: r.holder, name: r.who });
}
const onMyTeam = (r: Row) => team.room === raceRoomOf(r.listed);

/** All 18 at once (Ames 2026-12-01: "an 'open all the science fair cells' type
 *  button at the top that uses the rocket ship intro ability to drop labels to
 *  put who did what cell plus the cell name and type", "include status:
 *  complete / in progress"): the Starship flies over them and drops a label on
 *  each. See src/util/science_fair_tour.ts. */
const fairBusy = ref(false);
async function showAll() {
  note.value = '';
  if (await toRetina('all')) return;
  fairBusy.value = true;
  try {
    if (!loaded.value) await load();
    await soon();
    if (!types.value.size) await Promise.race([loadTypes(), new Promise<void>(res => setTimeout(res, 3000))]);
    const cells = rows.value.map(r => ({
      n: r.n, root: r.root, point: r.point, name: r.nick || `Mystery Cell ${r.n}`, formerly: r.nick ? `Mystery ${r.n}` : '',
      type: r.type, state: r.state, who: r.state === 'open' ? '' : (r.mine ? 'you' : r.who),
    }));
    open.value = false;
    if (!(await showScienceFair(cells, () => void show()))) { open.value = true; note.value = 'Pyr could not show the cells here. Try again once Retina has loaded.'; }
  } finally { fairBusy.value = false; }
}

/** From the Race the Lab Achievement in a profile: straight to the cells. */
function openFair() { ensureNicknames(); void showAll(); }

/** For Ames: the class list's two parts as comma lists, which Pyr's ID box
 *  takes as they are (Ames 2026-11-30: "needs to include commas so it can be
 *  pasted into pyr"). */
const copied = ref('');
async function copyIds(which: 'fair' | 'rest') {
  await copy(which, rows.value.filter(r => (r.state === 'done') === (which === 'fair')));
}
async function copy(mark: string, which: Row[]) {
  note.value = '';
  if (which.some(r => !current.value.has(r.listed))) await soon();
  const list = which.map(r => rows.value[r.n - 1]);
  try { await navigator.clipboard.writeText(list.map(r => r.root).join(', ')); } catch { return; }
  copied.value = mark; setTimeout(() => { if (copied.value === mark) copied.value = ''; }, 1800);
  const old = preview.value ? [] : list.filter(r => !current.value.has(r.listed));
  if (old.length) note.value = onRetina()
    ? `Copied, but Pyr could not check for a newer ID for ${old.map(r => 'Mystery ' + r.n).join(', ')}.`
    : 'Copied the last IDs Pyr has. Open Retina first to copy the newest ones.';
}

/** Nurro's flight (Ames 2026-12-01: he flies to where the bar stops): held at
 *  the start line until the progress is in, then flown once per opening. */
const flown = ref(false);
async function show() {
  if (scienceFairOpen()) endScienceFair();
  flown.value = false;
  open.value = true; now.value = Date.now(); naming.value = 0;
  ensureNicknames();
  await load();
  setTimeout(() => { flown.value = true; }, 250);
  // congrats!: gold confetti as the results open
  if (ended.value) setTimeout(() => confetti.value?.trigger('gold', 1), 500);
}
onMounted(() => {
  document.addEventListener('nge:open-race-the-lab', show);
  document.addEventListener('nge:open-science-fair', openFair);
  tick = setInterval(() => { now.value = Date.now(); }, 30000);
  // Came from "Map it" on another dataset: open the card on that cell.
  let after = '';
  try { after = sessionStorage.getItem(AFTER_SWITCH) || ''; sessionStorage.removeItem(AFTER_SWITCH); } catch { /* */ }
  // After the switch Pyr lands the player on their own cell (camera in close,
  // the Seg panel open), and that came after the Science Fair had set the view
  // (Ames 2026-12-02, "maybe a bug?": the ship filled the screen). So wait for
  // the view to hold still first.
  // A shared Science Fair link (?sciencefair): straight in, once; the address
  // loses the word so a reload does not open it again.
  // A race step opened in a new tab (?racelab=, from toRetina): on Retina it
  // runs here; off it, this tab goes to Retina and runs it once there.
  const lab = new URLSearchParams(location.search).get('racelab') || '';
  if (lab) {
    try { const u = new URL(location.href); u.searchParams.delete('racelab'); window.history.replaceState(window.history.state, '', u.toString()); } catch { /* */ }
    if (/^[jtk]?d{1,2}$/.test(lab)) {
      landing = true;
      setTimeout(async () => {
        await viewSettled(true);
        while (performance.now() < 12000) await new Promise(r => setTimeout(r, 500));
        await viewSettled(true);
        if (onRetina()) { await runAfter(lab); return; }
        const ds = DATASETS.find(d => d.id === RACE_DATASET);
        try { sessionStorage.setItem(AFTER_SWITCH, lab); } catch { /* */ }
        if (ds) await switchToDataset(ds);
      }, 1500);
    }
  }
  if (/[?&]sciencefair\b/.test(location.search)) {
    try { const u = new URL(location.href); u.searchParams.delete('sciencefair'); window.history.replaceState(window.history.state, '', u.toString()); } catch { /* */ }
    after = 'all';
  }
  // off Retina (a shared link opened in Sandbox, say), showAll goes there first
  // and comes back here with 'all' once the page is on Retina; it waits for the
  // page to settle first, or Pyr's own start up put Sandbox back
  // The wish to see the Science Fair is kept in this tab until it opens, as
  // Pyr's start up can reload the page on the way (two tries, never a loop).
  if (after === 'all') {
    landing = true;
    let tries = 0;
    try { tries = Number(sessionStorage.getItem(FAIR_TRIES) || 0) + 1; sessionStorage.setItem(FAIR_TRIES, String(tries)); sessionStorage.setItem(AFTER_SWITCH, 'all'); } catch { /* */ }
    setTimeout(async () => {
      const done = () => { try { sessionStorage.removeItem(AFTER_SWITCH); sessionStorage.removeItem(FAIR_TRIES); } catch { /* */ } };
      // off Retina, switching while Pyr is still starting up gets undone by its own
      // reload into the kept view, so wait until the page is well settled
      if (!onRetina()) { await viewSettled(true); while (performance.now() < 12000) await new Promise(r => setTimeout(r, 500)); await viewSettled(true); }
      if (onRetina()) { await viewSettled(); if (!onRetina()) return; done(); await load(); ensureNicknames(); await showAll(); return; }
      if (tries > 2) { done(); return; }
      ensureNicknames(); await showAll();    // off Retina: switches there, and the kept wish opens it after
    }, 1500);
  }
  if (after && after !== 'all') { landing = true; setTimeout(() => { void runAfter(after); }, 2500); }
  setTimeout(() => { landing = false; }, 60000);
});
/** A race step kept across a switch to Retina: j jump, t race as a team, k
 *  join a team, a bare number maps the cell. */
async function runAfter(after: string) {
  const kind = /^[jtk]/.test(after) ? after[0] : '', n = Number(kind ? after.slice(1) : after) || 0;
  const jump = kind === 'j';
  if (n) {
    if (kind === 't' || kind === 'k') {
      if (!RACE_CELLS[n - 1] || !onRetina()) return;
      await load();
      const r = rows.value[n - 1];
      if (kind === 'k') await joinTeam(r); else { await show(); await raceAsTeam(r); }
      return;
    }
    if (jump) { if (!RACE_CELLS[n - 1] || !onRetina()) return; await load(); await jumpTo(rows.value[n - 1]); return; }
    await show(); const r = rows.value[n - 1]; if (r && onRetina()) void mapIt(r);
  }
}
onUnmounted(() => { document.removeEventListener('nge:open-race-the-lab', show); document.removeEventListener('nge:open-science-fair', openFair); if (tick) clearInterval(tick); });
/** The race: Pyr's cells done against the lab's clock running out. */
const labPct = computed(() => Math.max(0, Math.min(100, (now.value - RACE_FROM) / (RACE_ENDS - RACE_FROM) * 100)));
const pyrPct = computed(() => done.value / RACE_CELLS.length * 100);
const clock = computed(() => {
  const ms = Math.max(0, RACE_ENDS - now.value);
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  return [{ v: d, u: 'days' }, { v: h, u: 'hrs' }, { v: m, u: 'min' }].map(x => ({ ...x, v: String(x.v).padStart(2, '0') }));
});
</script>

<template>
  <Teleport to="body">
    <Transition name="nge-race-pop">
    <div v-if="open" class="nge-race-screen" @click.self="open = false">
      <section class="ng-extend nge-race" role="dialog" aria-label="Race the Lab" @wheel.stop @pointerdown.stop @keydown.stop>
        <span class="nge-race-stars" aria-hidden="true"></span>
        <span class="nge-race-corner nge-race-corner--tl" aria-hidden="true"></span><span class="nge-race-corner nge-race-corner--tr" aria-hidden="true"></span>
        <span class="nge-race-corner nge-race-corner--bl" aria-hidden="true"></span><span class="nge-race-corner nge-race-corner--br" aria-hidden="true"></span>
        <button class="nge-race-x" type="button" aria-label="Close" @click="open = false">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>

        <!-- After the race (Ames 2026-12-02: "race results, citizen science wins! with a bigger link to the science fair at the top", "like !congrats!!"). -->
        <header v-if="ended" class="nge-race-head nge-race-head--won">
          <div class="nge-race-headtext">
            <div class="nge-race-kicker"><span class="nge-race-star">★</span>Race results · Retina · 18 cells</div>
            <h2 class="nge-race-title nge-race-title--won">Citizen science wins!</h2>
            <p class="nge-race-blurb">Congrats! Pyr players completed <b>{{ done === 18 ? 'all 18' : `${done} of the 18` }}</b> Mystery Cells before the Princeton tracer manager got back from vacay. Check them out in the Science Fair!</p>
          </div>
          <div class="nge-race-side">
            <div class="nge-race-score" :aria-label="`${done} of 18 cells completed in Pyr`"><b>{{ done }}</b><span>/18</span><small>completed in Pyr</small></div>
            <!-- the slim button, as during the race (Ames 2026-12-02: "I like the slim button better") -->
            <button class="nge-race-fair" type="button" :disabled="fairBusy" @click="showAll"
                    title="See all 18 cells together on Retina, each labeled with its name, who did it, its type and its status">
              <span class="nge-race-fair-ic" aria-hidden="true" v-html="FLIGHT_SVG"></span>
              <span>{{ fairBusy ? 'Getting the cells ready' : 'Visit the Science Fair' }}</span>
            </button>
          </div>
        </header>
        <header v-else class="nge-race-head">
          <div class="nge-race-headtext">
            <div class="nge-race-kicker"><span class="nge-race-live"></span>Retina · Ganglion cell layer · 18 cells</div>
            <h2 class="nge-race-title"><span class="nge-race-flag" aria-hidden="true"></span>Race the Lab</h2>
            <p class="nge-race-blurb">These cells need proofreading, but the proofreading manager is on vacation! Map as many as you can before Wednesday!</p>
          </div>
          <div class="nge-race-side">
            <div class="nge-race-clock" :aria-label="countdown">
              <div v-for="c in clock" :key="c.u" class="nge-race-digit"><b>{{ c.v }}</b><small>{{ c.u }}</small></div>
            </div>
            <!-- Under the clock, in hologram blue (Ames 2026-12-01): the card still fits without a scroll. -->
            <button class="nge-race-fair" type="button" :disabled="fairBusy" @click="showAll"
                    title="See all 18 cells together on Retina, each labeled with its name, who did it, its type and its status">
              <span class="nge-race-fair-ic" aria-hidden="true" v-html="FLIGHT_SVG"></span>
              <span>{{ fairBusy ? 'Getting the cells ready' : 'Visit the Science Fair' }}</span>
            </button>
          </div>
        </header>
        <!-- How to (Ames 2026-11-30), folded until asked for. -->
        <details v-if="!ended" class="nge-race-how">
          <summary>How to race</summary>
          <ol>
            <li>Proofread the cell. If it's a glia, just remove the mergers.</li>
            <li>Place the crosshairs in the soma, or as close a point as can be found.</li>
            <li>Mark it Complete.</li>
            <li>Feel free to add the cell type if you know it.</li>
          </ol>
        </details>

        <div class="nge-race-track" :aria-label="`${done} of 18 completed`">
          <div class="nge-race-lane">
            <span class="nge-race-lane-label">Pyr</span>
            <div class="nge-race-road"><i class="nge-race-fill nge-race-fill--pyr" :class="{ 'is-flying': flown }" :style="{ width: (flown ? pyrPct : 0) + '%' }"></i>
              <!-- Nurro and two little jets, drawn in the art's own 640 box: one behind, one on this side. -->
              <span class="nge-race-racer" :class="{ 'is-flying': flown }" :style="{ left: (flown ? pyrPct : 0) + '%' }" aria-hidden="true"><span class="nge-race-ship">
                <svg class="nge-race-jet" viewBox="0 0 640 640"><g transform="rotate(12 320 400)">
                  <g class="nge-race-flame nge-race-flame--far"><path d="M232 342 C150 322 60 340 -40 362 C60 384 150 402 232 382 Z" fill="#8a7dff" /><path d="M232 350 C170 342 110 350 50 362 C110 374 170 382 232 374 Z" fill="#fff" /></g>
                  <path d="M300 336 L246 340 L226 334 L226 390 L246 384 L300 388 Z" fill="#8fa3bd" stroke="#14304e" stroke-width="11" stroke-linejoin="round" /></g></svg>
                <img :src="nurroArt" alt="" />
                <svg class="nge-race-jet" viewBox="0 0 640 640"><g transform="rotate(12 320 400)">
                  <g class="nge-race-flame"><path d="M204 424 C110 398 0 424 -120 452 C0 480 110 506 204 480 Z" fill="#6f8bff" /><path d="M204 432 C130 418 50 434 -30 452 C50 470 130 486 204 472 Z" fill="#8fe6ff" /><path d="M204 440 C160 434 120 443 70 452 C120 461 160 470 204 464 Z" fill="#fff" /></g>
                  <path d="M232 426 L204 416 L204 488 L232 478 Z" fill="#5d7392" stroke="#14304e" stroke-width="11" stroke-linejoin="round" />
                  <path d="M232 422 H330 C362 424 380 440 384 452 C380 464 362 480 330 482 H232 Z" fill="#dfeaf7" stroke="#14304e" stroke-width="11" stroke-linejoin="round" />
                  <path d="M290 422 V482" stroke="#ff5c5c" stroke-width="20" /></g></svg>
              </span></span></div>
            <span class="nge-race-lane-num"><b>{{ done }}</b>/18</span>
          </div>
          <div class="nge-race-lane">
            <span class="nge-race-lane-label">Lab</span>
            <div class="nge-race-road"><i class="nge-race-fill nge-race-fill--lab" :style="{ width: labPct + '%' }"></i>
              <span class="nge-race-labdot" :style="{ left: labPct + '%' }">⏱</span></div>
            <span class="nge-race-lane-num">Wed</span>
          </div>
        </div>

        <div v-if="preview && ON_TEST_SITE" class="nge-race-preview">Preview with made-up progress: the cells are not in the Cell Library yet.</div>
        <div v-if="note" class="nge-race-note">{{ note }}</div>

        <ol class="nge-race-grid">
          <li v-for="(r, i) in rows" :key="r.listed" class="nge-race-cell" :class="'nge-race-cell--' + r.state" :style="{ '--i': i, '--c': i % 3, '--r': Math.floor(i / 3) }">
            <svg class="nge-race-glyph" viewBox="0 0 44 44" aria-hidden="true">
              <!-- a retinal ganglion cell from above (after Ames's cell, 2026-11-30): wiggly dendrites radiating from an oval soma -->
              <path d="M29.6 21.0 L30.7 21.5 L31.9 22.0 L32.9 22.7 L34.1 23.3 L35.1 24.1 L36.3 24.6 M34.7 21.5 L35.7 21.0 L36.2 20.1 L37.1 19.5 L37.7 18.6 L38.2 17.7 L38.8 16.8 M24.5 21.8 L27.1 21.9 L29.6 21.0 L32.2 20.9 L34.7 21.5 L37.3 21.0 L39.9 21.4 M29.1 26.6 L30.4 26.4 L31.7 26.2 L33.0 26.2 L34.3 26.0 L35.6 26.2 L36.9 25.9 M24.1 23.3 L26.4 25.2 L29.1 26.6 L31.8 27.7 L34.7 28.7 L37.5 29.6 L40.2 30.8 M23.3 30.0 L22.6 30.8 L22.2 31.9 L21.5 32.7 L21.4 33.8 L20.9 34.8 L20.3 35.8 M24.0 35.4 L23.1 36.2 L22.2 37.0 L21.7 38.0 L20.9 38.9 L20.6 40.0 L19.9 40.9 M22.4 24.5 L23.0 27.2 L23.3 30.0 L23.2 32.7 L24.0 35.4 L24.2 38.2 L23.7 40.9 M17.1 28.3 L15.9 28.6 L14.9 29.1 L13.8 29.6 L12.6 29.8 L11.4 30.2 L10.2 30.2 M14.3 32.9 L13.1 32.7 L11.8 33.0 L10.5 33.1 L9.2 33.3 L8.0 33.1 L6.7 32.8 M20.5 24.0 L19.0 26.3 L17.1 28.3 L15.4 30.4 L14.3 32.9 L13.2 35.4 L12.1 37.9 M14.9 25.3 L14.2 26.3 L13.7 27.3 L13.4 28.4 L12.5 29.2 L11.6 30.0 L10.9 30.9 M19.8 23.1 L17.3 24.3 L14.9 25.3 L12.3 26.1 L9.9 27.4 L7.2 27.8 L4.7 28.6 M14.3 19.3 L13.3 19.7 L12.3 20.0 L11.3 20.4 L10.4 21.0 L9.4 21.4 L8.4 21.8 M19.7 21.1 L17.0 20.3 L14.3 19.3 L11.6 18.5 L8.8 18.4 L6.2 17.1 L3.4 16.8 M14.1 11.2 L13.0 10.5 L11.8 10.0 L10.7 9.4 L9.5 8.9 L8.2 8.7 L7.3 7.8 M20.5 20.0 L18.7 17.9 L16.5 16.1 L15.8 13.4 L14.1 11.2 L12.3 9.1 L11.0 6.6 M24.8 13.7 L26.0 12.8 L27.2 11.8 L28.5 11.1 L29.8 10.4 L31.2 9.7 L32.6 9.1 M28.0 8.3 L27.1 7.2 L26.4 5.9 L25.6 4.7 L24.5 3.7 L23.5 2.8 L22.6 1.6 M22.8 19.6 L23.5 16.6 L24.8 13.7 L26.4 11.1 L28.0 8.3 L28.5 5.3 L29.9 2.5 M34.3 16.2 L35.2 15.3 L35.8 14.2 L35.8 13.0 L36.6 12.1 L37.0 10.9 L37.6 9.9 M24.2 20.8 L27.0 20.2 L29.8 19.7 L32.2 18.0 L34.3 16.2 L37.1 15.4 L39.1 13.3" />
              <ellipse cx="22" cy="22" rx="3" ry="4" transform="rotate(-20 22 22)" />
            </svg>
            <input v-if="naming === r.n" v-model="nameText" class="nge-race-nameinput" :maxlength="NICKNAME_MAX" :disabled="nameBusy" :placeholder="'Name Mystery ' + r.n" :aria-label="'Name Mystery ' + r.n"
                   title="Enter saves it. Everyone sees it on this card once the cell is complete." @keydown.enter.prevent="saveName(r)" @keydown.esc.prevent="naming = 0" @blur="saveName(r)" />
            <button v-else-if="r.mine && r.nick" class="nge-race-nameit nge-race-name" type="button" @click="startNaming(r)"
                    title="Rename your cell. Everyone sees the name on this card once the cell is complete."><span class="nge-race-nametext">{{ r.nick }}</span> <span class="nge-race-pen" aria-hidden="true">✎</span></button>
            <span v-else class="nge-race-name" :title="r.nick">{{ r.nick || `Mystery Cell ${r.n}` }}</span>
            <span v-if="r.nick" class="nge-race-formerly">cell formerly known as <b>Mystery {{ r.n }}</b></span>
            <span v-if="r.type" class="nge-race-type" :title="'Cell type: ' + r.type">{{ shortType(r.type) }}</span>
            <button v-if="r.mine && !r.nick && naming !== r.n" class="nge-race-nameit" type="button" @click="startNaming(r)"
                    title="Name your cell. Everyone sees the name on this card once the cell is complete."><span class="nge-race-nametext">Name it</span> <span aria-hidden="true">✎</span></button>
            <span v-if="r.state === 'done'" class="nge-race-state"><span class="nge-race-star">★</span> Completed by {{ r.who }}<template v-if="r.mates.length"> with {{ r.mates.join(', ') }}</template></span>
            <span v-else-if="r.state === 'held'" class="nge-race-state nge-race-state--held">{{ r.mine ? 'Yours, in progress' : r.who + ' is on it' }}</span>
            <span v-if="onMyTeam(r)" class="nge-race-state nge-race-state--team">Your race team is on it</span>
            <span class="nge-race-btns">
              <button v-if="(r.state === 'open' && !ended) || r.mine" class="nge-race-go" type="button" :disabled="busy === r.n" @click="mapIt(r)"
                      :title="r.mine ? 'Go to your cell' : 'Claims this cell as yours'">
                {{ r.mine ? 'Go to it' : 'Map it' }} <span aria-hidden="true">➜</span>
              </button>
              <button v-if="r.state === 'open' && !ended && !onMyTeam(r)" class="nge-race-go nge-race-team" type="button" :disabled="busy === r.n" @click="raceAsTeam(r)"
                      title="Claims this cell as yours and opens a race team on it: other players join you from this card, share one highlight and work on the cell together">Race as a team</button>
              <button v-if="r.state === 'held' && !r.mine && !onMyTeam(r)" class="nge-race-go nge-race-team" type="button" @click="joinTeam(r)"
                      :title="`Asks ${r.who} to let you join. Once they say yes, you go to the cell together and share one highlight.`">Join the team</button>
              <button v-if="!r.mine" class="nge-race-jump" type="button" @click="jumpTo(r)" title="Jump to this cell to look at it, without claiming it" :aria-label="`Jump to Mystery ${r.n}`">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6" /></svg></button>
              <button class="nge-race-jump" :class="{ 'is-copied': copied === 'c' + r.n }" type="button" @click="copy('c' + r.n, [r])" :title="copied === 'c' + r.n ? 'Copied' : 'Copy the ID of this cell'" :aria-label="`Copy the ID of Mystery ${r.n}`">
                <svg v-if="copied === 'c' + r.n" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 5" /></svg>
                <svg v-else viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6" /><path d="M10.5 5.5V4.1A1.6 1.6 0 0 0 8.9 2.5H4.1A1.6 1.6 0 0 0 2.5 4.1V8.9A1.6 1.6 0 0 0 4.1 10.5H5.5" /></svg></button>
            </span>
          </li>
        </ol>

        <footer class="nge-race-foot">
          <span><span class="nge-race-star">★</span> Name your own cells with ✎. Each one you complete goes on the class list as a Science Fair cell, done in Pyr.</span>
          <span v-if="backend.isAdmin" class="nge-race-copies">
            <button type="button" class="nge-race-copy" :disabled="!done" @click="copyIds('fair')">{{ copied === 'fair' ? 'Copied' : `Copy Science Fair IDs (${done})` }}</button>
            <button type="button" class="nge-race-copy" @click="copyIds('rest')">{{ copied === 'rest' ? 'Copied' : `Copy IDs to trace (${18 - done})` }}</button>
          </span>
        </footer>
      </section>
    </div>
    </Transition>
    <ConfettiCelebration ref="confetti" />
  </Teleport>
</template>

<style>
/* Spelled out, not just inset: 0, and the card a set size that never shrinks
   (Nseraf 2026-11-30, Brave: the card came out about 30 px square). */
.nge-race-screen { position: fixed; top: 0; left: 0; right: 0; bottom: 0; width: 100vw; height: 100vh; box-sizing: border-box; z-index: 10050; display: flex; align-items: center; justify-content: center; padding: 16px;
  background: radial-gradient(ellipse at 50% 40%, rgba(40, 70, 140, 0.35), rgba(4, 8, 20, 0.7)); backdrop-filter: blur(3px); }
.nge-race { position: relative; box-sizing: border-box; flex: 0 0 auto; width: 720px; max-width: calc(100vw - 32px); min-width: min(320px, calc(100vw - 32px)); min-height: min(360px, calc(100vh - 32px)); max-height: calc(100vh - 32px); overflow-y: auto; overscroll-behavior: contain; padding: 24px 26px 18px; border-radius: 18px; isolation: isolate;
  font-family: Roboto, Inter, sans-serif; color: #e9f2ff;
  background: linear-gradient(165deg, rgba(24, 40, 82, 0.97), rgba(12, 18, 44, 0.98) 55%, rgba(30, 20, 60, 0.97));
  border: 1px solid rgba(127, 224, 255, 0.4);
  box-shadow: 0 0 0 1px rgba(255, 211, 110, 0.15) inset, 0 24px 70px rgba(0, 0, 0, 0.55), 0 0 60px rgba(127, 224, 255, 0.18), 0 0 120px rgba(190, 120, 255, 0.1); }
.nge-race-stars { position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none; opacity: 0.55;
  background-image: radial-gradient(1px 1px at 12% 18%, #fff, transparent), radial-gradient(1px 1px at 78% 12%, #bfe9ff, transparent),
    radial-gradient(1.5px 1.5px at 40% 70%, #ffe7b0, transparent), radial-gradient(1px 1px at 88% 64%, #fff, transparent),
    radial-gradient(1px 1px at 22% 88%, #d9c6ff, transparent), radial-gradient(1px 1px at 60% 30%, #fff, transparent),
    radial-gradient(1px 1px at 94% 90%, #bfe9ff, transparent), radial-gradient(1.5px 1.5px at 5% 55%, #fff, transparent);
  animation: nge-race-twinkle 4s ease-in-out 2 alternate; }
@keyframes nge-race-twinkle { to { opacity: 0.25; } }
.nge-race-corner { position: absolute; width: 16px; height: 16px; border: 2px solid rgba(255, 211, 110, 0.75); pointer-events: none; }
.nge-race-corner--tl { top: 8px; left: 8px; border-right: 0; border-bottom: 0; border-top-left-radius: 6px; }
.nge-race-corner--tr { top: 8px; right: 8px; border-left: 0; border-bottom: 0; border-top-right-radius: 6px; }
.nge-race-corner--bl { bottom: 8px; left: 8px; border-right: 0; border-top: 0; border-bottom-left-radius: 6px; }
.nge-race-corner--br { bottom: 8px; right: 8px; border-left: 0; border-top: 0; border-bottom-right-radius: 6px; }
.nge-race-x { position: absolute; top: 14px; right: 16px; z-index: 2; background: none; border: 0; color: rgba(230, 240, 255, 0.7); cursor: pointer; padding: 6px; border-radius: 6px; }
.nge-race-x:hover { color: #fff; background: rgba(255, 255, 255, 0.1); }

.nge-race-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding-right: 26px; }
.nge-race-kicker { display: flex; align-items: center; gap: 7px; font: 600 10px/1.2 ui-monospace, 'Cascadia Code', monospace; letter-spacing: 0.16em; text-transform: uppercase; color: rgb(255, 205, 110); }
.nge-race-live { width: 7px; height: 7px; border-radius: 50%; background: #ff6b8b; box-shadow: 0 0 8px #ff6b8b; animation: nge-race-blink 1.2s ease-in-out 2; }
@keyframes nge-race-blink { 50% { opacity: 0.25; } }
.nge-race-title { display: flex; align-items: center; gap: 10px; margin: 6px 0 0; font-size: 34px; line-height: 1; font-weight: 900; letter-spacing: 0.01em; font-style: italic;
  background: linear-gradient(90deg, #7fe0ff, #c9a6ff 40%, #ffd36e 60%, #7fe0ff); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent;
  animation: nge-race-shine 5s linear 1; filter: drop-shadow(0 0 14px rgba(127, 224, 255, 0.35)); }
@keyframes nge-race-shine { to { background-position: -200% 0; } }
.nge-race-flag { flex: none; width: 26px; height: 20px; border-radius: 3px; transform: skewX(-12deg);
  background: conic-gradient(#fff 25%, #1a2140 0 50%, #fff 0 75%, #1a2140 0) 0 0 / 10px 10px; box-shadow: 0 0 10px rgba(255, 255, 255, 0.35); }
.nge-race-clock { display: flex; gap: 6px; }
.nge-race-digit { display: grid; justify-items: center; min-width: 48px; padding: 6px 6px 5px; border-radius: 10px;
  background: rgba(5, 10, 26, 0.7); border: 1px solid rgba(127, 224, 255, 0.35); box-shadow: 0 0 14px rgba(127, 224, 255, 0.15) inset; }
.nge-race-digit b { font: 700 22px/1 ui-monospace, 'Cascadia Code', monospace; color: #7fe0ff; text-shadow: 0 0 10px rgba(127, 224, 255, 0.7); }
.nge-race-digit small { margin-top: 3px; font: 600 8.5px/1 ui-monospace, monospace; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(200, 215, 235, 0.6); }

.nge-race-head--won .nge-race-headtext { flex-basis: 380px; }
.nge-race-title--won { font-style: normal; font-size: 32px; background: linear-gradient(90deg, #ffd36e, #ffb3d9 35%, #c9a6ff 60%, #7fe0ff 85%, #ffd36e); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; animation: nge-race-shine 4s linear 2; }
.nge-race-score { display: grid; grid-template-columns: auto auto; align-items: baseline; justify-content: end; column-gap: 2px; padding: 8px 14px 9px; border-radius: 12px;
  background: rgba(5, 10, 26, 0.7); border: 1px solid rgba(255, 211, 110, 0.55); box-shadow: 0 0 22px rgba(255, 211, 110, 0.18), 0 0 14px rgba(255, 211, 110, 0.12) inset; }
.nge-race-score b { font: 800 44px/1 ui-monospace, 'Cascadia Code', monospace; color: #ffd36e; text-shadow: 0 0 16px rgba(255, 211, 110, 0.75); }
.nge-race-score span { font: 700 18px/1 ui-monospace, monospace; color: rgba(255, 227, 163, 0.75); }
.nge-race-score small { grid-column: 1 / -1; justify-self: end; margin-top: 4px; font: 600 9px/1 ui-monospace, monospace; letter-spacing: 0.16em; text-transform: uppercase; color: rgba(255, 227, 163, 0.75); }
.nge-race-side { display: grid; gap: 8px; justify-items: stretch; }
.nge-race .nge-race-fair { position: relative; overflow: hidden; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; height: auto; min-width: 0; margin: 0; padding: 7px 10px; border-radius: 10px; cursor: pointer;
  font: 700 11.5px/1.25 Roboto, Inter, sans-serif; letter-spacing: 0.02em; text-transform: none; text-align: left; color: #bff1ff; text-shadow: 0 0 8px rgba(127, 224, 255, 0.7);
  border: 1px solid rgba(127, 224, 255, 0.6);
  background: repeating-linear-gradient(0deg, rgba(127, 224, 255, 0.07) 0 1px, transparent 1px 3px), linear-gradient(160deg, rgba(40, 120, 210, 0.35), rgba(10, 40, 100, 0.45));
  box-shadow: 0 0 14px rgba(127, 224, 255, 0.22), 0 0 10px rgba(127, 224, 255, 0.12) inset; transition: background 0.15s, box-shadow 0.15s, color 0.15s; }
.nge-race .nge-race-fair:hover:not(:disabled), .nge-race .nge-race-fair:focus-visible { color: #fff; border-color: #7fe0ff; box-shadow: 0 0 20px rgba(127, 224, 255, 0.45), 0 0 14px rgba(127, 224, 255, 0.2) inset; outline: none;
  background: repeating-linear-gradient(0deg, rgba(127, 224, 255, 0.1) 0 1px, transparent 1px 3px), linear-gradient(160deg, rgba(60, 150, 235, 0.5), rgba(20, 60, 130, 0.55)); }
.nge-race .nge-race-fair:disabled { opacity: 0.7; cursor: wait; }
.nge-race-fair-ic { flex: none; display: inline-flex; width: 18px; height: 18px; }
/* the words have nothing below the line, so they sat high: down a pixel (Ames 2026-12-02: "This is not vertically centered") */
.nge-race .nge-race-fair > span:last-child { position: relative; top: 1px; }
.nge-race-fair-ic svg { width: 18px !important; height: 18px !important; color: #7fe0ff !important; filter: drop-shadow(0 0 4px rgba(127, 224, 255, 0.8)); }
.nge-race-headtext { flex: 1 1 300px; min-width: 0; }
.nge-race-blurb { margin: 12px 0 0; font-size: 14.5px; line-height: 1.5; color: rgba(233, 242, 255, 0.95); }

.nge-race-track { display: grid; gap: 8px; margin: 0 0 14px; padding: 12px 14px; border-radius: 12px; background: rgba(5, 10, 26, 0.55); border: 1px solid rgba(127, 224, 255, 0.2); }
.nge-race-lane { display: grid; grid-template-columns: 34px 1fr 44px; align-items: center; gap: 10px; }
.nge-race-lane-label { font: 700 10px/1 ui-monospace, monospace; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(200, 215, 235, 0.75); }
.nge-race-lane-num { text-align: right; font: 600 12px/1 ui-monospace, monospace; color: rgba(200, 215, 235, 0.75); }
.nge-race-lane-num b { color: #ffd36e; font-size: 15px; }
.nge-race-road { position: relative; height: 12px; border-radius: 99px;
  background: repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.07) 0 10px, rgba(255, 255, 255, 0.02) 10px 20px);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06) inset; }
.nge-race-road::after { content: ''; position: absolute; right: -2px; top: -4px; bottom: -4px; width: 8px; border-radius: 2px;
  background: conic-gradient(#fff 25%, #1a2140 0 50%, #fff 0 75%, #1a2140 0) 0 0 / 4px 4px; }
.nge-race-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: inherit; transition: width 0.8s cubic-bezier(.2, .8, .2, 1); }
.nge-race-fill--pyr { background: linear-gradient(90deg, rgba(127, 224, 255, 0.5), #7fe0ff 70%, #ffd36e); box-shadow: 0 0 12px rgba(127, 224, 255, 0.6); }
.nge-race-fill--lab { background: linear-gradient(90deg, rgba(255, 107, 139, 0.35), rgba(255, 140, 160, 0.8)); }
.nge-race-racer { position: absolute; top: 50%; width: 50px; height: 50px; transform: translate(-58%, -56%); pointer-events: none; transition: left 0.8s cubic-bezier(.2, .8, .2, 1); }
.nge-race-ship { position: absolute; inset: 0; transform: rotate(-12deg); filter: drop-shadow(0 0 6px rgba(127, 224, 255, 0.6)); }
.nge-race-ship img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.nge-race-jet { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
/* The flames: small at rest, long while he flies, each drawn back to its own nozzle. */
.nge-race-flame { transform-box: fill-box; transform-origin: 100% 50%; transform: scale(0.42, 0.75); filter: drop-shadow(0 0 30px rgba(127, 190, 255, 0.95)); }
/* Straight down the lane (Ames 2026-12-01: "little jets", "a more straight flight"): a nudge
   back as the jets light, one level dash, and a small settle as he stops. */
.nge-race-racer.is-flying { animation: nge-race-fly-x 1.9s cubic-bezier(.5, 0, .2, 1) backwards; }
.nge-race-racer.is-flying .nge-race-ship { animation: nge-race-ship 1.9s ease-in-out; }
.nge-race-racer.is-flying .nge-race-flame { animation: nge-race-burn 1.9s ease-in-out, nge-race-idle 0.22s ease-in-out 1.9s 16 alternate; }
.nge-race-racer.is-flying .nge-race-flame--far { animation-delay: 0.05s, 1.98s; }
@keyframes nge-race-ship {
  0% { transform: translateX(0) rotate(-12deg); }
  9% { transform: translateX(-5px) rotate(-15deg); }
  26% { transform: translateX(0) rotate(-14deg); }
  72% { transform: translateX(0) rotate(-13deg); }
  90% { transform: translateX(3px) rotate(-10deg); }
  100% { transform: translateX(0) rotate(-12deg); }
}
@keyframes nge-race-burn {
  0% { transform: scale(0.05, 0.5); } 8% { transform: scale(0.5, 1.05); } 20% { transform: scale(1.35, 1.1); } 27% { transform: scale(1.15, 1); }
  34% { transform: scale(1.4, 1.12); } 42% { transform: scale(1.18, 1); } 50% { transform: scale(1.32, 1.08); } 60% { transform: scale(1, 0.98); }
  70% { transform: scale(0.9, 0.95); } 82% { transform: scale(0.5, 0.8); } 100% { transform: scale(0.42, 0.75); }
}
@keyframes nge-race-idle { to { transform: scale(0.56, 0.85); } }
.nge-race-fill--pyr.is-flying { animation: nge-race-fly-fill 1.9s cubic-bezier(.5, 0, .2, 1) backwards; }
/* From the start line to where the bar stops: he and the bar's end move together. */
@keyframes nge-race-fly-x { from { left: 0; } }
@keyframes nge-race-fly-fill { from { width: 0; } }
.nge-race-labdot { position: absolute; top: 50%; transform: translate(-50%, -52%); font-size: 15px; filter: drop-shadow(0 0 6px rgba(255, 107, 139, 0.8)); }
.nge-race-verdict { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 700; color: #ffb3c3; }
.nge-race-verdict.is-ahead { color: #9ff0c4; }
.nge-race-verdict span { font-weight: 500; color: rgba(200, 215, 235, 0.75); }

.nge-race-jump svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.nge-race .nge-race-jump.is-copied { color: #7dffb0; border-color: rgba(125, 255, 176, 0.7); }
.nge-race-preview, .nge-race-note { margin: 0 0 12px; padding: 7px 10px; border-radius: 8px; font-size: 12px; background: rgba(255, 211, 110, 0.1); border: 1px dashed rgba(255, 211, 110, 0.4); color: rgb(255, 225, 160); }
.nge-race-note { background: rgba(127, 224, 255, 0.08); border-color: rgba(127, 224, 255, 0.35); color: #cdeeff; }

.nge-race-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
.nge-race-cell { position: relative; overflow: hidden; display: flex; flex-direction: column; gap: 3px; padding: 10px 10px 11px 52px; min-height: 84px; min-width: 0; border-radius: 12px;
  background: linear-gradient(160deg, rgba(127, 224, 255, 0.07), rgba(255, 255, 255, 0.02)); border: 1px solid rgba(127, 224, 255, 0.2);
  animation: nge-race-in 0.45s cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(var(--i) * 25ms); transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s; }
@keyframes nge-race-in { from { opacity: 0; transform: translateY(8px) scale(0.97); } }
.nge-race-cell--open:hover, .nge-race-cell--open:focus-within { border-color: rgba(127, 224, 255, 0.6); background: linear-gradient(160deg, rgba(127, 224, 255, 0.13), rgba(255, 255, 255, 0.03)); }
.nge-race-glyph { position: absolute; left: 6px; top: 50%; width: 42px; height: 42px; transform: translateY(-50%); }
.nge-race-glyph path { fill: none; stroke: rgba(127, 224, 255, 0.9); stroke-width: 0.9; stroke-linecap: round; stroke-linejoin: round; }
.nge-race-glyph ellipse { fill: rgba(127, 224, 255, 0.8); stroke: #7fe0ff; stroke-width: 1; }
.nge-race-cell--open .nge-race-glyph { filter: drop-shadow(0 0 4px rgba(127, 224, 255, 0.6)); }
.nge-race-cell--held { border-color: rgba(201, 166, 255, 0.6); background: linear-gradient(160deg, rgba(201, 166, 255, 0.12), rgba(255, 255, 255, 0.02)); }
.nge-race-cell--held .nge-race-glyph path { stroke: #c9a6ff; } .nge-race-cell--held .nge-race-glyph ellipse { stroke: #c9a6ff; fill: rgba(201, 166, 255, 0.35); animation: nge-race-pulse 1.4s ease-in-out 2; }
@keyframes nge-race-pulse { 50% { fill: rgba(201, 166, 255, 0.8); } }
.nge-race-cell--done { border-color: rgba(255, 211, 110, 0.65); background: linear-gradient(160deg, rgba(255, 211, 110, 0.18), rgba(255, 160, 80, 0.05)); box-shadow: 0 0 18px rgba(255, 211, 110, 0.15); }
/* One light across the finished cards, once (Ames 2026-12-01): each takes its
   turn, left to right and down, so it reads as one bar passing over them. */
.nge-race-cell--done::after { content: ''; position: absolute; inset: 0; pointer-events: none; opacity: 0;
  background: linear-gradient(110deg, transparent 38%, rgba(255, 240, 200, 0.3) 50%, transparent 62%) no-repeat; background-size: 250% 100%;
  animation: nge-race-gleam 1s ease-in-out 1; animation-delay: calc(2.2s + var(--c) * 0.3s + var(--r) * 0.09s); }
@keyframes nge-race-gleam { from { opacity: 1; background-position: 130% 0; } to { opacity: 1; background-position: -30% 0; } }
/* Hover: a light runs once around the border, in the card's own color. */
@property --race-a { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
.nge-race-track { position: relative; }
.nge-race-cell { --edge: 127, 224, 255; } .nge-race-cell--held { --edge: 201, 166, 255; } .nge-race-cell--done { --edge: 255, 211, 110; }
.nge-race-cell::before, .nge-race-track::before { content: ''; position: absolute; inset: 0; z-index: 1; border-radius: 11px; padding: 2px; pointer-events: none; opacity: 0;
  background: conic-gradient(from var(--race-a), transparent 0 55%, rgba(var(--edge, 127, 224, 255), 0.25) 70%, rgb(var(--edge, 127, 224, 255)) 92%, #fff 97%, transparent 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
.nge-race-cell:hover::before, .nge-race-cell:focus-within::before, .nge-race-track:hover::before { animation: nge-race-edge 1.4s cubic-bezier(.4, .1, .3, 1) 1; }
@keyframes nge-race-edge { 0% { --race-a: 0deg; opacity: 0; } 12% { opacity: 1; } 82% { opacity: 1; } 100% { --race-a: 400deg; opacity: 0; } }
.nge-race-cell--done .nge-race-glyph path { stroke: #ffd36e; } .nge-race-cell--done .nge-race-glyph ellipse { stroke: #ffd36e; fill: rgba(255, 211, 110, 0.7); }
.nge-race-cell--done .nge-race-glyph { filter: drop-shadow(0 0 6px rgba(255, 211, 110, 0.8)); }
.nge-race-name { font-size: 13.5px; font-weight: 800; line-height: 1.25; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.nge-race-cell--done .nge-race-name { color: #ffd36e; }
.nge-race-formerly { font-size: 11px; line-height: 1.3; color: rgba(210, 224, 242, 0.75); }
.nge-race-formerly b { font-weight: 600; white-space: nowrap; }
.nge-race-type { margin: 1px 0; font-size: 11.5px; font-weight: 600; line-height: 1.3; color: #9fe6ff; overflow-wrap: anywhere; }
.nge-race .nge-race-nameit { display: inline-flex; align-self: flex-start; align-items: baseline; gap: 5px; max-width: 100%; height: auto; min-width: 0; margin: 0; padding: 0; border: 0; background: none; box-shadow: none; cursor: pointer;
  font: 600 12px/1.35 Roboto, Inter, sans-serif; text-transform: none; letter-spacing: 0; color: #9fe6ff; }
.nge-race .nge-race-nameit.nge-race-name { display: inline-flex; text-align: left; font-size: 13.5px; font-weight: 800; color: inherit; } .nge-race .nge-race-cell--done .nge-race-nameit.nge-race-name { color: #ffd36e; }
.nge-race-nameit.nge-race-name .nge-race-nametext { white-space: normal; overflow-wrap: anywhere; }
.nge-race-pen { font-size: 12px; opacity: 0.8; }
.nge-race .nge-race-nameit:hover .nge-race-nametext, .nge-race .nge-race-nameit:focus-visible .nge-race-nametext { text-decoration: underline; }
.nge-race-nametext { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nge-race .nge-race-nameinput { box-sizing: border-box; width: 100%; height: 24px; margin: 0; padding: 2px 7px; border-radius: 6px; font: 500 12px/1.2 Roboto, Inter, sans-serif; color: #fff; background: rgba(5, 10, 26, 0.8); border: 1px solid rgba(255, 211, 110, 0.7); outline: none; }
.nge-race-state { margin-top: 2px; font-size: 11.5px; font-weight: 600; color: rgb(255, 225, 160); }
.nge-race-state--held { color: #dcc9ff; }
.nge-race-star { color: #ffd36e; text-shadow: 0 0 6px rgba(255, 211, 110, 0.8); }
.nge-race .nge-race-go { box-sizing: border-box; margin: 5px 0 0; align-self: flex-start; display: inline-flex; gap: 6px; align-items: center; height: auto; min-width: 0; padding: 4px 13px;
  border-radius: 99px; cursor: pointer; font: 800 12px/1.3 Roboto, Inter, sans-serif; letter-spacing: 0.02em; text-transform: none; color: #eaf8ff;
  border: 1px solid rgba(127, 224, 255, 0.75); background: linear-gradient(90deg, rgba(127, 224, 255, 0.22), rgba(201, 166, 255, 0.22)); box-shadow: none; transition: background 0.15s, box-shadow 0.15s; }
.nge-race .nge-race-go span { transition: transform 0.15s; }
.nge-race .nge-race-team { color: #d9c6ff; border-color: rgba(201, 166, 255, 0.65); background: linear-gradient(90deg, rgba(201, 166, 255, 0.22), rgba(127, 160, 255, 0.18)); }
.nge-race-state--team { color: #9fc8ff; }
.nge-race-btns { flex-wrap: wrap; }
.nge-race-btns { display: flex; align-items: stretch; gap: 6px; margin-top: auto; padding-top: 6px; }
.nge-race-btns .nge-race-go, .nge-race-btns .nge-race-jump { margin: 0; height: 26px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; }
.nge-race .nge-race-jump { box-sizing: border-box; width: 26px; min-width: 26px; padding: 0; border-radius: 50%; cursor: pointer; font: 700 12px/1.3 Roboto, Inter, sans-serif; text-transform: none;
  color: rgba(220, 235, 255, 0.85); background: transparent; border: 1px solid rgba(200, 215, 235, 0.3); box-shadow: none; transition: color 0.15s, border-color 0.15s, background 0.15s; }
.nge-race .nge-race-jump:hover, .nge-race .nge-race-jump:focus-visible { color: #fff; border-color: rgba(200, 215, 235, 0.7); background: rgba(255, 255, 255, 0.08); outline: none; }
.nge-race-how { margin: 12px 0; font-size: 13px; color: rgba(220, 235, 255, 0.9); }
.nge-race-how summary { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; padding: 4px 12px; border-radius: 99px; list-style: none;
  font: 700 12px/1.3 Roboto, Inter, sans-serif; color: #ffe3a3; border: 1px solid rgba(255, 211, 110, 0.5); background: rgba(255, 211, 110, 0.08); }
.nge-race-how summary::-webkit-details-marker { display: none; }
.nge-race-how summary::before { content: '?'; display: inline-grid; place-items: center; width: 14px; height: 14px; border-radius: 50%; font-size: 10px; color: #1a1430; background: #ffd36e; }
.nge-race-how summary:hover { background: rgba(255, 211, 110, 0.18); border-color: #ffd36e; }
.nge-race-how ol { margin: 10px 0 0; padding: 10px 14px 10px 30px; border-radius: 10px; background: rgba(5, 10, 26, 0.5); border: 1px solid rgba(255, 211, 110, 0.25); display: grid; gap: 4px; line-height: 1.45; }
.nge-race .nge-race-go:hover:not(:disabled), .nge-race .nge-race-go:focus-visible { color: #fff; border-color: #7fe0ff; background: linear-gradient(90deg, rgba(127, 224, 255, 0.42), rgba(201, 166, 255, 0.42)); box-shadow: 0 0 12px rgba(127, 224, 255, 0.45); outline: none; }
.nge-race .nge-race-go:hover:not(:disabled) span { transform: translateX(3px); }
.nge-race .nge-race-go:disabled { opacity: 0.5; cursor: wait; }

.nge-race-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 14px; font-size: 12px; color: rgba(200, 215, 235, 0.75); }
.nge-race-copies { display: flex; gap: 6px; flex-wrap: wrap; }
.nge-race .nge-race-copy:disabled { opacity: 0.45; cursor: default; }
.nge-race .nge-race-copy { font-family: Roboto, Inter, sans-serif; height: auto; padding: 5px 12px; border-radius: 8px; border: 1px solid rgba(255, 211, 110, 0.5); background: rgba(255, 211, 110, 0.1); color: #ffe3a3; font-size: 12px; cursor: pointer; }
.nge-race-pop-enter-active, .nge-race-pop-leave-active { transition: opacity 0.2s; }
.nge-race-pop-enter-active .nge-race { transition: transform 0.35s cubic-bezier(.2, 1.3, .4, 1); }
.nge-race-pop-enter-from, .nge-race-pop-leave-to { opacity: 0; }
.nge-race-pop-enter-from .nge-race { transform: scale(0.92) translateY(10px); }
@media (max-width: 600px) { .nge-race { width: calc(100vw - 32px); } .nge-race-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .nge-race { padding: 20px 16px 16px; } .nge-race-title { font-size: 28px; } }
@media (prefers-reduced-motion: reduce) { .nge-race *, .nge-race *::after, .nge-race *::before, .nge-race-stars { animation: none !important; transition: none !important; } }
/* Dark blue, not gold (Ames 2026-11-30: "that scroll bar is a travesty"). */
/* Chrome and Edge draw the gradient bar below only while scrollbar-color is unset; Firefox gets the plain colors. */
@supports not selector(::-webkit-scrollbar) { .nge-race { scrollbar-width: thin; scrollbar-color: #3a62b8 rgba(10, 16, 40, 0.75); } }
.nge-race::-webkit-scrollbar { width: 10px; }
.nge-race::-webkit-scrollbar-track { background: linear-gradient(180deg, rgba(10, 18, 44, 0.75), rgba(16, 12, 40, 0.75)); border-radius: 10px; margin: 16px 0; box-shadow: inset 0 0 0 1px rgba(127, 224, 255, 0.08); }
.nge-race::-webkit-scrollbar-thumb { border-radius: 10px; border: 2px solid transparent; background-clip: padding-box;
  background-image: linear-gradient(180deg, #3d6fd0 0%, #2a4f9e 45%, #4a3a9a 100%); box-shadow: inset 0 1px 0 rgba(170, 220, 255, 0.45), inset 0 0 6px rgba(127, 224, 255, 0.25); }
.nge-race::-webkit-scrollbar-thumb:hover { background-image: linear-gradient(180deg, #5b8ff0 0%, #3d6fd0 45%, #6a55c8 100%); box-shadow: inset 0 1px 0 rgba(200, 235, 255, 0.6), inset 0 0 8px rgba(127, 224, 255, 0.45); }
.nge-race::-webkit-scrollbar-thumb:active { background-image: linear-gradient(180deg, #7fe0ff 0%, #4a86e8 50%, #7a62d8 100%); }
</style>
