// End-to-end backend test against mocked Google services. Run: node tests/backend.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { makeEnv, OPS } = require('./gas-mock');

const HEAD = ['Venue ID', 'Venue', 'Venue (English)', 'City', 'Projects', 'Industry', 'Environment type', 'Task types', 'Status', 'Lead (our side)',
  'Venue contact', 'Address', 'Google Maps', 'Operators allowed (max)', 'Guava operators', 'Grape operators', 'Target hours', 'Rose planned hours',
  'Venue fee (THB)', 'Fee basis', 'Total payment to venue (THB)', 'Start date', 'End date', 'Days', 'Hours per day', 'Max operator-hours',
  'Example tasks', 'Tasks as originally listed', 'Rose environment ID', 'Notes'];
const COL = h => HEAD.indexOf(h) + 1;

function buildMaster(env) {
  const book = env.addBook('Leads master COPY');
  book.sheets = [];
  const mk = (tab, rows) => {
    const sh = book.insertSheet(tab);
    sh._set(1, 1, tab + ' venues'); sh._set(2, 1, 'One row per venue.');
    HEAD.forEach((h, i) => sh._set(4, i + 1, h));
    rows.forEach((r, k) => {
      const row = 5 + k;
      HEAD.forEach((h, i) => { if (r[h] !== undefined) sh._set(row, i + 1, r[h]); });
      sh._set(row, COL('Total payment to venue (THB)'), `=S${row}*Q${row}`);
      sh._set(row, COL('Days'), `=W${row}-V${row}+1`);
    });
    return sh;
  };
  const bkk = [];
  for (let i = 1; i <= 19; i++) bkk.push({ 'Venue ID': 'BKK-' + String(i).padStart(2, '0'), 'Venue': 'Venue ' + i, 'City': 'Bangkok', 'Status': 'TBC' });
  Object.assign(bkk[1], { 'Venue': 'Demo Mart', 'Venue (English)': 'Demo Mart', 'Projects': 'Grape, Guava, Rose', 'Venue contact': 'K.Demo 0800000000',
    'Google Maps': 'https://maps.app.goo.gl/DemoLink123', 'Task types': 'Packing and bagging, Labelling', 'Example tasks': 'Packing; demo labelling', 'Notes': 'Demo note', 'Status': 'Active' });
  Object.assign(bkk[4], { 'Venue': 'ร้านกรองตัวอย่าง', 'Venue (English)': 'Demo Filter', 'Projects': 'Grape, Guava, Rose', 'Google Maps': 'Map (search)' });
  bkk.push({ 'Venue ID': 'WH-01', 'Venue': 'โกดังตัวอย่าง 1', 'City': 'Samut Sakhon', 'Projects': 'Grape', 'Status': 'Contract pending' });
  bkk.push({ 'Venue ID': 'WH-02', 'Venue': 'โกดังตัวอย่าง 2', 'City': 'Samut Sakhon', 'Projects': 'Guava', 'Status': 'Contract pending' });
  const shB = mk('Bangkok', bkk);
  mk('UBON', [{ 'Venue ID': 'UBN-01', 'Venue': 'ร้านวัสดุตัวอย่าง', 'Venue (English)': 'Demo supply', 'City': 'Ubon Ratchathani', 'Status': 'OK to go in' }]);
  mk('SNO', [{ 'Venue ID': 'SKN-01', 'Venue': 'Demo nails', 'City': 'Sakon Nakhon', 'Status': 'OK to go in' }]);
  return { book, shB };
}

const env = makeEnv({ urlMap: {
  'https://maps.app.goo.gl/DemoLink123': { redirect: 'https://www.google.com/maps/place/Choice+Mart/@13.9100,100.4000,17z/data=!3d13.91012!4d100.40034' }
} });
const master = buildMaster(env);
env.props.MASTER_ID = master.book.id;
env.props.LINE_CHANNEL_ID = '2011743278';

const ctx = vm.createContext(Object.assign({}, env, { console: env.console, JSON, Math, Date, Object, Array, String, Number, RegExp, Error, parseInt, parseFloat, isFinite, encodeURIComponent, decodeURIComponent }));
ctx.Buffer = Buffer;
for (const f of ['Core.gs', 'Db.gs', 'Auth.gs', 'Main.gs', 'Venues.gs', 'Master.gs', 'Approvals.gs', 'Sync.gs', 'Maps.gs', 'Admin.gs', 'Setup.gs', 'Attend.gs', 'AttCalc.gs', 'Bot.gs', 'Verified.gs', 'Tasks.gs', 'EodEdit.gs']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8'), ctx, { filename: f });
}
const call = (body) => { const s = JSON.stringify(body); return JSON.parse(ctx.doPost({ postData: { contents: s, length: s.length } }).s); };
const uuid = () => require('crypto').randomUUID();
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const user = (tok, sub, name) => { env.tokens[tok] = { sub, name }; return tok; };
const ADMIN1 = user('tk-admin1', 'Uadmin1', 'Admin1'), STAFF1 = user('tk-staff1', 'Ustaff1', 'Staff1'), APPROVER1 = user('tk-approver1', 'Uapprover1', 'Approver1'), SUPER1 = user('tk-super1', 'Usuper1', 'Super1');
const bkkCell = (row, h) => master.shB._get(row, COL(h));
const findRow = (id) => { for (let r = 5; r <= master.shB.getLastRow(); r++) if (bkkCell(r, 'Venue ID').v === id) return r; return 0; };

