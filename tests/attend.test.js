// Grape attendance (Phase 1) against mocked Google services. Run: node tests/attend.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { makeEnv } = require('./gas-mock');

const env = makeEnv({});
// Minimal Leads master (sync is not exercised here; venues are inserted into DB directly).
const master = env.addBook('Leads master COPY'); master.sheets = [];
['Bangkok', 'UBON', 'SNO'].forEach(tab => { const sh = master.insertSheet(tab); sh._set(4, 1, 'Venue ID'); });
env.props.MASTER_ID = master.id;
env.props.LINE_CHANNEL_ID = '2011743278';

// HR employee sheet (layout of "All TH Employees").
const HR_HEAD = ['ID', 'Project', 'Project ID', 'Team', 'Status', 'Camera code', 'Nickname', 'Other spellings', 'Full name (TH)', 'Full name (EN)', 'Email', 'Bank', 'Bank account',
  'Region', 'Role', 'Lead', 'Type', 'First training day', 'Official start', 'Last day'];
const emp = env.addBook('Employee sheet COPY'); emp.sheets = [];
const hr = emp.insertSheet('All TH Employees');
HR_HEAD.forEach((h, i) => hr._set(1, i + 1, h));
const hrRows = [
  ['VN-TH-091', 'Project Grape', 'GRA-TH-001', 'ADECCO', 'Not started', '', '', '', 'ทดสอบ หนึ่ง', '', 'a@x', '', '', 'Adecco', '', '', '', '16 Dec 2026', '12/17/2026', ''],
  ['VN-TH-092', 'Project Grape', 'GRA-TH-002', 'ADECCO', 'Not started', '', 'Two', '', 'ทดสอบ สอง', 'Test Two', 'b@x', '', '', 'Adecco', '', '', '', '16 Dec 2026', '12/17/2026', ''],
  ['VN-TH-093', 'Project Grape', 'GRA-TH-003', 'ADECCO', 'Not started', '', '', '', 'ทดสอบ สาม', '', 'c@x', '', '', 'Adecco', '', '', '', '16 Dec 2026', '12/17/2026', ''],
  ['VN-TH-068', 'Project Grape', '', 'Management', 'Active', '', 'Mind', '', 'Varisara', 'Varisara', 'm@x', '', '', '', 'Project Manager', '', '', '16 Nov 2026', '16 Nov 2026', ''],
  ['VN-TH-010', 'Project Guava', 'TH-007', 'BKK', 'Active', '', 'Nat', '', 'นัท', '', '', '', '', 'BKK', '', '', '', '', '6 Nov 2026', '']
];
hrRows.forEach((r, k) => r.forEach((v, i) => hr._set(2 + k, i + 1, v)));
env.props.EMP_ID = emp.id;

const ctx = vm.createContext(Object.assign({}, env, { console: env.console, JSON, Math, Date, Object, Array, String, Number, RegExp, Error, parseInt, parseFloat, isFinite, encodeURIComponent, decodeURIComponent }));
ctx.Buffer = Buffer;
for (const f of ['Core.gs', 'Db.gs', 'Auth.gs', 'Main.gs', 'Venues.gs', 'Master.gs', 'Approvals.gs', 'Sync.gs', 'Maps.gs', 'Admin.gs', 'Setup.gs', 'Attend.gs']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8'), ctx, { filename: f });
}
const call = body => { const s = JSON.stringify(body); return JSON.parse(ctx.doPost({ postData: { contents: s, length: s.length } }).s); };
const uuid = () => require('crypto').randomUUID();
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const user = (tok, sub, name) => { env.tokens[tok] = { sub, name }; return tok; };
const ADMIN = user('tk-admin', 'Uadmin', 'Benz'), LEAD = user('tk-lead', 'Ulead', 'Nene'), STAFF = user('tk-staff', 'Ustaff', 'Mind');
const DC1 = user('tk-dc1', 'Udc1', 'LINE One'), DC2 = user('tk-dc2', 'Udc2', 'LINE Two'), DC3 = user('tk-dc3', 'Udc3', 'LINE Three');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(400, 7)]).toString('base64');
const VEN = { lat: 13.7300, lng: 100.5300 };
const offset = (m, dLat) => ({ lat: VEN.lat + (dLat || 0) + m / 111320, lng: VEN.lng });   // m metres north
const setSetting = (k, v) => { const T = new ctx.Tbl('ATT', 'Settings'); const r = T.find('key', k); T.update(r, { value: JSON.stringify(v) }); ctx.attCfgFlush_(); };
const now = () => new Date().toISOString();
const checkIn = (tk, extra) => call(Object.assign({ action: 'attCheckIn', idToken: tk, submissionId: uuid(), sessionId: uuid(), venueUuid: 'ven-1',
  photoTime: now(), sentTime: now(), lat: VEN.lat, lng: VEN.lng, acc: 12, kit: 'GR11', photo: JPEG }, extra || {}));
