/**
 * Where a Beta request stands on the Access page: Asked (waiting on us),
 * Emailed, Waitlist or Removed. Shared by the Access page's columns and the
 * Access button's number on the Triage tab (Ames 2026-12-02: "it should only
 * show the new ppl on the list"), so the two always agree.
 */
export type BetaStage = 'asked' | 'emailed' | 'later' | 'removed';
export interface BetaPerson { email: string; asked_at: string | null; ew_name_set_at: string | null }
export type BetaMarks = Record<string, { mark: string; at: string }>;
export type SentAt = Record<string, { at: string }>;

export function betaStage(p: BetaPerson, marks: BetaMarks, waitSent: SentAt, asked: SentAt): BetaStage {
  const mk = marks[p.email];
  const fresh = mk && String(mk.at) >= String(p.asked_at);
  if (fresh && mk.mark === 'removed') return 'removed';
  // Waitlist (was Later, renamed by Ames 2026-12-01): off the Asked list, kept
  // for when we take people new to EyeWire (Ames 2026-11-10: "add to queue for later").
  if (fresh && mk.mark === 'listed') return 'later';
  // Told they are on the list (Ames 2026-11-30: "they should move to the
  // list, no?"): on the Waitlist, unless something newer says otherwise: put
  // Back to Asked, emailed for their EyeWire name, or the name they replied
  // with typed in.
  const ws = waitSent[p.email], ak = asked[p.email];
  if (ws && String(ws.at) >= String(p.asked_at)
    && !(fresh && mk.mark === 'waiting' && String(mk.at) >= String(ws.at))
    && !(ak && String(ak.at) > String(ws.at))
    && !(p.ew_name_set_at && String(p.ew_name_set_at) > String(ws.at))) return 'later';
  // Emailed: we asked them by email after they asked, and wait on their reply
  // (Ames 2026-11-12: "put emailed into a separate column"). Back to Asked once
  // we have typed in the EyeWire name they replied with.
  if (ak && String(ak.at) >= String(p.asked_at) && !(p.ew_name_set_at && String(p.ew_name_set_at) >= String(ak.at))) return 'emailed';
  return 'asked';
}

/** When the stage began, for the Access page's "since". */
export function betaSince(stage: BetaStage, p: BetaPerson, marks: BetaMarks, waitSent: SentAt, asked: SentAt): string | null {
  if (stage === 'asked') return p.asked_at;
  if (stage === 'emailed') return asked[p.email]?.at ?? null;
  const mk = marks[p.email];
  if (stage === 'removed') return mk?.at ?? null;
  return mk && mk.mark === 'listed' && String(mk.at) >= String(p.asked_at) ? mk.at : waitSent[p.email]?.at ?? null;
}
