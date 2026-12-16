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
Tbl.prototype._dirty = function () {
  if (this.which !== 'DB' || LIST_TABS.indexOf(this.name) < 0) return;
  if (!_listDirty) listBump_();   // bump at the first write and again when the request ends
  _listDirty = true;
};
function listBump_() { try { CacheService.getScriptCache().put('lv_ver', String(Date.now()) + Math.random().toString(36).slice(2, 6), 21600); } catch (e) { } }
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
  c.remove('tm_buf');
  var T = new Tbl('ADMIN', 'Timings'); T._check();
  T.sh.getRange(T.sh.getLastRow() + 1, 1, cur.length, cur[0].length).setValues(cur);
  var last = T.sh.getLastRow(), n = Math.min(3000, last - 1);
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

var ROLES = { STAFF: 'staff', VENUE_APPROVER: 'venue_approver', USER_APPROVER: 'user_approver', ADMIN: 'admin', GRAPE_LEAD: 'grape_lead' };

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

var APP_VERSION = '0.5.9';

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
  attEod: function (b) { return attEod_(b); },
  attHistory: function (b) { return attHistory_(b); },
  attLogError: function (b) { return attLogError_(b); },
  attLeadData: function (b) { return attLeadData_(b); },
  attLinkDc: function (b) { return attLinkDc_(b); },
  attManual: function (b) { return attManual_(b); },
  attLeadEod: function (b) { return attLeadEod_(b); }
};
var MAX_BODY = { uploadPhoto: 1500000, attCheckIn: 1500000 };

function doPost(e) {
  var body = {}, action = '', t0 = Date.now(), okFlag = 'fail';
  tblReset_(true); _auditBuf = []; _inRequest = true; _tmBuf = []; _listDirty = false;
  try {
    if (!e || !e.postData || e.postData.length > 1500000) throw new AppError('bad_request', 'empty or too large');
    body = JSON.parse(e.postData.contents);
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
  if (me.status === 'active') {
    try { var t = new Tbl('ADMIN', 'Users'), r = t.find('line_user_id', me.sub); if (r) t.update(r, { last_seen_at: CORE.nowIso() }); } catch (e) { }
  }
  var h = healthAll_();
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
    reviewerMention: c.reviewerMention || '', features: ['photo', 'mine', 'needs_info', 'follow_up', 'ping', 'sync_now', 'bulk_users', 'hours', 'capacity'].concat(attOn_() ? ['attend'] : []), hereRadiusM: c.hereRadiusM || 200, duplicateRadiusM: c.duplicateRadiusM || 150, minClientVersion: c.minClientVersion || ''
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
    var r = withLock_(function () { return syncMaster_(); }, 60000);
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
  try { if (attOn_()) attFillSchedule_(true); } catch (e4) { console.warn('schedule fill skipped: ' + e4.message); }
  try { tmFlush_(); } catch (e3) { console.warn('timings not flushed: ' + e3.message); }
}

/** 0.3: every 5 min in working hours, load the script and its caches so the first person to open the app doesn't wait for a cold start. */
function keepWarm() {
  var h = Number(Utilities.formatDate(new Date(), 'Asia/Bangkok', 'H'));
  if (h < 7 || h >= 21) return;
  cfg_(); listCached_();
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

function syncMaster_() {
  var tabs = readMasterAll_();   // throws on schema change -> nothing written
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
    notifyRole_(/user_approver|admin/, '🙋 มีคนขอสิทธิ์ใช้ Gripper Venues: ' + nick + (me.display_name && me.display_name !== nick ? ' (LINE: ' + me.display_name + ')' : '') +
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
    var valid = [ROLES.STAFF, ROLES.USER_APPROVER, ROLES.VENUE_APPROVER, ROLES.GRAPE_LEAD, ROLES.ADMIN];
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
  var n = notifyApprovers_('✅ ทดสอบการแจ้งเตือน Gripper Venues — ถ้าเห็นข้อความนี้ แปลว่าตั้งค่าเรียบร้อยแล้ว');
  Logger.log('sent to ' + n + ' approver(s); check ADMIN > Health > last_notify_error if 0');
  return n;
}

/** 0.3: run once after deploying 0.3 — adds the keep-warm trigger (every 5 min, 07:00–21:00 Bangkok). */
function installSpeedTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'keepWarm') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('keepWarm').timeBased().everyMinutes(5).create();
  Logger.log('keepWarm trigger installed');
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
    'line_user_id', 'kit', 'consent_signed', 'consent_by', 'consent_at', 'linked_by', 'linked_at', 'synced_at'],
  Sessions: ['session_id', 'submission_id', 'employee_id', 'line_user_id', 'work_date', 'mode', 'seq', 'venue_uuid', 'venue_id', 'venue_name',
    'venue_lat', 'venue_lng', 'photo_time', 'sent_time', 'server_time', 'clock_skew_s', 'offline_delay_s', 'original_photo_time',
    'lat', 'lng', 'gps_acc_m', 'distance_m', 'kit', 'photo_id', 'venue_start', 'policy_json', 'flags', 'status',
    'replaces_session_id', 'replaced_by', 'eod_id', 'entered_by', 'entry_reason', 'created_at'],
  EODs: ['eod_id', 'submission_id', 'session_id', 'employee_id', 'work_date', 'mode', 'submit_time', 'sent_time', 'server_time',
    'clock_skew_s', 'offline_delay_s', 'lat', 'lng', 'gps_acc_m', 'distance_m', 'filmed_hours', 'tasks_json', 'tasks_other',
    'sd_cards', 'kit_condition', 'kit_note', 'issues', 'flags', 'entered_by', 'entry_reason', 'created_at'],
  'Work schedule': ['venue_uuid', 'venue_id', 'venue_name', 'work_start', 'updated_by', 'notes'],
  Leave: ['employee_id', 'date', 'type', 'entered_by', 'entered_at', 'note'],
  Errors: ['ts', 'action', 'employee_id', 'line_user_id', 'code', 'message', 'client_version'],
  Audit: ['ts', 'actor', 'action', 'entity', 'entity_id', 'before_json', 'after_json', 'reason']
};

