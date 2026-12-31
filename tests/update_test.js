// A new release reaches a phone by itself: a phone holding version 1.0.0 (the first upload) moves to the current
// version without clearing anything; a later release shows at the next opening; without internet the stored copy opens.
// The site is served over https from this machine with a throw-away certificate, because the offline copy works on https only.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), https = require('https'), os = require('os'), assert = require('assert'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'watchra-upd-'));
const FILES = ['index.html', 'core.js', 'app.js', 'inv.js', 'sync.js', 'cloud.js', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const TYPES = { html: 'text/html', js: 'text/javascript', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png' };
const log = (...a) => console.log(...a);
function snapshot(name, from) { const d = path.join(TMP, name); fs.mkdirSync(d); from(d); return d; }

(async () => {
  // three releases: the first upload (from the repository history), the current files, and a made-up later one
  const vOld = snapshot('old', d => { for (const f of FILES) { try { fs.writeFileSync(path.join(d, f), execSync('git show a0f1a31:' + f, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { /* file not in that release */ } } });
  const vNow = snapshot('now', d => FILES.forEach(f => fs.copyFileSync(path.join(ROOT, f), path.join(d, f))));
  const vNext = snapshot('next', d => { FILES.forEach(f => fs.copyFileSync(path.join(ROOT, f), path.join(d, f))); const c = path.join(d, 'core.js'); fs.writeFileSync(c, fs.readFileSync(c, 'utf8').replace(/WR\.VERSION = '[^']+'/, "WR.VERSION = '9.9.9'")); });
  const vNextSw = snapshot('nextsw', d => { FILES.forEach(f => fs.copyFileSync(path.join(vNext, f), path.join(d, f))); const c = path.join(d, 'core.js'), s = path.join(d, 'sw.js'); fs.writeFileSync(c, fs.readFileSync(c, 'utf8').replace("'9.9.9'", "'9.9.10'")); fs.writeFileSync(s, fs.readFileSync(s, 'utf8').replace(/watchra-[0-9.]+/, 'watchra-9.9.10')); });
  assert(/watchra-1\.0\.0/.test(fs.readFileSync(path.join(vOld, 'sw.js'), 'utf8')), 'the old release must be version 1.0.0');
  execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${TMP}/k.pem -out ${TMP}/c.pem -days 1 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost"`, { stdio: 'ignore' });
  let dir = vOld, down = false;
  const web = https.createServer({ key: fs.readFileSync(TMP + '/k.pem'), cert: fs.readFileSync(TMP + '/c.pem') }, (q, r) => {
    if (down) { q.socket.destroy(); return; }
    const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(dir) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'cache-control': 'max-age=600' }); r.end(fs.readFileSync(f));   // same caching header as GitHub Pages
  });
  await new Promise(res => web.listen(0, 'localhost', res));
  const URL0 = 'https://localhost:' + web.address().port + '/';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-certificate-errors'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const version = () => page.evaluate(() => WR.VERSION), controlled = () => page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  const open = async () => { await page.goto(URL0); await page.waitForFunction(() => window.APP && APP.view); };   // one opening of the app
  const cacheNames = () => page.evaluate(() => caches.keys());
  const cacheIs = async name => { for (let i = 0; i < 80; i++) { const k = await cacheNames(); if (k.length === 1 && k[0] === name) return; await page.waitForTimeout(250); } throw new Error('stored copy did not become ' + name + ': ' + await cacheNames()); };

  // ---- a phone that installed the first release and has a patient on it
  await open(); await controlled(); assert.equal(await version(), '1.0.0');
  await page.evaluate(() => { localStorage.setItem('watchra.v1', JSON.stringify({ v: 1, settings: { pinHash: 'x', pxPerMm: 6.3 }, profile: { studyId: 'OLD-01', enrolDate: '2026-12-29', weeklyDay: 0 }, sessions: [], daily: {}, weekly: [], medlog: {}, visits: [], band: { days: {} }, stars: 3 })); });
  await open(); assert.equal(await version(), '1.0.0'); assert.deepEqual(await cacheNames(), ['watchra-1.0.0']);
  log('ok   phone holds version 1.0.0 with its stored copy and a patient record');

  // ---- the new release is published; the phone only opens the app, nothing is cleared
  dir = vNow; const NOW = require(path.join(vNow, 'core.js')).VERSION;
  await open(); const first = await version();
  await cacheIs('watchra-' + NOW);   // the new copy replaces the old in the background
  await open(); assert.equal(await version(), NOW, 'second opening after the release must show the new version');
  assert.equal(await page.evaluate(() => APP.S.profile.studyId), 'OLD-01'); assert.equal(await page.evaluate(() => APP.S.stars), 3);
  log('ok   release ' + NOW + ' published: first opening showed ' + first + ', second opening shows ' + NOW + '; the patient record is untouched');

  // ---- a later release: shown at the very next opening
  dir = vNext; await open(); assert.equal(await version(), '9.9.9');
  log('ok   a later release shows at the next opening');

  // ---- a later release while the app is open: it reloads itself on the home screen, not in the middle of a form
  await page.evaluate(() => APP.go('inv-profile')); dir = vNextSw;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await cacheIs('watchra-9.9.10'); await page.waitForTimeout(4000);
  assert.equal(await version(), '9.9.9', 'no reload while a form is open'); assert.equal(await page.evaluate(() => APP.view), 'inv-profile');
  await Promise.all([page.waitForNavigation({ timeout: 15000 }), page.evaluate(() => APP.go('home'))]);
  await page.waitForFunction(() => window.WR && WR.VERSION === '9.9.10');
  log('ok   a release that arrives while the app is open waits for the form to be left, then the app reloads itself');

  // ---- no internet: the stored copy opens, with the record
  down = true; await open(); assert.equal(await version(), '9.9.10'); assert.equal(await page.evaluate(() => APP.S.profile.studyId), 'OLD-01');
  log('ok   without internet the app opens from the copy on the phone');

  await browser.close(); web.close(); fs.rmSync(TMP, { recursive: true, force: true });
})().catch(e => { console.error('FAILED', e); process.exit(1); });
