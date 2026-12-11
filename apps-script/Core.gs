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

if (typeof module !== 'undefined') module.exports = CORE;
