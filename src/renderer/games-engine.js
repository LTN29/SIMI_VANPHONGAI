/* global module */
/* Góc giải trí – phần luật chơi, không đụng tới giao diện (chạy được trong Node để kiểm thử):
   - Thả trái cây (kiểu Suika): thả quả vào hũ, 2 quả giống nhau chạm nhau thì gộp thành quả to hơn, tới dưa hấu; tràn vạch là thua.
   - Xếp hình: gạch rơi 10×20, xoay theo chuẩn SRS (có đá tường), túi 7 gạch, giữ gạch, gạch bóng.
   - Xếp khối: bảng 8×8, mỗi lượt 3 khối, kéo vào bảng; đủ hàng / cột thì xoá. */
(function (root) {
  // số ngẫu nhiên có hạt giống (mulberry32) – cùng hạt giống ra cùng dãy số
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const seedNow = () => (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;

  // ================= Xếp hình =================
  const TW = 10, TH = 22, HIDDEN = 2; // 2 hàng trên cùng ẩn (chỗ gạch mới xuất hiện)
  const KINDS = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
  const SHAPES = {
    I: { n: 4, c: [[0, 1], [1, 1], [2, 1], [3, 1]] },
    O: { n: 2, c: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    T: { n: 3, c: [[1, 0], [0, 1], [1, 1], [2, 1]] },
    S: { n: 3, c: [[1, 0], [2, 0], [0, 1], [1, 1]] },
    Z: { n: 3, c: [[0, 0], [1, 0], [1, 1], [2, 1]] },
    J: { n: 3, c: [[0, 0], [0, 1], [1, 1], [2, 1]] },
    L: { n: 3, c: [[2, 0], [0, 1], [1, 1], [2, 1]] },
  };
  // xoay sẵn 4 trạng thái (0, R, 2, L) – xoay theo chiều kim đồng hồ: (x, y) → (n-1-y, x)
  const ROT = {};
  for (const k of KINDS) {
    const { n, c } = SHAPES[k]; const st = [c];
    for (let r = 1; r < 4; r++) st.push(st[r - 1].map(([x, y]) => [n - 1 - y, x]));
    ROT[k] = k === 'O' ? [c, c, c, c] : st;
  }
  // bảng đá tường SRS (trục y hướng xuống, đã đổi dấu so với bảng gốc)
  const KICK = {
    '01': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]], '10': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '12': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]], '21': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '23': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]], '32': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '30': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]], '03': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  };
  const KICK_I = {
    '01': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]], '10': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '12': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]], '21': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '23': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]], '32': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '30': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]], '03': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  };
  const LINE_SCORE = [0, 100, 300, 500, 800];

  class Tetris {
    constructor(seed) { this.rand = rng(seed == null ? seedNow() : seed); this.reset(); }
    reset() {
      this.board = new Uint8Array(TW * TH); // 0 = trống, 1..7 = loại gạch (theo KINDS)
      this.bag = []; this.queue = []; this.hold = null; this.canHold = true;
      this.score = 0; this.lines = 0; this.level = 1; this.over = false; this.lastClear = null;
      while (this.queue.length < 5) this.queue.push(this.draw());
      this.spawn(this.queue.shift());
    }
    draw() {
      if (!this.bag.length) {
        this.bag = KINDS.slice();
        for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; }
      }
      return this.bag.pop();
    }
    spawn(kind) {
      this.cur = { k: kind, r: 0, x: kind === 'O' ? 4 : 3, y: 1 };
      while (this.queue.length < 5) this.queue.push(this.draw());
      if (!this.fits(this.cur)) this.over = true;
    }
    cells(p = this.cur) { return ROT[p.k][p.r].map(([x, y]) => [p.x + x, p.y + y]); }
    fits(p) {
      for (const [x, y] of this.cells(p)) {
        if (x < 0 || x >= TW || y >= TH) return false;
        if (y >= 0 && this.board[y * TW + x]) return false;
      }
      return true;
    }
    move(dx) {
      if (this.over) return false;
      const p = { ...this.cur, x: this.cur.x + dx };
      if (!this.fits(p)) return false;
      this.cur = p; return true;
    }
    rotate(dir = 1) {
      if (this.over || this.cur.k === 'O') return false;
      const to = (this.cur.r + (dir > 0 ? 1 : 3)) % 4;
      const table = (this.cur.k === 'I' ? KICK_I : KICK)[`${this.cur.r}${to}`];
      for (const [kx, ky] of table) {
        const p = { ...this.cur, r: to, x: this.cur.x + kx, y: this.cur.y + ky };
        if (this.fits(p)) { this.cur = p; return true; }
      }
      return false;
    }
    grounded() { return !this.fits({ ...this.cur, y: this.cur.y + 1 }); }
    // rơi 1 ô; soft = người chơi tự bấm xuống (+1 điểm mỗi ô)
    down(soft = false) {
      if (this.over) return false;
      const p = { ...this.cur, y: this.cur.y + 1 };
      if (!this.fits(p)) return false;
      this.cur = p; if (soft) this.score += 1;
      return true;
    }
    ghostY() { let y = this.cur.y; while (this.fits({ ...this.cur, y: y + 1 })) y++; return y; }
    hardDrop() {
      if (this.over) return null;
      const y = this.ghostY(); const d = y - this.cur.y;
      this.cur = { ...this.cur, y }; this.score += 2 * d;
      return this.lock();
    }
    holdPiece() {
      if (this.over || !this.canHold) return false;
      const k = this.cur.k;
      if (this.hold) this.spawn(this.hold); else this.spawn(this.queue.shift());
      this.hold = k; this.canHold = false;
      return true;
    }
    // ghim gạch xuống bảng, xoá hàng đầy, ra gạch mới → { rows: [chỉ số hàng đã xoá], gained }
    lock() {
      const id = KINDS.indexOf(this.cur.k) + 1;
      let hiddenOnly = true;
      for (const [x, y] of this.cells()) { if (y >= 0) this.board[y * TW + x] = id; if (y >= HIDDEN) hiddenOnly = false; }
      const rows = [];
      for (let y = 0; y < TH; y++) { let full = true; for (let x = 0; x < TW; x++) if (!this.board[y * TW + x]) { full = false; break; } if (full) rows.push(y); }
      if (rows.length) {
        const keep = [];
        for (let y = 0; y < TH; y++) if (!rows.includes(y)) keep.push(this.board.subarray(y * TW, y * TW + TW).slice());
        this.board.fill(0);
        keep.forEach((row, i) => this.board.set(row, (TH - keep.length + i) * TW));
      }
      const gained = LINE_SCORE[rows.length] * this.level;
      this.score += gained; this.lines += rows.length;
      this.level = Math.min(15, 1 + Math.floor(this.lines / 10));
      this.lastClear = rows.length ? { rows, n: rows.length } : null;
      this.canHold = true;
      if (hiddenOnly) { this.over = true; return { rows, gained }; } // gạch nằm hẳn trên mép → thua
      this.spawn(this.queue.shift());
      return { rows, gained };
    }
    // thời gian giữa 2 lần rơi (ms): cấp 1 ~0,9 giây, cấp 15 ~0,11 giây – nhẹ nhàng hơn bản thi đấu
    interval() { return Math.max(90, Math.round(900 * Math.pow(0.86, this.level - 1))); }
    at(x, y) { return this.board[y * TW + x]; }
  }

  // ================= Xếp khối 8×8 =================
  const BN = 8;
  const BLOCKS = [
    // [mã, ô, trọng số] – khối nhỏ ra nhiều hơn
    ['1', [[0, 0]], 3],
    ['2h', [[0, 0], [1, 0]], 5], ['2v', [[0, 0], [0, 1]], 5],
    ['3h', [[0, 0], [1, 0], [2, 0]], 5], ['3v', [[0, 0], [0, 1], [0, 2]], 5],
    ['4h', [[0, 0], [1, 0], [2, 0], [3, 0]], 3], ['4v', [[0, 0], [0, 1], [0, 2], [0, 3]], 3],
    ['5h', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], 1.5], ['5v', [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], 1.5],
    ['o2', [[0, 0], [1, 0], [0, 1], [1, 1]], 5], ['o3', [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]], 1.5],
    ['r23', [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]], 2], ['r32', [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]], 2],
    ['v1', [[0, 0], [0, 1], [1, 1]], 3], ['v2', [[0, 0], [1, 0], [0, 1]], 3], ['v3', [[0, 0], [1, 0], [1, 1]], 3], ['v4', [[1, 0], [0, 1], [1, 1]], 3],
    ['L1', [[0, 0], [0, 1], [0, 2], [1, 2]], 2], ['L2', [[0, 0], [1, 0], [2, 0], [0, 1]], 2], ['L3', [[0, 0], [1, 0], [1, 1], [1, 2]], 2], ['L4', [[2, 0], [0, 1], [1, 1], [2, 1]], 2],
    ['J1', [[1, 0], [1, 1], [1, 2], [0, 2]], 2], ['J2', [[0, 0], [0, 1], [1, 1], [2, 1]], 2], ['J3', [[0, 0], [1, 0], [0, 1], [0, 2]], 2], ['J4', [[0, 0], [1, 0], [2, 0], [2, 1]], 2],
    ['T1', [[0, 0], [1, 0], [2, 0], [1, 1]], 2], ['T2', [[1, 0], [0, 1], [1, 1], [2, 1]], 2], ['T3', [[0, 0], [0, 1], [1, 1], [0, 2]], 2], ['T4', [[1, 0], [0, 1], [1, 1], [1, 2]], 2],
    ['S1', [[1, 0], [2, 0], [0, 1], [1, 1]], 1.5], ['S2', [[0, 0], [0, 1], [1, 1], [1, 2]], 1.5], ['Z1', [[0, 0], [1, 0], [1, 1], [2, 1]], 1.5], ['Z2', [[1, 0], [0, 1], [1, 1], [0, 2]], 1.5],
    ['C1', [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]], 1], ['C2', [[0, 0], [1, 0], [2, 0], [0, 1], [0, 2]], 1], ['C3', [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], 1], ['C4', [[2, 0], [2, 1], [0, 2], [1, 2], [2, 2]], 1],
  ];
  const BLOCK_W = BLOCKS.reduce((s, b) => s + b[2], 0);
  const LINES_BONUS = [0, 10, 30, 60, 100, 150, 210];

  class BlockPuzzle {
    constructor(seed) { this.rand = rng(seed == null ? seedNow() : seed); this.reset(); }
    reset() { this.grid = new Uint8Array(BN * BN); this.score = 0; this.combo = 0; this.lines = 0; this.over = false; this.hand = []; this.deal(); }
    pick() {
      let r = this.rand() * BLOCK_W;
      for (const b of BLOCKS) { r -= b[2]; if (r <= 0) return { id: b[0], cells: b[1], color: 1 + Math.floor(this.rand() * 7) }; }
      const b = BLOCKS[0]; return { id: b[0], cells: b[1], color: 1 };
    }
    // chia 3 khối; cố chọn bộ có ít nhất 1 khối đặt được (bảng còn chỗ) để ván không kết thúc vô lý
    deal() {
      let hand = null;
      for (let t = 0; t < 40; t++) {
        const h = [this.pick(), this.pick(), this.pick()];
        if (h.some((s) => this.canFit(s.cells))) { hand = h; break; }
        if (!hand) hand = h;
      }
      this.hand = hand;
      this.over = !this.hand.some((s) => s && this.canFit(s.cells));
    }
    fits(cells, r, c) {
      for (const [x, y] of cells) {
        const cc = c + x, rr = r + y;
        if (cc < 0 || cc >= BN || rr < 0 || rr >= BN || this.grid[rr * BN + cc]) return false;
      }
      return true;
    }
    canFit(cells) { for (let r = 0; r < BN; r++) for (let c = 0; c < BN; c++) if (this.fits(cells, r, c)) return true; return false; }
    // đặt khối thứ i với góc trái trên ở (hàng r, cột c) → null nếu không đặt được
    place(i, r, c) {
      const s = this.hand[i];
      if (this.over || !s || !this.fits(s.cells, r, c)) return null;
      for (const [x, y] of s.cells) this.grid[(r + y) * BN + c + x] = s.color;
      const rows = [], cols = [];
      for (let y = 0; y < BN; y++) { let f = true; for (let x = 0; x < BN; x++) if (!this.grid[y * BN + x]) { f = false; break; } if (f) rows.push(y); }
      for (let x = 0; x < BN; x++) { let f = true; for (let y = 0; y < BN; y++) if (!this.grid[y * BN + x]) { f = false; break; } if (f) cols.push(x); }
      for (const y of rows) for (let x = 0; x < BN; x++) this.grid[y * BN + x] = 0;
      for (const x of cols) for (let y = 0; y < BN; y++) this.grid[y * BN + x] = 0;
      const n = rows.length + cols.length;
      this.combo = n ? this.combo + 1 : 0;
      const gained = s.cells.length + (n ? LINES_BONUS[Math.min(n, 6)] * this.combo : 0);
      this.score += gained; this.lines += n;
      this.hand[i] = null;
      if (this.hand.every((h) => !h)) this.deal();
      else this.over = !this.hand.some((h) => h && this.canFit(h.cells));
      return { rows, cols, n, gained, combo: this.combo };
    }
    at(r, c) { return this.grid[r * BN + c]; }
  }

  // ================= Thả trái cây (kiểu Suika) =================
  // hũ rộng FW, cao FH (trục y hướng xuống, miệng hũ y = 0); quả thả ở DROP_Y; quả nằm trên vạch LINE quá 2 giây là thua
  const FW = 100, FH = 128, LINE = 22, DROP_Y = 10, GRAV = 260, SUB = 6;
  const FRUITS = [
    { id: 'anhdao', name: 'Anh đào', r: 3.6 }, { id: 'dau', name: 'Dâu tây', r: 4.8 }, { id: 'nho', name: 'Nho', r: 6.2 },
    { id: 'quat', name: 'Quất', r: 7.4 }, { id: 'cam', name: 'Cam', r: 9.2 }, { id: 'tao', name: 'Táo', r: 11 },
    { id: 'le', name: 'Lê', r: 12.8 }, { id: 'dao', name: 'Đào', r: 14.8 }, { id: 'dua', name: 'Dứa', r: 17 },
    { id: 'dualuoi', name: 'Dưa lưới', r: 19.6 }, { id: 'duahau', name: 'Dưa hấu', r: 22.8 },
  ];
  const TOP = FRUITS.length - 1;
  const mergePts = (lv) => ((lv + 1) * (lv + 2)) / 2; // gộp 2 quả cấp lv: 1, 3, 6, 10… (2 dưa hấu: 66 rồi biến mất)

  class FruitGame {
    constructor(seed) { this.rand = rng(seed == null ? seedNow() : seed); this.reset(); }
    reset() {
      this.items = []; this.score = 0; this.over = false; this.uid = 1; this.time = 0; this.best = 0; this.events = [];
      this.cur = this.pick(); this.next = this.pick();
    }
    pick() { return Math.floor(this.rand() * 5); } // chỉ thả 5 loại nhỏ nhất
    clampX(x, lv = this.cur) { const r = FRUITS[lv].r; return Math.max(r, Math.min(FW - r, x)); }
    // thả quả đang cầm ở vị trí x → quả mới (null nếu đã thua)
    drop(x) {
      if (this.over) return null;
      const lv = this.cur, r = FRUITS[lv].r; x = this.clampX(x, lv);
      const f = { id: this.uid++, lv, r, x, y: DROP_Y, px: x, py: DROP_Y, born: this.time, above: 0 };
      this.items.push(f); this.best = Math.max(this.best, lv); // best = quả to nhất đã có trong ván
      this.cur = this.next; this.next = this.pick();
      return f;
    }
    add(lv, x, y) { const f = { id: this.uid++, lv, r: FRUITS[lv].r, x, y, px: x, py: y, born: this.time - 2, above: 0 }; this.items.push(f); return f; } // cho kiểm thử / màn chờ
    merge(a, b) {
      a.dead = b.dead = true;
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      this.score += mergePts(a.lv);
      if (a.lv === TOP) { this.events.push({ x, y, lv: TOP, gone: true, pts: mergePts(a.lv) }); return; }
      const lv = a.lv + 1, r = FRUITS[lv].r;
      const vx = ((a.x - a.px) + (b.x - b.px)) / 2, vy = ((a.y - a.py) + (b.y - b.py)) / 2;
      const nx = Math.max(r, Math.min(FW - r, x)), ny = Math.min(FH - r, y);
      // quả mới lớn dần từ cỡ quả cũ (≈0,15 giây) – không bung ngay đủ cỡ hất văng quả bên cạnh ra khỏi hũ
      this.items.push({ id: this.uid++, lv, r: a.r, tr: r, x: nx, y: ny, px: nx - vx, py: ny - vy, born: this.time, above: 0 });
      this.best = Math.max(this.best, lv);
      this.events.push({ x: nx, y: ny, lv, pts: mergePts(a.lv) });
    }
    // chạy vật lý dt giây (chia nhỏ SUB bước – quả chồng lên nhau vẫn ổn định)
    step(dt) {
      if (this.over || dt <= 0) return;
      dt = Math.min(dt, 1 / 30);
      const h = dt / SUB;
      for (let s = 0; s < SUB; s++) {
        for (const f of this.items) {
          if (f.tr && f.r < f.tr) { f.r = Math.min(f.tr, f.r + 100 * h); if (f.r >= f.tr) delete f.tr; }
          let vx = f.x - f.px, vy = f.y - f.py;
          // đang tựa vào đáy / quả khác mà đi rất chậm (< ~10 đơn vị/giây) = ma sát → đống quả mau nằm yên; quả đang rơi thì không
          const damp = f.touch && vx * vx + vy * vy < 0.0009 ? 0.86 : 0.996; vx *= damp; vy *= damp; f.touch = false;
          const cap = 0.9; const sp = Math.hypot(vx, vy); if (sp > cap) { vx *= cap / sp; vy *= cap / sp; } // ≈ tốc độ rơi tối đa trong hũ
          if (vy < -0.3) vy = -0.3; // bị đẩy lên chỉ nảy nhẹ (≈ 30 đơn vị), không văng ra khỏi miệng hũ
          f.px = f.x; f.py = f.y; f.x += vx; f.y += vy + GRAV * h * h;
        }
        for (let pass = 0; pass < 3; pass++) {
          const it = this.items;
          for (let i = 0; i < it.length; i++) {
            const a = it[i]; if (a.dead) continue;
            for (let j = i + 1; j < it.length; j++) {
              const b = it[j]; if (b.dead) continue;
              const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
              if (dx >= rr || dx <= -rr || dy >= rr || dy <= -rr) continue;
              const d2 = dx * dx + dy * dy; if (d2 >= rr * rr) continue;
              if (a.lv === b.lv) { this.merge(a, b); break; }
              const d = Math.sqrt(d2) || 1e-4, ov = rr - d, nx = d > 1e-4 ? dx / d : 0, ny = d > 1e-4 ? dy / d : 1;
              const ma = a.r * a.r, mb = b.r * b.r, ka = (ov * mb) / (ma + mb), kb = (ov * ma) / (ma + mb);
              a.x -= nx * ka; a.y -= ny * ka; b.x += nx * kb; b.y += ny * kb; a.touch = b.touch = true;
            }
          }
          if (it.some((f) => f.dead)) this.items = it.filter((f) => !f.dead);
          for (const f of this.items) {
            if (f.x < f.r) { f.x = f.r; f.px = f.x; } else if (f.x > FW - f.r) { f.x = FW - f.r; f.px = f.x; }
            if (f.y > FH - f.r) { f.y = FH - f.r; f.py = f.y; f.px = f.x - (f.x - f.px) * 0.85; f.touch = true; } // chạm đáy: hết rơi, trượt chậm lại
          }
        }
      }
      this.time += dt;
      // thua: quả đã nằm yên trong hũ (≥ 1,2 giây) mà vẫn nhô qua vạch LINE quá 2 giây
      for (const f of this.items) {
        if (this.time - f.born > 1.2 && f.y - f.r < LINE) f.above += dt; else f.above = 0;
        if (f.above > 2) this.over = true;
      }
    }
    speed() { let m = 0; for (const f of this.items) m = Math.max(m, Math.hypot(f.x - f.px, f.y - f.py)); return m * SUB * 60; } // đơn vị/giây (ước lượng)
    moving() { return this.speed() > 4; } // dưới ~4 đơn vị/giây (≈ 1 px mỗi khung) coi như đã nằm yên – thôi vẽ lại
    danger() { let t = Infinity; for (const f of this.items) if (this.time - f.born > 0.8) t = Math.min(t, f.y - f.r); return t; } // mép trên cao nhất
    takeEvents() { const e = this.events; this.events = []; return e; }
  }

  const api = { rng, Tetris, TW, TH, HIDDEN, KINDS, ROT, BlockPuzzle, BN, BLOCKS, FruitGame, FRUITS, FW, FH, LINE, DROP_Y, mergePts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPGamesEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
