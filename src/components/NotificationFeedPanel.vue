<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
// The advent door (Ames's art, 2026-12-06) and the forest it stands in.
import adventScene from '../../static/images/advent-door/scene.jpg';
import adventFrame from '../../static/images/advent-door/frame.png';
import adventSnow from '../../static/images/advent-door/snow.png';
import adventLeafL from '../../static/images/advent-door/leaf-left.png';
import adventLeafR from '../../static/images/advent-door/leaf-right.png';
import { huntState, phaseNow } from '../hunt';
import { renderSafeMarkdown } from '../util/safe_markdown';
import { startPlay, startMode, canQuest, settleAccess } from '../util/play';
import { flyNurroAcross } from '../util/nurro_fly';
import { withVideoEmbeds } from '../util/video_embeds';
import { notifKind, accessSort, type NotifKind } from '../util/notif_kinds';
import { useProofreadingBackendStore, useHelpRequestStore, useUserPreferencesStore, useCellHistoryStore } from '../store';
import { isQuestReview, reviewSegment, reviewLinkIn, getReview, replyToReview, type ReviewState } from '../quest_review';
import { QUEST_DATASET } from '../annotation_quests';
import { secureWrite } from '../secure_write';
import { mintShortStateLink } from '../util/state_link';
import { openStartLink } from '../util/start_link';
import { recapWeekStart, recapMonth, recapYear, weekFromRecapTitle, monthFromRecapTitle, yearFromRecapTitle } from '../util/recap_week';
import { recentConsoleCount, recentConsoleText } from '../util/console_buffer';
import { currentDatasetTag, canonicalDataset, DATASETS, switchToDataset } from '../datasets';
import { refreshDatasetPermissions } from '../util/dataset_access';
import { reviewRequestByName } from '../access_request';
import ScreenshotDialog from 'components/ScreenshotDialog.vue';
import GrowingNeuron from 'components/GrowingNeuron.vue';
import ConfettiCelebration from 'components/ConfettiCelebration.vue';
import { launchFireworks } from '../util/special_days';
import { isCalm } from '../util/calm';
declare const NGE_BUILD: string | undefined;
import pyrIcon from '../../static/badges/pyr/neuron-icon-white.png';
import goldCup from '../../static/images/champions/gold-cup.png';
import silverCup from '../../static/images/champions/silver-cup.png';
import bronzeCup from '../../static/images/champions/bronze-cup.png';
import goldAward from '../../static/images/champions/gold-award.png';
import silverAward from '../../static/images/champions/silver-award.png';
import bronzeAward from '../../static/images/champions/bronze-award.png';
import goldYearAward from '../../static/images/champions/gold-year-award.png';
import silverYearAward from '../../static/images/champions/silver-year-award.png';
import bronzeYearAward from '../../static/images/champions/bronze-year-award.png';
import goldYearTrophy from '../../static/images/champions/gold-year-trophy.png';
import silverYearTrophy from '../../static/images/champions/silver-year-trophy.png';
import bronzeYearTrophy from '../../static/images/champions/bronze-year-trophy.png';
import weeklyTrophy from '../../static/images/champions/weekly-trophy.png';
import { isAwardTitle } from '../util/award_title';
import { openTextForEdit, revertTextEdit } from '../text_edit_links';

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits({ hide: null, 'open-help': null });
const backend = useProofreadingBackendStore();
const panelRef = ref<HTMLElement | null>(null);

// ── Height you drag to, kept in this browser (Ames 2026-10-20: "I also want
// to be able to drag to make my notifications window longer") ──
const HEIGHT_KEY = 'nge_notif_panel_height_v1';
const panelHeight = ref<number | null>((() => {
  try { const v = Number(localStorage.getItem(HEIGHT_KEY)); return Number.isFinite(v) && v >= 160 ? v : null; } catch { return null; }
})());
function applyHeight() {
  const el = panelRef.value;
  if (!el) return;
  const h = panelHeight.value;
  if (h) el.style.setProperty('--nge-notif-h', `${h}px`); else el.style.removeProperty('--nge-notif-h');
  el.classList.toggle('nge-notif-panel--sized', !!h);
}
watch(panelHeight, applyHeight, { flush: 'post' });
onMounted(applyHeight);
function startResize(e: PointerEvent) {
  const el = panelRef.value;
  if (!el || e.button !== 0) return;
  e.preventDefault();
  const grip = e.currentTarget as HTMLElement;
  grip.setPointerCapture(e.pointerId);
  const startY = e.clientY;
  const startH = el.getBoundingClientRect().height;
  const top = el.getBoundingClientRect().top;
  const move = (ev: PointerEvent) => {
    panelHeight.value = Math.round(Math.max(160, Math.min(window.innerHeight - top - 8, startH + ev.clientY - startY)));
  };
  const up = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
    grip.removeEventListener('pointercancel', up);
    try { if (panelHeight.value) localStorage.setItem(HEIGHT_KEY, String(panelHeight.value)); } catch { /* private window */ }
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
  grip.addEventListener('pointercancel', up);
}
function resetHeight() {
  panelHeight.value = null;
  try { localStorage.removeItem(HEIGHT_KEY); } catch { /* private window */ }
}

// ── Older notifications on request (the feed loads the newest 20) ──
const loadingMore = ref(false);
// Older notes come 20 at a time, of every kind together, so one page often
// held nothing for a quiet tab and Show more looked broken (Ames 2026-11-02).
// It keeps going until this tab has 10 more, or there are no more.
async function showMore() {
  if (loadingMore.value) return;
  loadingMore.value = true;
  const had = shownNotes.value.length;
  try {
    for (let round = 0; round < 10 && backend.notificationsHaveMore; round++) {
      await backend.loadMoreNotifications();
      if (shownNotes.value.length >= had + 10) break;
    }
  } finally { loadingMore.value = false; }
}

function onDocClick(e: MouseEvent) {
  if (!props.visible) return;
  const target = e.target as HTMLElement;
  // Ignore clicks on the toolbar bell button (it handles its own toggle)
  if (target.closest?.('.nge-icon-btn')) return;
  // Ignore clicks inside the detail overlay or lightbox (separate Teleport)
  if (target.closest?.('.nge-notif-detail-backdrop') || target.closest?.('.nge-notif-lightbox')) return;
  // The reply's screenshot window sits outside the panel (its own Teleport).
  // A click in it hid the panel, which closed the reply and dropped the
  // picture it was taking (Celia and Ames, 2026-10-14).
  if (showReplyShot.value || target.closest?.('.nge-shotdlg-overlay')) return;
  if (panelRef.value && !panelRef.value.contains(target)) {
    emit('hide');
  }
}

/**
 * Poll for notifications whose scheduled send time has arrived.
 *
 * The realtime subscription only fires on INSERT, which happens when the admin
 * CREATES the notification — but a scheduled one is filtered out at that moment
 * by `send_at <= now`. Nothing re-ran the query at the actual send time, so a
 * notification scheduled for later never appeared until the user happened to
 * reload the page. A modest poll closes that gap; the query is a single
 * indexed select and the app is a long-lived session.
 */
const SCHEDULED_POLL_MS = 60_000;
let pollTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Open a specific notification's detail view, e.g. after clicking the chat
 * announcement that links to it. Loads first in case it isn't in the list yet.
 */
/**
 * Preview from the Admin Hub's composer (Ames 2026-10-10): show a draft in
 * this same window, exactly as players will see it, before anything is sent.
 * Nothing is saved and nothing is marked read; it is only on this screen.
 */
function onPreview(e: Event) {
  const d = (e as CustomEvent).detail ?? {};
  openNotif.value = {
    id: null, preview: true, target_type: d.target_type || 'all',
    title: String(d.title ?? ''), body: String(d.body ?? ''),
    image_url: d.image_url || '', thumbnail_url: d.thumbnail_url || '', send_at: d.send_at || new Date().toISOString(),
    // View from the Admin Hub list: one already sent says when, not "not sent".
    viewing: !!d.viewing,
  };
}

async function onShowDetail(e: Event) {
  const id = (e as CustomEvent).detail?.id;
  if (id == null) return;
  let notif = backend.notifications.find((n: any) => n.id === id);
  if (!notif) {
    await backend.loadNotifications();
    notif = backend.notifications.find((n: any) => n.id === id);
  }
  if (notif) openDetail(notif);
}

onMounted(() => {
  backend.loadNotifications();
  backend.subscribeToNotifications();
  document.addEventListener('mousedown', onDocClick, true);
  document.addEventListener('nge:show-notification-detail', onShowDetail as EventListener);
  document.addEventListener('nge:preview-notification', onPreview as EventListener);
  pollTimer = setInterval(() => {
    // Skip while the tab is hidden — it'll refresh on the next visible tick.
    if (document.hidden) return;
    // New notifications arrive through the store's own check (every minute);
    // this timer only posts announcements, so one tab is not asking twice.
    // Post any scheduled "also post to chat" announcements that have come due.
    // Atomic-claimed inside, so running it on every client posts each once.
    backend.postDueChatAnnouncements();
  }, SCHEDULED_POLL_MS);
});

onUnmounted(() => {
  backend.unsubscribeFromNotifications();
  document.removeEventListener('mousedown', onDocClick, true);
  document.removeEventListener('nge:show-notification-detail', onShowDetail as EventListener);
  document.removeEventListener('nge:preview-notification', onPreview as EventListener);
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
});

// Panel mounts before auth completes (v-show), so reload once userId is available
watch(() => backend.userId, (id) => {
  if (id) backend.loadNotifications();
});

// Close detail overlay when panel hides
watch(() => props.visible, (v) => {
  if (!v) {
    openNotif.value = null;
    lightboxUrl.value = null;
  } else {
    backend.loadNotifications();
  }
});

const lightboxUrl = ref<string | null>(null);
const openNotif = ref<any | null>(null);
const confirmDeleteAll = ref(false);

// Admins get the triage loop's alerts (a new suggestion to approve, a report
// that shipped) in a tab of their own, so they stop burying everything else
// (Ames 2026-10-06: "they are clogging up my feed"). Players never see the
// tabs: a "Fixed!" note about their own report stays in their one feed.
// A third tab, Admin (Ames 2026-10-21): access requests, proofreading test
// results and players' answers to replies an admin asked for. Bug reports
// stay in Triage. Which is which: util/notif_kinds.ts, shared with the bell's
// red count.
// My Pyr and Pyr Updates, for everyone (Ames 2026-10-25, from annkri's
// report 248): what was sent to you alone, and what went to everyone or a
// group. Settings can put them back in one list.
// Hunt reports (Ames 2026-10-27: "a special category of hunt submission
// notifications"), a third side of the Admin tab: clicking one opens the
// reports queue, the oldest first (HuntReportCard).
type FeedTab = 'mine' | 'updates' | 'access' | 'admin' | 'edits' | 'triage' | 'hunt';
type AdminSide = 'access' | 'admin' | 'edits' | 'triage' | 'hunt';
const TAB_KEY = 'nge-notif-tab';
const feedTab = ref<FeedTab>((() => { try { const t = localStorage.getItem(TAB_KEY); return (['mine', 'updates', 'access', 'admin', 'edits', 'triage', 'hunt'] as string[]).includes(t || '') ? t as FeedTab : 'mine'; } catch { return 'mine'; } })());
watch(feedTab, t => { try { localStorage.setItem(TAB_KEY, t); } catch { /* private mode */ } });
const kindOf = (n: { title?: string | null }) => notifKind(n.title, backend.isAdmin);
const triageNotes = computed(() => backend.notifications.filter(n => kindOf(n) === 'triage'));
const adminNotes = computed(() => backend.notifications.filter(n => kindOf(n) === 'admin'));
const editNotes = computed(() => backend.notifications.filter(n => kindOf(n) === 'edits'));
const accessNotes = computed(() => backend.notifications.filter(n => kindOf(n) === 'access'));
// New (people asking to get in) or Upgrade (players asking for more access),
// a choice inside the Access tab (Ames 2026-11-13). Remembered.
type AccessView = 'all' | 'new' | 'upgrade';
const ACCESS_VIEW_KEY = 'nge-notif-access-view';
const accessView = ref<AccessView>((() => { try { const v = localStorage.getItem(ACCESS_VIEW_KEY); return v === 'new' || v === 'upgrade' ? v : 'all'; } catch { return 'all'; } })());
watch(accessView, v => { try { localStorage.setItem(ACCESS_VIEW_KEY, v); } catch { /* private mode */ } });
const accessNewNotes = computed(() => accessNotes.value.filter(n => accessSort(n.title) === 'new'));
const accessUpgradeNotes = computed(() => accessNotes.value.filter(n => accessSort(n.title) === 'upgrade'));
const accessShown = computed(() => accessView.value === 'new' ? accessNewNotes.value : accessView.value === 'upgrade' ? accessUpgradeNotes.value : accessNotes.value);
const huntNotes = computed(() => backend.notifications.filter(n => kindOf(n) === 'hunt'));
const mainNotes = computed(() => backend.notifications.filter(n => kindOf(n) === 'main'));
const mineNotes = computed(() => mainNotes.value.filter((n: any) => n.target_type === 'user'));
const updateNotes = computed(() => mainNotes.value.filter((n: any) => n.target_type !== 'user'));
// One feed unless the player chose categories in Settings (Ames 2026-10-27);
// admins keep their Admin tab either way ("there should still be admin notif
// feeds"), beside one Pyr tab, or beside My Pyr and Pyr Updates.
const oneList = computed(() => useUserPreferencesStore().prefs.notifCategories !== true);
const splitMain = computed(() => !oneList.value);
const showFeedTabs = computed(() => splitMain.value || showAdminGroup.value);
watch(splitMain, split => { if (!split && feedTab.value === 'updates') feedTab.value = 'mine'; }, { immediate: true });
// Player view (store.ts showAdminUi) hides the Admin and Triage tabs and
// keeps their notes out of the single list; the Player view chip in the top
// bar shows a dot when any are unread.
const showAdminTab = computed(() => backend.showAdminUi && adminNotes.value.length > 0);
// Always there for admins (Ames asked for the tab): empty, it digs back for older requests.
const showAccessTab = computed(() => backend.showAdminUi && backend.isAdmin);
const showTriageTab = computed(() => backend.showAdminUi && triageNotes.value.length > 0);
// Hunt reports only matter while a Hunt is being prepared or running (an
// admin's try of one included); the rest of the time that side is gone
// (Ames 2026-10-27: "Hunt Reports don't need to be there always, only during
// a Hunt or Hunt Prep").
const huntOn = computed(() => !!huntState.test || huntState.hunts.some(h => phaseNow(h) !== 'ended'));
const showEditsTab = computed(() => backend.showAdminUi && editNotes.value.length > 0);
const showHuntTab = computed(() => backend.showAdminUi && huntOn.value && huntNotes.value.length > 0);
watch(huntOn, on => { backend.huntReportsShown = on; }, { immediate: true });
const isAdminSide = (t: FeedTab): t is AdminSide => t === 'access' || t === 'admin' || t === 'edits' || t === 'triage' || t === 'hunt';
watch(() => backend.showAdminUi, on => { if (!on && isAdminSide(feedTab.value)) feedTab.value = 'mine'; }, { immediate: true });
// Admin and Triage share one tab, so four tabs fit (Ames 2026-10-25: "admins
// will need a wider notifications tab"). It holds both, with a switch inside
// it when both have notes; underneath they stay the two lists they were, so
// Mark read, Delete all and loading more still work on the side you are on.
const sideNotes = (t: AdminSide) => (t === 'access' ? accessShown.value : t === 'admin' ? adminNotes.value : t === 'edits' ? editNotes.value : t === 'triage' ? triageNotes.value : huntNotes.value);
const sideShown = (t: AdminSide) => (t === 'access' ? showAccessTab.value : t === 'admin' ? showAdminTab.value : t === 'edits' ? showEditsTab.value : t === 'triage' ? showTriageTab.value : showHuntTab.value);
const ADMIN_SIDES: AdminSide[] = ['access', 'admin', 'edits', 'triage', 'hunt'];
const showAdminGroup = computed(() => ADMIN_SIDES.some(sideShown));
const onAdminGroup = computed(() => isAdminSide(feedTab.value));
const showAdminSwitch = computed(() => onAdminGroup.value && ADMIN_SIDES.filter(sideShown).length > 1);
const adminGroupUnread = computed(() => unreadIn(accessNotes.value) + unreadIn(adminNotes.value) + unreadIn(editNotes.value) + unreadIn(triageNotes.value) + (huntOn.value ? unreadIn(huntNotes.value) : 0));
// The Admin side used last is kept across reloads, like the tab itself.
const SIDE_KEY = 'nge-notif-admin-side';
let lastAdminSide: AdminSide = isAdminSide(feedTab.value) ? feedTab.value
  : (() => { try { const t = localStorage.getItem(SIDE_KEY) as FeedTab | null; return t && isAdminSide(t) ? t : 'admin'; } catch { return 'admin'; } })();
watch(feedTab, t => { if (isAdminSide(t)) { lastAdminSide = t; try { localStorage.setItem(SIDE_KEY, t); } catch { /* private mode */ } } });
/** The Admin tab opens on the side used last, else whichever side has notes
 *  (Ames 2026-12-08: the one you clicked last, not the newest unread). */
function openAdminGroup() {
  let side: AdminSide = lastAdminSide;
  if (!sideShown(side)) side = ADMIN_SIDES.find(sideShown) || 'admin';
  feedTab.value = side;
}
const shownNotes = computed(() => !showFeedTabs.value ? (backend.showAdminUi ? backend.notifications : mainNotes.value)
  : isAdminSide(feedTab.value) && backend.showAdminUi ? sideNotes(feedTab.value)
  : !splitMain.value ? mainNotes.value
  : feedTab.value === 'updates' ? updateNotes.value : mineNotes.value);
/** While you were away (Ames 2026-11-20): three or more Today in Pyr
 *  updates missed fold into one card at the top (store: awayDigests). */
const awayDays = computed(() => backend.awayDigests.length);
const showAway = computed(() => awayDays.value > 0
  && !(showFeedTabs.value && isAdminSide(feedTab.value) && backend.showAdminUi)
  && !(showFeedTabs.value && splitMain.value && feedTab.value === 'mine'));
