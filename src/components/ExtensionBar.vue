<script setup lang="ts">
import { activateGrapheneTool as activateTool } from '../widgets/graphene_tool_utils';
import { takeTurn, quietArrival } from '../util/popup_queue';
import { QUIET_TEST_HOST } from '../util/test_host';
import { playIntro, replayMicronsJump, jumpToIntroStep } from '../util/intro_tour';
import { play, playLabel, choosePlay, startPlay, pressPlay, offersChoice, stopPlay } from '../util/play';
import {computed, onMounted, onUnmounted, ref, watch} from "vue";
import VolumesOverlay from "components/VolumesOverlay.vue";
import DropdownList from "components/DropdownList.vue";
import UserProfilePanel from "components/UserProfilePanel.vue";
import LeaderboardPanel from "components/LeaderboardPanel.vue";
import DatasetStatsPanel from "components/DatasetStatsPanel.vue";
import SettingsPanel from "components/SettingsPanel.vue";
import AnnotationPanel from "components/AnnotationPanel.vue";
import LoginModal from "components/LoginModal.vue";
import ProofreadingQueuePanel from "components/ProofreadingQueuePanel.vue";
import CommandPalette from "components/CommandPalette.vue";
import AchievementToast from "components/AchievementToast.vue";
import CommunityMilestone from "components/CommunityMilestone.vue";
import PlayTakeover from "components/PlayTakeover.vue";
import ActivityFeedPanel from "components/ActivityFeedPanel.vue";
import AccessRequestPanel from "components/AccessRequestPanel.vue";
import AccessReviewBar from "components/AccessReviewBar.vue";
import HuntPlacesBox from "components/HuntPlacesBox.vue";
import HuntReportCard from "components/HuntReportCard.vue";
import BuildQueueCard from "components/BuildQueueCard.vue";
import HelpBuildBox from "components/HelpBuildBox.vue";
import { buildState, startBuildWatch, openHelpBuild } from '../hunt_build';
import TestReviewBar from "components/TestReviewBar.vue";
import TestQueueCard from "components/TestQueueCard.vue";
import CellLibraryPanel from "components/CellLibraryPanel.vue";
import ChatPanel from "components/ChatPanel.vue";
import PlayButton from "components/PlayButton.vue";
import RaceTheLabCard from "components/RaceTheLabCard.vue";
import RaceAwards from "components/RaceAwards.vue";
import RaceCheer from "components/RaceCheer.vue";
import AssistantDock from "components/AssistantDock.vue";
import { runSpotlight } from "../assistant/spotlight";
import { showDefaultCell } from "../widgets/widget_utils";
import BatchProcessorPanel from "components/BatchProcessorPanel.vue";
import TagModePanel from "components/TagModePanel.vue";
import HighlightModePanel from "components/HighlightModePanel.vue";
import TeamPanel from "components/TeamPanel.vue";
import VersionNotice from "components/VersionNotice.vue";
import SegmentMarksPrompt from './SegmentMarksPrompt.vue';
import RetinaModePrompt from './RetinaModePrompt.vue';
import TwoDTools from './TwoDTools.vue';
import DatasetTransition from "components/DatasetTransition.vue";
import FlightMode from "components/FlightMode.vue";
import PhotoMode from "components/PhotoMode.vue";
import PyrArcade from "components/PyrArcade.vue";
import LabMeetingShow from "components/LabMeetingShow.vue";
import { LAB_MEETING_FOR_PLAYERS } from "../util/lab_meeting_stats";
import { IS_LIVE_SITE } from "../util/toolbar_staging";
import {celebrateSpecialDay} from "../util/special_days";
import { ARCADE_ENABLED } from "../util/arcade";
import { SIGNAL_HREF, SIGNAL_OPEN } from "../util/signal_controller";
import { isShowcaseHash, showcaseOpened } from "../showcase";
import { mintShortStateLink } from "../util/state_link";
import { fullViewUrl } from "../util/local_view";
import FeedbackModal from "components/FeedbackModal.vue";
import { installShotKey, QUICK_SHOT_EVENT } from "../util/report_capture";
import NurroProfile from "components/NurroProfile.vue";
import NotificationFeedPanel from "components/NotificationFeedPanel.vue";
import HuntPanel from "components/HuntPanel.vue";
import HuntGemFx from "components/HuntGemFx.vue";
import HuntBegins from "components/HuntBegins.vue";
import BlackFridayBanner from "components/BlackFridayBanner.vue";
import HolidayLights from "components/HolidayLights.vue";
import HuntOpening from "components/HuntOpening.vue";
import { huntState, loadHunts, featuredHunt, phaseNow, countdown, takeHuntAfterSwitch, goToHunt, startGemWatch, openTestHunt, clockParts } from '../hunt';
import DatasetSelectorPanel from "components/DatasetSelectorPanel.vue";
import BetaGate from "components/BetaGate.vue";
import PrinciplesGate from "components/PrinciplesGate.vue";
import { betaGate } from "../beta_gate";
import ScreenshotDialog from "components/ScreenshotDialog.vue";
import StreakChip from "components/StreakChip.vue";
import { undelete, undeleteCount } from "../util/undelete";
import { lantern, toggleLantern } from "../util/lantern";
import LanternBar from "./LanternBar.vue";
import RadioPlayer from "components/RadioPlayer.vue";
import UsernamePrompt from "components/UsernamePrompt.vue";
import TutorialSurvey from "components/TutorialSurvey.vue";
import MobileWelcome from "components/MobileWelcome.vue";
import MobileTour from "components/MobileTour.vue";
import {hideMobileWelcomeRef, isMobileRef, mobileWelcomeOpenRef} from '../util/mobile';
import neuronIcon from '../../static/badges/pyr/neuron-icon-white.png';
import pyrIcon from '../../static/badges/pyr/pyr-icon.png';

import {loginSession, useLoginStore, useVolumesStore, useUserStatsStore, useSegmentAnnotationStore, useHelpRequestStore, useProofreadingQueueStore, useProofreadingBackendStore, useUserPreferencesStore, useDropdownListStore, useChatStore, useLayersStore} from '../store';
import {currentSegLayerName, datasetDisplayName, datasetAbbrev, datasetSpeciesIcon, findDatasetBySegName, findDatasetByCanonical, canonicalDataset} from '../datasets';
import { transitionDone } from '../util/dataset_transition';
import {FLY_TREE_VIEW, MENORAH_VIEW, TREE_VIEW} from '../util/neuron_lights';
import {FOREST_OPEN, FOREST_VIEW} from '../util/forest';
import ForestBar from './ForestBar.vue';
import MenorahBar from './MenorahBar.vue';
import TreeDoorPrompt from './TreeDoorPrompt.vue';
import TreeInfoBox from './TreeInfoBox.vue';
import {useTutorialStore} from '../store-pyr';
import {storeToRefs as storeToRefsAnnot} from 'pinia';
import {storeToRefs} from 'pinia';

import logoImage from '../CaveLogo-clear.png';

const login = useLoginStore();
const tutorialStore = useTutorialStore();
const dropdownStore = useDropdownListStore();

/** Sync the first valid login session to Supabase so userId is set.
 *  Also captures the user's CAVE numeric id (cave_user_id) for the
 *  leaderboard's completions metric — see store.captureCaveUserId.
 *  CAVE token may not be present on first sync (initial load before user
 *  authenticates with daf-apis), so we run captureCaveUserId on every
 *  middleauthlogin event; the function itself is idempotent. */
async function syncFirstSession() {
  const session = login.sessions.find(s => s.status === undefined);
  if (session?.email) {
    const backend = useProofreadingBackendStore();
    if (!backend.userId) {
      await backend.syncUser(session.email, session.name || session.email.split('@')[0]);
      await backend.loadUserStats();
    }
    // Idempotent — early-returns if cave_user_id is already stored or
    // the daf-apis bearer token isn't available yet.
    backend.captureCaveUserId();
  }
}

// Merge and Cut start through the practice-cell gate in tutorial-3.ts.
// (Templates cannot reach `document`, so the dispatch lives here.)
function startTutorial(id: number) {
  document.dispatchEvent(new CustomEvent('nge:tutorial-start', { detail: { id } }));
}

// Toolbar icon click animations: .nge-pop for 0.8 s (styles above the
// burger's). Added on pointerdown so it plays even when the click opens a
// window that covers the bar.
document.addEventListener('pointerdown', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest?.('#extensionBar .nge-icon-btn, #extensionBar #ngFarRight > .neuroglancer-icon') as HTMLElement | null;
  if (!btn || e.button !== 0) return;
  btn.classList.remove('nge-pop');
  void btn.offsetWidth;
  btn.classList.add('nge-pop');
  setTimeout(() => btn.classList.remove('nge-pop'), 800);
}, true);

// Burger bounce on click (Ames 2026-09-29). Restart the animation each time.
document.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest?.('#hamburger > button');
  const svg = btn?.querySelector('svg.nge-burger');
  if (!svg) return;
  svg.classList.remove('nge-burger--bounce');
  void (svg as unknown as HTMLElement).getBoundingClientRect();
  svg.classList.add('nge-burger--bounce');
}, true);
document.addEventListener('animationend', (e) => {
  const t = e.target as Element | null;
  if (t?.classList?.contains('nge-burger--bounce') && e.animationName === 'nge-bb-hop') t.classList.remove('nge-burger--bounce');
}, true);

// Merger Sandbox examples (src/merger-sandbox.ts).
import { SANDBOX_CELLS, EXTENSION_CELLS } from '../practice_pools';
import { sandboxDone } from '../merger-sandbox';
import { extensionDone } from '../extension-sandbox';
// The Proofreading Test (src/proofreading-test.ts): listed once the server
// says a test is open; its line says passed or in use.
import { testStatus } from '../proofreading-test';
function startProofreadingTest() { document.dispatchEvent(new CustomEvent('nge:test-start')); }
// A check mark beside each tutorial already finished (Nseraf #575: "Only
// other way to know if you've done a tutorial is to check your profile").
// Read when the menu opens, so a tutorial just finished shows at once.
import { finished as finishedTutorials } from '../util/play_training';
const tutorialsDone = ref<Set<number>>(new Set());
function refreshTutorialsDone() {
  void finishedTutorials([1, 3, 5, 15, 2, 14]).then(d => { tutorialsDone.value = d; }).catch(() => { /* no marks */ });
}
watch(() => dropdownStore.activeDropdowns['extension-bar-right'], open => { if (open) refreshTutorialsDone(); });
const sandboxCut = computed(() => SANDBOX_CELLS.filter(c => sandboxDone.value.includes(c.id)).length);
function startNextSandbox() { document.dispatchEvent(new CustomEvent('nge:sandbox-next')); }
// Extension Sandbox (extension-sandbox.ts), the same way.
const extensionFinished = computed(() => EXTENSION_CELLS.filter(c => extensionDone.value.includes(c.id)).length);
function startNextExtension() { document.dispatchEvent(new CustomEvent('nge:extsandbox-next')); }
import { myAccess, loadMyAccess, accessStatusLabel, resumeReview, reviewRequestById } from '../access_request';
import { datasetAccess } from '../util/dataset_access';
const accessLabel = computed(() => datasetAccess('stroeh-mouse-retina') === 'edit' ? 'you have it' : accessStatusLabel(myAccess.value));
// Where the player's request stands, for the menu line: asked once a session
// is known, quietly (a failure only leaves the line without a status).
watch(() => login.sessions.length, n => { if (n && !myAccess.value) loadMyAccess().catch(() => {}); }, { immediate: true });

function closeHamburger() {
  dropdownStore.activeDropdowns['extension-bar-right'] = undefined;
}

/** Pyr-icon click: bypass the browser cache so a freshly-deployed bundle
 *  is picked up without the user hunting for Ctrl+F5. The standard
 *  `location.reload()` API stopped accepting `forceReload` years ago, so
 *  we cache-bust by appending a timestamp to the URL. */
function hardRefresh() {
  const url = new URL(window.location.href);
  url.searchParams.set('_r', Date.now().toString());
  window.location.replace(url.toString());
}
window.addEventListener("middleauthlogin", () => {
  login.update().then(syncFirstSession);
});

// Also sync on initial load (user may already be logged in)
login.update().then(syncFirstSession);

const validLogins = computed(() => login.sessions.filter(x => x.status === undefined));
const invalidLogins = computed(() => login.sessions.filter(x => x.status !== undefined));

const {volumes} = useVolumesStore();

const shareCopied = ref(false);
let shareCopiedTimer: ReturnType<typeof setTimeout> | null = null;
const showScreenshotDialog = ref(false);

/** Share-toast button handlers. The toast normally fades after 2.5s; clicking
 *  any of these cancels the fade, hides the toast immediately, and triggers
 *  the secondary flow. */
function dismissShareToast() {
  if (shareCopiedTimer) {
    clearTimeout(shareCopiedTimer);
    shareCopiedTimer = null;
  }
  shareCopied.value = false;
}
function shareActionScreenshot() {
  dismissShareToast();
  showScreenshotDialog.value = true;
}
function shareActionPhoto() {
  dismissShareToast();
  showPhotoMode.value = true;
}
/** A link to this view that works anywhere: the page address is only a code
 *  for a view kept in this browser (util/local_view.ts). */
async function viewShareUrl(): Promise<string> {
  return (await mintShortStateLink().catch(() => null)) || fullViewUrl();
}
/** The share window opens at once (a window opened after waiting is blocked
 *  as a popup), then goes to the link when it is ready. */
async function openShareWindow(make: (link: string) => string) {
  const w = window.open('about:blank', '_blank', 'width=600,height=520');
  const link = await viewShareUrl();
  if (w) { try { w.opener = null; } catch { /* */ } w.location.href = make(link); }
  else window.open(make(link), '_blank', 'noopener,width=600,height=520');
}
async function shareActionEmail() {
  dismissShareToast();
  const subject = 'Check out this neuron in EyeWire II';
  const body = `${await viewShareUrl()}\n`;
  window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
function shareActionX() {
  dismissShareToast();
  const text = 'Check out this neuron in EyeWire II';
  void openShareWindow(link => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`);
}
function shareActionFacebook() {
  dismissShareToast();
  // quote= prefills the post text; the link preview comes from the page's
  // Open Graph tags (index.html).
  const quote = 'Check out this neuron in EyeWire II';
  void openShareWindow(link => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}&quote=${encodeURIComponent(quote)}`);
}

onMounted(() => {
  celebrateSpecialDay();
  // Keep Pyr icon in top-left (don't overwrite with CaveLogo)
  // Clicking a chat announcement opens the notification feed and asks it to
  // surface that specific notification.
  document.addEventListener('nge:open-notification', ((e: CustomEvent) => {
    showNotifications.value = true;
    const id = e.detail?.id;
    if (id != null) {
      // Let the panel mount/refresh before asking it to open the detail view.
      setTimeout(() => {
        document.dispatchEvent(new CustomEvent('nge:show-notification-detail', { detail: { id } }));
      }, 150);
    }
  }) as EventListener);

  // Tag mode: global hotkey (Shift+T) and the palette command's event.
  document.addEventListener('nge:photo-mode', () => { showPhotoMode.value = true; });
  document.addEventListener('nge:lab-meeting', () => { if (labMeetingInMenu.value) showLabMeeting.value = true; });
  // From the profile's Quests card: the leaderboard, on its Quests tab (it reads the tab from localStorage).
  document.addEventListener('nge:open-leaderboard', () => { showLeaderboard.value = true; });
  document.addEventListener('nge:open-arcade', () => { if (ARCADE_ENABLED) showArcade.value = true; });
  document.addEventListener('nge:toggle-tag-mode', (() => {
    showTagMode.value = !showTagMode.value;
  }) as EventListener);
  // Capture phase: neuroglancer's key bindings (and tag mode's own T
  // swallow) must never eat the Shift+T toggle before it acts.
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    // ?: the dock opens on the list of every key (util/key_list.ts).
    if (!typing && e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openKeyList();
    }
    if (!typing && e.shiftKey && (e.key === 'T' || e.key === 't')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      showTagMode.value = !showTagMode.value;
    }
    // \: the hidden top bar, down and up again (Settings: Magic Top Bar).
    if (!typing && (e.code === 'Backslash' || e.key === '\\') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && barAutoHide.value) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleBarPinned();
    }
    // Shift+L: the Cell Library (Nik 2026-10-09). Plain L is neuroglancer's
    // "recolour", so the library takes the shifted key, as tag mode does.
    if (!typing && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'L' || e.key === 'l')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!showCellLibrary.value) cellLibraryInitialTab.value = undefined;
      showCellLibrary.value = !showCellLibrary.value;
    }
    // Ctrl+L (Cmd+L on a Mac): the Lantern, on and off (Ames 2026-11-16).
    // It had Shift+N, which now adds a new layer. The browser's own Ctrl+L
    // (to the address bar) gives way while the page has the keyboard.
    if (!typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyL' || e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleLantern();
    }
    if (!typing && e.shiftKey && (e.key === 'F' || e.key === 'f')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      showFlightMode.value = !showFlightMode.value;
    }
    // Shift+H: Highlight mode on and off (Ames 2026-10-10). Plain H is held
    // inside the mode to place a point, so the toggle takes the shifted key.
    if (!typing && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'H' || e.key === 'h')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!highlightOff.value) { showHighlight.value = !showHighlight.value; if (showHighlight.value) sprayHighlightIcon(); }
    }
    // Plain H opens Highlight too (Ames 2026-11-12; it opened neuroglancer's
    // out of date controls list). Once open, H is held to place a point
    // (HighlightModePanel), so its quick tap closes it there: Shift+H or the × does too.
    if (!typing && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && (e.key === 'h' || e.key === 'H')
        && !showHighlight.value && !highlightOff.value) {
      e.preventDefault();
      e.stopImmediatePropagation();
      showHighlight.value = true;
      sprayHighlightIcon();
    }
    // Shift+S: Settings, open and closed again (Celia, report 277).
    if (!typing && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'S' || e.key === 's')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (showProfile.value && profileInitialTab.value === 'settings') showProfile.value = false;
      else { profileUserId.value = null; profileInitialTab.value = 'settings'; showProfile.value = true; }
    }
    // The other way in is the old legend: up up down down left right left
    // right B A. Flight mode is an easter egg, it is FOUND, not labeled.
    if (!typing && !showFlightMode.value) {
      const K = ['arrowup','arrowup','arrowdown','arrowdown','arrowleft','arrowright','arrowleft','arrowright','b','a'];
      konamiBuf.push(e.key.toLowerCase());
      if (konamiBuf.length > K.length) konamiBuf.shift();
      if (konamiBuf.length === K.length && konamiBuf.every((k, i) => k === K[i])) {
        konamiBuf.length = 0;
        showFlightMode.value = true;
      }
    }
  }, true);

  // Mobile post-login landing: LoginModal asks for the Cell Library so a
  // fresh login never stares at an empty forced-3D view.
  document.addEventListener('nge:close-cell-library', () => { showCellLibrary.value = false; });
  document.addEventListener('nge:open-cell-library', ((e: CustomEvent) => {
    cellLibraryInitialTab.value = e.detail?.tab;
    showCellLibrary.value = true;
  }) as EventListener);

  // "Ask for help" in the tutorial practice steps opens the community chat.
  document.addEventListener('nge:open-chat', (() => {
    showChat.value = true;
  }) as EventListener);

  document.addEventListener('nge:open-profile', ((e: CustomEvent) => {
    profileUserId.value = e.detail?.userId || null;
    profileBack.value = (e.detail?.userId && e.detail?.back) || null;
    // Optional deep-link tab ('triage' opens Admin Hub > Triage, etc.)
    if (e.detail?.tab) profileInitialTab.value = e.detail.tab;
    showProfile.value = true;
  }) as EventListener);
  // Links from the Access page, used once (the address drops them):
  // "?review=<id>" (Review their examples) opens that request in the view;
  // "?admin=access" opens Admin Hub > Access requests;
  // "?player=<id>" (their Pyr username) opens that player's profile.
  // They wait for the admin sign-in. Kept for this tab a little while, since
  // a fresh Pyr reloads once to load its start view and that reload lost
  // them (Ames 2026-11-19: the link "opened" Pyr and nothing else).
  try {
    const PENDING = 'nge-open-from-link';
    const u = new URL(window.location.href);
    const player = u.searchParams.get('player') || '';
    const review = /^\d+$/.test(u.searchParams.get('review') || '') ? Number(u.searchParams.get('review')) : 0;
    const fresh = { review, access: u.searchParams.get('admin') === 'access', player: /^[0-9a-f-]{36}$/i.test(player) ? player : '', at: Date.now() };
    if (u.searchParams.has('admin') || u.searchParams.has('player') || u.searchParams.has('review')) {
      u.searchParams.delete('admin'); u.searchParams.delete('player'); u.searchParams.delete('review');
      history.replaceState(history.state, '', u.toString());
      if (fresh.review || fresh.access || fresh.player) { try { sessionStorage.setItem(PENDING, JSON.stringify(fresh)); } catch { /* used now only */ } }
    }
    let want = fresh;
    if (!(want.review || want.access || want.player)) {
      try { want = JSON.parse(sessionStorage.getItem(PENDING) || 'null') || want; } catch { /* none */ }
    }
    if (Date.now() - (want.at || 0) > 2 * 60 * 1000) { try { sessionStorage.removeItem(PENDING); } catch { /* */ } want = { ...want, review: 0, access: false, player: '' }; }
    if (want.review || want.access || want.player) {
      const stop = watch(() => backendStore.isAdmin, admin => {
        if (!admin) return;
        queueMicrotask(() => stop());
        // Done once this page has stayed up a moment (no reload after it).
        setTimeout(() => { try { sessionStorage.removeItem(PENDING); } catch { /* */ } }, 20000);
        // "?review=<id>": straight into that request's examples in the view;
        // Admin Hub > Access requests if it cannot be found.
        // After the start view has loaded, so it does not replace theirs.
        if (want.review) {
          setTimeout(() => {
            void reviewRequestById(want.review).catch(() => false).then(ok => {
              if (!ok) { profileUserId.value = null; profileInitialTab.value = 'access'; showProfile.value = true; }
            });
          }, 2500);
          return;
        }
        if (want.access) { profileUserId.value = null; profileInitialTab.value = 'access'; }
        else { profileUserId.value = want.player; profileInitialTab.value = undefined; }
        showProfile.value = true;
      }, { immediate: true });
    }
  } catch { /* the link just opens Pyr */ }

  // Detect Share button click → show "Link copied" toast
  const topBar = document.getElementById('insertNGTopBar');
  if (topBar) {
    topBar.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const shareBtn = target.closest('[title*="hare"], [class*="share" i]');
      if (shareBtn) {
        if (shareCopiedTimer) clearTimeout(shareCopiedTimer);
        shareCopied.value = true;
        shareCopiedTimer = setTimeout(() => { shareCopied.value = false; }, 2500);
      }
    });
  }
});