SCHEMA.ATT = ATT_SCHEMA;

var ATT_DEFAULTS = {
  projectStart: '2026-12-17',            // official counting starts (Official start)
  practiceDates: ['2026-12-16'],         // orientation: every record that day is practice
  practiceForce: false,                  // manual switch (Benz): everything is practice while true
  practiceVenues: [{ id: 'PRAC-TDP', name: 'True Digital Park (ฝึกใช้งาน)', lat: 13.6856, lng: 100.6106, start: '09:00', radiusM: 400 }],
  kits: ['GR01', 'GR02', 'GR03', 'GR04', 'GR05', 'GR06', 'GR07', 'GR08', 'GR09', 'GR10', 'GR11', 'GR12', 'GR13', 'GR14', 'GR15', 'GR16', 'GR17', 'GR18', 'GR19', 'GR20'],
  gpsRadiusM: 200, branchPickM: 50, gpsPoorAccM: 100, clockSkewMin: 5, offlineFlagMin: 15,
  lateAllowMin: 1, lateFlagMin: 15, breakAfterH: 5, breakH: 1, normalH: 8,
  maxFilmedHours: 16, maxSdCards: 30, restDays: [0],   // 0 = Sunday
  employeeTab: 'All TH Employees', employeeProject: 'Project Grape', photoRetentionDays: 90, practicePhotoDays: 7,
  photoLinkPublic: true,  // check-in photo viewable by link so the LINE group post can show it
  filmedLeewayMin: 15     // EOD: filmed hours more than (check-in → EOD) + this many minutes → flag 'filmed_over_span'
};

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
    official_start: wd_(d.official_start), last_day: wd_(d.last_day), kit: d.kit, consent: String(d.consent_signed) === 'TRUE', linked: !!d.line_user_id, line_user_id: d.line_user_id };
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
function attVenues_() {
  var cfg = attCfg_(), L = listCached_();
  var sched = {}; attTbl_('Work schedule').all().forEach(function (r) { var t = ATT.normTime(r.work_start); if (!t) return; if (r.venue_uuid) sched[r.venue_uuid] = t; if (r.venue_id) sched['id:' + String(r.venue_id).trim().toUpperCase()] = t; });
  var out = L.venues.filter(function (v) {
    return v.approval_status !== 'rejected' && String(v.projects || '').toLowerCase().split(',').indexOf('grape') >= 0;
  }).map(function (v) {
    return { uuid: v.uuid, id: v.master_id || '', name: v.name_th || v.name_en, lat: v.lat === '' ? null : Number(v.lat), lng: v.lng === '' ? null : Number(v.lng), start: sched[v.uuid] || sched['id:' + String(v.master_id || '').trim().toUpperCase()] || '', practice: false };
  });
  (cfg.practiceVenues || []).forEach(function (p) { out.push({ uuid: p.id, id: p.id, name: p.name, lat: p.lat, lng: p.lng, start: ATT.normTime(p.start), practice: true, radiusM: p.radiusM }); });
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
    var W = attTbl_('Work schedule'), rows = W.all(), byU = {}, byId = {};
    rows.forEach(function (r) { if (r.venue_uuid) byU[r.venue_uuid] = r; if (r.venue_id) byId[String(r.venue_id).trim().toUpperCase()] = r; });
    attVenues_().forEach(function (v) {
      if (v.practice) return;
      var r = byU[v.uuid] || (v.id && byId[v.id.toUpperCase()]);
      if (!r) { W.insert({ venue_uuid: v.uuid, venue_id: v.id, venue_name: v.name, work_start: '', updated_by: '', notes: '' }); n++; return; }
      var patch = {};
      if (!r.venue_uuid && v.uuid) patch.venue_uuid = v.uuid;
      if (!r.venue_id && v.id) patch.venue_id = v.id;
      if (v.name && String(r.venue_name) !== v.name) patch.venue_name = v.name;
      var ks = Object.keys(patch);
      if (ks.length) { W._check(); W._dirty(); ks.forEach(function (k) { W.sh.getRange(r._row, W.cols.indexOf(k) + 1).setValue(patch[k]); }); W._rows = null; n++; } // cell-by-cell: never rewrites work_start
    });
  });
  c.put('att_sched_fill', '1', 600);
  return n;
}

