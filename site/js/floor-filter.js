// Подбор этажа в каталоге. Квартира без этажа (нет числа, 0 или дробь)
// видна только при «Все этажи» и не попадает в кнопки конкретного этажа.
(function (root) {
  'use strict';
  var CHIP_MAX = 12;

  function floorOf(a) {
    return Number.isInteger(a.f) && a.f > 0 ? a.f : null;
  }

  function normalize(from, to) {
    from = from ? String(+from) : '';
    to = to ? String(+to) : '';
    if (from === 'NaN') from = '';
    if (to === 'NaN') to = '';
    if (from && to && +from > +to) return { from: to, to: from };
    return { from: from, to: to };
  }

  function matches(a, from, to) {
    var span = normalize(from, to);
    if (!span.from && !span.to) return true;
    var f = floorOf(a);
    if (f == null) return false;
    if (span.from && f < +span.from) return false;
    if (span.to && f > +span.to) return false;
    return true;
  }

  function choices(apartments) {
    var counts = new Map();
    for (var i = 0; i < apartments.length; i++) {
      var f = floorOf(apartments[i]);
      if (f == null) continue;
      counts.set(f, (counts.get(f) || 0) + 1);
    }
    return [...counts.keys()].sort(function (a, b) { return a - b; }).map(function (floor) {
      return { floor: floor, count: counts.get(floor) };
    });
  }

  // Много этажей — поля «от» и «до». Уже выбранный промежуток тоже остаётся диапазоном,
  // даже если после других фильтров этажей стало мало: иначе выбор негде править.
  function useRange(list, from, to) {
    var span = normalize(from, to);
    if (list.length > CHIP_MAX) return true;
    if (span.from && span.to && span.from !== span.to) return true;
    if ((span.from && !span.to) || (!span.from && span.to)) return true;
    return false;
  }

  function parse(raw) {
    var empty = { from: '', to: '' };
    if (!raw) return empty;
    var m = /^(\d+)-(\d+)$/.exec(raw);
    if (m) return normalize(m[1], m[2]);
    m = /^(\d+)-$/.exec(raw);
    if (m && +m[1] > 0) return { from: String(+m[1]), to: '' };
    m = /^-(\d+)$/.exec(raw);
    if (m && +m[1] > 0) return { from: '', to: String(+m[1]) };
    m = /^(\d+)$/.exec(raw);
    if (m && +m[1] > 0) return { from: String(+m[1]), to: String(+m[1]) };
    return empty;
  }

  function format(from, to) {
    var span = normalize(from, to);
    if (!span.from && !span.to) return '';
    if (span.from && span.to) return span.from === span.to ? span.from : span.from + '-' + span.to;
    if (span.from) return span.from + '-';
    return '-' + span.to;
  }

  function caption(from, to) {
    var span = normalize(from, to);
    if (!span.from && !span.to) return '';
    if (span.from && span.to) return span.from === span.to ? 'Этаж ' + span.from : 'Этажи ' + span.from + '–' + span.to;
    if (span.from) return 'С ' + span.from + ' этажа';
    return 'До ' + span.to + ' этажа';
  }

  var api = {
    CHIP_MAX: CHIP_MAX, floorOf: floorOf, normalize: normalize, matches: matches,
    choices: choices, useRange: useRange, parse: parse, format: format, caption: caption
  };
  if (typeof module !== 'undefined') module.exports = api; else root.FloorFilter = api;
})(typeof window !== 'undefined' ? window : globalThis);
