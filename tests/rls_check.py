"""
RLS 점검 (Python 판) — rls-check.mjs 와 같은 내용. Node가 없을 때 사용하세요.
실행:  python tests/rls_check.py
       (assets/js/config.js 값을 읽음. 환경변수 SUPABASE_URL / SUPABASE_ANON_KEY 로도 지정 가능)
주의: events 테이블에 page_path='/__rls-check__' 기록 1건을 넣습니다.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_config():
    url, key = os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_ANON_KEY", "")
    if not (url and key):
        cfg = open(os.path.join(ROOT, "assets", "js", "config.js"), encoding="utf-8").read()
        url = url or (re.search(r'SUPABASE_URL:\s*"([^"]*)"', cfg) or [None, ""])[1]
        key = key or (re.search(r'SUPABASE_ANON_KEY:\s*"([^"]*)"', cfg) or [None, ""])[1]
    return url.rstrip("/"), key


URL, KEY = load_config()


def call(method, path, body=None, prefer=None):
    h = {"apikey": KEY, "Content-Type": "application/json"}
    if KEY.startswith("eyJ"):
        h["Authorization"] = "Bearer " + KEY
    if prefer:
        h["Prefer"] = prefer
    req = urllib.request.Request(f"{URL}/rest/v1/{path}", method=method, headers=h,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        return e.code, None


def denied(res):
    status, data = res
    return status in (401, 403) or (status == 200 and data == [])


def main():
    if not (URL and KEY):
        print("SUPABASE_URL / SUPABASE_ANON_KEY 가 없습니다. config.js를 채우거나 환경변수로 지정하세요.")
        return 2
    rid = lambda: str(uuid.uuid4())
    checks = [
        ("익명 inquiries 조회 거부", lambda: denied(call("GET", "inquiries?select=*&limit=1"))),
        ("익명 events 조회 거부", lambda: denied(call("GET", "events?select=*&limit=1"))),
        ("익명 admins 조회 거부", lambda: denied(call("GET", "admins?select=*&limit=1"))),
        ("익명 inquiries 수정 거부", lambda: denied(call("PATCH", "inquiries?id=gt.0", {"status": "done"}, "return=representation"))),
        ("익명 inquiries 삭제 거부", lambda: denied(call("DELETE", "inquiries?id=gt.0", None, "return=representation"))),
        ("익명 events 삭제 거부", lambda: denied(call("DELETE", "events?id=gt.0", None, "return=representation"))),
        ("익명 inquiries 상태값 지정 거부", lambda: call("POST", "inquiries", [{
            "company": "rls", "name": "rls", "email": "rls@example.com", "products": ["기타"],
            "message": "rls check", "consent": True, "status": "done"}], "return=minimal")[0] >= 400),
        ("익명 관리자 집계 함수 거부", lambda: call("POST", "rpc/admin_dashboard",
                                         {"p_from": "2020-01-01T00:00:00Z", "p_to": "2030-01-01T00:00:00Z"})[0] >= 400),
        ("익명 events 추가 허용 (사이트 동작 확인)", lambda: call("POST", "events", [{
            "visitor_id": rid(), "session_id": rid(), "event_type": "page_view",
            "page_path": "/__rls-check__", "device": "desktop"}], "return=minimal")[0] == 201),
        ("잘못된 events 값 거부 (check 제약)", lambda: call("POST", "events", [{
            "visitor_id": rid(), "session_id": rid(), "event_type": "hack"}], "return=minimal")[0] >= 400),
    ]
    failed = 0
    for name, fn in checks:
        try:
            ok = fn()
        except Exception as e:  # 네트워크 오류 등
            print(e)
            ok = False
        print(("✔ 통과  " if ok else "✘ 실패  ") + name)
        failed += 0 if ok else 1
    print(f"\n{failed}개 실패 — supabase/schema.sql 을 다시 실행했는지 확인하세요." if failed else "\n모든 RLS 점검 통과")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
