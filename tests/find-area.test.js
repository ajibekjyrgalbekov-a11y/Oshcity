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

assert.deepEqual(FA.blockChoices(["156/1", "7", "156", "8", "7"]).map(([id, n]) => [id, n]), [
  ["7", 2], ["8", 1], ["156", 1], ["156/1", 1],
]);
assert.equal(FA.keepChoice("156/1", FA.blockChoices(["156", "8"])), "");
assert.equal(FA.keepChoice("8", FA.blockChoices(["156", "8"])), "8");

const flats = [
  { b: "122", a: 85.18 }, { b: "122", a: 56.55 }, { b: "120", a: 85.18 }, { b: "63", a: 40.1 },
];
let n = FA.narrowFilters(flats, "", "");
assert.deepEqual(n.blocks.map(([id]) => id), ["63", "120", "122"]);
assert.equal(n.areas.length, 3);
n = FA.narrowFilters(flats, String(FA.areaTenths(85.18)), "");
assert.deepEqual(n.blocks.map(([id, c]) => [id, c]), [["120", 1], ["122", 1]]);
assert.equal(n.areas.length, 3);
n = FA.narrowFilters(flats, String(FA.areaTenths(85.18)), "122");
assert.equal(n.block, "122");
assert.equal(n.area, String(FA.areaTenths(85.18)));
assert.deepEqual(n.areas.map(([k]) => k), [FA.areaTenths(56.55), FA.areaTenths(85.18)]);
n = FA.narrowFilters(flats.filter((x) => x.b !== "122"), String(FA.areaTenths(85.18)), "122");
assert.equal(n.block, "");
assert.equal(n.area, String(FA.areaTenths(85.18)));
assert.deepEqual(n.blocks.map(([id]) => id), ["120"]);
n = FA.narrowFilters([{ b: "63", a: 40.1 }], String(FA.areaTenths(85.18)), "122");
assert.equal(n.area, "");
assert.equal(n.block, "");

const byBlock = {};
for (const file of fs.readdirSync("site/data/blocks")) {
  if (!file.endsWith(".json")) continue;
  const block = JSON.parse(fs.readFileSync(path.join("site/data/blocks", file), "utf8"));
  const year = terms[block.b] || "base";
  const list = byBlock[year] || (byBlock[year] = []);
  for (const a of block.apartments) list.push({ b: block.b, a: a.a });
}
const y27 = FA.narrowFilters(byBlock.d2027, "", "");
const y28 = FA.narrowFilters(byBlock.d2028, "", "");
assert.ok(y27.blocks.length > 1 && y28.blocks.length > 1);
const only27 = y27.blocks.map(([id]) => id).find((id) => !y28.blocks.some(([b]) => b === id));
assert.ok(only27, "2027 has a block that 2028 does not");
const switched = FA.narrowFilters(byBlock.d2028, "", only27);
assert.equal(switched.block, "");
const sample = y27.blocks[0][0];
const inBlock = FA.narrowFilters(byBlock.d2027, "", sample);
assert.ok(inBlock.areas.length < y27.areas.length, "a single block has fewer areas than the whole year");
assert.equal(inBlock.block, sample);
console.log("Block filter checks passed:", y27.blocks.length, "blocks in 2027,", y28.blocks.length, "in 2028");

// Этаж «с … по …»
assert.deepEqual(FA.floorChoices([12, 3, 12, 20]), [[3, 1], [12, 2], [20, 1]]);
assert.equal(FA.inFloorRange(12, "", ""), true);
assert.equal(FA.inFloorRange(11, "12", ""), false);
assert.equal(FA.inFloorRange(12, "12", ""), true);
assert.equal(FA.inFloorRange(16, "12", "15"), false);
assert.equal(FA.inFloorRange(15, "", "15"), true);
console.log("Floor filter checks passed");
