// Vision Lab bot (group posts, webhook forwarding) against mocked Google + LINE. Run: node tests/bot.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { makeEnv } = require('./gas-mock');
const env = makeEnv({});
const master = env.addBook('Leads master COPY'); master.sheets = []; master.insertSheet('Bangkok')._set(4, 1, 'Venue ID');
env.props.MASTER_ID = master.id; env.props.LINE_CHANNEL_ID = '2011743278';
const HEAD = ['ID', 'Project', 'Project ID', 'Team', 'Status', 'Camera code', 'Nickname', 'Other spellings', 'Full name (TH)', 'Full name (EN)', 'Email', 'Bank', 'Bank account',
  'Region', 'Role', 'Lead', 'Type', 'First training day', 'Official start', 'Last day'];
const emp = env.addBook('Employee sheet COPY'); emp.sheets = []; const hr = emp.insertSheet('All TH Employees');
HEAD.forEach((h, i) => hr._set(1, i + 1, h));
const P = (id, pid, nick, status, last, team) => [id, 'Project Grape', pid, team || 'ADECCO', status || 'Active', '', nick, '', nick, '', '', '', '', '', '', '', '', '', '12/17/2026', last || ''];
[P('VN-TH-091', 'GRA-TH-001', 'นัท'), P('VN-TH-092', 'GRA-TH-002', 'ปกป้อง'), P('VN-TH-093', 'GRA-TH-003', 'ก้อง'), P('VN-TH-094', 'GRA-TH-004', 'มาร์ค'),
 P('VN-TH-098', 'GRA-TH-008', 'X', 'Left', '12/17/2026'), P('VN-TH-020', 'SUP', 'แบงค์')].forEach((r, k) => r.forEach((v, i) => hr._set(2 + k, i + 1, v)));
env.props.EMP_ID = emp.id;

