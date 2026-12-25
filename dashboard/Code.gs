/**
 * Project Grape footage dashboard + daily Slack summary.
 * Standalone Apps Script web app (Execute as: me · Access: anyone in linewise.io).
 * Reads the Grape Attendance sheet (filled by the Gripper Venues LINE app). Never writes to it.
 *
 * Setup (once): Project settings → Script properties → SLACK_WEBHOOK_URL = <incoming webhook of the Project Grape channel>
 *               then run setupDailyTrigger() once from the editor (posts every day 22:30 Bangkok).
 */
var ATT_ID = '1MbdLTk3g8yH-JqUxGEDA9gFGHElKFYXzk1VZrPwzjRU';
var TZ = 'Asia/Bangkok';
var PULL_ID = '1MbZfARTDvjV-qTsnJbhaEaR50YAWrZbAHNrXiNpW_es';   // "Grape platform pull" (Scenes, About)
var TRK_ID = '1EdCHUsBj31KMKATTnFVcyVduFiu66kjxWs1xNPMu-xI';    // Project Grape Transfer Tracker (SD handovers)
var PLAT_SINCE = '2026-12-17';                                   // 16 Dec footage has no EOD
var DEF = { kits: ['GR01','GR02','GR03','GR04','GR05','GR06','GR07','GR08','GR09','GR10','GR11','GR12','GR13','GR14','GR15','GR16','GR17','GR18','GR19','GR20'], supKits: ['GR01', 'GR02', 'GR03', 'GR04', 'GR05', 'GR06', 'GR07', 'GR08', 'GR09', 'GR10'], supOrg: 'Samut Sakhon', dcOrg: 'BKK' };

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Project Grape – สรุปผลการถ่าย').addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Sheet tab → array of objects keyed by header. Missing tab → []. */
function tab_(book, name) {
  var sh = book.getSheetByName(name); if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), h = v[0].map(String);
  return v.slice(1).map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o; });
}
function day_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}
function hm_(v) {   // a sheet time (Date or "9:00") → "09:00"
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'HH:mm');
  var m = String(v || '').match(/(\d{1,2})[:.](\d{2})/); return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
function tin_(v) {  // check-in timestamp → "08:20"
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'HH:mm');
  var m = String(v || '').match(/T(\d{2}:\d{2})/); return m ? m[1] : '';
}
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

