-- =====================================================================
-- HK EnerSoft 홈페이지 — Supabase 스키마
-- Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여 넣고 Run 하세요.
-- 여러 번 실행해도 안전하도록 작성했습니다 (이미 있는 객체는 건너뛰거나 교체).
--
-- 보안 원칙
--   · 익명 방문자(anon): inquiries·events 에 "추가(insert)"만 가능
--   · 조회·수정·삭제: admins 테이블에 등록된 로그인 사용자만 가능 (RLS)
--   · 집계는 서버(아래 RPC 함수)에서 계산해 데이터가 많아져도 빠르게
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.inquiries (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  company       text not null check (char_length(btrim(company)) between 1 and 100),
  name          text not null check (char_length(btrim(name)) between 1 and 50),
  email         text not null check (char_length(email) <= 200 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'),
  phone         text check (phone is null or (char_length(phone) <= 30 and phone ~ '^[0-9+()[:space:]-]+$')),
  products      text[] not null check (
                  cardinality(products) between 1 and 4
                  and products <@ array['EnerOne Box', 'AI 예지보전', 'CSMS', '기타']::text[]),
  site_type     text check (site_type is null or site_type in ('제조공장', '물류센터', '차고지', '충전사업자', '기타')),
  charger_count integer check (charger_count is null or charger_count between 0 and 10000),
  message       text not null check (char_length(btrim(message)) between 1 and 3000),
  consent       boolean not null check (consent = true),
  status        text not null default 'new' check (status in ('new', 'read', 'done')),
  admin_note    text check (admin_note is null or char_length(admin_note) <= 5000),
  user_agent    text check (user_agent is null or char_length(user_agent) <= 300),
  page_path     text check (page_path is null or char_length(page_path) <= 300)
);

create table if not exists public.events (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  visitor_id   uuid not null,
  session_id   uuid not null,
  event_type   text not null check (event_type in
                 ('page_view', 'click', 'section_view', 'scroll_depth', 'page_leave', 'inquiry_submit', 'video_play')),
  page_path    text check (page_path is null or char_length(page_path) <= 300),
  page_title   text check (page_title is null or char_length(page_title) <= 200),
  target       text check (target is null or char_length(target) <= 200),
  section      text check (section is null or char_length(section) <= 100),
  value        numeric check (value is null or (value >= 0 and value <= 86400)),
  referrer     text check (referrer is null or char_length(referrer) <= 200),
  utm_source   text check (utm_source is null or char_length(utm_source) <= 100),
  utm_medium   text check (utm_medium is null or char_length(utm_medium) <= 100),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 100),
  device       text check (device is null or device in ('mobile', 'tablet', 'desktop')),
  screen_w     integer check (screen_w is null or screen_w between 0 and 10000),
  lang         text check (lang is null or char_length(lang) <= 20)
);

-- ---------------------------------------------------------------------
-- 2. 인덱스
-- ---------------------------------------------------------------------
create index if not exists events_created_at_idx   on public.events (created_at);
create index if not exists events_session_id_idx   on public.events (session_id);
create index if not exists events_event_type_idx   on public.events (event_type);
create index if not exists inquiries_created_at_idx on public.inquiries (created_at desc);
create index if not exists inquiries_status_idx     on public.inquiries (status);

-- ---------------------------------------------------------------------
-- 3. 관리자 판별 함수
--    security definer: admins 테이블 RLS를 우회해 "내가 관리자인가"만 확인
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 4. 권한(GRANT) — 익명은 정해진 컬럼에 insert만
--    id·created_at·status·admin_note 는 익명이 넣을 수 없음
-- ---------------------------------------------------------------------
revoke all on public.inquiries, public.events, public.admins from anon, authenticated;

grant insert (company, name, email, phone, products, site_type, charger_count, message, consent, user_agent, page_path)
  on public.inquiries to anon, authenticated;
grant insert (visitor_id, session_id, event_type, page_path, page_title, target, section, value,
              referrer, utm_source, utm_medium, utm_campaign, device, screen_w, lang)
  on public.events to anon, authenticated;

-- 관리자(로그인 사용자 중 admins 등록자)만 RLS로 통과 — 권한 자체는 authenticated에 부여
grant select, delete on public.inquiries to authenticated;
grant update (status, admin_note) on public.inquiries to authenticated;
grant select, delete on public.events to authenticated;
grant select on public.admins to authenticated;

-- ---------------------------------------------------------------------
-- 5. RLS (Row Level Security)
-- ---------------------------------------------------------------------
alter table public.inquiries enable row level security;
alter table public.events    enable row level security;
alter table public.admins    enable row level security;

