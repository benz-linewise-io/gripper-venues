/**
 * Setup.gs — run once from the Apps Script editor (as the owner account).
 *   1. Set Script Properties: MASTER_ID (use a COPY of the Leads master for testing), LINE_CHANNEL_ID, BACKUP_FOLDER_ID.
 *   2. Run setup(). It creates the DB and ADMIN spreadsheets (if DB_ID / ADMIN_ID are not set), tabs, headers,
 *      plain-text formatting, seed config, and the 15-min sync + daily backup triggers.
 *   3. Deploy > New deployment > Web app: Execute as Me, Who has access: Anyone. Put the URL in web/config.js.
 * Safe to re-run: existing tabs/rows are kept; missing tabs and config keys are added.
 */

var PROVINCES = [
  ['กรุงเทพมหานคร', 'Bangkok', 'Bangkok', 'BKK', 1], ['สมุทรสาคร', 'Samut Sakhon', 'Bangkok', 'BKK', 2],
  ['อุบลราชธานี', 'Ubon Ratchathani', 'UBON', 'UBN', 3], ['สกลนคร', 'Sakon Nakhon', 'SNO', 'SKN', 4],
  ['นนทบุรี', 'Nonthaburi', 'Bangkok', 'BKK', 10], ['ปทุมธานี', 'Pathum Thani', 'Bangkok', 'BKK', 10],
  ['สมุทรปราการ', 'Samut Prakan', 'Bangkok', 'BKK', 10], ['นครปฐม', 'Nakhon Pathom', 'Bangkok', 'BKK', 10],
  ['อำนาจเจริญ', 'Amnat Charoen'], ['อ่างทอง', 'Ang Thong'], ['บึงกาฬ', 'Bueng Kan'], ['บุรีรัมย์', 'Buriram'],
  ['ฉะเชิงเทรา', 'Chachoengsao'], ['ชัยนาท', 'Chai Nat'], ['ชัยภูมิ', 'Chaiyaphum'], ['จันทบุรี', 'Chanthaburi'],
  ['เชียงใหม่', 'Chiang Mai'], ['เชียงราย', 'Chiang Rai'], ['ชลบุรี', 'Chonburi'], ['ชุมพร', 'Chumphon'],
  ['กาฬสินธุ์', 'Kalasin'], ['กำแพงเพชร', 'Kamphaeng Phet'], ['กาญจนบุรี', 'Kanchanaburi'], ['ขอนแก่น', 'Khon Kaen'],
  ['กระบี่', 'Krabi'], ['ลำปาง', 'Lampang'], ['ลำพูน', 'Lamphun'], ['เลย', 'Loei'], ['ลพบุรี', 'Lopburi'],
  ['แม่ฮ่องสอน', 'Mae Hong Son'], ['มหาสารคาม', 'Maha Sarakham'], ['มุกดาหาร', 'Mukdahan'], ['นครนายก', 'Nakhon Nayok'],
  ['นครพนม', 'Nakhon Phanom'], ['นครราชสีมา', 'Nakhon Ratchasima'], ['นครสวรรค์', 'Nakhon Sawan'],
  ['นครศรีธรรมราช', 'Nakhon Si Thammarat'], ['น่าน', 'Nan'], ['นราธิวาส', 'Narathiwat'], ['หนองบัวลำภู', 'Nong Bua Lamphu'],
  ['หนองคาย', 'Nong Khai'], ['ปัตตานี', 'Pattani'], ['พังงา', 'Phang Nga'], ['พัทลุง', 'Phatthalung'], ['พะเยา', 'Phayao'],
  ['เพชรบูรณ์', 'Phetchabun'], ['เพชรบุรี', 'Phetchaburi'], ['พิจิตร', 'Phichit'], ['พิษณุโลก', 'Phitsanulok'],
  ['พระนครศรีอยุธยา', 'Phra Nakhon Si Ayutthaya'], ['แพร่', 'Phrae'], ['ภูเก็ต', 'Phuket'], ['ปราจีนบุรี', 'Prachinburi'],
  ['ประจวบคีรีขันธ์', 'Prachuap Khiri Khan'], ['ระนอง', 'Ranong'], ['ราชบุรี', 'Ratchaburi'], ['ระยอง', 'Rayong'],
  ['ร้อยเอ็ด', 'Roi Et'], ['สระแก้ว', 'Sa Kaeo'], ['สมุทรสงคราม', 'Samut Songkhram'], ['สระบุรี', 'Saraburi'], ['สตูล', 'Satun'],
  ['สิงห์บุรี', 'Sing Buri'], ['ศรีสะเกษ', 'Sisaket'], ['สงขลา', 'Songkhla'], ['สุโขทัย', 'Sukhothai'], ['สุพรรณบุรี', 'Suphan Buri'],
  ['สุราษฎร์ธานี', 'Surat Thani'], ['สุรินทร์', 'Surin'], ['ตาก', 'Tak'], ['ตรัง', 'Trang'], ['ตราด', 'Trat'],
  ['อุดรธานี', 'Udon Thani'], ['อุทัยธานี', 'Uthai Thani'], ['อุตรดิตถ์', 'Uttaradit'], ['ยะลา', 'Yala'], ['ยโสธร', 'Yasothon']
];

