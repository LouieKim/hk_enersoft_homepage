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


def test_unconfigured_supabase_shows_email(page, base_url):
    from conftest import configure
    configure(page, url="", key="")
    page.goto(base_url + "contact.html")
    fill_valid(page)
    submit(page)
    assert "hyeok0724.kim@gmail.com" in page.locator(".form-status").inner_text()


def test_no_mail_sending_requests(page, contact):
    hosts = set()
    page.on("request", lambda r: hosts.add(r.url.split("/")[2]))
    fill_valid(page)
    submit(page)
    page.locator(".form-success").wait_for(state="visible")
    allowed = {"127.0.0.1", "mock.supabase.test", "cdn.jsdelivr.net"}
    assert {h.split(":")[0] for h in hosts} <= allowed, hosts
    assert page.locator('a[href^="mailto:"]').count() == 0
