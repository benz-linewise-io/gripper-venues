/**
 * EodEdit.gs — a DC fixes their own EOD (0.9.12, Benz 26 Dec 2026).
 * Allowed until 23:59 (Bangkok) of the EOD's work day, at most 3 times (Settings eodEditUntil / eodEditMax).
 * Not once a lead has corrected it (fixed_*). The first edit keeps the DC's original numbers in orig_json.
 * Camera hours and Task cycles rows of that EOD are rewritten so the dashboard follows.
 */
['edit_count', 'edited_at', 'orig_json'].forEach(function (k) { if (ATT_SCHEMA.EODs.indexOf(k) < 0) ATT_SCHEMA.EODs.push(k); });
// 0.9.14 hotfix: 'posted' must be the LAST column (after venue_end/venue_ot_end and edit_count/edited_at/orig_json that are already on the sheets).
// The sheet check is strict about order; 0.9.13 put it in the middle and every EOD / supervisor check-in failed with "header mismatch" (29 Dec).
if (ATT_SCHEMA.Sessions.indexOf('posted') < 0) ATT_SCHEMA.Sessions.push('posted');
if (ATT_SCHEMA.EODs.indexOf('posted') < 0) ATT_SCHEMA.EODs.push('posted');

var EE = {
  max: function (cfg) { return Number(cfg.eodEditMax) > 0 ? Number(cfg.eodEditMax) : 3; },
  until: function (cfg) { return /^\d{2}:\d{2}$/.test(cfg.eodEditUntil || '') ? cfg.eodEditUntil : '23:59'; },
  /** '' when this EOD may still be edited at nowMs, else a reason code. */
  why: function (e, cfg, nowMs) {
    if (e.fixed_hours !== '' && e.fixed_hours != null) return 'lead_fixed';
    if ((Number(e.edit_count) || 0) >= EE.max(cfg)) return 'no_edits_left';
    var today = ATT.bkkDate(nowMs), hm = ATTC.hm(nowMs);
    if (wd_(e.work_date) !== today || hm > EE.until(cfg)) return 'too_late';
    return '';
  },
  left: function (e, cfg) { return Math.max(0, EE.max(cfg) - (Number(e.edit_count) || 0)); }
};

/** Extra EOD details for the phone (today's EODs only): what the edit form is filled with. */
function eeDetail_(e, cfg) {
  var cams = attTbl_('Camera hours').filter(function (c) { return c.eod_id === e.eod_id; })
    .map(function (c) { return { kit: c.kit, venue_id: c.venue_id, hrs: Number(c.filmed_hours) || 0, sd: Number(c.sd_cards) || 0, cond: c.kit_condition || 'ok', note: c.kit_note || '' }; });
  var cycles = attTbl_('Task cycles').filter(function (c) { return c.eod_id === e.eod_id; })
    .map(function (c) { return { kit: c.kit, task: c.task || c.typed, sec: Number(c.cycle_sec) || 0 }; });
  return { issues: e.issues || '', kit_note: e.kit_note || '', edits_left: EE.left(e, cfg), edit_why: EE.why(e, cfg, Date.now()), edit_count: Number(e.edit_count) || 0, cams: cams, cycles: cycles };
}

/** body: { submissionId, eodId, filmedHours, sdCards, kitCondition, kitNote, issues, cycles } or { …, cameras: [...] } (supervisor). */
function attEodEdit_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var cfg = attCfg_(), d = myDc_(me);
  if (!d) throw new AppError('not_linked', 'บัญชีนี้ยังไม่ได้เชื่อมกับรายชื่อ DC กรุณาแจ้งหัวหน้า');
  var v = eodValues_(b, cfg);
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var E = attTbl_('EODs'), e = E.find('eod_id', String(b.eodId || '').slice(0, 60));
    if (!e || e.employee_id !== d.employee_id) throw new AppError('not_found', 'ไม่พบ EOD');
    var why = EE.why(e, cfg, Date.now());
    if (why === 'lead_fixed') throw new AppError('invalid', 'หัวหน้าแก้ไข EOD นี้แล้ว กรุณาติดต่อหัวหน้างาน');
    if (why === 'no_edits_left') throw new AppError('invalid', 'แก้ไข EOD นี้ครบ ' + EE.max(cfg) + ' ครั้งแล้ว กรุณาติดต่อหัวหน้างาน');
    if (why === 'too_late') throw new AppError('invalid', 'หมดเวลาแก้ไข EOD ของวันนี้แล้ว กรุณาติดต่อหัวหน้างาน');
    var s = attTbl_('Sessions').find('session_id', e.session_id);
    if (!s) throw new AppError('not_found', 'ไม่พบการลงเวลา');
    if (s.kit === ATT_NO_KIT && !v.cams && !(attIsInternal_(d) && !attIsSup_(d))) throw new AppError('invalid', 'Please report the team cameras', { errors: [{ field: 'cameras', code: 'required' }] });
    if (s.kit !== ATT_NO_KIT && v.cams) throw new AppError('invalid', 'Camera list is for supervisors only');
    if (s.kit === ATT_NO_KIT && !v.cams) v = Object.assign({}, v, { hrs: 0, sd: 0, cond: 'ok', note: '' });
    var before = { filmed_hours: Number(e.filmed_hours), sd_cards: Number(e.sd_cards), kit_condition: e.kit_condition, kit_note: e.kit_note, issues: e.issues, tasks_json: e.tasks_json, tasks_other: e.tasks_other };
    var n = (Number(e.edit_count) || 0) + 1, now = CORE.nowIso();
    var patch = { filmed_hours: v.hrs, sd_cards: v.sd, kit_condition: v.cond, kit_note: v.note, issues: v.issues, tasks_json: JSON.stringify(v.tasks), tasks_other: v.other, edit_count: n, edited_at: now };
    if (attIsInternal_(d) && b.posted === true) patch.posted = 'TRUE';   // 0.9.13: an internal fix posted to the group counts the EOD as posted
    if (!e.orig_json) patch.orig_json = JSON.stringify(before);
    E.update(e, patch);
    var rec = Object.assign({}, e, patch);
    var C = attTbl_('Camera hours'); C.removeRows(C.filter(function (c) { return c.eod_id === e.eod_id; }));
    try { attCamRows_(s, rec, v, cfg); } catch (x) { attError_('cameraHours', { sub: me.sub, employee_id: s.employee_id }, x.code || 'server', x.message); }
    var T = attTbl_('Task cycles'); T.removeRows(T.filter(function (c) { return c.eod_id === e.eod_id; }));
    try { tkRows_(s, rec, v, cfg); } catch (x) { attError_('taskCycles', { sub: me.sub, employee_id: s.employee_id }, x.code || 'server', x.message); }
    attAudit_(me.sub, 'eod.self_edit', 'eod', e.eod_id, before, { filmed_hours: v.hrs, sd_cards: v.sd, kit_condition: v.cond, issues: v.issues, edit: n }, 'DC แก้ไขเอง ครั้งที่ ' + n);
    attDirty_();
    var out = { ok: true, session: Object.assign(sessOut_(s, rec), {}), edit: n, edits_left: EE.left(rec, cfg), edited_at: now };
    out.session.eod = Object.assign(out.session.eod, eeDetail_(rec, cfg));
    idemPut_(b.submissionId, me.sub, 'attEodEdit', out);
    return out;
  });
}
