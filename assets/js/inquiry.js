/*
 * 도입 문의 폼 — config.js에 Supabase 값이 있을 때만 폼을 보여 줌 (없으면 메일 안내만)
 * - Supabase inquiries 테이블에 저장만 함 (메일 발송 기능 없음 — 관리자 페이지에서 확인)
 * - 스팸 방지: honeypot 필드, 같은 브라우저 1분 내 재전송 차단, 길이 제한
 * - 저장 실패 시 입력 내용을 지우지 않고 연락처 메일 주소를 안내
 */
(function () {
  "use strict";

  var C = (window.HK_CONTENT && window.HK_CONTENT.inquiry) || {};
  var E = C.errors || {};
  var cfg = window.HK_CONFIG || {};
  var EMAIL = cfg.CONTACT_EMAIL || "hyeok0724.kim@gmail.com";
  var RESEND_MS = 60 * 1000;
  var LAST_KEY = "hk_last_inquiry";

  // DB의 check 제약과 같은 값 (supabase/schema.sql)
  var LIMITS = { company: 100, name: 50, email: 200, phone: 30, message: 3000, charger_count: 10000 };
  var PRODUCTS = ["EnerOne Box", "AI 예지보전", "CSMS", "기타"];
  var SITE_TYPES = ["제조공장", "물류센터", "차고지", "충전사업자", "기타"];

  function $(form, sel) { return form.querySelector(sel); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 무시 */ } }

  function setError(form, name, msg) {
    var box = $(form, '[data-error-for="' + name + '"]');
    var target = name === "products" ? $(form, 'fieldset[data-field="products"]') : form.elements[name];
    if (box) { box.textContent = msg || ""; box.classList.toggle("is-shown", !!msg); }
    if (target && target.setAttribute) {
      if (msg) target.setAttribute("aria-invalid", "true"); else target.removeAttribute("aria-invalid");
    }
  }

  function readForm(form) {
    var f = form.elements;
    var products = [];
    form.querySelectorAll('input[name="products"]:checked').forEach(function (el) {
      if (PRODUCTS.indexOf(el.value) !== -1) products.push(el.value);
    });
    var count = (f.charger_count.value || "").trim();
    return {
      company: f.company.value.trim(),
      name: f.name.value.trim(),
      email: f.email.value.trim(),
      phone: f.phone.value.trim(),
      products: products,
      site_type: SITE_TYPES.indexOf(f.site_type.value) !== -1 ? f.site_type.value : null,
      charger_count: count === "" ? null : Number(count),
      message: f.message.value.trim(),
      consent: !!f.consent.checked
    };
  }

  function validate(form, d) {
    var errs = {};
    if (!d.company) errs.company = E.required;
    else if (d.company.length > LIMITS.company) errs.company = E.tooLong;
    if (!d.name) errs.name = E.required;
    else if (d.name.length > LIMITS.name) errs.name = E.tooLong;
    if (!d.email) errs.email = E.required;
    else if (d.email.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) errs.email = E.email;
    if (d.phone && (d.phone.length > LIMITS.phone || !/^[0-9+\-()\s]+$/.test(d.phone))) errs.phone = E.phone;
    if (!d.products.length) errs.products = E.products;
    if (d.charger_count !== null && (!Number.isInteger(d.charger_count) || d.charger_count < 0 || d.charger_count > LIMITS.charger_count)) errs.charger_count = E.number;
    if (!d.message) errs.message = E.required;
    else if (d.message.length > LIMITS.message) errs.message = E.tooLong;
    if (!d.consent) errs.consent = E.consent;
    ["company", "name", "email", "phone", "products", "charger_count", "message", "consent"].forEach(function (k) {
      setError(form, k, errs[k] || "");
    });
    return errs;
  }

  function showStatus(form, kind, title, body, withMail) {
    var st = $(form, ".form-status");
    st.className = "form-status is-shown " + kind;
    st.textContent = "";
    var strong = document.createElement("strong");
    strong.textContent = title;
    st.appendChild(strong);
    if (body || withMail) {
      var p = document.createElement("span");
      p.className = "mail-fallback";
      p.textContent = (body || "") + " ";
      if (withMail) {
        var addr = document.createElement("strong");
        addr.className = "fail-mail";
        addr.textContent = EMAIL;
        var b = document.createElement("button");
        b.type = "button";
        b.className = "copy-btn";
        b.setAttribute("data-copy", EMAIL);
        b.setAttribute("data-track", "copy_email_fail");
        b.textContent = "주소 복사";
        p.appendChild(addr);
        p.appendChild(document.createTextNode(" "));
        p.appendChild(b);
      }
      st.appendChild(p);
    }
    st.focus();
  }
  function hideStatus(form) { var st = $(form, ".form-status"); st.className = "form-status"; st.textContent = ""; }

  function showSuccess(form) {
    var wrap = form.parentNode.querySelector(".form-success");
    form.hidden = true;
    if (wrap) { wrap.hidden = false; var h = wrap.querySelector("h3"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } }
  }

  function init(form) {
    var btn = $(form, 'button[type="submit"]');
    var success = form.parentNode.querySelector(".form-success");
    if (success) {
      var again = success.querySelector("[data-new-inquiry]");
      if (again) again.addEventListener("click", function () {
        form.reset(); hideStatus(form); success.hidden = true; form.hidden = false;
        var first = form.elements.company; if (first) first.focus();
      });
    }

    // 입력하면서 해당 항목 오류는 지움
    form.addEventListener("input", function (e) {
      var n = e.target.name;
      if (n && $(form, '[data-error-for="' + n + '"].is-shown')) setError(form, n, "");
    });
    form.addEventListener("change", function (e) {
      var n = e.target.name;
      if (n === "products" || n === "consent") setError(form, n, "");
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      hideStatus(form);
      var d = readForm(form);
      var errs = validate(form, d);
      var keys = Object.keys(errs);
      if (keys.length) {
        showStatus(form, "err", C.fixErrors || "표시된 항목을 확인해 주세요.");
        var first = keys[0] === "products" ? form.querySelector('input[name="products"]') : form.elements[keys[0]];
        if (first && first.focus) first.focus();
        return;
      }

      // honeypot: 사람에게는 보이지 않는 칸이 채워져 있으면 봇으로 보고 저장하지 않음
      if (form.elements.website && form.elements.website.value) {
        showSuccess(form);
        return;
      }

      var last = parseInt(lsGet(LAST_KEY) || "0", 10);
      if (last && Date.now() - last < RESEND_MS) {
        showStatus(form, "err", C.tooFast || "1분 뒤에 다시 보내 주세요.");
        return;
      }

      var row = {
        company: d.company, name: d.name, email: d.email, phone: d.phone || null,
        products: d.products, site_type: d.site_type, charger_count: d.charger_count,
        message: d.message, consent: true,
        user_agent: (navigator.userAgent || "").slice(0, 300),
        page_path: (window.HK_ANALYTICS && window.HK_ANALYTICS.pagePath()) || location.pathname.slice(0, 300)
      };

      btn.disabled = true;
      var label = btn.textContent;
      btn.textContent = C.sending || "보내는 중…";

      var api = window.HK_API;
      var p = api ? api.insert("inquiries", [row]) : Promise.reject(new Error("no_api"));
      p.then(function () {
        lsSet(LAST_KEY, String(Date.now()));
        try { if (window.hkTrack) window.hkTrack("inquiry_submit", { target: d.products.join(","), immediate: true }); } catch (err) { /* 무시 */ }
        showSuccess(form);
        form.reset();
      }).catch(function () {
        // 입력 내용은 그대로 두고 메일 주소 안내
        showStatus(form, "err", C.failTitle || "문의를 저장하지 못했습니다.", C.failBody, true);
      }).then(function () {
        btn.disabled = false;
        btn.textContent = label;
      });
    });
  }

  // DB(Supabase)가 설정된 경우에만 문의 폼을 보여 줌.
  // 설정 전(config.js가 비어 있음)에는 HTML 기본 상태 그대로 메일 안내만 보임.
  var dbOn = !!(window.HK_API && window.HK_API.configured());
  if (!dbOn) return;
  document.querySelectorAll("[data-db-on]").forEach(function (el) { el.hidden = false; });
  document.querySelectorAll("[data-db-off]").forEach(function (el) { el.hidden = true; });
  document.querySelectorAll("form[data-inquiry-form]").forEach(init);
})();
