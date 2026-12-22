// Minimal in-memory mock of the Google Apps Script services used by the backend.
const crypto = require('crypto');

function colRef(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; }

const OPS = { n: 0, by: {} };
function op(k) { OPS.n++; OPS.by[k] = (OPS.by[k] || 0) + 1; }
class Sheet {
  constructor(name) { this.name = name; this.cells = []; this.frozen = 0; this.prot = null; }
  _cell(r, c) { this.cells[r - 1] = this.cells[r - 1] || []; this.cells[r - 1][c - 1] = this.cells[r - 1][c - 1] || { v: '', f: '' }; return this.cells[r - 1][c - 1]; }
  _get(r, c) { return (this.cells[r - 1] && this.cells[r - 1][c - 1]) || { v: '', f: '' }; }
  getName() { return this.name; }
  getLastRow() { for (let r = this.cells.length; r > 0; r--) if ((this.cells[r - 1] || []).some(x => x && (x.v !== '' || x.f))) return r; return 0; }
  getLastColumn() { let m = 0; this.cells.forEach(row => (row || []).forEach((x, i) => { if (x && (x.v !== '' || x.f)) m = Math.max(m, i + 1); })); return m; }
  getMaxColumns() { return this.maxCols || Math.max(26, this.getLastColumn()); }
  insertColumnsAfter(c, n) { this.maxCols = this.getMaxColumns() + n; }
  getMaxRows() { return Math.max(1000, this.cells.length); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(r, c, nr, nc) { if (this.maxCols && c + (nc || 1) - 1 > this.maxCols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.'); return new Range(this, r, c, nr || 1, nc || 1); }
  // Like real Sheets, appendRow turns date-looking text into a Date (setNumberFormat('@') does not stop it).
  appendRow(vals) { op('appendRow'); const r = this.getLastRow() + 1; vals.forEach((v, i) => this._set(r, i + 1, typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(Date.parse(v + 'T00:00:00+07:00')) : v)); }
  _set(r, c, v) {
    const cell = this._cell(r, c);
    if (typeof v === 'string' && v.startsWith('=')) { cell.f = v; cell.v = 'calc'; }
    else { cell.f = ''; cell.v = (typeof v === 'string' && v.startsWith("'")) ? v.slice(1) : v; cell.raw = v; }
  }
  insertRowAfter(r) { this.cells.splice(r, 0, []); }
  deleteRows(r, n) { this.cells.splice(r - 1, n); }
  insertRowsAfter(r, n) { this.inserted = (this.inserted || 0) + n; }
  setName(n) { this.name = n; return this; }
  copyTo(book) { const s = new Sheet(this.name + ' copy'); s.cells = JSON.parse(JSON.stringify(this.cells)); book.sheets.push(s); return s; }
  setFrozenRows(n) { this.frozen = n; }
  getProtections() { return this.prot ? [this.prot] : []; }
  protect() { const p = { setDescription() { return p; }, setWarningOnly() { return p; } }; this.prot = p; return p; }
}
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  _map(fn) { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(fn(this.sh._get(this.r + i, this.c + j), i, j)); out.push(row); } return out; }
  getValues() { op('getValues'); return this._map(x => x.v === undefined ? '' : x.v); }
  getValue() { return this.getValues()[0][0]; }
  getDisplayValues() { return this._map(x => x.v === undefined || x.v === null ? '' : String(x.v)); }
  getFormulas() { op('getFormulas'); return this._map(x => x.f || ''); }
  setValues(rows) { op('setValues'); rows.forEach((row, i) => row.forEach((v, j) => this.sh._set(this.r + i, this.c + j, v))); return this; }
  setValue(v) { this.sh._set(this.r, this.c, v); return this; }
  copyTo(dest) {
    const off = dest.r - this.r;
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) {
      const s = this.sh._get(this.r + i, this.c + j), d = dest.sh._cell(dest.r + i, dest.c + j);
      d.v = s.v; d.f = s.f ? s.f.replace(/([A-Z]+)(\d+)/g, (m, col, row) => col + (Number(row) + off)) : '';
      d.fmt = s.fmt; d.validation = s.validation;
    }
  }
  createTextFinder(txt) { op('textFinder'); const self = this; let exact = false; const f = { matchEntireCell(b) { exact = b; return f; }, findNext() {
    for (let i = 0; i < self.nr; i++) for (let j = 0; j < self.nc; j++) { const v = String(self.sh._get(self.r + i, self.c + j).v); if (exact ? v === txt : v.includes(txt)) return { getRow: () => self.r + i }; } return null; } }; return f; }
  setNumberFormat() { return this; } setFontWeight() { return this; } clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh._set(this.r + i, this.c + j, ''); return this; }
}
class Book {
  constructor(id, name) { this.id = id; this.name = name; this.sheets = [new Sheet('Sheet1')]; }
  getId() { return this.id; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
  getSheetByName(n) { op('getSheetByName'); return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { op('getSheets'); return this.sheets; }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
  setSpreadsheetTimeZone() { }
}

function makeEnv(opts) {
  const books = {}, props = {}, cache = new Map(), fetchLog = [];
  let nextId = 1;
  const env = {
    books, props, cache, fetchLog, tokens: {}, urlMap: opts.urlMap || {}, failNext: {}, geo: {},
    SpreadsheetApp: {
      openById(id) { if (!books[id]) throw new Error('no book ' + id); if (env.failNext.openById === id) { env.failNext.openById = null; throw new Error('Service unavailable'); } return books[id]; },
      create(name) { const id = 'book' + nextId++; books[id] = new Book(id, name); return books[id]; },
      flush() { if (env.failNext.flush) { env.failNext.flush--; if (!env.failNext.flush) throw new Error('flush failed'); } },
      ProtectionType: { SHEET: 'SHEET' }
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, setProperties: o => Object.assign(props, o) }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k), getAll: ks => { const o = {}; ks.forEach(k => { if (cache.has(k)) o[k] = cache.get(k); }); return o; }, putAll: o => Object.keys(o).forEach(k => cache.set(k, o[k])) }) },
    LockService: { getScriptLock: () => ({ tryLock() { env.locked = (env.locked || 0) + 1; return true; }, releaseLock() { env.locked--; }, hasLock: () => (env.locked || 0) > 0 }) },
    Utilities: {
      base64Decode: s => Array.from(Buffer.from(s, 'base64')).map(b => b > 127 ? b - 256 : b),
      base64Encode: a => Buffer.from(a.map(b => b & 255)).toString('base64'),
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
      getUuid: () => crypto.randomUUID(),
      computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s).digest()).map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }
    },
    DriveApp: (() => {
      const files = {}, folders = {}; let fid = 1;
      const mkFolder = name => { const id = 'fold' + fid++; const f = { id, name, getId: () => id,
        getFilesByName: n => { const hit = Object.values(files).filter(x => x.parent === id && x.name === n); return { hasNext: () => hit.length > 0, next: () => hit.shift() }; },
        createFile: blob => { const fileId = 'file' + fid++; const file = { id: fileId, name: blob.name, parent: id, bytes: blob.bytes, getId: () => fileId, getName: () => file.name, setName(n) { file.name = n; }, setDescription() { }, setSharing(a, p) { file.sharing = a + ':' + p; },
          getBlob: () => ({ getBytes: () => file.bytes }), getParents: () => { const p = [folders[id]]; return { hasNext: () => p.length > 0, next: () => p.shift() }; } };
          files[fileId] = file; return file; } };
        folders[id] = f; return f; };
      return { files, Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' }, createFolder: mkFolder, getFolderById: id => { if (!folders[id]) throw new Error('no folder'); return folders[id]; },
        getFileById: id => { if (!files[id]) throw new Error('no file'); return files[id]; } };
    })(),
    UrlFetchApp: {
      fetchAll(reqs) { return reqs.map(r => { fetchLog.push(r.url); env.pushes = (env.pushes || []).concat([JSON.parse(r.payload)]); return resp(200, '{}'); }); },
      fetch(url, o) {
        fetchLog.push(url);
        if (url === 'https://api.line.me/oauth2/v2.1/verify') {
          const tk = env.tokens[o.payload.id_token];
          if (!tk) return resp(400, '{"error":"invalid_request"}');
          return resp(200, JSON.stringify({ sub: tk.sub, name: tk.name, aud: props.LINE_CHANNEL_ID, exp: Math.floor(Date.now() / 1000) + (tk.expIn || 3600) }));
        }
        if (env.fetchFn) { const r = env.fetchFn(url, o || {}); if (r) return resp(r[0], r[1] || '', r[2]); }
        const m = env.urlMap[url];
        if (!m) return resp(404, '');
        if (m.redirect) return resp(302, '', { Location: m.redirect });
        return resp(200, m.body || '');
      }
    },
    ContentService: { createTextOutput: s => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() { }, newTrigger: () => { const t = { timeBased: () => t, everyMinutes: () => t, atHour: () => t, everyDays: () => t, inTimezone: () => t, create: () => t }; return t; } },
    Maps: { newGeocoder: () => { const g = { setRegion: () => g, setLanguage: () => g, geocode: t => (env.geo[t] || { results: [] }) }; return g; } },
    Logger: { log() { } },
    console: { log() { }, warn() { }, error: (...a) => env.errors.push(a.join(' ')) },
    errors: []
  };
  function resp(code, body, headers) { return { getResponseCode: () => code, getContentText: () => body, getAllHeaders: () => headers || {} }; }
  env.addBook = (name) => { const id = 'book' + nextId++; books[id] = new Book(id, name); return books[id]; };
  return env;
}

module.exports = { makeEnv, Sheet, OPS };
