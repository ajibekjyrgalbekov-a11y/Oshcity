const assert = require('node:assert/strict');
const FF = require('../site/js/floor-filter.js');
const data = require('../site/data/projects.json');

function flats(project) {
  return data.apartments.filter((a) => a.project === project);
}

for (const id of Object.keys(data.projects)) {
  const list = flats(id);
  const options = FF.choices(list);
  assert.deepEqual(options.map((c) => c.floor), [...new Set(options.map((c) => c.floor))].sort((a, b) => a - b));
  const known = list.filter((a) => FF.floorOf(a) != null);
  assert.equal(options.reduce((s, c) => s + c.count, 0), known.length, id);
  for (const c of options) {
    assert.equal(list.filter((a) => FF.matches(a, c.floor, c.floor)).length, c.count);
    assert.ok(list.filter((a) => FF.matches(a, c.floor, c.floor)).every((a) => a.f === c.floor));
  }
  assert.equal(list.filter((a) => FF.matches(a, '', '')).length, list.length);
  if (options.length > FF.CHIP_MAX) assert.equal(FF.useRange(options, '', ''), true);
  if (options.length > 1 && options.length <= FF.CHIP_MAX) assert.equal(FF.useRange(options, '', ''), false);
}

const gold = flats('24');
const ordo = flats('42');
assert.ok(FF.choices(gold).length > FF.CHIP_MAX, 'Алтай Голд: много этажей, нужен диапазон');
assert.equal(FF.useRange(FF.choices(ordo), '', ''), false, 'Алтай Ордо: кнопки этажей');
const oneRoom = gold.filter((a) => a.r === 1);
assert.ok(FF.choices(oneRoom).length > 0 && FF.choices(oneRoom).length <= FF.CHIP_MAX);
assert.equal(FF.useRange(FF.choices(oneRoom), '', ''), false, 'после фильтра комнат этажей мало — кнопки');
assert.equal(FF.useRange(FF.choices(oneRoom), '19', '21'), true, 'выбранный промежуток остаётся диапазоном');

const ghost = { id: 'none', project: '24', f: null, r: 2 };
const zero = { id: 'zero', project: '24', f: 0, r: 2 };
const text = { id: 'text', project: '24', f: '12', r: 2 };
const half = { id: 'half', project: '24', f: 4.5, r: 2 };
const mixed = [ghost, zero, text, half];
assert.deepEqual(FF.choices(mixed), []);
assert.equal(mixed.filter((a) => FF.matches(a, '', '')).length, mixed.length);
assert.equal(mixed.filter((a) => FF.matches(a, '4', '12')).length, 0);
assert.equal(gold.concat(mixed).filter((a) => FF.matches(a, '', '')).length, gold.length + mixed.length);
assert.ok(gold.concat(mixed).filter((a) => FF.matches(a, '8', '8')).every((a) => a.f === 8));

assert.deepEqual(FF.parse(''), { from: '', to: '' });
assert.deepEqual(FF.parse('15'), { from: '15', to: '15' });
assert.deepEqual(FF.parse('14-10'), { from: '10', to: '14' });
assert.deepEqual(FF.parse('10-'), { from: '10', to: '' });
assert.deepEqual(FF.parse('-14'), { from: '', to: '14' });
assert.deepEqual(FF.parse('0'), { from: '', to: '' });
assert.deepEqual(FF.parse('abc'), { from: '', to: '' });
assert.equal(FF.format('14', '10'), '10-14');
assert.equal(FF.format('8', '8'), '8');
assert.equal(FF.format('10', ''), '10-');
assert.equal(FF.format('', '4'), '-4');
assert.equal(FF.format('', ''), '');
assert.equal(FF.caption('19', '22'), 'Этажи 19–22');
assert.equal(FF.caption('15', '15'), 'Этаж 15');
assert.equal(FF.caption('10', ''), 'С 10 этажа');
assert.equal(FF.caption('', '4'), 'До 4 этажа');

const roomsThenFloor = gold.filter((a) => a.r === 2).filter((a) => FF.matches(a, '19', '22'));
assert.ok(roomsThenFloor.length > 0);
assert.ok(roomsThenFloor.every((a) => a.r === 2 && a.f >= 19 && a.f <= 22));

console.log('Floor filter checks passed:', data.apartments.length, 'apartments');
