"""Run once via heavy-run. Photos are local evidence, never committed."""
import sys
import threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent / '.deps'))
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(root / 'docs')))
threading.Thread(target=server.serve_forever, daemon=True).start()
shots = root / 'tests' / 'shots'
shots.mkdir(exist_ok=True)


def in_view(page, selector, width, height):
    box = page.locator(selector).bounding_box()
    assert box and box['width'] > 0 and box['height'] > 0, f'missing: {selector}'
    assert box['x'] >= -1 and box['y'] >= -1, (selector, box)
    assert box['x'] + box['width'] <= width + 1, (selector, box)
    assert box['y'] + box['height'] <= height + 1, (selector, box)
    return box


def check_performance_layout(boxes, width=None, height=None):
    instrument = boxes['#instrument']
    minimum = {(320, 700): 260, (390, 844): 360}.get((width, height), 0)
    assert instrument['height'] >= minimum, ('short instrument', instrument, minimum)
    fader = boxes['#pressure-fader']
    assert fader['height'] >= instrument['height'] * .7, ('short fader', fader, instrument)
    for selector in ['#fingerboard', '#bowarea', '#pressure-fader', '#down', '#up', '#speed-fader']:
        box = boxes[selector]
        assert box['width'] >= 44 and box['height'] >= 44, ('small target', selector, box)
    for selector in ['#down', '#up']:
        box = boxes[selector]
        assert box['width'] >= 64 and box['height'] >= 64, ('small bow button', selector, box)
    # Bow and fingerboard intentionally live inside the instrument.
    bow = boxes['#bowarea']
    assert bow['x'] >= instrument['x'] and bow['y'] >= instrument['y'], ('bow outside', bow)
    assert bow['x'] + bow['width'] <= instrument['x'] + instrument['width'], ('bow outside', bow)
    assert bow['y'] + bow['height'] <= instrument['y'] + instrument['height'], ('bow outside', bow)
    selectors = ['#instrument', '#bowarea', '#pressure-fader', '#down', '#up', '#speed-fader', '#bow-position'] + [
        f'.readings > div:nth-child({i})' for i in range(1, 4)]
    for i, a in enumerate(selectors):
        for b in selectors[i + 1:]:
            if (a, b) == ('#instrument', '#bowarea'):
                continue
            x, y = boxes[a], boxes[b]
            overlap_w = min(x['x'] + x['width'], y['x'] + y['width']) - max(x['x'], y['x'])
            overlap_h = min(x['y'] + x['height'], y['y'] + y['height']) - max(x['y'], y['y'])
            assert overlap_w <= 0 or overlap_h <= 0, ('overlap', a, b, x, y)


def check_output(level):
    assert level > 0, ('bow must keep sounding after fader move', level)


def performance_layout(page, width, height):
    selectors = ['#instrument', '#fingerboard', '#bowarea', '#pressure-fader', '#down', '#up', '#speed-fader', '#bow-position'] + [
        f'.readings > div:nth-child({i})' for i in range(1, 4)]
    check_performance_layout({s: in_view(page, s, width, height) for s in selectors}, width, height)
    for selector in ['#down', '#up', '#speed-fader', '#mode', '#slow', '#pressure']:
        box = in_view(page, selector, width, height)
        assert box['width'] >= 44 and box['height'] >= 44, ('small target', selector, box)