t('setup creates DB and ADMIN', () => {
  ctx.setup();
  assert.ok(env.props.DB_ID && env.props.ADMIN_ID);
  assert.ok(env.books[env.props.ADMIN_ID].getSheetByName('Users'));
});

t('forged and unknown tokens', () => {
  assert.strictEqual(call({ action: 'bootstrap', idToken: 'forged' }).code, 'auth');
  assert.strictEqual(call({ action: 'nope', idToken: ADMIN1 }).code, 'bad_request');
  const r = call({ action: 'bootstrap', idToken: ADMIN1 });
  assert.strictEqual(r.me.status, 'new');
  assert.strictEqual(r.config.taskTypes, undefined, 'no config before approval');
});

t('access request -> no data until approved', () => {
  for (const [tk, nick] of [[ADMIN1, 'Admin1'], [STAFF1, 'Staff1'], [APPROVER1, 'Approver1'], [SUPER1, 'Super1']]) assert.strictEqual(call({ action: 'requestAccess', idToken: tk, nickname: nick, projects: ['grape'] }).status, 'requested');
  assert.strictEqual(call({ action: 'listVenues', idToken: STAFF1 }).code, 'forbidden');
  ctx.makeAdmin('Admin1');
  assert.strictEqual(call({ action: 'bootstrap', idToken: ADMIN1 }).me.status, 'active');
});

t('roles: only admin grants approver roles; user_approver activates staff', () => {
  let r;
  r = callDecide(ADMIN1, 'Usuper1', 'approve', ['all'], ['staff', 'user_approver']);
  assert.ok(r.ok, JSON.stringify(r));
  r = callDecide(SUPER1, 'Uapprover1', 'approve', ['all'], ['staff', 'venue_approver']);
  assert.strictEqual(r.code, 'forbidden', 'Super1 cannot grant approver role');
  assert.ok(callDecide(SUPER1, 'Ustaff1', 'approve', ['grape']).ok, 'Super1 activates staff');
  assert.ok(callDecide(ADMIN1, 'Uapprover1', 'approve', ['all'], ['staff', 'venue_approver']).ok);
  assert.strictEqual(callDecide(SUPER1, 'Usuper1', 'disable').code, 'forbidden', 'no self change');
  const extra = user('tk-x', 'Ux', 'X');
  call({ action: 'requestAccess', idToken: extra, nickname: 'Flex' });
  const ok = callDecide(SUPER1, 'Ux', 'approve');
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.strictEqual(ok.user.projects, 'all', 'approved without picking projects = all projects');
});
function callDecide(tk, sub, act, projects, roles) {
  return call({ action: 'decideUser', idToken: tk, submissionId: uuid(), lineUserId: sub, userAction: act, projects, roles });
}

t('sync copies master, resolves short link, skips "Map (search)"', () => {
  const R = (lat, lng, lt) => ({ results: [{ geometry: { location: { lat, lng }, location_type: lt }, address_components: [{ short_name: 'TH' }] }] });
  env.urlMap['https://maps.app.goo.gl/TextOnly1'] = { redirect: 'https://maps.google.com?q=Demo+Shop+12+Rama+4' };
  env.geo['Demo Shop 12 Rama 4'] = R(13.72, 100.53, 'ROOFTOP');
  env.geo['Somewhere vague, Bangkok, Thailand'] = R(13.75, 100.5, 'APPROXIMATE');
  master.shB._set(findRow('BKK-03'), COL('Google Maps'), 'https://maps.app.goo.gl/TextOnly1');
  master.shB._set(findRow('BKK-04'), COL('Address'), 'Somewhere vague');
  ctx.syncJob();
  let vv = call({ action: 'listVenues', idToken: ADMIN1 }).venues;
  assert.strictEqual(vv.find(x => x.master_id === 'BKK-03').lat, 13.72, 'place text in link geocoded');
  assert.strictEqual(vv.find(x => x.master_id === 'BKK-03').gps_verified, false);
  assert.strictEqual(vv.find(x => x.master_id === 'BKK-04').lat, null, 'district-level result rejected');
  const v = call({ action: 'listVenues', idToken: ADMIN1 }).venues;
  assert.strictEqual(v.length, 23);
  const cm = v.find(x => x.master_id === 'BKK-02');
  assert.deepStrictEqual(cm.projects.sort(), ['grape', 'guava', 'rose']);
  assert.strictEqual(cm.lat, 13.91012); assert.strictEqual(cm.gps_source, 'link'); assert.strictEqual(cm.gps_verified, false);
  assert.strictEqual(v.find(x => x.master_id === 'BKK-05').maps_url, '');
  const staff1Sees = call({ action: 'listVenues', idToken: STAFF1 }).venues;
  assert.ok(!staff1Sees.find(x => x.master_id === 'UBN-01'), 'grape user does not see Ubon');
  assert.ok(staff1Sees.find(x => x.master_id === 'BKK-01'), 'grape user sees unassigned Bangkok venue');
});

