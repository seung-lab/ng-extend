#!/usr/bin/env node
// Cross-platform production build with all config defines.
// Equivalent to the bash build command in the CI workflow.

const { execFileSync } = require('child_process');
const fs = require('fs');

const defines = {
  CONFIG:           'config/ng-extend.json',
  STATE_SERVERS:    'config/state_servers.json',
  CUSTOM_BINDINGS:  'config/custom-keybinds.json',
  DATASETS:         'config/datastack-dataset.json',
  DEFAULT_SETTINGS: 'config/default-settings.json',
};

const args = ['./node_modules/neuroglancer/config/esbuild-cli.js', '--config=min', '--no-typecheck'];

for (const [name, file] of Object.entries(defines)) {
  const content = fs.readFileSync(file, 'utf8').replace(/\s+/g, '');
  args.push('--define', `${name}=${content}`);
}

// Build stamp — recorded on every client error report so a crash can be traced
// back to the exact deploy that introduced it.
try {
  const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  args.push('--define', `NGE_BUILD=${JSON.stringify(sha)}`);
} catch {
  // Not a git checkout — build stamp is optional, the guarded typeof in
  // main.ts handles the identifier being left undefined.
}

// ── Dataset selection ────────────────────────────────────────────────────────
// DATASET env var selects which dataset to embed as the default state.
//   node scripts/build-prod.js                         → minnie65
//   DATASET=pinky node scripts/build-prod.js           → pinky
//   DATASET=flywire_sandbox node scripts/build-prod.js → FlyWire sandbox
const DATASET = process.env.DATASET || 'pinky_sandbox';

const DATASETS_CONFIG = {
  minnie65: {
    dimensions: { x: [8e-9, 'm'], y: [8e-9, 'm'], z: [4e-8, 'm'] },
    position: [120320, 103936, 21360],
    crossSectionScale: 5,
    projectionScale: 30000,
    layers: [
      {
        type: 'image',
        source: 'precomputed://https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/minnie/minnie65/em',
        name: 'em',
      },
      {
        type: 'segmentation',
        source: {
          url: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/minnie65_public_v117',
          subsources: { default: true, mesh: true, graph: true },
          enableDefaultSubsources: true,
        },
        name: 'minnie65_public',
        segments: [
          '864691135445639570',
          '864691135158265390',
          '864691135697404831',
          '864691136239802390',
          '864691135213953920',
          '864691135158296972',
          '864691134884741468',
          '864691135697405836',
          '864691135158267390',
          '864691136239803118',
          '864691135158265120',
        ],
      },
    ],
  },
  flywire_sandbox: {
    dimensions: { x: [4e-9, 'm'], y: [4e-9, 'm'], z: [4e-8, 'm'] },
    position: [108360, 42086, 3279],
    crossSectionScale: 8,
    projectionScale: 2230,
    layers: [
      {
        type: 'image',
        source: 'precomputed://gs://microns-seunglab/drosophila_v0/alignment/image_rechunked',
        name: 'fafb-em',
      },
      {
        type: 'segmentation',
        source: {
          url: 'graphene://middleauth+https://prodv1.flywire-daf.com/segmentation/1.0/fly_v26',
          subsources: { default: true, mesh: true, graph: true },
          enableDefaultSubsources: true,
        },
        name: 'fly_v26',
      },
    ],
  },
  pinky_sandbox: {
    dimensions: { x: [4e-9, 'm'], y: [4e-9, 'm'], z: [4e-8, 'm'] },
    position: [73631, 63170, 344],
    crossSectionScale: 1.1,
    projectionScale: 10800,
    layers: [
      {
        type: 'image',
        source: 'precomputed://https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/pinky/em',
        name: 'img',
      },
      {
        type: 'segmentation',
        source: {
          url: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/pinky_nf_v2',
          subsources: { default: true, mesh: true, graph: true },
          enableDefaultSubsources: true,
        },
        name: 'pinky_nf_v2',
      },
    ],
  },
  // Retina (EyeWire II), for headless tests of retina only features such as
  // the Cell Library's Quests tab (2026-10-12). Layers as in src/datasets.ts;
  // the position is a starburst amacrine cell's soma from the Cilia sheet.
  stroeh_mouse_retina: {
    dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] },
    position: [37166, 16688, 1973],
    crossSectionScale: 2,
    projectionScale: 30000,
    layers: [
      {
        type: 'image',
        source: 'precomputed://gs://stroeh_sem_mouse_retina2/image/v2',
        name: 'em',
      },
      {
        type: 'segmentation',
        source: {
          url: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina',
          subsources: { default: true, mesh: true, graph: true },
          enableDefaultSubsources: true,
        },
        name: 'stroeh_mouse_retina',
      },
    ],
  },
  pni_mec: {
    dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4.5e-8, 'm'] },
    position: [158487, 128036, 5061],
    crossSectionScale: 2,
    projectionScale: 30000,
    layers: [
      {
        type: 'image',
        source: 'precomputed://https://c10s.pni.princeton.edu/mec_alignment_2025-09/alignment/img/v2',
        name: 'img',
      },
      {
        type: 'segmentation',
        source: {
          url: 'graphene://middleauth+https://hc.himc-cave.com/segmentation/table/pni_mec',
          subsources: {
            default: true,
            mesh: true,
            graph: true,
          },
          enableDefaultSubsources: true,
        },
        name: 'pni_mec',
      },
    ],
  },
};