var SEED_CONFIG = {
  projects: [
    { key: 'guava', label: 'Guava', masterToken: 'Guava', color: '#1D9E75', regions: ['Bangkok', 'Samut Sakhon', 'Ubon Ratchathani', 'Sakon Nakhon'] },
    { key: 'grape', label: 'Grape', masterToken: 'Grape', color: '#7F77DD', regions: ['Bangkok', 'Samut Sakhon'] },
    { key: 'rose', label: 'Rose', masterToken: 'Rose', color: '#D4537E', regions: ['Bangkok', 'Ubon Ratchathani'] }
  ],
  taskTypes: ['Packing and bagging', 'Labelling', 'Sorting and grading', 'Folding', 'Assembly and fastening', 'Inspection',
    'Cleaning and wiping', 'Stocking and shelving', 'Picking orders', 'Counting and inventory', 'Weighing', 'Checkout', 'Loading and moving'],
  statuses: ['TBC', 'Shortlisted', 'OK to go in', 'Contract pending', 'Scheduled', 'Active', 'Filmed', 'Dropped'],
  environmentTypes: ['Real environment, real task', 'Real environment, staged task'],
  defaultStatus: 'TBC',
  master: { headerRow: 4, tabs: ['Bangkok', 'UBON', 'SNO'], optionalTabs: ['Other provinces'] },
  reviewerMention: '',
  staleAfterMin: 45, hereRadiusM: 200, duplicateRadiusM: 150, verifiedAccuracyM: 100, backupKeep: 14, minClientVersion: ''
};