const T1 = { project: 'grape', task_type: 'Folding', name: 'Folding boxes', posture: 'standing', movement: 'stationary', spot: 'Back room' };
let newVenue, sub1 = uuid();
t('submit new venue: duplicate guard, idempotent retry', () => {
  let r = call({ action: 'submitVenue', idToken: STAFF1, submissionId: uuid(), venue: { name_en: 'Demo filter', region: 'Bangkok', projects: ['grape'] }, tasks: [] });
  assert.strictEqual(r.code, 'duplicate');
  const body = { action: 'submitVenue', idToken: STAFF1, submissionId: sub1,
    venue: { name_th: '=IMPORTXML("http://x")', name_en: 'Box Shop', region: 'Bangkok', projects: ['grape'], contact: '+66 81 111 2222' },
    tasks: [T1], gps: { lat: 13.70001, lng: 100.60001, source: 'gps', accuracy: 12 } };
  r = call(body);
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.venue.approval_status, 'pending_new');
  assert.strictEqual(r.venue.gps_verified, true);
  const again = call(body);
  assert.strictEqual(again.venue.uuid, r.venue.uuid, 'same result on retry');
  const db = env.books[env.props.DB_ID];
  assert.strictEqual(db.getSheetByName('Venues').getLastRow() - 1, 24, 'no duplicate row');
  assert.strictEqual(db.getSheetByName('VenueTasks').getLastRow() - 1, 1);
  const nameCell = db.getSheetByName('Venues')._get(25, 4);
  assert.strictEqual(nameCell.raw, '\'=IMPORTXML("http://x")', 'formula injection neutralised');
  newVenue = r.venue;
  assert.strictEqual(call({ action: 'submissionStatus', idToken: STAFF1, submissionId: sub1 }).found, true);
  assert.strictEqual(call({ action: 'submissionStatus', idToken: APPROVER1, submissionId: sub1 }).code, 'bad_request', 'other user cannot read it');
});

t('pending venue visible on map, staff cannot review', () => {
  assert.ok(call({ action: 'listVenues', idToken: STAFF1 }).venues.find(v => v.uuid === newVenue.uuid && v.pending));
  assert.strictEqual(call({ action: 'listReview', idToken: STAFF1 }).code, 'forbidden');
});

let changeNew;
t('approve new venue -> master row with next ID, formulas kept', () => {
  const rv = call({ action: 'listReview', idToken: APPROVER1 });
  assert.ok(rv.ok, JSON.stringify(rv));
  changeNew = rv.items.find(i => i.kind === 'new');
  const lastBefore = master.shB.getLastRow();
  const r = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: changeNew.changeId, decision: 'approve', opStatus: 'OK to go in' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.masterId, 'BKK-20');
  const row = findRow('BKK-20');
  assert.strictEqual(row, findRow('WH-02') + 1, 'inserted after last ID row');
  assert.strictEqual(master.shB.getLastRow(), lastBefore + 1);
  assert.strictEqual(bkkCell(row, 'Total payment to venue (THB)').f, `=S${row}*Q${row}`, 'formula initialised for new row');
  assert.strictEqual(bkkCell(row, 'Projects').v, 'Grape');
  assert.strictEqual(bkkCell(row, 'Status').v, 'OK to go in');
  assert.strictEqual(bkkCell(row, 'Task types').v, 'Folding');
  assert.strictEqual(bkkCell(row, 'Example tasks').v, 'Folding boxes');
  assert.strictEqual(bkkCell(row, 'Venue contact').raw, "'+66 81 111 2222");
  assert.strictEqual(bkkCell(row, 'Lead (our side)').v, 'Staff1');
  assert.strictEqual(bkkCell(row, 'Google Maps').v, 'https://maps.google.com/?q=13.70001,100.60001');
  assert.strictEqual(bkkCell(row, 'Notes').v, '');
  assert.strictEqual(bkkCell(findRow('WH-02'), 'Venue').v, 'โกดังตัวอย่าง 2', 'neighbour untouched');
  const again = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: changeNew.changeId, decision: 'approve' });
  assert.strictEqual(again.already, 'approved');
  assert.ok(!findRow('BKK-21'), 'no second row');
  const v = call({ action: 'listVenues', idToken: STAFF1 }).venues.find(x => x.uuid === newVenue.uuid);
  assert.strictEqual(v.master_id, 'BKK-20'); assert.strictEqual(v.approval_status, 'approved'); assert.strictEqual(v.uuid, newVenue.uuid, 'uuid permanent');
});

