<script setup lang="ts">
import { spotLinkHref, visibleSegIds } from '../util/cell_link';
import { currentSegLayer } from '../datasets';
import { recentConsoleCount, recentConsoleText } from '../util/console_buffer';
import { version, reloadForUpdate } from '../util/version_watch';
import { caveToken } from '../secure_write';
import { reportFeedbackFailure } from '../util/error_reporting';
import { functionUrl } from '../functions_base';
/**
 * FeedbackModal.vue
 * "Submit an issue" — lets any user report a bug / idea / anything else from
 * anywhere in the app. Posts to the `submitIssue` Cloud Function which relays
 * to Slack (#citsci_feedback) and keeps a Firestore record. No auth required.
 */
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import ModalOverlay from 'components/ModalOverlay.vue';
import ScreenshotDialog from 'components/ScreenshotDialog.vue';
import GrowingNeuron from 'components/GrowingNeuron.vue';
import { useProofreadingBackendStore } from '../store';
import { mintShortStateLink } from '../util/state_link';
import { SHOT_KEY_LABEL, SHOT_KEY_ALT_LABEL, REC_MAX_S, REC_MAX_BYTES, canRecord, getRecordingStream, startRecording, type Recording } from '../util/report_capture';
import { fixVideoDuration } from '../util/video_duration';
import { secureUpload } from '../secure_upload';

const emit = defineEmits({ hide: null });
/** A picture taken with the screenshot key (F9, util/report_capture.ts): the
 *  page as it was the moment the key went down (report 644). */
const props = defineProps<{ quickShot?: HTMLCanvasElement | null }>();
const backend = useProofreadingBackendStore();

const ISSUE_URL =
  (window as any).__NGE_SUBMIT_ISSUE_URL ||
  functionUrl('submitIssue');

// No Data problem (Ames 2026-10-19: not needed). Old reports keep theirs, and
// the server still accepts it.
const CATEGORIES = ['Bug', 'Idea', 'Other'] as const;
/** Nothing chosen to start with: the player picks Bug, Idea or Other
 *  themselves (Ames 2026-11-12: "remove the default selection for Bug"). */
const category = ref<typeof CATEGORIES[number] | ''>('');
const CATEGORY_ICON: Record<string, string> = { Bug: '🐞', Idea: '💡', Other: '✨' };
/** Set when Submit was pressed with no kind chosen: the chips light up. */
const needKind = ref(false);
const message = ref('');
/** A short title (Celia #178: "a title section for bug or idea submission
 *  would be nice to get a fast overview of what the user is asking for"). */
const TITLE_MAX = 80;
const title = ref('');
/** One short box, details only if they want (Ames 2026-10-20: "We want them
 *  to write LESS"). The details box used to stay closed until "Add details"
 *  opened it. */
// Open from the start, up to 500 characters (Ames 2026-11-16: one-line
// reports like "the merge tutorial is not working" left nothing to go on).
const detailsOpen = ref(true);
/** Details are short unless they ask for more (Ames 2026-11-02: "some of the
 *  reports are too long"). "I need to add more" lifts it to what the report
 *  server keeps (functions/index.js submitIssue, 4000). */
const DETAILS_SHORT = 500;
const DETAILS_LONG = 4000;
const detailsLong = ref(false);
const detailsMax = computed(() => detailsLong.value ? DETAILS_LONG : DETAILS_SHORT);
const sending = ref(false);
/** Attach a share link of the current view (on by default; Celia's ask). */
const attachView = ref(true);
// Recent console warnings and errors (util/console_buffer.ts), for the team.
const attachConsole = ref(true);
const consoleCount = ref(recentConsoleCount());
const onConsoleToggle = (e: Event) => { attachConsole.value = (e.target as HTMLInputElement).checked; };
const done = ref(false);
const error = ref('');

// While it sends, the form gives way to a neuron that grows as the report
// goes (GrowingNeuron: dendrites, axon, terminals, one part for each real
// step of the submit) and the steps themselves, ticked off as each finishes
// (Ames 2026-10-04; the growing cell 2026-10-06). Nothing here is timed for
// show: stage follows submit().
type Stage = 'view' | 'send' | 'file';
const stage = ref<Stage>('send');
const sendSteps = computed(() => [
  ...(attachView.value ? [{ key: 'view' as Stage, label: 'Saving your view' }] : []),
  { key: 'send' as Stage, label: 'Sending it to the team' },
  { key: 'file' as Stage, label: 'Filing it for triage' },
]);
const stepState = (key: Stage) => {
  const order = sendSteps.value.map(x => x.key);
  const at = order.indexOf(stage.value), i = order.indexOf(key);
  return i < at ? 'done' : i === at ? 'now' : 'next';
};
/** Steps finished so far, which is how far the neuron has grown. */
const stepsDone = computed(() => Math.max(0, sendSteps.value.map(x => x.key).indexOf(stage.value)));
/** One cell for each report: the cell that grew while it sent is the one
 *  that lights up when it arrives. */
const neuronSeed = ref(1);
const sentWith = ref<{ k: string; v: string }[]>([]);

// ── An unsent report is kept (Celia #446: "very easy to click out of Bug
// Report and it doesn't save your entry") ──
// What you wrote is saved in this browser as you type and comes back the next
// time the form opens, until it is sent or you press Clear. A click outside
// the box no longer closes it once something is written: × or Cancel does.
const DRAFT_KEY = 'nge-feedback-draft';
try {
  const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
  if (d && typeof d === 'object') {
    if (typeof d.title === 'string') title.value = d.title.slice(0, TITLE_MAX);
    if (typeof d.message === 'string') message.value = d.message.slice(0, DETAILS_LONG);
    if ((CATEGORIES as readonly string[]).includes(d.category)) category.value = d.category;
    if (d.message) { detailsOpen.value = true; detailsLong.value = d.message.length > DETAILS_SHORT; }
  }
} catch { /* no draft */ }
const hasDraft = computed(() => !!(title.value.trim() || message.value.trim()));
watch([title, message, category], () => {
  try {
    if (hasDraft.value) localStorage.setItem(DRAFT_KEY, JSON.stringify({ title: title.value, message: message.value, category: category.value }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* storage blocked */ }
});
function clearDraft() {
  title.value = ''; message.value = ''; detailsOpen.value = true; detailsLong.value = false;
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* storage blocked */ }
}
// ── Formatting in the details (Celia #446.4) ──
// Bold, italics, bullets and numbers, written as the same marks the triage
// reply uses ("**bold**", "- item", "1. item"), shown formatted in Triage.
const noteEl = ref<HTMLTextAreaElement | null>(null);
function putText(text: string, selFrom?: number, selTo?: number) {
  const el = noteEl.value;
  if (!el) return;
  const a = el.selectionStart, b = el.selectionEnd;
  el.focus();
  el.setRangeText(text, a, b, 'end');
  if (selFrom !== undefined && selTo !== undefined) el.setSelectionRange(a + selFrom, a + selTo);
  message.value = el.value.slice(0, detailsMax.value);
}
function fmtWrap(mark: string, placeholder: string) {
  const el = noteEl.value;
  if (!el) return;
  const inner = el.value.slice(el.selectionStart, el.selectionEnd) || placeholder;
  putText(`${mark}${inner}${mark}`, mark.length, mark.length + inner.length);
}
function fmtLines(numbered: boolean) {
  const el = noteEl.value;
  if (!el) return;
  const v = el.value;
  const a = v.lastIndexOf('\n', el.selectionStart - 1) + 1;
  let b = v.indexOf('\n', el.selectionEnd);
  if (b < 0) b = v.length;
  let n = 0;
  const lines = (v.slice(a, b) || 'List item').split('\n')
    .map(l => (l.trim() ? (numbered ? `${++n}. ` : '- ') + l.replace(/^\s*([-*•·]\s+|\d{1,3}[.)]\s+)/, '') : l));
  el.setSelectionRange(a, b);
  putText(lines.join('\n'));
}
function onNoteKey(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === 'b' || e.key === 'B') { e.preventDefault(); fmtWrap('**', 'bold'); }
  else if (e.key === 'i' || e.key === 'I') { e.preventDefault(); fmtWrap('*', 'italics'); }
}
function outsideClick() { if (done.value || !hasDraft.value) emit('hide'); }

