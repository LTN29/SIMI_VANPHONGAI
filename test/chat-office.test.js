// Văn Phòng AI không trói tay AI với file văn phòng: hướng dẫn chat bảo "làm cho xong" bằng script khi thiếu công cụ chuyên dụng,
// chỉ đúng Python SIMI + trợ thủ simi_office.py cho Excel có công thức / biểu đồ / Dashboard, Word, PowerPoint,
// và dặn không dò bộ công cụ văn phòng của app Codex (chỉ chạy trong app Codex).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('hướng dẫn chat: làm cho xong bằng script, Excel nâng cao theo skill simi-tai-lieu, không dò codex-runtimes', () => {
  const { CHAT_GUIDE, FOCUS_RULE } = require('../src/chat');
  const lines = CHAT_GUIDE.split('\n');
  assert.equal(lines[1], FOCUS_RULE);
  assert.match(lines[2], /^Làm cho xong: .*không trả lời "phiên này không có công cụ"/);
  const doc = lines.find((l) => l.startsWith('Tạo file Word'));
  assert.match(doc, /Dashboard/);
  assert.match(doc, /simi-tai-lieu/);
  assert.match(doc, /codex-runtimes/);
  assert.doesNotMatch(CHAT_GUIDE, /không kiểm tra Python trước/);
});

test('docGuide: có Python SIMI + trợ thủ thì nêu đúng đường dẫn; chưa có thì chỉ thư mục pdf-runtime', () => {
  const { docGuide } = require('../src/chat');
  const py = 'C:\\Users\\a\\.codex\\pdf-runtime\\Scripts\\python.exe';
  const tool = 'C:\\Users\\a\\.codex\\tools\\simi_office.py';
  const g = docGuide({}, { python: py, tool });
  assert.ok(g.includes(py) && g.includes(tool));
  assert.match(g, /check --expect/);
  const none = docGuide({}, { python: '', tool: '' });
  assert.match(none, /pdf-runtime/);
  assert.doesNotMatch(none, /trợ thủ/);
});

test('officeRuntime: tìm python trong CODEX_HOME/pdf-runtime và tools/simi_office.py', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-office-'));
  const old = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    const simi = require('../src/simi');
    assert.deepEqual(simi.officeRuntime(), { python: '', tool: '' });
    const py = process.platform === 'win32' ? path.join(home, 'pdf-runtime', 'Scripts', 'python.exe') : path.join(home, 'pdf-runtime', 'bin', 'python');
    fs.mkdirSync(path.dirname(py), { recursive: true }); fs.writeFileSync(py, '');
    fs.mkdirSync(path.join(home, 'tools')); fs.writeFileSync(path.join(home, 'tools', 'simi_office.py'), '');
    assert.deepEqual(simi.officeRuntime(), { python: py, tool: path.join(home, 'tools', 'simi_office.py') });
  } finally {
    if (old === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = old;
  }
});
