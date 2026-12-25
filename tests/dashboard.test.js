// Dashboard data + Slack text (pure parts of dashboard/Code.gs).
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const ctx = { console, JSON, Math, Date, Object, String, Number, Array, module: { exports: {} },
  Utilities: { formatDate: (d, tz, f) => { const x = new Date(d.getTime() + 7 * 3600e3); if (f === 'yyyy-MM-dd') return x.toISOString().slice(0, 10); if (f === 'HH:mm') return x.toISOString().slice(11, 16); if (f === 'H') return String(+x.toISOString().slice(11, 13)); return x.toUTCString().slice(0, 3) + ' ' + x.getUTCDate() + ' ' + x.toUTCString().slice(8, 11); } } };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(__dirname + '/../dashboard/Code.gs', 'utf8'), ctx);
const { buildData_, summaryText_ } = ctx.module.exports;
const T = {
  Settings: [],
  'Work schedule': [{ venue_uuid: 'u15', work_start: '9:00', work_end: '21:00', ot_end: '' }],
  DCs: [{ employee_id: 'VN-TH-091', project_id: 'GRA-TH-001', nickname: 'นัท', kit: 'GR11' }, { employee_id: 'VN-TH-092', project_id: 'GRA-TH-002', nickname: 'ปกป้อง', kit: 'GR12' },
    { employee_id: 'VN-TH-020', project_id: 'SUP', nickname: 'Bank', kit: 'NONE' }, { employee_id: 'TEST-001', project_id: 'TEST', nickname: 'TEST', kit: 'GR20' }],
  Sessions: [{ session_id: 's1', employee_id: 'VN-TH-091', kit: 'GR11', venue_name: 'NSP', venue_id: 'BKK-15', work_date: '2026-12-17', status: 'closed', mode: 'official' },
    { session_id: 's2', employee_id: 'VN-TH-020', kit: 'NONE', venue_name: 'โรงงาน', venue_id: 'SKN-01', work_date: '2026-12-17', status: 'closed', mode: 'official' },
    { session_id: 's3', employee_id: 'VN-TH-092', kit: 'GR12', venue_name: 'NSP', venue_id: 'BKK-15', venue_uuid: 'u15', work_date: '2026-12-17', status: 'open', mode: 'official', photo_time: '2026-12-17T09:40:10.000+07:00', photo_id: 'PH1', venue_start: '9:00' },
    { session_id: 's6', employee_id: 'VN-TH-092', kit: 'GR12', venue_name: 'NSP', venue_uuid: 'u15', work_date: '2026-12-17', status: 'open', mode: 'official', seq: 2, photo_time: '2026-12-17T14:27:00.000+07:00' },
    { session_id: 's4', employee_id: 'TEST-001', kit: 'GR20', venue_name: 'x', work_date: '2026-12-17', status: 'closed', mode: 'official' },
    { session_id: 's5', employee_id: 'VN-TH-091', kit: 'GR11', venue_name: 'TDP', work_date: '2026-12-16', status: 'closed', mode: 'practice' }],
  EODs: [{ eod_id: 'e1', session_id: 's1', employee_id: 'VN-TH-091', work_date: '2026-12-17', mode: 'official', filmed_hours: 6.5, sd_cards: 2, kit_condition: 'ok', tasks_json: '["แพ็คของ"]' },
    { eod_id: 'e2', session_id: 's2', employee_id: 'VN-TH-020', work_date: '2026-12-17', mode: 'official', filmed_hours: 13.5, sd_cards: 3, kit_condition: 'damaged', tasks_json: '[]' },
    { eod_id: 'e4', session_id: 's4', employee_id: 'TEST-001', work_date: '2026-12-17', mode: 'official', filmed_hours: 3, tasks_json: '[]' },
    { eod_id: 'e5', session_id: 's5', employee_id: 'VN-TH-091', work_date: '2026-12-16', mode: 'practice', filmed_hours: 2, tasks_json: '[]' }],
  'Camera hours': [{ eod_id: 'e2', kit: 'GR01', filmed_hours: 7.5, sd_cards: 2, org: 'Samut Sakhon', kit_condition: 'ok' }, { eod_id: 'e2', kit: 'GR02', filmed_hours: 6, sd_cards: 1, org: 'Samut Sakhon', kit_condition: 'damaged' }]
};
const D = JSON.parse(JSON.stringify(buildData_(T, '2026-12-17')));
assert.strictEqual(D.rows.length, 4, 'DC row (no Camera hours yet) + 2 team cameras + practice; TEST skipped');
const off = D.rows.filter(r => r.mode !== 'practice');
assert.deepStrictEqual(off.map(r => [r.org, r.kit, r.h]).sort(), [['BKK', 'GR11', 6.5], ['Samut Sakhon', 'GR01', 7.5], ['Samut Sakhon', 'GR02', 6]].sort());
assert.ok(off.filter(r => r.org === 'Samut Sakhon').every(r => r.sup) && off.filter(r => r.org === 'BKK').every(r => !r.sup), 'sup flag');
assert.deepStrictEqual(D.orgs.map(o => [o.name, o.kits.length]), [['BKK', 2], ['Samut Sakhon', 10]]);
const s3 = D.sess.find(x => x.who === 'ปกป้อง');
assert.deepStrictEqual([s3.tin, s3.ws, s3.we, s3.late, s3.photo], ['09:40', '09:00', '21:00', 40, 'PH1'], 'check-in time, shift, late');
assert.strictEqual(D.sess.find(x => x.who === 'Bank').late, 0, 'no schedule → never late');
assert.strictEqual(D.sess.filter(x => x.who === 'ปกป้อง')[1].late, 0, 'second venue of the day is not late');
assert.deepStrictEqual(D.openToday, ['ปกป้อง'], 'checked in without EOD');
const txt = summaryText_(buildData_(T, '2026-12-17'), '2026-12-17', 'https://x');
assert.ok(/20\.0 h filmed from 3 cameras/.test(txt), txt);
assert.ok(/\*BKK\*: 6\.5 h · 1 of 2 cameras · reported by นัท/.test(txt), txt);
assert.ok(/\*Samut Sakhon\*: 13\.5 h · 2 of 10 cameras · reported by Bank/.test(txt), txt);
assert.ok(/Damaged: GR02/.test(txt) && /no EOD yet: ปกป้อง/.test(txt) && /<https:\/\/x\|Open the dashboard>/.test(txt) && /_Data as of \d\d:\d\d \(Bangkok\) · self-reported in EOD, not QC-checked/.test(txt), txt);
assert.ok(!/practice/i.test(txt));
assert.ok(/💤 Idle: BKK GR12 \(ปกป้อง\) · Samut Sakhon GR03, GR04, GR05, GR06, GR07, GR08, GR09, GR10/.test(txt), txt);
assert.ok(/🚫 Not assigned: GR13, GR14, GR15, GR16, GR17, GR18, GR19, GR20/.test(txt), txt);
// sample data for the page render test
const sample = JSON.parse(JSON.stringify(buildData_(T, '2026-12-17')));
for (let i = 1; i <= 12; i++) { const d = '2026-12-' + String(5 + i).padStart(2, '0');
  ['GR11', 'GR12', 'GR13', 'GR14', 'GR15'].forEach((k, j) => sample.rows.push({ d, mode: 'official', org: 'BKK', kit: k, h: 3 + ((i * 7 + j * 3) % 50) / 10, sd: 2, who: ['นัท', 'ปกป้อง', 'ก้อง', 'มาร์ค', 'ฝน'][j], emp: 'e' + j, venue: ['NSP', 'Choice Mart', 'Winnergem Group'][j % 3], vid: ['BKK-15', 'BKK-02', 'BKK-07'][j % 3], tasks: [['แพ็คของ', 'ประกอบชิ้นงาน', 'ล้างจาน'][(i + j) % 3]], bad: false }));
  ['GR01', 'GR02', 'GR03', 'GR04', 'GR05', 'GR06'].forEach((k, j) => i > 6 && sample.rows.push({ d, mode: 'official', org: 'Samut Sakhon', kit: k, h: 6 + ((i + j) % 4) / 2, sd: 1, who: 'Bank', emp: 'b', sup: true, venue: 'โรงงานสมุทรสาคร', vid: 'SKN-01', tasks: ['แพ็คอาหารทะเล'], bad: false })); }
