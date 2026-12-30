/**
 * Core.gs — pure helpers (no Google services). Also loaded by tests/core.test.js in Node.
 */

var CORE = (function () {
  var MANAGED_SEP = /\s*,\s*/;

  function str(v) { return v == null ? '' : String(v); }

  /** Trim, collapse spaces, cut to max length. */
  function clean(v, max) {
    var s = str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
    return max ? s.slice(0, max) : s;
  }

  /** Multi-line text (notes): keep newlines, strip control chars. */
  function cleanText(v, max) {
    var s = str(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    return max ? s.slice(0, max) : s;
  }

  /** Spreadsheet formula-injection guard: text starting with = + - @ (or tab/CR) is stored as literal text. */
  function sheetSafe(v) {
    if (typeof v !== 'string') return v;
    return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  }

  /** Name normalisation for duplicate checks (Thai + Latin, case/space/punctuation-insensitive). */
  function norm(v) {
    return str(v).toLowerCase()
      .replace(/^(ร้าน|บริษัท|บจก\.?|หจก\.?)\s*/, '')
      .replace(/(จำกัด|co\.?,?\s*ltd\.?|company limited)$/i, '')
      .replace(/[^a-z0-9฀-๿]/g, '');
  }

  function uuid() {
    if (typeof Utilities !== 'undefined') return Utilities.getUuid();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  /** ISO timestamp with +07:00 (Asia/Bangkok). */
  function nowIso(d) {
    d = d || new Date();
    var t = new Date(d.getTime() + 7 * 3600 * 1000);
    return t.toISOString().replace('Z', '+07:00');
  }

  function isLat(x) { return typeof x === 'number' && isFinite(x) && x >= -90 && x <= 90; }
  function isLng(x) { return typeof x === 'number' && isFinite(x) && x >= -180 && x <= 180; }
  /** Thailand bounding box (with margin) — catches swapped or typo coordinates. */
  function inThailand(lat, lng) { return lat >= 5 && lat <= 21 && lng >= 97 && lng <= 106.5; }

  function haversineM(a, b) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  /** Pull coordinates out of a (long) Google Maps URL. Returns {lat,lng} or null. */
  function coordsFromUrl(u) {
    u = str(u);
    try { u = decodeURIComponent(u); } catch (e) { }
    var pats = [
      /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,       // place data (most precise)
      /[?&](?:q|query|ll|destination|center)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
      /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
      /\/search\/(-?\d{1,2}\.\d+),\+?(-?\d{1,3}\.\d+)/,
      /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/  // pasted "13.75, 100.5"
    ];
    for (var i = 0; i < pats.length; i++) {
      var m = u.match(pats[i]);
      if (m) {
        var lat = parseFloat(m[1]), lng = parseFloat(m[2]);
        if (isLat(lat) && isLng(lng) && inThailand(lat, lng)) return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
      }
    }
    return null;
  }

  /** Text query inside a Google Maps/Search URL (q=Name+address), or '' if it is coordinates/absent. */
  function queryFromUrl(u) {
    var m = str(u).match(/[?&]q=([^&#]+)/);
    if (!m) return '';
    var q;
    try { q = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return ''; }
    q = q.replace(/\s+/g, ' ').trim();
    if (!q || /^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(q) || /^[A-Za-z0-9_-]{10,30}$/.test(q) && q.indexOf(' ') < 0) return '';
    return q.replace(/\s*@\s*/g, ' ').slice(0, 200);
  }

  /** Allowed hosts when following Maps short links. */
  var MAP_HOSTS = ['maps.app.goo.gl', 'goo.gl', 'share.google', 'g.co', 'maps.google.com', 'www.google.com',
    'google.com', 'www.google.co.th', 'google.co.th', 'maps.google.co.th', 'consent.google.com'];
  function hostOf(u) { var m = str(u).match(/^https:\/\/([^\/?#:]+)(?::\d+)?(?:[\/?#]|$)/i); return m ? m[1].toLowerCase() : ''; }
  function isAllowedMapUrl(u) { return MAP_HOSTS.indexOf(hostOf(u)) >= 0; }
  /** Accept only https links, max 2,000 chars. */
  function isSafeUrl(u) { return /^https:\/\/[^\s<>"']+$/i.test(str(u)) && str(u).length <= 2000; }

  /** Projects cell merge: keep tokens the app doesn't manage (e.g. Rose); replace managed ones. */
  function mergeProjects(existingCell, proposedManagedTokens, managedTokens) {
    var ex = str(existingCell).split(MANAGED_SEP).filter(Boolean);
    var lowerManaged = managedTokens.map(function (t) { return t.toLowerCase(); });
    var keep = ex.filter(function (t) { return lowerManaged.indexOf(t.toLowerCase()) < 0; });
    var all = proposedManagedTokens.concat(keep);
    var seen = {}, out = [];
    all.forEach(function (t) { var k = t.toLowerCase(); if (!seen[k]) { seen[k] = 1; out.push(t); } });
    // stable order: managed tokens as listed in config, then others alphabetically (master uses "Grape, Guava, Rose")
    return out.sort(function (a, b) { return a.localeCompare(b); }).join(', ');
  }

  /** Comma list union (never removes). Used for Task types. */
  function unionList(existingCell, add, sep) {
    sep = sep || ', ';
    var splitter = sep.trim() === ';' ? /\s*;\s*/ : MANAGED_SEP;
    var cur = str(existingCell).split(splitter).filter(Boolean);
    var have = {}; cur.forEach(function (t) { have[norm(t)] = 1; });
    add.forEach(function (t) { t = clean(t); if (t && !have[norm(t)]) { have[norm(t)] = 1; cur.push(t); } });
    return cur.join(sep);
  }

  /** Example tasks: append new task names (by normalised text) separated by "; ". Never removes. */
  function appendTasks(existingCell, names) {
    var cur = str(existingCell);
    var n = norm(cur);
    var add = [];
    names.forEach(function (t) { t = clean(t); if (t && n.indexOf(norm(t)) < 0 && add.map(norm).indexOf(norm(t)) < 0) add.push(t); });
    if (!add.length) return cur;
    return cur ? cur.replace(/[;\s]+$/, '') + '; ' + add.join('; ') : add.join('; ');
  }

  /** Next Venue ID for a prefix, e.g. ["BKK-01","BKK-19","WH-01"], "BKK" -> "BKK-20". */
  function nextVenueId(existingIds, prefix) {
    var re = new RegExp('^' + prefix.replace(/[^A-Za-z0-9]/g, '') + '-(\\d+)$', 'i');
    var max = 0;
    existingIds.forEach(function (id) { var m = str(id).trim().match(re); if (m) max = Math.max(max, parseInt(m[1], 10)); });
    var n = String(max + 1);
    while (n.length < 2) n = '0' + n;
    return prefix + '-' + n;
  }

  /** Compare normalised cell values (ignores whitespace/case differences that Sheets introduces). */
  function sameVal(a, b) { return clean(a).toLowerCase() === clean(b).toLowerCase(); }

  /** Field-level conflict check for approvals. base = values when proposed; current = master now. */
  function conflicts(fields, base, current) {
    var out = [];
    fields.forEach(function (f) {
      if (!sameVal(base[f], current[f])) out.push({ field: f, base: str(base[f]), current: str(current[f]) });
    });
    return out;
  }

  /** Duplicate candidates for a proposed venue. venues: [{uuid,name_th,name_en,maps_url,lat,lng,master_id}] */
  /** Phone numbers in a contact text, normalised to their last 9 digits (Thai mobile/landline). */
  function phoneKeys(txt) {
    var out = [], m, re = /\+?\d[\d\s-]{7,}\d/g;
    txt = String(txt || '');
    while ((m = re.exec(txt))) {
      var d = m[0].replace(/\D/g, '');
      if (d.indexOf('66') === 0 && d.length >= 11) d = '0' + d.slice(2);
      if (d.length >= 9) out.push(d.slice(-9));
    }
    return out;
  }

  function duplicateCandidates(p, venues, radiusM) {
    radiusM = radiusM || 150;
    var nTh = norm(p.name_th), nEn = norm(p.name_en), out = [];
    venues.forEach(function (v) {
      if (p.uuid && v.uuid === p.uuid) return;
      var why = [];
      var a = norm(v.name_th), b = norm(v.name_en);
      if (nTh && (nTh === a || nTh === b || (nTh.length >= 4 && (a.indexOf(nTh) >= 0 || nTh.indexOf(a) >= 0) && a.length >= 4))) why.push('name');
      else if (nEn && (nEn === a || nEn === b || (nEn.length >= 4 && b.length >= 4 && (b.indexOf(nEn) >= 0 || nEn.indexOf(b) >= 0)))) why.push('name');
      if (p.maps_url && v.maps_url && clean(p.maps_url) === clean(v.maps_url)) why.push('link');
      var pk = phoneKeys(p.contact);
      if (pk.length && phoneKeys(v.contact).some(function (k) { return pk.indexOf(k) >= 0; })) why.push('phone');
      if (isLat(p.lat) && isLat(v.lat)) {
        var d = haversineM({ lat: p.lat, lng: p.lng }, { lat: v.lat, lng: v.lng });
        if (d <= radiusM) why.push('near ' + Math.round(d) + ' m');
      }
      if (why.length) out.push({ uuid: v.uuid, master_id: v.master_id || '', name: v.name_th || v.name_en, why: why });
    });
    return out.slice(0, 5);
  }

  var ENUMS = {
    posture: ['standing', 'sitting'],
    movement: ['stationary', 'ambulatory']
  };

  /**
   * Validate a venue submission payload. cfg = { projects:[keys], taskTypes:[...], regions:[...], statuses:[...] }.
   * Returns { ok, errors:[{field,code}], value } with cleaned values.
   */
  function validateVenue(input, cfg) {
    var e = [], v = {};
    input = input || {};
    v.name_th = clean(input.name_th, 120);
    v.name_en = clean(input.name_en, 120);
    if (!v.name_th && !v.name_en) e.push({ field: 'name_th', code: 'required' });
    v.region = clean(input.region, 60);
    if (!v.region) e.push({ field: 'region', code: 'required' });
    else if (cfg.regions.indexOf(v.region) < 0) e.push({ field: 'region', code: 'invalid' });
    v.projects = (Array.isArray(input.projects) ? input.projects : []).map(function (p) { return clean(p, 20).toLowerCase(); })
      .filter(function (p, i, a) { return cfg.projects.indexOf(p) >= 0 && a.indexOf(p) === i; });
    if (!v.projects.length) e.push({ field: 'projects', code: 'required' });
    v.industry = clean(input.industry, 80);
    v.environment_type = clean(input.environment_type, 60);
    if (v.environment_type && cfg.environmentTypes.indexOf(v.environment_type) < 0) e.push({ field: 'environment_type', code: 'invalid' });
    v.contact = clean(input.contact, 160);
    v.address = clean(input.address, 300);
    v.hours = clean(input.hours, 120);
    v.capacity = capacity(input.capacity);
    v.notes = cleanText(input.notes, 1000);
    v.maps_url = clean(input.maps_url, 2000);
    if (v.maps_url && !isSafeUrl(v.maps_url)) e.push({ field: 'maps_url', code: 'invalid' });
    v.op_status = clean(input.op_status, 40);
    if (v.op_status && cfg.statuses.indexOf(v.op_status) < 0) e.push({ field: 'op_status', code: 'invalid' });

    if (input.gps) {
      var g = input.gps, lat = Number(g.lat), lng = Number(g.lng);
      if (!isLat(lat) || !isLng(lng) || !inThailand(lat, lng)) e.push({ field: 'gps', code: 'invalid' });
      else {
        var src = clean(g.source, 20);
        if (['gps', 'link', 'map', 'manual'].indexOf(src) < 0) e.push({ field: 'gps', code: 'invalid' });
        var acc = g.accuracy == null || g.accuracy === '' ? '' : Math.round(Number(g.accuracy));
        if (acc !== '' && !(acc >= 0 && acc < 100000)) acc = '';
        v.gps = { lat: +lat.toFixed(6), lng: +lng.toFixed(6), source: src, accuracy: acc };
      }
    }

    v.tasks = [];
    var seen = {};
    (Array.isArray(input.tasks) ? input.tasks : []).slice(0, 60).forEach(function (t, i) {
      var tv = {
        uuid: clean(t.uuid, 40),
        project: clean(t.project, 20).toLowerCase(),
        task_type: clean(t.task_type, 60),
        name: clean(t.name, 120),
        posture: clean(t.posture, 20).toLowerCase(),
        movement: clean(t.movement, 20).toLowerCase(),
        spot: clean(t.spot, 80),
        remove: !!t.remove
      };
      if (cfg.projects.indexOf(tv.project) < 0 || v.projects.indexOf(tv.project) < 0) e.push({ field: 'tasks.' + i + '.project', code: 'invalid' });
      if (cfg.taskTypes.indexOf(tv.task_type) < 0) e.push({ field: 'tasks.' + i + '.task_type', code: 'invalid' });
      if (!tv.name) e.push({ field: 'tasks.' + i + '.name', code: 'required' });
      if (ENUMS.posture.indexOf(tv.posture) < 0) e.push({ field: 'tasks.' + i + '.posture', code: 'required' });
      if (ENUMS.movement.indexOf(tv.movement) < 0) e.push({ field: 'tasks.' + i + '.movement', code: 'required' });
      var k = tv.project + '|' + norm(tv.name) + '|' + norm(tv.spot);
      if (!tv.remove && seen[k]) e.push({ field: 'tasks.' + i + '.name', code: 'duplicate' });
      seen[k] = 1;
      v.tasks.push(tv);
    });
    return { ok: !e.length, errors: e, value: v };
  }

  /** Max people at the venue: {max: 3, guava: 1, grape: 2} -> '{"max":3,"grape":2,"guava":1}' (one stable text form, '' when empty). */
  function capacity(x) {
    if (typeof x === 'string') { if (!x.trim()) return ''; try { x = JSON.parse(x); } catch (e) { return ''; } }
    if (!x || typeof x !== 'object') return '';
    var out = {}, keys = Object.keys(x).filter(function (k) { return /^[a-z]{2,20}$/.test(k); }).slice(0, 12);
    keys.sort(function (a, b) { return a === 'max' ? -1 : b === 'max' ? 1 : a < b ? -1 : a > b ? 1 : 0; });
    keys.forEach(function (k) { var n = Number(x[k]); if (x[k] !== '' && x[k] != null && isFinite(n) && n >= 0 && n <= 999 && Math.floor(n) === n) out[k] = n; });
    return Object.keys(out).length ? JSON.stringify(out) : '';
  }

  return {
    capacity: capacity, str: str, clean: clean, cleanText: cleanText, sheetSafe: sheetSafe, norm: norm, uuid: uuid, nowIso: nowIso,
    isLat: isLat, isLng: isLng, inThailand: inThailand, haversineM: haversineM, coordsFromUrl: coordsFromUrl,
    hostOf: hostOf, queryFromUrl: queryFromUrl, isAllowedMapUrl: isAllowedMapUrl, isSafeUrl: isSafeUrl, mergeProjects: mergeProjects,
    unionList: unionList, appendTasks: appendTasks, nextVenueId: nextVenueId, sameVal: sameVal, conflicts: conflicts,
    duplicateCandidates: duplicateCandidates, phoneKeys: phoneKeys, validateVenue: validateVenue, ENUMS: ENUMS
  };
})();

/**
 * Db.gs — schema and a small table layer over Google Sheets.
 * Two spreadsheets:
 *   DB    (shared with the team, view/edit):  Venues, VenueTasks, TaskCatalog, Changes
 *   ADMIN (owner only):                         Users, Config, RegionMap, Audit, Submissions, Health
 * IDs live in Script Properties: DB_ID, ADMIN_ID, MASTER_ID, LINE_CHANNEL_ID.
 */

var SCHEMA = {
  DB: {
    Venues: ['uuid', 'master_id', 'master_tab', 'name_th', 'name_en', 'region', 'projects', 'industry', 'environment_type',
      'task_types', 'example_tasks', 'op_status', 'approval_status', 'pending_change', 'lead', 'contact', 'address', 'maps_url', 'notes',
      'lat', 'lng', 'gps_source', 'gps_accuracy_m', 'gps_at', 'gps_by', 'gps_verified',
      'link_state', 'link_attempts', 'link_checked_url', 'in_master', 'master_synced_at',
      'created_by', 'created_at', 'updated_by', 'updated_at', 'version',
      'photo_id', 'photo_at', 'photo_by', 'follow_up_at', 'follow_up_note', 'follow_up_by',   // added in 0.2 (auto-migrated)
      'hours',   // added in 0.3: opening days + hours
      'capacity'],   // added in 0.4: max people, '{"max":3,"grape":2,"guava":1}'
    VenueTasks: ['uuid', 'venue_uuid', 'project', 'task_type', 'task_name', 'catalog_uuid', 'posture', 'movement', 'spot',
      'active', 'created_by', 'created_at', 'updated_by', 'updated_at', 'version'],
    TaskCatalog: ['uuid', 'task_type', 'name', 'name_norm', 'projects', 'active', 'created_by', 'created_at'],
    Changes: ['uuid', 'submission_id', 'venue_uuid', 'kind', 'proposed_json', 'base_json', 'status', 'decision_reason',
      'target_master_id', 'target_tab', 'attempts', 'error', 'created_by', 'created_at', 'decided_by', 'decided_at', 'version',
      'info_note', 'info_at', 'info_by']   // added in 0.2: "needs more info" loop
  },
  ADMIN: {
    Users: ['line_user_id', 'display_name', 'nickname', 'roles', 'projects', 'status', 'requested_at', 'decided_by', 'decided_at',
      'last_seen_at', 'notes'],
    Config: ['key', 'value', 'notes'],
    RegionMap: ['province_th', 'province_en', 'master_tab', 'id_prefix', 'sort'],
    Audit: ['ts', 'actor', 'action', 'entity', 'entity_id', 'before_json', 'after_json', 'outcome'],
    Submissions: ['submission_id', 'actor', 'action', 'result_json', 'created_at'],
    Health: ['key', 'value', 'updated_at'],
    Timings: ['ts', 'side', 'action', 'ms', 'ok', 'version']   // 0.3: speed log (no user data)
  }
};

var _ssCache = {};
function ss_(which) {
  if (_ssCache[which]) return _ssCache[which];
  var key = which === 'DB' ? 'DB_ID' : which === 'ADMIN' ? 'ADMIN_ID' : which === 'ATT' ? 'ATT_ID' : 'MASTER_ID';
  var id = PropertiesService.getScriptProperties().getProperty(key);
  if (!id) throw new AppError('setup', key + ' is not set in Script Properties');
  return (_ssCache[which] = SpreadsheetApp.openById(id));
}

function AppError(code, msg, extra) { this.code = code; this.message = msg || code; this.extra = extra || null; }
AppError.prototype = Object.create(Error.prototype);

/**
 * Table wrapper. Header row 1, data from row 2.
 * One instance per tab per request (header checked once); rows are re-read after taking the lock.
 * New columns added to SCHEMA at the END are created automatically (self-migrating).
 */
var _tblMemo = {};
function tblReset_(full) { if (full) { _tblMemo = {}; _sheetsByBook = {}; } else Object.keys(_tblMemo).forEach(function (k) { _tblMemo[k]._rows = null; }); }
function Tbl(which, name) {
  var key = which + '/' + name;
  if (_tblMemo[key]) return _tblMemo[key];
  this.which = which; this.name = name; this.cols = SCHEMA[which][name];
  var book = ss_(which);
  this.sh = sheetByName_(which, book, name);
  if (!this.sh && SCHEMA_AUTOCREATE.indexOf(name) >= 0) { this.sh = book.insertSheet(name); _sheetsByBook[which][name] = this.sh; this.sh.getRange(1, 1, 1, this.cols.length).setValues([this.cols]); this.sh.setFrozenRows(1); }
  if (!this.sh) throw new AppError('setup', 'Missing tab ' + which + '/' + name + '. Run setup().');
  this._checked = false; this._rows = null;
  _tblMemo[key] = this;
}
var _sheetsByBook = {};
/** One getSheets() call per spreadsheet per request instead of one lookup per tab. */
function sheetByName_(which, book, name) {
  if (!_sheetsByBook[which]) { _sheetsByBook[which] = {}; book.getSheets().forEach(function (sh) { _sheetsByBook[which][sh.getName()] = sh; }); }
  return _sheetsByBook[which][name] || null;
}
/** Check (and if needed extend) the header. head = row 1 values when the caller already has them. */
/** Make sure the grid is wide enough for every schema column (reading past the edge throws). */
Tbl.prototype._widen = function () {
  var max = this.sh.getMaxColumns();
  if (max < this.cols.length) this.sh.insertColumnsAfter(max, this.cols.length - max);
};
Tbl.prototype._read = function (r, n) {
  try { return this.sh.getRange(r, 1, n, this.cols.length).getValues(); }
  catch (e) { this._widen(); return this.sh.getRange(r, 1, n, this.cols.length).getValues(); }
};
Tbl.prototype._check = function (head) {
  if (this._checked) return;
  head = head || this._read(1, 1)[0];
  var missingFrom = -1, name = this.name;
  for (var i = 0; i < this.cols.length; i++) {
    var h = String(head[i]).trim();
    if (h === this.cols[i]) continue;
    if (h === '' && head.slice(i).join('') === '') { missingFrom = i; break; }
    throw new AppError('schema', name + ' header mismatch at column ' + (i + 1) + ': expected ' + this.cols[i]);
  }
  if (missingFrom >= 0) {   // append the new trailing columns
    var add = this.cols.slice(missingFrom);
    this._widen();
    this.sh.getRange(1, missingFrom + 1, this.sh.getMaxRows(), add.length).setNumberFormat('@');   // plain text, like setup()
    this.sh.getRange(1, missingFrom + 1, 1, add.length).setValues([add]);
  }
  this._checked = true;
};
var SCHEMA_AUTOCREATE = ['Timings'];
/** Find one row by exact cell value without reading the whole tab (TextFinder). */
Tbl.prototype.findFast = function (col, val) {
  if (this._rows) return this.find(col, val);
  this._check();
  var n = this.sh.getLastRow() - 1, ci = this.cols.indexOf(col);
  if (n <= 0 || ci < 0 || !val) return null;
  var cell = this.sh.getRange(2, ci + 1, n, 1).createTextFinder(String(val)).matchEntireCell(true).findNext();
  if (!cell) return null;
  var r = cell.getRow(), vals = this.sh.getRange(r, 1, 1, this.cols.length).getValues()[0], o = { _row: r };
  for (var c = 0; c < this.cols.length; c++) o[this.cols[c]] = vals[c] instanceof Date ? CORE.nowIso(vals[c]) : vals[c];
  return o;
};
Tbl.prototype.all = function () {
  if (this._rows) return this._rows;
  var last = this.sh.getLastRow(), cols = this.cols, out = [];
  var all = this._read(1, Math.max(1, last));   // header + data in one call
  this._check(all[0]);
  if (last > 1) {
    var vals = all.slice(1);
    for (var r = 0; r < vals.length; r++) {
      if (vals[r].join('') === '') continue;
      var o = { _row: r + 2 };
      for (var c = 0; c < cols.length; c++) o[cols[c]] = vals[r][c] instanceof Date ? CORE.nowIso(vals[r][c]) : vals[r][c];
      out.push(o);
    }
  }
  return (this._rows = out);
};
Tbl.prototype.find = function (col, val) {
  var rows = this.all();
  for (var i = 0; i < rows.length; i++) if (String(rows[i][col]) === String(val)) return rows[i];
  return null;
};
Tbl.prototype.filter = function (fn) { return this.all().filter(fn); };
Tbl.prototype._toRow = function (o) {
  return this.cols.map(function (c) { var v = o[c]; return v == null ? '' : CORE.sheetSafe(typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v); });
};
Tbl.prototype.insert = function (o) {
  this._check(); this._dirty();
  var row = this._toRow(o);
  this.sh.appendRow(row);
  o._row = this.sh.getLastRow();
  if (this._rows) this._rows.push(o);
  return o;
};
Tbl.prototype.update = function (rowObj, patch) {
  this._check(); this._dirty();
  var merged = {};
  for (var k in rowObj) merged[k] = rowObj[k];
  for (var p in patch) merged[p] = patch[p];
  this.sh.getRange(rowObj._row, 1, 1, this.cols.length).setValues([this._toRow(merged)]);
  for (var q in patch) rowObj[q] = patch[q];
  return rowObj;
};

/** Delete rows (bottom first so row numbers stay valid); the cached rows are dropped. Callers hold the lock. */
Tbl.prototype.removeRows = function (rowObjs) {
  this._check(); this._dirty();
  var rs = rowObjs.map(function (o) { return o._row; }).filter(function (r) { return r > 1; }).sort(function (a, b) { return b - a; });
  for (var i = 0; i < rs.length; i++) this.sh.deleteRows(rs[i], 1);
  this._rows = null;
};

/** Config (ADMIN/Config): JSON values. Cached 5 min. */
function cfg_() {
  var c = CacheService.getScriptCache(), hit = c.get('cfg_v1');
  if (hit) return JSON.parse(hit);
  var rows = new Tbl('ADMIN', 'Config').all(), out = {};
  rows.forEach(function (r) { try { out[r.key] = JSON.parse(r.value); } catch (e) { out[r.key] = r.value; } });
  var regions = new Tbl('ADMIN', 'RegionMap').all().sort(function (a, b) { return (a.sort || 999) - (b.sort || 999); });
  out.regionMap = regions.map(function (r) { return { th: r.province_th, en: r.province_en, tab: r.master_tab, prefix: r.id_prefix }; });
  out.regions = out.regionMap.map(function (r) { return r.en; });
  c.put('cfg_v1', JSON.stringify(out), 300);
  return out;
}
function cfgFlush_() { CacheService.getScriptCache().remove('cfg_v1'); }

function health_(key, value) {
  try { CacheService.getScriptCache().remove('health_v1'); } catch (e) { }
  var t = new Tbl('ADMIN', 'Health'), r = t.find('key', key), v = typeof value === 'string' ? value : JSON.stringify(value);
  if (r) t.update(r, { value: v, updated_at: CORE.nowIso() });
  else t.insert({ key: key, value: v, updated_at: CORE.nowIso() });
}
/** Health rows, cached 5 min (cleared on every health_ write). */
function healthCached_() {
  var c = CacheService.getScriptCache(), hit = c.get('health_v1');
  if (hit) return JSON.parse(hit);
  var h = healthAll_(); try { c.put('health_v1', JSON.stringify(h), 300); } catch (e) { }
  return h;
}
function healthAll_() {
  var out = {};
  new Tbl('ADMIN', 'Health').all().forEach(function (r) { out[r.key] = { value: r.value, at: r.updated_at }; });
  return out;
}

/** Audit log. Never pass tokens. Values are trimmed to keep cells small.
 *  Rows are buffered and written in one call (under the lock) at the end of the request. */
var _auditBuf = [], _inRequest = false;
function audit_(actor, action, entity, entityId, before, after, outcome) {
  _auditBuf.push({
    ts: CORE.nowIso(), actor: actor || 'system', action: action, entity: entity, entity_id: entityId || '',
    before_json: before == null ? '' : JSON.stringify(before).slice(0, 45000),
    after_json: after == null ? '' : JSON.stringify(after).slice(0, 45000), outcome: outcome || 'ok'
  });
  if (!_inRequest && !LockService.getScriptLock().hasLock()) auditFlush_();   // setup/trigger code outside the lock: write now
}
/** Call while holding the script lock. */
function auditFlush_() {
  if (!_auditBuf.length) return;
  var rows = _auditBuf; _auditBuf = [];
  try {
    var t = new Tbl('ADMIN', 'Audit'); t._check();
    var data = rows.map(function (o) { return t._toRow(o); });
    t.sh.getRange(t.sh.getLastRow() + 1, 1, data.length, t.cols.length).setValues(data);
    t._rows = null;
  } catch (e) { console.error('audit failed: ' + e.message); }
}


// ---------------- 0.3: quick cache of the venue list ----------------
// The map's data (Venues, VenueTasks, TaskCatalog) is kept in CacheService under a version number.
// Any write through Tbl to those tabs bumps the version, so nobody ever sees old data after a save.
// Edits typed straight into the DB sheet show up within 10 minutes (cache lifetime).
var LIST_TABS = ['Venues', 'VenueTasks', 'TaskCatalog'], _listDirty = false;
var ATT_VER_TABS = ['Sessions', 'EODs', 'DCs', 'Settings', 'Decisions'];
Tbl.prototype._dirty = function () {
  if (this.which === 'ATT' && ATT_VER_TABS.indexOf(this.name) >= 0) { attBump_(); return; }   // 0.9.1: per-DC bootstrap cache
  if (this.which !== 'DB' || LIST_TABS.indexOf(this.name) < 0) return;
  if (!_listDirty) listBump_();   // bump at the first write and again when the request ends
  _listDirty = true;
};
function listBump_() { try { CacheService.getScriptCache().put('lv_ver', String(Date.now()) + Math.random().toString(36).slice(2, 6), 21600); } catch (e) { } }
/** 0.9.1: any write to attendance Sessions / EODs / DCs / Settings changes the version, so cached bootstraps are never stale after a save. */
function attBump_() { try { CacheService.getScriptCache().put('att_ver', String(Date.now()) + Math.random().toString(36).slice(2, 6), 21600); } catch (e) { } }
function attVer_() { var c = CacheService.getScriptCache(), v = c.get('att_ver'); if (!v) { attBump_(); v = c.get('att_ver') || 'x'; } return v; }
function listEnd_() { if (_listDirty) listBump_(); _listDirty = false; }
function listCached_() {
  var c = CacheService.getScriptCache(), ver = c.get('lv_ver');
  if (!ver) { listBump_(); ver = c.get('lv_ver') || 'x'; }
  var head = c.get('lv:' + ver + ':n');
  if (head) {
    var keys = []; for (var i = 0; i < Number(head); i++) keys.push('lv:' + ver + ':' + i);
    var got = c.getAll(keys), txt = '';
    for (var k = 0; k < keys.length && got[keys[k]] != null; k++) txt += got[keys[k]];
    if (k === keys.length) { try { return JSON.parse(txt); } catch (e) { } }
  }
  var strip = function (rows) { return rows.map(function (r) { var o = {}; for (var x in r) if (x !== '_row') o[x] = r[x]; return o; }); };
  var data = { venues: strip(new Tbl('DB', 'Venues').all()), tasks: strip(new Tbl('DB', 'VenueTasks').all()), catalog: strip(new Tbl('DB', 'TaskCatalog').all()) };
  try {
    var s = JSON.stringify(data), parts = {}, n = 0, CH = 25000;   // < 100 KB per value even for Thai text
    for (var p = 0; p < s.length; p += CH) parts['lv:' + ver + ':' + (n++)] = s.slice(p, p + CH);
    if (n <= 200) { c.putAll(parts, 600); c.put('lv:' + ver + ':n', String(n), 600); }
  } catch (e) { console.warn('list cache not stored: ' + e.message); }
  return data;
}

// ---------------- 0.3: speed log ----------------
// Each request adds its server time (and the phone's own timings, sent along with it) to a short list in the cache.
// syncJob moves the list into ADMIN > Timings every 15 min and writes a p50/p90 summary to ADMIN > Health > timing_summary.
var _tmBuf = [];
function tmAdd_(side, action, ms, ok, ver) {
  ms = Math.round(Number(ms));
  if (!(ms >= 0 && ms < 600000)) return;
  _tmBuf.push([CORE.nowIso(), side, String(action).slice(0, 30), ms, ok ? 'ok' : String(ok || 'fail').slice(0, 20), String(ver || '').slice(0, 12)]);
}
function tmSave_() {
  if (!_tmBuf.length) return;
  try {
    var c = CacheService.getScriptCache(), cur = JSON.parse(c.get('tm_buf') || '[]');
    cur = cur.concat(_tmBuf).slice(-600); _tmBuf = [];
    c.put('tm_buf', JSON.stringify(cur), 21600);
  } catch (e) { _tmBuf = []; }
}
function tmFlush_() {
  var c = CacheService.getScriptCache(), cur = JSON.parse(c.get('tm_buf') || '[]');
  if (!cur.length) return 0;
  var T = new Tbl('ADMIN', 'Timings'); T._check();
  // 0.9.4: the tab had filled its grid (7,091 rows) and every write after that failed, so timings were lost.
  // Grow the grid before writing, clear the buffer only after the write, and keep the newest 5,000 rows.
  var sh = T.sh, at = sh.getLastRow() + 1, short = at + cur.length - 1 - sh.getMaxRows();
  if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short + 500);
  sh.getRange(at, 1, cur.length, cur[0].length).setValues(cur);
  c.remove('tm_buf');
  var extra = sh.getLastRow() - 1 - 5000; if (extra > 500) sh.deleteRows(2, extra);
  var last = sh.getLastRow(), n = Math.min(3000, last - 1);
  var rows = n > 0 ? T.sh.getRange(last - n + 1, 1, n, 6).getValues() : [], by = {};
  rows.forEach(function (r) { if (r[4] !== 'ok') return; var k = r[1] + ' ' + r[2]; (by[k] = by[k] || []).push(Number(r[3])); });
  var sum = {};
  Object.keys(by).sort().forEach(function (k) {
    var a = by[k].sort(function (x, y) { return x - y; }), q = function (p) { return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
    sum[k] = 'n=' + a.length + ' p50=' + (q(0.5) / 1000).toFixed(1) + 's p90=' + (q(0.9) / 1000).toFixed(1) + 's';
  });
  health_('timing_summary', sum);
  return cur.length;
}
/**
 * Auth.gs — LINE ID-token verification + staff registry (ADMIN/Users).
 * Identity comes only from the verified token. Roles come only from the Users tab.
 * Tokens are never stored: only a SHA-256 hash is used as a short-lived cache key.
 */

var ROLES = { STAFF: 'staff', VENUE_APPROVER: 'venue_approver', USER_APPROVER: 'user_approver', ADMIN: 'admin', GRAPE_LEAD: 'grape_lead', GRAPE_APPROVER: 'grape_approver' };

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/** Verify a LINE ID token. Returns { sub, name }. Throws AppError('auth'). */
function verifyIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4000) throw new AppError('auth', 'missing token');
  var cache = CacheService.getScriptCache(), key = 'tok_' + sha256_(idToken), hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var channelId = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ID');
  if (!channelId) throw new AppError('setup', 'LINE_CHANNEL_ID not set');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', payload: { id_token: idToken, client_id: channelId }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new AppError('auth', 'token rejected');
  var j = JSON.parse(res.getContentText());
  var nowS = Math.floor(Date.now() / 1000);
  if (!j.sub || String(j.aud) !== String(channelId) || !(j.exp > nowS)) throw new AppError('auth', 'token invalid');
  var who = { sub: String(j.sub), name: CORE.clean(j.name, 80) };
  var ttl = Math.min(1800, j.exp - nowS - 30);
  if (ttl > 30) cache.put(key, JSON.stringify(who), ttl);
  return who;
}

/** LINE user ID for a token already verified in this cache window ('' otherwise). Used only for error logs. */
function tokenSubCached_(idToken) {
  try { var hit = CacheService.getScriptCache().get('tok_' + sha256_(String(idToken || ''))); return hit ? JSON.parse(hit).sub : ''; } catch (e) { return ''; }
}

/** Load the registry row (short cache so revocation applies within 30 s; app-side changes flush it at once). */
function userRow_(sub) {
  var cache = CacheService.getScriptCache(), key = 'usr_' + sub, hit = cache.get(key);
  if (hit) return hit === 'null' ? null : JSON.parse(hit);
  var r = new Tbl('ADMIN', 'Users').find('line_user_id', sub);
  var u = r ? {
    sub: sub, nickname: r.nickname, display_name: r.display_name, status: String(r.status || '').toLowerCase(),
    roles: String(r.roles || '').toLowerCase().split(/\s*,\s*/).filter(Boolean),
    projects: String(r.projects || '').toLowerCase().split(/\s*,\s*/).filter(Boolean)
  } : null;
  cache.put(key, JSON.stringify(u), 30);
  return u;
}
function userFlush_(sub) { CacheService.getScriptCache().remove('usr_' + sub); }

function hasRole_(u, role) {
  return !!u && u.status === 'active' && (u.roles.indexOf(role) >= 0 || u.roles.indexOf(ROLES.ADMIN) >= 0);
}

/** Resolve the caller. opts.needActive: require an active account. opts.role: require a role. */
function caller_(idToken, opts) {
  opts = opts || {};
  var who = verifyIdToken_(idToken);
  var u = userRow_(who.sub);
  var me = u || { sub: who.sub, status: 'new', roles: [], projects: [], nickname: '' };
  me.display_name = me.display_name || who.name;
  if (opts.needActive && me.status !== 'active') throw new AppError('forbidden', 'account not active');
  if (opts.role && !hasRole_(me, opts.role)) throw new AppError('forbidden', 'role required: ' + opts.role);
  return me;
}

/** Projects the user may see/tag. Admins and 'all' see every project. */
function userProjects_(me) {
  var all = cfg_().projects.map(function (p) { return p.key; });
  if (hasRole_(me, ROLES.ADMIN) || me.projects.indexOf('all') >= 0) return all;
  return me.projects.filter(function (p) { return all.indexOf(p) >= 0; });
}
/**
 * Main.gs — web app entry. Deploy as: Execute as "Me", Who has access "Anyone".
 * Every call is a POST with a text/plain JSON body { action, idToken, ... } (a CORS "simple request": no preflight).
 * Access control is NOT the deployment setting: every action verifies the LINE token and the staff registry.
 */

var APP_VERSION = '0.9.16';

var ACTIONS = {
  bootstrap: function (b) { return bootstrap_(b); },
  requestAccess: function (b) { return requestAccess_(b); },
  listVenues: function (b) { return listVenues_(b); },
  checkDuplicates: function (b) { return checkDuplicates_(b); },
  resolveLink: function (b) { return resolveLinkApi_(b); },
  submitVenue: function (b) { return submitVenue_(b); },
  submissionStatus: function (b) { return submissionStatus_(b); },
  listReview: function (b) { return listReview_(b); },
  decideChange: function (b) { return decideChange_(b); },
  listUsers: function (b) { return listUsers_(b); },
  decideUser: function (b) { return decideUser_(b); },
  syncNow: function (b) { return syncNowApi_(b); },
  ping: function (b) { caller_(b.idToken); return {}; },
  timing: function (b) { caller_(b.idToken); return {}; },   // carries the phone's timings (body._t) when nothing else is being sent   // warms the server + token cache before a save
  uploadPhoto: function (b) { return uploadPhoto_(b); },
  getPhoto: function (b) { return getPhoto_(b); },
  setFollowUp: function (b) { return setFollowUp_(b); },
  mySubmissions: function (b) { return mySubmissions_(b); },
  decideUsers: function (b) { return decideUsers_(b); },
  attBootstrap: function (b) { return attBootstrap_(b); },
  attCheckIn: function (b) { return attCheckIn_(b); },
  attPhoto: function (b) { return attPhoto_(b); },
  attJoinInternal: function (b) { return attJoinInternal_(b); },
  attSetInternalCode: function (b) { return attSetInternalCode_(b); },
  attEod: function (b) { return attEod_(b); },
  attHistory: function (b) { return attHistory_(b); },
  attLogError: function (b) { return attLogError_(b); },
  attLeadData: function (b) { return attLeadData_(b); },
  attLinkDc: function (b) { return attLinkDc_(b); },
  attManual: function (b) { return attManual_(b); },
  attLeadEod: function (b) { return attLeadEod_(b); },
  attReview: function (b) { return attReview_(b); },
  attDayInfo: function (b) { return attDayInfo_(b); },
  attDayEods: function (b) { return attDayEods_(b); },
  attFixEod: function (b) { return attFixEod_(b); },
  attDecide: function (b) { return attDecide_(b); },
  attDecideMany: function (b) { return attDecideMany_(b); },
  attTaskAdd: function (b) { return attTaskAdd_(b); },
  attEodEdit: function (b) { return attEodEdit_(b); }
};
var MAX_BODY = { uploadPhoto: 1500000, attCheckIn: 1500000, attPhoto: 1500000 };

function doPost(e) {
  var body = {}, action = '', t0 = Date.now(), okFlag = 'fail';
  tblReset_(true); _auditBuf = []; _inRequest = true; _tmBuf = []; _listDirty = false;
  try {
    if (!e || !e.postData || e.postData.length > 1500000) throw new AppError('bad_request', 'empty or too large');
    body = JSON.parse(e.postData.contents);
    if (isLineWebhook_(body)) { action = 'lineWebhook'; okFlag = true; return vlWebhook_(e); }
    action = String(body.action || '');
    if (!ACTIONS.hasOwnProperty(action)) throw new AppError('bad_request', 'unknown action');
    if (e.postData.length > (MAX_BODY[action] || 200000)) throw new AppError('bad_request', 'too large');
    if (Array.isArray(body._t)) body._t.slice(0, 30).forEach(function (x) { if (x && typeof x === 'object') tmAdd_('phone', x.a, x.ms, x.ok === true || x.ok === 'ok' ? true : x.ok, x.v); });
    var out = ACTIONS[action](body);
    out.ok = out.ok !== false;
    okFlag = out.ok ? true : (out.code || 'fail');
    out.serverVersion = APP_VERSION;
    return json_(out);
  } catch (err) {
    var code = err instanceof AppError ? err.code : 'server';
    okFlag = code;
    if (code === 'server' || code === 'setup' || code === 'schema') {
      console.error(action + ' failed: ' + (err && err.stack || err));
      try { health_('last_error', { at: CORE.nowIso(), action: action, code: code, msg: String(err.message).slice(0, 300) }); } catch (x) { }
    }
    if (/^att/.test(action) && action !== 'attLogError' && code !== 'busy') { try { if (attOn_()) attError_(action, { sub: tokenSubCached_(body.idToken) }, code, err.message, body.clientVersion); } catch (x) { } }
    return json_({ ok: false, code: code, message: code === 'server' ? 'Server error' : err.message, extra: err.extra || null, serverVersion: APP_VERSION });
  } finally {
    _inRequest = false;
    listEnd_();
    if (action && action !== 'ping') { tmAdd_('server', action, Date.now() - t0, okFlag, APP_VERSION); tmSave_(); }
    if (_auditBuf.length) { try { withLock_(function () { }, 5000); } catch (x) { console.error('audit not written: ' + x.message); } }
  }
}

/** GET only answers a health ping (no data). */
function doGet() { return json_({ ok: true, app: 'gripper-venues', serverVersion: APP_VERSION }); }

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run fn under the script lock. */
function withLock_(fn, ms) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ms || 20000)) throw new AppError('busy', 'Server is busy, try again');
  tblReset_(false);   // anything read before the lock may be stale
  try { return fn(); } finally { auditFlush_(); lock.releaseLock(); }
}

/** Idempotency: same submission_id + actor returns the stored result instead of acting twice. */
function idemGet_(id, actor) {
  if (!id) return null;
  var r = new Tbl('ADMIN', 'Submissions').findFast('submission_id', id);
  if (!r) return null;
  if (r.actor !== actor) throw new AppError('bad_request', 'submission id in use');
  return JSON.parse(r.result_json);
}
function idemPut_(id, actor, action, result) {
  if (!id) return;
  new Tbl('ADMIN', 'Submissions').insert({ submission_id: id, actor: actor, action: action, result_json: JSON.stringify(result), created_at: CORE.nowIso() });
}
function checkSubmissionId_(id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) throw new AppError('bad_request', 'submissionId must be a UUID');
}

function bootstrap_(b) {
  var me = caller_(b.idToken);
  var c = cfg_();
  if (me.status === 'active') {   // 0.9.1: last_seen at most once an hour (a sheet write on every open was ~0.5–1 s)
    try { var sc = CacheService.getScriptCache(); if (!sc.get('seen_' + me.sub)) { var t = new Tbl('ADMIN', 'Users'), r = t.find('line_user_id', me.sub); if (r) t.update(r, { last_seen_at: CORE.nowIso() }); sc.put('seen_' + me.sub, '1', 3600); } } catch (e) { }
  }
  var h = healthCached_();
  return {
    me: { line_user_id: me.sub, status: me.status, nickname: me.nickname || '', display_name: me.display_name || '', roles: me.roles, projects: me.status === 'active' ? userProjects_(me) : [], grape_dc: me.status === 'active' && attIsDc_(me.sub) },
    config: me.status === 'active' ? publicConfig_(c) : { projects: c.projects.map(function (p) { return { key: p.key, label: p.label }; }) },
    sync: { lastOk: h.last_sync_ok ? h.last_sync_ok.value : '', staleAfterMin: c.staleAfterMin || 45 }
  };
}

function publicConfig_(c) {
  return {
    projects: c.projects, taskTypes: c.taskTypes, statuses: c.statuses, environmentTypes: c.environmentTypes,
    defaultStatus: c.defaultStatus, regionMap: c.regionMap.map(function (r) { return { th: r.th, en: r.en }; }),
    reviewerMention: c.reviewerMention || '', features: ['photo', 'mine', 'needs_info', 'follow_up', 'ping', 'sync_now', 'bulk_users', 'hours', 'capacity', 'att_bulk'].concat(attOn_() ? ['attend'] : []), hereRadiusM: c.hereRadiusM || 200, duplicateRadiusM: c.duplicateRadiusM || 150, minClientVersion: c.minClientVersion || ''
  };
}

/**
 * LINE push notifications (optional). Needs Script Property LINE_MSG_TOKEN = a Messaging API channel access token
 * of a LINE Official Account under the SAME provider as the LIFF login channel (so user IDs match).
 * People only receive pushes after adding that Official Account as a friend. Never blocks the request.
 */
function notify_(subs, text) {
  var token = PropertiesService.getScriptProperties().getProperty('LINE_MSG_TOKEN');
  subs = (subs || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  if (!token || !subs.length || !text) return 0;
  try {
    var reqs = subs.map(function (to) {
      return { url: 'https://api.line.me/v2/bot/message/push', method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + token }, payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }) };
    });
    var res = UrlFetchApp.fetchAll(reqs), bad = res.filter(function (r) { return r.getResponseCode() !== 200; });
    if (bad.length) health_('last_notify_error', { at: CORE.nowIso(), failed: bad.length, code: bad[0].getResponseCode() });
    return res.length - bad.length;
  } catch (e) { try { health_('last_notify_error', { at: CORE.nowIso(), msg: String(e.message).slice(0, 200) }); } catch (x) { } return 0; }
}
function notifyApprovers_(text) { return notifyRole_(/venue_approver|admin/, text); }
/** Push to every active user whose roles match. */
function notifyRole_(roleRe, text) {
  if (!PropertiesService.getScriptProperties().getProperty('LINE_MSG_TOKEN')) return 0;
  var subs = new Tbl('ADMIN', 'Users').filter(function (u) {
    return String(u.status).toLowerCase() === 'active' && roleRe.test(String(u.roles).toLowerCase());
  }).map(function (u) { return u.line_user_id; });
  return notify_(subs, text);
}
/** Link that opens the app (optionally on a tab). Config key appLink overrides the default LIFF link. */
function appLink_(view) {
  var base = cfg_().appLink || 'https://liff.line.me/2011743278-PUti1Jks?p=all';
  return view ? base + (base.indexOf('?') >= 0 ? '&' : '?') + 'view=' + view : base;
}
/**
 * Venues.gs — list, duplicate check, link resolve, submit (add/update).
 *
 * Field ownership (see README "Source of truth"):
 *   Master-owned  -> proposed as a Change, written to the Leads master only on approval:
 *                    name_th, name_en, region, projects, industry, environment_type, op_status, contact,
 *                    address, maps_url, hours ("Opening hours" column; into Notes if the tab has none),
 *                    notes(append), task_types(append), example_tasks(append)
 *   App-owned     -> applied immediately: GPS fields, venue tasks (posture/movement/spot), task catalog
 */

var MASTER_FIELDS = ['name_th', 'name_en', 'region', 'projects', 'industry', 'environment_type', 'op_status', 'contact', 'address', 'maps_url', 'hours', 'capacity'];

/** Public shape sent to the browser. */
function venueOut_(v) {
  return {
    uuid: v.uuid, master_id: v.master_id, name_th: v.name_th, name_en: v.name_en, region: v.region,
    projects: String(v.projects || '').split(',').filter(Boolean), industry: v.industry, environment_type: v.environment_type,
    task_types: v.task_types, op_status: v.op_status, approval_status: v.approval_status, pending: !!v.pending_change,
    lead: v.lead, contact: v.contact, address: v.address, maps_url: v.maps_url, notes: v.notes, hours: v.hours || '', capacity: v.capacity || '',
    lat: v.lat === '' ? null : Number(v.lat), lng: v.lng === '' ? null : Number(v.lng), gps_source: v.gps_source,
    gps_accuracy_m: v.gps_accuracy_m, gps_at: v.gps_at, gps_verified: String(v.gps_verified) === 'TRUE' || v.gps_verified === true,
    in_master: !(String(v.in_master) === 'FALSE' || v.in_master === false), version: Number(v.version) || 1, updated_at: v.updated_at,
    has_photo: !!v.photo_id, photo_at: v.photo_at || '', follow_up_at: String(v.follow_up_at || '').slice(0, 10), follow_up_note: v.follow_up_note || '',
    created_at: v.created_at || ''
  };
}

/** Which venues a user may see. */
function visibleTo_(me, c) {
  var ups = userProjects_(me);
  var regions = {};
  c.projects.forEach(function (p) { if (ups.indexOf(p.key) >= 0) (p.regions || []).forEach(function (r) { regions[r] = 1; }); });
  var managed = c.projects.map(function (p) { return p.key; });
  return function (v) {
    var vp = String(v.projects || '').split(',').filter(Boolean);
    var mine = vp.filter(function (p) { return ups.indexOf(p) >= 0; }).length > 0;
    var unassigned = vp.filter(function (p) { return managed.indexOf(p) >= 0; }).length === 0;
    return mine || (unassigned && regions[v.region]);
  };
}

function listVenues_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var c = cfg_(), see = visibleTo_(me, c), ups = userProjects_(me);
  var approver = hasRole_(me, ROLES.VENUE_APPROVER);
  var L = listCached_();   // 0.3: from the quick cache when nothing changed since the last read
  var venues = L.venues.filter(function (v) {
    if (v.approval_status === 'rejected' && !(approver && b.includeRejected)) return false;
    return see(v);
  });
  var ids = {}; venues.forEach(function (v) { ids[v.uuid] = 1; });
  var tasks = L.tasks.filter(function (t) {
    return ids[t.venue_uuid] && String(t.active) !== 'FALSE' && ups.indexOf(t.project) >= 0;
  }).map(function (t) {
    return { uuid: t.uuid, venue_uuid: t.venue_uuid, project: t.project, task_type: t.task_type, name: t.task_name, posture: t.posture, movement: t.movement, spot: t.spot, version: Number(t.version) || 1 };
  });
  var catalog = L.catalog.filter(function (t) { return String(t.active) !== 'FALSE'; })
    .map(function (t) { return { uuid: t.uuid, task_type: t.task_type, name: t.name, projects: String(t.projects || '').split(',').filter(Boolean) }; });
  var h = healthCached_();
  return { venues: venues.map(venueOut_), tasks: tasks, catalog: catalog, sync: { lastOk: h.last_sync_ok ? h.last_sync_ok.value : '' } };
}

function checkDuplicates_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var p = b.venue || {};
  var cand = CORE.duplicateCandidates({
    uuid: CORE.clean(p.uuid, 40), name_th: CORE.clean(p.name_th, 120), name_en: CORE.clean(p.name_en, 120),
    maps_url: CORE.clean(p.maps_url, 2000), contact: CORE.clean(p.contact, 160), lat: Number(p.lat), lng: Number(p.lng)
  }, new Tbl('DB', 'Venues').filter(function (v) { return v.approval_status !== 'rejected'; }).map(venueOut_), cfg_().duplicateRadiusM || 150);
  return { candidates: cand };
}

function resolveLinkApi_(b) {
  caller_(b.idToken, { needActive: true });
  var url = CORE.clean(b.url, 2000);
  if (!CORE.isSafeUrl(url)) throw new AppError('invalid', 'Only https links are accepted');
  var r = resolveMapUrl_(url);
  return { coords: r.coords, state: r.state, via: r.via };
}

function submissionStatus_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var r = idemGet_(b.submissionId, me.sub);
  return { found: !!r, result: r };
}

