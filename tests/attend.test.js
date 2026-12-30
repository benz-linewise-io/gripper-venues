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
for (const f of ['Core.gs', 'Db.gs', 'Auth.gs', 'Main.gs', 'Venues.gs', 'Master.gs', 'Approvals.gs', 'Sync.gs', 'Maps.gs', 'Admin.gs', 'Setup.gs', 'Attend.gs', 'AttCalc.gs', 'Bot.gs', 'Verified.gs', 'Tasks.gs', 'EodEdit.gs']) {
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
const pinNow = (iso, fn) => () => { const real = Date.now; Date.now = () => Date.parse(iso); try { fn(); } finally { Date.now = real; } };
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
  assert.strictEqual(JSON.parse(row.policy_json).lateAllowMin, 0);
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

// ---------------- Phase 2: hours, OT, travel, review ----------------
t('calc: hours, OT, travel rules (pure)', () => {
  const C = ctx.ATTC;
  const cfg = { normalH: 8, lateAllowMin: 0, breakAfterH: 5, breakH: 1, earlyLeaveMin: 15, lateEodHm: '22:00', holidays: ['2026-12-31'], restDays: [0] };
  const ms = (d, hm) => Date.parse(d + 'T' + hm + ':00+07:00');
  const S1 = (d, o) => Object.assign({ id: 's1', venue: 'A', start: '09:00', end: '17:00', otEnd: '', checkinMs: ms(d, '08:55'), flags: [], manual: false, eod: { ms: ms(d, '17:00'), flags: [] } }, o || {});
  const day = (d, sessions, extra) => C.day(cfg, Object.assign({ date: d, type: C.dayType(cfg, d), leave: false, closed: true, sessions, decisions: { acks: {} } }, extra || {}));
  const open = r => JSON.parse(JSON.stringify(r.items.filter(i => i.open).map(i => i.type).sort()));
  // on time, 09:00 (not 08:55) → 17:00: span 8, break 1, net 7
  let r = day('2026-12-18', [S1('2026-12-18')]);
  assert.strictEqual(r.countedStart, '09:00'); assert.strictEqual(r.net, 7); assert.strictEqual(r.normal, 7); assert.strictEqual(r.ot15, 0);
  assert.strictEqual(r.travel, 'Eligible'); assert.strictEqual(r.hoursStatus, 'final'); assert.deepStrictEqual(open(r), []);
  // EOD 17:05 → capped at 17:00, review item; approver approves extra → counts to 17:05
  r = day('2026-12-18', [S1('2026-12-18', { eod: { ms: ms('2026-12-18', '17:05'), flags: [] } })]);
  assert.strictEqual(r.countedEnd, '17:00'); assert.deepStrictEqual(open(r), ['over_end']);
  r = day('2026-12-18', [S1('2026-12-18', { eod: { ms: ms('2026-12-18', '17:30'), flags: [] } })], { decisions: { extraOt: true, acks: {} } });
  assert.strictEqual(r.countedEnd, '17:30'); assert.strictEqual(r.net, 7.5); assert.deepStrictEqual(open(r), []);
  // no grace: 09:00:59 still on time; 09:01:00 = late, allowance lost, hours from check-in
  assert.strictEqual(day('2026-12-18', [S1('2026-12-18', { checkinMs: ms('2026-12-18', '09:00') + 59000 })]).travel, 'Eligible');
  r = day('2026-12-18', [S1('2026-12-18', { checkinMs: ms('2026-12-18', '09:01') })]);
  assert.strictEqual(r.travel, 'Ineligible'); assert.ok(/สาย 1/.test(r.travelReason)); assert.strictEqual(r.countedStart, '09:01'); assert.ok(r.items.some(i => i.type === 'late'));
  r = day('2026-12-18', [S1('2026-12-18', { checkinMs: ms('2026-12-18', '09:02') })]);
  assert.strictEqual(r.travel, 'Ineligible'); assert.ok(/สาย 2/.test(r.travelReason));
  // OT end 20:00: EOD 20:30 capped at 20:00 → net 10 = 8 normal + 2 OT 1.5x
  r = day('2026-12-18', [S1('2026-12-18', { otEnd: '20:00', eod: { ms: ms('2026-12-18', '20:30'), flags: [] } })]);
  assert.strictEqual(r.cap, '20:00'); assert.strictEqual(r.normal, 8); assert.strictEqual(r.ot15, 2); assert.deepStrictEqual(open(r), ['over_end']);
  // Sunday and holiday: 1x first 8, 3x after
  r = day('2026-12-20', [S1('2026-12-20', { otEnd: '19:00', eod: { ms: ms('2026-12-20', '19:00'), flags: [] } })]);
  assert.strictEqual(r.ot1, 8); assert.strictEqual(r.ot3, 1); assert.strictEqual(r.normal, 0); assert.strictEqual(r.travel, 'Eligible');
  r = day('2026-12-31', [S1('2026-12-31')]); assert.strictEqual(r.ot1, 7); assert.strictEqual(r.normal, 0);
  // short day: no break when span ≤ 5 h
  r = day('2026-12-18', [S1('2026-12-18', { end: '14:00', eod: { ms: ms('2026-12-18', '14:00'), flags: [] } })]); assert.strictEqual(r.net, 5); assert.strictEqual(r.brk, 0);
  // missing EOD (day closed): hours pending, allowance lost; still working today: no item yet
  r = day('2026-12-18', [S1('2026-12-18', { eod: null })]);
  assert.strictEqual(r.hoursStatus, 'pending'); assert.strictEqual(r.travel, 'Ineligible'); assert.deepStrictEqual(open(r), ['missing_eod']);
  r = day('2026-12-18', [S1('2026-12-18', { eod: null })], { closed: false }); assert.deepStrictEqual(open(r), []); assert.strictEqual(r.hoursStatus, 'in_progress');
  // two venues: travel between counts; first far = lost; second far = review only; cap = LAST venue end
  const two = (f1, f2) => [S1('2026-12-18', { flags: f1, end: '12:00', eod: { ms: ms('2026-12-18', '12:00'), flags: [] } }),
    { id: 's2', venue: 'B', start: '13:00', end: '18:00', otEnd: '', checkinMs: ms('2026-12-18', '12:40'), flags: f2, manual: false, eod: { ms: ms('2026-12-18', '18:10'), flags: [] } }];
  r = day('2026-12-18', two([], ['far']));
  assert.strictEqual(r.travel, 'Eligible'); assert.strictEqual(r.countedEnd, '18:00'); assert.strictEqual(r.net, 8); assert.deepStrictEqual(open(r), ['far', 'over_end']);
  assert.strictEqual(r.venues, 'A → B');
  r = day('2026-12-18', two(['far'], [])); assert.strictEqual(r.travel, 'Ineligible');
  // first EOD far also loses it
  r = day('2026-12-18', [S1('2026-12-18', { eod: { ms: ms('2026-12-18', '17:00'), flags: ['far'] } })]); assert.strictEqual(r.travel, 'Ineligible');
  // can't verify: no start time / no GPS / manual → Pending until an approver decides
  r = day('2026-12-18', [S1('2026-12-18', { start: '' })]); assert.strictEqual(r.travel, 'Pending'); assert.ok(open(r).includes('no_start_time'));
  r = day('2026-12-18', [S1('2026-12-18', { start: '' })], { decisions: { allow: { reason: 'ร้านแจ้งเวลาแล้ว' }, acks: {} } });
  assert.strictEqual(r.travel, 'Eligible'); assert.deepStrictEqual(open(r), []);
  r = day('2026-12-18', [S1('2026-12-18', { flags: ['gps_none'] })]); assert.strictEqual(r.travel, 'Pending');
  r = day('2026-12-18', [S1('2026-12-18', { manual: true, flags: ['manual'] })]); assert.strictEqual(r.travel, 'Pending'); assert.ok(open(r).includes('manual'));
  // excuse a late day
  r = day('2026-12-18', [S1('2026-12-18', { checkinMs: ms('2026-12-18', '09:20') })], { decisions: { allow: { reason: 'รถเสีย' }, acks: {} } });
  assert.strictEqual(r.travel, 'Eligible'); assert.ok(/รถเสีย/.test(r.travelReason));
  // no end time: hours pending
  r = day('2026-12-18', [S1('2026-12-18', { end: '' })]); assert.strictEqual(r.hoursStatus, 'pending'); assert.ok(open(r).includes('no_end_time'));
  // early leave / late EOD flags (hours stay as worked)
  r = day('2026-12-18', [S1('2026-12-18', { eod: { ms: ms('2026-12-18', '16:00'), flags: [] } })]); assert.deepStrictEqual(open(r), ['early_leave']); assert.strictEqual(r.net, 6);
  r = day('2026-12-18', [S1('2026-12-18', { otEnd: '23:00', eod: { ms: ms('2026-12-18', '22:10'), flags: [] } })]); assert.ok(open(r).includes('late_eod'));
  // no check-in: absent on a workday, off on Sunday, N/A on leave
  r = day('2026-12-18', []); assert.strictEqual(r.status, 'absent'); assert.strictEqual(r.travel, 'Ineligible'); assert.deepStrictEqual(open(r), ['absent']);
  assert.strictEqual(day('2026-12-20', []).status, 'off');
  r = day('2026-12-18', [], { leave: true }); assert.strictEqual(r.status, 'leave'); assert.strictEqual(r.travel, 'N/A');
  // acknowledging clears an info item
  r = day('2026-12-18', [S1('2026-12-18', { eod: { ms: ms('2026-12-18', '16:00'), flags: [] } })], { decisions: { acks: { 'early_leave:s1': 1 } } });
  assert.deepStrictEqual(open(r), []);
  // Adecco period 16th → 15th
  assert.strictEqual(C.period('2026-12-20', 16), '2026-12-16..2027-01-15');
  assert.strictEqual(C.period('2027-01-15', 16), '2026-12-16..2027-01-15');
  assert.strictEqual(C.period('2027-01-16', 16), '2027-01-16..2027-02-15');
  assert.strictEqual(C.period('2026-12-05', 16), '2026-11-16..2026-12-15');
});

t('recompute + review queue + decisions (roles enforced, audited)', pinNow('2026-12-15T12:00:00+07:00', () => {   // dates below are 9–14 Dec: pin the clock so the pay period still covers them
  setSetting('projectStart', '2026-12-01'); setSetting('practiceDates', []);
  const D = new ctx.Tbl('ATT', 'DCs'); D.all().forEach(d => D.update(d, { official_start: '2026-12-01', hr_status: '' }));
  // schedule: ven-1 09:00–17:00
  const W = ctx.ss_('ATT').getSheetByName('Work schedule'), head = JSON.parse(JSON.stringify(W.getRange(1, 1, 1, 8).getValues()[0]));
  assert.deepStrictEqual(head, ['venue_uuid', 'venue_id', 'venue_name', 'work_start', 'work_end', 'ot_end', 'updated_by', 'notes']);
  const row = new ctx.Tbl('ATT', 'Work schedule').all().find(r => r.venue_uuid === 'ven-1');
  W.getRange(row._row, 5).setValue('17:00');
  const iso = (d, hm) => d + 'T' + hm + ':00.000+07:00';
  const Ss = new ctx.Tbl('ATT', 'Sessions'), Es = new ctx.Tbl('ATT', 'EODs');
  const mk = (emp, d, inHm, outHm, flags) => {
    const id = uuid(); Ss.insert({ session_id: id, employee_id: emp, work_date: d, mode: 'official', seq: 1, venue_uuid: 'ven-1', venue_id: 'BKK-20', venue_name: 'ร่วมแสงศิลป์ 1',
      photo_time: iso(d, inHm), venue_start: '09:00', flags: flags || '', status: outHm ? 'closed' : 'open', created_at: iso(d, inHm) });
    if (outHm) Es.insert({ eod_id: uuid(), session_id: id, employee_id: emp, work_date: d, mode: 'official', submit_time: iso(d, outHm), flags: '' });
    return id;
  };
  mk('VN-TH-091', '2026-12-10', '08:58', '17:00');        // Thu on time
  mk('VN-TH-091', '2026-12-11', '09:10', '17:40');        // Fri late + over end
  mk('VN-TH-091', '2026-12-13', '09:00', '19:00');        // Sun: 1x/3x (cap 17:00 → 7 h net)
  mk('VN-TH-091', '2026-12-14', '09:00', '');             // missing EOD
  new ctx.Tbl('ATT', 'Leave').insert({ employee_id: 'VN-TH-091', date: '2026-12-12', type: 'personal', entered_by: 'Yu' });
  const res = ctx.attRecompute_();
  assert.ok(res.days > 0);
  const daily = new ctx.Tbl('ATT', 'Daily summary').all().filter(r => r.employee_id === 'VN-TH-091');
  const at = d => daily.find(r => String(r.work_date).slice(0, 10) === d);
  assert.strictEqual(Number(at('2026-12-10').net_h), 7); assert.strictEqual(at('2026-12-10').travel, 'Eligible');
  assert.strictEqual(at('2026-12-11').travel, 'Ineligible'); assert.strictEqual(at('2026-12-11').counted_end, '17:00');
  assert.strictEqual(Number(at('2026-12-13').ot1_h), 7); assert.strictEqual(at('2026-12-13').day_type, 'rest');
  assert.strictEqual(at('2026-12-12').status, 'leave'); assert.strictEqual(at('2026-12-12').travel, 'N/A');
  assert.strictEqual(at('2026-12-14').hours_status, 'pending');
  assert.strictEqual(at('2026-12-09').status, 'absent');
  // people HR marks 'Not started' (or with no start date) are never counted absent
  D.insert({ employee_id: 'VN-TH-058', name_th: 'MISS.THIDA', hr_status: 'Not started', synced_at: '2026-12-01' });
  ctx.tblReset_(true); ctx.attRecompute_();
  assert.ok(!new ctx.Tbl('ATT', 'Daily summary').all().some(r => r.employee_id === 'VN-TH-058'), 'Not started: no absent days');
  const sum = new ctx.Tbl('ATT', 'Adecco hours').all();
  const p1 = sum.find(r => r.employee_id === 'VN-TH-091' && r.period === '2026-11-16..2026-12-15');
  assert.ok(p1, JSON.stringify(sum.map(r => r.period)));
  assert.strictEqual(Number(p1.normal_h), 13.83);   // 7 + (09:10→17:00 − 1 h break) assert.strictEqual(Number(p1.ot1_h), 7); assert.strictEqual(Number(p1.travel_days), 1);
  assert.strictEqual(Number(p1.hours_pending_days), 1); assert.strictEqual(Number(p1.leave_days), 1);
  // review queue (lead)
  assert.strictEqual(call({ action: 'attReview', idToken: DC1 }).code, 'forbidden');
  const q = call({ action: 'attReview', idToken: LEAD });
  assert.ok(q.days.length, JSON.stringify(q).slice(0, 300));
  const d11 = q.days.find(x => x.employee_id === 'VN-TH-091' && x.date === '2026-12-11');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(d11.items.map(i => i.type).sort())), ['late', 'over_end']);
  assert.strictEqual(q.approver, false);
  // travel + extra OT need an approver; ack does not
  const dec = (tk, item, decision, reason) => call({ action: 'attDecide', idToken: tk, submissionId: uuid(), employeeId: 'VN-TH-091', date: '2026-12-11', item, decision, reason });
  assert.strictEqual(dec(LEAD, 'travel', 'allow', 'รถติดหนัก').code, 'forbidden');
  const ov = d11.items.find(i => i.type === 'over_end');
  assert.strictEqual(dec(LEAD, ov.key, 'approve', 'งานเสร็จช้า').code, 'forbidden');
  const lateIt = d11.items.find(i => i.type === 'late');
  assert.ok(dec(LEAD, lateIt.key, 'ack').ok);
  // grant approver role to Nene
  const g = call({ action: 'decideUsers', idToken: ADMIN, submissionId: uuid(), items: [{ lineUserId: 'Ulead', userAction: 'update', roles: ['grape_lead', 'grape_approver', 'user_approver'] }] });
  assert.ok(g.ok && g.saved === 1, JSON.stringify(g));
  assert.strictEqual(call({ action: 'attReview', idToken: LEAD }).approver, true);
  assert.strictEqual(dec(LEAD, 'travel', 'allow', '').code, 'invalid', 'reason required');
  let r = dec(LEAD, 'travel', 'allow', 'รถติดหนัก');
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.day.travel, 'Eligible');
  r = dec(LEAD, ov.key, 'approve', 'งานเสร็จช้า');
  assert.ok(r.ok); assert.strictEqual(r.day.items.length, 0);
  assert.ok(env.props.ATT_DIRTY, 'decision marks the summary sheets dirty');
  assert.strictEqual(ctx.attRecomputeJob(), 1); assert.ok(!env.props.ATT_DIRTY); assert.strictEqual(ctx.attRecomputeJob(), 0, 'nothing to do twice');
  ctx.tblReset_(true);
  const d11b = new ctx.Tbl('ATT', 'Daily summary').all().find(x => x.employee_id === 'VN-TH-091' && String(x.work_date).slice(0, 10) === '2026-12-11');
  assert.strictEqual(d11b.counted_end, '17:40'); assert.strictEqual(d11b.travel, 'Eligible'); assert.ok(/รถติดหนัก/.test(d11b.travel_reason));
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().some(a => a.action === 'decision.travel'));
  assert.strictEqual(new ctx.Tbl('ATT', 'Decisions').all().length, 3);
  // retry with the same submissionId does not duplicate
  const sid = uuid(); call({ action: 'attDecide', idToken: LEAD, submissionId: sid, employeeId: 'VN-TH-091', date: '2026-12-10', item: 'travel', decision: 'deny', reason: 'test' });
  call({ action: 'attDecide', idToken: LEAD, submissionId: sid, employeeId: 'VN-TH-091', date: '2026-12-10', item: 'travel', decision: 'deny', reason: 'test' });
  assert.strictEqual(new ctx.Tbl('ATT', 'Decisions').all().length, 4);
  // bulk: one reason, many items; invalid items reported, valid ones saved; retry safe
  const bsid = uuid(), bulk = { action: 'attDecideMany', idToken: LEAD, submissionId: bsid, reason: 'รถติด',
    items: [{ employeeId: 'VN-TH-091', date: '2026-12-09', item: 'travel', decision: 'allow' }, { employeeId: 'VN-TH-091', date: '2026-12-12', item: 'travel', decision: 'deny' }, { employeeId: 'NOPE', date: '2026-12-12', item: 'travel', decision: 'deny' }, { employeeId: 'VN-TH-091', date: '2026-12-12', item: 'bogus:x', decision: 'ack' }] };
  let br = call(bulk);
  assert.ok(br.ok && br.saved === 2, JSON.stringify(br));
  assert.deepStrictEqual(br.results.map(x => x.ok), [true, true, false, false]);
  call(bulk); assert.strictEqual(new ctx.Tbl('ATT', 'Decisions').all().length, 6, 'bulk retry does not duplicate');
  assert.strictEqual(call(Object.assign({}, bulk, { submissionId: uuid(), reason: '' })).saved, 0, 'travel needs a reason');
  assert.strictEqual(call(Object.assign({}, bulk, { submissionId: uuid(), idToken: DC1 })).code, 'forbidden');
  // practice records never count
  assert.ok(!new ctx.Tbl('ATT', 'Daily summary').all().some(x => x.first_venue && /True Digital/.test(x.first_venue)));
  // supervisor row (project_id SUP, no camera): may use kit NONE; shows in Daily summary, not in Adecco hours
  const cfg = ctx.attCfg_();
  assert.strictEqual(ctx.attKitOk_(cfg, { project_id: 'SUP' }, 'NONE'), true);
  assert.strictEqual(ctx.attKitOk_(cfg, { project_id: 'GRA-TH-001' }, 'NONE'), false);
  new ctx.Tbl('ATT', 'DCs').insert({ employee_id: 'VN-TH-020', project_id: 'SUP', name_th: 'สรธร', nickname: 'Bank', official_start: '2026-12-01', kit: 'NONE', consent_signed: 'TRUE' });
  mk('VN-TH-020', '2026-12-10', '08:50', '17:00');
  ctx.tblReset_(true); ctx.attRecompute_();
  assert.ok(new ctx.Tbl('ATT', 'Daily summary').all().some(r => r.employee_id === 'VN-TH-020'), 'supervisor in Daily summary');
  assert.ok(!new ctx.Tbl('ATT', 'Adecco hours').all().some(r => r.employee_id === 'VN-TH-020'), 'supervisor not in Adecco hours');
  // supervisor EOD: hours per team camera → Camera hours rows (org Samut Sakhon); validation per camera
  const S2 = new ctx.Tbl('ATT', 'Sessions');
  S2.insert({ session_id: 'sup-s1', employee_id: 'VN-TH-020', work_date: '2026-12-17', mode: 'official', venue_id: 'SKN-01', venue_name: 'โรงงานสมุทรสาคร', kit: 'NONE', photo_time: '2026-12-17T08:00:00.000+07:00', status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  const sup = S2.find('session_id', 'sup-s1'), base = { submissionId: uuid(), sessionId: 'sup-s1', submitTime: '2026-12-17T17:00:00.000+07:00' };
  const bad = (cams, code) => { try { ctx.eodValues_(Object.assign({}, base, { cameras: cams }), cfg); return 'no error'; } catch (e) { return (e.extra && e.extra.errors || []).map(x => x.code).join(','); } };
  assert.strictEqual(bad([], 'x'), 'required');
  assert.strictEqual(bad([{ kit: 'GR15', filmedHours: 2, sdCards: 1 }]), 'kit', 'only the team cameras');
  assert.strictEqual(bad([{ kit: 'GR01', filmedHours: 2, sdCards: 1 }, { kit: 'GR01', filmedHours: 1, sdCards: 1 }]), 'kit', 'no duplicates');
  assert.strictEqual(bad([{ kit: 'GR01', filmedHours: 99, sdCards: 1 }]), 'hours');
  assert.strictEqual(bad([{ kit: 'GR01', filmedHours: 2, sdCards: 1, kitCondition: 'damaged' }]), 'condition', 'damaged needs a note');
  assert.throws(() => ctx.writeEod_(sup, ctx.eodValues_(Object.assign({}, base, { filmedHours: 0, sdCards: 0, kitCondition: 'ok' }), cfg), base, cfg, Date.now(), 'U', '', ''), /team cameras/);
  const v2 = ctx.eodValues_(Object.assign({}, base, { cameras: [{ kit: 'GR01', filmedHours: 7.5, sdCards: 2 }, { kit: 'gr02', filmedHours: 6, sdCards: 1, kitCondition: 'damaged', kitNote: 'สายหลวม' }] }), cfg);
  assert.strictEqual(v2.hrs, 13.5); assert.strictEqual(v2.sd, 3); assert.strictEqual(v2.cond, 'damaged');
  const out2 = ctx.writeEod_(sup, v2, base, cfg, Date.parse(base.submitTime), 'U', '', '');
  assert.ok(out2.ok && !out2.session.eod.flags.includes('filmed_over_span'), 'team hours longer than the visit are fine');
  const ch = new ctx.Tbl('ATT', 'Camera hours').all().filter(r => r.employee_id === 'VN-TH-020');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ch.map(r => [r.kit, Number(r.filmed_hours), r.org]))), [['GR01', 7.5, 'Samut Sakhon'], ['GR02', 6, 'Samut Sakhon']]);
  assert.ok(new ctx.Tbl('ATT', 'Camera hours').all().some(r => r.org === 'BKK' && /^GR/.test(r.kit)), 'DC EODs also land in Camera hours (org BKK)');
  // 0.9.6 rooms: one check-in, each camera in its own location; no room sent (older app) → usual room; a pick wins
  const rm = (sid, vid, cams) => { S2.insert({ session_id: sid, employee_id: 'VN-TH-020', work_date: '2026-12-18', mode: 'official', venue_id: vid, venue_name: 'ร่วมแสงศิลป์ 1', kit: 'NONE', photo_time: '2026-12-18T08:00:00.000+07:00', status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
    const b = { submissionId: uuid(), sessionId: sid, submitTime: '2026-12-18T17:00:00.000+07:00' };
    ctx.writeEod_(S2.find('session_id', sid), ctx.eodValues_(Object.assign({}, b, { cameras: cams.map(c => ({ kit: c[0], room: c[1], filmedHours: 3, sdCards: 1 })) }), cfg), b, cfg, Date.parse(b.submitTime), 'U', '', '');
    return JSON.stringify(new ctx.Tbl('ATT', 'Camera hours').all().filter(r => r.session_id === sid).map(r => r.kit + ':' + r.venue_id + ':' + r.venue_name)); };
  assert.strictEqual(rm('rm-1', 'WH-01', [['GR03'], ['GR04'], ['GR05', 'WH-01'], ['GR07', 'WH-02']]), JSON.stringify(['GR03:WH-01:ร่วมแสงศิลป์ 1', 'GR04:WH-02:ร่วมแสงศิลป์ 2', 'GR05:WH-01:ร่วมแสงศิลป์ 1', 'GR07:WH-02:ร่วมแสงศิลป์ 2']));
  assert.strictEqual(rm('rm-2', 'WH-02', [['GR01'], ['GR06']]), JSON.stringify(['GR01:WH-01:ร่วมแสงศิลป์ 1', 'GR06:WH-02:ร่วมแสงศิลป์ 2']), 'checked in at room 2: same result');
  assert.strictEqual(rm('rm-3', 'BKK-05', [['GR04']]), JSON.stringify(['GR04:BKK-05:ร่วมแสงศิลป์ 1']), 'a venue without rooms keeps the check-in venue');
  assert.strictEqual(bad([{ kit: 'GR01', room: 'BKK-99', filmedHours: 2, sdCards: 1 }]), 'room');
  // venues listing carries end / OT end for the app
  assert.strictEqual(ctx.attVenues_().find(v => v.uuid === 'ven-1').end, '17:00');
}));

