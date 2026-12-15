// Lỗi "Codex không phản hồi (thread/resume)": Codex kẹt khi mở lại phiên cũ của đoạn chat.
// App phải tự khởi động lại Codex và mở lại 1 lần; vẫn kẹt → mở phiên mới kèm lịch sử, người dùng vẫn nhận câu trả lời.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { ChatEngine } = require('../src/chat');

class ResumeCodex extends EventEmitter {
  constructor(stuckTimes) { super(); this.loaded = new Set(); this.gen = 1; this.active = 0; this.calls = []; this.stops = 0; this.stuck = stuckTimes; this.input = null; }
  async start() { return this.gen; }
  hold() { this.active++; }
  release() { this.active = Math.max(0, this.active - 1); }
  stop() { this.stops++; this.gen++; this.loaded = new Set(); }
  async plugins() { return { plugins: [] }; }
  async mcpServers() { return []; }
  respond() {}
  respondError() {}
  async request(method, p) {
    this.calls.push(method);
    if (method === 'thread/resume') { if (this.stuck-- > 0) throw new Error('Codex không phản hồi (thread/resume)'); return {}; }
    if (method === 'thread/start') return { thread: { id: 'cx-new' } };
    if (method === 'turn/start') {
      this.input = p.input[0].text;
      setTimeout(() => {
        this.emit('notification', 'item/completed', { threadId: p.threadId, item: { type: 'agentMessage', id: 'a1', text: 'Đã nắm thông tin Q5.' } });
        this.emit('notification', 'turn/completed', { threadId: p.threadId, turn: { id: 'turn-1', status: 'completed', items: [] } });
      }, 10);
      return { turn: { id: 'turn-1' } };
    }
    return {};
  }
}

function setup(stuck) {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-resume-'));
  const codex = new ResumeCodex(stuck); const events = [];
  const e = new ChatEngine({ userData: ud, getConfig: () => ({}), emit: (x) => events.push(x), defaultDir: () => ud, codex });
  const t = e.create({ title: 'Q5' });
  Object.assign(t, { codexThread: 'cx-old', messages: [
    { role: 'user', text: 'Ghi nhớ số liệu quận 5: 12 cửa hàng', ts: 1 },
    { role: 'assistant', status: 'done', blocks: [{ kind: 'text', text: 'Đã ghi nhớ 12 cửa hàng quận 5.' }], ts: 2 }] });
  e.store.save(t);
  return { e, t, codex, events };
}

test('mở lại phiên kẹt 1 lần → khởi động lại Codex, mở lại được, vẫn dùng phiên cũ', async () => {
  const { e, t, codex, events } = setup(1);
  await e.send(t.id, { text: 'Bạn đã nắm được thông tin của Q5 rồi đúng k?' });
  const done = events.find((x) => x.ev === 'done');
  assert.ok(!done.message.error, 'không báo lỗi: ' + done.message.error);
  assert.equal(codex.stops >= 1, true, 'đã khởi động lại Codex');
  assert.deepEqual(codex.calls.filter((m) => m === 'thread/resume').length, 2);
  assert.equal(codex.calls.includes('thread/start'), false);
  assert.equal(e.store.get(t.id).codexThread, 'cx-old');
});

test('mở lại phiên kẹt mãi → mở phiên mới kèm lịch sử, người dùng vẫn nhận câu trả lời', async () => {
  const { e, t, codex, events } = setup(5);
  await e.send(t.id, { text: 'Bạn đã nắm được thông tin của Q5 rồi đúng k?' });
  const done = events.find((x) => x.ev === 'done');
  assert.ok(!done.message.error, 'không báo lỗi: ' + done.message.error);
  assert.ok(codex.calls.includes('thread/start'), 'mở phiên mới');
  assert.equal(e.store.get(t.id).codexThread, 'cx-new');
  assert.match(codex.input, /12 cửa hàng quận 5/, 'phiên mới mang theo lịch sử đã hiện');
  assert.match(codex.input, /Q5 rồi đúng k\?/);
});