// Screenshot attachment. Reuses the help request flow unchanged:
// ScreenshotDialog in `attach` mode captures the viewer, lets the user
// annotate it with the pen, uploads the PNG to Supabase Storage
// (admin-uploads/help-screenshots via backend.uploadHelpScreenshot) and emits
// the public URL.
// Several pictures, for before and after (Kfay #584): the first is the
// report's screenshot as before, the rest ride in the message.
const MAX_SHOTS = 4;
const screenshotUrls = ref<string[]>([]);
const showScreenshotDialog = ref(false);
function onScreenshotAttached(payload: { url: string }) {
  if (screenshotUrls.value.length < MAX_SHOTS) screenshotUrls.value = [...screenshotUrls.value, payload.url];
  error.value = '';
  if (settingUp.value) endSetup();
}
function clearScreenshot(i: number) {
  screenshotUrls.value = screenshotUrls.value.filter((_, k) => k !== i);
}
// ── The screenshot key (report 644, synapse123: bugs that vanish when the
// mouse moves to the Screenshot button). The picture was taken on the key
// press; here it is uploaded and attached as it is, no dialog.
const shotUploading = ref(0);
async function attachQuickShot(canvas: HTMLCanvasElement) {
  if (screenshotUrls.value.length >= MAX_SHOTS) { error.value = `You can attach up to ${MAX_SHOTS} screenshots.`; return; }
  shotUploading.value++;
  try {
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('The picture could not be saved.')), 'image/png'));
    onScreenshotAttached({ url: await backend.uploadHelpScreenshot(blob) });
  } catch (e: any) {
    error.value = `The screenshot did not attach. ${e?.message || ''}`.trim();
  } finally {
    shotUploading.value--;
  }
}
// The screenshot key's tip shows the first two times the form opens, and never
// once the key has been used (Ames 2026-12-01). After that the keys are in the
// Screenshot button's tooltip.
const KEYTIP_KEY = 'nge-fb-keytip';
const KEYTIP_TIMES = 2;
const showKeyTip = ref(true);
try {
  const seen = Number(localStorage.getItem(KEYTIP_KEY)) || 0;
  showKeyTip.value = seen < KEYTIP_TIMES;
  if (showKeyTip.value) localStorage.setItem(KEYTIP_KEY, String(seen + 1));
} catch { /* storage blocked: the tip stays */ }
function keyTipLearned() {
  showKeyTip.value = false;
  try { localStorage.setItem(KEYTIP_KEY, String(KEYTIP_TIMES)); } catch { /* storage blocked */ }
}
watch(() => props.quickShot, c => { if (c) { keyTipLearned(); void attachQuickShot(c); } }, { immediate: true });

// ── A short video of the bug (report 644; Ames 2026-11-30: "make it load and
// process quickly and delete or compress them after 7 days"). The form steps
// aside, a 3 second count gives time to get ready, then up to REC_MAX_S
// seconds of the tab are recorded (util/report_capture.ts). The clip comes
// back here to watch before sending, and starts uploading at once so Submit
// does not wait. Kept 7 days (scripts/cleanup-screenshots.mjs).
const recordable = canRecord();
type RecState = 'idle' | 'countdown' | 'recording' | 'ready';
const recState = ref<RecState>('idle');
const recCount = ref(3);
const recSecs = ref(0);
const videoPreview = ref('');
const videoSize = ref(0);
const videoUrl = ref('');
const videoUploading = ref(false);
const videoError = ref('');
let videoBlob: Blob | null = null;
let videoUpload: Promise<string> | null = null;
let recording: Recording | null = null;
let recStream: MediaStream | null = null;
let countTimer = 0;
const recClock = computed(() => `0:${String(Math.floor(recSecs.value)).padStart(2, '0')}`);
const videoMb = computed(() => (videoSize.value / 1048576).toFixed(1));

async function startVideo() {
  error.value = '';
  videoError.value = '';
  try {
    recStream = (await getRecordingStream()).stream;
  } catch (e: any) {
    // Cancelled in the browser's own box: nothing to say.
    if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') error.value = `Could not start recording. ${e?.message || ''}`.trim();
    return;
  }
  // Sharing stopped from the browser's bar during the count: back to the form.
  recStream.getVideoTracks().forEach(t => t.addEventListener('ended', () => { if (recState.value === 'countdown') cancelVideo(); }));
  recCount.value = 3;
  recState.value = 'countdown';
  countTimer = window.setInterval(() => {
    recCount.value--;
    if (recCount.value > 0) return;
    clearInterval(countTimer);
    beginRecording();
  }, 1000);
}
function beginRecording() {
  if (!recStream) return;
  recSecs.value = 0;
  recState.value = 'recording';
  recording = startRecording(recStream, s => { recSecs.value = s; });
  recording.done.then(blob => {
    recording = null; recStream = null;
    if (blob.size > REC_MAX_BYTES) {
      recState.value = 'idle';
      error.value = 'That video is too large to send. Try a shorter one.';
      return;
    }
    setVideo(blob);
  }).catch((e: any) => {
    recording = null; recStream = null;
    recState.value = 'idle';
    error.value = `The recording did not work. ${e?.message || ''}`.trim();
  });
}
function stopVideo() { recording?.stop(); }
function cancelVideo() {
  clearInterval(countTimer);
  recStream?.getTracks().forEach(t => t.stop());
  recStream = null;
  recState.value = 'idle';
}
function setVideo(blob: Blob) {
  videoBlob = blob;
  videoSize.value = blob.size;
  if (videoPreview.value) URL.revokeObjectURL(videoPreview.value);
  videoPreview.value = URL.createObjectURL(blob);
  recState.value = 'ready';
  uploadVideo();
}
function uploadVideo() {
  if (!videoBlob) return;
  const blob = videoBlob;
  videoUrl.value = '';
  videoError.value = '';
  videoUploading.value = true;
  const job = secureUpload(blob, 'help-video');
  videoUpload = job;
  job.then(url => { if (videoUpload === job) videoUrl.value = url; })
    .catch((e: any) => { if (videoUpload === job) videoError.value = e?.message || 'The video did not upload.'; })
    .finally(() => { if (videoUpload === job) videoUploading.value = false; });
}
function removeVideo() {
  videoBlob = null;
  videoUpload = null;
  if (videoPreview.value) URL.revokeObjectURL(videoPreview.value);
  videoPreview.value = '';
  videoUrl.value = '';
  videoError.value = '';
  videoUploading.value = false;
  recState.value = 'idle';
}
const onVideoMeta = (e: Event) => fixVideoDuration(e.target as HTMLVideoElement);
onBeforeUnmount(() => {
  cancelVideo();
  recording?.stop();
  if (videoPreview.value) URL.revokeObjectURL(videoPreview.value);
});
// ── Set up the screen first (Celia #446, Ames 2026-11-09) ──
// The form steps out of the way and a small bar waits at the top of the
// screen. Open whatever the picture should show (Profile, Settings, the Admin
// Hub...), then press Take screenshot: the picture is the whole screen, and
// the form comes back with it attached. Back returns without one.
const settingUp = ref(false);
const shotWhole = ref(false);
function startSetup() { settingUp.value = true; }
function takeSetupShot() { shotWhole.value = true; showScreenshotDialog.value = true; }
function endSetup() { settingUp.value = false; shotWhole.value = false; }
// A cancelled picture leaves the bar up, to try again or go Back.
function onShotClosed() {
  showScreenshotDialog.value = false;
  shotWhole.value = false;
}

function currentDataset(): string {
  try {
    const viewer = (window as any)['viewer'];
    for (const ml of viewer?.layerManager?.managedLayers ?? []) {
      if (String(ml.layer?.type || '').startsWith('segmentation')) return ml.name ?? '';   // by the layer's own type: class names are renamed in the production build
    }
  } catch {}
  return '';
}

