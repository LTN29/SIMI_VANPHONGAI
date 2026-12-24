// Phân loại 1 lượt chat (không gọi model, vài micro-giây): ⚡ trả lời nhanh (1 lần gọi, không công cụ) hay chạy Codex (công cụ).
// Đường nhanh vẫn tự chuyển Codex khi model báo [[CAN_CONG_CU]], nên câu chữ thuần (chào, hỏi kiến thức, viết, dịch) nghiêng
// về nhanh. Nhưng việc cần NGUỒN THẬT (giá, tin, số liệu, người giữ chức vụ hiện tại…), file / link / thao tác, và câu nối tiếp
// việc vừa làm bằng công cụ ("bản kia", "gửi lại file lúc nãy", "như cũ nhưng cho tháng 11") đi Codex ngay – không để model
// nhanh (không có công cụ) đoán từ trí nhớ hay hỏi lại.
// 12/2026: thay cho regex 1 tầng cũ – cũ coi mọi câu nhắc "Excel / Word / PDF / slide" là việc cần công cụ (kể cả câu hỏi
// kiến thức như "giải thích SUMIFS trong Excel" → chậm 20–70 giây), và bỏ sót câu hỏi giá / tin hiện tại không có từ khoá cố định.

// việc rõ ràng cần công cụ (thao tác, tạo ảnh, tin mới có từ khoá cố định…) – giữ từ bản cũ, bỏ phần "chỉ nhắc tên loại file"
const ACTION = /(tạo|vẽ|thiết kế|sửa|chỉnh|xóa phông|tách nền)\s+(cái |một |1 )?(ảnh|hình|logo|banner|poster|video|clip)|(mở|vào|truy cập|đọc)\s+(trang|web|link|website|trình duyệt|gmail|facebook|zalo)|tìm (trên|kiếm trên) (mạng|google|web|internet)|tra cứu|tin tức|(tin|giá|thông tin|kết quả|tỷ số) mới nhất|thời tiết|tỷ giá|giá (vàng|xăng|usd|đô|bitcoin|cổ phiếu)|chạy (lệnh|code|script)|cài (đặt|app|phần mềm)|điều khiển (máy|chuột|bàn phím|ứng dụng|app|trình duyệt)|(chụp|xem|nhìn|đọc|quay) màn hình|màn hình (máy tính|của (tôi|mình|em|anh|chị))|(gửi|soạn và gửi) (email|mail|tin)|lưu (lại |vào |thành )(file|tệp|thư mục|máy|word|excel|pdf|ảnh)|xuất (ra|file|thành)|tải (về|xuống|lên)|đăng (bài|lên)|(^|\s)vẽ(\s|$)|\b(logo|poster|banner|thumbnail|mp3|m4a|wav|audio)\b|ghi âm|chép lời|gỡ băng|phụ đề|thu âm|file âm thanh|(làm|cho)( cho)? (nét|rõ|sáng|đẹp)|nét hơn|xo[áa] (chữ|logo|phông|nền|vết)|ghép (ảnh|logo)|cắt (ảnh|hình)|chỉnh màu|trang (này|đang mở)|(bấm|nhấn|click|điền|chọn) (vào |nút|ô |form|link|đường dẫn)|đăng nhập|trình duyệt/i;
const LINK = /https?:\/\/|www\.|\b[\w-]+\.(com|vn|net|org|io|info|biz)(\.vn)?\b/i;
// đọc chữ / tài liệu thành giọng nói (file mp3) – cần công cụ text_to_speech; 12/2026: "đọc đoạn này thành giọng nói", "voice-over",
// "đọc to cho anh nghe" từng đi đường nhanh (không công cụ) → model trả lời "chưa có công cụ"
const SPEECH = /(thành|ra|sang) (giọng( nói| đọc| nữ| nam)?|file (nghe|âm thanh|audio|mp3|ghi âm)|âm thanh|audio|mp3|tiếng nói|sách nói)|đọc (to|thành tiếng|lên)\b|cho (anh|chị|em|tôi|mình) nghe|voice[- ]?over|lồng tiếng|thuyết minh|text[- ]to[- ]speech|\btts\b/i;
// tên loại file / tài liệu + động từ làm việc với nó (tạo, sửa, mở, gửi…) → cần công cụ; chỉ nhắc tên (hỏi cách dùng) → không
// 21/12/2026: thêm sheet / workbook / dashboard / pivot / slicer / biểu đồ – "thêm bộ lọc vào sheet Dashboard tổng quan" từng đi
// đường nhanh (không công cụ) → model trả lời "chưa thể sửa vì không có công cụ"
const FILE_NOUN = /\b(file|tệp|thư mục|folder|excel|word|docx?|xlsx?|pptx?|powerpoint|pdf|csv|slide|bảng tính|google sheets?|google docs?|sheets?|workbook|dashboard|pivot|slicer|chart)\b|biểu đồ|trang tính/i;
const FILE_VERB = /(^|\s)(tạo|làm|lập|soạn|xuất|lưu|sửa|chỉnh|mở|đọc|xem|kiểm tra|rà|soát|đối chiếu|so sánh|gửi|tải|chuyển|đổi|ghép|gộp|tách|nén|giải nén|in|đính kèm|thêm|bỏ|xoá|xóa|di chuyển|đổi tên|sao chép|copy|dọn|sắp xếp|lọc|tính|tổng hợp|điền|cập nhật|nhập|trích|tóm tắt|dịch|thiết lập|liên kết|kết nối|định dạng|chèn|gắn|dựng|vẽ|áp dụng|làm lại|bổ sung|hoàn thiện|cấu hình)(\s|$)/i;
// chỉ vào file / dữ liệu trên máy người dùng
const LOCAL_REF = /(trong|trên) (máy|ổ [a-z]|desktop|thư mục)|ổ [cdef]\b|[a-z]:[\\/]|(file|tệp|bảng|báo giá|báo cáo|hợp đồng) (này|của (anh|chị|em|tôi|mình)|anh gửi|chị gửi|vừa gửi|đính kèm)/i;
// thành phẩm để in / treo / dán → cần file (Word / PDF / ảnh thiết kế)
const PRINT_OUT = /(để|rồi|xong) in\b|in (ra|thành|dán)|(dán|treo) (ở |lên |trước )?(cửa|tường|bảng tin|quầy)/i;
// thao tác trên sàn / trang quản trị / mạng xã hội
const PLATFORM = /(vào|mở|xem|kiểm tra|check|cập nhật|trả lời|đọc|lấy|tải)\s.{0,60}(trên|ở|trong|tại)?\s*(shopee|lazada|tiki|tiktok shop|sapo|haravan|kiotviet|fanpage|trang quản trị|admin|zalo oa|google sheets?|google drive|gmail|outlook)|(đăng|up|post)\s+(bài\s+|tin\s+)?(lên|trên)\s/i;
// cần nguồn thật, mới: (mốc thời gian + loại thông tin) hoặc câu hỏi giá / người giữ chức vụ / còn hàng
const NOW = /(hôm nay|bây giờ|hiện (nay|tại|giờ)|lúc này|mới nhất|gần đây|năm nay|tuần (này|qua|tới)|tháng (này|qua|tới)|sắp tới|vừa (ra|công bố|ban hành|có)|đang (bán|diễn ra|có|áp dụng)|chốt chưa|có chưa|đã có chưa|\b20[2-3]\d\b)/i;
const INFO = /(giá|tỷ giá|lãi suất|lương|mức (phạt|thuế|phí|đóng|hỗ trợ)|lịch|thời tiết|mưa|nắng|bão|nhiệt độ|rét|nóng|kết quả|tin|tỷ số|luật|nghị định|thông tư|quy định|chính sách|thuế|cổ phiếu|chứng khoán|tồn kho|còn hàng|khuyến mãi|voucher|\bsale\b|ceo|giám đốc|chủ tịch|thủ tướng|tổng thống|bộ trưởng|đối thủ|thị trường|phiên bản|cập nhật)/i;
const PRICE_Q = /(luật|thông tư|nghị định|quy định|chính sách|thuế|biểu phí|bảng giá) mới|có hiệu lực|bao nhiêu tiền|giá .{0,50}bao nhiêu|(rẻ|đắt|cao|thấp) hơn .{0,40}bao nhiêu|bán .{0,30}bao nhiêu|(còn|hết) hàng|ai (đang |hiện )?(là|làm) (ceo|giám đốc|chủ tịch|thủ tướng|tổng thống|bộ trưởng)/i;
// câu hỏi cách làm / kiến thức → trả lời bằng chữ (trừ khi chỉ vào file / link cụ thể)
const KNOWLEDGE = /^(cách|làm sao|làm thế nào|làm cách nào|tại sao|vì sao|hướng dẫn|giải thích|nên|có nên|có cách|khác nhau|so sánh .{0,40} (với|và) .{0,40} (khác|giống))|(là gì|nghĩa là gì|khác .{0,40}(thế nào|ra sao|gì)|nên (dùng|chọn)|có (cách|hàm) nào|dùng (để|như thế nào)|cách dùng)/i;
// lời nhờ làm (khác câu hỏi thuần): "giúp anh", "cho em", "hộ"…
const REQUEST = /(giúp|hộ|dùm|giùm|cho (anh|chị|em|tôi|mình|bọn)\b|làm đi|đi em|nhé$)/i;
// nhờ viết / dịch / sửa câu chữ có dán nội dung kèm theo → việc chữ (đừng bắt từ khoá trong nội dung dán)
const WRITE_TASK = /^(viết|soạn|dịch|sửa lại|viết lại|tóm tắt|rút gọn|chỉnh câu|đặt tiêu đề|gợi ý|trau chuốt)[^:\n]{0,60}:/i;
// câu nối tiếp việc vừa làm bằng công cụ
const FOLLOW_VERB = /^(ok|oke|okay|được|đc|ừ|uh|có|đồng ý|tiếp|làm tiếp|tiếp tục|continue|go|chạy|làm|thử|sửa|chỉnh|đổi|thêm|bỏ|xoá|xóa|xuất|lưu|gửi|mở|tạo|cập nhật|update|fix|redo|lại)\b/i;
const DEICTIC = /(cái|bản|file|tệp|ảnh|hình|bảng|trang|link|bài|mẫu|slide|báo cáo|báo giá)( \S+)? (đó|kia|ấy|trên|vừa (rồi|nãy|làm|tạo|gửi)|lúc nãy|hôm qua|hôm trước|cũ|trước)|như (cũ|lúc nãy|hôm qua|trước|vừa rồi)|gửi lại|làm lại|ở trên|vừa rồi|lúc nãy/i;
const EDIT_VERB = /(thêm|bỏ|xoá|xóa|đổi|sửa|chèn) (cột|dòng|hàng|chữ|logo|ảnh|màu|tên|font|cỡ|tiêu đề|trang|slide|mục)|(cho|sang|thành) tháng \d|in đậm|tô (màu|vàng|đỏ|xanh)|căn (lề|giữa)|sắp xếp|đổi màu/i;

