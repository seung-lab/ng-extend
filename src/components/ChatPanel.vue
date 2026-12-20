<script setup lang="ts">
/**
 * ChatPanel.vue
 * Ultra-minimal draggable community chat — stays open while mapping.
 * Messages fade to transparent at top. No chrome except a tiny drag handle.
 * Three states: open, collapsed (just input bar), closed (hidden).
 */
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { richPieces, plainChatText, toggleMark, parseChatQuery, matchesChatQuery } from '../util/chat_text';
import { booGhost, isBoo, inSeason } from '../util/spooky';
import { BADGE_DEFINITIONS, LEGACY_BADGES } from '../widgets/badge_definitions';
import { BADGE_IMAGE_MAP } from '../widgets/badge_images';
import { storeToRefs } from 'pinia';
import { useChatStore, useProofreadingBackendStore, useUserPreferencesStore, ChatMessage, isSelfMentionToken, CHAT_REACTION_QUICK, CHAT_REACTION_MORE, CHAT_REACTION_GEM, CHAT_MAX_CHARS, chatTextLength } from '../store';
import pyrGemUrl from '../../static/badges/pyr/pyr-icon.png';
import ScreenshotDialog from 'components/ScreenshotDialog.vue';
import { mintShortStateLink } from '../util/state_link';
import { supabase } from '../supabase';
import pinNeurons from '../../static/images/neurons/pyramidal-neurons.jpg';
import pinForest from '../../static/images/holidays/forest-tile.jpg';
import { holidaySeason } from '../util/season';
import nurroAvatar from '../../static/nurro/nurro-original.png';

const DAILY_MEDALS = ['🥇', '🥈', '🥉'];

/** Nurro's joke profile (NurroProfile.vue, opened by ExtensionBar). */
function openNurroProfile() {
  document.dispatchEvent(new CustomEvent('nge:open-nurro-profile'));
}
import { canonicalDataset, datasetDisplayName, switchToDataset, segLayerName, DATASETS } from '../datasets';
import { cellLinkHref } from '../util/cell_link';
import { openInNewTab } from '../util/new_tab';
import { LIVE_CHAT_PREFIX, HELP_CHAT_PREFIX, OLD_HELP_CHAT_PREFIX } from '../store';
import { invite as teamInvite, teamAccess } from '../util/team_session';
import { currentDatasetTag } from '../datasets';
import { huntNoteNow } from '../hunt';
import { pumpkinUi, togglePumpkin, pumpkinSeason, visitPumpkinPatch, smashPumpkins } from '../util/pumpkin';
import PumpkinPatchPrompt from './PumpkinPatchPrompt.vue';
import HolidayLightsPrompt from './HolidayLightsPrompt.vue';
import { visitBigTree, visitLitNeuron } from '../util/neuron_lights';
import { turkeySeason, toggleTurkey, turkeyHidden } from '../util/turkey';
import { leavesSeason, toggleLeaves, leavesHidden } from '../util/leaves';
import { holidaySeason, snowSeason } from '../util/season';
import { snowHidden } from '../util/snow';
import retinaEmblemArt from '../images/datasets/retina.png';
import mecEmblemArt from '../images/datasets/mec.png';
import flywireEmblemArt from '../images/datasets/flywire.png';
import bancEmblemArt from '../images/datasets/banc.png';
import ca3EmblemArt from '../images/datasets/ca3.png';
import { flyNurroAcross, flyNurroFrom } from '../util/nurro_fly';
// The pumpkin button (Ames 2026-10-20): opens the field report card, which
// hides or shows the pumpkins, goes to the patch, or hands out the hammer
// (Ames 2026-10-25: "will there be a popup with hide pumpkin, go to the
// patch, smash the pumpkins"). It used to hide the pumpkins straight away on
// a patch cell, so the card only ever showed on other datasets.
const showPumpkinBtn = pumpkinSeason();
const askPatch = ref(false);
function pumpkinOff(): boolean { return pumpkinUi.here && useUserPreferencesStore().prefs.hidePumpkin === true; }
function pumpkinTitle(): string {
  if (!pumpkinUi.here) return 'A rare cell type has been spotted';
  return 'The pumpkin patch: hide, show or smash the pumpkins';
}
function onPumpkin() { askPatch.value = true; }
function togglePatch() { askPatch.value = false; togglePumpkin(); }
function goToPatch() { askPatch.value = false; visitPumpkinPatch(); }
function smashPatch() { askPatch.value = false; smashPumpkins(); }
const showTurkeyBtn = turkeySeason();
// The leaf button, in the fall; the turkey's takes its place in Thanksgiving week.
const showLeavesBtn = leavesSeason() && !showTurkeyBtn;
function leavesTitle(): string { return leavesHidden() ? 'Bring back the falling leaves' : 'Stop the falling leaves'; }
// The lights button (Ames 2026-11-27: "a light icon next to chat to toggle
// them on/off"), in the holidays: the top bar's lights off and on, grey while off.
const showLightsBtn = holidaySeason();
function lightsHidden(): boolean { return useUserPreferencesStore().prefs.hideLights === true; }
// Lights out turns every light off; turning them on again lights the top bar too (Ames 2026-11-30).
function toggleLights() { try { useUserPreferencesStore().save(lightsHidden() ? { hideLights: false, hideBarLights: false } : { hideLights: true }); } catch { /* not signed in */ } }
function barLightsHidden(): boolean { return useUserPreferencesStore().prefs.hideBarLights === true; }
function toggleBarLights() { try { useUserPreferencesStore().save({ hideBarLights: !barLightsHidden() }); } catch { /* not signed in */ } }
const showSnowSwitch = snowSeason();
function whiteLights(): boolean { return useUserPreferencesStore().prefs.whiteLights === true; }
function toggleRainbow() { try { useUserPreferencesStore().save({ whiteLights: !whiteLights() }); } catch { /* not signed in */ } }
function toggleSnow() { try { useUserPreferencesStore().save({ hideSnow: !snowHidden() }); } catch { /* not signed in */ } }
// It opens the lights card (Ames 2026-11-30: "a pop-up ... that can take you
// to a neuron that has Christmas lights on it, or can turn lights on the top").
const askLights = ref(false);
function lightsTitle(): string { return 'Holiday lights: see the lit neuron, or turn the lights off and on'; }
function lightsVisit() { askLights.value = false; void visitLitNeuron(); }
function treeVisit() { askLights.value = false; void visitBigTree(); }
function turkeyTitle(): string { return turkeyHidden() ? 'Bring the turkey back' : 'Send the turkey away'; }

const emit = defineEmits({ hide: null });
const chatStore = useChatStore();
const { chatMessages, connected, unreadMessages } = storeToRefs(chatStore);
/** Chat can be used: on its live connection, or, while that is down, by
 *  asking for new messages every few seconds (store: polling). */
const chatUsable = computed(() => connected.value || chatStore.polling);
const backendStore = useProofreadingBackendStore();

const messageInput = ref('');
const inputEl = ref<HTMLTextAreaElement | null>(null);
const searchEl = ref<HTMLInputElement | null>(null);
// Search state lives up here because the fade rule below reads it.
const searchOpen = ref(false);
const tipsOpen = ref(false);
const searchText = ref('');
const scrollContainer = ref<HTMLDivElement | null>(null);
const isScrolledUp = ref(false);
// Minimized stays minimized after a reload (Krzysztof #152, 2026-10-16).
const COLLAPSED_KEY = 'nge_chat_collapsed';
const collapsed = ref((() => { try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; } })());
watch(collapsed, v => { try { localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0'); } catch { /* a private window */ } });
/** Segment id most recently copied, for the brief "copied" tick. */
const copiedSegId = ref<string | null>(null);
/** Pending cross-dataset jump awaiting confirmation. `dataset` is the raw
 *  dataset the segment belongs to, so we can switch to it before loading. */
const pendingSegJump = ref<{ segRef: string; dataset: string | null | undefined; from: string | null; to: string } | null>(null);

// ── Drag state ──
const panelEl = ref<HTMLDivElement | null>(null);
const posX = ref<number | null>(null); // null = use CSS default (bottom-left)
const posY = ref<number | null>(null);
const isDragging = ref(false);
let dragStart = { mx: 0, my: 0, px: 0, py: 0 };

function startDrag(e: MouseEvent) {
  if (isResizing.value) return;
  // A press on one of the strip's buttons (expand, search, close) is a click,
  // not a drag. It used to pin the chat where the minimized strip sat, near
  // the bottom, so expanding it opened mostly below the screen (Krzysztof #163).
  if ((e.target as HTMLElement | null)?.closest?.('button')) return;
  isDragging.value = true;
  const el = panelEl.value;
  if (!el) return;
  // If first drag, initialize position from current computed position
  if (posX.value === null || posY.value === null) {
    const rect = el.getBoundingClientRect();
    posX.value = rect.left;
    posY.value = rect.top;
  }
  dragStart = { mx: e.clientX, my: e.clientY, px: posX.value!, py: posY.value! };
  document.addEventListener('mousemove', onDrag);
  document.addEventListener('mouseup', stopDrag);
  e.preventDefault();
}

function onDrag(e: MouseEvent) {
  if (!isDragging.value) return;
  const dx = e.clientX - dragStart.mx;
  const dy = e.clientY - dragStart.my;
  posX.value = Math.max(0, Math.min(window.innerWidth - 100, dragStart.px + dx));
  posY.value = Math.max(0, Math.min(window.innerHeight - 40, dragStart.py + dy));
}

function stopDrag() {
  isDragging.value = false;
  document.removeEventListener('mousemove', onDrag);
  document.removeEventListener('mouseup', stopDrag);
}

// ── Resize state ──
const panelWidth = ref(280);
const panelHeight = ref(200);
// Your size sticks (Ames 2026-09-30): read from your settings (this browser,
// then your account once it loads), saved whenever a resize ends.
function applySavedChatSize() {
  const sz = useUserPreferencesStore().prefs.chatSize;
  if (!sz || isResizing.value) return;
  panelWidth.value = Math.max(200, Math.min(600, Math.round(sz.w), window.innerWidth - 16));
  panelHeight.value = Math.max(120, Math.min(600, Math.round(sz.h), window.innerHeight - 80));
}
const isResizing = ref(false);
applySavedChatSize();
// The account copy can arrive after chat opens (a new computer): apply it then.
watch(() => useUserPreferencesStore().prefs.chatSize, applySavedChatSize, { deep: true });
let resizeStart = { mx: 0, my: 0, w: 0, h: 0, px: 0, py: 0 };
let resizeAxis: 'corner' | 'top' | 'right' = 'corner';

function startResize(e: MouseEvent, axis: 'corner' | 'top' | 'right' = 'corner') {
  isResizing.value = true;
  resizeAxis = axis;
  // The top-left corner moves the left edge, so the panel has to be free
  // positioned for that edge to follow the mouse.
  if (axis === 'corner' && (posX.value === null || posY.value === null) && panelEl.value) {
    const rect = panelEl.value.getBoundingClientRect();
    posX.value = rect.left;
    posY.value = rect.top;
  }
  resizeStart = { mx: e.clientX, my: e.clientY, w: panelWidth.value, h: panelHeight.value, px: posX.value ?? 0, py: posY.value ?? 0 };
  document.addEventListener('mousemove', onResize);
  document.addEventListener('mouseup', stopResize);
  e.preventDefault();
  e.stopPropagation();
}

function onResize(e: MouseEvent) {
  if (!isResizing.value) return;
  // The panel's left edge is anchored in both modes (CSS default left: 8px,
  // or a dragged left), so (Ames 2026-09-28: width moved the wrong way):
  //   right edge: drag right = wider;
  //   top-left corner: drag left = wider, and the left edge follows the mouse.
  const dx = e.clientX - resizeStart.mx;
  if (resizeAxis === 'right') {
    panelWidth.value = Math.max(200, Math.min(600, resizeStart.w + dx));
  } else if (resizeAxis === 'corner') {
    // Can't grow past the screen's left edge: the right edge stays put.
    const newW = Math.max(200, Math.min(600, resizeStart.w + resizeStart.px, resizeStart.w - dx));
    panelWidth.value = newW;
    posX.value = Math.max(0, resizeStart.px + (resizeStart.w - newW));
  }
  if (resizeAxis === 'corner' || resizeAxis === 'top') {
    const dy = e.clientY - resizeStart.my;
    if (posY.value !== null) {
      // Free-positioned (top-anchored): drag top edge up → move posY up + grow taller
      const newH = Math.max(120, Math.min(600, resizeStart.h - dy));
      panelHeight.value = newH;
      posY.value = Math.max(0, resizeStart.py + (resizeStart.h - newH));
    } else {
      // CSS default (bottom-anchored): drag top edge up → just grow taller
      panelHeight.value = Math.max(120, Math.min(600, resizeStart.h - dy));
    }
  }
}

function stopResize() {
  isResizing.value = false;
  useUserPreferencesStore().save({ chatSize: { w: panelWidth.value, h: panelHeight.value } });
  document.removeEventListener('mousemove', onResize);
  document.removeEventListener('mouseup', stopResize);
}

// ── Quiet mode (Ames 2026-09-28, like the original EyeWire chat) ──
// Click away and chat shrinks to its latest messages, background fading out;
// click back in and it takes its full size again. The bottom edge stays put.
const QUIET_H = 150;
// Chat opens in its clicked away view, and left open stays open after a
// reload (Celia, report 316; Ames 2026-11-01: "should already be on this by
// default").
const FADED_KEY = 'nge_chat_faded';
const chatFocused = ref((() => { try { return localStorage.getItem(FADED_KEY) === '0'; } catch { return false; } })());
watch(chatFocused, v => { try { localStorage.setItem(FADED_KEY, v ? '0' : '1'); } catch { /* a private window */ } });
function onDocPointerDown(e: PointerEvent) {
  const t = e.target as HTMLElement | null;
  const inside = !!t && (!!panelEl.value?.contains(t) || !!t.closest?.('.nge-shotdlg-overlay'));
  chatFocused.value = inside;
}
function onPanelFocusIn() { chatFocused.value = true; }
document.addEventListener('pointerdown', onDocPointerDown, true);
// Settings > "Fade chat when I click away" can switch quiet mode off.
const isQuiet = computed(() => useUserPreferencesStore().prefs.chatFadeAway !== false
  && !searchOpen.value && !tipsOpen.value && !chatFocused.value && !collapsed.value && !isResizing.value && !isDragging.value
  && panelHeight.value > QUIET_H && !document.body.classList.contains('nge-mobile'));
const shownHeight = computed(() => isQuiet.value ? QUIET_H : panelHeight.value);
/** The last few messages stay faintly readable when chat fades (Amy
 *  2026-09-28: vanishing TOTALLY was a bit much). */
const RECENT_KEEP = 4;
const recentMsgs = computed(() => new Set(chatMessages.value.filter(m => m.type === 'message').slice(-RECENT_KEEP)));

// In quiet mode chat is invisible, like the original EyeWire: a message that
// arrives pops up and fades out after FRESH_MS (Ames 2026-09-28).
const FRESH_MS = 12_000;
const freshUntil = new WeakMap<object, number>();
const freshTick = ref(0);
watch(() => chatMessages.value.length, () => {
  const now = Date.now();
  let added = false;
  for (let i = chatMessages.value.length - 1; i >= 0; i--) {
    const m = chatMessages.value[i];
    if (freshUntil.has(m)) break;                       // reached what we've seen
    // Only live arrivals: history (older than a minute) never pops up.
    freshUntil.set(m, now - m.dateTime.getTime() < 60_000 ? now + FRESH_MS : 0);
    added = true;
  }
  if (added) setTimeout(() => { freshTick.value++; }, FRESH_MS + 50);
  freshTick.value++;
});
function isFresh(m: ChatMessage): boolean {
  void freshTick.value;
  return (freshUntil.get(m) ?? 0) > Date.now();
}

// ── Position style ──
const positionStyle = computed(() => {
  // Collapsed: always settle at the bottom of the screen. Keep whatever
  // horizontal position the user dragged to, but drop the dragged `top` so the
  // CSS default (bottom: 36px) applies again. Without this the collapsed strip
  // stays pinned at the expanded panel's top edge and appears to collapse
  // upward, leaving it stranded mid-screen.
  if (collapsed.value) {
    return posX.value !== null
      ? { left: posX.value + 'px', right: 'auto', top: 'auto' }
      : {};
  }
  if (posX.value !== null && posY.value !== null) {
    // Quiet mode keeps the bottom edge where it was. Never below the screen's
    // bottom, nor above its top, whatever the saved spot (#163).
    const wanted = posY.value + panelHeight.value - shownHeight.value;
    const top = Math.max(0, Math.min(wanted, window.innerHeight - shownHeight.value - 8));
    return {
      left: posX.value + 'px',
      top: top + 'px',
      right: 'auto',
      bottom: 'auto',
    };
  }
  return {}; // use CSS defaults (bottom-left)
});

// Connect on mount only if logged in — otherwise show login-gate empty state.
// Auto-connect when login resolves (user logs in mid-session).
const isLoggedIn = computed(() => !!backendStore.userId && !!backendStore.userName);

onMounted(() => {
  if (isLoggedIn.value) {
    chatStore.connect();
    chatStore.markRead();
  }
  nextTick(() => inputEl.value?.focus());
});

watch(isLoggedIn, (loggedIn) => {
  if (loggedIn && !connected.value) {
    chatStore.connect();
    chatStore.markRead();
  }
});

// The toolbar counter only counts messages you can't see: open and expanded
// means you're reading along, so no counter.
watch(collapsed, (c) => chatStore.setPanelVisible(!c), { immediate: true });

// Someone @mentioned you: flash the panel so it catches your eye mid-trace.
const mentionFlash = ref(false);
let mentionTimer: ReturnType<typeof setTimeout> | null = null;
// While you are working elsewhere (chat open but clicked away), the glow
// stays until you click back into chat, as EyeWire's did (Nseraf, report
// 357: three flashes were easy to miss mid-trace).
const mentionWaiting = ref(false);
watch(() => chatStore.mentionPing, () => {
  mentionFlash.value = false;
  nextTick(() => {
    mentionFlash.value = true;
    if (mentionTimer) clearTimeout(mentionTimer);
    if (chatFocused.value) mentionTimer = setTimeout(() => { mentionFlash.value = false; }, 3200);
    else mentionWaiting.value = true;
  });
});
// Cleared just after the click, not at its start: clearing on pointerdown
// removed the "@ from" tag under the pointer, the click never reached the
// header, and chat did not open (Ames 2026-11-04).
watch(chatFocused, f => {
  if (!f || !mentionWaiting.value) return;
  setTimeout(() => { if (chatFocused.value) { mentionWaiting.value = false; mentionFlash.value = false; } }, 400);
});

onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  document.removeEventListener('mousedown', closePopovers);
  if (handleSearchTimer) clearTimeout(handleSearchTimer);
  chatStore.setPanelVisible(false);
  if (mentionTimer) clearTimeout(mentionTimer);
  document.removeEventListener('mousemove', onResize);
  document.removeEventListener('mouseup', stopResize);
  document.removeEventListener('mousemove', onDrag);
  document.removeEventListener('mouseup', stopDrag);
});

// Mark read when panel is visible and new messages arrive
watch(chatMessages, () => {
  if (!isScrolledUp.value && !collapsed.value) {
    chatStore.markRead();
  }
});

// Follow new messages unless you have scrolled up to read (Amy 2026-09-30).
// The list is bottom-anchored, but a panel resize (fading in and out, drag
// resize) or an arrival mid-layout could leave it short of the newest line.
function followNewest() {
  if (isScrolledUp.value) return;
  const snap = () => {
    const el = scrollContainer.value;
    if (el && !isScrolledUp.value) el.scrollTop = 0;
  };
  void nextTick(snap);
  setTimeout(snap, 320);  // again after the 0.25 s height transition
}
watch(() => chatMessages.value.length, followNewest);
watch(() => shownHeight.value, followNewest);

// ── Leaderboard medals in chat ──
// Whoever is on today's podium wears the medal in chat (Ames 2026-10-06:
// "where is annkri's medal?", top of Cells for the day with none). The old
// version took the first three rows of the loaded board, which since the
// board became six merged rankings were simply the top all-time editors,
// and matched them by display name, which is not the name chat shows. Now:
// the top three of the last 24 hours on Edits and on Cells, matched by
// account, each player wearing the better of their two places.
const MEDALS = ['🥇', '🥈', '🥉'];
const chatMedals = computed(() => {
  const byId: Record<string, { medal: string; place: number; why: string }> = {};
  const byName: Record<string, string> = {};
  const lb: any[] = backendStore.leaderboard || [];
  for (const [col, what] of [['completions_24h', 'cells'], ['edits_24h', 'edits']] as const) {
    const top = lb.filter(u => (u[col] || 0) > 0)
      .sort((a, b) => (b[col] || 0) - (a[col] || 0) || String(a.id).localeCompare(String(b.id)))
      .slice(0, 3);
    top.forEach((u, place) => {
      const why = `${['1st', '2nd', '3rd'][place]} in ${what} over the last 24 hours`;
      const had = byId[u.id];
      if (!had || place < had.place) byId[u.id] = { medal: MEDALS[place], place, why: had ? `${why}, ${had.why}` : why };
      else had.why = `${had.why}, ${why}`;
    });
  }
  for (const u of lb) if (byId[u.id] && u.display_name) byName[u.display_name] = u.id;
  return { byId, byName };
});
function medalFor(msg: ChatMessage): { medal: string; why: string } | null {
  const { byId, byName } = chatMedals.value;
  const id = (msg.userId && byId[msg.userId]) ? msg.userId : byName[msg.name];
  return id && byId[id] ? byId[id] : null;
}
// The board is loaded when the leaderboard opens; chat keeps its own copy
// fresh so the medals are right even if the board was never opened.
let medalTimer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  // The copy the store already has serves, refreshed only when it is older
  // than ten minutes: the board's own refresh keeps it fresh while it is open.
  const LB_FRESH_MS = 10 * 60 * 1000;
  const medalsRefresh = () => {
    if (!(backendStore.leaderboard || []).length || Date.now() - (backendStore.leaderboardAt || 0) > LB_FRESH_MS) void backendStore.loadLeaderboard();
  };
  medalsRefresh();
  medalTimer = setInterval(() => { if (!document.hidden) medalsRefresh(); }, 5 * 60 * 1000);
});
onUnmounted(() => { if (medalTimer) clearInterval(medalTimer); });