/**
 * Add or update a venue.
 * body: { submissionId, venueUuid?, baseVersion?, venue:{...}, tasks:[...], gps?, confirmNotDuplicate? }
 */
function submitVenue_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub);
  if (prior) return prior;

  var c = cfg_(), ups = userProjects_(me);
  var input = b.venue || {};
  input.tasks = b.tasks || [];
  input.gps = b.gps || null;
  var val = CORE.validateVenue(input, {
    projects: ups, taskTypes: c.taskTypes, regions: c.regions, statuses: c.statuses, environmentTypes: c.environmentTypes
  });
  if (!val.ok) throw new AppError('invalid', 'Some fields need fixing', { errors: val.errors });
  var v = val.value;

  var out = withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub);   // a retry that raced us
    if (again) return again;

    var V = new Tbl('DB', 'Venues'), now = CORE.nowIso(), who = me.nickname || me.display_name;
    var venue = b.venueUuid ? V.find('uuid', CORE.clean(b.venueUuid, 40)) : null;
    if (b.venueUuid && !venue) throw new AppError('not_found', 'Venue not found');
    if (venue && venue.approval_status === 'rejected') throw new AppError('invalid', 'This venue was rejected');
    if (venue && Number(b.baseVersion) !== Number(venue.version)) {
      throw new AppError('conflict', 'Someone else changed this venue. Reload and try again.', { current: venueOut_(venue) });
    }

    if (venue) {   // keep project tags this user may not manage (e.g. a Grape-only user editing a Grape+Guava venue)
      String(venue.projects || '').split(',').filter(Boolean).forEach(function (p) {
        if (ups.indexOf(p) < 0 && v.projects.indexOf(p) < 0) v.projects.push(p);
      });
    }

    if (!venue && !b.confirmNotDuplicate) {
      var cand = CORE.duplicateCandidates({ name_th: v.name_th, name_en: v.name_en, maps_url: v.maps_url, contact: v.contact, lat: v.gps && v.gps.lat, lng: v.gps && v.gps.lng },
        V.filter(function (x) { return x.approval_status !== 'rejected'; }).map(venueOut_), c.duplicateRadiusM || 150);
      if (cand.length) return { ok: false, code: 'duplicate', candidates: cand };   // nothing saved, not recorded
    }

    var isNew = !venue;
    if (isNew) {
      venue = V.insert({
        uuid: CORE.uuid(), master_id: '', master_tab: '', approval_status: 'pending_new', pending_change: '',
        name_th: v.name_th, name_en: v.name_en, region: v.region, projects: v.projects.join(','), industry: v.industry,
        environment_type: v.environment_type, task_types: '', example_tasks: '', op_status: v.op_status || c.defaultStatus,
        lead: who, contact: v.contact, address: v.address, maps_url: v.maps_url, notes: v.notes, hours: v.hours, capacity: v.capacity,
        lat: '', lng: '', gps_source: '', gps_accuracy_m: '', gps_at: '', gps_by: '', gps_verified: false,
        link_state: '', link_attempts: 0, link_checked_url: '', in_master: false, master_synced_at: '',
        created_by: me.sub, created_at: now, updated_by: me.sub, updated_at: now, version: 1
      });
      audit_(me.sub, 'venue.create', 'venue', venue.uuid, null, v, 'ok');
    }

    // ---- app-owned: GPS (applied now) ----
    var gpsChanged = false;
    if (v.gps) {
      var before = { lat: venue.lat, lng: venue.lng, source: venue.gps_source };
      var verified = v.gps.source === 'gps' && v.gps.accuracy !== '' && v.gps.accuracy <= (c.verifiedAccuracyM || 100);
      // a phone GPS fix never gets replaced by a less reliable source without the user choosing to
      venue.lat = v.gps.lat; venue.lng = v.gps.lng; venue.gps_source = v.gps.source; venue.gps_accuracy_m = v.gps.accuracy;
      venue.gps_at = now; venue.gps_by = me.sub; venue.gps_verified = verified;
      gpsChanged = true;
      audit_(me.sub, 'venue.gps', 'venue', venue.uuid, before, v.gps, 'ok');
    }

    // ---- app-owned: tasks + catalog (applied now) ----
    var taskRes = saveTasks_(venue, v.tasks, me, now);

    // ---- master-owned: proposal ----
    var proposed = {}, base = {};
    if (isNew) {
      MASTER_FIELDS.forEach(function (f) { proposed[f] = f === 'projects' ? v.projects : v[f]; });
      if (!proposed.op_status) proposed.op_status = c.defaultStatus;
      if (v.notes) proposed.notes_add = v.notes;
    } else {
      MASTER_FIELDS.forEach(function (f) {
        var cur = f === 'projects' ? String(venue.projects || '').split(',').filter(Boolean).sort().join(',') : venue[f];
        var nv = f === 'projects' ? v.projects.slice().sort().join(',') : v[f];
        if (f === 'op_status' && !nv) return;
        if (!CORE.sameVal(cur, nv)) { proposed[f] = f === 'projects' ? v.projects : nv; base[f] = f === 'projects' ? String(venue.projects || '').split(',').filter(Boolean) : venue[f]; }
      });
      if (v.notes && !CORE.sameVal(v.notes, venue.notes)) proposed.notes_add = v.notes;
    }
    if (taskRes.newTypes.length) proposed.task_types_add = taskRes.newTypes;
    if (taskRes.newNames.length) proposed.example_tasks_add = taskRes.newNames;
    if (v.gps && !v.maps_url && !venue.maps_url) proposed.maps_url = 'https://maps.google.com/?q=' + v.gps.lat + ',' + v.gps.lng;

    // ---- app-owned: storefront photo (applied now) ----
    var photoChanged = false;
    if (b.photoId) {
      var pid = CORE.clean(b.photoId, 80);
      if (!isOurPhoto_(pid)) throw new AppError('invalid', 'Photo not found');
      if (pid !== venue.photo_id) { venue.photo_id = pid; venue.photo_at = now; venue.photo_by = me.sub; photoChanged = true; audit_(me.sub, 'venue.photo', 'venue', venue.uuid, null, { photo_id: pid }, 'ok'); }
    }

    var changeId = '', reopened = false;
    if (Object.keys(proposed).length) { var up = upsertChange_(venue, isNew, proposed, base, me, now, b.submissionId); changeId = up.id; reopened = up.reopened; }

    // pending new venues show the proposed values; approved venues keep master values until approval
    var patch = { updated_by: me.sub, updated_at: now, version: (Number(venue.version) || 1) + (isNew ? 0 : 1) };
    if (gpsChanged) { patch.lat = venue.lat; patch.lng = venue.lng; patch.gps_source = venue.gps_source; patch.gps_accuracy_m = venue.gps_accuracy_m; patch.gps_at = venue.gps_at; patch.gps_by = venue.gps_by; patch.gps_verified = venue.gps_verified; }
    if (changeId) patch.pending_change = changeId;
    if (photoChanged) { patch.photo_id = venue.photo_id; patch.photo_at = venue.photo_at; patch.photo_by = venue.photo_by; }
    if (!isNew && venue.approval_status === 'pending_new') {
      MASTER_FIELDS.forEach(function (f) { if (proposed[f] !== undefined) patch[f] = f === 'projects' ? proposed[f].join(',') : proposed[f]; });
    }
    if (taskRes.typesAll && venue.approval_status === 'pending_new') patch.task_types = taskRes.typesAll;
    V.update(venue, patch);

    var result = {
      ok: true, venue: venueOut_(venue), changeId: changeId, isNew: isNew,
      changed: Object.keys(proposed).filter(function (k) { return k.charAt(0) !== '_'; }).concat(gpsChanged ? ['gps'] : []).concat(taskRes.changed ? ['tasks'] : []).concat(photoChanged ? ['photo'] : []),
      tasksAdded: taskRes.added, savedAt: now
    };
    idemPut_(b.submissionId, me.sub, 'submitVenue', result);
    result._notify = changeId ? { isNew: isNew, reopened: reopened, name: v.name_th || v.name_en, region: v.region, by: who } : null;
    return result;
  });
  if (out._notify) {   // only on a fresh save, never on a replayed one
    var nt = out._notify; delete out._notify;
    notifyApprovers_((nt.isNew ? '📍 สถานที่ใหม่รออนุมัติ: ' : nt.reopened ? '🔁 แก้ไขตามที่ขอแล้ว: ' : '✏️ มีการแก้ไขรออนุมัติ: ') + nt.name + (nt.region ? ' (' + nt.region + ')' : '') + ' — โดย ' + nt.by + '\n' + appLink_('review'));
  }
  return out;
}

