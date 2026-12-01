/**
 * Neuroglancer's own bottom line messages, in the players' words (Nseraf,
 * reports 631 and 642). Raw lines such as "Cannot merge a hidden segment."
 * or 'The selected layer ("stroeh_mouse_retina") does not have an active
 * annotation tool.' came as tiny text under the cut and merge bars and lifted
 * the bars as they came. main.ts (watchStatusLines) hides each line listed
 * here and shows its words in the cut and merge pop-up instead: red for
 * something that went wrong, blue for a hint.
 */

export interface StatusWords {
  text: string;
  /** 'info' is a hint (blue), 'error' something that failed (red). */
  kind: 'info' | 'error';
  ms: number;
}

const HINT_MS = 5000;

const TABLE: { re: RegExp; words: (m: RegExpExecArray) => string; kind: 'info' | 'error'; ms?: number }[] = [
  { re: /does not have an active annotation tool/, kind: 'info',
    words: () => 'Pick the Annotate tool first, then click to add a point.' },
  { re: /^the annotate command requires a layer to be selected/, kind: 'info',
    words: () => 'Pick a layer first. Then pick the Annotate tool and click to add a point.' },
  { re: /^cannot merge a hidden segment/, kind: 'info',
    words: () => 'That piece is hidden. Show it first, then click it to merge.' },
  { re: /^cannot merge segment with itself/, kind: 'info',
    words: () => 'Both points are on the same piece. Click a different piece to merge.' },
  { re: /^maximum of (\d+) simultan/, kind: 'info',
    words: m => `You can queue up to ${m[1]} merges at once. Submit these first.` },
  { re: /^can't hide active multicut segment/, kind: 'info',
    words: () => "You can't hide the cell you are cutting. Leave cut mode first." },
  { re: /^can't deselect active multicut segment/, kind: 'info',
    words: () => "You can't take away the cell you are cutting. Leave cut mode first." },
  { re: /^must select both red and blue groups/, kind: 'info',
    words: () => 'Place at least one red point and one blue point, then submit the cut.' },
  { re: /^the selected supervoxel is of an unselected segment/, kind: 'info',
    words: () => 'That point is on another cell. Put cut points only on the cell you are cutting.' },
  { re: /^no split found/, kind: 'error', ms: 8000,
    words: () => 'No cut was found between your red and blue points. Try moving them farther apart.' },
];

/** The player's words for a raw status line, or null when it is not listed. */
export function statusWords(raw: string): StatusWords | null {
  const lower = raw.replace(/\s*dismiss\s*$/i, '').trim().toLowerCase();
  for (const row of TABLE) {
    const m = row.re.exec(lower);
    if (m) return { text: row.words(m), kind: row.kind, ms: row.ms ?? HINT_MS };
  }
  return null;
}
