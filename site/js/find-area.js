// Площади для поиска Osh City: десятые м² и список, который зависит от уже выбранных фильтров.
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
  function keepArea(selected, choices) {
    if (selected === "" || selected == null) return "";
    return choices.some(([key]) => String(key) === String(selected)) ? String(selected) : "";
  }
  const api = { areaTenths, areaLabel, areaChoices, keepArea };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FindArea = api;
})(typeof window !== "undefined" ? window : globalThis);