sample.holder = { GR11: 'นัท', GR12: 'ปกป้อง', GR13: 'ก้อง', GR14: 'มาร์ค', GR15: 'ฝน', GR17: 'เต้ย', GR18: 'X', GR19: 'แพท', GR20: 'เบสท์' };
['GR01','GR02','GR03','GR04','GR05','GR06','GR07','GR08','GR09','GR10'].forEach(k => sample.holder[k] = 'Samut Sakhon team');
sample.unassigned = ['GR16']; sample.orgs[0].kits = ['GR11','GR12','GR13','GR14','GR15','GR17','GR18','GR19','GR20'];
sample.sess = [];
sample.rows.filter(r => r.org === 'BKK').forEach(r => sample.sess.push({ d: r.d, mode: 'official', emp: r.emp, who: r.who, org: 'BKK', kit: r.kit, own: r.kit, venue: r.venue, vid: r.vid, status: 'closed', flags: [], dist: 20, eod: { flags: [], h: r.h, bad: false, note: '', lead: false } }));
sample.sess.push({ d: '2026-12-16', mode: 'official', emp: 'e9', who: 'มาร์ค', org: 'BKK', kit: 'GR14', own: 'GR14', venue: 'NSP', vid: 'BKK-15', status: 'open', flags: [], dist: 10, eod: null });
sample.sess.push({ d: '2026-12-17', mode: 'official', emp: 'e8', who: 'X', org: 'BKK', kit: 'GR18', own: 'GR18', venue: 'Choice Mart', vid: 'BKK-02', status: 'open', flags: ['far'], dist: 24778, tin: '09:43', ws: '09:00', we: '17:00', ot: '', late: 43, photo: 'abc', eod: null });
sample.sess.push({ d: '2026-12-17', mode: 'official', emp: 'e7', who: 'แพท', org: 'BKK', kit: 'GR12', own: 'GR19', venue: 'Winnergem Group', vid: 'BKK-07', status: 'closed', flags: [], dist: 30, tin: '08:44', ws: '09:00', we: '17:30', ot: '20:00', late: 0, photo: 'p2', eod: { flags: ['filmed_over_span'], h: 9, bad: true, note: 'เลนส์มีรอย', lead: false } });
sample.sess.push({ d: '2026-12-17', mode: 'official', emp: 'b', who: 'Bank', org: 'Samut Sakhon', kit: 'NONE', own: 'NONE', venue: 'โรงงานสมุทรสาคร', vid: 'SKN-01', status: 'closed', flags: [], dist: null, eod: { flags: [], h: 40, bad: false, note: '', lead: false } });

