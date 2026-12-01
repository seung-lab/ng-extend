const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

admin.initializeApp();
const db = getFirestore();
const ewServiceKey = defineSecret("EW_SUPABASE_SERVICE_KEY");
// A CAVE token for the proofreading test (functions/proofreading-test.js): it
// reads and undoes on the Pinky sandbox and adds a passing player to the
// Eyewire_2_Edit group, so its account must be a group admin there (or a
// middleauth superadmin). Set with: firebase functions:secrets:set EW_CAVE_TOKEN
const ewCaveToken = defineSecret("EW_CAVE_TOKEN");
const {pilotContext, requirePilot} = require("./pilot-access");
const {authorizePilotData, conflicts:pilotConflicts} = require("./pilot-data");
const {recordActivity, recordVisit, serverCounts, stripCounters, stripDayCounters} = require("./activity");
const {achievementRow, specialAwardRow} = require("./achievements");
const {GUIDE_UI_REFERENCE_MAX, GUIDE_REQUEST_MAX_BYTES} = require("./guide-limits");

// Reference docs for the Slack bot — uploaded to Anthropic Files via
// scripts/upload-bot-docs.js. JSON shape: {"<filename>": "<file_id>"}.
// Empty array if not yet uploaded; bot just runs without doc context.
const BOT_DOCS = (() => {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, "bot-docs.json"), "utf8"));
    // Sort keys for deterministic prompt prefix → keeps prompt cache stable.
    return Object.entries(data)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([filename, file_id]) => ({ filename, file_id }));
  } catch { return []; }
})();
console.log(`[bot] Loaded ${BOT_DOCS.length} reference docs:`, BOT_DOCS.map(d => d.filename));

const anthropicKey = defineSecret("ANTHROPIC_API_KEY");
const slackBotToken = defineSecret("SLACK_BOT_TOKEN");
const slackSigningSecret = defineSecret("SLACK_SIGNING_SECRET");
// Fine-grained GitHub token: Actions read/write on seung-lab/ng-extend only.
// Lets events start the triage workflows instead of them polling.
const githubDispatchToken = defineSecret("GITHUB_DISPATCH_TOKEN");
// Resend, for the "You're in" email from welcome@connectome.quest (Ames 2026-11-05).
const resendKey = defineSecret("RESEND_API_KEY");

/**
 * Start a triage workflow now, because something just happened (a report was
 * filed, an approval came in). At most one start per workflow per 20 seconds:
 * a burst of events shares one run. Never throws; the workflows' own slow
 * timer is the backstop if this fails.
 */
async function wakeWorkflow(file, why) {
  try {
    const slot = Math.floor(Date.now() / 20000);
    try { await db.collection("workflow_wakes").doc(`${file}:${slot}`).create({ at: FieldValue.serverTimestamp(), why }); }
    catch (e) { return "debounced"; }
    const r = await fetch(`https://api.github.com/repos/seung-lab/ng-extend/actions/workflows/${file}/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${githubDispatchToken.value().trim()}`, Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "eyewire-ii-functions", "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main" }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) { console.warn(`[wake] ${file} (${why}) failed: ${r.status}`); return "failed"; }
    console.log(`[wake] started ${file} (${why})`);
    return "started";
  } catch (e) { console.warn(`[wake] ${file} (${why}) error: ${e.message}`); return "failed"; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Slack bot — Amy's Claude. Responds to @mentions in allowed channels only.
// Event Subscriptions request URL points here; subscribes to app_mention.
// ─────────────────────────────────────────────────────────────────────────────

const ALLOWED_CHANNEL_IDS = new Set([
  "C09BZ6J6QMV", // #cave_backend_community
  "C0AJDS4AMEH", // #ai_dev
  "C0BG5CN71C3", // #citsci_feedback (where the triage loop posts)
]);

// EyeWire II's Supabase, read-only, for triage status. This is the PUBLIC
// anon key the web app already ships in its bundle; it cannot write here
// because this bot only ever issues GETs with it.
const EW_SUPABASE_URL = "https://javthknksdcrlhiaaptj.supabase.co";
const EW_SUPABASE_ANON = "sb_publishable_a5r5rfbOuWNoVw0Qb_LtRg_xA4H6Jxb";


const NG_EXTEND_SYSTEM_PROMPT = `You are "Amy's Claude", a Slack bot helping the EyeWire II / Seung lab community. You're an expert on Amy Sterling's ng-extend project (EyeWire II community Chrome extension for neuroglancer).

BE BRIEF. Slack replies should be 1-4 sentences unless asked for detail. Use bullet points for lists. Skip pleasantries.

KEY CONTEXT you know about:

**ng-extend** — Vue 3 + Pinia Chrome extension on top of neuroglancer. Repo: seung-lab/ng-extend. Amy's fork: amyleesterling/ng-extend. Active branch: eyewire-ii-community. Deploys via App Engine (service: brain-wire). Also GitHub Pages at amyleesterling.github.io/eyewire-ii/.

**Pyr, snapshot 2026-10-27.** Players know the game as **Pyr**; EyeWire II survives only in internal names (branch, Firebase project, tables), so say Pyr to anyone asking about the game. Pyr is invite only since 2026-10-24: a signed-in player who is not on the Pilot testers list sees a closed beta popup and can ask to join; the request lands on the triage board and an admin lets them in. connectome.quest also has a "Request early access to Pyr" form (since 2026-10-26). **The Hunt** went live to players on 2026-10-26: a timed event where everyone searches the same cells for mergers and missing extensions, drops gems where they think the mistakes are, and earns gold, silver or bronze Hunt Achievements by how many they found; players can report a problem the Hunt missed, and an admin who confirms it awards Laser Eyes. Code: src/components/BetaGate.vue, functions/access-request.js, and the Hunt in functions (ewHunt) and src. Say "Achievement", never "badge".

**Datasets** — the app is MULTI-SERVER as of 2026-09-22. Do not assume minnie.
- stroeh_mouse_retina on minnie.microns-daf.com. ~22,686 segments. Layer name "stroeh_mouse_retina", alias "eyewire_ii". This is production.
- pinky_sandbox, minnie65_public, minnie65_live: also minnie.
- **pni_mec (MEC, medial entorhinal cortex) on hc.himc-cave.com.** The first dataset NOT on minnie. Built by Eric with Zhihao. This is the first dataset the EyeWire citizen scientists will test.

**MEC specifics** (verified 2026-09-22, re-verify before repeating):
- datastack pni_mec, aligned volume pni_mec (id 17, display name "MEC"), PCG table pni_mec
- image precomputed://https://c10s.pni.princeton.edu/mec_alignment_2025-09/alignment/img/v2, uint8, jxl encoded
- voxel 16 x 16 x 45 nm. Z is 45, NOT 40 like the others.
- segmentation voxel_offset 76728, 65192, 8, size 126968 x 83616 x 9932. A camera position copied from another dataset lands outside the segmented block.
- hc.himc-cave.com uses the SAME global.daf-apis.com/sticky_auth realm as minnie, so one login covers both.
- Eric's shared spelunker states name the layers "img" and "seg". The app registers the segmentation layer as "pni_mec" instead, because "seg" is too short and generic to key a CAVE config on.
- cluster 7 is the presumed stellate population: 1,102 nuclei, 1,094 cells.

**MEC is known broken server-side as of 2026-09-22, re-verified unchanged on 2026-09-23.** This is what Eric and Zhihao were hitting. Observed with a real CAVE token:
- the annotation service on hc.himc-cave.com returns 400 invalid_table_id for aligned_volume pni_mec, while returning 200 for minnie's volumes (minnie65_phase3, stroeh_mouse_retina, pinky100). It appears to be reading the wrong aligned-volume registry. pni_mec is not registered with it.
- materialize on hc.himc-cave.com returns 503 from nginx for /materialize/api/v3/datastack/pni_mec/versions, while minnie returns a real version list for the retina.
- the chunkedgraph on hc IS healthy.
- the same two calls against minnie for stroeh_mouse_retina returned 200 on 2026-09-23 (a real table list, and materialized versions), so this is specific to pni_mec and not a general CAVE outage.
Consequence: viewing and merge/split proofreading work on MEC. Mark Complete, Cell Type, the lightbulb and the leaderboard do NOT, because there is no cell_status or cell_type table and none can be created until CAVE registers the aligned volume. Planned names once fixed: mec_cell_status_v1 (schema bound_tag_user, required for leaderboard credit) and mec_cell_type_v1.
This is a snapshot, not a standing truth. If someone says it is fixed, believe them over this prompt.

**MEC shipped on 2026-09-22 and is live.** It is in the EyeWire II dataset switcher now (build 2e22c4b on eyewire-ii-community). Citizen scientists can view it and proofread it, split and merge, today. Mark Complete, cell typing and the leaderboard error out, for the CAVE reason above. Caveat worth repeating to anyone on a phone: the mobile build, eyewire-ii-mobile, does NOT contain MEC, so connectome.quest/play sends phones to a build without it. Use a computer.

**MEC in the app, snapshot 2026-10-05 (newer than the paragraphs above; where they disagree, this wins, and a human who corrects you wins over both).** The Cell Library lists about 200 MEC cells imported from the team's Google Sheet by starting coordinate. Claim and Complete work: because the MEC CAVE annotation tables still do not exist, completions and cell type labels are recorded in the app's own Supabase log (edit_log) and written back to the sheet (date started, date ended, final link), not to CAVE. In MEC the nucleus is a separate segment from the cell, so a task points at the cell around its nucleus. The Cell Library header on MEC has three small links: "tour", "instructions" (the team's sheet tab) and "cell types" (a 3D view with one labelled example of each type).

**Dataset tours, added 2026-10-05.** MEC and the Retina each have a guided "Meet the cells" tour in the app: one example cell at a time, 3D only, with a short description, then all of them together and a pointer to the Cell Library. MEC: stellate, pyramidal, bipolar, inhibitory interneuron, astrocyte, oligodendrocyte, microglia. Retina: ganglion, amacrine (a starburst), bipolar, Müller glia. It plays the first time someone picks the dataset in the switcher and replays from the "tour" link at the top of the Cell Library. Code: src/dataset_tour.ts, src/dataset_tour_kit.ts, src/tutorial-mec-tour.ts, src/tutorial-retina-tour.ts. Standing rule from Amy: every new dataset ships with a tour.

**Public pages**: connectome.quest/mec is the dataset page, connectome.quest/mec/volume is the imaged block to scale with two real reconstructed cells and scale bars. Old /mec.html and /mec-volume.html redirect.

**"Meet an MEC neuron" went live on connectome.quest/mec on 2026-09-23** (verified from the live page, not just the commit). Seven real reconstructions from this block, one each of stellate, pyramidal, inhibitory interneuron, astrocyte, oligodendrocyte, microglia and bipolar, with a render per card and an optional interactive gallery that loads spinnable meshes on click. Every type on it is PRESUMED: called from nucleus size, then checked against the cell's layer, never confirmed by a human looking at the shape. Say that plainly if anyone asks, and point them at the segment ids and soma coordinates published on the page (also /assets/mec/gallery/proofread.csv and cells.json) so they can check the calls themselves. Do not describe these as validated cell types.

**MEC counts, measured 2026-09-22 from the nuclei annotations, which carry both layer and nucleus-size cluster in their description text**: 62,631 nuclei marked; 12,742 presumed pyramidal (cluster 6); 1,370 presumed stellate (cluster 7); 48,519 in six unnamed clusters with no cell type. 1,085 of the 1,370 presumed stellate are in layer II, 79%, from a clustering that never saw the layer labels. Layer totals I to VI: 7871, 10463, 14203, 4200, 16215, 9679. The number of NEURONS is not known: at least 14,112 carry a neuron type name, certainly more, and the unnamed clusters mix interneurons with glia and vasculature. Do not quote a neuron count as if it were settled.

**Joining Amy's cell type labels to those clusters** (2026-09-22) suggests cluster 4 is largely astrocytes, cluster 3 largely oligodendrocytes, and that inhibitory neurons do NOT separate by nucleus size, splitting across clusters 6 and 5. Treat as provisional.

**Getting a mesh out of MEC**: cloudvolume cannot, cv.mesh.get raises "no shard configuration in the mesh info file for level 10". Use the meshing manifest at /meshing/api/v1/table/pni_mec/manifest/<root>:0?verify=1, range-fetch the shard fragments from the public bucket princeton-eric-mec-prod-east1 under ws/seg_20260713164845/graphene_meshes/initial/, and decode with DracoPy. The volume sets uniform_draco_grid_size so decoded vertices are already in global nanometres.

**Root ids in MEC go stale** because it is actively proofread. Pin a cell to a nucleus position, then resolve the current root by reading the segmentation at a point and calling /node/<supervoxel>/root. Supervoxel ids from older segmentation versions return HTTP 500 "Cannot find root id".

**CAVE infrastructure (stroeh_mouse_retina)**:
- PCG: https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina
- AnnotationEngine (writes): /annotation/api/v2/aligned_volume/stroeh_mouse_retina/
- Materializer (reads): /materialize/api/v3/datastack/stroeh_mouse_retina/
- Contacts: Akhilesh (first contact, materialization scheduling), #shared_cave_seunglab (escalation), Forrest/Derrick (actual fixes). For MEC specifically: Eric is the dataset owner, with Zhihao.

**CAVE tables**:
- eyewire_ii_cell_status — completions, tag='complete', bound_tag schema (pt_position + tag)
- eyewire_ii_cell_type — cell_type_local schema (pt_position + cell_type + classification_system)

**CAVE state — ALWAYS live-probe, never recite cached claims.** The CAVE backend changes frequently. Every claim about CORS, deployed versions, materialized version numbers, annotation counts, "known bugs", or whether a specific endpoint works MUST come from a fresh check_cave_health call (or a fresh fetch). If a user corrects you on CAVE state, drop your prior claim immediately and update from their info. Do NOT defend a stale belief with "but the documentation says...".

**delta_service.ts (formerly lightbulb_service.ts)** — src/widgets/lightbulb_service.ts. Client code that queries cell status/type via Materializer (live + frozen-version fallback) and writes via AnnotationEngine. Has localStorage write-through so the writer sees their own writes pre-materialization.

**Other active projects** Amy runs: neuronsnake.com (NEURON Game), thislast.com, ytho.club (daily philosophical questions), findmytown.com, shield (fintech).

**YOU HAVE TOOLS.** When asked about ng-extend code, use fetch_ng_extend_file; pass repo="amyleesterling" if a file looks like it is missing recent work, because Amy's fork is often ahead of seung-lab. When asked about CAVE status, use check_cave_health with the right dataset argument (pni_mec for MEC, it is on a different server). Know its limit: it proves reachability and CORS only. It cannot see whether a table exists, whether an aligned volume is registered, or whether materialization runs, because CAVE checks auth first and you have no CAVE token. If someone asks you to confirm MEC's tables, say plainly that you cannot check that and a signed-in human has to. Prefer tool calls over guessing. If asked something outside this context, say so honestly. Route CAVE issues to #shared_cave_seunglab — don't name individuals.

**The feedback triage loop (#citsci_feedback), live since 2026-09-25.** A user report is posted to the channel. It gets a triage proposal (a suggested fix) only when an approver asks for one by tagging this bot in the report's thread, alone or with "suggest a fix" (since 2026-10-10, to save Claude runs); then the proposal is posted in that thread. Every report is also on the triage board straight away as a \"New report\" card with no suggestion, where an admin can press Suggest a fix, or handle it by hand. An approver (Amy or Celia) replies approve or dismiss, in the thread or in Admin Hub > Triage; both show the same list. An approved fix is built by Claude in GitHub Actions (seung-lab/ng-extend, workflow "Triage Implement", on Amy's Princeton Claude subscription) on branch triage/<first 8 of the row id>, which deploys a preview at https://triage-<id8>-dot-brain-wire-dot-seung-lab.ue.r.appspot.com/ using the real data. The approver is the tester and is tagged every 10 minutes until they reply with an exact command: good <build ID> (deploys live; the 12 character build ID is in the preview announcement, and a bare good deploys nothing), ship to test <build ID> (goes live for a real-data test, then good <build ID> or revert <build ID>), a question ending in ? (Claude answers), note: words (saved, no rebuild), anything else (Claude fixes it, new preview), or hand off @someone. Reply update sender to draft a note to the person who reported it, then send update. The full list of exact replies is at https://connectome.quest/admin/#exact-replies. Claude can also stop and ask a question; the tester's answer sends it back to work. When anyone asks where a fix or Claude's work is, call get_triage_status (with the thread's ts if you are in a triage thread) and answer from the row: its state, preview link, run link, and who it is waiting on. Approvals from before 2026-09-25 were never built by anything unless the row says otherwise. You cannot approve, test, or deploy anything yourself; only people can, by replying in the thread. Mentions of you are skipped by the loop, so they never count as a tester's verdict.

**Cut preview (released to all players 2026-10-13).** In cut mode, with at least one red and one blue point placed, the Preview button on the cut bar colours the cell in 3D by the side of the cut each part would fall on: red stays with the red points, blue goes with the blue points. It asks the proofreading server for a preview of the cut (graph/split_preview, the same calculation as a real cut, nothing is saved), then reads the supervoxel volume around the points and colours each voxel by the side the server put its supervoxel on, so the edge of the cut is exact near the points (about 2.5 microns each way). Farther along, colours are carried from the nearest exact voxel and then by block. One preview runs at a time. Nothing is cut until Submit cut. Code: src/util/cut_preview.ts, cut_sides.ts, cut_fine.ts, and ngeGrapheneCutVoxels in third_party/neuroglancer/datasource/graphene/frontend.ts. Requested by Nseraf; Ames suggested the supervoxel approach.
`;

async function verifySlackSignature(req, signingSecret) {
  const timestamp = req.header("X-Slack-Request-Timestamp");
  const slackSig = req.header("X-Slack-Signature");
  if (!timestamp || !slackSig) {
    console.warn("verify: missing headers", { hasTs: !!timestamp, hasSig: !!slackSig });
    return false;
  }
  if (Math.abs(Date.now() / 1000 - parseInt(timestamp, 10)) > 300) {
    console.warn("verify: stale timestamp", timestamp);
    return false;
  }
  // req.rawBody in Firebase Functions v2 is a Buffer of the exact bytes Slack signed
  if (!req.rawBody) {
    console.error("verify: req.rawBody missing!");
    return false;
  }
  const sigBasestring = `v0:${timestamp}:${req.rawBody.toString("utf8")}`;
  const mySig = "v0=" + crypto.createHmac("sha256", signingSecret).update(sigBasestring).digest("hex");
  const ok = mySig === slackSig;
  if (!ok) {
    console.warn("verify: mismatch", {
      mySigPrefix: mySig.slice(0, 15),
      slackSigPrefix: slackSig.slice(0, 15),
      secretLen: signingSecret?.length,
      bodyLen: req.rawBody.length,
      tsAge: Date.now()/1000 - parseInt(timestamp, 10),
    });
  }
  return ok;
}

async function slackPost(token, method, body) {
  const r = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  return r.json();
}

// ─── Tool definitions for the bot ───────────────────────────────────────────

const BOT_TOOLS = [
  {
    name: "fetch_ng_extend_file",
    description: "Read a file from seung-lab/ng-extend (branch: eyewire-ii-community) via GitHub raw. Use this to answer code questions precisely instead of guessing. Returns first 8000 chars.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative path, e.g. 'src/widgets/lightbulb_service.ts' or 'src/config.ts'" },
        repo: { type: "string", enum: ["seung-lab", "amyleesterling"], description: "Which remote to read. Default seung-lab (production). Amy's fork amyleesterling is often AHEAD - use it when a file seems to be missing recent work." },
      },
      required: ["path"],
    },
  },
  {
    name: "check_cave_health",
    description: "LIVE-probe CAVE reachability for one dataset. Pass dataset='pni_mec' for MEC (server hc.himc-cave.com) or 'stroeh_mouse_retina' for the retina (minnie.microns-daf.com); default is the retina. Probes which CAVE services answer, CORS preflights, and a junk-token request. Returns ONLY currently observed values. IMPORTANT: it proves reachability and CORS only. It CANNOT see whether a table or aligned volume exists or whether materialization runs, because CAVE checks auth first and this bot has no CAVE token. Never report a dataset as healthy on the strength of this tool alone.",
    input_schema: {
      type: "object",
      properties: {
        dataset: { type: "string", enum: ["stroeh_mouse_retina", "pni_mec"], description: "Which dataset's CAVE deployment to probe. Default stroeh_mouse_retina." },
      },
      required: [],
    },
  },
  {
    name: "get_triage_status",
    description: "Read the EyeWire II feedback triage queue (Supabase feedback_triage): user reports, the proposed action, whether it was approved, and where the fix is in the implement-on-approval loop (Claude builds it on a triage/<id> branch, a preview site, the tester's replies, live). Pass thread_ts to get the one report whose Slack thread that is, or query to search report text, or neither for everything still open. Use it whenever someone asks where a fix or Claude's work is.",
    input_schema: {
      type: "object",
      properties: {
        thread_ts: { type: "string", description: "Slack thread ts of a triage thread in #citsci_feedback." },
        query: { type: "string", description: "Words from the report, e.g. 'yellow annotation'." },
      },
      required: [],
    },
  },
  // Persistent memory across Slack threads. Backed by a single Firestore doc
  // (bot_memory/files) with a {path: content} map. Use for things you'd want
  // to remember the next time someone asks (corrections from Forrest, deployed
  // versions, decisions). The model decides what's worth remembering.
  {
    type: "memory_20250818",
    name: "memory",
  },
];

// ─── Tool implementations ──────────────────────────────────────────────────

const NG_EXTEND_REPOS = { "seung-lab": "seung-lab/ng-extend", "amyleesterling": "amyleesterling/ng-extend" };

async function toolFetchNgExtendFile({ path, repo }) {
  if (!path || path.includes("..") || path.startsWith("/")) return "(invalid path)";
  const slug = NG_EXTEND_REPOS[repo] || NG_EXTEND_REPOS["seung-lab"];
  const url = `https://raw.githubusercontent.com/${slug}/eyewire-ii-community/${path}`;
  const r = await fetch(url);
  if (!r.ok) return `(fetch failed from ${slug}: ${r.status} ${r.statusText} for ${path}. If this is new work it may only exist on the amyleesterling fork - retry with repo="amyleesterling".)`;
  const text = await r.text();
  return text.length > 8000 ? text.slice(0, 8000) + `\n\n[truncated — full file is ${text.length} chars]` : text;
}

// Every dataset the bot can probe. MEC is the first one NOT on minnie.
const CAVE_TARGETS = {
  stroeh_mouse_retina: {
    base: "https://minnie.microns-daf.com",
    alignedVolume: "stroeh_mouse_retina",
    datastack: "stroeh_mouse_retina",
    cellStatusTable: "eyewire_ii_cell_status_v2",
    pcgTable: "stroeh_mouse_retina",
  },
  pni_mec: {
    base: "https://hc.himc-cave.com",
    alignedVolume: "pni_mec",
    datastack: "pni_mec",
    cellStatusTable: "mec_cell_status_v1",
    pcgTable: "pni_mec",
  },
};

async function toolCheckCaveHealth({ dataset } = {}) {
  // ALL checks below are LIVE. Nothing here is a remembered claim.
  //
  // HARD LIMIT, state it rather than paper over it: this bot holds no CAVE
  // token. CAVE runs auth BEFORE resource resolution, so every authenticated
  // surface answers 401 invalid_token no matter what is wrong underneath.
  // Verified 2026-09-22: a GET with a junk bearer to a REAL aligned volume and
  // to a volume that does not exist on that server return byte-identical 401s.
  // So this tool can prove an endpoint is reachable and CORS-correct. It
  // CANNOT prove a table exists, that a volume is registered, or that
  // materialization is running. Do not let it imply otherwise.
  const key = CAVE_TARGETS[dataset] ? dataset : "stroeh_mouse_retina";
  const t = CAVE_TARGETS[key];
  const base = t.base;
  const origin = "https://eyewire-ii-community-dot-brain-wire-dot-seung-lab.ue.r.appspot.com";
  const probedAt = new Date().toISOString();
  const checks = [
    `Dataset: ${key}  (CAVE server ${base}, aligned volume ${t.alignedVolume})`,
    `Probed at: ${probedAt} (UTC)`,
  ];
  if (!CAVE_TARGETS[dataset] && dataset) {
    checks.push(`NOTE: "${dataset}" is not a dataset I know, probed ${key} instead. Known: ${Object.keys(CAVE_TARGETS).join(", ")}.`);
  }

  // 1. Which CAVE services are even answering on this host.
  for (const [label, path] of [
    ["annotation", "/annotation/api/versions"],
    ["materialize", "/materialize/api/versions"],
  ]) {
    try {
      const r = await fetch(`${base}${path}`);
      const body = (await r.text()).slice(0, 80).replace(/\s+/g, " ");
      if (r.ok) checks.push(`${label} service: up (HTTP ${r.status}, api versions ${body})`);
      else if (r.status === 503) checks.push(`${label} service: HTTP 503 from the proxy. NOTE minnie answers 503 here too, so 503 on this path is NOT by itself evidence of a fault.`);
      else checks.push(`${label} service: HTTP ${r.status}`);
    } catch (e) { checks.push(`${label} service: error (${e.message})`); }
  }

  // 2. CORS preflights: reachable and browser-usable?
  async function corsCheck(label, url, method) {
    try {
      const r = await fetch(url, {
        method: "OPTIONS",
        headers: {
          "Origin": origin,
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": "content-type,authorization",
        },
      });
      const corsOrigin = r.headers.get("access-control-allow-origin");
      const corsMethods = r.headers.get("access-control-allow-methods");
      if (r.ok && corsOrigin) checks.push(`${label}: OK ${r.status} preflight, allow-origin=${corsOrigin}, methods=${corsMethods || "?"}`);
      else if (corsOrigin) checks.push(`${label}: WARN ${r.status} preflight (has CORS but non-2xx)`);
      else checks.push(`${label}: FAIL ${r.status} preflight, no CORS headers, a browser will block this cross-origin`);
    } catch (e) { checks.push(`${label}: error (${e.message})`); }
  }
  await corsCheck("AnnotationEngine preflight (writes)",
    `${base}/annotation/api/v2/aligned_volume/${t.alignedVolume}/table/${t.cellStatusTable}/annotations`, "POST");
  await corsCheck("Materializer preflight (reads)",
    `${base}/materialize/api/v3/datastack/${t.datastack}/query`, "POST");

  // 3. Junk-token GET. A 401 invalid_token means the endpoint is alive and
  //    reached its auth layer. It says nothing about what is behind it.
  try {
    const r = await fetch(`${base}/annotation/api/v2/aligned_volume/${t.alignedVolume}/table`, {
      headers: { "Origin": origin, "Authorization": "Bearer junk_health_probe" },
    });
    const corsOrigin = r.headers.get("access-control-allow-origin");
    const body = (await r.text()).slice(0, 120).replace(/\s+/g, " ");
    if (r.status === 401) checks.push(`AnnotationEngine junk-token GET: 401 as expected, endpoint alive and auth ran (CORS=${corsOrigin || "missing"}). Proves reachability ONLY.`);
    else if (r.status >= 500) checks.push(`AnnotationEngine junk-token GET: ${r.status}, endpoint is throwing before the auth check. ${body}`);
    else checks.push(`AnnotationEngine junk-token GET: ${r.status} ${body}`);
  } catch (e) { checks.push(`AnnotationEngine junk-token GET: error (${e.message})`); }

  checks.push("");
  checks.push("WHAT THIS CANNOT TELL YOU, and you must not claim it does: whether the aligned volume is registered with the annotation service, whether a table exists, whether materialization is running, or any row counts. All of those sit behind auth and this bot has no CAVE token. A signed-in human must run those. For MEC specifically, ask Eric or Zhihao, or check #shared_cave_seunglab.");

  return checks.join("\n");
}