const statsStore = useUserStatsStore();
const { stats } = storeToRefs(statsStore);

// Label the Dataset button with the current dataset instead of the static word
// "Dataset". `activeLayers` (reactive) is touched so this recomputes when the
// user switches datasets; currentSegLayerName reads the non-reactive viewer.
const layersStoreForLabel = useLayersStore();
const currentDatasetName = computed(() => {
  void layersStoreForLabel.activeLayers.size;
  return datasetDisplayName(currentSegLayerName()) || 'Dataset';
});
// Compact "Data: <abbrev>" label + species icon for the top-bar button.
const currentDatasetAbbrev = computed(() => {
  void layersStoreForLabel.activeLayers.size;
  const a = datasetAbbrev(currentSegLayerName());
  // On a phone the dataset's icon says "Data": the name alone, so the
  // profile and leaderboard buttons fit (Ames 2026-11-27: "some of the buttons are cut off").
  if (isMobileRef.value) return a || 'Data';
  return a ? `Data: ${a}` : 'Dataset';
});
/** Set when Highlight mode cannot work on the dataset on screen: the spray
 *  can is greyed out and says why. */
const highlightOff = computed(() => {
  void layersStoreForLabel.activeLayers.size;
  return findDatasetBySegName(currentSegLayerName())?.highlightOff
    ?? findDatasetByCanonical(canonicalDataset(currentSegLayerName()))?.highlightOff ?? '';
});
// Switching to such a dataset with the box open closes it.
watch(highlightOff, (off) => { if (off) showHighlight.value = false; });
const currentDatasetIcon = computed(() => {
  void layersStoreForLabel.activeLayers.size;
  return datasetSpeciesIcon(currentSegLayerName());
});
const { activeSegId } = storeToRefsAnnot(useSegmentAnnotationStore());
const helpStore = useHelpRequestStore();
const chatStore = useChatStore();
const queueStore = useProofreadingQueueStore();

const showModal = ref(false);
const showProfile = ref(false);
const profileUserId = ref<string | null>(null);
// "Your Week in Science" now lives as a tab inside the profile rather than its
// own modal. This tells the profile which tab to open on mount.
const profileInitialTab = ref<string | undefined>(undefined);
// A profile opened from an Admin Hub list returns to that list when it closes
// (Celia 2026-11-09): the hub tab it came from, and a new key so the panel
// opens on it again.
const profileBack = ref<string | null>(null);
const profileKey = ref(0);
function onProfileHide() {
  if (profileBack.value && profileUserId.value) {
    profileUserId.value = null;
    profileInitialTab.value = profileBack.value;
    profileBack.value = null;
    profileKey.value++;
    return;
  }
  showProfile.value = false; profileUserId.value = null; profileInitialTab.value = undefined; profileBack.value = null;
}
function openWeekRecap() {
  profileUserId.value = null;
  profileInitialTab.value = 'weekInScience';
  showProfile.value = true;
}
const showRecap = ref(false);
const showFeedback = ref(false);
// The screenshot key (F9 or Alt+Shift+S, report 644): the page is copied on
// the key press, then the report form opens with it (util/report_capture.ts).
const quickShot = ref<HTMLCanvasElement | null>(null);
const onQuickShot = ((e: CustomEvent) => {
  if (!(e.detail instanceof HTMLCanvasElement)) return;
  quickShot.value = e.detail;
  showFeedback.value = true;
}) as EventListener;
let removeShotKey: (() => void) | null = null;
onMounted(() => {
  removeShotKey = installShotKey();
  document.addEventListener(QUICK_SHOT_EVENT, onQuickShot);
});
onUnmounted(() => {
  removeShotKey?.();
  document.removeEventListener(QUICK_SHOT_EVENT, onQuickShot);
});
// Nurro's joke profile, opened from Nurro's name in chat.
const showNurroProfile = ref(false);
document.addEventListener('nge:open-nurro-profile', () => { showNurroProfile.value = true; });
const showLeaderboard = ref(false);
/** Opened by the arrival greeting: shown as a peek (no dim, clicks go through). */
const leaderboardPeek = ref(false);
// The leaderboard greets you once per visit, a moment after you're signed in
// (Ames 2026-09-28), unless you turned that off on the leaderboard, a
// tutorial is running, another window is open, or you're on a phone.
function maybeOpenLeaderboardOnArrival() {
  // Not on a branch test site (util/test_host.ts).
  if (QUIET_TEST_HOST) return;
  try {
    if (localStorage.getItem('nge-leaderboard-on-open') === '0') return;
    if (sessionStorage.getItem('nge-lb-greeted') === '1') return;
  } catch { return; }
  // Not over a showcase view like MEC's cell types (Ames 2026-09-29).
  if (isShowcaseHash() || showcaseOpened()) return;
  if (document.body.classList.contains('nge-mobile')) return;
  // The trees' share links: the tree alone, for players too (Ames 2026-12-04).
  if (TREE_VIEW) return;
  if (document.querySelector('.introductionStep, .nge-overlay-blocker')) return;
  try { sessionStorage.setItem('nge-lb-greeted', '1'); } catch { /* private mode */ }
  // The default greeting on arrival (popup_queue.ts): it opens only when
  // nothing else popped up or waits (a new Achievement, the username or
  // Retina question show instead). It is a side panel, so it never holds
  // the line for the others. A few seconds' wait lets those arrive first.
  setTimeout(() => {
    if (!quietArrival() || showLeaderboard.value || showDatasetStats.value) return;
    leaderboardPeek.value = true;
    showLeaderboard.value = true;
  }, 4000);
}
// Dataset Stats: what has been done on a dataset. It is a tab of the profile
// (toolbar icon, Switch Dataset panel, command list). This is the narrow
// panel: the leaderboard's link, and every way in on a phone.
const showDatasetStats = ref(false);
// The two share the right side, so opening one puts the other away.
watch(showLeaderboard, on => { if (on) showDatasetStats.value = false; });
watch(showDatasetStats, on => { if (on) { showLeaderboard.value = false; leaderboardPeek.value = false; } });
/** Its home is the profile's Dataset Stats tab. Phones have no room for
 *  that, so they get the narrow panel. */
function openDatasetStatsHome() {
  if (isMobileRef.value) { showDatasetStats.value = true; return; }
  profileUserId.value = null;
  profileInitialTab.value = 'datasetStats';
  showProfile.value = true;
}
// detail.panel asks for the narrow panel itself (the leaderboard's link).
document.addEventListener('nge:open-dataset-stats', (e) => {
  showLeaderboard.value = false; leaderboardPeek.value = false; showDatasetSelector.value = false;
  if ((e as CustomEvent).detail?.panel) { showProfile.value = false; showDatasetStats.value = true; }
  else openDatasetStatsHome();
});
const showSettings = ref(false);
const showQueue = ref(false);
const showFeed = ref(false);
// Retina access requests (Ames 2026-10-16): the Dataset Access form in the
// game, last in the burger menu. src/access_request.ts.
const showAccess = ref(false);
function openAccessPanel() { showAccess.value = true; closeHamburger(); }
document.addEventListener('nge:access-open', () => { showAccess.value = true; });

// ── The Hunt (Ames 2026-10-20) ──────────────────────────────────────────
// A pill in the top bar while a hunt is announced, running, or just over;
// it opens the Hunt panel, as a Hunt notification does. One small call when
// the player is signed in (hunt.ts asks again at each start and end).
const showHunt = ref(false);
const huntPanelId = ref<number | null>(null);
/** The panel shows an admin's test run (Admin Hub > Hunts > Try it yourself). */
const huntPanelTest = ref(false);
const huntPill = computed(() => {
  const h = featuredHunt();
  if (!h) return null;
  const p = phaseNow(h);
  void huntState.now;   // the countdown ticks with the hunt clock
  const live = huntState.hunts.filter(x => phaseNow(x) === 'live').length;
  if (p === 'live') return { id: h.id, phase: p, word: live > 1 ? `${live} Hunts` : 'Hunt', time: countdown(h.end_at) };
  if (p === 'announced') return { id: h.id, phase: p, word: 'Hunt in', time: countdown(h.start_at) };
  return { id: h.id, phase: p, word: 'Hunt results', time: '' };
});
function pickHunt(id: number) { huntPanelTest.value = false; huntPanelId.value = id; }
function openHunt(id?: number | null) { huntPanelTest.value = false; huntPanelId.value = id ?? null; showHunt.value = true; void loadHunts(); }
/** Admins: try a hunt. Out of the profile, into the hunt's view, with the panel in its test run. */
async function tryHunt(id: number, alreadyThere = false) {
  showProfile.value = false;
  huntPanelTest.value = true; huntPanelId.value = id; showHunt.value = true;
  huntState.error = '';
  try {
    const t = await openTestHunt(id);
    if (alreadyThere) await new Promise(r => setTimeout(r, 1500));
    await goToHunt(t);
  } catch (err: any) {
    huntState.error = err?.message || String(err);
  }
}
document.addEventListener('nge:hunt-test', ((e: CustomEvent) => { const id = Number(e.detail?.id); if (id) void tryHunt(id); }) as EventListener);
// From a notification: the hunt its title names, once the list is fresh.
// A Hunt note opens its own Hunt at once (Ames 2026-10-21: an old note showed the running Hunt for
// two seconds first): the one in the list now, else "looking" until the list is fresh, else "gone".
document.addEventListener('nge:hunt-open', (async (e: CustomEvent) => {
  const title = String(e.detail?.title || '');
  if (!title) { openHunt(e.detail?.id ?? null); return; }
  const match = () => huntState.hunts.find(x => title.endsWith(`: ${x.title}`));
  const now = match();
  openHunt(now ? now.id : -1);
  await loadHunts();
  const h = match();
  huntPanelId.value = h ? h.id : -2;
}) as EventListener);
let huntsStarted = false;
// Its own handle on the store: this runs before the bar's backendStore is defined below.
const huntBackend = useProofreadingBackendStore();
watch(() => huntBackend.userId, async id => {
  if (!id || huntsStarted) return;
  huntsStarted = true;
  await loadHunts();
  startGemWatch();
  // The Hunt Builder: the guard and veil on the Sandbox, and a helper's own cells (hunt_build.ts).
  if (!(location.hostname.startsWith('princeton-tracers-dot-') || new URLSearchParams(location.search).has('tracers'))) startBuildWatch();
  // A dataset switch made for a hunt reloads the page: carry on into it.
  const after = takeHuntAfterSwitch();
  if (after?.test) { void tryHunt(after.id, true); return; }
  const h = after ? huntState.hunts.find(x => x.id === after.id) : null;
  if (h) {
    openHunt(h.id);
    setTimeout(() => { void goToHunt(h).catch(err => console.warn('[hunt] could not open after the switch:', err)); }, 1500);
  }
}, { immediate: true });
// A reviewer opened an example from Admin Hub > Access requests: out of the
// profile, into the view, with the review bar (AccessReviewBar).
document.addEventListener('nge:access-review', () => { showProfile.value = false; showAccess.value = false; });
// Checking a Hunt's places in the viewer (HuntPlacesBox): the profile covers the view.
document.addEventListener('nge:hunt-check', () => { showProfile.value = false; });
// The reports queue works on the view (HuntReportCard), so the Admin Hub steps aside for it (Ames 2026-10-27).
document.addEventListener('nge:hunt-report', () => { showProfile.value = false; });
// The Hunt Builder's suggestions queue (BuildQueueCard) works on the view too.
document.addEventListener('nge:build-queue', () => { showProfile.value = false; });
// A "Help build" button in a bell note: the helper's box, on the cell.
document.addEventListener('nge:help-build', () => { showProfile.value = false; void openHelpBuild(); });
// An admin opened a Proofreading Test try in the view (Admin Hub > Test tries).
document.addEventListener('nge:test-review', () => { showProfile.value = false; showAccess.value = false; });
/** Chat visibility persists across reloads so closing it stays closed.
 *  Default = open on first visit (key absent in localStorage). */
const CHAT_VISIBLE_KEY = 'nge_chat_visible_v1';
// Mobile: chat defaults CLOSED (it would cover half the viewer); it opens
// from the bottom nav or the welcome sheet. Desktop keeps default open.
const showChat = ref(isMobileRef.value
    ? localStorage.getItem(CHAT_VISIBLE_KEY) === '1'
    : localStorage.getItem(CHAT_VISIBLE_KEY) !== '0');
watch(showChat, (v) => {
  try { localStorage.setItem(CHAT_VISIBLE_KEY, v ? '1' : '0'); } catch {}
});
const showCellLibrary = ref(false);
/** The Playing chip shows and hides the box you play in (Ames 2026-11-13):
 *  open, a click puts it away; closed, a click brings it back on your cell. */
function onPlayChip() {
  if (!play.on) { pressPlay(); return; }
  if (showCellLibrary.value) { showCellLibrary.value = false; return; }
  void startPlay(play.on);
}
const cellLibraryInitialTab = ref<string | undefined>(undefined);
const showBatchProcessor = ref(false);
const showTagMode = ref(false);
// Highlight mode comes back open after a refresh, as merge and cut do
// (Nseraf, report 286: "it'd be nice if highlight remained after F5"). Kept
// in this tab only, so a new tab or window starts without it.
const HIGHLIGHT_OPEN_KEY = 'nge_highlight_open';
const showHighlight = ref(false);
// Reopened once the viewer and its cell layer are there: the box reads them.
try {
  if (sessionStorage.getItem(HIGHLIGHT_OPEN_KEY) === '1') {
    let tries = 0;
    const reopen = setInterval(() => {
      const ready = !!(window as any).viewer?.layerManager?.managedLayers?.length;
      if (ready || ++tries > 60) {
        clearInterval(reopen);
        if (ready && !highlightOff.value) showHighlight.value = true;
        else { try { sessionStorage.removeItem(HIGHLIGHT_OPEN_KEY); } catch { /* */ } }
      }
    }, 500);
  }
} catch { /* private window */ }
watch(showHighlight, on => { try { if (on) sessionStorage.setItem(HIGHLIGHT_OPEN_KEY, '1'); else sessionStorage.removeItem(HIGHLIGHT_OPEN_KEY); } catch { /* private window */ } });
/** The spray can sprays when clicked. The class lives in the template's own
 *  :class binding: the same click opens the Highlight box, which makes Vue
 *  rewrite the button's class list, and a class added by hand was wiped
 *  before the lid could move (Ames 2026-10-02). */
const spraying = ref(false);
let sprayTimer: ReturnType<typeof setTimeout> | undefined;
function sprayHighlightIcon() {
  if (sprayTimer) clearTimeout(sprayTimer);
  spraying.value = false;
  // Off for one frame, so a quick second click plays it again from the start.
  requestAnimationFrame(() => {
    spraying.value = true;
    sprayTimer = setTimeout(() => { spraying.value = false; }, 1000);
  });
}
const showFlightMode = ref(false);
// Photo mode (Ames 2026-10-20): from the Share toast and the palette.
const showPhotoMode = ref(false);
// Lab meeting (Ames 2026-12-05): her December 7 talk as a show. Held: on the
// live site only admins have the menu entry, until LAB_MEETING_FOR_PLAYERS is
// set. Preview sites and a developer's machine show it to anyone, for testing.
// Only an admin (or a developer's machine) gets the full talk; everyone else
// gets the player version.
const showLabMeeting = ref(false);
const LAB_DEV_HOST = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
// Open to everyone, the full talk (Ames 2026-12-07: "open them to everyone and I want the players to see the full talk").
const labMeetingFull = computed(() => backendStore.isAdmin || LAB_DEV_HOST || LAB_MEETING_FOR_PLAYERS);
const labMeetingInMenu = computed(() => backendStore.isAdmin || LAB_MEETING_FOR_PLAYERS || !IS_LIVE_SITE);
// The Pyr Arcade (Ames 2026-10-20): from the menu and the palette. Held back
// for now (Ames: "remind me to add it at a later time for like new years"):
// set ARCADE_ENABLED to true, with a changelog entry, to open it to players.
const showArcade = ref(false);
const konamiBuf: string[] = [];
const showDatasetSelector = ref(false);
// The tree's share link (Ames 2026-12-02: "if you click switch dataset on
// this page, it should take you to sign up for early access"): the datasets
// need a sign in, so every way to them (button, Ctrl+D, the palette) opens
// a card instead (Ames 2026-12-04): over to the other tree, or to the sign
// up on connectome.quest. The tree stays.
const showTreeDoor = ref(false);
watch(showDatasetSelector, on => {
  if (!on || !TREE_VIEW) return;
  showDatasetSelector.value = false;
  showTreeDoor.value = true;
});
const showNotifications = ref(false);

// ── Mobile mode: welcome sheet + bottom nav ─────────────────────────────
// The sheet greets every mobile visit once per browser session; the Guide
// button in the bottom nav reopens it any time.
const MOBILE_WELCOME_SEEN_KEY = 'nge_mobile_welcome_seen_v1';
// Not on a holiday link (?tree): that opens straight on its decorated cells, for anyone (Ames 2026-12-08).
const showMobileWelcome = ref(
    isMobileRef.value && !TREE_VIEW && sessionStorage.getItem(MOBILE_WELCOME_SEEN_KEY) !== '1');
// LoginModal reads this shared ref: while the sheet is up, identity
// verification stays out of the way (the sheet IS the mobile landing page).
watch(showMobileWelcome, v => { mobileWelcomeOpenRef.value = v; }, {immediate: true});
// A LOGGED-OUT mobile visit always leads with the sheet, even when this
// browser session already saw it: without this, the seen-gate suppresses
// the sheet on a revisit and Identity Verification fronts uninvited —
// login should only pop after opting in from the sheet (Amy 2026-08-24).
// One-shot per load, and never over a dismissal the visitor already made.
let mobileWelcomeDismissedThisLoad = false;
let mobileWelcomeAutoReopened = false;
watch([() => login.checked, validLogins], ([checked, valid]) => {
  if (!checked || !isMobileRef.value || TREE_VIEW) return;
  if (mobileWelcomeAutoReopened || mobileWelcomeDismissedThisLoad) return;
  if ((valid as loginSession[]).length > 0 || showMobileWelcome.value) return;
  mobileWelcomeAutoReopened = true;
  showMobileWelcome.value = true;
}, {immediate: true});
function hideMobileWelcome() {
  mobileWelcomeDismissedThisLoad = true;
  showMobileWelcome.value = false;
  try { sessionStorage.setItem(MOBILE_WELCOME_SEEN_KEY, '1'); } catch {}
}
// A game that takes the whole screen (Signal Controller) asks for the sheet
// to go, the same as the visitor closing it: whether or not it is up yet,
// since the logged-out auto-reopen above would otherwise bring it over the
// game once the login check completes.
watch(hideMobileWelcomeRef, () => hideMobileWelcome());
/** Sheet dismissed in "just exploring" mode: also skip identity verification,
 *  same as tapping BYPASS on the login box. */
function exploreWithoutLogin() {
  hideMobileWelcome();
  document.dispatchEvent(new CustomEvent('nge:dismiss-login'));
  // Exploring without logging in used to land on the empty forced-3D view
  // — a black screen (Amy 2026-08-25). Show the dataset's showcase cell and
  // run the phone-sized tour, once per browser (the Guide's Take the tour
  // link replays it).
  setTimeout(() => showDefaultCell(), 400);
  try {
    if (localStorage.getItem(MOBILE_TOUR_SEEN_KEY) === '1') return;
    localStorage.setItem(MOBILE_TOUR_SEEN_KEY, '1');
  } catch { /* private mode: run it, better than a silent blank */ }
  // One popup at a time (popup_queue.ts).
  setTimeout(() => { void takeTurn('mobile-tour', () => showMobileTour.value).then(ok => { if (ok) showMobileTour.value = true; }); }, 900);
}

const MOBILE_TOUR_SEEN_KEY = 'nge_mobile_tour_seen_v1';
const showMobileTour = ref(false);
/** Guide sheet's "Take the tour" — replay on demand. */
function startMobileTour() {
  hideMobileWelcome();
  document.dispatchEvent(new CustomEvent('nge:dismiss-login'));
  setTimeout(() => showDefaultCell(), 300);
  setTimeout(() => { showMobileTour.value = true; }, 700);
}
/** "Log in" on the sheet: close it and start auth right away. The dispatch
 *  is synchronous, so LoginModal's window.open still runs inside this tap's
 *  user gesture — the Google popup isn't blocked. If no auth prompt has
 *  surfaced yet, LoginModal simply takes the stage as before. */
function mobileWelcomeLogin() {
  hideMobileWelcome();
  document.dispatchEvent(new CustomEvent('nge:request-login'));
}
// Someone @mentioned you while chat was closed: the chat button glows amber
// until you open chat (Ames, 2026-09-28). With chat open, ChatPanel flashes.
const chatMentionPending = ref(false);
watch(() => chatStore.mentionPing, () => { if (!showChat.value) chatMentionPending.value = true; });
watch(showChat, (open) => { if (open) chatMentionPending.value = false; });

