// Góc giải trí: luật Xếp hình (xoay SRS, xoá hàng, tính điểm, thua), Xếp khối (đặt, xoá hàng + cột, hết chỗ),
// Thả trái cây (gộp quả, quả ở trong hũ và nằm yên, tràn vạch thì thua).
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/renderer/games-engine.js');

const fill = (t, rows, gapX = -1) => { for (const y of rows) for (let x = 0; x < G.TW; x++) if (x !== gapX) t.board[y * G.TW + x] = 1; };

test('xếp hình: túi 7 gạch đủ 7 loại, gạch mới nằm trong bảng, cùng hạt giống ra cùng thứ tự', () => {
  const a = new G.Tetris(42), b = new G.Tetris(42);
  const seq = (t) => [t.cur.k, ...t.queue, ...t.bag];
  assert.deepEqual(seq(a), seq(b));
  assert.equal(new Set(seq(a).slice(0, 7)).size, 7, '7 gạch đầu là đủ 7 loại');
  for (const [x, y] of a.cells()) assert.ok(x >= 0 && x < G.TW && y >= 0 && y < G.TH);
});

test('xếp hình: xoay 4 lần về chỗ cũ, sát tường vẫn xoay được nhờ đá tường, không xuyên tường', () => {
  const t = new G.Tetris(1);
  t.cur = { k: 'T', r: 0, x: 3, y: 5 };
  const start = JSON.stringify(t.cells());
  for (let i = 0; i < 4; i++) assert.ok(t.rotate(1));
  assert.equal(JSON.stringify(t.cells()), start);
  // gạch I đứng sát tường phải → xoay về nằm ngang phải được đá vào trong
  t.cur = { k: 'I', r: 1, x: 7, y: 5 };
  while (t.move(1));
  assert.ok(t.rotate(1), 'xoay được nhờ đá tường');
  for (const [x] of t.cells()) assert.ok(x >= 0 && x < G.TW);
  while (t.move(-1));
  assert.equal(Math.min(...t.cells().map(([x]) => x)), 0);
  assert.equal(t.move(-1), false);
});

test('xếp hình: thả gạch I vào khe xoá 4 hàng → 800 điểm × cấp, bảng hạ xuống đúng', () => {
  const t = new G.Tetris(7);
  fill(t, [18, 19, 20, 21], 9);          // 4 hàng dưới cùng thiếu đúng cột 9
  t.board[17 * G.TW + 0] = 3;             // 1 ô lẻ phía trên phải rơi xuống hàng 21
  t.cur = { k: 'I', r: 1, x: 7, y: 2 };   // I đứng, ô ở cột x+2 = 9
  const before = t.score;
  const res = t.hardDrop();
  assert.equal(res.rows.length, 4);
  assert.equal(res.gained, 800);
  assert.equal(t.lines, 4);
  assert.ok(t.score >= before + 800);
  assert.equal(t.at(0, 21), 3, 'ô lẻ rơi xuống đáy');
  for (let x = 1; x < G.TW; x++) assert.equal(t.at(x, 21), 0);
});

test('xếp hình: lên cấp sau 10 hàng, rơi nhanh dần; chồng tới đỉnh thì thua', () => {
  const t = new G.Tetris(3);
  const slow = t.interval();
  t.lines = 19;
  fill(t, [20, 21]); for (const y of [20, 21]) { t.board[y * G.TW + 4] = 0; t.board[y * G.TW + 5] = 0; }
  t.cur = { k: 'O', r: 0, x: 4, y: 1 };    // O rơi đúng khe 2×2 → xoá 2 hàng
  const res = t.hardDrop();
  assert.equal(res.rows.length, 2);
  assert.equal(t.lines, 21);
  assert.equal(t.level, 3);
  assert.ok(t.interval() < slow);
  const u = new G.Tetris(5);
  for (let y = G.HIDDEN; y < G.TH; y++) for (let x = 0; x < G.TW; x++) if (x !== (y % G.TW)) u.board[y * G.TW + x] = 2;
  for (let i = 0; i < 30 && !u.over; i++) u.hardDrop();
  assert.equal(u.over, true);
  assert.equal(u.move(1), false, 'thua rồi không đi được nữa');
});

test('xếp hình: giữ gạch chỉ 1 lần mỗi lượt, đổi đúng gạch', () => {
  const t = new G.Tetris(11);
  const first = t.cur.k, next = t.queue[0];
  assert.ok(t.holdPiece());
  assert.equal(t.hold, first); assert.equal(t.cur.k, next);
  assert.equal(t.holdPiece(), false, 'đã giữ trong lượt này');
  t.hardDrop();
  assert.ok(t.holdPiece());
  assert.equal(t.cur.k, first);
});

test('xếp khối: đặt khối, xoá cả hàng lẫn cột cùng lúc, combo cộng thêm điểm', () => {
  const b = new G.BlockPuzzle(9);
  for (let c = 0; c < 7; c++) b.grid[3 * G.BN + c] = 1;   // hàng 3 thiếu cột 7
  for (let r = 0; r < 8; r++) if (r !== 3) b.grid[r * G.BN + 7] = 2; // cột 7 thiếu hàng 3
  b.hand = [{ id: '1', cells: [[0, 0]], color: 4 }, { id: '1', cells: [[0, 0]], color: 4 }, { id: 'o2', cells: [[0, 0], [1, 0], [0, 1], [1, 1]], color: 5 }];
  assert.equal(b.place(0, 3, 6), null, 'ô đã có khối thì không đặt được');
  const res = b.place(0, 3, 7);
  assert.deepEqual(res.rows, [3]); assert.deepEqual(res.cols, [7]);
  assert.equal(res.n, 2); assert.equal(res.combo, 1);
  for (let c = 0; c < 8; c++) assert.equal(b.at(3, c), 0);
  for (let r = 0; r < 8; r++) assert.equal(b.at(r, 7), 0);
  assert.equal(res.gained, 1 + 30);
  assert.equal(b.hand[0], null);
});

