// Bài thi Chat – phần app (12/2026): phân loại nhanh / công cụ trên 88 câu (3 bộ: bộ dựng luật + 2 bộ kiểm tra viết sau),
// phân loại lỗi + câu báo dễ hiểu có mã truy vết, tự thử lại 1 lần khi lượt bị ngắt vì lỗi tạm thời trước khi dùng công cụ
// (không thử lại khi đã chạy công cụ), chống báo xong giả (câu trả lời nhắc file không có trên máy), giữ stderr của Codex.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-eval-codex-'));
process.env.CODEX_HOME = home;
const { ChatEngine } = require('../src/chat');
const { routeTurn, saysNoTool } = require('../src/chat-route');
const { classifyError, explainError, redact } = require('../src/chat-errors');
const { CodexAppServer } = require('../src/codex-server');

function threadWith(prev) {
  const msgs = [{ role: 'user', text: 'Làm báo cáo doanh thu tháng 10' }];
  if (prev === 'tools') msgs.push({ role: 'assistant', status: 'done', blocks: [{ kind: 'step', title: 'Chạy lệnh' }, { kind: 'text', text: 'Đã xong bước 1' }] });
  else if (prev === 'files') msgs.push({ role: 'assistant', status: 'done', blocks: [{ kind: 'step', title: 'Tạo file' }, { kind: 'text', text: 'Đã tạo D:/bao-cao-t10.xlsx' }], files: ['D:/bao-cao-t10.xlsx'] });
  else msgs.push({ role: 'assistant', status: 'done', fast: true, blocks: [{ kind: 'text', text: 'Dạ' }] });
  msgs.push({ role: 'user', text: '…' }, { role: 'assistant', status: 'running', blocks: [] });
  return { origin: '', messages: msgs };
}

