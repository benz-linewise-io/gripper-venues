// Demo mode for UI review only: open index.html?mock=1 (add &as=staff, &as=new, &client=1 to try other views).
// All data below is INVENTED. No real venues, contacts or staff. Nothing is sent anywhere.
(function () {
  const qs = new URLSearchParams(location.search);
  if (qs.get('mock') !== '1') return;
  const as = qs.get('as') || 'admin', inClient = qs.get('client') === '1';
  const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '');
  const token = 'x.' + b64({ sub: 'Umock-' + as, exp: Math.floor(Date.now() / 1000) + (+new URLSearchParams(location.search).get('exp') || 3600) }) + '.y';
  const now = () => new Date().toISOString();
  const id = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const cfg = {
    projects: [{ key: 'guava', label: 'Guava', regions: ['Bangkok', 'Samut Sakhon', 'Ubon Ratchathani', 'Sakon Nakhon'] }, { key: 'grape', label: 'Grape', regions: ['Bangkok', 'Samut Sakhon'] }, { key: 'rose', label: 'Rose', regions: ['Bangkok', 'Ubon Ratchathani'] }],
    reviewerMention: '@Approver',
    taskTypes: ['Packing and bagging', 'Labelling', 'Sorting and grading', 'Folding', 'Assembly and fastening', 'Inspection', 'Cleaning and wiping', 'Stocking and shelving', 'Picking orders', 'Counting and inventory', 'Weighing', 'Checkout', 'Loading and moving'],
    statuses: ['TBC', 'Shortlisted', 'OK to go in', 'Contract pending', 'Scheduled', 'Active', 'Filmed', 'Dropped'],
    environmentTypes: ['Real environment, real task', 'Real environment, staged task'], defaultStatus: 'TBC',
    regionMap: [['กรุงเทพมหานคร', 'Bangkok'], ['สมุทรสาคร', 'Samut Sakhon'], ['อุบลราชธานี', 'Ubon Ratchathani'], ['สกลนคร', 'Sakon Nakhon'], ['นนทบุรี', 'Nonthaburi'], ['เชียงใหม่', 'Chiang Mai'], ['ชลบุรี', 'Chonburi']].map(([th, en]) => ({ th, en })),
    hereRadiusM: 200, duplicateRadiusM: 150, staleAfterMin: 45,
    features: new URLSearchParams(location.search).get('old') ? [] : ['photo', 'mine', 'needs_info', 'follow_up', 'ping', 'sync_now', 'bulk_users', 'hours', 'capacity']
  };
  const photos = {};
  const V = (mid, th, en, region, projects, lat, lng, st, extra) => Object.assign({ uuid: id(), master_id: mid, name_th: th, name_en: en, region, projects, industry: 'Retail', environment_type: 'Real environment, real task', task_types: '', op_status: st, approval_status: mid ? 'approved' : 'pending_new', pending: !mid, lead: 'Demo', contact: 'คุณเอ 080-000-0000', address: '', maps_url: '', notes: '', lat, lng, gps_source: lat ? 'gps' : '', gps_accuracy_m: lat ? 9 : '', gps_verified: !!lat, in_master: true, version: 1 }, extra || {});
  const venues = [
    V('BKK-01', 'ร้านตัวอย่าง กล่องดี', 'Demo Box Shop', 'Bangkok', ['grape', 'guava'], 13.7466, 100.5101, 'Active', { capacity: '{"max":4,"grape":2,"guava":2}' }),
    V('BKK-02', 'โกดังทดลอง บางซื่อ', 'Demo Warehouse Bang Sue', 'Bangkok', ['guava'], 13.8030, 100.5370, 'OK to go in', { industry: 'Logistics and warehouse', capacity: '{"max":2,"guava":2}' }),
    V('BKK-03', 'ร้านผ้าตัวอย่าง', 'Demo Fabric Store', 'Bangkok', ['grape'], 13.7440, 100.4990, 'Filmed', { industry: 'Textile and clothing' }),
    V('BKK-04', 'ร้านยาทดสอบ', 'Demo Pharmacy', 'Bangkok', [], 13.7180, 100.4560, 'TBC', { industry: 'Pharmacy', gps_source: 'link', gps_verified: false, gps_accuracy_m: '' }),
    V('BKK-05', 'ครัวกลางตัวอย่าง', 'Demo Central Kitchen', 'Bangkok', ['guava'], null, null, 'Scheduled', { industry: 'Food and beverage', maps_url: 'https://maps.app.goo.gl/demo' }),
    V('BKK-06', 'ร้านเลิกใช้', 'Dropped Demo', 'Bangkok', ['guava'], 13.73, 100.55, 'Dropped'),
    V('WH-01', 'โกดังจำลอง 1', 'Demo staged warehouse 1', 'Samut Sakhon', ['grape'], 13.5470, 100.2740, 'Contract pending', { environment_type: 'Real environment, staged task' }),
    V('UBN-01', 'ร้านวัสดุตัวอย่าง', 'Demo Building Supply', 'Ubon Ratchathani', [], 15.2440, 104.8470, 'OK to go in'),
    V('SKN-01', 'ร้านเล็บตัวอย่าง', 'Demo Nail Shop', 'Sakon Nakhon', [], 17.1550, 104.1350, 'OK to go in'),
    V('', 'ร้านใหม่รอตรวจ', 'Demo New Lead', 'Bangkok', ['grape'], 13.7600, 100.5300, 'TBC', { lead: 'Demo A' })
  ];
  const tasks = [
    { uuid: id(), venue_uuid: venues[0].uuid, project: 'grape', task_type: 'Folding', name: 'Folding boxes', posture: 'standing', movement: 'stationary', spot: 'Back room', version: 1 },
    { uuid: id(), venue_uuid: venues[0].uuid, project: 'guava', task_type: 'Labelling', name: 'Applying stickers to boxes', posture: 'sitting', movement: 'stationary', spot: '', version: 1 },
    { uuid: id(), venue_uuid: venues[1].uuid, project: 'guava', task_type: 'Loading and moving', name: 'Moving parts bins', posture: 'standing', movement: 'ambulatory', spot: 'Zone A', version: 1 }
  ];
  const catalog = [...new Map(tasks.map(t => [t.name, { uuid: id(), task_type: t.task_type, name: t.name, projects: [t.project] }])).values()]
    .concat([{ uuid: id(), task_type: 'Packing and bagging', name: 'Bubble wrapping', projects: ['grape'] }, { uuid: id(), task_type: 'Sorting and grading', name: 'Sorting screws', projects: ['guava'] }]);
  const changes = [
    { changeId: id(), kind: 'new', status: 'pending', venue_uuid: venues[9].uuid, createdAt: now(), contributors: ['Demo A'], version: 1, proposed: { name_th: 'ร้านใหม่รอตรวจ', name_en: 'Demo New Lead', region: 'Bangkok', projects: ['grape'], industry: 'Retail', op_status: 'TBC', contact: 'คุณเอ 080-000-0000', maps_url: 'https://maps.google.com/?q=13.76,100.53' }, base: {}, current: null, conflicts: [] },
    { changeId: id(), kind: 'update', status: 'pending', venue_uuid: venues[1].uuid, createdAt: now(), contributors: ['Demo B'], version: 1, proposed: { contact: 'คุณบี 081-111-1111', example_tasks_add: ['Moving parts bins'], task_types_add: ['Loading and moving'] }, base: { contact: 'คุณเอ 080-000-0000' }, current: { contact: 'คุณซี 082-222-2222 (edited in sheet)' }, conflicts: [{ field: 'contact', base: 'คุณเอ 080-000-0000', current: 'คุณซี 082-222-2222 (edited in sheet)' }] }
  ];
  venues[1].pending = true;
  const users = [
    { line_user_id: 'U1', nickname: 'Demo A', display_name: 'Demo A', roles: 'staff', projects: '', status: 'requested', notes: 'requested: grape', requested_at: now(), last_seen_at: now() },
    { line_user_id: 'U2', nickname: 'Demo B', display_name: 'Demo B', roles: 'staff', projects: 'guava', status: 'active', notes: '', requested_at: now(), last_seen_at: now() },
    { line_user_id: 'U3', nickname: 'Demo C', display_name: 'Demo C', roles: 'staff', projects: '', status: 'requested', notes: '', requested_at: now(), last_seen_at: now() },
    { line_user_id: 'UME', nickname: 'Demo', display_name: 'Demo user', roles: 'admin,staff', projects: 'all', status: 'active', notes: '', requested_at: now(), last_seen_at: now() }
  ];
  const subs = {};
  let status = as === 'new' ? 'new' : 'active';
  const me = () => ({ line_user_id: 'UME', status, nickname: 'Demo', display_name: 'Demo user', roles: as === 'admin' ? ['admin', 'staff'] : ['staff'], projects: as === 'staff' ? ['grape'] : ['guava', 'grape', 'rose'] });
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9฀-๿]/g, '');
  const out = v => Object.assign({}, v);

  window.GV_MOCK = {
    _venues: venues,   // test hook
    liff: {
      init: async () => { }, isLoggedIn: () => true, isInClient: () => inClient, login() { }, logout() { },
      getIDToken: () => token, getContext: () => (inClient ? { type: 'group' } : { type: 'external' }), isApiAvailable: () => true,
      sendMessages: async m => { (window.__posted = window.__posted || []).push(m[0].text); console.log('[mock] LINE post:\n' + m[0].text); }
    },
    async api(b) {
      await delay(b.action === 'submitVenue' ? 900 : 250);   // saving is the slow call in real life
      if (window.__offline) return { ok: false, code: 'network' };   // test hook: no signal
      if (b._t) (window.__timings = window.__timings || []).push(...b._t);
      switch (b.action) {
        case 'timing': return { ok: true };
        case 'bootstrap': return { ok: true, me: me(), config: status === 'active' ? cfg : { projects: cfg.projects }, sync: { lastOk: new Date(Date.now() - 6 * 60000).toISOString() } };
        case 'requestAccess': status = 'requested'; return { ok: true, status };
        case 'listVenues': return { ok: true, venues: venues.filter(v => v.approval_status !== 'rejected').map(out), tasks: tasks.slice(), catalog, sync: { lastOk: new Date(Date.now() - 6 * 60000).toISOString() } };
        case 'ping': return { ok: true };
        case 'syncNow': window.__synced = (window.__synced || 0) + 1; return { ok: true, health: {} };
        case 'uploadPhoto': { if (!/^data:image\/jpeg;base64,/.test(b.data) && !/^[A-Za-z0-9+/=]+$/.test(b.data)) return { ok: false, code: 'invalid', message: 'not a jpeg' }; const pid = 'ph-' + b.submissionId; photos[pid] = b.data.replace(/^data:image\/jpeg;base64,/, ''); return { ok: true, photoId: pid }; }
        case 'getPhoto': { const v = venues.find(x => x.uuid === b.venueUuid); return v && v.photo_id ? { ok: true, data: photos[v.photo_id] } : { ok: false, code: 'not_found', message: 'No photo' }; }
        case 'setFollowUp': { const v = venues.find(x => x.uuid === b.venueUuid); v.follow_up_at = b.date; v.follow_up_note = b.date ? b.note : ''; return { ok: true, venue: out(v) }; }
        case 'mySubmissions': { const items = changes.filter(c => (c.contributors || []).includes('Demo')).map(c => { const v = venues.find(x => x.uuid === c.venue_uuid); return { changeId: c.changeId, kind: c.kind, status: c.status, reason: c.reason || '', infoNote: c.infoNote || '', createdAt: c.createdAt, venue: v ? { uuid: v.uuid, name: v.name_th || v.name_en, master_id: v.master_id, region: v.region } : null }; }).reverse(); return { ok: true, items, needsInfo: items.filter(x => x.status === 'needs_info').length }; }
        case 'resolveLink': return { ok: true, coords: { lat: 13.7650, lng: 100.5380 }, state: 'ok' };
        case 'submissionStatus': return { ok: true, found: !!subs[b.submissionId], result: subs[b.submissionId] };
        case 'submitVenue': {
          if (subs[b.submissionId]) return subs[b.submissionId];
          const f = b.venue;
          let v = b.venueUuid ? venues.find(x => x.uuid === b.venueUuid) : null;
          if (v && b.baseVersion !== v.version) return { ok: false, code: 'conflict', message: 'conflict' };
          if (!v && !b.confirmNotDuplicate) {
            const c = venues.filter(x => (f.name_th && norm(x.name_th) === norm(f.name_th)) || (f.name_en && norm(x.name_en) === norm(f.name_en)));
            if (c.length) return { ok: false, code: 'duplicate', candidates: c.map(x => ({ uuid: x.uuid, master_id: x.master_id, name: x.name_th, why: ['name'] })) };
          }
          const isNew = !v;
          if (isNew) { v = V('', f.name_th, f.name_en, f.region, f.projects, null, null, f.op_status || 'TBC', { contact: f.contact, address: f.address, industry: f.industry, maps_url: f.maps_url, hours: f.hours || '', capacity: typeof f.capacity === 'object' ? JSON.stringify(f.capacity) : (f.capacity || ''), lead: 'Demo' }); venues.push(v); }
          else if (f.hours !== undefined) v.hours = f.hours;
          if (v && f.capacity !== undefined) v.capacity = typeof f.capacity === 'object' ? JSON.stringify(f.capacity) : f.capacity;
          if (b.photoId) { v.photo_id = b.photoId; v.has_photo = true; }
          if (b.gps) Object.assign(v, { lat: b.gps.lat, lng: b.gps.lng, gps_source: b.gps.source, gps_accuracy_m: b.gps.accuracy, gps_verified: b.gps.source === 'gps' && b.gps.accuracy <= 100 });
          (b.tasks || []).forEach(t => {
            const ex = t.uuid && tasks.find(x => x.uuid === t.uuid);
            if (t.remove) { if (ex) tasks.splice(tasks.indexOf(ex), 1); return; }
            if (ex) Object.assign(ex, t); else tasks.push(Object.assign({ uuid: id(), venue_uuid: v.uuid }, t));
            if (!catalog.find(c => norm(c.name) === norm(t.name))) catalog.push({ uuid: id(), task_type: t.task_type, name: t.name, projects: [t.project] });
          });
          v.version++; v.pending = true;
          const open = changes.find(c => c.venue_uuid === v.uuid && ['pending', 'needs_info'].includes(c.status));
          if (open) { open.status = 'pending'; const r = { ok: true, venue: out(v), changeId: open.changeId, isNew: false, changed: ['contact'], savedAt: now() }; subs[b.submissionId] = r; return r; }
          const ch = { changeId: id(), kind: isNew ? 'new' : 'update', status: 'pending', venue_uuid: v.uuid, createdAt: now(), contributors: ['Demo'], version: 1, proposed: isNew ? Object.assign({}, f) : { contact: f.contact }, base: {}, current: isNew ? null : { contact: v.contact }, conflicts: [] };
          changes.push(ch);
          const r = { ok: true, venue: out(v), changeId: ch.changeId, isNew, changed: isNew ? [] : ['contact'].concat(b.gps ? ['gps'] : []), savedAt: now() };
          subs[b.submissionId] = r; return r;
        }
        case 'listReview': return { ok: true, statuses: cfg.statuses, items: changes.filter(c => ['pending', 'needs_info'].includes(c.status)).map(c => Object.assign({}, c, { venue: out(venues.find(v => v.uuid === c.venue_uuid)), tasks: tasks.filter(t => t.venue_uuid === c.venue_uuid), duplicates: [] })) };
        case 'decideChange': {
          const c = changes.find(x => x.changeId === b.changeId), v = venues.find(x => x.uuid === c.venue_uuid);
          if (b.decision === 'needs_info') { c.status = 'needs_info'; c.infoNote = b.reason; c.infoAt = now(); return { ok: true, status: 'needs_info' }; }
          if (b.decision === 'reject') { c.status = 'rejected'; if (c.kind === 'new') v.approval_status = 'rejected'; v.pending = false; return { ok: true, status: 'rejected' }; }
          if (c.conflicts.length && !b.overwrite) return { ok: false, code: 'conflict', message: 'conflict', extra: { conflicts: c.conflicts } };
          c.status = 'approved'; v.pending = false;
          if (c.kind === 'new') { v.master_id = 'BKK-07'; v.approval_status = 'approved'; }
          if (b.opStatus) v.op_status = b.opStatus;
          return { ok: true, status: 'approved', masterId: v.master_id };
        }
        case 'listUsers': return { ok: true, users: users.slice() };
        case 'decideUsers': { const results = b.items.map(it => { const u = users.find(x => x.line_user_id === it.lineUserId); if (!u) return { ok: false, lineUserId: it.lineUserId, message: 'not found' }; if (u.line_user_id === 'UME' && it.roles && !it.roles.includes('admin')) return { ok: false, lineUserId: u.line_user_id, message: 'You cannot remove your own admin role' }; if (it.userAction !== 'update') u.status = it.userAction === 'disable' ? 'disabled' : 'active'; if (it.roles) u.roles = it.roles.concat('staff').join(','); return { ok: true, lineUserId: u.line_user_id, user: Object.assign({}, u) }; }); return { ok: true, results, saved: results.filter(r => r.ok).length }; }
        case 'decideUser': { const u = users.find(x => x.line_user_id === b.lineUserId); u.status = b.userAction === 'disable' ? 'disabled' : 'active'; if (b.projects) u.projects = b.projects.join(','); if (b.roles) u.roles = b.roles.join(','); return { ok: true, user: Object.assign({}, u) }; }
        default: return { ok: false, code: 'bad_request' };
      }
    }
  };
})();
