/**
 * AttCalc.gs — Project Grape Phase 2: hours, OT, daily travel allowance, review queue.
 *
 * Rules (Benz, 15–16 Dec 2026):
 *   Hours   counted start = max(first check-in, first venue start). Counted end = final EOD of the day,
 *           capped at the LAST venue's OT end (if set) else its end time. Time past the cap counts only
 *           when an approver (Benz/Nene, role grape_approver) approves it. Travel between venues counts.
 *           Break: 1 h off when the span is over 5 h. Mon–Sat: first 8 h normal, rest OT 1.5x.
 *           Sunday / holiday (Settings.holidays): first 8 h at 1x, rest 3x. Hours only, no baht, no rounding.
 *   Travel  judged on the FIRST venue only. Lost when: late > 1 min, any EOD missing, first check-in or
 *           first EOD over 200 m, first venue offline-late or clock mismatch, missed workday.
 *           Pending (approver decides) when the first venue can't be verified: no start time, no GPS, manual entry.
 *           Approver can allow (excuse) or deny any day, reason required. Leave / day off = N/A.
 *   Review  every flag becomes a queue item until fixed in the data, acknowledged by a lead, or decided.
 *   Period  Adecco payroll period: 16th → 15th of next month (Settings.periodStartDay).
 * Raw tabs are never edited here. Calculated tabs (Daily summary, Adecco hours) are rewritten on each run.
 */

var ATTC_SCHEMA = {
  Decisions: ['ts', 'actor', 'actor_name', 'employee_id', 'work_date', 'item', 'decision', 'reason', 'decision_id'],
  'Daily summary': ['work_date', 'employee_id', 'dc_name', 'day_type', 'status', 'venues', 'first_venue', 'venue_start', 'first_checkin', 'late_min',
    'final_eod', 'cap', 'counted_start', 'counted_end', 'span_h', 'break_h', 'net_h', 'normal_h', 'ot15_h', 'ot1_h', 'ot3_h', 'hours_status',
    'travel', 'travel_reason', 'open_review', 'decisions', 'period', 'calc_at'],
  'Adecco hours': ['period', 'employee_id', 'dc_name', 'days_worked', 'normal_h', 'ot15_h', 'ot1_h', 'ot3_h', 'travel_days', 'travel_pending',
    'hours_pending_days', 'absent_days', 'leave_days', 'calc_at']
};
Object.keys(ATTC_SCHEMA).forEach(function (k) { ATT_SCHEMA[k] = ATTC_SCHEMA[k]; });
['Decisions', 'Daily summary', 'Adecco hours', 'Camera hours'].forEach(function (k) { if (SCHEMA_AUTOCREATE.indexOf(k) < 0) SCHEMA_AUTOCREATE.push(k); });
ATT_SCHEMA.Sessions = ATT_SCHEMA.Sessions.concat(['venue_end', 'venue_ot_end']);   // snapshot at check-in (appended columns)

ATT_DEFAULTS.holidays = ['2026-12-31', '2027-01-01'];   // Adecco agreement: like Sunday (1x / 3x)
ATT_DEFAULTS.periodStartDay = 16;                       // Adecco payroll period 16th → 15th
ATT_DEFAULTS.earlyLeaveMin = 15;                        // final EOD this much before end time → review
ATT_DEFAULTS.lateEodHm = '22:00';                       // final EOD at/after this → review
ATT_DEFAULTS.dayCloseHm = '22:00';                      // today is judged (missing EOD, absent) from this time

if (typeof ROLES !== 'undefined') ROLES.GRAPE_APPROVER = 'grape_approver';
function isApprover_(me) { return hasRole_(me, ROLES.GRAPE_APPROVER); }