test('phân loại nhanh / công cụ: 100 câu thật (chào, kiến thức, viết, giá / tin hiện tại, link, file, ảnh, web, máy, nối tiếp, nói vòng vo, sheet / Dashboard) đều đúng', () => {
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'chat-route-cases.json'), 'utf8'));
  assert.ok(cases.length >= 80);
  const wrong = [];
  for (const c of cases) {
    const atts = (c.atts || []).map((p) => ({ path: p, image: !!c.img }));
    const r = routeTurn(threadWith(c.prev), c.text, atts, [], { fileOk: (a) => /\.(png|jpe?g|webp|gif)$/i.test(a.path) });
    if ((r.fast ? 'fast' : 'tools') !== c.want) wrong.push(`${c.id} "${c.text}" → ${r.fast ? 'fast' : 'tools'} (${r.reason})`);
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('phân loại lỗi: 8 loại + câu báo có bước tiếp theo, che bí mật, có mã truy vết khi chưa rõ nguyên nhân', () => {
  const table = [
    ['stream disconnected before completion: error sending request', 'transient'], ['unexpected status 503 Service Unavailable', 'transient'],
    ['429 Too Many Requests', 'transient'], ['401 Unauthorized: invalid api key', 'auth'], ['Trang yêu cầu captcha để tiếp tục', 'auth'],
    ['exec_command failed: Access is denied', 'permission'], ['ENOENT: no such file or directory, open D:/x.xlsx', 'not_found'],
    ['400 Bad Request: invalid parameter max_chars', 'bad_input'], ['context window exceeded: maximum context length', 'bad_input'],
    ['MCP server simi_browser failed to start: timed out', 'tool_unavailable'], ['Codex dừng đột ngột: Codex app-server đã dừng', 'tool_unavailable'],
    ['model returned an empty response', 'model_error'], ['điều gì đó lạ', 'unknown'],
  ];
  for (const [raw, kind] of table) assert.equal(classifyError(raw), kind, raw);
  assert.equal(redact('Authorization: Bearer sk-abcdef1234567890abcdef token=abcdef123456'), 'Authorization: Bearer *** token=***');
  const e = explainError('điều gì đó lạ với Bearer sk-1234567890abcdefghij', { model: 'GPT 6', trace: 'th-1.tu-2' });
  assert.equal(e.kind, 'unknown');
  assert.match(e.text, /Bấm gửi lại/);
  assert.match(e.text, /Mã truy vết: th-1\.tu-2/);
  assert.doesNotMatch(e.text, /sk-1234567890/);
  assert.doesNotMatch(explainError('503 Service Unavailable').text, /Chi tiết/, 'lỗi tạm thời không kèm chi tiết kỹ thuật');
});

class FakeCodex extends EventEmitter {
  constructor(script) { super(); this.loaded = new Set(); this.gen = 1; this.active = 0; this.calls = []; this.params = []; this.script = script; this.turns = 0; }
  async start() { return this.gen; }
  hold() { this.active++; } release() { this.active = Math.max(0, this.active - 1); }
  stop() {} respond() {} respondError() {}
  async plugins() { return { plugins: [] }; } async mcpServers() { return []; }
  async request(method, p) {
    this.calls.push(method); this.params.push(p);
    if (method === 'thread/start') return { thread: { id: 'cx-eval-1' } };
    if (method === 'turn/start') { this.turns += 1; const n = this.turns; setTimeout(() => this.script(this, p, n), 5); return { turn: { id: `turn-${n}` } }; }
    return {};
  }
}
function engine(codex) {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-eval-ud-'));
  const dir = path.join(ud, 'du-an'); fs.mkdirSync(dir);
  process.env.VP_TURN_RETRY_MS = '10';
  const e = new ChatEngine({ userData: ud, getConfig: () => ({ chatProjects: [{ name: 'du-an', dir }] }), emit: () => {}, defaultDir: () => ud, codex });
  const t = e.create({ project: dir });
  const log = () => fs.readFileSync(path.join(ud, 'chats', '_turns.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
  return { e, t, dir, log };
}
const done = (c, p, n, text) => {
  c.emit('notification', 'item/completed', { threadId: p.threadId, turnId: `turn-${n}`, item: { type: 'agentMessage', id: `a${n}`, text } });
  c.emit('notification', 'turn/completed', { threadId: p.threadId, turn: { id: `turn-${n}`, status: 'completed', items: [] } });
};
const failed = (c, p, n, message) => c.emit('notification', 'turn/completed', { threadId: p.threadId, turn: { id: `turn-${n}`, status: 'failed', error: { message }, items: [] } });

test('lượt bị ngắt vì lỗi tạm thời trước khi dùng công cụ → tự gửi lại 1 lần cùng phiên, người dùng nhận kết quả; log có mã truy vết + retried', async () => {
  const codex = new FakeCodex((c, p, n) => (n === 1 ? failed(c, p, n, 'stream disconnected before completion: error sending request for url') : done(c, p, n, 'Dạ, đây là bản tóm tắt.')));
  const { e, t, log } = engine(codex);
  const r = await e.send(t.id, { text: 'tóm tắt giúp anh file D:/bao-cao.pdf' });
  assert.equal(r.ok, true, r.message.error);
  assert.equal(codex.calls.filter((m) => m === 'turn/start').length, 2);
  assert.match(codex.params.filter((x) => x && x.input && x.threadId).at(-1).input[0].text, /bị ngắt do lỗi kết nối/);
  assert.equal(r.message.retried, 1);
  assert.ok(!r.message.blocks.some((b) => b.id === 'auto-retry'), 'bỏ dòng "đang thử lại" khi đã xong');
  const l = log();
  assert.equal(l.retried, 1);
  assert.equal(l.trace, 'cx-eval-1.turn-2');
  assert.equal(l.route, 'file trên máy');
});

test('đã chạy công cụ rồi mới lỗi → KHÔNG tự gửi lại (tránh làm 2 lần việc có tác dụng phụ); báo lỗi dễ hiểu + loại lỗi', async () => {
  const codex = new FakeCodex((c, p, n) => {
    c.emit('notification', 'item/completed', { threadId: p.threadId, turnId: `turn-${n}`, item: { type: 'commandExecution', id: 'cmd1', command: 'python gui-mail.py', status: 'completed', aggregatedOutput: 'ok', exitCode: 0 } });
    failed(c, p, n, 'unexpected status 503 Service Unavailable');
  });
  const { e, t, log } = engine(codex);
  const r = await e.send(t.id, { text: 'gửi mail báo giá cho khách theo file D:/kh.xlsx' });
  assert.equal(r.ok, false);
  assert.equal(codex.calls.filter((m) => m === 'turn/start').length, 1);
  assert.match(r.message.error, /Máy chủ AI tạm thời chậm/);
  assert.equal(log().errorKind, 'transient');
});

test('chống báo xong giả: câu trả lời nhắc file kết quả không có trên máy → thêm ghi chú cho người dùng + ghi log', async () => {
  const codex = new FakeCodex((c, p, n) => done(c, p, n, 'Em đã lưu báo cáo tại D:\\khong-co-that\\bao-cao-thang-11.xlsx ạ.'));
  const { e, t, log, dir } = engine(codex);
  const real = path.join(dir, 'that.xlsx'); fs.writeFileSync(real, 'x');
  const r = await e.send(t.id, { text: 'làm báo cáo tháng 11 ra file Excel' });
  assert.equal(r.ok, true);
  const note = r.message.blocks.find((b) => b.kind === 'note' && /không có/.test(b.text));
  assert.ok(note, 'có ghi chú file không có');
  assert.match(note.text, /bao-cao-thang-11\.xlsx/);
  assert.equal(log().missingFiles, 1);
  // file có thật thì không cảnh báo
  const codex2 = new FakeCodex((c, p, n) => done(c, p, n, `Xong: ${real}`));
  const x = engine(codex2);
  fs.writeFileSync(path.join(x.dir, 'that.xlsx'), 'x');
  const r2 = await x.e.send(x.t.id, { text: 'làm báo cáo ra file Excel' });
  assert.ok(!r2.message.blocks.some((b) => b.kind === 'note' && /không có/.test(b.text)));
});

test('stderr của Codex: giữ dòng lỗi (đã che key) → báo qua sự kiện + kèm vào câu "Codex đã dừng"', async () => {
  if (process.platform === 'win32') return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-fake-codex-'));
  const bin = path.join(dir, 'codex');
  fs.writeFileSync(bin, `#!/usr/bin/env node\nprocess.stderr.write('warning: Model metadata for x not found\\n');\nprocess.stderr.write('2026-12-20T01:00:00Z ERROR codex_core::mcp: MCP server simi_browser failed to start (Bearer sk-abcdefghijklmnop1234)\\n');\nsetTimeout(() => process.exit(3), 50);\n`);
  fs.chmodSync(bin, 0o755);
  const srv = new CodexAppServer(() => bin);
  const lines = [];
  srv.on('stderr', (l) => lines.push(l));
  srv.on('exit', () => {});
  const err = await srv._start().then(() => null, (e2) => e2);
  assert.ok(err, 'khởi động thất bại');
  assert.match(err.message, /đã dừng \(mã 3\): .*MCP server simi_browser failed to start/);
  assert.doesNotMatch(err.message, /sk-abcdefghijklmnop1234/);
  assert.equal(lines.length, 1, 'bỏ dòng nhiễu metadata, giữ dòng ERROR');
});

test('nhận ra lời "không có công cụ" của model (để đường nhanh chuyển Codex), không nhầm câu kiến thức', () => {
  const refusals = [
    'Mình chưa thể sửa trực tiếp sheet “Dashboard tổng quan” trong phiên này vì không có công cụ chỉnh và lưu workbook Excel.',
    'Khi có công cụ chỉnh sửa Excel, mình sẽ thiết lập các bộ lọc Shop, Thời gian.',
    'Dạ, hiện em không có quyền truy cập file trên máy anh.',
    'Ở chế độ này em không thể mở link.',
    'Em chưa thể tra cứu giá vàng hôm nay.',
    'Lượt sau sẽ có công cụ.',
  ];
  const answers = [
    'Excel không có công cụ dịch tự động, anh dùng Google Dịch nhé.',
    'Nếu không có quyền truy cập, anh nhờ IT cấp quyền.',
    'Trong phiên bản Excel 2016 không có hàm XLOOKUP.',
    'Mình gợi ý 3 cách lọc dữ liệu: dùng Slicer, dùng FILTER, dùng Pivot.',
    'Dạ, VAT là thuế gián thu.',
    'Em chào anh! Em có thể giúp gì ạ?',
  ];
  for (const s of refusals) assert.equal(saysNoTool(s), true, s);
  for (const s of answers) assert.equal(saysNoTool(s), false, s);
});
