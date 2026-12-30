/**
 * Attend.gs — Project Grape attendance + EOD (Phase 1).
 * Separate restricted spreadsheet ATT (Script Property ATT_ID): raw check-ins and EODs, DCs, settings, audit.
 * Employee list is read from the HR sheet (Script Property EMP_ID, tab "All TH Employees"), never written.
 * Rules (spec rev 3.2):
 *   - Identity = verified LINE user ID linked once to a permanent employee ID by a grape_lead. DCs never pick a name.
 *   - Start time = photo time (phone). Server time is stored next to it; skew and offline delay are separate flags.
 *   - One open venue session per DC. EOD closes it. Wrong check-ins are replaced (audited), never deleted.
 *   - Practice records (orientation) are classified on the server and kept separate. They never count.
 *   - Every record snapshots the venue start time and the policy in force, for Phase 2 calculations.
 */

var ATT_SCHEMA = {
  Settings: ['key', 'value', 'notes'],
  DCs: ['employee_id', 'project_id', 'name_th', 'name_en', 'nickname', 'hr_status', 'official_start', 'last_day',
    'line_user_id', 'kit', 'consent_signed', 'consent_by', 'consent_at', 'linked_by', 'linked_at', 'synced_at', 'type'],   // type: '' = DC, 'Internal' = linewise staff
  Sessions: ['session_id', 'submission_id', 'employee_id', 'line_user_id', 'work_date', 'mode', 'seq', 'venue_uuid', 'venue_id', 'venue_name',
    'venue_lat', 'venue_lng', 'photo_time', 'sent_time', 'server_time', 'clock_skew_s', 'offline_delay_s', 'original_photo_time',
    'lat', 'lng', 'gps_acc_m', 'distance_m', 'kit', 'photo_id', 'venue_start', 'policy_json', 'flags', 'status',
    'replaces_session_id', 'replaced_by', 'eod_id', 'entered_by', 'entry_reason', 'created_at', 'posted'],
  EODs: ['eod_id', 'submission_id', 'session_id', 'employee_id', 'work_date', 'mode', 'submit_time', 'sent_time', 'server_time',
    'clock_skew_s', 'offline_delay_s', 'lat', 'lng', 'gps_acc_m', 'distance_m', 'filmed_hours', 'tasks_json', 'tasks_other',
    'sd_cards', 'kit_condition', 'kit_note', 'issues', 'flags', 'entered_by', 'entry_reason', 'created_at',
    'fixed_hours', 'fixed_sd', 'fixed_by', 'fixed_at', 'fixed_reason', 'posted'],   // 0.7.3: lead correction; the DC's own numbers stay in filmed_hours / sd_cards
  // One row per camera per EOD (DC: their own camera; supervisor: each team camera they report). Feeds the filmed-hours dashboard.
  'Camera hours': ['eod_id', 'session_id', 'work_date', 'mode', 'org', 'employee_id', 'reporter', 'venue_id', 'venue_name', 'kit', 'filmed_hours', 'sd_cards', 'kit_condition', 'kit_note', 'entered_by', 'created_at'],
  'Work schedule': ['venue_uuid', 'venue_id', 'venue_name', 'work_start', 'work_end', 'ot_end', 'updated_by', 'notes'],   // read by header name (attSchedMap_)
  Leave: ['employee_id', 'date', 'type', 'entered_by', 'entered_at', 'note'],
  Errors: ['ts', 'action', 'employee_id', 'line_user_id', 'code', 'message', 'client_version'],
  Audit: ['ts', 'actor', 'action', 'entity', 'entity_id', 'before_json', 'after_json', 'reason']
};

SCHEMA.ATT = ATT_SCHEMA;

var ATT_DEFAULTS = {
  supKits: ['GR01', 'GR02', 'GR03', 'GR04', 'GR05', 'GR06', 'GR07', 'GR08', 'GR09', 'GR10'],   // cameras a supervisor (SUP row) reports in EOD
  // 0.9.6: rooms of one building that count as separate locations. The supervisor checks in once; each team camera carries its room.
  // kits = cameras that start in that room; every other camera starts in the first room.
  supRooms: [{ id: 'WH-01', label: '1', name: 'ร่วมแสงศิลป์ 1' }, { id: 'WH-02', label: '2', name: 'ร่วมแสงศิลป์ 2', kits: ['GR04', 'GR05', 'GR06'] }],
  supOrg: 'Samut Sakhon', dcOrg: 'BKK',   // 'org' column of Camera hours
  projectStart: '2026-12-17',            // official counting starts (Official start)
  dayTargetH: 5, shortDayFrom: '2026-12-23',   // 0.9.2: days under target from this date go to the review list
  practiceDates: ['2026-12-16'],         // orientation: every record that day is practice
  practiceForce: false,                  // manual switch (Benz): everything is practice while true
  practiceVenues: [{ id: 'PRAC-TDP', name: 'True Digital Park (ฝึกใช้งาน)', lat: 13.6856, lng: 100.6106, start: '09:00', radiusM: 400 }],
  kits: ['GR01', 'GR02', 'GR03', 'GR04', 'GR05', 'GR06', 'GR07', 'GR08', 'GR09', 'GR10', 'GR11', 'GR12', 'GR13', 'GR14', 'GR15', 'GR16', 'GR17', 'GR18', 'GR19', 'GR20'],
  gpsRadiusM: 200, branchPickM: 50, gpsPoorAccM: 100, clockSkewMin: 5, offlineFlagMin: 15,
  lateAllowMin: 0, lateFlagMin: 15,   // lateAllowMin = whole minutes of grace (0 = must be on time)
  breakAfterH: 5, breakH: 1, normalH: 8, otBasis: 'filmed', otBaseMin: 300, otBlockMin: 25, otBonusMin: 5,
  maxFilmedHours: 16, maxSdCards: 30, restDays: [0],   // 0 = Sunday
  employeeTab: 'All TH Employees', employeeProject: 'Project Grape', photoRetentionDays: 90, practicePhotoDays: 7,
  photoLinkPublic: true,  // check-in photo viewable by link so the LINE group post can show it
  filmedLeewayMin: 15     // EOD: filmed hours more than (check-in → EOD) + this many minutes → flag 'filmed_over_span'
};

/** Supervisors (DCs tab rows with project_id SUP, added by hand) can check in without a camera: kit 'NONE'. */
var ATT_NO_KIT = 'NONE';
function attIsSup_(d) { return String(d && d.project_id || '').toUpperCase() === 'SUP'; }
function attKitOk_(cfg, d, kit) { return cfg.kits.indexOf(kit) >= 0 || (kit === ATT_NO_KIT && (attIsSup_(d) || attIsInternal_(d))); }
/** Internal = linewise staff (leads, runners, supervisors). Same check-in/EOD, no consent, never counted in hours, allowance,
 *  absent, review or group posts. Self-enrolled by LINE account (attJoinInternal_), or type set to 'Internal' by hand. */
/** 0.9.13: internal staff choose whether a check-in / EOD is posted to the group ('TRUE'/'FALSE'); DCs always post (''). */
function attPosted_(d, b) { return attIsInternal_(d) ? (b && b.posted === true ? 'TRUE' : 'FALSE') : ''; }
function attIsPosted_(x) { return String(x && x.posted || '').toUpperCase() === 'TRUE'; }
function attIsInternal_(d) { return String(d && d.type || '').trim().toLowerCase() === 'internal'; }
var ATT_MODES = { OFFICIAL: 'official', PRACTICE: 'practice', MANUAL: 'manual' };

// ---------------- plumbing ----------------
function attOn_() { return !!PropertiesService.getScriptProperties().getProperty('ATT_ID'); }
function attTbl_(name) { return new Tbl('ATT', name); }
function attCfg_() {
  var c = CacheService.getScriptCache(), hit = c.get('att_cfg_v1');
  if (hit) return JSON.parse(hit);
  var out = JSON.parse(JSON.stringify(ATT_DEFAULTS));
  attTbl_('Settings').all().forEach(function (r) { if (!r.key) return; try { out[r.key] = JSON.parse(r.value); } catch (e) { out[r.key] = r.value; } });
  c.put('att_cfg_v1', JSON.stringify(out), 300);
  return out;
}
function attCfgFlush_() { CacheService.getScriptCache().remove('att_cfg_v1'); }
function attAudit_(actor, action, entity, id, before, after, reason) {
  attTbl_('Audit').insert({ ts: CORE.nowIso(), actor: actor, action: action, entity: entity, entity_id: id || '',
    before_json: before == null ? '' : JSON.stringify(before).slice(0, 40000), after_json: after == null ? '' : JSON.stringify(after).slice(0, 40000), reason: reason || '' });
}
function attError_(action, me, code, msg, ver) {
  try { attTbl_('Errors').insert({ ts: CORE.nowIso(), action: action, employee_id: me && me.employee_id || '', line_user_id: me && me.sub || '', code: code, message: String(msg || '').slice(0, 300), client_version: ver || '' }); } catch (e) { }
}
function isLead_(me) { return hasRole_(me, ROLES.GRAPE_LEAD); }
/** Sheets turns 'YYYY-MM-DD' into a date when a row is appended; Tbl reads it back as an ISO string. Always compare the first 10 chars. */
function wd_(v) { return String(v || '').slice(0, 10); }

