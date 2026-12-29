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
