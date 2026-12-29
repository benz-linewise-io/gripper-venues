/* Grape attendance + EOD (Phase 1). Loaded after app.js; uses the small bridge window.GV_APP. Vanilla JS, no build step.
 * Check-in = open the tab → take the storefront photo in the app's own camera → confirm. Start time = photo time.
 * Everything is saved on the phone first (outbox), then sent. "Sent" only after the server confirms. */
(function () {
  'use strict';
  const APP = () => window.GV_APP;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = {
    th: {
      tab: 'ลงเวลา', title: 'ลงเวลาเข้า-ออกงาน', practiceBanner: '🧪 โหมดฝึกใช้งาน · ข้อมูลวันนี้ไม่นับเป็นการทำงานจริง ลองได้หลายครั้ง',
      notLinked: 'ยังเชื่อมบัญชีไม่เสร็จ', notLinkedBody: n => `บัญชี LINE "${n}" ยังไม่ได้เชื่อมกับรายชื่อพนักงาน กรุณาแจ้งหัวหน้า แล้วกด "ตรวจสอบอีกครั้ง"`,
      checkAgain: 'ตรวจสอบอีกครั้ง', noConsent: 'ยังไม่ได้บันทึกใบยินยอม กรุณาแจ้งหัวหน้า', hello: n => `สวัสดี ${n}`,
      venue: 'สถานที่', change: 'เปลี่ยน', pickVenue: 'เลือกสถานที่', nearest: 'ใกล้ที่สุด', gpsWait: 'กำลังหาตำแหน่ง…', gpsOk: (m, a) => `ห่าง ${m} ม. · GPS ±${a} ม.`, gpsNoVenue: a => `GPS ±${a} ม.`,
      gpsOff: 'เปิดตำแหน่ง (GPS) ไม่ได้ · ยังเช็คอินได้ แต่หัวหน้าจะตรวจสอบภายหลัง', twoNear: 'มี 2 สถานที่อยู่ใกล้กัน กรุณาเลือกให้ถูกสาขา',
      shoot: '📷 ถ่ายรูปหน้าร้าน เพื่อเข้างาน', shootHint: 'ถ่ายจากกล้องในแอปเท่านั้น (ไม่ใช้รูปจากอัลบั้ม)',
      kit: 'ชุดอุปกรณ์', confirmIn: '✅ ยืนยันเข้างาน', retake: 'ถ่ายใหม่', cancel: 'ยกเลิก', far: m => `⚠️ อยู่ห่างสถานที่ ${m} ม. (เกิน 200 ม.) · บันทึกได้ แต่จะถูกตรวจสอบ`,
      working: 'กำลังทำงานที่', since: 'ตั้งแต่', eodBtn: '🏁 เลิกงาน / ส่ง EOD', fixBtn: 'เช็คอินผิดที่? แก้ไข', fixTitle: 'แก้ไขเช็คอิน', fixHint: 'เลือกสถานที่ที่ถูกต้องแล้วถ่ายรูปใหม่ เวลาเข้างานยังเป็นเวลาเดิม',
      eodTitle: 'ส่ง EOD', hours: 'เวลาที่ถ่ายได้', hUnit: 'ชม.', mUnit: 'นาที', hPick: 'เลือกชั่วโมง', total: (h, m) => `รวม ${h} ชม. ${m} นาที`, sending: 'กำลังส่ง…', sentClose: 'ส่งแล้ว · กำลังปิดแอป…', postedSaving: 'โพสต์แล้ว ✓ กำลังบันทึกเข้าระบบ…', photoUp: 'กำลังอัปโหลดรูป…', sentOk: 'ส่งแล้ว', pendingSaved: 'บันทึกในเครื่องแล้ว · ยังไม่มีสัญญาณ ระบบจะส่งให้เองเมื่อมีสัญญาณ กรุณาเปิดแอปค้างไว้', msgIn: 'เข้างาน', msgOut: 'เลิกงาน', msgFilmed: 'ถ่ายได้', msgSd: 'SD', msgKit: 'อุปกรณ์', msgPractice: 'ฝึกใช้งาน', msgFar: m => `ห่างสถานที่ ${m} ม.`, msgNote: 'หมายเหตุ', tasks: 'งานที่ทำวันนี้', tasksOther: 'งานอื่น ๆ (พิมพ์เพิ่ม)', sd: 'จำนวน SD card ที่ส่ง',
      kitCond: 'สภาพอุปกรณ์', kitOk: 'ปกติ', kitBad: 'เสียหาย / มีปัญหา', kitNote: 'อธิบายปัญหาอุปกรณ์', issues: 'วันนี้เจอปัญหาหรืออุปสรรคอะไรระหว่างถ่ายทำบ้าง? *', min20: 'กรุณากรอกอย่างน้อย 20 ตัวอักษร', min20Ph: 'อย่างน้อย 20 ตัวอักษร', noIss: 'วันนี้ไม่มีปัญหา', nextQ: 'วันนี้ยังมีที่ให้ถ่ายต่ออีกไหม?', nextYes: 'มีที่ถ่ายต่อ', nextNo: 'ไม่มีแล้ว', pickOne: 'กรุณาเลือก', whyChips: 'สาเหตุที่ถ่ายได้ไม่ถึงเป้า (เลือกได้หลายข้อ)', whyChipErr: 'กรุณาเลือกสาเหตุอย่างน้อย 1 ข้อ', whyTxt: 'อธิบายเพิ่มเติมว่าทำไมวันนี้ถึงถ่ายได้ไม่ถึง 5 ชม. *', streakWarn: n => `⚠️ ถ่ายได้ไม่ถึงเป้า 5 ชม. ติดต่อกัน ${n} วันแล้ว`, streakBody: 'เป้าหมายการถ่ายคือ 5 ชม./วัน รบกวนระบุสาเหตุให้ชัดเจน เพื่อให้ทีมช่วยแก้ไขปัญหาได้ตรงจุด', weekNow: (w, g) => `📊 ยอดถ่ายสัปดาห์นี้: ${w} / ${g} ชม.`, chips: ['สถานที่ปิด / ไม่มีงานให้ถ่าย', 'สถานที่ไม่อนุญาตให้ถ่าย', 'อุปกรณ์มีปัญหา', 'แบตหมด', 'ใช้เวลาเดินทาง', 'รอเริ่มงาน / รองานจากสถานที่', 'อื่น ๆ'], sendEod: '✅ ส่ง EOD', req: 'กรุณากรอก',
      hoursBad: 'กรุณาเลือกชั่วโมงและนาที', stSaved: 'บันทึกในเครื่องแล้ว', stSending: 'กำลังส่ง…', stSent: 'ส่งแล้ว', stFailed: 'ส่งไม่สำเร็จ', stPending: 'รอส่ง (ไม่มีสัญญาณ)',
      pendingNote: n => `มี ${n} รายการรอส่ง · ระบบจะส่งเองเมื่อมีสัญญาณและเปิดแอปอยู่`, retry: 'ส่งอีกครั้ง', discard: 'ลบรายการนี้', discardQ: 'ลบรายการที่ยังส่งไม่สำเร็จนี้ใช่ไหม? (ข้อมูลนี้จะหายไป)',
      history: 'ประวัติของฉัน', practiceHist: 'ฝึกใช้งาน (ไม่นับ)', noHist: 'ยังไม่มีประวัติ', inAt: 'เข้า', outAt: 'ออก', hrs: 'ชม.', noEod: 'ยังไม่ส่ง EOD', byLead: 'หัวหน้าบันทึกแทน',
      camDenied: 'เปิดกล้องไม่ได้', camHelp: 'กรุณาอนุญาตให้ LINE ใช้กล้อง: ตั้งค่าโทรศัพท์ → LINE → กล้อง → เปิด แล้วเปิดแอปใหม่ ถ้ายังไม่ได้ ให้แจ้งหัวหน้าเพื่อบันทึกแทน',
      camTry: 'ลองเปิดกล้องอีกครั้ง', snap: 'ถ่าย', mine: 'ของฉัน', lead: 'หัวหน้า', today: 'วันนี้',
      // lead
      board: 'สถานะวันนี้', notIn: 'ยังไม่เข้างาน', done: 'เลิกงานแล้ว', closeFor: 'ปิดงานแทน', requests: 'คำขอเชื่อมบัญชี', noReq: 'ไม่มีคำขอ',
      pickDc: 'เลือกชื่อพนักงาน', consent: 'ได้รับใบยินยอมแล้ว', link: 'เชื่อมบัญชี', dcs: 'รายชื่อ DC (Grape)', linked: 'เชื่อมแล้ว', unlinked: 'ยังไม่เชื่อม', unlink: 'ยกเลิกการเชื่อม',
      unlinkQ: n => `ยกเลิกการเชื่อมบัญชี LINE ของ ${n}?`, saved: 'บันทึกแล้ว', manual: 'บันทึกแทน (กล้อง/GPS/มือถือมีปัญหา)', start: 'เวลาเข้างาน', end: 'เวลาเลิกงาน (ถ้ามี)',
      rosTitle: 'DC โปรเจกต์ Grape', rosHint: 'แต่ละแถวคือรายชื่อจากชีต HR · กล้องผูกตามชีต HR · เลือกบัญชี LINE ที่ขอเข้ามาของคนนั้น แล้วกด เชื่อม (เป็นการอนุมัติด้วย)', rosPick: 'เลือกบัญชี LINE ที่ขอเข้า', rosLink: 'เชื่อม', rosNotYet: '⏳ ยังไม่ได้ขอสิทธิ์ในแอป', rosNoName: 'ไม่มีชื่อในชีต HR', rosCount: (a, b) => `เชื่อมแล้ว ${a}/${b}`, rosCam: 'กล้อง', rosNoCam: 'ยังไม่มีกล้องในชีต HR', rosOthers: 'พนักงานอื่น (ไม่ใช่ DC Grape)', leadLinkMoved: 'เชื่อมบัญชี DC: ไปที่แท็บ อนุมัติ → พนักงาน → DC โปรเจกต์ Grape', rosLinked: n => `✅ LINE: ${n}`,
      camSteps: '📱 iPhone: ตั้งค่า → LINE → กล้อง → เปิด\n🤖 Android: ตั้งค่า → แอป → LINE → สิทธิ์ → กล้อง → อนุญาต\nแล้วปิดแอป LINE ทั้งหมดแล้วเปิดใหม่', camLead: 'ถ้ายังไม่ได้ ให้หัวหน้า "บันทึกแทน" ให้ก่อน แล้วค่อยแก้กล้องทีหลัง',
      sentNoPost: 'บันทึกแล้ว ✓ แต่ยังไม่ได้โพสต์ในกลุ่ม · ครั้งหน้าให้เปิดแอปจากลิงก์ในกลุ่ม LINE',
      noKit: 'ไม่มีกล้อง (หัวหน้างาน)', noKitInt: 'ไม่ใช้กล้อง', intTag: 'ทีมงานภายใน',
      intQ: 'คุณเป็นทีมงาน Linewise (ไม่ใช่ DC) ใช่หรือไม่?', intBody: 'หัวหน้างาน รันเนอร์ และทีมงานภายใน สามารถลงเวลาได้ทันทีโดยไม่ต้องเชื่อมบัญชี สำหรับ DC กรุณารอให้หัวหน้างานเชื่อมบัญชีให้ก่อน',
      intBtn: '🧑‍💼 ลงเวลาสำหรับทีมงานภายใน', intConfirm: 'ยืนยันว่าคุณเป็นทีมงาน Linewise (ไม่ใช่ DC) ใช่หรือไม่?', intSent: 'บันทึกเรียบร้อย ✓ (ไม่ส่งแจ้งเตือนในกลุ่ม)', intCode: 'รหัสทีมงาน', intCodePh: 'ใส่รหัสที่ได้รับจากหัวหน้างาน',
      fixTitleE: 'แก้ชั่วโมงถ่าย / SD (ย้อนหลังได้)', fixCamHint: 'เอาติ๊กออก = กล้องที่ไม่ได้ใช้ (ลบออกจากชีต Camera hours)', fixCamNone: 'ต้องเหลืออย่างน้อย 1 กล้อง', fixHintE: 'หัวหน้าทุกคน · ตัวเลขเดิมที่ DC ส่งยังเก็บไว้ · ต้องใส่เหตุผล', fixWas: (h, sd) => `DC ส่งมา: ${h} · SD ${sd}`, fixSave: 'บันทึกการแก้ไข', fixSaved: 'แก้แล้ว · ชีตสรุปอัปเดตภายใน 1 นาที', fixNone: 'ไม่มี EOD ของ DC คนนี้ในวันนั้น', fixed: 'แก้แล้ว',
      trOvTitle: 'แก้ค่าเดินทาง (ย้อนหลังได้)', trOvHint: 'เฉพาะ Benz / Nene · ใช้ได้กับทุกวัน แม้ไม่อยู่ในคิวต้องตรวจแล้ว', trDate: 'วันที่', trLook: 'ดูสถานะ', trNow: 'ตอนนี้', trClear: 'ล้างการตัดสิน (กลับไปใช้กฎ)', trNoDay: 'ไม่มีข้อมูลของ DC คนนี้ในวันนั้น', trOvSaved: 'บันทึกแล้ว · ชีตสรุปอัปเดตภายใน 1 นาที', trByAppr: 'ตัดสินโดยหัวหน้า',
      codeTitle: 'รหัสทีมงานภายใน', codeSet: 'ตั้งรหัสแล้ว', codeNotSet: 'ยังไม่ได้ตั้งรหัส · ทีมงานภายในยังเข้าร่วมไม่ได้', codeNew: 'รหัสใหม่ (4–32 ตัว)', codeSave: 'บันทึกรหัส', codeHint: 'คนที่เข้าร่วมแล้วไม่ต้องใส่รหัสใหม่ · เปลี่ยนรหัสได้ตลอด', codeSaved: 'บันทึกรหัสแล้ว',
      againTitle: 'เช็คอินอีกครั้ง?', againBody: (v, t) => `วันนี้คุณเลิกงานที่ ${v} ไปแล้วเมื่อ ${t}`, againSame: v => `⚠️ นี่คือสถานที่เดิม (${v}) ถ้าแค่กลับมาทำต่อ ให้เช็คอินใหม่ได้ แต่ถ้ากดผิด กด "ยกเลิก"`, againNew: 'จะเช็คอินที่สถานที่ใหม่ใช่ไหม?', againGo: '📷 ใช่ เช็คอินใหม่',
      reason: 'เหตุผล (บังคับ)', save: 'บันทึก', resync: 'ดึงรายชื่อจาก HR ใหม่', none: '—', manualOpen: 'ยังมีงานเปิดอยู่ ต้องปิดงานก่อน', practiceTag: 'ฝึก', flagsT: 'ต้องตรวจ',
      hoursLine: (a, b, o) => (a && b ? `เวลางาน ${a}–${b}` : a ? `เริ่มงาน ${a}` : `เลิกงาน ${b}`) + (o ? ` · OT ถึง ${o}` : ''),
      review: n => `ต้องตรวจ (${n})`, reviewNone: '✅ ไม่มีรายการต้องตรวจ', ack: 'รับทราบ', approveOt: 'อนุมัติ OT เพิ่ม', keepCap: 'ตัดที่เวลาเลิก', travelAllow: 'ให้ค่าเดินทาง', travelDeny: 'ไม่ให้ค่าเดินทาง',
      fixSched: 'ตั้งเวลาในชีต Work schedule', travel: 'ค่าเดินทาง', trE: 'ได้', trI: 'ไม่ได้', trP: 'รอตัดสิน', trN: 'ไม่เกี่ยว', net: 'ชม.สุทธิ', hPend: 'ชม. รอตรวจ',
      onlyAppr: 'เฉพาะ Benz / Nene', decideTitle: 'บันทึกการตัดสิน', closeRest: 'ปิดเรื่องอื่นของวันเดียวกันด้วย', reviewMore: n => `ดูเพิ่มอีก ${n} วัน`, dayIn: 'เข้า', dayOut: 'EOD', cap: 'ตัดที่',
      fAll: 'ทั้งหมด', fLate: 'สาย', fFar: 'ไกลร้าน / GPS', fHours: 'ชั่วโมง / EOD', fAbsent: 'ขาด', fTravel: 'ค่าเดินทาง', fOther: 'อื่นๆ', fShort: 'ไม่ถึง 5 ชม.', vfLine: (d, v, e) => `วิดีโอยืนยัน (${d}): ${v} ชม. · EOD ${e} ชม.`, excuse: 'ยกเว้น (ไม่ใช่ความผิด DC)', countShort: 'รับทราบ (นับว่าไม่ถึงเป้า)', shortWhy: 'สาเหตุ', selAll: 'เลือกทั้งหมด', selN: n => `เลือก ${n} คน`, selClear: 'ล้าง',
      bAck: n => `รับทราบ (${n})`, bAllow: n => `✅ ให้ค่าเดินทาง (${n})`, bDeny: n => `✖ ไม่ให้ (${n})`, bOt: n => `อนุมัติ OT (${n})`, bCap: n => `ตัดที่เวลาเลิก (${n})`,
      bulkWhy: (n, what) => `${what} · ${n} คน`, bulkSaving: (a, b) => b ? `กำลังบันทึก ${a}/${b}…` : 'กำลังบันทึก…', bulkDone: n => `✅ บันทึกแล้ว ${n} รายการ`, bulkSome: (a, b) => `บันทึก ${a} · ไม่สำเร็จ ${b}`,
      hideDone: n => `ซ่อนที่เลิกงานแล้ว (${n})`, showDone: n => `แสดงที่เลิกงานแล้ว (${n})`, hideLinked: n => `ซ่อนที่เชื่อมแล้ว (${n})`, showLinked: n => `แสดงที่เชื่อมแล้ว (${n})`,
      linkSel: n => `เชื่อมที่เลือก (${n})`, consentAll: 'ได้รับใบยินยอมของทุกคนที่เลือกแล้ว', linking: (a, b) => `กำลังเชื่อม ${a}/${b}…`, rosDup: 'เลือกบัญชี LINE เดียวกันให้ 2 คน', camTeam: '🎥 กล้องของทีม', camHint: 'ติ๊กกล้องที่ใช้วันนี้ แล้วใส่ชั่วโมงที่ถ่ายของแต่ละตัว', camCopy: 'ใช้ชั่วโมง/SD เดียวกันกับตัวแรก', camTot: (n, h) => `${n} ตัว · รวม ${h}`, camNone: 'ติ๊กกล้องที่ใช้อย่างน้อย 1 ตัว', room: 'ห้อง', roomHint: (k, r) => `${k} ตั้งไว้ที่ห้อง ${r} ถ้ากล้องย้ายห้อง ให้กดเปลี่ยน`, roomTot: (r, n) => `ห้อง ${r}: ${n} กล้อง`, noConsentYet: '📝 ยังไม่ได้บันทึกใบยินยอม', today2: 'วันนี้',
      postGroup: '📢 โพสต์ในกลุ่ม', postGroupHint: 'ทีมภายใน: ติ๊กถ้าต้องการโพสต์ในกลุ่ม', eeBtn: '✏️ แก้ไข EOD (แก้ไขได้ถึง 23:59 น. ของวันนี้)', eeTitle: '✏️ แก้ไข EOD', eeLeft: n => `แก้ไขได้อีก ${n} ครั้ง`, eeSave: 'บันทึกการแก้ไข', eeDone: 'บันทึกการแก้ไขเรียบร้อยแล้ว', eeLate: 'หมดเวลาแก้ไข EOD ของวันนี้แล้ว กรุณาติดต่อหัวหน้างาน', eeSame: 'ยังไม่มีการเปลี่ยนแปลง',
      tkLbl: 'งานที่ทำวันนี้ *', tkPick: 'เลือกงาน', tkSec: 'ระยะเวลาต่อรอบ', tkShowAll: '▾ แสดงงานทั้งหมด', tkHint: 'งานที่เพิ่งสร้างวันนี้หรือเมื่อวาน อาจยังไม่อยู่ในรายการของสถานที่นี้ ให้เลือก "แสดงงานทั้งหมด" ที่ท้ายรายการ ถ้ายังไม่เจอ กด "เพิ่มงานใหม่" แล้วพิมพ์เนื้องานตาม task code', tkMin: 'นาที', tkS: 'วินาที', tkAdd: '+ เพิ่มงาน', tkHere: 'งานที่สถานที่นี้', tkAll: 'งานทั้งหมด',
      tkFill: 'ระบบกรอกข้อมูลจากครั้งก่อนให้แล้ว หากงานและระยะเวลาต่อรอบเหมือนเดิม สามารถกดส่งได้เลย หากมีการเปลี่ยนแปลง กรุณาแก้ไขก่อนส่ง', tkNeed: 'กรุณาเลือกงานอย่างน้อย 1 งาน', tkNeedSec: 'กรุณาระบุระยะเวลาต่อรอบ',
      tkNewT: 'เพิ่มงานใหม่', tkNewPh: 'พิมพ์เนื้องานตามที่ระบุใน task code ที่คุณปริ้นสำหรับ task stand (ตัวอย่าง: packing_pencil)', tkNewGo: 'เพิ่มงาน', tkNewBad: 'กรุณาพิมพ์เนื้องานอย่างน้อย 3 ตัวอักษร', tkWill: v => `จะบันทึกเป็น: ${v}`, tkNewOk: 'เพิ่มแล้ว · DC จะเห็นในรายการเมื่อเปิดแอปครั้งถัดไป', tkNewDup: 'มีงานนี้ในรายการแล้ว'
    },
    en: {
      tab: 'Clock in', title: 'Clock in / out', practiceBanner: '🧪 Practice mode · today does not count as real work. Try as many times as you like.',
      notLinked: 'Account not linked yet', notLinkedBody: n => `LINE account "${n}" is not linked to the staff list yet. Ask your lead, then tap "Check again".`,
      checkAgain: 'Check again', noConsent: 'Consent form not recorded yet. Ask your lead.', hello: n => `Hi ${n}`,
      venue: 'Venue', change: 'Change', pickVenue: 'Pick a venue', nearest: 'nearest', gpsWait: 'Finding your location…', gpsOk: (m, a) => `${m} m away · GPS ±${a} m`, gpsNoVenue: a => `GPS ±${a} m`,
      gpsOff: 'Location (GPS) is off · you can still check in, your lead will review it', twoNear: 'Two venues are close together. Pick the right branch.',
      shoot: '📷 Photo of the storefront to check in', shootHint: 'In-app camera only (no photos from the gallery)',
      kit: 'Kit', confirmIn: '✅ Confirm check-in', retake: 'Retake', cancel: 'Cancel', far: m => `⚠️ ${m} m from the venue (over 200 m) · saved, but will be reviewed`,
      working: 'Working at', since: 'since', eodBtn: '🏁 Finish / send EOD', fixBtn: 'Wrong venue? Fix it', fixTitle: 'Fix check-in', fixHint: 'Pick the right venue and take a new photo. Your start time stays the same.',
      eodTitle: 'Send EOD', hours: 'Time filmed', hUnit: 'h', mUnit: 'min', hPick: 'Pick hours', total: (h, m) => `Total ${h} h ${m} min`, sending: 'Sending…', sentClose: 'Sent · closing…', postedSaving: 'Posted ✓ saving…', photoUp: 'Uploading photo…', sentOk: 'Sent', pendingSaved: 'Saved on the phone · no signal yet. It will send by itself when there is signal. Keep the app open.', msgIn: 'Check in', msgOut: 'Check out', msgFilmed: 'Filmed', msgSd: 'SD', msgKit: 'Kit', msgPractice: 'practice', msgFar: m => `${m} m from venue`, msgNote: 'Note', tasks: 'Tasks done today', tasksOther: 'Other tasks (type)', sd: 'SD cards handed in',
      kitCond: 'Kit condition', kitOk: 'OK', kitBad: 'Damaged / problem', kitNote: 'Describe the kit problem', issues: 'What problems or obstacles did you hit while filming today? *', min20: 'Please write at least 20 characters', min20Ph: 'At least 20 characters', noIss: 'No problems today', nextQ: 'Do you have another place to film today?', nextYes: 'Yes, another place', nextNo: 'No, done', pickOne: 'Please choose', whyChips: 'Why below target (pick any)', whyChipErr: 'Pick at least 1 reason', whyTxt: 'Explain why you filmed under 5 h today *', streakWarn: n => `⚠️ Under the 5 h target ${n} days in a row`, streakBody: 'Target is 5 h/day. Please give a clear reason so the team can fix the right problem.', weekNow: (w, g) => `📊 This week: ${w} / ${g} h`, chips: ['Venue closed / no work', 'Venue did not allow filming', 'Equipment problem', 'Battery ran out', 'Travel time', 'Waiting to start / for venue work', 'Other'], sendEod: '✅ Send EOD', req: 'Required',
      hoursBad: 'Pick hours and minutes', stSaved: 'Saved on phone', stSending: 'Sending…', stSent: 'Sent', stFailed: 'Not sent', stPending: 'Waiting to send (no signal)',
      pendingNote: n => `${n} waiting to send · sends automatically when there is signal and the app is open`, retry: 'Send again', discard: 'Delete this', discardQ: 'Delete this unsent entry? (It will be lost)',
      history: 'My history', practiceHist: 'Practice (does not count)', noHist: 'Nothing yet', inAt: 'In', outAt: 'Out', hrs: 'h', noEod: 'EOD not sent', byLead: 'entered by lead',
      camDenied: 'Camera not available', camHelp: 'Allow LINE to use the camera: phone Settings → LINE → Camera → on, then reopen. If it still fails, ask your lead to enter it for you.',
      camTry: 'Try the camera again', snap: 'Snap', mine: 'Mine', lead: 'Lead', today: 'Today',
      board: 'Today', notIn: 'Not checked in', done: 'Finished', closeFor: 'Close for them', requests: 'Link requests', noReq: 'No requests',
      pickDc: 'Pick the staff name', consent: 'Consent form received', link: 'Link account', dcs: 'Grape DCs', linked: 'linked', unlinked: 'not linked', unlink: 'Unlink',
      unlinkQ: n => `Unlink ${n}'s LINE account?`, saved: 'Saved', manual: 'Enter for a DC (camera / GPS / phone problem)', start: 'Start time', end: 'End time (optional)',
      rosTitle: 'Grape DCs', rosHint: 'One row per person in the HR sheet · camera as in the HR sheet · pick the LINE request that belongs to that person, then Link (this also approves them)', rosPick: 'Pick their LINE request', rosLink: 'Link', rosNotYet: '⏳ Has not requested access yet', rosNoName: 'No name in the HR sheet', rosCount: (a, b) => `${a}/${b} linked`, rosCam: 'Camera', rosNoCam: 'No camera in the HR sheet yet', rosOthers: 'Other staff (not Grape DCs)', leadLinkMoved: 'Link DC accounts: Review → Staff → Grape DCs', rosLinked: n => `✅ LINE: ${n}`,
      camSteps: '📱 iPhone: Settings → LINE → Camera → on\n🤖 Android: Settings → Apps → LINE → Permissions → Camera → Allow\nThen fully close LINE and open it again', camLead: 'Still not working? Ask your lead to "enter it for you" now and fix the camera later',
      sentNoPost: 'Saved ✓ but not posted to the group · next time open the app from the link in the LINE group',
      noKit: 'No camera (supervisor)', noKitInt: 'No camera', intTag: 'Internal team',
      intQ: 'Are you on the Linewise team (not a DC)?', intBody: 'Supervisors, runners and the internal team can clock in right away without linking. DCs: please wait for your supervisor to link your account first.',
      intBtn: '🧑‍💼 Clock in as internal team', intConfirm: 'Confirm you are on the Linewise team (not a DC)?', intSent: 'Saved ✓ (no group notification)', intCode: 'Team code', intCodePh: 'Enter the code from your supervisor',
      fixTitleE: 'Fix filmed hours / SD (any day)', fixCamHint: 'Untick = camera not used (removed from Camera hours)', fixCamNone: 'Keep at least 1 camera', fixHintE: 'Any lead · the DC\'s own numbers are kept · reason required', fixWas: (h, sd) => `DC sent: ${h} · SD ${sd}`, fixSave: 'Save fix', fixSaved: 'Fixed · summary sheets update within a minute', fixNone: 'No EOD for this DC on that day', fixed: 'fixed',
      trOvTitle: 'Change travel allowance (any day)', trOvHint: 'Benz / Nene only · works on any day, even after it left the review queue', trDate: 'Date', trLook: 'Check', trNow: 'Now', trClear: 'Clear decision (back to the rules)', trNoDay: 'No record for this DC on that day', trOvSaved: 'Saved · summary sheets update within a minute', trByAppr: 'decided by a lead',
      codeTitle: 'Internal team code', codeSet: 'Code is set', codeNotSet: 'No code yet · the internal team cannot join', codeNew: 'New code (4–32 characters)', codeSave: 'Save code', codeHint: 'People who already joined don\'t need the new code · you can change it any time', codeSaved: 'Code saved',
      againTitle: 'Check in again?', againBody: (v, t) => `You already finished at ${v} today at ${t}`, againSame: v => `⚠️ This is the same venue (${v}). Fine if you went back to work there; if you tapped by mistake, cancel.`, againNew: 'Check in at a new venue?', againGo: '📷 Yes, check in',
      reason: 'Reason (required)', save: 'Save', resync: 'Reload names from HR', none: '—', manualOpen: 'Has an open check-in. Close it first.', practiceTag: 'practice', flagsT: 'review',
      hoursLine: (a, b, o) => (a && b ? `Hours ${a}–${b}` : a ? `Starts ${a}` : `Ends ${b}`) + (o ? ` · OT until ${o}` : ''),
      review: n => `Needs review (${n})`, reviewNone: '✅ Nothing to review', ack: 'OK', approveOt: 'Approve extra OT', keepCap: 'Keep cut at end time', travelAllow: 'Give travel allowance', travelDeny: 'No travel allowance',
      fixSched: 'Set the time in the Work schedule sheet', travel: 'Travel', trE: 'yes', trI: 'no', trP: 'to decide', trN: 'n/a', net: 'net h', hPend: 'hours pending',
      onlyAppr: 'Benz / Nene only', decideTitle: 'Record decision', closeRest: 'Also close the other items for the same day', reviewMore: n => `Show ${n} more days`, dayIn: 'In', dayOut: 'EOD', cap: 'cut at',
      fAll: 'All', fLate: 'Late', fFar: 'Far / GPS', fHours: 'Hours / EOD', fAbsent: 'Absent', fTravel: 'Travel', fOther: 'Other', fShort: 'Under 5 h', vfLine: (d, v, e) => `Verified video (${d}): ${v} h · EOD ${e} h`, excuse: 'Excuse (not the DC\'s fault)', countShort: 'OK (counts as under target)', shortWhy: 'Reason', selAll: 'Select all', selN: n => `${n} selected`, selClear: 'Clear',
      bAck: n => `Acknowledge (${n})`, bAllow: n => `✅ Give travel (${n})`, bDeny: n => `✖ No travel (${n})`, bOt: n => `Approve OT (${n})`, bCap: n => `Cut at end (${n})`,
      bulkWhy: (n, what) => `${what} · ${n} people`, bulkSaving: (a, b) => b ? `Saving ${a}/${b}…` : 'Saving…', bulkDone: n => `✅ Saved ${n}`, bulkSome: (a, b) => `Saved ${a} · failed ${b}`,
      hideDone: n => `Hide finished (${n})`, showDone: n => `Show finished (${n})`, hideLinked: n => `Hide linked (${n})`, showLinked: n => `Show linked (${n})`,
      linkSel: n => `Link selected (${n})`, consentAll: 'Consent forms received for everyone selected', linking: (a, b) => `Linking ${a}/${b}…`, rosDup: 'The same LINE account is picked for 2 people', camTeam: '🎥 Team cameras', camHint: 'Tick the cameras used today and enter the filmed hours for each', camCopy: 'Copy hours/SD from the first one', camTot: (n, h) => `${n} cameras · total ${h}`, camNone: 'Tick at least one camera', room: 'Room', roomHint: (k, r) => `${k} start in room ${r}. If a camera moved, tap to change`, roomTot: (r, n) => `Room ${r}: ${n} cameras`, noConsentYet: '📝 Consent form not recorded yet', today2: 'Today',
      postGroup: '📢 Post in the group', postGroupHint: 'Internal team: tick to post in the group', eeBtn: '✏️ Fix EOD (until 23:59 today)', eeTitle: '✏️ Fix EOD', eeLeft: n => `${n} fix${n === 1 ? '' : 'es'} left`, eeSave: 'Save changes', eeDone: 'Changes saved', eeLate: 'Too late to fix today\'s EOD. Please contact your lead.', eeSame: 'Nothing changed yet',
      tkLbl: 'Tasks done today *', tkPick: 'Pick a task', tkSec: 'Time per cycle', tkShowAll: '▾ Show all tasks', tkHint: 'Tasks created today or yesterday may not be in this location\'s list yet. Pick "Show all tasks" at the end of the list. Still not there? Tap "Add a new task" and type the task as written on the task code.', tkMin: 'min', tkS: 'sec', tkAdd: '+ Add task', tkHere: 'Tasks at this location', tkAll: 'All tasks',
      tkFill: 'Filled in from last time. If the tasks and times are the same, just send. If anything changed, fix it before sending.', tkNeed: 'Pick at least 1 task', tkNeedSec: 'Enter the time per cycle',
      tkNewT: 'Add a new task', tkNewPh: 'Type the task as written on the task code you printed for the task stand (e.g. packing_pencil)', tkNewGo: 'Add task', tkNewBad: 'Type at least 3 characters of the task', tkWill: v => `Saved as: ${v}`, tkNewOk: 'Added · DCs see it next time they open the app', tkNewDup: 'Already in the list'
    }
  };
  const t = (k, ...a) => { const L = (APP() && APP().S.lang) || 'th'; const v = (T[L] || T.th)[k]; return typeof v === 'function' ? v(...a) : (v == null ? k : v); };
  const A = { data: null, tab: 'mine', gps: null, gpsErr: '', watch: null, venuePick: '', shot: null, kit: '', stream: null, flushing: false, lead: null, fixing: null };
  const sub = () => APP().S.sub || 'anon';
  const ls = { get: (k, d) => APP().ls.get(k, d), set: (k, v) => APP().ls.set(k, v) };
  const obKey = () => 'gv_att_ob:' + sub(), dataKey = () => 'gv_att_data:' + sub(), leadKey = () => 'gv_att_lead:' + sub();
  const outbox = () => ls.get(obKey(), []);
  const obSet = l => { try { localStorage.setItem(obKey(), JSON.stringify(l)); return true; } catch (e) { return false; } };
  const hm = iso => iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) : '—';
  const dLabel = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString(APP().S.lang === 'th' ? 'th-TH' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const bkkDate = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);

  // ---------------- hours picker: hour + minute wheels (no typing, no decimal mistakes) ----------------
  function hmPicker(id, hrs) {
    const max = (A.data && A.data.cfg && A.data.cfg.maxFilmedHours) || 16, has = hrs != null && hrs !== '';
    const h0 = has ? Math.floor(hrs) : '', m0 = has ? Math.round((hrs - Math.floor(hrs)) * 60 / 5) * 5 : 0;
    const hOpts = `<option value="">${esc(t('hPick'))}</option>` + Array.from({ length: max + 1 }, (_, i) => `<option value="${i}" ${i === h0 ? 'selected' : ''}>${i} ${esc(t('hUnit'))}</option>`).join('');
    const mOpts = Array.from({ length: 12 }, (_, i) => i * 5).map(m => `<option value="${m}" ${m === m0 ? 'selected' : ''}>${m} ${esc(t('mUnit'))}</option>`).join('');
    return `<div class="att-hm"><select class="in" id="${id}H">${hOpts}</select><select class="in" id="${id}M">${mOpts}</select></div><div class="small muted" id="${id}T"></div><div class="errtxt hide" id="${id}Err">${esc(t('hoursBad'))}</div>`;
  }
  function hmBind(id) {
    const show = () => { const v = hmRead(id, true); $(id + 'T').textContent = v == null ? '' : t('total', Math.floor(v), Math.round((v % 1) * 60)); };
    $(id + 'H').onchange = show; $(id + 'M').onchange = show; show();
  }
  /** Decimal hours (rounded to 2 places) or null when no hour picked. */
  function hmRead(id, quiet) {
    const h = $(id + 'H').value, m = +$(id + 'M').value || 0, bad = h === '';
    if (!quiet) { $(id + 'H').classList.toggle('err', bad); $(id + 'Err').classList.toggle('hide', !bad); }
    return bad ? null : Math.round((+h + m / 60) * 100) / 100;
  }
  const fmtHM = v => { const h = Math.floor(v), m = Math.round((v - h) * 60); return APP().S.lang === 'th' ? `${h} ชม.${m ? ' ' + m + ' นาที' : ''}` : `${h} h${m ? ' ' + m + ' min' : ''}`; };
  function busyBtn(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.classList.add('att-busy'); btn.innerHTML = `<span class="att-spin"></span>${esc(label || t('sending'))}`; }
    else { btn.disabled = false; btn.classList.remove('att-busy'); if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }
  /** Post a summary to the LINE chat the app was opened from (as the DC), then close the app. Only after the server confirmed. */
  /** Post to the chat the app was opened from (else the share picker). -> true if posted. Does not close. */
  async function postOnly(text, photoUrl) {
    let posted = false;
    const msgs = [{ type: 'text', text: text.slice(0, 4900) }];
    if (photoUrl) msgs.push({ type: 'image', originalContentUrl: photoUrl, previewImageUrl: photoUrl + '=w480' });
    if (!APP().canPost()) { let ty = ''; try { const c = APP().liff().getContext(); ty = c && c.type; } catch (e) { } logErr('post_skip', 'context:' + ty, 'not opened from a chat'); }
    const textOnly = e => { logErr('post_img', e && e.name, e && e.message); return APP().liff().sendMessages(msgs.slice(0, 1)); };   // 0.7.12: record when LINE refuses the picture
    if (APP().canPost()) { try { await Promise.race([APP().liff().sendMessages(msgs).catch(e => photoUrl ? textOnly(e) : Promise.reject(e)), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]); posted = true; } catch (e) { logErr('post', e && e.name, e && e.message); } }
    if (!posted) { try { const lf = APP().liff(); if (lf.isApiAvailable && lf.isApiAvailable('shareTargetPicker')) { const r = await lf.shareTargetPicker(msgs, { isMultiple: false }); posted = !!(r && r.status === 'success'); } } catch (e) { logErr('share', e && e.name, e && e.message); } }
    return posted;
  }
  async function postAndClose(text, photoUrl) {
    let posted = false;
    const msgs = [{ type: 'text', text: text.slice(0, 4900) }];
    if (photoUrl) msgs.push({ type: 'image', originalContentUrl: photoUrl, previewImageUrl: photoUrl + '=w480' });
    if (!APP().canPost()) { let ty = ''; try { const c = APP().liff().getContext(); ty = c && c.type; } catch (e) { } logErr('post_skip', 'context:' + ty, 'not opened from a chat'); }
    if (APP().canPost()) { try { await Promise.race([APP().liff().sendMessages(msgs).catch(e => photoUrl ? APP().liff().sendMessages(msgs.slice(0, 1)) : Promise.reject(e)), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]); posted = true; } catch (e) { logErr('post', e && e.name, e && e.message); } }
    // Not opened from the group chat: let the DC pick the group (share target picker) instead of silently not posting.
    if (!posted) { try { const lf = APP().liff(); if (lf.isApiAvailable && lf.isApiAvailable('shareTargetPicker')) { const r = await lf.shareTargetPicker(msgs, { isMultiple: false }); posted = !!(r && r.status === 'success'); } } catch (e) { logErr('share', e && e.name, e && e.message); } }
    let inClient = false; try { inClient = APP().liff().isInClient(); } catch (e) { }
    if (!posted) { showDone(t('sentNoPost'), true); setTimeout(() => { const d = $('attDone'); if (d) d.remove(); render(); }, 3200); return posted; }
    showDone(inClient ? t('sentClose') : t('sentOk'));
    if (inClient) setTimeout(() => { try { APP().liff().closeWindow(); } catch (e) { render(); } }, 1100);
    else setTimeout(() => { const d = $('attDone'); if (d) d.remove(); render(); }, 1300);
    return posted;
  }
  function showDone(msg, warn) { const d = document.createElement('div'); d.id = 'attDone'; d.className = 'att-done'; d.innerHTML = `<div class="att-donebox"><div class="att-check${warn ? ' warn' : ''}">${warn ? '!' : '✓'}</div><div>${esc(msg)}</div></div>`; document.body.appendChild(d); }
  // ---------------- group messages (always Thai; same structure as Orange). srv = the server's saved record (null while queued offline) ----------------
  const thDate = iso => new Date(iso).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });
  const thDist = m => m >= 1000 ? (Math.round(m / 100) / 10) + ' กม.' : Math.round(m) + ' ม.';
  const thHM = h => { const hh = Math.floor(h + 1e-9), mm = Math.round((h - hh) * 60); return mm ? `${hh} ชม. ${mm} นาที` : `${hh} ชม.`; };
  const thSpan = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} นาที` : thHM(m / 60); };
  const dcLine = () => { const d = A.data.dc || {}, pid = String(d.project_id || '').toUpperCase() === 'SUP' ? 'หัวหน้างาน' : d.project_id; return `👤 ${d.name || ''}${pid ? ` (${pid})` : ''}`; };
  const venueLine = v => `📍 ${v && v.id ? v.id + ' · ' : ''}${(v && v.name) || ''}`;
  function msgCheckIn(body, v, srv) {
    const radius = v.radiusM || A.data.cfg.gpsRadiusM || 200, dist = srv && srv.distance_m != null ? srv.distance_m : v.dist;
    const L = [`🟢 เข้างาน · ${thDate(body.photoTime)}`, dcLine(), venueLine(v)], warn = [];
    let tl = `🕘 เข้า ${hm(body.photoTime)}`;
    // 2nd+ venue of the day: late is judged on the first venue only (same as the server), so no start time / late here
    const day = bkkDate(Date.parse(body.photoTime)), nth = 1 + merged().filter(s => s.work_date === day && s.mode !== 'practice' && s.session_id !== body.sessionId &&
      s.session_id !== body.replaceSessionId && Date.parse(s.photo_time) < Date.parse(body.photoTime)).length;
    if (nth > 1) tl += ` · ร้านที่ ${nth} ของวัน`;
    else if (v.start) {
      const late = Math.floor((Date.parse(body.photoTime) - Date.parse(bkkDate(Date.parse(body.photoTime)) + 'T' + v.start + ':00+07:00')) / 60000);
      const grace = A.data.cfg.lateAllowMin == null ? 0 : Number(A.data.cfg.lateAllowMin);   // same rule as the server
      tl += ` · เริ่มงาน ${v.start}` + (late > grace ? '' : ' ✓');
      if (late > grace && !practiceNow(v)) warn.push(`เข้างานสาย ${thSpan(late * 60000)}`);
    }
    L.push(tl, body.kit === 'NONE' ? '📷 ไม่มีกล้อง (หัวหน้างาน)' : `📷 กล้อง ${body.kit}`);
    if (dist != null && dist > radius) warn.push(`ห่างร้าน ${thDist(dist)}`);
    if (practiceNow(v)) L.push('🧪 ฝึกใช้งาน (ไม่นับ)');
    if (warn.length) L.push('⚠️ ต้องตรวจ', ...warn.map(w => '• ' + w));
    L.push(`Ref: ${String((srv && srv.session_id) || body.sessionId).slice(0, 8)}`);
    return L.join('\n');
  }
  // 0.7.14: task lines with time per cycle; compared with the last EOD at the same location (and camera): 🔄 changed, 🆕 new there
  const thCy = sec => { const m = Math.floor(sec / 60), x = sec % 60; return m && x ? `${m} นาที ${x} วินาที` : m ? `${m} นาที` : `${x} วินาที`; };
  function cyLines(cy, prev, ind) {
    return (cy || []).map(c => { const p = (prev || []).find(x => x.task === c.task);
      const rm = !prev || !prev.length ? '' : !p ? ' 🆕 งานใหม่ที่นี่' : p.sec !== c.sec ? ` 🔄 เดิม ${thCy(p.sec)}` : '';
      return `${ind}${tkPretty(c.task)} · ${thCy(c.sec)}/รอบ${rm}`; });
  }
  function msgEod(body, op, srv, prev) {
    prev = prev || {};
    const v = (A.data.venues || []).find(x => x.uuid === op.venue_uuid) || { name: op.venue_name };
    const e = srv && srv.eod, flags = (e && e.flags) || [], radius = v.radiusM || A.data.cfg.gpsRadiusM || 200;
    const onSite = Date.parse(body.submitTime) - Date.parse(op.photo_time), leeway = ((A.data.cfg.filmedLeewayMin == null) ? 15 : A.data.cfg.filmedLeewayMin) * 60000;
    const L = [`🏁 เลิกงาน · ${thDate(op.photo_time)}`, dcLine(), venueLine(v),
      `🕘 ${hm(op.photo_time)}–${hm(body.submitTime)} (อยู่หน้างาน ${thSpan(onSite)})`,
    ].concat(op.kit === 'NONE' ? (body.cameras && body.cameras.length
      ? [`🎥 กล้องทีม ${body.cameras.length} ตัว · รวม ${thHM(body.filmedHours)} · SD ${body.sdCards} การ์ด`].concat(...body.cameras.map(c => [`• ${c.kit} ${thHM(c.filmedHours)} · SD ${c.sdCards}${c.kitCondition === 'damaged' ? ' · ชำรุด – ' + c.kitNote : ''}`].concat(cyLines(c.cycles, prev[c.kit], '   ↳ '))))
      : ['📷 ไม่มีกล้อง (หัวหน้างาน)']) : [
      `🎥 ถ่ายได้ ${thHM(body.filmedHours)} · SD ${body.sdCards} การ์ด`,
      `📷 ${op.kit || ''} · ${body.kitCondition === 'ok' ? 'สภาพปกติ' : 'ชำรุด – ' + body.kitNote}`]);
    if (body.cycles && body.cycles.length) L.push('✅ งานที่ทำ', ...cyLines(body.cycles, prev.me, '• '));
    else { const tasks = (body.tasks || []).map(tkPretty).concat(body.tasksOther ? [body.tasksOther] : []); if (tasks.length) L.push('✅ งานที่ทำ', ...tasks.map(x => '• ' + x)); }
    if (body.kpi) L.push(`📊 ยอดถ่ายสัปดาห์นี้: ${body.kpi.week} / ${WEEK_H} ชม.`);
    if (body.issueDesc != null ? body.issueDesc : body.issues) L.push(`📝 ปัญหาที่พบ: ${body.issueDesc != null ? body.issueDesc : body.issues}`);
    if (body.shortWhy) L.push(`⏳ สาเหตุที่ถ่ายไม่ถึง 5 ชม.: ${body.shortWhy}`);
    if (body.kpi && body.kpi.fire) L.push(`🔥 ถ่ายถึงเป้า 5 ชม. ติดต่อกัน ${body.kpi.fire} วันแล้ว!`);
    if (op.mode === 'practice') L.push('🧪 ฝึกใช้งาน (ไม่นับ)');
    const warn = [];
    if (op.kit !== 'NONE' && (flags.includes('filmed_over_span') || (!e && body.filmedHours * 3600000 > onSite + leeway))) warn.push(`ชั่วโมงถ่าย (${thHM(body.filmedHours)}) มากกว่าเวลาที่อยู่หน้างาน (${thSpan(onSite)})`);
    const d = e && e.distance_m;
    if (flags.includes('far') && d != null) warn.push(`ส่ง EOD ห่างร้าน ${thDist(d)}`); else if (flags.includes('far')) warn.push('ส่ง EOD ห่างร้าน');
    if (body.kitCondition !== 'ok') warn.push(body.cameras ? 'กล้องชำรุด: ' + body.cameras.filter(c => c.kitCondition === 'damaged').map(c => c.kit).join(', ') : 'อุปกรณ์ชำรุด');
    if (warn.length) L.push('⚠️ ต้องตรวจ', ...warn.map(w => '• ' + w));
    L.push(`Ref: ${String(op.session_id).slice(0, 8)}`);
    return L.join('\n');
  }
  /** 0.7.7 instant: save on phone → post to the group right away from phone data → the server confirms in the background.
   *  The DC no longer waits ~8 s. Things only the server knows (exact distance flag etc.) still land in the lead's review list.
   *  Server refuses (rare, final): the post is already out, so the DC sees the error and a lead fixes it. No signal: stays queued. */
  async function submit(kind, body, btn, sheetErr, msg) {
    busyBtn(btn, true);
    const p = enqueue(kind, body, msg);
    const text = isInt() && !body.posted ? null : typeof msg === 'function' ? msg(null) : msg;   // internal staff: only when they ticked post
    const photoUrl = kind === 'checkin' && body.photoId ? 'https://lh3.googleusercontent.com/d/' + body.photoId : null;
    closeSheet();
    const posted = text ? await postOnly(text, photoUrl) : false;
    showDone(!text ? t('sending') : posted ? t('postedSaving') : t('sentNoPost'), !!(text && !posted));
    const res = await Promise.race([p, new Promise(r => setTimeout(() => r({ pending: true }), 25000))]);
    if (res.ok && text && !posted) { setTimeout(() => { const x = $('attDone'); if (x) x.remove(); render(); }, 3200); return; }   // keep "not posted" readable
    const d = $('attDone'); if (d) d.remove();
    if (res.ok) {
      let inClient = false; try { inClient = APP().liff().isInClient(); } catch (e) { }
      if (!text) { showDone(t('intSent')); setTimeout(() => { const x = $('attDone'); if (x) x.remove(); render(); }, 1300); return; }
      if (inClient && posted) { showDone(t('sentClose')); setTimeout(() => { try { APP().liff().closeWindow(); } catch (e) { render(); } }, 700); return; }
      render(); return;
    }
    if (res.final) { render(); APP().banner('⚠️ ' + (res.err || t('stFailed')), 'err'); return; }
    render(); APP().banner('💾 ' + t('pendingSaved'), 'warn');   // no signal: sends when the app is open again (already posted)
  }

  // ---------------- data ----------------
  async function load(quiet) {
    const c = ls.get(dataKey(), null);
    if (c && !A.data) A.data = c;
    const r = await APP().api('attBootstrap', {});
    if (r.ok) { A.data = r; ls.set(dataKey(), r); if (!A.kit && r.dc) A.kit = r.dc.kit || ''; if (r.dc && APP().S.me && !APP().S.me.grape_dc) { APP().S.me.grape_dc = true; APP().renderTabs(); } }
    else if (!quiet && !A.data) A.err = APP().errText(r);
    return r;
  }
  function isLead() { return APP().isRole('grape_lead'); }
  // a field marked red clears as soon as it is changed (0.7.4: the DC picker stayed red after picking)
  ['change', 'input'].forEach(ev => document.addEventListener(ev, e => { const el = e.target; if (el && el.classList && el.classList.contains('err')) el.classList.remove('err'); }, true));
  const isInt = () => !!(A.data && A.data.dc && A.data.dc.internal);
  const isSup = () => !!(A.data && A.data.dc && String(A.data.dc.project_id || '').toUpperCase() === 'SUP');
  // 0.7.20: internal staff choose whether to post (Benz 29 Dec). Default: supervisors on, other internal off. DCs always post.
  const postBox = def => isInt() ? `<label class="att-postopt"><input type="checkbox" id="xPost" ${def ? 'checked' : ''}> <b>${esc(t('postGroup'))}</b></label><div class="small muted">${esc(t('postGroupHint'))}</div>` : '';
  const postPick = () => isInt() ? !!($('xPost') && $('xPost').checked) : true;
  const noKitTxt = () => isInt() && !isSup() ? t('noKitInt') : t('noKit');
  function practiceNow(v) { const d = A.data; if (!d) return false; return !!(d.practiceToday || (v && v.practice) || (d.cfg && d.cfg.practiceForce)); }
  function venues() {
    const d = A.data; if (!d) return [];
    const showPractice = d.practiceToday || isLead();
    return d.venues.filter(v => !v.practice || showPractice);
  }
  /** Sessions shown = server sessions + pending check-ins/EODs from the outbox. */
  function merged() {
    const list = (A.data && A.data.sessions || []).map(s => Object.assign({}, s));
    outbox().forEach(it => {
      if (it.kind === 'checkin') {
        const b = it.body; if (list.some(s => s.session_id === b.sessionId)) return;
        if (b.replaceSessionId) { const old = list.find(s => s.session_id === b.replaceSessionId); if (old) old.status = 'replaced'; }
        const v = (A.data && A.data.venues || []).find(x => x.uuid === b.venueUuid) || {};
        list.unshift({ session_id: b.sessionId, work_date: bkkDate(Date.parse(b.photoTime)), mode: practiceNow(v) ? 'practice' : 'official', venue_uuid: b.venueUuid, venue_name: v.name || '', photo_time: b.photoTime, kit: b.kit, flags: [], status: 'open', eod: null, _ob: it });
      } else if (it.kind === 'eod') {
        const s = list.find(x => x.session_id === it.body.sessionId);
        if (s && !s.eod) { s.status = 'closed'; s.eod = { submit_time: it.body.submitTime, filmed_hours: it.body.filmedHours, sd_cards: it.body.sdCards, kit_condition: it.body.kitCondition, flags: [] }; s._eodOb = it; }
      }
    });
    return list.filter(s => s.status !== 'replaced');
  }
  const openSession = () => merged().find(s => s.status === 'open');
  /** 0.7.9: latest verified day from the uploaded videos (trial, no pay effect). */
  const vfLine = d => { const v = (d.verified || []).slice(-1)[0]; if (!v) return '';
    return `<div class="small" id="attVf" style="margin-top:4px">📹 ${esc(t('vfLine', dShort(v[0]), (Math.round(v[1] * 10) / 10).toFixed(1), (Math.round(v[2] * 10) / 10).toFixed(1)))}</div>`; };

  // ---------------- 0.7.8 daily target (5 h) · streaks · week total — from the phone's own history, no server change ----------------
  const DAY_H = 5, WEEK_H = 30, r1 = v => String(Math.round(v * 10) / 10);
  const dShort = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString(APP().S.lang === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  /** Days count only when an EOD exists (days off / Sundays are skipped, not breaks). hrs = this EOD (null = not picked yet). */
  function kpi(op, hrs) {
    const by = {}, today = op.work_date || bkkDate(Date.parse(op.photo_time));
    const ex = new Set((A.data && A.data.excused) || []);   // 0.7.9: days a lead excused are skipped in streaks like days off (still in the week total)
    merged().forEach(s => { if (s.mode === 'practice' || !s.eod || s.session_id === op.session_id) return; by[s.work_date] = (by[s.work_date] || 0) + (+s.eod.filmed_hours || 0); });
    const before = by[today] || 0, total = before + (hrs || 0), past = Object.keys(by).filter(d => d < today && !ex.has(d)).sort().reverse();
    let shortRun = 0; for (const d of past) { if (by[d] < DAY_H) shortRun++; else break; }
    let okRun = 0; for (const d of past) { if (by[d] >= DAY_H) okRun++; else break; }
    const dt = new Date(today + 'T00:00:00Z'), mon = new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
    const week = Object.keys(by).filter(d => d >= mon && d <= today).reduce((a, d) => a + by[d], 0) + (hrs || 0);
    const run = okRun + 1, fire = hrs != null && before < DAY_H && total >= DAY_H && (run === 3 || (run >= 5 && run % 5 === 0)) ? run : 0;
    return { before, total, week, fire, shortRun, shortDays: past.slice(0, shortRun).reverse().slice(-5).map(d => [d, by[d]]) };
  }

  // ---------------- GPS ----------------
  function startGps() {
    if (A.watch != null || !navigator.geolocation) { if (!navigator.geolocation) A.gpsErr = 'none'; return; }
    try {
      A.watch = navigator.geolocation.watchPosition(p => {
        const g = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0), at: Date.now() };
        if (!A.gps || g.acc <= A.gps.acc + 15 || Date.now() - A.gps.at > 20000) A.gps = g;
        A.gpsErr = ''; drawLoc();
      }, e => { A.gpsErr = e.code === 1 ? 'denied' : 'fail'; drawLoc(); }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
    } catch (e) { A.gpsErr = 'fail'; }
  }
  function stopGps() { if (A.watch != null) { try { navigator.geolocation.clearWatch(A.watch); } catch (e) { } A.watch = null; } }
  const gpsNow = () => A.gps && Date.now() - A.gps.at < 3 * 60000 ? A.gps : null;
  /** Ranked venues with distance; `pick` = auto choice unless two are within branchPickM of each other (then none). */
  function ranked() {
    const g = gpsNow(), vs = venues().map(v => Object.assign({}, v, { dist: g && v.lat != null ? Math.round(APP().distM(g, v)) : null }));
    vs.sort((a, b) => (a.dist == null) - (b.dist == null) || (a.dist || 0) - (b.dist || 0) || String(a.name).localeCompare(String(b.name)));
    const c = A.data.cfg || {}, r0 = vs[0], r1 = vs[1];
    let pick = r0 && r0.dist != null && r0.dist <= (r0.radiusM || c.gpsRadiusM || 200) ? r0.uuid : '';
    const twin = pick && r1 && r1.dist != null && r1.dist - r0.dist <= (c.branchPickM || 50) && r1.dist <= (r1.radiusM || c.gpsRadiusM || 200);
    if (twin) pick = '';
    return { list: vs, pick, twin: !!twin };
  }
  const chosenVenue = () => { const R = ranked(); const id = A.venuePick || R.pick; return R.list.find(v => v.uuid === id) || null; };

  // ---------------- render ----------------
  function render() {
    const m = $('main'); if (!m) return;
    if (!A.data) { m.innerHTML = `<div class="center pad muted">${esc(APP().t('loading'))}</div>`; load().then(() => { if (APP().S.view === 'work') render(); }); return; }
    if (!A.data.enabled) { m.innerHTML = `<div class="card center muted">Attendance is not set up yet.</div>`; return; }
    startGps();
    const lead = isLead(), hasDc = !!A.data.dc;
    if (lead && !hasDc && !A.tabSet) A.tab = 'lead';   // leads land on the lead view, but can open "Mine" to clock in as internal staff
    let html = '';
    if (lead) html += `<div class="seg att-seg"><button type="button" class="${A.tab === 'mine' ? 'on' : ''}" data-at="mine">🙋 ${esc(t('mine'))}</button><button type="button" class="${A.tab === 'lead' ? 'on' : ''}" data-at="lead">🧑‍💼 ${esc(t('lead'))}</button></div>`;
    if (A.data.practiceToday || (A.data.cfg && A.data.cfg.practiceForce)) html += `<div class="att-practice">${esc(t('practiceBanner'))}</div>`;
    html += `<div id="attBody"></div>`;
    m.innerHTML = html;
    m.querySelectorAll('[data-at]').forEach(b => b.onclick = () => { A.tab = b.dataset.at; A.tabSet = true; render(); });
    if (A.tab === 'lead' && lead) renderLead(); else renderMine();
  }

  function renderMine() {
    const box = $('attBody'), d = A.data, S = APP().S;
    if (!d.dc) {
      box.innerHTML = `<div class="card center"><h3>${esc(t('notLinked'))}</h3><p class="muted">${esc(t('notLinkedBody', S.me.display_name || S.me.nickname || ''))}</p><button class="btn primary big" id="attAgain">${esc(t('checkAgain'))}</button></div>
        <div class="card center"><h3>${esc(t('intQ'))}</h3><p class="small muted">${esc(t('intBody'))}</p><label class="f" for="attIntCode" style="text-align:left">${esc(t('intCode'))}</label><input class="in" id="attIntCode" type="password" autocomplete="off" maxlength="32" placeholder="${esc(t('intCodePh'))}">
        <button class="btn big" id="attInt" style="margin-top:8px">${esc(t('intBtn'))}</button><div class="badbox hide" id="attIntErr"></div></div>`;
      $('attAgain').onclick = async () => { $('attAgain').disabled = true; await load(); render(); };
      $('attInt').onclick = async () => {
        const code = $('attIntCode').value.trim();
        if (!code) { $('attIntCode').classList.add('err'); $('attIntCode').focus(); return; }
        busyBtn($('attInt'), true);
        const r = await APP().api('attJoinInternal', { submissionId: APP().uuid(), code });
        if (!r.ok) { busyBtn($('attInt'), false); $('attIntErr').textContent = APP().errText(r); $('attIntErr').classList.remove('hide'); return; }
        await load(); render();
      };
      return;
    }
    const op = openSession();
    let html = `<div class="card att-hello"><div class="att-name">${esc(t('hello', d.dc.name))}</div><div class="small muted">${esc(dLabel(bkkDate(Date.now())))} · ${esc(d.dc.internal ? t('intTag') : String(d.dc.project_id).toUpperCase() === 'SUP' ? d.dc.employee_id : (d.dc.project_id || d.dc.employee_id))}${d.dc.kit ? ' · ' + esc(d.dc.kit === 'NONE' ? noKitTxt() : d.dc.kit) : ''}</div>${d.dc.consent ? '' : `<div class="badbox">${esc(t('noConsent'))}</div>`}${vfLine(d)}</div>`;
    html += obNote();
    if (op) {
      html += `<div class="card att-open"><div class="small muted">${esc(t('working'))}</div><div class="att-venue">${esc(op.venue_name)}</div>
        ${(v => v && (v.start || v.end) ? `<div class="small muted">🕘 ${esc(t('hoursLine', v.start, v.end, v.otEnd))}</div>` : '')((d.venues || []).find(x => x.uuid === op.venue_uuid))}
        <div class="att-time">${esc(t('since'))} <b>${esc(hm(op.photo_time))}</b> · ${esc(op.kit === 'NONE' ? noKitTxt() : (op.kit || ''))}${op.mode === 'practice' ? ` <span class="stchip pend">${esc(t('practiceTag'))}</span>` : ''}</div>${stChip(op._ob)}
        <button class="btn primary big att-big" id="attEodBtn">${esc(t('eodBtn'))}</button>
        <button class="linkbtn att-fix" id="attFix" type="button">${esc(t('fixBtn'))}</button></div>`;
    } else {
      html += `<div class="card"><label class="f">${esc(t('venue'))}</label><div id="attLoc"></div>
        <button class="btn primary big att-big" id="attShoot" ${d.dc.consent ? '' : 'disabled'}>${esc(t('shoot'))}</button><div class="small muted center" style="margin-top:6px">${esc(t('shootHint'))}</div></div>`;
    }
    html += historyHtml();
    if (!d.lead) html += `<details class="card"><summary class="small"><b>${esc(t('tkNewT'))}</b></summary><div id="attTkAdd" style="margin-top:6px"></div></details>`;   // leads have it in the lead tab
    box.innerHTML = html;
    bindOb(); drawTaskAdd($('attTkAdd'));
    box.querySelectorAll('[data-ee]').forEach(b => b.onclick = () => { const s = (A.data.sessions || []).find(x => x.session_id === b.dataset.ee); if (!s) return; if (!eeCan(s)) { APP().banner(t('eeLate'), 'warn'); render(); return; } openEod(s, s.eod); });
    if (op) { $('attEodBtn').onclick = () => openEod(op); $('attFix').onclick = () => { A.fixing = op; A.venuePick = ''; openFix(); }; }
    else { drawLoc(); $('attShoot').onclick = () => confirmAgain(); }
  }
  // Already finished a venue today? Ask before opening the camera (stronger wording for the same venue).
  function confirmAgain() {
    const today = bkkDate(Date.now()), v = chosenVenue();
    const done = merged().filter(s => s.work_date === today && s.status === 'closed' && s.eod).sort((a, b) => String(b.eod.submit_time).localeCompare(String(a.eod.submit_time)));
    if (!done.length) return startCamera();
    const last = done[0], same = v && done.some(s => s.venue_uuid === v.uuid);
    sheet(`<h3>${esc(t('againTitle'))}</h3><p>${esc(t('againBody', last.venue_name, hm(last.eod.submit_time)))}</p>
      <p class="${same ? 'warnbox' : 'muted'}">${esc(same ? t('againSame', v.name) : t('againNew'))}</p>
      <div class="actions"><button class="btn" id="agX">${esc(t('cancel'))}</button><button class="btn primary" id="agGo">${esc(t('againGo'))}</button></div>`);
    $('agX').onclick = closeSheet;
    $('agGo').onclick = () => { closeSheet(); startCamera(); };
  }

  // 0.7.11: GPS updates every few seconds. Rebuilding the <select> each time closed the iPhone picker and made it
  // jump back and forth. Now the list is built once and only rebuilt while the picker is closed; the text below updates live.
  function drawLoc() {
    const el = $('attLoc'); if (!el || !A.data) return;
    const R = ranked(), v = chosenVenue(), g = gpsNow();
    const gtxt = !g ? (A.gpsErr ? t('gpsOff') : '⏳ ' + t('gpsWait')) : (v && v.dist != null ? t('gpsOk', v.dist, g.acc) : t('gpsNoVenue', g.acc));
    const items = R.list.slice(0, 40), lab = x => `${x.name}${x.dist != null ? ' · ' + (x.dist >= 1000 ? (x.dist / 1000).toFixed(1) + ' km' : x.dist + ' m') : ''}${x.practice ? ' 🧪' : ''}`;
    let sel = $('attVenue');
    if (!sel || !el.contains(sel)) {
      el.innerHTML = `<div id="attTwin"></div><select class="in" id="attVenue"></select><div id="attLocInfo"></div>`;
      sel = $('attVenue');
      sel.onchange = e => { A.venuePick = e.target.value; sel.classList.remove('err'); drawLoc(); };
      sel.onblur = () => setTimeout(drawLoc, 0);   // catch up on GPS changes held back while the picker was open
    }
    if (document.activeElement !== sel) {
      const keys = items.map(x => x.uuid).join('|'), want = v ? v.uuid : '';
      if (sel.dataset.keys !== keys) {
        sel.innerHTML = `<option value="">${esc(t('pickVenue'))}</option>` + items.map(x => `<option value="${esc(x.uuid)}">${esc(lab(x))}</option>`).join('');
        sel.dataset.keys = keys;
      } else items.forEach((x, i) => { const o = sel.options[i + 1]; if (o && o.text !== lab(x)) o.text = lab(x); });
      if (sel.value !== want) sel.value = want;
    }
    $('attTwin').innerHTML = R.twin && !A.venuePick ? `<div class="warnbox">${esc(t('twoNear'))}</div>` : '';
    $('attLocInfo').innerHTML = `<div class="small ${g ? 'muted' : (A.gpsErr ? 'errtxt' : 'muted')}" style="margin-top:4px">${esc(gtxt)}</div>
      ${v && (v.start || v.end) ? `<div class="small muted">🕘 ${esc(t('hoursLine', v.start, v.end, v.otEnd))}</div>` : ''}
      ${v && v.dist != null && v.dist > (v.radiusM || A.data.cfg.gpsRadiusM || 200) ? `<div class="warnbox">${esc(t('far', v.dist))}</div>` : ''}`;
  }

  function stChip(it) {
    if (!it) return '';
    const st = it.state === 'failed' ? ['bad', t('stFailed')] : it.state === 'sending' ? ['pend', t('stSending')] : it.tries ? ['pend', t('stPending')] : ['pend', t('stSaved')];
    return `<div style="margin-top:6px"><span class="stchip ${st[0]}">${esc(st[1])}</span>${it.state === 'failed' ? `<div class="badbox">${esc(it.err || '')}</div><div class="row"><button class="btn" data-obretry="${it.id}">${esc(t('retry'))}</button><button class="btn danger" data-obdel="${it.id}">${esc(t('discard'))}</button></div>` : ''}</div>`;
  }
  function obNote() {
    const ob = outbox(); if (!ob.length) return '';
    const failed = ob.filter(x => x.state === 'failed');
    return `<div class="card ${failed.length ? 'att-warn' : ''}"><div class="small">${esc(t('pendingNote', ob.length))}</div>${failed.map(it => `<div class="small" style="margin-top:6px"><b>${esc(it.kind === 'checkin' ? t('confirmIn') : t('sendEod'))}</b></div>${stChip(it)}`).join('')}
      ${failed.length ? '' : `<button class="btn" data-obretry="all" style="margin-top:8px;width:100%">${esc(t('retry'))}</button>`}</div>`;
  }
  function bindOb() {
    document.querySelectorAll('[data-obretry]').forEach(b => b.onclick = () => { const l = outbox().map(x => b.dataset.obretry === 'all' || x.id === b.dataset.obretry ? Object.assign(x, { state: 'pending', err: '' }) : x); obSet(l); flush(); render(); });
    document.querySelectorAll('[data-obdel]').forEach(b => b.onclick = () => { if (!confirm(t('discardQ'))) return; const id = b.dataset.obdel, l = outbox(), it = l.find(x => x.id === id); let rest = l.filter(x => x.id !== id); if (it && it.kind === 'checkin') rest = rest.filter(x => !(x.kind === 'eod' && x.body.sessionId === it.body.sessionId)); obSet(rest); render(); });
  }

  /** 0.7.19: own EOD can be fixed until 23:59 of its day, 3 times (server decides; this only hides the button). */
  function eeCan(s) {
    const e = s && s.eod; if (!e || s._ob || s._eodOb || e.edits_left == null || s.entered_by) return false;
    return !e.edit_why && e.edits_left > 0 && s.work_date === bkkDate(Date.now()) && hmNowBkk() <= ((A.data.cfg && A.data.cfg.eodEditUntil) || '23:59');
  }
  const hmNowBkk = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16);
  function historyHtml() {
    const all = merged(), off = all.filter(s => s.mode !== 'practice'), pr = all.filter(s => s.mode === 'practice');
    const row = s => `<div class="att-hrow"><div><b>${esc(s.venue_name)}</b>${s.seq > 1 ? ` <span class="small muted">#${s.seq}</span>` : ''}${s.entered_by ? ` <span class="small muted">· ${esc(t('byLead'))}</span>` : ''}<div class="small muted">${esc(t('inAt'))} ${esc(hm(s.photo_time))} · ${s.eod ? esc(t('outAt')) + ' ' + esc(hm(s.eod.submit_time)) + ' · ' + esc(s.eod.filmed_hours) + ' ' + esc(t('hrs')) : esc(t('noEod'))}</div></div>
      <div>${s._ob || s._eodOb ? `<span class="stchip pend">${esc(t('stSaved'))}</span>` : `<span class="stchip ok">${esc(t('stSent'))}</span>`}</div></div>${eeCan(s) ? `<div class="att-eebar"><button type="button" class="btn att-sm" data-ee="${esc(s.session_id)}">${esc(t('eeBtn'))}</button> <span class="small muted">${esc(t('eeLeft', s.eod.edits_left))}</span></div>` : ''}`;
    const group = list => { const by = {}; list.forEach(s => (by[s.work_date] = by[s.work_date] || []).push(s)); return Object.keys(by).sort().reverse().slice(0, 14).map(dt => `<div class="small att-day">${esc(dLabel(dt))}</div>${by[dt].map(row).join('')}`).join(''); };
    const pd = !!(A.data && A.data.practiceToday);
    const offHtml = off.length || !pd ? `<div class="card">${off.length ? group(off) : `<div class="muted small">${esc(t('noHist'))}</div>`}</div>` : '';
    const prHtml = pr.length ? `<details class="card att-prac" ${pd ? 'open' : ''}><summary>${esc(t('practiceHist'))} (${pr.length})</summary>${group(pr)}</details>` : '';
    return `<h3 class="sec">${esc(t('history'))}</h3>${pd ? prHtml + offHtml : offHtml + prHtml}`;
  }

  // ---------------- camera ----------------
  async function startCamera() {
    const v = chosenVenue();
    if (!v) { const s = $('attVenue'); if (s) { s.classList.add('err'); s.focus(); } return; }
    const wrap = document.createElement('div'); wrap.id = 'attCam'; wrap.className = 'att-cam';
    wrap.innerHTML = `<video id="attVid" playsinline autoplay muted></video><div class="att-camtop">${esc(v.name)}</div>
      <div class="att-cambar"><button type="button" class="btn" id="attCamX">${esc(t('cancel'))}</button><button type="button" class="att-shutter" id="attSnap" aria-label="${esc(t('snap'))}"></button><span style="flex:1"></span></div>`;
    document.body.appendChild(wrap);
    $('attCamX').onclick = closeCamera;
    try {
      A.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      const vid = $('attVid'); vid.srcObject = A.stream; await vid.play().catch(() => { });
      $('attSnap').onclick = () => snap(v);
    } catch (e) {
      logErr('camera', e && e.name, e && e.message);
      A.camFails = (A.camFails || 0) + 1;
      const steps = A.camFails >= 2 ? `<p class="att-steps">${esc(t('camSteps'))}</p><p class="warnbox">${esc(t('camLead'))}</p>` : `<p>${esc(t('camHelp'))}</p>`;
      wrap.innerHTML = `<div class="att-camerr"><h3>${esc(t('camDenied'))}</h3>${steps}<div class="row"><button class="btn" id="attCamX2">${esc(t('cancel'))}</button><button class="btn primary" id="attCamRe">${esc(t('camTry'))}</button></div></div>`;
      $('attCamX2').onclick = closeCamera; $('attCamRe').onclick = () => { closeCamera(); startCamera(); };
    }
  }
  function closeCamera() { if (A.stream) { A.stream.getTracks().forEach(tr => tr.stop()); A.stream = null; } const w = $('attCam'); if (w) w.remove(); }
  function snap(v) {
    const vid = $('attVid'); if (!vid || !vid.videoWidth) return;
    const k = Math.min(1, 1024 / Math.max(vid.videoWidth, vid.videoHeight)), c = document.createElement('canvas');
    c.width = Math.round(vid.videoWidth * k); c.height = Math.round(vid.videoHeight * k);
    c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height);
    A.shot = { canvas: c, at: new Date().toISOString(), gps: gpsNow() };
    closeCamera(); openConfirm();
  }
  /** Stamp name, venue, time and GPS on the photo, then JPEG ≤ ~200 KB. */
  function stamped(v) {
    const src = A.shot.canvas, c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const x = c.getContext('2d'); x.drawImage(src, 0, 0);
    const g = A.shot.gps, lines = [A.data.dc.name + ' · ' + (A.kit === 'NONE' ? (isInt() && !isSup() ? 'internal' : 'supervisor') : (A.kit || '')), v.name, new Date(A.shot.at).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok' }) + ' (BKK)', g ? `${g.lat.toFixed(5)}, ${g.lng.toFixed(5)} ±${g.acc}m` : 'GPS: none'];
    const fs = Math.max(14, Math.round(c.width / 36)), pad = Math.round(fs * 0.5), h = lines.length * (fs + 4) + pad * 2;
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, c.height - h, c.width, h);
    x.fillStyle = '#fff'; x.font = `600 ${fs}px -apple-system, system-ui, "Noto Sans Thai", sans-serif`;
    lines.forEach((l, i) => x.fillText(l, pad, c.height - h + pad + fs + i * (fs + 4) - 2));
    let q = 0.7, d = c.toDataURL('image/jpeg', q);
    while (d.length > 270000 && q > 0.3) { q -= 0.1; d = c.toDataURL('image/jpeg', q); }
    return d;
  }

  // Upload the stamped photo while the person checks the confirm screen (0.7.1). Check-in then only sends its id.
  function startUpload(data) {
    if (navigator.onLine === false) { A.up = null; return; }
    const up = A.up = { data, id: null, p: null };
    up.p = APP().api('attPhoto', { uploadId: APP().uuid(), photo: data }).then(r => { if (r && r.ok) up.id = r.photoId; return up.id; }).catch(() => null);
  }
  // ---------------- confirm check-in ----------------
  // Every sheet has ✕; tapping outside also closes it unless the sheet holds typed input (EOD, reasons). onClose runs on either.
  function sheet(html, opt) {
    opt = opt || {};
    const bg = document.createElement('div'); bg.className = 'sheetbg'; bg.id = 'attSheet';
    bg.innerHTML = `<div class="sheet"><button type="button" class="sheetx" aria-label="${esc(t('cancel'))}">✕</button>${html}</div>`;
    document.body.appendChild(bg);
    const close = () => { closeSheet(); if (opt.onClose) opt.onClose(); };
    bg.querySelector('.sheetx').onclick = close;
    if (opt.tapOut !== false) bg.addEventListener('click', e => { if (e.target === bg) close(); });
    return bg;
  }
  const closeSheet = () => { const s = $('attSheet'); if (s) s.remove(); };
  function openConfirm() {
    const v = chosenVenue(); if (!v || !A.shot) return;
    const sup = isSup() || isInt();
    const kits = (sup ? ['NONE'] : []).concat(A.data.cfg.kits || []);
    if (!A.kit) A.kit = A.data.dc.kit || (sup ? 'NONE' : '');
    const s = sheet(`<h3>${esc(A.fixing ? t('fixTitle') : t('confirmIn'))}</h3>${A.fixing ? `<div class="infobox">${esc(t('fixHint'))}</div>` : ''}
      <img class="att-prev" id="attPrev" alt="">
      <div class="att-kv"><span>${esc(t('venue'))}</span><b>${esc(v.name)}</b></div>
      <div class="att-kv"><span>🕘</span><b>${esc(hm(A.shot.at))}</b>${practiceNow(v) ? ` <span class="stchip pend">${esc(t('practiceTag'))}</span>` : ''}</div>
      ${v.dist != null && v.dist > (v.radiusM || A.data.cfg.gpsRadiusM || 200) ? `<div class="warnbox">${esc(t('far', v.dist))}</div>` : ''}${!A.shot.gps ? `<div class="warnbox">${esc(t('gpsOff'))}</div>` : ''}
      <label class="f">${esc(t('kit'))}</label><select class="in" id="attKit">${kits.map(k => `<option value="${esc(k)}" ${k === A.kit ? 'selected' : ''}>${esc(k === 'NONE' ? noKitTxt() : k)}</option>`).join('')}</select>
      ${A.fixing ? '' : postBox(isSup())}
      <div class="actions"><button class="btn" id="attRetake">${esc(t('retake'))}</button><button class="btn primary" id="attGo">${esc(A.fixing ? t('save') : t('confirmIn'))}</button></div><div class="badbox hide" id="attGoErr"></div>`, { onClose: () => { A.shot = null; A.fixing = null; A.up = null; } });
    const prev = () => { $('attPrev').src = stamped(v); startUpload($('attPrev').src); };
    prev();
    $('attKit').onchange = e => { A.kit = e.target.value; prev(); };
    $('attRetake').onclick = () => { closeSheet(); startCamera(); };
    $('attGo').onclick = async () => {
      if ($('attGo').disabled) return;
      const g = A.shot.gps, body = { submissionId: APP().uuid(), sessionId: APP().uuid(), venueUuid: v.uuid, photoTime: A.shot.at, lat: g ? g.lat : null, lng: g ? g.lng : null, acc: g ? g.acc : null, kit: A.kit, photo: $('attPrev').src };
      if (A.fixing) body.replaceSessionId = A.fixing.session_id;
      body.posted = A.fixing ? !!A.fixing.posted : postPick();
      const msg = srv => msgCheckIn(body, v, srv);
      $('attRetake').disabled = true;
      const up = A.up;
      A.shot = null; A.fixing = null; A.venuePick = ''; A.up = null;
      if (up && up.data === body.photo) {   // photo already uploading since the sheet opened: wait for its id
        // 0.7.12: the group post needs the uploaded photo's link. Uploads take ~7–10 s (longer on weak signal); the old 6 s wait
        // gave up too early and the post went out without the picture. Wait up to 25 s and say what is happening.
        if (!up.id) busyBtn($('attGo'), true, t('photoUp'));
        const id = up.id || await Promise.race([up.p, new Promise(r => setTimeout(() => r(null), 25000))]);
        busyBtn($('attGo'), false);
        if (id) body.photoId = id; else logErr('post_nophoto', 'upload_slow', 'photo not uploaded in 25 s');
      }
      else logErr('post_nophoto', up ? 'photo_changed' : 'no_upload', 'no pre-upload for this photo');
      submit('checkin', body, $('attGo'), $('attGoErr'), msg);
    };
    void s;
  }
  function openFix() {
    const s = sheet(`<h3>${esc(t('fixTitle'))}</h3><div class="infobox">${esc(t('fixHint'))}</div><div id="attLoc"></div>
      <div class="actions"><button class="btn" id="attFixX">${esc(t('cancel'))}</button><button class="btn primary" id="attFixGo">📷 ${esc(t('retake'))}</button></div>`, { onClose: () => { A.fixing = null; } });
    drawLoc();
    $('attFixX').onclick = () => { A.fixing = null; closeSheet(); };
    $('attFixGo').onclick = () => { if (!chosenVenue()) { $('attVenue').classList.add('err'); return; } closeSheet(); startCamera(); };
    void s;
  }

  // ---------------- EOD ----------------
  // ---------------- 0.7.14 task + time per cycle (client rule: 1,000 cycles per task per location) ----------------
  // Names are the exact platform names; shown prettified. One box per DC EOD, one per team camera for the supervisor.
  const tkPretty = n => { const s = String(n || '').replace(/__/g, ' — ').replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
  const tkData = () => (A.data && A.data.tasks) || { list: [], byVenue: {} };
  // 0.7.15: only this location's tasks (its footage + what DCs picked there); last option opens the full list for a brand-new task.
  // A location with no history yet shows the full list.
  function tkOpts(vid, sel, all) {
    const D = tkData(), here = (D.byVenue[vid] || []).filter(x => D.list.includes(x)), rest = D.list.filter(x => !here.includes(x)).sort((a, b) => tkPretty(a).localeCompare(tkPretty(b)));
    const o = x => `<option value="${esc(x)}"${x === sel ? ' selected' : ''}>${esc(tkPretty(x))}</option>`;
    const full = all || !here.length || (sel && !here.includes(sel));
    if (!full) return `<option value="">${esc(t('tkPick'))}</option>${here.map(o).join('')}${rest.length ? `<option value="__all">${esc(t('tkShowAll'))}</option>` : ''}`;
    return `<option value="">${esc(t('tkPick'))}</option>${here.length ? `<optgroup label="${esc(t('tkHere'))}">${here.map(o).join('')}</optgroup><optgroup label="${esc(t('tkAll'))}">${rest.map(o).join('')}</optgroup>` : rest.map(o).join('')}`;
  }
  function tkRowHtml(vid, r) {
    r = r || {}; const sel = r.task || '', m = r.sec ? Math.floor(r.sec / 60) : '', sc = r.sec ? r.sec % 60 : '';
    return `<div class="tkrow" style="margin-top:6px"><div class="row" style="gap:6px;align-items:center"><select class="in" data-tsel style="flex:1;min-width:0">${tkOpts(vid, sel)}</select><button type="button" class="linkbtn" data-tdel aria-label="remove" style="padding:0 6px">✕</button></div>

      <div class="row" style="gap:6px;align-items:center;margin-top:6px;flex-wrap:nowrap"><span class="small">${esc(t('tkSec'))}</span><input class="in" data-tmin inputmode="numeric" maxlength="3" style="width:64px" value="${m}"><span class="small">${esc(t('tkMin'))}</span><input class="in" data-tsec inputmode="numeric" maxlength="2" style="width:56px" value="${sc}"><span class="small">${esc(t('tkS'))}</span></div></div>`;
  }
  /** Last tasks of this person at this location (and camera, for the supervisor) → smart fill. */
  function tkLast(vid, kit) {
    const list = tkData().list, rows = ((A.data && A.data.myTasks) || []).filter(r => r[1] === vid && (!kit || r[2] === kit) && list.includes(r[3]));
    if (!rows.length) return [];
    const d = rows[0][0];
    return rows.filter(r => r[0] === d).map(r => ({ task: r[3], sec: r[4] }));   // same order as entered
  }
  const tkHtml = (key, vid, kit, rows) => { const fill = rows || tkLast(vid, kit);   // rows: editing a sent EOD (no "filled from last time" note)
    return `<div class="tkbox" data-tkbox="${esc(key)}" data-vid="${esc(vid || '')}"><label class="f">${esc(t('tkLbl'))}</label>${fill.length && !rows ? `<div class="infobox small">ℹ️ ${esc(t('tkFill'))}</div>` : ''}
      <div data-trows>${(fill.length ? fill : [null]).map(r => tkRowHtml(vid, r)).join('')}</div>
      <div class="small muted${(tkData().byVenue[vid] || []).length ? '' : ' hide'}" data-thint style="margin-top:4px">💡 ${esc(t('tkHint'))}</div>
      <div class="row" style="gap:14px;margin-top:6px"><button type="button" class="linkbtn" data-tadd>${esc(t('tkAdd'))}</button><button type="button" class="linkbtn" data-tnew>${esc(t('tkNewT'))}</button></div>
      <div class="hide" data-tnewbox style="margin-top:6px"><div class="small muted">${esc(t('tkNewPh'))}</div><div class="row" style="gap:6px;margin-top:4px"><input class="in" data-tnewin maxlength="120" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="packing_pencil" style="flex:1;min-width:0"><button type="button" class="btn primary att-sm" data-tnewgo>${esc(t('tkNewGo'))}</button></div><div class="small hide" data-tnewmsg style="margin-top:4px"></div></div>
      <div class="errtxt hide" data-terr></div></div>`; };
  // 0.7.17: DCs type the task code as printed (no platform access). Same normalising as the server: "Cable packaging — adapter kit boxing" → cable_packaging__adapter_kit_boxing
  const tkNorm = v => String(v || '').trim().replace(/\s+[—–-]\s+/g, '__').toLowerCase().replace(/[^a-z0-9\u0E00-\u0E7F_]+/g, '_').replace(/_{3,}/g, '__').replace(/^_+|_+$/g, '').slice(0, 120);
  const tkOk = v => v.length >= 3 && /^[a-z0-9\u0E00-\u0E7F]+(_{1,2}[a-z0-9\u0E00-\u0E7F]+)*$/.test(v);
  /** A new platform task name added from the EOD: into the list, first in this location's list, picked in the first empty row. */
  function tkAdded(box, name, list) {
    const D = tkData(); if (A.data) { A.data.tasks = D; D.list = list; const vid = box.dataset.vid; D.byVenue[vid] = [name].concat((D.byVenue[vid] || []).filter(x => x !== name)); ls.set(dataKey(), A.data); }
    document.querySelectorAll('.tkbox').forEach(bx => bx.querySelectorAll('[data-tsel]').forEach(sl => { const v = sl.value; sl.innerHTML = tkOpts(bx.dataset.vid, v); sl.value = v; }));
    let row = [...box.querySelectorAll('.tkrow')].find(r => !r.querySelector('[data-tsel]').value);
    if (!row) { box.querySelector('[data-tadd]').click(); row = [...box.querySelectorAll('.tkrow')].pop(); }
    const sl = row.querySelector('[data-tsel]'); sl.value = name; sl.classList.remove('err');
    const m = row.querySelector('[data-tmin]'); setTimeout(() => { try { m.focus(); } catch (e) { } }, 50);
  }
  function tkBind(box) {
    const err = () => box.querySelector('[data-terr]').classList.add('hide');
    const bindRow = row => {
      const sel = row.querySelector('[data-tsel]');
      sel.onchange = () => { sel.classList.remove('err'); err(); if (sel.value === '__all') { sel.innerHTML = tkOpts(box.dataset.vid, '', true); sel.value = ''; setTimeout(() => { try { sel.focus(); sel.showPicker && sel.showPicker(); } catch (e) { } }, 50); } };
      row.querySelectorAll('input').forEach(i => i.addEventListener('input', () => { row.querySelectorAll('input').forEach(x => x.classList.remove('err')); err(); i.value = i.value.replace(/\D/g, ''); }));
      row.querySelector('[data-tdel]').onclick = () => { const rows = box.querySelectorAll('.tkrow'); if (rows.length > 1) row.remove(); else { sel.value = ''; row.querySelector('[data-tmin]').value = ''; row.querySelector('[data-tsec]').value = ''; } };
    };
    box.querySelectorAll('.tkrow').forEach(bindRow);
    const nb = box.querySelector('[data-tnewbox]'), ni = box.querySelector('[data-tnewin]'), nm = box.querySelector('[data-tnewmsg]'), ng = box.querySelector('[data-tnewgo]');
    const say = (txt, bad) => { nm.textContent = txt; nm.className = 'small ' + (bad ? 'errtxt' : 'muted'); };
    box.querySelector('[data-tnew]').onclick = () => { nb.classList.toggle('hide'); if (!nb.classList.contains('hide')) ni.focus(); };
    ni.oninput = () => { ni.classList.remove('err'); const v = tkNorm(ni.value); if (v && v !== ni.value.trim()) say(t('tkWill', v), false); else nm.classList.add('hide'); };
    ng.onclick = async () => {
      const v = tkNorm(ni.value);
      if (!tkOk(v)) { ni.classList.add('err'); say(t('tkNewBad'), true); return; }
      busyBtn(ng, true);
      const r = await APP().api('attTaskAdd', { submissionId: APP().uuid(), task: v });
      busyBtn(ng, false);
      if (!r.ok) { say(APP().errText(r), true); return; }
      ni.value = ''; nb.classList.add('hide'); tkAdded(box, v, r.tasks); err();
    };
    box.querySelector('[data-tadd]').onclick = () => { if (box.querySelectorAll('.tkrow').length >= 10) return; const w = document.createElement('div'); w.innerHTML = tkRowHtml(box.dataset.vid, null); const row = w.firstElementChild; box.querySelector('[data-trows]').appendChild(row); bindRow(row); };
  }
  /** -> [{ task, sec }] or null (marks what is missing). Empty rows are skipped; at least one row needed. */
  function tkRead(box) {
    const out = []; let bad = '';
    box.querySelectorAll('.tkrow').forEach(row => {
      const sel = row.querySelector('[data-tsel]'), mi = row.querySelector('[data-tmin]'), si = row.querySelector('[data-tsec]');
      const v = sel.value, m = parseInt(mi.value, 10) || 0, sc = parseInt(si.value, 10) || 0, sec = m * 60 + sc;
      const blank = !v && !mi.value && !si.value; if (blank) return;
      if (!v) { sel.classList.add('err'); bad = bad || 'tkNeed'; return; }
      if (sec < 1 || sc > 59 || sec > 7200) { mi.classList.add('err'); si.classList.add('err'); bad = bad || 'tkNeedSec'; return; }
      out.push({ task: v, sec });
    });
    if (!out.length && !bad) { bad = 'tkNeed'; const s0 = box.querySelector('[data-tsel]'); if (s0) s0.classList.add('err'); }
    const e = box.querySelector('[data-terr]'); e.textContent = bad ? t(bad) : ''; e.classList.toggle('hide', !bad);
    return bad ? null : out;
  }
  const tkCopy = (from, to) => { to.querySelector('[data-trows]').innerHTML = [...from.querySelectorAll('.tkrow')].map(r => { const sel = r.querySelector('[data-tsel]').value; const m = parseInt(r.querySelector('[data-tmin]').value, 10) || 0, sc = parseInt(r.querySelector('[data-tsec]').value, 10) || 0;
    return tkRowHtml(to.dataset.vid, { task: sel, sec: m * 60 + sc }); }).join(''); tkBind(to); };
  /** Internal staff / leads: add an exact platform task name (pasted). */
  function drawTaskAdd(el) {
    if (!el) return;
    el.innerHTML = `<div class="small muted">${esc(t('tkNewPh'))}</div><div class="row" style="gap:6px;margin-top:6px"><input class="in" id="tkNew" maxlength="120" autocapitalize="off" autocorrect="off" spellcheck="false" style="flex:1;min-width:0"><button class="btn primary att-sm" id="tkNewGo">${esc(t('tkNewGo'))}</button></div><div class="small hide" id="tkNewMsg" style="margin-top:4px"></div>`;
    const inp = $('tkNew'), msg = $('tkNewMsg'), say = (txt, bad) => { msg.textContent = txt; msg.className = 'small ' + (bad ? 'errtxt' : 'muted'); };
    inp.oninput = () => { inp.classList.remove('err'); const v = tkNorm(inp.value); if (v && v !== inp.value.trim()) say(t('tkWill', v), false); else msg.classList.add('hide'); };
    $('tkNewGo').onclick = async () => {
      const v = tkNorm(inp.value);
      if (!tkOk(v)) { inp.classList.add('err'); say(t('tkNewBad'), true); return; }
      busyBtn($('tkNewGo'), true);
      const r = await APP().api('attTaskAdd', { submissionId: APP().uuid(), task: v });
      busyBtn($('tkNewGo'), false);
      if (!r.ok) { say(APP().errText(r), true); return; }
      if (A.data && A.data.tasks) { A.data.tasks.list = r.tasks; ls.set(dataKey(), A.data); }
      if (A.lead) A.lead.taskList = r.tasks;
      inp.value = ''; say(r.added ? '✅ ' + t('tkNewOk') : t('tkNewDup'), false);
    };
  }

  // ---------------- supervisor EOD: hours per team camera (Settings → supKits) ----------------
  const camId = k => 'c' + String(k).replace(/[^A-Za-z0-9]/g, '');
  // 0.7.13: rooms of one building that count as separate locations (Settings → supRooms). Shown only when checked in at one of them.
  const roomsAt = vid => { const rs = (A.data.cfg && A.data.cfg.supRooms) || []; return rs.length > 1 && rs.some(r => r.id === vid) ? rs : []; };
  const roomOf = (rs, kit) => rs.find(r => (r.kits || []).includes(kit)) || rs[0];
  const kitRange = ks => { const n = ks.map(k => +String(k).replace(/\D/g, '')); return ks.length > 2 && n.every((x, i) => !i || x === n[i - 1] + 1) ? ks[0] + '–' + String(ks[ks.length - 1]).slice(-2) : ks.join(', '); };
  function camBlock(vid) {
    const kits = (A.data.cfg && A.data.cfg.supKits) || [], rooms = roomsAt(vid);
    return `<label class="f">${esc(t('camTeam'))}</label><div class="small muted">${esc(t('camHint'))}</div>${rooms.filter(r => (r.kits || []).length).map(r => `<div class="small muted">${esc(t('roomHint', kitRange(r.kits), r.label))}</div>`).join('')}
      <div id="eCams">${kits.map(k => { const id = camId(k); return `<div class="camrow" data-kit="${esc(k)}"><label class="camhd"><input type="checkbox" data-cuse> <b>${esc(k)}</b><span class="small muted" id="${id}S"></span></label>
        <div class="cambody hide">${hmPicker(id, null)}
          ${rooms.length ? `<div class="row" style="gap:8px;margin-top:6px"><span class="small">${esc(t('room'))}</span><div class="seg sm" data-croom style="min-width:110px">${rooms.map(r => `<button type="button" data-r="${esc(r.id)}" data-l="${esc(r.label)}" class="${roomOf(rooms, k).id === r.id ? 'on' : ''}">${esc(r.label)}</button>`).join('')}</div></div>` : ''}
          <div class="row" style="gap:8px;align-items:center;margin-top:6px"><span class="small">SD</span><div class="stepper sm"><button type="button" data-csd="-1">−</button><input class="in" data-csdv inputmode="numeric" value="1"><button type="button" data-csd="1">+</button></div>
          <div class="seg sm" data-ccond><button type="button" class="on" data-c="ok">${esc(t('kitOk'))}</button><button type="button" data-c="damaged">${esc(t('kitBad'))}</button></div></div>
          <input class="in hide" data-cnote maxlength="200" placeholder="${esc(t('kitNote'))}" style="margin-top:6px">${tkHtml(k, (rooms.length ? roomOf(rooms, k).id : vid), k)}</div></div>`; }).join('')}</div>
      <div class="row" style="justify-content:space-between;margin-top:6px"><button type="button" class="linkbtn" id="camCopy">${esc(t('camCopy'))}</button><span class="small" id="camTot"></span></div><div class="small" id="camRooms" style="text-align:right"></div>
      <div class="errtxt hide" id="camErr">${esc(t('camNone'))}</div>`;
  }
  function camTotal() {
    let n = 0, h = 0;
    document.querySelectorAll('.camrow').forEach(r => { if (!r.querySelector('[data-cuse]').checked) return; n++; const v = hmRead(camId(r.dataset.kit), true); h += v || 0; });
    $('camTot').textContent = n ? t('camTot', n, fmtHM(Math.round(h * 100) / 100)) : '';
    const by = {}; document.querySelectorAll('.camrow').forEach(r => { const b = r.querySelector('[data-croom] .on'); if (b && r.querySelector('[data-cuse]').checked) by[b.dataset.l] = (by[b.dataset.l] || 0) + 1; });
    $('camRooms').textContent = Object.keys(by).sort().map(l => t('roomTot', l, by[l])).join(' · ');
  }
  function camBind() {
    document.querySelectorAll('.camrow').forEach(r => {
      const id = camId(r.dataset.kit), use = r.querySelector('[data-cuse]'), body = r.querySelector('.cambody'), note = r.querySelector('[data-cnote]');
      hmBind(id);
      const upd = () => { const v = hmRead(id, true); $(id + 'S').textContent = use.checked && v != null ? ' · ' + fmtHM(v) : ''; camTotal(); };
      $(id + 'H').addEventListener('change', upd); $(id + 'M').addEventListener('change', upd);
      note.oninput = () => note.classList.remove('err');
      use.onchange = () => { body.classList.toggle('hide', !use.checked); r.classList.toggle('on', use.checked); $('camErr').classList.add('hide'); upd(); };
      r.querySelectorAll('[data-croom] button').forEach(b => b.onclick = () => { r.querySelectorAll('[data-croom] button').forEach(x => x.classList.toggle('on', x === b)); camTotal(); const tb = r.querySelector('.tkbox'); tb.dataset.vid = b.dataset.r; tb.querySelectorAll('[data-tsel]').forEach(s => { const v = s.value; s.innerHTML = tkOpts(b.dataset.r, v); }); });
      tkBind(r.querySelector('.tkbox'));
      r.querySelectorAll('[data-csd]').forEach(b => b.onclick = () => { const i = r.querySelector('[data-csdv]'); i.value = Math.max(0, Math.min(30, (parseInt(i.value, 10) || 0) + +b.dataset.csd)); });
      r.querySelectorAll('[data-ccond] button').forEach(b => b.onclick = () => { r.querySelectorAll('[data-ccond] button').forEach(x => x.classList.toggle('on', x === b)); note.classList.toggle('hide', b.dataset.c !== 'damaged'); });
    });
    // same hours / SD for every ticked camera as the first ticked one (common: whole team on one shift)
    $('camCopy').onclick = () => {
      const rows = [...document.querySelectorAll('.camrow')].filter(r => r.querySelector('[data-cuse]').checked); if (rows.length < 2) return;
      const src = camId(rows[0].dataset.kit), H = $(src + 'H').value, M = $(src + 'M').value, sd = rows[0].querySelector('[data-csdv]').value;
      rows.slice(1).forEach(r => { const id = camId(r.dataset.kit); $(id + 'H').value = H; $(id + 'M').value = M; r.querySelector('[data-csdv]').value = sd; $(id + 'H').dispatchEvent(new Event('change')); tkCopy(rows[0].querySelector('.tkbox'), r.querySelector('.tkbox')); });
    };
  }
  /** -> [{ kit, room?, filmedHours, sdCards, kitCondition, kitNote }] or null (shows what is missing). */
  function camRead() {
    const out = []; let bad = false;
    document.querySelectorAll('.camrow').forEach(r => {
      if (!r.querySelector('[data-cuse]').checked) return;
      const id = camId(r.dataset.kit), h = hmRead(id), cond = r.querySelector('[data-ccond] .on').dataset.c, note = r.querySelector('[data-cnote]'), nv = note.value.trim();
      note.classList.toggle('err', cond === 'damaged' && !nv);
      const cy = tkRead(r.querySelector('.tkbox'));
      if (h == null || (cond === 'damaged' && !nv) || !cy) bad = true;
      const rm = r.querySelector('[data-croom] .on');
      out.push({ kit: r.dataset.kit, ...(rm ? { room: rm.dataset.r } : {}), cycles: cy || [], filmedHours: h, sdCards: parseInt(r.querySelector('[data-csdv]').value, 10) || 0, kitCondition: cond, kitNote: cond === 'damaged' ? nv : '' });
    });
    $('camErr').classList.toggle('hide', !!out.length);
    if (!out.length || bad) { const f = document.querySelector('.camrow .err, .camrow .errtxt:not(.hide), #camErr:not(.hide)'); if (f) f.scrollIntoView({ block: 'center', behavior: 'smooth' }); return null; }
    return out;
  }
  function openEod(op, ed) {   // ed: the sent EOD being fixed (0.7.19)
    const v = (A.data.venues || []).find(x => x.uuid === op.venue_uuid) || {};
    const edIss = ed ? String(ed.issues || '').split('\n⏳') : null, edShort = edIss && edIss.length > 1 ? '\n⏳' + edIss.slice(1).join('\n⏳') : '';
    const vid = v.id || op.venue_id || '';
    const prev = { me: tkLast(vid, '') }; ((A.data.cfg && A.data.cfg.supKits) || []).forEach(k => { const rs = roomsAt(v.id); prev[k] = tkLast(rs.length ? roomOf(rs, k).id : v.id, k); });
    const E = { cond: 'ok', sd: 0 }, nk = op.kit === 'NONE', nc = nk && isInt() && !isSup();   // no camera: no hours / SD / kit questions; supervisor reports team cameras, internal staff nothing
    sheet(`<h3>${esc(ed ? t('eeTitle') : t('eodTitle'))} · ${esc(v.name || op.venue_name)}</h3>${ed ? `<div class="infobox small">${esc(t('eeLeft', ed.edits_left))} · ${esc(t('eeBtn').replace(/^✏️ \S+ \S+ /, ''))}</div>` : ''}
      <div class="${nk ? 'hide' : ''}"><label class="f">${esc(t('hours'))}</label>${hmPicker('eH', ed && !nk ? ed.filmed_hours : null)}</div>
      <div id="eWeek" class="small muted hide" style="margin-top:4px"></div>
      <div id="eShort" class="hide"><div class="badbox hide" id="eStreak"></div>
        <label class="f">${esc(t('nextQ'))}</label><div class="seg" id="eNext"><button type="button" data-n="yes">${esc(t('nextYes'))}</button><button type="button" data-n="no">${esc(t('nextNo'))}</button></div><div class="errtxt hide" id="eNextErr">${esc(t('pickOne'))}</div>
        <div id="eWhy" class="hide"><label class="f">${esc(t('whyChips'))}</label><div class="row" id="eChips" style="flex-wrap:wrap;gap:6px">${T.th.chips.map((c, i) => `<button type="button" class="pill" data-ch="${esc(c)}">${esc(t('chips')[i])}</button>`).join('')}</div><div class="errtxt hide" id="eChipErr">${esc(t('whyChipErr'))}</div>
          <label class="f">${esc(t('whyTxt'))}</label><textarea class="in" id="eWhyTxt" maxlength="400" placeholder="${esc(t('min20Ph'))}"></textarea><div class="errtxt hide" id="eWhyErr">${esc(t('min20'))}</div></div></div>
      ${nk && !nc ? camBlock(v.id) : ''}
      ${nk ? '' : `<div id="eTk">${tkHtml('me', vid, '', ed ? (ed.cycles || []).map(c => ({ task: c.task, sec: c.sec })) : null)}</div>`}
      <div class="${nk ? 'hide' : ''}"><label class="f">${esc(t('sd'))}</label><div class="stepper"><button type="button" data-sd="-1">−</button><input class="in" id="eSd" inputmode="numeric" value="0"><button type="button" data-sd="1">+</button></div>
      <label class="f">${esc(t('kitCond'))}</label><div class="seg" id="eCond"><button type="button" class="on" data-c="ok">${esc(t('kitOk'))}</button><button type="button" data-c="damaged">${esc(t('kitBad'))}</button></div></div>
      <div id="eNoteBox" class="hide"><label class="f">${esc(t('kitNote'))}</label><textarea class="in" id="eNote" maxlength="400"></textarea><div class="errtxt hide" id="eNoteErr">${esc(t('req'))}</div></div>
      <label class="f">${esc(t('issues'))}</label><button type="button" class="pill hide" id="eNoIss" style="margin-bottom:6px">${esc(t('noIss'))}</button><textarea class="in" id="eIssues" maxlength="500" placeholder="${esc(t('min20Ph'))}"></textarea><div class="errtxt hide" id="eIssErr">${esc(t('min20'))}</div>
      ${postBox(ed ? ed.posted : (op.posted || isSup()))}
      <div class="actions"><button class="btn" id="eX">${esc(t('cancel'))}</button><button class="btn primary" id="eGo">${esc(ed ? t('eeSave') : t('sendEod'))}</button></div><div class="badbox hide" id="eErr"></div>`, { tapOut: false });
    hmBind('eH'); if (nk && !nc) camBind(); if (!nk) tkBind($('eTk').firstElementChild);
    if (ed) eeFill(ed, nk && !nc, E, edIss[0]);
    const kOn = !nk && !isInt() && op.mode !== 'practice' && !ed;   // editing: no short-day questions again (the first answer stays)   // target / streak / week: DCs with their own camera only
    const kNow = () => kpi(op, nk ? null : hmRead('eH', true));
    const refresh = () => {
      const h = nk ? null : hmRead('eH', true), k = kNow(), short = kOn && h != null && k.total < DAY_H;
      $('eWeek').classList.toggle('hide', !kOn || h == null); if (kOn && h != null) $('eWeek').textContent = t('weekNow', r1(k.week), WEEK_H);
      $('eShort').classList.toggle('hide', !short);
      $('eWhy').classList.toggle('hide', !short || E.next !== 'no');
      const st = short && E.next !== 'yes' && k.shortRun >= 1;
      $('eStreak').classList.toggle('hide', !st);
      if (st) $('eStreak').innerHTML = `<b>${esc(t('streakWarn', k.shortRun + 1))}</b><br>${esc(k.shortDays.concat([[op.work_date || bkkDate(Date.now()), k.total]]).map(([d, v]) => dShort(d) + ' ' + v.toFixed(1)).join(' · '))} ${esc(t('hrs'))}<br>${esc(t('streakBody'))}`;
      const canNo = !kOn || (h != null && k.total >= DAY_H);
      $('eNoIss').classList.toggle('hide', !canNo);
      if (!canNo && E.noIss) { E.noIss = false; $('eNoIss').classList.remove('on'); $('eIssues').disabled = false; $('eIssues').value = ''; }
    };
    E.chips = [];
    if (!nk) { $('eHH').addEventListener('change', refresh); $('eHM').addEventListener('change', refresh); }
    document.querySelectorAll('#eNext button').forEach(b => b.onclick = () => { E.next = b.dataset.n; document.querySelectorAll('#eNext button').forEach(x => x.classList.toggle('on', x === b)); $('eNext').classList.remove('err'); $('eNextErr').classList.add('hide'); refresh(); });
    document.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { const c = b.dataset.ch, i = E.chips.indexOf(c); if (i >= 0) E.chips.splice(i, 1); else E.chips.push(c); b.classList.toggle('on', i < 0); $('eChipErr').classList.add('hide'); });
    $('eNoIss').onclick = () => { E.noIss = !E.noIss; $('eNoIss').classList.toggle('on', E.noIss); $('eIssues').disabled = E.noIss; $('eIssues').value = E.noIss ? T.th.noIss : ''; $('eIssues').classList.remove('err'); $('eIssErr').classList.add('hide'); };
    $('eIssues').oninput = () => { $('eIssues').classList.remove('err'); $('eIssErr').classList.add('hide'); };
    $('eWhyTxt').oninput = () => { $('eWhyTxt').classList.remove('err'); $('eWhyErr').classList.add('hide'); };
    refresh();
    $('eNote').oninput = () => { $('eNote').classList.remove('err'); $('eNoteErr').classList.add('hide'); };
    document.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => { const cur = parseInt($('eSd').value, 10) || 0; $('eSd').value = Math.max(0, Math.min(30, cur + +b.dataset.sd)); });
    document.querySelectorAll('#eCond button').forEach(b => b.onclick = () => { E.cond = b.dataset.c; document.querySelectorAll('#eCond button').forEach(x => x.classList.toggle('on', x === b)); $('eNoteBox').classList.toggle('hide', E.cond !== 'damaged'); });
    $('eX').onclick = closeSheet;
    $('eGo').onclick = () => {
      if ($('eGo').disabled) return;
      const hrs = nk ? 0 : hmRead('eH'), badH = hrs == null;
      const note = $('eNote').value.trim(), badN = E.cond === 'damaged' && !note;
      $('eNote').classList.toggle('err', badN); $('eNoteErr').classList.toggle('hide', !badN);
      const cams = nk && !nc ? camRead() : null, cy = nk ? [] : tkRead($('eTk').firstElementChild);
      const desc = E.noIss ? T.th.noIss : $('eIssues').value.trim(), badI = !E.noIss && desc.length < 20;
      $('eIssues').classList.toggle('err', badI); $('eIssErr').classList.toggle('hide', !badI);
      const k = kNow(), short = kOn && !badH && k.total < DAY_H, why = $('eWhyTxt').value.trim();
      const badNext = short && !E.next, badCh = short && E.next === 'no' && !E.chips.length, badW = short && E.next === 'no' && why.length < 20;
      $('eNext').classList.toggle('err', badNext); $('eNextErr').classList.toggle('hide', !badNext);
      $('eChipErr').classList.toggle('hide', !badCh); $('eWhyTxt').classList.toggle('err', badW); $('eWhyErr').classList.toggle('hide', !badW);
      if (badH || badN || (nk && !nc && !cams) || !cy || badI || badNext || badCh || badW) { const f = document.querySelector('#attSheet .err, #attSheet .errtxt:not(.hide)'); if (f) f.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      const shortWhy = short && E.next === 'no' ? E.chips.join(' · ') + ' — ' + why : '';
      const g = gpsNow();
      const body = { submissionId: APP().uuid(), sessionId: op.session_id, submitTime: new Date().toISOString(), lat: g ? g.lat : null, lng: g ? g.lng : null, acc: g ? g.acc : null,
        filmedHours: hrs, cycles: cy, tasks: cy.map(c => c.task), tasksOther: '', sdCards: parseInt($('eSd').value, 10) || 0, kitCondition: E.cond, kitNote: note, issues: desc + (shortWhy ? '\n⏳ ไม่ถึง 5 ชม.: ' + shortWhy : ''),
        issueDesc: desc, shortWhy, kpi: kOn ? { week: r1(k.week), fire: k.fire } : null };
      if (cams) Object.assign(body, { cameras: cams, filmedHours: Math.round(cams.reduce((a, c) => a + c.filmedHours, 0) * 100) / 100, sdCards: cams.reduce((a, c) => a + c.sdCards, 0),
        kitCondition: cams.some(c => c.kitCondition === 'damaged') ? 'damaged' : 'ok', kitNote: cams.filter(c => c.kitCondition === 'damaged').map(c => c.kit + ': ' + c.kitNote).join(' · ') });
      body.posted = postPick();
      if (ed) { body.issues = desc + edShort; eeSend(op, ed, body); return; }
      $('eX').disabled = true;
      submit('eod', body, $('eGo'), $('eErr'), srv => msgEod(body, op, srv, prev));
    };
  }

  // ---------------- 0.7.19 fix own EOD ----------------
  function eeFill(ed, sup, E, desc) {
    $('eSd').value = ed.sd_cards || 0;
    if (ed.kit_condition === 'damaged') { E.cond = 'damaged'; document.querySelectorAll('#eCond button').forEach(x => x.classList.toggle('on', x.dataset.c === 'damaged')); $('eNoteBox').classList.remove('hide'); $('eNote').value = ed.kit_note || ''; }
    if (desc === T.th.noIss) { E.noIss = true; $('eNoIss').classList.add('on'); $('eIssues').value = T.th.noIss; $('eIssues').disabled = true; } else $('eIssues').value = desc || '';
    if (!sup) return;
    (ed.cams || []).forEach(c => {
      const r = document.querySelector(`.camrow[data-kit="${c.kit}"]`); if (!r) return;
      const use = r.querySelector('[data-cuse]'); if (!use.checked) use.click();
      const id = camId(c.kit), hh = Math.floor(c.hrs + 1e-9), mm = Math.round((c.hrs - hh) * 60 / 5) * 5;
      $(id + 'H').value = String(hh); $(id + 'M').value = String(Math.min(55, mm)); $(id + 'H').dispatchEvent(new Event('change'));
      r.querySelector('[data-csdv]').value = c.sd;
      const rb = r.querySelector(`[data-croom] button[data-r="${c.venue_id}"]`); if (rb && !rb.classList.contains('on')) rb.click();
      if (c.cond === 'damaged') { const b = r.querySelector('[data-ccond] [data-c="damaged"]'); if (b) b.click(); r.querySelector('[data-cnote]').value = c.note || ''; }
      const box = r.querySelector('.tkbox'), rows = (ed.cycles || []).filter(x => x.kit === c.kit);
      if (rows.length) { box.querySelector('[data-trows]').innerHTML = rows.map(x => tkRowHtml(box.dataset.vid, { task: x.task, sec: x.sec })).join(''); box.querySelectorAll('.infobox').forEach(x => x.remove()); tkBind(box); }
    });
    camTotal();
  }
  /** Lines for the group: only what changed. */
  function eeDiff(ed, body, kitOf) {
    const L = [], cyTxt = (a, b) => a < 60 && b < 60 ? `${a} → ${b} วินาที/รอบ` : `${thCy(a)} → ${thCy(b)}/รอบ`;
    const cyDiff = (pre, olds, news) => {
      news.forEach(c => { const o = olds.find(x => x.task === c.task); if (!o) L.push(`• ${pre}➕ ${tkPretty(c.task)} · ${thCy(c.sec)}/รอบ`); else if (o.sec !== c.sec) L.push(`• ${pre}${tkPretty(c.task)}: ${cyTxt(o.sec, c.sec)}`); });
      olds.forEach(o => { if (!news.find(c => c.task === o.task)) L.push(`• ${pre}➖ ${tkPretty(o.task)}`); });
    };
    const one = (pre, a, b) => {
      if (Math.abs((a.hrs || 0) - (b.hrs || 0)) > 0.001) L.push(`• ${pre}ชั่วโมงที่รายงาน: ${thHM(a.hrs || 0)} → ${thHM(b.hrs || 0)}`);
      if ((a.sd || 0) !== (b.sd || 0)) L.push(`• ${pre}จำนวน SD Card: ${a.sd || 0} → ${b.sd || 0} ใบ`);
      if ((a.cond || 'ok') !== (b.cond || 'ok') || (b.cond === 'damaged' && (a.note || '') !== (b.note || ''))) L.push(`• ${pre}สภาพอุปกรณ์: ${b.cond === 'damaged' ? 'ชำรุด – ' + b.note : 'ปกติ'}`);
    };
    if (body.cameras) {
      const olds = ed.cams || [];
      body.cameras.forEach(c => { const o = olds.find(x => x.kit === c.kit), cy = c.cycles || [], ocy = (ed.cycles || []).filter(x => x.kit === c.kit);
        if (!o) { L.push(`• ➕ ${c.kit} ${thHM(c.filmedHours)} · SD ${c.sdCards}`); cy.forEach(x => L.push(`   ↳ ${tkPretty(x.task)} · ${thCy(x.sec)}/รอบ`)); return; }
        one(c.kit + ' ', o, { hrs: c.filmedHours, sd: c.sdCards, cond: c.kitCondition, note: c.kitNote }); cyDiff(c.kit + ' ', ocy, cy); });
      olds.forEach(o => { if (!body.cameras.find(c => c.kit === o.kit)) L.push(`• ➖ ${o.kit}`); });
    } else {
      one('', { hrs: Number(ed.filmed_hours) || 0, sd: Number(ed.sd_cards) || 0, cond: ed.kit_condition, note: ed.kit_note }, { hrs: body.filmedHours, sd: body.sdCards, cond: body.kitCondition, note: body.kitNote });
      cyDiff('', (ed.cycles || []).map(c => ({ task: c.task, sec: c.sec })), body.cycles || []);
    }
    if (String(ed.issues || '') !== String(body.issues || '')) L.push(`• 📝 ปัญหาที่พบ: ${body.issueDesc}`);
    return L;
  }
  async function eeSend(op, ed, body) {
    const lines = eeDiff(ed, body);
    if (!lines.length) { $('eErr').textContent = t('eeSame'); $('eErr').classList.remove('hide'); return; }
    busyBtn($('eGo'), true); $('eX').disabled = true;
    const r = await APP().api('attEodEdit', Object.assign({}, body, { eodId: ed.eod_id, clientVersion: APP().version }));
    busyBtn($('eGo'), false); $('eX').disabled = false;
    if (!r.ok) { $('eErr').textContent = APP().errText(r); $('eErr').classList.remove('hide'); return; }
    A.data.sessions = (A.data.sessions || []).map(s => s.session_id === r.session.session_id ? r.session : s); ls.set(dataKey(), A.data);
    const v = (A.data.venues || []).find(x => x.uuid === op.venue_uuid) || { name: op.venue_name };
    const text = isInt() && !body.posted ? null : [`✏️ แจ้งการแก้ไข EOD · ${(A.data.dc && A.data.dc.name) || ''} · ${v.name || op.venue_name}`, `🕒 แก้ไขครั้งที่ ${r.edit}/${r.edit + r.edits_left} · ${hm(r.edited_at)} น.`].concat(lines).join('\n');
    closeSheet();
    const posted = text ? await postOnly(text, null) : false;
    showDone(t('eeDone') + (text && !posted ? ' · ' + t('sentNoPost') : ''), !!(text && !posted));
    setTimeout(() => { const x = $('attDone'); if (x) x.remove(); render(); }, 1800);
  }

  // ---------------- outbox ----------------
  function enqueue(kind, body) {
    const it = { id: body.submissionId, kind, body, state: 'pending', tries: 0, at: Date.now() };
    const done = new Promise(res => { A.waiters = A.waiters || {}; A.waiters[it.id] = res; });
    const l = outbox(); l.push(it);
    if (!obSet(l)) {   // phone storage full: keep it in memory and send now; tell the DC not to close the app
      A.mem = (A.mem || []).concat([it]);
      APP().banner(t('stSending') + ' · ' + (APP().S.lang === 'th' ? 'พื้นที่ในเครื่องเต็ม กรุณาอย่าปิดแอปจนกว่าจะส่งเสร็จ' : 'Phone storage is full. Keep the app open until it is sent.'), 'warn');
      sendMem(); return done;
    }
    APP().renderTabs();
    flush();
    return done;
  }
  function settle(id, res) { const w = A.waiters && A.waiters[id]; if (w) { delete A.waiters[id]; w(res); return true; } return false; }
  const FINAL = ['invalid', 'bad_request', 'not_linked', 'no_consent', 'open_session', 'forbidden', 'not_found', 'setup'];
  async function flush() {
    if (A.flushing) return; A.flushing = true;
    try {
      for (;;) {
        const l = outbox(), it = l.find(x => x.state !== 'failed');
        if (!it) break;
        const blocked = it.kind === 'eod' && l.some(x => x.kind === 'checkin' && x.body.sessionId === it.body.sessionId && x.state === 'failed');
        if (blocked) { setState(it.id, { state: 'failed', err: t('stFailed') }); settle(it.id, { final: true, err: t('stFailed') }); continue; }
        setState(it.id, { state: 'sending' }); if (APP().S.view === 'work') renderSoft();
        const body = Object.assign({}, it.body, { sentTime: new Date().toISOString(), clientVersion: APP().version });
        if (body.photoId) delete body.photo;   // photo already on the server
        const r = await APP().api(it.kind === 'checkin' ? 'attCheckIn' : 'attEod', body);
        if (r.ok) {
          obSet(outbox().filter(x => x.id !== it.id));
          if (A.data) {
            const ss = A.data.sessions = (A.data.sessions || []).filter(s => s.session_id !== r.session.session_id);
            if (it.body.replaceSessionId) A.data.sessions = ss.filter(s => s.session_id !== it.body.replaceSessionId);
            A.data.sessions.unshift(r.session); ls.set(dataKey(), A.data);
          }
          if (!settle(it.id, { ok: true, session: r.session }) && it.post && APP().canPost()) { try { await APP().liff().sendMessages([{ type: 'text', text: it.post.slice(0, 4900) }]); } catch (e) { } }
          continue;
        }
        if (r.code === 'photo_missing' && it.body.photoId) {   // pre-upload expired or failed: send the photo itself
          const l2 = outbox().map(x => { if (x.id === it.id) delete x.body.photoId; return x; }); obSet(l2); continue;
        }
        if (FINAL.includes(r.code) && !(r.code === 'not_found' && it.kind === 'eod' && (it.tries || 0) < 3)) {
          setState(it.id, { state: 'failed', err: APP().errText(r) });
          settle(it.id, { final: true, err: APP().errText(r) });
          if (r.code === 'open_session') load(true);
          continue;
        }
        setState(it.id, { state: 'pending', tries: (it.tries || 0) + 1 });   // network / busy / server / reauth: keep and try later
        settle(it.id, { pending: true });
        break;
      }
    } finally { A.flushing = false; try { APP().renderTabs(); } catch (e) { } if (APP().S.view === 'work') renderSoft(); }
  }
  async function sendMem() {
    while (A.mem && A.mem.length) {
      const it = A.mem[0], r = await APP().api(it.kind === 'checkin' ? 'attCheckIn' : 'attEod', Object.assign({}, it.body, { sentTime: new Date().toISOString(), clientVersion: APP().version }));
      if (r.ok) { A.mem.shift(); if (A.data) { A.data.sessions = (A.data.sessions || []).filter(s => s.session_id !== r.session.session_id); A.data.sessions.unshift(r.session); } APP().banner('✅ ' + t('stSent'), 'ok'); renderSoft(); continue; }
      if (FINAL.includes(r.code)) { A.mem.shift(); alert(APP().errText(r)); continue; }
      await new Promise(res => setTimeout(res, 5000));
    }
  }
  function setState(id, patch) { obSet(outbox().map(x => x.id === id ? Object.assign(x, patch) : x)); }
  /** 0.7.11: background redraws (data arrived, outbox sent) wait while someone is typing or has a picker open, and keep the scroll position. */
  function calm(fn) {
    const a = document.activeElement, main = $('main');
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && main && main.contains(a)) {
      if (!a._calm) { a._calm = 1; a.addEventListener('blur', () => { a._calm = 0; setTimeout(() => calm(fn), 0); }, { once: true }); }
      return;
    }
    const y = main ? main.scrollTop : 0; fn(); if (main && Math.abs(main.scrollTop - y) > 2) main.scrollTop = y;
  }
  /** Redraw without losing an open sheet or the camera. */
  function renderSoft() { if (!$('attSheet') && !$('attCam') && !$('attDone')) calm(() => { if (!$('attSheet') && !$('attCam') && !$('attDone') && APP().S.view === 'work') render(); }); }
  function logErr(where, code, message) { const k = where + '|' + code; A.logged = A.logged || {}; if (A.logged[k]) return; A.logged[k] = 1; try { APP().api('attLogError', { where, code: String(code || ''), message: String(message || '').slice(0, 280), clientVersion: APP().version }); } catch (e) { } }

  // ---------------- lead ----------------
  // Board chip: does the review queue still have an open item (or undecided travel) for this person today? Unknown until the queue loads.
  function openToday(emp) {
    const R = A.review; if (!R) return false;
    return R.days.some(d => d.employee_id === emp && d.date === R.today && (d.items.length || qTravelOpen(d)));
  }
  async function renderLead(resync) {
    const box = $('attBody'), fetched = !A.lead || !!resync;
    if (!A.lead || resync) {
      // Lead data and the review queue load at the same time; the last board shows at once while they load.
      const lp = APP().api('attLeadData', { resync: !!resync });
      if (!A.reviewP) A.reviewP = APP().api('attReview', {}).finally(() => { setTimeout(() => { A.reviewP = null; }, 0); });
      const cached = !resync && !A.leadSeen && ls.get(leadKey(), null);   // only on the first open; later refreshes wait for fresh data
      A.leadSeen = true;
      if (cached) {
        A.lead = cached;
        lp.then(r => { if (!r.ok) return; A.lead = r; ls.set(leadKey(), r); if (A.tab === 'lead' && $('attBody') === box && box.isConnected) calm(() => { if (A.tab === 'lead' && box.isConnected && !$('attSheet')) renderLead(); }); });
      } else {
        box.innerHTML = `<div class="center pad muted">${esc(APP().t('loading'))}</div>`;
        const r = await lp; if (!r.ok) { box.innerHTML = `<div class="card badbox">${esc(APP().errText(r))}</div>`; return; }
        A.lead = r; ls.set(leadKey(), r);
      }
    }
    if (!box.isConnected || A.tab !== 'lead') return;   // user moved on while loading
    const L = A.lead, dcs = L.dcs.slice().sort((a, b) => String(a.project_id || a.employee_id).localeCompare(String(b.project_id || b.employee_id)));
    const U = APP(), isDone = d => { const ss = L.board[d.employee_id] || []; return ss.length && !ss.some(s => s.status === 'open'); };
    const linkedDcs = dcs.filter(d => d.linked), nDone = linkedDcs.filter(isDone).length, hide = U.ls.get('gv_hideDone', true) !== false;
    const board = linkedDcs.filter(d => !(hide && isDone(d))).map(d => {
      const ss = L.board[d.employee_id] || [], op = ss.find(s => s.status === 'open'), last = ss[ss.length - 1];
      const st = op ? `<span class="stchip ok">${esc(op.venue_name)} · ${esc(hm(op.photo_time))}</span>` : last ? `<span class="stchip">${esc(t('done'))} ${esc(hm(last.eod && last.eod.submit_time))}</span>` : `<span class="stchip pend">${esc(t('notIn'))}</span>`;
      const fl = openToday(d.employee_id) ? ` <span class="stchip bad">${esc(t('flagsT'))}</span>` : '';   // open review items today (acks / decisions clear it)
      const pr = ss.some(s => s.mode === 'practice') ? ` <span class="stchip pend">${esc(t('practiceTag'))}</span>` : '';
      return `<div class="att-hrow"><div><b>${esc(d.name)}</b>${d.internal ? ` <span class="stchip">${esc(t('intTag'))}</span>` : ''} <span class="small muted">${esc(d.kit === 'NONE' ? (d.internal && !d.sup ? t('noKitInt') : t('noKit')) : (d.kit || ''))}</span><div>${st}${pr}${fl}</div></div>${op ? `<button class="btn att-sm" data-close="${esc(op.session_id)}" data-who="${esc(d.name)}">${esc(t('closeFor'))}</button>` : ''}</div>`;
    }).join('');
    const tog = nDone ? `<button type="button" class="linkbtn toggle-done" id="attHideDone">${esc(hide ? t('showDone', nDone) : t('hideDone', nDone))}</button>` : '';
    const nIn = linkedDcs.filter(d => (L.board[d.employee_id] || []).some(s => s.status === 'open')).length;
    box.innerHTML = `<div id="attReview"></div>
      ${U.secHead('ltkadd', esc(t('tkNewT')))}${U.secBody('ltkadd', '<div class="card" id="attTkAdd"></div>')}
      ${U.secHead('lboard', `${esc(t('board'))} · ${esc(dLabel(L.today))}`, `${nIn}/${linkedDcs.length}`)}${U.secBody('lboard', `<div class="card">${board || `<div class="muted small">${esc(t('none'))}</div>`}${tog ? `<div style="margin-top:6px">${tog}</div>` : ''}</div>`)}
      ${U.secHead('lmanual', esc(t('manual')))}${U.secBody('lmanual', '<div class="card" id="attManual"></div>')}
      ${U.secHead('lfixe', esc(t('fixTitleE')))}${U.secBody('lfixe', '<div class="card" id="attFixE"></div>')}
      ${L.approver ? U.secHead('ltrov', esc(t('trOvTitle'))) + U.secBody('ltrov', '<div class="card" id="attTrOv"></div>') : ''}
      ${L.admin ? U.secHead('lcode', esc(t('codeTitle')), L.intCodeSet ? '· ✅' : '· ⚠️') + U.secBody('lcode', `<div class="card"><div class="small ${L.intCodeSet ? 'muted' : 'errtxt'}">${esc(L.intCodeSet ? t('codeSet') : t('codeNotSet'))}</div>
        <label class="f" for="attCodeNew">${esc(t('codeNew'))}</label><input class="in" id="attCodeNew" type="password" autocomplete="new-password" maxlength="32">
        <div class="small muted" style="margin-top:4px">${esc(t('codeHint'))}</div><button class="btn primary" id="attCodeGo" style="margin-top:8px;width:100%">${esc(t('codeSave'))}</button><div class="badbox hide" id="attCodeErr"></div></div>`) : ''}<div id="attLeadMsg"></div>`;
    const hd = $('attHideDone'); if (hd) hd.onclick = () => { U.ls.set('gv_hideDone', !hide); renderLead(); };
    drawManual(); drawTravelOverride(); drawFixEod(); drawTaskAdd($('attTkAdd'));
    const cg = $('attCodeGo'); if (cg) cg.onclick = async () => {
      const code = $('attCodeNew').value.trim(), er = $('attCodeErr');
      if (code.length < 4) { $('attCodeNew').classList.add('err'); return; }
      busyBtn(cg, true);
      const r = await U.api('attSetInternalCode', { submissionId: U.uuid(), code });
      busyBtn(cg, false);
      if (!r.ok) { er.textContent = U.errText(r); er.classList.remove('hide'); return; }
      $('attCodeNew').value = ''; A.lead.intCodeSet = true; ls.set(leadKey(), A.lead); U.toast(t('codeSaved')); renderLead();
    };
    drawReview(fetched);
    box.querySelectorAll('[data-close]').forEach(b => b.onclick = () => leadClose(b.dataset.close, b.dataset.who));
  }
  // ---------------- review queue (Phase 2): compact rows, filter chips, select many → one action ----------------
  const QF = { late: ['late'], far: ['far_first', 'far', 'unverified_first', 'gps'], hours: ['over_end', 'early_leave', 'late_eod', 'missing_eod', 'no_end_time'], absent: ['absent'],
    other: ['manual', 'clock_skew', 'offline_late', 'kit_shared', 'no_start_time'], short: ['short_day'] };
  const QSHORT = { late: ['สาย', 'Late'], far_first: ['ไกลร้าน', 'Far'], far: ['ไกลร้าน 2', 'Far 2'], unverified_first: ['GPS ไม่ได้', 'No GPS'], gps: ['GPS', 'GPS'], over_end: ['เกินเวลาเลิก', 'Over end'],
    early_leave: ['เลิกก่อน', 'Left early'], late_eod: ['EOD ดึก', 'Late EOD'], missing_eod: ['ไม่มี EOD', 'No EOD'], no_end_time: ['ไม่มีเวลาเลิก', 'No end time'], no_start_time: ['ไม่มีเวลาเริ่ม', 'No start time'],
    absent: ['ขาด', 'Absent'], short_day: ['ไม่ถึง 5 ชม.', 'Under 5 h'], manual: ['บันทึกแทน', 'Manual'], clock_skew: ['เวลาเครื่อง', 'Clock'], offline_late: ['ส่งช้า', 'Sent late'], kit_shared: ['กล้องซ้ำ', 'Shared kit'] };
  const qShort = ty => (QSHORT[ty] || [ty, ty])[APP().S.lang === 'en' ? 1 : 0];
  const qKey = d => d.employee_id + '|' + d.date;
  const qTravelOpen = d => d.travel === 'Pending';   // only days that really wait for an approver; auto 'not eligible' (late, far) can still be overridden from the row
  const qIn = (d, f) => !f || (f === 'travel' ? qTravelOpen(d) : d.items.some(it => (QF[f] || []).includes(it.type)));
  const hasFeat = f => ((APP().S.config || {}).features || []).includes(f);
  async function drawReview(fresh) {
    const el = $('attReview'); if (!el) return;
    if (!A.review || fresh) {
      if (!A.review) el.innerHTML = APP().secHead('lq', esc(t('review', '…'))) + APP().secBody('lq', `<div class="card center muted small"><div class="spin" style="width:28px;height:28px;border-width:4px"></div></div>`);
      const r = await (A.reviewP || APP().api('attReview', {}));
      if (!r.ok) { el.innerHTML = `<div class="card badbox">${esc(APP().errText(r))}</div>`; return; }
      A.review = r;
      if (A.tab === 'lead' && $('attReview') === el) return (fresh ? f => f() : calm)(() => { if (A.tab === 'lead' && el.isConnected) renderLead(); });   // after a lead's own action: redraw now   // redraw the board with the fresh queue (this calls drawReview again from cache)
    }
    A.qsel = A.qsel || new Set();
    const R = A.review, days = R.days, keys = new Set(days.map(qKey));
    [...A.qsel].forEach(k => { if (!keys.has(k)) A.qsel.delete(k); });
    if (A.qf && !days.some(d => qIn(d, A.qf))) A.qf = '';
    const shown = days.filter(d => qIn(d, A.qf)), max = A.reviewAll ? shown.length : 20;
    const trTxt = d => ({ Eligible: t('trE'), Ineligible: t('trI'), Pending: t('trP') }[d.travel] || t('trN'));
    const trCls = d => ({ Eligible: 'ok', Ineligible: 'bad', Pending: 'pend' }[d.travel] || '');
    const dShort = iso => iso === R.today ? t('today2') : dLabel(iso).replace(/^\S+\s/, '');
    const row = d => {
      const k = qKey(d), i = days.indexOf(d);
      const types = [...new Set(d.items.map(it => it.type))];
      const sum = types.slice(0, 2).map(qShort).join(' · ') + (types.length > 2 ? ` +${types.length - 2}` : '');
      const hrs = d.status === 'worked' ? (d.hoursStatus === 'final' ? `${d.net} ${esc(t('net'))}${d.ot15 || d.ot3 ? ` · OT ${d.ot15 || d.ot3}` : ''}` : esc(t('hPend'))) : '';
      const times = d.status === 'worked' ? `${esc(t('dayIn'))} ${esc(d.firstCheckin || '?')}${d.venueStart ? ` (${esc(d.venueStart)})` : ''} · ${esc(t('dayOut'))} ${esc(d.finalEod || '—')}${d.cap ? ` · ${esc(t('cap'))} ${esc(d.cap)}` : ''}` : '';
      const items = d.items.map(it => {
        let btns = '';
        if (it.fix === 'ack') btns = `<button class="btn att-sm" data-dec="${i}" data-item="${esc(it.key)}" data-d="ack">${esc(t('ack'))}</button>`;
        else if (it.fix === 'extra_ot') btns = `${R.approver ? `<button class="btn att-sm primary" data-dec="${i}" data-item="${esc(it.key)}" data-d="approve" data-why="1">${esc(t('approveOt'))}</button>` : ''}<button class="btn att-sm" data-dec="${i}" data-item="${esc(it.key)}" data-d="keep_cap">${esc(t('keepCap'))}</button>`;
        else if (it.fix === 'eod') btns = `<button class="btn att-sm" data-closeq="${esc(it.session)}" data-who="${esc(d.name)}">${esc(t('closeFor'))}</button>`;
        else if (it.fix === 'schedule') btns = `<span class="small muted">${esc(t('fixSched'))}</span>`;
        else if (it.fix === 'short') btns = `<button class="btn att-sm" data-dec="${i}" data-item="${esc(it.key)}" data-d="excuse">✅ ${esc(t('excuse'))}</button><button class="btn att-sm" data-dec="${i}" data-item="${esc(it.key)}" data-d="count">📌 ${esc(t('countShort'))}</button>`;
        return `<div class="att-item"><span>⚠️ ${esc(it.th)}${it.note ? `<br><span class="small">⏳ ${esc(t('shortWhy'))}: ${esc(it.note)}</span>` : ''}</span><span class="att-btns">${btns}</span></div>`;
      }).join('');
      const tr = d.status === 'worked' || d.status === 'absent' ? (R.approver
        ? `<div class="att-btns" style="margin-top:6px"><button class="btn att-sm" data-dec="${i}" data-item="travel" data-d="allow" data-why="1">✅ ${esc(t('travelAllow'))}</button><button class="btn att-sm" data-dec="${i}" data-item="travel" data-d="deny" data-why="1">✖ ${esc(t('travelDeny'))}</button></div>`
        : (d.travel === 'Pending' ? `<div class="small muted" style="margin-top:4px">${esc(t('travel'))}: ${esc(t('onlyAppr'))}</div>` : '')) : '';
      return `<div class="qrow ${A.qopen === k ? 'open' : ''}" data-q="${esc(k)}">
        <div class="qhead"><input type="checkbox" data-qs ${A.qsel.has(k) ? 'checked' : ''} aria-label="select">
          <div class="qname"><b>${esc(d.name)}</b> <span class="muted small" style="display:inline">${esc(dShort(d.date))}${d.firstCheckin ? ' · ' + esc(d.firstCheckin) : ''}</span>
          <span class="small">${sum ? '⚠️ ' + esc(sum) : ''}${qTravelOpen(d) || /^(อนุมัติ|ไม่อนุมัติ)/.test(d.travelReason || '') ? ` <span class="stchip ${trCls(d)}">${esc(t('travel'))}: ${esc(trTxt(d))}</span>` : ''}</span></div><span class="qchev">›</span></div>
        <div class="qbody">${times ? `<div class="small muted">${times}${hrs ? ' · ' + hrs : ''}</div>` : ''}${d.travelReason ? `<div class="small">${esc(t('travel'))}: ${esc(d.travelReason)}</div>` : ''}${items}${tr}</div></div>`;
    };
    const cnt = f => days.filter(d => qIn(d, f)).length;
    const chips = [['', t('fAll')], ['late', t('fLate')], ['far', t('fFar')], ['hours', t('fHours')], ['absent', t('fAbsent')], ['short', t('fShort')], ['travel', t('fTravel')], ['other', t('fOther')]]
      .map(([f, l]) => [f, l, f ? cnt(f) : days.length]).filter(x => !x[0] || x[2])
      .map(([f, l, n]) => `<button type="button" class="chip ${(A.qf || '') === f ? 'on' : ''}" data-qf="${f}">${esc(l)} ${n}</button>`).join('');
    const allOn = shown.length && shown.every(d => A.qsel.has(qKey(d)));
    const body = days.length
      ? `<div class="card"><div class="fchips">${chips}</div>
          <label class="selall"><input type="checkbox" id="qAll" ${allOn ? 'checked' : ''}> ${esc(t('selAll'))} (${shown.length})</label>
          ${shown.slice(0, max).map(row).join('')}${shown.length > max ? `<button class="btn" id="attRevMore" style="width:100%;margin-top:6px">${esc(t('reviewMore', shown.length - max))}</button>` : ''}</div><div id="qBar"></div>`
      : `<div class="card center small">${esc(t('reviewNone'))}</div>`;
    el.innerHTML = APP().secHead('lq', esc(t('review', days.length))) + APP().secBody('lq', body);
    drawBulkBar();
    const more = $('attRevMore'); if (more) more.onclick = () => { A.reviewAll = true; drawReview(); };
    el.querySelectorAll('[data-qf]').forEach(b => b.onclick = () => { A.qf = b.dataset.qf; A.reviewAll = false; drawReview(); });
    const all = $('qAll'); if (all) all.onchange = () => { shown.forEach(d => all.checked ? A.qsel.add(qKey(d)) : A.qsel.delete(qKey(d))); el.querySelectorAll('[data-qs]').forEach(c => { c.checked = all.checked; }); drawBulkBar(); };
    el.querySelectorAll('.qrow').forEach(r => {
      const k = r.dataset.q, cb = r.querySelector('[data-qs]');
      cb.onclick = e => e.stopPropagation();
      cb.onchange = () => { cb.checked ? A.qsel.add(k) : A.qsel.delete(k); const a = $('qAll'); if (a) a.checked = shown.every(d => A.qsel.has(qKey(d))); drawBulkBar(); };
      r.querySelector('.qhead').onclick = () => { const on = !r.classList.contains('open'); el.querySelectorAll('.qrow.open').forEach(x => x.classList.remove('open')); r.classList.toggle('open', on); A.qopen = on ? k : ''; };
    });
    el.querySelectorAll('[data-closeq]').forEach(b => b.onclick = () => leadClose(b.dataset.closeq, b.dataset.who));
    el.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => {
      const d = days[+b.dataset.dec], one = [{ employeeId: d.employee_id, date: d.date, item: b.dataset.item, decision: b.dataset.d, k: qKey(d) }];
      if (!b.dataset.why) return runDecisions(one, '');
      const extra = b.dataset.item === 'travel' ? restOf([d]) : [];
      askReason(`${d.name} · ${b.textContent.trim()}`, dLabel(d.date), (why, all) => runDecisions(all ? one.concat(extra) : one, why), extra);
    });
  }
  // the other open items of these days that one save can close too: early leave etc. → รับทราบ, past end time → ตัดที่เวลาเลิก
  function restOf(days) {
    return days.flatMap(d => d.items.filter(it => it.open !== false && (it.fix === 'ack' || it.fix === 'extra_ot'))
      .map(it => ({ employeeId: d.employee_id, date: d.date, item: it.key, decision: it.fix === 'ack' ? 'ack' : 'keep_cap', k: qKey(d), th: it.th })));
  }
  // what the selected rows allow, as decision lists
  function bulkPlan() {
    const R = A.review, sel = R.days.filter(d => A.qsel.has(qKey(d)));
    const pick = (f) => sel.flatMap(d => d.items.filter(f).map(it => ({ employeeId: d.employee_id, date: d.date, item: it.key, k: qKey(d) })));
    const P = { sel, ack: pick(it => it.fix === 'ack').map(x => Object.assign(x, { decision: 'ack' })), cap: pick(it => it.fix === 'extra_ot').map(x => Object.assign(x, { decision: 'keep_cap' })) };
    if (R.approver) {
      const tr = sel.filter(d => d.status === 'worked' || d.status === 'absent');
      P.allow = tr.map(d => ({ employeeId: d.employee_id, date: d.date, item: 'travel', decision: 'allow', k: qKey(d) }));
      P.deny = tr.map(d => ({ employeeId: d.employee_id, date: d.date, item: 'travel', decision: 'deny', k: qKey(d) }));
      P.ot = pick(it => it.fix === 'extra_ot').map(x => Object.assign(x, { decision: 'approve' }));
    }
    return P;
  }
  const people = list => new Set(list.map(x => x.k)).size;
  function drawBulkBar() {
    const bar = $('qBar'); if (!bar) return;
    if (!A.qsel.size) { bar.innerHTML = ''; return; }
    const P = bulkPlan(), b = (id, label, n, cls) => n ? `<button class="btn ${cls || ''}" data-bulk="${id}">${esc(label)}</button>` : '';
    bar.innerHTML = `<div class="bulkbar"><div class="bn"><span>${esc(t('selN', P.sel.length))}</span><button type="button" class="linkbtn" id="qClear">${esc(t('selClear'))}</button></div>
      ${b('ack', t('bAck', people(P.ack)), P.ack.length)}${b('allow', t('bAllow', people(P.allow || [])), (P.allow || []).length)}${b('deny', t('bDeny', people(P.deny || [])), (P.deny || []).length)}
      ${b('ot', t('bOt', people(P.ot || [])), (P.ot || []).length)}${b('cap', t('bCap', people(P.cap)), P.cap.length)}</div>`;
    $('qClear').onclick = () => { A.qsel.clear(); drawReview(); };
    bar.querySelectorAll('[data-bulk]').forEach(btn => btn.onclick = () => {
      const k = btn.dataset.bulk, list = P[k];
      const extra = k === 'allow' || k === 'deny' ? restOf(P.sel) : [];
      if (k === 'allow' || k === 'deny' || k === 'ot') askReason(t('bulkWhy', people(list), btn.textContent.replace(/\s*\(\d+\)$/, '').trim()), '', (why, all) => runDecisions(all ? list.concat(extra) : list, why), extra);
      else runDecisions(list, '');
    });
  }
  function askReason(title, sub, go, extra) {
    const ex = extra && extra.length ? Object.entries(extra.reduce((a, x) => { const k = x.th + ' → ' + (x.decision === 'ack' ? t('ack') : t('keepCap')); a[k] = (a[k] || 0) + 1; return a; }, {})) : [];
    sheet(`<h3>${esc(t('decideTitle'))}</h3><div class="small muted">${esc(title)}${sub ? ' · ' + esc(sub) : ''}</div>
      <label class="f">${esc(t('reason'))}</label><input class="in" id="decWhy" maxlength="200">
      ${ex.length ? `<label class="chk" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="decAll" checked><span><b>${esc(t('closeRest'))}</b><br><span class="small muted">${ex.map(([k, n]) => esc(k) + (n > 1 ? ` (${n})` : '')).join('<br>')}</span></span></label>` : ''}
      <div class="actions"><button class="btn" id="decX">${esc(t('cancel'))}</button><button class="btn primary" id="decGo">${esc(t('save'))}</button></div>`, { tapOut: false });
    $('decX').onclick = closeSheet; setTimeout(() => { const i = $('decWhy'); if (i) i.focus(); }, 50);
    $('decGo').onclick = () => { const why = $('decWhy').value.trim(), all = !!($('decAll') && $('decAll').checked); $('decWhy').classList.toggle('err', why.length < 3); if (why.length < 3) return; closeSheet(); go(why, all); };
  }
  // Save one or many decisions with a visible "saving" overlay, then fade the finished rows out and refresh.
  async function runDecisions(list, reason) {
    if (!list.length) return;
    const U = APP(); let ok = 0, bad = [];
    U.busyUi(t('bulkSaving', 0, list.length > 1 ? list.length : 0));
    if (list.length > 1 && hasFeat('att_bulk')) {
      const r = await U.api('attDecideMany', { submissionId: U.uuid(), reason, items: list.map(x => ({ employeeId: x.employeeId, date: x.date, item: x.item, decision: x.decision })) });
      if (r.ok) r.results.forEach((x, i) => x.ok ? ok++ : bad.push(list[i]));
      else bad = list.slice();
      if (!r.ok) U.toast(U.errText(r), true);
    } else {
      for (let i = 0; i < list.length; i++) {
        if (list.length > 1) U.busyUi(t('bulkSaving', i + 1, list.length));
        const x = list[i], r = await U.api('attDecide', { submissionId: U.uuid(), employeeId: x.employeeId, date: x.date, item: x.item, decision: x.decision, reason });
        if (r.ok) ok++; else { bad.push(x); if (list.length === 1) U.toast(U.errText(r), true); }
      }
    }
    const gone = new Set(list.filter(x => !bad.includes(x)).map(x => x.k));
    document.querySelectorAll('.qrow').forEach(r => { if (gone.has(r.dataset.q)) r.classList.add('gone'); });
    U.busyUi(t('bulkSaving', 0, 0));
    const r = await U.api('attReview', {}); if (r.ok) A.review = r;
    U.busyUi('');
    if (ok) U.toast(bad.length ? t('bulkSome', ok, bad.length) : t('bulkDone', ok), !!bad.length);
    A.qsel = new Set(bad.map(x => x.k));
    if (A.tab === 'lead' && $('attReview')) renderLead(); else drawReview();   // board chips follow the decisions too
  }
  // ---------------- Grape DC roster (Review → Staff): one row per HR name, link the LINE request here ----------------
  async function renderRoster(el, resync) {
    if (!el) return;
    if (!A.lead || resync) {
      el.innerHTML = `<h3 class="sec">${esc(t('rosTitle'))}</h3><div class="card center muted small">${esc(APP().t('loading'))}</div>`;
      const r = await APP().api('attLeadData', { resync: !!resync });
      if (!r.ok) { el.innerHTML = `<div class="card badbox">${esc(APP().errText(r))}</div>`; return; }
      A.lead = r;
    }
    const L = A.lead, dcs = L.dcs.filter(d => !d.internal && (d.linked || d.name_th || d.name_en || d.nickname)).sort((a, b) => String(a.project_id || 'zz' + a.employee_id).localeCompare(String(b.project_id || 'zz' + b.employee_id)));   // no-shows with no name in HR are hidden
    const reqs = L.users.slice();
    // suggest the request whose nickname matches the DC's nickname (only when exactly one matches)
    const guess = d => { const m = reqs.filter(u => d.nickname && String(u.nickname || '').trim() === String(d.nickname).trim()); return m.length === 1 ? m[0].line_user_id : ''; };
    const linked = dcs.filter(d => d.linked).length, U = APP(), hideL = U.ls.get('gv_hideLinked', true) !== false;
    A.rsel = A.rsel || {};   // employee_id -> chosen LINE user id (checked rows)
    const row = d => {
      const name = d.name_th || d.name || '', hasName = !!(d.name_th || d.nickname);
      const cam = d.kit === 'NONE' ? `📷 ${esc(t('noKit'))}` : d.kit ? `📷 ${esc(d.kit)}` : `<span class="errtxt">📷 ${esc(t('rosNoCam'))}</span>`;
      let right = '', box = '';
      if (d.linked) right = `<span class="stchip ok">${esc(t('rosLinked', d.line_name || '—'))}</span> <button class="linkbtn att-unlink" data-runlink="${esc(d.employee_id)}" data-who="${esc(d.nickname || name)}">${esc(t('unlink'))}</button>`;
      else if (!hasName) right = `<span class="small errtxt">${esc(t('rosNoName'))}</span>`;
      else if (!reqs.length) right = `<span class="stchip pend">${esc(t('rosNotYet'))}</span>`;
      else {
        if (!(d.employee_id in A.rsel)) { const g = guess(d); if (g) A.rsel[d.employee_id] = g; }
        const cur = A.rsel[d.employee_id] || '';
        box = `<input type="checkbox" class="bsel" data-rsel ${cur ? 'checked' : ''} aria-label="select">`;
        right = `<select class="in" data-rpick><option value="">${esc(t('rosPick'))}</option>${reqs.map(u => `<option value="${esc(u.line_user_id)}" ${u.line_user_id === cur ? 'selected' : ''}>${esc(u.nickname || '')} · LINE: ${esc(u.display_name || '')}</option>`).join('')}</select>${d.consent ? '' : `<div class="small muted">${esc(t('noConsentYet'))}</div>`}`;
      }
      return `<div class="att-ros" data-emp="${esc(d.employee_id)}">${box ? `<div style="padding-top:4px">${box}</div>` : ''}<div class="att-rosname"><b>${esc(d.project_id || d.employee_id)}</b> ${esc(name)}${d.nickname ? ` <span class="muted">(${esc(d.nickname)})</span>` : ''}<div class="small muted">${cam}</div></div><div class="att-rosr">${right}</div></div>`;
    };
    const vis = dcs.filter(d => !(hideL && d.linked));
    const tog = linked ? `<button type="button" class="linkbtn toggle-done" id="rosHideL">${esc(hideL ? t('showLinked', linked) : t('hideLinked', linked))}</button>` : '';
    el.innerHTML = U.secHead('lros', esc(t('rosTitle')), '· ' + esc(t('rosCount', linked, dcs.length))) + U.secBody('lros',
      `<div class="card"><div class="small muted" style="margin-bottom:6px">${esc(t('rosHint'))}</div>${vis.map(row).join('') || `<div class="center muted small pad">✅</div>`}
      <div class="row" style="justify-content:space-between;margin-top:8px">${tog}<button class="linkbtn" id="rosResync">🔄 ${esc(t('resync'))}</button></div></div><div id="rosBar"></div>`);
    const done = () => { A.lead = null; A.review = null; A.rsel = {}; if (window.GV_ROSTER_DONE) window.GV_ROSTER_DONE(); else renderRoster(el); };
    const drawBar = () => {
      const bar = el.querySelector('#rosBar'); if (!bar) return;
      const picks = dcs.filter(d => !d.linked && A.rsel[d.employee_id]), needC = picks.some(d => !d.consent);
      const dup = new Set(picks.map(d => A.rsel[d.employee_id])).size !== picks.length;
      bar.innerHTML = picks.length ? `<div class="bulkbar"><div class="bn"><span>${esc(t('selN', picks.length))}</span><button type="button" class="linkbtn" id="rosClear">${esc(t('selClear'))}</button></div>
        ${needC ? `<label class="att-chk" style="width:100%"><input type="checkbox" id="rosCons"> ${esc(t('consentAll'))}</label>` : ''}
        ${dup ? `<div class="small errtxt" style="width:100%">⚠️ ${esc(t('rosDup'))}</div>` : ''}
        <button class="btn primary" id="rosGo" ${dup ? 'disabled' : ''}>${esc(t('linkSel', picks.length))}</button></div>` : '';
      if (!picks.length) return;
      bar.querySelector('#rosClear').onclick = () => { dcs.forEach(d => { if (!d.linked) A.rsel[d.employee_id] = ''; }); renderRoster(el); };
      bar.querySelector('#rosGo').onclick = async () => {
        const c = bar.querySelector('#rosCons'); if (c && !c.checked) { c.parentNode.classList.add('errtxt'); return; }
        let ok = 0; const bad = [];
        for (let i = 0; i < picks.length; i++) {
          U.busyUi(t('linking', i + 1, picks.length));
          const d = picks[i], body = { submissionId: U.uuid(), employeeId: d.employee_id, lineUserId: A.rsel[d.employee_id] }; if (!d.consent) body.consent = true;
          const res = await U.api('attLinkDc', body);
          if (res.ok) ok++; else bad.push((d.nickname || d.employee_id) + ': ' + U.errText(res));
        }
        U.busyUi('');
        U.toast(bad.length ? t('bulkSome', ok, bad.length) + ' — ' + bad.join(' · ') : t('bulkDone', ok), !!bad.length);
        done();
      };
    };
    drawBar();
    const rh = el.querySelector('#rosHideL'); if (rh) rh.onclick = () => { U.ls.set('gv_hideLinked', !hideL); renderRoster(el); };
    el.querySelectorAll('.att-ros').forEach(r => {
      const emp = r.dataset.emp, cb = r.querySelector('[data-rsel]'), pick = r.querySelector('[data-rpick]');
      if (pick) pick.onchange = () => { pick.classList.remove('err'); A.rsel[emp] = pick.value; if (cb) cb.checked = !!pick.value; drawBar(); };
      if (cb) cb.onchange = () => { if (cb.checked && !pick.value) { cb.checked = false; pick.classList.add('err'); pick.focus(); return; } A.rsel[emp] = cb.checked ? pick.value : ''; if (!cb.checked) pick.value = ''; drawBar(); };
      const ul = r.querySelector('[data-runlink]');
      if (ul) ul.onclick = async () => { if (!confirm(t('unlinkQ', ul.dataset.who))) return; U.busyUi(t('bulkSaving', 0, 0)); const res = await U.api('attLinkDc', { submissionId: U.uuid(), employeeId: emp, unlink: true }); U.busyUi(''); if (!res.ok) { U.toast(U.errText(res), true); return; } U.toast('✅ ' + t('saved')); done(); };
    });
    const rr = el.querySelector('#rosResync'); if (rr) rr.onclick = () => renderRoster(el, true);
  }
  // Requests that look like a Grape DC (same nickname as an unlinked DC) are handled in the roster only; everyone else also stays in the normal Waiting list.
  const rosterCandidates = () => { const L = A.lead; if (!L) return []; const nicks = new Set(L.dcs.filter(d => !d.linked && d.nickname).map(d => String(d.nickname).trim()));
    return (L.users || []).filter(u => nicks.has(String(u.nickname || '').trim())).map(u => u.line_user_id); };

  const localDt = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 16);
  const fromLocal = s => s ? new Date(s + ':00+07:00').toISOString() : '';
  // Any lead: correct filmed hours / SD on a DC's EOD (0.7.3). The DC's own numbers stay on the record.
  function drawFixEod() {
    const U = APP(), L = A.lead, el = $('attFixE'); if (!el) return;
    const dcs = L.dcs.filter(d => d.linked && (!d.internal || d.sup));   // DCs + supervisors who report team cameras
    el.innerHTML = `<div class="small muted">${esc(t('fixHintE'))}</div>
      <select class="in" id="fxDc" style="margin-top:6px"><option value="">${esc(t('pickDc'))}</option>${dcs.map(d => `<option value="${esc(d.employee_id)}">${esc(d.project_id || d.employee_id)} · ${esc(d.name)}</option>`).join('')}</select>
      <label class="f" for="fxDate">${esc(t('trDate'))}</label><input class="in" type="date" id="fxDate" value="${esc(L.today)}" max="${esc(L.today)}">
      <button class="btn" id="fxLook" style="margin-top:8px;width:100%">${esc(t('trLook'))}</button><div id="fxOut"></div>`;
    const look = async () => {
      const emp = $('fxDc').value, date = $('fxDate').value, out = $('fxOut');
      if (!emp) { $('fxDc').classList.add('err'); return; }
      busyBtn($('fxLook'), true);
      const r = await U.api('attDayEods', { employeeId: emp, date });
      busyBtn($('fxLook'), false);
      if (!r.ok) { out.innerHTML = `<div class="badbox">${esc(U.errText(r))}</div>`; return; }
      if (!r.eods.length) { out.innerHTML = `<div class="small muted" style="margin-top:8px">${esc(t('fixNone'))}</div>`; return; }
      const camRows = (e, i) => e.cams.map((c, j) => `<div class="fxcam" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">
          <label style="display:flex;gap:6px;align-items:center;min-width:72px"><input type="checkbox" id="fx${i}c${j}" checked> <b>${esc(c.kit)}</b></label>
          ${hmPicker('fx' + i + 'h' + j, c.filmed_hours)}<span class="small">SD</span><input class="in" id="fx${i}s${j}" inputmode="numeric" value="${esc(c.sd_cards)}" style="width:60px;min-height:40px"></div>`).join('');
      out.innerHTML = r.eods.map((e, i) => e.cams ? `<div class="infobox" style="margin-top:8px"><b>${esc(e.venue_name || '')}</b> <span class="small muted">${esc(t('camTeam'))}${e.fixed ? ' · ' + esc(t('fixed')) : ''}</span>
          <div class="small muted">${esc(t('fixCamHint'))}</div>${camRows(e, i)}
          <label class="f">${esc(t('reason'))}</label><textarea class="in" id="fx${i}Why" rows="2" maxlength="300"></textarea>
          <button class="btn primary" data-fx="${i}" style="margin-top:8px;width:100%">${esc(t('fixSave'))}</button><div class="badbox hide" id="fx${i}Err"></div></div>`
        : `<div class="infobox" style="margin-top:8px"><b>${esc(e.venue_name || '')}</b> <span class="small muted">${esc(e.kit === 'NONE' ? t('noKit') : e.kit)}${e.fixed ? ' · ' + esc(t('fixed')) : ''}${e.mode === 'practice' ? ' · ' + esc(t('practiceTag')) : ''}</span>
          <div class="small muted">${esc(t('fixWas', fmtHM(e.original_hours), e.original_sd))}</div>
          <label class="f">${esc(t('hours'))}</label>${hmPicker('fx' + i, e.filmed_hours)}
          <label class="f">SD</label><input class="in" id="fx${i}Sd" inputmode="numeric" value="${esc(e.sd_cards)}">
          <label class="f">${esc(t('reason'))}</label><textarea class="in" id="fx${i}Why" rows="2" maxlength="300"></textarea>
          <button class="btn primary" data-fx="${i}" style="margin-top:8px;width:100%">${esc(t('fixSave'))}</button><div class="badbox hide" id="fx${i}Err"></div></div>`).join('');
      r.eods.forEach((e, i) => {
        if (e.cams) {
          e.cams.forEach((c, j) => { hmBind('fx' + i + 'h' + j); $('fx' + i + 'c' + j).onchange = ev => { ev.target.closest('.fxcam').style.opacity = ev.target.checked ? 1 : .45; }; });
          out.querySelector(`[data-fx="${i}"]`).onclick = async ev => {
            const why = $('fx' + i + 'Why').value.trim(); let bad = false;
            const cams = e.cams.map((c, j) => { const keep = $('fx' + i + 'c' + j).checked, h = keep ? hmRead('fx' + i + 'h' + j) : 0, sd = Number($('fx' + i + 's' + j).value);
              if (keep && (h == null || !(sd >= 0 && Number.isInteger(sd)))) { bad = true; $('fx' + i + 's' + j).classList.add('err'); }
              return { kit: c.kit, keep, filmedHours: h, sdCards: sd }; });
            if (why.length < 3) { $('fx' + i + 'Why').classList.add('err'); bad = true; }
            if (!cams.some(c => c.keep)) { $('fx' + i + 'Err').textContent = t('fixCamNone'); $('fx' + i + 'Err').classList.remove('hide'); bad = true; }
            if (bad) return;
            busyBtn(ev.currentTarget, true);
            const x = await U.api('attFixEod', { submissionId: U.uuid(), eodId: e.eod_id, cams, reason: why });
            busyBtn(ev.currentTarget, false);
            if (!x.ok) { $('fx' + i + 'Err').textContent = U.errText(x); $('fx' + i + 'Err').classList.remove('hide'); return; }
            U.toast(t('fixSaved')); look();
          };
          return;
        }
        hmBind('fx' + i);
        out.querySelector(`[data-fx="${i}"]`).onclick = async ev => {
          const hrs = hmRead('fx' + i), sd = Number($('fx' + i + 'Sd').value), why = $('fx' + i + 'Why').value.trim();
          $('fx' + i + 'Sd').classList.toggle('err', !(sd >= 0 && Number.isInteger(sd)));
          if (why.length < 3) $('fx' + i + 'Why').classList.add('err');
          if (hrs == null || !(sd >= 0 && Number.isInteger(sd)) || why.length < 3) return;
          busyBtn(ev.currentTarget, true);
          const x = await U.api('attFixEod', { submissionId: U.uuid(), eodId: e.eod_id, filmedHours: hrs, sdCards: sd, reason: why });
          busyBtn(ev.currentTarget, false);
          if (!x.ok) { $('fx' + i + 'Err').textContent = U.errText(x); $('fx' + i + 'Err').classList.remove('hide'); return; }
          U.toast(t('fixSaved')); look();
        };
      });
    };
    $('fxLook').onclick = look;
  }
  // Approvers: allow / deny / clear travel on any DC-day (0.7.3), not only days still in the review queue.
  function drawTravelOverride() {
    const U = APP(), L = A.lead, el = $('attTrOv'); if (!el) return;
    const dcs = L.dcs.filter(d => !d.internal && d.linked);
    el.innerHTML = `<div class="small muted">${esc(t('trOvHint'))}</div>
      <select class="in" id="ovDc" style="margin-top:6px"><option value="">${esc(t('pickDc'))}</option>${dcs.map(d => `<option value="${esc(d.employee_id)}">${esc(d.project_id || d.employee_id)} · ${esc(d.name)}</option>`).join('')}</select>
      <label class="f" for="ovDate">${esc(t('trDate'))}</label><input class="in" type="date" id="ovDate" value="${esc(L.today)}" max="${esc(L.today)}">
      <button class="btn" id="ovLook" style="margin-top:8px;width:100%">${esc(t('trLook'))}</button><div id="ovOut"></div>`;
    const keep = A.ovKeep; A.ovKeep = null;
    if (keep) { $('ovDc').value = keep.emp; $('ovDate').value = keep.date; setTimeout(() => { const b = $('ovLook'); if (b) b.click(); }, 0); }
    $('ovLook').onclick = async () => {
      const emp = $('ovDc').value, date = $('ovDate').value, out = $('ovOut');
      if (!emp) { $('ovDc').classList.add('err'); return; }
      busyBtn($('ovLook'), true);
      const r = await U.api('attDayInfo', { employeeId: emp, date });
      busyBtn($('ovLook'), false);
      if (!r.ok) { out.innerHTML = `<div class="badbox">${esc(U.errText(r))}</div>`; return; }
      if (!r.day) { out.innerHTML = `<div class="small muted" style="margin-top:8px">${esc(t('trNoDay'))}</div>`; return; }
      const tr = { Eligible: t('trE'), Ineligible: t('trI'), Pending: t('trP'), 'N/A': t('trN') }[r.day.travel] || r.day.travel;
      out.innerHTML = `<div class="infobox" style="margin-top:8px"><b>${esc(t('trNow'))}: ${esc(t('travel'))} ${esc(tr)}</b><div class="small">${esc(r.day.travelReason || '')}${r.decided ? ' · ' + esc(t('trByAppr')) : ''}</div></div>
        <label class="f" for="ovWhy">${esc(t('reason'))}</label><textarea class="in" id="ovWhy" rows="2" maxlength="300"></textarea>
        <div class="att-btns" style="margin-top:8px"><button class="btn att-sm primary" data-ov="allow">✅ ${esc(t('travelAllow'))}</button><button class="btn att-sm" data-ov="deny">✖ ${esc(t('travelDeny'))}</button>${r.decided ? `<button class="btn att-sm" data-ov="clear">${esc(t('trClear'))}</button>` : ''}</div><div class="badbox hide" id="ovErr"></div>`;
      out.querySelectorAll('[data-ov]').forEach(btn => btn.onclick = async () => {
        const d = btn.dataset.ov, why = $('ovWhy').value.trim();
        if (d !== 'clear' && why.length < 3) { $('ovWhy').classList.add('err'); $('ovWhy').focus(); return; }
        busyBtn(btn, true);
        const x = await U.api('attDecide', { submissionId: U.uuid(), employeeId: emp, date, item: 'travel', decision: d, reason: why });
        busyBtn(btn, false);
        if (!x.ok) { $('ovErr').textContent = U.errText(x); $('ovErr').classList.remove('hide'); return; }
        U.toast(t('trOvSaved')); A.ovKeep = { emp, date };   // the lead view redraws with the fresh queue; the card reopens on this DC-day
        if (A.tab === 'lead' && $('attReview')) drawReview(true); else $('ovLook').click();
      });
    };
  }
  function drawManual() {
    const L = A.lead, el = $('attManual'); if (!el) return;
    el.innerHTML = `<select class="in" id="mDc"><option value="">${esc(t('pickDc'))}</option>${L.dcs.map(d => `<option value="${esc(d.employee_id)}">${esc(d.project_id || d.employee_id)} · ${esc(d.name)}</option>`).join('')}</select>
      <select class="in" id="mVen" style="margin-top:6px"><option value="">${esc(t('pickVenue'))}</option>${L.venues.map(v => `<option value="${esc(v.uuid)}">${esc(v.name)}${v.practice ? ' 🧪' : ''}</option>`).join('')}</select>
      <label class="f">${esc(t('start'))}</label><input class="in" type="datetime-local" id="mStart" value="${localDt(Date.now())}">
      <label class="f">${esc(t('end'))}</label><input class="in" type="datetime-local" id="mEnd">
      <label class="f">${esc(t('hours'))}</label>${hmPicker('mH', null)}<label class="f">${esc(t('sd'))}</label><input class="in" id="mSd" inputmode="numeric" value="0">
      <label class="f">${esc(t('reason'))}</label><input class="in" id="mWhy" maxlength="200">
      <button class="btn primary" id="mGo" style="width:100%;margin-top:8px">${esc(t('save'))}</button>`;
    hmBind('mH');
    $('mGo').onclick = async () => {
      const need = [['mDc', $('mDc').value], ['mVen', $('mVen').value], ['mStart', $('mStart').value], ['mWhy', $('mWhy').value.trim().length >= 3]];
      need.forEach(([id, ok]) => $(id).classList.toggle('err', !ok)); if (need.some(x => !x[1])) return;
      const end = $('mEnd').value;
      const mh = end ? hmRead('mH') : null;
      if (end && mh == null) return;
      busyBtn($('mGo'), true);
      const r = await APP().api('attManual', { submissionId: APP().uuid(), employeeId: $('mDc').value, venueUuid: $('mVen').value, start: fromLocal($('mStart').value), end: fromLocal(end), filmedHours: end ? mh : undefined, sdCards: end ? (parseInt($('mSd').value, 10) || 0) : undefined, reason: $('mWhy').value.trim() });
      busyBtn($('mGo'), false);
      if (!r.ok) { alert(APP().errText(r)); return; }
      APP().banner('✅ ' + t('saved'), 'ok'); setTimeout(() => APP().banner(''), 1500); A.lead = null; renderLead();
    };
  }
  function leadClose(sessionId, who) {
    sheet(`<h3>${esc(t('closeFor'))} · ${esc(who)}</h3><label class="f">${esc(t('end'))}</label><input class="in" type="datetime-local" id="lcEnd" value="${localDt(Date.now())}">
      <label class="f">${esc(t('hours'))}</label>${hmPicker('lcH', null)}<label class="f">${esc(t('sd'))}</label><input class="in" id="lcSd" inputmode="numeric" value="0">
      <label class="f">${esc(t('reason'))}</label><input class="in" id="lcWhy" maxlength="200">
      <div class="actions"><button class="btn" id="lcX">${esc(t('cancel'))}</button><button class="btn primary" id="lcGo">${esc(t('save'))}</button></div>`, { tapOut: false });
    hmBind('lcH');
    $('lcX').onclick = closeSheet;
    $('lcGo').onclick = async () => {
      const lh = hmRead('lcH'), why = $('lcWhy').value.trim().length >= 3;
      $('lcWhy').classList.toggle('err', !why); if (lh == null || !why) return;
      busyBtn($('lcGo'), true);
      const r = await APP().api('attLeadEod', { submissionId: APP().uuid(), sessionId, end: fromLocal($('lcEnd').value), filmedHours: lh, sdCards: parseInt($('lcSd').value, 10) || 0, kitCondition: 'ok', reason: $('lcWhy').value.trim() });
      if (!r.ok) { busyBtn($('lcGo'), false); alert(APP().errText(r)); return; }
      closeSheet(); A.lead = null; A.review = null; renderLead();
    };
  }

  // ---------------- lifecycle ----------------
  function leave() { stopGps(); closeCamera(); }
  window.addEventListener('online', () => flush());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && window.GV_APP && APP().S.me && outbox().length) flush(); });
  window.GV_ATTEND = { render, leave, flush, load, renderRoster, rosterCandidates, rosterReady: () => !!A.lead, tabLabel: () => t('tab'), title: () => t('title'), pending: () => outbox().length, hasCache: () => !!ls.get(dataKey(), null) };
})();