/** Pure helpers (also tested in Node). */
var ATT = {
  /** 'YYYY-MM-DD' in Bangkok for an epoch ms. */
  bkkDate: function (ms) { return new Date(ms + 7 * 3600e3).toISOString().slice(0, 10); },
  bkkHm: function (ms) { return new Date(ms + 7 * 3600e3).toISOString().slice(11, 16); },
  /** Client time: ISO string or epoch ms -> epoch ms, or NaN. */
  parseTime: function (v) { var n = typeof v === 'number' ? v : Date.parse(String(v || '')); return isFinite(n) ? n : NaN; },
  isPractice: function (cfg, dateIso, venueId) {
    if (cfg.practiceForce === true || String(cfg.practiceForce) === 'true') return true;
    if ((cfg.practiceVenues || []).some(function (p) { return p.id === venueId; })) return true;
    if ((cfg.practiceDates || []).indexOf(dateIso) >= 0) return true;
    return !!cfg.projectStart && dateIso < cfg.projectStart;
  },
  /** Flags from timing + GPS. o: { photoMs, sentMs, serverMs, acc, dist, hasVenueGps, radiusM } */
  flags: function (cfg, o) {
    var f = [];
    var skewS = isFinite(o.sentMs) ? Math.round((o.serverMs - o.sentMs) / 1000) : null;
    var delayS = isFinite(o.sentMs) && isFinite(o.photoMs) ? Math.round((o.sentMs - o.photoMs) / 1000) : null;
    if (skewS != null && Math.abs(skewS) > cfg.clockSkewMin * 60) f.push('clock_skew');
    if (delayS != null && delayS > cfg.offlineFlagMin * 60) f.push('offline_late');
    if (o.acc == null || !isFinite(o.acc)) f.push('gps_none');
    else if (o.acc > cfg.gpsPoorAccM) f.push('gps_poor');
    if (!o.hasVenueGps) f.push('venue_no_gps');
    else if (o.dist != null && o.dist > (o.radiusM || cfg.gpsRadiusM)) f.push('far');
    return { flags: f, skewS: skewS, delayS: delayS };
  },
  normTime: function (s) {
    if (s instanceof Date) return isNaN(s) ? '' : ('0' + s.getHours()).slice(-2) + ':' + ('0' + s.getMinutes()).slice(-2);
    if (typeof s === 'number' && s >= 0 && s < 1) { var mm = Math.round(s * 1440); return ('0' + Math.floor(mm / 60)).slice(-2) + ':' + ('0' + mm % 60).slice(-2); }
    var iso = String(s || '').match(/^1899-12-30T(\d{2}):(\d{2}):(\d{2})/);   // time-only cell read back as text: 1899 date, Bangkok LMT (+06:42:04) shown as +07:00 → 17m56s too late
    if (iso) { var mm2 = (+iso[1] * 3600 + +iso[2] * 60 + +iso[3] - 1076); mm2 = Math.round(((mm2 % 86400) + 86400) % 86400 / 60); return ('0' + Math.floor(mm2 / 60)).slice(-2) + ':' + ('0' + mm2 % 60).slice(-2); }
    var m = String(s || '').trim().match(/^(\d{1,2})[:.](\d{2})(?:\s*(?:น\.?|นาฬิกา))?$/); return m && +m[1] < 24 && +m[2] < 60 ? ('0' + m[1]).slice(-2) + ':' + m[2] : ''; },
  /** HR sheet date cell -> 'YYYY-MM-DD' or ''. Accepts Date, '17 Dec 2026', '12/17/2026', '2026-12-17'. */
  hrDate: function (v) {
    if (v instanceof Date && isFinite(v)) return new Date(v.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    var s = String(v || '').trim(); if (!s) return '';
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);   // US m/d/yyyy as in the sheet
    var mon = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/); if (m && mon[m[2].toLowerCase()]) return m[3] + '-' + ('0' + mon[m[2].toLowerCase()]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return '';
  }
};

// ---------------- employees ----------------
/** Copy Project Grape rows from the HR sheet into ATT/DCs (upsert by employee_id). Local columns are never touched. */
function attSyncDcs_(force) {
  var cache = CacheService.getScriptCache();
  if (!force && cache.get('att_dc_sync')) return 0;
  var empId = PropertiesService.getScriptProperties().getProperty('EMP_ID');
  if (!empId) return 0;
  var cfg = attCfg_(), sh = SpreadsheetApp.openById(empId).getSheetByName(cfg.employeeTab);
  if (!sh) throw new AppError('setup', 'Employee tab not found: ' + cfg.employeeTab);
  var vals = sh.getDataRange().getValues(), head = vals[0].map(function (h) { return String(h).trim(); });
  var ix = function (h) { return head.indexOf(h); };
  var need = ['ID', 'Project', 'Project ID', 'Status', 'Nickname', 'Full name (TH)', 'Full name (EN)', 'Official start', 'Last day'];
  need.forEach(function (h) { if (ix(h) < 0) throw new AppError('schema', 'Employee sheet is missing column: ' + h); });
  var n = 0, skipTeams = (cfg.skipTeams || ['Management']).map(function (x) { return String(x).trim().toLowerCase(); }), keep = {};
  withLock_(function () {
    var D = attTbl_('DCs'), now = CORE.nowIso();
    vals.slice(1).forEach(function (r) {
      var id = CORE.clean(r[ix('ID')], 30);
      if (!id || String(r[ix('Project')]).trim() !== cfg.employeeProject) return;
      if (ix('Team') >= 0 && skipTeams.indexOf(String(r[ix('Team')]).trim().toLowerCase()) >= 0) return;   // managers are not DCs
      keep[id] = 1;
      var rec = { project_id: CORE.clean(r[ix('Project ID')], 30), name_th: CORE.clean(r[ix('Full name (TH)')], 80), name_en: CORE.clean(r[ix('Full name (EN)')], 80),
        nickname: CORE.clean(r[ix('Nickname')], 30), hr_status: CORE.clean(r[ix('Status')], 30), official_start: ATT.hrDate(r[ix('Official start')]),
        last_day: ATT.hrDate(r[ix('Last day')]), synced_at: now };
      if (ix('Camera code') >= 0) {   // HR sheet is the source of the assigned kit: 'gr11' -> 'GR11'
        var cam = String(r[ix('Camera code')] || '').trim().toUpperCase().replace(/\s+/g, '');
        if (cfg.kits.indexOf(cam) >= 0) rec.kit = cam;
      }
      var cur = D.find('employee_id', id);
      if (cur) D.update(cur, rec); else { rec.employee_id = id; D.insert(rec); }
      n++;
    });
    // Rows no longer in Grape (moved project, or a manager): drop them if never linked and no attendance. TEST rows (no synced_at) stay.
    var used = {}; attTbl_('Sessions').all().forEach(function (s) { used[s.employee_id] = 1; });
    D.all().filter(function (d) { return d.synced_at && !keep[d.employee_id] && !d.line_user_id && !used[d.employee_id]; })
      .sort(function (a, b) { return b._row - a._row; })
      .forEach(function (d) { D.sh.deleteRows(d._row, 1); });
    D._rows = null;
  });
  cache.put('att_dc_sync', '1', 600);
  return n;
}
function dcName_(d) { return d ? (d.nickname || d.name_th || d.name_en || d.employee_id) : ''; }
function dcOut_(d) {
  return { employee_id: d.employee_id, project_id: d.project_id, name: dcName_(d), name_th: d.name_th, name_en: d.name_en, hr_status: d.hr_status,
    official_start: wd_(d.official_start), last_day: wd_(d.last_day), kit: d.kit, consent: attIsInternal_(d) || String(d.consent_signed) === 'TRUE', linked: !!d.line_user_id, line_user_id: d.line_user_id,
    internal: attIsInternal_(d), sup: attIsSup_(d) };
}
function myDc_(me) { return attTbl_('DCs').find('line_user_id', me.sub); }
/** Is this LINE account linked to a Grape DC? Cached 10 min; cleared when a lead links/unlinks. Used by bootstrap to open the right tab. */
function attIsDc_(sub) {
  if (!attOn_()) return false;
  var c = CacheService.getScriptCache(), k = 'attdc_' + sub, hit = c.get(k);
  if (hit) return hit === '1';
  var yes = false; try { yes = !!attTbl_('DCs').findFast('line_user_id', sub); } catch (e) { }
  c.put(k, yes ? '1' : '0', yes ? 600 : 60);
  return yes;
}

// ---------------- venues ----------------
/** Grape venues the app knows (cached list) plus practice venues. */
/** 0.9.1: cached 5 min per venue-list version + schedule version (the Work schedule read was on every open). */
function attVenues_() {
  var c = CacheService.getScriptCache(), k = 'attven_' + (c.get('lv_ver') || 'x') + '_' + (c.get('att_sched_ver') || 'x') + '_' + (c.get('att_ver') || 'x'), hit = c.get(k);
  if (hit) { try { return JSON.parse(hit); } catch (e) { } }
  var out = attVenuesRaw_(), txt = JSON.stringify(out);
  if (txt.length < 95000) { try { c.put(k, txt, 300); } catch (e) { } }
  return out;
}
function attSchedBump_() { try { CacheService.getScriptCache().put('att_sched_ver', String(Date.now()), 21600); } catch (e) { } }
function attVenuesRaw_() {
  var cfg = attCfg_(), L = listCached_();
  var sm = attSchedMap_();
  var out = L.venues.filter(function (v) {
    return v.approval_status === 'approved' && String(v.projects || '').toLowerCase().split(',').indexOf('grape') >= 0;   // approved venues only (a pending lead can't be checked into)
  }).map(function (v) {
    return { uuid: v.uuid, id: v.master_id || '', name: v.name_th || v.name_en, lat: v.lat === '' ? null : Number(v.lat), lng: v.lng === '' ? null : Number(v.lng), start: attSchedFor_(sm, v.uuid, v.master_id).start, end: attSchedFor_(sm, v.uuid, v.master_id).end, otEnd: attSchedFor_(sm, v.uuid, v.master_id).ot, practice: false };
  });
  (cfg.practiceVenues || []).forEach(function (p) { out.push({ uuid: p.id, id: p.id, name: p.name, lat: p.lat, lng: p.lng, start: ATT.normTime(p.start), end: ATT.normTime(p.end) || '18:00', otEnd: '', practice: true, radiusM: p.radiusM }); });
  return out;
}

