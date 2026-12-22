// 3D-прогулка по квартире: стены, проёмы и мебель из расчёта по чертежу (tour/<планировка>.json, tools/reno/tour_export.py).
// Ремонт и мебель — пример; вид из окна — примерная визуализация.
(function () {
  "use strict";
  const THREE_URL = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
  const H = 2.8, EYE = 1.58, DIR = "tour/";
  let libP = null, live = null;
  const lib = () => libP || (libP = new Promise((ok, no) => {
    if (window.THREE) return ok();
    const s = document.createElement("script"); s.src = THREE_URL; s.onload = ok;
    s.onerror = () => { libP = null; no(new Error("three")); }; document.head.appendChild(s);
  }));

  async function open(id, title) {
    close();
    const el = document.createElement("div");
    el.className = "tour"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "3D-прогулка по квартире");
    el.innerHTML = `<canvas aria-label="Ведите пальцем, чтобы осмотреться"></canvas>
      <div class="tour-top"><b>${title || ""}</b><button type="button" data-t="close" aria-label="Закрыть">×</button></div>
      <div class="tour-zoom"><button type="button" data-t="in" aria-label="Приблизить">+</button><button type="button" data-t="out" aria-label="Отдалить">−</button></div>
      <p class="tour-hint">Строим квартиру…</p>
      <div class="tour-bar"><div class="tour-main"><button type="button" class="win" data-t="window">🪟 Вид из окна</button><button type="button" data-t="top">⌂ Сверху</button></div><div class="tour-rooms"></div>
      <small>Ремонт, мебель и вид из окна показаны для примера.</small></div>`;
    document.body.appendChild(el);
    const me = live = { el, dead: false };
    el.querySelector('[data-t="close"]').onclick = close;
    history.pushState({ tour: 1 }, "");
    try {
      const [spec] = await Promise.all([fetch(`${DIR}${id}.json`).then((r) => { if (!r.ok) throw 0; return r.json(); }), lib()]);
      if (!me.dead) start(me, spec);
    } catch (e) { console.warn(e); const h = el.querySelector(".tour-hint"); if (h) h.textContent = "Не удалось открыть 3D. Проверьте интернет и попробуйте ещё раз."; }
  }
  function close(fromBack) {
    if (!live) return;
    live.dead = true; cancelAnimationFrame(live.raf); live.stop && live.stop(); live.el.remove(); live = null;
    if (fromBack !== true && history.state && history.state.tour) history.back();
  }
  window.addEventListener("popstate", () => close(true));

  function start(me, S) {
    const T = THREE, el = me.el, canvas = el.querySelector("canvas");
    const R = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.08;
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(68, 1, 0.05, 400);
    const SKY = new T.Color("#8f9bb5"), PAPER = new T.Color("#efe9de");
    let dirty = 30;
    // ---------- материалы ----------
    const TL = new T.TextureLoader();
    const tex = (n, rx, ry) => { const t = TL.load(DIR + n + ".jpg", () => { dirty = 6; }); t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; if (rx) t.repeat.set(rx, ry || rx); t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); return t; };
    const lin = (c) => new T.Color(c).convertSRGBToLinear();   // r128 сам цвета не переводит
    const mat = (c, o) => new T.MeshStandardMaterial(Object.assign({ color: lin(c), roughness: .85, metalness: 0 }, o || {}));
    const M = {
      wood: mat("#ffffff", { map: tex("wood", .25), roughness: .62 }), teal: mat("#ffffff", { map: tex("teal", 1.25), roughness: .35 }), sand: mat("#ffffff", { map: tex("sand", .8), roughness: .7 }),
      walnut: mat("#ffffff", { map: tex("walnut", 1), roughness: .55 }), oak: mat("#a9764a", { roughness: .6 }), dark: mat("#3a2a20"), linen: mat("#e6dccb", { roughness: 1 }), linen2: mat("#d8ccb8", { roughness: 1 }), white: mat("#f7f5f0", { roughness: .5 }),
      cer: mat("#fbfbfa", { roughness: .18 }), chrome: mat("#c9ccce", { roughness: .25, metalness: .7 }), steel: mat("#b9bcbe", { roughness: .35, metalness: .45 }), terra: mat("#c4704a", { roughness: .6 }), cream: mat("#f1e6d2", { roughness: .6 }), black: mat("#17191b", { roughness: .3 }),
      rug: mat("#ffffff", { map: tex("rug"), roughness: 1 }), runner: mat("#ffffff", { map: tex("runner"), roughness: 1 }), quilt: mat("#ffffff", { map: tex("quilt"), roughness: 1 }), kilim: mat("#ffffff", { map: tex("kilim"), roughness: 1 }), pattern: mat("#ffffff", { map: tex("pattern", 2.2, 2.2), roughness: .4 }), hob: mat("#ffffff", { map: tex("hob"), roughness: .2 }),
      straw: mat("#c9a877", { roughness: 1 }), pot: mat("#e9e3da"), leaf: mat("#3f7a3c", { side: T.DoubleSide, roughness: .7 }), leaf2: mat("#5c944a", { side: T.DoubleSide, roughness: .7 }), cap: new T.MeshBasicMaterial({ color: lin("#4b4c4e"), side: T.DoubleSide }),
      ceil: mat("#fbf8f2", { shadowSide: T.DoubleSide }), glow: new T.MeshBasicMaterial({ color: lin("#ffe9bf") }), jamb: mat("#f4efe6", { side: T.DoubleSide })
    };
    const wallC = { living: "#f0dcc6", studio: "#f0dcc6", bed: "#efe2d0", kitchen: "#f3dfc8", hall: "#f2e7d8", bath: "#dfeeea", wc: "#dfeeea", balcony: "#efe9df", terrace: "#efe9df", ward: "#f2e7d8" };
    const world = new T.Group(), roofs = [], floors = []; scene.add(world);
    const put = (g, m, p, shadow) => { const o = new T.Mesh(g, m); (p || world).add(o); if (shadow !== false) o.castShadow = true; o.receiveShadow = true; return o; };
    // ---------- пол, потолок, стены ----------
    const flat = (pts, y, m, up, uvK) => {
      const sh = new T.Shape(pts.map((p) => new T.Vector2(p[0], -p[1]))), g = new T.ShapeGeometry(sh);
      g.rotateX(-Math.PI / 2);
      const a = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < a.count; i++) u.setXY(i, a.getX(i), a.getZ(i));
      if (!up) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } g.computeVertexNormals(); }
      const o = new T.Mesh(g, m); o.position.y = y; o.receiveShadow = true; world.add(o); return o;
    };
    S.rooms.forEach((r, i) => {
      const wet = r.t === "bath" || r.t === "wc", out = r.t === "balcony" || r.t === "terrace";
      const f = flat(r.p, 0, wet ? M.teal : out ? M.sand : M.wood, true); f.userData.room = i; floors.push(f);
      if (r.t !== "terrace") { const c = flat(r.p, H, M.ceil, false); c.castShadow = true; roofs.push(c); }
    });
    // стены: светлее в середине, чуть темнее у пола и потолка
    const byC = {};
    const accent = new Set();
    S.rooms.forEach((r, i) => { if (r.t !== "living" && r.t !== "studio") return; let b = null; S.panels.forEach((p, k) => { if (p[0] !== i || p[5] !== 0 || p[6] !== H) return; const l = Math.hypot(p[3] - p[1], p[4] - p[2]); if (!b || l > b[0]) b = [l, k]; }); if (b) accent.add(b[1]); });
    S.panels.forEach((p, k) => { const c = accent.has(k) ? "#cf7f5b" : wallC[S.rooms[p[0]].t] || "#f2e7d8"; (byC[c] = byC[c] || []).push(p); });
    Object.entries(byC).forEach(([c, list]) => {
      const pos = [], nor = [], col = [], idx = []; let v = 0; const base = new T.Color(c).convertSRGBToLinear();
      const sh = (y) => (y < .01 ? .72 : y < .3 ? .72 + (y / .3) * .28 : y > H - .4 ? 1 - ((y - H + .4) / .4) * .16 : 1);
      list.forEach(([, x1, z1, x2, z2, y0, y1]) => {
        const l = Math.hypot(x2 - x1, z2 - z1) || 1, nx = -(z2 - z1) / l, nz = (x2 - x1) / l;
        const ys = [y0, .3, H - .4, y1].filter((y, i) => i === 0 || i === 3 || (y > y0 && y < y1));
        ys.forEach((y) => { [[x1, z1], [x2, z2]].forEach(([x, z]) => { pos.push(x, y, z); nor.push(nx, 0, nz); const s = sh(y); col.push(base.r * s, base.g * s, base.b * s); }); });
        for (let i = 0; i < ys.length - 1; i++) { const a = v + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        v += ys.length * 2;
      });
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("color", new T.Float32BufferAttribute(col, 3)); g.setIndex(idx);
      // лицевая сторона — внутрь комнаты: снаружи и сверху стена не заслоняет комнату
      const a = new T.Vector3(...pos.slice(0, 3)), b = new T.Vector3().fromArray(pos, idx[1] * 3), c3 = new T.Vector3().fromArray(pos, idx[2] * 3), n = b.sub(a).cross(c3.sub(a));
      if (n.dot(new T.Vector3(nor[0], 0, nor[2])) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; } g.setIndex(idx); }
      put(g, mat("#ffffff", { vertexColors: true, roughness: .95, shadowSide: T.DoubleSide }));
    });
    // плинтус и мягкая тень вдоль стен
    const grad = (() => { const c = document.createElement("canvas"); c.width = 4; c.height = 64; const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, "rgba(40,22,10,.42)"); g.addColorStop(1, "rgba(40,22,10,0)"); x.fillStyle = g; x.fillRect(0, 0, 4, 64); return new T.CanvasTexture(c); })();
    const aoM = new T.MeshBasicMaterial({ map: grad, transparent: true, depthWrite: false });
    S.panels.forEach(([, x1, z1, x2, z2, y0]) => {
      if (y0 > 0) return; const l = Math.hypot(x2 - x1, z2 - z1); if (l < .08) return; const ang = -Math.atan2(z2 - z1, x2 - x1), nx = -(z2 - z1) / l, nz = (x2 - x1) / l, mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
      const b = put(new T.BoxGeometry(l, .07, .014), M.white, world, false); b.position.set(mx + nx * .007, .035, mz + nz * .007); b.rotation.y = ang;
      const g = new T.PlaneGeometry(l, .4); g.rotateX(-Math.PI / 2); const q = new T.Mesh(g, aoM); q.position.set(mx + nx * .2, .004, mz + nz * .2); q.rotation.y = ang; q.renderOrder = 1; world.add(q);
    });
    S.cap.forEach(([ex, holes]) => {
      const s = new T.Shape(ex.map((p) => new T.Vector2(p[0], -p[1]))); holes.forEach((h) => s.holes.push(new T.Path(h.map((p) => new T.Vector2(p[0], -p[1])))));
      const g = new T.ShapeGeometry(s); g.rotateX(-Math.PI / 2); const o = new T.Mesh(g, M.cap); o.position.y = H + .01; world.add(o); roofs.push(Object.assign(o, { keep: true }));
    });
    const quad = (a, b, c, d, m) => { const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.setAttribute("uv", new T.Float32BufferAttribute([a, b, c, a, c, d].flatMap((p) => [p[0], p[2]]), 2)); g.computeVertexNormals(); return put(g, m); };
    const P3 = (p, y) => [p[0], y, p[1]];
    // откосы: соединяем проём с двух сторон стены
    const reveal = (s1, s2, y0, y1, fl) => {
      let [a, b] = s1, [c, d] = s2; if (Math.hypot(a[0] - c[0], a[1] - c[1]) > Math.hypot(a[0] - d[0], a[1] - d[1])) [c, d] = [d, c];
      quad(P3(a, y0), P3(c, y0), P3(c, y1), P3(a, y1), M.jamb); quad(P3(b, y0), P3(d, y0), P3(d, y1), P3(b, y1), M.jamb); quad(P3(a, y1), P3(b, y1), P3(d, y1), P3(c, y1), M.jamb);
      const f = quad(P3(a, y0 + .001), P3(b, y0 + .001), P3(d, y0 + .001), P3(c, y0 + .001), fl || M.jamb); if (fl) { f.material = f.material.clone(); f.material.side = T.DoubleSide; f.castShadow = false; }
    };
    const bar = (a, b, y0, y1, th, m) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), o = put(new T.BoxGeometry(l, y1 - y0, th), m); o.position.set((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2); o.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); return o; };
    S.doors.forEach((d) => {
      const h = d.h, c = d.c, v = [(c[0] - h[0]) / d.r, (c[1] - h[1]) / d.r], n = [-v[1], v[0]], side = Math.sign((d.o[0] - h[0]) * n[0] + (d.o[1] - h[1]) * n[1]) || 1, ent = d.ab.includes(null);
      if (d.s.length > 1) reveal(d.s[0], d.s[1], 0, 2.1, M.wood);
      const ang = ent ? 0 : 1.48 * side, dir = [v[0] * Math.cos(ang) - v[1] * Math.sin(ang), v[0] * Math.sin(ang) + v[1] * Math.cos(ang)], e = [h[0] + dir[0] * d.r, h[1] + dir[1] * d.r];
      if (ent && d.s[0]) { bar(d.s[0][0], d.s[0][1], .01, 2.1, .05, M.walnut); return; }
      bar(h, e, .01, 2.08, .045, ent ? M.walnut : M.white);
      const k = [h[0] + dir[0] * (d.r - .08), h[1] + dir[1] * (d.r - .08)], kn = put(new T.SphereGeometry(.028, 10, 8), M.chrome); kn.position.set(k[0], 1, k[1]); kn.scale.set(1.6, 1, 2.6);
    });
    S.win.forEach((w) => {
      const [z0, z1] = [w.z[0] - .03, w.z[1]], o = [w.n[0] * -.02, w.n[1] * -.02], a = [w.a[0] + o[0], w.a[1] + o[1]], b = [w.b[0] + o[0], w.b[1] + o[1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      bar(a, b, z0, z0 + .06, .07, M.white); bar(a, b, z1 - .06, z1, .07, M.white);
      const k = Math.max(1, Math.round(l / 1.15)); w.k = k; w.m = []; for (let i = 0; i <= k; i++) { const t = Math.min(1 - .025 / l, Math.max(.025 / l, i / k)), o_ = bar(at(t - .025 / l), at(t + .025 / l), z0, z1, .06, M.white); if (i && i < k) w.m.push(o_); }
      const s = w.s.find((x) => x[0] === w.r); if (s) { const p = [s[1], s[2]]; reveal(p, [a, b], z0, z1); const q = bar(p[0], p[1], z0 - .035, z0 + .005, .34, M.white); q.position.x += w.n[0] * -.06; q.position.z += w.n[1] * -.06; }
      if (S.rooms[w.r].t !== "balcony") curtains(s ? [s[1], s[2]] : [a, b], w.n);
    });
    function curtains(p, n) {
      const [a, b] = p, l = Math.hypot(b[0] - a[0], b[1] - a[1]), v = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      if (l < 1.1) return;
      [[-.32, .12], [l - .12, l + .32]].forEach(([s, e]) => {
        const g = new T.PlaneGeometry(e - s, 2.5, 26, 1), q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, Math.sin(q.getX(i) * 62) * .028);
        g.computeVertexNormals(); const c = put(g, mat("#b5533a", { side: T.DoubleSide, roughness: 1 })), m = (s + e) / 2; c.position.set(a[0] + v[0] * m + n[0] * .1, 1.32, a[1] + v[1] * m + n[1] * .1); c.rotation.y = -Math.atan2(v[1], v[0]);
      });
      const r = put(new T.CylinderGeometry(.012, .012, l + .8, 8), M.dark); r.rotation.z = Math.PI / 2; const h = new T.Group(); h.add(r); h.position.set((a[0] + b[0]) / 2 + n[0] * .1, 2.59, (a[1] + b[1]) / 2 + n[1] * .1); h.rotation.y = -Math.atan2(v[1], v[0]); world.add(h);
    }
    // ---------- мебель ----------
    const rb = (w, h, d, r) => { // коробка со скруглёнными краями
      r = Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001); const s = new T.Shape(), x = w / 2 - r, y = h / 2 - r;
      s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
      const g = new T.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 3, curveSegments: 3 }); g.translate(0, 0, -(d - 2 * r) / 2); return g;
    };
    const soft = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), im = x.createImageData(64, 64); for (let i = 0; i < 4096; i++) { const u = Math.min(i % 64, 63 - i % 64) / 14, w = Math.min(i >> 6, 63 - (i >> 6)) / 14, a = Math.min(1, u) * Math.min(1, w); im.data.set([30, 16, 8, a * a * (3 - 2 * a) * 130], i * 4); } x.putImageData(im, 0, 0); return new T.CanvasTexture(c); })();
    const softM = new T.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false });
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const solids = [];
    S.items.forEach(([nm, x, z, a, w, d, flip]) => {
      const G = new T.Group(); G.position.set(x, 0, z); G.rotation.y = -a; world.add(G);
      const B = (bw, bh, bd, m, px, py, pz, r) => { const o = put(r ? rb(bw, bh, bd, r) : new T.BoxGeometry(bw, bh, bd), m, G); o.position.set(px || 0, (py || 0) + bh / 2, pz || 0); return o; };
      const C = (r1, r2, h, m, px, py, pz, s) => { const o = put(new T.CylinderGeometry(r1, r2, h, s || 18), m, G); o.position.set(px || 0, (py || 0) + h / 2, pz || 0); return o; };
      const rugPlane = (m, h) => { const g = new T.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); const o = put(g, m, G, false); o.position.y = h; };
      const shade = (k) => { const g = new T.PlaneGeometry(w * k + .1, d * k + .1); g.rotateX(-Math.PI / 2); const o = new T.Mesh(g, softM); o.position.y = .016; o.renderOrder = 2; G.add(o); };
      const legs = (lw, ld, h, m, t) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => B(t || .05, h, t || .05, m, i * lw / 2, 0, j * ld / 2));
      const uvb = (g, k) => { g.computeBoundingBox(); const b = g.boundingBox, p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p[k](i) - b.min[k.slice(3).toLowerCase()]) / (b.max[k.slice(3).toLowerCase()] - b.min[k.slice(3).toLowerCase()])); return g; };
      const cushion = (px, py, pz, rx, ry, rz, s) => { const o = put(uvb(rb(s || .44, s || .44, .15, .07), "getY"), M.kilim, G); o.position.set(px, py, pz); o.rotation.set(rx, ry, rz); };
      const chair = (px, pz, ry) => { const c = new T.Group(); c.position.set(px, 0, pz); c.rotation.y = ry; G.add(c); const b = (bw, bh, bd, m, ax, ay, az) => { const o = put(new T.BoxGeometry(bw, bh, bd), m, c); o.position.set(ax, ay + bh / 2, az); }; b(.42, .04, .42, M.straw, 0, .43, 0); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => b(.035, j < 0 ? .86 : .43, .035, M.oak, i * .19, 0, j * .19)); b(.4, .1, .025, M.oak, 0, .72, -.19); b(.4, .06, .025, M.oak, 0, .56, -.19); };
      const plant = (px, py, pz, s, n) => { C(.15 * s, .11 * s, .26 * s, M.pot, px, py, pz); C(.13 * s, .13 * s, .02, M.dark, px, py + .25 * s, pz); for (let i = 0; i < n; i++) { const len = (.35 + rnd() * .5) * s, g = new T.PlaneGeometry(.13 * s, len, 2, 5), q = g.attributes.position; for (let k = 0; k < q.count; k++) { const t = (q.getY(k) + len / 2) / len; q.setX(k, q.getX(k) * Math.sin(Math.PI * Math.min(.97, .1 + t * .9)) * 1.5); q.setZ(k, t * t * len * .7 + Math.abs(q.getX(k)) * .35); q.setY(k, t * len); } g.computeVertexNormals(); const o = put(g, i % 3 ? M.leaf : M.leaf2, G); o.position.set(px, py + .24 * s, pz); o.rotation.order = "YXZ"; o.rotation.y = i * 2.4; o.rotation.x = .1 + rnd() * .55; } };
      const fronts = (bw, bh, y, zf, m, n, hm) => { for (let i = 0; i < n; i++) { const fw = bw / n; B(fw - .012, bh - .02, .018, m, -bw / 2 + fw * (i + .5), y + .01, zf); B(.012, .16, .02, hm || M.dark, -bw / 2 + fw * (i + .5) + (i % 2 ? -1 : 1) * (fw / 2 - .05), y + bh / 2 - .08, zf + .015); } };
      if (!["rug", "runner", "mat", "tv", "lamp"].includes(nm)) { solids.push([x, z, a, w, d]); shade(1); }
      if (nm === "rug") rugPlane(M.rug, .012);
      else if (nm === "runner") { const g = new T.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); const o = put(g, M.runner, G, false); o.position.y = .011; }
      else if (nm === "mat") rugPlane(M.straw, .01);
      else if (nm === "sofa") {
        const s = flip ? -1 : 1, D = .95, z0 = -d / 2;
        B(w, .28, D, M.linen, 0, .1, z0 + D / 2, .05); B(w, .5, .24, M.linen, 0, .34, z0 + .12, .09); B(.2, .3, D, M.linen, -s * (w / 2 - .1), .3, z0 + D / 2, .08);
        B(.2, .3, D, M.linen, s * (w / 2 - .1), .3, z0 + D / 2, .08);
        const cw = .85; B(cw, .28, d - D + .1, M.linen, s * (w / 2 - cw / 2), .1, z0 + D + (d - D) / 2 - .05, .05); B(cw - .12, .15, d - .28, M.linen2, s * (w / 2 - cw / 2 - .1), .37, z0 + .24 + (d - .28) / 2, .06);
        const rest = w - cw - .2; [0, 1].forEach((i) => B(rest / 2 - .01, .15, D - .26, M.linen2, -s * (w / 2 - .2 - rest / 4 - i * rest / 2), .37, z0 + .24 + (D - .26) / 2, .06));
        for (let i = 0; i < 3; i++) B((w - .44) / 3 - .02, .38, .18, M.linen2, -(w - .44) / 2 + (w - .44) / 3 * (i + .5), .5, z0 + .32, .08);
        cushion(-w / 2 + .42, .74, z0 + .47, -.3, .25, .1); cushion(-w / 2 + .8, .72, z0 + .5, -.32, -.1, -.12); cushion(w / 2 - .42, .74, z0 + .47, -.3, -.25, -.1); cushion(w / 2 - .82, .72, z0 + .5, -.32, .1, .12);
      } else if (nm === "chair_arm") { // в плане кресло смотрит вдоль −x/+x
        const A = new T.Group(); G.add(A); const b = (bw, bh, bd, m, px, py, pz, r) => { const o = put(rb(bw, bh, bd, r), m, A); o.position.set(px, py + bh / 2, pz); }; b(.74, .18, .72, M.linen, 0, .24, 0, .06); b(.2, .56, .74, M.linen, -.3, .36, 0, .08); b(.6, .24, .1, M.oak, .02, .36, -.36, .03); b(.6, .24, .1, M.oak, .02, .36, .36, .03); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => { const o = put(new T.BoxGeometry(.05, .26, .05), M.oak, A); o.position.set(i * .3, .13, j * .32); }); const k = put(rb(.4, .4, .14, .06), M.kilim, A); k.position.set(-.13, .64, 0); k.rotation.set(0, Math.PI / 2, .25);
      } else if (nm === "coffee") { B(w, .05, d, M.walnut, 0, .36, 0); B(w - .1, .03, d - .1, M.oak, 0, .14, 0); legs(w - .1, d - .1, .36, M.oak, .06); C(.09, .07, .1, M.white, .22, .41, .05); B(.24, .03, .18, M.cream, -.2, .41, 0); C(.035, .03, .07, M.cer, .02, .41, .14); }
      else if (nm === "cabinet") {
        const tall = d > .45, h = tall ? 2.25 : .5; B(w, h, d - .03, M.walnut, 0, tall ? 0 : .12, -.015); if (!tall) legs(w - .1, d - .1, .12, M.dark, .04);
        fronts(w, h, tall ? 0 : .12, d / 2 - .02, tall ? M.oak : M.oak, Math.max(2, Math.round(w / .55)));
      } else if (nm === "tv") { B(w, .66, .035, M.black, 0, .72, 0); B(.3, .02, .18, M.black, 0, .62, 0); B(.05, .1, .03, M.black, 0, .63, 0); }
      else if (nm === "dresser") { B(w, .75, d - .03, M.walnut, 0, .1, -.015); legs(w - .1, d - .1, .1, M.dark, .04); fronts(w, .36, .12, d / 2 - .02, M.oak, 3); fronts(w, .34, .49, d / 2 - .02, M.oak, 3); plant(-w / 2 + .2, .85, 0, .55, 16); C(.06, .08, .2, M.cer, .1, .85, 0); B(.26, .06, .2, M.cream, w / 2 - .25, .85, 0); }
      else if (nm === "lamp") { C(.13, .13, .02, M.dark); C(.012, .012, 1.4, M.dark, 0, .02); const o = C(.14, .2, .26, M.glow, 0, 1.36); o.castShadow = false; }
      else if (nm.startsWith("plant") || nm === "bplant") plant(0, 0, 0, nm === "bplant" ? .85 : 1.05, 30);
      else if (nm === "dining" || nm === "table2") {
        if (nm === "dining") { const tx = .28; B(1.35, .045, .8, M.walnut, tx - .02, .72, 0); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => B(.06, .72, .06, M.oak, tx - .02 + i * .6, 0, j * .33)); chair(-.05, -.6, 0); chair(.55, -.6, 0); chair(-.05, .6, Math.PI); chair(.55, .6, Math.PI); chair(-.72, 0, Math.PI / 2); C(.06, .05, .15, M.cer, tx, .765, 0); for (let i = 0; i < 9; i++) { const o = put(new T.SphereGeometry(.035, 6, 5), i % 2 ? M.leaf : M.leaf2, G); o.position.set(tx + (rnd() - .5) * .22, .98 + rnd() * .14, (rnd() - .5) * .22); } }
        else { B(w, .04, .5, M.walnut, 0, .73, -d / 2 + .25); legs(w - .1, .4, .73, M.oak); chair(-.35, .1, Math.PI); chair(.35, .1, Math.PI); }
      } else if (nm === "bed") {
        const z0 = -d / 2; B(w, .26, d - .06, M.walnut, 0, .06, .02); B(w, 1.02, .08, M.walnut, 0, .06, z0 + .04); B(w - .06, .22, d - .16, M.white, 0, .3, .03, .07); uvb(B(w + .02, .13, d * .62, M.quilt, 0, .45, d / 2 - d * .31 - .01, .05).geometry, "getZ"); B(w, .1, .34, M.linen, 0, .47, z0 + d * .36, .045);
        [-1, 1].forEach((i) => { const o = put(rb(w / 2 - .12, .16, .42, .075), M.white, G); o.position.set(i * w / 4, .62, z0 + .34); o.rotation.x = .35; cushion(i * w / 4, .76, z0 + .5, -.55, 0, i * .05, .46); }); cushion(0, .7, z0 + .68, -.7, 0, 0, .36);
      } else if (nm.startsWith("night")) { B(w, .42, d, M.walnut, 0, .08, 0); legs(w - .08, d - .08, .08, M.dark, .035); fronts(w, .2, .28, d / 2 + .005, M.oak, 1); C(.05, .07, .14, M.cer, 0, .5, 0); const o = C(.09, .13, .17, M.glow, 0, .64, 0); o.castShadow = false; }
      else if (nm === "shoes") { B(w, .9, d, M.walnut); fronts(w, .88, .01, d / 2 + .004, M.oak, 2); const m = B(w * .7, .9, .02, M.chrome, 0, 1.15, -d / 2 + .02); m.castShadow = false; }
      else if (nm === "counter") {
        const fr = w >= 2.4 ? .66 : 0, cw = w - fr, cx = fr / 2, z0 = -d / 2;
        if (fr) { B(.62, 1.95, .62, M.steel, -w / 2 + .33, .02, 0, .02); B(.02, .5, .03, M.chrome, -w / 2 + .58, .95, .33); }
        const gb = new T.Group(); G.add(gb); B(cw, .1, d - .1, M.dark, cx, 0, -.03); B(cw, .76, d - .04, M.cream, cx, .1, -.02); const n = Math.max(2, Math.round(cw / .55)); for (let i = 0; i < n; i++) { const f = cw / n, X = cx - cw / 2 + f * (i + .5); B(f - .012, .73, .018, M.terra, X, .115, d / 2 - .03); B(f * .5, .012, .02, M.dark, X, .78, d / 2 - .015); }
        B(cw, .035, d + .02, M.walnut, cx, .86, .01); const sp = put(new T.PlaneGeometry(cw, .56), M.pattern.clone(), G, false); sp.material.map = M.pattern.map.clone(); sp.material.map.needsUpdate = true; sp.material.map.repeat.set(cw * 1.9, .56 * 2.4); M.pattern.map.image || TL.load(DIR + "pattern.jpg", (t) => { sp.material.map.image = t.image; sp.material.map.needsUpdate = true; dirty = 4; }); sp.position.set(cx, 1.18, z0 + .008);
        B(cw, .66, .34, M.cream, cx, 1.48, z0 + .17); for (let i = 0; i < n; i++) { const f = cw / n; B(f - .012, .64, .016, M.cream, cx - cw / 2 + f * (i + .5), 1.49, z0 + .348); }
        const xs = cx - cw / 2 + cw * .28, xh = cx - cw / 2 + cw * .72; B(.5, .012, .4, M.steel, xs, .893, 0); B(.42, .01, .32, M.black, xs, .9, 0); C(.012, .012, .26, M.chrome, xs, .9, -.2); const sp2 = B(.02, .02, .18, M.chrome, xs, 1.15, -.12); sp2.castShadow = false;
        const hb = new T.PlaneGeometry(.58, .5); hb.rotateX(-Math.PI / 2); const ho = put(hb, M.hob, G, false); ho.position.set(xh, .899, .02);
      } else if (nm === "bath") { B(w, .56, d, M.cer, 0, 0, 0, .06); const g = put(rb(w - .16, .02, d - .16, .009), mat("#dfe6e6", { roughness: .2 }), G); g.position.y = .565; C(.012, .012, .22, M.chrome, -w / 2 + .1, .56, 0); B(.14, .02, .02, M.chrome, -w / 2 + .16, .76, 0); }
      else if (nm === "toilet") { B(.38, .42, .17, M.cer, 0, .38, -d / 2 + .1, .04); B(.26, .36, .42, M.cer, 0, 0, .02, .06); const o = C(.2, .16, .07, M.cer, 0, .36, .1, 26); o.scale.z = 1.25; }
      else if (nm === "sink" || nm === "vanity") { if (nm === "vanity") { B(w, .5, d, M.walnut, 0, .3, 0); fronts(w, .48, .31, d / 2 + .004, M.oak, 2); } else C(.07, .09, .74, M.cer, 0, 0, -.03); B(w - .04, .12, d, M.cer, 0, .78, 0, .04); const b = B(w - .2, .01, d - .2, mat("#dde4e4", { roughness: .2 }), 0, .895, .02); b.castShadow = false; C(.012, .012, .15, M.chrome, 0, .9, -d / 2 + .08); B(.02, .02, .12, M.chrome, 0, 1.04, -d / 2 + .13); const m = B(w - .06, .8, .02, mat("#cfdadd", { roughness: .08, metalness: .55 }), 0, 1.2, -d / 2 + .02); m.castShadow = false; }
      else if (nm === "washer") { B(.6, .85, .58, M.white, 0, 0, 0, .02); const o = put(new T.TorusGeometry(.17, .025, 10, 28), M.chrome, G); o.position.set(0, .45, .3); const k = put(new T.CircleGeometry(.16, 24), M.black, G, false); k.position.set(0, .45, .296); B(.5, .08, .01, M.steel, 0, .74, .293); }
      else if (nm === "bchair") { B(.5, .04, .48, M.oak, 0, .42, 0); B(.5, .5, .04, M.oak, 0, .46, -.24); legs(.44, .42, .42, M.oak, .035); }
      else if (nm === "btable") { C(.26, .26, .03, M.oak, 0, .62, 0, 26); C(.025, .025, .62, M.dark); C(.17, .17, .02, M.dark); }
    });
    // люстры
    S.rooms.forEach((r) => { if (r.t === "balcony" || r.t === "terrace") return; const c = put(new T.CylinderGeometry(.008, .008, .35, 6), M.dark, world, false); c.position.set(r.c[0], H - .175, r.c[1]); const o = put(new T.SphereGeometry(r.a > 12 ? .16 : .1, 20, 14), M.glow, world, false); o.position.set(r.c[0], H - .42, r.c[1]); roofs.push(c, o); });
    // ---------- свет и вид за окном ----------
    const O = S.out, side = [-O[1], O[0]];
    scene.add(new T.HemisphereLight("#fff3e2", "#b98a62", .74), new T.AmbientLight("#ffe8d0", .17));
    const sun = new T.DirectionalLight("#ffb066", 2.2); sun.position.set(O[0] * 20 + side[0] * 7, 9.5, O[1] * 20 + side[1] * 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 50 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun, sun.target);
    const outside = new T.Group(); scene.add(outside);
    { const Rr = 90, k = 4.05, th = Math.atan2(O[0], O[1]), hh = 2 * Math.PI * Rr / k * .75, t = TL.load(DIR + S.view, () => { dirty = 6; }); t.encoding = T.sRGBEncoding; t.wrapS = T.MirroredRepeatWrapping; t.repeat.x = -k; t.offset.x = .5 + k * th / (2 * Math.PI);
      const o = new T.Mesh(new T.CylinderGeometry(Rr, Rr, hh, 96, 1, true), new T.MeshBasicMaterial({ map: t, side: T.BackSide, toneMapped: false })); o.position.y = EYE + .37 * hh - hh / 2; outside.add(o); }
    // ---------- камера ----------
    const st = { mode: "walk", x: 0, z: 0, yaw: 0, pitch: -.06, fov: 72, th: .5, ph: .72, r: 16, cx: 0, cz: 0 }, vel = { yaw: 0, pitch: 0 };
    let anim = null, room = 0;
    const box = new T.Box3().setFromObject(world), ctr = box.getCenter(new T.Vector3());
    const fit = () => { const s = box.getSize(new T.Vector3()), as = cam.aspect; return Math.max(s.z * 1.25, s.x * 1.18 / Math.min(1, as)) / (2 * Math.tan(22 * Math.PI / 180)) + 1; };
    const place = () => {
      if (st.mode === "walk") {
        cam.fov = st.fov * (cam.aspect > 1 ? .82 : 1); cam.position.set(st.x, EYE, st.z);
        cam.lookAt(st.x + Math.sin(st.yaw) * Math.cos(st.pitch), EYE + Math.sin(st.pitch), st.z + Math.cos(st.yaw) * Math.cos(st.pitch));
      } else {
        cam.fov = 44; const c = new T.Vector3(ctr.x + st.cx, .6, ctr.z + st.cz);
        cam.position.set(c.x + Math.sin(st.th) * Math.sin(st.ph) * st.r, c.y + Math.cos(st.ph) * st.r, c.z + Math.cos(st.th) * Math.sin(st.ph) * st.r); cam.lookAt(c);
      }
      cam.updateProjectionMatrix();
    };
    const setMode = (m) => {
      st.mode = m; const top = m === "top"; outside.visible = !top; scene.background = top ? PAPER : SKY;
      roofs.forEach((o) => { if (!o.keep) o.visible = !top; }); R.shadowMap.needsUpdate = true; dirty = 4;
      el.querySelector('[data-t="top"]').classList.toggle("on", top);
      if (top) { anim = null; st.r = fit(); st.th = Math.atan2(-O[0], -O[1]) + .35; st.ph = .55; st.cx = st.cz = 0; hint("Крутите пальцем. Коснитесь комнаты, чтобы войти."); }
    };
    // ---------- переходы ----------
    const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
    const roomAt = (x, z) => S.rooms.findIndex((r) => inPoly(x, z, r.p));
    const edgeD = (x, z, p) => { let m = 9; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, az] = p[j], [bx, bz] = p[i], l = (bx - ax) ** 2 + (bz - az) ** 2 || 1e-6, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)); m = Math.min(m, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az))); } return m; };
    const blocked = (x, z, g) => solids.some(([sx, sz, a, w, d]) => { const dx = x - sx, dz = z - sz, u = dx * Math.cos(a) + dz * Math.sin(a), v = -dx * Math.sin(a) + dz * Math.cos(a); return Math.abs(u) < w / 2 + g && Math.abs(v) < d / 2 + g; });
    const freeNear = (x, z, i, wide) => { let b = null; const p = S.rooms[i].p, xs = p.map((q) => q[0]), zs = p.map((q) => q[1]); for (const g of wide ? [.45, .3, .15, 0] : [.22, .1, 0]) { for (let X = Math.min(...xs); X <= Math.max(...xs); X += .1) for (let Z = Math.min(...zs); Z <= Math.max(...zs); Z += .1) { if (!inPoly(X, Z, p) || edgeD(X, Z, p) < .3 || blocked(X, Z, g)) continue; const d = Math.hypot(X - x, Z - z); if (!b || d < b[0]) b = [d, X, Z]; } if (b) return [b[1], b[2]]; } return [x, z]; };
    const nav = S.doors.filter((d) => !d.ab.includes(null)).map((d) => ({ ab: d.ab, m: [(d.h[0] + d.c[0]) / 2, (d.h[1] + d.c[1]) / 2] }));
    const route = (a, b) => { const q = [[a, []]], seen = new Set([a]); while (q.length) { const [r, w] = q.shift(); if (r === b) return w; nav.forEach((n) => { if (!n.ab.includes(r)) return; const o = n.ab[0] === r ? n.ab[1] : n.ab[0]; if (!seen.has(o)) { seen.add(o); q.push([o, [...w, n.m]]); } }); } return null; };
    const nearA = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d; };
    const go = (x, z, i, look, fov) => {
      if (st.mode === "top") { setMode("walk"); st.x = x; st.z = z; room = i; if (look) { st.yaw = look[0]; st.pitch = look[1]; } st.fov = fov || 72; mark(); hint(""); dirty = 4; return; }
      const from = room, w = from === i ? [] : route(from, i), pts = [[st.x, st.z], ...(w || []), [x, z]], seg = [0]; for (let k = 1; k < pts.length; k++) seg.push(seg[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      const L = seg[seg.length - 1]; vel.yaw = vel.pitch = 0;
      anim = { t: 0, T: Math.min(3.6, .55 + L * .32), pts, seg, L, y0: st.yaw, p0: st.pitch, look, f0: st.fov, f1: fov || Math.max(66, st.fov), multi: pts.length > 2, jump: w === null }; room = i; mark();
      if (w === null) { anim = null; st.x = x; st.z = z; if (look) { st.yaw = look[0]; st.pitch = look[1]; } dirty = 4; }
    };
    // самая просторная точка комнаты: подальше от мебели, с длинным взглядом
    const clear = (x, z) => solids.reduce((m, [sx, sz, a, w, dd]) => { const dx = x - sx, dz = z - sz, u = Math.max(0, Math.abs(dx * Math.cos(a) + dz * Math.sin(a)) - w / 2), v = Math.max(0, Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)) - dd / 2); return Math.min(m, Math.hypot(u, v)); }, 1);
    const openSpot = (r, i, score) => {
      let best = null; const xs = r.p.map((q) => q[0]), zs = r.p.map((q) => q[1]);
      for (let X = Math.min(...xs); X <= Math.max(...xs); X += .1) for (let Z = Math.min(...zs); Z <= Math.max(...zs); Z += .1) { if (!inPoly(X, Z, r.p) || edgeD(X, Z, r.p) < .18) continue; const c = clear(X, Z); if (c < .05) continue; const s = Math.min(c, .6) * 2.2 + score(X, Z); if (!best || s > best[0]) best = [s, X, Z]; }
      return best ? [best[1], best[2]] : freeNear(r.c[0], r.c[1], i);
    };
    const pick = (i) => { // откуда комната смотрится лучше: напротив окна, лицом к нему
      const r = S.rooms[i], w = S.win.filter((q) => q.r === i); let t, l;
      if (w.length) { const m = w.reduce((a, q) => [a[0] + (q.a[0] + q.b[0]) / 2 / w.length, a[1] + (q.a[1] + q.b[1]) / 2 / w.length], [0, 0]), far = r.p.reduce((b, p) => { const d = (p[0] - m[0]) * w[0].n[0] + (p[1] - m[1]) * w[0].n[1]; return d > b ? d : b; }, 0); t = openSpot(r, i, (X, Z) => Math.min(far, (X - m[0]) * w[0].n[0] + (Z - m[1]) * w[0].n[1]) * .75 - Math.abs((X - m[0]) * w[0].n[1] - (Z - m[1]) * w[0].n[0]) * .25); l = [Math.atan2(m[0] - t[0], m[1] - t[1]), -.1]; }
      else { // комната без окон
        t = openSpot(r, i, (X, Z) => Math.max(...r.p.map((q) => Math.hypot(q[0] - X, q[1] - Z))) * .8);
        let b = [0, 0]; r.p.forEach((p) => { const q = Math.hypot(p[0] - t[0], p[1] - t[1]); if (q > b[0]) b = [q, Math.atan2(p[0] - t[0], p[1] - t[1])]; }); l = [b[1], r.a < 8 ? -.42 : -.12]; }
      return [t, l, r.a < 8 ? 84 : 72];
    };
    const goRoom = (i) => { const [t, l, f] = pick(i); go(t[0], t[1], i, l, f || 72); };
    const goWindow = () => {
      let i = room; if (st.mode === "top" || !S.win.some((w) => w.r === i)) i = S.win.some((w) => w.r === 0) ? 0 : S.win[0].r;
      const ws = S.win.filter((w) => w.r === i), w = ws.reduce((b, q) => { const l = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]); return !b || l > b[0] ? [l, q] : b; }, null)[1], q = Math.floor((w.k - 1) / 2 + .5) / w.k + .5 / w.k, qq = w.k % 2 ? .5 : q - (q > .5 ? 1 / w.k : 0), m = [w.a[0] + (w.b[0] - w.a[0]) * qq, w.a[1] + (w.b[1] - w.a[1]) * qq];
      go(m[0] + w.n[0] * .3, m[1] + w.n[1] * .3, i, [Math.atan2(-w.n[0], -w.n[1]), -.1], 66); hint("Ведите пальцем и приближайте двумя пальцами.");
    };
    const roomsEl = el.querySelector(".tour-rooms");
    roomsEl.innerHTML = S.rooms.map((r, i) => `<button type="button" data-r="${i}">${r.n}</button>`).join("");
    const mark = () => roomsEl.querySelectorAll("button").forEach((b) => { const on = +b.dataset.r === room && st.mode === "walk"; b.classList.toggle("on", on); if (on) roomsEl.scrollTo({ left: b.offsetLeft - roomsEl.clientWidth / 2 + b.offsetWidth / 2, behavior: "smooth" }); });
    let hintT; const hintEl = el.querySelector(".tour-hint"), hint = (t) => { clearTimeout(hintT); hintEl.textContent = t; hintEl.style.opacity = t ? 1 : 0; if (t) hintT = setTimeout(() => { hintEl.style.opacity = 0; }, 5200); };
    const zoom = (k) => { if (st.mode === "walk") st.fov = Math.max(24, Math.min(88, st.fov / k)); else st.r = Math.max(4, Math.min(fit() * 1.5, st.r / k)); dirty = 2; };
    el.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.r) goRoom(+b.dataset.r); const t = b.dataset.t; if (t === "in") zoom(1.25); if (t === "out") zoom(.8); if (t === "window") goWindow(); if (t === "top") { if (st.mode === "top") goRoom(room); else { setMode("top"); mark(); } } });
    // ---------- пальцы ----------
    const pts = new Map(); let moved = 0, pinch = null, downT = 0;
    const ray = new T.Raycaster(), ring = new T.Mesh(new T.RingGeometry(.16, .21, 36).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false })); ring.position.y = .03; ring.renderOrder = 5; scene.add(ring);
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); vel.yaw = vel.pitch = 0; if (pts.size === 1) { moved = 0; downT = performance.now(); } if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); moved = 99; } });
    canvas.addEventListener("pointermove", (e) => {
      const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(d / pinch); pinch = d; if (st.mode === "top") { const k = st.r / canvas.clientHeight * .4; st.cx -= (dx * Math.cos(st.th) + dy * Math.sin(st.th)) * k; st.cz -= (-dx * Math.sin(st.th) + dy * Math.cos(st.th)) * k; } dirty = 2; return; }
      moved += Math.abs(dx) + Math.abs(dy); if (moved < 7) return;
      if (st.mode === "walk") { if (anim) { if (anim.look) anim.look = null; } const k = cam.fov * Math.PI / 180 / canvas.clientHeight * 1.15; st.yaw += dx * k; st.pitch = Math.max(-1.1, Math.min(.9, st.pitch + dy * k)); vel.yaw = dx * k; vel.pitch = dy * k; }
      else { st.th -= dx * .008; st.ph = Math.max(.05, Math.min(1.25, st.ph - dy * .006)); }
      dirty = 2;
    });
    const up = (e) => {
      const had = pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!had || e.type !== "pointerup" || moved >= 7 || performance.now() - downT > 450 || pts.size) return;
      const b = canvas.getBoundingClientRect(); ray.setFromCamera({ x: (e.clientX - b.left) / b.width * 2 - 1, y: 1 - (e.clientY - b.top) / b.height * 2 }, cam);
      const h = ray.intersectObjects(st.mode === "top" ? floors : world.children, true).find((q) => q.object !== ring && !(q.object.material && q.object.material.depthWrite === false)); if (!h) return;
      let i = h.object.userData.room; if (i === undefined) { if (h.point.y > 1.2) return; i = roomAt(h.point.x, h.point.z); } if (i < 0 || i === undefined) return;
      if (st.mode === "top") { goRoom(i); return; }
      const t = freeNear(h.point.x, h.point.z, i); ring.position.x = t[0]; ring.position.z = t[1]; ring.material.opacity = .9; go(t[0], t[1], i, null); dirty = 2;
    };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : .9); }, { passive: false });
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); return; } const f = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (e.key === "ArrowLeft") st.yaw += .12; else if (e.key === "ArrowRight") st.yaw -= .12; else if (f && st.mode === "walk") { const x = st.x + Math.sin(st.yaw) * .4 * f, z = st.z + Math.cos(st.yaw) * .4 * f; if (roomAt(x, z) >= 0) { st.x = x; st.z = z; room = roomAt(x, z); mark(); } } else return; e.preventDefault(); dirty = 2; };
    document.addEventListener("keydown", key, true);
    const size = () => { const w = el.clientWidth, h = el.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; dirty = 3; }; const ro = new ResizeObserver(size); ro.observe(el);
    me.stop = () => { ro.disconnect(); document.removeEventListener("keydown", key, true); scene.traverse((o) => { o.geometry && o.geometry.dispose(); }); Object.values(M).forEach((m) => { m.map && m.map.dispose(); m.dispose(); }); R.dispose(); R.forceContextLoss && R.forceContextLoss(); };
    // ---------- кадры ----------
    let last = performance.now();
    const ease = (t) => t * t * (3 - 2 * t);
    const frame = (now) => {
      me.raf = requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); last = now;
      if (anim) {
        const A = anim; A.t = Math.min(1, A.t + dt / A.T); const e = ease(A.t), s = e * A.L; let k = 1; while (k < A.seg.length - 1 && A.seg[k] < s) k++;
        const l = A.seg[k] - A.seg[k - 1] || 1, u = (s - A.seg[k - 1]) / l, a = A.pts[k - 1], b = A.pts[k]; st.x = a[0] + (b[0] - a[0]) * u; st.z = a[1] + (b[1] - a[1]) * u;
        if (A.multi && A.t < .8 && l > .2) { const y = Math.atan2(b[0] - a[0], b[1] - a[1]); st.yaw += (nearA(st.yaw, y) - st.yaw) * Math.min(1, dt * 3.2); }
        if (A.look && (!A.multi || A.t > .6)) { const q = Math.min(1, dt * (A.multi ? 5 : 4)); st.yaw += (nearA(st.yaw, A.look[0]) - st.yaw) * q; st.pitch += (A.look[1] - st.pitch) * q; }
        if (Math.abs(A.f1 - st.fov) > .2) st.fov += (A.f1 - st.fov) * Math.min(1, dt * 3);
        if (A.t >= 1) { if (A.look && Math.abs(nearA(st.yaw, A.look[0]) - st.yaw) > .01) { A.settle = (A.settle || 0) + dt; if (A.settle > 1.4) anim = null; } else anim = null; } dirty = 2;
      } else if (!pts.size && (Math.abs(vel.yaw) > .0004 || Math.abs(vel.pitch) > .0004)) { st.yaw += vel.yaw; st.pitch = Math.max(-1.1, Math.min(.9, st.pitch + vel.pitch)); vel.yaw *= .92; vel.pitch *= .92; dirty = 2; }
      if (ring.material.opacity > 0) { ring.material.opacity = Math.max(0, ring.material.opacity - dt * .7); dirty = 2; }
      if (dirty > 0) { dirty--; place(); R.render(scene, cam); }
    };
    size(); setMode("walk");
    { const i = Math.max(0, S.rooms.findIndex((r) => r.t === "living" || r.t === "studio")), [t, l] = pick(i); room = i; st.x = t[0]; st.z = t[1]; st.yaw = l[0]; st.pitch = l[1]; mark(); }
    hint("Ведите пальцем, чтобы осмотреться. Коснитесь пола, чтобы подойти.");
    me.api = { st, go, goRoom, goWindow, setMode, render: () => { dirty = 2; } };
    frame(last);
  }
  window.Tour = { open, close, get live() { return live; } };
})();
