/**
 * Approvals.gs — review queue and approve/reject.
 * Change status: pending -> approving -> approved | failed (retryable) ; pending -> rejected
 */

function contributorsMap_() {
  var m = {};
  new Tbl('ADMIN', 'Users').all().forEach(function (u) { m[u.line_user_id] = u.nickname || u.display_name || 'unknown'; });
  return m;
}

function listReview_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.VENUE_APPROVER });
  var c = cfg_();
  var open = new Tbl('DB', 'Changes').filter(function (x) { return ['pending', 'failed', 'approving', 'needs_info'].indexOf(x.status) >= 0; });
  var V = new Tbl('DB', 'Venues'), T = new Tbl('DB', 'VenueTasks');
  var names = contributorsMap_();
  var tabs = null, masterErr = '';
  try { tabs = readMasterAll_(); } catch (e) { masterErr = e.message; }
  var items = open.map(function (ch) {
    var v = V.find('uuid', ch.venue_uuid);
    var p = JSON.parse(ch.proposed_json || '{}'), base = JSON.parse(ch.base_json || '{}');
    var current = null, conflicts = [];
    if (v && v.master_id && tabs) {
      var hit = findMasterRow_(v.master_id, tabs);
      if (hit) { current = masterToFields_(hit.rec.cells); conflicts = changeConflicts_(p, base, current); }
    }
    return {
      changeId: ch.uuid, kind: ch.kind, status: ch.status, error: ch.error, createdAt: ch.created_at, by: names[ch.created_by] || '',
      contributors: p._contributors || [], venue: v ? venueOut_(v) : null, proposed: p, base: base, current: current, conflicts: conflicts,
      version: Number(ch.version) || 1, infoNote: ch.info_note || '', infoAt: ch.info_at || '',
      tasks: v ? T.filter(function (t) { return t.venue_uuid === v.uuid && String(t.active) !== 'FALSE'; })
        .map(function (t) { return { project: t.project, task_type: t.task_type, name: t.task_name, posture: t.posture, movement: t.movement, spot: t.spot }; }) : [],
      duplicates: v && ch.kind === 'new' ? CORE.duplicateCandidates(venueOut_(v), V.filter(function (x) { return x.approval_status === 'approved'; }).map(venueOut_), c.duplicateRadiusM || 150) : []
    };
  });
  return { items: items, masterError: masterErr, statuses: c.statuses };
}

/** Field conflicts between what the proposer saw (base) and the master now. Projects compare managed tokens only. */
function changeConflicts_(p, base, current) {
  var fields = Object.keys(p).filter(function (k) { return MASTER_FIELDS.indexOf(k) >= 0 && base[k] !== undefined; });
  var out = [];
  fields.forEach(function (f) {
    var b = f === 'projects' ? [].concat(base[f]).sort().join(',') : base[f];
    var cur = f === 'projects' ? String(current.projects).split(',').filter(Boolean).sort().join(',') : current[f];
    if (!CORE.sameVal(b, cur)) out.push({ field: f, base: String(b), current: String(cur) });
  });
  return out;
}

