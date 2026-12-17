import base64, os
from playwright.sync_api import sync_playwright
S = '/tmp/ig/shots'
def img(n): return 'data:image/png;base64,' + base64.b64encode(open(f'{S}/{n}.png', 'rb').read()).decode()
def card(n, title, lines):
    li = ''.join(f'<li><b class="n">{i+1}</b>{t}</li>' if not t.startswith('•') else f'<li class="b">{t[1:]}</li>' for i, t in enumerate(lines))
    return f'<div class="card"><div class="ph"><img src="{img(n)}"></div><div class="cap"><div class="t">{title}</div><ol>{li}</ol></div></div>'
CSS = """
@page { size: A4; margin: 9mm; }
* { box-sizing: border-box; } body { font-family: 'Noto Sans Thai','Loma','Garuda',sans-serif; color:#1b1f24; margin:0; font-size:9.6pt; }
.pg { page-break-after: always; } .pg:last-child { page-break-after: auto; }
.hd { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:3px solid #06c755; padding-bottom:4px; margin-bottom:6px; }
.hd h1 { font-size:17pt; margin:0; } .hd .m { font-size:8.5pt; color:#555; text-align:right; }
h2 { font-size:12.5pt; margin:6px 0 4px; display:flex; gap:8px; align-items:center; } h2 .tag { background:#06c755; color:#fff; border-radius:6px; padding:1px 9px; font-size:10pt; }
.who { font-size:8.8pt; color:#555; margin:-2px 0 5px; }
.grid { display:grid; grid-template-columns:repeat(3,1fr); gap:5mm 4mm; }
.card { border:1px solid #dfe3e8; border-radius:10px; overflow:hidden; background:#fff; }
.ph { background:#eef1f4; height:89mm; display:flex; align-items:flex-start; justify-content:center; padding:2mm; }
.ph img { max-height:85mm; max-width:100%; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,.2); }
.cap { padding:2mm 2.5mm 2.5mm; } .cap .t { font-weight:800; font-size:10.4pt; margin-bottom:1mm; }
ol { list-style:none; padding:0; margin:0; } li { margin:.6mm 0; line-height:1.3; display:flex; gap:4px; } li.b { color:#555; font-size:8.6pt; }
.n { flex:none; width:15px; height:15px; border-radius:50%; background:#e11d2e; color:#fff; font-size:8.5pt; line-height:15px; text-align:center; margin-top:1px; }
table { width:100%; border-collapse:collapse; font-size:9.8pt; } td { border-bottom:1px solid #e3e6ea; padding:2mm 2mm; vertical-align:top; } td:first-child { width:30%; font-weight:700; }
.box { border:1px solid #dfe3e8; border-radius:10px; padding:3mm 4mm; margin-top:4mm; } .warn { background:#fff7e6; border-color:#f5c26b; }
.big { font-size:11pt; } .ok { color:#067a3a; font-weight:800; } .bad { color:#c0262d; font-weight:800; }
.time { display:flex; gap:3mm; margin:2mm 0; } .time div { flex:1; border-radius:8px; padding:2mm; text-align:center; font-weight:800; font-size:11pt; }
"""
head = lambda p: f'<div class="hd"><h1>คู่มือทีมงานภายใน · Vision Lab Field App</h1><div class="m">Project Grape · เวอร์ชัน 0.7.2 · 17 ธ.ค. 2026<br>หน้า {p}/3 · ภาพจากโหมดตัวอย่าง (ชื่อสมมติ)</div></div>'
p1 = head(1) + '<h2><span class="tag">A</span>ทีมงานภายใน: ลงเวลาเข้า-ออกงาน</h2><div class="who">หัวหน้างาน รันเนอร์ ทีมงาน Linewise · เปิดแอปจากลิงก์ Grape ในกลุ่ม LINE → แท็บ ลงเวลา</div><div class="grid">' + \
  card('i1_join', '① เข้าร่วมครั้งแรก', ['ใส่รหัสทีมงาน (ขอจากหัวหน้างาน)', 'กด ลงเวลาสำหรับทีมงานภายใน', '•ทำครั้งเดียว · ห้ามส่งรหัสให้ DC']) + \
  card('i2_checkin', '② เข้างาน', ['เลือกร้าน (แอปหาร้านใกล้สุดให้)', 'ถ่ายรูปหน้าร้าน']) + \
  card('i3_confirm', '③ ยืนยัน', ['ไม่ได้ถือกล้อง → ไม่ใช้กล้อง', 'กด ยืนยันเข้างาน', 'ถ่ายผิด / ไม่เข้าแล้ว → ✕']) + \
  card('i4_working', '④ ระหว่างทำงาน', ['เลิกงาน / ไปร้านถัดไป → ส่ง EOD', '•ไม่ส่งแจ้งเตือนเข้ากลุ่ม DC']) + \
  card('i5_eod', '⑤ ส่ง EOD', ['งานที่ทำ / ปัญหา (ถ้ามี)', 'กด ส่ง EOD', '•ถือกล้อง → กรอกชั่วโมง + SD เหมือน DC']) + \
  card('i6_teamcams', '⑥ หัวหน้าทีมกล้อง', ['ติ๊กกล้องของทีม + ชั่วโมง + SD ทุกตัวที่ใช้วันนี้', '•เช่น พี่แบงค์ · เข้างานแบบไม่มีกล้อง']) + '</div>'
