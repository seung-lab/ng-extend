import DOMPurify from 'dompurify';
import { marked } from 'marked';

/** One policy for streamed Guide text and stored player/notification text. */
export function renderSafeMarkdown(text: string, notification = false): string {
  let html: string;
  // A line that starts with a typed or pasted bullet ("• ") is a list item,
  // as "- " is (Ames 2026-10-16, Update submitter).
  const md = String(text || '').replace(/^([ \t]*)[•·◦▪‣][ \t]+/gm, '$1- ');
  try {
    html = marked.parse(md, { gfm: true, breaks: true, async: false }) as string;
  } catch {
    html = md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'mark', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a', 'h1', 'h2', 'h3', 'h4', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['href', 'title'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    // No script/data URLs or remote images. Relative links stay on this origin.
    ALLOWED_URI_REGEXP: /^(?:https:\/\/|\/(?!\/)|#)/i,
  });
  const template = document.createElement('template');
  template.innerHTML = clean;
  for (const link of Array.from(template.content.querySelectorAll('a'))) {
    // An in-game link (#nge-...) is handled where it is clicked and never
    // opens a new tab (Ames 2026-12-04: "This type of link should not open
    // in a new tab"). Pages and sites still do.
    // A view link (#!...) still opens in a new tab, as before.
    const href = link.getAttribute('href') || '', inGame = href.startsWith('#') && !href.startsWith('#!');
    if (!inGame) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
    if (notification) link.className = 'nge-notif-link';
    if (inGame) { link.classList.add('nge-md-hash'); guardHashLinks(); }
  }
  return template.innerHTML;
}

/** An in-game link nobody handled stays put: the address bar's # is where
 *  Pyr keeps the view, so following it showed "Error parsing state". Runs
 *  after the panel's own click handler, which acts on the links it knows. */
let guarded = false;
function guardHashLinks() {
  if (guarded) return;
  guarded = true;
  document.addEventListener('click', e => {
    const a = (e.target as HTMLElement | null)?.closest?.('a.nge-md-hash');
    if (a && !e.defaultPrevented) e.preventDefault();
  });
}