/** Raw tables → footage rows (one per camera per EOD). Pure: also used by tests/dashboard.test.js. */
function buildData_(T, today) {
  var cfg = JSON.parse(JSON.stringify(DEF));
  (T.Settings || []).forEach(function (r) { if (!r.key) return; try { cfg[r.key] = JSON.parse(r.value); } catch (e) { cfg[r.key] = r.value; } });
  var dcs = {}; (T.DCs || []).forEach(function (d) { dcs[d.employee_id] = d; });
  var isSup = function (d) { return String(d && d.project_id || '').toUpperCase() === 'SUP'; };
  // someone who has left (HR status "Left"/"Resigned", or a last day before today) no longer holds a camera
  var gone = function (d) { return /^(left|resigned|terminated|inactive)$/i.test(String(d && d.hr_status || '').trim()) || (d && day_(d.last_day) && day_(d.last_day) < today); };
  var isTest = function (id) { var d = dcs[id]; return /^TEST/i.test(id) || (d && String(d.project_id || '').toUpperCase() === 'TEST'); };
  var name = function (id) { var d = dcs[id] || {}; return String(d.nickname || d.name_th || d.name_en || d.project_id || id); };
  var sess = {}; (T.Sessions || []).forEach(function (s) { sess[s.session_id] = s; });
  var cams = {}; (T['Camera hours'] || []).forEach(function (c) { (cams[c.eod_id] = cams[c.eod_id] || []).push(c); });
  var rows = [];
  (T.EODs || []).forEach(function (e) {
    if (isTest(e.employee_id)) return;
    var s = sess[e.session_id] || {}, d = dcs[e.employee_id] || {}, tasks = [];
    try { tasks = JSON.parse(e.tasks_json || '[]'); } catch (x) { }
    if (e.tasks_other) tasks.push(String(e.tasks_other));
    var base = { d: day_(e.work_date), mode: String(e.mode || 'official'), who: name(e.employee_id), emp: e.employee_id, venue: String(s.venue_name || ''), vid: String(s.venue_id || ''), tasks: tasks };
    var list = cams[e.eod_id];
    if (!list) {   // EODs from before the Camera hours tab, or a DC's own camera
      if (!s.kit || s.kit === 'NONE') return;
      list = [{ kit: s.kit, filmed_hours: e.filmed_hours, sd_cards: e.sd_cards, kit_condition: e.kit_condition, org: isSup(d) ? cfg.supOrg : cfg.dcOrg }];
    }
    list.forEach(function (c) {
      var org = String(c.org || (isSup(d) ? cfg.supOrg : cfg.dcOrg));
      rows.push(Object.assign({}, base, { venue: String(c.venue_name || base.venue), vid: String(c.venue_id || base.vid), org: org, sup: isSup(d) || org === cfg.supOrg, kit: String(c.kit), h: Number(c.filmed_hours) || 0, sd: Number(c.sd_cards) || 0, bad: c.kit_condition === 'damaged' }));
    });
  });
  // cameras each org owns (to show "x of y reporting")
  var holders = Object.keys(dcs).map(function (k) { return dcs[k]; }).filter(function (d) { return !isSup(d) && !isTest(d.employee_id) && /^GR/i.test(d.kit || ''); });
  var dcKits = holders.map(function (d) { return String(d.kit).toUpperCase(); });
  var orgs = [{ name: cfg.dcOrg, kits: uniq_(dcKits).sort() }, { name: cfg.supOrg, kits: (cfg.supKits || []).slice() }];
  // who holds each camera (a DC with no name in HR = nobody, e.g. a no-show)
  var holder = {};
  holders.forEach(function (d) { if (gone(d)) return; if (d.nickname || d.name_th || d.name_en || d.line_user_id) holder[String(d.kit).toUpperCase()] = (d.nickname || d.name_th || d.name_en) ? name(d.employee_id) : String(d.project_id || d.employee_id); });   // linked LINE account counts even if HR blanked the name
  (cfg.supKits || []).forEach(function (k) { if (!holder[k]) holder[k] = cfg.supOrg + ' team'; });
  var unassigned = (cfg.kits || []).map(function (k) { return String(k).toUpperCase(); }).filter(function (k) { return !holder[k]; });
  // who checked in today but has no EOD yet (for the alert)
  var openToday = (T.Sessions || []).filter(function (s) { return day_(s.work_date) === today && s.status === 'open' && s.mode !== 'practice' && !isTest(s.employee_id); }).map(function (s) { return name(s.employee_id); });
  // every check-in (for missing EODs, who had which camera, moves, field checks)
  var ws = {}; (T['Work schedule'] || []).forEach(function (w) { if (w.venue_uuid) ws[w.venue_uuid] = { s: hm_(w.work_start), e: hm_(w.work_end), ot: hm_(w.ot_end) }; });
  var lateMin = Number(cfg.lateFlagMin) || 15, mins = function (t) { var p = String(t).split(':'); return p.length === 2 ? +p[0] * 60 + +p[1] : null; };
  // Lead decisions in the LIFF (same rule as the app: latest wins; an allowed/denied travel closes far + late for that day)
  var dec = {}; (T.Decisions || []).slice().sort(function (a, b) { return String(a.ts).localeCompare(String(b.ts)); }).forEach(function (x) {
    var k = x.employee_id + '|' + day_(x.work_date), o = dec[k] = dec[k] || { acks: {}, travel: false }, it = String(x.item || ''), dn = String(x.decision || '');
    if (it === 'travel') o.travel = dn === 'allow' || dn === 'deny'; else if (dn === 'reopen') delete o.acks[it]; else o.acks[it] = 1; });
  var closed = function (emp, d, sid) { var o = dec[emp + '|' + d] || { acks: {}, travel: false }, a = function (t) { return !!o.acks[t + ':' + sid]; };
    var out = [];
    if (a('late') || o.travel) out.push('late');
    if (a('far_first') || a('far') || o.travel) out.push('far');
    if (a('missing_eod')) out.push('miss');
    if (a('manual') || o.travel) out.push('lead');   // a lead-entered EOD can't be acked in the LIFF; the day's travel decision closes it
    if (a('kit_shared')) out.push('move');
    if (a('eod_bad')) out.push('bad');
    if (a('over_span')) out.push('over');
    return out; };
  var eodBySess = {}; (T.EODs || []).forEach(function (e) { eodBySess[e.session_id] = e; });
  var sessOut = (T.Sessions || []).filter(function (s) { return !isTest(s.employee_id) && s.status !== 'replaced'; }).map(function (s) {
    var d = dcs[s.employee_id] || {}, e = eodBySess[s.session_id], sup = isSup(d);
    var sch = ws[s.venue_uuid] || { s: hm_(s.venue_start), e: '', ot: '' }, tin = tin_(s.original_photo_time || s.photo_time);
    var first = !(Number(s.seq) > 1) && !s.replaces_session_id;   // a later venue the same day (seq 2+) is not lateness
    var late = first && sch.s && tin && mins(tin) - mins(sch.s) > lateMin ? mins(tin) - mins(sch.s) : 0;
    return { d: day_(s.work_date), mode: String(s.mode || 'official'), emp: s.employee_id, who: name(s.employee_id), org: sup ? cfg.supOrg : cfg.dcOrg,
      kit: String(s.kit || '').toUpperCase(), own: String(d.kit || '').toUpperCase(), venue: String(s.venue_name || ''), vid: String(s.venue_id || ''),
      sid: String(s.session_id || ''), done: closed(s.employee_id, day_(s.work_date), s.session_id), tin: tin, ws: sch.s, we: sch.e, ot: sch.ot, late: late, photo: String(s.photo_id || ''),
      status: String(s.status || ''), flags: String(s.flags || '').split(',').filter(Boolean), dist: s.distance_m === '' ? null : Number(s.distance_m),
      eod: e ? { flags: String(e.flags || '').split(',').filter(Boolean), h: Number(e.filmed_hours) || 0, bad: e.kit_condition === 'damaged', note: String(e.kit_note || ''), lead: !!e.entered_by } : null };
  });
  var plat = T.Scenes ? platform_(T, cfg, dcs, name, isSup, isTest, gone) : null;
  return { today: today, orgs: orgs, holder: holder, unassigned: unassigned, sess: sessOut, rows: rows, openToday: uniq_(openToday), plat: plat, cyc: cycles_(T),
    acks: Object.keys(dec).reduce(function (m, k) { var a = Object.keys(dec[k].acks); if (a.length) m[k] = a; return m; }, {}), generatedAt: new Date().toISOString() };
}
// Reported hours (Camera hours tab) vs platform hours (shortest of 3 cameras), per kit per filming day,
// with the SD status from the transfer tracker: sent to the uploader → waiting; given back → upload complete.
function platform_(T, cfg, dcs, name, isSup, isTest, gone) {
  var since = PLAT_SINCE, kd = {}, sup = {}; (cfg.supKits || []).forEach(function (k) { sup[String(k).toUpperCase()] = 1; });
  var holder = {}; Object.keys(dcs).forEach(function (id) { var d = dcs[id], k = String(d.kit || '').toUpperCase(); if (/^GR\d+$/.test(k) && !isSup(d) && !isTest(id) && !gone(d)) holder[k] = id; });
  var get = function (d, k) { var key = d + '|' + k; return kd[key] || (kd[key] = { d: d, kit: k, org: sup[k] ? cfg.supOrg : cfg.dcOrg, sup: !!sup[k], emp: '', who: '', rep: 0, ph: 0, scenes: 0, out: 0, miss: [], win: [], sd: '', vid: null }); };
  (T['Camera hours'] || []).forEach(function (c) {
    var d = day_(c.work_date); if (d < since || String(c.mode) === 'practice' || isTest(c.employee_id)) return;
    var o = get(d, String(c.kit).toUpperCase()); o.rep += Number(c.filmed_hours) || 0; o.emp = c.employee_id; o.who = name(c.employee_id);
  });
  // the person's working window that day: every check-in → its EOD (an open check-in has no end yet)
  var eBySess = {}; (T.EODs || []).forEach(function (x) { eBySess[x.session_id] = x; });
  (T.Sessions || []).forEach(function (s) { if (s.status === 'replaced' || String(s.mode) === 'practice') return;
    var d = day_(s.work_date); Object.keys(kd).forEach(function (k) { var o = kd[k]; if (o.d === d && o.emp && o.emp === s.employee_id) { var e = eBySess[s.session_id]; o.win.push([tin_(s.original_photo_time || s.photo_time), e ? tin_(e.submit_time) : '']); } }); });
  (T.Scenes || []).forEach(function (r) {
    var d = day_(r.film_date), k = String(r.kit || '').toUpperCase(); if (!k || d < since) return;
    var o = get(d, k), secs = ['head_sec', 'left_sec', 'right_sec'].map(function (c) { return Number(r[c]) || 0; });
    var sh = r.shortest_sec !== '' && r.shortest_sec != null ? Number(r.shortest_sec) : Math.min.apply(null, secs);
    o.ph += (sh || 0) / 3600; o.scenes++;
    ['head', 'left', 'right'].forEach(function (v, i) { if (!secs[i] && o.miss.indexOf(v) < 0) o.miss.push(v); });
    var st = hm_(r.start_time);
    if (st && o.win.length && !o.win.some(function (w) { return w[0] && st >= w[0] && (!w[1] || st <= w[1]); })) o.out++;
  });
  // Uploaded videos (Videos tab): per camera, day and viewpoint. Uploaded hours = shortest of the 3 cameras, same rule as scenes.
  (T.Videos || []).forEach(function (r) {
    var d = day_(r.film_date), k = String(r.kit || '').toUpperCase(), vp = String(r.viewpoint || ''); if (!k || d < since || ['head', 'left', 'right'].indexOf(vp) < 0) return;
    var o = get(d, k); o.vid = o.vid || { head: 0, left: 0, right: 0 }; o.vid[vp] += Number(r.uploaded_sec) || 0;
  });
  // SD handovers: card GR-071..140 belongs to set 11..20 (7 cards per set) = that DC's camera; cards 001..070 are the supervisor team's
  var hv = (T.Handovers || []).map(function (h) { try { var j = JSON.parse(h['Data (do not edit)'] || '{}'); j.status = String(h.Status || ''); return j; } catch (e) { return null; } })
    .filter(function (j) { return j && j.status !== 'Cancelled' && j.sentAt; });
  hv.filter(function (j) { return j.type === 'sd'; }).forEach(function (j) {
    var t = new Date(j.sentAt), d = Utilities.formatDate(t, TZ, 'yyyy-MM-dd');
    if (+Utilities.formatDate(t, TZ, 'H') < 12) d = Utilities.formatDate(new Date(t.getTime() - 864e5), TZ, 'yyyy-MM-dd');   // sent next morning = yesterday's cards
    if (d < since) return;
    var back = (j.coded || []).every(function (c) { return hv.some(function (b) { return b.from === j.to && b.sentAt > j.sentAt && (b.coded || []).indexOf(c) >= 0; }); });
    var kits = {}; (j.coded || []).forEach(function (c) { var n = +String(c).replace(/\D/g, ''); if (!n) return; var set = Math.ceil(n / 7);
      if (set > 10) kits['GR' + ('0' + set).slice(-2)] = 1; else Object.keys(sup).forEach(function (k) { kits[k] = 1; }); });
    Object.keys(kits).forEach(function (k) { var key = d + '|' + k, o = kd[key]; if (!o) return; if (o.sd !== 'done') o.sd = back ? 'done' : 'wait'; });
  });
  var list = Object.keys(kd).map(function (k) { var o = kd[k]; delete o.win;
    if (o.vid) { o.up = Math.round(Math.min(o.vid.head, o.vid.left, o.vid.right) / 36) / 100; o.miss = ['head', 'left', 'right'].filter(function (v) { return !o.vid[v]; });
      o.hd = Math.round(o.vid.head / 36) / 100; o.lr = Math.round(Math.max(o.vid.left, o.vid.right) / 36) / 100; }   // head-camera coverage
    else o.up = o.ph;   // no video pull yet: fall back to scenes
    o.wait = Math.max(0, Math.round((o.up - o.ph) * 100) / 100); delete o.vid;
    if (!o.who) { var h = holder[o.kit]; o.who = o.sup ? '' : (h ? name(h) : ''); o.emp = h || ''; }
    o.rep = Math.round(o.rep * 100) / 100; o.ph = Math.round(o.ph * 100) / 100; return o; });
  // Hours per task per location (Task videos tab: kit, film_date, task, first_start, head/left/right seconds).
  // Location = the session that camera was checked in with that day (the last check-in at or before the first clip);
  // the supervisor team's cameras use the room picked per camera in the EOD (Camera hours), else the supervisor's check-in.
  var camV = {}; (T['Camera hours'] || []).forEach(function (c) { if (c.venue_id) camV[c.session_id + '|' + String(c.kit).toUpperCase()] = { venue: String(c.venue_name || ''), vid: String(c.venue_id) }; });
  var sessK = {}; (T.Sessions || []).forEach(function (x) { if (x.status === 'replaced' || String(x.mode) === 'practice') return;
    var d = day_(x.work_date), dc = dcs[x.employee_id] || {}, ks = String(x.kit || '').toUpperCase();
    var keys = /^GR\d+$/.test(ks) ? [ks] : isSup(dc) ? Object.keys(sup) : [];
    keys.forEach(function (k) { (sessK[d + '|' + k] = sessK[d + '|' + k] || []).push(Object.assign({ t: tin_(x.original_photo_time || x.photo_time), venue: String(x.venue_name || ''), vid: String(x.venue_id || '') }, camV[x.session_id + '|' + k] || {})); }); });
  // A kit-day's uploaded hours (shortest of the 3 cameras' day totals) are split across its tasks by each task's
  // longest camera, so a head clip matched to the other task doesn't zero a task out.
  var tkd = {}; (T.TaskVideos || []).forEach(function (r) { var key = day_(r.film_date) + '|' + String(r.kit || '').toUpperCase(), o = tkd[key] = tkd[key] || { s: [0, 0, 0], w: 0 };
    var c = ['head_sec', 'left_sec', 'right_sec'].map(function (x) { return Number(r[x]) || 0; }); c.forEach(function (v, i) { o.s[i] += v; }); o.w += Math.max.apply(null, c); });
  var tasks = (T.TaskVideos || []).map(function (r) {
    var d = day_(r.film_date), k = String(r.kit || '').toUpperCase(); if (!k || d < since) return null;
    var c = ['head_sec', 'left_sec', 'right_sec'].map(function (x) { return Number(r[x]) || 0; }), o = tkd[d + '|' + k];
    var secs = [o.w ? Math.min.apply(null, o.s) * Math.max.apply(null, c) / o.w : 0];
    var ss = (sessK[d + '|' + k] || []).sort(function (a, b) { return a.t < b.t ? -1 : 1; }), st = hm_(r.first_start), at = ss[0] || { venue: '', vid: '' };
    ss.forEach(function (x) { if (x.t && st && x.t <= st) at = x; });
    return { d: d, kit: k, org: sup[k] ? cfg.supOrg : cfg.dcOrg, task: String(r.task || ''), venue: at.venue, vid: at.vid, h: Math.round(Math.min.apply(null, secs) / 36) / 100 };
  }).filter(function (x) { return x && x.h > 0; });
  // Platform pipeline per task and upload day (Task pipeline tab): raw → matched with the other cameras → ready to train.
  // Each task is placed at the site where most of its hours were filmed.
  var site = {}; tasks.forEach(function (o) { var m = site[o.task] = site[o.task] || {}; m[o.vid + '|' + o.venue + '|' + o.org] = (m[o.vid + '|' + o.venue + '|' + o.org] || 0) + o.h; });
  var H = function (v) { return Math.round((Number(v) || 0) / 36) / 100; };
  var pipe = (T.Pipeline || []).map(function (r) {
    var task = String(r.task || ''), m = site[task] || {}, best = Object.keys(m).sort(function (a, b) { return m[b] - m[a]; })[0] || '||', b = best.split('|');
    return { d: day_(r.upload_date), task: task, vid: b[0], venue: b[1], org: b[2], raw: H(r.raw_sec), ok: H(r.matched_sec), ing: H(r.matching_sec), fail: H(r.match_failed_sec), ready: H(r.ready_sec) };
  }).filter(function (x) { return x.task && !/thtest/i.test(x.task) && (x.raw > 0 || x.ready > 0); });   // ready can land on a day with no uploads
  // client review of scenes on the platform (ready to train ≠ accepted)
  var rev = { all: 0, done: 0 }; (T.Scenes || []).forEach(function (r) { var k = String(r.kit || ''); if (!k || /test/i.test(k)) return; /* all dates, same as ready to train */ rev.all++; var st = String(r.review_status || '').toLowerCase(); if (st && st !== 'unreviewed') rev.done++; });
  var about = {}; (T.About || []).forEach(function (r) { about[r.k] = r.v; });
  return { rev: rev, pipe: pipe, pipeAt: String(about['Task pipeline last pulled'] || ''), pulledAt: String(about['Videos last pulled'] || about['Last pulled'] || ''), hasVideos: !!(T.Videos && T.Videos.length), tasks: tasks, since: since, list: list.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : a.kit < b.kit ? -1 : 1; }) };
}
function uniq_(a) { var o = {}; return a.filter(function (x) { if (o[x]) return false; o[x] = 1; return true; }); }