const LIGHT_TEXT = /^(alo+|al[oô]|hi+|hello|hey|chào( em| anh| chị| bạn| simi)?|xin chào|cảm ơn( em| nhé| nha)?|thanks?( you)?|thank you|ok(e|ay)?( em)?|oke( nhé)?|được rồi|tốt( lắm)?|tuyệt( vời)?|good|great|ừ|ừm|uh|dạ|vâng|bạn là ai|em là ai|em khỏe không|bạn khỏe không|có đó không)[\s!.?…]*$/i;
// chuỗi lời đáp ngắn: "ok cảm ơn em nhé", "dạ vâng được rồi"
const LIGHT_COMBO = /^((ok|oke|okay|dạ|vâng|ừ|ừm|được rồi|cảm ơn|cám ơn|thanks|thank you|tốt|tuyệt|hay quá|good)( (em|anh|chị|bạn|simi|nhé|nha|nhiều|lắm|quá|rồi))*[\s,!.?…]*)+$/i;
const isLight = (text) => text.length <= 60 && !/\n/.test(text) && (LIGHT_TEXT.test(text.trim()) || LIGHT_COMBO.test(text.trim()));

// tìm ý định trong LỜI NHỜ, không trong nội dung người dùng dán vào: nhiều dòng → dòng đầu & dòng cuối + link ở bất kỳ đâu
function intentText(text) {
  const lines = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const urls = (text.match(/https?:\/\/\S+|www\.\S+/g) || []).join(' ');
  if (lines.length >= 2) return [lines[0].slice(0, 200), lines[lines.length - 1].slice(-300), urls].join('\n');
  return text.length > 500 ? text.slice(0, 300) + '\n' + text.slice(-200) : text;
}

