# 설정 가이드 — Supabase · GitHub Pages

처음 하는 사람도 따라 할 수 있게 화면 순서대로 적었습니다. 전체 소요 시간은 30~40분 정도입니다.
메뉴 이름은 서비스 화면 개편으로 조금 다를 수 있습니다. 비슷한 이름의 메뉴를 찾으면 됩니다.

> **지금은 DB 없이 운영 중입니다.** 홈페이지만 공개하려면 **7·8단계만** 하면 됩니다
> (문의는 메일로 받고, 방문 통계·관리자 페이지는 꺼진 상태). 1~6단계는 나중에 문의 폼과
> 방문 통계를 켤 때 하세요. 켤 때는 4단계 뒤에 `privacy.html`을 `docs/privacy-with-db.html`
> 내용으로 바꾸는 것도 잊지 마세요 (README "DB 연동 끄기/켜기").
>
> 문의를 받는 메일 계정에는 2단계 인증을 켜 두기를 권합니다.

> **절대 하지 말 것**: Supabase의 `service_role` 키(또는 `secret` 키)와 데이터베이스 비밀번호를
> 이 폴더의 어떤 파일에도 적지 마세요. 저장소는 공개되므로 누구나 볼 수 있습니다.

---

## 1단계. Supabase 프로젝트 만들기 (무료)

1. <https://supabase.com> 접속 → **Start your project** → GitHub 계정으로 로그인
2. **New project** 클릭
   - **Name**: `hk-enersoft` (아무 이름)
   - **Database Password**: 강한 비밀번호 입력 → **비밀번호 관리 앱 등 안전한 곳에만 보관**
   - **Region**: `Northeast Asia (Seoul)` ← 개인정보 국외 이전을 피하려면 서울을 고르세요
   - 요금제: **Free**
3. **Create new project** → 1~2분 기다리면 프로젝트 화면이 열립니다.

## 2단계. 데이터베이스 만들기 (schema.sql 실행)

1. 왼쪽 메뉴 **SQL Editor** → **New query**
2. 이 저장소의 `supabase/schema.sql` 파일을 메모장으로 열어 **전체 복사 → 붙여 넣기**
3. 오른쪽 아래 **Run** → 아래에 `Success. No rows returned`가 나오면 완료
4. 왼쪽 **Table Editor**에 `inquiries`, `events`, `admins` 세 표가 보이면 정상입니다.
   - 각 표 이름 옆에 자물쇠/“RLS enabled” 표시가 있어야 합니다.

> schema.sql은 여러 번 실행해도 안전합니다. 나중에 파일이 바뀌면 다시 실행하면 됩니다.

## 3단계. 관리자 계정 만들기 + 공개 가입 끄기

### 3-1. 공개 가입 끄기 (중요)
1. 왼쪽 **Authentication** → **Sign In / Providers**(또는 **Providers**)
2. **Allow new users to sign up**(공개 가입 허용) 스위치를 **끄기** → **Save**
3. 같은 화면에서 **Email** 로그인 방식은 켜진 상태로 둡니다.

### 3-2. 관리자 계정 만들기
1. **Authentication** → **Users** → **Add user** → **Create new user**
2. 관리자 이메일과 비밀번호 입력, **Auto Confirm User** 체크 → **Create user**

### 3-3. 그 계정을 관리자로 등록
1. **SQL Editor** → **New query**에 아래를 붙여 넣고, 이메일만 바꿔서 **Run**

   ```sql
   insert into public.admins (user_id)
     select id from auth.users where email = '관리자이메일@example.com'
     on conflict do nothing;
   ```
2. **Table Editor → admins**에 한 줄이 생기면 완료입니다.

> 관리자 페이지에서 "관리자 권한이 없는 계정입니다"가 나오면 3-3을 빠뜨린 것입니다.

## 4단계. 사이트에 Supabase 주소와 공개 키 넣기 (`config.js`)

