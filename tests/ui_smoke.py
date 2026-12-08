# UI smoke test in demo mode (headless Chromium). Run: python3 tests/ui_smoke.py <leaflet_dist_dir> <out_dir>
import sys, os, mimetypes
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), '..')
LF, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
errors = []

def route(r):
    u = r.request.url
    if u.startswith('https://app.local/'):
        p = os.path.join(ROOT, u.split('https://app.local/')[1].split('?')[0] or 'index.html')
        return r.fulfill(path=p, content_type=mimetypes.guess_type(p)[0] or 'text/plain')
    if 'leaflet.min.js' in u: return r.fulfill(path=os.path.join(LF, 'leaflet.js'), content_type='application/javascript')
    if 'leaflet.min.css' in u: return r.fulfill(path=os.path.join(LF, 'leaflet.css'), content_type='text/css')
    if 'tile.openstreetmap' in u or 'line-scdn' in u or 'leaflet/1.9.4/images' in u: return r.fulfill(status=200, body=b'', content_type='image/png')
    return r.abort()

def page(b, w, h, q, mobile=False):
    ctx = b.new_context(ignore_https_errors=True, viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, geolocation={'latitude': 13.7467, 'longitude': 100.5102}, permissions=['geolocation', 'clipboard-read', 'clipboard-write'])
    pg = ctx.new_page()
    pg.route('**/*', route)
    pg.on('pageerror', lambda e: errors.append(f'{q}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and errors.append(f'{q}: console {m.text}'))
    pg.on('dialog', lambda d: d.accept())
    pg.goto('https://app.local/index.html?' + q)
    pg.wait_for_timeout(900)
    return pg

def shot(pg, name, full=False): pg.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)
def save(pg, wait=1500):
    pg.click('#saveBtn'); pg.wait_for_timeout(250)
    if pg.locator('#cGo').count(): pg.click('#cGo')
    pg.wait_for_timeout(wait)

def check(cond, msg):
    print(('ok  ' if cond else 'FAIL') + ' ' + msg)
    if not cond: errors.append('assert: ' + msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    # ---- desktop, admin ----
    pg = page(b, 1280, 820, 'mock=1&p=all&tour=0')
    check(pg.locator('.vrow').count() >= 8, 'desktop map lists venues')
    check('Dropped Demo' not in pg.inner_text('#list'), 'dropped hidden by default')
    check(pg.locator('.leaflet-interactive').count() >= 6, 'markers drawn')
    pg.click('#locBtn'); pg.wait_for_timeout(500)
    check('Demo Box Shop' in pg.inner_text('#hereBox'), '"you are here" offered within 200 m')
    shot(pg, '01_desktop_map')
    z0 = pg.evaluate("1")
    pg.select_option('#fRegion', 'Ubon Ratchathani'); pg.wait_for_timeout(500)
    check(pg.locator('.vrow').count() == 1, 'province filter')
    pg.select_option('#fRegion', value=''); pg.wait_for_timeout(300)
    scroll_ok = pg.evaluate("getComputedStyle(document.getElementById('scroll')).overflowY") == 'auto' and pg.evaluate("getComputedStyle(document.body).overflow") == 'hidden'
    check(scroll_ok, 'map fixed, only list scrolls')
    pg.fill('#q', 'BKK-05'); pg.wait_for_timeout(200)
    check(pg.locator('.vrow').count() == 1, 'search by Venue ID')
    pg.fill('#q', ''); pg.click('#fNoGps'); pg.wait_for_timeout(200)
    check(pg.locator('.vrow').count() == 1, 'no-GPS filter'); pg.click('#fNoGps')
    pg.locator('.vrow').first.click(); pg.wait_for_timeout(300)
    shot(pg, '02_desktop_detail')
    check(pg.locator('#edit').count() == 1, 'detail has Update')
    # add venue: validation, duplicate, save
    pg.click('#tabsMob a[data-v="add"]'); pg.wait_for_timeout(500)
    pg.click('#saveBtn'); pg.wait_for_timeout(200)
    check(pg.locator('.in.err').count() >= 1 and 'กรอบสีแดง' in pg.inner_text('#formMsg'), 'required fields flagged')
    pg.fill('#name_th', 'ร้านตัวอย่าง กล่องดี'); pg.click('#detMore summary'); pg.fill('#name_en', 'Demo Box Shop')
    pg.click('#pChips [data-p="grape"]'); pg.wait_for_timeout(200)
    pg.click('[data-add="grape"]'); pg.wait_for_timeout(200)
    pg.select_option('select[data-k="task_type"]', 'Folding'); pg.wait_for_timeout(200)
    pg.fill('input[data-k="name"]', 'Folding boxes'); pg.dispatch_event('input[data-k="name"]', 'change')
    pg.click('button[data-k="posture"][data-val="standing"]'); pg.wait_for_timeout(100)
    pg.click('button[data-k="movement"][data-val="stationary"]'); pg.wait_for_timeout(100)
    pg.click('#gpsBtn'); pg.wait_for_timeout(500)
    check('ได้รับพิกัดแล้ว' in pg.inner_text('#gpsNote'), 'GPS captured with accuracy')
    shot(pg, '03_desktop_form', True)
    save(pg)
    check('อาจมีสถานที่นี้' in pg.inner_text('#formMsg'), 'duplicate warning shown')
    shot(pg, '04_duplicate')
    pg.click('#dupNew'); pg.wait_for_timeout(900)
    txt = pg.inner_text('main')
    check('NEW VENUE' in txt and 'Folding boxes (standing, stationary)' in txt, 'saved + LINE message built')
    check('คัดลอก' in txt, 'copy button on laptop')
    shot(pg, '05_saved_message')
    # review
    pg.click('#tabsMob a[data-v="review"]'); pg.wait_for_timeout(900)
    check(pg.locator('[data-card]').count() >= 2, 'review shows venue cards')
    check(pg.locator('[data-user]').count() >= 1, 'review shows staff requests')
    shot(pg, '06_review', True)
    upd = pg.locator('[data-card]').nth(1)
    upd.locator('[data-act="approve"]').click(); pg.wait_for_timeout(600)
    check(upd.locator('[data-ow]').count() == 1, 'conflict needs explicit overwrite')
    upd.locator('[data-ow]').click(); pg.wait_for_timeout(600)
    check('อนุมัติเรียบร้อยแล้ว' in upd.inner_text(), 'overwrite approve ok')
    new = pg.locator('[data-card]').first
    new.locator('[data-act="reject"]').click(); new.locator('[data-rj]').click(); pg.wait_for_timeout(200)
    check(new.locator('[data-reason].err').count() == 1, 'reject needs reason')
    new.locator('[data-reason]').fill('Test'); new.locator('[data-rj]').click(); pg.wait_for_timeout(600)
    check('ไม่อนุมัติแล้ว' in new.inner_text(), 'reject ok')
    uc = pg.locator('[data-user]').first
    uc.locator('[data-uact="approve"]').click(); pg.wait_for_timeout(600)
    check('active' in uc.inner_text(), 'staff approved')
    pg.click('#lang button[data-l="en"]'); pg.wait_for_timeout(1200)
    check('Venues to review' in pg.inner_text('main') and 'Review' in pg.inner_text('#tabsMob'), 'English toggle')
    shot(pg, '07_review_en', True)

    # ---- phone inside LINE, staff (Grape only) ----
    pg = page(b, 390, 844, 'mock=1&as=staff&client=1&p=grape&tour=0', mobile=True)
    t = pg.inner_text('#list')
    check('Demo Warehouse Bang Sue' not in t, 'grape staff does not see guava-only venue')
    check('Demo Pharmacy' in t, 'grape staff sees unassigned Bangkok venue')
    check(pg.locator('#tabsMob a[data-v="review"]').count() == 0, 'staff has no review tab')
    shot(pg, '08_phone_map')
    pg.click('#tabsMob a[data-v="add"]'); pg.wait_for_timeout(400)
    check(pg.locator('#pChips [data-p="grape"].on').count() == 1, 'project preselected from link')
    pg.fill('#name_th', 'ร้านทดสอบมือถือ'); pg.wait_for_timeout(600)
    shot(pg, '09_phone_form', True)
    check(pg.locator('h2').count() == 0, 'no duplicate form title')
    check(pg.is_hidden('#name_en'), 'optional fields folded away')
    pg.goto('https://app.local/index.html?mock=1&as=staff&client=1&p=grape&tour=0'); pg.wait_for_timeout(900)
    pg.click('#tabsMob a[data-v="add"]'); pg.wait_for_timeout(400)
    check(pg.input_value('#name_th') == 'ร้านทดสอบมือถือ', 'unsent draft restored after reload')
    pg.click('[data-add="grape"]'); pg.select_option('select[data-k="task_type"]', 'Labelling'); pg.wait_for_timeout(150)
    pg.fill('input[data-k="name"]', 'Labelling cartons'); pg.dispatch_event('input[data-k="name"]', 'change')
    pg.click('button[data-k="posture"][data-val="sitting"]'); pg.click('button[data-k="movement"][data-val="stationary"]')
    pg.fill('#c_name', 'คุณสมชาย (เจ้าของ)'); pg.fill('#c_phone', '12'); pg.fill('#c_line', 'somchai01')
    pg.click('#saveBtn'); pg.wait_for_timeout(300)
    check(pg.locator('#c_phone.err').count() == 1 and pg.locator('#confirmSheet').count() == 0, 'bad phone number blocked')
    pg.fill('#c_phone', '081-234-5678')
    pg.click('#saveBtn'); pg.wait_for_timeout(300)
    sheet0 = pg.inner_text('#confirmSheet') if pg.locator('#confirmSheet').count() else ''
    check('คุณสมชาย (เจ้าของ) · Tel 081-234-5678 · LINE somchai01' in sheet0, 'contact name, phone and LINE ID in the message')
    sheet = pg.inner_text('#confirmSheet') if pg.locator('#confirmSheet').count() else ''
    check('อัตโนมัติ' in sheet and 'แก้ไขภายหลัง' in sheet, 'confirm sheet shows auto-post disclaimer')
    check('NEW VENUE' in sheet and 'ร้านทดสอบมือถือ' in sheet, 'confirm sheet previews the LINE message')
    shot(pg, '11_confirm')
    pg.click('#cGo'); pg.wait_for_timeout(300)
    shot(pg, '12_busy')
    check(pg.locator('#busy').count() == 1 and 'กำลังบันทึก' in pg.inner_text('#busy'), 'progress screen while saving')
    pg.wait_for_timeout(1800)
    check(pg.locator('#busy').count() == 0, 'progress screen closes after save')
    check('เข้ากลุ่ม LINE แล้ว' in pg.inner_text('main'), 'posted to LINE group inside LINE (after save)')
    shot(pg, '10_phone_saved')
    # ---- conflict keeps what staff typed ----
    pg.goto('https://app.local/index.html?mock=1&as=staff&client=1&p=grape&tour=0'); pg.wait_for_timeout(900)
    pg.locator('.vcard', has_text='Demo Pharmacy').first.click(); pg.wait_for_timeout(400)
    pg.click('#edit'); pg.wait_for_timeout(400)
    check(pg.input_value('#c_name') == 'คุณเอ' and pg.input_value('#c_phone') == '080-000-0000', 'old contact text split into name and phone')
    pg.fill('#c_name', 'คุณดี'); pg.fill('#c_phone', '089-999-9999'); pg.fill('#c_line', 'khundee')
    pg.evaluate("() => { const v = GV_MOCK._venues.find(x => x.name_en === 'Demo Pharmacy'); v.version = (v.version || 1) + 5; v.industry = 'Clinic'; }")
    save(pg)
    check('ยังอยู่ครบ' in pg.inner_text('#formMsg') and 'Clinic' in pg.inner_text('#formMsg'), 'conflict shows the other person\'s change')
    check(pg.input_value('#c_phone') == '089-999-9999' and pg.input_value('#c_line') == 'khundee', 'conflict keeps typed input')
    save(pg)
    check('สำเร็จ' in pg.inner_text('main'), 'save works after conflict')
    # ---- app left open: sign-in about to expire -> renews and returns to the form with typed data ----
    pg = page(b, 390, 844, 'mock=1&as=staff&client=1&p=grape&tour=0&exp=200', mobile=True)
    pg.click('#tabsMob a[data-v="add"]'); pg.wait_for_timeout(400)
    pg.fill('#name_th', 'ร้านเปิดค้างไว้'); pg.wait_for_timeout(600)
    pg.evaluate("() => { window.__S = 1; }")
    pg.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(300)
    check(pg.evaluate("() => window.__S") == 1, 'no renewal while staff is typing')
    pg.evaluate("() => { document.querySelector('#name_th').blur(); }")
    pg.evaluate("() => { const d = new Date(Date.now() + 61000); const N = Date.now; Date.now = () => N() + 61000; }")
    with pg.expect_navigation(timeout=5000):
        pg.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
    pg.wait_for_timeout(1200)
    check(pg.locator('#name_th').count() == 1 and pg.input_value('#name_th') == 'ร้านเปิดค้างไว้', 'after renewal: back on the form, typed data kept')
    for _ in range(2):
        try:
            with pg.expect_navigation(timeout=2500):
                pg.evaluate("() => { const N = Date.now; Date.now = () => N() + 61000; document.dispatchEvent(new Event('visibilitychange')); }")
            pg.wait_for_timeout(1000)
        except Exception: pass
    check('ไม่สำเร็จ' in pg.inner_text('#banner'), 'renewal never loops (gives a clear message)')
    # ---- data refreshes when coming back to the app ----
    pg = page(b, 390, 844, 'mock=1&as=staff&client=1&p=grape&tour=0', mobile=True)
    pg.evaluate("() => { GV_MOCK._venues[0].name_en = 'Renamed While Away'; const N = Date.now; Date.now = () => N() + 6 * 60000; document.dispatchEvent(new Event('visibilitychange')); }")
    pg.wait_for_timeout(1000)
    check('Renamed While Away' in pg.inner_text('#list'), 'map data refreshes when returning after a while')
    # ---- walkthrough on first login ----
    pg = page(b, 390, 844, 'mock=1&as=staff&client=1&p=grape', mobile=True)
    check(pg.locator('#tour').count() == 1, 'walkthrough shown on first login')
    shot(pg, '12_tour_step1')
    pg.click('#tour [data-tl="en"]'); pg.wait_for_timeout(200)
    check('Venues on the map' in pg.inner_text('#tour'), 'walkthrough switches language')
    for i in range(7):
        if i == 1: shot(pg, '13_tour_filter')
        if i == 5: check('Authorized staff review it' in pg.inner_text('#tour'), 'walkthrough says authorized personnel review')
        if pg.locator('#tNext').count(): pg.click('#tNext'); pg.wait_for_timeout(150)
    check(pg.locator('#tour').count() == 0, 'walkthrough closes')
    pg.reload(); pg.wait_for_timeout(900)
    check(pg.locator('#tour').count() == 0, 'walkthrough only once')
    pg.click('#helpBtn'); pg.wait_for_timeout(200)
    check(pg.locator('#tour').count() == 1, 'help button replays walkthrough')
    # ---- first-time user ----
    pg = page(b, 390, 844, 'mock=1&as=new&client=1', mobile=True)
    pg.click('#reqBtn'); pg.wait_for_timeout(200)
    check(pg.locator('#nick.err').count() == 1, 'nickname required')
    pg.fill('#nick', 'นก'); pg.click('#reqBtn'); pg.wait_for_timeout(500)
    check('ส่งคำขอเรียบร้อยแล้ว' in pg.inner_text('main'), 'access request -> waiting screen, no data')
    check(pg.locator('#tabsMob a').count() == 0, 'no tabs before approval')
    shot(pg, '11_onboarding_wait')
    b.close()

print('\nERRORS:' if errors else '\nno page errors', *errors, sep='\n')
sys.exit(1 if errors else 0)