// ---- platform comparison ----
{
  const P = JSON.parse(JSON.stringify(T)); P.Sessions[0].photo_time = '2026-12-17T09:00:00.000+07:00';
  P.EODs[0].submit_time = '2026-12-17T17:00:00.000+07:00';
  P['Camera hours'].push({ eod_id: 'e1', session_id: 's1', work_date: '2026-12-17', mode: 'official', org: 'BKK', employee_id: 'VN-TH-091', kit: 'GR11', filmed_hours: 4 });
  P.Scenes = [
    { kit: 'GR11', film_date: '2026-12-17', start_time: '09:39:09', head_sec: 1427, left_sec: 1413, right_sec: 1396, shortest_sec: '' },
    { kit: 'GR11', film_date: '2026-12-17', start_time: '18:30:00', head_sec: 1800, left_sec: 1800, right_sec: 0, shortest_sec: '' },
    { kit: 'GR01', film_date: '2026-12-16', start_time: '14:03:46', head_sec: 1321, left_sec: 1320, right_sec: 1308, shortest_sec: 1308 }];
  const H = (id, type, from, to, coded, sentAt, status) => ({ Status: status || 'Confirmed', 'Data (do not edit)': JSON.stringify({ id, type, from, to, coded, sentAt }) });
  P.Handovers = [H('a', 'sd', 'นัท', 'Nat', ['GR-071', 'GR-073', 'GR-075'], '2026-12-17T10:13:38Z'),
    H('b', 'sdback', 'Nat', 'นัท', ['GR-071', 'GR-073', 'GR-075'], '2026-12-18T13:23:02Z'),
    H('c', 'sd', 'Bank Tee', 'Nat', ['GR-001', 'GR-002'], '2026-12-18T00:17:00Z')];   // 07:17 next morning = 17 Dec cards, not returned
  P.About = [{ k: 'Last pulled', v: '2026-12-19 11:35' }];
  P.TaskVideos = [{ kit: 'GR11', film_date: '2026-12-17', task: 'pack_spoons', first_start: '09:39:09', head_sec: 3600, left_sec: 3500, right_sec: 3700 },
    { kit: 'GR11', film_date: '2026-12-17', task: 'box_pack', first_start: '14:10:00', head_sec: 1800, left_sec: 1800, right_sec: 1800 }];
  P.Videos = [{ kit: 'GR11', film_date: '2026-12-17', viewpoint: 'head', uploaded_sec: 7200 }, { kit: 'GR11', film_date: '2026-12-17', viewpoint: 'left', uploaded_sec: 7000 }, { kit: 'GR11', film_date: '2026-12-17', viewpoint: 'right', uploaded_sec: 7300 },
    { kit: 'GR12', film_date: '2026-12-17', viewpoint: 'left', uploaded_sec: 3600 }, { kit: 'GR12', film_date: '2026-12-17', viewpoint: 'right', uploaded_sec: 3600 }];
  P['Camera hours'].forEach(c => { if (c.eod_id === 'e2') Object.assign(c, { work_date: '2026-12-17', mode: 'official', employee_id: 'VN-TH-020' }); });
  const L = JSON.parse(JSON.stringify(buildData_(P, '2026-12-19'))).plat.list;
  const g11 = L.find(o => o.kit === 'GR11' && o.d === '2026-12-17');
  assert.strictEqual(g11.rep, 4, 'reported = Camera hours rows only (no EOD fallback)');
  assert.strictEqual(g11.ph, Math.round((1396 + 0) / 36) / 100, 'shortest camera per scene (a missing camera counts 0)');
  assert.deepStrictEqual([g11.scenes, g11.out, g11.miss, g11.sd], [2, 1, [], 'done'], 'scene count, outside-window clip, missing camera comes from uploaded videos, cards returned');
  assert.ok(!L.some(o => o.d < '2026-12-17'), '16 Dec excluded');
  const P3 = JSON.parse(JSON.stringify(P));
  P3.Sessions.push({ session_id: 's7', employee_id: 'VN-TH-091', kit: 'GR11', venue_name: 'Choice Mart', venue_id: 'BKK-02', work_date: '2026-12-17', status: 'closed', mode: 'official', seq: 2, photo_time: '2026-12-17T13:00:00.000+07:00' });
  const TK = JSON.parse(JSON.stringify(buildData_(P3, '2026-12-19'))).plat.tasks;
  assert.deepStrictEqual(TK.map(o => [o.task, o.h, o.vid]), [['pack_spoons', 0.99, 'BKK-15'], ['box_pack', 0.48, 'BKK-02']], 'kit-day shortest camera split by task share; location = last check-in before the first clip');
  // rooms: one supervisor check-in, each camera's own location from Camera hours
  const P6 = JSON.parse(JSON.stringify(P)); P6['Camera hours'].forEach(c => { if (c.eod_id === 'e2') Object.assign(c, { session_id: 's2' }, c.kit === 'GR02' ? { venue_id: 'WH-02', venue_name: 'ห้อง 2' } : {}); });
  ['GR01', 'GR02'].forEach(k => P6.TaskVideos.push({ kit: k, film_date: '2026-12-17', task: 'same_task', first_start: '09:00:00', head_sec: 3600, left_sec: 3600, right_sec: 3600 }));
  const D6 = JSON.parse(JSON.stringify(buildData_(P6, '2026-12-19')));
  assert.deepStrictEqual(D6.plat.tasks.filter(o => o.task === 'same_task').map(o => [o.kit, o.vid]), [['GR01', 'SKN-01'], ['GR02', 'WH-02']], 'uploaded hours follow the camera room');
  assert.deepStrictEqual(D6.rows.filter(r => r.emp === 'VN-TH-020').map(r => [r.kit, r.vid, r.venue]), [['GR01', 'SKN-01', 'โรงงาน'], ['GR02', 'WH-02', 'ห้อง 2']], 'reported hours too');
  const P5 = JSON.parse(JSON.stringify(P3)); P5.Scenes.forEach((r, i) => r.review_status = i === 0 ? 'reviewed' : 'unreviewed');
  const RV = JSON.parse(JSON.stringify(buildData_(P5, '2026-12-19'))).plat.rev;
  assert.strictEqual(RV.done, 1, 'reviewed scenes counted'); assert.ok(RV.all >= RV.done, 'total scenes counted');
  const P4 = JSON.parse(JSON.stringify(P3));
  P4.Pipeline = [{ task: 'pack_spoons', upload_date: '2026-12-17', raw_sec: 10800, matched_sec: 7200, matching_sec: 0, match_failed_sec: 3600, ready_sec: 1800 },
    { task: 'pack_spoons', upload_date: '2026-12-18', raw_sec: 0, matched_sec: 0, matching_sec: 0, match_failed_sec: 0, ready_sec: 900 },
    { task: 'box_pack', upload_date: '2026-12-18', raw_sec: 0, matched_sec: 0, matching_sec: 0, match_failed_sec: 0, ready_sec: 0 }];
  const PP = JSON.parse(JSON.stringify(buildData_(P4, '2026-12-19'))).plat.pipe;
  assert.strictEqual(PP.length, 2, 'a day with ready hours but no uploads is kept; an all-zero row is dropped');
  const r0 = PP.find(o => o.d === '2026-12-18');
  assert.deepStrictEqual([r0.raw, r0.ok, r0.fail, r0.ing, r0.ready], [0, 0, 0, 0, 0.25], 'raw 0 + ready > 0 row adds only ready hours');
  assert.strictEqual(PP.reduce((a, o) => a + o.ready, 0), 0.75, 'ready total includes the no-upload day');
  assert.deepStrictEqual([PP.reduce((a, o) => a + o.raw, 0), PP.reduce((a, o) => a + o.ok, 0), PP.reduce((a, o) => a + o.fail, 0)], [3, 2, 1], 'raw, matched and failed totals unchanged');
  assert.strictEqual(g11.up, Math.round(7000 / 36) / 100, 'uploaded = shortest of the 3 cameras');
  assert.strictEqual(g11.wait, Math.round((g11.up - g11.ph) * 100) / 100, 'waiting = uploaded minus in scenes');
  assert.deepStrictEqual(g11.miss, [], 'all 3 cameras uploaded');
  const g12 = L.find(o => o.kit === 'GR12' && o.d === '2026-12-17');
  assert.ok(g12.up === 0 && g12.miss.includes('head'), 'no head camera upload = 0 uploaded and head listed as missing');
  const g01 = L.find(o => o.kit === 'GR01' && o.d === '2026-12-17');
  assert.ok(g01 && g01.sd === 'wait' && g01.sup, 'supervisor batch sent next morning counts for the day before, still waiting');
}