/** Review item catalogue. blocks: what stays pending until resolved. act: who can do what. */
var ATTC_ITEMS = {
  missing_eod: { th: 'ไม่มี EOD', blocks: 'hours', fix: 'eod' },
  no_start_time: { th: 'ร้านยังไม่มีเวลาเริ่มงาน', blocks: 'travel', fix: 'schedule' },
  no_end_time: { th: 'ร้านยังไม่มีเวลาเลิกงาน', blocks: 'hours', fix: 'schedule' },
  over_end: { th: 'ส่ง EOD หลังเวลาเลิกงาน (ชั่วโมงถูกตัดที่เวลาเลิก)', blocks: '', fix: 'extra_ot' },
  early_leave: { th: 'เลิกก่อนเวลา', blocks: '', fix: 'ack' },
  late_eod: { th: 'ส่ง EOD หลัง 22:00', blocks: '', fix: 'ack' },
  late: { th: 'เข้างานสาย', blocks: '', fix: 'ack' },
  absent: { th: 'ไม่ได้เข้างาน (วันทำงาน ไม่มีลา)', blocks: '', fix: 'ack' },
  far_first: { th: 'ร้านแรก: ไกลเกิน 200 ม.', blocks: '', fix: 'ack' },
  far: { th: 'ไกลเกิน 200 ม. (ร้านถัดไป)', blocks: '', fix: 'ack' },
  unverified_first: { th: 'ร้านแรก: ตรวจ GPS ไม่ได้', blocks: 'travel', fix: 'ack' },
  manual: { th: 'หัวหน้าบันทึกแทน', blocks: 'travel', fix: 'ack' },
  gps: { th: 'GPS ไม่มี / ไม่แม่น', blocks: '', fix: 'ack' },
  clock_skew: { th: 'เวลาเครื่องไม่ตรง', blocks: '', fix: 'ack' },
  offline_late: { th: 'ส่งช้าเกิน 15 นาที (ออฟไลน์)', blocks: '', fix: 'ack' },
  kit_shared: { th: 'กล้องชุดเดียวกันใช้ 2 คน', blocks: '', fix: 'ack' },
  short_day: { th: 'ถ่ายไม่ถึง 5 ชม.', blocks: '', fix: 'short' }   // 0.9.2: lead excuses (not the DC's fault) or counts it, one by one
};

