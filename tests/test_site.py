"""페이지 로드, 링크, 메뉴, 레이아웃, 콘텐츠 규칙 검사"""
import hashlib
import os
import re
import urllib.parse
import warnings

import pytest

from conftest import PAGES, ROOT, configure


def _real_failures(page):
    # 영상은 preload=metadata라 브라우저가 앞부분만 받고 요청을 중단(ERR_ABORTED)함 — 정상 동작
    return [f for f in page.failed
            if not (f.startswith("FAILED") and ".mp4" in f and "ERR_ABORTED" in f)
            and ("127.0.0.1" in f or not f.startswith("FAILED"))]  # 외부 CDN 연결 실패는 위에서 경고


@pytest.mark.parametrize("path", PAGES)
def test_page_loads_without_errors(page, base_url, viewport_name, path):
    configure(page, url="", key="")  # Supabase 미설정 상태에서도 오류가 없어야 함
    res = page.goto(base_url + path, wait_until="networkidle")
    assert res.status == 200
    # 지연 로딩 이미지까지 모두 불러오도록 끝까지 스크롤
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.wait_for_timeout(400)
    page.wait_for_load_state("networkidle")
    # 외부 CDN(글꼴)의 일시적 네트워크 실패는 사이트 오류가 아니므로 따로 경고만 함
    external = [e for e in page.console_errors if "Failed to load resource" in e and "127.0.0.1" not in e]
    if external:
        warnings.warn(f"외부 리소스 일시 실패: {external}")
    assert [e for e in page.console_errors if e not in external] == [], page.console_errors
    # 지연 로딩 이미지는 화면에 보일 때 불러오므로 하나씩 보이게 한 뒤 확인
    for img in page.locator("img[loading=lazy]").all():
        img.scroll_into_view_if_needed()
        img.evaluate("e => e.complete && e.naturalWidth ? 1 : new Promise(r => { e.onload = e.onerror = r; })")
    assert _real_failures(page) == [], page.failed
    # 기본 SEO·접근성 요소
    assert page.title()
    assert page.locator("h1").count() == 1
    assert page.locator('meta[name="description"]').get_attribute("content")
    assert page.locator("html").get_attribute("lang") == "ko"
    for img in page.locator("img").all():
        assert img.get_attribute("alt") is not None, img.evaluate("e => e.outerHTML")
        assert img.evaluate("e => e.complete && e.naturalWidth > 0"), img.get_attribute("src")
    # 가로 넘침 없음
    sw = page.evaluate("document.documentElement.scrollWidth")
    assert sw <= page.viewport_size["width"], f"가로 스크롤 발생: {sw}px"


def test_internal_links_and_anchors(page, base_url):
    configure(page, url="", key="")
    checked = set()
    for path in PAGES:
        page.goto(base_url + path)
        hrefs = page.eval_on_selector_all("a[href]", "els => els.map(e => e.href)")
        for href in hrefs:
            if not href.startswith(base_url) or href in checked:
                continue
            checked.add(href)
            target, _, frag = href.partition("#")
            r = page.request.get(target)
            assert r.status == 200, f"{path} → {href} ({r.status})"
            if frag:
                html = r.text()
                assert f'id="{frag}"' in html, f"{path} → #{frag} 없음"
    assert len(checked) > 15


def test_desktop_menu_navigation(page, base_url):
    configure(page, url="", key="")
    page.goto(base_url)
    page.locator("#site-nav a", has_text="EnerOne Box").click()
    page.wait_for_url("**/products/enerone-box.html")
    assert page.locator('#site-nav a[aria-current="page"]').inner_text() == "EnerOne Box"
    page.locator("#site-nav a", has_text="작동 방식").click()
    page.wait_for_url("**/#how")
    page.locator("#site-nav a", has_text="도입 문의").click()
    page.wait_for_url("**/contact.html")
    page.locator(".brand").click()
    page.wait_for_url(base_url)


