// Grape flat transport (pure logic). Run: node tests/transport.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { makeEnv } = require('./gas-mock');
const env = makeEnv({});
const ctx = vm.createContext(Object.assign({}, env, { console: env.console, JSON, Math, Date, Object, Array, String, Number, RegExp, Error, parseInt, parseFloat, isFinite, encodeURIComponent, decodeURIComponent }));
for (const f of ['Core.gs', 'Db.gs', 'Auth.gs', 'Main.gs', 'Venues.gs', 'Master.gs', 'Approvals.gs', 'Sync.gs', 'Maps.gs', 'Admin.gs', 'Setup.gs', 'Attend.gs', 'AttCalc.gs', 'Bot.gs', 'Transport.gs', 'Verified.gs', 'Tasks.gs', 'EodEdit.gs'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8'), ctx, { filename: f });
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const T = ctx.TRANSPORT, J = x => JSON.parse(JSON.stringify(x));
const cfg = Object.assign(J(ctx.ATT_DEFAULTS), { gpsRadiusM: 200, transportGraceDays: 1,
  transportPeople: [{ employee_id: 'VN-TH-020', email: 'bank@x.io', km: 140, toll: 90, from: '2026-12-23' }] });
const rates = { old: 7.25, newFrom: '2027-01-01', 'new': 5.5 };
const iso = (d, hm) => d + 'T' + hm + ':00.000+07:00';
let sid = 0;
const day = (d, opt) => { opt = opt || {}; const id = 's' + (++sid);
  return { s: { session_id: id, employee_id: 'VN-TH-020', work_date: d, mode: 'official', status: 'closed', photo_time: iso(d, '09:00'), venue_name: 'ร่วมแสงศิลป์ 1', flags: opt.flags || '', distance_m: opt.dist == null ? 40 : opt.dist, entered_by: opt.manual ? 'Benz' : '' },
    e: opt.noEod ? null : { eod_id: 'e' + id, session_id: id, mode: 'official', submit_time: opt.sent || iso(d, '18:00'), server_time: opt.sent || iso(d, '18:00'), flags: '', distance_m: 30 } }; };
const build = (list, extra) => T.build(Object.assign({ cfg, sessions: list.map(x => x.s), eods: list.filter(x => x.e).map(x => x.e), prev: {}, rates, claims: {}, carClaims: {}, now: '2026-12-30T00:00:00+07:00' }, extra || {}));

t('pay run is the next Monday; rate switches on 1 Jan 2027', () => {
  assert.strictEqual(T.payRun('2026-12-23'), '2026-12-28');   // Wed → Mon
  assert.strictEqual(T.payRun('2026-12-28'), '2027-01-04');   // Mon → next Mon
  assert.strictEqual(T.payRun('2026-12-27'), '2026-12-28');   // Sun → next day
  assert.strictEqual(T.rate(rates, '2026-12-31'), 7.25); assert.strictEqual(T.rate(rates, '2027-01-01'), 5.5); assert.strictEqual(T.rate(null, '2027-01-01'), null);
});
t('one row per day with EOD; km + toll; Auto when clean; before "from" or no EOD → nothing', () => {
  const rows = build([day('2026-12-22'), day('2026-12-23'), day('2026-12-23'), day('2026-12-24', { noEod: true })]);
  assert.strictEqual(rows.length, 1);
  const r = rows[0];
  assert.strictEqual(r['Key'], 'GR|VN-TH-020|2026-12-23'); assert.strictEqual(r['Km'], 140); assert.strictEqual(r['Toll (THB)'], 90);
  assert.strictEqual(r['Expected (THB)'], 1105); assert.strictEqual(r['Status'], 'Auto'); assert.strictEqual(r['Pay run (Mon)'], '2026-12-28');
});
t('needs approval: Sunday, late EOD, far / no-GPS check-in, manual; far EOD is info only', () => {
  const st = (o, d) => build([day(d || '2026-12-23', o)])[0];
  assert.strictEqual(st({}, '2026-12-27')['Status'], 'Needs approval');
  assert.strictEqual(st({ sent: iso('2026-12-25', '09:00') })['Status'], 'Needs approval');
  assert.strictEqual(st({ sent: iso('2026-12-24', '23:00') })['Status'], 'Auto', 'grace 1 day');
  assert.strictEqual(st({ dist: 900 })['Status'], 'Needs approval');
  assert.strictEqual(st({ dist: '' })['Status'], 'Needs approval');
  assert.strictEqual(st({ manual: true })['Status'], 'Needs approval');
});
t('rows are never deleted; imported rows are frozen and flag changed evidence', () => {
  const a = day('2026-12-23'), rows = build([a]), key = rows[0]['Key'], prev = { [key]: rows[0] };
  const gone = build([Object.assign({}, a, { e: null })], { prev });
  assert.strictEqual(gone[0]['Status'], 'No EOD'); assert.strictEqual(gone[0]['Km'], 0);
  const claims = { [key]: { claim: 'RB-1', stage: 'Approved', batch: 'B1' } };
  const frozen = build([day('2026-12-23')], { prev, claims });
  assert.strictEqual(frozen[0]['Claim ID'], 'RB-1'); assert.strictEqual(frozen[0]['Km'], 140);
  assert.ok(/EVIDENCE CHANGED AFTER IMPORT/.test(frozen[0]['Flags']));
});
t('weekly check: expected vs imported vs not imported', () => {
  const rows = build([day('2026-12-23'), day('2026-12-24')]);
  rows[0]['Claim ID'] = 'RB-1';
  const c = T.check(rows, [{ payRun: '2026-12-28', amount: 1105, stage: 'Approved' }], 'now');
  assert.deepStrictEqual(J(c[0].slice(0, 10)), ['2026-12-28', 2, 280, 180, 2210, 1105, 0, 1105, 0, 'OK']);
});
console.log('\n' + n + ' transport tests passed');