1. Supabase 왼쪽 아래 **Project Settings**(톱니바퀴)
2. **Data API**(또는 **API**) 메뉴에서 **Project URL** 복사 → 예: `https://abcdefgh.supabase.co`
3. **API Keys** 메뉴에서 **anon public** 키(또는 **publishable** 키, `sb_publishable_...`) 복사
   - ⚠ `service_role` / `secret` 키는 **복사하지 마세요**
4. 이 저장소의 `assets/js/config.js`를 열어 두 값을 따옴표 안에 붙여 넣고 저장

   ```js
   window.HK_CONFIG = {
     SUPABASE_URL: "https://abcdefgh.supabase.co",
     SUPABASE_ANON_KEY: "eyJhbGciOi...(긴 문자열)",
     CONTACT_EMAIL: "hyeok0724.kim@gmail.com"
   };
   ```

5. 루트의 `privacy.html`을 `docs/privacy-with-db.html` 내용으로 바꾸기 (문의 폼·방문 통계를 쓰면 처리방침도 달라지기 때문). 맨 위 보관용 주석 한 줄은 지우세요.

> anon/publishable 키는 원래 브라우저에 공개되는 값입니다. 2단계의 RLS가 켜져 있으면
> 이 키로는 문의·방문 기록을 **넣기만** 할 수 있고 **볼 수는 없습니다**.

## 5단계. 내 컴퓨터에서 확인하기

1. 이 폴더에서 명령 프롬프트(또는 PowerShell)를 열고 실행

   ```
   python -m http.server 8000
   ```
2. 브라우저에서 <http://localhost:8000/> 접속 → 사이트가 보이면 정상
3. **도입 문의** 페이지에서 테스트 문의를 하나 보내 봅니다 → "문의가 접수되었습니다"
4. <http://localhost:8000/admin/> 접속 → 3단계에서 만든 계정으로 로그인
   - **문의** 탭에 방금 보낸 테스트 문의가 보이면 성공
   - **대시보드**에 방문자 1명, 페이지뷰가 보이면 분석도 정상
5. 테스트 문의는 Supabase **Table Editor → inquiries**에서 지울 수 있습니다.

## 6단계. 보안(RLS) 점검

공개 키로 데이터를 몰래 볼 수 없는지 자동으로 확인합니다. 이 폴더에서:

```
python tests/rls_check.py
```
(Node.js가 있다면 `node tests/rls-check.mjs`도 같은 내용입니다.)

모든 줄이 `✔ 통과`여야 합니다. `✘ 실패`가 있으면 2단계(schema.sql)를 다시 실행하세요.
점검을 위해 방문 기록 1건(`/__rls-check__`)이 들어가며, 통계에 1건 보일 수 있습니다.

## 7단계. GitHub에 올리기

이 폴더는 이미 GitHub 저장소 `LouieKim/hk_enersoft_homepage`와 연결되어 있습니다.

> **GitHub Pages 무료 요금제는 공개(Public) 저장소에서만 동작합니다.**
> 저장소 **Settings → General → Danger Zone → Change visibility**에서 Public인지 확인하세요.
> 공개되므로 `config.js`에는 anon 키만, 비밀번호·service_role 키는 절대 넣지 않습니다.

### 방법 A. 명령어로 올리기 (권장)
이 폴더에서:
```
git add .
git commit -m "홈페이지 첫 배포"
git push
```

### 방법 B. 웹에서 올리기
GitHub 저장소 화면 → **Add file → Upload files** → 이 폴더 안의 파일·폴더를 모두 끌어다 놓기
→ **Commit changes**. (`.github` 폴더가 빠지지 않게 주의 — 숨김 폴더라 탐색기 설정에서 "숨긴 항목" 표시를 켜야 보입니다.)

## 8단계. GitHub Pages 켜기

1. 저장소 **Settings** → 왼쪽 **Pages**
2. **Build and deployment → Source**를 **GitHub Actions**로 선택
3. 저장소 **Actions** 탭 → `Deploy to GitHub Pages`가 초록색 ✔가 될 때까지 1~2분 대기
   - 이미 push했는데 실행되지 않았다면 해당 워크플로를 열고 **Run workflow** 클릭