function loadData_() {
  var book = SpreadsheetApp.openById(ATT_ID), T = {};
  ['Settings', 'DCs', 'Sessions', 'EODs', 'Camera hours', 'Work schedule', 'Decisions', 'Task cycles', 'Cycle overrides'].forEach(function (n) { T[n] = tab_(book, n); });
  try { var pull = SpreadsheetApp.openById(PULL_ID); T.Scenes = tab_(pull, 'Scenes');
    var ab = pull.getSheetByName('About'); T.About = ab ? ab.getDataRange().getDisplayValues().map(function (r) { return { k: r[0], v: r[1] }; }) : [];
    T.Videos = tab_(pull, 'Videos'); T.TaskVideos = tab_(pull, 'Task videos'); T.Pipeline = tab_(pull, 'Task pipeline');
    T.Handovers = tab_(SpreadsheetApp.openById(TRK_ID), 'Handovers');
  } catch (e) { T.Scenes = null; }   // the comparison card just hides if a source can't be read
  return buildData_(T, today_());
}
/** Resolve (or undo) items to check from the dashboard: same Decisions tab the LIFF writes, so both stay in step. */
var RESOLVABLE_ = ['late', 'far', 'missing_eod', 'manual', 'kit_shared', 'eod_bad', 'over_span', 'head'];
function resolveItems(req) {
  var emp = String(req && req.emp || ''), d = String(req && req.d || ''), items = (req && req.items) || [], dn = req && req.undo ? 'reopen' : 'ack';
  var pass = PropertiesService.getScriptProperties().getProperty('RESOLVE_PASSWORD');   // set in Project settings → Script properties
  if (!pass || String(req && req.pass || '') !== pass) throw new Error('WRONG_PASSWORD');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !emp || !items.length) throw new Error('bad request');
  items.forEach(function (it) { if (RESOLVABLE_.indexOf(String(it).split(':')[0]) < 0) throw new Error('bad item ' + it); });
  var who = '';
  try { who = Session.getActiveUser().getEmail(); } catch (e) {}
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.openById(ATT_ID).getSheetByName('Decisions'), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var rows = items.map(function (it) { var r = { ts: new Date().toISOString(), actor: who || 'dashboard', actor_name: 'Dashboard' + (who ? ' · ' + who : ''), employee_id: emp, work_date: d, item: String(it), decision: dn, reason: req.undo ? 'reopened in dashboard' : 'resolved in dashboard', decision_id: Utilities.getUuid() };
      return head.map(function (h) { return h in r ? r[h] : ''; }); });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
  } finally { lock.releaseLock(); }
  return getData();
}
/**
 * Seconds per cycle for each task × location (key "task|venue_id"):
 * the latest Cycle overrides row (blank seconds = override removed), else the median of the last 5 official DC reports in Task cycles.
 */