/** Work schedule tab: one row per Grape venue, so Nene only picks work_start.
 *  Runs on the 15-min syncJob (force) and when a lead opens the lead tab (10-min cache).
 *  Adds new Grape venues, fills a missing venue_id, keeps venue_name current. Never touches work_start. */
function attFillSchedule_(force) {
  var c = CacheService.getScriptCache();
  if (!force && c.get('att_sched_fill')) return 0;
  var n = 0;
  withLock_(function () {
    var sh = ss_('ATT').getSheetByName('Work schedule'), vals = sh.getDataRange().getValues(), head = vals[0].map(function (h) { return String(h).trim(); });
    var ix = function (h) { return head.indexOf(h); }, byU = {}, byId = {};
    ['venue_uuid', 'venue_id', 'venue_name'].forEach(function (h) { if (ix(h) < 0) throw new AppError('schema', 'Work schedule is missing column ' + h); });
    vals.slice(1).forEach(function (r, i) {
      var o = { row: i + 2, uuid: String(r[ix('venue_uuid')] || ''), id: String(r[ix('venue_id')] || ''), name: String(r[ix('venue_name')] || '') };
      if (o.uuid) byU[o.uuid] = o; if (o.id) byId[o.id.trim().toUpperCase()] = o;
    });
    attVenues_().forEach(function (v) {
      if (v.practice) return;
      var r = byU[v.uuid] || (v.id && byId[v.id.toUpperCase()]);
      if (!r) {
        var row = head.map(function (h) { return h === 'venue_uuid' ? v.uuid : h === 'venue_id' ? v.id : h === 'venue_name' ? v.name : ''; });
        sh.appendRow(row); n++; return;
      }
      var patch = {};
      if (!r.uuid && v.uuid) patch.venue_uuid = v.uuid;
      if (!r.id && v.id) patch.venue_id = v.id;
      if (v.name && r.name !== v.name) patch.venue_name = v.name;
      var ks = Object.keys(patch);
      ks.forEach(function (k) { sh.getRange(r.row, ix(k) + 1).setValue(patch[k]); });   // cell by cell: never rewrites the times
      if (ks.length) n++;
    });
  });
  if (n) attSchedBump_();
  c.put('att_sched_fill', '1', 600);
  return n;
}

// ---------------- API ----------------
function attPublicCfg_(cfg) {
  return { gpsRadiusM: cfg.gpsRadiusM, branchPickM: cfg.branchPickM, gpsPoorAccM: cfg.gpsPoorAccM, kits: cfg.kits, supKits: cfg.supKits || [], supRooms: cfg.supRooms || [], maxFilmedHours: cfg.maxFilmedHours,
    maxSdCards: cfg.maxSdCards, lateAllowMin: cfg.lateAllowMin, filmedLeewayMin: cfg.filmedLeewayMin, projectStart: cfg.projectStart, practiceDates: cfg.practiceDates, practiceForce: cfg.practiceForce === true || String(cfg.practiceForce) === 'true' };
}
function sessOut_(s, eod) {
  return { session_id: s.session_id, work_date: wd_(s.work_date), mode: s.mode, seq: Number(s.seq) || 1, venue_uuid: s.venue_uuid, venue_name: s.venue_name,
    photo_time: s.photo_time, server_time: s.server_time, distance_m: s.distance_m === '' ? null : Number(s.distance_m), kit: s.kit, flags: String(s.flags || '').split(',').filter(Boolean),
    status: s.status, entered_by: s.entered_by ? 'lead' : '', posted: attIsPosted_(s),
    eod: eod ? { eod_id: eod.eod_id, posted: attIsPosted_(eod), submit_time: eod.submit_time, filmed_hours: attEodHrs_(eod), sd_cards: attEodSd_(eod), fixed: eod.fixed_hours !== '' && eod.fixed_hours != null, kit_condition: eod.kit_condition, distance_m: eod.distance_m === '' ? null : Number(eod.distance_m), flags: String(eod.flags || '').split(',').filter(Boolean) } : null };
}
function mySessions_(empId, days) {
  var since = ATT.bkkDate(Date.now() - (days || 45) * 864e5), today = ATT.bkkDate(Date.now()), cfg = null;
  var eods = {}; attTbl_('EODs').all().forEach(function (e) { if (e.employee_id === empId) eods[e.session_id] = e; });
  return attTbl_('Sessions').filter(function (s) { return s.employee_id === empId && wd_(s.work_date) >= since && s.status !== 'replaced'; })
    .sort(function (a, b) { return String(b.photo_time).localeCompare(String(a.photo_time)); })
    .map(function (s) {
      var o = sessOut_(s, eods[s.session_id]), e = eods[s.session_id];
      if (e && wd_(s.work_date) === today) { cfg = cfg || attCfg_(); o.eod = Object.assign(o.eod, eeDetail_(e, cfg)); }   // 0.9.12: today's EOD can still be fixed by the DC
      return o;
    });
}

/** 0.9.2: dates a lead excused as a short day (not the DC's fault) → skipped in the phone's streak count. */
function attExcused_(empId) {
  var last = {};
  attTbl_('Decisions').all().filter(function (x) { return x.employee_id === empId && x.item === 'short_day'; })
    .sort(function (a, b) { return String(a.ts).localeCompare(String(b.ts)); }).forEach(function (x) { last[wd_(x.work_date)] = x.decision; });
  return Object.keys(last).filter(function (k) { return last[k] === 'excuse'; }).sort();
}
/** { enabled, dc, lead, cfg, venues, sessions, excused, practiceToday } */
function attBootstrap_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!attOn_()) return { enabled: false };
  var cfg = attCfg_(), lead = isLead_(me), today = ATT.bkkDate(Date.now());
  // 0.9.1: the DC profile + 45 days of sessions are cached per person until any attendance write (att_ver) or 10 min.
  var c = CacheService.getScriptCache(), k = 'attb_' + me.sub + '_' + attVer_() + '_' + today, mine = null, hit = c.get(k);
  if (hit) { try { mine = JSON.parse(hit); } catch (e) { } }
  if (!mine) {
    var d = myDc_(me);
    mine = { dc: d ? dcOut_(d) : null, sessions: d ? mySessions_(d.employee_id, 45) : [], excused: d ? attExcused_(d.employee_id) : [], myTasks: d ? tkMine_(d.employee_id) : [] };
    var txt = JSON.stringify(mine); if (txt.length < 95000) { try { c.put(k, txt, 600); } catch (e) { } }
  }
  return {
    enabled: true, lead: lead, cfg: attPublicCfg_(cfg), venues: attVenues_(), today: today,
    practiceToday: ATT.isPractice(cfg, today, ''),
    dc: mine.dc, sessions: mine.sessions, excused: mine.excused || [], tasks: tkPublic_(), myTasks: mine.myTasks || [],
    verified: mine.dc && !mine.dc.sup && typeof vfMine_ === 'function' ? vfMine_(mine.dc.employee_id) : []   // 0.9.3: [[date, verifiedH, eodH]]
  };
}