4. 사이트 주소: <https://louiekim.github.io/hk_enersoft_homepage/>

> 배포할 때 `docs/`, `tests/`, `supabase/`, `README.md`는 사이트에 올라가지 않습니다(저장소에는 남음).
> 저장소 이름을 바꿔도 모든 경로가 상대 경로라 그대로 동작하며, sitemap·대표 주소는 배포 때 자동으로 맞춰집니다.

## 9단계. 실제 연결 최종 점검 (배포 후)

| 확인 | 방법 | 기대 결과 |
|---|---|---|
| 페이지 | 메인·제품 3개·문의·개인정보처리방침 열기 | 모두 정상 표시 |
| 문의 저장 | 문의 페이지에서 테스트 문의 보내기 | "문의가 접수되었습니다" |
| 관리자 | `.../admin/` 로그인 → 문의 탭 | 테스트 문의 보임, 신규 배지 표시 |
| 분석 | 대시보드 → 오늘 | 방문자·페이지뷰·최근 세션 보임 |
| 본인 제외 | 관리자 화면의 "이 브라우저의 방문을 통계에서 제외" 체크 | 이후 내 방문은 기록 안 됨 |
| RLS | `python tests/rls_check.py` | 모두 ✔ 통과 |
| 검색 노출 차단 | `.../admin/` 페이지 소스에 `noindex` | 있음 |

## 10단계. (나중에) 도메인 연결

1. 도메인 구입 (예: 가비아, Cloudflare 등)
2. 도메인 관리 화면의 DNS 설정
   - `www` 서브도메인: **CNAME** → `louiekim.github.io`
   - 루트 도메인(예: `hkenersoft.com`): **A** 레코드 4개
     `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
3. GitHub 저장소 **Settings → Pages → Custom domain**에 도메인 입력 → **Save**
4. DNS 확인이 끝나면 **Enforce HTTPS** 체크 (몇 분~하루)
5. 다시 배포(아무 커밋이나 push 또는 Actions에서 Run workflow)하면 sitemap·대표 주소가 새 도메인으로 바뀝니다.
6. Supabase **Authentication → URL Configuration → Site URL**도 새 주소로 바꿔 둡니다.

## 11단계. (선택) 오래된 데이터 자동 정리

개인정보처리방침에 적은 보관 기간(방문 기록 13개월, 문의 3년)을 자동으로 지키려면:

1. Supabase **Database → Extensions**에서 `pg_cron` 검색 → **Enable**
2. **SQL Editor**에서 실행

   ```sql
   select cron.schedule('purge-events',    '0 3 1 * *', $$select public.purge_old_events()$$);
   select cron.schedule('purge-inquiries', '10 3 1 * *', $$select public.purge_old_inquiries()$$);
   ```
   (매월 1일 새벽 3시(UTC) 실행. 수동 실행은 `select public.purge_old_events();`)

---

## 자주 겪는 문제

| 증상 | 원인·해결 |
|---|---|
| 문의 보내면 "저장하지 못했습니다" | `config.js` 값 확인 → 2단계 schema.sql 실행 여부 확인 → Supabase 프로젝트가 일시 정지(Paused)됐는지 확인 |
| 관리자 로그인 "이메일 또는 비밀번호가 올바르지 않습니다" | 3-2에서 **Auto Confirm User**를 체크했는지 확인, 비밀번호 재설정 |
| 로그인은 되는데 "관리자 권한이 없는 계정" | 3-3(admins 등록) 실행 |
| 대시보드가 비어 있음 | 기간을 "30일"로 바꿔 보기, 브라우저 광고 차단 확장 프로그램이 요청을 막는지 확인 |
| Supabase 프로젝트가 Paused | 무료 요금제는 장기간 활동이 없으면 일시 정지됩니다. 대시보드에서 **Restore** 클릭. 정지 중에는 문의 폼이 메일 주소를 안내합니다 |
| Actions 배포 실패 | Settings → Pages → Source가 **GitHub Actions**인지 확인 |
