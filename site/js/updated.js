// Время последней успешной выгрузки квартир. Пишет только workflow «Обновить квартиры».
(function () {
  "use strict";
  var el = document.getElementById("updatedLine");
  if (!el) return;
  fetch("data/updated.json", { cache: "no-store" })
    .then(function (res) { if (!res.ok) throw 0; return res.json(); })
    .then(function (data) {
      if (!data || !/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/.test(data.text || "")) throw 0;
      el.textContent = "Квартиры обновлены: " + data.text;
      el.hidden = false;
    })
    .catch(function () { el.hidden = true; });
})();
