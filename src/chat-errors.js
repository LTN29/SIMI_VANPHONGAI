// Phân loại lỗi của 1 lượt chat (model / công cụ / mạng) → loại lỗi + câu dễ hiểu + bước tiếp theo (12/2026).
// Loại: transient (tạm thời – tự thử lại được), bad_input, permission, auth, not_found, tool_unavailable, model_error, unknown.
// Không đưa key / token vào câu báo: chi tiết kỹ thuật được che bí mật rồi mới kèm theo.
const RULES = [
  ['auth', /\b401\b|unauthori[sz]ed|invalid (api )?key|api key (is )?(invalid|missing)|key (không hợp lệ|hết hạn|sai)|chưa đăng nhập|cần đăng nhập|login required|please (log|sign) in|\botp\b|captcha|xác minh|verify (you are|that you)|unusual traffic/i],
  ['permission', /\b403\b|forbidden|permission denied|not permitted|access is denied|EACCES|CreateRestrictedToken|sandbox (denied|error)|blocked by sandbox|rejected by (user|policy)|approval (denied|required)|chưa được mở cho tài khoản|không có quyền|not enabled for/i],
  ['tool_unavailable', /mcp[^.\n]{0,60}(not running|failed to start|unavailable|startup|timed out|exited|closed)|tool [^.\n]{0,40}not (found|available)|unsupported call|Không tìm thấy Codex|chưa có Codex|app-server[^.\n]{0,30}(dừng|exited|stopped)|Codex dừng đột ngột|no such tool|server [^.\n]{0,30}(exited|closed unexpectedly)/i],
  ['transient', /time[d ]?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EPIPE|socket hang up|stream (disconnected|closed) before|before response\.completed|connection (reset|closed|refused|error)|error sending request|unexpected EOF|\b(429|502|503|504|529)\b|rate.?limit|too many requests|bad gateway|service unavailable|gateway time-?out|overloaded|quá tải|tạm thời|khong phan hoi|không phản hồi|ngừng trả lời giữa chừng|chưa trả lời sau/i],
  ['not_found', /\b404\b|not found|ENOENT|no such file|không tìm thấy|không thấy (file|trang|tệp)|does not exist|không tồn tại/i],
  ['bad_input', /\b400\b|\b413\b|\b422\b|invalid (argument|parameter|request|input|value)|bad request|schema|unsupported (file|format|media)|định dạng không|sai tham số|malformed|context.?length|context window|maximum context|too (long|large)|quá dài|quá lớn/i],
  ['model_error', /empty (response|output)|no (content|output) (returned|from model)|invalid (json|response) from|model (returned|produced) (nothing|an empty)|content.?filter|response\.failed|Lượt trả lời thất bại/i],
];

const TEXT = {
  transient: ['Máy chủ AI tạm thời chậm hoặc ngắt kết nối giữa chừng.', 'Bấm gửi lại; vẫn lỗi thì chọn model khác hoặc chia nhỏ yêu cầu.'],
  auth: ['Cần đăng nhập / xác minh (OTP, captcha) hoặc key SIMI không còn hợp lệ.', 'Trang web: đăng nhập trong khung trình duyệt cạnh chat rồi bảo em làm tiếp. Key SIMI: vào Cài đặt SIMI dán lại key.'],
  permission: ['Thao tác bị chặn do quyền (sandbox của máy hoặc tính năng chưa mở cho tài khoản).', 'Đổi ô Quyền dưới khung chat cho việc này, hoặc nhờ admin mở tính năng.'],
  not_found: ['Không thấy file / trang / dữ liệu cần dùng.', 'Kiểm tra lại đường dẫn, hoặc kéo thả file vào khung chat.'],
  bad_input: ['Yêu cầu chưa hợp lệ (tham số, định dạng file hoặc nội dung quá dài).', 'Chia nhỏ yêu cầu hoặc đổi sang định dạng phổ biến (.docx, .xlsx, .pdf, .png).'],
  tool_unavailable: ['Công cụ chưa sẵn sàng (MCP / Codex chưa chạy hoặc vừa dừng).', 'Bấm gửi lại – app tự khởi động lại công cụ; vẫn lỗi thì mở Cài đặt SIMI → Sửa lỗi.'],
  model_error: ['Model trả kết quả rỗng hoặc sai định dạng.', 'Bấm gửi lại hoặc chọn model khác.'],
  unknown: ['Lượt trả lời gặp lỗi chưa rõ nguyên nhân.', 'Bấm gửi lại; vẫn lỗi thì gửi mã truy vết bên dưới cho IT.'],
};

// che bí mật trong chi tiết lỗi: Bearer …, sk-…, key=…, token=…, chuỗi dài giống khoá
function redact(s) {
  return String(s || '')
    .replace(/Bearer\s+[\w.~+/-]{8,}=*/gi, 'Bearer ***')
    .replace(/\b(sk|ltn|pk|rk)-[\w-]{12,}/gi, '$1-***')
    .replace(/((?:api[_-]?key|key|token|password|secret|cookie)\s*[=:]\s*)("?)[^\s"',;]{6,}/gi, '$1$2***')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '***');
}

function classifyError(raw) {
  const s = String(raw || '');
  for (const [kind, re] of RULES) if (re.test(s)) return kind;
  return 'unknown';
}

// câu báo lỗi cho người dùng: loại lỗi + cách xử lý + chi tiết đã che bí mật (+ mã truy vết khi chưa rõ nguyên nhân)
function explainError(raw, { model = '', trace = '' } = {}) {
  const kind = classifyError(raw);
  const [what, next] = TEXT[kind];
  const detail = redact(raw).replace(/\s+/g, ' ').trim().slice(0, 240);
  const where = model ? ` (model ${model})` : '';
  const text = `${what.replace(/\.$/, '')}${where}. ${next}${detail && kind !== 'transient' ? `\nChi tiết: ${detail}` : ''}${trace && (kind === 'unknown' || kind === 'tool_unavailable' || kind === 'model_error') ? `\nMã truy vết: ${trace}` : ''}`;
  return { kind, text };
}

module.exports = { classifyError, explainError, redact };
