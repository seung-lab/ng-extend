// The Glia Quest celebration, on its own (Ames 2026-12-20). Build, then: node scripts/glia-celebration.test.cjs [shots dir]
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const DIST = path.join(__dirname, '..', 'dist', 'min'), OUT = process.argv[2] || '.'; fs.mkdirSync(OUT, { recursive: true });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, s) => { const f = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ headless: true, executablePath: 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.route(u => !/^https?:\/\/(localhost|127)/.test(String(u)), r => /fonts\.g/.test(r.request().url()) ? r.continue() : r.abort());
  await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.viewer && document.querySelector('#app').__vue_app__, null, { timeout: 120000 }); await p.waitForTimeout(6000);
  await p.evaluate(() => { const st = document.createElement('style'); st.textContent = '.nge-login-blocker,.nge-login-modal,.nge-mw-blocker,aside.nge-stt,.nge-stt-dock,.introductionStep{display:none!important}'; document.head.appendChild(st);
    window.__lit = 0; const id = setInterval(() => { const c = document.querySelector('.nge-storm'); if (!c || !c.width) return; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4000) if (d[i] > 120) n++; window.__lit = Math.max(window.__lit, n); }, 60); setTimeout(() => clearInterval(id), 12000);
    document.dispatchEvent(new CustomEvent('nge:milestone', { detail: { track: 'glia', value: 1833 } })); });
  for (let i = 0; i < 16; i++) { await p.waitForTimeout(250); await p.screenshot({ path: path.join(OUT, `c${i}.png`) }); }
  const r = await p.evaluate(() => ({ text: document.querySelector('.nge-cm')?.innerText, art: document.querySelector('.nge-cm-art')?.naturalWidth, lit: window.__lit }));
  await p.waitForTimeout(11000); const gone = await p.evaluate(() => !document.querySelector('.nge-storm'));
  const ok = /1,633\s+tagged glia\s+200\s+not glia/.test(r.text) && /all 1,833 glia/.test(r.text) && /Glia Quest\s+Achievement/.test(r.text) && r.art === 512 && r.lit > 3 && gone && !errs.some(e => !/Failed to fetch/.test(e));
  console.log(ok ? 'PASS' : 'FAIL', JSON.stringify(r), 'storm ends:', gone, errs); await b.close(); srv.close(); process.exit(ok ? 0 : 1);
})();
