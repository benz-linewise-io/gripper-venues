/**
 * Verified.gs — verified video hours, no-penalty trial (0.9.3, Benz 22 Dec 2026).
 *
 * Source: the "Grape platform pull" sheet (Settings pullId), Videos tab = uploaded seconds per camera, filming day and
 * viewpoint. Benz refreshes it by hand every night (~21:00–22:00); there is no client API.
 * Verified hours of a camera-day = the shortest of its head / left / right uploads (same rule as the dashboard).
 * Day D's footage finishes uploading around 21:00 on D+1, so day D counts as ready once "Videos last pulled" (About tab)
 * is on or after D+1 20:00.
 *
 * 08:30 every morning (vfPostHm): recap of the day before yesterday.
 *   Staff group  → team total only ("ช่วงทดลอง ยังไม่มีผลกับค่าจ้าง").
 *   Leads        → the named list, privately (Gripper Venues Alert, like the 21:00 list).
 *   Not ready by vfStopHm (pull not done) → that day is skipped. No camera hours that day (Sunday) → nothing.
 * Phones: each DC sees their own latest verified day on the check-in screen (VF_DATA, refreshed by syncJob).
 */

ATT_DEFAULTS.pullId = '';            // set in Settings: "Grape platform pull" spreadsheet id
ATT_DEFAULTS.vfEnabled = true;
ATT_DEFAULTS.vfPostHm = '08:30';
ATT_DEFAULTS.vfStopHm = '20:00';

var VF = {
  /** Videos rows → { 'date|KIT': { head, left, right } } (seconds) */
  kitSecs: function (videos) {
    var out = {};
    (videos || []).forEach(function (r) {
      var d = String(r.film_date || '').slice(0, 10), k = String(r.kit || '').toUpperCase(), vp = String(r.viewpoint || '');
      if (!d || !/^GR\d+$/.test(k) || ['head', 'left', 'right'].indexOf(vp) < 0) return;
      var o = out[d + '|' + k] = out[d + '|' + k] || { head: 0, left: 0, right: 0 };
      o[vp] += Number(r.uploaded_sec) || 0;
    });
    return out;
  },
  /** Ready when the pull ran on or after D+1 20:00. pulled = 'YYYY-MM-DD HH:MM' (Bangkok). */
  ready: function (date, pulled) { return !!pulled && String(pulled).slice(0, 16) >= ATTC.addDays(date, 1) + ' 20:00'; },
  /**
   * One filming day. cams: Camera hours rows (any date; official only used). secs: kitSecs(). names: emp → nickname. sup: emp → true.
   * -> { date, people: [{ emp, name, sup, kits[], eod, vh (null = no upload yet) }], team: { eod, vh, waiting } }
   */
  day: function (date, cams, secs, names, sup) {
    var by = {};
    (cams || []).forEach(function (c) {
      if (String(c.work_date || '').slice(0, 10) !== date || String(c.mode) !== 'official') return;
      var emp = String(c.employee_id || ''), k = String(c.kit || '').toUpperCase(); if (!emp || !/^GR\d+$/.test(k)) return;
      var p = by[emp] = by[emp] || { emp: emp, name: names[emp] || c.reporter || emp, sup: !!sup[emp], kits: [], eod: 0, vh: 0, waiting: 0 };
      if (p.kits.indexOf(k) < 0) {
        p.kits.push(k);
        var s = secs[date + '|' + k];
        if (s && (s.head || s.left || s.right)) p.vh += Math.min(s.head, s.left, s.right) / 3600; else p.waiting++;
      }
      p.eod += Number(c.filmed_hours) || 0;
    });
    var people = Object.keys(by).map(function (k) { var p = by[k];
      p.vh = p.waiting === p.kits.length ? null : ATTC.r2(p.vh); p.eod = ATTC.r2(p.eod); return p; })
      .sort(function (a, b) { return (a.sup - b.sup) || String(a.name).localeCompare(String(b.name)); });
    var team = { eod: 0, vh: 0, waiting: 0 };
    people.forEach(function (p) { team.eod += p.eod; team.vh += p.vh || 0; team.waiting += p.waiting; });
    team.eod = ATTC.r2(team.eod); team.vh = ATTC.r2(team.vh);
    return { date: date, people: people, team: team };
  },
  pct: function (a, b) { return b > 0 ? ' (' + Math.round(a / b * 100) + '%)' : ''; },
  groupText: function (s) {
    return ['📹 ชั่วโมงวิดีโอที่ยืนยันแล้ว · ' + vlDay_(s.date, true), '(ช่วงทดลอง ยังไม่มีผลกับค่าจ้าง)',
      'รวมทีม ' + vlH1_(s.team.vh) + ' / EOD ' + vlH1_(s.team.eod) + ' ชม.' + VF.pct(s.team.vh, s.team.eod) + (s.team.waiting ? ' · รออัปโหลด ' + s.team.waiting + ' กล้อง' : ''),
      'ดูของตัวเองได้ในแอป หน้าลงเวลา'].join('\n');
  },
  leadsText: function (s) {
    var L = ['📹 ชั่วโมงวิดีโอยืนยัน · ' + vlDay_(s.date, true) + ' (ทดลอง)'];
    s.people.forEach(function (p) {
      var who = p.sup ? p.name + ' (ทีม ' + p.kits.length + ' กล้อง)' : p.name + ' ' + p.kits.join(',');
      L.push('• ' + who + ': ' + (p.vh == null ? '⏳ รออัปโหลด' : vlH1_(p.vh) + ' / EOD ' + vlH1_(p.eod) + VF.pct(p.vh, p.eod)) + (p.vh != null && p.waiting ? ' · รอ ' + p.waiting + ' กล้อง' : ''));
    });
    L.push('รวม ' + vlH1_(s.team.vh) + ' / ' + vlH1_(s.team.eod) + ' ชม.' + VF.pct(s.team.vh, s.team.eod));
    return L.join('\n');
  }
};
function vlH1_(h) { return (Math.round(h * 10) / 10).toFixed(1); }