function numOrNull_(v) { var n = typeof v === 'number' ? v : (v === '' || v == null ? NaN : Number(v)); return isFinite(n) ? n : null; }
function checkGps_(b) {
  var lat = numOrNull_(b.lat), lng = numOrNull_(b.lng), acc = numOrNull_(b.acc);
  if (lat == null || lng == null || !CORE.isLat(lat) || !CORE.isLng(lng)) return { lat: null, lng: null, acc: null };
  return { lat: lat, lng: lng, acc: acc == null ? null : Math.max(0, Math.round(acc)) };
}
function savePhoto_(subId, data, me, practice) {
  data = String(data || '').replace(/^data:image\/\w+;base64,/, '');
  if (!/^[A-Za-z0-9+\/=]+$/.test(data) || data.length > 1400000) throw new AppError('invalid', 'Photo is too large or not an image');
  var bytes = Utilities.base64Decode(data);
  if (bytes.length < 200 || !(bytes[0] === -1 && bytes[1] === -40)) throw new AppError('invalid', 'Photo must be a JPEG');
  var props = PropertiesService.getScriptProperties(), fid = props.getProperty('ATT_PHOTO_FOLDER_ID');
  if (!fid) { fid = DriveApp.createFolder('Grape Attendance photos (restricted)').getId(); props.setProperty('ATT_PHOTO_FOLDER_ID', fid); }
  var folder = DriveApp.getFolderById(fid), name = (practice ? 'practice_' : '') + subId + '.jpg';
  var it = folder.getFilesByName(name), f;
  if (it.hasNext()) f = it.next();
  else { f = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name)); f.setDescription('Grape check-in · ' + (me.nickname || me.sub)); }
  var pub = false;
  if (attCfg_().photoLinkPublic !== false) {
    try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); pub = true; }
    catch (e) { attError_('photoShare', me, 'share_blocked', e.message); }   // e.g. Workspace policy blocks public links: post goes out without the picture
  }
  return { id: f.getId(), pub: pub };
}
// ---------------- EOD hours / SD correction by a lead (0.7.3) ----------------
function attEodHrs_(e) { return e.fixed_hours !== '' && e.fixed_hours != null ? Number(e.fixed_hours) : Number(e.filmed_hours); }
function attEodSd_(e) { return e.fixed_sd !== '' && e.fixed_sd != null ? Number(e.fixed_sd) : Number(e.sd_cards); }
/** EODs of one DC-day. body: { employeeId, date } -> { eods: [{ eod_id, venue_name, kit, submit_time, filmed_hours, sd_cards, original_hours, original_sd, fixed }] } */
function attDayEods_(b) {
  caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  var emp = CORE.clean(b.employeeId, 30), date = String(b.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError('bad_request', 'date');
  var ses = {}; attTbl_('Sessions').filter(function (s) { return s.employee_id === emp; }).forEach(function (s) { ses[s.session_id] = s; });
  var eods = attTbl_('EODs').filter(function (e) { return e.employee_id === emp && wd_(e.work_date) === date; }).map(function (e) {
    var s = ses[e.session_id] || {};
    var cams = s.kit === ATT_NO_KIT ? attTbl_('Camera hours').filter(function (c) { return c.eod_id === e.eod_id; })
      .map(function (c) { return { kit: c.kit, filmed_hours: Number(c.filmed_hours), sd_cards: Number(c.sd_cards) }; }) : null;   // supervisor: team cameras
    return { eod_id: e.eod_id, venue_name: s.venue_name || '', kit: s.kit || '', submit_time: e.submit_time, filmed_hours: attEodHrs_(e), sd_cards: attEodSd_(e),
      original_hours: Number(e.filmed_hours), original_sd: Number(e.sd_cards), fixed: e.fixed_hours !== '' && e.fixed_hours != null, mode: e.mode, cams: cams };
  });
  return { ok: true, eods: eods };
}
/** Correct filmed hours / SD on one EOD. Any lead; reason required; audited; the DC's own numbers are kept. body: { submissionId, eodId, filmedHours, sdCards, reason } */
function attFixEod_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  if (Array.isArray(b.cams)) return attFixTeamCams_(me, b);
  var cfg = attCfg_(), hrs = numOrNull_(b.filmedHours), sd = numOrNull_(b.sdCards), reason = CORE.cleanText(b.reason, 300), errs = [];
  if (hrs == null || hrs < 0 || hrs > cfg.maxFilmedHours) errs.push({ field: 'filmedHours', code: 'range' });
  if (sd == null || sd < 0 || sd > cfg.maxSdCards || Math.floor(sd) !== sd) errs.push({ field: 'sdCards', code: 'range' });
  if (reason.length < 3) errs.push({ field: 'reason', code: 'required' });
  if (errs.length) throw new AppError('invalid', 'กรุณาตรวจชั่วโมง / SD / เหตุผล', { errors: errs });
  hrs = Math.round(hrs * 100) / 100;
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var E = attTbl_('EODs'), e = E.find('eod_id', String(b.eodId || '').slice(0, 60));
    if (!e) throw new AppError('not_found', 'ไม่พบ EOD');
    var before = { filmed_hours: attEodHrs_(e), sd_cards: attEodSd_(e) }, now = CORE.nowIso();
    E.update(e, { fixed_hours: hrs, fixed_sd: sd, fixed_by: me.nickname || me.display_name || me.sub, fixed_at: now, fixed_reason: reason });
    // the filmed-hours feed follows the correction (the DC's own camera row; a supervisor's team cameras are not touched)
    var C = attTbl_('Camera hours'), s = attTbl_('Sessions').find('session_id', e.session_id) || {};
    C.filter(function (c) { return c.eod_id === e.eod_id && c.employee_id === e.employee_id && (c.kit === s.kit || !s.kit); }).slice(0, 1).forEach(function (c) { C.update(c, { filmed_hours: hrs, sd_cards: sd }); });
    attAudit_(me.sub, 'eod.fix', 'eod', e.eod_id, before, { filmed_hours: hrs, sd_cards: sd }, reason);
    attDirty_();
    var out = { ok: true, eod: { eod_id: e.eod_id, filmed_hours: hrs, sd_cards: sd, original_hours: Number(e.filmed_hours), original_sd: Number(e.sd_cards), fixed: true } };
    idemPut_(b.submissionId, me.sub, 'attFixEod', out);
    return out;
  });
}

/** Supervisor EOD: keep / change / remove each team camera (0.7.4). body.cams: [{ kit, keep, filmedHours, sdCards }] — a camera left out or keep:false is removed. */
function attFixTeamCams_(me, b) {
  var cfg = attCfg_(), reason = CORE.cleanText(b.reason, 300), errs = [], want = {};
  if (reason.length < 3) errs.push({ field: 'reason', code: 'required' });
  b.cams.slice(0, 40).forEach(function (c) {
    if (!c || c.keep === false) return;
    var h = numOrNull_(c.filmedHours), n = numOrNull_(c.sdCards), k = String(c.kit || '');
    if (h == null || h < 0 || h > cfg.maxFilmedHours || n == null || n < 0 || n > cfg.maxSdCards || Math.floor(n) !== n) errs.push({ field: 'cam_' + k, code: 'range' });
    else want[k] = { h: Math.round(h * 100) / 100, n: n };
  });
  if (!Object.keys(want).length) errs.push({ field: 'cams', code: 'none_kept' });
  if (errs.length) throw new AppError('invalid', 'กรุณาตรวจชั่วโมง / SD / เหตุผล (ต้องเหลืออย่างน้อย 1 กล้อง)', { errors: errs });
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var E = attTbl_('EODs'), e = E.find('eod_id', String(b.eodId || '').slice(0, 60));
    if (!e) throw new AppError('not_found', 'ไม่พบ EOD');
    var s = attTbl_('Sessions').find('session_id', e.session_id) || {};
    if (s.kit !== ATT_NO_KIT) throw new AppError('invalid', 'EOD นี้ไม่ใช่กล้องของทีม');
    var C = attTbl_('Camera hours'), rows = C.filter(function (c) { return c.eod_id === e.eod_id; });
    var before = rows.map(function (c) { return { kit: c.kit, filmed_hours: Number(c.filmed_hours), sd_cards: Number(c.sd_cards) }; });
    var drop = rows.filter(function (c) { return !want[c.kit]; });
    rows.forEach(function (c) { var w = want[c.kit]; if (w && (Number(c.filmed_hours) !== w.h || Number(c.sd_cards) !== w.n)) C.update(c, { filmed_hours: w.h, sd_cards: w.n }); });
    if (drop.length) C.removeRows(drop);
    var total = 0, sds = 0; Object.keys(want).forEach(function (k) { if (rows.some(function (c) { return c.kit === k; })) { total += want[k].h; sds += want[k].n; } });
    E.update(e, { fixed_hours: Math.round(total * 100) / 100, fixed_sd: sds, fixed_by: me.nickname || me.display_name || me.sub, fixed_at: CORE.nowIso(), fixed_reason: reason });
    var after = rows.filter(function (c) { return want[c.kit]; }).map(function (c) { return { kit: c.kit, filmed_hours: want[c.kit].h, sd_cards: want[c.kit].n }; });
    attAudit_(me.sub, 'eod.fix_cams', 'eod', e.eod_id, { cams: before }, { cams: after, removed: drop.map(function (c) { return c.kit; }) }, reason);
    attDirty_();
    var out = { ok: true, eod: { eod_id: e.eod_id, cams: after, removed: drop.map(function (c) { return c.kit; }) } };
    idemPut_(b.submissionId, me.sub, 'attFixEod', out);
    return out;
  });
}

/** Photo pre-upload (0.7.1): the app sends the stamped photo while the person looks at the confirm screen, so the
 *  check-in itself only saves the record. body: { uploadId, photo } -> { photoId }. The id is remembered (6 h) for this
 *  LINE account only; attCheckIn accepts it instead of the photo, or answers photo_missing so the app resends the photo. */
function attPhoto_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!attOn_()) throw new AppError('setup', 'Attendance is not set up');
  if (!myDc_(me)) throw new AppError('not_linked', 'บัญชีนี้ยังไม่ได้เชื่อมกับรายชื่อ DC กรุณาแจ้งหัวหน้า');
  var up = checkUuid_(b.uploadId, 'uploadId');
  var ph = savePhoto_(up, b.photo, me, false);
  CacheService.getScriptCache().put('attph_' + ph.id, JSON.stringify({ sub: me.sub, pub: ph.pub }), 21600);
  return { ok: true, photoId: ph.id };
}
/** A pre-uploaded photo of this caller, renamed practice_ when the check-in is practice. null = not usable (app resends). */
function attPhotoUse_(photoId, me, practice) {
  var hit = CacheService.getScriptCache().get('attph_' + String(photoId || '').slice(0, 100));
  if (!hit) return null;
  var o = JSON.parse(hit); if (o.sub !== me.sub) return null;
  if (practice) { try { var f = DriveApp.getFileById(photoId); if (!/^practice_/.test(f.getName())) f.setName('practice_' + f.getName()); } catch (e) { return null; } }
  return { id: photoId, pub: !!o.pub };
}
function checkUuid_(v, what) { if (!/^[0-9a-f-]{36}$/i.test(String(v || ''))) throw new AppError('bad_request', what + ' must be a UUID'); return String(v).toLowerCase(); }

/**
 * Check-in. body: { submissionId, sessionId, venueUuid, photoTime, sentTime, lat, lng, acc, kit, photo, replaceSessionId?, clientVersion }
 * -> { session }
 */
