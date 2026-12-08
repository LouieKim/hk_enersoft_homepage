"""품질: HTML 문법(html5lib 엄격 모드), 접근성(axe-core — Lighthouse 접근성 점수의 기반 엔진)"""
import os

import html5lib
import pytest

from conftest import PAGES, ROOT, configure

AXE_URL = "https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js"
HTML_FILES = [p or "index.html" for p in PAGES] + ["admin/index.html"]


@pytest.mark.parametrize("path", HTML_FILES)
def test_html_is_well_formed(path):
    parser = html5lib.HTMLParser(strict=True, namespaceHTMLElements=False)
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        parser.parse(f.read())  # 문법 오류가 있으면 예외


def test_unique_ids():
    import re
    for path in HTML_FILES:
        text = open(os.path.join(ROOT, path), encoding="utf-8").read()
        ids = re.findall(r'\sid="([^"]+)"', text)
        dup = {i for i in ids if ids.count(i) > 1}
        assert not dup, f"{path}: 중복 id {dup}"


@pytest.mark.parametrize("path", PAGES + ["admin/"])
def test_accessibility_axe(page, base_url, viewport_name, path):
    configure(page, url="", key="")
    page.emulate_media(reduced_motion="reduce")  # 등장 애니메이션 중간(반투명) 상태를 대비 오류로 잡지 않게
    page.goto(base_url + path, wait_until="networkidle")
    try:
        page.add_script_tag(url=AXE_URL)
    except Exception:  # 오프라인이면 건너뜀
        pytest.skip("axe-core를 불러올 수 없음 (네트워크)")
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.wait_for_timeout(300)
    result = page.evaluate("""async () => {
        const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] });
        return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help,
            nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n')[1]) }));
    }""")
    serious = [v for v in result if v["impact"] in ("serious", "critical")]
    assert serious == [], serious