// lượt trợ lý gần nhất trước lượt này (bỏ qua 2 tin cuối: tin người dùng mới + tin trợ lý đang chạy)
function prevAssistant(t) {
  return ((t && t.messages) || []).slice(0, -2).filter((m) => m.role === 'assistant').pop() || null;
}
const usedTools = (m) => !!m && !m.fast && ((m.blocks || []).some((b) => b.kind === 'step') || (m.files || []).length > 0 || (m.media || []).length > 0);

// → { fast: true|false, reason }
function routeTurn(t, text, atts = [], ments = [], { skillCall = false, fileOk = () => true } = {}) {
  const s = String(text || '');
  if (ments.length) return { fast: false, reason: 'chọn công cụ (@)' };
  if (skillCall) return { fast: false, reason: 'gọi skill' };
  if (s.length > 20000) return { fast: false, reason: 'tin rất dài' };
  if (atts.some((a) => !fileOk(a))) return { fast: false, reason: 'đính kèm file' };
  const it = intentText(s);
  const oneLine = s.trim().length < 200 && !/\n/.test(s.trim());
  if (isLight(s)) return { fast: true, reason: 'câu nhẹ' };
  const prev = prevAssistant(t);
  if (usedTools(prev) && oneLine && (FOLLOW_VERB.test(s.trim()) || DEICTIC.test(s) || EDIT_VERB.test(s))) return { fast: false, reason: 'nối tiếp việc vừa làm bằng công cụ' };
  if (LINK.test(it)) return { fast: false, reason: 'có link' };
  if (LOCAL_REF.test(it)) return { fast: false, reason: 'file trên máy' };
  const writing = WRITE_TASK.test(s.trim());
  if (!writing && (PRICE_Q.test(it) || (NOW.test(it) && INFO.test(it)))) return { fast: false, reason: 'cần nguồn mới' };
  const knowledge = KNOWLEDGE.test(s.trim());
  // câu hỏi thuần (cách làm, vì sao, khác nhau thế nào…) không kèm lời nhờ làm → trả lời bằng chữ
  if (knowledge && !REQUEST.test(s) && !atts.length) return { fast: true, reason: 'hỏi kiến thức' };
  if (!writing && SPEECH.test(it)) return { fast: false, reason: 'đọc thành giọng nói' };
  if (ACTION.test(it)) return { fast: false, reason: 'thao tác / tạo ảnh / tin mới' };
  if (PLATFORM.test(it)) return { fast: false, reason: 'thao tác trên trang / sàn' };
  if (!knowledge && FILE_NOUN.test(it) && FILE_VERB.test(it)) return { fast: false, reason: 'tạo / sửa file' };
  if (!writing && PRINT_OUT.test(it)) return { fast: false, reason: 'thành phẩm để in' };
  return { fast: true, reason: knowledge ? 'hỏi kiến thức' : writing ? 'việc chữ' : 'trả lời bằng chữ' };
}

