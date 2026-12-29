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
    features: new URLSearchParams(location.search).get('old') ? [] : ['photo', 'mine', 'needs_info', 'follow_up', 'ping', 'sync_now', 'bulk_users', 'hours', 'capacity', 'attend', 'att_bulk']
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
  const me = () => ({ line_user_id: 'UME', status, nickname: 'Demo', display_name: 'Demo user', roles: as === 'admin' ? ['admin', 'staff'] : ['staff'], grape_dc: as === 'dc' || as === 'dcsup', projects: as === 'staff' || /^dc/.test(as) ? ['grape'] : ['guava', 'grape', 'rose'] });
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9฀-๿]/g, '');
  const out = v => Object.assign({}, v);


  // ---- Grape attendance demo (as=dc linked DC, as=dcnew not linked, as=admin lead). INVENTED data. ----
  const attPractice = qs.get('practice') !== '0';
  const attVen = [{ uuid: 'mv1', id: 'BKK-20', name: 'ร่วมแสงศิลป์ 1 (ตัวอย่าง)', lat: 13.7465, lng: 100.5348, start: '09:00', practice: false },
    { uuid: 'mv2', id: 'BKK-21', name: 'ร่วมแสงศิลป์ 2 (ตัวอย่าง)', lat: 13.7466, lng: 100.5350, start: '', practice: false },
    { uuid: 'mv3', id: 'BKK-22', name: 'NSP (ตัวอย่าง)', lat: 13.80, lng: 100.60, start: '08:30', practice: false },
    { uuid: 'PRAC-TDP', id: 'PRAC-TDP', name: 'True Digital Park (ฝึกใช้งาน)', lat: 13.6856, lng: 100.6106, start: '09:00', practice: true, radiusM: 400 }];
  const attReview = [
    { employee_id: 'VN-TH-92', name: 'สอง', date: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), type: 'work', status: 'worked', firstVenue: 'ร่วมแสงศิลป์ 1', venueStart: '09:00', firstCheckin: '09:12', finalEod: '17:40', cap: '17:00', net: 6.8, normal: 6.8, ot15: 0, ot1: 0, ot3: 0, hoursStatus: 'final', travel: 'Ineligible', travelReason: 'สาย 12 นาที',
      items: [{ key: 'late:x1', type: 'late', th: 'เข้างานสาย', fix: 'ack', blocks: '', session: 'x1' }, { key: 'over_end:x1', type: 'over_end', th: 'ส่ง EOD หลังเวลาเลิกงาน (ชั่วโมงถูกตัดที่เวลาเลิก)', fix: 'extra_ot', blocks: '', session: 'x1' }] },
    { employee_id: 'VN-TH-93', name: 'สาม', date: '2026-12-18', type: 'work', status: 'worked', firstVenue: 'NSP', venueStart: '', firstCheckin: '08:50', finalEod: '', cap: '21:00', net: 0, normal: 0, ot15: 0, ot1: 0, ot3: 0, hoursStatus: 'pending', travel: 'Pending', travelReason: 'ร้านแรกไม่มีเวลาเริ่ม',
      items: [{ key: 'no_start_time:x2', type: 'no_start_time', th: 'ร้านยังไม่มีเวลาเริ่มงาน', fix: 'schedule', blocks: 'travel', session: 'x2' }, { key: 'missing_eod:x2', type: 'missing_eod', th: 'ไม่มี EOD', fix: 'eod', blocks: 'hours', session: 'x2' },
        { key: 'short_day', type: 'short_day', th: 'ถ่ายไม่ถึง 5 ชม. (รวม 3.5 ชม.)', fix: 'short', blocks: '', session: '', note: 'สถานที่ปิด / ไม่มีงานให้ถ่าย — ร้านปิดก่อนเวลา' }] }
  ];
  ['ก้อง|08:54|08:30|late', 'เต้ย|08:20|09:00|far_first', 'มาร์ค|09:16|08:30|late', 'Bank|08:55|08:00|late'].forEach((x, i) => { const [n, ci, vs, ty] = x.split('|');
    attReview.push({ employee_id: 'VN-TH-X' + i, name: n, date: '2026-12-17', type: 'work', status: 'worked', firstVenue: 'NSP', venueStart: vs, firstCheckin: ci, finalEod: '', cap: '20:00', net: 0, hoursStatus: 'pending', travel: 'Ineligible', travelReason: ty === 'late' ? 'สาย' : 'ร้านแรกไกลเกิน 200 ม.',
      items: [{ key: ty + ':y' + i, type: ty, th: ty === 'late' ? 'เข้างานสาย' : 'ร้านแรก: ไกลเกิน 200 ม.', fix: 'ack', blocks: '', session: 'y' + i }] }); });
  const attKits = Array.from({ length: 20 }, (_, i) => 'GR' + String(i + 1).padStart(2, '0'));
  const attDcs = Array.from({ length: 10 }, (_, i) => ({ employee_id: 'VN-TH-' + (91 + i), project_id: 'GRA-TH-' + String(i + 1).padStart(3, '0'), name: 'พนักงานตัวอย่าง ' + (i + 1), name_th: 'พนักงานตัวอย่าง ' + (i + 1), kit: i < 6 ? 'GR' + (11 + i) : '', consent: i < 7, linked: i < 5, line_user_id: i < 5 ? 'Udemo' + i : '' }));
  attDcs[0].line_user_id = 'UME'; attDcs[0].name = 'เดโม'; attDcs[0].kit = 'GR11';
  if (as === 'dcsup') Object.assign(attDcs[0], { project_id: 'SUP', kit: 'NONE', name: 'แบงค์', internal: true, sup: true });   // like the real Bank: internal + supervisor
  if (as === 'admin') attDcs.push({ employee_id: 'VN-TH-020', project_id: 'SUP', name: 'แบงค์', name_th: 'แบงค์', kit: 'NONE', consent: true, linked: true, line_user_id: 'Usup', internal: true, sup: true });
  if (as === 'admin') attDcs.push({ employee_id: 'INT-ABC123', project_id: 'INT', name: 'ทีมงาน', name_th: 'ทีมงาน', kit: '', consent: true, linked: true, line_user_id: 'Uint', internal: true, sup: false });
  attDcs.forEach((d, i) => { d.nickname = ['เดโม', 'บี', 'ซี', 'ดี', 'อี', 'เอฟ', 'ฝน', 'เอช', 'ไอ', 'เจ'][i]; d.line_name = d.linked ? 'LINE ' + d.nickname : ''; });
  attDcs[9].name_th = attDcs[9].name = ''; attDcs[9].nickname = ''; attDcs[9].kit = '';   // a no-show with no name in HR (hidden in the roster)
  const attSess = JSON.parse(sessionStorage.getItem('mock_attSess') || '[]');   // survives the simulated app close (reload)
  const attSave = () => sessionStorage.setItem('mock_attSess', JSON.stringify(attSess));
  const attUsers = [{ line_user_id: 'Ureq1', nickname: 'ต้น', display_name: 'Ton 🌱', status: 'requested' }, { line_user_id: 'Ureq2', nickname: 'ฝน', display_name: 'Fon', status: 'requested' }];
  const attOut = s => Object.assign({}, s);
  const tkList = JSON.parse(sessionStorage.getItem('mock_tkList') || 'null') || ['packing_pencil', 'cable_packaging__adapter_kit_boxing', 'pack_towels_into_bags', 'product_bubble_wrapping', 'shipping_box_folding_and_sealing'];
  const tkMine = JSON.parse(sessionStorage.getItem('mock_tkMine') || '[]');
  async function attMock(b) {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const joined = sessionStorage.getItem('mock_attInt') === '1';
    const dc = as === 'dcnew' ? (joined ? { employee_id: 'INT-DEMO', project_id: 'INT', name: 'ทีมงานเดโม', kit: '', consent: true, linked: true, internal: true, sup: false } : null) : attDcs[0];
    switch (b.action) {
      case 'attJoinInternal': if (b.code !== 'team1234') return { ok: false, code: 'invalid', message: 'รหัสทีมงานไม่ถูกต้อง' }; sessionStorage.setItem('mock_attInt', '1'); return { ok: true, dc: { employee_id: 'INT-DEMO', internal: true } };
      case 'attDayEods': if (b.employeeId === 'VN-TH-020') { const kept = JSON.parse(sessionStorage.getItem('mock_cams') || 'null'); return { ok: true, eods: [{ eod_id: 'sup1', venue_name: 'ร่วมแสงศิลป์ 1 (ตัวอย่าง)', kit: 'NONE', filmed_hours: 13, sd_cards: 3, original_hours: 13, original_sd: 3, fixed: !!kept, mode: 'official', cams: kept || ['GR01', 'GR02', 'GR03'].map(k => ({ kit: k, filmed_hours: 4.33, sd_cards: 1 })) }] }; }
      return { ok: true, eods: [{ eod_id: 'me1', venue_name: 'สยามฟิลเตอร์ (ตัวอย่าง)', kit: 'GR14', submit_time: new Date().toISOString(), filmed_hours: +(sessionStorage.getItem('mock_fix_h') || 2.5), sd_cards: 3, original_hours: 2.5, original_sd: 3, fixed: !!sessionStorage.getItem('mock_fix_h'), mode: 'official' }] };
      case 'attFixEod': if (b.cams) { const k = b.cams.filter(c => c.keep); sessionStorage.setItem('mock_cams', JSON.stringify(k.map(c => ({ kit: c.kit, filmed_hours: c.filmedHours, sd_cards: c.sdCards })))); return { ok: true, eod: { eod_id: b.eodId, removed: b.cams.filter(c => !c.keep).map(c => c.kit) } }; }
      case 'attFixEod': if (!b.reason || b.reason.length < 3) return { ok: false, code: 'invalid', message: 'กรุณาตรวจชั่วโมง / SD / เหตุผล' }; sessionStorage.setItem('mock_fix_h', b.filmedHours); return { ok: true, eod: { eod_id: b.eodId, filmed_hours: b.filmedHours, sd_cards: b.sdCards, fixed: true } };
      case 'attDayInfo': return { ok: true, approver: true, day: { status: 'worked', travel: sessionStorage.getItem('mock_tr') || 'Ineligible', travelReason: 'สาย 46 นาที', net: 7 }, decided: sessionStorage.getItem('mock_tr') ? 'allow' : '' };
      case 'attSetInternalCode': return String(b.code || '').length < 4 ? { ok: false, code: 'invalid', message: 'รหัสต้องยาว 4–32 ตัว' } : { ok: true, set: true };
      case 'attBootstrap': return { ok: true, enabled: true, lead: as === 'admin', today, practiceToday: attPractice, cfg: { gpsRadiusM: 200, branchPickM: 50, gpsPoorAccM: 100, kits: attKits, supKits: attKits.slice(0, 10), supRooms: [{ id: 'BKK-20', label: '1', name: 'ร่วมแสงศิลป์ 1' }, { id: 'BKK-21', label: '2', name: 'ร่วมแสงศิลป์ 2', kits: ['GR04', 'GR05', 'GR06'] }], maxFilmedHours: 16, maxSdCards: 30, practiceForce: false }, venues: attVen, dc: dc && Object.assign({}, dc), sessions: attSess.filter(s => s.employee_id === 'VN-TH-91').map(attOut), verified: dc && !dc.sup ? [['2026-12-19', 4.2, 5], ['2026-12-20', 4.5, 5]] : [], tasks: { list: tkList, byVenue: { 'BKK-20': ['pack_towels_into_bags', 'packing_pencil'] } }, myTasks: tkMine };
      case 'attPhoto': { const n = +(sessionStorage.getItem('mock_photo_n') || 0) + 1; sessionStorage.setItem('mock_photo_n', n); await new Promise(r => setTimeout(r, +(sessionStorage.getItem('mock_photo_ms') || 300))); return { ok: true, photoId: 'ph-' + n }; }
      case 'attCheckIn': {
        sessionStorage.setItem('mock_lastCheckin', JSON.stringify({ photoId: b.photoId || '', hasPhoto: !!b.photo }));
        if (attSess.some(s => s.employee_id === 'VN-TH-91' && s.status === 'open' && s.session_id !== b.replaceSessionId)) return { ok: false, code: 'open_session', message: 'ยังมีงานที่ยังไม่ได้ส่ง EOD' };
        const v = attVen.find(x => x.uuid === b.venueUuid);
        if (b.replaceSessionId) { const o = attSess.find(s => s.session_id === b.replaceSessionId); if (o) o.status = 'replaced'; }
        const s = { session_id: b.sessionId, employee_id: 'VN-TH-91', work_date: today, mode: attPractice || v.practice ? 'practice' : 'official', seq: 1, venue_uuid: v.uuid, venue_name: v.name, photo_time: b.photoTime, kit: b.kit, flags: [], status: 'open', eod: null, posted: !!b.posted };
        attSess.unshift(s); attSave(); return { ok: true, session: Object.assign(attOut(s), { photo_url: 'https://lh3.googleusercontent.com/d/demo-photo' }) };
      }
      case 'attEod': { const s = attSess.find(x => x.session_id === b.sessionId); if (!s) return { ok: false, code: 'not_found', message: 'not found' }; sessionStorage.setItem('mock_lastEod', JSON.stringify(b)); { const vv = attVen.find(x => x.uuid === s.venue_uuid) || {}; const rows = (b.cycles || []).map(c => [today, vv.id || '', s.kit, c.task, c.sec, c.typed]).concat(...(b.cameras || []).map(cm => (cm.cycles || []).map(c => [today, cm.room || vv.id || '', cm.kit, c.task, c.sec, c.typed]))); sessionStorage.setItem('mock_tkMine', JSON.stringify(rows.concat(tkMine))); } s.status = 'closed'; s.eod = { posted: !!b.posted, eod_id: 'eod-' + s.session_id, submit_time: b.submitTime, filmed_hours: b.filmedHours, sd_cards: b.sdCards, kit_condition: b.kitCondition, kit_note: b.kitNote || '', issues: b.issues || '', distance_m: 40, flags: b.filmedHours * 3600e3 > Date.parse(b.submitTime) - Date.parse(s.photo_time) + 900e3 ? ['filmed_over_span'] : [],
        edits_left: 3, edit_why: '', edit_count: 0, cams: (b.cameras || []).map(c => ({ kit: c.kit, venue_id: c.room || '', hrs: c.filmedHours, sd: c.sdCards, cond: c.kitCondition, note: c.kitNote || '' })),
        cycles: (b.cycles || []).map(c => ({ kit: s.kit, task: c.task, sec: c.sec })).concat(...(b.cameras || []).map(c => (c.cycles || []).map(x => ({ kit: c.kit, task: x.task, sec: x.sec })))) }; attSave(); return { ok: true, session: attOut(s) }; }
      case 'attEodEdit': { const s = attSess.find(x => x.eod && x.eod.eod_id === b.eodId); if (!s) return { ok: false, code: 'not_found', message: 'ไม่พบ EOD' };
        if (s.eod.edits_left <= 0) return { ok: false, code: 'invalid', message: 'แก้ไข EOD นี้ครบ 3 ครั้งแล้ว กรุณาติดต่อหัวหน้างาน' };
        sessionStorage.setItem('mock_lastEdit', JSON.stringify(b));
        const n = s.eod.edit_count + 1;
        Object.assign(s.eod, { filmed_hours: b.filmedHours, sd_cards: b.sdCards, kit_condition: b.kitCondition, kit_note: b.kitNote || '', issues: b.issues || '', edit_count: n, edits_left: 3 - n,
          cams: (b.cameras || []).map(c => ({ kit: c.kit, venue_id: c.room || '', hrs: c.filmedHours, sd: c.sdCards, cond: c.kitCondition, note: c.kitNote || '' })),
          cycles: (b.cycles || []).map(c => ({ kit: s.kit, task: c.task, sec: c.sec })).concat(...(b.cameras || []).map(c => (c.cycles || []).map(x => ({ kit: c.kit, task: x.task, sec: x.sec })))) });
        attSave(); return { ok: true, session: attOut(s), edit: n, edits_left: 3 - n, edited_at: new Date().toISOString() }; }
      case 'attLogError': return { ok: true };
      case 'attTaskAdd': if (!/^[a-z0-9\u0E00-\u0E7F]+(_{1,2}[a-z0-9\u0E00-\u0E7F]+)*$/.test(b.task) || b.task.length < 3) return { ok: false, code: 'invalid', message: 'Task name' }; { const added = !tkList.includes(b.task); if (added) tkList.push(b.task); sessionStorage.setItem('mock_tkList', JSON.stringify(tkList)); return { ok: true, added, tasks: tkList.slice() }; }
      case 'attHistory': return { ok: true, sessions: attSess.map(attOut) };
      case 'attLeadData': {
        const board = { 'VN-TH-92': [{ session_id: 'x1', venue_name: 'ร่วมแสงศิลป์ 1 (ตัวอย่าง)', photo_time: new Date(Date.now() - 3 * 3600e3).toISOString(), status: 'open', mode: 'practice', flags: [], eod: null }],
          'VN-TH-93': [{ session_id: 'x2', venue_name: 'NSP (ตัวอย่าง)', photo_time: new Date(Date.now() - 8 * 3600e3).toISOString(), status: 'closed', mode: 'practice', flags: ['far'], eod: { submit_time: new Date(Date.now() - 600e3).toISOString(), flags: [] } }] };
        return { ok: true, dcs: attDcs.map(attOut), users: attUsers.slice(), today, board, venues: attVen, kits: attKits, admin: as === 'admin', intCodeSet: false, approver: as === 'admin', taskList: tkList.slice() };
      }
      case 'attLinkDc': { const d = attDcs.find(x => x.employee_id === b.employeeId); if (b.lineUserId && !(b.consent || d.consent)) return { ok: false, code: 'no_consent', message: 'ติ๊กใบยินยอมก่อนเชื่อมบัญชี' }; if (b.kit !== undefined) d.kit = b.kit; if (b.consent !== undefined) d.consent = b.consent; if (b.lineUserId) { d.linked = true; d.line_user_id = b.lineUserId; const i = attUsers.findIndex(u => u.line_user_id === b.lineUserId); if (i >= 0) { d.line_name = attUsers[i].display_name; attUsers.splice(i, 1); } } if (b.unlink) { d.linked = false; d.line_user_id = ''; } return { ok: true, dc: attOut(d) }; }
      case 'attManual': case 'attLeadEod': return { ok: true, session: {} };
      case 'attReview': return { ok: true, approver: true, today, period: '2026-12-16..2027-01-15', days: attReview.filter(d => d.items.length || d.travel === 'Pending') };
      case 'attDecide': {
        const d = attReview.find(x => x.employee_id === b.employeeId && x.date === b.date); if (!d) return b.item === 'travel' ? { ok: true } : { ok: false, code: 'not_found', message: 'not found' };   // override card: any day
        if (b.item === 'travel') { d.travel = b.decision === 'allow' ? 'Eligible' : 'Ineligible'; d.travelReason = (b.decision === 'allow' ? 'อนุมัติ: ' : 'ไม่อนุมัติ: ') + b.reason; d.items = d.items.filter(i => i.blocks !== 'travel' && !['late', 'far_first', 'absent'].includes(i.type)); }
        else d.items = d.items.filter(i => i.key !== b.item);
        return { ok: true, day: { travel: d.travel, items: d.items } };
      }
      case 'attDecideMany': { const results = b.items.map(x => { const r = attMock(Object.assign({ action: 'attDecide', reason: b.reason }, x)); return r; }); const rs = await Promise.all(results); await new Promise(r => setTimeout(r, 500)); return { ok: true, saved: rs.filter(r => r.ok).length, results: rs.map((r, i) => Object.assign({ ok: r.ok }, b.items[i])) }; }
      default: return { ok: false, code: 'bad_request' };
    }
  }

  window.GV_MOCK = {
    _venues: venues,   // test hook
    liff: {
      init: async () => { }, isLoggedIn: () => true, isInClient: () => inClient, login() { }, logout() { },
      getIDToken: () => token, getContext: () => (inClient ? { type: 'group' } : { type: 'external' }), isApiAvailable: n => ['shareTargetPicker', 'multipleLiffTransition', 'scanCodeV2'].includes(n),
      sendMessages: async m => { (window.__posted = window.__posted || []).push(m[0].text); const p = JSON.parse(sessionStorage.getItem('mock_posted') || '[]'); p.push(m.map(x => x.type === 'image' ? '[image ' + x.originalContentUrl + ']' : x.text).join('\n')); sessionStorage.setItem('mock_posted', JSON.stringify(p)); console.log('[mock] LINE post:\n' + m[0].text); },
      closeWindow: () => { sessionStorage.setItem('mock_closed', String(+(sessionStorage.getItem('mock_closed') || 0) + 1)); location.reload(); }
    },
    async api(b) {
      await delay(b.action === 'submitVenue' ? 900 : 250);   // saving is the slow call in real life
      if (window.__offline) return { ok: false, code: 'network' };   // test hook: no signal
      if (b._t) (window.__timings = window.__timings || []).push(...b._t);
      if (/^att/.test(b.action)) return attMock(b);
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