@pytest.mark.parametrize("viewport_name", ["mobile"])
def test_mobile_hamburger_menu(page, base_url, viewport_name):
    configure(page, url="", key="")
    page.goto(base_url)
    nav, toggle = page.locator("#site-nav"), page.locator(".nav-toggle")
    assert toggle.is_visible() and not nav.is_visible()
    toggle.click()
    assert toggle.get_attribute("aria-expanded") == "true" and nav.is_visible()
    page.keyboard.press("Escape")
    assert toggle.get_attribute("aria-expanded") == "false" and not nav.is_visible()
    # 키보드로 열고 이동
    toggle.focus()
    page.keyboard.press("Enter")
    nav.locator("a", has_text="CSMS").click()
    page.wait_for_url("**/products/csms.html")


def test_keyboard_skip_link_and_focus(page, base_url):
    configure(page, url="", key="")
    page.goto(base_url)
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.className") == "skip-link"
    page.keyboard.press("Enter")
    assert page.evaluate("location.hash") == "#main"


def test_reduced_motion_shows_content(browser, base_url):
    ctx = browser.new_context(reduced_motion="reduce")
    pg = ctx.new_page()
    pg.goto(base_url)
    assert "js-motion" not in (pg.locator("html").get_attribute("class") or "")
    assert pg.locator(".counter [data-count-value]").first.inner_text() == "200"
    ctx.close()


def test_copy_email_button(page, base_url):
    configure(page, url="", key="")
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    page.goto(base_url + "contact.html")
    page.locator(".contact-aside [data-copy]").click()
    assert page.locator(".toast").inner_text() == "메일 주소를 복사했습니다"


# ---------------------------------------------------------------- 콘텐츠 규칙 (정적 검사)
def _site_files():
    for d, _, files in os.walk(ROOT):
        rel = os.path.relpath(d, ROOT)
        if rel.split(os.sep)[0] in (".git", "tests", "docs", "supabase", ".github", "node_modules"):
            continue
        for f in files:
            if f.endswith((".html", ".js", ".css", ".xml", ".txt")):
                yield os.path.join(d, f)


# 사람·파트너·고객사·경쟁사·충전기 브랜드 이름은 공개 저장소에 평문으로 남기지 않도록
# (글자 수, SHA-256) 해시로만 보관하고 본문을 같은 길이로 잘라 비교함
FORBIDDEN_NAME_HASHES = {
    (2, "6cbeed6edbd27fea7694d2606d48eaf551889e814fbaab194df2198dee5043e7"),
    (3, "06a0603cbfe87433ad9fc4870754d14854198412ae75bfd7528fc19034582815"),
    (3, "a60f2c6a13714153a6db7420ee235abd0d07c6a763fb8328133d83960e952717"),
    (4, "29523b8f6b60fcca78bfa7fd89d6439aca5e94d48e3178dceab49e958b9884e9"),
    (5, "1a1f810a2e546b7c955fecb37292bb363054278041ff5f6c42d773ad18832991"),
    (4, "60e4570bdafbc5dd9fc3f2a0aadeebfdfd8eaa5924f7096fad05044516e53148"),
    (5, "5d0546a5bc7680bf808a6024e4e003cf26f6d558e02ff3c2c36a08c91e657bdc"),
    (2, "eedb9ce047f29d639ac06bb2672f7aada9c6692037dee30474814fa47dea3dc3"),
    (4, "2c2e78a43580acc0e3682cc4613681158629b64c785bb5d769dd3264baef3c56"),
    (3, "54a85a81e4a7bc35f43d203c1329e46d8278169e447e447b057f2996b6b1165f"),
    (5, "fa16cd3927c0527f7ab6fd41e195f513ba81cd5d6fc639830f0941d735de64b2"),
}
FORBIDDEN_WORDS = ["MOU", "구매의향", "구매 의향", "600만원", "200만원 /", "20만원", "원모듈", "KC 인증", "KC인증",
                   "매출", "TAM", "SAM", "SOM", "투자", "8시간 → 1시간", "공급가", "/ 대", "월 구독",
                   "DHL", "Amazon", "Waymo"]


def _name_hits(text):
    low = text.lower()
    hits = set()
    for n, h in FORBIDDEN_NAME_HASHES:
        for i in range(len(low) - n + 1):
            if hashlib.sha256(low[i:i + n].encode()).hexdigest() == h:
                hits.add(f"(이름 {n}글자) {low[i:i + n]}")
                break
    return hits