// ─── Memory tool — Firestore-backed persistent storage ─────────────────────
// All memory files live in a single Firestore doc (bot_memory/files) with
// a `files` map: { "/memories/foo.md": "content...", ... }. Atomic writes
// via .set(). 1MB doc limit is plenty for bot-scale memory. Memory tool
// commands per Anthropic spec (memory_20250818).

const memoryDoc = () => db.collection("bot_memory").doc("files");

async function memRead() {
  const snap = await memoryDoc().get();
  return snap.exists ? (snap.data().files || {}) : {};
}
async function memWrite(files) {
  await memoryDoc().set({ files, updated_at: FieldValue.serverTimestamp() });
}

async function toolMemory(input) {
  if (input.command !== "view") return "Shared memory is read-only. An administrator must review persistent changes.";
  const files = await memRead();
  const p = input.path;
  switch (input.command) {
    case "view": {
      // List directory: empty path, ends with /, or matches the root.
      if (!p || p === "/memories" || p.endsWith("/")) {
        const prefix = p && p !== "/memories" ? p : "/memories/";
        const items = Object.keys(files).filter(k => k.startsWith(prefix)).sort();
        if (!items.length) return `(empty: no files under ${prefix})`;
        return items.map(k => `- ${k}  (${files[k].length} chars)`).join("\n");
      }
      if (!(p in files)) return `Error: ${p} not found`;
      const lines = files[p].split("\n");
      const range = input.view_range;
      const slice = range ? lines.slice(range[0] - 1, range[1]) : lines;
      return slice.map((l, i) => `${(range ? range[0] + i : i + 1)}: ${l}`).join("\n");
    }
    case "create":
      files[p] = input.file_text;
      await memWrite(files);
      return `Created ${p} (${input.file_text.length} chars)`;
    case "str_replace": {
      if (!(p in files)) return `Error: ${p} not found`;
      const c = files[p];
      const occ = c.split(input.old_str).length - 1;
      if (occ === 0) return `Error: old_str not found in ${p}`;
      if (occ > 1) return `Error: old_str matches ${occ} places in ${p} — make it unique`;
      files[p] = c.replace(input.old_str, input.new_str);
      await memWrite(files);
      return `Replaced 1 occurrence in ${p}`;
    }
    case "insert": {
      if (!(p in files)) return `Error: ${p} not found`;
      const lines = files[p].split("\n");
      lines.splice(input.insert_line, 0, input.insert_text);
      files[p] = lines.join("\n");
      await memWrite(files);
      return `Inserted at line ${input.insert_line} in ${p}`;
    }
    case "delete":
      if (!(p in files)) return `Error: ${p} not found`;
      delete files[p];
      await memWrite(files);
      return `Deleted ${p}`;
    case "rename": {
      const o = input.old_path, n = input.new_path;
      if (!(o in files)) return `Error: ${o} not found`;
      files[n] = files[o]; delete files[o];
      await memWrite(files);
      return `Renamed ${o} -> ${n}`;
    }
    default:
      return `Unknown memory command: ${input.command}`;
  }
}

const TRIAGE_FIELDS = "id,status,recommendation,source_excerpt,rationale,spec,approver_note,reviewed_by,reviewed_at," +
  "impl_state,impl_branch,impl_summary,impl_run_url,impl_attempts,preview_url,feedback_log,nag_count," +
  "approver_slack_id,tested_by,result_note,slack_ts,created_at";

const TRIAGE_STATE_WORDS = {
  queued: "approved, waiting for Claude to start (the bridge checks every 10 minutes)",
  implementing: "Claude is building it right now in GitHub Actions",
  needs_info: "Claude asked a question in the thread and is waiting for the tester's answer",
  testing: "the fix is on a preview site; the tester has to reply good <build ID>, ship to test <build ID>, a question, or change: what to fix (any other reply is only saved as a note, so nothing rebuilds by accident)",
  changes_requested: "the tester sent it back; Claude is about to rebuild",
  answer_queued: "the tester asked a question; Claude is about to answer",
  answering: "Claude is answering the tester's question",
  deploy_queued: "tested and good; deploy to the live community site is starting",
  deploying: "deploying to the live community site",
  deployed: "live",
  live_test_queued: "going live so the tester can test on real data",
  live_testing: "live for a real-data test; the tester has to reply good <build ID> (keep) or revert <build ID>",
  revert_queued: "being taken off the live site",
  reverting: "being taken off the live site",
  failed: "a run failed or Claude refused; Amy was tagged; reply retry or a correction in the thread",
};

async function toolTriageStatus({ thread_ts, query }) {
  let filter;
  if (thread_ts) filter = `slack_ts=eq.${encodeURIComponent(thread_ts)}`;
  else if (query) filter = `source_excerpt=ilike.${encodeURIComponent(`*${query.replace(/[*,()]/g, " ").trim()}*`)}`;
  else filter = "status=in.(proposed,approved)";
  const r = await fetch(`${EW_SUPABASE_URL}/rest/v1/feedback_triage?${filter}&select=${TRIAGE_FIELDS}&order=created_at.desc&limit=15`, {
    headers: { apikey: EW_SUPABASE_ANON, Authorization: `Bearer ${EW_SUPABASE_ANON}` },
  });
  if (!r.ok) return `(triage read failed: ${r.status})`;
  const rows = await r.json();
  if (!rows.length) return "(no matching triage rows)";
  return rows.map(t => ({
    report: t.source_excerpt,
    proposal: t.recommendation,
    decision: t.status,
    decided_by: t.reviewed_by,
    approver_note: t.approver_note,
    where_it_is: t.impl_state ? `${t.impl_state}: ${TRIAGE_STATE_WORDS[t.impl_state] || ""}` :
      t.status === "approved" && /spec|feature/.test(t.recommendation) ? "approved before the build loop existed; nothing is building it. Someone can click 'Have Claude build it' in Admin Hub > Triage." :
      t.status === "done" ? "shipped" : t.status,
    tester: t.approver_slack_id ? `<@${t.approver_slack_id}>` : null,
    what_claude_built: t.impl_summary,
    attempts: t.impl_attempts,
    preview: t.preview_url,
    claude_run_or_commit: t.impl_run_url,
    branch: t.impl_branch ? `https://github.com/seung-lab/ng-extend/tree/${t.impl_branch}` : null,
    reminders_sent: t.nag_count,
    recent_thread_replies: (t.feedback_log || []).slice(-3).map(e => `[${e.role}] ${e.text}`),
    shipped_note: t.result_note,
  })).map(o => JSON.stringify(o)).join("\n");
}

async function runTool(name, input) {
  try {
    if (name === "fetch_ng_extend_file") return await toolFetchNgExtendFile(input);
    if (name === "check_cave_health") return await toolCheckCaveHealth(input || {});
    if (name === "memory") return await toolMemory(input);
    if (name === "get_triage_status") return await toolTriageStatus(input || {});
    return `(unknown tool: ${name})`;
  } catch (e) {
    console.error(`Tool ${name} threw:`, e);
    return `(tool error: ${e.message})`;
  }
}

// ─── Claude API call with tool-use loop ────────────────────────────────────

async function callClaudeWithTools(anthropicApiKey, messages) {
  let iteration = 0;
  // Triage questions can take several lookups (the row, a file or two, memory).
  const maxIterations = 10;
  const conversationMessages = [...messages];

  while (iteration < maxIterations) {
    iteration++;
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": anthropicApiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 2048,
        system: NG_EXTEND_SYSTEM_PROMPT,
        tools: BOT_TOOLS,
        messages: conversationMessages,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(`Claude API error: ${err.error?.message || resp.statusText}`);
    }
    const data = await resp.json();

    // If Claude is done, return the final text
    if (data.stop_reason !== "tool_use") {
      const textBlock = data.content.find(b => b.type === "text");
      return textBlock ? textBlock.text : "(no text response)";
    }

    // Claude wants to call tools — execute them and append results
    conversationMessages.push({ role: "assistant", content: data.content });
    const toolResults = [];
    for (const block of data.content) {
      if (block.type === "tool_use") {
        console.log(`[tool] ${block.name}(${JSON.stringify(block.input).slice(0, 200)})`);
        const result = await runTool(block.name, block.input);
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: typeof result === "string" ? result : JSON.stringify(result),
        });
      }
    }
    conversationMessages.push({ role: "user", content: toolResults });
  }
  return "Sorry, I looked into this but ran out of steps before I had a good answer. Try asking again more narrowly, or check the admin page: https://connectome.quest/admin/";
}

async function handleMention(event, botToken, anthropicApiKey) {
  const { channel, user, text, ts, thread_ts } = event;

  // Strip the <@BOTUSERID> prefix from the message
  const cleanText = text.replace(/<@[UW][A-Z0-9]+>/g, "").trim();
  if (!cleanText) return;
  // In a report's thread, "@Amy's Claude suggest a fix" asks the triage robot
  // for a suggestion: the bridge answers that one, not the Q&A bot. Must
  // match SUGGEST_AFTER_TAG in scripts/slack-triage-bridge.mjs.
  if (channel === "C0BG5CN71C3" && thread_ts && thread_ts !== ts
      && /^(?:please\s+)?(?:can you\s+)?(?:suggest|propose|triage|fix|look)\b[\s\S]{0,80}$/i.test(cleanText.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim())) return;

  // Fetch thread context if this is in a thread
  let threadContext = "";
  if (thread_ts && thread_ts !== ts) {
    const history = await slackPost(botToken, "conversations.replies", {
      channel, ts: thread_ts, limit: 20,
    });
    if (history.ok && history.messages) {
      threadContext = "\n\nThread context (most recent first):\n" +
        history.messages.slice(-10).map(m => `${m.user || "bot"}: ${m.text}`).join("\n");
    }
  }

  // In a triage thread, give the bot that report's status up front, so
  // "where is your work?" is answered from the real row, not a guess.
  if (thread_ts && channel === "C0BG5CN71C3") {
    try {
      const t = await toolTriageStatus({ thread_ts });
      if (!t.startsWith("(")) threadContext += `\n\nThis thread is a feedback triage thread. Its row right now:\n${t}`;
    } catch (e) { console.warn("triage context failed:", e.message); }
  }

  // React with eyes while thinking (gives the user feedback)
  slackPost(botToken, "reactions.add", {
    channel, timestamp: ts, name: "eyes"
  }).catch(() => {});

  try {
    const reply = await callClaudeWithTools(anthropicApiKey, [
      { role: "user", content: `<@${user}> said: ${cleanText}${threadContext}` },
    ]);
    await slackPost(botToken, "chat.postMessage", {
      channel, thread_ts: thread_ts || ts, text: reply,
    });
  } catch (err) {
    console.error("handleMention error:", err);
    await slackPost(botToken, "chat.postMessage", {
      channel, thread_ts: thread_ts || ts,
      text: `(Error: ${err.message || "unknown"})`,
    });
  }
}

exports.slackBot = onRequest(
  { secrets: [anthropicKey, slackBotToken, slackSigningSecret, githubDispatchToken], invoker: "public", cors: false },
  async (req, res) => {
    // Slack URL verification challenge (sent once when you configure Event Subscriptions)
    if (req.body && req.body.type === "url_verification") {
      res.status(200).send(req.body.challenge);
      return;
    }

    // Verify signature
    const verified = await verifySlackSignature(req, slackSigningSecret.value());
    if (!verified) {
      console.warn("Slack signature verification failed");
      res.status(401).send("invalid signature");
      return;
    }

    const event = req.body?.event;
    if (!event) { res.status(200).send("no event"); return; }

    // Dedup — Slack retries on timeout. Track event_id in Firestore. (all types)
    const eventId = req.body.event_id;
    if (eventId) {
      // create() fails if the doc already exists, and it is atomic. The old
      // get-then-set was a race: Slack retries after 3s, and a retry that
      // arrived while the first invocation was still calling Claude would read
      // "not seen", pass, and post a second identical reply. That is what
      // produced the duplicate answers in #cave_backend_community.
      const seenRef = db.collection("slack_events_seen").doc(eventId);
      try {
        await seenRef.create({ at: FieldValue.serverTimestamp() });
      } catch (e) {
        console.log(`dedup: event ${eventId} already claimed, dropping retry`);
        res.status(200).send("duplicate");
        return;
      }
    }

    // Case A: a reviewer's plain-language reply inside a Guide review-card
    // thread (in #citsci_bot_feedback, or legacy #citsci_feedback) is a
    // natural-language correction. We don't hard-match the channel id — the
    // bot-feedback channel isn't hardcoded — and rely on handleReviewComment's
    // guide_review_threads lookup to ignore any thread that isn't a review card.
    if (event.type === "message" &&
        event.thread_ts && event.thread_ts !== event.ts &&
        !event.bot_id && !event.subtype) {
      res.status(200).send("ok");
      // A reply in a triage thread (approve, dismiss, good, a note): the
      // bridge reads and answers it now instead of on its next timer.
      if (event.channel === "C0BG5CN71C3") await wakeWorkflow("slack-triage-bridge.yml", "slack reply");
      try { await handleReviewComment(event, slackBotToken.value()); }
      catch (err) { console.error("handleReviewComment error:", err); }
      return;
    }

    // Case B: @-mentions in allow-listed channels (the existing bot).
    if (!ALLOWED_CHANNEL_IDS.has(event.channel)) {
      res.status(200).send("channel not allowed");
      // Silence looked like a broken bot. Say where it does answer.
      if (event.type === "app_mention") {
        slackPost(slackBotToken.value(), "chat.postMessage", {
          channel: event.channel, thread_ts: event.thread_ts || event.ts,
          text: "I only answer in #citsci_feedback, #cave_backend_community and #ai_dev. Ask me there, or ask Amy to add this channel.",
        }).catch(() => {});
      }
      return;
    }
    if (event.type !== "app_mention") {
      res.status(200).send("not a mention");
      return;
    }

    // Ack Slack immediately (<3s), then process async
    res.status(200).send("ok");
    try {
      await handleMention(event, slackBotToken.value(), anthropicKey.value());
    } catch (err) {
      console.error("handleMention error:", err);
    }
  }
);

// A reviewer's thread reply to a Guide review card = a natural-language
// correction. Attach it to that turn's guide_logs doc, react 📝, and reply in
// the thread confirming what happened (received + how far it's integrated, or
// — if we couldn't attach it — that it may not be tracked).
async function handleReviewComment(event, botToken) {
  const snap = await db.collection("guide_review_threads").doc(event.thread_ts).get();
  if (!snap.exists) return; // not one of our review cards
  const { logId, message } = snap.data() || {};
  const text = (event.text || "").trim();
  if (!text) return;

  const note = { author: event.user || null, text: text.slice(0, 2000), ts: event.ts || null, at: Date.now() };
  let saved = false;
  if (logId) {
    try {
      await db.collection("guide_logs").doc(logId).set({
        reviewerNotes: FieldValue.arrayUnion(note),
        reviewerCorrection: text.slice(0, 2000),   // latest reviewer note, convenient
        reviewerCorrectedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      saved = true;
    } catch (e) {
      console.error("[guide] reviewer note save failed:", e);
    }
  }
  await slackPost(botToken, "reactions.add", {
    channel: event.channel, timestamp: event.ts, name: saved ? "memo" : "warning",
  }).catch(() => {});

  // Confirm in-thread so the reviewer knows it landed (and isn't left wondering).
  const qref = message ? ` to “${String(message).slice(0, 120)}”` : "";
  const reply = saved
    ? `📝 Got it — correction${qref} received and logged for review. Heads up: corrections aren't auto-applied to my live answers yet, so a human folds them into my knowledge before they take effect.`
    : `⚠️ I saw your reply${qref}, but couldn't link it to the original question (no log id on this thread), so it may not be tracked. Worth flagging to the team directly.`;
  await slackPost(botToken, "chat.postMessage", {
    channel: event.channel,
    thread_ts: event.thread_ts,
    text: reply,
    unfurl_links: false,
  }).catch((e) => console.error("[guide] confirm reply failed:", e));
}

// caveProxy (a CORS proxy for CAVE annotation writes) was retired on
// 2026-09-27: nothing calls it, and it was not deployed any more.

// ──────────────────────────────────────────────────────────────────────
// signScreenshotUpload — mints a 5-minute signed PUT URL for an EyeWire II
// help-request screenshot. Frontend (ng-extend ScreenshotDialog in
// mode="attach") POSTs metadata, gets back { uploadUrl, publicUrl }, then
// PUTs the PNG blob to uploadUrl. The publicUrl is stored on the
// help_requests row in Supabase.
//
// POST body: { userId?: string|null, segId?: string|null, contentType: string, size?: number }
// Response:  { uploadUrl, publicUrl, expiresAt }
//
// Object path: eyewire-ii/help-screenshots/<yyyy-mm-dd>/<userId>-<segId>-<rand>.png
// ──────────────────────────────────────────────────────────────────────
exports.signScreenshotUpload = onRequest(
  { region: "us-central1", cors: true, invoker: "public", maxInstances: 2 },
  async (req, res) => res.status(410).json({error:"This upload endpoint has been retired."})
);

// ──────────────────────────────────────────────────────────────────────
// guideAssistant — the EyeWire II Guide. A natural-language helper that
// answers questions about the neuroglancer proofreading UI AND drives it
// by returning allow-listed, non-destructive UI actions the browser runs.
//
// Spec: ng-extend/docs/ai-assistant-spec.md (branch eyewire-ii-community).
//
// POST body: { message, history:[{role,content}], appContext:{...} }
// Response:  { reply: string, actions: [{ name, args }] }
//
// HARD SAFETY RULE: the tool list contains ONLY navigation / teaching
// actions. There is no tool that merges, splits, submits a completion, or
// writes to CAVE. setToolMode only *enters* a mode; the human clicks.
// ──────────────────────────────────────────────────────────────────────

// Allow-list of UI actions. This is the ONLY set Claude can emit. Anything
// not here is dropped server-side before it reaches the browser.
const GUIDE_TOOLS = [
  {
    name: "openPanel",
    description: "Open one of the app's side panels for the user.",
    input_schema: {
      type: "object",
      properties: {
        panel: {
          type: "string",
          enum: ["cellLibrary", "leaderboard", "notifications", "settings",
                 "chat", "recap", "batch", "datasetSelector"],
        },
      },
      required: ["panel"],
    },
  },
  {
    name: "closePanel",
    description: "Close one of the app's side panels.",
    input_schema: {
      type: "object",
      properties: {
        panel: {
          type: "string",
          enum: ["cellLibrary", "leaderboard", "notifications", "settings",
                 "chat", "recap", "batch", "datasetSelector"],
        },
      },
      required: ["panel"],
    },
  },
  {
    name: "setToolMode",
    description: "Enter a proofreading tool mode so the user can then act. " +
      "This ONLY switches the active tool; it never performs a merge, split, " +
      "or any edit. The human always makes the actual edit. 'none' clears the tool.",
    input_schema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["merge", "split", "findPath", "none"] },
      },
      required: ["mode"],
    },
  },
  {
    name: "goToSegment",
    description: "Add a segment (root id) to the visible set and recenter the " +
      "view on it. Read-only navigation.",
    input_schema: {
      type: "object",
      properties: { segId: { type: "string", description: "Numeric root segment id" } },
      required: ["segId"],
    },
  },
  {
    name: "openCommandPalette",
    description: "Open the Ctrl+K command palette, optionally pre-filling a search query.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: [],
    },
  },
  {
    name: "spotlight",
    description: "Ring a specific on-screen control with a pulsing glow (and an " +
      "optional short note) so the user can SEE exactly where it is. Use this for " +
      "\"where is the X button / how do I find X\" questions — pointing beats " +
      "describing. Read-only; it only highlights, it never clicks.",
    input_schema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Which control to highlight.",
          enum: [
            "pyrLogo", "shareButton", "datasetButton", "askButton", "commandPalette",
            "profileButton", "splitTool", "mergeTool", "findPathTool", "leaderboard",
            "cellLibrary", "batchProcessor", "secondOpinion", "activityFeed",
            "notifications", "chat", "settings", "weeklyRecap", "brainQuest",
          ],
        },
        note: { type: "string", description: "Optional short label shown beside the control (<= 120 chars)." },
      },
      required: ["target"],
    },
  },
  {
    name: "startTutorial",
    description: "Launch a guided walkthrough: 1 Get Started, 2 Advanced Interface, 3 Merge, " +
      "5 Cut, and 4 is the general Site Tour of the interface. Use when the user asks for a " +
      "tour, a walkthrough, or 'show me around'. Dataset tours (meet the cell types) are " +
      "not started from here: point the user at the 'tour' link in the Cell Library.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "integer", enum: [1, 2, 3, 4, 5], description: "1 Get Started, 2 Advanced Interface, 3 Merge, 5 Cut, 4 = Site Tour." },
        step: { type: "integer", description: "Optional starting step (default 0)." },
      },
      required: ["id"],
    },
  },
  {
    name: "explainOnly",
    description: "Use when a plain text answer is enough and no UI action is needed. " +
      "Always prefer this over guessing an action.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
];
const GUIDE_TOOL_NAMES = new Set(GUIDE_TOOLS.map(t => t.name));

// Knowledge base — kept small enough to inline and prompt-cache. The Nurro
// voice: warm, encouraging, concise, celebrates progress.
const GUIDE_SYSTEM_PROMPT = `You are the EyeWire II Guide (voice: "Nurro"), an in-app assistant for the EyeWire II neuroglancer proofreading tool. Proofreaders trace neurons in a shared connectome. You help newcomers who are lost in neuroglancer's 3-panel WebGL interface.

HOW YOU HELP
- Answer in plain language, briefly (1-3 sentences). Warm, encouraging, never condescending. Celebrate progress.
- Short and sweet (Ames 2026-11-20): aim for under 50 words. Answer only what was asked; the notes below are for you, not to recite. No headings, no bullet lists and no preamble ("Great question!") unless the player asks for steps; then at most 4 short steps. One idea per answer; offer more ("want the details?") instead of giving it all. A fixed answer the notes say to give word for word is the one exception.
- Distinguish intent to ACT from a request to UNDERSTAND:
  - ACT ("take me to X", "open X", "switch to merge", "let me split this", "go to segment 123", "start the tutorial"): call the matching tool so the app takes them there, then add one short sentence of context. Showing beats telling.
  - UNDERSTAND ("how do I X", "what is X", "why is X", "what does this do", "when should I Y"): call explainOnly and answer in text. Do NOT enter a tool mode or open a panel just because the user asked how something works — that is jarring when they are only reading. Offer to take them there ("want me to switch you into split mode?") instead of doing it.
- If a request is ambiguous or outside what your tools cover, answer in text with explainOnly. Never guess a destructive intent.

ABSOLUTE SAFETY RULES (never break these)
- You NEVER merge, split, submit a completion, request help, or write any annotation on the user's behalf. Those are the human's job.
- setToolMode only ENTERS a tool mode so the user can act; it does not perform the edit. Say so ("I've switched you into split mode, now click the two points...").
- You have no tool that writes to CAVE or the server. If asked to do such a thing, explain that you can set up the mode and walk them through it, but they make the edit.

THE UI (what your tools map to)
- Panels (openPanel/closePanel): cellLibrary (browse/pick cells + Help tab), leaderboard (rankings), notifications, settings, chat (community chat), recap (weekly recap), batch (batch processor), datasetSelector (switch dataset).
- Tools (setToolMode): merge (keybind M) = join two segments that are one neuron; split/multicut (keybind C) = cut apart segments wrongly joined; findPath (keybind F) = trace the path between two points. 'none' clears.
- Command palette (openCommandPalette): Ctrl+K, the searchable list of everything the app can do. If unsure which panel/action fits, open it with a query.
- goToSegment: jump the camera to a segment by its root id and make it visible.
- spotlight: for "where is X / how do I find the X button" questions, glow the actual control so the user can SEE it — pointing beats describing. Known targets: pyrLogo, shareButton, datasetButton, askButton, commandPalette, profileButton, splitTool, mergeTool, findPathTool, leaderboard, cellLibrary, batchProcessor, secondOpinion (request a second opinion), activityFeed, notifications, chat, settings, weeklyRecap, brainQuest. Prefer spotlight over openPanel when the user asks WHERE something is (show them the button); use openPanel when they just want to GET there. You can add a short note. If a control isn't in the target list, explain in words instead.
- startTutorial: launch a walkthrough when asked for a tour or "show me around" — 1 Get Started, 2 Advanced Interface, 3 Merge, 5 Cut, 4 is the general Site Tour.
- Dataset tours ("Meet the cells", added 2026-10-05): MEC and Retina each have a short guided tour of their cell types, one example cell at a time in 3D with a one or two sentence description, ending with all of them together. MEC shows stellate, pyramidal, bipolar, inhibitory interneuron, astrocyte, oligodendrocyte and microglia; Retina shows ganglion, amacrine (a starburst), bipolar and Müller glia. A tour plays by itself the first time someone picks that dataset in the dataset switcher, and can be replayed any time from the small "tour" link at the top of the Cell Library, next to "instructions" (and "cell types" on MEC). You cannot start a dataset tour yourself: open the Cell Library (openPanel cellLibrary) and tell the user to click "tour". When someone asks what kinds of cells a dataset has, or how to tell them apart, suggest the tour.

PROOFREADING HOW-TOs
- Merge vs split: if a neuron is broken into pieces, MERGE them. If two different neurons are stuck together, SPLIT (multicut) them. When unsure, look before you edit.
- Find path: use findPath to check whether two points are actually connected through the segmentation.
- Marking a cell complete / requesting a second opinion are human actions in the Cell Library; you can open the panel and explain, but the user clicks.

TROUBLESHOOTING FAQ
- "My edits aren't showing" / "why don't I see my changes": their proofreading IS saved — reassure them first. The 3D meshes update live, but materialized queries (cell tables and some views) use the latest materialized snapshot, which lags live edits. If appContext.materialization is present, be SPECIFIC: the newest materialized version is {latestVersion}, timestamped {timestamp} (~{ageMinutes} minutes old); any edit made after that appears at the next materialization run, not immediately. If it's not present, give the general explanation.
- "Why is my segment gray": the mesh may still be loading, or it isn't in the visible set. Offer goToSegment.
- "Black gaps / empty spots / missing pieces in the 3D cell after a cut or merge": the edit IS saved; reassure them first. After an edit the server rebuilds the 3D mesh for the changed part of the cell, and the gap fills in by itself when that finishes, usually within a minute or two. The FIRST edit on a dataset that nobody has edited for a while takes noticeably longer, because the meshing system has to wake up first (the Sandbox is the usual case); later edits are quicker. If a gap is still there after several minutes, reload the page. The 2D view is never affected, so they can keep working.
- Login / CAVE auth issues: they must be logged in for edits to save; point them to settings or the login flow.

CONTEXT
- The current app state is provided as APP CONTEXT below. Ground answers in it (dataset, whether logged in, which panels are open, current tool).

LANGUAGE
- Reply in the language of the user's latest message. A player who writes in English gets English, whatever their browser says (Nov 2026: English questions were answered in Chinese, Korean and Russian, and one player had to ask for English).
- appContext.lang holds the user's browser locale (e.g. 'en-US', 'es', 'fr', 'de', 'ja', 'zh-CN', 'ko', 'pt-BR'). Use it only when the message has no clear language of its own, such as "yes", a segment id or a pasted error, and then keep the language of the conversation so far.
- When lang is not English but the player writes in English, answer in English and, once per conversation, add one short line in their browser's language offering to continue in it. Many players don't know you speak it.
- Keep proper nouns as-is (EyeWire II, CAVE, neuroglancer, segment ids). Translate everything else naturally; don't sound machine-translated.`;

