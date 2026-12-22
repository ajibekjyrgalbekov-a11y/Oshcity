// Доступ к сайту через Google: Client ID из Google Cloud (не секрет, тот же, что в site/js/gate.js)
const GOOGLE_CLIENT_ID = "828473829664-udd5foql9rbobp12s15ojkam184iug3j.apps.googleusercontent.com";
const ACCESS_SHEET = "Доступ";
const ACCESS_HEADER = ["Запрос", "Почта", "Имя", "Телефон", "Кто", "Статус", "Решение", "Последний вход", "Google ID", "Фото", "Согласие"];
const ACCESS_WHO = ["сотрудник", "партнёр", "клиент"];
const ACCESS_DAYS = 30, ACCESS_MAX_PENDING = 300, ACCESS_MAX_MAILS = 20;

function accessRoute_(d) {
  switch (d.action) {
    case "access": return accessLogin_(d);
    case "accessRequest": return accessRequest_(d);
    case "accessCheck": return accessCheck_(d);
    case "accessSet": requireToken_(d.token); return accessSet_(d);
    default: return { ok: false, error: "unknown_action" };
  }
}

/** Запустите один раз после вставки этого кода: Google попросит новые разрешения (проверка входа и письма о запросах). */
function prepareAccess() {
  accessSheet_(SpreadsheetApp.openById(SHEET_ID));
  UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=test", { muteHttpExceptions: true });
  Logger.log("Готово. Писем на сегодня осталось: " + MailApp.getRemainingDailyQuota() + ". Client ID " + (GOOGLE_CLIENT_ID ? "вписан." : "ещё не вписан!"));
}

function accessSheet_(ss) {
  let sh = ss.getSheetByName(ACCESS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(ACCESS_SHEET);
    sh.appendRow(ACCESS_HEADER);
    sh.getRange(1, 1, 1, ACCESS_HEADER.length).setFontWeight("bold").setBackground("#0d3326").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }
  return sh;
}

