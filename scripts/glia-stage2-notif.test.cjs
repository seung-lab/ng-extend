// The Glia Stage 2 announcement, full screen (Ames 2026-12-20). Build, then: node scripts/glia-stage2-notif.test.cjs [shots dir]
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const ROOT = path.join(__dirname, '..'), DIST = path.join(ROOT, 'dist', 'min'), OUT = process.argv[2] || '.'; fs.mkdirSync(OUT, { recursive: true });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const PIC = path.join(ROOT, 'static', 'images', 'notifications', 'glia-stage-2.png');
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = u === '/glia-stage-2.png' ? PIC : path.join(DIST, u.replace(/\/$/, '/index.html')); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
const BODY = "You sorted 1,833 glia in about two hours, incredible! Turns out some of them are very attached to each other.\n\nTime for Glia Quest 2: cut fused glia apart, remove large mergers and separate each glia. Every split glia counts as a completed cell.\n\nFor more info, check out the [blog](https://connectome.quest/blog/glia-stage-2/).\n\n[Play Glia Stage 2](#nge-play=glia-stage-2)";
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ headless: true, executablePath: 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.route(u => !/^https?:\/\/(localhost|127)/.test(String(u)), r => /fonts\.g/.test(r.request().url()) ? r.continue() : r.abort());
  await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.viewer && document.querySelector('#app').__vue_app__, null, { timeout: 120000 }); await p.waitForTimeout(6000);
  await p.evaluate(body => { const st = document.createElement('style'); st.textContent = '.nge-login-blocker,.nge-login-modal,.nge-mw-blocker,aside.nge-stt,.nge-stt-dock,.introductionStep{display:none!important}'; document.head.appendChild(st);
    // The particle trace: sample its canvas every frame, in the page, while it lives.
    window.__lit = 0; window.__traceAt = []; const t0 = performance.now();
    (function tick() { const c = document.querySelector('.nge-tk-picture canvas'); if (c && c.width) { if (!window.__traceAt.length) window.__traceAt.push(Math.round(performance.now() - t0));
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let j = 3; j < d.length; j += 28) if (d[j] > 60) k++; window.__lit = Math.max(window.__lit, k); }
      if (performance.now() - t0 < 6000) requestAnimationFrame(tick); })();
    document.dispatchEvent(new CustomEvent('nge:play-takeover', { detail: { notif: { id: -7, title: 'Now Playing in Retina: Glia Stage 2', body, image_url: '/glia-stage-2.png' } } })); }, BODY);
  for (let i = 0; i < 12; i++) { await p.waitForTimeout(250); if (await p.evaluate(() => !!document.querySelector('.nge-tk-picture canvas'))) await p.screenshot({ path: path.join(OUT, `trace${i}.png`) }); }
  await p.waitForTimeout(3500); await p.screenshot({ path: path.join(OUT, 'glia-notif.png') });
  const lit = await p.evaluate(() => window.__lit), traceAt = await p.evaluate(() => window.__traceAt);
  const traceGone = await p.evaluate(() => !document.querySelector('.nge-tk-picture canvas'));
  const r = await p.evaluate(() => ({ text: document.querySelector('.nge-tk')?.innerText, btn: document.querySelector('.nge-tk-play')?.className, pic: document.querySelector('.nge-tk-picture img')?.naturalWidth, blog: document.querySelector('.nge-tk-link')?.getAttribute('href') }));
  const ok = /Play Glia Stage 2/i.test(r.text) && !/#nge-play/.test(r.text) && /nge-tk-play--cilia/.test(r.btn) && r.pic === 1078 && r.blog === 'https://connectome.quest/blog/glia-stage-2/' && !/\]\(/.test(r.text) && lit > 5 && traceGone && !errs.some(e => !/Failed to fetch/.test(e));
  console.log(ok ? 'PASS' : 'FAIL', 'trace lit', lit, 'at', traceAt, 'gone', traceGone, JSON.stringify(r), errs); await b.close(); srv.close(); process.exit(ok ? 0 : 1);
})();