-- 다시 실행할 때를 위해 기존 정책 삭제
drop policy if exists inquiries_insert_public on public.inquiries;
drop policy if exists inquiries_admin_select  on public.inquiries;
drop policy if exists inquiries_admin_update  on public.inquiries;
drop policy if exists inquiries_admin_delete  on public.inquiries;
drop policy if exists events_insert_public    on public.events;
drop policy if exists events_admin_select     on public.events;
drop policy if exists events_admin_delete     on public.events;
drop policy if exists admins_self_select      on public.admins;

-- 누구나 새 문의 추가 가능 (상태는 반드시 new, 메모는 비어 있어야 함)
create policy inquiries_insert_public on public.inquiries
  for insert to anon, authenticated
  with check (status = 'new' and admin_note is null and consent = true);

create policy inquiries_admin_select on public.inquiries
  for select to authenticated using ((select public.is_admin()));
create policy inquiries_admin_update on public.inquiries
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy inquiries_admin_delete on public.inquiries
  for delete to authenticated using ((select public.is_admin()));

-- 이벤트: 누구나 추가, 미래 시각은 받지 않음
create policy events_insert_public on public.events
  for insert to anon, authenticated
  with check (true);  -- 내용 검증은 컬럼 check 제약이 담당 (created_at은 익명이 지정할 수 없음)

create policy events_admin_select on public.events
  for select to authenticated using ((select public.is_admin()));
create policy events_admin_delete on public.events
  for delete to authenticated using ((select public.is_admin()));