t('update with conflicting manual master edit; projects keep Rose and Guava', () => {
  ctx.syncJob();
  const cm = call({ action: 'listVenues', idToken: STAFF1 }).venues.find(x => x.master_id === 'BKK-02');
  const r = call({ action: 'submitVenue', idToken: STAFF1, submissionId: uuid(), venueUuid: cm.uuid, baseVersion: cm.version,
    venue: Object.assign({}, cm, { contact: 'K.Demo 080-000-0001 (new)', projects: ['grape'] }), tasks: [T1] });
  assert.ok(r.ok, JSON.stringify(r));
  const stale = call({ action: 'submitVenue', idToken: STAFF1, submissionId: uuid(), venueUuid: cm.uuid, baseVersion: cm.version, venue: cm, tasks: [] });
  assert.strictEqual(stale.code, 'conflict', 'stale version rejected');
  master.shB._set(findRow('BKK-02'), COL('Venue contact'), 'Approver1 typed this');
  const item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.master_id === 'BKK-02');
  assert.deepStrictEqual(item.conflicts.map(c => c.field), ['contact']);
  let d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve' });
  assert.strictEqual(d.code, 'conflict');
  assert.strictEqual(bkkCell(findRow('BKK-02'), 'Venue contact').v, 'Approver1 typed this', 'nothing written on conflict');
  d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve', overwrite: true });
  assert.ok(d.ok, JSON.stringify(d));
  const row = findRow('BKK-02');
  assert.strictEqual(bkkCell(row, 'Venue contact').v, 'K.Demo 080-000-0001 (new)');
  assert.strictEqual(bkkCell(row, 'Projects').v, 'Grape, Guava, Rose', 'Guava (not Staff1\'s project) and Rose kept');
  assert.strictEqual(bkkCell(row, 'Task types').v, 'Packing and bagging, Labelling, Folding');
  assert.strictEqual(bkkCell(row, 'Example tasks').v, 'Packing; demo labelling; Folding boxes');
  assert.strictEqual(bkkCell(row, 'Notes').v, 'Demo note');
  assert.strictEqual(bkkCell(row, 'Total payment to venue (THB)').f, `=S${row}*Q${row}`, 'formula untouched');
});

t('reject new venue hides it from the map, keeps audit', () => {
  const r = call({ action: 'submitVenue', idToken: STAFF1, submissionId: uuid(), venue: { name_th: 'ร้านทดสอบ', region: 'Samut Sakhon', projects: ['grape'] }, tasks: [] });
  const item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.uuid === r.venue.uuid);
  assert.strictEqual(call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'reject' }).code, 'invalid', 'reason required');
  assert.ok(call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'reject', reason: 'Test entry' }).ok);
  assert.ok(!call({ action: 'listVenues', idToken: STAFF1 }).venues.find(v => v.uuid === r.venue.uuid));
  assert.ok(call({ action: 'listVenues', idToken: APPROVER1, includeRejected: true }).venues.find(v => v.uuid === r.venue.uuid));
});

t('partial approval failure then retry: no duplicate master row', () => {
  const r = call({ action: 'submitVenue', idToken: STAFF1, submissionId: uuid(), venue: { name_th: 'ร้านรีทราย', region: 'Bangkok', projects: ['grape'] }, tasks: [] });
  const item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.uuid === r.venue.uuid);
  env.failNext.flush = 1;   // the flush right after writing the row throws
  const d1 = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve' });
  assert.strictEqual(d1.ok, false);
  assert.ok(findRow('BKK-21'), 'row was written before the failure');
  const failed = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.changeId === item.changeId);
  assert.strictEqual(failed.status, 'failed');
  const d2 = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve' });
  assert.ok(d2.ok, JSON.stringify(d2));
  assert.strictEqual(d2.masterId, 'BKK-21');
  assert.ok(!findRow('BKK-22'), 'retry reused the row');
});

t('region without master tab blocks approval clearly', () => {
  const r = call({ action: 'submitVenue', idToken: ADMIN1, submissionId: uuid(), venue: { name_th: 'ร้านเชียงใหม่', region: 'Chiang Mai', projects: ['guava'] }, tasks: [] });
  assert.ok(r.ok, JSON.stringify(r));
  const item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.uuid === r.venue.uuid);
  const d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve' });
  assert.strictEqual(d.code, 'config', 'no Other provinces tab yet');
  assert.strictEqual(ctx.addOtherProvincesTab(), 'created');
  const oth = master.book.getSheetByName('Other provinces');
  assert.strictEqual(oth._get(4, 1).v, 'Venue ID', 'header copied');
  assert.strictEqual(oth._get(5, 1).v, '', 'no SNO venue copied');
  const d2 = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve' });
  assert.ok(d2.ok, JSON.stringify(d2));
  assert.strictEqual(d2.masterId, 'OTH-01');
  assert.strictEqual(oth._get(5, COL('City')).v, 'Chiang Mai');
  assert.strictEqual(oth._get(5, COL('Total payment to venue (THB)')).f, '=S5*Q5', 'formula kept on first row');
  ctx.syncJob();
  assert.ok(call({ action: 'listVenues', idToken: ADMIN1 }).venues.find(v => v.master_id === 'OTH-01'), 'optional tab synced');
});

