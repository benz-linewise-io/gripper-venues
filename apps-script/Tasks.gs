/**
 * Tasks.gs — task + cycle time in the EOD (0.9.7, Benz 25 Dec 2026).
 *
 * Client rule (Zane): at most 1,000 cycles per task per location → hour limit = 1,000 × cycle time. The dashboard does that maths.
 * This file only collects the data:
 *   Task list   — platform task names added by internal staff in the app (exact names pasted from the platform).
 *   Task cycles — one row per task per EOD (supervisor: per team camera). cycle_sec = what the DC entered.
 *                 DCs pick from the list only (no free text, Nene 25 Dec). typed is filled only when an offline phone sends a name
 *                 that is no longer known; mapped_by / mapped_at are spare columns.
 * Task names shown in the app = Task list + the pull sheet's "Tasks" tab (if the pull writes one) + its "Task pipeline" tab.
 * Overrides of the cycle time are done in the dashboard (its own tab), never here.
 */

ATT_SCHEMA['Task list'] = ['task', 'added_by', 'added_at', 'note'];
ATT_SCHEMA['Task cycles'] = ['cycle_id', 'eod_id', 'session_id', 'work_date', 'mode', 'employee_id', 'reporter', 'venue_id', 'venue_name', 'kit', 'task', 'cycle_sec', 'typed', 'mapped_by', 'mapped_at', 'created_at'];
['Task list', 'Task cycles'].forEach(function (k) { if (SCHEMA_AUTOCREATE.indexOf(k) < 0) SCHEMA_AUTOCREATE.push(k); });
ATT_VER_TABS.push('Task cycles');   // a DC's last tasks are part of the cached bootstrap

var TK = {
  MAX_SEC: 7200,
  okName: function (s) { return /^[a-z0-9]+(_[a-z0-9]+|__[a-z0-9]+)*$/.test(String(s || '')) && String(s).length <= 120; },
  /** body cycles → [{ task, sec, typed }] ; unknown names are kept as typed text (an offline phone may have an older list). */
  clean: function (arr, list) {
    var known = {}; (list || []).forEach(function (t) { known[t] = 1; });
    var out = [], errs = [];
    (Array.isArray(arr) ? arr : []).slice(0, 10).forEach(function (c, i) {
      var task = String(c && c.task || '').trim().slice(0, 120), typed = '', sec = Number(c && c.sec);
      if (!task) { errs.push({ field: 'cycles', index: i, code: 'task' }); return; }
      if (!known[task]) { typed = task; task = ''; }   // picked from an older list on an offline phone: kept, not lost
      if (!isFinite(sec) || sec < 1 || sec > TK.MAX_SEC) { errs.push({ field: 'cycles', index: i, code: 'sec' }); return; }
      out.push({ task: task, sec: Math.round(sec), typed: task ? '' : typed });
    });
    return { rows: out, errs: errs };
  }
};

