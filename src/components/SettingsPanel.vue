<script setup lang="ts">
import { pumpkinSeason } from '../util/pumpkin';
import { turkeySeason } from '../util/turkey';
import { holidaySeason } from '../util/season';
import { leavesSeason } from '../util/leaves';
import { isMac } from '../util/platform';
import {ref, onMounted, onUnmounted, computed, watch, nextTick} from 'vue';
import ModalOverlay from 'components/ModalOverlay.vue';
import {useUserPreferencesStore, useLoginStore, useProofreadingBackendStore, useIssueTagStore, loginSession, datasetSwitchOpens, type DatasetSwitchOpens} from '../store';
import {COUNTRIES, EYEWIRE_FLAG, findCountryByCode} from '../data/countries';
import pyrIcon from '../../static/badges/pyr/pyr-icon.png';
import { DATASETS, segLayerName, canonicalDataset, currentSegLayerName, findDatasetBySegName } from '../datasets';
import { startViewHash } from '../util/start_view';
import { automaticRegion, imageRegionLabel } from '../util/image_source';
import { ngePointGem } from 'neuroglancer/annotation/point';
import { ngeHoverStyle } from 'neuroglancer/segmentation_display_state/frontend';

const prefsStore = useUserPreferencesStore();

const backendStore = useProofreadingBackendStore();

// ── Username ────────────────────────────────────────────────────────────────
// Chat shows this instead of the display name, and @mentions match it. It's
// unique and space-free, so "@celia" resolves to exactly one person — display
// names are neither. Changing it is a deliberate action routed through the
// dedicated dialog (validation + availability + save all live there), not an
// always-live text field in this panel.

/** Open the username dialog (the same one shown after Tutorial 1). */
function openUsernameDialog() {
  document.dispatchEvent(new CustomEvent('nge:prompt-username', { detail: { force: true } }));
}

const draftFlag = ref('');
const draftBio  = ref('');
// Boxes folded shut by clicking their title (Ames 2026-10-21), remembered in this browser.
const FOLD_KEY = 'nge-settings-folded';
const folded = ref<string[]>((() => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '[]'); } catch { return []; } })());
function isFolded(key: string) { return folded.value.includes(key); }
function toggleFold(key: string) {
  folded.value = isFolded(key) ? folded.value.filter(k => k !== key) : [...folded.value, key];
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(folded.value)); } catch { /* no storage */ }
}
const draftToolbar = ref<string[]>([]);
// What the grid showed on opening, and whether Reset was pressed (top bar staging).
let toolbarShownAtOpen: string[] = [];
let toolbarReset = false;
/** A pill shows the name only. A label may go on to explain itself after a
 *  colon (the Lantern's ran out of the panel, Krzysztof Kruk 2026-10-11);
 *  the whole label is the pill's tooltip. */
const pillName = (label: string) => label.split(':')[0].trim();
const draftChatMuted = ref(false);
const draftChatFade = ref(true);
const draftChatMarkMine = ref(true);
const draftShowNgControls = ref(false);
const draftShowXyz = ref(false);
const draftKeepDisplay = ref(true);
/** "Cell & Quest celebration" (Ames 2026-10-25): a switch, on unless set
 *  off. Kept in cellCompleteMessage, so a player who had picked the small
 *  note keeps it while the switch is on. */
const draftCellCelebration = ref(true);
let savedCellMessage: 'full' | 'small' | 'off' = 'full';
const draftAchievementCelebration = ref(true);
const draftNotifCategories = ref(false);
const draftDailyDigest = ref(true);
/** How the cell under the mouse is shown (wolfryder101 #181): the classic fade (default), halo or pulse. */
const draftHoverStyle = ref<'outline' | 'halo' | 'pulse' | 'hologram' | 'metallic' | 'saturate' | 'spotlight' | 'fade' | 'none'>('fade');
/** The pulse's colour (Nseraf): '' a light tint of the cell's own. */
const draftPulseColor = ref('');
/** Preferred colour families (util/color_families.ts). */
const draftColorFamilies = ref<string[]>([]);
function toggleFamily(id: string) {
  const on = draftColorFamilies.value.includes(id);
  draftColorFamilies.value = on ? draftColorFamilies.value.filter(x => x !== id) : [...draftColorFamilies.value, id];
}
const PULSE_COLORS = [
  { value: '', label: "Each cell's own color: a blue cell pulses light blue" }, { value: '#59d8ff', label: 'Electric blue' },
  { value: '#ffffff', label: 'White' }, { value: '#ffd34d', label: 'Gold' }, { value: '#ff6fd8', label: 'Pink' },
  { value: '#6dff8a', label: 'Green' }, { value: '#b48cff', label: 'Purple' }, { value: '#ff5a4f', label: 'Red' },
];
/** A colour from the picker, not one of the swatches. */
const isCustomPulseColor = computed(() => !!draftPulseColor.value && !PULSE_COLORS.some(c => c.value === draftPulseColor.value));
function onPulseColorPick(e: Event) {
  draftPulseColor.value = (e.target as HTMLInputElement).value;
}
const draftImageDetail = ref<1 | 2 | 4>(1);
/** 2D detail for the dataset on screen only; 0 = the general one (AzureJay #604). */
const hereDataset = () => canonicalDataset(currentSegLayerName());
const hereDatasetLabel = ref('this dataset');
/** Every dataset's own 2D detail, set from anywhere (Ames 2026-11-21: not
 *  only the one on screen). 0 = the general one. One row per dataset key. */
const draftDetailBy = ref<Record<string, 0 | 1 | 2 | 4>>({});
const detailOthersOpen = ref(false);
const DETAIL_DATASETS = (() => {
  const seen = new Set<string>();
  const rows: { key: string; label: string }[] = [];
  for (const d of DATASETS) {
    if (d.hidden) continue;
    const key = canonicalDataset(segLayerName(d));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push({ key, label: d.label });
  }
  return rows;
})();
const otherDetailDatasets = computed(() => DETAIL_DATASETS.filter(r => r.key !== hereDataset()));
const detailsSetElsewhere = computed(() => otherDetailDatasets.value.filter(r => draftDetailBy.value[r.key]).length);
function setDetailFor(key: string, e: Event) {
  const v = Number((e.target as HTMLSelectElement).value);
  draftDetailBy.value = { ...draftDetailBy.value, [key]: v === 1 || v === 2 || v === 4 ? v : 0 };
}
function detailByDatasetToSave(): Record<string, 1 | 2 | 4> | undefined {
  const all: Record<string, 1 | 2 | 4> = {};
  for (const [k, v] of Object.entries(draftDetailBy.value)) if (v === 1 || v === 2 || v === 4) all[k] = v;
  return Object.keys(all).length ? all : undefined;
}
const draftImageSource = ref<'auto' | 'americas' | 'asia'>('auto');
/** What Automatic means on this computer right now, shown in its option. */
const autoImageRegion = computed(() => imageRegionLabel(automaticRegion()));
const draftClassicLayers = ref(false);
const draftUndeleteCounter = ref(false);
const draftShowRadio = ref(true);
const draftShowPlay = ref(true);
const draftPumpkin = ref(true);
const draftTurkey = ref(true);
const draftLights = ref(true);
const draftLeaves = ref(true);
const draftSegShowId = ref(false);
const draftCalm = ref(false);
const draftParticles = ref(true);
const draftHighlightPoint = ref(false);
const draftCursorXL = ref(false);
const draftAutoTurn = ref(true);
const draftMeshViewOnly = ref(true);
const draftLargeText = ref(false);
const draftHideTopBar = ref(false);
const draftImageLayerPanel = ref(false);
const draftLibraryTab = ref<'mine' | 'available' | 'claimed' | 'all' | 'help' | 'links'>('mine');
const draftJumpAdds = ref(false);
const draftRetinaAnnot = ref(false);
const draftLayerHide = ref(false);
const draftQuickMerge = ref(false);
const isMacKeys = isMac();
const draftNewLayerKey = ref<'shift' | 'n' | 'alt' | 'off'>('shift');
const draftOfferRestore = ref(true);
const draftAnnotationGems = ref(true);
const draftAnnotationSetupTabs = ref(false);
const draftSegSetupTabs = ref(false);
const draftHelpMuted = ref(false);
const saved      = ref(false);

// ── Switching datasets ─────────────────────────────────────────────────────
const draftSwitchOpens = ref<DatasetSwitchOpens>('resume');
/** Optional datasets shown in the dataset selector (same choice as the
 *  profile's Datasets tab). */
const draftExtra = ref<string[]>([]);
const OPTIONAL_DATASETS = DATASETS.filter(d => d.optional && !d.hidden);
function toggleDraftExtra(id: string, ev: Event) {
  const set = new Set(draftExtra.value);
  if ((ev.target as HTMLInputElement).checked) set.add(id); else set.delete(id);
  draftExtra.value = [...set];
}
const draftStartViews = ref<Record<string, string>>({});
const svDataset = ref(segLayerName(DATASETS[0]));
const svLink = ref('');
const svError = ref('');
const labelFor = (seg: string) => DATASETS.find(d => segLayerName(d) === seg)?.label || seg;
function pickStartViewDataset() {
  svLink.value = draftStartViews.value[svDataset.value] || '';
  svError.value = '';
}
function setStartView() {
  const link = svLink.value.trim();
  if (!startViewHash(link)) {
    svError.value = 'That is not a share link we can open. Use Share in the top bar while in this dataset, then paste the link it copies.';
    return;
  }
  draftStartViews.value = { ...draftStartViews.value, [svDataset.value]: link };
  svError.value = '';
}
function clearStartView(seg: string) {
  const next = { ...draftStartViews.value };
  delete next[seg];
  draftStartViews.value = next;
  if (seg === svDataset.value) svLink.value = '';
}

onMounted(() => {
  draftFlag.value = prefsStore.prefs.flag;
  draftBio.value  = prefsStore.prefs.bio;
  draftChatMuted.value = !!prefsStore.prefs.chatMuted;
  draftChatFade.value = prefsStore.prefs.chatFadeAway !== false;
  draftChatMarkMine.value = prefsStore.prefs.chatMarkMine !== false;
  draftShowNgControls.value = prefsStore.prefs.showNgControlsButton === true;
  draftShowXyz.value = prefsStore.prefs.showXyzCorner === true;
  draftKeepDisplay.value = prefsStore.prefs.keepDisplayOnJump !== false;
  savedCellMessage = prefsStore.prefs.cellCompleteMessage || 'full';
  draftCellCelebration.value = savedCellMessage !== 'off';
  draftAchievementCelebration.value = prefsStore.prefs.achievementCelebration !== false;
  draftNotifCategories.value = prefsStore.prefs.notifCategories === true;
  draftDailyDigest.value = prefsStore.prefs.showDailyDigest !== false;
  draftHoverStyle.value = ngeHoverStyle.value;
  draftPulseColor.value = prefsStore.prefs.pulseColor || '';
  draftColorFamilies.value = [...(prefsStore.prefs.colorFamilies ?? [])];
  draftImageDetail.value = prefsStore.prefs.imageDetail === 2 || prefsStore.prefs.imageDetail === 4 ? prefsStore.prefs.imageDetail : 1;
  draftDetailBy.value = { ...(prefsStore.prefs.imageDetailByDataset || {}) };
  if (hereDataset() && !(hereDataset() in draftDetailBy.value)) draftDetailBy.value[hereDataset()] = 0;
  hereDatasetLabel.value = findDatasetBySegName(currentSegLayerName())?.label || 'this dataset';
  draftImageSource.value = prefsStore.prefs.imageSource === 'americas' || prefsStore.prefs.imageSource === 'asia' ? prefsStore.prefs.imageSource : 'auto';
  draftClassicLayers.value = prefsStore.prefs.classicLayerClicks === true;
  draftUndeleteCounter.value = prefsStore.prefs.undeleteCounter === true;
  draftShowRadio.value = prefsStore.prefs.hideRadio !== true;
  draftShowPlay.value = prefsStore.prefs.hidePlayButton !== true;
  draftPumpkin.value = prefsStore.prefs.hidePumpkin !== true;
  draftTurkey.value = prefsStore.prefs.hideTurkey !== true;
  draftLights.value = prefsStore.prefs.hideLights !== true;
  draftLeaves.value = prefsStore.prefs.hideLeaves !== true;
  draftSegShowId.value = prefsStore.prefs.segShowId === true;
  draftCalm.value = prefsStore.prefs.calmScreen === true;
  draftParticles.value = prefsStore.prefs.pointParticles !== false;
  draftHighlightPoint.value = prefsStore.prefs.highlightPoint === true;
  draftCursorXL.value = prefsStore.prefs.cursorXL === true;
  draftAutoTurn.value = prefsStore.prefs.autoTurn !== false;
  draftMeshViewOnly.value = prefsStore.prefs.meshViewOnly !== false;
  draftLargeText.value = prefsStore.prefs.largeText === true;
  draftHideTopBar.value = prefsStore.prefs.hideTopBar === true;
  draftImageLayerPanel.value = prefsStore.prefs.imageLayerPanel === true;
  draftLibraryTab.value = prefsStore.prefs.cellLibraryStartTab || 'mine';
  draftJumpAdds.value = prefsStore.prefs.jumpAddsToView === true;
  draftRetinaAnnot.value = prefsStore.prefs.retinaAnnotationLayers === true;
  draftLayerHide.value = prefsStore.prefs.layerHideButton === true;
  draftQuickMerge.value = prefsStore.prefs.quickMergeKey === true;
  draftNewLayerKey.value = prefsStore.prefs.newLayerKey || 'shift';
  draftOfferRestore.value = prefsStore.prefs.offerViewRestore !== false;
  draftAnnotationGems.value = prefsStore.prefs.annotationGems !== false;
  draftAnnotationSetupTabs.value = prefsStore.prefs.showAnnotationSetupTabs === true;
  draftSegSetupTabs.value = prefsStore.prefs.showSegSetupTabs === true;
  draftHelpMuted.value = !!prefsStore.prefs.helpMuted;
  draftSwitchOpens.value = datasetSwitchOpens(prefsStore.prefs);
  draftExtra.value = [...(prefsStore.prefs.extraDatasets || [])];
  draftStartViews.value = { ...(prefsStore.prefs.datasetStartViews || {}) };
  pickStartViewDataset();
  // Seed via the same resolver the toolbar uses, so the grid reflects exactly
  // what's in the top bar — including icons auto-injected into older prefs.
  // A new player's icons that have not arrived yet show as off (util/toolbar_staging.ts).
  draftToolbar.value = resolveToolbarOrder(prefsStore.prefs.toolbarIcons, prefsStore.prefs.toolbarIconsInjected).filter(id => iconArrived(id));
  toolbarShownAtOpen = [...draftToolbar.value];
});

