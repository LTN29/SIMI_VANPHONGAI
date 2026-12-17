// Ảnh công cụ tạo lưu trên kho ảnh Gateway: thẻ ảnh hiện từ link (không có file trong outputs), phương án xong trước
// hiện trước (sổ simi-image-live.jsonl), bấm tải mới lưu file và kiểm mã SHA-256, _turns.log có mức suy nghĩ thực tế,
// thời gian AI ngoài công cụ, vẽ / kiểm tra / lưu kho, thời gian link → hiện xem trước.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { EventEmitter } = require('events');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-media-codex-'));
process.env.CODEX_HOME = home;
const { ChatEngine } = require('../src/chat');
const { MediaCache, dirKey } = require('../src/media-cache');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ORIGINAL = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(5000, 3)]);
const PREVIEW = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 1)]);
const LIGHT = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1500, 2)]);
const ID1 = 'Aaaaaaaaaaaaaaaaaaaaaaa1'; const ID2 = 'Bbbbbbbbbbbbbbbbbbbbbbb2';

function fakeGateway() {
  const calls = [];
  const fetchImpl = async (url, opt) => {
    calls.push({ url, auth: opt.headers.authorization });
    const m = url.match(/\/v1\/media\/images\/([\w-]{24})\/(preview|light|original)$/);
    if (!m) return new Response('{}', { status: 404 });
    if (opt.headers.authorization !== 'Bearer k-team') return new Response(JSON.stringify({ error: { message: 'Ảnh thuộc team khác' } }), { status: 403 });
    const body = m[2] === 'preview' ? PREVIEW : m[2] === 'light' ? LIGHT : ORIGINAL;
    return new Response(body, { status: 200, headers: { 'content-type': m[2] === 'original' ? 'image/png' : 'image/jpeg', ...(m[2] === 'original' ? { 'x-simi-media-sha256': sha(ORIGINAL) } : {}) } });
  };
  return { calls, fetchImpl };
}

test('kho ảnh trong app: xem trước có xác thực + đệm (không phải outputs); tải bản gốc kiểm SHA-256, sai mã thì từ chối; team khác bị chặn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-mc-'));
  const g = fakeGateway();
  const mc = new MediaCache({ dir: path.join(dir, 'cache'), getGateway: () => 'https://ai.simi.vn', getAuth: () => ({ key: 'k-team', clientId: 'c1' }), fetchImpl: g.fetchImpl });
  const p1 = await mc.get(ID1, 'preview');
  assert.equal(p1.status, 200);
  assert.deepEqual(p1.data, PREVIEW);
  const p2 = await mc.get(ID1, 'preview');
  assert.equal(p2.cached, true, 'lần 2 lấy từ bộ đệm, không gọi Gateway');
  assert.equal(g.calls.length, 1);
  assert.equal(g.calls[0].url, `https://ai.simi.vn/v1/media/images/${ID1}/preview`);
  const out = path.join(dir, 'chat', 'outputs');
  const saved = await mc.saveTo(ID1, 'original', out, { expectSha256: sha(ORIGINAL) });
  assert.equal(saved.verified, true);
  assert.equal(sha(fs.readFileSync(saved.path)), sha(ORIGINAL));
  assert.match(path.basename(saved.path), /^anh-Aaaaaaaa-goc\.png$/);
  const again = await mc.saveTo(ID1, 'original', out, { expectSha256: sha(ORIGINAL) });
  assert.notEqual(again.path, saved.path, 'không ghi đè file đã tải');
  const light = await mc.saveTo(ID1, 'light', out);
  assert.match(light.path, /-nhe\.jpg$/);
  await assert.rejects(mc.saveTo(ID1, 'original', out, { expectSha256: 'f'.repeat(64) }), /không khớp mã kiểm tra/);
  const other = new MediaCache({ dir: path.join(dir, 'c2'), getGateway: () => 'https://ai.simi.vn', getAuth: () => ({ key: 'k-other' }), fetchImpl: g.fetchImpl });
  const denied = await other.get(ID2, 'preview');
  assert.equal(denied.status, 403);
  assert.match(denied.error, /team khác/);
  assert.equal((await new MediaCache({ dir, getGateway: () => '', getAuth: () => ({}), fetchImpl: g.fetchImpl }).get(ID1, 'preview')).status, 401);
  assert.equal((await mc.get('../../etc/passwd', 'preview')).status, 400);
});

class FakeCodex extends EventEmitter {
  constructor(script) { super(); this.loaded = new Set(); this.gen = 1; this.active = 0; this.calls = []; this.params = []; this.script = script; }
  async start() { return this.gen; }
  hold() { this.active++; } release() { this.active = Math.max(0, this.active - 1); }
  stop() {} respond() {} respondError() {}
  async plugins() { return { plugins: [] }; } async mcpServers() { return []; }
  async request(method, p) {
    this.calls.push(method); this.params.push(p);
    if (method === 'thread/start') return { thread: { id: 'cx-media-1' } };
    if (method === 'turn/start') { setTimeout(() => this.script(this, p), 5); return { turn: { id: 'turn-1' } }; }
    return {};
  }
}