// ---------------- API ----------------
function attPublicCfg_(cfg) {
  return { gpsRadiusM: cfg.gpsRadiusM, branchPickM: cfg.branchPickM, gpsPoorAccM: cfg.gpsPoorAccM, kits: cfg.kits, maxFilmedHours: cfg.maxFilmedHours,
    maxSdCards: cfg.maxSdCards, lateAllowMin: cfg.lateAllowMin, filmedLeewayMin: cfg.filmedLeewayMin, projectStart: cfg.projectStart, practiceDates: cfg.practiceDates, practiceForce: cfg.practiceForce === true || String(cfg.practiceForce) === 'true' };
}
function sessOut_(s, eod) {
  return { session_id: s.session_id, work_date: wd_(s.work_date), mode: s.mode, seq: Number(s.seq) || 1, venue_uuid: s.venue_uuid, venue_name: s.venue_name,
    photo_time: s.photo_time, server_time: s.server_time, distance_m: s.distance_m === '' ? null : Number(s.distance_m), kit: s.kit, flags: String(s.flags || '').split(',').filter(Boolean),
    status: s.status, entered_by: s.entered_by ? 'lead' : '',
    eod: eod ? { eod_id: eod.eod_id, submit_time: eod.submit_time, filmed_hours: Number(eod.filmed_hours), sd_cards: Number(eod.sd_cards), kit_condition: eod.kit_condition, distance_m: eod.distance_m === '' ? null : Number(eod.distance_m), flags: String(eod.flags || '').split(',').filter(Boolean) } : null };
}
function mySessions_(empId, days) {
  var since = ATT.bkkDate(Date.now() - (days || 45) * 864e5);
  var eods = {}; attTbl_('EODs').all().forEach(function (e) { if (e.employee_id === empId) eods[e.session_id] = e; });
  return attTbl_('Sessions').filter(function (s) { return s.employee_id === empId && wd_(s.work_date) >= since && s.status !== 'replaced'; })
    .sort(function (a, b) { return String(b.photo_time).localeCompare(String(a.photo_time)); })
    .map(function (s) { return sessOut_(s, eods[s.session_id]); });
}

