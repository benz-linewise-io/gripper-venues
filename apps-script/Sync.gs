/**
 * Sync.gs — every 15 min: copy the Leads master into DB/Venues, resolve Maps links, record health.
 * Never deletes: a venue missing from the master is flagged in_master = FALSE.
 * If the master can't be read or its schema changed, nothing is updated (last good data stays).
 */

function syncJob() {
  tblReset_(true);
  var t0 = Date.now();
  try {
    var tabs = readMasterAll_();   // 0.9.1: the slow read happens before taking the lock (throws on schema change -> nothing written)
    var r = withLock_(function () { return syncMaster_(tabs); }, 20000);
    var links = resolvePendingLinks_(t0);
    health_('last_sync_ok', CORE.nowIso());
    health_('last_sync_stats', { venuesFromMaster: r.seen, added: r.added, updated: r.updated, missing: r.missing, linksResolved: links.resolved, linksFailed: links.failed, ms: Date.now() - t0 });
    health_('sync_error', '');
  } catch (e) {
    health_('sync_error', { at: CORE.nowIso(), msg: String(e.message).slice(0, 300) });
    console.error('sync failed: ' + (e.stack || e));
  }
  try {
    var pend = new Tbl('DB', 'Changes').filter(function (x) { return ['pending', 'failed', 'approving'].indexOf(x.status) >= 0; });
    health_('pending_changes', { pending: pend.filter(function (x) { return x.status === 'pending'; }).length, failed: pend.filter(function (x) { return x.status !== 'pending'; }).length });
    health_('pending_users', new Tbl('ADMIN', 'Users').filter(function (u) { return String(u.status).toLowerCase() === 'requested'; }).length);
  } catch (e2) { }
  listEnd_();
  try { if (attOn_()) attSyncDcs_(true); } catch (e5) { console.warn('DC sync skipped: ' + e5.message); }   // 0.9.1: moved here from the lead tab
  try { if (attOn_() && typeof vfRefresh_ === 'function') vfRefresh_(); } catch (e6) { try { health_('last_vf_error', { at: CORE.nowIso(), msg: String(e6.message).slice(0, 200) }); } catch (x) { } }   // 0.9.3 verified hours for phones
  try { if (attOn_()) { attFillSchedule_(true); attRecompute_(); } } catch (e4) { console.warn('schedule fill skipped: ' + e4.message); }
  try { tmFlush_(); } catch (e3) { console.warn('timings not flushed: ' + e3.message); }
}

/** 0.3: every 5 min in working hours, load the script and its caches so the first person to open the app doesn't wait for a cold start. */
function keepWarm() {
  var h = Number(Utilities.formatDate(new Date(), 'Asia/Bangkok', 'H'));
  if (h < 7 || h >= 21) return;
  cfg_(); listCached_();
  try { if (attOn_()) { attCfg_(); attVenues_(); } } catch (e) { }   // 0.7.1: attendance caches too
}

/** Refresh button: anyone active can pull the latest from the Leads master. At most once a minute for non-admins. */
function syncNowApi_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var cache = CacheService.getScriptCache();
  if (!hasRole_(me, ROLES.ADMIN) && cache.get('sync_recent')) return { skipped: true, health: healthAll_() };
  cache.put('sync_recent', '1', 60);
  syncJob();
  audit_(me.sub, 'sync.manual', 'system', '', null, null, 'ok');
  return { health: healthAll_() };
}