t('"All" on a venue tags every project in the master', () => {
  const r = call({ action: 'submitVenue', idToken: ADMIN1, submissionId: uuid(), venue: { name_th: 'ร้านทุกโปรเจกต์', region: 'Nonthaburi', projects: ['guava', 'grape', 'rose'] }, tasks: [] });
  assert.ok(r.ok, JSON.stringify(r));
  const item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.uuid === r.venue.uuid);
  const d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: item.changeId, decision: 'approve' });
  assert.strictEqual(d.masterId, 'BKK-22');
  assert.strictEqual(bkkCell(findRow('BKK-22'), 'Projects').v, 'Grape, Guava, Rose');
});

t('schema change stops sync and approvals; last good data kept', () => {
  master.shB._set(4, COL('Venue contact'), 'Contact person');
  ctx.syncJob();
  const h = call({ action: 'syncNow', idToken: ADMIN1 }).health;
  assert.ok(String(h.sync_error.value).includes('missing columns'));
  assert.strictEqual(call({ action: 'listVenues', idToken: STAFF1 }).venues.find(v => v.master_id === 'BKK-02').contact, 'K.Demo 080-000-0001 (new)');
  master.shB._set(4, COL('Venue contact'), 'Venue contact');
  ctx.syncJob();
  assert.strictEqual(call({ action: 'syncNow', idToken: ADMIN1 }).health.sync_error.value, '');
});

t('missing master row is flagged, not deleted', () => {
  const row = findRow('BKK-19');
  master.shB._set(row, 1, '');
  ctx.syncJob();
  const v = call({ action: 'listVenues', idToken: ADMIN1 }).venues.find(x => x.master_id === 'BKK-19');
  assert.ok(v && v.in_master === false);
  master.shB._set(row, 1, 'BKK-19');
});

t('disable revokes access immediately; expired token rejected', () => {
  assert.ok(callDecide(SUPER1, 'Ustaff1', 'disable').ok);
  assert.strictEqual(call({ action: 'listVenues', idToken: STAFF1 }).code, 'forbidden');
  env.tokens['tk-old'] = { sub: 'Ustaff1', name: 'Staff1', expIn: -10 };
  assert.strictEqual(call({ action: 'bootstrap', idToken: 'tk-old' }).code, 'auth');
});

t('0.2: phone-number duplicate is caught', () => {
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), venue: { name_th: 'ชื่อไม่ซ้ำเลย', region: 'Bangkok', projects: ['grape'], contact: 'คุณซ้ำ · Tel 080-000-0001' }, tasks: [] });
  assert.strictEqual(r.code, 'duplicate', JSON.stringify(r));
  assert.ok(r.candidates.some(c => c.why.includes('phone')));
});

t('0.2: storefront photo upload, attach, view; foreign ids refused', () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]).toString('base64');
  const sid = uuid();
  const up = call({ action: 'uploadPhoto', idToken: APPROVER1, submissionId: sid, data: 'data:image/jpeg;base64,' + jpg });
  assert.ok(up.ok && up.photoId, JSON.stringify(up));
  assert.strictEqual(call({ action: 'uploadPhoto', idToken: APPROVER1, submissionId: sid, data: jpg }).photoId, up.photoId, 'same id on retry');
  assert.strictEqual(call({ action: 'uploadPhoto', idToken: APPROVER1, submissionId: uuid(), data: Buffer.from('not a jpeg at all'.repeat(20)).toString('base64') }).code, 'invalid');
  const v = call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(x => x.master_id === 'BKK-02');
  const bad = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version, venue: v, tasks: [], photoId: 'someone-elses-file' });
  assert.strictEqual(bad.code, 'invalid');
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version, venue: v, tasks: [], photoId: up.photoId });
  assert.ok(r.ok && r.venue.has_photo && r.changed.includes('photo'), JSON.stringify(r));
  const ph = call({ action: 'getPhoto', idToken: APPROVER1, venueUuid: v.uuid });
  assert.strictEqual(ph.data, jpg);
});

t('0.2: follow-up date set and cleared', () => {
  const v = call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(x => x.master_id === 'BKK-03');
  assert.strictEqual(call({ action: 'setFollowUp', idToken: APPROVER1, venueUuid: v.uuid, date: '12/12/2026' }).code, 'invalid');
  let r = call({ action: 'setFollowUp', idToken: APPROVER1, venueUuid: v.uuid, date: '2026-12-12', note: 'โทรยืนยันวันถ่าย' });
  assert.strictEqual(r.venue.follow_up_at, '2026-12-12');
  assert.strictEqual(call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(x => x.uuid === v.uuid).follow_up_note, 'โทรยืนยันวันถ่าย');
  r = call({ action: 'setFollowUp', idToken: APPROVER1, venueUuid: v.uuid, date: '' });
  assert.strictEqual(r.venue.follow_up_at, '');
});

