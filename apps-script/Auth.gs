/**
 * Auth.gs — LINE ID-token verification + staff registry (ADMIN/Users).
 * Identity comes only from the verified token. Roles come only from the Users tab.
 * Tokens are never stored: only a SHA-256 hash is used as a short-lived cache key.
 */

var ROLES = { STAFF: 'staff', VENUE_APPROVER: 'venue_approver', USER_APPROVER: 'user_approver', ADMIN: 'admin', GRAPE_LEAD: 'grape_lead', GRAPE_APPROVER: 'grape_approver' };

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/** Verify a LINE ID token. Returns { sub, name }. Throws AppError('auth'). */
function verifyIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4000) throw new AppError('auth', 'missing token');
  var cache = CacheService.getScriptCache(), key = 'tok_' + sha256_(idToken), hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var channelId = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ID');
  if (!channelId) throw new AppError('setup', 'LINE_CHANNEL_ID not set');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', payload: { id_token: idToken, client_id: channelId }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new AppError('auth', 'token rejected');
  var j = JSON.parse(res.getContentText());
  var nowS = Math.floor(Date.now() / 1000);
  if (!j.sub || String(j.aud) !== String(channelId) || !(j.exp > nowS)) throw new AppError('auth', 'token invalid');
  var who = { sub: String(j.sub), name: CORE.clean(j.name, 80) };
  var ttl = Math.min(1800, j.exp - nowS - 30);
  if (ttl > 30) cache.put(key, JSON.stringify(who), ttl);
  return who;
}

/** LINE user ID for a token already verified in this cache window ('' otherwise). Used only for error logs. */
function tokenSubCached_(idToken) {
  try { var hit = CacheService.getScriptCache().get('tok_' + sha256_(String(idToken || ''))); return hit ? JSON.parse(hit).sub : ''; } catch (e) { return ''; }
}

/** Load the registry row (short cache so revocation applies within 30 s; app-side changes flush it at once). */
function userRow_(sub) {
  var cache = CacheService.getScriptCache(), key = 'usr_' + sub, hit = cache.get(key);
  if (hit) return hit === 'null' ? null : JSON.parse(hit);
  var r = new Tbl('ADMIN', 'Users').find('line_user_id', sub);
  var u = r ? {
    sub: sub, nickname: r.nickname, display_name: r.display_name, status: String(r.status || '').toLowerCase(),
    roles: String(r.roles || '').toLowerCase().split(/\s*,\s*/).filter(Boolean),
    projects: String(r.projects || '').toLowerCase().split(/\s*,\s*/).filter(Boolean)
  } : null;
  cache.put(key, JSON.stringify(u), 30);
  return u;
}
function userFlush_(sub) { CacheService.getScriptCache().remove('usr_' + sub); }

function hasRole_(u, role) {
  return !!u && u.status === 'active' && (u.roles.indexOf(role) >= 0 || u.roles.indexOf(ROLES.ADMIN) >= 0);
}

/** Resolve the caller. opts.needActive: require an active account. opts.role: require a role. */
function caller_(idToken, opts) {
  opts = opts || {};
  var who = verifyIdToken_(idToken);
  var u = userRow_(who.sub);
  var me = u || { sub: who.sub, status: 'new', roles: [], projects: [], nickname: '' };
  me.display_name = me.display_name || who.name;
  if (opts.needActive && me.status !== 'active') throw new AppError('forbidden', 'account not active');
  if (opts.role && !hasRole_(me, opts.role)) throw new AppError('forbidden', 'role required: ' + opts.role);
  return me;
}

/** Projects the user may see/tag. Admins and 'all' see every project. */
function userProjects_(me) {
  var all = cfg_().projects.map(function (p) { return p.key; });
  if (hasRole_(me, ROLES.ADMIN) || me.projects.indexOf('all') >= 0) return all;
  return me.projects.filter(function (p) { return all.indexOf(p) >= 0; });
}
