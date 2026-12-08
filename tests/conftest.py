"""
테스트 공용 준비물
- 저장소 폴더를 /hk-enersoft-web/ 하위 경로로 서빙 (GitHub Pages 하위 경로 재현)
- Supabase 요청은 MockSupabase가 가로채 응답 (실제 프로젝트 불필요)
"""
import functools
import json
import os
import threading
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import pytest
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = "/hk-enersoft-web/"
MOCK_URL = "https://mock.supabase.test"
MOCK_KEY = "eyJtb2NrIjoiYW5vbiJ9.mock.anon"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")  # 'Headless'가 없는 UA (봇 필터 통과)

PAGES = ["", "products/enerone-box.html", "products/predictive-maintenance.html",
         "products/csms.html", "contact.html", "privacy.html", "404.html"]
VIEWPORTS = {"desktop": {"width": 1440, "height": 900}, "mobile": {"width": 390, "height": 844}}


class _Handler(SimpleHTTPRequestHandler):
    """PREFIX 아래만 저장소 파일로 응답, 그 밖은 404"""

    def translate_path(self, path):
        p = urllib.parse.urlsplit(path).path
        if not p.startswith(PREFIX):
            return os.path.join(ROOT, "__not_found__")
        return super().translate_path("/" + p[len(PREFIX):])

    def log_message(self, *args):
        pass


class _QuietServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass  # 브라우저가 영상 요청을 중간에 끊을 때 생기는 연결 오류 로그는 무시


@pytest.fixture(scope="session")
def base_url():
    httpd = _QuietServer(("127.0.0.1", 0), functools.partial(_Handler, directory=ROOT))
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}{PREFIX}"
    httpd.shutdown()


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture(params=list(VIEWPORTS))
def viewport_name(request):
    return request.param