const eod = (tk, sessionId, extra) => call(Object.assign({ action: 'attEod', idToken: tk, submissionId: uuid(), sessionId, submitTime: now(), sentTime: now(),
  lat: VEN.lat, lng: VEN.lng, acc: 10, filmedHours: 6.5, tasks: ['Folding boxes'], tasksOther: '', sdCards: 2, kitCondition: 'ok', kitNote: '', issues: '' }, extra || {}));
const S = () => new ctx.Tbl('ATT', 'Sessions').all();

t('setup + attendance setup, DCs synced from HR (Grape only)', () => {
  ctx.setup();
  ctx.setupAttendance('Grape Attendance TEST');
  assert.ok(env.props.ATT_ID);
  const dcs = new ctx.Tbl('ATT', 'DCs').all();
  assert.strictEqual(JSON.stringify(dcs.map(d => d.employee_id).sort()), JSON.stringify(['VN-TH-091', 'VN-TH-092', 'VN-TH-093']));
  const d1 = dcs.find(d => d.employee_id === 'VN-TH-091');
  assert.strictEqual(String(d1.official_start).slice(0, 10), '2026-12-17');   // Sheets stores it as a date; code compares wd_()
  assert.strictEqual(d1.project_id, 'GRA-TH-001');
  // managers (Team = Management) are not DCs (checked above)
  // a row that leaves Grape and was never used is removed on the next sync
  new ctx.Tbl('ATT', 'DCs').insert({ employee_id: 'VN-TH-999', name_th: 'ย้ายโปรเจกต์', synced_at: '2026-12-01T00:00:00+07:00' });
  new ctx.Tbl('ATT', 'DCs').insert({ employee_id: 'TEST-001', project_id: 'TEST', name_th: 'ทดสอบ' });
  ctx.tblReset_(true); ctx.attSyncDcs_(true);
  const ids = new ctx.Tbl('ATT', 'DCs').all().map(d => d.employee_id).sort();
  assert.strictEqual(JSON.stringify(ids), JSON.stringify(['TEST-001', 'VN-TH-091', 'VN-TH-092', 'VN-TH-093']), 'stale row removed, TEST kept');
  // camera from the HR sheet: 'gr12' -> kit GR12; an unknown code leaves the kit alone
  hr._set(3, 6, 'gr12'); hr._set(4, 6, 'camera?');
  ctx.tblReset_(true); ctx.attSyncDcs_(true);
  const byId = Object.fromEntries(new ctx.Tbl('ATT', 'DCs').all().map(d => [d.employee_id, d.kit]));
  assert.strictEqual(byId['VN-TH-092'], 'GR12'); assert.strictEqual(byId['VN-TH-093'] || '', '');
  // venues: one Grape venue with GPS, one Grape venue without GPS, one Guava-only venue
  const V = new ctx.Tbl('DB', 'Venues');
  V.insert({ uuid: 'ven-1', master_id: 'BKK-20', name_th: 'ร่วมแสงศิลป์ 1', projects: 'grape', approval_status: 'approved', lat: VEN.lat, lng: VEN.lng, version: 1 });
  V.insert({ uuid: 'ven-2', master_id: 'BKK-21', name_th: 'ร่วมแสงศิลป์ 2', projects: 'grape', approval_status: 'approved', lat: VEN.lat + 0.0002, lng: VEN.lng, version: 1 });
  V.insert({ uuid: 'ven-nogps', master_id: 'BKK-22', name_th: 'NSP', projects: 'grape,guava', approval_status: 'approved', lat: '', lng: '', version: 1 });
  V.insert({ uuid: 'ven-guava', master_id: 'BKK-23', name_th: 'Guava only', projects: 'guava', approval_status: 'approved', lat: 13.8, lng: 100.6, version: 1 });
  ctx.listBump_();
  new ctx.Tbl('ATT', 'Work schedule').insert({ venue_uuid: 'ven-1', venue_id: 'BKK-20', venue_name: 'ร่วมแสงศิลป์ 1', work_start: '9.00' });
});

