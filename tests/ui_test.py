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


try:
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        try:
            for width, height in [(320, 700), (390, 844), (844, 390), (1280, 800)]:
                page = browser.new_page(viewport={'width': width, 'height': height})
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
                try:
                    page.goto(f'http://127.0.0.1:{server.server_port}/', wait_until='networkidle')
                    for selector in ['#instrument', '#fingerboard', '#bowarea', '#start']:
                        in_view(page, selector, width, height)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'initial overflow {width}'
                    page.click('#start')
                    page.wait_for_selector('#start.ready', state='attached')
                    assert not page.locator('#start').is_visible(), 'start must disappear'
                    for selector in ['#instrument', '#fingerboard', '#bowarea', '#auto', '#mode', '#slow', '#pressure']:
                        in_view(page, selector, width, height)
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
                        assert page.locator('#auto').get_attribute('aria-pressed') == 'true'
                        page.locator('#pressure').focus()
                        page.keyboard.up('Space')
                        page.wait_for_timeout(150)
                        assert page.locator('#auto').get_attribute('aria-pressed') == 'false'
                    # Simultaneous pointer IDs: move the bow, then adjust the pressure fader.
                    page.mouse.move(x, y)
                    page.mouse.down()
                    page.locator('#pressure-fader').evaluate('(e) => { e.value = .8; e.dispatchEvent(new Event("input", {bubbles:true})); }')
                    assert float(page.locator('#pressure').input_value()) == .8
                    page.mouse.up()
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
