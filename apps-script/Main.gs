/**
 * Main.gs — web app entry. Deploy as: Execute as "Me", Who has access "Anyone".
 * Every call is a POST with a text/plain JSON body { action, idToken, ... } (a CORS "simple request": no preflight).
 * Access control is NOT the deployment setting: every action verifies the LINE token and the staff registry.
 */

var APP_VERSION = '0.1.3';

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
  syncNow: function (b) { return syncNowApi_(b); }
};

function doPost(e) {
  var body = {}, action = '';
  try {
    if (!e || !e.postData || e.postData.length > 200000) throw new AppError('bad_request', 'empty or too large');
    body = JSON.parse(e.postData.contents);
    action = String(body.action || '');
    if (!ACTIONS.hasOwnProperty(action)) throw new AppError('bad_request', 'unknown action');
    var out = ACTIONS[action](body);
    out.ok = out.ok !== false;
    out.serverVersion = APP_VERSION;
    return json_(out);
  } catch (err) {
    var code = err instanceof AppError ? err.code : 'server';
    if (code === 'server' || code === 'setup' || code === 'schema') {
      console.error(action + ' failed: ' + (err && err.stack || err));
      try { health_('last_error', { at: CORE.nowIso(), action: action, code: code, msg: String(err.message).slice(0, 300) }); } catch (x) { }
    }
    return json_({ ok: false, code: code, message: code === 'server' ? 'Server error' : err.message, extra: err.extra || null, serverVersion: APP_VERSION });
  }
}

/** GET only answers a health ping (no data). */
function doGet() { return json_({ ok: true, app: 'gripper-venues', serverVersion: APP_VERSION }); }

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run fn under the script lock. */
function withLock_(fn, ms) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ms || 20000)) throw new AppError('busy', 'Server is busy, try again');
  try { return fn(); } finally { lock.releaseLock(); }
}

/** Idempotency: same submission_id + actor returns the stored result instead of acting twice. */
function idemGet_(id, actor) {
  if (!id) return null;
  var r = new Tbl('ADMIN', 'Submissions').find('submission_id', id);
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
    me: { status: me.status, nickname: me.nickname || '', display_name: me.display_name || '', roles: me.roles, projects: me.status === 'active' ? userProjects_(me) : [] },
    config: me.status === 'active' ? publicConfig_(c) : { projects: c.projects.map(function (p) { return { key: p.key, label: p.label }; }) },
    sync: { lastOk: h.last_sync_ok ? h.last_sync_ok.value : '', staleAfterMin: c.staleAfterMin || 45 }
  };
}

function publicConfig_(c) {
  return {
    projects: c.projects, taskTypes: c.taskTypes, statuses: c.statuses, environmentTypes: c.environmentTypes,
    defaultStatus: c.defaultStatus, regionMap: c.regionMap.map(function (r) { return { th: r.th, en: r.en }; }),
    reviewerMention: c.reviewerMention || '', hereRadiusM: c.hereRadiusM || 200, duplicateRadiusM: c.duplicateRadiusM || 150, minClientVersion: c.minClientVersion || ''
  };
}
