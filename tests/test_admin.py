"""관리자: 미로그인 시 데이터 없음, 로그인 후 대시보드·문의·타임라인·CSV·상태 변경, XSS 방지"""
import pytest

from conftest import ADMIN_EMAIL, ADMIN_PW, configure


@pytest.fixture
def admin(page, base_url, supa):
    page.goto(base_url + "admin/", wait_until="networkidle")
    return supa


def login(page):
    page.fill("#login-email", ADMIN_EMAIL)
    page.fill("#login-password", ADMIN_PW)
    page.locator("#login-form button[type=submit]").click()
    page.locator("#view-app").wait_for(state="visible")


def test_admin_is_noindex_and_not_in_menu(page, base_url):
    configure(page, url="", key="")
    page.goto(base_url + "admin/")
    assert "noindex" in page.locator('meta[name="robots"]').get_attribute("content")
    page.goto(base_url)
    assert page.locator('a[href*="admin"]').count() == 0


def test_unconfigured_shows_setup_message(page, base_url):
    configure(page, url="", key="")
    page.goto(base_url + "admin/")
    assert page.locator("#view-config").is_visible()
    assert page.locator("#view-login").is_hidden() and page.locator("#view-app").is_hidden()


def test_no_data_before_login(page, admin):
    assert page.locator("#view-login").is_visible()
    assert page.locator("#view-app").is_hidden()
    assert [r for r in admin.requests if r["path"].startswith("/rest/")] == []


def test_wrong_password(page, admin):
    page.fill("#login-email", ADMIN_EMAIL)
    page.fill("#login-password", "wrong")
    page.locator("#login-form button[type=submit]").click()
    page.locator("#login-error").wait_for(state="visible")
    assert "올바르지 않습니다" in page.locator("#login-error").inner_text()
    assert page.locator("#view-app").is_hidden()


def test_dashboard_after_login(page, admin):
    login(page)
    page.wait_for_function("document.querySelector('[data-kpi=visitors]').textContent === '12'")
    assert page.locator('[data-kpi="sessions"]').inner_text() == "15"
    assert page.locator('[data-kpi="avg_dwell"]').inner_text() == "1분 16초"
    assert page.locator('[data-kpi="conversion"]').inner_text() == "20.0%"
    assert "hero_contact" in page.locator("#tbl-clicks").inner_text()
    assert "첫 화면" in page.locator("#tbl-sections").inner_text()
    assert "search.naver.com" in page.locator("#tbl-referrers").inner_text()
    assert "newsletter" in page.locator("#tbl-utm").inner_text()
    assert "모바일" in page.locator("#tbl-devices").inner_text()
    assert "/products/enerone-box.html" in page.locator("#tbl-pages").inner_text()
    rpc = [r for r in admin.requests if r["path"] == "/rest/v1/rpc/admin_dashboard"][0]
    assert rpc["headers"]["authorization"] == "Bearer mock-access-token"
    assert set(rpc["body"]) == {"p_from", "p_to"}
    # 기간 변경 → 다시 집계 요청
    n = len([r for r in admin.requests if r["path"] == "/rest/v1/rpc/admin_dashboard"])
    page.locator('[data-range="30"]').click()
    page.wait_for_timeout(300)
    assert len([r for r in admin.requests if r["path"] == "/rest/v1/rpc/admin_dashboard"]) == n + 1


def test_session_timeline(page, admin):
    login(page)
    row = page.locator("#tbl-sessions tbody tr").first
    row.wait_for()
    row.click()
    page.locator("#timeline-card").wait_for(state="visible")
    text = page.locator("#timeline").inner_text()
    assert "페이지 열람" in text and "섹션 열람" in text and "전력 분배" in text and "hero_contact" in text and "문의 제출" in text


def test_inquiries_list_badge_detail_and_xss(page, admin):
    login(page)
    badge = page.locator("#new-badge")
    badge.wait_for(state="visible")
    assert badge.inner_text() == "1"
    page.locator("#tab-inquiries").click()
    page.locator("#tbl-inquiries tbody tr").first.click()
    detail = page.locator("#inq-detail")
    detail.wait_for(state="visible")
    # 사용자 입력은 텍스트로만 보여야 함
    assert "<img src=x" in detail.inner_text()
    assert "<script>" in detail.locator(".msg").inner_text()
    assert page.locator("#inq-detail img, #tbl-inquiries img").count() == 0
    assert page.evaluate("window.__xss") is None
    # 신규 문의를 열면 '확인'으로 자동 변경 (PATCH)
    page.wait_for_timeout(300)
    patch = [r for r in admin.requests if r["method"] == "PATCH"][0]
    assert patch["body"] == {"status": "read"} and "id=eq.3" in patch["query"]
    assert badge.is_hidden()


def test_status_change_note_and_filter(page, admin):
    login(page)
    page.locator("#tab-inquiries").click()
    page.locator("#tbl-inquiries tbody tr").nth(1).click()
    page.select_option("#inq-status", "done")
    page.fill("#inq-note", "견적 발송 완료")
    page.locator("#inq-detail button", has_text="저장").click()
    page.locator(".saved").wait_for(state="visible")
    patch = [r for r in admin.requests if r["method"] == "PATCH"][-1]
    assert patch["body"] == {"status": "done", "admin_note": "견적 발송 완료"}
    page.locator('[data-status="done"]').click()
    assert page.locator("#tbl-inquiries tbody tr").count() == 2


def test_csv_export(page, admin):
    login(page)
    page.locator("#tab-inquiries").click()
    page.locator("#tbl-inquiries tbody tr").first.wait_for()
    with page.expect_download() as dl:
        page.locator("#csv-btn").click()
    path = dl.value.path()
    raw = open(path, "rb").read()
    assert raw.startswith(b"\xef\xbb\xbf")  # 엑셀 한글 깨짐 방지 BOM
    text = raw.decode("utf-8-sig")
    lines = text.split("\r\n")
    assert lines[0].startswith('"접수일시","상태","회사명"')
    assert len(lines) == 4
    assert '"\'=SUM(1,2)"' in text          # 수식 실행 방지
    assert '"문의 ""따옴표"", 쉼표"' in text  # 따옴표 이스케이프
    assert dl.value.suggested_filename.endswith(".csv")


def test_no_track_toggle_and_logout(page, admin):
    login(page)
    page.check("#notrack-toggle")
    assert page.evaluate("localStorage.getItem('hk_no_track')") == "1"
    page.uncheck("#notrack-toggle")
    assert page.evaluate("localStorage.getItem('hk_no_track')") is None
    page.locator("#logout-btn").click()
    assert page.locator("#view-login").is_visible()
    assert page.evaluate("sessionStorage.getItem('hk_admin_session')") is None
    page.reload()
    assert page.locator("#view-login").is_visible()


def test_expired_session_returns_to_login(page, admin, base_url):
    # 만료된 토큰 + 갱신 실패 → 로그인 화면
    page.evaluate("""sessionStorage.setItem('hk_admin_session', JSON.stringify(
        {access_token:'old', refresh_token:'bad', expires_at: Date.now() - 1000, email:'a@b.c'}))""")
    page.reload()
    page.locator("#login-error").wait_for(state="visible")
    assert "세션이 만료" in page.locator("#login-error").inner_text()
    assert page.locator("#view-app").is_hidden()