// ---- items closed in the LIFF ----
{
  const P = JSON.parse(JSON.stringify(T));
  const s3 = P.Sessions.find(x => x.session_id === 's3');
  P.Decisions = [
    { ts: '2026-12-17T18:00:00+07:00', employee_id: s3.employee_id, work_date: '2026-12-17', item: 'travel', decision: 'allow' },
    { ts: '2026-12-17T18:01:00+07:00', employee_id: s3.employee_id, work_date: '2026-12-17', item: 'kit_shared:s3', decision: 'ack' },
    { ts: '2026-12-17T18:02:00+07:00', employee_id: s3.employee_id, work_date: '2026-12-17', item: 'kit_shared:s3', decision: 'reopen' }];
  const x = JSON.parse(JSON.stringify(buildData_(P, '2026-12-19'))).sess.find(o => o.who === 'ปกป้อง' && o.late);
  assert.deepStrictEqual(x.done, ['late', 'far', 'lead'], 'travel decision closes late, far and lead-entered EOD; a reopened ack stays open');
  const y = JSON.parse(JSON.stringify(buildData_(T, '2026-12-19'))).sess.find(o => o.who === 'ปกป้อง' && o.late);
  assert.deepStrictEqual(y.done, [], 'nothing closed without decisions');
}

// ---- people who left hold no camera ----
{
  const P = JSON.parse(JSON.stringify(T)); const d = P.DCs.find(x => x.kit === 'GR12');
  d.hr_status = 'Left'; d.last_day = '2026-12-17';
  const D2 = JSON.parse(JSON.stringify(buildData_(P, '2026-12-19')));
  assert.ok(!D2.holder.GR12 && D2.unassigned.includes('GR12'), 'a DC who left frees the camera');
  const P2 = JSON.parse(JSON.stringify(T)); P2.DCs.find(x => x.kit === 'GR12').last_day = '2026-12-18';
  assert.ok(JSON.parse(JSON.stringify(buildData_(P2, '2026-12-19'))).unassigned.includes('GR12'), 'last day in the past frees it too');
  assert.ok(!JSON.parse(JSON.stringify(buildData_(P2, '2026-12-18'))).unassigned.includes('GR12'), 'still holds it on the last day');
}