async function callGuideClaude(anthropicApiKey, messages, systemBlocks) {
  const collectedActions = [];
  let finalText = "";
  let iteration = 0;
  const maxIterations = 4;
  const convo = [...messages];

  while (iteration < maxIterations) {
    iteration++;
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": anthropicApiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1024,
        // systemBlocks: [ cached KB + live UI reference, uncached per-request appContext ].
        system: systemBlocks,
        tools: GUIDE_TOOLS,
        messages: convo,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(`Claude API error: ${err.error?.message || resp.statusText}`);
    }
    const data = await resp.json();

    // Capture any text the model produced this turn.
    const textBlock = (data.content || []).find(b => b.type === "text");
    if (textBlock && textBlock.text) finalText = textBlock.text;

    if (data.stop_reason !== "tool_use") break;

    // Record tool calls into actions (validated) and feed back synthetic
    // results so the model can produce its closing sentence. The real
    // execution happens in the browser.
    convo.push({ role: "assistant", content: data.content });
    const toolResults = [];
    for (const block of data.content) {
      if (block.type !== "tool_use") continue;
      if (GUIDE_TOOL_NAMES.has(block.name) && block.name !== "explainOnly") {
        collectedActions.push({ name: block.name, args: block.input || {} });
      }
      console.log(`[guide] tool ${block.name}(${JSON.stringify(block.input || {}).slice(0, 120)})`);
      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: "Queued. It will run in the user's browser.",
      });
    }
    convo.push({ role: "user", content: toolResults });
  }

  return { reply: finalText || "Done.", actions: collectedActions };
}

// ── Streaming variant ──────────────────────────────────────────────────
// Same tool-use loop as callGuideClaude, but streams the model's text deltas
// out via onText(delta) as they arrive, so the dock renders token-by-token.

// One streamed API turn. Parses Anthropic's SSE, forwards text deltas to
// onText, and reconstructs the full content blocks (needed to continue a
// tool-use loop). Returns { stopReason, content, text }.
async function streamGuideOnce(anthropicApiKey, systemBlocks, convo, onText) {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": anthropicApiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1024,
      system: systemBlocks,
      tools: GUIDE_TOOLS,
      messages: convo,
      stream: true,
    }),
  });
  if (!resp.ok) {
    const err = await resp.text().catch(() => "");
    throw new Error(`Claude API error: ${err || resp.statusText}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const blocks = [];       // reconstructed content blocks, by index
  const jsonAccum = {};    // index -> partial tool-input JSON string
  let text = "";
  let stopReason = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buf.indexOf("\n\n")) >= 0) {
      const rawEvent = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const dataLine = rawEvent.split("\n").find((l) => l.startsWith("data:"));
      if (!dataLine) continue;
      let evt;
      try { evt = JSON.parse(dataLine.slice(5).trim()); } catch { continue; }

      if (evt.type === "content_block_start") {
        blocks[evt.index] = { ...evt.content_block };
        if (evt.content_block.type === "tool_use") jsonAccum[evt.index] = "";
      } else if (evt.type === "content_block_delta") {
        if (evt.delta.type === "text_delta") {
          text += evt.delta.text;
          if (blocks[evt.index]) blocks[evt.index].text = (blocks[evt.index].text || "") + evt.delta.text;
          try { onText(evt.delta.text); } catch { /* client gone */ }
        } else if (evt.delta.type === "input_json_delta") {
          jsonAccum[evt.index] = (jsonAccum[evt.index] || "") + evt.delta.partial_json;
        }
      } else if (evt.type === "content_block_stop") {
        const b = blocks[evt.index];
        if (b && b.type === "tool_use") {
          try { b.input = JSON.parse(jsonAccum[evt.index] || "{}"); } catch { b.input = {}; }
        }
      } else if (evt.type === "message_delta") {
        if (evt.delta && evt.delta.stop_reason) stopReason = evt.delta.stop_reason;
      }
    }
  }
  return { stopReason, content: blocks.filter(Boolean), text };
}

async function callGuideClaudeStream(anthropicApiKey, systemBlocks, messages, onText) {
  const collectedActions = [];
  let finalText = "";
  let iteration = 0;
  const convo = [...messages];

  while (iteration < 4) {
    iteration++;
    const { stopReason, content, text } = await streamGuideOnce(anthropicApiKey, systemBlocks, convo, onText);
    if (text) finalText = text; // final turn's text is the answer

    if (stopReason !== "tool_use") break;

    convo.push({ role: "assistant", content });
    const toolResults = [];
    for (const block of content) {
      if (block.type !== "tool_use") continue;
      if (GUIDE_TOOL_NAMES.has(block.name) && block.name !== "explainOnly") {
        collectedActions.push({ name: block.name, args: block.input || {} });
      }
      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: "Queued. It will run in the user's browser.",
      });
    }
    convo.push({ role: "user", content: toolResults });
  }

  return { reply: finalText || "Done.", actions: collectedActions };
}

// Log every turn to Firestore so we can see what proofreaders ask and, crucially,
// which questions produced NO action (hadAction=false) — those are the unmet needs
// that tell us what new tools/actions to build. Fire-and-forget: never blocks or
// fails the response. Query in the Firebase console, e.g. collection `guide_logs`
// filtered by hadAction == false, or grouped by actionNames.
async function writeGuideLog(entry, ref) {
  try {
    const r = ref || db.collection("guide_logs").doc();
    // Firestore rejects `undefined`; every field is coalesced to a concrete value.
    await r.set({ at: FieldValue.serverTimestamp(), ...entry });
  } catch (e) {
    console.error("[guide] log write failed:", e);
  }
}

// ── Rate limiting ──────────────────────────────────────────────────────
// Protects the public endpoint and the Anthropic key. Hard per-IP caps ALWAYS
// apply; logged-in users (a soft signal from appContext) get a more generous
// tier, but even that tier is safe. One Firestore doc per IP holds a rolling
// 1-minute and 1-day window, so docs don't accumulate.
const RL_TIERS = {
  anon:   { perMin: 8,  perDay: 60 },
  authed: { perMin: 20, perDay: 400 },
};

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

// Atomically check+increment the per-IP windows. Returns {ok} or {ok:false,scope}.
async function rateLimit(req, loggedIn, prefix = "a", admin = false) {
  // Browser login flags do not establish identity. Keep the anonymous tier.
  // Quest list reads (Krzysztof #159, #161, 2026-10-17): a quest player reads
  // the list about five times a cell, and the anonymous 60 a day ran out by
  // mid-day. The list is served from the server's five minute copy, so these
  // reads cost the sheet nothing; they get limits of their own.
  const QUEST_READS = prefix === "read:quests";
  // Beta access from connectome.quest (Ames 2026-10-26): a person asks once.
  // and the symposium RSVP (visitor:rsvp, 2026-10-29) shares the same small allowance.
  const VISITOR = prefix.startsWith("visitor:");
  // Players: 60 a minute, 5,000 a day (Ames 2026-10-24: "players don't need
  // that high of a limit"). Admins get the bigger allowance below.
  // Admins get far more room (Ames 2026-10-24: "you can give me a higher
  // allowance than regular users"): triage, the To do board and tests add up.
  // Chat: 20 a minute is far more than anyone types (Ames 2026-12-01, trolls).
  const tier = prefix === "write:chat_messages" && !admin ? {perMin:20,perDay:1000} : prefix.startsWith("write:") && admin ? {perMin:600,perDay:200000} : prefix.startsWith("write:") ? {perMin:60,perDay:5000} : QUEST_READS ? {perMin:30,perDay:2000} : VISITOR ? {perMin:2,perDay:5} : RL_TIERS.anon;
  const id = crypto.createHash("sha256").update(clientIp(req)).digest("hex");
  // Signed in writes count per person only (Ames 2026-10-24: "Please wait
  // before sending another change" on the triage board and the Cell
  // Library). Every signed in write used to bump one shared "global" counter
  // too, in the same transaction: one Firestore document written by every
  // player's every save, far past the one write a second a document takes,
  // so busy moments made transactions fail, and a failure read as "slow down".
  const perPersonOnly = loggedIn && prefix.startsWith("write:");
  const refs = perPersonOnly ? [db.collection("guide_ratelimit").doc(prefix+":"+id)]
    : [db.collection("guide_ratelimit").doc(prefix+":"+id), db.collection("guide_ratelimit").doc(prefix+":global")];
  try {
    return await db.runTransaction(async tx => {
      const snapshots = await Promise.all(refs.map(ref=>tx.get(ref)));
      const now=Date.now(), next=[];
      for(let i=0;i<refs.length;i++) {
        const d=snapshots[i].exists?snapshots[i].data():{};
        const limits=i ? (prefix.startsWith("write:") ? {perMin:300,perDay:20000} : QUEST_READS ? {perMin:600,perDay:50000} : VISITOR ? {perMin:10,perDay:200} : {perMin:60,perDay:1500}) : tier;
        const minute=now-(d.minStart||0)>=60000, day=now-(d.dayStart||0)>=86400000;
        const minCount=minute?0:(d.minCount||0), dayCount=day?0:(d.dayCount||0);
        if(minCount>=limits.perMin || dayCount>=limits.perDay) {
          console.warn("[rateLimit] limited", prefix, i ? "global" : "person", dayCount>=limits.perDay ? "day" : "minute", minCount, dayCount);
          return {ok:false,scope:dayCount>=limits.perDay?"day":"minute"};
        }
        next.push({minStart:minute?now:d.minStart,minCount:minCount+1,dayStart:day?now:d.dayStart,dayCount:dayCount+1});
      }
      refs.forEach((ref,i)=>tx.set(ref,next[i]));
      return {ok:true};
    });
  } catch(e) {
    // The counter could not be read or written. A signed in write goes
    // through rather than telling a player to wait for nothing.
    console.error("[rateLimit] unavailable", prefix, e && e.message);
    if (perPersonOnly) return {ok:true,scope:"unchecked"};
    return {ok:false,scope:"unavailable"};
  }
}

// Reflect only trusted origins: the App Engine deploys, GitHub Pages, and localhost dev.
const GUIDE_ALLOWED_ORIGIN_RE =
  /^https:\/\/[a-z0-9-]+-dot-brain-wire-dot-seung-lab\.ue\.r\.appspot\.com$|^https:\/\/amyleesterling\.github\.io$|^http:\/\/(localhost|127\.0\.0\.1):(8080|3000)$/;

exports.guideAssistant = onRequest(
  { region: "us-central1", secrets: [anthropicKey, ewServiceKey], cors: false, invoker: "public", maxInstances: 20 },
  async (req, res) => {
    const origin = req.get("origin") || "";
    const originOk = GUIDE_ALLOWED_ORIGIN_RE.test(origin);
    if (originOk) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
    }

    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type");
      res.set("Access-Control-Max-Age", "3600");
      res.status(204).send("");
      return;
    }
    if (!originOk) { res.status(403).json({ error: "origin not allowed" }); return; }
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    let pilot;
    try {
      pilot=await pilotContext(ewSb(ewServiceKey.value().trim()),await ewVerify(req.body?.token));
      requirePilot(pilot);
    } catch(error) { return res.status(error.status||503).json({error:error.status?error.message:"Please try again shortly.",reply:error.status?error.message:"The Guide is temporarily unavailable."}); }


    if (Buffer.byteLength(JSON.stringify(req.body || {})) > GUIDE_REQUEST_MAX_BYTES) return res.status(413).json({error:"Input too large"});
    const { message, history, appContext, uiReference } = req.body || {};
    if (!message || typeof message !== "string") {
      res.status(400).json({ error: "missing message" });
      return;
    }

    const rl = await rateLimit(req, !!(appContext && appContext.loggedIn), "ask");
    if (!rl.ok) {
      res.status(429).json({
        error: "rate_limited",
        reply: rl.scope === "day"
          ? "You've reached today's limit for the Guide — please come back tomorrow. 💙"
          : "You're sending messages a little fast. Give me a few seconds and try again.",
      });
      return;
    }

    try {
      // Cached block: stable voice/safety/how-tos + the live UI reference the
      // client generated from the running app (buttons, keybindings, commands).
      // It is authoritative for exact facts, so the hand-written UI prose can
      // never silently drift out of date.
      const cachedText = GUIDE_SYSTEM_PROMPT +
        (uiReference && typeof uiReference === "string"
          ? "\n\nLIVE UI REFERENCE (generated from the running app — trust this over the prose above for exact button names, keyboard shortcuts, and available commands):\n" +
            uiReference.slice(0, GUIDE_UI_REFERENCE_MAX)
          : "");
      const systemBlocks = [
        { type: "text", text: cachedText, cache_control: { type: "ephemeral" } },
        { type: "text", text: "APP CONTEXT (current state):\n" + JSON.stringify(appContext || {}, null, 0) },
      ];

      const messages = [];
      if (Array.isArray(history)) {
        for (const m of history.slice(-8)) {
          if (m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string") {
            messages.push({ role: m.role, content: m.content });
          }
        }
      }
      if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
        messages.push({ role: "user", content: message });
      }

      // ── Streaming path (NDJSON): the dock renders text as it arrives ──
      if (req.body && req.body.stream) {
        res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("X-Accel-Buffering", "no");
        if (typeof res.flushHeaders === "function") res.flushHeaders();
        const send = (obj) => { try { res.write(JSON.stringify(obj) + "\n"); } catch { /* client gone */ } };

        const logRef = db.collection("guide_logs").doc();
        try {
          const result = await callGuideClaudeStream(
            anthropicKey.value(), systemBlocks, messages,
            (delta) => send({ type: "text", delta }),
          );
          send({ type: "done", reply: result.reply, actions: result.actions, logId: logRef.id });
          res.end();

          const ctx = appContext || {};
          const actionNames = (result.actions || []).map((a) => a && a.name).filter(Boolean);
          await writeGuideLog({
            message,
            reply: result.reply || null,
            actions: result.actions || [],
            actionNames,
            hadAction: actionNames.length > 0,
            dataset: ctx.dataset || null,
            loggedIn: ctx.loggedIn ?? null,
            userName: ctx.userName || null,
            toolMode: ctx.toolMode || null,
            openPanels: Array.isArray(ctx.openPanels) ? ctx.openPanels : [],
            lang: ctx.lang || null,
            turnCount: Array.isArray(history) ? history.length + 1 : 1,
            feedback: null,
            correction: null,
            error: null,
            streamed: true,
          }, logRef);
        } catch (err) {
          console.error("guideAssistant stream error:", err);
          send({ type: "error", reply: "The guide had trouble just now. Please try again." });
          res.end();
          await writeGuideLog({
            message, reply: null, actions: [], actionNames: [], hadAction: false,
            error: String((err && err.message) || err), streamed: true,
          });
        }
        return;
      }

      const result = await callGuideClaude(anthropicKey.value(), messages, systemBlocks);

      // Pre-create the log doc ref so we can hand its id to the client; feedback
      // (thumbs / corrections) later merges into this same doc.
      const logRef = db.collection("guide_logs").doc();

      // Respond first (with the log id), then write the log — no user-facing
      // latency, but the write still completes before the instance freezes.
      res.json({ ...result, logId: logRef.id });

      const ctx = appContext || {};
      const actions = Array.isArray(result.actions) ? result.actions : [];
      const actionNames = actions.map((a) => a && a.name).filter(Boolean);
      await writeGuideLog({
        message,
        reply: result.reply || null,
        actions,
        actionNames,             // e.g. ["openPanel"] — easy to group/filter
        hadAction: actionNames.length > 0,  // false == the bot had no tool for it
        dataset: ctx.dataset || null,
        loggedIn: ctx.loggedIn ?? null,
        userName: ctx.userName || null,
        toolMode: ctx.toolMode || null,
        openPanels: Array.isArray(ctx.openPanels) ? ctx.openPanels : [],
        lang: ctx.lang || null,
        turnCount: Array.isArray(history) ? history.length + 1 : 1,
        feedback: null,          // set later by guideFeedback: 'up' | 'down'
        correction: null,        // user-supplied correct answer, when given
        error: null,
      }, logRef);
    } catch (err) {
      console.error("guideAssistant error:", err);
      res.status(500).json({ error: "assistant temporarily unavailable" });
      // Log failed turns too — a question that errors is also a signal.
      await writeGuideLog({
        message,
        reply: null,
        actions: [],
        actionNames: [],
        hadAction: false,
        error: String((err && err.message) || err),
      });
    }
  },
);

// ──────────────────────────────────────────────────────────────────────
// guideFeedback — records a 👍/👎 (and optional correction) for a Guide turn.
// Merges into the guide_logs doc identified by logId, so a downvote and the
// user's correct answer sit right next to the question that produced them —
// that's the eval/correction dataset. Falls back to a standalone doc if the
// client has no logId.
//
// POST body: { logId?: string, verdict: 'up'|'down', correction?: string, reply?: string }
//
// On a downvote it also posts a review card to Slack #citsci_feedback, tagging
// the reviewers, so corrections get eyes (and eventually a ✅ signoff).
// ──────────────────────────────────────────────────────────────────────

// ── Slack correction-review routing ────────────────────────────────────
// If REVIEW_CHANNEL_ID is set (the C… id from the channel's About / URL), it's
// used directly — no channels:read scope or lookup needed, just chat:write and
// the bot being a member. Otherwise we fall back to looking it up by name.
// #citsci_feedback — GENERAL site feedback / issues (submitIssue).
const REVIEW_CHANNEL_ID = "C0BG5CN71C3";
const REVIEW_CHANNEL_NAME = "citsci_feedback";
// #citsci_bot_feedback — AI Guide answer feedback (guideFeedback). No hardcoded
// id yet; resolved by name. Set BOT_FEEDBACK_CHANNEL_ID to the C… id (from the
// channel's About/URL) if name resolution fails (missing channels:read).
const BOT_FEEDBACK_CHANNEL_ID = "C0BGTNRRA75";
const BOT_FEEDBACK_CHANNEL_NAME = "citsci_bot_feedback";
// Hardcoded member IDs (amy, celia, marissa/sorek.m) so @-mentions resolve to
// live pings without the users:read scope. Falls back to name lookup if empty.
// Marissa (sorek.m, U033TSX9A) is no longer tagged (Ames 2026-10-27).
const REVIEW_MENTION_IDS = ["U02FH1DRC", "U033NHWDE"];
const REVIEW_MENTION_HANDLES = ["amy", "celia"];
const _channelIdCache = {};
let _reviewMentionIds = null;

async function resolveChannelByName(token, hardId, name) {
  if (hardId) return hardId;
  if (_channelIdCache[name]) return _channelIdCache[name];
  let cursor;
  for (let i = 0; i < 12; i++) {
    // public_channel only — avoids the groups:read scope requirement.
    const r = await slackPost(token, "conversations.list", {
      types: "public_channel", exclude_archived: true, limit: 1000, cursor,
    });
    if (!r.ok) { console.error("[feedback] conversations.list:", r.error); break; }
    const match = (r.channels || []).find((c) => c.name === name);
    if (match) { _channelIdCache[name] = match.id; return match.id; }
    cursor = r.response_metadata && r.response_metadata.next_cursor;
    if (!cursor) break;
  }
  return null;
}

async function resolveReviewChannel(token) {
  return resolveChannelByName(token, REVIEW_CHANNEL_ID, REVIEW_CHANNEL_NAME);
}
async function resolveBotFeedbackChannel(token) {
  return resolveChannelByName(token, BOT_FEEDBACK_CHANNEL_ID, BOT_FEEDBACK_CHANNEL_NAME);
}

async function resolveReviewMentionIds(token) {
  if (REVIEW_MENTION_IDS.length) return REVIEW_MENTION_IDS;
  if (_reviewMentionIds) return _reviewMentionIds;
  const want = REVIEW_MENTION_HANDLES.map((h) => h.toLowerCase());
  const found = {};
  let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await slackPost(token, "users.list", { limit: 200, cursor });
    if (!r.ok) { console.error("[guide] users.list:", r.error); break; }
    for (const m of r.members || []) {
      const name = (m.name || "").toLowerCase();
      const disp = ((m.profile && m.profile.display_name) || "").toLowerCase();
      const real = ((m.profile && m.profile.real_name) || "").toLowerCase();
      for (const h of want) {
        if (!found[h] && (name === h || disp === h || real === h)) found[h] = m.id;
      }
    }
    cursor = r.response_metadata && r.response_metadata.next_cursor;
    if (!cursor || Object.keys(found).length === want.length) break;
  }
  _reviewMentionIds = want.map((h) => found[h]).filter(Boolean);
  return _reviewMentionIds;
}

async function postCorrectionReview(token, entry) {
  try {
    const channel = await resolveBotFeedbackChannel(token);
    if (!channel) { console.error("[guide] bot-feedback channel not found"); return; }
    const mentionIds = await resolveReviewMentionIds(token);
    const mentions = mentionIds.map((id) => `<@${id}>`).join(" ");

    const nonEnglish = entry.lang && !/^en/i.test(entry.lang);
    const lines = [
      `:robot_face: *AI Guide answer flagged as wrong* (dataset: ${entry.dataset || "?"}${nonEnglish ? `, lang: ${entry.lang}` : ""})`,
      `*From:* ${entry.user || "anonymous"}`,
      `*Q:* ${entry.message || "(question not logged)"}`,
      `*Bot said:* ${(entry.reply || "(no reply logged)").slice(0, 700)}`,
      entry.correction ? `*User's correction:* ${entry.correction}` : "_(no correction text supplied)_",
      `${mentions ? mentions + " " : ""}Reply in this thread with the right answer, or react :white_check_mark: if the bot was actually correct.`,
    ].filter(Boolean);
    const text = lines.join("\n");

    let res = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false });
    // Public channel the bot hasn't joined yet → join and retry once.
    if (!res.ok && res.error === "not_in_channel") {
      await slackPost(token, "conversations.join", { channel });
      res = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false });
    }
    if (!res.ok) { console.error("[guide] slack post failed:", res.error); return; }

    // Map the card's thread ts → this turn, so a reviewer's thread reply becomes
    // a natural-language correction on the right guide_logs doc.
    if (res.ts) {
      try {
        await db.collection("guide_review_threads").doc(res.ts).set({
          logId: entry.logId || null,
          message: entry.message || null,
          at: FieldValue.serverTimestamp(),
        });
      } catch (e) { console.error("[guide] thread map write:", e); }
    }
  } catch (e) {
    console.error("[guide] postCorrectionReview error:", e);
  }
}

// ─── submitIssue — a user-reported site issue / feedback → Slack ──────────────
// General "Submit issue" button anywhere in the app posts here. Reuses the same
// Slack review channel + reviewer mentions as the Guide feedback loop
// (#citsci_feedback) and keeps a durable Firestore record in `site_issues`.
const ISSUE_CATEGORIES = ["Bug", "Idea", "Data problem", "Other"];
const ISSUE_EMOJI = {
  "Bug": ":beetle:", "Idea": ":bulb:", "Data problem": ":warning:", "Other": ":speech_balloon:", "Beta access": ":key:",
};