/** A photo id is accepted only if the file sits in our photo folder. */
function isOurPhoto_(id) {
  try { var f = DriveApp.getFileById(id), it = f.getParents(), folder = photoFolderId_(); while (it.hasNext()) if (it.next().getId() === folder) return true; } catch (e) { }
  return false;
}
function photoFolderId_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) return id;
  id = DriveApp.createFolder('Gripper Venues photos').getId();
  props.setProperty('PHOTO_FOLDER_ID', id);
  return id;
}

/** body: { submissionId, data: base64 JPEG (already resized on the phone) } -> { photoId }. Same submissionId -> same file. */
function uploadPhoto_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var data = String(b.data || '').replace(/^data:image\/\w+;base64,/, '');
  if (!/^[A-Za-z0-9+\/=]+$/.test(data) || data.length > 1400000) throw new AppError('invalid', 'Photo is too large or not an image');
  var bytes = Utilities.base64Decode(data);
  if (bytes.length < 200 || !(bytes[0] === -1 && bytes[1] === -40)) throw new AppError('invalid', 'Photo must be a JPEG');   // FF D8
  var folder = DriveApp.getFolderById(photoFolderId_()), name = b.submissionId + '.jpg';
  var it = folder.getFilesByName(name);
  if (it.hasNext()) return { photoId: it.next().getId() };
  var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
  file.setDescription('Uploaded by ' + (me.nickname || me.sub) + ' via Gripper Venues');
  audit_(me.sub, 'photo.upload', 'photo', file.getId(), null, { bytes: bytes.length }, 'ok');
  return { photoId: file.getId() };
}