// ---- cycle times: median of the last 5 official DC reports; latest override wins; blank override removes ----
{
  const P = JSON.parse(JSON.stringify(T));
  P['Task cycles'] = [30, 32, 31, 300, 33, 99].map((sec, i) => ({ task: 'pack_pens', venue_id: 'WH-01', cycle_sec: sec, mode: 'official', created_at: '2026-12-2' + i + 'T10:00:00Z' }))
    .concat([{ task: 'pack_pens', venue_id: 'WH-01', cycle_sec: 5, mode: 'practice', created_at: '2026-12-29T10:00:00Z' }, { task: 'box', venue_id: 'BKK-02', cycle_sec: 60, mode: 'official', created_at: '2026-12-20' }]);
  let C = JSON.parse(JSON.stringify(buildData_(P, '2026-12-25'))).cyc;
  assert.deepStrictEqual(C['pack_pens|WH-01'], { sec: 33, src: 'dc', n: 5 }, 'median of last 5 official (32,31,300,33,99 → 33); practice ignored');
  P['Cycle overrides'] = [{ task: 'box', venue_id: 'BKK-02', cycle_sec: 45, by: 'nene@linewise.io', at: '2026-12-25T01:00:00Z', reason: 'timed' }];
  C = JSON.parse(JSON.stringify(buildData_(P, '2026-12-25'))).cyc;
  assert.strictEqual(C['box|BKK-02'].sec, 45); assert.strictEqual(C['box|BKK-02'].src, 'ovr'); assert.strictEqual(C['box|BKK-02'].by, 'nene');
  P['Cycle overrides'].push({ task: 'box', venue_id: 'BKK-02', cycle_sec: '', by: 'benz@linewise.io', at: '2026-12-25T02:00:00Z' });
  C = JSON.parse(JSON.stringify(buildData_(P, '2026-12-25'))).cyc;
  assert.deepStrictEqual(C['box|BKK-02'], { sec: 60, src: 'dc', n: 1 }, 'removing the override falls back to the DC value');
}

fs.writeFileSync('/tmp/dash_sample.json', JSON.stringify(sample));
console.log('dashboard data + slack text ok');
