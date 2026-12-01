const assert = require("node:assert/strict");
const fs = require("node:fs");
const data = JSON.parse(fs.readFileSync("site/data/updated.json", "utf8"));
assert.match(data.text, /^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
assert.equal(data.text, "01.12.2026, 10:50");
for (const page of ["site/index.html", "site/catalog.html", "site/resale.html"]) {
  const html = fs.readFileSync(page, "utf8");
  assert.match(html, /id="updatedLine"/);
  assert.match(html, /js\/updated\.js/);
}
const workflow = fs.readFileSync(".github/workflows/update-apartments.yml", "utf8");
assert.match(workflow, /site\/data\/updated\.json/);
assert.match(workflow, /Asia\/Bishkek/);
assert.doesNotMatch(workflow, /schedule:/);
assert.doesNotMatch(workflow, /google|sheet|spreadsheet/i);
console.log("Updated-line checks passed:", data.text);
