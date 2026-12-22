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
