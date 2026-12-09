"""문의 폼: 검증, 동의, honeypot, 저장 성공/실패, 재전송 차단, 메일 발송 없음"""
import pytest

from conftest import MOCK_URL


def fill_valid(page):
    page.fill("#inq-company", "테스트산업")
    page.fill("#inq-name", "홍길동")
    page.fill("#inq-email", "tester@example.com")
    page.fill("#inq-phone", "010-1111-2222")
    page.locator("label.choice", has_text="EnerOne Box").click()
    page.locator("label.choice", has_text="CSMS").click()
    page.select_option("#inq-site", "물류센터")
    page.fill("#inq-count", "6")
    page.fill("#inq-message", "충전기 6대 도입을 검토하고 있습니다.")
    page.check('input[name="consent"]')


def submit(page):
    page.locator('form[data-inquiry-form] button[type="submit"]').click()


@pytest.fixture
def contact(page, base_url, supa):
    page.goto(base_url + "contact.html", wait_until="networkidle")
    return supa


def test_required_fields_block_submit(page, contact):
    submit(page)
    for name in ("company", "name", "email", "products", "message", "consent"):
        assert page.locator(f'[data-error-for="{name}"]').is_visible(), name
    assert page.locator("#inq-company").get_attribute("aria-invalid") == "true"
    assert contact.inquiry_posts() == []


def test_invalid_email_and_phone(page, contact):
    fill_valid(page)
    page.fill("#inq-email", "not-an-email")
    page.fill("#inq-phone", "abc")
    submit(page)
    assert "이메일" in page.locator('[data-error-for="email"]').inner_text()
    assert page.locator('[data-error-for="phone"]').is_visible()
    assert contact.inquiry_posts() == []


def test_consent_required(page, contact):
    fill_valid(page)
    page.uncheck('input[name="consent"]')
    submit(page)
    assert page.locator('[data-error-for="consent"]').is_visible()
    assert contact.inquiry_posts() == []


def test_honeypot_blocks(page, contact):
    fill_valid(page)
    page.evaluate("document.querySelector('#inq-website').value = 'http://spam.example'")
    submit(page)
    page.wait_for_timeout(500)
    assert contact.inquiry_posts() == []


def test_successful_submit(page, contact):
    fill_valid(page)
    with page.expect_request(MOCK_URL + "/rest/v1/inquiries"):
        submit(page)
    page.locator(".form-success").wait_for(state="visible")
    assert "문의가 접수되었습니다" in page.locator(".form-success").inner_text()
    post = contact.inquiry_posts()[0]
    row = post["body"][0]
    assert row["company"] == "테스트산업" and row["email"] == "tester@example.com"
    assert row["products"] == ["EnerOne Box", "CSMS"] and row["site_type"] == "물류센터" and row["charger_count"] == 6
    assert row["consent"] is True and row["page_path"] == "/contact.html"
    assert "status" not in row and "admin_note" not in row
    assert post["headers"]["prefer"] == "return=minimal"
    # 분석 이벤트 inquiry_submit 기록
    page.wait_for_timeout(300)
    assert contact.events("inquiry_submit"), contact.events()


def test_failed_submit_keeps_input_and_shows_email(page, contact):
    contact.inquiry_status = 500
    fill_valid(page)
    submit(page)
    status = page.locator(".form-status.err")
    status.wait_for(state="visible")
    assert "hyeok0724.kim@gmail.com" in status.inner_text()
    assert page.input_value("#inq-company") == "테스트산업"
    assert page.input_value("#inq-message") == "충전기 6대 도입을 검토하고 있습니다."
    assert page.is_checked('input[name="consent"]')
    assert page.locator(".form-success").is_hidden()


def test_resend_within_one_minute_blocked(page, contact):
    fill_valid(page)
    submit(page)
    page.locator(".form-success").wait_for(state="visible")
    page.locator("[data-new-inquiry]").click()
    fill_valid(page)
    submit(page)
    assert "1분" in page.locator(".form-status").inner_text()
    assert len(contact.inquiry_posts()) == 1


def test_db_off_shows_mail_instead_of_form(page, base_url):
    """config.js가 비어 있으면(DB 미연동) 폼 대신 메일 안내만 보이고 외부 전송·브라우저 저장이 없어야 함"""
    from conftest import configure
    configure(page, url="", key="")
    reqs = []
    page.on("request", lambda r: reqs.append(r.url) if "127.0.0.1" not in r.url and r.method != "GET" else None)
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    page.goto(base_url + "contact.html", wait_until="networkidle")
    assert not page.locator("form[data-inquiry-form]").is_visible()
    off = page.locator(".inquiry-offline")
    assert off.is_visible()
    assert "hyeok0724.kim@gmail.com" in off.inner_text()
    assert page.locator(".contact-aside [data-db-on]").count() == 1
    assert not page.locator(".contact-aside [data-db-on]").is_visible()  # 같은 메일 카드 중복 표시 안 함
    off.locator("[data-copy]").click()
    assert page.locator(".toast").inner_text() == "메일 주소를 복사했습니다"
    assert page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('hk_'))") == []
    assert reqs == []


def test_db_off_without_js_still_shows_mail(browser, base_url):
    ctx = browser.new_context(java_script_enabled=False)
    pg = ctx.new_page()
    pg.goto(base_url + "contact.html")
    assert pg.locator(".inquiry-offline").is_visible()
    assert not pg.locator("form[data-inquiry-form]").is_visible()
    ctx.close()


def test_db_on_shows_form(page, contact):
    assert page.locator("form[data-inquiry-form]").is_visible()
    assert not page.locator(".inquiry-offline").is_visible()
    assert page.locator(".contact-aside [data-db-on]").is_visible()


def test_no_mail_sending_requests(page, contact):
    hosts = set()
    page.on("request", lambda r: hosts.add(r.url.split("/")[2]))
    fill_valid(page)
    submit(page)
    page.locator(".form-success").wait_for(state="visible")
    allowed = {"127.0.0.1", "mock.supabase.test", "cdn.jsdelivr.net"}
    assert {h.split(":")[0] for h in hosts} <= allowed, hosts
    assert page.locator('a[href^="mailto:"]').count() == 0