function attCheckIn_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!attOn_()) throw new AppError('setup', 'Attendance is not set up');
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var sessionId = checkUuid_(b.sessionId, 'sessionId');
  var serverMs = Date.now(), cfg = attCfg_();
  var d = myDc_(me);
  if (!d) throw new AppError('not_linked', 'บัญชีนี้ยังไม่ได้เชื่อมกับรายชื่อ DC กรุณาแจ้งหัวหน้า');
  if (!attIsInternal_(d) && String(d.consent_signed) !== 'TRUE') throw new AppError('no_consent', 'ยังไม่ได้บันทึกใบยินยอม กรุณาแจ้งหัวหน้า');
  var rc = attRecovered_(d.employee_id, sessionId);
  if (rc) { var rco = { ok: true, session: sessOut_(rc.s, rc.e), recovered: true }; idemPut_(b.submissionId, me.sub, 'attCheckIn', rco); return rco; }
  var photoMs = ATT.parseTime(b.photoTime), sentMs = ATT.parseTime(b.sentTime);
  if (!isFinite(photoMs)) throw new AppError('invalid', 'Missing photo time');
  if (photoMs > serverMs + 864e5 || photoMs < serverMs - 3 * 864e5) throw new AppError('invalid', 'Photo time is not today. Check the phone clock.');
  var venues = attVenues_(), v = venues.filter(function (x) { return x.uuid === String(b.venueUuid || ''); })[0];
  if (!v) throw new AppError('invalid', 'Venue not found');
  var kit = CORE.clean(b.kit, 10).toUpperCase();
  if (!kit && (attIsSup_(d) || attIsInternal_(d))) kit = ATT_NO_KIT;
  if (!attKitOk_(cfg, d, kit)) throw new AppError('invalid', 'Unknown kit');
  var g = checkGps_(b), hasVG = v.lat != null && v.lng != null && isFinite(v.lat) && isFinite(v.lng);
  var dist = g.lat != null && hasVG ? Math.round(CORE.haversineM({ lat: g.lat, lng: g.lng }, { lat: v.lat, lng: v.lng })) : null;
  var f = ATT.flags(cfg, { photoMs: photoMs, sentMs: sentMs, serverMs: serverMs, acc: g.acc, dist: dist, hasVenueGps: hasVG, radiusM: v.radiusM });
  // Classify by phone date unless the phone clock is off, then by server date.
  var dayMs = f.flags.indexOf('clock_skew') >= 0 ? serverMs : photoMs, workDate = ATT.bkkDate(dayMs);
  var mode = ATT.isPractice(cfg, workDate, v.id) || v.practice ? ATT_MODES.PRACTICE : ATT_MODES.OFFICIAL;
  if (!v.start) f.flags.push('no_start_time');
  var photo = b.photoId ? attPhotoUse_(b.photoId, me, mode === ATT_MODES.PRACTICE) : null;
  if (b.photoId && !photo && !b.photo) throw new AppError('photo_missing', 'Photo not found, sending it again');
  if (!photo) photo = savePhoto_(b.submissionId, b.photo, me, mode === ATT_MODES.PRACTICE);   // outside the lock; retry-safe (named by submissionId)
  var photoId = photo.id;
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var S = attTbl_('Sessions');
    if (S.find('session_id', sessionId)) throw new AppError('bad_request', 'sessionId in use');
    var open = S.filter(function (s) { return s.employee_id === d.employee_id && s.status === 'open'; });
    var replaces = null;
    if (b.replaceSessionId) {
      replaces = open.filter(function (s) { return s.session_id === String(b.replaceSessionId).toLowerCase(); })[0];
      if (!replaces) throw new AppError('invalid', 'Only the current open check-in can be replaced');
    } else if (open.length) {
      throw new AppError('open_session', 'ยังมีงานที่ยังไม่ได้ส่ง EOD กรุณาส่ง EOD ก่อนเช็คอินสถานที่ถัดไป', { session: sessOut_(open[0], null) });
    }
    var sameDay = S.filter(function (s) { return s.employee_id === d.employee_id && wd_(s.work_date) === workDate && s.mode === mode && s.status !== 'replaced'; });
    var seq = replaces ? Number(replaces.seq) || 1 : sameDay.length + 1;
    var kitShared = kit !== ATT_NO_KIT && S.filter(function (s) { return s.status === 'open' && s.kit === kit && s.employee_id !== d.employee_id && s.mode === mode; }).length > 0;
    if (kitShared) f.flags.push('kit_shared');
    if (replaces) f.flags.push('replacement');
    var policy = { gpsRadiusM: v.radiusM || cfg.gpsRadiusM, gpsPoorAccM: cfg.gpsPoorAccM, clockSkewMin: cfg.clockSkewMin, offlineFlagMin: cfg.offlineFlagMin,
      lateAllowMin: cfg.lateAllowMin, lateFlagMin: cfg.lateFlagMin, breakAfterH: cfg.breakAfterH, breakH: cfg.breakH, normalH: cfg.normalH, restDays: cfg.restDays };
    var rec = {
      session_id: sessionId, submission_id: b.submissionId, employee_id: d.employee_id, line_user_id: me.sub, work_date: workDate, mode: mode, seq: seq,
      venue_uuid: v.uuid, venue_id: v.id, venue_name: v.name, venue_lat: hasVG ? v.lat : '', venue_lng: hasVG ? v.lng : '',
      photo_time: CORE.nowIso(new Date(photoMs)), sent_time: isFinite(sentMs) ? CORE.nowIso(new Date(sentMs)) : '', server_time: CORE.nowIso(new Date(serverMs)),
      clock_skew_s: f.skewS == null ? '' : f.skewS, offline_delay_s: f.delayS == null ? '' : f.delayS,
      original_photo_time: replaces ? (replaces.original_photo_time || replaces.photo_time) : CORE.nowIso(new Date(photoMs)),
      lat: g.lat == null ? '' : g.lat, lng: g.lng == null ? '' : g.lng, gps_acc_m: g.acc == null ? '' : g.acc, distance_m: dist == null ? '' : dist,
      kit: kit, photo_id: photoId, venue_start: v.start || '', policy_json: JSON.stringify(policy), flags: f.flags.join(','), status: 'open',
      replaces_session_id: replaces ? replaces.session_id : '', replaced_by: '', eod_id: '', entered_by: '', entry_reason: '', created_at: CORE.nowIso(),
      venue_end: v.end || '', venue_ot_end: v.otEnd || '', posted: attPosted_(d, b)
    };
    S.insert(rec);
    if (replaces) {
      S.update(replaces, { status: 'replaced', replaced_by: sessionId });
      attAudit_(me.sub, 'session.replace', 'session', replaces.session_id, { venue: replaces.venue_name, photo_time: replaces.photo_time, kit: replaces.kit }, { session_id: sessionId, venue: v.name, kit: kit }, 'DC replaced own open check-in');
    }
    var out = { ok: true, session: sessOut_(rec, null) };
    if (photo.pub) out.session.photo_url = 'https://lh3.googleusercontent.com/d/' + photoId;
    idemPut_(b.submissionId, me.sub, 'attCheckIn', out);
    return out;
  });
}

/**
 * EOD (one per venue session). body: { submissionId, sessionId, submitTime, sentTime, lat, lng, acc, filmedHours, tasks[], tasksOther, sdCards, kitCondition, kitNote, issues }
 */
