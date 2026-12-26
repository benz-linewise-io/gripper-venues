/**
 * Main.gs — web app entry. Deploy as: Execute as "Me", Who has access "Anyone".
 * Every call is a POST with a text/plain JSON body { action, idToken, ... } (a CORS "simple request": no preflight).
 * Access control is NOT the deployment setting: every action verifies the LINE token and the staff registry.
 */

var APP_VERSION = '0.9.12';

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