// ── Copying chat text (Nseraf 2026-10-07: "say I wanted to copy text (I do),
// the buttons overlapping") ───────────────────────────────────────────────
// The Reply and React buttons sat on top of the first line of each message.
// While text is being selected (the mouse is held down in the chat, or a
// selection exists in it) they are put away, so every word can be reached.
// They are also not selectable themselves: their "↩" and "☺+" used to come
// along in whatever was copied.
const selectingText = ref(false);
function chatHasSelection(): boolean {
  const sel = window.getSelection?.();
  if (!sel || sel.isCollapsed || !sel.toString().trim()) return false;
  const node = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
  return !!node?.closest?.('.nge-chat-msg');
}
let selectMouseDown = false;
function onSelectDown(e: MouseEvent) {
  const t = e.target as HTMLElement | null;
  if (e.button !== 0 || !t?.closest?.('.nge-chat-msg') || t.closest('button, a, input, textarea')) return;
  selectMouseDown = true;
  selectingText.value = true;
}
function onSelectUp() { selectMouseDown = false; selectingText.value = chatHasSelection(); }
function onSelectionChange() { if (!selectMouseDown) selectingText.value = chatHasSelection(); }
onMounted(() => {
  document.addEventListener('mousedown', onSelectDown, true);
  document.addEventListener('mouseup', onSelectUp, true);
  document.addEventListener('selectionchange', onSelectionChange);
});
onUnmounted(() => {
  document.removeEventListener('mousedown', onSelectDown, true);
  document.removeEventListener('mouseup', onSelectUp, true);
  document.removeEventListener('selectionchange', onSelectionChange);
});

// ── Format name: "First L." ──
function shortName(name: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

// ── Rank-based name colors ──
// A name's colour says what its owner can do (Ames 2026-10-06): sky blue
// with production access, green without, gold for admins. A message saved
// before this carries 'player', which says nothing either way, so it takes
// whatever that player's newest message says, and blue until one does:
// nobody is shown as lacking access on a guess.
function rankColor(rank: string): string {
  switch (rank) {
    case 'admin': return '#E6C760';
    // A researcher from the labs: gold as an admin, without admin powers (Ames 2026-11-21).
    case 'researcher': return '#E6C760';
    case 'explorer': return '#5fd38d';
    default: return '#7cc8ff';
  }
}
const knownRank = computed(() => {
  const by: Record<string, string> = {};
  for (const m of chatMessages.value) if (m.type === 'message' && (m.rank === 'eyewirer' || m.rank === 'explorer')) by[m.name] = m.rank;
  return by;
});
/** Your own name, on your screen only: coral, so your lines stand apart from replies to you (Nseraf 2026-12-08,
 *  report 729; Ames 2026-12-09: "coral (but I want admins to stay gold even for self)"). Others see your rank color. */
const MINE_COLOR = '#ff9f80';
function nameColor(msg: { name: string; rank: string; userId?: string | null }): string {
  const goldRank = msg.rank === 'admin' || msg.rank === 'researcher';
  if (!goldRank && isMine(msg as ChatMessage)) return MINE_COLOR;
  return rankColor(msg.rank === 'admin' || msg.rank === 'researcher' ? msg.rank : knownRank.value[msg.name] || msg.rank);
}

// ── Who is online: the "2 online" label opens the list ──────────────────
const showOnline = ref(false);
/** The short name of the dataset someone has open, for the online list. */
function onlineDatasetName(tag: string): string {
  const d = DATASETS.find(x => canonicalDataset(segLayerName(x)) === tag || x.id === tag);
  // Retina's short label is the project's old name; players know it as Retina.
  return d?.shortLabel === 'EyeWire II' ? 'Retina' : d?.shortLabel || '';
}
const onlineNow = computed(() => {
  // The same people the "N online" count counts (store.ts onlinePeople).
  return chatStore.onlinePeople
    .map(p => ({ id: p.id, name: p.name, where: p.dataset ? onlineDatasetName(p.dataset) : '' }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
});
function openOnlineProfile(id: string) {
  showOnline.value = false;
  document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { userId: id } }));
}
const closeOnline = () => { showOnline.value = false; };
onMounted(() => document.addEventListener('click', closeOnline));
onUnmounted(() => document.removeEventListener('click', closeOnline));