/** Pure calculation (tested in Node). */
var ATTC = {
  hmMs: function (date, hm) { return hm ? Date.parse(date + 'T' + hm + ':00+07:00') : NaN; },
  hm: function (ms) { return isFinite(ms) ? new Date(ms + 7 * 3600e3).toISOString().slice(11, 16) : ''; },
  dow: function (date) { return new Date(date + 'T12:00:00+07:00').getUTCDay(); },
  addDays: function (date, n) { return new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); },
  /** Adecco period label for a date: '2026-12-16..2027-01-15'. */
  period: function (date, startDay) {
    var y = +date.slice(0, 4), m = +date.slice(5, 7), d = +date.slice(8, 10), sd = startDay || 16;
    if (d < sd) { m -= 1; if (m < 1) { m = 12; y -= 1; } }
    var s = y + '-' + ('0' + m).slice(-2) + '-' + ('0' + sd).slice(-2);
    var em = m + 1, ey = y; if (em > 12) { em = 1; ey += 1; }
    var e = ATTC.addDays(ey + '-' + ('0' + em).slice(-2) + '-' + ('0' + sd).slice(-2), -1);
    return s + '..' + e;
  },
  dayType: function (cfg, date) {
    if ((cfg.holidays || []).indexOf(date) >= 0) return 'holiday';
    return (cfg.restDays || [0]).indexOf(ATTC.dow(date)) >= 0 ? 'rest' : 'work';
  },
  /** Split hours by day type. Normal = on-site net (up to normalH). OT (since 17 Dec, Benz) = filmed-hours rule (otMin) when filmed hours are
   *  given; otBasis 'onsite' brings back the old rule (net over normalH). Work day: OT at 1.5x; Sunday / holiday: normal at 1x, OT at 3x. */
  split: function (cfg, type, net, filmedH) {
    var n = cfg.normalH || 8, a = Math.min(net, n);
    var b = cfg.otBasis === 'onsite' || filmedH == null ? Math.max(0, net - n) : ATTC.otMin(cfg, filmedH) / 60;
    return type === 'work' ? { normal: a, ot15: b, ot1: 0, ot3: 0 } : { normal: 0, ot15: 0, ot1: a, ot3: b };
  },
  /** OT minutes from filmed hours: every minute over otBaseMin (300 = 5 h), plus otBonusMin (5) for each FULL otBlockMin (25) over. */
  otMin: function (cfg, filmedH) {
    var base = cfg.otBaseMin == null ? 300 : Number(cfg.otBaseMin), blk = Number(cfg.otBlockMin) || 25, bonus = cfg.otBonusMin == null ? 5 : Number(cfg.otBonusMin);
    var over = Math.max(0, Math.round(Number(filmedH || 0) * 60) - base);
    return over + Math.floor(over / blk) * bonus;
  },
  r2: function (x) { return Math.round(x * 100) / 100; },
  /**
   * One DC, one day. inp: { date, type, leave, closed, sessions: [{ id, venue, start, end, otEnd, checkinMs, flags[], manual, eod: { ms, flags[] } | null }],
   *   decisions: { allow: {reason}|null, deny: {reason}|null, extraOt: bool, acks: { itemKey: 1 } } }
   * -> { status, hours {...}, travel, travelReason, items: [{ key, type, th, blocks, fix, session }] }
   */
  day: function (cfg, inp) {
    var out = { status: '', venues: '', firstVenue: '', venueStart: '', firstCheckin: '', lateMin: null, finalEod: '', cap: '', countedStart: '', countedEnd: '',
      span: 0, brk: 0, net: 0, normal: 0, ot15: 0, ot1: 0, ot3: 0, hoursStatus: 'final', travel: 'N/A', travelReason: '', items: [] };
    var dec = inp.decisions || { acks: {} }, acks = dec.acks || {};
    var item = function (type, sessionId) {
      var key = type + (sessionId ? ':' + sessionId : '');
      var def = ATTC_ITEMS[type];
      out.items.push({ key: key, type: type, th: def.th, blocks: def.blocks, fix: def.fix, session: sessionId || '', acked: !!acks[key] });
    };
    var S = (inp.sessions || []).slice().sort(function (a, b) { return a.checkinMs - b.checkinMs; });
    if (!S.length) {
      if (inp.leave) { out.status = 'leave'; out.travelReason = 'ลา'; }
      else if (inp.type !== 'work') { out.status = 'off'; out.travelReason = inp.type === 'holiday' ? 'วันหยุดนักขัตฤกษ์' : 'วันหยุด'; }
      else if (!inp.closed) { out.status = 'not_yet'; out.travel = 'Pending'; out.travelReason = 'ยังไม่จบวัน'; }
      else { out.status = 'absent'; out.travel = 'Ineligible'; out.travelReason = 'ไม่ได้เข้างาน'; item('absent'); }
      return ATTC.finish(cfg, out, dec, inp);
    }
    out.status = 'worked';
    out.venues = S.map(function (s) { return s.venue; }).join(' → ');
    var first = S[0], last = S[S.length - 1];
    out.firstVenue = first.venue; out.venueStart = first.start || ''; out.firstCheckin = ATTC.hm(first.checkinMs);
    var startMs = ATTC.hmMs(inp.date, first.start);
    var countedStart = isFinite(startMs) ? Math.max(first.checkinMs, startMs) : first.checkinMs;
    out.countedStart = ATTC.hm(countedStart);
    var reasons = [], pending = [];
    // ---- late (first venue only)
    if (isFinite(startMs)) {
      var late = (first.checkinMs - startMs) / 60000;
      out.lateMin = Math.max(0, Math.floor(late));
      // no grace (17 Dec): start 09:00 → 09:00:59 on time, 09:01:00 late (lateAllowMin = whole minutes of grace)
      if (Math.floor(late) > (cfg.lateAllowMin == null ? 0 : Number(cfg.lateAllowMin))) { reasons.push('สาย ' + Math.floor(late) + ' นาที'); item('late', first.id); }
    } else { pending.push('ร้านแรกไม่มีเวลาเริ่ม'); item('no_start_time', first.id); }
    // ---- per-session flags
    S.forEach(function (s, i) {
      var isFirst = i === 0, ff = (s.flags || []).concat(s.eod ? s.eod.flags || [] : []);
      if (!s.eod) item('missing_eod', s.id);
      if (s.manual) { item('manual', s.id); if (isFirst) pending.push('บันทึกแทน'); }
      var far = ff.indexOf('far') >= 0, noGps = ff.indexOf('gps_none') >= 0 || ff.indexOf('venue_no_gps') >= 0;
      if (isFirst) {
        if (far) { reasons.push('ร้านแรกไกลเกิน 200 ม.'); item('far_first', s.id); }
        else if (noGps && !s.manual) { pending.push('ร้านแรกตรวจ GPS ไม่ได้'); item('unverified_first', s.id); }
        if (ff.indexOf('offline_late') >= 0) { reasons.push('ส่งช้า (ออฟไลน์)'); item('offline_late', s.id); }
        if (ff.indexOf('clock_skew') >= 0) { reasons.push('เวลาเครื่องไม่ตรง'); item('clock_skew', s.id); }
      } else {
        if (far) item('far', s.id);
        if (noGps && !s.manual) item('gps', s.id);
        if (ff.indexOf('offline_late') >= 0) item('offline_late', s.id);
        if (ff.indexOf('clock_skew') >= 0) item('clock_skew', s.id);
      }
      if (ff.indexOf('gps_poor') >= 0) item('gps', s.id);
      if (ff.indexOf('kit_shared') >= 0) item('kit_shared', s.id);
    });
    var missing = S.filter(function (s) { return !s.eod; }).length;
    if (missing) reasons.push('ไม่มี EOD');
    // ---- hours
    var capHm = last.otEnd || last.end || '';
    out.cap = capHm;
    if (missing) { out.hoursStatus = inp.closed ? 'pending' : 'in_progress'; }
    else {
      var endMs = last.eod.ms;
      out.finalEod = ATTC.hm(endMs);
      var capMs = ATTC.hmMs(inp.date, capHm);
      if (!capHm) { out.hoursStatus = 'pending'; item('no_end_time', last.id); }
      var countedEnd = endMs;
      if (isFinite(capMs) && endMs > capMs + 60000) {
        item('over_end', last.id);
        if (!dec.extraOt) countedEnd = Math.max(countedStart, capMs);
      }
      var endHm = last.end ? ATTC.hmMs(inp.date, last.end) : NaN;
      if (isFinite(endHm) && endMs < endHm - (cfg.earlyLeaveMin == null ? 15 : cfg.earlyLeaveMin) * 60000) item('early_leave', last.id);
      if (ATTC.hm(endMs) >= (cfg.lateEodHm || '22:00') || ATT.bkkDate(endMs) > inp.date) item('late_eod', last.id);
      out.countedEnd = ATTC.hm(countedEnd);
      var span = Math.max(0, (countedEnd - countedStart) / 3600e3);
      var brk = span > (cfg.breakAfterH == null ? 5 : cfg.breakAfterH) ? (cfg.breakH == null ? 1 : cfg.breakH) : 0;
      var filmed = S.reduce(function (a, s) { return a + (Number(s.eod.hrs) || 0); }, 0);
      var net = Math.max(0, span - brk), sp = ATTC.split(cfg, inp.type, net, S.every(function (s) { return s.eod.hrs != null; }) ? filmed : null);
      out.filmed = filmed;
      out.span = span; out.brk = brk; out.net = net; out.normal = sp.normal; out.ot15 = sp.ot15; out.ot1 = sp.ot1; out.ot3 = sp.ot3;
    }
    // ---- travel (first venue)
    if (inp.leave) { out.travel = 'N/A'; out.travelReason = 'ลา'; }
    else if (reasons.length) { out.travel = 'Ineligible'; out.travelReason = reasons.join(', '); }
    else if (pending.length) { out.travel = 'Pending'; out.travelReason = pending.join(', '); }
    else if (missing && !inp.closed) { out.travel = 'Pending'; out.travelReason = 'ยังไม่จบวัน'; }
    else { out.travel = 'Eligible'; out.travelReason = ''; }
    return ATTC.finish(cfg, out, dec, inp);
  },
  /** Apply approver decisions on travel; mark which items are still open. */
  finish: function (cfg, out, dec, inp) {
    // 0.9.2 short day: all EODs in, day finished, total filmed < target → one review item with the DC's reason (supervisors excluded)
    var S2 = inp.sessions || [], tgt = Number(cfg.dayTargetH) || 5;
    if (out.status === 'worked' && inp.closed && !inp.noTarget && inp.date >= (cfg.shortDayFrom || '2026-12-23') && S2.length && S2.every(function (s) { return s.eod; })) {
      var fh = S2.reduce(function (a, s) { return a + (Number(s.eod.hrs) || 0); }, 0);
      if (fh < tgt) {
        var why = S2.map(function (s) { var m = String(s.eod.issues || '').match(/⏳[^:]*:\s*([\s\S]*)$/); return m ? m[1].trim() : ''; }).filter(Boolean).join(' / ')
          || S2.map(function (s) { return String(s.eod.issues || '').trim(); }).filter(Boolean).join(' / ');
        out.items.push({ key: 'short_day', type: 'short_day', th: 'ถ่ายไม่ถึง ' + tgt + ' ชม. (รวม ' + ATTC.r2(fh) + ' ชม.)', blocks: '', fix: 'short', session: '',
          acked: !!(dec.acks || {})['short_day'], note: why.slice(0, 400) });
      }
    }
    if (dec.allow && out.status !== 'leave' && out.status !== 'off') { out.travel = 'Eligible'; out.travelReason = 'อนุมัติ: ' + dec.allow.reason; }
    else if (dec.deny && out.status !== 'leave' && out.status !== 'off') { out.travel = 'Ineligible'; out.travelReason = 'ไม่อนุมัติ: ' + dec.deny.reason; }
    var decidedTravel = !!(dec.allow || dec.deny);
    out.items.forEach(function (it) {
      it.open = !(it.acked || (it.fix === 'extra_ot' && (dec.extraOt || dec.overEndAck)) ||
        (decidedTravel && (it.blocks === 'travel' || ['far_first', 'late', 'absent', 'offline_late', 'clock_skew'].indexOf(it.type) >= 0)));
      if (!inp.closed && it.type === 'missing_eod') it.open = false;   // still working today
    });
    // de-duplicate (gps_poor + gps_none on the same session)
    var seen = {}; out.items = out.items.filter(function (it) { if (seen[it.key]) return false; seen[it.key] = 1; return true; });
    out.openCount = out.items.filter(function (it) { return it.open; }).length;
    ['span', 'brk', 'net', 'normal', 'ot15', 'ot1', 'ot3', 'filmed'].forEach(function (k) { if (out[k] != null) out[k] = ATTC.r2(out[k]); });
    return out;
  }
};