function mobileOpenPanel(panel: 'cells' | 'chat' | 'profile' | 'leaderboard') {
  switch (panel) {
    case 'cells':
      cellLibraryInitialTab.value = undefined;
      showCellLibrary.value = true;
      break;
    case 'chat':
      showChat.value = true;
      chatStore.markRead();
      break;
    case 'profile':
      profileUserId.value = null;
      profileInitialTab.value = undefined;
      showProfile.value = true;
      break;
    case 'leaderboard':
      showLeaderboard.value = true;
      break;
  }
}
/** Bottom nav taps toggle their panel so a second tap closes it. */
function mobileNavTap(panel: 'cells' | 'chat' | 'profile' | 'leaderboard') {
  const isOpen: Record<typeof panel, boolean> = {
    cells: showCellLibrary.value,
    chat: showChat.value,
    profile: showProfile.value,
    leaderboard: showLeaderboard.value,
  };
  if (isOpen[panel]) {
    switch (panel) {
      case 'cells': showCellLibrary.value = false; break;
      case 'chat': showChat.value = false; break;
      case 'profile': showProfile.value = false; break;
      case 'leaderboard': showLeaderboard.value = false; break;
    }
  } else {
    mobileOpenPanel(panel);
  }
}
const cmdPalette = ref<InstanceType<typeof CommandPalette> | null>(null);

/**
 * Bridge the headless command catalog into the Ask dock.
 *
 * CommandPalette stays mounted as the command PROVIDER (it owns buildActions(),
 * the neuroglancer keybinding ingestion and the emit wiring back to this
 * component); the dock is now the only UI. These wrappers are stable function
 * identities so the dock's props don't churn on every render.
 */
function searchCommands(q: string, limit = 6) {
  return (cmdPalette.value as any)?.searchCommands?.(q, limit) ?? [];
}
function runCommandById(id: string): boolean {
  return (cmdPalette.value as any)?.runCommandById?.(id) ?? false;
}
function listKeys() {
  return (cmdPalette.value as any)?.listKeys?.() ?? [];
}
/** The Ask dock, open on the list of every key (the ? key and the menu). */
function openKeyList() {
  showAssistant.value = true;
  document.dispatchEvent(new CustomEvent('nge:show-keys'));
}

/**
 * Ctrl+K / Cmd+K opens the Ask dock (previously the command palette).
 * Registered in capture phase so it wins against neuroglancer's own keybinder,
 * matching how the Escape handler in main.ts is bound.
 */
function commandKeyHandler(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    e.stopPropagation();
    showAssistant.value = true;
  }
}
onMounted(() => document.addEventListener('keydown', commandKeyHandler, true));
// "Ask the AI guide" buttons elsewhere (split errors) open the dock; the dock
// itself sends the question (it listens for the same event).
const openGuideForQuestion = () => { showAssistant.value = true; };
onMounted(() => document.addEventListener('nge:ask-guide', openGuideForQuestion));
onUnmounted(() => document.removeEventListener('nge:ask-guide', openGuideForQuestion));
onUnmounted(() => document.removeEventListener('keydown', commandKeyHandler, true));

// ── EyeWire II Guide (AI assistant) ──────────────────────────────────────
const showAssistant = ref(false);
// Best-effort record of the tool mode the assistant last entered, sent back to
// the backend as context. (Direct keyboard tool switches aren't captured.)
const assistantToolMode = ref<'merge' | 'split' | 'findPath' | 'none'>('none');

// Snapshot of UI-only state the AssistantDock can't read itself: which panels
// are open and the current tool. Read fresh on each assistant message.
const assistantUiState = computed(() => {
  const openPanels: string[] = [];
  if (showCellLibrary.value) openPanels.push('cellLibrary');
  if (showLeaderboard.value) openPanels.push('leaderboard');
  if (showNotifications.value) openPanels.push('notifications');
  if (showSettings.value) openPanels.push('settings');
  if (showChat.value) openPanels.push('chat');
  if (showRecap.value) openPanels.push('recap');
  if (showBatchProcessor.value) openPanels.push('batch');
  if (showDatasetSelector.value) openPanels.push('datasetSelector');
  const commandCatalog = (cmdPalette.value as any)?.commandCatalog?.() || [];
  return { openPanels, toolMode: assistantToolMode.value, commandCatalog };
});

function setAssistantPanel(panel: string, open: boolean) {
  switch (panel) {
    case 'cellLibrary': showCellLibrary.value = open; break;
    case 'leaderboard': showLeaderboard.value = open; break;
    case 'notifications': showNotifications.value = open; break;
    case 'settings': showSettings.value = open; break;
    case 'chat': showChat.value = open; break;
    case 'recap': showRecap.value = open; break;
    case 'batch': showBatchProcessor.value = open; break;
    case 'datasetSelector': showDatasetSelector.value = open; break;
  }
}

// Clear the active tool (best-effort: send Escape to the viewer).
function clearToolMode() {
  const viewer: any = (window as any)['viewer'];
  const el = viewer?.element;
  if (el instanceof HTMLElement) {
    el.focus({ preventScroll: true });
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  }
}

// Add a segment to the visible set and recenter on it. Mirrors ChatPanel's
// #SegID pill. Read-only navigation — never edits.
function assistantGoToSegment(segId: string) {
  try {
    const viewer: any = (window as any)['viewer'];
    if (!viewer) return;
    const segLayer = viewer.layerManager?.managedLayers?.find((x: any) => {
      const layer = x.layer;
      if (!layer) return false;
      const cn = layer.constructor?.name || '';
      return cn.includes('Segmentation') || layer.type === 'segmentation';
    });
    if (!segLayer?.layer) return;
    const { Uint64 } = require('neuroglancer/util/uint64');
    const seg = Uint64.parseString(segId);
    const groupState = segLayer.layer.displayState?.segmentationGroupState?.value;
    if (groupState?.visibleSegments && !groupState.visibleSegments.has(seg)) {
      groupState.visibleSegments.add(seg);
    }
    // Recenter via the patched moveToSegment (move_to_segment_patch.ts).
    try { segLayer.layer.moveToSegment?.(seg); } catch { /* non-critical */ }
  } catch (e) {
    console.warn('[assistant] goToSegment failed:', e);
  }
}

// Single listener for allow-listed assistant actions (emitted by
// assistant/actions.ts). This is the only place assistant intent touches app
// state. All actions here are non-destructive.
function handleAssistantAction(e: Event) {
  const detail = (e as CustomEvent).detail || {};
  const { name, args } = detail;
  switch (name) {
    case 'openPanel': setAssistantPanel(args?.panel, true); break;
    case 'closePanel': setAssistantPanel(args?.panel, false); break;
    case 'setToolMode':
      if (args?.mode === 'merge') { activateTool('merge'); assistantToolMode.value = 'merge'; }
      else if (args?.mode === 'split') { activateTool('multicut'); assistantToolMode.value = 'split'; }
      else if (args?.mode === 'findPath') { activateTool('findPath'); assistantToolMode.value = 'findPath'; }
      else { clearToolMode(); assistantToolMode.value = 'none'; }
      break;
    case 'openCommandPalette': cmdPalette.value?.open(); break;
    case 'goToSegment': if (args?.segId) assistantGoToSegment(String(args.segId)); break;
    case 'spotlight': if (args?.target) runSpotlight(String(args.target), args?.note); break;
    case 'startTutorial':
      tutorialStore.activeTutorial = Number(args?.id) || 4;
      tutorialStore.setTutorialStep(Number(args?.step) || 0);
      break;
  }
}

onMounted(() => document.addEventListener('nge:assistant-action', handleAssistantAction as EventListener));
onUnmounted(() => document.removeEventListener('nge:assistant-action', handleAssistantAction as EventListener));
const backendStore = useProofreadingBackendStore();
// Everyone signed in counts as online, chat open or not: new players on the
// Starship tour were missing from "N online" (Ames 2026-11-12).
watch(() => backendStore.userId, (id) => { if (id) chatStore.startPresence(); }, { immediate: true });
// A reviewer who refreshed mid review goes back into review mode (Celia #195).
watch(() => backendStore.isAdmin, (admin) => { if (admin) void resumeReview(); }, { immediate: true });
// Signed in: give the page a moment to settle, then greet with the leaderboard.
watch(() => backendStore.userId, id => { if (id) setTimeout(maybeOpenLeaderboardOnArrival, 1800); }, { immediate: true });
// A dataset switch made from the Cell Library reloads the page: open the
// library again where the player was (CellLibraryPanel leaves the note and
// finishes any jump itself).
let reopenedAfterSwitch = false;
watch(() => backendStore.userId, id => {
  if (!id || reopenedAfterSwitch) return;
  try {
    const want = JSON.parse(sessionStorage.getItem('nge_cl_after_switch') || 'null');
    if (want && Date.now() - (want.at || 0) <= 120_000) {
      reopenedAfterSwitch = true;
      void reopenWhenReady(want.tab || 'help');
      return;
    }
    // Open when the page was refreshed (Nseraf, report 232): back on the same
    // tab. CellLibraryPanel left the note and puts the slim view back itself.
    const was = JSON.parse(sessionStorage.getItem('nge_cl_on_refresh') || 'null');
    if (!was || Date.now() - (was.at || 0) > 30 * 60_000) return;
    reopenedAfterSwitch = true;
    void reopenWhenReady(was.tab || 'mine');
  } catch { /* nothing to reopen */ }
}, { immediate: true });
/** Wait until the new dataset is on screen and no sign in screen is up
 *  (Ames 2026-10-23: the library opened over Identity Verification, saying
 *  "you are on another dataset"). Both have to hold for a moment, since the
 *  data server's sign in comes a beat after its layer. Gives up after
 *  10 minutes, leaving the library closed. */
async function reopenWhenReady(tab: string) {
  let steady = 0;
  for (let i = 0; i < 1200 && steady < 3; i++) {
    await new Promise(r => setTimeout(r, 500));
    const signIn = document.querySelector('.nge-login-blocker');
    const ready = !!currentSegLayerName() && !(signIn && signIn.getClientRects().length);
    steady = ready ? steady + 1 : 0;
  }
  if (steady < 3) return;
  // After "Now entering" has played, never on top of it (Ames 2026-10-23).
  await transitionDone();
  if (showCellLibrary.value) return;
  cellLibraryInitialTab.value = tab;
  showCellLibrary.value = true;
}
const { tutorialStep } = storeToRefs(useTutorialStore());

function logout(session: loginSession) {
  login.logout(session);
}
// Hamburger "Log out": drops every saved sign-in, then reloads so nothing
// from the old account stays on screen.
async function logOutAll() {
  closeHamburger();
  for (const s of [...login.sessions]) await login.logout(s);
  window.location.reload();
}

// ── Toolbar icon definitions ──────────────────────────────────
interface ToolbarIcon {
  id: string;
  emoji: string;
  svg?: string;
  img?: string;
  label: string;
  action: () => void;
  badge?: () => number;
  /** A second, red count beside the badge (the bell's Admin tab). */
  adminBadge?: () => number;
}

// ── Toolbar definitions ────────────────────────────────────────────
// Visual icon defs (id, label, emoji, svg, img) live in
// ../data/toolbar-icons so SettingsPanel can render the exact same
// set in its customization grid. Here we only attach the action
// handlers and (where relevant) badge counters.
import { TOOLBAR_ICON_DEFS, resolveToolbarOrder, markInjected, RESOURCES_MENU_SVG, LEADERBOARD_SVG } from '../data/toolbar-icons';
import { iconArrived, isStaged, isTutorialOnScreen, freshIcons, dragInFull, STAGING_TEST_AVAILABLE } from '../util/toolbar_staging';
import StagingAnnouncement from 'components/StagingAnnouncement.vue';
import StagingTestPanel from 'components/StagingTestPanel.vue';

// ── Layers: the neuroglancer layer-list panel, driven from our toolbar ──
// The native top-row toggle is hidden in ng-override.css; this icon replaces it
// so it participates in the Settings toolbar prefs like everything else.
// `window['viewer']` is not reactive, so mirror the panel's visibility into a
// Vue ref (subscribing to the neuroglancer signal) to drive the active-state
// underline. The viewer may not exist at mount, so retry attaching.
const layerPanelOpen = ref(false);
let layerPanelWatchable: any = null;
const syncLayerPanelOpen = () => { layerPanelOpen.value = !!layerPanelWatchable?.value; };
function layerListWatchable(): any {
  return (window as any)['viewer']?.layerListPanelState?.location?.watchableVisible ?? null;
}
function toggleLayerListPanel() {
  const w = layerListWatchable();
  if (w) w.value = !w.value;
}
function wireLayerPanelState(attempt = 0) {
  const w = layerListWatchable();
  if (!w) { if (attempt < 12) setTimeout(() => wireLayerPanelState(attempt + 1), 500); return; }
  layerPanelWatchable = w;
  syncLayerPanelOpen();
  w.changed.add(syncLayerPanelOpen);
}
onMounted(() => wireLayerPanelState());
onUnmounted(() => { try { layerPanelWatchable?.changed.remove(syncLayerPanelOpen); } catch { /* ignore */ } });

interface ToolbarAction {
  action: () => void;
  badge?: () => number;
}

const toolbarActions: Record<string, ToolbarAction> = {
  split:       { action: () => activateTool('multicut') },
  merge:       { action: () => activateTool('merge') },
  findPath:    { action: () => activateTool('findPath') },
  layers:      { action: () => toggleLayerListPanel() },
  recap:       { action: () => { openWeekRecap(); } },
  leaderboard: { action: () => { showLeaderboard.value = true; } },
  datasetStats: { action: () => { if (showDatasetStats.value) showDatasetStats.value = false; else openDatasetStatsHome(); } },
  quest:       { action: () => { showQueue.value = !showQueue.value; }, badge: () => queueStore.pendingCount() },
  cells:       { action: () => {
    // Open but out of sight (its slim row steps aside for the Sandbox Playing
    // box): show it in full, never close it (Ames 2026-11-14: the button lit
    // up and "nothing happens").
    if (showCellLibrary.value && document.body.classList.contains('nge-cm-owns') && document.querySelector('.nge-cl-panel--slim')) {
      document.dispatchEvent(new CustomEvent('nge:cl-expand'));
      return;
    }
    cellLibraryInitialTab.value = undefined; showCellLibrary.value = !showCellLibrary.value;
  } },
  batch:       { action: () => { showBatchProcessor.value = !showBatchProcessor.value; } },
  // Toolbar camera (Amy): the same Save screenshot dialog the palette opens.
  screenshot:  { action: () => { showScreenshotDialog.value = true; } },
  // Undelete (Krzysztof Kruk's idea): bring back the cells last removed from
  // the view. It never undoes an edit. Its counter is a Settings choice, off
  // by default.
  // Lantern (Krzysztof Kruk's idea): light the cell around the centre of the
  // view and dim the rest. Its settings are in the small bar it opens.
  lantern:     { action: () => { toggleLantern(); } },
  undelete:    { action: () => { undelete(); }, badge: () => useUserPreferencesStore().prefs.undeleteCounter ? undeleteCount.value : 0 },
  // Badge suppressed when the user mutes help requests (Settings → Notifications).
  help:        { action: () => { cellLibraryInitialTab.value = 'help'; showCellLibrary.value = true; }, badge: () => useUserPreferencesStore().prefs.helpMuted ? 0 : helpStore.pending.length },
  tags:        { action: () => { showTagMode.value = !showTagMode.value; } },
  highlight:   { action: () => { if (highlightOff.value) return; showHighlight.value = !showHighlight.value; sprayHighlightIcon(); } },
  flight:      { action: () => { showFlightMode.value = !showFlightMode.value; } },
  feed:        { action: () => { showFeed.value = true; } },
  // Purple: unread outside the Admin tab. Red: unread in it (Ames 2026-10-21).
  notif:       { action: () => { showNotifications.value = !showNotifications.value; }, badge: () => backendStore.unreadNotificationCount - backendStore.unreadStaffNotificationCount,
                 // The two counts match the bell's two tabs, Pyr and Admin: triage and hunt
                 // notes are in the Admin tab, so they count there (Ames 2026-11-12: the bell
                 // said 12 and 19 while the tabs said Pyr 5, Admin 26).
                 adminBadge: () => backendStore.showAdminUi ? backendStore.unreadStaffNotificationCount : 0 },
  chat:        { action: () => { showChat.value = !showChat.value; if (showChat.value) chatStore.markRead(); }, badge: () => chatStore.unreadCount },
  settings:    { action: () => { profileInitialTab.value = 'settings'; showProfile.value = true; } },
};

/** The phone bell's count: in player view, without admin and triage notes. */
/** A red count reads 9+ past nine, so a player back after a while is not
 *  greeted by a big number (Ames 2026-11-20). */
const capCount = (n: number): string => (n > 9 ? '9+' : String(n));
const mobileNotifCount = computed(() => backendStore.unreadNotificationCount - (backendStore.showAdminUi ? 0 : backendStore.unreadStaffNotificationCount));

const toolbarDefs = computed<ToolbarIcon[]>(() => {
  return TOOLBAR_ICON_DEFS
    .map(def => {
      const a = toolbarActions[def.id];
      if (!a) return null;
      return {
        id: def.id,
        emoji: def.emoji,
        svg: def.svg,
        img: def.img,
        label: def.label,
        action: a.action,
        badge: a.badge,
        adminBadge: (a as any).adminBadge,
      } as ToolbarIcon;
    })
    .filter((x): x is ToolbarIcon => x !== null);
});

// Map icon IDs to their active (open) state
const iconActiveState: Record<string, () => boolean> = {
  lantern: () => lantern.on,
  layers: () => layerPanelOpen.value,
  recap: () => showProfile.value && profileInitialTab.value === 'weekInScience',
  leaderboard: () => showLeaderboard.value,
  datasetStats: () => showDatasetStats.value || (showProfile.value && profileInitialTab.value === 'datasetStats'),
  quest: () => showQueue.value,
  cells: () => showCellLibrary.value,
  batch: () => showBatchProcessor.value,
  feed: () => showFeed.value,
  notif: () => showNotifications.value,
  chat: () => showChat.value,
  tags: () => showTagMode.value,
  highlight: () => showHighlight.value,
  flight: () => showFlightMode.value,
  settings: () => showProfile.value && profileInitialTab.value === 'settings',
};
function isIconActive(id: string): boolean {
  return iconActiveState[id]?.() ?? false;
}

const visibleToolbar = computed(() => {
  const prefs = useUserPreferencesStore().prefs;
  // resolveToolbarOrder handles default-fallback, injecting icons added since
  // the prefs were saved, and dropping retired ids — shared with SettingsPanel
  // so the grid and the real toolbar can't disagree.
  const order = resolveToolbarOrder(prefs.toolbarIcons, prefs.toolbarIconsInjected);
  // A new player's icons arrive one moment at a time (util/toolbar_staging.ts).
  return order.filter(id => iconArrived(id)).map(id => toolbarDefs.value.find(d => d.id === id)).filter(Boolean) as ToolbarIcon[];
});
// The command bar runs a top bar icon's own action (Find Path, Chat, ...), so
// an icon a new player has not received yet is still within reach.
// A Retina claim opens with the Checked layer and the Highlight box ready
// (Ames 2026-11-07). Opens only; never closes it.
document.addEventListener('nge:open-highlight', () => {
  if (!highlightOff.value && !showHighlight.value) { showHighlight.value = true; sprayHighlightIcon(); }
});
document.addEventListener('nge:toolbar-action', ((e: CustomEvent) => {
  toolbarActions[e.detail?.id]?.action();
}) as EventListener);

// ── Drag-to-reorder toolbar ─────────────────────────────────────────
// Persists order to `prefs.toolbarIcons` via the user-preferences store.
const dragId = ref<string | null>(null);
const dragOverId = ref<string | null>(null);

function onIconDragStart(e: DragEvent, id: string) {
  if (!e.dataTransfer) return;
  dragId.value = id;
  e.dataTransfer.effectAllowed = 'move';
  // Some browsers require non-empty data
  e.dataTransfer.setData('text/plain', id);
}
function onIconDragEnd() {
  dragId.value = null;
  dragOverId.value = null;
}
function onIconDragOver(e: DragEvent, id: string) {
  if (!dragId.value || dragId.value === id) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  dragOverId.value = id;
}
function onIconDragLeave(id: string) {
  if (dragOverId.value === id) dragOverId.value = null;
}
function onIconDrop(e: DragEvent, id: string) {
  e.preventDefault();
  const src = dragId.value;
  dragId.value = null;
  dragOverId.value = null;
  if (!src || src === id) return;
  const prefsStore = useUserPreferencesStore();
  const current = visibleToolbar.value.map(i => i.id);
  const fromIdx = current.indexOf(src);
  const toIdx = current.indexOf(id);
  if (fromIdx < 0 || toIdx < 0) return;
  const next = [...current];
  next.splice(fromIdx, 1);
  next.splice(toIdx, 0, src);
  // Persist via save() so the injected marker rides along: from this point
  // every auto-inject icon has been offered, and future absence means the
  // user removed it (Celia's "icons don't get removed" bug).
  // While a new player's icons are held back, only this one icon moves in the
  // saved order; the ones still on their way keep their places.
  const full = resolveToolbarOrder(prefsStore.prefs.toolbarIcons, prefsStore.prefs.toolbarIconsInjected);
  const saved = isStaged() ? dragInFull(full, src, id, fromIdx < toIdx) : next;
  prefsStore.save({ toolbarIcons: saved, toolbarIconsInjected: markInjected(prefsStore.prefs.toolbarIconsInjected) });
}



