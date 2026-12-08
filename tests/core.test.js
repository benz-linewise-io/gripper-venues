// Run: node tests/core.test.js
const assert = require('assert');
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { module: { exports: {} } }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Core.gs'), 'utf8'), ctx);
const C = ctx.module.exports;
const _dse = assert.deepStrictEqual; assert.deepStrictEqual = (a, b, m) => _dse(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('sheetSafe blocks formulas', () => {
  assert.strictEqual(C.sheetSafe('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")");
  assert.strictEqual(C.sheetSafe('+66 81 234 5678'), "'+66 81 234 5678");
  assert.strictEqual(C.sheetSafe('@me'), "'@me");
  assert.strictEqual(C.sheetSafe('-5'), "'-5");
  assert.strictEqual(C.sheetSafe('Demo Filter'), 'Demo Filter');
  assert.strictEqual(C.sheetSafe(5), 5);
});

t('norm matches Thai/English variants', () => {
  assert.strictEqual(C.norm('ร้านผ้าตัวอย่าง'), C.norm('ผ้าตัวอย่าง'));
  assert.strictEqual(C.norm('Demo  Filter!'), C.norm('demo filter'));
  assert.strictEqual(C.norm('บริษัท น้ำดื่มตัวอย่าง จำกัด'), C.norm('น้ำดื่มตัวอย่าง'));
});

t('coordsFromUrl', () => {
  assert.deepStrictEqual(C.coordsFromUrl('https://www.google.com/maps/place/X/@13.7563,100.5018,17z/data=!3d13.75631!4d100.50182'), { lat: 13.75631, lng: 100.50182 });
  assert.deepStrictEqual(C.coordsFromUrl('https://maps.google.com/?q=13.6623,100.4371'), { lat: 13.6623, lng: 100.4371 });
  assert.deepStrictEqual(C.coordsFromUrl('13.75, 100.5'), { lat: 13.75, lng: 100.5 });
  assert.strictEqual(C.coordsFromUrl('https://maps.app.goo.gl/wYKcTYiS3vUfQYpD7'), null);
  assert.strictEqual(C.coordsFromUrl('https://maps.google.com/?q=40.7,-74.0'), null, 'outside Thailand rejected');
  assert.strictEqual(C.coordsFromUrl('https://maps.google.com/?q=100.5,13.7'), null, 'swapped rejected');
});

t('queryFromUrl', () => {
  assert.strictEqual(C.queryFromUrl('https://maps.google.com?q=%E0%B8%8A%E0%B9%89%E0%B8%AD%E0%B8%A2+39/14+Bang+Bua+Thong+District'), 'ช้อย 39/14 Bang Bua Thong District');
  assert.strictEqual(C.queryFromUrl('https://www.google.com/search?sca_esv=x&q=Based+Coffee+Roaster+@+Phaya+Thai&shem=1'), 'Based Coffee Roaster Phaya Thai');
  assert.strictEqual(C.queryFromUrl('https://www.google.com/share.google?q=xRxSFF7NJzyAfofBX'), '', 'share id is not a place');
  assert.strictEqual(C.queryFromUrl('https://maps.google.com/?q=13.6623,100.4371'), '');
  assert.strictEqual(C.queryFromUrl('https://maps.app.goo.gl/abc'), '');
});
t('url safety', () => {
  assert.ok(C.isAllowedMapUrl('https://maps.app.goo.gl/abc'));
  assert.ok(C.isAllowedMapUrl('https://share.google/xRxSFF7NJzyAfofBX'));
  assert.ok(!C.isAllowedMapUrl('https://evil.com/maps.app.goo.gl'));
  assert.ok(!C.isAllowedMapUrl('https://maps.app.goo.gl.evil.com/x'));
  assert.ok(!C.isAllowedMapUrl('http://maps.app.goo.gl/abc'));
  assert.ok(!C.isSafeUrl('javascript:alert(1)'));
  assert.ok(!C.isSafeUrl('https://x.com/"onload="'));
});

t('mergeProjects keeps Rose, replaces managed', () => {
  const m = ['Guava', 'Grape'];
  assert.strictEqual(C.mergeProjects('Grape, Guava, Rose', ['Guava'], m), 'Guava, Rose');
  assert.strictEqual(C.mergeProjects('Rose', ['Grape', 'Guava'], m), 'Grape, Guava, Rose');
  assert.strictEqual(C.mergeProjects('', ['Guava', 'Grape'], m), 'Grape, Guava');
  assert.strictEqual(C.mergeProjects('Guava, Rose', ['Guava', 'Grape'], m), 'Grape, Guava, Rose');
});

t('unionList and appendTasks never remove', () => {
  assert.strictEqual(C.unionList('Packing and bagging, Labelling', ['Labelling', 'Folding']), 'Packing and bagging, Labelling, Folding');
  assert.strictEqual(C.appendTasks('Packing; demo labelling', ['Demo labelling', 'Box folding']), 'Packing; demo labelling; Box folding');
  assert.strictEqual(C.appendTasks('', ['A', 'a', 'B']), 'A; B');
});

t('nextVenueId', () => {
  assert.strictEqual(C.nextVenueId(['BKK-01', 'BKK-19', 'WH-01', 'WH-02', 'UBN-10'], 'BKK'), 'BKK-20');
  assert.strictEqual(C.nextVenueId(['BKK-01'], 'SKN'), 'SKN-01');
  assert.strictEqual(C.nextVenueId(['BKK-99'], 'BKK'), 'BKK-100');
  assert.strictEqual(C.nextVenueId([' BKK-09 '], 'BKK'), 'BKK-10');
});

t('conflicts', () => {
  const r = C.conflicts(['contact', 'address'], { contact: 'K.Demo 0800000000', address: 'x' }, { contact: 'K.Demo  0800000000', address: 'y' });
  assert.deepStrictEqual(r.map(x => x.field), ['address']);
});

t('duplicateCandidates', () => {
  const vs = [
    { uuid: '1', name_th: 'ร้านกรองตัวอย่าง', name_en: 'Demo Filter', lat: 13.7466, lng: 100.5101 },
    { uuid: '2', name_th: 'ร้านกรอบตัวอย่าง', name_en: 'Demo Frame Shop', lat: null, lng: null },
    { uuid: '3', name_th: 'Demo Mart', name_en: 'Demo Mart', maps_url: 'https://maps.app.goo.gl/demo1' }
  ];
  assert.deepStrictEqual(C.duplicateCandidates({ name_en: 'demo filter' }, vs).map(x => x.uuid), ['1']);
  assert.deepStrictEqual(C.duplicateCandidates({ name_th: 'ร้านใหม่', lat: 13.7470, lng: 100.5105 }, vs).map(x => x.uuid), ['1']);
  const vp = [{ uuid: 'p1', name_th: 'ร้านเก่า', contact: 'คุณเอ · Tel 081-234-5678' }];
  assert.deepStrictEqual(C.duplicateCandidates({ name_th: 'ชื่ออื่น', contact: 'บี +66 81 234 5678' }, vp).map(x => x.why), [['phone']]);
  assert.deepStrictEqual(C.duplicateCandidates({ name_th: 'ชื่ออื่น', contact: 'Tel 081-234-0000' }, vp), []);
  assert.deepStrictEqual(C.phoneKeys('K.Demo 0800000000 / 02-123-4567'), ['800000000', '021234567']);
  assert.deepStrictEqual(C.duplicateCandidates({ name_th: 'X', maps_url: 'https://maps.app.goo.gl/demo1' }, vs).map(x => x.uuid), ['3']);
  assert.deepStrictEqual(C.duplicateCandidates({ name_th: 'ร้านใหม่', lat: 14.5, lng: 100.9 }, vs), []);
  assert.deepStrictEqual(C.duplicateCandidates({ uuid: '1', name_en: 'Demo Filter' }, vs), [], 'self excluded');
});

const cfg = { projects: ['guava', 'grape'], taskTypes: ['Folding', 'Labelling'], regions: ['Bangkok', 'Samut Sakhon'], statuses: ['TBC', 'Active'], environmentTypes: ['Real environment, real task'] };
t('validateVenue ok', () => {
  const r = C.validateVenue({ name_th: '  ร้าน  A ', region: 'Bangkok', projects: ['GUAVA', 'grape', 'rose'],
    gps: { lat: '13.7', lng: '100.5', source: 'gps', accuracy: 8.4 },
    tasks: [{ project: 'guava', task_type: 'Folding', name: 'Folding clothes', posture: 'standing', movement: 'stationary' }] }, cfg);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.value.name_th, 'ร้าน A');
  assert.deepStrictEqual(r.value.projects, ['guava', 'grape']);
  assert.strictEqual(r.value.gps.accuracy, 8);
});
t('validateVenue errors', () => {
  const r = C.validateVenue({ name_th: '', region: 'Chiang Mai', projects: [], maps_url: 'javascript:x', gps: { lat: 40, lng: -74, source: 'gps' },
    tasks: [{ project: 'grape', task_type: 'Bad', name: '', posture: 'lying', movement: '' },
      { project: 'guava', task_type: 'Folding', name: 'A', posture: 'sitting', movement: 'stationary' },
      { project: 'guava', task_type: 'Folding', name: ' a ', posture: 'sitting', movement: 'stationary' }] }, cfg);
  const f = r.errors.map(e => e.field + ':' + e.code);
  ['name_th:required', 'region:invalid', 'projects:required', 'maps_url:invalid', 'gps:invalid', 'tasks.0.project:invalid', 'tasks.0.task_type:invalid',
    'tasks.0.name:required', 'tasks.0.posture:required', 'tasks.0.movement:required', 'tasks.2.name:duplicate'].forEach(k => assert.ok(f.includes(k), 'missing ' + k + ' in ' + f));
});
t('clean strips control chars and caps length', () => {
  assert.strictEqual(C.clean('a\u0000b\u0007c  d', 4), 'abc ');
  assert.strictEqual(C.cleanText('l1\r\nl2\u0001'), 'l1\nl2');
});
t('nowIso is +07:00', () => {
  assert.strictEqual(C.nowIso(new Date('2026-12-08T12:00:00Z')), '2026-12-08T19:00:00.000+07:00');
});
console.log(`\n${n} tests passed`);