/** body: { submissionId, changeId, decision:'approve'|'reject'|'needs_info', reason?, opStatus?, overwrite? } */
function decideChange_(b) {
  var me = caller_(b.idToken, { needActive: true, role: ROLES.VENUE_APPROVER });
  checkSubmissionId_(b.submissionId);
  var prior = idemGet_(b.submissionId, me.sub);
  if (prior) return prior;
  var c = cfg_();
  if (b.opStatus && c.statuses.indexOf(b.opStatus) < 0) throw new AppError('invalid', 'Unknown status');
  var reason = CORE.clean(b.reason, 300);
  if (b.decision === 'reject' && !reason) throw new AppError('invalid', 'A reason is required to reject');
  if (b.decision === 'needs_info' && !reason) throw new AppError('invalid', 'Say what information is needed');

  var out = withLock_(function () {
    var Ch = new Tbl('DB', 'Changes'), V = new Tbl('DB', 'Venues');
    var ch = Ch.find('uuid', CORE.clean(b.changeId, 40));
    if (!ch) throw new AppError('not_found', 'Change not found');
    if (ch.status === 'approved' || ch.status === 'rejected') {
      var done = { ok: true, already: ch.status, changeId: ch.uuid };
      idemPut_(b.submissionId, me.sub, 'decideChange', done);
      return done;
    }
    if (b.expectVersion && Number(b.expectVersion) !== Number(ch.version)) {
      throw new AppError('conflict', 'This item changed while you were reviewing. Reload.');
    }
    var v = V.find('uuid', ch.venue_uuid);
    if (!v) throw new AppError('not_found', 'Venue not found');
    var now = CORE.nowIso(), result;

    if (b.decision === 'needs_info') {   // back to the submitter; the venue stays pending
      Ch.update(ch, { status: 'needs_info', info_note: reason, info_at: now, info_by: me.sub, version: (Number(ch.version) || 1) + 1 });
      audit_(me.sub, 'change.needs_info', 'change', ch.uuid, null, { note: reason }, 'ok');
      result = { ok: true, changeId: ch.uuid, status: 'needs_info' };
    } else if (b.decision === 'reject') {
      Ch.update(ch, { status: 'rejected', decision_reason: reason, decided_by: me.sub, decided_at: now });
      V.update(v, ch.kind === 'new'
        ? { approval_status: 'rejected', pending_change: '', updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1 }
        : { pending_change: '', updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1 });
      audit_(me.sub, 'change.reject', 'change', ch.uuid, null, { reason: reason }, 'ok');
      result = { ok: true, changeId: ch.uuid, status: 'rejected' };
    } else if (b.decision === 'approve') {
      try {
        result = approve_(ch, v, b, me, now, c, Ch, V);
      } catch (err) {
        if (err instanceof AppError && (err.code === 'conflict' || err.code === 'duplicate_master')) throw err;   // nothing written
        Ch.update(ch, { status: 'failed', error: String(err.message).slice(0, 500), attempts: (Number(ch.attempts) || 0) + 1 });
        audit_(me.sub, 'change.approve', 'change', ch.uuid, null, null, 'failed: ' + err.message);
        health_('last_approval_error', { at: now, change: ch.uuid, msg: String(err.message).slice(0, 300) });
        throw err;
      }
    } else throw new AppError('invalid', 'decision must be approve, reject or needs_info');

    idemPut_(b.submissionId, me.sub, 'decideChange', result);
    result._notify = { to: ch.created_by, name: v.name_th || v.name_en, masterId: result.masterId || v.master_id || '' };
    return result;
  }, 30000);
  if (out._notify) {
    var nt = out._notify; delete out._notify;
    var msg = out.status === 'approved' ? '✅ อนุมัติแล้ว: ' + nt.name + (nt.masterId ? ' (' + nt.masterId + ')' : '')
      : out.status === 'rejected' ? '❌ ไม่ได้รับอนุมัติ: ' + nt.name + ' — ' + reason
      : out.status === 'needs_info' ? '📝 ขอข้อมูลเพิ่ม: ' + nt.name + ' — ' + reason + '\nเปิดแอป > แท็บ "ของฉัน" เพื่อแก้ไขและส่งใหม่' : '';
    if (msg && nt.to && nt.to !== me.sub) notify_([nt.to], msg);
  }
  return out;
}