p2 = head(2) + '<h2><span class="tag">B</span>หัวหน้า: ดูแล DC รายวัน</h2><div class="who">ลงเวลา → หัวหน้า · ทุกการตัดสินบันทึกชื่อผู้ทำและเวลา</div><div class="grid">' + \
  card('l2_board', '① สถานะวันนี้', ['ต้องตรวจ = ยังมีเรื่องค้างในคิว (หายเมื่อจัดการครบ)', 'ปิดงานแทน = DC ลืมส่ง EOD / มือถือดับ']) + \
  card('l3_review', '② คิวต้องตรวจ', ['กรอง: สาย / ไกลร้าน / ชั่วโมง / ขาด / ค่าเดินทาง', 'รับทราบ = ดูแล้ว (หัวหน้าทุกคน)', 'ให้ / ไม่ให้ค่าเดินทาง (Benz, Nene · ใส่เหตุผล)']) + \
  card('l4_bulk', '③ ทำหลายคนพร้อมกัน', ['ติ๊กหลายแถว', 'เลือกการตัดสินที่แถบล่าง', '•ให้ค่าเดินทางไม่ได้ล้างเรื่องอื่น · ต้องกดรับทราบแยก']) + \
  card('l5_link', '④ เชื่อมบัญชี DC (แท็บ อนุมัติ)', ['เลือกบัญชี LINE ของ DC', 'ติ๊กใบยินยอม', 'กด เชื่อม (= อนุมัติ)']) + \
  card('l6_staff', '⑤ อนุมัติคนอื่น (ไม่ใช่ DC)', ['แท็บ รออนุมัติ', 'แตะสิทธิ์ที่ให้', 'กด บันทึก']) + \
  card('l7_code', '⑥ รหัสทีมงาน (แอดมิน)', ['ใส่รหัสใหม่ 4–32 ตัว', 'กด บันทึกรหัส', '•คนที่เข้าร่วมแล้วไม่ต้องใส่ใหม่']) + '</div>'
p3 = head(3) + '<h2><span class="tag">C</span>กฎที่ต้องรู้ (DC เท่านั้น · ทีมงานภายในไม่นับ)</h2>' + \
  '<div class="box"><div class="big"><b>สาย = ไม่ได้ค่าเดินทาง · ไม่มีผ่อนผัน</b> (ดูจากร้านแรกของวัน)</div><div class="time">' + \
  '<div style="background:#e7f7ee" class="ok">เริ่มงาน 09:00<br>เข้า 09:00:59 ✓ ตรงเวลา</div><div style="background:#fdecec" class="bad">เข้า 09:01:00 ✗ สาย<br>ไม่ได้ค่าเดินทาง</div></div></div>' + \
  '<div class="box"><table>' + \
  '<tr><td>ค่าเดินทาง ได้</td><td>ตรงเวลา และไม่มี: ขาด · ลา · ไม่ส่ง EOD · ร้านแรกไกลเกิน 200 ม. · ส่งออฟไลน์ช้าเกิน 15 นาที · เวลามือถือผิดเกิน 5 นาที</td></tr>' + \
  '<tr><td>ร้านที่ 2 ขึ้นไป</td><td>GPS ไกล / ไม่มี GPS → ขึ้นคิวตรวจ แต่ไม่กระทบค่าเดินทาง</td></tr>' + \
  '<tr><td>ชั่วโมงทำงาน</td><td>max(เข้าร้านแรก, เวลาเริ่มร้าน) → EOD สุดท้าย · หักพัก 1 ชม. ถ้าเกิน 5 ชม. · เกินเวลาเลิก/OT ต้องอนุมัติ</td></tr>' + \
  '<tr><td>OT</td><td>จ.–ส. เกิน 8 ชม. = 1.5 เท่า · อาทิตย์/วันหยุด 8 ชม.แรก 1 เท่า เกิน 8 = 3 เท่า · วันหยุด 31 ธ.ค., 1 ม.ค.</td></tr>' + \
  '<tr><td>รอบเงินเดือน</td><td>16 → 15 ของเดือนถัดไป · Ann ตรวจกับใบแจ้งหนี้ Adecco (ชีต Adecco hours)</td></tr></table></div>' + \
  '<div class="box warn"><b>ข้อควรรู้</b><ul style="margin:1.5mm 0 0 5mm;padding:0">' + \
  '<li>ปิดหน้าต่างไหนก็ได้ด้วย ✕ หรือแตะด้านนอก (หน้า EOD กด ✕ เท่านั้น)</li>' + \
  '<li>แอปเปิดค้างไว้ → ปิดแล้วเปิดใหม่เพื่อได้เวอร์ชันล่าสุด</li>' + \
  '<li>รหัสทีมงาน: ผิดเกิน 5 ครั้ง ต้องรอ 1 ชม. · ห้ามโพสต์ในกลุ่ม DC</li>' + \
  '<li>DC เผลอเข้าเป็นทีมงานภายใน → ยังเชื่อมกับแถว DC ได้ตามปกติ</li>' + \
  '<li>ชีต Daily summary / Adecco hours อัปเดตภายใน 1 นาทีหลังตัดสิน · ห้ามแก้แท็บ Sessions / EODs ด้วยมือ</li>' + \
  '<li>ร้านไม่มีเวลาเริ่มงาน → Nene ตั้งในชีต Work schedule</li></ul></div>' + \
  '<div class="box"><b>ติดต่อ</b> · แอป / รหัสทีมงาน / สิทธิ์: Benz · เวลาร้าน: Nene · ใบยินยอม / ลา: Yu · ชั่วโมง Adecco: Ann</div>'
html = f'<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><style>{CSS}</style></head><body><div class="pg">{p1}</div><div class="pg">{p2}</div><div class="pg">{p3}</div></body></html>'
open('/tmp/ig/out/guide.html', 'w').write(html)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_content(html); pg.wait_for_timeout(600)
    pg.pdf(path='/tmp/ig/out/Grape_Internal_Team_Guide.pdf', format='A4', print_background=True, margin={'top': '9mm', 'bottom': '9mm', 'left': '9mm', 'right': '9mm'}); b.close()
print('ok')