// ---------------- data → calculation ----------------
/** Work schedule by header name (robust to column order). -> { byUuid, byId } of { start, end, ot } */
function attSchedMap_() {
  var sh = ss_('ATT').getSheetByName('Work schedule'), vals = sh.getDataRange().getValues(), head = vals[0].map(function (h) { return String(h).trim(); });
  var ix = function (h) { return head.indexOf(h); }, out = { byUuid: {}, byId: {} };
  vals.slice(1).forEach(function (r) {
    var rec = { start: ATT.normTime(r[ix('work_start')]), end: ix('work_end') >= 0 ? ATT.normTime(r[ix('work_end')]) : '', ot: ix('ot_end') >= 0 ? ATT.normTime(r[ix('ot_end')]) : '' };
    var u = String(r[ix('venue_uuid')] || '').trim(), id = String(r[ix('venue_id')] || '').trim().toUpperCase();
    if (u) out.byUuid[u] = rec; if (id) out.byId[id] = rec;
  });
  return out;
}
function attSchedFor_(map, uuid, id) { return map.byUuid[uuid] || map.byId[String(id || '').toUpperCase()] || { start: '', end: '', ot: '' }; }

/** Decisions → { 'emp|date': { allow, deny, extraOt, overEndAck, acks } } (latest wins per item). */
function attDecisionMap_() {
  var m = {};
  attTbl_('Decisions').all().sort(function (a, b) { return String(a.ts).localeCompare(String(b.ts)); }).forEach(function (d) {
    var k = d.employee_id + '|' + wd_(d.work_date), x = m[k] = m[k] || { allow: null, deny: null, extraOt: false, overEndAck: false, acks: {}, log: [] };
    if (d.item === 'travel') { if (d.decision === 'allow') { x.allow = { reason: d.reason }; x.deny = null; } else if (d.decision === 'deny') { x.deny = { reason: d.reason }; x.allow = null; } else { x.allow = x.deny = null; } }
    else if (d.item.indexOf('over_end') === 0) { x.extraOt = d.decision === 'approve'; x.overEndAck = d.decision === 'keep_cap'; if (d.decision === 'reopen') x.extraOt = x.overEndAck = false; }
    else { if (d.decision === 'reopen') delete x.acks[d.item]; else x.acks[d.item] = 1; }
    x.log.push((d.actor_name || '') + ': ' + d.item + ' ' + d.decision + (d.reason ? ' (' + d.reason + ')' : ''));
  });
  return m;
}

