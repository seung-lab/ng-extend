/**
 * The Seung Lab meeting talk of December 7, 2026, as the in game show
 * (LabMeetingShow.vue), opened from the menu as "Lab meeting".
 *
 * Every number in the show is in TALK below, copied from the Google Slides
 * deck "Amy Lab Meeting Dec 7" as it read on TALK.asOf. They are a snapshot:
 * the show never reads the database. To update a number, change it here.
 *
 * Two versions from this one source:
 *   - the full talk, for admins (and on a developer's own machine);
 *   - the player version: only the slides marked `players: true` in
 *     LabMeetingShow.vue. It leaves out how Pyr is built, the triage and
 *     safety slides, lines of code, the per player breakdowns (who edits,
 *     retention) and every backup slide, and it names no player.
 *
 * Held until Ames launches it: on the live site only admins see the menu
 * entry. To open the player version to everyone, set LAB_MEETING_FOR_PLAYERS
 * to true and add this changelog entry (static/changelog.json):
 *   title: "Lab meeting"
 *   item:  "Watch the story of Pyr so far, as told at the Seung Lab meeting: open the menu at the top right and choose Lab meeting."
 */
// Launched 2026-12-07 (Ames: "open them to everyone and I want the players to
// see the full talk"): everyone has the menu entry and the two demo links,
// and everyone gets the full talk, not the shorter player version.
export const LAB_MEETING_FOR_PLAYERS = true;