try:
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        try:
            for width, height in [(320, 700), (390, 844), (844, 390), (1280, 800)]:
                page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
                try:
                    page.goto(f'http://127.0.0.1:{server.server_port}/', wait_until='networkidle')
                    for selector in ['#instrument', '#fingerboard', '#bowarea', '#pressure-fader', '#speed', '#pressure-meter', '#beta-meter', '.readings', '#start']:
                        in_view(page, selector, width, height)
                    performance_layout(page, width, height)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'initial overflow {width}'
                    page.click('#start')
                    page.wait_for_selector('#start.ready', state='attached')
                    assert not page.locator('#start').is_visible(), 'start must disappear'
                    for selector in ['#instrument', '#fingerboard', '#bowarea', '#down', '#up', '#speed-fader', '#bow-position', '#mode', '#slow', '#pressure', '#pressure-fader', '#speed', '#pressure-meter', '#beta-meter', '.readings']:
                        in_view(page, selector, width, height)
                    performance_layout(page, width, height)
                    # Highest finger position must keep the complete 44px bow band inside.
                    page.evaluate('setPos(.5)')
                    page.wait_for_timeout(80)
                    performance_layout(page, width, height)
                    page.evaluate('setPos(0)')
                    page.wait_for_timeout(80)
                    # Same string as the open A; only its finger position changes.
                    box = page.locator('#fingerboard').bounding_box()
                    old = page.locator('#note').inner_text()
                    string_fraction = (164 - 78) / (224 - 78)
                    x = box['x'] + box['width'] * (string_fraction if height > width else .45)
                    y = box['y'] + box['height'] * (.45 if height > width else string_fraction)
                    page.mouse.move(x, y)
                    page.mouse.down()
                    assert page.locator('#note').inner_text() != old, f'finger note {width}'
                    page.mouse.up()
                    assert page.locator('#note').inner_text() == old, f'open string recovery {width}'
                    box = in_view(page, '#bowarea', width, height)
                    x, y = box['x'] + box['width'] * .2, box['y'] + box['height'] * .2
                    page.mouse.move(x, y)
                    page.mouse.down()
                    peak = 0
                    out_peak = 0
                    # Timed moves verify sustained motion, including sparse slow events >100ms.
                    for i in range(1, 17):
                        t = .2 + .6 * (i / 16)
                        page.mouse.move(box['x'] + box['width'] * t if height > width else x,
                                        y if height > width else box['y'] + box['height'] * t)
                        page.wait_for_timeout(115)
                        peak = max(peak, page.evaluate('window.__level'))
                        out_peak = max(out_peak, page.evaluate('window.__outLevel'))
                    assert peak > 0, f'bow level {width}: {peak}'
                    assert out_peak > 0, f'final output {width}: {out_peak}'
                    assert page.locator('#speed-word').inner_text() != '停止', f'slow drag stopped {width}'
                    page.screenshot(path=str(shots / f'{width}x{height}-bow.png'), full_page=True)
                    page.mouse.up()
                    page.wait_for_timeout(200)
                    assert page.locator('#status').inner_text() == '弓が止まっている'
                    if width == 1280:
                        # Focus on the page so Space is the instrument shortcut.
                        page.locator('h1').click()
                        page.keyboard.down('Space')
                        page.wait_for_function('window.__level > 0 && window.__outLevel > 0')
                        assert page.locator('#down').get_attribute('aria-pressed') == 'true'
                        page.locator('#pressure').focus()
                        page.keyboard.up('Space')
                        page.wait_for_timeout(150)
                        assert page.locator('#down').get_attribute('aria-pressed') == 'false'
                    # Hold the bow while a second pointer changes its speed.
                    page.evaluate('bowPosition = 5')
                    down = in_view(page, '#down', width, height)
                    sf = in_view(page, '#speed-fader', width, height)
                    cdp_speed = page.context.new_cdp_session(page)
                    def speed_touch(kind, points):
                        cdp_speed.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})
                    def speed_point(ident, px, py):
                        return {'id': ident, 'x': px, 'y': py, 'radiusX': 4, 'radiusY': 4, 'force': .5}
                    button_touch = speed_point(31, down['x'] + down['width']/2, down['y'] + down['height']/2)
                    sy = sf['y'] + sf['height']/2
                    speed_touch('touchStart', [button_touch])
                    speed_touch('touchStart', [button_touch, speed_point(32, sf['x'] + sf['width']*.2, sy)])
                    page.wait_for_timeout(800)
                    low = page.evaluate('window.__level')
                    speed_touch('touchMove', [button_touch, speed_point(32, sf['x'] + sf['width']*.9, sy)])
                    page.wait_for_timeout(800)
                    assert page.evaluate('window.__outLevel') > 0
                    assert page.evaluate('window.__level') > low, 'speed increase must raise level'
                    speed_touch('touchEnd', [])
                    cdp_speed.detach()
                    # Native two-touch sequence gives the bow and fader distinct pointerIds.
                    cdp = page.context.new_cdp_session(page)
                    fader = in_view(page, '#pressure-fader', width, height)
                    fx = fader['x'] + fader['width'] / 2
                    def touch(kind, points):
                        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})
                    def point(ident, px, py):
                        return {'id': ident, 'x': px, 'y': py, 'radiusX': 4, 'radiusY': 4, 'force': .5}
                    bow_touch = point(11, x, y)
                    touch('touchStart', [bow_touch])
                    touch('touchStart', [bow_touch, point(22, fx, fader['y'] + fader['height'] * .8)])
                    before = page.evaluate('window.__sentPressure')
                    bow_touch = point(11, x + (12 if height > width else 0), y + (0 if height > width else 12))
                    touch('touchMove', [bow_touch, point(22, fx, fader['y'] + fader['height'] * .2)])
                    page.wait_for_timeout(80)
                    after = page.evaluate('window.__sentPressure')
                    assert after > before + .4, (before, after)
                    page.wait_for_function('Math.abs(window.__workletPressure - window.__sentPressure) < .001')
                    assert abs(float(page.locator('#pressure').input_value()) - after) < .01
                    assert abs(float(page.locator('#pressure-fader').get_attribute('aria-valuenow')) - after) < .01
                    assert page.evaluate('bowPointer !== null && pressurePointer !== null && bowPointer !== pressurePointer')
                    assert page.evaluate('Math.abs(bow) > 0'), 'fader must leave bow active'
                    check_output(page.evaluate('window.__outLevel'))
                    touch('touchEnd', [bow_touch])
                    assert page.evaluate('bowPointer !== null && pressurePointer === null')
                    touch('touchEnd', [])
                    cdp.detach()
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'overflow {width}'
                    assert not errors, errors
                    page.screenshot(path=str(shots / f'{width}x{height}.png'), full_page=True)
                    print(f'{width}x{height}: OK (drag peak {peak:.6f}, final RMS {out_peak:.6f})', flush=True)
                finally:
                    if errors:
                        print(f'{width}x{height}: console/page errors: {errors}', flush=True)
                    page.close()
        finally:
            browser.close()
finally:
    server.shutdown()