function approve_(ch, v, b, me, now, c, Ch, V) {
  var p = JSON.parse(ch.proposed_json || '{}'), base = JSON.parse(ch.base_json || '{}');
  var tabs = readMasterAll_();   // fresh read right before writing
  var managedTokens = c.projects.map(function (x) { return x.masterToken || x.label; });
  var who = me.nickname || me.display_name;
  var noteLine = function (txt) { return '[App ' + now.slice(0, 10) + ' ' + ((p._contributors || [])[0] || '') + '] ' + txt; };
  var status = b.opStatus || p.op_status || '';

  if (ch.kind === 'new') {
    var region = (c.regionMap || []).filter(function (r) { return r.en === v.region; })[0];
    if (!region || !region.tab || !region.prefix) throw new AppError('config', 'No master tab/prefix set for region "' + v.region + '". Ask the admin to set it in RegionMap.');
    var mt = tabs.filter(function (t) { return t.tab === region.tab; })[0];
    if (!mt) throw new AppError('config', 'The Leads master has no "' + region.tab + '" tab yet. Ask the admin to run addOtherProvincesTab() (needs the venue owner\'s OK).');

    // retry after a partial failure: the row may already be there
    var existing = ch.target_master_id ? findMasterRow_(ch.target_master_id, tabs) : null;
    if (existing && CORE.norm(existing.rec.cells['Venue']) === CORE.norm(v.name_th || v.name_en)) {
      return finalizeNew_(ch, v, existing.rec.id, existing.mt.tab, masterToFields_(existing.rec.cells), me, now, Ch, V);
    }
    if (!b.overwrite) {   // same venue already typed into the master by hand?
      var dup = [];
      tabs.forEach(function (t) { t.rows.forEach(function (r) {
        if ((v.name_th && CORE.norm(r.cells['Venue']) === CORE.norm(v.name_th)) || (v.name_en && CORE.norm(r.cells['Venue (English)']) === CORE.norm(v.name_en))) dup.push(r.id);
      }); });
      if (dup.length) throw new AppError('duplicate_master', 'A venue with this name is already in the Leads master: ' + dup.join(', '), { ids: dup });
    }
    var allIds = []; tabs.forEach(function (t) { t.rows.forEach(function (r) { allIds.push(r.id); }); });
    var newId = CORE.nextVenueId(allIds, region.prefix);
    Ch.update(ch, { status: 'approving', target_master_id: newId, target_tab: region.tab, attempts: (Number(ch.attempts) || 0) + 1, error: '' });

    var tasks = new Tbl('DB', 'VenueTasks').filter(function (t) { return t.venue_uuid === v.uuid && String(t.active) !== 'FALSE'; });
    var vals = {};
    vals['Venue ID'] = newId;
    vals['Venue'] = v.name_th || v.name_en;
    vals['Venue (English)'] = v.name_en || '';
    vals['City'] = v.region;
    vals['Projects'] = CORE.mergeProjects('', projectTokens_(String(v.projects).split(',').filter(Boolean), c), managedTokens);
    vals['Industry'] = v.industry || '';
    vals['Environment type'] = v.environment_type || '';
    vals['Task types'] = CORE.unionList('', tasks.map(function (t) { return t.task_type; }));
    vals['Status'] = status || c.defaultStatus;
    vals['Lead (our side)'] = v.lead || '';
    vals['Venue contact'] = v.contact || '';
    vals['Address'] = v.address || '';
    vals['Google Maps'] = v.maps_url || (v.lat !== '' ? 'https://maps.google.com/?q=' + v.lat + ',' + v.lng : '');
    vals['Example tasks'] = CORE.appendTasks('', tasks.map(function (t) { return t.task_name; }));
    vals['Notes'] = p.notes_add ? noteLine(p.notes_add) : '';
    if (v.capacity) Object.assign(vals, capCells_(mt, v.capacity));
    if (v.hours) {
      if (mt.idx['Opening hours'] !== undefined) vals['Opening hours'] = v.hours;
      else vals['Notes'] = (vals['Notes'] ? vals['Notes'] + '\n' : '') + noteLine('Opening hours: ' + v.hours);
    }
    Object.keys(vals).forEach(function (k) { if (vals[k] === '') delete vals[k]; });
    appendMasterRow_(mt, vals);
    audit_(me.sub, 'master.append', 'master_row', newId, null, vals, 'ok');
    var fresh = findMasterRow_(newId, [readMasterTab_(region.tab)]);
    if (!fresh) throw new AppError('server', 'Row written but not found on re-read; retry approval');
    return finalizeNew_(ch, v, newId, region.tab, masterToFields_(fresh.rec.cells), me, now, Ch, V);
  }

  // ---- update an existing master venue ----
  if (!v.master_id) throw new AppError('invalid', 'Venue has no Venue ID');
  var hit = findMasterRow_(v.master_id, tabs);
  if (!hit) throw new AppError('not_in_master', v.master_id + ' is no longer in the Leads master');
  var cur = masterToFields_(hit.rec.cells);
  var confl = changeConflicts_(p, base, cur);
  if (confl.length && !b.overwrite) throw new AppError('conflict', 'The Leads master was edited after this was proposed', { conflicts: confl });

  var cells = hit.rec.cells, w = {}, hoursNote = '';
  MASTER_FIELDS.forEach(function (f) {
    if (p[f] === undefined || f === 'op_status') return;
    if (f === 'projects') w['Projects'] = CORE.mergeProjects(cells['Projects'], projectTokens_(p.projects, c), managedTokens);
    else if (f === 'capacity') Object.assign(w, capCells_(hit.mt, p.capacity));
    else if (f === 'hours') { if (hit.mt.idx['Opening hours'] !== undefined) w['Opening hours'] = p.hours; else hoursNote = p.hours ? 'Opening hours: ' + p.hours : ''; }
    else w[FIELD_HEADER[f]] = p[f];
  });
  if (status) w['Status'] = status;
  if (p.task_types_add) w['Task types'] = CORE.unionList(cells['Task types'], p.task_types_add);
  if (p.example_tasks_add) w['Example tasks'] = CORE.appendTasks(cells['Example tasks'], p.example_tasks_add);
  var addNotes = [p.notes_add, hoursNote].filter(Boolean).map(noteLine).join('\n');
  if (addNotes) w['Notes'] = (cells['Notes'] ? cells['Notes'] + '\n' : '') + addNotes;
  Object.keys(w).forEach(function (h) { if (CORE.sameVal(w[h], cells[h])) delete w[h]; });

  Ch.update(ch, { status: 'approving', target_master_id: v.master_id, target_tab: hit.mt.tab, attempts: (Number(ch.attempts) || 0) + 1, error: '' });
  var before = {}; Object.keys(w).forEach(function (h) { before[h] = cells[h]; });
  var written = writeMasterCells_(hit.mt, hit.rec.row, w, hit.rec.formulas);
  SpreadsheetApp.flush();
  audit_(me.sub, 'master.update', 'master_row', v.master_id, before, written, 'ok');

  var after = masterToFields_(findMasterRow_(v.master_id, [readMasterTab_(hit.mt.tab)]).rec.cells);
  var patch = { pending_change: '', updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1, master_synced_at: now };
  MASTER_FIELDS.concat(['task_types', 'example_tasks', 'notes', 'lead']).forEach(function (f) { patch[f] = after[f] !== undefined ? after[f] : (p[f] !== undefined ? p[f] : v[f]); });
  V.update(v, patch);
  Ch.update(ch, { status: 'approved', decided_by: me.sub, decided_at: now, error: '' });
  audit_(me.sub, 'change.approve', 'change', ch.uuid, null, { master_id: v.master_id }, 'ok');
  return { ok: true, changeId: ch.uuid, status: 'approved', masterId: v.master_id, written: Object.keys(written) };
}

function finalizeNew_(ch, v, newId, tab, fields, me, now, Ch, V) {
  var patch = { master_id: newId, master_tab: tab, approval_status: 'approved', pending_change: '', in_master: true,
    master_synced_at: now, updated_by: me.sub, updated_at: now, version: (Number(v.version) || 1) + 1 };
  MASTER_FIELDS.concat(['task_types', 'example_tasks', 'notes', 'lead']).forEach(function (f) { patch[f] = fields[f] !== undefined ? fields[f] : v[f]; });   // hours stays from the app when the tab has no column
  V.update(v, patch);
  Ch.update(ch, { status: 'approved', target_master_id: newId, target_tab: tab, decided_by: me.sub, decided_at: now, error: '' });
  audit_(me.sub, 'change.approve', 'change', ch.uuid, null, { master_id: newId, tab: tab }, 'ok');
  return { ok: true, changeId: ch.uuid, status: 'approved', masterId: newId };
}