/** The first sentence of the details, cut at a word to fit the title. */
function shortTitleOf(text: string): string {
  const plain = text.replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim();
  const first = plain.split(/(?<=[.!?])\s/)[0] || plain;
  if (first.length <= TITLE_MAX) return first;
  const cut = first.slice(0, TITLE_MAX - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > 20 ? cut.slice(0, sp) : cut) + '…';
}

async function submit() {
  const details = detailsOpen.value ? message.value.trim() : '';
  // Only the details box filled in: its first words become the title, so
  // the report still goes (player report 2026-11-21: it kept asking for
  // a few words and would not send).
  const heading = (title.value.trim() || shortTitleOf(details)).slice(0, TITLE_MAX);
  // The report itself: their details, or just the short line when that is all.
  // Pictures after the first ride in the message as "Screenshot 2: <link>"
  // lines (Kfay #584), so Slack and Admin Hub both get them.
  const moreShots = screenshotUrls.value.slice(1).map((u, k) => `Screenshot ${k + 2}: ${u}`).join('\n');
  const text = moreShots ? `${details || heading}\n\n${moreShots}` : (details || heading);
  if (!category.value) { needKind.value = true; error.value = 'Choose Bug, Idea or Other first.'; return; }
  if (!heading || sending.value) {
    if (!heading) error.value = 'Write a few words about it first.';
    return;
  }
  // A video still going up is waited for; one that failed must be dealt with first.
  if (recState.value === 'ready' && videoError.value) { error.value = 'The video did not upload. Press Try again, or remove it.'; return; }
  if (shotUploading.value) { error.value = 'Wait a moment, the screenshot is still attaching.'; return; }
  sending.value = true;
  neuronSeed.value = Math.floor(Math.random() * 1e9);
  error.value = '';
  try {
    let video = '';
    if (recState.value === 'ready' && videoUpload) {
      try { video = await videoUpload; }
      catch (e: any) { throw new Error(`The video did not upload. ${e?.message || ''}`.trim()); }
    }
    // NEVER send window.location.href: the hash carries the full viewer
    // state (multiple KB) and relays like Slack truncate it, leaving a link
    // that dies with "Error parsing state: Unterminated string in JSON".
    // Mint a short saved-state link instead; if that fails (no auth, state
    // server down), send the bare page URL plus the position so the report
    // still locates the spot without a broken link.
    stage.value = attachView.value ? 'view' : 'send';
    // A view that can't be saved (a layer half loaded: "this.layer is null",
    // toknow 2026-11-08) must not stop the report: send the position instead.
    const shortLink = attachView.value ? await mintShortStateLink().catch((e: any) => { console.warn('[feedback] view not attached:', e); return null; }) : null;
    stage.value = 'send';
    let pageUrl = shortLink;
    if (!pageUrl) {
      // No short link: a link to the same spot on the same dataset, which
      // opens (src/util/cell_link.ts). It used to be "page @ x,y,z", which
      // made a link to a page that does not exist (Ames 2026-10-18).
      const v: any = (window as any)['viewer'];
      const pos = v?.navigationState?.position?.value;
      pageUrl = pos ? spotLinkHref(pos, currentSegLayer()?.name || null, visibleSegIds()) : `${window.location.origin}${window.location.pathname}`;
    }
    const shot = screenshotUrls.value[0] || '';
    // The submitIssue Cloud Function only relays message/category/url/
    // dataset/user to Slack, so the screenshot link rides in the message
    // text to reach #citsci_feedback. `screenshotUrl` is sent too, for when
    // the function learns to read it.
    const consoleLog = attachConsole.value && recentConsoleCount() ? recentConsoleText() : '';
    let slackText = shot ? `${text}\n\nScreenshot: ${shot}` : text;
    if (video) slackText += `\n\nVideo (kept 7 days): ${video}`;
    // The log itself stays in Admin Hub; Slack just says it's there.
    if (consoleLog) slackText += `\n\nConsole: ${recentConsoleCount()} recent warnings/errors attached (Admin Hub > Triage)`;
    // A report must never be lost to a failed relay (Ames 2026-10-02: "Could
    // not submit", with no reason and nothing saved). If the Slack relay
    // fails, remember why, still save the report below, and only show an
    // error, with the real reason, if that fails too.
    let relayFailure = '';
    try {
      const res = await fetch(ISSUE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: caveToken(),
          title: heading,
          message: slackText,
          category: category.value,
          url: pageUrl,
          dataset: currentDataset(),
          user: backend.userName || '',
          screenshotUrl: shot || undefined,
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({} as any));
        relayFailure = res.status === 429 ? 'Too many reports in a short time. Wait a minute and try again.'
          : res.status === 401 ? 'Your sign in has expired. Reload the page and sign in again.'
          : `${j?.error || 'The report server refused it'} (${res.status})`;
      }
    } catch (e: any) {
      relayFailure = e?.name === 'TimeoutError' ? 'The report server did not answer.' : `Could not reach the report server (${e?.message || 'network error'}).`;
    }
    if (relayFailure) reportFeedbackFailure(relayFailure, pageUrl || '');

    // Mirror into Supabase so the triage agent can read reports (the Cloud
    // Function's Slack/Firestore relay stays the human-facing feed).
    // Best-effort: a failure here must not surface as a failed submit.
    stage.value = 'file';
    try {
      const { supabase } = await import('../supabase');
      const row: Record<string, any> = {
        category: category.value,
        title: heading,
        message: text,
        url: pageUrl,
        dataset: currentDataset() || null,
        user_id: backend.userId || null,
        user_name: backend.userName || null,
      };
      if (shot) row.screenshot_url = shot;
      if (video) row.video_url = video;
      if (consoleLog) row.console_log = consoleLog;
      let { error: insErr } = await supabase.from('site_issues').insert(row);
      // Until supabase-site-issues-screenshot.sql runs, the column is
      // missing: PostgREST answers PGRST204 "Could not find the
      // 'screenshot_url' column" (probed 2026-09-25). Never drop the report:
      // retry without the column and keep the link in the message instead.
      if (insErr && 'screenshot_url' in row &&
          (insErr.code === 'PGRST204' || /screenshot_url/.test(insErr.message || ''))) {
        delete row.screenshot_url;
        row.message = slackText;
        ({ error: insErr } = await supabase.from('site_issues').insert(row));
      }
      // Until supabase-site-issues-title.sql runs, the title rides at the top
      // of the message instead.
      if (insErr && 'title' in row &&
          (insErr.code === 'PGRST204' || /title/.test(insErr.message || ''))) {
        delete row.title;
        if (details) row.message = `${heading}\n\n${row.message}`;
        ({ error: insErr } = await supabase.from('site_issues').insert(row));
      }
      // Until supabase-report-videos.sql runs, the video link rides in the message.
      if (insErr && 'video_url' in row &&
          (insErr.code === 'PGRST204' || /video_url/.test(insErr.message || ''))) {
        delete row.video_url;
        row.message = `${row.message}\n\nVideo: ${video}`;
        ({ error: insErr } = await supabase.from('site_issues').insert(row));
      }
      // Until supabase-site-issues-console.sql runs, drop the log rather than the report.
      if (insErr && 'console_log' in row &&
          (insErr.code === 'PGRST204' || /console_log/.test(insErr.message || ''))) {
        delete row.console_log;
        ({ error: insErr } = await supabase.from('site_issues').insert(row));
      }
      if (insErr) throw insErr;
    } catch (e: any) {
      console.warn('[feedback] Supabase mirror failed:', e);
      // Saved nowhere: tell the player why instead of pretending.
      if (relayFailure) throw new Error(relayFailure);
    }
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* storage blocked */ }
    sentWith.value = [
      { k: 'Type', v: category.value },
      { k: 'View', v: shortLink ? 'attached' : 'position only' },
      { k: 'Console', v: consoleLog ? `${recentConsoleCount()} lines` : 'none' },
      { k: 'Screenshot', v: screenshotUrls.value.length > 1 ? `${screenshotUrls.value.length} attached` : shot ? 'attached' : 'none' },
      ...(video ? [{ k: 'Video', v: 'attached' }] : []),
    ];
    done.value = true;
    setTimeout(() => emit('hide'), 4200);
  } catch (e: any) {
    error.value = `Could not submit. ${e?.message || 'Please try again.'}`;
    console.warn('[feedback] submit failed:', e);
  } finally {
    sending.value = false;
  }
}

