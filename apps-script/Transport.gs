/**
 * Transport.gs — Grape flat transport (0.9.0, Benz 21 Dec 2026).
 *
 * Same idea as Orange's flat transport, but in km: every day a listed person sends a Grape EOD, the
 * "Transport ledger" tab (Grape Attendance sheet) gets ONE row: km + toll for that day. One payment per
 * person per day, however many venues / EODs. Check-in without EOD = no transport.
 *
 * Money is NOT worked out here. The expense sheet's GrapeImport.gs (Monday 00:40) copies the rows into
 * Reimbursements as a Car claim (Distance km + Toll), so the Reimbursements Settings km rate (by Expense
 * Date: ฿7.25 before 1 Jan 2027, ฿5.5 from 1 Jan 2027) sets the amount.
 *
 *   Status "Auto"            → imported already approved ("Auto – flat ledger (Grape)").
 *   Status "Needs approval"  → imported unapproved (Yu checks, Benz approves in Reimbursements).
 *     Reasons: sunday / holiday, late EOD (after transportGraceDays), check-in far from venue or no GPS,
 *     manual entry by a lead. EOD far from venue (e.g. sent from home) is shown in Flags only.
 *   Status "No EOD"          → the day lost its EOD (check-in replaced); km 0, never imported.
 *
 * Rows are never deleted. Once a row is in Reimbursements (Claim ID filled), km / toll / status never
 * change; if the evidence changes later the row says "EVIDENCE CHANGED AFTER IMPORT".
 * The Note column is yours: it is kept on every rebuild.
 *
 * Settings (Grape Attendance → Settings, JSON values):
 *   transportPeople     [{"employee_id":"VN-TH-…","email":"…@linewise.io","km":140,"toll":90,"from":"yyyy-mm-dd"}]
 *                       optional "to":"yyyy-mm-dd" (last paid day). km / toll per day.
 *   transportGraceDays  1   (EOD counts as on time if sent by 23:59 this many days after the work day)
 *   transportReimbId    id of "VisionLab - Expense Reimbursement & Payables Response"
 *
 * Trigger: transportJob every 15 min (installTransportTrigger, run once).
 */

ATT_DEFAULTS.transportPeople = [];   // set in Settings: only listed people get flat transport
ATT_DEFAULTS.transportGraceDays = 1;
ATT_DEFAULTS.transportReimbId = '';   // set in Settings (kept out of the public repo)

var TR_LEDGER = 'Transport ledger', TR_CHECK = 'Transport check';
var TR_COLS = ['Key', 'Date', 'Employee ID', 'Name', 'Email', 'Day type', 'Km', 'Toll (THB)', 'Rate (THB/km)', 'Expected (THB)',
  'Venues', 'EOD IDs', 'First check-in', 'Last EOD sent', 'Flags', 'Status', 'Pay run (Mon)', 'Claim ID', 'Stage', 'Batch', 'Note', 'Updated at'];
var TR_CHECK_COLS = ['Pay run (Mon)', 'Days', 'Km', 'Toll (THB)', 'Expected (THB)', 'In Reimbursements (THB)', 'Rejected (THB)', 'Not imported yet (THB)', 'Difference (THB)', 'Status', 'Updated at'];
var TR_FLAG_TH = { sunday: 'วันอาทิตย์', holiday: 'วันหยุดนักขัตฤกษ์', late_eod: 'ส่ง EOD ช้า', far_checkin: 'เข้างานไกลจากร้าน', no_gps: 'เข้างานไม่มี GPS',
  manual: 'หัวหน้าบันทึกแทน', far_eod: 'ส่ง EOD ไกลจากร้าน (ไม่ต้องอนุมัติ)', car_claim: 'มีเคลมรถวันเดียวกัน (Yu ตรวจ)' };
var TR_NEEDS = ['sunday', 'holiday', 'late_eod', 'far_checkin', 'no_gps', 'manual'];