/** -> { pulled, secs } or null when no pull sheet is set. */
function vfPull_(cfg) {
  if (!cfg.pullId) return null;
  var book = SpreadsheetApp.openById(cfg.pullId), ab = book.getSheetByName('About'), pulled = '';
  if (ab) ab.getDataRange().getDisplayValues().forEach(function (r) { if (/^videos last pulled$/i.test(String(r[0]).trim())) pulled = String(r[1]).trim(); });
  var sh = book.getSheetByName('Videos'), rows = [];
  if (sh && sh.getLastRow() > 1) {
    var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x).trim(); });
    rows = v.slice(1).map(function (r) { var o = {}; h.forEach(function (c, i) { o[c] = r[i] instanceof Date ? ATT.bkkDate(r[i].getTime()) : r[i]; }); return o; });
  }
  return { pulled: pulled, secs: VF.kitSecs(rows) };
}
function vfNames_() { var n = {}, s = {}; attTbl_('DCs').all().forEach(function (d) { n[d.employee_id] = dcName_(d); if (attIsSup_(d)) s[d.employee_id] = true; }); return { names: n, sup: s }; }

/** Every minute (attRecomputeJob): 08:30 recap of the day before yesterday, once, when the pull is ready. */
function vfTick_() {
  var cfg = attCfg_();
  if (cfg.vfEnabled === false || String(cfg.vfEnabled).toUpperCase() === 'FALSE' || !cfg.pullId) return 0;
  var now = Date.now(), today = ATT.bkkDate(now), hm = ATTC.hm(now), D = ATTC.addDays(today, -2), P = VL.props();
  if (hm < (cfg.vfPostHm || '08:30') || hm >= (cfg.vfStopHm || '20:00')) return 0;
  var read = function () { var s = {}; try { s = JSON.parse(P.getProperty('VF_SENT') || '{}'); } catch (e) { } return s.date === today ? s : { date: today }; };
  if (read().done) return 0;
  var c = CacheService.getScriptCache(); if (c.get('vf_wait')) return 0;   // pull not ready: look again in 10 min, not every minute
  var claimed = withLock_(function () { var s = read(); if (s.done || (s.claim && now - s.claim < 10 * 60000)) return false; s.claim = now; P.setProperty('VF_SENT', JSON.stringify(s)); return true; }, 10000);
  if (!claimed) return 0;
  var res = '';
  try {
    var pull = vfPull_(cfg);
    if (!pull || !VF.ready(D, pull.pulled)) { c.put('vf_wait', '1', 600); return 0; }
    var ns = vfNames_(), sum = VF.day(D, attTbl_('Camera hours').all(), pull.secs, ns.names, ns.sup);
    if (!sum.people.length) { res = 'skip'; return 0; }   // nobody filmed that day (Sunday / holiday)
    var staffG = VL.groupFor(cfg.vlStaffGroup), n = 0;
    if (staffG && VL.push(staffG, VF.groupText(sum), vlRetryKey_(D, 'verified'))) n++;
    if (P.getProperty('LINE_MSG_TOKEN') && notifyRole_(/grape_lead/, VF.leadsText(sum)) > 0) n++;
    res = n ? CORE.nowIso() : '';
    return n;
  } finally {
    withLock_(function () { var s = read(); delete s.claim; if (res) s.done = res; P.setProperty('VF_SENT', JSON.stringify(s)); }, 20000);
  }
}

/** syncJob (15 min): each DC's last 7 ready days → VF_DATA, read by attBootstrap for the check-in screen. Only when the pull changed. */
function vfRefresh_(force) {
  var cfg = attCfg_(); if (!cfg.pullId) return 0;
  var pull = vfPull_(cfg), P = PropertiesService.getScriptProperties();
  if (!pull || (!force && P.getProperty('VF_PULLED') === pull.pulled)) return 0;
  var today = ATT.bkkDate(Date.now()), cams = attTbl_('Camera hours').all(), ns = vfNames_(), out = {};
  for (var i = 2; i <= 9; i++) {
    var D = ATTC.addDays(today, -i); if (!VF.ready(D, pull.pulled)) continue;
    VF.day(D, cams, pull.secs, ns.names, ns.sup).people.forEach(function (p) {
      if (p.sup || p.vh == null) return;
      (out[p.emp] = out[p.emp] || []).push([D, p.vh, p.eod]);
    });
  }
  Object.keys(out).forEach(function (k) { out[k] = out[k].sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }).slice(-7); });
  P.setProperty('VF_DATA', JSON.stringify(out)); P.setProperty('VF_PULLED', pull.pulled);
  return Object.keys(out).length;
}
/** This DC's verified days for the phone: [[date, verifiedH, eodH], …] oldest first. */
function vfMine_(empId) { try { return (JSON.parse(PropertiesService.getScriptProperties().getProperty('VF_DATA') || '{}')[empId]) || []; } catch (e) { return []; } }

/** Editor helpers. */
function vfPreview() { var cfg = attCfg_(), pull = vfPull_(cfg), D = ATTC.addDays(ATT.bkkDate(Date.now()), -2), ns = vfNames_();
  var s = VF.day(D, attTbl_('Camera hours').all(), pull ? pull.secs : {}, ns.names, ns.sup);
  Logger.log('ready=' + (pull && VF.ready(D, pull.pulled)) + ' pulled=' + (pull && pull.pulled) + '\n\n' + VF.groupText(s) + '\n\n' + VF.leadsText(s)); return s; }