t('normTime: 1899 time cells from Sheets (Bangkok LMT) read back as the real time', () => {
  assert.strictEqual(ctx.ATT.normTime('1899-12-30T09:17:56.000+07:00'), '09:00');
  assert.strictEqual(ctx.ATT.normTime('1899-12-30T17:47:56.000+07:00'), '17:30');
  assert.strictEqual(ctx.ATT.normTime('8:30'), '08:30');
});

t('internal staff: self-enrol, check in without consent/kit, never counted, hidden from DC roster', () => {
  const NEWU = user('tk-new', 'Unewbie', 'New');
  call({ action: 'requestAccess', idToken: NEWU, nickname: 'New', projects: ['grape'] });
  assert.strictEqual(call({ action: 'attJoinInternal', idToken: NEWU, submissionId: uuid() }).ok, false, 'not active yet → cannot join');
  const st = call({ action: 'attBootstrap', idToken: STAFF });
  if (st.dc) return assert.fail('STAFF should not have a profile yet');
  // team code: none set → blocked; only an admin can set it; wrong code counted, 5 per hour; never stored in clear
  assert.strictEqual(call({ action: 'attJoinInternal', idToken: STAFF, submissionId: uuid(), code: 'x' }).code, 'setup', 'no code set yet');
  assert.strictEqual(call({ action: 'attSetInternalCode', idToken: LEAD, submissionId: uuid(), code: 'grape2026' }).code, 'forbidden', 'leads cannot set it');
  assert.strictEqual(call({ action: 'attSetInternalCode', idToken: ADMIN, submissionId: uuid(), code: 'ab' }).code, 'invalid', 'too short');
  assert.ok(call({ action: 'attSetInternalCode', idToken: ADMIN, submissionId: uuid(), code: 'grape2026' }).ok);
  assert.ok(env.props.INT_CODE_HASH && !JSON.stringify(env.props).includes('grape2026'), 'only the hash is kept');
  assert.ok(!new ctx.Tbl('ATT', 'Audit').all().some(a => JSON.stringify(a).includes('grape2026')), 'code not in the audit log');
  assert.strictEqual(call({ action: 'attLeadData', idToken: ADMIN }).intCodeSet, true);
  const RATE = user('tk-rate', 'Urate', 'Rate'); call({ action: 'requestAccess', idToken: RATE, nickname: 'Rate', projects: ['grape'] });
  call({ action: 'decideUsers', idToken: ADMIN, submissionId: uuid(), items: [{ lineUserId: 'Urate', userAction: 'approve', roles: ['staff'] }] });
  for (let i = 0; i < 5; i++) assert.strictEqual(call({ action: 'attJoinInternal', idToken: RATE, submissionId: uuid(), code: 'nope' + i }).code, 'invalid');
  assert.strictEqual(call({ action: 'attJoinInternal', idToken: RATE, submissionId: uuid(), code: 'grape2026' }).code, 'rate_limited', '6th try blocked even with the right code');
  assert.strictEqual(call({ action: 'attJoinInternal', idToken: STAFF, submissionId: uuid() }).code, 'invalid', 'code required');
  const j = call({ action: 'attJoinInternal', idToken: STAFF, submissionId: uuid(), code: ' grape2026 ' });
  assert.ok(j.ok && j.dc.internal && j.dc.consent && /^INT-/.test(j.dc.employee_id), JSON.stringify(j));
  const j2 = call({ action: 'attJoinInternal', idToken: STAFF, submissionId: uuid() });
  assert.strictEqual(j2.dc.employee_id, j.dc.employee_id, 'already joined: no code needed, same row');
  assert.strictEqual(call({ action: 'bootstrap', idToken: STAFF }).me.grape_dc, true, 'clock-in tab shows');
  const ci = checkIn(STAFF, { kit: '' });
  assert.ok(ci.ok, JSON.stringify(ci)); assert.strictEqual(ci.session.kit, 'NONE');
  const e = eod(STAFF, ci.session.session_id, { filmedHours: 0, sdCards: 0, tasks: [] });
  assert.ok(e.ok, JSON.stringify(e));
  assert.ok(!new ctx.Tbl('ATT', 'Camera hours').all().some(r => r.employee_id === j.dc.employee_id), 'no camera → no camera rows');
  // with a kit it behaves like a DC EOD
  const ci2 = checkIn(STAFF, { kit: 'GR05' }); assert.ok(ci2.ok);
  assert.ok(eod(STAFF, ci2.session.session_id, { filmedHours: 1, sdCards: 1 }).ok);
  ctx.tblReset_(true); ctx.attRecompute_();
  assert.ok(!new ctx.Tbl('ATT', 'Daily summary').all().some(r => r.employee_id === j.dc.employee_id), 'not in Daily summary');
  assert.ok(!new ctx.Tbl('ATT', 'Adecco hours').all().some(r => r.employee_id === j.dc.employee_id), 'not in Adecco hours');
  // Bank: SUP row marked Internal → out of the Daily summary, but team cameras still required with no kit
  const D = new ctx.Tbl('ATT', 'DCs'); D.update(D.find('employee_id', 'VN-TH-020'), { type: 'Internal' });
  ctx.tblReset_(true); ctx.attRecompute_();
  assert.ok(!new ctx.Tbl('ATT', 'Daily summary').all().some(r => r.employee_id === 'VN-TH-020'), 'internal supervisor not in Daily summary');
  const cfg = ctx.attCfg_(), S2 = new ctx.Tbl('ATT', 'Sessions');
  S2.insert({ session_id: 'sup-s2', employee_id: 'VN-TH-020', work_date: '2026-12-18', mode: 'official', venue_id: 'SKN-01', venue_name: 'x', kit: 'NONE', photo_time: '2026-12-18T08:00:00.000+07:00', status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  const b2 = { submissionId: uuid(), sessionId: 'sup-s2', submitTime: '2026-12-18T17:00:00.000+07:00' };
  assert.throws(() => ctx.writeEod_(S2.find('session_id', 'sup-s2'), ctx.eodValues_(Object.assign({}, b2, { filmedHours: 0, sdCards: 0, kitCondition: 'ok' }), cfg), b2, cfg, Date.now(), 'U', '', ''), /team cameras/);
  // lead view: internal account is still offered for linking; linking it to a DC row frees it from the internal row
  const ld = call({ action: 'attLeadData', idToken: LEAD });
  assert.ok(ld.users.some(u => u.line_user_id === 'Ustaff'), 'internal account still linkable');
  assert.ok(ld.dcs.find(d => d.employee_id === j.dc.employee_id).internal, 'tagged internal for the client');
  D.insert({ employee_id: 'VN-TH-099', project_id: 'GRA-TH-099', name_th: 'ทดสอบ', nickname: 'T', official_start: '2026-12-17', consent_signed: 'TRUE' });
  const lk = call({ action: 'attLinkDc', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-099', lineUserId: 'Ustaff' });
  assert.ok(lk.ok, JSON.stringify(lk));
  ctx.tblReset_(true);
  assert.strictEqual(new ctx.Tbl('ATT', 'DCs').find('employee_id', j.dc.employee_id).line_user_id, '', 'internal row released');
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().some(a => a.action === 'internal.unlink_for_dc'));
  // a DC account cannot be moved by joining as internal
  assert.strictEqual(call({ action: 'attJoinInternal', idToken: STAFF, submissionId: uuid() }).dc.internal, false, 'already a DC → stays DC');
});

t('photo pre-upload: check-in with photoId (fast path), fallback when unknown, owner only', () => {
  const up = call({ action: 'attPhoto', idToken: DC2, uploadId: uuid(), photo: JPEG });
  assert.ok(up.ok && up.photoId, JSON.stringify(up));
  assert.strictEqual(call({ action: 'attPhoto', idToken: user('tk-nobody', 'Unobody', 'X'), uploadId: uuid(), photo: JPEG }).ok, false, 'not linked → refused');
  const open = S().filter(s => s.employee_id === 'VN-TH-092' && s.status === 'open');
  open.forEach(s => assert.ok(eod(DC2, s.session_id).ok));
  const sid = uuid(), sub1 = uuid();
  const other = checkIn(DC3, { photoId: up.photoId, photo: undefined });
  assert.strictEqual(other.code, 'photo_missing', "someone else's upload is not usable");
  const ci = call({ action: 'attCheckIn', idToken: DC2, submissionId: sub1, sessionId: sid, venueUuid: 'ven-1', photoTime: now(), sentTime: now(), lat: VEN.lat, lng: VEN.lng, acc: 12, kit: 'GR12', photoId: up.photoId });
  assert.ok(ci.ok, JSON.stringify(ci));
  assert.strictEqual(new ctx.Tbl('ATT', 'Sessions').find('session_id', sid).photo_id, up.photoId);
  assert.strictEqual(checkIn(DC2, { photoId: 'nope', photo: undefined }).code, 'photo_missing');
});

t('lead fixes EOD hours / SD (any lead, reason, audited, original kept, Camera hours follows); travel override any day', () => {
  const e = new ctx.Tbl('ATT', 'EODs').all().find(x => x.employee_id === 'VN-TH-091' && x.mode === 'official');
  assert.ok(e, 'an official EOD exists');
  const date = String(e.work_date).slice(0, 10);
  const lst = call({ action: 'attDayEods', idToken: LEAD, employeeId: 'VN-TH-091', date });
  assert.ok(lst.ok && lst.eods.some(x => x.eod_id === e.eod_id), JSON.stringify(lst));
  assert.strictEqual(call({ action: 'attDayEods', idToken: DC1, employeeId: 'VN-TH-091', date }).code, 'forbidden', 'DCs cannot');
  assert.strictEqual(call({ action: 'attFixEod', idToken: LEAD, submissionId: uuid(), eodId: e.eod_id, filmedHours: 4, sdCards: 3, reason: '' }).code, 'invalid', 'reason required');
  assert.strictEqual(call({ action: 'attFixEod', idToken: LEAD, submissionId: uuid(), eodId: e.eod_id, filmedHours: 99, sdCards: 3, reason: 'DC กรอกผิด' }).code, 'invalid', 'range');
  const orig = Number(e.filmed_hours);
  const fx = call({ action: 'attFixEod', idToken: LEAD, submissionId: uuid(), eodId: e.eod_id, filmedHours: 4, sdCards: 3, reason: 'DC กรอกผิด แจ้งในกลุ่ม' });
  assert.ok(fx.ok, JSON.stringify(fx));
  ctx.tblReset_(true);
  const e2 = new ctx.Tbl('ATT', 'EODs').find('eod_id', e.eod_id);
  assert.strictEqual(Number(e2.filmed_hours), orig, 'DC number kept'); assert.strictEqual(Number(e2.fixed_hours), 4); assert.strictEqual(Number(e2.fixed_sd), 3);
  const cam = new ctx.Tbl('ATT', 'Camera hours').all().filter(c => c.eod_id === e.eod_id);
  assert.ok(cam.length && cam.every(c => Number(c.filmed_hours) === 4), 'Camera hours follows');
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().some(a => a.action === 'eod.fix' && a.target_id === e.eod_id || a.action === 'eod.fix'), 'audited');
  const h = call({ action: 'attHistory', idToken: DC1 });
  const hs = (h.sessions || h.history || []).find(x => x.eod && x.eod.eod_id === e.eod_id);
  if (hs) assert.strictEqual(hs.eod.filmed_hours, 4, 'DC history shows the fixed hours');
  // travel override on any day (approver only)
  const di = call({ action: 'attDayInfo', idToken: ADMIN, employeeId: 'VN-TH-091', date });
  assert.ok(di.ok && di.approver && di.day, JSON.stringify(di));
  assert.ok(call({ action: 'attDecide', idToken: ADMIN, submissionId: uuid(), employeeId: 'VN-TH-091', date, item: 'travel', decision: 'deny', reason: 'ทดสอบไม่ให้' }).ok);
  const di2 = call({ action: 'attDayInfo', idToken: ADMIN, employeeId: 'VN-TH-091', date });
  assert.strictEqual(di2.decided, 'deny'); assert.ok(di2.day.travel === 'Ineligible' || di2.day.travel === 'N/A', di2.day.travel);
  assert.ok(call({ action: 'attDecide', idToken: ADMIN, submissionId: uuid(), employeeId: 'VN-TH-091', date, item: 'travel', decision: 'clear', reason: '' }).ok);
  assert.strictEqual(call({ action: 'attDayInfo', idToken: ADMIN, employeeId: 'VN-TH-091', date }).decided, '');
});

t('lead fixes a supervisor\'s team cameras: change, untick = remove, audited', () => {
  const S = new ctx.Tbl('ATT', 'Sessions'), E = new ctx.Tbl('ATT', 'EODs'), C = new ctx.Tbl('ATT', 'Camera hours');
  S.insert({ session_id: 'sup-fx', employee_id: 'VN-TH-020', work_date: '2026-12-19', mode: 'official', venue_id: 'SKN-01', venue_name: 'x', kit: 'NONE', photo_time: '2026-12-19T08:00:00.000+07:00', status: 'closed', policy_json: '{}' });
  E.insert({ eod_id: 'eod-fx', session_id: 'sup-fx', employee_id: 'VN-TH-020', work_date: '2026-12-19', mode: 'official', filmed_hours: 43.3, sd_cards: 10, kit_condition: 'ok' });
  ['GR01', 'GR02', 'GR03'].forEach(k => C.insert({ eod_id: 'eod-fx', session_id: 'sup-fx', work_date: '2026-12-19', mode: 'official', employee_id: 'VN-TH-020', kit: k, filmed_hours: 4.33, sd_cards: 1, kit_condition: 'ok' }));
  ctx.tblReset_(true);
  const l = call({ action: 'attDayEods', idToken: LEAD, employeeId: 'VN-TH-020', date: '2026-12-19' });
  assert.ok(l.ok && l.eods[0].cams.length === 3, JSON.stringify(l));
  assert.strictEqual(call({ action: 'attFixEod', idToken: LEAD, submissionId: uuid(), eodId: 'eod-fx', reason: 'กดผิด', cams: [{ kit: 'GR01', keep: false }, { kit: 'GR02', keep: false }, { kit: 'GR03', keep: false }] }).code, 'invalid', 'at least one camera');
  const r = call({ action: 'attFixEod', idToken: LEAD, submissionId: uuid(), eodId: 'eod-fx', reason: 'GR03 ไม่ได้ใช้', cams: [{ kit: 'GR01', keep: true, filmedHours: 5, sdCards: 2 }, { kit: 'GR02', keep: true, filmedHours: 4.33, sdCards: 1 }, { kit: 'GR03', keep: false }] });
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(JSON.stringify(r.eod.removed), '["GR03"]');
  ctx.tblReset_(true);
  const rows = new ctx.Tbl('ATT', 'Camera hours').all().filter(c => c.eod_id === 'eod-fx');
  assert.strictEqual(JSON.stringify(rows.map(c => c.kit + ':' + c.filmed_hours).sort()), '["GR01:5","GR02:4.33"]');
  const e = new ctx.Tbl('ATT', 'EODs').find('eod_id', 'eod-fx');
  assert.strictEqual(Number(e.filmed_hours), 43.3, 'supervisor\'s own report kept'); assert.strictEqual(Number(e.fixed_hours), 9.33); assert.strictEqual(Number(e.fixed_sd), 3);
  assert.ok(new ctx.Tbl('ATT', 'Audit').all().some(a => a.action === 'eod.fix_cams'));
  assert.ok(new ctx.Tbl('ATT', 'Camera hours').all().some(c => c.eod_id !== 'eod-fx'), 'other rows untouched');
});

t('OT from filmed hours (17 Dec rule): minutes over 5 h + 5 min per full 25 min; corrected hours count', () => {
  const C = ctx.ATTC, cfg = { normalH: 8, lateAllowMin: 0, breakAfterH: 5, breakH: 1, earlyLeaveMin: 15, lateEodHm: '22:00', holidays: [], restDays: [0] };
  assert.strictEqual(C.otMin(cfg, 5), 0); assert.strictEqual(C.otMin(cfg, 4), 0);
  assert.strictEqual(C.otMin(cfg, 5 + 20 / 60), 20, '20 over: no full block');
  assert.strictEqual(C.otMin(cfg, 5 + 25 / 60), 30, '25 over: +5');
  assert.strictEqual(C.otMin(cfg, 5 + 50 / 60), 60, '50 over: +10');
  assert.strictEqual(C.otMin(cfg, 6.25), 90, '75 over: +15');
  const ms = (d, hm) => Date.parse(d + 'T' + hm + ':00+07:00');
  const sess = (d, hrs, endHm) => ({ id: 's1', venue: 'A', start: '09:00', end: '18:00', otEnd: '20:00', checkinMs: ms(d, '08:55'), flags: [], manual: false, eod: { ms: ms(d, endHm), flags: [], hrs } });
  const day = (d, sessions) => C.day(cfg, { date: d, type: C.dayType(cfg, d), leave: false, closed: true, sessions, decisions: { acks: {} } });
  // Fri: 09:00–19:00 on site (net 9), filmed 5 h 50 → normal 8, OT1.5 = 1 h (not net-8)
  let r = day('2026-12-18', [sess('2026-12-18', 5 + 50 / 60, '19:00')]);
  assert.strictEqual(r.normal, 8); assert.strictEqual(r.ot15, 1); assert.strictEqual(r.filmed, 5.83);
  // long on site but filmed 4 h → no OT
  r = day('2026-12-18', [sess('2026-12-18', 4, '19:00')]); assert.strictEqual(r.ot15, 0);
  // two venues: filmed adds up (3 + 3 = 6 h → 60 over + 10 = 70 min)
  const b = Object.assign(sess('2026-12-18', 3, '19:00'), { id: 's2', checkinMs: ms('2026-12-18', '13:00') });
  r = day('2026-12-18', [Object.assign(sess('2026-12-18', 3, '12:30')), b]); assert.strictEqual(r.ot15, 1.17);
  // Sunday: normal at 1x, OT at 3x
  r = day('2026-12-20', [sess('2026-12-20', 5 + 50 / 60, '19:00')]); assert.strictEqual(r.ot1, 8); assert.strictEqual(r.ot3, 1); assert.strictEqual(r.ot15, 0);
  // otBasis 'onsite' = old rule
  r = C.day(Object.assign({}, cfg, { otBasis: 'onsite' }), { date: '2026-12-18', type: 'work', leave: false, closed: true, sessions: [sess('2026-12-18', 5 + 50 / 60, '19:00')], decisions: { acks: {} } });
  assert.strictEqual(r.ot15, 1);
});

t('0.9.2 short day: review item with the DC reason, excuse/count one by one, excused dates for the phone', pinNow('2026-12-18T12:00:00+07:00', () => {   // dates below are 16–17 Dec
  new ctx.Tbl('ATT', 'Settings').insert({ key: 'shortDayFrom', value: JSON.stringify('2026-12-15'), notes: '' }); ctx.attCfgFlush_();
  const iso = (d, hm) => d + 'T' + hm + ':00.000+07:00';
  const Ss = new ctx.Tbl('ATT', 'Sessions'), Es = new ctx.Tbl('ATT', 'EODs');
  const mk = (d, hrs, issues) => { const id = uuid();
    Ss.insert({ session_id: id, employee_id: 'VN-TH-092', work_date: d, mode: 'official', seq: 1, venue_uuid: 'ven-1', venue_id: 'BKK-20', venue_name: 'ร่วมแสงศิลป์ 1', photo_time: iso(d, '09:00'), venue_start: '09:00', flags: '', status: 'closed', created_at: iso(d, '09:00') });
    Es.insert({ eod_id: uuid(), session_id: id, employee_id: 'VN-TH-092', work_date: d, mode: 'official', submit_time: iso(d, '17:00'), filmed_hours: hrs, issues: issues || '', flags: '' }); };
  mk('2026-12-16', 3, 'แบตหมดเร็วกว่าปกติ ต้องหยุดถ่าย\n⏳ ไม่ถึง 5 ชม.: แบตหมด — แบตกล้องหมดตอนบ่าย ไม่มีที่ชาร์จ');
  mk('2026-12-17', 6, 'ลูกค้าเยอะ ถ่ายได้ต่อเนื่องทั้งวัน');
  ctx.tblReset_(true);
  const q = call({ action: 'attReview', idToken: LEAD });
  const day = d => q.days.find(x => x.employee_id === 'VN-TH-092' && x.date === d);
  const it = day('2026-12-16').items.find(i => i.type === 'short_day');
  assert.ok(it && it.fix === 'short' && /รวม 3 ชม/.test(it.th), JSON.stringify(it));
  assert.strictEqual(it.note, 'แบตหมด — แบตกล้องหมดตอนบ่าย ไม่มีที่ชาร์จ');
  assert.ok(!(day('2026-12-17') || { items: [] }).items.some(i => i.type === 'short_day'), '6 h day: no item');
  const dec = (decision) => call({ action: 'attDecide', idToken: LEAD, submissionId: uuid(), employeeId: 'VN-TH-092', date: '2026-12-16', item: 'short_day', decision });
  assert.strictEqual(dec('ack').code, 'bad_request', 'short day needs excuse or count');
  assert.ok(dec('excuse').ok);
  ctx.tblReset_(true);
  const q2 = call({ action: 'attReview', idToken: LEAD });
  assert.ok(!(q2.days.find(x => x.employee_id === 'VN-TH-092' && x.date === '2026-12-16') || { items: [] }).items.some(i => i.type === 'short_day'), 'closed after excuse');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.attExcused_('VN-TH-092'))), ['2026-12-16']);
  assert.ok(dec('count').ok); ctx.tblReset_(true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.attExcused_('VN-TH-092'))), [], 'counted → not excused');
}));