/** Sorted platform task names. Cached 5 min; adding a task clears it. */
function tkList_() {
  var c = CacheService.getScriptCache(), hit = c.get('tk_list');
  if (hit) { try { return JSON.parse(hit); } catch (e) { } }
  var set = {};
  attTbl_('Task list').all().forEach(function (r) { if (TK.okName(r.task)) set[r.task] = 1; });
  var cfg = attCfg_();
  if (cfg.pullId) {
    try {
      var book = SpreadsheetApp.openById(cfg.pullId);
      ['Tasks', 'Task pipeline'].forEach(function (n) {
        var sh = book.getSheetByName(n); if (!sh || sh.getLastRow() < 2) return;
        var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x).trim().toLowerCase(); }), ix = Math.max(0, h.indexOf('task'));
        v.slice(1).forEach(function (r) { var t = String(r[ix] || '').trim(); if (TK.okName(t)) set[t] = 1; });
      });
    } catch (e) { attError_('tkList', null, 'pull', e.message); }
  }
  var out = Object.keys(set).sort();
  try { c.put('tk_list', JSON.stringify(out), 300); } catch (e) { }
  return out;
}
/** { list, byVenue: { venue_id: [tasks used there, most used first] } } for the phone. */
function tkPublic_() {
  var c = CacheService.getScriptCache(), k = 'tk_pub_' + attVer_(), hit = c.get(k);
  if (hit) { try { return JSON.parse(hit); } catch (e) { } }
  var n = {}, since = ATT.bkkDate(Date.now() - 60 * 864e5);
  attTbl_('Task cycles').all().forEach(function (r) { if (!r.task || wd_(r.work_date) < since) return; var o = n[r.venue_id] = n[r.venue_id] || {}; o[r.task] = (o[r.task] || 0) + 1; });
  var by = {}; Object.keys(n).forEach(function (v) { by[v] = Object.keys(n[v]).sort(function (a, b) { return n[v][b] - n[v][a]; }).slice(0, 20); });
  var out = { list: tkList_(), byVenue: by };
  try { c.put(k, JSON.stringify(out), 300); } catch (e) { }
  return out;
}
/** This person's last 80 task rows → [[date, venue_id, kit, task, sec, typed]] newest first (smart fill on the phone). */
function tkMine_(empId) {
  return attTbl_('Task cycles').filter(function (r) { return r.employee_id === empId; })
    .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }).slice(0, 80)
    .map(function (r) { return [wd_(r.work_date), r.venue_id, r.kit, r.task, Number(r.cycle_sec) || 0, r.typed || '']; });
}

/** Called from writeEod_: one row per task (per camera for the supervisor). */
function tkRows_(s, rec, v, cfg) {
  var groups = v.cams ? v.cams.map(function (c) { var rm = attCamRoom_(cfg, s.venue_id, c.kit, c.room); return { kit: c.kit, vid: rm ? rm.id : s.venue_id, vname: rm ? rm.name : s.venue_name, rows: c.cycles || [] }; })
    : [{ kit: s.kit === ATT_NO_KIT ? '' : s.kit, vid: s.venue_id, vname: s.venue_name, rows: v.cycles || [] }];
  var d = attTbl_('DCs').find('employee_id', s.employee_id) || {}, T = attTbl_('Task cycles');
  groups.forEach(function (g) {
    g.rows.forEach(function (c) {
      T.insert({ cycle_id: CORE.uuid(), eod_id: rec.eod_id, session_id: s.session_id, work_date: rec.work_date, mode: rec.mode, employee_id: s.employee_id, reporter: dcName_(d),
        venue_id: g.vid || '', venue_name: g.vname || '', kit: g.kit || '', task: c.task, cycle_sec: c.sec, typed: c.typed, mapped_by: '', mapped_at: '', created_at: rec.created_at });
    });
  });
}

function tkCanEdit_(me) {
  if (isLead_(me)) return true;
  var d = myDc_(me); return !!(d && attIsInternal_(d));
}
/** body: { submissionId, task } — internal staff add an exact platform task name. */
function attTaskAdd_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!tkCanEdit_(me)) throw new AppError('forbidden', 'Internal staff only');
  checkSubmissionId_(b.submissionId);
  var task = String(b.task || '').trim();
  if (!TK.okName(task)) throw new AppError('invalid', 'Task name', { errors: [{ field: 'task', code: 'format' }] });
  var res = withLock_(function () {
    var T = attTbl_('Task list');
    if (T.find('task', task) || tkList_().indexOf(task) >= 0) return { added: false };
    T.insert({ task: task, added_by: me.nickname || me.sub, added_at: CORE.nowIso(), note: '' });
    audit_(me.sub, 'attTaskAdd', 'Task list', task, null, { task: task });
    return { added: true };
  });
  CacheService.getScriptCache().remove('tk_list'); attBump_();
  return { added: res.added, tasks: tkList_() };
}
