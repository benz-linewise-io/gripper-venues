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
  /** kit|day → [{ vid, from, to }] (HH:MM Bangkok, check-in → EOD). A camera can visit two locations in one day (25 Dec: GR19/20 Winnergem AM, NSP PM). */
  visits: function (cams, sessions, eods) {
    var ses = {}, eod = {}, out = {};
    sessions.forEach(function (x) { ses[x.session_id] = x; }); eods.forEach(function (x) { eod[x.eod_id] = x; });
    cams.forEach(function (r) {
      var k = String(r.kit || '').toUpperCase(); if (!/^GR\d+$/.test(k) || !r.venue_id) return;
      var s = ses[r.session_id] || {}, e = eod[r.eod_id] || {};
      (out[k + '|' + wd_(r.work_date)] = out[k + '|' + wd_(r.work_date)] || []).push({ vid: r.venue_id, from: ATTC.hm(ATT.parseTime(s.photo_time)) || '00:00', to: ATTC.hm(ATT.parseTime(e.submit_time)) || '23:59' });
    });
    Object.keys(out).forEach(function (k) { out[k].sort(function (a, b) { return a.from < b.from ? -1 : 1; }); });
    return out;
  },
  /** Location of a clip that starts at hm: the visit it falls in, else the last visit started before it, else the first. */
  pick: function (list, hm) {
    if (!list || !list.length) return '';
    if (!hm) return list.length === 1 ? list[0].vid : '';
    var inside = list.filter(function (v) { return v.from <= hm && hm <= v.to; });
    if (inside.length) return inside[inside.length - 1].vid;
    var before = list.filter(function (v) { return v.from <= hm; });
    return (before.length ? before[before.length - 1] : list[0]).vid;
  },
  real: function (s) { return TK.okName(s) && s !== 'unknown' && !/^thtest/.test(s); },   // platform placeholders / test tasks never offered
  okName: function (s) { s = String(s || ''); return s.length >= 3 && s.length <= 120 && /^[a-z0-9\u0E00-\u0E7F]+(_{1,2}[a-z0-9\u0E00-\u0E7F]+)*$/.test(s); },
  /** 0.9.11: typed task codes → one form. "Cable packaging — adapter kit boxing" → cable_packaging__adapter_kit_boxing. Same as the app. */
  norm: function (v) { return String(v || '').trim().replace(/\s+[—–-]\s+/g, '__').toLowerCase().replace(/[^a-z0-9\u0E00-\u0E7F_]+/g, '_').replace(/_{3,}/g, '__').replace(/^_+|_+$/g, '').slice(0, 120); },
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
      ['Tasks', 'Task pipeline', 'Task videos'].forEach(function (n) {
        var sh = book.getSheetByName(n); if (!sh || sh.getLastRow() < 2) return;
        var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x).trim().toLowerCase(); }), ix = Math.max(0, h.indexOf('task'));
        v.slice(1).forEach(function (r) { var t = String(r[ix] || '').trim(); if (TK.real(t)) set[t] = 1; });
      });
    } catch (e) { attError_('tkList', null, 'pull', e.message); }
  }
  var out = Object.keys(set).sort();
  try { c.put('tk_list', JSON.stringify(out), 300); } catch (e) { }
  return out;
}
/** Uploaded footage per task → location (same join as the dashboard): pull "Task videos" (kit, film day, task) × Camera hours (kit, day → venue).
 *  -> { venue_id: { task: seconds } }. Cached 30 min (the pull runs once a day). */
function tkFootage_() {
  var c = CacheService.getScriptCache(), hit = c.get('tk_foot');
  if (hit) { try { return JSON.parse(hit); } catch (e) { } }
  var out = {}, cfg = attCfg_();
  if (cfg.pullId) {
    try {
      var sh = SpreadsheetApp.openById(cfg.pullId).getSheetByName('Task videos');
      if (sh && sh.getLastRow() > 1) {
        var where = TK.visits(attTbl_('Camera hours').all(), attTbl_('Sessions').all(), attTbl_('EODs').all());
        var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x).trim(); }), ix = function (n) { return h.indexOf(n); };
        v.slice(1).forEach(function (r) {
          var kit = String(r[ix('kit')] || '').toUpperCase(), d = r[ix('film_date')], task = String(r[ix('task')] || '').trim();
          d = d instanceof Date ? ATT.bkkDate(d.getTime()) : String(d || '').slice(0, 10);
          var fs = r[ix('first_start')]; fs = fs instanceof Date ? ATTC.hm(fs.getTime()) : String(fs || '').slice(0, 5);
          var vid = TK.pick(where[kit + '|' + d], fs); if (!vid || !TK.real(task)) return;
          var sec = Math.max(Number(r[ix('head_sec')]) || 0, Number(r[ix('left_sec')]) || 0, Number(r[ix('right_sec')]) || 0);
          var o = out[vid] = out[vid] || {}; o[task] = (o[task] || 0) + sec;
        });
      }
    } catch (e) { attError_('tkFootage', null, 'pull', e.message); }
  }
  try { c.put('tk_foot', JSON.stringify(out), 1800); } catch (e) { }
  return out;
}
/** { list, byVenue: { venue_id: [tasks of that location: footage + tasks DCs picked there, most first] } } for the phone. */
function tkPublic_() {
  var c = CacheService.getScriptCache(), k = 'tk_pub_' + attVer_(), hit = c.get(k);
  if (hit) { try { return JSON.parse(hit); } catch (e) { } }
  var n = {}, since = ATT.bkkDate(Date.now() - 60 * 864e5), foot = tkFootage_();
  Object.keys(foot).forEach(function (vid) { var o = n[vid] = n[vid] || {}; Object.keys(foot[vid]).forEach(function (t) { o[t] = (o[t] || 0) + foot[vid][t] / 60; }); });
  attTbl_('Task cycles').all().forEach(function (r) { if (!r.task || wd_(r.work_date) < since) return; var o = n[r.venue_id] = n[r.venue_id] || {}; o[r.task] = (o[r.task] || 0) + 1; });   // ranked by filmed minutes; a DC pick counts as 1
  var by = {}; Object.keys(n).forEach(function (v) { by[v] = Object.keys(n[v]).sort(function (a, b) { return n[v][b] - n[v][a]; }).slice(0, 30); });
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
  return !!myDc_(me);   // 0.9.9: DCs too (Nene) — only exact platform-style names are accepted
}
/** body: { submissionId, task } — anyone on the team adds an exact platform task name (pasted). */
function attTaskAdd_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!tkCanEdit_(me)) throw new AppError('forbidden', 'Not linked to the Grape team');
  checkSubmissionId_(b.submissionId);
  var task = TK.norm(b.task);
  if (!TK.okName(task)) throw new AppError('invalid', 'Task name', { errors: [{ field: 'task', code: 'format' }] });
  var res = withLock_(function () {
    var T = attTbl_('Task list');
    if (T.find('task', task) || tkList_().indexOf(task) >= 0) return { added: false };
    var d = myDc_(me); T.insert({ task: task, added_by: d ? dcName_(d) + ' (' + d.employee_id + ')' : (me.nickname || me.sub), added_at: CORE.nowIso(), note: '' });
    audit_(me.sub, 'attTaskAdd', 'Task list', task, null, { task: task });
    return { added: true };
  });
  CacheService.getScriptCache().remove('tk_list'); attBump_();
  return { added: res.added, tasks: tkList_() };
}