function attEod_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!attOn_()) throw new AppError('setup', 'Attendance is not set up');
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var cfg = attCfg_(), serverMs = Date.now(), d = myDc_(me);
  if (!d) throw new AppError('not_linked', 'บัญชีนี้ยังไม่ได้เชื่อมกับรายชื่อ DC กรุณาแจ้งหัวหน้า');
  var rc = attRecovered_(d.employee_id, b.sessionId);
  if (rc) { var rco = { ok: true, session: sessOut_(rc.s, rc.e), recovered: true }; idemPut_(b.submissionId, me.sub, 'attEod', rco); return rco; }
  var v = eodValues_(b, cfg);
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var S = attTbl_('Sessions'), s = S.find('session_id', String(b.sessionId || '').toLowerCase());
    if (!s || s.employee_id !== d.employee_id) throw new AppError('not_found', 'Check-in not found (it may still be sending)');
    if (s.status !== 'open') {
      // 0.9.14: a lead already entered this EOD from the DC's group post (29 Dec outage). The phone's late copy is accepted
      // quietly so the DC sees nothing; the entered EOD stays.
      var ex = s.eod_id ? attTbl_('EODs').find('eod_id', s.eod_id) : null;
      if (ex && /^recover:/.test(String(ex.entered_by || ''))) { var ok = { ok: true, session: sessOut_(s, ex), recovered: true }; idemPut_(b.submissionId, me.sub, 'attEod', ok); return ok; }
      throw new AppError('invalid', 'EOD already sent for this venue');
    }
    var out = writeEod_(s, v, b, cfg, serverMs, me.sub, '', '');
    idemPut_(b.submissionId, me.sub, 'attEod', out);
    return out;
  });
}
function eodValues_(b, cfg) {
  if (Array.isArray(b.cameras)) return eodCamValues_(b, cfg);
  var hrs = numOrNull_(b.filmedHours), sd = numOrNull_(b.sdCards);
  var errs = [];
  if (hrs == null || hrs < 0 || hrs > cfg.maxFilmedHours) errs.push({ field: 'filmedHours', code: 'range' });
  if (sd == null || sd < 0 || sd > cfg.maxSdCards || Math.floor(sd) !== sd) errs.push({ field: 'sdCards', code: 'range' });
  var cond = String(b.kitCondition || '');
  if (['ok', 'damaged'].indexOf(cond) < 0) errs.push({ field: 'kitCondition', code: 'required' });
  var note = CORE.cleanText(b.kitNote, 500);
  if (cond === 'damaged' && !note) errs.push({ field: 'kitNote', code: 'required' });
  if (errs.length) throw new AppError('invalid', 'Please check the EOD form', { errors: errs });
  var cy = Array.isArray(b.cycles) && b.cycles.length ? TK.clean(b.cycles, tkList_()) : { rows: [], errs: [] };   // 0.9.7 task + cycle time (older phones send none)
  if (cy.errs.length) throw new AppError('invalid', 'Please check the tasks in the EOD form', { errors: cy.errs });
  var tasks = cy.rows.length ? cy.rows.filter(function (c) { return c.task; }).map(function (c) { return c.task; }) : (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 30).map(function (x) { return CORE.clean(x, 80); }).filter(Boolean);
  var other = cy.rows.length ? cy.rows.filter(function (c) { return c.typed; }).map(function (c) { return c.typed; }).join(' · ') : CORE.cleanText(b.tasksOther, 500);
  return { hrs: Math.round(hrs * 100) / 100, sd: sd, cond: cond, note: note, tasks: tasks, other: other, cycles: cy.rows, issues: CORE.cleanText(b.issues, 1000) };
}
/** Room (location) of a team camera: the one picked in the EOD, else the camera's usual room. null = the venue has no rooms, use the check-in venue. */
function attCamRoom_(cfg, venueId, kit, picked) {
  var rooms = Array.isArray(cfg.supRooms) ? cfg.supRooms : [], by = function (id) { return rooms.filter(function (r) { return r.id === id; })[0]; };
  if (!by(String(venueId || ''))) return null;
  return by(String(picked || '')) || rooms.filter(function (r) { return (r.kits || []).indexOf(kit) >= 0; })[0] || rooms[0];
}
/** Supervisor EOD: one entry per team camera used today. Totals go to the EODs row, each camera to Camera hours. */
function eodCamValues_(b, cfg) {
  var kits = cfg.supKits || [], seen = {}, errs = [], cams = [], tl = b.cameras.some(function (c) { return c && Array.isArray(c.cycles) && c.cycles.length; }) ? tkList_() : [];
  b.cameras.slice(0, 40).forEach(function (c, i) {
    var kit = CORE.clean(c && c.kit, 10).toUpperCase(), hrs = numOrNull_(c && c.filmedHours), sd = numOrNull_(c && c.sdCards), cond = String((c && c.kitCondition) || 'ok'), note = CORE.cleanText(c && c.kitNote, 300);
    if (kits.indexOf(kit) < 0 || seen[kit]) { errs.push({ field: 'cameras', index: i, code: 'kit' }); return; }
    seen[kit] = 1;
    if (hrs == null || hrs < 0 || hrs > cfg.maxFilmedHours) errs.push({ field: 'cameras', index: i, code: 'hours' });
    if (sd == null || sd < 0 || sd > cfg.maxSdCards || Math.floor(sd) !== sd) errs.push({ field: 'cameras', index: i, code: 'sd' });
    if (['ok', 'damaged'].indexOf(cond) < 0 || (cond === 'damaged' && !note)) errs.push({ field: 'cameras', index: i, code: 'condition' });
    var room = CORE.clean(c && c.room, 20);
    if (room && !(cfg.supRooms || []).some(function (r) { return r.id === room; })) errs.push({ field: 'cameras', index: i, code: 'room' });
    var cy = TK.clean(c && c.cycles, tl); cy.errs.forEach(function (e) { errs.push({ field: 'cameras', index: i, code: 'cycles' }); });
    cams.push({ kit: kit, room: room, hrs: Math.round((hrs || 0) * 100) / 100, sd: sd || 0, cond: cond, note: note, cycles: cy.rows });
  });
  if (!cams.length && !errs.length) errs.push({ field: 'cameras', code: 'required' });
  if (errs.length) throw new AppError('invalid', 'Please check the cameras in the EOD form', { errors: errs });
  var bad = cams.filter(function (c) { return c.cond === 'damaged'; });
  var all = [].concat.apply([], cams.map(function (c) { return c.cycles; }));
  var tasks = all.filter(function (c) { return c.task; }).map(function (c) { return c.task; }).filter(function (t, i, a) { return a.indexOf(t) === i; });
  if (!all.length) tasks = (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 30).map(function (x) { return CORE.clean(x, 80); }).filter(Boolean);
  return { cams: cams, hrs: Math.round(cams.reduce(function (a, c) { return a + c.hrs; }, 0) * 100) / 100, sd: cams.reduce(function (a, c) { return a + c.sd; }, 0),
    cond: bad.length ? 'damaged' : 'ok', note: bad.map(function (c) { return c.kit + ': ' + c.note; }).join(' · '), tasks: tasks, other: all.length ? all.filter(function (c) { return c.typed; }).map(function (c) { return c.typed; }).join(' · ') : CORE.cleanText(b.tasksOther, 500), issues: CORE.cleanText(b.issues, 1000) };
}
/** 0.9.16: a whole day a lead re-entered from the DC's group post (check-in never reached the server, 29 Dec outage).
 * Its session_id is the post's 8-char Ref + '-recover'. The phone's late check-in / EOD for that Ref is accepted quietly. */
function attRecovered_(empId, sessionId) {
  var p = String(sessionId || '').toLowerCase().slice(0, 8);
  if (!/^[0-9a-f]{8}$/.test(p)) return null;
  var s = attTbl_('Sessions').find('session_id', p + '-recover');
  if (!s || s.employee_id !== empId || !/^recover:/.test(String(s.entered_by || ''))) return null;
  return { s: s, e: s.eod_id ? attTbl_('EODs').find('eod_id', s.eod_id) : null };
}
function writeEod_(s, v, b, cfg, serverMs, actor, enteredBy, reason) {
  var owner = attTbl_('DCs').find('employee_id', s.employee_id) || {};
  if (s.kit === ATT_NO_KIT && !v.cams && !enteredBy && !(attIsInternal_(owner) && !attIsSup_(owner))) throw new AppError('invalid', 'Please report the team cameras', { errors: [{ field: 'cameras', code: 'required' }] });
  if (s.kit === ATT_NO_KIT && !v.cams && attIsInternal_(owner) && !attIsSup_(owner)) v = Object.assign({}, v, { hrs: 0, sd: 0, cond: 'ok', note: '' });   // internal, no camera: nothing filmed
  if (s.kit !== ATT_NO_KIT && v.cams) throw new AppError('invalid', 'Camera list is for supervisors only');
  var submitMs = ATT.parseTime(b.submitTime), sentMs = ATT.parseTime(b.sentTime);
  if (!isFinite(submitMs)) throw new AppError('invalid', 'Missing submit time');
  if (submitMs < ATT.parseTime(s.photo_time) - 60000) throw new AppError('invalid', 'EOD time is before the check-in');
  var g = checkGps_(b), hasVG = s.venue_lat !== '' && s.venue_lng !== '';
  var dist = g.lat != null && hasVG ? Math.round(CORE.haversineM({ lat: g.lat, lng: g.lng }, { lat: Number(s.venue_lat), lng: Number(s.venue_lng) })) : null;
  var pol = {}; try { pol = JSON.parse(s.policy_json || '{}'); } catch (e) { }
  var f = enteredBy ? { flags: ['manual'], skewS: null, delayS: null } : ATT.flags(cfg, { photoMs: submitMs, sentMs: sentMs, serverMs: serverMs, acc: g.acc, dist: dist, hasVenueGps: hasVG, radiusM: pol.gpsRadiusM });
  var spanH = (submitMs - ATT.parseTime(s.photo_time)) / 3600e3, leeway = (cfg.filmedLeewayMin == null ? 15 : cfg.filmedLeewayMin) / 60;
  if (!v.cams && s.kit !== ATT_NO_KIT && isFinite(spanH) && v.hrs > spanH + leeway) f.flags.push('filmed_over_span');   // team cameras (supervisor) can run longer than his own visit   // still saved; leads review it
  var eodId = CORE.uuid();
  var rec = { eod_id: eodId, submission_id: b.submissionId || '', session_id: s.session_id, employee_id: s.employee_id, work_date: wd_(s.work_date), mode: s.mode,
    submit_time: CORE.nowIso(new Date(submitMs)), sent_time: isFinite(sentMs) ? CORE.nowIso(new Date(sentMs)) : '', server_time: CORE.nowIso(new Date(serverMs)),
    clock_skew_s: f.skewS == null ? '' : f.skewS, offline_delay_s: f.delayS == null ? '' : f.delayS,
    lat: g.lat == null ? '' : g.lat, lng: g.lng == null ? '' : g.lng, gps_acc_m: g.acc == null ? '' : g.acc, distance_m: dist == null ? '' : dist,
    filmed_hours: v.hrs, tasks_json: JSON.stringify(v.tasks), tasks_other: v.other, sd_cards: v.sd, kit_condition: v.cond, kit_note: v.note, issues: v.issues,
    flags: f.flags.join(','), entered_by: enteredBy, entry_reason: reason, created_at: CORE.nowIso(), posted: enteredBy ? '' : attPosted_(attTbl_('DCs').find('employee_id', s.employee_id), b) };
  attTbl_('EODs').insert(rec);
  attTbl_('Sessions').update(s, { status: 'closed', eod_id: eodId });
  try { attCamRows_(s, rec, v, cfg); } catch (e) { attError_('cameraHours', { sub: actor, employee_id: s.employee_id }, e.code || 'server', e.message); }
  try { tkRows_(s, rec, v, cfg); } catch (e) { attError_('taskCycles', { sub: actor, employee_id: s.employee_id }, e.code || 'server', e.message); }
  return { ok: true, session: sessOut_(s, rec) };
}

function attCamRows_(s, rec, v, cfg) {
  var d = attTbl_('DCs').find('employee_id', s.employee_id) || {}, sup = attIsSup_(d) || !!v.cams;
  var cams = v.cams || (s.kit && s.kit !== ATT_NO_KIT ? [{ kit: s.kit, hrs: v.hrs, sd: v.sd, cond: v.cond, note: v.note }] : []);
  var T = attTbl_('Camera hours');
  cams.forEach(function (c) {
    var room = v.cams ? attCamRoom_(cfg, s.venue_id, c.kit, c.room) : null;
    T.insert({ eod_id: rec.eod_id, session_id: s.session_id, work_date: rec.work_date, mode: rec.mode, org: sup ? (cfg.supOrg || '') : (cfg.dcOrg || ''), employee_id: s.employee_id,
      reporter: d.nickname || d.name_th || s.employee_id, venue_id: room ? room.id : s.venue_id || '', venue_name: room ? room.name : s.venue_name || '', kit: c.kit, filmed_hours: c.hrs, sd_cards: c.sd,
      kit_condition: c.cond, kit_note: c.note || '', entered_by: rec.entered_by || '', created_at: rec.created_at });
  });
}