function syncMaster_(tabs) {
  tabs = tabs || readMasterAll_();   // throws on schema change -> nothing written
  var V = new Tbl('DB', 'Venues'), now = CORE.nowIso();
  var byId = {};
  V.all().forEach(function (v) { if (v.master_id) byId[v.master_id] = v; });
  var seen = {}, added = 0, updated = 0, missing = 0, count = 0;
  tabs.forEach(function (mt) {
    mt.rows.forEach(function (r) {
      count++;
      if (seen[r.id]) { console.warn('Duplicate Venue ID in master: ' + r.id); return; }
      seen[r.id] = 1;
      var f = masterToFields_(r.cells);
      var v = byId[r.id];
      if (!v) {
        V.insert({
          uuid: CORE.uuid(), master_id: r.id, master_tab: mt.tab, name_th: f.name_th, name_en: f.name_en, region: f.region,
          projects: f.projects, industry: f.industry, environment_type: f.environment_type, task_types: f.task_types,
          example_tasks: f.example_tasks, op_status: f.op_status, approval_status: 'approved', pending_change: '', lead: f.lead,
          contact: f.contact, address: f.address, maps_url: f.maps_url, notes: f.notes, hours: f.hours || '', capacity: f.capacity || '', lat: '', lng: '', gps_source: '',
          gps_accuracy_m: '', gps_at: '', gps_by: '', gps_verified: false, link_state: '', link_attempts: 0, link_checked_url: '',
          in_master: true, master_synced_at: now, created_by: 'sync', created_at: now, updated_by: 'sync', updated_at: now, version: 1
        });
        added++;
        return;
      }
      var patch = {}, changed = false;
      ['name_th', 'name_en', 'region', 'projects', 'industry', 'environment_type', 'task_types', 'example_tasks', 'op_status', 'lead', 'contact', 'address', 'maps_url', 'notes']
        .forEach(function (k) { if (String(v[k]) !== String(f[k])) { patch[k] = f[k]; changed = true; } });
      if (f.hours !== undefined && String(v.hours || '') !== f.hours) { patch.hours = f.hours; changed = true; }
      if (f.capacity !== undefined && String(v.capacity || '') !== f.capacity) { patch.capacity = f.capacity; changed = true; }
      if (v.master_tab !== mt.tab) { patch.master_tab = mt.tab; changed = true; }
      if (String(v.in_master) === 'FALSE' || v.in_master === false) { patch.in_master = true; changed = true; }
      if (changed) {
        patch.version = (Number(v.version) || 1) + 1; patch.updated_by = 'sync'; patch.updated_at = now; patch.master_synced_at = now;
        V.update(v, patch); updated++;
      }
    });
  });
  V.all().forEach(function (v) {
    if (v.master_id && !seen[v.master_id] && !(String(v.in_master) === 'FALSE' || v.in_master === false)) {
      V.update(v, { in_master: false, updated_by: 'sync', updated_at: now, version: (Number(v.version) || 1) + 1 });
      audit_('sync', 'venue.missing_in_master', 'venue', v.uuid, { master_id: v.master_id }, null, 'flagged');
      missing++;
    }
  });
  return { seen: count, added: added, updated: updated, missing: missing };
}

/** Resolve Maps links for venues with no coordinates. Max N per run, each link at most 3 tries, never re-tried once invalid. */
function resolvePendingLinks_(t0) {
  var V = new Tbl('DB', 'Venues'), resolved = 0, failed = 0, budgetMs = 4 * 60 * 1000;
  var key = function (v) { return v.maps_url || ('address:' + v.address); };
  var todo = V.filter(function (v) {
    if (v.lat !== '') return false;
    var hasLink = v.maps_url && CORE.isSafeUrl(v.maps_url), hasAddr = CORE.clean(v.address).length >= 8;
    if (!hasLink && !hasAddr) return false;
    if (v.link_checked_url === key(v) && Number(v.link_attempts) >= 3) return false;   // 3 tries per link/address, then stop
    return true;
  }).slice(0, 30);
  todo.forEach(function (v) {
    if (Date.now() - t0 > budgetMs) return;
    var attempts = v.link_checked_url === key(v) ? (Number(v.link_attempts) || 0) + 1 : 1;
    var addrText = CORE.clean(v.address) ? [CORE.clean(v.address), v.region, 'Thailand'].join(', ') : '';
    var r = v.maps_url && CORE.isSafeUrl(v.maps_url) ? resolveMapUrl_(v.maps_url, addrText) : (function () { var g = geocodeText_(addrText); return { coords: g, state: g ? 'geocoded' : 'geocode_failed', via: g ? 'address' : '' }; })();
    withLock_(function () {
      var cur = new Tbl('DB', 'Venues').find('uuid', v.uuid);
      if (!cur || cur.lat !== '') return;   // someone captured GPS meanwhile
      var patch = { link_state: r.state, link_attempts: attempts, link_checked_url: key(v) };
      if (r.coords) {
        patch.lat = r.coords.lat; patch.lng = r.coords.lng; patch.gps_source = r.via === 'address' ? 'address' : 'link'; patch.gps_accuracy_m = '';
        patch.gps_at = CORE.nowIso(); patch.gps_by = 'sync'; patch.gps_verified = false; patch.version = (Number(cur.version) || 1) + 1;
        audit_('sync', 'venue.gps', 'venue', cur.uuid, null, { source: patch.gps_source, via: r.via, lat: r.coords.lat, lng: r.coords.lng }, 'ok');
        resolved++;
      } else failed++;
      new Tbl('DB', 'Venues').update(cur, patch);
    }, 20000);
  });
  return { resolved: resolved, failed: failed };
}