function setup() {
  tblReset_(true);
  var props = PropertiesService.getScriptProperties();
  ['MASTER_ID', 'LINE_CHANNEL_ID'].forEach(function (k) { if (!props.getProperty(k)) throw new Error('Set Script Property ' + k + ' first'); });
  ['DB', 'ADMIN'].forEach(function (which) {
    var key = which + '_ID';
    if (!props.getProperty(key)) {
      var ss = SpreadsheetApp.create(which === 'DB' ? 'Gripper Venues DB' : 'Gripper Venues ADMIN (restricted)');
      ss.setSpreadsheetTimeZone('Asia/Bangkok');
      props.setProperty(key, ss.getId());
    }
    var book = SpreadsheetApp.openById(props.getProperty(key));
    Object.keys(SCHEMA[which]).forEach(function (tab) {
      var sh = book.getSheetByName(tab) || book.insertSheet(tab);
      var cols = SCHEMA[which][tab];
      if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');   // plain text: no date/number auto-conversion
      if (which === 'DB') {
        var prot = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || sh.protect();
        prot.setDescription('Written by the Gripper Venues app. Edit venues in the app, not here.').setWarningOnly(true);
      }
    });
    var s1 = book.getSheetByName('Sheet1'); if (s1 && book.getSheets().length > 1) book.deleteSheet(s1);
  });
  _ssCache = {};
  var C = new Tbl('ADMIN', 'Config'), have = {};
  C.all().forEach(function (r) { have[r.key] = 1; });
  Object.keys(SEED_CONFIG).forEach(function (k) { if (!have[k]) C.insert({ key: k, value: JSON.stringify(SEED_CONFIG[k]), notes: '' }); });
  var R = new Tbl('ADMIN', 'RegionMap');
  if (!R.all().length) PROVINCES.forEach(function (p) { R.insert({ province_th: p[0], province_en: p[1], master_tab: p[2] || 'Other provinces', id_prefix: p[3] || 'OTH', sort: p[4] || 50 }); });
  cfgFlush_();

  ScriptApp.getProjectTriggers().forEach(function (t) { if (['syncJob', 'backupJob'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncJob').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('backupJob').timeBased().atHour(2).everyDays(1).inTimezone('Asia/Bangkok').create();
  Logger.log('DB: ' + props.getProperty('DB_ID') + '\nADMIN: ' + props.getProperty('ADMIN_ID'));
}

/** After you open the app once (your row appears in ADMIN/Users as "requested"), run this with your nickname to make yourself admin. */
function makeAdmin(nickname) {
  var U = new Tbl('ADMIN', 'Users'), r = U.filter(function (u) { return u.nickname === nickname; })[0];
  if (!r) throw new Error('No user with nickname ' + nickname);
  U.update(r, { status: 'active', roles: 'admin,staff', projects: 'all', decided_by: 'setup', decided_at: CORE.nowIso() });
  userFlush_(r.line_user_id);
  audit_('setup', 'user.make_admin', 'user', r.line_user_id, null, { nickname: nickname }, 'ok');
}

/**
 * Adds an "Other provinces" tab to the Leads master (for venues outside Bangkok area / Ubon / Sakon), copying the
 * SNO tab's layout: title rows, header row, formats and validation, no venue rows. Run on the TEST COPY first;
 * on the real master only with the venue owner's OK. Safe to re-run (does nothing if the tab exists).
 */
function addOtherProvincesTab() {
  var book = ss_('MASTER');
  if (book.getSheetByName('Other provinces')) return 'exists';
  var src = book.getSheetByName('SNO');
  var sh = src.copyTo(book).setName('Other provinces');
  var head = masterCfg_().headerRow, last = sh.getLastRow();
  if (last > head + 1) sh.deleteRows(head + 2, last - head - 1);   // keep one template row (formulas/format) ...
  if (last > head) {                                               // ... but clear its plain values
    var rng = sh.getRange(head + 1, 1, 1, sh.getLastColumn()), f = rng.getFormulas()[0];
    rng.setValues([f.map(function (x) { return x || ''; })]);
  }
  sh.getRange(1, 1).setValue('Other provinces venues');
  audit_('setup', 'master.add_tab', 'master_tab', 'Other provinces', null, null, 'ok');
  return 'created';
}

/** Run from the editor after setting LINE_MSG_TOKEN: sends a test message to every venue approver / admin. Returns how many got it. */
function testNotify() {
  var n = notifyApprovers_('✅ ทดสอบการแจ้งเตือน Vision Lab Field App — ถ้าเห็นข้อความนี้ แปลว่าตั้งค่าเรียบร้อยแล้ว');
  Logger.log('sent to ' + n + ' approver(s); check ADMIN > Health > last_notify_error if 0');
  return n;
}

/** Run once after deploying (0.3, again for 0.7.1): keep-warm every 5 min (07:00–21:00 Bangkok) + summary refresh every minute after decisions. */
function installSpeedTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['keepWarm', 'attRecomputeJob'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('keepWarm').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('attRecomputeJob').timeBased().everyMinutes(1).create();
  Logger.log('keepWarm + attRecomputeJob triggers installed');
}