/** Pure logic (tested in tests/transport.test.js). */
var TRANSPORT = {
  /** Pay run = the Monday after the day (Mon → next Mon, Sun → next day). */
  payRun: function (date) { var d = ATTC.dow(date); return ATTC.addDays(date, d === 0 ? 1 : 8 - d); },
  /** Reimbursements car rate for a date. rates: { old, newFrom, new } */
  rate: function (rates, date) {
    if (!rates || !isFinite(rates.old)) return null;
    return rates.newFrom && isFinite(rates['new']) && date >= rates.newFrom ? rates['new'] : rates.old;
  },
  /**
   * Build ledger rows.
   * inp: { cfg, sessions[], eods[], prev: {key: row}, rates, claims: {key: {claim, stage, batch}}, carClaims: {email|date: ['RB-…']}, now }
   * -> rows (objects keyed by TR_COLS), sorted by date then employee.
   */
  build: function (inp) {
    var cfg = inp.cfg, people = cfg.transportPeople || [], grace = Number(cfg.transportGraceDays);
    if (!isFinite(grace)) grace = 1;
    var radius = Number(cfg.gpsRadiusM) || 200, nowIso = inp.now;
    var eodBySess = {}; (inp.eods || []).forEach(function (e) { if (e.session_id && e.mode !== 'practice') eodBySess[e.session_id] = e; });
    var days = {};
    (inp.sessions || []).forEach(function (s) {
      if (s.status === 'replaced' || s.mode === 'practice') return;
      var date = wd_(s.work_date), k = s.employee_id + '|' + date;
      (days[k] = days[k] || []).push({ s: s, e: eodBySess[s.session_id] || null });
    });
    var out = {}, prev = inp.prev || {};
    people.forEach(function (p) {
      var emp = String(p.employee_id || ''); if (!emp) return;
      Object.keys(days).forEach(function (k) {
        var date = k.slice(emp.length + 1);
        if (k.indexOf(emp + '|') !== 0 || (p.from && date < p.from) || (p.to && date > p.to)) return;
        var list = days[k].sort(function (a, b) { return ATT.parseTime(a.s.photo_time) - ATT.parseTime(b.s.photo_time); });
        var withEod = list.filter(function (x) { return x.e; });
        var key = 'GR|' + k;
        if (!withEod.length && !prev[key]) return;   // check-in only, never had a row → no transport
        var first = list[0], last = withEod[withEod.length - 1] || null, flags = [];
        var type = ATTC.dayType(cfg, date);
        if (type === 'rest') flags.push('sunday');
        if (type === 'holiday') flags.push('holiday');
        if (last) {
          var sentDate = ATT.bkkDate(ATT.parseTime(last.e.server_time) || ATT.parseTime(last.e.submit_time));
          if (sentDate > ATTC.addDays(date, grace)) flags.push('late_eod');
        }
        var fs = String(first.s.flags || '').split(',');
        var dist = numOrNull_(first.s.distance_m);
        if (fs.indexOf('far') >= 0 || (dist != null && dist > radius)) flags.push('far_checkin');
        else if (fs.indexOf('gps_none') >= 0 || dist == null) flags.push('no_gps');
        if (list.some(function (x) { return x.s.entered_by || (x.e && x.e.entered_by); })) flags.push('manual');
        if (withEod.some(function (x) { var d = numOrNull_(x.e.distance_m); return String(x.e.flags || '').split(',').indexOf('far') >= 0 || (d != null && d > radius); })) flags.push('far_eod');
        var cc = (inp.carClaims || {})[String(p.email || '').toLowerCase() + '|' + date];
        var needs = flags.some(function (f) { return TR_NEEDS.indexOf(f) >= 0; });
        var km = withEod.length ? Number(p.km) || 0 : 0, toll = withEod.length ? Number(p.toll) || 0 : 0;
        var rate = TRANSPORT.rate(inp.rates, date);
        var row = {
          'Key': key, 'Date': date, 'Employee ID': emp, 'Name': p.name || first.s.employee_name || '', 'Email': p.email || '',
          'Day type': type === 'rest' ? 'Sunday' : type === 'holiday' ? 'Holiday' : 'Work',
          'Km': km, 'Toll (THB)': toll, 'Rate (THB/km)': rate == null ? '' : rate,
          'Expected (THB)': rate == null || !withEod.length ? '' : Math.round((km * rate + toll) * 100) / 100,
          'Venues': list.map(function (x) { return x.s.venue_name; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join(', '),
          'EOD IDs': withEod.map(function (x) { return x.e.eod_id; }).join(','),
          'First check-in': first.s.photo_time || '', 'Last EOD sent': last ? (last.e.server_time || last.e.submit_time || '') : '',
          'Flags': flags.map(function (f) { return TR_FLAG_TH[f] || f; }).concat(cc ? ['มีเคลมรถวันเดียวกัน: ' + cc.join(', ') + ' (Yu ตรวจ)'] : []).join(' · '),
          'Status': !withEod.length ? 'No EOD' : needs ? 'Needs approval' : 'Auto',
          'Pay run (Mon)': TRANSPORT.payRun(date), 'Claim ID': '', 'Stage': '', 'Batch': '', 'Note': '', 'Updated at': nowIso
        };
        var old = prev[key], cl = (inp.claims || {})[key];
        if (old) row['Note'] = old['Note'] || '';
        if (cl) {
          row['Claim ID'] = cl.claim || ''; row['Stage'] = cl.stage || ''; row['Batch'] = cl.batch || '';
          if (old) {   // imported: frozen. Keep what was imported; only say if the evidence changed.
            ['Day type', 'Km', 'Toll (THB)', 'Rate (THB/km)', 'Expected (THB)', 'Status', 'Pay run (Mon)'].forEach(function (c) { row[c] = old[c]; });
            var changed = String(old['EOD IDs'] || '').replace(/,?EVIDENCE.*$/, '') !== row['EOD IDs'];
            if (changed && row['Flags'].indexOf('EVIDENCE CHANGED AFTER IMPORT') < 0) row['Flags'] = 'EVIDENCE CHANGED AFTER IMPORT (now: ' + (row['EOD IDs'] || 'no EOD') + ') · ' + row['Flags'];
            if (changed) row['EOD IDs'] = old['EOD IDs'];
          }
        }
        out[key] = row;
      });
    });
    Object.keys(prev).forEach(function (k) {   // rows are never deleted
      if (out[k]) return;
      var o = Object.assign({}, prev[k]), cl = (inp.claims || {})[k];
      if (cl) { o['Claim ID'] = cl.claim || ''; o['Stage'] = cl.stage || ''; o['Batch'] = cl.batch || ''; }
      if (!cl && o['Status'] !== 'No EOD') { o['Status'] = 'No EOD'; o['Km'] = 0; o['Toll (THB)'] = 0; o['Expected (THB)'] = ''; o['Updated at'] = nowIso; }
      out[k] = o;
    });
    return Object.keys(out).map(function (k) { return out[k]; })
      .sort(function (a, b) { return a['Date'] < b['Date'] ? -1 : a['Date'] > b['Date'] ? 1 : (a['Employee ID'] < b['Employee ID'] ? -1 : 1); });
  },
  /** Weekly check: ledger vs Reimbursements. claimRows: [{ payRun, amount, stage }] for GRFLAT rows. */
  check: function (rows, claimRows, nowIso) {
    var by = {};
    var g = function (pr) { return by[pr] = by[pr] || { pr: pr, days: 0, km: 0, toll: 0, exp: 0, imp: 0, rej: 0, notImp: 0 }; };
    rows.forEach(function (r) {
      if (r['Status'] === 'No EOD' || !(Number(r['Km']) > 0)) return;
      var x = g(r['Pay run (Mon)']), e = Number(r['Expected (THB)']) || 0;
      x.days++; x.km += Number(r['Km']) || 0; x.toll += Number(r['Toll (THB)']) || 0; x.exp += e;
      if (!r['Claim ID']) x.notImp += e;
    });
    (claimRows || []).forEach(function (c) {
      var x = g(c.payRun);
      if (/reject/i.test(c.stage)) x.rej += c.amount; else x.imp += c.amount;
    });
    var r2 = function (v) { return Math.round(v * 100) / 100; };
    return Object.keys(by).sort().reverse().map(function (k) {
      var x = by[k], diff = r2(x.exp - x.notImp - x.imp - x.rej);
      return [x.pr, x.days, x.km, x.toll, r2(x.exp), r2(x.imp), r2(x.rej), r2(x.notImp), diff, Math.abs(diff) < 0.01 ? 'OK' : 'CHECK', nowIso];
    });
  }
};

// ---------------- sheets ----------------
function trSheet_(name, cols) {
  var book = ss_('ATT'), sh = book.getSheetByName(name);
  if (!sh) { sh = book.insertSheet(name); sh.getRange(1, 1, 1, cols.length).setValues([cols]); sh.setFrozenRows(1); }
  return sh;
}
function trReadLedger_(sh) {
  var v = sh.getDataRange().getValues(), h = v[0].map(String), out = {};
  v.slice(1).forEach(function (r) {
    if (!r[0]) return;
    var o = {}; h.forEach(function (c, i) { o[c] = r[i] instanceof Date ? CORE.nowIso(r[i]).slice(0, String(c) === 'Date' || String(c) === 'Pay run (Mon)' ? 10 : 99) : r[i]; });
    out[o['Key']] = o;
  });
  return out;
}
/** Reimbursements: car rate settings, GRFLAT claim status, other car claims (for the info flag). */
function trReimb_(cfg) {
  var res = { rates: null, claims: {}, claimRows: [], carClaims: {} };
  if (!cfg.transportReimbId) return res;
  var book = SpreadsheetApp.openById(cfg.transportReimbId);
  var st = book.getSheetByName('Settings');
  if (st) {
    var sv = st.getRange(1, 1, 20, 2).getValues(), find = function (re) { for (var i = 0; i < sv.length; i++) if (re.test(String(sv[i][0]))) return sv[i][1]; return null; };
    var nf = find(/new rate from/i);
    res.rates = { old: Number(find(/^car\s*—\s*per km$/i)), newFrom: nf instanceof Date ? ATT.bkkDate(nf.getTime()) : wd_(nf), 'new': Number(find(/^car\s*—\s*per km \(new\)/i)) };
  }
  var sh = book.getSheetByName('Reimbursements'); if (!sh) return res;
  var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x).trim().toLowerCase(); });
  var c = function (pfx) { return h.findIndex(function (x) { return x.indexOf(pfx) === 0; }); };
  var cDet = c('details'), cClaim = c('claim id'), cStage = c('stage'), cBatch = c('batch'), cAmt = c('line amount'), cRun = c('pay run'),
    cEmail = c('email'), cDate = c('expense date'), cType = c('expense type');
  v.slice(1).forEach(function (r) {
    var det = String(r[cDet] || ''), m = det.match(/GRFLAT:([^\s]+)/);
    if (m) {
      var info = { claim: r[cClaim], stage: r[cStage], batch: r[cBatch] };
      m[1].split(',').forEach(function (k) { res.claims[k] = info; });
      var pr = r[cRun] instanceof Date ? ATT.bkkDate(r[cRun].getTime()) : ATT.hrDate(r[cRun]);
      res.claimRows.push({ payRun: pr, amount: Number(r[cAmt]) || 0, stage: String(r[cStage] || '') });
      return;
    }
    if (!/transportation/i.test(String(r[cType])) || /reject/i.test(String(r[cStage]))) return;
    var d = r[cDate] instanceof Date ? ATT.bkkDate(r[cDate].getTime()) : ATT.hrDate(r[cDate]);
    var k = String(r[cEmail] || '').trim().toLowerCase() + '|' + d;
    (res.carClaims[k] = res.carClaims[k] || []).push(String(r[cClaim] || '?'));
  });
  return res;
}