function msgTime(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// ── Message length ──
// Links don't count toward the limit, so a plain maxlength can't hold it; the
// counter shows near the limit and sending waits until the text fits.
const messageLength = computed(() => chatTextLength(messageInput.value));
const messageTooLong = computed(() => messageLength.value > CHAT_MAX_CHARS);
const showLengthCount = computed(() => messageLength.value > CHAT_MAX_CHARS - 20);

// The box grows with the message up to its CSS max-height, then scrolls.
function fitInputHeight() {
  const el = inputEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
watch(messageInput, () => nextTick(fitInputHeight));
watch(isQuiet, () => nextTick(fitInputHeight));

// ── Replies (Ames 2026-10-05) ──
// Reply to a message: yours quotes it, the quote scrolls back to the
// original, and its author is pinged the way an @mention pings.
const replyingTo = ref<ChatMessage | null>(null);
function startReply(msg: ChatMessage) {
  replyingTo.value = msg;
  nextTick(() => inputEl.value?.focus());
}
/** The words of a message, without its links, cut short for a quote. */
function excerptOf(msg: ChatMessage | null | undefined, max = 70): string {
  if (!msg) return '';
  const text = plainChatText(msg.parts.filter(p => p.type !== 'sender' && p.type !== 'link').map(p => p.text).join('')).replace(/\s+/g, ' ').trim();
  const out = text || (msg.parts.some(p => p.type === 'link') ? 'a link' : '');
  return Array.from(out).length > max ? Array.from(out).slice(0, max).join('').trimEnd() + '…' : out;
}
/** The message a reply points at, if it is among the loaded ones. */
function repliedMsg(msg: ChatMessage): ChatMessage | null {
  if (!msg.replyTo) return null;
  return chatMessages.value.find(m => m.id === msg.replyTo) || null;
}
const flashedMsgId = ref<string | null>(null);
let flashTimer = 0;
/** A message meant for you (Ames 2026-11-04: "draw inspiration at how other
 *  chats do this"): it @mentions you, or replies to one of your messages.
 *  Shown as Discord and Slack do, with a warm band and a bar at its left. */
function isForMe(msg: ChatMessage): boolean {
  if (isMine(msg)) return false;
  if ((msg.text || '').split(/\s+/).some(t => t.startsWith('@') && isSelfMention(t))) return true;
  const to = (msg as any).replyTo;
  return !!to && chatStore.chatMessages.some(m => String(m.id) === String(to) && isMine(m));
}
/** Open chat at the message that pinged you. */
function goToMention() {
  const id = chatStore.lastMentionId;
  mentionWaiting.value = false;
  mentionFlash.value = false;
  if (id) goToMessage(id);
}
function goToMessage(id: string | null | undefined) {
  if (!id) return;
  const el = document.querySelector<HTMLElement>(`.nge-chat-float [data-msg-id="${CSS.escape(String(id))}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  flashedMsgId.value = String(id);
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => { flashedMsgId.value = null; }, 1600);
}

// ── Your own messages, marked (Krzysztof 2026-10-09, #84) ────────────────
// A thin bar down the left edge, not a "(You)" label: it takes no room and is
// quicker to pick out. On for everyone (Ames 2026-10-10: "automatically
// marked"); Settings can switch it off.
const markMine = computed(() => useUserPreferencesStore().prefs.chatMarkMine !== false);
const isMine = (msg: ChatMessage) => markMine.value && !!msg.userId && msg.userId === backendStore.userId;

// ── Search (Krzysztof 2026-10-09, #79) ───────────────────────────────────
// No search box of its own: the magnifier in the top strip turns the message
// line into a search line. What is typed filters the loaded messages in
// place; Escape (or the magnifier again) puts chat back. Clicking a result
// goes to that message in the conversation. Older messages are brought in
// with the same "earlier messages" button chat always had.
const chatQuery = computed(() => (searchOpen.value ? parseChatQuery(searchText.value) : null));
const messageText = (m: ChatMessage) => m.parts.filter(p => p.type !== 'sender').map(p => p.text).join('');
const searchHits = computed<ChatMessage[]>(() => {
  const q = chatQuery.value;
  // a day that could not be read finds nothing, rather than everything
  if (!q || q.badDate) return [];
  return chatMessages.value.filter(m => m.type === 'message' && m.rank !== 'pin' && inSearchRange(m) && matchesChatQuery(q, m.name || '', messageText(m), m.dateTime.getTime()));
});
// Search reaches back fourteen days and no further (Ames 2026-10-10: "we
// don't need ALL history"). While a search is open, the earlier messages of
// those fourteen days are brought in by themselves, a page at a time, so the
// search covers the whole stretch without a button to keep pressing. A day
// asked for with on: or after: stops the loading as soon as it is reached.
const SEARCH_DAYS = 14;
const searchFloor = () => Date.now() - SEARCH_DAYS * 86_400_000;
const oldestLoaded = () => chatMessages.value.find(m => m.type !== 'time')?.dateTime.getTime() ?? Date.now();
/** Is there more of the searchable stretch still to bring in? */
const searchCanReachBack = computed(() => {
  void chatMessages.value.length;
  if (!chatQuery.value || !chatStore.hasMoreHistory) return false;
  const goal = Math.max(searchFloor(), chatQuery.value.fromTime ?? 0);
  return oldestLoaded() > goal;
});
let searchPages = 0;
/** Earlier messages could not be brought in (offline, say): search what is here. */
const searchStalled = ref(false);
watch(searchText, () => { searchPages = 0; searchStalled.value = false; });
watch([chatQuery, () => chatMessages.value.length, () => chatStore.loadingHistory], () => {
  if (!searchCanReachBack.value || chatStore.loadingHistory || searchStalled.value || searchPages >= 120) return;
  searchPages++;
  void Promise.resolve(chatStore.loadOlder()).then(n => { if (!n) searchStalled.value = true; }, () => { searchStalled.value = true; });
});
const searchingBack = computed(() => !!chatQuery.value && !searchStalled.value && (chatStore.loadingHistory || searchCanReachBack.value));
/** The search does not look at messages older than the fourteen days. */
const inSearchRange = (m: ChatMessage) => m.dateTime.getTime() >= searchFloor();
/** What the list draws: everything, or only the matches while searching. */
/** Announcements this player closed with their × (Ames 2026-10-23: "I want
 *  to be able to X to delete these and the Today in Pyr update"). Hidden in
 *  this browser for this player only: others still see them, and the
 *  notification stays in the bell. Kept to the latest 200. */
const HIDDEN_ANNOUNCE_KEY = 'nge-chat-hidden-announcements';
const hiddenAnnouncements = ref<Set<number>>((() => {
  try { return new Set<number>((JSON.parse(localStorage.getItem(HIDDEN_ANNOUNCE_KEY) || '[]') as unknown[]).map(Number).filter(Number.isFinite)); } catch { return new Set<number>(); }
})());
function hideAnnouncement(id: number | string | null | undefined) {
  const n = Number(id);
  if (!Number.isFinite(n)) return;
  const next = new Set(hiddenAnnouncements.value); next.add(n);
  hiddenAnnouncements.value = next;
  try { localStorage.setItem(HIDDEN_ANNOUNCE_KEY, JSON.stringify([...next].slice(-200))); } catch { /* private window */ }
}
/** A Hunt's notes in chat: only the newest card for each Hunt (coming, then on, then over), so an old
 *  "is coming" never sits beside "is on" (Ames 2026-10-26). */
const huntNoteOf = (m: ChatMessage) => (m.type === 'message' && m.notificationId ? huntNoteNow(rawAnnounceText(m)) : null);
const listedMessages = computed<ChatMessage[]>(() => {
  const all = (chatQuery.value ? searchHits.value : chatMessages.value)
    .filter(m => { const id = m.type === 'message' ? (m.notificationId ?? nurroNoteId(m)) : null; return !(id && hiddenAnnouncements.value.has(Number(id))); });
  const newest = new Map<string, number>();
  for (const m of all) { const n = huntNoteOf(m); if (n) newest.set(n.title, Math.max(newest.get(n.title) ?? -1, n.stage)); }
  if (!newest.size) return all;
  return all.filter(m => { const n = huntNoteOf(m); return !n || n.stage >= (newest.get(n.title) ?? 0); });
});
function openSearch() {
  searchOpen.value = true;
  if (collapsed.value) toggleCollapse();
  void nextTick(() => searchEl.value?.focus());
}
function closeSearch() {
  if (!searchOpen.value) return;
  searchOpen.value = false;
  searchText.value = '';
  void nextTick(() => { followNewest(); inputEl.value?.focus(); });
}
const toggleSearch = () => (searchOpen.value ? closeSearch() : openSearch());
function onSearchKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
}
/** A click on a result (not on a link or button inside it) opens the
 *  conversation at that message. */
function onMessageClick(msg: ChatMessage, e: MouseEvent) {
  if (!chatQuery.value || msg.id == null) return;
  if ((e.target as HTMLElement | null)?.closest('a, button, [role="button"]')) return;
  if (window.getSelection()?.toString()) return;
  const id = String(msg.id);
  closeSearch();
  void nextTick(() => setTimeout(() => goToMessage(id), 60));
}
const msgDateTime = (d: Date) => d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ── "New since you left" (Ames 2026-10-10) ───────────────────────────────
// A line across the chat where the messages you have not seen begin. The
// newest message you had on screen is remembered in this browser, per
// player, and only moves while chat is really in front of you (the tab
// showing, the chat not folded away). The line is set when you come back:
// on opening the game, and on returning to its tab. Sending a message
// clears it, since you are caught up by then.
const seenKey = () => `nge-chat-seen:${backendStore.userId || ''}`;
const readSeen = () => { try { return Number(localStorage.getItem(seenKey())) || 0; } catch { return 0; } };
const newMarker = ref(0);          // messages after this moment are new; 0 = no line
let seenLoadedFor = '';
function latestMessageTime(): number {
  const list = chatMessages.value;
  for (let i = list.length - 1; i >= 0; i--) if (list[i].type === 'message') return list[i].dateTime.getTime();
  return 0;
}
function noteSeen() {
  const uid = backendStore.userId;
  if (!uid) return;
  if (seenLoadedFor !== uid) { seenLoadedFor = uid; newMarker.value = readSeen(); }
  if (document.visibilityState !== 'visible' || collapsed.value) return;
  const t = latestMessageTime();
  if (t > readSeen()) { try { localStorage.setItem(seenKey(), String(t)); } catch { /* not remembered */ } }
}
function onVisibilityForSeen() {
  if (document.visibilityState !== 'visible') return;
  newMarker.value = readSeen();    // where you were when you left
  noteSeen();
}
const firstNewMsg = computed<ChatMessage | null>(() => {
  const mark = newMarker.value;
  if (!mark || chatQuery.value) return null;
  const me = backendStore.userId;
  return chatMessages.value.find(m => m.type === 'message' && m.rank !== 'pin' && m.dateTime.getTime() > mark && m.userId !== me) ?? null;
});

// ── The pinned message (Ames 2026-10-10) ─────────────────────────────────
// One line above the conversation while an admin has a message pinned.
// Clicking it goes to the message. Anyone can put it away for themselves;
// an admin can take it down for everyone, or pin a message from its row.
const PIN_HIDDEN_KEY = 'nge-chat-pin-hidden';
const hiddenPin = ref('');
try { hiddenPin.value = localStorage.getItem(PIN_HIDDEN_KEY) || ''; } catch { /* shown */ }
// A pin stays at the top until the player clicks its × (Ames 2026-11-21:
// "Player needs to hit X to hide it"). It no longer goes away on refresh.
const shownPin = computed(() => {
  const pin = chatStore.pinned;
  return pin && pin.rowId !== hiddenPin.value ? pin : null;
});
function hidePin() {
  const pin = chatStore.pinned;
  if (!pin) return;
  hiddenPin.value = pin.rowId;
  try { localStorage.setItem(PIN_HIDDEN_KEY, pin.rowId); } catch { /* until reload */ }
}
const isPinRow = (m: ChatMessage) => m.type === 'message' && m.rank === 'pin';
const pinRowSays = (m: ChatMessage) => (String(m.dataset || '') === 'pin:none' ? 'took the pinned message down' : 'pinned a message');
const isPinnedMsg = (m: ChatMessage) => m.id != null && chatStore.pinned?.messageId === String(m.id);
const pinBusy = ref(false);
/** The pinned message in full, in a box of its own (Ames 2026-11-20: "make
 *  this message like a popup that I can click vs the message that is cut off
 *  and when clicked scrolls way up in chat"). Go to it in the chat from there. */
const pinOpen = ref(false);
function onPinKey(e: KeyboardEvent) { if (e.key === 'Escape' && pinOpen.value) { e.stopPropagation(); pinOpen.value = false; } }
watch(pinOpen, o => { if (o) window.addEventListener('keydown', onPinKey, true); else window.removeEventListener('keydown', onPinKey, true); });
watch(shownPin, p => { if (!p) pinOpen.value = false; });
/** Who pinned it, as a name: "amy" reads "Amy". */
const pinFrom = computed(() => { const b = String(shownPin.value?.by || '').trim(); return b ? b[0].toUpperCase() + b.slice(1) : 'the team'; });
/** What players have sent since Sept 28 and what came of it (Ames
 *  2026-11-20: "add some stats like # of bug reports given since Sept 28 in
 *  categories, numbers fixed"). Counts only, from pyr_report_stats. */
type ReportStats = { bugs: number; bugs_fixed: number; ideas: number; ideas_built: number; other: number; other_done: number; help: number; help_answered: number };
const reportStats = ref<ReportStats | null>(null);
/** Updates shipped since Sept 28: the player changelog's entries, one per deploy players can notice. */
const shipped = ref<number | null>(null);
const STATS_SINCE = '2026-09-28T00:00:00Z';
watch(pinOpen, async o => {
  if (!o) return;
  if (!reportStats.value) {
    try {
      const { data, error } = await supabase.rpc('pyr_report_stats', { since: STATS_SINCE });
      if (!error && data) reportStats.value = data as ReportStats;
    } catch { /* the box shows without them */ }
  }
  if (shipped.value == null) {
    try {
      const res = await fetch(`/changelog.json?t=${Date.now()}`, { cache: 'no-store' });
      const j = await res.json();
      shipped.value = (Array.isArray(j?.entries) ? j.entries : []).filter((e: any) => String(e?.at || '') >= STATS_SINCE).length || null;
    } catch { /* left out */ }
  }
});
/** What players sent: one number each (Ames 2026-11-20: "Just give the # for each category"). */
const statRows = computed(() => {
  const s = reportStats.value;
  if (!s) return [];
  return [
    { name: 'Bug reports', n: s.bugs },
    { name: 'Ideas', n: s.ideas },
    { name: 'Help requests', n: s.help },
    { name: 'Other notes', n: s.other },
  ].filter(x => x.n > 0);
});
/** Every report together, above the kinds (Ames 2026-11-20). */
const totalReports = computed(() => statRows.value.reduce((a, x) => a + (Number(x.n) || 0), 0));
/** And what came of them: bugs fixed, features added, updates shipped. */
const builtRows = computed(() => {
  const s = reportStats.value;
  const out: { n: number; name: string }[] = [];
  if (s?.bugs_fixed) out.push({ n: s.bugs_fixed, name: 'bugs fixed' });
  if (s?.ideas_built) out.push({ n: s.ideas_built, name: 'new features added' });
  if (shipped.value) out.push({ n: shipped.value, name: 'updates shipped' });
  if (s?.help_answered) out.push({ n: s.help_answered, name: 'help requests answered' });
  return out;
});
const fmtN = (n: number) => Number(n || 0).toLocaleString('en-US');
/** The message without a leading "amy: ", which the chip already says. */
const pinBody = computed(() => {
  const t = plainChatText(shownPin.value?.text || '');
  const by = String(shownPin.value?.by || '').trim();
  const body = by && t.toLowerCase().startsWith(by.toLowerCase() + ':') ? t.slice(by.length + 1).trim() : t;
  return body ? body[0].toUpperCase() + body.slice(1) : body;
});
// How an admin pins: right click the React button on a message, then Pin.
// There is no pin button on the messages themselves.
const pinMenuFor = ref<string | null>(null);
const canPin = (m: ChatMessage) => backendStore.showAdminUi && m.id != null && m.rank !== 'bot' && m.rank !== 'pin' && !m.notificationId;
function openPinMenu(m: ChatMessage, e: MouseEvent) {
  if (!canPin(m)) return;            // everyone else keeps the browser's own menu
  e.preventDefault();
  e.stopPropagation();
  pickerFor.value = null;
  pinMenuFor.value = pinMenuFor.value === String(m.id) ? null : String(m.id);
}
async function pinFromMenu(m: ChatMessage) {
  pinMenuFor.value = null;
  await togglePin(m);
}
async function togglePin(m: ChatMessage | null) {
  if (pinBusy.value) return;
  pinBusy.value = true;
  try { await chatStore.pinMessage(m && !isPinnedMsg(m) && m.id != null ? String(m.id) : null); }
  finally { pinBusy.value = false; }
}

// ── Bold and underline (Krzysztof 2026-10-09, #83) ───────────────────────
// Typed as *bold* and _underline_ (see util/chat_text.ts); Ctrl+B and Ctrl+U
// put the marks round the selection, or take them off.
function markSelection(mark: '*' | '_') {
  const el = inputEl.value;
  if (!el) return;
  const r = toggleMark(messageInput.value, el.selectionStart ?? 0, el.selectionEnd ?? 0, mark);
  messageInput.value = r.text;
  void nextTick(() => { el.focus(); el.setSelectionRange(r.start, r.end); });
}

watch([() => chatMessages.value.length, collapsed, () => backendStore.userId], noteSeen, { immediate: true });
onMounted(() => { document.addEventListener('visibilitychange', onVisibilityForSeen); void chatStore.loadPin(); });
onUnmounted(() => document.removeEventListener('visibilitychange', onVisibilityForSeen));
watch(connected, on => { if (on) void chatStore.loadPin(); });

// Someone else's boo! in Halloween week brings a ghost to your screen too.
watch(() => chatMessages.value.length, () => {
  const m = chatMessages.value[chatMessages.value.length - 1];
  if (!m || m.type !== 'message' || m.rank === 'pin' || m.userId === backendStore.userId) return;
  if (Date.now() - m.dateTime.getTime() > 8000 || !inSeason()) return;
  if (isBoo(m.parts.filter(p => p.type !== 'sender').map(p => p.text).join(''))) booGhost();
});

// ── Chat tips (Ames 2026-10-28: "Do we have a way for players to see chat
// controls?") ─────────────────────────────────────────────────────────────
// One short card of what chat can do, opened by the ? in the top strip or by
// typing /help. Nothing is posted. (tipsOpen sits with searchOpen above.)
function openTips() {
  tipsOpen.value = true;
  if (collapsed.value) toggleCollapse();
}

// ── Send message ──
function send() {
  if (/^\/help\s*$/i.test(messageInput.value.trim())) {
    messageInput.value = '';
    emojiOpen.value = false;
    openTips();
    return;
  }
  // Admins: "/motd <text>" posts and pins a message of the day; "/motd off"
  // takes the pin down (Ames 2026-11-20). Anyone else's "/motd" goes out as typed.
  const motd = /^\/motd(?:\s+([\s\S]*))?$/i.exec(messageInput.value.trim());
  if (motd && backendStore.isAdmin) {
    const words = (motd[1] || '').trim();
    if (!words) return;                      // nothing to pin yet
    messageInput.value = '';
    emojiOpen.value = false;
    if (/^(off|none|clear)$/i.test(words)) void chatStore.pinMessage(null);
    else void chatStore.postMessageOfTheDay(words);
    return;
  }
  // New lines are kept, but never a wall of blank ones.
  let text = messageInput.value.trim().replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  // A view waiting on the message box goes out with the message.
  const view = pendingView.value;
  if ((!text && !view) || messageTooLong.value) return;
  if (view) text = [text || '📍 My view', view.link, view.shotUrl].filter(Boolean).join(' ');
  pendingView.value = null;
  chatStore.sendMessage(text, null, replyingTo.value?.id != null ? String(replyingTo.value.id) : null);
  newMarker.value = 0;             // caught up: no "new since you left" line
  if (isBoo(text)) booGhost();     // an easter egg: a ghost pops up and flies off (util/spooky.ts)
  replyingTo.value = null;
  messageInput.value = '';
  mentionQuery.value = null;
  emojiOpen.value = false;         // sent, so the emoji panel is done too (Nik, #305)
  inputEl.value?.focus();
}

// ── @ autocomplete (Ames 2026-09-28) ──
// Typing "@" offers people: online now first, then recent speakers, then any
// username that starts with what you typed. Mentions only ping someone when
// the handle is exact, so picking from the list keeps them reliable.
const mentionQuery = ref<string | null>(null);
const mentionIndex = ref(0);
const remoteHandles = ref<string[]>([]);
let handleSearchTimer: ReturnType<typeof setTimeout> | null = null;

function mentionToken(): { start: number; end: number; q: string } | null {
  const el = inputEl.value;
  const end = el?.selectionStart ?? messageInput.value.length;
  const m = messageInput.value.slice(0, end).match(/(?:^|\s)@([A-Za-z0-9._-]{0,30})$/);
  return m ? { start: end - m[1].length - 1, end, q: m[1] } : null;
}

function onInputChange() {
  const t = mentionToken();
  mentionQuery.value = t ? t.q : null;
  mentionIndex.value = 0;
  if (handleSearchTimer) clearTimeout(handleSearchTimer);
  if (t && t.q.length >= 1) {
    const q = t.q;
    handleSearchTimer = setTimeout(async () => {
      try {
        const { data } = await supabase.from('users').select('username')
          .ilike('username', `${q}%`).not('username', 'is', null).limit(8);
        if (mentionQuery.value === q) remoteHandles.value = (data || []).map((u: any) => u.username).filter(Boolean);
      } catch { /* suggestions are best effort */ }
    }, 180);
  } else {
    remoteHandles.value = [];
  }
}

const mentionOptions = computed(() => {
  if (mentionQuery.value === null) return [];
  const q = mentionQuery.value.toLowerCase();
  const me = (backendStore.username || '').toLowerCase();
  const seen = new Set<string>();
  const out: Array<{ handle: string; online: boolean; prefix: boolean }> = [];
  const add = (h: string | undefined, online: boolean) => {
    if (!h || /\s/.test(h)) return;
    const k = h.toLowerCase();
    if (seen.has(k) || k === me || (q && !k.includes(q))) return;
    seen.add(k);
    out.push({ handle: h, online, prefix: k.startsWith(q) });
  };
  for (const p of Object.values(chatStore.online)) add(p.name, true);
  for (let i = chatMessages.value.length - 1; i >= 0; i--) {
    const m = chatMessages.value[i];
    if (m.type === 'message' && !m.notificationId && m.rank !== 'bot') add(m.name, false);
  }
  for (const h of remoteHandles.value) add(h, false);
  return out
    .sort((a, b) => Number(b.prefix) - Number(a.prefix) || Number(b.online) - Number(a.online))
    .slice(0, 6);
});

function pickMention(handle: string) {
  const t = mentionToken();
  if (!t) return;
  const v = messageInput.value;
  messageInput.value = v.slice(0, t.start) + '@' + handle + ' ' + v.slice(t.end);
  mentionQuery.value = null;
  const caret = t.start + handle.length + 2;
  nextTick(() => { inputEl.value?.focus(); inputEl.value?.setSelectionRange(caret, caret); });
}

function onInputKeydown(e: KeyboardEvent) {
  const opts = mentionOptions.value;
  if (opts.length) {
    if (e.key === 'ArrowDown') { mentionIndex.value = (mentionIndex.value + 1) % opts.length; e.preventDefault(); return; }
    if (e.key === 'ArrowUp') { mentionIndex.value = (mentionIndex.value - 1 + opts.length) % opts.length; e.preventDefault(); return; }
    if (e.key === 'Escape') { mentionQuery.value = null; e.preventDefault(); return; }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      pickMention(opts[Math.min(mentionIndex.value, opts.length - 1)].handle);
      e.preventDefault();
      return;
    }
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'b' || e.key === 'B' || e.key === 'u' || e.key === 'U')) {
    e.preventDefault();
    markSelection(e.key.toLowerCase() === 'b' ? '*' : '_');
    return;
  }
  if (e.key === 'Escape' && tipsOpen.value) { tipsOpen.value = false; e.preventDefault(); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    send();
  } else if (e.key === 'Enter' && !e.shiftKey) {
    // Ctrl, Alt or Cmd with Enter does nothing, so a slip never sends.
    e.preventDefault();
  }
  // Shift+Enter falls through: the box adds a new line (Ames 2026-10-06).
}

// ── Sending from a phone (Ames 2026-10-07: "no way to send a message from my
// phone, enter now goes to a new line") ───────────────────────────────────
// A phone's Return key does not always arrive as an Enter key press, so since
// the box became a multi line one it only added a line there, and there was no
// other way to send. On a touch screen a line break from the keyboard sends
// instead. No Send button: Enter sends, on every device (Ames).
const touchScreen = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
function onBeforeInput(e: Event) {
  const type = (e as InputEvent).inputType;
  if (!touchScreen || (type !== 'insertLineBreak' && type !== 'insertParagraph')) return;
  e.preventDefault();
  if (mentionOptions.value.length) { pickMention(mentionOptions.value[Math.min(mentionIndex.value, mentionOptions.value.length - 1)].handle); return; }
  send();
}

// ── Share my view (Ames 2026-09-28) ──
// Makes a short link to exactly what you're looking at, optionally with a
// screenshot, and holds it on the message box as a "My view" chip. It goes
// out with the next message, so a few words can be typed first (Ames,
// 2026-10-11: it used to post at once). The x on the chip drops it.
const pendingView = ref<{ link: string; shotUrl: string | null } | null>(null);
const shareMenuOpen = ref(false);
const sharing = ref(false);
const shareError = ref('');
const showShareShot = ref(false);

async function postView(shotUrl: string | null) {
  if (messageTooLong.value) { shareError.value = `Messages can be up to ${CHAT_MAX_CHARS} characters. Shorten it and share again.`; return; }
  sharing.value = true;
  shareError.value = '';
  try {
    const link = await mintShortStateLink();
    if (!link) { shareError.value = 'Could not make a link to your view. Try again in a moment.'; return; }
    pendingView.value = { link, shotUrl };
  } finally {
    sharing.value = false;
    nextTick(() => inputEl.value?.focus());
  }
}
function shareView(withShot: boolean) {
  shareMenuOpen.value = false;
  if (withShot) showShareShot.value = true;
  else void postView(null);
}
function onShareShotAttached(payload: { url: string }) {
  showShareShot.value = false;
  void postView(payload.url);
}

// Links in messages all open in a new tab (Ames 2026-09-30); a shared view
// shows as an "Open view" chip, and our own screenshots
// show as thumbnails instead of long storage URLs.
const OWN_STORAGE = 'https://javthknksdcrlhiaaptj.supabase.co/storage/v1/object/public/';
function isViewLink(u: string): boolean {
  try { const x = new URL(u); return x.origin === window.location.origin && x.hash.startsWith('#!'); } catch { return false; }
}
function isShotLink(u: string): boolean {
  return u.startsWith(OWN_STORAGE) && /\.(png|jpe?g|webp)$/i.test(u);
}

// ── Join a help request from chat (Mentor mode) ──
// A help request says itself in chat. A player with production access can
// press Join on it: the asker gets the offer and accepts or declines.
const joinOffered = ref(new Set<string>());
const joinNote = ref('');
// A help request is said in chat by the game, about the player: "New help
// request from annkri", not a line that reads as if she typed it (Ames
// 2026-10-13: "I don't like chat posting on behalf of ppl"). The message is
// still kept under her name, so it is found by how it starts, and that
// start is left out of the words shown after the notice.
const HELP_STARTS: [string, string][] = [
  [HELP_CHAT_PREFIX, 'New help request from'], [OLD_HELP_CHAT_PREFIX, 'New help request from'], [LIVE_CHAT_PREFIX, 'Live help wanted by'],
];
function helpStart(msg: any): [string, string] | null {
  if (msg?.type !== 'message' || msg.rank === 'bot') return null;
  const first = (msg.parts || []).find((p: any) => p.type !== 'sender');
  const text = typeof first?.text === 'string' ? first.text.trimStart() : '';
  return HELP_STARTS.find(([start]) => text.startsWith(start)) ?? null;
}
/** "New help request from" (or the live wording), or '' for an ordinary message. */
const helpLead = (msg: any) => helpStart(msg)?.[1] ?? '';
/** A part's words, without the start that marks a help request. */
function partText(msg: any, part: any): string {
  const start = helpStart(msg);
  if (!start) return part.text;
  const first = (msg.parts || []).find((p: any) => p.type !== 'sender');
  if (part !== first) return part.text;
  return String(part.text).trimStart().slice(start[0].length).replace(/^\s+/, ' ');
}
function isHelpAsk(msg: any): boolean {
  if (msg?.type !== 'message' || !msg.userId || msg.userId === backendStore.userId) return false;
  if (teamAccess() === false) return false;
  const first = (msg.parts || []).find((p: any) => p.type !== 'sender');
  return !!first && typeof first.text === 'string' && first.text.trimStart().startsWith(LIVE_CHAT_PREFIX);
}
const joinKey = (msg: any) => String(msg.id ?? msg.userId + ':' + msg.dateTime);
async function joinHelp(msg: any) {
  // The asker leads, so the helper has to be on the asker's dataset first.
  if (msg.dataset && canonicalDataset(msg.dataset) !== canonicalDataset(currentDatasetTag())) {
    joinNote.value = `Switch to ${datasetDisplayName(msg.dataset) || msg.dataset} first, then press Join.`;
    setTimeout(() => { joinNote.value = ''; }, 6000);
    return;
  }
  if (await teamInvite({ id: msg.userId, name: msg.name || 'Player' }, 'mentor')) {
    joinOffered.value = new Set(joinOffered.value).add(joinKey(msg));
  }
}

// ── Reactions (Ames 2026-09-28) ──
const pickerFor = ref<string | null>(null);
/** The longer list behind the picker's "+" is open. */
const pickerMore = ref(false);
/** Where the list goes: above the "+" when there is room, else below it,
 *  and never off the side of the window. */
const morePlace = ref<Record<string, string>>({});
const MORE_W = 236, MORE_H = 152;
function toggleMore(e: MouseEvent) {
  pickerMore.value = !pickerMore.value;
  if (!pickerMore.value) return;
  const at = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const left = Math.max(6, Math.min(window.innerWidth - MORE_W - 6, at.right - MORE_W));
  const above = at.top - MORE_H - 8;
  const top = above >= 6 ? above : Math.min(window.innerHeight - MORE_H - 6, at.bottom + 8);
  morePlace.value = { left: `${Math.round(left)}px`, top: `${Math.round(Math.max(6, top))}px` };
  // A press anywhere else puts it away, the 3D view included (which keeps
  // its clicks to itself, so the chat's own click handler never hears them).
  const away = (ev: PointerEvent) => {
    const t = ev.target as HTMLElement;
    if (t.closest?.('.nge-chat-react-more') || t.closest?.('.nge-chat-react-add')) return;
    document.removeEventListener('pointerdown', away, true);
    pickerMore.value = false;
    pickerFor.value = null;
  };
  document.addEventListener('pointerdown', away, true);
}
function togglePicker(id: string, e?: MouseEvent) {
  pickerMore.value = false;
  pinMenuFor.value = null;
  pickerFor.value = pickerFor.value === id ? null : id;
  if (e && pickerFor.value) {
    placeInlinePicker(e);
    // Measured once drawn: the row grew (the Pyr gem), so a fixed width put
    // it past the edge of a narrow chat.
    const btn = e.currentTarget as HTMLElement;
    void nextTick(() => {
      const el = document.querySelector('.nge-chat-react-picker--placed') as HTMLElement | null;
      if (el) placeInlinePickerAt(btn, el.offsetWidth, el.offsetHeight);
    });
  }
}
/** On an announcement the row of emoji opened to the left of the button and
 *  ran off the chat's left edge, so the first ones could not be picked
 *  (Nseraf, report 211). It now sits on the page, above the button (below
 *  when there is no room), kept inside the window. */
const inlinePickerPlace = ref<Record<string, string>>({});
const PICK_W = 196, PICK_H = 32;
function placeInlinePicker(e: MouseEvent) {
  placeInlinePickerAt(e.currentTarget as HTMLElement, PICK_W, PICK_H);
}
function placeInlinePickerAt(btn: HTMLElement, PICK_W: number, PICK_H: number) {
  const at = btn.getBoundingClientRect();
  // Kept inside the chat itself, so on a narrow chat the first emoji are not
  // past its left edge (Nseraf, 2026-10-23); every message, not only
  // announcements.
  const box = btn.closest('.nge-chat-float')?.getBoundingClientRect();
  const lo = Math.max(6, (box?.left ?? 0) + 4);
  const hi = Math.min(window.innerWidth - 6, (box?.right ?? window.innerWidth) - 4) - PICK_W;
  // A chat narrower than the row: keep it on the screen instead.
  const left = hi >= lo ? Math.max(lo, Math.min(hi, at.right - PICK_W))
    : Math.max(6, Math.min(window.innerWidth - PICK_W - 6, lo));
  const above = at.top - PICK_H - 6;
  const top = above >= 6 ? above : Math.min(window.innerHeight - PICK_H - 6, at.bottom + 6);
  inlinePickerPlace.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
}
function react(id: string, emoji: string) {
  pickerFor.value = null;
  void chatStore.toggleReaction(id, emoji);
}
// ── Achievement lines (Ames 2026-10-08) ─────────────────────────────────────
// "Nseraf earned Altimeter": a quiet line the server writes when a player
// earns an achievement. Clicking it opens that player's Trophy Case on the
// achievement, so it can be shown off. Only a row with the server's own rank
// is drawn this way; a typed message can not pose as one.
let specialAsked = false;
interface ChatAchievement { track: string; name: string; art: string; why: string; slug?: string; specialId?: number; }
function achievementOf(msg: ChatMessage): ChatAchievement | null {
  if (msg.type !== 'message' || msg.rank !== 'achievement') return null;
  const m = /^achievement:(building|exploration|loyalty|quests|special):(\d+)$/.exec(String(msg.dataset || ''));
  if (!m) return null;
  if (m[1] === 'special') {
    // A special award (given by an admin, or by a tutorial).
    // The list of awards is small and public; fetch it the first time one is needed.
    if (!backendStore.specialBadges.length && !specialAsked) { specialAsked = true; void backendStore.loadSpecialBadges(); }
    const b: any = backendStore.specialBadges.find((x: any) => Number(x.id) === Number(m[2]));
    const name = b?.name || (msg.parts.map(p => p.text || '').join('').match(/earned the (.+) award/)?.[1] ?? 'a special award');
    return { track: 'special', name, art: b?.thumbnail_url || b?.image_url || '', why: 'special award', specialId: Number(m[2]) };
  }
  // An 'earned' line from before the 2026-11 redesign names an old ladder id (1 to 200): it keeps its art.
  const d = BADGE_DEFINITIONS.find(x => x.track === m[1] && x.id === Number(m[2]))
    ?? LEGACY_BADGES.find(x => x.track === m[1] && x.id === Number(m[2]));
  if (!d) return null;
  const unit = d.track === 'building' ? (d.threshold === 1 ? 'edit' : 'edits') : d.track === 'loyalty' ? 'days of science' : d.track === 'quests' ? (d.threshold === 1 ? 'Quest' : 'Quests') : (d.threshold === 1 ? 'cell' : 'cells');
  return { track: d.track, name: d.name, art: BADGE_IMAGE_MAP[d.imageKey] || '', why: `${d.threshold.toLocaleString()} ${unit}`, slug: d.slug };
}
/** A run by one player is one line: an achievement line is hidden when the
 *  next thing in chat is a newer achievement line from the same player. */
const foldedAchievements = computed(() => {
  const hidden = new Set<ChatMessage>();
  const list = chatMessages.value.filter(m => m.type !== 'time');
  for (let i = 0; i < list.length - 1; i++) {
    // Only within one track: a special award is never folded away, and never
    // folds an Editor or Cell Completions line.
    const a = achievementOf(list[i]), b = achievementOf(list[i + 1]);
    if (a && b && a.track === b.track && a.track !== 'special' && list[i].name === list[i + 1].name) hidden.add(list[i]);
  }
  return hidden;
});
/** A grant's line (functions/access-request.js): only the server's own rank is drawn this way. */
const ACCESS_LINE_ART = 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/access/access-granted.png';
const isAccessLine = (msg: ChatMessage) => msg.type === 'message' && msg.rank === 'achievement' && /^(access|unlocked):[a-z0-9_]+$/.test(String(msg.dataset || ''));
// The Datasets Unlocked ceremony's roll call (Ames 2026-11-19): each line
// carries that dataset's emblem. Its own key, so it never dates a grant.
const UNLOCKED_ART: Record<string, string> = { stroeh_mouse_retina: retinaEmblemArt, pni_mec: mecEmblemArt, flywire_fafb_production: flywireEmblemArt, banc: bancEmblemArt, zheng_ca3: ca3EmblemArt };
const accessLineArt = (msg: ChatMessage) => { const m = /^unlocked:([a-z0-9_]+)$/.exec(String(msg.dataset || '')); return (m && UNLOCKED_ART[m[1]]) || ACCESS_LINE_ART; };
const achTrack = (msg: ChatMessage) => achievementOf(msg)?.track || '';
const achArt = (msg: ChatMessage) => achievementOf(msg)?.art || '';
const achWhy = (msg: ChatMessage) => achievementOf(msg)?.why || '';
function openAchievement(msg: ChatMessage) {
  const def = achievementOf(msg);
  if (!def || !msg.userId) return;
  document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { userId: msg.userId, tab: 'trophyCase' } }));
  // once the profile is up, bring that achievement to the front
  setTimeout(() => document.dispatchEvent(new CustomEvent('nge:profile-show-achievement', { detail: { slug: def.slug, specialId: def.specialId } })), 350);
}

// A dataset line (the Datasets Unlocked ceremony, or a grant) opens that
// player's profile on its Datasets Unlocked row (Ames 2026-11-20: "the
// achievements aren't clickable").
function openUnlocked(msg: ChatMessage) {
  if (!msg.userId) return;
  document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { userId: msg.userId } }));
  setTimeout(() => document.dispatchEvent(new CustomEvent('nge:profile-show-unlocked')), 350);
}

function reactionsOf(msg: ChatMessage) {
  return msg.id != null ? chatStore.reactions[String(msg.id)] || {} : {};
}
function reactedByMe(list: Array<{ userId: string }>) {
  return list.some(r => r.userId === backendStore.userId);
}
function closePopovers(e: MouseEvent) {
  const t = e.target as HTMLElement;
  if (!t.closest?.('.nge-chat-react-add') && !t.closest?.('.nge-chat-react-more')) { pickerFor.value = null; pinMenuFor.value = null; }
  if (!t.closest?.('.nge-chat-share')) shareMenuOpen.value = false;
  if (!t.closest?.('.nge-chat-emoji')) emojiOpen.value = false;
}

// ── Emoji for writing messages (Amy 2026-09-30), not just reactions ──
const CHAT_EMOJI = [
  // 💀 and 😭 asked for by synapse123 (report 647, 2026-11-27).
  '👋', '😊', '😉', '😂', '😭', '💀', '😅', '🥳', '😍', '😎', '🤔', '😮', '😢', '🙏',
  '👍', '👏', '🙌', '💪', '👀', '✨', '🔥', '💯', '🎉', '❤️',
  '🧠', '🔬', '🧬', '⚡', '👁️', '🐭', '🪰', '🐟', '🦉', '🐙',
  '🚀', '🌟', '🎯', '✅', '❌', '⚠️', '☕', '🍕', '🌈', '😴',
];
const emojiOpen = ref(false);
/** The emoji panel opened leftwards from its button, so in a narrow chat
 *  at the left of the screen its first columns were off the screen (Nik,
 *  2026-10-27). It is placed on the page now, above the button, measured and
 *  kept inside the window. */
const emojiPlace = ref<Record<string, string>>({});
function toggleEmoji(e: MouseEvent) {
  emojiOpen.value = !emojiOpen.value;
  if (!emojiOpen.value) return;
  const at = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const place = (w: number, h: number) => {
    const left = Math.max(6, Math.min(window.innerWidth - w - 6, at.right - w));
    const above = at.top - h - 4;
    const top = above >= 6 ? above : Math.min(window.innerHeight - h - 6, at.bottom + 4);
    emojiPlace.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
  };
  place(266, 140);
  void nextTick(() => {
    const el = document.querySelector('.nge-chat-emoji-grid') as HTMLElement | null;
    if (el) place(el.offsetWidth, el.offsetHeight);
  });
}
function insertEmoji(emo: string) {
  const el = inputEl.value;
  const v = messageInput.value;
  const at = el && el.selectionStart != null ? el.selectionStart : v.length;
  const end = el && el.selectionEnd != null ? el.selectionEnd : at;
  messageInput.value = v.slice(0, at) + emo + v.slice(end);
  void nextTick(() => {
    const pos = at + emo.length;
    inputEl.value?.focus();
    inputEl.value?.setSelectionRange(pos, pos);
  });
}
document.addEventListener('mousedown', closePopovers);

/**
 * Is this @mention aimed at the current user?
 *
 * Matched loosely because display names vary ("Amy S.", "Amy Sterling") and the
 * mention token only captures up to two words. Compares against both the full
 * display name and its first word, case-insensitively, ignoring trailing dots.
 */
function isSelfMention(token: string): boolean {
  return isSelfMentionToken(token, backendStore.username, backendStore.userName);
}

/** An announcement's line, without the 📢 older ones carry in their text.
 *  The card draws its own: the picture, or 📢 when there is none (Ames
 *  2026-10-24). */
function rawAnnounceText(msg: ChatMessage): string {
  return msg.parts.filter(p => p.type !== 'sender').map(p => p.text).join('').replace(/^\s*📢\s*/u, '');
}
function announceText(msg: ChatMessage): string {
  const text = rawAnnounceText(msg);
  // A Hunt's note says where the Hunt is now: not "is coming" once it runs (Ames 2026-10-26).
  return huntNoteNow(text)?.text ?? text;
}
/** Open the notification an announcement message refers to. */
/** The 🗑 on chat messages is hidden for now (Ames 2026-09-28). Deleting still
 *  works server side; flip this to bring the button back. */
const SHOW_CHAT_DELETE = false;

/** "/me claps hands" (Ames 2026-10-27): shown as a quiet grey line,
 *  "Nseraf claps hands", like the other asides. Stored as the plain message,
 *  so nothing else changes; null when the message is not one. */
function meAction(msg: ChatMessage): string | null {
  if (msg.type !== 'message' || msg.notificationId) return null;
  const text = msg.parts.filter(p => p.type !== 'sender').map(p => p.text).join('');
  const m = /^\/me\s+(\S[\s\S]*)$/i.exec(text.trim());
  return m ? plainChatText(m[1]).replace(/\s+/g, ' ').trim() : null;
}

/** Admin moderation: delete a message for everyone (the gateway enforces admin). */
async function deleteChatMessage(msg: ChatMessage) {
  if (msg.id == null) return;
  const preview = msg.parts.filter(p => p.type !== 'sender').map(p => p.text).join('').slice(0, 80);
  const mine = msg.userId && msg.userId === backendStore.userId;
  if (!window.confirm(`${mine ? 'Delete your message' : `Delete this message from ${msg.name}`} for everyone?\n\n"${preview}"`)) return;
  const ok = await chatStore.deleteMessage(msg.id);
  if (!ok) window.alert('Could not delete that message. Please try again.');
}

/** The picture of the notification an announcement refers to (a blog post's
 *  feature image, say), small, beside its line in chat (Ames 2026-10-11).
 *  Empty when the notification has none or is not in this player's list. */
function announcePicture(id: number): string {
  const n = backendStore.notifications.find(x => x.id === id);
  return n?.thumbnail_url || n?.image_url || '';
}
function openAnnouncement(id: number) {
  document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: { id } }));
}

/** Nurro's line about a notification, Today in Pyr most of all (Ames
 *  2026-11-08): it stays Nurro's message in chat, with an Open button that
 *  opens the report. The id of that notification, or null for any other
 *  message. Today in Pyr shows as Nurro's whoever's game posted it. Older
 *  lines from the server carry no id, only "<title>. Check your
 *  notifications for details!": they find theirs by its title. */
const NOTE_TAIL = /\.\s*Check your notifications for details!\s*$/i;
function nurroNoteId(msg: ChatMessage): number | null {
  if (msg.type !== 'message') return null;
  const fromNurro = msg.rank === 'bot' && msg.name === 'Nurro';
  const text = rawAnnounceText(msg).trim();
  if (msg.notificationId) return fromNurro || /^Today in Pyr\b/.test(text) ? Number(msg.notificationId) : null;
  if (!fromNurro || !NOTE_TAIL.test(text)) return null;
  const title = text.replace(NOTE_TAIL, '');
  return backendStore.notifications.find(n => n.title === title)?.id ?? null;
}
/** Nurro's lines that open a part of the game (Ames 2026-12-02, after the Race
 *  the Lab Awards: "special chat lines: 1 jumps to the Race the Lab page / the
 *  second jumps to science fair"). The line ends with its button's words, so
 *  a game that has not reloaded still reads it. */
const NURRO_GO: { tail: string; label: string; event: string }[] = [
  { tail: '➜ Race the Lab', label: 'Race the Lab →', event: 'nge:open-race-the-lab' },
  { tail: '➜ Visit the Science Fair', label: 'Visit the Science Fair →', event: 'nge:open-science-fair' },
];
function nurroGo(msg: ChatMessage): { text: string; label: string; event: string } | null {
  if (msg.type !== 'message' || msg.rank !== 'bot' || msg.name !== 'Nurro' || msg.notificationId) return null;
  const text = msg.parts.filter(p => p.type !== 'sender').map(p => p.text).join('').trim();
  for (const g of NURRO_GO) if (text.endsWith(g.tail)) return { text: text.slice(0, -g.tail.length).trim(), label: g.label, event: g.event };
  return null;
}
function goNurro(event: string) { document.dispatchEvent(new Event(event)); }
/** The words of Nurro's line: the notification's title. */
function nurroNoteText(msg: ChatMessage): string {
  return rawAnnounceText(msg).trim().replace(NOTE_TAIL, '');
}

/** Active segmentation layer name, for comparing against a message's dataset. */
function activeDatasetName(): string | null {
  try {
    const viewer: any = (window as any)['viewer'];
    for (const l of viewer?.layerManager?.managedLayers || []) {
      const cn = l?.layer?.constructor?.name || '';
      if (cn.includes('Segmentation') || l?.layer?.type === 'segmentation') return l.name || null;
    }
  } catch { /* viewer not ready */ }
  return null;
}

/** Short label for the dataset chip — matches the Dataset selector's naming
 *  rather than leaking the raw layer name (e.g. "Pinky", not "pinky_nf_v2"). */
function datasetLabel(ds: string | null | undefined): string {
  if (!ds) return 'unknown dataset';
  return datasetDisplayName(ds) || ds;
}

/**
 * Guarded click on a shared #SegID.
 *
 * Root IDs only exist within one segmentation, so jumping to a stroeh id while
 * the reader has pinky open lands on a different cell — or nothing — and looks
 * authoritative either way. Only jump when we know the datasets agree; if they
 * don't (or the message predates dataset stamping) ask first.
 */
/** A cell ID in chat is a link (Krzysztof #153): Ctrl, Cmd, Shift or the
 *  middle button leave it to the browser, which opens it in a new tab or
 *  window; a plain click jumps here, as before. */
function onSegLinkClick(e: MouseEvent, segRef: string, msgDataset: string | null | undefined) {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  onSegClick(segRef, msgDataset);
}

function onSegClick(segRef: string, msgDataset: string | null | undefined) {
  const active = activeDatasetName();
  const sameDataset = msgDataset && active &&
    (msgDataset === active || canonicalDataset(msgDataset) === canonicalDataset(active));
  if (sameDataset || (!msgDataset && !active)) {
    loadSegment(segRef);
    return;
  }
  pendingSegJump.value = {
    segRef,
    dataset: msgDataset,
    from: msgDataset ? datasetLabel(msgDataset) : null,
    to: active ? datasetLabel(active) : 'your current view',
  };
}

/**
 * User confirmed jumping to a segment shared from another dataset. Switch to
 * that dataset FIRST, then load the segment — a root ID only means anything in
 * its own segmentation, so adding it to the current dataset's layer lands on
 * the wrong cell or nothing. (This is the regression: confirm used to call
 * loadSegment directly without switching, so cross-dataset jumps silently
 * failed to load.)
 */
async function confirmSegJump() {
  const p = pendingSegJump.value;
  pendingSegJump.value = null;
  if (!p) return;
  const target = p.dataset
    ? DATASETS.find(d => canonicalDataset(segLayerName(d)) === canonicalDataset(p.dataset))
    : undefined;
  const active = activeDatasetName();
  const needSwitch = !!target && (!active || canonicalDataset(p.dataset) !== canonicalDataset(active));
  if (needSwitch) {
    // Another dataset opens in a new tab, so the work here stays (report 673).
    if (openInNewTab(cellLinkHref(p.segRef, p.dataset))) return;
    const ok = await switchToDataset(target!, {forJump: true});
    if (ok) {
      // Let the new layers mount before moving the camera to the segment.
      setTimeout(() => loadSegment(p.segRef), 800);
      return;
    }
  }
  loadSegment(p.segRef);
}

// ── Load segment from #SegID click ──
function loadSegment(segRef: string) {
  const segId = segRef.replace('#', '');
  try {
    const viewer = (window as any)['viewer'];
    if (!viewer) return;
    // Find segmentation layer and add segment
    const segLayer = viewer.layerManager?.managedLayers?.find((x: any) => {
      const layer = x.layer;
      if (!layer) return false;
      const cn = layer.constructor?.name || '';
      return cn.includes('Segmentation') || layer.type === 'segmentation' || x.initialSpecification?.type === 'segmentation';
    });
    if (segLayer?.layer) {
      const groupState = segLayer.layer.displayState?.segmentationGroupState?.value;
      const { Uint64 } = require('neuroglancer/util/uint64');
      const seg = Uint64.parseString(segId);
      if (groupState?.visibleSegments) {
        if (!groupState.visibleSegments.has(seg)) {
          groupState.visibleSegments.add(seg);
        }
      }
      // Adding the segment only makes it visible — it does NOT move the camera,
      // so sharing an ID in chat used to load the cell somewhere off-screen and
      // look like nothing happened. Actually jump to it. `moveToSegment` is the
      // same path the segment-list jump button uses, and move_to_segment_patch
      // extends it to work on graphene MeshLayer datasets too. The mesh may not
      // be loaded yet, so retry briefly before giving up.
      const jump = (attempt = 0) => {
        try {
          segLayer.layer.moveToSegment(seg);
        } catch {
          if (attempt < 10) setTimeout(() => jump(attempt + 1), 300);
        }
      };
      jump();
    }
  } catch (e) {
    console.warn('[chat] loadSegment error:', e);
  }
}

/** Copy a shared segment ID to the clipboard (the chip is also selectable). */
async function copySegId(segRef: string, ev: Event) {
  ev.stopPropagation();
  const segId = segRef.replace('#', '');
  try {
    await navigator.clipboard.writeText(segId);
    copiedSegId.value = segId;
    setTimeout(() => { if (copiedSegId.value === segId) copiedSegId.value = null; }, 1200);
  } catch { /* clipboard blocked — the chip text is still selectable */ }
}

// ── Open user profile from chat name click ──
async function openUserProfile(displayName: string) {
  // Selecting text across a name (to copy it) is not a click on the name.
  if (String(window.getSelection() || '').length) return;
  if (/^nurro$/i.test(displayName.trim())) { openNurroProfile(); return; }
  try {
    const name = displayName.trim().replace(/^@/, '');
    const results = await backendStore.searchUsers(name);
    const lower = name.toLowerCase();
    const match = results.find((u: any) => u.display_name === name || u.username === name)
      || results.find((u: any) => (u.display_name || '').toLowerCase() === lower || (u.username || '').toLowerCase() === lower)
      || results[0];
    if (match) {
      document.dispatchEvent(new CustomEvent('nge:open-profile', { detail: { userId: match.id } }));
    } else {
      console.warn('[chat] no profile found for', name);
    }
  } catch (e) {
    console.warn('[chat] openUserProfile error:', e);
  }
}

// ── Scroll handling (inverted scroll) ──
function handleScroll() {
  const el = scrollContainer.value;
  if (!el) return;
  // column-reverse: scrollTop is 0 at the newest message and grows negative
  // as you scroll up (the old "> 60" test never fired in Chrome).
  const up = Math.abs(el.scrollTop);
  isScrolledUp.value = up > 60;
  if (!isScrolledUp.value) {
    chatStore.markRead();
  }
  // One page per trip to the top. A trackpad's momentum kept hitting each new
  // top and chained page after page, faster than anyone could read (annkri
  // 2026-10-14). After a page loads, the next waits until the scrolling has
  // stopped and the reader heads up again.
  const movingUp = up > lastScrollUp;
  lastScrollUp = up;
  markScrolling();
  // Near the top: fetch the previous page. The view is anchored to the
  // bottom, so older messages appear above without moving what you read.
  if (autoLoadArmed && movingUp && el.scrollHeight - el.clientHeight - up < 40
      && !chatStore.loadingHistory && chatStore.hasMoreHistory) {
    autoLoadArmed = false;
    void chatStore.loadOlder();
  }
}
let autoLoadArmed = true;
let lastScrollUp = 0;
let scrollQuietTimer: ReturnType<typeof setTimeout> | null = null;
// Pinned at the top the list cannot move, so momentum sends wheel events and
// no scroll events; both count as still scrolling.
function markScrolling() {
  if (scrollQuietTimer) clearTimeout(scrollQuietTimer);
  scrollQuietTimer = setTimeout(() => { autoLoadArmed = true; }, 250);
}

function scrollToBottom() {
  const el = scrollContainer.value;
  if (el) el.scrollTop = 0;
  isScrolledUp.value = false;
  chatStore.markRead();
}

function toggleCollapse() {
  collapsed.value = !collapsed.value;
  if (!collapsed.value) {
    chatStore.markRead();
    nextTick(() => inputEl.value?.focus());
  }
}

// ── The Datasets Unlocked ceremony's last line (Ames 2026-11-19: "have Nurro
// fly out from the chat box and then up off the right hand side of the
// page"). Once, when that line arrives live; not from an old history load.
const CEREMONY_END = 'Congratulations to everyone! Thank you for all you have contributed to science.';
let nurroFlew = false;
function nurroFlyAway() {
  if (nurroFlew) return;
  nurroFlew = true;
  void flyNurroFrom(panelEl.value?.getBoundingClientRect() || null);
}
// Datasets Unlocked day (Ames 2026-11-20: "can he periodically fly across
// the screen like once an hour today?"): on Nov 20, US Eastern, Nurro flies
// across the top two thirds of the page once an hour, on the hour, and once soon after Pyr opens
// if this browser has not seen him in the last hour. Only while the tab is in
// front. Nothing runs on any other day.
const FLY_DAY = '2026-11-20';
const FLY_SEEN_KEY = 'nge-nurro-flyby-at';
const etDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
function hourlyFly() {
  if (etDay() !== FLY_DAY || document.hidden) return;
  try { localStorage.setItem(FLY_SEEN_KEY, String(Date.now())); } catch { /* private window */ }
  void flyNurroAcross();
}
let flyTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleHourlyFly() {
  if (etDay() > FLY_DAY) return;
  const now = new Date();
  const next = new Date(now); next.setMinutes(60, 0, 0);
  flyTimer = setTimeout(() => { hourlyFly(); scheduleHourlyFly(); }, next.getTime() - now.getTime() + 500);
}
onMounted(() => {
  if (etDay() > FLY_DAY) return;
  scheduleHourlyFly();
  let seen = 0;
  try { seen = Number(localStorage.getItem(FLY_SEEN_KEY)) || 0; } catch { /* private window */ }
  if (Date.now() - seen > 60 * 60 * 1000) setTimeout(hourlyFly, 8000);
});
onUnmounted(() => { if (flyTimer) clearTimeout(flyTimer); });
// The ceremony's last line: by the newest message, not the count, which stays
// put once chat holds as many lines as it keeps.
watch(() => chatMessages.value[chatMessages.value.length - 1], () => {
  if (nurroFlew) return;
  for (const m of chatMessages.value.slice(-5)) {
    const text = m.parts.map(p => p.text || '').join('');
    if (m.name === 'Nurro' && text.startsWith(CEREMONY_END) && Date.now() - m.dateTime.getTime() < 3 * 60 * 1000) { nurroFlyAway(); return; }
  }
});
</script>

<template>
  <Teleport to="body">
    <div
      ref="panelEl"
      class="nge-chat-float"
      :class="{ 'nge-chat-float--collapsed': collapsed, 'nge-chat-float--dragging': isDragging, 'nge-chat-float--mentioned': mentionFlash, 'nge-chat-float--mention-waiting': mentionFlash && mentionWaiting, 'nge-chat-float--quiet': isQuiet, 'nge-chat-float--resizing': isResizing, 'nge-chat-selecting': selectingText }"
      @focusin="onPanelFocusIn"
      :style="{
        ...(collapsed ? {} : { width: panelWidth + 'px', height: shownHeight + 'px' }),
        ...positionStyle
      }"
    >
      <!-- Resize handles — edges and corner -->
      <div v-if="!collapsed" class="nge-chat-resize nge-chat-resize--corner" @mousedown="startResize($event, 'corner')"></div>
      <div v-if="!collapsed" class="nge-chat-resize nge-chat-resize--top" @mousedown="startResize($event, 'top')"></div>
      <div v-if="!collapsed" class="nge-chat-resize nge-chat-resize--right" @mousedown="startResize($event, 'right')"></div>

      <!-- Tiny drag/control strip -->
      <div class="nge-chat-strip" @mousedown="startDrag" @dblclick="toggleCollapse">
        <span class="nge-chat-strip-dot" :class="{ 'nge-chat-strip-dot--on': connected, 'nge-chat-strip-dot--slow': !connected && chatStore.polling }"
              :title="connected ? 'Chat is live' : chatStore.polling ? 'Live updates are down. Chat still works: new messages are fetched every few seconds.' : 'Chat is not connected'"></span>
        <span v-if="collapsed" class="nge-chat-strip-label">Chat</span>
        <span v-if="chatUsable && chatStore.onlineCount > 0" class="nge-chat-online-wrap">
          <button type="button" class="nge-chat-online" :aria-expanded="showOnline" title="See who is online"
                  @click.stop="showOnline = !showOnline">{{ chatStore.onlineCount }} online</button>
          <!-- Who that is (Ames 2026-10-09). A name opens that player's profile. -->
          <div v-if="showOnline" class="nge-chat-online-list" role="menu" @click.stop>
            <button v-for="p in onlineNow" :key="p.id" type="button" class="nge-chat-online-name" role="menuitem"
                    :style="{ color: rankColor(knownRank[p.name] || 'player') }" @click="openOnlineProfile(p.id)">
              <span class="nge-chat-online-dot" aria-hidden="true"></span><span class="nge-chat-online-who">{{ p.name }}</span>
              <span v-if="p.where" class="nge-chat-online-where" :title="'In ' + p.where">{{ p.where }}</span>
            </button>
          </div>
        </span>
        <span v-if="collapsed && unreadMessages" class="nge-chat-strip-unread" title="New messages"></span>
        <button v-if="mentionFlash && chatStore.lastMentionFrom" :key="chatStore.mentionPing" type="button" class="nge-chat-mentioned-by"
                :title="`${chatStore.lastMentionFrom} mentioned you. Click to see the message.`" @click.stop="goToMention">
          <span class="nge-chat-mentioned-at" aria-hidden="true">@</span>{{ chatStore.lastMentionFrom }}
        </button>
        <span class="nge-chat-strip-spacer"></span>
        <button class="nge-chat-strip-btn nge-chat-tips-btn" :class="{ 'nge-chat-tips-btn--on': tipsOpen }"
                @click.stop="tipsOpen ? (tipsOpen = false) : openTips()" :aria-pressed="tipsOpen"
                :title="tipsOpen ? 'Close chat tips' : 'Chat tips: what chat can do'" aria-label="Chat tips">?</button>
        <button v-if="isLoggedIn" class="nge-chat-strip-btn nge-chat-search-btn" :class="{ 'nge-chat-search-btn--on': searchOpen }"
                @click.stop="toggleSearch" :aria-pressed="searchOpen"
                :title="searchOpen ? 'Close search (Esc)' : 'Search chat'">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.2" y2="16.2" />
          </svg>
        </button>
        <button class="nge-chat-strip-btn nge-chat-bell-btn" :class="{ 'nge-chat-bell-btn--on': chatStore.mentionNotify }"
                @click.stop="chatStore.setMentionNotify(!chatStore.mentionNotify)"
                :title="chatStore.mentionNotify ? 'Chat notifications are on: new messages notify you while EyeWire is in the background (click to turn off)' : 'Turn on browser notifications for new chat messages while EyeWire is in the background'">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            <line v-if="!chatStore.mentionNotify" x1="3" y1="3" x2="21" y2="21" />
          </svg>
        </button>
        <button class="nge-chat-strip-btn nge-chat-collapse-btn" @click.stop="toggleCollapse" :title="collapsed ? 'Expand chat' : 'Collapse chat'">
          {{ collapsed ? '▲' : '▼' }}
        </button>
        <button class="nge-chat-strip-btn nge-chat-close-btn" @click.stop="emit('hide')" title="Close chat">×</button>
      </div>

      <!-- Body (hidden when collapsed) -->
      <template v-if="!collapsed">
        <!-- Message area with top fade -->
        <div v-if="shownPin && !searchOpen" class="nge-chat-pin" role="note">
          <!-- A chip, not the text cut off: the message opens in its box (Ames
               2026-11-20: "make it like ~ a pinned message from Amy ~ like a chip"). -->
          <button type="button" class="nge-chat-pin-text nge-chat-pin-chip" :title="plainChatText(shownPin.text)"
                  @click.stop="pinOpen = true"><svg class="nge-chat-pin-ico" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.7 1.7 14.3 6.3M10.7 2.7 7 6.4 4 7l5 5 .6-3 3.7-3.7M6.4 9.6 2.2 13.8"/></svg>A pinned message from {{ pinFrom }}<span class="nge-chat-pin-read">Read</span></button>
          <button v-if="backendStore.showAdminUi" type="button" class="nge-chat-pin-x" :disabled="pinBusy" title="Unpin for everyone" @click.stop="togglePin(null)">Unpin</button>
          <button type="button" class="nge-chat-pin-x" title="Hide this pin for me" aria-label="Hide this pin for me" @click.stop="hidePin">×</button>
        </div>
        <Teleport to="body">
          <div v-if="pinOpen && shownPin" class="nge-chat-pinpop-back" @click.self="pinOpen = false">
            <div class="nge-chat-pinpop" role="dialog" aria-modal="true" aria-label="Pinned message">
              <button type="button" class="nge-chat-pinpop-x" aria-label="Close" @click="pinOpen = false">×</button>
              <figure class="nge-chat-pinpop-fig">
                <img v-if="holidaySeason()" :src="pinForest" class="nge-chat-pinpop-pic nge-chat-pinpop-pic--forest" alt="The Magical Forest: neurons strung with lights and ornaments, standing in the snow" />
                <img v-else :src="pinNeurons" class="nge-chat-pinpop-pic" alt="Pyramidal neurons up close, in blues and violets" />
              </figure>
              <div class="nge-chat-pinpop-body">
                <span class="nge-chat-pinpop-chip">
                  <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.7 1.7 14.3 6.3M10.7 2.7 7 6.4 4 7l5 5 .6-3 3.7-3.7M6.4 9.6 2.2 13.8"/></svg>
                  A pinned message from {{ pinFrom }}
                </span>
                <p class="nge-chat-pinpop-text">{{ pinBody }}</p>
                <template v-if="statRows.length">
                  <div class="nge-chat-pinpop-stathead">What you have sent us since Sept 28</div>
                  <div class="nge-chat-pinpop-total"><span class="nge-chat-pinpop-total-n">{{ fmtN(totalReports) }}</span> reports in all</div>
                  <div class="nge-chat-pinpop-stats">
                    <div v-for="x in statRows" :key="x.name" class="nge-chat-pinpop-stat">
                      <span class="nge-chat-pinpop-stat-n">{{ fmtN(x.n) }}</span>
                      <span class="nge-chat-pinpop-stat-name">{{ x.name }}</span>
                    </div>
                  </div>
                  <template v-if="builtRows.length">
                    <div class="nge-chat-pinpop-stathead">What we built from them</div>
                    <ul class="nge-chat-pinpop-built">
                      <li v-for="x in builtRows" :key="x.name"><b>{{ fmtN(x.n) }}</b> {{ x.name }}</li>
                    </ul>
                  </template>
                  <div class="nge-chat-pinpop-thanks">Thank you for contributing to the development of Pyr. For Science!<span class="nge-chat-pinpop-sig">Amy</span></div>
                </template>
                <div class="nge-chat-pinpop-row">
                  <button type="button" class="nge-chat-pinpop-btn" @click="pinOpen = false">Got it</button>
                </div>
              </div>
            </div>
          </div>
        </Teleport>
        <div class="nge-chat-messages-wrap">
          <div class="nge-chat-fade"></div>
          <div v-if="tipsOpen" class="nge-chat-tips" role="dialog" aria-label="Chat tips" @click.stop>
            <div class="nge-chat-tips-head">
              <b>Chat tips</b>
              <button type="button" class="nge-chat-tips-x" title="Close (Esc)" aria-label="Close chat tips" @click="tipsOpen = false">×</button>
            </div>
            <ul>
              <li><code>@name</code> mentions someone and lets them know.</li>
              <li><code>#</code> and a cell ID, like <code>#864691135012345678</code>, makes a link that opens the cell.</li>
              <li><code>/me waves</code> shows a grey line, like <i>Nseraf waves</i>.</li>
              <li><code>*bold*</code> and <code>_underline_</code>. Shift+Enter for a new line.</li>
              <li>Point at a message to react (the Pyr gem too) or reply with ↩.</li>
              <li>A new pinned message from the team shows at the top until you click its ×. Click it to read it in full.</li>
              <li>🔍 searches. Try <code>from:name</code>, <code>on:10/8</code>, <code>-word</code>, <code>"two words"</code>.</li>
              <li>The bell sends notifications while Pyr is in the background. To hide the unread count, use Settings, Mute the chat unread count.</li>
              <li>📍 shares your view, with a screenshot if you like. 🙂 adds an emoji.</li>
              <li>Ask Nurro with <code>!</code>: <code>!faq</code>, <code>!cut</code>, <code>!merge</code>, <code>!online</code>. <code>!help</code> lists them all. Only you see the answer.</li>
            </ul>
          </div>
          <div
            class="nge-chat-messages"
            ref="scrollContainer"
            @scroll="handleScroll" @wheel.passive="markScrolling"
          >
            <div class="nge-chat-messages-inner">
              <div v-if="isLoggedIn && chatMessages.length && !searchOpen" class="nge-chat-history-top">
                <button v-if="chatStore.hasMoreHistory" class="nge-chat-history-btn" :disabled="chatStore.loadingHistory"
                        @click="chatStore.loadOlder()">{{ chatStore.loadingHistory ? 'Loading…' : 'Load earlier messages' }}</button>
                <span v-else>Beginning of chat</span>
              </div>
              <div v-if="searchOpen" class="nge-chat-search-note" role="status">
                <template v-if="!chatQuery">Type to search the last 14 days. Use -word to leave messages out, "two words" for a phrase, from:name for one player, and on:10/8 or after:yesterday for a day.</template>
                <template v-else-if="chatQuery.badDate">That day could not be read: "{{ chatQuery.badDate }}". Try today, yesterday, 10/8 or 2026-10-08.</template>
                <template v-else-if="searchingBack">{{ searchHits.length ? searchHits.length.toLocaleString() + ' so far. ' : '' }}Looking back through the last 14 days…</template>
                <template v-else-if="!searchHits.length">No messages match in the last 14 days.</template>
                <template v-else>{{ searchHits.length.toLocaleString() }} {{ searchHits.length === 1 ? 'message' : 'messages' }} in the last 14 days. Click one to see it in the conversation.</template>
              </div>
              <template v-for="(msg, i) in listedMessages" :key="msg.id ?? ('i' + i)">
                <div v-if="msg === firstNewMsg" class="nge-chat-new-line" role="separator"><span>New since you left</span></div>
                <div v-if="msg.type === 'time'" class="nge-chat-time-sep">
                  <span>{{ msg.time }}</span>
                </div>
                <div v-else-if="isPinRow(msg)" class="nge-chat-sys nge-chat-pin-line" :class="{ 'nge-chat-fresh': isFresh(msg) }">
                  <svg class="nge-chat-pin-ico" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.7 1.7 14.3 6.3M10.7 2.7 7 6.4 4 7l5 5 .6-3 3.7-3.7M6.4 9.6 2.2 13.8"/></svg> <b>{{ shortName(msg.name) }}</b> {{ pinRowSays(msg) }}
                </div>

                <div v-else-if="msg.type === 'join' || msg.type === 'leave' || msg.type === 'disconnected' || msg.type === 'complete'"
                     class="nge-chat-sys"
                     :class="{ 'nge-chat-sys--warn': msg.type === 'disconnected', 'nge-chat-fresh': isFresh(msg) }">
                  {{ msg.type === 'join' ? '→' : msg.type === 'leave' ? '←' : msg.type === 'complete' ? '✓' : '⚠' }}
                  {{ msg.parts[0]?.text || '' }}
                </div>

                <!-- An achievement line folded into the newer one that follows it. -->
                <template v-else-if="foldedAchievements.has(msg)"></template>

                <!-- "Nseraf earned Altimeter": click to see their Trophy Case. -->
                <div v-else-if="achievementOf(msg)"
                     class="nge-chat-sys nge-chat-ach"
                     :class="['nge-chat-ach--' + achTrack(msg), { 'nge-chat-fresh': isFresh(msg) }]"
                     role="button" tabindex="0"
                     :title="'See the achievements of ' + msg.name"
                     @click="openAchievement(msg)" @keydown.enter="openAchievement(msg)">
                  <img v-if="achArt(msg)" class="nge-chat-ach-art" :src="achArt(msg)" alt="" />
                  <span v-else class="nge-chat-ach-star" aria-hidden="true">★</span>
                  <span class="nge-chat-ach-text"><b>{{ shortName(msg.name) }}</b> earned <b class="nge-chat-ach-name">{{ achievementOf(msg)?.name }}</b> <span class="nge-chat-ach-why">{{ achWhy(msg) }}</span></span>
                  <!-- Reactions, a quick congratulations (Krzysztof, report 462).
                       A click on them never opens the Trophy Case. -->
                  <span v-if="msg.id != null && isLoggedIn" class="nge-chat-react-add nge-chat-react-add--inline" @click.stop @keydown.enter.stop>
                    <button class="nge-chat-react-plus" :class="{ 'nge-chat-react-plus--open': pickerFor === String(msg.id) }"
                            @click.stop="togglePicker(String(msg.id), $event)" title="React">☺+</button>
                    <span v-if="pickerFor === String(msg.id)" class="nge-chat-react-picker nge-chat-react-picker--placed" :style="inlinePickerPlace">
                      <button v-for="e in CHAT_REACTION_QUICK" :key="e" :title="e === CHAT_REACTION_GEM ? 'Pyr gem' : undefined" @click.stop="react(String(msg.id), e)"><img v-if="e === CHAT_REACTION_GEM" :src="pyrGemUrl" class="nge-chat-gem" alt="Pyr gem" /><template v-else>{{ e }}</template></button>
                      <button class="nge-chat-react-more-btn" :class="{ 'nge-chat-react-more-btn--open': pickerMore }" :aria-expanded="pickerMore" title="More reactions" @click.stop="toggleMore($event)">+</button>
                    </span>
                  </span>
                  <div v-if="msg.id != null && Object.keys(reactionsOf(msg)).length" class="nge-chat-react-row nge-chat-react-row--announce nge-chat-react-row--ach" @click.stop @keydown.enter.stop>
                    <button v-for="(list, emo) in reactionsOf(msg)" :key="emo" class="nge-chat-react"
                            :class="{ 'nge-chat-react--mine': reactedByMe(list) }"
                            :title="list.map(r => r.name).join(', ')"
                            :disabled="!isLoggedIn"
                            @click.stop="react(String(msg.id), String(emo))"><img v-if="emo === CHAT_REACTION_GEM" :src="pyrGemUrl" class="nge-chat-gem" alt="Pyr gem" /><template v-else>{{ emo }}</template><span>{{ list.length }}</span></button>
                  </div>
                </div>

                <!-- "Nseraf now has edit access to MEC": said when they next come in. -->
                <div v-else-if="isAccessLine(msg)" class="nge-chat-sys nge-chat-ach nge-chat-ach--access" :class="{ 'nge-chat-fresh': isFresh(msg) }"
                     role="button" tabindex="0" :title="'See the datasets ' + msg.name + ' has unlocked'"
                     @click="openUnlocked(msg)" @keydown.enter="openUnlocked(msg)">
                  <img class="nge-chat-ach-art" :src="accessLineArt(msg)" alt="" />
                  <span><b>{{ shortName(msg.name) }}</b> {{ msg.parts.filter(p => p.type !== 'sender').map(p => p.text || '').join('') }}</span>
                </div>

                <!-- /me: "Nseraf claps hands", a quiet grey line. -->
                <div v-else-if="meAction(msg)" class="nge-chat-sys nge-chat-me" :class="{ 'nge-chat-fresh': isFresh(msg) }"
                     :data-msg-id="msg.id != null ? String(msg.id) : undefined">
                  <b>{{ shortName(msg.name) }}</b> {{ meAction(msg) }}
                </div>

                <!-- Announcement: carries a notification id, so the whole
                     message opens that notification instead of telling the
                     reader to go and look for it. -->
                <div v-else-if="msg.type === 'message' && msg.notificationId && !nurroNoteId(msg)"
                     class="nge-chat-msg nge-chat-announce"
                     :class="{ 'nge-chat-fresh': isFresh(msg), 'nge-chat-recent': recentMsgs.has(msg) }"
                     role="button"
                     tabindex="0"
                     @click="openAnnouncement(msg.notificationId)"
                     @keydown.enter="openAnnouncement(msg.notificationId)"
                     title="Open this notification">
                  <!-- With a picture the time is left out, so the picture
                       sits at the left edge (Ames 2026-10-11). -->
                  <span v-if="!announcePicture(msg.notificationId)" class="nge-chat-msg-time">{{ msgTime(msg.dateTime) }}</span>
                  <img v-if="announcePicture(msg.notificationId)" class="nge-chat-announce-thumb" :src="announcePicture(msg.notificationId)" alt="" loading="lazy" />
                  <!-- 📢 only where there is no picture to mark it (Ames 2026-10-24). -->
                  <span v-if="!announcePicture(msg.notificationId)" class="nge-chat-announce-icon" aria-hidden="true">📢</span>
                  <span class="nge-chat-announce-text">{{ announceText(msg) }}</span>
                  <!-- Announcements take reactions like any message (Ames
                       2026-10-07). The picker sits in the row, beside Open,
                       and a click on it never opens the notification. -->
                  <span v-if="msg.id != null && isLoggedIn" class="nge-chat-react-add nge-chat-react-add--inline" @click.stop @keydown.enter.stop>
                    <button class="nge-chat-react-plus" :class="{ 'nge-chat-react-plus--open': pickerFor === String(msg.id) }"
                            @click.stop="togglePicker(String(msg.id), $event)" title="React">☺+</button>
                    <span v-if="pickerFor === String(msg.id)" class="nge-chat-react-picker nge-chat-react-picker--placed" :style="inlinePickerPlace">
                      <button v-for="e in CHAT_REACTION_QUICK" :key="e" :title="e === CHAT_REACTION_GEM ? 'Pyr gem' : undefined" @click.stop="react(String(msg.id), e)"><img v-if="e === CHAT_REACTION_GEM" :src="pyrGemUrl" class="nge-chat-gem" alt="Pyr gem" /><template v-else>{{ e }}</template></button>
                      <button class="nge-chat-react-more-btn" :class="{ 'nge-chat-react-more-btn--open': pickerMore }" :aria-expanded="pickerMore" title="More reactions" @click.stop="toggleMore($event)">+</button>
                    </span>
                  </span>
                  <span class="nge-chat-announce-cta">Open →</span>
                  <button class="nge-chat-announce-hide" title="Hide this from your chat (it stays in your notifications)" aria-label="Hide this announcement"
                          @click.stop="hideAnnouncement(msg.notificationId)" @keydown.enter.stop>×</button>
                  <div v-if="msg.id != null && Object.keys(reactionsOf(msg)).length" class="nge-chat-react-row nge-chat-react-row--announce" @click.stop>
                    <button v-for="(list, emo) in reactionsOf(msg)" :key="emo" class="nge-chat-react"
                            :class="{ 'nge-chat-react--mine': reactedByMe(list) }"
                            :title="list.map(r => r.name).join(', ')"
                            :disabled="!isLoggedIn"
                            @click.stop="react(String(msg.id), String(emo))"><img v-if="emo === CHAT_REACTION_GEM" :src="pyrGemUrl" class="nge-chat-gem" alt="Pyr gem" /><template v-else>{{ emo }}</template><span>{{ list.length }}</span></button>
                  </div>
                </div>

                <!-- Nurro's daily leaders, as a card (Ames 2026-09-29). -->
                <div v-else-if="msg.type === 'message' && msg.daily" class="nge-chat-msg nge-chat-daily" :class="{ 'nge-chat-fresh': isFresh(msg), 'nge-chat-recent': recentMsgs.has(msg) }">
                  <div class="nge-chat-daily-head">
                    <img :src="nurroAvatar" alt="" class="nge-chat-daily-nurro" />
                    <span class="nge-chat-daily-title">Today's leaders</span>
                    <span class="nge-chat-daily-sub">last 24 h</span>
                  </div>
                  <div v-if="msg.daily.edits.length || msg.daily.cells.length" class="nge-chat-daily-cols">
                    <div v-if="msg.daily.edits.length" class="nge-chat-daily-col">
                      <div class="nge-chat-daily-label">Most edits</div>
                      <div v-for="(r, ri) in msg.daily.edits" :key="'e' + ri" class="nge-chat-daily-row">
                        <span class="nge-chat-daily-medal">{{ DAILY_MEDALS[ri] }}</span>
                        <span class="nge-chat-daily-name" role="button" @click="openUserProfile(r.name)" :title="'View ' + r.name + '\'s profile'">{{ r.name }}</span>
                        <span class="nge-chat-daily-n">{{ r.n }}</span>
                      </div>
                    </div>
                    <div v-if="msg.daily.cells.length" class="nge-chat-daily-col">
                      <div class="nge-chat-daily-label">Most cells</div>
                      <div v-for="(r, ri) in msg.daily.cells" :key="'c' + ri" class="nge-chat-daily-row">
                        <span class="nge-chat-daily-medal">{{ DAILY_MEDALS[ri] }}</span>
                        <span class="nge-chat-daily-name" role="button" @click="openUserProfile(r.name)" :title="'View ' + r.name + '\'s profile'">{{ r.name }}</span>
                        <span class="nge-chat-daily-n">{{ r.n }}</span>
                      </div>
                    </div>
                  </div>
                  <div v-else class="nge-chat-daily-empty">No edits in the last 24 hours yet. The top spot is wide open!</div>
                </div>

                <div v-else-if="msg.type === 'message'" class="nge-chat-msg" :class="{ 'nge-chat-fresh': isFresh(msg), 'nge-chat-recent': recentMsgs.has(msg), 'nge-chat-private': msg.private, 'nge-chat-msg--flash': msg.id != null && flashedMsgId === String(msg.id), 'nge-chat-msg--mine': isMine(msg), 'nge-chat-msg--hit': !!chatQuery, 'nge-chat-msg--help': !!helpLead(msg), 'nge-chat-msg--forme': isForMe(msg), 'nge-chat-msg--ping': mentionFlash && msg.id != null && String(msg.id) === chatStore.lastMentionId }"
                     @click="onMessageClick(msg, $event)"
                     :data-msg-id="msg.id != null ? String(msg.id) : undefined"
                     :title="msg.private ? 'Only you can see this' : undefined">
                  <!-- A reply: the message it answers, quoted above it. -->
                  <button v-if="msg.replyTo && repliedMsg(msg)" class="nge-chat-quote" @click.stop="goToMessage(msg.replyTo)"
                          title="Go to the message this replies to">
                    <span class="nge-chat-quote-arrow" aria-hidden="true">↩</span><span class="nge-chat-quote-name">{{ shortName(repliedMsg(msg)?.name || '') }}</span><span class="nge-chat-quote-text">{{ excerptOf(repliedMsg(msg)) }}</span>
                  </button>
                  <span v-else-if="msg.replyTo" class="nge-chat-quote nge-chat-quote--gone"><span class="nge-chat-quote-arrow" aria-hidden="true">↩</span><span class="nge-chat-quote-text">an earlier message</span></span>
                  <span class="nge-chat-msg-time">{{ chatQuery ? msgDateTime(msg.dateTime) : msgTime(msg.dateTime) }}</span>
                  <span class="nge-chat-msg-trophy" v-if="medalFor(msg)" :title="medalFor(msg)?.why">{{ medalFor(msg)?.medal }}</span>
                  <button v-if="(msg.rank === 'bot' && msg.name === 'Nurro') || nurroNoteId(msg)" class="nge-chat-msg-name nge-chat-nurro-name"
                          @click="openNurroProfile" title="Nurro's profile"><img :src="nurroAvatar" alt="" />Nurro<span class="nge-chat-bot-tag nge-chat-nurro-tag">guide</span></button>
                  <span v-else-if="msg.rank === 'bot'" class="nge-chat-msg-name nge-chat-bot-name"
                        :title="'nkem_test: the original EyeWire chat bot, by @nkem (2013). Say \'for science\' and it answers.'">nkem_test<span class="nge-chat-bot-tag">bot</span></span>
                  <template v-else>
                    <span v-if="helpLead(msg)" class="nge-chat-help-lead">{{ helpLead(msg) }}</span>
                    <span class="nge-chat-msg-name nge-chat-msg-name--clickable" :style="{ color: nameColor(msg) }"
                          @click="openUserProfile(msg.name)" :title="'View ' + msg.name + '\'s profile'">{{ shortName(msg.name) }}</span>
                  </template>
                  <template v-if="nurroNoteId(msg)">
                    <span class="nge-chat-msg-text">{{ nurroNoteText(msg) }}</span>
                    <button type="button" class="nge-chat-view-chip nge-chat-note-open" title="Open this in your notifications"
                            @click.stop="openAnnouncement(Number(nurroNoteId(msg)))">Open →</button>
                    <button type="button" class="nge-chat-announce-hide nge-chat-note-hide" title="Hide this from your chat (it stays in your notifications)" aria-label="Hide this from chat"
                            @click.stop="hideAnnouncement(nurroNoteId(msg))">×</button>
                  </template>
                  <template v-else-if="nurroGo(msg)">
                    <span class="nge-chat-msg-text">{{ nurroGo(msg)?.text }}</span>
                    <button type="button" class="nge-chat-view-chip nge-chat-note-open" @click.stop="goNurro(nurroGo(msg)?.event || '')">{{ nurroGo(msg)?.label }}</button>
                  </template>
                  <template v-else><template v-for="(part, pi) in msg.parts" :key="pi">
                    <template v-if="part.type === 'sender'"></template>
                    <a v-else-if="part.type === 'link' && isViewLink(part.text)" class="nge-chat-view-chip" :href="part.text" target="_blank" rel="noopener"
                            title="Open this view in a new tab">📍 Open view</a>
                    <a v-else-if="part.type === 'link' && isShotLink(part.text)" :href="part.text" target="_blank" rel="noopener"
                       class="nge-chat-shot" title="Open the screenshot full size"><img :src="part.text" alt="Screenshot" loading="lazy" /></a>
                    <a v-else-if="part.type === 'link'" :href="part.text" target="_blank" rel="noopener" class="nge-chat-link">{{ part.text }}</a>
                    <span
                      v-else-if="part.type === 'mention'"
                      class="nge-chat-mention"
                      :class="{ 'nge-chat-mention--me': isSelfMention(part.text) }"
                      role="button"
                      tabindex="0"
                      @click="openUserProfile(part.text.slice(1))"
                      @keydown.enter="openUserProfile(part.text.slice(1))"
                      :title="'Open ' + part.text.slice(1) + '’s profile'"
                    >{{ part.text }}</span>
                    <span v-else-if="part.type === 'segment'" class="nge-chat-seg-chip"><a
                        class="nge-chat-seg-link"
                        :href="cellLinkHref(part.text, msg.dataset)"
                        @click="onSegLinkClick($event, part.text, msg.dataset)"
                        :title="'Jump to segment ' + part.text.slice(1) + (msg.dataset ? ' in ' + msg.dataset : '') + '. Right click or middle click to open it in a new tab.'"
                      >{{ part.text }}</a><span
                        class="nge-chat-seg-ds"
                        :title="msg.dataset || 'Sent before the dataset was recorded'"
                      >{{ datasetLabel(msg.dataset) }}</span><button
                        class="nge-chat-seg-copy"
                        @click="copySegId(part.text, $event)"
                        :title="'Copy ' + part.text.slice(1)"
                      >{{ copiedSegId === part.text.slice(1) ? '✓' : '⧉' }}</button></span>
                    <span v-else class="nge-chat-msg-text" :class="{ 'nge-chat-bot-text': msg.rank === 'bot' && msg.name !== 'Nurro' }"><template
                      v-for="(piece, ri) in richPieces(partText(msg, part))" :key="ri"><b v-if="piece.bold" class="nge-chat-b" :class="{ 'nge-chat-u': piece.underline }">{{ piece.text }}</b><u
                      v-else-if="piece.underline" class="nge-chat-u">{{ piece.text }}</u><template v-else>{{ piece.text }}</template></template></span>
                  </template></template>
                  <button v-if="isHelpAsk(msg)" type="button" class="nge-chat-view-chip nge-chat-join-chip" :disabled="joinOffered.has(joinKey(msg))"
                          :title="joinOffered.has(joinKey(msg)) ? 'Offer sent. Waiting for them to accept.' : `Offer to join ${msg.name}'s view and help, live. They choose whether to accept.`"
                          @click="joinHelp(msg)">{{ joinOffered.has(joinKey(msg)) ? '🤝 Offered' : '🤝 Join' }}</button>
                  <span v-if="msg.botLanguage" class="nge-chat-bot-lang">{{ msg.botLanguage }}</span>
                  <button v-if="SHOW_CHAT_DELETE && msg.id != null && (backendStore.showAdminUi || (msg.userId && msg.userId === backendStore.userId))" class="nge-chat-del"
                          :title="msg.userId === backendStore.userId ? 'Delete your message' : 'Delete this message for everyone (admin)'"
                          @click.stop="deleteChatMessage(msg)">🗑</button>
                  <template v-if="msg.id != null && isLoggedIn">
                    <span class="nge-chat-react-add">
                      <button v-if="msg.rank !== 'bot' && !msg.notificationId" class="nge-chat-react-plus nge-chat-reply-btn" @click.stop="startReply(msg)" title="Reply">↩</button>
                      <button class="nge-chat-react-plus" :class="{ 'nge-chat-react-plus--open': pickerFor === String(msg.id) || pinMenuFor === String(msg.id) }"
                              @click.stop="togglePicker(String(msg.id), $event)" @contextmenu="openPinMenu(msg, $event)"
                              :data-nge-own-menu="canPin(msg) ? '' : undefined"
                              :title="canPin(msg) ? 'React. Right click to pin this message.' : 'React'">☺+</button>
                      <span v-if="pickerFor === String(msg.id)" class="nge-chat-react-picker nge-chat-react-picker--placed" :style="inlinePickerPlace">
                        <button v-for="e in CHAT_REACTION_QUICK" :key="e" :title="e === CHAT_REACTION_GEM ? 'Pyr gem' : undefined" @click.stop="react(String(msg.id), e)"><img v-if="e === CHAT_REACTION_GEM" :src="pyrGemUrl" class="nge-chat-gem" alt="Pyr gem" /><template v-else>{{ e }}</template></button>
                        <button class="nge-chat-react-more-btn" :class="{ 'nge-chat-react-more-btn--open': pickerMore }" :aria-expanded="pickerMore" title="More reactions" @click.stop="toggleMore($event)">+</button>
                      </span>
                      <!-- Admins: a right click on React offers the pin (Ames 2026-10-10:
                           no pin button on every message). -->
                      <span v-if="pinMenuFor === String(msg.id)" class="nge-chat-react-picker nge-chat-pin-menu" role="menu">
                        <button type="button" role="menuitem" :disabled="pinBusy" @click.stop="pinFromMenu(msg)">📌 {{ isPinnedMsg(msg) ? 'Unpin for everyone' : 'Pin for everyone' }}</button>
                      </span>
                    </span>
                    <div v-if="Object.keys(reactionsOf(msg)).length" class="nge-chat-react-row">
                      <button v-for="(list, emo) in reactionsOf(msg)" :key="emo" class="nge-chat-react"
                              :class="{ 'nge-chat-react--mine': reactedByMe(list) }"
                              :title="list.map(r => r.name).join(', ')"
                              @click.stop="react(String(msg.id), String(emo))"><img v-if="emo === CHAT_REACTION_GEM" :src="pyrGemUrl" class="nge-chat-gem" alt="Pyr gem" /><template v-else>{{ emo }}</template><span>{{ list.length }}</span></button>
                    </div>
                  </template>
                </div>
              </template>

              <div v-if="!isLoggedIn" class="nge-chat-empty">
                Log in to chat
              </div>
              <div v-else-if="chatMessages.length === 0" class="nge-chat-empty">
                Say hello!
              </div>
            </div>
          </div>
        </div>

        <!-- New messages banner -->
        <Transition name="nge-chat-banner">
          <div v-if="isScrolledUp && unreadMessages" class="nge-chat-new-banner" @click="scrollToBottom">
            ↓ new
          </div>
        </Transition>

        <!-- Cross-dataset jump guard: a root ID from another segmentation would
             land on a different cell (or nothing) without warning. -->
        <div v-if="pendingSegJump" class="nge-chat-segwarn">
          <!-- A cell ID only exists in its own dataset, so there is nothing to
               hedge about: say where it is, and offer to go there (Ames
               2026-10-10). When the message carries no dataset, say that. -->
          <div class="nge-chat-segwarn-text">
            <template v-if="pendingSegJump.from">This cell is in <strong>{{ pendingSegJump.from }}</strong>. You're viewing <strong>{{ pendingSegJump.to }}</strong>.</template>
            <template v-else>This message does not say which dataset the cell is in. You're viewing <strong>{{ pendingSegJump.to }}</strong>.</template>
          </div>
          <div class="nge-chat-segwarn-actions">
            <button class="nge-chat-segwarn-go" @click="confirmSegJump">{{ pendingSegJump.from ? `Jump to ${pendingSegJump.from}` : 'Look for it here' }}</button>
            <button class="nge-chat-segwarn-no" @click="pendingSegJump = null">Cancel</button>
          </div>
        </div>

        <!-- Input -->
        <div class="nge-chat-input-wrap">
          <div v-if="replyingTo" class="nge-chat-replying">
            <span class="nge-chat-quote-arrow" aria-hidden="true">↩</span>
            <span class="nge-chat-replying-text">Replying to <b>{{ shortName(replyingTo.name) }}</b><span class="nge-chat-quote-text">{{ excerptOf(replyingTo, 48) }}</span></span>
            <button class="nge-chat-replying-x" @click="replyingTo = null" title="Cancel the reply" aria-label="Cancel the reply">×</button>
          </div>
          <div v-if="mentionOptions.length" class="nge-chat-mention-menu" role="listbox">
            <button v-for="(o, oi) in mentionOptions" :key="o.handle" class="nge-chat-mention-opt"
                    :class="{ 'nge-chat-mention-opt--active': oi === mentionIndex }" role="option"
                    @mousedown.prevent="pickMention(o.handle)" @mouseenter="mentionIndex = oi">
              <span class="nge-chat-mention-dot" :class="{ 'nge-chat-mention-dot--on': o.online }"></span>@{{ o.handle }}
            </button>
          </div>
          <div v-if="joinNote" class="nge-chat-join-note" role="status">{{ joinNote }}</div>
          <div v-if="shareError" class="nge-chat-share-error" @click="shareError = ''">{{ shareError }}</div>
          <div v-if="pendingView && !searchOpen" class="nge-chat-pending-view">
            <span class="nge-chat-view-chip nge-chat-view-chip--pending">📍 My view<template v-if="pendingView.shotUrl"> + 📷</template>
              <button type="button" class="nge-chat-pending-x" title="Remove the view" aria-label="Remove the view" @click.stop="pendingView = null">×</button>
            </span>
            <span class="nge-chat-pending-hint">Type a message, then press Enter to send.</span>
          </div>
          <div v-if="searchOpen" class="nge-chat-input-row nge-chat-search-row">
            <svg class="nge-chat-search-glyph" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.2" y2="16.2" />
            </svg>
            <input ref="searchEl" v-model="searchText" type="text" class="nge-chat-input nge-chat-search-input"
                   placeholder="Search chat" aria-label="Search chat" autocomplete="off" spellcheck="false"
                   @keydown.stop="onSearchKeydown" @keyup.stop @keypress.stop />
            <button type="button" class="nge-chat-share-btn nge-chat-search-x" title="Close search (Esc)" aria-label="Close search" @click.stop="closeSearch">×</button>
          </div>
          <div v-else class="nge-chat-input-row">
            <span class="nge-chat-share">
              <button class="nge-chat-share-btn" :disabled="!isLoggedIn || !chatUsable || sharing"
                      @click.stop="shareMenuOpen = !shareMenuOpen" title="Share my view in chat"><template v-if="sharing">…</template><svg v-else class="nge-chat-share-pin" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M8 15.4S2.6 10.5 2.6 6.3a5.4 5.4 0 0 1 10.8 0C13.4 10.5 8 15.4 8 15.4zM8 8.4a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2z"/></svg></button>
              <span v-if="shareMenuOpen" class="nge-chat-share-menu">
                <button @click="shareView(false)">📍 Share my view</button>
                <button @click="shareView(true)">📷 Share view + screenshot</button>
              </span>
            </span>
            <textarea
              ref="inputEl"
              v-model="messageInput"
              class="nge-chat-input"
              :class="{ 'nge-chat-input--over': messageTooLong }"
              rows="1"
              :placeholder="!isLoggedIn ? 'Log in to chat' : isQuiet ? '>' : !chatUsable ? 'Chat is connecting…' : 'Message... (@ to mention)'"
              title="Enter sends. *bold* and _underline_, or Ctrl+B and Ctrl+U on selected text."
              @keydown.stop="onInputKeydown"
              @keyup.stop
              @keypress.stop
              @beforeinput="onBeforeInput"
              enterkeyhint="send"
              @input="onInputChange"
              @click="onInputChange"
              @blur="mentionQuery = null"
              spellcheck="true"
              autocomplete="off"
              :disabled="!isLoggedIn || !chatUsable"
            ></textarea>
            <span v-if="showLengthCount" class="nge-chat-count" :class="{ 'nge-chat-count--over': messageTooLong }"
                  :title="`Up to ${CHAT_MAX_CHARS} characters, links don't count`">{{ CHAT_MAX_CHARS - messageLength }}</span>
            <span class="nge-chat-emoji">
              <button class="nge-chat-share-btn nge-chat-emoji-btn" :disabled="!isLoggedIn || !chatUsable"
                      @mousedown.prevent @click.stop="toggleEmoji($event)" title="Add an emoji">🙂</button>
              <span v-if="emojiOpen" class="nge-chat-emoji-grid" :style="emojiPlace">
                <button v-for="e in CHAT_EMOJI" :key="e" @mousedown.prevent @click.stop="insertEmoji(e)">{{ e }}</button>
              </span>
            </span>
            <!-- The pumpkin button (Ames 2026-10-20), in season: off and on
                 on a patch cell, a trip to the patch anywhere else. -->
            <button v-if="showPumpkinBtn" class="nge-chat-share-btn nge-chat-pumpkin-btn" :class="{ off: pumpkinOff() }"
                    @mousedown.prevent @click.stop="onPumpkin()" :title="pumpkinTitle()" :aria-label="pumpkinTitle()">🎃</button>
            <PumpkinPatchPrompt v-if="askPatch" @yes="goToPatch()" @no="askPatch = false" @smash="smashPatch()" @toggle="togglePatch()" />
            <!-- The turkey button (Ames 2026-11-02), Thanksgiving week only:
                 the turkey on and off, grey while off, as the pumpkin's is. -->
            <button v-if="showTurkeyBtn" class="nge-chat-share-btn nge-chat-pumpkin-btn" :class="{ off: turkeyHidden() }"
                    @mousedown.prevent @click.stop="toggleTurkey()" :title="turkeyTitle()" :aria-label="turkeyTitle()">🦃</button>
            <!-- The lights button (Ames 2026-11-27), in the holidays: opens the
                 lights card (see the lit neuron, lights off and on); grey while off. -->
            <button v-if="showLightsBtn" class="nge-chat-share-btn nge-chat-pumpkin-btn" :class="{ off: lightsHidden() }"
                    @mousedown.prevent @click.stop="askLights = true" :title="lightsTitle()" :aria-label="lightsTitle()">
              <!-- a little green Christmas bulb (Ames 2026-11-27: "make the chat button a christmas light") -->
              <svg class="nge-chat-bulb" viewBox="0 0 14 22" width="12" height="19" aria-hidden="true">
                <defs><radialGradient id="nge-bulb-glass" cx="42%" cy="45%" r="65%">
                  <stop offset="0" stop-color="#eafff2" /><stop offset="0.35" stop-color="#4dff9a" /><stop offset="1" stop-color="#139c52" />
                </radialGradient></defs>
                <!-- a C9 Christmas bulb: round at the base, coming to a point at the top, on its socket -->
                <path d="M7 0.6 C9.6 4.2 12.6 8.4 12.6 11.6 C12.6 14.6 10.2 16.4 7 16.4 C3.8 16.4 1.4 14.6 1.4 11.6 C1.4 8.4 4.4 4.2 7 0.6 Z" fill="url(#nge-bulb-glass)" />
                <rect x="4" y="16" width="6" height="5.5" rx="1" fill="#8c98a8" />
                <path d="M4 18 H10 M4 19.8 H10" stroke="#5d6878" stroke-width="0.7" />
              </svg>
            </button>
            <HolidayLightsPrompt v-if="askLights" :lights-off="lightsHidden()" :bar-off="barLightsHidden()" :snow-off="showSnowSwitch ? snowHidden() : null" :white="whiteLights()" @rainbow="toggleRainbow()" @snow="toggleSnow()" @visit="lightsVisit()" @tree="treeVisit()" @toggle="toggleLights()" @bar="toggleBarLights()" @close="askLights = false" />
          </div>
        </div>
        <ScreenshotDialog v-if="showShareShot" :show="showShareShot" mode="attach"
                          @close="showShareShot = false" @attached="onShareShotAttached" />
      </template>
    </div>
  </Teleport>
  <!-- More reactions: drawn on the page itself, not inside the chat, so the
       chat's own edges never cut it off however small the chat is. -->
  <Teleport to="body">
    <div v-if="pickerMore && pickerFor" class="nge-chat-react-more" :style="morePlace" role="menu" aria-label="More reactions" @click.stop @mousedown.stop>
      <button v-for="e in CHAT_REACTION_MORE" :key="e" role="menuitem" @click.stop="react(pickerFor, e)">{{ e }}</button>
    </div>
  </Teleport>
</template>

<style scoped>
/* ── Floating container ── */
.nge-chat-float {
  position: fixed;
  /* Above whatever bar is open along the bottom (Find Path, a status line). */
  bottom: calc(36px + var(--nge-bottom-bar, 0px));
  transition: bottom 0.25s ease;
  left: 8px;
  z-index: 9000;
}
/* (While a ModalOverlay window is open, chat tucks behind it: the rule is
   in ModalOverlay.vue's unscoped styles.) */
.nge-chat-float {
  display: flex;
  flex-direction: column;
  background: rgba(6, 10, 20, 0.85);
  border-radius: 6px;
  border: 1px solid rgba(74, 158, 255, 0.08);
  overflow: hidden;
  font-family: 'Inter', 'Roboto', sans-serif;
}

.nge-chat-float--collapsed {
  width: auto !important;
  height: auto !important;
  background: rgba(10, 14, 24, 0.6);
}

.nge-chat-float--dragging {
  user-select: none;
}

/* Quiet mode, like the original EyeWire chat (Ames 2026-09-28): click away
   and the panel disappears. No background, no bands, no header; only a faint
   ">" line to click back into, and new messages that pop up and fade out.
   Clicks pass through to the viewer everywhere but that line. */
.nge-chat-float:not(.nge-chat-float--dragging):not(.nge-chat-float--resizing) {
  transition: bottom 0.25s ease, height 0.25s ease, top 0.25s ease, background-color 0.3s ease, border-color 0.3s ease;
}
.nge-chat-float--quiet {
  background: transparent !important;
  border-color: transparent !important;
  pointer-events: none;
}
.nge-chat-float--quiet .nge-chat-resize,
.nge-chat-float--quiet .nge-chat-react-add,
.nge-chat-float--quiet .nge-chat-fade,
.nge-chat-float--quiet .nge-chat-new-banner,
.nge-chat-float--quiet .nge-chat-share,
.nge-chat-float--quiet .nge-chat-emoji { display: none; }
.nge-chat-float--quiet .nge-chat-strip { opacity: 0; }
.nge-chat-float .nge-chat-strip,
.nge-chat-float .nge-chat-msg,
.nge-chat-float .nge-chat-sys,
.nge-chat-float .nge-chat-time-sep,
.nge-chat-float .nge-chat-history-top { transition: opacity 0.6s ease; }
.nge-chat-float--quiet .nge-chat-msg:not(.nge-chat-fresh),
.nge-chat-float--quiet .nge-chat-sys:not(.nge-chat-fresh),
.nge-chat-float--quiet .nge-chat-time-sep,
.nge-chat-float--quiet .nge-chat-history-top { opacity: 0; transition: opacity 1.4s ease; }
.nge-chat-float--quiet .nge-chat-msg:hover { background: none; }
/* Faded chat reads like subtitles (Amy 2026-09-29: "so ugly"). The blurred
   strips turned bright EM into muddy grey slabs of uneven width; now each
   visible message is a tight, solid dark pill hugging its text, stacked with
   even gaps, a thin accent on the left, no timestamps, no ghost header. */
.nge-chat-float--quiet .nge-chat-messages-inner { gap: 4px; }
/* A pill that does not fit fades out at the top instead of being cut through
   the middle of a line (Amy 2026-09-29). */
.nge-chat-float--quiet .nge-chat-messages {
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, rgba(0, 0, 0, 0.35) 18px, #000 48px);
  mask-image: linear-gradient(to bottom, transparent 0, rgba(0, 0, 0, 0.35) 18px, #000 48px);
}
.nge-chat-float--quiet .nge-chat-msg.nge-chat-recent,
.nge-chat-float--quiet .nge-chat-fresh {
  align-self: flex-start;
  width: fit-content;
  max-width: 100%;
  box-sizing: border-box;
  padding: 3px 10px 4px 9px;
  background: rgba(7, 11, 20, 0.84);
  border-left: 2px solid rgba(91, 227, 255, 0.55);
  border-radius: 4px 9px 9px 4px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
  text-shadow: none;
}
.nge-chat-float--quiet .nge-chat-msg.nge-chat-recent:not(.nge-chat-fresh) { opacity: 0.88; }
.nge-chat-float--quiet .nge-chat-fresh { border-left-color: rgba(91, 227, 255, 0.95); }
.nge-chat-float--quiet .nge-chat-msg-time { display: none; }
.nge-chat-float--quiet .nge-chat-input-wrap {
  pointer-events: auto;
  background: transparent;
  border-top-color: transparent;
}
.nge-chat-float--quiet .nge-chat-input {
  background: transparent;
  border-color: transparent;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
}
/* The entry line stays findable (Amy 2026-09-29): a small dark pill with a
   bright ">", in the same style as the message pills. */
.nge-chat-float--quiet .nge-chat-input {
  flex: 0 0 auto;
  width: 46px;
  background: rgba(7, 11, 20, 0.84);
  border: none;
  border-left: 2px solid rgba(91, 227, 255, 0.55);
  border-radius: 4px 9px 9px 4px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
}
/* A draft left in the box stays one line in the pill; it grows again on focus. */
.nge-chat-float--quiet .nge-chat-input { max-height: 31px; overflow: hidden; white-space: nowrap; }
.nge-chat-float--quiet .nge-chat-input::placeholder { color: rgba(210, 235, 255, 0.9); font-weight: 700; }
/* One left edge for the message pills, the ">" line and the coordinate
   chip under them (Ames 2026-10-04): they sat at 17, 13 and 8 px. The panel's
   own inset only makes sense while its box is drawn. */
.nge-chat-float--quiet { margin-left: -1px; }
.nge-chat-float--quiet .nge-chat-messages { padding-left: 0; }
.nge-chat-float--quiet .nge-chat-input-wrap { padding-left: 0; }

/* ── Resize handles ── */
.nge-chat-resize { position: absolute; z-index: 10; }

.nge-chat-resize--corner {
  top: 0; left: 0;
  width: 14px; height: 14px;
  cursor: nw-resize;
}
.nge-chat-resize--corner::after {
  content: '';
  position: absolute;
  top: 3px; left: 3px;
  width: 6px; height: 6px;
  border-top: 2px solid rgba(74, 158, 255, 0.25);
  border-left: 2px solid rgba(74, 158, 255, 0.25);
  border-radius: 1px;
  transition: border-color 0.15s;
}
.nge-chat-resize--corner:hover::after {
  border-color: rgba(74, 158, 255, 0.6);
}

.nge-chat-resize--top {
  top: 0; left: 14px; right: 0;
  height: 4px;
  cursor: n-resize;
}
.nge-chat-resize--top:hover { background: rgba(74, 158, 255, 0.15); }

.nge-chat-resize--right {
  top: 0; right: 0;
  width: 4px; bottom: 0;
  cursor: e-resize;
}
.nge-chat-resize--right:hover { background: rgba(74, 158, 255, 0.15); }

/* ── Tiny control strip (drag handle + buttons) ── */
.nge-chat-strip {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  cursor: grab;
  user-select: none;
  flex-shrink: 0;
}
.nge-chat-strip:active { cursor: grabbing; }

.nge-chat-strip-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #444;
  flex-shrink: 0;
}
.nge-chat-strip-dot--on {
  background: #0fb18b;
  box-shadow: 0 0 4px rgba(15, 177, 139, 0.5);
}
/* Amber: no live connection, chat is fetching new messages on a timer. */
.nge-chat-strip-dot--slow { background: #ffb347; box-shadow: 0 0 6px rgba(255, 179, 71, 0.8); }

.nge-chat-strip-label {
  font-size: 10px;
  color: #667;
  font-weight: 600;
  letter-spacing: 0.3px;
}

.nge-chat-strip-unread {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #4a9eff;
  box-shadow: 0 0 6px rgba(74, 158, 255, 0.6);
  flex-shrink: 0;
  animation: nge-chat-unread-pulse 2s ease-in-out infinite;
}
@keyframes nge-chat-unread-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

.nge-chat-strip-spacer { flex: 1; }

.nge-chat-strip-btn {
  background: none;
  border: none;
  color: #556;
  cursor: pointer;
  line-height: 1;
  transition: color 0.12s, background 0.12s;
  border-radius: 3px;
}
.nge-chat-strip-btn:hover { color: #ccc; background: rgba(255, 255, 255, 0.06); }

.nge-chat-collapse-btn {
  font-size: 11px;
  padding: 2px 5px;
}

.nge-chat-close-btn {
  font-size: 16px;
  padding: 0 5px;
  font-weight: 300;
}
.nge-chat-close-btn:hover { color: #ff6b6b; background: rgba(255, 80, 80, 0.08); }

/* ── Messages wrapper with fade ── */
.nge-chat-messages-wrap {
  flex: 1;
  position: relative;
  min-height: 0;
  overflow: hidden;
}

/* Background gradient: opaque at bottom (contrast for text) → transparent at top */
.nge-chat-fade {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 100%;
  background: linear-gradient(to top, rgba(8,10,20,0.88) 0%, rgba(8,10,20,0.65) 30%, rgba(8,10,20,0.3) 60%, transparent 100%);
  pointer-events: none;
  z-index: 1;
}

.nge-chat-messages {
  height: 100%;
  overflow-y: auto;
  /* Never a sideways bar (Ames 2026-11-10): a wide line or an open reaction
     picker wraps or is clipped instead. */
  overflow-x: hidden;
  display: flex;
  flex-direction: column-reverse;
  /* No space on the left: a message's own indent is enough, and the bar on
     your own messages sits on the panel's edge (Ames 2026-10-11). */
  padding: 2px 8px 2px 0;
  position: relative;
  z-index: 2;
}

.nge-chat-messages::-webkit-scrollbar { width: 2px; }
.nge-chat-messages::-webkit-scrollbar-track { background: transparent; }
.nge-chat-messages::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.08); border-radius: 2px; }

.nge-chat-messages-inner {
  display: flex;
  flex-direction: column;
  gap: 0;
}

/* ── Message line — inline name + text ── */
.nge-chat-msg {
  padding: 3px 4px;
  line-height: 1.45;
  font-size: 14.5px;
}
.nge-chat-msg:hover { background: rgba(255, 255, 255, 0.03); border-radius: 3px; }
/* "New since you left": a hairline across the chat with its words in the middle */
.nge-chat-new-line { display: flex; align-items: center; gap: 8px; margin: 6px 2px 4px; font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #ff9d8a; }
.nge-chat-new-line::before, .nge-chat-new-line::after { content: ''; flex: 1; height: 1px; background: rgba(255, 130, 110, 0.55); }
.nge-chat-float--quiet .nge-chat-new-line { opacity: 0; }
/* The pinned message in full (Ames 2026-11-20): a chip saying who pinned
   it, the message, what players have sent since Sept 28, and Nurro. */
.nge-chat-pinpop-back { position: fixed; inset: 0; z-index: 12000; display: flex; align-items: center; justify-content: center; padding: 16px;
  background: rgba(2, 6, 16, 0.62); backdrop-filter: blur(3px); }
.nge-chat-pinpop { position: relative; width: min(600px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; box-sizing: border-box; display: flex; flex-direction: column; padding: 0; border-radius: 14px;
  background: radial-gradient(120% 70% at 0% 0%, rgba(74, 158, 255, 0.14), transparent 60%), linear-gradient(160deg, rgba(14, 30, 62, 0.98), rgba(7, 13, 30, 0.98));
  border: 1px solid rgba(127, 190, 255, 0.4); box-shadow: 0 18px 54px rgba(0, 0, 0, 0.6), 0 0 30px rgba(74, 158, 255, 0.16);
  color: #e6eefa; font-family: Inter, system-ui, sans-serif; animation: nge-chat-pinpop-in 360ms cubic-bezier(0.16, 1, 0.3, 1) both; }
@keyframes nge-chat-pinpop-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: none; } }
.nge-chat-pinpop-fig { position: relative; margin: 0; line-height: 0; }
.nge-chat-pinpop-pic { display: block; width: 100%; height: 210px; object-fit: cover; object-position: center 45%; border-radius: 14px 14px 0 0; }
/* The holidays: the forest, its snow kept clear of the fade (Ames 2026-12-20). */
.nge-chat-pinpop-pic--forest { object-position: center 60%; }
.nge-chat-pinpop-fig::after { content: ''; position: absolute; inset: 0; border-radius: 14px 14px 0 0; pointer-events: none;
  background: linear-gradient(to bottom, rgba(7, 13, 30, 0) 45%, rgba(7, 13, 30, 0.88) 100%); }
.nge-chat-pinpop-body { padding: 16px 22px 18px; }
.nge-chat-pinpop-chip { display: inline-flex; align-items: center; gap: 7px; padding: 5px 12px; border-radius: 999px;
  background: rgba(230, 199, 96, 0.14); border: 1px solid rgba(230, 199, 96, 0.55); color: #f6e3a6; font: 600 12.5px/1 Inter, sans-serif; }
.nge-chat-pinpop-x { position: absolute; top: 10px; right: 10px; z-index: 2; width: 28px; height: 28px; border-radius: 50%; border: 1px solid rgba(127, 190, 255, 0.35);
  background: rgba(8, 16, 34, 0.6); color: #cfe4fa; cursor: pointer; font-size: 16px; line-height: 1; }
.nge-chat-pinpop-x:hover { color: #fff; border-color: rgba(143, 214, 255, 0.8); }
.nge-chat-pinpop-text { margin: 12px 0 0; font-size: 15.5px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; color: #f2f6fc; }
.nge-chat-pinpop-stathead { margin-top: 16px; font: 600 10.5px 'Orbitron', Inter, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: #8fd6ff; }
.nge-chat-pinpop-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
.nge-chat-pinpop-total { margin-top: 8px; display: flex; align-items: baseline; gap: 10px; font-size: 14px; color: #cfe4fa; }
.nge-chat-pinpop-total-n { font: 800 34px/1 'Orbitron', Inter, sans-serif; color: #fff; text-shadow: 0 0 16px rgba(126, 210, 255, 0.45); }
.nge-chat-pinpop-sig { display: block; margin-top: 4px; font: 600 14px Inter, sans-serif; color: #f6e3a6; }
.nge-chat-pinpop-built { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; font-size: 13.5px; color: #cfe4fa; }
.nge-chat-pinpop-built b { font: 800 16px 'Orbitron', Inter, sans-serif; color: #ffd35a; margin-right: 4px; }
@media (max-width: 560px) { .nge-chat-pinpop-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .nge-chat-pinpop-built { grid-template-columns: 1fr; } }
.nge-chat-pinpop-stat { display: flex; flex-direction: column; gap: 2px; padding: 9px 11px; border-radius: 9px; background: rgba(74, 158, 255, 0.08); border: 1px solid rgba(127, 190, 255, 0.2); }
.nge-chat-pinpop-stat-n { font: 800 22px/1 'Orbitron', Inter, sans-serif; color: #fff; }
.nge-chat-pinpop-stat-name { font-size: 12px; color: #a9c3e0; }
.nge-chat-pinpop-thanks { margin-top: 14px; font-size: 14px; line-height: 1.5; color: #e6eefa; }
.nge-chat-pinpop-row { display: flex; justify-content: flex-end; margin-top: 14px; }
.nge-chat-pinpop-btn { padding: 8px 18px; border-radius: 8px; border: 1px solid rgba(143, 214, 255, 0.6); background: rgba(74, 158, 255, 0.2); color: #fff; font: 600 13px Inter, sans-serif; cursor: pointer; }
.nge-chat-pinpop-btn:hover { background: rgba(74, 158, 255, 0.34); }
@media (max-width: 560px) { .nge-chat-pinpop-pic { height: 150px; } }
/* The pinned message: up to six lines above the conversation */
.nge-chat-pin {
  display: flex; align-items: center; gap: 4px; margin: 0 6px 2px; padding: 3px 4px 3px 8px; border-radius: 7px;
  background: rgba(230, 199, 96, 0.09); border: 1px solid rgba(230, 199, 96, 0.3);
}
.nge-chat-float--quiet .nge-chat-pin { opacity: 0; pointer-events: none; }
.nge-chat-pin-text {
  flex: 1; min-width: 0; padding: 2px 0; border: 0; background: none; cursor: pointer; text-align: left;
  font: inherit; font-size: 12.5px; color: #f1e3b0; overflow: hidden;
  /* up to six lines, so a message of the day reads in full (Ames 2026-11-20) */
  white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; line-clamp: 6; overflow-wrap: anywhere;
}
.nge-chat-pin-text:hover, .nge-chat-pin-text:focus-visible { color: #fff6d6; outline: none; }
.nge-chat-pin-text.nge-chat-pin-chip { flex: 0 1 auto; display: inline-flex; align-items: center; gap: 7px; padding: 4px 12px; border-radius: 999px;
  background: rgba(230, 199, 96, 0.14); border: 1px solid rgba(230, 199, 96, 0.55); color: #f6e3a6; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; -webkit-line-clamp: unset; line-clamp: unset; }
.nge-chat-pin-text.nge-chat-pin-chip:hover, .nge-chat-pin-text.nge-chat-pin-chip:focus-visible { background: rgba(230, 199, 96, 0.24); color: #fff6d6; }
.nge-chat-pin-read { font-weight: 500; color: rgba(246, 227, 166, 0.75); text-decoration: underline; text-underline-offset: 2px; }
.nge-chat-pin:has(.nge-chat-pin-chip) { background: none; border-color: transparent; padding-left: 2px; }
.nge-chat-pin-glyph { margin-right: 6px; }
.nge-chat-pin-x { flex: 0 0 auto; padding: 1px 6px; border: 1px solid transparent; border-radius: 5px; background: none; cursor: pointer; font: inherit; font-size: 11.5px; color: rgba(241, 227, 176, 0.75); }
.nge-chat-pin-x:hover:not(:disabled), .nge-chat-pin-x:focus-visible { color: #fff6d6; border-color: rgba(230, 199, 96, 0.5); outline: none; }
.nge-chat-pin-line { font-size: 12px; font-style: normal; color: #8f98a8; }
.nge-chat-pin-line b { font-weight: 600; color: #c9d4e6; }
.nge-chat-pin-menu { border-color: rgba(230, 199, 96, 0.45); }
.nge-chat-pin-menu button { width: auto; padding: 3px 10px; font-size: 12px; white-space: nowrap; color: #f1e3b0; }
.nge-chat-pin-menu button:hover:not(:disabled) { color: #fff6d6; }
/* Your own messages: a bar on the left edge, drawn inside the row so nothing
   moves (Krzysztof 2026-10-09). */
/* Coral, a little wider, to go with your coral name (report 729). */
.nge-chat-msg--mine { box-shadow: inset 3px 0 0 #ff9f80; }
/* A help request: a notice from the game, with the player named in it. */
.nge-chat-help-lead { margin-right: 4px; font-weight: 600; color: #ffc98a; }
.nge-chat-msg--help { background: rgba(255, 180, 90, 0.06); border-radius: 4px; }
/* Room between that bar and the words (Ames 2026-10-11: "too close to the
   text"). Every message gets it, so yours and everyone else's still line up. */
.nge-chat-msg { padding-left: 11px; }
/* Everything that is not a message (date lines, join notices, cards) keeps
   the space the list itself used to give it. */
.nge-chat-messages-inner > :not(.nge-chat-msg) { margin-left: 8px; }
.nge-chat-b { font-weight: 700; color: #f2f6fc; }
.nge-chat-u { text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 2px; }
/* Search */
.nge-chat-tips-btn { font-size: 12px; font-weight: 700; padding: 1px 5px; }
.nge-chat-tips-btn--on { color: #9fdcff !important; background: rgba(120, 190, 255, 0.14); }
.nge-chat-tips {
  position: absolute; z-index: 5; top: 6px; left: 6px; right: 6px; max-height: calc(100% - 12px); overflow-y: auto;
  background: rgba(14, 20, 32, 0.97); border: 1px solid rgba(120, 190, 255, 0.28); border-radius: 6px;
  padding: 8px 10px; font-size: 12px; line-height: 1.45; color: #c9d6e8; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
}
.nge-chat-tips-head { display: flex; align-items: center; margin-bottom: 4px; color: #e6eefa; font-size: 13px; }
.nge-chat-tips-head b { flex: 1; font-weight: 600; }
.nge-chat-tips-x { background: none; border: none; color: #8a96a8; cursor: pointer; font-size: 16px; line-height: 1; padding: 0 4px; border-radius: 3px; }
.nge-chat-tips-x:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
.nge-chat-tips ul { margin: 0; padding-left: 16px; }
.nge-chat-tips li { margin: 3px 0; }
.nge-chat-tips li::marker { color: rgba(120, 190, 255, 0.55); }
.nge-chat-tips code { font-family: inherit; color: #9fdcff; background: rgba(120, 190, 255, 0.1); border-radius: 3px; padding: 0 3px; word-break: break-all; }
.nge-chat-search-btn--on { color: #9fdcff !important; background: rgba(120, 190, 255, 0.14); }
.nge-chat-search-note { padding: 6px 6px 8px; font-size: 12px; line-height: 1.4; color: rgba(190, 205, 225, 0.75); }
.nge-chat-msg--hit { cursor: pointer; }
.nge-chat-msg--hit:hover { background: rgba(120, 190, 255, 0.09); }
.nge-chat-search-row { align-items: center; }
.nge-chat-search-glyph { flex: 0 0 auto; margin: 0 2px 0 6px; color: #9fdcff; }
.nge-chat-search-input { height: auto; }
.nge-chat-search-x { font-size: 18px; line-height: 1; }
/* Nurro commands and answers are yours alone (Amy 2026-09-30). */
.nge-chat-private { border-left: 2px solid rgba(200, 164, 255, 0.5); padding-left: 6px; }
.nge-chat-private::after {
  content: 'only you';
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 6px;
  font-size: 10px;
  color: #c8a4ff;
  background: rgba(200, 164, 255, 0.12);
  vertical-align: 1px;
}
.nge-chat-online-wrap { position: relative; margin-left: 6px; }
.nge-chat-online {
  padding: 1px 6px; border: 1px solid transparent; border-radius: 6px; background: none;
  font: inherit; font-size: 11px;
  color: rgba(125, 255, 176, 0.85);
  white-space: nowrap;
  cursor: pointer;
}
.nge-chat-online:hover, .nge-chat-online:focus-visible, .nge-chat-online[aria-expanded="true"] {
  border-color: rgba(125, 255, 176, 0.4); background: rgba(125, 255, 176, 0.08); color: #b9ffd6; outline: none;
}
.nge-chat-online-list {
  position: absolute; left: 0; top: calc(100% + 6px); z-index: 30; min-width: 150px; max-width: 240px; max-height: 240px; overflow-y: auto;
  display: flex; flex-direction: column; padding: 5px;
  border: 1px solid rgba(125, 255, 176, 0.28); border-radius: 10px;
  background: linear-gradient(158deg, rgba(15, 18, 24, 0.97), rgba(6, 10, 18, 0.99));
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
}
.nge-chat-online-name {
  display: flex; align-items: center; gap: 7px; padding: 5px 8px; border: 0; border-radius: 6px; background: none;
  font: inherit; font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.nge-chat-online-name:hover, .nge-chat-online-name:focus-visible { background: rgba(255, 255, 255, 0.07); outline: none; }
.nge-chat-online-who { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.nge-chat-online-where { margin-left: auto; padding-left: 10px; flex: 0 0 auto; font-size: 11px; font-weight: 500; color: rgba(255, 255, 255, 0.6); }
.nge-chat-online-dot { width: 7px; height: 7px; border-radius: 50%; background: #7dffb0; box-shadow: 0 0 6px rgba(125, 255, 176, 0.8); flex: 0 0 auto; }
.nge-chat-del {
  visibility: hidden;
  margin-left: 6px;
  padding: 0 4px;
  border: none;
  background: none;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.6;
  vertical-align: middle;
}
.nge-chat-msg:hover .nge-chat-del { visibility: visible; }
.nge-chat-del:hover { opacity: 1; }

.nge-chat-msg-time {
  font-size: 11px;
  color: #556;
  margin-right: 5px;
  flex-shrink: 0;
}
.nge-chat-msg:hover .nge-chat-msg-time { color: #889; }

.nge-chat-msg-trophy { font-size: 12px; margin-right: 1px; }

.nge-chat-msg-name {
  font-weight: 600;
  font-size: 14.5px;
  margin-right: 4px;
}
.nge-chat-msg-name--clickable {
  user-select: text;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  font: inherit;
  font-weight: 600;
  font-size: 14.5px;
  transition: opacity 0.15s;
}
.nge-chat-msg-name--clickable:hover {
  opacity: 0.8;
  text-decoration: underline;
}

.nge-chat-msg-text {
  color: #b0b8c8;
  white-space: pre-wrap;   /* a message keeps the line breaks it was typed with */
  overflow-wrap: anywhere; /* a long word or ID wraps instead of widening the chat */
}

.nge-chat-link {
  color: #4a9eff;
  text-decoration: none;
  word-break: break-all;
  font-size: 14.5px;
}
.nge-chat-link:hover { text-decoration: underline; }

/* Shared segment id: click the id to jump, click ⧉ to copy — and the id text
   itself is selectable so it can be dragged out / copied manually. It used to
   be a <button>, which browsers don't let you select text inside, so a shared
   ID could neither be copied nor (see loadSegment) actually jumped to. */
.nge-chat-seg-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  background: rgba(0, 220, 120, 0.1);
  border: 1px solid rgba(0, 220, 120, 0.25);
  border-radius: 4px;
  transition: background 0.15s, border-color 0.15s;
}
.nge-chat-seg-chip:hover {
  background: rgba(0, 220, 120, 0.2);
  border-color: rgba(0, 220, 120, 0.4);
}
.nge-chat-seg-link {
  color: #80ffc0;
  text-decoration: none; /* a real link now (#153), drawn as before */
  padding: 1px 2px 1px 6px;
  font-size: 12px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  cursor: pointer;
  /* The chat body sets user-select: none; re-enable it here so the id can be
     highlighted and copied by hand. */
  user-select: text;
  -webkit-user-select: text;
}
.nge-chat-seg-link:focus-visible {
  outline: 1px solid rgba(0, 220, 120, 0.7);
  outline-offset: 1px;
}
.nge-chat-seg-copy {
  background: none;
  border: none;
  color: rgba(128, 255, 192, 0.6);
  cursor: pointer;
  font-size: 11px;
  line-height: 1;
  padding: 2px 5px 2px 2px;
}
.nge-chat-seg-copy:hover { color: #80ffc0; background: none; }
/* Announcement message — visually distinct from conversation so it reads as
   something actionable rather than someone talking. */
.nge-chat-announce {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  background: rgba(74, 158, 255, 0.09);
  border-left: 2px solid rgba(74, 158, 255, 0.55);
  border-radius: 4px;
  padding: 3px 6px;
  margin: 2px 0;
  transition: background 0.15s;
}
.nge-chat-announce:hover { background: rgba(74, 158, 255, 0.18); }
/* reactions on an announcement: the picker in the row, the tally on a line of its own */
.nge-chat-announce { flex-wrap: wrap; }
.nge-chat-react-add.nge-chat-react-add--inline { position: relative; top: auto; right: auto; flex: 0 0 auto; }
.nge-chat-react-row--announce { flex: 1 0 100%; margin-top: 3px; }
.nge-chat-announce-text { flex: 1; color: #d6e6ff; }
.nge-chat-announce-hide {
  flex: none; background: none; border: none; padding: 0 2px; margin-left: 2px;
  color: rgba(214, 230, 255, 0.45); font-size: 16px; line-height: 1; cursor: pointer;
}
.nge-chat-announce-hide:hover { color: #fff; }
/* Nurro's line about a notification: Open beside the words, × at the end. */
.nge-chat-note-open { margin-left: 6px; cursor: pointer; }
.nge-chat-note-hide { margin-left: 4px; }
.nge-chat-announce-thumb {
  /* a little more room before the words (Ames 2026-10-24) */
  margin-right: 6px;
  flex: 0 0 auto; width: 46px; height: 46px; object-fit: cover; border-radius: 6px;
  background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(120, 170, 255, 0.3);
}
.nge-chat-announce-cta {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: rgba(150, 190, 245, 0.9);
  white-space: nowrap;
}

/* @mention: click to open that person's profile. Highlighted more strongly
   when it's you being mentioned, so it's noticeable in a busy channel. */
.nge-chat-mention {
  color: #9db8ff;
  background: rgba(74, 158, 255, 0.12);
  border-radius: 3px;
  padding: 0 3px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.nge-chat-mention:hover { background: rgba(74, 158, 255, 0.25); color: #cfe0ff; }
/* Flash when someone @mentions you: an amber ring pulses three times. */
/* A mention no longer rings the whole box (Ames 2026-11-04: "we don't want a
   circle around the box"). The message itself lights up, and a pill pops
   into the header (below). */
.nge-chat-float--mentioned { animation: none; }
.nge-chat-float--mention-waiting { animation: none; }
@keyframes nge-chat-mention-glow {
  0%, 100% { box-shadow: 0 0 0 1px rgba(245, 166, 35, 0.45), 0 0 10px rgba(245, 166, 35, 0.2); }
  50% { box-shadow: 0 0 0 2px rgba(245, 166, 35, 0.8), 0 0 22px rgba(245, 166, 35, 0.45); }
}
/* Messages meant for you: a cyan hologram, a lit bar at the left and faint
   scan lines, fading out by the middle of the row (Ames 2026-11-05: blue
   or cyan instead of yellow, and the gradient need not reach so far).
   Kept faint so the words stay easy to read (Ames 2026-11-20: "this makes
   it a little too hard to read"): no scan lines, and a lighter band. */
.nge-chat-msg--forme {
  background: linear-gradient(90deg, rgba(80, 210, 255, 0.09), rgba(80, 210, 255, 0.025) 30%, transparent 50%);
  box-shadow: inset 3px 0 0 #5fd8ff, inset 6px 0 8px -4px rgba(95, 216, 255, 0.55);
  border-radius: 4px;
}
/* The one that just pinged you arrives with a little flourish: the bar
   draws down, the band fills in, a glint runs across. */
.nge-chat-msg--ping { position: relative; overflow: hidden; animation: nge-chat-ping-band 0.9s cubic-bezier(.2, .9, .3, 1.2) both; }
.nge-chat-msg--ping::before {
  content: ''; position: absolute; left: 0; top: 0; width: 3px; height: 100%;
  background: linear-gradient(180deg, #c8f4ff, #5fd8ff); transform-origin: top;
  animation: nge-chat-ping-bar 0.45s ease-out both;
}
.nge-chat-msg--ping::after {
  content: ''; position: absolute; top: 0; bottom: 0; left: -40%; width: 35%; pointer-events: none;
  background: linear-gradient(100deg, transparent, rgba(190, 245, 255, 0.35), transparent);
  transform: skewX(-18deg); animation: nge-chat-ping-glint 0.9s 0.25s ease-out both;
}
@keyframes nge-chat-ping-band { from { background-color: rgba(90, 210, 255, 0.3); } to { background-color: transparent; } }
@keyframes nge-chat-ping-bar { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes nge-chat-ping-glint { from { left: -40%; } to { left: 120%; } }
@media (prefers-reduced-motion: reduce) {
  .nge-chat-msg--ping, .nge-chat-msg--ping::before, .nge-chat-msg--ping::after { animation: none; }
  .nge-chat-mentioned-by, .nge-chat-mentioned-by::before, .nge-chat-mentioned-at { animation: none !important; }
}
@keyframes nge-chat-mention-flash {
  0%, 100% { box-shadow: 0 0 0 1px rgba(245, 166, 35, 0.25), 0 0 0 rgba(245, 166, 35, 0); }
  50% { box-shadow: 0 0 0 2px rgba(245, 166, 35, 0.95), 0 0 28px rgba(245, 166, 35, 0.55); }
}
/* The pill: pops in with a bounce and a burst of sparks, then breathes
   softly until you look. Clicking it goes to the message. */
.nge-chat-mentioned-by {
  position: relative;
  display: inline-flex; align-items: center; gap: 4px;
  margin-left: 8px;
  padding: 2px 9px 2px 3px;
  border: 0; border-radius: 999px;
  font: 700 10.5px/1.3 inherit;
  color: #2a1a00;
  background: linear-gradient(135deg, #ffe28a, #f5b13d);
  box-shadow: 0 2px 8px rgba(245, 170, 50, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  white-space: nowrap; cursor: pointer;
  animation: nge-chat-pill-pop 0.55s cubic-bezier(.2, 1.6, .4, 1) both, nge-chat-pill-breathe 2.6s 0.8s ease-in-out infinite;
}
.nge-chat-mentioned-by:hover { filter: brightness(1.06); transform: translateY(-1px); }
.nge-chat-mentioned-at {
  display: inline-flex; align-items: center; justify-content: center;
  width: 15px; height: 15px; border-radius: 50%;
  background: #2a1a00; color: #ffd36b; font-size: 10px; line-height: 1;
  animation: nge-chat-at-spin 0.6s 0.1s ease-out both;
}
/* sparks: a ring of dots that bursts out once */
.nge-chat-mentioned-by::before {
  content: ''; position: absolute; left: 10px; top: 50%; width: 4px; height: 4px; margin: -2px; border-radius: 50%;
  pointer-events: none; opacity: 0;
  box-shadow: 0 -12px #ffd36b, 10px -7px #ffb84d, 12px 4px #ffe28a, 4px 12px #ffd36b, -7px 10px #ffb84d, -12px 0 #ffe28a, -8px -9px #ffd36b;
  animation: nge-chat-pill-sparks 0.7s 0.15s ease-out both;
}
@keyframes nge-chat-pill-pop {
  0% { transform: scale(0.3); opacity: 0; }
  60% { transform: scale(1.12); opacity: 1; }
  80% { transform: scale(0.96); }
  100% { transform: scale(1); }
}
@keyframes nge-chat-pill-breathe {
  0%, 100% { box-shadow: 0 2px 8px rgba(245, 170, 50, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.6); }
  50% { box-shadow: 0 2px 14px rgba(245, 170, 50, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.6); }
}
@keyframes nge-chat-at-spin { from { transform: rotate(-200deg) scale(0.4); } to { transform: none; } }
@keyframes nge-chat-pill-sparks {
  0% { opacity: 1; transform: scale(0.3); }
  100% { opacity: 0; transform: scale(1.5); }
}
.nge-chat-mention--me {
  color: #ffe6a8;
  background: rgba(245, 166, 35, 0.2);
  font-weight: 600;
}
.nge-chat-mention--me:hover { background: rgba(245, 166, 35, 0.32); color: #fff2cf; }
.nge-chat-mention:focus-visible { outline: 1px solid rgba(74, 158, 255, 0.7); outline-offset: 1px; }

/* Which segmentation the id belongs to — a bare root ID is ambiguous without it. */
.nge-chat-seg-ds {
  color: rgba(128, 255, 192, 0.55);
  font-size: 10px;
  padding: 0 2px;
  white-space: nowrap;
  user-select: none;
}

.nge-chat-segwarn {
  margin: 4px 6px;
  padding: 7px 9px;
  background: rgba(245, 166, 35, 0.1);
  border: 1px solid rgba(245, 166, 35, 0.3);
  border-radius: 6px;
  font-size: 11.5px;
  color: #f0d0a0;
}
.nge-chat-segwarn-text { line-height: 1.35; }
.nge-chat-segwarn-text strong { color: #ffd9a3; font-weight: 600; }
.nge-chat-segwarn-actions { display: flex; gap: 6px; margin-top: 6px; }
.nge-chat-segwarn-go,
.nge-chat-segwarn-no {
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 5px;
  padding: 2px 8px;
  font-size: 11px;
  cursor: pointer;
}
.nge-chat-segwarn-go { color: #ffc98a; border-color: rgba(245, 166, 35, 0.5); }
.nge-chat-segwarn-go:hover { background: rgba(245, 166, 35, 0.18); }
.nge-chat-segwarn-no { color: #99a; }
.nge-chat-segwarn-no:hover { background: rgba(255, 255, 255, 0.06); }

/* System messages */
.nge-chat-sys {
  font-size: 12.5px;
  color: #6a7282;
  font-style: italic;
  padding: 1px 4px;
}
.nge-chat-sys--warn { color: #c08030; }
.nge-chat-me b { font-weight: 600; color: #8b97ad; }
/* an achievement line: quiet like the other asides, but upright, with its art, and clickable */
.nge-chat-ach {
  display: flex; align-items: center; gap: 7px;
  font-style: normal; color: #9aa6ba; cursor: pointer; border-radius: 4px;
  transition: background 0.15s ease, color 0.15s ease;
}
.nge-chat-ach:hover, .nge-chat-ach:focus-visible { background: rgba(255, 255, 255, 0.05); color: #dce6f5; outline: none; }
.nge-chat-ach b { font-weight: 600; color: #c9d4e6; }
.nge-chat-ach--building .nge-chat-ach-name { color: #ffd08a; }
.nge-chat-ach--exploration .nge-chat-ach-name { color: #90fff2; }
.nge-chat-ach--quests .nge-chat-ach-name { color: #7dffa8; }
.nge-chat-ach--special .nge-chat-ach-name { color: #b9c8ff; }
.nge-chat-ach-star { width: 22px; text-align: center; color: #b9c8ff; flex: 0 0 auto; }
.nge-chat-ach-art { width: 22px; height: 22px; object-fit: contain; flex: 0 0 auto; }
.nge-chat-ach-why { font-size: 11px; color: #6a7282; margin-left: 3px; white-space: nowrap; }
/* Reactions on an achievement line: React shows on hover, the tally sits on
   its own line under it (report 462). */
.nge-chat-ach { flex-wrap: wrap; }
.nge-chat-ach-text { flex: 1; min-width: 0; }
.nge-chat-ach:hover .nge-chat-react-plus, .nge-chat-ach:focus-within .nge-chat-react-plus { opacity: 1; }
.nge-chat-react-row--ach { padding-left: 29px; margin-top: 1px; }

/* Time separator */
.nge-chat-time-sep {
  text-align: center;
  padding: 3px 0;
}
.nge-chat-time-sep span {
  font-size: 11.5px;
  color: #6a7282;
  padding: 0 6px;
}

/* New messages banner */
.nge-chat-new-banner {
  position: absolute;
  bottom: 32px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(74, 158, 255, 0.8);
  color: #fff;
  font-size: 9px;
  font-weight: 700;
  padding: 2px 10px;
  border-radius: 8px;
  cursor: pointer;
  z-index: 5;
}
.nge-chat-new-banner:hover { background: rgba(74, 158, 255, 1); }

.nge-chat-banner-enter-active { transition: opacity 0.15s; }
.nge-chat-banner-leave-active { transition: opacity 0.12s; }
.nge-chat-banner-enter-from,
.nge-chat-banner-leave-to { opacity: 0; }

/* ── Input ── */
.nge-chat-input-wrap {
  padding: 4px 4px;
  flex-shrink: 0;
  background: rgba(8, 10, 20, 0.92);
  border-top: 1px solid rgba(100, 180, 255, 0.08);
}

.nge-chat-input {
  width: 100%;
  background: rgba(20, 24, 40, 0.9);
  border: 1px solid rgba(100, 180, 255, 0.15);
  border-radius: 4px;
  padding: 6px 8px;
  color: #e0e4ec;
  font-size: 14.5px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.12s;
  box-sizing: border-box;
  display: block;
  resize: none;
  line-height: 1.35;
  max-height: 96px;  /* about five lines, then it scrolls */
  overflow-y: auto;
  /* No scrollbar (Ames 2026-10-05): the box grows to fit, so a bar with its
     arrows only got in the way. Past five lines it still scrolls, by wheel,
     arrow keys or the caret. */
  scrollbar-width: none;
}
.nge-chat-input::-webkit-scrollbar { display: none; }
.nge-chat-input:focus { border-color: rgba(74, 158, 255, 0.3); }
.nge-chat-input--over, .nge-chat-input--over:focus { border-color: rgba(255, 110, 110, 0.55); }
.nge-chat-count { flex-shrink: 0; font-size: 12px; font-weight: 600; color: #8797ad; font-variant-numeric: tabular-nums; }
.nge-chat-count--over { color: #ff8a8a; }

/* ── Nurro's daily leaders card ── */
.nge-chat-daily {
  margin: 6px 2px;
  padding: 9px 10px 8px;
  border-radius: 10px;
  background:
    linear-gradient(180deg, rgba(245, 196, 80, 0.10), rgba(245, 196, 80, 0.02) 55%),
    rgba(10, 14, 26, 0.85);
  border: 1px solid rgba(245, 196, 80, 0.32);
  box-shadow: 0 0 14px rgba(245, 196, 80, 0.08), inset 0 1px 0 rgba(255, 230, 170, 0.08);
}
.nge-chat-daily:hover { background:
    linear-gradient(180deg, rgba(245, 196, 80, 0.13), rgba(245, 196, 80, 0.03) 55%),
    rgba(10, 14, 26, 0.9); }
.nge-chat-daily-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.nge-chat-daily-nurro { width: 20px; height: 20px; object-fit: contain; }
.nge-chat-daily-title {
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #ffd27a;
}
.nge-chat-daily-sub { margin-left: auto; font-size: 10.5px; color: rgba(255, 220, 150, 0.55); }
.nge-chat-daily-cols { display: flex; flex-wrap: wrap; gap: 6px 14px; }
.nge-chat-daily-col { flex: 1 1 110px; min-width: 0; }
.nge-chat-daily-label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #8fb4dc;
  margin-bottom: 2px;
}
.nge-chat-daily-row { display: flex; align-items: center; gap: 5px; font-size: 13px; line-height: 1.55; }
.nge-chat-daily-medal { font-size: 12px; width: 16px; text-align: center; flex-shrink: 0; }
.nge-chat-daily-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #e8eef8;
  cursor: pointer;
}
.nge-chat-daily-name:hover { color: #fff; text-decoration: underline; }
.nge-chat-daily-n {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #ffd27a;
}
.nge-chat-daily-empty { font-size: 12.5px; color: #c9d6e8; }

/* ── Nurro ── */
.nge-chat-nurro-name {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  font-weight: 600;
  color: #7ee8ff;
  cursor: pointer;
  vertical-align: bottom;
}
.nge-chat-nurro-name:hover { text-decoration: underline; }
.nge-chat-nurro-name img { width: 18px; height: 18px; object-fit: contain; }
.nge-chat-bot-tag.nge-chat-nurro-tag { background: #7ee8ff; color: #04202a; }

/* ── nkem_test ── */
.nge-chat-bot-name {
  color: #c79bff;
  font-weight: 600;
  cursor: help;
}
.nge-chat-bot-tag {
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 3px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  vertical-align: 1px;
  color: #1a0f2a;
  background: #c79bff;
}
.nge-chat-bot-text { color: #e8d9ff; font-weight: 600; }
.nge-chat-bot-lang {
  margin-left: 6px;
  font-size: 11px;
  color: rgba(199, 155, 255, 0.65);
}

/* ── History header ── */
.nge-chat-history-top {
  text-align: center;
  padding: 4px 0 6px;
  font-size: 11px;
  color: #667;
}
.nge-chat-history-btn {
  background: rgba(74, 158, 255, 0.08);
  border: 1px solid rgba(74, 158, 255, 0.2);
  color: #9cc8ff;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 11px;
  cursor: pointer;
}
.nge-chat-history-btn:hover:not(:disabled) { background: rgba(74, 158, 255, 0.18); }
.nge-chat-history-btn:disabled { opacity: 0.6; cursor: default; }

/* ── Mention bell ── */
/* Same quiet grey as the other header buttons (Ames 2026-10-02: too bright);
   on is a touch lighter, never a white glow. */
.nge-chat-bell-btn { display: inline-flex; align-items: center; padding: 2px 4px; }
.nge-chat-bell-btn--on { color: #8797ad; }

/* ── @ autocomplete ── */
.nge-chat-input-wrap { position: relative; }
.nge-chat-mention-menu {
  position: absolute;
  left: 4px;
  right: 4px;
  bottom: calc(100% + 2px);
  display: flex;
  flex-direction: column;
  background: rgba(10, 16, 30, 0.98);
  border: 1px solid rgba(74, 158, 255, 0.3);
  border-radius: 6px;
  padding: 3px;
  z-index: 5;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
}
.nge-chat-mention-opt {
  display: flex;
  align-items: center;
  gap: 7px;
  text-align: left;
  background: none;
  border: none;
  color: #cfe0ff;
  font: inherit;
  font-size: 13px;
  padding: 4px 8px;
  border-radius: 4px;
  cursor: pointer;
}
.nge-chat-mention-opt--active { background: rgba(74, 158, 255, 0.2); color: #fff; }
.nge-chat-mention-dot { width: 7px; height: 7px; border-radius: 50%; background: #445; flex-shrink: 0; }
.nge-chat-mention-dot--on { background: #4ad07a; box-shadow: 0 0 6px rgba(74, 208, 122, 0.7); }

/* ── Share my view ── */
.nge-chat-input-row { display: flex; align-items: flex-end; gap: 4px; }
.nge-chat-input-row .nge-chat-input { flex: 1; min-width: 0; }
.nge-chat-share { position: relative; flex-shrink: 0; }
/* Dimmed to the input row's tone, and centred in its square (Ames 2026-10-02). */
.nge-chat-share-pin { display: block; color: rgba(170, 190, 215, 0.75); transition: color 0.15s; }
.nge-chat-share-btn:hover:not(:disabled) .nge-chat-share-pin { color: rgba(205, 222, 240, 0.95); }
.nge-chat-share-btn {
  width: 30px;
  height: 30px;
  border-radius: 4px;
  border: 1px solid rgba(100, 180, 255, 0.15);
  background: rgba(20, 24, 40, 0.9);
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
.nge-chat-share-btn:hover:not(:disabled) { border-color: rgba(74, 158, 255, 0.5); }
.nge-chat-share > .nge-chat-share-btn { display: flex; align-items: center; justify-content: center; padding: 0; }
.nge-chat-share-btn:disabled { opacity: 0.4; cursor: default; }.nge-chat-emoji { position: relative; flex: 0 0 auto; margin-left: 4px; }
.nge-chat-pumpkin-btn { flex: 0 0 auto; margin-left: 4px; display: flex; align-items: center; justify-content: center; padding: 0; }
.nge-chat-pumpkin-btn.off { filter: grayscale(1); opacity: 0.55; }
.nge-chat-bulb { display: block; filter: drop-shadow(0 0 3px rgba(77, 255, 154, 0.85)); }
.nge-chat-pumpkin-btn.off .nge-chat-bulb { filter: none; }
.nge-chat-emoji-grid {
  position: fixed;
  display: grid;
  grid-template-columns: repeat(8, 30px);
  gap: 2px;
  padding: 6px;
  background: rgba(10, 16, 30, 0.98);
  border: 1px solid rgba(74, 158, 255, 0.3);
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
  z-index: 10000;
}
.nge-chat-emoji-grid button {
  width: 30px; height: 30px;
  border: none; border-radius: 6px;
  background: none; cursor: pointer;
  font-size: 18px; line-height: 1;
}
.nge-chat-emoji-grid button:hover { background: rgba(74, 158, 255, 0.18); }
.nge-chat-share-menu {
  position: absolute;
  left: 0;
  bottom: calc(100% + 4px);
  display: flex;
  flex-direction: column;
  background: rgba(10, 16, 30, 0.98);
  border: 1px solid rgba(74, 158, 255, 0.3);
  border-radius: 6px;
  padding: 3px;
  z-index: 6;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
}
.nge-chat-share-menu button {
  background: none;
  border: none;
  color: #cfe0ff;
  font: inherit;
  font-size: 13px;
  text-align: left;
  padding: 5px 9px;
  border-radius: 4px;
  cursor: pointer;
}
.nge-chat-share-menu button:hover { background: rgba(74, 158, 255, 0.2); color: #fff; }
.nge-chat-share-error {
  font-size: 12px;
  color: #ffb3b3;
  padding: 2px 4px 4px;
  cursor: pointer;
}
.nge-chat-view-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin: 0 2px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid rgba(74, 158, 255, 0.4);
  background: rgba(74, 158, 255, 0.12);
  color: #9cc8ff;
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.nge-chat-view-chip:hover { background: rgba(74, 158, 255, 0.25); color: #fff; }
.nge-chat-view-chip { text-decoration: none; }
.nge-chat-pending-view { display: flex; align-items: center; gap: 8px; padding: 2px 6px 5px; }
.nge-chat-view-chip--pending { cursor: default; margin: 0; }
.nge-chat-view-chip--pending:hover { background: rgba(74, 158, 255, 0.12); color: #9cc8ff; }
.nge-chat-pending-x { border: 0; background: none; color: inherit; font: inherit; font-size: 15px; line-height: 1; padding: 0 0 0 4px; cursor: pointer; }
.nge-chat-pending-x:hover { color: #fff; }
.nge-chat-pending-hint { font-size: 12px; color: #8fa3bd; }
.nge-chat-join-chip { border-color: rgba(93, 255, 160, 0.45); background: rgba(93, 255, 160, 0.12); color: #9fe8c0; }
.nge-chat-join-chip:disabled { opacity: 0.6; cursor: default; }
.nge-chat-join-note { font-size: 12px; color: #ffd08a; padding: 2px 10px; }
.nge-chat-shot { display: block; margin: 4px 0 2px; }
.nge-chat-shot img {
  display: block;
  max-width: 100%;
  max-height: 140px;
  border-radius: 4px;
  border: 1px solid rgba(74, 158, 255, 0.25);
}

/* ── Replies ── */
.nge-chat-quote {
  display: flex; align-items: baseline; gap: 5px; width: 100%; min-width: 0;
  margin: 0 0 1px; padding: 1px 6px 1px 7px; box-sizing: border-box;
  background: rgba(74, 158, 255, 0.06); border: 0; border-left: 2px solid rgba(74, 158, 255, 0.45); border-radius: 0 4px 4px 0;
  font: inherit; font-size: 0.86em; color: #8fa3bd; text-align: left; cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
button.nge-chat-quote:hover { background: rgba(74, 158, 255, 0.13); border-left-color: #4a9eff; }
.nge-chat-quote--gone { cursor: default; opacity: 0.7; }
.nge-chat-quote-arrow { flex: none; color: #6fb1ff; }
.nge-chat-quote-name { flex: none; font-weight: 600; color: #b8c9de; }
.nge-chat-quote-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nge-chat-msg--flash { animation: nge-chat-msg-flash 1.6s ease-out; border-radius: 4px; }
@keyframes nge-chat-msg-flash { 0% { background: rgba(74, 158, 255, 0.28); box-shadow: 0 0 0 1px rgba(74, 158, 255, 0.55); } 100% { background: transparent; box-shadow: 0 0 0 1px transparent; } }
.nge-chat-replying {
  display: flex; align-items: center; gap: 6px; margin: 0 0 4px; padding: 3px 6px 3px 8px;
  background: rgba(74, 158, 255, 0.08); border-left: 2px solid #4a9eff; border-radius: 0 4px 4px 0;
  font-size: 12px; color: #9fb3cc;
}
.nge-chat-replying-text { flex: 1; min-width: 0; display: flex; gap: 6px; overflow: hidden; white-space: nowrap; }
.nge-chat-replying-text b { color: #dbe7f5; font-weight: 600; }
.nge-chat-replying-x { flex: none; background: none; border: 0; color: #8fa3bd; font-size: 15px; line-height: 1; cursor: pointer; padding: 0 2px; }
.nge-chat-replying-x:hover { color: #fff; }
.nge-chat-float--quiet .nge-chat-replying { display: none; }

/* ── Reactions ── */
.nge-chat-msg { position: relative; }
.nge-chat-react-add { position: absolute; top: 1px; right: 2px; display: flex; gap: 3px; user-select: none; -webkit-user-select: none; }
/* The hover buttons used to sit ON the first line of the message and hid its
   last words (Ames 2026-10-10). They ride on the message's top edge now, in
   the gap above its text, as one small bar. The inline variant (announcement
   cards, where they have their own place in the row) is unchanged. */
.nge-chat-react-add:not(.nge-chat-react-add--inline) { top: -13px; right: 6px; gap: 2px; z-index: 3; }
/* The first message has nothing above it to ride on. */
.nge-chat-messages-inner > .nge-chat-msg:first-child > .nge-chat-react-add:not(.nge-chat-react-add--inline) { top: 1px; }
/* Put away while chat text is being selected, so they never cover a word. */
.nge-chat-selecting .nge-chat-react-add:not(:has(.nge-chat-react-plus--open)) { visibility: hidden; pointer-events: none; }
.nge-chat-reply-btn { font-size: 12px; }
.nge-chat-react-plus {
  opacity: 0;
  background: rgba(20, 26, 44, 0.95);
  border: 1px solid rgba(74, 158, 255, 0.25);
  color: #9cc8ff;
  border-radius: 999px;
  font-size: 11px;
  padding: 0 6px;
  line-height: 18px;
  cursor: pointer;
  transition: opacity 0.12s;
}
.nge-chat-msg:hover .nge-chat-react-plus,
.nge-chat-react-plus--open { opacity: 1; }
.nge-chat-react-picker {
  position: absolute;
  right: calc(100% + 4px);
  top: -4px;
  display: flex;
  gap: 1px;
  background: rgba(10, 16, 30, 0.98);
  border: 1px solid rgba(74, 158, 255, 0.3);
  border-radius: 999px;
  padding: 2px 4px;
  z-index: 6;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
}
.nge-chat-react-picker.nge-chat-react-picker--placed { position: fixed; right: auto; z-index: 10000; }
.nge-chat-react-picker button {
  background: none;
  border: none;
  font-size: 17px;
  line-height: 1;
  padding: 3px;
  border-radius: 50%;
  cursor: pointer;
  transition: transform 0.1s;
}
.nge-chat-react-picker button:hover { transform: scale(1.25); background: rgba(74, 158, 255, 0.15); }
/* "+": the longer list, in a small grid under the quick row. */
.nge-chat-react-picker .nge-chat-react-more-btn { font-size: 15px; font-weight: 700; color: #9fc4ff; width: 23px; }
.nge-chat-react-picker .nge-chat-react-more-btn--open { background: rgba(74, 158, 255, 0.22); }
.nge-chat-react-more {
  position: fixed; z-index: 100001;
  display: grid; grid-template-columns: repeat(8, 27px); gap: 1px; padding: 5px;
  background: rgba(10, 16, 30, 0.98); border: 1px solid rgba(74, 158, 255, 0.3); border-radius: 10px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
}
.nge-chat-react-more button {
  background: none; border: none; font-size: 17px; line-height: 1; cursor: pointer; transition: transform 0.1s;
}
.nge-chat-react-more button:hover { transform: scale(1.25); background: rgba(74, 158, 255, 0.15); }
.nge-chat-react-more button { width: 27px; height: 27px; padding: 0; border-radius: 6px; }
.nge-chat-react-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
/* The Pyr gem reaction: a picture the size of the emoji beside it. */
.nge-chat-gem { width: 1.15em; height: 1.15em; object-fit: contain; vertical-align: -0.2em; pointer-events: none; }
.nge-chat-react {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  line-height: 20px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: #cfd8e8;
  font-size: 13px;
  cursor: pointer;
}
.nge-chat-react span { font-size: 11px; color: #9ab; }
.nge-chat-react:hover { border-color: rgba(74, 158, 255, 0.45); }
.nge-chat-react--mine { border-color: rgba(74, 158, 255, 0.6); background: rgba(74, 158, 255, 0.18); }
.nge-chat-react--mine span { color: #cfe0ff; }
.nge-chat-input::placeholder { color: #556; }
.nge-chat-input:disabled { opacity: 0.3; }

/* Empty state */
.nge-chat-empty {
  text-align: center;
  padding: 20px 8px;
  color: #889;
  font-size: 13.5px;
  font-style: italic;
}
/* The cut/merge bar is open: clear it. */
body.nge-tool-bar-open .nge-chat-float { bottom: calc(36px + var(--nge-tool-bar-h, 66px) + var(--nge-bottom-bar, 0px)); }
</style>
