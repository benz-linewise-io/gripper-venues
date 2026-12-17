# Screenshots for the Thai internal-team guide (0.7.2) (demo mode, invented data), with numbered red markers.
# Run: python3 tests/guide_shots_internal.py <leaflet_dist_dir> <out_dir> <fake_camera.mjpeg>
import sys, os, mimetypes
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), '..')
LF, OUT, CAM = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)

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

MARK_JS = """(items) => {
  document.querySelectorAll('.gmark').forEach(e => e.remove());
  items.forEach(([sel, n, pad]) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : null; if (!el) return;
    const r = el.getBoundingClientRect(), p = pad == null ? 4 : pad;
    const box = document.createElement('div'); box.className = 'gmark';
    box.style.cssText = `position:fixed;left:${r.left - p}px;top:${r.top - p}px;width:${r.width + 2 * p}px;height:${r.height + 2 * p}px;border:3px solid #e11d2e;border-radius:12px;z-index:99999;pointer-events:none;box-sizing:border-box`;
    const b = document.createElement('div'); b.className = 'gmark'; b.textContent = n;
    b.style.cssText = `position:fixed;left:${r.left - p - 9}px;top:${r.top - p - 11}px;width:22px;height:22px;border-radius:50%;background:#e11d2e;color:#fff;font:800 13px/22px system-ui;text-align:center;z-index:100000;pointer-events:none`;
    document.body.appendChild(box); document.body.appendChild(b);
  });
}"""

def shot(pg, name, marks=None, clip=None):
    pg.evaluate(MARK_JS, marks or [])
    pg.wait_for_timeout(150)
    pg.screenshot(path=os.path.join(OUT, name + '.png'), clip=clip)
    pg.evaluate("() => document.querySelectorAll('.gmark').forEach(e => e.remove())")

def ctx(b):
    return b.new_context(ignore_https_errors=True, viewport={'width': 390, 'height': 760}, is_mobile=True, has_touch=True, device_scale_factor=2,
                         geolocation={'latitude': 13.7465, 'longitude': 100.5348, 'accuracy': 9}, permissions=['geolocation', 'camera'])

def open_(c, q):
    pg = c.new_page(); pg.route('**/*', route); pg.on('dialog', lambda d: d.accept())
    pg.goto('https://app.local/index.html?' + q); return pg


