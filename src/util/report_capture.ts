/**
 * Bug report pictures and videos (report 644, synapse123: "I had a hard time
 * screenshotting some bugs, since they don't appear when I move my mouse to
 * click the screenshot button"; Ames 2026-11-30: "keyboard shortcut for
 * screenshot", and short videos that "load and process quickly").
 *
 * 1. The screenshot key, F9 (or Alt+Shift+S). The page is copied the moment
 *    the key goes down, before anything opens or moves, then the report form
 *    opens with the picture attached. Neither key is bound in neuroglancer or
 *    Pyr (checked against util/key_list.ts and neuroglancer's
 *    default_input_event_bindings: Alt+Shift only takes = there).
 * 2. A short screen recording: the browser's own tab capture
 *    (getDisplayMedia, the only way to get the panels and pop-ups as well as
 *    the 3D view), at most REC_MAX_S seconds, 720p, about 1 Mbps WebM, so a
 *    whole clip is 1 to 3 MB and uploads in a moment. Where a browser has no
 *    tab capture, the viewer's own canvas is recorded instead.
 *    Videos are kept 7 days (scripts/cleanup-screenshots.mjs, cleanReportVideos).
 */
import { capturePage, warmPageCapture, CAPTURE_SKIP } from './page_capture';
import { isMac } from './platform';

export const SHOT_KEY_LABEL = 'F9';
export const SHOT_KEY_ALT_LABEL = isMac() ? 'Option+Shift+S' : 'Alt+Shift+S';
/** The event the report form listens for: detail is the picture. */
export const QUICK_SHOT_EVENT = 'nge:quick-report-shot';

export function isShotKey(e: KeyboardEvent): boolean {
  if (e.repeat) return false;
  if (e.code === 'F9' && !e.ctrlKey && !e.metaKey && !e.altKey) return true;
  // By the key's place, not its letter: Option+Shift+S types Í on a Mac.
  return e.code === 'KeyS' && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey;
}

let busy = false;
/** A small note at the bottom of the screen, left out of the picture. */
function flash(text: string, ms: number): () => void {
  const el = document.createElement('div');
  el.setAttribute(CAPTURE_SKIP, '');
  el.setAttribute('role', 'status');
  el.textContent = text;
  el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100000;' +
    'padding:8px 14px;border-radius:8px;background:rgba(10,14,30,0.92);color:#dfe6ff;font:13px system-ui,sans-serif;' +
    'border:1px solid rgba(120,150,255,0.5);box-shadow:0 4px 18px rgba(0,0,0,0.5);pointer-events:none;max-width:calc(100vw - 32px);';
  document.body.appendChild(el);
  let gone = false;
  const remove = () => { if (!gone) { gone = true; el.remove(); } };
  if (ms > 0) setTimeout(remove, ms);
  return remove;
}

/** The next frame on screen (a hidden page draws none: then a moment). */
function painted(): Promise<void> {
  return new Promise(resolve => {
    const t = setTimeout(resolve, 120);
    requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); resolve(); }, 0));
  });
}

/** Copy the page now, then ask the report form to open with it. */
export async function takeQuickShot(): Promise<void> {
  if (busy) return;
  busy = true;
  // The note first, painted before the copy starts: the copy holds the page
  // for a moment, and the note came only after it (Ames 2026-12-01). It is
  // never in the picture itself.
  const hide = flash('Taking a screenshot for your report…', 0);
  await painted();
  try {
    const canvas = await capturePage(12000, true);
    document.dispatchEvent(new CustomEvent(QUICK_SHOT_EVENT, { detail: canvas }));
  } catch (e: any) {
    console.warn('[report] screenshot key failed:', e);
    flash('That screenshot did not work. Open Submit an issue and press Screenshot instead.', 5000);
  } finally {
    busy = false;
    hide();
  }
}

/** The screenshot key, on the window in the capture phase so neuroglancer
 *  never sees it. Works while typing too: F9 types nothing. */
export function installShotKey(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!isShotKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void takeQuickShot();
  };
  window.addEventListener('keydown', onKey, true);
  // Fonts fetched ahead of time: the copy then starts on the key press itself.
  const warm = setTimeout(() => {
    const idle = (window as any).requestIdleCallback as ((cb: () => void) => void) | undefined;
    if (idle) idle(warmPageCapture); else warmPageCapture();
  }, 15000);
  return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(warm); };
}

// ── Screen recording ─────────────────────────────────────────────────────

export const REC_MAX_S = 20;
export const REC_MAX_BYTES = 6 * 1024 * 1024;
const REC_BITS = 1_000_000;

function pickType(): string {
  const MR = (window as any).MediaRecorder;
  if (!MR) return '';
  for (const t of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']) {
    try { if (MR.isTypeSupported(t)) return t; } catch { /* try the next */ }
  }
  return '';
}

export function canRecord(): boolean {
  if (typeof window === 'undefined' || !(window as any).MediaRecorder || !pickType()) return false;
  if ((navigator.mediaDevices as any)?.getDisplayMedia) return true;
  return typeof (HTMLCanvasElement.prototype as any).captureStream === 'function';
}

/** Ask for the tab (or, with no tab capture, the viewer's canvas). Must be
 *  called straight from a click: the browser only asks after one. */
export async function getRecordingStream(): Promise<{ stream: MediaStream; whole: boolean }> {
  const md = navigator.mediaDevices as any;
  if (md?.getDisplayMedia) {
    const stream: MediaStream = await md.getDisplayMedia({
      video: { displaySurface: 'browser', width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 }, frameRate: { ideal: 15, max: 24 } },
      audio: false,
      preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude',
    });
    return { stream, whole: true };
  }
  const canvas: HTMLCanvasElement | undefined = (window as any).viewer?.display?.canvas;
  if (!canvas || typeof (canvas as any).captureStream !== 'function') throw new Error('This browser cannot record the screen.');
  return { stream: (canvas as any).captureStream(15), whole: false };
}

export interface Recording {
  /** Stop early. The clip still comes back. */
  stop(): void;
  /** The clip, once stopped (by stop(), the time limit, or the browser's own Stop sharing). */
  done: Promise<Blob>;
}

/** Record a stream for at most REC_MAX_S seconds. onTick gets the seconds recorded. */
export function startRecording(stream: MediaStream, onTick: (s: number) => void): Recording {
  const type = pickType();
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: REC_BITS });
  const parts: Blob[] = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
  const t0 = Date.now();
  const tick = setInterval(() => {
    const s = (Date.now() - t0) / 1000;
    onTick(Math.min(REC_MAX_S, s));
    if (s >= REC_MAX_S) stop();
  }, 250);
  function stop() {
    clearInterval(tick);
    if (rec.state !== 'inactive') rec.stop();
  }
  // The browser's own "Stop sharing" ends the track: end the clip there too.
  stream.getVideoTracks().forEach(t => t.addEventListener('ended', stop));
  const done = new Promise<Blob>((resolve, reject) => {
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(parts, { type: type.split(';')[0] || 'video/webm' });
      if (!blob.size) reject(new Error('The recording came out empty.')); else resolve(blob);
    };
    rec.onerror = (e: any) => { stop(); reject(e?.error || new Error('The recording stopped.')); };
  });
  rec.start(1000);
  return { stop, done };
}
