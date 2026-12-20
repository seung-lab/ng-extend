// The write allowance of one signed in player (index.js rateLimit).
//
// Nseraf, reports 788 and 789 (2026-12-19): 5,000 a day ran out at 08:43 UTC
// and nothing could be sent to the lab until 14:24. He had made 2,013 edits
// the day before, and each finished cell is several writes (the completion,
// the cell type, the claim, the draft answers, the claim timer). The daily
// number only has to stop a runaway script; the 60 a minute is the real brake.
const PLAYER_WRITES = { perMin: 60, perDay: 25000 };
const ADMIN_WRITES = { perMin: 600, perDay: 200000 };

// Secure function actions that only read (Nseraf, report 764): counted on
// "read:secure", not the write allowance. fragments.next only reads too,
// apart from marking an edited fragment stale.
const READ_ACTIONS = new Set(["pilot.status", "fragments.list", "fragments.pool", "fragments.get", "fragments.next", "fragments.gliaRecheck",
  "outbox.mine", "outbox.summary", "nicknames.list", "test.status", "test.tries", "test.try"]);

/** Which allowance an action counts on. The claim timer reports every minute
 *  by itself, so it has its own: it can never use up a player's saves. */
function limitKey(action, args) {
  if (READ_ACTIONS.has(action)) return "read:secure";
  if (action === "pilot.task" && args && args.operation === "time") return "write:timer";
  return "write:secure";
}

module.exports = { PLAYER_WRITES, ADMIN_WRITES, limitKey };