def top(pg, h=560): return {'x': 0, 'y': 0, 'width': 390, 'height': h}

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', f'--use-file-for-fake-video-capture={CAM}'])

    # Internal: join with team code, check in without camera, EOD
    c = ctx(b); pg = open_(c, 'mock=1&as=dcnew&p=grape&tour=0&practice=0&client=1'); pg.wait_for_selector('#attInt'); pg.wait_for_timeout(500)
    pg.fill('#attIntCode', 'team1234')
    shot(pg, 'i1_join', [['#attIntCode', '1'], ['#attInt', '2']], top(pg, 600))
    pg.click('#attInt'); pg.wait_for_selector('#attShoot', timeout=8000); pg.wait_for_timeout(900)
    pg.select_option('#attVenue', 'mv1'); pg.wait_for_timeout(200)
    shot(pg, 'i2_checkin', [['#attVenue', '1'], ['#attShoot', '2']], top(pg))
    pg.click('#attShoot'); pg.wait_for_selector('#attSnap'); pg.wait_for_timeout(1500)
    pg.click('#attSnap'); pg.wait_for_selector('#attGo'); pg.wait_for_timeout(700)
    shot(pg, 'i3_confirm', [['#attKit', '1'], ['#attGo', '2'], ['#attSheet .sheetx', '3', 2]])
    pg.click('#attGo'); pg.wait_for_selector('#attEodBtn', timeout=10000); pg.wait_for_timeout(900)
    shot(pg, 'i4_working', [['#attEodBtn', '1']], top(pg))
    pg.click('#attEodBtn'); pg.wait_for_selector('#eGo'); pg.wait_for_timeout(300)
    shot(pg, 'i5_eod', [['#eOther', '1'], ['#eGo', '2']])
    c.close()

    # Supervisor (no camera of their own): team cameras in EOD
    c = ctx(b); pg = open_(c, 'mock=1&as=dcsup&p=grape&tour=0&practice=0&client=1'); pg.wait_for_selector('#attShoot'); pg.wait_for_timeout(900)
    pg.select_option('#attVenue', 'mv1'); pg.click('#attShoot'); pg.wait_for_selector('#attSnap'); pg.wait_for_timeout(1500)
    pg.click('#attSnap'); pg.wait_for_selector('#attGo'); pg.wait_for_timeout(500); pg.click('#attGo')
    pg.wait_for_selector('#attEodBtn', timeout=10000); pg.wait_for_timeout(900); pg.click('#attEodBtn'); pg.wait_for_selector('#eGo'); pg.wait_for_timeout(300)
    pg.locator('[data-cuse]').first.check(); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('#eCams').scrollIntoView({block: 'center'})"); pg.wait_for_timeout(200)
    shot(pg, 'i6_teamcams', [['#eCams .camrow', '1']])
    c.close()

    # Lead: lead tab, board, review queue, bulk, admin code
    c = ctx(b); pg = open_(c, 'mock=1&as=admin&p=grape&tour=0&practice=0&client=1'); pg.wait_for_selector('[data-at=lead]'); pg.wait_for_timeout(600)
    shot(pg, 'l1_open', [['[data-at=lead]', '1']], top(pg, 300))
    pg.click('[data-at=lead]'); pg.wait_for_selector('.qrow', timeout=8000); pg.wait_for_timeout(800)
    pg.evaluate("[...document.querySelectorAll('.att-hrow')].find(r => r.querySelector('.stchip.bad'))?.setAttribute('id','gBad')")
    pg.evaluate("document.querySelector('#gBad')?.scrollIntoView({block: 'center'})"); pg.wait_for_timeout(200)
    shot(pg, 'l2_board', [['#gBad .stchip.bad', '1', 2], ['#gBad [data-close]', '2']])
    q = pg.locator('.qrow[data-q^="VN-TH-92|"]'); q.locator('.qhead').click(); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('.qrow.open').setAttribute('id','gQ'); document.querySelector('#gQ').scrollIntoView({block: 'start'}); window.scrollBy(0, -120)"); pg.wait_for_timeout(200)
    shot(pg, 'l3_review', [['[data-qf]', '1'], ['#gQ [data-d=ack]', '2'], ['#gQ [data-item=travel][data-d=allow]', '3']])
    q.locator('.qhead').click(); pg.wait_for_timeout(200)
    pg.locator('[data-qs]').nth(0).check(); pg.locator('[data-qs]').nth(1).check(); pg.wait_for_timeout(300)
    shot(pg, 'l4_bulk', [['[data-qs]', '1', 4], ['.bulkbar', '2']])
    pg.locator('[data-qs]').nth(0).uncheck(); pg.locator('[data-qs]').nth(1).uncheck(); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelector('#attCodeGo').scrollIntoView({block: 'center'})"); pg.wait_for_timeout(200)
    pg.fill('#attCodeNew', 'xxxxxxxx'); pg.wait_for_timeout(100)
    shot(pg, 'l7_code', [['#attCodeNew', '1'], ['#attCodeGo', '2']])
    c.close()

    # Approvals: link a DC; approve other staff (save bar)
    c = ctx(b); pg = open_(c, 'mock=1&as=admin&p=grape&tour=0&practice=0'); pg.wait_for_selector('#attBody'); pg.wait_for_timeout(400)
    pg.click('#tabsMob a[data-v=review]'); pg.wait_for_timeout(800)
    if pg.locator('[data-rt=u]').count(): pg.click('[data-rt=u]')
    pg.wait_for_selector('.att-ros'); pg.wait_for_timeout(500)
    pg.evaluate("[...document.querySelectorAll('.att-ros')].find(x => x.querySelector('[data-rpick]')).setAttribute('id','gRow')")
    r = pg.locator('#gRow'); opts = r.locator('[data-rpick] option').evaluate_all("os => os.map(o => o.value).filter(Boolean)")
    if opts: r.locator('[data-rpick]').select_option(opts[0])
    if r.locator('[data-rcons]').count(): r.locator('[data-rcons]').check()
    pg.evaluate("document.querySelector('#gRow').scrollIntoView({block: 'center'})"); pg.wait_for_timeout(300)
    shot(pg, 'l5_link', [['#gRow [data-rpick]', '1'], ['#gRow [data-rcons]', '2', 6], ['#gRow [data-rlink]', '3']])
    pg.evaluate("document.querySelectorAll('[data-rcons]:checked').forEach(c => c.click()); document.querySelectorAll('.att-ros input[type=checkbox]:checked').forEach(c => c.click())"); pg.wait_for_timeout(300)
    pg.click('[data-uf=requested]'); pg.wait_for_timeout(400)
    pg.evaluate("document.querySelector('[data-uf=requested]').scrollIntoView({block: 'start'}); window.scrollBy(0, -60)"); pg.wait_for_timeout(200)
    pg.locator('[data-r=grape_lead]').first.click(); pg.wait_for_timeout(400)
    pg.evaluate("document.querySelector('[data-r=grape_lead]').setAttribute('id','gRole')")
    shot(pg, 'l6_staff', [['[data-uf=requested]', '1'], ['#gRole', '2'], ['#uSave', '3']])
    c.close()
    b.close()
print('done')
