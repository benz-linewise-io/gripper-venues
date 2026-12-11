/**
 * Venues.gs — list, duplicate check, link resolve, submit (add/update).
 *
 * Field ownership (see README "Source of truth"):
 *   Master-owned  -> proposed as a Change, written to the Leads master only on approval:
 *                    name_th, name_en, region, projects, industry, environment_type, op_status, contact,
 *                    address, maps_url, hours ("Opening hours" column; into Notes if the tab has none),
 *                    notes(append), task_types(append), example_tasks(append)
 *   App-owned     -> applied immediately: GPS fields, venue tasks (posture/movement/spot), task catalog
 */

var MASTER_FIELDS = ['name_th', 'name_en', 'region', 'projects', 'industry', 'environment_type', 'op_status', 'contact', 'address', 'maps_url', 'hours', 'capacity'];

/** Public shape sent to the browser. */
function venueOut_(v) {
  return {
    uuid: v.uuid, master_id: v.master_id, name_th: v.name_th, name_en: v.name_en, region: v.region,
    projects: String(v.projects || '').split(',').filter(Boolean), industry: v.industry, environment_type: v.environment_type,
    task_types: v.task_types, op_status: v.op_status, approval_status: v.approval_status, pending: !!v.pending_change,
    lead: v.lead, contact: v.contact, address: v.address, maps_url: v.maps_url, notes: v.notes, hours: v.hours || '', capacity: v.capacity || '',
    lat: v.lat === '' ? null : Number(v.lat), lng: v.lng === '' ? null : Number(v.lng), gps_source: v.gps_source,
    gps_accuracy_m: v.gps_accuracy_m, gps_at: v.gps_at, gps_verified: String(v.gps_verified) === 'TRUE' || v.gps_verified === true,
    in_master: !(String(v.in_master) === 'FALSE' || v.in_master === false), version: Number(v.version) || 1, updated_at: v.updated_at,
    has_photo: !!v.photo_id, photo_at: v.photo_at || '', follow_up_at: String(v.follow_up_at || '').slice(0, 10), follow_up_note: v.follow_up_note || '',
    created_at: v.created_at || ''
  };
}

/** Which venues a user may see. */
function visibleTo_(me, c) {
  var ups = userProjects_(me);
  var regions = {};
  c.projects.forEach(function (p) { if (ups.indexOf(p.key) >= 0) (p.regions || []).forEach(function (r) { regions[r] = 1; }); });
  var managed = c.projects.map(function (p) { return p.key; });
  return function (v) {
    var vp = String(v.projects || '').split(',').filter(Boolean);
    var mine = vp.filter(function (p) { return ups.indexOf(p) >= 0; }).length > 0;
    var unassigned = vp.filter(function (p) { return managed.indexOf(p) >= 0; }).length === 0;
    return mine || (unassigned && regions[v.region]);
  };
}

function listVenues_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var c = cfg_(), see = visibleTo_(me, c), ups = userProjects_(me);
  var approver = hasRole_(me, ROLES.VENUE_APPROVER);
  var L = listCached_();   // 0.3: from the quick cache when nothing changed since the last read
  var venues = L.venues.filter(function (v) {
    if (v.approval_status === 'rejected' && !(approver && b.includeRejected)) return false;
    return see(v);
  });
  var ids = {}; venues.forEach(function (v) { ids[v.uuid] = 1; });
  var tasks = L.tasks.filter(function (t) {
    return ids[t.venue_uuid] && String(t.active) !== 'FALSE' && ups.indexOf(t.project) >= 0;
  }).map(function (t) {
    return { uuid: t.uuid, venue_uuid: t.venue_uuid, project: t.project, task_type: t.task_type, name: t.task_name, posture: t.posture, movement: t.movement, spot: t.spot, version: Number(t.version) || 1 };
  });
  var catalog = L.catalog.filter(function (t) { return String(t.active) !== 'FALSE'; })
    .map(function (t) { return { uuid: t.uuid, task_type: t.task_type, name: t.name, projects: String(t.projects || '').split(',').filter(Boolean) }; });
  var h = healthCached_();
  return { venues: venues.map(venueOut_), tasks: tasks, catalog: catalog, sync: { lastOk: h.last_sync_ok ? h.last_sync_ok.value : '' } };
}