// ── Magic Top Bar: the top bar hides until pointed at (Settings, Nik #243, Ames 2026-10-25) ──────────
// Like a Mac's hidden menu bar: the bar tucks away above the page, the views
// take the whole window, and the bar comes down over the top of them when the
// mouse rests at the top edge (Ames: no strip, the buttons alone). It lies over
// the views, so they never move as it comes and goes.
// Never on a touch screen (no pointing), during a tutorial, or while a new
// player's icons are still arriving (staging teaches through the bar).
const canHover = ref(typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
{
  const mq = typeof window !== 'undefined' ? window.matchMedia?.('(hover: hover) and (pointer: fine)') : null;
  mq?.addEventListener?.('change', e => { canHover.value = e.matches; });
}
const barAutoHide = computed(() => useUserPreferencesStore().prefs.hideTopBar === true
  && canHover.value && !isMobileRef.value && !isTutorialOnScreen() && !isStaged());
const barHover = ref(false);     // the bar has come down for the mouse
const barPinned = ref(false);    // the \ key brought it down
const barFocus = ref(false);     // typing in it (the position box)
// A menu or panel opened from the bar keeps it down until it closes.
const barMenuOpen = computed(() => showNotifications.value || showDatasetSelector.value || barFocus.value
  || Object.values(dropdownStore.activeDropdowns).some(v => v !== undefined));
const barShown = computed(() => !barAutoHide.value || barHover.value || barPinned.value || barMenuOpen.value);
let barOpenTimer: ReturnType<typeof setTimeout> | null = null;
let barCloseTimer: ReturnType<typeof setTimeout> | null = null;
let mouseOnBar = false;
const BAR_OPEN_DELAY = 250;   // passing over the top edge does not open it
const BAR_CLOSE_DELAY = 400;  // nor does slipping off the bar for a moment close it
function clearBarTimers() {
  if (barOpenTimer) { clearTimeout(barOpenTimer); barOpenTimer = null; }
  if (barCloseTimer) { clearTimeout(barCloseTimer); barCloseTimer = null; }
}
// Where the mouse brings the bar down: the very top edge anywhere, and a band
// along the top (the row of layer tabs) except over a layer tab, a button or a
// box, so reaching for those never opens the bar.
const TOP_EDGE = 3;
const OPEN_BAND = 24;
const NOT_A_BAR_SPOT = '.neuroglancer-layer-item, button, input, textarea, select, a, [role="button"], [contenteditable="true"]';
function onTuckedMouseMove(e: MouseEvent) {
  const t = e.target as HTMLElement | null;
  const inBand = e.clientY <= TOP_EDGE || (e.clientY < OPEN_BAND && !t?.closest?.(NOT_A_BAR_SPOT));
  if (!inBand) { if (barOpenTimer) { clearTimeout(barOpenTimer); barOpenTimer = null; } return; }
  if (barHover.value || barOpenTimer) return;
  barOpenTimer = setTimeout(() => { barOpenTimer = null; barHover.value = true; }, BAR_OPEN_DELAY);
}
// The mouse left the page across the top edge (into the browser's own bar).
function onTuckedMouseOut(e: MouseEvent) {
  if (!e.relatedTarget && barOpenTimer) { clearTimeout(barOpenTimer); barOpenTimer = null; }
}
const barTucked = computed(() => barAutoHide.value && !barShown.value);
watch(barTucked, on => {
  if (on) {
    window.addEventListener('mousemove', onTuckedMouseMove, { capture: true, passive: true });
    document.addEventListener('mouseout', onTuckedMouseOut, true);
  } else {
    window.removeEventListener('mousemove', onTuckedMouseMove, { capture: true } as any);
    document.removeEventListener('mouseout', onTuckedMouseOut, true);
    if (barOpenTimer) { clearTimeout(barOpenTimer); barOpenTimer = null; }
  }
}, { immediate: true });
function scheduleBarClose() {
  if (barCloseTimer) clearTimeout(barCloseTimer);
  barCloseTimer = setTimeout(() => { barCloseTimer = null; if (!mouseOnBar) barHover.value = false; }, BAR_CLOSE_DELAY);
}
// While the bar is down for the mouse, every move asks whether the mouse is
// still on it (or on a menu inside it). Enter and leave events alone miss the
// case of a bar that slid in under a mouse that had not moved.
function onBarMouseMove(e: MouseEvent) {
  const t = e.target as Node | null;
  const bar = document.getElementById('extensionBar');
  mouseOnBar = !!t && !!bar && bar.contains(t);
  if (mouseOnBar) {
    if (barCloseTimer) { clearTimeout(barCloseTimer); barCloseTimer = null; }
    // Down for a menu or the key, and now pointed at: it stays while pointed at.
    barHover.value = true;
  } else if (barHover.value && !barCloseTimer) scheduleBarClose();
}
watch(() => barAutoHide.value && barShown.value, on => {
  if (on) window.addEventListener('mousemove', onBarMouseMove, { capture: true, passive: true });
  else { window.removeEventListener('mousemove', onBarMouseMove, { capture: true } as any); mouseOnBar = false; }
});
function onBarFocusIn(e: FocusEvent) {
  const t = e.target as HTMLElement | null;
  barFocus.value = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
function onBarFocusOut() { barFocus.value = false; }
// A menu closed with the mouse already elsewhere: the bar goes up shortly.
watch(barMenuOpen, open => { if (!open && barHover.value && !mouseOnBar) scheduleBarClose(); });
// Pinned by the key, the bar goes up again on the next press.
function toggleBarPinned() {
  if (!barAutoHide.value) return;
  clearBarTimers();
  if (barShown.value) { barPinned.value = false; barHover.value = false; }
  else barPinned.value = true;
}
watch(barAutoHide, on => { if (!on) { clearBarTimers(); barHover.value = false; barPinned.value = false; } });
// While the bar is up, the Pyr gem sits at the left end of the layer tab row
// (Ames); it is drawn by CSS from this, and pointing at it brings the bar down.
document.body.style.setProperty('--nge-pyr-gem', `url("${pyrIcon}")`);
// A click on the gem brings the bar down at once.
document.addEventListener('click', e => {
  if (!barTucked.value) return;
  const t = e.target as HTMLElement | null;
  if (!t?.classList?.contains('neuroglancer-layer-panel')) return;
  if (e.clientX - t.getBoundingClientRect().left > 40) return;
  clearBarTimers();
  barHover.value = true;
});
watch([barAutoHide, barShown], ([on, shown]) => {
  document.body.classList.toggle('nge-bar-autohide', on);
  document.body.classList.toggle('nge-bar-tucked', on && !shown);
}, { immediate: true });

// While the bar is up, your own unread notifications show as a dot in the
// top right corner of the 3D view (Ames). Only the bell's personal count:
// help requests, chat and the Admin tab are not about you. A click on the dot
// opens the bell. With no 3D view on screen it sits in the window's top right corner.
const tuckedNotifCount = computed(() => barTucked.value
  ? Math.max(0, backendStore.unreadNotificationCount - backendStore.unreadStaffNotificationCount) : 0);
let notifDot: HTMLButtonElement | null = null;
let notifDotTimer: ReturnType<typeof setInterval> | null = null;
let notifDotHtml = '';
function placeNotifDot() {
  const n = tuckedNotifCount.value;
  if (!n) { notifDot?.remove(); return; }
  if (!notifDot) {
    notifDot = document.createElement('button');
    notifDot.type = 'button';
    notifDot.className = 'nge-notif-dot';
    notifDot.addEventListener('click', e => { e.stopPropagation(); showNotifications.value = true; });
    // Clicks and drags on it must not reach the 3D view under it.
    for (const t of ['pointerdown', 'mousedown', 'wheel']) notifDot.addEventListener(t, e => e.stopPropagation());
  }
  const bell = toolbarDefs.value.find(d => d.id === 'notif')?.svg ?? '';
  // Only rewritten when it says something new: this runs every second.
  const html = `<span class="nge-notif-dot-icon">${bell}</span><span>${capCount(n)}</span>`;
  if (notifDotHtml !== html) {
    notifDotHtml = html;
    notifDot.innerHTML = html;
    notifDot.title = `${n} unread notification${n === 1 ? '' : 's'}. Click to open them.`;
  }
  // Already in a 3D panel that is still shown: nothing to look for.
  const at = notifDot.parentElement;
  if (at && at.classList.contains('nge-3d-panel') && at.isConnected && at.offsetWidth > 0) return;
  // The 3D view is rebuilt when the layout changes, so look for it each time.
  const panel = [...document.querySelectorAll<HTMLElement>('.nge-3d-panel')].find(p => p.offsetWidth > 0);
  const home = panel ?? document.body;
  notifDot.classList.toggle('nge-notif-dot--corner', !panel);
  if (notifDot.parentElement !== home) home.appendChild(notifDot);
}
watch(tuckedNotifCount, n => {
  placeNotifDot();
  if (n && !notifDotTimer) notifDotTimer = setInterval(placeNotifDot, 1000);
  if (!n && notifDotTimer) { clearInterval(notifDotTimer); notifDotTimer = null; }
}, { immediate: true });
onUnmounted(() => { window.removeEventListener('mousemove', onBarMouseMove, { capture: true } as any); clearBarTimers(); if (notifDotTimer) clearInterval(notifDotTimer); notifDot?.remove(); });

</script>

<template>
  <login-modal />
  <LanternBar />
  <!-- <annotation-panel /> --> <!-- Hidden: users pick cells from Cell Library instead -->
  <achievement-toast />
  <community-milestone />
  <play-takeover />
  <staging-announcement />
  <!-- Test sites only (util/toolbar_staging.ts). -->
  <staging-test-panel v-if="STAGING_TEST_AVAILABLE" />
  <command-palette
    ref="cmdPalette"
    @open-profile="showProfile = true"
    @open-recap="openWeekRecap()"
    @open-leaderboard="showLeaderboard = true"
    @open-settings="profileInitialTab = 'settings'; showProfile = true"
    @open-help="cellLibraryInitialTab = 'help'; showCellLibrary = true"
    @open-queue="showQueue = true"
    @open-cells="showCellLibrary = true"
    @open-feed="showFeed = true"
    @open-dataset-selector="showDatasetSelector = true"
    @open-dataset-stats="openDatasetStatsHome()"
  />
  <activity-feed-panel v-if="showFeed" @hide="showFeed = false" />
  <access-request-panel v-if="showAccess" @hide="showAccess = false" />
  <access-review-bar />
  <hunt-places-box />
  <hunt-report-card v-if="huntBackend.isAdmin" />
  <build-queue-card v-if="huntBackend.isAdmin" />
  <help-build-box />
  <test-review-bar />
  <test-queue-card />
  <!-- Help requests now live in Cell Library's Help tab -->
  <proofreading-queue-panel v-if="showQueue" @hide="showQueue = false" />
  <!-- Race the Lab (Ames 2026-11-30): the 18 ganglion cells before the class gets them. -->
  <RaceTheLabCard />
  <RaceCheer />
  <RaceAwards />
  <cell-library-panel v-if="showCellLibrary" :initial-tab="cellLibraryInitialTab" @hide="showCellLibrary = false; cellLibraryInitialTab = undefined" />
  <batch-processor-panel v-if="showBatchProcessor" @hide="showBatchProcessor = false" />
  <tag-mode-panel v-if="showTagMode" @hide="showTagMode = false" />
  <highlight-mode-panel v-if="showHighlight" @hide="showHighlight = false" />
  <!-- Mentor mode and Team mode: shows only for an invitation or a live session. -->
  <team-panel />
  <!-- "A newer version is out": only when the game was updated since this page loaded. -->
  <version-notice />
  <flight-mode v-if="showFlightMode" @hide="showFlightMode = false" />
  <photo-mode v-if="showPhotoMode" @hide="showPhotoMode = false" />
  <pyr-arcade v-if="showArcade" @hide="showArcade = false" />
  <lab-meeting-show v-if="showLabMeeting" :full="labMeetingFull" @hide="showLabMeeting = false" />
  <volumes-overlay v-visible="showModal" @hide="showModal = false" />
  <dataset-selector-panel v-if="showDatasetSelector" @hide="showDatasetSelector = false" />
  <TreeDoorPrompt v-if="showTreeDoor" :fly="FLY_TREE_VIEW" @close="showTreeDoor = false" />
  <TreeInfoBox v-if="TREE_VIEW" :fly="FLY_TREE_VIEW" />
  <ForestBar v-if="FOREST_VIEW" />
  <MenorahBar v-if="MENORAH_VIEW" />
  <!-- Invite only for now (Ames 2026-10-24): players not on Pilot testers. -->
  <beta-gate />
  <principles-gate />
  <user-profile-panel v-if="showProfile" :key="profileKey" :view-user-id="profileUserId" :initial-tab="profileInitialTab" @hide="onProfileHide" @open-settings="profileInitialTab = 'settings'; showProfile = true" />
  <feedback-modal v-if="showFeedback" :quick-shot="quickShot" @hide="showFeedback = false; quickShot = null" />
  <nurro-profile v-if="showNurroProfile" @hide="showNurroProfile = false" />
  <!-- Always a peek on desktop (Ames 2026-09-30): no dim, the site stays usable, a click elsewhere puts it away (except on the bug report, #512). Phones keep the sheet. -->
  <leaderboard-panel v-if="showLeaderboard" :peek="leaderboardPeek || !isMobileRef" @hide="showLeaderboard = false; leaderboardPeek = false" />
  <dataset-stats-panel v-if="showDatasetStats" :peek="!isMobileRef" @hide="showDatasetStats = false" />
  <settings-panel v-if="showSettings" @hide="showSettings = false" />
  <!-- Out of the way while the profile is open, as it was when the profile closes (Ames 2026-10-22:
       "the hunt box overlapping profile when I click achievement") -->
  <hunt-panel v-if="showHunt" v-show="!showProfile" :hunt-id="huntPanelId" :test="huntPanelTest" @hide="showHunt = false; huntPanelTest = false" @pick="pickHunt" />
  <!-- Each gem's answer on the spot; the start of a Hunt (Ames 2026-10-21) -->
  <hunt-gem-fx />
  <hunt-begins @open="openHunt" />
  <black-friday-banner />
  <hunt-opening />
  <notification-feed-panel :visible="showNotifications" @hide="showNotifications = false" @open-help="cellLibraryInitialTab = 'help'; showCellLibrary = true" />
  <chat-panel v-if="showChat" @hide="showChat = false" />
  <play-button />
  <!-- The Ask dock is now the single command surface: it searches the same
       catalog CommandPalette builds (passed in headless) so navigation runs
       instantly, and only falls through to the model for real questions. -->
  <!-- Self-contained: listens for nge:prompt-username (fired after Tutorial 1)
       and no-ops if the user already has a handle or dismissed it before. -->
  <username-prompt />
  <TutorialSurvey />

  <assistant-dock
    :show="showAssistant"
    :ui-state="assistantUiState"
    :search-commands="searchCommands"
    :run-command-by-id="runCommandById"
    :list-keys="listKeys"
    @hide="showAssistant = false"
  />
  <div id="extensionBar" @focusin="onBarFocusIn" @focusout="onBarFocusOut">
    <holiday-lights />
    <div class="ng-extend-logo">
      <!-- Click → hard refresh. Reloads the bundle from the server (skips
           the disk cache so a freshly-deployed JS hits the user without a
           manual Ctrl+F5). Tour step #2 explains this. -->
      <a href="#" title="EyeWire II — click to hard refresh"
         @click.prevent="hardRefresh">
        <img :src="pyrIcon" class="nge-pyr-logo" />
      </a>
    </div>
    <!-- AI guide + Dataset live on the left edge (Amy 2026-08-17). -->
    <button class="nge-ask-btn" :class="{ 'nge-ask-btn--active': showAssistant }"
            @click="showAssistant = !showAssistant"
            title="Nurro, your guide">
      <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;">forum</span>
      <span class="nge-ask-label">AI</span>
    </button>
    <button class="nge-dataset-btn" @click="showDatasetSelector = !showDatasetSelector"
            :title="'Current dataset: ' + currentDatasetName + ' — click to switch'">
      <span v-if="currentDatasetIcon" class="nge-dataset-species">{{ currentDatasetIcon }}</span>
      <span v-else class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;">database</span>
      <span class="nge-dataset-label">{{ currentDatasetAbbrev }}</span>
    </button>
    <!-- Play (util/play.ts): what is being played, a click to change or stop (Ames 2026-11-10). -->
    <button v-if="play.on" class="nge-play-chip" :class="'nge-play-chip--' + play.on" @click="onPlayChip"
            :title="showCellLibrary ? 'Playing ' + playLabel() + '. Click to hide the box.' : 'Playing ' + playLabel() + '. Click to show your cell again.'">
      <!-- The play icon says "Playing" (Ames 2026-11-12: less space). -->
      <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>
      <span>{{ playLabel() }}</span>
    </button>
    <!-- The pill now shows and hides the box, so on Retina switching (BC
         Challenge or Cilia Quests) or stopping has its own small button. -->
    <button v-if="play.on && offersChoice()" class="nge-play-switch" type="button" @click="choosePlay"
            title="Change what you play, or stop playing" aria-label="Change what you play, or stop playing">
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4h7.5M7.5 2l2 2-2 2M10 8H2.5M4.5 6l-2 2 2 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <!-- Everywhere else (MEC, the Sandbox) there is nothing to switch to, so
         the small button stops playing (Ames 2026-11-14: no way out on MEC). -->
    <button v-else-if="play.on" class="nge-play-switch" type="button" @click="stopPlay"
            title="Stop playing" aria-label="Stop playing">
      <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor"/></svg>
    </button>
    <div id="insertNGTopBar" class="flex-fill"></div>
    <transition name="nge-share-toast">
      <div v-if="shareCopied" class="nge-share-toast">
        <div class="nge-share-toast-icon">
          <!-- Back neuron (offset up-left) -->
          <svg class="nge-share-neuron nge-share-neuron--back" viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <filter id="shareNeuronGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur in="SourceGraphic" stdDeviation="0.7" result="b1"/>
                <feGaussianBlur in="SourceGraphic" stdDeviation="2" result="b2"/>
                <feMerge><feMergeNode in="b2"/><feMergeNode in="b1"/><feMergeNode in="SourceGraphic"/></feMerge>
              </filter>
              <radialGradient id="shareSomaGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#80f0ff" stop-opacity="1"/>
                <stop offset="60%" stop-color="#20d0ff" stop-opacity="0.8"/>
                <stop offset="100%" stop-color="#00a0e0" stop-opacity="0.2"/>
              </radialGradient>
            </defs>
            <g filter="url(#shareNeuronGlow)">
              <!-- Apical trunk + tuft -->
              <path d="M30 30 L29 22 L27 14 L24 6" stroke="#18cfff" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>
              <path d="M27 14 L33 10 L40 7" stroke="#15c8f8" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
              <path d="M27 14 L21 10 L14 8" stroke="#15c8f8" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
              <path d="M24 6 L20 2" stroke="#0ab0e0" stroke-width="0.6" stroke-linecap="round" opacity="0.5"/>
              <path d="M24 6 L28 2" stroke="#0ab0e0" stroke-width="0.6" stroke-linecap="round" opacity="0.5"/>
              <!-- Basal dendrites -->
              <path d="M30 32 L24 38 L18 44" stroke="#15c8f8" stroke-width="1.0" stroke-linecap="round" opacity="0.65"/>
              <path d="M30 32 L36 38 L42 44" stroke="#15c8f8" stroke-width="1.0" stroke-linecap="round" opacity="0.65"/>
              <path d="M30 32 L30 42 L30 52" stroke="#10b8e8" stroke-width="0.9" stroke-linecap="round" opacity="0.55"/>
              <path d="M18 44 L14 50" stroke="#0ab0e0" stroke-width="0.6" stroke-linecap="round" opacity="0.4"/>
              <path d="M42 44 L46 50" stroke="#0ab0e0" stroke-width="0.6" stroke-linecap="round" opacity="0.4"/>
              <!-- Soma -->
              <circle cx="30" cy="30" r="4" fill="url(#shareSomaGrad)"/>
            </g>
          </svg>
          <!-- Front neuron (offset down-right, brighter) -->
          <svg class="nge-share-neuron nge-share-neuron--front" viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg">
            <g filter="url(#shareNeuronGlow)">
              <path d="M30 30 L29 22 L27 14 L24 6" stroke="#5be3ff" stroke-width="1.8" stroke-linecap="round" opacity="1"/>
              <path d="M27 14 L33 10 L40 7" stroke="#4dd8f8" stroke-width="1.1" stroke-linecap="round" opacity="0.85"/>
              <path d="M27 14 L21 10 L14 8" stroke="#4dd8f8" stroke-width="1.1" stroke-linecap="round" opacity="0.85"/>
              <path d="M24 6 L20 2" stroke="#3acaee" stroke-width="0.7" stroke-linecap="round" opacity="0.65"/>
              <path d="M24 6 L28 2" stroke="#3acaee" stroke-width="0.7" stroke-linecap="round" opacity="0.65"/>
              <path d="M30 32 L24 38 L18 44" stroke="#4dd8f8" stroke-width="1.1" stroke-linecap="round" opacity="0.8"/>
              <path d="M30 32 L36 38 L42 44" stroke="#4dd8f8" stroke-width="1.1" stroke-linecap="round" opacity="0.8"/>
              <path d="M30 32 L30 42 L30 52" stroke="#3acaee" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
              <path d="M18 44 L14 50" stroke="#3acaee" stroke-width="0.7" stroke-linecap="round" opacity="0.5"/>
              <path d="M42 44 L46 50" stroke="#3acaee" stroke-width="0.7" stroke-linecap="round" opacity="0.5"/>
              <circle cx="30" cy="30" r="4.5" fill="url(#shareSomaGrad)"/>
            </g>
          </svg>
        </div>
        <div class="nge-share-toast-text">Link copied to clipboard</div>
        <div class="nge-share-toast-actions">
          <button class="nge-share-action" title="Save screenshot"
                  @click="shareActionScreenshot">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none"
                 stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 8h3l2-2.5h8L18 8h3v11H3z"/>
              <circle cx="12" cy="13.5" r="3.8"/>
            </svg>
          </button>
          <button class="nge-share-action" title="Photo mode: full screen 3D, spin, save a picture or a spin"
                  @click="shareActionPhoto">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none"
                 stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/>
              <path d="M8.5 12a3.5 3.5 0 1 0 1-2.45"/><path d="M8.5 8.2v1.6h1.6"/>
            </svg>
          </button>
          <button class="nge-share-action" title="Email link"
                  @click="shareActionEmail">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none"
                 stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="1.5"/>
              <path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>
            </svg>
          </button>
          <button class="nge-share-action" title="Post to X"
                  @click="shareActionX">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M17.5 3h3.2l-7 8 8.2 10h-6.4l-5-6.5L4.7 21H1.5l7.5-8.5L1.2 3h6.6l4.5 6zm-1.1 16.2h1.8L7.7 4.7H5.8z"/>
            </svg>
          </button>
          <button class="nge-share-action" title="Share to Facebook"
                  @click="shareActionFacebook">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M14 7h3V4h-3c-1.93 0-3.5 1.57-3.5 3.5V10H8v3h2.5v8h3v-8H16l1-3h-3.5V7.5c0-.28.22-.5.5-.5z"/>
            </svg>
          </button>
        </div>
      </div>
    </transition>
    <screenshot-dialog :show="showScreenshotDialog" @close="showScreenshotDialog = false" />
    <button v-if="volumes.length" @click="showModal = true">Volumes ({{ volumes.length }})</button>
    <!-- 🔥 streak: its fire, its click and its card live in StreakChip.vue -->
    <!-- EyeWire Radio: bottom right, teleported to the body. Not until the
         player is past the beta gate: its screen covers the control. -->
    <RadioPlayer v-if="login.sessions.length > 0 && betaGate === 'in' && !useUserPreferencesStore().prefs.hideRadio" />
    <StreakChip v-if="login.sessions.length > 0 && stats.currentStreak > 0" :current="stats.currentStreak" :best="stats.longestStreak" />
    <div class="nge-toolbar-icons" v-if="login.sessions.length > 0">
      <!-- The Hunt: only while one is announced, running or just over. -->
      <button v-if="huntPill" class="nge-hunt-pill" :class="`nge-hunt-pill--${huntPill.phase}`"
              :title="huntPill.phase === 'live' ? 'The Hunt is on: open it' : huntPill.phase === 'announced' ? 'A Hunt is coming' : 'The Hunt is over: see the winners'"
              @click="openHunt(huntPill.id)">
        <svg class="nge-hunt-pill-gem" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M7 3h10l4 6-9 12L3 9z" fill="currentColor" opacity="0.9"/><path d="M3 9h18M9 3l3 6 3-6M12 9v12" fill="none" stroke="rgba(8,13,26,0.55)" stroke-width="1.2"/>
        </svg>
        <span class="nge-hunt-pill-word">{{ huntPill.word }}</span>
        <span v-if="huntPill.time" class="nge-hunt-pill-time"><span v-for="(p, i) in clockParts(huntPill.time)" :key="i" :class="{ 'nge-digit': p.d }">{{ p.c }}</span></span>
      </button>
      <!-- Help build a Hunt: an invited helper's cells (hunt_build.ts). -->
      <button v-if="buildState.mine.length" class="nge-hunt-pill nge-hunt-pill--build" title="Help build a Hunt: suggest merges and cuts"
              @click="buildState.helping = !buildState.helping">
        <svg class="nge-hunt-pill-gem" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M7 3h10l4 6-9 12L3 9z" fill="currentColor" opacity="0.9"/><path d="M3 9h18M9 3l3 6 3-6M12 9v12" fill="none" stroke="rgba(8,13,26,0.55)" stroke-width="1.2"/>
        </svg>
        <span class="nge-hunt-pill-word">Help build</span>
      </button>
      <button class="nge-icon-btn nge-feedback-btn" title="Submit an issue or feedback"
              @click="showFeedback = true">
        <!-- A bug (Amy 2026-09-30), whose legs scurry on hover and click. -->
        <svg class="nge-bug" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#dfe6f2"
             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <g class="nge-bug-legs nge-bug-legs--l">
            <path d="M8.2 11 L4.6 9"/><path d="M7.9 14.2 H3.9"/><path d="M8.2 17.2 L4.6 19.4"/>
          </g>
          <g class="nge-bug-legs nge-bug-legs--r">
            <path d="M15.8 11 L19.4 9"/><path d="M16.1 14.2 H20.1"/><path d="M15.8 17.2 L19.4 19.4"/>
          </g>
          <path d="M10.4 6.2 L8.6 3.8 M13.6 6.2 L15.4 3.8"/>
          <circle cx="12" cy="7.9" r="2.3"/>
          <rect x="8" y="10.1" width="8" height="10.4" rx="4"/>
          <path d="M12 10.8 V19.6"/>
        </svg>
      </button>
      <button
        v-for="icon in visibleToolbar"
        :key="icon.id"
        :data-icon-id="icon.id"
        class="nge-icon-btn"
        :class="{
          'nge-icon-btn--badge': (icon.badge && icon.badge() > 0) || (icon.adminBadge && icon.adminBadge() > 0),
          'nge-icon-btn--mention': icon.id === 'chat' && chatMentionPending,
          'nge-icon-btn--active': isIconActive(icon.id),
          'nge-icon-btn--fresh': freshIcons.has(icon.id),
          'nge-icon-btn--off': icon.id === 'highlight' && !!highlightOff,
          'nge-icon-btn--idle': icon.id === 'undelete' && undeleteCount === 0,
          'nge-spraying': icon.id === 'highlight' && spraying,
          'nge-icon-btn--dragging': dragId === icon.id,
          'nge-icon-btn--drag-over': dragOverId === icon.id && dragId !== icon.id,
        }"
        :title="icon.id === 'highlight' && highlightOff ? highlightOff : icon.label + '. Drag to reorder.'"
        :aria-disabled="icon.id === 'highlight' && highlightOff ? 'true' : undefined"
        draggable="true"
        @dragstart="onIconDragStart($event, icon.id)"
        @dragend="onIconDragEnd"
        @dragover="onIconDragOver($event, icon.id)"
        @dragleave="onIconDragLeave(icon.id)"
        @drop="onIconDrop($event, icon.id)"
        @click="icon.action()"
      ><span v-if="icon.svg" v-html="icon.svg"></span><img v-else-if="icon.img" :src="icon.img" class="nge-toolbar-icon-img" /><template v-else>{{ icon.emoji }}</template><span v-if="icon.badge && icon.badge() > 0" class="nge-toolbar-badge" :class="{ 'nge-toolbar-badge--chat': icon.id === 'chat', 'nge-toolbar-badge--beside': icon.adminBadge && icon.adminBadge() > 0 }">{{ capCount(icon.badge()) }}</span><span v-if="icon.adminBadge && icon.adminBadge() > 0" class="nge-toolbar-badge nge-toolbar-badge--admin" :title="`${icon.adminBadge()} unread in Admin`">{{ icon.adminBadge() }}</span></button>
    </div>

    <!-- Player view (Ames 2026-10-25): an admin seeing the game as players do.
         Shown only while it is on; a click goes back to admin view. The dot
         means admin or triage notifications are waiting. -->
    <button v-if="backendStore.isAdmin && backendStore.playerView" type="button" class="nge-player-view-chip"
            :title="backendStore.unreadStaffNotificationCount > 0 ? `Player view is on. ${backendStore.unreadStaffNotificationCount} admin notifications waiting. Click for admin view.` : 'Player view is on: admin things are hidden. Click for admin view.'"
            @click="backendStore.setPlayerView(false)">Player view<span v-if="backendStore.unreadStaffNotificationCount > 0" class="nge-player-view-dot" aria-label="Admin notifications waiting"></span></button>
    <button v-if="login.sessions.length > 0" class="nge-icon-btn" @click="profileUserId = null; showProfile = true" id="profileBtn" title="My Profile"><svg viewBox="2.6 1.6 10.8 13.2" fill="none" style="width:1em;height:1em;vertical-align:middle;color:#cfdcef"><circle cx="8" cy="5.4" r="2.9" stroke="currentColor" stroke-width="1.5"/><path d="M3.4 14c0-2.7 2.1-4.6 4.6-4.6s4.6 1.9 4.6 4.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    <!-- Phones: the leaderboard, where the layer side panel's sliders used to
         sit (Ames 2026-10-05). The side panel is a desktop tool; on a phone
         its button is hidden (mobile.css). -->
    <button v-if="isMobileRef" class="nge-icon-btn" id="mobileLeaderboardBtn" title="Leaderboard" aria-label="Leaderboard"
            @click="mobileOpenPanel('leaderboard')"><span v-html="LEADERBOARD_SVG"></span></button>
    <dropdown-list dropdown-group="extension-bar-right" id="hamburger" class="rightMost" title="Resources and tutorials">
      <template #buttonTitle><span v-html="RESOURCES_MENU_SVG"></span></template>
      <template #listItems>
        <!-- Grouped (Amy 2026-09-25: "more structured organization"). Each
             tutorial appears once: the old list had a "Reset Tutorial N" AND a
             named entry for the same tutorial (both start it from step 0).
             The Merge / Split / Find path video links were dropped: those
             tools live in the top bar, and the Cut & Merge tutorial covers
             them (the Find Path video stays in the Ask dock / Ctrl+K). -->
        <!-- The big tree's share link (util/neuron_lights.ts): only what works
             there, signed out, on the tree (Ames 2026-12-02: "do any of the
             hamburger menu options work?"). -->
        <template v-if="!TREE_VIEW">
        <li class="nge-menu-heading" @click.stop>Guided tour</li>
        <li>
          <div class="logoutButton button nge-menu-item" @click="tutorialStore.activeTutorial = 4; tutorialStore.setTutorialStep(0); closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🧭</span><span>Site Tour</span>
          </div>
        </li>
        <!-- The new player Starship tour, played again any time (Ames
             2026-11-17: the chat rocket is retired, so this is the way back). -->
        <li>
          <div class="logoutButton button nge-menu-item" @click="closeHamburger(); playIntro()">
            <span class="nge-menu-num nge-menu-num--icon">🚀</span><span>Starship Tour</span>
          </div>
        </li>
        <!-- Lab meeting (Ames 2026-12-05): admins only on the live site until it is launched. -->
        <li v-if="labMeetingInMenu">
          <div class="logoutButton button nge-menu-item" @click="closeHamburger(); showLabMeeting = true">
            <span class="nge-menu-num nge-menu-num--icon">🎬</span><span>Lab meeting, Dec 7</span>
          </div>
        </li>
        <!-- For the talk's demos (Ames 2026-12-07): two parts of the Starship tour, one click each. -->
        <li v-if="labMeetingInMenu">
          <div class="logoutButton button nge-menu-item" @click="closeHamburger(); replayMicronsJump()">
            <span class="nge-menu-num nge-menu-num--icon">🚀</span><span>Demo: warp to MICrONS</span>
          </div>
        </li>
        <li v-if="labMeetingInMenu">
          <div class="logoutButton button nge-menu-item" @click="closeHamburger(); jumpToIntroStep('spike')">
            <span class="nge-menu-num nge-menu-num--icon">⚡</span><span>Demo: fire an action potential</span>
          </div>
        </li>
        <li class="nge-menu-heading" @click.stop>Tutorials</li>
        <li>
          <div class="logoutButton button nge-menu-item" @click="tutorialStore.activeTutorial = 1; tutorialStore.setTutorialStep(0); closeHamburger()">
            <span class="nge-menu-num">1</span><span>Get Started</span><span v-if="tutorialsDone.has(1)" class="nge-menu-done" title="Finished: you have this one's Achievement">✓</span>
          </div>
        </li>
        <li>
          <!-- Merge and Cut run on practice cells one learner at a time: the
               start goes through a gate (tutorial-3.ts) that offers a place in
               line when the cells are held. -->
          <div class="logoutButton button nge-menu-item" @click="startTutorial(3); closeHamburger()">
            <span class="nge-menu-num">2</span><span>Merge</span><span v-if="tutorialsDone.has(3)" class="nge-menu-done" title="Finished: you have this one's Achievement">✓</span>
          </div>
        </li>
        <li>
          <div class="logoutButton button nge-menu-item" @click="startTutorial(5); closeHamburger()">
            <span class="nge-menu-num">3</span><span>Cut</span><span v-if="tutorialsDone.has(5)" class="nge-menu-done" title="Finished: you have this one's Achievement">✓</span>
          </div>
        </li>
        <!-- Annotations (Ames 2026-10-23, player report 220): layers, color,
             stepping, more than one layer, the tools and Size, Find Path. -->
        <li>
          <div class="logoutButton button nge-menu-item" @click="tutorialStore.activeTutorial = 15; tutorialStore.setTutorialStep(0); closeHamburger()">
            <span class="nge-menu-num">4</span><span>Annotations</span><span v-if="tutorialsDone.has(15)" class="nge-menu-done" title="Finished: you have this one's Achievement">✓</span>
          </div>
        </li>
        <!-- Advanced Interface after Merge, Cut and Annotations (Ames
             2026-11-12: Annotations straight after Cut). -->
        <li>
          <div class="logoutButton button nge-menu-item" @click="tutorialStore.activeTutorial = 2; tutorialStore.setTutorialStep(0); closeHamburger()">
            <span class="nge-menu-num">5</span><span>Advanced Interface</span><span v-if="tutorialsDone.has(2)" class="nge-menu-done" title="Finished: you have this one's Achievement">✓</span>
          </div>
        </li>
        <!-- Retina access (Ames 2026-10-16): the Dataset Access form, in the
             game. Number 5, straight after Advanced Interface (Ames
             2026-10-23), the next step once the tutorials are done. -->
        <li>
          <div class="logoutButton button nge-menu-item nge-menu-access" @click="openAccessPanel()">
            <span class="nge-menu-num">6</span><span>Ask for Edit Access{{ accessLabel ? ` (${accessLabel})` : '' }}</span>
          </div>
        </li>
        <!-- The Proofreading Test (Ames, 2026-10-10): one cell with several
             mistakes, scored by the server; a pass opens production. Shown
             once a test is registered and enabled. -->
        <li v-if="testStatus && testStatus.test">
          <div class="logoutButton button nge-menu-item" @click="startProofreadingTest(); closeHamburger()">
            <span class="nge-menu-num">{{ testStatus.passed ? '✓' : '7' }}</span>
            <span>Proofreading Test (DO NOT TAKE, WIP){{ testStatus.passed ? ' (passed)' : testStatus.queue?.called_until ? ' (your turn)' : testStatus.queue?.position ? ` (in line, ${testStatus.queue.position})` : (testStatus.free === false && !testStatus.mine) ? ' (in use)' : '' }}</span>
          </div>
        </li>
        <!-- Standalone cut exercises (Ames, 2026-10-06): each opens on its
             merged view and is done when its two points are on different
             segments. A tick marks the ones this browser has finished. -->
        <li class="nge-menu-heading" @click.stop>Merger Sandbox</li>
        <!-- One entry: a merger is assigned, the next free one this player
             has not cut yet (Ames, 2026-10-08). The count is theirs. -->
        <li>
          <div class="logoutButton button nge-menu-item" @click="startNextSandbox(); closeHamburger()">
            <span class="nge-menu-num">{{ sandboxCut >= SANDBOX_CELLS.length ? '✓' : sandboxCut }}</span><span>Cut the mergers ({{ sandboxCut }} of {{ SANDBOX_CELLS.length }})</span>
          </div>
        </li>
        <!-- Cells that stop too soon: merge the missing pieces back on
             (Ames, 2026-10-24). -->
        <li class="nge-menu-heading" @click.stop>Extension Sandbox</li>
        <li>
          <div class="logoutButton button nge-menu-item" @click="startNextExtension(); closeHamburger()">
            <span class="nge-menu-num">{{ extensionFinished >= EXTENSION_CELLS.length ? '✓' : extensionFinished }}</span><span>Find the missing pieces ({{ extensionFinished }} of {{ EXTENSION_CELLS.length }})</span>
          </div>
        </li>
        <!-- Quests (Ames 2026-11-10): how to do a Cilia Quest, on the lab's
             own example cell (src/tutorial-cilia.ts). -->
        <li class="nge-menu-heading" @click.stop>Quests</li>
        <li>
          <div class="logoutButton button nge-menu-item" @click="startTutorial(14); closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🔬</span><span>Cilia Quest Training</span><span v-if="tutorialsDone.has(14)" class="nge-menu-done" title="Finished: you have this one's Achievement">✓</span>
          </div>
        </li>
        <!-- Nseraf's guide to proofreading Müller glia (forum, 2026-12-12),
             on his own finished cells (src/tutorial-muller-glia.ts). -->
        <li>
          <div class="logoutButton button nge-menu-item" @click="startTutorial(16); closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🌿</span><span>Müller Glia Proofreading</span>
          </div>
        </li>
        </template>
        <li class="nge-menu-heading" @click.stop>Just for fun</li>
        <!-- Mind Control, the mini game (Ames 2026-11-13: "can we put this game
             as a link in the Pyr hamburger menu too?"), for every player since
             2026-12-08 ("link up browser experience in Pyr"). It opens in a
             new tab ("make sure in Pyr it opens in a new tab"): the game
             changes the data under the view, and the player's own tab stays
             as it is. Built as the menu's other new tab links are
             (SIGNAL_OPEN is the game's one switch). -->
        <li v-if="SIGNAL_OPEN">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" :href="SIGNAL_HREF" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🧠</span><span>Mind Control ↗</span>
          </a>
        </li>
        <li v-if="ARCADE_ENABLED">
          <div class="logoutButton button nge-menu-item" @click="showArcade = true; closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🕹️</span><span>Pyr Arcade</span>
          </div>
        </li>
        <li>
          <div class="logoutButton button nge-menu-item" @click="showPhotoMode = true; closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">📷</span><span>Photo Mode</span>
          </div>
        </li>
        <li class="nge-menu-heading" @click.stop>Learn more</li>
        <!-- The Proofreading Guide link was taken out (Ames 2026-10-16): the old
             guide no longer matches Pyr. -->
        <!-- The tree's share link (Ames 2026-12-02): the way in to Pyr, and
             our pictures of brains to look at next. -->
        <!-- The two trees, each a link away from the other; the fly's cell
             itself in FlyWire (Ames 2026-12-04). -->
        <li v-if="FOREST_OPEN && TREE_VIEW && !FOREST_VIEW">
          <a class="logoutButton button nge-menu-item" href="/?tree=forest" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🌲</span><span>See the neuron forest</span>
          </a>
        </li>
        <li v-if="TREE_VIEW && (!FLY_TREE_VIEW || FOREST_VIEW)">
          <a class="logoutButton button nge-menu-item" href="/?tree=fly" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🪰</span><span>See the fly's tree</span>
          </a>
        </li>
        <li v-if="FLY_TREE_VIEW || MENORAH_VIEW || FOREST_VIEW">
          <a class="logoutButton button nge-menu-item" href="/?tree" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🎄</span><span>See the mouse's tree</span>
          </a>
        </li>
        <li v-if="FLY_TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://codex.flywire.ai/app/cell_details?data_version=783&amp;root_id=720575940626979621" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🔗</span><span>This CT1 cell in FlyWire ↗</span>
          </a>
        </li>
        <li v-if="FLY_TREE_VIEW || MENORAH_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://flywire.ai" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🧠</span><span>FlyWire ↗</span>
          </a>
        </li>
        <li v-if="TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://connectome.quest/access.html#request" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">✨</span><span>Request early access to Pyr ↗</span>
          </a>
        </li>
        <li v-if="TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://whatisabrain.com/" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🧠</span><span>What's a brain? ↗</span>
          </a>
        </li>
        <li v-if="TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://amyleesterling.github.io/retina/" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">👁️</span><span>The retina ↗</span>
          </a>
        </li>
        <li v-if="TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://amyleesterling.github.io/microns/" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🌌</span><span>Mouse cortex (MICrONS) ↗</span>
          </a>
        </li>
        <li v-if="TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://amyleesterling.github.io/human-brain/" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">🔬</span><span>A cubic millimeter of human brain ↗</span>
          </a>
        </li>
        <!-- Laid out like the other rows, so it lines up on the left (Ames 2026-10-24). -->
        <li v-if="!TREE_VIEW">
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://forum.eyewire.org" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">💬</span><span>Forum ↗</span>
          </a>
        </li>
        <!-- The same list of every key that ? opens (util/key_list.ts). -->
        <li>
          <div class="logoutButton button nge-menu-item" @click="openKeyList(); closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">⌨️</span><span>Keyboard shortcuts</span>
          </div>
        </li>
        <!-- Terms of Use and Privacy Notice, interim version on connectome.quest
             while Princeton reviews it (Ames 2026-11-10). -->
        <li>
          <a class="logoutButton button nge-menu-item" target="_blank" rel="noopener" href="https://connectome.quest/terms/" @click="closeHamburger()">
            <span class="nge-menu-num nge-menu-num--icon">📄</span><span>Terms and Privacy ↗</span>
          </a>
        </li>
        <!-- Log out, last in the menu (Ames 2026-11-09). -->
        <li v-if="login.sessions.length > 0" class="nge-menu-logout">
          <div class="logoutButton button nge-menu-item" @click="logOutAll()">
            <span>Log out</span>
          </div>
        </li>
      </template>
    </dropdown-list>
    <!-- Far-right slot: mergeTopBars() relocates NG's ? (help) and the
         layer side panel toggle here, toggle last so it hugs the panel it
         opens (Amy 2026-08-17). -->
    <div id="ngFarRight"></div>
  </div>

  <!-- ── Mobile only: welcome sheet + bottom nav (util/mobile.ts) ───────── -->
  <!-- logged-in gates the Guide's link mode on VALID sessions only: a stale
       token in localStorage must not hide the Log in button (Amy: the
       landing pop-up needs login until you are actually in). -->
  <mobile-welcome
    v-if="isMobileRef"
    :show="showMobileWelcome"
    :logged-in="validLogins.length > 0"
    :login-checked="login.checked"
    :user-name="validLogins[0]?.name"
    @hide="exploreWithoutLogin"
    @login="mobileWelcomeLogin"
    @tour="startMobileTour"
    @open="mobileOpenPanel"
  />
  <mobile-tour v-if="isMobileRef" :show="showMobileTour" :logged-in="validLogins.length > 0"
    @finish="showMobileTour = false" />
  <teleport to="body">
  <nav v-if="isMobileRef" class="nge-mobile-nav">
    <button :class="{ 'nge-mnav--active': showCellLibrary }" data-mnav="cells" @click="mobileNavTap('cells')">
      <span class="nge-mnav-icon"><img :src="neuronIcon" class="nge-mnav-neuron" alt="" /></span>
      <span class="nge-mnav-label">Cells</span>
    </button>
    <button :class="{ 'nge-mnav--active': showChat }" data-mnav="chat" @click="mobileNavTap('chat')">
      <span class="nge-mnav-icon">💬</span>
      <span class="nge-mnav-label">Chat</span>
      <span v-if="chatStore.unreadCount > 0" class="nge-mnav-badge">{{ chatStore.unreadCount }}</span>
    </button>
    <button :class="{ 'nge-mnav--active': showTagMode }" data-mnav="tags" @click="showTagMode = !showTagMode">
      <span class="nge-mnav-icon">📍</span>
      <span class="nge-mnav-label">Tags</span>
    </button>
    <button :class="{ 'nge-mnav--active': showNotifications }" data-mnav="alerts" @click="showNotifications = !showNotifications">
      <span class="nge-mnav-icon">🔔</span>
      <span class="nge-mnav-label">Notifs</span>
      <span v-if="mobileNotifCount > 0" class="nge-mnav-badge">{{ capCount(mobileNotifCount) }}</span>
    </button>
    <button :class="{ 'nge-mnav--active': showMobileWelcome }" data-mnav="guide" @click="showMobileWelcome = true">
      <span class="nge-mnav-icon">✨</span>
      <span class="nge-mnav-label">Guide</span>
    </button>
  </nav>
  </teleport>
  <!-- "Now entering <dataset>" after a dataset switch (survives the reload). -->
  <DatasetTransition />
  <SegmentMarksPrompt />
  <RetinaModePrompt />
  <TwoDTools />
</template>

<style>
.dropdownList:last-child .dropdownMenu {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}

#extensionBar button {
  font-size: 10pt;
}


/* The re-parented neuroglancer top row. It used to be stretched to 100%
   so its flex:1 mouse readout had room; that readout is now a fixed corner
   chip, and the stretch painted the row's own #222 background across the
   whole elastic zone: the "random black bar" after the ? button. Let it
   shrink to content and blend into the bar (the flex-fill absorbs slack). */
#insertNGTopBar > div {
  width: auto;
  background: transparent !important;
  margin-bottom: 0 !important;
}
/* Add spacing between neuroglancer native icons next to Share */
#insertNGTopBar .neuroglancer-icon,
#insertNGTopBar button,
#ngFarRight .neuroglancer-icon,
#ngFarRight button {
  margin: 0 2px;
}
/* Far-right home for NG's relocated ? and layer-side-panel toggles. */
#ngFarRight {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  margin-right: 6px;
}
/* Hide selection details toggle from top bar (moved to Settings > Advanced) */
#insertNGTopBar .neuroglancer-icon[title*="election"],
#insertNGTopBar button[title*="election"] {
  display: none !important;
}

