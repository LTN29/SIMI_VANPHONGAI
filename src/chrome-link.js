// SIMI cho Chrome → Văn Phòng AI (cùng máy): extension gửi đoạn chat vừa xong về đây để hiện trong tab Chat.
// Cổng chỉ mở trên 127.0.0.1, mỗi lần mở app một mã bí mật mới. Mã và cổng ghi vào vp-link.json trong thư mục
// extension (~/.codex/browser-extension) – chỉ extension (đọc file của chính nó) và người trên máy này đọc được.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_BODY = 4 * 1024 * 1024;
const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

// kiểm tra + làm sạch dữ liệu extension gửi (không tin dữ liệu ngoài)
function cleanChat(b) {
  if (!b || typeof b !== 'object') throw new Error('Dữ liệu trống');
  const id = String(b.id || '');
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) throw new Error('Mã đoạn chat không hợp lệ');
  const msgs = (Array.isArray(b.msgs) ? b.msgs : []).slice(-300).map((m) => ({
    role: m && m.role === 'user' ? 'user' : 'assistant',
    text: String((m && m.text) || '').slice(0, 60000),
    ts: Number(m && m.ts) || 0,
    ...(m && m.err ? { err: String(m.err).slice(0, 2000) } : {}),
  })).filter((m) => m.text.trim() || m.err);
  if (!msgs.length) throw new Error('Đoạn chat chưa có tin nào');
  return {
    id,
    title: String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    model: String(b.model || '').slice(0, 120),
    url: /^https?:\/\//.test(String(b.url || '')) ? String(b.url).slice(0, 2000) : '',
    updatedAt: Number(b.updatedAt) || Date.now(),
    // thư mục dự án chọn trên extension ('' = đoạn chat chung, không gửi = giữ như cũ); app chỉ nhận dự án nó đang biết
    ...(typeof b.project === 'string' ? { project: b.project.slice(0, 1000) } : {}),
    msgs,
  };
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

class ChromeLink {
  constructor({ onChat, onProjects = () => [], dir = () => path.join(codexHome(), 'browser-extension'), log = () => {} }) {
    this.onChat = onChat; this.onProjects = onProjects; this.dir = dir; this.log = log;
    this.token = crypto.randomBytes(24).toString('hex');
    this.server = null; this.port = 0;
  }

  linkFile() { return path.join(this.dir(), 'vp-link.json'); }

  // ghi cổng + mã vào thư mục extension (máy chưa cài extension thì thôi; cài sau → lần mở app sau tự ghi)
  writeLink() {
    const d = this.dir();
    if (!fs.existsSync(d)) return false;
    const f = this.linkFile(); const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ app: 'van-phong-ai', v: 1, port: this.port, token: this.token, pid: process.pid, at: Date.now() }), { mode: 0o600 });
    fs.renameSync(tmp, f);
    return true;
  }

  listen(port = 0) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.handle(req, res));
      srv.on('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        this.server = srv; this.port = srv.address().port;
        try { this.writeLink(); } catch (e) { this.log('Không ghi được vp-link.json: ' + e.message); }
        resolve(this.port);
      });
    });
  }

  stop() { if (this.server) { try { this.server.close(); } catch { /* đã đóng */ } this.server = null; } }

  handle(req, res) {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
    // chỉ nhận từ extension Chrome (trang web thường không gửi được header mã + không đọc được kết quả)
    const origin = String(req.headers.origin || '');
    if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return send(403, { error: 'origin' });
    if (!safeEqual(req.headers['x-vp-token'], this.token)) return send(401, { error: 'token' });
    const url = (req.url || '').split('?')[0];
    if (req.method === 'GET' && url === '/v1/ping') return send(200, { ok: true, app: 'Văn Phòng AI' });
    if (req.method === 'GET' && url === '/v1/projects') {
      try { return send(200, { projects: (this.onProjects() || []).slice(0, 60).map((p) => ({ name: String(p.name || '').slice(0, 120), dir: String(p.dir || '') })) }); } catch (e) { return send(500, { error: e.message }); }
    }
    if (req.method !== 'POST' || url !== '/v1/chrome-chat') return send(404, { error: 'not found' });
    let size = 0; const parts = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { send(413, { error: 'too large' }); req.destroy(); } else parts.push(c); });
    req.on('end', () => {
      if (size > MAX_BODY) return;
      let chat;
      try { chat = cleanChat(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (e) { return send(400, { error: e.message }); }
      try { const t = this.onChat(chat); send(200, { ok: true, threadId: t && t.id }); } catch (e) { send(500, { error: e.message }); }
    });
  }
}

module.exports = { ChromeLink, cleanChat };
