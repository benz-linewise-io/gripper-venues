# Grape attendance UI test in demo mode (headless Chromium with a fake camera).
# Run: python3 tests/attend_ui.py <leaflet_dist_dir> <out_dir>
import sys, os, mimetypes, time, json
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), '..')
LF, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
errors, timings = [], {}

def route(r):
    u = r.request.url
    if u.startswith('https://app.local/'):
        p = os.path.join(ROOT, u.split('https://app.local/')[1].split('?')[0] or 'index.html')
        return r.fulfill(path=p, content_type=mimetypes.guess_type(p)[0] or 'text/plain')
    if 'leaflet.min.js' in u: return r.fulfill(path=os.path.join(LF, 'leaflet.js'), content_type='application/javascript')
    if 'leaflet.min.css' in u: return r.fulfill(path=os.path.join(LF, 'leaflet.css'), content_type='text/css')
    if 'line-scdn' in u: return r.fulfill(status=200, body=b'', content_type='application/javascript')
    if 'tile.openstreetmap' in u or 'leaflet/1.9.4/images' in u: return r.fulfill(status=200, body=b'', content_type='image/png')
    return r.abort()

def check(cond, msg):
    print(('ok  ' if cond else 'FAIL') + ' ' + msg)
    if not cond: errors.append('assert: ' + msg)

def overflow(pg, label):
    bad = pg.evaluate("""() => { const W = innerWidth, out = [];
      if (document.documentElement.scrollWidth > W + 1) out.push('page scrolls sideways ' + document.documentElement.scrollWidth + '>' + W);
      document.querySelectorAll('button, .btn, select, input, .stchip, .att-hrow, .card').forEach(el => { const r = el.getBoundingClientRect();
        if (r.width && !el.closest('.fchips') && (r.right > W + 1 || r.left < -1)) out.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right)); });
      return out.slice(0, 5); }""")
    check(not bad, f'{label}: nothing off screen {bad if bad else ""}')

def ctx(b, w, h, mobile=True, lat=13.7465, lng=100.5348):
    c = b.new_context(ignore_https_errors=True, viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, device_scale_factor=2,
                      geolocation={'latitude': lat, 'longitude': lng, 'accuracy': 12}, permissions=['geolocation', 'camera'])
    return c

def open_(c, q):
    pg = c.new_page(); pg.route('**/*', route)
    pg.on('pageerror', lambda e: errors.append(f'{q}: {e} {getattr(e, "stack", "")[:300]}'))
    pg.on('console', lambda m: m.type == 'error' and errors.append(f'{q}: console {m.text}'))
    pg.on('dialog', lambda d: d.accept())
    t0 = time.time(); pg.goto('https://app.local/index.html?' + q)
    return pg, t0