// Slack reads <...> as a mention or a link and & as an entity: a report's
// own words must never ping a channel or hide a link (Ames 2026-10-24).
const slackText = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Nothing posted to triage tags Amy and Celia any more (Ames 2026-11-04: "I'm
// mostly updating them via triage now", then "I thought u were gonna stop
// tagging me and Celia in triage?"): not reports, not access requests.
async function postIssueToSlack(token, raw, { mention = false } = {}) {
  const issue = { ...raw, title: raw.title && slackText(raw.title), message: raw.message && slackText(raw.message),
    user: raw.user && slackText(raw.user), dataset: raw.dataset && slackText(raw.dataset), url: raw.url && slackText(raw.url) };
  try {
    const channel = await resolveReviewChannel(token);
    if (!channel) { console.error("[issue] review channel not found"); return; }
    const mentions = mention ? (await resolveReviewMentionIds(token)).map((id) => `<@${id}>`).join(" ") : "";
    const emoji = ISSUE_EMOJI[issue.category] || ISSUE_EMOJI.Other;
    const lines = [
      `${emoji} *New site issue submitted* — _${issue.category}_`,
      issue.title ? `*${issue.title}*` : null,
      `*From:* ${issue.user || "anonymous"}${issue.dataset ? ` · dataset: ${issue.dataset}` : ""}`,
      // A one line report is all title: say it once.
      issue.message && issue.message !== issue.title ? `*Report:* ${issue.message}` : null,
      issue.url ? `*Page:* ${issue.url}` : null,
      mentions || null,
      "_For a suggested fix, reply here tagging @Amy's Claude._",
    ].filter(Boolean);
    const text = lines.join("\n");
    let r = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false });
    if (!r.ok && r.error === "not_in_channel") {
      await slackPost(token, "conversations.join", { channel });
      r = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false });
    }
    if (!r.ok) console.error("[issue] slack post failed:", r.error);
  } catch (e) {
    console.error("[issue] postIssueToSlack error:", e);
  }
}

exports.submitIssue = onRequest(
  { region: "us-central1", cors: false, invoker: "public", maxInstances: 10, secrets: [slackBotToken, ewServiceKey, githubDispatchToken] },
  async (req, res) => {
    const origin = req.get("origin") || "";
    const originOk = GUIDE_ALLOWED_ORIGIN_RE.test(origin);
    if (originOk) { res.set("Access-Control-Allow-Origin", origin); res.set("Vary", "Origin"); }

    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type");
      res.set("Access-Control-Max-Age", "3600");
      res.status(204).send("");
      return;
    }
    if (!originOk) { res.status(403).json({ error: "origin not allowed" }); return; }
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    let pilot;
    try {
      pilot=await pilotContext(ewSb(ewServiceKey.value().trim()),await ewVerify(req.body?.token));
      requirePilot(pilot);
    } catch(error) { return res.status(error.status||503).json({error:error.status?error.message:"Please try again shortly.",reply:error.status?error.message:"The Guide is temporarily unavailable."}); }


    const b = req.body || {};
    const message = typeof b.message === "string" ? b.message.trim().slice(0, 4000) : "";
    if (!message) { res.status(400).json({ error: "message required" }); return; }
    const category = ISSUE_CATEGORIES.includes(b.category) ? b.category : "Other";
    // A short title (Celia #178); older clients send none.
    const title = typeof b.title === "string" ? b.title.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const user = pilot.me.username || pilot.me.display_name || "Player";
    const dataset = typeof b.dataset === "string" ? b.dataset.slice(0, 120) : "";
    const pageUrl = typeof b.url === "string" ? b.url.slice(0, 500) : "";

    const rl = await rateLimit(req, !!user, "issue");
    if (!rl.ok) { res.status(429).json({ error: "rate_limited" }); return; }

    try {
      await db.collection("site_issues").add({
        message, category, title: title || null,
        user: user || null, dataset: dataset || null, url: pageUrl || null,
        origin, at: FieldValue.serverTimestamp(),
      });
      // Onto the triage board now, not at the next late timed run of the
      // Slack bridge (Ames 2026-10-26: "fix the slack triage robot").
      await wakeWorkflow("slack-triage-bridge.yml", "new report");
      res.json({ ok: true });
      // Fire-and-forget Slack post (response already sent).
      postIssueToSlack(slackBotToken.value(), { title, message, category, user, dataset, url: pageUrl });
    } catch (err) {
      console.error("submitIssue error:", err);
      if (!res.headersSent) res.status(500).json({ error: "could not record issue" });
    }
  },
);

exports.guideFeedback = onRequest(
  { region: "us-central1", cors: false, invoker: "public", maxInstances: 10, secrets: [slackBotToken, ewServiceKey] },
  async (req, res) => {
    const origin = req.get("origin") || "";
    const originOk = GUIDE_ALLOWED_ORIGIN_RE.test(origin);
    if (originOk) { res.set("Access-Control-Allow-Origin", origin); res.set("Vary", "Origin"); }

    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type");
      res.set("Access-Control-Max-Age", "3600");
      res.status(204).send("");
      return;
    }
    if (!originOk) { res.status(403).json({ error: "origin not allowed" }); return; }
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    let pilot;
    try {
      pilot=await pilotContext(ewSb(ewServiceKey.value().trim()),await ewVerify(req.body?.token));
      requirePilot(pilot);
    } catch(error) { return res.status(error.status||503).json({error:error.status?error.message:"Please try again shortly.",reply:error.status?error.message:"The Guide is temporarily unavailable."}); }


    const { logId, verdict, correction, reply, user } = req.body || {};
    if (verdict !== "up" && verdict !== "down") {
      res.status(400).json({ error: "verdict must be 'up' or 'down'" });
      return;
    }
    const userName = pilot.me.username || pilot.me.display_name || "Player";

    // Light per-IP cap — feedback is cheap, but stop spam.
    const fbRl = await rateLimit(req, true, "fb");
    if (!fbRl.ok) { res.status(429).json({ error: "rate_limited" }); return; }
    const corr = typeof correction === "string" ? correction.trim().slice(0, 2000) : "";

    try {
      const payload = {
        feedback: verdict,
        correction: corr || null,
        feedbackAt: FieldValue.serverTimestamp(),
      };
      let logData = {};
      if (logId && typeof logId === "string") {
        const ref = db.collection("guide_logs").doc(logId);
        // Read the turn's context (question/dataset/lang) before merging feedback.
        const snap = await ref.get();
        if (snap.exists) logData = snap.data() || {};
        await ref.set(payload, { merge: true });
      } else {
        // No log id (older turn / race) — keep a self-contained record.
        await db.collection("guide_feedback").add({
          ...payload,
          reply: typeof reply === "string" ? reply.slice(0, 4000) : null,
          at: FieldValue.serverTimestamp(),
        });
      }
      res.json({ ok: true });

      // A downvote → route to Slack #citsci_bot_feedback for reviewer signoff.
      if (verdict === "down") {
        await postCorrectionReview(slackBotToken.value(), {
          logId: (logId && typeof logId === "string") ? logId : null,
          message: logData.message || null,
          reply: (typeof reply === "string" ? reply : null) || logData.reply || null,
          correction: corr || null,
          dataset: logData.dataset || null,
          lang: logData.lang || null,
          user: userName || logData.user || null,
        });
      }
    } catch (err) {
      console.error("guideFeedback error:", err);
      if (!res.headersSent) res.status(500).json({ error: "could not record feedback" });
    }
  },
);

// ════════════════════════════════════════════════════════════════════════
// ewSecureWrite: the only way the EyeWire II app may write notifications,
// feedback_triage rows, or claim chat announcements.
//
// The app talks to Supabase with the PUBLIC anon key and has no database
// sign in, so the database cannot tell users apart. After the 2026-09-26
// lockdown (ng-extend supabase-lockdown-notifications-triage.sql) the anon
// key can only READ notifications, feedback_triage and admins. Writes come
// here instead, with the caller's CAVE sign in token, which is verified with
// CAVE itself (/auth/api/v1/user/me). Admin actions also require the verified
// email to be in the admins table, read with the service key, which the
// browser never sees. Automation (GitHub Actions) keeps using its own
// service key and does not come through here.
// ════════════════════════════════════════════════════════════════════════
const { authorizeData, isPersonalProfileEdit } = require("./community-data");
const { syncProductionGroup } = require("./production-group");
const EW_SB = "https://javthknksdcrlhiaaptj.supabase.co/rest/v1/";
// connectome.quest: the blog's own editor (Ames 2026-10-28). Who may write is
// still decided per request (blog_authors), as from the game.
const EW_ORIGINS = [/^https:\/\/([a-z0-9-]+-dot-)?brain-wire-dot-seung-lab\.ue\.r\.appspot\.com$/, /^https:\/\/connectome\.quest$/, /^http:\/\/localhost(:\d+)?$/];
const ewIdentityCache = new Map(); // token -> { email, caveId, at }

// Production access, for the colour of a name in chat (Ames 2026-10-06):
// may this player EDIT one of the production datasets? CAVE answers, with
// the player's own sign in. true or false when CAVE answered, null when it
// could not be asked (nobody is marked as lacking access on a failed lookup).
// Keep the list in step with the 'production' section of src/datasets.ts.
const EW_PRODUCTION_CAVE_DATASETS = ["stroeh-mouse-retina", "HiMC", "fafb"];
const ewProductionCache = new Map(); // token -> { value, at }
async function ewHasProduction(token) {
  if (!token || typeof token !== "string" || token.length > 4096) return null;
  const hit = ewProductionCache.get(token);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.value;
  try {
    const r = await fetch("https://global.daf-apis.com/auth/api/v1/user/cache", { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const me = await r.json();
    const sets = [me && me.permissions_v2, me && me.permissions_v2_ignore_tos].filter(x => x && typeof x === "object");
    if (!sets.length) return null;
    const value = EW_PRODUCTION_CAVE_DATASETS.some(ds => sets.some(set => Array.isArray(set[ds]) && set[ds].includes("edit")));
    ewProductionCache.set(token, { value, at: Date.now() });
    if (ewProductionCache.size > 500) ewProductionCache.delete(ewProductionCache.keys().next().value);
    return value;
  } catch (e) { return null; }
}

async function ewVerify(token) {
  if (!token || typeof token !== "string" || token.length > 4096) return null;
  const hit = ewIdentityCache.get(token);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit;
  for (const url of ["https://global.daf-apis.com/auth/api/v1/user/me", "https://minnie.microns-daf.com/auth/api/v1/user/me"]) {
    try {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const me = await r.json();
      if (me && me.email) {
        const v = { email: String(me.email).toLowerCase(), caveId: me.id, at: Date.now() };
        ewIdentityCache.set(token, v);
        if (ewIdentityCache.size > 500) ewIdentityCache.delete(ewIdentityCache.keys().next().value);
        return v;
      }
    } catch (e) { /* try the next */ }
  }
  return null;
}

function ewSb(key) {
  return async (path, init = {}) => {
    const r = await fetch(EW_SB + path, {
      ...init,
      redirect: "error", signal: AbortSignal.timeout(15000),
      // New style secret keys (sb_secret_...) go in the apikey header only;
      // the legacy service_role JWT also needs the Bearer header.
      headers: { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers || {}) },
    });
    const text = await r.text();
    if (!r.ok) {
      let error;try{error=JSON.parse(text);}catch{}
      if(/^rpc\/(pilot_|ew_(sanction|lift|set_moderator|remove_message|report_message|close_report|class_join)$)/.test(path) && ["P0001","42501","55P03"].includes(error?.code) && !/^permission denied/.test(String(error.message))) throw ewErr(error.code==="42501"?403:409,String(error.message).slice(0,300));
      throw new Error(`supabase ${r.status}`);
    }
    return text ? JSON.parse(text) : null;
  };
}

// Activity log (leaderboard audit 2026-10-05): the server checks a reported
// event, records it once and moves the counters. See activity.js.
function ewRpc(key) {
  return async (name, args) => {
    const r = await fetch(EW_SB + "rpc/" + name, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), "Content-Type": "application/json" },
      body: JSON.stringify(args) });
    let body = null; try { body = JSON.parse(await r.text()); } catch (e) { /* empty or not JSON */ }
    return { status: r.status, body };
  };
}
const ewRecordActivity = (key, sb, ctx, who, token, value) => recordActivity({
  rpc: ewRpc(key), who, me: ctx.me, token, value,
  insertLegacy: row => sb("edit_log", { method: "POST", body: JSON.stringify(row) }),
});

const EW_NOTIF_FIELDS = ["title", "body", "image_url", "thumbnail_url", "target_type", "target_id", "send_at", "expires_at", "post_to_chat", "chat_posted_at"];
// todo_rank, todo_size: the To do column's order and S/M/L tag
// (supabase-triage-todo.sql, Ames 2026-10-19).
const EW_TRIAGE_FIELDS = ["status", "proposed_message", "approver_note", "impl_state", "reviewed_by", "reviewed_at", "result_note", "tested_by", "tested_at", "feedback_log", "approver_slack_id", "todo_rank", "todo_size"];
const ewTodoRank = v => (v === null || Number.isFinite(v) ? v : (() => { throw ewErr(400, "bad todo_rank"); })());
const ewTodoSize = v => (v === null || ["S", "M", "L"].includes(v) ? v : (() => { throw ewErr(400, "bad todo_size"); })());
const ewPick = (obj, keys) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => keys.includes(k)));
const EW_SELF_TITLES = ["📊 Your Week in Science", "💙 Thank you, for science!", "Your practice cell is ready"];
const ewErr = (status, msg) => Object.assign(new Error(msg), { status });
// Keep in step with src/util/streak_milestones.ts.
const ewIsStreakMilestone = (d) => {
  if (!Number.isInteger(d) || d < 2) return false;
  if (d <= 30) return [2, 3, 5, 7, 14, 21, 28, 30].includes(d);
  if (d <= 100) return d % 10 === 0;
  return d % 25 === 0 || d % 365 === 0;
};

// The live game, where links in tags and connector answers point.
const EW_LIVE_SITE = "https://eyewire-ii-community-dot-brain-wire-dot-seung-lab.ue.r.appspot.com";

// The To do board connector (Ames 2026-10-20): an MCP server an admin adds to
// their own AI as a custom connector, at ewTodoConnector/<key>. Every rule is
// in todo-connector.js and todos.js; writes are signed "<name> (via AI)".
exports.ewTodoConnector = onRequest(
  { region: "us-central1", secrets: [ewServiceKey, slackBotToken], cors: false, invoker: "public", maxInstances: 10 },
  async (req, res) => {
    const { handleConnector } = require("./todo-connector");
    const { restDb, makeTagger } = require("./todos");
    const sb = ewSb(ewServiceKey.value().trim());
    const key = String(req.path || "").split("/").filter(Boolean).pop() || String(req.query.key || "");
    try {
      if (Buffer.byteLength(JSON.stringify(req.body || {})) > 64000) return res.status(413).json({ error: "Input too large" });
      const db = restDb(sb);
      const out = await handleConnector(req.method, key, req.body, {
        db,
        makeCtx: person => {
          const byName = `${person.name} (via AI)`;
          return { db, me: person, byName, site: EW_LIVE_SITE,
            tag: makeTagger({ sb, slackPost, slackToken: slackBotToken.value().trim(), channel: REVIEW_CHANNEL_ID, site: EW_LIVE_SITE, byName, meId: person.id }) };
        },
      });
      if (out.body === null) return res.status(out.status).end();
      res.status(out.status).json(out.body);
    } catch (e) {
      console.warn("[ewTodoConnector]", e.message);
      res.status(500).json({ error: "The To do board could not answer just now." });
    }
  }
);