const STAFF2 = user('tk-staff2', 'Ustaff2', 'Staff2');
t('0.2: needs-info loop: reviewer asks, staff sees it, resubmits, reviewer sees it again; LINE pushes', () => {
  call({ action: 'requestAccess', idToken: STAFF2, nickname: 'Two' });
  assert.ok(callDecide(SUPER1, 'Ustaff2', 'approve').ok);
  env.props.LINE_MSG_TOKEN = 'test-token'; env.pushes = [];
  const sub = call({ action: 'submitVenue', idToken: STAFF2, submissionId: uuid(), confirmNotDuplicate: true,
    venue: { name_th: 'ร้านขอข้อมูล', region: 'Bangkok', projects: ['grape'], contact: 'คุณขอ · Tel 0899990000' }, tasks: [] });
  assert.ok(sub.ok, JSON.stringify(sub));
  assert.ok(env.pushes.some(p => p.to === 'Uapprover1' && /สถานที่ใหม่รออนุมัติ/.test(p.messages[0].text)), 'approver notified');
  let item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.changeId === sub.changeId);
  assert.strictEqual(call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: sub.changeId, decision: 'needs_info' }).code, 'invalid', 'note required');
  const d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: sub.changeId, decision: 'needs_info', reason: 'ขอรูปหน้าร้าน', expectVersion: item.version });
  assert.strictEqual(d.status, 'needs_info');
  assert.ok(env.pushes.some(p => p.to === 'Ustaff2' && /ขอข้อมูลเพิ่ม/.test(p.messages[0].text)), 'submitter notified');
  const mine = call({ action: 'mySubmissions', idToken: STAFF2 });
  assert.strictEqual(mine.needsInfo, 1);
  assert.strictEqual(mine.items[0].infoNote, 'ขอรูปหน้าร้าน');
  const v = call({ action: 'listVenues', idToken: STAFF2 }).venues.find(x => x.uuid === sub.venue.uuid);
  const re = call({ action: 'submitVenue', idToken: STAFF2, submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version, venue: Object.assign({}, v, { address: 'ซอย 1' }), tasks: [] });
  assert.ok(re.ok && re.changeId === sub.changeId, JSON.stringify(re));
  assert.ok(env.pushes.some(p => /แก้ไขตามที่ขอแล้ว/.test(p.messages[0].text)));
  item = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.changeId === sub.changeId);
  assert.strictEqual(item.status, 'pending');
  assert.strictEqual(item.infoNote, 'ขอรูปหน้าร้าน', 'reviewer still sees what was asked');
  assert.strictEqual(call({ action: 'mySubmissions', idToken: STAFF2 }).needsInfo, 0);
  delete env.props.LINE_MSG_TOKEN;
});

t('0.2.1: a new access request alerts staff approvers once', () => {
  env.props.LINE_MSG_TOKEN = 'test-token'; env.pushes = [];
  const NEWBIE = user('tk-new3', 'Unew3', 'Newbie LINE');
  call({ action: 'requestAccess', idToken: NEWBIE, nickname: 'Pim' });
  const hits = env.pushes.filter(p => /ขอสิทธิ์เข้าใช้งาน Vision Lab Field App: Pim/.test(p.messages[0].text));
  assert.ok(hits.length >= 1 && hits.every(p => p.to !== 'Unew3'), JSON.stringify(env.pushes));
  assert.ok(/view=review/.test(hits[0].messages[0].text));
  env.pushes = [];
  call({ action: 'requestAccess', idToken: NEWBIE, nickname: 'Pim2' });
  assert.strictEqual(env.pushes.length, 0, 'no repeat alert');
  delete env.props.LINE_MSG_TOKEN;
});

t('0.2.2: refresh button: any active user can sync, throttled to once a minute', () => {
  ctx.CacheService.getScriptCache().remove('sync_recent');
  const a = call({ action: 'syncNow', idToken: STAFF2 });
  assert.ok(a.ok && !a.skipped, JSON.stringify(a));
  const b2 = call({ action: 'syncNow', idToken: STAFF2 });
  assert.ok(b2.ok && b2.skipped, 'second sync within a minute is skipped');
});

t('0.2.3: bulk staff save; cannot remove own admin; last admin protected', () => {
  const A = user('tk-bulk-a', 'Ubulk_a', 'A'), Bq = user('tk-bulk-b', 'Ubulk_b', 'B');
  call({ action: 'requestAccess', idToken: A, nickname: 'A' }); call({ action: 'requestAccess', idToken: Bq, nickname: 'B' });
  const r = call({ action: 'decideUsers', idToken: ADMIN1, submissionId: uuid(), items: [
    { lineUserId: 'Ubulk_a', userAction: 'approve', roles: ['user_approver'] },
    { lineUserId: 'Ubulk_b', userAction: 'approve', roles: [] },
    { lineUserId: 'nobody', userAction: 'approve' }] });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.saved, 2);
  assert.strictEqual(r.results[0].user.roles, 'user_approver,staff');
  assert.strictEqual(r.results[2].code, 'not_found');
  const self = call({ action: 'decideUsers', idToken: ADMIN1, submissionId: uuid(), items: [{ lineUserId: 'Uadmin1', userAction: 'update', roles: ['user_approver'] }] });
  assert.strictEqual(self.results[0].ok, false);
  assert.ok(/own admin/.test(self.results[0].message));
});