// Fixed clock: Fri 18 Dec 2026, Bangkok time set per test
let NOW = Date.parse('2026-12-18T21:05:00+07:00');
class FDate extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } static [Symbol.hasInstance](x) { return x instanceof Date; } }
const ctx = vm.createContext(Object.assign({}, env, { console: env.console, JSON, Math, Date: FDate, Object, Array, String, Number, RegExp, Error, parseInt, parseFloat, isFinite, encodeURIComponent, decodeURIComponent }));
ctx.Buffer = Buffer;
for (const f of ['Core.gs', 'Db.gs', 'Auth.gs', 'Main.gs', 'Venues.gs', 'Master.gs', 'Approvals.gs', 'Sync.gs', 'Maps.gs', 'Admin.gs', 'Setup.gs', 'Attend.gs', 'AttCalc.gs', 'Bot.gs', 'Verified.gs', 'Tasks.gs', 'EodEdit.gs'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8'), ctx, { filename: f });
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

// LINE + Mind's script, mocked
const STAFF_G = 'C' + 'a'.repeat(32), LEADS_G = 'C' + 'b'.repeat(32), OTHER_G = 'C' + 'c'.repeat(32), MIND = 'https://script.google.com/macros/s/MIND/exec';
const pushes = [], forwarded = [], names = { [STAFF_G]: 'Vision Nexus x Staff (Adecco) - สำหรับคุยงาน', [LEADS_G]: 'ร้านตามสั่ง Vision Nexus', [OTHER_G]: 'Guava DCC' };
let tokenCalls = 0, pushCode = 200;
env.fetchFn = (url, o) => {
  if (url === MIND) { forwarded.push(o.payload); return [302, '']; }
  if (url === 'https://api.line.me/oauth2/v3/token') { tokenCalls++; assert.strictEqual(o.payload.client_secret, 'sec'); return [200, JSON.stringify({ access_token: 'tok' + tokenCalls, expires_in: 900 })]; }
  const m = url.match(/\/v2\/bot\/group\/(C\w+)\/summary$/); if (m) return names[m[1]] ? [200, JSON.stringify({ groupId: m[1], groupName: names[m[1]] })] : [404, '{}'];
  if (url === 'https://api.line.me/v2/bot/message/push') { assert.ok(/^Bearer tok/.test(o.headers.Authorization)); pushes.push({ to: JSON.parse(o.payload).to, text: JSON.parse(o.payload).messages[0].text, key: o.headers['X-Line-Retry-Key'] }); return [pushCode, '{}']; }
  return null;
};
const hook = body => { const s = JSON.stringify(body); return JSON.parse(ctx.doPost({ postData: { contents: s, length: s.length } }).s); };
const ev = (type, gid) => ({ type, source: { type: 'group', groupId: gid, userId: 'Ux' }, timestamp: NOW });

t('setup', () => { ctx.setup(); ctx.setupAttendance('Grape TEST'); assert.ok(env.props.ATT_ID); });

t('webhook: our Grape groups stay here (saved, never forwarded); everything else goes to Mind unchanged', () => {
  env.props.VL_CHANNEL_ID = '2012211451'; env.props.VL_CHANNEL_SECRET = 'sec'; env.props.VL_FORWARD_URL = MIND;
  // Mind's own traffic only: forwarded byte-for-byte
  const guava = { destination: 'Uxxx', events: [ev('message', OTHER_G), { type: 'message', source: { type: 'user', userId: 'U1' } }] };
  assert.strictEqual(hook(guava).ok, true);
  assert.strictEqual(forwarded.length, 1); assert.strictEqual(forwarded[0], JSON.stringify(guava), 'raw body forwarded');
  assert.deepStrictEqual(Object.keys(ctx.VL.groups()), [], 'Guava group not saved');
  // bot joins our two groups: saved, not forwarded (Mind's bot would leave / greet)
  assert.strictEqual(hook({ destination: 'Uxxx', events: [ev('join', STAFF_G), ev('join', LEADS_G)] }).ok, true);
  assert.strictEqual(forwarded.length, 1, 'nothing forwarded');
  assert.deepStrictEqual(Object.keys(ctx.VL.groups()).sort(), [STAFF_G, LEADS_G].sort());
  assert.strictEqual(ctx.VL.groupFor('Staff (Adecco)'), STAFF_G); assert.strictEqual(ctx.VL.groupFor('ร้านตามสั่ง'), LEADS_G);
  // mixed body: only Mind's part is forwarded; "สรุป" typed in our staff group never reaches her
  hook({ destination: 'Uxxx', events: [Object.assign(ev('message', STAFF_G), { message: { type: 'text', text: 'สรุป' } }), ev('message', OTHER_G)] });
  assert.strictEqual(forwarded.length, 2); const f = JSON.parse(forwarded[1]);
  assert.strictEqual(f.events.length, 1); assert.strictEqual(f.events[0].source.groupId, OTHER_G); assert.strictEqual(f.destination, 'Uxxx');
  // a group LINE does not know: not ours → forwarded
  hook({ destination: 'Uxxx', events: [ev('join', 'C' + 'd'.repeat(32))] }); assert.strictEqual(forwarded.length, 3);
  // empty body (LINE "Verify"): forwarded
  hook({ destination: 'Uxxx', events: [] }); assert.strictEqual(forwarded.length, 4);
  // leave from our group: removed, not forwarded
  names['C' + 'e'.repeat(32)] = 'ร้านตามสั่ง copy';
  hook({ destination: 'U', events: [ev('join', 'C' + 'e'.repeat(32))] }); assert.ok(ctx.VL.groups()['C' + 'e'.repeat(32)]);
  hook({ destination: 'U', events: [ev('leave', 'C' + 'e'.repeat(32))] }); assert.ok(!ctx.VL.groups()['C' + 'e'.repeat(32)]); assert.strictEqual(forwarded.length, 4);
  // a normal app request is not mistaken for a webhook
  const r = JSON.parse(ctx.doPost({ postData: { contents: '{"action":"ping"}', length: 17 } }).s); assert.ok(r.ok === false && r.code !== undefined);
  // Mind's script down: still 200 to LINE
  const f0 = env.fetchFn; env.fetchFn = (u, o) => { if (u === MIND) throw new Error('down'); return f0(u, o); };
  assert.strictEqual(hook({ destination: 'U', events: [ev('message', OTHER_G)] }).ok, true); env.fetchFn = f0;
});

// data for 18 Dec (Fri). 17 Dec: นัท 6 h, ปกป้อง 4 h; X worked 17 Dec then left.
const T = (n) => new ctx.Tbl('ATT', n);
const ses = (id, emp, date, hm, extra) => T('Sessions').insert(Object.assign({ session_id: id, employee_id: emp, work_date: date, mode: 'official', venue_uuid: 'v1', venue_id: 'BKK-05', venue_name: 'สยามฟิลเตอร์',
  photo_time: date + 'T' + hm + ':00+07:00', venue_start: '08:30', flags: '', status: 'closed', distance_m: 20 }, extra || {}));
const eod = (sid, emp, date, hm, h) => T('EODs').insert({ eod_id: 'e-' + sid, session_id: sid, employee_id: emp, work_date: date, mode: 'official', submit_time: date + 'T' + hm + ':00+07:00', filmed_hours: h, flags: '' });

t('build: reminder, staff summary + full weekly leaderboard, leads list', () => {
  ctx.tblReset_(true); ctx.attSyncDcs_(true);
  ses('a1', 'VN-TH-091', '2026-12-17', '08:20'); eod('a1', 'VN-TH-091', '2026-12-17', '17:00', 6);
  ses('a2', 'VN-TH-092', '2026-12-17', '08:20'); eod('a2', 'VN-TH-092', '2026-12-17', '17:00', 4);
  ses('a3', 'VN-TH-098', '2026-12-17', '08:40'); eod('a3', 'VN-TH-098', '2026-12-17', '17:00', 2.5);
  ses('b1', 'VN-TH-091', '2026-12-18', '08:01'); eod('b1', 'VN-TH-091', '2026-12-18', '17:00', 4);
  ses('b2', 'VN-TH-092', '2026-12-18', '09:16', { flags: 'far', distance_m: 24800 }); eod('b2', 'VN-TH-092', '2026-12-18', '17:00', 4.5);
  ses('b3', 'VN-TH-093', '2026-12-18', '08:18', { status: 'open' });                               // no EOD
  ses('b4', 'VN-TH-020', '2026-12-18', '08:00', { kit: 'NONE' }); eod('b4', 'VN-TH-020', '2026-12-18', '17:00', 20);   // supervisor: team cams
  ses('p1', 'VN-TH-094', '2026-12-18', '08:00', { mode: 'practice' });                              // practice: ignored → มาร์ค absent
  ctx.tblReset_(true);
  const m = ctx.vlBuild_();
  if (process.env.DBG) console.log(JSON.stringify(m, null, 1));
  assert.strictEqual(m.date, '2026-12-18');
  assert.ok(m.remind.startsWith('⏰ แจ้งเตือนส่ง EOD ค่ะ') && !/ก้อง/.test(m.remind), 'reminder without names');
  const L = m.staff.split('\n');
  assert.strictEqual(L[0], '📊 สรุปยอดถ่าย ศ. 18 ธ.ค.');
  assert.strictEqual(L[1], 'วันนี้ทีม Grape ถ่ายได้ 28.5 ชม. จาก 4 คน', 'today incl. supervisor team cams');
  assert.strictEqual(L[2], '✅ เข้างาน 4/5 คน · ส่ง EOD 3/4 คน');
  assert.strictEqual(L[4], '🏆 อันดับยอดถ่ายสะสมประจำสัปดาห์ (14–18 ธ.ค.)');
  assert.deepStrictEqual(L.slice(5, 9), ['🥇 นัท 10.0 ชม. · วันนี้ 4.0 ชม.', '🥈 ปกป้อง 8.5 ชม. · วันนี้ 4.5 ชม.', '📈 ยอดสะสมสัปดาห์นี้ 41.0 ชม. จาก 4 คน', 'ขอบคุณทุกคนมากครับ 🙏'], 'full list; supervisor and left DC (X) not ranked, their hours in the total');
  assert.ok(!/ไกล|สาย|ก้อง/.test(m.staff), 'no problem names in the staff group');
  const ld = m.leads.split('\n');
  assert.strictEqual(ld[0], '🔔 Grape · ศ. 18 ธ.ค. · เรื่องที่ต้องตรวจ');
  assert.ok(ld.includes('❌ ไม่เข้างาน: มาร์ค'), ld.join('|'));
  assert.ok(ld.includes('📝 ยังไม่ส่ง EOD: ก้อง'));
  assert.ok(ld.includes('⏱ เข้างานสาย: ปกป้อง (46 นาที)'));
  assert.ok(ld.includes('📍 ห่างร้านเกิน 200 ม.: ปกป้อง (24.8 กม.)'));
  assert.ok(!/X/.test(m.leads), 'X (left 17 Dec) not absent');
  assert.ok(/^👉 ดูทั้งหมดในแอป: https:\/\/liff\.line\.me\//.test(ld[ld.length - 1]));
});

t('leads: private via Gripper Venues Alert (grape_lead role)', () => {
  env.props.LINE_MSG_TOKEN = 'gva-token';
  const U = new ctx.Tbl('ADMIN', 'Users');
  U.insert({ line_user_id: 'Ulead1', nickname: 'Benz', roles: 'admin,grape_lead,staff', status: 'active' });
  U.insert({ line_user_id: 'Ulead2', nickname: 'nene', roles: 'grape_lead,staff', status: 'active' });
  U.insert({ line_user_id: 'Ustaff9', nickname: 'นัท', roles: 'venue_approver,staff', status: 'active' });
  U.insert({ line_user_id: 'Uold', nickname: 'old', roles: 'grape_lead', status: 'disabled' });
});

t('tick: nothing before 20:00; 20:00 reminder once; 21:00 summary + leads once; retry key stable; stops at 23:00', () => {
  NOW = Date.parse('2026-12-18T19:59:00+07:00'); assert.strictEqual(ctx.vlTick_(), 0); assert.strictEqual(pushes.length, 0);
  NOW = Date.parse('2026-12-18T20:01:00+07:00'); assert.strictEqual(ctx.vlTick_(), 1);
  assert.strictEqual(pushes[0].to, STAFF_G); assert.ok(pushes[0].text.startsWith('⏰')); assert.ok(/^[0-9a-f-]{36}$/.test(pushes[0].key));
  assert.strictEqual(ctx.vlTick_(), 0, 'not twice');
  NOW = Date.parse('2026-12-18T21:00:30+07:00'); assert.strictEqual(ctx.vlTick_(), 2);
  assert.deepStrictEqual(pushes.slice(1).map(p => p.to), [STAFF_G], 'only the staff post goes to a group');
  const priv = env.pushes || [];
  assert.deepStrictEqual(priv.map(p => p.to).sort(), ['Ulead1', 'Ulead2'], 'leads list privately to active grape_leads only');
  assert.ok(priv[0].messages[0].text.startsWith('🔔 Grape · ศ. 18 ธ.ค.'));
  ctx.attRecomputeJob(); assert.strictEqual(pushes.length, 2, 'the 1-min job sends nothing more today');
  assert.strictEqual(tokenCalls, 1, 'token cached');
  // next day after 23:00: nothing
  NOW = Date.parse('2026-12-19T23:10:00+07:00'); assert.strictEqual(ctx.vlTick_(), 0);
  // a failed push is retried next minute with the same key
  NOW = Date.parse('2026-12-19T20:00:00+07:00'); ses('c1', 'VN-TH-091', '2026-12-19', '08:00', { status: 'open' }); ctx.tblReset_(true);
  pushCode = 500; assert.strictEqual(ctx.vlTick_(), 0); const k = pushes[pushes.length - 1].key;
  pushCode = 200; NOW += 60000; assert.strictEqual(ctx.vlTick_(), 1); assert.strictEqual(pushes[pushes.length - 1].key, k);
  // switched off in Settings
  env.props.VL_SENT = '{}'; const Tb = T('Settings'), r = Tb.find('key', 'vlEnabled');
  if (r) Tb.update(r, { value: 'false' }); else Tb.insert({ key: 'vlEnabled', value: 'false' }); ctx.attCfgFlush_();
  assert.strictEqual(ctx.vlTick_(), 0);
});

t('quiet day: nobody checked in, nothing open → no staff post, no leads post', () => {
  const Tb = T('Settings'); Tb.update(Tb.find('key', 'vlEnabled'), { value: 'true' }); ctx.attCfgFlush_();
  NOW = Date.parse('2026-12-20T21:00:00+07:00');   // Sunday
  T('Sessions').all().forEach(s => { if (s.status === 'open') T('Sessions').update(s, { status: 'closed' }); });
  const m = ctx.vlBuild_(); assert.strictEqual(m.staff, ''); assert.strictEqual(m.remind, '');
});

t('Sunday OT: post today; board = Mon–Sat just finished (Sunday hours in today\'s line only)', () => {
  ses('s1', 'VN-TH-091', '2026-12-20', '09:00'); eod('s1', 'VN-TH-091', '2026-12-20', '15:00', 5); ctx.tblReset_(true);
  const L = ctx.vlBuild_().staff.split('\n');
  assert.strictEqual(L[0], '📊 สรุปยอดถ่าย อา. 20 ธ.ค.');
  assert.strictEqual(L[1], 'วันนี้ทีม Grape ถ่ายได้ 5.0 ชม. จาก 1 คน');
  assert.strictEqual(L[4], '🏆 อันดับยอดถ่ายสะสมประจำสัปดาห์ (14–19 ธ.ค.)');
  assert.ok(L.includes('🥇 นัท 10.0 ชม. · วันนี้ 5.0 ชม.'), L.join('|'));
  assert.strictEqual(L[L.length - 1], 'วันนี้ทุกคนถ่ายได้ตามเป้าหมาย 5 ชม. ครบทุกคน ขอบคุณทุกคนมากครับ', 'all met target');
});

t('0.9.3 verified hours: 08:30 recap of the day before yesterday once the pull is ready; team total in group; phones get their own', () => {
  const pull = env.addBook('Grape platform pull'); pull.sheets = [];
  const ab = pull.insertSheet('About'); ab._set(1, 1, 'Grape platform pull'); ab._set(2, 1, 'Videos last pulled'); ab._set(2, 2, '2026-12-19 11:20');
  const vd = pull.insertSheet('Videos'); ['kit', 'film_date', 'viewpoint', 'uploaded_sec'].forEach((h, i) => vd._set(1, i + 1, h));
  [['GR11', 'head', 15120], ['GR11', 'left', 15200], ['GR11', 'right', 15300], ['GR12', 'head', 16200], ['GR12', 'left', 18000], ['GR12', 'right', 18000], ['GR11', 'head', 999, '2026-12-17']]
    .forEach((r, k) => [r[0], r[3] || '2026-12-18', r[1], r[2]].forEach((v, i) => vd._set(2 + k, i + 1, v)));
  T('Settings').insert({ key: 'pullId', value: JSON.stringify(pull.id), notes: '' }); ctx.attCfgFlush_();
  const C = T('Camera hours');
  [['VN-TH-091', 'GR11', 5, 'นัท'], ['VN-TH-092', 'GR12', 4, 'ปกป้อง'], ['VN-TH-093', 'GR13', 3, 'ก้อง']].forEach(([emp, kit, h, nm]) =>
    C.insert({ eod_id: 'vf-' + kit, session_id: 'x', work_date: '2026-12-18', mode: 'official', org: 'BKK', employee_id: emp, reporter: nm, kit, filmed_hours: h }));
  ctx.tblReset_(true);
  const n0 = pushes.length;
  NOW = Date.parse('2026-12-20T08:20:00+07:00'); assert.strictEqual(ctx.vfTick_(), 0, 'before 08:30');
  NOW = Date.parse('2026-12-20T08:31:00+07:00'); assert.strictEqual(ctx.vfTick_(), 0, 'pull of 19 Dec 11:20 is too early for 18 Dec footage');
  assert.strictEqual(pushes.length, n0);
  ab._set(2, 2, '2026-12-19 21:40'); ctx.CacheService.getScriptCache().remove('vf_wait'); ctx.tblReset_(true);
  NOW = Date.parse('2026-12-20T08:41:00+07:00'); assert.ok(ctx.vfTick_() >= 1);
  const g = pushes.slice(n0).find(p => p.to === STAFF_G);
  assert.ok(g && /ศ\. 18 ธ\.ค\./.test(g.text) && g.text.includes('รวมทีม 8.7 / EOD 12.0 ชม. (73%) · รออัปโหลด 1 กล้อง') && !g.text.includes('ทดลอง') && !g.text.includes('นัท'), g && g.text);
  NOW = Date.parse('2026-12-20T09:00:00+07:00'); assert.strictEqual(ctx.vfTick_(), 0, 'once a day');
  const L = ctx.VF.leadsText(ctx.VF.day('2026-12-18', C.all(), ctx.vfPull_(ctx.attCfg_()).secs, { 'VN-TH-091': 'นัท', 'VN-TH-092': 'ปกป้อง', 'VN-TH-093': 'ก้อง' }, {}));
  assert.ok(L.includes('• นัท GR11: 4.2 / EOD 5.0 (84%)') && L.includes('• ปกป้อง GR12: 4.5 / EOD 4.0 (113%)') && L.includes('• ก้อง GR13: ⏳ รออัปโหลด'), L);
  // phones: own latest ready day
  ctx.vfRefresh_(true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.vfMine_('VN-TH-091'))), [['2026-12-18', 4.2, 5]]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.vfMine_('VN-TH-093'))), [], 'no upload yet → nothing shown');
});
t('vlForgetOtherGroups keeps only the staff / leads groups', () => {
  env.props.VL_GROUPS = JSON.stringify({ [STAFF_G]: { name: names[STAFF_G] }, [LEADS_G]: { name: names[LEADS_G] }, [OTHER_G]: { name: 'Chua Grp x VL (G)' } });
  const gone = JSON.parse(JSON.stringify(ctx.vlForgetOtherGroups()));
  assert.deepStrictEqual(gone, ['Chua Grp x VL (G)']);
  assert.deepStrictEqual(Object.keys(JSON.parse(env.props.VL_GROUPS)).sort(), [STAFF_G, LEADS_G].sort());
});
console.log('\n' + n + ' bot tests passed');
