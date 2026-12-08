#!/usr/bin/env node
/*
 * RLS 점검 스크립트 — 실제 Supabase 프로젝트에 공개(anon/publishable) 키로 접속해
 * "넣기는 되고, 보기·고치기·지우기는 안 되는지" 확인합니다.
 *
 * 실행 (Node 18 이상):
 *   node tests/rls-check.mjs
 *   → assets/js/config.js 의 SUPABASE_URL·SUPABASE_ANON_KEY 를 읽어 사용
 *   또는 환경변수로 지정: SUPABASE_URL=... SUPABASE_ANON_KEY=... node tests/rls-check.mjs
 *
 * 주의: 확인을 위해 events 테이블에 page_path='/__rls-check__' 인 기록 1건을 넣습니다.
 *       (관리자 화면 통계에 1건 보일 수 있음. 지우려면 SQL Editor에서
 *        delete from public.events where page_path = '/__rls-check__'; )
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
let url = process.env.SUPABASE_URL || "";
let key = process.env.SUPABASE_ANON_KEY || "";
if (!url || !key) {
  const cfg = readFileSync(join(here, "..", "assets", "js", "config.js"), "utf8");
  url = url || (cfg.match(/SUPABASE_URL:\s*"([^"]*)"/) || [])[1] || "";
  key = key || (cfg.match(/SUPABASE_ANON_KEY:\s*"([^"]*)"/) || [])[1] || "";
}
if (!url || !key) {
  console.error("SUPABASE_URL / SUPABASE_ANON_KEY 가 없습니다. config.js를 채우거나 환경변수로 지정하세요.");
  process.exit(2);
}
url = url.replace(/\/+$/, "");

const headers = { apikey: key, "Content-Type": "application/json" };
if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;

async function call(method, path, body, extra = {}) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method, headers: { ...headers, ...extra }, body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* 본문 없음 */ }
  return { status: res.status, data };
}
const denied = (r) => r.status === 401 || r.status === 403 || (r.status === 200 && Array.isArray(r.data) && r.data.length === 0);

const checks = [
  ["익명 inquiries 조회 거부", async () => denied(await call("GET", "inquiries?select=*&limit=1"))],
  ["익명 events 조회 거부", async () => denied(await call("GET", "events?select=*&limit=1"))],
  ["익명 admins 조회 거부", async () => denied(await call("GET", "admins?select=*&limit=1"))],
  ["익명 inquiries 수정 거부", async () => {
    const r = await call("PATCH", "inquiries?id=gt.0", { status: "done" }, { Prefer: "return=representation" });
    return denied(r);
  }],
  ["익명 inquiries 삭제 거부", async () => denied(await call("DELETE", "inquiries?id=gt.0", null, { Prefer: "return=representation" }))],
  ["익명 events 삭제 거부", async () => denied(await call("DELETE", "events?id=gt.0", null, { Prefer: "return=representation" }))],
  ["익명 inquiries 상태값 지정 거부", async () => {
    const r = await call("POST", "inquiries", [{ company: "rls", name: "rls", email: "rls@example.com", products: ["기타"],
      message: "rls check", consent: true, status: "done" }], { Prefer: "return=minimal" });
    return r.status >= 400;
  }],
  ["익명 관리자 집계 함수 거부", async () => {
    const r = await call("POST", "rpc/admin_dashboard", { p_from: "2020-01-01T00:00:00Z", p_to: "2030-01-01T00:00:00Z" });
    return r.status >= 400;
  }],
  ["익명 events 추가 허용 (사이트 동작 확인)", async () => {
    const r = await call("POST", "events", [{
      visitor_id: crypto.randomUUID(), session_id: crypto.randomUUID(), event_type: "page_view",
      page_path: "/__rls-check__", device: "desktop"
    }], { Prefer: "return=minimal" });
    return r.status === 201;
  }],
  ["잘못된 events 값 거부 (check 제약)", async () => {
    const r = await call("POST", "events", [{ visitor_id: crypto.randomUUID(), session_id: crypto.randomUUID(), event_type: "hack" }],
      { Prefer: "return=minimal" });
    return r.status >= 400;
  }]
];

let failed = 0;
for (const [name, fn] of checks) {
  let ok = false;
  try { ok = await fn(); } catch (e) { console.error(e); }
  console.log(`${ok ? "✔ 통과" : "✘ 실패"}  ${name}`);
  if (!ok) failed++;
}
console.log(failed ? `\n${failed}개 실패 — supabase/schema.sql 을 다시 실행했는지 확인하세요.` : "\n모든 RLS 점검 통과");
process.exit(failed ? 1 : 0);