t('0.2: new columns are added to an existing DB automatically', () => {
  const db = env.books[env.props.DB_ID], sh = db.getSheetByName('Venues');
  const cols = ctx.SCHEMA.DB.Venues, at = cols.indexOf('photo_id') + 1;
  for (let c = at; c <= cols.length; c++) sh._set(1, c, '');
  sh.maxCols = at - 1;   // like the live sheet: the grid ends at the old last column
  const r = call({ action: 'listVenues', idToken: APPROVER1 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(sh.maxCols >= cols.length, 'grid widened');
  assert.strictEqual(sh._get(1, at).v, 'photo_id');
});

const newWithHours = (name, hours) => {
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), confirmNotDuplicate: true,
    venue: { name_th: name, region: 'Bangkok', projects: ['grape'], contact: 'คุณชม · Tel 0815556666', hours },
    tasks: [{ project: 'grape', task_type: 'Folding', name: 'Hours folding', posture: 'standing', movement: 'stationary', spot: '' }] });
  assert.ok(r.ok, JSON.stringify(r));
  const it = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.name_th === name);
  const d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: it.changeId, decision: 'approve' });
  assert.ok(d.ok, JSON.stringify(d));
  return d.masterId;
};
t('0.3: opening hours go to Notes when the tab has no "Opening hours" column', () => {
  const id = newWithHours('ร้านเวลาเปิด 1', 'Mon–Fri 08:00–17:00');
  assert.ok(/Opening hours: Mon–Fri 08:00–17:00/.test(bkkCell(findRow(id), 'Notes').v), bkkCell(findRow(id), 'Notes').v);
  ctx.syncJob();
  assert.strictEqual(call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(v => v.master_id === id).hours, 'Mon–Fri 08:00–17:00', 'kept after sync');
});
t('0.3: opening hours written to and read from the "Opening hours" column', () => {
  const hc = HEAD.length + 1;
  master.shB._set(4, hc, 'Opening hours');
  const id = newWithHours('ร้านเวลาเปิด 2', 'Daily 24 hrs');
  assert.strictEqual(master.shB._get(findRow(id), hc).v, 'Daily 24 hrs');
  master.shB._set(findRow('BKK-03'), hc, 'Mon–Sat 09:00–18:00');
  ctx.syncJob();
  const v = call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(x => x.master_id === 'BKK-03');
  assert.strictEqual(v.hours, 'Mon–Sat 09:00–18:00', 'sync reads the column');
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version,
    venue: Object.assign({}, v, { hours: 'Mon–Fri 10:00–16:00', projects: ['grape'] }), tasks: [] });
  assert.ok(r.ok, JSON.stringify(r));
  const it = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.master_id === 'BKK-03');
  assert.ok(call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: it.changeId, decision: 'approve' }).ok);
  assert.strictEqual(master.shB._get(findRow('BKK-03'), hc).v, 'Mon–Fri 10:00–16:00');
});