/** body: { venueUuid } -> { data: base64 JPEG } for a venue the caller can see. */
function getPhoto_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var v = new Tbl('DB', 'Venues').find('uuid', CORE.clean(b.venueUuid, 40));
  if (!v || !v.photo_id) throw new AppError('not_found', 'No photo');
  if (!hasRole_(me, ROLES.VENUE_APPROVER) && !visibleTo_(me, cfg_())(v)) throw new AppError('forbidden', 'Not your venue');
  var blob = DriveApp.getFileById(v.photo_id).getBlob();
  return { data: Utilities.base64Encode(blob.getBytes()), at: v.photo_at };
}

/** body: { venueUuid, date: 'YYYY-MM-DD' | '', note } — app-owned follow-up reminder, applied at once. */
function setFollowUp_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var date = CORE.clean(b.date, 10), note = CORE.clean(b.note, 200);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError('invalid', 'Date must be YYYY-MM-DD');
  return withLock_(function () {
    var V = new Tbl('DB', 'Venues'), v = V.find('uuid', CORE.clean(b.venueUuid, 40));
    if (!v) throw new AppError('not_found', 'Venue not found');
    if (!hasRole_(me, ROLES.VENUE_APPROVER) && !visibleTo_(me, cfg_())(v)) throw new AppError('forbidden', 'Not your venue');
    var before = { at: v.follow_up_at, note: v.follow_up_note };
    V.update(v, { follow_up_at: date, follow_up_note: date ? note : '', follow_up_by: me.sub, updated_at: CORE.nowIso() });
    audit_(me.sub, 'venue.follow_up', 'venue', v.uuid, before, { at: date, note: note }, 'ok');
    return { venue: venueOut_(v) };
  });
}

/** Staff's own submissions (last 60 days) with review status. */
function mySubmissions_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var nick = me.nickname || '', cutoff = CORE.nowIso(new Date(Date.now() - 60 * 864e5));
  var V = new Tbl('DB', 'Venues');
  var items = new Tbl('DB', 'Changes').filter(function (ch) {
    if (String(ch.created_at) < cutoff) return false;
    if (ch.created_by === me.sub) return true;
    try { return nick && (JSON.parse(ch.proposed_json || '{}')._contributors || []).indexOf(nick) >= 0; } catch (e) { return false; }
  }).map(function (ch) {
    var v = V.find('uuid', ch.venue_uuid);
    return { changeId: ch.uuid, kind: ch.kind, status: ch.status, reason: ch.decision_reason || '', infoNote: ch.info_note || '', infoAt: ch.info_at || '',
      createdAt: ch.created_at, decidedAt: ch.decided_at || '', venue: v ? { uuid: v.uuid, name: v.name_th || v.name_en, master_id: v.master_id, region: v.region, approval_status: v.approval_status } : null };
  }).sort(function (a, z) { return String(z.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 50);
  return { items: items, needsInfo: items.filter(function (x) { return x.status === 'needs_info'; }).length };
}

/** Insert/update/deactivate venue tasks; add new names to the catalog. */
function saveTasks_(venue, tasks, me, now) {
  var T = new Tbl('DB', 'VenueTasks'), C = new Tbl('DB', 'TaskCatalog');
  var existing = T.filter(function (t) { return t.venue_uuid === venue.uuid; });
  var catalog = C.all();
  var out = { newTypes: [], newNames: [], added: [], changed: false, typesAll: '' };
  var masterTypes = String(venue.task_types || ''), masterEx = String(venue.example_tasks || '');

  tasks.forEach(function (t) {
    var cat = null;
    for (var i = 0; i < catalog.length; i++) {
      if (catalog[i].task_type === t.task_type && catalog[i].name_norm === CORE.norm(t.name)) { cat = catalog[i]; break; }
    }
    if (!cat && !t.remove) {
      cat = C.insert({ uuid: CORE.uuid(), task_type: t.task_type, name: t.name, name_norm: CORE.norm(t.name), projects: t.project, active: true, created_by: me.sub, created_at: now });
      audit_(me.sub, 'catalog.add', 'task_catalog', cat.uuid, null, { task_type: t.task_type, name: t.name }, 'ok');
    } else if (cat && String(cat.projects).split(',').indexOf(t.project) < 0) {
      C.update(cat, { projects: String(cat.projects || '').split(',').filter(Boolean).concat([t.project]).join(',') });
    }
    var row = t.uuid ? existing.filter(function (x) { return x.uuid === t.uuid; })[0] : null;
    if (!row) {   // also match by project + name + spot so a resend doesn't duplicate
      row = existing.filter(function (x) { return x.project === t.project && CORE.norm(x.task_name) === CORE.norm(t.name) && CORE.norm(x.spot) === CORE.norm(t.spot) && String(x.active) !== 'FALSE'; })[0] || null;
    }
    if (t.remove) {
      if (row && String(row.active) !== 'FALSE') { T.update(row, { active: false, updated_by: me.sub, updated_at: now, version: (Number(row.version) || 1) + 1 }); out.changed = true; audit_(me.sub, 'task.remove', 'venue_task', row.uuid, row.task_name, null, 'ok'); }
      return;
    }
    var rec = { project: t.project, task_type: t.task_type, task_name: t.name, catalog_uuid: cat.uuid, posture: t.posture, movement: t.movement, spot: t.spot, active: true };
    if (row) {
      var diff = Object.keys(rec).some(function (k) { return !CORE.sameVal(row[k], rec[k]); });
      if (diff) { rec.updated_by = me.sub; rec.updated_at = now; rec.version = (Number(row.version) || 1) + 1; T.update(row, rec); out.changed = true; }
    } else {
      rec.uuid = CORE.uuid(); rec.venue_uuid = venue.uuid; rec.created_by = me.sub; rec.created_at = now; rec.updated_by = me.sub; rec.updated_at = now; rec.version = 1;
      T.insert(rec); out.changed = true; out.added.push(rec.uuid);
    }
    if (CORE.unionList(masterTypes, [t.task_type]) !== masterTypes && out.newTypes.indexOf(t.task_type) < 0) out.newTypes.push(t.task_type);
    if (CORE.appendTasks(masterEx, [t.name]) !== masterEx && out.newNames.indexOf(t.name) < 0) out.newNames.push(t.name);
  });
  var active = T.filter(function (t) { return t.venue_uuid === venue.uuid && String(t.active) !== 'FALSE'; });
  out.typesAll = CORE.unionList(masterTypes, active.map(function (t) { return t.task_type; }));
  if (out.typesAll === masterTypes) out.typesAll = '';
  return out;
}

/** One open change per venue: merge into it if there is one. */
function upsertChange_(venue, isNew, proposed, base, me, now, submissionId) {
  var Ch = new Tbl('DB', 'Changes');
  var open = venue.pending_change ? Ch.find('uuid', venue.pending_change) : null;
  if (open && ['pending', 'failed', 'needs_info'].indexOf(open.status) >= 0) {
    var wasInfo = open.status === 'needs_info';
    var p = JSON.parse(open.proposed_json || '{}'), bs = JSON.parse(open.base_json || '{}');
    Object.keys(proposed).forEach(function (k) {
      if (/_add$/.test(k) && Array.isArray(proposed[k]) && Array.isArray(p[k])) p[k] = p[k].concat(proposed[k].filter(function (x) { return p[k].indexOf(x) < 0; }));
      else if (k === 'notes_add' && p[k]) p[k] = p[k] + '\n' + proposed[k];
      else p[k] = proposed[k];
      if (base[k] !== undefined && bs[k] === undefined) bs[k] = base[k];   // keep the earliest base
    });
    p._contributors = (p._contributors || []).concat([me.nickname || me.sub]).filter(function (x, i, a) { return a.indexOf(x) === i; });
    Ch.update(open, { proposed_json: JSON.stringify(p), base_json: JSON.stringify(bs), status: 'pending', error: '', version: (Number(open.version) || 1) + 1 });
    audit_(me.sub, wasInfo ? 'change.resubmit' : 'change.merge', 'change', open.uuid, null, proposed, 'ok');
    return { id: open.uuid, reopened: wasInfo };
  }
  proposed._contributors = [me.nickname || me.sub];
  var ch = Ch.insert({
    uuid: CORE.uuid(), submission_id: submissionId, venue_uuid: venue.uuid, kind: isNew ? 'new' : 'update',
    proposed_json: JSON.stringify(proposed), base_json: JSON.stringify(base), status: 'pending', decision_reason: '',
    target_master_id: '', target_tab: '', attempts: 0, error: '', created_by: me.sub, created_at: now, decided_by: '', decided_at: '', version: 1
  });
  audit_(me.sub, 'change.create', 'change', ch.uuid, null, proposed, 'ok');
  return { id: ch.uuid, reopened: false };
}
/**
 * Master.gs — read/write the Leads master by header name.
 * Writes happen ONLY from an approval (Approvals.gs) and only to the columns in cfg.master.writableHeaders.
 * Formula cells are never written. If required headers are missing, all writes stop (AppError 'schema').
 */

var FIELD_HEADER = {
  master_id: 'Venue ID', name_th: 'Venue', name_en: 'Venue (English)', region: 'City', projects: 'Projects',
  industry: 'Industry', environment_type: 'Environment type', task_types: 'Task types', op_status: 'Status',
  lead: 'Lead (our side)', contact: 'Venue contact', address: 'Address', maps_url: 'Google Maps',
  example_tasks: 'Example tasks', notes: 'Notes'
};
/** Columns the app uses when a tab has them (no error when missing). */
var OPTIONAL_HEADER = { hours: 'Opening hours' };

function masterCfg_() {
  var c = cfg_().master || {};
  return {
    headerRow: c.headerRow || 4,
    tabs: c.tabs || ['Bangkok', 'UBON', 'SNO'],
    optionalTabs: c.optionalTabs || [],
    writable: (c.writableHeaders || ['Venue ID', 'Venue', 'Venue (English)', 'City', 'Projects', 'Industry', 'Environment type',
      'Task types', 'Status', 'Lead (our side)', 'Venue contact', 'Address', 'Google Maps', 'Example tasks', 'Notes'])
      .concat(Object.keys(OPTIONAL_HEADER).map(function (k) { return OPTIONAL_HEADER[k]; }))
      .concat(capHeaders_(cfg_()).map(function (h) { return h.header; }))
  };
}

/** Read one master tab. Returns { sh, idx:{header:colIndex0}, lastCol, rows:[{row, id, cells:{header:value}, formulas:{header:bool}}], lastIdRow } */
function readMasterTab_(tab) {
  var mc = masterCfg_();
  var sh = ss_('MASTER').getSheetByName(tab);
  if (!sh) throw new AppError('schema', 'Leads master tab "' + tab + '" not found');
  var lastCol = sh.getLastColumn(), lastRow = sh.getLastRow();
  var head = sh.getRange(mc.headerRow, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  var idx = {};
  head.forEach(function (h, i) { if (h && idx[h] === undefined) idx[h] = i; });
  var missing = Object.keys(FIELD_HEADER).map(function (k) { return FIELD_HEADER[k]; }).filter(function (h) { return idx[h] === undefined; });
  if (missing.length) throw new AppError('schema', 'Leads master "' + tab + '" is missing columns: ' + missing.join(', '));
  var out = { tab: tab, sh: sh, idx: idx, head: head, lastCol: lastCol, rows: [], lastIdRow: mc.headerRow };
  var n = lastRow - mc.headerRow;
  if (n > 0) {
    var rng = sh.getRange(mc.headerRow + 1, 1, n, lastCol);
    var vals = rng.getDisplayValues(), forms = rng.getFormulas();
    for (var r = 0; r < n; r++) {
      var id = String(vals[r][idx['Venue ID']] || '').trim();
      if (!id) continue;
      var cells = {}, f = {};
      head.forEach(function (h, i) { if (h) { cells[h] = vals[r][i]; f[h] = !!forms[r][i]; } });
      out.rows.push({ row: mc.headerRow + 1 + r, id: id, cells: cells, formulas: f });
      out.lastIdRow = mc.headerRow + 1 + r;
    }
  }
  return out;
}

function readMasterAll_() {
  var mc = masterCfg_(), book = ss_('MASTER');
  var tabs = mc.tabs.concat(mc.optionalTabs.filter(function (t) { return !!book.getSheetByName(t); }));
  return tabs.map(readMasterTab_);
}

/** Master row -> app field values. */
function masterToFields_(cells) {
  var c = cfg_(), out = {};
  Object.keys(FIELD_HEADER).forEach(function (f) { out[f] = CORE.clean(cells[FIELD_HEADER[f]]); });
  Object.keys(OPTIONAL_HEADER).forEach(function (f) { if (cells[OPTIONAL_HEADER[f]] !== undefined) out[f] = CORE.clean(cells[OPTIONAL_HEADER[f]]); });   // left undefined when the tab has no such column
  var cap = {}, anyCol = false;
  capHeaders_(cfg_()).forEach(function (h) { if (cells[h.header] === undefined) return; anyCol = true; var x = String(cells[h.header]).trim(); if (/^\d{1,3}$/.test(x)) cap[h.key] = Number(x); });
  if (anyCol) out.capacity = CORE.capacity(cap);
  out.projects = projectsFromCell_(out.projects, c);
  if (/^map \(search\)$/i.test(out.maps_url) || !CORE.isSafeUrl(out.maps_url)) out.maps_url = '';
  return out;
}
/** "Grape, Guava, Rose" -> "grape,guava" (managed only) */
function projectsFromCell_(cell, c) {
  var toks = String(cell || '').split(/\s*,\s*/).map(function (t) { return t.toLowerCase(); });
  return c.projects.filter(function (p) { return toks.indexOf(String(p.masterToken || p.label).toLowerCase()) >= 0; })
    .map(function (p) { return p.key; }).join(',');
}
function projectTokens_(keys, c) {
  return c.projects.filter(function (p) { return keys.indexOf(p.key) >= 0; }).map(function (p) { return p.masterToken || p.label; });
}

/** Write a set of {header:value} into a master row, skipping formula cells and non-writable headers. */
function writeMasterCells_(mt, row, values, formulas) {
  var mc = masterCfg_(), written = {};
  Object.keys(values).forEach(function (h) {
    if (mc.writable.indexOf(h) < 0) throw new AppError('config', 'Column not writable: ' + h);
    if (mt.idx[h] === undefined) throw new AppError('schema', 'Missing column ' + h);
    if (formulas && formulas[h]) return;   // never overwrite a formula
    mt.sh.getRange(row, mt.idx[h] + 1).setValue(CORE.sheetSafe(String(values[h])));
    written[h] = values[h];
  });
  return written;
}

/**
 * Append a new venue row after the last row with a Venue ID.
 * Copies the template row (formats, data validation, formulas), then clears its plain values and writes ours.
 */
function appendMasterRow_(mt, values) {
  var mc = masterCfg_();
  var tmpl = mt.lastIdRow > mc.headerRow ? mt.lastIdRow : null;
  var newRow;
  var firstRowFree = !tmpl && mt.sh.getLastRow() >= mc.headerRow + 1 &&
    !String(mt.sh.getRange(mc.headerRow + 1, mt.idx['Venue ID'] + 1).getValue()).trim();
  if (firstRowFree) {
    newRow = mc.headerRow + 1;   // empty template row left by addOtherProvincesTab()
  } else if (tmpl) {
    mt.sh.insertRowAfter(tmpl);
    newRow = tmpl + 1;
    mt.sh.getRange(tmpl, 1, 1, mt.lastCol).copyTo(mt.sh.getRange(newRow, 1, 1, mt.lastCol));
  } else {
    newRow = mc.headerRow + 1;
  }
  var rng = mt.sh.getRange(newRow, 1, 1, mt.lastCol);
  var forms = rng.getFormulas()[0];
  var row = forms.map(function (f) { return f || ''; });
  Object.keys(values).forEach(function (h) {
    if (mc.writable.indexOf(h) < 0) throw new AppError('config', 'Column not writable: ' + h);
    var i = mt.idx[h];
    if (i === undefined) throw new AppError('schema', 'Missing column ' + h);
    if (!forms[i]) row[i] = CORE.sheetSafe(String(values[h]));
  });
  rng.setValues([row]);
  SpreadsheetApp.flush();
  return newRow;
}

function findMasterRow_(id, tabsData) {
  for (var t = 0; t < tabsData.length; t++) {
    for (var r = 0; r < tabsData[t].rows.length; r++) if (tabsData[t].rows[r].id === id) return { mt: tabsData[t], rec: tabsData[t].rows[r] };
  }
  return null;
}

/** 0.4: max people columns: 'Operators allowed (max)' for the venue, '<Project> operators' per project (e.g. 'Guava operators'). */
function capHeaders_(c) {
  return [{ key: 'max', header: 'Operators allowed (max)' }].concat((c.projects || []).map(function (p) { return { key: p.key, header: (p.masterToken || p.label) + ' operators' }; }));
}
/** Master cells for a capacity value, only for columns this tab has. Keys left out of the value are not touched. */
function capCells_(mt, capStr) {
  var w = {}, cap = capStr ? JSON.parse(capStr) : {};
  capHeaders_(cfg_()).forEach(function (h) { if (cap[h.key] !== undefined && mt.idx[h.header] !== undefined) w[h.header] = cap[h.key]; });
  return w;
}
/**
 * Approvals.gs — review queue and approve/reject.
 * Change status: pending -> approving -> approved | failed (retryable) ; pending -> rejected
 */

function contributorsMap_() {
  var m = {};
  new Tbl('ADMIN', 'Users').all().forEach(function (u) { m[u.line_user_id] = u.nickname || u.display_name || 'unknown'; });
  return m;
}

function listReview_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.VENUE_APPROVER });
  var c = cfg_();
  var open = new Tbl('DB', 'Changes').filter(function (x) { return ['pending', 'failed', 'approving', 'needs_info'].indexOf(x.status) >= 0; });
  var V = new Tbl('DB', 'Venues'), T = new Tbl('DB', 'VenueTasks');
  var names = contributorsMap_();
  var tabs = null, masterErr = '';
  try { tabs = readMasterAll_(); } catch (e) { masterErr = e.message; }
  var items = open.map(function (ch) {
    var v = V.find('uuid', ch.venue_uuid);
    var p = JSON.parse(ch.proposed_json || '{}'), base = JSON.parse(ch.base_json || '{}');
    var current = null, conflicts = [];
    if (v && v.master_id && tabs) {
      var hit = findMasterRow_(v.master_id, tabs);
      if (hit) { current = masterToFields_(hit.rec.cells); conflicts = changeConflicts_(p, base, current); }
    }
    return {
      changeId: ch.uuid, kind: ch.kind, status: ch.status, error: ch.error, createdAt: ch.created_at, by: names[ch.created_by] || '',
      contributors: p._contributors || [], venue: v ? venueOut_(v) : null, proposed: p, base: base, current: current, conflicts: conflicts,
      version: Number(ch.version) || 1, infoNote: ch.info_note || '', infoAt: ch.info_at || '',
      tasks: v ? T.filter(function (t) { return t.venue_uuid === v.uuid && String(t.active) !== 'FALSE'; })
        .map(function (t) { return { project: t.project, task_type: t.task_type, name: t.task_name, posture: t.posture, movement: t.movement, spot: t.spot }; }) : [],
      duplicates: v && ch.kind === 'new' ? CORE.duplicateCandidates(venueOut_(v), V.filter(function (x) { return x.approval_status === 'approved'; }).map(venueOut_), c.duplicateRadiusM || 150) : []
    };
  });
  return { items: items, masterError: masterErr, statuses: c.statuses };
}