def shot(pg, name): pg.screenshot(path=os.path.join(OUT, name + '.png'))

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    for (W, H, tag) in [(375, 667, 'se'), (390, 844, 'i14'), (360, 740, 'and')]:
        c = ctx(b, W, H)
        pg, t0 = open_(c, 'mock=1&as=dc&p=grape&tour=0&client=1')
        pg.wait_for_selector('#attShoot', timeout=8000); timings[f'{tag}_first_open_ms'] = round((time.time() - t0) * 1000)
        check(pg.locator('.tabs a[data-v=work].on').count() == 1, f'{tag}: Grape link opens the check-in tab')
        check(pg.locator('.att-practice').count() == 1, f'{tag}: practice banner shown')
        pg.wait_for_timeout(700)
        check('ร่วมแสงศิลป์' in pg.inner_text('#attLoc'), f'{tag}: nearest venue suggested from GPS')
        check(pg.locator('.warnbox').filter(has_text='2 สถานที่').count() == 1, f'{tag}: two branches 20 m apart -> must pick')
        shot(pg, f'{tag}_01_checkin'); overflow(pg, f'{tag} check-in screen')
        pg.click('#attShoot'); pg.wait_for_timeout(300)
        check(pg.locator('#attVenue.err').count() == 1, f'{tag}: no venue picked -> highlighted, camera not opened')
        pg.select_option('#attVenue', 'mv1'); pg.wait_for_timeout(200)
        pg.click('#attShoot'); pg.wait_for_selector('#attSnap', timeout=5000); pg.wait_for_timeout(800)
        shot(pg, f'{tag}_02_camera'); overflow(pg, f'{tag} camera')
        check(pg.locator('#attCam input[type=file]').count() == 0, f'{tag}: no gallery/file picker in the camera')
        pg.click('#attSnap'); pg.wait_for_selector('#attGo', timeout=5000); pg.wait_for_timeout(300)
        src = pg.get_attribute('#attPrev', 'src') or ''
        check(src.startswith('data:image/jpeg') and len(src) < 290000, f'{tag}: stamped JPEG ≤ ~200 KB ({len(src)//1024} KB base64)')
        shot(pg, f'{tag}_03_confirm'); overflow(pg, f'{tag} confirm sheet')
        t1 = time.time(); pg.click('#attGo')
        pg.wait_for_selector('#attGo .att-spin', timeout=1500); timings[f'{tag}_spinner_ms'] = round((time.time() - t1) * 1000)
        check(pg.locator('#attGo').is_disabled(), f'{tag}: confirm button shows a spinner and is locked while sending')
        pg.wait_for_selector('#attDone', timeout=8000); shot(pg, f'{tag}_03b_sent')
        check('ส่งแล้ว' in pg.inner_text('#attDone'), f'{tag}: "sent" confirmation before closing')
        pg.wait_for_selector('#attEodBtn', timeout=8000); pg.wait_for_timeout(600)   # mock close = reload
        posted = pg.evaluate("JSON.parse(sessionStorage.getItem('mock_posted') || '[]')")
        check(len(posted) >= 1 and 'เข้างาน' in posted[-1] and 'ร่วมแสงศิลป์ 1' in posted[-1] and '[image https://lh3' in posted[-1], f'{tag}: check-in posted to the group: {posted[-1][:60] if posted else ""!r}')
        check(pg.evaluate("+(sessionStorage.getItem('mock_closed') || 0)") >= 1, f'{tag}: app closed after check-in')
        check('ร่วมแสงศิลป์ 1' in pg.inner_text('.att-open'), f'{tag}: open session shown')
        check(pg.locator('.att-open .stchip.bad').count() == 0, f'{tag}: sent without error')
        shot(pg, f'{tag}_04_working'); overflow(pg, f'{tag} working screen')
        pg.click('#attEodBtn'); pg.wait_for_selector('#eGo')
        pg.click('#eGo'); pg.wait_for_timeout(150)
        check(pg.locator('#eHH.err').count() == 1, f'{tag}: EOD hours required (hour picker)')
        pg.select_option('#eHH', '6'); pg.select_option('#eHM', '30'); pg.wait_for_timeout(100)
        check('6 ชม. 30 นาที' in pg.inner_text('#eHT'), f'{tag}: total shown as hours + minutes')
        pg.click('[data-c=damaged]'); pg.click('#eGo'); pg.wait_for_timeout(150)
        check(pg.locator('#eNote.err').count() == 1, f'{tag}: damaged kit needs a note')
        pg.fill('#eNote', 'สายกล้องหลวม'); shot(pg, f'{tag}_05_eod'); overflow(pg, f'{tag} EOD sheet')
        pg.click('#eGo'); pg.wait_for_selector('#attDone', timeout=8000); pg.wait_for_selector('#attShoot', timeout=8000); pg.wait_for_timeout(700)
        posted = pg.evaluate("JSON.parse(sessionStorage.getItem('mock_posted') || '[]')")
        check(len(posted) >= 2 and 'เลิกงาน' in posted[-1] and '6 ชม. 30 นาที' in posted[-1] and 'สายกล้องหลวม' in posted[-1], f'{tag}: EOD posted to the group')
        last = posted[-1] if posted else ''
        check('ธ.ค.' in last or '256' in last, f'{tag}: EOD message has the date')
        check('GRA-TH' in last and 'Ref:' in last, f'{tag}: EOD message has DC ID and Ref')
        check('⚠️ ต้องตรวจ' in last and 'มากกว่าเวลาที่อยู่หน้างาน' in last, f'{tag}: EOD message warns filmed hours > time on site')
        check('อุปกรณ์ชำรุด' in last, f'{tag}: EOD message warns kit damaged')
        check(pg.locator('#attShoot').count() == 1, f'{tag}: after EOD, ready for the next venue')
        pg.click('#attShoot'); pg.wait_for_selector('#agGo', timeout=3000)
        check('เลิกงานที่' in pg.inner_text('#attSheet'), f'{tag}: second check-in asks first (already finished a venue today)')
        overflow(pg, f'{tag} check-in again prompt'); pg.click('#agX'); pg.wait_for_timeout(200)
        check(pg.locator('#attCam').count() == 0, f'{tag}: cancel keeps the camera closed')
        check('6.5' in pg.inner_text('#attBody'), f'{tag}: history shows hours (practice list open on practice day)')
        check(pg.locator('.tabs a[data-v=map].on').count() == 0, f'{tag}: never fell back to the map')
        shot(pg, f'{tag}_06_after_eod'); overflow(pg, f'{tag} after EOD')
        # second open from cache (warm)
        pg2, t2 = open_(c, 'mock=1&as=dc&p=grape&tour=0&client=1')
        pg2.evaluate("() => { window.__sawMap = false; new MutationObserver(() => { if (document.getElementById('map')) window.__sawMap = true; }).observe(document.body, { childList: true, subtree: true }); }")
        pg2.wait_for_selector('#attBody .card', timeout=8000); pg2.wait_for_timeout(1500)
        check(not pg2.evaluate('window.__sawMap'), f'{tag}: reopening the Grape link never flashes the map')
        timings[f'{tag}_reopen_cached_ms'] = round((time.time() - t2) * 1000)
        c.close()

    # ---- offline: saved on phone, sent later ----
    c = ctx(b, 390, 844)
    pg, _ = open_(c, 'mock=1&as=dc&p=grape&tour=0&client=1'); pg.wait_for_selector('#attShoot')
    pg.wait_for_timeout(700); pg.select_option('#attVenue', 'mv1'); pg.evaluate('window.__offline = true')
    pg.click('#attShoot'); pg.wait_for_selector('#attSnap'); pg.wait_for_timeout(600); pg.click('#attSnap'); pg.wait_for_selector('#attGo'); pg.click('#attGo')
    pg.wait_for_timeout(1500)
    check(pg.locator('#attDone').count() == 0, 'offline: app does not close, nothing posted yet')
    txt = pg.inner_text('#attBody')
    check('รอส่ง' in txt or 'บันทึกในเครื่อง' in txt, 'offline: shows saved on phone / waiting to send')
    check(pg.locator('#attEodBtn').count() == 1, 'offline: can continue working (open session from the phone)')
    check(pg.locator('.tabs .dot').count() >= 1, 'offline: tab badge counts unsent items')
    shot(pg, 'offline_01_pending')
    pg.add_init_script('window.__offline = true')
    pg.reload(); pg.wait_for_selector('#attBody .card', timeout=8000); pg.wait_for_timeout(600)
    check(pg.evaluate("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('gv_att_ob:'))) || '[]').length") == 1, 'offline: entry survives closing the app')
    pg.evaluate('window.__offline = false'); pg.evaluate("window.dispatchEvent(new Event('online'))"); pg.wait_for_timeout(1500)
    check(pg.evaluate("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('gv_att_ob:'))) || '[]').length") == 0, 'back online: sent and cleared')
    check(pg.locator('.att-open .stchip').count() == 0 or 'ส่งแล้ว' in pg.inner_text('#attBody'), 'back online: marked sent')
    shot(pg, 'offline_02_sent'); c.close()

    # ---- camera denied ----
    c = b.new_context(ignore_https_errors=True, viewport={'width': 375, 'height': 667}, is_mobile=True, has_touch=True, geolocation={'latitude': 13.7465, 'longitude': 100.5348}, permissions=['geolocation'])
    pg, _ = open_(c, 'mock=1&as=dc&p=grape&tour=0&client=1'); pg.wait_for_selector('#attShoot'); pg.wait_for_timeout(500)
    pg.evaluate("() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); }")
    pg.select_option('#attVenue', 'mv1'); pg.click('#attShoot'); pg.wait_for_timeout(500)
    check(pg.locator('.att-camerr').count() == 1, 'camera denied: help screen, no gallery fallback')
    shot(pg, 'camera_denied'); overflow(pg, 'camera denied'); c.close()

    # ---- opened outside the group chat (no client=1): saved, and the DC is told it was not posted ----
    c = ctx(b, 375, 667)
    pg, _ = open_(c, 'mock=1&as=dc&p=grape&tour=0'); pg.wait_for_selector('#attShoot', timeout=8000); pg.wait_for_timeout(600)
    pg.select_option('#attVenue', 'mv1'); pg.click('#attShoot'); pg.wait_for_selector('#attSnap', timeout=5000); pg.wait_for_timeout(500)
    pg.click('#attSnap'); pg.wait_for_selector('#attGo', timeout=5000); pg.click('#attGo')
    pg.wait_for_selector('#attDone', timeout=8000)
    check('ยังไม่ได้โพสต์ในกลุ่ม' in pg.inner_text('#attDone'), 'outside the chat: told it was saved but not posted')
    shot(pg, 'nopost_01'); c.close()

    # ---- active staff who is not linked yet, on the Grape link: check-in tab shows "ask your lead to link you" ----
    c = ctx(b, 375, 667)
    pg, _ = open_(c, 'mock=1&as=dcnew&p=grape&tour=0'); pg.wait_for_selector('#attAgain', timeout=8000)
    check(pg.locator('.tabs a[data-v=work]').count() == 1, 'not-linked staff on the Grape link: check-in tab is there')
    check('ยังเชื่อมบัญชีไม่เสร็จ' in pg.inner_text('main'), 'not-linked staff: told to ask the lead')
    c.close()

    # ---- lead ----
    c = ctx(b, 390, 844)
    pg, _ = open_(c, 'mock=1&as=admin&p=grape&tour=0'); pg.wait_for_selector('#attBody')
    pg.click('[data-at=lead]'); pg.wait_for_selector('#attReview .qrow', timeout=6000)
    check(pg.locator('#attLinkMoved').count() == 0, 'lead tab: old link note gone')
    check(not pg.is_visible('#attManual'), 'lead tab: manual entry starts collapsed')
    shot(pg, 'lead_01'); overflow(pg, 'lead view')
    pg.click('[data-sec=lmanual]'); pg.wait_for_timeout(200)
    check(pg.is_visible('#attManual'), 'lead tab: tap heading opens manual entry')
    pg.locator('#attManual').scroll_into_view_if_needed(); shot(pg, 'lead_02_manual')
    pg.click('#mGo'); pg.wait_for_timeout(150)
    check(pg.locator('#mWhy.err').count() == 1, 'lead manual: reason required')
    pg.click('[data-sec=lq]'); pg.wait_for_timeout(200)
    check(not pg.is_visible('#attReview .qrow'), 'lead tab: review queue collapses')
    pg.reload(); pg.wait_for_selector('#attBody'); pg.click('[data-at=lead]'); pg.wait_for_selector('[data-sec=lq]', timeout=6000); pg.wait_for_timeout(800)
    check(not pg.is_visible('#attReview .qrow') and pg.is_visible('#attManual'), 'lead tab: open/closed sections remembered')
    pg.click('[data-sec=lq]'); pg.click('[data-sec=lmanual]')
    full = os.path.join(OUT, 'lead_full.png'); pg.screenshot(path=full, full_page=True)
    c.close()

    # ---- Grape DC roster: Review → Staff (one place to link), linked hidden by default, link many at once ----
    for (W, H, tag) in [(320, 640, 'xs'), (390, 844, 'i14')]:
        c = ctx(b, W, H)
        pg, _ = open_(c, 'mock=1&as=admin&p=grape&tour=0'); pg.wait_for_selector('#attBody')
        pg.click('#tabsMob a[data-v=review]'); pg.wait_for_timeout(800)
        if pg.locator('[data-rt=u]').count(): pg.click('[data-rt=u]')
        pg.wait_for_selector('.att-ros', timeout=8000); pg.wait_for_timeout(600)
        check(pg.locator('.att-ros').count() == 4, f'{tag} roster: linked rows hidden, 4 to do ({pg.locator(".att-ros").count()})')
        check('5/9' in pg.inner_text('#grapeRoster'), f'{tag} roster: linked count')
        overflow(pg, f'{tag} roster'); shot(pg, f'roster_{tag}_01')
        if tag == 'i14':
            fon = pg.locator('.att-ros', has_text='(ฝน)')
            check(fon.locator('[data-rpick]').input_value() == 'Ureq2' and fon.locator('[data-rsel]').is_checked(), 'roster: same-nickname request suggested and ticked')
            check('Fon' not in pg.inner_text('.ulist'), 'roster: request matching a DC nickname is not repeated in the other-staff list')
            check('(1)' in pg.inner_text('#rosBar'), 'roster: bar shows 1 selected')
            r8 = pg.locator('.att-ros', has_text='(เอช)')
            r8.locator('[data-rsel]').click(); pg.wait_for_timeout(150)
            check(not r8.locator('[data-rsel]').is_checked() and r8.locator('[data-rpick].err').count() == 1, 'roster: tick needs a LINE pick first')
            r8.locator('[data-rpick]').select_option('Ureq1'); pg.wait_for_timeout(150)
            check(r8.locator('[data-rsel]').is_checked() and '(2)' in pg.inner_text('#rosBar'), 'roster: picking ticks the row, bar shows 2')
            shot(pg, 'roster_i14_02_bar')
            pg.click('#rosGo'); pg.wait_for_timeout(150)
            check(pg.locator('#rosBar .att-chk.errtxt').count() == 1, 'roster: consent confirmation required when missing')
            pg.check('#rosCons'); pg.click('#rosGo'); pg.wait_for_selector('#gvBusy', timeout=2000)
            check(True, 'roster: busy overlay while linking')
            pg.wait_for_selector('.gvtoast', timeout=8000); pg.wait_for_timeout(1200)
            check('7/9' in pg.inner_text('#grapeRoster'), 'roster: both linked in one go')
            pg.click('#rosHideL'); pg.wait_for_timeout(300)
            check(pg.locator('.att-ros').count() == 9 and 'Ton' in pg.inner_text('#grapeRoster'), 'roster: show linked reveals everyone')
            shot(pg, 'roster_i14_03_linked')
        c.close()
    # ---- review queue (Phase 2): compact rows, filters, bulk ----
    for (W, H, tag) in [(320, 640, 'xs'), (375, 667, 'se')]:
        c = ctx(b, W, H)
        pg, _ = open_(c, 'mock=1&as=admin&p=grape&tour=0'); pg.wait_for_selector('#attBody')
        pg.click('[data-at=lead]'); pg.wait_for_selector('.qrow', timeout=6000)
        check(pg.locator('.qrow').count() == 6, f'{tag} review: six days listed')
        check('ต้องตรวจ (6)' in pg.inner_text('#attReview'), f'{tag} review: count in heading')
        check(not pg.is_visible('.qrow .qbody'), f'{tag} review: rows start compact')
        overflow(pg, f'{tag} review queue'); shot(pg, f'review_{tag}_01')
        if tag == 'se':
            pg.click('[data-qf=late]'); pg.wait_for_timeout(200)
            check(pg.locator('.qrow').count() == 4, 'review: filter "late" shows 4')
            pg.check('#qAll'); pg.wait_for_timeout(150)
            check('รับทราบ (4)' in pg.inner_text('#qBar'), 'review: select all → acknowledge 4')
            shot(pg, 'review_se_02_bulkbar')
            pg.click('[data-bulk=ack]'); pg.wait_for_selector('#gvBusy', timeout=2000)
            check(True, 'review: busy overlay while saving')
            pg.wait_for_selector('.gvtoast', timeout=8000); pg.wait_for_timeout(600)
            check('บันทึกแล้ว' in pg.inner_text('.gvtoast'), 'review: toast confirms')
            check(pg.locator('[data-qf=late]').count() == 0, 'review: no late items left, chip gone')
            pg.locator('.qrow', has_text='สอง').locator('.qhead').click(); pg.wait_for_timeout(200)
            check(pg.is_visible('.qrow.open .qbody'), 'review: tap row expands details')
            pg.locator('.qrow.open [data-d=approve]').click(); pg.wait_for_selector('#decWhy')
            pg.click('#decGo'); pg.wait_for_timeout(150)
            check(pg.locator('#decWhy.err').count() == 1, 'review: reason required for extra OT')
            pg.fill('#decWhy', 'งานเสร็จช้า ร้านขอให้อยู่ต่อ'); pg.click('#decGo'); pg.wait_for_selector('.gvtoast', timeout=8000); pg.wait_for_timeout(600)
            check(pg.locator('#attSheet').count() == 0, 'review: decision saved, sheet closed')
            pg.click('[data-qf=travel]'); pg.wait_for_timeout(200); n = pg.locator('.qrow').count()
            pg.check('#qAll'); pg.click('[data-bulk=deny]'); pg.wait_for_selector('#decWhy')
            pg.fill('#decWhy', 'ไม่ผ่านเงื่อนไข'); pg.click('#decGo'); pg.wait_for_selector('.gvtoast', timeout=8000); pg.wait_for_timeout(800)
            check(pg.locator('[data-qf=travel]').count() == 0, f'review: bulk travel decision for {n} rows with one reason')
            check(pg.locator('[data-closeq]').count() == 1, 'review: missing EOD offers close-for-them')
            shot(pg, 'review_se_03_after')
        c.close()

    # ---- tapping the check-in tab while the app is still loading: it must stay there ----
    c = ctx(b, 390, 844)
    pg, _ = open_(c, 'mock=1&as=admin&p=all&tour=0'); pg.wait_for_selector('#list', timeout=8000); pg.wait_for_timeout(1500)
    pg2, _ = open_(c, 'mock=1&as=admin&p=all&tour=0')
    pg2.wait_for_selector('#tabsMob a[data-v=work]', timeout=8000); pg2.click('#tabsMob a[data-v=work]')
    pg2.wait_for_timeout(3000)
    check(pg2.locator('#tabsMob a[data-v=work].on').count() == 1 and pg2.locator('#map').count() == 0, 'tab tapped during loading stays (no jump back to the map)')
    c.close()

    # ---- supervisor (SUP row, no camera) ----
    c = ctx(b, 390, 844)
    pg, _ = open_(c, 'mock=1&as=dcsup&p=grape&tour=0&client=1'); pg.wait_for_selector('#attShoot', timeout=8000); pg.wait_for_timeout(600)
    pg.select_option('#attVenue', 'mv1'); pg.click('#attShoot'); pg.wait_for_selector('#attSnap', timeout=5000); pg.wait_for_timeout(600)
    pg.click('#attSnap'); pg.wait_for_selector('#attGo', timeout=5000)
    check(pg.eval_on_selector('#attKit', 'e => e.value') == 'NONE' and 'ไม่มีกล้อง' in pg.inner_text('#attKit'), 'supervisor: camera defaults to "no camera"')
    shot(pg, 'sup_01_confirm'); pg.click('#attGo'); pg.wait_for_selector('#attEodBtn', timeout=10000); pg.wait_for_timeout(600)
    posted = pg.evaluate("JSON.parse(sessionStorage.getItem('mock_posted') || '[]')")
    check(posted and 'ไม่มีกล้อง (หัวหน้างาน)' in posted[-1], 'supervisor: group post says no camera')
    pg.click('#attEodBtn'); pg.wait_for_selector('#eGo', timeout=5000)
    check(not pg.is_visible('#eSd') and not pg.is_visible('#eCond') and pg.locator('.camrow').count() == 10, 'supervisor EOD: no own-camera questions, 10 team cameras listed')
    pg.click('#eGo'); pg.wait_for_timeout(300)
    check(pg.is_visible('#camErr'), 'supervisor EOD: at least one camera required')
    for k in ['GR01', 'GR02', 'GR03']: pg.locator(f'.camrow[data-kit={k}] [data-cuse]').check()
    pg.select_option('#cGR01H', '7'); pg.select_option('#cGR01M', '30'); pg.locator('.camrow[data-kit=GR01] [data-csd="1"]').click()
    pg.click('#camCopy'); pg.wait_for_timeout(200)
    check(pg.input_value('#cGR03H') == '7' and pg.input_value('#cGR03M') == '30', 'supervisor EOD: copy hours to other ticked cameras')
    check('3 ตัว' in pg.inner_text('#camTot') and '22 ชม. 30 นาที' in pg.inner_text('#camTot'), 'supervisor EOD: running total ' + pg.inner_text('#camTot'))
    pg.locator('.camrow[data-kit=GR02] [data-ccond] [data-c=damaged]').click()
    pg.click('#eGo'); pg.wait_for_timeout(300)
    check(pg.locator('.camrow[data-kit=GR02] [data-cnote].err').count() == 1, 'supervisor EOD: damaged camera needs a note')
    pg.fill('.camrow[data-kit=GR02] [data-cnote]', 'เลนส์มีรอย')
    shot(pg, 'sup_02_eod'); pg.click('#eGo'); pg.wait_for_timeout(2500)
    posted = pg.evaluate("JSON.parse(sessionStorage.getItem('mock_posted') || '[]')")
    msg = posted[-1] if posted else ''
    check('กล้องทีม 3 ตัว' in msg and '• GR01 7 ชม. 30 นาที · SD 2' in msg and 'กล้องชำรุด: GR02' in msg, 'supervisor: EOD post lists each camera: ' + msg[:200])
    c.close()

    # ---- Guava link: no attendance tab for plain staff ----
    c = ctx(b, 390, 844)
    pg, _ = open_(c, 'mock=1&as=staff&p=guava&tour=0'); pg.wait_for_timeout(1200)
    check(pg.locator('.tabs a[data-v=work]').count() == 0, 'Guava link: no check-in tab for non-Grape staff')
    c.close()
    b.close()

print('timings', json.dumps(timings))
print('\n' + ('ALL OK' if not errors else 'ERRORS:\n' + '\n'.join(errors)))
sys.exit(1 if errors else 0)