test('lượt tạo ảnh: phương án xong trước hiện ngay (trước khi công cụ trả kết quả), thẻ ảnh từ link, outputs không có file mới tới khi bấm tải; _turns.log đủ số đo', async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-media-ud-'));
  const chatDir = path.join(ud, 'du-an');
  fs.mkdirSync(chatDir);
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  const live = path.join(home, 'logs', 'simi-image-live.jsonl');
  fs.writeFileSync(live, '');
  const day = new Date(); const dd = path.join(home, 'sessions', String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
  fs.mkdirSync(dd, { recursive: true });
  fs.writeFileSync(path.join(dd, 'rollout-2026-12-17T08-18-31-cx-media-1.jsonl'), JSON.stringify({ type: 'turn_context', payload: { model: 'cc/claude-opus-5-5', effort: 'high' } }) + '\n');
  const events = [];
  const result = (variants) => ({ ok: true, storage: 'gateway', id: ID1, preview_url: `https://ai.simi.vn/v1/media/i/${ID1}/preview?e=1&s=x`, width: 1024, height: 1024, bytes: ORIGINAL.length, preview_bytes: PREVIEW.length, light_bytes: LIGHT.length, sha256: sha(ORIGINAL), check: { ok: true, notes: 'Chữ giữ nguyên.' }, timings: { draw_ms: 21000, check_ms: 3100, store_ms: 420, total_ms: 25000 }, variants });
  const codex = new FakeCodex((c, p) => {
    const n = (m, item) => c.emit('notification', m, { threadId: p.threadId, turnId: 'turn-1', item });
    c.emit('notification', 'thread/tokenUsage/updated', { threadId: p.threadId, turnId: 'turn-1', tokenUsage: { last: { inputTokens: 52000, cachedInputTokens: 0, outputTokens: 500 } } });
    n('item/started', { type: 'mcpToolCall', id: 'tool-1', server: 'simi_browser', tool: 'image_generate', status: 'inProgress', arguments: { output_path: path.join(chatDir, 'outputs', 'a.png') } });
    // phương án 2 xong trước: công cụ ghi sổ (mã thư mục đoạn chat, không đường dẫn)
    setTimeout(() => fs.appendFileSync(live, JSON.stringify({ at: new Date().toISOString(), call: 'c1', index: 1, total: 2, dirs: [dirKey(path.join(chatDir, 'outputs')), dirKey(chatDir)], id: ID2, width: 1024, height: 1024, bytes: ORIGINAL.length, preview_bytes: PREVIEW.length, light_bytes: LIGHT.length, sha256: sha(ORIGINAL) }) + '\n'), 50);
    setTimeout(() => {
      n('item/completed', { type: 'mcpToolCall', id: 'tool-1', server: 'simi_browser', tool: 'image_generate', status: 'completed', result: { content: [{ type: 'text', text: JSON.stringify(result([
        { id: ID1, width: 1024, height: 1024, bytes: ORIGINAL.length, preview_bytes: PREVIEW.length, light_bytes: LIGHT.length, sha256: sha(ORIGINAL), check: { ok: true, notes: 'Đạt.' } },
        { id: ID2, width: 1024, height: 1024, bytes: ORIGINAL.length, preview_bytes: PREVIEW.length, light_bytes: LIGHT.length, sha256: sha(ORIGINAL), check: { ok: false, notes: 'Sai dấu.' } }])) }] } });
      c.emit('notification', 'thread/tokenUsage/updated', { threadId: p.threadId, turnId: 'turn-1', tokenUsage: { last: { inputTokens: 53000, cachedInputTokens: 49000, outputTokens: 200 } } });
      n('item/completed', { type: 'agentMessage', id: 'a', text: `Xong rồi ạ.\n\n![](https://ai.simi.vn/v1/media/i/${ID1}/preview?e=1&s=x)` });
      c.emit('notification', 'turn/completed', { threadId: p.threadId, turn: { id: 'turn-1', status: 'completed', items: [] } });
    }, 1300);
  });
  const g = fakeGateway();
  const media = new MediaCache({ dir: path.join(ud, 'media-cache'), getGateway: () => 'https://ai.simi.vn', getAuth: () => ({ key: 'k-team' }), fetchImpl: g.fetchImpl });
  const e = new ChatEngine({ userData: ud, getConfig: () => ({ chatProjects: [{ name: 'du-an', dir: chatDir }] }), emit: (ev) => events.push({ ...ev, at: Date.now() }), defaultDir: () => ud, codex, media });
  const t = e.create({ project: chatDir });
  const sent = e.send(t.id, { text: 'Tạo 2 phương án banner Tết' });
  // giao diện hiện được bản xem trước ngay khi có link (phương án 2, trước khi công cụ trả kết quả)
  await new Promise((r) => { const iv = setInterval(() => { if (events.some((x) => x.ev === 'media')) { clearInterval(iv); r(); } }, 20); });
  const first = events.find((x) => x.ev === 'media');
  assert.deepEqual(first.media.map((x) => x.id), [ID2], 'phương án xong trước hiện trước');
  const toolDone = () => events.find((x) => x.ev === 'blocks' && x.blocks.some((b) => b.id === 'tool-1' && b.status === 'completed'));
  assert.equal(toolDone(), undefined, 'lúc đó công cụ chưa trả kết quả');
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(Number.isFinite(e.mediaShown(t.id, ID2)), 'đo thời gian link → hiện xem trước');
  const r = await sent;
  assert.equal(r.ok, true);
  const msg = r.message;
  assert.deepEqual(msg.media.map((x) => x.id), [ID2, ID1], 'không ghi đè: mỗi phương án 1 thẻ, giữ thứ tự xong');
  assert.equal(msg.media.find((x) => x.id === ID1).check.ok, true);
  assert.equal(msg.media.find((x) => x.id === ID2).check.notes, 'Sai dấu.');
  assert.ok(!fs.existsSync(path.join(chatDir, 'outputs')), 'outputs chưa có file nào trước khi bấm tải');
  assert.deepEqual(msg.files, [], 'không có thẻ file local');

  const saved = await e.saveMedia(t.id, ID2, 'original');
  assert.equal(path.dirname(saved.path), path.join(chatDir, 'outputs'));
  assert.equal(saved.verified, true);
  assert.equal(sha(fs.readFileSync(saved.path)), sha(ORIGINAL));
  await assert.rejects(e.saveMedia(t.id, 'C'.repeat(24), 'original'), /không thuộc đoạn chat/);

  const log = fs.readFileSync(path.join(ud, 'chats', '_turns.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).pop();
  assert.equal(log.requests, 2);
  assert.equal(log.effortChat, '');
  assert.equal(log.effortActual, 'high', 'mức suy nghĩ Codex thật sự dùng (turn_context trong file phiên)');
  assert.equal(typeof log.startMs, 'number');
  assert.ok(log.toolMs >= 1000 && log.aiMs >= 0 && Math.abs(log.toolMs + log.aiMs - log.seconds * 1000) < 150, JSON.stringify(log));
  assert.deepEqual(log.image, { storage: 'gateway', draw_ms: 21000, check_ms: 3100, store_ms: 420, total_ms: 25000 });
  assert.equal(log.media, 2);
  assert.equal(typeof log.previewShownMs, 'number');
  assert.ok(!JSON.stringify(log).includes('k-team'));
});

test('Markdown: không in chữ "![](…)" của ảnh (app hiện ảnh bằng thẻ)', () => {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'md.js'), 'utf8'), ctx);
  const html = ctx.window.renderMd(`Xong rồi ạ.\n\n![](https://ai.simi.vn/v1/media/i/${ID1}/preview?e=1&s=x)\n\nXem [link](https://vd.vn)`);
  assert.doesNotMatch(html, /!\[|media\/i\//);
  assert.match(html, /Xong rồi ạ\./);
  assert.match(html, /md-link/);
});

test('xem ảnh lớn: bản nhẹ được đệm đĩa (mở lại không gọi Gateway), bản gốc không đệm; link tải trong câu trả lời bấm được', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-mv-'));
  const g = fakeGateway();
  const mc = new MediaCache({ dir: path.join(dir, 'cache'), getGateway: () => 'https://ai.simi.vn', getAuth: () => ({ key: 'k-team' }), fetchImpl: g.fetchImpl });
  const l1 = await mc.get(ID1, 'light');
  assert.equal(l1.status, 200);
  assert.deepEqual(l1.data, LIGHT);
  assert.equal((await mc.get(ID1, 'light')).cached, true);
  await mc.get(ID1, 'original'); await mc.get(ID1, 'original');
  assert.equal(g.calls.filter((c) => c.url.endsWith('/original')).length, 2, 'bản gốc không lưu vào bộ đệm');
  // md.js: [Tải bản gốc](…/v1/media/i/<id>/original?e=…&s=…) → <span class="md-media" data-media data-v>
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'md.js'), 'utf8'), { window: win });
  const html = win.renderMd(`- [Tải bản gốc](https://ai.simi.vn/v1/media/i/${ID1}/original?e=1800000000&s=Ab_c-9) (hạn 7 ngày)\n- [Tải bản nhẹ](https://ai.simi.vn/v1/media/i/${ID1}/light?e=1&s=x)\n- [Trang khác](https://simi.vn/a)`);
  assert.match(html, new RegExp(`<span class="md-link md-media" data-media="${ID1}" data-v="original"[^>]*>Tải bản gốc</span>`));
  assert.match(html, /data-v="light"[^>]*>Tải bản nhẹ<\/span>/);
  assert.match(html, /<span class="md-link" title="https:\/\/simi.vn\/a">Trang khác<\/span>/);
  assert.doesNotMatch(html, /e=1800000000|s=Ab_c/, 'không lộ chữ ký link ra giao diện');
});