function checkDuplicates_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var p = b.venue || {};
  var cand = CORE.duplicateCandidates({
    uuid: CORE.clean(p.uuid, 40), name_th: CORE.clean(p.name_th, 120), name_en: CORE.clean(p.name_en, 120),
    maps_url: CORE.clean(p.maps_url, 2000), contact: CORE.clean(p.contact, 160), lat: Number(p.lat), lng: Number(p.lng)
  }, new Tbl('DB', 'Venues').filter(function (v) { return v.approval_status !== 'rejected'; }).map(venueOut_), cfg_().duplicateRadiusM || 150);
  return { candidates: cand };
}

function resolveLinkApi_(b) {
  caller_(b.idToken, { needActive: true });
  var url = CORE.clean(b.url, 2000);
  if (!CORE.isSafeUrl(url)) throw new AppError('invalid', 'Only https links are accepted');
  var r = resolveMapUrl_(url);
  return { coords: r.coords, state: r.state, via: r.via };
}

function submissionStatus_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var r = idemGet_(b.submissionId, me.sub);
  return { found: !!r, result: r };
}

/**
 * Add or update a venue.
 * body: { submissionId, venueUuid?, baseVersion?, venue:{...}, tasks:[...], gps?, confirmNotDuplicate? }
 */
function submitVenue_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub);
  if (prior) return prior;

  var c = cfg_(), ups = userProjects_(me);
  var input = b.venue || {};
  input.tasks = b.tasks || [];
  input.gps = b.gps || null;
  var val = CORE.validateVenue(input, {
    projects: ups, taskTypes: c.taskTypes, regions: c.regions, statuses: c.statuses, environmentTypes: c.environmentTypes
  });
  if (!val.ok) throw new AppError('invalid', 'Some fields need fixing', { errors: val.errors });
  var v = val.value;

  var out = withLock_(function () {
    var again = idemGet_(b.submissionId, me.sub);   // a retry that raced us
    if (again) return again;

    var V = new Tbl('DB', 'Venues'), now = CORE.nowIso(), who = me.nickname || me.display_name;
    var venue = b.venueUuid ? V.find('uuid', CORE.clean(b.venueUuid, 40)) : null;
    if (b.venueUuid && !venue) throw new AppError('not_found', 'Venue not found');
    if (venue && venue.approval_status === 'rejected') throw new AppError('invalid', 'This venue was rejected');
    if (venue && Number(b.baseVersion) !== Number(venue.version)) {
      throw new AppError('conflict', 'Someone else changed this venue. Reload and try again.', { current: venueOut_(venue) });
    }

    if (venue) {   // keep project tags this user may not manage (e.g. a Grape-only user editing a Grape+Guava venue)
      String(venue.projects || '').split(',').filter(Boolean).forEach(function (p) {
        if (ups.indexOf(p) < 0 && v.projects.indexOf(p) < 0) v.projects.push(p);
      });
    }

    if (!venue && !b.confirmNotDuplicate) {
      var cand = CORE.duplicateCandidates({ name_th: v.name_th, name_en: v.name_en, maps_url: v.maps_url, contact: v.contact, lat: v.gps && v.gps.lat, lng: v.gps && v.gps.lng },
        V.filter(function (x) { return x.approval_status !== 'rejected'; }).map(venueOut_), c.duplicateRadiusM || 150);
      if (cand.length) return { ok: false, code: 'duplicate', candidates: cand };   // nothing saved, not recorded
    }

    var isNew = !venue;
    if (isNew) {
      venue = V.insert({
        uuid: CORE.uuid(), master_id: '', master_tab: '', approval_status: 'pending_new', pending_change: '',
        name_th: v.name_th, name_en: v.name_en, region: v.region, projects: v.projects.join(','), industry: v.industry,
        environment_type: v.environment_type, task_types: '', example_tasks: '', op_status: v.op_status || c.defaultStatus,
        lead: who, contact: v.contact, address: v.address, maps_url: v.maps_url, notes: v.notes, hours: v.hours, capacity: v.capacity,
        lat: '', lng: '', gps_source: '', gps_accuracy_m: '', gps_at: '', gps_by: '', gps_verified: false,
        link_state: '', link_attempts: 0, link_checked_url: '', in_master: false, master_synced_at: '',
        created_by: me.sub, created_at: now, updated_by: me.sub, updated_at: now, version: 1
      });
      audit_(me.sub, 'venue.create', 'venue', venue.uuid, null, v, 'ok');
    }

    // ---- app-owned: GPS (applied now) ----
    var gpsChanged = false;
    if (v.gps) {
      var before = { lat: venue.lat, lng: venue.lng, source: venue.gps_source };
      var verified = v.gps.source === 'gps' && v.gps.accuracy !== '' && v.gps.accuracy <= (c.verifiedAccuracyM || 100);
      // a phone GPS fix never gets replaced by a less reliable source without the user choosing to
      venue.lat = v.gps.lat; venue.lng = v.gps.lng; venue.gps_source = v.gps.source; venue.gps_accuracy_m = v.gps.accuracy;
      venue.gps_at = now; venue.gps_by = me.sub; venue.gps_verified = verified;
      gpsChanged = true;
      audit_(me.sub, 'venue.gps', 'venue', venue.uuid, before, v.gps, 'ok');
    }

    // ---- app-owned: tasks + catalog (applied now) ----
    var taskRes = saveTasks_(venue, v.tasks, me, now);

    // ---- master-owned: proposal ----
    var proposed = {}, base = {};
    if (isNew) {
      MASTER_FIELDS.forEach(function (f) { proposed[f] = f === 'projects' ? v.projects : v[f]; });
      if (!proposed.op_status) proposed.op_status = c.defaultStatus;
      if (v.notes) proposed.notes_add = v.notes;
    } else {
      MASTER_FIELDS.forEach(function (f) {
        var cur = f === 'projects' ? String(venue.projects || '').split(',').filter(Boolean).sort().join(',') : venue[f];
        var nv = f === 'projects' ? v.projects.slice().sort().join(',') : v[f];
        if (f === 'op_status' && !nv) return;
        if (!CORE.sameVal(cur, nv)) { proposed[f] = f === 'projects' ? v.projects : nv; base[f] = f === 'projects' ? String(venue.projects || '').split(',').filter(Boolean) : venue[f]; }
      });
      if (v.notes && !CORE.sameVal(v.notes, venue.notes)) proposed.notes_add = v.notes;
    }
    if (taskRes.newTypes.length) proposed.task_types_add = taskRes.newTypes;
    if (taskRes.newNames.length) proposed.example_tasks_add = taskRes.newNames;
    if (v.gps && !v.maps_url && !venue.maps_url) proposed.maps_url = 'https://maps.google.com/?q=' + v.gps.lat + ',' + v.gps.lng;

    // ---- app-owned: storefront photo (applied now) ----
    var photoChanged = false;
    if (b.photoId) {
      var pid = CORE.clean(b.photoId, 80);
      if (!isOurPhoto_(pid)) throw new AppError('invalid', 'Photo not found');
      if (pid !== venue.photo_id) { venue.photo_id = pid; venue.photo_at = now; venue.photo_by = me.sub; photoChanged = true; audit_(me.sub, 'venue.photo', 'venue', venue.uuid, null, { photo_id: pid }, 'ok'); }
    }

    var changeId = '', reopened = false;
    if (Object.keys(proposed).length) { var up = upsertChange_(venue, isNew, proposed, base, me, now, b.submissionId); changeId = up.id; reopened = up.reopened; }

    // pending new venues show the proposed values; approved venues keep master values until approval
    var patch = { updated_by: me.sub, updated_at: now, version: (Number(venue.version) || 1) + (isNew ? 0 : 1) };
    if (gpsChanged) { patch.lat = venue.lat; patch.lng = venue.lng; patch.gps_source = venue.gps_source; patch.gps_accuracy_m = venue.gps_accuracy_m; patch.gps_at = venue.gps_at; patch.gps_by = venue.gps_by; patch.gps_verified = venue.gps_verified; }
    if (changeId) patch.pending_change = changeId;
    if (photoChanged) { patch.photo_id = venue.photo_id; patch.photo_at = venue.photo_at; patch.photo_by = venue.photo_by; }
    if (!isNew && venue.approval_status === 'pending_new') {
      MASTER_FIELDS.forEach(function (f) { if (proposed[f] !== undefined) patch[f] = f === 'projects' ? proposed[f].join(',') : proposed[f]; });
    }
    if (taskRes.typesAll && venue.approval_status === 'pending_new') patch.task_types = taskRes.typesAll;
    V.update(venue, patch);

    var result = {
      ok: true, venue: venueOut_(venue), changeId: changeId, isNew: isNew,
      changed: Object.keys(proposed).filter(function (k) { return k.charAt(0) !== '_'; }).concat(gpsChanged ? ['gps'] : []).concat(taskRes.changed ? ['tasks'] : []).concat(photoChanged ? ['photo'] : []),
      tasksAdded: taskRes.added, savedAt: now
    };
    idemPut_(b.submissionId, me.sub, 'submitVenue', result);
    result._notify = changeId ? { isNew: isNew, reopened: reopened, name: v.name_th || v.name_en, region: v.region, by: who } : null;
    return result;
  });
  if (out._notify) {   // only on a fresh save, never on a replayed one
    var nt = out._notify; delete out._notify;
    notifyApprovers_((nt.isNew ? '📍 สถานที่ใหม่รออนุมัติ: ' : nt.reopened ? '🔁 แก้ไขตามที่ขอแล้ว: ' : '✏️ มีการแก้ไขรออนุมัติ: ') + nt.name + (nt.region ? ' (' + nt.region + ')' : '') + ' — โดย ' + nt.by + '\n' + appLink_('review'));
  }
  return out;
}

