/* 공통 화면 동작: 모바일 메뉴, 헤더, 메일 주소 복사, 등장 애니메이션, 숫자 카운터, 전력 차트 */
(function () {
  "use strict";

  var T = (window.HK_CONTENT && window.HK_CONTENT.common) || {};
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var root = document.documentElement;
  if (!reduceMotion && "IntersectionObserver" in window) root.classList.add("js-motion");

  // ---------- 토스트 ----------
  var toastEl, toastTimer;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("is-shown");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-shown"); }, 2400);
  }
  window.hkToast = toast;

  // ---------- 모바일 메뉴 ----------
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  function setMenu(open) {
    if (!toggle || !nav) return;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? (T.menuClose || "메뉴 닫기") : (T.menuOpen || "메뉴 열기"));
    nav.classList.toggle("is-open", open);
  }
  if (toggle && nav) {
    toggle.addEventListener("click", function () { setMenu(toggle.getAttribute("aria-expanded") !== "true"); });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") { setMenu(false); toggle.focus(); }
    });
    window.addEventListener("resize", function () { if (window.innerWidth > 960) setMenu(false); });
  }

  // ---------- 헤더 그림자 ----------
  var header = document.querySelector(".site-header");
  function onScroll() { if (header) header.classList.toggle("is-scrolled", window.scrollY > 8); }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // ---------- 연도 ----------
  document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

  // ---------- 메일 주소 복사 ----------
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error("copy"));
      } catch (e) { reject(e); }
    });
  }
  window.hkCopy = copyText;
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-copy]");
    if (!btn) return;
    e.preventDefault();
    copyText(btn.getAttribute("data-copy")).then(
      function () { toast(T.copied || "복사했습니다"); },
      function () { toast(T.copyFailed || "복사하지 못했습니다"); }
    );
  });

  // ---------- 등장 시 동작 ----------
  function animateCount(el) {
    var target = parseFloat(el.getAttribute("data-count"));
    var decimals = (el.getAttribute("data-count").split(".")[1] || "").length;
    var out = el.querySelector("[data-count-value]") || el;
    if (reduceMotion || !isFinite(target)) { out.textContent = target.toFixed(decimals); return; }
    var start = null, dur = 1400;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      out.textContent = (target * eased).toFixed(decimals);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function activate(el) {
    el.classList.add("is-visible");
    if (el.hasAttribute("data-count")) animateCount(el);
    if (el.matches("[data-power]")) el.classList.add("is-active");
  }
  var watched = document.querySelectorAll(".reveal, [data-count], [data-power]");
  if ("IntersectionObserver" in window && !reduceMotion) {
    // 카운터는 처음엔 0에서 시작
    document.querySelectorAll("[data-count]").forEach(function (el) {
      var out = el.querySelector("[data-count-value]") || el;
      out.textContent = "0";
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { activate(en.target); io.unobserve(en.target); }
      });
    }, { threshold: 0.25, rootMargin: "0px 0px -40px 0px" });
    watched.forEach(function (el) { io.observe(el); });
  } else {
    watched.forEach(function (el) { el.classList.add("is-visible"); if (el.matches("[data-power]")) el.classList.add("is-active"); });
  }

  // ---------- 영상: 화면에서 벗어나면 일시정지 ----------
  if ("IntersectionObserver" in window) {
    var vio = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (!en.isIntersecting && !en.target.paused) en.target.pause(); });
    });
    document.querySelectorAll("video").forEach(function (v) { vio.observe(v); });
  }
})();
