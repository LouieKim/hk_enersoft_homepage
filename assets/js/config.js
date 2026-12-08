/*
 * 사이트 설정 — 대표가 직접 채우는 파일 (docs/SETUP.md 3단계)
 *
 * SUPABASE_URL과 SUPABASE_ANON_KEY(또는 publishable 키)는 원래 공개되는 값이라 여기 두어도 됩니다.
 * 단, supabase/schema.sql을 실행해 RLS(Row Level Security)가 켜져 있어야만 안전합니다.
 * RLS가 켜져 있으면 이 키로는 문의·방문 기록을 "넣기"만 할 수 있고, 조회·수정·삭제는
 * 관리자로 로그인한 사용자만 할 수 있습니다.
 *
 * ⚠ service_role 키(또는 secret 키)는 절대 이 파일이나 저장소에 넣지 마세요.
 */
window.HK_CONFIG = {
  SUPABASE_URL: "",       // 예: "https://abcdefghijkl.supabase.co"
  SUPABASE_ANON_KEY: "",  // Supabase > Project Settings > API Keys 의 anon(public) 또는 publishable 키
  CONTACT_EMAIL: "hyeok0724.kim@gmail.com"
};