/** Field conflicts between what the proposer saw (base) and the master now. Projects compare managed tokens only. */
function changeConflicts_(p, base, current) {
  var fields = Object.keys(p).filter(function (k) { return MASTER_FIELDS.indexOf(k) >= 0 && base[k] !== undefined; });
  var out = [];
  fields.forEach(function (f) {
    var b = f === 'projects' ? [].concat(base[f]).sort().join(',') : base[f];
    var cur = f === 'projects' ? String(current.projects).split(',').filter(Boolean).sort().join(',') : current[f];
    if (!CORE.sameVal(b, cur)) out.push({ field: f, base: String(b), current: String(cur) });
  });
  return out;
}

/** body: { submissionId, changeId, decision:'approve'|'reject'|'needs_info', reason?, opStatus?, overwrite? } */
function decideChange_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.VENUE_APPROVER });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub);
  if (prior) return prior;
  var c = cfg_();
  if (b.opStatus && c.statuses.indexOf(b.opStatus) < 0) throw new AppError('invalid', 'Unknown status');
  var reason = CORE.clean(b.reason, 300);
  if (b.decision === 'reject' && !reason) throw new AppError('invalid', 'A reason is required to reject');
  if (b.decision === 'needs_info' && !reason) throw new AppError('invalid', 'Say what information is needed');

  var out = withLock_(function () {
    var Ch = new Tbl('DB', 'Changes'), V = new Tbl('DB', 'Venues');
    var ch = Ch.find('uuid', CORE.clean(b.changeId, 40));
    if (!ch) throw new AppError('not_found', 'Change not found');
    if (ch.status === 'approved' || ch.status === 'rejected') {
      var done = { ok: true, already: ch.status, changeId: ch.uuid };
      idemPut_(b.submissionId, me.sub, 'decideChange', done);
      return done;
    }
    if (b.expectVersion && Number(b.expectVersion) !== Number(ch.version)) {
      throw new AppError('conflict', 'This item changed while you were reviewing. Reload.');
    }
    var v = V.find('uuid', ch.venue_uuid);
    if (!v) throw new AppError('not_found', 'Venue not found');
    var now = CORE.nowIso(), result;

    if (b.decision === 'needs_info') {   // back to the submitter; the venue stays pending
      Ch.update(ch, { status: 'needs_info', info_note: reason, info_at: now, info_by: me.sub, version: (Number(ch.version) || 1) + 1 });
      audit_(me.sub, 'change.needs_info', 'change', ch.uuid, null, { note: reason }, 'ok');
      result = { ok: true, changeId: ch.uuid, status: 'needs_info' };
    } else if (b.decision === 'reject') {
      Ch.update(ch, { status: 'rejected', decision_reason: reason, decided_by: me.sub, decided_at: now });
      V.update(v, ch.kind === 'new'
        ? { approval_status: 'rejected', pending_change: '', updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1 }
        : { pending_change: '', updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1 });
      audit_(me.sub, 'change.reject', 'change', ch.uuid, null, { reason: reason }, 'ok');
      result = { ok: true, changeId: ch.uuid, status: 'rejected' };
    } else if (b.decision === 'approve') {
      try {
        result = approve_(ch, v, b, me, now, c, Ch, V);
      } catch (err) {
        if (err instanceof AppError && (err.code === 'conflict' || err.code === 'duplicate_master')) throw err;   // nothing written
        Ch.update(ch, { status: 'failed', error: String(err.message).slice(0, 500), attempts: (Number(ch.attempts) || 0) + 1 });
        audit_(me.sub, 'change.approve', 'change', ch.uuid, null, null, 'failed: ' + err.message);
        health_('last_approval_error', { at: now, change: ch.uuid, msg: String(err.message).slice(0, 300) });
        throw err;
      }
    } else throw new AppError('invalid', 'decision must be approve, reject or needs_info');

    idemPut_(b.submissionId, me.sub, 'decideChange', result);
    result._notify = { to: ch.created_by, name: v.name_th || v.name_en, masterId: result.masterId || v.master_id || '' };
    return result;
  }, 30000);
  if (out._notify) {
    var nt = out._notify; delete out._notify;
    var msg = out.status === 'approved' ? '✅ อนุมัติแล้ว: ' + nt.name + (nt.masterId ? ' (' + nt.masterId + ')' : '')
      : out.status === 'rejected' ? '❌ ไม่ได้รับอนุมัติ: ' + nt.name + ' — ' + reason
      : out.status === 'needs_info' ? '📝 ขอข้อมูลเพิ่ม: ' + nt.name + ' — ' + reason + '\nเปิดแอป > แท็บ "ของฉัน" เพื่อแก้ไขและส่งใหม่' : '';
    if (msg && nt.to && nt.to !== me.sub) notify_([nt.to], msg);
  }
  return out;
}

function approve_(ch, v, b, me, now, c, Ch, V) {
  var p = JSON.parse(ch.proposed_json || '{}'), base = JSON.parse(ch.base_json || '{}');
  var tabs = readMasterAll_();   // fresh read right before writing
  var managedTokens = c.projects.map(function (x) { return x.masterToken || x.label; });
  var who = me.nickname || me.display_name;
  var noteLine = function (txt) { return '[App ' + now.slice(0, 10) + ' ' + ((p._contributors || [])[0] || '') + '] ' + txt; };
  var status = b.opStatus || p.op_status || '';

  if (ch.kind === 'new') {
    var region = (c.regionMap || []).filter(function (r) { return r.en === v.region; })[0];
    if (!region || !region.tab || !region.prefix) throw new AppError('config', 'No master tab/prefix set for region "' + v.region + '". Ask the admin to set it in RegionMap.');
    var mt = tabs.filter(function (t) { return t.tab === region.tab; })[0];
    if (!mt) throw new AppError('config', 'The Leads master has no "' + region.tab + '" tab yet. Ask the admin to run addOtherProvincesTab() (needs the venue owner\'s OK).');

    // retry after a partial failure: the row may already be there
    var existing = ch.target_master_id ? findMasterRow_(ch.target_master_id, tabs) : null;
    if (existing && CORE.norm(existing.rec.cells['Venue']) === CORE.norm(v.name_th || v.name_en)) {
      return finalizeNew_(ch, v, existing.rec.id, existing.mt.tab, masterToFields_(existing.rec.cells), me, now, Ch, V);
    }
    if (!b.overwrite) {   // same venue already typed into the master by hand?
      var dup = [];
      tabs.forEach(function (t) { t.rows.forEach(function (r) {
        if ((v.name_th && CORE.norm(r.cells['Venue']) === CORE.norm(v.name_th)) || (v.name_en && CORE.norm(r.cells['Venue (English)']) === CORE.norm(v.name_en))) dup.push(r.id);
      }); });
      if (dup.length) throw new AppError('duplicate_master', 'A venue with this name is already in the Leads master: ' + dup.join(', '), { ids: dup });
    }
    var allIds = []; tabs.forEach(function (t) { t.rows.forEach(function (r) { allIds.push(r.id); }); });
    var newId = CORE.nextVenueId(allIds, region.prefix);
    Ch.update(ch, { status: 'approving', target_master_id: newId, target_tab: region.tab, attempts: (Number(ch.attempts) || 0) + 1, error: '' });

    var tasks = new Tbl('DB', 'VenueTasks').filter(function (t) { return t.venue_uuid === v.uuid && String(t.active) !== 'FALSE'; });
    var vals = {};
    vals['Venue ID'] = newId;
    vals['Venue'] = v.name_th || v.name_en;
    vals['Venue (English)'] = v.name_en || '';
    vals['City'] = v.region;
    vals['Projects'] = CORE.mergeProjects('', projectTokens_(String(v.projects).split(',').filter(Boolean), c), managedTokens);
    vals['Industry'] = v.industry || '';
    vals['Environment type'] = v.environment_type || '';
    vals['Task types'] = CORE.unionList('', tasks.map(function (t) { return t.task_type; }));
    vals['Status'] = status || c.defaultStatus;
    vals['Lead (our side)'] = v.lead || '';
    vals['Venue contact'] = v.contact || '';
    vals['Address'] = v.address || '';
    vals['Google Maps'] = v.maps_url || (v.lat !== '' ? 'https://maps.google.com/?q=' + v.lat + ',' + v.lng : '');
    vals['Example tasks'] = CORE.appendTasks('', tasks.map(function (t) { return t.task_name; }));
    vals['Notes'] = p.notes_add ? noteLine(p.notes_add) : '';
    if (v.capacity) Object.assign(vals, capCells_(mt, v.capacity));
    if (v.hours) {
      if (mt.idx['Opening hours'] !== undefined) vals['Opening hours'] = v.hours;
      else vals['Notes'] = (vals['Notes'] ? vals['Notes'] + '\n' : '') + noteLine('Opening hours: ' + v.hours);
    }
    Object.keys(vals).forEach(function (k) { if (vals[k] === '') delete vals[k]; });
    appendMasterRow_(mt, vals);
    audit_(me.sub, 'master.append', 'master_row', newId, null, vals, 'ok');
    var fresh = findMasterRow_(newId, [readMasterTab_(region.tab)]);
    if (!fresh) throw new AppError('server', 'Row written but not found on re-read; retry approval');
    return finalizeNew_(ch, v, newId, region.tab, masterToFields_(fresh.rec.cells), me, now, Ch, V);
  }

  // ---- update an existing master venue ----
  if (!v.master_id) throw new AppError('invalid', 'Venue has no Venue ID');
  var hit = findMasterRow_(v.master_id, tabs);
  if (!hit) throw new AppError('not_in_master', v.master_id + ' is no longer in the Leads master');
  var cur = masterToFields_(hit.rec.cells);
  var confl = changeConflicts_(p, base, cur);
  if (confl.length && !b.overwrite) throw new AppError('conflict', 'The Leads master was edited after this was proposed', { conflicts: confl });

  var cells = hit.rec.cells, w = {}, hoursNote = '';
  MASTER_FIELDS.forEach(function (f) {
    if (p[f] === undefined || f === 'op_status') return;
    if (f === 'projects') w['Projects'] = CORE.mergeProjects(cells['Projects'], projectTokens_(p.projects, c), managedTokens);
    else if (f === 'capacity') Object.assign(w, capCells_(hit.mt, p.capacity));
    else if (f === 'hours') { if (hit.mt.idx['Opening hours'] !== undefined) w['Opening hours'] = p.hours; else hoursNote = p.hours ? 'Opening hours: ' + p.hours : ''; }
    else w[FIELD_HEADER[f]] = p[f];
  });
  if (status) w['Status'] = status;
  if (p.task_types_add) w['Task types'] = CORE.unionList(cells['Task types'], p.task_types_add);
  if (p.example_tasks_add) w['Example tasks'] = CORE.appendTasks(cells['Example tasks'], p.example_tasks_add);
  var addNotes = [p.notes_add, hoursNote].filter(Boolean).map(noteLine).join('\n');
  if (addNotes) w['Notes'] = (cells['Notes'] ? cells['Notes'] + '\n' : '') + addNotes;
  Object.keys(w).forEach(function (h) { if (CORE.sameVal(w[h], cells[h])) delete w[h]; });

  Ch.update(ch, { status: 'approving', target_master_id: v.master_id, target_tab: hit.mt.tab, attempts: (Number(ch.attempts) || 0) + 1, error: '' });
  var before = {}; Object.keys(w).forEach(function (h) { before[h] = cells[h]; });
  var written = writeMasterCells_(hit.mt, hit.rec.row, w, hit.rec.formulas);
  SpreadsheetApp.flush();
  audit_(me.sub, 'master.update', 'master_row', v.master_id, before, written, 'ok');

  var after = masterToFields_(findMasterRow_(v.master_id, [readMasterTab_(hit.mt.tab)]).rec.cells);
  var patch = { pending_change: '', updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1, master_synced_at: now };
  MASTER_FIELDS.concat(['task_types', 'example_tasks', 'notes', 'lead']).forEach(function (f) { patch[f] = after[f] !== undefined ? after[f] : (p[f] !== undefined ? p[f] : v[f]); });
  V.update(v, patch);
  Ch.update(ch, { status: 'approved', decided_by: me.sub, decided_at: now, error: '' });
  audit_(me.sub, 'change.approve', 'change', ch.uuid, null, { master_id: v.master_id }, 'ok');
  return { ok: true, changeId: ch.uuid, status: 'approved', masterId: v.master_id, written: Object.keys(written) };
}

