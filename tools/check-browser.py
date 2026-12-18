"""Angulus 瀏覽器檢查：用假資料走一遍載入、下單、查詢，不會連到正式後端。
用法：python3 tools/check-browser.py <網站資料夾> [截圖資料夾]
"""
import functools, http.server, json, os, sys, threading
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

SITE = Path(sys.argv[1]).resolve()
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
CODE_LEN = 40
PRODUCTS = [
    {'id': 'test-potion', 'category': '常駐商品', 'name': '測試用剛力之寶藥', 'price': 12000, 'pack': '99 瓶', 'desc': '檢查用假商品。', 'badge': '常駐'},
    {'id': 'test-tea', 'category': '常駐商品', 'name': '測試用高山茶', 'price': 8000, 'pack': '99 杯', 'desc': '檢查用假商品。', 'badge': ''},
    {'id': 'test-small', 'category': '少量購買', 'name': '測試用少量商品', 'price': 500, 'pack': '1 個', 'desc': '檢查用假商品。', 'badge': '少量'},
]
EQUIPMENT = [
    {'id': 'equipment-test-1', 'type': '戰鬥裝備', 'name': '典禮套裝（740）', 'mode': '整套', 'pricing': '固定售價', 'price': 900000, 'description': '檢查用', 'scope': '單一職業'},
    {'id': 'equipment-test-2', 'type': '製作採集', 'name': '測試大全套（750）', 'mode': '大地＋巧匠大全套', 'pricing': '固定售價', 'price': 3500000, 'description': '檢查用', 'scope': '全製作採集'},
]
RECEIPT = {'orderId': 'AG-TEST-0001', 'character': '測試角色', 'server': '伊弗利特', 'createdAt': '2026/01/01 12:00', 'paymentStatus': '待付款', 'status': '製作中',
           'items': [{'name': '測試用剛力之寶藥', 'qty': 2, 'category': '常駐商品', 'unitPrice': 12000, 'subtotal': 24000}],
           'commissions': [], 'fixedSubtotal': 24000, 'finalQuote': None, 'orderTotal': 24000, 'requiresQuote': False}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{server.server_port}/'
failures, passed = [], []


def check(cond, message):
    if not cond:
        raise AssertionError(message)


def route(catalog_ok, posts):
    def handle(r):
        url = urlparse(r.request.url)
        if url.hostname == '127.0.0.1':
            return r.continue_()
        if url.hostname != 'script.google.com':
            return r.abort()  # 字型等外部資源不影響檢查結果
        if r.request.method == 'POST':
            posts.append(r.request.post_data or '')
            return r.fulfill(status=200, content_type='text/html', body='ok')
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        action = q.get('action')
        if action == 'catalog':
            if not catalog_ok:
                return r.abort()
            data = {'ok': True, 'products': PRODUCTS, 'equipment': EQUIPMENT}
        elif action == 'receipt':
            data = {'found': True, 'orderId': 'AG-TEST-0001'}
        elif action == 'lookup':
            data = {'found': True, 'receipt': RECEIPT} if q.get('character') == '測試角色' else {'found': False}
        else:
            return r.abort()
        r.fulfill(status=200, content_type='application/javascript', body=f"{q['callback']}({json.dumps(data, ensure_ascii=False)})")
    return handle


def no_overflow(page):
    extra = page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    check(extra <= 1, f'畫面左右超出 {extra}px')


def in_view(page, selector, name):
    check(page.locator(selector).is_visible(), f'看不到「{name}」')
    box, size = page.locator(selector).bounding_box(), page.viewport_size
    check(box['y'] >= 0 and box['y'] + box['height'] <= size['height'] + 1, f'「{name}」超出畫面，客人點不到')


def ready(page):
    page.goto(BASE + 'index.html')
    page.locator('.product-card', has_text='測試用剛力之寶藥').wait_for(timeout=8000)


def t_shop(page, posts):
    ready(page)
    check(page.locator('.product-card', has_text='測試用').count() == 2, '常駐商品數量不對')
    no_overflow(page)


def t_catalog_down(page, posts):
    page.goto(BASE + 'index.html')
    page.locator('#catalog-notice:not([hidden])').filter(has_text='暫').wait_for(timeout=15000)
    check(page.locator('#products .product-qty-btn').count() == 0, '商品載入失敗時仍可加入商品')
    check(page.locator('#submit-order').is_disabled(), '商品載入失敗時仍可送出')
    no_overflow(page)


def t_bundle(page, posts):
    ready(page)
    page.locator('#filters button', has_text='裝備訂製').click()
    page.locator('[data-equipment-type="製作採集"]').click()
    page.locator('[data-bundle-scope="全製作採集"]').click()
    check(page.locator('#equipment-form').is_visible(), '跨職業套組打不開訂製表單')
    check('3,500,000' in page.locator('#equipment-fixed-purchase').inner_text(), '跨職業套組沒有顯示固定售價')
    no_overflow(page)