t('0.9.7 tasks: internal staff add exact platform names, EOD cycles saved per task / per camera', () => {
  const T = new ctx.Tbl('ATT', 'Task list');
  const dcAdd = call({ action: 'attTaskAdd', idToken: DC2, submissionId: uuid(), task: 'fold_boxes_by_dc' });
  assert.ok(dcAdd.ok && dcAdd.added, 'linked DCs can add (0.9.9) ' + JSON.stringify(dcAdd));
  assert.ok(/\(VN-TH-/.test(new ctx.Tbl('ATT', 'Task list').find('task', 'fold_boxes_by_dc').added_by), 'who added it is kept');
  assert.strictEqual(call({ action: 'attTaskAdd', idToken: user('tk-nobody', 'Unobody', 'Nobody'), submissionId: uuid(), task: 'x_y' }).code, 'forbidden', 'not on the Grape team');
  assert.strictEqual(call({ action: 'attTaskAdd', idToken: LEAD, submissionId: uuid(), task: '!!' }).code, 'invalid', 'too short / nothing usable');
  assert.deepStrictEqual(['Packing pencil', '  Cable packaging — adapter kit boxing ', 'PACK-towels into bags!', 'พับกล่อง ใหญ่'].map(ctx.TK.norm),
    ['packing_pencil', 'cable_packaging__adapter_kit_boxing', 'pack_towels_into_bags', 'พับกล่อง_ใหญ่'], 'typed codes normalised like the platform names');
  const a = call({ action: 'attTaskAdd', idToken: LEAD, submissionId: uuid(), task: 'cable_packaging__adapter_kit_boxing' });
  assert.ok(a.ok && a.added && a.tasks.includes('cable_packaging__adapter_kit_boxing'), JSON.stringify(a));
  assert.ok(call({ action: 'attTaskAdd', idToken: LEAD, submissionId: uuid(), task: 'packing_pencil' }).ok);
  assert.strictEqual(call({ action: 'attTaskAdd', idToken: LEAD, submissionId: uuid(), task: 'packing_pencil' }).added, false, 'no duplicates');
  const cfg = ctx.attCfg_(), list = ctx.tkList_();
  const bad = cy => { try { ctx.eodValues_({ filmedHours: 5, sdCards: 1, kitCondition: 'ok', cycles: cy }, cfg); return 'no error'; } catch (e) { return (e.extra && e.extra.errors || []).map(x => x.code).join(','); } };
  assert.strictEqual(bad([{ task: 'packing_pencil', sec: 0 }]), 'sec');
  assert.strictEqual(bad([{ task: '', sec: 30 }]), 'task', 'a task must be picked (no free text)');
  const v = ctx.eodValues_({ filmedHours: 5, sdCards: 1, kitCondition: 'ok', cycles: [{ task: 'packing_pencil', sec: 45 }, { task: 'not_on_list_yet', sec: 90 }] }, cfg);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(v.cycles)), [{ task: 'packing_pencil', sec: 45, typed: '' }, { task: '', sec: 90, typed: 'not_on_list_yet' }], 'unknown name (stale phone list) kept');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(v.tasks)), ['packing_pencil']);
  const noCy = ctx.eodValues_({ filmedHours: 5, sdCards: 1, kitCondition: 'ok' }, cfg);
  assert.strictEqual(noCy.cycles.length, 0, 'older phones without tasks still accepted');
  // write: DC row + supervisor per camera (room)
  const S2 = new ctx.Tbl('ATT', 'Sessions');
  S2.insert({ session_id: 'tk-s1', employee_id: 'VN-TH-092', work_date: '2026-12-25', mode: 'official', venue_id: 'BKK-20', venue_name: 'ร้าน A', kit: 'GR14', photo_time: '2026-12-25T08:00:00.000+07:00', status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  const b = { submissionId: uuid(), sessionId: 'tk-s1', submitTime: '2026-12-25T15:00:00.000+07:00' };
  ctx.writeEod_(S2.find('session_id', 'tk-s1'), v, b, cfg, Date.parse(b.submitTime), 'U', '', '');
  S2.insert({ session_id: 'tk-s2', employee_id: 'VN-TH-020', work_date: '2026-12-25', mode: 'official', venue_id: 'WH-01', venue_name: 'ร่วมแสงศิลป์ 1', kit: 'NONE', photo_time: '2026-12-25T08:00:00.000+07:00', status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  const b2 = { submissionId: uuid(), sessionId: 'tk-s2', submitTime: '2026-12-25T17:00:00.000+07:00' };
  const v2 = ctx.eodValues_(Object.assign({}, b2, { cameras: [{ kit: 'GR01', filmedHours: 3, sdCards: 1, cycles: [{ task: 'packing_pencil', sec: 50 }] }, { kit: 'GR04', filmedHours: 3, sdCards: 1, cycles: [{ task: 'cable_packaging__adapter_kit_boxing', sec: 120 }] }] }), cfg);
  ctx.writeEod_(S2.find('session_id', 'tk-s2'), v2, b2, cfg, Date.parse(b2.submitTime), 'U', '', '');
  const rows = new ctx.Tbl('ATT', 'Task cycles').all();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rows.map(r => [r.employee_id, r.venue_id, r.kit, r.task, Number(r.cycle_sec), r.typed]))), [
    ['VN-TH-092', 'BKK-20', 'GR14', 'packing_pencil', 45, ''], ['VN-TH-092', 'BKK-20', 'GR14', '', 90, 'not_on_list_yet'],
    ['VN-TH-020', 'WH-01', 'GR01', 'packing_pencil', 50, ''], ['VN-TH-020', 'WH-02', 'GR04', 'cable_packaging__adapter_kit_boxing', 120, '']]);
  // phone data: list + venue order + own last rows
  const pub = ctx.tkPublic_();
  assert.ok(pub.list.includes('packing_pencil') && pub.byVenue['BKK-20'][0] === 'packing_pencil');
  assert.strictEqual(ctx.tkMine_('VN-TH-092').length, 2);
  const ld = call({ action: 'attLeadData', idToken: LEAD });
  assert.ok(ld.taskList.includes('packing_pencil'));
  // 0.9.8: venue tasks also from uploaded footage (pull Task videos × Camera hours kit/day → venue)
  // a camera at two locations the same day: clip time decides (GR19 Winnergem 09:00–12:00, NSP 13:00–17:00)
  const vis = ctx.TK.visits([{ kit: 'GR19', work_date: '2026-12-23', venue_id: 'BKK-07', session_id: 'a', eod_id: 'ea' }, { kit: 'GR19', work_date: '2026-12-23', venue_id: 'BKK-15', session_id: 'b', eod_id: 'eb' }],
    [{ session_id: 'a', photo_time: '2026-12-23T09:00:00+07:00' }, { session_id: 'b', photo_time: '2026-12-23T13:00:00+07:00' }],
    [{ eod_id: 'ea', submit_time: '2026-12-23T12:00:00+07:00' }, { eod_id: 'eb', submit_time: '2026-12-23T17:00:00+07:00' }])['GR19|2026-12-23'];
  assert.deepStrictEqual([ctx.TK.pick(vis, '09:21'), ctx.TK.pick(vis, '14:05'), ctx.TK.pick(vis, '12:30'), ctx.TK.pick(vis, '08:30')], ['BKK-07', 'BKK-15', 'BKK-07', 'BKK-07']);
  const pull = env.addBook('Grape platform pull COPY'); const tv = pull.insertSheet('Task videos');
  tv.getRange(1, 1, 4, 7).setValues([['kit', 'film_date', 'task', 'first_start', 'head_sec', 'left_sec', 'right_sec'],
    ['GR14', '2026-12-25', 'box_pack', '09:00:00', 600, 590, 600], ['GR04', '2026-12-25', 'towel_folding', '09:00:00', 300, 300, 300], ['GR14', '2026-12-25', 'unknown', '10:00:00', 50, 50, 50]]);
  new ctx.Tbl('ATT', 'Settings').insert({ key: 'pullId', value: JSON.stringify(pull.getId()), notes: '' }); ctx.attCfgFlush_();
  env.CacheService.getScriptCache().remove('tk_foot'); env.CacheService.getScriptCache().remove('tk_list'); ctx.attBump_();
  const pub2 = ctx.tkPublic_();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pub2.byVenue['BKK-20'])), ['box_pack', 'packing_pencil'], 'footage first (10 min), then DC picks; unknown skipped');
  assert.ok(pub2.byVenue['WH-02'].includes('towel_folding') && !pub2.byVenue['BKK-20'].includes('towel_folding'), 'no overlap between locations');
  assert.ok(pub2.list.includes('box_pack') && !pub2.list.includes('unknown'));
});

