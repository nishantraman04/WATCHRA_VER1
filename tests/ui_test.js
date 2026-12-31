// End-to-end run of the app in a phone-sized Chrome: enrol, calibrate, task, weekly report, visit, band import, workbook.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), assert = require('assert');
const WR = require('../core.js');
const URL0 = 'http://127.0.0.1:8765/index.html', OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
// The sample band file must carry today's date (India time), so it is written afresh for every run.
(function writeBandSample() {
  const d = new Date(Date.now() + 19800e3), D = d.toISOString().slice(0, 10), Y = +D.slice(0, 4), M = +D.slice(5, 7), DD = +D.slice(8, 10);
  const iso = x => x.toISOString().replace('.000', ''), base = Date.UTC(Y, M - 1, DD) - 19800e3, date = { year: Y, month: M, day: DD };
  const step = (h, m, c) => ({ dataSource: { recordingMethod: 'PASSIVELY_MEASURED', device: { displayName: 'Inspire 3' }, platform: 'FITBIT' }, steps: { interval: { startTime: iso(new Date(base + (h * 60 + m) * 6e4)), startUtcOffset: '19800s', endTime: iso(new Date(base + (h * 60 + m + 1) * 6e4)), endUtcOffset: '19800s' }, count: String(c) } });
  const s = base - 60 * 6e4, e = base + 370 * 6e4, stg = (a, b, t) => ({ startTime: iso(new Date(s + a * 6e4)), endTime: iso(new Date(s + b * 6e4)), type: t });
  const pts = [step(6, 12, 4), step(6, 20, 9), step(6, 24, 15), step(6, 25, 40), step(6, 26, 60), step(7, 30, 100), step(15, 0, 772),
    { sleep: { interval: { startTime: iso(new Date(s)), startUtcOffset: '19800s', endTime: iso(new Date(e)), endUtcOffset: '19800s' }, type: 'STAGES', stages: [stg(0, 120, 'LIGHT'), stg(120, 125, 'AWAKE'), stg(125, 300, 'DEEP'), stg(300, 312, 'AWAKE'), stg(312, 430, 'REM')], summary: { minutesAsleep: '413', minutesAwake: '17' }, metadata: { mainSleep: true, stagesStatus: 'SUCCEEDED' } } },
    { dailyRestingHeartRate: { date, beatsPerMinute: '71' } }, { dailyHeartRateVariability: { date, averageHeartRateVariabilityMilliseconds: 31.2 } },
    { dailySleepTemperatureDerivations: { date, nightlyTemperatureCelsius: 34.12, baselineTemperatureCelsius: 33.95, relativeNightlyStddev30dCelsius: 0.23 } }];
  for (let m = -60; m < 600; m++) pts.push({ heartRate: { sampleTime: { physicalTime: iso(new Date(base + m * 6e4)), utcOffset: '19800s' }, beatsPerMinute: String(m < 370 ? 58 : 84) } });
  fs.writeFileSync(path.join(__dirname, 'band_api_sample.json'), JSON.stringify({ dataPoints: pts }));
})();
const log = (...a) => console.log(...a);
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, acceptDownloads: true, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // The server link is not part of this run: the Firebase modules are answered by the test stand-ins and nobody signs in.
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(__dirname, 'fake_firebase', r.request().url().split('/').pop()), 'utf8') }));
  await page.goto(URL0); await page.click('#w-demo'); await page.waitForSelector('#btnEnrol');
  await page.screenshot({ path: OUT + '/01_welcome.png' });

  // ---- enrol
  const pin = async () => { for (const k of ['1', '2', '3', '4']) await page.click(`#modal [data-k="${k}"]`); await page.waitForTimeout(250); };
  await page.click('#btnEnrol'); await pin(); await pin();
  await page.waitForSelector('#f-studyId');
  await page.fill('#f-studyId', 'WR-TEST'); await page.fill('#f-consentDate', '2026-12-29'); await page.fill('#f-age', '44');
  await page.selectOption('#f-sex', 'Female'); await page.selectOption('#f-hand', 'Right'); await page.selectOption('#f-enrich', { index: 1 });
  await page.fill('#f-mtxDose', '15'); await page.selectOption('#f-mtxDay', String(new Date().getDay())); await page.selectOption('#f-weeklyDay', String(new Date().getDay()));
  await page.fill('#f-pred', '5'); await page.selectOption('#f-occupation', { index: 3 });
  await page.screenshot({ path: OUT + '/02_enrol.png' });
  await page.click('#profileSave');
  await page.waitForSelector('#calBar');
  // 6.3 px per mm => 340 px bar
  await page.evaluate(() => { const r = document.getElementById('calRange'); r.value = 340; r.dispatchEvent(new Event('input')); });
  await page.screenshot({ path: OUT + '/03_calibrate.png' });
  await page.click('#calSave');
  await page.waitForSelector('#card-am');
  let st = await page.evaluate(() => APP.S);
  assert.equal(st.profile.studyId, 'WR-TEST'); assert(Math.abs(st.settings.pxPerMm - 340 / 53.98) < 0.01); assert(st.settings.pinHash);
  log('ok   enrolment, PIN and screen size', st.settings.pxPerMm);

  // ---- task (real timing, as a patient would see it)
  await page.evaluate(() => { APP.S.settings.anyTime = true; APP.save(); APP.render(); APP.fixedDigits = '4821390576'; });
  await page.waitForSelector('#toast', { state: 'detached' });
  await page.screenshot({ path: OUT + '/04_home.png' });
  await page.click('#start-am'); await page.waitForSelector('#taskGo');
  await page.screenshot({ path: OUT + '/05_task_intro.png' });
  await page.click('#taskGo');
  await page.waitForSelector('.tgt'); await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/06_task_tap_countdown.png' });
  await page.waitForSelector('#countdown', { state: 'detached' });
  const P = st.settings.pxPerMm;
  const centre = async sel => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const tg = page.locator('.tgt'); const bA = await tg.nth(0).boundingBox(), bB = await tg.nth(1).boundingBox();
  const sepMm = ((bB.x + bB.width / 2) - (bA.x + bA.width / 2)) / P, diaMm = bA.width / P;
  assert(Math.abs(sepMm - 40) < 0.2 && Math.abs(diaMm - 12) < 0.2, 'tap geometry in mm: ' + sepMm + ' ' + diaMm);
  let n = 0; const tEnd = Date.now() + 7300;
  while (Date.now() < tEnd) { const b = n % 2 ? bB : bA; await page.touchscreen.tap(b.x + b.width / 2 + 3, b.y + b.height / 2 - 2); n++; if (n === 6) await page.screenshot({ path: OUT + '/07_task_tap.png' }); await page.waitForTimeout(140); }
  // drag
  await page.waitForSelector('.disc'); await page.waitForSelector('#countdown', { state: 'detached' });
  const ring = await page.locator('.ring').boundingBox();
  for (let s = 0; s < 3; s++) {
    await page.waitForTimeout(600);
    const d = await page.locator('.disc').boundingBox(); const x0 = d.x + d.width / 2, y0 = d.y + d.height / 2, x1 = ring.x + ring.width / 2, y1 = ring.y + ring.height / 2;
    if (s === 0) assert(Math.abs((y0 - y1) / P - 60) < 0.3, 'drag track 60 mm: ' + (y0 - y1) / P);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(x0 + (i < 12 ? Math.sin(i) * 6 : 0), y0 + (y1 - y0) * i / 12); await page.waitForTimeout(25); if (s === 1 && i === 6) await page.screenshot({ path: OUT + '/08_task_drag.png' }); }
    await page.mouse.up();
  }
  // type, with one wrong key and a correction
  await page.waitForSelector('#typePad'); await page.waitForSelector('#countdown', { state: 'detached' });
  const key = async k => { const b = await page.locator(`#typePad [data-k="${k}"]`).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(110); };
  const kb = await page.locator('#typePad [data-k="5"]').boundingBox(); assert(Math.abs(kb.width / P - 15) < 0.2, 'key width mm ' + kb.width / P);
  for (const k of ['4', '8', '2', '1', '9']) await key(k);
  await page.screenshot({ path: OUT + '/09_task_type.png' });
  await key('B'); for (const k of ['3', '9', '0', '5', '7', '6']) await key(k);
  await page.waitForSelector('#taskDone'); await page.screenshot({ path: OUT + '/10_task_done.png' });
  await page.click('#taskDone'); await page.waitForSelector('#card-am.done');
  st = await page.evaluate(() => APP.S); const ses = st.sessions[0];
  log('     session read-outs', JSON.stringify(ses.m));
  assert.equal(st.sessions.length, 1); assert.equal(ses.slot, 'am'); assert(ses.m.tap_n_correct >= 20 && ses.m.tap_n_correct === n, 'taps ' + ses.m.tap_n_correct + ' of ' + n);
  assert(Math.abs(ses.m.tap_dist_mean_mm - Math.hypot(3, 2) / P) < 0.15, 'tap distance mm'); assert.equal(ses.m.drag_n, 3); assert(ses.m.drag_dev_max_mm > 0.5 && ses.m.drag_dev_max_mm < 1.2, 'drag dev ' + ses.m.drag_dev_max_mm);
  assert.equal(ses.m.type_complete, 1); assert.equal(ses.m.type_wrong, 1); assert.equal(ses.m.type_corrections, 1); assert.equal(ses.calibrated, 1); assert.equal(st.stars, 1); assert(st.daily[ses.date].wake);
  log('ok   timed task: geometry in mm, tap, drag and type read-outs');

  // ---- stop button and practice leave nothing behind
  await page.evaluate(() => { APP.fast = true; });
  await page.click('#btnPractice'); await page.waitForSelector('#taskGo'); await page.click('#taskStop'); await page.waitForSelector('#stage', { state: 'detached' });
  assert.equal((await page.evaluate(() => APP.S.sessions.length)), 1); log('ok   stop leaves no record');

  // ---- afternoon session in fast mode, then the stiffness question
  await page.click('#start-pm'); await page.click('#taskGo');
  await page.waitForSelector('#countdown', { state: 'detached' });
  for (let i = 0; i < 6; i++) { const b = i % 2 ? bB : bA; await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(60); }
  await page.waitForSelector('.disc'); await page.waitForSelector('#countdown', { state: 'detached' });
  for (let s = 0; s < 3; s++) { await page.waitForTimeout(120); const d = await page.locator('.disc').boundingBox(); const x0 = d.x + d.width / 2, y0 = d.y + d.height / 2, y1 = ring.y + ring.height / 2; await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x0, (y0 + y1) / 2); if (s === 2) { await page.mouse.up(); await page.mouse.move(x0, (y0 + y1) / 2); await page.mouse.down(); } await page.mouse.move(x0, y1, { steps: 4 }); await page.mouse.up(); }
  await page.waitForSelector('#typePad'); await page.waitForSelector('#countdown', { state: 'detached' });
  for (const k of '4821390576') await key(k);
  await page.click('#taskDone');
  await page.waitForSelector('#modal'); await page.screenshot({ path: OUT + '/11_stiffness.png' });
  await page.click('#modal .btn >> nth=3'); await page.waitForSelector('#modal', { state: 'detached' });
  st = await page.evaluate(() => APP.S);
  assert.equal(st.sessions.length, 2); assert.equal(st.sessions[1].m.drag_lifts, 1); assert.equal(st.daily[ses.date].ems, 3);
  log('ok   afternoon task, finger lift counted, stiffness answer stored');

  // ---- methotrexate one-tap log and weekly report
  await page.click('#mtx-taken'); await page.waitForSelector('#card-mtx.done');
  await page.click('#start-weekly');
  await page.click('#w-flare-0'); await page.click('#w-flareSev-6'); await page.screenshot({ path: OUT + '/12_weekly_flare.png' }); await page.click('#w-next');
  await page.click('#w-pain-6'); await page.click('#w-stiff-7'); await page.click('#w-fatigue-4'); await page.screenshot({ path: OUT + '/13_weekly_ratings.png', fullPage: true }); await page.click('#w-next');
  await page.click('#w-func-5'); await page.click('#w-part-3'); await page.click('#w-next');
  await page.click('#w-tender-R_wrist'); await page.click('#w-tender-R_MCP2'); await page.click('#w-tender-R_MCP3'); await page.click('#w-tender-side-L'); await page.click('#w-tender-L_wrist');
  await page.click('#w-tender-side-R'); await page.screenshot({ path: OUT + '/14_weekly_joints.png', fullPage: true }); await page.click('#w-next');
  await page.click('#w-swollen-R_wrist'); await page.click('#w-next');
  const days = await page.locator('[id^="w-day-2"]').count(); assert.equal(days, 7);
  await page.locator('[id^="w-day-2"]').nth(5).click(); await page.click('#w-worstPain-8'); await page.click('#w-when-0'); await page.screenshot({ path: OUT + '/15_weekly_worstday.png', fullPage: true }); await page.click('#w-next');
  assert.equal(await page.locator('#w-mtx-0.on').count(), 1, 'methotrexate prefilled from the dose-day log');
  await page.click('#w-folic-0'); await page.click('#w-steroidUp-1'); await page.click('#w-nsaid-2'); await page.screenshot({ path: OUT + '/16_weekly_medicines.png', fullPage: true }); await page.click('#w-next');
  await page.screenshot({ path: OUT + '/17a_weekly_photo_empty.png', fullPage: true });
  await page.setInputFiles('#w-photo-R', path.join(__dirname, 'hand_test.jpg')); await page.waitForSelector('#w-hand-R img.ph');
  await page.setInputFiles('#w-photo-L', path.join(__dirname, 'hand_test.jpg')); await page.waitForSelector('#w-hand-L img.ph'); await page.screenshot({ path: OUT + '/17_weekly_photo.png', fullPage: true });
  await page.click('#w-next'); await page.waitForSelector('#modal'); await page.click('#modal .btn'); await page.waitForSelector('#card-am');
  st = await page.evaluate(() => APP.S); const w = st.weekly[0];
  assert.equal(w.flare, 1); assert.equal(w.pain, 6); assert.deepEqual(w.tender.sort(), ['L_wrist', 'R_MCP2', 'R_MCP3', 'R_wrist']); assert.deepEqual(w.swollen, ['R_wrist']); assert.equal(w.worstPain, 8); assert.equal(w.mtx, 'on_time'); assert.equal(w.nsaidDays, 2); assert.equal(w.photoR, 'hand_R_' + w.date); assert.equal(w.photoL, 'hand_L_' + w.date); assert.equal(w.photoId, undefined);
  assert.equal(await page.locator('#card-weekly').count(), 0);
  log('ok   weekly report: flare, ratings, joint map, worst day, medicines, photo');

  // ---- investigator: wrong and right PIN, clinic visit
  await page.click('#btnInv'); for (const k of ['9', '9', '9', '9']) await page.click(`#modal [data-k="${k}"]`); await page.waitForTimeout(400);
  assert.equal(await page.locator('#m-visit').count(), 0, 'wrong PIN must not open the investigator screens');
  await page.click('#btnInv'); await pin(); await page.waitForSelector('#m-visit'); await page.screenshot({ path: OUT + '/18_investigator.png', fullPage: true });
  await page.click('#m-visit');
  for (const j of ['R_wrist', 'R_MCP2', 'R_MCP3', 'R_knee']) await page.click('#v-tender-' + j);
  for (const j of ['R_wrist', 'R_MCP2']) await page.click('#v-swollen-' + j);
  await page.fill('#v-crp', '10'); await page.fill('#v-gh', '50'); await page.fill('#v-ems', '45'); await page.click('#v-rx-1');
  const das = await page.textContent('#dasOut'); assert(/DAS28-CRP 4\.04/.test(das), das);
  await page.waitForSelector('#toast', { state: 'detached' });
  await page.screenshot({ path: OUT + '/19_visit.png', fullPage: true });
  await page.locator('#dasOut').scrollIntoViewIfNeeded(); await page.screenshot({ path: OUT + '/19b_visit_das.png' });
  await page.click('#visitSave'); await page.waitForSelector('#tblVisits');
  st = await page.evaluate(() => APP.S); assert(Math.abs(st.visits[0].das - WR.das28crp(4, 2, 10, 50)) < 1e-9);
  log('ok   clinic visit: 4 tender, 2 swollen, CRP 10, GH 50 gives', das.trim());

  // ---- band data: import a file in Google Health API shape, then check the daily read-outs
  await page.click('.top .btn'); await page.click('#m-band');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#b-import')]);
  await chooser.setFiles(path.join(__dirname, 'band_api_sample.json'));
  await page.waitForSelector('#tblBand'); await page.screenshot({ path: OUT + '/20_band.png', fullPage: true });
  const drv = await page.evaluate(() => WR.deriveDay(APP.today(), APP.S.band, { complete: false }));
  assert.equal(drv.wake_time, '06:10'); assert.equal(drv.wmt_min, 14); assert.equal(drv.rhr_bpm, 71); assert.equal(drv.awakenings_n, 2);
  log('ok   band file import: wake 06:10, wake-to-movement time 14 min');

  // ---- band pull against a stand-in for the Google Health API (request shapes as documented by Google)
  const calls = [];
  await page.route('https://health.googleapis.com/**', async route => {
    const u = new URL(route.request().url()); const type = u.pathname.split('/dataTypes/')[1].split('/')[0]; const f = u.searchParams.get('filter') || '';
    calls.push({ type, f, auth: route.request().headers()['authorization'], tok: u.searchParams.get('pageToken') });
    const sample = JSON.parse(fs.readFileSync(path.join(__dirname, 'band_api_sample.json')));
    const keyOf = { 'steps': 'steps', 'sleep': 'sleep', 'daily-resting-heart-rate': 'dailyRestingHeartRate', 'daily-heart-rate-variability': 'dailyHeartRateVariability', 'daily-sleep-temperature-derivations': 'dailySleepTemperatureDerivations', 'heart-rate': 'heartRate', 'sedentary-period': 'sedentaryPeriod' }[type];
    if (type === 'sleep' && !/T00:00:00/.test(f)) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { message: 'INVALID_DATA_POINT_FILTER (test)' } }) });
    let pts = sample.dataPoints.filter(p => p[keyOf]);
    if (type === 'steps' && !u.searchParams.get('pageToken')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ dataPoints: pts.slice(0, 3), nextPageToken: 'p2' }) });
    if (type === 'steps') pts = pts.slice(3);
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ dataPoints: pts }) });
  });
  await page.evaluate(() => { APP.S.band = { days: {} }; APP.save(); });
  await page.fill('#b-token', 'test-token-0123456789-abcdefghij'); await page.click('#b-useToken'); await page.waitForSelector('#b-pull:not([disabled])');
  await page.click('#b-pull'); await page.waitForFunction(() => /Stored \d+ day/.test((document.getElementById('bandLog') || {}).textContent || ''), null, { timeout: 15000 });
  const blog = await page.textContent('#bandLog'); log(blog.split('\n').map(l => '     | ' + l).join('\n'));
  const drv2 = await page.evaluate(() => WR.deriveDay(APP.today(), APP.S.band, { complete: false }));
  assert.equal(drv2.wmt_min, 14); assert.equal(drv2.wake_time, '06:10'); assert.equal(drv2.day_steps, 1000);
  assert(calls.every(c => c.auth === 'Bearer test-token-0123456789-abcdefghij')); assert(calls.some(c => c.type === 'steps' && c.tok === 'p2'), 'second page requested');
  assert(/steps\.interval\.civil_start_time >= "\d{4}-\d\d-\d\d" AND steps\.interval\.civil_start_time < "/.test(calls[0].f), calls[0].f);
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('test-token')), false, 'the token is not written to storage');
  log('ok   band pull: paging, fallback filter after a refusal, token kept out of storage');
  await page.unroute('https://health.googleapis.com/**');

  // ---- output: workbook download
  await page.click('.top .btn'); await page.click('#m-output'); await page.waitForSelector('#tblCorr');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#o-xlsx')]);
  const xl = path.join(__dirname, 'ui_out.xlsx'); await dl.saveAs(xl); log('     workbook', dl.suggestedFilename(), fs.statSync(xl).size, 'bytes');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#o-json')]); const bk = path.join(__dirname, 'ui_backup.json'); await dl2.saveAs(bk);
  const backup = JSON.parse(fs.readFileSync(bk)); assert.equal(backup.app, 'WATCH-RA'); assert(Object.keys(backup.photos).length === 2 && backup.photos['hand_R_' + w.date].startsWith('data:image/jpeg') && backup.photos['hand_L_' + w.date].startsWith('data:image/jpeg'));
  const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('#o-photos')]); await dl3.saveAs(path.join(__dirname, 'ui_photos.zip'));
  log('ok   workbook, backup with photo, and photo archive downloaded');

  // ---- settings: reminders file, reload keeps the data, erase
  await page.click('.top .btn'); await page.click('#m-settings');
  const [dl4] = await Promise.all([page.waitForEvent('download'), page.click('#s-ics')]); await dl4.saveAs(path.join(__dirname, 'ui_reminders.ics'));
  await page.screenshot({ path: OUT + '/21_settings.png', fullPage: true });
  await page.reload(); await page.waitForSelector('#card-am.done'); assert.equal((await page.evaluate(() => APP.S.sessions.length)), 2);
  log('ok   data survive a reload');
  await page.click('#btnInv'); await pin(); await page.click('#m-guide'); await page.screenshot({ path: OUT + '/22_guide.png', fullPage: true });
  await page.click('.top .btn'); await page.click('#m-settings'); await page.click('#s-erase'); await page.click('#modal .btn.danger'); await page.click('#modal .btn.danger'); await page.click('#w-demo'); await page.waitForSelector('#btnDemo');
  assert.equal(await page.evaluate(() => localStorage.getItem('watchra.v1')), null);
  // restore from the backup just made
  const [ch2] = await Promise.all([page.waitForEvent('filechooser'), page.click('text=Restore from a backup file')]); await ch2.setFiles(bk); await page.waitForSelector('#card-am');
  assert.equal((await page.evaluate(() => APP.S.weekly.length)), 1); log('ok   erase, then restore from the backup file');

  // ---- demonstration mode (made-up data, clearly marked)
  await page.evaluate(() => { localStorage.clear(); }); await page.reload(); await page.click('#w-demo'); await page.click('#btnDemo'); await page.waitForSelector('.banner');
  await page.screenshot({ path: OUT + '/30_demo_home.png' });
  await page.click('#btnInv'); await page.waitForSelector('#m-output'); await page.click('#m-output'); await page.waitForSelector('#tblCorr');
  await page.screenshot({ path: OUT + '/31_demo_output.png', fullPage: true });
  await page.screenshot({ path: OUT + '/31a_demo_output_top.png' });
  await page.locator('#tblCorr').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -60)); await page.screenshot({ path: OUT + '/31b_demo_corr.png' });
  await page.click('.top .btn'); await page.click('#m-band'); await page.waitForSelector('#tblBand'); await page.screenshot({ path: OUT + '/32_demo_band.png', fullPage: true });
  log('ok   demonstration mode');
  log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close(); if (errors.length) process.exit(1);
})().catch(e => { console.error('FAILED:', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
