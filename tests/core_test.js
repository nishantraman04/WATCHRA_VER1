const WR = require('../core.js');
const fs = require('fs');
const assert = require('assert');
let ok = 0; function t(name, fn) { try { fn(); ok++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n     ', e.message); process.exitCode = 1; } }
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= (tol || 1e-6), (msg || '') + ' got ' + a + ' expected ' + b);

// reference values from scipy, written by ref.py
const ref = JSON.parse(fs.readFileSync(__dirname + '/ref.json'));
t('spearman matches scipy (with ties)', () => { const s = WR.spearman(ref.x, ref.y); near(s.r, ref.sp_r, 1e-9); near(s.p, ref.sp_p, 1e-7); assert.equal(s.n, ref.x.length); });
t('spearman ignores missing pairs', () => { const s = WR.spearman([1, 2, null, 4, 5], [2, 1, 9, null, 5]); assert.equal(s.n, 3); });
t('spearman n<3 gives null', () => { assert.equal(WR.spearman([1, 2], [2, 1]).r, null); });
t('rmcorr matches reference', () => { const r = WR.rmcorr(ref.ids, ref.rx, ref.ry); near(r.r, ref.rm_r, 1e-9); near(r.p, ref.rm_p, 1e-7); assert.equal(r.df, ref.rm_df); });
t('t-distribution P values', () => { ref.tp.forEach(([tt, df, p]) => near(WR.tP(tt, df), p, 1e-8, 't=' + tt + ' df=' + df)); });
t('DAS28-CRP worked example', () => { near(WR.das28crp(4, 2, 10, 50), 0.56 * 2 + 0.28 * Math.SQRT2 + 0.36 * Math.log(11) + 0.7 + 0.96, 1e-12); near(WR.das28crp(4, 2, 10, 50), 4.039, 0.001); });
t('DAS28-CRP all zero = 0.96', () => near(WR.das28crp(0, 0, 0, 0), 0.96, 1e-12));
t('DAS28-CRP rejects bad input', () => { assert.equal(WR.das28crp(29, 0, 1, 10), null); assert.equal(WR.das28crp(1, '', 1, 10), null); assert.equal(WR.das28crp(1, 1, 1, 101), null); });
t('DAS28 flare rule', () => { assert.equal(WR.dasFlare(2.0, 3.3), true); assert.equal(WR.dasFlare(2.0, 3.2), true); assert.equal(WR.dasFlare(1.5, 2.8), true); assert.equal(WR.dasFlare(1.6, 2.8), false); assert.equal(WR.dasFlare(2.6, 3.2), false); assert.equal(WR.dasFlare(2.5, 3.2), true); assert.equal(WR.dasFlare(2.5, 3.1), false); assert.equal(WR.dasFlare(2.5, 3.0), false); assert.equal(WR.dasFlare(4.0, 4.5), false); assert.equal(WR.dasFlare(4.0, 4.7), true); });
t('28 joints', () => assert.equal(WR.JOINTS28.length, 28));

// task read-outs
t('tap: alternate taps counted, repeats and misses are errors', () => {
  const taps = [{ t: 0, x: -20, y: 0 }, { t: 200, x: 20, y: 1 }, { t: 400, x: 20, y: 0 }, { t: 600, x: -19, y: 0 }, { t: 800, x: 0, y: 0 }, { t: 1000, x: 22, y: 3 }];
  const m = WR.tapMetrics(taps); assert.equal(m.tap_n_correct, 4); assert.equal(m.tap_n_error, 2); near(m.tap_iti_mean_ms, (200 + 400 + 400) / 3, 0.05);
  near(m.tap_dist_mean_mm, (0 + 1 + 1 + Math.hypot(2, 3)) / 4, 0.006);
});
t('tap: edge of the circle is inside, just beyond is outside', () => { assert.equal(WR.tapMetrics([{ t: 0, x: -14, y: 0 }]).tap_n_correct, 1); assert.equal(WR.tapMetrics([{ t: 0, x: -13.9, y: 0 }]).tap_n_correct, 0); });
t('drag metrics', () => { const m = WR.dragMetrics([{ ms: 600, dev: 1, lifts: 0 }, { ms: 800, dev: 3, lifts: 1 }, { ms: 700, dev: 2, lifts: 0 }]); assert.equal(m.drag_time_mean_ms, 700); assert.equal(m.drag_dev_max_mm, 3); assert.equal(m.drag_lifts, 1); });
t('type: clean entry', () => { const keys = '1234567890'.split('').map((k, i) => ({ t: i * 500, k })); const m = WR.typeMetrics(keys, '1234567890'); assert.equal(m.type_complete, 1); near(m.type_time_s, 4.5); assert.equal(m.type_wrong, 0); near(m.type_iki_mean_ms, 500); });
t('type: wrong key then backspace', () => { const seq = ['1', '3', 'B', '2', '3', '4', '5', '6', '7', '8', '9', '0']; const m = WR.typeMetrics(seq.map((k, i) => ({ t: i * 100, k })), '1234567890'); assert.equal(m.type_complete, 1); assert.equal(m.type_wrong, 1); assert.equal(m.type_corrections, 1); near(m.type_time_s, 1.1); });
t('type: incomplete', () => { const m = WR.typeMetrics([{ t: 0, k: '1' }], '1234567890'); assert.equal(m.type_complete, 0); assert.equal(m.type_time_s, null); });

// Google Health API shaped points (field names as in Google's reference)
function iso(d) { return d.toISOString().replace('.000', ''); }
function stepPt(date, hh, mm, count, civilToo) {
  const local = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh, mm)); const utc = new Date(local - 19800e3);
  const iv = { startTime: iso(utc), startUtcOffset: '19800s', endTime: iso(new Date(+utc + 60000)), endUtcOffset: '19800s' };
  if (civilToo) iv.civilStartTime = { date: { year: +date.slice(0, 4), month: +date.slice(5, 7), day: +date.slice(8, 10) }, time: { hours: hh, minutes: mm } };
  return { dataSource: { platform: 'FITBIT' }, steps: { interval: iv, count: String(count) } };
}
function sleepPt(endDate, startLocalMin, endLocalMin, awake) {
  const base = Date.UTC(+endDate.slice(0, 4), +endDate.slice(5, 7) - 1, +endDate.slice(8, 10)) - 19800e3; // local midnight of end date in UTC ms
  const s = base - (1440 - startLocalMin) * 60000, e = base + endLocalMin * 60000; const stages = []; let cur = s;
  (awake || []).forEach(([offMin, dur]) => { const a = s + offMin * 60000; stages.push({ startTime: iso(new Date(cur)), endTime: iso(new Date(a)), type: 'LIGHT' }); stages.push({ startTime: iso(new Date(a)), endTime: iso(new Date(a + dur * 60000)), type: 'AWAKE' }); cur = a + dur * 60000; });
  stages.push({ startTime: iso(new Date(cur)), endTime: iso(new Date(e)), type: 'DEEP' });
  return { sleep: { interval: { startTime: iso(new Date(s)), startUtcOffset: '19800s', endTime: iso(new Date(e)), endUtcOffset: '19800s' }, type: 'STAGES', stages, summary: { minutesAsleep: String((e - s) / 60000 - (awake || []).reduce((a, b) => a + b[1], 0)), minutesAwake: '0' }, metadata: { mainSleep: true } } };
}
t('ingest + derive: wake 06:10, first 10-step minute at 06:24', () => {
  const D = '2026-12-20', pts = [];
  pts.push(sleepPt(D, 23 * 60, 6 * 60 + 10, [[120, 5], [300, 12]]));
  pts.push(stepPt(D, 6, 12, 4, true), stepPt(D, 6, 20, 9, false), stepPt(D, 6, 24, 15, true), stepPt(D, 6, 25, 40, false), stepPt(D, 6, 26, 60, true), stepPt(D, 7, 30, 100, false), stepPt(D, 15, 0, 772, true));
  pts.push({ dailyRestingHeartRate: { date: { year: 2026, month: 12, day: 20 }, beatsPerMinute: '71' } });
  pts.push({ dailyHeartRateVariability: { date: { year: 2026, month: 12, day: 20 }, averageHeartRateVariabilityMilliseconds: 31.24 } });
  pts.push({ dailySleepTemperatureDerivations: { date: '2026-12-20', nightlyTemperatureCelsius: 34.12, baselineTemperatureCelsius: 33.95, relativeNightlyStddev30dCelsius: 0.23 } });
  const acc = { days: {} }; const n = WR.ingestPoints(acc, pts);
  assert.equal(n.steps, 7); assert.equal(n.sleep, 1);
  WR.finishHeartRate(acc); const band = WR.packBand(acc);
  const o = WR.deriveDay(D, band, { complete: true });
  assert.equal(o.wake_time, '06:10'); assert.equal(o.sleep_start, '23:00'); assert.equal(o.wmt_min, 14);
  assert.equal(o.first_hour_steps, 4 + 9 + 15 + 40 + 60); assert.equal(o.day_steps, 1000); near(o.first_hour_share_pct, 12.8, 1e-9);
  assert.equal(o.time_to_100_steps_min, 17); // cumulative reaches 100 in the 06:26 minute
  assert.equal(o.awakenings_n, 2); assert.equal(o.waso_min, 17); assert.equal(o.tst_min, 430 - 17);
  assert.equal(o.rhr_bpm, 71); near(o.hrv_rmssd_ms, 31.2); near(o.temp_dev_device_c, 0.17); assert.equal(o.band_flag, '');
  assert.equal(o.zero_step_min_awake, (1440 - 370) - 7);
});
t('derive: threshold is adjustable; none in window is flagged', () => {
  const D = '2026-12-21', acc = { days: {} };
  WR.ingestPoints(acc, [sleepPt(D, 1380, 400), stepPt(D, 6, 45, 9, true), stepPt(D, 12, 0, 50, true)]);
  const band = WR.packBand(acc);
  assert.equal(WR.deriveDay(D, band, { wmtThreshold: 5 }).wmt_min, 5);
  const o = WR.deriveDay(D, band, {}); assert.equal(o.wmt_min, null); assert(/no_movement/.test(o.band_flag)); assert.equal(o.first_hour_share_pct, null);
});
t('derive: nap and afternoon sleep are not taken as the main sleep', () => {
  const acc = { days: { '2026-12-22': { steps: {}, sleep: [{ startDate: '2026-12-22', startMin: 900, endMin: 960, durMin: 60, main: false, nap: false }] } } };
  assert.equal(WR.deriveDay('2026-12-22', acc, {}).band_flag, 'no_main_sleep');
});
t('heart rate: wear time and sleeping heart rate', () => {
  const D = '2026-12-20', acc = { days: {} }; const pts = [sleepPt(D, 1380, 360)];
  const base = Date.UTC(2026, 11, 20) - 19800e3;
  for (let m = -60; m < 360; m++) pts.push({ heartRate: { sampleTime: { physicalTime: iso(new Date(base + m * 60000 + 5000)), utcOffset: '19800s' }, beatsPerMinute: '60' } });
  for (let m = 360; m < 600; m++) pts.push({ heartRate: { sampleTime: { physicalTime: iso(new Date(base + m * 60000)), utcOffset: '19800s' }, beatsPerMinute: '90' } });
  WR.ingestPoints(acc, pts); WR.finishHeartRate(acc);
  assert.equal(acc.days[D].wearMin, 600); assert.equal(acc.days[D].sleepHr, 60); assert.equal(acc.days['2026-12-19'].wearMin, 60); assert.equal(acc.hr, undefined);
});
t('a 5-minute step interval is spread over its minutes', () => {
  const acc = { days: {} }; const p = stepPt('2026-12-20', 23, 58, 50, false); p.steps.interval.endTime = iso(new Date(Date.parse(p.steps.interval.startTime) + 300000));
  WR.ingestPoints(acc, [p]); assert.equal(acc.days['2026-12-20'].steps[1438], 10); assert.equal(acc.days['2026-12-21'].steps[2], 10);
});
t('merge keeps earlier days and replaces re-pulled ones', () => {
  const a = { days: { d1: { steps: { 5: 1 }, sleep: [], rhr: 60 }, d2: { steps: { 6: 2 }, sleep: [] } } }, b = { days: { d2: { steps: { 7: 3 }, sleep: [{ endMin: 1 }], rhr: null }, d3: { steps: {}, sleep: [] } } };
  const m = WR.mergeBand(a, b); assert.deepEqual(Object.keys(m.days), ['d1', 'd2', 'd3']); assert.deepEqual(m.days.d2.steps, { 7: 3 }); assert.equal(m.days.d1.rhr, 60);
});