function cycles_(T) {
  var out = {}, dc = {}, ov = {};
  (T['Task cycles'] || []).forEach(function (r) { var task = String(r.task || ''), vid = String(r.venue_id || ''), sec = Number(r.cycle_sec) || 0;
    if (!task || !vid || sec <= 0 || String(r.mode || 'official') !== 'official') return;
    (dc[task + '|' + vid] = dc[task + '|' + vid] || []).push({ sec: sec, at: String(r.created_at || r.work_date || '') }); });
  Object.keys(dc).forEach(function (k) { var l = dc[k].sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; }).slice(0, 5).map(function (o) { return o.sec; }).sort(function (a, b) { return a - b; });
    var m = l.length % 2 ? l[(l.length - 1) / 2] : (l[l.length / 2 - 1] + l[l.length / 2]) / 2;
    out[k] = { sec: Math.round(m * 10) / 10, src: 'dc', n: l.length }; });
  (T['Cycle overrides'] || []).forEach(function (r) { var k = String(r.task || '') + '|' + String(r.venue_id || ''), at = String(r.at || '');
    if (!ov[k] || at >= ov[k].at) ov[k] = { at: at, sec: Number(r.cycle_sec) || 0, by: String(r.by || ''), reason: String(r.reason || '') }; });
  Object.keys(ov).forEach(function (k) { var o = ov[k]; if (o.sec > 0) out[k] = { sec: o.sec, src: 'ovr', by: o.by.split('@')[0], at: o.at.slice(0, 10), reason: o.reason, dc: out[k] && out[k].src === 'dc' ? out[k].sec : null }; });
  return out;
}
/** Nene / Benz set or remove a cycle time from the dashboard (blank seconds = remove). Never touches Task cycles. */
function saveCycleOverride(req) {
  var pass = PropertiesService.getScriptProperties().getProperty('RESOLVE_PASSWORD');
  if (!pass || String(req && req.pass || '') !== pass) throw new Error('WRONG_PASSWORD');
  var task = String(req.task || ''), vid = String(req.vid || ''), sec = req.sec === '' || req.sec == null ? '' : Number(req.sec);
  if (!task || !vid || (sec !== '' && !(sec > 0 && sec < 86400))) throw new Error('bad request');
  var who = ''; try { who = Session.getActiveUser().getEmail(); } catch (e) {}
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var book = SpreadsheetApp.openById(ATT_ID), sh = book.getSheetByName('Cycle overrides');
    if (!sh) { sh = book.insertSheet('Cycle overrides'); sh.getRange(1, 1, 1, 6).setValues([['task', 'venue_id', 'cycle_sec', 'by', 'at', 'reason']]); sh.setFrozenRows(1); }
    sh.appendRow([task, vid, sec, who || 'dashboard', new Date().toISOString(), String(req.reason || '').slice(0, 200)]);
  } finally { lock.releaseLock(); }
  return getData();
}
/** Called by the page. */
function getData() { return JSON.stringify(loadData_()); }