/** A photo id is accepted only if the file sits in our photo folder. */
function isOurPhoto_(id) {
  try { var f = DriveApp.getFileById(id), it = f.getParents(), folder = photoFolderId_(); while (it.hasNext()) if (it.next().getId() === folder) return true; } catch (e) { }
  return false;
}
function photoFolderId_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) return id;
  id = DriveApp.createFolder('Gripper Venues photos').getId();
  props.setProperty('PHOTO_FOLDER_ID', id);
  return id;
}

/** body: { submissionId, data: base64 JPEG (already resized on the phone) } -> { photoId }. Same submissionId -> same file. */
function uploadPhoto_(b) {
  var me = caller_(b.idToken, { needActive: true });
  checkSubmissionId_(b.submissionId);
  var data = String(b.data || '').replace(/^data:image\/\w+;base64,/, '');
  if (!/^[A-Za-z0-9+\/=]+$/.test(data) || data.length > 1400000) throw new AppError('invalid', 'Photo is too large or not an image');
  var bytes = Utilities.base64Decode(data);
  if (bytes.length < 200 || !(bytes[0] === -1 && bytes[1] === -40)) throw new AppError('invalid', 'Photo must be a JPEG');   // FF D8
  var folder = DriveApp.getFolderById(photoFolderId_()), name = b.submissionId + '.jpg';
  var it = folder.getFilesByName(name);
  if (it.hasNext()) return { photoId: it.next().getId() };
  var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
  file.setDescription('Uploaded by ' + (me.nickname || me.sub) + ' via Gripper Venues');
  audit_(me.sub, 'photo.upload', 'photo', file.getId(), null, { bytes: bytes.length }, 'ok');
  return { photoId: file.getId() };
}