test('xếp khối: dùng hết 3 khối thì chia bộ mới; không còn chỗ cho khối nào thì hết ván', () => {
  const b = new G.BlockPuzzle(2);
  b.hand = [{ id: '1', cells: [[0, 0]], color: 1 }, null, null];
  b.place(0, 0, 0);
  assert.equal(b.hand.filter(Boolean).length, 3, 'chia bộ mới');
  const c = new G.BlockPuzzle(2);
  for (let i = 0; i < 64; i++) c.grid[i] = (i % 8 + Math.floor(i / 8)) % 2 ? 1 : 0; // bàn cờ: không có 2 ô trống liền nhau
  c.grid[0] = 0;
  c.hand = [{ id: '1', cells: [[0, 0]], color: 1 }, { id: 'o3', cells: G.BLOCKS.find((q) => q[0] === 'o3')[1], color: 2 }, null];
  c.place(0, 0, 0);
  assert.equal(c.over, true, 'khối 3×3 không còn chỗ');
});

const settle = (g, sec) => { for (let i = 0; i < sec * 60; i++) g.step(1 / 60); };

test('thả trái cây: 2 quả giống nhau chạm nhau thì gộp thành quả cấp trên, cộng điểm', () => {
  const g = new G.FruitGame(1);
  g.cur = 0; g.drop(50); settle(g, 1.5);
  g.cur = 0; g.drop(50); settle(g, 2);
  assert.equal(g.items.length, 1);
  assert.equal(g.items[0].lv, 1, 'anh đào + anh đào = dâu tây');
  assert.equal(g.score, 1);
  const ev = g.takeEvents();
  assert.equal(ev.length, 1); assert.equal(ev[0].lv, 1);
  assert.equal(g.takeEvents().length, 0, 'sự kiện chỉ lấy 1 lần');
  // chuỗi: thêm 1 dâu nữa → nho
  g.cur = 1; g.drop(50); settle(g, 2);
  assert.equal(g.items.length, 1); assert.equal(g.items[0].lv, 2);
  assert.equal(g.score, 1 + 3);
});

test('thả trái cây: 2 quả dưa hấu gộp thì biến mất và được 66 điểm', () => {
  const g = new G.FruitGame(2);
  g.add(10, 24, G.FH - 23); g.add(10, 72, G.FH - 23); settle(g, 0.2);
  assert.equal(g.items.length, 2, 'chưa chạm thì chưa gộp');
  g.items[1].x = 46; g.items[1].px = 46; settle(g, 0.5);
  assert.equal(g.items.length, 0);
  assert.equal(g.score, 66);
});

test('thả trái cây: thả nhiều quả – quả luôn ở trong hũ, không chồng lên nhau, rồi nằm yên', () => {
  for (const seed of [3, 4, 5]) {
    const g = new G.FruitGame(seed); const R = G.rng(seed * 11);
    for (let k = 0; k < 40 && !g.over; k++) {
      g.drop(R() * G.FW); settle(g, 0.7);
      for (const f of g.items) {
        assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y));
        assert.ok(f.x >= f.r - 0.01 && f.x <= G.FW - f.r + 0.01, 'trong thành hũ');
        assert.ok(f.y <= G.FH - f.r + 0.01, 'không lọt đáy');
        assert.ok(f.y - f.r > -40, 'không văng khỏi miệng hũ');
      }
    }
    settle(g, 12); // quả lăn trên sườn đống quả rồi gộp dây chuyền như game gốc – cho lắng hẳn
    for (let i = 0; i < g.items.length; i++) for (let j = i + 1; j < g.items.length; j++) {
      const a = g.items[i], b = g.items[j];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r - 1, 'quả không lún vào nhau');
    }
    if (!g.over) {
      const p0 = new Map(g.items.map((f) => [f.id, [f.x, f.y]])); settle(g, 1);
      for (const f of g.items) { const p = p0.get(f.id); if (p) assert.ok(Math.hypot(f.x - p[0], f.y - p[1]) < 1, 'đống quả nằm yên'); }
    }
  }
});

test('thả trái cây: chất đầy quá vạch thì thua; thua rồi không thả được nữa; cùng hạt giống ra cùng thứ tự quả', () => {
  const g = new G.FruitGame(6); let n = 0;
  while (!g.over && n < 400) { g.cur = 4; g.drop(50); settle(g, 0.5); n++; }
  assert.equal(g.over, true);
  assert.equal(g.drop(30), null);
  const a = new G.FruitGame(9), b = new G.FruitGame(9);
  const seq = (g2) => { const out = []; for (let i = 0; i < 8; i++) { out.push(g2.cur); g2.drop(50); } return out; };
  assert.deepEqual(seq(a), seq(b));
  assert.ok(seq(new G.FruitGame(10)).every((lv) => lv >= 0 && lv <= 4), 'chỉ thả 5 loại nhỏ nhất');
});