// ---------------- internal team code (0.7.2) ----------------
// One shared code, set by an admin in the app. Only its salted SHA-256 is kept (Script Properties), never the code.
function attCodeHash_(code, salt) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + code, Utilities.Charset.UTF_8)
    .map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
}
function attCodeSet_() { return !!PropertiesService.getScriptProperties().getProperty('INT_CODE_HASH'); }
/** Admin: set or change the code. body: { submissionId, code } */
function attSetInternalCode_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.ADMIN });
  checkSubmissionId_(b.submissionId);
  var code = String(b.code || '').trim();
  if (code.length < 4 || code.length > 32) throw new AppError('invalid', 'รหัสต้องยาว 4–32 ตัว', { errors: [{ field: 'code', code: 'length' }] });
  var P = PropertiesService.getScriptProperties(), salt = Utilities.getUuid();
  P.setProperties({ INT_CODE_SALT: salt, INT_CODE_HASH: attCodeHash_(code, salt) });
  attAudit_(me.sub, 'internal.code_set', 'setting', 'INT_CODE', null, { changed: true }, '');   // the code itself is never logged
  return { ok: true, set: true };
}
/** Wrong codes: 5 per hour per LINE account. */
function attCodeCheck_(me, code) {
  var P = PropertiesService.getScriptProperties(), hash = P.getProperty('INT_CODE_HASH');
  if (!hash) throw new AppError('setup', 'ยังไม่ได้ตั้งรหัสทีมงาน กรุณาแจ้งแอดมิน');
  var c = CacheService.getScriptCache(), k = 'intfail_' + me.sub, fails = Number(c.get(k) || 0);
  if (fails >= 5) throw new AppError('rate_limited', 'ใส่รหัสผิดเกิน 5 ครั้ง กรุณารอ 1 ชั่วโมงแล้วลองใหม่');
  if (attCodeHash_(String(code || '').trim(), P.getProperty('INT_CODE_SALT') || '') !== hash) {
    c.put(k, String(fails + 1), 3600);
    attError_('joinInternal', me, 'bad_code', 'wrong team code (' + (fails + 1) + '/5)');
    throw new AppError('invalid', 'รหัสทีมงานไม่ถูกต้อง', { errors: [{ field: 'code', code: 'wrong' }] });
  }
  c.remove(k);
}

/** Self-enrol as internal staff with the team code (no lead action). Already enrolled → no code needed. body: { submissionId, code } -> { dc } */
function attJoinInternal_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!attOn_()) throw new AppError('setup', 'Attendance is not set up');
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  if (!attTbl_('DCs').find('line_user_id', me.sub)) attCodeCheck_(me, b.code);   // outside the lock
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var D = attTbl_('DCs'), d = D.find('line_user_id', me.sub);
    if (!d) {
      var base = 'INT-' + String(me.sub).slice(-6).toUpperCase(), id = base, n = 2;
      while (D.find('employee_id', id)) id = base + '-' + n++;
      var nm = CORE.clean(me.nickname || me.display_name || '', 30), now = CORE.nowIso();
      d = D.insert({ employee_id: id, project_id: 'INT', name_th: CORE.clean(me.display_name || nm, 80), name_en: '', nickname: nm, hr_status: '', official_start: '', last_day: '',
        line_user_id: me.sub, kit: '', consent_signed: '', consent_by: '', consent_at: '', linked_by: me.sub, linked_at: now, synced_at: '', type: 'Internal' });
      attAudit_(me.sub, 'internal.join', 'dc', id, null, dcOut_(d), 'self-enrolled');
      CacheService.getScriptCache().remove('attdc_' + me.sub);
    }
    var out = { ok: true, dc: dcOut_(d) };
    idemPut_(b.submissionId, me.sub, 'attJoinInternal', out);
    return out;
  });
}

function attHistory_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var d = myDc_(me);
  return { sessions: d ? mySessions_(d.employee_id, 60) : [] };
}

/** Client-side failures that never reached a save (camera, GPS, upload). Best effort. */
function attLogError_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var d = attOn_() ? myDc_(me) : null;
  attError_('client:' + CORE.clean(b.where, 40), { sub: me.sub, employee_id: d && d.employee_id }, CORE.clean(b.code, 40), CORE.clean(b.message, 300), CORE.clean(b.clientVersion, 20));
  return {};
}

// ---------------- leads ----------------
/** { dcs, unlinked users, today board } */
function attLeadData_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  // 0.9.1: the employee-sheet sync (the slow part, opens the HR sheet) runs in syncJob (every 15 min), not while a lead waits. "Resync" still forces it.
  if (b.resync) { try { attSyncDcs_(true); } catch (e) { attError_('syncDcs', me, e.code || 'server', e.message); throw e; } }
  try { attFillSchedule_(); } catch (e) { attError_('fillSchedule', me, e.code || 'server', e.message); }
  var dcs = attTbl_('DCs').all();   // TEST rows (project_id TEST) are listed too, for trying the app with a spare LINE account
  var linked = {}; dcs.forEach(function (d) { if (d.line_user_id && !attIsInternal_(d)) linked[d.line_user_id] = d.employee_id; });   // self-enrolled internal accounts stay linkable to a DC row
  // Link candidates: people waiting for access, or plain staff (no approver roles) on Grape or all projects, not linked yet.
  var allUsers = new Tbl('ADMIN', 'Users').all();
  var users = allUsers.filter(function (u) {
    if (linked[u.line_user_id]) return false;
    var st = String(u.status).toLowerCase(), roles = String(u.roles || '').toLowerCase().split(/\s*,\s*/).filter(Boolean), pr = String(u.projects || '').toLowerCase().split(/\s*,\s*/);
    return st === 'requested' || (st === 'active' && roles.every(function (r) { return r === 'staff'; }) && (pr.indexOf('grape') >= 0 || pr.indexOf('all') >= 0));   // 'all' = default when approved in the user list
  })
    .map(function (u) { return { line_user_id: u.line_user_id, nickname: u.nickname, display_name: u.display_name, status: String(u.status).toLowerCase(), requested_at: u.requested_at }; })
    .sort(function (a, b) { return String(b.requested_at).localeCompare(String(a.requested_at)); });
  var today = ATT.bkkDate(Date.now()), byEmp = {};
  var eods = {}; attTbl_('EODs').all().forEach(function (e) { if (wd_(e.work_date) === today) eods[e.session_id] = e; });
  attTbl_('Sessions').filter(function (s) { return wd_(s.work_date) === today && s.status !== 'replaced'; }).forEach(function (s) { (byEmp[s.employee_id] = byEmp[s.employee_id] || []).push(sessOut_(s, eods[s.session_id])); });
  var names = {}; allUsers.forEach(function (u) { names[u.line_user_id] = u.display_name || u.nickname || ''; });
  var out = dcs.map(function (d) { var o = dcOut_(d); o.nickname = d.nickname || ''; o.line_name = d.line_user_id ? (names[d.line_user_id] || '') : ''; return o; });
  return { dcs: out, users: users, today: today, board: byEmp, venues: attVenues_(), kits: attCfg_().kits, admin: hasRole_(me, ROLES.ADMIN), intCodeSet: attCodeSet_(), approver: isApprover_(me), taskList: tkList_() };
}

/** body: { submissionId, employeeId, lineUserId?, kit?, consent?, unlink? } — link a LINE account to a DC (activates it), set kit / consent. */
function attLinkDc_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var cfg = attCfg_();
  return withLock_(function () {
    var D = attTbl_('DCs'), d = D.find('employee_id', CORE.clean(b.employeeId, 30));
    if (!d) throw new AppError('not_found', 'DC not found');
    var before = dcOut_(d), patch = {}, now = CORE.nowIso();
    if (b.kit !== undefined) {
      var kit = CORE.clean(b.kit, 10).toUpperCase();
      if (kit && !attKitOk_(cfg, d, kit)) throw new AppError('invalid', 'Unknown kit');
      patch.kit = kit;
    }
    if (b.consent !== undefined) { patch.consent_signed = b.consent === true ? 'TRUE' : 'FALSE'; patch.consent_by = me.sub; patch.consent_at = now; }
    if (b.unlink === true) { patch.line_user_id = ''; patch.linked_by = me.sub; patch.linked_at = now; }
    else if (b.lineUserId) {
      var sub = CORE.clean(b.lineUserId, 64);
      var consentNow = String(patch.consent_signed !== undefined ? patch.consent_signed : d.consent_signed) === 'TRUE';
      if (!consentNow) throw new AppError('no_consent', 'ติ๊กใบยินยอมก่อนเชื่อมบัญชี');
      var other = D.find('line_user_id', sub);
      if (other && other.employee_id !== d.employee_id) {
        if (!attIsInternal_(other) || attIsInternal_(d)) throw new AppError('invalid', 'This LINE account is already linked to ' + dcName_(other));
        if (attTbl_('Sessions').filter(function (s) { return s.employee_id === other.employee_id && s.status === 'open'; }).length) throw new AppError('open_session', dcName_(other) + ' has an open internal check-in. Close it first.');
        D.update(other, { line_user_id: '', linked_by: me.sub, linked_at: now });   // internal history stays on the internal row
        attAudit_(me.sub, 'internal.unlink_for_dc', 'dc', other.employee_id, { line_user_id: sub }, { line_user_id: '' }, 'LINE account linked to DC ' + d.employee_id);
      }
      var U = new Tbl('ADMIN', 'Users'), u = U.find('line_user_id', sub);
      if (!u) throw new AppError('not_found', 'LINE account not found');
      if (String(u.status).toLowerCase() === 'disabled') throw new AppError('forbidden', 'This account is disabled');
      patch.line_user_id = sub; patch.linked_by = me.sub; patch.linked_at = now;
      var projs = String(u.projects || '').toLowerCase().split(/\s*,\s*/).filter(Boolean);
      if (projs.indexOf('grape') < 0 && projs.indexOf('all') < 0) projs.push('grape');
      if (String(u.status).toLowerCase() !== 'active' || projs.join(',') !== String(u.projects || '').toLowerCase()) {
        var ub = { status: u.status, projects: u.projects };
        U.update(u, { status: 'active', projects: projs.join(','), decided_by: me.sub, decided_at: now });
        userFlush_(sub);
        audit_(me.sub, 'user.approve_via_grape_link', 'user', sub, ub, { status: 'active', projects: projs.join(',') }, 'ok');
      }
    }
    var oldSub = d.line_user_id;
    D.update(d, patch);
    [oldSub, d.line_user_id].forEach(function (x) { if (x) CacheService.getScriptCache().remove('attdc_' + x); });
    attAudit_(me.sub, 'dc.update', 'dc', d.employee_id, before, dcOut_(d), CORE.clean(b.reason, 200));
    var out = { ok: true, dc: dcOut_(d) };
    idemPut_(b.submissionId, me.sub, 'attLinkDc', out);
    return out;
  });
}

