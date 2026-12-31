// Accounts and study server, end to end, in three phone-sized Chrome windows (owner, a second admin, a participant).
// Firebase is replaced by the stand-ins in tests/fake_firebase and tests/fake_server.js, so this run checks the
// app's own logic. It does not check the real Firebase project or the real firestore.rules.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const makeServer = require('./fake_server.js');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const OWNER = 'owner@example.com', ADMIN = 'second.admin@example.com', P1 = 'volunteer.one@example.com', P2 = 'patient.one@example.com';
const TYPES = { html: 'text/html', js: 'text/javascript', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png' };
const log = (...a) => console.log(...a);

(async () => {
  const srv = makeServer();
  const web = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
  });
  await new Promise(res => web.listen(0, '127.0.0.1', res));
  const URL0 = 'http://127.0.0.1:' + web.address().port + '/index.html';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  async function phone(name, googleAs) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, acceptDownloads: true, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
    await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(__dirname, 'fake_firebase', r.request().url().split('/').pop()), 'utf8') }));
    await ctx.exposeFunction('__fb', (op, body) => srv.handle(op, body || {}));
    if (googleAs) await ctx.addInitScript(e => { window.__googleAs = e; }, googleAs);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(name + ': ' + e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(name + ' console: ' + m.text()); });
    await page.goto(URL0); await page.waitForSelector('#w-part'); await page.waitForFunction(() => APP.cloud.state === 'ready');
    return page;
  }
  const shot = (p, n) => p.screenshot({ path: OUT + '/c_' + n + '.png', fullPage: true });
  const refused = (p, fn, arg) => p.evaluate(fn, arg).then(() => false, e => /permission|insufficient/i.test(e.message));
  const uidOf = email => Object.keys(srv.docs).filter(k => k.startsWith('users/') && srv.docs[k].email === email)[0].slice(6);
  const toastGone = p => p.waitForSelector('#toast', { state: 'detached' });

  // ---- first screen: three ways in
  const owner = await phone('owner', OWNER);
  assert.equal(await owner.locator('#w-part, #w-admin, #w-demo').count(), 3); await shot(owner, '01_welcome');
  log('ok   first screen offers participant, study team and demonstration');

  // ---- the owner signs in with Google and is recognised without being approved by anyone
  await owner.click('#w-admin'); await owner.waitForSelector('#si-google'); await shot(owner, '02_signin_team');
  await owner.click('#si-google'); await owner.waitForSelector('#ad-owner');
  assert.equal(srv.docs['users/' + uidOf(OWNER)].status, 'approved'); assert(/Study owner/.test(await owner.textContent('#app')));
  assert.equal(await owner.textContent('#ad-lock'), 'Locked');
  log('ok   owner signs in with Google and gets the owner screen; patient enrolment starts locked');

  // ---- a second doctor registers with email and password: no access until the email is confirmed and the owner approves
  const admin = await phone('admin');
  await admin.click('#w-admin'); await admin.fill('#si-email', ADMIN); await admin.fill('#si-pass', '123'); await admin.click('#si-up');
  await admin.waitForSelector('#toast'); assert(/at least 6/.test(await admin.textContent('#toast'))); await toastGone(admin);
  await admin.fill('#si-pass', 'correct-horse'); await admin.click('#si-up'); await admin.waitForSelector('#a-check');
  assert(/Waiting for approval/.test(await admin.textContent('#app'))); assert(/confirm/.test(await admin.textContent('#app')));
  assert.deepEqual(srv.mail.map(m => m.kind + ' ' + m.email), ['verify ' + ADMIN]); await shot(admin, '03_admin_waiting');
  assert.equal(srv.docs['users/' + uidOf(ADMIN)].status, 'pending');
  assert(await refused(admin, () => WRB.list('users')), 'a pending admin must not read the list of accounts');
  assert(await refused(admin, uid => WRB.update('users/' + uid, { status: 'approved' }), uidOf(ADMIN)), 'an admin must not approve himself');
  assert(await refused(admin, () => WRB.set('config/study', { patientEnrolment: true })), 'only the owner opens patient enrolment');
  srv.verify(ADMIN); await admin.click('#a-check'); await admin.waitForTimeout(400);
  assert(/Waiting for approval/.test(await admin.textContent('#app')), 'a confirmed email alone is not enough');
  assert(await refused(admin, () => WRB.list('users')));
  log('ok   new admin is held: cannot read accounts, approve himself, or open patient enrolment');

  await owner.click('#ad-refresh'); await owner.waitForSelector(`[data-approve="${ADMIN}"]`); await shot(owner, '04_owner_pending');
  await owner.click(`[data-approve="${ADMIN}"]`); await owner.waitForSelector(`[data-approve="${ADMIN}"]`, { state: 'detached' });
  assert.equal(srv.docs['users/' + uidOf(ADMIN)].status, 'approved');
  await admin.click('#a-check'); await admin.waitForSelector('#ad-reg');
  assert.equal(await admin.locator('#ad-owner, #ad-lockBtn').count(), 0, 'an admin does not get the owner panel');
  assert(await refused(admin, uid => WRB.update('users/' + uid, { status: 'rejected' }), uidOf(OWNER)), 'an approved admin must not change another admin');
  log('ok   owner approves; the admin gets the study team screen without the owner panel');

  // ---- a participant registers with an email ID
  const part = await phone('participant');
  await part.click('#w-part'); await part.fill('#si-email', P1); await part.fill('#si-pass', 'volunteer-pw'); await part.click('#si-up');
  await part.waitForSelector('#toast'); assert(/Tick the box/.test(await part.textContent('#toast'))); assert.equal(srv.accounts[P1], undefined); await toastGone(part);
  await part.click('#si-agree'); await shot(part, '05_signin_participant'); await part.click('#si-up'); await part.waitForSelector('#p-check'); await shot(part, '06_participant_registered');
  const u1 = uidOf(P1); assert.deepEqual([srv.docs['users/' + u1].role, srv.docs['users/' + u1].status], ['participant', 'registered']);
  assert(await refused(part, uid => WRB.set('users/' + uid, { email: 'x@y.z', role: 'admin', status: 'approved' }), u1), 'a participant must not make himself an admin');
  assert(await refused(part, uid => WRB.set('participants/' + uid + '/days/2026-12-31', { sessions: [] }), u1), 'no study data before enrolment');
  assert(await refused(part, () => WRB.list('users')));
  await part.click('#p-check'); await part.waitForTimeout(300); assert.equal(await part.locator('#p-check').count(), 1);
  log('ok   participant registers after agreeing; nothing can be written before enrolment');

  // ---- the admin enrols the participant: patients are locked, volunteers are allowed
  await admin.click('#ad-refresh'); await admin.waitForSelector(`[data-enrol="${P1}"]`); await shot(admin, '07_admin_list');
  await admin.click(`[data-enrol="${P1}"]`); await admin.waitForSelector('#en-id');
  assert.equal(await admin.inputValue('#en-id'), 'V-001');
  await admin.click('#en-kind-1'); assert.equal(await admin.inputValue('#en-id'), 'WR-001'); await admin.click('#en-go');
  await admin.waitForSelector('#modal'); assert(/IEC clearance/.test(await admin.textContent('#modal'))); await admin.click('#modal .btn'); await admin.waitForSelector('#modal', { state: 'detached' });
  assert(await refused(admin, uid => WRB.set('participants/' + uid, { studyId: 'WR-001', kind: 'patient', profile: {}, settings: {} }), u1), 'the server refuses a patient while enrolment is locked');
  await admin.click('#en-kind-0'); await shot(admin, '08_enrol'); await admin.click('#en-go'); await admin.waitForSelector('#f-studyId');
  assert.equal(await admin.inputValue('#f-studyId'), 'V-001');
  assert.equal(await admin.locator('#volNote').count(), 1);
  await admin.click('#profileSave'); await admin.waitForSelector('#toast'); assert(/Fill in: Age/.test(await admin.textContent('#toast')), await admin.textContent('#toast')); await toastGone(admin);
  await admin.fill('#f-age', '31'); await admin.selectOption('#f-sex', 'Male'); await admin.selectOption('#f-hand', 'Right'); await admin.selectOption('#f-weeklyDay', String(new Date().getDay()));
  await admin.click('#profileSave'); await admin.waitForSelector('#m-visit');   // a volunteer needs no consent date and no flare criterion
  assert.equal(srv.docs['participants/' + u1].kind, 'volunteer'); assert.equal(srv.docs['participants/' + u1].profile.studyId, 'V-001');
  assert.deepEqual([srv.docs['users/' + u1].status, srv.docs['users/' + u1].studyId, srv.docs['users/' + u1].enrolledBy], ['enrolled', 'V-001', ADMIN]);
  assert.equal(JSON.stringify(srv.docs['participants/' + u1]).includes(P1), false, 'the email ID stays out of the study data');
  assert.equal(await admin.locator('#m-calib, #s-erase').count(), 0); await shot(admin, '09_remote_menu');
  await admin.click('.top .btn'); await admin.waitForSelector(`[data-open="V-001"]`);
  log('ok   patient enrolment refused while locked (app and server); volunteer V-001 enrolled, email kept apart');

  // ---- the participant now gets the app: screen size, then a task; entries reach the server
  await part.click('#p-check'); await part.waitForSelector('#calBar');
  await part.evaluate(() => { const r = document.getElementById('calRange'); r.value = 340; r.dispatchEvent(new Event('input')); });
  await part.click('#calSave'); await part.waitForSelector('#card-am');
  assert.equal(await part.locator('#btnInv').count(), 0); assert.equal(await part.locator('#btnAccount').count(), 1);
  assert(/Volunteer account/.test(await part.textContent('#app'))); await toastGone(part); await shot(part, '10_participant_home');
  await part.evaluate(() => { APP.fast = true; APP.fixedDigits = '4821390576'; });
  const P = 340 / 53.98;
  async function task(startSel) {
    await part.click(startSel); await part.click('#taskGo'); await part.waitForSelector('.tgt'); await part.waitForSelector('#countdown', { state: 'detached' });
    const tg = part.locator('.tgt'), bA = await tg.nth(0).boundingBox(), bB = await tg.nth(1).boundingBox();
    for (let i = 0; i < 6; i++) { const b = i % 2 ? bB : bA; await part.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await part.waitForTimeout(60); }
    await part.waitForSelector('.disc'); await part.waitForSelector('#countdown', { state: 'detached' });
    const ring = await part.locator('.ring').boundingBox();
    for (let s = 0; s < 3; s++) { await part.waitForTimeout(120); const d = await part.locator('.disc').boundingBox(); const x0 = d.x + d.width / 2, y0 = d.y + d.height / 2, y1 = ring.y + ring.height / 2; await part.mouse.move(x0, y0); await part.mouse.down(); for (let i = 1; i <= 6; i++) { await part.mouse.move(x0, y0 + (y1 - y0) * i / 6); await part.waitForTimeout(15); } await part.mouse.up(); }
    await part.waitForSelector('#typePad'); await part.waitForSelector('#countdown', { state: 'detached' });
    for (const k of '4821390576') { const b = await part.locator(`#typePad [data-k="${k}"]`).boundingBox(); await part.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await part.waitForTimeout(60); }
    await part.click('#taskDone');
  }
  const anyTime = () => part.evaluate(() => { APP.S.settings.anyTime = true; APP.render(); });   // test hook only: the real setting comes from the study team
  await anyTime(); await task('#start-am');
  await part.waitForFunction(() => APP.S.sessions.length === 1);
  if (await part.locator('#modal').count()) { await part.click('#modal .btn >> nth=2'); await part.waitForSelector('#modal', { state: 'detached' }); }
  await part.waitForFunction(() => APP._cloud.pending().length === 0, null, { timeout: 8000 });
  const today = await part.evaluate(() => APP.today());
  const day = srv.docs['participants/' + u1 + '/days/' + today]; assert(day && day.sessions.length === 1 && typeof day.sessions[0].rawJson === 'string' && !('raw' in day.sessions[0]));
  assert(Math.abs(srv.docs['participants/' + u1 + '/own/state'].pxPerMm - P) < 0.01);
  await part.evaluate(() => APP.render()); assert(/All entries are with the study server/.test(await part.textContent('#syncNote')));
  assert.equal(await part.evaluate(() => JSON.parse(localStorage.getItem('watchra.v1')).cloud.email), P1);
  log('ok   participant sets the screen size and does a task; the session and the screen scale reach the server');

  // ---- no internet: the entry stays on the phone and goes later
  srv.setOffline(true);
  await part.evaluate(d => { APP.S.medlog[d] = { mtx: 'taken', at: Date.now() }; APP.save(); }, today);
  await part.waitForTimeout(2200); await part.evaluate(() => APP.render());
  assert(/1 item waiting/.test(await part.textContent('#syncNote')), await part.textContent('#syncNote'));
  assert.equal(srv.docs['participants/' + u1 + '/days/' + today].medlog, null);
  await part.click('#btnAccount'); await part.waitForSelector('#ac-send'); await part.click('#ac-out'); await part.waitForSelector('#modal');
  assert(/not reached the study server/.test(await part.textContent('#modal')), 'sign-out is held while entries are unsent'); await part.click('#modal .btn'); await shot(part, '11_account_unsent');
  srv.setOffline(false); await part.click('#ac-send'); await part.waitForFunction(() => APP._cloud.pending().length === 0);
  assert.equal(srv.docs['participants/' + u1 + '/days/' + today].medlog.mtx, 'taken'); assert(/Everything on this phone, hand photographs included, has been sent/.test(await part.textContent('#ac-status')));
  await toastGone(part); await shot(part, '12_account_sent'); await part.click('.top .btn');
  log('ok   without internet the entry waits on the phone, sign-out is held, and it is sent when the server is back');

  // ---- hand photographs go to the server as well; one too large for a document is reduced for the server copy
  await part.evaluate(async d => {
    const mk = (w, h, noisy) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (noisy) { const im = g.createImageData(w, h); for (let i = 0; i < im.data.length; i++) im.data[i] = i % 4 === 3 ? 255 : Math.random() * 255; g.putImageData(im, 0, 0); } else { g.fillStyle = '#c99'; g.fillRect(0, 0, w, h); } return c.toDataURL('image/jpeg', noisy ? 0.95 : 0.8); };
    const big = mk(1600, 1200, true); window.__bigLen = big.length;
    await APP.photoPut('hand_R_' + d, mk(400, 300, false)); await APP.photoPut('hand_L_' + d, big);
    APP.S.weekly.push({ date: d, flare: 'no', photoR: 'hand_R_' + d, photoL: 'hand_L_' + d }); APP.save(); APP.render();
  }, today);
  assert(await part.evaluate(() => window.__bigLen) > 1000000, 'the test photograph must be larger than one document');
  assert(/3 items waiting/.test(await part.textContent('#syncNote')), await part.textContent('#syncNote'));
  await part.waitForFunction(() => APP._cloud.pendingCount() === 0, null, { timeout: 20000 });
  const phR = srv.docs['participants/' + u1 + '/photos/hand_R_' + today], phL = srv.docs['participants/' + u1 + '/photos/hand_L_' + today];
  assert(phR && /^data:image\/jpeg;base64,/.test(phR.jpeg) && phR.hand === 'R' && phR.date === today && phR.reduced === false);
  assert(phL && phL.jpeg.length <= 900000 && phL.reduced === true && phL.hand === 'L', 'large photograph reduced: ' + (phL && phL.jpeg.length));
  assert.equal(srv.docs['participants/' + u1 + '/weekly/' + today].photoL, 'hand_L_' + today);
  assert.equal(JSON.stringify(srv.docs['participants/' + u1 + '/weekly/' + today]).includes('base64'), false);
  log('ok   both hand photographs reach the server; the one above 1 MiB is reduced to fit (' + phL.jpeg.length + ' characters)');

  // ---- what a participant may not do on the server
  assert(await refused(part, () => WRB.get('participants/someone-else')), 'no reading of another participant');
  assert(await refused(part, () => WRB.list('participants/someone-else/photos')), 'no reading of another participant\'s photographs');
  assert(await refused(part, uid => WRB.list('participants/' + uid + '/visits'), u1), 'clinic visits are not shown to the participant');
  assert(await refused(part, uid => WRB.set('participants/' + uid, { studyId: 'V-001', kind: 'volunteer', profile: { age: 20 }, settings: {} }), u1), 'the profile belongs to the study team');
  assert(await refused(part, uid => WRB.set('participants/' + uid + '/visits/2026-12-31', { das: 1 }), u1));
  assert(await refused(part, uid => WRB.update('users/' + uid, { role: 'admin', status: 'approved' }), u1));
  log('ok   participant cannot read other participants or clinic visits, nor change the profile or the account');

  // ---- the admin opens the participant from the server and records a clinic visit and a study setting
  await admin.click('#ad-refresh'); await admin.click(`[data-open="V-001"]`); await admin.waitForSelector('#m-visit');
  assert.equal(await admin.evaluate(() => APP.S.sessions.length), 1); assert(await admin.evaluate(() => Array.isArray(APP.S.sessions[0].raw.taps)), 'raw touch record restored from the server copy');
  await admin.click('#m-visit');
  for (const j of ['R_wrist', 'R_MCP2', 'R_MCP3', 'R_knee']) await admin.click('#v-tender-' + j);
  for (const j of ['R_wrist', 'R_MCP2']) await admin.click('#v-swollen-' + j);
  await admin.fill('#v-crp', '10'); await admin.fill('#v-gh', '50'); await admin.fill('#v-ems', '45'); await admin.click('#v-rx-1');
  assert(/DAS28-CRP 4\.04/.test(await admin.textContent('#dasOut')));
  await admin.click('#visitSave'); await admin.waitForSelector('#tblVisits');
  await admin.waitForFunction(() => /Saved on the study server/.test((document.getElementById('toast') || {}).textContent || ''));
  const visit = srv.docs['participants/' + u1 + '/visits/' + today]; assert(visit && Math.abs(visit.das - 4.04) < 0.005, JSON.stringify(visit));
  await admin.evaluate(() => { APP.S.settings.anyTime = true; APP.S.settings.wmtThreshold = 12; APP.save(); });
  await admin.waitForFunction(() => true); await admin.waitForTimeout(300);
  assert.equal(srv.docs['participants/' + u1].settings.wmtThreshold, 12);
  assert.equal(await admin.evaluate(() => localStorage.getItem('watchra.v1')), null, 'a participant opened by the study team is never stored on the team device');
  await shot(admin, '13_remote_visit');
  const wb = await admin.evaluate(() => APP._buildWorkbook([APP.S], APP.today()).length); assert(wb > 3000);
  assert.deepEqual(await admin.evaluate(() => APP.photoAll().then(p => Object.keys(p).sort())), ['hand_L_' + today, 'hand_R_' + today]);
  await admin.click('.top .btn'); await admin.waitForSelector('#m-output'); await admin.click('#m-output'); await admin.waitForSelector('#o-photos');
  const [dlp] = await Promise.all([admin.waitForEvent('download'), admin.click('#o-photos')]); const fp = path.join(__dirname, 'cloud_photos.zip'); await dlp.saveAs(fp);
  assert(fs.statSync(fp).size > 100000); assert.equal(dlp.suggestedFilename(), 'WATCH-RA_V-001_hand_photos.zip');
  assert.equal(await admin.evaluate(() => WR.weeklyRows(APP.S).map(r => [r.hand_photo_right, r.hand_photo_left]).join()), '1,1');
  log('ok   admin opens V-001 from the server, saves a visit (DAS28-CRP 4.04) and a setting, downloads the hand photographs; nothing kept on the admin device');

  // ---- the participant's phone takes the study settings from the server at the next start
  await part.reload(); await part.waitForSelector('#card-am'); await part.waitForFunction(() => APP.S.settings.wmtThreshold === 12, null, { timeout: 8000 });
  assert.equal(await part.evaluate(() => APP.S.visits.length), 0);
  log('ok   study settings set by the team arrive on the participant phone; visits do not');

  // ---- a new phone: sign in again and everything comes back
  const part2 = await phone('participant-new-phone');
  await part2.click('#w-part'); await part2.click('#si-agree'); await part2.fill('#si-email', P1); await part2.fill('#si-pass', 'wrong-pw'); await part2.click('#si-in');
  await part2.waitForSelector('#toast'); assert(/not correct/.test(await part2.textContent('#toast'))); await toastGone(part2);
  await part2.fill('#si-pass', 'volunteer-pw'); await part2.click('#si-in'); await part2.waitForSelector('#card-am');
  const back = await part2.evaluate(() => ({ n: APP.S.sessions.length, raw: Array.isArray(APP.S.sessions[0].raw.taps), id: APP.S.profile.studyId, px: APP.S.settings.pxPerMm, med: Object.keys(APP.S.medlog).length, pend: APP._cloud.pendingCount(), pin: APP.S.settings.pinHash }));
  assert.deepEqual([back.n, back.raw, back.id, back.med, back.pend, back.pin], [1, true, 'V-001', 1, 0, null]); assert(Math.abs(back.px - P) < 0.01);
  await part2.click('#btnAccount'); await part2.click('#ac-out'); await part2.click('#modal .btn.danger'); await part2.waitForSelector('#w-part');
  assert.equal(await part2.evaluate(() => localStorage.getItem('watchra.v1')), null);
  log('ok   on a new phone the same sign-in brings the record back; a wrong password is refused; sign-out clears the phone');

  // ---- a second account cannot take over a phone that belongs to a participant
  await part.evaluate(() => WRB.signOut()); await part.waitForTimeout(200); await part.evaluate(() => APP.render());
  assert(/Signed out/.test(await part.textContent('#syncNote')));
  await part.click('#btnAccount'); await part.click('#ac-signin'); await part.click('#si-agree'); await part.fill('#si-email', P2); await part.fill('#si-pass', 'patient-pw'); await part.click('#si-up');
  await part.waitForSelector('#modal'); assert(/belongs to the account/.test(await part.textContent('#modal'))); await part.click('#modal .btn');
  assert.equal(await part.evaluate(() => APP.S.cloud.email), P1);
  log('ok   a phone that holds one participant refuses a different account');

  // ---- the owner opens patient enrolment; the admin can then enrol a patient
  const u2 = Object.values(srv.accounts).find(a => a.email === P2).uid;
  await srv.handle('set', { auth: { uid: u2, email: P2, verified: false }, path: 'users/' + u2, data: { email: P2, name: '', role: 'participant', status: 'registered', createdAt: 1 } });
  await owner.click('#ad-lockBtn'); await owner.waitForSelector('#modal'); assert(/Ethics Committee/.test(await owner.textContent('#modal'))); await shot(owner, '14_owner_unlock');
  await owner.click('#modal .btn:not(.ghost)'); await owner.waitForFunction(() => document.getElementById('ad-lock').textContent === 'Open');
  assert.equal(srv.docs['config/study'].patientEnrolment, true); assert.equal(srv.docs['config/study'].changedBy, OWNER);
  await admin.click('.top .btn'); await admin.waitForSelector('#m-visit'); await admin.click('.top .btn'); await admin.waitForSelector('#ad-enr');
  assert.equal(await admin.locator(`[data-enrol="${P2}"]`).count(), 0, 'coming back from a participant shows the Patient data tab'); await admin.click('#tab-accounts'); await admin.waitForSelector(`[data-enrol="${P2}"]`);
  await admin.click(`[data-enrol="${P2}"]`); await admin.click('#en-kind-1'); assert.equal(await admin.inputValue('#en-id'), 'WR-001'); await admin.click('#en-go'); await admin.waitForSelector('#f-studyId');
  await admin.fill('#f-consentDate', today); await admin.fill('#f-age', '52'); await admin.selectOption('#f-sex', 'Female'); await admin.selectOption('#f-hand', 'Right'); await admin.selectOption('#f-enrich', { index: 1 });
  await admin.fill('#f-mtxDose', '15'); await admin.selectOption('#f-occupation', { index: 3 }); await admin.selectOption('#f-weeklyDay', '0');
  assert.equal(await admin.locator('#volNote').count(), 0); await admin.fill('#f-consentDate', '');
  await admin.click('#profileSave'); await admin.waitForSelector('#toast'); assert(/Written informed consent/.test(await admin.textContent('#toast')), 'a patient cannot be enrolled without the consent date'); await toastGone(admin);
  await admin.fill('#f-consentDate', today); await admin.click('#profileSave'); await admin.waitForSelector('#m-visit');
  assert.equal(srv.docs['participants/' + u2].kind, 'patient'); assert.equal(srv.docs['users/' + u2].kind, 'patient');
  await admin.click('.top .btn'); await admin.waitForSelector('#ad-pool'); await toastGone(admin); await shot(admin, '15_admin_enrolled');
  // Patient data tab: open to every approved member of the study team, not only to the owner
  assert(/Patient data \(2\)/.test(await admin.textContent('#tab-data'))); assert.equal(await admin.locator('#ad-owner').count(), 0);
  const [dl1] = await Promise.all([admin.waitForEvent('download'), admin.click('[data-xlsx="V-001"]')]); const f1 = path.join(__dirname, 'cloud_one.xlsx'); await dl1.saveAs(f1);
  assert.equal(dl1.suggestedFilename(), 'WATCH-RA_V-001_' + today + '.xlsx'); const one = fs.readFileSync(f1).toString('latin1');
  assert(one.includes('xl/worksheets/sheet7.xml') && fs.statSync(f1).size > 4000, 'the workbook of one participant has its 7 sheets');
  await owner.click('#ad-refresh'); await owner.click('#tab-data'); await owner.waitForSelector('[data-xlsx="WR-001"]');
  const [dl] = await Promise.all([admin.waitForEvent('download'), admin.click('#ad-pool')]); const f = path.join(__dirname, 'cloud_all.xlsx'); await dl.saveAs(f);
  assert(fs.statSync(f).size > 4000);
  const [dlz] = await Promise.all([admin.waitForEvent('download'), admin.click('#ad-photos')]); const fz = path.join(__dirname, 'cloud_all_photos.zip'); await dlz.saveAs(fz);
  const zip = fs.readFileSync(fz).toString('latin1'); assert(zip.includes('V-001_hand_R_' + today + '.jpg') && zip.includes('V-001_hand_L_' + today + '.jpg'));
  log('ok   owner opens patient enrolment; admin enrols WR-001; Patient data tab gives the workbook of one participant, of all, and the photograph archive, to admin and owner alike');

  // ---- the stand-alone demonstration never touches the server
  const demo = await phone('demo'); const before = srv.log.length;
  await demo.click('#w-demo'); await demo.waitForSelector('#btnDemo'); await demo.click('#btnDemo'); await demo.waitForSelector('.banner');
  await demo.evaluate(() => { APP.S.stars++; APP.save(); }); await demo.waitForTimeout(2000);
  assert.equal(srv.log.length, before); assert.equal(await demo.locator('#btnAccount').count(), 0); assert.equal(await demo.locator('#btnInv').count(), 1);
  await demo.locator('#btnLeaveDemo').scrollIntoViewIfNeeded(); await shot(demo, '16_demo_leave'); await demo.click('#btnLeaveDemo'); await demo.waitForSelector('#modal'); await demo.click('#modal .btn.ghost');
  assert.equal(await demo.evaluate(() => !!APP.S.demo), true, '"Stay" keeps the demonstration');
  await demo.click('#btnLeaveDemo'); await demo.click('#modal .btn:not(.ghost)'); await demo.waitForSelector('#w-part');
  assert.equal(await demo.evaluate(() => localStorage.getItem('watchra.v1')), null); assert.equal(srv.log.length, before);
  log('ok   demonstration version works on the phone alone: no call to the server; one button leads back to the first screen');

  // ---- the owner signs in through the Participant card by mistake: still the owner screen, and the account is put right
  srv.docs['users/' + uidOf(OWNER)].role = 'participant'; srv.docs['users/' + uidOf(OWNER)].status = 'registered';
  const owner2 = await phone('owner-wrong-card', OWNER);
  await owner2.click('#w-part'); await owner2.click('#si-agree'); await owner2.click('#si-google'); await owner2.waitForSelector('#ad-owner');
  assert.deepEqual([srv.docs['users/' + uidOf(OWNER)].role, srv.docs['users/' + uidOf(OWNER)].status], ['admin', 'approved']);
  assert(await refused(part, uid => WRB.update('users/' + uid, { role: 'admin', status: 'approved' }), u1), 'nobody else can do the same');
  log('ok   the owner lands on the owner screen whichever card is used; nobody else can');

  // ---- a returning admin is taken straight to the study team screen
  await admin.reload(); await admin.waitForSelector('#ad-reg');
  log('ok   an admin who opens the app again lands on the study team screen');

  await browser.close(); web.close();
  if (errors.length) { console.log('PAGE ERRORS'); errors.forEach(e => console.log('  ' + e)); process.exitCode = 1; } else log('no page errors');
})().catch(e => { console.error('FAILED', e); process.exit(1); });