/* NG's Share button: the same pill as the AI and Data buttons on the left
   (height, radius, Orbitron caps, tint), so the three read as one family. */
#insertNGTopBar .neuroglancer-icon[title*="Share"],
#insertNGTopBar button[title*="hare"],
#insertNGTopBar .neuroglancer-share-button,
#insertNGTopBar [class*="share" i] {
  display: inline-flex !important;
  align-items: center !important;
  box-sizing: border-box !important;
  height: 30px !important;
  padding: 0 14px !important;
  background: rgba(74, 158, 255, 0.16) !important;
  border: 1px solid rgba(74, 158, 255, 0.5) !important;
  border-radius: 14px !important;
  color: #cfe0f5 !important;
  font-family: 'Orbitron', 'Inter', sans-serif !important;
  font-size: 11px !important;
  font-weight: 600 !important;
  letter-spacing: 0.08em !important;
  cursor: pointer !important;
  opacity: 1 !important;
  transition: background 0.15s, border-color 0.15s, color 0.15s !important;
}
#insertNGTopBar .neuroglancer-icon[title*="Share"]:hover,
#insertNGTopBar button[title*="hare"]:hover,
#insertNGTopBar .neuroglancer-share-button:hover,
#insertNGTopBar [class*="share" i]:hover {
  background: rgba(74, 158, 255, 0.22) !important;
  border-color: rgba(74, 158, 255, 0.5) !important;
  color: #eaf2ff !important;
}

