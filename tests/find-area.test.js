const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const FA = require("../site/js/find-area.js");

assert.equal(FA.areaTenths(54.24), 542);
assert.equal(FA.areaTenths(54.25), 543);
assert.equal(FA.areaLabel(542), "54,2 м²");
assert.equal(FA.areaLabel(730), "73 м²");
const choices = FA.areaChoices([54.24, 54.26, 40.01]);
assert.deepEqual(choices, [[400, 1], [542, 1], [543, 1]]);
assert.equal(FA.keepArea("542", choices), "542");
assert.equal(FA.keepArea("999", choices), "");
assert.equal(FA.keepArea("", choices), "");

const cfg = fs.readFileSync("site/js/config.js", "utf8");
const terms = {};
for (const m of cfg.matchAll(/"([\d/]+)":\s*\{[^}]*?terms:\s*"(\w+)"/g)) terms[m[1]] = m[2];
const byYear = {};
for (const file of fs.readdirSync("site/data/blocks")) {
  if (!file.endsWith(".json")) continue;
  const block = JSON.parse(fs.readFileSync(path.join("site/data/blocks", file), "utf8"));
  const year = terms[block.b] || "base";
  const list = byYear[year] || (byYear[year] = []);
  for (const a of block.apartments) list.push(a.a);
}
const y2027 = new Set(FA.areaChoices(byYear.d2027).map(([k]) => k));
const y2028 = new Set(FA.areaChoices(byYear.d2028).map(([k]) => k));
assert.ok(y2027.size > 0 && y2028.size > 0);
assert.ok([...y2028].some((k) => !y2027.has(k)), "2028 has an area that 2027 does not");
assert.ok([...y2027].some((k) => !y2028.has(k)), "2027 has an area that 2028 does not");
const only2028 = [...y2028].find((k) => !y2027.has(k));
assert.equal(FA.keepArea(String(only2028), FA.areaChoices(byYear.d2027)), "");
console.log("Area filter checks passed:", y2027.size, "areas in 2027,", y2028.size, "in 2028");
