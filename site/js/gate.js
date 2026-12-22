// Пароль на вход в сайт. В коде хранится только хеш пароля (SHA-256), сам пароль восстановить из него нельзя.
// Это «дверь с кодом», а не сервер с замком: файлы сайта на GitHub Pages остаются доступны по прямым ссылкам.
// Сменить пароль: новый хеш = SHA-256(SALT + пароль маленькими буквами) — попросите Claude. Регистр и пробелы по краям не важны.
(function () {
  "use strict";
  var HASH = "c21494754485a72d6adb7c8c5b4ad90304ce3aabccff37db37f086b2dd634073";
  // Второй пароль: простой просмотр (генплан и квартиры, примерные цифры, размытые чертежи).
  var HASH_LITE = "3017526d8e5fae347b6a58e344b415e8a258c97704229fc120fc610cdb24a2ae";
  var SALT = "oshcity-gate-2";
  var KEY = "oc_gate", DAYS = 30;
  // Вход через Google: Client ID из Google Cloud (не секрет). Пока пусто — кнопки Google нет, работает только пароль.
  var GOOGLE_ID = "828473829664-udd5foql9rbobp12s15ojkam184iug3j.apps.googleusercontent.com";
  var API = "https://script.google.com/macros/s/AKfycbyqhmT5Hh7gTgDrPIwhVBsaOlxmr95jrOcAjuY_R9N4_9eqjpAJcZ3HGFiemZ6grzHRMg/exec";   // «Osh City Admin»
  var GKEY = "oc_pass";

  function call(action, data) {
    data = data || {}; data.action = action;
    return fetch(API, { method: "POST", body: JSON.stringify(data) }).then(function (r) { return r.json(); });
  }
  // пропуск после входа через Google: пускаем сразу, а в фоне спрашиваем, не забрал ли администратор доступ
  function googlePass() {
    if (!GOOGLE_ID) return false;
    try {
      var v = JSON.parse(localStorage.getItem(GKEY) || "null");
      if (!v || !(v.until > Date.now())) return false;
      call("accessCheck", { pass: v.pass }).then(function (r) {
        if (r && r.ok && r.allowed === false) { localStorage.removeItem(GKEY); location.reload(); }
      }).catch(function () { /* нет связи — не выгоняем */ });
      return true;
    } catch (e) { return false; }
  }

  function remembered() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && v.until > Date.now() && (v.h === HASH || v.h === HASH_LITE)) return v.h;
    } catch (e) { /* нет */ }
    try {
      var s = sessionStorage.getItem(KEY);
      if (s === HASH || s === HASH_LITE) return s;
    } catch (e) { /* нет */ }
    return "";
  }
  // Полный вид — только по основному паролю. Второй пароль и вход через Google — простой просмотр.
  var known = remembered();
  window.OC_LITE = known !== HASH;
  window.OC_LOGOUT = function () {
    try { localStorage.removeItem(KEY); localStorage.removeItem(GKEY); sessionStorage.removeItem(KEY); } catch (e) { /* нет */ }
    location.reload();
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-logout]");
    if (b) { e.preventDefault(); window.OC_LOGOUT(); }
  });
  if (window.OC_LITE) document.documentElement.classList.add("lite");
  // в простом просмотре есть только главная страница
  var extra = /\/(catalog|resale)(\.html)?$/.test(location.pathname);
  function home() { location.replace("index.html"); }
  if (known === HASH) return;
  if (known || googlePass()) { if (extra) home(); return; }

  // прячем страницу до ввода пароля (стиль ставится до отрисовки)
  var hide = document.createElement("style");
  hide.id = "gate-hide";
  hide.textContent = "body > *:not(#gate){display:none !important} html,body{overflow:hidden !important;background:#0d3326 !important}";
  document.head.appendChild(hide);

  function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }

  function show() {
    var g = document.createElement("div");
    g.id = "gate";
    g.setAttribute("role", "dialog");
    g.setAttribute("aria-modal", "true");
    g.innerHTML =
      '<style>' +
      '#gate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:20px;background:radial-gradient(120% 90% at 50% 0%,#164d3a 0%,#0d3326 55%,#081f17 100%);font-family:Manrope,system-ui,sans-serif;color:#fff}' +
      '#gate form{width:min(380px,100%);background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:24px;padding:26px 22px;box-shadow:0 30px 80px -20px rgba(0,0,0,.6);text-align:center}' +
      '#gate .g-logo{font:700 22px/1 Unbounded,Manrope,sans-serif;letter-spacing:.04em;margin:0 0 6px}#gate .g-logo b{color:#d9b46a}' +
      '#gate p{margin:0 0 18px;opacity:.8;font-size:15px}' +
      '#gate input{width:100%;box-sizing:border-box;font:600 17px Manrope,sans-serif;padding:14px 16px;border-radius:14px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.95);color:#13261e;outline:none;text-align:center}' +
      '#gate input:focus{border-color:#d9b46a;box-shadow:0 0 0 3px rgba(217,180,106,.35)}' +
      '#gate button{width:100%;margin-top:12px;font:800 16px Manrope,sans-serif;padding:14px;border:0;border-radius:14px;background:linear-gradient(90deg,#e6c27a,#c9a053);color:#0d3326;cursor:pointer}' +
      '#gate .g-err{min-height:20px;margin:10px 0 0;font-size:14px;color:#ffb4a8}' +
      '#gate label{display:flex;gap:8px;align-items:center;justify-content:center;margin-top:12px;font-size:13px;opacity:.85}' +
      '#gate label input{width:16px;height:16px;padding:0;flex:none}' +
      '#gate .g-or{display:flex;align-items:center;gap:10px;margin:8px 0 14px;font-size:13px;opacity:.7}#gate .g-or:before,#gate .g-or:after{content:"";flex:1;height:1px;background:rgba(255,255,255,.3)}' +
      '#gate .g-btn{display:flex;justify-content:center;min-height:44px;color-scheme:light}#gate .g-note{font-size:13px;margin:12px 0 0}' +
      '#gate select{width:100%;box-sizing:border-box;font:600 16px Manrope,sans-serif;padding:13px 14px;margin-top:10px;border-radius:14px;border:0;background:#fff;color:#13261e}' +
      '#gate .g-req input[type=tel]{margin-top:10px}#gate .g-req label{text-align:left;align-items:flex-start}#gate a{color:#e6c27a}' +
      '#gate button.g-link{background:none;color:#fff;font-weight:600;font-size:14px;opacity:.8;margin-top:4px;padding:10px}' +
      '</style>' +
      '<form autocomplete="on">' +
      '<div class="g-logo">OSH <b>CITY</b></div>' +
      '<p>Сайт закрыт. Введите пароль, чтобы войти.</p>' +
      '<input type="password" name="password" autocomplete="current-password" placeholder="Пароль" aria-label="Пароль" required>' +
      '<button type="submit">Войти</button>' +
      '<label><input type="checkbox" name="remember" checked> Запомнить на этом устройстве на 30 дней</label>' +
      '<div class="g-err" aria-live="polite"></div>' +
      (GOOGLE_ID ? '<div class="g-or">или</div><div class="g-btn"></div><p class="g-note">Нет пароля? Войдите через Google и отправьте запрос на доступ.</p>' : '') +
      '</form>';
    document.body.appendChild(g);
    var form = g.querySelector("form"), input = form.elements.password, err = g.querySelector(".g-err");
    if (GOOGLE_ID) setupGoogle(g, form, err);
    setTimeout(function () { input.focus(); }, 50);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!window.crypto || !crypto.subtle) { err.textContent = "Браузер слишком старый. Откройте сайт в Chrome или Safari."; return; }
      sha256(SALT + input.value.trim().toLowerCase()).then(function (h) {
        if (h !== HASH && h !== HASH_LITE) { err.textContent = "Неверный пароль"; input.select(); return; }
        try {
          if (form.elements.remember.checked) localStorage.setItem(KEY, JSON.stringify({ h: h, until: Date.now() + DAYS * 864e5 }));
          else sessionStorage.setItem(KEY, h);
        } catch (x) {
          if (h === HASH) { err.textContent = "Браузер не запоминает вход. Откройте сайт не в приватном режиме."; return; }
        }
        if (h === HASH) location.reload();   // страница под паролем загружена в простом виде — открываем полный
        else open(g);
      });
    });
  }

  function open(g) {
    if (extra) { home(); return; }
    g.remove();
    var st = document.getElementById("gate-hide");
    if (st) st.remove();
  }

  /* ---------- вход и запрос доступа через Google ---------- */
  function setupGoogle(g, form, err) {
    var box = form.querySelector(".g-btn");
    // Google не пускает во встроенных браузерах приложений
    if (/Instagram|FBAN|FBAV|FB_IAB|Telegram|TikTok|musical_ly|Bytedance|; wv\)/i.test(navigator.userAgent)) {
      box.innerHTML = "";
      form.querySelector(".g-note").textContent = "Чтобы войти через Google, откройте сайт в Chrome или Safari.";
      return;
    }
    var s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client?hl=ru"; s.async = true;
    s.onload = function () {
      google.accounts.id.initialize({ client_id: GOOGLE_ID, callback: function (r) { login(g, form, err, r.credential); } });
      google.accounts.id.renderButton(box, { theme: "outline", size: "large", shape: "pill", text: "continue_with", locale: "ru", width: Math.min(300, form.clientWidth - 44) });
    };
    s.onerror = function () { form.querySelector(".g-note").textContent = "Кнопка Google не загрузилась. Обновите страницу или войдите по паролю."; };
    document.head.appendChild(s);
  }

  var ERR = { google: "Google не подтвердил вход. Попробуйте ещё раз.", full: "Сейчас слишком много запросов. Напишите нам в WhatsApp.", consent: "Нужно согласие на обработку данных." };

  function login(g, form, err, credential) {
    err.textContent = "Проверяем…";
    call("access", { credential: credential }).then(function (r) {
      if (!r.ok) { err.textContent = ERR[r.error] || "Не получилось. Попробуйте позже."; return; }
      if (r.status === "allowed") {
        try { localStorage.setItem(GKEY, JSON.stringify({ pass: r.pass, until: Date.now() + r.days * 864e5 })); } catch (x) { /* приватный режим */ }
        open(g);
      } else if (r.status === "none") request(g, form, credential, r);
      else state(g, form, credential, r.status);
    }).catch(function () { err.textContent = "Нет связи. Попробуйте ещё раз."; });
  }

  function request(g, form, credential, who) {
    var f = document.createElement("form");
    f.className = "g-req";
    f.innerHTML = '<div class="g-logo">Запрос доступа</div><p class="g-who"></p>' +
      '<select name="who" aria-label="Кто вы"><option value="клиент">Я клиент</option><option value="партнёр">Я партнёр</option><option value="сотрудник">Я сотрудник</option></select>' +
      '<input type="tel" name="phone" autocomplete="tel" maxlength="25" placeholder="Телефон (необязательно)" aria-label="Телефон">' +
      '<label><input type="checkbox" name="consent" required><span>Согласен передать имя, почту и фото из Google и телефон, чтобы получить доступ. <a href="privacy.html" target="_blank" rel="noopener">Подробнее</a></span></label>' +
      '<button type="submit">Отправить запрос</button><button type="button" class="g-link">Назад</button><div class="g-err" aria-live="polite"></div>';
    f.querySelector(".g-who").textContent = (who.name ? who.name + ", " : "") + who.email;
    form.replaceWith(f);
    f.querySelector(".g-link").onclick = function () { g.remove(); show(); };
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var b = f.querySelector("button"), er = f.querySelector(".g-err");
      b.disabled = true; er.textContent = "Отправляем…";
      call("accessRequest", { credential: credential, who: f.elements.who.value, phone: f.elements.phone.value, consent: f.elements.consent.checked }).then(function (r) {
        b.disabled = false;
        if (r.ok) state(g, f, credential, r.status); else er.textContent = ERR[r.error] || "Не получилось. Попробуйте позже.";
      }).catch(function () { b.disabled = false; er.textContent = "Нет связи. Попробуйте ещё раз."; });
    });
  }

  function state(g, form, credential, status) {
    var f = document.createElement("form"), denied = status === "denied";
    f.innerHTML = '<div class="g-logo">' + (denied ? "Доступ закрыт" : "Запрос отправлен") + '</div><p>' +
      (denied ? "Администратор не открыл доступ для этого аккаунта." : "Администратор рассмотрит запрос. Когда доступ откроют, войдите через Google ещё раз.") + '</p>' +
      (denied ? "" : '<button type="submit">Проверить доступ</button>') + '<button type="button" class="g-link">Ко входу</button><div class="g-err" aria-live="polite"></div>';
    form.replaceWith(f);
    f.querySelector(".g-link").onclick = function () { g.remove(); show(); };
    f.addEventListener("submit", function (e) { e.preventDefault(); login(g, f, f.querySelector(".g-err"), credential); });
  }

  if (document.body) show();
  else document.addEventListener("DOMContentLoaded", show);
})();
