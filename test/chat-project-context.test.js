// Đoạn chat mới trong dự án biết bối cảnh các đoạn chat cũ của dự án; đoạn chat dài (phiên Codex > 80k token, đã có Ghi nhớ)
// tự mở phiên gọn ở lượt sau; danh sách đoạn chat không đọc lại file không đổi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { ChatEngine } = require('../src/chat');

class FakeCodex extends EventEmitter {
  constructor() { super(); this.loaded = new Set(); this.gen = 1; this.active = 0; this.calls = []; this.inputs = []; }
  async start() { return this.gen; }
  hold() { this.active++; } release() { this.active = Math.max(0, this.active - 1); }
  stop() {} respond() {} respondError() {}
  async plugins() { return { plugins: [] }; } async mcpServers() { return []; }
  async request(method, p) {
    this.calls.push(method);
    if (method === 'thread/start') return { thread: { id: 'cx-' + this.calls.length } };
    if (method === 'turn/start') {
      this.inputs.push(p.input[0].text);
      setTimeout(() => {
        this.emit('notification', 'item/completed', { threadId: p.threadId, item: { type: 'agentMessage', id: 'a', text: 'Xong.' } });
        this.emit('notification', 'turn/completed', { threadId: p.threadId, turn: { id: 't', status: 'completed', items: [] } });
      }, 5);
      return { turn: { id: 't' } };
    }
    return {};
  }
}
function setup() {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-pctx-'));
  const proj = path.join(ud, 'QuanLyMuaHang'); fs.mkdirSync(proj);
  const codex = new FakeCodex();
  const e = new ChatEngine({ userData: ud, getConfig: () => ({ chatProjects: [{ name: 'QuanLyMuaHang', dir: proj }] }), emit: () => {}, defaultDir: () => ud, codex });
  return { e, codex, proj, ud };
}
const done = (text) => ({ role: 'assistant', status: 'done', blocks: [{ kind: 'text', text }], ts: 2 });

test('đoạn chat mới trong dự án: lượt đầu kèm ghi nhớ + kết quả của đoạn cũ; lượt sau không kèm nữa', async () => {
  const { e, codex, proj } = setup();
  const old1 = e.create({ project: proj, title: 'Thêm cột số lượng' });
  Object.assign(old1, { messages: [{ role: 'user', text: 'Thêm cột số lượng vào bảng đơn hàng', ts: 1 }, done('Đã thêm cột SoLuong vào bảng DonHang, tự tính ThanhTien = SoLuong × DonGia.')] });
  e.store.save(old1);
  const old2 = e.create({ project: proj, title: 'Đăng nhập' });
  Object.assign(old2, { memo: { text: '- Đã chốt: đăng nhập bằng số điện thoại + OTP.\n- Đã xong: trang /login.', upTo: 2, at: 1 }, messages: [{ role: 'user', text: 'Làm trang đăng nhập', ts: 1 }, done('Xong trang đăng nhập.')] });
  e.store.save(old2);
  const other = e.create({ title: 'Chuyện khác' });
  Object.assign(other, { messages: [{ role: 'user', text: 'Viết thơ', ts: 1 }, done('Bài thơ BÍ_MẬT')] }); e.store.save(other);

  const t = e.create({ project: proj });
  await e.send(t.id, { text: 'Thêm tính năng sửa số lượng' });
  const first = codex.inputs[0];
  assert.match(first, /BỐI CẢNH DỰ ÁN «QuanLyMuaHang»/);
  assert.match(first, /ThanhTien = SoLuong × DonGia/);
  assert.match(first, /OTP/);
  assert.doesNotMatch(first, /BÍ_MẬT/, 'không lẫn đoạn chat ngoài dự án');
  assert.match(first, /Thêm tính năng sửa số lượng/);
  await e.send(t.id, { text: 'Thêm nút lưu' });
  assert.doesNotMatch(codex.inputs[1], /BỐI CẢNH DỰ ÁN/);
});

