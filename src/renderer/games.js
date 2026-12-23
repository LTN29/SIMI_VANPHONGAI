/* 🎮 Góc giải trí: Thả trái cây · Xếp hình · Xếp khối. Chơi một mình, không cần mạng; luật ở games-engine.js.
   Mở từ nút 🎮 ở Văn phòng, nút "Trò chơi" ở Sảnh hoặc bấm 3 máy game thùng trong khu Game của Sảnh.
   Nhẹ máy: chỉ vẽ khi khung đang mở và có thay đổi; mở game thì tạm dừng cảnh 3D phía sau, đóng thì chạy lại. */
(function () {
  const E = () => window.VPGamesEngine;
  let U = null; // window.VP của app.js (icon, toast, sfx)
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c));
    return n;
  };
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bộ nhớ đầy / bị chặn – bỏ qua */ } },
  };
  const sfx = (n) => { try { if (U && U.sfx) U.sfx(n); } catch { /* bỏ qua */ } };
  const toast = (t) => { if (U && U.toast) U.toast(t); };
  const icon = (n) => (U && U.icon ? U.icon(n) : null);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const cssVar = (n, d) => (getComputedStyle(document.documentElement).getPropertyValue(n) || '').trim() || d;
  const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

  const TABS = [['fruit', 'Thả trái cây'], ['tetris', 'Xếp hình'], ['blocks', 'Xếp khối']];
  const paneOf = (id) => $(`#gmPane-${id}`);
  const G = { built: false, open: false, tab: ls.get('vp.games.tab', 'fruit'), share: null, opener: null, raf: 0, last: 0, paused3d: null, best: ls.get('vp.games.best', {}) || {} };
  if (!TABS.some((t) => t[0] === G.tab)) G.tab = 'fruit';

  // ---------------- kỷ lục + khoe lên Sảnh ----------------
  // nút "Khoe lên Sảnh" ở màn hết ván – chỉ có khi mở từ Sảnh và đang online
  const shareBtn = (text) => (G.share ? el('button', { class: 'btn', onclick: (e) => { e.currentTarget.disabled = true; G.share(text); toast('Đã khoe lên Sảnh'); } }, 'Khoe lên Sảnh') : null);
  function setBest(game, score) { if (score > (G.best[game] || 0)) { G.best[game] = score; ls.set('vp.games.best', G.best); return true; } return false; }

  // ---------------- canvas ----------------
  function fit(cv, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    return g;
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
  function stageBox(cv) { const b = cv.parentElement.getBoundingClientRect(); return { w: Math.max(120, b.width), h: Math.max(120, b.height) }; }

  // ================= Thả trái cây (kiểu Suika) – vẽ quả bằng canvas, không cần ảnh =================
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }
  function blob(g, x, y, rx, ry, rot, fill) { g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); }
  const FRUIT_COL = ['#ef3b55', '#ff5468', '#9b6bf2', '#ffb31f', '#ff8a1f', '#f2464a', '#cddf5a', '#ffa48f', '#ffd23a', '#b7dc78', '#3fae4a'];
  const LEAF = '#55b84a', STEM = '#6b4a2b';
  function leaf(g, x, y, r, rot) { blob(g, x, y, 0.36 * r, 0.15 * r, rot, LEAF); }
  // quả cấp lv, tâm (x, y), bán kính r (px) – kèm mặt cười cho dễ thương
  function drawFruit(g, lv, x, y, r) {
    const c = FRUIT_COL[lv];
    g.save(); g.translate(x, y);
    const line = (w, col) => { g.lineWidth = Math.max(1, w * r); g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round'; };
    // phần nhô phía sau thân (cuống, lá, vương miện dứa)
    if (lv === 0) { line(0.13, '#3f7a2a'); g.beginPath(); g.moveTo(0, -0.85 * r); g.quadraticCurveTo(0.1 * r, -1.35 * r, 0.42 * r, -1.55 * r); g.stroke(); leaf(g, 0.62 * r, -1.42 * r, r, -0.45); }
    if (lv === 8) for (const [dx, h, rot] of [[-0.3, 0.55, -0.45], [0, 0.75, 0], [0.3, 0.55, 0.45]]) blob(g, dx * r, -(0.92 + h / 2) * r, 0.14 * r, (h / 2 + 0.12) * r, rot, '#3d9a45');
    if ([3, 4, 5, 6, 7].includes(lv)) { line(0.09, STEM); g.beginPath(); g.moveTo(0, -0.88 * r); g.lineTo(0.06 * r, -1.12 * r); g.stroke(); if (lv !== 6) leaf(g, 0.32 * r, -1.02 * r, r, -0.35); }
    // thân
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
    const gr = g.createRadialGradient(-0.35 * r, -0.4 * r, 0.1 * r, 0, 0, r); gr.addColorStop(0, shade(c, 0.32)); gr.addColorStop(1, c);
    g.fillStyle = gr; g.fill();
    g.save(); g.clip();
    if (lv === 1) { g.fillStyle = '#ffe36b'; for (const [sx, sy] of [[-0.45, -0.1], [0.45, -0.1], [-0.25, 0.42], [0.25, 0.42], [0, 0.65], [-0.62, 0.3], [0.62, 0.3]]) blob(g, sx * r, sy * r, 0.05 * r, 0.08 * r, 0, '#ffe36b'); }
    if (lv === 2) for (const [bx, by] of [[-0.42, -0.35], [0.42, -0.35], [0, 0.5], [-0.5, 0.3], [0.5, 0.3]]) { g.globalAlpha = 0.28; blob(g, bx * r, by * r, 0.34 * r, 0.34 * r, 0, shade(c, 0.5)); g.globalAlpha = 1; }
    if (lv === 3 || lv === 4) { g.globalAlpha = 0.22; for (let i = 0; i < 12; i++) { const a = i * 2.4, d = (0.35 + (i % 3) * 0.2) * r; blob(g, Math.cos(a) * d, Math.sin(a) * d, 0.035 * r, 0.035 * r, 0, '#b35a00'); } g.globalAlpha = 1; }
    if (lv === 6) { g.globalAlpha = 0.3; for (let i = 0; i < 10; i++) { const a = i * 2.1, d = (0.3 + (i % 4) * 0.15) * r; blob(g, Math.cos(a) * d, Math.sin(a) * d, 0.03 * r, 0.03 * r, 0, '#8a9a20'); } g.globalAlpha = 1; }
    if (lv === 7) { line(0.06, shade(c, -0.2)); g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(0.28 * r, -0.4 * r, 0.12 * r, 0.1 * r); g.stroke(); }
    if (lv === 8) { line(0.05, 'rgba(160,100,0,.45)'); for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo((k * 0.42 - 1) * r, -r); g.lineTo((k * 0.42 + 1) * r, r); g.stroke(); g.beginPath(); g.moveTo((k * 0.42 + 1) * r, -r); g.lineTo((k * 0.42 - 1) * r, r); g.stroke(); } }
    if (lv === 9) { line(0.035, 'rgba(255,255,240,.7)'); for (let k = 0; k < 9; k++) { const a = k * 0.7; g.beginPath(); g.moveTo(Math.cos(a) * r, Math.sin(a) * r); g.quadraticCurveTo(Math.cos(a + 1.6) * 0.2 * r, Math.sin(a + 1.6) * 0.2 * r, Math.cos(a + 2.4) * r, Math.sin(a + 2.4) * r); g.stroke(); } }
    if (lv === 10) { line(0.12, '#1f7a32'); for (let k = -3; k <= 3; k++) { g.beginPath(); for (let t = -1; t <= 1.001; t += 0.1) { const xx = (k * 0.3 + Math.sin(t * 7 + k) * 0.05) * r; if (t <= -1) g.moveTo(xx, t * r); else g.lineTo(xx, t * r); } g.stroke(); } }
    g.restore();
    g.strokeStyle = shade(c, -0.2); g.lineWidth = Math.max(1, 0.04 * r); g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
    if (lv === 1) for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.5; blob(g, Math.cos(a) * 0.82 * r, Math.sin(a) * 0.82 * r - 0.1 * r, 0.12 * r, 0.3 * r, a + Math.PI / 2, '#3d9a45'); }
    if (lv === 2) { line(0.08, STEM); g.beginPath(); g.moveTo(0, -0.9 * r); g.lineTo(0.1 * r, -1.15 * r); g.stroke(); }
    // bóng sáng + mặt cười
    g.globalAlpha = 0.35; blob(g, -0.4 * r, -0.45 * r, 0.22 * r, 0.12 * r, -0.6, '#ffffff'); g.globalAlpha = 1;
    if (r >= 7) {
      const fy = lv === 10 ? 0.05 : 0.1;
      const eye = (ex) => { blob(g, ex * r, (fy - 0.05) * r, 0.075 * r, 0.1 * r, 0, '#2a2230'); blob(g, (ex + 0.025) * r, (fy - 0.09) * r, 0.025 * r, 0.025 * r, 0, '#fff'); };
      eye(-0.28); eye(0.28);
      g.globalAlpha = 0.45; blob(g, -0.48 * r, (fy + 0.15) * r, 0.12 * r, 0.07 * r, 0, '#ff6f8f'); blob(g, 0.48 * r, (fy + 0.15) * r, 0.12 * r, 0.07 * r, 0, '#ff6f8f'); g.globalAlpha = 1;
      line(0.05, '#3a2230'); g.beginPath(); g.arc(0, (fy + 0.1) * r, 0.1 * r, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    }
    g.restore();
  }
  function fruitCanvas(lv, size) {
    const cv = el('canvas', { class: 'gm-mini', 'aria-hidden': 'true' });
    drawFruit(fit(cv, size, size), lv, size / 2, size * 0.56, size * 0.36);
    return cv;
  }

  const F = { g: null, aim: E() ? E().FW / 2 : 50, hold: 0, cool: 0, fx: [], pops: [], since: 9, newBest: false, shown: -1 };
  const FM = { side: 4, top: 3, floor: 5 }; // thành hũ, mép trên, đáy (đơn vị hũ)
  function fruitLayout() {
    const cv = $('#gmFruitCv'); const b = stageBox(cv); const X = E();
    const LW = X.FW + FM.side * 2, LH = X.FH + FM.top + FM.floor;
    const s = Math.min(b.w / LW, b.h / LH);
    return { cv, s, w: Math.floor(LW * s), h: Math.floor(LH * s), ox: FM.side * s, oy: FM.top * s };
  }
  function fruitNew() { F.g = new (E().FruitGame)(); F.aim = E().FW / 2; F.cool = 0; F.fx = []; F.pops = []; F.since = 9; F.newBest = false; fruitSide(); fruitOverlay(); kick(); }
  function fruitDrop() {
    const g = F.g; if (!g || g.over || F.cool > 0) return;
    g.drop(F.aim); F.cool = 0.45; F.since = 0; sfx('click'); fruitSide(); kick();
  }
  function fruitSide() {
    const g = F.g; const X = E();
    $('#gmFruitScore').textContent = fmt(g.score);
    $('#gmFruitBest').textContent = fmt(Math.max(G.best.fruit || 0, g.score));
    const nx = $('#gmFruitNext'); if (nx.dataset.lv !== String(g.next)) { nx.dataset.lv = g.next; nx.replaceChildren(fruitCanvas(g.next, 56), el('span', { text: X.FRUITS[g.next].name })); }
    if (F.shown !== g.best) {
      F.shown = g.best;
      $('#gmFruitChain').replaceChildren(...X.FRUITS.map((q, i) => { const c = fruitCanvas(i, 30); c.style.opacity = i <= Math.max(4, g.best) ? '1' : '.3'; c.title = q.name; return c; }));
      $('#gmFruitGoal').textContent = g.best >= 10 ? 'Đã có dưa hấu – quá đỉnh!' : `Quả to nhất: ${X.FRUITS[Math.max(0, g.best)].name}. Mục tiêu: dưa hấu.`;
    }
  }
  function fruitOverlay() {
    const o = $('#gmFruitOver'); const g = F.g;
    if (!g.over) { o.hidden = true; return; }
    o.hidden = false;
    const name = E().FRUITS[Math.max(0, g.best)].name;
    o.firstChild.replaceChildren(...[el('h3', { text: F.newBest ? 'Kỷ lục mới!' : 'Tràn hũ rồi!' }), el('div', { class: 'gm-big', text: fmt(g.score) }),
      el('p', { text: `Quả to nhất: ${name}` }), el('button', { class: 'btn primary', onclick: fruitNew }, 'Chơi lại'),
      shareBtn(`🍉 Mình vừa được ${fmt(g.score)} điểm ở Thả trái cây (quả to nhất: ${name})!`)].filter(Boolean));
    setTimeout(() => { const b = o.querySelector('button'); if (b) b.focus(); }, 0);
  }
  function fruitStep(dt) {
    if (!F.g) F.g = new (E().FruitGame)();
    const g = F.g; const X = E();
    if (F.hold) F.aim = g.clampX(F.aim + F.hold * 70 * dt);
    if (F.cool > 0) F.cool = Math.max(0, F.cool - dt);
    F.since += dt;
    const wasOver = g.over;
    g.step(dt);
    for (const e of g.takeEvents()) {
      const col = FRUIT_COL[e.lv]; const n = reduced() ? 0 : 10;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; F.fx.push({ x: e.x, y: e.y, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 - 20, t: 0.4, col }); }
      F.pops.push({ x: e.x, y: e.y - X.FRUITS[e.lv].r, text: `+${e.pts}`, t: 0.8 });
      sfx(e.lv >= 8 ? 'sparkle' : 'pop'); if (e.lv >= 9) setTimeout(() => sfx('win'), 200);
    }
    if (g.over && !wasOver) { F.newBest = setBest('fruit', g.score); sfx('chime'); fruitOverlay(); }
    if (F.fx.length || F.pops.length) {
      for (const p of F.fx) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 120 * dt; }
      for (const p of F.pops) { p.t -= dt; p.y -= 14 * dt; }
      F.fx = F.fx.filter((p) => p.t > 0); F.pops = F.pops.filter((p) => p.t > 0);
    }
    fruitSide(); drawFruits();
    // còn chạy khi: quả đang lăn, vừa thả, hiệu ứng, đang giữ phím, hoặc có quả nhô qua vạch (đếm giờ thua)
    return !g.over && (g.moving() || F.since < 1.2 || F.cool > 0 || !!F.hold || g.danger() < X.LINE) || F.fx.length > 0 || F.pops.length > 0;
  }
  function drawFruits() {
    const L = fruitLayout(); const gx = fit(L.cv, L.w, L.h); const s = L.s; const X = E(); const g = F.g; const D = dark();
    const IW = X.FW * s, IH = X.FH * s; const px = (x) => L.ox + x * s, py = (y) => L.oy + y * s;
    // hũ: thành gỗ + lòng hũ
    rr(gx, 0, 0, L.w, L.h, 3 * s); gx.fillStyle = D ? '#7a5634' : '#f2c27b'; gx.fill();
    gx.fillStyle = D ? '#5e4127' : '#e0a453'; gx.fillRect(0, L.oy + IH, L.w, L.h - L.oy - IH);
    rr(gx, L.ox, L.oy - 1, IW, IH + 1, 2 * s);
    const bg = gx.createLinearGradient(0, L.oy, 0, L.oy + IH);
    if (D) { bg.addColorStop(0, '#1c2b4d'); bg.addColorStop(1, '#16223e'); } else { bg.addColorStop(0, '#fffaf1'); bg.addColorStop(1, '#ffeed3'); }
    gx.fillStyle = bg; gx.fill();
    gx.save(); rr(gx, L.ox, L.oy - 1, IW, IH + 1, 2 * s); gx.clip();
    // vạch tràn: hiện khi quả chất gần tới, nhấp nháy khi đã có quả nhô qua
    const top = g.danger();
    if (top < X.LINE + 16) {
      const over = top < X.LINE; const a = over && !reduced() ? 0.45 + 0.45 * Math.abs(Math.sin(g.time * 6)) : over ? 0.85 : 0.4;
      gx.strokeStyle = cssVar('--err', '#e1424a'); gx.globalAlpha = a; gx.lineWidth = Math.max(1.5, 0.5 * s); gx.setLineDash([2 * s, 1.6 * s]);
      gx.beginPath(); gx.moveTo(L.ox, py(X.LINE)); gx.lineTo(L.ox + IW, py(X.LINE)); gx.stroke(); gx.setLineDash([]); gx.globalAlpha = 1;
    }
    // đường ngắm + quả đang cầm
    if (!g.over && F.cool <= 0) {
      const r = X.FRUITS[g.cur].r; const ax = g.clampX(F.aim);
      gx.strokeStyle = D ? 'rgba(255,255,255,.18)' : 'rgba(120,80,30,.18)'; gx.lineWidth = Math.max(1, 0.35 * s); gx.setLineDash([1.4 * s, 1.4 * s]);
      gx.beginPath(); gx.moveTo(px(ax), py(X.DROP_Y + r)); gx.lineTo(px(ax), py(X.FH)); gx.stroke(); gx.setLineDash([]);
      drawFruit(gx, g.cur, px(ax), py(X.DROP_Y), r * s);
    }
    for (const f of g.items) drawFruit(gx, f.lv, px(f.x), py(f.y), f.r * s);
    for (const p of F.fx) { gx.globalAlpha = Math.max(0, p.t / 0.4); blob(gx, px(p.x), py(p.y), 0.9 * s, 0.9 * s, 0, p.col); }
    gx.globalAlpha = 1;
    gx.font = `900 ${Math.round(4.4 * s)}px Nunito, "Segoe UI", sans-serif`; gx.textAlign = 'center'; gx.textBaseline = 'middle';
    for (const p of F.pops) { gx.globalAlpha = Math.min(1, p.t / 0.4); gx.fillStyle = D ? '#ffe48a' : '#d9700a'; gx.fillText(p.text, px(p.x), py(p.y)); }
    gx.globalAlpha = 1; gx.restore();
  }
  function fruitAim(e) {
    if (!F.g) return;
    const L = fruitLayout(); const r = L.cv.getBoundingClientRect();
    F.aim = F.g.clampX((e.clientX - r.left - L.ox) / L.s);
    if (!G.raf) drawFruits();
  }

  // ================= Xếp hình =================
  const T = { e: null, state: 'ready', acc: 0, lockT: 0, resets: 0, das: { dir: 0, t: 0 }, soft: false, softT: 0, flash: [], newBest: false };
  const PIECE_COL = ['#45c7e8', '#f5c518', '#a06bf0', '#4cc76a', '#ef5b63', '#3f7df0', '#f59a3a']; // I O T S Z J L
  function tetLayout() {
    const cv = $('#gmTetCv'); const b = stageBox(cv);
    const cell = Math.max(10, Math.floor(Math.min((b.h - 4) / 20, (b.w - 4) / 20.6)));
    const side = 4.8 * cell, gap = 0.5 * cell;
    return { cv, cell, w: Math.round(side * 2 + gap * 2 + 10 * cell), h: 20 * cell, bx: side + gap, side };
  }
  function tile(g, x, y, c, col, ghost) {
    const p = Math.max(1, c * 0.06), r = c * 0.2;
    if (ghost) { rr(g, x + p + 1, y + p + 1, c - 2 * p - 2, c - 2 * p - 2, r); g.strokeStyle = col; g.globalAlpha = 0.55; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1; return; }
    rr(g, x + p, y + p, c - 2 * p, c - 2 * p, r);
    const gr = g.createLinearGradient(0, y, 0, y + c); gr.addColorStop(0, shade(col, 0.28)); gr.addColorStop(1, col); g.fillStyle = gr; g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; rr(g, x + c * 0.2, y + c * 0.14, c * 0.6, c * 0.14, c * 0.07); g.fill();
  }
  function drawPiece(g, kind, x, y, c) {
    const cells = E().ROT[kind][0]; const xs = cells.map((q) => q[0]), ys = cells.map((q) => q[1]);
    const w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
    const ox = x - (w * c) / 2 - Math.min(...xs) * c, oy = y - (h * c) / 2 - Math.min(...ys) * c;
    for (const [cx, cy] of cells) tile(g, ox + cx * c, oy + cy * c, c, PIECE_COL[E().KINDS.indexOf(kind)]);
  }
  function drawTetris() {
    const L = tetLayout(); const g = fit(L.cv, L.w, L.h); const c = L.cell; const e = T.e; const X = E();
    const panel2 = cssVar('--panel2', '#f6faff'), line = cssVar('--line', '#dce8f8'), muted = cssVar('--muted', '#5d7091');
    // bảng
    rr(g, L.bx, 0, 10 * c, 20 * c, c * 0.35); g.fillStyle = panel2; g.fill(); g.strokeStyle = line; g.lineWidth = 1.5; g.stroke();
    g.save(); rr(g, L.bx, 0, 10 * c, 20 * c, c * 0.35); g.clip();
    g.strokeStyle = line; g.globalAlpha = 0.55; g.lineWidth = 1;
    for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(L.bx + i * c + 0.5, 0); g.lineTo(L.bx + i * c + 0.5, 20 * c); g.stroke(); }
    for (let j = 1; j < 20; j++) { g.beginPath(); g.moveTo(L.bx, j * c + 0.5); g.lineTo(L.bx + 10 * c, j * c + 0.5); g.stroke(); }
    g.globalAlpha = 1;
    const Y = (y) => (y - X.HIDDEN) * c;
    for (let y = X.HIDDEN; y < X.TH; y++) for (let x = 0; x < X.TW; x++) { const v = e.at(x, y); if (v) tile(g, L.bx + x * c, Y(y), c, PIECE_COL[v - 1]); }
    if (!e.over && T.state !== 'ready') {
      const col = PIECE_COL[X.KINDS.indexOf(e.cur.k)]; const gy = e.ghostY() - e.cur.y;
      for (const [x, y] of e.cells()) if (y + gy >= X.HIDDEN) tile(g, L.bx + x * c, Y(y + gy), c, col, true);
      for (const [x, y] of e.cells()) if (y >= X.HIDDEN) tile(g, L.bx + x * c, Y(y), c, col);
    }
    for (const f of T.flash) { g.globalAlpha = Math.max(0, f.t / 0.22) * 0.8; g.fillStyle = '#ffffff'; for (const y of f.rows) g.fillRect(L.bx, Y(y), 10 * c, c); g.globalAlpha = 1; }
    g.restore();
    // ô giữ + tiếp theo
    const box = (x, label, h) => { rr(g, x, 0, L.side, h, c * 0.35); g.fillStyle = panel2; g.fill(); g.strokeStyle = line; g.lineWidth = 1.5; g.stroke(); g.fillStyle = muted; g.font = `800 ${Math.round(c * 0.46)}px Nunito, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(label, x + L.side / 2, c * 0.3); };
    box(0, 'Giữ (C)', 3.6 * c);
    if (e.hold) { g.globalAlpha = e.canHold ? 1 : 0.4; drawPiece(g, e.hold, L.side / 2, 2.15 * c, c * 0.78); g.globalAlpha = 1; }
    const nx = L.bx + 10 * c + L.side * 0 + 0.5 * c;
    box(nx, 'Tiếp theo', 8.6 * c);
    if (T.state !== 'ready') e.queue.slice(0, 3).forEach((k, i) => drawPiece(g, k, nx + L.side / 2, (2.2 + i * 2.25) * c, c * (i ? 0.62 : 0.78)));
  }
  function tetSide() {
    const e = T.e;
    $('#gmTetScore').textContent = fmt(e.score);
    $('#gmTetBest').textContent = fmt(Math.max(G.best.tetris || 0, e.score));
    $('#gmTetLines').textContent = fmt(e.lines);
    $('#gmTetLevel').textContent = e.level;
  }
  function tetOverlay() {
    const o = $('#gmTetOver'); const e = T.e;
    if (T.state === 'run') { o.hidden = true; return; }
    o.hidden = false;
    const btn = (text, fn) => el('button', { class: 'btn primary', onclick: fn }, text);
    if (T.state === 'ready') o.firstChild.replaceChildren(el('h3', { text: 'Xếp hình' }), el('p', { text: 'Xếp gạch kín hàng để xoá. Xoá càng nhiều hàng một lúc càng nhiều điểm; cứ 10 hàng lên 1 cấp, gạch rơi nhanh hơn.' }), btn('Bắt đầu', tetStart));
    else if (T.state === 'pause') o.firstChild.replaceChildren(el('h3', { text: 'Đang tạm dừng' }), el('p', { text: 'Bấm P hoặc nút dưới để chơi tiếp.' }), btn('Chơi tiếp', tetResume));
    else o.firstChild.replaceChildren(...[el('h3', { text: T.newBest ? 'Kỷ lục mới!' : 'Hết ván' }), el('div', { class: 'gm-big', text: fmt(e.score) }),
      el('p', { text: `${e.lines} hàng · cấp ${e.level}` }), btn('Chơi lại', tetStart), shareBtn(`🧱 Mình vừa được ${fmt(e.score)} điểm ở Xếp hình (${e.lines} hàng)!`)].filter(Boolean));
    const b = o.querySelector('button'); if (b) setTimeout(() => b.focus(), 0);
  }
  function tetStart() { T.e = new (E().Tetris)(); T.state = 'run'; T.acc = 0; T.lockT = 0; T.resets = 0; T.flash = []; T.newBest = false; tetOverlay(); tetSide(); $('#gmTetCv').focus(); kick(); }
  function tetPause() { if (T.state === 'run') { T.state = 'pause'; T.das.dir = 0; T.soft = false; tetOverlay(); drawTetris(); } }
  function tetResume() { if (T.state === 'pause') { T.state = 'run'; tetOverlay(); $('#gmTetCv').focus(); kick(); } }
  function afterLock(res) {
    const e = T.e; T.lockT = 0; T.resets = 0; T.acc = 0;
    if (res && res.rows.length) {
      T.flash.push({ rows: res.rows.slice(), t: 0.22 }); // chớp trắng đúng chỗ các hàng vừa xoá
      sfx(res.rows.length >= 4 ? 'sparkle' : 'pop');
    } else sfx('clack');
    if (e.over) { T.state = 'over'; T.newBest = setBest('tetris', e.score); sfx('chime'); tetOverlay(); }
    tetSide();
  }
  function tetAct(a) {
    if (T.state !== 'run') return;
    const e = T.e; let moved = false;
    if (a === 'left') moved = e.move(-1);
    else if (a === 'right') moved = e.move(1);
    else if (a === 'cw') moved = e.rotate(1);
    else if (a === 'ccw') moved = e.rotate(-1);
    else if (a === 'soft') { if (e.down(true)) T.acc = 0; tetSide(); }
    else if (a === 'drop') { afterLock(e.hardDrop()); }
    else if (a === 'hold') { if (e.holdPiece()) { T.lockT = 0; T.resets = 0; sfx('click'); } }
    if (moved && e.grounded() && T.resets < 15) { T.lockT = 0; T.resets++; }
    kick();
  }
  function tetrisStep(dt) {
    if (!T.e) T.e = new (E().Tetris)();
    let anim = false;
    if (T.state === 'run') {
      const e = T.e; anim = true;
      if (T.das.dir) { T.das.t += dt * 1000; while (T.das.t >= 160) { T.das.t -= 48; if (!e.move(T.das.dir)) break; if (e.grounded() && T.resets < 15) { T.lockT = 0; T.resets++; } } }
      if (T.soft) { T.softT += dt * 1000; while (T.softT >= 45) { T.softT -= 45; if (e.down(true)) T.acc = 0; } tetSide(); }
      if (e.grounded()) { T.lockT += dt * 1000; if (T.lockT >= 500 || T.resets >= 15) afterLock(e.lock()); }
      else { T.lockT = 0; T.acc += dt * 1000; if (T.acc >= e.interval()) { T.acc = 0; e.down(false); } }
    }
    for (const f of T.flash) f.t -= dt;
    T.flash = T.flash.filter((f) => f.t > 0); if (T.flash.length) anim = true;
    drawTetris();
    return anim;
  }

  // ================= Xếp khối =================
  const B = { e: null, drag: null, pop: [], newBest: false };
  const BLOCK_COL = ['#ff7a8a', '#ffb347', '#f5d33f', '#5fd08a', '#45c7e8', '#5b8cff', '#b47cff'];
  function blkLayout() {
    const cv = $('#gmBlkCv'); const b = stageBox(cv);
    const size = Math.floor(Math.min(b.w, (b.h - 6) / 1.4));
    const cell = size / 8, trayH = Math.round(size * 0.36);
    return { cv, size, cell, w: size, h: size + 8 + trayH, ty: size + 8, trayH };
  }
  function pieceBox(cells) { let w = 0, h = 0; for (const [x, y] of cells) { w = Math.max(w, x + 1); h = Math.max(h, y + 1); } return { w, h }; }
  function traySlot(L, i, s) {
    const sw = L.w / 3; const { w, h } = pieceBox(s.cells); const mc = Math.min(L.cell * 0.58, (sw - 16) / 5, (L.trayH - 12) / 5);
    return { mc, x: sw * i + (sw - w * mc) / 2, y: L.ty + (L.trayH - h * mc) / 2, w, h };
  }
  // ô trên bảng mà khối đang kéo sẽ rơi vào (góc trái trên)
  function dragCell(L) {
    const d = B.drag; const s = B.e.hand[d.i];
    const left = d.px - d.ox * L.cell, top = d.py - d.oy * L.cell;
    return { r: Math.round(top / L.cell), c: Math.round(left / L.cell), s };
  }
  function drawBlocks() {
    const L = blkLayout(); const g = fit(L.cv, L.w, L.h); const c = L.cell; const e = B.e;
    const panel2 = cssVar('--panel2', '#f6faff'), panel3 = cssVar('--panel3', '#e9f2fe'), line = cssVar('--line', '#dce8f8');
    rr(g, 0, 0, L.size, L.size, c * 0.3); g.fillStyle = panel2; g.fill(); g.strokeStyle = line; g.lineWidth = 1.5; g.stroke();
    let prev = null, lines = null;
    if (B.drag) {
      const d = dragCell(L);
      if (d.s && e.fits(d.s.cells, d.r, d.c)) {
        prev = d;
        const grid = e.grid.slice(); for (const [x, y] of d.s.cells) grid[(d.r + y) * 8 + d.c + x] = 9;
        lines = { rows: [], cols: [] };
        for (let y = 0; y < 8; y++) if ([0, 1, 2, 3, 4, 5, 6, 7].every((x) => grid[y * 8 + x])) lines.rows.push(y);
        for (let x = 0; x < 8; x++) if ([0, 1, 2, 3, 4, 5, 6, 7].every((y) => grid[y * 8 + x])) lines.cols.push(x);
      }
    }
    for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) {
      const v = e.at(r, q); const hot = lines && (lines.rows.includes(r) || lines.cols.includes(q));
      if (v) { tile(g, q * c, r * c, c, BLOCK_COL[v - 1]); if (hot) { g.fillStyle = 'rgba(255,255,255,.45)'; rr(g, q * c + 2, r * c + 2, c - 4, c - 4, c * 0.2); g.fill(); } }
      else { rr(g, q * c + c * 0.08, r * c + c * 0.08, c * 0.84, c * 0.84, c * 0.18); g.fillStyle = hot ? cssVar('--accentSoft', 'rgba(10,120,240,.12)') : panel3; g.fill(); }
    }
    if (prev) { g.globalAlpha = 0.45; for (const [x, y] of prev.s.cells) tile(g, (prev.c + x) * c, (prev.r + y) * c, c, BLOCK_COL[prev.s.color - 1]); g.globalAlpha = 1; }
    for (const p of B.pop) { const k = Math.max(0, p.t / 0.28); g.globalAlpha = k; for (const [r, q, col] of p.cells) { const sz = c * (0.4 + 0.6 * k); tile(g, q * c + (c - sz) / 2, r * c + (c - sz) / 2, sz, BLOCK_COL[col - 1]); } g.globalAlpha = 1; }
    // khay 3 khối
    rr(g, 0, L.ty, L.w, L.trayH, c * 0.3); g.fillStyle = panel2; g.fill(); g.strokeStyle = line; g.lineWidth = 1.5; g.stroke();
    e.hand.forEach((s, i) => {
      if (!s || (B.drag && B.drag.i === i)) return;
      const t = traySlot(L, i, s); const ok = e.canFit(s.cells);
      g.globalAlpha = ok ? 1 : 0.35;
      for (const [x, y] of s.cells) tile(g, t.x + x * t.mc, t.y + y * t.mc, t.mc, BLOCK_COL[s.color - 1]);
      g.globalAlpha = 1;
    });
    if (B.drag) { const s = e.hand[B.drag.i]; const d = B.drag; for (const [x, y] of s.cells) tile(g, d.px + (x - d.ox) * c, d.py + (y - d.oy) * c, c, BLOCK_COL[s.color - 1]); }
  }
  function blkSide() {
    const e = B.e;
    $('#gmBlkScore').textContent = fmt(e.score);
    $('#gmBlkBest').textContent = fmt(Math.max(G.best.blocks || 0, e.score));
    $('#gmBlkLines').textContent = fmt(e.lines);
    $('#gmBlkCombo').textContent = e.combo > 1 ? `×${e.combo}` : '–';
  }
  function blkOverlay() {
    const o = $('#gmBlkOver'); const e = B.e;
    if (!e.over) { o.hidden = true; return; }
    o.hidden = false;
    o.firstChild.replaceChildren(...[el('h3', { text: B.newBest ? 'Kỷ lục mới!' : 'Hết chỗ rồi!' }), el('div', { class: 'gm-big', text: fmt(e.score) }),
      el('p', { text: `${e.lines} hàng / cột` }), el('button', { class: 'btn primary', onclick: blkNew }, 'Chơi lại'), shareBtn(`🟦 Mình vừa được ${fmt(e.score)} điểm ở Xếp khối!`)].filter(Boolean));
    setTimeout(() => { const b = o.querySelector('button'); if (b) b.focus(); }, 0);
  }
  function blkNew() { B.e = new (E().BlockPuzzle)(); B.drag = null; B.pop = []; B.newBest = false; blkOverlay(); blkSide(); kick(); }
  function blkPoint(e) { const r = $('#gmBlkCv').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function blkDown(ev) {
    if (!B.e || B.e.over) return;
    const L = blkLayout(); const p = blkPoint(ev);
    if (p.y < L.ty) return;
    const i = Math.max(0, Math.min(2, Math.floor(p.x / (L.w / 3)))); const s = B.e.hand[i];
    if (!s) return;
    const { w, h } = pieceBox(s.cells);
    const lift = ev.pointerType === 'touch' ? 1.6 : 0.5; // kéo bằng tay: khối nổi lên trên ngón tay cho dễ nhìn
    B.drag = { i, ox: w / 2, oy: h / 2 + lift, px: p.x, py: p.y };
    $('#gmBlkCv').setPointerCapture(ev.pointerId); sfx('click'); kick();
  }
  function blkMove(ev) { if (!B.drag) return; const p = blkPoint(ev); B.drag.px = p.x; B.drag.py = p.y; kick(); }
  function blkUp() {
    if (!B.drag) return;
    const L = blkLayout(); const d = dragCell(L); const e = B.e;
    const before = e.grid.slice(); const s = d.s;
    B.drag = null;
    const res = s ? e.place(e.hand.indexOf(s), d.r, d.c) : null;
    if (res) {
      if (res.n) {
        const cells = []; const g2 = before.slice(); for (const [x, y] of s.cells) g2[(d.r + y) * 8 + d.c + x] = s.color;
        for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) if (res.rows.includes(r) || res.cols.includes(q)) cells.push([r, q, g2[r * 8 + q]]);
        B.pop.push({ cells, t: 0.28 }); sfx(res.n >= 2 ? 'sparkle' : 'pop');
      } else sfx('clack');
      if (e.over) { B.newBest = setBest('blocks', e.score); sfx('chime'); }
      blkSide(); blkOverlay();
    }
    kick();
  }
  function blocksStep(dt) {
    if (!B.e) B.e = new (E().BlockPuzzle)();
    for (const p of B.pop) p.t -= dt;
    B.pop = B.pop.filter((p) => p.t > 0);
    drawBlocks();
    return B.pop.length > 0;
  }

  // ================= khung + thẻ =================
  function renderTabs() {
    for (const b of document.querySelectorAll('.gm-tabs button')) {
      const on = b.dataset.tab === G.tab; b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
    }
  }
  function switchTab(tab) {
    if (G.tab === 'tetris' && tab !== 'tetris') tetPause();
    if (B.drag) B.drag = null;
    F.hold = 0;
    G.tab = tab; ls.set('vp.games.tab', tab); renderTabs();
    for (const [id] of TABS) { const p = paneOf(id); if (p) p.hidden = id !== tab; }
    if (tab === 'fruit') { if (!F.g) F.g = new (E().FruitGame)(); fruitSide(); fruitOverlay(); setTimeout(() => $('#gmFruitCv').focus(), 0); }
    if (tab === 'tetris') { if (!T.e) T.e = new (E().Tetris)(); tetSide(); tetOverlay(); }
    if (tab === 'blocks') { if (!B.e) B.e = new (E().BlockPuzzle)(); blkSide(); blkOverlay(); }
    G.last = 0; redraw();
  }
  const stepOf = (dt) => (G.tab === 'fruit' ? fruitStep(dt) : G.tab === 'tetris' ? tetrisStep(dt) : G.tab === 'blocks' ? blocksStep(dt) : false);
  function redraw() { if (G.open && stepOf(0)) kick(); }
  function frame(t) {
    G.raf = 0;
    if (!G.open || document.hidden) { G.last = 0; return; }
    const dt = G.last ? Math.min(0.05, (t - G.last) / 1000) : 0; G.last = t;
    if (stepOf(dt)) kick(); else G.last = 0;
  }
  function kick() { if (!G.raf && G.open) G.raf = requestAnimationFrame(frame); }

  function onKey(e) {
    if (!G.open) return;
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const inTabs = e.target && e.target.closest && e.target.closest('.gm-tabs');
    if (inTabs && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      const i = TABS.findIndex((t) => t[0] === G.tab); const n = TABS[(i + (k === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
      switchTab(n); const b = document.querySelector(`.gm-tabs button[data-tab="${n}"]`); if (b) b.focus(); e.preventDefault(); return;
    }
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const onBtn = e.target && e.target.tagName === 'BUTTON';
    let used = true;
    if (G.tab === 'fruit') {
      if (k === 'ArrowLeft' || k === 'a') { F.hold = -1; kick(); }
      else if (k === 'ArrowRight' || k === 'd') { F.hold = 1; kick(); }
      else if (k === ' ' || k === 'Enter' || k === 'ArrowDown') { if (onBtn && k !== 'ArrowDown') used = false; else if (!e.repeat) fruitDrop(); }
      else used = false;
    } else if (G.tab === 'tetris') {
      if (T.state !== 'run') { if ((k === 'p' || k === 'P') && T.state === 'pause') tetResume(); else if (k === 'Enter' && !onBtn) (T.state === 'pause' ? tetResume : tetStart)(); else used = false; }
      else if (k === 'ArrowLeft') { if (!e.repeat) { tetAct('left'); T.das = { dir: -1, t: 0 }; } }
      else if (k === 'ArrowRight') { if (!e.repeat) { tetAct('right'); T.das = { dir: 1, t: 0 }; } }
      else if (k === 'ArrowDown') { if (!e.repeat) { tetAct('soft'); T.soft = true; T.softT = 0; } }
      else if (k === 'ArrowUp' || k === 'x' || k === 'X') { if (!e.repeat) tetAct('cw'); }
      else if (k === 'z' || k === 'Z' || k === 'Control') { if (!e.repeat) tetAct('ccw'); }
      else if (k === ' ') { if (!e.repeat) tetAct('drop'); }
      else if (k === 'c' || k === 'C' || k === 'Shift') { if (!e.repeat) tetAct('hold'); }
      else if (k === 'p' || k === 'P') tetPause();
      else used = false;
    } else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }
  function onKeyUp(e) {
    if (!G.open) return;
    const k = e.key;
    if (G.tab === 'fruit' && (((k === 'ArrowLeft' || k === 'a') && F.hold < 0) || ((k === 'ArrowRight' || k === 'd') && F.hold > 0))) F.hold = 0;
    if (G.tab === 'tetris') {
      if ((k === 'ArrowLeft' && T.das.dir < 0) || (k === 'ArrowRight' && T.das.dir > 0)) T.das = { dir: 0, t: 0 };
      if (k === 'ArrowDown') T.soft = false;
    }
  }
  // nút trên màn hình cho chuột (bàn phím dùng phím tắt); giữ tiêu điểm ở khung chơi
  function holdBtn(label, aria, down, up) {
    const b = el('button', { type: 'button', 'aria-label': aria, title: aria, tabindex: '-1' }, label);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); down(); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => up && up());
    return b;
  }

  function build() {
    if (G.built) return;
    G.built = true;
    const stat = (label, id) => el('div', { class: 'gm-stat' }, label, el('b', { id, text: '0' }));
    const over = (id) => el('div', { class: 'gm-over', id, hidden: true }, el('div', {}));
    const modal = el('div', { class: 'gm-modal hidden', id: 'gmModal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Góc giải trí' },
      el('div', { class: 'gm-card' },
        el('header', { class: 'gm-head' },
          el('div', { class: 'gm-title' }, icon('game'), el('span', { text: 'Góc giải trí' })),
          el('nav', { class: 'gm-tabs', role: 'tablist', 'aria-label': 'Chọn trò chơi' }, TABS.map(([id, name]) => el('button', { type: 'button', role: 'tab', 'data-tab': id, 'aria-controls': `gmPane-${id}`, onclick: () => switchTab(id) }, name))),
          el('span', { class: 'grow' }),
          el('button', { type: 'button', class: 'gm-x', 'aria-label': 'Đóng', title: 'Đóng (Esc)', onclick: () => close() }, '×')),
        el('div', { class: 'gm-body' },
          // thả trái cây
          el('section', { class: 'gm-pane', id: 'gmPane-fruit', role: 'tabpanel', 'aria-label': 'Thả trái cây', hidden: true },
            el('div', { class: 'gm-stage' }, el('canvas', { id: 'gmFruitCv', tabindex: '0', 'aria-label': 'Hũ trái cây – rê chuột hoặc dùng phím mũi tên để chọn chỗ, bấm hoặc Space để thả' }), over('gmFruitOver')),
            el('div', { class: 'gm-side' },
              el('div', { class: 'gm-box' }, el('h4', { text: 'Điểm' }), el('div', { class: 'gm-big', id: 'gmFruitScore', text: '0' }), stat('Kỷ lục', 'gmFruitBest')),
              el('div', { class: 'gm-box' }, el('h4', { text: 'Quả tiếp theo' }), el('div', { class: 'gm-next', id: 'gmFruitNext' })),
              el('div', { class: 'gm-box' }, el('h4', { text: 'Chuỗi trái cây' }), el('div', { class: 'gm-chain', id: 'gmFruitChain' }), el('div', { class: 'gm-note', id: 'gmFruitGoal' })),
              el('button', { type: 'button', class: 'btn', onclick: fruitNew }, 'Ván mới'),
              el('div', { class: 'gm-keys', html: 'Rê chuột chọn chỗ, bấm để thả<br><kbd>←</kbd> <kbd>→</kbd> di chuyển · <kbd>Space</kbd> thả<br>2 quả giống nhau chạm nhau thì gộp thành quả to hơn. Đừng để tràn qua vạch đỏ.' }))),
          // xếp hình
          el('section', { class: 'gm-pane', id: 'gmPane-tetris', role: 'tabpanel', 'aria-label': 'Xếp hình', hidden: true },
            el('div', { class: 'gm-stage' }, el('canvas', { id: 'gmTetCv', tabindex: '0', 'aria-label': 'Bảng xếp hình' }), over('gmTetOver')),
            el('div', { class: 'gm-side' },
              el('div', { class: 'gm-box' }, el('h4', { text: 'Điểm' }), el('div', { class: 'gm-big', id: 'gmTetScore', text: '0' }), stat('Kỷ lục', 'gmTetBest'), stat('Hàng', 'gmTetLines'), stat('Cấp', 'gmTetLevel')),
              el('div', { class: 'gm-pad' }, holdBtn('◀', 'Sang trái', () => tetAct('left')), holdBtn('⟳', 'Xoay', () => tetAct('cw')), holdBtn('▶', 'Sang phải', () => tetAct('right'))),
              el('div', { class: 'gm-pad' }, holdBtn('▼', 'Rơi nhanh', () => tetAct('soft')), holdBtn('⤓', 'Thả luôn', () => tetAct('drop')), holdBtn('Giữ', 'Giữ gạch', () => tetAct('hold'))),
              el('div', { class: 'gm-keys', html: '<kbd>←</kbd> <kbd>→</kbd> di chuyển · <kbd>↑</kbd> xoay<br><kbd>↓</kbd> rơi nhanh · <kbd>Space</kbd> thả<br><kbd>C</kbd> giữ gạch · <kbd>P</kbd> tạm dừng' }))),
          // xếp khối
          el('section', { class: 'gm-pane', id: 'gmPane-blocks', role: 'tabpanel', 'aria-label': 'Xếp khối', hidden: true },
            el('div', { class: 'gm-stage' }, el('canvas', { id: 'gmBlkCv', 'aria-label': 'Bảng xếp khối – kéo khối ở khay dưới vào bảng' }), over('gmBlkOver')),
            el('div', { class: 'gm-side' },
              el('div', { class: 'gm-box' }, el('h4', { text: 'Điểm' }), el('div', { class: 'gm-big', id: 'gmBlkScore', text: '0' }), stat('Kỷ lục', 'gmBlkBest'), stat('Hàng / cột', 'gmBlkLines'), stat('Combo', 'gmBlkCombo')),
              el('button', { type: 'button', class: 'btn', onclick: blkNew }, 'Ván mới'),
              el('div', { class: 'gm-keys', text: 'Kéo khối ở khay dưới vào bảng. Đủ một hàng hoặc một cột là xoá; xoá liền tay được nhân điểm.' }))))));
    document.body.append(modal);
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) close(); });
    const fc = $('#gmFruitCv');
    fc.addEventListener('pointermove', fruitAim);
    fc.addEventListener('pointerdown', (e) => { fruitAim(e); fc.setPointerCapture(e.pointerId); });
    fc.addEventListener('pointerup', (e) => { fruitAim(e); fruitDrop(); });
    const bc = $('#gmBlkCv'); bc.addEventListener('pointerdown', blkDown); bc.addEventListener('pointermove', blkMove); bc.addEventListener('pointerup', blkUp); bc.addEventListener('pointercancel', () => { B.drag = null; kick(); });
    if (window.ResizeObserver) new ResizeObserver(() => redraw()).observe(modal.querySelector('.gm-body'));
    document.addEventListener('visibilitychange', () => { if (document.hidden) tetPause(); else kick(); });
    window.addEventListener('blur', () => { if (G.open) { tetPause(); F.hold = 0; } });
  }

  // tạm dừng cảnh 3D phía sau khi đang chơi (đỡ tốn máy), đóng thì trả lại như cũ
  function pause3d(on) {
    const o = window.__office; const l = window.VPLobby && window.VPLobby._state && window.VPLobby._state.scene;
    if (on) { G.paused3d = { o: o ? !!o.paused : null, l: l ? !!l.paused : null }; if (o) o.paused = true; if (l) l.paused = true; }
    else if (G.paused3d) { if (o && G.paused3d.o !== null) o.paused = G.paused3d.o; if (l && G.paused3d.l !== null) l.paused = G.paused3d.l; G.paused3d = null; }
  }

  function open(tab, opts = {}) {
    if (!E()) return;
    U = U || window.VP || null;
    build();
    G.share = typeof opts.share === 'function' ? opts.share : null;
    if (tab && TABS.some((t) => t[0] === tab)) G.tab = tab;
    if (!G.open) { G.opener = document.activeElement; pause3d(true); }
    G.open = true;
    $('#gmModal').classList.remove('hidden');
    document.addEventListener('keydown', onKey, true); document.addEventListener('keyup', onKeyUp, true);
    switchTab(G.tab);
  }
  function close() {
    if (!G.open) return;
    tetPause(); F.hold = 0; B.drag = null;
    G.open = false; if (G.raf) cancelAnimationFrame(G.raf); G.raf = 0; G.last = 0;
    $('#gmModal').classList.add('hidden');
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('keyup', onKeyUp, true);
    pause3d(false);
    if (G.opener && G.opener.focus && document.contains(G.opener)) G.opener.focus();
  }

  // nút 🎮 ở góc dưới Văn phòng
  const btn = document.getElementById('btnGames');
  if (btn) btn.addEventListener('click', () => open());

  window.VPGames = { open, close, isOpen: () => G.open, drawFruit, _state: G, _fruit: F, _tetris: T, _blocks: B };
})();