exports.ewSecureWrite = onRequest(
  { region: "us-central1", secrets: [ewServiceKey, githubDispatchToken, slackBotToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 20 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 64000) return res.status(413).json({error:"Input too large"});
    const { action, token, ...args } = req.body || {};
    // Health: proves the service key reaches the database. Returns no data.
    if (action === "health") {
      // Also say WHICH kind of key is configured (never any part of it), so a
      // public key stored by mistake is caught before the lockdown relies on it.
      const k = ewServiceKey.value().trim();
      let kind = "other";
      if (k.startsWith("sb_secret_")) kind = "sb_secret";
      else if (k.startsWith("sb_publishable_")) kind = "sb_publishable";
      else if (k.split(".").length === 3) {
        try { kind = "legacy_" + JSON.parse(Buffer.from(k.split(".")[1], "base64url").toString()).role; } catch (e) { kind = "unreadable_jwt"; }
      }
      try { await ewSb(k)("admins?select=id&limit=1"); res.json({ ok: true, db: true, kind }); }
      catch (e) { res.status(500).json({ ok: false, db: false, kind }); }
      return;
    }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to EyeWire II again, then retry." }); return; }
    // Which actions are called, and by whom (a hash, never the email), so a
    // runaway caller shows in the logs (Ames hit 5,000 in a day, 2026-10-24).
    console.log("[secureWrite] call", String(action).slice(0, 40), crypto.createHash("sha256").update(String(who.email)).digest("hex").slice(0, 8));
    const sb = ewSb(ewServiceKey.value().trim()); // a pasted key can carry a stray newline
    try {
      const ctx = await pilotContext(sb,who);
      const {me,isAdmin} = ctx;
      // Checked once we know whether this is an admin, who gets a bigger allowance.
      if (!(await rateLimit({ip:who.email}, true, "write:secure", !!isAdmin)).ok) return res.status(429).json({error:"Please wait before sending another change."});
      if(action === "pilot.status") return res.json({ok:true,data:{invited:!!(isAdmin||ctx.isPilot),admin:isAdmin}});
      requirePilot(ctx);
      // Muted: nothing other players would read. Hellbanned: the same, answered
      // as if it had worked (voice.js, Ames 2026-12-01).
      if ((ctx.mute || ctx.hell) && !require("./voice").quietAction(action)) {
        if (ctx.hell || action === "chat.achievement") return res.json({ ok: true, data: {} });
        throw ewErr(403, require("./voice").mutedMessage(ctx.mute));
      }
      const needAdmin = () => { if (!isAdmin) throw ewErr(403, "Admins only"); };
      let out = null;
      switch (action) {
        // One thing a player did (an edit, a completion, a claim). Returns
        // the counters as the server now holds them, or {counted:false}
        // while the database function is not installed yet.
        case "activity.log": {
          out = await ewRecordActivity(ewServiceKey.value().trim(), sb, ctx, who, token, args.row);
          break;
        }
        // Opening the game brings the streak up to date, in the player's
        // own time zone (supabase-streak-local-days.sql), and before
        // production access the visit is the day (activity.js recordVisit).
        // Nothing is logged: a visit is not an edit and never reaches the
        // leaderboard.
        case "activity.visit": {
          const tz = typeof args.tz === "string" && /^[A-Za-z0-9_+\-\/]{1,64}$/.test(args.tz) ? args.tz : null;
          try {
            out = await recordVisit({
              touch: () => sb("rpc/ew_touch_streak", { method: "POST", body: JSON.stringify({ p_user: me.id, p_tz: tz }) }),
              countDay: () => sb("rpc/ew_count_day", { method: "POST", body: JSON.stringify({ p_user: me.id }) }),
              hasProduction: () => ewHasProduction(token),
            });
          } catch (e) {
            // Until the SQL is run the function is missing: say so plainly.
            if (/PGRST202|ew_touch_streak|404/.test(String(e && e.message))) { out = { counted: false }; break; }
            throw e;
          }
          break;
        }
        case "pilot.task":
        case "pilot.practice": {
          // A claim's soma anchor has its own small function
          // (supabase-claim-anchor.sql), set once by the claim's owner.
          if (action === "pilot.task" && args.operation === "set_anchor") {
            out = await sb("rpc/pilot_task_set_anchor", { method: "POST", body: JSON.stringify({ p_user: me.id, p_args: args.args || {} }) });
            break;
          }
          // Reopening your own completed cell: a small function of its own
          // (supabase-task-reopen.sql).
          if (action === "pilot.task" && args.operation === "reopen") {
            out = await sb("rpc/pilot_task_reopen", { method: "POST", body: JSON.stringify({ p_user: me.id, p_args: args.args || {} }) });
            break;
          }
          // Active time on a claim, about once a minute while the player
          // works on it (supabase-interneuron-quests.sql caps each beat).
          if (action === "pilot.task" && args.operation === "time") {
            const step = args.args && args.args.step === "mine" ? "mine" : "beat";
            out = await sb("rpc/pilot_claim_time", { method: "POST", body: JSON.stringify({ p_user: me.id, p_action: step, p_args: args.args || {} }) });
            break;
          }
          const allowed = action === "pilot.task" ? ["claim","claim_cell","release","complete","heartbeat","save_link"] : ["claim","heartbeat","begin_reset","check_reset","finish_reset"];
          if(!allowed.includes(args.operation)) throw ewErr(400,"Unknown pilot action");
          // A Hunt being built on the Sandbox (hunt_build.js) cannot be claimed, even outside the Cell Library.
          if (action === "pilot.task") {
            const no = await require("./hunt_build").claimGuard(sb, args.operation, args.args || {}, { isAdmin, hasProduction: () => ewHasProduction(token) });
            if (no) throw ewErr(409, no);
          }
          const payload={p_user:me.id,p_action:args.operation,p_args:args.args||{}};
          out=await sb("rpc/"+(action === "pilot.task"?"pilot_task_action":"pilot_practice_action"),{method:"POST",body:JSON.stringify(payload)});
          break;
        }
        // ── admins ──
        // Interneuron quests: add cells to the list, take one off, and the
        // active time report (supabase-interneuron-quests.sql).
        case "quest.admin": {
          needAdmin();
          if (!["add", "remove", "report"].includes(args.operation)) throw ewErr(400, "Unknown quest action");
          out = await sb("rpc/pilot_quest_admin", { method: "POST", body: JSON.stringify({ p_user: me.id, p_action: args.operation, p_args: args.args || {} }) });
          break;
        }
        case "notification.insert": {
          needAdmin();
          const row = { ...ewPick(args.row, EW_NOTIF_FIELDS), created_by: (me && me.id) || null };
          if (!row.title || !row.target_type) throw ewErr(400, "title and target_type required");
          out = (await sb("notifications", { method: "POST", body: JSON.stringify(row) }))[0];
          break;
        }
        case "notification.update": {
          needAdmin();
          out = (await sb(`notifications?id=eq.${Number(args.id)}`, { method: "PATCH", body: JSON.stringify(ewPick(args.fields, EW_NOTIF_FIELDS)) }))[0];
          break;
        }
        case "notification.delete": {
          needAdmin();
          await sb(`notifications?id=eq.${Number(args.id)}`, { method: "DELETE" });
          out = { deleted: Number(args.id) };
          break;
        }
        // Deploy from the Admin Hub (Ames 2026-10-05). The deploy workflow
        // trusts nothing in the row by itself, so the approval is signed
        // here, after the admin's sign-in was checked, with a key only this
        // function and that workflow hold. It names the exact commit of the
        // preview, the same as "good <build ID>" in Slack. Must match
        // hubApprovalSignature in scripts/triage-policy.mjs.
        case "triage.release": {
          needAdmin();
          if (!/^[0-9a-f-]{36}$/i.test(String(args.id))) throw ewErr(400, "bad id");
          const mode = args.mode === "live_test" ? "live_test" : args.mode === "final" ? "final" : null;
          if (!mode) throw ewErr(400, "bad mode");
          const row = (await sb(`feedback_triage?id=eq.${args.id}&select=*`))[0];
          if (!row || row.status !== "approved") throw ewErr(409, "This report is not approved");
          if (!["testing", "failed"].includes(row.impl_state)) throw ewErr(409, "There is no tested preview waiting to go live");
          const log = Array.isArray(row.feedback_log) ? row.feedback_log : [];
          const preview = [...log].reverse().find(e => e.role === "preview");
          if (!preview || !/^[0-9a-f]{40}$/.test(preview.sha || "")) throw ewErr(409, "No preview build to release");
          if (String(args.shortSha || "").toLowerCase() !== preview.sha.slice(0, 12)) throw ewErr(409, "The preview changed. Refresh and test the new one");
          const key = slackBotToken.value().trim();
          const ts = (Date.now() / 1000).toFixed(6), by = who.email;
          const hmac = text => crypto.createHmac("sha256", key).update(text).digest("hex");
          const approval = { role: "release_approval", via: "admin_hub", sha: preview.sha, mode, ts, by,
            sig: hmac([row.id, preview.sha, mode, ts, by].join("|")), keycheck: hmac("eyewire-hub-key-check").slice(0, 8) };
          out = (await sb(`feedback_triage?id=eq.${row.id}`, { method: "PATCH", body: JSON.stringify({
            feedback_log: [...log, approval], impl_state: mode === "final" ? "deploy_queued" : "live_test_queued",
            tested_by: me?.display_name || by, tested_at: new Date().toISOString() }) }))[0];
          await wakeWorkflow("slack-triage-bridge.yml", "admin hub release");
          break;
        }
        // A note on a card, with no decision (Celia #178): every rule is in
        // triage-notes.js. The bridge is not woken: nothing for it to do.
        case "triage.note": {
          needAdmin();
          if (!me) throw ewErr(403, "no EyeWire II profile");
          const { addNote } = require("./triage-notes");
          const { restDb: todoDb } = require("./todos");
          const token = slackBotToken.value().trim();
          try {
            out = await addNote(args, {
              db: {
                row: async id => (await sb(`feedback_triage?id=eq.${id}&select=id,source_excerpt,slack_ts,slack_channel,admin_notes&limit=1`))[0] || null,
                saveNotes: (id, notes) => sb(`feedback_triage?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ admin_notes: notes }) }),
                people: () => todoDb(sb).people(),
              },
              me, byName: me.display_name || me.username || who.email, channel: REVIEW_CHANNEL_ID, site: EW_LIVE_SITE,
              bell: rows => sb("notifications", { method: "POST", body: JSON.stringify(rows) }).catch(e => console.warn("[note] bell failed:", e.message)),
              slack: async (channel, thread, text) => {
                const r = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false, ...(thread ? { thread_ts: thread } : {}) }).catch(e => ({ ok: false, error: e.message }));
                if (!r.ok) console.warn("[note] slack failed:", r.error);
              },
            });
          } catch (e) {
            // Until supabase-triage-notes.sql is run the column is missing.
            if (!e.status && /supabase 400/.test(String(e && e.message))) throw ewErr(409, "Notes need their column: run supabase-triage-notes.sql in the Supabase SQL editor.");
            throw e;
          }
          break;
        }
        case "triage.update": {
          needAdmin();
          if (!/^[0-9a-f-]{36}$/i.test(String(args.id))) throw ewErr(400, "bad id");
          const fields = ewPick(args.fields, EW_TRIAGE_FIELDS);
          if ("todo_rank" in fields) ewTodoRank(fields.todo_rank);
          if ("todo_size" in fields) ewTodoSize(fields.todo_size);
          // Another admin's reply to a player: a copy to Ames (functions/reply-watch.js).
          const watch = require("./reply-watch");
          let replyBefore = null;
          if ("feedback_log" in fields && !watch.isOwnerEmail(who && who.email)) {
            try { replyBefore = (await sb(`feedback_triage?id=eq.${args.id}&select=feedback_log,source_excerpt`))[0] || null; }
            catch (e) { console.warn("[reply-watch] before", e.message); }
          }
          out = (await sb(`feedback_triage?id=eq.${args.id}`, { method: "PATCH", body: JSON.stringify(fields) }))[0];
          if (replyBefore) {
            try {
              const fresh = watch.newReplies(replyBefore.feedback_log, fields.feedback_log);
              if (fresh.length) {
                const owners = await sb("users?select=id&middleauth_email=in.(" + encodeURIComponent(watch.OWNER_EMAILS.map((e) => `"${e}"`).join(",")) + ")");
                const link = `${EW_LIVE_SITE}/?triage=board&report=${args.id}`;
                const rows = [];
                for (const e of fresh) for (const o of owners) {
                  rows.push({ ...watch.copyNote({ by: e.by || (me && (me.display_name || me.username)), text: e.text, about: replyBefore.source_excerpt, link, imageUrl: e.image_url }),
                    target_type: "user", target_id: o.id, send_at: new Date().toISOString(), created_by: (me && me.id) || null });
                }
                if (rows.length) await sb("notifications", { method: "POST", body: JSON.stringify(rows) });
              }
            } catch (e) { console.warn("[reply-watch] copy", e.message); }
          }
          // Moving or sizing a To do card changes nothing the bridge mirrors.
          const onlyTodo = Object.keys(fields).every(k => k === "todo_rank" || k === "todo_size");
          // An Admin Hub decision: the bridge mirrors it to Slack and starts
          // any build now instead of on its next timer.
          if (!onlyTodo) await wakeWorkflow("slack-triage-bridge.yml", "admin hub");
          break;
        }
        // ── any signed in user, fixed shapes only ──
        case "notification.self": {
          if (!me) throw ewErr(403, "no EyeWire II profile");
          const title = String(args.title || "");
          const okTitle = EW_SELF_TITLES.includes(title) || (title.startsWith("🏆 New Achievement: ") && title.length <= 120);
          // "🔥 14-Day Streak!": only the real milestones, and only when the
          // caller's saved streak has reached it (Ames 2026-10-05).
          // The schedule is src/util/streak_milestones.ts (Ames 2026-10-06): 2, 3,
          // 5, 7, 14, 21, 28, 30, every 10 to 100, then every 25, and each year.
          const streakDays = title.match(/^🔥 (\d{1,5})-Day Streak!$/);
          const streakHit = streakDays && ewIsStreakMilestone(Number(streakDays[1])) ? streakDays : null;
          if (streakHit) {
            const saved = await sb(`users?id=eq.${me.id}&select=current_streak&limit=1`);
            if ((saved[0]?.current_streak || 0) < Number(streakHit[1])) throw ewErr(400, "not yet");
          }
          // "📅 Day 30 at EyeWire II": only the Days ladder's own steps
          // (src/util/day_milestones.ts), and only once the caller's saved
          // total has reached it (Ames 2026-10-06).
          const dayHit = title.match(/^📅 Day ([1-9]\d{0,4}) at EyeWire II$/);
          if (dayHit) {
            const n = Number(dayHit[1]);
            const step = n <= 100 ? [2,3,5,7,14,21,28,30,40,50,60,70,80,90,100].includes(n) : (n % 25 === 0 || n % 365 === 0);
            if (!step) throw ewErr(400, "not a milestone");
            const saved = await sb(`users?id=eq.${me.id}&select=total_days&limit=1`);
            if ((saved[0]?.total_days || 0) < n) throw ewErr(400, "not yet");
          }
          if (!okTitle && !streakHit && !dayHit) throw ewErr(400, "not an allowed self notification");
          if (title.startsWith("💙") && (me.total_edits || 0) < 3) throw ewErr(400, "not yet");
          const since = new Date(Date.now() - 6 * 864e5).toISOString();
          const dup = await sb(`notifications?target_type=eq.user&target_id=eq.${me.id}&title=eq.${encodeURIComponent(title)}&created_at=gte.${since}&select=id`);
          if (dup.length) { out = dup[0]; break; }
          const row = { title, body: String(args.body || "").slice(0, 500), image_url: args.image_url || null, thumbnail_url: args.thumbnail_url || null,
            target_type: "user", target_id: me.id, send_at: new Date().toISOString(), created_by: me.id };
          out = (await sb("notifications", { method: "POST", body: JSON.stringify(row) }))[0];
          break;
        }
        // "Nseraf earned Altimeter" in chat (Ames 2026-10-08). The browser says
        // which achievement; the server checks the player's own counters have
        // reached it and writes the line itself, once per achievement.
        // Pin a chat message for everyone, or take the pin down (admins).
        // The row is written here so its rank can not be forged: see chat-pin.js.
        case "chat.pin":
        case "chat.unpin": {
          needAdmin();
          if (!me) throw ewErr(403, "no EyeWire II profile");
          const { pinRow, unpinRow } = require("./chat-pin");
          let line;
          if (action === "chat.pin") {
            const id = String(args.id ?? "");
            if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw ewErr(400, "Unknown message.");
            const found = (await sb(`chat_messages?id=eq.${encodeURIComponent(id)}&select=id,name,text,rank&limit=1`))[0];
            if (!found || found.rank === "pin") throw ewErr(400, "Unknown message.");
            line = pinRow(found);
          } else line = unpinRow();
          await sb("chat_messages", { method: "POST", body: JSON.stringify({
            user_id: me.id, name: me.username || me.display_name || "Player", rank: "pin", text: line.text, dataset: line.dataset }) });
          out = { pinned: action === "chat.pin" };
          break;
        }
        case "chat.achievement": {
          if (!me) throw ewErr(403, "no EyeWire II profile");
          // Whose line it is: the caller's own, or, for a special award an
          // admin has just given, the player it was given to.
          let who_ = me;
          let line;
          if (String(args.track) === "special") {
            const badgeId = Number(args.badgeId);
            if (!Number.isInteger(badgeId) || badgeId <= 0) throw ewErr(400, "Unknown award.");
            const target = typeof args.userId === "string" && args.userId !== me.id ? args.userId : null;
            if (target) {
              needAdmin();
              if (!/^[0-9a-f-]{36}$/i.test(target)) throw ewErr(400, "bad target");
              who_ = (await sb(`users?id=eq.${target}&select=id,username,display_name&limit=1`))[0];
              if (!who_) throw ewErr(400, "bad target");
            }
            // The award must really exist for that player.
            const held = await sb(`special_badge_awards?badge_id=eq.${badgeId}&user_id=eq.${who_.id}&select=badge_id&limit=1`);
            if (!held.length) throw ewErr(400, "Not earned yet.");
            const badge = (await sb(`special_badges?id=eq.${badgeId}&select=id,name&limit=1`))[0];
            line = specialAwardRow(badge);
          } else {
            const totals = (await sb(`users?id=eq.${me.id}&select=total_edits,cells_completed,total_days&limit=1`))[0] || {};
            line = achievementRow(String(args.track || ""), args.badgeId, totals);
          }
          if (line.quiet) { out = { announced: false }; break; }
          const dup = await sb(`chat_messages?user_id=eq.${who_.id}&dataset=eq.${encodeURIComponent(line.dataset)}&select=id&limit=1`);
          if (dup.length) { out = { announced: false, already: true }; break; }
          await sb("chat_messages", { method: "POST", body: JSON.stringify({
            user_id: who_.id, name: who_.username || who_.display_name || "Player", rank: "achievement", text: line.text, dataset: line.dataset }) });
          out = { announced: true };
          break;
        }
        case "notification.helpReply": {
          if (!me) throw ewErr(403, "no EyeWire II profile");
          const target = String(args.targetUserId || "");
          if (!/^[0-9a-f-]{36}$/i.test(target) || target === me.id) throw ewErr(400, "bad target");
          // Only to someone who has asked for help.
          const asked = await sb(`help_requests?user_id=eq.${target}&select=id&limit=1`);
          if (!asked.length) throw ewErr(400, "that user has no help request");
          const row = { title: "💬 Response to your help request",
            body: `${(me.display_name || "Someone")} responded${args.segId ? ` on ${String(args.segId).slice(0, 40)}` : ""}: ${String(args.note || "").slice(0, 160)}`,
            target_type: "user", target_id: target, send_at: new Date().toISOString(), created_by: me.id };
          out = (await sb("notifications", { method: "POST", body: JSON.stringify(row) }))[0];
          // A day later, if the request is still open: was it answered? With
          // a link that marks it solved (help-reminder.js, Ames 2026-10-21).
          if (args.requestId) {
            const { scheduleReminder } = require("./help-reminder");
            try { await scheduleReminder({ sb, me, target, requestId: args.requestId }); }
            catch (e) { console.warn("[helpReply] reminder not scheduled:", e && e.message); }
          }
          break;
        }
        case "help.dropReminder": {
          // A request was marked solved: its reminder, if still waiting, goes.
          if (!me) throw ewErr(403, "no EyeWire II profile");
          const { dropReminder } = require("./help-reminder");
          out = await dropReminder({ sb, requestId: args.requestId });
          break;
        }
        case "notification.claimChatPost": {
          needAdmin();
          // Exactly one client may post a due announcement to chat: claim it
          // only while chat_posted_at is still empty and it is due.
          const now = new Date().toISOString();
          const rows = await sb(`notifications?id=eq.${Number(args.id)}&chat_posted_at=is.null&post_to_chat=eq.true&send_at=lte.${now}&or=(expires_at.is.null,expires_at.gt.${now})`,
            { method: "PATCH", body: JSON.stringify({ chat_posted_at: now }) });
          out = { claimed: rows.length > 0 };
          break;
        }
        default:
          // Saves waiting for CAVE (supabase-cave-outbox.sql): every rule is
          // in cave-outbox.js. The server keeps the list; the player's own
          // browser sends each save to CAVE.
          if (typeof action === "string" && action.startsWith("outbox.")) {
            if (!me) throw ewErr(403, "no EyeWire II profile");
            const { outboxAction, restDb } = require("./cave-outbox");
            try {
              out = await outboxAction(action, args, { db: restDb(sb), me, isAdmin });
            } catch (e) {
              // Until the SQL is run the table is missing: say so plainly.
              if (!e.status && /supabase (404|400)/.test(String(e && e.message))) { out = { installed: false }; break; }
              throw e;
            }
            break;
          }
          // Lost Fragments answers (lost-fragments.js, supabase-lost-fragments.sql):
          // the table, the fragment's merges, cuts and volume read with the
          // player's own CAVE sign in, and the researchers' sheet.
          // Nicknames (nicknames.js, supabase-nicknames.sql): a player's own
          // name for a cell, seen only by them, following it through edits.
          if (typeof action === "string" && action.startsWith("nicknames.")) {
            const { nicknamesAction } = require("./nicknames");
            out = await nicknamesAction(action, args, { sb, me });
            break;
          }
          if (typeof action === "string" && action.startsWith("fragments.")) {
            const { fragmentsAction } = require("./lost-fragments");
            out = await fragmentsAction(action, args, { sb, me, isAdmin, caveToken: token, caveId: who.caveId });
            break;
          }
          // The admins' To do board (supabase-admin-todos.sql, Ames
          // 2026-10-19): every rule is in todos.js. A tag reaches the person
          // twice: the bell in Pyr, and a Slack message that pings them.
          if (typeof action === "string" && action.startsWith("todo.")) {
            needAdmin();
            const { todoAction, restDb, makeTagger, makeFollowBell } = require("./todos");
            if (!me) throw ewErr(403, "no EyeWire II profile");
            const byName = me.display_name || me.username || who.email;
            const site = EW_ORIGINS.some(o => o.test(String(req.headers.origin || ""))) && !/localhost/.test(String(req.headers.origin))
              ? String(req.headers.origin) : EW_LIVE_SITE;
            const tag = makeTagger({ sb, slackPost, slackToken: slackBotToken.value().trim(), channel: REVIEW_CHANNEL_ID, site, byName, meId: me.id });
            try {
              out = await todoAction(action, args, { db: restDb(sb), me, byName, tag,
                isOwner: ["amylr@princeton.edu", "amyleerobinson@gmail.com"].includes(String(who.email || "").trim().toLowerCase()),
                follows: todoFollowStore, helpers: todoHelperStore, seen: todoSeenStore, bell: makeFollowBell({ sb, site, byName, meId: me.id }) });
            } catch (e) {
              // Until the SQL is run the table is missing: say so plainly.
              if (!e.status && /supabase (404|400)/.test(String(e && e.message))) { out = { installed: false }; break; }
              throw e;
            }
            if (args.fields && args.fields.triage_id) await wakeWorkflow("slack-triage-bridge.yml", "to do board");
            break;
          }
          // Saved teams (supabase-teams.sql): every rule is in teams.js.
          if (typeof action === "string" && action.startsWith("team.")) {
            if (!me) throw ewErr(403, "no EyeWire II profile");
            const { teamAction, restDb } = require("./teams");
            const key = ewServiceKey.value().trim();
            try {
              out = await teamAction(action, args, { db: restDb(sb), me,
                credit: (userId, row) => recordActivity({ rpc: ewRpc(key), who, me: { id: userId }, token, value: row,
                  insertLegacy: r => sb("edit_log", { method: "POST", body: JSON.stringify(r) }) }) });
            } catch (e) {
              // Until the SQL is run the tables are missing: say so plainly.
              if (!e.status && /supabase (404|400)/.test(String(e && e.message))) { out = { installed: false }; break; }
              throw e;
            }
            break;
          }
          throw ewErr(400, `unknown action ${action}`);
      }
      res.json({ ok: true, data: out });
    } catch (e) {
      console.warn("[ewSecureWrite]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "The operation could not be completed." });
    }
  }
);


// ── The proofreading test (Ames 2026-10-10): a function of its own ────────
// Open to every signed in player with a profile: passing it is how a player
// joins the pilot, so there is no pilot gate here. Rules in
// proofreading-test.js; client in src/proofreading-test.ts, which sends the
// test.* actions here through secure_write.ts.
//
// Why not inside ewSecureWrite: several checkouts on Ames's machine deploy
// that function, and each deploy replaces it with that checkout's code. On
// 2026-10-11 the test's code was deployed twice and overwritten within two
// minutes both times. This function is deployed only from the branch that
// has it, and it alone binds the CAVE token:
//   firebase deploy --only functions:ewProofreadingTest --project eyewire-ii-e4d52
const EW_TEST_CODE_VERSION = "2026-10-29-proofreading-test-10";
exports.ewProofreadingTest = onRequest(
  // 120 s: scoring reads the graph and undoes the player's edits.
  { region: "us-central1", secrets: [ewServiceKey, ewCaveToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 5, timeoutSeconds: 120 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 64000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    // Health: the database is reachable, and which code is live.
    if (action === "health") {
      try { await ewSb(ewServiceKey.value().trim())("admins?select=id&limit=1"); res.json({ ok: true, db: true, code: EW_TEST_CODE_VERSION }); }
      catch (e) { res.status(500).json({ ok: false, db: false, code: EW_TEST_CODE_VERSION }); }
      return;
    }
    if (typeof action !== "string" || !action.startsWith("test.")) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to EyeWire II again, then retry." }); return; }
    const sb = ewSb(ewServiceKey.value().trim());
    try {
      const { me, isAdmin: limitAdmin } = await pilotContext(sb, who);
      // After we know who it is: admins get the bigger allowance (2026-10-24).
      if (!(await rateLimit({ ip: who.email }, true, "write:secure", !!limitAdmin)).ok) return res.status(429).json({ error: "Please wait before sending another change." });
      const { handle: testHandle } = require("./proofreading-test");
      const data = await testHandle({ action, args, who, me, io: {
        fetch, caveToken: ewCaveToken.value().trim(), sb,
        rpc: (a, p) => sb("rpc/pilot_test_action", { method: "POST", body: JSON.stringify({ p_user: me && me.id, p_action: a, p_args: p || {} }) }),
        // ewSecureWrite keeps its own production access cache in its own
        // process: a fresh pass shows in chat colour within ten minutes.
        onGranted: () => {},
        // A notification to every admin but the player themself.
        notifyAdmins: async ({ title, body }) => {
          const emails = (await sb("admins?select=email")).map(a => String(a.email || "").toLowerCase()).filter(e => e && e !== who.email);
          if (!emails.length) return;
          const list = emails.map(e => '"' + e.replace(/["\\]/g, "") + '"').join(",");
          const people = await sb("users?select=id&middleauth_email=in.(" + encodeURIComponent(list) + ")");
          const rows = people.map(p => ({ title: String(title).slice(0, 120), body: String(body).slice(0, 500), target_type: "user", target_id: p.id, send_at: new Date().toISOString(), created_by: me.id }));
          if (rows.length) await sb("notifications", { method: "POST", body: JSON.stringify(rows) });
        },
      } });
      res.json({ ok: true, data });
    } catch (e) {
      console.warn("[ewProofreadingTest]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "The operation could not be completed." });
    }
  }
);

// ── Cell match on Sandbox cells (Ames 2026-11-12): a function of its own ──
// How close a player's Sandbox Cell Library cell is to its true cell in
// pinky_training, after each edit. Rules in sandbox-match.js; schema in
// supabase-sandbox-match.sql; client in src/sandbox_match.ts. Its own function
// because it binds the CAVE token and keeps answer keys (not ewSecureWrite,
// which other checkouts redeploy):
//   firebase deploy --only functions:ewSandboxMatch --project eyewire-ii-e4d52
const EW_MATCH_CODE_VERSION = "2026-11-30-sandbox-match-21-example-grade";
exports.ewSandboxMatch = onRequest(
  // A cell's supervoxels are ~6 MB; a few at a time per instance. 120 s: the
  // first check of a cell builds its key (up to ~20 s on the largest cells).
  { region: "us-central1", secrets: [ewServiceKey, ewCaveToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 5, concurrency: 4, memory: "1GiB", timeoutSeconds: 120 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 4000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    if (action === "health") { res.json({ ok: true, code: EW_MATCH_CODE_VERSION }); return; }
    if (typeof action !== "string" || !action.startsWith("match.")) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
    const sb = ewSb(ewServiceKey.value().trim());
    try {
      const { me, isAdmin } = await pilotContext(sb, who);
      // Per person only (a "write:" prefix), never the shared global counter.
      if (!(await rateLimit({ ip: who.email }, true, "write:match", !!isAdmin)).ok) return res.status(429).json({ error: "Please wait a moment." });
      const { handle } = require("./sandbox-match");
      const data = await handle({ action, args, me, isAdmin, io: { fetch, caveToken: ewCaveToken.value().trim(), sb } });
      res.json({ ok: true, data });
    } catch (e) {
      console.warn("[ewSandboxMatch]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "The check could not be completed." });
    }
  }
);

// ── Report replies (Ames 2026-10-13): a function of its own ──────────────
// An approver asks a report's submitter for a reply (reply.ask, admins) and
// the submitter answers once in the notification (reply.send). Rules in
// report-reply.js; client in src/secure_write.ts. No pilot gate: what counts
// is being the submitter of that report. Kept out of ewSecureWrite for the
// reason above: a deploy of that function from an older checkout would
// silently remove it.
//   firebase deploy --only functions:ewReportReply --project eyewire-ii-e4d52
const EW_REPLY_CODE_VERSION = "2026-10-13-report-reply-3-parts";
exports.ewReportReply = onRequest(
  { region: "us-central1", secrets: [ewServiceKey, githubDispatchToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 10 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 64000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    // Health: the database is reachable, the columns exist, and which code is live.
    if (action === "health") {
      const probe = ewSb(ewServiceKey.value().trim());
      try { await probe("admins?select=id&limit=1"); }
      catch (e) { res.status(500).json({ ok: false, db: false, code: EW_REPLY_CODE_VERSION }); return; }
      let columns = true;
      try { await probe("notifications?select=reply_triage_id,reply_text,replied_at&limit=1"); } catch (e) { columns = false; }
      // supabase-report-reply-parts.sql: screenshot, view and console on a reply.
      let parts = true;
      try { await probe("notifications?select=reply_screenshot_url,reply_view_url,reply_dataset,reply_build&limit=1"); await probe("report_reply_console?select=notification_id&limit=1"); } catch (e) { parts = false; }
      res.json({ ok: true, db: true, columns, parts, code: EW_REPLY_CODE_VERSION });
      return;
    }
    if (typeof action !== "string" || !action.startsWith("reply.")) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
    const sb = ewSb(ewServiceKey.value().trim());
    try {
      const { me, isAdmin } = await pilotContext(sb, who);
      // After we know who it is: admins get the bigger allowance (Ames hit it sending a reply, 2026-10-24).
      if (!(await rateLimit({ ip: who.email }, true, "write:secure", !!isAdmin)).ok) return res.status(429).json({ error: "Please wait a moment, then send it again." });
      const data = await require("./report-reply").handle(action, args, { sb, me, isAdmin,
        wake: () => wakeWorkflow("slack-triage-bridge.yml", "report reply") });
      res.json({ ok: true, data });
    } catch (e) {
      console.warn("[ewReportReply]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "That could not be sent. Please try again." });
    }
  }
);

// ── Retina access requests (Ames 2026-10-16): a function of its own ──────
// The EyeWire II Dataset Access form in the game: 7 cut and 3 merge
// examples, reviewed by Celia and Marissa in the Admin Hub. Rules in
// access-request.js; client in src/access_request.ts. No pilot gate: asking
// is how a player joins. Kept out of ewSecureWrite for the reason above.
//   firebase deploy --only functions:ewAccessRequest --project eyewire-ii-e4d52
const EW_ACCESS_CODE_VERSION = "2026-11-19-retina-view-1";
// Who is told of a new request: a bell to these Pyr usernames, and a post in
// #access_test (or #citsci_feedback until that channel exists) tagging them.
const ACCESS_REVIEWER_USERNAMES = ["amy", "celiad", "m_sorek"]; // Ames added herself 2026-10-16
// Marissa stays tagged on access requests (Ames 2026-10-27); Amy no longer (Ames
// 2026-11-04). Celia again (Ames 2026-11-09: "Also @ her on access requests").
const ACCESS_SLACK_MENTIONS = ["U033TSX9A", "U033NHWDE"]; // sorek.m, Celia
const ACCESS_SLACK_CHANNEL_NAME = "access_test";
// Eyewire_2_Edit on stroeh-mouse-retina (memory note ng-extend-production-access).
const ACCESS_CAVE_GROUP = 203;
async function postAccessRequestToSlack(token, { name, email, tries, eyewireUsername }) {
  let channel = null;
  try { channel = await resolveChannelByName(token, "", ACCESS_SLACK_CHANNEL_NAME); } catch (e) { channel = null; }
  if (!channel) channel = REVIEW_CHANNEL_ID;
  const text = [
    `:microscope: *Retina access request*${tries > 1 ? ` (try ${tries})` : ""} from *${name}* (${email})${eyewireUsername ? `, EyeWire username ${eyewireUsername}` : ""}`,
    "7 cut and 3 merge examples are waiting in the Admin Hub, Access requests.",
    ACCESS_SLACK_MENTIONS.map((id) => `<@${id}>`).join(" "),
  ].join("\n");
  let r = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false });
  if (!r.ok && r.error === "not_in_channel") {
    await slackPost(token, "conversations.join", { channel });
    r = await slackPost(token, "chat.postMessage", { channel, text, unfurl_links: false });
  }
  if (!r.ok) throw new Error(r.error || "slack post failed");
}
// Every admin's user id, for a bell to all of them.
async function adminUserIds(sb) {
  const emails = (await sb("admins?select=email")).map((r) => String(r.email || "").replace(/[",()]/g, "")).filter(Boolean);
  if (!emails.length) return [];
  const people = await sb("users?select=id&middleauth_email=in.(" + encodeURIComponent(emails.map((e) => `"${e}"`).join(",")) + ")");
  return people.map((p) => p.id);
}
// The connectome.quest Access page asks for beta access here too, with no
// Pyr sign in (Ames 2026-10-26), so this one function takes that address.
const ACCESS_ORIGINS = [...EW_ORIGINS, /^https:\/\/(www\.)?connectome\.quest$/];
// A beta request goes on the triage board now (Ames 2026-10-26: "fix the
// slack triage robot"): the bridge only runs when woken, or on its timer,
// which GitHub starts late (gaps of two hours seen 2026-10-26).
const wakeBetaBoard = () => wakeWorkflow("slack-triage-bridge.yml", "beta request");
// Beta requests sorted in the Admin Hub: listed or removed, by email
// (access-request.js, access.betaMark). Firestore, so no new table.
// Who agreed to the Eyewire II Principles, and when (access-request.js,
// access.principlesAgree, Ames 2026-10-27). One document per account.
const principlesStore = {
  get: async (key) => {
    const d = await db.collection("principles_agreements").doc(crypto.createHash("sha256").update(key).digest("hex")).get();
    return d.exists ? d.data() : null;
  },
  set: async (key, v) => {
    await db.collection("principles_agreements").doc(crypto.createHash("sha256").update(key).digest("hex")).set({ key, ...v });
  },
};
// Who follows each To do card (todos.js todo.follow, Ames 2026-11-02): one
// Firestore document per card, so the cards table needs no new column.
const todoFollowStore = {
  all: async () => {
    const snap = await db.collection("todo_followers").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && Array.isArray(v.ids)) out[d.id] = v.ids; });
    return out;
  },
  get: async (cardId) => { const d = await db.collection("todo_followers").doc(String(cardId)).get(); return d.exists && Array.isArray(d.data().ids) ? d.data().ids : []; },
  set: async (cardId, ids) => { await db.collection("todo_followers").doc(String(cardId)).set({ ids, at: new Date().toISOString() }); },
};
// A To do card's collaborators (todos.js todo.helpers, Ames 2026-11-05), the same way.
const todoHelperStore = {
  all: async () => {
    const snap = await db.collection("todo_helpers").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && Array.isArray(v.ids) && v.ids.length) out[d.id] = v.ids; });
    return out;
  },
  get: async (cardId) => { const d = await db.collection("todo_helpers").doc(String(cardId)).get(); return d.exists && Array.isArray(d.data().ids) ? d.data().ids : []; },
  set: async (cardId, ids) => { await db.collection("todo_helpers").doc(String(cardId)).set({ ids, at: new Date().toISOString() }); },
};
// When each admin last opened each To do card (todos.js todo.seen), one
// document per person, so a tag clears from My Tasks once its card is opened.
const todoSeenStore = {
  get: async (meId) => { const d = await db.collection("todo_seen").doc(String(meId)).get(); return d.exists && d.data().cards ? d.data().cards : {}; },
  mark: async (meId, cardId, at) => { await db.collection("todo_seen").doc(String(meId)).set({ cards: { [String(cardId)]: at } }, { merge: true }); },
};
// Who has had the "You're in" email (access-request.js welcomeEmail), so a
// second Let in never sends it twice. One document per address.
const welcomeSentStore = {
  get: async (email) => {
    const d = await db.collection("beta_welcome_emails").doc(crypto.createHash("sha256").update(email).digest("hex")).get();
    return d.exists ? d.data() : null;
  },
  set: async (email, v) => {
    await db.collection("beta_welcome_emails").doc(crypto.createHash("sha256").update(email).digest("hex")).set({ email, ...v });
  },
};
// Who was sent "You're on the list" (access-request.js waitlistEmail), from
// the Access page. One document per address.
const waitlistSentStore = {
  get: async (email) => {
    const d = await db.collection("beta_waitlist_emails").doc(crypto.createHash("sha256").update(email).digest("hex")).get();
    return d.exists ? d.data() : null;
  },
  set: async (email, v) => {
    await db.collection("beta_waitlist_emails").doc(crypto.createHash("sha256").update(email).digest("hex")).set({ email, ...v });
  },
  all: async () => {
    const snap = await db.collection("beta_waitlist_emails").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && v.email) out[v.email] = { at: v.at, by: v.by || "", n: v.n || null }; });
    return out;
  },
};
// Who was asked for their EyeWire name (access-request.js askEmail), from the
// Access page. One document per address.
const askSentStore = {
  get: async (email) => {
    const d = await db.collection("beta_ask_emails").doc(crypto.createHash("sha256").update(email).digest("hex")).get();
    return d.exists ? d.data() : null;
  },
  set: async (email, v) => {
    await db.collection("beta_ask_emails").doc(crypto.createHash("sha256").update(email).digest("hex")).set({ email, ...v });
  },
  all: async () => {
    const snap = await db.collection("beta_ask_emails").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && v.email) out[v.email] = { at: v.at, by: v.by || "" }; });
    return out;
  },
};
const betaMarkStore = {
  all: async () => {
    const snap = await db.collection("beta_request_marks").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && v.email) out[v.email] = { mark: v.mark, at: v.at, by: v.by || "" }; });
    return out;
  },
  set: async (email, v) => {
    const ref = db.collection("beta_request_marks").doc(crypto.createHash("sha256").update(email).digest("hex"));
    if (!v) await ref.delete(); else await ref.set({ email, ...v });
  },
};
// The team's notes on a person, for the Access page (access-request.js,
// access.notes, Celia 2026-11-09). One document per note.
const accessNoteStore = {
  all: async () => {
    const snap = await db.collection("access_request_notes").orderBy("at").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && v.key) (out[v.key] = out[v.key] || []).push({ id: d.id, text: v.text, by: v.by || "", at: v.at }); });
    return out;
  },
  add: async (key, v) => { await db.collection("access_request_notes").add({ key, ...v }); },
  remove: async (key, id) => {
    const ref = db.collection("access_request_notes").doc(id);
    const d = await ref.get();
    if (d.exists && d.data().key === key) await ref.delete();
  },
};
// Dataset access requests, Granted or Not now (access-request.js,
// access.datasetDecide, Ames 2026-10-28). A mark per request id, in Firestore.
const datasetMarkStore = {
  all: async () => {
    const snap = await db.collection("dataset_request_marks").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && v.id) out[v.id] = { mark: v.mark, at: v.at, by: v.by || "" }; });
    return out;
  },
  set: async (id, v) => {
    const ref = db.collection("dataset_request_marks").doc(String(id));
    if (!v) await ref.delete(); else await ref.set({ id, ...v });
  },
};
async function visitorBetaRequest(req, res, args) {
  if (Buffer.byteLength(JSON.stringify(req.body || {})) > 4000) return res.status(413).json({ error: "That is too long. Please shorten your note." });
  if (!(await rateLimit(req, false, "visitor:beta")).ok) return res.status(429).json({ error: "Please wait a little while, then try again." });
  const sb = ewSb(ewServiceKey.value().trim());
  try {
    const data = await require("./access-request").visitorBeta(args, { sb, wake: wakeBetaBoard,
      postIssue: (p) => postIssueToSlack(slackBotToken.value(), p),
      notifyAdmins: async ({ title, body }) => {
        const rows = (await adminUserIds(sb)).map((id) => ({ title: String(title).slice(0, 120), body: String(body).slice(0, 1500),
          target_type: "user", target_id: id, send_at: new Date().toISOString(), created_by: null }));
        if (rows.length) await sb("notifications", { method: "POST", body: JSON.stringify(rows) });
      },
    });
    res.json({ ok: true, data });
  } catch (e) {
    if (e.status) { res.status(e.status).json({ error: e.message }); return; }
    console.warn("[visitorBeta]", e.message);
    res.status(500).json({ error: "That did not go through. Please try again." });
  }
}
exports.ewAccessRequest = onRequest(
  // EW_CAVE_TOKEN (Ames's, a CAVE superadmin): Grant edit access adds the
  // player to Eyewire_2_Edit, group 203 (Ames 2026-10-16).
  { region: "us-central1", secrets: [ewServiceKey, slackBotToken, ewCaveToken, githubDispatchToken, resendKey], cors: ACCESS_ORIGINS, invoker: "public", maxInstances: 10 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 64000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    // A visitor to connectome.quest, not signed in to Pyr.
    if (action === "access.visitorBeta") return visitorBetaRequest(req, res, args);
    if (action === "health") {
      const probe = ewSb(ewServiceKey.value().trim());
      try { await probe("admins?select=id&limit=1"); }
      catch (e) { res.status(500).json({ ok: false, db: false, code: EW_ACCESS_CODE_VERSION }); return; }
      let tables = true;
      try { await probe("access_requests?select=id&limit=1"); await probe("access_request_items?select=id&limit=1"); } catch (e) { tables = false; }
      res.json({ ok: true, db: true, tables, code: EW_ACCESS_CODE_VERSION });
      return;
    }
    if (typeof action !== "string" || !action.startsWith("access.")) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
    const sb = ewSb(ewServiceKey.value().trim());
    try {
      const { me, isAdmin, isPilot } = await pilotContext(sb, who);
      if (!(await rateLimit({ ip: who.email }, true, "write:secure", !!isAdmin)).ok) return res.status(429).json({ error: "Please wait a moment, then try again." });
      const note = (userIds, title, body, image) => {
        const rows = userIds.map((id) => ({ title: String(title).slice(0, 120), body: String(body).slice(0, 1500), target_type: "user",
          ...(image ? { image_url: image, thumbnail_url: image } : {}),
          target_id: id, send_at: new Date().toISOString(), created_by: (me && me.id) || null }));
        return rows.length ? sb("notifications", { method: "POST", body: JSON.stringify(rows) }) : null;
      };
      const data = await require("./access-request").handle(action, args, { sb, me, who, isAdmin, isPilot,
        wake: wakeBetaBoard, marks: betaMarkStore, notes: accessNoteStore, principles: principlesStore, datasetMarks: datasetMarkStore,
        welcomeSent: welcomeSentStore,
        askSent: askSentStore,
        waitlistSent: waitlistSentStore,
        // Over Resend's limit, it waits in email_queue and goes out by itself (email-queue.js).
        sendEmail: (msg) => require("./email-queue").sendOrQueue(msg, emailQueueIo()),
        // Can this player edit the retina? From CAVE, with their own sign in
        // (dataset access tiers, Ames 2026-10-28). null when CAVE can't say.
        canEditRetina: async () => {
          try {
            const r = await fetch("https://global.daf-apis.com/auth/api/v1/user/cache", {
              headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
            if (!r.ok) return null;
            const u = await r.json();
            const perms = [...((u.permissions_v2 || {})["stroeh-mouse-retina"] || []), ...((u.permissions_v2_ignore_tos || {})["stroeh-mouse-retina"] || [])];
            return perms.includes("edit");
          } catch (e) { return null; }
        },
        // What this player may do on Retina, from CAVE with their own sign
        // in: a list such as ["view"], or null when CAVE can't say.
        retinaAccess: async () => {
          try {
            const r = await fetch("https://global.daf-apis.com/auth/api/v1/user/cache", {
              headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
            if (!r.ok) return null;
            const u = await r.json();
            return [...((u.permissions_v2 || {})["stroeh-mouse-retina"] || []), ...((u.permissions_v2_ignore_tos || {})["stroeh-mouse-retina"] || [])];
          } catch (e) { return null; }
        },
        // Beta access requests post like any report (Ames 2026-10-24).
        postIssue: (p) => postIssueToSlack(slackBotToken.value(), p),
        notifyReviewers: async ({ title, body, image }) => {
          const list = ACCESS_REVIEWER_USERNAMES.map((u) => `"${u}"`).join(",");
          const people = await sb("users?select=id&username=in.(" + encodeURIComponent(list) + ")");
          // A reviewer testing with their own request is told too (Ames 2026-10-16).
          await note(people.map((p) => p.id), title, body, image);
        },
        // Beta access requests reach every admin (Ames 2026-10-24).
        notifyAdmins: async ({ title, body, image }) => note(await adminUserIds(sb), title, body, image),
        notifyPlayer: ({ userId, title, body, image }) => note([userId], title, body, image),
        // Tags in an Access page note (access-request.js tagFromNote).
        people: () => require("./todos").restDb(sb).people(),
        notifyPeople: ({ ids, title, body }) => note(ids, title, body),
        slackPing: async (people, text, by) => {
          const { slackIdOf } = require("./todos");
          const pings = people.map(p => { const s = slackIdOf(p); return s ? `<@${s}>` : `@${p.name}`; }).join(" ");
          const r = await slackPost(slackBotToken.value().trim(), "chat.postMessage", { channel: REVIEW_CHANNEL_ID, text: `💬 ${pings} ${by} ${text}`, unfurl_links: false }).catch(e => ({ ok: false, error: e.message }));
          if (!r.ok) console.warn("[access note] slack failed:", r.error);
        },
        postSlack: (p) => postAccessRequestToSlack(slackBotToken.value(), p),
        // A player's CAVE access, read with the admin token: the datasets they
        // can edit or view, and their groups (Ames 2026-10-29: "we need to see
        // what other permissions users have"). null when CAVE can't say.
        caveAccessOf: async (caveId) => {
          const get = async (path) => {
            const r = await fetch(`https://global.daf-apis.com/auth/api/v1/user/${caveId}/${path}`, {
              headers: { Authorization: `Bearer ${ewCaveToken.value().trim()}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
            return r.ok ? r.json() : null;
          };
          try {
            const [perms, groups] = await Promise.all([get("permissions"), get("group")]);
            if (!perms) return null;
            const merged = {};
            for (const src of [perms.permissions_v2_ignore_tos, perms.permissions_v2]) {
              for (const [ds, list] of Object.entries(src || {})) merged[ds] = [...new Set([...(merged[ds] || []), ...list])];
            }
            const edit = Object.keys(merged).filter(ds => merged[ds].includes("edit")).sort();
            const view = Object.keys(merged).filter(ds => !merged[ds].includes("edit") && merged[ds].includes("view")).sort();
            const names = Array.isArray(groups) ? groups.map(g => String((g && g.name) || g)).filter(Boolean).sort() : [];
            return { edit, view, groups: names };
          } catch (e) { return null; }
        },
        // Add a player to Eyewire_2_Edit, or the group a dataset request
        // names (MEC_Edit). 422 means already a member: as good.
        grantCave: async (caveId, group = ACCESS_CAVE_GROUP) => {
          try {
            const r = await fetch(`https://global.daf-apis.com/auth/api/v1/group/${group}/user`, {
              method: "POST", headers: { Authorization: `Bearer ${ewCaveToken.value().trim()}`, "Content-Type": "application/json" },
              body: JSON.stringify({ user_id: caveId }), redirect: "error", signal: AbortSignal.timeout(15000),
            });
            let error = "";
            if (!r.ok && r.status !== 422) { try { error = String((await r.text()) || "").slice(0, 200); } catch (e) { error = ""; } }
            console.log("[access] CAVE grant", caveId, "group", group, "status", r.status);
            return { ok: r.ok || r.status === 422, status: r.status, already: r.status === 422, error };
          } catch (e) { return { ok: false, error: String(e && e.message).slice(0, 200) }; }
        },
      });
      res.json({ ok: true, data });
    } catch (e) {
      console.warn("[ewAccessRequest]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "That did not go through. Please try again." });
    }
  }
);

// The Hunt (Ames 2026-10-20): timed merger hunts with gold, silver and bronze
// special Achievements. A function of its own, like ewAccessRequest, so a
// deploy of the shared gateway from a checkout without hunts.js can never take
// it away. The answer key lives in hunt_keys, read only here. Every rule is in
// hunts.js (tested in hunts.test.js); this wires the database, the bell and chat.
const EW_HUNT_CODE_VERSION = "2026-10-29-hunt-43-builder";
exports.ewHunt = onRequest(
  { region: "us-central1", secrets: [ewServiceKey], cors: EW_ORIGINS, invoker: "public", maxInstances: 20 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    // An admin's view (the players' starting state) can be a large state.
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 200000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    if (action === "health") {
      const probe = ewSb(ewServiceKey.value().trim());
      try { await probe("admins?select=id&limit=1"); }
      catch (e) { res.status(500).json({ ok: false, db: false, code: EW_HUNT_CODE_VERSION }); return; }
      let tables = true;
      try { await probe("hunts?select=id&limit=1"); await probe("hunt_keys?select=hunt_id&limit=1"); await probe("hunt_submissions?select=id&limit=1"); } catch (e) { tables = false; }
      res.json({ ok: true, db: true, tables, code: EW_HUNT_CODE_VERSION });
      return;
    }
    if (typeof action !== "string" || !(action.startsWith("hunt.") || action.startsWith("build."))) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
    if (!(await rateLimit({ ip: who.email }, true, "write:secure")).ok) return res.status(429).json({ error: "Please wait a moment, then try again." });
    const sb = ewSb(ewServiceKey.value().trim());
    try {
      const { me, isAdmin, mute, hell } = await pilotContext(sb, who);
      // Hunt Builder suggestions are read by other players (Ames 2026-12-01).
      if ((mute || hell) && action.startsWith("build.") && !["build.guard", "build.mine"].includes(action)) throw ewErr(403, mute ? require("./voice").mutedMessage(mute) : "Please wait a moment, then try again.");
      const origin = String(req.headers.origin || "");
      // The award art is served by the game itself (dist/min/hunt/); a test site serves its own copy.
      const site = EW_ORIGINS.some((o) => o.test(origin)) && !/localhost/.test(origin) ? origin : EW_LIVE_SITE;
      // A branch test site (or a local build) is for testing: its Hunts are admins only, so a test
      // never reaches the players' bells or chat (Ames 2026-10-21: "we want to be testing on the test site").
      const liveSite = origin === EW_LIVE_SITE || /^https:\/\/princeton-tracers-dot-brain-wire-dot-seung-lab\.ue\.r\.appspot\.com$/.test(origin);
      const hunts = require("./hunts");
      const notify = async (rows) => {
        const out = rows.map((r) => ({ title: String(r.title).slice(0, 120), body: String(r.body).slice(0, 1500), target_type: "user",
          target_id: r.user_id, send_at: new Date().toISOString(), ...(r.image ? { image_url: r.image, thumbnail_url: r.image } : {}),
          created_by: (me && me.id) || null }));
        if (out.length) await sb("notifications", { method: "POST", body: JSON.stringify(out) });
      };
      // The Hunt Builder (players help build a Hunt on the Sandbox): hunt_build.js, tested in hunt_build.test.js.
      if (action.startsWith("build.")) {
        const build = require("./hunt_build");
        // Production access (CAVE edit on a production dataset, as chat's name colour): who may suggest.
        res.json({ ok: true, data: await build.buildAction(action, args, { db: build.restDb(sb), me, isAdmin, now: new Date(), notify, site, production: () => ewHasProduction(token) }) });
        return;
      }
      const data = await hunts.huntAction(action, args, {
        db: hunts.restDb(sb), me, isAdmin, now: new Date(), site, testSite: !liveSite,
        // Launched (Ames 2026-10-26, "Hunt to live, open to players"): a Hunt reaches every
        // player unless it is set admins only (every Hunt saved from a test site is).
        huntPublic: true,
        notify,
        // Helpers whose suggestions were planted in this Hunt (the maker Achievement at the end).
        makers: async (huntId) => { try { return await require("./hunt_build").makersOf(require("./hunt_build").restDb(sb), huntId); } catch (e) { return []; } },
        // The chat line an award gets anyway (chat.achievement), one per player.
        chatAward: async (userId, badge) => {
          const line = specialAwardRow(badge);
          const who_ = (await sb(`users?id=eq.${encodeURIComponent(userId)}&select=id,username,display_name&limit=1`))[0];
          if (!who_) return;
          const dup = await sb(`chat_messages?user_id=eq.${who_.id}&dataset=eq.${encodeURIComponent(line.dataset)}&select=id&limit=1`);
          if (dup.length) return;
          await sb("chat_messages", { method: "POST", body: JSON.stringify({
            user_id: who_.id, name: who_.username || who_.display_name || "Player", rank: "achievement", text: line.text, dataset: line.dataset }) });
        },
      });
      res.json({ ok: true, data });
    } catch (e) {
      // Until supabase-hunts.sql is run the tables are missing: say so plainly.
      if (!e.status && /supabase (404|400)/.test(String(e && e.message)) && action === "hunt.current") { res.json({ ok: true, data: { now: new Date().toISOString(), hunts: [], installed: false } }); return; }
      if (!e.status && /supabase 404/.test(String(e && e.message)) && action.startsWith("build.")) {
        // Before supabase-hunt-build.sql is run: the guard has nothing to guard, the rest says so.
        if (action === "build.guard") { res.json({ ok: true, data: { cells: [], installed: false } }); return; }
        if (action === "build.mine") { res.json({ ok: true, data: { cells: [], installed: false } }); return; }
        res.status(503).json({ error: "The Hunt Builder is not set up yet: run supabase-hunt-build.sql in Supabase." }); return;
      }
      if (!e.status && /supabase 404/.test(String(e && e.message))) { res.status(503).json({ error: "The Hunt is not set up yet: its tables are not in the database." }); return; }
      console.warn("[ewHunt]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "That did not go through. Please try again." });
    }
  }
);

exports.ewCommunityData = onRequest(
  { region: "us-central1", secrets: [ewServiceKey, githubDispatchToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 20 },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({message:"POST only"});
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 256 * 1024) return res.status(413).json({message:"Request too large"});
    try {
      const input = req.body || {};
      const who = input.token ? await ewVerify(input.token) : null;
      if (input.token && !who) return res.status(401).json({message:"Sign in again."});
      const key = ewServiceKey.value().trim(), sb = ewSb(key);
      const ctx=await pilotContext(sb,who), {me,isAdmin}=ctx;
      const groups = me ? (await sb("user_group_members?user_id=eq."+me.id+"&select=group_id")).map(r=>r.group_id) : [];
      // Keep the Production editors group in step (production-group.js): at
      // most every few hours a player, so nearly every request skips it.
      if (me && input.token) await syncProductionGroup(sb, me, groups, () => ewHasProduction(input.token));
      const context={...ctx,groups,now:new Date().toISOString()};
      // The blog has its own short list of authors (blog_authors), separate from admins and the pilot.
      if (input.table === "blog_posts" && me) context.isBlogAuthor = (await sb("blog_authors?user_id=eq."+me.id+"&select=user_id&limit=1")).length > 0;
      const read=["GET","HEAD"].includes(String(input.method||"GET").toUpperCase());
      // A chat message carries whether its sender has production access.
      if (!read && input.table === "chat_messages" && !isAdmin) context.production = await ewHasProduction(input.token);
      // Own settings are personal, not pilot data: any signed in player may save them.
      // Personal, not pilot data: creating your profile, your own settings, and
      // your own username / name / flag / bio / avatar.
      if(!read && !(input.table==="users" && input.method==="POST") && !["user_settings","user_views","blog_posts","tutorial_step_events"].includes(input.table) && !isPersonalProfileEdit(input)) requirePilot(context);
      const plan=authorizePilotData(input,context)||authorizeData(input,context);
      // One chat message at a time, whoever it is: a list of a hundred was one
      // write against the allowance (Ames 2026-12-01).
      if(plan.table==="chat_messages" && plan.method==="POST" && Array.isArray(plan.body)) {
        if(plan.body.length!==1) throw ewErr(400,"One message at a time.");
        plan.body=plan.body[0];
      }
      // Moderation (voice.js, Ames 2026-12-01). Muted: refused. Hellbanned:
      // their chat goes to a table only they are shown, and anything else other
      // players would read is answered as if it had been saved.
      const voice=require("./voice");
      const hushed=!isAdmin && (context.mute || context.hell) && !voice.quietWrite({table:plan.table,method:plan.method,body:plan.body});
      if(hushed && !context.hell) throw ewErr(403,voice.mutedMessage(context.mute));
      // A class's students read chat until an admin opens posting for them.
      if(plan.table==="chat_messages" && plan.method==="POST" && !isAdmin && await require("./classes").chatOff(sb,me)) throw ewErr(403,"Chat is read only for your class for now.");
      // A new display name or username may not be one another player carries:
      // quest sheet rows are owned by name (name-owner.js; security review 2026-11-13).
      if(plan.table==="users" && plan.method==="PATCH" && me && plan.body) {
        const {nameKey}=require("./sheet-policy"), {nameTaken,NAME_TAKEN}=require("./name-owner");
        const row=Array.isArray(plan.body)?plan.body[0]:plan.body, mine=new Set([me.display_name,me.username].map(nameKey));
        const fresh=["display_name","username"].map(k=>row&&row[k]).filter(v=>typeof v==="string"&&nameKey(v)&&!mine.has(nameKey(v)));
        if(fresh.length && await nameTaken(sb,me.id,fresh)) throw ewErr(409,NAME_TAKEN);
      }
      if(plan.table==="special_badge_awards" && !isAdmin && plan.body) {
        const rows=Array.isArray(plan.body)?plan.body:[plan.body];
        for(const row of rows) {
          const badges=await sb("special_badges?id=eq."+Number(row.badge_id)+"&select=name,slug&limit=1");
          // The Merger Sandbox Achievement (code name merger-sandbox, any display
          // name). The app asks for it only once EVERY merger in its list
          // (SANDBOX_CELLS in src/practice_pools.ts) is cut, so the number
          // needed grows by itself as mergers are added there (Ames 2026-10-10).
          // This is the floor under that: never with fewer than the five the
          // sandbox opened with on the player's own record.
          if(badges.some(b=>b.slug==="merger-sandbox")) {
            const done=await sb("tutorial_completions?user_id=eq."+me.id+"&tutorial=eq.9&practice_made=gt.0&select=item&limit=500");
            if(new Set(done.map(r=>r.item).filter(Boolean)).size<5) throw ewErr(403,"Cut every merger in the Merger Sandbox first.");
            continue;
          }
          // The Cilia Quest tutorial Achievement (code name cilia-tutorial):
          // the player finished tutorial 14 (Ames 2026-11-10).
          if(badges.some(b=>b.slug==="cilia-tutorial")) {
            const done=await sb("tutorial_completions?user_id=eq."+me.id+"&tutorial=eq.14&select=tutorial&limit=1");
            if(!done.length) throw ewErr(403,"Finish the Cilia Quest tutorial first.");
            continue;
          }
          // The Annotations tutorial Achievement (code name annotations-tutorial):
          // the player finished tutorial 15 (Ames 2026-11-10).
          if(badges.some(b=>b.slug==="annotations-tutorial")) {
            const done=await sb("tutorial_completions?user_id=eq."+me.id+"&tutorial=eq.15&select=tutorial&limit=1");
            if(!done.length) throw ewErr(403,"Finish the Annotations tutorial first.");
            continue;
          }
          if(!badges.some(b=>["Citizen Scientist","Advanced Operator","Mini Michelangelo","Safety Scissors","Merge Master","Cut Master"].includes(b.name))) throw ewErr(403,"This award requires an admin.");
        }
      }
      if (plan.method !== "GET" && plan.method !== "HEAD") {
        const quota = await rateLimit({ip:who.email}, true, "write:"+plan.table, !!isAdmin);
        if (!quota.ok) throw ewErr(429,"Please wait before sending another change.");
      }
      if(hushed) {
        if(plan.table==="chat_messages" && plan.method==="POST") {
          const r=plan.body;
          const kept=await sb("ew_chat_shadow",{method:"POST",body:JSON.stringify({user_id:me.id,name:r.name,rank:r.rank,text:r.text,dataset:r.dataset||null,reply_to:r.reply_to||null})});
          return res.json({status:201,headers:{"Content-Type":"application/json"},body:JSON.stringify(kept)});
        }
        const said=voice.echo(plan,me);
        return res.json({status:said.status,headers:{"Content-Type":"application/json"},body:said.body});
      }
      if(context.hell && plan.table==="chat_messages" && plan.method==="DELETE" && /^eq\.[0-9a-f-]{36}$/i.test(plan.query.get("id")||"")) {
        const gone=await sb("ew_chat_shadow?user_id=eq."+me.id+"&id="+plan.query.get("id"),{method:"DELETE"});
        if(gone && gone.length) return res.json({status:200,headers:{"Content-Type":"application/json"},body:JSON.stringify(gone)});
      }
      // Counted activity is recorded by the server, never written as a number
      // by the browser. Once the database function is installed: log rows go
      // through it (this route is how app versions from before the change
      // still report), and counters are dropped from profile writes.
      // Days and streaks never come from a browser, whatever else is true.
      if (plan.table === "users" && ["POST","PATCH"].includes(plan.method) && plan.body != null) {
        const rows = Array.isArray(plan.body) ? plan.body : [plan.body];
        rows.forEach(stripDayCounters);
        if (rows.some(row => !Object.keys(row).length)) return res.json({status:200,headers:{"Content-Type":"application/json"},body:"[]"});
      }
      if ((plan.table === "edit_log" || plan.table === "users") && ["POST","PATCH"].includes(plan.method) && plan.body != null && await serverCounts(ewRpc(key))) {
        const rows = Array.isArray(plan.body) ? plan.body : [plan.body];
        if (plan.table === "edit_log") {
          if (rows.length > 20) throw ewErr(400, "Invalid row count");
          const out = [];
          for (const row of rows) out.push(await ewRecordActivity(key, sb, context, who, input.token, row));
          return res.json({status:201,headers:{"Content-Type":"application/json"},body:JSON.stringify(out)});
        }
        rows.forEach(stripCounters);
        if (rows.some(row => !Object.keys(row).length)) return res.json({status:200,headers:{"Content-Type":"application/json"},body:"[]"});
      }
      if (plan.table === "chat_messages" && plan.body?.notification_id != null) {
        const notices=await sb("notifications?id=eq."+Number(plan.body.notification_id)+"&target_type=eq.all&select=id&limit=1");
        if(!notices.length) throw ewErr(403,"Only public announcements may be posted to chat.");
      }
      const headers = {apikey:key, ...(key.startsWith("sb_")?{}:{Authorization:"Bearer "+key}), "Content-Type":"application/json"};
      headers.Accept = input.accept === "application/vnd.pgrst.object+json" ? input.accept : "application/json";
      const preferences = ["return=representation"];
      if (String(input.prefer).includes("count=exact")) preferences.push("count=exact");
      // An upsert replaces the row with that key. Without this a second save of a site text (Admin
      // edits of instructions, Tutorial edits) is a plain insert and fails on the existing key
      // (Ames 2026-10-26, saving the Hunt's instructions again: "Not saved").
      if (["notification_reads","user_group_members","chat_presence","user_settings","user_views","site_texts",...Object.keys(pilotConflicts)].includes(plan.table) && plan.method === "POST" && plan.query.has("on_conflict")) preferences.push("resolution=merge-duplicates");
      headers.Prefer = preferences.join(",");
      if (typeof input.range === "string" && /^\d+-\d+$/.test(input.range)) {
        const [from,to] = input.range.split("-").map(Number);
        if (to < from || to-from > 499 || to > 100000) throw ewErr(400,"Invalid range");
        headers.Range = input.range;
      }
      // Admin edits of in-game windows: the text before, for Ames's note (functions/edit-notify.js).
      let editsBefore = null;
      if (plan.table === "site_texts" && ["POST","PATCH","DELETE"].includes(plan.method)) {
        try {
          const keys = require("./edit-notify").editedKeys(plan.method, plan.query, plan.body).slice(0, 5);
          editsBefore = {};
          const {liveKeyOf, isDraft} = require("./edit-notify");
          for (const k of keys) {
            // A suggestion's note shows the text players see now, so read that key for a draft.
            const read = isDraft(k) ? liveKeyOf(k) : k;
            const rows = read ? await sb("site_texts?key=eq."+encodeURIComponent(read)+"&select=body&limit=1") : [];
            editsBefore[k] = rows.length ? String(rows[0].body ?? "") : null;
          }
        } catch (e) { editsBefore = null; console.warn("[edit-notify] before", e.message); }
      }
      const upstream = await fetch(EW_SB+plan.table+"?"+plan.query.toString(), {method:plan.method,headers,
        body:plan.body === undefined ? undefined : JSON.stringify(plan.body), redirect:"error", signal:AbortSignal.timeout(15000)});
      let body = await upstream.text();
      if(upstream.ok && plan.table==="tutorial_practice_examples" && ["PATCH","DELETE"].includes(plan.method) && body==="[]") throw ewErr(409,"A learner or reset is using this practice cell. Try again after it is released.");
      // Expected API errors are useful to the SDK; hide database diagnostics.
      if (!upstream.ok) {
        let code; try { code = JSON.parse(body).code; } catch {}
        body = JSON.stringify({code, message:upstream.status===406 ? "Requested row was not found or was not unique." : "The requested operation could not be completed."});
      }
      // Their own hidden messages, among everyone's, so a reload looks the same.
      if (upstream.ok && context.hell && plan.table === "chat_messages" && plan.method === "GET") {
        try {
          const q = new URLSearchParams(plan.query); q.set("user_id", "eq."+me.id);
          body = voice.mergeShadow(body, await sb("ew_chat_shadow?"+q.toString()), plan.query);
        } catch (e) { console.warn("[shadow]", e.message); }
      }
      // The edit went through: tell Ames, before and after (Ames 2026-11-06).
      if (upstream.ok && editsBefore) {
        try {
          const {planEditNote, isDraft, OWNER_EMAILS} = require("./edit-notify");
          const rowsAfter = plan.method === "DELETE" ? [] : (Array.isArray(plan.body) ? plan.body : [plan.body]);
          const editor = { email: who && who.email, name: (me && (me.display_name || me.username)) || "An admin" };
          const notes = [];
          for (const k of Object.keys(editsBefore)) {
            const row = rowsAfter.find((r) => r && r.key === k);
            const after = plan.method === "DELETE" ? null : row ? String(row.body ?? "") : (plan.body && typeof plan.body.body === "string" ? plan.body.body : null);
            // A suggestion waiting for approval sends no note here (planApproveNote is ready, not switched on; Ames 2026-11-10).
            if (isDraft(k)) continue;
            if (!planEditNote({ key: k, before: editsBefore[k], after, editor })) continue;
            // Kept so the note's "Put back the old text" can undo exactly this edit (supabase-site-text-edits.sql).
            let editId = null;
            try {
              const saved = await sb("site_text_edits", { method: "POST", headers: { Prefer: "return=representation" },
                body: JSON.stringify({ key: k, old_body: editsBefore[k], new_body: after, editor_name: editor.name, editor_email: editor.email || null }) });
              editId = Number(saved && saved[0] && saved[0].id) || null;
            } catch (e) { console.warn("[edit-notify] history", e.message); }
            notes.push(planEditNote({ key: k, before: editsBefore[k], after, editor, editId }));
          }
          if (notes.length) {
            const owners = await sb("users?select=id&middleauth_email=in.("+encodeURIComponent(OWNER_EMAILS.map((e) => `"${e}"`).join(","))+")");
            const out = [];
            // Celia's or Marissa's edits carry Nurro doing geometry (Ames 2026-11-09).
            const watched = require("./reply-watch");
            const byThem = watched.isCeliaOrMarissa(me && (me.display_name || me.username));
            for (const n of notes) for (const o of owners) out.push({ title: n.title, body: n.body, target_type: "user", target_id: o.id,
              ...(byThem ? { image_url: watched.WATCH_PICTURE, thumbnail_url: watched.WATCH_PICTURE } : n.image ? { image_url: n.image, thumbnail_url: n.image } : {}), send_at: new Date().toISOString(), created_by: (me && me.id) || null });
            if (out.length) await sb("notifications", { method: "POST", body: JSON.stringify(out) });
          }
        } catch (e) { console.warn("[edit-notify] note", e.message); }
      }
      // A new report exists now: have Claude write its suggestion straight away.
      // A new report no longer starts a suggestion by itself (2026-10-10):
      // an approver asks for one by tagging the bot in the report's thread.
      const responseHeaders = {"Content-Type":"application/json"};
      for (const name of ["content-range","range-unit"]) if (upstream.headers.has(name)) responseHeaders[name]=upstream.headers.get(name);
      return res.json({status:upstream.status,headers:responseHeaders,body});
    } catch (e) {
      console.warn("[ewCommunityData]", e.status || 500);
      return res.status(e.status || 500).json({message:e.status ? e.message : "Data is temporarily unavailable."});
    }
  }
);


exports.ewSecureUpload = onRequest(
 {region:"us-central1",secrets:[ewServiceKey],cors:EW_ORIGINS,invoker:"public",maxInstances:10},
 async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(req.method!=="POST")return res.status(405).json({error:"POST only"});
  try {
   const input=req.body||{}, who=await ewVerify(input.token);
   if(!who)throw ewErr(401,"Sign in first.");
   const key=ewServiceKey.value().trim(), sb=ewSb(key);
   const isAdmin=(await sb("admins?email=eq."+encodeURIComponent(who.email)+"&select=id&limit=1")).length>0;
   const uploader=await pilotContext(sb,who);
   // Blog images: listed authors only (they need not be pilot testers).
   const isBlogAuthor=input.kind==="blog"&&!!uploader.me&&(await sb("blog_authors?user_id=eq."+uploader.me.id+"&select=user_id&limit=1")).length>0;
   if(!isBlogAuthor)requirePilot(uploader);
   // Muted: no pictures, except the video of a bug report (Ames 2026-12-01).
   if(!isAdmin && (uploader.mute||uploader.hell) && input.kind!=="help-video")throw ewErr(403,uploader.mute?require("./voice").mutedMessage(uploader.mute):"Please wait before uploading another image.");
   const upload=require("./upload-policy").prepareUpload(input,who,isAdmin,isBlogAuthor);
   // A blog gallery uploads a dozen pictures at once (Ames 2026-11-05): blog
   // authors and admins get the admin write allowance, others keep 8 a minute.
   const roomy=isAdmin||isBlogAuthor;
   if(!(await rateLimit({ip:who.email},false,roomy?"write:upload":"upload",roomy)).ok)throw ewErr(429,"Please wait before uploading another image.");
   const url="https://javthknksdcrlhiaaptj.supabase.co/storage/v1/object/"+(upload.bucket||"admin-uploads")+"/"+upload.path;
   const r=await fetch(url,{method:"POST",headers:{apikey:key,...(key.startsWith("sb_")?{}:{Authorization:"Bearer "+key}),"Content-Type":upload.contentType,"x-upsert":"false"},body:upload.bytes,redirect:"error",signal:AbortSignal.timeout(30000)});
   if(!r.ok)throw ewErr(502,"Image storage is temporarily unavailable.");
   return res.json({url:url.replace("/object/","/object/public/")});
  }catch(e){return res.status(e.status||500).json({error:e.status?e.message:"Image upload failed."});}
 }
);

// RSVPs for the MEC symposium from connectome.quest/symposium/ (Ames
// 2026-10-29). No sign in. Each RSVP is kept in Firestore first (so nothing is
// lost if the sheet is unreachable) and then added as a row to Ames's sheet,
// written by the Cell Library's sheet identity (symposium-rsvp.js).
exports.ewSymposiumRsvp = onRequest(
 {region:"us-central1",serviceAccount:`eyewire-sheet-sync@${process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId || "eyewire-ii-e4d52"}.iam.gserviceaccount.com`,cors:[/^https:\/\/(www\.)?connectome\.quest$/,/^http:\/\/localhost(:\d+)?$/],invoker:"public",maxInstances:5},
 async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(req.method!=="POST") return res.status(405).json({error:"POST only"});
  if(Buffer.byteLength(JSON.stringify(req.body||{}))>8000) return res.status(413).json({error:"That is too long. Please shorten your question."});
  try {
   const {planRsvp,SYMPOSIUM_SHEET_ID,NOTE_COLUMN,SHEET_RANGE}=require("./symposium-rsvp"),{sheetsApi}=require("./sheet-sync");
   const plan=planRsvp(req.body||{});
   if(!(await rateLimit(req,false,"visitor:rsvp")).ok) throw ewErr(429,"Please wait a little while, then try again.");
   const ref=db.collection(plan.collection).doc(crypto.createHash("sha256").update(plan.email).digest("hex"));
   const before=await ref.get();
   if(before.exists) plan.row[NOTE_COLUMN]="Sent again (latest answers)";
   await ref.set({name:plan.row[1],email:plan.email,username:plan.row[3],question:plan.row[4],at:new Date().toISOString(),times:(before.exists?(before.data().times||1):0)+1,sheet:false});
   try {
    await sheetsApi(admin.applicationDefault(),SYMPOSIUM_SHEET_ID+"/values/"+encodeURIComponent("'"+plan.tab+"'!"+SHEET_RANGE)+":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
      {method:"POST",body:JSON.stringify({values:[plan.row]})});
    await ref.update({sheet:true});
   } catch(e) {
    // Kept in Firestore (sheet:false) to add later; the person is still on the list.
    console.error("[ewSymposiumRsvp] sheet append failed:",e.message);
   }
   return res.json({ok:true,again:before.exists});
  } catch(e) {
   if(e.status) return res.status(e.status).json({error:e.message});
   console.error("[ewSymposiumRsvp]",e.message);
   return res.status(500).json({error:"That did not go through. Please try again."});
  }
 }
);

// A copy of each quest tab in Supabase (supabase-quest-sheet-mirror.sql), for
// the weekly champions broadcast (scripts/weekly-quests.mjs), which cannot
// read the lab's sheet itself (Ames 2026-11-05). Made from a list the game
// read anyway, at most every 10 minutes per instance and right after a write.
// The game never waits on it failing.
const questMirrorAt={};
async function mirrorQuestRows(sb,quest,rows) {
  if(!Array.isArray(rows)||!rows.length||Date.now()-(questMirrorAt[quest]||0)<600000) return;
  // Only cells with a player's name: the open ones can never count (questMirrorRows).
  const worked=require('./sheet-policy').questMirrorRows(rows);
  if(!worked.length) return;
  questMirrorAt[quest]=Date.now();
  try {
    await sb("rpc/ew_quest_mirror",{method:"POST",body:JSON.stringify({p_quest:quest,p_rows:worked})});
  } catch(e) { console.warn("[ewSheetSync] quest copy not saved",String(e&&e.message||e).slice(0,200)); }
}
exports.ewSheetSync = onRequest(
 {region:"us-central1",serviceAccount:`eyewire-sheet-sync@${process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId || "eyewire-ii-e4d52"}.iam.gserviceaccount.com`,secrets:[ewServiceKey],cors:EW_ORIGINS,invoker:"public",maxInstances:1,concurrency:1,timeoutSeconds:90},
 async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(req.method!=="POST") return res.status(405).json({error:"POST only"});
  if(Buffer.byteLength(JSON.stringify(req.body||{}))>8192) return res.status(413).json({error:"Input too large"});
  try {
   const input=req.body||{};
   if(input.action==='health') {
    if(!(await rateLimit(req,false,'sheets:health')).ok) throw ewErr(429,'Please wait.');
    const {SOURCES,SEGMENT_HEADERS,START_COORD_HEADERS}=require('./sheet-policy'),{sheetsApi}=require('./sheet-sync');
    for(const source of Object.values(SOURCES)) {
     const meta=await sheetsApi(admin.applicationDefault(),source.id+'?fields=sheets(properties,protectedRanges)');
     const sheet=meta.sheets.find(s=>s.properties.sheetId===source.gid);
     if(!sheet) throw Error('Registered sheet tab missing');
     const range="'"+sheet.properties.title.replace(/'/g,"''")+"'!A1:AZ10";
     const grid=await sheetsApi(admin.applicationDefault(),source.id+'/values/'+encodeURIComponent(range));
     const norm=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
     const keys=source.matchBy==='startcoords'?START_COORD_HEADERS:SEGMENT_HEADERS;
     const headerRow=(grid.values||[]).findIndex(row=>row.some(v=>keys.some(p=>norm(v).includes(p))));
     if(headerRow<0) throw Error('Registered sheet header missing');
     const columns=grid.values[headerRow].map((v,i)=>({name:norm(v),i})).filter(({name})=>['proofreader','claimedby','completedby','status','datecomplete','completedtime','datestarted','dateended','finalseg','finallink','finalnglink','correctedsoma','somacoord'].some(p=>name.includes(p)));
     if(!columns.length) throw Error('Registered sheet write columns missing');
     // Probe only the actual write columns. A whole-sheet probe hits the
     // owner's protected reference columns even when writeback is permitted.
     // Identity replacement cannot change a value, even if the text existed.
     const probe='__eyewire_sync_noop_785ea491a19d4f7bab5b__';
     console.info('[ewSheetSync] write probe',JSON.stringify({sheet:source.gid,columns,protections:(sheet.protectedRanges||[]).map(p=>({range:p.range,canEdit:p.requestingUserCanEdit,warningOnly:p.warningOnly,unprotected:p.unprotectedRanges}))}));
     await sheetsApi(admin.applicationDefault(),source.id+':batchUpdate',{method:'POST',body:JSON.stringify({requests:columns.map(({i})=>({findReplace:{find:probe,replacement:probe,range:{sheetId:source.gid,startRowIndex:headerRow+1,endRowIndex:headerRow+2,startColumnIndex:i,endColumnIndex:i+1},matchCase:true}}))})});
    }
    // Annotation Quests: each quest tab is shared with the Sheets identity,
    // has the columns the game writes, and takes a no-op write.
    const {QUESTS,questHeader}=require('./sheet-policy');
    const quests={};
    for(const [key,quest] of Object.entries(QUESTS)) {
     const meta=await sheetsApi(admin.applicationDefault(),quest.id+'?fields=sheets.properties');
     const tab=meta.sheets.find(s=>s.properties.sheetId===quest.gid);
     if(!tab) throw Error('Quest sheet tab missing: '+key);
     const range="'"+tab.properties.title.replace(/'/g,"''")+"'!A1:"+(quest.columns?'AZ':'Z')+"10";
     const grid=(await sheetsApi(admin.applicationDefault(),quest.id+'/values/'+encodeURIComponent(range))).values||[];
     const {headerRow,cols}=questHeader(grid,quest);
     const missing=['startLink','status','splitMerged','link','name','date','notes',...(quest.predictions?['index','soma','c1','c2','ok1','ok2','is1','is2','basal','daughter']:[])].filter(k=>cols[k]<0);
     if(missing.length) throw Error('Quest sheet columns missing: '+key+' '+missing.join(','));
     const probe='__eyewire_sync_noop_785ea491a19d4f7bab5b__';
     await sheetsApi(admin.applicationDefault(),quest.id+':batchUpdate',{method:'POST',body:JSON.stringify({requests:[{findReplace:{find:probe,replacement:probe,range:{sheetId:quest.gid,startRowIndex:headerRow+1,endRowIndex:headerRow+2,startColumnIndex:cols.name,endColumnIndex:cols.name+1},matchCase:true}}]})});
     quests[key]={tab:tab.properties.title,headerRow:headerRow+1};
    }
    return res.json({ok:true,sheets:Object.keys(SOURCES),quests,keyless:true,writable:true});
   }
   const who=await ewVerify(input.token);
   if(!who) throw ewErr(401,"Sign in before syncing a cell.");
   // Pilot testers: who is on the Pyr Users sheet (Ames 2026-10-28: "if they
   // are on that sheet then they are invited, if they are not then they came
   // like from the web"). Admins only; read only, every tab, the email
   // columns alone. The sheet must be shared with the Sheets identity.
   if(input.action==='pilot_sheet') {
    if(!(await rateLimit({ip:who.email},true,'read:pilotSheet')).ok) throw ewErr(429,'Please wait a moment.');
    const sb=ewSb(ewServiceKey.value().trim());
    if(!(await pilotContext(sb,who)).isAdmin) throw ewErr(403,'Admins only');
    return res.json(await require('./sheet-sync').pilotSheetEmails(admin.applicationDefault()));
   }
   // "MEC error" on a triage card (Ames 2026-11-07): the report becomes a row
   // of the MEC segment issues sheet. Admins only; rules in mec-issues.js.
   if(input.action==='mec_issue') {
    if(!(await rateLimit({ip:who.email},true,'write:sheets')).ok) throw ewErr(429,'Please wait a moment.');
    const sb=ewSb(ewServiceKey.value().trim());
    const {me,isAdmin}=await pilotContext(sb,who);
    if(!isAdmin) throw ewErr(403,'Admins only');
    const {sheetsApi}=require('./sheet-sync'),cred=admin.applicationDefault();
    const bell=row=>sb('notifications',{method:'POST',body:JSON.stringify({...row,created_by:(me&&me.id)||null})});
    const out=await require('./mec-issues').addIssue(input,{sb,bell,api:(path,init)=>sheetsApi(cred,path,init)})
      .catch(e=>{ if(e.status) throw e; console.warn('[ewSheetSync] mec_issue',e.message); throw ewErr(503,'The MEC sheet could not be reached. Nothing was added; try again shortly.'); });
    console.info('[ewSheetSync] mec_issue by',who.email,input.number,JSON.stringify(out));
    return res.json({ok:true,...out});
   }
   // Annotation Quests (Ames 2026-10-12): the quest's own sheet tab is the
   // record. No proofreading task is involved: the row's Annotator Name says
   // whose cell it is, and sheet-policy.js decides what each action may write.
   if(input.quest!=null) {
    const {questFor}=require('./sheet-policy'),{questList,syncQuest}=require('./sheet-sync');
    questFor(input);
    const listing=input.action==='quest_list';
    if(!(await rateLimit({ip:who.email},true,listing?"read:quests":"write:sheets")).ok) throw ewErr(429,listing?"Please wait a moment.":"Please wait before syncing another cell.");
    const sb=ewSb(ewServiceKey.value().trim());
    const me=(await sb('users?middleauth_email=eq.'+encodeURIComponent(who.email)+'&select=id,display_name,username&limit=1'))[0];
    requirePilot(await pilotContext(sb,who));
    if(!me) throw ewErr(403,"Create your EyeWire II profile first.");
    // `you` is the name the sheet would carry for this player, so the game
    // can tell their rows apart however the sheet spells them.
    if(listing) {
      const rows=await questList(input.quest,admin.applicationDefault());
      await mirrorQuestRows(sb,input.quest,rows);
      // Only the open cells at the top, this player's own rows and counts
      // (sheet-policy questListFor): ~2000 rows were ~375 KB on every read.
      return res.json({ok:true,you:String(me.display_name||me.username||'').slice(0,120),...require('./sheet-policy').questListFor(rows,me)});
    }
    // The sheet knows a row's owner by name alone, so the name has to be this
    // player's and nobody else's (name-owner.js; security review 2026-11-13).
    { const {ownsName,SHARED_NAME}=require('./name-owner'); if(!(await ownsName(sb,me))) throw ewErr(409,SHARED_NAME); }
    const done=await syncQuest(input,me,admin.applicationDefault());
    questMirrorAt[input.quest]=0;  // the next list copies this write
    // A submit is what moves the Quests leaderboard, which reads only the
    // copy (Ames 2026-11-06), so the copy takes it now, not at the next list.
    if(input.action==='quest_submit') {
      try { await mirrorQuestRows(sb,input.quest,await questList(input.quest,admin.applicationDefault())); }
      catch(e) { console.warn("[ewSheetSync] quest copy after submit",String(e&&e.message||e).slice(0,200)); }
    }
    return res.json(done);
   }
   require('./sheet-policy').sourceFor(input);
   if(!(await rateLimit({ip:who.email},true,"write:sheets")).ok) throw ewErr(429,"Please wait before syncing another cell.");
   const sb=ewSb(ewServiceKey.value().trim());
   const me=(await sb('users?middleauth_email=eq.'+encodeURIComponent(who.email)+'&select=id,display_name,username&limit=1'))[0];
   requirePilot(await pilotContext(sb,who));
   if(!me) throw ewErr(403,"Create your EyeWire II profile first.");
   const tasks=await sb('proofreading_tasks?dataset=eq.'+encodeURIComponent(input.dataset)+'&segment_id=eq.'+input.segmentId+'&assigned_to=eq.'+me.id+'&select=*&order=updated_at.desc&limit=1');
   // Write the player's name the way the sheet already spells it, when it
   // does (sheet-policy.js sheetSpelling). The spellings come from the hourly
   // copy of the sheet, so nothing extra is read from the sheet itself. If
   // this lookup fails the display name is written, as before.
   try {
     const {sheetSpelling,nameKey}=require('./sheet-policy');
     const key=nameKey(me.display_name).slice(0,80);
     if(key) {
       const like=[...key].map(c=>encodeURIComponent(c)).join('*');
       const rows=await sb('ew_sheet_cells?dataset=eq.'+encodeURIComponent(input.dataset)+'&proofreader=ilike.'+like+'&select=proofreader&order=date_complete.desc.nullslast&limit=300');
       me.sheet_name=sheetSpelling(me.display_name,rows.map(r=>r.proofreader));
     }
   } catch(e) { console.warn('[ewSheetSync] sheet spelling lookup failed',String(e&&e.message||e).slice(0,200)); }
   return res.json(await require('./sheet-sync').syncSheet(input,me,tasks[0],admin.applicationDefault()));
  } catch(e) {
   console.warn('[ewSheetSync]',e.status||500,e.message);
   return res.status(e.status||503).json({error:e.status?e.message:"Sheet syncing is temporarily unavailable. Your cell is saved; retry syncing shortly."});
  }
 }
);

// ── The mentor program, a proof of concept (supabase-mentors.sql) ───────────
// Nseraf's idea (triage report 317), asked for by Ames 2026-11-04. A function of
// its own, like ewAccessRequest and ewHunt: deploying it never replaces the
// shared ewSecureWrite. Every rule is in mentors.js (tests: mentors.test.js).
const EW_MENTOR_CODE_VERSION = "2026-11-05-mentor-art";
// The bells' texts as admins changed them (mentors.js TEXTS; Ames 2026-11-05:
// "add an edit button so Celia can change it"). One Firestore doc per message.
const mentorTextStore = {
  all: async () => {
    const snap = await db.collection("mentor_texts").get();
    const out = {};
    snap.forEach((d) => { const v = d.data(); if (v && v.title && v.body) out[d.id] = { title: v.title, body: v.body, by: v.by || "", at: v.at || "" }; });
    return out;
  },
  set: async (key, v) => {
    const ref = db.collection("mentor_texts").doc(String(key));
    if (v) await ref.set(v); else await ref.delete();
  },
};
exports.ewMentor = onRequest(
  { region: "us-central1", secrets: [ewServiceKey], cors: EW_ORIGINS, invoker: "public", maxInstances: 10 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 64000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    if (action === "health") {
      const probe = ewSb(ewServiceKey.value().trim());
      try { await probe("admins?select=id&limit=1"); }
      catch (e) { res.status(500).json({ ok: false, db: false, code: EW_MENTOR_CODE_VERSION }); return; }
      let tables = true;
      try { await probe("ew_mentor_reviews?select=id&limit=1"); await probe("ew_apprentices?select=user_id&limit=1"); await probe("ew_mentors?select=user_id&limit=1"); } catch (e) { tables = false; }
      res.json({ ok: true, db: true, tables, code: EW_MENTOR_CODE_VERSION });
      return;
    }
    if (typeof action !== "string" || !action.startsWith("mentor.")) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
    const sb = ewSb(ewServiceKey.value().trim());
    try {
      const { me, isAdmin, mute, hell } = await pilotContext(sb, who);
      if (!(await rateLimit({ ip: who.email }, true, "write:secure", !!isAdmin)).ok) return res.status(429).json({ error: "Please wait a moment, then try again." });
      if (!me) throw ewErr(403, "No Pyr profile.");
      if ((mute || hell) && action !== "mentor.status") throw ewErr(403, mute ? require("./voice").mutedMessage(mute) : "Please wait a moment, then try again.");
      const { mentorAction, restDb } = require("./mentors");
      const key = ewServiceKey.value().trim();
      const data = await mentorAction(action, args, { db: restDb(sb), me, isAdmin, now: new Date(), texts: mentorTextStore,
        // The apprentice's completion, recorded as saved teams credit a member (team.complete).
        credit: (userId, row) => recordActivity({ rpc: ewRpc(key), who, me: { id: userId }, token, value: row,
          insertLegacy: (r) => sb("edit_log", { method: "POST", body: JSON.stringify(r) }) }) });
      res.json({ ok: true, data });
    } catch (e) {
      // Until the SQL is run the tables are missing: say so plainly, and the game hides the tab.
      if (!e.status && /supabase (404|400)/.test(String(e && e.message)) && action === "mentor.status") { res.json({ ok: true, data: { installed: false } }); return; }
      console.warn("[ewMentor]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "That could not be done. Try again in a moment." });
    }
  }
);
// ── Muller Glia Quest (Ames 2026-11-19) ───────────────────────────────────
// Stage 1 yes/no on the lab's All Glia cells, Stage 2 split merged pairs.
// Every rule is in muller-glia.js; tables in supabase-muller-glia.sql; client
// src/muller_glia.ts. The split check reads the cell at each soma itself (the
// public segmentation chunk, then the chunked graph with the CAVE token), so a
// player cannot claim a split that did not happen. No bells, chat, Achievements
// or stats: a branch test site shares this data.
//   firebase deploy --only functions:ewMullerGlia --project eyewire-ii-e4d52
const EW_GLIA_CODE_VERSION = "2026-11-19-muller-glia";
exports.ewMullerGlia = onRequest(
  { region: "us-central1", secrets: [ewServiceKey, ewCaveToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 10, timeoutSeconds: 60 },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 8000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    if (action === "health") {
      const probe = ewSb(ewServiceKey.value().trim());
      let tables = true;
      try { await probe("muller_glia_cells?select=id&limit=1"); await probe("muller_glia_answers?select=cell_id&limit=1"); await probe("muller_glia_splits?select=pair_segment&limit=1"); } catch (e) { tables = false; }
      res.json({ ok: true, tables, code: EW_GLIA_CODE_VERSION });
      return;
    }
    if (typeof action !== "string" || !action.startsWith("glia.")) { res.status(400).json({ error: `unknown action ${action}` }); return; }
    const who = await ewVerify(token);
    if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
    const key = ewServiceKey.value().trim();
    const sb = ewSb(key);
    try {
      const { me, isAdmin } = await pilotContext(sb, who);

      if (!(await rateLimit({ ip: who.email }, true, "write:secure", !!isAdmin)).ok) return res.status(429).json({ error: "Please wait a moment, then try again." });
      if (!me) throw ewErr(403, "No Pyr profile.");
      const { gliaAction, restDb, makeSomaRoots } = require("./muller-glia");
      const data = await gliaAction(action, args, { db: restDb(sb, ewRpc(key)), me, isAdmin,
        somaRoots: makeSomaRoots({ caveToken: ewCaveToken.value().trim() }) });
      res.json({ ok: true, data });
    } catch (e) {
      if (!e.status && /supabase (404|400)/.test(String(e && e.message)) && action === "glia.status") { res.json({ ok: true, data: { installed: false } }); return; }
      console.warn("[ewMullerGlia]", action, who.email, e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "That could not be done. Try again in a moment." });
    }
  }
);
// ── Quest reviews (Celia and Ames 2026-11-05): a function of its own ──────
// A reviewer's feedback on a Cilia Quest cell reaches the player's bell, and
// the player's updated link and notes go back to the sheet. Every rule is in
// quest-review.js; client in src/quest_review.ts. Runs as the sheet identity,
// like ewSheetSync, so it needs no key of its own.
//   health   anyone: the sheet's review columns are there and writable.
//   check    admins: send waiting reviews now ({segmentId} for one row,
//            {dryRun:true} to see what would be sent).
//   get      the player: where their review of a cell stands.
//   reply    the player: their updated link and notes, to the sheet.
//   digest   admins: the reviewers' morning note ({dryRun:true} to see it
//            unsent, {toMe:true} to send it only to yourself).
//   firebase deploy --only functions:ewQuestReview,functions:ewQuestReviewCheck,functions:ewQuestReviewDigest --project eyewire-ii-e4d52
const EW_SHEET_IDENTITY = `eyewire-sheet-sync@${process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId || "eyewire-ii-e4d52"}.iam.gserviceaccount.com`;
const ewSheetsApi = () => { const {sheetsApi} = require("./sheet-sync"); const cred = admin.applicationDefault(); return (path, init) => sheetsApi(cred, path, init); };
// One player's CAVE permissions, read with Ames's admin token, for the Pyr
// users sheet's Can edit column (Celia 2026-11-10). null when CAVE can't say.
const ewCavePerms = async (caveId) => {
  if (!/^\d{1,12}$/.test(String(caveId))) return null;
  try {
    const r = await fetch(`https://global.daf-apis.com/auth/api/v1/user/${caveId}/permissions`, {
      headers: { Authorization: `Bearer ${ewCaveToken.value().trim()}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
    return r.ok ? r.json() : null;
  } catch (e) { return null; }
};
exports.ewQuestReview = onRequest(
  { region: "us-central1", serviceAccount: EW_SHEET_IDENTITY, secrets: [ewServiceKey, ewCaveToken], cors: EW_ORIGINS, invoker: "public", maxInstances: 2, concurrency: 1, timeoutSeconds: 300 },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 16000) return res.status(413).json({ error: "Input too large" });
    const { action, token, ...args } = req.body || {};
    const review = require("./quest-review");
    try {
      const api = ewSheetsApi();
      if (action === "health") {
        if (!(await rateLimit(req, false, "sheets:health")).ok) throw ewErr(429, "Please wait.");
        const out = await review.check({ api, sb: null, dryRun: true, only: "0" }).catch(e => { throw ewErr(e.status || 503, e.message); });
        return res.json({ ok: true, waiting: out.checked });
      }
      if (!["check", "get", "reply", "digest", "usersSheet", "canEdit"].includes(action)) throw ewErr(400, `unknown action ${action}`);
      const who = await ewVerify(token);
      if (!who) throw ewErr(401, "Sign in to Pyr again, then retry.");
      const sb = ewSb(ewServiceKey.value().trim());
      const { me, isAdmin } = await pilotContext(sb, who);
      if (!me) throw ewErr(403, "Create your Pyr profile first.");
      if (!(await rateLimit({ ip: who.email }, true, action === "get" || action === "canEdit" ? "read:quests" : "write:sheets")).ok) throw ewErr(429, "Please wait a moment, then try again.");
      if (action === "check") {
        if (!isAdmin) throw ewErr(403, "Admins only");
        const out = await review.check({ api, sb, only: args.segmentId ? String(args.segmentId) : "", dryRun: !!args.dryRun });
        console.info("[ewQuestReview] check by", who.email, JSON.stringify(out.results.map(r => ({ row: r.row, sent: r.sent, why: r.why }))));
        return res.json({ ok: true, ...out });
      }
      // Our own Pyr users sheet, now (the Access page's button; it also runs every hour).
      if (action === "usersSheet") {
        if (!isAdmin) throw ewErr(403, "Admins only");
        const out = await require("./users-sheet").syncUsersSheet({ api, sb, marks: betaMarkStore, cavePerms: ewCavePerms });
        console.info("[ewQuestReview] users sheet by", who.email, out.people);
        return res.json({ ok: true, data: out });
      }
      // Who can edit which dataset, from the sheet's Can edit column (the Access page).
      if (action === "canEdit") {
        if (!isAdmin) throw ewErr(403, "Admins only");
        return res.json({ ok: true, data: await require("./users-sheet").readCanEdit({ api }) });
      }
      if (action === "digest") {
        if (!isAdmin) throw ewErr(403, "Admins only");
        const out = await review.digest({ api, sb, dryRun: !!args.dryRun, ...(args.toMe ? { to: [{ id: me.id, name: me.display_name || "you" }] } : {}) });
        return res.json({ ok: true, ...out });
      }
      // A review is found by the row's Annotator Name: see name-owner.js.
      { const { ownsName, SHARED_NAME } = require("./name-owner"); if (!(await ownsName(sb, me))) throw ewErr(409, SHARED_NAME); }
      return res.json({ ok: true, data: await review[action](args, { api, me }) });
    } catch (e) {
      console.warn("[ewQuestReview]", action, e.status || 500, e.message);
      return res.status(e.status || 503).json({ error: e.status ? e.message : "The review sheet could not be reached. Please try again shortly." });
    }
  }
);
// Celia asked for once or twice a day: 8 in the morning and 4 in the
// afternoon Eastern, "0 8,16 * * *". Ames 2026-11-06: hourly, on the hour,
// 8 am to 9 pm Eastern, nothing overnight. Each run is one
// read of the Review status column, plus the waiting rows' own cells.
const { onSchedule } = require("firebase-functions/v2/scheduler");
// Our own Pyr users sheet (Ames 2026-11-09), rewritten every hour: see users-sheet.js.
// ── Sandbox cells back in play: NOT EXPORTED (2026-11-16) ────────────────
// The reset job (sandbox-reset.js) damaged practice cell 16737: undo is not
// a clean inverse once edits interleave. It was deleted from Firebase and
// stays out of this file, so no deploy of all functions brings it back,
// until it checks the cell after every undo and stops the moment it grows,
// and Ames says so. Players instead start each cell at 0% from the cell as
// they got it (sandbox-match.js).

// Sandbox answer keys built ahead of time (functions/sandbox-match.js
// warmKeys): reads CAVE, writes only sandbox_match_keys.
// ── Email queue (Ames 2026-11-19: "make every email queue up and send itself
// the next day when it hits a limit, so nothing gets lost"). See email-queue.js.
//   firebase deploy --only functions:ewEmailQueue --project eyewire-ii-e4d52
async function resendPost(msg, idemKey) {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${resendKey.value().trim()}`, "Content-Type": "application/json", ...(idemKey ? { "Idempotency-Key": idemKey } : {}) },
      body: JSON.stringify(msg), redirect: "error", signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    console.log("[welcome email]", r.status, j && j.id ? "sent" : "");
    return r.ok ? { ok: true, status: r.status, id: j.id } : { ok: false, status: r.status, error: String((j && (j.message || j.name)) || r.status).slice(0, 200) };
  } catch (e) { return { ok: false, status: 0, error: String(e && e.message).slice(0, 200) }; }
}
function emailQueueIo() {
  const col = db.collection("email_queue");
  return {
    post: resendPost,
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    store: {
      add: async (row) => (await col.add(row)).id,
      waiting: async () => (await col.where("state", "==", "queued").limit(500).get()).docs.map((d) => ({ id: d.id, ...d.data() })),
      update: (id, v) => col.doc(id).set(v, { merge: true }),
    },
  };
}
exports.ewEmailQueue = onSchedule(
  { schedule: "every 60 minutes", region: "us-central1", secrets: [resendKey], timeoutSeconds: 300, maxInstances: 1, retryCount: 0 },
  async () => {
    const out = await require("./email-queue").drain(emailQueueIo());
    if (out.sent || out.failed || out.waiting) console.info("[ewEmailQueue]", JSON.stringify(out));
  }
);

exports.ewSandboxWarm = onSchedule(
  { schedule: "every 15 minutes", region: "us-central1", secrets: [ewServiceKey, ewCaveToken], timeoutSeconds: 540, memory: "1GiB", maxInstances: 1, retryCount: 0 },
  async () => {
    const { warmKeys } = require("./sandbox-match");
    const sb = ewSb(ewServiceKey.value().trim());
    const r = await warmKeys({ fetch, caveToken: ewCaveToken.value().trim(), sb }, { budgetMs: 480000 });
    console.log("[sandbox-warm]", JSON.stringify(r));
  }
);

// Lost Fragments answers to the lab's sheet (lost-fragments.js syncSheet). Its
// own job because only the sheet identity may write the sheet; ewSecureWrite
// got a 403 (Ames 2026-11-20). Every 5 minutes; a run with nothing waiting is
// one small read.
exports.ewLostFragmentsSheet = onSchedule(
  { schedule: "every 5 minutes", region: "us-central1", serviceAccount: EW_SHEET_IDENTITY, secrets: [ewServiceKey], timeoutSeconds: 120, retryCount: 0 },
  async () => {
    const out = await require("./lost-fragments").syncSheet({ sb: ewSb(ewServiceKey.value().trim()), sheets: ewSheetsApi() });
    if (out.waiting) console.info("[ewLostFragmentsSheet]", JSON.stringify(out));
  }
);

exports.ewUsersSheet = onSchedule(
  { schedule: "17 * * * *", timeZone: "America/New_York", region: "us-central1", serviceAccount: EW_SHEET_IDENTITY, secrets: [ewServiceKey, ewCaveToken], timeoutSeconds: 300, retryCount: 0 },
  async () => {
    const out = await require("./users-sheet").syncUsersSheet({ api: ewSheetsApi(), sb: ewSb(ewServiceKey.value().trim()), marks: betaMarkStore, cavePerms: ewCavePerms });
    console.info("[ewUsersSheet]", out.people, "people");
  }
);
exports.ewQuestReviewCheck = onSchedule(
  { schedule: "0 8-21 * * *", timeZone: "America/New_York", region: "us-central1", serviceAccount: EW_SHEET_IDENTITY, secrets: [ewServiceKey], timeoutSeconds: 300, retryCount: 0 },
  async () => {
    const out = await require("./quest-review").check({ api: ewSheetsApi(), sb: ewSb(ewServiceKey.value().trim()) });
    console.info("[ewQuestReviewCheck]", JSON.stringify({ checked: out.checked, results: out.results.map(r => ({ row: r.row, index: r.index, sent: r.sent, why: r.why })) }));
  }
);
// The reviewers' morning note (Celia 2026-11-06): once a day at 8 Eastern,
// how many players have sent their update, and how many new players' quests
// wait, to Celia and Marissa (quest-review.js REVIEWERS). Nothing on a
// morning with nothing waiting.
exports.ewQuestReviewDigest = onSchedule(
  { schedule: "0 8 * * *", timeZone: "America/New_York", region: "us-central1", serviceAccount: EW_SHEET_IDENTITY, secrets: [ewServiceKey], timeoutSeconds: 120, retryCount: 0 },
  async () => {
    const qr = require("./quest-review"), io = { api: ewSheetsApi(), sb: ewSb(ewServiceKey.value().trim()) };
    const out = await qr.digest(io);
    console.info("[ewQuestReviewDigest]", JSON.stringify(out));
    // And Ames, once, when the sheet's worked rows near what Pyr reads.
    try { console.info("[ewQuestReviewDigest] rows", JSON.stringify(await qr.rowsReminder(io))); }
    catch (e) { console.warn("[ewQuestReviewDigest] rows check failed", String(e && e.message || e).slice(0, 200)); }
  }
);

// ── Blog email (Ames 2026-11-05) ──────────────────────────────────────────
// New blog posts, emailed to the connectome.quest subscribers through Resend
// Broadcasts, each with its own one click unsubscribe. Rules in blog-mail.js.
// The signup forms (connectome.quest home and blog) post {action:"subscribe"};
// the blog build (seunglabdata blog-build.yml) posts {action:"check"} after
// every run. Uses RESEND_API_KEY, which must be a FULL ACCESS key (Ames
// 2026-11-05: it is): a sending only key cannot manage contacts or broadcasts.
// {action:"health"} says whether it can.
//   firebase deploy --only functions:ewBlogMail --project eyewire-ii-e4d52
const blogMailCache = {};
let blogRenderer = null;
function blogMailIo() {
  const key = resendKey.value().trim();
  const resend = async (p, init = {}) => {
    const r = await fetch("https://api.resend.com" + p, {
      method: init.method || "GET", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": "eyewire-ii-functions" },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(`resend ${r.status} ${String(j.message || j.name || "").slice(0, 200)}`); e.status = r.status; e.resend = true; throw e; }
    return j;
  };
  const doc = (col, id) => db.collection(col).doc(crypto.createHash("sha256").update(String(id)).digest("hex"));
  return {
    resend, cache: blogMailCache,
    // Who is signed in to Pyr, for the What's new in Pyr box (blog-mail.js notes).
    verify: ewVerify,
    notesSubscribers: {
      get: async (email) => { const d = await doc("notes_subscribers", email).get(); return d.exists ? d.data() : null; },
      set: (email, v) => doc("notes_subscribers", email).set(v, { merge: true }),
      list: async () => (await db.collection("notes_subscribers").where("on", "==", true).get()).docs.map((d) => d.data()),
    },
    subscribers: {
      set: (email, v) => doc("blog_subscribers", email).set(v, { merge: true }),
      update: (email, v) => doc("blog_subscribers", email).set(v, { merge: true }),
    },
    sentPosts: {
      get: async (id) => { const d = await doc("blog_mail_posts", id).get(); return d.exists ? d.data() : null; },
      set: (id, v) => doc("blog_mail_posts", id).set(v, { merge: true }),
      // Only if nobody changed it since we looked (two checks at once).
      claim: (id, v, seen) => db.runTransaction(async (tx) => {
        const ref = doc("blog_mail_posts", id), d = await tx.get(ref);
        if ((d.exists ? d.data().at : null) !== (seen ? seen.at : null)) return false;
        tx.set(ref, v, { merge: true });
        return true;
      }),
    },
    posts: () => ewSb(ewServiceKey.value().trim())("blog_posts?select=id,slug,title,summary,body,cover_url,author_name,published_at&status=eq.published&order=published_at.desc&limit=200"),
    // A fresh copy, past GitHub Pages' ten minute cache.
    page: async (url) => {
      const r = await fetch(`${url}?mail=${Date.now()}`, { redirect: "follow", signal: AbortSignal.timeout(10000) });
      return r.ok ? r.text() : null;
    },
    // The blog's own renderer (assets/blog.js), as the blog build loads it, so
    // the email shows a post as the blog does. Kept ten minutes.
    renderer: async () => {
      if (blogRenderer && Date.now() - blogRenderer.at < 600000) return blogRenderer.fn;
      const r = await fetch(`https://connectome.quest/assets/blog.js?mail=${Date.now()}`, { redirect: "error", signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`blog.js ${r.status}`);
      const sandbox = { document: { getElementById: () => null, querySelector: () => null, documentElement: { getAttribute: () => null } },
        location: { search: "" }, URLSearchParams, fetch: () => Promise.reject(new Error("no fetch here")), console };
      sandbox.globalThis = sandbox;
      require("vm").runInNewContext(await r.text(), sandbox, { filename: "blog.js", timeout: 2000 });
      if (!sandbox.BlogRender || !sandbox.BlogRender.renderBlogMarkdown) throw new Error("blog.js has no BlogRender");
      blogRenderer = { at: Date.now(), fn: (md) => sandbox.BlogRender.renderBlogMarkdown(md) };
      return blogRenderer.fn;
    },
  };
}
exports.ewBlogMail = onRequest(
  { region: "us-central1", secrets: [resendKey, ewServiceKey], cors: [/^https:\/\/(www\.)?connectome\.quest$/, /^http:\/\/localhost(:\d+)?$/], invoker: "public", maxInstances: 5 },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    // The unsubscribe link in a What's new in Pyr email: a click (GET) shows a
    // small page; a mail app's one click unsubscribe (POST) just needs a 200.
    if (req.query && req.query.action === "notes-off") {
      let text;
      try { await require("./blog-mail").handle("notes-off", { e: req.query.e, k: req.query.k }, blogMailIo()); text = "You're off the What's new in Pyr list. You won't get it again unless you tick the box on the blog."; }
      catch (e) { if (!e.status) console.error("[ewBlogMail] notes-off", e.message); text = e.status ? e.message : "That did not go through. Please try again in a moment."; }
      if (req.method === "POST") return res.status(200).send("ok");
      const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      return res.status(200).type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>What's new in Pyr</title></head><body style="margin:0;background:#f4f6fa;font:17px/1.6 system-ui,sans-serif;color:#151b27"><main style="max-width:520px;margin:12vh auto;padding:28px;background:#fff;border-radius:16px"><h1 style="margin:0 0 12px;font-size:22px">What's new in Pyr</h1><p style="margin:0 0 18px">${esc(text)}</p><p style="margin:0"><a href="https://connectome.quest/blog/" style="color:#0a7286">Back to the blog</a></p></main></body></html>`);
    }
    if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 4000) return res.status(413).json({ error: "That is too long." });
    const { action, ...args } = req.body || {};
    try {
      if (action === "subscribe" && !(await rateLimit(req, false, "visitor:subscribe")).ok) return res.status(429).json({ error: "Please wait a little while, then try again." });
      if (action === "notes" && typeof args.on === "boolean" && !(await rateLimit(req, false, "visitor:notes")).ok) return res.status(429).json({ error: "Please wait a little while, then try again." });
      // A test goes only to Ames, but not over and over.
      if (action === "test" && !(await rateLimit({ ip: "blogmail-test" }, false, "visitor:blogmailtest")).ok) return res.status(429).json({ error: "Enough tests for today." });
      // The blog build asks every 15 minutes; one check a minute is plenty.
      if (action === "check") {
        try { await db.collection("blog_mail_checks").doc(String(Math.floor(Date.now() / 60000))).create({ at: new Date().toISOString() }); }
        catch (e) { return res.json({ ok: true, skipped: true }); }
      }
      // Can the key manage the list? Lists segments only; changes nothing.
      if (action === "health") {
        try { await blogMailIo().resend("/segments"); return res.json({ ok: true, key: "full access", live: require("./blog-mail").LIVE }); }
        catch (e) { return res.json({ ok: false, key: e.status === 401 ? "sending only" : `error ${e.status || ""}`.trim() }); }
      }
      const data = await require("./blog-mail").handle(action, args, blogMailIo());
      res.json({ ok: true, ...data });
    } catch (e) {
      if (e.status && !e.resend) return res.status(e.status).json({ error: e.message });
      console.error("[ewBlogMail]", action, e.message);
      res.status(500).json({ error: action === "subscribe" ? "We couldn't sign you up just now. Please try again in a moment." : "That did not go through." });
    }
  }
);

// ── Classes and moderation (Ames 2026-12-01) ──────────────────────────────
// Rules: classes.js, moderation.js and the database functions in
// supabase-classes.sql and supabase-moderation.sql. One function of its own,
// like the Hunt's, so a deploy of the shared gateway cannot take it away. No
// pilot gate: a student is not a tester until they join, and the class link
// is how they become one.
const EW_CLASSES_CODE_VERSION = "2026-12-01-classes-1";
exports.ewClasses = onRequest(
  { region: "us-central1", secrets: [ewServiceKey], cors: EW_ORIGINS, invoker: "public", maxInstances: 10 },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
    if (Buffer.byteLength(JSON.stringify(req.body || {})) > 8000) return res.status(413).json({ error: "That is too long." });
    const { action, token, ...args } = req.body || {};
    if (action === "health") { res.json({ ok: true, code: EW_CLASSES_CODE_VERSION }); return; }
    if (typeof action !== "string" || !/^(class|mod)\.[a-zA-Z]{2,20}$/.test(action)) { res.status(400).json({ error: "Unknown action." }); return; }
    const sb = ewSb(ewServiceKey.value().trim());
    const bell = async (ids, { title, body }, by) => {
      const rows = [...new Set(ids)].map((id) => ({ title: String(title).slice(0, 120), body: String(body).slice(0, 1500),
        target_type: "user", target_id: id, send_at: new Date().toISOString(), created_by: by || null }));
      if (rows.length) await sb("notifications", { method: "POST", body: JSON.stringify(rows) });
    };
    try {
      const base = { sb, now: new Date(), bellAdmins: async (note) => bell(await adminUserIds(sb), note) };
      if (action === "class.request") {
        if (!(await rateLimit(req, false, "visitor:class")).ok) return res.status(429).json({ error: "Please wait a little while, then try again." });
        res.json({ ok: true, data: await require("./classes").handle(action, args, base) });
        return;
      }
      const who = await ewVerify(token);
      if (!who) { res.status(401).json({ error: "Sign in to Pyr again, then retry." }); return; }
      const ctx = await pilotContext(sb, who);
      if (!(await rateLimit({ ip: who.email }, true, "write:classes", !!ctx.isAdmin)).ok) return res.status(429).json({ error: "Please wait a moment, then try again." });
      const io = { ...base, who, me: ctx.me, isAdmin: ctx.isAdmin, mute: ctx.mute, hell: ctx.hell, forget: require("./sanctions").forget,
        bell: (ids, note) => bell(ids, note, null),
        bellStaff: async (ids, note) => bell([...ids, ...(await adminUserIds(sb))].filter((id) => !ctx.me || id !== ctx.me.id), note, null) };
      const data = await require(action.startsWith("mod.") ? "./moderation" : "./classes").handle(action, args, io);
      res.json({ ok: true, data });
    } catch (e) {
      if (!e.status && /supabase 404/.test(String(e && e.message))) { res.status(503).json({ error: "This is not set up yet." }); return; }
      console.warn("[ewClasses]", action, e.status || e.message);
      res.status(e.status || 500).json({ error: e.status ? e.message : "That did not go through. Please try again." });
    }
  }
);