const awayRange = computed(() => {
  const ts = backend.awayDigests.map((n: any) => Date.parse(String(n.send_at || n.created_at || ''))).filter(Number.isFinite);
  if (!ts.length) return '';
  const fmt = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${fmt(Math.min(...ts))} to ${fmt(Math.max(...ts))}`;
});
const AWAY_BLOG_URL = 'https://connectome.quest/blog/whats-new/';
function closeAway() { void backend.markAwayDigestsRead(); }
// Opening the bell keeps the tab you clicked last (saved above); it used to
// jump to the tab with the newest unread note, which was nearly always Admin
// (Ames 2026-12-08: "notifications should default to my most recent clicked").
// The feed loads the newest notifications of every kind together, so one tab
// could show only two or three while triage alerts took the rest (Ames
// 2026-10-21: "this should load more than 2"). While the panel is open, the
// tab on screen asks for older ones until it has a screenful or there are
// no more.
const TAB_FILL = 12;
let filling = false;
async function fillTab() {
  if (filling || !props.visible) return;
  filling = true;
  try {
    for (let round = 0; round < 6 && shownNotes.value.length < TAB_FILL && backend.notificationsHaveMore; round++) {
      await backend.loadMoreNotifications();
    }
  } finally { filling = false; }
}
watch([() => props.visible, feedTab, () => shownNotes.value.length], () => { void fillTab(); });
const unreadIn = (list: { id: number }[]) => list.filter(n => !isRead(n.id)).length;
/** What the mark-read button marks. Mark admin read, from Access, To do and
 *  replies or Edits, marks all three, Access whatever its New/Upgrade view
 *  (Ames 2026-11-17: it marked only the view on screen, so the Admin count
 *  stayed up). Triage and Hunt reports keep their own. */
const markReadList = computed(() => {
  const t = feedTab.value;
  if (t === 'access' || t === 'admin' || t === 'edits') return [...accessNotes.value, ...adminNotes.value, ...editNotes.value];
  return isAdminSide(t) ? sideNotes(t) : mainNotes.value;
});
/** "Mark all read" on My Pyr or Pyr Updates marks both (Ames 2026-10-25);
 *  Admin and Triage keep their own. */
function markAllRead() {
  if (!showFeedTabs.value) return backend.markAllNotificationsRead();
  const list = markReadList.value;
  return backend.markAllNotificationsRead(list.map(n => n.id));
}
const digestOn = computed(() => useUserPreferencesStore().prefs.showDailyDigest !== false);
function toggleDigest() { useUserPreferencesStore().save({ showDailyDigest: !digestOn.value }); }
// "Show Today in Pyr" switched in Settings: read the feed again with it.
watch(() => useUserPreferencesStore().prefs.showDailyDigest, () => { void backend.loadNotifications(); });
watch([showAccessTab, showAdminTab, showTriageTab, showHuntTab], () => {
  // One side of the Admin tab emptied: another side, if one has notes.
  if (isAdminSide(feedTab.value) && !sideShown(feedTab.value)) feedTab.value = ADMIN_SIDES.find(sideShown) || 'mine';
});
watch(feedTab, () => { confirmDeleteAll.value = false; });   // the question was about the other tab

// With the two admin tabs showing, "Delete all" clears the tab you are on
// (Ames 2026-10-06: "dismiss just the triage notifs"), never the other one.
async function doDeleteAll() {
  confirmDeleteAll.value = false;
  if (showFeedTabs.value) await backend.dismissAllNotifications(shownNotes.value.map(n => n.id));
  else await backend.dismissAllNotifications();
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

/** Read, or a Pyr Update more than 5 days old (store.ts notifRead). */
function isRead(id: number): boolean {
  const n = backend.notifications.find((x: any) => x.id === id);
  return n ? backend.notifRead(n) : ((backend as any).notificationReads?.has?.(id) ?? false);
}

function isBadgeNotification(notif: any): boolean {
  return isAwardTitle(notif?.title);
}

/** A community milestone's notification (supabase-community-milestones.sql)
 *  carries #nge-milestone=cells:5000: a click plays the celebration again
 *  (Ames 2026-11-20). */
// Any track, so a track the server adds before the game knows it still
// plays here and never falls through to a plain link (Ames 2026-12-04,
// reports 680 and 681: "2,500 Quests" opened a new tab with an error).
function milestoneFrom(text: string): { track: string; value: number } | null {
  const m = String(text || '').match(/#nge-milestone=([a-z]{2,20}):(\d{1,9})/);
  return m ? { track: m[1], value: Number(m[2]) } : null;
}
/** The banner's line, from the notification's title: "🎊 Together we
 *  completed 2,500 Quests" reads "Together we completed 2,500 Quests." */
function milestoneTitleLine(notif: any): string {
  const t = cleanCopy(String(notif?.title || '')).replace(/^[^A-Za-z0-9]+/, '').trim();
  return t ? (/[.!?]$/.test(t) ? t : t + '.') : '';
}
/** What the milestone banner card says under CONGRATS!: the title, with its
 *  number lit (Ames 2026-12-04: "It should be a banner type notification
 *  that can trigger the celebration animation again"). */
function milestoneCard(notif: any): { before: string; num: string; after: string } | null {
  const ms = milestoneFrom(notif?.body);
  if (!ms) return null;
  const line = milestoneTitleLine(notif).replace(/\.$/, '');
  const num = ms.value.toLocaleString('en-US'), at = line.indexOf(num);
  return at < 0 ? { before: line, num: '', after: '' } : { before: line.slice(0, at), num, after: line.slice(at + num.length) };
}
function openMilestone(ms: { track: string; value: number }, notif?: any) {
  const line = notif ? milestoneTitleLine(notif) : '';
  document.dispatchEvent(new CustomEvent('nge:milestone', { detail: { ...ms, line } }));
  closeDetail();
  emit('hide');
}

function openDetail(notif: any) {
  backend.markNotificationRead(notif.id);
  const ms = milestoneFrom(notif.body);
  if (ms) { openMilestone(ms, notif); return; }
  // A Play announcement with a picture opens full screen, as it did on
  // arrival (PlayTakeover.vue; Ames 2026-11-20: "no notification that has
  // the really cool pop-up").
  if ((notif.image_url || notif.thumbnail_url) && /#nge-play=lost-fragments|#nge-play=rogue-nuclei|#nge-play=cilia-quest-2|#nge-play=glia-stage-2|#nge-race-the-lab/.test(String(notif.body || ''))) {
    document.dispatchEvent(new CustomEvent('nge:play-takeover', { detail: { notif } }));
    emit('hide');
    return;
  }
  // A hunter's report: the reports queue, the oldest open one first, already there (HuntReportCard).
  const rep = kindOf(notif) === 'hunt' ? String(notif.body || '').match(/#nge-hunt-report=(\d+)/) : null;
  if (rep) {
    document.dispatchEvent(new CustomEvent('nge:hunt-report', { detail: { id: Number(rep[1]) } }));
    emit('hide');
    return;
  }
  // A player's suggested error for a Hunt being built: the suggestions queue, at it (BuildQueueCard).
  const sug = kindOf(notif) === 'hunt' ? String(notif.body || '').match(/#nge-build-suggestion=(\d+)/) : null;
  if (sug) {
    document.dispatchEvent(new CustomEvent('nge:build-queue', { detail: { suggestion: Number(sug[1]) } }));
    emit('hide');
    return;
  }
  // The weekly recap opens the full Week in Science tab in the profile.
  if ((notif.title || '').startsWith('✨') && (notif.title || '').includes('Week in Science')) {
    // The week the recap is about, not the week now (Nseraf, report 250).
    recapWeekStart.value = weekFromRecapTitle(notif.title || '');
    recapMonth.value = null;
    recapYear.value = null;
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'weekInScience' } }));
    emit('hide');
    return;
  }
  // The monthly recap opens the same tab switched to its month.
  if ((notif.title || '').startsWith('✨') && (notif.title || '').includes('Month in Science')) {
    recapMonth.value = monthFromRecapTitle(notif.title || '');
    recapWeekStart.value = null;
    recapYear.value = null;
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'weekInScience' } }));
    emit('hide');
    return;
  }
  // The yearly recap (Sep 28): the same tab, switched to that Pyr year.
  if ((notif.title || '').startsWith('✨') && (notif.title || '').includes('Year in Science')) {
    recapYear.value = yearFromRecapTitle(notif.title || '');
    recapMonth.value = null;
    recapWeekStart.value = null;
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'weekInScience' } }));
    emit('hide');
    return;
  }
  // The Hunt (Ames 2026-10-20): its announcement, start and end open the Hunt panel.
  if ((notif.title || '').startsWith('🔎 The Hunt')) {
    document.dispatchEvent(new CustomEvent('nge:hunt-open', { detail: { title: String(notif.title) } }));
    emit('hide');
    return;
  }
  const accessTitle = String(notif.title || '');
  // Admins: every access note opens the Access page (Ames 2026-11-12:
  // "clicking an access notif should open the access dash"), at the person
  // when the note names their email.
  // A Retina request opens their examples in the view, here (Ames
  // 2026-11-19: "it was supposed to open their access request"); Admin Hub
  // when it is no longer waiting.
  const retinaFrom = backend.isAdmin ? (accessTitle.match(/^🔬 Retina access request from (.+?)(?: \(try \d+\))?$/) || [])[1] : '';
  if (retinaFrom) {
    emit('hide');
    // Not waiting any more: Admin Hub > Access requests, in place (a new tab
    // opened after the lookup would be stopped as a pop up).
    void reviewRequestByName(retinaFrom).catch(() => false).then(ok => { if (!ok) document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'access' } })); });
    return;
  }
  if (backend.isAdmin && (kindOf(notif) === 'access' || accessTitle.startsWith('🔑 Invite used'))) {
    openAccessPage(notif.body, notif.title);
    emit('hide');
    return;
  }
  // Retina access requests (Ames 2026-10-16): a reviewer's note opens Admin
  // Hub > Access requests; a player's notes or invite open their panel.
  // A dataset access request opens the same tab, where Dataset requests has
  // Granted (Ames 2026-10-28).
  // The Access update itself opens to its own list of who asked and who was
  // let in (Ames 2026-11-06), with a link to the full list at the end.
  if (accessTitle.startsWith('🔬 Retina access request from') || (accessTitle.startsWith('🔓 Dataset access request') && backend.isAdmin)) {
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'access' } }));
    emit('hide');
    return;
  }
  if (accessTitle === '🔬 Notes on your retina access request' || (accessTitle === '🎉 Congratulations! Your edit access has been granted!' || accessTitle === '🎉 You are invited to the retina')) {
    document.dispatchEvent(new CustomEvent('nge:access-open'));
    emit('hide');
    return;
  }
  // A beta access request opens Admin Hub > Pilot testers, where Beta
  // requests has Let them in (Ames 2026-10-26).
  if (accessTitle.startsWith('🔑 Beta access request') && backend.isAdmin) {
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'pilot' } }));
    emit('hide');
    return;
  }
  // The Proofreading Test (Ames 2026-10-21): an admin's note of a result
  // opens Admin Hub > Test tries; "Your turn" opens the test itself.
  if (accessTitle.startsWith('Proofreading Test: ') && backend.isAdmin) {
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'tests' } }));
    emit('hide');
    return;
  }
  if (accessTitle === 'Your turn: the Proofreading Test') {
    document.dispatchEvent(new CustomEvent('nge:test-start'));
    emit('hide');
    return;
  }
  // Triage alerts open the triage board on its own page, in a new tab
  // (Ames 2026-10-05), so the game stays where it is.
  if ((notif.title || '').startsWith('🗂')) {
    // Open on THAT report (Ames 2026-10-05). The note quotes the report, so
    // leave the quote for the board to find its card by. Through this
    // browser's own storage, never the address.
    try {
      const quoted = String(notif.body || '').match(/^"([\s\S]*?)" Claude has a suggestion/)?.[1] || '';
      const excerpt = quoted.replace(/\.\.\.$/, '').replace(/\s+/g, ' ').trim();
      if (excerpt) window.localStorage.setItem('nge_triage_focus', JSON.stringify({ excerpt, at: Date.now() }));
    } catch { /* the board still opens */ }
    // Newer alerts name their report: open that card exactly.
    const reportId = String(notif.body || '').match(/#nge-triage-report=([0-9a-f-]{36})/i)?.[1];
    window.open(`${window.location.origin}${window.location.pathname}?triage=board${reportId ? `&report=${reportId}` : ''}`, '_blank', 'noopener');
    emit('hide');
    return;
  }
  // Badge notifications trigger the hero celebration overlay
  if (isBadgeNotification(notif)) {
    backend.pendingBadgeCelebration = {
      title: notif.title,
      body: notif.body || '',
      imageUrl: notif.image_url || notif.thumbnail_url || '',
    };
    emit('hide');
    return;
  }
  openNotif.value = notif;
}

function closeDetail() {
  openNotif.value = null;
  helpSolvedNote.value = '';
}

// ── "Was your help request answered?" (Ames 2026-10-21) ──────────────────
// The reminder a day after a reply links #nge-help-solved=<request id>
// (functions/help-reminder.js). That link marks the request solved here,
// instead of going anywhere.
const helpSolvedNote = ref('');
/** Play Lost Fragments was pressed without edit access on Retina. */
const playBlocked = ref(false);
watch(openNotif, () => { playBlocked.value = false; });
function openAccessForm() {
  playBlocked.value = false;
  closeDetail();
  emit('hide');
  document.dispatchEvent(new CustomEvent('nge:access-open'));
}
/** The Champions card's Go to Quests button: Cilia Quest play on Retina, or
 *  the access page for a player who cannot quest yet (Ames 2026-11-30). */
async function goQuests() {
  if (!canQuest()) await settleAccess().catch(() => undefined);
  if (!canQuest()) { openAccessForm(); return; }
  closeDetail();
  emit('hide');
  void flyNurroAcross();
  void startPlay('quests');
}
async function onDetailBodyClick(e: MouseEvent) {
  const a = (e.target as HTMLElement | null)?.closest?.('a') as HTMLAnchorElement | null;
  // "[Play Lost Fragments](#nge-play=lost-fragments)" in a notification: a big
  // button that starts Lost Fragments play, with Nurro flying ahead (Ames
  // 2026-11-20: "make the notification awesome and take them to Nugget play mode"; the name stayed Lost Fragments).
  const msLink = milestoneFrom(a?.getAttribute('href') || '');
  if (msLink) { e.preventDefault(); openMilestone(msLink, openNotif.value); return; }
  // "[Go to Quests](#nge-play=quests)" does the same for Cilia Quests (Ames 2026-11-30).
  const playHref = a?.getAttribute('href');
  // "[Play Rogue Nuclei](#nge-play=rogue-nuclei)" the same, into Rogue Nuclei (Ames 2026-12-18).
  if (playHref === '#nge-play=lost-fragments' || playHref === '#nge-play=quests' || playHref === '#nge-play=rogue-nuclei' || playHref === '#nge-play=cilia-quest-2' || playHref === '#nge-play=glia-stage-2') {
    e.preventDefault();
    // Lost Fragments needs edit access on Retina. Without it, say so here and
    // point to the access form (Ames 2026-11-20: "if someone receives the
    // notification and they don't have [Retina] access, it should have a
    // follow-up pop-up").
    if (!canQuest()) { await settleAccess().catch(() => undefined); }
    if (!canQuest()) { playBlocked.value = true; return; }
    closeDetail();
    emit('hide');
    void flyNurroAcross();
    void (playHref === '#nge-play=rogue-nuclei' ? startMode('rogue') : playHref === '#nge-play=cilia-quest-2' ? startMode('quests2') : playHref === '#nge-play=glia-stage-2' ? startMode('gliasplit') : startPlay(playHref === '#nge-play=quests' ? 'quests' : 'fragments'));
    return;
  }
  // A tutorial edit to approve: its before and after show here, and this
  // link opens Admin Hub > Tutorial edits (tutorial_edits.ts).
  if (a?.getAttribute('href') === ACCESS_LIST_LINK || a?.getAttribute('href') === BETA_LIST_LINK) {
    e.preventDefault();
    openAccessPage();
    closeDetail();
    emit('hide');
    return;
  }
  // An admin's edit of an in-game text (functions/edit-notify.js): put the old text back, or open it to edit.
  const rv = a?.getAttribute('href')?.match(/^#nge-text-revert=(\d{1,12})$/);
  if (rv) {
    e.preventDefault();
    helpSolvedNote.value = 'Checking that edit...';
    const r = await revertTextEdit(Number(rv[1]));
    helpSolvedNote.value = r.message;
    return;
  }
  const op = a?.getAttribute('href')?.match(/^#nge-text-open=([a-z0-9_.-]{1,64})$/);
  if (op) {
    e.preventDefault();
    closeDetail();
    emit('hide');
    openTextForEdit(op[1]);
    return;
  }
  if (a?.getAttribute('href') === '#nge-tutorial-edits') {
    e.preventDefault();
    document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { tab: 'tutorialEdits' } }));
    emit('hide');
    return;
  }
  // A hunter's report (Ames 2026-10-26): its card opens docked under the top bar (HuntReportCard), the view free.
  const rep = a?.getAttribute('href')?.match(/^#nge-hunt-report=(\d+)$/);
  if (rep) {
    e.preventDefault();
    document.dispatchEvent(new CustomEvent('nge:hunt-report', { detail: { id: Number(rep[1]) } }));
    closeDetail();
    emit('hide');
    return;
  }
  // The Hunt Builder (Ames 2026-10-27: "Can we have a button that jumps me to the Hunt Builder?"): a suggestion
  // opens the queue at it; Help build opens the helper's box on the cell.
  const sug = a?.getAttribute('href')?.match(/^#nge-build-suggestion=(\d+)$/);
  if (sug) {
    e.preventDefault();
    document.dispatchEvent(new CustomEvent('nge:build-queue', { detail: { suggestion: Number(sug[1]) } }));
    closeDetail();
    emit('hide');
    return;
  }
  // "Explore MEC" on a dataset access grant (Ames 2026-10-28): CAVE is asked
  // again (the access is new), then the dataset opens.
  const go = a?.getAttribute('href')?.match(/^#nge-open-dataset=([a-z0-9_]{2,40})$/);
  if (go) {
    e.preventDefault();
    const ds = DATASETS.find(d => d.id === go[1]);
    closeDetail();
    emit('hide');
    if (ds) { await refreshDatasetPermissions(); await switchToDataset(ds); }
    return;
  }
  // Race the Lab (Ames 2026-11-30): the notification's link opens the card.
  if (a?.getAttribute('href') === '#nge-race-the-lab') {
    e.preventDefault();
    closeDetail();
    emit('hide');
    document.dispatchEvent(new Event('nge:open-race-the-lab'));
    return;
  }
  if (a?.getAttribute('href') === '#nge-help-build') {
    e.preventDefault();
    document.dispatchEvent(new CustomEvent('nge:help-build'));
    closeDetail();
    emit('hide');
    return;
  }
  const m = a?.getAttribute('href')?.match(/^#nge-help-solved=([0-9a-f-]{1,40})$/i);
  if (!m) {
    // An in-game # link this panel does not know never leaves the game: not
    // a new tab, and not the address bar, where Pyr reads # as a view (Ames
    // 2026-12-04: "This type of link should not open in a new tab").
    const h = a?.getAttribute('href') || '';
    if (h.startsWith('#') && !h.startsWith('#!')) e.preventDefault();
    return;
  }
  e.preventDefault();
  await markReminderSolved(m[1]);
}
async function markReminderSolved(id: string) {
  const help = useHelpRequestStore();
  if (!help.requests.length) { try { await help.load(); } catch { /* said below */ } }
  const req = help.requests.find(r => r.id === id);
  if (!req) { helpSolvedNote.value = 'That help request is no longer there.'; return; }
  if (req.resolved) { helpSolvedNote.value = 'This request is already marked solved.'; return; }
  if (req.userId && req.userId !== backend.userId && !backend.isAdmin) { helpSolvedNote.value = 'Only the player who asked can mark this solved.'; return; }
  const ok = await help.resolve(req.id);
  helpSolvedNote.value = ok ? 'Marked solved. Thanks for letting the helpers know!' : 'That did not work. Try Mark solved in the Help tab.';
}

/** The reminder's own buttons (Ames 2026-10-25): mark it solved, and open the
 *  view, the helper's from their latest reply or else the one the request
 *  was asked from. */
const reminderId = computed(() => String(openNotif.value?.body ?? '').match(/#nge-help-solved=([0-9a-f-]{1,40})/i)?.[1] ?? '');
const reminderReq = ref<any>(null);
watch(reminderId, async id => {
  reminderReq.value = null;
  if (!id) return;
  const help = useHelpRequestStore();
  if (!help.requests.length) { try { await help.load(); } catch { return; } }
  if (reminderId.value === id) reminderReq.value = help.requests.find(r => r.id === id) ?? null;
}, { immediate: true });
const reminderView = computed(() => {
  const r = reminderReq.value;
  if (!r) return { url: '', label: '' };
  const replies = [...(r.responses || [])].reverse();
  const fromHelper = replies.find((x: any) => x.url)?.url;
  if (fromHelper) return { url: fromHelper, label: "Open the helper's view" };
  return r.viewUrl ? { url: r.viewUrl, label: 'Open your view' } : { url: '', label: '' };
});
function openReminderView() {
  const url = reminderView.value.url;
  if (!url) return;
  closeDetail();
  emit('hide');
  if (!openStartLink(url)) window.open(url, '_blank', 'noopener');
}

// ── A reply the team asked for (Ames 2026-10-13) ─────────────────────────
// An update on your own report can come with a reply box: an approver ticked
// "Ask for a reply" on the triage board. One reply, text only; it goes to the
// server, which checks the report is yours (functions/report-reply.js). Every
// other notification has no reply_triage_id and looks exactly as before.
const REPLY_MAX = 1000;
const replyDraft = ref('');
const replySending = ref(false);
const replyError = ref('');
const replyJustSent = ref(false);
// A reply can carry what a report carries (Ames 2026-10-13): a screenshot,
// the view the player is looking at, and their recent console messages.
const replyShot = ref('');
const showReplyShot = ref(false);
const replyAttachView = ref(true);
const replyAttachConsole = ref(true);
const replyConsoleCount = ref(0);
const replyNote = ref('');
// Sending can take a few seconds (making the view link, then the server), so
// it shows its progress the way a bug report does, and a sent reply gets the
// report's "signal received" moment (Ames 2026-10-14).
type ReplyStage = 'view' | 'send';
const replyStage = ref<ReplyStage>('send');
const replySteps = computed(() => [
  ...(replyAttachView.value ? [{ key: 'view' as ReplyStage, label: 'Saving your view' }] : []),
  { key: 'send' as ReplyStage, label: 'Sending your reply' },
]);
const replyStepsDone = computed(() => Math.max(0, replySteps.value.map(x => x.key).indexOf(replyStage.value)));
function replyStepState(key: ReplyStage): 'done' | 'now' | 'todo' {
  const order = replySteps.value.map(x => x.key);
  const at = order.indexOf(replyStage.value), mine = order.indexOf(key);
  return mine < at ? 'done' : mine === at ? 'now' : 'todo';
}
const replySeed = ref(1);
const replySentWith = ref<{ k: string; v: string }[]>([]);
function onReplyShot(payload: { url: string }) { replyShot.value = payload.url; showReplyShot.value = false; replyError.value = ''; }
const asksReply = (n: any) => !!n && !n.preview && !!n.reply_triage_id && n.target_type === 'user' && n.target_id === backend.userId;
const replyAsked = computed(() => asksReply(openNotif.value));
watch(() => openNotif.value?.id, () => {
  replyDraft.value = ''; replyError.value = ''; replyJustSent.value = false;
  replyShot.value = ''; replyNote.value = ''; replyAttachView.value = true; replyAttachConsole.value = true;
  replyConsoleCount.value = recentConsoleCount();
});
async function sendReply() {
  const notif = openNotif.value;
  const text = replyDraft.value.trim();
  if (!notif || !text || replySending.value) return;
  replySending.value = true;
  replyError.value = '';
  replySeed.value = 1 + Math.floor(Math.random() * 1e6);
  replyStage.value = replyAttachView.value ? 'view' : 'send';
  try {
    // The view and the console messages are read at the moment of sending.
    // A link that will not come is given up on, so the reply itself is never held.
    const viewUrl = replyAttachView.value
      ? await Promise.race([mintShortStateLink().catch(() => null), new Promise<null>(r => setTimeout(() => r(null), 8000))])
      : null;
    replyStage.value = 'send';
    const consoleLog = replyAttachConsole.value && recentConsoleCount() ? recentConsoleText() : '';
    let dataset = '';
    try { dataset = canonicalDataset(currentDatasetTag()) || ''; } catch { /* no viewer */ }
    const out: any = await secureWrite('reply.send', {
      notificationId: notif.id, text,
      screenshotUrl: replyShot.value || undefined, viewUrl: viewUrl || undefined, consoleLog: consoleLog || undefined,
      dataset: dataset || undefined, build: typeof NGE_BUILD !== 'undefined' && NGE_BUILD ? String(NGE_BUILD).slice(0, 40) : undefined,
    });
    notif.reply_text = out?.reply_text ?? text;
    notif.replied_at = out?.replied_at ?? new Date().toISOString();
    notif.reply_screenshot_url = out?.reply_screenshot_url ?? null;
    notif.reply_view_url = out?.reply_view_url ?? null;
    replyNote.value = out?.parts_saved === false ? 'Your words were sent. The screenshot, view and console messages could not be kept this time.'
      : (replyAttachView.value && !viewUrl ? 'Sent, without your view: a link to it could not be made.' : '');
    const consoleLines = Number(out?.console_lines) || 0;
    replySentWith.value = [
      { k: 'Words', v: String(text.split(/\s+/).filter(Boolean).length) },
      { k: 'Screenshot', v: out?.reply_screenshot_url ? 'Yes' : 'No' },
      { k: 'View', v: out?.reply_view_url ? 'Yes' : 'No' },
      { k: 'Console', v: consoleLines ? `${consoleLines} lines` : 'None' },
    ];
    replyJustSent.value = true;
    replyDraft.value = '';
  } catch (e: any) {
    // Already answered from another window: show that reply instead.
    await backend.loadNotifications().catch(() => {});
    const fresh: any = backend.notifications.find((n: any) => n.id === notif.id);
    if (fresh?.replied_at && openNotif.value?.id === notif.id) openNotif.value = fresh;
    else replyError.value = `Your reply was not sent: ${e?.message ?? 'please try again'}`;
  } finally {
    replySending.value = false;
  }
}

// ── A review of a Cilia Quest cell (Celia and Ames 2026-11-05) ─────────────
// The reviewer's notes are in the body; under them, the player sends back an
// updated link and notes, in separate boxes, straight to the quest sheet
// (src/quest_review.ts). Where the review stands is read from the sheet when
// the notification opens, so a reply from another window shows here too.
const QR_NOTES_MAX = 1000;
const qrState = ref<ReviewState | null>(null);
const qrLoading = ref(false);
const qrLoadError = ref('');
const qrLink = ref('');
const qrNotes = ref('');
const qrSending = ref(false);
const qrError = ref('');
const qrJustSent = ref(false);
const qrSegment = computed(() => (openNotif.value && isQuestReview(openNotif.value) && openNotif.value.target_id === backend.userId) ? reviewSegment(openNotif.value.body) : '');
const qrReviewLink = computed(() => qrSegment.value ? reviewLinkIn(openNotif.value?.body) : '');
const qrLinkOk = computed(() => !qrLink.value.trim() || /^https:\/\/[^\s"'<>]+$/i.test(qrLink.value.trim()));
const qrCanSend = computed(() => !qrSending.value && qrLinkOk.value && !!(qrLink.value.trim() || qrNotes.value.trim()));
watch(qrSegment, async (seg) => {
  qrState.value = null; qrLoadError.value = ''; qrLink.value = ''; qrNotes.value = ''; qrError.value = ''; qrJustSent.value = false;
  if (!seg) return;
  qrLoading.value = true;
  try {
    const st = await getReview(seg);
    if (qrSegment.value === seg) qrState.value = st;
  } catch (e: any) {
    if (qrSegment.value === seg) qrLoadError.value = e?.message || 'Where this review stands could not be read.';
  } finally {
    if (qrSegment.value === seg) qrLoading.value = false;
  }
}, { immediate: true });
/** The view on screen, as a share link, for the link box. */
async function qrUseMyView() {
  qrError.value = '';
  const link = await Promise.race([mintShortStateLink().catch(() => null), new Promise<null>(r => setTimeout(() => r(null), 8000))]);
  if (link) qrLink.value = link;
  else qrError.value = 'A link to your view could not be made. Use Share in the top bar and paste the link here.';
}
async function qrSend() {
  const seg = qrSegment.value;
  if (!seg || !qrCanSend.value) return;
  qrSending.value = true; qrError.value = '';
  try {
    const out = await replyToReview(seg, qrLink.value.trim(), qrNotes.value.trim());
    qrState.value = { ...(qrState.value as ReviewState), status: out.status, playerLink: out.playerLink, playerNotes: out.playerNotes };
    qrJustSent.value = true;
  } catch (e: any) {
    qrError.value = `Your update was not sent: ${e?.message ?? 'please try again'}`;
    try { qrState.value = await getReview(seg); } catch { /* keep what is shown */ }
  } finally {
    qrSending.value = false;
  }
}
/** Go to the cell, the way the Quests tab does: its Start Link, else its
 *  soma. On another dataset, the Quests tab (it offers the switch).
 *  Everything is read BEFORE the notification closes: closing it empties
 *  qrSegment, qrState and qrReviewLink (Celia 2026-11-06: the buttons did
 *  nothing; the reviewer's link was read after it was gone, and a jump to a
 *  bare segment ID never moved the view). */
function qrJump() {
  const seg = qrSegment.value;
  if (!seg) return;
  const start = qrState.value?.startLink || '';
  const soma = (qrState.value?.soma || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  let here = false;
  try { here = canonicalDataset(currentDatasetTag()) === QUEST_DATASET; } catch { /* no viewer */ }
  closeDetail();
  emit('hide');
  if (!here) { document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'quests' } })); return; }
  if (start && openStartLink(start)) return;
  useCellHistoryStore().jumpToCell(seg, soma?.length === 3 ? soma as [number, number, number] : undefined);
}
function qrOpenReviewLink() {
  const link = qrReviewLink.value;
  if (!link) return;
  closeDetail();
  emit('hide');
  // A link this game cannot load in place opens in a new tab instead.
  if (!openStartLink(link)) window.open(link, '_blank', 'noopener');
}
function qrOpenQuests() {
  closeDetail();
  emit('hide');
  document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'quests' } }));
}

// Weekly Champions: a name opens that player's profile (Ames 2026-10-05).
// The broadcast carries names only, so they are matched to players here,
// once, when a champions broadcast is opened. A name two players share, or
// one that has since changed, simply is not a link.
const championIds = ref<Record<string, string>>({});
let championIdsLoaded = false;
async function loadChampionIds() {
  if (championIdsLoaded) return;
  championIdsLoaded = true;
  try {
    const { supabase } = await import('../supabase');
    const { data, error } = await supabase.from('user_edit_counts').select('id, display_name').limit(10000);
    if (error || !data) { championIdsLoaded = false; return; }
    const seen: Record<string, string | null> = {};
    for (const r of data as any[]) {
      const k = String(r.display_name || '').trim().toLowerCase();
      if (!k) continue;
      seen[k] = k in seen ? null : String(r.id);
    }
    const out: Record<string, string> = {};
    for (const k in seen) if (seen[k]) out[k] = seen[k] as string;
    championIds.value = out;
  } catch { championIdsLoaded = false; }
}
const championId = (name: string) => championIds.value[String(name || '').trim().toLowerCase()] || '';
function openChampion(name: string) {
  const userId = championId(name);
  if (!userId) return;
  closeDetail();
  emit('hide');
  document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { userId } }));
}

function isHelpNotification(notif: any): boolean {
  return notif?.title?.includes('help request') || notif?.title?.includes('Response to your');
}

async function openHelpTab() {
  const id = await helpRequestFor(openNotif.value);
  closeDetail();
  emit('hide');
  emit('open-help');
  if (id) useHelpRequestStore().focusId = id;
}

/** Which help request a help notification is about (Ames 2026-10-24: "open
 *  not just the help tab but the specific help request"). The reminder links
 *  its request; a reply note says only "<name> responded[ on <cell>]: <reply>",
 *  so it is matched to your request whose reply says the same, then by cell. */
async function helpRequestFor(n: any): Promise<string | null> {
  const body = String(n?.body ?? '');
  const linked = body.match(/#nge-help-solved=([0-9a-f-]{1,40})/i);
  if (linked) return linked[1];
  const m = body.match(/^(.*?) responded(?: on (\S+))?: ([\s\S]*)$/);
  if (!m) return null;
  const [, who, seg, note] = m;
  const help = useHelpRequestStore();
  if (!help.requests.length) { try { await help.load(); } catch { return null; } }
  const head = note.trim().slice(0, 60);
  const mineFirst = [...help.requests].sort((a, b) => Number(b.userId === backend.userId) - Number(a.userId === backend.userId));
  const said = (r: any, byWho: boolean) => (r.responses || []).some((x: any) =>
    head && String(x.note || '').trim().startsWith(head) && (!byWho || (x.userName || '') === who));
  const hit = mineFirst.find(r => said(r, true)) || mineFirst.find(r => said(r, false))
    || (seg ? mineFirst.find(r => r.segId === seg) : undefined);
  return hit?.id ?? null;
}

/** Sanitize stored Markdown, including generated URLs; remote images are omitted. */
const renderMarkdown = (text: string) => renderSafeMarkdown(text, true);

// A wide picture (a screenshot, a render) gets the larger share of a wider
// card; a square or tall one (a Nurro card) keeps the narrower column, where
// it already fills its space (Ames 2026-10-10: "so much empty space").
const pictureWide = ref(false);
// A wide picture takes the larger column only beside a short note. Beside a
// long one (the daily "Today in Pyr" list) it squeezed the text into a
// narrow strip down the right (Ames 2026-10-10): there the words are the
// point, so the picture keeps its ordinary column and the text gets the room.
const LONG_READ_CHARS = 600;
const longRead = computed(() => String(openNotif.value?.body ?? '').length > LONG_READ_CHARS);
/** Just a title and a picture (Ames 2026-10-24): laid out like a video note,
 *  the title on top and the picture across the card below it, with no empty
 *  text column beside the picture. */
/** The advent forest's daily notification (Ames 2026-12-06: "It should just be
 *  the image and when you click the door opens and it sends you to a new tab
 *  to see the cell"): its picture is static/images/advent/advent-NN.jpg, the
 *  day on its door. The picture alone; a press swings the door open, then the
 *  day's cell opens in a new tab. */
const adventDay = computed(() => {
  const m = String(openNotif.value?.image_url || '').match(/\/advent\/advent-(\d\d)\.jpg(\?.*)?$/);   // a ?v= on the end brings a redrawn picture past the cache
  return m ? parseInt(m[1], 10) : 0;
});
const adventOpening = ref(false);
function openAdventDoor() {
  if (adventOpening.value || !adventDay.value) return;
  const url = `${window.location.origin}/?tree=forest&day=${adventDay.value}`;
  const calm = document.body.classList.contains('nge-calm') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  adventOpening.value = true;
  setTimeout(() => {
    // Still inside the press's allowance for a new tab; if the browser refuses, the cell opens here.
    // A new tab only (Ames 2026-12-06: it also replaced the game's own view; asked for with 'noopener', a new
    // tab reports nothing back, and the fallback took that for a refusal).
    const w = window.open(url, '_blank');
    if (w) { try { w.opener = null; } catch { /* its own business */ } }
    setTimeout(() => { adventOpening.value = false; }, 900);
  }, calm ? 0 : 950);
}
/** A picture whose only words are "[Go to Quests](#nge-play=quests)": the
 *  picture alone, with that button under it (Ames 2026-12-07, the Quest
 *  Achievements launch card). The button's words are the link's. */
const PICTURE_QUESTS_RE = /^\s*\[([^\]]{1,40})\]\(#nge-play=quests\)\s*$/;
const pictureQuestsButton = computed(() => {
  const n = openNotif.value;
  if (!n || !(n.image_url || n.thumbnail_url)) return '';
  return String(n.body ?? '').match(PICTURE_QUESTS_RE)?.[1]?.trim() || '';
});
const pictureOnly = computed(() => {
  const n = openNotif.value;
  if (!n || !(n.image_url || n.thumbnail_url)) return false;
  if (adventDay.value) return true;
  if (champions.value || replyAsked.value || isHelpNotification(n)) return false;
  if (pictureQuestsButton.value) return true;
  return !cleanCopy(String(n.body ?? '')).trim();
});
/** Today in Pyr ends with what players did, "Players made 1,234 edits and
 *  completed 12 cells." (scripts/daily-deploy-digest.mjs). That line is shown
 *  as two numbers under the picture, to the left of the text (Ames
 *  2026-10-23), and left out of the text itself. */
const DIGEST_STATS = /(?:^|\n)\s*Players made ([\d,]+) edits? and completed ([\d,]+) cells?\.\s*$/;
const digestStats = computed(() => {
  const n = openNotif.value;
  if (!n || !String(n.title || '').startsWith('Today in Pyr')) return null;
  const m = String(n.body || '').match(DIGEST_STATS);
  return m ? { edits: m[1], cells: m[2], editsOne: m[1] === '1', cellsOne: m[2] === '1' } : null;
});
/** A player's reply names its report: the bell opens that card on the triage board. */
const TRIAGE_MARK = /\s*#nge-triage-report=([0-9a-f-]{36})\s*$/i;
const triageReportId = computed(() => String(openNotif.value?.body ?? '').match(TRIAGE_MARK)?.[1] ?? '');
/** The Access page (?triage=access) in its own tab, at the first email the
 *  note names, if any. Notes escape what players typed ("joe\@mail\.com"). */
// Ames 2026-11-17: "clicking this link (or any related access notif) should
// take me to the access dash with their card selected". The name after
// "from" in the title finds them when the note has no email (the Retina's).
function openAccessPage(body?: string | null, title?: string | null) {
  const text = String(body || '').replace(/\\([\\`*_{}[\]()#+\-.!|<>~&:@])/g, '$1');
  const email = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/) || [])[0];
  const person = email && !/@(eyewire\.(org|ai)|connectome\.quest)$/i.test(email) ? `&person=${encodeURIComponent(email.toLowerCase())}` : '';
  const from = (String(title || '').match(/\bfrom (.+?)(?: \(try \d+\))?$/) || [])[1];
  const who = from ? `&who=${encodeURIComponent(from.trim())}` : '';
  window.open(`${window.location.origin}${window.location.pathname}?triage=access${person}${who}`, '_blank', 'noopener');
}
function openTriageReport() {
  window.open(`${window.location.origin}${window.location.pathname}?triage=board&report=${triageReportId.value}`, '_blank', 'noopener');
}
const ACCESS_LIST_LINK = '#nge-access-requests';
// And to the Beta requests (Celia 2026-11-09: she wants both).
const BETA_LIST_LINK = '#nge-beta-requests';
const detailBody = computed(() => {
  let body = String(openNotif.value?.body ?? '').replace(TRIAGE_MARK, '');
  // The daily and weekly Access notes end with the way to the full list.
  if (String(openNotif.value?.title ?? '').startsWith('🔑 Access') && !body.includes(ACCESS_LIST_LINK)) {
    body += `

[Open dataset access requests](${ACCESS_LIST_LINK})

[Open Beta requests](${BETA_LIST_LINK})`;
  }
  return digestStats.value ? body.replace(DIGEST_STATS, '') : body;
});
function onPictureLoad(e: Event) {
  const img = e.target as HTMLImageElement;
  pictureWide.value = img.naturalWidth >= 600 && img.naturalWidth / Math.max(1, img.naturalHeight) >= 1.25;
}
watch(openNotif, () => { pictureWide.value = false; });

