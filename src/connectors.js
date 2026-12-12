// 🔌 Kết nối (MCP) do người dùng thêm: GitHub, Playwright (trình duyệt tự động của Microsoft) và MCP tuỳ chỉnh (URL hoặc lệnh).
// Lưu trong config.json (cfg.connectors) – KHÔNG chứa token; token mã hoá trong secrets.bin (khoá "conn.<id>").
// Mỗi phiên chat, kết nối đang bật được nạp thành "mcp_servers.<id>.*" cho Codex; model của tài khoản riêng
// (Claude Code, Gemini CLI, API…) đọc lại cùng cấu hình qua ext-tools.mcpServers.
const { McpClient } = require('./ext-tools');

const PRESETS = {
  github: {
    name: 'GitHub', icon: '🐙', kind: 'http', url: 'https://api.githubcopilot.com/mcp/',
    desc: 'Đọc / tạo issue, pull request, xem code, commit, nhánh và GitHub Actions trên các repo token cho phép.',
    tokenLabel: 'GitHub Personal Access Token',
    tokenHelp: 'https://github.com/settings/personal-access-tokens/new',
    tokenHint: 'Nên dùng "Fine-grained token": chọn đúng repo cần dùng, quyền Contents / Issues / Pull requests theo nhu cầu. Token chỉ lưu trên máy này (mã hoá).',
  },
  // https://github.com/microsoft/playwright-mcp – chạy trên máy bằng npx, không cần token
  playwright: {
    name: 'Playwright', icon: '🎭', kind: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'], noToken: true,
    desc: 'Trình duyệt tự động của Microsoft: AI mở một cửa sổ Chrome riêng để vào trang, bấm, điền form, tải tệp lên, chụp màn hình, lưu PDF. Hồ sơ trình duyệt riêng (giữ đăng nhập). Cần Node.js 18+ và Google Chrome.',
    help: 'https://github.com/microsoft/playwright-mcp',
    extraHint: 'Tuỳ chọn, ví dụ: --headless (chạy ẩn) · --isolated (không lưu đăng nhập) · --browser msedge · --caps pdf,vision',
  },
  // Playwright nối vào Chrome THẬT của người dùng (tab đang mở, đã đăng nhập) qua extension chính thức của Microsoft
  // "Playwright MCP Bridge" (Chrome Web Store). Token của extension (tuỳ chọn) → không phải bấm duyệt mỗi lần kết nối.
  playwright_chrome: {
    name: 'Playwright · Chrome thật', icon: '🎭', kind: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest', '--extension'],
    tokenOptional: true, tokenEnvFixed: 'PLAYWRIGHT_MCP_EXTENSION_TOKEN',
    desc: 'AI dùng Playwright điều khiển ngay các tab Chrome anh đang mở và đã đăng nhập (Shopee Seller, Canva, Facebook, trang quản trị…). Cần cài extension Playwright MCP Bridge của Microsoft (Chrome Web Store, bấm 1 nút).',
    help: 'https://chromewebstore.google.com/detail/playwright-mcp-bridge/mmlmfjhmonkocbjadbfplnigmagldckm',
    tokenLabel: 'Mã kết nối của Playwright MCP Bridge (tuỳ chọn)',
    tokenHint: 'Bấm biểu tượng Playwright MCP Bridge trên Chrome → chép mã PLAYWRIGHT_MCP_EXTENSION_TOKEN dán vào đây để AI kết nối không cần anh bấm duyệt. Để trống thì mỗi lần kết nối Chrome sẽ hỏi chọn tab.',
    tokenHelp: 'https://chromewebstore.google.com/detail/playwright-mcp-bridge/mmlmfjhmonkocbjadbfplnigmagldckm',
    tokenHelpLabel: 'Cài extension ↗',
  },
  // https://github.com/jo-inc/camofox-browser – chạy trên máy bằng npx, không cần token; cần server Camofox (mặc định localhost:9377)
  // Dùng khi Playwright bị chặn bởi Cloudflare / kiểm tra bot. Server xa thì đặt biến môi trường CAMOFOX_BASE_URL + CAMOFOX_ACCESS_KEY.
  camofox: {
    name: 'Camofox', icon: '🦊', kind: 'stdio', command: 'npx', args: ['-y', '@askjo/camofox-browser-mcp'], noToken: true,
    desc: 'Trình duyệt chống phát hiện cho AI: qua được Cloudflare / chặn bot nhờ giả mạo fingerprint. Dùng khi Playwright bị chặn. Cần server Camofox đang chạy – server xa thì đặt biến môi trường CAMOFOX_BASE_URL (ví dụ: http://<IP-may-chu>:9377) và CAMOFOX_ACCESS_KEY trên máy trước khi mở app.',
    help: 'https://github.com/jo-inc/camofox-browser',
    extraHint: 'Server Camofox ở xa thì đặt biến môi trường CAMOFOX_BASE_URL và CAMOFOX_ACCESS_KEY trên máy trước khi mở app.',
  },
};

// chỉ nhận cờ dạng --ten hoặc --ten=giatri / giá trị đơn giản – không nhận ký tự lệnh shell
const ARG_RE = /^[\w@.:,=\/\\-]+$/;
function extraArgs(s) {
  const a = String(s || '').trim().split(/\s+/).filter(Boolean);
  if (a.some((x) => !ARG_RE.test(x))) throw new Error('Tham số thêm chỉ gồm chữ, số và - _ . : , = /');
  return a.slice(0, 12);
}

