/*
 * 관리자 페이지
 * - Supabase Auth(이메일+비밀번호) 로그인 → 받은 토큰으로만 데이터 조회 (RLS가 서버에서 보호)
 * - 화면에 넣는 모든 데이터는 textContent로만 넣음 (XSS 방지, HTML 문자열을 해석해 넣지 않음)
 * - 세션은 sessionStorage에 보관 (탭을 닫으면 로그아웃). 만료 전 자동 갱신, 실패 시 로그인 화면으로
 */
(function () {
  "use strict";

  var cfg = window.HK_CONFIG || {};
  var BASE = (cfg.SUPABASE_URL || "").replace(/\/+$/, "");
  var KEY = cfg.SUPABASE_ANON_KEY || "";
  var SESSION_KEY = "hk_admin_session";
  var TZ = "Asia/Seoul";
  var DAY = 86400000;

  var EVENT_LABEL = {
    page_view: "페이지 열람", click: "클릭", section_view: "섹션 열람", scroll_depth: "스크롤",
    page_leave: "페이지 이탈", inquiry_submit: "문의 제출", video_play: "영상 재생"
  };
  var SECTION_LABEL = {
    hero: "첫 화면", problem: "문제", solutions: "제품 소개", how: "작동 방식", power: "전력 분배",
    traction: "현장 실적", targets: "적용 대상", about: "회사 소개", contact: "문의 폼", cta: "문의 배너",
    solution: "해결 방법", features: "주요 기능", architecture: "구성도", video: "소개 영상", effects: "기대 효과",
    usecases: "쓰임새", faq: "FAQ", privacy: "개인정보처리방침", "404": "404"
  };
  var STATUS_LABEL = { "new": "신규", read: "확인", done: "답변 완료" };
  var DEVICE_LABEL = { desktop: "데스크톱", mobile: "모바일", tablet: "태블릿", unknown: "알 수 없음" };

  // ---------- DOM 도우미 ----------
  function $(id) { return document.getElementById(id); }
  /** el("td", {className:"num"}, ["텍스트", 노드]) — 문자열은 항상 텍스트 노드로 들어감 */
  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === "className") n.className = props[k];
      else if (k === "text") n.textContent = props[k];
      else if (k.indexOf("on") === 0) n.addEventListener(k.slice(2), props[k]);
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) {
      if (c == null) return;
      n.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function show(id, on) { $(id).hidden = !on; }
  function setError(id, msg) { $(id).textContent = msg || ""; }

  function fmtNum(n) { return Number(n || 0).toLocaleString("ko-KR"); }
  function fmtSecs(s) {
    s = Math.round(Number(s) || 0);
    if (s < 60) return s + "초";
    var m = Math.floor(s / 60);
    if (m < 60) return m + "분 " + (s % 60) + "초";
    return Math.floor(m / 60) + "시간 " + (m % 60) + "분";
  }
  function fmtDate(iso, withSec) {
    if (!iso) return "";
    var o = { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false };
    if (withSec) o.second = "2-digit";
    return new Date(iso).toLocaleString("ko-KR", o);
  }
  function fmtTime(iso) {
    return new Date(iso).toLocaleTimeString("ko-KR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  }
  /** 한국 시간 기준 날짜(YYYY-MM-DD)의 0시를 UTC Date로 */
  function kstMidnight(ymd) { return new Date(ymd + "T00:00:00+09:00"); }
  function kstToday() {
    return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  }
  function addDays(ymd, n) { return new Date(kstMidnight(ymd).getTime() + n * DAY + 9 * 3600000).toISOString().slice(0, 10); }

  // ---------- 인증 ----------
  var session = null;
  function loadSession() {
    try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch (e) { session = null; }
  }
  function saveSession(s) {
    session = s;
    try {
      if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); else sessionStorage.removeItem(SESSION_KEY);
    } catch (e) { /* 무시 */ }
  }
  function authHeaders(json) {
    var h = { apikey: KEY };
    if (json) h["Content-Type"] = "application/json";
    return h;
  }
  function toSession(data) {
    var exp = data.expires_at ? data.expires_at * 1000 : Date.now() + (data.expires_in || 3600) * 1000;
    return { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: exp, email: (data.user && data.user.email) || (session && session.email) || "" };
  }
  function login(email, password) {
    return fetch(BASE + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: authHeaders(true), body: JSON.stringify({ email: email, password: password })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data.access_token) {
          var err = new Error(data.error_description || data.msg || data.message || "login_failed");
          err.status = res.status;
          throw err;
        }
        saveSession(toSession(data));
      });
    });
  }
  var refreshing = null;
  function refresh() {
    if (!session || !session.refresh_token) return Promise.reject(new Error("no_session"));
    if (refreshing) return refreshing;
    refreshing = fetch(BASE + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST", headers: authHeaders(true), body: JSON.stringify({ refresh_token: session.refresh_token })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || !data.access_token) throw new Error("refresh_failed");
        saveSession(toSession(data));
      });
    }).then(function () { refreshing = null; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }
  function ensureFresh() {
    if (!session) return Promise.reject(new Error("no_session"));
    if (session.expires_at - Date.now() > 60000) return Promise.resolve();
    return refresh();
  }
  function logout(message) {
    var token = session && session.access_token;
    saveSession(null);
    if (token) {
      fetch(BASE + "/auth/v1/logout", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + token } }).catch(function () {});
    }
    if (dailyChart) { dailyChart.destroy(); dailyChart = null; }
    renderView();
    if (message) { setError("login-error", message); $("login-error").focus(); }
  }

  /** 로그인 토큰으로 REST 호출. 401이면 한 번 갱신 후 재시도, 그래도 실패하면 로그아웃 */
  function api(path, opts, retried) {
    opts = opts || {};
    return ensureFresh().then(function () {
      var h = { apikey: KEY, Authorization: "Bearer " + session.access_token };
      if (opts.body) h["Content-Type"] = "application/json";
      if (opts.prefer) h.Prefer = opts.prefer;
      return fetch(BASE + "/rest/v1/" + path, { method: opts.method || "GET", headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
    }).then(function (res) {
      if (res.status === 401 && !retried) {
        return refresh().then(function () { return api(path, opts, true); });
      }
      if (res.status === 401) throw Object.assign(new Error("unauthorized"), { status: 401 });
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (d) {
          throw Object.assign(new Error(d.message || ("HTTP " + res.status)), { status: res.status });
        });
      }
      if (res.status === 204) return null;
      return res.json();
    }).catch(function (e) {
      if (e && (e.status === 401 || e.message === "refresh_failed" || e.message === "no_session")) {
        logout("세션이 만료되었습니다. 다시 로그인해 주세요.");
      }
      throw e;
    });
  }
  function rpc(fn, args) { return api("rpc/" + fn, { method: "POST", body: args || {} }); }

  // ---------- 화면 전환 ----------
  function renderView() {
    var configured = /^https:\/\/.+/.test(BASE) && !!KEY;
    show("view-config", !configured);
    show("view-login", configured && !session);
    show("view-app", configured && !!session);
    show("admin-user", configured && !!session);
    if (session) $("admin-email").textContent = session.email || "";
  }

  function start() {
    loadSession();
    renderView();
    if (!session) return;
    rpc("is_admin").then(function (ok) {
      if (ok !== true) { logout("관리자 권한이 없는 계정입니다. admins 테이블에 등록되었는지 확인하세요."); return; }
      loadDashboard();
      loadInquiries();
    }).catch(function (e) {
      if (session) setError("dash-error", "데이터를 불러오지 못했습니다: " + e.message);
    });
  }

  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    setError("login-error", "");
    var email = $("login-email").value.trim();
    var pw = $("login-password").value;
    if (!email || !pw) { setError("login-error", "이메일과 비밀번호를 입력해 주세요."); return; }
    var btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    login(email, pw).then(function () {
      $("login-password").value = "";
      start();
    }).catch(function (err) {
      setError("login-error", err.status === 400 || err.status === 401 ? "이메일 또는 비밀번호가 올바르지 않습니다." : "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      $("login-error").focus();
    }).then(function () { btn.disabled = false; });
  });
  $("logout-btn").addEventListener("click", function () { logout(); });

  // 다른 곳에서 열린 이 사이트 페이지의 통계 제외 설정
  var nt = $("notrack-toggle");
  try { nt.checked = localStorage.getItem("hk_no_track") === "1"; } catch (e) { /* 무시 */ }
  nt.addEventListener("change", function () {
    try { if (nt.checked) localStorage.setItem("hk_no_track", "1"); else localStorage.removeItem("hk_no_track"); } catch (e) { /* 무시 */ }
  });

  // ---------- 탭 ----------
  var tabs = [$("tab-dashboard"), $("tab-inquiries")];
  function selectTab(t) {
    tabs.forEach(function (x) {
      var on = x === t;
      x.setAttribute("aria-selected", on ? "true" : "false");
      x.tabIndex = on ? 0 : -1;
      $(x.getAttribute("aria-controls")).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { selectTab(t); });
    t.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        var n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        selectTab(n); n.focus();
      }
    });
  });

  // ---------- 표 그리기 ----------
  /** cols: [{label, key | get(row), num, bar, wrap}] */
  function table(container, rows, cols, opts) {
    clear(container);
    if (!rows || !rows.length) { container.appendChild(el("p", { className: "empty", text: "데이터가 없습니다." })); return; }
    var max = 0;
    cols.forEach(function (c) { if (c.bar) rows.forEach(function (r) { max = Math.max(max, Number(r[c.key]) || 0); }); });
    var thead = el("thead", null, [el("tr", null, cols.map(function (c) { return el("th", { scope: "col", className: c.num ? "num" : "" }, [c.label]); }))]);
    var tbody = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      cols.forEach(function (c) {
        var v = c.get ? c.get(r) : r[c.key];
        var td = el("td", { className: (c.num ? "num" : "") + (c.wrap ? " wrap" : "") });
        if (v != null && typeof v === "object" && v.nodeType) td.appendChild(v);
        else if (c.bar) {
          var w = max ? Math.round((Number(v) || 0) / max * 100) : 0;
          td.appendChild(el("span", { className: "bar-cell" }, [el("i", { style: "width:" + Math.max(w * 0.8, 2) + "px" }), fmtNum(v)]));
        } else td.textContent = v == null ? "" : String(v);
        tr.appendChild(td);
      });
      if (opts && opts.onRow) {
        tr.className = "clickable";
        tr.tabIndex = 0;
        tr.addEventListener("click", function () { opts.onRow(r, tr); });
        tr.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onRow(r, tr); } });
      }
      tbody.appendChild(tr);
    });
    container.appendChild(el("div", { className: "tbl-wrap" }, [el("table", { className: "tbl" }, [thead, tbody])]));
  }

  // ---------- 대시보드 ----------
  var range = { kind: "7", from: null, to: null };
  var sessionOffset = 0;
  var dailyChart = null;

  function computeRange() {
    var today = kstToday();
    var fromYmd, toYmd;
    if (range.kind === "today") { fromYmd = today; toYmd = today; }
    else if (range.kind === "custom") { fromYmd = $("range-from").value; toYmd = $("range-to").value; }
    else { var n = parseInt(range.kind, 10); fromYmd = addDays(today, -(n - 1)); toYmd = today; }
    return { from: kstMidnight(fromYmd), to: kstMidnight(addDays(toYmd, 1)), label: fromYmd === toYmd ? fromYmd : fromYmd + " ~ " + toYmd };
  }

  $("range-to").value = kstToday();
  $("range-from").value = addDays(kstToday(), -6);
  document.querySelectorAll("[data-range]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.getAttribute("data-range") === "custom") {
        var f = $("range-from").value, t = $("range-to").value;
        if (!f || !t || f > t) { setError("dash-error", "시작일과 종료일을 올바르게 선택해 주세요."); return; }
      }
      range.kind = b.getAttribute("data-range");
      document.querySelectorAll("[data-range]").forEach(function (x) { x.classList.toggle("is-active", x === b); });
      loadDashboard();
    });
  });

  function loadDashboard() {
    setError("dash-error", "");
    var r = computeRange();
    $("period-label").textContent = r.label + " (한국 시간)";
    sessionOffset = 0;
    $("timeline-card").hidden = true;
    rpc("admin_dashboard", { p_from: r.from.toISOString(), p_to: r.to.toISOString() }).then(function (d) {
      renderDashboard(d || {});
    }).catch(function (e) { if (session) setError("dash-error", "대시보드를 불러오지 못했습니다: " + e.message); });
    loadSessions(false);
  }

  function renderDashboard(d) {
    var k = d.kpi || {};
    var conv = k.sessions ? (k.converted_sessions / k.sessions * 100) : 0;
    var vals = {
      visitors: fmtNum(k.visitors), sessions: fmtNum(k.sessions), pageviews: fmtNum(k.pageviews),
      avg_dwell: fmtSecs(k.avg_dwell), inquiries: fmtNum(k.inquiries), conversion: conv.toFixed(1) + "%"
    };
    document.querySelectorAll("[data-kpi]").forEach(function (n) { n.textContent = vals[n.getAttribute("data-kpi")]; });

    renderDaily(d.daily || []);
    table($("tbl-pages"), d.pages, [
      { label: "페이지", key: "page_path" },
      { label: "조회수", key: "views", num: true, bar: true },
      { label: "방문자", key: "visitors", num: true },
      { label: "평균 체류", get: function (r) { return fmtSecs(r.avg_dwell); }, num: true }
    ]);
    table($("tbl-sections"), d.sections, [
      { label: "섹션", get: function (r) { return (SECTION_LABEL[r.section] || r.section) + (SECTION_LABEL[r.section] ? " (" + r.section + ")" : ""); } },
      { label: "본 횟수", key: "views", num: true, bar: true }
    ]);
    table($("tbl-clicks"), d.clicks, [
      { label: "버튼 (data-track)", key: "target" },
      { label: "클릭 수", key: "clicks", num: true, bar: true }
    ]);
    table($("tbl-referrers"), d.referrers, [
      { label: "유입 사이트", key: "referrer" },
      { label: "세션", key: "sessions", num: true, bar: true }
    ]);
    table($("tbl-utm"), d.utm, [
      { label: "source", key: "utm_source" }, { label: "medium", key: "utm_medium" },
      { label: "campaign", key: "utm_campaign" }, { label: "세션", key: "sessions", num: true }
    ]);
    var totalDev = (d.devices || []).reduce(function (a, r) { return a + Number(r.sessions || 0); }, 0);
    table($("tbl-devices"), d.devices, [
      { label: "기기", get: function (r) { return DEVICE_LABEL[r.device] || r.device; } },
      { label: "세션", key: "sessions", num: true, bar: true },
      { label: "비율", get: function (r) { return totalDev ? (r.sessions / totalDev * 100).toFixed(1) + "%" : "-"; }, num: true }
    ]);
    table($("tbl-scroll"), d.scroll, [
      { label: "스크롤 깊이", get: function (r) { return r.depth + "%"; } },
      { label: "도달한 페이지뷰", key: "reached", num: true, bar: true }
    ]);
  }

  function renderDaily(rows) {
    var labels = rows.map(function (r) { return String(r.day).slice(5); });
    var fb = $("daily-fallback");
    clear(fb);
    if (window.Chart) {
      $("daily-chart").parentNode.hidden = false;
      var data = {
        labels: labels,
        datasets: [
          { label: "방문자", data: rows.map(function (r) { return r.visitors; }), borderColor: "#0a7870", backgroundColor: "rgba(20,169,154,.15)", fill: true, tension: .3 },
          { label: "페이지뷰", data: rows.map(function (r) { return r.pageviews; }), borderColor: "#002d54", backgroundColor: "#002d54", tension: .3 }
        ]
      };
      if (dailyChart) { dailyChart.data = data; dailyChart.update(); return; }
      dailyChart = new window.Chart($("daily-chart"), {
        type: "line", data: data,
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          interaction: { mode: "index", intersect: false },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
          plugins: { legend: { position: "bottom" } }
        }
      });
    } else {
      // Chart.js를 못 불러오면 표로 대신 표시
      $("daily-chart").parentNode.hidden = true;
      table(fb, rows, [{ label: "날짜", key: "day" }, { label: "방문자", key: "visitors", num: true, bar: true }, { label: "페이지뷰", key: "pageviews", num: true }]);
    }
  }

  var sessionRows = [];
  function loadSessions(append) {
    var r = computeRange();
    if (!append) { sessionOffset = 0; sessionRows = []; }
    rpc("admin_sessions", { p_from: r.from.toISOString(), p_to: r.to.toISOString(), p_limit: 50, p_offset: sessionOffset }).then(function (rows) {
      rows = rows || [];
      sessionRows = sessionRows.concat(rows);
      sessionOffset += rows.length;
      $("more-sessions").hidden = rows.length < 50;
      table($("tbl-sessions"), sessionRows, [
        { label: "시작", get: function (x) { return fmtDate(x.started_at); } },
        { label: "첫 페이지", key: "entry_page" },
        { label: "페이지뷰", key: "pageviews", num: true },
        { label: "클릭", key: "clicks", num: true },
        { label: "체류", get: function (x) { return fmtSecs(x.dwell); }, num: true },
        { label: "기기", get: function (x) { return DEVICE_LABEL[x.device] || x.device || ""; } },
        { label: "유입", get: function (x) { return x.referrer || "(직접 방문)"; } },
        { label: "문의", get: function (x) { return x.converted ? "✔" : ""; } }
      ], { onRow: openTimeline });
    }).catch(function (e) { if (session) setError("dash-error", "세션 목록을 불러오지 못했습니다: " + e.message); });
  }
  $("more-sessions").addEventListener("click", function () { loadSessions(true); });

  function describe(ev) {
    switch (ev.event_type) {
      case "page_view": return (ev.page_title || "") + " (" + (ev.page_path || "") + ")" + (ev.referrer ? " · 유입: " + ev.referrer : "") + (ev.utm_source ? " · utm: " + ev.utm_source : "");
      case "click": return (ev.target || "") + (ev.section ? " · 섹션: " + (SECTION_LABEL[ev.section] || ev.section) : "");
      case "section_view": return SECTION_LABEL[ev.section] || ev.section || "";
      case "scroll_depth": return (ev.value || 0) + "% 도달";
      case "page_leave": return (ev.page_path || "") + " · 체류 " + fmtSecs(ev.value);
      case "inquiry_submit": return "관심 제품: " + (ev.target || "");
      case "video_play": return ev.target || "";
      default: return ev.target || "";
    }
  }
  function openTimeline(row, tr) {
    document.querySelectorAll("#tbl-sessions tr.is-selected").forEach(function (x) { x.classList.remove("is-selected"); });
    tr.classList.add("is-selected");
    api("events?select=created_at,event_type,page_path,page_title,target,section,value,referrer,utm_source&session_id=eq." +
        encodeURIComponent(row.session_id) + "&order=created_at.asc&limit=1000").then(function (evs) {
      var ol = $("timeline");
      clear(ol);
      $("timeline-title").textContent = "세션 타임라인 — " + fmtDate(row.started_at) + " · " + (DEVICE_LABEL[row.device] || row.device || "");
      (evs || []).forEach(function (ev) {
        ol.appendChild(el("li", { className: "ev-" + ev.event_type }, [
          el("time", { datetime: ev.created_at, text: fmtTime(ev.created_at) }),
          el("span", { className: "ev", text: EVENT_LABEL[ev.event_type] || ev.event_type }),
          el("span", { className: "detail", text: describe(ev) })
        ]));
      });
      $("timeline-card").hidden = false;
      $("timeline-title").focus();
    }).catch(function (e) { if (session) setError("dash-error", "타임라인을 불러오지 못했습니다: " + e.message); });
  }

  // ---------- 문의 ----------
  var inquiries = [];
  var statusFilter = "all";
  var selectedId = null;

  function loadInquiries() {
    setError("inq-error", "");
    return api("inquiries?select=*&order=created_at.desc&limit=1000").then(function (rows) {
      inquiries = rows || [];
      renderInquiries();
    }).catch(function (e) { if (session) setError("inq-error", "문의를 불러오지 못했습니다: " + e.message); });
  }
  function updateBadge() {
    var n = inquiries.filter(function (q) { return q.status === "new"; }).length;
    var b = $("new-badge");
    b.textContent = String(n);
    b.hidden = n === 0;
    b.setAttribute("aria-label", "신규 " + n + "건");
  }
  function statusTag(s) { return el("span", { className: "status status-" + s, text: STATUS_LABEL[s] || s }); }
  function filtered() { return inquiries.filter(function (q) { return statusFilter === "all" || q.status === statusFilter; }); }

  function renderInquiries() {
    updateBadge();
    table($("tbl-inquiries"), filtered(), [
      { label: "접수", get: function (q) { return fmtDate(q.created_at); } },
      { label: "상태", get: function (q) { return statusTag(q.status); } },
      { label: "회사명", key: "company" },
      { label: "담당자", key: "name" },
      { label: "관심 제품", get: function (q) { return (q.products || []).join(", "); } }
    ], { onRow: function (q) { openInquiry(q.id); } });
    if (selectedId != null) {
      var still = inquiries.filter(function (q) { return q.id === selectedId; })[0];
      if (still) renderDetail(still); else { $("inq-detail").hidden = true; selectedId = null; }
    }
  }

  document.querySelectorAll("[data-status]").forEach(function (b) {
    b.addEventListener("click", function () {
      statusFilter = b.getAttribute("data-status");
      document.querySelectorAll("[data-status]").forEach(function (x) { x.classList.toggle("is-active", x === b); });
      renderInquiries();
    });
  });

  function copyBtn(value, label) {
    return el("button", {
      type: "button", className: "copy-btn", text: label,
      onclick: function (e) {
        var btn = e.currentTarget;
        var done = function () { btn.textContent = "복사됨"; setTimeout(function () { btn.textContent = label; }, 1500); };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(value).then(done, function () {});
        else {
          var ta = el("textarea"); ta.value = value; document.body.appendChild(ta); ta.select();
          try { document.execCommand("copy"); done(); } catch (err) { /* 무시 */ }
          document.body.removeChild(ta);
        }
      }
    });
  }

  function openInquiry(id) {
    selectedId = id;
    var q = inquiries.filter(function (x) { return x.id === id; })[0];
    if (!q) return;
    renderDetail(q);
    // 신규 문의를 열면 '확인'으로 자동 변경
    if (q.status === "new") saveInquiry(q.id, { status: "read" }, true);
  }

  function renderDetail(q) {
    var box = $("inq-detail");
    clear(box);
    var dl = el("dl");
    [["접수", fmtDate(q.created_at, true)], ["회사명", q.company], ["담당자", q.name],
      ["이메일", q.email], ["연락처", q.phone || "-"], ["관심 제품", (q.products || []).join(", ")],
      ["사업장 유형", q.site_type || "-"], ["충전기 대수", q.charger_count == null ? "-" : String(q.charger_count)],
      ["접수 페이지", q.page_path || "-"]
    ].forEach(function (p) { dl.appendChild(el("dt", { text: p[0] })); dl.appendChild(el("dd", { text: p[1] })); });

    var sel = el("select", { className: "input input-sm", id: "inq-status", "aria-label": "처리 상태" });
    ["new", "read", "done"].forEach(function (s) {
      var o = el("option", { value: s, text: STATUS_LABEL[s] });
      if (q.status === s) o.selected = true;
      sel.appendChild(o);
    });
    var note = el("textarea", { className: "input", id: "inq-note", maxlength: "5000", "aria-label": "관리자 메모" });
    note.value = q.admin_note || "";
    var saved = el("span", { className: "saved", "aria-live": "polite" });
    var save = el("button", {
      type: "button", className: "btn btn-primary btn-sm", text: "저장",
      onclick: function () {
        saveInquiry(q.id, { status: sel.value, admin_note: note.value.trim() || null }).then(function (ok) {
          // 저장 후 상세 패널이 다시 그려지므로 새 요소를 찾아 표시
          var msg = ok && $("inq-detail").querySelector(".saved");
          if (msg) { msg.textContent = "저장했습니다"; setTimeout(function () { msg.textContent = ""; }, 2000); }
        });
      }
    });

    box.appendChild(el("h2", null, [q.company + " · " + q.name, " ", statusTag(q.status)]));
    box.appendChild(el("div", { className: "row" }, [copyBtn(q.email, "이메일 복사"), q.phone ? copyBtn(q.phone, "연락처 복사") : null]));
    box.appendChild(dl);
    box.appendChild(el("p", { className: "msg", text: q.message }));
    box.appendChild(el("div", { className: "row" }, [el("label", { "for": "inq-status", text: "상태" }), sel]));
    box.appendChild(el("label", { "for": "inq-note", text: "관리자 메모" }));
    box.appendChild(note);
    box.appendChild(el("div", { className: "row", style: "margin-top:12px" }, [save, saved]));
    box.hidden = false;
  }

  function saveInquiry(id, patch, silent) {
    return api("inquiries?id=eq." + encodeURIComponent(id), { method: "PATCH", body: patch, prefer: "return=representation" }).then(function (rows) {
      var upd = rows && rows[0];
      if (upd) inquiries = inquiries.map(function (q) { return q.id === id ? upd : q; });
      renderInquiries();
      return true;
    }).catch(function (e) {
      if (!silent && session) setError("inq-error", "저장하지 못했습니다: " + e.message);
      return false;
    });
  }

  // ---------- CSV 내보내기 ----------
  function csvCell(v) {
    var s = v == null ? "" : Array.isArray(v) ? v.join(", ") : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // 엑셀 수식 실행 방지
    return '"' + s.replace(/"/g, '""') + '"';
  }
  $("csv-btn").addEventListener("click", function () {
    var cols = [
      ["접수일시", function (q) { return fmtDate(q.created_at, true); }], ["상태", function (q) { return STATUS_LABEL[q.status] || q.status; }],
      ["회사명", "company"], ["담당자명", "name"], ["이메일", "email"], ["연락처", "phone"], ["관심 제품", "products"],
      ["사업장 유형", "site_type"], ["충전기 대수", "charger_count"], ["문의 내용", "message"], ["관리자 메모", "admin_note"], ["접수 페이지", "page_path"]
    ];
    var lines = [cols.map(function (c) { return csvCell(c[0]); }).join(",")];
    filtered().forEach(function (q) {
      lines.push(cols.map(function (c) { return csvCell(typeof c[1] === "function" ? c[1](q) : q[c[1]]); }).join(","));
    });
    var blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = el("a", { href: URL.createObjectURL(blob), download: "hk-enersoft-inquiries-" + kstToday() + ".csv" });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  // 탭이 다시 보일 때 토큰 갱신 확인
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && session) ensureFresh().catch(function () { logout("세션이 만료되었습니다. 다시 로그인해 주세요."); });
  });

  start();
})();
