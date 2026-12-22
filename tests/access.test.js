// Доступ через Google: google/admin/Admin.gs на заглушках
const fs = require("fs"), assert = require("assert"), crypto = require("crypto");
const sheets = {}, props = {}, cache = {}, mails = [];
const mk = (n) => ({ getLastRow: () => sheets[n].length, getDataRange: () => ({ getValues: () => sheets[n].map((r) => r.slice()) }), appendRow: (r) => sheets[n].push(r), deleteRow: (i) => sheets[n].splice(i - 1, 1),
  getRange: (r, c) => ({ setValues: (v) => v[0].forEach((x, i) => { sheets[n][r - 1][c - 1 + i] = x; }), setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; } }), setFrozenRows() {} });
global.SpreadsheetApp = { openById: () => ({ getSheetByName: (n) => (sheets[n] ? mk(n) : null), insertSheet: (n) => { sheets[n] = []; return mk(n); } }) };
global.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };
global.CacheService = { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) };
global.LockService = { getScriptLock: () => ({ tryLock() {}, waitLock() {}, releaseLock() {} }) };
global.MailApp = { sendEmail: (...a) => mails.push(a) }; global.Session = { getEffectiveUser: () => ({ getEmail: () => "owner@example.com" }) };
global.Utilities = { getUuid: () => crypto.randomUUID(), formatDate: (d) => d.toISOString().slice(0, 16),
  computeHmacSha256Signature: (b, k) => Array.from(crypto.createHmac("sha256", k).update(b).digest()).map((x) => (x > 127 ? x - 256 : x)) };
global.ContentService = { MimeType: {}, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) };
const G = { aud: "cid", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 3600, email_verified: "true", sub: "123456789012345678901", email: "A@x.kg", name: "=Айбек", picture: "https://lh3.googleusercontent.com/a" };
let google = G, code = 200;
global.UrlFetchApp = { fetch: () => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(google) }) };
eval((fs.readFileSync("google/admin/Admin.gs", "utf8") + "\n" + fs.readFileSync("google/admin/Access.gs", "utf8")).replace(/GOOGLE_CLIENT_ID = "[^"]*"/, 'GOOGLE_CLIENT_ID = "cid"') + ";global.doPost=doPost;");
const post = (o) => doPost({ postData: { contents: JSON.stringify(o) } }), credential = "a.b.c";
for (const bad of [{ aud: "other" }, { iss: "evil.com" }, { exp: 1 }, { email_verified: "false" }]) { google = { ...G, ...bad }; assert.strictEqual(post({ action: "access", credential }).error, "google"); }
google = G; code = 400; assert.strictEqual(post({ action: "access", credential }).error, "google"); code = 200;
assert.strictEqual(post({ action: "access", credential }).status, "none");
assert.strictEqual(sheets["Доступ"].length, 1);                       // без согласия ничего не сохранено
assert.strictEqual(post({ action: "accessRequest", credential }).error, "consent");
const ask = { action: "accessRequest", credential, consent: true, who: "партнёр", phone: "+996 555" };
assert.strictEqual(post(ask).status, "pending"); assert.strictEqual(post(ask).status, "pending");
assert.strictEqual(sheets["Доступ"].length, 2); assert.strictEqual(mails.length, 1);
assert.strictEqual(sheets["Доступ"][1][2], "'=Айбек");
assert.ok(!post({ action: "access", credential }).pass);
assert.strictEqual(post({ action: "accessSet", id: "g" + G.sub, decision: "allow" }).error, "auth");   // решает только администратор
const token = "a".repeat(64); cache["tok:" + token] = "1";
assert.strictEqual(post({ action: "data", token }).access[0].status, "ждёт");
assert.ok(post({ action: "accessSet", token, id: "g" + G.sub, decision: "allow" }).ok);
const { pass } = post({ action: "access", credential }); assert.ok(pass);
assert.strictEqual(post({ action: "accessCheck", pass }).allowed, true);
assert.strictEqual(post({ action: "accessCheck", pass: pass.replace(/.$/, (c) => (c === "0" ? "1" : "0")) }).allowed, false);
post({ action: "accessSet", token, id: "g" + G.sub, decision: "deny" });
assert.strictEqual(post({ action: "accessCheck", pass }).allowed, false);
assert.strictEqual(post({ action: "access", credential }).status, "denied");
assert.ok(post({ action: "accessSet", token, id: "g" + G.sub, decision: "delete" }).ok); assert.strictEqual(sheets["Доступ"].length, 1);
console.log("access tests passed");