-- admins: 자기 행만 조회 가능 (추가·삭제는 SQL Editor에서만)
create policy admins_self_select on public.admins
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 6. 대시보드 집계 RPC
--    security invoker: 호출한 사람 권한으로 실행 → RLS가 그대로 적용됨
--    날짜 구분은 한국 시간(Asia/Seoul) 기준
-- ---------------------------------------------------------------------
create or replace function public.admin_dashboard(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  with ev as (
    select * from public.events e where e.created_at >= p_from and e.created_at < p_to
  ),
  sess as (
    select session_id,
           min(created_at) as started_at,
           bool_or(event_type = 'inquiry_submit') as converted,
           (array_agg(device order by created_at))[1] as device,
           (array_agg(referrer order by created_at) filter (where event_type = 'page_view'))[1] as referrer,
           (array_agg(utm_source order by created_at) filter (where utm_source is not null))[1] as utm_source,
           (array_agg(utm_medium order by created_at) filter (where utm_medium is not null))[1] as utm_medium,
           (array_agg(utm_campaign order by created_at) filter (where utm_campaign is not null))[1] as utm_campaign
    from ev group by session_id
  ),
  pv as (select * from ev where event_type = 'page_view'),
  leaves as (select page_path, sum(value) as secs from ev where event_type = 'page_leave' group by page_path),
  kpi as (
    select
      (select count(distinct visitor_id) from ev) as visitors,
      (select count(*) from sess) as sessions,
      (select count(*) from pv) as pageviews,
      (select coalesce(round((select sum(value) from ev where event_type = 'page_leave') / nullif((select count(*) from pv), 0), 1), 0)) as avg_dwell,
      (select count(*) from public.inquiries i where i.created_at >= p_from and i.created_at < p_to) as inquiries,
      (select count(*) from sess where converted) as converted_sessions
  ),
  days as (
    select d::date as day
    from generate_series((p_from at time zone 'Asia/Seoul')::date, ((p_to - interval '1 second') at time zone 'Asia/Seoul')::date, interval '1 day') d
  ),
  daily as (
    select days.day,
           count(distinct pv.visitor_id) as visitors,
           count(pv.id) as pageviews
    from days left join pv on (pv.created_at at time zone 'Asia/Seoul')::date = days.day
    group by days.day order by days.day
  ),
  pages as (
    select pv.page_path, count(*) as views, count(distinct pv.visitor_id) as visitors,
           round(coalesce(max(l.secs), 0) / count(*), 1) as avg_dwell
    from pv left join leaves l on l.page_path = pv.page_path
    group by pv.page_path order by views desc limit 30
  ),
  sections as (
    select section, count(*) as views from ev where event_type = 'section_view' and section is not null
    group by section order by views desc limit 30
  ),
  clicks as (
    select target, count(*) as clicks from ev where event_type = 'click' and target is not null
    group by target order by clicks desc limit 30
  ),
  refs as (
    select coalesce(referrer, '(직접 방문)') as referrer, count(*) as sessions from sess
    group by 1 order by sessions desc limit 20
  ),
  utms as (
    select utm_source, coalesce(utm_medium, '') as utm_medium, coalesce(utm_campaign, '') as utm_campaign, count(*) as sessions
    from sess where utm_source is not null group by 1, 2, 3 order by sessions desc limit 20
  ),
  devices as (
    select coalesce(device, 'unknown') as device, count(*) as sessions from sess group by 1 order by sessions desc
  ),
  scroll as (
    select value::int as depth, count(distinct session_id::text || page_path) as reached
    from ev where event_type = 'scroll_depth' group by 1 order by 1
  )
  select jsonb_build_object(
    'kpi', (select to_jsonb(kpi) from kpi),
    'daily', coalesce((select jsonb_agg(to_jsonb(daily) order by daily.day) from daily), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(to_jsonb(pages) order by pages.views desc) from pages), '[]'::jsonb),
    'sections', coalesce((select jsonb_agg(to_jsonb(sections) order by sections.views desc) from sections), '[]'::jsonb),
    'clicks', coalesce((select jsonb_agg(to_jsonb(clicks) order by clicks.clicks desc) from clicks), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(to_jsonb(refs) order by refs.sessions desc) from refs), '[]'::jsonb),
    'utm', coalesce((select jsonb_agg(to_jsonb(utms) order by utms.sessions desc) from utms), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(to_jsonb(devices) order by devices.sessions desc) from devices), '[]'::jsonb),
    'scroll', coalesce((select jsonb_agg(to_jsonb(scroll) order by scroll.depth) from scroll), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

-- 최근 방문 세션 목록
create or replace function public.admin_sessions(p_from timestamptz, p_to timestamptz, p_limit integer default 50, p_offset integer default 0)
returns table (
  session_id uuid, visitor_id uuid, started_at timestamptz, ended_at timestamptz,
  pageviews bigint, clicks bigint, events bigint, entry_page text, device text, referrer text,
  dwell numeric, converted boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
    select e.session_id,
           (array_agg(e.visitor_id))[1],
           min(e.created_at), max(e.created_at),
           count(*) filter (where e.event_type = 'page_view'),
           count(*) filter (where e.event_type = 'click'),
           count(*),
           (array_agg(e.page_path order by e.created_at) filter (where e.event_type = 'page_view'))[1],
           (array_agg(e.device order by e.created_at))[1],
           (array_agg(e.referrer order by e.created_at) filter (where e.event_type = 'page_view'))[1],
           coalesce(sum(e.value) filter (where e.event_type = 'page_leave'), 0),
           bool_or(e.event_type = 'inquiry_submit')
    from public.events e
    where e.created_at >= p_from and e.created_at < p_to
    group by e.session_id
    order by min(e.created_at) desc
    limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end;
$$;

revoke all on function public.admin_dashboard(timestamptz, timestamptz) from public, anon;
revoke all on function public.admin_sessions(timestamptz, timestamptz, integer, integer) from public, anon;
grant execute on function public.admin_dashboard(timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_sessions(timestamptz, timestamptz, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 7. 오래된 데이터 정리
--    · 방문 이벤트: 13개월 지난 데이터 삭제 (개인정보처리방침 7항)
--    · 문의: 3년 지난 데이터 삭제 (개인정보처리방침 3항)
--    관리자 로그인 상태에서 호출하거나, SQL Editor에서 직접 실행:
--      select public.purge_old_events();      select public.purge_old_inquiries();
--    자동 실행은 docs/SETUP.md 의 pg_cron 안내 참고
-- ---------------------------------------------------------------------
create or replace function public.purge_old_events(p_months integer default 13)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare n bigint;
begin
  -- 로그인 사용자는 관리자만 실행 가능. anon에는 실행 권한이 없고,
  -- SQL Editor·pg_cron(로그인 정보 없음)에서는 그대로 실행됨
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  delete from public.events where created_at < now() - make_interval(months => greatest(p_months, 1));
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.purge_old_inquiries(p_years integer default 3)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare n bigint;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  delete from public.inquiries where created_at < now() - make_interval(years => greatest(p_years, 1));
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.purge_old_events(integer) from public, anon;
revoke all on function public.purge_old_inquiries(integer) from public, anon;
grant execute on function public.purge_old_events(integer) to authenticated;
grant execute on function public.purge_old_inquiries(integer) to authenticated;

-- ---------------------------------------------------------------------
-- 8. 관리자 등록 (Authentication > Users 에서 계정을 만든 뒤 실행)
--    아래 이메일을 실제 관리자 이메일로 바꾸고, 주석(--)을 지운 뒤 이 줄만 실행하세요.
-- ---------------------------------------------------------------------
-- insert into public.admins (user_id)
--   select id from auth.users where email = '관리자이메일@example.com'
--   on conflict do nothing;