/** body: { venueUuid } -> { data: base64 JPEG } for a venue the caller can see. */
function getPhoto_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var v = new Tbl('DB', 'Venues').find('uuid', CORE.clean(b.venueUuid, 40));
  if (!v || !v.photo_id) throw new AppError('not_found', 'No photo');
  if (!hasRole_(me, ROLES.VENUE_APPROVER) && !visibleTo_(me, cfg_())(v)) throw new AppError('forbidden', 'Not your venue');
  var blob = DriveApp.getFileById(v.photo_id).getBlob();
  return { data: Utilities.base64Encode(blob.getBytes()), at: v.photo_at };
}

/** body: { venueUuid, date: 'YYYY-MM-DD' | '', note } — app-owned follow-up reminder, applied at once. */
function setFollowUp_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var date = CORE.clean(b.date, 10), note = CORE.clean(b.note, 200);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError('invalid', 'Date must be YYYY-MM-DD');
  return withLock_(function () {
    var V = new Tbl('DB', 'Venues'), v = V.find('uuid', CORE.clean(b.venueUuid, 40));
    if (!v) throw new AppError('not_found', 'Venue not found');
    if (!hasRole_(me, ROLES.VENUE_APPROVER) && !visibleTo_(me, cfg_())(v)) throw new AppError('forbidden', 'Not your venue');
    var before = { at: v.follow_up_at, note: v.follow_up_note };
    V.update(v, { follow_up_at: date, follow_up_note: date ? note : '', follow_up_by: me.sub, updated_at: CORE.nowIso() });
    audit_(me.sub, 'venue.follow_up', 'venue', v.uuid, before, { at: date, note: note }, 'ok');
    return { venue: venueOut_(v) };
  });
}