// Lời "không có công cụ" của model ở đường nhanh (đường này không có công cụ) → app tự chuyển sang Codex thay vì hiện lời từ chối.
// Chỉ bắt câu model nói về CHÍNH NÓ / phiên này ("mình chưa thể sửa…", "trong phiên này không có…", "khi có công cụ…"),
// không bắt câu kiến thức ("Excel không có công cụ dịch", "nếu không có quyền truy cập thì nhờ IT").
const SELF = '(mình|em|tôi|tớ)( hiện( tại| giờ)?| ở đây| bây giờ| lúc này)?';
const NO_TOOL = new RegExp([
  `${SELF} (chưa|không) (có|được (cấp|bật|cung cấp|kết nối)) (sẵn )?(công cụ|quyền|khả năng)`,
  `${SELF} (chưa|không) (thể|có khả năng|làm được) (trực tiếp )?(mở|đọc|xem|sửa|chỉnh|lưu|tạo|ghi|xuất|truy cập|cập nhật|thao tác|chạy|tải|gửi|kiểm tra|tra cứu|tìm|thiết lập|liên kết|vẽ|dựng)`,
  '(trong|ở) (phiên|chế độ|cuộc trò chuyện|đoạn chat) này[^.!?\\n]{0,80}(không|chưa) (có|thể)',
  '(không|chưa) (thể|có)[^.!?\\n]{0,100}(trong|ở) (phiên|chế độ|cuộc trò chuyện|đoạn chat) này',
  '(vì|do) (mình |em |tôi )?(không|chưa) (có|được cấp) (công cụ|quyền truy cập)',
  'khi (có|được (cấp|bật|cung cấp|kết nối)) (công cụ|quyền)',
  'lượt sau (sẽ|mới) có',
].join('|'), 'i');
// câu mở đầu có thể là lời từ chối → đường nhanh đợi thêm vài chục chữ rồi mới hiện
const NO_TOOL_START = /^(dạ[,.!]?\s*)?(mình|em|tôi|tớ|xin lỗi|rất tiếc|tiếc là|hiện|trong phiên|ở chế độ|chưa|không)/i;
const saysNoTool = (text) => NO_TOOL.test(String(text || ''));

module.exports = { routeTurn, isLight, intentText, prevAssistant, usedTools, saysNoTool, NO_TOOL_START };
