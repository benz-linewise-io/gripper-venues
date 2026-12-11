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