function finalizeNew_(ch, v, newId, tab, fields, me, now, Ch, V) {
  var patch = { master_id: newId, master_tab: tab, approval_status: 'approved', pending_change: '', in_master: true,
    master_synced_at: now, updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1 };
  MASTER_FIELDS.concat(['task_types', 'example_tasks', 'notes', 'lead']).forEach(function (f) { patch[f] = fields[f] !== undefined ? fields[f] : v[f]; });   // hours stays from the app when the tab has no column
  V.update(v, patch);
  Ch.update(ch, { status: 'approved', target_master_id: newId, target_tab: tab, decided_by: me.sub, decided_at: now, error: '' });
  audit_(me.sub, 'change.approve', 'change', ch.uuid, null, { master_id: newId, tab: tab }, 'ok');
  return { ok: true, changeId: ch.uuid, status: 'approved', masterId: newId };
}
/**
 * Sync.gs — every 15 min: copy the Leads master into DB/Venues, resolve Maps links, record health.
 * Never deletes: a venue missing from the master is flagged in_master = FALSE.
 * If the master can't be read or its schema changed, nothing is updated (last good data stays).
 */

function syncJob() {
  tblReset_(true);
  var t0 = Date.now();
  try {
    var tabs = readMasterAll_();   // 0.9.1: the slow read happens before taking the lock (throws on schema change -> nothing written)
    var r = withLock_(function () { return syncMaster_(tabs); }, 20000);
    var links = resolvePendingLinks_(t0);
    health_('last_sync_ok', CORE.nowIso());
    health_('last_sync_stats', { venuesFromMaster: r.seen, added: r.added, updated: r.updated, missing: r.missing, linksResolved: links.resolved, linksFailed: links.failed, ms: Date.now() - t0 });
    health_('sync_error', '');
  } catch (e) {
    health_('sync_error', { at: CORE.nowIso(), msg: String(e.message).slice(0, 300) });
    console.error('sync failed: ' + (e.stack || e));
  }
  try {
    var pend = new Tbl('DB', 'Changes').filter(function (x) { return ['pending', 'failed', 'approving'].indexOf(x.status) >= 0; });
    health_('pending_changes', { pending: pend.filter(function (x) { return x.status === 'pending'; }).length, failed: pend.filter(function (x) { return x.status !== 'pending'; }).length });
    health_('pending_users', new Tbl('ADMIN', 'Users').filter(function (u) { return String(u.status).toLowerCase() === 'requested'; }).length);
  } catch (e2) { }
  listEnd_();
  try { if (attOn_()) attSyncDcs_(true); } catch (e5) { console.warn('DC sync skipped: ' + e5.message); }   // 0.9.1: moved here from the lead tab
  try { if (attOn_() && typeof vfRefresh_ === 'function') vfRefresh_(); } catch (e6) { try { health_('last_vf_error', { at: CORE.nowIso(), msg: String(e6.message).slice(0, 200) }); } catch (x) { } }   // 0.9.3 verified hours for phones
  try { if (attOn_()) { attFillSchedule_(true); attRecompute_(); } } catch (e4) { console.warn('schedule fill skipped: ' + e4.message); }
  try { tmFlush_(); } catch (e3) { console.warn('timings not flushed: ' + e3.message); }
}

/** 0.3: every 5 min in working hours, load the script and its caches so the first person to open the app doesn't wait for a cold start. */
function keepWarm() {
  var h = Number(Utilities.formatDate(new Date(), 'Asia/Bangkok', 'H'));
  if (h < 7 || h >= 21) return;
  cfg_(); listCached_();
  try { if (attOn_()) { attCfg_(); attVenues_(); } } catch (e) { }   // 0.7.1: attendance caches too
}

/** Refresh button: anyone active can pull the latest from the Leads master. At most once a minute for non-admins. */
function syncNowApi_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var cache = CacheService.getScriptCache();
  if (!hasRole_(me, ROLES.ADMIN) && cache.get('sync_recent')) return { skipped: true, health: healthAll_() };
  cache.put('sync_recent', '1', 60);
  syncJob();
  audit_(me.sub, 'sync.manual', 'system', '', null, null, 'ok');
  return { health: healthAll_() };
}

function syncMaster_(tabs) {
  tabs = tabs || readMasterAll_();   // throws on schema change -> nothing written
  var V = new Tbl('DB', 'Venues'), now = CORE.nowIso();
  var byId = {};
  V.all().forEach(function (v) { if (v.master_id) byId[v.master_id] = v; });
  var seen = {}, added = 0, updated = 0, missing = 0, count = 0;
  tabs.forEach(function (mt) {
    mt.rows.forEach(function (r) {
      count++;
      if (seen[r.id]) { console.warn('Duplicate Venue ID in master: ' + r.id); return; }
      seen[r.id] = 1;
      var f = masterToFields_(r.cells);
      var v = byId[r.id];
      if (!v) {
        V.insert({
          uuid: CORE.uuid(), master_id: r.id, master_tab: mt.tab, name_th: f.name_th, name_en: f.name_en, region: f.region,
          projects: f.projects, industry: f.industry, environment_type: f.environment_type, task_types: f.task_types,
          example_tasks: f.example_tasks, op_status: f.op_status, approval_status: 'approved', pending_change: '', lead: f.lead,
          contact: f.contact, address: f.address, maps_url: f.maps_url, notes: f.notes, hours: f.hours || '', capacity: f.capacity || '', lat: '', lng: '', gps_source: '',
          gps_accuracy_m: '', gps_at: '', gps_by: '', gps_verified: false, link_state: '', link_attempts: 0, link_checked_url: '',
          in_master: true, master_synced_at: now, created_by: 'sync', created_at: now, updated_by: 'sync', updated_at: now, version: 1
        });
        added++;
        return;
      }
      var patch = {}, changed = false;
      ['name_th', 'name_en', 'region', 'projects', 'industry', 'environment_type', 'task_types', 'example_tasks', 'op_status', 'lead', 'contact', 'address', 'maps_url', 'notes']
        .forEach(function (k) { if (String(v[k]) !== String(f[k])) { patch[k] = f[k]; changed = true; } });
      if (f.hours !== undefined && String(v.hours || '') !== f.hours) { patch.hours = f.hours; changed = true; }
      if (f.capacity !== undefined && String(v.capacity || '') !== f.capacity) { patch.capacity = f.capacity; changed = true; }
      if (v.master_tab !== mt.tab) { patch.master_tab = mt.tab; changed = true; }
      if (String(v.in_master) === 'FALSE' || v.in_master === false) { patch.in_master = true; changed = true; }
      if (changed) {
        patch.version = (Number(v.version) || 1) + 1; patch.updated_by = 'sync'; patch.updated_at = now; patch.master_synced_at = now;
        V.update(v, patch); updated++;
      }
    });
  });
  V.all().forEach(function (v) {
    if (v.master_id && !seen[v.master_id] && !(String(v.in_master) === 'FALSE' || v.in_master === false)) {
      V.update(v, { in_master: false, updated_by: 'sync', updated_at: now, version: (Number(v.version) || 1) + 1 });
      audit_('sync', 'venue.missing_in_master', 'venue', v.uuid, { master_id: v.master_id }, null, 'flagged');
      missing++;
    }
  });
  return { seen: count, added: added, updated: updated, missing: missing };
}

/** Resolve Maps links for venues with no coordinates. Max N per run, each link at most 3 tries, never re-tried once invalid. */
function resolvePendingLinks_(t0) {
  var V = new Tbl('DB', 'Venues'), resolved = 0, failed = 0, budgetMs = 4 * 60 * 1000;
  var key = function (v) { return v.maps_url || ('address:' + v.address); };
  var todo = V.filter(function (v) {
    if (v.lat !== '') return false;
    var hasLink = v.maps_url && CORE.isSafeUrl(v.maps_url), hasAddr = CORE.clean(v.address).length >= 8;
    if (!hasLink && !hasAddr) return false;
    if (v.link_checked_url === key(v) && Number(v.link_attempts) >= 3) return false;   // 3 tries per link/address, then stop
    return true;
  }).slice(0, 30);
  todo.forEach(function (v) {
    if (Date.now() - t0 > budgetMs) return;
    var attempts = v.link_checked_url === key(v) ? (Number(v.link_attempts) || 0) + 1 : 1;
    var addrText = CORE.clean(v.address) ? [CORE.clean(v.address), v.region, 'Thailand'].join(', ') : '';
    var r = v.maps_url && CORE.isSafeUrl(v.maps_url) ? resolveMapUrl_(v.maps_url, addrText) : (function () { var g = geocodeText_(addrText); return { coords: g, state: g ? 'geocoded' : 'geocode_failed', via: g ? 'address' : '' }; })();
    withLock_(function () {
      var cur = new Tbl('DB', 'Venues').find('uuid', v.uuid);
      if (!cur || cur.lat !== '') return;   // someone captured GPS meanwhile
      var patch = { link_state: r.state, link_attempts: attempts, link_checked_url: key(v) };
      if (r.coords) {
        patch.lat = r.coords.lat; patch.lng = r.coords.lng; patch.gps_source = r.via === 'address' ? 'address' : 'link'; patch.gps_accuracy_m = '';
        patch.gps_at = CORE.nowIso(); patch.gps_by = 'sync'; patch.gps_verified = false; patch.version = (Number(cur.version) || 1) + 1;
        audit_('sync', 'venue.gps', 'venue', cur.uuid, null, { source: patch.gps_source, via: r.via, lat: r.coords.lat, lng: r.coords.lng }, 'ok');
        resolved++;
      } else failed++;
      new Tbl('DB', 'Venues').update(cur, patch);
    }, 20000);
  });
  return { resolved: resolved, failed: failed };
}
/**
 * Maps.gs — turn Google Maps links (and addresses) into coordinates, safely.
 * 1. Coordinates in the URL itself.
 * 2. Follow redirects: only https, only allow-listed Google hosts, at most 5 hops, never fetch a Google web search
 *    page (blocked for scripts). Use coordinates if a hop has them.
 * 3. Otherwise geocode the place text found in the link (q=...), with the built-in Maps geocoder (no key, no cost).
 *    Results that are only district/area level (APPROXIMATE) are rejected so a vague pin can't mislead staff.
 * Returns { coords:{lat,lng}|null, state, via:'url'|'redirect'|'geocode' }.
 */
function resolveMapUrl_(url, fallbackText) {
  var direct = CORE.coordsFromUrl(url);
  if (direct) return { coords: direct, state: 'ok', via: 'url' };
  var cur = url, query = CORE.queryFromUrl(url);
  for (var hop = 0; hop < 5; hop++) {
    if (!CORE.isSafeUrl(cur) || !CORE.isAllowedMapUrl(cur)) break;
    if (/^https:\/\/(www\.)?google\.[a-z.]+\/search/i.test(cur)) break;   // web search: never fetched
    var res;
    try {
      res = UrlFetchApp.fetch(cur, { followRedirects: false, muteHttpExceptions: true, validateHttpsCertificates: true,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GripperVenues/1.0)' } });
    } catch (e) { break; }
    var code = res.getResponseCode();
    if (code >= 300 && code < 400) {
      var h = res.getAllHeaders(), loc = h.Location || h.location;
      if (Array.isArray(loc)) loc = loc[0];
      if (!loc) break;
      if (/^\//.test(loc)) loc = 'https://' + CORE.hostOf(cur) + loc;
      var c1 = CORE.coordsFromUrl(loc);
      if (c1) return { coords: c1, state: 'ok', via: 'redirect' };
      query = CORE.queryFromUrl(loc) || query;
      cur = loc;
      continue;
    }
    if (code === 200) {
      var body = res.getContentText().slice(0, 300000);
      var c2 = CORE.coordsFromUrl((body.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/) || [''])[0]);
      if (c2) return { coords: c2, state: 'ok', via: 'redirect' };
    }
    break;
  }
  var g = query ? geocodeText_(query) : null;
  if (g) return { coords: g, state: 'geocoded', via: 'geocode' };
  if (fallbackText) { g = geocodeText_(fallbackText); if (g) return { coords: g, state: 'geocoded', via: 'address' }; }
  return { coords: null, state: query || fallbackText ? 'geocode_failed' : 'no_coords', via: '' };
}

/** Built-in geocoder, Thailand only, cached 6 h. Returns {lat,lng} or null. */
function geocodeText_(text) {
  text = CORE.clean(text, 250);
  if (!text) return null;
  var cache = CacheService.getScriptCache(), key = 'geo_' + sha256_(text), hit = cache.get(key);
  if (hit) return hit === 'null' ? null : JSON.parse(hit);
  var out = null;
  try {
    var r = Maps.newGeocoder().setRegion('th').setLanguage('th').geocode(text);
    var best = (r && r.results || []).filter(function (x) {
      var lt = x.geometry && x.geometry.location_type;
      var inTh = (x.address_components || []).some(function (a) { return a.short_name === 'TH'; });
      return inTh && lt && lt !== 'APPROXIMATE';
    })[0];
    if (best) {
      var loc = best.geometry.location;
      if (CORE.inThailand(loc.lat, loc.lng)) out = { lat: +loc.lat.toFixed(6), lng: +loc.lng.toFixed(6) };
    }
  } catch (e) { console.warn('geocode failed: ' + e.message); }
  cache.put(key, JSON.stringify(out), 21600);
  return out;
}
/**
 * Admin.gs — staff access (request / approve / disable), backups.
 * Roles: staff, user_approver (activates staff), venue_approver (approves venues), admin (everything, grants roles).
 */

function requestAccess_(b) {
  var me = caller_(b.idToken);
  if (me.status === 'active') return { status: 'active' };
  if (me.status === 'disabled') throw new AppError('forbidden', 'This account is disabled. Contact your supervisor.');
  var nick = CORE.clean(b.nickname, 30);
  if (nick.length < 1) throw new AppError('invalid', 'Nickname required', { errors: [{ field: 'nickname', code: 'required' }] });
  var keys = cfg_().projects.map(function (p) { return p.key; });
  var want = (Array.isArray(b.projects) ? b.projects : []).map(function (p) { return String(p).toLowerCase(); })
    .filter(function (p) { return p === 'all' || keys.indexOf(p) >= 0; });
  var out = withLock_(function () {
    var U = new Tbl('ADMIN', 'Users'), r = U.find('line_user_id', me.sub), now = CORE.nowIso();
    var rec = { display_name: me.display_name, nickname: nick };
    if (r) U.update(r, rec);
    else U.insert({ line_user_id: me.sub, display_name: rec.display_name, nickname: nick, roles: 'staff', projects: '', status: 'requested',
      requested_at: now, decided_by: '', decided_at: '', last_seen_at: now, notes: '' });
    userFlush_(me.sub);
    audit_(me.sub, 'user.request', 'user', me.sub, null, { nickname: nick, projects: want }, 'ok');
    return { status: 'requested', _first: !r };
  });
  if (out._first) {   // tell the people who can approve staff (only on the first request, not on retries)
    notifyRole_(/user_approver|admin/, '🙋 มีคนขอสิทธิ์เข้าใช้งาน Vision Lab Field App: ' + nick + (me.display_name && me.display_name !== nick ? ' (LINE: ' + me.display_name + ')' : '') +
      '\nอนุมัติได้ที่แอป > แท็บ "อนุมัติ"\n' + appLink_('review'));
  }
  delete out._first;
  return out;
}

function listUsers_(b) {
  caller_(b.idToken, { needActive: true, role: ROLES.USER_APPROVER });
  var order = { requested: 0, active: 1, disabled: 2 };
  var rows = new Tbl('ADMIN', 'Users').all().map(function (u) {
    return { line_user_id: u.line_user_id, nickname: u.nickname, display_name: u.display_name, roles: String(u.roles || ''), projects: String(u.projects || ''),
      status: String(u.status || '').toLowerCase(), requested_at: u.requested_at, last_seen_at: u.last_seen_at, notes: u.notes };
  }).sort(function (a, b) { return (order[a.status] || 9) - (order[b.status] || 9) || String(b.requested_at).localeCompare(String(a.requested_at)); });
  return { users: rows };
}

/** body: { submissionId, lineUserId, userAction:'approve'|'disable'|'reactivate'|'update', projects:[...], roles:[...] } */
function decideUser_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.USER_APPROVER });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub);
  if (prior) return prior;
  return withLock_(function () {
    var out = applyUserDecision_(new Tbl('ADMIN', 'Users'), me, b);
    idemPut_(b.submissionId, me.sub, 'decideUser', out);
    return out;
  });
}

/** Bulk save from the staff list. body: { submissionId, items: [{ lineUserId, userAction, roles?, projects? }] } (max 100).
 *  Each item succeeds or fails on its own; results come back in the same order. */
function decideUsers_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.USER_APPROVER });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub);
  if (prior) return prior;
  var items = Array.isArray(b.items) ? b.items.slice(0, 100) : [];
  if (!items.length) throw new AppError('invalid', 'Nothing to save');
  return withLock_(function () {
    var U = new Tbl('ADMIN', 'Users');
    var results = items.map(function (it) {
      try { return applyUserDecision_(U, me, it); }
      catch (e) { return { ok: false, lineUserId: it && it.lineUserId, code: e.code || 'server', message: e.message }; }
    });
    var out = { ok: true, results: results, saved: results.filter(function (r) { return r.ok; }).length };
    idemPut_(b.submissionId, me.sub, 'decideUsers', out);
    return out;
  });
}