t('0.9.12 DC fixes own EOD: until 23:59 same day, max 3 times, not after a lead fix; camera + task rows follow', () => {
  const d = ctx.attTbl_('DCs').find('line_user_id', 'Udc2'); assert.ok(d, 'DC2 linked');
  const kit = d.kit && d.kit !== 'NONE' ? d.kit : 'GR11', today = ctx.ATT.bkkDate(Date.now());
  const S2 = new ctx.Tbl('ATT', 'Sessions'), sid = 'ee-' + uuid();
  S2.insert({ session_id: sid, employee_id: d.employee_id, line_user_id: 'Udc2', work_date: today, mode: 'official', venue_id: 'BKK-20', venue_name: 'ร้าน A', kit, photo_time: new Date(Date.now() - 3 * 3600e3).toISOString(), status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  const cfg = ctx.attCfg_(), list = ctx.tkList_();
  const v0 = ctx.eodValues_({ filmedHours: 4.17, sdCards: 3, kitCondition: 'ok', issues: 'วันนี้ไม่มีปัญหา ทุกอย่างเรียบร้อยดี', cycles: [{ task: list[0], sec: 45 }] }, cfg);
  const b0 = { submissionId: uuid(), sessionId: sid, submitTime: new Date().toISOString() };
  const w = ctx.writeEod_(S2.find('session_id', sid), v0, b0, cfg, Date.now(), 'Udc2', '', '');
  const eodId = w.session.eod.eod_id;
  const mine = ctx.mySessions_(d.employee_id, 3).find(x => x.session_id === sid);
  assert.ok(mine.eod.edits_left === 3 && mine.eod.edit_why === '' && mine.eod.cycles.length === 1 && mine.eod.cams.length === 1, 'phone gets edit details: ' + JSON.stringify(mine.eod));
  const edit = extra => call(Object.assign({ action: 'attEodEdit', idToken: DC2, submissionId: uuid(), eodId, filmedHours: 2.5, sdCards: 2, kitCondition: 'ok', kitNote: '', issues: 'วันนี้ไม่มีปัญหา ทุกอย่างเรียบร้อยดี', cycles: [{ task: list[0], sec: 50 }, { task: list[1], sec: 90 }] }, extra || {}));
  assert.strictEqual(call({ action: 'attEodEdit', idToken: DC1, submissionId: uuid(), eodId, filmedHours: 1, sdCards: 1, kitCondition: 'ok', issues: 'x' }).code, 'not_found', 'only the owner');
  const r1 = edit();
  assert.ok(r1.ok && r1.edit === 1 && r1.edits_left === 2, JSON.stringify(r1));
  const e1 = ctx.attTbl_('EODs').find('eod_id', eodId);
  assert.ok(Number(e1.filmed_hours) === 2.5 && Number(e1.sd_cards) === 2 && JSON.parse(e1.orig_json).filmed_hours === 4.17, 'original kept');
  const cams = ctx.attTbl_('Camera hours').filter(c => c.eod_id === eodId), cy = ctx.attTbl_('Task cycles').filter(c => c.eod_id === eodId);
  assert.ok(cams.length === 1 && Number(cams[0].filmed_hours) === 2.5 && cy.length === 2 && cy.map(c => Number(c.cycle_sec)).join() === '50,90', 'rows rewritten');
  assert.ok(edit().ok && edit().ok, '2nd, 3rd');
  const r4 = edit(); assert.ok(r4.code === 'invalid' && /3 ครั้ง/.test(r4.message), 'max 3: ' + JSON.stringify(r4));
  assert.strictEqual(JSON.parse(ctx.attTbl_('EODs').find('eod_id', eodId).orig_json).filmed_hours, 4.17, 'orig_json stays the very first values');
  // too late (next day) and lead-fixed
  const E = ctx.attTbl_('EODs'); E.update(E.find('eod_id', eodId), { edit_count: 0 });
  const real = Date.now; Date.now = () => real() + 864e5;
  try { const late = edit(); assert.ok(late.code === 'invalid' && /หมดเวลา/.test(late.message), 'too late: ' + JSON.stringify(late)); } finally { Date.now = real; }
  E.update(E.find('eod_id', eodId), { fixed_hours: 3, fixed_by: 'Nene' });
  const lf = edit(); assert.ok(lf.code === 'invalid' && /หัวหน้าแก้ไข/.test(lf.message), 'lead fixed: ' + JSON.stringify(lf));
  assert.strictEqual(ctx.EE.why({ fixed_hours: '', edit_count: 0, work_date: today }, cfg, Date.parse(today + 'T23:58:00+07:00')), '');
  assert.strictEqual(ctx.EE.why({ fixed_hours: '', edit_count: 0, work_date: today }, cfg, Date.parse(today + 'T23:59:30+07:00')), '', '23:59 still ok (minute)');
});

t('0.9.13 internal staff choose to post: flag stored, in the 21:00 summary only when posted, never ranked', () => {
  assert.strictEqual(ctx.attPosted_({ type: 'Internal' }, { posted: true }), 'TRUE');
  assert.strictEqual(ctx.attPosted_({ type: 'Internal' }, {}), 'FALSE');
  assert.strictEqual(ctx.attPosted_({ type: '' }, { posted: false }), '', 'DCs always post');
  const D = new ctx.Tbl('ATT', 'DCs'), Ss = new ctx.Tbl('ATT', 'Sessions'), Es = new ctx.Tbl('ATT', 'EODs'), date = '2027-03-10';   // a day no other test writes to (30 Dec became "today")
  D.insert({ employee_id: 'INT-POST1', project_id: 'INT', name_th: 'เบนซ์', nickname: 'Benz', type: 'Internal', hr_status: 'Active' });
  D.insert({ employee_id: 'INT-POST2', project_id: 'INT', name_th: 'เนเน่', nickname: 'Nene', type: 'Internal', hr_status: 'Active' });
  const mk = (emp, hrs, posted) => { const id = uuid(); Ss.insert({ session_id: id, employee_id: emp, work_date: date, mode: 'official', seq: 1, venue_uuid: 'ven-1', venue_id: 'WH-01', venue_name: 'ร่วมแสงศิลป์ 1', photo_time: date + 'T09:00:00.000+07:00', status: 'closed', posted, created_at: date + 'T09:00:00.000+07:00' });
    Es.insert({ eod_id: uuid(), session_id: id, employee_id: emp, work_date: date, mode: 'official', submit_time: date + 'T17:00:00.000+07:00', filmed_hours: hrs, flags: '', posted }); };
  mk('INT-POST1', 20, 'TRUE'); mk('INT-POST2', 7, 'FALSE');
  ctx.tblReset_(true);
  const real = Date.now; Date.now = () => Date.parse(date + 'T21:00:00+07:00');
  try {
    const m = ctx.vlBuild_(date);
    assert.ok(/ถ่ายได้ 20\.0 ชม\. จาก 1 คน/.test(m.staff), 'posted internal counted, unposted not: ' + m.staff);
    assert.ok(!/Benz|เบนซ์/.test(m.staff.split('🏆')[1]), 'internal never in the ranking');
  } finally { Date.now = real; }
});

t('schema order matches the live sheets (29 Dec: posted column inserted on the sheets to match 0.9.13)', () => {
  const S = ctx.ATT_SCHEMA, js = JSON.stringify;
  assert.strictEqual(js(S.Sessions.slice(-5)), js(['entry_reason', 'created_at', 'posted', 'venue_end', 'venue_ot_end']), 'live Sessions AG:AK');
  assert.strictEqual(js(S.EODs.slice(-6)), js(['fixed_at', 'fixed_reason', 'posted', 'edit_count', 'edited_at', 'orig_json']), 'live EODs AD:AI');
});

t('0.9.14 EOD entered by a lead from the group post: the phone\'s late copy is accepted quietly', () => {
  const d = ctx.attTbl_('DCs').find('line_user_id', 'Udc2'), S2 = new ctx.Tbl('ATT', 'Sessions'), sid = 'rc-' + uuid(), today = ctx.ATT.bkkDate(Date.now());
  S2.insert({ session_id: sid, employee_id: d.employee_id, line_user_id: 'Udc2', work_date: today, mode: 'official', venue_id: 'BKK-20', venue_name: 'ร้าน A', kit: d.kit || 'GR11', photo_time: new Date(Date.now() - 6 * 3600e3).toISOString(), status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  const cfg = ctx.attCfg_();
  ctx.writeEod_(S2.find('session_id', sid), ctx.eodValues_({ filmedHours: 5, sdCards: 3, kitCondition: 'ok', issues: 'วันนี้ไม่มีปัญหา' }, cfg), { submissionId: uuid(), sessionId: sid, submitTime: new Date().toISOString() }, cfg, Date.now(), 'Ulead', 'recover:Benz', 'จากโพสต์ในกลุ่ม');
  const late = call({ action: 'attEod', idToken: DC2, submissionId: uuid(), sessionId: sid, submitTime: new Date(Date.now() - 3600e3).toISOString(), filmedHours: 5, sdCards: 3, kitCondition: 'ok', issues: 'วันนี้ไม่มีปัญหา' });
  assert.ok(late.ok && late.recovered, 'quiet ok: ' + JSON.stringify(late));
  assert.strictEqual(ctx.attTbl_('EODs').filter(e => e.session_id === sid).length, 1, 'no second EOD');
  // a normal second EOD is still refused
  const sid2 = 'rc2-' + uuid();
  S2.insert({ session_id: sid2, employee_id: d.employee_id, line_user_id: 'Udc2', work_date: today, mode: 'official', venue_id: 'BKK-20', venue_name: 'ร้าน A', kit: d.kit || 'GR11', photo_time: new Date(Date.now() - 6 * 3600e3).toISOString(), status: 'open', policy_json: '{}', venue_lat: '', venue_lng: '' });
  ctx.writeEod_(S2.find('session_id', sid2), ctx.eodValues_({ filmedHours: 5, sdCards: 3, kitCondition: 'ok', issues: 'x' }, cfg), { submissionId: uuid(), sessionId: sid2, submitTime: new Date().toISOString() }, cfg, Date.now(), 'Udc2', '', '');
  assert.strictEqual(call({ action: 'attEod', idToken: DC2, submissionId: uuid(), sessionId: sid2, submitTime: new Date().toISOString(), filmedHours: 5, sdCards: 3, kitCondition: 'ok', issues: 'x' }).code, 'invalid');
});

t('0.9.16 whole day re-entered by a lead (Ref + -recover): the phone\'s late check-in and EOD are accepted quietly', () => {
  const d = ctx.attTbl_('DCs').find('line_user_id', 'Udc2'), S2 = new ctx.Tbl('ATT', 'Sessions'), sid = uuid(), today = ctx.ATT.bkkDate(Date.now());
  const rid = sid.slice(0, 8) + '-recover', eid = 'rc-eod-' + uuid();
  S2.insert({ session_id: rid, employee_id: d.employee_id, line_user_id: 'Udc2', work_date: today, mode: 'official', venue_id: 'BKK-20', venue_name: 'ร้าน A', kit: d.kit || 'GR11', photo_time: new Date(Date.now() - 6 * 3600e3).toISOString(), status: 'closed', eod_id: eid, entered_by: 'recover:Benz', policy_json: '{}' });
  new ctx.Tbl('ATT', 'EODs').insert({ eod_id: eid, session_id: rid, employee_id: d.employee_id, work_date: today, mode: 'official', filmed_hours: 5, sd_cards: 3, kit_condition: 'ok', entered_by: 'recover:Benz' });
  const nS = ctx.attTbl_('Sessions').all().length, nE = ctx.attTbl_('EODs').all().length;
  const ci = call({ action: 'attCheckIn', idToken: DC2, submissionId: uuid(), sessionId: sid, venueUuid: 'nope', photoTime: new Date(Date.now() - 5 * 864e5).toISOString(), kit: 'GR11' });
  assert.ok(ci.ok && ci.recovered, 'check-in quiet ok: ' + JSON.stringify(ci));
  const eo = call({ action: 'attEod', idToken: DC2, submissionId: uuid(), sessionId: sid, submitTime: new Date().toISOString(), filmedHours: 5, sdCards: 3, kitCondition: 'ok' });
  assert.ok(eo.ok && eo.recovered, 'EOD quiet ok: ' + JSON.stringify(eo));
  assert.strictEqual(ctx.attTbl_('Sessions').all().length, nS, 'no new session'); assert.strictEqual(ctx.attTbl_('EODs').all().length, nE, 'no new EOD');
  // another DC with the same Ref prefix is not matched
  assert.strictEqual(ctx.attRecovered_('OTHER', sid), null);
});

console.log('\n' + n + ' attendance tests passed');
