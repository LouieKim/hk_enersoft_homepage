# HK EnerSoft 공식 홈페이지

비공용(사업장·차고지) 충전 인프라를 위한 엣지 AI 전력최적화 · 예지보전 — HK EnerSoft의 제품 홍보 사이트입니다.

- **화면**: 순수 HTML + CSS + JavaScript (빌드 도구 없음) → GitHub Pages
- **문의 저장 · 방문 분석 · 관리자 로그인**: Supabase (무료 요금제, RLS로 보호) — **현재는 꺼 둔 상태** (아래 "DB 연동 끄기/켜기")
- **배포**: `main`/`master` 브랜치에 push하면 GitHub Actions가 자동 배포

처음 설정은 **[docs/SETUP.md](docs/SETUP.md)**, 관리자 화면 사용법은 **[docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md)**,
사이트의 모든 숫자·주장 출처는 **[docs/content-sources.md](docs/content-sources.md)**를 보세요.

---

## DB 연동 끄기/켜기

지금은 **DB(Supabase) 없이** 운영하도록 되어 있습니다. `assets/js/config.js`의 `SUPABASE_URL`, `SUPABASE_ANON_KEY`가 비어 있으면 다음처럼 동작합니다.

| 기능 | DB 꺼짐 (현재) | DB 켜짐 |
|---|---|---|
| 문의 페이지 | 문의 폼 대신 **메일 주소 + 복사 버튼**만 표시 | 문의 폼 표시, Supabase에 저장 |
| 방문 통계 | 수집 안 함 (외부 요청·브라우저 저장 없음) | 자체 분석 수집 |
| 관리자 페이지 `/admin/` | "설정이 필요합니다" 안내만 표시 | 로그인 후 대시보드 |
| 개인정보처리방침 | 메일 문의 기준 (`privacy.html`) | DB 기준 (`docs/privacy-with-db.html`) |

**나중에 켜려면** — 코드는 그대로 두고 아래만 하면 됩니다.
1. [docs/SETUP.md](docs/SETUP.md) 1~6단계 (Supabase 만들기, `schema.sql` 실행, 관리자 계정, `config.js` 입력, 보안 점검)
2. `docs/privacy-with-db.html`의 내용으로 루트의 `privacy.html`을 바꾸기 (맨 위 보관용 주석 한 줄은 지우고, 시행일·보호책임자·리전 TODO 채우기)
3. push

## 폴더 구조

```
├─ index.html              메인 (한 페이지 스크롤형 + 하단 문의 폼)
├─ products/               제품 상세 3개 (enerone-box, predictive-maintenance, csms)
├─ contact.html            도입 문의
├─ privacy.html            개인정보처리방침
├─ 404.html                없는 주소
├─ admin/index.html        관리자 (메뉴 미노출, noindex)
├─ assets/
│  ├─ css/style.css        공용 스타일 (색·글꼴 등 디자인 값은 맨 위 :root 변수)
│  ├─ css/admin.css        관리자 화면 스타일
│  ├─ js/config.js         ★ Supabase 주소·공개 키 (대표가 입력)
│  ├─ js/content.ko.js     스크립트가 보여 주는 문구 (폼 안내·오류 메시지 등)
│  ├─ js/main.js           메뉴·애니메이션·메일 주소 복사
│  ├─ js/analytics.js      자체 방문 분석 (쿠키·개인정보 없음)
│  ├─ js/inquiry.js        문의 폼 검증·저장
│  ├─ js/admin.js          관리자 화면
│  ├─ img/                 WebP 이미지, 로고, OG 이미지
│  └─ video/               제품 소개 영상 (소리 없음, 2.6MB)
├─ supabase/schema.sql     DB 테이블·보안 정책·집계 함수 (SQL Editor에 붙여 넣어 실행)
├─ docs/                   설정·관리자·출처 문서 (사이트에는 배포되지 않음)
├─ tests/                  자동 테스트 (Playwright), RLS 점검 스크립트
├─ .github/workflows/deploy.yml   GitHub Pages 자동 배포
└─ sitemap.xml, robots.txt, favicon.ico
```

## 내 컴퓨터에서 보기

```bash
python -m http.server 8000
# 브라우저에서 http://localhost:8000/
```

`config.js`가 비어 있어도 사이트는 정상 동작합니다. 이때 문의를 보내면 저장 대신 메일 주소를 안내하고, 방문 분석은 꺼집니다.

## 직접 채워야 하는 곳 (TODO)