#extensionBar {
  position: relative;   /* the holiday lights hang along its top edge */
  display: flex;
  height: 40px;
  align-items: center;
  background-color: var(--color-dark-bg);
  z-index: 30;
}

#extensionBar > * {
  height: 100%;
  display: flex;
  align-items: center;
}

#loginsDropdown li.none {
  opacity: 0.5;
  padding: 0 10px;
}

#loginsDropdown li > div:last-child {
  border-bottom: none;
}

#loginsDropdown li > div {
  display: grid;
  grid-template-columns: auto min-content;
  border-bottom: 1px solid #4a4a4a;
}

#loginsDropdown .loginData {
  display: grid;
  white-space: nowrap;
  padding: 10px;
}

#loginsDropdown .logoutButton {
  display: grid;
  align-content: center;
  justify-content: center;
  padding-left: 10px;
  padding-right: 10px;
  opacity: 0;
}

#loginsDropdown .loginRow:hover .logoutButton {
 opacity: 0.25;
}

#loginsDropdown .loginRow:hover .logoutButton:hover {
  opacity: 1;
  background-color: #db4437;
  cursor: pointer;
}

#loginsDropdown li.header {
  padding: 5px;
  background-color: #ffffff1c;
}

#loginsDropdown .loginData.expired {
  opacity: 0.5;
}

.ng-extend-logo {
  display: flex;
  align-items: center;
  padding: 0 6px 0 8px;
}
.ng-extend-logo > a {
  display: flex;
  align-items: center;
}
.nge-pyr-logo {
  /* Sized to match the toolbar SVG icons (18px content) — was 28px and
     visibly outsized everything else. The blue glow gives it identity
     without needing the extra pixels. */
  width: 22px;
  height: 22px;
  object-fit: contain;
  opacity: 0.95;
  filter: drop-shadow(0 0 6px rgba(74, 158, 255, 0.35));
  transition: opacity 0.15s, filter 0.15s;
}
.nge-pyr-logo:hover {
  opacity: 1;
  filter: drop-shadow(0 0 10px rgba(74, 158, 255, 0.5));
}

/* ── Share toast (holographic mini-modal) ── */
/* `#extensionBar > *` sets height:100% on every direct child — override that
   here, otherwise the absolute toast resolves 100% against the viewport and
   becomes a full-page-tall bar. Also pin display so flex centering works. */
.nge-share-toast {
  position: fixed;
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  height: auto !important;
  display: flex !important;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 18px 26px 16px;
  min-width: 240px;
  background: linear-gradient(135deg,
    rgba(8, 28, 48, 0.92) 0%,
    rgba(12, 18, 38, 0.94) 50%,
    rgba(8, 28, 48, 0.92) 100%);
  border: 1px solid rgba(74, 200, 255, 0.35);
  border-radius: 14px;
  color: #cfeaff;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.04em;
  white-space: nowrap;
  z-index: 9999;
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  box-shadow:
    0 8px 32px rgba(0, 0, 0, 0.45),
    0 0 24px rgba(74, 200, 255, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
  pointer-events: none;
  overflow: hidden;
}
.nge-share-toast::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 14px;
  padding: 1px;
  background: linear-gradient(135deg,
    rgba(74, 220, 255, 0.5),
    rgba(120, 0, 255, 0.15) 50%,
    rgba(0, 220, 200, 0.4));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
          mask-composite: exclude;
  animation: nge-share-border 4s ease-in-out infinite;
  pointer-events: none;
}
@keyframes nge-share-border {
  0%, 100% { opacity: 0.7; }
  50%      { opacity: 1; }
}

.nge-share-toast-icon {
  position: relative;
  width: 56px;
  height: 56px;
}
.nge-share-neuron {
  position: absolute;
  width: 44px;
  height: 44px;
  filter: drop-shadow(0 0 6px rgba(74, 200, 255, 0.5));
}
.nge-share-neuron--back {
  top: 0;
  left: 0;
  opacity: 0.55;
  animation: nge-share-neuron-breathe 2.6s ease-in-out infinite;
}
.nge-share-neuron--front {
  bottom: 0;
  right: 0;
  opacity: 1;
  filter: drop-shadow(0 0 8px rgba(91, 227, 255, 0.7));
  animation: nge-share-neuron-breathe 2.6s ease-in-out infinite 0.4s;
}
@keyframes nge-share-neuron-breathe {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.05); }
}

.nge-share-toast-text {
  position: relative;
  z-index: 1;
  text-shadow: 0 0 10px rgba(74, 200, 255, 0.4);
}

/* Action button row inside the share toast. The toast itself is
   pointer-events: none so it doesn't block viewer interaction; buttons
   override with pointer-events: auto so they're still clickable. */
.nge-share-toast-actions {
  position: relative;
  z-index: 2;
  display: flex;
  gap: 8px;
  margin-top: 4px;
}
.nge-share-action {
  pointer-events: auto;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(74, 158, 255, 0.12);
  border: 1px solid rgba(74, 200, 255, 0.32);
  border-radius: 8px;
  color: #cfeaff;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, transform 0.1s;
}
.nge-share-action:hover {
  background: rgba(74, 200, 255, 0.28);
  border-color: rgba(74, 200, 255, 0.7);
  color: #ffffff;
  transform: translateY(-1px);
}
.nge-share-action:active {
  transform: translateY(0);
}

.nge-share-toast-enter-active { transition: opacity 0.28s ease-out, transform 0.28s cubic-bezier(0.16, 1, 0.3, 1); }
.nge-share-toast-leave-active { transition: opacity 0.32s ease-in, transform 0.32s ease-in; }
.nge-share-toast-enter-from { opacity: 0; transform: translateX(-50%) translateY(-8px) scale(0.94); }
.nge-share-toast-leave-to   { opacity: 0; transform: translateX(-50%) translateY(-4px) scale(0.97); }

/* ── Dataset button: borderless to match the toolbar SVG icons.
   Same gentle hover wash as .nge-icon-btn. ── */
/* Ask and Dataset are the only labelled controls in a strip of icon buttons.
   They were 28px tall against the icons' 38px, with different horizontal
   padding from each other (8px vs 10px), so they sat short and unevenly
   spaced — the "weird padding". Both now match the icon buttons' height and
   share one padding value, so the whole bar sits on a single rhythm. */
#extensionBar .nge-dataset-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  /* Same pill as the AI button so the left cluster reads as one family
     (it was a bare 38px text row beside a 30px pill, which read as
     mashed-together labels — Amy's top-left spacing report). */
  height: 30px;
  padding: 0 14px;
  margin: 0 10px 0 5px;
  background: rgba(74, 158, 255, 0.1);
  border: 1px solid rgba(74, 158, 255, 0.42);
  border-radius: 14px;
  color: #cfdcef;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.08em;
  white-space: nowrap;
  cursor: pointer;
  opacity: 0.85;
  transition: background 0.15s, opacity 0.15s, color 0.15s;
}
.nge-dataset-label { padding-right: 2px; }
/* Play status in the top bar: the Play button's teal green, standing still (Ames 2026-11-12: no pulse). */
#extensionBar .nge-play-chip {
  display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 14px; margin: 0 10px 0 0;
  border-radius: 14px; border: 1px solid rgba(62, 236, 190, 0.6); background: rgba(62, 236, 190, 0.1);
  color: #dcfff4; font: 600 11px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.08em; white-space: nowrap; cursor: pointer;
  box-shadow: 0 0 10px rgba(62, 236, 190, 0.25); transition: background 0.15s, box-shadow 0.15s;
}
#extensionBar .nge-play-chip:hover { background: rgba(62, 236, 190, 0.2); box-shadow: 0 0 16px rgba(62, 236, 190, 0.45); }
#extensionBar .nge-play-chip svg { color: #3eecbe; }
#extensionBar .nge-play-chip--quests { border-color: rgba(255, 211, 110, 0.6); background: rgba(255, 211, 110, 0.1); box-shadow: 0 0 10px rgba(255, 211, 110, 0.22); }
#extensionBar .nge-play-chip--quests svg { color: #ffd36e; }
#extensionBar .nge-play-switch {
  display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; margin: 0 10px 0 -6px; padding: 0;
  border-radius: 13px; border: 1px solid rgba(159, 180, 204, 0.35); background: transparent; color: #9fb4cc; cursor: pointer;
}
#extensionBar .nge-play-switch:hover { color: #dcfff4; border-color: rgba(62, 236, 190, 0.6); }
.nge-dataset-species { font-size: 14px; line-height: 1; }
#extensionBar .nge-dataset-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.06);
  color: #e0ecff;
}
.nge-dataset-btn .material-symbols-outlined {
  color: rgba(150, 175, 215, 0.9);
}
.nge-dataset-btn:hover .material-symbols-outlined {
  color: #cfdcef;
}

/* ── Ask (EyeWire II Guide) button ── */
#extensionBar .nge-ask-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  /* Matches .nge-icon-btn height; the pill keeps its own inner height via
     border-radius so it still reads as a button, not an icon. */
  height: 30px;
  margin: 0 5px 0 14px;
  padding: 0 14px;
  /* Visible pill: the earlier 0.12/0.28 tints disappeared on the dark bar
     and the cluster still read as run-on text (Amy: "how the hell is this
     spacing fixed"). Match the Share button's presence. */
  background: rgba(74, 158, 255, 0.16);
  border: 1px solid rgba(74, 158, 255, 0.5);
  border-radius: 14px;
  color: #cfe0f5;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
#extensionBar .nge-ask-btn:hover {
  background: rgba(74, 158, 255, 0.22);
  border-color: rgba(74, 158, 255, 0.5);
  color: #eaf2ff;
}
#extensionBar .nge-ask-btn--active {
  background: rgba(74, 158, 255, 0.28);
  border-color: rgba(74, 158, 255, 0.6);
}
.nge-ask-btn .material-symbols-outlined {
  color: #6fb2ff;
}

/* ── Toolbar icon group ── */
.nge-toolbar-icons {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  height: 100%;
}

#extensionBar .nge-icon-btn {
  /* `font-size` controls SVG sizing (icons use width:1em/height:1em). The
     icon viewBoxes are cropped tight to their artwork (see toolbar-icons.ts),
     so the glyph now fills the box and font-size ≈ rendered glyph size.

     Scoped under #extensionBar (specificity 1,1,0) so it beats the blanket
     `#extensionBar button { font-size: 10pt }` rule above — otherwise the
     icons fall back to 13px on wide screens (the original bug). A FIXED size
     is deliberate: viewport-scaling (vw) grew the icons on big monitors,
     which read as comically large. Toolbar glyphs want one consistent,
     modest size at every width, not one that tracks the screen. */
  font-size: 20px;
  width: 34px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  opacity: 0.78;
  transition: opacity 0.15s, background 0.15s, box-shadow 0.15s, transform 0.15s;
  line-height: 1;
}
/* Hover: a holo glow ring + slight lift, so the custom icons answer the
   cursor the way the neuroglancer natives do, but in the app's own accent. */
.nge-icon-btn:hover {
  opacity: 1;
  background: rgba(100, 200, 255, 0.1);
  box-shadow:
    0 0 0 1px rgba(100, 200, 255, 0.3),
    0 2px 12px rgba(100, 200, 255, 0.18);
  /* and grows a touch, like a Mac's dock (Nseraf: "maybe 5% larger") */
  transform: translateY(-1px) scale(1.05);
}
@media (prefers-reduced-motion: reduce) {
  .nge-icon-btn:hover { transform: none; }
}
.nge-icon-btn--active {
  opacity: 1;
  background: rgba(74, 158, 255, 0.12);
  box-shadow: 0 1px 0 0 #4a9eff;
}
/* A top bar icon a new player has just received (util/toolbar_staging.ts):
   it fades in, then a ring breathes around it for a few seconds. */
.nge-icon-btn--fresh {
  animation: nge-icon-arrive 0.9s cubic-bezier(0.16, 1, 0.3, 1) both, nge-icon-fresh-ring 1.8s ease-in-out 0.9s 4;
}
@keyframes nge-icon-arrive {
  0% { opacity: 0; transform: translateY(-8px) scale(0.6); filter: brightness(2.2) blur(2px); }
  70% { opacity: 1; transform: translateY(0) scale(1.12); filter: brightness(1.4); }
  100% { opacity: 1; transform: none; filter: none; }
}
@keyframes nge-icon-fresh-ring {
  0%, 100% { box-shadow: 0 0 0 1px rgba(126, 224, 255, 0.35), 0 0 6px rgba(126, 224, 255, 0.2); }
  50% { box-shadow: 0 0 0 2px rgba(126, 224, 255, 0.95), 0 0 16px rgba(126, 224, 255, 0.55); }
}
@media (prefers-reduced-motion: reduce) {
  .nge-icon-btn--fresh { animation: none; box-shadow: 0 0 0 2px rgba(126, 224, 255, 0.8); }
}
body.nge-calm .nge-icon-btn--fresh { animation: none; box-shadow: 0 0 0 2px rgba(126, 224, 255, 0.8); }
/* Drag-to-reorder visuals */
.nge-icon-btn {
  position: relative;
}
.nge-icon-btn--dragging {
  opacity: 0.35;
  cursor: grabbing;
}
/* Vertical insertion bar shown to the LEFT of the drop target.
 * Replaces the old square box-shadow highlight — reads as a cursor
 * showing where the dragged icon will land. */
.nge-icon-btn--drag-over::before {
  content: '';
  position: absolute;
  left: -3px;
  top: 4px;
  bottom: 4px;
  width: 2px;
  background: linear-gradient(
    180deg,
    transparent 0%,
    rgba(120, 180, 255, 0.95) 22%,
    rgba(180, 215, 255, 1) 50%,
    rgba(120, 180, 255, 0.95) 78%,
    transparent 100%
  );
  border-radius: 1px;
  box-shadow: 0 0 8px rgba(120, 180, 255, 0.7);
  pointer-events: none;
  animation: nge-icon-drop-pulse 0.9s ease-in-out infinite;
}
@keyframes nge-icon-drop-pulse {
  0%, 100% { opacity: 0.85; }
  50%      { opacity: 1; }
}
.nge-icon-btn--badge { position: relative; }

.nge-toolbar-icon-img {
  /* Track the same em sizing as the SVG icons so the Cell Library PNG
     scales with the clamp() on .nge-icon-btn instead of staying a fixed
     24px while its neighbours shrink/grow. */
  width: 1em;
  height: 1em;
  object-fit: contain;
  vertical-align: middle;
  opacity: 0.9;
}
.nge-toolbar-badge {
  position: absolute;
  top: 1px;
  right: 0;
  background: #7c4dff;
  color: #fff;
  font-size: 8px;
  font-weight: 700;
  border-radius: 8px;
  min-width: 13px;
  height: 13px;
  line-height: 13px;
  text-align: center;
  padding: 0 3px;
  /* Soft entrance — pip pops in when a new unread arrives. */
  animation: nge-badge-pop 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* Chat unread pip is green to read as "live conversation" rather than
   the purple admin/notification accent. */
.nge-toolbar-badge--admin {
  background: #e5484d;
  box-shadow: 0 0 8px rgba(229, 72, 77, 0.55);
}
/* With both counts on the bell, the purple one steps left of the red. */
.nge-toolbar-badge--beside { right: 14px; }
.nge-toolbar-badge--chat {
  background: #4ad07a;
  color: #06170d;
  box-shadow: 0 0 8px rgba(74, 208, 122, 0.55);
}

/* Player view chip (Ames 2026-10-25): only while an admin has it on. */
.nge-player-view-chip,
#extensionBar .nge-player-view-chip {
  position: relative;
  align-self: center;
  margin: 0 6px;
  padding: 2px 9px;
  border: 1px solid #7ee0ff;
  border-radius: 999px;
  background: rgba(126, 224, 255, 0.12);
  color: #bfefff;
  height: 20px;
  min-width: 0;
  font-size: 11px;
  font-weight: 600;
  line-height: 14px;
  white-space: nowrap;
  cursor: pointer;
}
.nge-player-view-chip:hover { background: rgba(126, 224, 255, 0.24); color: #fff; }
.nge-player-view-dot {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #e5484d;
  box-shadow: 0 0 0 2px #0b1220;
}

/* ── Right end of the bar: profile, burger, ? and the layer panel toggle ──
   These came from three places (our button, the dropdown, and neuroglancer's
   own icons moved into #ngFarRight) and each looked different: a filled
   profile glyph, a 13px burger, a 12px bold "?" in a 22x18 box, and NG's
   grey "checked" square (Ames 2026-09-29). They now match the left row. */
#extensionBar #profileBtn { margin-left: 12px; }
#extensionBar #hamburger > button,
#extensionBar #ngFarRight > .neuroglancer-icon {
  font-size: 20px;
  width: 34px;
  height: 38px;
  min-width: 34px;
  padding: 0;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none !important;
  border: none;
  border-radius: 4px;
  color: #cfdcef;
  opacity: 0.78;
  cursor: pointer;
  transition: opacity 0.15s, background 0.15s, box-shadow 0.15s, transform 0.15s;
  line-height: 1;
}
#extensionBar #ngFarRight > .neuroglancer-icon { font-weight: 600; font-family: 'Inter', 'Roboto', sans-serif; }
@media (max-width: 1366px) {
  #extensionBar #hamburger > button,
  #extensionBar #ngFarRight > .neuroglancer-icon { height: 30px; }
}
#extensionBar #ngFarRight > .neuroglancer-icon svg { width: 0.95em; height: 0.95em; }
#extensionBar #hamburger > button:hover,
#extensionBar #ngFarRight > .neuroglancer-icon:hover {
  opacity: 1;
  background: rgba(100, 200, 255, 0.1) !important;
  box-shadow: 0 0 0 1px rgba(100, 200, 255, 0.3), 0 2px 12px rgba(100, 200, 255, 0.18);
  transform: translateY(-1px) scale(1.05);
}
/* Open menu / panel showing: the same active underline as the left row. */
#extensionBar #hamburger.open > button,
#extensionBar #ngFarRight > .neuroglancer-icon[data-checked="true"] {
  opacity: 1;
  background: rgba(74, 158, 255, 0.12) !important;
  box-shadow: 0 1px 0 0 #4a9eff;
}