/** One staff decision. Call under the lock. */
function applyUserDecision_(U, me, b) {
  var isAdmin = hasRole_(me, ROLES.ADMIN);
  var keys = cfg_().projects.map(function (p) { return p.key; }).concat(['all']);
  var r = U.find('line_user_id', CORE.clean(b.lineUserId, 64));
  if (!r) throw new AppError('not_found', 'User not found');
  var self = r.line_user_id === me.sub;
  if (self && !isAdmin) throw new AppError('forbidden', 'You cannot change your own access');
  var curRoles = String(r.roles || '').toLowerCase().split(/\s*,\s*/).filter(Boolean);
  if (!isAdmin && curRoles.some(function (x) { return x !== ROLES.STAFF; })) throw new AppError('forbidden', 'Only an admin can change approvers');
  var patch = { decided_by: me.sub, decided_at: CORE.nowIso() };
  if (b.projects) {
    var pr = b.projects.map(function (p) { return String(p).toLowerCase(); }).filter(function (p) { return keys.indexOf(p) >= 0; });
    if (pr.length) patch.projects = pr.join(',');
  }
  var act = String(b.userAction || '');
  if (b.roles) {
    var valid = [ROLES.STAFF, ROLES.USER_APPROVER, ROLES.VENUE_APPROVER, ROLES.GRAPE_LEAD, ROLES.GRAPE_APPROVER, ROLES.ADMIN];
    var roles = b.roles.map(function (x) { return String(x).toLowerCase(); }).filter(function (x) { return valid.indexOf(x) >= 0; });
    if (roles.some(function (x) { return x !== ROLES.STAFF; }) && !isAdmin) throw new AppError('forbidden', 'Only an admin can grant approver roles');
    if (roles.indexOf(ROLES.STAFF) < 0) roles.push(ROLES.STAFF);
    if (curRoles.indexOf(ROLES.ADMIN) >= 0 && roles.indexOf(ROLES.ADMIN) < 0) {
      if (self) throw new AppError('forbidden', 'You cannot remove your own admin role');
      if (otherActiveAdmins_(U, r.line_user_id) < 1) throw new AppError('forbidden', 'At least one admin must remain');
    }
    patch.roles = roles.join(',');
  }
  if (act === 'approve' || act === 'reactivate') patch.status = 'active';
  else if (act === 'disable') {
    if (self) throw new AppError('forbidden', 'You cannot disable yourself');
    if (curRoles.indexOf(ROLES.ADMIN) >= 0 && otherActiveAdmins_(U, r.line_user_id) < 1) throw new AppError('forbidden', 'At least one admin must remain');
    patch.status = 'disabled';
  } else if (act !== 'update') throw new AppError('invalid', 'Unknown action');
  if (patch.status === 'active' && !(patch.projects || r.projects)) patch.projects = 'all';   // default: every Project Gripper project
  var before = { status: r.status, roles: r.roles, projects: r.projects };
  U.update(r, patch);
  userFlush_(r.line_user_id);
  audit_(me.sub, 'user.' + act, 'user', r.line_user_id, before, { status: r.status, roles: r.roles, projects: r.projects }, 'ok');
  return { ok: true, lineUserId: r.line_user_id, user: { line_user_id: r.line_user_id, status: r.status, roles: r.roles, projects: r.projects } };
}
function otherActiveAdmins_(U, exceptSub) {
  return U.filter(function (u) { return u.line_user_id !== exceptSub && String(u.status).toLowerCase() === 'active' && /(^|,)\s*admin\s*(,|$)/.test(String(u.roles).toLowerCase()); }).length;
}

/** Daily: copy DB and ADMIN into the backup folder, keep the newest N, prune old idempotency rows. */
function backupJob() {
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('BACKUP_FOLDER_ID');
  if (!folderId) { health_('backup_error', 'BACKUP_FOLDER_ID not set'); return; }
  var folder = DriveApp.getFolderById(folderId), stamp = CORE.nowIso().slice(0, 16).replace(/[:T]/g, '-');
  ['DB_ID', 'ADMIN_ID'].forEach(function (k) {
    DriveApp.getFileById(props.getProperty(k)).makeCopy('backup ' + k.replace('_ID', '') + ' ' + stamp, folder);
  });
  var keep = (cfg_().backupKeep || 14) * 2, files = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (/^backup (DB|ADMIN) /.test(f.getName())) files.push(f); }
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(keep).forEach(function (f) { f.setTrashed(true); });
  pruneSubmissions_(30);
  health_('last_backup_ok', CORE.nowIso());
}

function pruneSubmissions_(days) {
  withLock_(function () {
    var sh = ss_('ADMIN').getSheetByName('Submissions'), n = sh.getLastRow() - 1;
    if (n < 1) return;
    var cutoff = CORE.nowIso(new Date(Date.now() - days * 86400000));
    var vals = sh.getRange(2, 1, n, SCHEMA.ADMIN.Submissions.length).getValues();
    var keepRows = vals.filter(function (r) { return String(r[4]) >= cutoff; });
    if (keepRows.length === vals.length) return;
    sh.getRange(2, 1, n, vals[0].length).clearContent();
    if (keepRows.length) sh.getRange(2, 1, keepRows.length, vals[0].length).setValues(keepRows);
  }, 60000);
}
/**
 * Setup.gs — run once from the Apps Script editor (as the owner account).
 *   1. Set Script Properties: MASTER_ID (use a COPY of the Leads master for testing), LINE_CHANNEL_ID, BACKUP_FOLDER_ID.
 *   2. Run setup(). It creates the DB and ADMIN spreadsheets (if DB_ID / ADMIN_ID are not set), tabs, headers,
 *      plain-text formatting, seed config, and the 15-min sync + daily backup triggers.
 *   3. Deploy > New deployment > Web app: Execute as Me, Who has access: Anyone. Put the URL in web/config.js.
 * Safe to re-run: existing tabs/rows are kept; missing tabs and config keys are added.
 */

var PROVINCES = [
  ['กรุงเทพมหานคร', 'Bangkok', 'Bangkok', 'BKK', 1], ['สมุทรสาคร', 'Samut Sakhon', 'Bangkok', 'BKK', 2],
  ['อุบลราชธานี', 'Ubon Ratchathani', 'UBON', 'UBN', 3], ['สกลนคร', 'Sakon Nakhon', 'SNO', 'SKN', 4],
  ['นนทบุรี', 'Nonthaburi', 'Bangkok', 'BKK', 10], ['ปทุมธานี', 'Pathum Thani', 'Bangkok', 'BKK', 10],
  ['สมุทรปราการ', 'Samut Prakan', 'Bangkok', 'BKK', 10], ['นครปฐม', 'Nakhon Pathom', 'Bangkok', 'BKK', 10],
  ['อำนาจเจริญ', 'Amnat Charoen'], ['อ่างทอง', 'Ang Thong'], ['บึงกาฬ', 'Bueng Kan'], ['บุรีรัมย์', 'Buriram'],
  ['ฉะเชิงเทรา', 'Chachoengsao'], ['ชัยนาท', 'Chai Nat'], ['ชัยภูมิ', 'Chaiyaphum'], ['จันทบุรี', 'Chanthaburi'],
  ['เชียงใหม่', 'Chiang Mai'], ['เชียงราย', 'Chiang Rai'], ['ชลบุรี', 'Chonburi'], ['ชุมพร', 'Chumphon'],
  ['กาฬสินธุ์', 'Kalasin'], ['กำแพงเพชร', 'Kamphaeng Phet'], ['กาญจนบุรี', 'Kanchanaburi'], ['ขอนแก่น', 'Khon Kaen'],
  ['กระบี่', 'Krabi'], ['ลำปาง', 'Lampang'], ['ลำพูน', 'Lamphun'], ['เลย', 'Loei'], ['ลพบุรี', 'Lopburi'],
  ['แม่ฮ่องสอน', 'Mae Hong Son'], ['มหาสารคาม', 'Maha Sarakham'], ['มุกดาหาร', 'Mukdahan'], ['นครนายก', 'Nakhon Nayok'],
  ['นครพนม', 'Nakhon Phanom'], ['นครราชสีมา', 'Nakhon Ratchasima'], ['นครสวรรค์', 'Nakhon Sawan'],
  ['นครศรีธรรมราช', 'Nakhon Si Thammarat'], ['น่าน', 'Nan'], ['นราธิวาส', 'Narathiwat'], ['หนองบัวลำภู', 'Nong Bua Lamphu'],
  ['หนองคาย', 'Nong Khai'], ['ปัตตานี', 'Pattani'], ['พังงา', 'Phang Nga'], ['พัทลุง', 'Phatthalung'], ['พะเยา', 'Phayao'],
  ['เพชรบูรณ์', 'Phetchabun'], ['เพชรบุรี', 'Phetchaburi'], ['พิจิตร', 'Phichit'], ['พิษณุโลก', 'Phitsanulok'],
  ['พระนครศรีอยุธยา', 'Phra Nakhon Si Ayutthaya'], ['แพร่', 'Phrae'], ['ภูเก็ต', 'Phuket'], ['ปราจีนบุรี', 'Prachinburi'],
  ['ประจวบคีรีขันธ์', 'Prachuap Khiri Khan'], ['ระนอง', 'Ranong'], ['ราชบุรี', 'Ratchaburi'], ['ระยอง', 'Rayong'],
  ['ร้อยเอ็ด', 'Roi Et'], ['สระแก้ว', 'Sa Kaeo'], ['สมุทรสงคราม', 'Samut Songkhram'], ['สระบุรี', 'Saraburi'], ['สตูล', 'Satun'],
  ['สิงห์บุรี', 'Sing Buri'], ['ศรีสะเกษ', 'Sisaket'], ['สงขลา', 'Songkhla'], ['สุโขทัย', 'Sukhothai'], ['สุพรรณบุรี', 'Suphan Buri'],
  ['สุราษฎร์ธานี', 'Surat Thani'], ['สุรินทร์', 'Surin'], ['ตาก', 'Tak'], ['ตรัง', 'Trang'], ['ตราด', 'Trat'],
  ['อุดรธานี', 'Udon Thani'], ['อุทัยธานี', 'Uthai Thani'], ['อุตรดิตถ์', 'Uttaradit'], ['ยะลา', 'Yala'], ['ยโสธร', 'Yasothon']
];

var SEED_CONFIG = {
  projects: [
    { key: 'guava', label: 'Guava', masterToken: 'Guava', color: '#1D9E75', regions: ['Bangkok', 'Samut Sakhon', 'Ubon Ratchathani', 'Sakon Nakhon'] },
    { key: 'grape', label: 'Grape', masterToken: 'Grape', color: '#7F77DD', regions: ['Bangkok', 'Samut Sakhon'] },
    { key: 'rose', label: 'Rose', masterToken: 'Rose', color: '#D4537E', regions: ['Bangkok', 'Ubon Ratchathani'] }
  ],
  taskTypes: ['Packing and bagging', 'Labelling', 'Sorting and grading', 'Folding', 'Assembly and fastening', 'Inspection',
    'Cleaning and wiping', 'Stocking and shelving', 'Picking orders', 'Counting and inventory', 'Weighing', 'Checkout', 'Loading and moving'],
  statuses: ['TBC', 'Shortlisted', 'OK to go in', 'Contract pending', 'Scheduled', 'Active', 'Filmed', 'Dropped'],
  environmentTypes: ['Real environment, real task', 'Real environment, staged task'],
  defaultStatus: 'TBC',
  master: { headerRow: 4, tabs: ['Bangkok', 'UBON', 'SNO'], optionalTabs: ['Other provinces'] },
  reviewerMention: '',
  staleAfterMin: 45, hereRadiusM: 200, duplicateRadiusM: 150, verifiedAccuracyM: 100, backupKeep: 14, minClientVersion: ''
};