def _new_page(browser, viewport_name="desktop"):
    ctx = browser.new_context(viewport=VIEWPORTS[viewport_name], user_agent=UA, accept_downloads=True,
                              locale="ko-KR", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    page.console_errors = []
    page.failed = []
    page.on("console", lambda m: page.console_errors.append(f"{m.text} @ {m.location.get('url', '')}")
            if m.type == "error" else None)
    page.on("pageerror", lambda e: page.console_errors.append(str(e)))
    page.on("response", lambda r: page.failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.on("requestfailed", lambda r: page.failed.append(f"FAILED {r.url} {r.failure}"))
    return ctx, page


@pytest.fixture
def page(browser, request):
    vp = request.node.callspec.params.get("viewport_name", "desktop") if hasattr(request.node, "callspec") else "desktop"
    ctx, pg = _new_page(browser, vp)
    yield pg
    ctx.close()


# ---------------------------------------------------------------- Supabase mock
SAMPLE_INQUIRIES = [
    {"id": 3, "created_at": "2026-12-08T01:00:00+00:00", "company": "<img src=x onerror=\"window.__xss=1\">에이산업",
     "name": "홍길동", "email": "buyer@example.com", "phone": "010-1234-5678", "products": ["EnerOne Box", "CSMS"],
     "site_type": "제조공장", "charger_count": 4, "message": "<script>window.__xss=2</script>\n4대 설치 검토 중",
     "consent": True, "status": "new", "admin_note": None, "user_agent": "UA", "page_path": "/contact.html"},
    {"id": 2, "created_at": "2026-12-07T02:00:00+00:00", "company": "=SUM(1,2)", "name": "김담당",
     "email": "b@example.com", "phone": None, "products": ["AI 예지보전"], "site_type": None, "charger_count": None,
     "message": "문의 \"따옴표\", 쉼표", "consent": True, "status": "read", "admin_note": "통화 예정",
     "user_agent": "UA", "page_path": "/"},
    {"id": 1, "created_at": "2026-12-01T02:00:00+00:00", "company": "씨물류", "name": "이담당",
     "email": "c@example.com", "phone": None, "products": ["기타"], "site_type": "물류센터", "charger_count": 10,
     "message": "견적", "consent": True, "status": "done", "admin_note": None, "user_agent": "UA", "page_path": "/"},
]
SAMPLE_DASHBOARD = {
    "kpi": {"visitors": 12, "sessions": 15, "pageviews": 40, "avg_dwell": 75.5, "inquiries": 3, "converted_sessions": 3},
    "daily": [{"day": "2026-12-06", "visitors": 3, "pageviews": 10}, {"day": "2026-12-07", "visitors": 4, "pageviews": 12},
              {"day": "2026-12-08", "visitors": 5, "pageviews": 18}],
    "pages": [{"page_path": "/", "views": 25, "visitors": 10, "avg_dwell": 80.2},
              {"page_path": "/products/enerone-box.html", "views": 15, "visitors": 7, "avg_dwell": 60}],
    "sections": [{"section": "hero", "views": 20}, {"section": "power", "views": 9}],
    "clicks": [{"target": "hero_contact", "clicks": 7}, {"target": "nav_box", "clicks": 4}],
    "referrers": [{"referrer": "(직접 방문)", "sessions": 9}, {"referrer": "search.naver.com", "sessions": 6}],
    "utm": [{"utm_source": "newsletter", "utm_medium": "email", "utm_campaign": "dec", "sessions": 2}],
    "devices": [{"device": "desktop", "sessions": 10}, {"device": "mobile", "sessions": 5}],
    "scroll": [{"depth": 25, "reached": 30}, {"depth": 100, "reached": 8}],
}
SAMPLE_SESSIONS = [
    {"session_id": "11111111-1111-4111-8111-111111111111", "visitor_id": "22222222-2222-4222-8222-222222222222",
     "started_at": "2026-12-08T03:00:00+00:00", "ended_at": "2026-12-08T03:05:00+00:00", "pageviews": 2, "clicks": 1,
     "events": 6, "entry_page": "/", "device": "mobile", "referrer": "search.naver.com", "dwell": 300, "converted": True},
]
SAMPLE_TIMELINE = [
    {"created_at": "2026-12-08T03:00:00+00:00", "event_type": "page_view", "page_path": "/", "page_title": "HK EnerSoft",
     "target": None, "section": None, "value": None, "referrer": "search.naver.com", "utm_source": None},
    {"created_at": "2026-12-08T03:00:05+00:00", "event_type": "section_view", "page_path": "/", "page_title": "HK EnerSoft",
     "target": None, "section": "power", "value": None, "referrer": None, "utm_source": None},
    {"created_at": "2026-12-08T03:01:00+00:00", "event_type": "click", "page_path": "/", "page_title": "HK EnerSoft",
     "target": "hero_contact", "section": "hero", "value": None, "referrer": None, "utm_source": None},
    {"created_at": "2026-12-08T03:04:00+00:00", "event_type": "inquiry_submit", "page_path": "/contact.html",
     "page_title": "도입 문의", "target": "EnerOne Box", "section": None, "value": None, "referrer": None, "utm_source": None},
]
ADMIN_EMAIL, ADMIN_PW, TOKEN = "admin@example.com", "correct-horse", "mock-access-token"


class MockSupabase:
    def __init__(self, page):
        self.requests = []
        self.inquiry_status = 201
        self.inquiries = json.loads(json.dumps(SAMPLE_INQUIRIES))
        page.route(MOCK_URL + "/**", self._handle)

    CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*",
            "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS"}

    def _json(self, route, status, body):
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body, ensure_ascii=False),
                      headers=self.CORS)

    def _empty(self, route, status, body=""):
        route.fulfill(status=status, body=body, headers=self.CORS)

    def _handle(self, route, request):
        u = urllib.parse.urlsplit(request.url)
        body = None
        if request.post_data:
            try:
                body = json.loads(request.post_data)
            except ValueError:
                body = request.post_data
        rec = {"method": request.method, "path": u.path, "query": u.query, "headers": request.headers, "body": body}
        self.requests.append(rec)
        auth = request.headers.get("authorization", "")
        authed = auth == "Bearer " + TOKEN
        m, p = request.method, u.path

        if m == "OPTIONS":
            return self._empty(route, 204)
        if p == "/rest/v1/events" and m == "POST":
            return self._empty(route, 201)
        if p == "/rest/v1/inquiries" and m == "POST":
            return self._empty(route, self.inquiry_status, "" if self.inquiry_status < 400 else '{"message":"error"}')
        if p == "/auth/v1/token":
            if "grant_type=password" in u.query and body and body.get("email") == ADMIN_EMAIL and body.get("password") == ADMIN_PW:
                return self._json(route, 200, {"access_token": TOKEN, "refresh_token": "r", "expires_in": 3600,
                                               "user": {"email": ADMIN_EMAIL}})
            return self._json(route, 400, {"error": "invalid_grant", "error_description": "Invalid login credentials"})
        if p == "/auth/v1/logout":
            return self._empty(route, 204)
        # 이하 데이터 조회는 로그인 토큰이 있어야 함 (RLS 흉내)
        if not authed:
            return self._json(route, 401, {"message": "permission denied"})
        if p == "/rest/v1/rpc/is_admin":
            return self._json(route, 200, True)
        if p == "/rest/v1/rpc/admin_dashboard":
            return self._json(route, 200, SAMPLE_DASHBOARD)
        if p == "/rest/v1/rpc/admin_sessions":
            return self._json(route, 200, SAMPLE_SESSIONS)
        if p == "/rest/v1/events" and m == "GET":
            return self._json(route, 200, SAMPLE_TIMELINE)
        if p == "/rest/v1/inquiries" and m == "GET":
            return self._json(route, 200, self.inquiries)
        if p == "/rest/v1/inquiries" and m == "PATCH":
            iid = int(urllib.parse.parse_qs(u.query)["id"][0].split(".")[1])
            for q in self.inquiries:
                if q["id"] == iid:
                    q.update(body)
                    return self._json(route, 200, [q])
        return self._json(route, 404, {"message": "not mocked"})

    # 편의 함수
    def events(self, event_type=None):
        out = []
        for r in self.requests:
            if r["path"] == "/rest/v1/events" and r["method"] == "POST":
                out.extend(r["body"])
        return [e for e in out if event_type is None or e["event_type"] == event_type]

    def inquiry_posts(self):
        return [r for r in self.requests if r["path"] == "/rest/v1/inquiries" and r["method"] == "POST"]


def configure(page, url=MOCK_URL, key=MOCK_KEY):
    """config.js를 테스트용 값으로 바꿔치기"""
    js = ("window.HK_CONFIG={SUPABASE_URL:%s,SUPABASE_ANON_KEY:%s,CONTACT_EMAIL:'hyeok0724.kim@gmail.com'};"
          % (json.dumps(url), json.dumps(key)))
    page.route("**/assets/js/config.js", lambda r: r.fulfill(status=200, content_type="application/javascript", body=js))


@pytest.fixture
def supa(page):
    configure(page)
    return MockSupabase(page)
