// Площадь и блок для поиска Osh City. Оба списка зависят от уже выбранных фильтров и сужают друг друга.
(function (root) {
  "use strict";
  function areaTenths(area) {
    return Math.round(Number(area) * 10);
  }
  function areaLabel(tenths) {
    const text = (tenths / 10).toFixed(1).replace(".", ",");
    return (text.endsWith(",0") ? text.slice(0, -2) : text) + " м²";
  }
  function areaChoices(areas) {
    const counts = new Map();
    for (const area of areas) {
      const key = areaTenths(area);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0]);
  }
  function blockOrder(id) {
    const parts = String(id).split("/");
    return [parseInt(parts[0], 10) || 0, parts.length > 1 ? (parseInt(parts[1], 10) || 0) : -1];
  }
  function blockChoices(ids) {
    const counts = new Map();
    for (const id of ids) {
      const key = String(id);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => {
      const ka = blockOrder(a[0]), kb = blockOrder(b[0]);
      return ka[0] - kb[0] || ka[1] - kb[1] || String(a[0]).localeCompare(String(b[0]));
    });
  }
  function keepChoice(selected, choices) {
    if (selected === "" || selected == null) return "";
    return choices.some(([key]) => String(key) === String(selected)) ? String(selected) : "";
  }
  // Площади считаются среди квартир выбранного блока, блоки — среди квартир выбранной площади.
  // Если выбранное значение пропало из списка, оно сбрасывается на «все».
  function narrowFilters(flats, area, block) {
    const areaAlive = keepChoice(area, areaChoices(flats.map((x) => x.a)));
    const forBlocks = areaAlive ? flats.filter((x) => areaTenths(x.a) === +areaAlive) : flats;
    const blocks = blockChoices(forBlocks.map((x) => x.b));
    const nextBlock = keepChoice(block, blocks);
    const forAreas = nextBlock ? flats.filter((x) => String(x.b) === nextBlock) : flats;
    const areas = areaChoices(forAreas.map((x) => x.a));
    const nextArea = keepChoice(area, areas);
    return { area: nextArea, block: nextBlock, areas, blocks };
  }
  // Этажи для фильтра «с … по …»: [этаж, сколько квартир], по возрастанию.
  function floorChoices(floors) {
    const counts = new Map();
    for (const f of floors) {
      const key = Number(f);
      if (Number.isFinite(key)) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0]);
  }
  // Квартира подходит, если её этаж в диапазоне; пустая граница — без ограничения.
  function inFloorRange(floor, from, to) {
    const f = Number(floor);
    if (from !== "" && from != null && f < Number(from)) return false;
    if (to !== "" && to != null && f > Number(to)) return false;
    return true;
  }
  const api = { floorChoices, inFloorRange, areaTenths, areaLabel, areaChoices, blockChoices, keepChoice, keepArea: keepChoice, narrowFilters };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FindArea = api;
})(typeof window !== "undefined" ? window : globalThis);