// ---------------- Slack ----------------
function summaryText_(D, day, url) {
  var rows = D.rows.filter(function (r) { return r.d === day && r.mode !== 'practice'; });
  var fmt = function (h) { return (Math.round(h * 10) / 10).toFixed(1) + ' h'; };
  var tot = rows.reduce(function (a, r) { return a + r.h; }, 0), kits = uniq_(rows.map(function (r) { return r.org + '|' + r.kit; }));
  var dLabel = Utilities.formatDate(new Date(day + 'T12:00:00+07:00'), TZ, 'EEE d MMM');
  var L = ['*🎥 Project Grape · ' + dLabel + '* — ' + fmt(tot) + ' filmed from ' + kits.length + ' camera' + (kits.length === 1 ? '' : 's') + ' (self-reported in EOD)'];
  D.orgs.forEach(function (o) {
    var r = rows.filter(function (x) { return x.org === o.name; }), h = r.reduce(function (a, x) { return a + x.h; }, 0), k = uniq_(r.map(function (x) { return x.kit; }));
    var who = uniq_(r.map(function (x) { return x.who; }));
    L.push('• *' + o.name + '*: ' + fmt(h) + ' · ' + k.length + (o.kits.length ? ' of ' + o.kits.length : '') + ' cameras' + (who.length ? ' · reported by ' + who.join(', ') : ''));
  });
  if (!rows.length) L.push('_No EOD with filmed hours yet today._');
  var bad = rows.filter(function (r) { return r.bad; }).map(function (r) { return r.kit; });
  if (bad.length) L.push('⚠️ Damaged: ' + uniq_(bad).join(', '));
  if (day === D.today && D.openToday.length) L.push('⏳ Checked in, no EOD yet: ' + D.openToday.join(', '));
  // idle = has a holder but no filmed hours reported today
  var used = {}; rows.forEach(function (r) { if (r.h > 0) used[r.org + '|' + r.kit] = 1; });
  var idle = D.orgs.map(function (o) {
    var k = o.kits.filter(function (x) { return !used[o.name + '|' + x] && D.holder[x]; });
    if (!k.length) return '';
    return o.name + ' ' + k.map(function (x) { return o.name === D.orgs[0].name ? x + ' (' + D.holder[x] + ')' : x; }).join(', ');
  }).filter(String);
  if (idle.length) L.push('💤 Idle: ' + idle.join(' · '));
  if (D.unassigned.length) L.push('🚫 Not assigned: ' + D.unassigned.join(', '));
  if (url) L.push('<' + url + '|Open the dashboard>');
  L.push('_Data as of ' + Utilities.formatDate(new Date(D.generatedAt), TZ, 'HH:mm') + ' (Bangkok) · self-reported in EOD, not QC-checked · EODs sent later show in the dashboard only_');
  return L.join('\n');
}
/** Daily trigger target. Posts today's summary to the Slack webhook in Script properties. */
function slackDaily() {
  var hook = PropertiesService.getScriptProperties().getProperty('SLACK_WEBHOOK_URL');
  var D = loadData_(), text = summaryText_(D, D.today, ScriptApp.getService().getUrl());
  if (!hook) { console.log('SLACK_WEBHOOK_URL not set. Message would be:\n' + text); return text; }
  var r = UrlFetchApp.fetch(hook, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ text: text }), muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('Slack ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return text;
}
/** Run once from the editor: one trigger, every day ~22:30 Bangkok. */
function setupDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'slackDaily') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('slackDaily').timeBased().everyDays(1).atHour(22).nearMinute(30).inTimezone(TZ).create();
  return 'ok';
}
/** Preview without posting (run from the editor, see the log). */
function previewSlack() { var D = loadData_(); var t = summaryText_(D, D.today, ScriptApp.getService().getUrl()); console.log(t); return t; }

if (typeof module !== 'undefined') module.exports = { buildData_: buildData_, summaryText_: summaryText_ };
