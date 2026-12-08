"""방문 분석: page_view·click·section_view·scroll·page_leave·video_play 필드, 추적 제외"""
import json
import re

from conftest import MOCK_URL

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
FIELDS = {"visitor_id", "session_id", "event_type", "page_path", "page_title", "target", "section", "value",
          "referrer", "utm_source", "utm_medium", "utm_campaign", "device", "screen_w", "lang"}


def wait_events(page, supa, event_type, n=1, timeout=6000):
    for _ in range(timeout // 200):
        if len(supa.events(event_type)) >= n:
            return supa.events(event_type)
        page.wait_for_timeout(200)
    raise AssertionError(f"{event_type} 이벤트 없음: {[e['event_type'] for e in supa.events()]}")


def test_page_view_fields(page, base_url, supa):
    page.goto(base_url + "?utm_source=newsletter&utm_medium=email&utm_campaign=dec")
    ev = wait_events(page, supa, "page_view")[0]
    assert set(ev) == FIELDS
    assert UUID.match(ev["visitor_id"]) and UUID.match(ev["session_id"])
    assert ev["page_path"] == "/"          # 저장소 하위 경로(/hk-enersoft-web/)를 뺀 경로
    assert ev["device"] == "desktop" and ev["screen_w"] == 1440 and ev["lang"].startswith("ko")
    assert ev["utm_source"] == "newsletter" and ev["utm_medium"] == "email" and ev["utm_campaign"] == "dec"
    assert ev["referrer"] is None and "HK EnerSoft" in ev["page_title"]
    # 개인 식별 정보 없음
    assert not any(k in ev for k in ("ip", "email", "name", "user_agent"))
    req = [r for r in supa.requests if r["path"] == "/rest/v1/events"][0]
    assert req["headers"]["apikey"] and req["headers"]["prefer"] == "return=minimal"


def test_same_visitor_and_session_across_pages(page, base_url, supa):
    page.goto(base_url)
    wait_events(page, supa, "page_view")
    page.goto(base_url + "products/csms.html")
    evs = wait_events(page, supa, "page_view", 2)
    assert evs[0]["visitor_id"] == evs[1]["visitor_id"] and evs[0]["session_id"] == evs[1]["session_id"]
    assert evs[1]["page_path"] == "/products/csms.html"


def test_session_expires_after_30_minutes(page, base_url, supa):
    page.goto(base_url)
    first = wait_events(page, supa, "page_view")[0]
    page.evaluate("localStorage.setItem('hk_last', String(Date.now() - 31 * 60 * 1000))")
    page.goto(base_url + "contact.html")
    second = wait_events(page, supa, "page_view", 2)[1]
    assert second["visitor_id"] == first["visitor_id"] and second["session_id"] != first["session_id"]


def test_click_event(page, base_url, supa):
    page.goto(base_url)
    with page.expect_request(MOCK_URL + "/rest/v1/events"):
        page.locator('[data-track="card_csms"]').click()
    ev = wait_events(page, supa, "click")[0]
    assert ev["target"] == "card_csms" and ev["section"] == "solutions" and ev["page_path"] == "/"


def test_section_view_after_one_second(page, base_url, supa):
    page.goto(base_url)
    wait_events(page, supa, "page_view")
    page.locator("#power").scroll_into_view_if_needed()
    page.wait_for_timeout(400)
    assert not [e for e in supa.events("section_view") if e["section"] == "power"]  # 1초 전에는 기록 안 함
    page.wait_for_timeout(2500)
    secs = [e["section"] for e in supa.events("section_view")]
    assert secs.count("power") == 1


def test_scroll_depth_and_page_leave(page, base_url, supa):
    # 페이지를 떠나는 중 보낸 요청은 Playwright route가 가끔 놓치므로(도구 한계),
    # 브라우저가 실제로 보낸 요청(request 이벤트)을 기준으로 확인
    sent = []
    page.on("request", lambda r: sent.extend(json.loads(r.post_data))
            if r.url.endswith("/rest/v1/events") and r.method == "POST" and r.post_data else None)
    page.goto(base_url)
    wait_events(page, supa, "page_view")
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    depths = sorted(e["value"] for e in wait_events(page, supa, "scroll_depth", 4))
    assert depths == [25, 50, 75, 100]
    page.wait_for_timeout(800)
    page.goto(base_url + "privacy.html")  # 떠날 때 page_leave(keepalive) 전송
    page.wait_for_timeout(1000)
    leave = [e for e in sent if e["event_type"] == "page_leave"]
    assert leave, [e["event_type"] for e in sent]
    assert leave[0]["page_path"] == "/" and leave[0]["value"] > 0


def test_video_play_event(page, base_url, supa):
    page.goto(base_url + "products/enerone-box.html")
    page.locator("video").scroll_into_view_if_needed()
    page.evaluate("document.querySelector('video').play().catch(()=>{})")
    ev = wait_events(page, supa, "video_play")[0]
    assert ev["target"] == "enerone_box_intro"


def test_no_track_flag_disables_sending(page, base_url, supa):
    page.goto(base_url)
    page.evaluate("localStorage.setItem('hk_no_track', '1')")
    page.reload()
    page.wait_for_timeout(800)   # 새로고침 직전 페이지가 보낸 이탈 이벤트는 제외하고 셈
    supa.requests.clear()
    page.locator('[data-track="hero_products"]').click()
    page.wait_for_timeout(2500)
    assert [r for r in supa.requests if r["path"] == "/rest/v1/events"] == []


def test_bot_user_agent_not_tracked(browser, base_url):
    from conftest import MockSupabase, configure
    ctx = browser.new_context(user_agent="Mozilla/5.0 (compatible; Googlebot/2.1)")
    pg = ctx.new_page()
    configure(pg)
    supa = MockSupabase(pg)
    pg.goto(base_url)
    pg.wait_for_timeout(2500)
    assert supa.events() == []
    ctx.close()


def test_tracking_failure_does_not_break_page(page, base_url):
    from conftest import configure
    configure(page)
    page.route(MOCK_URL + "/**", lambda r: r.abort())
    page.goto(base_url)
    page.locator(".nav-toggle").evaluate("e => e")  # 페이지 정상
    page.locator('[data-track="hero_products"]').click()
    page.wait_for_timeout(2000)
    assert page.locator("#solutions").is_visible()
    assert [e for e in page.console_errors if "Uncaught" in e] == []