t('accounts: admin, lead (grape_lead), staff, three DC access requests', () => {
  for (const [tk, nick] of [[ADMIN, 'Benz'], [LEAD, 'Nene'], [STAFF, 'Mind'], [DC1, 'หนึ่ง'], [DC2, 'สอง'], [DC3, 'สาม']]) call({ action: 'requestAccess', idToken: tk, nickname: nick, projects: ['grape'] });
  ctx.makeAdmin('Benz');
  const r = call({ action: 'decideUsers', idToken: ADMIN, submissionId: uuid(), items: [
    { lineUserId: 'Ulead', userAction: 'approve', roles: ['grape_lead', 'user_approver'] }, { lineUserId: 'Ustaff', userAction: 'approve', roles: [] }] });
  assert.ok(r.ok && r.saved === 2, JSON.stringify(r));
  const b = call({ action: 'bootstrap', idToken: LEAD });
  assert.ok(b.config.features.includes('attend'));
  assert.ok(b.me.roles.includes('grape_lead'));
});

t('roles: only grape_lead/admin get lead data; requested DC cannot call attendance', () => {
  assert.strictEqual(call({ action: 'attLeadData', idToken: STAFF }).code, 'forbidden');
  assert.strictEqual(call({ action: 'attBootstrap', idToken: DC1 }).code, 'forbidden');
  const L = call({ action: 'attLeadData', idToken: LEAD });
  assert.ok(L.ok);
  assert.strictEqual(L.dcs.length, 4);   // 3 DCs + the TEST row (listed for trying the app)
  assert.ok(L.users.some(u => u.line_user_id === 'Udc1' && u.status === 'requested'));
  assert.ok(!L.users.some(u => u.line_user_id === 'Ulead' || u.line_user_id === 'Uadmin'), 'approvers/admins are not link candidates');
  // approved in the user list first (projects default to 'all'): still offered for linking
  call({ action: 'decideUsers', idToken: ADMIN, submissionId: uuid(), items: [{ lineUserId: 'Udc3', userAction: 'approve', roles: [] }] });
  const L2 = call({ action: 'attLeadData', idToken: LEAD });
  assert.ok(L2.users.some(u => u.line_user_id === 'Udc3' && u.status === 'active'), 'already-approved staff can still be linked');
  assert.ok(L2.users.some(u => u.line_user_id === 'Ustaff'), 'plain staff with all projects listed');
  assert.ok(!L.venues.some(v => v.uuid === 'ven-guava'), 'Guava-only venue excluded');
  assert.ok(L.venues.some(v => v.uuid === 'PRAC-TDP' && v.practice), 'practice venue listed');
  assert.strictEqual(L.venues.find(v => v.uuid === 'ven-1').start, '09:00', 'start time normalised');
  const W = new ctx.Tbl('ATT', 'Work schedule').all();
  assert.ok(W.some(r => r.venue_uuid === 'ven-2') && W.some(r => r.venue_uuid === 'ven-nogps'), 'Work schedule pre-filled with every Grape venue');
  assert.strictEqual(W.filter(r => r.venue_uuid === 'ven-1').length, 1, 'no duplicate rows');
  assert.ok(!W.some(r => r.venue_uuid === 'ven-guava' || r.venue_uuid === 'PRAC-TDP'), 'no Guava-only or practice venues');
  // sync refresh: a renamed venue updates its name, work_start untouched, no duplicates
  const r1 = W.find(r => r.venue_uuid === 'ven-1'); const T = new ctx.Tbl('ATT', 'Work schedule');
  T.sh.getRange(r1._row, T.cols.indexOf('venue_name') + 1).setValue('old name'); T._rows = null;
  ctx.attFillSchedule_(true);
  const W2 = new ctx.Tbl('ATT', 'Work schedule').all(), r2 = W2.filter(r => r.venue_uuid === 'ven-1');
  assert.strictEqual(r2.length, 1, 'still one row after sync');
  assert.notStrictEqual(r2[0].venue_name, 'old name', 'venue name refreshed on sync');
  assert.strictEqual(String(r2[0].work_start), '9.00', 'work_start never overwritten');
});