/** Staff's own submissions (last 60 days) with review status. */
function mySubmissions_(b) {
  var me = caller_(b.idToken, { needActive: true });
  var nick = me.nickname || '', cutoff = CORE.nowIso(new Date(Date.now() - 60 * 864e5));
  var V = new Tbl('DB', 'Venues');
  var items = new Tbl('DB', 'Changes').filter(function (ch) {
    if (String(ch.created_at) < cutoff) return false;
    if (ch.created_by === me.sub) return true;
    try { return nick && (JSON.parse(ch.proposed_json || '{}')._contributors || []).indexOf(nick) >= 0; } catch (e) { return false; }
  }).map(function (ch) {
    var v = V.find('uuid', ch.venue_uuid);
    return { changeId: ch.uuid, kind: ch.kind, status: ch.status, reason: ch.decision_reason || '', infoNote: ch.info_note || '', infoAt: ch.info_at || '',
      createdAt: ch.created_at, decidedAt: ch.decided_at || '', venue: v ? { uuid: v.uuid, name: v.name_th || v.name_en, master_id: v.master_id, region: v.region, approval_status: v.approval_status } : null };
  }).sort(function (a, z) { return String(z.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 50);
  return { items: items, needsInfo: items.filter(function (x) { return x.status === 'needs_info'; }).length };
}

/** Insert/update/deactivate venue tasks; add new names to the catalog. */
function saveTasks_(venue, tasks, me, now) {
  var T = new Tbl('DB', 'VenueTasks'), C = new Tbl('DB', 'TaskCatalog');
  var existing = T.filter(function (t) { return t.venue_uuid === venue.uuid; });
  var catalog = C.all();
  var out = { newTypes: [], newNames: [], added: [], changed: false, typesAll: '' };
  var masterTypes = String(venue.task_types || ''), masterEx = String(venue.example_tasks || '');

  tasks.forEach(function (t) {
    var cat = null;
    for (var i = 0; i < catalog.length; i++) {
      if (catalog[i].task_type === t.task_type && catalog[i].name_norm === CORE.norm(t.name)) { cat = catalog[i]; break; }
    }
    if (!cat && !t.remove) {
      cat = C.insert({ uuid: CORE.uuid(), task_type: t.task_type, name: t.name, name_norm: CORE.norm(t.name), projects: t.project, active: true, created_by: me.sub, created_at: now });
      audit_(me.sub, 'catalog.add', 'task_catalog', cat.uuid, null, { task_type: t.task_type, name: t.name }, 'ok');
    } else if (cat && String(cat.projects).split(',').indexOf(t.project) < 0) {
      C.update(cat, { projects: String(cat.projects || '').split(',').filter(Boolean).concat([t.project]).join(',') });
    }
    var row = t.uuid ? existing.filter(function (x) { return x.uuid === t.uuid; })[0] : null;
    if (!row) {   // also match by project + name + spot so a resend doesn't duplicate
      row = existing.filter(function (x) { return x.project === t.project && CORE.norm(x.task_name) === CORE.norm(t.name) && CORE.norm(x.spot) === CORE.norm(t.spot) && String(x.active) !== 'FALSE'; })[0] || null;
    }
    if (t.remove) {
      if (row && String(row.active) !== 'FALSE') { T.update(row, { active: false, updated_by: me.sub, updated_at: now, version: (Number(row.version) || 1) + 1 }); out.changed = true; audit_(me.sub, 'task.remove', 'venue_task', row.uuid, row.task_name, null, 'ok'); }
      return;
    }
    var rec = { project: t.project, task_type: t.task_type, task_name: t.name, catalog_uuid: cat.uuid, posture: t.posture, movement: t.movement, spot: t.spot, active: true };
    if (row) {
      var diff = Object.keys(rec).some(function (k) { return !CORE.sameVal(row[k], rec[k]); });
      if (diff) { rec.updated_by = me.sub; rec.updated_at = now; rec.version = (Number(row.version) || 1) + 1; T.update(row, rec); out.changed = true; }
    } else {
      rec.uuid = CORE.uuid(); rec.venue_uuid = venue.uuid; rec.created_by = me.sub; rec.created_at = now; rec.updated_by = me.sub; rec.updated_at = now; rec.version = 1;
      T.insert(rec); out.changed = true; out.added.push(rec.uuid);
    }
    if (CORE.unionList(masterTypes, [t.task_type]) !== masterTypes && out.newTypes.indexOf(t.task_type) < 0) out.newTypes.push(t.task_type);
    if (CORE.appendTasks(masterEx, [t.name]) !== masterEx && out.newNames.indexOf(t.name) < 0) out.newNames.push(t.name);
  });
  var active = T.filter(function (t) { return t.venue_uuid === venue.uuid && String(t.active) !== 'FALSE'; });
  out.typesAll = CORE.unionList(masterTypes, active.map(function (t) { return t.task_type; }));
  if (out.typesAll === masterTypes) out.typesAll = '';
  return out;
}

/** One open change per venue: merge into it if there is one. */
function upsertChange_(venue, isNew, proposed, base, me, now, submissionId) {
  var Ch = new Tbl('DB', 'Changes');
  var open = venue.pending_change ? Ch.find('uuid', venue.pending_change) : null;
  if (open && ['pending', 'failed', 'needs_info'].indexOf(open.status) >= 0) {
    var wasInfo = open.status === 'needs_info';
    var p = JSON.parse(open.proposed_json || '{}'), bs = JSON.parse(open.base_json || '{}');
    Object.keys(proposed).forEach(function (k) {
      if (/_add$/.test(k) && Array.isArray(proposed[k]) && Array.isArray(p[k])) p[k] = p[k].concat(proposed[k].filter(function (x) { return p[k].indexOf(x) < 0; }));
      else if (k === 'notes_add' && p[k]) p[k] = p[k] + '\n' + proposed[k];
      else p[k] = proposed[k];
      if (base[k] !== undefined && bs[k] === undefined) bs[k] = base[k];   // keep the earliest base
    });
    p._contributors = (p._contributors || []).concat([me.nickname || me.sub]).filter(function (x, i, a) { return a.indexOf(x) === i; });
    Ch.update(open, { proposed_json: JSON.stringify(p), base_json: JSON.stringify(bs), status: 'pending', error: '', version: (Number(open.version) || 1) + 1 });
    audit_(me.sub, wasInfo ? 'change.resubmit' : 'change.merge', 'change', open.uuid, null, proposed, 'ok');
    return { id: open.uuid, reopened: wasInfo };
  }
  proposed._contributors = [me.nickname || me.sub];
  var ch = Ch.insert({
    uuid: CORE.uuid(), submission_id: submissionId, venue_uuid: venue.uuid, kind: isNew ? 'new' : 'update',
    proposed_json: JSON.stringify(proposed), base_json: JSON.stringify(base), status: 'pending', decision_reason: '',
    target_master_id: '', target_tab: '', attempts: 0, error: '', created_by: me.sub, created_at: now, decided_by: '', decided_at: '', version: 1
  });
  audit_(me.sub, 'change.create', 'change', ch.uuid, null, proposed, 'ok');
  return { id: ch.uuid, reopened: false };
}