/** 15-min trigger. Safe to run by hand. */
function transportJob() {
  if (!attOn_()) return 'ATT_ID not set';
  // 0.9.1: only writes its own two tabs, so it does not take the script lock (it held it for the whole run and blocked
  // check-ins / EODs). A cache flag stops two runs overlapping.
  var cache = CacheService.getScriptCache();
  if (cache.get('tr_running')) return 'busy';
  cache.put('tr_running', '1', 300);
  try {
    var cfg = attCfg_(), sh = trSheet_(TR_LEDGER, TR_COLS), prev = trReadLedger_(sh), reimb = { rates: null, claims: {}, claimRows: [], carClaims: {} };
    try { reimb = trReimb_(cfg); } catch (e) { health_('transport_reimb_error', String(e && e.message || e)); }
    var names = {}; attTbl_('DCs').all().forEach(function (d) { names[d.employee_id] = dcName_(d); });
    var people = (cfg.transportPeople || []).map(function (p) { return Object.assign({ name: names[p.employee_id] || '' }, p); });
    var rows = TRANSPORT.build({ cfg: Object.assign({}, cfg, { transportPeople: people }), sessions: attTbl_('Sessions').all(), eods: attTbl_('EODs').all(),
      prev: prev, rates: reimb.rates, claims: reimb.claims, carClaims: reimb.carClaims, now: CORE.nowIso() });
    var data = rows.map(function (r) { return TR_COLS.map(function (c) { return r[c] == null ? '' : r[c]; }); });
    var last = sh.getLastRow();
    sh.getRange(1, 1, 1, TR_COLS.length).setValues([TR_COLS]);
    if (last > 1) sh.getRange(2, 1, last - 1, TR_COLS.length).clearContent();
    if (data.length) {   // text columns stay text (dates must not turn into Date cells); Km / Toll / Rate / Expected stay numbers
      sh.getRange(2, 1, data.length, 6).setNumberFormat('@');
      sh.getRange(2, 11, data.length, TR_COLS.length - 10).setNumberFormat('@');
      sh.getRange(2, 1, data.length, TR_COLS.length).setValues(data);
    }
    var ck = trSheet_(TR_CHECK, TR_CHECK_COLS), crow = TRANSPORT.check(rows, reimb.claimRows, CORE.nowIso()), cl = ck.getLastRow();
    if (cl > 1) ck.getRange(2, 1, cl - 1, TR_CHECK_COLS.length).clearContent();
    if (crow.length) ck.getRange(2, 1, crow.length, TR_CHECK_COLS.length).setValues(crow);
    return rows.length + ' ledger row(s)';
  } finally { cache.remove('tr_running'); }
}

/** Run once (as Benz): transportJob every 15 min. */
function installTransportTrigger() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'transportJob'; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('transportJob').timeBased().everyMinutes(15).create();
  return 'transportJob every 15 min';
}