/** Calculate every official DC-day from projectStart to today. -> { rows: [{ dc, date, type, r }], cfg, today } */
function attCalcAll_(opt) {
  opt = opt || {};
  var cfg = attCfg_(), now = Date.now(), today = ATT.bkkDate(now), nowHm = ATTC.hm(now);
  var closedToday = !!opt.closeToday || nowHm >= (cfg.dayCloseHm || '22:00');   // closeToday: judge today as finished (21:00 bot alert)
  var sched = attSchedMap_(), decs = attDecisionMap_();
  var eods = {}; attTbl_('EODs').all().forEach(function (e) { eods[e.session_id] = e; });
  var byDay = {};
  attTbl_('Sessions').all().forEach(function (s) {
    if (s.status === 'replaced' || s.mode === 'practice') return;
    var k = s.employee_id + '|' + wd_(s.work_date), e = eods[s.session_id], sc = attSchedFor_(sched, s.venue_uuid, s.venue_id);
    (byDay[k] = byDay[k] || []).push({
      id: s.session_id, venue: s.venue_name, start: ATT.normTime(s.venue_start) || sc.start,
      end: ATT.normTime(s.venue_end) || sc.end, otEnd: ATT.normTime(s.venue_ot_end) || sc.ot,
      checkinMs: ATT.parseTime(s.photo_time), flags: String(s.flags || '').split(',').filter(Boolean), manual: !!s.entered_by,
      eod: e ? { ms: ATT.parseTime(e.submit_time), flags: String(e.flags || '').split(',').filter(Boolean), hrs: attEodHrs_(e), issues: e.issues || '' } : null
    });
  });
  var leave = {}; attTbl_('Leave').all().forEach(function (l) { if (l.employee_id && l.date) leave[l.employee_id + '|' + wd_(l.date)] = l.type || 'leave'; });
  var rows = [];
  attTbl_('DCs').all().forEach(function (d) {
    var from = [cfg.projectStart, wd_(d.official_start)].filter(Boolean).sort().pop(), to = today;
    if (wd_(d.last_day) && wd_(d.last_day) < to) to = wd_(d.last_day);
    if (!from || from > to) return;
    if (opt.employeeId && d.employee_id !== opt.employeeId) return;
    if (String(d.project_id).toUpperCase() === 'TEST') return;   // test rows never count
    if (attIsInternal_(d)) return;   // internal staff: logged only, never in hours, allowance, absent or review
    // Days with no check-in count as absent only for people expected at work: an official start date, a name, and not
    // 'Not started' / 'Resigned' / 'Left' / 'Withdrawn' in HR. Days they did check in always count.
    var expected = !!wd_(d.official_start) && !!(d.name_th || d.nickname || d.name_en) && !/not started|resign|left|withdraw/i.test(String(d.hr_status || ''));
    for (var date = from; date <= to; date = ATTC.addDays(date, 1)) {
      var k = d.employee_id + '|' + date, sess = byDay[k] || [];
      var type = ATTC.dayType(cfg, date), closed = date < today || closedToday;
      if (!sess.length && (!expected || (date === today && !closed))) continue;
      var r = ATTC.day(cfg, { date: date, type: type, leave: !!leave[k], closed: closed, sessions: sess, decisions: decs[k], noTarget: attIsSup_(d) });
      rows.push({ dc: d, date: date, type: type, r: r, log: decs[k] ? decs[k].log : [] });
    }
  });
  return { rows: rows, cfg: cfg, today: today };
}