// ── Flow-field backdrop ──────────────────────────────────────────────────────
// Particles drifting along a gradient-noise flow field across the whole
// overlay backdrop, BEHIND the dialog (feedback_triage proposal approved by
// Amy 2026-08-11; inspiration: amyleesterling.github.io/experimental-UI).
// The canvas is declared inside this component but re-parented into
// ModalOverlay's `.nge-overlay-blocker` on mount, where z-index 0 puts it
// above the dim backdrop and below the `.overlay-content` box (z-index 100).
// Purely decorative: skipped entirely under prefers-reduced-motion, capped
// DPR, particle count scaled to viewport area, and the rAF loop lives only
// while the modal is mounted.
const fxCanvas = ref<HTMLCanvasElement | null>(null);
let fxRaf = 0;
let fxObserver: ResizeObserver | null = null;

/** Smooth 2D value noise: deterministic hash grid + smoothstep interpolation. */
function makeNoise() {
  const hash = (x: number, y: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number): number => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const a = hash(xi, yi), b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    const u = smooth(xf), v = smooth(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

onMounted(() => {
  const canvas = fxCanvas.value;
  if (!canvas) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Re-parent the canvas into the overlay blocker so the field spans the
  // whole backdrop and paints behind the dialog. The element keeps its
  // data-v scope attribute, so the scoped .nge-fb-fx rule still applies.
  const blocker = canvas.closest('.nge-overlay-blocker');
  if (blocker) blocker.insertBefore(canvas, blocker.firstChild);

  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const noise = makeNoise();
  let w = 0, h = 0;

  const fit = () => {
    const el = canvas.parentElement!;
    w = el.offsetWidth; h = el.offsetHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  fxObserver = new ResizeObserver(fit);
  fxObserver.observe(canvas.parentElement!);

  // Glowing motes, not trails: long-lived line trails read as worms (Amy).
  // Each particle is a soft radial-gradient sprite drawn with additive
  // blending, drifting slowly along the field; a fast per-frame fade keeps
  // only the faintest comet tail.
  const COLOR_TRIPLETS: [number, number, number][] =
    [[120, 140, 255], [100, 200, 255], [150, 170, 255]];
  const SPRITE = 48; // sprite canvas size; glow radius = SPRITE/2
  const sprites = COLOR_TRIPLETS.map(([r, g, b]) => {
    const s = document.createElement('canvas');
    s.width = s.height = SPRITE;
    const sc = s.getContext('2d')!;
    const grad = sc.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
    grad.addColorStop(0, `rgba(255, 255, 255, 0.9)`);
    grad.addColorStop(0.18, `rgba(${r}, ${g}, ${b}, 0.55)`);
    grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.12)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    sc.fillStyle = grad;
    sc.fillRect(0, 0, SPRITE, SPRITE);
    return s;
  });

  const COUNT = Math.min(160, Math.max(60, Math.round((w * h) / 9000)));
  const particles = Array.from({ length: COUNT }, () => ({
    x: Math.random() * w, y: Math.random() * h,
    sprite: sprites[Math.floor(Math.random() * sprites.length)],
    size: 5 + Math.random() * 13,          // drawn sprite diameter in px
    speed: 0.12 + Math.random() * 0.18,    // slow drift
    phase: Math.random() * Math.PI * 2,    // twinkle offset
    life: Math.random() * 600,
  }));

  let t = Math.random() * 100;
  const SCALE = 0.010; // field frequency in px⁻¹

  // Lifecycle: the field greets you, then bows out after a few seconds so
  // it never distracts from typing; it returns for the success state.
  // fieldAlpha eases toward fieldTarget; at 0 the canvas is wiped (traces
  // included) and the rAF loop parks itself until woken.
  let surge = 1;          // particle speed multiplier; jumps when the report lands
  let fieldAlpha = 1;
  let fieldTarget = 1;
  let parked = false;
  const ENTRANCE_MS = 4500;
  let fadeTimer = setTimeout(() => { fieldTarget = 0; }, ENTRANCE_MS);

  const frame = () => {
    t += 0.0016;
    fieldAlpha += (fieldTarget - fieldAlpha) * 0.035;
    surge += (1 - surge) * 0.03;
    if (fieldTarget === 0 && fieldAlpha < 0.01) {
      ctx.clearRect(0, 0, w, h); // traces vanish with the motes
      parked = true;
      return; // stop scheduling frames while invisible
    }

    // Fast fade: only a whisper of a comet tail survives, no worm trails.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    ctx.fillRect(0, 0, w, h);
    // Additive blending makes overlapping motes bloom instead of muddying.
    ctx.globalCompositeOperation = 'lighter';

    for (const p of particles) {
      const angle = noise(p.x * SCALE, p.y * SCALE + t) * Math.PI * 4;
      p.x += Math.cos(angle) * p.speed * surge;
      p.y += Math.sin(angle) * p.speed * surge;
      p.life -= 1;
      if (p.life <= 0 || p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) {
        p.x = Math.random() * w; p.y = Math.random() * h;
        p.life = 300 + Math.random() * 600;
        continue;
      }
      // Gentle twinkle so the field breathes; fade in/out at life edges.
      const twinkle = 0.55 + 0.45 * Math.sin(t * 40 + p.phase);
      const edge = Math.min(1, p.life / 60);
      ctx.globalAlpha = 0.5 * twinkle * edge * fieldAlpha;
      ctx.drawImage(p.sprite, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    fxRaf = requestAnimationFrame(frame);
  };
  fxRaf = requestAnimationFrame(frame);

  // Encore while sending and on the success state: wake the field back up.
  watch([done, sending], ([isDone, isSending]) => {
    if (!isDone && !isSending) return;
    if (isDone) surge = 9;
    clearTimeout(fadeTimer);
    fieldTarget = 1;
    if (parked) {
      parked = false;
      fxRaf = requestAnimationFrame(frame);
    }
  });
});

onBeforeUnmount(() => {
  cancelAnimationFrame(fxRaf);
  fxObserver?.disconnect();
  fxObserver = null;
});
</script>

<template>
  <!-- Each bar has a Teleport of its own, there only while the bar is: one
       Teleport holding two hidden bars lost them once a screenshot was
       attached to the open form, and closing it threw and left it up (Ames
       2026-12-01, report 661). -->
  <Teleport v-if="settingUp" to="body">
    <div class="nge-fb-setup-bar" role="toolbar" aria-label="Screenshot setup">
      <span class="nge-fb-setup-text">Set up the screen, then</span>
      <button class="nge-fb-setup-go" type="button" @click="takeSetupShot">📸 Take screenshot</button>
      <button class="nge-fb-setup-back" type="button" @click="endSetup">Back to report</button>
    </div>
  </Teleport>
  <!-- Recording a video: the form steps aside, this small bar counts. -->
  <Teleport v-if="recState === 'countdown' || recState === 'recording'" to="body">
    <div class="nge-fb-setup-bar nge-fb-rec-bar" role="status" aria-live="polite">
      <template v-if="recState === 'countdown'">
        <span class="nge-fb-setup-text">Get ready. Recording starts in <b class="nge-fb-rec-count">{{ recCount }}</b></span>
        <button class="nge-fb-setup-back" type="button" @click="cancelVideo">Cancel</button>
      </template>
      <template v-else>
        <span class="nge-fb-rec-dot" aria-hidden="true"></span>
        <span class="nge-fb-setup-text">Recording {{ recClock }} of 0:{{ REC_MAX_S }}</span>
        <button class="nge-fb-setup-go" type="button" @click="stopVideo">Stop</button>
      </template>
    </div>
  </Teleport>
  <modal-overlay id="nge-feedback-modal" class="nge-feedback-modal" :class="{ 'nge-fb-hidden': settingUp || recState === 'countdown' || recState === 'recording' }" @hide="outsideClick">
    <div class="nge-fb-shell">
      <canvas ref="fxCanvas" class="nge-fb-fx" aria-hidden="true"></canvas>
      <button class="nge-fb-exit" type="button" aria-label="Close" @click="emit('hide')">×</button>

      <!-- The same capture + annotate + upload dialog the help request form
           uses. Teleported to <body>: .nge-overlay-content has a
           backdrop-filter, which would otherwise become the containing block
           for the dialog's position: fixed overlay and clip it to the modal. -->
      <Teleport to="body">
        <ScreenshotDialog
          :show="showScreenshotDialog"
          mode="attach"
          :whole-screen-now="shotWhole"
          hide-opener=".nge-fb-setup-bar"
          @close="onShotClosed"
          @attached="onScreenshotAttached"
        />
      </Teleport>

      <div v-if="sending && !done" class="nge-fb-sending" role="status" aria-live="polite">
        <GrowingNeuron :stage="stepsDone" :stages="sendSteps.length" :seed="neuronSeed" />
        <div class="nge-fb-sending-title">Sending your report</div>
        <ul class="nge-fb-steps">
          <li v-for="st in sendSteps" :key="st.key" class="nge-fb-step" :class="`nge-fb-step--${stepState(st.key)}`">
            <span class="nge-fb-step-mark" aria-hidden="true">{{ stepState(st.key) === 'done' ? '✓' : '' }}</span>
            <span>{{ st.label }}</span>
          </li>
        </ul>
      </div>

      <div v-else-if="!done" class="nge-fb-body">
        <div class="nge-fb-kicker">Transmission to the Pyr team</div>
        <div class="nge-fb-title"><span class="nge-fb-title-dot" aria-hidden="true">◆</span>Submit an issue</div>
        <div class="nge-fb-hint">Found a bug or have an idea? Tell us, it goes straight to the team.</div>
        <!-- Behind the live version: the bug may already be fixed (Ames 2026-10-07). -->
        <div v-if="version.newer" class="nge-fb-update" role="status">
          <span>A newer version of Pyr is out. Reload first: what you are seeing may already be fixed.</span>
          <button type="button" class="nge-fb-update-btn" @click="reloadForUpdate()">Reload now</button>
        </div>

        <div class="nge-fb-kind-label">What kind?</div>
        <div class="nge-fb-chips" :class="{ 'nge-fb-chips--need': needKind && !category }" role="radiogroup" aria-label="What kind of report">
          <button
            v-for="c in CATEGORIES" :key="c"
            class="nge-fb-chip nge-fb-kind"
            :class="[`nge-fb-kind--${c.toLowerCase()}`, { 'nge-fb-chip--active': category === c }]"
            role="radio" :aria-checked="category === c"
            @click="category = c; error = ''; needKind = false"
          ><span class="nge-fb-kind-icon" aria-hidden="true">{{ CATEGORY_ICON[c] }}</span>{{ c }}</button>
        </div>

        <input
          v-model="title"
          class="nge-fb-note nge-fb-headline"
          :maxlength="TITLE_MAX"
          placeholder="In a few words, what is it?"
          aria-label="In a few words, what is it?"
          @keydown.stop @keyup.stop @keypress.stop @keydown.enter.prevent
          @input="error = ''"
        />
        <button v-if="!detailsOpen" type="button" class="nge-fb-more" @click="detailsOpen = true">+ Add details (optional)</button>
        <div v-if="detailsOpen" class="nge-fb-fmt" role="toolbar" aria-label="Formatting">
          <button type="button" title="Bold (Ctrl+B)" @mousedown.prevent @click="fmtWrap('**', 'bold')"><b>B</b></button>
          <button type="button" title="Italics (Ctrl+I)" @mousedown.prevent @click="fmtWrap('*', 'italics')"><i>I</i></button>
          <button type="button" title="Bulleted list: each selected line becomes a bullet" @mousedown.prevent @click="fmtLines(false)">• List</button>
          <button type="button" title="Numbered list: each selected line gets a number" @mousedown.prevent @click="fmtLines(true)">1. List</button>
        </div>
        <textarea
          v-if="detailsOpen"
          ref="noteEl"
          v-model="message"
          class="nge-fb-note"
          rows="3"
          placeholder="What happened, and what did you expect? Which step or cell?"
          aria-label="Details"
          :maxlength="detailsMax"
          @keydown.stop="onNoteKey" @keyup.stop @keypress.stop
          @input="error = ''"
        ></textarea>
        <div v-if="detailsOpen" class="nge-fb-count" :class="{ 'nge-fb-count--full': message.length >= detailsMax }">
          <span>{{ message.length }} / {{ detailsMax }}</span>
          <button v-if="!detailsLong && message.length >= DETAILS_SHORT - 50" type="button" class="nge-fb-more nge-fb-more--inline" @click="detailsLong = true">I need to add more</button>
        </div>

        <label class="nge-fb-attach" title="The team opens it and sees exactly what you see">
          <input type="checkbox" v-model="attachView" />
          <span>Attach a link to my view</span>
        </label>
        <!-- With nothing to attach the box is greyed out and empty (Ames
             2026-10-19: it showed ticked, as if something would be sent). -->
        <label class="nge-fb-attach" :class="{ 'nge-fb-attach--off': !consoleCount }"
               title="Recent warnings and errors from this page, with passwords and tokens removed">
          <input type="checkbox" :checked="attachConsole && !!consoleCount" :disabled="!consoleCount"
                 @change="onConsoleToggle" />
          <span>Attach console errors ({{ consoleCount || 'none so far' }})</span>
        </label>

        <div class="nge-fb-shot-row">
          <div v-for="(u, i) in screenshotUrls" :key="u" class="nge-fb-shot-preview">
            <a :href="u" target="_blank" rel="noopener" title="Open full size">
              <img :src="u" :alt="`Attached screenshot ${i + 1}`" />
            </a>
            <button class="nge-fb-shot-remove" :disabled="sending" title="Remove screenshot"
                    aria-label="Remove screenshot" @click="clearScreenshot(i)">×</button>
          </div>
          <div v-if="shotUploading" class="nge-fb-shot-preview nge-fb-shot-pending" role="status">Attaching…</div>
          <button
            v-if="screenshotUrls.length < MAX_SHOTS"
            class="nge-fb-chip nge-fb-shot-btn"
            :disabled="sending"
            :title="`Capture the current view and mark it up with the pen. Any time in Pyr: ${SHOT_KEY_LABEL} or ${SHOT_KEY_ALT_LABEL}`"
            @click="showScreenshotDialog = true"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                 stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 8h3l2-2.5h8L18 8h3v11H3z"/>
              <circle cx="12" cy="13.5" r="3.8"/>
            </svg>
            <span>{{ screenshotUrls.length ? 'Add another' : 'Screenshot' }}</span>
          </button>
          <button v-if="screenshotUrls.length < MAX_SHOTS" class="nge-fb-setup-link" type="button" :disabled="sending"
                  title="Close this for a moment, open what the picture should show (Profile, Settings...), then take it"
                  @click="startSetup">or set up the screen first</button>
        </div>
        <!-- The screenshot key (report 644): for bugs that vanish when the mouse moves. -->
        <Transition name="nge-fb-tip">
          <div v-if="showKeyTip" class="nge-fb-keyhint">Tip: press <kbd>{{ SHOT_KEY_LABEL }}</kbd> or <kbd>{{ SHOT_KEY_ALT_LABEL }}</kbd> any time in Pyr. It takes the screenshot right away, without moving the mouse, and opens this form.</div>
        </Transition>

        <!-- A short video of the bug (report 644). -->
        <div v-if="recordable || recState === 'ready'" class="nge-fb-video">
          <button v-if="recState === 'idle'" class="nge-fb-chip nge-fb-shot-btn" type="button" :disabled="sending"
                  :title="`Record up to ${REC_MAX_S} seconds of Pyr to show what the bug does`" @click="startVideo">
            <span class="nge-fb-rec-dot nge-fb-rec-dot--still" aria-hidden="true"></span>
            <span>Record a video</span>
          </button>
          <span v-if="recState === 'idle'" class="nge-fb-video-note">Up to {{ REC_MAX_S }} seconds. Your browser asks which tab to share: pick this one. Kept for 7 days.</span>
          <div v-if="recState === 'ready' && videoPreview" class="nge-fb-video-preview">
            <video :src="videoPreview" controls muted playsinline preload="metadata" @loadedmetadata="onVideoMeta"></video>
            <div class="nge-fb-video-row">
              <span v-if="videoUploading" class="nge-fb-video-note">Uploading ({{ videoMb }} MB)…</span>
              <span v-else-if="videoError" class="nge-fb-video-note nge-fb-video-note--err">{{ videoError }}</span>
              <span v-else-if="videoUrl" class="nge-fb-video-note">✓ Video ready ({{ videoMb }} MB)</span>
              <button v-if="videoError" class="nge-fb-setup-link" type="button" @click="uploadVideo">Try again</button>
              <button class="nge-fb-setup-link" type="button" :disabled="sending" @click="removeVideo(); startVideo()">Record again</button>
              <button class="nge-fb-setup-link" type="button" :disabled="sending" @click="removeVideo">Remove</button>
            </div>
          </div>
        </div>

        <div v-if="error" class="nge-fb-err">{{ error }}</div>

        <div class="nge-fb-actions">
          <button class="nge-fb-submit" :disabled="sending" @click="submit">
            {{ sending ? 'Sending…' : 'Submit' }}
          </button>
          <button class="nge-fb-cancel" @click="emit('hide')" :title="hasDraft ? 'Close. What you wrote is kept for next time.' : undefined">Cancel</button>
          <button v-if="hasDraft && !sending" class="nge-fb-cancel nge-fb-clear" @click="clearDraft" title="Empty the form">Clear</button>
        </div>
      </div>

      <div v-else class="nge-fb-done holoscan holo-on" role="status" aria-live="polite" @click="emit('hide')">
        <span class="holoscan-line" aria-hidden="true"></span>
        <span class="nge-fb-corner nge-fb-corner--tl" aria-hidden="true"></span>
        <span class="nge-fb-corner nge-fb-corner--br" aria-hidden="true"></span>
        <!-- The same neuron, now lit end to end: the signal arrived. -->
        <GrowingNeuron arrived :seed="neuronSeed" />
        <div class="nge-fb-seal" aria-hidden="true">
          <svg viewBox="0 0 96 96">
            <circle class="nge-fb-seal-ticks" cx="48" cy="48" r="44"/>
            <circle class="nge-fb-seal-arc" cx="48" cy="48" r="37"/>
            <circle class="nge-fb-seal-ring" cx="48" cy="48" r="29" pathLength="100"/>
            <path class="nge-fb-seal-check" pathLength="100" d="M34 49.5 44 59 63 38.5"/>
          </svg>
          <span class="nge-fb-seal-wave"></span>
          <span class="nge-fb-seal-wave nge-fb-seal-wave--2"></span>
        </div>
        <div class="nge-fb-done-kicker">Signal received</div>
        <div class="nge-fb-done-text">Thank you! Your report reached the team.</div>
        <div class="nge-fb-done-next">We'll look into it!</div>
        <dl class="nge-fb-readout">
          <div v-for="(x, i) in sentWith" :key="x.k" class="nge-fb-readout-cell" :style="{ '--i': i }">
            <dt>{{ x.k }}</dt><dd>{{ x.v }}</dd>
          </div>
        </dl>
      </div>
    </div>
  </modal-overlay>
</template>

<style scoped>
.nge-feedback-modal { font-size: 0.9em; }
.nge-fb-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  /* Wide enough for text you can read (Ames 2026-12-01: "the text here is TINY"). */
  width: min(640px, calc(100vw - 48px));
  padding: 14px 18px;
}
/* Lives in .nge-overlay-blocker after mount: above the dim backdrop
   (z-index auto), below the .overlay-content dialog (z-index 100). */
.nge-fb-fx {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}
.nge-fb-exit {
  position: absolute;
  top: 0;
  right: 0;
  /* Over the sent message and its moving parts, and big enough to hit: it
     was 12px wide (synapse123, report 661). */
  z-index: 3;
  width: 36px;
  height: 36px;
  padding: 0;
  background: none;
  border: none;
  color: #889;
  font-size: 24px;
  cursor: pointer;
  line-height: 1;
}
.nge-fb-exit:hover { color: #ccd; }
/* ── The form, dressed like the tutorial boxes (Ames 2026-11-12: "stylize this box too") ── */
/* A short window scrolls the form; the close button stays put. */
.nge-fb-body {
  position: relative; z-index: 1; box-sizing: border-box; padding: 6px;
  max-height: calc(100vh - 110px); overflow-y: auto; overflow-x: hidden;
  scrollbar-width: thin; scrollbar-color: rgba(126, 224, 255, 0.4) transparent;
}
.nge-fb-kicker {
  font: 600 13px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.16em; text-transform: uppercase;
  color: rgba(126, 224, 255, 0.8); margin: 0 40px 8px 0;
}
.nge-fb-title {
  display: flex; align-items: center; gap: 9px;
  font: 700 22px 'Orbitron', 'Inter', sans-serif;
  letter-spacing: 0.1em; text-transform: uppercase;
  color: #f2f8ff; text-shadow: 0 0 12px rgba(126, 224, 255, 0.35);
  margin-bottom: 6px;
}
.nge-fb-title-dot { color: #7ee0ff; font-size: 0.7em; filter: drop-shadow(0 0 5px rgba(126, 224, 255, 0.8)); }
.nge-fb-kind-label {
  font: 600 13px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.14em; text-transform: uppercase;
  color: #b4c6e6; margin-bottom: 9px;
}
.nge-fb-hint {
  font-size: 16px; line-height: 1.4;
  color: #b9c6dc;
  margin-bottom: 16px;
}
.nge-fb-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.nge-fb-chip {
  font-size: 15px;
  padding: 6px 14px;
  border-radius: 16px;
  color: #bcd;
  background: rgba(120, 140, 255, 0.08);
  border: 1px solid rgba(120, 140, 255, 0.2);
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s;
}
.nge-fb-chip:hover { background: rgba(120, 140, 255, 0.16); }
.nge-fb-chip--active {
  background: rgba(120, 140, 255, 0.28);
  border-color: rgba(150, 170, 255, 0.6);
  color: #fff;
}
/* Bug, Idea, Other: each its own color once chosen. */
.nge-fb-kind {
  --kind: 126, 224, 255;
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 16px; font-weight: 600; padding: 8px 18px; border-radius: 8px;
  color: #c9d6ee; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(160, 190, 230, 0.25);
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s, color 0.15s, transform 0.15s;
}
.nge-fb-kind:hover { background: rgba(var(--kind), 0.1); border-color: rgba(var(--kind), 0.5); color: #fff; }
.nge-fb-kind--bug { --kind: 255, 140, 120; }
.nge-fb-kind--idea { --kind: 255, 214, 102; }
.nge-fb-kind--other { --kind: 186, 150, 255; }
.nge-fb-kind.nge-fb-chip--active {
  color: #fff; background: rgba(var(--kind), 0.2); border-color: rgba(var(--kind), 0.9);
  box-shadow: 0 0 12px rgba(var(--kind), 0.35), inset 0 0 8px rgba(var(--kind), 0.15);
  transform: translateY(-1px);
}
.nge-fb-kind-icon { font-size: 1.05em; line-height: 1; }
/* Submit pressed with no kind chosen: the chips call for one. */
.nge-fb-chips--need .nge-fb-kind { border-color: rgba(255, 196, 120, 0.85); animation: nge-fb-need 0.9s ease-in-out 2; }
@keyframes nge-fb-need { 50% { box-shadow: 0 0 12px rgba(255, 196, 120, 0.55); } }
.nge-fb-note.nge-fb-headline { box-sizing: border-box; min-height: 0; resize: none; padding: 9px 10px; }
.nge-fb-more {
  display: block; background: none; border: none; padding: 2px 0; margin: 2px 0 8px;
  color: #9db3ff; font: inherit; font-size: 15px; cursor: pointer;
}
.nge-fb-more:hover { color: #c5d3ff; text-decoration: underline; }
.nge-fb-count { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: -2px 0 8px; font-size: 14px; color: #a3b3d4; }
.nge-fb-count--full span { color: #ffd08a; }
.nge-fb-more--inline { display: inline; margin: 0; }
.nge-fb-note {
  width: 100%;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  color: #e3e8f5;
  /* Big enough to read while typing (Nseraf, #401): a fixed size, not a
     fraction of the modal's small text. */
  font-size: 17px;
  line-height: 1.45;
  font-family: inherit;
  padding: 8px 10px;
  resize: vertical;
  min-height: 96px;
}
.nge-fb-note:focus { outline: none; border-color: rgba(126, 224, 255, 0.6); box-shadow: 0 0 0 3px rgba(126, 224, 255, 0.12), 0 0 14px rgba(126, 224, 255, 0.15); }
.nge-fb-note::placeholder { color: #8b95ab; }
.nge-fb-err { color: #ff9d9d; font-size: 15px; margin-top: 6px; }
.nge-fb-attach {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 10px;
  font-size: 15px;
  line-height: 1.35;
  color: #c0cde0;
  cursor: pointer;
}
.nge-fb-attach input { accent-color: #7890ff; width: 17px; height: 17px; flex: none; margin: 0; }
.nge-fb-attach--off { opacity: 0.45; cursor: default; }
.nge-fb-attach--off input { cursor: default; }
.nge-fb-shot-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 10px;
}
.nge-fb-shot-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.nge-fb-shot-btn:disabled { opacity: 0.5; cursor: default; }
.nge-fb-fmt { display: flex; gap: 4px; margin: 6px 0 4px; }
.nge-fb-fmt button {
  padding: 3px 11px; font-size: 14.5px; line-height: 1.6; cursor: pointer; border-radius: 6px;
  color: #b9c6e6; background: rgba(120, 140, 255, 0.08); border: 1px solid rgba(120, 140, 255, 0.25);
}
.nge-fb-fmt button:hover { color: #e6ecff; background: rgba(120, 140, 255, 0.18); }
.nge-fb-setup-link {
  margin-left: 10px; padding: 0; border: none; background: none; cursor: pointer;
  font-size: 15px; color: #a9b9de; text-decoration: underline; text-underline-offset: 3px;
}
.nge-fb-setup-link:hover:not(:disabled) { color: #c8d4ff; }
/* The screenshot key, and the video (report 644). */
.nge-fb-tip-leave-active { transition: opacity 0.4s; }
.nge-fb-tip-leave-to { opacity: 0; }
.nge-fb-keyhint { margin-top: 10px; font-size: 15px; line-height: 1.5; color: #b0bedd; }
.nge-fb-keyhint kbd {
  display: inline-block; padding: 0 5px; border-radius: 4px; font: 13.5px/1.5 'Inter', sans-serif; color: #dfe6ff;
  background: rgba(120, 140, 255, 0.14); border: 1px solid rgba(120, 140, 255, 0.35);
}
.nge-fb-shot-pending { display: inline-flex; align-items: center; height: 40px; padding: 0 12px; line-height: 1; font-size: 15px; color: #aab6d8; }
.nge-fb-video { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
.nge-fb-video-note { font-size: 15px; line-height: 1.4; color: #b0bedd; flex: 1 1 160px; }
.nge-fb-video-note--err { color: #ff9a9a; }
.nge-fb-video-preview { width: 100%; }
.nge-fb-video-preview video {
  display: block; width: 100%; max-height: min(220px, 30vh); background: #000; border-radius: 8px;
  border: 1px solid rgba(120, 140, 255, 0.3);
}
.nge-fb-video-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 0; margin-top: 6px; }
.nge-fb-video-row .nge-fb-setup-link:first-of-type { margin-left: 0; }
.nge-fb-rec-dot {
  display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #ff4d5e; flex: none;
  box-shadow: 0 0 8px rgba(255, 77, 94, 0.8); animation: nge-fb-rec-blink 1s steps(2, start) infinite;
}
.nge-fb-rec-dot--still { animation: none; box-shadow: none; }
@keyframes nge-fb-rec-blink { to { opacity: 0.25; } }
.nge-fb-rec-bar { max-width: calc(100vw - 32px); flex-wrap: wrap; justify-content: center; }
.nge-fb-rec-count { color: #fff; font-size: 1.15em; }
/* While the screen is set up, the form (and its dim backdrop) steps aside. */
.nge-feedback-modal.nge-fb-hidden { display: none; }
.nge-fb-setup-bar {
  position: fixed; top: 54px; left: 50%; transform: translateX(-50%); z-index: 2147483000;
  display: flex; align-items: center; gap: 10px; padding: 7px 8px 7px 14px;
  background: rgba(8, 14, 28, 0.94); border: 1px solid rgba(120, 150, 255, 0.45); border-radius: 999px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5), 0 0 18px rgba(90, 130, 255, 0.25);
  font: 13px 'Inter', sans-serif; color: #c8d4f0; animation: nge-fb-setup-in 0.25s ease-out;
}
@keyframes nge-fb-setup-in { from { opacity: 0; transform: translate(-50%, -8px); } }
.nge-fb-setup-go {
  padding: 6px 14px; border-radius: 999px; border: none; cursor: pointer;
  background: rgba(90, 130, 255, 0.95); color: #fff; font-weight: 600; font-size: 13px;
}
.nge-fb-setup-go:hover { background: rgba(110, 150, 255, 1); }
.nge-fb-setup-back {
  padding: 6px 12px; border-radius: 999px; cursor: pointer; font-size: 12px;
  background: none; color: #99a6c4; border: 1px solid rgba(255, 255, 255, 0.14);
}
.nge-fb-setup-back:hover { color: #dde4f5; border-color: rgba(255, 255, 255, 0.3); }
.nge-fb-shot-preview {
  position: relative;
  display: inline-block;
  border-radius: 8px;
  border: 1px solid rgba(120, 140, 255, 0.3);
  background: rgba(0, 0, 0, 0.35);
  overflow: hidden;
  line-height: 0;
}
.nge-fb-shot-preview img {
  display: block;
  max-width: 120px;
  max-height: 68px;
  object-fit: contain;
}
.nge-fb-shot-remove {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(4, 6, 14, 0.8);
  color: #ccd;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.nge-fb-shot-remove:hover { color: #fff; border-color: rgba(150, 170, 255, 0.6); }
.nge-fb-actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}
.nge-fb-submit {
  padding: 11px 28px;
  font: 700 15px 'Orbitron', 'Inter', sans-serif;
  letter-spacing: 0.12em; text-transform: uppercase;
  color: #04121f;
  background: linear-gradient(135deg, #7ee0ff, #8fa8ff);
  border: 1px solid rgba(160, 230, 255, 0.9);
  border-radius: 7px;
  box-shadow: 0 0 14px rgba(126, 224, 255, 0.35);
  cursor: pointer;
  transition: box-shadow 0.15s, transform 0.15s;
}
.nge-fb-submit:hover:not(:disabled) { box-shadow: 0 0 20px rgba(126, 224, 255, 0.6); transform: translateY(-1px); }
.nge-fb-submit:disabled { opacity: 0.5; cursor: default; }
.nge-fb-cancel {
  padding: 9px 20px;
  font-size: 16px;
  color: #b4bccd;
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 7px;
  cursor: pointer;
}
.nge-fb-cancel:hover { color: #ccd; border-color: rgba(255, 255, 255, 0.25); }
.nge-fb-clear { margin-left: auto; border-color: transparent; }
/* ── Sending: a neuron that grows as the report goes, and the real steps ── */
.nge-fb-sending {
  display: flex; flex-direction: column; align-items: center;
  gap: 12px; padding: 22px 12px 18px;
}
.nge-fb-sending-title { font-size: 19px; font-weight: 700; color: #eef; }
.nge-fb-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; align-self: center; }
.nge-fb-step { display: flex; align-items: center; gap: 9px; font-size: 16px; color: #8b98b2; transition: color 0.2s; }
.nge-fb-step-mark {
  width: 16px; height: 16px; flex-shrink: 0; border-radius: 50%;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 700; color: #06231a;
  border: 1.5px solid rgba(120, 140, 180, 0.4);
}
.nge-fb-step--now { color: #e6eeff; }
.nge-fb-step--now .nge-fb-step-mark {
  border-color: #7ee0ff; box-shadow: 0 0 8px rgba(126, 224, 255, 0.7);
  animation: nge-fb-step-now 1s ease-in-out infinite;
}
.nge-fb-step--done { color: #9fb3cc; }
.nge-fb-step--done .nge-fb-step-mark { background: #34e6a8; border-color: #34e6a8; }
@keyframes nge-fb-step-now { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.25); } }
@media (prefers-reduced-motion: reduce) {
  .nge-fb-step--now .nge-fb-step-mark { animation: none; }
}
.nge-fb-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 18px 20px 20px;
  min-width: 0;
  cursor: pointer;
  /* Host requirements for the scan pass (scifi-ui scan-pass.css). */
  position: relative;
  overflow: hidden;
  border-radius: 8px;
}
/* Instrument corners, as on the scifi-ui hologram tank. */
.nge-fb-corner { position: absolute; width: 16px; height: 16px; border-color: rgba(126, 240, 200, 0.85); filter: drop-shadow(0 0 5px rgba(52, 230, 168, 0.7)); animation: nge-fb-rise 0.4s ease-out 0.15s both; }
.nge-fb-corner--tl { left: 4px; top: 4px; border-left: 2px solid; border-top: 2px solid; border-top-left-radius: 6px; }
.nge-fb-corner--br { right: 4px; bottom: 4px; border-right: 2px solid; border-bottom: 2px solid; border-bottom-right-radius: 6px; }

@keyframes nge-fb-light { to { stroke-dashoffset: 0; } }
@keyframes nge-fb-rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }

/* The seal: tick ring, a turning arc, and a check that draws itself. */
.nge-fb-seal { position: relative; width: 96px; height: 96px; margin: 2px 0 4px; }
.nge-fb-seal svg { width: 100%; height: 100%; overflow: visible; }
.nge-fb-seal-ticks {
  fill: none; stroke: rgba(126, 224, 255, 0.5); stroke-width: 4; stroke-dasharray: 1 8.87;
  transform-origin: 48px 48px; animation: nge-fb-spin 24s linear infinite, nge-fb-rise 0.4s ease-out 0.5s both;
}
.nge-fb-seal-arc {
  fill: none; stroke: rgba(52, 230, 168, 0.75); stroke-width: 1.5; stroke-linecap: round; stroke-dasharray: 46 28 12 147;
  transform-origin: 48px 48px; animation: nge-fb-spin 5s linear infinite reverse, nge-fb-rise 0.4s ease-out 0.6s both;
}
.nge-fb-seal-ring {
  fill: rgba(0, 220, 120, 0.1); stroke: #34e6a8; stroke-width: 2; stroke-linecap: round;
  stroke-dasharray: 100; stroke-dashoffset: 100; transform-origin: 48px 48px; transform: rotate(-90deg);
  filter: drop-shadow(0 0 6px rgba(52, 230, 168, 0.7));
  animation: nge-fb-light 0.55s ease-out 0.7s forwards;
}
.nge-fb-seal-check {
  fill: none; stroke: #c8ffe9; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round;
  stroke-dasharray: 100; stroke-dashoffset: 100;
  filter: drop-shadow(0 0 6px rgba(52, 230, 168, 0.95));
  animation: nge-fb-light 0.4s cubic-bezier(.5, 0, .2, 1) 1.1s forwards;
}
.nge-fb-seal-wave {
  position: absolute; inset: 19px; border-radius: 50%; border: 1.5px solid rgba(52, 230, 168, 0.8);
  opacity: 0; animation: nge-fb-wave 1.2s ease-out 1.25s forwards;
}
.nge-fb-seal-wave--2 { animation-delay: 1.45s; border-color: rgba(126, 224, 255, 0.6); }
@keyframes nge-fb-spin { to { rotate: 360deg; } }
@keyframes nge-fb-wave { 0% { opacity: 0.9; transform: scale(1); } 100% { opacity: 0; transform: scale(2.7); } }

.nge-fb-done-kicker {
  font-family: 'Consolas', 'Monaco', monospace; font-size: 14px; font-weight: 700;
  letter-spacing: 0.22em; text-transform: uppercase; color: #34e6a8;
  animation: nge-fb-rise 0.4s ease-out 1.2s both;
}
.nge-fb-done-text { color: #f0f6ff; text-align: center; font-size: 20px; font-weight: 700; animation: nge-fb-rise 0.4s ease-out 1.3s both; }
.nge-fb-done-next { color: #b9c9de; font-size: 16px; text-align: center; max-width: 300px; animation: nge-fb-rise 0.4s ease-out 1.45s both; }
/* What went with it, as a data readout. */
.nge-fb-readout { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); width: 100%; box-sizing: border-box; gap: 6px; margin: 10px 0 0; }
.nge-fb-readout-cell {
  display: flex; flex-direction: column; gap: 2px; padding: 5px 9px; min-width: 62px;
  border: 1px solid rgba(74, 150, 224, 0.3); border-radius: 6px; background: rgba(8, 16, 30, 0.6);
  animation: nge-fb-rise 0.35s ease-out calc(1.6s + var(--i, 0) * 0.08s) both;
}
.nge-fb-readout dt { font-family: 'Consolas', 'Monaco', monospace; font-size: 12.5px; letter-spacing: 0.1em; text-transform: uppercase; color: #8ba6cc; }
.nge-fb-readout dd { margin: 0; font-size: 15px; font-weight: 600; color: #dcebff; white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .nge-fb-done *, .nge-fb-done *::before { animation-duration: 0.01s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; }
  .nge-fb-seal-wave { display: none; }
}

/* ── Scan pass on the success state ──
   Ported verbatim from scifi-ui components/scan-pass.css (the "light bar"):
   a band that passes ONCE when the panel appears, and never loops. The
   .holo-on class is on the element at insert time, so the pass fires the
   moment the success state mounts. Values carried across unmodified per the
   kit's porting discipline; only the trigger differs (mount instead of
   hover), which is the touch path the kit itself defines. */
.holoscan > .holoscan-line {
  position: absolute; left: 0; right: 0; top: 0; height: 9%; z-index: 2;
  pointer-events: none; opacity: 0;
  background: linear-gradient(180deg, transparent,
    rgb(var(--holo-cyan, 126 224 255) / .13), transparent);
}
@keyframes holoscan-pass {
  from { transform: translateY(-100%); opacity: 0; }
  12%  { opacity: 1; }
  88%  { opacity: 1; }
  to   { transform: translateY(1100%); opacity: 0; }
}
.holoscan.holo-on > .holoscan-line {
  animation: holoscan-pass 1600ms cubic-bezier(.22, .9, .28, 1);
}
@media (prefers-reduced-motion: reduce) {
  .holoscan.holo-on > .holoscan-line { animation: none; opacity: 0; }
}
.nge-fb-update {
  display: flex; align-items: center; gap: 10px; margin: 8px 0 4px; padding: 8px 10px;
  border: 1px solid rgba(53, 181, 255, 0.45); border-radius: 8px; background: rgba(53, 181, 255, 0.08);
  font-size: 15px; line-height: 1.4; color: #cfe2f7;
}
.nge-fb-update span { flex: 1; }
.nge-fb-update-btn {
  flex-shrink: 0; font: 600 13px 'Orbitron', 'Inter', sans-serif; letter-spacing: 0.12em; text-transform: uppercase;
  padding: 6px 10px; border-radius: 6px; cursor: pointer;
  background: rgba(53, 181, 255, 0.18); border: 1px solid rgba(53, 181, 255, 0.75); color: #eef7ff;
}
.nge-fb-update-btn:hover { background: rgba(53, 181, 255, 0.3); }
.nge-fb-update-btn:focus-visible { outline: 2px solid rgb(124, 196, 255); outline-offset: 2px; }
</style>