t('link requires consent; linking activates the account with grape; one LINE account per DC', () => {
  let r = call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-091', lineUserId: 'Udc1', kit: 'GR11' });
  assert.strictEqual(r.code, 'no_consent');
  r = call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-091', lineUserId: 'Udc1', kit: 'GR11', consent: true });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.dc.linked, true); assert.strictEqual(r.dc.kit, 'GR11'); assert.strictEqual(r.dc.consent, true);
  const u = new ctx.Tbl('ADMIN', 'Users').find('line_user_id', 'Udc1');
  assert.strictEqual(u.status, 'active'); assert.ok(String(u.projects).includes('grape'), 'projects=' + u.projects);
  r = call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-092', lineUserId: 'Udc1', consent: true });
  assert.strictEqual(r.code, 'invalid', 'same LINE account cannot be linked twice');
  r = call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-091', kit: 'XX99' });
  assert.strictEqual(r.code, 'invalid', 'unknown kit');
  assert.ok(call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-092', lineUserId: 'Udc2', kit: 'GR12', consent: true }).ok);
  assert.ok(call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-093', lineUserId: 'Udc3', kit: 'GR13', consent: true }).ok);
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().filter(a => a.action === 'dc.update').length >= 3, 'audited');
  assert.strictEqual(call({ action: 'bootstrap', idToken: DC1 }).me.grape_dc, true, 'bootstrap tells the app this is a Grape DC');
  assert.strictEqual(call({ action: 'bootstrap', idToken: STAFF }).me.grape_dc, false);
});

t('bootstrap: DC sees own profile, today is practice before projectStart', () => {
  const b = call({ action: 'attBootstrap', idToken: DC1 });
  assert.ok(b.ok && b.enabled);
  assert.strictEqual(b.dc.employee_id, 'VN-TH-091');
  assert.strictEqual(b.practiceToday, b.today < '2026-12-17' || b.today === '2026-12-16');
  assert.strictEqual(b.lead, false);
  assert.strictEqual(call({ action: 'attBootstrap', idToken: STAFF }).dc, null, 'non-DC staff has no profile');
  assert.strictEqual(checkIn(STAFF).code, 'not_linked');
});

t('practice check-in (orientation): classified on the server, separate, not official', () => {
  setSetting('projectStart', '2026-12-17'); setSetting('practiceDates', ['2026-12-16']);
  const r = checkIn(DC1, { venueUuid: 'PRAC-TDP', lat: 13.6856, lng: 100.6106 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.session.mode, 'practice');
  const e = eod(DC1, r.session.session_id, { lat: 13.6856, lng: 100.6106 });
  assert.ok(e.ok, JSON.stringify(e));
  assert.strictEqual(e.session.eod.filmed_hours, 6.5);
  // repeated practice allowed
  const r2 = checkIn(DC1, { venueUuid: 'PRAC-TDP', lat: 13.6856, lng: 100.6106 });
  assert.ok(r2.ok && r2.session.mode === 'practice' && r2.session.seq === 2);
  assert.ok(eod(DC1, r2.session.session_id).ok);
  // a practice venue stays practice even after projectStart
  setSetting('projectStart', '2000-01-01'); setSetting('practiceDates', []);
  const r3 = checkIn(DC1, { venueUuid: 'PRAC-TDP', lat: 13.6856, lng: 100.6106 });
  assert.strictEqual(r3.session.mode, 'practice');
  assert.ok(eod(DC1, r3.session.session_id).ok);
  // practice photos are named practice_*
  const ph = Object.values(env.DriveApp.files).filter(f => /^practice_/.test(f.name));
  assert.ok(ph.length >= 3);
});

let open1;
t('official check-in: snapshot of start time + policy, flags clean, kit, distance', () => {
  setSetting('projectStart', '2000-01-01'); setSetting('practiceDates', []);
  const r = checkIn(DC1, offset(30));
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.session.mode, 'official');
  assert.strictEqual(r.session.seq, 1);
  assert.ok(r.session.distance_m >= 25 && r.session.distance_m <= 35, String(r.session.distance_m));
  assert.strictEqual(JSON.stringify(r.session.flags), '[]');
  const row = S().find(s => s.session_id === r.session.session_id);
  assert.strictEqual(row.venue_start, '09:00');
  assert.ok(/^https:\/\/lh3\.googleusercontent\.com\/d\//.test(r.session.photo_url), 'public photo link for the LINE post');
  assert.strictEqual(env.DriveApp.files[row.photo_id].sharing, 'ANYONE_WITH_LINK:VIEW');
  assert.strictEqual(JSON.parse(row.policy_json).lateAllowMin, 1);
  assert.ok(row.photo_id && row.server_time && row.original_photo_time);
  open1 = r.session;
});

t('one active session: second check-in blocked until EOD', () => {
  const r = checkIn(DC1, { venueUuid: 'ven-2' });
  assert.strictEqual(r.code, 'open_session');
  assert.strictEqual(r.extra.session.session_id, open1.session_id);
});

t('replace wrong check-in: old kept as replaced, start time keeps the original, audited', () => {
  const r = checkIn(DC1, { venueUuid: 'ven-2', replaceSessionId: open1.session_id, photoTime: new Date(Date.now() + 60000).toISOString() });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.session.flags.includes('replacement'));
  assert.strictEqual(r.session.seq, 1);
  const old = S().find(s => s.session_id === open1.session_id), nw = S().find(s => s.session_id === r.session.session_id);
  assert.strictEqual(old.status, 'replaced'); assert.strictEqual(old.replaced_by, nw.session_id);
  assert.strictEqual(nw.original_photo_time, old.original_photo_time);
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().some(a => a.action === 'session.replace'));
  assert.strictEqual(r.session.venue_name, 'ร่วมแสงศิลป์ 2');
  assert.ok(r.session.flags.includes('no_start_time'), 'ven-2 has no start time set');
  open1 = r.session;
  // cannot replace a closed or someone else's session
  assert.strictEqual(checkIn(DC2, { replaceSessionId: open1.session_id }).code, 'invalid');
});