// demonstration data and the analysis tables
t('demo data builds tables and correlations', () => {
  const today = '2026-12-29', st = WR.makeDemo(today);
  assert.equal(st.demo, true); assert.equal(st.profile.studyId, 'DEMO-01');
  const daily = WR.dailyRows(st, today), weekly = WR.weeklyRows(st), visits = WR.visitRows(st, today);
  assert.equal(daily.length, 21); assert.equal(weekly.length, 3); assert.equal(visits.length, 3);
  assert(daily.every(r => r.wmt_min != null && r.wake_time), 'every demo day has a wake-to-movement time');
  assert.equal(daily[20].first_hour_share_pct, null, 'today is not a completed day');
  assert(daily[19].first_hour_share_pct > 0);
  assert(daily.some(r => r.temp_dev_own_c != null));
  assert.equal(visits[0].flare_confirmed, null); assert.equal(visits[1].flare_das28, 1); assert.equal(visits[1].flare_confirmed, 1); assert.equal(visits[2].flare_das28, 0);
  const ph = WR.phase1([{ daily, visits }]);
  assert.equal(ph.daily.length, WR.PAIRS_DAILY.length); assert(ph.daily[0].spearman.r > 0.3, 'demo is built so that WMT follows stiffness: r=' + ph.daily[0].spearman.r);
  global.__demo = { st, daily, weekly, visits };
});
t('xlsx workbook and ics are written', () => {
  const { st, daily, weekly, visits } = global.__demo;
  const sheets = [{ name: 'Read_me', rows: WR.DICTIONARY }, WR.rowsToSheet('Daily', daily), WR.rowsToSheet('Weekly', weekly), WR.rowsToSheet('Visits', visits)];
  fs.writeFileSync(__dirname + '/out.xlsx', Buffer.from(WR.buildXlsx(sheets)));
  const ics = WR.buildIcs([{ title: 'WATCH-RA morning task', hour: 6, minute: 30, startYmd: '2026-12-29' }, { title: 'Methotrexate', hour: 9, minute: 0, byday: 'SU', startYmd: '2026-12-29' }]);
  assert(/RRULE:FREQ=DAILY/.test(ics) && /BYDAY=SU/.test(ics)); fs.writeFileSync(__dirname + '/out.ics', ics);
  fs.writeFileSync(__dirname + '/demo_daily.json', JSON.stringify(daily));
});
t('weekly rows: each hand photo is its own column; an old both-hands photo counts for both', () => {
  const rows = WR.weeklyRows({ profile: { studyId: 'X', enrolDate: '2026-12-01' }, weekly: [{ date: '2026-12-07', photoR: 'hand_R_2026-12-07' }, { date: '2026-12-14', photoId: 'hand_2026-12-14' }, { date: '2026-12-21' }] });
  assert.deepEqual(rows.map(r => [r.hand_photo_right, r.hand_photo_left]), [[1, 0], [1, 1], [0, 0]]); assert.equal('hand_photo' in rows[0], false);
});
t('dates', () => { assert.equal(WR.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(WR.daysBetween('2026-12-29', '2027-01-05'), 7); assert.equal(WR.hhmm(370), '06:10'); assert.equal(WR.isHoliday('2027-01-26'), true); assert.equal(WR.weekday('2026-12-29'), 2); });
t('server copy: a state split into documents and put together again gives the same tables', () => {
  const st = WR.makeDemo('2026-12-31'), today = '2026-12-31'; st.cloud = { kind: 'patient' };
  st.sessions[0].raw = { taps: [[1, 2, 3], [4, 5, 6]], strokes: [[[0, 1, 2]]], keys: [[10, '4']], target: '4821390576' };
  const docs = JSON.parse(JSON.stringify(WR.cloudDocs(st)));
  (function noNested(v, inArr) { if (Array.isArray(v)) { assert(!inArr, 'a list inside a list would be refused by the database'); v.forEach(x => noNested(x, true)); } else if (v && typeof v === 'object') Object.values(v).forEach(x => noNested(x, false)); })(docs, false);
  assert(Object.values(docs.days).every(d => JSON.stringify(d).length < 900000));
  assert.equal(docs.root.kind, 'patient'); assert.equal('pxPerMm' in docs.root.settings, false); assert.equal('pinHash' in docs.root.settings, false); assert.equal(JSON.stringify(docs).includes('clientId'), false);
  const blank = { v: 1, demo: false, settings: { wmtThreshold: 10 }, profile: null, sessions: [], daily: {}, weekly: [], medlog: {}, visits: [], band: { days: {} }, stars: 0 };
  const back = WR.stateFromDocs(docs, blank);
  assert.deepEqual(back.sessions[0].raw, st.sessions[0].raw);
  assert.deepEqual(WR.dailyRows(back, today), WR.dailyRows(st, today)); assert.deepEqual(WR.weeklyRows(back), WR.weeklyRows(st)); assert.deepEqual(WR.visitRows(back), WR.visitRows(st));
});
t('server copy: a change in one day changes the fingerprint of that day only', () => {
  const st = WR.makeDemo('2026-12-31'), a = WR.cloudDocs(st), d = Object.keys(a.days)[3];
  st.daily[d] = Object.assign({}, st.daily[d], { ems: 6 }); const b = WR.cloudDocs(st);
  const diff = Object.keys(b.days).filter(k => WR.hash(a.days[k]) !== WR.hash(b.days[k]));
  assert.deepEqual(diff, [d]); assert.equal(WR.hash(a.root), WR.hash(b.root));
});
console.log(ok + ' passed');