/** Decisions mark the summary sheets out of date; attRecomputeJob (1-min trigger) rewrites them. */
function attDirty_() { PropertiesService.getScriptProperties().setProperty('ATT_DIRTY', String(Date.now())); }
function attRecomputeJob() {
  try { if (attOn_()) vlTick_(); } catch (e) { try { health_('last_vl_error', { at: CORE.nowIso(), msg: String(e.message).slice(0, 200) }); } catch (x) { } }
  try { if (attOn_() && typeof vfTick_ === 'function') vfTick_(); } catch (e) { try { health_('last_vf_error', { at: CORE.nowIso(), msg: String(e.message).slice(0, 200) }); } catch (x) { } }
  var P = PropertiesService.getScriptProperties(), d = P.getProperty('ATT_DIRTY');
  if (!d || !attOn_()) return 0;
  P.deleteProperty('ATT_DIRTY');
  try { attRecompute_(); } catch (e) { P.setProperty('ATT_DIRTY', d); attError_('recompute', { sub: 'job' }, e.code || 'server', e.message); }
  return 1;
}
/** Rewrite Daily summary + Adecco hours. Called by syncJob (15 min) and attRecomputeJob (after decisions). */
function attRecompute_() {
  var all = attCalcAll_(), cfg = all.cfg, at = CORE.nowIso();
  attRecompute_.last = all;
  var daily = all.rows.map(function (x) {
    var r = x.r;
    return [x.date, x.dc.employee_id, dcName_(x.dc), x.type, r.status, r.venues, r.firstVenue, r.venueStart, r.firstCheckin, r.lateMin == null ? '' : r.lateMin,
      r.finalEod, r.cap, r.countedStart, r.countedEnd, r.span, r.brk, r.net, r.normal, r.ot15, r.ot1, r.ot3, r.hoursStatus,
      r.travel, r.travelReason, r.items.filter(function (i) { return i.open; }).map(function (i) { return i.th; }).join(' · '), x.log.join(' | '),
      ATTC.period(x.date, cfg.periodStartDay), at];
  });
  var sum = {};
  all.rows.forEach(function (x) {
    if (attIsSup_(x.dc)) return;   // supervisors are not Adecco staff: Daily summary only
    var p = ATTC.period(x.date, cfg.periodStartDay), k = p + '|' + x.dc.employee_id, r = x.r;
    var s = sum[k] = sum[k] || { p: p, dc: x.dc, days: 0, normal: 0, ot15: 0, ot1: 0, ot3: 0, travel: 0, tpend: 0, hpend: 0, absent: 0, leave: 0 };
    if (r.status === 'worked') s.days++;
    if (r.status === 'absent') s.absent++;
    if (r.status === 'leave') s.leave++;
    if (r.hoursStatus === 'final') { s.normal += r.normal; s.ot15 += r.ot15; s.ot1 += r.ot1; s.ot3 += r.ot3; }
    else if (r.status === 'worked') s.hpend++;
    if (r.travel === 'Eligible') s.travel++;
    if (r.travel === 'Pending') s.tpend++;
  });
  var monthly = Object.keys(sum).sort().map(function (k) {
    var s = sum[k];
    return [s.p, s.dc.employee_id, dcName_(s.dc), s.days, ATTC.r2(s.normal), ATTC.r2(s.ot15), ATTC.r2(s.ot1), ATTC.r2(s.ot3), s.travel, s.tpend, s.hpend, s.absent, s.leave, at];
  });
  attWriteCalc_('Daily summary', daily);
  attWriteCalc_('Adecco hours', monthly);
  return { days: daily.length, periods: monthly.length };
}
function attWriteCalc_(tab, rows) {
  var T = attTbl_(tab); T._check();
  var sh = T.sh, cols = T.cols.length, have = Math.max(0, sh.getLastRow() - 1);
  if (rows.length) { if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows()); sh.getRange(2, 1, rows.length, cols).setValues(rows); }
  if (have > rows.length) sh.getRange(rows.length + 2, 1, have - rows.length, cols).clearContent();
  T._rows = null;
}

