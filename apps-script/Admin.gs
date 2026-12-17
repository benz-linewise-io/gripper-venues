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
    notifyRole_(/user_approver|admin/, '🙋 มีคนขอสิทธิ์เข้าใช้งาน Vision Lab Field App: ' + nick + (me.display_name && me.display_name !== nick ? ' (LINE: ' + me.display_name + ')' : '') +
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
    var valid = [ROLES.STAFF, ROLES.USER_APPROVER, ROLES.VENUE_APPROVER, ROLES.GRAPE_LEAD, ROLES.GRAPE_APPROVER, ROLES.ADMIN];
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