test('phiên Codex quá dài + đã có ghi nhớ → lượt sau mở phiên gọn (ghi nhớ + tin gần đây)', () => {
  const { e } = setup();
  const t = e.create({ title: 'Dài' });
  const msgs = [];
  for (let i = 0; i < 20; i++) msgs.push({ role: 'user', text: 'Câu ' + i, ts: i * 2 }, { ...done('Đáp ' + i), ts: i * 2 + 1, usage: { inputTokens: 120000 } });
  Object.assign(t, { codexThread: 'cx-old', messages: msgs, memo: { text: 'Ghi nhớ: dự án dùng bảng DonHang.', upTo: 32, at: 1 } });
  e.store.save(t);
  assert.equal(e._maybeRoll(t.id), true);
  const after = e.store.get(t.id);
  assert.equal(after.codexThread, null); assert.equal(after.carryHistory, true);
  // phiên còn nhỏ / chưa có ghi nhớ → giữ nguyên
  const s = e.create({ title: 'Ngắn' });
  Object.assign(s, { codexThread: 'cx-2', messages: msgs.map((m) => (m.usage ? { ...m, usage: { inputTokens: 30000 } } : m)), memo: { text: 'x'.repeat(50), upTo: 32, at: 1 } });
  e.store.save(s);
  assert.equal(e._maybeRoll(s.id), false);
  const c = e.create({ title: 'ChatGPT Work' });
  Object.assign(c, { origin: 'codex', codexThread: 'cx-3', messages: msgs, memo: { text: 'x'.repeat(50), upTo: 32, at: 1 } });
  e.store.save(c);
  assert.equal(e._maybeRoll(c.id), false, 'đoạn chat của ChatGPT Work giữ phiên');
});

test('danh sách đoạn chat dùng lại kết quả khi file không đổi', () => {
  const { e } = setup();
  const t = e.create({ title: 'A' });
  e.store.list();
  const orig = fs.readFileSync; let reads = 0;
  fs.readFileSync = function (...a) { if (String(a[0]).endsWith(t.id + '.json')) reads++; return orig.apply(this, a); };
  try { e.store.list(); e.store.list(); } finally { fs.readFileSync = orig; }
  assert.equal(reads, 0);
  t.title = 'B'; e.store.save(t);
  assert.equal(e.store.list().find((x) => x.id === t.id).title, 'B');
});

test('đếm số request gọi model mỗi lượt (theo báo token của Codex) và ghi _turns.log', async () => {
  const { e, codex } = setup();
  codex.request = async function (method, p) {
    this.calls.push(method);
    if (method === 'thread/start') return { thread: { id: 'cx-n' } };
    if (method === 'turn/start') {
      setTimeout(() => {
        for (const n of [30000, 32000, 35000]) this.emit('notification', 'thread/tokenUsage/updated', { threadId: p.threadId, turnId: 'tq', tokenUsage: { last: { inputTokens: n, cachedInputTokens: n - 2000, outputTokens: 200 } } });
        this.emit('notification', 'item/completed', { threadId: p.threadId, item: { type: 'agentMessage', id: 'a', text: 'Xong.' } });
        this.emit('notification', 'turn/completed', { threadId: p.threadId, turn: { id: 'tq', status: 'completed', items: [] } });
      }, 5);
      return { turn: { id: 'tq' } };
    }
    return {};
  };
  const t = e.create({ title: 'Đếm' });
  await e.send(t.id, { text: 'Làm việc nhiều bước' });
  const m = e.store.get(t.id).messages.at(-1);
  assert.equal(m.requests, 3); assert.equal(m.tokensIn, 97000); assert.equal(m.tokensCached, 91000);
  const line = JSON.parse(fs.readFileSync(e.store.turnLogPath(), 'utf8').trim().split('\n').at(-1));
  assert.equal(line.requests, 3); assert.equal(line.chat, t.id); assert.equal(line.lastRequestTokens, 35000);
});

// ---------- Đợt 2: tóm tắt sống theo dự án, phiên gọn từ 40k ----------
const http = require('http');
const simi = require('../src/simi');