// Windows: npx / npm … là tệp .cmd – Codex và Node không chạy thẳng được bằng tên trần → chạy qua "cmd /c".
const WIN_SHIMS = new Set(['npx', 'npm', 'pnpm', 'yarn', 'bunx']);
function runSpec(c, platform = process.platform) {
  const command = c.command; const args = c.args || [];
  if (platform === 'win32' && WIN_SHIMS.has(String(command).toLowerCase())) return { command: 'cmd', args: ['/c', command, ...args] };
  return { command, args };
}

const ID_RE = /^[a-z][a-z0-9_]{1,30}$/;
// tên MCP của app – kết nối của người dùng không được trùng
const RESERVED = new Set(['vp_browser', 'vp_computer', 'simi_browser', 'node_repl', 'computer_use']);

function slug(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'mcp';
}

// làm sạch dữ liệu từ giao diện
function normalize(c, existing = []) {
  const preset = c.preset && PRESETS[c.preset] ? c.preset : '';
  const base = preset ? PRESETS[preset] : {};
  const kind = (base.kind || c.kind) === 'stdio' ? 'stdio' : 'http';
  let id = String(c.id || '').trim() || preset || slug(c.name);
  if (!/^[a-z]/.test(id)) id = 'mcp_' + id;
  if (!ID_RE.test(id)) id = 'mcp_' + slug(id);
  if (RESERVED.has(id)) id = 'u_' + id;
  const taken = new Set(existing.filter((x) => x.id !== c.id).map((x) => x.id));
  if (!c.id) { let n = 2; const b = id; while (taken.has(id)) id = `${b}_${n++}`; }
  const out = {
    id, preset, name: String(c.name || base.name || id).slice(0, 40), kind,
    enabled: c.enabled !== false, autoApprove: !!c.autoApprove,
  };
  if (kind === 'http') {
    const url = String(base.url || c.url || '').trim();
    if (!/^https:\/\/[^\s]+$/i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url)) throw new Error('Địa chỉ MCP phải là https://… (hoặc http://localhost… cho máy chủ chạy trên máy)');
    out.url = url;
  } else if (base.command) {
    // MCP có sẵn (Playwright): lệnh cố định, người dùng chỉ thêm cờ
    out.extra = extraArgs(c.extra).join(' ');
    out.command = base.command;
    out.args = [...base.args, ...(out.extra ? out.extra.split(' ') : [])];
    out.tokenEnv = base.tokenEnvFixed || '';
  } else {
    const command = String(c.command || '').trim();
    if (!command) throw new Error('Chưa nhập lệnh chạy MCP (ví dụ: npx)');
    out.command = command;
    out.args = Array.isArray(c.args) ? c.args.map(String) : String(c.args || '').match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || [];
    out.tokenEnv = /^[A-Z_][A-Z0-9_]*$/.test(String(c.tokenEnv || '')) ? String(c.tokenEnv) : '';
  }
  return out;
}

const secretKey = (id) => 'conn.' + id;
// MCP chạy bằng npx: lần đầu phải tải gói về máy
const SLOW_START = new Set(['playwright', 'playwright_chrome', 'camofox']);

// Playwright cho mọi máy: chưa có kết nối Playwright, bộ cài SIMI chưa ghi [mcp_servers.playwright], máy có Node.js
// → trả về danh sách kết nối có thêm Playwright (bật sẵn). Chỉ chạy 1 lần (cờ cfg.playwrightAuto): người dùng gỡ thì không thêm lại.
function autoPlaywright(list = [], { installer = false, node = false } = {}) {
  if (installer || !node || list.some((c) => c && c.preset === 'playwright')) return null;
  return [...list, normalize({ preset: 'playwright', enabled: true }, list)];
}

// cấu hình cho Codex (truyền theo từng phiên, không ghi vào config.toml của người dùng)
function codexConfig(list = [], getSecret = () => '') {
  const out = {};
  for (const c of list) {
    if (!c || !c.enabled || !ID_RE.test(c.id)) continue;
    const token = getSecret(secretKey(c.id));
    const p = `mcp_servers.${c.id}`;
    if (c.kind === 'http') {
      out[`${p}.url`] = c.url;
      if (token) out[`${p}.http_headers`] = { Authorization: `Bearer ${token}` };
    } else {
      const run = runSpec(c);
      out[`${p}.command`] = run.command;
      out[`${p}.args`] = run.args;
      if (token && c.tokenEnv) out[`${p}.env`] = { [c.tokenEnv]: token };
    }
    out[`${p}.startup_timeout_sec`] = SLOW_START.has(c.preset) ? 120 : 30; // lần đầu npx còn phải tải gói về
    out[`${p}.tool_timeout_sec`] = 120;
    if (c.autoApprove) out[`${p}.default_tools_approval_mode`] = 'approve';
  }
  return out;
}

// thử kết nối: khởi động MCP, lấy danh sách công cụ
async function test(c, token = '') {
  const s = c.kind === 'http'
    ? { url: c.url, headers: token ? { Authorization: `Bearer ${token}` } : {} }
    : { ...runSpec(c), env: token && c.tokenEnv ? { [c.tokenEnv]: token } : {} };
  const client = McpClient.create(c.id, s);
  try {
    const tools = await client.init(SLOW_START.has(c.preset) ? 150000 : 20000);
    return { ok: true, tools: tools.length, names: tools.slice(0, 12).map((t) => t.name) };
  } catch (e) {
    const msg = String(e.message || e);
    return { ok: false, error: /401|403|unauthori[sz]ed|bad credentials/i.test(msg) ? 'Token không hợp lệ hoặc thiếu quyền (' + msg.slice(0, 120) + ')' : msg.slice(0, 300) };
  } finally { client.close(); }
}

module.exports = { PRESETS, normalize, codexConfig, test, secretKey, RESERVED, runSpec, autoPlaywright };