const dataset = DATASETS_CONFIG[DATASET];
if (!dataset) {
  console.error(`Unknown DATASET="${DATASET}". Use: ${Object.keys(DATASETS_CONFIG).join(', ')}`);
  process.exit(1);
}

console.log(`Building with dataset: ${DATASET}`);

const state = JSON.stringify({
  dimensions: dataset.dimensions,
  position: dataset.position,
  crossSectionScale: dataset.crossSectionScale,
  projectionScale: dataset.projectionScale,
  projectionOrientation: [0, 0, 0, 1],
  layers: dataset.layers,
  layout: 'xy-3d',
});
args.push('--define', `NEUROGLANCER_DEFAULT_STATE_FRAGMENT=${JSON.stringify(state)}`);

console.log('Running esbuild...');
execFileSync(process.execPath, args, { stdio: 'inherit' });

// ── Copy badge center-art PNGs into build output ────────────────────────────
const path = require('path');
const BADGE_ART = path.join(__dirname, '..', 'static', 'badges', 'pyr', 'center-art');
// esbuild --config=min outputs to dist/min
const OUT_DIR = path.join(__dirname, '..', 'dist', 'min', 'center-art');

// 'loyalty' is copied only while LOYALTY_ENABLED is true (src/widgets/badge_definitions.ts).
for (const track of ['building', 'exploration', 'loyalty', 'quests', 'legacy-building', 'legacy-exploration']) {
  const srcDir = path.join(BADGE_ART, track);
  const destDir = path.join(OUT_DIR, track);
  if (fs.existsSync(srcDir)) {
    fs.mkdirSync(destDir, { recursive: true });
    for (const file of fs.readdirSync(srcDir)) {
      if (file.endsWith('.png')) {
        fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
      }
    }
    console.log(`Copied ${track} badge art to ${destDir}`);
  }
}

// ── Copy standalone HTML pages (CAVE table viewer, etc.) ────────────────────
const STATIC_DIR = path.join(__dirname, '..', 'static');
const DIST_MIN = path.join(__dirname, '..', 'dist', 'min');
for (const file of fs.readdirSync(STATIC_DIR)) {
  // changelog.json: what changed, for players (the New version ready notice reads it).
  if (file.endsWith('.html') || file === 'changelog.json') {
    fs.copyFileSync(path.join(STATIC_DIR, file), path.join(DIST_MIN, file));
    console.log(`Copied ${file} to ${DIST_MIN}`);
  }
}
// Pictures that notifications point at by address, so they need a fixed one:
// static/notes/x.jpg is served at /notes/x.jpg.
const NOTES_DIR = path.join(STATIC_DIR, 'notes');
if (fs.existsSync(NOTES_DIR)) {
  fs.mkdirSync(path.join(DIST_MIN, 'notes'), { recursive: true });
  for (const file of fs.readdirSync(NOTES_DIR)) fs.copyFileSync(path.join(NOTES_DIR, file), path.join(DIST_MIN, 'notes', file));
}

// ── Copy the Hunt's medals (the art of its gold, silver and bronze
// Achievements: functions/hunts.js points special_badges at <site>/hunt/). ──
const HUNT_DIR = path.join(STATIC_DIR, 'hunt');
if (fs.existsSync(HUNT_DIR)) {
  const dest = path.join(DIST_MIN, 'hunt');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(HUNT_DIR)) {
    if (/\.(svg|png|jpg)$/.test(file)) fs.copyFileSync(path.join(HUNT_DIR, file), path.join(dest, file));
  }
  console.log(`Copied the Hunt's medals to ${dest}`);
}