// "Restore all settings to default" (Ames 2026-10-15), behind a warning.
const confirmReset = ref(false);
const resetting = ref(false);
const resetError = ref('');
async function restoreDefaults() {
  resetting.value = true;
  resetError.value = '';
  try {
    await prefsStore.resetToDefaults();
    // The viewer's loading settings also live in the view in the address bar,
    // so a reload alone would bring them back: put Pyr's defaults in it first
    // (the values src/store.ts initializeWithViewer and neuroglancer start with).
    try {
      const q = (window as any).viewer?.dataContext?.chunkQueueManager;
      if (q) {
        q.enablePrefetch.value = true;
        q.capacities.download.itemLimit.value = 100;
        q.capacities.gpuMemory.sizeLimit.value = 1e9;
        q.capacities.systemMemory.sizeLimit.value = 3e9;
      }
    } catch { /* the reload still resets the rest */ }
    // The address bar follows the view a moment later.
    await new Promise(r => setTimeout(r, 600));
    window.location.reload();
  } catch (e: any) {
    resetError.value = `Your account copy could not be reset, so nothing was reloaded: ${e?.message || e}. Try again in a moment.`;
    resetting.value = false;
  }
}

async function handleSave() {
  const flag = draftFlag.value.trim();
  const bio = draftBio.value.trim().slice(0, 280);
  // Local prefs (toolbar order, chat/help mute) stay in localStorage. Saving
  // also stamps the injected marker: every auto-inject icon has now been
  // offered in the grid, so absence from a future save means the user removed
  // it, and resolveToolbarOrder must not re-add it (Celia's report).
  // While a new player's icons are held back (util/toolbar_staging.ts): an
  // icon switched on here has arrived, early, and only the switches change the
  // saved order, so icons still on their way keep their places. Reset gives
  // the default order, in which those icons stay hidden until they arrive.
  let savedToolbar = draftToolbar.value;
  if (isStaged()) {
    const fullToolbar = resolveToolbarOrder(prefsStore.prefs.toolbarIcons, prefsStore.prefs.toolbarIconsInjected);
    const shownBefore = toolbarShownAtOpen;
    reveal(draftToolbar.value.filter(id => !iconArrived(id)));
    savedToolbar = toolbarReset
      ? [...DEFAULT_ORDER.filter(id => !iconArrived(id) || draftToolbar.value.includes(id)), ...draftToolbar.value.filter(id => !DEFAULT_ORDER.includes(id))]
      : togglesInFull(fullToolbar, shownBefore, draftToolbar.value);
  }
  prefsStore.save({
    flag, bio, toolbarIcons: savedToolbar,
    toolbarIconsInjected: markInjected(prefsStore.prefs.toolbarIconsInjected),
    chatMuted: draftChatMuted.value, helpMuted: draftHelpMuted.value, chatFadeAway: draftChatFade.value, chatMarkMine: draftChatMarkMine.value, showNgControlsButton: draftShowNgControls.value, showXyzCorner: draftShowXyz.value, keepDisplayOnJump: draftKeepDisplay.value, cellCompleteMessage: draftCellCelebration.value ? (savedCellMessage === 'small' ? 'small' : 'full') : 'off', achievementCelebration: draftAchievementCelebration.value, notifCategories: draftNotifCategories.value, showDailyDigest: draftDailyDigest.value, imageDetail: draftImageDetail.value, imageDetailByDataset: detailByDatasetToSave(), imageSource: draftImageSource.value, classicLayerClicks: draftClassicLayers.value, hideRadio: !draftShowRadio.value, hidePlayButton: !draftShowPlay.value, undeleteCounter: draftUndeleteCounter.value, hidePumpkin: !draftPumpkin.value, hideTurkey: !draftTurkey.value, hideLeaves: !draftLeaves.value, hideLights: !draftLights.value, segShowId: draftSegShowId.value, calmScreen: draftCalm.value, pointParticles: draftParticles.value, highlightPoint: draftHighlightPoint.value, cursorXL: draftCursorXL.value, autoTurn: draftAutoTurn.value, meshViewOnly: draftMeshViewOnly.value, retinaAnnotationLayers: draftRetinaAnnot.value, layerHideButton: draftLayerHide.value, largeText: draftLargeText.value, hideTopBar: draftHideTopBar.value, imageLayerPanel: draftImageLayerPanel.value, cellLibraryStartTab: draftLibraryTab.value, jumpAddsToView: draftJumpAdds.value, quickMergeKey: draftQuickMerge.value, newLayerKey: draftNewLayerKey.value, offerViewRestore: draftOfferRestore.value, annotationSize: undefined, annotationGems: draftAnnotationGems.value, showAnnotationSetupTabs: draftAnnotationSetupTabs.value, showSegSetupTabs: draftSegSetupTabs.value,
    datasetSwitchOpens: draftSwitchOpens.value, datasetBareSwitch: draftSwitchOpens.value === 'bare', datasetStartViews: draftStartViews.value,
    extraDatasets: draftExtra.value,
    hoverStyle: draftHoverStyle.value, hoverStyleAuto: false, pulseColor: draftPulseColor.value, colorFamilies: [...draftColorFamilies.value],
  });
  // Apply the ambient tag layer change immediately.
  useIssueTagStore().syncTagLayer();
  ngePointGem.value = draftAnnotationGems.value;
  try { (window as any).viewer?.display?.scheduleRedraw(); } catch { /* no viewer */ }
  // Show or hide the "?" controls button right away.
  try { (window as any).viewer.uiConfiguration.showHelpButton.value = draftShowNgControls.value; } catch { /* no viewer yet */ }
  saved.value = true;
  setTimeout(() => { saved.value = false; }, 1800);
  // Flag and bio are also part of the PUBLIC profile: the profile panel and
  // the leaderboard read users.flag / users.bio from Supabase. Writing only to
  // localStorage made a save look like it did nothing to anyone else (and to
  // you on another machine), so push those two fields as well.
  const backend = useProofreadingBackendStore();
  await backend.saveProfileFields({ flag, bio });
  // Username is NOT saved here. It changes only through the dedicated dialog
  // (opened from the read-only Username row below), which owns its own
  // validation, availability check, and save. Saving it from here as well would
  // let a stale draft — e.g. if you renamed via the dialog with Settings still
  // open — clobber the new name on Save.
}

// ── Toolbar icon choices (shared with the actual top bar) ──────
import { TOOLBAR_ICON_DEFS, RETIRED_TOOLBAR_ICON_IDS, DEFAULT_TOOLBAR_ORDER, resolveToolbarOrder, markInjected } from '../data/toolbar-icons';
import { iconArrived, isStaged, reveal, togglesInFull } from '../util/toolbar_staging';
import { COLOR_FAMILIES } from '../util/color_families';

// Only offer icons the top bar can actually show — exclude retired ones so this
// grid matches the real toolbar rather than listing dead toggles.
const TOOLBAR_ICON_OPTIONS = TOOLBAR_ICON_DEFS.filter(d => !RETIRED_TOOLBAR_ICON_IDS.includes(d.id));

// Same default as the toolbar itself, imported so the two can't drift.
const DEFAULT_ORDER = DEFAULT_TOOLBAR_ORDER;

function isToolbarIconEnabled(id: string) {
  return draftToolbar.value.includes(id);
}

function toggleToolbarIcon(id: string) {
  const idx = draftToolbar.value.indexOf(id);
  if (idx >= 0) {
    draftToolbar.value.splice(idx, 1);
  } else {
    draftToolbar.value.push(id);
  }
}

function resetToolbar() {
  draftToolbar.value = DEFAULT_ORDER.filter(id => iconArrived(id));
  toolbarReset = true;
}

// ── Country dropdown state ──
const countrySearch = ref('');
const showCountryList = ref(false);
const filteredCountries = computed(() => {
  const q = countrySearch.value.trim().toLowerCase();
  if (!q) return COUNTRIES;
  return COUNTRIES.filter(c => c.name.toLowerCase().includes(q));
});
const selectedCountry = computed(() => findCountryByCode(draftFlag.value));

function selectCountry(code: string) {
  draftFlag.value = code;
  countrySearch.value = '';
  showCountryList.value = false;
}

/** Image URL for a flag emoji (cross-platform via flagcdn). */
function flagImgUrl(emoji: string): string {
  if (!emoji || emoji === EYEWIRE_FLAG) return '';
  const pts = [...emoji];
  if (pts.length < 2) return '';
  const code = pts.slice(0, 2).map(c => String.fromCharCode((c.codePointAt(0)! - 0x1F1E6) + 97)).join('');
  if (!code || code.length !== 2) return '';
  return `https://flagcdn.com/w40/${code}.png`;
}

// Close country dropdown when clicking outside
function handleCountryGlobalClick(e: MouseEvent) {
  const el = document.getElementById('nge-settings-country-wrap');
  if (el && !el.contains(e.target as Node)) showCountryList.value = false;
}
onMounted(() => document.addEventListener('click', handleCountryGlobalClick, true));

// The Neuroglancer box's (i): a click opens a short note on what neuroglancer
// is (Ames 2026-10-25: "make a popup with info bc it's long for a tooltip").
// A click anywhere else or Escape closes it.
const ngInfoOpen = ref(false);
function closeNgInfo(e: Event) {
  if (!ngInfoOpen.value) return;
  if (e instanceof KeyboardEvent) { if (e.key !== 'Escape') return; e.stopPropagation(); }
  else if ((e.target as HTMLElement | null)?.closest?.('.nge-set-info, .nge-set-info-pop')) return;
  ngInfoOpen.value = false;
}
onMounted(() => { document.addEventListener('click', closeNgInfo, true); document.addEventListener('keydown', closeNgInfo, true); });

// Another window can point at one card: it opens unfolded, scrolled to, and
// glows a moment (the Retina question's "10 Jumping and views", Ames 2026-11-08).
function focusCard(key: string) {
  // A search or Changed could be hiding it.
  query.value = '';
  onlyChanged.value = false;
  if (isFolded(key)) toggleFold(key);
  setTimeout(() => {
    const el = document.querySelector(`.nge-set-card--${key}`) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('nge-set-card--flash'); void el.offsetWidth; el.classList.add('nge-set-card--flash');
    setTimeout(() => el.classList.remove('nge-set-card--flash'), 2600);
  }, 250);
}
function askRetinaAgain() { document.dispatchEvent(new CustomEvent('nge:retina-ask')); }
const onFocusCard = (e: Event) => { const k = (e as CustomEvent).detail?.key; if (k) focusCard(k); };
// The Retina question saved while Settings is open: show it here too, so
// saving Settings does not put the old answer back.
const onRetinaMode = () => { draftRetinaAnnot.value = prefsStore.prefs.retinaAnnotationLayers === true; };
onMounted(() => {
  document.addEventListener('nge:settings-focus', onFocusCard);
  document.addEventListener('nge:retina-mode', onRetinaMode);
  const pending = (window as any).__ngeSettingsFocus;
  if (pending) { (window as any).__ngeSettingsFocus = null; focusCard(pending); }
});
onUnmounted(() => {
  document.removeEventListener('nge:settings-focus', onFocusCard);
  document.removeEventListener('nge:retina-mode', onRetinaMode);
});
onUnmounted(() => { document.removeEventListener('click', closeNgInfo, true); document.removeEventListener('keydown', closeNgInfo, true); });

// These four open something in the viewer itself, which sits BEHIND this
// panel (and behind the profile it may be shown in). The button seemed to do
// nothing until the panel was closed by hand (M Sorek 2026-10-09). So the
// panel gets out of the way once the thing has been opened.
function openNgSettings() {
  const viewer = (window as any)['viewer'];
  if (viewer?.settingsPanelState) {
    viewer.settingsPanelState.location.watchableVisible.value = true;
    emit('hide');
  }
}

function openJsonEditor() {
  const viewer = (window as any)['viewer'];
  if (!viewer?.editJsonState) return;
  // Close first: the editor is a dialog of the viewer's own.
  emit('hide');
  viewer.editJsonState();
}

function toggleLayerListPanel() {
  const viewer = (window as any)['viewer'];
  if (viewer?.layerListPanelState?.location?.watchableVisible) {
    const vis = viewer.layerListPanelState.location.watchableVisible;
    vis.value = !vis.value;
    if (vis.value) emit('hide');
  }
}

function toggleSelectionDetails() {
  const viewer = (window as any)['viewer'];
  if (viewer?.selectionDetailsState?.location?.watchableVisible) {
    const vis = viewer.selectionDetailsState.location.watchableVisible;
    vis.value = !vis.value;
    if (vis.value) emit('hide');
  } else if (viewer?.selectedStatePanel) {
    // Alternative API path
    viewer.selectedStatePanel.visible = !viewer.selectedStatePanel.visible;
  }
}

const loginStore = useLoginStore();

function logoutSession(session: loginSession) {
  loginStore.logout(session);
}

const emit = defineEmits({hide: null});
// When embedded (inside the profile's Settings tab) we drop the modal
// wrapper plus the ×/Cancel affordances — the profile owns closing.
// Same pattern as WeeklyRecapPanel.
const props = defineProps<{ embedded?: boolean }>();

