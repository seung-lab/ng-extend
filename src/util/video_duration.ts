/** A WebM recorded in the browser (bug report videos, util/report_capture.ts)
 *  has no length written in it, so a player shows no time bar until it has
 *  seen the end. Seek far, then back, to make it look. Call on loadedmetadata. */
export function fixVideoDuration(v: HTMLVideoElement): void {
  if (v.duration !== Infinity) return;
  const back = () => { v.removeEventListener('timeupdate', back); v.currentTime = 0; };
  v.addEventListener('timeupdate', back);
  v.currentTime = 1e7;
}