/* ══ Toolbar icon animations (Ames 2026-09-29: "I want them all!") ══════════
   The icons stay exactly as drawn; these only move them, or parts of them,
   on hover (a light loop or flourish) and on click (.nge-pop, added for
   0.8 s by the click hook). Parts are picked by their order inside each SVG
   in data/toolbar-icons.ts, so keep that order if an icon is redrawn. */
#extensionBar .nge-icon-btn svg,
#extensionBar .nge-icon-btn img,
#extensionBar #ngFarRight > .neuroglancer-icon > svg,
#extensionBar #ngFarRight > .neuroglancer-icon { transform-origin: center; }
#extensionBar .nge-icon-btn svg *,
#extensionBar #ngFarRight svg * { transform-box: fill-box; transform-origin: center; }
#extensionBar #ngFarRight > .neuroglancer-icon { position: relative; }

/* Shared click ripple (bell ding, camera flash use their own). */
@keyframes nge-ti-ring { from { opacity: 0.8; transform: scale(0.4); } to { opacity: 0; transform: scale(1.5); } }

/* Bug (Submit an issue): the legs scurry on hover, faster with a pop on click. */
#extensionBar .nge-feedback-btn .nge-bug-legs { transform-box: view-box; }
#extensionBar .nge-feedback-btn .nge-bug-legs--l { transform-origin: 8px 14px; }
#extensionBar .nge-feedback-btn .nge-bug-legs--r { transform-origin: 16px 14px; }
#extensionBar .nge-feedback-btn:hover .nge-bug-legs--l { animation: nge-bug-leg-l 0.22s ease-in-out infinite alternate; }
#extensionBar .nge-feedback-btn:hover .nge-bug-legs--r { animation: nge-bug-leg-r 0.22s ease-in-out infinite alternate; }
#extensionBar .nge-feedback-btn.nge-pop .nge-bug-legs--l { animation: nge-bug-leg-l 0.1s ease-in-out 6 alternate; }
#extensionBar .nge-feedback-btn.nge-pop .nge-bug-legs--r { animation: nge-bug-leg-r 0.1s ease-in-out 6 alternate; }
#extensionBar .nge-feedback-btn.nge-pop svg { animation: nge-ti-pop 0.45s cubic-bezier(0.3, 1.6, 0.5, 1); }
@keyframes nge-bug-leg-l { from { transform: rotate(-14deg); } to { transform: rotate(12deg); } }
@keyframes nge-bug-leg-r { from { transform: rotate(14deg); } to { transform: rotate(-12deg); } }
@keyframes nge-ti-alert { 0%, 100% { transform: rotate(0); } 20% { transform: rotate(-12deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-6deg); } 80% { transform: rotate(3deg); } }
@keyframes nge-ti-pop { 0% { transform: scale(1); } 40% { transform: scale(1.3); } 100% { transform: scale(1); } }

/* Cut: the two lower ends pull apart; click snaps them wide and back. */
/* A tool that cannot work on this dataset: grey, still, and it says why. */
#extensionBar .nge-icon-btn.nge-icon-btn--off { opacity: 0.32; filter: grayscale(1); cursor: not-allowed; }
#extensionBar .nge-icon-btn.nge-icon-btn--off * { animation: none !important; }
/* Highlight mode's spray can: lid on at rest; it shakes up and down on
   hover; on click the lid pops off, five dots spray from the nozzle, and
   the lid drops back on. */
#extensionBar [data-icon-id="highlight"] .nge-can-all,
#extensionBar [data-icon-id="highlight"] .nge-can-lid { transform-box: view-box; }
#extensionBar [data-icon-id="highlight"] .nge-can-lid { transform-origin: 8px 3.4px; }
#extensionBar [data-icon-id="highlight"] .nge-can-spray circle { opacity: 0; transform-box: fill-box; transform-origin: center; }
#extensionBar [data-icon-id="highlight"]:hover .nge-can-all { animation: nge-can-shake 0.3s ease-in-out infinite; }
#extensionBar [data-icon-id="highlight"].nge-spraying .nge-can-all { animation: none; }
#extensionBar [data-icon-id="highlight"].nge-spraying .nge-can-lid { animation: nge-can-lid 0.95s ease-out; }
#extensionBar [data-icon-id="highlight"].nge-spraying .nge-can-spray circle { animation: nge-can-spray 0.6s ease-out 0.16s both; }
#extensionBar [data-icon-id="highlight"].nge-spraying .nge-can-spray circle:nth-child(1) { --sx: -5.6px; --sy: 0.3px; }
#extensionBar [data-icon-id="highlight"].nge-spraying .nge-can-spray circle:nth-child(2) { --sx: -5.2px; --sy: -3.2px; animation-delay: 0.22s; }
#extensionBar [data-icon-id="highlight"].nge-spraying .nge-can-spray circle:nth-child(3) { --sx: -4.8px; --sy: 3.6px; animation-delay: 0.28s; }
@keyframes nge-can-shake {
  0%, 100% { transform: translateY(-1.3px); }
  50% { transform: translateY(1.3px); }
}
/* The lid flips up and off to the right, hangs there while it sprays, then
   drops back on. */
@keyframes nge-can-lid {
  0% { transform: translate(0, 0) rotate(0deg); }
  16% { transform: translate(5.6px, -3px) rotate(52deg); }
  74% { transform: translate(5.6px, -3px) rotate(52deg); }
  100% { transform: translate(0, 0) rotate(0deg); }
}
/* Each dot starts at the nozzle and flies out along its own direction. */
@keyframes nge-can-spray {
  0% { transform: translate(0, 0) scale(0.5); opacity: 0; }
  15% { opacity: 1; }
  70% { opacity: 1; }
  100% { transform: translate(var(--sx), var(--sy)) scale(1.35); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  #extensionBar [data-icon-id="highlight"] .nge-can-all, #extensionBar [data-icon-id="highlight"] .nge-can-lid,
  #extensionBar [data-icon-id="highlight"] .nge-can-spray circle { animation: none !important; }
}
/* Cut (Ames 2026-10-07): on hover one arm of the fork is cut away and hangs
   apart; on click that arm bursts into particles and fades. */
#extensionBar [data-icon-id="split"] svg .nge-cut-arm { transform-box: fill-box; transform-origin: 20% 10%; transition: transform 0.28s cubic-bezier(0.3, 1.5, 0.5, 1), opacity 0.2s ease; }
#extensionBar [data-icon-id="split"] svg .nge-cut-bits circle { opacity: 0; }
#extensionBar [data-icon-id="split"]:hover svg .nge-cut-arm { transform: translate(1.7px, 1.3px) rotate(13deg); opacity: 0.9; }
#extensionBar [data-icon-id="split"].nge-pop svg .nge-cut-arm { animation: nge-cut-vanish 0.8s ease-out both; }
#extensionBar [data-icon-id="split"].nge-pop svg .nge-cut-bits circle { animation: nge-cut-burst 0.8s cubic-bezier(0.15, 0.7, 0.3, 1) both; }
#extensionBar [data-icon-id="split"].nge-pop svg .nge-cut-keep { animation: nge-cut-recoil 0.4s cubic-bezier(0.3, 1.6, 0.5, 1); transform-box: fill-box; transform-origin: 50% 0; }
@keyframes nge-cut-vanish { 0% { opacity: 1; filter: brightness(2.4); } 16%, 100% { opacity: 0; } }
@keyframes nge-cut-burst {
  0%   { opacity: 0; transform: translate(0, 0) scale(1); }
  10%  { opacity: 1; filter: brightness(2); }
  55%  { opacity: 1; filter: brightness(1.3); }
  100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(0.35); }
}
@keyframes nge-cut-recoil { 0% { transform: rotate(0); } 35% { transform: rotate(-7deg); } 100% { transform: rotate(0); } }

/* Merge (Ames 2026-10-07): on hover the two branches come together, side by
   side with their ends touching; on click a signal runs down both branches,
   through the join and into the stem. The branch lines change shape (the CSS
   `d` property); where a browser can not do that, they lean in instead. */
#extensionBar [data-icon-id="merge"] svg .nge-mg-sig { opacity: 0; }
#extensionBar [data-icon-id="merge"] svg .nge-mg-l circle,
#extensionBar [data-icon-id="merge"] svg .nge-mg-r circle { transition: transform 0.3s cubic-bezier(0.3, 1.3, 0.5, 1); }
@supports (d: path("M0 0")) {
  #extensionBar [data-icon-id="merge"] svg .nge-mg-l path,
  #extensionBar [data-icon-id="merge"] svg .nge-mg-r path { transition: d 0.3s cubic-bezier(0.3, 1.3, 0.5, 1); }
  #extensionBar [data-icon-id="merge"]:hover svg .nge-mg-l path { d: path("M6.6 3 V8.2 A1.4 2.8 0 0 0 8 11"); }
  #extensionBar [data-icon-id="merge"]:hover svg .nge-mg-r path { d: path("M9.4 3 V8.2 A1.4 2.8 0 0 1 8 11"); }
  #extensionBar [data-icon-id="merge"]:hover svg .nge-mg-l circle { transform: translateX(2.6px); }
  #extensionBar [data-icon-id="merge"]:hover svg .nge-mg-r circle { transform: translateX(-2.6px); }
}
@supports not (d: path("M0 0")) {
  #extensionBar [data-icon-id="merge"] svg .nge-mg-l,
  #extensionBar [data-icon-id="merge"] svg .nge-mg-r { transition: transform 0.3s ease; }
  #extensionBar [data-icon-id="merge"]:hover svg .nge-mg-l { transform: translateX(1.2px); }
  #extensionBar [data-icon-id="merge"]:hover svg .nge-mg-r { transform: translateX(-1.2px); }
}
#extensionBar [data-icon-id="merge"].nge-pop svg .nge-mg-sig { animation: nge-mg-signal 0.42s ease-in both; }
#extensionBar [data-icon-id="merge"].nge-pop svg .nge-mg-stem { animation: nge-mg-arrive 0.4s ease-out 0.36s both; transform-box: fill-box; transform-origin: 50% 100%; }
@keyframes nge-mg-signal { 0% { opacity: 1; stroke-dashoffset: 27; } 90% { opacity: 1; } 100% { opacity: 0; stroke-dashoffset: -100; } }
@keyframes nge-mg-arrive { 0% { filter: brightness(1); transform: scale(1); } 40% { filter: brightness(2.4) drop-shadow(0 0 2px #b8ffb8); transform: scale(1.35); } 100% { filter: brightness(1); transform: scale(1); } }
@keyframes nge-ti-flash { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.9); filter: brightness(1.8); } }

/* Find Path (Ames 2026-10-07: "hard to see"): a solid white trace draws from
   one end to the other over the dotted route, and each end lights as the
   trace leaves and arrives. Click runs it once, fast. */
#extensionBar [data-icon-id="findPath"] svg .nge-fp-trace { opacity: 0; }
#extensionBar [data-icon-id="findPath"] svg .nge-fp-a,
#extensionBar [data-icon-id="findPath"] svg .nge-fp-b { transform-box: fill-box; transform-origin: center; }
#extensionBar [data-icon-id="findPath"]:hover svg .nge-fp-dots { opacity: 0.45; }
#extensionBar [data-icon-id="findPath"]:hover svg .nge-fp-trace { animation: nge-fp-draw 1.3s ease-in-out infinite; }
#extensionBar [data-icon-id="findPath"]:hover svg .nge-fp-a { animation: nge-fp-start 1.3s ease-in-out infinite; }
#extensionBar [data-icon-id="findPath"]:hover svg .nge-fp-b { animation: nge-fp-end 1.3s ease-in-out infinite; }
#extensionBar [data-icon-id="findPath"].nge-pop svg .nge-fp-trace { animation: nge-fp-run 0.7s ease-in-out 1; }
#extensionBar [data-icon-id="findPath"].nge-pop svg .nge-fp-a { animation: nge-fp-run-a 0.7s ease-in-out 1; }
#extensionBar [data-icon-id="findPath"].nge-pop svg .nge-fp-b { animation: nge-fp-run-b 0.7s ease-in-out 1; }
@keyframes nge-fp-draw { 0% { opacity: 1; stroke-dashoffset: 100; } 55% { opacity: 1; stroke-dashoffset: 0; } 80% { opacity: 1; stroke-dashoffset: 0; } 100% { opacity: 0; stroke-dashoffset: 0; } }
@keyframes nge-fp-start { 0% { transform: scale(1.5); filter: brightness(2); } 25%, 100% { transform: scale(1); filter: none; } }
@keyframes nge-fp-end { 0%, 45% { transform: scale(1); filter: none; } 62% { transform: scale(1.6); filter: brightness(2.2); } 100% { transform: scale(1); filter: none; } }
/* The click run has its own names: an animation with the same name as the
   hover loop already running would not start again. */
@keyframes nge-fp-run { 0% { opacity: 1; stroke-dashoffset: 100; } 55% { opacity: 1; stroke-dashoffset: 0; } 80% { opacity: 1; stroke-dashoffset: 0; } 100% { opacity: 0; stroke-dashoffset: 0; } }
@keyframes nge-fp-run-a { 0% { transform: scale(1.7); filter: brightness(2.2); } 30%, 100% { transform: scale(1); filter: none; } }
@keyframes nge-fp-run-b { 0%, 45% { transform: scale(1); filter: none; } 62% { transform: scale(1.9); filter: brightness(2.4); } 100% { transform: scale(1); filter: none; } }
@media (prefers-reduced-motion: reduce) {
  #extensionBar [data-icon-id="split"] svg *, #extensionBar [data-icon-id="merge"] svg *, #extensionBar [data-icon-id="findPath"] svg * { animation: none !important; transition: none !important; }
}

/* Leaderboard: the cup wiggles; click hops it with a sparkle burst. */
#extensionBar [data-icon-id="leaderboard"]:hover svg { animation: nge-ti-wiggle 0.6s ease-in-out; }
#extensionBar [data-icon-id="leaderboard"].nge-pop svg { animation: nge-ti-hop 0.6s cubic-bezier(0.3, 1.5, 0.5, 1); }
#extensionBar [data-icon-id="leaderboard"].nge-pop::after {
  content: ''; position: absolute; left: 50%; top: 45%; width: 3px; height: 3px; border-radius: 50%;
  background: #ffe29a; pointer-events: none;
  box-shadow: -11px -8px 0 #ffd27a, 11px -9px 0 #fff3c4, -13px 4px 0 #ffe29a, 13px 3px 0 #ffd27a, 0 -14px 0 #fff3c4;
  animation: nge-ti-sparkle 0.6s ease-out forwards;
}
@keyframes nge-ti-wiggle { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(-9deg); } 60% { transform: rotate(7deg); } 85% { transform: rotate(-3deg); } }
@keyframes nge-ti-hop { 0% { transform: translateY(0) scale(1); } 20% { transform: translateY(1px) scale(1.1, 0.88); } 50% { transform: translateY(-5px) scale(0.95, 1.08); } 80% { transform: translateY(0) scale(1.05, 0.95); } 100% { transform: none; } }
@keyframes nge-ti-sparkle { from { opacity: 1; transform: translate(-50%, -50%) scale(0.4); } to { opacity: 0; transform: translate(-50%, -50%) scale(1.5); } }

/* Second Opinion (magnifier): sweeps side to side; click zooms in. */
#extensionBar [data-icon-id="help"]:hover svg { animation: nge-ti-sweep 1.1s ease-in-out infinite; }
#extensionBar [data-icon-id="help"].nge-pop svg { animation: nge-ti-zoom 0.5s cubic-bezier(0.3, 1.6, 0.5, 1); }
@keyframes nge-ti-sweep { 0%, 100% { transform: translateX(0) rotate(0); } 30% { transform: translateX(-1.6px) rotate(-8deg); } 70% { transform: translateX(1.6px) rotate(8deg); } }
@keyframes nge-ti-zoom { 0% { transform: scale(1); } 40% { transform: scale(1.4); } 100% { transform: scale(1); } }

/* Tags (pin): bobs; click drops it in and it sticks with a squash. */
/* Tags: the pin hops, the ground under it does not (Ames 2026-10-07). */
#extensionBar [data-icon-id="tags"] svg { overflow: visible; }
#extensionBar [data-icon-id="tags"]:hover svg .nge-ti-pin { animation: nge-ti-pin-hop 0.9s ease-in-out infinite; }
@keyframes nge-ti-pin-hop { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1.9px); } }
@media (prefers-reduced-motion: reduce) { #extensionBar [data-icon-id="tags"]:hover svg .nge-ti-pin { animation: none; } }
#extensionBar [data-icon-id="tags"].nge-pop svg { animation: nge-ti-drop 0.55s cubic-bezier(0.5, 0, 0.5, 1); }
@keyframes nge-ti-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-2.5px); } }
@keyframes nge-ti-drop { 0% { transform: translateY(-9px); opacity: 0.4; } 55% { transform: translateY(0) scale(1.12, 0.82); opacity: 1; } 78% { transform: translateY(-1.5px) scale(0.96, 1.05); } 100% { transform: none; } }

/* Layer side panel: the divider slides open; click slides it across. */
#extensionBar [data-icon-id="layers"]:hover svg > :nth-child(2),
#extensionBar [data-icon-id="layers"]:hover svg > :nth-child(3) { animation: nge-ti-panel 1s ease-in-out infinite; }
#extensionBar [data-icon-id="layers"].nge-pop svg > :nth-child(2),
#extensionBar [data-icon-id="layers"].nge-pop svg > :nth-child(3) { animation: nge-ti-panel-go 0.55s ease-in-out; }
@keyframes nge-ti-panel { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(1.4px); } }
@keyframes nge-ti-panel-go { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(5px); } }

/* Week in Science: the trend line redraws; click bounces it. */
#extensionBar [data-icon-id="recap"]:hover svg > :nth-child(4) { stroke-dasharray: 12; animation: nge-ti-draw 0.8s ease-out; }
#extensionBar [data-icon-id="recap"].nge-pop svg { animation: nge-ti-hop 0.55s cubic-bezier(0.3, 1.5, 0.5, 1); }
@keyframes nge-ti-draw { from { stroke-dashoffset: 12; } to { stroke-dashoffset: 0; } }

