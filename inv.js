/* WATCH-RA app, investigator side: enrolment, screen size, clinic visit, band data, output, settings. */
(function () {
  'use strict';
  var APP = window.APP, el = APP.el, svg = APP.svg, add = APP.add, go = APP.go, toast = APP.toast, ask = APP.ask;
  var DAYS = WR.WEEKDAYS.map(function (d, i) { return [d, i]; });
  var API = 'https://health.googleapis.com/v4/users/me/dataTypes/';
  var SCOPES = ['activity_and_fitness', 'health_metrics_and_measurements', 'sleep'].map(function (s) { return 'https://www.googleapis.com/auth/googlehealth.' + s + '.readonly'; });
  var CARD_MM = 53.98; /* short edge of a bank or identity card (ISO/IEC 7810 ID-1) */
  var run = { token: null, log: [], pooled: null };

  /* ------------------------------------------------------------ entry */
  APP.openInv = function () {
    var S = APP.S;
    if (!S.settings.pinHash) return go('inv');
    APP.pinPad('Investigator PIN').then(function (pin) {
      if (pin == null) return;
      APP.hashPin(pin).then(function (h) { if (h === S.settings.pinHash) go('inv'); else toast('Wrong PIN'); });
    });
  };
  APP.startEnrol = function () {
    APP.pinPad('Set a 4-digit investigator PIN').then(function (p1) {
      if (p1 == null) return;
      APP.pinPad('Enter the PIN again').then(function (p2) {
        if (p2 == null) return;
        if (p1 !== p2) { toast('The two PINs did not match'); return; }
        APP.hashPin(p1).then(function (h) { APP.S = APP.blank(); APP.S.settings.pinHash = h; go('inv-profile', { first: true }); });
      });
    });
  };
  APP.restore = function () {
    pickFiles('.json', false).then(function (files) {
      if (!files.length) return;
      readText(files[0]).then(function (txt) {
        var j; try { j = JSON.parse(txt); } catch (e) { toast('This is not a WATCH-RA backup file'); return; }
        if (!j || j.app !== 'WATCH-RA' || !j.state) { toast('This is not a WATCH-RA backup file'); return; }
        APP.S = j.state; var ids = Object.keys(j.photos || {}), p = Promise.resolve();
        ids.forEach(function (id) { p = p.then(function () { return APP.photoPut(id, j.photos[id]); }); });
        p.then(function () { APP.save(); toast('Backup restored'); go(APP.S.profile ? 'home' : 'welcome'); });
      });
    });
  };
  function pickFiles(accept, multiple) {
    return new Promise(function (res) {
      var i = el('input', { type: 'file', accept: accept, multiple: multiple, style: 'display:none', onchange: function () { res([].slice.call(i.files || [])); i.remove(); } });
      document.body.appendChild(i); i.click();
    });
  }
  function readText(f) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result)); }; r.onerror = rej; r.readAsText(f); }); }

  /* ------------------------------------------------------------ form builder */
  function field(def, obj) {
    var v = obj[def.k], ctl, id = 'f-' + def.k;
    if (def.type === 'select') {
      ctl = el('select', { id: id, onchange: function () { obj[def.k] = def.num ? (ctl.value === '' ? null : +ctl.value) : ctl.value; } }, el('option', { value: '', text: 'Choose' }),
        def.options.map(function (o) { var val = Array.isArray(o) ? o[1] : o, lab = Array.isArray(o) ? o[0] : o; return el('option', { value: val, selected: String(v) === String(val) && v != null && v !== '', text: lab }); }));
    } else if (def.type === 'multi') {
      var arr = obj[def.k] = (obj[def.k] || []).slice(); ctl = el('div', { class: 'opts', id: id });
      var draw = function () {
        ctl.textContent = '';
        def.options.forEach(function (o, i) { var val = Array.isArray(o) ? o[1] : o, lab = Array.isArray(o) ? o[0] : o, on = arr.indexOf(val) >= 0;
          ctl.appendChild(el('button', { class: 'opt' + (on ? ' on' : ''), type: 'button', id: id + '-' + i, onclick: function () { var k = arr.indexOf(val); if (k >= 0) arr.splice(k, 1); else arr.push(val); draw(); } }, lab)); });
      }; draw();
      return el('div', { class: 'stack', style: 'gap:5px' }, el('div', { style: 'font-weight:600;font-size:15.5px', text: def.label }), def.hint ? el('small', { class: 'sub', text: def.hint }) : null, ctl);
    } else if (def.type === 'yesno') {
      return el('div', { class: 'stack', style: 'gap:5px' }, el('div', { style: 'font-weight:600;font-size:15.5px', text: def.label }), APP.choice([['Yes', true], ['No', false]], v, function (x) { obj[def.k] = x; }, id));
    } else {
      ctl = el('input', { id: id, type: def.type, value: v == null ? '' : v, min: def.min, max: def.max, step: def.step, inputmode: def.type === 'number' ? 'decimal' : null, placeholder: def.ph, autocomplete: 'off',
        oninput: function () { obj[def.k] = def.type === 'number' ? (ctl.value === '' ? null : +ctl.value) : ctl.value.trim(); } });
    }
    return el('label', { class: 'f' }, def.label + (def.req ? ' *' : ''), def.hint ? el('small', { text: def.hint }) : null, ctl);
  }
  function missing(defs, obj) { return defs.filter(function (d) { return d.req && (obj[d.k] == null || obj[d.k] === ''); }).map(function (d) { return d.label; }); }

  var OCC = ['Group 1: fingers, fine repetitive work (typist, data entry, clerk, goldsmith, embroiderer)', 'Group 2: fingers and wrists, grip and pinch (tailor, cobbler, weaver, barber, packer)',
    'Group 3: wrists and hands, forceful or kneading (homemaker, cook, potter, washerman)', 'Group 4: wrists, elbows and shoulders, tool use (carpenter, mechanic, electrician, plumber)',
    'Group 5: shoulders and neck, overhead work (wall painter, plasterer, teacher at the board)', 'Group 6: back and shoulders, lifting and carrying (labourer, mason, farmer, nursing staff)',
    'Group 7: knees and hips, squatting or climbing (tile layer, gardener, lineman)', 'Group 8: feet and ankles, long standing or walking (shop staff, guard, waiter, delivery worker)',
    'Group 9: whole body, high demand (armed forces serving, police, fire service, sportsperson)', 'Group 10: spine, long sitting with vibration (driver, heavy vehicle operator)',
    'Group 11: low physical load, mostly seated (manager, banker, lawyer, shopkeeper at counter)', 'Group 12: student', 'Group 13: retired or ex-serviceman, not working', 'Group 14: not working due to illness', 'Group 15: unemployed, seeking work', 'Group 16: other'];
  var PROFILE = [
    { k: 'studyId', label: 'Study ID', type: 'text', req: true, hint: 'A code such as WR-001. Do not enter the name or service number.' },
    { k: 'enrolDate', label: 'Date of enrolment', type: 'date', req: true },
    { k: 'consentDate', label: 'Written informed consent taken on', type: 'date', req: true },
    { k: 'age', label: 'Age in years', type: 'number', min: 18, max: 100, req: true },
    { k: 'sex', label: 'Sex', type: 'select', options: ['Female', 'Male'], req: true },
    { k: 'hand', label: 'Dominant hand', type: 'select', options: ['Right', 'Left'], req: true },
    { k: 'raYears', label: 'Years since diagnosis of RA', type: 'number', min: 0, max: 80, step: 0.5 },
    { k: 'sero', label: 'RF or anti-CCP', type: 'select', options: ['Positive', 'Negative', 'Not known'] },
    { k: 'enrich', label: 'Flare-enrichment criterion', type: 'select', req: true, options: ['Flare needing treatment change in the past 12 months', 'Planned glucocorticoid or DMARD taper', 'Both', 'Neither (pilot testing only)'] },
    { k: 'mtxDose', label: 'Methotrexate, mg per week', type: 'number', min: 0, max: 30, step: 2.5, hint: 'Write 0 if not on methotrexate.' },
    { k: 'mtxDay', label: 'Methotrexate day', type: 'select', num: true, options: DAYS },
    { k: 'folicDays', label: 'Folic acid days', type: 'multi', options: DAYS },
    { k: 'hcq', label: 'Hydroxychloroquine', type: 'yesno' }, { k: 'ssz', label: 'Sulfasalazine', type: 'yesno' }, { k: 'lef', label: 'Leflunomide', type: 'yesno' },
    { k: 'pred', label: 'Prednisolone, mg per day', type: 'number', min: 0, max: 60, step: 0.5, hint: 'Write 0 if none.' },
    { k: 'occupation', label: 'Occupation group', type: 'select', options: OCC, hint: 'Grouped by the body region the work loads most. Study-specific grouping.' },
    { k: 'demand', label: 'Physical demand of work', type: 'select', options: ['Mostly sitting', 'Standing or walking, light loads', 'Regular lifting or forceful hand use', 'Heavy manual work'] },
    { k: 'workHours', label: 'Work hours per day', type: 'number', min: 0, max: 24, step: 0.5 },
    { k: 'offDays', label: 'Weekly off days', type: 'multi', options: DAYS },
    { k: 'handConditions', label: 'Other hand conditions', type: 'multi', options: ['Peripheral neuropathy', 'Carpal tunnel syndrome', 'Dupuytren contracture', 'Burn scar', 'Finger amputation', 'Fixed hand deformity'], hint: 'Leave empty if none.' },
    { k: 'sharedPhone', label: 'Does anyone else use this phone?', type: 'select', options: ['No', 'Yes'] },
    { k: 'usualWake', label: 'Usual waking time', type: 'time' },
    { k: 'weeklyDay', label: 'Day of the weekly report', type: 'select', num: true, options: DAYS, req: true },
    { k: 'bandIssued', label: 'Band issued on', type: 'date' }, { k: 'bandReturned', label: 'Band returned on', type: 'date' },
    { k: 'bandAccount', label: 'Study Google account of the band', type: 'text', hint: 'A label for your record. One study account for each patient is advised.' }
  ];

  function backInv() { go('inv'); }
  APP._dataUrlBytes = function (d) { return dataUrlBytes(d); };
  function page(title, back, kids) { return [APP.header(title, back), APP.demoBanner(), APP.remote ? el('div', { class: 'note', id: 'remoteNote', text: 'Server copy of ' + ((APP.S.profile || {}).studyId || 'a new participant') + '. Changes are saved on the study server.' }) : null].concat(kids); }

  /* ------------------------------------------------------------ investigator menu */
  function vInv() {
    var S = APP.S, p = S.profile, t = APP.today(), n = completeness();
    function item(label, sub, view, id) { return el('button', { class: 'card', type: 'button', id: id, style: 'text-align:left;cursor:pointer;width:100%', onclick: function () { go(view); } }, el('h2', { text: label }), el('p', { class: 'sub', text: sub })); }
    return page(APP.remote ? 'Participant' : 'Investigator', function () { if (APP.remote) APP.closeRemote(); else go('home'); }, [
      el('div', { class: 'card' }, el('h3', { text: p.studyId + ', study day ' + (WR.daysBetween(p.enrolDate, t) + 1) }),
        el('div', { class: 'scroll' }, el('table', { class: 't', id: 'tblComplete' },
          el('tr', null, el('th', { text: 'Item' }), el('th', { text: 'Done' }), el('th', { text: 'Expected' })),
          el('tr', null, el('td', { text: 'Task sessions' }), el('td', { text: n.sessions }), el('td', { text: n.sessionsExp })),
          el('tr', null, el('td', { text: 'Stiffness reports' }), el('td', { text: n.ems }), el('td', { text: n.days })),
          el('tr', null, el('td', { text: 'Weekly reports' }), el('td', { text: n.weekly }), el('td', { text: n.weeklyExp })),
          el('tr', null, el('td', { text: 'Days with band data' }), el('td', { text: n.band }), el('td', { text: n.days })),
          el('tr', null, el('td', { text: 'Clinic visits' }), el('td', { text: n.visits }), el('td', { text: '' })))),
        S.settings.pxPerMm ? null : el('div', { class: 'banner', text: APP.remote ? 'The participant has not yet set the screen size on the phone.' : 'Screen size is not set. Set it before the first study session.' })),
      item('Clinic visit', 'Joint counts, CRP and patient global. DAS28-CRP is calculated.', 'inv-visit', 'm-visit'),
      item('Band data', 'Link the Fitbit data and see the daily read-outs.', 'inv-band', 'm-band'),
      item('Output', 'Phase 1 correlations, Excel workbook, backup and photos.', 'inv-output', 'm-output'),
      item('Patient profile', 'Enrolment details.', 'inv-profile', 'm-profile'),
      APP.remote ? null : item('Screen size', S.settings.pxPerMm ? 'Set: ' + S.settings.pxPerMm.toFixed(2) + ' pixels per mm.' : 'Not set.', 'inv-calib', 'm-calib'),
      item('Settings', 'Task windows, thresholds, reminders, PIN, erase.', 'inv-settings', 'm-settings'),
      item('Guide', 'Set-up steps and the checklist for a patient test.', 'inv-guide', 'm-guide')]);
  }
  function completeness() {
    var S = APP.S, p = S.profile, t = APP.today(), days = Math.max(0, WR.daysBetween(p.enrolDate, t));
    var ses = S.sessions.filter(function (s) { return s.valid !== false && s.date < t; }), seen = {};
    ses.forEach(function (s) { seen[s.date + s.slot] = 1; });
    var ems = 0, band = 0, d;
    for (d = p.enrolDate; d < t; d = WR.addDays(d, 1)) { if ((S.daily[d] || {}).ems != null) ems++; var b = S.band.days[d]; if (b && (Object.keys(b.steps || {}).length || (b.sleep || []).length)) band++; }
    return { days: days, sessions: Object.keys(seen).length, sessionsExp: days * 2, ems: ems, weekly: S.weekly.length, weeklyExp: Math.floor(days / 7), band: band, visits: S.visits.length };
  }

  /* ------------------------------------------------------------ profile */
  function vProfile(arg) {
    var S = APP.S, first = arg && arg.first, p = Object.assign({ enrolDate: APP.today(), consentDate: '', weeklyDay: null, folicDays: [], offDays: [], handConditions: [], usualWake: '06:00' }, S.profile || {});
    /* A volunteer who only tests the app has no rheumatoid arthritis: the two study-entry fields are optional. */
    var volunteer = !!(S.cloud && S.cloud.kind === 'volunteer');
    var defs = volunteer ? PROFILE.map(function (d) { return d.k === 'enrich' || d.k === 'consentDate' ? Object.assign({}, d, { req: false }) : d; }) : PROFILE;
    return page(first ? (APP.remote ? 'Enrol: profile' : 'Enrol a patient') : (APP.remote ? 'Profile' : 'Patient profile'), first ? function () { if (APP.remote) APP.closeRemote(); else { APP.S = null; go('welcome'); } } : backInv, [
      el('div', { class: 'note', text: 'Enter only what is on the case sheet. No name, address or service number is stored in this app.' }),
      volunteer ? el('div', { class: 'note', id: 'volNote', text: 'Volunteer testing the app: the consent date and the flare criterion may be left blank. Volunteer records are marked in the workbook.' }) : null,
      el('div', { class: 'card' }, defs.map(function (d) { return field(d, p); })),
      el('button', { class: 'btn', type: 'button', id: 'profileSave', onclick: function () {
        var miss = missing(defs, p);
        if (miss.length) { toast('Fill in: ' + miss.join(', ')); return; }
        if (p.enrolDate > APP.today()) { toast('The enrolment date is in the future'); return; }
        S.profile = p;
        if (APP.remote) { APP.afterRemoteProfile(first); return; }
        APP.save(); toast('Saved');
        if (first) go('inv-calib', { first: true }); else go('inv');
      } }, first ? (APP.remote ? 'Save and enrol' : 'Save and set the screen size') : 'Save')]);
  }

  /* ------------------------------------------------------------ screen size (pixels per mm) */
  function vCalib(arg) {
    var S = APP.S, first = arg && arg.first, w = Math.round((S.settings.pxPerMm || 6.3) * CARD_MM);
    var bar = el('div', { class: 'calbar', id: 'calBar' }), info = el('p', { class: 'sub', id: 'calInfo' });
    var range = el('input', { type: 'range', id: 'calRange', min: 200, max: Math.max(520, window.innerWidth), step: 1, value: w, style: 'width:100%', oninput: function () { w = +range.value; draw(); } });
    function draw() { bar.style.width = w + 'px'; range.value = w; info.textContent = 'Bar: ' + w + ' pixels. Scale: ' + (w / CARD_MM).toFixed(2) + ' pixels per mm.'; }
    draw();
    return page('Screen size', first ? (S.cloud && S.settings.pxPerMm ? function () { go('home'); } : null) : backInv, [
      el('div', { class: 'card' }, el('p', { class: 'q', text: 'Match the bar to the short edge of a bank card' }),
        el('p', { class: 'sub', text: 'Hold any bank, ATM or PVC identity card upright against the screen, its short edge (53.98 mm) along the bar. Move the slider until the bar is exactly as long as the edge. The task then has the same size in millimetres on every phone.' })),
      el('div', { style: 'margin:0 -16px;background:#fff;padding:14px 0;border-top:1px solid #cfd8dc;border-bottom:1px solid #cfd8dc' }, bar),
      range,
      el('div', { class: 'rowgap' }, el('button', { class: 'btn ghost', type: 'button', id: 'calMinus', onclick: function () { w--; draw(); } }, '\u2212 1'), el('button', { class: 'btn ghost', type: 'button', id: 'calPlus', onclick: function () { w++; draw(); } }, '+ 1')),
      info,
      el('button', { class: 'btn', type: 'button', id: 'calSave', onclick: function () {
        var k = w / CARD_MM; if (k < 3.5 || k > 12) { toast('This value is not plausible. Check the card and the bar.'); return; }
        S.settings.pxPerMm = Math.round(k * 1000) / 1000; APP.save(); toast('Screen size saved'); go(first ? 'home' : 'inv');
      } }, 'Save')]);
  }

  /* ------------------------------------------------------------ clinic visit */
  function vVisit() {
    var S = APP.S, v = run.visit || (run.visit = { date: APP.today(), tender: [], swollen: [], rx: 'none' });
    var out = el('div', { class: 'note', id: 'dasOut' });
    function calc() {
      v.tjc = v.tender.length; v.sjc = v.swollen.length; v.das = WR.das28crp(v.tjc, v.sjc, v.crp, v.gh);
      out.textContent = 'Tender ' + v.tjc + ' of 28, swollen ' + v.sjc + ' of 28. ' + (v.das == null ? 'Enter CRP and patient global to see DAS28-CRP.' : 'DAS28-CRP ' + v.das.toFixed(2) + ' (' + WR.dasCategory(v.das) + ').');
    }
    function num(k, label, attrs, hint) {
      var i = el('input', Object.assign({ type: 'number', id: 'v-' + k, inputmode: 'decimal', value: v[k] == null ? '' : v[k], oninput: function () { v[k] = i.value === '' ? null : +i.value; calc(); } }, attrs));
      return el('label', { class: 'f' }, label, hint ? el('small', { text: hint }) : null, i);
    }
    calc();
    var rows = WR.visitRows(S, APP.today());
    return page('Clinic visit', backInv, [
      rows.length ? el('div', { class: 'card' }, el('h3', { text: 'Visits recorded' }), el('div', { class: 'scroll' }, el('table', { class: 't', id: 'tblVisits' },
        el('tr', null, ['Date', 'TJC', 'SJC', 'CRP', 'GH', 'DAS28-CRP', 'Change', 'Flare'].map(function (h) { return el('th', { text: h }); })),
        rows.map(function (r) { return el('tr', null, [r.date, r.tjc28, r.sjc28, r.crp_mg_l, r.patient_global_0_100, r.das28_crp == null ? '' : r.das28_crp.toFixed(2), r.das28_change_from_baseline == null ? '' : r.das28_change_from_baseline.toFixed(2), r.flare_confirmed == null ? '' : (r.flare_confirmed ? 'Yes' : 'No')].map(function (c) { return el('td', { text: c == null ? '' : c }); })); })))) : null,
      el('div', { class: 'card' }, el('h3', { text: 'New visit' }),
        el('label', { class: 'f' }, 'Date of visit', el('input', { type: 'date', id: 'v-date', value: v.date, max: APP.today(), onchange: function (e) { v.date = e.target.value; } })),
        el('p', { class: 'q', text: 'Tender joints (28-joint count)' }), APP.jointMap(v.tender, calc, 'v-tender'),
        el('p', { class: 'q', text: 'Swollen joints (28-joint count)' }), APP.jointMap(v.swollen, calc, 'v-swollen'),
        num('crp', 'CRP, mg/L', { min: 0, max: 500, step: 0.1 }),
        num('gh', 'Patient global assessment of health, 0 to 100 mm', { min: 0, max: 100, step: 1 }, '0 = very well, 100 = very poor.'),
        num('ems', 'Morning stiffness by history, minutes', { min: 0, max: 720, step: 5 }),
        num('esr', 'ESR, mm in the first hour (optional)', { min: 0, max: 200, step: 1 }),
        el('p', { class: 'q', text: 'Treatment change at this visit' }),
        APP.choice([['None', 'none'], ['Glucocorticoid started or increased', 'steroid'], ['DMARD added or dose increased', 'dmard'], ['Both', 'both']], v.rx, function (x) { v.rx = x; }, 'v-rx', true),
        out,
        el('button', { class: 'btn', type: 'button', id: 'visitSave', onclick: function () {
          calc(); if (v.das == null) { toast('Enter CRP and patient global (0 to 100)'); return; }
          if (!v.date || v.date > APP.today()) { toast('Check the date of the visit'); return; }
          S.visits = S.visits.filter(function (x) { return x.date !== v.date; }); S.visits.push(JSON.parse(JSON.stringify(v)));
          S.visits.sort(function (a, b) { return a.date < b.date ? -1 : 1; }); run.visit = null; APP.save(); toast('Visit saved'); go('inv-visit');
        } }, 'Save the visit')),
      el('p', { class: 'sub', text: 'DAS28-CRP = 0.56\u221ATJC28 + 0.28\u221ASJC28 + 0.36 ln(CRP + 1) + 0.014 GH + 0.96. The DAS28 is under copyright of its developers. Obtain the licence before formal study use.' })]);
  }

  /* ------------------------------------------------------------ band data */
  function log(line) { run.log.push(APP.clock() + '  ' + line); var n = document.getElementById('bandLog'); if (n) { n.textContent = run.log.join('\n'); n.scrollTop = n.scrollHeight; } }
  function apiGet(path) {
    return fetch(API + path, { headers: { Authorization: 'Bearer ' + run.token, Accept: 'application/json' } }).then(function (r) {
      return r.text().then(function (txt) {
        var j = null; try { j = JSON.parse(txt); } catch (e) { /* not JSON */ }
        if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + ((j && j.error && j.error.message) || txt.slice(0, 240)));
        return j || {};
      });
    });
  }
  function listAll(type, filter, pageSize, onPage) {
    var total = 0, pages = 0;
    function next(tok) {
      var q = '?pageSize=' + pageSize + (filter ? '&filter=' + encodeURIComponent(filter) : '') + (tok ? '&pageToken=' + encodeURIComponent(tok) : '');
      return apiGet(type + '/dataPoints' + q).then(function (j) {
        var pts = j.dataPoints || []; total += pts.length; pages++; onPage(pts);
        return j.nextPageToken && pages < 500 ? next(j.nextPageToken) : total;
      });
    }
    return next(null);
  }
  /* Tries each filter spelling in turn, so that one refused spelling does not stop the pull. */
  function pull(type, filters, pageSize, acc, off) {
    var i = 0;
    function attempt() {
      return listAll(type, filters[i], pageSize, function (pts) { WR.ingestPoints(acc, pts, off); }).then(function (n) { log(type + ': ' + n + ' records'); return n; }, function (e) {
        log(type + ': refused (' + e.message + ')' + (i + 1 < filters.length ? ', trying another filter' : ''));
        i++; return i < filters.length ? attempt() : 0;
      });
    }
    return attempt();
  }
  function pullBand(from, to, withHr) {
    var acc = { days: {}, hr: {} }, off = -new Date().getTimezoneOffset() * 60, end = WR.addDays(to, 1);
    function between(field, a, b, time) { var t = time ? 'T00:00:00' : ''; return field + ' >= "' + a + t + '" AND ' + field + ' < "' + b + t + '"'; }
    function both(field, a, b) { return [between(field, a, b, false), between(field, a, b, true)]; }
    run.log = []; log('Pull ' + from + ' to ' + to + ' started');
    var chain = pull('steps', both('steps.interval.civil_start_time', from, end), 10000, acc, off)
      .then(function () { return pull('sleep', both('sleep.interval.civil_end_time', from, WR.addDays(end, 1)), 25, acc, off); })
      .then(function () { return pull('daily-resting-heart-rate', [between('daily_resting_heart_rate.date', from, end, false)], 1000, acc, off); })
      .then(function () { return pull('daily-heart-rate-variability', [between('daily_heart_rate_variability.date', from, end, false)], 1000, acc, off); })
      .then(function () { return pull('daily-sleep-temperature-derivations', [between('daily_sleep_temperature_derivations.date', from, end, false)], 1000, acc, off); })
      .then(function () { return pull('sedentary-period', both('sedentary_period.interval.civil_start_time', from, end), 10000, acc, off); });
    if (withHr) {
      var days = []; for (var d = WR.addDays(from, -1); d <= to; d = WR.addDays(d, 1)) days.push(d);
      days.forEach(function (d) {
        chain = chain.then(function () {
          var n1 = WR.addDays(d, 1), utcA = new Date(WR.parseYmd(d).setHours(0, 0, 0, 0)).toISOString(), utcB = new Date(WR.parseYmd(n1).setHours(0, 0, 0, 0)).toISOString();
          return pull('heart-rate', [between('heart_rate.sample_time.civil_time', d, n1, true), 'heart_rate.sample_time.physical_time >= "' + utcA + '" AND heart_rate.sample_time.physical_time < "' + utcB + '"'], 10000, acc, off);
        });
      });
    }
    return chain.then(function () { return storeBand(acc, 'api'); });
  }
  function storeBand(acc, source) {
    WR.finishHeartRate(acc); var S = APP.S;
    S.band = WR.mergeBand(S.band, WR.packBand(acc)); S.band.source = source; S.band.pulledAt = new Date().toISOString(); APP.save();
    var n = Object.keys(acc.days).length; log('Stored ' + n + ' day(s) of band data on this phone'); return n;
  }
  function signIn() {
    var S = APP.S;
    if (!S.settings.clientId) { toast('Enter the OAuth client ID in Settings first'); return; }
    function ask2() {
      try {
        google.accounts.oauth2.initTokenClient({ client_id: S.settings.clientId, scope: SCOPES.join(' '), callback: function (r) {
          if (r && r.access_token) { run.token = r.access_token; log('Signed in. Access is read-only and lasts about one hour.'); APP.render(); } else log('Sign-in did not return a token: ' + JSON.stringify(r || {}));
        }, error_callback: function (e) { log('Sign-in stopped: ' + (e && (e.type || e.message) || 'unknown')); } }).requestAccessToken();
      } catch (e) { log('Sign-in failed: ' + e.message); }
    }
    if (window.google && google.accounts && google.accounts.oauth2) return ask2();
    var s = el('script', { src: 'https://accounts.google.com/gsi/client', async: true });
    s.onload = ask2; s.onerror = function () { log('Google sign-in could not load. It needs the installed app and an internet connection.'); toast('Google sign-in is not available here'); };
    document.head.appendChild(s);
  }
  function vBand() {
    var S = APP.S, p = S.profile, t = APP.today();
    var from = el('input', { type: 'date', id: 'b-from', value: p.bandIssued || p.enrolDate, max: t }), to = el('input', { type: 'date', id: 'b-to', value: p.bandReturned && p.bandReturned < t ? p.bandReturned : t, max: t });
    var hr = el('input', { type: 'checkbox', id: 'b-hr', checked: true, style: 'width:22px;height:22px' });
    var tok = el('textarea', { id: 'b-token', placeholder: 'Paste an access token here', spellcheck: 'false' });
    var rows = WR.dailyRows(S, t).filter(function (r) { return r.has_band; }).slice(-14).reverse();
    function f(v, d) { return v == null ? '' : (d != null ? v.toFixed(d) : v); }
    return page('Band data', backInv, [
      el('div', { class: 'card' }, el('div', { class: 'row' }, el('h3', { text: 'Fitbit band, through the Google Health API' }), el('span', { class: 'pill ' + (run.token ? 'good' : 'mute'), text: run.token ? 'Signed in' : 'Not signed in' })),
        el('p', { class: 'sub', text: 'The app reads steps, sleep, heart rate and night skin temperature. It asks for read-only access and does not ask for location.' }),
        el('button', { class: 'btn', type: 'button', id: 'b-signin', onclick: signIn }, 'Sign in with the study Google account'),
        el('p', { class: 'sub', text: 'Or paste an access token from the Google OAuth 2.0 Playground. The token is not stored.' }), tok,
        el('button', { class: 'btn ghost', type: 'button', id: 'b-useToken', onclick: function () { var v = tok.value.trim(); if (v.length < 20) { toast('Paste the token first'); return; } run.token = v; tok.value = ''; toast('Token accepted for this session'); APP.render(); } }, 'Use this token'),
        el('div', { class: 'rowgap' }, el('label', { class: 'f' }, 'From', from), el('label', { class: 'f' }, 'To', to)),
        el('label', { style: 'display:flex;gap:10px;align-items:center' }, hr, el('span', { text: 'Include heart rate samples (wear time, sleeping heart rate). Slower.' })),
        el('button', { class: 'btn', type: 'button', id: 'b-pull', disabled: !run.token, onclick: function (e) {
          if (!from.value || !to.value || from.value > to.value) { toast('Check the dates'); return; }
          if (WR.daysBetween(from.value, to.value) > 89) { toast('Pull 90 days or fewer at a time'); return; }
          e.target.disabled = true;
          pullBand(from.value, to.value, hr.checked).then(function (n) { toast(n + ' day(s) stored'); APP.render(); }, function (err) { log('Stopped: ' + err.message); e.target.disabled = false; });
        } }, 'Pull band data'),
        el('button', { class: 'btn ghost', type: 'button', id: 'b-import', onclick: function () {
          pickFiles('.json', true).then(function (files) {
            var acc = { days: {}, hr: {} }, off = -new Date().getTimezoneOffset() * 60, chain = Promise.resolve(), total = 0;
            files.forEach(function (file) { chain = chain.then(function () { return readText(file); }).then(function (txt) {
              var j = JSON.parse(txt), pts = Array.isArray(j) ? j : (j.dataPoints || []);
              if (pts.length && pts[0].dataPoints) pts = [].concat.apply([], pts.map(function (x) { return x.dataPoints || []; }));
              var n = WR.ingestPoints(acc, pts, off), c = 0, k; for (k in n) if (k !== 'other') c += n[k]; total += c; log(file.name + ': ' + c + ' records read');
            }); });
            chain.then(function () { if (!total) { toast('No band records found in the file'); return; } storeBand(acc, 'file'); APP.render(); }, function () { toast('The file could not be read as Google Health API JSON'); });
          });
        } }, 'Import saved API files (.json)'),
        el('div', { class: 'log', id: 'bandLog', text: run.log.join('\n') || 'The log of the pull appears here.' }),
        el('button', { class: 'link', type: 'button', onclick: function () { try { navigator.clipboard.writeText(run.log.join('\n')).then(function () { toast('Log copied'); }, function () { toast('Copy is not allowed here'); }); } catch (e) { toast('Copy is not allowed here'); } } }, 'Copy the log')),
      el('div', { class: 'card' }, el('h3', { text: 'Daily read-outs, last 14 days with band data' }),
        rows.length ? el('div', { class: 'scroll' }, el('table', { class: 't', id: 'tblBand' },
          el('tr', null, ['Date', 'Wake', 'WMT min', '1st h %', 'Steps', 'Awak.', 'RHR', 'HRV', 'Temp \u0394', 'Wear h'].map(function (h) { return el('th', { text: h }); })),
          rows.map(function (r) { return el('tr', null, [r.date.slice(5), r.wake_time, f(r.wmt_min), f(r.first_hour_share_pct, 1), f(r.day_steps), f(r.awakenings_n), f(r.rhr_bpm), f(r.hrv_rmssd_ms, 1), f(r.temp_dev_own_c != null ? r.temp_dev_own_c : r.temp_dev_device_c, 2), f(r.wear_h, 1)].map(function (c) { return el('td', { text: c }); })); })))
          : el('p', { class: 'sub', text: 'No band data on this phone yet.' }),
        el('p', { class: 'sub', text: 'WMT = wake-to-movement time. 1st h % = first-hour activity share. Temp \u0394 = night wrist temperature against the patient\u2019s own median.' }))]);
  }

  /* ------------------------------------------------------------ output */
  function fmtR(o) { return !o || o.r == null ? '\u2013' : o.r.toFixed(2); }
  function fmtP(o) { return !o || o.p == null ? '' : (o.p < 0.001 ? '<0.001' : o.p.toFixed(3)); }
  function corrTable(ph, id) {
    var single = ph.patients === 1, head = single ? ['Pair', 'r', 'P', 'n'] : ['Pair', 'Within-patient r', 'P', 'n', 'Across-patient r', 'P', 'n'];
    function row(c, daily) {
      var cells = [c.label];
      if (single) { var o = daily ? c.spearman : c.rm; cells.push(fmtR(o), fmtP(o), o ? o.n : 0); }
      else cells.push(fmtR(c.rm), fmtP(c.rm), c.rm.n, daily ? '' : fmtR(c.spearman), daily ? '' : fmtP(c.spearman), daily ? '' : c.spearman.n);
      return el('tr', null, cells.map(function (x, i) { return el('td', { class: i === 0 ? 'l' : '', text: x }); }));
    }
    return el('div', { class: 'scroll' }, el('table', { class: 't', id: id }, el('tr', null, head.map(function (h) { return el('th', { text: h }); })),
      el('tr', null, el('th', { colspan: head.length, style: 'text-align:left', text: 'Day level' + (single ? ' (Spearman, days of this patient)' : ' (repeated-measures correlation)') })), ph.daily.map(function (c) { return row(c, true); }),
      el('tr', null, el('th', { colspan: head.length, style: 'text-align:left', text: 'Visit level' + (single ? ' (within this patient, visits)' : '') })), ph.visit.map(function (c) { return row(c, false); })));
  }
  function chartDaily(rows, visits) {
    var W = 340, padL = 34, padR = 10, pw = W - padL - padR, n = rows.length, H = 312;
    var wrap = el('div', { class: 'viz', style: 'position:relative' }), g = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Wake-to-movement time and reported morning stiffness, by study day' });
    function X(i) { return padL + (n > 1 ? i * pw / (n - 1) : pw / 2); }
    function panel(y0, h, title, key, max, ticks, draw) {
      g.appendChild(svg('text', { class: 'ttl', x: padL, y: y0 - 8 }, title));
      ticks.forEach(function (tk) { var y = y0 + h - tk / max * h; g.appendChild(svg('line', { x1: padL, x2: W - padR, y1: y, y2: y, stroke: 'var(--grid)', 'stroke-width': 1 })); g.appendChild(svg('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end' }, String(tk))); });
      draw(function (v) { return y0 + h - Math.min(v, max) / max * h; });
    }
    var wm = rows.map(function (r) { return r.wmt_min; }).filter(function (v) { return v != null; }), wmax = Math.max(10, Math.ceil(Math.max.apply(null, wm.concat([10])) / 10) * 10);
    panel(34, 96, 'Wake-to-movement time, minutes (band)', 'wmt_min', wmax, [0, wmax / 2, wmax], function (Y) {
      var d = '', pen = false;
      rows.forEach(function (r, i) { if (r.wmt_min == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(r.wmt_min).toFixed(1) + ' '; pen = true; });
      g.appendChild(svg('path', { d: d, fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      rows.forEach(function (r, i) { if (r.wmt_min != null) g.appendChild(svg('circle', { cx: X(i), cy: Y(r.wmt_min), r: 3, fill: 'var(--series-1)', stroke: '#fff', 'stroke-width': 1.5 })); });
    });
    panel(178, 80, 'Reported morning stiffness, code 0 to 5 (patient)', 'ems_code', 5, [0, 5], function (Y) {
      var bw = Math.max(3, Math.min(10, pw / Math.max(n, 1) - 2));
      rows.forEach(function (r, i) { if (r.ems_code == null || r.ems_code > 5) return; var y = Y(r.ems_code), base = Y(0); g.appendChild(svg('rect', { x: X(i) - bw / 2, y: Math.min(y, base - 1.5), width: bw, height: Math.max(1.5, base - y), rx: 2, fill: 'var(--series-1)' })); });
    });
    visits.forEach(function (v) {
      var i = rows.findIndex(function (r) { return r.date === v.date; }); if (i < 0 || v.das28_crp == null) return;
      [[34, 130], [178, 258]].forEach(function (seg) { g.appendChild(svg('line', { x1: X(i), x2: X(i), y1: seg[0], y2: seg[1], stroke: '#191919', 'stroke-width': 1 })); });
      g.appendChild(svg('text', { x: Math.min(W - 36, Math.max(padL + 32, X(i))), y: 290 + (v.visit_no % 2) * 14, 'text-anchor': 'middle', style: 'fill:#191919;font-weight:700' }, 'DAS28 ' + v.das28_crp.toFixed(2)));
    });
    if (n) { g.appendChild(svg('text', { x: padL, y: 270, 'text-anchor': 'start' }, 'Day 1')); g.appendChild(svg('text', { x: W - padR, y: 270, 'text-anchor': 'end' }, 'Day ' + n)); }
    var tip = el('div', { class: 'tip', style: 'display:none' }), hit = svg('rect', { x: padL - 6, y: 20, width: pw + 12, height: 240, fill: 'transparent' });
    function show(e) {
      var b = g.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W, i = Math.max(0, Math.min(n - 1, Math.round((x - padL) / pw * (n - 1)))), r = rows[i]; if (!r) return;
      tip.textContent = APP.fmtDate(r.date) + ': ' + (r.wmt_min == null ? 'no band value' : r.wmt_min + ' min') + ', ' + (r.ems_code == null ? 'no report' : WR.EMS[r.ems_code].label.toLowerCase());
      tip.style.display = 'block'; tip.style.left = Math.max(0, Math.min(b.width - 210, X(i) / W * b.width - 100)) + 'px'; tip.style.top = '0px';
    }
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show); hit.addEventListener('pointerleave', function () { tip.style.display = 'none'; });
    g.appendChild(hit); wrap.appendChild(g); wrap.appendChild(tip);
    return wrap;
  }
  function profileRow(S) {
    var p = S.profile || {}, r = {}, k;
    PROFILE.forEach(function (d) { var v = p[d.k]; if (d.type === 'multi') v = (v || []).map(function (x) { return typeof x === 'number' ? WR.WEEKDAYS[x] : x; }).join('; '); else if (d.k === 'mtxDay' || d.k === 'weeklyDay') v = v == null ? '' : WR.WEEKDAYS[v]; else if (d.type === 'yesno') v = v == null ? '' : (v ? 1 : 0); r[d.k] = v == null ? '' : v; });
    var st = S.settings || {}; r.px_per_mm = st.pxPerMm || ''; r.wmt_threshold_steps = st.wmtThreshold || 10; r.demonstration_data = S.demo ? 1 : 0; r.app_version = WR.VERSION;
    for (k in r) if (typeof r[k] === 'boolean') r[k] = r[k] ? 1 : 0;
    return r;
  }
  function sessionRows(S) {
    return (S.sessions || []).map(function (s) {
      var r = { study_id: (S.profile || {}).studyId || '', date: s.date, slot: s.slot, clock_time: s.clock, in_window: s.in_window, valid: s.valid === false ? 0 : 1, screen_size_set: s.calibrated, px_per_mm: s.pxPerMm, screen_px: s.screen || '' }, k;
      for (k in s.m) r[k] = s.m[k];
      return r;
    });
  }
  function buildWorkbook(states, day) {
    var sets = states.map(function (S) { return { daily: WR.dailyRows(S, day), visits: WR.visitRows(S, day) }; }), ph = WR.phase1(sets), cat = function (f) { return [].concat.apply([], states.map(f)); };
    var info = [['WATCH-RA Phase 1 workbook'], ['App version', WR.VERSION], ['Exported on', day], ['Patients in this file', states.length],
      ['Demonstration data present', states.some(function (S) { return S.demo; }) ? 'YES: made-up values, not patient data' : 'No'], ['Statistics', 'Day level: Spearman (one patient) or repeated-measures correlation (pooled). Visit level: Spearman on patient means across patients; repeated-measures correlation within patients.'], [''], ['']];
    var corr = [['level', 'pair', 'x', 'y', 'within_patient_r', 'within_P', 'within_n', 'across_patient_spearman_r', 'across_P', 'across_n']];
    ph.daily.forEach(function (c) { var o = states.length === 1 ? c.spearman : c.rm; corr.push(['day', c.label, c.x, c.y, o.r == null ? '' : WR.round(o.r, 3), o.p == null ? '' : WR.round(o.p, 4), o.n, '', '', '']); });
    ph.visit.forEach(function (c) { corr.push(['visit', c.label, c.x, c.y, c.rm.r == null ? '' : WR.round(c.rm.r, 3), c.rm.p == null ? '' : WR.round(c.rm.p, 4), c.rm.n, c.spearman.r == null ? '' : WR.round(c.spearman.r, 3), c.spearman.p == null ? '' : WR.round(c.spearman.p, 4), c.spearman.n]); });
    return WR.buildXlsx([{ name: 'Read_me', rows: info.concat(WR.DICTIONARY), widths: [16, 34, 90, 46] },
      WR.rowsToSheet('Profile', states.map(profileRow)), WR.rowsToSheet('Daily', cat(function (S, i) { return sets[i].daily; })), WR.rowsToSheet('Weekly', cat(function (S) { return WR.weeklyRows(S); })),
      WR.rowsToSheet('Visits', cat(function (S, i) { return sets[i].visits; })), WR.rowsToSheet('Task_sessions', cat(sessionRows)), { name: 'Correlations', rows: corr, widths: [8, 62, 30, 22, 16, 10, 10, 26, 10, 10] }]);
  }
  function dataUrlBytes(u) { var b = atob(u.split(',')[1] || ''), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function vOutput() {
    var S = APP.S, t = APP.today(), daily = WR.dailyRows(S, t), visits = WR.visitRows(S, t), ph = WR.phase1([{ daily: daily, visits: visits }]), id = S.profile.studyId;
    var pooledBox = el('div', { id: 'pooledBox' });
    if (run.pooled) add(pooledBox, [el('p', { class: 'sub', text: run.pooled.states.length + ' patients pooled.' }), corrTable(run.pooled.ph, 'tblPooled'),
      el('button', { class: 'btn ghost', type: 'button', onclick: function () { APP.saveFile('WATCH-RA_pooled_' + t + '.xlsx', buildWorkbook(run.pooled.states, t), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); } }, 'Download the pooled workbook')]);
    return page('Output', backInv, [
      el('div', { class: 'card' }, el('h3', { text: id + ': digital morning stiffness against the patient\u2019s report' }), chartDaily(daily, visits),
        el('p', { class: 'sub', text: 'Vertical lines mark clinic visits. Touch the chart to read a day.' })),
      el('div', { class: 'card' }, el('h3', { text: 'Phase 1 correlations, this patient' }), corrTable(ph, 'tblCorr'),
        el('p', { class: 'sub', text: 'Exploratory. One patient gives within-patient values only. A dash means fewer than 3 pairs.' })),
      el('div', { class: 'card' }, el('h3', { text: 'Files' }),
        el('button', { class: 'btn', type: 'button', id: 'o-xlsx', onclick: function () { APP.saveFile('WATCH-RA_' + id + '_' + t + '.xlsx', buildWorkbook([S], t), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); } }, 'Download the Excel workbook'),
        el('button', { class: 'btn ghost', type: 'button', id: 'o-json', onclick: function () { APP.photoAll().then(function (ph2) { APP.saveFile('WATCH-RA_' + id + '_' + t + '_backup.json', JSON.stringify({ app: 'WATCH-RA', version: WR.VERSION, exportedAt: new Date().toISOString(), state: S, photos: ph2 }), 'application/json'); }); } }, 'Download the backup (all data and photos)'),
        el('button', { class: 'btn ghost', type: 'button', id: 'o-photos', onclick: function () { APP.photoAll().then(function (ph2) { var ids = Object.keys(ph2); if (!ids.length) { toast(APP.remote ? 'No hand photos on the server yet' : 'No hand photos on this phone'); return; } APP.saveFile('WATCH-RA_' + id + '_hand_photos.zip', WR.zipStore(ids.map(function (k) { return { name: id + '_' + k + '.jpg', data: dataUrlBytes(ph2[k]) }; })), 'application/zip'); }); } }, 'Download the hand photos'),
        el('p', { class: 'sub', text: 'The workbook has 7 sheets: Read_me, Profile, Daily, Weekly, Visits, Task_sessions and Correlations. It opens in Excel and imports into SPSS.' })),
      el('div', { class: 'card' }, el('h3', { text: 'Pooled analysis' }), el('p', { class: 'sub', text: 'Add the backup files of the other patients. Across-patient and within-patient correlations are then calculated together.' }),
        el('button', { class: 'btn ghost', type: 'button', id: 'o-pool', onclick: function () {
          pickFiles('.json', true).then(function (files) {
            var states = [S], chain = Promise.resolve();
            files.forEach(function (f) { chain = chain.then(function () { return readText(f); }).then(function (txt) { var j = JSON.parse(txt); if (j && j.app === 'WATCH-RA' && j.state && j.state.profile && !states.some(function (x) { return x.profile.studyId === j.state.profile.studyId; })) states.push(j.state); }); });
            chain.then(function () {
              if (states.length < 2) { toast('No other patient was found in the files'); return; }
              run.pooled = { states: states, ph: WR.phase1(states.map(function (x) { return { daily: WR.dailyRows(x, t), visits: WR.visitRows(x, t) }; })) }; APP.render();
            }, function () { toast('A file could not be read'); });
          });
        } }, 'Add backup files of other patients'), pooledBox)]);
  }

  /* ------------------------------------------------------------ settings */
  function vSettings() {
    var S = APP.S, st = S.settings, p = S.profile;
    function tm(k, label) { var i = el('input', { type: 'time', id: 's-' + k, value: WR.hhmm(st[k]), onchange: function () { var a = i.value.split(':'); if (a.length === 2) { st[k] = +a[0] * 60 + +a[1]; APP.save(); } } }); return el('label', { class: 'f' }, label, i); }
    function tog(k, label) { return el('div', { class: 'stack', style: 'gap:5px' }, el('div', { style: 'font-weight:600;font-size:15.5px', text: label }), APP.choice([['On', true], ['Off', false]], !!st[k], function (v) { st[k] = v; APP.save(); }, 's-' + k)); }
    var thr = el('input', { type: 'number', id: 's-thr', min: 1, max: 60, step: 1, value: st.wmtThreshold, onchange: function () { var v = +thr.value; if (v >= 1 && v <= 60) { st.wmtThreshold = v; APP.save(); } } });
    var cid = el('input', { type: 'text', id: 's-clientId', value: st.clientId || '', placeholder: '0000000000-xxxx.apps.googleusercontent.com', autocomplete: 'off', onchange: function () { st.clientId = cid.value.trim(); APP.save(); } });
    var hol = el('textarea', { id: 's-hol', placeholder: '2027-03-04', onchange: function () { st.holidays = hol.value.split(/\s+/).filter(function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(x); }); APP.save(); } }); hol.value = (st.holidays || []).join('\n');
    return page('Settings', backInv, [
      el('div', { class: 'card' }, el('h3', { text: 'Task windows' }), el('div', { class: 'rowgap' }, tm('amFrom', 'Morning from'), tm('amTo', 'Morning to')), el('div', { class: 'rowgap' }, tm('pmFrom', 'Afternoon from'), tm('pmTo', 'Afternoon to')),
        tog('anyTime', 'Allow the task at any time (bench testing only)'), tog('askWake', 'Ask the waking time before the morning task'), tog('askStiffness', 'Ask the duration of morning stiffness once a day')),
      el('div', { class: 'card' }, el('h3', { text: 'Band read-outs' }), el('label', { class: 'f' }, 'Steps in one minute that count as movement', el('small', { text: 'Operational threshold for wake-to-movement time. Lock it before the Phase 1 analysis. Daily values are recalculated from the stored minute data.' }), thr),
        el('label', { class: 'f' }, 'Google OAuth client ID', el('small', { text: 'From the Google Cloud project of the study. See the Guide.' }), cid),
        el('label', { class: 'f' }, 'State and local holidays, one date per line', el('small', { text: '26 January, 15 August and 2 October are already included.' }), hol)),
      el('div', { class: 'card' }, el('h3', { text: 'Reminders' }), el('p', { class: 'sub', text: 'This version does not send its own alerts. The calendar file below puts the reminders into the phone calendar: both tasks every day, the weekly report, methotrexate and folic acid.' }),
        el('button', { class: 'btn ghost', type: 'button', id: 's-ics', onclick: function () {
          var by = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], w = (p.usualWake || '06:00').split(':'), wm = +w[0] * 60 + +w[1] + 20, t = APP.today(), ev = [
            { title: 'WATCH-RA morning task', hour: Math.floor(wm / 60) % 24, minute: wm % 60, startYmd: t, note: 'Open WATCH-RA and do the 20-second task.' },
            { title: 'WATCH-RA afternoon task', hour: Math.floor(st.pmFrom / 60), minute: st.pmFrom % 60, startYmd: t, note: 'Open WATCH-RA and do the 20-second task.' },
            { title: 'WATCH-RA weekly report', hour: 18, minute: 0, byday: by[+p.weeklyDay], startYmd: t, note: 'About 3 minutes.' }];
          if (p.mtxDose) ev.push({ title: 'Methotrexate today', hour: 9, minute: 0, byday: by[+p.mtxDay || 0], startYmd: t, note: 'Mark it in WATCH-RA after taking it.' });
          if ((p.folicDays || []).length) ev.push({ title: 'Folic acid today', hour: 9, minute: 0, byday: p.folicDays.map(function (d) { return by[+d]; }).join(','), startYmd: t, note: '' });
          APP.saveFile('WATCH-RA_reminders.ics', WR.buildIcs(ev), 'text/calendar');
        } }, 'Download the calendar file')),
      APP.remote ? null : el('div', { class: 'card' }, el('h3', { text: 'Security and data' }),
        el('button', { class: 'btn ghost', type: 'button', id: 's-pin', onclick: function () { APP.pinPad('New 4-digit PIN').then(function (a) { if (a == null) return; APP.pinPad('Enter the new PIN again').then(function (b) { if (b == null) return; if (a !== b) { toast('The two PINs did not match'); return; } APP.hashPin(a).then(function (h) { st.pinHash = h; APP.save(); toast('PIN changed'); }); }); }); } }, 'Change the investigator PIN'),
        el('button', { class: 'btn danger', type: 'button', id: 's-erase', onclick: function () {
          ask('Erase everything on this phone?', 'All data of ' + p.studyId + ' on this phone will be removed. Download the backup first. This cannot be undone.', [['Go back', false, 'ghost'], ['Erase', true, 'danger']]).then(function (y) {
            if (!y) return; ask('Are you sure?', 'Erase all WATCH-RA data on this phone now.', [['Go back', false, 'ghost'], ['Yes, erase', true, 'danger']]).then(function (y2) {
              if (!y2) return; try { localStorage.removeItem('watchra.v1'); } catch (e) { /* nothing stored */ } APP.photoClear().then(function () { APP.S = null; run.token = null; run.pooled = null; go('welcome'); });
            });
          });
        } }, 'Erase all data on this phone')),
      el('p', { class: 'sub', text: 'WATCH-RA ' + WR.VERSION + (APP.remote ? '. Server copy.' : '. Demonstration version: storage on this phone only.') })]);
  }

  /* ------------------------------------------------------------ guide */
  function vGuide() {
    function sec(title, items, ordered) { return el('div', { class: 'card guide' }, el('h3', { text: title }), el(ordered === false ? 'ul' : 'ol', null, items.map(function (i) { return el('li', null, i); }))); }
    return page('Guide', backInv, [
      sec('A. Put the app on the patient\u2019s phone', ['Place the app folder on any web host with an https address. The app has no server part.', 'Open the address in Chrome on the Android phone.', 'Chrome menu, then "Add to Home screen". The app now opens like any other app and works without internet.', 'Enrol the patient, then set the screen size with a bank card.']),
      sec('B. Band', ['Create one Google account for each patient, for the study only. Do not use the patient\u2019s personal account.', 'Install the Google Health app on the patient\u2019s phone and sign in with the study account. Pair the Fitbit Inspire 3.', 'Band on the non-dominant wrist, day and night. Charge it during the bath.', 'Open the Google Health app once a day so that the band syncs.']),
      sec('C. Link the band data (once, by the investigator)', ['Google Cloud console: create a project and enable "Google Health API".', 'Google Auth Platform: user type External. Add each study account under Test users.', 'Data access: add the three read-only scopes of the Google Health API (activity and fitness, health metrics and measurements, sleep).', 'Credentials: create an OAuth client ID of type Web application. Under Authorised JavaScript origins, enter the https address of this app.', 'Copy the client ID into Settings. Then Band data, sign in, pull.', 'If sign-in fails, get a token from the Google OAuth 2.0 Playground with the same scopes and paste it on the Band data screen.']),
      sec('D. At each clinic visit', ['Clinic visit: joint counts, CRP, patient global.', 'Band data: sign in and pull from the last visit to today.', 'Output: download the Excel workbook and the backup. Keep both on the department computer.']),
      sec('E. Checklist for the first patients', ['Does every patient finish the task without help after one practice?', 'Time taken for the task and for the weekly report.', 'Days with both sessions done, and days with band data.', 'Does the band wake time agree with the waking time the patient enters?', 'Any difficulty with the joint map or the hand photograph.'], false),
      el('div', { class: 'note', text: 'Limits of this version: Android and Chrome only; reminders through the phone calendar; no weather or air quality data; the weekly questions are in the investigators\u2019 own wording, not the licensed RA Flare Questionnaire text.' })]);
  }

  APP.views.inv = vInv; APP.views['inv-profile'] = vProfile; APP.views['inv-calib'] = vCalib; APP.views['inv-visit'] = vVisit;
  APP.views['inv-band'] = vBand; APP.views['inv-output'] = vOutput; APP.views['inv-settings'] = vSettings; APP.views['inv-guide'] = vGuide;
  APP._buildWorkbook = buildWorkbook; APP._run = run; APP._pullBand = pullBand;
})();
