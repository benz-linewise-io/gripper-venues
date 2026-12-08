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
      'created_by', 'created_at', 'updated_by', 'updated_at', 'version'],
    VenueTasks: ['uuid', 'venue_uuid', 'project', 'task_type', 'task_name', 'catalog_uuid', 'posture', 'movement', 'spot',
      'active', 'created_by', 'created_at', 'updated_by', 'updated_at', 'version'],
    TaskCatalog: ['uuid', 'task_type', 'name', 'name_norm', 'projects', 'active', 'created_by', 'created_at'],
    Changes: ['uuid', 'submission_id', 'venue_uuid', 'kind', 'proposed_json', 'base_json', 'status', 'decision_reason',
      'target_master_id', 'target_tab', 'attempts', 'error', 'created_by', 'created_at', 'decided_by', 'decided_at', 'version']
  },
  ADMIN: {
    Users: ['line_user_id', 'display_name', 'nickname', 'roles', 'projects', 'status', 'requested_at', 'decided_by', 'decided_at',
      'last_seen_at', 'notes'],
    Config: ['key', 'value', 'notes'],
    RegionMap: ['province_th', 'province_en', 'master_tab', 'id_prefix', 'sort'],
    Audit: ['ts', 'actor', 'action', 'entity', 'entity_id', 'before_json', 'after_json', 'outcome'],
    Submissions: ['submission_id', 'actor', 'action', 'result_json', 'created_at'],
    Health: ['key', 'value', 'updated_at']
  }
};

var _ssCache = {};
function ss_(which) {
  if (_ssCache[which]) return _ssCache[which];
  var key = which === 'DB' ? 'DB_ID' : which === 'ADMIN' ? 'ADMIN_ID' : 'MASTER_ID';
  var id = PropertiesService.getScriptProperties().getProperty(key);
  if (!id) throw new AppError('setup', key + ' is not set in Script Properties');
  return (_ssCache[which] = SpreadsheetApp.openById(id));
}

function AppError(code, msg, extra) { this.code = code; this.message = msg || code; this.extra = extra || null; }
AppError.prototype = Object.create(Error.prototype);

/** Table wrapper. Header row 1, data from row 2. */
function Tbl(which, name) {
  this.which = which; this.name = name; this.cols = SCHEMA[which][name];
  this.sh = ss_(which).getSheetByName(name);
  if (!this.sh) throw new AppError('setup', 'Missing tab ' + which + '/' + name + '. Run setup().');
  var head = this.sh.getRange(1, 1, 1, this.cols.length).getValues()[0];
  for (var i = 0; i < this.cols.length; i++) {
    if (String(head[i]).trim() !== this.cols[i]) throw new AppError('schema', name + ' header mismatch at column ' + (i + 1) + ': expected ' + this.cols[i]);
  }
  this._rows = null;
}
Tbl.prototype.all = function () {
  if (this._rows) return this._rows;
  var n = this.sh.getLastRow() - 1, cols = this.cols, out = [];
  if (n > 0) {
    var vals = this.sh.getRange(2, 1, n, cols.length).getValues();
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
  var row = this._toRow(o);
  this.sh.appendRow(row);
  o._row = this.sh.getLastRow();
  if (this._rows) this._rows.push(o);
  return o;
};
Tbl.prototype.update = function (rowObj, patch) {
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
  var t = new Tbl('ADMIN', 'Health'), r = t.find('key', key), v = typeof value === 'string' ? value : JSON.stringify(value);
  if (r) t.update(r, { value: v, updated_at: CORE.nowIso() });
  else t.insert({ key: key, value: v, updated_at: CORE.nowIso() });
}
function healthAll_() {
  var out = {};
  new Tbl('ADMIN', 'Health').all().forEach(function (r) { out[r.key] = { value: r.value, at: r.updated_at }; });
  return out;
}

/** Audit log. Never pass tokens. Values are trimmed to keep cells small. */
function audit_(actor, action, entity, entityId, before, after, outcome) {
  try {
    new Tbl('ADMIN', 'Audit').insert({
      ts: CORE.nowIso(), actor: actor || 'system', action: action, entity: entity, entity_id: entityId || '',
      before_json: before == null ? '' : JSON.stringify(before).slice(0, 45000),
      after_json: after == null ? '' : JSON.stringify(after).slice(0, 45000), outcome: outcome || 'ok'
    });
  } catch (e) { console.error('audit failed: ' + e.message); }
}