t('EOD validation (server side)', () => {
  assert.strictEqual(eod(DC1, open1.session_id, { filmedHours: 30 }).code, 'invalid');
  assert.strictEqual(eod(DC1, open1.session_id, { filmedHours: 'abc' }).code, 'invalid');
  assert.strictEqual(eod(DC1, open1.session_id, { sdCards: 1.5 }).code, 'invalid');
  assert.strictEqual(eod(DC1, open1.session_id, { kitCondition: 'damaged', kitNote: '' }).code, 'invalid');
  assert.strictEqual(eod(DC2, open1.session_id).code, 'not_found', 'another DC cannot close it');
  assert.strictEqual(eod(DC1, open1.session_id, { submitTime: new Date(Date.now() - 3600e3).toISOString() }).code, 'invalid', 'EOD before check-in');
});

t('EOD closes the session; duplicate submit returns the first result; second venue gets seq 2', () => {
  const sub = uuid();
  const a = eod(DC1, open1.session_id, { submissionId: sub, kitCondition: 'damaged', kitNote: 'สายหลวม' });
  assert.ok(a.ok, JSON.stringify(a));
  const b = eod(DC1, open1.session_id, { submissionId: sub, kitCondition: 'damaged', kitNote: 'สายหลวม' });
  assert.strictEqual(b.session.eod.eod_id, a.session.eod.eod_id, 'idempotent');
  assert.strictEqual(new ctx.Tbl('ATT', 'EODs').all().filter(e => e.session_id === open1.session_id).length, 1);
  assert.strictEqual(eod(DC1, open1.session_id).code, 'invalid', 'second EOD for same venue refused');
  const r = checkIn(DC1, { venueUuid: 'ven-nogps' });
  assert.ok(r.ok); assert.strictEqual(r.session.seq, 2);
  assert.ok(r.session.flags.includes('venue_no_gps'));
  const e2 = eod(DC1, r.session.session_id);
  assert.ok(e2.ok); assert.ok(e2.session.eod.flags.includes('filmed_over_span'), '6.5 h filmed in a few seconds on site is flagged (still saved)');
});