def test_no_forbidden_content():
    """가격·사람 이름·파트너/고객사 이름·충전기 판매 문구가 사이트 어디에도 없어야 함"""
    hits = []
    for f in _site_files():
        text = open(f, encoding="utf-8", errors="ignore").read()
        rel = os.path.relpath(f, ROOT)
        hits += [f"{rel}: {h}" for h in _name_hits(text)]
        for w in FORBIDDEN_WORDS:
            # 숫자로 시작하는 금액은 앞에 숫자가 붙은 경우(예: 1,600만원 속 600만원)를 제외
            pat = r"(?<![\d,])" + re.escape(w) if w[0].isdigit() else re.escape(w)
            if re.search(pat, text):
                hits.append(f"{rel}: {w}")
    assert hits == []


def test_name_check_works():
    """해시 목록 형식 확인과, 관련 없는 문장을 잘못 잡지 않는지 확인"""
    assert all(len(h) == 64 for _, h in FORBIDDEN_NAME_HASHES)
    assert _name_hits("아무 관련 없는 문장") == set()


def test_money_mentions_are_only_documented_savings():
    """'원' 금액 표기는 content-sources.md에 적은 절감·비용 예시만 허용"""
    allowed = {"1,600만원", "50~200만원", "1,620만원", "200만원", "60만원", "400원", "130원"}
    pat = re.compile(r"(?<![\d,])\d[\d,~]*\s*(?:<small>)?\s*(?:만원|원)")
    found = set()
    for f in _site_files():
        if not f.endswith(".html"):
            continue
        text = open(f, encoding="utf-8").read()
        for m in pat.findall(text):
            found.add(re.sub(r"\s|<small>", "", m))
    assert found <= allowed, found - allowed


def test_no_source_material_in_repo():
    bad = []
    for d, _, files in os.walk(ROOT):
        if ".git" in d.split(os.sep):
            continue
        for f in files:
            if f.lower().endswith((".pptx", ".docx", ".pdf")) or f.startswith(("bbanana", "hf_", "Gemini_", "1795680546085")):
                bad.append(os.path.join(d, f))
    assert bad == []


def test_no_secrets_in_repo():
    pat = re.compile(r"service_role|sb_secret_|SUPABASE_SERVICE|eyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.")
    hits = []
    for d, _, files in os.walk(ROOT):
        rel = os.path.relpath(d, ROOT).split(os.sep)[0]
        if rel in (".git", "tests"):
            continue
        for f in files:
            if f.endswith((".js", ".html", ".json", ".yml", ".env")):
                text = open(os.path.join(d, f), encoding="utf-8", errors="ignore").read()
                hits += [f"{f}: {m}" for m in pat.findall(text)]
    # config.js 주석에서 'service_role'을 경고 문구로 언급하는 것은 허용
    hits = [h for h in hits if not (h.startswith("config.js") and "service_role" in h)]
    assert hits == []


def test_no_innerhtml_in_scripts():
    for name in ("admin.js", "inquiry.js", "main.js", "analytics.js"):
        text = open(os.path.join(ROOT, "assets", "js", name), encoding="utf-8").read()
        assert "innerHTML" not in text and "insertAdjacentHTML" not in text and "document.write" not in text, name


def test_all_paths_relative():
    """루트 절대경로('/assets' 등)를 쓰면 저장소 하위 경로에서 깨짐"""
    pat = re.compile(r'(?:href|src|srcset|poster|action)="/(?!/)')
    hits = []
    for f in _site_files():
        if f.endswith(".html"):
            hits += [os.path.relpath(f, ROOT) for _ in pat.findall(open(f, encoding="utf-8").read())]
    assert hits == []


def test_concept_images_are_captioned(page, base_url):
    configure(page, url="", key="")
    for path in ["", "products/enerone-box.html", "products/predictive-maintenance.html"]:
        page.goto(base_url + path)
        for fig in page.locator("figure:has(img[src*='concept'])").all():
            assert "개념도" in fig.locator("figcaption").inner_text()


def test_video_is_optimized(page, base_url):
    configure(page, url="", key="")
    page.goto(base_url + "products/enerone-box.html")
    v = page.locator("video")
    assert v.get_attribute("preload") == "metadata" and v.get_attribute("poster")
    assert v.evaluate("e => e.muted")
    size = os.path.getsize(os.path.join(ROOT, "assets", "video", "enerone-box.mp4"))
    assert size <= 3 * 1024 * 1024