/** { enabled, dc, lead, cfg, venues, sessions, practiceToday } */
function attBootstrap_(b) {
  var me = caller_(b.idToken, { needActive: true });
  if (!attOn_()) return { enabled: false };
  var cfg = attCfg_(), lead = isLead_(me), d = myDc_(me);
  var today = ATT.bkkDate(Date.now());
  return {
    enabled: true, lead: lead, cfg: attPublicCfg_(cfg), venues: attVenues_(), today: today,
    practiceToday: ATT.isPractice(cfg, today, ''),
    dc: d ? dcOut_(d) : null,
    sessions: d ? mySessions_(d.employee_id, 45) : []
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
  if (String(d.consent_signed) !== 'TRUE') throw new AppError('no_consent', 'ยังไม่ได้บันทึกใบยินยอม กรุณาแจ้งหัวหน้า');
  var photoMs = ATT.parseTime(b.photoTime), sentMs = ATT.parseTime(b.sentTime);
  if (!isFinite(photoMs)) throw new AppError('invalid', 'Missing photo time');
  if (photoMs > serverMs + 864e5 || photoMs < serverMs - 3 * 864e5) throw new AppError('invalid', 'Photo time is not today. Check the phone clock.');
  var venues = attVenues_(), v = venues.filter(function (x) { return x.uuid === String(b.venueUuid || ''); })[0];
  if (!v) throw new AppError('invalid', 'Venue not found');
  var kit = CORE.clean(b.kit, 10).toUpperCase();
  if (cfg.kits.indexOf(kit) < 0) throw new AppError('invalid', 'Unknown kit');
  var g = checkGps_(b), hasVG = v.lat != null && v.lng != null && isFinite(v.lat) && isFinite(v.lng);
  var dist = g.lat != null && hasVG ? Math.round(CORE.haversineM({ lat: g.lat, lng: g.lng }, { lat: v.lat, lng: v.lng })) : null;
  var f = ATT.flags(cfg, { photoMs: photoMs, sentMs: sentMs, serverMs: serverMs, acc: g.acc, dist: dist, hasVenueGps: hasVG, radiusM: v.radiusM });
  // Classify by phone date unless the phone clock is off, then by server date.
  var dayMs = f.flags.indexOf('clock_skew') >= 0 ? serverMs : photoMs, workDate = ATT.bkkDate(dayMs);
  var mode = ATT.isPractice(cfg, workDate, v.id) || v.practice ? ATT_MODES.PRACTICE : ATT_MODES.OFFICIAL;
  if (!v.start) f.flags.push('no_start_time');
  var photo = savePhoto_(b.submissionId, b.photo, me, mode === ATT_MODES.PRACTICE), photoId = photo.id;   // outside the lock; retry-safe (named by submissionId)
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
    var kitShared = S.filter(function (s) { return s.status === 'open' && s.kit === kit && s.employee_id !== d.employee_id && s.mode === mode; }).length > 0;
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
      replaces_session_id: replaces ? replaces.session_id : '', replaced_by: '', eod_id: '', entered_by: '', entry_reason: '', created_at: CORE.nowIso()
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
  var v = eodValues_(b, cfg);
  return withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub); if (again) return again;
    var S = attTbl_('Sessions'), s = S.find('session_id', String(b.sessionId || '').toLowerCase());
    if (!s || s.employee_id !== d.employee_id) throw new AppError('not_found', 'Check-in not found (it may still be sending)');
    if (s.status !== 'open') throw new AppError('invalid', 'EOD already sent for this venue');
    var out = writeEod_(s, v, b, cfg, serverMs, me.sub, '', '');
    idemPut_(b.submissionId, me.sub, 'attEod', out);
    return out;
  });
}
function eodValues_(b, cfg) {
  var hrs = numOrNull_(b.filmedHours), sd = numOrNull_(b.sdCards);
  var errs = [];
  if (hrs == null || hrs < 0 || hrs > cfg.maxFilmedHours) errs.push({ field: 'filmedHours', code: 'range' });
  if (sd == null || sd < 0 || sd > cfg.maxSdCards || Math.floor(sd) !== sd) errs.push({ field: 'sdCards', code: 'range' });
  var cond = String(b.kitCondition || '');
  if (['ok', 'damaged'].indexOf(cond) < 0) errs.push({ field: 'kitCondition', code: 'required' });
  var note = CORE.cleanText(b.kitNote, 500);
  if (cond === 'damaged' && !note) errs.push({ field: 'kitNote', code: 'required' });
  if (errs.length) throw new AppError('invalid', 'Please check the EOD form', { errors: errs });
  var tasks = (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 30).map(function (x) { return CORE.clean(x, 80); }).filter(Boolean);
  return { hrs: Math.round(hrs * 100) / 100, sd: sd, cond: cond, note: note, tasks: tasks, other: CORE.cleanText(b.tasksOther, 500), issues: CORE.cleanText(b.issues, 1000) };
}
function writeEod_(s, v, b, cfg, serverMs, actor, enteredBy, reason) {
  var submitMs = ATT.parseTime(b.submitTime), sentMs = ATT.parseTime(b.sentTime);
  if (!isFinite(submitMs)) throw new AppError('invalid', 'Missing submit time');
  if (submitMs < ATT.parseTime(s.photo_time) - 60000) throw new AppError('invalid', 'EOD time is before the check-in');
  var g = checkGps_(b), hasVG = s.venue_lat !== '' && s.venue_lng !== '';
  var dist = g.lat != null && hasVG ? Math.round(CORE.haversineM({ lat: g.lat, lng: g.lng }, { lat: Number(s.venue_lat), lng: Number(s.venue_lng) })) : null;
  var pol = {}; try { pol = JSON.parse(s.policy_json || '{}'); } catch (e) { }
  var f = enteredBy ? { flags: ['manual'], skewS: null, delayS: null } : ATT.flags(cfg, { photoMs: submitMs, sentMs: sentMs, serverMs: serverMs, acc: g.acc, dist: dist, hasVenueGps: hasVG, radiusM: pol.gpsRadiusM });
  var spanH = (submitMs - ATT.parseTime(s.photo_time)) / 3600e3, leeway = (cfg.filmedLeewayMin == null ? 15 : cfg.filmedLeewayMin) / 60;
  if (isFinite(spanH) && v.hrs > spanH + leeway) f.flags.push('filmed_over_span');   // still saved; leads review it
  var eodId = CORE.uuid();
  var rec = { eod_id: eodId, submission_id: b.submissionId || '', session_id: s.session_id, employee_id: s.employee_id, work_date: wd_(s.work_date), mode: s.mode,
    submit_time: CORE.nowIso(new Date(submitMs)), sent_time: isFinite(sentMs) ? CORE.nowIso(new Date(sentMs)) : '', server_time: CORE.nowIso(new Date(serverMs)),
    clock_skew_s: f.skewS == null ? '' : f.skewS, offline_delay_s: f.delayS == null ? '' : f.delayS,
    lat: g.lat == null ? '' : g.lat, lng: g.lng == null ? '' : g.lng, gps_acc_m: g.acc == null ? '' : g.acc, distance_m: dist == null ? '' : dist,
    filmed_hours: v.hrs, tasks_json: JSON.stringify(v.tasks), tasks_other: v.other, sd_cards: v.sd, kit_condition: v.cond, kit_note: v.note, issues: v.issues,
    flags: f.flags.join(','), entered_by: enteredBy, entry_reason: reason, created_at: CORE.nowIso() };
  attTbl_('EODs').insert(rec);
  attTbl_('Sessions').update(s, { status: 'closed', eod_id: eodId });
  return { ok: true, session: sessOut_(s, rec) };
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
  try { attSyncDcs_(!!b.resync); } catch (e) { attError_('syncDcs', me, e.code || 'server', e.message); if (b.resync) throw e; }
  try { attFillSchedule_(); } catch (e) { attError_('fillSchedule', me, e.code || 'server', e.message); }
  var dcs = attTbl_('DCs').all().filter(function (d) { return String(d.project_id).toUpperCase() !== 'TEST' || d.line_user_id; });   // TEST row hidden unless linked
  var linked = {}; dcs.forEach(function (d) { if (d.line_user_id) linked[d.line_user_id] = d.employee_id; });
  // Link candidates: people waiting for access, or plain staff (no approver roles) on Grape or all projects, not linked yet.
  var users = new Tbl('ADMIN', 'Users').filter(function (u) {
    if (linked[u.line_user_id]) return false;
    var st = String(u.status).toLowerCase(), roles = String(u.roles || '').toLowerCase().split(/\s*,\s*/).filter(Boolean), pr = String(u.projects || '').toLowerCase().split(/\s*,\s*/);
    return st === 'requested' || (st === 'active' && roles.every(function (r) { return r === 'staff'; }) && (pr.indexOf('grape') >= 0 || pr.indexOf('all') >= 0));   // 'all' = default when approved in the user list
  })
    .map(function (u) { return { line_user_id: u.line_user_id, nickname: u.nickname, display_name: u.display_name, status: String(u.status).toLowerCase(), requested_at: u.requested_at }; })
    .sort(function (a, b) { return String(b.requested_at).localeCompare(String(a.requested_at)); });
  var today = ATT.bkkDate(Date.now()), byEmp = {};
  var eods = {}; attTbl_('EODs').all().forEach(function (e) { if (wd_(e.work_date) === today) eods[e.session_id] = e; });
  attTbl_('Sessions').filter(function (s) { return wd_(s.work_date) === today && s.status !== 'replaced'; }).forEach(function (s) { (byEmp[s.employee_id] = byEmp[s.employee_id] || []).push(sessOut_(s, eods[s.session_id])); });
  var names = {}; new Tbl('ADMIN', 'Users').all().forEach(function (u) { names[u.line_user_id] = u.display_name || u.nickname || ''; });
  var out = dcs.map(function (d) { var o = dcOut_(d); o.nickname = d.nickname || ''; o.line_name = d.line_user_id ? (names[d.line_user_id] || '') : ''; return o; });
  return { dcs: out, users: users, today: today, board: byEmp, venues: attVenues_(), kits: attCfg_().kits };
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
      if (kit && cfg.kits.indexOf(kit) < 0) throw new AppError('invalid', 'Unknown kit');
      patch.kit = kit;
    }
    if (b.consent !== undefined) { patch.consent_signed = b.consent === true ? 'TRUE' : 'FALSE'; patch.consent_by = me.sub; patch.consent_at = now; }
    if (b.unlink === true) { patch.line_user_id = ''; patch.linked_by = me.sub; patch.linked_at = now; }
    else if (b.lineUserId) {
      var sub = CORE.clean(b.lineUserId, 64);
      var consentNow = String(patch.consent_signed !== undefined ? patch.consent_signed : d.consent_signed) === 'TRUE';
      if (!consentNow) throw new AppError('no_consent', 'ติ๊กใบยินยอมก่อนเชื่อมบัญชี');
      var other = D.find('line_user_id', sub);
      if (other && other.employee_id !== d.employee_id) throw new AppError('invalid', 'This LINE account is already linked to ' + dcName_(other));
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
      entered_by: me.sub, entry_reason: reason, created_at: CORE.nowIso() };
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