// ── Layout: a sidebar of sections, search, and Changed (player report #594) ──
// One column of every box on one scrolling page, with the list of boxes on the
// left. Layout only: every control below works and saves exactly as before.
const NAV = (() => {
  const groups: { title: string; items: [string, string][] }[] = [
    { title: 'Identity', items: [['username', 'Username'], ['flag', 'Country / Flag'], ['bio', 'Bio'], ['notif', 'Chat and notifications'], ['datasets', 'Switching datasets']] },
    { title: 'Display', items: [['toolbar', 'Toolbar Icons'], ['look', '3D looks'], ['screen', 'Screen']] },
    { title: 'Viewer', items: [['editing', 'Merging'], ['jump', 'Jumping and views'], ['images', '2D images'], ['classic', 'Neuroglancer']] },
  ];
  // Numbered as the boxes are (RetinaModePrompt.vue points at "10 Jumping and views").
  let n = 0;
  return groups.map(g => ({ title: g.title, items: g.items.map(([key, label]) => ({ key, label, num: String(++n).padStart(2, '0') })) }));
})();
const NAV_KEYS = NAV.flatMap(g => g.items.map(i => i.key));

const contentEl = ref<HTMLElement | null>(null);
const query = ref('');
const onlyChanged = ref(false);
const activeKey = ref(NAV_KEYS[0]);
const hiddenCards = ref(new Set<string>());
const noMatches = ref(false);

/** Settings that differ from how Pyr starts (the values a reset gives, read
 *  the same way onMounted reads them). Shown values, so unsaved changes count.
 *  Username, flag and bio are the profile, not settings; 3D Hover's starting
 *  look depends on when the player first came, so it is left out. */
const changedKeys = computed(() => {
  const c = new Set<string>();
  const differs: [string, boolean][] = [
    ['chatMuted', draftChatMuted.value], ['chatFadeAway', !draftChatFade.value], ['chatMarkMine', !draftChatMarkMine.value],
    ['helpMuted', draftHelpMuted.value], ['undeleteCounter', draftUndeleteCounter.value],
    ['datasetSwitchOpens', draftSwitchOpens.value !== 'resume'], ['extraDatasets', draftExtra.value.length > 0],
    ['datasetStartViews', Object.keys(draftStartViews.value).length > 0],
    ['toolbarIcons', (() => { const d = DEFAULT_ORDER.filter(id => iconArrived(id)); return d.length !== draftToolbar.value.length || d.some(id => !draftToolbar.value.includes(id)); })()],
    ['autoTurn', !draftAutoTurn.value], ['meshViewOnly', !draftMeshViewOnly.value], ['pulseColor', draftPulseColor.value !== ''], ['colorFamilies', draftColorFamilies.value.length > 0],
    ['hidePumpkin', !draftPumpkin.value], ['cellCelebration', !draftCellCelebration.value], ['achievementCelebration', !draftAchievementCelebration.value],
    ['notifCategories', draftNotifCategories.value], ['showDailyDigest', !draftDailyDigest.value], ['pointParticles', !draftParticles.value], ['highlightPoint', draftHighlightPoint.value],
    ['hideTurkey', !draftTurkey.value], ['hideLeaves', !draftLeaves.value], ['hideLights', !draftLights.value], ['calmScreen', draftCalm.value], ['cursorXL', draftCursorXL.value],
    ['largeText', draftLargeText.value], ['hideTopBar', draftHideTopBar.value], ['segShowId', draftSegShowId.value],
    ['hideRadio', !draftShowRadio.value], ['hidePlayButton', !draftShowPlay.value],
    ['quickMergeKey', draftQuickMerge.value], ['newLayerKey', draftNewLayerKey.value !== 'shift'],
    ['jumpAddsToView', draftJumpAdds.value], ['retinaAnnotationLayers', draftRetinaAnnot.value], ['keepDisplayOnJump', !draftKeepDisplay.value],
    ['offerViewRestore', !draftOfferRestore.value], ['cellLibraryStartTab', draftLibraryTab.value !== 'mine'],
    ['imageDetail', draftImageDetail.value !== 1 || Object.values(draftDetailBy.value).some(v => v)], ['imageSource', draftImageSource.value !== 'auto'],
    ['annotationGems', !draftAnnotationGems.value], ['classicLayerClicks', draftClassicLayers.value], ['layerHideButton', draftLayerHide.value],
    ['imageLayerPanel', draftImageLayerPanel.value], ['showAnnotationSetupTabs', draftAnnotationSetupTabs.value],
    ['showSegSetupTabs', draftSegSetupTabs.value], ['showNgControlsButton', draftShowNgControls.value], ['showXyzCorner', draftShowXyz.value],
  ];
  for (const [k, d] of differs) if (d) c.add(k);
  return c;
});
/** Taken when Changed is switched on, so a row does not vanish under the
 *  mouse the moment it is set back. */
let changedSnapshot = new Set<string>();
function toggleChanged() {
  onlyChanged.value = !onlyChanged.value;
  if (onlyChanged.value) changedSnapshot = new Set(changedKeys.value);
}

function cardKeyOf(el: Element): string {
  const c = [...el.classList].find(x => x.startsWith('nge-set-card--') && x !== 'nge-set-card--flash');
  return c ? c.slice('nge-set-card--'.length) : '';
}
/** Everything a row says: its words, hover notes, menu options and swatch names. */
function rowText(el: Element): string {
  let s = (el.textContent || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '');
  el.querySelectorAll('[title], [aria-label]').forEach(x => { s += ' ' + (x.getAttribute('title') || '') + ' ' + (x.getAttribute('aria-label') || ''); });
  return s.toLowerCase();
}
function hide(el: HTMLElement, h: boolean) { if (h) el.dataset.ngeHide = '1'; else delete el.dataset.ngeHide; }

/** Hide the rows that do not match the search (or Changed), and the boxes and
 *  headings left empty. A data attribute, which Vue leaves alone. */
function applyFilter() {
  const root = contentEl.value;
  if (!root) return;
  const q = query.value.trim().toLowerCase();
  const changedOnly = onlyChanged.value;
  const filtering = !!q || changedOnly;
  const hiddenNow = new Set<string>();
  const isChangedRow = (row: Element) => [row, ...row.querySelectorAll('[data-set]')].some(x => { const k = (x as HTMLElement).dataset?.set; return !!k && changedSnapshot.has(k); });
  root.querySelectorAll<HTMLElement>('.nge-settings-section').forEach(card => {
    const kids = [...card.children] as HTMLElement[];
    const title = kids[0];
    if (!filtering) { kids.forEach(k => hide(k, false)); hide(card, false); return; }
    // The box's title or its one-line summary matching shows the whole box.
    const summary = card.querySelector(':scope > p.nge-settings-hint');
    const titleHit = !!q && (rowText(title) + ' ' + (summary ? rowText(summary) : '')).includes(q);
    let shown = 0;
    for (const row of kids.slice(1)) {
      const ok = (!changedOnly || isChangedRow(row)) && (!q || titleHit || rowText(row).includes(q));
      hide(row, !ok);
      if (ok) shown++;
    }
    hide(title, false);
    hide(card, shown === 0);
    if (shown === 0) hiddenNow.add(cardKeyOf(card));
  });
  root.querySelectorAll<HTMLElement>('.nge-set-col').forEach(col => {
    hide(col, filtering && !col.querySelector('.nge-settings-section:not([data-nge-hide])'));
  });
  const viewas = root.querySelector<HTMLElement>('.nge-set-viewas');
  if (viewas) hide(viewas, filtering && (changedOnly || !rowText(viewas).includes(q)));
  hiddenCards.value = hiddenNow;
  noMatches.value = filtering && hiddenNow.size === NAV_KEYS.length;
}
watch([query, onlyChanged], () => nextTick(applyFilter));

function onSearchKey(e: KeyboardEvent) {
  // Typing here must not reach the viewer's own keys (M, N, P...).
  e.stopPropagation();
  if (e.key === 'Escape' && (query.value || onlyChanged.value)) {
    e.preventDefault();
    query.value = '';
    onlyChanged.value = false;
  }
}