t('filmed hours within on-site time (+15 min leeway) are not flagged', () => {
  const tIn = new Date(Date.now() - 4 * 3600e3).toISOString();
  const r = checkIn(DC3, { photoTime: tIn, sentTime: now(), kit: 'GR13' });
  assert.ok(r.ok, JSON.stringify(r));
  const e = eod(DC3, r.session.session_id, { filmedHours: 4.2 });   // 4 h on site + 12 min
  assert.ok(e.ok, JSON.stringify(e)); assert.ok(!e.session.eod.flags.includes('filmed_over_span'));
});

t('duplicate check-in submit (retry) creates one session', () => {
  const sub = uuid(), sid = uuid();
  const a = checkIn(DC2, { submissionId: sub, sessionId: sid, kit: 'GR12' });
  const b = checkIn(DC2, { submissionId: sub, sessionId: sid, kit: 'GR12' });
  assert.ok(a.ok && b.ok);
  assert.strictEqual(S().filter(s => s.session_id === sid).length, 1);
  assert.strictEqual(Object.values(env.DriveApp.files).filter(f => f.name === sub + '.jpg').length, 1, 'one photo file');
  assert.strictEqual(call({ action: 'attCheckIn', idToken: DC3, submissionId: sub, sessionId: uuid(), venueUuid: 'ven-1', photoTime: now(), sentTime: now(), kit: 'GR13', photo: JPEG }).code, 'bad_request', 'submission id owned by someone else');
  assert.ok(eod(DC2, sid).ok);
});

t('flags: far, poor GPS, no GPS, clock skew vs offline delay, kit shared', () => {
  let r = checkIn(DC2, Object.assign(offset(250), { kit: 'GR12' }));
  assert.ok(r.session.flags.includes('far'), 'over 200 m');
  assert.ok(eod(DC2, r.session.session_id).ok);
  r = checkIn(DC2, { acc: 180, kit: 'GR12' }); assert.ok(r.session.flags.includes('gps_poor')); assert.ok(eod(DC2, r.session.session_id).ok);
  r = checkIn(DC2, { lat: null, lng: null, acc: null, kit: 'GR12' }); assert.ok(r.session.flags.includes('gps_none')); assert.ok(eod(DC2, r.session.session_id).ok);
  // phone clock 10 min fast: skew, not offline
  const fast = new Date(Date.now() + 10 * 60000).toISOString();
  r = checkIn(DC2, { photoTime: fast, sentTime: fast, kit: 'GR12' });
  assert.ok(r.session.flags.includes('clock_skew') && !r.session.flags.includes('offline_late'), r.session.flags.join());
  assert.ok(eod(DC2, r.session.session_id, { submitTime: new Date(Date.now() + 11 * 60000).toISOString() }).ok);
  // photo taken 20 min ago, sent now (offline): offline, not skew; start time = photo time
  const ago = new Date(Date.now() - 20 * 60000).toISOString();
  r = checkIn(DC2, { photoTime: ago, kit: 'GR12' });
  assert.ok(r.session.flags.includes('offline_late') && !r.session.flags.includes('clock_skew'), r.session.flags.join());
  assert.ok(Math.abs(Date.parse(r.session.photo_time) - Date.parse(ago)) < 1000, 'start = photo time');
  // DC3 checks in with DC2's kit while DC2 is open
  const k = checkIn(DC3, { kit: 'GR12' });
  assert.ok(k.session.flags.includes('kit_shared'));
  assert.ok(eod(DC2, r.session.session_id).ok && eod(DC3, k.session.session_id).ok);
});

