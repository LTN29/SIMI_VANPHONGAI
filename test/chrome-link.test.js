// SIMI cho Chrome → Văn Phòng AI: extension gửi đoạn chat về cổng 127.0.0.1 (mã bí mật ghi trong thư mục extension),
// app thêm / cập nhật đoạn chat trong nhóm "Từ SIMI cho Chrome"; người dùng chat tiếp trong app thì không bị ghi đè.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ChromeLink } = require('../src/chrome-link');
const { ChatEngine } = require('../src/chat');

function setup() {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-chrome-'));
  const ext = path.join(ud, 'browser-extension'); fs.mkdirSync(ext);
  const events = [];
  const e = new ChatEngine({ userData: ud, getConfig: () => ({}), emit: (x) => events.push(x), defaultDir: () => ud, codex: { loaded: new Set(), on() {}, off() {} } });
  const link = new ChromeLink({ onChat: (c) => e.importChrome(c), dir: () => ext });
  return { e, link, ext, events };
}
const post = (link, body, headers = {}) => fetch(`http://127.0.0.1:${link.port}/v1/chrome-chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-vp-token': link.token, ...headers }, body: JSON.stringify(body) });
const chat = (msgs, extra = {}) => ({ id: 'c-abc123', title: 'So giá nồi chiên', model: 'claude-opus-5-5', msgs, ...extra });

test('ghi cổng + mã vào thư mục extension; sai mã hoặc trang web lạ → từ chối', async (t) => {
  const { link, ext } = setup(); await link.listen(); t.after(() => link.stop());
  const f = JSON.parse(fs.readFileSync(path.join(ext, 'vp-link.json'), 'utf8'));
  assert.equal(f.port, link.port); assert.equal(f.token, link.token);
  assert.equal((await post(link, chat([{ role: 'user', text: 'x', ts: 1 }]), { 'x-vp-token': 'sai' })).status, 401);
  assert.equal((await post(link, chat([{ role: 'user', text: 'x', ts: 1 }]), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(link, { id: '../../x', msgs: [] })).status, 400);
});

test('đoạn chat mới → thêm vào nhóm Từ Chrome; gửi lại sau lượt mới → cập nhật đúng đoạn đó', async (t) => {
  const { e, link, events } = setup(); await link.listen(); t.after(() => link.stop());
  const m1 = [{ role: 'user', text: 'So giá nồi chiên trên Shopee', ts: 100 }, { role: 'assistant', text: 'Trong này có: 1. …', ts: 101 }];
  const r = await post(link, chat(m1, { origin: undefined })); assert.equal(r.status, 200);
  const { threadId } = await r.json();
  let th = e.store.get(threadId);
  assert.equal(th.origin, 'chrome'); assert.equal(th.title, 'So giá nồi chiên'); assert.equal(th.messages.length, 2);
  assert.equal(th.messages[1].blocks[0].text, 'Trong này có: 1. …'); assert.equal(th.carryHistory, true);
  assert.ok(events.some((x) => x.type === 'chrome-chat' && x.created));
  // extension chỉ giữ 40 tin gần nhất: gửi thiếu tin đầu vẫn không làm mất tin cũ
  await post(link, chat([m1[1], { role: 'user', text: 'Taobao thì sao?', ts: 102 }, { role: 'assistant', text: 'Taobao rẻ hơn 20%.', ts: 103 }]));
  th = e.store.get(threadId);
  assert.deepEqual(th.messages.map((m) => m.ts), [100, 101, 102, 103]);
  assert.equal(e.store.list().filter((x) => x.origin === 'chrome').length, 1);
});

test('đã chat tiếp trong app → phần extension gửi sau vào đoạn mới, không ghi đè', async (t) => {
  const { e, link } = setup(); await link.listen(); t.after(() => link.stop());
  const m1 = [{ role: 'user', text: 'Tìm mẫu A', ts: 100 }, { role: 'assistant', text: 'Có 3 shop bán.', ts: 101 }];
  const { threadId } = await (await post(link, chat(m1))).json();
  const th = e.store.get(threadId);
  th.messages.push({ role: 'user', text: 'Lập bảng giúp tôi', ts: 200 }, { role: 'assistant', blocks: [{ kind: 'text', text: 'Bảng…' }], ts: 201, status: 'done' });
  e.store.save(th);
  await post(link, chat([...m1, { role: 'user', text: 'Xem thêm Lazada', ts: 300 }, { role: 'assistant', text: 'Lazada có 2 shop.', ts: 301 }]));
  assert.equal(e.store.get(threadId).messages.length, 4, 'đoạn đã chat tiếp giữ nguyên');
  const all = e.store.list().filter((x) => x.origin === 'chrome');
  assert.equal(all.length, 2);
  const next = e.store.get(all.find((x) => x.id !== threadId).id);
  assert.deepEqual(next.messages.map((m) => m.ts), [300, 301]);
  assert.match(next.title, /\(tiếp\)$/);
});

test('extension lấy danh sách dự án; chọn dự án → đoạn chat nằm trong dự án; thư mục lạ bị bỏ qua', async (t) => {
  const { e, link, ext } = setup();
  const proj = path.join(path.dirname(ext), 'QuanLyMuaHang'); fs.mkdirSync(proj);
  e.getConfig = () => ({ chatProjects: [{ name: 'QuanLyMuaHang', dir: proj }] });
  link.onProjects = () => e.knownProjects();
  await link.listen(); t.after(() => link.stop());
  const r = await fetch(`http://127.0.0.1:${link.port}/v1/projects`, { headers: { 'x-vp-token': link.token } });
  const { projects } = await r.json();
  assert.deepEqual(projects.map((p) => p.name), ['QuanLyMuaHang']);
  const m1 = [{ role: 'user', text: 'Tóm tắt trang này', ts: 10 }, { role: 'assistant', text: 'Trang có 3 phần.', ts: 11 }];
  const { threadId } = await (await post(link, chat(m1, { project: proj }))).json();
  assert.equal(e.store.get(threadId).project, proj);
  await post(link, chat(m1, { project: 'C:\\\\Windows\\\\System32' }));
  assert.equal(e.store.get(threadId).project, proj, 'thư mục không phải dự án → giữ nguyên');
  await post(link, chat(m1, { project: '' }));
  assert.equal(e.store.get(threadId).project, '', 'chọn lại "Đoạn chat chung"');
});