/** Scroll the page to a box, inside the settings only (not the window around them). */
let navLockUntil = 0;
function goTo(key: string) {
  const root = contentEl.value;
  const el = root?.querySelector(`.nge-set-card--${key}`) as HTMLElement | null;
  if (!root || !el) return;
  activeKey.value = key;
  navLockUntil = Date.now() + 900;
  const top = root.scrollTop + el.getBoundingClientRect().top - root.getBoundingClientRect().top - 12;
  root.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  document.querySelector(`.nge-set-nav-item--${key}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

// The sidebar marks the box in view: the first one in the top part of the page.
let navObserver: IntersectionObserver | null = null;
const inView = new Set<string>();
onMounted(() => {
  const root = contentEl.value;
  if (!root || typeof IntersectionObserver === 'undefined') return;
  navObserver = new IntersectionObserver(entries => {
    for (const en of entries) { const k = cardKeyOf(en.target); if (en.isIntersecting) inView.add(k); else inView.delete(k); }
    if (Date.now() < navLockUntil) return;
    const first = NAV_KEYS.find(k => inView.has(k));
    if (first) activeKey.value = first;
  }, { root, rootMargin: '0px 0px -55% 0px' });
  root.querySelectorAll('.nge-settings-section').forEach(el => navObserver!.observe(el));
});
onUnmounted(() => { navObserver?.disconnect(); navObserver = null; });
</script>

<template>
  <component
    :is="props.embedded ? 'div' : ModalOverlay"
    :id="props.embedded ? undefined : 'nge-settings-modal'"
    :class="props.embedded ? 'nge-settings-embedded' : 'nge-settings-modal'"
    @hide="emit('hide')"
  >
    <div class="nge-settings-shell" :class="{ 'nge-settings-shell--embedded': props.embedded }">
      <!-- Top bar -->
      <div v-if="!props.embedded" class="nge-settings-topbar">
        <span class="nge-settings-title">⚙️ Settings</span>
        <button class="nge-settings-exit" @click="emit('hide')">×</button>
      </div>

      <!-- A sidebar of sections beside one scrolling column (player report #594).
           On a phone the sidebar becomes a row of chips above the column. -->
      <div class="nge-settings-body">
      <nav class="nge-set-nav" aria-label="Settings sections">
        <input
          v-model="query"
          type="search"
          class="nge-set-search"
          placeholder="Search settings"
          aria-label="Search settings"
          autocomplete="off"
          spellcheck="false"
          @keydown="onSearchKey"
          @keyup.stop
        />
        <div class="nge-set-nav-list">
          <button
            type="button"
            class="nge-set-nav-item nge-set-nav-changed"
            :class="{ 'is-active': onlyChanged }"
            :aria-pressed="onlyChanged"
            :disabled="!onlyChanged && changedKeys.size === 0"
            :title="changedKeys.size ? 'Show only the settings you have changed from how Pyr starts' : 'All your settings are as Pyr starts'"
            @click="toggleChanged"
          >Changed<span class="nge-set-nav-count">{{ changedKeys.size }}</span></button>
          <template v-for="sec in NAV" :key="sec.title">
            <div v-show="!sec.items.every(i => hiddenCards.has(i.key))" class="nge-set-nav-cat">{{ sec.title }}</div>
            <button
              v-for="it in sec.items"
              v-show="!hiddenCards.has(it.key)"
              :key="it.key"
              type="button"
              class="nge-set-nav-item"
              :class="['nge-set-nav-item--' + it.key, { 'is-current': activeKey === it.key }]"
              :aria-current="activeKey === it.key ? 'true' : undefined"
              @click="goTo(it.key)"
            ><span class="nge-set-nav-num">{{ it.num }}</span><span class="nge-set-nav-label">{{ it.label }}</span></button>
          </template>
        </div>
      </nav>

      <!-- Settings content -->
      <div ref="contentEl" class="nge-settings-content" :class="{ 'is-filtering': !!query.trim() || onlyChanged }">
        <p v-if="noMatches" class="nge-set-nomatch">
          {{ query.trim() ? `No settings match “${query.trim()}”.` : 'None of your settings differ from how Pyr starts.' }}
          <button type="button" class="nge-set-nomatch-clear" @click="query = ''; onlyChanged = false">Show all settings</button>
        </p>
        <!-- Admins: see the game as a player does (Ames 2026-10-25). Display
             only and instant, so no Save: admin powers stay, and the
             "Player view" chip in the top bar switches back. -->
        <div v-if="backendStore.isAdmin" class="nge-set-viewas">
          <span class="nge-set-viewas-label">See the game as</span>
          <div class="nge-set-viewas-seg" role="radiogroup" aria-label="See the game as">
            <button type="button" role="radio" :aria-checked="!backendStore.playerView" :class="{ 'is-on': !backendStore.playerView }" @click="backendStore.setPlayerView(false)">Admin</button>
            <button type="button" role="radio" :aria-checked="backendStore.playerView" :class="{ 'is-on': backendStore.playerView }" @click="backendStore.setPlayerView(true)">Player</button>
          </div>
          <span class="nge-set-viewas-hint">Player view hides admin buttons and tabs, so you see Pyr as players do. It works straight away, with no Save, and your admin powers stay. Waiting admin notifications show as a red dot on the Player view label in the top bar; click that label to come back.</span>
        </div>
        <!-- Three groups of boxes, one after another in a single column, each
             with its heading (player report #594; was three columns). -->
        <div class="nge-set-col nge-set-col--identity">
          <div class="nge-set-col-head"><span class="nge-set-col-title">Identity</span><span class="nge-set-col-sub">who you are</span></div>
          <!-- Username lives at the bottom and is deliberately NOT an always-live
               text field: it's how everyone tags you, so changing it should be a
               deliberate act. Show the current handle read-only; the actual edit
               happens in the dedicated dialog (validation + availability check),
               opened by the button. `force` bypasses the dialog's "ask once"
               guards so it works when you already have a handle. -->
          <div class="nge-settings-section nge-set-card--username" :class="{ 'nge-set-folded': isFolded('username') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('username')" title="Fold or unfold this box" @click.prevent="toggleFold('username')" @keydown.enter.prevent="toggleFold('username')" @keydown.space.prevent="toggleFold('username')">Username<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">
              How you appear in chat, and how others tag you. 3-20 characters, letters/numbers/underscore, no spaces.
            </p>
            <div class="nge-settings-username-display">
              <span class="nge-settings-username-current" :class="{ 'nge-settings-username-current--empty': !backendStore.username }">
                {{ backendStore.username ? '@' + backendStore.username : 'No username set yet' }}
              </span>
              <button class="nge-settings-username-btn" @click="openUsernameDialog">
                {{ backendStore.username ? 'Change username…' : 'Pick a username…' }}
              </button>
            </div>
          </div>

          <div class="nge-settings-section nge-set-card--flag" :class="{ 'nge-set-folded': isFolded('flag') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('flag')" title="Fold or unfold this box" @click.prevent="toggleFold('flag')" @keydown.enter.prevent="toggleFold('flag')" @keydown.space.prevent="toggleFold('flag')">Country / Flag<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">Pick your country or the EyeWire logo.</p>
            <div id="nge-settings-country-wrap" class="nge-settings-country-wrap" @click.stop>
              <button class="nge-settings-country-btn" @click="showCountryList = !showCountryList">
                <span class="nge-settings-country-flag-cell">
                  <img v-if="draftFlag === 'eyewire'" :src="pyrIcon" class="nge-settings-country-flag-img nge-settings-country-flag-img--logo" />
                  <img v-else-if="flagImgUrl(draftFlag)" :src="flagImgUrl(draftFlag)" class="nge-settings-country-flag-img" />
                  <span v-else class="nge-settings-country-flag-placeholder">🌐</span>
                </span>
                <span class="nge-settings-country-name">{{ selectedCountry?.name || 'Choose a country' }}</span>
                <span class="nge-settings-country-caret">▾</span>
              </button>
              <div v-if="showCountryList" class="nge-settings-country-dropdown">
                <input
                  v-model="countrySearch"
                  type="text"
                  class="nge-settings-country-search"
                  placeholder="Search country..."
                  autocomplete="off"
                  spellcheck="false"
                  @click.stop
                />
                <div class="nge-settings-country-list">
                  <button
                    v-for="c in filteredCountries"
                    :key="c.code"
                    class="nge-settings-country-opt"
                    :class="{ 'nge-settings-country-opt--active': draftFlag === c.code }"
                    @click="selectCountry(c.code)"
                  >
                    <span class="nge-settings-country-opt-flag">
                      <img v-if="c.code === 'eyewire'" :src="pyrIcon" class="nge-settings-country-flag-img nge-settings-country-flag-img--logo" />
                      <img v-else-if="flagImgUrl(c.code)" :src="flagImgUrl(c.code)" class="nge-settings-country-flag-img" />
                    </span>
                    <span class="nge-settings-country-opt-name">{{ c.name }}</span>
                  </button>
                  <div v-if="filteredCountries.length === 0" class="nge-settings-country-empty">No matches</div>
                </div>
              </div>
            </div>
          </div>

          <div class="nge-settings-section nge-set-card--bio" :class="{ 'nge-set-folded': isFolded('bio') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('bio')" title="Fold or unfold this box" @click.prevent="toggleFold('bio')" @keydown.enter.prevent="toggleFold('bio')" @keydown.space.prevent="toggleFold('bio')">Bio<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">Share a little about yourself with the community.</p>
            <textarea v-model="draftBio" class="nge-settings-textarea" maxlength="280" rows="4" placeholder="e.g. PhD student at MIT. Loves connectomics and cold brew."></textarea>
            <div class="nge-settings-charcount" :class="{ 'nge-settings-charcount--warn': draftBio.length > 250 }">{{ draftBio.length }} / 280</div>
          </div>

          <div class="nge-settings-section nge-set-card--notif" :class="{ 'nge-set-folded': isFolded('notif') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('notif')" title="Fold or unfold this box" @click.prevent="toggleFold('notif')" @keydown.enter.prevent="toggleFold('notif')" @keydown.space.prevent="toggleFold('notif')">Chat and notifications<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">Chat, help requests and the counts on your top bar icons.</p>
            <label data-set="chatMuted" class="nge-settings-toggle">
              <input type="checkbox" v-model="draftChatMuted" />
              <span class="nge-settings-toggle-label">Mute the chat unread count</span>
            </label>
            <label data-set="chatFadeAway" class="nge-settings-toggle">
              <input type="checkbox" v-model="draftChatFade" />
              <span class="nge-settings-toggle-label">Fade chat when I click away</span>
            </label>
            <label data-set="chatMarkMine" class="nge-settings-toggle" title="Your own messages in chat get a coral bar and your name in coral (gold stays gold), on your screen only, so they are easy to find. Switch off to hide it.">
              <input type="checkbox" v-model="draftChatMarkMine" />
              <span class="nge-settings-toggle-label">Mark my own messages in chat</span>
            </label>
            <label data-set="helpMuted" class="nge-settings-toggle">
              <input type="checkbox" v-model="draftHelpMuted" />
              <span class="nge-settings-toggle-label">Mute help requests</span>
            </label>
            <label data-set="undeleteCounter" class="nge-settings-toggle" title="Undelete brings back cells you removed from view. On: its icon shows how many steps it can bring back.">
              <input type="checkbox" v-model="draftUndeleteCounter" />
              <span class="nge-settings-toggle-label">Show a counter on the Undelete icon</span>
            </label>
          </div>

          <!-- On the left, with who you are (Ames 2026-10-29: "switching datasets should be on the left"). -->
          <div class="nge-settings-section nge-set-card--datasets" :class="{ 'nge-set-folded': isFolded('datasets') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('datasets')" title="Fold or unfold this box" @click.prevent="toggleFold('datasets')" @keydown.enter.prevent="toggleFold('datasets')" @keydown.space.prevent="toggleFold('datasets')">Switching datasets<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">What opens when you switch to a dataset.</p>
            <label data-set="datasetSwitchOpens" class="nge-settings-toggle nge-settings-pick" title="Where you left off: the last view you had there, from this browser or your account, whichever is newer. Opening a cell from chat, the Cell Library or a quest still goes straight to that cell.">
              <span class="nge-settings-toggle-label">Switching to a dataset opens</span>
              <select v-model="draftSwitchOpens" class="nge-sv-select">
                <option value="resume">Where I left off</option>
                <option value="start">Its starting view</option>
                <option value="bare">The dataset without starter cells (loads faster)</option>
              </select>
            </label>
            <p data-set="extraDatasets" class="nge-settings-hint nge-sv-hint">Show in the dataset selector: extra datasets to explore. There is nothing to proofread or claim in them.</p>
          <label v-for="ds in OPTIONAL_DATASETS" data-set="extraDatasets" :key="ds.id" class="nge-settings-toggle nge-sv-extra">
            <input type="checkbox" :checked="draftExtra.includes(ds.id)" @change="toggleDraftExtra(ds.id, $event)" />
            <span class="nge-settings-toggle-label">{{ ds.label }}</span>
          </label>
          <p data-set="datasetStartViews" class="nge-settings-hint nge-sv-hint">Your own starting view: pick a dataset and paste a share link made in it. It takes the place of that dataset's starting view.</p>
            <div data-set="datasetStartViews" class="nge-sv-row">
              <select v-model="svDataset" class="nge-sv-select" @change="pickStartViewDataset">
                <option v-for="ds in DATASETS" :key="ds.id" :value="segLayerName(ds)">{{ ds.label }}</option>
              </select>
            </div>
            <div data-set="datasetStartViews" class="nge-sv-row">
              <input v-model="svLink" class="nge-sv-input" type="url" placeholder="Paste a share link" @keydown.stop @keyup.stop />
              <button class="nge-sv-btn" type="button" @click="setStartView">Use this view</button>
            </div>
            <p v-if="svError" data-set="datasetStartViews" class="nge-sv-error">{{ svError }}</p>
            <ul v-if="Object.keys(draftStartViews).length" data-set="datasetStartViews" class="nge-sv-list">
              <li v-for="(link, seg) in draftStartViews" :key="seg">
                <span class="nge-sv-name">{{ labelFor(String(seg)) }}</span>
                <span class="nge-sv-link" :title="link">{{ link }}</span>
                <button class="nge-sv-clear" type="button" @click="clearStartView(String(seg))">Remove</button>
              </li>
            </ul>
            <p class="nge-settings-hint">Click Save below to keep these.</p>
          </div>
        </div>
        <div class="nge-set-col nge-set-col--topbar">
          <div class="nge-set-col-head"><span class="nge-set-col-title">Display</span><span class="nge-set-col-sub">what you see</span></div>
          <div class="nge-settings-section nge-set-card--toolbar" :class="{ 'nge-set-folded': isFolded('toolbar') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('toolbar')" title="Fold or unfold this box" @click.prevent="toggleFold('toolbar')" @keydown.enter.prevent="toggleFold('toolbar')" @keydown.space.prevent="toggleFold('toolbar')">Toolbar Icons<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">Toggle which actions appear in your top bar.</p>
            <div data-set="toolbarIcons" class="nge-settings-toolbar-grid">
              <button v-for="opt in TOOLBAR_ICON_OPTIONS" :key="opt.id" class="nge-settings-toolbar-item" :class="{ 'nge-settings-toolbar-item--active': isToolbarIconEnabled(opt.id) }" :title="opt.label" @click="toggleToolbarIcon(opt.id)">
                <span v-if="opt.svg" class="nge-settings-toolbar-emoji" v-html="opt.svg"></span>
                <img v-else-if="opt.img" :src="opt.img" class="nge-settings-toolbar-icon-img" :alt="opt.label" />
                <span v-else class="nge-settings-toolbar-emoji">{{ opt.emoji }}</span>
                <span class="nge-settings-toolbar-label">{{ pillName(opt.label) }}</span>
              </button>
            </div>
            <button data-set="toolbarIcons" class="nge-settings-toolbar-reset" @click="resetToolbar">Reset to defaults</button>
          </div>

          <!-- The old User Interface card, split into small cards by topic
               (Ames 2026-10-24: "need to better organize these"). Annotation
               point size is not here: it is set on the annotation layer itself. -->
          <div class="nge-settings-section nge-set-card--look" :class="{ 'nge-set-folded': isFolded('look') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('look')" title="Fold or unfold this box" @click.prevent="toggleFold('look')" @keydown.enter.prevent="toggleFold('look')" @keydown.space.prevent="toggleFold('look')">3D looks<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">How cells look in 3D.</p>
            <label class="nge-settings-toggle nge-settings-pick" title="How the cell under your mouse stands out in 3D. Saturate: the cell's colour turns richer and it is lit from within, so even a bright colour stands out. Spotlight: the cell turns a little richer and the other cells in 3D dim, so it stands out gently. Fade: the original look, the cell turns pale. Halo: a slim glowing line around its edges. Pulse: when you point at it, a ring of light runs out along it from your mouse, like a signal firing. Hologram: the cell turns into cyan light (or your pulse colour), glowing brightest at its edges, with a soft glow around it. Metallic: a dark, shiny cell with bright edges. None: nothing marks it. In 2D the cell keeps its own colour, at your Render opacity. Highlight on hover itself is switched on and off in the Render tab of the 3D layer.">
              <span class="nge-settings-toggle-label">3D Hover</span>
              <select v-model="draftHoverStyle" class="nge-sv-select">
                <option value="halo">Halo</option>
                <option value="saturate">Saturate</option>
                <option value="spotlight">Spotlight</option>
                <option value="fade">Fade (original)</option>
                <option value="pulse">Pulse</option>
                <option value="hologram">Hologram</option>
                <option value="metallic">Metallic</option>
                <option value="none">None</option>
              </select>
            </label>
            <label data-set="autoTurn" class="nge-settings-toggle" title="The 3D view turns slowly by itself, so you can see a cell from every side. It stops as soon as you turn the view yourself.">
              <input type="checkbox" v-model="draftAutoTurn" />
              <span class="nge-settings-toggle-label">Turn cells slowly</span>
            </label>
            <!-- Report 649 (Nseraf): a folder of 300 cells loaded every piece of
                 every cell, far outside the view too. -->
            <label data-set="meshViewOnly" class="nge-settings-toggle" title="When more than 8 cells are shown, only the parts of each cell inside the 3D view load. The rest loads when you turn or zoom to it. This helps with big folders of cells. When it is off, every cell loads whole, with the parts you can see first.">
              <input type="checkbox" v-model="draftMeshViewOnly" />
              <span class="nge-settings-toggle-label">3D in view only</span>
            </label>
            <div data-set="pulseColor" class="nge-settings-toggle nge-settings-pick nge-pulse-color" title="The color of the light that runs along the cell, with the Pulse look and with the P key.">
              <span class="nge-settings-toggle-label">Pulse color</span>
              <div class="nge-pulse-swatches">
                <button v-for="c in PULSE_COLORS" :key="c.value" type="button" class="nge-pulse-swatch"
                        :class="{ 'nge-pulse-swatch--own': !c.value, 'nge-pulse-swatch--on': draftPulseColor === c.value }"
                        :style="c.value ? { background: c.value } : undefined" :title="c.label" :aria-label="c.label"
                        @click="draftPulseColor = c.value"></button>
                <label class="nge-pulse-swatch nge-pulse-swatch--pick" :class="{ 'nge-pulse-swatch--on': isCustomPulseColor }"
                       :style="isCustomPulseColor ? { background: draftPulseColor } : undefined" title="Any colour">
                  <input type="color" :value="draftPulseColor || '#59d8ff'" @input="onPulseColorPick" />
                </label>
              </div>
            </div>
            <p data-set="pulseColor" class="nge-settings-hint nge-pulse-hint">Press <b>P</b> with your mouse over a cell in 3D to send a pulse along it, whichever look you choose.</p>
            <!-- Preferred colour families (Nseraf, report 359): cells only take
                 colours from the families switched on (util/color_families.ts). -->
            <div data-set="colorFamilies" class="nge-settings-toggle nge-settings-pick nge-pulse-color" title="Cells take their colors only from the families you switch on, so annotations in other colors stay easy to see. L picks new colors within them. None selected: all the colors.">
              <span class="nge-settings-toggle-label">Cell colors</span>
              <div class="nge-pulse-swatches">
                <button v-for="f in COLOR_FAMILIES" :key="f.id" type="button" class="nge-pulse-swatch nge-family-swatch"
                        :class="{ 'nge-pulse-swatch--on': draftColorFamilies.includes(f.id) }"
                        :style="{ background: f.swatch }" :title="f.label" :aria-label="f.label"
                        :aria-pressed="draftColorFamilies.includes(f.id)" @click="toggleFamily(f.id)"></button>
              </div>
            </div>
            <p data-set="colorFamilies" class="nge-settings-hint nge-pulse-hint">{{ draftColorFamilies.length ? 'Cells only take colors from the families switched on. L picks again within them.' : 'Switch on the color families you like, and cells only take those colors. None selected: all the colors.' }}</p>
            <label data-set="hidePumpkin" v-if="pumpkinSeason()" class="nge-settings-toggle" title="For Halloween, the Sandbox's starting cell wears a jack o' lantern over its cell body. Off: no pumpkin.">
              <input type="checkbox" v-model="draftPumpkin" />
              <span class="nge-settings-toggle-label">Show the Halloween pumpkin on the Sandbox cell</span>
            </label>
          </div>

          <div class="nge-settings-section nge-set-card--screen" :class="{ 'nge-set-folded': isFolded('screen') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('screen')" title="Fold or unfold this box" @click.prevent="toggleFold('screen')" @keydown.enter.prevent="toggleFold('screen')" @keydown.space.prevent="toggleFold('screen')">Screen<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">Celebrations, motion, and what else shows on screen.</p>
            <label data-set="cellCelebration" class="nge-settings-toggle" title="On: completing a cell or submitting a Quest brings up the congratulations, with confetti. Off: nothing comes up; the cell still shows as Proofread in its menu and in the segment list, and a Quest still counts.">
              <input type="checkbox" v-model="draftCellCelebration" />
              <span class="nge-settings-toggle-label">Cell &amp; Quest celebration</span>
            </label>
            <label data-set="achievementCelebration" class="nge-settings-toggle" title="On: an achievement you earn comes up as a card in the middle of the screen, with confetti. Off: nothing comes up; it is still in your Trophy Case and in the bell.">
              <input type="checkbox" v-model="draftAchievementCelebration" />
              <span class="nge-settings-toggle-label">Achievement celebration</span>
            </label>
            <label data-set="notifCategories" class="nge-settings-toggle" title="Off: every notification in one list. On: tabs in the bell, My Pyr for what was sent to you and Pyr Updates for what went to everyone (and Admin, for admins).">
              <input type="checkbox" v-model="draftNotifCategories" />
              <span class="nge-settings-toggle-label">Organize my notifications into categories</span>
            </label>
            <label data-set="showDailyDigest" class="nge-settings-toggle" title="Today in Pyr is the short note each afternoon on what changed in Pyr that day. Off: it no longer comes to your bell. Other announcements still do.">
              <input type="checkbox" v-model="draftDailyDigest" />
              <span class="nge-settings-toggle-label">Show Today in Pyr daily updates</span>
            </label>
            <label data-set="pointParticles" class="nge-settings-toggle" title="On: a small burst of particles where your point lands, when you place a Highlight, Tag, cut, merge or Find Path point. Off: the points go down with no particles.">
              <input type="checkbox" v-model="draftParticles" />
              <span class="nge-settings-toggle-label">Particles</span>
            </label>
            <label data-set="hideTurkey" v-if="turkeySeason()" class="nge-settings-toggle" title="For Thanksgiving week, now and then a turkey walks along the bottom of the screen, stops to gobble, and walks off. Click it to make it hop. Off: no turkey. The turkey button by the chat box turns him off and on too. Calm screen keeps him away.">
              <input type="checkbox" v-model="draftTurkey" />
              <span class="nge-settings-toggle-label">Show the Thanksgiving turkey</span>
            </label>
            <label data-set="hideLights" v-if="holidaySeason()" class="nge-settings-toggle" title="In December, a string of colored lights hangs along the top bar and twinkles. It never blocks a click. Off: no lights. Calm screen keeps them lit but still.">
              <input type="checkbox" v-model="draftLights" />
              <span class="nge-settings-toggle-label">Holiday lights</span>
            </label>
            <label data-set="hideLeaves" v-if="leavesSeason()" class="nge-settings-toggle" title="In the fall, now and then a few autumn leaves drift down from the top of the screen. They never block a click. Off: no leaves. The leaf button by the chat box turns them off and on too. Calm screen keeps them away.">
              <input type="checkbox" v-model="draftLeaves" />
              <span class="nge-settings-toggle-label">Falling leaves</span>
            </label>
            <label data-set="calmScreen" class="nge-settings-toggle" title="Stops the animations and takes away the glows around text, buttons and panels, for a quieter screen. The cells and the 3D view stay as they are. A few small animations follow after a reload.">
              <input type="checkbox" v-model="draftCalm" />
              <span class="nge-settings-toggle-label">Calm screen: no animations or glows</span>
            </label>
            <label data-set="cursorXL" class="nge-settings-toggle" title="A bigger target cursor over the 2D and 3D views, easier to find on a large screen.">
              <input type="checkbox" v-model="draftCursorXL" />
              <span class="nge-settings-toggle-label">Extra large cursor</span>
            </label>
            <label data-set="largeText" class="nge-settings-toggle" title="Makes the text in Pyr's windows (your profile, Settings, the Cell Library, the bell, the leaderboard) and in the layer side panel a fifth bigger, with everything around it, so it is easier to read. The 2D and 3D views stay as they are.">
              <input type="checkbox" v-model="draftLargeText" />
              <span class="nge-settings-toggle-label">Large text</span>
            </label>
            <label data-set="hideTopBar" class="nge-settings-toggle" title="The top bar tucks away, so the views get the whole window. Move the mouse to the top edge to bring it back, or press the \ key. Your unread notifications show as a small bell in the corner of the 3D view. It stays put on a touch screen, during a tutorial, and while new icons are still arriving.">
              <input type="checkbox" v-model="draftHideTopBar" />
              <span class="nge-settings-toggle-label">Magic Top Bar</span>
            </label>
            <label data-set="segShowId" class="nge-settings-toggle" title="A cell with a cell type shows the type in the segment list. On: its segment ID is written under the type too. Off: the type alone; the ID is in the hover tip and on the copy button.">
              <input type="checkbox" v-model="draftSegShowId" />
              <span class="nge-settings-toggle-label">Show the segment ID under a cell's label</span>
            </label>
            <label data-set="hideRadio" class="nge-settings-toggle" title="The speaker in the bottom right corner plays EyeWire Radio. Off: no speaker.">
              <input type="checkbox" v-model="draftShowRadio" />
              <span class="nge-settings-toggle-label">Show the sound icon (EyeWire Radio)</span>
            </label>
            <label data-set="hidePlayButton" class="nge-settings-toggle" title="The Play button at the top left of the 2D view: Pyr teleports you to a cell to work on. Off: the 2D view stays clear, and you start playing from the Cell Library instead.">
              <input type="checkbox" v-model="draftShowPlay" />
              <span class="nge-settings-toggle-label">Play button on the 2D view</span>
            </label>
          </div>

        </div>
        <div class="nge-set-col nge-set-col--viewer">
          <div class="nge-set-col-head"><span class="nge-set-col-title">Viewer</span><span class="nge-set-col-sub">how it works</span></div>
          <!-- Quick merge with M (Ames 2026-11-04: "control click two of them
               and then press M"). Off by default while it is tried. -->
          <div class="nge-settings-section nge-set-card--editing" :class="{ 'nge-set-folded': isFolded('editing') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('editing')" title="Fold or unfold this box" @click.prevent="toggleFold('editing')" @keydown.enter.prevent="toggleFold('editing')" @keydown.space.prevent="toggleFold('editing')">Merging<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">How the M key merges, and which key adds a layer.</p>
            <label data-set="quickMergeKey" class="nge-settings-toggle" title="Point at one piece and press M, then point at the other piece and press M: the two are merged where you pointed. Works in 2D and 3D. M on empty space sends any merges waiting, or closes merge. Off: M only opens and closes merge.">
              <input type="checkbox" v-model="draftQuickMerge" />
              <span class="nge-settings-toggle-label">Quick merge: point at two pieces and press M on each</span>
            </label>
            <!-- Nseraf, report 516: N sits next to M and kept adding layers. -->
            <label data-set="newLayerKey" class="nge-settings-hint" for="nge-new-layer-key" style="display:block;margin-top:10px">The key that adds a new layer.</label>
            <select id="nge-new-layer-key" data-set="newLayerKey" v-model="draftNewLayerKey" class="nge-sv-select" title="Ctrl+N opens a new browser window, so it cannot be used here.">
              <option value="shift">Shift+N</option>
              <option value="n">N</option>
              <option value="alt">{{ isMacKeys ? 'Option+N' : 'Alt+N' }}</option>
              <option value="off">No key (use the + by the layer tabs)</option>
            </select>
          </div>

          <!-- Highlight mode's own choices (Ames 2026-12-05: "it's the highlight box"). -->
          <div class="nge-settings-section nge-set-card--highlight" :class="{ 'nge-set-folded': isFolded('highlight') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('highlight')" title="Fold or unfold this box" @click.prevent="toggleFold('highlight')" @keydown.enter.prevent="toggleFold('highlight')" @keydown.space.prevent="toggleFold('highlight')">Highlight<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">What the Highlight box offers.</p>
            <label data-set="highlightPoint" class="nge-settings-toggle" title="On: the Highlight box's Click row has a Point button, and each click drops a point in the color you picked, with no colored stretch. Off: Two points, Chain and One click only. On MEC, Point is always there.">
              <input type="checkbox" v-model="draftHighlightPoint" />
              <span class="nge-settings-toggle-label">Point button in the Click row</span>
            </label>
          </div>

          <div class="nge-settings-section nge-set-card--jump" :class="{ 'nge-set-folded': isFolded('jump') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('jump')" title="Fold or unfold this box" @click.prevent="toggleFold('jump')" @keydown.enter.prevent="toggleFold('jump')" @keydown.space.prevent="toggleFold('jump')">Jumping and views<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">What happens when you jump to a cell or come back.</p>
            <label data-set="jumpAddsToView" class="nge-settings-toggle" title="Off: a jump shows only the cell you jumped to. On: each jump adds its cell to the ones already in your view.">
              <input type="checkbox" v-model="draftJumpAdds" />
              <span class="nge-settings-toggle-label">Jumping to a cell adds it to my view (off: it replaces my view)</span>
            </label>
            <label data-set="retinaAnnotationLayers" class="nge-settings-toggle" title="Off: a Retina cell you claim opens with one Checked Highlight layer, and the Annotation layers button in the Cell Library adds the rest. On: every Retina claim opens with all of them.">
              <input type="checkbox" v-model="draftRetinaAnnot" />
              <span class="nge-settings-toggle-label">Claiming a Retina cell adds the annotation layers (Soma, True End, Can't Fix, Hits Edge, Notes). Cilia Quests always have their annotations.</span>
            </label>
            <button type="button" data-set="retinaAnnotationLayers" class="nge-set-retina-ask" @click="askRetinaAgain">Show the Retina question again</button>
            <label data-set="keepDisplayOnJump" class="nge-settings-toggle">
              <input type="checkbox" v-model="draftKeepDisplay" />
              <span class="nge-settings-toggle-label">Keep my display settings (opacity, layout, highlight on hover) when jumping to cells</span>
            </label>
            <label data-set="offerViewRestore" class="nge-settings-toggle" title="Your view is saved as you work. Opening Pyr from its plain address brings it back by itself. Off: Pyr opens on the dataset's starting view. Never on the Sandbox.">
              <input type="checkbox" v-model="draftOfferRestore" />
              <span class="nge-settings-toggle-label">Open where I left off when I open Pyr</span>
            </label>
            <label data-set="cellLibraryStartTab" class="nge-settings-toggle nge-settings-pick" title="The tab the Cell Library shows first each time you open it. Shift+L opens and closes the library.">
              <span class="nge-settings-toggle-label">Cell Library opens on</span>
              <select v-model="draftLibraryTab" class="nge-sv-select">
                <option value="mine">My Cells</option>
                <option value="available">Available</option>
                <option value="claimed">Claimed</option>
                <option value="all">All</option>
                <option value="help">Help</option>
                <option value="links">My Links</option>
              </select>
            </label>
          </div>

          <div class="nge-settings-section nge-set-card--images" :class="{ 'nge-set-folded': isFolded('images') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('images')" title="Fold or unfold this box" @click.prevent="toggleFold('images')" @keydown.enter.prevent="toggleFold('images')" @keydown.space.prevent="toggleFold('images')">2D images<span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <p class="nge-settings-hint">How sharp the 2D images are, and where they load from.</p>
            <label data-set="imageDetail" class="nge-settings-toggle nge-settings-pick" title="How sharp the 2D images are drawn. Half loads about a quarter of the data and Quarter about a sixteenth, so they load much faster on a slow connection, but the images stay that blurry until you set Full again.">
              <span class="nge-settings-toggle-label">2D image detail</span>
              <select v-model.number="draftImageDetail" class="nge-sv-select">
                <option :value="1">Full (sharpest)</option>
                <option :value="2">Half (faster loading)</option>
                <option :value="4">Quarter (fastest, blurry)</option>
              </select>
            </label>
            <label v-if="hereDataset()" data-set="imageDetail" class="nge-settings-toggle nge-settings-pick" title="A different 2D detail just for this dataset. It switches by itself when you change datasets, for example Half on a big dataset and Full on another. Set it for other datasets below.">
              <span class="nge-settings-toggle-label">On {{ hereDatasetLabel }}</span>
              <select v-model.number="draftDetailBy[hereDataset()]" class="nge-sv-select">
                <option :value="0">Same as above</option>
                <option :value="1">Full (sharpest)</option>
                <option :value="2">Half (faster loading)</option>
                <option :value="4">Quarter (fastest, blurry)</option>
              </select>
            </label>
            <button type="button" class="nge-settings-link nge-detail-others-btn" :aria-expanded="detailOthersOpen ? 'true' : 'false'" @click="detailOthersOpen = !detailOthersOpen">
              {{ detailOthersOpen ? 'Hide other datasets' : 'Set it for other datasets' }}<template v-if="!detailOthersOpen && detailsSetElsewhere"> ({{ detailsSetElsewhere }} set)</template> {{ detailOthersOpen ? '▴' : '▾' }}
            </button>
            <div v-if="detailOthersOpen" class="nge-detail-others">
              <label v-for="r in otherDetailDatasets" :key="r.key" data-set="imageDetail" class="nge-settings-toggle nge-settings-pick">
                <span class="nge-settings-toggle-label">{{ r.label }}</span>
                <select :value="draftDetailBy[r.key] || 0" class="nge-sv-select" @change="setDetailFor(r.key, $event)">
                  <option :value="0">Same as above</option>
                  <option :value="1">Full (sharpest)</option>
                  <option :value="2">Half (faster loading)</option>
                  <option :value="4">Quarter (fastest, blurry)</option>
                </select>
              </label>
            </div>
            <label data-set="imageSource" class="nge-settings-toggle nge-settings-pick" title="Where the 2D images come from. Copies hosted in Asia exist for EyeWire II Retina, MEC and the Sandbox; other datasets always load from the Americas. Automatic times both copies once and uses the faster one for you. Shared links and saved views open on your choice.">
              <span class="nge-settings-toggle-label">2D images load from</span>
              <select v-model="draftImageSource" class="nge-sv-select">
                <option value="auto">Automatic ({{ autoImageRegion }})</option>
                <option value="americas">Americas</option>
                <option value="asia">Asia</option>
              </select>
            </label>
          </div>

          <!-- Everything that brings back neuroglancer's own way of working, in
               one place for players who know it from before (Ames 2026-10-25).
               Took over the Advanced card. Named Neuroglancer, with an (i)
               saying what that is (Ames 2026-10-25). -->
          <div class="nge-settings-section nge-set-card--classic" :class="{ 'nge-set-folded': isFolded('classic') }">
            <label class="nge-settings-label nge-set-fold" role="button" tabindex="0" :aria-expanded="!isFolded('classic')" title="Fold or unfold this box" @click.prevent="toggleFold('classic')" @keydown.enter.prevent="toggleFold('classic')" @keydown.space.prevent="toggleFold('classic')">Neuroglancer<button type="button" class="nge-set-info" :class="{ 'nge-set-info--on': ngInfoOpen }" aria-label="What is neuroglancer?" :aria-expanded="ngInfoOpen" title="What is neuroglancer?" @click.stop.prevent="ngInfoOpen = !ngInfoOpen" @keydown.enter.stop @keydown.space.stop>i</button><span class="nge-set-fold-chev" aria-hidden="true">▾</span></label>
            <div v-if="ngInfoOpen" class="nge-set-info-pop" role="dialog" aria-label="What is neuroglancer?" @click.stop>
              <button type="button" class="nge-set-info-x" aria-label="Close" @click="ngInfoOpen = false">×</button>
              <p class="nge-set-info-title">What is neuroglancer?</p>
              <p>Neuroglancer is a connectomics proofreading platform made by Google that Pyr is built on. It draws the 2D images and the 3D cells you work on. Scientists also use it (without the fancy Pyr interface).</p>
              <p>Settings here bring back its original, and dare we say unintuitive, user interface elements. This section brings back legacy neuroglancer elements and advanced settings.</p>
            </div>
            <p class="nge-settings-hint">Neuroglancer's own controls and panels.</p>
            <label data-set="annotationGems" class="nge-settings-toggle">
              <input type="checkbox" v-model="draftAnnotationGems" />
              <span class="nge-settings-toggle-label">Show point annotations as Pyr gems in 3D</span>
            </label>
            <label data-set="classicLayerClicks" class="nge-settings-toggle" title="Off: a click on a layer tab, or its number key (1 to 9), makes it the active layer; a right click, or Shift + the number, hides or shows it. On: a click or the number hides or shows it, as in neuroglancer, and Shift + the number makes it the active layer.">
              <input type="checkbox" v-model="draftClassicLayers" />
              <span class="nge-settings-toggle-label">Classic Layers (Click to hide)</span>
            </label>
            <label data-set="layerHideButton" class="nge-settings-toggle" title="Off: a layer tab has one x, which closes the layer (Ctrl+Z brings it back). On: neuroglancer's two buttons, an x that hides the layer in the side panel's layer list, and a bin that deletes it.">
              <input type="checkbox" v-model="draftLayerHide" />
              <span class="nge-settings-toggle-label">Classic layer tab buttons (x hides to the side panel, bin deletes)</span>
            </label>
            <label data-set="imageLayerPanel" class="nge-settings-toggle" title="Off: clicking the 2D EM layer's tab shows or hides the 2D view. On: it opens the layer's side panel (Source, Rendering, Annotations), as in neuroglancer.">
              <input type="checkbox" v-model="draftImageLayerPanel" />
              <span class="nge-settings-toggle-label">Clicking the 2D image layer opens its side panel</span>
            </label>
            <label data-set="showAnnotationSetupTabs" class="nge-settings-toggle">
              <input type="checkbox" v-model="draftAnnotationSetupTabs" />
              <span class="nge-settings-toggle-label">Show Source and Rendering tabs on annotation layers</span>
            </label>
            <label data-set="showSegSetupTabs" class="nge-settings-toggle" title="Segmentation layers open on Segments. Turn this on to also see their Source and Graph tabs. Takes effect when the page reloads.">
              <input type="checkbox" v-model="draftSegSetupTabs" />
              <span class="nge-settings-toggle-label">Show Source and Graph tabs on segmentation layers</span>
            </label>
            <label data-set="showNgControlsButton" class="nge-settings-toggle" title="The round (?) button at the top right of the viewer opens neuroglancer's own list of keyboard and mouse controls. Many of them are out of date and do not match Pyr. For Pyr's own keys, open Keyboard shortcuts in the menu at the top right, or press Ctrl+K and type keys.">
              <input type="checkbox" v-model="draftShowNgControls" />
              <span class="nge-settings-toggle-label">Show the neuroglancer controls button (?)</span>
            </label>
            <label data-set="showXyzCorner" class="nge-settings-toggle" title="The x y z letters in the top left of each view. Point at them for neuroglancer's scale and depth panel.">
              <input type="checkbox" v-model="draftShowXyz" />
              <span class="nge-settings-toggle-label">xyz top left</span>
            </label>
            <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap:8px;">
              <button class="nge-settings-advanced-btn" @click="openNgSettings">⚙ Viewer Settings</button>
              <button class="nge-settings-advanced-btn" @click="openJsonEditor">{} Edit JSON State</button>
              <button class="nge-settings-advanced-btn" @click="toggleLayerListPanel">☰ Layer List Panel</button>
              <button class="nge-settings-advanced-btn" @click="toggleSelectionDetails">◫ Selection Details</button>
            </div>
            <div style="height: 4px;"></div>
            <!-- Logins management -->
            <div v-if="loginStore.sessions.length > 0" style="margin-top: 10px;">
              <p class="nge-settings-hint">Active logins:</p>
              <div v-for="session in loginStore.sessions" :key="session.hostname" class="nge-settings-login-row">
                <div class="nge-settings-login-info">
                  <span class="nge-settings-login-email">{{ session.email || 'Unknown' }}</span>
                  <span class="nge-settings-login-host">{{ session.hostname }}</span>
                </div>
                <button class="nge-settings-logout-btn" @click="logoutSession(session)">Logout</button>
              </div>
            </div>
          </div>

        </div>

      </div>
      </div>

      <!-- Pinned footer: moved OUT of .nge-settings-content so Save stays
           reachable on short screens. Previously it scrolled with the body,
           and on a small laptop the whole panel simply overflowed the viewport
           with no scrollbar, putting Save off-screen entirely. -->
      <div class="nge-settings-actions">
        <button class="nge-settings-save" @click="handleSave">
          <span v-if="saved">✓ Saved!</span>
          <span v-else>Save</span>
        </button>
        <button v-if="!props.embedded" class="nge-settings-cancel" @click="emit('hide')">Cancel</button>
      </div>
      <div class="nge-settings-reset-row">
        <button class="nge-settings-reset" type="button" @click="confirmReset = true">Restore all settings to default</button>
      </div>

      <Teleport to="body">
        <div v-if="confirmReset" class="nge-settings-reset-backdrop" @click.self="!resetting && (confirmReset = false)">
          <div class="nge-settings-reset-dlg" role="alertdialog" aria-modal="true" aria-labelledby="nge-reset-title" aria-describedby="nge-reset-what">
            <div id="nge-reset-title" class="nge-settings-reset-title">⚠ Restore all settings to default?</div>
            <div id="nge-reset-what" class="nge-settings-reset-text">
              <p>Every setting goes back to how Pyr starts, on this computer and on your account, so on your other computers too. This includes:</p>
              <ul>
                <li>your toolbar icons and their order</li>
                <li>chat, music and notification choices</li>
                <li>your Highlight colors</li>
                <li>viewer settings and 2D image detail</li>
                <li>extra datasets you turned on, and your own start views</li>
              </ul>
              <p>Your flag, your bio, your cells and your progress are not touched. Pyr reloads afterwards. This cannot be undone.</p>
            </div>
            <div v-if="resetError" class="nge-settings-reset-error">{{ resetError }}</div>
            <div class="nge-settings-reset-btns">
              <button class="nge-settings-cancel" type="button" :disabled="resetting" @click="confirmReset = false">Keep my settings</button>
              <button class="nge-settings-reset nge-settings-reset--go" type="button" :disabled="resetting" @click="restoreDefaults">
                {{ resetting ? 'Restoring…' : 'Restore defaults' }}
              </button>
            </div>
          </div>
        </div>
      </Teleport>

    </div>
  </component>
</template>

<style scoped>
/* 2D detail for each dataset (Ames 2026-11-21) */
.nge-detail-others-btn { display: block; margin: 2px 0 6px; padding: 2px 0; background: none; border: 0; cursor: pointer;
  font: inherit; font-size: 0.9em; color: #7fd4ff; text-decoration: underline; text-underline-offset: 2px; }
.nge-detail-others-btn:hover { color: #a9e3ff; }
.nge-detail-others { margin: 0 0 8px 10px; padding-left: 10px; border-left: 2px solid rgba(127, 212, 255, 0.25); }
.nge-settings-modal {
  font-size: 0.9em;
}

/* ── Sci-fi materialize (shared pattern) ── */
.nge-settings-modal :deep(.nge-overlay) {
  overflow: hidden;
  animation: ngeSettingsMaterialize 0.52s cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* Scanline removed — holographic border glow handled by ModalOverlay */

.nge-set-retina-ask {
  align-self: flex-start; margin: -2px 0 6px 26px; padding: 0; border: 0; background: none; cursor: pointer;
  font: inherit; font-size: 12px; color: #8fd0ff; text-decoration: underline; text-underline-offset: 2px;
}
.nge-set-retina-ask:hover { color: #c4e6ff; }
.nge-set-card--flash { animation: ngeSetFlash 2.4s ease-out; }
@keyframes ngeSetFlash {
  0%, 30% { box-shadow: 0 0 0 2px #4aa8ff, 0 0 26px rgba(74, 168, 255, 0.55); }
  100% { box-shadow: 0 0 0 0 rgba(74, 168, 255, 0); }
}
@media (prefers-reduced-motion: reduce) { .nge-set-card--flash { animation: none; box-shadow: 0 0 0 2px #4aa8ff; } }
@keyframes ngeSettingsMaterialize {
  0% {
    opacity: 0; transform: translate(-50%, -50%) translateY(14px) scale(0.96);
    filter: blur(10px) brightness(2.5);
    box-shadow: 0 0 80px rgba(0, 180, 255, 0.5), 0 0 160px rgba(0, 180, 255, 0.15);
  }
  30% {
    opacity: 0.8; transform: translate(-50%, -50%);
    filter: blur(1px) brightness(1.2);
    box-shadow: 0 0 30px rgba(0, 180, 255, 0.15);
  }
  60% {
    opacity: 1; transform: translate(-50%, -50%) scale(0.998);
    filter: blur(0) brightness(1.05);
  }
  100% {
    opacity: 1; transform: translate(-50%, -50%);
    filter: blur(0) brightness(1); box-shadow: none;
  }
}

/* (scanline keyframe removed — using ModalOverlay holographic effects) */

/* ── Shell ── */
.nge-settings-shell {
  display: flex;
  flex-direction: column;
  /* Room for the sidebar beside the column (player report #594). A fixed
     height, so the window does not jump in size while a search narrows it. */
  width: 1000px;
  height: 820px;
  /* Never exceed the viewport. Without this the panel grew to its natural
     height and simply ran off the bottom of a small laptop screen, taking the
     Save button with it. */
  max-width: calc(100 * var(--nge-vw, 1vw) - 24px);
  max-height: calc(100 * var(--nge-vh, 1vh) - 32px);
}

/* Embedded in the profile's Settings tab: the profile shell owns size and
   scrolling, so the panel just fills the tab body. */
.nge-settings-embedded {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.nge-settings-shell--embedded {
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  flex: 1;
  min-height: 0;
}

.nge-settings-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 16px 10px;
  flex-shrink: 0;
  border-bottom: 1px solid rgba(255,255,255,0.07);
}

.nge-settings-title {
  font-size: 1.35em;
  font-weight: 600;
  color: #e0e0e0;
}

.nge-settings-exit {
  background: none;
  border: none;
  color: #aaa;
  font-size: 1.6em;
  cursor: pointer;
  line-height: 1;
  padding: 0;
}

.nge-settings-exit:hover { color: #fff; }

/* ── Body: the sidebar beside the scrolling column (player report #594) ── */
.nge-settings-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  /* The sidebar sits right beside the column, the two centered together
     (Ames 2026-11-20: the gap between them was too wide). */
  justify-content: center;
}
.nge-set-nav {
  flex: 0 0 236px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 16px 10px 12px 14px;
  border-right: 1px solid rgba(126, 202, 255, 0.14);
  background: rgba(6, 10, 22, 0.35);
}
.nge-set-search {
  box-sizing: border-box;
  width: 100%;
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid rgba(74, 158, 255, 0.25);
  background: rgba(8, 14, 28, 0.8);
  color: #e0e8f5;
  font: inherit;
  font-size: 15px;
  color-scheme: dark;
}
.nge-set-search::placeholder { color: rgba(160, 185, 220, 0.55); }
.nge-set-search:focus { outline: none; border-color: rgba(74, 158, 255, 0.65); }
.nge-set-nav-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}
.nge-set-nav-cat {
  margin: 14px 0 5px 8px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: rgba(126, 232, 255, 0.75);
}
.nge-set-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-left: 2px solid transparent;
  border-radius: 0 6px 6px 0;
  background: none;
  color: #b4c5dc;
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;
}
.nge-set-nav-item:hover:not(:disabled) { background: rgba(74, 158, 255, 0.08); color: #dce8f8; }
.nge-set-nav-item:focus-visible { outline: 1px solid rgba(74, 158, 255, 0.7); outline-offset: -1px; }
.nge-set-nav-item.is-current,
.nge-set-nav-item.is-active { border-left-color: #4a9eff; background: rgba(74, 158, 255, 0.14); color: #fff; }
.nge-set-nav-item:disabled { opacity: 0.45; cursor: default; }
.nge-set-nav-num { font-size: 11.5px; color: #4a9eff; min-width: 16px; font-variant-numeric: tabular-nums; }
.nge-set-nav-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nge-set-nav-count {
  margin-left: auto;
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(74, 158, 255, 0.18);
  color: #cfe3ff;
  font-size: 12.5px;
  text-align: center;
}
/* Rows a search or Changed leaves out. */
.nge-settings-content [data-nge-hide] { display: none !important; }
.nge-set-nomatch { color: #9fb3cc; font-size: 14px; text-align: center; margin: 40px auto 0; }
.nge-set-nomatch-clear {
  display: block; margin: 10px auto 0; padding: 6px 14px; border-radius: 6px; cursor: pointer;
  border: 1px solid rgba(74, 158, 255, 0.4); background: rgba(74, 158, 255, 0.1); color: #cfe3ff; font: inherit; font-size: 13px;
}
.nge-set-nomatch-clear:hover { background: rgba(74, 158, 255, 0.2); }

/* Phones: the sidebar becomes a row of chips above the column. */
@media (max-width: 760px) {
  .nge-settings-body { flex-direction: column; }
  .nge-set-nav {
    flex: 0 0 auto;
    padding: 10px 12px 8px;
    border-right: 0;
    border-bottom: 1px solid rgba(126, 202, 255, 0.14);
  }
  .nge-set-nav-list {
    flex-direction: row;
    gap: 6px;
    overflow-x: auto;
    overflow-y: hidden;
    padding-bottom: 2px;
  }
  .nge-set-nav-cat { display: none !important; }
  .nge-set-nav-item {
    flex: 0 0 auto;
    width: auto;
    padding: 5px 11px;
    border: 1px solid rgba(74, 158, 255, 0.25);
    border-radius: 999px;
    white-space: nowrap;
  }
  .nge-set-nav-item.is-current,
  .nge-set-nav-item.is-active { border-color: #4a9eff; }
  .nge-set-nav-num { display: none; }
  .nge-set-nav-count { margin-left: 4px; }
}

/* ── Content ── */
.nge-settings-content {
  padding: 20px 22px 12px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  counter-reset: nge-set-card;
  /* The scrolling region. `min-height: 0` is required: a flex child defaults to
     min-height:auto, which refuses to shrink below its content and would keep
     the panel taller than the viewport no matter the max-height above. */
  flex: 0 1 820px;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  /* All the text a little larger (Ames 2026-11-20: "the text in general is small"). */
  font-size: 1.12em;
  background:
    radial-gradient(ellipse at 50% 0%, rgba(74, 158, 255, 0.07), transparent 60%),
    repeating-linear-gradient(0deg, rgba(126, 202, 255, 0.025) 0 1px, transparent 1px 28px),
    repeating-linear-gradient(90deg, rgba(126, 202, 255, 0.025) 0 1px, transparent 1px 28px);
}
/* One column, centered in the space beside the sidebar. */
.nge-settings-content > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 760px;
  margin-left: auto;
  margin-right: auto;
  flex-shrink: 0;
}
@media (max-width: 760px) {
  .nge-settings-content { padding: 14px 12px 10px; } 
  .nge-settings-content { flex: 1 1 auto; }
}

.nge-settings-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nge-settings-label {
  font-size: 0.88em;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #999;
  font-weight: 600;
}

.nge-settings-hint {
  font-size: 0.78em;
  color: #666;
  margin: 0 0 4px;
}

.nge-settings-input {
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.14);
  border-radius: 6px;
  color: #e0e0e0;
  font-size: 1.5em;
  padding: 6px 10px;
  width: 80px;
  outline: none;
  text-align: center;
}

.nge-settings-input:focus {
  border-color: rgba(74,158,255,0.5);
}

/* Quick-pick flag buttons */
.nge-settings-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.nge-settings-flag-btn {
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 6px;
  font-size: 1.3em;
  padding: 4px 6px;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s, transform 0.12s;
  line-height: 1;
}

.nge-settings-flag-btn:hover {
  background: rgba(255,255,255,0.12);
  transform: scale(1.15);
}

.nge-settings-flag-btn--active {
  border-color: rgba(74,158,255,0.65);
  background: rgba(74,158,255,0.12);
}

/* ── Country dropdown ── */
.nge-settings-country-wrap {
  position: relative;
  width: 100%;
  max-width: 360px;
}

.nge-settings-country-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.14);
  border-radius: 6px;
  color: #e0e0e0;
  font-size: 0.95em;
  padding: 8px 10px;
  cursor: pointer;
  outline: none;
  text-align: left;
}

.nge-settings-country-btn:hover {
  border-color: rgba(74,158,255,0.45);
}

.nge-settings-country-flag-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  flex-shrink: 0;
}

.nge-settings-country-flag-img {
  width: 24px;
  height: 18px;
  object-fit: cover;
  border-radius: 2px;
}

.nge-settings-country-flag-img--logo {
  width: 22px;
  height: 22px;
  object-fit: contain;
  border-radius: 0;
}

.nge-settings-country-flag-placeholder {
  font-size: 1.2em;
  opacity: 0.5;
}

.nge-settings-country-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nge-settings-country-caret {
  color: #aaa;
  font-size: 0.85em;
  flex-shrink: 0;
}

/* Dropdown — white background per user spec */
.nge-settings-country-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: 200;
  background: #ffffff;
  border: 1px solid rgba(0,0,0,0.18);
  border-radius: 8px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.35);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.nge-settings-country-search {
  background: #ffffff;
  color: #222;
  border: none;
  border-bottom: 1px solid rgba(0,0,0,0.1);
  padding: 8px 10px;
  font-size: 0.95em;
  outline: none;
  width: 100%;
  box-sizing: border-box;
}

.nge-settings-country-search::placeholder { color: #888; }

.nge-settings-country-list {
  max-height: 280px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(0,0,0,0.25) #fff;
}

.nge-settings-country-list::-webkit-scrollbar { width: 6px; }
.nge-settings-country-list::-webkit-scrollbar-track { background: #f4f4f4; }
.nge-settings-country-list::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.25); border-radius: 3px; }

.nge-settings-country-opt {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  background: #ffffff;
  border: none;
  color: #222;
  font-size: 0.92em;
  padding: 7px 12px;
  cursor: pointer;
  text-align: left;
}

.nge-settings-country-opt:hover {
  background: rgba(74,158,255,0.12);
}

.nge-settings-country-opt--active {
  background: rgba(74,158,255,0.18);
  font-weight: 600;
}

.nge-settings-country-opt-flag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  flex-shrink: 0;
}

.nge-settings-country-opt-name { flex: 1; }

.nge-settings-country-empty {
  padding: 10px 12px;
  color: #888;
  font-size: 0.88em;
  text-align: center;
}

/* Bio textarea */
.nge-settings-textarea {
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.14);
  border-radius: 6px;
  color: #e0e0e0;
  font-size: 0.92em;
  padding: 8px 10px;
  resize: vertical;
  font-family: inherit;
  outline: none;
  line-height: 1.5;
}

.nge-settings-textarea:focus {
  border-color: rgba(74,158,255,0.5);
}

.nge-settings-charcount {
  font-size: 0.72em;
  color: #666;
  text-align: right;
}

.nge-settings-charcount--warn { color: #e09050; }

/* Action buttons */
.nge-settings-actions {
  display: flex;
  gap: 10px;
  /* Pinned footer — never scrolls away, never shrinks. */
  flex-shrink: 0;
  padding: 12px 22px 18px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  background: inherit;
}

.nge-settings-save {
  flex: 1;
  padding: 8px 0;
  background: rgba(74,158,255,0.18);
  border: 1px solid rgba(74,158,255,0.4);
  border-radius: 6px;
  color: rgba(160,220,255,0.95);
  font-size: 0.9em;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
}

.nge-settings-save:hover {
  background: rgba(74,158,255,0.28);
}

.nge-settings-cancel {
  padding: 8px 18px;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.14);
  border-radius: 6px;
  color: #888;
  font-size: 0.9em;
  cursor: pointer;
  transition: background 0.15s;
}

.nge-settings-cancel:hover {
  background: rgba(255,255,255,0.1);
  color: #ccc;
}

.nge-settings-advanced-btn {
  padding: 7px 14px;
  background: rgba(255,255,255,0.04);
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 6px;
  color: #888;
  font-size: 0.82em;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  flex: 1;
}
.nge-settings-advanced-btn:hover {
  background: rgba(74,158,255,0.08);
  color: #bbc;
  border-color: rgba(74,158,255,0.25);
}

.nge-settings-login-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  background: rgba(255,255,255,0.02);
  border: 1px solid rgba(255,255,255,0.05);
  border-radius: 6px;
  margin-bottom: 4px;
}
.nge-settings-login-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.nge-settings-login-email {
  font-size: 0.78em;
  color: #aab;
}
.nge-settings-login-host {
  font-size: 0.68em;
  color: #667;
}
.nge-settings-logout-btn {
  font-size: 0.65em;
  padding: 2px 10px;
  background: rgba(200, 60, 60, 0.12);
  border: 1px solid rgba(200, 60, 60, 0.25);
  color: rgba(220, 100, 100, 0.8);
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.nge-settings-logout-btn:hover {
  background: rgba(200, 60, 60, 0.2);
  border-color: rgba(200, 60, 60, 0.4);
  color: rgba(240, 120, 120, 0.95);
}

/* Toolbar customization */
.nge-settings-toolbar-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.nge-settings-toolbar-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  color: #667;
  font-family: inherit;
  font-size: 0.82em;
  cursor: pointer;
  transition: all 0.12s;
  opacity: 0.5;
}

.nge-settings-toolbar-item:hover {
  opacity: 0.8;
  background: rgba(255, 255, 255, 0.06);
}

.nge-settings-toolbar-item--active {
  opacity: 1;
  border-color: rgba(74, 158, 255, 0.35);
  background: rgba(74, 158, 255, 0.08);
  color: #acd;
}

.nge-settings-toolbar-emoji {
  /* SVG icons use 1em sizing, so `font-size` here controls render size.
     14px matches the original Settings list density; the actual top
     bar uses 18px. */
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
}

.nge-settings-toolbar-icon-img {
  width: 16px;
  height: 16px;
  object-fit: contain;
  vertical-align: middle;
}

.nge-settings-toolbar-label {
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* No pill is ever wider than the panel it sits in. */
.nge-settings-toolbar-item { max-width: 100%; min-width: 0; }

.nge-settings-toolbar-reset {
  margin-top: 6px;
  background: none;
  border: none;
  color: #556;
  font-size: 0.72em;
  font-family: inherit;
  cursor: pointer;
  padding: 2px 0;
  transition: color 0.12s;
}
.nge-settings-toolbar-reset:hover { color: #889; }

/* Username field */
.nge-settings-username-display {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 360px;
  padding: 8px 12px;
  background: rgba(0, 0, 0, 0.28);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 6px;
}
.nge-settings-username-current {
  color: #e0e0e0;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 0.95em;
}
.nge-settings-username-current--empty {
  color: rgba(150, 175, 215, 0.6);
  font-style: normal;
}
/* Inside the read-only display the button sits inline, so drop the stacked
   top margin the standalone button used. */
.nge-settings-username-display .nge-settings-username-btn {
  margin-top: 0;
  flex-shrink: 0;
}

.nge-settings-username-btn {
  margin-top: 8px;
  padding: 6px 12px;
  background: none;
  border: 1px solid rgba(74, 158, 255, 0.3);
  border-radius: 6px;
  color: rgba(180, 200, 230, 0.9);
  font-size: 0.78em;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.nge-settings-username-btn:hover {
  background: rgba(74, 158, 255, 0.12);
  border-color: rgba(74, 158, 255, 0.55);
  color: #e0ecff;
}

/* Switching datasets: dataset picker, share link box, saved list */
.nge-sv-extra { display: flex; }
.nge-sv-hint { margin-top: 8px; }
.nge-sv-row { display: flex; gap: 8px; margin-top: 6px; }
.nge-sv-select, .nge-sv-input {
  flex: 1; min-width: 0;
  background: rgba(8, 14, 28, 0.7);
  border: 1px solid rgba(74, 158, 255, 0.18);
  border-radius: 6px;
  color: rgba(220, 230, 245, 0.92);
  font: inherit; font-size: 0.9em;
  padding: 7px 9px;
  color-scheme: dark;
}
.nge-sv-select option { background: #0b1424; color: rgba(220, 230, 245, 0.95); }
.nge-sv-select:focus, .nge-sv-input:focus { outline: none; border-color: rgba(74, 158, 255, 0.55); }
.nge-sv-btn, .nge-sv-clear {
  background: rgba(74, 158, 255, 0.1);
  border: 1px solid rgba(74, 158, 255, 0.35);
  border-radius: 6px;
  color: #cfe3ff;
  font: inherit; font-size: 0.85em;
  padding: 6px 10px;
  cursor: pointer;
  white-space: nowrap;
}
.nge-sv-btn:hover, .nge-sv-clear:hover { background: rgba(74, 158, 255, 0.2); }
.nge-sv-error { color: #ff9a8a; font-size: 0.85em; margin: 6px 0 0; }
.nge-sv-list { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 6px; }
.nge-sv-list li { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; align-items: center; font-size: 0.86em; }
.nge-sv-name { color: #e6eefc; font-weight: 600; }
.nge-sv-link { color: rgba(170, 190, 220, 0.7); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Notification mute toggle (Mute the chat unread count) */
.nge-settings-slider {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  font-size: 0.92em;
}
.nge-settings-slider input[type="range"] { flex: 1; max-width: 180px; accent-color: #35b5ff; }
.nge-settings-slider-val { min-width: 2.4em; color: #9fdcff; font-weight: 600; }
.nge-settings-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  padding: 4px 0;
  font-size: 0.92em;
  color: #cde;
}
/* Custom checkbox rather than the native control, which rendered as a stock
   OS box and was the only un-themed element in the panel. Same treatment as
   the render-tab checkboxes: square, blue accent, drawn tick. */
.nge-settings-toggle input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 16px;
  height: 16px;
  margin: 0;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.3);
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.nge-settings-toggle input:hover { border-color: rgba(74, 158, 255, 0.55); }
.nge-settings-toggle input:checked {
  background: rgba(74, 158, 255, 0.9);
  border-color: #4a9eff;
}
.nge-settings-toggle input:checked::after {
  content: '';
  position: absolute;
  left: 4.5px;
  top: 1px;
  width: 4px;
  height: 8px;
  border: solid #08121f;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}
.nge-settings-toggle input:focus-visible {
  outline: 1px solid rgba(74, 158, 255, 0.7);
  outline-offset: 2px;
}
.nge-settings-toggle-label {
  user-select: none;
}


/* ══ Settings: one column of sci-fi boxes in three groups ════════════════════
   (Ames 2026-09-29: "keep it scifi"; one column since player report #594).
   The same look in the profile and in the stand-alone window. */
/* See the game as (admins only): a strip across the top. */
.nge-set-viewas {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 8px 12px;
  border: 1px solid rgba(126, 224, 255, 0.3);
  border-radius: 8px;
  background: rgba(126, 224, 255, 0.06);
}
.nge-set-viewas-label { color: #dce6f5; font-weight: 600; font-size: 13px; }
.nge-set-viewas-seg { display: inline-flex; border: 1px solid rgba(126, 224, 255, 0.45); border-radius: 999px; overflow: hidden; }
.nge-set-viewas-seg button {
  padding: 3px 14px;
  border: 0;
  background: transparent;
  color: #9fb3cc;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.nge-set-viewas-seg button.is-on { background: rgba(126, 224, 255, 0.22); color: #fff; font-weight: 600; }
.nge-set-viewas-hint { flex: 1 1 260px; color: #8ea2bd; font-size: 13px; line-height: 1.4; }
.nge-set-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
/* Each group opens with a bold heading over a divider. */
.nge-set-col-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-top: 6px;
  padding: 0 2px 8px;
  border-bottom: 1px solid rgba(126, 202, 255, 0.22);
}
.nge-set-col-title {
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #7ee8ff;
  text-shadow: 0 0 10px rgba(126, 232, 255, 0.35);
}
.nge-set-col-sub {
  font-size: 10.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(160, 190, 225, 0.5);
}

/* Each setting is a holo panel with corner brackets and a numbered label. */
.nge-settings-shell .nge-settings-section {
  position: relative;
  counter-increment: nge-set-card;
  padding: 13px 14px 12px;
  border-radius: 10px;
  background: linear-gradient(160deg, rgba(14, 22, 40, 0.78), rgba(6, 10, 22, 0.7));
  border: 1px solid rgba(74, 158, 255, 0.16);
  box-shadow: inset 0 1px 0 rgba(160, 210, 255, 0.05), 0 6px 18px rgba(0, 0, 0, 0.25);
  transition: border-color 0.2s, box-shadow 0.2s;
}
.nge-settings-shell .nge-settings-section:hover {
  border-color: rgba(74, 158, 255, 0.34);
  box-shadow: inset 0 1px 0 rgba(160, 210, 255, 0.07), 0 0 18px rgba(74, 158, 255, 0.08), 0 6px 18px rgba(0, 0, 0, 0.25);
}
.nge-settings-shell .nge-settings-section::before,
.nge-settings-shell .nge-settings-section::after {
  content: '';
  position: absolute;
  width: 10px;
  height: 10px;
  pointer-events: none;
  opacity: 0.8;
}
.nge-settings-shell .nge-settings-section::before {
  top: -1px; left: -1px;
  border-top: 2px solid #4a9eff; border-left: 2px solid #4a9eff;
  border-top-left-radius: 10px;
}
.nge-settings-shell .nge-settings-section::after {
  bottom: -1px; right: -1px;
  border-bottom: 2px solid #4a9eff; border-right: 2px solid #4a9eff;
  border-bottom-right-radius: 10px;
}
.nge-settings-shell .nge-settings-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  letter-spacing: 0.16em;
  color: #cfe0ff;
}
.nge-settings-shell .nge-settings-label::before {
  content: counter(nge-set-card, decimal-leading-zero);
  font-family: 'Orbitron', 'Inter', sans-serif;
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: #4a9eff;
  padding: 1px 5px;
  border: 1px solid rgba(74, 158, 255, 0.4);
  border-radius: 3px;
  background: rgba(74, 158, 255, 0.08);
}
.nge-settings-shell .nge-settings-hint { color: #7f93ad; }

/* A box folds shut from its title: only the title stays (Ames 2026-10-21). */
.nge-set-fold { cursor: pointer; user-select: none; }
.nge-set-fold:focus-visible { outline: 1px solid rgba(74, 158, 255, 0.7); outline-offset: 3px; border-radius: 3px; }
.nge-set-fold-chev { margin-left: auto; font-size: 13px; color: #7ecaff; transition: transform 0.2s ease; }
.nge-set-folded .nge-set-fold-chev { transform: rotate(-90deg); }
/* (i) beside a box title: hover (or focus) for what the title means (Ames 2026-10-25). */
.nge-set-card--classic { position: relative; }
.nge-set-info {
  padding: 0; background: none;
  display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; margin-left: -2px;
  border-radius: 50%; border: 1px solid rgba(126, 202, 255, 0.55); color: #9fdcff; cursor: help;
  font: italic 700 10px/1 Georgia, 'Times New Roman', serif; letter-spacing: 0; text-transform: none;
}
.nge-set-info:hover, .nge-set-info:focus-visible, .nge-set-info--on { background: rgba(74, 158, 255, 0.18); color: #fff; outline: none; }
.nge-set-info-pop {
  position: absolute; z-index: 5; top: 36px; left: 10px; right: 10px; box-sizing: border-box;
  padding: 12px 30px 4px 14px; border-radius: 10px; font-size: 13px; line-height: 1.5; color: #cfe0ff;
  background: linear-gradient(160deg, rgba(16, 28, 52, 0.98), rgba(8, 14, 30, 0.98));
  border: 1px solid rgba(74, 158, 255, 0.45); box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5), 0 0 18px rgba(74, 158, 255, 0.12);
}
.nge-set-info-pop p { margin: 0 0 8px; }
.nge-set-info-title { font-weight: 700; color: #9fdcff; letter-spacing: 0.02em; }
.nge-set-info-x {
  position: absolute; top: 6px; right: 8px; padding: 0 4px; font-size: 18px; line-height: 1;
  color: #8fa6c6; background: none; border: 0; cursor: pointer;
}
.nge-set-info-x:hover { color: #fff; }
/* A search or Changed opens folded boxes, so their matching rows show. */
.nge-settings-content:not(.is-filtering) .nge-set-folded > :not(.nge-settings-label) { display: none !important; }
.nge-settings-shell .nge-set-folded { padding-bottom: 13px; }

/* The toolbar picker gets the room it needs in the middle column. */
.nge-settings-shell .nge-set-card--toolbar .nge-settings-toolbar-grid { gap: 7px; }

/* Save rides along the bottom like a console command bar. */
.nge-settings-shell .nge-settings-actions {
  justify-content: flex-end;
  align-items: center;
  padding: 10px 20px 14px;
  border-top: 1px solid rgba(126, 202, 255, 0.14);
  background: linear-gradient(0deg, rgba(8, 14, 28, 0.95), rgba(8, 14, 28, 0.75));
}
.nge-settings-shell .nge-settings-actions::before {
  content: 'Changes apply when you save';
  margin-right: auto;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(160, 190, 225, 0.5);
}
.nge-settings-shell .nge-settings-save {
  flex: 0 0 auto;
  min-width: 190px;
  padding: 9px 22px;
  font-family: 'Orbitron', 'Inter', sans-serif;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  font-size: 11.5px;
  box-shadow: 0 0 16px rgba(74, 158, 255, 0.18);
}
/* a toggle row that carries a menu, not a checkbox */
.nge-settings-pick { justify-content: space-between; gap: 12px; cursor: default; }
.nge-settings-pick .nge-sv-select { flex: 0 0 auto; min-width: 130px; }
.nge-settings-reset-row { display: flex; justify-content: center; padding: 2px 0 10px; }
.nge-settings-reset {
  padding: 6px 14px; border-radius: 6px; font: inherit; font-size: 12.5px; cursor: pointer;
  background: rgba(255, 90, 90, 0.06); border: 1px solid rgba(255, 120, 120, 0.35); color: #e8a0a0;
}
.nge-settings-reset:hover:not(:disabled) { background: rgba(255, 90, 90, 0.14); color: #ffc2c2; }
.nge-settings-reset:disabled { opacity: 0.6; cursor: default; }
.nge-settings-reset--go { background: rgba(255, 80, 80, 0.2); border-color: rgba(255, 120, 120, 0.7); color: #ffd6d6; font-weight: 700; }
.nge-settings-reset-backdrop {
  position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.55); padding: 16px; box-sizing: border-box;
}
.nge-settings-reset-dlg {
  width: 420px; max-width: 100%; box-sizing: border-box; padding: 18px 20px 16px; border-radius: 12px;
  background: #0b1220; border: 1px solid rgba(255, 120, 120, 0.45); color: #dbe6f5;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6), 0 0 22px rgba(255, 90, 90, 0.12); font-family: 'Inter', system-ui, sans-serif;
}
.nge-settings-reset-title { font-weight: 700; font-size: 15px; color: #ffb3b3; margin-bottom: 8px; }
.nge-settings-reset-text { font-size: 13px; line-height: 1.45; color: #c3d2e6; }
.nge-settings-reset-text p { margin: 0 0 8px; }
.nge-settings-reset-text ul { margin: 0 0 8px; padding-left: 18px; }
.nge-settings-reset-error { margin: 4px 0 8px; font-size: 12.5px; color: #ff9d9d; }
.nge-settings-reset-btns { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }

/* Pulse colour: swatches and a picker (Ames 2026-10-20: "make this an actual color picker") */
.nge-pulse-color { align-items: center; }
.nge-pulse-swatches { display: flex; flex-wrap: nowrap; gap: 5px; justify-content: flex-end; align-items: center; }
.nge-pulse-swatch { width: 20px; height: 20px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.18); padding: 0; cursor: pointer; position: relative; flex: none; }
.nge-pulse-swatch--on { border-color: #fff; box-shadow: 0 0 0 2px rgba(120, 180, 255, 0.6); }
/* Each cell's own colour: a dark middle in a ring of colours. */
.nge-pulse-swatch--own { background: radial-gradient(circle, #141a26 0 42%, transparent 44%), conic-gradient(#59d8ff, #6dff8a, #ffd34d, #ff6fd8, #b48cff, #59d8ff); }
.nge-pulse-swatch--pick { background: #1c2333; display: inline-flex; align-items: center; justify-content: center; overflow: hidden; }
.nge-pulse-swatch--pick::after { content: '+'; color: #cfe0ff; font-size: 15px; line-height: 1; pointer-events: none; }
.nge-pulse-swatch--pick.nge-pulse-swatch--on::after { content: ''; }
.nge-pulse-swatch--pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; border: 0; padding: 0; }
.nge-pulse-hint { margin: 2px 0 8px; }
.nge-family-swatch:not(.nge-pulse-swatch--on) { opacity: 0.45; }
</style>