// ---------------- API ----------------
function attPublicItem_(x, it) {
  return { key: it.key, type: it.type, th: it.th, blocks: it.blocks, fix: it.fix, session: it.session, open: it.open, note: it.note || '' };
}
/** Lead review queue. -> { approver, days: [{ employee_id, name, date, type, status, travel, travelReason, hours..., items[] }], totals } */
function attReview_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  var all = attCalcAll_(), days = [];
  all.rows.forEach(function (x) {
    var r = x.r, open = r.items.filter(function (i) { return i.open; });
    var pendTravel = r.travel === 'Pending' && r.status !== 'not_yet';
    if (!open.length && !pendTravel && !b.all) return;
    days.push({ employee_id: x.dc.employee_id, name: dcName_(x.dc), date: x.date, type: x.type, status: r.status, firstVenue: r.firstVenue,
      venueStart: r.venueStart, firstCheckin: r.firstCheckin, finalEod: r.finalEod, cap: r.cap, net: r.net, normal: r.normal, ot15: r.ot15, ot1: r.ot1, ot3: r.ot3,
      hoursStatus: r.hoursStatus, travel: r.travel, travelReason: r.travelReason, items: open.map(function (it) { return attPublicItem_(x, it); }) });
  });
  days.sort(function (a, b) { return a.date === b.date ? a.name.localeCompare(b.name) : b.date.localeCompare(a.date); });
  return { approver: isApprover_(me), days: days.slice(0, 200), today: all.today, period: ATTC.period(all.today, all.cfg.periodStartDay) };
}

/** One DC-day for the travel override card (any past day, not only days in the queue). body: { employeeId, date } */
function attDayInfo_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  var emp = CORE.clean(b.employeeId, 30), date = String(b.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError('bad_request', 'date');
  var d = attTbl_('DCs').find('employee_id', emp);
  if (!d || attIsInternal_(d)) throw new AppError('not_found', 'ไม่พบ DC');
  var day = attCalcAll_({ employeeId: emp }).rows.filter(function (x) { return x.dc.employee_id === emp && x.date === date; })[0];
  var dec = attDecisionMap_()[emp + '|' + date] || {};
  return { ok: true, approver: isApprover_(me), day: day ? { status: day.r.status, travel: day.r.travel, travelReason: day.r.travelReason, net: day.r.net } : null,
    decided: dec.allow ? 'allow' : dec.deny ? 'deny' : '' };
}

/**
 * Lead decision. body: { submissionId, employeeId, date, item, decision, reason }
 *   item 'travel'          decision allow|deny|clear   (approver, reason required for allow/deny)
 *   item 'over_end:<sid>'  decision approve|keep_cap|reopen   (approve = approver; keep_cap = any lead)
 *   item '<type>[:<sid>]'  decision ack|reopen         (any lead)
 */
