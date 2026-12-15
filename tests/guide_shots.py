# Screenshots for the Thai attendance guides (demo mode, invented data), with numbered red markers.
# Run: python3 tests/guide_shots.py <leaflet_dist_dir> <out_dir> <fake_camera.mjpeg>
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

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', f'--use-file-for-fake-video-capture={CAM}'])

    # DC: first time — request access
    c = ctx(b); pg = open_(c, 'mock=1&as=new&p=grape&tour=0&client=1'); pg.wait_for_selector('#reqBtn'); pg.fill('#nick', 'ต้น')
    shot(pg, 'dc1_request', [['#nick', '1'], ['#reqBtn', '2']], {'x': 0, 'y': 0, 'width': 390, 'height': 300}); c.close()

    # DC: check-in flow
    c = ctx(b); pg = open_(c, 'mock=1&as=dc&p=grape&tour=0&client=1'); pg.wait_for_selector('#attShoot'); pg.wait_for_timeout(900)
    pg.select_option('#attVenue', 'mv1'); pg.wait_for_timeout(200)
    shot(pg, 'dc2_checkin', [['#attVenue', '1'], ['#attShoot', '2']], {'x': 0, 'y': 0, 'width': 390, 'height': 560})
    pg.click('#attShoot'); pg.wait_for_selector('#attSnap'); pg.wait_for_timeout(1500)
    shot(pg, 'dc3_camera', [['#attSnap', '1', 6]])
    pg.click('#attSnap'); pg.wait_for_selector('#attGo'); pg.wait_for_timeout(400)
    shot(pg, 'dc4_confirm', [['#attKit', '1'], ['#attGo', '2']])
    pg.click('#attGo'); pg.wait_for_selector('#attDone'); pg.wait_for_timeout(200)
    shot(pg, 'dc5_sent', [], {'x': 0, 'y': 180, 'width': 390, 'height': 360})
    pg.wait_for_selector('#attEodBtn', timeout=8000); pg.wait_for_timeout(700)
    shot(pg, 'dc6_working', [['#attEodBtn', '1'], ['#attFix', '2', 2]], {'x': 0, 'y': 0, 'width': 390, 'height': 560})
    pg.click('#attEodBtn'); pg.wait_for_selector('#eGo')
    pg.select_option('#eHH', '6'); pg.select_option('#eHM', '30'); pg.click('[data-sd="1"]'); pg.click('[data-sd="1"]'); pg.wait_for_timeout(200)
    shot(pg, 'dc7_eod', [['.sheet .att-hm', '1'], ['.sheet .stepper', '2'], ['#eCond', '3'], ['#eGo', '4']])
    c.close()

    # Lead
    c = ctx(b); pg = open_(c, 'mock=1&as=admin&p=grape&tour=0&client=1'); pg.wait_for_selector('[data-at=lead]'); pg.wait_for_timeout(600)
    shot(pg, 'ld1_open', [['[data-at=lead]', '1']], {'x': 0, 'y': 0, 'width': 390, 'height': 300})
    pg.click('[data-at=lead]'); pg.wait_for_selector('.att-req'); pg.wait_for_timeout(500)
    req = pg.locator('.att-req').first
    req.locator('[data-pick]').select_option(index=1); req.locator('[data-kit]').select_option('GR16'); req.locator('[data-consent]').check()
    req.scroll_into_view_if_needed(); pg.wait_for_timeout(200)
    bb = req.bounding_box()
    shot(pg, 'ld2_link', [['.att-req [data-pick]', '1'], ['.att-req [data-kit]', '2'], ['.att-req .att-chk', '3'], ['.att-req [data-link]', '4']], {'x': 0, 'y': max(0, bb['y'] - 40), 'width': 390, 'height': bb['height'] + 60})
    pg.evaluate("window.scrollTo(0,0); document.querySelector('main').scrollTop = 0"); pg.wait_for_timeout(200)
    shot(pg, 'ld3_board', [['[data-close]', '1']], {'x': 0, 'y': 90, 'width': 390, 'height': 420})
    pg.click('[data-close]'); pg.wait_for_selector('#lcGo'); pg.select_option('#lcHH', '5'); pg.fill('#lcWhy', 'แบตโทรศัพท์หมด'); pg.wait_for_timeout(200)
    shot(pg, 'ld4_close', [['#lcEnd', '1'], ['.sheet .att-hm', '2'], ['#lcWhy', '3'], ['#lcGo', '4']])
    pg.click('#lcX'); pg.wait_for_timeout(300)
    pg.locator('#attManual').scroll_into_view_if_needed(); pg.select_option('#mDc', index=3); pg.select_option('#mVen', 'mv3'); pg.select_option('#mHH', '4'); pg.fill('#mWhy', 'กล้องโทรศัพท์เสีย'); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelector('#attManual').scrollIntoView({block: 'start'})"); pg.wait_for_timeout(200)
    shot(pg, 'ld5_manual', [['#mDc', '1'], ['#mVen', '2'], ['#mStart', '3'], ['#mWhy', '4'], ['#mGo', '5']])
    pg.evaluate("[...document.querySelectorAll('h3.sec')].pop().scrollIntoView({block: 'start'})"); pg.wait_for_timeout(200)
    shot(pg, 'ld6_dcs', [['.att-kitsel[data-kit="VN-TH-91"]', '1'], ['[data-cons="VN-TH-91"]', '2', 8]], {'x': 0, 'y': 0, 'width': 390, 'height': 420})
    c.close()
    b.close()
print('done')