// ── Copy the Halloween models (the ghost in Lantern mode: src/util/spooky.ts) ──
// Fetched by the game only when it is needed, so they are files, not part of
// the bundle.
const HALLOWEEN_DIR = path.join(STATIC_DIR, 'halloween');
if (fs.existsSync(HALLOWEEN_DIR)) {
  const dest = path.join(DIST_MIN, 'halloween');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(HALLOWEEN_DIR)) {
    if (file.endsWith('.glb')) fs.copyFileSync(path.join(HALLOWEEN_DIR, file), path.join(dest, file));
  }
  console.log(`Copied the Halloween models to ${dest}`);
}
// ── Copy the holiday models (the wreath and candy canes on the lit neuron) ──
const HOLIDAYS_DIR = path.join(STATIC_DIR, 'holidays');
if (fs.existsSync(HOLIDAYS_DIR)) {
  const dest = path.join(DIST_MIN, 'holidays');
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(HOLIDAYS_DIR, dest, { recursive: true });  // the models, and the big tree's own folder
  console.log(`Copied the holiday models to ${dest}`);
}
// ── Copy the Thanksgiving turkey (src/util/turkey.ts): three.js and the model,
// fetched only in Thanksgiving week.
const THANKSGIVING_DIR = path.join(STATIC_DIR, 'thanksgiving');
if (fs.existsSync(THANKSGIVING_DIR)) {
  const dest = path.join(DIST_MIN, 'thanksgiving');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(THANKSGIVING_DIR)) fs.copyFileSync(path.join(THANKSGIVING_DIR, file), path.join(dest, file));
  console.log(`Copied the Thanksgiving turkey to ${dest}`);
}
// ── Copy the new player intro's Starship (src/util/starship.ts): the model
// and its route through the Sandbox cell, fetched only when it flies.
const INTRO_DIR = path.join(STATIC_DIR, 'intro');
if (fs.existsSync(INTRO_DIR)) {
  const dest = path.join(DIST_MIN, 'intro');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(INTRO_DIR)) {
    if (/\.(glb|json|png)$/.test(file)) fs.copyFileSync(path.join(INTRO_DIR, file), path.join(dest, file));
  }
  console.log(`Copied the Starship to ${dest}`);
}
// ── Copy the Signal Controller's assets (src/util/signal_controller.ts): the
// circuit it plays on (the real MICrONS cells, synapses and axon paths, built
// by scripts/signal-circuit.py) and its score (score.mp3, Ames's
// "Bioluminescent Sparks"), fetched when it starts.
const SIGNAL_DIR = path.join(STATIC_DIR, 'signal');
if (fs.existsSync(SIGNAL_DIR)) {
  const dest = path.join(DIST_MIN, 'signal');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(SIGNAL_DIR)) {
    if (/\.(json|mp3)$/.test(file)) fs.copyFileSync(path.join(SIGNAL_DIR, file), path.join(dest, file));
  }
  console.log(`Copied the Signal Controller circuit and score to ${dest}`);
}
// ── Copy the mini volume (Get Started page 2 shows it in a frame: a block of
// EM, its slices, then the neuron). A page with its own data files.
const MINI_VOLUME_DIR = path.join(STATIC_DIR, 'mini-volume');
if (fs.existsSync(MINI_VOLUME_DIR)) {
  const dest = path.join(DIST_MIN, 'mini-volume');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(MINI_VOLUME_DIR)) fs.copyFileSync(path.join(MINI_VOLUME_DIR, file), path.join(dest, file));
  console.log(`Copied the mini volume to ${dest}`);
}
const SFX_DIR = path.join(STATIC_DIR, 'sfx');
if (fs.existsSync(SFX_DIR)) {
  const dest = path.join(DIST_MIN, 'sfx');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(SFX_DIR)) {
    if (file.endsWith('.mp3')) fs.copyFileSync(path.join(SFX_DIR, file), path.join(dest, file));
  }
  console.log(`Copied the sound effects to ${dest}`);
}

// ── Stamp bundle URLs with a build version ──────────────────────────────────
// The App Engine edge caches every path for 10 minutes. A cache-busted page
// URL (the Pyr logo's hard refresh) used to fetch a FRESH index.html that
// still referenced plain main.bundle.js, so the edge could hand back a stale
// bundle for up to 10 more minutes. Versioned query strings make a fresh
// index pull fresh bundles immediately.
const INDEX_HTML = path.join(DIST_MIN, 'index.html');
if (fs.existsSync(INDEX_HTML)) {
  const stamp = Date.now().toString(36);
  const html = fs.readFileSync(INDEX_HTML, 'utf8')
    .replace(/src="(main\.bundle\.js)"/g, `src="$1?v=${stamp}"`)
    .replace(/href="(main\.bundle\.css)"/g, `href="$1?v=${stamp}"`);
  fs.writeFileSync(INDEX_HTML, html);
  console.log(`Stamped bundle URLs with v=${stamp}`);
}