function attDecide_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var emp = CORE.clean(b.employeeId, 30), date = String(b.date || '').slice(0, 10), item = CORE.clean(b.item, 80), dec = CORE.clean(b.decision, 20);
  var reason = CORE.cleanText(b.reason, 300);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError('bad_request', 'date');
  var type = item.split(':')[0];
  if (item !== 'travel' && !ATTC_ITEMS[type]) throw new AppError('bad_request', 'item');
  var ok = item === 'travel' ? ['allow', 'deny', 'clear'] : type === 'over_end' ? ['approve', 'keep_cap', 'reopen'] : type === 'short_day' ? ['excuse', 'count', 'reopen'] : ['ack', 'reopen'];
  if (ok.indexOf(dec) < 0) throw new AppError('bad_request', 'decision');
  var needApprover = item === 'travel' || (type === 'over_end' && dec === 'approve');
  if (needApprover && !isApprover_(me)) throw new AppError('forbidden', 'เฉพาะ Benz / Nene อนุมัติได้');
  if ((item === 'travel' && dec !== 'clear') || (type === 'over_end' && dec === 'approve')) {
    if (reason.length < 3) throw new AppError('invalid', 'ใส่เหตุผล', { errors: [{ field: 'reason', code: 'required' }] });
  }
  var d = attTbl_('DCs').find('employee_id', emp);
  if (!d) throw new AppError('not_found', 'DC not found');
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var rec = { ts: CORE.nowIso(), actor: me.sub, actor_name: me.nickname || me.display_name || '', employee_id: emp, work_date: date, item: item, decision: dec, reason: reason, decision_id: b.submissionId };
    attTbl_('Decisions').insert(rec);
    attAudit_(me.sub, 'decision.' + item.split(':')[0], 'day', emp + '|' + date, null, rec, reason);
    var out = { ok: true };
    attDirty_();   // sheets (Daily summary, Adecco hours) refresh within a minute (attRecomputeJob); the app reads the queue fresh
    var day = attCalcAll_({ employeeId: emp }).rows.filter(function (x) { return x.dc.employee_id === emp && x.date === date; })[0];
    if (day) out.day = { travel: day.r.travel, travelReason: day.r.travelReason, hoursStatus: day.r.hoursStatus, net: day.r.net,
      items: day.r.items.filter(function (i) { return i.open; }).map(function (it) { return attPublicItem_(day, it); }) };
    idemPut_(b.submissionId, me.sub, 'attDecide', out);
    return out;
  });
}

/** Bulk decisions: one reason, many day items, one recompute. -> { ok, results: [{ employeeId, date, item, ok, message? }] } */
function attDecideMany_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var reason = CORE.cleanText(b.reason, 300), list = Array.isArray(b.items) ? b.items.slice(0, 200) : [];
  if (!list.length) throw new AppError('bad_request', 'items');
  var dcs = {}; attTbl_('DCs').all().forEach(function (d) { dcs[d.employee_id] = d; });
  var approver = isApprover_(me), results = [], recs = [];
  list.forEach(function (x) {
    var emp = CORE.clean(x.employeeId, 30), date = String(x.date || '').slice(0, 10), item = CORE.clean(x.item, 80), dec = CORE.clean(x.decision, 20), type = item.split(':')[0];
    var res = { employeeId: emp, date: date, item: item, ok: false };
    var ok = item === 'travel' ? ['allow', 'deny', 'clear'] : type === 'over_end' ? ['approve', 'keep_cap', 'reopen'] : type === 'short_day' ? ['excuse', 'count', 'reopen'] : ['ack', 'reopen'];
    var needWhy = (item === 'travel' && dec !== 'clear') || (type === 'over_end' && dec === 'approve');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (item !== 'travel' && !ATTC_ITEMS[type]) || ok.indexOf(dec) < 0) res.message = 'bad request';
    else if (!dcs[emp]) res.message = 'DC not found';
    else if ((item === 'travel' || (type === 'over_end' && dec === 'approve')) && !approver) res.message = 'เฉพาะ Benz / Nene อนุมัติได้';
    else if (needWhy && reason.length < 3) res.message = 'ใส่เหตุผล';
    else { res.ok = true; recs.push({ ts: CORE.nowIso(), actor: me.sub, actor_name: me.nickname || me.display_name || '', employee_id: emp, work_date: date, item: item, decision: dec, reason: reason, decision_id: b.submissionId + ':' + recs.length }); }
    results.push(res);
  });
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var T = attTbl_('Decisions');
    recs.forEach(function (rec) { T.insert(rec); attAudit_(me.sub, 'decision.' + rec.item.split(':')[0], 'day', rec.employee_id + '|' + rec.work_date, null, rec, reason); });
    if (recs.length) attDirty_();
    var out = { ok: true, saved: recs.length, results: results };
    idemPut_(b.submissionId, me.sub, 'attDecideMany', out);
    return out;
  });
}

if (typeof module !== 'undefined') module.exports = { ATTC: ATTC };