t('photo/time/venue/kit validation', () => {
  assert.strictEqual(checkIn(DC3, { photo: 'bm90IGEganBlZw==' }).code, 'invalid');
  assert.strictEqual(checkIn(DC3, { photoTime: '' }).code, 'invalid');
  assert.strictEqual(checkIn(DC3, { photoTime: new Date(Date.now() - 5 * 864e5).toISOString() }).code, 'invalid');
  assert.strictEqual(checkIn(DC3, { venueUuid: 'ven-guava' }).code, 'invalid', 'not a Grape venue');
  assert.strictEqual(checkIn(DC3, { kit: 'ZZ' }).code, 'invalid');
  assert.strictEqual(checkIn(DC3, { sessionId: 'nope' }).code, 'bad_request');
  assert.strictEqual(call({ action: 'attCheckIn', idToken: 'forged', submissionId: uuid() }).code, 'auth');
});

t('consent removed -> check-in refused', () => {
  assert.ok(call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-093', consent: false }).ok);
  assert.strictEqual(checkIn(DC3).code, 'no_consent');
  assert.ok(call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-093', consent: true }).ok);
});

t('practice switch never reclassifies existing official records', () => {
  const before = S().filter(s => s.mode === 'official').length;
  setSetting('practiceForce', true);
  const r = checkIn(DC3); assert.strictEqual(r.session.mode, 'practice'); assert.ok(eod(DC3, r.session.session_id).ok);
  setSetting('practiceForce', false);
  assert.strictEqual(S().filter(s => s.mode === 'official').length, before);
});

t('manual fallback by a lead: reason required, audited, closes with EOD; DC cannot use it', () => {
  const start = new Date(Date.now() - 4 * 3600e3).toISOString(), end = new Date(Date.now() - 600e3).toISOString();
  assert.strictEqual(call({ action: 'attManual', idToken: DC1, submissionId: uuid(), employeeId: 'VN-TH-091', venueUuid: 'ven-1', start, reason: 'x' }).code, 'forbidden');
  assert.strictEqual(call({ action: 'attManual', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-091', venueUuid: 'ven-1', start, reason: '' }).code, 'invalid');
  const r = call({ action: 'attManual', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-091', venueUuid: 'ven-1', start, end, filmedHours: 3, sdCards: 1, reason: 'กล้องมือถือเสีย' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.session.flags.includes('manual')); assert.strictEqual(r.session.status, 'closed'); assert.strictEqual(r.session.entered_by, 'lead');
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().some(a => a.action === 'session.manual' && a.reason === 'กล้องมือถือเสีย'));
});

t('lead closes a DC open session (phone died)', () => {
  const r = checkIn(DC3);
  const e = call({ action: 'attLeadEod', idToken: LEAD, submissionId: uuid(), sessionId: r.session.session_id, end: new Date(Date.now() + 1000).toISOString(), filmedHours: 5, sdCards: 1, kitCondition: 'ok', reason: 'แบตหมด' });
  assert.ok(e.ok, JSON.stringify(e));
  assert.ok(new ctx.Tbl('ATT', 'EODs').find('session_id', r.session.session_id).entered_by === 'Ulead');
});

t('history: own records only, replaced hidden, practice marked; lead board', () => {
  const h = call({ action: 'attHistory', idToken: DC1 });
  assert.ok(h.sessions.length >= 5);
  assert.ok(h.sessions.every(s => s.status !== 'replaced'));
  assert.ok(h.sessions.some(s => s.mode === 'practice') && h.sessions.some(s => s.mode === 'official'));
  const ids = new Set(S().filter(s => s.employee_id === 'VN-TH-091').map(s => s.session_id));
  assert.ok(h.sessions.every(s => ids.has(s.session_id)), 'no other DC records');
  const L = call({ action: 'attLeadData', idToken: LEAD });
  assert.ok(L.board['VN-TH-091'] && L.board['VN-TH-092']);
});

t('20 submissions in a row from different DCs + retries: no duplicates', () => {
  // The mock lock is synchronous, so this checks idempotency + data integrity, not real parallel timing (measured on the test deployment).
  const extra = [];
  for (let i = 0; i < 17; i++) {
    const id = 'VN-TH-1' + String(i).padStart(2, '0'), sub = 'Ubulk' + i;
    new ctx.Tbl('ATT', 'DCs').insert({ employee_id: id, name_th: 'ทดสอบ ' + i, line_user_id: sub, kit: 'GR' + String(1 + (i % 20)).padStart(2, '0'), consent_signed: 'TRUE' });
    new ctx.Tbl('ADMIN', 'Users').insert({ line_user_id: sub, nickname: 'b' + i, roles: 'staff', projects: 'grape', status: 'active' });
    extra.push(user('tk-bulk' + i, sub, 'B' + i));
  }
  const toks = [DC1, DC2, DC3].concat(extra), before = S().length, subs = [];
  toks.forEach((tk, i) => { const s = { submissionId: uuid(), sessionId: uuid(), kit: 'GR' + String(1 + (i % 20)).padStart(2, '0') }; subs.push([tk, s]); const r = checkIn(tk, s); assert.ok(r.ok, JSON.stringify(r)); });
  subs.forEach(([tk, s]) => assert.ok(checkIn(tk, s).ok));   // every phone retries once
  assert.strictEqual(S().length - before, 20);
  subs.forEach(([tk, s]) => assert.ok(eod(tk, s.sessionId).ok));
});

t('server errors on attendance actions are logged to Errors', () => {
  const before = new ctx.Tbl('ATT', 'Errors').all().length;
  const saved = ctx.attVenues_; ctx.attVenues_ = () => { throw new Error('boom'); };
  assert.strictEqual(checkIn(DC1).code, 'server');
  ctx.attVenues_ = saved;
  assert.ok(new ctx.Tbl('ATT', 'Errors').all().length > before);
  assert.ok(call({ action: 'attLogError', idToken: DC1, where: 'camera', code: 'NotAllowedError', message: 'denied', clientVersion: '0.5.0' }).ok);
});

t('pure helpers: dates, times, practice rules', () => {
  const A = ctx.ATT;
  assert.strictEqual(A.hrDate('12/17/2026'), '2026-12-17');
  assert.strictEqual(A.hrDate('16 Dec 2026'), '2026-12-16');
  assert.strictEqual(A.hrDate('2026-12-17'), '2026-12-17');
  assert.strictEqual(A.hrDate(''), '');
  assert.strictEqual(A.normTime('9.00'), '09:00'); assert.strictEqual(A.normTime('25:00'), ''); assert.strictEqual(A.normTime('8:30 น.'), '08:30'); assert.strictEqual(A.normTime(new Date(1899, 11, 30, 9, 15)), '09:15'); assert.strictEqual(A.normTime(0.375), '09:00');
  const cfg = { projectStart: '2026-12-17', practiceDates: ['2026-12-16'], practiceVenues: [{ id: 'PRAC-TDP' }], practiceForce: false };
  assert.strictEqual(A.isPractice(cfg, '2026-12-16', 'BKK-1'), true);
  assert.strictEqual(A.isPractice(cfg, '2026-12-15', 'BKK-1'), true);
  assert.strictEqual(A.isPractice(cfg, '2026-12-17', 'BKK-1'), false);
  assert.strictEqual(A.isPractice(cfg, '2026-12-18', 'PRAC-TDP'), true);
  assert.strictEqual(A.bkkDate(Date.parse('2026-12-16T17:30:00Z')), '2026-12-17', 'after midnight Bangkok');
});

console.log('\n' + n + ' attendance tests passed');
