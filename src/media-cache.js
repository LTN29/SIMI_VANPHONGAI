// Ảnh do công cụ tạo (image_generate) lưu trên kho ảnh của Gateway: app tải bản xem trước bằng key của máy (giao diện
// không cầm key), đệm trong userData/media-cache – KHÔNG ghi vào thư mục outputs của đoạn chat. Bản gốc / bản nhẹ chỉ
// tải về thư mục đoạn chat khi người dùng bấm nút tải; bản gốc được kiểm SHA-256 khớp với ảnh công cụ tạo.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MEDIA_ID = /^[A-Za-z0-9_-]{24}$/;
const VARIANTS = ['preview', 'light', 'original'];

function sniff(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF') return 'image/webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  return 'application/octet-stream';
}
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

class MediaCache {
  // getGateway() → "https://ai.simi.vn"; getAuth() → { key, clientId }
  constructor({ dir, getGateway, getAuth, fetchImpl = (...a) => fetch(...a), maxBytes = 200 * 1048576 }) {
    this.dir = dir; this.getGateway = getGateway; this.getAuth = getAuth; this.fetch = fetchImpl; this.maxBytes = maxBytes;
    this.inflight = new Map(); this.writes = 0;
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* tạo khi ghi */ }
  }

  file(id, variant) { return path.join(this.dir, `${id}.${variant}`); }

  // tải 1 loại bản từ Gateway (có xác thực) → { status, type, data, sha256 }
  async fetchVariant(id, variant) {
    if (!MEDIA_ID.test(String(id || '')) || !VARIANTS.includes(variant)) return { status: 400 };
    const auth = this.getAuth() || {};
    if (!auth.key) return { status: 401, error: 'Máy chưa có key SIMI' };
    const headers = { authorization: `Bearer ${auth.key}`, 'user-agent': 'van-phong-ai' };
    if (auth.clientId) headers['x-ltn-client-id'] = auth.clientId;
    let r;
    try { r = await this.fetch(`${this.getGateway()}/v1/media/images/${id}/${variant}`, { headers, signal: AbortSignal.timeout(variant === 'preview' ? 30000 : 180000) }); }
    catch (e) { return { status: 0, error: 'Không kết nối được Gateway: ' + (e.cause && e.cause.code || e.message) }; }
    if (!r.ok) {
      let message = ''; try { message = (await r.json()).error.message; } catch { /* không phải JSON */ }
      return { status: r.status, error: message || `HTTP ${r.status}` };
    }
    const data = Buffer.from(await r.arrayBuffer());
    return { status: 200, type: r.headers.get('content-type') || sniff(data), data, sha256: r.headers.get('x-simi-media-sha256') || '' };
  }

  // bản xem trước (đệm trên đĩa, ảnh không đổi theo ID)
  async get(id, variant = 'preview') {
    if (!MEDIA_ID.test(String(id || '')) || !VARIANTS.includes(variant)) return { status: 400 };
    const p = this.file(id, variant);
    try {
      const data = await fs.promises.readFile(p);
      const now = new Date(); fs.promises.utimes(p, now, now).catch(() => {});
      return { status: 200, type: sniff(data), data, cached: true };
    } catch { /* chưa đệm */ }
    const key = `${id}.${variant}`;
    if (!this.inflight.has(key)) {
      this.inflight.set(key, (async () => {
        const r = await this.fetchVariant(id, variant);
        if (r.status === 200 && variant !== 'original') {
          await fs.promises.mkdir(this.dir, { recursive: true }).catch(() => {});
          await fs.promises.writeFile(p, r.data).catch(() => {});
          if (++this.writes % 50 === 0) this.trim();
        }
        return r;
      })().finally(() => this.inflight.delete(key)));
    }
    return this.inflight.get(key);
  }

  // người dùng bấm tải: ghi file vào thư mục chỉ định (tên không trùng), bản gốc kiểm SHA-256
  async saveTo(id, variant, dir, { expectSha256 = '', baseName = '' } = {}) {
    if (!['original', 'light'].includes(variant)) throw new Error('Chỉ tải bản gốc hoặc bản nhẹ');
    const r = await this.fetchVariant(id, variant);
    if (r.status !== 200) throw new Error(r.error || `Không tải được ảnh (HTTP ${r.status})`);
    const sha = crypto.createHash('sha256').update(r.data).digest('hex');
    const want = variant === 'original' ? (expectSha256 || r.sha256 || '') : '';
    if (want && want !== sha) throw new Error('Bản gốc tải về không khớp mã kiểm tra – thử tải lại');
    fs.mkdirSync(dir, { recursive: true });
    const ext = EXT[(r.type || '').split(';')[0]] || EXT[sniff(r.data)] || 'png';
    const stem = (baseName || `anh-${id.slice(0, 8)}`) + (variant === 'original' ? '-goc' : '-nhe');
    let file = path.join(dir, `${stem}.${ext}`);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${stem}-${n}.${ext}`);
    fs.writeFileSync(file, r.data);
    return { path: file, bytes: r.data.length, sha256: sha, verified: !!want };
  }

  trim() {
    try {
      const files = fs.readdirSync(this.dir).map((f) => { const p = path.join(this.dir, f); const st = fs.statSync(p); return { p, size: st.size, at: Math.max(st.atimeMs, st.mtimeMs) }; });
      let total = files.reduce((a, f) => a + f.size, 0);
      if (total <= this.maxBytes) return;
      files.sort((a, b) => a.at - b.at);
      for (const f of files) { if (total <= this.maxBytes * 0.8) break; try { fs.rmSync(f.p, { force: true }); total -= f.size; } catch { /* đang mở */ } }
    } catch { /* chưa có thư mục */ }
  }
}

// mã thư mục giống công cụ ảnh (browser-mcp.mjs dirKey): biết phương án ảnh vừa xong thuộc đoạn chat nào, không ghi đường dẫn
function dirKey(dir) {
  const r = path.resolve(String(dir || ''));
  return crypto.createHash('sha1').update((process.platform === 'win32' ? r.toLowerCase() : r).replace(/[\\/]+$/, '')).digest('hex').slice(0, 16);
}

module.exports = { MediaCache, MEDIA_ID, dirKey };