/**
 * Manual attendance fallback (camera / GPS / phone / signal failure). Entered by a lead with a reason; audited.
 * body: { submissionId, employeeId, venueUuid, start: ISO, end?: ISO, filmedHours?, sdCards?, kit?, reason }
 */
function attManual_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var cfg = attCfg_(), reason = CORE.cleanText(b.reason, 300);
  if (reason.length < 3) throw new AppError('invalid', 'Reason required', { errors: [{ field: 'reason', code: 'required' }] });
  var startMs = ATT.parseTime(b.start), endMs = b.end ? ATT.parseTime(b.end) : NaN, serverMs = Date.now();
  if (!isFinite(startMs) || startMs > serverMs + 3600e3) throw new AppError('invalid', 'Start time is not valid');
  if (b.end && (!isFinite(endMs) || endMs <= startMs)) throw new AppError('invalid', 'End must be after start');
  var v = attVenues_().filter(function (x) { return x.uuid === String(b.venueUuid || ''); })[0];
  if (!v) throw new AppError('invalid', 'Venue not found');
  var ev = b.end ? eodValues_({ filmedHours: b.filmedHours, sdCards: b.sdCards == null ? 0 : b.sdCards, kitCondition: b.kitCondition || 'ok', kitNote: b.kitNote, tasks: [], tasksOther: '', issues: '' }, cfg) : null;
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var d = attTbl_('DCs').find('employee_id', CORE.clean(b.employeeId, 30));
    if (!d) throw new AppError('not_found', 'DC not found');
    var S = attTbl_('Sessions'), workDate = ATT.bkkDate(startMs);
    var mode = ATT.isPractice(cfg, workDate, v.id) || v.practice ? ATT_MODES.PRACTICE : ATT_MODES.OFFICIAL;
    if (S.filter(function (s) { return s.employee_id === d.employee_id && s.status === 'open'; }).length) throw new AppError('open_session', dcName_(d) + ' still has an open check-in. Close it with EOD first.');
    var sameDay = S.filter(function (s) { return s.employee_id === d.employee_id && wd_(s.work_date) === workDate && s.mode === mode && s.status !== 'replaced'; });
    var kit = CORE.clean(b.kit || d.kit, 10).toUpperCase();
    var policy = { gpsRadiusM: cfg.gpsRadiusM, lateAllowMin: cfg.lateAllowMin, lateFlagMin: cfg.lateFlagMin, breakAfterH: cfg.breakAfterH, breakH: cfg.breakH, normalH: cfg.normalH, restDays: cfg.restDays };
    var rec = { session_id: CORE.uuid(), submission_id: b.submissionId, employee_id: d.employee_id, line_user_id: d.line_user_id || '', work_date: workDate, mode: mode,
      seq: sameDay.length + 1, venue_uuid: v.uuid, venue_id: v.id, venue_name: v.name, venue_lat: v.lat == null ? '' : v.lat, venue_lng: v.lng == null ? '' : v.lng,
      photo_time: CORE.nowIso(new Date(startMs)), sent_time: '', server_time: CORE.nowIso(new Date(serverMs)), clock_skew_s: '', offline_delay_s: '',
      original_photo_time: CORE.nowIso(new Date(startMs)), lat: '', lng: '', gps_acc_m: '', distance_m: '', kit: kit, photo_id: '', venue_start: v.start || '',
      policy_json: JSON.stringify(policy), flags: 'manual' + (v.start ? '' : ',no_start_time'), status: 'open', replaces_session_id: '', replaced_by: '', eod_id: '',
      entered_by: me.sub, entry_reason: reason, created_at: CORE.nowIso(), venue_end: v.end || '', venue_ot_end: v.otEnd || '' };
    S.insert(rec);
    var out = { ok: true, session: sessOut_(rec, null) };
    if (ev) out = writeEod_(rec, ev, { submitTime: CORE.nowIso(new Date(endMs)), submissionId: b.submissionId }, cfg, serverMs, me.sub, me.sub, reason);
    attAudit_(me.sub, 'session.manual', 'session', rec.session_id, null, { employee_id: d.employee_id, venue: v.name, start: rec.photo_time, end: b.end || '' }, reason);
    idemPut_(b.submissionId, me.sub, 'attManual', out);
    return out;
  });
}

/** Lead closes a DC's open session with EOD values on their behalf (phone died etc.). body: { submissionId, sessionId, end, filmedHours, sdCards, kitCondition, kitNote, reason } */
function attLeadEod_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.GRAPE_LEAD });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub); if (prior) return prior;
  var cfg = attCfg_(), reason = CORE.cleanText(b.reason, 300);
  if (reason.length < 3) throw new AppError('invalid', 'Reason required', { errors: [{ field: 'reason', code: 'required' }] });
  var v = eodValues_(b, cfg);
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var s = attTbl_('Sessions').find('session_id', String(b.sessionId || '').toLowerCase());
    if (!s || s.status !== 'open') throw new AppError('invalid', 'No open check-in to close');
    var out = writeEod_(s, v, { submitTime: b.end, submissionId: b.submissionId }, cfg, Date.now(), me.sub, me.sub, reason);
    attAudit_(me.sub, 'eod.lead', 'session', s.session_id, null, { end: b.end, filmed_hours: v.hrs }, reason);
    idemPut_(b.submissionId, me.sub, 'attLeadEod', out);
    return out;
  });
}

// ---------------- setup ----------------
/**
 * Run once from the editor. Creates the restricted "Grape Attendance" spreadsheet (unless ATT_ID is set), tabs, seed settings.
 * Set EMP_ID first (the HR employee sheet, or a TEST COPY of it). Then share ATT only with the four leads (Benz, Nene, Yu, Ann).
 */
function setupAttendance(name) {
  tblReset_(true);
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ATT_ID')) {
    var ss = SpreadsheetApp.create(name || 'Grape Attendance (restricted)');
    ss.setSpreadsheetTimeZone('Asia/Bangkok');
    props.setProperty('ATT_ID', ss.getId());
  }
  var book = SpreadsheetApp.openById(props.getProperty('ATT_ID'));
  Object.keys(ATT_SCHEMA).forEach(function (tab) {
    var sh = book.getSheetByName(tab) || book.insertSheet(tab), cols = ATT_SCHEMA[tab];
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
    if (['Settings', 'Work schedule', 'Leave'].indexOf(tab) < 0) {
      var prot = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || sh.protect();
      prot.setDescription('Written by the attendance app. Do not edit by hand; corrections go through the app.').setWarningOnly(true);
    }
  });
  var s1 = book.getSheetByName('Sheet1'); if (s1 && book.getSheets().length > 1) book.deleteSheet(s1);
  _ssCache = {};
  var T = attTbl_('Settings'), have = {};
  T.all().forEach(function (r) { have[r.key] = 1; });
  Object.keys(ATT_DEFAULTS).forEach(function (k) { if (!have[k]) T.insert({ key: k, value: JSON.stringify(ATT_DEFAULTS[k]), notes: '' }); });
  attCfgFlush_();
  var n = 0; try { n = attSyncDcs_(true); } catch (e) { Logger.log('DC sync skipped: ' + e.message); }
  Logger.log('Attendance ready: ' + book.getUrl() + ' · DCs synced: ' + n);
  return props.getProperty('ATT_ID');
}

/** Daily cleanup (add to the daily trigger in Phase 2): practice photos after N days. Rows are kept. */
function attPrunePhotos() {
  var cfg = attCfg_(), fid = PropertiesService.getScriptProperties().getProperty('ATT_PHOTO_FOLDER_ID');
  if (!fid) return 0;
  var cut = Date.now() - cfg.practicePhotoDays * 864e5, it = DriveApp.getFolderById(fid).getFiles(), n = 0;
  while (it.hasNext()) { var f = it.next(); if (/^practice_/.test(f.getName()) && f.getDateCreated().getTime() < cut) { f.setTrashed(true); n++; } }
  return n;
}

if (typeof module !== 'undefined') module.exports = { ATT: ATT, ATT_DEFAULTS: ATT_DEFAULTS };