t('0.4: max people go to Operators allowed (max) + <Project> operators, and come back on sync', () => {
  assert.strictEqual(ctx.CORE.capacity({ grape: '2', max: 3, guava: 1, bad: -1, x1: 5 }), '{"max":3,"grape":2,"guava":1}');
  assert.strictEqual(ctx.CORE.capacity({}), '');
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), confirmNotDuplicate: true,
    venue: { name_th: 'ร้านจำนวนคน', region: 'Bangkok', projects: ['grape'], contact: 'คุณคน · Tel 0819990000', hours: 'Daily 24 hrs', capacity: { max: 4, grape: 2 } }, tasks: [] });
  assert.ok(r.ok, JSON.stringify(r));
  const it = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.name_th === 'ร้านจำนวนคน');
  const d = call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: it.changeId, decision: 'approve' });
  assert.ok(d.ok, JSON.stringify(d));
  const row = findRow(d.masterId);
  assert.strictEqual(String(bkkCell(row, 'Operators allowed (max)').v), '4');
  assert.strictEqual(String(bkkCell(row, 'Grape operators').v), '2');
  assert.strictEqual(String(bkkCell(row, 'Guava operators').v || ''), '', 'other projects untouched');
  master.shB._set(row, HEAD.indexOf('Guava operators') + 1, '1');
  ctx.syncJob();
  const v = call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(x => x.master_id === d.masterId);
  assert.strictEqual(v.capacity, '{"max":4,"grape":2,"guava":1}', 'sync reads all capacity columns');
  const u = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), venueUuid: v.uuid, baseVersion: v.version,
    venue: Object.assign({}, v, { capacity: { max: 5, grape: 3, guava: 1 } }), tasks: [] });
  assert.ok(u.ok, JSON.stringify(u));
  const it2 = call({ action: 'listReview', idToken: APPROVER1 }).items.find(i => i.venue.master_id === d.masterId);
  assert.ok(it2.proposed.capacity, 'capacity in the proposed change');
  assert.ok(call({ action: 'decideChange', idToken: APPROVER1, submissionId: uuid(), changeId: it2.changeId, decision: 'approve' }).ok);
  assert.strictEqual(String(bkkCell(findRow(d.masterId), 'Operators allowed (max)').v), '5');
  assert.strictEqual(String(bkkCell(findRow(d.masterId), 'Grape operators').v), '3');
});
t('0.3: venue list comes from the quick cache; a save shows up at once', () => {
  call({ action: 'listVenues', idToken: APPROVER1 });
  const before = OPS.by.getValues || 0;
  const a = call({ action: 'listVenues', idToken: APPROVER1 });
  assert.ok(a.ok);
  assert.strictEqual((OPS.by.getValues || 0) - before, 0, 'second read hits no venue sheets');
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), confirmNotDuplicate: true,
    venue: { name_th: 'ร้านแคชใหม่', region: 'Bangkok', projects: ['grape'], contact: 'คุณแคช · Tel 0817778888', hours: 'Daily 24 hrs' }, tasks: [] });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(call({ action: 'listVenues', idToken: APPROVER1 }).venues.find(v => v.name_th === 'ร้านแคชใหม่'), 'new venue visible right after save');
});
t('0.3: speed log: server + phone timings flushed to ADMIN Timings with a summary', () => {
  call({ action: 'timing', idToken: APPROVER1, _t: [{ a: 'boot_map', ms: 2100, ok: true, v: '0.3.0' }, { a: 'x', ms: -5, ok: true }] });
  ctx.syncJob();
  const admin = env.books[env.props.ADMIN_ID], sh = admin.getSheetByName('Timings');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();
  assert.ok(rows.find(r => r[1] === 'phone' && r[2] === 'boot_map' && r[3] === 2100), 'phone timing logged');
  assert.ok(rows.find(r => r[1] === 'server' && r[2] === 'listVenues'), 'server timing logged');
  assert.ok(!rows.find(r => r[3] < 0), 'bad values dropped');
  assert.ok(!JSON.stringify(rows).includes('Uapprover1') && !JSON.stringify(rows).includes('tk-'), 'no user ids or tokens');
  assert.ok(/phone boot_map/.test(call({ action: 'bootstrap', idToken: ADMIN1 }).ok ? JSON.stringify(ctx.healthAll_().timing_summary) : ''), 'summary written');
});
t('0.9.4: Timings grid full → grows before writing; buffer kept if the write fails', () => {
  const sh = env.books[env.props.ADMIN_ID].getSheetByName('Timings'), mr = sh.getMaxRows;
  sh.getMaxRows = () => sh.getLastRow();   // grid exactly full, like the live tab at 7,091 rows
  call({ action: 'timing', idToken: APPROVER1, _t: [{ a: 'full_grid', ms: 1500, ok: true, v: '0.7.9' }] });
  const n0 = sh.inserted || 0; ctx.tmFlush_();
  assert.ok((sh.inserted || 0) > n0, 'rows added to the grid');
  assert.ok(sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().some(r => r[2] === 'full_grid'), 'written');
  const sr = sh.getRange; sh.getRange = () => { throw new Error('boom'); };
  call({ action: 'timing', idToken: APPROVER1, _t: [{ a: 'kept', ms: 1000, ok: true }] });
  assert.throws(() => ctx.tmFlush_());
  sh.getRange = sr; sh.getMaxRows = mr;
  assert.ok(JSON.parse(ctx.CacheService.getScriptCache().get('tm_buf')).some(r => r[2] === 'kept'), 'buffer kept for the next flush');
});

t('save is lean on sheet calls', () => {
  const before = OPS.n, by0 = Object.assign({}, OPS.by);
  const r = call({ action: 'submitVenue', idToken: APPROVER1, submissionId: uuid(), confirmNotDuplicate: true,
    venue: { name_th: 'ร้านวัดความเร็ว', region: 'Bangkok', projects: ['grape'], contact: 'คุณวัด · Tel 0812223333' },
    tasks: [{ project: 'grape', task_type: 'Folding', name: 'Speed folding', posture: 'standing', movement: 'stationary', spot: '' }], gps: { lat: 13.6, lng: 100.7, source: 'gps', accuracy: 9 } });
  assert.ok(r.ok, JSON.stringify(r));
  const used = OPS.n - before, by = {}; Object.keys(OPS.by).forEach(k => { const d = OPS.by[k] - (by0[k] || 0); if (d) by[k] = d; });
  console.log('   sheet calls for one new-venue save:', used, JSON.stringify(by));
  assert.ok(used <= (+process.env.MAX_SAVE_OPS || 20), 'too many sheet calls: ' + used);
});

t('no tokens stored anywhere', () => {
  const dump = JSON.stringify(Object.values(env.books).map(b => b.sheets.map(s => s.cells)));
  ['tk-admin1', 'tk-staff1', 'tk-staff2', 'tk-approver1', 'tk-super1', 'tk-new3', 'tk-bulk-a', 'tk-bulk-b', 'test-token'].forEach(tk => assert.ok(!dump.includes(tk), tk + ' leaked'));
  assert.strictEqual(env.errors.filter(e => /tk-/.test(e)).length, 0);
});

console.log(`\n${n} backend tests passed`);
