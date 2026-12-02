/**
 * A link that takes the player to another dataset opens in a new tab, so the
 * work on screen stays where it is (annkri, report 673: "i have clicked way to
 * many times on links and lost all my progress"; Ames 2026-12-02: "Yes, new
 * tab"). Only for a click: start up and tours that switch on their own stay in
 * this tab, which also means a new tab never opens another one.
 */
import { StatusMessage } from 'neuroglancer/status';

/** Opens url in a new tab. False when it was not a click or the browser
 *  blocked the tab: the caller then goes on in this tab as before. */
export function openInNewTab(url: string): boolean {
  const act = (navigator as any).userActivation;
  if (act && !act.isActive) return false;
  let w: Window | null = null;
  try { w = window.open(url, '_blank'); } catch { w = null; }
  if (!w) return false;
  try { w.opener = null; } catch { /* the new tab keeps a link back; harmless */ }
  try { StatusMessage.showTemporaryMessage('Opened in a new tab, so your work here stays put.', 4000); } catch { /* */ }
  return true;
}