test('tóm tắt sống: cập nhật nền sau khi đoạn chat trong dự án xong; đoạn mới nạp tóm tắt (không nạp lại lịch sử các đoạn cũ)', async (t) => {
  let asked = null;
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    asked = JSON.parse(b);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: '## Mục tiêu\n- App quản lý mua hàng\n## Quyết định đã chốt\n- Thành tiền = Số lượng × Đơn giá, làm tròn 1.000đ\n## Trạng thái hiện tại\n- Xong cột SoLuong\n## Việc đang chờ\n- Nút lưu\n## Tệp và đường dẫn quan trọng\n- src/DonHang.js' }] }] }));
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const auth = simi.gatewayAuth; const cfg = simi.readCodexConfig;
  simi.gatewayAuth = () => ({ baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, key: 'k' });
  simi.readCodexConfig = () => ({ defaultModel: 'gpt-6-sol' });
  t.after(() => { srv.close(); simi.gatewayAuth = auth; simi.readCodexConfig = cfg; });

  const { e, codex, proj } = setup();
  const old = e.create({ project: proj, title: 'Sửa số lượng' });
  Object.assign(old, { messages: [
    { role: 'user', text: 'Thêm tính năng sửa số lượng và tự tính thành tiền, làm tròn 1.000đ', ts: 1 },
    done('Đã thêm: Thành tiền = Số lượng × Đơn giá, làm tròn tới 1.000đ. File src/DonHang.js. ' + 'Chi tiết thay đổi. '.repeat(20)),
  ] });
  e.store.save(old);
  const r = await e.updateProjectSummary(old.id);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(asked.input[0].content[0].text, /làm tròn 1\.000đ/);
  assert.match(asked.instructions, /Quyết định đã chốt/);
  // không có gì mới → không gọi lại
  asked = null;
  assert.equal((await e.updateProjectSummary(old.id)).skipped, 'short');
  assert.equal(asked, null);

  const t2 = e.create({ project: proj });
  await e.send(t2.id, { text: 'Thành tiền làm tròn thế nào nhỉ?' });
  const first = codex.inputs.at(-1);
  assert.match(first, /tóm tắt sống của dự án/);
  assert.match(first, /làm tròn 1\.000đ/);
  assert.doesNotMatch(first, /Chi tiết thay đổi\. Chi tiết thay đổi\./, 'không nạp lại lịch sử đoạn cũ');
  assert.match(first, /doan-chat/, 'chỉ đường tới ghi nhớ từng đoạn để đọc khi cần');
  const files = fs.readdirSync(e.readProjectSummary(proj).detailDir);
  assert.equal(files.length, 1);
  assert.match(files[0], /Sửa số lượng/);
});

test('phiên gọn từ 40k token; đoạn chat ít chữ (phình do kết quả công cụ) gọn được cả khi chưa có Ghi nhớ', () => {
  const { e } = setup();
  const t = e.create({ title: 'Nhiều bước' });
  Object.assign(t, { codexThread: 'cx-big', messages: [{ role: 'user', text: 'Đăng 3 bài lên Sapo', ts: 1 }, { ...done('Đã đăng 3 bài.'), usage: { inputTokens: 45000 } }] });
  e.store.save(t);
  assert.equal(e._maybeRoll(t.id), true);
  const s = e.create({ title: 'Vừa' });
  Object.assign(s, { codexThread: 'cx-mid', messages: [{ role: 'user', text: 'hi', ts: 1 }, { ...done('chào'), usage: { inputTokens: 30000 } }] });
  e.store.save(s);
  assert.equal(e._maybeRoll(s.id), false, 'dưới 40k giữ phiên');
});

// ---------- Đợt 3: giữ Codex chạy sẵn giữa các lượt (đoạn chat của app), đường nhanh cho câu nhẹ ----------
test('đoạn chat của app: xong lượt GIỮ Codex + phiên (lượt sau không nạp lại); đoạn chat của ChatGPT Work vẫn nhả phiên', async () => {
  const { e, codex } = setup();
  let stops = 0; codex.stop = () => { stops++; };
  const t = e.create({ title: 'App' });
  await e.send(t.id, { text: 'Viết giúp anh 3 dòng mô tả sản phẩm máy lọc nước' });
  await e.send(t.id, { text: 'Thêm 1 dòng về bảo hành' });
  assert.equal(stops, 0, 'không tắt Codex sau mỗi lượt');
  assert.equal(codex.calls.filter((m) => m === 'thread/start').length, 1);
  assert.equal(codex.calls.filter((m) => m === 'thread/resume').length, 0, 'lượt 2 dùng luôn phiên đang nạp');
  const w = e.create({ title: 'Work' }); Object.assign(w, { origin: 'codex', codexThread: 'cx-work' }); e.store.save(w);
  await e.send(w.id, { text: 'Viết thêm 1 đoạn kết' });
  assert.equal(stops, 1, 'đoạn chat ChatGPT Work: nhả phiên như cũ');
});

