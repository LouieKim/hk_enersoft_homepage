/*
 * 자체 방문 분석 + Supabase 저장 헬퍼
 * - 쿠키 없음. localStorage의 무작위 visitor_id와 30분 비활동 기준 session_id만 사용
 * - 이름·IP·이메일 등 개인 식별 정보는 수집하지 않음
 * - 어떤 오류가 나도 페이지 동작을 막지 않도록 모든 처리를 try/catch로 감쌈
 */
(function () {
  "use strict";

  var cfg = window.HK_CONFIG || {};
  var SESSION_TIMEOUT = 30 * 60 * 1000;
  var BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|quora|pinterest|vkshare|w3c_validator|yeti|daumoa|bingpreview|phantom|puppeteer|selenium/i;

  // ---------- Supabase REST 헬퍼 (문의 폼도 사용) ----------
  function configured() {
    return /^https:\/\/.+/.test(cfg.SUPABASE_URL || "") && !!cfg.SUPABASE_ANON_KEY;
  }
  function headers() {
    var h = { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Prefer: "return=minimal" };
    // 구형 anon 키(JWT)는 Authorization에도 넣고, 새 publishable 키는 apikey 헤더만 사용
    if (/^eyJ/.test(cfg.SUPABASE_ANON_KEY)) h.Authorization = "Bearer " + cfg.SUPABASE_ANON_KEY;
    return h;
  }
  /** 테이블에 행 추가. 성공 시 resolve, 실패 시 reject (호출하는 쪽에서 처리) */
  function insert(table, rows, opts) {
    if (!configured()) return Promise.reject(new Error("not_configured"));
    var url = cfg.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/" + table;
    return fetch(url, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(rows),
      keepalive: !!(opts && opts.keepalive),
      credentials: "omit",
      cache: "no-store"
    }).then(function (res) {
      if (!res.ok) throw new Error("http_" + res.status);
      return res;
    });
  }
  window.HK_API = { configured: configured, insert: insert };

  // ---------- 추적 여부 ----------
  function storage(key, val) {
    try {
      if (val === undefined) return window.localStorage.getItem(key);
      window.localStorage.setItem(key, val);
    } catch (e) { return null; }
  }
  var noTrack = false;
  try {
    noTrack = storage("hk_no_track") === "1" || BOT_RE.test(navigator.userAgent || "") || !configured();
  } catch (e) { noTrack = true; }

  // ---------- 식별자 ----------
  function rid() {
    try {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) { /* 아래 방식 사용 */ }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }
  function visitorId() {
    var v = storage("hk_vid");
    if (!v) { v = rid(); storage("hk_vid", v); }
    return v;
  }
  function sessionId() {
    var now = Date.now();
    var sid = storage("hk_sid");
    var last = parseInt(storage("hk_last") || "0", 10);
    if (!sid || !last || now - last > SESSION_TIMEOUT) { sid = rid(); storage("hk_sid", sid); }
    storage("hk_last", String(now));
    return sid;
  }

  // ---------- 페이지 정보 ----------
  // 사이트 루트 = 이 스크립트 위치에서 assets/js/ 를 뺀 곳 (저장소 이름과 무관하게 동작)
  var siteRoot = (function () {
    try {
      var s = document.currentScript && document.currentScript.src;
      if (s) return s.replace(/assets\/js\/analytics\.js.*$/, "");
    } catch (e) { /* 무시 */ }
    return location.origin + "/";
  })();
  function pagePath() {
    var href = location.href.split("#")[0].split("?")[0];
    var p = href.indexOf(siteRoot) === 0 ? "/" + href.slice(siteRoot.length) : location.pathname;
    return p.replace(/index\.html$/, "") || "/";
  }
  function device() {
    var w = window.innerWidth || screen.width || 0;
    var touch = "ontouchstart" in window || (navigator.maxTouchPoints || 0) > 0;
    if (w < 768) return "mobile";
    if (w < 1100 && touch) return "tablet";
    return "desktop";
  }
  function referrerHost() {
    try {
      if (!document.referrer) return null;
      var h = new URL(document.referrer).hostname;
      return h === location.hostname ? null : h.slice(0, 200); // 사이트 내부 이동은 유입 경로가 아님
    } catch (e) { return null; }
  }
  function utm() {
    var o = {};
    try {
      var q = new URLSearchParams(location.search);
      ["source", "medium", "campaign"].forEach(function (k) {
        var v = q.get("utm_" + k);
        if (v) o["utm_" + k] = v.slice(0, 100);
      });
    } catch (e) { /* 무시 */ }
    return o;
  }
  function clip(v, n) { return v == null ? null : String(v).slice(0, n); }

  // ---------- 큐 + 전송 ----------
  var queue = [];
  var timer = null;
  var vid = noTrack ? null : visitorId();
  var path = pagePath();

  function flush(useKeepalive) {
    if (!queue.length) return;
    var rows = queue.splice(0, queue.length);
    clearTimeout(timer); timer = null;
    try {
      insert("events", rows, { keepalive: !!useKeepalive }).catch(function () { /* 분석 실패는 무시 */ });
    } catch (e) { /* 무시 */ }
  }
  function track(type, data) {
    if (noTrack) return;
    try {
      data = data || {};
      var row = {
        visitor_id: vid,
        session_id: sessionId(),
        event_type: type,
        page_path: clip(data.page_path || path, 300),
        page_title: clip(document.title, 200),
        target: clip(data.target, 200),
        section: clip(data.section, 100),
        value: typeof data.value === "number" && isFinite(data.value) ? Math.round(data.value * 100) / 100 : null,
        referrer: data.referrer || null,
        utm_source: data.utm_source || null,
        utm_medium: data.utm_medium || null,
        utm_campaign: data.utm_campaign || null,
        device: device(),
        screen_w: Math.min(window.innerWidth || 0, 10000),
        lang: clip(navigator.language || "", 20)
      };
      queue.push(row);
      if (data.immediate) flush(!!data.keepalive);
      else if (!timer) timer = setTimeout(function () { flush(false); }, 1500);
    } catch (e) { /* 무시 */ }
  }
  window.hkTrack = track;
  window.HK_ANALYTICS = { enabled: !noTrack, flush: flush, pagePath: pagePath };
  if (noTrack) return;

  // ---------- page_view ----------
  try {
    var pv = utm();
    pv.referrer = referrerHost();
    track("page_view", pv);
  } catch (e) { /* 무시 */ }

  // ---------- click: data-track 속성 ----------
  document.addEventListener("click", function (ev) {
    try {
      var el = ev.target && ev.target.closest && ev.target.closest("[data-track]");
      if (!el) return;
      var sec = el.closest("[data-section]");
      var leaving = el.tagName === "A" && el.target !== "_blank";
      track("click", {
        target: el.getAttribute("data-track"),
        section: sec ? sec.getAttribute("data-section") : null,
        immediate: leaving, keepalive: leaving   // 페이지를 떠나는 링크는 바로 전송
      });
    } catch (e) { /* 무시 */ }
  }, true);

  // ---------- section_view: 50% 이상 1초 이상 보이면 1회 ----------
  try {
    if ("IntersectionObserver" in window) {
      var seen = {};
      var timers = {};
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          var name = en.target.getAttribute("data-section");
          if (seen[name]) return;
          if (en.isIntersecting && en.intersectionRatio >= 0.5) {
            if (!timers[name]) {
              timers[name] = setTimeout(function () {
                seen[name] = true;
                track("section_view", { section: name });
                io.unobserve(en.target);
              }, 1000);
            }
          } else if (timers[name]) {
            clearTimeout(timers[name]); timers[name] = null;
          }
        });
      }, { threshold: [0, 0.5, 1] });
      var observe = function () {
        document.querySelectorAll("[data-section]").forEach(function (el) { io.observe(el); });
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observe);
      else observe();
    }
  } catch (e) { /* 무시 */ }

  // ---------- scroll_depth: 25/50/75/100% ----------
  try {
    var marks = [25, 50, 75, 100];
    var reached = {};
    var onScroll = function () {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var pct = max <= 0 ? 100 : ((window.scrollY || doc.scrollTop) / max) * 100;
      marks.forEach(function (m) {
        if (!reached[m] && pct >= m - 0.5) { reached[m] = true; track("scroll_depth", { value: m }); }
      });
      if (reached[100]) window.removeEventListener("scroll", onScroll);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
  } catch (e) { /* 무시 */ }

  // ---------- video_play ----------
  document.addEventListener("play", function (ev) {
    try {
      var v = ev.target;
      if (v && v.tagName === "VIDEO") track("video_play", { target: v.getAttribute("data-track-video") || v.currentSrc.split("/").pop() });
    } catch (e) { /* 무시 */ }
  }, true);

  // ---------- page_leave: 보이는 동안의 체류 시간(초) ----------
  // 탭을 숨길 때마다 그때까지 쌓인 시간만 보내고, 다시 보이면 이어서 잼 (합계 = 총 체류 시간)
  try {
    var visibleSince = document.visibilityState === "visible" ? Date.now() : null;
    var pending = 0;
    var sendLeave = function () {
      if (visibleSince) { pending += Date.now() - visibleSince; visibleSince = null; }
      if (pending >= 500) {
        track("page_leave", { value: Math.min(pending / 1000, 6 * 3600) });
        pending = 0;
      }
      flush(true);
    };
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") sendLeave();
      else visibleSince = Date.now();
    });
    window.addEventListener("pagehide", sendLeave);
  } catch (e) { /* 무시 */ }
})();