/* Brain Quest (bulb): flickers on; click glows. */
#extensionBar [data-icon-id="quest"]:hover svg { animation: nge-ti-flicker 0.7s steps(1); }
#extensionBar [data-icon-id="quest"].nge-pop svg { animation: nge-ti-glow 0.6s ease-out; }
@keyframes nge-ti-flicker { 0%, 30%, 60%, 100% { opacity: 1; } 15%, 45% { opacity: 0.35; } }
@keyframes nge-ti-glow { 0%, 100% { filter: none; } 40% { filter: drop-shadow(0 0 5px #ffe9a8) brightness(1.6); } }

/* Cell Library (neuron): a slow sway with a glow; click fires it. */
/* Cell Library: bold (a thicker-stroked neuron) and bright, with a soft glow. */
.nge-cells-icon { filter: drop-shadow(0 0 3px rgba(79, 207, 255, 0.5)); }
#extensionBar [data-icon-id="cells"] { opacity: 1; }
#extensionBar [data-icon-id="cells"]:hover .nge-cells-icon { animation: nge-ti-neuron 1.2s ease-in-out infinite; }
#extensionBar [data-icon-id="cells"].nge-pop .nge-cells-icon { animation: nge-ti-fire 0.6s ease-out; }
@keyframes nge-ti-neuron { 0%, 100% { transform: rotate(0); filter: drop-shadow(0 0 0 rgba(126, 232, 255, 0)); } 50% { transform: rotate(8deg); filter: drop-shadow(0 0 4px rgba(126, 232, 255, 0.8)); } }
@keyframes nge-ti-fire { 0% { transform: scale(1); filter: none; } 30% { transform: scale(1.25); filter: brightness(2.2) drop-shadow(0 0 8px #7ee8ff); } 100% { transform: scale(1); filter: none; } }

/* Batch Processor: a real 3D cube (Amy 2026-09-29). It rests still at a 3D
   angle and only turns on hover, or spins once when clicked, so nothing
   animates in the toolbar while you work. */
.nge-cube3d { display: inline-block; width: 1em; height: 1em; vertical-align: middle; perspective: 4em; }
.nge-cube3d-inner {
  display: block;  /* an inline span can't be 3D-transformed */
  position: relative; width: 100%; height: 100%;
  transform-style: preserve-3d;
  transform: rotateX(-22deg) rotateY(35deg);
}
.nge-cube3d i {
  position: absolute; left: 0.19em; top: 0.19em; width: 0.62em; height: 0.62em;
  box-sizing: border-box;
  border: 1.3px solid currentColor;
  border-radius: 1px;
  background: rgba(207, 220, 239, 0.07);
}
.nge-cube3d i:nth-child(1) { transform: translateZ(0.31em); }
.nge-cube3d i:nth-child(2) { transform: rotateY(180deg) translateZ(0.31em); }
.nge-cube3d i:nth-child(3) { transform: rotateY(90deg) translateZ(0.31em); }
.nge-cube3d i:nth-child(4) { transform: rotateY(-90deg) translateZ(0.31em); }
.nge-cube3d i:nth-child(5) { transform: rotateX(90deg) translateZ(0.31em); }
.nge-cube3d i:nth-child(6) { transform: rotateX(-90deg) translateZ(0.31em); }
@keyframes nge-cube-turn {
  from { transform: rotateX(-22deg) rotateY(35deg); }
  to   { transform: rotateX(-22deg) rotateY(395deg); }
}
#extensionBar [data-icon-id="batch"]:hover .nge-cube3d-inner { animation: nge-cube-turn 2.4s linear infinite; }
#extensionBar [data-icon-id="batch"].nge-pop .nge-cube3d-inner { animation: nge-cube-turn 0.6s cubic-bezier(0.5, 0, 0.3, 1); }
@media (prefers-reduced-motion: reduce) {
  #extensionBar [data-icon-id="batch"]:hover .nge-cube3d-inner,
  #extensionBar [data-icon-id="batch"].nge-pop .nge-cube3d-inner { animation: none; }
}

/* Undelete: dim while there is nothing to bring back; the arrow nudges back
   on hover and swings round on click. */
#extensionBar [data-icon-id="undelete"].nge-icon-btn--idle { opacity: 0.38; }
#extensionBar [data-icon-id="undelete"]:not(.nge-icon-btn--idle):hover svg { animation: nge-ti-undelete-nudge 0.7s ease-in-out infinite; }
#extensionBar [data-icon-id="undelete"].nge-pop svg { animation: nge-ti-undelete-swing 0.45s ease-out; }
@keyframes nge-ti-undelete-nudge { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(-1.6px); } }
@keyframes nge-ti-undelete-swing { 0% { transform: rotate(-70deg) scale(1.2); filter: brightness(2); } 100% { transform: none; filter: none; } }
@media (prefers-reduced-motion: reduce) { #extensionBar [data-icon-id="undelete"] svg { animation: none !important; } }
/* Lantern: the flame flickers and the lantern glows while the mouse is on it
   (Ames 2026-10-10: "light up, like the flame flicker, on hover"). While
   Lantern mode is on it keeps a steady glow, so the icon shows it is lit. */
#extensionBar [data-icon-id="lantern"] .nge-ti-flame { transform-box: fill-box; transform-origin: 50% 100%; }
#extensionBar [data-icon-id="lantern"] svg { transition: filter 0.2s ease; }
#extensionBar [data-icon-id="lantern"]:hover svg,
#extensionBar [data-icon-id="lantern"]:focus-visible svg { animation: nge-ti-lantern-glow 1.1s ease-in-out infinite; }
#extensionBar [data-icon-id="lantern"]:hover .nge-ti-flame,
#extensionBar [data-icon-id="lantern"]:focus-visible .nge-ti-flame { animation: nge-ti-lantern-flicker 0.62s ease-in-out infinite; }
#extensionBar [data-icon-id="lantern"].nge-icon-btn--active svg { filter: drop-shadow(0 0 4px rgba(255, 190, 90, 0.85)); }
@keyframes nge-ti-lantern-flicker {
  0%   { transform: scale(1, 1) rotate(0deg); opacity: 1; }
  18%  { transform: scale(0.86, 1.22) rotate(-5deg); opacity: 0.9; }
  37%  { transform: scale(1.1, 0.92) rotate(3deg); opacity: 1; }
  55%  { transform: scale(0.9, 1.3) rotate(5deg); opacity: 0.82; }
  76%  { transform: scale(1.06, 1.04) rotate(-3deg); opacity: 1; }
  100% { transform: scale(1, 1) rotate(0deg); opacity: 1; }
}
@keyframes nge-ti-lantern-glow {
  0%, 100% { filter: drop-shadow(0 0 3px rgba(255, 190, 90, 0.7)); }
  40%      { filter: drop-shadow(0 0 7px rgba(255, 205, 120, 1)); }
  70%      { filter: drop-shadow(0 0 4px rgba(255, 180, 80, 0.8)); }
}
@media (prefers-reduced-motion: reduce) {
  #extensionBar [data-icon-id="lantern"] svg, #extensionBar [data-icon-id="lantern"] .nge-ti-flame { animation: none !important; }
  #extensionBar [data-icon-id="lantern"]:hover svg { filter: drop-shadow(0 0 5px rgba(255, 190, 90, 0.9)); }
}

/* Screenshot (camera): the lens glints; click is a shutter flash. */
#extensionBar [data-icon-id="screenshot"]:hover svg > :nth-child(2) { animation: nge-ti-lens 0.9s ease-in-out infinite; }
#extensionBar [data-icon-id="screenshot"].nge-pop svg > :nth-child(2) { animation: nge-ti-iris 0.45s ease-in-out; }
#extensionBar [data-icon-id="screenshot"].nge-pop::after {
  content: ''; position: absolute; inset: 4px; border-radius: 6px; background: #fff; pointer-events: none;
  animation: nge-ti-shutter 0.35s ease-out forwards;
}
@keyframes nge-ti-lens { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.18); } }
@keyframes nge-ti-iris { 0%, 100% { transform: scale(1); } 40% { transform: scale(0.35); } }
@keyframes nge-ti-shutter { from { opacity: 0.85; } to { opacity: 0; } }

/* Activity Feed: the waves pulse out. */
#extensionBar [data-icon-id="feed"]:hover svg > :nth-child(2) { animation: nge-ti-waves 0.9s ease-in-out infinite; }
#extensionBar [data-icon-id="feed"].nge-pop svg { animation: nge-ti-pop 0.45s cubic-bezier(0.3, 1.6, 0.5, 1); }
@keyframes nge-ti-waves { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }

/* Notifications (bell): swings from its top; click rings it with a ripple. */
#extensionBar [data-icon-id="notif"] svg { transform-origin: 50% 12%; }
#extensionBar [data-icon-id="notif"]:hover svg { animation: nge-ti-swing 0.9s ease-in-out; }
#extensionBar [data-icon-id="notif"].nge-pop svg { animation: nge-ti-ding 0.7s ease-out; }
#extensionBar [data-icon-id="notif"].nge-pop::after {
  content: ''; position: absolute; left: 50%; top: 50%; width: 24px; height: 24px; margin: -12px 0 0 -12px;
  border-radius: 50%; border: 1.5px solid rgba(207, 220, 239, 0.8); pointer-events: none;
  animation: nge-ti-ring 0.6s ease-out forwards;
}
@keyframes nge-ti-swing { 0%, 100% { transform: rotate(0); } 20% { transform: rotate(14deg); } 45% { transform: rotate(-10deg); } 70% { transform: rotate(6deg); } 88% { transform: rotate(-2deg); } }
@keyframes nge-ti-ding { 0%, 100% { transform: rotate(0); } 12% { transform: rotate(22deg); } 30% { transform: rotate(-18deg); } 50% { transform: rotate(12deg); } 70% { transform: rotate(-6deg); } }

/* Chat: typing dots appear in the bubble; click pops it. */
#extensionBar [data-icon-id="chat"]:hover::before {
  content: '• • •'; position: absolute; left: 0; right: 0; top: 50%; margin-top: -0.62em;
  font-size: 7px; line-height: 1; letter-spacing: -0.5px; text-align: center; color: #cfdcef; pointer-events: none;
  animation: nge-ti-typing 1s steps(1) infinite;
}
#extensionBar [data-icon-id="chat"].nge-pop svg { animation: nge-ti-pop 0.45s cubic-bezier(0.3, 1.6, 0.5, 1); }
@keyframes nge-ti-typing { 0% { opacity: 0.3; } 33% { opacity: 0.65; } 66% { opacity: 1; } }

/* Settings gear: spins on hover; click gives a half turn. */
#extensionBar [data-icon-id="settings"]:hover svg { animation: nge-ti-gear 2.4s linear infinite; }
#extensionBar [data-icon-id="settings"].nge-pop svg { animation: nge-ti-halfturn 0.5s cubic-bezier(0.3, 1.4, 0.5, 1); }
@keyframes nge-ti-gear { to { transform: rotate(360deg); } }
@keyframes nge-ti-halfturn { to { transform: rotate(180deg); } }

/* Profile: a nod; click waves (tilts side to side). */
#extensionBar #profileBtn:hover svg > :nth-child(1) { animation: nge-ti-nod 0.7s ease-in-out; }
#extensionBar #profileBtn.nge-pop svg { animation: nge-ti-wave 0.6s ease-in-out; }
@keyframes nge-ti-nod { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(1.3px); } 70% { transform: translateY(-0.4px); } }
@keyframes nge-ti-wave { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(-12deg); } 50% { transform: rotate(10deg); } 75% { transform: rotate(-5deg); } }

/* ? and the layer panel toggle (neuroglancer's icons). */
/* One small tilt (Amy 2026-09-30: the four-swing wiggle was too much). */
#extensionBar #ngFarRight > .neuroglancer-icon:first-child:hover { animation: nge-ti-tilt 0.45s ease-out; }
@keyframes nge-ti-tilt { 0%, 100% { transform: translateY(-1px) rotate(0); } 45% { transform: translateY(-1px) rotate(-6deg); } }
#extensionBar #ngFarRight > .neuroglancer-icon:first-child.nge-pop { animation: nge-ti-hop 0.55s cubic-bezier(0.3, 1.5, 0.5, 1); }
#extensionBar #ngFarRight > .neuroglancer-icon:last-child:hover svg > :nth-child(odd) { animation: nge-ti-knob-a 0.9s ease-in-out infinite; }
#extensionBar #ngFarRight > .neuroglancer-icon:last-child:hover svg > :nth-child(even) { animation: nge-ti-knob-b 0.9s ease-in-out infinite; }
#extensionBar #ngFarRight > .neuroglancer-icon:last-child.nge-pop svg { animation: nge-ti-pop 0.45s cubic-bezier(0.3, 1.6, 0.5, 1); }
@keyframes nge-ti-knob-a { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(1.6px); } }
@keyframes nge-ti-knob-b { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(-1.6px); } }

@media (prefers-reduced-motion: reduce) {
  #extensionBar .nge-icon-btn *, #extensionBar .nge-icon-btn::before, #extensionBar .nge-icon-btn::after,
  #extensionBar #ngFarRight *, #extensionBar #ngFarRight > .neuroglancer-icon { animation: none !important; }
}

/* Burger bounce: on click it hops and its layers pull apart, then stack. */
.nge-burger [class^="nge-bb-"] { transform-box: fill-box; transform-origin: center; }
.nge-burger.nge-burger--bounce { animation: nge-bb-hop 0.62s cubic-bezier(0.3, 1.5, 0.5, 1); }
.nge-burger--bounce .nge-bb-top { animation: nge-bb-top 0.62s cubic-bezier(0.3, 1.5, 0.5, 1); }
.nge-burger--bounce .nge-bb-lettuce { animation: nge-bb-lettuce 0.62s cubic-bezier(0.3, 1.5, 0.5, 1); }
.nge-burger--bounce .nge-bb-patty { animation: nge-bb-patty 0.62s cubic-bezier(0.3, 1.5, 0.5, 1); }
@keyframes nge-bb-hop {
  0% { transform: translateY(0) scale(1, 1); }
  18% { transform: translateY(1px) scale(1.08, 0.9); }
  45% { transform: translateY(-4px) scale(0.97, 1.05); }
  78% { transform: translateY(0) scale(1.04, 0.96); }
  100% { transform: translateY(0) scale(1, 1); }
}
@keyframes nge-bb-top { 0%, 18% { transform: translateY(0); } 45% { transform: translateY(-3.2px) rotate(-4deg); } 80%, 100% { transform: translateY(0); } }
@keyframes nge-bb-lettuce { 0%, 18% { transform: translateY(0); } 45% { transform: translateY(-1.9px); } 80%, 100% { transform: translateY(0); } }
@keyframes nge-bb-patty { 0%, 18% { transform: translateY(0); } 45% { transform: translateY(-0.9px); } 80%, 100% { transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .nge-burger.nge-burger--bounce, .nge-burger--bounce [class^="nge-bb-"] { animation: none; }
}

/* The leaderboard just zipped into its button: a quick catch. */
.nge-icon-btn.nge-icon-btn--caught {
  animation: nge-lb-caught 0.7s cubic-bezier(0.2, 1.4, 0.4, 1);
}
@keyframes nge-lb-caught {
  0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(245, 196, 80, 0); }
  30% { transform: scale(1.35); box-shadow: 0 0 0 3px rgba(245, 196, 80, 0.85), 0 0 22px rgba(245, 196, 80, 0.7); }
  100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(245, 196, 80, 0); }
}

/* You were @mentioned while chat was closed. */
.nge-icon-btn.nge-icon-btn--mention {
  animation: nge-chat-btn-mention 1.1s ease-in-out infinite;
  border-radius: 8px;
}
.nge-icon-btn--mention .nge-toolbar-badge--chat {
  background: #f5a623;
  color: #1a1204;
  box-shadow: 0 0 10px rgba(245, 166, 35, 0.8);
}
@keyframes nge-chat-btn-mention {
  0%, 100% { box-shadow: 0 0 0 0 rgba(245, 166, 35, 0); background-color: transparent; }
  50% { box-shadow: 0 0 0 2px rgba(245, 166, 35, 0.9), 0 0 18px rgba(245, 166, 35, 0.6); background-color: rgba(245, 166, 35, 0.18); }
}

@keyframes nge-badge-pop {
  0%   { opacity: 0; transform: scale(0.4); }
  60%  { opacity: 1; transform: scale(1.15); }
  100% { opacity: 1; transform: scale(1); }
}

/* (The ⌘K trigger chip and its styles are gone: the button was removed from
   the toolbar, and the command palette it opened is now folded into the Ask
   dock. Ctrl/Cmd+K opens that dock instead — see commandKeyHandler.) */

/* ── Hamburger menu ── */
#hamburger li {
  padding: 10px 14px;
  cursor: pointer;
  display: grid;
  justify-content: center;
  align-content: center;
  white-space: nowrap;
  font-size: 14px;
}

#hamburger li .logoutButton {
  font-size: 14px;
}

/* Hover treatment matches the Seg side-panel tab hover so the menu and
   the right panel read as one design language. */
#hamburger li:hover {
  background-color: rgba(255, 255, 255, 0.04);
}

/* Links that are menu rows take the rows' own color (Ames 2026-12-02: Terms
   and Privacy "the same color as keyboard shortcuts"). */
#hamburger li a:not(.button) {
  color: unset;
  text-decoration: unset;
  font-size: inherit;
}

/* Section headings: labels, not buttons. */
#hamburger li.nge-menu-heading {
  justify-content: start;
  padding: 12px 14px 4px;
  cursor: default;
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(120, 180, 255, 0.7);
}
#hamburger li.nge-menu-heading:hover { background: none; }
#hamburger li.nge-menu-heading:not(:first-child) {
  margin-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
#hamburger li.nge-menu-logout {
  margin-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
#hamburger li a.nge-menu-item { text-decoration: none; }
#hamburger li .nge-menu-item {
  display: inline-flex;
  align-items: center;
  gap: 9px;
}
/* Numbered rows start at the left edge, so the numbers form one column
   (Ames, 2026-10-13). */
#hamburger li:has(> .nge-menu-item) { justify-content: start; }
/* Tighter rows (Ames 2026-10-24: "too spaced out"): the row and the button
   inside it both had padding, 57px a row. And the menu scrolls when it is
   taller than the window: a player could not reach the bottom items. */
#hamburger li:has(> .logoutButton) { padding-top: 1px; padding-bottom: 1px; }
#hamburger li .logoutButton { padding-top: 6px; padding-bottom: 6px; }
#hamburger .dropdownMenu { max-height: calc(100vh - 44px); overflow-y: auto; overscroll-behavior: contain; }
.nge-menu-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid rgba(74, 158, 255, 0.45);
  color: #9cc8ff;
  font-size: 10.5px;
  font-weight: 600;
}
/* The Site Tour's compass sits in the same circle as the numbers. */
.nge-menu-num--icon { font-size: 10px; line-height: 1; }
/* A finished tutorial: a green check after its name (Nseraf #575). */
.nge-menu-done { margin-left: 2px; color: #5fe0a0; font-weight: 700; font-size: 13px; text-shadow: 0 0 6px rgb(95 224 160 / .45); }
/* The Hunt pill (Ames 2026-10-20; restyled 2026-10-21, "does not look good"): an instrument chip like
   the Hunt box, a gold hairline while a Hunt runs, the word in Orbitron and a steady countdown. The
   doubled class wins over the top bar's own button rules, which had flattened it. No pulsing. */
button.nge-hunt-pill.nge-hunt-pill {
  display: inline-flex; align-items: center; gap: 6px; height: 24px; margin: 0 6px 0 0; padding: 0 9px 0 7px;
  border-radius: 7px; cursor: pointer; white-space: nowrap;
  background: linear-gradient(158deg, rgba(10, 17, 32, 0.92), rgba(5, 9, 19, 0.96));
  border: 1px solid rgba(74, 158, 255, 0.45); box-shadow: inset 0 1px 0 rgba(196, 228, 255, 0.12);
  color: #e6f0ff;
}
button.nge-hunt-pill.nge-hunt-pill:hover, button.nge-hunt-pill.nge-hunt-pill:focus-visible { border-color: rgba(126, 224, 255, 0.8); background: linear-gradient(158deg, rgba(16, 28, 52, 0.95), rgba(8, 14, 28, 0.98)); }
button.nge-hunt-pill.nge-hunt-pill--live { border-color: rgba(245, 209, 66, 0.7); box-shadow: inset 0 1px 0 rgba(255, 243, 196, 0.15), 0 0 10px rgba(245, 209, 66, 0.18); }
button.nge-hunt-pill.nge-hunt-pill--live:hover, button.nge-hunt-pill.nge-hunt-pill--live:focus-visible { border-color: #f5d142; }
.nge-hunt-pill-gem { color: #f5d142; flex: none; filter: drop-shadow(0 0 3px rgba(245, 209, 66, 0.6)); }
.nge-hunt-pill-word { font: 700 10px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.16em; text-transform: uppercase; color: #9fd0ff; }
.nge-hunt-pill--live .nge-hunt-pill-word { color: #f5d142; }
.nge-hunt-pill-time { font: 700 12px 'Orbitron', 'Inter', sans-serif; font-variant-numeric: tabular-nums; color: #fff; white-space: pre; }
/* Each digit in a slot as wide as Orbitron's widest (0 and 8, 10.0 px at 12 px), so the pill never changes width. */
.nge-hunt-pill-time .nge-digit { display: inline-block; width: 0.84em; text-align: center; }
.nge-hunt-pill--live .nge-hunt-pill-time { color: #fff3c4; }

/* ── Magic Top Bar: hidden until pointed at (Settings) ─────────────────────────
   body.nge-bar-autohide: the bar leaves the page flow and lies over the top
   of the views, which take the whole window, so nothing moves as it comes and
   goes. body.nge-bar-tucked: it is up, out of sight. `top` slides it rather
   than a transform, so the bar's fixed position children (share toast) keep
   the window as their frame. */
body.nge-bar-autohide #vueMain > .ng-extend {
  position: relative;
  flex: 0 0 0;
  height: 0;
  /* No z-index here: every panel the bar opens is rendered in .ng-extend too,
     and a stacking context would cap them all at this level. */
}
body.nge-bar-autohide #extensionBar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  width: 100%;
  z-index: 41;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  transition: top 0.16s ease-out, box-shadow 0.16s;
}
body.nge-bar-autohide.nge-bar-tucked #extensionBar {
  top: -64px;
  box-shadow: none;
  transition: top 0.2s ease-in, box-shadow 0.2s;
}
body.nge-calm.nge-bar-autohide #extensionBar { transition: none; }
/* Room above the layer tabs once the bar is out of the way (Ames: they were
   squished at the top), and the Pyr gem at the row's left end. */
body.nge-bar-autohide .neuroglancer-layer-panel { padding-top: 6px !important; }
body.nge-bar-autohide .neuroglancer-layer-panel::before {
  content: '';
  flex: none;
  align-self: center;
  width: 22px;
  height: 22px;
  margin: 0 4px 0 2px;
  background: var(--nge-pyr-gem) center / contain no-repeat;
  opacity: 0.95;
  filter: drop-shadow(0 0 6px rgba(74, 158, 255, 0.35));
  cursor: pointer;
}
.nge-notif-dot {
  position: absolute;
  top: 8px;
  right: 40px;
  z-index: 5;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 9px 0 7px;
  border: none;
  border-radius: 11px;
  background: #7c4dff;
  color: #fff;
  font: 700 12px/22px 'Inter', 'Roboto', sans-serif;
  cursor: pointer;
  box-shadow: 0 0 10px rgba(124, 77, 255, 0.6);
  animation: nge-badge-pop 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.nge-notif-dot:hover { background: #8f66ff; }
.nge-notif-dot--corner { position: fixed; top: 6px; right: 12px; z-index: 40; }
.nge-notif-dot-icon { display: inline-flex; align-items: center; }
.nge-notif-dot-icon svg { width: 13px !important; height: 13px !important; }
</style>