test('trạng thái Computer Use đọc 1 lần / lần khởi động Codex, không chặn mỗi lượt', async () => {
  const { e, codex } = setup();
  let n = 0; codex.plugins = async () => { n++; return { plugins: [] }; };
  await e.computerUse(); await e.computerUse(); await e.computerUse();
  assert.equal(n, 1);
  codex.gen++; await e.computerUse();
  assert.equal(n, 2, 'Codex khởi động lại → đọc lại');
  // Codex chậm: lượt không chờ quá 2,5 giây
  codex.gen++; codex.plugins = () => new Promise(() => {});
  const t0 = Date.now(); await e.computerUse();
  assert.ok(Date.now() - t0 < 3000);
});

test('phiên đang nạp sẵn mà lời dặn / cấu hình đổi (vd đổi sang model Claude) → nhả rồi nạp lại với cấu hình mới', async () => {
  const { e, codex } = setup();
  const t = e.create({ title: 'Đổi model', model: 'gpt-6-sol' });
  await e.send(t.id, { text: 'Viết giúp anh 3 dòng mô tả sản phẩm máy lọc nước' });
  await e.send(t.id, { text: 'Viết thêm 1 dòng nữa về bảo hành 2 năm' });
  assert.equal(codex.calls.filter((m) => m === 'thread/resume').length, 0, 'cấu hình không đổi → dùng luôn phiên đang nạp');
  e.update(t.id, { model: 'cc/claude-opus-5-5' });
  await e.send(t.id, { text: 'Viết lại cả đoạn cho trang trọng hơn một chút' });
  assert.ok(codex.calls.includes('thread/unsubscribe'), 'nhả phiên cũ');
  assert.equal(codex.calls.filter((m) => m === 'thread/resume').length, 1, 'nạp lại với lời dặn mới');
});

test('tóm tắt dự án: lượt mới trong 2 phút → hẹn tóm lại (không sót quyết định cuối); đổi tên đoạn chat không sinh 2 file', async (t) => {
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: '## Mục tiêu\n- App mua hàng\n## Quyết định đã chốt\n- Làm tròn 1.000đ\n## Trạng thái hiện tại\n- Xong\n## Việc đang chờ\n- Không\n## Tệp\n- x' }] }] }));
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const auth = simi.gatewayAuth; const cfg = simi.readCodexConfig;
  simi.gatewayAuth = () => ({ baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, key: 'k' });
  simi.readCodexConfig = () => ({ defaultModel: 'gpt-6-sol' });
  const { e, proj } = setup();
  t.after(() => { srv.close(); simi.gatewayAuth = auth; simi.readCodexConfig = cfg; for (const tm of (e.projTimers || new Map()).values()) clearTimeout(tm); });
  const c = e.create({ project: proj, title: 'Tên cũ' });
  c.messages = [{ role: 'user', text: 'Chốt làm tròn 1.000đ cho thành tiền nhé', ts: 1 }, done('Đã chốt làm tròn 1.000đ. ' + 'Ghi chú. '.repeat(30))];
  e.store.save(c);
  assert.equal((await e.updateProjectSummary(c.id)).ok, true);
  const c2 = e.store.get(c.id);
  c2.title = 'Tên mới';
  c2.messages.push({ role: 'user', text: 'Đổi: làm tròn 500đ thôi', ts: 3 }, done('Đã đổi sang làm tròn 500đ. ' + 'Chi tiết. '.repeat(30)));
  e.store.save(c2);
  assert.equal((await e.updateProjectSummary(c.id)).skipped, 'recent');
  assert.equal(e.projTimers.size, 1, 'đã hẹn tóm lại');
  assert.equal((await e.updateProjectSummary(c.id, { force: true })).ok, true);
  const files = fs.readdirSync(e.readProjectSummary(proj).detailDir);
  assert.deepEqual(files.length, 1, files.join(', '));
  assert.match(files[0], /Tên mới/);
});