def t_order(page, posts):
    ready(page)
    plus = page.locator('.product-card', has_text='測試用剛力之寶藥').locator('.product-qty-btn[data-delta="1"]')
    plus.click()
    plus.click()
    check('24,000' in page.locator('#cart-items').inner_text(), '申請單金額不對')
    page.fill('[name=character]', '測試角色')
    page.select_option('[name=server]', '伊弗利特')
    page.fill('[name=contact]', 'test')
    page.check('[name=accept]')
    page.locator('#submit-order').click()
    in_view(page, '#confirm-send', '確認送出')
    check('測試角色' in page.locator('#order-confirm-details').inner_text(), '確認單沒有顯示角色名稱')
    page.locator('#confirm-send').click()
    page.locator('#order-dialog-wait').wait_for(state='visible', timeout=3000)
    page.keyboard.press('Escape')
    check(page.locator('#order-confirm-dialog').is_visible(), '送出途中彈窗被關掉')
    page.locator('#order-dialog-lookup-link').wait_for(state='visible', timeout=12000)
    check(len(posts) == 1, f'應該只送出一次，實際 {len(posts)} 次')
    check('AG-TEST-0001' in page.locator('#order-dialog-id').inner_text(), '成功後沒有顯示委託編號')
    code = page.locator('#order-dialog-code').inner_text().replace(' ', '')
    check(len(code) == CODE_LEN, '成功後沒有顯示完整查詢碼')
    in_view(page, '#order-dialog-lookup-link', '前往委託查詢')
    in_view(page, '#order-dialog-done', '關閉視窗')
    no_overflow(page)


def t_uncertain(page, posts):
    ready(page)
    page.evaluate("""() => { document.getElementById('order-confirm-dialog').showModal();
        setOrderDialogPhase('uncertain', {requestId: 'a'.repeat(40)}); }""")
    check(page.locator('#order-dialog-check-again').is_visible(), '未確認收件時沒有「重新核對」按鈕')
    check(not page.locator('#order-dialog-lookup-link').is_visible(), '未確認收件時不該出現「前往委託查詢」')
    no_overflow(page)


def t_lookup(page, posts):
    page.goto(BASE + 'orders.html')
    no_overflow(page)
    page.fill('#lookup-character', '測試角色')
    page.fill('#lookup-code', 'a' * CODE_LEN)
    page.locator('#lookup-submit').click()
    page.locator('#lookup-result').wait_for(state='visible', timeout=5000)
    text = page.locator('#lookup-result').inner_text()
    check('AG-TEST-0001' in text and '24,000' in text, '收據內容不對')
    check('製作中' in page.locator('#r-progress [aria-current=step]').inner_text(), '委託進度不對')
    no_overflow(page)


def t_lookup_missing(page, posts):
    page.goto(BASE + 'orders.html')
    page.fill('#lookup-character', '查無此人')
    page.fill('#lookup-code', 'b' * CODE_LEN)
    page.locator('#lookup-submit').click()
    page.locator('#lookup-status.error').wait_for(timeout=5000)
    check(not page.locator('#lookup-result').is_visible(), '查不到委託時仍顯示收據')


PHONE, TABLET, LAPTOP, DESKTOP = (390, 844), (900, 1000), (1366, 680), (1440, 900)
CASES = [(t_shop, '首頁載入', s, True) for s in (PHONE, TABLET, DESKTOP)]
CASES += [(t_catalog_down, '商品載入失敗', PHONE, False)]
CASES += [(t_bundle, '跨職業套組', s, True) for s in (PHONE, DESKTOP)]
CASES += [(t_order, '下單到成功', s, True) for s in (PHONE, LAPTOP)]
CASES += [(t_uncertain, '尚未確認收件', PHONE, True)]
CASES += [(t_lookup, '委託查詢', s, True) for s in (PHONE, DESKTOP)]
CASES += [(t_lookup_missing, '查無委託', PHONE, True)]

with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get('CHECK_CHANNEL') or None,
                                # 除了本機，一律連不出去，確保不會碰到正式後端
                                args=['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'])
    for n, (test, label, (w, h), catalog_ok) in enumerate(CASES, 1):
        name = f'{label}（{w}×{h}）'
        context = browser.new_context(viewport={'width': w, 'height': h}, locale='zh-TW')
        page, errors, posts = context.new_page(), [], []
        page.set_default_timeout(6000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        missing = []
        page.on('response', lambda r: missing.append(r.url.removeprefix(BASE)) if r.url.startswith(BASE) and r.status >= 400 and 'favicon' not in r.url else None)
        context.route('**/*', route(catalog_ok, posts))
        try:
            test(page, posts)
            check(not missing, '網站檔案讀不到：' + '、'.join(missing[:3]))
            check(not errors, '頁面程式錯誤：' + '；'.join(errors[:2]))
            passed.append(name)
        except Exception as e:
            reason = str(e).splitlines()[0]
            if errors and '頁面程式錯誤' not in reason:
                reason += '；頁面程式錯誤：' + errors[0]
            failures.append(f'{name}：{reason}')
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            try:
                page.screenshot(path=str(SHOTS / f'{n:02d}.png'))
            except Exception:
                pass
        context.close()
    browser.close()

for name in passed:
    print('通過 ' + name)
for f in failures:
    print('失敗 ' + f)
print(f'共 {len(CASES)} 項，{len(failures)} 項失敗')
sys.exit(1 if failures else 0)