function cell_(v, n) { return String(v == null ? "" : v).slice(0, n).replace(/^[=+\-@\t\r]/, "'$&"); }   // не даём записать формулу
function uncell_(v) { return String(v == null ? "" : v).replace(/^'/, ""); }

/** Проверяет подпись входа у самого Google. Возвращает {sub, email, name, photo} или null. */
function googleUser_(credential) {
  const t = String(credential || "");
  if (!GOOGLE_CLIENT_ID || t.length > 4000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(t)) return null;
  const res = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(t), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  const u = JSON.parse(res.getContentText());
  if (u.aud !== GOOGLE_CLIENT_ID || !/^(https:\/\/)?accounts\.google\.com$/.test(u.iss || "")) return null;
  if (Number(u.exp) * 1000 < Date.now() || String(u.email_verified) !== "true" || !u.sub) return null;
  return { sub: String(u.sub), email: String(u.email).toLowerCase(), name: String(u.name || ""), photo: /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(u.picture || "") ? u.picture : "" };
}

function accessFind_(sh, sub) {
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (uncell_(rows[i][8]) === "g" + sub) return { row: i + 1, status: String(rows[i][5]), v: rows[i] };
  return null;
}

function accessToken_(sub) {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty("ACCESS_KEY");
  if (!key) { key = Utilities.getUuid() + Utilities.getUuid(); props.setProperty("ACCESS_KEY", key); }
  const body = sub + "." + (Date.now() + ACCESS_DAYS * 864e5);
  return body + "." + sign_(body, key);
}
function sign_(body, key) {
  return Utilities.computeHmacSha256Signature(body, key).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join("");
}

/** Вход: разрешённый получает пропуск на 30 дней; о новом человеке здесь ничего не сохраняем. */
function accessLogin_(d) {
  const u = googleUser_(d.credential);
  if (!u) return { ok: false, error: "google" };
  const sh = accessSheet_(SpreadsheetApp.openById(SHEET_ID));
  const f = accessFind_(sh, u.sub);
  if (!f) return { ok: true, status: "none", name: u.name, email: u.email };
  if (f.status !== "разрешён") return { ok: true, status: f.status === "отказ" ? "denied" : "pending", email: u.email };
  sh.getRange(f.row, 8, 1, 1).setValues([[new Date()]]);
  return { ok: true, status: "allowed", pass: accessToken_(u.sub), days: ACCESS_DAYS };
}

/** Запрос доступа: сохраняется только после согласия человека. */
function accessRequest_(d) {
  const u = googleUser_(d.credential);
  if (!u) return { ok: false, error: "google" };
  if (d.consent !== true) return { ok: false, error: "consent" };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = accessSheet_(SpreadsheetApp.openById(SHEET_ID));
    const f = accessFind_(sh, u.sub);
    if (f) return { ok: true, status: f.status === "разрешён" ? "allowed" : f.status === "отказ" ? "denied" : "pending" };
    const waiting = sh.getDataRange().getValues().filter(function (r) { return r[5] === "ждёт"; }).length;
    if (waiting >= ACCESS_MAX_PENDING) return { ok: false, error: "full" };
    const who = ACCESS_WHO.indexOf(String(d.who)) >= 0 ? String(d.who) : "клиент";
    const phone = String(d.phone || "").replace(/[^\d+ ()-]/g, "").slice(0, 25);
    sh.appendRow([new Date(), cell_(u.email, 200), cell_(u.name, 120), phone ? "'" + phone : "", who, "ждёт", "", "", "g" + u.sub, u.photo, "да, " + Utilities.formatDate(new Date(), "Asia/Bishkek", "dd.MM.yyyy HH:mm")]);
    accessMail_(u, who, phone);
    return { ok: true, status: "pending" };
  } finally { lock.releaseLock(); }
}

function accessMail_(u, who, phone) {
  try {
    const c = cache_(), n = Number(c.get("accmail") || 0);
    if (n >= ACCESS_MAX_MAILS) return;
    c.put("accmail", String(n + 1), 6 * 3600);
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "Osh City: запрос доступа к сайту",
      "Имя: " + u.name + "\nПочта: " + u.email + "\nТелефон: " + (phone || "не указан") + "\nКто: " + who +
      "\n\nРазрешить или отказать: https://ajibekoshcity.com/admin.html (вкладка «Доступ»)");
  } catch (e) { /* письмо не главное: запрос уже в таблице */ }
}

/** Сайт спрашивает при каждом открытии, действует ли ещё пропуск. */
function accessCheck_(d) {
  const p = String(d.pass || "").split(".");
  const key = prop("ACCESS_KEY");
  if (p.length !== 3 || !key || sign_(p[0] + "." + p[1], key) !== p[2] || Number(p[1]) < Date.now()) return { ok: true, allowed: false };
  const f = accessFind_(accessSheet_(SpreadsheetApp.openById(SHEET_ID)), p[0]);
  return { ok: true, allowed: !!f && f.status === "разрешён" };
}

function accessList_(ss) {
  const iso = function (d) { return d instanceof Date ? Utilities.formatDate(d, "Asia/Bishkek", "yyyy-MM-dd'T'HH:mm") : ""; };
  return rowsOf_(ss, ACCESS_SHEET).filter(function (r) { return r[8]; }).map(function (r) {
    return { id: uncell_(r[8]), at: iso(r[0]), email: uncell_(r[1]), name: uncell_(r[2]), phone: uncell_(r[3]), who: String(r[4]), status: String(r[5]), last: iso(r[7]), photo: String(r[9] || "") };
  }).reverse();
}

function accessSet_(d) {
  const status = { allow: "разрешён", deny: "отказ" }[String(d.decision)];
  if (!status && d.decision !== "delete") return { ok: false, error: "bad_status" };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = accessSheet_(SpreadsheetApp.openById(SHEET_ID));
    const f = accessFind_(sh, String(d.id || "").replace(/^g/, ""));
    if (!f) return { ok: false, error: "not_found" };
    if (d.decision === "delete") sh.deleteRow(f.row);
    else sh.getRange(f.row, 6, 1, 2).setValues([[status, new Date()]]);
    return { ok: true, status: status || "" };
  } finally { lock.releaseLock(); }
}