function setup() {
  tblReset_(true);
  var props = PropertiesService.getScriptProperties();
  ['MASTER_ID', 'LINE_CHANNEL_ID'].forEach(function (k) { if (!props.getProperty(k)) throw new Error('Set Script Property ' + k + ' first'); });
  ['DB', 'ADMIN'].forEach(function (which) {
    var key = which + '_ID';
    if (!props.getProperty(key)) {
      var ss = SpreadsheetApp.create(which === 'DB' ? 'Gripper Venues DB' : 'Gripper Venues ADMIN (restricted)');
      ss.setSpreadsheetTimeZone('Asia/Bangkok');
      props.setProperty(key, ss.getId());
    }
    var book = SpreadsheetApp.openById(props.getProperty(key));
    Object.keys(SCHEMA[which]).forEach(function (tab) {
      var sh = book.getSheetByName(tab) || book.insertSheet(tab);
      var cols = SCHEMA[which][tab];
      if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');   // plain text: no date/number auto-conversion
      if (which === 'DB') {
        var prot = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || sh.protect();
        prot.setDescription('Written by the Gripper Venues app. Edit venues in the app, not here.').setWarningOnly(true);
      }
    });
    var s1 = book.getSheetByName('Sheet1'); if (s1 && book.getSheets().length > 1) book.deleteSheet(s1);
  });
  _ssCache = {};
  var C = new Tbl('ADMIN', 'Config'), have = {};
  C.all().forEach(function (r) { have[r.key] = 1; });
  Object.keys(SEED_CONFIG).forEach(function (k) { if (!have[k]) C.insert({ key: k, value: JSON.stringify(SEED_CONFIG[k]), notes: '' }); });
  var R = new Tbl('ADMIN', 'RegionMap');
  if (!R.all().length) PROVINCES.forEach(function (p) { R.insert({ province_th: p[0], province_en: p[1], master_tab: p[2] || 'Other provinces', id_prefix: p[3] || 'OTH', sort: p[4] || 50 }); });
  cfgFlush_();

  ScriptApp.getProjectTriggers().forEach(function (t) { if (['syncJob', 'backupJob'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncJob').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('backupJob').timeBased().atHour(2).everyDays(1).inTimezone('Asia/Bangkok').create();
  Logger.log('DB: ' + props.getProperty('DB_ID') + '\nADMIN: ' + props.getProperty('ADMIN_ID'));
}

/** After you open the app once (your row appears in ADMIN/Users as "requested"), run this with your nickname to make yourself admin. */
function makeAdmin(nickname) {
  var U = new Tbl('ADMIN', 'Users'), r = U.filter(function (u) { return u.nickname === nickname; })[0];
  if (!r) throw new Error('No user with nickname ' + nickname);
  U.update(r, { status: 'active', roles: 'admin,staff', projects: 'all', decided_by: 'setup', decided_at: CORE.nowIso() });
  userFlush_(r.line_user_id);
  audit_('setup', 'user.make_admin', 'user', r.line_user_id, null, { nickname: nickname }, 'ok');
}

/**
 * Adds an "Other provinces" tab to the Leads master (for venues outside Bangkok area / Ubon / Sakon), copying the
 * SNO tab's layout: title rows, header row, formats and validation, no venue rows. Run on the TEST COPY first;
 * on the real master only with the venue owner's OK. Safe to re-run (does nothing if the tab exists).
 */
function addOtherProvincesTab() {
  var book = ss_('MASTER');
  if (book.getSheetByName('Other provinces')) return 'exists';
  var src = book.getSheetByName('SNO');
  var sh = src.copyTo(book).setName('Other provinces');
  var head = masterCfg_().headerRow, last = sh.getLastRow();
  if (last > head + 1) sh.deleteRows(head + 2, last - head - 1);   // keep one template row (formulas/format) ...
  if (last > head) {                                               // ... but clear its plain values
    var rng = sh.getRange(head + 1, 1, 1, sh.getLastColumn()), f = rng.getFormulas()[0];
    rng.setValues([f.map(function (x) { return x || ''; })]);
  }
  sh.getRange(1, 1).setValue('Other provinces venues');
  audit_('setup', 'master.add_tab', 'master_tab', 'Other provinces', null, null, 'ok');
  return 'created';
}

/** Run from the editor after setting LINE_MSG_TOKEN: sends a test message to every venue approver / admin. Returns how many got it. */
function testNotify() {
  var n = notifyApprovers_('✅ ทดสอบการแจ้งเตือน Vision Lab Field App — ถ้าเห็นข้อความนี้ แปลว่าตั้งค่าเรียบร้อยแล้ว');
  Logger.log('sent to ' + n + ' approver(s); check ADMIN > Health > last_notify_error if 0');
  return n;
}

/** Run once after deploying (0.3, again for 0.7.1): keep-warm every 5 min (07:00–21:00 Bangkok) + summary refresh every minute after decisions. */
function installSpeedTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['keepWarm', 'attRecomputeJob'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('keepWarm').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('attRecomputeJob').timeBased().everyMinutes(1).create();
  Logger.log('keepWarm + attRecomputeJob triggers installed');
}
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
/**
 * Bot.gs — Vision Lab OA (Basic plan, Mind's provider) posts to LINE groups.
 *
 * Shared with Mind's Guava bot: the OA's webhook points here, and every event is forwarded unchanged to her script
 * (Script Property VL_FORWARD_URL) first, so her bot keeps working. Apps Script cannot read request headers, so
 * neither script can check LINE's signature; we therefore trust a group only after LINE confirms the bot is in it.
 *
 * Script Properties: VL_CHANNEL_ID, VL_CHANNEL_SECRET (OA Manager → Settings → Messaging API), VL_FORWARD_URL.
 * Token: a 15-min stateless token from the channel ID + secret (does not touch Mind's long-lived token).
 * Groups: saved on join (VL_GROUPS). Which is which goes by name (Settings vlStaffGroup / vlLeadsGroup, part of the name).
 *
 * Posts (each once a day, from the 1-min attRecomputeJob trigger; never after 23:00):
 *   vlRemindHm (20:00) → staff group: EOD reminder, only if someone has a check-in without EOD today.
 *   vlPostHm   (21:00) → staff group: today's filmed hours + this week's leaderboard (no names of problems).
 *                      → leads group: named list (no check-in, no EOD, late, far) + travel waiting for approval.
 */
ATT_DEFAULTS.vlEnabled = true;
ATT_DEFAULTS.vlRemindHm = '20:00';
ATT_DEFAULTS.vlPostHm = '21:00';
ATT_DEFAULTS.vlStopHm = '23:00';
ATT_DEFAULTS.vlStaffGroup = 'Staff (Adecco)';
ATT_DEFAULTS.vlLeadsGroup = 'ร้านตามสั่ง';   // the bot cannot stay in that group (18 Dec): leads get the 21:00 list privately instead
ATT_DEFAULTS.vlLeadsVia = 'private';    // 'private' = Gripper Venues Alert (THORANGE, free plan) to every active grape_lead; 'group' = Vision Lab in vlLeadsGroup
ATT_DEFAULTS.vlLeadsOkMsg = false;      // send the ✅ 'nothing to check' line too (costs 1 message per lead per day)

var VL = {
  props: function () { return PropertiesService.getScriptProperties(); },
  groups: function () { try { return JSON.parse(VL.props().getProperty('VL_GROUPS') || '{}'); } catch (e) { return {}; } },
  /** -> group id whose saved name contains `part` (or '') */
  groupFor: function (part) {
    var g = VL.groups(), ids = Object.keys(g).filter(function (id) { return part && String(g[id].name || '').indexOf(part) >= 0; });
    return ids.length === 1 ? ids[0] : '';
  },
  token: function () {
    var c = CacheService.getScriptCache(), t = c.get('vl_token');
    if (t) return t;
    var P = VL.props(), id = P.getProperty('VL_CHANNEL_ID'), sec = P.getProperty('VL_CHANNEL_SECRET');
    if (!id || !sec) throw new AppError('setup', 'VL_CHANNEL_ID / VL_CHANNEL_SECRET not set');
    var r = UrlFetchApp.fetch('https://api.line.me/oauth2/v3/token', { method: 'post', muteHttpExceptions: true,
      payload: { grant_type: 'client_credentials', client_id: id, client_secret: sec } });
    if (r.getResponseCode() !== 200) throw new AppError('setup', 'VL token ' + r.getResponseCode() + ' ' + String(r.getContentText()).slice(0, 200));
    var o = JSON.parse(r.getContentText());
    c.put('vl_token', o.access_token, Math.max(60, Math.min(780, (o.expires_in || 900) - 120)));
    return o.access_token;
  },
  api: function (method, path, body, retryKey) {
    var o = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + VL.token() } };
    if (body) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
    if (retryKey) o.headers['X-Line-Retry-Key'] = retryKey;
    var r = UrlFetchApp.fetch('https://api.line.me' + path, o);
    return { code: r.getResponseCode(), body: r.getContentText() };
  },
  /** Push one text to a group. retryKey makes LINE drop a duplicate (409) if the same post is retried. */
  push: function (groupId, text, retryKey) {
    var r = VL.api('post', '/v2/bot/message/push', { to: groupId, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }, retryKey);
    if (r.code !== 200 && r.code !== 409) { health_('last_vl_error', { at: CORE.nowIso(), code: r.code, body: r.body.slice(0, 200) }); return false; }
    return true;
  },
  /** Group name from LINE (also proves the bot is in it). Cached 6 h. '' if not a member / unknown. */
  groupName: function (gid) {
    if (!/^C[0-9a-f]{32}$/.test(String(gid))) return '';
    var c = CacheService.getScriptCache(), k = 'vl_gn_' + gid, hit = c.get(k);
    if (hit !== null && hit !== undefined) return hit;
    var r = VL.api('get', '/v2/bot/group/' + gid + '/summary'), nm = '';
    if (r.code === 200) { try { nm = String(JSON.parse(r.body).groupName || '').slice(0, 100); } catch (x) { } }
    if (r.code === 200 || r.code === 404 || r.code === 403) c.put(k, nm, 21600);
    return nm;
  }
};

/** doPost entry for LINE webhook bodies ({ destination, events }). Always 200.
 *  Events from our Grape groups (name matches vlStaffGroup / vlLeadsGroup) stay here; everything else is forwarded to Mind's
 *  script (VL_FORWARD_URL), so her bot never sees our groups (it left ร้านตามสั่ง on join and answered "สรุป" in the staff group). */
function vlWebhook_(e) {
  var body = null, ours = [], rest = [];
  try { body = JSON.parse(e.postData.contents); } catch (x) { }
  try {
    var cfg = attCfg_(), parts = [cfg.vlStaffGroup, cfg.vlLeadsGroup].filter(Boolean), known = VL.groups(), changed = false, seen = {};
    var isOurs = function (gid) {
      if (!gid) return false;
      if (seen.hasOwnProperty(gid)) return seen[gid];
      var nm = known[gid] ? known[gid].name : VL.groupName(gid);
      return (seen[gid] = !!nm && parts.some(function (p) { return nm.indexOf(p) >= 0; }));
    };
    (body && body.events || []).slice(0, 50).forEach(function (ev) {
      var src = ev.source || {}, gid = src.type === 'group' ? src.groupId : '';
      if (!isOurs(gid)) { rest.push(ev); return; }
      ours.push(ev);
      if (ev.type === 'leave') { if (known[gid]) { delete known[gid]; changed = true; } }
      else if (!known[gid]) { var nm = VL.groupName(gid); if (nm) { known[gid] = { name: nm, at: CORE.nowIso() }; changed = true; } }
    });
    if (changed) VL.props().setProperty('VL_GROUPS', JSON.stringify(known));
  } catch (x) { rest = body && body.events || []; ours = []; try { health_('last_vl_error', { at: CORE.nowIso(), msg: String(x.message).slice(0, 200) }); } catch (y) { } }
  var fwd = VL.props().getProperty('VL_FORWARD_URL');
  if (fwd && (!body || rest.length || !ours.length)) {   // nothing of ours (incl. empty verify calls) → forward untouched
    var payload = !body || !ours.length ? e.postData.contents : JSON.stringify({ destination: body.destination, events: rest });
    try { UrlFetchApp.fetch(fwd, { method: 'post', contentType: 'application/json', payload: payload, followRedirects: false, muteHttpExceptions: true }); }
    catch (x) { try { health_('last_vl_forward_error', { at: CORE.nowIso(), msg: String(x.message).slice(0, 200) }); } catch (y) { } }
  }
  return json_({ ok: true });
}
function isLineWebhook_(body) { return body && typeof body === 'object' && Array.isArray(body.events) && typeof body.destination === 'string'; }

// ---------------- message text ----------------
var VL_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'], VL_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
function vlDay_(date, withDow) { var d = ATTC.dow(date), m = Number(date.slice(5, 7)) - 1, n = Number(date.slice(8, 10)); return (withDow ? VL_DAYS[d] + ' ' : '') + n + ' ' + VL_MON[m]; }
function vlH_(h) { return (Math.round(h * 10) / 10).toFixed(1) + ' ชม.'; }
function vlDist_(m) { return m >= 1000 ? (Math.round(m / 100) / 10) + ' กม.' : Math.round(m) + ' ม.'; }

/** Build the three posts for `date` (default today). -> { date, remind: text|'', staff: text|'', leads: text|'' } */
function vlBuild_(date) {
  var all = attCalcAll_({ closeToday: true }), cfg = all.cfg;
  date = date || all.today;
  var dcs = {}; attTbl_('DCs').all().forEach(function (d) { dcs[d.employee_id] = d; });
  var eods = {}; attTbl_('EODs').all().forEach(function (e) { eods[e.session_id] = e; });
  // 0.9.13: internal staff are in the summary only for what they chose to post in the group (Benz 29 Dec)
  var sess = attTbl_('Sessions').all().filter(function (s) { return s.status !== 'replaced' && s.mode !== 'practice' && String((dcs[s.employee_id] || {}).project_id).toUpperCase() !== 'TEST'
    && (!attIsInternal_(dcs[s.employee_id]) || attIsPosted_(s) || attIsPosted_(eods[s.session_id])); });
  var sById = {}; sess.forEach(function (s) { sById[s.session_id] = s; });
  var name = function (id) { return dcName_(dcs[id]) || id; };
  // filmed hours per DC per day (lead-corrected hours count)
  var hrs = {}, today = { in: {}, open: {}, done: {} };
  sess.forEach(function (s) {
    var d = wd_(s.work_date), e = eods[s.session_id];
    if (e) { var k = s.employee_id + '|' + d; hrs[k] = (hrs[k] || 0) + (attEodHrs_(e) || 0); }
    if (d === date) { today.in[s.employee_id] = 1; if (e) today.done[s.employee_id] = 1; else today.open[s.employee_id] = 1; }
  });
  var openIds = Object.keys(today.open), inIds = Object.keys(today.in);
  // ① reminder
  var remind = openIds.length ? ['⏰ แจ้งเตือนส่ง EOD ค่ะ', '', 'ใครที่ยังไม่ได้กด “เลิกงาน” และส่ง EOD รบกวนดำเนินการให้เรียบร้อยภายในวันนี้นะคะ 🙏', '',
    '👉 กดเมนู “ส่ง EOD” ในแชท Vision Lab หรือเข้าผ่านลิงก์ในประกาศกลุ่มได้เลยค่ะ'].join('\n') : '';
  // ② staff summary
  var rowsToday = all.rows.filter(function (x) { return x.date === date && !attIsInternal_(x.dc) && String(x.dc.project_id).toUpperCase() !== 'TEST'; });
  var expected = rowsToday.filter(function (x) { return x.r.status === 'worked' || x.r.status === 'absent'; }).length;
  var dayTotal = 0; inIds.forEach(function (id) { dayTotal += hrs[id + '|' + date] || 0; });
  // week = Mon–Sat (Benz, 18 Dec); on Sunday (OT) the board shows the Mon–Sat just finished
  var dow = ATTC.dow(date), monday = ATTC.addDays(date, -((dow + 6) % 7)), weekEnd = ATTC.addDays(monday, 5), week = {}, weekTotal = 0, weekPeople = {};
  var gone = function (id) { var d = dcs[id]; return !d || /left|resign|withdraw/i.test(String(d.hr_status || '')) || (wd_(d.last_day) && wd_(d.last_day) < date); };
  Object.keys(hrs).forEach(function (k) {
    var p = k.split('|'), id = p[0], d = p[1];
    if (d < monday || d > weekEnd || d > date) return;
    weekTotal += hrs[k]; weekPeople[id] = 1;
    if (!attIsSup_(dcs[id]) && !attIsInternal_(dcs[id]) && !gone(id)) week[id] = (week[id] || 0) + hrs[k];   // supervisors (team cameras) and people who left: in totals, not ranked
  });
  var rank = Object.keys(week).sort(function (a, b) { return week[b] - week[a] || name(a).localeCompare(name(b)); });
  var medal = ['🥇', '🥈', '🥉'];
  // 0.9.15: Benz's wording (29 Dec) — each person's hours today next to the week; "–" = no EOD today
  var wEnd = date < weekEnd ? date : weekEnd, dNum = function (x) { return Number(x.slice(8, 10)); };
  var range = monday === wEnd ? vlDay_(monday) : monday.slice(0, 7) === wEnd.slice(0, 7) ? dNum(monday) + '–' + vlDay_(wEnd) : vlDay_(monday) + ' – ' + vlDay_(wEnd);
  var tgt = Number(cfg.vlTargetH) || 5, doneN = Object.keys(today.done).filter(function (id) { return !today.open[id]; }).length;
  var dcIn = inIds.filter(function (id) { return !attIsSup_(dcs[id]) && !attIsInternal_(dcs[id]); });
  var allMet = dcIn.length && dcIn.every(function (id) { return today.done[id] && !today.open[id] && (hrs[id + '|' + date] || 0) >= tgt - 0.01; });
  var todayH = function (id) { return today.done[id] && !today.open[id] ? vlH_(hrs[id + '|' + date] || 0) : '–'; };
  var staff = inIds.length ? ['📊 สรุปยอดถ่าย ' + vlDay_(date, true),
    'วันนี้ทีม Grape ถ่ายได้ ' + vlH_(dayTotal) + ' จาก ' + inIds.length + ' คน',
    '✅ เข้างาน ' + inIds.length + '/' + Math.max(expected, inIds.length) + ' คน · ส่ง EOD ' + doneN + '/' + inIds.length + ' คน',
    '', '🏆 อันดับยอดถ่ายสะสมประจำสัปดาห์ (' + range + ')']
    .concat(rank.map(function (id, i) { return (medal[i] || (i + 1) + '.') + ' ' + name(id) + ' ' + vlH_(week[id]) + ' · วันนี้ ' + todayH(id); }))
    .concat(['📈 ยอดสะสมสัปดาห์นี้ ' + vlH_(weekTotal) + ' จาก ' + Object.keys(weekPeople).length + ' คน',
      allMet ? 'วันนี้ทุกคนถ่ายได้ตามเป้าหมาย ' + tgt + ' ชม. ครบทุกคน ขอบคุณทุกคนมากครับ' : 'ขอบคุณทุกคนมากครับ 🙏']).join('\n') : '';
  // ③ leads
  var absent = [], noEod = [], late = [], far = [];
  rowsToday.forEach(function (x) {
    var r = x.r, n = name(x.dc.employee_id), open = r.items.filter(function (i) { return i.open; });
    if (open.some(function (i) { return i.type === 'absent'; })) absent.push(n);
    if (open.some(function (i) { return i.type === 'missing_eod'; })) noEod.push(n);
    if (open.some(function (i) { return i.type === 'late'; })) late.push(n + ' (' + r.lateMin + ' นาที)');
    open.filter(function (i) { return i.type === 'far_first'; }).forEach(function (i) { var s = sById[i.session], dm = s && s.distance_m !== '' ? Number(s.distance_m) : null; far.push(n + (dm != null && isFinite(dm) ? ' (' + vlDist_(dm) + ')' : '')); });
  });
  var travel = {}; all.rows.forEach(function (x) { if (x.date < date && x.r.travel === 'Pending' && !attIsInternal_(x.dc)) travel[x.dc.employee_id] = 1; });
  var nTravel = Object.keys(travel).length, any = absent.length || noEod.length || late.length || far.length || nTravel;
  var leads = !inIds.length && !any ? '' : !any ? '✅ Grape · ' + vlDay_(date, true) + ' · ไม่มีเรื่องต้องตรวจค่ะ' : ['🔔 Grape · ' + vlDay_(date, true) + ' · เรื่องที่ต้องตรวจ']
    .concat(absent.length ? ['❌ ไม่เข้างาน: ' + absent.join(', ')] : [])
    .concat(noEod.length ? ['📝 ยังไม่ส่ง EOD: ' + noEod.join(', ')] : [])
    .concat(late.length ? ['⏱ เข้างานสาย: ' + late.join(', ')] : [])
    .concat(far.length ? ['📍 ห่างร้านเกิน ' + (cfg.gpsRadiusM || 200) + ' ม.: ' + far.join(', ')] : [])
    .concat(nTravel ? ['🚗 รออนุมัติค่าเดินทาง: ' + nTravel + ' คน'] : [])
    .concat(['👉 ดูทั้งหมดในแอป: ' + (cfg.vlLeadsLink || 'https://liff.line.me/2011743278-PUti1Jks?p=grape')]).join('\n');
  return { date: date, remind: remind, staff: staff, leads: leads };
}

/** Called every minute (attRecomputeJob). Sends each post once per day; nothing before its time or after vlStopHm. */
function vlTick_() {
  var cfg = attCfg_();
  if (cfg.vlEnabled === false || String(cfg.vlEnabled).toUpperCase() === 'FALSE') return 0;
  var P = VL.props();
  if (!P.getProperty('VL_CHANNEL_ID')) return 0;
  var now = Date.now(), today = ATT.bkkDate(now), hm = ATTC.hm(now);
  if (hm < (cfg.vlRemindHm || '20:00') || hm >= (cfg.vlStopHm || '23:00')) return 0;
  var staffG = VL.groupFor(cfg.vlStaffGroup), priv = cfg.vlLeadsVia !== 'group', leadsG = priv ? '' : VL.groupFor(cfg.vlLeadsGroup);
  var leadsOn = priv ? !!P.getProperty('LINE_MSG_TOKEN') : !!leadsG;
  if (!staffG && !leadsOn) return 0;
  // 0.9.1: the lock is held only to claim / record (milliseconds). Building the posts (reads every sheet) and sending to LINE
  // happen outside it, so check-ins and EODs are never blocked ("Server is busy") at 20:00 / 21:00.
  var read = function () { var s = {}; try { s = JSON.parse(P.getProperty('VL_SENT') || '{}'); } catch (e) { } return s.date === today ? s : { date: today }; };
  var claimed = withLock_(function () {
    var sent = read(), due = [], stale = function (v) { return /^claim:/.test(String(v || '')) && now - Number(String(v).slice(6)) > 10 * 60000; };
    var free = function (k) { return !sent[k] || stale(sent[k]); };
    if (free('remind') && staffG) due.push('remind');
    if (hm >= (cfg.vlPostHm || '21:00')) { if (free('staff') && staffG) due.push('staff'); if (free('leads') && leadsOn) due.push('leads'); }
    due.forEach(function (k) { sent[k] = 'claim:' + now; });
    if (due.length) P.setProperty('VL_SENT', JSON.stringify(sent));
    return due;
  }, 10000);
  if (!claimed.length) return 0;
  var m = null, res = {}, n = 0;
  try {
    m = vlBuild_(today);
    claimed.forEach(function (k) {
      var txt = m[k];
      if (k === 'leads' && txt && /^✅/.test(txt) && !(cfg.vlLeadsOkMsg === true || String(cfg.vlLeadsOkMsg).toUpperCase() === 'TRUE')) txt = '';
      var ok = !txt || (k === 'leads' && priv ? notifyRole_(/grape_lead/, txt) > 0 : VL.push(k === 'leads' ? leadsG : staffG, txt, vlRetryKey_(today, k)));
      res[k] = ok ? (txt ? CORE.nowIso() : 'skip') : '';
      if (ok && txt) n++;
    });
  } finally {
    withLock_(function () {   // record results; a failed or unbuilt post is released so the next minute retries it
      var sent = read();
      claimed.forEach(function (k) { if (res[k]) sent[k] = res[k]; else delete sent[k]; });
      P.setProperty('VL_SENT', JSON.stringify(sent));
    }, 20000);
  }
  return n;
}
/** Same uuid-shaped key for the same day + post, so a retried push is dropped by LINE. */
function vlRetryKey_(date, kind) {
  var h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'vl|' + date + '|' + kind).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
}

// ---------------- run by hand from the editor ----------------
/** Log the three posts for today without sending. */
function vlPreview() { var m = vlBuild_(); Logger.log(JSON.stringify({ groups: VL.groups(), remind: m.remind, staff: m.staff, leads: m.leads }, null, 1)); return m; }
/** Send a one-line test to the leads group only. */
function vlTestLeads() { return notifyRole_(/grape_lead/, '🧪 ทดสอบระบบแจ้งเตือน Grape · ทุกคืน 21:00 จะส่งรายชื่อที่ต้องตรวจมาทางแชทนี้ค่ะ'); }
/** Run once from the editor (0.9.2): forget groups the bot is not used in (e.g. the stray "Chua Grp x VL (G)"). Keeps the staff / leads groups. */
function vlForgetOtherGroups() {
  var cfg = attCfg_(), keep = [cfg.vlStaffGroup, cfg.vlLeadsGroup].filter(Boolean).map(String), G = VL.groups(), out = {}, gone = [];
  Object.keys(G).forEach(function (id) { var nm = String(G[id] && G[id].name || ''); if (keep.some(function (k) { return nm.indexOf(k) >= 0; })) out[id] = G[id]; else gone.push(nm); });
  VL.props().setProperty('VL_GROUPS', JSON.stringify(out));
  Logger.log('kept ' + Object.keys(out).length + ', removed: ' + gone.join(', '));
  return gone;
}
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
 *   Staff group  → team total only.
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
    return ['📹 ชั่วโมงวิดีโอที่ยืนยันแล้ว · ' + vlDay_(s.date, true),
      'รวมทีม ' + vlH1_(s.team.vh) + ' / EOD ' + vlH1_(s.team.eod) + ' ชม.' + VF.pct(s.team.vh, s.team.eod) + (s.team.waiting ? ' · รออัปโหลด ' + s.team.waiting + ' กล้อง' : ''),
      'ดูของตัวเองได้ในแอป หน้าลงเวลา'].join('\n');
  },
  leadsText: function (s) {
    var L = ['📹 ชั่วโมงวิดีโอยืนยัน · ' + vlDay_(s.date, true)];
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
/**
 * EodEdit.gs — a DC fixes their own EOD (0.9.12, Benz 26 Dec 2026).
 * Allowed until 23:59 (Bangkok) of the EOD's work day, at most 3 times (Settings eodEditUntil / eodEditMax).
 * Not once a lead has corrected it (fixed_*). The first edit keeps the DC's original numbers in orig_json.
 * Camera hours and Task cycles rows of that EOD are rewritten so the dashboard follows.
 */
['edit_count', 'edited_at', 'orig_json'].forEach(function (k) { if (ATT_SCHEMA.EODs.indexOf(k) < 0) ATT_SCHEMA.EODs.push(k); });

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