/** Markdown stripped to plain text, for the compact card preview line. */
function plainText(text: string): string {
  return (text || '').replace(/\s*#nge-triage-report=[0-9a-f-]{36}\s*$/i, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/\[(.+?)\]\((.+?)\)/g, '$1')
    // The tags a note may carry (an edit note's <strong>, <em>, <del> and <mark>,
    // functions/edit-notify.js) and its quote marks are for the open note only;
    // the preview line shows the words (Ames 2026-11-12: "clean up the tags").
    // A tag a player typed is escaped (\<) and survives as text.
    .replace(/(^|[^\\])<\/?[a-z][a-z0-9]*\b[^<>]*>/gi, '$1')
    .replace(/(^|[^\\])<\/?[a-z][a-z0-9]*\b[^<>]*>/gi, '$1')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    // Escaped characters lose the backslash (the server escapes what a
    // player typed, so emails read "joe\@mail\.com" here otherwise).
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~&:@])/g, '$1');
}

/**
 * Amy's copy rules at render time: no em or en dashes anywhere user facing.
 * Older notifications were stored with them, so the display cleans them rather
 * than trusting the data. Date and number ranges read "to"; any other dash
 * becomes a comma. Only spaces and tabs are consumed, never newlines, so
 * Markdown line structure survives.
 */
