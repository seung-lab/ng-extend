const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { PLAYER_WRITES, ADMIN_WRITES, limitKey } = require("./write-limits");

test("a very busy player's day fits (Nseraf: 2,013 edits, over 5,000 writes)", () => {
  assert.ok(PLAYER_WRITES.perDay >= 4 * 5000);
  assert.ok(PLAYER_WRITES.perMin <= 60, "the per minute brake stays");
  assert.ok(ADMIN_WRITES.perDay > PLAYER_WRITES.perDay);
});

test("the claim timer never spends the save allowance", () => {
  assert.equal(limitKey("pilot.task", { operation: "time", args: { step: "beat" } }), "write:timer");
  for (const operation of ["claim", "complete", "release", "save_link"]) assert.equal(limitKey("pilot.task", { operation }), "write:secure");
  assert.equal(limitKey("pilot.task"), "write:secure");
});

test("reads and saves keep their allowances", () => {
  assert.equal(limitKey("fragments.list", {}), "read:secure");
  for (const a of ["fragments.submit", "activity.log", "outbox.sent"]) assert.equal(limitKey(a, {}), "write:secure");
});

test("index.js uses these numbers", () => {
  const index = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
  assert.match(index, /admin \? ADMIN_WRITES : prefix\.startsWith\("write:"\) \? PLAYER_WRITES/);
  assert.equal((index.match(/limitKey\(action, args\)/g) || []).length, 2);
  assert.doesNotMatch(index, /ewLimitKey/);
});