| 위치 | 내용 |
|---|---|
| `assets/js/config.js` | (DB를 켤 때만) Supabase Project URL, anon(publishable) 키 — SETUP.md 4단계 |
| 모든 HTML 하단 `<footer>`의 `대표자: TODO`, `사업자등록번호: TODO`, `주소: TODO` | 사업자 정보. 7개 페이지(`index.html`, `contact.html`, `privacy.html`, `404.html`, `products/*.html`)에 같은 내용이 있으니 **찾아 바꾸기(Ctrl+H)**로 한 번에 바꾸세요 |
| `privacy.html` | 시행일, 개인정보 보호책임자 이름 (DB를 켤 때는 `docs/privacy-with-db.html`로 교체 후 Supabase 리전도 확인) |

## 문구 고치기

- **페이지 본문**: 각 HTML 파일을 직접 고칩니다. (네이버 등 검색엔진이 읽을 수 있도록 본문을 HTML에 그대로 두었습니다)
- **폼 안내·오류 메시지, 차트 이름 등 스크립트 문구**: `assets/js/content.ko.js`
- **숫자를 바꾸면** `docs/content-sources.md`의 출처 표도 함께 고쳐 주세요.
- **색·글꼴**: `assets/css/style.css` 맨 위 `:root` (로고에서 추출한 네이비 `#002D54`, 틸 `#14A99A`/글자용 `#0A7870`)

### 영어 페이지를 추가하려면
1. `en/` 폴더를 만들고 HTML 파일을 복사해 번역 (`<html lang="en">`, 경로는 한 단계 위 `../` 기준으로)
2. `assets/js/content.ko.js`를 복사해 `content.en.js`를 만들고 값만 번역, 영문 HTML에서는 `content.en.js`를 불러오기
3. 각 페이지 `<head>`에 `<link rel="alternate" hreflang="en" href="...">` 추가, `sitemap.xml`에 영문 주소 추가

## 페이지를 추가·삭제하면
- 모든 페이지 상단 메뉴·하단 링크를 같이 고칩니다.
- `sitemap.xml`에 주소를 추가·삭제합니다.
- 버튼·링크에 `data-track="이름"`을 붙이면 관리자 대시보드 "많이 누른 버튼"에 집계됩니다.
- 구역(`<section>`)에 `data-section="이름"`을 붙이면 "많이 본 섹션"에 집계됩니다.

## 보안 메모
- `config.js`의 anon/publishable 키는 공개되어도 되는 값입니다. 단, `supabase/schema.sql`의 **RLS가 켜져 있어야만** 안전합니다.
  익명 방문자는 문의·방문 기록을 **넣기만** 할 수 있고, 조회·수정·삭제는 `admins`에 등록된 로그인 사용자만 할 수 있습니다.
- `service_role`/`secret` 키, DB 비밀번호, 관리자 비밀번호는 **절대 이 저장소에 넣지 마세요.**
- 관리자 화면은 사용자 입력을 모두 텍스트로만 표시합니다(스크립트 삽입 방지). CSV 내보내기는 엑셀 수식 실행을 막도록 처리합니다.
- 원본 사업계획서·원본 이미지·영상은 이 저장소에 넣지 않습니다(공개 저장소).

## 테스트

```bash
pip install -r tests/requirements.txt
python -m playwright install chromium
python -m pytest tests -q
```

- 저장소를 `/hk-enersoft-web/` 하위 경로로 띄워 GitHub Pages와 같은 조건에서 시험합니다.
- Supabase는 가짜 응답(mock)으로 대신하므로 실제 프로젝트 없이 돌아갑니다.
- 데스크톱(1440px)·모바일(390px)에서 페이지 로드·링크·메뉴, 문의 폼(검증·동의·honeypot·성공·실패·재전송 차단·메일 미발송),
  방문 분석 이벤트, 관리자(로그인·대시보드·타임라인·CSV·상태 변경·XSS), HTML 문법, 접근성(axe-core), 콘텐츠 규칙(가격·이름 금지어)을 확인합니다.
- 실제 Supabase 보안 점검: `python tests/rls_check.py` 또는 `node tests/rls-check.mjs`

## 알려진 제한
- GitHub **사용자 사이트**(`아이디.github.io` 저장소)로 올리면 404 페이지의 경로 계산이 맞지 않습니다. 이 저장소처럼 **프로젝트 사이트**나 사용자 도메인에서는 정상입니다.
- `robots.txt`는 도메인 최상위에서만 효력이 있어, 하위 경로(`/hk_enersoft_homepage/`)로 운영하는 동안에는 관리자 페이지의 `noindex` 메타 태그가 검색 노출을 막습니다. 도메인을 연결하면 robots.txt도 효력을 가집니다.