/** "🗂️ New Triage from Celia D": the name in its own color (Ames 2026-11-14). */
function triageFrom(title: string | null | undefined): { lead: string; who: string } | null {
  const m = /^(🗂️?\s*New Triage from )(.+)$/u.exec(String(title || ''));
  return m ? { lead: m[1], who: m[2] } : null;
}
function cleanCopy(text: string): string {
  if (!text) return '';
  return String(text)
    // Achievement notes carry no emoji, and say Achievement (Ames 2026-10-27: "we don't need emoji in the
    // achievement text"); older ones are cleaned here, including "award! — description" (a stray comma once dashes go).
    .replace(/^\s*(?:\p{Extended_Pictographic}\uFE0F?\s*)+(?=New Achievement)/u, '')
    .replace(/" award!\s*[—–]\s*/g, '" Achievement! ')
    .replace(/" award!/g, '" Achievement!')
    // Hunt reports sent before 2026-10-27 said "mark it not real" (Ames: "Add it to the answers or Dismiss")
    .replace(/add it to the answers or mark it not real\./g, 'add it to the answers or dismiss it.')
    // "Sep 21 – Sep 27" and "Dec 29, 2025 – Jan 4, 2026" become "... to ..."
    .replace(/([A-Z][a-z]{2,8}\.?[ \t]+\d{1,2}(?:,[ \t]*\d{4})?)[ \t]*[–—][ \t]*(?=[A-Z][a-z]{2,8}\.?[ \t]+\d{1,2})/g, '$1 to ')
    // "10–20" becomes "10 to 20"
    .replace(/(\d)[ \t]*[–—][ \t]*(?=\d)/g, '$1 to ')
    // a dash that opens a line is dropped, anything else is a comma
    .replace(/^[ \t]*[–—][ \t]*/gm, '')
    .replace(/[ \t]*[–—][ \t]*/g, ', ')
    // tidy what the comma swap can leave behind
    .replace(/,[ \t]*,/g, ',')
    .replace(/,[ \t]*([.!?;:])/g, '$1')
    .replace(/,[ \t]*$/gm, '');
}

/* ── Weekly Champions ─────────────────────────────────────────────────────
   scripts/weekly-leaderboard-broadcast.mjs writes the body as Markdown lines:
     🎉 **Big congratulations to this week's champions!**
     **Top Editors**
     🥇  **Name**, 19 edits          (older rows: "**Name** — 19 edits")
     4.  **Name**, 3 edits
     **Most Cells**
     _no activity this week_
     Across all datasets, ...
   parseChampions() reads that shape back into sections for the podium view.
   Anything it does not recognise inside a section returns null, and the
   detail view falls back to the ordinary Markdown rendering. */
interface ChampEntry { rank: number; name: string; count: string; unit: string }
interface ChampSection { label: string; entries: ChampEntry[]; empty: boolean }
interface ChampionsView { kind: string; range: string; intro: string; sections: ChampSection[]; outro: string; playQuests: boolean }

const CHAMP_MEDALS = ['🥇', '🥈', '🥉'];
const CHAMP_HEAD_RE = /^(?:\*\*([^*]+?)\*\*:?|#{1,4}\s+(.+))$/;
const CHAMP_ENTRY_RE = /^(🥇|🥈|🥉|\d{1,3}\.)\s*\*\*(.+?)\*\*\s*(?:[–—:,-]\s*)?(\d[\d,.]*)\s*(.*)$/u;
const CHAMP_EMPTY_RE = /^[_*\s]*no activity this (?:week|month)[_*\s.!]*$/i;

/** Bold markers and a wrapping _emphasis_ off, dashes cleaned. Gentle on
 *  purpose: a display name like "amy_r_s" keeps its underscores. */
function stripMd(text: string): string {
  return cleanCopy(text)
    .replace(/\*\*/g, '')
    .replace(/(^|\s)_(\S(?:.*?\S)?)_(?=\s|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseChampions(notif: any): ChampionsView | null {
  const title = String(notif?.title || '');
  // Weekly, or Monthly from scripts/monthly-champions.mjs (same body shape).
  // Weekly, Monthly, or the Pyr Year (scripts/monthly-champions.mjs RECAP_PERIOD=year).
  // A one day podium like Black Friday's (Ames 2026-11-30: "a stylized mini leaderboard").
  const kind = /year champions/i.test(title) ? 'Pyr Year Champions' : /monthly champions/i.test(title) ? 'Monthly Champions'
    : /black friday champions/i.test(title) ? 'Black Friday Champions' : 'Weekly Champions';
  if (!/(weekly|monthly|year|black friday) champions/i.test(title)) return null;
  try {
    const range = cleanCopy(title.replace(/^[\s\S]*?(weekly|monthly|year|black friday) champions/i, ''))
      .replace(/^[\s,:;·|-]+/, '')
      .trim();

    const intro: string[] = [];
    const outro: string[] = [];
    let playQuests = false;
    const sections: ChampSection[] = [];
    let current: ChampSection | null = null;

    for (const raw of String(notif?.body || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      // "[Go to Quests](#nge-play=quests)": a button under the podium (Ames 2026-11-30).
      if (/\]\(#nge-play=quests\)/.test(line)) { playQuests = true; continue; }

      const head = outro.length === 0 ? line.match(CHAMP_HEAD_RE) : null;
      if (head) {
        current = { label: stripMd(head[1] || head[2] || ''), entries: [], empty: false };
        sections.push(current);
        continue;
      }

      if (current) {
        const m = line.match(CHAMP_ENTRY_RE);
        if (m) {
          const medal = CHAMP_MEDALS.indexOf(m[1]);
          const parsed = medal >= 0 ? medal + 1 : parseInt(m[1], 10);
          current.entries.push({
            rank: Number.isFinite(parsed) && parsed > 0 ? parsed : current.entries.length + 1,
            name: stripMd(m[2]) || 'Anonymous',
            count: m[3],
            unit: stripMd(m[4]),
          });
          continue;
        }
        if (CHAMP_EMPTY_RE.test(line)) { current.empty = true; continue; }
        // A section that has shown nothing we understand: not our format.
        if (current.entries.length === 0 && !current.empty) return null;
        current = null;
        outro.push(line);
        continue;
      }

      (sections.length === 0 ? intro : outro).push(line);
    }

    if (sections.length === 0) return null;
    if (sections.some(s => !s.label || (s.entries.length === 0 && !s.empty))) return null;

    return {
      kind,
      range,
      intro: stripMd(intro.join(' ')),
      sections,
      outro: stripMd(outro.join(' ')),
      playQuests,
    };
  } catch {
    return null;
  }
}

const champions = computed<ChampionsView | null>(() =>
  openNotif.value ? parseChampions(openNotif.value) : null);
/** Trophy art for each broadcast (Ames 2026-10-26: Ames is making one for
 *  weekly and one for monthly). Put the PNG in static/images/champions/,
 *  import it at the top of this file and set it here; null shows the cup. */
const CHAMP_TROPHY: Record<string, string | null> = { 'Weekly Champions': weeklyTrophy, 'Monthly Champions': goldCup, 'Pyr Year Champions': goldYearAward };
const CHAMP_CHEER = 'Big Congratulations! Thanks for contributing to neuroscience!';
/** The Pyr year's anniversary (Sep 28, the day the first testers came in 2026). */
const YEAR_CHEER = 'Happy birthday, Pyr! Thank you for a whole year of neuroscience!';
const champCheer = computed(() => champions.value?.kind === 'Pyr Year Champions' ? YEAR_CHEER
  : champions.value?.kind === 'Black Friday Champions' ? (champions.value.intro || CHAMP_CHEER) : CHAMP_CHEER);
/** Longer than a week: the gold and violet card. */
const champGrand = computed(() => champions.value?.kind === 'Monthly Champions' || champions.value?.kind === 'Pyr Year Champions');
const champSpan = computed(() => champions.value?.kind === 'Pyr Year Champions' ? 'year' : champions.value?.kind === 'Monthly Champions' ? 'month'
  : champions.value?.kind === 'Black Friday Champions' ? 'day' : 'week');
const YEAR_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** "Year One" → "Sep 28, 2026 to Sep 27, 2027". */
const champYearDates = computed(() => {
  const w = /Year (\w+)/.exec(champions.value?.range || '')?.[1];
  const n = w ? (YEAR_WORDS.indexOf(w) > 0 ? YEAR_WORDS.indexOf(w) : Number(w)) : 0;
  return n > 0 ? `Sep 28, ${2025 + n} to Sep 27, ${2026 + n}` : '';
});
/** The month's podiums hold trophies instead of medals (Ames 2026-10-26):
 *  cups for edits, neuron awards for cells. */
const MONTH_CUPS = [goldCup, silverCup, bronzeCup];
const MONTH_AWARDS = [goldAward, silverAward, bronzeAward];
const YEAR_EDITS = [goldYearAward, silverYearAward, bronzeYearAward];
const YEAR_CELLS = [goldYearTrophy, silverYearTrophy, bronzeYearTrophy];
const monthTrophy = (label: string, rank: number) => {
  const cells = /cell|complet/i.test(label);
  if (champions.value?.kind === 'Pyr Year Champions') return (cells ? YEAR_CELLS : YEAR_EDITS)[rank - 1];
  return (cells ? MONTH_AWARDS : MONTH_CUPS)[rank - 1];
};
const champTrophy = computed(() => champions.value ? CHAMP_TROPHY[champions.value.kind] ?? null : null);
watch(champions, c => { if (c) void loadChampionIds(); });
// Opening a Champions card: blue, purple and yellow confetti behind it, a
// bigger burst for the month. Not for players who asked for calm.
const champConfetti = ref<InstanceType<typeof ConfettiCelebration> | null>(null);
const detailBackdrop = ref<HTMLElement | null>(null);
watch(() => champions.value && openNotif.value, async (open, was) => {
  if (!open || open === was || isCalm()) return;
  await nextTick();
  // After the card has faded in, or the burst shows through it.
  await new Promise(r => setTimeout(r, 600));
  if (!champions.value) return;
  const kind = champions.value?.kind;
  const monthly = kind === 'Monthly Champions';
  // Pixel fireworks behind the card for the month and the year (Ames 2026-11-01).
  if (monthly || kind === 'Pyr Year Champions') launchFireworks(monthly ? 4 : 8, detailBackdrop.value ?? undefined);
  // The year: a fanfare of four waves, the last one gold.
  if (kind === 'Pyr Year Champions') {
    champConfetti.value?.trigger('champions', 3.5);
    setTimeout(() => champConfetti.value?.trigger('champions', 2.5), 400);
    setTimeout(() => champConfetti.value?.trigger('champions', 2.5), 900);
    setTimeout(() => champConfetti.value?.trigger('gold', 3), 1500);
    return;
  }
  champConfetti.value?.trigger('champions', monthly ? 3 : 2);
  if (monthly) setTimeout(() => champConfetti.value?.trigger('champions', 2), 450);
});

/** Podium order: silver, gold, bronze, so gold stands in the middle. */
function podiumOrder(entries: ChampEntry[]): ChampEntry[] {
  const [first, second, third] = entries;
  return [second, first, third].filter(Boolean) as ChampEntry[];
}

function champTier(rank: number): string {
  return rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : 'rest';
}

function champMedal(rank: number): string {
  return CHAMP_MEDALS[rank - 1] || '';
}

function padRank(rank: number): string {
  return String(rank).padStart(2, '0');
}
</script>

<template>
  <Teleport to="body">
  <div v-show="visible" ref="panelRef" class="nge-notif-panel">
    <div class="nge-notif-topbar">
      <span class="nge-notif-title">Notifications</span>
      <!-- Close: in the panel's top right corner, apart from the two feed
           buttons, with a tooltip (Ames 2026-11-20: "What is this X ... It
           doesn't have a tooltip"; beside Delete all it read as part of it). -->
      <button class="nge-notif-close" title="Close notifications" aria-label="Close notifications" @click.stop="emit('hide')">×</button>
      <div class="nge-notif-topbar-actions">
        <!-- Today in Pyr on or off right here, the same switch as Settings
             (Ames 2026-11-30: "filter out Today in Pyr"). -->
        <button class="nge-notif-digest" :class="{ 'nge-notif-digest--off': !digestOn }" :aria-pressed="digestOn" @click="toggleDigest"
                :title="digestOn ? 'Hide Today in Pyr, the daily note on what changed' : 'Show Today in Pyr again'">{{ digestOn ? 'Hide Today in Pyr' : 'Show Today in Pyr' }}</button>
        <!-- With the two admin tabs showing, this marks the tab you are on. -->
        <button
          v-if="showFeedTabs ? unreadIn(markReadList) > 0 : backend.unreadNotificationCount > 0"
          class="nge-notif-mark-all"
          @click="markAllRead()"
        >{{ showFeedTabs && feedTab === 'triage' ? 'Mark triage read' : showFeedTabs && (feedTab === 'admin' || feedTab === 'access' || feedTab === 'edits') ? 'Mark admin read' : showFeedTabs && feedTab === 'hunt' ? 'Mark reports read' : 'Mark all read' }}</button>
        <!-- Separate from "mark all read" on purpose: read state controls the
             unread pip, this clears the feed. Only hides them for THIS user —
             the underlying notification rows are untouched. -->
        <!-- Not on the Triage tab: triage is kept and only marked read
             (Ames 2026-10-07: "I don't want to delete triage, just mark as
             read"). One note can still be removed with its own x. -->
        <button
          v-if="shownNotes.length > 0 && !(showFeedTabs && feedTab === 'triage')"
          class="nge-notif-delete-all"
          @click="confirmDeleteAll = true"
          :title="showFeedTabs ? 'Delete every notification on this tab; triage is kept (only affects your feed)' : 'Delete all notifications (only affects your feed)'"
        >Delete all</button>
      </div>
    </div>

    <!-- Deleting the whole feed is irreversible, so make it a deliberate two
         step action rather than a single click next to the close button. -->
    <div v-if="confirmDeleteAll" class="nge-notif-confirm">
      <span>Delete {{ shownNotes.length === 1 ? 'this' : 'all ' + shownNotes.length }} {{ showFeedTabs && feedTab === 'triage' ? 'triage ' : '' }}{{ shownNotes.length === 1 ? 'notification' : 'notifications' }}?</span>
      <button class="nge-notif-confirm-yes" @click="doDeleteAll">Delete</button>
      <button class="nge-notif-confirm-no" @click="confirmDeleteAll = false">Cancel</button>
    </div>

    <div v-if="showFeedTabs" class="nge-notif-tabs" role="tablist">
      <!-- One feed: everything that is not admin, in one Pyr tab. -->
      <button v-if="!splitMain" class="nge-notif-tab" :class="{ 'nge-notif-tab--on': !onAdminGroup }" role="tab" :aria-selected="!onAdminGroup" @click="feedTab = 'mine'"
              title="Your notifications and Pyr's updates. Settings can sort them into My Pyr and Pyr Updates.">
        Pyr<b v-if="unreadIn(mainNotes) > 0">{{ unreadIn(mainNotes) }}</b>
      </button>
      <template v-else>
      <button class="nge-notif-tab" :class="{ 'nge-notif-tab--on': feedTab === 'mine' }" role="tab" :aria-selected="feedTab === 'mine'" @click="feedTab = 'mine'"
              title="Sent to you: replies, achievements, your week, your results">
        My Pyr<b v-if="unreadIn(mineNotes) > 0">{{ unreadIn(mineNotes) }}</b>
      </button>
      <button class="nge-notif-tab" :class="{ 'nge-notif-tab--on': feedTab === 'updates' }" role="tab" :aria-selected="feedTab === 'updates'" @click="feedTab = 'updates'"
              title="Sent to everyone: Today in Pyr, announcements, blog posts, Weekly Champions, competitions">
        Pyr Updates<b v-if="unreadIn(updateNotes) > 0">{{ unreadIn(updateNotes) }}</b>
      </button>
      </template>
      <button v-if="showAdminGroup" class="nge-notif-tab nge-notif-tab--admin" :class="{ 'nge-notif-tab--on': onAdminGroup }" role="tab" :aria-selected="onAdminGroup" @click="onAdminGroup || openAdminGroup()"
              title="Access requests, proofreading tests, players' answers to replies you asked for, triage reports and Hunt reports">
        Admin<b v-if="adminGroupUnread > 0">{{ adminGroupUnread }}</b>
      </button>
    </div>
    <!-- Inside the Admin tab, when both kinds have notes: which ones to show. -->
    <div v-if="showFeedTabs && showAdminSwitch" class="nge-notif-subtabs" role="tablist">
      <button v-if="showAccessTab" class="nge-notif-subtab" :class="{ 'nge-notif-subtab--on': feedTab === 'access' }" role="tab" :aria-selected="feedTab === 'access'" @click="feedTab = 'access'"
              title="Access requests: beta, Retina, other datasets, and the daily and weekly Access notes">
        Access<b v-if="unreadIn(accessNotes) > 0">{{ unreadIn(accessNotes) }}</b>
      </button>
      <button v-if="showAdminTab" class="nge-notif-subtab" :class="{ 'nge-notif-subtab--on': feedTab === 'admin' }" role="tab" :aria-selected="feedTab === 'admin'" @click="feedTab = 'admin'"
              title="To do board tags, players' answers to replies you asked for, and proofreading tests">
        To do and replies<b v-if="unreadIn(adminNotes) > 0">{{ unreadIn(adminNotes) }}</b>
      </button>
      <button v-if="showEditsTab" class="nge-notif-subtab" :class="{ 'nge-notif-subtab--on': feedTab === 'edits' }" role="tab" :aria-selected="feedTab === 'edits'" @click="feedTab = 'edits'"
              title="Admins' edits of in-game windows, before and after">
        Edits<b v-if="unreadIn(editNotes) > 0">{{ unreadIn(editNotes) }}</b>
      </button>
      <button v-if="showTriageTab" class="nge-notif-subtab nge-notif-subtab--triage" :class="{ 'nge-notif-subtab--on': feedTab === 'triage' }" role="tab" :aria-selected="feedTab === 'triage'" @click="feedTab = 'triage'"
              title="Triage: bug reports and ideas from players, and what the triage loop did with them">
        Triage<b v-if="unreadIn(triageNotes) > 0">{{ unreadIn(triageNotes) }}</b>
      </button>
      <button v-if="showHuntTab" class="nge-notif-subtab nge-notif-subtab--hunt" :class="{ 'nge-notif-subtab--on': feedTab === 'hunt' }" role="tab" :aria-selected="feedTab === 'hunt'" @click="feedTab = 'hunt'"
              title="Hunt reports: problems hunters say the answers missed. Click one to go through them, the oldest first">
        Hunt reports<b v-if="unreadIn(huntNotes) > 0">{{ unreadIn(huntNotes) }}</b>
      </button>
    </div>

    <div v-if="showFeedTabs && feedTab === 'access' && showAccessTab" class="nge-notif-accessview" role="group" aria-label="Show access requests">
      <button :class="{ on: accessView === 'all' }" :aria-pressed="accessView === 'all'" @click="accessView = 'all'" title="Every access note">All</button>
      <button :class="{ on: accessView === 'new' }" :aria-pressed="accessView === 'new'" @click="accessView = 'new'" title="New people asking to join Pyr">
        New<b v-if="unreadIn(accessNewNotes) > 0">{{ unreadIn(accessNewNotes) }}</b>
      </button>
      <button :class="{ on: accessView === 'upgrade' }" :aria-pressed="accessView === 'upgrade'" @click="accessView = 'upgrade'" title="Players asking for more access: Retina editing and other datasets">
        Upgrade<b v-if="unreadIn(accessUpgradeNotes) > 0">{{ unreadIn(accessUpgradeNotes) }}</b>
      </button>
    </div>
    <div v-if="showAway" class="nge-notif-away" role="note">
      <img :src="pyrIcon" class="nge-notif-thumb-sm" alt="" />
      <div class="nge-notif-away-text">
        <div class="nge-notif-away-title"><span class="nge-notif-unread-dot"></span>While you were away: {{ awayDays }} days in Pyr</div>
        <div class="nge-notif-away-sub">Every update from {{ awayRange }} is in one place on the blog. The daily notes are below, marked read.</div>
        <a class="nge-notif-away-link" :href="AWAY_BLOG_URL" target="_blank" rel="noopener noreferrer" @click="closeAway">Read what's new</a>
      </div>
      <button type="button" class="nge-notif-dismiss" title="Got it" aria-label="Got it" @click.stop="closeAway">×</button>
    </div>
    <div class="nge-notif-list" v-if="shownNotes.length > 0">
      <div
        v-for="notif in shownNotes"
        :key="notif.id"
        class="nge-notif-card"
        :class="{ 'nge-notif-card--unread': !isRead(notif.id), 'nge-notif-card--triage': (notif.title || '').startsWith('🗂'), 'nge-notif-card--fixed': (notif.title || '').startsWith('🎉'), 'nge-notif-card--streak': (notif.title || '').startsWith('🔥'), 'nge-notif-card--thanks': (notif.title || '').startsWith('💙'), 'nge-notif-card--recap': (notif.title || '').startsWith('✨'), 'nge-notif-card--milestone': (notif.title || '').startsWith('🎊') }"
        @click="openDetail(notif)"
      >
        <!-- A community milestone is a banner of its own, and a click plays
             the celebration again (Ames 2026-12-04). -->
        <div v-if="milestoneCard(notif)" class="nge-notif-ms" role="button" tabindex="0"
             :aria-label="'Play the celebration again: ' + milestoneTitleLine(notif)"
             @keydown.enter.self.prevent="openDetail(notif)" @keydown.space.self.prevent="openDetail(notif)">
          <span class="nge-notif-ms-head">
            <span v-if="!isRead(notif.id)" class="nge-notif-unread-dot"></span>
            <span class="nge-notif-ms-kicker"><i></i>Pyr community<i></i></span>
            <span class="nge-notif-time">{{ relativeTime(notif.send_at) }}</span>
            <button class="nge-notif-dismiss" @click.stop="backend.dismissNotification(notif.id)" title="Dismiss">×</button>
          </span>
          <span class="nge-notif-ms-congrats" aria-hidden="true">CONGRATS!</span>
          <span class="nge-notif-ms-line">{{ milestoneCard(notif)?.before }}<b>{{ milestoneCard(notif)?.num }}</b>{{ milestoneCard(notif)?.after }}</span>
          <span class="nge-notif-ms-play" aria-hidden="true"><svg viewBox="0 0 12 12" width="10" height="10"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>Play the celebration</span>
        </div>
        <div v-else class="nge-notif-card-row">
          <img
            :src="notif.thumbnail_url || notif.image_url || pyrIcon"
            class="nge-notif-thumb-sm"
            :class="{ 'nge-notif-thumb-fallback': !notif.thumbnail_url && !notif.image_url }"
          />
          <div class="nge-notif-card-content">
            <div class="nge-notif-card-header">
              <span v-if="!isRead(notif.id)" class="nge-notif-unread-dot"></span>
              <div v-if="triageFrom(notif.title)" class="nge-notif-card-title">{{ triageFrom(notif.title)?.lead }}<span class="nge-notif-triage-who">{{ triageFrom(notif.title)?.who }}</span></div>
              <div v-else class="nge-notif-card-title">{{ cleanCopy(notif.title) }}</div>
              <span class="nge-notif-time">{{ relativeTime(notif.send_at) }}</span>
              <!-- No admin delete here (Ames 2026-10-06): one stray click in the
                   bell removed a broadcast for every player, for good. Deleting a
                   notification for everyone lives in the Admin Hub only. The x
                   below hides it from your own feed and nobody else's. -->
              <button
                class="nge-notif-dismiss"
                @click.stop="backend.dismissNotification(notif.id)"
                title="Dismiss"
              >×</button>
            </div>
            <div class="nge-notif-card-body nge-notif-card-body--preview">{{ plainText(cleanCopy(notif.body)) }}</div>
            <div v-if="asksReply(notif) && !notif.replied_at" class="nge-notif-reply-chip">Reply requested</div>
          </div>
        </div>
      </div>
      <button v-if="backend.notificationsHaveMore" class="nge-notif-more" :disabled="loadingMore" @click.stop="showMore">
        {{ loadingMore ? 'Loading\u2026' : 'Show more' }}
      </button>
    </div>

    <div class="nge-notif-empty" v-else>
      No notifications yet.
      <button v-if="backend.notificationsHaveMore" class="nge-notif-more" :disabled="loadingMore" @click.stop="showMore">
        {{ loadingMore ? 'Loading\u2026' : 'Show more' }}
      </button>
    </div>

    <!-- Drag to make the window taller or shorter (Ames 2026-10-20); a
         double click gives back its usual height. -->
    <div class="nge-notif-grip" title="Drag to make this window taller or shorter. Double click for its usual size."
      @pointerdown="startResize" @dblclick.stop="resetHeight"></div>
  </div>
  </Teleport>

  <!-- ═══ Detail overlay (separate Teleport so it's not clipped by panel) ═══ -->
  <Teleport to="body">
    <Transition name="nge-notif-detail">
      <div v-if="openNotif" ref="detailBackdrop" class="nge-notif-detail-backdrop" :class="{ 'nge-notif-detail-backdrop--preview': openNotif.preview }" @click.self="closeDetail">
        <!-- Champions: confetti falls behind the card (Ames 2026-10-26). -->
        <ConfettiCelebration v-if="champions" ref="champConfetti" inline />
        <div
          class="nge-notif-detail"
          :class="{ 'nge-notif-detail--champions': champions, 'nge-notif-detail--monthly': champGrand, 'nge-notif-detail--yearly': champions?.kind === 'Pyr Year Champions', 'nge-notif-detail--picture': !!(openNotif.image_url || openNotif.thumbnail_url), 'nge-notif-detail--wide-picture': pictureWide && !longRead }"
          role="dialog"
          aria-modal="true"
          :aria-label="cleanCopy(openNotif.title)"
        >
          <!-- Instrument chrome: four corner brackets that settle in once, and a
               scan band that passes once on open. Never looping. -->
          <span class="nge-notif-bracket nge-notif-bracket--tl" aria-hidden="true"></span>
          <span class="nge-notif-bracket nge-notif-bracket--tr" aria-hidden="true"></span>
          <span class="nge-notif-bracket nge-notif-bracket--bl" aria-hidden="true"></span>
          <span class="nge-notif-bracket nge-notif-bracket--br" aria-hidden="true"></span>
          <span class="nge-notif-detail-scan" aria-hidden="true"></span>

          <div class="nge-notif-detail-topbar">
            <span class="nge-notif-detail-kicker">
              <span class="nge-notif-detail-kicker-dot" aria-hidden="true"></span>
              <span class="nge-notif-detail-kicker-label">{{ champions ? 'Broadcast' : 'Notification' }}</span>
              <span class="nge-notif-detail-kicker-sep" aria-hidden="true">/</span>
              <span class="nge-notif-detail-time">{{ openNotif.preview && !openNotif.viewing ? 'Preview, not sent' : relativeTime(openNotif.send_at) }}</span>
            </span>
            <button class="nge-notif-detail-close" @click="closeDetail" aria-label="Close">×</button>
          </div>
          <div class="nge-notif-detail-scroll">
            <div class="nge-notif-detail-layout" :class="{ 'nge-notif-detail-layout--has-image': (openNotif.image_url || openNotif.thumbnail_url) && !pictureOnly, 'nge-notif-detail-layout--picture-only': pictureOnly }">
              <div v-if="adventDay" class="nge-notif-detail-image nge-advent">
                <button type="button" class="nge-advent-card" :class="{ 'nge-advent-card--open': adventOpening }"
                        :aria-label="`Open the door for December ${adventDay}`" @click="openAdventDoor">
                  <img :src="adventScene" class="nge-notif-detail-img nge-advent-img" alt="" @load="onPictureLoad" />
                  <span class="nge-advent-words" aria-hidden="true">The Magical Neuron Forest<b>December {{ adventDay }}</b></span>
                  <!-- Ames's door (2026-12-06), in layers: the light behind it, its two leaves, its frame over them -->
                  <span class="nge-advent-door" aria-hidden="true">
                    <span class="nge-advent-light"></span>
                    <img class="nge-advent-leaf nge-advent-leaf--l" :src="adventLeafL" alt="">
                    <img class="nge-advent-leaf nge-advent-leaf--r" :src="adventLeafR" alt="">
                    <img class="nge-advent-frame" :src="adventFrame" alt="">
                  </span>
                  <!-- a drift of snow over the door's feet: it stands in the snow, not on it (Ames 2026-12-07: "we need snow on the bottom") -->
                  <span class="nge-advent-drift" aria-hidden="true"><img :src="adventSnow" alt=""></span>
                </button>
              </div>
              <div v-else-if="openNotif.image_url || openNotif.thumbnail_url" class="nge-notif-detail-image">
                <img
                  :src="openNotif.image_url || openNotif.thumbnail_url"
                  class="nge-notif-detail-img"
                  @load="onPictureLoad"
                  @click="lightboxUrl = openNotif.image_url || openNotif.thumbnail_url"
                />
                <div v-if="pictureQuestsButton" class="nge-champs-play-row">
                  <button type="button" class="nge-champs-play nge-champs-play--quest" @click="goQuests">{{ pictureQuestsButton }}</button>
                </div>
                <div v-if="digestStats" class="nge-notif-digest-stats" aria-label="What players did">
                  <div class="nge-notif-digest-stats-kicker">Players made</div>
                  <div class="nge-notif-digest-stat">
                    <span class="nge-notif-digest-stat-num">{{ digestStats.edits }}</span>
                    <span class="nge-notif-digest-stat-label">{{ digestStats.editsOne ? 'edit' : 'edits' }}</span>
                  </div>
                  <div class="nge-notif-digest-stat">
                    <span class="nge-notif-digest-stat-num">{{ digestStats.cells }}</span>
                    <span class="nge-notif-digest-stat-label">{{ digestStats.cellsOne ? 'cell completed' : 'cells completed' }}</span>
                  </div>
                </div>
              </div>
              <div v-show="!adventDay" class="nge-notif-detail-text">
                <!-- Weekly Champions: parsed into a podium. parseChampions()
                     returns null on anything unexpected, which lands in the
                     ordinary rendering below. -->
                <template v-if="champions">
                  <header class="nge-champs-head">
                    <!-- The trophy: Ames's art when it is in (CHAMP_TROPHY), the cup until then. -->
                    <div class="nge-champs-emblem" :class="{ 'nge-champs-emblem--art': champTrophy }" aria-hidden="true">
                      <img v-if="champTrophy" :src="champTrophy" alt="" class="nge-champs-trophy">
                      <span v-else class="nge-champs-cup">🏆</span>
                    </div>
                    <div class="nge-champs-head-text">
                      <div class="nge-champs-kicker">{{ champions.kind }}</div>
                      <h2 class="nge-champs-range">{{ champions.range || `This ${champSpan}` }}</h2>
                      <div v-if="champYearDates" class="nge-champs-dates">{{ champYearDates }}</div>
                    </div>
                  </header>
                  <!-- One line for every Champions card, old and new (Ames 2026-10-26: the date
                       above already says which week or month). -->
                  <p class="nge-champs-intro">{{ champCheer }}</p>

                  <!-- Wide screens: the categories sit side by side (Ames 2026-10-05),
                       up to three across (Cilia Questers, Ames 2026-11-05). -->
                  <div class="nge-champs-columns" :style="{ '--champ-cols': Math.min(3, Math.max(1, champions.sections.length)) }">
                  <section
                    v-for="(section, si) in champions.sections"
                    :key="si + '-' + section.label"
                    class="nge-champs-section"
                  >
                    <div class="nge-champs-section-head">
                      <span class="nge-champs-section-label">{{ section.label }}</span>
                      <span class="nge-champs-section-rule" aria-hidden="true"></span>
                      <span v-if="section.entries.length" class="nge-champs-section-count">{{ section.entries.length }} ranked</span>
                    </div>

                    <div v-if="section.entries.length === 0" class="nge-champs-empty">
                      <span class="nge-champs-empty-ring" aria-hidden="true"><span></span></span>
                      <div class="nge-champs-empty-text">
                        <div class="nge-champs-empty-title">No activity this {{ champSpan }}</div>
                        <div class="nge-champs-empty-sub">The podium is open. Next {{ champSpan }} it could be yours.</div>
                      </div>
                    </div>

                    <template v-else>
                      <div class="nge-champs-podium">
                        <div
                          v-for="entry in podiumOrder(section.entries)"
                          :key="entry.rank + '-' + entry.name"
                          class="nge-champs-step"
                          :class="'nge-champs-step--' + champTier(entry.rank)"
                        >
                          <div class="nge-champs-card" :class="{ 'nge-champs-link': championId(entry.name) }"
                               :role="championId(entry.name) ? 'button' : undefined" :tabindex="championId(entry.name) ? 0 : undefined"
                               :title="championId(entry.name) ? `Open ${entry.name}'s profile` : undefined"
                               @click="openChampion(entry.name)" @keydown.enter="openChampion(entry.name)">
                            <img v-if="champGrand && entry.rank <= 3" :src="monthTrophy(section.label, entry.rank)" alt="" class="nge-champs-medal nge-champs-cupimg">
                            <span v-else class="nge-champs-medal" aria-hidden="true">{{ champMedal(entry.rank) }}</span>
                            <span class="nge-champs-name">{{ entry.name }}</span>
                            <span class="nge-champs-num">{{ entry.count }}</span>
                            <span class="nge-champs-unit">{{ entry.unit }}</span>
                          </div>
                          <div class="nge-champs-plinth"><span>{{ padRank(entry.rank) }}</span></div>
                        </div>
                      </div>
                      <ol v-if="section.entries.length > 3" class="nge-champs-list">
                        <li
                          v-for="(entry, ei) in section.entries.slice(3)"
                          :key="ei + '-' + entry.name"
                          class="nge-champs-row"
                          :class="{ 'nge-champs-link': championId(entry.name) }"
                          :role="championId(entry.name) ? 'button' : undefined" :tabindex="championId(entry.name) ? 0 : undefined"
                          :title="championId(entry.name) ? `Open ${entry.name}'s profile` : undefined"
                          @click="openChampion(entry.name)" @keydown.enter="openChampion(entry.name)"
                        >
                          <span class="nge-champs-row-rank">{{ padRank(entry.rank) }}</span>
                          <span class="nge-champs-row-name">{{ entry.name }}</span>
                          <span class="nge-champs-row-num">{{ entry.count }}</span>
                          <span class="nge-champs-row-unit">{{ entry.unit }}</span>
                        </li>
                      </ol>
                    </template>
                  </section>
                  </div>

                  <p v-if="champions.outro" class="nge-champs-outro">{{ champions.outro }}</p>
                  <div v-if="champions.playQuests" class="nge-champs-play-row">
                    <button type="button" class="nge-champs-play" @click="goQuests">Go to Quests</button>
                  </div>
                </template>

                <template v-else>
                  <h2 class="nge-notif-detail-title">{{ cleanCopy(openNotif.title) }}</h2>
                  <div class="nge-notif-detail-rule" aria-hidden="true"></div>
                  <div
                    class="nge-notif-detail-body"
                    v-html="pictureQuestsButton ? '' : withVideoEmbeds(renderMarkdown(cleanCopy(detailBody)))"
                    @click="onDetailBodyClick"
                  ></div>
                  <div v-if="playBlocked" class="nge-notif-blocked" role="alert">
                    <b>Lost Fragments is open to players with edit access on Retina.</b>
                    <span>To get it, send your test edits through the Dataset Access form. A reviewer checks them, and Retina opens for you.</span>
                    <div class="nge-notif-blocked-row">
                      <button type="button" class="nge-notif-blocked-go" @click="openAccessForm">Open the access form</button>
                      <button type="button" class="nge-notif-blocked-no" @click="playBlocked = false">Not now</button>
                    </div>
                  </div>
                  <p v-if="helpSolvedNote" class="nge-notif-help-solved" role="status">{{ helpSolvedNote }}</p>
                </template>
                <!-- A reply the team asked for: one per request, with what a report carries. -->
                <div v-if="replyAsked" class="nge-notif-reply">
                  <template v-if="openNotif.replied_at">
                    <!-- Just sent: the bug report's arrival, smaller. -->
                    <div v-if="replyJustSent" class="nge-rs-done" role="status" aria-live="polite">
                      <span class="nge-rs-corner nge-rs-corner--tl" aria-hidden="true"></span>
                      <span class="nge-rs-corner nge-rs-corner--br" aria-hidden="true"></span>
                      <div class="nge-rs-art" aria-hidden="true">
                        <GrowingNeuron arrived :seed="replySeed" />
                      </div>
                      <div class="nge-rs-kicker">Reply received</div>
                      <div class="nge-rs-text">Thank you! The team has your reply.</div>
                      <dl class="nge-rs-readout">
                        <div v-for="(x, i) in replySentWith" :key="x.k" class="nge-rs-cell" :style="{ '--i': i }"><dt>{{ x.k }}</dt><dd>{{ x.v }}</dd></div>
                      </dl>
                    </div>
                    <div class="nge-notif-reply-label">Your reply</div>
                    <div class="nge-notif-reply-sent">{{ openNotif.reply_text }}</div>
                    <a v-if="openNotif.reply_screenshot_url" :href="openNotif.reply_screenshot_url" target="_blank" rel="noopener" class="nge-notif-reply-shot" title="Open the full screenshot">
                      <img :src="openNotif.reply_screenshot_url" alt="The screenshot you sent" />
                    </a>
                    <div v-if="openNotif.reply_view_url" class="nge-notif-reply-hint">Your view was sent with it.</div>
                    <div v-if="replyNote" class="nge-notif-reply-hint">{{ replyNote }}</div>
                    <div v-if="!replyJustSent" class="nge-notif-reply-hint">{{ 'Sent ' + relativeTime(openNotif.replied_at) + '.' }}</div>
                  </template>
                  <div v-else-if="replySending" class="nge-rs-sending" role="status" aria-live="polite">
                    <GrowingNeuron :stage="replyStepsDone" :stages="replySteps.length" :seed="replySeed" />
                    <div class="nge-rs-sending-title">Sending your reply</div>
                    <ul class="nge-rs-steps">
                      <li v-for="st in replySteps" :key="st.key" class="nge-rs-step" :class="`nge-rs-step--${replyStepState(st.key)}`">
                        <span class="nge-rs-step-mark" aria-hidden="true">{{ replyStepState(st.key) === 'done' ? '✓' : '' }}</span>
                        <span>{{ st.label }}</span>
                      </li>
                    </ul>
                  </div>
                  <template v-else>
                    <label class="nge-notif-reply-label" for="nge-notif-reply-box">The team asked for a reply</label>
                    <textarea
                      id="nge-notif-reply-box"
                      v-model="replyDraft"
                      class="nge-notif-reply-box"
                      rows="3"
                      :maxlength="REPLY_MAX"
                      :disabled="replySending"
                      placeholder="Write your reply here"
                      @keydown.stop @keyup.stop @keypress.stop
                    ></textarea>
                    <!-- What goes with it, as on a report. -->
                    <div class="nge-notif-reply-parts">
                      <button v-if="!replyShot" type="button" class="nge-notif-reply-part" :disabled="replySending" @click="showReplyShot = true"
                              title="Take a screenshot of what you see now. You can draw on it before it is attached.">📷 Add a screenshot</button>
                      <span v-else class="nge-notif-reply-part nge-notif-reply-part--on">
                        <img :src="replyShot" alt="Screenshot attached" />
                        Screenshot attached
                        <button type="button" class="nge-notif-reply-x" :disabled="replySending" aria-label="Remove the screenshot" @click="replyShot = ''">×</button>
                      </span>
                      <button type="button" class="nge-notif-reply-part" :class="{ 'nge-notif-reply-part--on': replyAttachView }" :aria-pressed="replyAttachView ? 'true' : 'false'"
                              :disabled="replySending" title="Sends a link to exactly what you are looking at, so the team can open it."
                              @click="replyAttachView = !replyAttachView">{{ replyAttachView ? '✓' : '+' }} My current view</button>
                      <button type="button" class="nge-notif-reply-part" :class="{ 'nge-notif-reply-part--on': replyAttachConsole && replyConsoleCount > 0 }"
                              :aria-pressed="replyAttachConsole && replyConsoleCount > 0 ? 'true' : 'false'" :disabled="replySending || !replyConsoleCount"
                              :title="replyConsoleCount ? 'Sends the recent warnings and errors from this page. Only the team can read them.' : 'There are no recent warnings or errors to send.'"
                              @click="replyAttachConsole = !replyAttachConsole">{{ replyAttachConsole && replyConsoleCount ? '✓' : '+' }} Console messages ({{ replyConsoleCount }})</button>
                    </div>
                    <div class="nge-notif-reply-row">
                      <span class="nge-notif-reply-hint">{{ REPLY_MAX - replyDraft.length }} characters left.</span>
                      <button class="nge-notif-reply-send" :disabled="replySending || !replyDraft.trim()" @click="sendReply">
                        {{ replySending ? 'Sending…' : 'Send reply' }}
                      </button>
                    </div>
                    <div v-if="replyError" class="nge-notif-reply-error" role="alert">{{ replyError }}</div>
                  </template>
                </div>
                <div v-if="triageReportId" class="nge-notif-reminder-actions">
                  <button class="nge-notif-open-help" @click="openTriageReport">Open this report in triage ↗</button>
                </div>
                <div v-if="reminderId" class="nge-notif-reminder-actions">
                  <button class="nge-notif-open-help nge-notif-solve" :disabled="!!reminderReq?.resolved || helpSolvedNote.startsWith('Marked solved')"
                          @click="markReminderSolved(reminderId)">{{ reminderReq?.resolved || helpSolvedNote.startsWith('Marked solved') ? 'Solved ✓' : '✓ Mark solved' }}</button>
                  <button v-if="reminderView.url" class="nge-notif-open-help" @click="openReminderView">↗ {{ reminderView.label }}</button>
                  <button class="nge-notif-open-help" @click="openHelpTab">Open in Help tab →</button>
                </div>
                <!-- A review of a Cilia Quest cell: go to it, then send the update back. -->
                <div v-if="qrSegment" class="nge-notif-reply nge-qr">
                  <div class="nge-qr-actions">
                    <button type="button" class="nge-notif-reply-part" title="Go to this cell" @click="qrJump">Jump to cell</button>
                    <button v-if="qrReviewLink" type="button" class="nge-notif-reply-part" title="Load the reviewer's link here" @click="qrOpenReviewLink">Open the reviewer's link</button>
                    <button type="button" class="nge-notif-reply-part" title="Open the Quests tab of the Cell Library" @click="qrOpenQuests">Open Quests</button>
                  </div>
                  <div v-if="qrLoading" class="nge-notif-reply-hint">Checking where this review stands…</div>
                  <div v-else-if="qrLoadError" class="nge-notif-reply-error" role="alert">{{ qrLoadError }}</div>
                  <template v-else-if="qrState && qrState.status === 'Review Sent'">
                    <label class="nge-notif-reply-label" for="nge-qr-link">Your updated link</label>
                    <div class="nge-qr-linkrow">
                      <input id="nge-qr-link" v-model="qrLink" class="nge-qr-input" type="url" :disabled="qrSending" placeholder="https://…"
                             @keydown.stop @keyup.stop @keypress.stop />
                      <button type="button" class="nge-notif-reply-part" :disabled="qrSending" title="Make a share link of what you see now and put it in the box" @click="qrUseMyView">Use my current view</button>
                    </div>
                    <div v-if="!qrLinkOk" class="nge-notif-reply-error">The link must be a single https link.</div>
                    <label class="nge-notif-reply-label" for="nge-qr-notes">Your notes</label>
                    <textarea id="nge-qr-notes" v-model="qrNotes" class="nge-notif-reply-box" rows="3" :maxlength="QR_NOTES_MAX" :disabled="qrSending"
                              placeholder="What you changed, or anything for the reviewer" @keydown.stop @keyup.stop @keypress.stop></textarea>
                    <div class="nge-notif-reply-row">
                      <span class="nge-notif-reply-hint">{{ QR_NOTES_MAX - qrNotes.length }} characters left.</span>
                      <button class="nge-notif-reply-send" :disabled="!qrCanSend" @click="qrSend">{{ qrSending ? 'Sending…' : 'Send update' }}</button>
                    </div>
                    <div v-if="qrError" class="nge-notif-reply-error" role="alert">{{ qrError }}</div>
                  </template>
                  <template v-else-if="qrState">
                    <div v-if="qrJustSent" class="nge-notif-reply-label" role="status">Sent! {{ qrState.reviewer || 'The reviewer' }} has your update.</div>
                    <div v-else class="nge-notif-reply-label">{{
                      qrState.status === 'Reviewed' ? 'Your update is with ' + (qrState.reviewer || 'the reviewer') + '.'
                      : qrState.status === 'Complete' ? (qrState.accepted === 'Yes' ? 'Review complete. Your update was accepted.' : 'This review is complete.')
                      : qrState.status === 'Send Review' ? 'A new review of this cell is on its way.'
                      : 'This review is not waiting for an update.' }}</div>
                    <template v-if="qrState.playerLink || qrState.playerNotes">
                      <div v-if="qrState.playerLink" class="nge-notif-reply-hint">Your link: <a :href="qrState.playerLink" target="_blank" rel="noopener noreferrer" class="nge-notif-link">open it</a></div>
                      <div v-if="qrState.playerNotes" class="nge-notif-reply-sent">{{ qrState.playerNotes }}</div>
                    </template>
                  </template>
                </div>
                <button
                  v-if="isHelpNotification(openNotif) && !reminderId"
                  class="nge-notif-open-help"
                  @click="openHelpTab"
                >Open in Help tab →</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- Lightbox for full-size images -->
    <div v-if="lightboxUrl" class="nge-notif-lightbox" @click="lightboxUrl = null">
      <img :src="lightboxUrl" class="nge-notif-lightbox-img" />
    </div>
  </Teleport>
  <Teleport to="body">
    <!-- The notification steps out of the way for the capture, so the picture
         is of the game and not of this message. -->
    <ScreenshotDialog :show="showReplyShot" mode="attach" hide-opener=".nge-notif-detail, .nge-notif-panel" @close="showReplyShot = false" @attached="onReplyShot" />
  </Teleport>
</template>

<style scoped>
/* Dragged taller or shorter by the grip at the bottom (Ames 2026-10-20). */
.nge-notif-panel.nge-notif-panel--sized { height: var(--nge-notif-h); max-height: calc(100 * var(--nge-vh, 1vh) - 50px); }
.nge-notif-panel--sized .nge-notif-away { display: flex; gap: 10px; align-items: flex-start; margin: 8px 10px 4px; padding: 10px 12px;
  border: 1px solid rgba(110, 190, 255, 0.45); border-radius: 10px; background: rgba(40, 90, 140, 0.22); }
.nge-notif-away-text { flex: 1 1 auto; min-width: 0; }
.nge-notif-away-title { display: flex; align-items: center; gap: 6px; font-weight: 600; color: #e8f4ff; }
.nge-notif-away-sub { margin-top: 3px; font-size: 12px; color: #a9bcd2; }
.nge-notif-away-link { display: inline-block; margin-top: 6px; font-size: 12.5px; color: #8fd0ff; text-decoration: underline; }
.nge-notif-away-link:hover { color: #c7e8ff; }
.nge-notif-panel .nge-notif-list { flex: 1 1 auto; min-height: 0; }
/* The list fills a panel dragged taller; the 420px cap below is for its usual size (Ames 2026-12-04). */
.nge-notif-panel--sized .nge-notif-list { max-height: none; }
.nge-notif-grip {
  flex: 0 0 auto; height: 10px; cursor: row-resize; position: relative; touch-action: none;
  border-radius: 0 0 10px 10px;
}
.nge-notif-grip::after {
  content: ''; position: absolute; left: 50%; top: 3px; width: 30px; height: 3px; transform: translateX(-50%);
  border-top: 1px solid rgba(160, 190, 230, 0.35); border-bottom: 1px solid rgba(160, 190, 230, 0.35);
}
.nge-notif-grip:hover { background: rgba(74, 158, 255, 0.1); }
.nge-notif-grip:hover::after { border-color: rgba(140, 200, 255, 0.95); }
.nge-notif-more {
  display: block; margin: 6px auto 4px; padding: 4px 14px; border-radius: 6px; cursor: pointer;
  background: none; border: 1px solid rgba(140, 180, 235, 0.35); color: rgba(170, 200, 240, 0.95); font: inherit;
}
.nge-notif-more:hover:not(:disabled) { background: rgba(74, 158, 255, 0.15); color: #fff; }
.nge-notif-more:disabled { opacity: 0.6; cursor: default; }
.nge-notif-panel {
  position: fixed;
  top: 42px;
  right: 8px;
  width: 340px;
  max-height: min(480px, calc(100 * var(--nge-vh, 1vh) - 60px));
  background: linear-gradient(135deg, rgba(4, 6, 14, 0.97) 0%, rgba(8, 12, 24, 0.95) 50%, rgba(4, 8, 18, 0.97) 100%);
  border: 1px solid rgba(74, 158, 255, 0.15);
  border-radius: 10px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  z-index: 8000;
  display: flex;
  flex-direction: column;
  backdrop-filter: blur(12px);
  font-size: 0.85em;
  font-family: sans-serif;
}

.nge-notif-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  flex-shrink: 0;
}

.nge-notif-title {
  font-size: 1em;
  font-weight: 600;
  color: #e0e0e0;
}

.nge-notif-topbar-actions { display: flex; align-items: center; gap: 6px; }
.nge-notif-topbar { flex-wrap: wrap; row-gap: 6px; }
.nge-notif-mark-all, .nge-notif-delete-all { white-space: nowrap; }
/* The same shape as Mark all read and Delete all beside it (Ames 2026-12-07:
   "these buttons have different styling"). */
.nge-notif-digest { white-space: nowrap; padding: 7px 10px; min-height: 30px; border-radius: 8px; border: 1px solid rgba(74, 158, 255, 0.45); background: rgba(74, 158, 255, 0.08);
  color: #8cc4ff; font-size: 12.5px; font-weight: 600; line-height: 1; cursor: pointer; }
/* Today in Pyr filters the feed, the other two act on the notes, so it
   stands apart on the far right (Ames 2026-12-08). */
.nge-notif-topbar-actions { flex-grow: 1; }
.nge-notif-digest { order: 9; margin-left: auto; }
.nge-notif-digest:hover { color: #fff; border-color: rgba(143, 214, 255, 0.7); }
.nge-notif-digest--off { color: #ffd35a; border-color: rgba(255, 211, 90, 0.5); background: rgba(255, 211, 90, 0.08); }

.nge-notif-mark-all {
  background: rgba(74, 158, 255, 0.08);
  border: 1px solid rgba(74, 158, 255, 0.45);
  color: #8cc4ff;
  /* Readable, and big enough to hit (Kfay, report 585: "too small.
     Unreadable in some case"). */
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1;
  padding: 7px 10px;
  min-height: 30px;
  border-radius: 8px;
  cursor: pointer;
}
.nge-notif-mark-all:hover { color: #fff; background: rgba(74, 158, 255, 0.2); border-color: rgba(74, 158, 255, 0.7); }

/* Destructive, so it reads warm rather than in the blue accent. */
.nge-notif-delete-all {
  background: rgba(224, 96, 96, 0.06);
  border: 1px solid rgba(224, 96, 96, 0.4);
  color: #f0a0a0;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1;
  padding: 7px 10px;
  min-height: 30px;
  border-radius: 8px;
  cursor: pointer;
}
.nge-notif-delete-all:hover { color: #fff; background: rgba(224, 96, 96, 0.22); border-color: rgba(224, 96, 96, 0.7); }

.nge-notif-tabs {
  display: flex; gap: 4px; flex-shrink: 0;
  padding: 6px 12px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.nge-notif-tab {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 10px 7px;
  font: 600 12px/1 'Inter', system-ui, sans-serif; letter-spacing: 0.02em;
  color: #8b97ad; background: none; border: 0; border-bottom: 2px solid transparent;
  cursor: pointer;
}
.nge-notif-tab:hover { color: #dce6f5; }
.nge-notif-tab--on { color: #ffffff; border-bottom-color: #7ee0ff; }
.nge-notif-tab--triage.nge-notif-tab--on { border-bottom-color: #ff8f8f; }
.nge-notif-tab--admin.nge-notif-tab--on { border-bottom-color: #c8a4ff; }
.nge-notif-tab--admin b { background: #c8a4ff; color: #170a2e; }
.nge-notif-tab b {
  min-width: 16px; padding: 2px 5px; border-radius: 8px; box-sizing: border-box;
  font-size: 10px; font-weight: 700; text-align: center; color: #06121f; background: #7ee0ff;
}
.nge-notif-tab--triage b { background: #ff8f8f; }
/* A tab name never breaks onto two lines ("My Pyr" did, with four tabs). */
.nge-notif-tab { white-space: nowrap; flex-shrink: 0; }

/* The Admin tab's switch between its kinds of notes, in the layer tabs' look
   (ng-override.css .neuroglancer-layer-item; Ames 2026-10-30), lit in Admin's
   purple: cut corners, a light along the top edge that fades before the foot,
   and the top bar's lettering. */
.nge-notif-subtabs {
  display: flex; align-items: flex-end; gap: 2px; flex-shrink: 0;
  margin: 8px 0 0; padding: 0 8px;
  border-bottom: 1px solid rgba(200, 164, 255, 0.25);
}
.nge-notif-subtab {
  --tab-edge: rgba(74, 158, 255, 0.34);
  --tab-fill: #0a1326;
  position: relative; isolation: isolate;
  flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: 27px; padding: 3px 11px 0 7px; box-sizing: border-box;
  font: 600 12.5px/1 'Inter', system-ui, sans-serif;
  color: #9db1cb; border: 0; border-radius: 0;
  background: linear-gradient(180deg, var(--tab-edge) 0%, var(--tab-edge) 38%, transparent 96%);
  clip-path: polygon(5px 3px, calc(100% - 10px) 3px, 100% 13px, 100% 100%, 7px 100%, 0 calc(100% - 7px), 0 8px);
  white-space: nowrap; cursor: pointer; transition: background 0.15s, color 0.15s;
}
.nge-notif-subtab::before {
  content: ''; position: absolute; inset: 4px 1px 1px 1px; z-index: -1; pointer-events: none;
  background: var(--tab-fill);
  clip-path: polygon(4.6px 0, calc(100% - 9.4px) 0, 100% 9.4px, 100% 100%, 6.4px 100%, 0 calc(100% - 6.4px), 0 4.6px);
  transition: background 0.15s;
}
.nge-notif-subtab:hover { --tab-edge: rgba(111, 196, 255, 0.7); --tab-fill: #0e1b36; color: #d6e4f6; }
.nge-notif-subtab--on, .nge-notif-subtab--on:hover {
  /* Only the edge lights and a faint tint: a full fill made the words hard to
     read (Ames 2026-11-01). */
  color: #fff;
  background: linear-gradient(180deg, #e6d6ff 0%, #c8a4ff 34%, rgba(200, 164, 255, 0) 96%);
}
.nge-notif-subtab--on::before {
  inset: 3px 1px 1px 1px;
  background: linear-gradient(180deg, #2c2150, #171230 80%);
}
.nge-notif-subtab b {
  min-width: 14px; padding: 2px 4px; box-sizing: border-box;
  clip-path: polygon(0 0, calc(100% - 3.5px) 0, 100% 3.5px, 100% 100%, 0 100%);
  font: 600 8.5px/1 'Orbitron', 'Inter', sans-serif; text-align: center; color: #170a2e; background: #c8a4ff;
}
.nge-notif-subtab--triage b { background: #ff8f8f; color: #06121f; }

/* Access tab: All, New or Upgrade (Ames 2026-11-13). */
.nge-notif-accessview { display: flex; gap: 6px; padding: 8px 10px 2px; flex-shrink: 0; }
.nge-notif-accessview button {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 4px 11px; border-radius: 999px; cursor: pointer;
  font: 600 11.5px/1 'Inter', system-ui, sans-serif;
  color: #9db1cb; background: #0a1326; border: 1px solid rgba(200, 164, 255, 0.25);
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.nge-notif-accessview button:hover { color: #d6e4f6; border-color: rgba(200, 164, 255, 0.55); }
.nge-notif-accessview button.on { color: #fff; background: #2c2150; border-color: #c8a4ff; }
.nge-notif-accessview b {
  min-width: 14px; padding: 2px 4px; box-sizing: border-box; border-radius: 3px;
  font: 600 8.5px/1 'Orbitron', 'Inter', sans-serif; text-align: center; color: #170a2e; background: #c8a4ff;
}

.nge-notif-confirm {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(224, 96, 96, 0.08);
  border-bottom: 1px solid rgba(224, 96, 96, 0.2);
  font-size: 0.78em;
  color: #e8c0c0;
}
.nge-notif-confirm span { flex: 1; }
.nge-notif-confirm-yes,
.nge-notif-confirm-no {
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 6px;
  padding: 2px 8px;
  font-size: 1em;
  cursor: pointer;
}
.nge-notif-confirm-yes { color: #ff8f8f; border-color: rgba(224, 96, 96, 0.5); }
.nge-notif-confirm-yes:hover { background: rgba(224, 96, 96, 0.18); }
.nge-notif-confirm-no { color: #aab; }
.nge-notif-confirm-no:hover { background: rgba(255, 255, 255, 0.06); }

.nge-notif-topbar { position: relative; padding-right: 44px; }
.nge-notif-close {
  position: absolute; top: 6px; right: 6px;
  background: none; border: none; color: #9aa4b4; font-size: 22px; line-height: 1;
  cursor: pointer; padding: 2px 6px; min-width: 30px; min-height: 30px;
}
.nge-notif-close:hover { color: #fff; }

.nge-notif-list {
  overflow-y: auto;
  max-height: 420px;
  padding: 6px 0;
  scrollbar-width: thin;
  scrollbar-color: rgba(74, 158, 255, 0.15) transparent;
}

/* ── Feed cards (compact list) ── */
/* Triage alerts (title starts with 🗂) pop in red so admins spot them. */
.nge-notif-card--triage {
  border-left: 3px solid rgba(255, 90, 90, 0.85);
  background: rgba(255, 80, 80, 0.06);
}
.nge-notif-card--triage .nge-notif-card-title {
  color: #ff8d8d;
}
.nge-notif-triage-who { color: #8cc4ff; }
/* A community milestone (title starts with 🎊): starship blue with a gold
   edge. A click brings its banner back. */
.nge-notif-card--milestone {
  border-left: 3px solid #ffd35a;
  background: linear-gradient(90deg, rgba(74, 158, 255, 0.16), rgba(95, 212, 255, 0.05));
}
.nge-notif-card--milestone .nge-notif-card-title { color: #aeeaff; }
/* The milestone banner card (Ames 2026-12-04: "a banner type notification
   that can trigger the celebration animation again"): the celebration's own
   look, small. Hologram blue glass with cut corners, gold CONGRATS!, and a
   Play the celebration key. */
.nge-notif-card:has(> .nge-notif-ms) { padding: 10px 12px; border-left: 0; background: none; }
.nge-notif-ms { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 8px 14px 12px; text-align: center;
  clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
  background:
    repeating-linear-gradient(0deg, rgba(126, 224, 255, 0.07) 0 1px, transparent 1px 3px),
    linear-gradient(135deg, rgba(30, 110, 200, 0.42), rgba(10, 50, 120, 0.55) 60%, rgba(20, 70, 160, 0.45));
  box-shadow: inset 0 0 0 1px rgba(140, 225, 255, 0.55);
  transition: filter 0.15s, transform 0.15s; }
.nge-notif-card:hover .nge-notif-ms { filter: brightness(1.15); }
.nge-notif-ms:focus-visible { outline: 2px solid #8ce1ff; outline-offset: 2px; }
.nge-notif-card:not(.nge-notif-card--unread) .nge-notif-ms { opacity: 0.7; }
.nge-notif-card:not(.nge-notif-card--unread):hover .nge-notif-ms { opacity: 1; }
.nge-notif-ms-head { align-self: stretch; display: flex; align-items: center; gap: 6px; }
.nge-notif-ms-kicker { flex: 1; display: flex; justify-content: center; align-items: center; gap: 7px;
  font: 600 9.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.3em; text-transform: uppercase; color: #9fdcff; }
.nge-notif-ms-kicker i { width: 6px; height: 6px; border-radius: 50%; background: #ffd35a; box-shadow: 0 0 8px #ffd35a; }
.nge-notif-ms-head .nge-notif-time { margin-left: 0; }
.nge-notif-ms-congrats { font: 900 26px/1.05 'Orbitron', Inter, sans-serif; letter-spacing: 0.06em;
  background: linear-gradient(180deg, #fff6c8, #ffd35a 60%, #f5b82a); -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 0 8px rgba(255, 211, 90, 0.55)); }
.nge-notif-ms-line { font: 500 13px/1.35 Inter, sans-serif; color: #dff4ff; }
.nge-notif-ms-line b { font: 700 14px Orbitron, Inter, sans-serif; color: #ffd35a; text-shadow: 0 0 8px rgba(255, 211, 90, 0.4); }
.nge-notif-ms-play { margin-top: 4px; display: inline-flex; align-items: center; gap: 7px; padding: 5px 13px;
  font: 600 10.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: #06263a;
  background: linear-gradient(180deg, #a8f0ff, #5fd4ff); border-radius: 3px;
  clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px);
  box-shadow: 0 0 12px rgba(95, 212, 255, 0.45); }
.nge-notif-card:hover .nge-notif-ms-play { filter: brightness(1.1); }
/* "Fixed!" cards (title starts with 🎉): a report shipped. Happy mint and gold. */
.nge-notif-card--fixed {
  border-left: 3px solid #5ee8a8;
  background: linear-gradient(90deg, rgba(94, 232, 168, 0.12), rgba(255, 211, 90, 0.05));
}
.nge-notif-card--fixed .nge-notif-card-title {
  color: #ffd35a;
  font-weight: 700;
}
/* Streak milestones (title starts with 🔥): ember orange and gold. */
.nge-notif-card--streak {
  border-left: 3px solid #ff9a3c;
  background: linear-gradient(90deg, rgba(255, 154, 60, 0.16), rgba(255, 211, 90, 0.05));
}
.nge-notif-card--streak .nge-notif-card-title {
  color: #ffc46b;
  font-weight: 700;
}
/* Weekly recap cards (title starts with ✨): science cyan and violet. */
.nge-notif-card--recap {
  border-left: 3px solid #42d5ec;
  background: linear-gradient(90deg, rgba(66, 213, 236, 0.12), rgba(150, 120, 255, 0.06));
}
.nge-notif-card--recap .nge-notif-card-title {
  color: #8fe9f5;
  font-weight: 700;
}
/* Thank you cards (title starts with 💙): the neon blue and pink of the art. */
.nge-notif-card--thanks {
  border-left: 3px solid #d65bf0;
  background: linear-gradient(90deg, rgba(214, 91, 240, 0.12), rgba(90, 160, 255, 0.06));
}
.nge-notif-card--thanks .nge-notif-card-title {
  color: #8fc4ff;
  font-weight: 700;
}

.nge-notif-card {
  padding: 10px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  cursor: pointer;
  transition: background 0.15s;
}
.nge-notif-card:hover { background: rgba(74, 158, 255, 0.04); }
.nge-notif-card--unread { background: rgba(74, 158, 255, 0.03); }
/* Read vs unread must be obvious at a glance. The coloured left edge means
   the TYPE (recap, fixed, triage...), so unread is shown another way: read
   cards fade back, unread titles are bright and bold with a glowing dot. */
.nge-notif-card:not(.nge-notif-card--unread) .nge-notif-card-row { opacity: 0.55; transition: opacity 0.15s; }
.nge-notif-card:not(.nge-notif-card--unread):hover .nge-notif-card-row { opacity: 0.85; }
.nge-notif-card--unread .nge-notif-card-title { font-weight: 700; } /* keeps its type colour */
.nge-notif-card--unread .nge-notif-card-body { color: #b4bfd2; }

.nge-notif-card-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.nge-notif-card-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nge-notif-thumb-sm {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border-radius: 6px;
  flex-shrink: 0;
  opacity: 0.85;
  margin-top: 2px;
}
.nge-notif-thumb-fallback {
  opacity: 0.35;
  padding: 6px;
  background: rgba(74, 158, 255, 0.06);
  border-radius: 8px;
}

.nge-notif-unread-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #5cc8ff;
  box-shadow: 0 0 6px 1px rgba(92, 200, 255, 0.75);
  flex-shrink: 0;
  margin-top: 4px;
  animation: nge-notif-dot-pulse 2.4s ease-in-out infinite;
}
@keyframes nge-notif-dot-pulse {
  0%, 100% { box-shadow: 0 0 6px 1px rgba(92, 200, 255, 0.75); }
  50% { box-shadow: 0 0 10px 3px rgba(92, 200, 255, 0.35); }
}
@media (prefers-reduced-motion: reduce) { .nge-notif-unread-dot { animation: none; } }

.nge-notif-card-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}

.nge-notif-card-title {
  font-weight: 600;
  color: #dde;
  font-size: 0.92em;
  flex: 1;
}

.nge-notif-time {
  font-size: 0.72em;
  color: #556;
  flex-shrink: 0;
}

.nge-notif-delete {
  background: none;
  border: none;
  font-size: 0.7em;
  cursor: pointer;
  opacity: 0;
  padding: 0 2px;
  transition: opacity 0.15s;
  flex-shrink: 0;
  filter: grayscale(1);
}
.nge-notif-card:hover .nge-notif-delete { opacity: 0.5; }
.nge-notif-delete:hover { opacity: 1 !important; filter: none; }

.nge-notif-dismiss {
  background: none;
  border: none;
  font-size: 18px;
  color: #8a94a6;
  cursor: pointer;
  opacity: 0.6;
  padding: 2px 6px;
  min-width: 26px;
  transition: opacity 0.15s, color 0.15s;
  flex-shrink: 0;
  line-height: 1;
}
.nge-notif-dismiss:hover { opacity: 1; color: #f66; }

.nge-notif-card-body {
  font-size: 0.82em;
  color: #888;
  line-height: 1.4;
}

.nge-notif-card-body--preview {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.nge-notif-empty {
  padding: 32px 16px;
  text-align: center;
  color: #556;
  font-size: 0.82em;
}

/* A reply the team asked for: the tag on the feed card, and the box under the
   message in the detail window. */
.nge-notif-reply-chip {
  align-self: flex-start;
  margin-top: 2px;
  padding: 1px 7px;
  border: 1px solid rgba(126, 224, 255, 0.4);
  border-radius: 8px;
  font-size: 0.72em;
  font-weight: 600;
  color: #9fe6ff;
  background: rgba(126, 224, 255, 0.08);
}
.nge-notif-reply {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid rgb(var(--nd-accent) / 0.18);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.nge-notif-reply-label {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.7em;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: rgb(var(--nd-cyan) / 0.9);
}
.nge-notif-reply-box {
  width: 100%;
  box-sizing: border-box;
  min-height: 76px;
  padding: 9px 11px;
  border: 1px solid rgb(var(--nd-accent) / 0.35);
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.35);
  color: rgb(var(--nd-ink));
  font: inherit;
  font-size: 0.95em;
  line-height: 1.5;
  resize: vertical;
}
.nge-notif-reply-box:focus-visible {
  outline: none;
  border-color: rgb(var(--nd-cyan) / 0.7);
  box-shadow: 0 0 0 2px rgb(var(--nd-cyan) / 0.18);
}
.nge-notif-reply-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.nge-notif-reply-hint { font-size: 0.8em; color: rgb(var(--nd-dim) / 0.85); }
/* Sending a reply, and its arrival: the bug report's own (FeedbackModal), smaller. */
.nge-rs-sending { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 10px 6px 6px; }
.nge-rs-sending > canvas { width: 260px; max-width: 100%; }
.nge-rs-art > canvas { width: 250px; max-width: 80%; }
.nge-rs-sending-title { font-weight: 700; color: rgb(var(--nd-ink)); }
.nge-rs-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.nge-rs-step { display: flex; align-items: center; gap: 9px; font-size: 0.86em; color: #6f7c96; transition: color 0.2s; }
.nge-rs-step-mark { width: 16px; height: 16px; flex-shrink: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 700; color: #06231a; border: 1.5px solid rgba(120, 140, 180, 0.4); }
.nge-rs-step--now { color: #e6eeff; }
.nge-rs-step--now .nge-rs-step-mark { border-color: #7ee0ff; box-shadow: 0 0 8px rgba(126, 224, 255, 0.7); animation: nge-rs-now 1s ease-in-out infinite; }
.nge-rs-step--done { color: #9fb3cc; }
.nge-rs-step--done .nge-rs-step-mark { background: #34e6a8; border-color: #34e6a8; }
@keyframes nge-rs-now { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.25); } }

.nge-rs-done { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 14px 14px; margin-bottom: 4px;
  border-radius: 8px; background: rgba(8, 20, 30, 0.55); overflow: hidden; }
.nge-rs-corner { position: absolute; width: 14px; height: 14px; border-color: rgba(126, 240, 200, 0.85); filter: drop-shadow(0 0 5px rgba(52, 230, 168, 0.7));
  animation: nge-rs-rise 0.4s ease-out 0.15s both; }
.nge-rs-corner--tl { left: 4px; top: 4px; border-left: 2px solid; border-top: 2px solid; border-top-left-radius: 6px; }
.nge-rs-corner--br { right: 4px; bottom: 4px; border-right: 2px solid; border-bottom: 2px solid; border-bottom-right-radius: 6px; }
.nge-rs-art { display: flex; align-items: center; gap: 14px; }
.nge-rs-kicker { font-family: 'Consolas', 'Monaco', monospace; font-size: 0.72em; font-weight: 700; letter-spacing: 0.22em; text-transform: uppercase; color: #34e6a8;
  animation: nge-rs-rise 0.4s ease-out 0.5s both; }
.nge-rs-text { color: #f0f6ff; font-weight: 700; animation: nge-rs-rise 0.4s ease-out 0.6s both; }
.nge-rs-readout { display: grid; grid-template-columns: repeat(4, auto); gap: 6px; margin: 6px 0 0; }
.nge-rs-cell { display: flex; flex-direction: column; gap: 2px; padding: 4px 8px; min-width: 58px; border: 1px solid rgba(74, 150, 224, 0.3); border-radius: 6px;
  background: rgba(8, 16, 30, 0.6); animation: nge-rs-rise 0.35s ease-out calc(0.8s + var(--i, 0) * 0.08s) both; }
.nge-rs-readout dt { font-family: 'Consolas', 'Monaco', monospace; font-size: 0.62em; letter-spacing: 0.14em; text-transform: uppercase; color: #6f8bb0; }
.nge-rs-readout dd { margin: 0; font-size: 0.8em; font-weight: 600; color: #dcebff; white-space: nowrap; }
@keyframes nge-rs-rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .nge-rs-done *, .nge-rs-done *::before, .nge-rs-step--now .nge-rs-step-mark { animation-duration: 0.01s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; }
}
.nge-notif-reply-parts { display: flex; flex-wrap: wrap; gap: 6px; }
.nge-notif-reply-part {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  border: 1px solid rgb(var(--nd-accent) / 0.3); background: rgba(0, 0, 0, 0.3); color: rgb(var(--nd-dim));
  font: inherit; font-size: 0.82em; cursor: pointer; transition: border-color 0.15s, background 0.15s, color 0.15s;
}
.nge-notif-reply-part:hover:not(:disabled) { border-color: rgb(var(--nd-cyan) / 0.7); }
.nge-notif-reply-part:focus-visible { outline: none; box-shadow: 0 0 0 2px rgb(var(--nd-cyan) / 0.35); }
.nge-notif-reply-part:disabled { opacity: 0.5; cursor: default; }
.nge-notif-reply-part--on { border-color: rgb(var(--nd-cyan) / 0.75); background: rgb(var(--nd-cyan) / 0.14); color: rgb(var(--nd-ink)); }
span.nge-notif-reply-part { cursor: default; }
/* A Cilia Quest review: the actions, then a link box and a notes box. */
.nge-qr-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
.nge-qr-linkrow { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.nge-qr-input {
  flex: 1 1 220px; min-width: 0; box-sizing: border-box; padding: 7px 10px;
  border: 1px solid rgb(var(--nd-accent) / 0.35); border-radius: 8px; background: rgba(0, 0, 0, 0.35);
  color: rgb(var(--nd-ink)); font: inherit; font-size: 0.9em;
}
.nge-qr-input:focus { outline: none; border-color: rgb(var(--nd-cyan) / 0.7); }
.nge-notif-reply-part img { width: 28px; height: 20px; object-fit: cover; border-radius: 3px; }
.nge-notif-reply-x { border: 0; background: none; color: inherit; font-size: 1.15em; line-height: 1; cursor: pointer; padding: 0 2px; }
.nge-notif-reply-shot img { display: block; max-width: 260px; max-height: 160px; border-radius: 8px; border: 1px solid rgb(var(--nd-accent) / 0.35); }
.nge-notif-reply-send {
  padding: 8px 16px;
  border: 1px solid rgb(var(--nd-cyan) / 0.5);
  border-radius: 6px;
  background: rgb(var(--nd-cyan) / 0.14);
  color: #eaf9ff;
  font: 600 0.85em/1 'Inter', system-ui, sans-serif;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.nge-notif-reply-send:hover:not(:disabled),
.nge-notif-reply-send:focus-visible { background: rgb(var(--nd-cyan) / 0.24); border-color: rgb(var(--nd-cyan) / 0.8); outline: none; }
.nge-notif-reply-send:disabled { opacity: 0.45; cursor: default; }
.nge-notif-reply-sent {
  padding: 9px 12px;
  border-left: 2px solid rgb(var(--nd-cyan) / 0.6);
  background: rgb(var(--nd-accent) / 0.06);
  color: #d6e2f0;
  font-size: 0.95em;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}
.nge-notif-reply-error { font-size: 0.85em; color: #ff9d9d; }

/* ═══ Detail overlay ═══ */
/* Built from Amy's scifi-ui library (amyleesterling.github.io/scifi-ui),
   copied inline, no runtime dependency:
     - holopanel surface (components/panel-surface.css): dark gradient, soft
       rim, lit hairline on the top edge, one materialise entrance
     - holoframe corner brackets (hologram.css section 4), settling in once
     - holoscan (components/scan-pass.css): a band that passes ONCE on open.
       The old top edge sweep here looped forever; only ambient things loop.
   Palette is the app's own: dark navy, accent rgb(74 158 255), cyan
   rgb(126 224 255), and one warm accent (gold) for the champions podium. */
/* A draft previewed from the Admin Hub sits over the Admin Hub itself. */
.nge-notif-detail-backdrop--preview { z-index: 30000 !important; }
.nge-notif-detail-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9500;
  background: radial-gradient(circle at 50% 38%, rgba(0, 14, 34, 0.82) 0%, rgba(0, 0, 0, 0.92) 100%);
  /* No backdrop blur here or on the card: while a long note scrolled, the blur could drop for a
     frame and the 2D and 3D views flashed through (synapse123, report 731). Both are nearly
     opaque, so the blur did not show anyway. */
  display: flex;
  align-items: center;
  justify-content: center;
}

.nge-notif-detail {
  z-index: 1;   /* in front of the champions confetti */
  --nd-accent: 74 158 255;
  --nd-cyan: 126 224 255;
  --nd-line: 196 228 255;
  --nd-ink: 236 243 252;
  --nd-dim: 170 184 204;
  position: relative;
  isolation: isolate;
  width: 920px;
  max-width: calc(90 * var(--nge-vw, 1vw));
  max-height: calc(80 * var(--nge-vh, 1vh));
  background:
    radial-gradient(120% 60% at 50% -10%, rgb(var(--nd-accent) / 0.10), transparent 60%),
    linear-gradient(158deg, rgba(10, 17, 32, 0.97) 0%, rgba(5, 9, 19, 0.985) 100%);
  border: 1px solid rgb(var(--nd-accent) / 0.30);
  border-radius: 14px;
  box-shadow:
    0 24px 80px rgba(0, 0, 0, 0.7),
    0 0 60px rgb(var(--nd-accent) / 0.10),
    inset 0 1px 0 rgb(var(--nd-line) / 0.10),
    inset 0 0 60px rgba(0, 120, 255, 0.05);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: rgb(var(--nd-ink) / 0.92);
  font-family: 'Inter', system-ui, sans-serif;
  /* holopanel-in, played once. Fill "backwards" rather than "both", so once
     it ends the leave transition below is free to move the panel. */
  animation: ngeNotifMaterialize 720ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
}
/* The lit hairline along the top edge (holopanel::before). Static. */
.nge-notif-detail::before {
  content: '';
  position: absolute;
  left: 8%;
  right: 8%;
  top: 0;
  height: 1px;
  z-index: 3;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, rgb(var(--nd-line) / 0.95) 50%, transparent);
  box-shadow: 0 0 12px rgb(var(--nd-cyan) / 0.55);
}
/* Faint scanlines over the whole surface. Static texture, not motion. */
.nge-notif-detail::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: repeating-linear-gradient(180deg,
    rgb(var(--nd-line) / 0.022) 0px, rgb(var(--nd-line) / 0.022) 1px,
    transparent 1px, transparent 3px);
}
@keyframes ngeNotifMaterialize {
  0%   { opacity: 0; transform: translateY(10px) scale(0.97); filter: blur(10px) brightness(2.5); }
  60%  { opacity: 1; transform: translateY(0) scale(1); filter: blur(0) brightness(1.15); }
  100% { opacity: 1; transform: none; filter: none; }
}

/* Corner brackets: 13px L shapes, drawn in from outside and settling once. */
.nge-notif-bracket {
  position: absolute;
  z-index: 3;
  width: 13px;
  height: 13px;
  pointer-events: none;
  border: 1px solid rgb(var(--nd-line) / 0.55);
  animation: ngeNotifBracketIn 560ms cubic-bezier(0.2, 0.8, 0.25, 1) 160ms backwards;
}
.nge-notif-bracket--tl { top: 7px; left: 7px; border-right: 0; border-bottom: 0; --nd-from: -7px, -7px; }
.nge-notif-bracket--tr { top: 7px; right: 7px; border-left: 0; border-bottom: 0; --nd-from: 7px, -7px; }
.nge-notif-bracket--bl { bottom: 7px; left: 7px; border-right: 0; border-top: 0; --nd-from: -7px, 7px; }
.nge-notif-bracket--br { bottom: 7px; right: 7px; border-left: 0; border-top: 0; --nd-from: 7px, 7px; }
@keyframes ngeNotifBracketIn {
  from { opacity: 0; transform: translate(var(--nd-from)); }
  to   { opacity: 1; transform: translate(0, 0); }
}

/* holoscan: one band, one pass, then gone. The band is 12% of the panel, so
   it travels 950% to clear the bottom edge. */
.nge-notif-detail-scan {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 12%;
  z-index: 2;
  pointer-events: none;
  opacity: 0;
  background: linear-gradient(180deg, transparent, rgb(var(--nd-cyan) / 0.11) 70%, rgb(var(--nd-cyan) / 0.22) 98%, transparent);
  animation: ngeNotifScanPass 1600ms cubic-bezier(0.22, 0.9, 0.28, 1) 240ms 1 both;
}
@keyframes ngeNotifScanPass {
  from { transform: translateY(-100%); opacity: 0; }
  12%  { opacity: 1; }
  88%  { opacity: 1; }
  to   { transform: translateY(950%); opacity: 0; }
}

.nge-notif-detail-topbar {
  position: relative;
  z-index: 1;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 20px 12px 24px;
  border-bottom: 1px solid rgb(var(--nd-accent) / 0.14);
  flex-shrink: 0;
}

.nge-notif-detail-kicker {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.nge-notif-detail-kicker-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgb(var(--nd-cyan));
  box-shadow: 0 0 8px rgb(var(--nd-cyan) / 0.8);
}
.nge-notif-detail-kicker-label {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.68em;
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgb(var(--nd-cyan) / 0.9);
}
.nge-notif-detail-kicker-sep {
  color: rgb(var(--nd-accent) / 0.45);
  font-size: 0.75em;
}
/* "15h ago" carries a unit, so it stays out of text-transform: uppercase. */
.nge-notif-detail-time {
  font-size: 0.78em;
  color: rgb(var(--nd-dim) / 0.9);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}

.nge-notif-detail-close {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgb(var(--nd-accent) / 0.06);
  border: 1px solid rgb(var(--nd-accent) / 0.25);
  border-radius: 6px;
  color: rgb(var(--nd-dim));
  font-size: 1.15em;
  cursor: pointer;
  padding: 0;
  line-height: 1;
  transition: color 0.15s, border-color 0.15s, background 0.15s, box-shadow 0.15s;
}
.nge-notif-detail-close:hover,
.nge-notif-detail-close:focus-visible {
  color: #fff;
  border-color: rgb(var(--nd-cyan) / 0.6);
  background: rgb(var(--nd-cyan) / 0.10);
  box-shadow: 0 0 14px rgb(var(--nd-cyan) / 0.25);
  outline: none;
}

.nge-notif-detail-scroll {
  position: relative;
  z-index: 1;
  /* Shrinks inside the window so a long note scrolls (Ames 2026-11-10: "we need scroll if needed"). */
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  /* A solid floor under the scrolling text, so nothing behind can show through it (report 731). */
  background: rgb(6 11 23);
  padding: 20px 26px 26px;
  scrollbar-width: thin;
  scrollbar-color: rgb(var(--nd-accent) / 0.2) transparent;
}

.nge-notif-detail-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 1.12em;
  font-weight: 600;
  color: #eef5ff;
  margin: 0 0 12px;
  line-height: 1.4;
  letter-spacing: 0.04em;
  text-shadow: 0 0 18px rgb(var(--nd-accent) / 0.35);
}
/* A hairline under the title that fades out to the right. */
.nge-notif-detail-rule {
  height: 1px;
  margin: 0 0 16px;
  background: linear-gradient(90deg, rgb(var(--nd-cyan) / 0.55), rgb(var(--nd-accent) / 0.18) 45%, transparent);
}

.nge-notif-detail-body {
  font-size: 0.95em;
  color: rgb(var(--nd-dim));
  line-height: 1.65;
  /* marked emits <p>/<br>/lists now, so it owns line breaks — pre-wrap here
     would double every gap. */
  white-space: normal;
  word-break: break-word;
}
/* Rendered-markdown block spacing. */
.nge-notif-detail-body :deep(p) { margin: 0 0 0.7em; }
/* A video link plays in place (util/video_embeds.ts), 16:9, full width. */
.nge-notif-detail-body :deep(.nge-notif-video) {
  position: relative; width: 100%; aspect-ratio: 16 / 9; margin: 4px 0 6px;
  border-radius: 8px; overflow: hidden; background: #000;
  border: 1px solid rgba(120, 170, 255, 0.22);
}
.nge-notif-detail-body :deep(.nge-notif-video iframe),
.nge-notif-detail-body :deep(.nge-notif-video video) { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
.nge-notif-detail-body :deep(p:last-child) { margin-bottom: 0; }
.nge-notif-blocked { margin-top: 14px; padding: 14px 16px; display: flex; flex-direction: column; gap: 6px; border-radius: 10px;
  border: 1px solid rgba(126, 202, 255, 0.45); background: rgba(74, 158, 255, 0.1); color: #cfe4fa; font-size: 14px; line-height: 1.45; }
.nge-notif-blocked b { color: #fff; }
.nge-notif-blocked-row { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
.nge-notif-blocked-go { padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(143, 214, 255, 0.7); background: rgba(74, 158, 255, 0.25); color: #fff; font: 600 13px Inter, sans-serif; cursor: pointer; }
.nge-notif-blocked-go:hover { background: rgba(74, 158, 255, 0.4); }
.nge-notif-blocked-no { padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(127, 190, 255, 0.28); background: transparent; color: #a9c3e0; font: 500 13px Inter, sans-serif; cursor: pointer; }
/* The Play Lost Fragments link, drawn as a big gold button. */
.nge-notif-detail-body :deep(a[href="#nge-play=lost-fragments"]), .nge-notif-detail-body :deep(a[href="#nge-play=quests"]), .nge-notif-detail-body :deep(a[href="#nge-play=rogue-nuclei"]), .nge-notif-detail-body :deep(a[href="#nge-play=cilia-quest-2"]), .nge-notif-detail-body :deep(a[href="#nge-play=glia-stage-2"]),
.nge-champs-play { display: inline-flex; align-items: center; gap: 8px; margin: 6px 0 2px; padding: 11px 22px;
  border-radius: 10px; border: 1px solid rgba(255, 211, 90, 0.8); background: linear-gradient(180deg, #ffd35a, #e6a91f);
  color: #1a1203 !important; font: 700 15px/1 Inter, system-ui, sans-serif; letter-spacing: 0.02em; text-decoration: none !important;
  box-shadow: 0 0 0 3px rgba(255, 211, 90, 0.15), 0 6px 22px rgba(255, 190, 40, 0.35); cursor: pointer; transition: transform 0.15s ease, box-shadow 0.15s ease; }
.nge-champs-play:hover { transform: translateY(-1px); box-shadow: 0 0 0 4px rgba(255, 211, 90, 0.25), 0 8px 28px rgba(255, 190, 40, 0.5); }
.nge-champs-play-row { display: flex; justify-content: center; margin-top: 14px; }
/* Under a Quest picture: the Quest Achievements green. */
.nge-champs-play--quest { border-color: rgba(125, 255, 168, 0.85); background: linear-gradient(180deg, #a8ffc4, #4fd98a); color: #04210f !important;
  box-shadow: 0 0 0 3px rgba(125, 255, 168, 0.15), 0 6px 22px rgba(79, 217, 138, 0.4); }
.nge-champs-play--quest:hover { box-shadow: 0 0 0 4px rgba(125, 255, 168, 0.25), 0 8px 28px rgba(79, 217, 138, 0.55); }
.nge-notif-detail-body :deep(a[href="#nge-play=lost-fragments"]):hover, .nge-notif-detail-body :deep(a[href="#nge-play=quests"]):hover { transform: translateY(-1px); box-shadow: 0 0 0 4px rgba(255, 211, 90, 0.25), 0 8px 28px rgba(255, 190, 40, 0.5); }
.nge-notif-detail-body :deep(strong) { color: #eef4fb; font-weight: 650; }
/* No thin italic on a dark background: emphasis reads as colour instead. */
.nge-notif-detail-body :deep(em) { font-style: normal; font-weight: 500; color: rgb(var(--nd-cyan) / 0.9); }
.nge-notif-detail-body :deep(ul),
.nge-notif-detail-body :deep(ol) { margin: 0 0 0.7em; padding-left: 1.3em; }
.nge-notif-detail-body :deep(li) { margin: 0.15em 0; }
.nge-notif-detail-body :deep(li::marker) { color: rgb(var(--nd-cyan) / 0.7); }
.nge-notif-detail-body :deep(h1),
.nge-notif-detail-body :deep(h2),
.nge-notif-detail-body :deep(h3),
.nge-notif-detail-body :deep(h4) {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.78em;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  margin: 1.1em 0 0.6em;
  color: rgb(var(--nd-cyan) / 0.9);
}
.nge-notif-detail-body :deep(blockquote) {
  margin: 0 0 0.7em;
  padding: 6px 12px;
  border-left: 2px solid rgb(var(--nd-cyan) / 0.6);
  background: rgb(var(--nd-accent) / 0.06);
  color: #d6e2f0;
}
/* An edit note's changed words (functions/edit-notify.js, Ames 2026-11-10:
   "highlight the difference"): added words lit, removed words struck. */
.nge-notif-detail-body :deep(mark) {
  color: #fff; background: rgba(90, 170, 255, 0.3); border-radius: 3px; padding: 0 2px;
}
.nge-notif-detail-body :deep(blockquote del) {
  color: rgba(214, 226, 240, 0.55); text-decoration-color: rgba(150, 190, 255, 0.9); text-decoration-thickness: 1.5px;
}
.nge-notif-detail-body :deep(code) {
  font-size: 0.9em;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgb(var(--nd-accent) / 0.10);
  border: 1px solid rgb(var(--nd-accent) / 0.18);
  color: #dbe9ff;
}
.nge-notif-detail-body :deep(hr) {
  border: 0;
  height: 1px;
  margin: 1em 0;
  background: linear-gradient(90deg, transparent, rgb(var(--nd-accent) / 0.35), transparent);
}

.nge-notif-detail-body :deep(.nge-notif-link) {
  color: rgb(var(--nd-cyan));
  text-decoration: none;
  /* Wrap a long link only where it must: break-all split links mid word. */
  word-break: normal;
  overflow-wrap: anywhere;
}
.nge-notif-detail-body :deep(.nge-notif-link:hover) {
  text-decoration: underline;
}

.nge-notif-detail-layout {
  display: flex;
  flex-direction: column;
}
.nge-notif-detail-layout--has-image {
  flex-direction: row;
  gap: 20px;
}

.nge-notif-detail-image {
  flex-shrink: 0;
}
/* Today in Pyr: what players did, under the picture (Ames 2026-10-23) */
.nge-notif-digest-stats {
  display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
  margin-top: 12px; padding: 12px 14px;
  border: 1px solid rgba(74, 158, 255, 0.28); border-radius: 8px;
  background: linear-gradient(180deg, rgba(20, 40, 76, 0.55), rgba(8, 16, 34, 0.55));
}
.nge-notif-digest-stats-kicker {
  grid-column: 1 / -1;
  font: 600 11px/1 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.14em; text-transform: uppercase;
  color: rgba(126, 224, 255, 0.85);
}
.nge-notif-digest-stat { display: flex; flex-direction: column; gap: 4px; }
.nge-notif-digest-stat-num {
  font: 700 30px/1 'Orbitron', 'Inter', sans-serif; color: #f2f8ff;
  text-shadow: 0 0 14px rgba(126, 224, 255, 0.45);
}
.nge-notif-digest-stat-label { font-size: 13px; color: #b6c8e2; }
.nge-notif-detail-layout--has-image .nge-notif-detail-image {
  width: 440px;
  /* The image stays put while the text scrolls past it (Ames 2026-09-30). */
  position: sticky;
  top: 0;
  align-self: flex-start;
}
.nge-notif-detail-layout--has-image .nge-notif-detail-img {
  max-height: min(600px, calc(100 * var(--nge-vh, 1vh) - 220px));
}
/* With a picture the card may use more of the window, and a wide picture
   takes the larger column. Phones and narrow windows keep the stacked layout
   below. */
@media (min-width: 761px) {
  .nge-notif-detail--picture { width: min(1080px, calc(94 * var(--nge-vw, 1vw))); max-width: calc(94 * var(--nge-vw, 1vw)); max-height: calc(88 * var(--nge-vh, 1vh)); }
  .nge-notif-detail--wide-picture { width: min(1360px, calc(94 * var(--nge-vw, 1vw))); }
  .nge-notif-detail--wide-picture .nge-notif-detail-layout--has-image .nge-notif-detail-image { width: 62%; }
  .nge-notif-detail--wide-picture .nge-notif-detail-layout--has-image .nge-notif-detail-img { max-height: calc(88 * var(--nge-vh, 1vh) - 130px); }
  .nge-notif-detail--picture .nge-notif-detail-layout--has-image .nge-notif-detail-image { transition: width 0.25s ease; }
  .nge-notif-detail--picture { transition: width 0.25s ease; }
}

.nge-notif-detail-text {
  flex: 1;
  min-width: 0;
}
/* The advent door: the forest, and Ames's door standing in it in layers (a light, two leaves, the frame over
   them), so the leaves can swing. Places are shares of the door's own picture (1096 x 1435). */
.nge-advent { width: 100%; text-align: center; }
/* A width of its own (the picture is 5 wide to 3 high), so the sizes inside can follow it: left to its content, a
   container measured by its inline size has no width at all (the card came up empty, Ames 2026-12-06). */
.nge-advent-card { position: relative; display: block; margin: 0 auto; padding: 0; border: 0; background: none; cursor: pointer; line-height: 0; border-radius: 8px; overflow: hidden;
  width: min(100%, 1500px, calc((88 * var(--nge-vh, 1vh) - 110px) * 1.6667)); aspect-ratio: 5 / 3; container-type: inline-size; }
/* The picture fills its card exactly. The picture-only rule further down is as specific and comes later, so it won: the picture sat 17 px in from each side and the snow in front of the door showed past it (seen on live 2026-12-07). */
.nge-notif-detail-layout .nge-advent-card .nge-advent-img { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; border: 0; object-fit: cover; }
.nge-advent-words { position: absolute; left: 0; right: 0; top: 5.2%; text-align: center; pointer-events: none; font: 800 1.9cqw/1.2 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.34em; text-transform: uppercase;
  color: #ffe6b3; text-shadow: 0 0 1em rgba(255, 179, 71, 0.66), 0 2px 10px #000; }
.nge-advent-words b { display: block; margin-top: 0.25em; font: 900 4.4cqw/1.1 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.14em; color: #fff7dc; text-shadow: 0 0 0.6em rgba(95, 233, 255, 0.8), 0 2px 12px #000; }
.nge-advent-door { position: absolute; left: 35.49%; top: 33.67%; width: 29.03%; aspect-ratio: 1096 / 1435; perspective: 110cqw; pointer-events: none; transition: transform 0.4s cubic-bezier(.3, 1.4, .5, 1); transform-origin: 50% 100%; }
.nge-advent-frame { position: absolute; inset: 0; width: 100%; height: 100%; }
/* the light in the doorway: a pool of teal that turns to white as the leaves part */
.nge-advent-light { position: absolute; left: 22.628%; top: 27.875%; width: 54.745%; height: 66.341%; border-radius: 50% 50% 0 0 / 16.807% 16.807% 0 0;
  opacity: 0; transition: opacity 0.3s, filter 0.9s, box-shadow 0.9s; }
/* inside the door: a slow swirl of teal, violet and gold light with a bright heart and a few stars (Ames 2026-12-06:
   "the inside of the door needs to look more magical") */
.nge-advent-light { overflow: hidden; background: #04142e; }
.nge-advent-light::before { content: ''; position: absolute; inset: -45%; filter: blur(1.6cqw); animation: nge-portal-swirl 7s linear infinite;
  background: conic-gradient(from 0deg at 50% 52%, #0a2a78, #19e3ff, #7b5cff, #ff9de6, #19e3ff, #fff3c4, #2ad0ff, #6a4cff, #19e3ff, #0a2a78); }
.nge-advent-light::after { content: ''; position: absolute; inset: 0; animation: nge-portal-stars 2.4s ease-in-out infinite alternate;
  background: radial-gradient(circle at 50% 56%, #ffffff 0%, rgba(255, 255, 255, 0.9) 7%, rgba(170, 246, 255, 0.55) 20%, transparent 52%),
    radial-gradient(2.2% 1.3% at 24% 30%, #fff 45%, transparent 55%), radial-gradient(1.8% 1.1% at 72% 22%, #fff 45%, transparent 55%), radial-gradient(2% 1.2% at 64% 74%, #fff6c9 45%, transparent 55%),
    radial-gradient(1.6% 1% at 30% 80%, #fff 45%, transparent 55%), radial-gradient(1.8% 1.1% at 82% 52%, #c9fbff 45%, transparent 55%), radial-gradient(1.6% 1% at 16% 56%, #fff6c9 45%, transparent 55%); }
@keyframes nge-portal-swirl { to { transform: rotate(360deg); } }
@keyframes nge-portal-stars { from { opacity: 0.75; } to { opacity: 1; } }
.nge-advent-card:hover .nge-advent-light, .nge-advent-card--open .nge-advent-light { opacity: 1; }
.nge-advent-leaf { position: absolute; top: 27.875%; height: 66.341%; transition: transform 0.95s cubic-bezier(.55, 0, .2, 1), filter 0.95s; backface-visibility: hidden; }
.nge-advent-leaf--l { left: 22.628%; width: 27.372%; transform-origin: 0 50%; }
.nge-advent-leaf--r { left: 50.000%; width: 27.372%; transform-origin: 100% 50%; }
.nge-advent-card:hover .nge-advent-leaf--l { transform: rotateY(-20deg); }
.nge-advent-card:hover .nge-advent-leaf--r { transform: rotateY(20deg); }
.nge-advent-card--open .nge-advent-leaf--l, .nge-advent-card--open:hover .nge-advent-leaf--l { transform: rotateY(-108deg); filter: brightness(0.8); }
.nge-advent-card--open .nge-advent-leaf--r, .nge-advent-card--open:hover .nge-advent-leaf--r { transform: rotateY(108deg); filter: brightness(0.8); }
.nge-advent-card--open .nge-advent-light { filter: brightness(1.5) saturate(0.6); box-shadow: 0 0 9cqw 4cqw rgba(190, 250, 255, 0.85); }
/* Ames's moonlit snow once more, lower and in front of the door, so its feet are in the snow */
.nge-advent-drift { position: absolute; left: 0; right: 0; bottom: 0; height: 22%; overflow: hidden; pointer-events: none; border-radius: 0 0 8px 8px; }   /* its own window: nothing of it shows below the picture */
.nge-advent-drift img { position: absolute; left: -25%; width: 150%; max-width: none; bottom: -38.6%; height: auto; margin: 0; border: 0; }
.nge-advent-card::after { /* the light floods the picture as the door stands open */ content: ''; position: absolute; inset: 0; pointer-events: none; opacity: 0;
  background: radial-gradient(circle at 50% 68%, #ffffff 0%, rgba(210, 250, 255, 0.9) 18%, rgba(120, 235, 255, 0) 60%); transition: opacity 0.5s ease-in 0.5s; }
.nge-advent-card--open::after { opacity: 1; }
.nge-advent-card:focus-visible { outline: 2px solid #ffe7a8; outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) { .nge-advent-leaf, .nge-advent-door, .nge-advent-card::after { transition: none; } .nge-advent-light::before, .nge-advent-light::after { animation: none; } }
body.nge-calm .nge-advent-light::before, body.nge-calm .nge-advent-light::after { animation: none; }

/* Title and picture only: the title first, the picture across the card. */
.nge-notif-detail-layout--picture-only .nge-notif-detail-text { order: -1; }
.nge-notif-detail-layout--picture-only .nge-notif-detail-body:empty { display: none; }
.nge-notif-detail-layout--picture-only .nge-notif-detail-image { width: 100%; }
.nge-notif-detail-layout--picture-only .nge-notif-detail-img {
  width: auto; max-width: 100%; margin: 0 auto; box-sizing: border-box;
  max-height: min(900px, calc(88 * var(--nge-vh, 1vh) - 150px));
}

.nge-notif-detail-img {
  display: block;
  width: 100%;
  max-height: 600px;
  border-radius: 8px;
  border: 1px solid rgb(var(--nd-accent) / 0.22);
  box-shadow: 0 0 24px rgb(var(--nd-accent) / 0.10);
  object-fit: contain;
  cursor: zoom-in;
}

/* Help notification action */
.nge-notif-help-solved {
  margin: 12px 0 0;
  padding: 8px 12px;
  border-radius: 6px;
  background: rgb(var(--nd-cyan) / 0.08);
  color: rgb(var(--nd-cyan));
  font-size: 14px;
}
.nge-notif-reminder-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.nge-notif-solve:disabled { opacity: 0.6; cursor: default; }
.nge-notif-open-help {
  margin-top: 16px;
  padding: 8px 16px;
  border: 1px solid rgb(var(--nd-cyan) / 0.35);
  border-radius: 6px;
  background: rgb(var(--nd-cyan) / 0.07);
  color: rgb(var(--nd-cyan));
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.7em;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
}
.nge-notif-open-help:hover,
.nge-notif-open-help:focus-visible {
  background: rgb(var(--nd-cyan) / 0.14);
  border-color: rgb(var(--nd-cyan) / 0.65);
  box-shadow: 0 0 16px rgb(var(--nd-cyan) / 0.22);
  outline: none;
}

/* ═══ Weekly Champions ═══ */
.nge-champs-head {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 14px;
}
.nge-champs-emblem {
  flex-shrink: 0;
  width: 58px;
  height: 58px;
  display: grid;
  place-items: center;
  font-size: 28px;
  border-radius: 50%;
  border: 1px solid rgba(255, 211, 90, 0.5);
  background: radial-gradient(circle, rgba(255, 211, 90, 0.18), rgba(255, 211, 90, 0.02) 70%);
  box-shadow:
    0 0 0 4px rgba(10, 17, 32, 0.9),
    0 0 0 5px rgba(255, 211, 90, 0.16),
    0 0 26px rgba(255, 211, 90, 0.22);
}
.nge-champs-head-text { min-width: 0; }
.nge-champs-kicker {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.66em;
  font-weight: 600;
  letter-spacing: 0.26em;
  text-transform: uppercase;
  color: #ffd35a;
}
.nge-champs-range {
  margin: 4px 0 0;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 1.28em;
  font-weight: 700;
  letter-spacing: 0.05em;
  line-height: 1.3;
  color: #f2f7ff;
  text-shadow: 0 0 18px rgb(var(--nd-accent) / 0.4);
}
.nge-champs-intro {
  margin: 0 0 18px;
  padding: 10px 14px;
  border-left: 2px solid rgba(255, 211, 90, 0.7);
  background: linear-gradient(90deg, rgba(255, 211, 90, 0.08), transparent 80%);
  color: #f1f5fb;
  font-size: 0.95em;
  font-weight: 600;
  line-height: 1.5;
}

/* Side by side on a wide window, one category each; the window spans the
   screen to hold them. Ranks four and below scroll inside their own column, so a top
   twenty never pushes the podiums apart. */
.nge-notif-detail--champions { width: calc(96 * var(--nge-vw, 1vw)); max-width: calc(96 * var(--nge-vw, 1vw)); max-height: calc(90 * var(--nge-vh, 1vh)); }
/* Full screen width (Ames 2026-11-05), one column per category, up to three. */
.nge-champs-columns { display: grid; grid-template-columns: repeat(var(--champ-cols, 2), minmax(0, 1fr)); column-gap: 34px; align-items: start; }
.nge-champs-columns > .nge-champs-section { margin-top: 4px; }
/* Side by side, the lists take what height the window has left, so the
   whole broadcast fits without the page itself scrolling. */
@media (min-width: 901px) {
  .nge-champs-columns .nge-champs-list { max-height: clamp(128px, calc(90 * var(--nge-vh, 1vh) - 590px), 300px); }
}
@media (max-width: 900px) {
  .nge-champs-columns { grid-template-columns: minmax(0, 1fr); }
  .nge-champs-columns > .nge-champs-section + .nge-champs-section { margin-top: 20px; }
}
.nge-champs-section { margin-top: 20px; }
.nge-champs-section:first-of-type { margin-top: 4px; }
.nge-champs-section-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.nge-champs-section-label {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.74em;
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgb(var(--nd-cyan));
  white-space: nowrap;
}
.nge-champs-section-rule {
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, rgb(var(--nd-cyan) / 0.45), transparent);
}
.nge-champs-section-count {
  font-size: 0.72em;
  letter-spacing: 0.08em;
  color: rgb(var(--nd-dim) / 0.85);
  white-space: nowrap;
}

/* The podium: silver, gold, bronze, standing on plinths of three heights. */
.nge-champs-podium {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 10px;
}
.nge-champs-step {
  --tier: 205 218 235;
  flex: 1 1 0;
  min-width: 0;
  max-width: 200px;
  display: flex;
  flex-direction: column;
  animation: ngeChampsRise 620ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
}
.nge-champs-step--gold   { --tier: 255 211 90;  animation-delay: 380ms; }
.nge-champs-step--silver { --tier: 205 218 235; animation-delay: 260ms; }
.nge-champs-step--bronze { --tier: 226 152 96;  animation-delay: 500ms; }
@keyframes ngeChampsRise {
  from { opacity: 0; transform: translateY(14px); filter: brightness(1.8); }
  to   { opacity: 1; transform: none; filter: none; }
}

.nge-champs-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 14px 10px 12px;
  text-align: center;
  border: 1px solid rgb(var(--tier) / 0.42);
  border-bottom: 0;
  border-radius: 10px 10px 0 0;
  background: linear-gradient(180deg, rgb(var(--tier) / 0.13), rgba(8, 14, 28, 0.85) 85%);
}
.nge-champs-card::before {
  content: '';
  position: absolute;
  left: 14%;
  right: 14%;
  top: -1px;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgb(var(--tier)), transparent);
  box-shadow: 0 0 10px rgb(var(--tier) / 0.7);
}
.nge-champs-step--gold .nge-champs-card {
  padding-top: 18px;
  box-shadow: 0 0 30px rgb(var(--tier) / 0.16), inset 0 0 24px rgb(var(--tier) / 0.06);
}
.nge-champs-medal {
  font-size: 1.6em;
  line-height: 1;
  margin-bottom: 4px;
  filter: drop-shadow(0 0 8px rgb(var(--tier) / 0.45));
}
.nge-champs-step--gold .nge-champs-medal { font-size: 2em; }
/* Monthly podium cups: the art in place of the medal. */
.nge-champs-cupimg { display: block; width: 46px; height: 46px; object-fit: contain; }
.nge-champs-step--gold .nge-champs-cupimg { width: 62px; height: 62px; }
/* A name that is a player: the whole card or row opens their profile. */
.nge-champs-link { cursor: pointer; transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease; }
.nge-champs-card.nge-champs-link:hover, .nge-champs-card.nge-champs-link:focus-visible { transform: translateY(-2px); border-color: rgb(var(--tier) / 0.75); outline: none; }
.nge-champs-row.nge-champs-link:hover, .nge-champs-row.nge-champs-link:focus-visible { background: rgb(var(--nd-accent) / 0.13); border-color: rgb(var(--nd-accent) / 0.4); outline: none; }
.nge-champs-link:hover .nge-champs-name, .nge-champs-link:hover .nge-champs-row-name { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgb(var(--nd-cyan) / 0.6); }
.nge-champs-name {
  max-width: 100%;
  font-size: 0.88em;
  font-weight: 600;
  line-height: 1.3;
  color: #f2f6fc;
  overflow-wrap: anywhere;
}
.nge-champs-num {
  margin-top: 6px;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 1.9em;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: rgb(var(--tier));
  text-shadow: 0 0 16px rgb(var(--tier) / 0.45);
}
.nge-champs-step--gold .nge-champs-num { font-size: 2.4em; }
.nge-champs-unit {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.6em;
  font-weight: 600;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: rgb(var(--tier) / 0.85);
}
.nge-champs-plinth {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 6px;
  height: 34px;
  border: 1px solid rgb(var(--tier) / 0.3);
  border-top: 2px solid rgb(var(--tier) / 0.85);
  border-radius: 0 0 4px 4px;
  background:
    repeating-linear-gradient(180deg, rgb(var(--tier) / 0.05) 0 1px, transparent 1px 4px),
    linear-gradient(180deg, rgb(var(--tier) / 0.22), rgb(var(--tier) / 0.03));
}
.nge-champs-step--gold .nge-champs-plinth   { height: 62px; }
.nge-champs-step--silver .nge-champs-plinth { height: 44px; }
.nge-champs-step--bronze .nge-champs-plinth { height: 30px; }
.nge-champs-plinth span {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.72em;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: rgb(var(--tier) / 0.9);
}

/* Ranks four and below: a compact ranked readout under the podium. */
.nge-champs-list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0 4px 0 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  /* about five rows, then it scrolls */
  max-height: min(214px, calc(28 * var(--nge-vh, 1vh)));
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgb(var(--nd-accent) / 0.35) transparent;
}
.nge-champs-list::-webkit-scrollbar { width: 4px; }
.nge-champs-list::-webkit-scrollbar-thumb { background: rgb(var(--nd-accent) / 0.35); border-radius: 2px; }
.nge-champs-row { flex: none; }
.nge-champs-row {
  display: grid;
  grid-template-columns: 34px 1fr auto auto;
  align-items: baseline;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid rgb(var(--nd-accent) / 0.14);
  border-left: 2px solid rgb(var(--nd-accent) / 0.5);
  border-radius: 6px;
  background: rgb(var(--nd-accent) / 0.05);
}
.nge-champs-row-rank {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.72em;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: rgb(var(--nd-accent));
}
.nge-champs-row-name {
  min-width: 0;
  font-size: 0.9em;
  font-weight: 500;
  color: #e6edf7;
  overflow-wrap: anywhere;
}
.nge-champs-row-num {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 1em;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #eef5ff;
}
.nge-champs-row-unit {
  font-size: 0.72em;
  letter-spacing: 0.08em;
  color: rgb(var(--nd-dim));
}

/* Empty section: an open slot on the board, not a line of small italics. */
.nge-champs-empty {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 18px;
  border: 1px dashed rgb(var(--nd-accent) / 0.35);
  border-radius: 10px;
  background:
    repeating-linear-gradient(135deg, rgb(var(--nd-accent) / 0.035) 0 8px, transparent 8px 16px),
    rgb(var(--nd-accent) / 0.03);
}
.nge-champs-empty-ring {
  flex-shrink: 0;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid rgb(var(--nd-accent) / 0.45);
  box-shadow: 0 0 14px rgb(var(--nd-accent) / 0.15);
}
.nge-champs-empty-ring span {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid rgb(var(--nd-cyan) / 0.7);
}
.nge-champs-empty-text { min-width: 0; }
.nge-champs-empty-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.78em;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #dce8f7;
}
.nge-champs-empty-sub {
  margin-top: 4px;
  font-size: 0.86em;
  line-height: 1.45;
  color: rgb(var(--nd-dim));
}

.nge-champs-outro {
  margin: 22px 0 0;
  padding-top: 14px;
  border-top: 1px solid rgb(var(--nd-accent) / 0.14);
  font-size: 0.9em;
  line-height: 1.6;
  color: rgb(var(--nd-dim));
}

/* Trophy art, when it is in: it stands free of the ring. */
.nge-champs-emblem--art { width: 84px; height: 84px; margin: -10px 0 -8px; border: 0; background: none; box-shadow: none; }
.nge-champs-trophy { width: 100%; height: 100%; object-fit: contain; filter: drop-shadow(0 0 14px rgba(255, 211, 90, 0.45)); }
.nge-champs-cup { line-height: 1; }

/* ═══ Monthly Champions: the grander one (Ames 2026-10-26) ═══
   Gold and deep violet instead of the weekly blue. The shared accents are
   retinted through the panel's colour variables, then the header, trophy,
   winner and plinths get their own touches. */
.nge-notif-detail--monthly {
  --nd-accent: 199 150 255;
  --nd-cyan: 255 214 120;
  --nd-line: 255 232 180;
  --nd-dim: 196 186 214;
  --gold: 255 211 90;
  background:
    radial-gradient(70% 45% at 50% 0%, rgb(var(--gold) / 0.16), transparent 70%),
    radial-gradient(60% 60% at 100% 100%, rgba(120, 60, 200, 0.22), transparent 70%),
    radial-gradient(50% 50% at 0% 70%, rgba(90, 40, 170, 0.18), transparent 70%),
    linear-gradient(158deg, rgba(22, 12, 40, 0.97) 0%, rgba(8, 6, 20, 0.985) 100%);
  border-color: rgb(var(--gold) / 0.45);
  box-shadow:
    0 24px 80px rgba(0, 0, 0, 0.75),
    0 0 70px rgb(var(--gold) / 0.14),
    0 0 120px rgba(140, 80, 255, 0.12),
    inset 0 1px 0 rgb(var(--gold) / 0.25);
}
/* A slow twinkle of stars behind the header. */
.nge-notif-detail--monthly .nge-notif-detail-text { position: relative; isolation: isolate; }
.nge-notif-detail--monthly .nge-notif-detail-text::before {
  content: "";
  position: absolute;
  left: -10px;
  right: -10px;
  top: -20px;
  height: 260px;
  z-index: -1;
  pointer-events: none;
  background-image:
    radial-gradient(1.5px 1.5px at 12% 18%, rgb(var(--gold) / 0.9), transparent),
    radial-gradient(1px 1px at 28% 62%, rgba(255, 255, 255, 0.7), transparent),
    radial-gradient(1.5px 1.5px at 47% 12%, rgba(220, 190, 255, 0.85), transparent),
    radial-gradient(1px 1px at 63% 40%, rgb(var(--gold) / 0.8), transparent),
    radial-gradient(1.5px 1.5px at 78% 22%, rgba(255, 255, 255, 0.75), transparent),
    radial-gradient(1px 1px at 90% 55%, rgba(220, 190, 255, 0.8), transparent),
    radial-gradient(1px 1px at 6% 48%, rgba(255, 255, 255, 0.6), transparent);
  animation: ngeChampsTwinkle 5s ease-in-out infinite alternate;
}
@keyframes ngeChampsTwinkle { from { opacity: 0.45; } to { opacity: 1; } }

/* Header: a big trophy, gold lettering. */
.nge-notif-detail--monthly .nge-champs-head { gap: 26px; margin-bottom: 18px; padding-left: 10px; }
.nge-notif-detail--monthly .nge-champs-emblem {
  position: relative;
  width: 104px;
  height: 104px;
  font-size: 54px;
  border: 2px solid rgb(var(--gold) / 0.7);
  background: radial-gradient(circle, rgb(var(--gold) / 0.28), rgba(120, 60, 200, 0.12) 60%, transparent 72%);
  box-shadow:
    0 0 0 5px rgba(20, 10, 36, 0.95),
    0 0 0 7px rgb(var(--gold) / 0.35),
    0 0 40px rgb(var(--gold) / 0.35),
    0 0 80px rgba(150, 90, 255, 0.25);
}
.nge-notif-detail--monthly .nge-champs-emblem--art { width: 136px; height: 136px; margin: -14px 0 -10px; border: 0; background: radial-gradient(circle, rgba(120, 200, 255, 0.22), rgb(var(--gold) / 0.08) 45%, transparent 68%); box-shadow: none; }
.nge-notif-detail--monthly .nge-champs-emblem--art .nge-champs-trophy { filter: drop-shadow(0 0 16px rgba(120, 200, 255, 0.45)) drop-shadow(0 0 22px rgb(var(--gold) / 0.3)); animation: ngeChampsTrophy 4s ease-in-out infinite; }
@keyframes ngeChampsTrophy { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
.nge-notif-detail--monthly .nge-champs-cup { filter: drop-shadow(0 0 12px rgb(var(--gold) / 0.7)); }
.nge-notif-detail--monthly .nge-champs-kicker {
  font-size: 0.78em;
  letter-spacing: 0.34em;
  color: rgb(var(--gold));
  text-shadow: 0 0 14px rgb(var(--gold) / 0.5);
}
.nge-notif-detail--monthly .nge-champs-range {
  font-size: 1.9em;
  letter-spacing: 0.06em;
  background: linear-gradient(100deg, #fff4cf 0%, #ffd35a 30%, #fff8e4 45%, #e9b23c 60%, #ffe39a 100%);
  background-size: 220% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  text-shadow: none;
  filter: drop-shadow(0 0 14px rgb(var(--gold) / 0.35));
  animation: ngeChampsGilt 6s ease-in-out infinite;
}
@keyframes ngeChampsGilt { 0%, 100% { background-position: 0% 0; } 50% { background-position: 100% 0; } }
.nge-notif-detail--champions .nge-champs-intro {
  /* A gold ribbon on both Champions cards (Ames 2026-10-26: "this doesn't
     match", "I like the new bar"). The middle takes each card's accent. */
  position: relative;
  margin: 8px 0 22px;
  padding: 10px 40px;
  border: 0;
  border-top: 1px solid rgb(var(--gold, 255 211 90) / 0.45);
  border-bottom: 1px solid rgb(var(--gold, 255 211 90) / 0.45);
  background: linear-gradient(90deg, transparent, rgb(var(--gold, 255 211 90) / 0.12) 20%, rgb(var(--nd-accent) / 0.10) 50%, rgb(var(--gold, 255 211 90) / 0.12) 80%, transparent);
  -webkit-mask: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent);
  mask: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent);
  text-align: center;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.9em;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #ffe6a6;
  text-shadow: 0 0 12px rgb(var(--gold, 255 211 90) / 0.35);
}
.nge-notif-detail--champions .nge-champs-intro::before,
.nge-notif-detail--champions .nge-champs-intro::after {
  content: "◆";
  margin: 0 14px;
  font-size: 0.7em;
  vertical-align: 2px;
  color: rgb(var(--gold, 255 211 90) / 0.8);
}
.nge-notif-detail--monthly .nge-champs-section-label { color: rgb(var(--gold)); text-shadow: 0 0 10px rgb(var(--gold) / 0.35); }
.nge-notif-detail--monthly .nge-champs-section-rule { background: linear-gradient(90deg, rgb(var(--gold) / 0.6), rgba(160, 100, 255, 0.35) 50%, transparent); }

/* The winner: a soft glow behind the gold card, a taller plinth. */
.nge-notif-detail--monthly .nge-champs-podium { isolation: isolate; }
.nge-notif-detail--monthly .nge-champs-step--gold { position: relative; }
.nge-notif-detail--monthly .nge-champs-step--gold::before {
  content: "";
  position: absolute;
  left: 50%;
  top: 50px;
  width: 260px;
  height: 200px;
  margin: -100px 0 0 -130px;
  z-index: -1;
  pointer-events: none;
  background: radial-gradient(ellipse, rgb(var(--gold) / 0.16), transparent 65%);
}
.nge-notif-detail--monthly .nge-champs-card { background: linear-gradient(180deg, rgb(var(--tier) / 0.16), rgba(26, 14, 44, 0.92) 85%); }
.nge-notif-detail--monthly .nge-champs-step--gold .nge-champs-card {
  border-color: rgb(var(--gold) / 0.8);
  background: linear-gradient(180deg, rgb(var(--gold) / 0.26), rgba(40, 20, 60, 0.92) 88%);
  box-shadow: 0 0 40px rgb(var(--gold) / 0.28), inset 0 0 30px rgb(var(--gold) / 0.1);
}
.nge-notif-detail--monthly .nge-champs-step--gold .nge-champs-plinth { height: 76px; }
.nge-notif-detail--monthly .nge-champs-medal { animation: ngeChampsMedal 3.2s ease-in-out infinite; }
.nge-notif-detail--monthly .nge-champs-step--silver .nge-champs-medal { animation-delay: 0.6s; }
.nge-notif-detail--monthly .nge-champs-step--bronze .nge-champs-medal { animation-delay: 1.2s; }
@keyframes ngeChampsMedal {
  0%, 100% { filter: drop-shadow(0 0 6px rgb(var(--tier) / 0.4)); transform: translateY(0); }
  50% { filter: drop-shadow(0 0 16px rgb(var(--tier) / 0.9)); transform: translateY(-2px); }
}
/* Plinths: a band of light sweeps across now and then. */
.nge-notif-detail--monthly .nge-champs-plinth { position: relative; overflow: hidden; }
.nge-notif-detail--monthly .nge-champs-plinth::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: -60%;
  width: 40%;
  background: linear-gradient(100deg, transparent, rgb(var(--tier) / 0.35), transparent);
  animation: ngeChampsSweep 5s ease-in-out infinite;
}
.nge-notif-detail--monthly .nge-champs-step--silver .nge-champs-plinth::after { animation-delay: 0.4s; }
.nge-notif-detail--monthly .nge-champs-step--bronze .nge-champs-plinth::after { animation-delay: 0.8s; }
@keyframes ngeChampsSweep { 0%, 55% { left: -60%; } 85%, 100% { left: 130%; } }

/* ═══ Pyr Year Champions: the anniversary, every Sep 28 (Ames 2026-10-26:
   "special pomp and circumstance"). The monthly card, grander: a double gold
   frame, a warm dawn behind the trophy that breathes (nothing turns), the
   year's dates under its name. ═══ */
.nge-notif-detail--yearly {
  border: 2px solid rgb(var(--gold) / 0.7);
  outline: 1px solid rgb(var(--gold) / 0.25);
  outline-offset: 4px;
  background:
    radial-gradient(80% 50% at 18% 0%, rgb(var(--gold) / 0.24), transparent 70%),
    radial-gradient(60% 60% at 100% 100%, rgba(120, 60, 200, 0.26), transparent 70%),
    radial-gradient(50% 50% at 0% 70%, rgba(90, 40, 170, 0.2), transparent 70%),
    linear-gradient(158deg, rgba(26, 14, 44, 0.98) 0%, rgba(8, 6, 20, 0.99) 100%);
  box-shadow:
    0 24px 90px rgba(0, 0, 0, 0.8),
    0 0 90px rgb(var(--gold) / 0.22),
    0 0 160px rgba(140, 80, 255, 0.16),
    inset 0 1px 0 rgb(var(--gold) / 0.4);
}
.nge-notif-detail--yearly .nge-champs-emblem--art { position: relative; width: 168px; height: 168px; margin: -20px 0 -14px; }
.nge-notif-detail--yearly .nge-champs-emblem--art::before {
  content: "";
  position: absolute;
  inset: -10%;
  z-index: -1;
  border-radius: 50%;
  background: radial-gradient(circle, rgb(var(--gold) / 0.45), rgba(150, 90, 255, 0.18) 45%, transparent 70%);
  animation: ngeChampsDawn 5s ease-in-out infinite;
}
@keyframes ngeChampsDawn { 0%, 100% { opacity: 0.55; transform: scale(0.94); } 50% { opacity: 1; transform: scale(1.04); } }
.nge-notif-detail--yearly .nge-champs-kicker { font-size: 0.86em; letter-spacing: 0.4em; }
.nge-notif-detail--yearly .nge-champs-range { font-size: 2.3em; }
.nge-champs-dates {
  margin-top: 4px;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 0.74em;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: rgb(var(--gold, 255 211 90) / 0.75);
}
.nge-notif-detail--yearly .nge-champs-intro {
  border-top: 3px double rgb(var(--gold) / 0.7);
  border-bottom: 3px double rgb(var(--gold) / 0.7);
  font-size: 1em;
  padding: 12px 40px;
}
.nge-notif-detail--yearly .nge-champs-cupimg { width: 54px; height: 54px; }
.nge-notif-detail--yearly .nge-champs-step--gold .nge-champs-cupimg { width: 76px; height: 76px; }

/* Ranks four and below: gold hairlines. */
.nge-notif-detail--monthly .nge-champs-row {
  border-color: rgb(var(--gold) / 0.14);
  border-left-color: rgb(var(--gold) / 0.6);
  background: linear-gradient(90deg, rgb(var(--gold) / 0.06), rgba(140, 80, 255, 0.04));
}
.nge-notif-detail--monthly .nge-champs-row-rank { color: rgb(var(--gold)); }
.nge-notif-detail--monthly .nge-champs-outro { border-top-color: rgb(var(--gold) / 0.2); }

/* Narrow windows and phones: the image on top, full width. */
@media (max-width: 760px) {
  .nge-notif-detail-layout--has-image { flex-direction: column; }
  .nge-notif-detail-layout--has-image .nge-notif-detail-image { width: 100%; position: static; }
}
@media (max-width: 560px) {
  .nge-notif-detail-scroll { padding: 16px 16px 20px; }
  .nge-champs-emblem { width: 46px; height: 46px; font-size: 22px; }
  .nge-champs-range { font-size: 1.05em; }
  .nge-champs-podium { gap: 6px; }
  .nge-champs-card { padding: 12px 6px 10px; }
  .nge-champs-num { font-size: 1.5em; }
  .nge-champs-step--gold .nge-champs-num { font-size: 1.85em; }
  .nge-champs-name { font-size: 0.8em; }
  .nge-notif-detail--monthly .nge-champs-emblem { width: 72px; height: 72px; font-size: 36px; }
  .nge-champs-emblem--art { width: 64px; height: 64px; margin: -6px 0; }
  .nge-notif-detail--monthly .nge-champs-emblem--art { width: 92px; height: 92px; margin: -8px 0 -6px; }
  .nge-notif-detail--monthly .nge-champs-range { font-size: 1.35em; }
  .nge-notif-detail--yearly .nge-champs-emblem--art { width: 104px; height: 104px; margin: -10px 0 -8px; }
  .nge-notif-detail--yearly .nge-champs-range { font-size: 1.55em; }
  .nge-notif-detail--monthly .nge-champs-step--gold::before { width: 180px; margin-left: -90px; }
}

/* ── Transition ── */
/* The panel's own ngeNotifMaterialize animation drives the entrance, so the Vue
   transition only fades the backdrop in and animates the leave (no enter
   transform on the panel, or the two fight). */
.nge-notif-detail-enter-active { transition: opacity 0.25s ease; }
.nge-notif-detail-leave-active { transition: opacity 0.18s ease; }
.nge-notif-detail-leave-active .nge-notif-detail { transition: transform 0.18s ease, opacity 0.18s ease, filter 0.18s ease; }
.nge-notif-detail-enter-from { opacity: 0; }
.nge-notif-detail-leave-to { opacity: 0; }
.nge-notif-detail-leave-to .nge-notif-detail { transform: scale(0.97); opacity: 0; filter: blur(6px) brightness(1.6); }

/* Reduced motion: every entrance lands on its finished state, the scan band
   never shows, and the leave is instant. */
@media (prefers-reduced-motion: reduce) {
  .nge-notif-detail,
  .nge-notif-bracket,
  .nge-champs-step { animation: none; }
  .nge-notif-detail--monthly .nge-notif-detail-text::before,
  .nge-notif-detail--monthly .nge-champs-range,
  .nge-notif-detail--monthly .nge-champs-medal,
  .nge-notif-detail--monthly .nge-champs-trophy,
  .nge-notif-detail--monthly .nge-champs-plinth::after,
  .nge-notif-detail--yearly .nge-champs-emblem--art::before { animation: none; }
  .nge-notif-detail-scan { animation: none; opacity: 0; display: none; }
  .nge-notif-detail-close,
  .nge-notif-open-help { transition: none; }
  .nge-notif-detail-enter-active,
  .nge-notif-detail-leave-active,
  .nge-notif-detail-leave-active .nge-notif-detail { transition: none; }
  .nge-notif-detail-leave-to .nge-notif-detail { transform: none; filter: none; }
}

/* ── Lightbox ── */
.nge-notif-lightbox {
  position: fixed;
  inset: 0;
  z-index: 10001;
  background: rgba(0, 0, 0, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.nge-notif-lightbox-img {
  max-width: calc(90 * var(--nge-vw, 1vw));
  max-height: calc(90 * var(--nge-vh, 1vh));
  object-fit: contain;
  border-radius: 8px;
}
</style>