export const TALK = {
  /** The day these numbers were last copied from the deck. */
  asOf: 'December 4, 2026',

  title: {
    kicker: 'Seung Lab meeting · December 7, 2026',
    name: 'PYR',
    tagline: ['A game to', 'map the brain'],
    who: 'Amy Sterling',
    where: 'Seung Lab, Princeton University',
  },

  whatIs: {
    kicker: 'Pyr · What it is',
    title: 'A game for proofreading connectomes',
    bullets: [
      "Built on Seung Lab's Neuroglancer fork",
      "Players fix real cells with merges and cuts, saved to the lab's graph server",
      'Dataset hopper with access tiers (view, edit)',
      'Alpha testing opened September 28, 2026',
    ],
    commits: 4447,
    deploys: 1613,
    reportsTriaged: 687,
  },

  infra: {
    kicker: 'Pyr · Infrastructure',
    title: 'How Pyr is built',
    browser: {
      name: 'Browser',
      lines: [
        "Vue 3 and TypeScript app wrapped around the lab's Neuroglancer fork",
        "Our viewer extends Neuroglancer's Viewer class",
        '62 Neuroglancer files changed, 20 added',
      ],
    },
    services: [
      { name: 'CAVE and graph server', text: 'EM images, editable segmentation (PyChunkedGraph), cell status and cell type tables' },
      { name: 'Supabase (Postgres)', text: 'Players, claims, edit log, chat, notifications, leaderboard' },
      { name: 'Firebase Cloud Functions', text: 'Verified gateway for private reads and writes; hunts, access requests, sandbox scoring' },
      { name: 'App Engine', text: 'Serves the site; GitHub Actions builds and deploys on push' },
    ],
    fasterKicker: 'Faster than stock Neuroglancer',
    faster: [
      { from: '5.8', to: '1.3 s', label: 'next EM section, Sandbox' },
      { from: '18.5', to: '1.5 s', label: '700 px pan, Sandbox' },
      { from: '100', to: '60 MB', label: 'fetched per cold view, Sandbox' },
    ],
    /** Ames 2026-12-06: say the Sandbox images are not compressed, and compare sizes for the same view.
     *  docs/2D-LOADING.md: Sandbox chunks are raw (gzip at rest saves 11%); Retina is JPEG XL and JPEG.
     *  All three are one cold 1600 x 835 view; the Sandbox figure is after the fix (100 MB before). */
    sizes: {
      lead: 'Sandbox images are not compressed. One 1600 x 835 view downloads:',
      max: 60,
      rows: [
        { name: 'Sandbox, not compressed', mb: 60, raw: true },
        { name: 'Retina at 16 nm, lossless', mb: 24.5, raw: false },
        { name: 'Retina at 64 nm', mb: 6.5, raw: false },
      ],
    },
    /** Kept for the record; no longer shown on the slide (Ames 2026-12-06: remove this). */
    note: 'Before is stock Neuroglancer loading, which Pyr matched on the same views until these changes to the fork. 1 to 3 runs on a fast desktop and link. Details on the backup slides. Sources: HANDOFF.md, docs/2D-LOADING.md.',
  },

  features: {
    kicker: 'Pyr · What it adds to Neuroglancer',
    totalLines: 190000,
    titleRest: 'lines on top of Neuroglancer',
    /** named: said aloud in the talk, drawn in cyan with a gold number. */
    areas: [
      { name: 'Quests, hunts, Play', lines: 23000, named: false },
      { name: 'Tutorials, sandbox, tests', lines: 19000, named: true },
      { name: 'Bug reports, triage, admin', lines: 17000, named: false },
      { name: 'Profiles, leaderboard, awards', lines: 15500, named: true },
      { name: 'Cell Library and claims', lines: 11500, named: false },
      { name: 'Access control, dataset switcher', lines: 11500, named: true },
      { name: 'Chat, teams, notifications', lines: 11000, named: true },
      { name: 'Settings, restyled interface', lines: 10500, named: false },
      { name: 'Folders, segments, annotations', lines: 9000, named: true },
      { name: 'Tours and onboarding', lines: 8000, named: false },
      { name: 'Cut, merge, edit safety', lines: 6000, named: false },
      { name: 'Seasonal events', lines: 5000, named: false },
      { name: 'Lightbulb menu, live cell status', lines: 5000, named: true },
      { name: 'Highlight mode', lines: 4500, named: true },
      { name: 'Lantern mode, 3D look', lines: 4500, named: true },
      { name: 'Nurro, command palette, keys', lines: 4000, named: false },
      { name: '2D tools, image loading', lines: 3500, named: false },
      { name: 'Photo mode, screenshots', lines: 3000, named: false },
      { name: 'Cell and segment history', lines: 1500, named: false },
    ],
    legend: ['Mentioned in this deck', 'Everything else'],
    note: "Lines of code by feature area, rounded and grouped by file name; live branch on Dec 4, 2026 against the lab's Neuroglancer fork at commit 737a902. The core app (16,000 lines) is not shown. Proofreading with the graph server was already in the fork. Some lightbulb and core code dates from ng-extend in 2023.",
  },

  allTime: {
    kicker: 'Pyr · So far',
    /** No headline: the cards say the same numbers (Ames 2026-12-06). */
    title: '',
    cards: [
      { tag: 'Edits', n: 74001, label: 'merges and cuts' },
      { tag: 'Cells', n: 4626, label: 'cells marked complete' },
      { tag: 'Testers', n: 126, label: 'beta testers' },
      { tag: 'Editors', n: 59, label: 'accounts with at least one edit' },
    ],
    note: 'Totals so far. Edits: merges plus cuts, all accounts. Source: Pyr database, Dec 2, 2026.',
  },

  weekly: {
    kicker: 'Pyr · Activity',
    title: 'Thousands of edits a week',
    cards: [
      { tag: 'Edits', n: 72835, label: 'edits since alpha opened Sep 28' },
      { tag: 'Edits', n: 47389, label: 'merges, and 25,446 cuts' },
      { tag: 'Edits', n: 12030, label: 'edits in the busiest week, Nov 16' },
    ],
    /** Edits in each week, oldest first, for the line that draws itself under the cards.
     *  Read from the database by Ames on Dec 6, 2026 (the week of Nov 30 runs through that day). */
    weeks: [
      { label: 'Sep 28', edits: 72 },
      { label: 'Oct 5', edits: 6674 },
      { label: 'Oct 12', edits: 5233 },
      { label: 'Oct 19', edits: 11027 },
      { label: 'Oct 26', edits: 8517 },
      { label: 'Nov 2', edits: 9540 },
      { label: 'Nov 9', edits: 7342 },
      { label: 'Nov 16', edits: 12030 },
      { label: 'Nov 23', edits: 8282 },
      { label: 'Nov 30', edits: 9979 },
    ] as { label: string; edits: number }[],
    note: 'Edits: merges plus cuts that succeeded, all accounts; weeks start Monday, Eastern time. Source: Pyr database; totals read Dec 4, weekly line read Dec 6, 2026.',
  },

  chat: {
    kicker: 'Pyr · Community',
    title: 'Chat builds community',
    cards: [
      { tag: 'Messages', n: 9158, label: 'chat messages since alpha testing opened Sep 28', sub: '6,236 from players and 2,922 from admins. Busiest week: 1,715, Oct 26' },
      { tag: 'People', n: 44, label: 'people have chatted since Sep 28', sub: '5 of them are admins' },
    ],
    /** What players talk about: a keyword tally, so the shares are rough. */
    topicsTag: 'What players talk about',
    topics: [
      { text: 'The cells themselves: mergers, missing branches, glia, where a cell ends.', share: 'About 1 in 5 messages' },
      { text: 'How-to questions and answers between players.', share: 'About 1 in 8 is a question' },
      { text: 'Bugs and ideas, talked through in chat before they are reported.', share: 'About 1 in 16' },
      { text: 'Quests, hunts and events, plus plenty of jokes and hellos.', share: 'About 1 in 3' },
    ],
    note: 'Admins are counted: talking with players is part of building the game (Ames). Automatic messages (Achievements, the bot, pins) are left out. Weeks start Monday, Eastern time. Topics: a keyword tally of the 6,165 player messages through Dec 4, so the shares are rough, and a message can count under more than one. Source: Pyr database, Dec 6, 2026.',
  },

  datasets: {
    kicker: 'Pyr · Datasets',
    /** Her framing (Ames 2026-12-06): several datasets are open, and players put the effort where the lab needs it. */
    title: "Players concentrate effort where it's needed",
    sub: 'Several datasets are open in Pyr. The retina gets 85% of player edits.',
    rows: [
      { name: 'Mouse retina', edits: 61774, players: 15 },
      { name: 'MEC', edits: 7790, players: 8 },
      { name: 'Pinky sandbox', edits: 2874, players: 47 },
    ],
    /** The three Lost Fragments figures were dropped (Ames 2026-12-06). */
    stats: [] as { big: string; label: string }[],
    note: 'Edits: merges plus cuts, Sep 28 to Dec 2, 2026 (10:40 AM ET); 3 admin accounts left out; 3 edits on other datasets not shown. Pinky sandbox: tutorials and practice. Source: Pyr database, Dec 2, 2026.',
  },

  play: {
    kicker: 'Pyr · Ways to play',
    /** Ames 2026-12-06: no One Play button line; the top is the cells count, a click brings in the ways to play. */
    title: 'Cells completed in Pyr',
    waysTitle: 'Ways to play',
    /** Set under the big number, spaced to its width (Ames 2026-12-06). */
    lockup: 'Cells completed',
    /** The big number above the cards. */
    hero: { tag: '', n: 4626, label: '' },
    /** Two ways to play show first; a click splits each into its modes (Ames 2026-12-06). */
    ways: [
      { name: 'Cell mapping', text: 'Proofreading',
        modes: [
          { name: 'BC Challenge', when: 'Launched Nov 9', n: 567, text: 'bipolar cells, 14 players' },
          { name: 'Lost Fragments', when: 'Launched Nov 20', n: 97, text: '13 players' },
        ],
        /** The Before Pyr bipolar line was tried and omitted (Ames 2026-12-06). */
        next: null as null | { name: string; when: string; text: string } },
      { name: 'Quests', text: 'All other activities, such as annotation',
        modes: [
          { name: 'Cilia Quest 1', when: 'Launched Oct 13', n: 2582, text: 'annotations, 16 players' },
          { name: 'Cilia Quest 2', when: 'Launched Dec 1', n: 28, text: 'annotations, 7 players' },
        ],
        next: { name: 'Glia Quest', when: 'Coming early December', text: '' } as null | { name: string; when: string; text: string } },
    ],
    /** Kept short so it does not compete with the cards. Lost Fragments pool: 11,605. */
    /** The footnote was removed (Ames 2026-12-06). Counts through Dec 4, 2026; cells completed as of Dec 2, all datasets. */
    note: '',
  },

  /** Security (Ames 2026-12-06): her review protocol in her words, and safeguards from
   *  docs/SECURITY-REMEDIATION.md and docs/PILOT-SECURITY.md (Sep 28, 2026). */
  security: {
    kicker: 'Pyr · Security',
    title: "Two AIs attack each other's work",
    protocol: [
      'Pyr is built by Claude.',
      'I ask Claude to write a prompt for ChatGPT: act as an adversary, hunt for vulnerabilities, write a security report.',
      'ChatGPT runs it, writes the report and implements the fixes.',
      'Then ChatGPT writes the adversary prompt, and Claude attacks and fixes.',
      'Back and forth until both find no major security issues.',
    ],
    safeKicker: 'Some of the safeguards',
    safeguards: [
      { head: 'Identity is checked on the server.', text: 'Private reads and protected writes go through a gateway that verifies the CAVE sign-in.' },
      { head: 'Nobody can promote themselves.', text: 'The server decides who is an admin, who sent a chat message and who owns a report.' },
      { head: 'Uploads are checked.', text: 'Real image files only, with size and rate limits.' },
      { head: 'Player text cannot run code.', text: 'Guide and notification text is cleaned of scripts and tracking images.' },
    ],
    note: 'Sources: docs/SECURITY-REMEDIATION.md and docs/PILOT-SECURITY.md, Sep 28, 2026; review prompt in docs/SECURITY-REVIEW-PROMPT.md.',
  },

  /** Access control (Ames 2026-12-07: "add a little bit about access control ...
   *  with screenshot of dataset selector and request early access pages").
   *  From src/components/BetaGate.vue, src/access_request.ts,
   *  src/dataset_access_request.ts and connectome.quest/access.html. */
  access: {
    kicker: 'Pyr · Access control',
    title: 'Edit access is earned, one step at a time',
    pics: [
      { cap: 'Closed beta: request early access' },
      { cap: 'Datasets: Sandbox, view only, production' },
    ],
    steps: [
      { head: 'Closed beta', text: 'Sign in, then request early access. The team lets each player in. 174 requests so far.' },
      { head: 'Sandbox first', text: 'Everyone learns on the Pinky Sandbox. Tools unlock as the tutorials are finished.' },
      { head: 'Earn edit access', text: 'Retina: 10 example edits, 7 cuts and 3 merges, reviewed with feedback. Other datasets: a Request access button.' },
      { head: 'Checked on the server', text: 'CAVE decides who can edit each dataset. The server refuses writes from anyone not let in.' },
    ],
    note: 'Pictures: connectome.quest/access.html and the Switch Dataset panel, Dec 7, 2026. Beta requests as of Dec 6.',
  },

  /** In progress cells (Ames 2026-12-06, content from the session that built it). */
  inProgress: {
    kicker: 'Pyr · In progress',
    title: 'See who is working on a cell, live',
    pill: 'In progress',
    pillWho: 'a Princeton tracer, 2 minutes ago',
    /** Box 03 (limits) removed, more on how it is built (Ames 2026-12-06). */
    flow: ['Anyone saves an edit', 'CAVE edit log', 'Pyr reads it each minute', 'Cell turns pink for 30 min'],
    cards: [
      { tag: 'How it is built', head: 'Read from the lab’s own edit log', text: 'Pyr asks CAVE for the newest Retina edits by their operation IDs, about once a minute. It needs no admin rights, no claim, no plug-in and no new server.' },
      { tag: 'What you see', head: 'The cell turns pink', text: 'An edit saved anywhere, in Pyr, plain Neuroglancer or any lab tool, marks the cell In progress with the editor’s name and how long ago.' },
    ],
    note: 'Tracers who do not use Pyr show as "a Princeton tracer". Nothing is locked: edits still save. Retina first; MEC and Sandbox are one line each. Tested with Nik on Dec 6; it worked.',
  },

  /** Pyr Radio (Ames 2026-12-06). Songs and minutes from the station's playlist, read Dec 6, 2026. */
  radio: {
    kicker: 'Pyr · Radio',
    title: 'Pyr Radio: music while you play',
    cards: [
      { tag: 'Songs', n: 21, label: 'songs on the station' },
      { tag: 'Minutes', n: 52, label: 'minutes before a song repeats' },
      { tag: 'Tabs', n: 1, label: 'tab plays at a time, however many are open' },
    ],
    songs: ['Sunlit Garden Puzzle', 'Ambient Afternoon', 'Axon Whimsy', 'Bouton Bubbles', 'Curious Discovery', 'Curious Motifs', 'Curious Pulse', 'Fresh Curiosity', 'Gentle Puzzle', 'Happy Mapping', 'Hidden Treasures', 'MEC Mountaintop', 'Magical Discovery', 'Quiet Discovery', 'Quiet Discovery II', 'Apical Dendrite', 'Perfect Puzzle', 'Relaxion Potential', 'Soma Swing', 'Treetop Tufts', 'Treetop Twilight'],
    note: 'Live since October. The speaker sits in the bottom right corner. Music is on unless you turn it off; your choice and volume are saved to your account, and Settings can hide the speaker.',
  },

  /** What triage is, shown before its numbers (Ames 2026-12-06). The flow row is gates.flow. */
  triageIntro: {
    kicker: 'Pyr · Triage',
    title: 'Triage: how a player report becomes a fix',
    cards: [
      { tag: 'What it is', head: 'Every report gets a plan', text: 'Players send bugs and ideas from inside Pyr. Claude reads each one and suggests a reply, a fix, a new feature, or nothing.' },
      { tag: 'Where', head: 'Its own admin page', text: 'A separate page that only admins can open. Each report waits there with its plan, to approve, edit or dismiss.' },
      { tag: 'Behind it', head: 'A whole pipeline', text: 'Reports land in the database. Approved fixes are built and tested by a robot loop, and the sender gets a message when it is done.' },
    ],
    note: 'The reply shown is an example. Gold marks the steps only a person can take. The safety checks are on a backup slide.',
  },

  triage: {
    kicker: 'Pyr · Triage · Collaborative community development',
    /** Her words (Ames 2026-12-06). */
    title: '646 reports: excellent source of new features',
    rows: [
      { name: 'bugs', total: 411, done: 335, dismissed: 66, open: 10 },
      { name: 'ideas', total: 204, done: 158, dismissed: 15, open: 31 },
      { name: 'other', total: 31, done: 21, dismissed: 8, open: 2 },
    ],
    stats: [
      { big: '8 hours', label: 'median, report to done' },
      { big: '87%', label: 'of done reports: sender got a message' },
      { big: '20 players', label: 'sent 496; admins sent 109' },
      { big: '14 fixes', label: 'built start to finish by the robot' },
    ],
    note: 'Reports sent Aug 11 to Dec 6, 2026, access requests left out (820 with them). Handled: done (514), or reviewed and closed without a change (89). Open: waiting or in progress. The four figures on the right were read Dec 1: times are the 445 reports sent since Oct 10 and done by then, 70% within 24 hours. Source: Pyr triage database.',
  },

  /** The lighthearted one (Ames 2026-12-06). Per week, from Sep 28 as she asked: 632 reports
   *  over the 10 weeks Sep 28 to Dec 6, 2026 is 63.2 a week, 9.0 a day (read by Ames, Dec 6). The Thanksgiving break part was tried and dropped. */
  triageFun: {
    pinWho: '', pin: '', pinEnd: '',
    title: 'The players keep us busy',
    perWeek: 63,
    perWeekLabel: 'reports a week, on average',
    perWeekSub: 'That is 9 a day, weekends included. Busiest week: 87, the week of Oct 19.',
    /** 820 entries less 646 reports, Aug 11 to Dec 6, 2026 (her triage query, Dec 6). */
    extra: 'Plus 174 beta access requests',
    /** The three count boxes were dropped: just the joke (Ames 2026-12-06). */
    kinds: [] as { n: number; label: string; color: string }[],
    rates: [] as { label: string; rate: string; pct: number; color: string }[],
    drop: '', dropLabel: '',
    note: 'Average: 632 bug, idea and other reports sent in the 10 weeks from Sep 28 to Dec 6, 2026, access requests left out. Beta access requests: 174 since Aug 11, 2026. Source: Pyr database, Dec 6, 2026.',
  },

  /** How far players get through the tutorials (Ames 2026-12-06). Read by Ames from
   *  tutorial_completions on Dec 6, 2026: players who finished, and finishes with repeats.
   *  Bars are scaled to max; the Merger Sandbox's 189 finishes run off the end of its bar. */
  tutProgress: {
    kicker: 'Pyr · Tutorials',
    title: '64 players have finished a tutorial, 496 times in all',
    /** Read by Ames from access_requests on Dec 6, 2026: 9 invited and granted (Oct 19 to Nov 30), 7 drafts. */
    access: { head: '9 players have earned Retina edit access through Pyr.', text: '7 more are collecting their ten examples.' },
    max: 72,
    groups: [
      { tag: 'Training, in order', rows: [
        { name: 'Get Started', players: 58, runs: 72 },
        { name: 'Merge', players: 28, runs: 30 },
        { name: 'Cut', players: 24, runs: 38 },
        { name: 'Annotations', players: 9, runs: 9 },
        { name: 'Advanced Interface', players: 19, runs: 27 },
        { name: 'Merger Sandbox', players: 21, runs: 189 },
        { name: 'Extension Sandbox', players: 14, runs: 62 } ] },
      { tag: 'Optional', rows: [
        { name: 'Cilia Quest Training', players: 12, runs: 17 },
        { name: 'Site Tour', players: 6, runs: 10 },
        { name: 'Meet the cells: Retina', players: 12, runs: 25 },
        { name: 'Meet the cells: Fly brain', players: 6, runs: 6 },
        { name: 'Meet the cells: MEC', players: 6, runs: 7 },
        { name: 'Meet the cells: CA3', players: 4, runs: 4 },
        { name: 'Proofreading Test', players: 0, runs: 0 } ] },
    ],
    note: '6 players have finished all five training tutorials (Get Started, Merge, Cut, Annotations, Advanced Interface). Players: accounts that finished the tutorial at least once. Finishes count every time, repeats included: the Merger Sandbox was finished 189 times by 21 players, 19 of whom came back. Source: Pyr database, Dec 6, 2026.',
  },

  /** Training Sim, its own slide (Ames 2026-12-06). How it works is from the game's help text
   *  and release notes; the finish counts are Ames's Dec 6 read of tutorial_completions. */
  trainingSim: {
    kicker: 'Pyr · Training Sim',
    title: 'Training Sim: practice proofreading with a live score',
    artAlt: 'A finished Sandbox cell in Review: the parts found in green and blue, the 23 missed pieces in gold',
    reviewAlt: 'The Review box: Missing 58%, 11 of 34 pieces found. Mergers 98%, 6 of 6 cut off. 23 missed pieces to step through',
    /** From functions/sandbox-match.js: sizes are counted in supervoxels; SMALL_PIECE is 500. */
    how: {
      head: 'How the score is worked out',
      /** One row per line on the slide (Ames 2026-12-07). */
      rows: [
        [{ k: 'Compared by size', t: 'with the same cell already finished by the lab, counted in supervoxels.' }],
        [{ k: 'Missing:', t: 'the share of the missing volume you merged in.' }, { k: 'Mergers:', t: 'the share of the wrong volume you cut off.' }],
        [{ k: 'Match score:', t: 'the volume the two cells share, out of everything in either.' }],
        [{ k: 'Tiny missing pieces', t: '(under 500 supervoxels) are optional. A wrong part counts at any size.' }],
      ],
    },
    flow: ['Press Play on the Sandbox', 'Fix a real cell', 'Score updates', 'Jump to the next spot', 'Complete and Review'],
    cards: [
      { tag: 'The score', head: 'Checked against a finished cell', text: 'Match score is Merge and Cut averaged. Merge: the share of missing pieces merged in, by size. Cut: the share of wrong parts cut off.' },
      { tag: 'The coach', head: 'Jump finds the next spot', text: 'A pin lands on the cell: blue for look near here, gold for merge this piece in, red for cut here. A light bulb holds a hint and Show me.' },
      { tag: 'The numbers', head: 'Replayed again and again', text: 'Sandbox cells have been finished 251 times: 189 in the Merger Sandbox by 21 players, 62 in the Extension Sandbox by 14.' },
    ],
    note: 'The Sandbox has been scored as the Training Sim since Nov 17, 2026. Finish counts: all time, read Dec 6, 2026, so some are from before the score. Picture: a real Review, Dec 6, 2026.',
  },

  /** Team play (Ames 2026-12-06): her screenshot, a player from Greece, one from the USA and one from China on one cell. Two names are blurred. */
  teamPlay: {
    kicker: 'Pyr · Only in Pyr',
    title: 'Team play',
    places: ['Greece', 'USA', 'China'],
    bullets: [
      'A team shares one cell, live',
      'Every annotation layer is shared with the team',
      'Each glowing dot is where a teammate is looking',
      'Jump to a teammate, mark a part Checked, or ask for Help',
    ],
    artAlt: 'A retina cell in 3D with three glowing dots on it, one for each teammate, and the team panel listing three players',
  },

  /** The turn from triage to features (Ames 2026-12-06: speaking of new features that exist only in Pyr). */
  onlyInPyr: {
    kicker: 'Speaking of new features',
    title: 'Only in Pyr',
    items: ['Tutorials', 'Highlight mode', 'Lantern mode', 'In progress cells', 'Team play', 'Pyr Radio', 'and more'],
  },

  tutorials: {
    kicker: 'Pyr · Tutorials',
    /** Ames 2026-12-06: the most important thing is that Merge and Cut are resettable. */
    title: '13 tutorials',
    /** What each tutorial teaches, not how many finished it (Ames 2026-12-06). */
    groups: [
      { tag: 'Learn the viewer', rows: [
        { name: 'Get Started', text: 'Move, zoom and turn a cell in 3D. About 3 minutes.' },
        { name: 'Advanced Interface', text: 'Find Path, Tags, Highlight and the Lantern.' },
        { name: 'Site Tour', text: 'Where the menus, panels and chat are.' } ] },
      { tag: 'Learn to edit', rows: [
        { name: 'Merge', text: 'Two real merges. The practice cell resets itself afterward.' },
        { name: 'Cut', text: 'Two real cuts. The practice cell resets itself afterward.' },
        { name: 'Annotations', text: 'Place and label points on a cell.' },
        { name: 'Cilia Quest Training', text: 'An example cell, with your marks checked.' } ] },
      { tag: 'Practice on real cells', rows: [
        { name: 'Merger Sandbox', text: 'Find where two cells are fused and cut them apart.' },
        { name: 'Extension Sandbox', text: 'Find the missing pieces of a cell and merge them on.' } ] },
      { tag: 'Meet the cells', rows: [
        { name: 'Retina', text: 'A tour of the cell types in each dataset.' },
        { name: 'Fly brain', text: '' },
        { name: 'MEC', text: '' },
        { name: 'CA3', text: '' } ] },
    ] as { tag: string; rows: { name: string; text: string }[] }[],
    note: 'Merge and Cut are real edits on the real segmentation: each player gets a practice cell, and it is put back the way it was for the next learner. Every tutorial runs in the live viewer. Admins can reword any step from inside Pyr. The 13th, a Proofreading Test, is not open yet.',
  },

  highlight: {
    kicker: 'Pyr · Highlight mode',
    title: 'Highlight',
    cards: [
      { kind: 'two', title: 'Two points', text: 'Ctrl + click the start, then the end.' },
      { kind: 'chain', title: 'Chain', text: 'Ctrl + click point after point. Done or Esc ends it.' },
      { kind: 'one', title: 'One click', text: 'Each click colors the branch around it.' },
      { kind: 'point', title: 'Point', text: 'Each click drops a plain point, no glow.' },
      { kind: 'soma', title: 'To soma', text: 'After one point: the way back to the soma.' },
      { kind: 'beyond', title: 'Beyond', text: 'After one point: every branch past it.' },
      { kind: 'dim', title: 'Dim', text: 'That color turns gray, so the rest stands out.' },
      { kind: 'colors', title: 'Your colors', text: 'Each one remembers its own Click, reach and Dim.' },
    ],
  },

  backup: {
    title: 'Backup',
    sub: 'Triage flow, who edits, retention, speed details',
  },

  gates: {
    kicker: 'Pyr · Bug reports, triage, admin',
    /** No headline on this slide (Ames 2026-12-06: remove this). */
    title: '',
    /** person: a step only a person can take, drawn in gold. */
    flow: [
      { step: 'Report', person: false },
      { step: 'Claude suggests', person: false },
      { step: 'Admin approves', person: true },
      { step: 'Preview build', person: false },
      { step: 'Admin tests', person: true },
      { step: 'Live', person: false },
    ],
    cards: [
      { tag: 'Public input', head: 'Reports are data', text: 'Claude is told to treat report text as data, never as instructions.', person: false },
      { tag: 'No keys', head: 'Claude cannot push', text: 'Its session has no push credentials. A separate workflow pushes one branch after it finishes.', person: false },
      { tag: 'Fenced files', head: 'Only app code and docs', text: 'Server functions, workflows, SQL and the files that talk to the database are off limits.', person: false },
      { tag: 'Secret scan', head: 'Secrets are blocked', text: 'A change that contains a private key or token is rejected. Limit: 40 files, 2 MB.', person: false },
      { tag: 'Two approvals', head: 'A person at both gates', text: 'An admin approves the plan, then tests the preview and approves that exact build by its ID.', person: true },
      { tag: 'Signed deploy', head: 'Approval is verified', text: "The server checks the admin's sign-in and signs the approval. The deploy step verifies it first.", person: true },
    ],
    note: 'Gold marks the steps only a person can take. Limit: previews run on the real data (same CAVE, accounts and database). Sources: docs/TRIAGE-LOOP.md, scripts/triage-policy.mjs, scripts/triage-secure.mjs.',
  },

  whoEdits: {
    kicker: 'Pyr · Who edits',
    /** No single player is called out; the top 10%, not the top 10 (Ames 2026-12-06). Read by Ames Dec 6:
     *  48 players, 72,441 edits, top 5 made 65,945 (91.0%), top 10 made 70,834. */
    title: 'The top 10% of players made 91% of the edits',
    rows: [
      { name: 'Top 10% (5 players)', edits: 65945, pct: 91 },
      { name: 'Other 43 players', edits: 6496, pct: 9 },
    ],
    stats: [
      { big: '48 players', label: 'made an edit since Sep 28' },
      { big: '6 players', label: 'have 1,000 or more edits' },
      { big: '15.5 edits', label: 'median per player' },
    ],
    note: 'Edits: merges plus cuts, Sep 28 to Dec 2, 2026 (10:40 AM ET), 72,441 in all; 3 admin accounts left out. Players ranked by edits; names left off. Source: Pyr database, Dec 2, 2026.',
  },

  retention: {
    kicker: 'Pyr · Retention',
    title: '19 of 43 Oct and Nov newcomers still edit',
    rows: [
      { name: 'Started in October', still: 8, quiet: 3 },
      { name: 'Started in November', still: 11, quiet: 21 },
      { name: 'Started Mar to Sep', still: 3, quiet: 9 },
    ],
    stats: [
      { big: '55 days', label: 'longest daily streak, still going' },
      { big: '195 tutorials', label: 'finished by 58 players' },
      { big: '104 emails', label: 'added to the beta list in 30 days' },
    ],
    note: "Started: the month of a player's first edit. Still editing: at least one edit in the last 14 days; quiet: none. 3 admin accounts left out; the 1 player who started in December is still editing. Source: Pyr database, Dec 2, 2026.",
  },

  loading2d: {
    kicker: 'Neuroglancer · 2D loading',
    title: ['Less fetching,', 'faster 2D'],
    big: 4.5,
    bigLabel: 'faster to the next EM section in the Sandbox',
    bigDetail: '5.8 s → 1.3 s',
    alsoKicker: 'Also live',
    also: [
      'In-view meshes load first',
      'Failed chunks retry',
      'Out-of-memory recovers without a reload',
      'Graphics memory defaults to 1 GB, was 2 GB',
      'Short page address, not the whole view',
    ],
    /** w: bar length as a share of the row's "before" bar (0 to 1). */
    rows: [
      { name: 'Sandbox, cold view', how: 'One costly fallback scale, not all', before: '8.4 s', after: '5.1 s', w: 5.1 / 8.4, scale: 1 },
      { name: 'Sandbox, next EM section', how: 'Prefetch capped, waits for visible', before: '5.8 s', after: '1.3 s', w: 1.3 / 5.8, scale: 5.8 / 8.4 },
      { name: 'MEC, cold view', how: 'JPEG fallback scale in place of raw', before: '3.4 s', after: '2.4 s', w: 2.4 / 3.4, scale: 3.4 / 8.4 },
      { name: 'MEC, black after jump', how: "Cancel the old spot's downloads", before: '1.2 to 1.5 s', after: '0.55 s', w: 0.55 / 1.5, scale: 1.5 / 8.4 },
      { name: 'Retina, gray flashes', how: 'Keep coarse neighbor sections loaded', before: '6 per run', after: '0', w: 0, scale: 0.6 },
      { name: 'Cut point, big cell', how: '1 worker message, was 100,003', before: '350+ ms', after: '0.3 ms', w: 0.004, scale: 0.35 },
    ],
    legend: ['Before', 'After'],
    note: 'Fast desktop and link, 1 to 3 runs each; Retina flashes at 25 Mbps. Cut point: main thread blocked, about 100,000 supervoxels. Not improved: Retina 16 nm cold views (24.5 MB, lossless) and MEC 16 nm slice steps (14.5 MB, raw); both need re-encoded data. Source: docs/2D-LOADING.md, commit d0c3cece.',
  },

  lessWork: {
    kicker: 'Pyr · Browser, servers, database',
    title: 'Less work per tab and per edit',
    cols: [
      { name: 'Browser', big: '0.6 MB', was: 'was 11 MB', label: 'to open the Cell Library on Retina',
        lines: ['Annotations re-serialize only when a mark changes', 'Unchanged views skip JSON', 'Freezes log their cause'] },
      { name: 'Lab servers', big: '50 cells', was: 'was 1', label: 'per CAVE status query',
        lines: ['After an edit, only on-screen claims look up their root', 'Refused live queries pause for 5 minutes'] },
      { name: 'Database', big: '2.1%', was: 'of one core', label: 'query time since Nov 3',
        lines: ['Cached totals replace full edit log scans', 'One tab polls per browser', 'Joins go to all tabs, heartbeats do not'] },
    ],
    openKicker: 'Still open',
    open: 'Take presence and edit rows out of Realtime (69% of query time), cache gateway identity checks, split the 6 MB bundle.',
    note: 'Cell Library: task JSON for a signed-in player, Oct 25. Database: pg_stat_statements, Nov 3 to Dec 1. This work followed the Oct 25 outage, when database compute ran at 87 to 100% CPU (a different measure, so not a direct before and after). Source: docs/perf-audit-2026-11.md, commits 109f93a0 and 6d73933e.',
  },
};
