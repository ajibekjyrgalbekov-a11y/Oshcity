(function () {
  "use strict";
  const CFG = window.CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const NB = " ";
  const fmt = (n) => Math.round(n).toLocaleString("ru-RU").replace(/\s/g, NB);
  // Простой просмотр (второй пароль или вход через Google): примерные цифры, размытые чертежи, без фильтров и солнца
  const LITE = window.OC_LITE !== false;
  const fmtArea = (a) => (LITE ? "≈" + Math.round(a / 5) * 5 : String(a).replace(".", ","));
  const roomsLabel = (r) => `${r}-комн.`;
  const PAGE = 24;
  const MAX_CMP = 3;

  const state = {
    blocksFree: new Map(), loaded: new Map(), byId: new Map(), plans: new Map(), floors: new Map(), byBlock: {}, byBlockUnit: {}, byBlockPos: {},
    block: null, filter: { rooms: 0, budget: Infinity, floor: "", sort: "month" },
    shown: PAGE, list: [], cmp: loadCmp(), fav: loadList("oc_fav"), recent: loadList("oc_recent"), updated: ""
  };

  // ---------- данные ----------
  const aptId = (a) => `${a.b.replace("/", "_")}-${a.p}-${a.f}-${a.n}`;
  const blockName = (b) => `Блок ${b}`;
  const usd = (n) => "$" + fmt(n);
  // цена квартиры — в долларах и сомах; платёж в месяц — только в сомах
  const toUsd = (som) => Math.round(som / CFG.usdRate);
  const usdOf = (q) => q.totalUsd || toUsd(q.total);
  const mKey = (a) => Calc.monthlyKey(a.q);                  // «сначала дешевле»: квартиры за наличные — после рассрочки
  // короткая цена для списков и сообщений
  const priceLite = (a) => (a.q.ask ? "Цена по запросу" : "≈" + usd(Math.round(usdOf(a.q) / 5000) * 5000));
  const priceShort = (a) => (LITE ? priceLite(a) : a.q.ask ? "цена по запросу" : a.q.cash ? `${usd(usdOf(a.q))} наличными` : `${fmt(a.q.monthly)} сом/мес`);
  const handoverOf = (b) => { const t = CFG.blocks[b] && CFG.blocks[b].terms; return t && CFG.terms[t] ? CFG.terms[t].handover : CFG.blocks[b] ? CFG.baseHandover || "" : ""; };
  // новые лоты: планировка по блоку и площади (вырезана из PDF, см. tools/new_layouts.py)
  function newLayout(a) {
    const area = Number(a.a).toFixed(2);
    const unit = state.byBlockUnit[a.b]?.[`${a.n}/${area}/${a.r}`];
    const e = unit && (!unit.maxFloor || a.f <= unit.maxFloor) ? unit : state.byBlock[a.b]?.[area];
    const plan = e && state.plans.get(e.plan);
    // tol — допуск в м², записанный в самой записи (чертежи из PDF по номеру квартиры, tools/pdf_units)
    const tolerance = e === unit && e?.typical ? (e.tol != null ? Math.round(e.tol * 100) : [1, 2, 3].includes(a.r) ? 200 : 0) : 0;
    if (plan && !e.approx && (plan.rooms === a.r || e.anyRooms) && Math.abs(Math.round(plan.area * 100) - Math.round(a.a * 100)) <= tolerance) return e;
    return posLayout(a);
  }
  // Чертёж по номеру квартиры на этаже: №1 слева от лестницы, дальше по часовой стрелке («Планировки Ош Сити.pdf»).
  // t — типовой этаж, p — верхний (площадь вместе с террасой). Берём, только если площадь отличается не больше чем на 4 %.
  function posLayout(a) {
    const pos = state.byBlockPos[a.b];
    if (!pos) return null;
    const best = ["t", "p"].map((k) => state.plans.get((pos[k] || [])[a.n - 1])).filter(Boolean)
      .map((p) => ({ p, d: Math.abs(p.area - a.a) / a.a })).filter((x) => x.d <= .04).sort((x, y) => x.d - y.d)[0];
    return best ? { plan: best.p.id, typical: true, pos: true } : null;
  }
  function layoutFor(a) {
    const blk = CFG.blocks[a.b];
    if (blk && !CFG.layouts[blk.type]) { const e = newLayout(a); return e ? state.plans.get(e.plan) : null; }
    if (!blk) return null;
    const map = CFG.layouts[blk.type];
    const key = blk.type === "k" ? a.a.toFixed(2) : a.n;
    const plan = state.plans.get(map[key]);
    return plan && Math.abs(plan.area - a.a) <= plan.area * .02 && plan.rooms === a.r ? plan : null;
  }
  // общий план лота с контуром этой квартиры (лист из «Планировки Ош Сити.pdf»); blk — на листе другой этаж, обведён весь блок
  function lotSheet(a) {
    const l = a.layout, s = l && l.lot && state.lots[l.lot];
    return s && l.lot.slice(0, -1) === `lot${(CFG.blocks[a.b] || {}).lot}` ? { ...s, poly: l.poly, blk: !!l.blk, top: l.lot.endsWith("p") } : null;
  }
  // ---------- солнце (data/sun.json): стороны окон и утро/день/вечер по этажам, с тенями соседних домов ----------
  const SIDES = ["северо-восток", "юго-восток", "юго-запад", "северо-запад"];
  function sunOf(a) {
    const r = state.sun && a.layout && (state.sun.plans[a.b] || {})[a.layout.id];
    const c = r ? parseInt(r[1][a.f - 2], 16) : NaN;
    return isNaN(c) ? null : { sides: [...r[0]].map(Number), am: !!(c & 1), day: !!(c & 2), pm: !!(c & 4), all: !!(c & 8) };
  }
  const sunWords = (s) => [s.am && "утром", s.day && "днём", s.pm && "вечером"].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " и $1");
  const sunMatch = (a, v) => { if (!v) return true; const s = sunOf(a); return !!s && !!s[v]; };
  const sunLine = (a) => { const s = sunOf(a); return s ? `<div class="card-sun${s.all ? " all" : ""}">${s.am || s.day || s.pm ? `☀️ Солнце ${sunWords(s)}` : "Мягкий свет без прямого солнца"}</div>` : ""; };
  // компас повёрнут так же, как чертёж и генплан; золотые дуги — стороны, куда выходят окна
  function compass(sides) {
    const at = (deg, r) => [60 + r * Math.sin(deg * Math.PI / 180), 60 - r * Math.cos(deg * Math.PI / 180)].map((v) => v.toFixed(1)).join(" ");
    const n = state.sun ? state.sun.north : -48.3;
    return `<svg class="compass" viewBox="0 0 120 120" role="img" aria-label="Компас${sides.length ? ": окна на " + sides.map((s) => SIDES[s]).join(", ") : ""}">
      <circle cx="60" cy="60" r="36" class="c-ring"/>${sides.map((s) => `<path class="c-win" d="M${at(s * 90 - 38, 36)}A36 36 0 0 1 ${at(s * 90 + 38, 36)}"/>`).join("")}
      <path class="c-n" d="M${at(n, 28)}L${at(n + 90, 6)}L${at(n - 90, 6)}Z"/><path class="c-s" d="M${at(n + 180, 28)}L${at(n + 90, 6)}L${at(n - 90, 6)}Z"/>
      ${["С", "В", "Ю", "З"].map((t, i) => { const [x, y] = at(n + i * 90, 50).split(" "); return `<text x="${x}" y="${y}" class="c-${i}">${t}</text>`; }).join("")}</svg>`;
  }
  function sunBox(a) {
    const s = sunOf(a);
    if (!s) return "";
    const has = s.am || s.day || s.pm;
    return `<div class="sun-box">${compass(s.sides)}<div><b>${has ? `☀️ Солнце ${sunWords(s)}` : "Мягкий свет без прямого солнца"}</b>
      <p>Окна на ${s.sides.map((x) => SIDES[x]).join(", ")}.</p>
      <p>${s.all ? "Солнце есть и зимой." : "Зимой прямого солнца мало."} По расчёту, примерно.</p></div></div>`;
  }
  // простой просмотр: размытая картинка есть только у половины планировок (tools/soft_plans.py)
  const softPlan = (l) => (l && [...l.id].reduce((t, ch) => t + ch.charCodeAt(0), 0) % 2 === 0 ? `img/plans/soft/${l.id}.webp` : "");
  const softHtml = (a) => (softPlan(a.layout) ? `<img class="soft" loading="lazy" decoding="async" src="${softPlan(a.layout)}" alt="Примерная планировка">` : `<span class="card-meta">Планировка по запросу</span>`);

  function floorPlanFor(a) {
    const blk = CFG.blocks[a.b];
    if (blk && !CFG.layouts[blk.type]) { const e = newLayout(a); return e && e.floor ? state.floors.get(e.floor) || null : null; }
    return blk && CFG.floorPlans[blk.type] ? state.floors.get(CFG.floorPlans[blk.type]) : null;
  }

  // Клиенту не показываем общее количество: квартиры грузятся по одному блоку, когда его выбрали на генплане
  async function load() {
    const [iRes, pRes] = await Promise.all([fetch("data/index.json", { cache: "no-cache" }), fetch("data/plans.json", { cache: "no-cache" })]);
    const index = await iRes.json();
    const plans = await pRes.json();
    plans.plans.forEach((p) => state.plans.set(p.id, p));
    plans.floors.forEach((p) => state.floors.set(p.id, p));
    state.byBlock = plans.byBlock || {};
    state.byBlockUnit = plans.byBlockUnit || {};
    state.byBlockPos = plans.byBlockPos || {};
    state.lots = plans.lots || {};
    state.updated = index.updated;
    if (!LITE) state.fresh = await fetch("data/new.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => { state.freshLog = (d && d.log) || []; return (d && d.flats) || {}; }).catch(() => ({}));
    if (!LITE) state.sun = await fetch("data/sun.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    // блок → сколько свободных (старый формат — просто список блоков)
    if (Array.isArray(index.blocks)) index.blocks.forEach((b) => state.blocksFree.set(b, 0));
    else Object.entries(index.blocks).forEach(([b, n]) => state.blocksFree.set(b, n));
  }

  const blockOf = (id) => String(id).split("-")[0].replace("_", "/");
  async function loadBlock(b) {
    if (state.loaded.has(b)) return state.loaded.get(b);
    let list = [];
    if (state.blocksFree.has(b) && CFG.blocks[b]) {
      try {
        const res = await fetch(`data/blocks/${b.replace("/", "_")}.json`, { cache: "no-cache" });
        if (res.ok) list = (await res.json()).apartments;
      } catch (e) { /* нет сети — покажем пусто */ }
    }
    list = list.map((x) => {
      const a = Object.assign({ b, s: "free" }, x);
      a.id = aptId(a); a.q = Calc.quote(a, CFG); a.layout = layoutFor(a);
      state.byId.set(a.id, a);
      return a;
    });
    // «лучшая цена» — самая доступная квартира каждой планировки внутри блока
    const best = new Map();
    list.forEach((a) => { const k = a.layout ? a.layout.id : a.a; const c = best.get(k); if (!c || mKey(a) < mKey(c)) best.set(k, a); });
    best.forEach((a, k) => minByLayout.set(b + "|" + k, a.id));
    state.loaded.set(b, list);
    return list;
  }
  const loadBlocksFor = (ids) => Promise.all([...new Set(ids.map(blockOf))].map(loadBlock));

  // ---------- аналитика (Google Таблица) ----------
  // обезличенный профиль: устройство, источник, страна по часовому поясу (js/visitor.js)
  let VIS = {};
  try { VIS = window.Visitor ? Visitor.profile() : {}; } catch (e) { VIS = {}; }
  function track(action, extra) {
    if (!CFG.sheetUrl) return;
    let ref = "";
    try { ref = document.referrer ? new URL(document.referrer).hostname : ""; } catch (e) { /* нет */ }
    const payload = JSON.stringify(Object.assign({
      type: "event", action, ts: new Date().toISOString(),
      device: VIS.device || (matchMedia("(max-width: 900px)").matches ? "телефон" : "компьютер"), ref,
      os: VIS.os, browser: VIS.browser, src: VIS.src, src1: VIS.src1, campaign: VIS.campaign, region: VIS.region, vid: VIS.vid
    }, extra || {}));
    try {
      if (!navigator.sendBeacon(CFG.sheetUrl, new Blob([payload], { type: "text/plain" }))) throw 0;
    } catch (e) {
      fetch(CFG.sheetUrl, { method: "POST", mode: "no-cors", body: payload }).catch(() => {});
    }
  }

  // ---------- WhatsApp ----------
  const siteBase = () => CFG.siteUrl || location.origin + location.pathname;
  const flatLink = (a) => (LITE ? `${siteBase()}#/kv/${a.id}` : `${siteBase()}kv/${a.id}.html`);   // страница с превью для WhatsApp, сразу открывает квартиру
  function waText(a) {
    if (!a) return "Здравствуйте! Интересуют квартиры в Osh City. Подскажите, пожалуйста, по наличию и рассрочке.";
    return `Здравствуйте! Интересует квартира в Osh City:\n` +
      `${roomsLabel(a.r)} ${fmtArea(a.a)} м², ${blockName(a.b)}, ${a.f} этаж, кв. №${a.n}\n` +
      (LITE || a.q.ask ? "Подскажите, пожалуйста, цену и условия оплаты.\n" : a.q.cash
        ? `Цена ${usd(usdOf(a.q))} (${fmt(a.q.total)} сом), оплата наличными${a.q.handover ? ", сдача " + a.q.handover : ""}.\n`
        : `Цена ${a.q.totalUsd ? "" : "≈"}${usd(usdOf(a.q))} (${fmt(a.q.total)} сом), взнос ${fmt(a.q.down)} сом, ${fmt(a.q.monthly)} сом/мес × ${a.q.months} мес.${a.q.handover ? " Сдача " + a.q.handover + "." : ""}\n`) +
      flatLink(a);
  }
  const waHref = (text) => `https://wa.me/${CFG.whatsapp}?text=${encodeURIComponent(text)}`;
  function bindWa(el, a) {
    el.href = waHref(waText(a));
    el.addEventListener("click", () => track("whatsapp", a ? { flat: a.id, area: a.a, monthly: a.q.monthly } : {}));
  }

  // ---------- главный экран ----------
  function animateCount(el) {
    const to = parseFloat(el.dataset.to || "0");
    const dec = parseInt(el.dataset.dec || "0", 10);
    const show = (v) => (el.textContent = dec ? v.toFixed(dec).replace(".", ",") : fmt(v));
    if (!window.gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) return show(to);
    const o = { v: 0 };
    gsap.to(o, { v: to, duration: 1.6, ease: "power3.out", onUpdate: () => show(o.v) });
  }

  // ---------- генплан ----------
  // Генплан целиком; при выборе блока — плавный «наезд» камеры на этот блок, потом квартиры.
  const GP = { w: 3308, h: 1806, src: "img/photos/genplan.webp" };
  const commercialBlocks = {'120': '31', '121': '31', '122': '31', '104': '30', '105': '30', '106': '30', '107': '30', '88': '29', '89': '29', '90': '29', '63': '28', '64': '28', '65': '28', '66': '28', '67': '28', '131': '22', '132': '22', '133': '22', '134': '22', '117': '21', '118': '21', '119': '21', '100': '20', '101': '20', '102': '20', '103': '20', '85': '19', '86': '19', '87': '19', '58': '18', '59': '18', '60': '18', '61': '18', '62': '18', '128': '22', '129': '22', '130': '22', '53': '18', '54': '18', '55': '18', '56': '18', '57': '18', '43': '13', '44': '13', '45': '13', '46': '13', '49': '13', '50': '13', '51': '13', '52': '13', '21': '4', '20': '4', '19': '4', '18': '4', '31': '4', '30': '4', '14': '3', '15': '3', '16': '3', '17': '3', '4': '3', '5': '3', '28': '4', '29': '4', '6': '3', '7': '3'};
  const commercialTerms = [
    { year: 2027, months: 36, cashRate: 1600, rates: [1800, 2000], blocks: [63,64,65,66,67,88,89,90,104,105,106,107,120,121,122] },
    { year: 2028, months: 48, cashRate: 1500, rates: [1700, 1900], blocks: [6,7,28,29,58,59,60,61,62,85,86,87,100,101,102,103,117,118,119,131,132,133,134] },
    { year: 2028, months: 48, cashRate: 1600, rates: [1800, 2000], blocks: [53,54,55,56,57,128,129,130,43,44,45,46,49,50,51,52,21,20,19,18,31,30,14,15,16,17,4,5] }
  ];
  const commercialUsd = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

  const commercialRoomPlans = new Map([
    ["178747", { block: "102", number: "38", area: 103.58 }],
    ["178748", { block: "102", number: "39", area: 109.08 }],
    ["178749", { block: "102", number: "40", area: 73.74 }],
    ["178750", { block: "102", number: "41", area: 110.29 }],
    ["178751", { block: "102", number: "42", area: 129 }]
  ]);

  function commercialPayments(area, terms) {
    return [50, 15].map((percent, i) => {
      const rate = terms.rates[i];
      const total = Math.round(area * rate * 100);
      const deposit = Math.round(total * percent / 100);
      return { percent, rate, total: total / 100, deposit: deposit / 100,
        monthly: Math.floor((total - deposit) / terms.months) / 100 };
    });
  }

  function commercialPlanPath(room) {
    const plan = commercialRoomPlans.get(room.id);
    if (!plan || plan.block !== room.block || plan.number !== room.number || plan.area !== room.area) return "";
    return `img/commercial/${plan.file || `room-${room.id}.png`}`;
  }

  function commercialCardHtml(room, terms, mode = "50", quote = commercialPayments(room.area, terms)[mode === "15" ? 1 : 0]) {
    const plan = commercialPlanPath(room);
    const cash = commercialUsd.format(room.area * terms.cashRate);
    const monthly = commercialUsd.format(quote.monthly);
    return `<article class="card" data-commercial-room="${room.id}" data-commercial-mode="${mode}" tabindex="0" role="button"
      aria-label="Помещение №${room.number}, ${fmtArea(room.area)} м². Открыть расчёт">
      <div class="card-plan">
        ${plan ? `<img src="${plan}" alt="Фрагмент чертежа помещения №${room.number}" loading="lazy" decoding="async">` : `<span class="card-meta">Планировка по запросу</span>`}
        <span class="card-tag">№ ${room.number} НП</span>
      </div>
      <div class="card-body">
        <div class="card-title">${fmtArea(room.area)} м² · помещение №${room.number}</div>
        <div class="card-meta">Блок ${room.block} · лот ${commercialBlocks[room.block]} · сдача IV кв. ${terms.year}</div>
        ${mode === "cash" ? `<div class="card-month"><b>${cash}</b><span>наличными</span></div>
          <div class="card-total">${commercialUsd.format(terms.cashRate)} за м²</div>`
        : `<div class="card-month"><b>${monthly}</b><span>в месяц</span></div>
          <div class="card-total">Взнос ${quote.percent}% · ${terms.months} мес.</div>
          <div class="card-total">Наличными ${cash}</div>`}
        <span class="commercial-card-open">Планировка и расчёт →</span>
      </div>
    </article>`;
  }

  function renderCommercialRoomCards(block, rooms) {
    const section = $("#commercialRoomCards");
    const terms = commercialTerms.find((group) => group.blocks.includes(Number(block)));
    section.hidden = !terms || !rooms.length;
    $(".cards", section).innerHTML = !terms ? "" : rooms.map(room => commercialCardHtml(room, terms)).join("");
  }

  function openCommercialRoom(room, initialMode = "50") {
    const terms = commercialTerms.find((group) => group.blocks.includes(Number(room.block)));
    if (!terms) return;
    const plan = commercialPlanPath(room);
    const area = fmtArea(room.area);
    const lot = commercialBlocks[room.block];
    const installments = commercialPayments(room.area, terms);
    openSheet(`<div class="flat commercial-flat">
      <div>
        <div class="flat-head">
          <p class="eyebrow">Блок ${room.block} · лот ${lot}</p>
          <h3 id="sheetTitle">Помещение №${room.number} · ${area} м²</h3>
          <p>Сдача IV квартал ${terms.year} года</p>
        </div>
        ${plan ? `<button class="flat-plan commercial-flat-plan" type="button" id="commercialOpenPlan">
          <img src="${plan}" alt="Фрагмент общего чертежа помещения №${room.number}">
          <span class="zoom-ico">Увеличить</span>
        </button><p class="card-meta">Фрагмент общего чертежа лота</p>`
        : `<div class="flat-plan"><p class="card-meta">Планировка по запросу</p></div>`}
      </div>
      <div class="commercial-flat-details">
        <div class="specs">
          <div><span>Площадь</span><b>${area} м²</b></div>
          <div><span>Блок</span><b>${room.block}</b></div>
          <div><span>Помещение</span><b>№${room.number}</b></div>
        </div>
        <div class="pay">
          <div class="pay-modes" aria-label="Варианты оплаты">
            <button type="button" data-commercial-pay="cash" aria-pressed="false">Наличными</button>
            <button type="button" data-commercial-pay="50" aria-pressed="true">Взнос 50%</button>
            <button type="button" data-commercial-pay="15" aria-pressed="false">Взнос 15%</button>
          </div>
          <div id="commercialSheetPay" aria-live="polite"></div>
        </div>
        <details class="sched" id="commercialSchedule"><summary>График платежей</summary><div id="commercialScheduleBody"></div></details>
        <div class="actions"><a class="btn btn-wa" id="commercialRoomWa" target="_blank" rel="noopener">
          <svg class="ico"><use href="#i-wa"/></svg>Написать в WhatsApp</a></div>
      </div>
    </div>`, () => {
      const body = $("#sheetBody");
      const modes = $$("[data-commercial-pay]", body);
      const money = value => commercialUsd.format(value);
      function showPayment(mode) {
        modes.forEach(button => {
          const selected = button.dataset.commercialPay === mode;
          button.classList.toggle("on", selected);
          button.setAttribute("aria-pressed", selected);
        });
        const quote = installments.find(option => String(option.percent) === mode);
        const rate = quote ? quote.rate : terms.cashRate;
        const totalCents = Math.round((quote ? quote.total : room.area * rate) * 100);
        const depositCents = quote ? Math.round(quote.deposit * 100) : 0;
        const remainder = totalCents - depositCents;
        const monthCents = Math.floor(remainder / terms.months);
        const lastMonthCents = remainder - monthCents * (terms.months - 1);
        $("#commercialSheetPay", body).innerHTML = `
          <div class="pay-row"><span>Цена за м²</span><b>${money(rate)}</b></div>
          <div class="pay-row"><span>Полная стоимость</span><b>${money(totalCents / 100)}</b></div>
          ${quote ? `<div class="pay-row"><span>Первый взнос (${quote.percent}%)</span><b>${money(depositCents / 100)}</b></div>
            <div class="pay-row"><span>Остаток</span><b>${money(remainder / 100)}</b></div>
            <div class="pay-month"><span>В месяц · ${terms.months} мес.</span><b>${money(monthCents / 100)}</b></div>`
          : `<div class="pay-month"><span>100% оплата наличными</span><b>${money(totalCents / 100)}</b></div>`}`;
        $("#commercialSchedule", body).hidden = !quote;
        $("#commercialScheduleBody", body).innerHTML = quote ? `<table><thead><tr><th scope="col">Платёж</th><th scope="col">Сумма</th></tr></thead><tbody>
          <tr><th scope="row">Первый взнос</th><td>${money(depositCents / 100)}</td></tr>
          ${Array.from({length: terms.months}, (_, i) => `<tr><th scope="row">${i + 1} месяц</th>
            <td>${money((i === terms.months - 1 ? lastMonthCents : monthCents) / 100)}</td></tr>`).join("")}</tbody></table>
          <p class="note">График ориентировочный. Даты уточняются при оформлении.</p>` : "";
        const option = quote ? `рассрочка на ${terms.months} месяцев, взнос ${quote.percent}%` : "100% оплата наличными";
        $("#commercialRoomWa", body).href = waHref(`Здравствуйте! Интересует помещение №${room.number}, ${area} м², блок ${room.block}, лот ${lot}, Ош Сити. Вариант оплаты: ${option}.`);
      }
      modes.forEach(button => button.addEventListener("click", () => showPayment(button.dataset.commercialPay)));
      if (plan) $("#commercialOpenPlan", body).addEventListener("click", () => openZoom(plan));
      showPayment(initialMode);
    });
  }

  function renderCommercialQuote() {
    const block = $("#commercialBlock").value;
    const area = $("#commercialArea").valueAsNumber;
    const terms = commercialTerms.find((group) => group.blocks.includes(Number(block)));
    if (!terms) return;
    $("#commercialTitle").textContent = `Лот ${commercialBlocks[block]} · блок ${block}`;
    $("#commercialHandover").textContent = `Срок сдачи — IV квартал ${terms.year} года`;
    const lot = commercialBlocks[block];
    const reference = $("#commercialPlanReference");
    const available = ["18", "19", "20", "22", "28", "29", "30", "31"].includes(lot);
    reference.hidden = !available;
    if (available) {
      const map = $("#commercialLotMap");
      const plan = $("#commercialLotPlan");
      map.src = `img/commercial/map-${lot}.webp`;
      map.alt = `Лот ${lot} на генеральном плане`;
      const marker = $("#commercialLotMarker");
      const position = CFG.blocks[block]?.pos;
      marker.hidden = !position;
      if (position) {
        const positions = Object.values(CFG.blocks).filter((entry) => entry.lot === lot).map((entry) => entry.pos);
        const xs = positions.map(([x]) => x * GP.w / 100);
        const ys = positions.map(([, y]) => y * GP.h / 100);
        const left = Math.round(Math.min(...xs) - 45), right = Math.round(Math.max(...xs) + 45);
        const top = Math.round(Math.min(...ys) - 42), bottom = Math.round(Math.max(...ys) + 43);
        marker.style.left = `${(position[0] * GP.w / 100 - left) / (right - left) * 100}%`;
        marker.style.top = `${(position[1] * GP.h / 100 - top) / (bottom - top) * 100}%`;
        marker.textContent = block;
      }
      plan.src = `img/commercial/plan-${lot}.webp`;
      plan.alt = `Общий чертёж лота ${lot}`;
      $("#commercialLotPdf").href = `img/commercial/lot-${lot}.pdf`;
    }
    const validArea = area > 0 && $("#commercialArea").validity.valid;
    const money = (value) => commercialUsd.format(value);
    const cash = `<article><h4>100% оплата наличными</h4><p>${money(terms.cashRate)}/м²</p>
      ${validArea ? `<dl><dt>Полная стоимость</dt><dd>${money(area * terms.cashRate)}</dd></dl>` : ""}</article>`;
    $("#commercialPlans").innerHTML = cash + commercialPayments(area, terms).map(({percent, rate, total, deposit, monthly}) => {
      return `<article><h4>Взнос ${percent}%</h4><p>${money(rate)}/м² · ${terms.months} мес.</p>
        ${validArea ? `<dl><dt>Полная стоимость</dt><dd>${money(total)}</dd>
        <dt>Первый взнос</dt><dd>${money(deposit)}</dd>
        <dt>В месяц</dt><dd>${money(monthly)}</dd></dl>` : ""}</article>`;
    }).join("");
  }

  let commercialInventory = null;

  function renderCommercialRooms() {
    if (!commercialInventory) return;
    const block = $("#commercialBlock").value;
    const rooms = commercialInventory.rooms.filter((room) => room.block === block);
    const select = $("#commercialRoom");
    const empty = commercialInventory.checkedBlocks?.includes(block) ? "Нет свободных помещений" : "Наличие по блоку не подтверждено";
    select.replaceChildren(new Option(rooms.length ? "Выберите помещение" : empty, ""));
    rooms.forEach((room) => select.add(new Option(`№ ${room.number} · ${room.area.toLocaleString("ru-RU")} м²`, room.id)));
    select.disabled = !rooms.length;
    $("#commercialRoomField").hidden = false;
    $("#commercialUpdated").textContent = `Наличие по базе на ${commercialInventory.updated}`;
    renderCommercialRoomCards(block, rooms);
  }

  function selectCommercialBlock() {
    $("#commercialArea").value = "";
    renderCommercialRooms();
    renderCommercialQuote();
  }

  function bindCommercialFind() {
    const find = $("#commercialFind");
    const results = $("#commercialFindCards");
    const status = $("#commercialFindCount");
    const budget = $("#commercialFindBudget");
    const hand = $("#commercialFindHand");
    const area = $("#commercialFindArea");
    const block = $("#commercialFindBlock");
    const sort = $("#commercialFindSort");
    const moreButton = $("#commercialFindMore");
    const emptyBudget = $("#commercialFindBudgetOut");
    const choices = window.FindArea;
    let mode = "50", shown = 0, matches = [], entries = [];
    const formatter = commercialUsd;

    function displayMore() {
      const next = matches.slice(shown, shown + PAGE);
      results.insertAdjacentHTML("beforeend", next.map(({room, terms, quote}) =>
        commercialCardHtml(room, terms, mode, quote)).join(""));
      shown += next.length;
      moreButton.hidden = shown >= matches.length;
    }

    function apply() {
      if (!commercialInventory) return;
      const cap = Number(budget.value) === Number(budget.max) ? Infinity : Number(budget.value);
      emptyBudget.textContent = Number.isFinite(cap) ? formatter.format(cap) : "любой суммы";
      const pool = entries.filter(e => (!hand.value || String(e.terms.year) === hand.value) && e.price <= cap);
      const narrow = choices.narrowFilters(pool.map(e => ({b: e.room.block, a: e.room.area})), area.value, block.value);
      area.innerHTML = '<option value="">Все площади</option>' + narrow.areas.map(([value, count]) =>
        `<option value="${value}">${choices.areaLabel(value)} · ${count}</option>`).join("");
      block.innerHTML = '<option value="">Все блоки</option>' + narrow.blocks.map(([id, count]) =>
        `<option value="${id}">Блок ${id} · лот ${commercialBlocks[id]} · ${count}</option>`).join("");
      area.value = narrow.area;
      block.value = narrow.block;
      matches = pool.filter(e => (!narrow.area || choices.areaTenths(e.room.area) === Number(narrow.area))
        && (!narrow.block || e.room.block === narrow.block));
      const order = sort.value;
      matches.sort((a, b) => {
        const difference = order === "areaDesc" ? b.room.area - a.room.area : order === "areaAsc" ? a.room.area - b.room.area : 0;
        return difference || a.price - b.price || Number(a.room.block) - Number(b.room.block)
          || Number(a.room.number) - Number(b.room.number);
      });
      const count = matches.length;
      status.textContent = count
        ? `Найдено ${count} ${plural(count, "помещение", "помещения", "помещений")}`
        : "Свободных помещений по этим условиям нет. Увеличьте бюджет или измените фильтры.";
      results.replaceChildren();
      shown = 0;
      displayMore();
    }

    function refresh(resetBudget = false) {
      if (!commercialInventory) {
        status.textContent = "Не удалось загрузить список. Уточните наличие у менеджера.";
        return;
      }
      entries = commercialInventory.rooms.flatMap(room => {
        const terms = commercialTerms.find(group => group.blocks.includes(Number(room.block)));
        if (!terms) return [];
        const quote = commercialPayments(room.area, terms)[mode === "15" ? 1 : 0];
        return [{ room, terms, quote, price: mode === "cash" ? room.area * terms.cashRate : quote.monthly }];
      });
      if (resetBudget) {
        const step = mode === "cash" ? 5000 : 100;
        const prices = entries.map(e => e.price);
        budget.step = step;
        budget.min = prices.length ? Math.max(0, Math.floor(Math.min(...prices) / step) * step - step) : 0;
        budget.max = prices.length ? (Math.ceil(Math.max(...prices) / step) + 1) * step : step;
        budget.value = budget.max;
        $("#commercialFindBudgetLabel").firstChild.textContent = mode === "cash" ? "Полная цена до: " : "В месяц до: ";
      }
      apply();
    }

    $("#commercialFindPay").addEventListener("click", (event) => {
      const option = event.target.closest("[data-commercial-find-pay]");
      if (!option) return;
      mode = option.dataset.commercialFindPay;
      $$("[data-commercial-find-pay]", find).forEach(button => {
        button.classList.toggle("on", button === option);
        button.setAttribute("aria-pressed", button === option);
      });
      refresh(true);
    });
    budget.addEventListener("input", apply);
    [hand, area, block, sort].forEach(control => control.addEventListener("change", apply));
    moreButton.addEventListener("click", displayMore);
    $("#commercialFindReset").addEventListener("click", () => {
      hand.value = ""; area.value = ""; block.value = ""; sort.value = "price";
      $("#commercialFindPay [data-commercial-find-pay='50']").click();
    });
    return refresh;
  }

  function initCommercial() {
    const refreshFind = bindCommercialFind();
    const select = $("#commercialBlock");
    Object.entries(commercialBlocks).sort((a, b) => Number(a[1]) - Number(b[1]) || Number(a[0]) - Number(b[0]))
      .forEach(([block, lot]) => select.add(new Option(`Лот ${lot} · блок ${block}`, block)));
    select.value = "63";
    select.addEventListener("change", selectCommercialBlock);
    const section = $("#commercial");
    function chooseRoom(event) {
      const card = event.target.closest("[data-commercial-room]");
      if (!card) return;
      if (event.type === "keydown") {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
      }
      const room = commercialInventory?.rooms.find(item => item.id === card.dataset.commercialRoom);
      if (room) openCommercialRoom(room, card.dataset.commercialMode);
    }
    section.addEventListener("click", chooseRoom);
    section.addEventListener("keydown", chooseRoom);
    $("#commercialRoom").addEventListener("change", (event) => {
      const room = commercialInventory?.rooms.find((item) => item.id === event.target.value);
      $("#commercialArea").value = room?.area ?? "";
      renderCommercialQuote();
    });
    fetch("data/commercial.json", { cache: "no-cache" }).then((response) => {
      if (!response.ok) throw new Error("Commercial inventory unavailable");
      return response.json();
    }).then((inventory) => {
      if (!Array.isArray(inventory.rooms) || !inventory.updated) throw new Error("Invalid commercial inventory");
      commercialInventory = inventory;
      renderCommercialRooms();
      refreshFind(true);
    }).catch(() => refreshFind());
    fetch("data/commercial-plans.json", { cache: "no-cache" }).then((response) => {
      if (!response.ok) throw new Error("Commercial plan directory unavailable");
      return response.json();
    }).then((plans) => {
      for (const [id, plan] of Object.entries(plans)) commercialRoomPlans.set(id, plan);
      const block = $("#commercialBlock").value;
      if (commercialInventory) {
        renderCommercialRoomCards(block, commercialInventory.rooms.filter((room) => room.block === block));
        refreshFind();
      }
    }).catch(() => {});
    $("#commercialArea").addEventListener("input", () => {
      $("#commercialRoom").value = "";
      renderCommercialQuote();
    });
    renderCommercialQuote();
    renderGenplan($("#commercialGenplan"), true);
  }

  function renderGenplan(wrap = $("#genplanScroll"), commercialMap = false) {
    const vw = GP.w;
    const [cx0, cy0, cx1, cy1] = [0, 0, 100, 100];
    const entries = Object.entries(CFG.blocks).filter(([b, blk]) =>
      commercialMap ? commercialBlocks[b] === blk.lot : !/^(185|190)$/.test(b) || state.blocksFree.get(b));
    const count = (b) => commercialMap ? 1 : state.blocksFree.get(b) || 0;
    const pins = entries.map(([b, blk]) => {
      const n = count(b);
      const x = ((blk.pos[0] - cx0) / (cx1 - cx0)) * 100, y = ((blk.pos[1] - cy0) / (cy1 - cy0)) * 100;
      const txt = commercialMap ? "Коммерческие помещения" : n ? (LITE ? "есть квартиры" : `свободно ${n} ${plural(n, "квартира", "квартиры", "квартир")}`) : "продано";
      return `<button class="hot ${n ? "has" : "none"}" data-block="${b}" data-x="${x}" data-y="${y}" style="left:${x}%;top:${y}%"
        aria-label="${blockName(b)}: ${txt}">${b}<span class="hot-tip">${txt}</span></button>`;
    }).join("");
    // значок лота: показывается вместо номеров блоков, пока они слишком тесно стоят и налезают друг на друга
    const byLot = {};
    entries.forEach(([b, blk]) => {
      (byLot[blk.lot] = byLot[blk.lot] || []).push(blk.pos);
    });
    const lotPins = Object.entries(byLot).map(([lot, ps]) => {
      const free = entries.filter(([, k]) => k.lot === lot).reduce((t, [b]) => t + count(b), 0);
      const mx = ps.reduce((t, p) => t + p[0], 0) / ps.length, my = ps.reduce((t, p) => t + p[1], 0) / ps.length;
      const x = ((mx - cx0) / (cx1 - cx0)) * 100, y = ((my - cy0) / (cy1 - cy0)) * 100;
      return `<button class="hot lotpin ${free ? "has" : "none"}" data-lot="${lot}" data-x="${x}" data-y="${y}" style="left:${x}%;top:${y}%" hidden
        aria-label="Лот ${lot}: приблизить блоки">Лот ${lot}</button>`;
    }).join("");
    const lots = {};
    entries.forEach(([b, blk]) => {
      const n = count(b);
      if (n) (lots[blk.lot] = lots[blk.lot] || []).push([b, n]);
    });
    const chips = Object.entries(lots).sort((x, y) => +x[0] - +y[0]).map(([lot, list]) =>
      `<div class="gp-lot"><span>Лот ${lot}</span>${list.map(([b, n]) => `<button class="gp-chip" data-go="${b}">${b}${LITE ? "" : `<small>${commercialMap ? "коммерция" : n + " кв."}</small>`}</button>`).join("")}</div>`).join("");
    wrap.innerHTML = `<div class="gp-controls">
      ${wrap.id === "genplanScroll" ? `<button type="button" data-mode="flats" aria-pressed="${!commercialMap}">Квартиры</button>
      <button type="button" data-mode="commercial" aria-pressed="${commercialMap}">Коммерческие помещения</button>` : ""}
      ${state.sun && !commercialMap ? `<button type="button" id="gpSun" aria-pressed="false">☀️ Солнце</button>` : ""}
      <button type="button" data-zoom="in" aria-label="Приблизить">+</button>
      <button type="button" data-zoom="out" aria-label="Отдалить">−</button>
      <button type="button" data-zoom="reset">Весь план</button>
      <button type="button" data-zoom="expand" aria-pressed="${wrap.classList.contains("gp-expanded")}">${wrap.classList.contains("gp-expanded") ? "Свернуть" : "Развернуть"}</button>
      </div><div class="genplan" tabindex="0" aria-label="Интерактивный генплан" style="aspect-ratio:${vw}/${GP.h}"><div class="gp-stage">
      <img src="${GP.src}" alt="Генеральный план Osh City" loading="lazy" width="${GP.w}" height="${GP.h}">${state.sun && !commercialMap ? sunWalls() : ""}${pins}${lotPins}</div>
      <div class="gp-flash" aria-hidden="true"></div></div>
      ${state.sun && !commercialMap ? `<div class="gp-sun" hidden>${compass([])}<ul><li><i class="w3"></i>Много солнца</li><li><i class="w2"></i>Хорошо</li><li><i class="w1"></i>Немного</li><li><i class="w0"></i>Почти нет</li></ul>
        <p>Верх плана: солнце утром. Правая сторона: утром и днём. Нижняя: днём и вечером. Левая: вечером, зимой почти нет.</p></div>` : ""}
      <div class="gp-lots">${chips}</div>`;
    const sunBtn = $("#gpSun", wrap);
    if (sunBtn) sunBtn.addEventListener("click", () => {
      const on = wrap.classList.toggle("sun-on");
      sunBtn.setAttribute("aria-pressed", on); $(".gp-sun", wrap).hidden = !on;
      track("genplan_sun", { budget: on ? 1 : 0 });
    });
    const map = $(".genplan", wrap);
    map.dataset.commercial = String(commercialMap);
    $(".gp-lots", wrap).addEventListener("click", (e) => {
      const c = e.target.closest("[data-go]");
      if (!c) return;
      map.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => flyToBlock($(`.hot[data-block="${c.dataset.go}"]`, map)), 450);
    });
    wrap.gpResize?.disconnect();
    wrap.gpResize = new ResizeObserver(() => clampZ());
    // своё приближение генплана двумя пальцами (а не всей страницы), перетаскивание одним пальцем
    const stage = $(".gp-stage", map), z = { x: 0, y: 0, s: 1 }, pts = new Map();
    let pinch = null, drag = null, moved = false;
    map.style.touchAction = "pan-y";
    const clampZ = () => {
      const W = map.clientWidth, H = map.clientHeight, L = stage.offsetLeft, SW = stage.offsetWidth;
      z.s = Math.max(1, Math.min(5, z.s));
      z.x = Math.min(-L, Math.max(W - L - SW * z.s, z.x)); z.y = Math.min(0, Math.max(H - H * z.s, z.y));
      stage.style.transform = `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
      map.style.touchAction = wrap.classList.contains("gp-expanded") || z.s > 1.01 ? "none" : "pan-y";
      map.classList.toggle("zoomed", z.s > 1.01);
      declutter(map, z.s);
    };
    map.gpZoom = z; map.gpClamp = clampZ;
    wrap.gpResize.observe(map);
    const zoomAt = (factor, x = map.clientWidth / 2, y = map.clientHeight / 2) => {
      window.gsap?.killTweensOf(z);
      const scale = Math.max(1, Math.min(5, z.s * factor));
      z.x = x - (x - z.x) * scale / z.s;
      z.y = y - (y - z.y) * scale / z.s;
      z.s = scale;
      clampZ();
    };
    const reset = () => {
      window.gsap?.killTweensOf(z);
      Object.assign(z, { x: 0, y: 0, s: 1 });
      clampZ();
    };
    $(".gp-controls", wrap).addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (!button || flying) return;
      if (button.dataset.mode) {
        renderGenplan(wrap, button.dataset.mode === "commercial");
        $(`[data-mode="${button.dataset.mode}"]`, wrap).focus();
      }
      if (button.dataset.zoom === "in") zoomAt(1.5);
      if (button.dataset.zoom === "out") zoomAt(1 / 1.5);
      if (button.dataset.zoom === "reset") reset();
      if (button.dataset.zoom === "expand") {
        const expanded = wrap.classList.toggle("gp-expanded");
        button.textContent = expanded ? "Свернуть" : "Развернуть";
        button.setAttribute("aria-pressed", expanded);
        reset();
      }
    });
    map.addEventListener("wheel", (e) => {
      if (flying || (!e.ctrlKey && z.s <= 1 && !wrap.classList.contains("gp-expanded"))) return;
      e.preventDefault();
      zoomAt(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) / 250), ...rel(e));
    }, { passive: false });
    wrap.onkeydown = (e) => {
      if (e.key === "Escape" && wrap.classList.contains("gp-expanded")) {
        $("[data-zoom=expand]", wrap).click();
        $("[data-zoom=expand]", wrap).focus();
      }
    };
    map.addEventListener("keydown", (e) => {
      if (flying || e.target !== map) return;
      const step = { ArrowLeft: [48,0], ArrowRight: [-48,0], ArrowUp: [0,48], ArrowDown: [0,-48] }[e.key];
      if (step) {
        z.x += step[0]; z.y += step[1]; clampZ();
      } else if (e.key === "+") zoomAt(1.5);
      else if (e.key === "-") zoomAt(1 / 1.5);
      else if (e.key === "0") reset();
      else return;
      e.preventDefault();
    });
    requestAnimationFrame(clampZ);
    // нажали на значок лота — плавно приближаем этот лот, пока номера блоков не перестанут налезать
    map.zoomLot = (pin) => {
      if (!pin.gpNeed) declutter(map, z.s);
      const W = map.clientWidth, H = map.clientHeight, L = stage.offsetLeft, SW = stage.offsetWidth;
      const S = Math.min(5, Math.max(1.5, (pin.gpNeed || 2) * 1.1));
      const px = (+pin.dataset.x / 100) * SW, py = (+pin.dataset.y / 100) * H;
      const to = { s: S, x: W / 2 - L - px * S, y: H / 2 - py * S };
      track("genplan_lot", { lot: pin.dataset.lot });
      if (!window.gsap) { Object.assign(z, to); clampZ(); return; }
      gsap.to(z, { ...to, duration: .9, ease: "power3.inOut", onUpdate: clampZ });
    };
    const rel = (e) => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    map.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || flying || pts.size >= 2) return;
      window.gsap?.killTweensOf(z);
      if (!pts.size) moved = false;
      pts.set(e.pointerId, rel(e));
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ...z };
      } else drag = { p: rel(e), x: z.x, y: z.y };
    });
    map.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || flying) return;
      pts.set(e.pointerId, rel(e));
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()], L = stage.offsetLeft;
        const s2 = Math.max(1, Math.min(5, pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
        const sx = (pinch.m[0] - L - pinch.x) / pinch.s, sy = (pinch.m[1] - pinch.y) / pinch.s;
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        z.s = s2; z.x = m[0] - L - sx * s2; z.y = m[1] - sy * s2; moved = true; clampZ();
      } else if (drag && z.s > 1.01) {
        const p = rel(e), dx = p[0] - drag.p[0], dy = p[1] - drag.p[1];
        if (!moved && Math.hypot(dx, dy) <= 6) return;
        moved = true;
        if (!map.hasPointerCapture(e.pointerId)) map.setPointerCapture(e.pointerId);
        z.x = drag.x + dx; z.y = drag.y + dy; clampZ();
      }
    });
    const end = (e) => {
      pts.delete(e.pointerId);
      pinch = null;
      drag = pts.size === 1 ? { p: [...pts.values()][0], x: z.x, y: z.y } : null;
    };
    map.addEventListener("pointerup", end); map.addEventListener("pointercancel", end);
    map.addEventListener("dblclick", () => { z.s = 1; z.x = z.y = 0; clampZ(); });
    // на телефоне номера мелкие — выбираем ближайший к пальцу блок
    map.addEventListener("click", (e) => {
      if (moved) return;
      const lp = e.target.closest(".lotpin");
      if (lp) { map.zoomLot(lp); return; }
      let el = e.target.closest(".hot.has");
      if (!el) {
        const r = map.getBoundingClientRect();
        let best = 1e9;
        $$(".hot.has:not([hidden])", map).forEach((h) => {
          const hr = h.getBoundingClientRect();
          const d = Math.hypot(hr.left + hr.width / 2 - e.clientX, hr.top + hr.height / 2 - e.clientY);
          if (d < best) { best = d; el = h; }
        });
        if (best > Math.max(28, r.width * 0.04)) el = null;
      }
      if (el) flyToBlock(el);
    });
  }

  // Номера блоков: размер на экране постоянный (не растёт вместе с планом), а если номера одного лота
  // налезают друг на друга — вместо них один значок «Лот N». Приблизили — значок снова раскрывается в номера.
  const sunWalls = () => `<svg class="gp-walls" viewBox="0 0 ${GP.w} ${GP.h}" aria-hidden="true">${state.sun.walls.map(([l, x1, y1, x2, y2]) => `<line class="w${l}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`).join("")}</svg>`;
  function declutter(map, s) {
    const stage = $(".gp-stage", map);
    if (!stage) return;
    stage.style.setProperty("--inv", (1 / s).toFixed(4));
    const SW = stage.offsetWidth, H = map.clientHeight;
    if (!SW || !H || map.classList.contains("flying")) return;
    const pins = {};
    $$(".hot[data-block]", map).forEach((h) => {
      const lot = (CFG.blocks[h.dataset.block] || {}).lot;
      (pins[lot] = pins[lot] || []).push(h);
    });
    $$(".lotpin", map).forEach((lp) => {
      const list = pins[lp.dataset.lot] || [];
      let need = 1;                                    // во сколько раз нужно приблизить, чтобы номера не налезали
      list.forEach((h) => { h.hidden = false; });
      const box = list.map((h) => [(+h.dataset.x / 100) * SW, (+h.dataset.y / 100) * H, h.offsetWidth + 2, h.offsetHeight + 2]);
      for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) {
        const [x1, y1, w1, h1] = box[i], [x2, y2, w2, h2] = box[j];
        const kx = ((w1 + w2) / 2) / Math.max(Math.abs(x1 - x2), .01), ky = ((h1 + h2) / 2) / Math.max(Math.abs(y1 - y2), .01);
        need = Math.max(need, Math.min(kx, ky));
      }
      lp.gpNeed = need;
      // без приближения — всегда значки лотов (сначала лот, потом блок внутри); приблизили — номера блоков
      const packed = s < 1.05 || need > s * 1.2;
      lp.hidden = !packed;
      list.forEach((h) => { h.hidden = packed && !h.classList.contains("sel"); });
    });
  }

  let flying = false;
  function flyToBlock(el) {
    if (flying || !el) return;
    const b = el.dataset.block, map = el.closest(".genplan"), stage = $(".gp-stage", map);
    const btn = $("[data-zoom=expand]", map.parentElement);
    if (btn?.getAttribute("aria-pressed") === "true") btn.click();
    if (map.dataset.commercial === "true") {
      $$(".hot[data-block]", map).forEach((pin) => pin.classList.toggle("sel", pin === el));
      $("#commercialBlock").value = b;
      selectCommercialBlock();
      $("#commercialQuote").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    track("genplan_block", { block: b });
    if (!window.gsap || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { selectBlock(b); return; }
    gsap.killTweensOf(map.gpZoom);
    gsap.set(stage, { ...map.gpZoom });
    flying = true;
    // если клиент увеличил всю страницу пальцами — возвращаем обычный масштаб, иначе планировки тоже будут увеличены
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp && window.visualViewport && window.visualViewport.scale > 1.01) {
      const orig = vp.content;
      vp.content = orig + ", maximum-scale=1";
      setTimeout(() => { vp.content = orig; }, 700);
    }
    $$(".hot", map).forEach((h) => h.classList.toggle("sel", h === el));
    map.classList.add("flying");
    el.hidden = false; $$(".lotpin", map).forEach((lp) => { lp.hidden = true; });
    const W = map.clientWidth, H = map.clientHeight, S = W < 700 ? 4 : 2.6;
    const L = stage.offsetLeft, SW = stage.offsetWidth;               // stage может быть шире окна (телефон)
    const px = (+el.dataset.x / 100) * SW, py = (+el.dataset.y / 100) * H;
    const x = Math.min(-L, Math.max(W - L - SW * S, W / 2 - L - px * S)), y = Math.min(0, Math.max(H - H * S, H / 2 - py * S));
    gsap.timeline({ onComplete: () => {
      selectBlock(b);
      setTimeout(() => {
        gsap.set(stage, { clearProps: "transform" }); map.classList.remove("flying"); flying = false;
        if (map.gpZoom) { Object.assign(map.gpZoom, { x: 0, y: 0, s: 1 }); map.gpClamp(); }
      }, 1200);
    } })
      .to(stage, { x, y, scale: S, duration: 1.5, ease: "power3.inOut", onUpdate: () => stage.style.setProperty("--inv", (1 / gsap.getProperty(stage, "scale")).toFixed(4)) })
      .fromTo($(".gp-flash", map), { opacity: 0 }, { opacity: 1, duration: .35, ease: "power1.in" }, "-=.35");
  }

  // ---------- выбранный блок и список ----------
  async function selectBlock(b) {
    state.block = b;
    $$("#genplanScroll .hot").forEach((h) => h.classList.toggle("sel", h.dataset.block === b));
    const n = state.blocksFree.get(b) || 0;
    $("#blockTitle").textContent = `${blockName(b)} · лот ${CFG.blocks[b].lot}`;
    const hv = handoverOf(b);
    // подсказка под этажами: для новых лотов — их условия вместо цен по этажам
    const tid = CFG.blocks[b].terms, tt = tid && CFG.terms[tid];
    $("#floorNote").textContent = LITE ? "" : tt && tt.ask ? "цену и условия оплаты уточняйте у менеджера" : !tt ? "до 13 этажа — 92 400 сом/м², с 14 этажа — 88 000 сом/м²"
      : tt.plans ? `наличными — $${tt.cashUsd}/м²; рассрочка ${tt.months} мес.: взнос от ${fmt(tt.plans[0].down)} сом — $${tt.plans[0].usd}/м². 1–${tt.cashOnly.maxRooms}-комн.: с ${tt.cashOnly.maxFloor + 1} этажа — в рассрочку, до ${tt.cashOnly.maxFloor} этажа — только наличными${tt.roomUsd ? Object.entries(tt.roomUsd).map(([r, p]) => `. ${r}-комн. в рассрочку — $${p}/м² при любом взносе`).join("") : ""}`
      : `только наличными — $${tt.cashUsd}/м² (${fmt(tt.cashUsd * CFG.usdRate)} сом)`;
    $("#blockFree").textContent = (n && LITE ? "Есть свободные квартиры" : n ? `Свободно ${n} ${plural(n, "квартира", "квартиры", "квартир")}` : "") + (hv ? ` · сдача ${hv}` : "");
    $("#flatsPick").hidden = true; $("#flatsBlock").hidden = false;
    $("#cards").innerHTML = `<div class="empty">Загружаем квартиры…</div>`;
    $("#flats").scrollIntoView({ behavior: "smooth" });
    const list = await loadBlock(b);
    state.filter.floor = "";
    renderFloors(list);
    setStep(2);
    applyFilters();
  }

  // Шаг 2: этажи, где в этом блоке есть квартиры
  function renderFloors(list) {
    const floors = [...new Set(list.map((a) => a.f))].sort((x, y) => x - y);
    $("#floorChips").innerHTML = `<button class="fl on" data-floor="">Все</button>` +
      floors.map((f) => `<button class="fl${f >= 14 && !(CFG.blocks[state.block] || {}).terms ? " cheap" : ""}" data-floor="${f}">${f}</button>`).join("");
  }
  function setStep(n) {
    $$("#flatSteps li").forEach((li, i) => { li.classList.toggle("done", i + 1 < n); li.classList.toggle("on", i + 1 === n); });
  }

  function applyFilters() {
    const f = state.filter;
    let list = (state.loaded.get(state.block) || []).filter((a) =>
      (!f.rooms || a.r === f.rooms) &&
      (f.budget === Infinity || (!a.q.cash && a.q.monthly <= f.budget)) &&
      (!f.floor || a.f === +f.floor) && sunMatch(a, f.sun));
    const sorts = {
      month: (x, y) => mKey(x) - mKey(y) || y.f - x.f,
      area: (x, y) => y.a - x.a || mKey(x) - mKey(y),
      floorDesc: (x, y) => y.f - x.f || mKey(x) - mKey(y),
      floorAsc: (x, y) => x.f - y.f || mKey(x) - mKey(y)
    };
    list.sort(sorts[f.sort]);
    state.list = list;
    state.shown = PAGE;
    renderCards(true);
    const dirty = f.rooms || f.budget !== Infinity || f.floor || f.sun;
    $("#resetFilters").hidden = !dirty;
  }

  function setFilter(patch) {
    Object.assign(state.filter, patch);
    applyFilters();
  }

  const minByLayout = new Map();
  const cardLite = (a) => `<article class="card" data-id="${a.id}" tabindex="0" aria-label="${roomsLabel(a.r)} ${fmtArea(a.a)} м²">
      <div class="card-plan">${softHtml(a)}<span class="card-tag">${roomsLabel(a.r)}</span></div>
      <div class="card-body"><div class="card-title">${fmtArea(a.a)} м² · ${a.f} этаж</div>
        <div class="card-meta">${blockName(a.b)} · лот ${CFG.blocks[a.b].lot} · кв. №${a.n}</div>
        <div class="card-month"><b>${priceLite(a)}</b></div></div></article>`;
  function cardHtml(a) {
    if (LITE) return cardLite(a);
    const key = a.layout ? a.layout.id : a.a;
    const cheapest = !a.q.ask && minByLayout.get(a.b + "|" + key) === a.id;
    const on = state.cmp.includes(a.id);
    return `<article class="card" data-id="${a.id}" tabindex="0" aria-label="${roomsLabel(a.r)} ${fmtArea(a.a)} м², ${priceShort(a)}">
      <div class="card-plan">
        ${a.layout ? `<img loading="lazy" decoding="async" src="${a.layout.realThumb || a.layout.thumb || a.layout.img}" alt="Планировка ${fmtArea(a.a)} м²" width="${a.layout.rw || a.layout.w}" height="${a.layout.rh || a.layout.h}">` : `<span class="card-meta">Планировка по запросу</span>`}
        <span class="card-tag">${roomsLabel(a.r)}</span>
        ${cheapest ? `<span class="card-tag cheap">лучшая цена</span>` : ""}
        ${freshOf(a) ? `<span class="card-tag fresh">🆕 ${dayShort(freshOf(a)[0])}${freshOf(a)[1] ? " · снова" : ""}</span>` : ""}
        <button class="fav-btn ${state.fav.includes(a.id) ? "on" : ""}" data-fav="${a.id}" aria-label="${state.fav.includes(a.id) ? "Убрать из избранного" : "В избранное"}" aria-pressed="${state.fav.includes(a.id)}">
          <svg class="ico"><use href="#i-heart"/></svg></button>
        <button class="cmp-btn ${on ? "on" : ""}" data-cmp="${a.id}" aria-label="${on ? "Убрать из сравнения" : "Добавить к сравнению"}" aria-pressed="${on}">
          <svg class="ico"><use href="#${on ? "i-check" : "i-plus"}"/></svg></button>
      </div>
      <div class="card-body">
        <div class="card-title">${fmtArea(a.a)} м² · ${a.f} этаж</div>
        <div class="card-meta">${blockName(a.b)} · лот ${CFG.blocks[a.b].lot} · кв. №${a.n}${a.q.handover ? ` · сдача ${a.q.handover}` : ""}</div>
        ${sunLine(a)}
        ${a.q.ask ? `<div class="card-month"><b>Цена по запросу</b></div>` : a.q.cash
          ? `<div class="card-month"><b>${usd(usdOf(a.q))}</b><span>наличными</span></div>
        <div class="card-total">${fmt(a.q.total)} сом · ${usd(a.q.usd || toUsd(a.q.ppm))} за м²</div>`
          : `<div class="card-month"><b>${fmt(a.q.monthly)}</b><span>сом / мес</span></div>
        <div class="card-total">Цена ${a.q.totalUsd ? "" : "≈"}${usd(usdOf(a.q))} · ${fmt(a.q.total)} сом · взнос ${fmt(a.q.down)} сом</div>`}
      </div>
    </article>`;
  }

  function renderCards(reset) {
    const box = $("#cards");
    const list = state.list;
    if (!list.length) {
      box.innerHTML = `<div class="empty">В этом блоке под такие условия квартир нет. Измените бюджет или этаж, либо выберите другой блок на генплане.</div>`;
      $("#moreBtn").hidden = true; return;
    }
    const from = reset ? 0 : box.children.length;
    const slice = list.slice(from, state.shown);
    const html = slice.map(cardHtml).join("");
    if (reset) box.innerHTML = html; else box.insertAdjacentHTML("beforeend", html);
    $("#moreBtn").hidden = state.shown >= list.length;
    if (window.gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.fromTo([...box.children].slice(from), { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: .5, stagger: .04, ease: "power2.out" });
    }
  }


  function bindFilters() {
    $("#sunChips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sun]"); if (!b) return;
      $$("#sunChips .chip").forEach((x) => x.classList.toggle("on", x === b));
      setFilter({ sun: b.dataset.sun });
      track("filter_sun", { budget: b.dataset.sun });
    });
    $$("[data-rooms]").forEach((b) => b.addEventListener("click", () => {
      $$("[data-rooms]").forEach((x) => x.classList.toggle("on", x === b));
      setFilter({ rooms: +b.dataset.rooms });
      track("filter_rooms", { rooms: +b.dataset.rooms });
    }));
    const budget = $("#fBudget");
    const max = +budget.max;
    budget.value = max;
    let budgetTimer;
    budget.addEventListener("input", () => {
      const v = +budget.value;
      $("#budgetOut").textContent = v >= max ? "любой суммы" : fmt(v) + " сом";
      setFilter({ budget: v >= max ? Infinity : v });
      clearTimeout(budgetTimer);
      budgetTimer = setTimeout(() => track("filter_budget", { budget: v }), 1500);
    });
    $("#floorChips").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-floor]");
      if (!btn) return;
      $$("#floorChips .fl").forEach((x) => x.classList.toggle("on", x === btn));
      setFilter({ floor: btn.dataset.floor });
      setStep(btn.dataset.floor ? 3 : 2);
      if (btn.dataset.floor) { track("filter_floor", { block: state.block, budget: btn.dataset.floor }); $("#step3").scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
    $("#fSort").addEventListener("change", (e) => setFilter({ sort: e.target.value }));
    $("#resetFilters").addEventListener("click", () => {
      $$("[data-rooms]").forEach((x) => x.classList.toggle("on", x.dataset.rooms === "0"));
      budget.value = max; $("#budgetOut").textContent = "любой суммы";
      $$("#floorChips .fl").forEach((x) => x.classList.toggle("on", x.dataset.floor === ""));
      $$("#sunChips .chip").forEach((x) => x.classList.toggle("on", x.dataset.sun === ""));
      setStep(2);
      setFilter({ rooms: 0, budget: Infinity, floor: "", sun: "" });
    });
    $("#changeBlock").addEventListener("click", () => $("#genplan").scrollIntoView({ behavior: "smooth" }));
    $("#moreBtn").addEventListener("click", () => { state.shown += PAGE; renderCards(false); });
    $("#cards").addEventListener("click", (e) => {
      const cmp = e.target.closest("[data-cmp]");
      if (cmp) { e.stopPropagation(); toggleCmp(cmp.dataset.cmp); return; }
      const fav = e.target.closest("[data-fav]");
      if (fav) { e.stopPropagation(); toggleFav(fav.dataset.fav); return; }
      const card = e.target.closest(".card");
      if (card) location.hash = `#/kv/${card.dataset.id}`;
    });
    $("#cards").addEventListener("keydown", (e) => {
      const card = e.target.closest(".card");
      if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); location.hash = `#/kv/${card.dataset.id}`; }
    });
  }

  // ---------- избранное и недавно просмотренные ----------
  function loadList(key) {
    try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) { return []; }
  }
  function saveList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* приватный режим */ }
  }
  function saveFav() {
    saveList("oc_fav", state.fav);
    const b = $("#favBadge");
    b.textContent = state.fav.length; b.hidden = !state.fav.length;
  }
  function toggleFav(id) {
    const i = state.fav.indexOf(id);
    if (i >= 0) state.fav.splice(i, 1);
    else {
      state.fav.unshift(id);
      if (state.fav.length > 12) state.fav.pop();
      track("fav_add", { flat: id });
      toast("Добавлено в избранное ❤ — отправьте подборку менеджеру");
    }
    saveFav();
    $$(`[data-fav="${id}"]`).forEach((btn) => {
      const on = state.fav.includes(id);
      btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", on);
      if (btn.classList.contains("btn")) btn.innerHTML = `<svg class="ico"><use href="#i-heart"/></svg>${on ? "В избранном" : "В избранное"}`;
    });
    if (location.hash.startsWith("#/fav")) $("#sheetBody").innerHTML = renderFav();
  }
  function renderFav() {
    const list = state.fav.map((id) => state.byId.get(id)).filter(Boolean);
    if (!list.length) {
      return `<div class="flat-head"><h3 id="sheetTitle">Избранное</h3><p>Нажимайте ♡ на карточках квартир — понравившиеся соберутся здесь, и вы отправите подборку менеджеру одним сообщением.</p></div>
        <p><a class="btn btn-gold" href="#genplan" data-close-go>Выбрать квартиры</a></p>`;
    }
    const text = "Здравствуйте, Ажибек! Мне понравились эти квартиры в Osh City:\n" +
      list.map((a, i) => `${i + 1}) ${roomsLabel(a.r)} ${fmtArea(a.a)} м², блок ${a.b}, ${a.f} этаж, кв. №${a.n} — ${priceShort(a)}\n${flatLink(a)}`).join("\n") +
      "\nПодскажите, пожалуйста, по ним.";
    return `<div class="flat-head"><h3 id="sheetTitle">Избранное · ${list.length}</h3><p>Отправьте подборку — Ажибек сразу увидит, что вам понравилось, и подготовит расчёт.</p></div>
      <div class="actions" style="margin:14px 0"><a class="btn btn-wa" target="_blank" rel="noopener" href="${waHref(text)}" data-track="fav_send">
        <svg class="ico"><use href="#i-wa"/></svg>Отправить подборку Ажибеку</a></div>
      <div class="cards">${list.map(cardHtml).join("")}</div>`;
  }
  function pushRecent(id) {
    state.recent = [id, ...state.recent.filter((x) => x !== id)].slice(0, 8);
    saveList("oc_recent", state.recent);
  }
  async function renderRecent() {
    const box = $("#recentBox");
    if (LITE || !state.recent.length) { box.hidden = true; return; }
    await loadBlocksFor(state.recent);
    const list = state.recent.map((id) => state.byId.get(id)).filter(Boolean);
    if (!list.length) { box.hidden = true; return; }
    $("#recentList").innerHTML = list.map((a) => `<button class="mini" data-open="${a.id}">
      ${a.layout ? `<img src="${a.layout.realThumb || a.layout.thumb || a.layout.img}" alt="" loading="lazy">` : ""}
      <b>${fmtArea(a.a)} м² · ${a.f} эт.</b><span>${priceShort(a)}</span></button>`).join("");
    box.hidden = false;
  }

  // ---------- сравнение ----------
  function loadCmp() {
    try { return JSON.parse(localStorage.getItem("oc_cmp") || "[]"); } catch (e) { return []; }
  }
  function saveCmp() {
    try { localStorage.setItem("oc_cmp", JSON.stringify(state.cmp)); } catch (e) { /* приватный режим */ }
    const b = $("#cmpBadge");
    b.textContent = state.cmp.length; b.hidden = !state.cmp.length;
  }
  function toggleCmp(id) {
    const i = state.cmp.indexOf(id);
    if (i >= 0) state.cmp.splice(i, 1);
    else {
      if (state.cmp.length >= MAX_CMP) state.cmp.shift();
      state.cmp.push(id);
      track("compare_add", { flat: id });
      toast(state.cmp.length > 1 ? `В сравнении ${state.cmp.length} квартиры — нажмите «Сравнить» внизу` : "Добавлено к сравнению. Выберите ещё одну квартиру");
    }
    saveCmp();
    $$(`[data-cmp="${id}"]`).forEach((btn) => {
      const on = state.cmp.includes(id);
      btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", on);
      btn.innerHTML = `<svg class="ico"><use href="#${on ? "i-check" : "i-plus"}"/></svg>`;
      if (btn.classList.contains("btn")) btn.innerHTML = on ? "✓ В сравнении" : "+ Сравнить";
    });
  }

  function renderCompare(ids) {
    const list = ids.map((id) => state.byId.get(id)).filter(Boolean);
    if (!list.length) {
      return `<div class="flat-head"><h3 id="sheetTitle">Сравнение</h3><p>Нажмите «+» на карточках квартир, чтобы сравнить до трёх вариантов.</p></div>
        <p><a class="btn btn-gold" href="#genplan" data-close-go>Выбрать на генплане</a></p>`;
    }
    const best = (fn, minIsBest = true) => {
      const vals = list.map(fn); const b = minIsBest ? Math.min(...vals) : Math.max(...vals);
      return (a) => (list.length > 1 && fn(a) === b ? "best" : "");
    };
    const bMonth = best((a) => mKey(a)), bArea = best((a) => a.a, false), bTotal = best((a) => a.q.total || 1e15), bPpm = best((a) => a.q.ppm || 1e15);
    const cols = list.map((a) => `<div class="cmp-col">
      <div class="card-plan">${a.layout ? `<img src="${a.layout.realThumb || a.layout.thumb || a.layout.img}" alt="Планировка ${fmtArea(a.a)} м²">` : ""}</div>
      <div class="cmp-rows">
        <div><span>Комнат</span><b>${a.r}</b></div>
        <div><span>Площадь</span><b class="${bArea(a)}">${fmtArea(a.a)} м²</b></div>
        <div><span>Этаж</span><b>${a.f}</b></div>
        <div><span>Блок / кв.</span><b>${a.b} / №${a.n}</b></div>
        ${a.q.ask ? `<div><span>Цена</span><b>по запросу</b></div>` : `<div><span>Цена за м²</span><b class="${bPpm(a)}">${a.q.usd ? usd(a.q.usd) : "≈" + usd(toUsd(a.q.ppm))}<small> ${fmt(a.q.ppm)} сом</small></b></div>
        <div><span>Цена</span><b class="${bTotal(a)}">${a.q.totalUsd ? "" : "≈"}${usd(usdOf(a.q))}<small> ${fmt(a.q.total)} сом</small></b></div>
        <div><span>В месяц</span><b class="${bMonth(a)}">${a.q.cash ? "наличные" : fmt(a.q.monthly) + " сом"}</b></div>`}
      </div>
      <a class="btn btn-dark" href="#/kv/${a.id}">Подробнее</a>
      <button class="btn btn-outline" data-cmp-remove="${a.id}">Убрать</button>
    </div>`).join("");
    const link = `${siteBase()}#/compare/${list.map((a) => a.id).join(",")}`;
    return `<div class="flat-head"><h3 id="sheetTitle">Сравнение квартир</h3><p>Зелёным отмечено лучшее значение.</p></div>
      <div class="cmp-grid" style="margin-top:14px">${cols}</div>
      <div class="actions" style="margin-top:14px">
        <a class="btn btn-wa" target="_blank" rel="noopener" href="${waHref("Здравствуйте! Выбираю между квартирами в Osh City:\n" + list.map((a) => `• ${roomsLabel(a.r)} ${fmtArea(a.a)} м², блок ${a.b}, ${a.f} эт., кв. №${a.n} — ${priceShort(a)}`).join("\n") + "\n" + link)}" data-track="whatsapp_compare">
          <svg class="ico"><use href="#i-wa"/></svg>Обсудить в WhatsApp</a>
        <button class="btn btn-outline" data-share="${link}" data-share-title="Сравнение квартир Osh City"><svg class="ico"><use href="#i-share"/></svg>Поделиться</button>
        <a class="btn btn-outline" href="#flats" data-close-go>Добавить ещё</a>
      </div>`;
  }

  // ---------- карточка квартиры ----------
  function similar(a) {
    return (state.loaded.get(a.b) || []).filter((x) => x.id !== a.id && x.r === a.r && Math.abs(x.a - a.a) < 4)
      .sort((x, y) => Math.abs(x.f - a.f) - Math.abs(y.f - a.f) || mKey(x) - mKey(y)).slice(0, 6);
  }

  function renderFlat(id) {
    const a = state.byId.get(id);
    if (!a || a.s !== "free") {
      const parts = id.split("-");
      const same = state.loaded.get(blockOf(id)) || [];
      const guess = same.find((x) => x.f === +parts[2]) || same[0];
      const sim = guess ? [guess, ...similar(guess)].slice(0, 6) : [];
      return `<div class="sold-box"><h3 id="sheetTitle" class="h2" style="font-size:26px">Эта квартира уже продана</h3>
        <p class="lead" style="margin:0 auto 18px">${sim.length ? "Посмотрите другие квартиры в этом блоке:" : "Выберите другой блок на генплане или напишите нам в WhatsApp."}</p></div>
        <div class="cards">${sim.map(cardHtml).join("")}</div>
        ${sim.length ? "" : `<p style="text-align:center"><a class="btn btn-gold" href="#genplan" data-close-go>Открыть генплан</a></p>`}`;
    }
    if (LITE) return `<div class="flat"><div>
        <div class="flat-head"><p class="eyebrow" style="margin:0">${blockName(a.b)} · лот ${CFG.blocks[a.b].lot}</p>
          <h3 id="sheetTitle">${roomsLabel(a.r)} квартира ${fmtArea(a.a)} м²</h3><p>${a.f} этаж · подъезд ${a.p} · квартира №${a.n}</p></div>
        <div class="flat-plan" style="margin-top:14px;cursor:default">${softHtml(a)}</div>
        <p class="card-meta">Цифры и чертёж примерные. Точные данные покажет менеджер.</p></div>
      <div style="display:grid;gap:14px;align-content:start"><div class="specs">
          <div><span>Площадь</span><b>${fmtArea(a.a)} м²</b></div><div><span>Этаж</span><b>${a.f}</b></div><div><span>Комнат</span><b>${a.r}</b></div></div>
        <div class="pay"><div class="pay-month"><span>Стоимость квартиры</span><b>${priceLite(a)}</b></div></div>
        <div class="actions"><a class="btn btn-wa" id="flatWa" target="_blank" rel="noopener"><svg class="ico"><use href="#i-wa"/></svg>Узнать точные данные</a></div></div></div>`;
    const lay = a.layout, fp = floorPlanFor(a);
    const q = a.q;
    return `<div class="flat">
      <div>
        <div class="flat-head">
          <p class="eyebrow" style="margin:0">${blockName(a.b)} · лот ${CFG.blocks[a.b].lot}</p>
          <h3 id="sheetTitle">${roomsLabel(a.r)} квартира ${fmtArea(a.a)} м²</h3>
          <p>${a.f} этаж · подъезд ${a.p} · квартира №${a.n}</p>
          ${freshOf(a) ? `<p class="fresh-line">🆕 ${freshOf(a)[1] ? "Снова в продаже" : "Появилась в продаже"} ${dayShort(freshOf(a)[0])}</p>` : ""}
        </div>
        <div style="margin-top:14px">
          ${lay ? `<div class="tabs" role="tablist"><button class="on" data-tab="draw" role="tab">Чертёж</button>${lay.reno ? `<button data-tab="reno" role="tab">✨ С ремонтом</button>` : ""}${fp ? `<button data-tab="floor" role="tab">На этаже</button>` : ""}${lay.real ? `<button data-tab="plan" role="tab">Планировка</button>` : ""}</div>` : ""}
          <div class="flat-3d" hidden></div>
          ${newLayout(a)?.typical ? `<p class="card-meta">${newLayout(a).pos ? "Чертёж по номеру квартиры на этаже." : "Типовой чертёж. Площадь указана в карточке. Планировка может быть зеркальной."}</p>` : ""}
          <p class="card-meta reno-note" hidden>Пример ремонта и мебели, для идеи. Что входит в квартиру, уточните у менеджера.</p>
          <div class="flat-plan" data-zoom="${lay ? lay.img : ""}">
            ${lay ? `<span class="fp-wrap"><img src="${lay.img}" alt="Чертёж квартиры ${fmtArea(a.a)} м²" data-plan="${lay.real || lay.img}" data-draw="${lay.img}" data-reno="${lay.reno ? `img/plans/reno/${lay.reno}.webp?v=2` : ""}" data-floor="${fp ? fp.img : ""}">${spotHtml(a)}</span>` : `<p class="card-meta" style="padding:40px 0;text-align:center">Планировку пришлём в WhatsApp</p>`}
            ${lay ? `<span class="zoom-ico">Увеличить</span>` : ""}
          </div>
          ${sunBox(a)}
          ${lotSheet(a) ? `<button type="button" class="btn btn-outline lot-btn" id="flatLot"><svg class="ico"><use href="#i-pin"/></svg>Показать на плане лота ${CFG.blocks[a.b].lot}</button>` : ""}
          ${lay && lay.terrace ? `<p class="card-meta" style="margin:8px 2px 0">По проекту: квартира ${fmtArea(lay.apt)} м² + терраса ${fmtArea(lay.terrace)} м².</p>` : ""}
          ${lay && lay.rooms !== a.r ? `<p class="card-meta" style="margin:8px 2px 0">По чертежу комнат: ${lay.rooms}. Уточните у менеджера.</p>` : ""}
          ${lay && lay.area && Math.abs(lay.area - a.a) >= 0.02 ? `<p class="card-meta" style="margin:8px 2px 0">Планировка этого типа из проекта (${fmtArea(lay.area)} м²). Точная площадь квартиры по базе — ${fmtArea(a.a)} м².</p>` : ""}
        </div>
      </div>
      <div style="display:grid;gap:14px">
        <div class="specs">
          <div><span>Площадь</span><b>${fmtArea(a.a)} м²</b></div>
          <div><span>Этаж</span><b>${a.f}</b></div>
          <div><span>Комнат</span><b>${a.r}</b></div>
        </div>
        <div class="pay" id="pay">${payHtml(q)}</div>
        <details class="sched" ${q.cash && !q.canInstall ? "hidden" : ""}><summary>График платежей</summary><div id="schedBox"></div></details>
        <div class="actions">
          <a class="btn btn-wa" id="flatWa" target="_blank" rel="noopener"><svg class="ico"><use href="#i-wa"/></svg>Написать в WhatsApp</a>
          <button class="btn btn-outline ${state.cmp.includes(a.id) ? "on" : ""}" data-cmp="${a.id}">${state.cmp.includes(a.id) ? "✓ В сравнении" : "+ Сравнить"}</button>
          <button class="btn btn-outline" data-share="${flatLink(a)}" data-share-title="${roomsLabel(a.r)} ${fmtArea(a.a)} м² — Osh City"><svg class="ico"><use href="#i-share"/></svg>Поделиться</button>
          <button class="btn btn-outline ${state.fav.includes(a.id) ? "on" : ""}" data-fav="${a.id}"><svg class="ico"><use href="#i-heart"/></svg>${state.fav.includes(a.id) ? "В избранном" : "В избранное"}</button>
          <button class="btn btn-outline" id="flatPdf">PDF-расчёт</button>
          <button class="btn btn-outline" id="flatCall">Перезвоните</button>
        </div>
        <p class="passport"><svg class="ico"><use href="#i-check"/></svg>Для оформления нужен только паспорт</p>
      </div>
    </div>`;
  }

  // блок оплаты: как раньше для текущих блоков; для новых — наличные и/или рассрочка с ценой в $ по взносу
  function payHtml(q) {
    const hand = q.handover ? `<div class="pay-row"><span>Сдача дома</span><b>${q.handover}</b></div>` : "";
    if (q.ask) {
      return `${hand}<div class="pay-month"><span>Стоимость квартиры</span><b>По запросу</b></div>
        <p class="note" style="margin:0">Цену, срок сдачи и условия оплаты подскажет менеджер в WhatsApp.</p>`;
    }
    if (q.cash && !q.canInstall) {
      return `${hand}<div class="pay-row"><span>Цена за м²</span><b>${usd(q.usd)} · ${fmt(q.ppm)} сом</b></div>
        <div class="pay-month"><span>Стоимость квартиры</span><b>${usd(q.totalUsd)}</b></div>
        <p class="note" style="margin:0">${fmt(q.total)} сом по курсу ${CFG.usdRate} сом за $1. Оплата только наличными.</p>`;
    }
    const max = Math.max(q.minDown, Math.floor(q.total * 0.7 / 50000) * 50000);
    return `${hand}${q.terms ? `<div class="pay-modes" role="tablist"><button type="button" class="on" data-mode="inst">Рассрочка</button><button type="button" data-mode="cash">Наличными</button></div>` : ""}
      <div class="pay-row"><span>Цена за м²</span><b id="fPpm"></b></div>
      <div class="pay-row"><span>Стоимость квартиры</span><b id="fTotal"></b></div>
      <div id="fInst">
        <label><span>Первый взнос: <b id="fDownOut"></b> сом</span>
          <input type="range" id="fDown" min="${q.minDown}" max="${max}" step="50000" value="${q.down}"></label>
        <div class="pay-row"><span>Остаток в рассрочку</span><b id="fRest"></b></div>
        <div class="pay-month"><span>В месяц × <span id="fMonths"></span> мес.</span><b id="fMonthly"></b></div>
        <p class="note" style="margin:0" id="fLast"></p>
      </div>
      <p class="note" style="margin:0" id="fCashNote" hidden></p>`;
  }

  // подсветка квартиры на плане этажа (видна на вкладке «На этаже»)
  function spotHtml(a) {
    const blk = CFG.blocks[a.b];
    const ne = blk && !CFG.layouts[blk.type] ? newLayout(a) : null;
    const spot = ne ? ne.spot : blk && CFG.floorSpots && CFG.floorSpots[blk.type] && CFG.floorSpots[blk.type][a.n];
    if (!spot) return "";
    const [l, t, w, h] = spot;
    return `<i class="fp-spot" hidden style="left:${l}%;top:${t}%;width:${w}%;height:${h}%"><em>Ваша квартира</em></i>`;
  }

  function scheduleHtml(q) {
    const start = new Date(); start.setDate(1);
    const rows = Calc.schedule(q).map((r) => {
      const d = new Date(start.getFullYear(), start.getMonth() + r.n, 1);
      return `<tr><td>${r.n}</td><td>${d.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}</td><td>${fmt(r.sum)}</td></tr>`;
    }).join("");
    return `<table><thead><tr><th>№</th><th>Месяц (примерно)</th><th>Сумма, сом</th></tr></thead><tbody>
      <tr><td>—</td><td>Первый взнос</td><td>${fmt(q.down)}</td></tr>${rows}
      <tr><th></th><th>Итого</th><th>${fmt(q.total)}</th></tr></tbody></table>`;
  }

  function bindFlat(a) {
    const body = $("#sheetBody");
    if (!a || a.s !== "free") return;
    if (LITE) { bindWa($("#flatWa", body), a); return; }
    let q = a.q;
    const wa = $("#flatWa", body);
    const own = q.terms && CFG.terms[q.terms].roomUsd && CFG.terms[q.terms].roomUsd[a.r];
    const tiers = own ? `${usd(own)}/м² при любом взносе. ` : q.terms && CFG.terms[q.terms].plans
      ? CFG.terms[q.terms].plans.map((p, i) => `${i ? "от" : "взнос от"} ${fmt(p.down)} сом — ${usd(p.usd)}/м²`).join(", ") + ". " : "";
    const refresh = () => {
      const fx = (id) => $("#" + id, body);
      if (fx("fPpm")) {
        fx("fPpm").textContent = (q.usd ? usd(q.usd) : "≈" + usd(toUsd(q.ppm))) + ` · ${fmt(q.ppm)} сом`;
        fx("fTotal").textContent = (q.totalUsd ? usd(q.totalUsd) : "≈" + usd(toUsd(q.total))) + ` · ${fmt(q.total)} сом`;
        fx("fInst").hidden = q.cash;
        fx("fCashNote").hidden = !q.cash;
        fx("fCashNote").textContent = `Оплата наличными по ${usd(q.usd || 0)} за м². Курс ${CFG.usdRate} сом за $1.`;
        if (!q.cash) {
          fx("fDownOut").textContent = fmt(q.down);
          fx("fRest").textContent = fmt(q.rest) + " сом";
          fx("fMonthly").textContent = fmt(q.monthly) + " сом";
          fx("fMonths").textContent = q.months;
          fx("fLast").textContent = tiers + (q.last !== q.monthly ? `Последний платёж — ${fmt(q.last)} сом, чтобы сумма сошлась до сома. ` : "") + "Без процентов.";
          $("#schedBox").innerHTML = scheduleHtml(q);
        }
      }
      const sch = $(".sched", body); if (sch) sch.hidden = q.cash;
      wa.href = waHref(waText(Object.assign({}, a, { q })));
    };
    refresh();
    wa.addEventListener("click", () => track("whatsapp", { flat: a.id, area: a.a, monthly: q.monthly }));
    const down = $("#fDown", body);
    if (down) down.addEventListener("input", (e) => { q = Calc.quote(a, CFG, { down: +e.target.value }); refresh(); });
    const modes = $(".pay-modes", body);
    if (modes) modes.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mode]"); if (!b) return;
      modes.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b));
      q = Calc.quote(a, CFG, { cash: b.dataset.mode === "cash", down: down ? +down.value : undefined });
      refresh();
      track("pay_mode", { flat: a.id, budget: b.dataset.mode });
    });
    const showTab = (t) => {
      $$("[data-tab]", body).forEach((x) => x.classList.toggle("on", x === t));
      const is3d = t.dataset.tab === "3d";
      $(".flat-3d", body).hidden = !is3d;
      $(".flat-plan", body).hidden = is3d;
      if (is3d) { View3D.open($(".flat-3d", body), a.layout.id, { north: (CFG.planNorth || {})[CFG.blocks[a.b].type] }); track("view_3d", { flat: a.id }); return; }
      View3D.dispose();
      const img = $("[data-plan]", body);
      const src = t.dataset.tab === "floor" ? img.dataset.floor : t.dataset.tab === "draw" ? img.dataset.draw : t.dataset.tab === "reno" ? img.dataset.reno : img.dataset.plan;
      const reno = t.dataset.tab === "reno";
      $(".reno-note", body).hidden = !reno;
      if (reno) track("view_reno", { flat: a.id });
      // плавная смена картинки: новая проявляется, когда загрузилась
      img.classList.add("swap"); img.onload = img.onerror = () => img.classList.remove("swap");
      img.src = src; $(".flat-plan", body).dataset.zoom = src;
      const spot = $(".fp-spot", body);
      if (spot) spot.hidden = t.dataset.tab !== "floor";
    };
    $(".tabs", body) && $(".tabs", body).addEventListener("click", (e) => { const t = e.target.closest("[data-tab]"); if (t) showTab(t); });
    // порядок вкладок: Чертёж, На этаже, Планировка, 3D (последней)
    if (a.layout && window.View3D) View3D.has(a.layout.id).then((ok) => {
      const tabs = $(".tabs", body);
      if (!ok || !tabs || !tabs.isConnected) return;
      tabs.insertAdjacentHTML("beforeend", `<button data-tab="3d" role="tab">3D</button>`);
    });
    const plan = $(".flat-plan", body);
    if (plan.dataset.zoom) plan.addEventListener("click", () => openZoom(plan.dataset.zoom));
    const lotBtn = $("#flatLot", body);
    if (lotBtn) lotBtn.addEventListener("click", () => { openLot(a); track("lot_plan", { flat: a.id }); });
    $("#flatPdf").addEventListener("click", () => { $(".sched", body).open = true; track("pdf", { flat: a.id }); setTimeout(() => window.print(), 50); });
    $("#flatCall").addEventListener("click", () => {
      closeSheet();
      const f = $("#leadForm");
      f.elements.flat.value = a.id;
      $("#contacts").scrollIntoView({ behavior: "smooth" });
      setTimeout(() => f.elements.name.focus({ preventScroll: true }), 700);
    });
  }

  // ---------- шторка и маршруты ----------
  let lastFocus = null;
  function openSheet(html, after) {
    const sheet = $("#sheet");
    $("#sheetBody").innerHTML = html;
    $("#sheetBody").scrollTop = 0;
    if (!sheet.classList.contains("open")) {
      lastFocus = document.activeElement;
      sheet.classList.add("open"); sheet.setAttribute("aria-hidden", "false");
      document.documentElement.style.overflow = "hidden";
    }
    after && after();
    setTimeout(() => $(".sheet-panel", sheet).focus({ preventScroll: true }), 300);
  }
  function closeSheet() {
    const sheet = $("#sheet");
    if (!sheet.classList.contains("open")) return;
    window.View3D && View3D.dispose();
    sheet.classList.remove("open"); sheet.setAttribute("aria-hidden", "true");
    document.documentElement.style.overflow = "";
    if (location.hash.startsWith("#/")) history.replaceState(null, "", location.pathname + location.search);
    lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true });
    renderRecent();
  }

  async function route() {
    const h = decodeURIComponent(location.hash);
    if (LITE && /^#\/(compare|fav)/.test(h)) { history.replaceState(null, "", location.pathname); return; }
    if (h.startsWith("#/kv/")) {
      const id = h.slice(5);
      await loadBlock(blockOf(id));
      const a = state.byId.get(id);
      openSheet(renderFlat(id), () => bindFlat(a));
      if (a && a.s === "free") pushRecent(id);
      track(a && a.s === "free" ? "view_flat" : "view_sold", { flat: id, area: a ? a.a : "", monthly: a ? a.q.monthly : "" });
    } else if (h.startsWith("#/compare")) {
      const ids = h.length > 10 ? h.slice(10).split(",") : state.cmp;
      await loadBlocksFor(ids);
      if (h.length > 10) { state.cmp = ids.filter((id) => state.byId.has(id)).slice(0, MAX_CMP); saveCmp(); }
      openSheet(renderCompare(state.cmp));
      track("view_compare", { flats: state.cmp.join(",") });
    } else if (h.startsWith("#/fav")) {
      await loadBlocksFor(state.fav);
      openSheet(renderFav());
      track("view_fav", { flats: state.fav.join(",") });
    } else {
      closeSheet();
      renderRecent();
    }
  }

  function bindSheet() {
    $("#sheet").addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) { closeSheet(); return; }
      const go = e.target.closest("[data-close-go]");
      if (go) { e.preventDefault(); closeSheet(); $("#flats").scrollIntoView({ behavior: "smooth" }); return; }
      const cmp = e.target.closest("[data-cmp]");
      if (cmp) { toggleCmp(cmp.dataset.cmp); return; }
      const fav = e.target.closest("[data-fav]");
      if (fav) { toggleFav(fav.dataset.fav); return; }
      const rm = e.target.closest("[data-cmp-remove]");
      if (rm) { toggleCmp(rm.dataset.cmpRemove); $("#sheetBody").innerHTML = renderCompare(state.cmp); return; }
      const sh = e.target.closest("[data-share]");
      if (sh) { share(sh.dataset.share, sh.dataset.shareTitle); return; }
      const card = e.target.closest(".card");
      if (card) location.hash = `#/kv/${card.dataset.id}`;
      const t = e.target.closest("[data-track]");
      if (t) track(t.dataset.track, { flats: state.cmp.join(",") });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { if (!$("#zoom").hidden) closeZoom(); else closeSheet(); }
    });
    // свайп вниз закрывает шторку
    const panel = $(".sheet-panel"), body = $("#sheetBody");
    let y0 = null, dy = 0;
    panel.addEventListener("touchstart", (e) => { if (body.scrollTop <= 0) { y0 = e.touches[0].clientY; dy = 0; } }, { passive: true });
    panel.addEventListener("touchmove", (e) => {
      if (y0 == null) return;
      dy = e.touches[0].clientY - y0;
      if (dy > 0) { panel.style.transition = "none"; panel.style.transform = `translateY(${dy}px)`; }
    }, { passive: true });
    panel.addEventListener("touchend", () => {
      panel.style.transition = ""; panel.style.transform = "";
      if (y0 != null && dy > 120) closeSheet();
      y0 = null;
    });
    window.addEventListener("hashchange", route);
  }

  async function share(url, title) {
    track("share", { url });
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); toast("Ссылка скопирована"); }
    catch (e) { prompt("Скопируйте ссылку:", url); }
  }

  // ---------- увеличение планировки (щипок пальцами) ----------
  const z = { s: 1, x: 0, y: 0, pts: new Map(), start: null };
  function applyZ() {
    const lot = $("#zoom").classList.contains("lot");
    (lot ? $("#lotMap") : $("#zoomImg")).style.transform = `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
    if (lot) { $("#lotPoly").style.strokeWidth = `${3 / z.s}px`; $("#lotPoly").style.fillOpacity = z.s > 2 ? 0 : 1; }   // вблизи только контур: цвет квартиры не меняется
  }
  // план лота: лист целиком, квартира обведена красным; кнопка приближает к ней и обратно
  function openLot(a) {
    const s = lotSheet(a);
    if (!s) return;
    const pts = s.poly.split(" ").map((p) => p.split(",").map(Number));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    z.box = [Math.min(...xs) / 1000, Math.min(...ys) / 1000, Math.max(...xs) / 1000, Math.max(...ys) / 1000];
    z.max = 14; z.flat = false; z.blk = s.blk;
    $("#zoom").classList.add("lot");
    $("#lotMap").style.setProperty("--k", s.w / s.h);
    $("#lotImg").removeAttribute("src"); $("#lotImg").src = s.img;
    $("#lotPoly").setAttribute("points", s.poly);
    $("#lotName").textContent = `Лот ${CFG.blocks[a.b].lot} · блок ${a.b.replace("/", "-")} · №${a.n}, ${fmtArea(a.a)} м²`;
    $("#lotNote").textContent = s.blk ? `Обведён ваш блок. На плане ${s.top ? "верхний" : "обычный"} этаж, квартира на другом.` : "Обведено по цвету комнат. Белые санузлы и балкон рядом тоже ваши.";
    const sn = sunOf(a);
    $("#lotCompass").innerHTML = sn ? compass(sn.sides) : state.sun ? compass([]) : "";
    lotView(false);
    $("#zoom").hidden = false;
  }
  function lotView(flat) {
    const m = $("#lotMap"), st = $("#zoomStage");
    z.flat = flat; z.pts.clear();
    if (flat) {
      const w = m.offsetWidth, h = m.offsetHeight, [x0, y0, x1, y1] = z.box;
      z.s = Math.min(z.max, .72 * Math.min(st.clientWidth / ((x1 - x0) * w), st.clientHeight / ((y1 - y0) * h)));
      z.x = -((x0 + x1) / 2 - .5) * w * z.s; z.y = -((y0 + y1) / 2 - .5) * h * z.s;
    } else { z.s = 1; z.x = 0; z.y = 0; }
    $("#lotToggle").textContent = flat ? "Весь лот" : z.blk ? "Приблизить блок" : "Приблизить квартиру";
    m.classList.add("anim"); applyZ();
  }
  function openZoom(src) {
    $("#zoom").classList.remove("lot"); z.max = 6;
    const img = $("#zoomImg");
    img.src = src; Object.assign(z, { s: 1, x: 0, y: 0 }); z.pts.clear();
    img.style.transformOrigin = "50% 50%"; applyZ();
    $("#zoom").hidden = false;
  }
  function closeZoom() { $("#zoom").hidden = true; }
  function bindZoom() {
    const st = $("#zoomStage");
    $("#zoomClose").addEventListener("click", closeZoom);
    $("#lotToggle").addEventListener("click", () => lotView(!z.flat));
    st.addEventListener("pointerdown", (e) => { st.setPointerCapture(e.pointerId); $("#lotMap").classList.remove("anim"); z.pts.set(e.pointerId, [e.clientX, e.clientY]); z.start = null; });
    st.addEventListener("pointermove", (e) => {
      if (!z.pts.has(e.pointerId)) return;
      const prev = z.pts.get(e.pointerId);
      z.pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (z.pts.size === 2) {
        const [p1, p2] = [...z.pts.values()];
        const d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
        if (!z.start) z.start = { d, s: z.s };
        const was = z.s, r = st.getBoundingClientRect();
        z.s = Math.min(z.max || 6, Math.max(1, z.start.s * d / z.start.d));
        // приближаем туда, где пальцы
        const cx = (p1[0] + p2[0]) / 2 - r.left - r.width / 2, cy = (p1[1] + p2[1]) / 2 - r.top - r.height / 2;
        z.x = cx - (cx - z.x) * z.s / was; z.y = cy - (cy - z.y) * z.s / was;
      } else if (z.s > 1) {
        z.x += e.clientX - prev[0]; z.y += e.clientY - prev[1];
      }
      applyZ();
    });
    const up = (e) => { z.pts.delete(e.pointerId); z.start = null; if (z.s <= 1.02) { z.s = 1; z.x = 0; z.y = 0; applyZ(); } };
    st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up);
    st.addEventListener("wheel", (e) => { e.preventDefault(); z.s = Math.min(z.max || 6, Math.max(1, z.s * (e.deltaY < 0 ? 1.15 : 0.87))); if (z.s === 1) { z.x = z.y = 0; } applyZ(); }, { passive: false });
    st.addEventListener("dblclick", () => { z.s = z.s > 1 ? 1 : 2.5; z.x = z.y = 0; applyZ(); });
  }

  // ---------- калькулятор ----------
  // Калькулятор: сначала срок сдачи (у каждой группы блоков свои условия), потом квартира, этаж и взнос
  // ---------- новые в продаже (data/new.json: когда квартира появилась; export/fresh.py) ----------
  const freshOf = (a) => (state.fresh || {})[a.id];
  const dayShort = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
  // ---------- статистика: что ушло, что появилось и что осталось в продаже ----------
  function bindFresh() {
    const sec = $("#fresh"), log = state.freshLog || [];
    if (LITE || !sec || !log.length) { if (sec) sec.hidden = true; return; }
    const flat = ([id, a, r, flag], t) => { const p = id.split("-"); return { id, a, r, flag, t, b: p[0].replace("_", "/"), f: +p[2], n: +p[3] }; };
    const word = (n) => plural(n, "квартира", "квартиры", "квартир"), num = (n) => Math.round(n).toLocaleString("ru-RU");
    const pct = (n, all) => (n && n / all < .005 ? "<1%" : Math.round(n / all * 100) + "%").replace("<", "&lt;");
    const day = (u) => u.t.slice(0, 10), lastDay = day(log[0]), firstDay = day(log[log.length - 1]);
    const shift = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
    // за период у квартиры считается последнее событие: ушла и вернулась — один раз
    const sum = (ups) => {
      const last = new Map();
      ups.slice().reverse().forEach((u) => { u.gone.forEach((x) => last.set(x[0], ["gone", flat(x, day(u))])); u.add.forEach((x) => last.set(x[0], ["add", flat(x, day(u))])); });
      const of = (k) => [...last.values()].filter((v) => v[0] === k).map((v) => v[1]);
      return { add: of("add"), gone: of("gone") };
    };
    const between = (from, to) => sum(log.filter((u) => day(u) >= from && day(u) <= to));
    let tab = "gone", per = "30", stock = null, fail = false;

    const ROOMS = [[1, "1-комнатные"], [2, "2-комнатные"], [3, "3-комнатные"], [4, "4 и больше"]];
    const group = (list, key) => { const m = new Map(); list.forEach((x) => { const k = key(x); m.set(k, (m.get(k) || 0) + 1); }); return m; };
    const sorted = (m) => [...m.entries()].sort((x, y) => y[1] - x[1] || parseInt(x[0], 10) - parseInt(y[0], 10));
    const lotOf = (x) => { const b = CFG.blocks[x.b]; return b ? `Лот ${b.lot}` : "Другие"; };
    const handOf = (x) => { const b = CFG.blocks[x.b] || {}, t = b.terms && CFG.terms[b.terms]; const h = t ? t.handover : CFG.baseHandover; return ((h || "").match(/\d{4}/) || ["Не указан"])[0]; };
    const card = (title, say, body, cls) => `<div class="fr-card ${cls || ""}"><h3>${title}</h3>${say ? `<p>${say}</p>` : ""}${body}</div>`;
    const bars = (rows, all) => { const max = Math.max(1, ...rows.map((r) => r[1])); return `<div class="fr-bars">${rows.map(([t, n]) => `<div class="fr-row"><span>${t}</span><span class="fr-track"><i style="width:${n / max * 100}%"></i></span><b>${num(n)}</b><small>${pct(n, all)}</small></div>`).join("")}</div>`; };
    const cols = (rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return `<div class="fr-cols2">${rows.map(([t, n]) => `<div><b>${n}</b><i style="height:${n / max * 130}px"></i><small>${t}</small></div>`).join("")}</div>`; };
    const donut = (list) => {
      const all = list.length, m = group(list, (x) => Math.min(4, x.r)), R = 60, C = 2 * Math.PI * R; let at = 0;
      const arcs = ROOMS.map(([r]) => {
        const len = (m.get(r) || 0) / all * C, gap = len > 6 && len < C - 1 ? 3 : 0, a = `<circle class="rm${r}" cx="80" cy="80" r="${R}" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-at}"/>`; at += len; return len ? a : "";
      }).join("");
      return `<div class="fr-donut"><svg viewBox="0 0 160 160" role="img" aria-label="Доли по комнатам"><g transform="rotate(-90 80 80)">${arcs}</g><text x="80" y="82" class="n${all > 999 ? " s" : ""}">${num(all)}</text><text x="80" y="101" class="t">${word(all)}</text></svg>
        <div class="fr-legend">${ROOMS.map(([r, t]) => `<div><i class="rm${r}"></i><span>${t}</span><b>${num(m.get(r) || 0)}</b><small>${pct(m.get(r) || 0, all)}</small></div>`).join("")}</div></div>`;
    };
    const topRoom = (list) => { const [r, n] = sorted(group(list, (x) => Math.min(4, x.r)))[0]; return `Больше всего — <b>${ROOMS[r - 1][1].replace("4 и больше", "4-комнатные и больше")}</b>: ${num(n)} из ${num(list.length)}.`; };
    const FL = [["1–5", 1, 5], ["6–10", 6, 10], ["11–15", 11, 15], ["16+", 16, 99]];
    const common = (list) => {
      const all = list.length, fl = FL.map(([t, a, b]) => [t, list.filter((x) => x.f >= a && x.f <= b).length]).filter((x) => x[1]);
      const lots = sorted(group(list, lotOf)), blocks = sorted(group(list, (x) => "Блок " + x.b)), hand = [...group(list, handOf).entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1));
      const best = fl.slice().sort((x, y) => y[1] - x[1])[0];
      return { rooms: card("Комнаты", topRoom(list), donut(list)),
        floors: card("Этажи", `Больше всего на этажах <b>${best[0]}</b>.`, cols(fl)),
        blocks: card("Блоки", blocks.length > 8 ? `Первые 8 из ${blocks.length} блоков.` : "", bars(blocks.slice(0, 8), all)),
        lots: card("Лоты", lots.length > 8 ? `Первые 8 из ${lots.length} лотов.` : "", bars(lots.slice(0, 8), all)),
        hand: card("Год сдачи", "", bars(hand, all), "hand") };
    };
    const tile = (t, v, cls) => `<div class="fr-tile ${cls || ""}"><span>${t}</span><b>${v}</b></div>`;
    const range = (a, b) => (a === b ? dayShort(a) : `${dayShort(a)} – ${dayShort(b)}`);

    function moves() {
      const from = per === "all" ? firstDay : per === "last" ? lastDay : shift(lastDay, 1 - +per);
      const cur = per === "last" ? sum([log[0]]) : between(from, lastDay), list = cur[tab], all = list.length, gone = tab === "gone";
      const n = Math.round((new Date(lastDay) - new Date(from)) / 864e5) + 1;
      $("#frPeriod").textContent = per === "last" ? `Обновление ${dayShort(lastDay)}, ${log[0].t.slice(11)}` : `${range(from, lastDay)} · ${n} ${plural(n, "день", "дня", "дней")}`;
      if (!all) return `<div class="fr-card"><h3>${gone ? "Ничего не ушло" : "Новых квартир нет"}</h3><p>Выберите другой период.</p></div>`;
      let cmp = "";
      if ((per === "7" || per === "30") && shift(from, -per) >= firstDay) {
        const was = between(shift(from, -per), shift(from, -1))[tab].length, d = all - was;
        cmp = was ? (d ? `На ${Math.round(Math.abs(d) / was * 100)}% ${d > 0 ? "больше" : "меньше"}, чем за предыдущие ${per} дней (${was}).` : `Столько же, сколько за предыдущие ${per} дней.`) : "";
      }
      const big = `<div class="fr-hero ${tab}"><span>${gone ? "Ушло из продажи" : "Появилось в продаже"}</span><b>${num(all)}</b><em>${word(all)}</em>${cmp ? `<p>${cmp}</p>` : ""}</div>`;
      const area = list.reduce((s, x) => s + x.a, 0);
      const tiles = `<div class="fr-tiles">${per === "last" ? tile(gone ? "Появилось" : "Ушло", num(cur[gone ? "add" : "gone"].length)) : tile("В среднем за день", String(Math.round(all / n * 10) / 10).replace(".", ","))}${tile("Общая площадь", num(area) + " м²")}</div>`;
      let time = "";
      if (per !== "last") {
        const buckets = [], step = per === "7" ? 1 : 7;
        let a = from;
        while (a <= lastDay) {
          const wd = (new Date(a + "T00:00:00Z").getUTCDay() + 6) % 7, b = step === 1 ? a : shift(a, 6 - wd), to = b > lastDay ? lastDay : b;
          buckets.push([a, to, list.filter((x) => x.t >= a && x.t <= to).length]); a = shift(to, 1);
        }
        const top = buckets.slice().sort((x, y) => y[2] - x[2])[0];
        time = card(step === 1 ? "По дням" : "По неделям", `${step === 1 ? "Самый активный день" : "Самая активная неделя"} — <b>${range(top[0], top[1])}</b>: ${top[2]}.`,
          cols(buckets.map(([x, y, c]) => [step === 1 || x === y ? dayShort(x) : `${dayShort(x)}<br>${dayShort(y)}`, c])), "wide");
      }
      const c = common(list);
      const rows = list.slice().sort((x, y) => (x.t < y.t ? 1 : x.t > y.t ? -1 : parseInt(x.b, 10) - parseInt(y.b, 10) || x.f - y.f || x.n - y.n)).map((x) => {
        const text = `<span><b>Блок ${x.b}</b> · ${x.f} этаж · №${x.n}${x.flag ? `<i>${gone ? "бронь" : "снова"}</i>` : ""}</span><small>${roomsLabel(x.r)} · ${fmtArea(x.a)} м² · ${dayShort(x.t)}</small>`;
        return !gone && state.blocksFree.has(x.b) ? `<li><a href="#/kv/${x.id}">${text}</a></li>` : `<li>${text}</li>`;
      }).join("");
      return big + tiles + `<div class="fr-grid">${time}${c.rooms}${c.floors}${c.blocks}${c.lots}${c.hand}</div><details class="fr-box"><summary>Список квартир: ${num(all)}</summary><ul>${rows}</ul></details>`
        + (gone ? `<p class="fr-note">«Ушло» — проданы или в брони. Если квартира вернулась в продажу, она не считается.</p>` : `<p class="fr-note">«Снова» — квартира уже продавалась раньше и вернулась. Блоки, добавленные на сайт целиком, сюда не входят.</p>`);
    }

    function stocks() {
      $("#frPeriod").textContent = `На ${dayShort(lastDay)}, ${log[0].t.slice(11)}`;
      if (!stock) return `<div class="fr-card"><h3>${fail ? "Не удалось загрузить" : "Считаем…"}</h3><p>${fail ? "Проверьте интернет и откройте вкладку ещё раз." : "Загружаем квартиры всех блоков."}</p></div>`;
      const all = stock.length, area = stock.reduce((s, x) => s + x.a, 0), c = common(stock), gone = between(shift(lastDay, -29), lastDay).gone;
      const pace = ROOMS.map(([r, t]) => { const f = (l) => l.filter((x) => Math.min(4, x.r) === r).length, a = f(stock), g = f(gone); return [t, a, g, g ? a / g : 0]; });
      const max = Math.max(1, ...pace.filter((x) => x[2] >= 5).map((x) => x[3]));
      const left = `<div class="fr-pace">${pace.map(([t, a, g, m]) => { const ok = g >= 5; return `<div><span><b>${t}</b><em>${ok ? "≈ " + String(Math.round(m * 10) / 10).replace(".", ",") + " мес." : "мало продаж"}</em></span><span class="fr-track"><i style="width:${ok ? m / max * 100 : 0}%"></i></span><small>свободно ${num(a)}, ушло за 30 дней ${g}</small></div>`; }).join("")}</div>`;
      return `<div class="fr-hero stock"><span>Сейчас в продаже</span><b>${num(all)}</b><em>${word(all)}</em></div><div class="fr-tiles">${tile("Общая площадь", num(area) + " м²")}${tile("Средняя квартира", String(Math.round(area / all * 10) / 10).replace(".", ",") + " м²")}</div>
        <div class="fr-grid">${c.rooms}${card("На сколько хватит квартир", "Если они будут уходить так же, как за последние 30 дней.", left)}${c.floors}${c.hand}${c.lots}${c.blocks}</div>`;
    }
    const draw = () => {
      $$("#frTabs button").forEach((c) => { const on = c.dataset.tab === tab; c.classList.toggle("on", on); c.setAttribute("aria-pressed", on); });
      $$("#frChips .chip").forEach((c) => c.classList.toggle("on", c.dataset.fr === per));
      $("#frChips").hidden = tab === "stock";
      $("#frBody").className = "fr-" + tab; $("#frBody").innerHTML = tab === "stock" ? stocks() : moves();
    };
    const loadStock = async () => {
      if (stock) return;
      fail = false;
      const want = [...state.blocksFree.entries()].filter(([b, n]) => n && CFG.blocks[b]).map(([b]) => b);
      const lists = await Promise.all(want.map((b) => loadBlock(b)));
      if (lists.some((l) => !l.length)) { fail = true; lists.forEach((l, k) => { if (!l.length) state.loaded.delete(want[k]); }); } else stock = lists.flat();
      if (tab === "stock") draw();
    };
    sec.addEventListener("click", (e) => {
      const t = e.target.closest("[data-tab]"), c = e.target.closest("[data-fr]");
      if (t) tab = t.dataset.tab; else if (c) per = c.dataset.fr; else return;
      draw(); if (tab === "stock") loadStock();
      track("fresh", { budget: tab + " " + per });
    });
    draw();
  }
  // ---------- поиск сразу во всех блоках ----------
  // Квартиры всех блоков грузятся, когда клиент дошёл до раздела (файлы маленькие). Бюджет — в долларах.
  function bindFind() {
    const sec = $("#find");
    if (!sec || LITE) return;
    const f = { pay: "inst", rooms: 0, budget: Infinity, hand: "", area: "", block: "", floor: "", sun: "", sort: "price" };
    const FA = window.FindArea;
    let all = null, list = [], shown = 0;
    const hands = [["", "Любой"]].concat(
      Object.entries(CFG.terms || {}).filter(([, t]) => t.handover).sort((x, y) => x[1].handover.match(/\d{4}/)[0] - y[1].handover.match(/\d{4}/)[0])
        .map(([id, t]) => [id, t.handover]), [["base", (CFG.baseHandover || "") + " (блоки 152–190)"]]);
    $("#fdHand").innerHTML = hands.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
    const budget = $("#fdBudget");
    const setBudgetRange = () => {
      if (f.pay === "cash") { budget.min = 30000; budget.max = 250000; budget.step = 5000; }
      else { budget.min = 25000; budget.max = 200000; budget.step = 5000; }
      budget.value = budget.max; f.budget = Infinity;
      $("#fdBudgetL").firstChild.textContent = f.pay === "cash" ? "Цена до: " : "В месяц до: ";
      $("#fdBudgetOut").textContent = "любой суммы";
    };
    const cashQ = (a) => a.qCash || (a.qCash = Calc.quote(a, CFG, { cash: true }));
    const view = (a) => (f.pay === "cash" && !a.q.cash ? Object.assign({}, a, { q: cashQ(a) }) : a);
    const priceKey = (a) => (a.q.ask ? 1e12 : f.pay === "cash" ? usdOf(cashQ(a)) : a.q.monthly);
    const matches = (a) => {
      const blk = CFG.blocks[a.b];
      if (f.pay === "cash" ? !blk.terms : !a.q.canInstall) return false;  // наличные — в новых лотах; рассрочка — где она есть
      if (f.rooms && (f.rooms === 4 ? a.r < 4 : a.r !== f.rooms)) return false;
      if (f.hand && (f.hand === "base" ? blk.terms : blk.terms !== f.hand)) return false;
      if (!sunMatch(a, f.sun)) return false;
      if (f.budget !== Infinity && (a.q.ask || (f.pay === "cash" ? usdOf(cashQ(a)) : a.q.monthly) > f.budget)) return false;
      return true;
    };
    const fillNarrow = (pool) => {
      const n = FA.narrowFilters(pool.map((a) => ({ b: a.b, a: a.a })), f.area, f.block);
      f.area = n.area;
      f.block = n.block;
      const areaSel = $("#fdArea");
      areaSel.innerHTML = `<option value="">Все площади</option>` + n.areas.map(([key, c]) => `<option value="${key}">${FA.areaLabel(key)} · ${c}</option>`).join("");
      areaSel.value = f.area;
      const blockSel = $("#fdBlock");
      blockSel.innerHTML = `<option value="">Все блоки</option>` + n.blocks.map(([id, c]) => `<option value="${id}">${id} · ${c}</option>`).join("");
      blockSel.value = f.block;
    };
    // Этаж: список строится по квартирам с учётом остальных фильтров (площадь и блок тоже), рядом — сколько квартир.
    const fillFloors = (base) => {
      const forFloors = base.filter((a) => (!f.area || FA.areaTenths(a.a) === +f.area) && (!f.block || a.b === f.block));
      const floors = FA.floorChoices(forFloors.map((a) => a.f));
      if (f.floor && !floors.some(([fl]) => String(fl) === f.floor)) f.floor = "";
      const sel = $("#fdFloor");
      sel.innerHTML = `<option value="">Все этажи</option>` + floors.map(([fl, c]) => `<option value="${fl}">${fl} этаж · ${c}</option>`).join("");
      sel.value = f.floor;
    };
    const apply = () => {
      if (!all) return;
      const base = all.filter(matches);
      fillFloors(base);
      const pool = base.filter((a) => (!f.floor || String(a.f) === f.floor));
      fillNarrow(pool);
      list = pool.filter((a) => (!f.area || FA.areaTenths(a.a) === +f.area) && (!f.block || a.b === f.block));
      const sorts = { price: (x, y) => priceKey(x) - priceKey(y), area: (x, y) => y.a - x.a || priceKey(x) - priceKey(y), floor: (x, y) => y.f - x.f || priceKey(x) - priceKey(y), floorAsc: (x, y) => x.f - y.f || priceKey(x) - priceKey(y) };
      list.sort(sorts[f.sort]);
      shown = 0;
      const blocksN = new Set(list.map((a) => a.b)).size;
      $("#fdCount").textContent = list.length ? `Найдено ${list.length} ${plural(list.length, "квартира", "квартиры", "квартир")} в ${blocksN} ${blocksN % 10 === 1 && blocksN % 100 !== 11 ? "блоке" : "блоках"}`
        : (f.floor ? "На этом этаже квартир нет — выберите «Все этажи» или другой этаж."
          : f.area ? "Под такую площадь квартир нет — выберите «Все площади» или другой срок сдачи."
          : f.block ? "В этом блоке квартир нет — выберите «Все блоки» или другой срок сдачи."
          : "Под такие условия квартир нет — увеличьте бюджет или выберите другой срок сдачи.");
      $("#fdCards").innerHTML = "";
      more();
    };
    const more = () => {
      const part = list.slice(shown, shown + PAGE);
      $("#fdCards").insertAdjacentHTML("beforeend", part.map((a) => cardHtml(view(a))).join(""));
      shown += part.length;
      $("#fdMore").hidden = shown >= list.length;
    };
    let loading = null;
    const load = () => loading || (loading = (async () => {
      const blocks = [...state.blocksFree.entries()].filter(([b, n]) => n && CFG.blocks[b]).map(([b]) => b);
      const lists = await Promise.all(blocks.map((b) => loadBlock(b)));
      all = lists.flat().filter((a) => a.s === "free");
      apply();
    })());
    // грузим, когда раздел почти на экране (или сразу, если наблюдателя нет)
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "600px" });
      io.observe(sec);
    } else load();
    setTimeout(load, 3500);                                   // на всякий случай — и без прокрутки
    sec.addEventListener("click", load, { capture: true });
    $("#fdPay").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pay]"); if (!b) return;
      $$("[data-pay]", sec).forEach((x) => x.classList.toggle("on", x === b));
      f.pay = b.dataset.pay; setBudgetRange(); apply();
      track("find_pay", { budget: f.pay });
    });
    $("#fdRooms").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fr]"); if (!b) return;
      $$("[data-fr]", sec).forEach((x) => x.classList.toggle("on", x === b));
      f.rooms = +b.dataset.fr; apply();
    });
    budget.addEventListener("input", () => {
      const v = +budget.value;
      f.budget = v >= +budget.max ? Infinity : v;
      $("#fdBudgetOut").textContent = f.budget === Infinity ? "любой суммы" : f.pay === "cash" ? usd(v) : fmt(v) + " сом";
      apply();
    });
    $("#fdSun").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fs]"); if (!b) return;
      $$("[data-fs]", sec).forEach((x) => x.classList.toggle("on", x === b));
      f.sun = b.dataset.fs; apply();
      track("find_sun", { budget: f.sun });
    });
    budget.addEventListener("change", () => track("find_budget", { budget: f.pay + ":" + budget.value }));
    $("#fdHand").addEventListener("change", (e) => { f.hand = e.target.value; apply(); });
    $("#fdArea").addEventListener("change", (e) => { f.area = e.target.value; apply(); });
    $("#fdBlock").addEventListener("change", (e) => { f.block = e.target.value; apply(); });
    $("#fdFloor").addEventListener("change", (e) => { f.floor = e.target.value; apply(); track("find_floor", { budget: f.floor }); });
    $("#fdSort").addEventListener("change", (e) => { f.sort = e.target.value; apply(); });
    $("#fdMore").addEventListener("click", more);
    $("#fdCards").addEventListener("click", (e) => {
      const cmp = e.target.closest("[data-cmp]");
      if (cmp) { e.stopPropagation(); toggleCmp(cmp.dataset.cmp); return; }
      const fav = e.target.closest("[data-fav]");
      if (fav) { e.stopPropagation(); toggleFav(fav.dataset.fav); return; }
      const card = e.target.closest(".card");
      if (card) { track("find_open", { flat: card.dataset.id }); location.hash = `#/kv/${card.dataset.id}`; }
    });
    setBudgetRange();
  }

  // ---------- мои клиенты ----------
  // ---------- заявка ----------
  function bindLead() {
    const f = $("#leadForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const data = { type: "lead", name: f.elements.name.value.trim(), phone: f.elements.phone.value.trim(), flat: f.elements.flat.value, site: siteBase(), ts: new Date().toISOString(),
        src: VIS.src1 || VIS.src, device: [VIS.device, VIS.os].filter(Boolean).join(", "), region: VIS.region,
        consent: f.elements.consent && f.elements.consent.checked ? "да, " + new Date().toLocaleString("ru-RU") : "" };
      if (data.phone.replace(/\D/g, "").length < 9) { toast("Проверьте номер телефона"); return; }
      if (CFG.sheetUrl) fetch(CFG.sheetUrl, { method: "POST", mode: "no-cors", body: JSON.stringify(data) }).catch(() => {});
      else {
        // без таблицы — отправляем заявку прямо в WhatsApp
        const a = state.byId.get(data.flat);
        window.open(waHref(`Здравствуйте! Меня зовут ${data.name}, перезвоните, пожалуйста: ${data.phone}` + (a ? `\nКвартира: ${flatLink(a)}` : "")), "_blank");
      }
      f.reset(); $(".form-ok", f).hidden = false;
    });
  }

  // ---------- мелочи ----------
  let toastTimer;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  // главный экран: живые фото комплекса сменяют друг друга (сначала эмоция)
  // ---------- маршрут от клиента до офиса: только после явного согласия ----------
  const OFFICE = { lat: 40.5135, lon: 72.81461 };
  function kmBetween(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bindRoute() {
    const btn = $("#geoRoute"), dlg = $("#geoConsent"), box = $("#geoBox");
    if (!btn) return;
    const office2gis = "https://2gis.kg/bishkek/geo/70030076431908732/72.814610,40.513500";
    const officeLink = `<div class="geo-links"><a class="btn btn-gold" href="${office2gis}" target="_blank" rel="noopener">Офис в 2ГИС</a></div>`;
    btn.addEventListener("click", () => {
      if (!navigator.geolocation) { box.hidden = false; box.innerHTML = "Ваш браузер не умеет определять местоположение." + officeLink; return; }
      dlg.hidden = false;
      track("geo_ask");
    });
    $("#geoNo").addEventListener("click", () => { dlg.hidden = true; track("geo_decline"); });
    $("#geoYes").addEventListener("click", () => {
      dlg.hidden = true;
      box.hidden = false;
      box.textContent = "Определяем ваше местоположение…";
      navigator.geolocation.getCurrentPosition((pos) => {
        const me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const km = kmBetween(me, OFFICE);
        const from = `${me.lat.toFixed(5)},${me.lon.toFixed(5)}`, to = `${OFFICE.lat},${OFFICE.lon}`;
        const dist = km < 1 ? Math.round(km * 1000) + " м" : km.toFixed(1).replace(".", ",") + " км";
        box.innerHTML = `До офиса <b>${dist}</b>${km < 40 ? ` · примерно ${Math.max(3, Math.round(km * 2.2 + 3))} мин на машине` : ""}
          <div class="geo-links">
            <a class="btn btn-gold" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${from}&destination=${to}&travelmode=driving">Маршрут в Google Картах</a>
            <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://yandex.ru/maps/?rtext=${from}~${to}&rtt=auto">Маршрут в Яндекс Картах</a>
            <a class="btn btn-ghost" target="_blank" rel="noopener" href="${office2gis}">Офис в 2ГИС</a>
          </div>`;
        track("geo_route", { geo: `${me.lat.toFixed(4)},${me.lon.toFixed(4)}`, km: Math.round(km * 10) / 10, consent: "да (маршрут)" });
      }, (err) => {
        box.innerHTML = (err.code === 1 ? "Доступ к местоположению не разрешён — ничего не сохранено." : "Не удалось определить местоположение.") + officeLink;
        track("geo_denied");
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  }

  function bindExtras() {
    bindRoute();
    const big = $("#bigFont");
    let on = false;
    try { on = localStorage.getItem("oc_big") === "1"; } catch (e) { /* ничего */ }
    const apply = () => { document.documentElement.classList.toggle("big", on); big.setAttribute("aria-pressed", on); };
    apply();
    big.addEventListener("click", () => {
      on = !on; apply();
      try { localStorage.setItem("oc_big", on ? "1" : "0"); } catch (e) { /* ничего */ }
      toast(on ? "Крупный шрифт включён" : "Обычный шрифт");
      track("big_font", { budget: on ? 1 : 0 });
    });
    $("#recentList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-open]");
      if (b) location.hash = `#/kv/${b.dataset.open}`;
    });
    // на связи ли менеджер сейчас (время Бишкека, UTC+6)
    const h = (new Date().getUTCHours() + 6) % 24;
    const online = h >= CFG.hours.from && h < CFG.hours.to;
    $$(".hours-status").forEach((el) => {
      el.classList.toggle("off", !online);
      el.textContent = online ? "На связи сейчас" : `Сейчас не на связи — отвечу с ${CFG.hours.from}:00`;
    });
  }

  function chrome() {
    const top = $("#topbar"), tab = $(".tabbar");
    top.classList.add("solid");
    tab.classList.add("show");
    $$("[data-wa='general']").forEach((el) => bindWa(el, null));
  }

  function animations() {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const counts = $$(".count");
    if (!window.gsap || !window.ScrollTrigger || reduce) {
      document.documentElement.classList.remove("js-anim");
      counts.forEach(animateCount); return;
    }
    gsap.registerPlugin(ScrollTrigger);
    // главный экран
    // остальные секции
    ScrollTrigger.batch(".section .reveal", {
      start: "top 88%",
      onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: .8, stagger: .08, ease: "power3.out" })
    });
    $$(".facts .count").forEach((el) => ScrollTrigger.create({ trigger: el, start: "top 90%", once: true, onEnter: () => animateCount(el) }));
    gsap.from(".hot", { scrollTrigger: { trigger: "#genplanScroll", start: "top 75%" }, opacity: 0, duration: .5, stagger: .01, ease: "power1.out", clearProps: "opacity" });
  }

  // ---------- старт ----------
  document.documentElement.classList.add("js-anim");
  window.addEventListener("DOMContentLoaded", async () => {
    if (!LITE) initCommercial();
    try {
      await load();
    } catch (e) {
      $("#flatsPick").innerHTML = `<div class="empty">Не удалось загрузить список квартир. Напишите нам в WhatsApp — пришлём актуальные варианты.</div>`;
      document.documentElement.classList.remove("js-anim");
      renderGenplan();
      chrome(); return;
    }
    state.cmp = state.cmp.slice(0, MAX_CMP);
    await loadBlocksFor(state.cmp);
    state.cmp = state.cmp.filter((id) => state.byId.has(id));
    renderGenplan();
    bindFilters();
    bindFresh();
    bindFind();
    bindSheet();
    bindZoom();
    bindLead();
    bindExtras();
    saveFav();
    chrome();
    saveCmp();
    animations();
    route();
    track("visit", { path: location.hash, visitN: VIS.visitN });
  });
})();
