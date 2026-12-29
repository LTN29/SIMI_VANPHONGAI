// Chat kiểu ChatGPT Work / Codex Desktop, chạy Codex ngầm (codex app-server) qua SIMI Gateway:
// mỗi đoạn chat = 1 phiên Codex (nhớ hội thoại), có skill, plugin (Computer Use…), MCP (trình duyệt SIMI), ảnh, file,
// và hỏi quyền ngay trong đoạn chat khi Codex cần làm việc ngoài phạm vi cho phép.
const fs = require('fs');
const os = require('os');
const path = require('path');
const simi = require('./simi');
const { MEDIA_ID, dirKey } = require('./media-cache');
const { computerUseStatus, computerGuide } = require('./computer-use');
const { vietFonts } = require('./sys');
const xt = require('./ext-tools');

const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;
const OUT_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|mp4|mov|webm|mp3|wav|m4a|pdf|docx?|xlsx?|pptx?|csv|md|txt|html?|json|zip)$/i;
const MENTIONED_FILE = /(?:[A-Za-z]:\\|\/|\.{0,2}[\\/]?)?[^\s"'`<>|*?()[\]]+\.(?:png|jpe?g|gif|webp|svg|mp4|mov|webm|mp3|wav|pdf|docx?|xlsx?|pptx?|csv|md|html?|zip)\b/gi;
// cảnh báo vô hại của Codex, không hiện cho người dùng
const NOISE = /Model metadata for|was recorded with model|Consider switching back|could not create PATH aliases/i;
// lỗi kỹ thuật của Codex → câu dễ hiểu (kèm cách xử lý)
// 12/2026: mọi lỗi đi qua chat-errors (loại lỗi + câu dễ hiểu + bước tiếp theo + chi tiết đã che bí mật + mã truy vết)
function friendlyTurnError(err, model, trace = '') {
  const t = String(err || '');
  if (!t) return t;
  return explainError(t, { model, trace }).text;
}
// lệnh bị sandbox chặn (hay gặp với skill cần mạng / ghi ngoài thư mục dự án, nhất là trên Windows)
const BLOCKED = /CreateRestrictedToken|sandbox (denied|error)|blocked by sandbox|Access is denied|Operation not permitted|EACCES|network (access )?(is )?(blocked|disabled|denied)|getaddrinfo|ENOTFOUND/i;
// AI hay "làm luôn việc cũ": lượt trước nhờ nén src.zip, lượt này nhờ sửa bài viết thì sửa xong lại tự nén src.zip.
const FOCUS_RULE = 'Chỉ làm đúng việc trong tin nhắn MỚI NHẤT của người dùng. Tin cũ trong đoạn chat, ghi nhớ, ngữ cảnh gần đây chỉ để hiểu bối cảnh: việc cũ coi như đã xong – KHÔNG làm lại, không tự làm thêm (nén / đóng gói file, xuất file, gửi, đăng bài, commit, chạy lại lệnh cũ…) nếu tin mới nhất không yêu cầu. Thấy việc cũ có vẻ còn dở thì chỉ nhắc 1 câu cuối câu trả lời, không tự làm.';
// 🎭 Playwright (Kết nối → microsoft/playwright-mcp): chỉ thêm vào hướng dẫn khi người dùng đã bật kết nối này.
// Chia việc rõ giữa web_fetch / vp_browser (khung cạnh chat, người dùng thấy + đã đăng nhập) / playwright (cửa sổ Chrome riêng,
// mạnh ở việc nhiều bước: chạy cả vòng lặp trong 1 lần gọi browser_run_code thay vì bấm từng bước).
const PLAYWRIGHT_GUIDE = [
  'Có MCP playwright do người dùng bật (Trình duyệt Playwright của Microsoft: cửa sổ Chrome riêng do bạn điều khiển qua công cụ, hồ sơ riêng nhớ đăng nhập) – được phép dùng, khác với việc cấm tự mở Chrome bằng lệnh. Chọn công cụ:',
  '- Đọc bài / tài liệu công khai: web_fetch (nhanh nhất). Trang người dùng cần xem hoặc đã đăng nhập trong khung cạnh chat (Canva, SharePoint, trang quản trị đang mở…): vp_browser.',
  '- Dùng playwright khi: việc nhiều bước hoặc lặp lại (đăng / sửa nhiều sản phẩm, điền nhiều dòng, lấy bảng qua nhiều trang), trang JS nặng cần chờ ổn định, tải tệp lên, chụp toàn trang / lưu PDF, kiểm tra web của mình (lỗi console, request mạng, giao diện điện thoại).',
  '- Playwright bị chặn bởi Cloudflare / kiểm tra bot (trang không vào được, báo lỗi chặn – KHÔNG phải captcha cần giải tay): thử lại bằng camofox nếu đã bật (xem hướng dẫn Camofox) – camofox chỉ đổi fingerprint trình duyệt, không giải captcha; gặp captcha thì vẫn dừng và báo người dùng.',
  '- Nhanh nhất với việc lặp: viết MỘT đoạn mã Playwright cho browser_run_code (bản mới tên browser_run_code_unsafe) – page.goto, page.getByRole / locator, fill, click, waitFor… chạy cả vòng lặp, trả về JSON gọn – thay vì gọi click / type từng bước. Mã chỉ thao tác trên trang: không đọc / ghi file trên máy, không đọc cookie / mật khẩu / localStorage của tài khoản.',
  '- Có thêm playwright_chrome (Playwright nối vào Chrome THẬT của người dùng qua extension Playwright MCP Bridge): dùng cho trang người dùng đã đăng nhập sẵn trong Chrome (Shopee Seller, Canva, Facebook, trang quản trị…) – thao tác trên tab của họ, không đóng tab / cửa sổ của họ (không browser_close); việc chạy nền hoặc nhiều trang thì dùng playwright.',
  '- Thao tác lẻ: browser_navigate → browser_snapshot (lấy mã ref) → browser_fill_form gộp nhiều ô trong 1 lần, browser_click, browser_select_option, browser_file_upload; chờ bằng browser_wait_for {text} chứ không chờ cố định.',
  '- Trang cần đăng nhập trong cửa sổ Playwright: mở trang đăng nhập rồi nhờ người dùng tự đăng nhập trong cửa sổ đó (lần sau tự nhớ); không tự gõ mật khẩu, mã OTP.',
  '- Nút gửi / đăng / thanh toán / xoá / đổi cài đặt: hỏi người dùng trước, được đồng ý mới bấm.',
  '- Gặp captcha, trang xác minh, "unusual traffic", 403 / bị chặn: DỪNG và báo người dùng – không giải captcha, không đổi cách để né chặn, không quét hàng loạt sàn TMĐT / mạng xã hội (Shopee, TikTok Shop, Lazada, Facebook…) để thu thập dữ liệu.',
  '- Xong việc gọi browser_close để đóng cửa sổ.',
].join('\n');
// bật khi: người dùng thêm kết nối Playwright trong app, HOẶC bộ cài SIMI đã ghi [mcp_servers.playwright] vào config.toml (cả công ty)
function playwrightOn(cfg, codexCfg) {
  if (((cfg && cfg.connectors) || []).some((c) => c && /^playwright(_chrome)?$/.test(c.preset) && c.enabled !== false)) return true;
  let cc = codexCfg;
  if (cc === undefined) { try { cc = simi.readCodexConfig(); } catch { cc = null; } }
  return !!(cc && cc.playwrightServer);
}
// 🦊 Camofox (Kết nối → jo-inc/camofox-browser): chỉ thêm vào hướng dẫn khi người dùng đã bật kết nối này.
// Ưu tiên playwright trước; chỉ dùng camofox khi playwright bị chặn bởi Cloudflare / kiểm tra bot.
// Server Camofox chạy trên máy chủ Gateway (Docker, cổng 9377); adapter MCP chạy bằng npx trên máy người dùng.
const CAMOFOX_GUIDE = [
  'Có MCP camofox do người dùng bật (trình duyệt chống phát hiện Camoufox: qua được Cloudflare / chặn bot nhờ giả mạo fingerprint) – dùng khi Playwright bị chặn, không vào được trang. Chọn công cụ:',
  '- Mở trang: camofox_create_tab {url} → camofox_snapshot (lấy mã ref) → camofox_click / camofox_type theo ref; đọc lại bằng camofox_snapshot sau mỗi bước.',
  '- Xong việc gọi camofox_close_tab để đóng tab.',
  '- Gặp captcha, trang xác minh, "unusual traffic", 403 / bị chặn: DỪNG và báo người dùng – không giải captcha, không đổi cách để né chặn, không quét hàng loạt sàn TMĐT / mạng xã hội (Shopee, TikTok Shop, Lazada, Facebook…) để thu thập dữ liệu.',
].join('\n');
// bật khi: người dùng thêm kết nối Camofox trong app, HOẶC bộ cài SIMI đã ghi [mcp_servers.camofox] vào config.toml (cả công ty)
function camofoxOn(cfg, codexCfg) {
  if (((cfg && cfg.connectors) || []).some((c) => c && c.preset === 'camofox' && c.enabled !== false)) return true;
  let cc = codexCfg;
  if (cc === undefined) { try { cc = simi.readCodexConfig(); } catch { cc = null; } }
  return !!(cc && cc.camofoxServer);
}

const CHAT_GUIDE = [
  'Bạn đang chạy trong app Văn Phòng AI. Thao tác máy tính diễn ra trên máy người dùng, không phải máy Gateway.',
  FOCUS_RULE,
  'Làm cho xong: thiếu công cụ chuyên dụng thì tự làm bằng lệnh / script trên máy (Python SIMI, PowerShell, Node) rồi tự kiểm tra kết quả – không trả lời "phiên này không có công cụ" khi việc làm được bằng script. Chạy lỗi thì đọc lỗi, sửa, chạy lại. Chỉ dừng để hỏi khi cần quyền / thông tin của người dùng hoặc việc thật sự không làm được – khi đó vẫn làm phương án gần nhất và nói 1 câu.',
  'Kiểm chứng trước khi báo xong: giá, tồn kho, lịch, tin, số liệu hiện tại phải đọc từ nguồn thật trong lượt này và nêu nguồn + thời điểm (không lấy từ trí nhớ); có file / link thì đọc thật trước khi nhận xét; tạo / sửa file bằng script xong thì kiểm tra lại file (mở được, đúng định dạng, nội dung chính đúng – simi_office.py check --expect); document_create / design_render đã tự báo kích thước + cấu trúc file nên không cần đọc lại; thao tác web xong thì đọc lại trang để biết thành công hay lỗi; công cụ báo lỗi hoặc file không có thì không nói là đã xong. Không chắc thì nói chưa chắc và cách kiểm tra.',
  'Hỏi đúng lúc: gửi / đăng / thanh toán / xoá / sửa dữ liệu thật chỉ làm khi người dùng yêu cầu rõ – chưa rõ phạm vi thì hỏi xác nhận 1 câu trước. Thiếu dữ kiện quyết định kết quả thì hỏi 1 câu ngắn nói rõ thiếu gì; dữ kiện đã có trong chat / file / ngữ cảnh thì dùng, không hỏi lại.',
  'Công cụ lỗi: sai tham số / đường dẫn thì sửa rồi gọi lại (tối đa 2 lần); lỗi tạm thời (timeout, 429, 5xx) thì thử lại 1 lần hoặc dùng đường dự phòng (web_fetch ↔ browser_read_pages, document_read ↔ script Python); cần đăng nhập / OTP / captcha thì dừng, nhờ người dùng làm trong khung trình duyệt rồi làm tiếp – không tự nhập mật khẩu.',
  'Ưu tiên tốc độ: việc chỉ cần chữ (dịch, tóm tắt, viết lại, soạn thảo, giải thích, trả lời câu hỏi) thì trả lời thẳng ngay trong chat ở 1 lượt – không mở skill, không chạy lệnh, không tìm file, không tạo file trừ khi người dùng yêu cầu file. Ảnh và PDF đính kèm: đọc trực tiếp, không chạy OCR bằng script.',
  'Tìm web, đọc trang công khai, tạo / sửa ảnh, chép lời file ghi âm / video: gọi thẳng công cụ MCP simi_browser web_search / web_fetch / image_generate / audio_transcribe (mỗi việc 1 lần gọi, chạy ngoài sandbox) thay cho tự chạy khối lệnh trong skill hay tự viết code; chỉ dùng khối lệnh khi phiên không có các công cụ này.',
  'Đọc tài liệu / đoạn chữ thành giọng nói (file mp3, đọc thành tiếng, voice-over, "muốn nghe thay vì đọc"): gọi simi_browser text_to_speech – cả file thì truyền source_path (KHÔNG chép nội dung vào text), đọc nguyên văn, không tóm tắt; output_path là file .mp3 trong outputs của đoạn chat. Phiên không có công cụ này thì nói 1 câu: máy chưa có công cụ đọc thành giọng nói, nhờ quản trị cập nhật SIMI – không bịa tên plugin, không tự cài thư viện giọng nói.',
  'Tạo ảnh: image_generate tự chọn model ảnh theo model chat người dùng đang chọn (GPT → gpt-image, Gemini → Gemini). Muse (công cụ muse_image, skill muse-tao-anh) CHỈ dùng khi người dùng chọn skill Muse hoặc ghi đích danh chữ "Muse"; image_generate lỗi thì báo người dùng, không tự chuyển sang Muse.',
  'image_generate: sửa ảnh đổi màu sản phẩm / thay nền / tách nền → task recolor / background / remove_background kèm source_path (prompt chỉ cần tả phần đổi); chữ, logo phải giữ nguyên hoặc phải in đúng → keep_text. Kết quả có check = công cụ đã tự kiểm tra chữ / logo / bố cục: KHÔNG mở lại ảnh để xem, báo check.notes trong 1 câu; check.ok=false thì nói chỗ chưa đạt và hỏi có làm lại không. Bản nháp xem nhanh → tier preview; bản in / đăng chính thức → tier final; người dùng xin nhiều phương án → variants. Kết quả storage gateway: app Văn Phòng AI tự hiện ảnh + nút tải bản gốc / bản nhẹ ngay dưới câu trả lời – KHÔNG chép show hay link vào câu trả lời, không tự tải ảnh về; sửa tiếp ảnh đó thì truyền source_media_id = id.',
  'Tạo file Word / Excel / PDF / CSV / HTML chỉ gồm nội dung bạn soạn (báo cáo, hợp đồng, công văn, bảng, danh sách…): gọi vp_browser document_create (Markdown: # tiêu đề, bảng | cột | cột |; đuôi path quyết định định dạng) – nhanh, tiếng Việt chuẩn, không cần Python. Excel có công thức / danh sách chọn / biểu đồ / bảng tổng hợp / Dashboard / đổi tên hay thêm sheet, Word có bố cục riêng, PowerPoint, hoặc sửa file có sẵn mà giữ định dạng: làm bằng Python SIMI theo skill simi-tai-lieu (openpyxl / python-docx / python-pptx; trợ thủ simi_office.py: inspect → 1 script lưu file MỚI → check có --expect) – không từ chối vì công cụ document_edit chỉ sửa từng ô. Không dò / dùng bộ công cụ văn phòng của app Codex (~/.cache/codex-runtimes, @oai/artifact-tool, load_workspace_dependencies, skill Spreadsheets / Documents / Presentations của OpenAI): chúng chỉ chạy trong app Codex.',
  'Link Excel / Word / PowerPoint / PDF trên SharePoint, OneDrive, Google Sheets / Docs / Slides: gọi ngay vp_browser browser_doc {url} – 1 lần gọi là mở trang ở trình duyệt cạnh khung chat cho người dùng thấy và trả luôn toàn bộ nội dung file; đọc xong trả lời thẳng. Không cuộn / bấm đọc từng ô trên trang, không tự bấm Tải xuống, không dùng web_fetch hay lệnh tải (link cần phiên đăng nhập của trình duyệt cạnh chat). Công cụ báo cần đăng nhập thì nhờ người dùng đăng nhập ở trình duyệt cạnh chat rồi gọi lại.',
  'Chỉnh ảnh có sẵn mà phải giữ đúng chi tiết (làm nét, chỉnh sáng / màu, cắt, xoay, xoá / viết lại chữ, logo bị mờ, che vùng, chèn logo): dùng simi_browser image_retouch (vài giây, chạy trên máy), không dùng model tạo ảnh (vẽ lại cả ảnh, chậm, sai chi tiết) và không tự viết script Python.',
  'Ảnh có chữ / bố cục (poster, banner, bài đăng MXH, thumbnail, infographic, thiệp, menu, chứng nhận, logo chữ, ảnh quảng cáo): ưu tiên tự thiết kế bằng HTML / CSS / SVG rồi gọi vp_browser design_render (chữ tiếng Việt đúng 100%, nét, đúng màu, sửa được) – xem ảnh xem trước, chỉnh tới khi đẹp. Cần ảnh chụp / tranh vẽ chân thực thì image_generate tạo phần ảnh KHÔNG chữ rồi đặt làm nền trong HTML và phủ chữ bằng design_render.',
  'Sau khi tạo / sửa ảnh hoặc tạo file: trả lời thật ngắn – 1–2 câu (đã làm gì, điều cần lưu ý nếu có) kèm ảnh / file; không kể lại từng bước, không nêu prompt, tham số, tên model hay đường dẫn dài dòng, không hỏi lại nhiều câu.',
  'Tạo ảnh: viết prompt tiếng Anh chi tiết (chủ thể, bố cục, phong cách, ánh sáng, màu; chữ trong ảnh giữ tiếng Việt trong ngoặc kép, thật ngắn) – yêu cầu chung chung thì tự bổ sung chi tiết cho đẹp, không chuyển nguyên câu ngắn của người dùng.',
  'Mọi việc trên trang web (đọc 1–8 link → browser_read_pages; trang cần đăng nhập như Shopee, Lazada, TikTok, Facebook, SharePoint; mở trang cho người dùng xem, điền form, đăng / sửa nội dung, bấm nút): dùng MCP vp_browser khi có – đó chính là Trình duyệt SIMI, hiện ngay cạnh khung chat, người dùng nhìn thấy và đã đăng nhập sẵn; không mở cửa sổ Chrome SIMI riêng, không mở Chrome / trình duyệt ngoài bằng lệnh (start, open, Start-Process, xdg-open, chrome.exe) hay Computer Use. Skill (vd simi-trinh-duyet) bảo dùng simi_browser browser_read_pages / browser_snapshot / browser_act / browser_screenshot / browser_open_window thì gọi công cụ cùng tên của vp_browser. Quy trình thao tác: browser_open → đọc danh sách [eN] → browser_act gộp nhiều bước (gõ, chọn, bấm) trong 1 lần gọi → xem trang trả về; chỉ browser_screenshot khi cần nhìn hình; phần tử không có mã thì browser_act click theo x, y trên ảnh đó. Trang đang mở trong khung này TUYỆT ĐỐI không dùng vp_computer / Computer Use, và không chạy lệnh PowerShell / hệ thống điều khiển chuột, bàn phím, clipboard (SendKeys, System.Windows.Forms, Set-Clipboard, mouse_event…) – người dùng đang làm việc khác trên máy, giành chuột / clipboard sẽ làm hỏng việc của họ và của bạn. Thay vào đó: nội dung dài / HTML → browser_act fill hoặc paste (không đụng clipboard); ảnh / tệp → upload {ref, files}; vùng có thanh cuộn riêng → scroll với ref; đọc dữ liệu khó (trình soạn thảo, bảng) → browser_js. Trang đòi đăng nhập / mã OTP / captcha: dừng lại nhờ người dùng tự làm trong khung trình duyệt rồi làm tiếp, không tự nhập mật khẩu; trang người dùng đã đăng nhập sẵn trên Chrome (trừ Google) thì báo thêm cách nhanh: trên Chrome bấm SIMI → nút + → «Dùng đăng nhập trang này trong Văn Phòng AI» → Chia sẻ, rồi làm tiếp không cần đăng nhập lại. Trước khi bấm nút gửi / đăng / thanh toán / xoá thật: hỏi người dùng xác nhận trừ khi họ đã yêu cầu rõ.',
  'Canva (thiết kế, poster, banner, slide, bài đăng MXH theo mẫu Canva): làm bằng vp_browser trên https://www.canva.com – người dùng đăng nhập Canva sẵn trong khung trình duyệt. Chưa đăng nhập → nhờ họ bấm 🎨 Canva trên khung trình duyệt và đăng nhập (nếu Google chặn đăng nhập trong app thì dùng email + mã Canva gửi về). Cách làm nhanh: tìm mẫu bằng ô tìm kiếm của Canva → mở mẫu → sửa chữ (double_click khối chữ, Ctrl+A rồi gõ) → đổi ảnh / màu khi được yêu cầu → Chia sẻ → Tải xuống (chọn PNG / PDF / MP4) → browser_act wait_download lấy đường dẫn tệp và báo cho người dùng. Gửi kèm link thiết kế (URL đang mở) để họ tự chỉnh tiếp.',
  'Khi không có vp_browser: việc trên trang web dùng MCP simi_browser khi có – browser_snapshot rồi browser_act gộp nhiều bước trong 1 lần gọi; nhanh hơn nhiều so với điều khiển bằng ảnh chụp màn hình. Chỉ dùng vp_computer / Computer Use cho ứng dụng ngoài trình duyệt, hoặc khi simi_browser không làm được (trang vẽ bằng canvas, kéo thả phức tạp). Không nhầm lỗi browser access host của công cụ trình duyệt với runtime @oai/sky điều khiển Windows.',
].join('\n');
// thư mục nháp: file trung gian của AI (ảnh ghép khung hình, ảnh thử, script tạm…) để ngoài thư mục làm việc của người dùng
const SCRATCH = path.join(os.tmpdir(), 'vanphong-ai-nhap');
// không coi là file kết quả: file nháp (_x, ~$x), thư mục nháp, ảnh người dùng gửi (lưu trong dữ liệu app)
const SCRATCH_NAME = /^(?:_|~\$|\.)/;
const SCRATCH_DIR = /[\\/](?:tmp|temp|_tmp|scratch|nhap|_nhap|__pycache__)[\\/]/i;

// cách tạo file tài liệu tiếng Việt không lỗi font (lỗi hay gặp: PDF dùng font có sẵn Helvetica/Times → ô vuông,
// chữ dấu tách rời NFD → mất dấu, CSV không BOM → Excel hiện "Há»� tÃªn", PowerShell Set-Content/Out-File → ? hoặc UTF-16)
// Claude không có model tạo ảnh riêng: ảnh "xịn" như Claude Desktop là ảnh tự thiết kế bằng code rồi xuất ra
const CLAUDE_DESIGN = [
  'Bạn là Claude: tạo ảnh / thiết kế theo cách của Claude Desktop – tự thiết kế bằng HTML / CSS / SVG (có thể cả hoạ tiết, minh hoạ vector, biểu đồ) rồi xuất bằng vp_browser design_render, không chuyển việc cho model tạo ảnh khi ảnh chủ yếu là chữ, bố cục, đồ hoạ phẳng, biểu tượng, sơ đồ.',
  'Làm như nhà thiết kế: chốt mục đích + người xem + khổ ảnh; chọn 1 phong cách rõ ràng hợp chủ đề (tối giản, sang trọng, trẻ trung, Tết, công nghệ…); bảng màu 3–5 màu có màu thương hiệu nếu biết; cặp font tiêu đề / nội dung; dựng bố cục lưới; thêm chi tiết đồ hoạ SVG tự vẽ cho có chiều sâu (bóng đổ mềm, gradient, hình khối, hoạ tiết nền nhẹ).',
  'Xuất xong luôn nhìn ảnh xem trước và tự chấm như giám khảo thiết kế (căn lề, cân đối, cỡ chữ, tương phản, khoảng trắng, chữ đúng dấu) → sửa → xuất lại cùng file; chỉ báo xong khi ảnh thật sự đẹp. Người dùng không nói khổ thì chọn khổ hợp nơi đăng và nói rõ.',
  'Chỉ dùng image_generate cho phần ảnh chụp / tranh vẽ chân thực (người, sản phẩm thật, phong cảnh) – prompt tiếng Anh, không chữ – rồi ghép vào thiết kế HTML.',
].join('\n');

function docGuide(f = {}, office = simi.officeRuntime()) {
  const font = (label, p) => (p ? `${label}: ${p}` : '');
  const py = office.python || '~/.codex/pdf-runtime (Windows: Scripts\\python.exe, macOS / Linux: bin/python)';
  const have = [font('chữ thường', f.sans), font('chữ đậm', f.sansBold), font('kiểu Times', f.serif), font('Times đậm', f.serifBold)].filter(Boolean);
  return [
    'File nháp / trung gian (ảnh ghép khung hình, ảnh thử, file tạm, script dùng 1 lần): lưu vào ' + SCRATCH + ', KHÔNG lưu vào thư mục làm việc và không đưa vào câu trả lời. Thư mục làm việc chỉ chứa file kết quả người dùng cần.',
    'Tạo file tài liệu tiếng Việt (bắt buộc, tránh lỗi font):',
    '- Chuẩn hoá mọi chữ về Unicode NFC trước khi ghi (Python: unicodedata.normalize("NFC", s)); không dùng font/bảng mã VNI, TCVN3 (.VnTime).',
    '- PDF: KHÔNG dùng font có sẵn của thư viện (Helvetica, Times-Roman, Courier, font mặc định của fpdf / pdfkit / jsPDF) vì không có chữ tiếng Việt → ô vuông. Phải nhúng font TrueType' + (have.length ? ' có sẵn trên máy này – ' + have.join('; ') : ' hỗ trợ tiếng Việt (Arial, Times New Roman, DejaVu Sans, Noto Sans)') + '. reportlab: pdfmetrics.registerFont(TTFont("VN", đường_dẫn)) rồi dùng "VN" cho mọi đoạn chữ (cả bảng, tiêu đề). Hoặc tạo .docx/.html rồi chuyển sang PDF bằng Word / LibreOffice / Chrome.',
    '- File mới chỉ có nội dung bạn viết: vp_browser document_create (không cần mục dưới). Excel có công thức / danh sách chọn / biểu đồ / Dashboard, Word có bố cục, PowerPoint, sửa file có sẵn: chạy script bằng Python SIMI ' + py + ' (có openpyxl, python-docx; python-pptx cài bằng simi_office.py env --need pptx)' + (office.tool ? ', trợ thủ ' + office.tool + ' (inspect file → script lưu file mới → check --expect)' : '') + ' – theo skill simi-tai-lieu; không dùng Python hệ thống. Tự viết script thì theo các lưu ý sau.',
    '- Word (.docx, python-docx): đặt font cho style Normal và tiêu đề (Times New Roman hoặc Arial), gán cả w:eastAsia và w:cs trong rFonts, ngôn ngữ vi-VN.',
    '- Ảnh / biểu đồ có chữ (PIL, matplotlib): chỉ định đúng file font ở trên (PIL ImageFont.truetype, matplotlib rcParams["font.family"]).',
    '- CSV cho Excel: ghi UTF-8 có BOM (Python encoding="utf-8-sig"). File .txt/.md/.html/.json: UTF-8, HTML có <meta charset="utf-8">.',
    '- PowerShell: ghi file bằng -Encoding utf8 (không dùng > / Out-File / Set-Content mặc định).',
    '- Tạo xong thì tự kiểm tra: đọc lại chữ trong file (PDF: trích chữ hoặc xem ảnh trang đầu) để chắc tiếng Việt hiện đúng rồi mới báo xong.',
  ].join('\n');
}
// gợi ý kèm tin nhắn khi người dùng gọi @ (người dùng đã chọn rõ công cụ → ưu tiên đúng công cụ đó)
const TOOL_HINT = {
  vp_computer: 'Người dùng chọn @Máy tính: dùng công cụ điều khiển máy tính vp_computer của Văn Phòng AI cho yêu cầu này (screenshot trước, rồi bấm / gõ / cuộn theo toạ độ trên ảnh).',
  vp_browser: 'Người dùng chọn @Trình duyệt SIMI: dùng MCP vp_browser (trình duyệt cạnh khung chat) cho yêu cầu này – browser_open rồi browser_act gộp nhiều bước.',
  canva_web: 'Người dùng chọn @Canva: làm trên Canva bằng MCP vp_browser (trình duyệt cạnh khung chat) – xem hướng dẫn Canva.',
  simi_browser: 'Người dùng chọn @Trình duyệt SIMI: dùng MCP simi_browser cho yêu cầu này (browser_snapshot + browser_act để thao tác trên trang).',
};
const PLUGIN_HINT = (m) => (/computer-use/.test(m.id) ? 'Người dùng chọn plugin Computer Use OpenAI: dùng node_repl + @oai/sky theo skill computer-use cho yêu cầu này.' : `Người dùng gọi plugin ${m.name}: dùng plugin này cho yêu cầu.`);
const BROWSER_HOST = /browser access host|browser[- ]host is unavailable/i;
const NO_CODEX = 'Máy chưa có Codex. Bấm "Cài đặt SIMI", dán key team – app tự cài Codex, không cần PowerShell.';
const STOPPED = 'Đã dừng';
const STOP_GRACE_MS = 4000; // bấm Dừng mà Codex chưa ngắt được lượt sau chừng này → app tự kết thúc lượt

// Lượt mới bên ChatGPT Work (Codex) mà app chưa có: tìm lượt cuối cùng của app đã đi qua Codex trong bản Codex
// (so theo nội dung tin nhắn người dùng), lấy các lượt sau nó. Không khớp được thì dựa vào số lượt đã qua Codex.
const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
function viaCodex(local) {
  // các tin người dùng mà câu trả lời đi qua Codex (không phải ⚡ trả lời nhanh, không phải tài khoản riêng)
  const out = [];
  local.forEach((m, i) => {
    if (m.role !== 'user') return;
    const a = local[i + 1];
    if (a && a.role === 'assistant' && !a.fast && !a.via) out.push(m);
  });
  return out;
}
function remoteTail(local, remote) {
  const rUsers = remote.map((m, i) => [m, i]).filter(([m]) => m.role === 'user');
  if (!rUsers.length) return [];
  const mine = viaCodex(local);
  const after = (i) => { let j = i + 1; while (j < remote.length && remote[j].role !== 'user') j++; return remote.slice(j); };
  const last = mine[mine.length - 1];
  const key = last && normText(last.text).slice(0, 160);
  if (key) {
    for (let k = rUsers.length - 1; k >= 0; k--) {
      const [m, i] = rUsers[k];
      if (normText(m.text).includes(key)) return after(i);
    }
  }
  // không khớp nội dung: Codex có nhiều lượt hơn số lượt app đã gửi qua Codex → phần dư là lượt mới
  if (rUsers.length > mine.length) return remote.slice(rUsers[mine.length][1]);
  return [];
}

class ChatStore {
  constructor(dir) {
    this.counts = new Map(); // số tin lần lưu gần nhất của từng đoạn chat (phát hiện lịch sử bị rút ngắn)
    this.dir = path.join(dir, 'chats');
    this.files = path.join(dir, 'chat-files');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.mkdirSync(this.files, { recursive: true });
  }
  file(id) { if (!/^[a-z0-9]+$/i.test(id)) throw new Error('Mã đoạn chat không hợp lệ'); return path.join(this.dir, id + '.json'); }
  get(id) {
    let f; try { f = this.file(id); } catch { return null; }
    let raw;
    try { raw = fs.readFileSync(f, 'utf8'); } catch { return null; }
    try { return JSON.parse(raw); } catch (e) {
      // file hỏng (máy tắt đột ngột / ổ đầy giữa lúc ghi) → không để đoạn chat "biến mất": lấy bản sao lưu gần nhất còn đọc được
      const back = this._bestBackup(id);
      this.log({ ev: 'corrupt', id, error: e.message, recovered: back ? back.file : null });
      if (!back) return null;
      try { fs.copyFileSync(f, f + '.hong-' + Date.now()); } catch { /* giữ lại bản hỏng để xem */ }
      try { fs.writeFileSync(f, JSON.stringify(back.t), 'utf8'); } catch { /* vẫn trả bản sao */ }
      return back.t;
    }
  }
  _backupDir() { const d = path.join(this.dir, '_backup'); fs.mkdirSync(d, { recursive: true }); return d; }
  _bestBackup(id) {
    try {
      const dir = this._backupDir();
      const mine = fs.readdirSync(dir).filter((x) => x.startsWith(id + '.') && x.endsWith('.json')).sort().reverse();
      for (const x of mine) { try { return { file: x, t: JSON.parse(fs.readFileSync(path.join(dir, x), 'utf8')) }; } catch { /* bản này cũng hỏng */ } }
    } catch { /* không có thư mục sao lưu */ }
    return null;
  }
  // 📊 nhật ký mỗi lượt trả lời (1 dòng JSON): số request gọi model, token, thời gian – để xem lượt nào tốn / chậm
  turnLog(t, msg) {
    try {
      const f = path.join(this.dir, '_turns.log');
      try { if (fs.statSync(f).size > 2 * 1024 * 1024) fs.renameSync(f, f + '.1'); } catch { /* chưa có */ }
      const steps = (msg.blocks || []).filter((b) => b.kind === 'step').length;
      fs.appendFileSync(f, JSON.stringify({
        at: new Date().toISOString(), chat: t.id, title: String(t.title || '').slice(0, 80), model: msg.model || t.model || '',
        status: msg.status, fast: !!msg.fast, requests: msg.requests || 0, steps, seconds: Math.round((msg.ms || 0) / 100) / 10,
        tokensIn: msg.tokensIn || 0, tokensCached: msg.tokensCached || 0, tokensOut: msg.tokensOut || 0,
        lastRequestTokens: (msg.usage && msg.usage.inputTokens) || 0,
        ...(msg.trace ? { trace: msg.trace } : {}),
        ...(msg.route ? { route: msg.route } : {}),
        ...(msg.errorKind ? { errorKind: msg.errorKind } : {}),
        ...(msg.retried ? { retried: msg.retried } : {}),
        ...(msg.missingFiles ? { missingFiles: msg.missingFiles.length } : {}),
        ...turnTiming(t, msg),
      }) + '\n');
    } catch { /* phụ */ }
  }
  turnLogPath() { return path.join(this.dir, '_turns.log'); }
  // dòng lỗi / cảnh báo của Codex (đã che bí mật trong codex-server.js), tối đa ~1 MB rồi xoay vòng
  codexLog(line) {
    try {
      const f = path.join(this.dir, '_codex.log');
      try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.1'); } catch { /* chưa có */ }
      fs.appendFileSync(f, `${new Date().toISOString()} ${String(line).slice(0, 600)}\n`);
    } catch { /* phụ */ }
  }
  // nhật ký các việc có thể làm mất tin (rút ngắn lịch sử, file hỏng, xoá) – để truy nguyên nhân khi người dùng báo mất chat
  log(ev) {
    try {
      const f = path.join(this.dir, '_events.log');
      try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.1'); } catch { /* chưa có */ }
      fs.appendFileSync(f, JSON.stringify({ at: new Date().toISOString(), ...ev }) + '\n');
    } catch { /* phụ */ }
  }
  save(t, { why = '' } = {}) {
    t.updatedAt = Date.now();
    const f = this.file(t.id); const tmp = f + '.tmp';
    // lưới an toàn: bản sắp ghi có ÍT tin hơn bản đang trên đĩa → sao lưu bản trên đĩa trước khi ghi đè + ghi nhật ký
    const n = (t.messages || []).length;
    let prev = this.counts.get(t.id);
    if (prev == null) { try { prev = (JSON.parse(fs.readFileSync(f, 'utf8')).messages || []).length; } catch { prev = 0; } }
    if (prev > n) {
      this.backup(t, { keep: 'max' });
      this.log({ ev: 'shrink', id: t.id, title: t.title, from: prev, to: n, why: why || 'không rõ', at2: new Error().stack.split('\n').slice(2, 6).map((x) => x.trim()).join(' < ') });
    }
    const data = JSON.stringify(t);
    fs.writeFileSync(tmp, data, 'utf8');
    // Windows: phần mềm diệt virus / OneDrive đang mở file → rename báo EPERM/EBUSY. Thử lại vài lần,
    // vẫn không được thì ghi thẳng – không để lượt chat vừa trả lời bị mất vì không lưu được.
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, f); break; } catch (e) {
        if (!/EPERM|EBUSY|EACCES/.test(e.code || '') || i >= 6) {
          try { fs.writeFileSync(f, data, 'utf8'); fs.rmSync(tmp, { force: true }); break; } catch { throw e; }
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (i + 1));
      }
    }
    this.counts.set(t.id, n);
    if (this.listCache) this.listCache.delete(t.id + '.json'); // ghi trong cùng 1 tích đồng hồ file vẫn được đọc lại
    return t;
  }
  // bản sao trước khi đổi lịch sử (giữ 5 bản gần nhất / đoạn chat) – để còn đường khôi phục.
  // keep 'max': thêm 1 bản "nhiều tin nhất từng có" (<id>.max.json) không bị xoay vòng đẩy mất.
  backup(t, { keep = '' } = {}) {
    try {
      const dir = this._backupDir();
      const src = this.file(t.id); if (!fs.existsSync(src)) return;
      fs.copyFileSync(src, path.join(dir, `${t.id}.${Date.now()}.json`));
      const mine = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f.slice(t.id.length + 1)) && f.startsWith(t.id + '.')).sort();
      for (const f of mine.slice(0, -5)) fs.rmSync(path.join(dir, f), { force: true });
      if (keep === 'max') {
        const maxF = path.join(dir, `${t.id}.max.json`);
        let cur = -1; try { cur = (JSON.parse(fs.readFileSync(maxF, 'utf8')).messages || []).length; } catch { /* chưa có */ }
        const n = (JSON.parse(fs.readFileSync(src, 'utf8')).messages || []).length;
        if (n > cur) fs.copyFileSync(src, maxF);
      }
    } catch { /* sao lưu là phụ, không chặn việc chính */ }
  }
  // các bản có thể khôi phục: đoạn chat đã xoá / file mất, hoặc bản sao có NHIỀU tin hơn bản hiện tại
  recoverables() {
    const dir = this._backupDir();
    const by = new Map();
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(/^([a-z0-9]+)\.(?:(\d+)|max|deleted\.(\d+))\.json$/i); if (!m) continue;
      let t; try { t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
      const n = (t.messages || []).length; if (!n) continue;
      const cur = by.get(m[1]);
      if (!cur || n > cur.n || (n === cur.n && (t.updatedAt || 0) > cur.updatedAt)) by.set(m[1], { id: m[1], file: f, n, title: t.title || 'Đoạn chat', updatedAt: t.updatedAt || Number(m[2] || m[3]) || 0, deleted: /deleted/.test(f) });
    }
    const out = [];
    for (const b of by.values()) {
      const now = this.get(b.id);
      if (!now) out.push({ ...b, reason: b.deleted ? 'deleted' : 'missing', current: 0 });
      else if (b.n > (now.messages || []).length) out.push({ ...b, reason: 'more', current: (now.messages || []).length, title: now.title || b.title });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  restore(id, file) {
    if (!/^[a-z0-9]+\.(\d+|max|deleted\.\d+)\.json$/i.test(file) || !file.startsWith(id + '.')) throw new Error('Bản sao lưu không hợp lệ');
    const t = JSON.parse(fs.readFileSync(path.join(this._backupDir(), file), 'utf8'));
    if (t.id !== id) throw new Error('Bản sao lưu không khớp đoạn chat');
    if (fs.existsSync(this.file(id))) this.backup(t);
    t.archived = false;
    this.log({ ev: 'restore', id, file, n: (t.messages || []).length });
    this.counts.delete(id);
    return this.save(t, { why: 'restore' });
  }
  // danh sách đoạn chat: nhớ theo giờ sửa + cỡ file – đoạn chat rất dài (vài MB) không phải đọc + parse lại mỗi lần làm mới danh sách
  list() {
    const out = [];
    this.listCache = this.listCache || new Map();
    const seen = new Set();
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const full = path.join(this.dir, f);
        let st = null; try { st = fs.statSync(full); } catch { continue; }
        const hit = this.listCache.get(f);
        seen.add(f);
        if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) { out.push(hit.item); continue; }
        let t; try { t = JSON.parse(fs.readFileSync(full, 'utf8')); } catch { t = this.get(f.slice(0, -5)); } // hỏng → lấy bản sao
        if (!t) continue;
        const item = { id: t.id, title: /^# Files mentioned by the user/.test(t.title || '') ? (titleFrom(cleanUserText(((t.messages || []).find((m) => m.role === 'user') || {}).text || '')) || t.title) : t.title, project: t.project, cwd: t.cwd || '', agentId: t.agentId || null, model: t.model, updatedAt: t.updatedAt, pinned: !!t.pinned, archived: !!t.archived, n: (t.messages || []).length, codexThread: t.codexThread || null, origin: t.origin || 'app', ...(t.chromeId ? { chromeId: t.chromeId } : {}) };
        this.listCache.set(f, { mtime: st.mtimeMs, size: st.size, item });
        out.push(item);
      } catch { /* bỏ file hỏng */ }
    }
    for (const k of this.listCache.keys()) if (!seen.has(k)) this.listCache.delete(k);
    return out.sort((a, b) => (b.pinned - a.pinned) || b.updatedAt - a.updatedAt);
  }
  remove(id) {
    // đoạn chat bị xoá: giữ 1 bản trong _backup (khôi phục được nếu lỡ tay), rồi mới xoá
    try { const f = this.file(id); if (fs.existsSync(f)) { fs.copyFileSync(f, path.join(this._backupDir(), `${id}.deleted.${Date.now()}.json`)); this.log({ ev: 'delete', id }); } } catch { /* phụ */ }
    try { fs.unlinkSync(this.file(id)); } catch { /* đã xóa */ }
    this.counts.delete(id);
  }
  hidden() { try { return new Set(JSON.parse(fs.readFileSync(path.join(this.dir, '_hidden.list'), 'utf8'))); } catch { return new Set(); } }
  hide(codexId) { const h = this.hidden(); h.add(codexId); fs.writeFileSync(path.join(this.dir, '_hidden.list'), JSON.stringify([...h])); }
}

// liệt kê file trong thư mục dự án để phát hiện file mới/vừa sửa sau mỗi lượt
function snapshot(dir, limit = 4000) {
  const map = new Map();
  const walk = (d, depth) => {
    if (map.size > limit || depth > 3) return;
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (OUT_EXT.test(e.name)) { try { map.set(p, fs.statSync(p).mtimeMs); } catch { /* bỏ qua */ } }
    }
  };
  walk(dir, 0);
  return map;
}

// Một bước công cụ → khối hiển thị. Nhận cả JSON của `codex exec --json` (command_execution, aggregated_output…)
// lẫn lịch sử từ app-server (commandExecution, aggregatedOutput…).
const snake = (t) => String(t || '').replace(/[A-Z]/g, (m) => '_' + m.toLowerCase());
const STATUS = { inProgress: 'in_progress', in_progress: 'in_progress', failed: 'failed', declined: 'failed' };
// file công cụ vừa tạo: đường dẫn thật trong kết quả (đuôi có thể đổi) → không có thì lấy theo tham số
function docPath(it) {
  const txt = ((it.result && it.result.content) || []).map((c) => c.text || '').join(' ');
  const m = txt.match(/Đã (?:tạo|lưu) \w+: (.+?\.(?:docx|xlsx|pdf|html|csv|txt|md|png|jpe?g)) \(/i);
  return m ? m[1] : String(it.arguments.path);
}
function stepFromItem(it) {
  const status = STATUS[it.status] || 'completed';
  switch (snake(it.type)) {
    case 'command_execution':
      return { sk: 'cmd', title: shownCmd(it.command) || 'Chạy lệnh', output: String(it.aggregated_output ?? it.aggregatedOutput ?? '').slice(-4000), exit: it.exit_code ?? it.exitCode, status };
    case 'mcp_tool_call':
    case 'dynamic_tool_call':
      return { sk: 'tool', server: it.server || it.namespace || '', title: [it.tool === 'document_create' ? '' : TOOL_SHORT[it.server] || it.server || it.namespace, it.server === VPC ? vpcLabel(it.tool, it.arguments) : it.tool === 'design_render' ? '🎨 Xuất thiết kế ' + String((it.arguments && it.arguments.path) || '').split(/[\\/]/).pop() : it.tool === 'document_create' ? '📄 Tạo file ' + String((it.arguments && it.arguments.path) || '').split(/[\\/]/).pop() : it.tool].filter(Boolean).join(' · ') || 'Công cụ', output: it.error ? String(it.error.message || JSON.stringify(it.error)).slice(0, 800) : '', status: it.error ? 'failed' : status, ...(/^(design_render|document_create)$/.test(it.tool) && !it.error && status === 'completed' && it.arguments && it.arguments.path ? { files: [docPath(it)] } : {}) };
    case 'web_search':
      return { sk: 'web', title: it.query || 'Tìm trên web', status };
    case 'file_change': {
      const kind = (c) => (typeof c.kind === 'string' ? c.kind : c.kind && c.kind.type);
      const changes = it.changes || [];
      return { sk: 'file', title: changes.map((c) => `${kind(c) === 'add' ? '+' : kind(c) === 'delete' ? '−' : '~'} ${path.basename(c.path || '')}`).join(', ') || 'Sửa file', files: changes.map((c) => c.path), status };
    }
    case 'reasoning': {
      const text = it.text || [...(it.summary || []), ...(it.content || [])].join('\n');
      return text.trim() ? { sk: 'think', title: 'Suy nghĩ', output: text.slice(0, 4000), status: 'completed' } : null;
    }
    case 'todo_list':
      return { sk: 'plan', title: 'Kế hoạch', items: (it.items || []).map((x) => ({ text: x.text, done: !!x.completed })), status: 'completed' };
    case 'plan':
      return { sk: 'plan', title: 'Kế hoạch', items: String(it.text || '').split(/\r?\n/).filter((l) => l.trim()).map((l) => ({ text: l.replace(/^\s*[-*\d.)]+\s*/, ''), done: false })), status: 'completed' };
    case 'image_generation':
      return { sk: 'tool', title: 'Tạo ảnh' + (it.revisedPrompt ? ': ' + it.revisedPrompt.slice(0, 80) : ''), files: it.savedPath ? [it.savedPath] : [], status };
    default:
      return null;
  }
}

// lệnh hiện cho người dùng: bỏ lớp vỏ shell Codex bọc ngoài (/bin/bash -lc '…', powershell -Command "…") cho dễ đọc
function shownCmd(c) {
  const s = String(c || '').trim();
  const m = s.match(/^(?:\/(?:usr\/)?bin\/)?(?:ba|z)?sh\s+-l?c\s+(['"])([\s\S]*)\1$/) ||
    s.match(/^"?[^"]*?(?:powershell|pwsh)(?:\.exe)?"?\s+(?:-\w+\s+)*?-(?:Command|c)\s+(['"])([\s\S]*)\1$/i);
  return m ? m[2] : s;
}

// mô tả ngắn 1 thao tác điều khiển máy: "Bấm (640, 400)", "Gõ: xin chào"…
function vpcLabel(tool, a) {
  a = a || {};
  const xy = (x, y) => (x !== undefined && y !== undefined ? ` (${x}, ${y})` : '');
  switch (tool) {
    case 'list_windows': return 'Xem danh sách cửa sổ';
    case 'focus_window': return 'Chọn cửa sổ ' + (a.window_id || '');
    case 'screenshot': return 'Chụp màn hình';
    case 'click': return (a.double ? 'Bấm đúp' : a.button === 'right' ? 'Bấm chuột phải' : 'Bấm') + xy(a.x, a.y);
    case 'move': return 'Di chuột' + xy(a.x, a.y);
    case 'drag': return 'Kéo thả' + xy(a.from_x, a.from_y) + ' →' + xy(a.to_x, a.to_y);
    case 'scroll': return (Number(a.amount) < 0 ? 'Cuộn lên' : 'Cuộn xuống') + xy(a.x, a.y);
    case 'type_text': return 'Gõ: ' + String(a.text || '').replace(/\s+/g, ' ').slice(0, 60);
    case 'press_keys': return 'Phím ' + (a.keys || '');
    case 'open': return 'Mở ' + (a.target || '');
    case 'wait': return `Chờ ${a.seconds || 1} giây`;
    default: return tool || '';
  }
}

// tiêu đề đoạn chat từ tin nhắn đầu: bỏ mã skill ($simi-...), viết hoa chữ đầu
function titleFrom(text) {
  const plain = text.replace(/\$[\w-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const skill = (text.match(/\$([\w-]+)/) || [])[1];
  const t = (plain || (skill ? 'Skill ' + skill : 'Đoạn chat')).slice(0, 60);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------- ⚡ trả lời nhanh ----------
const ESCALATE = Symbol('escalate');
const ESCALATE_MARK = '[[CAN_CONG_CU]]';
const FAST_GUIDE = [
  'Bạn là trợ lý AI SIMI trong app Văn Phòng AI. Trả lời bằng tiếng Việt (trừ khi người dùng yêu cầu khác), rõ ràng, đi thẳng vào việc, dùng Markdown khi hợp.',
  'Ở chế độ này bạn KHÔNG có công cụ: không đọc / ghi file trên máy, không mở web, không chạy lệnh, không điều khiển máy tính hay trình duyệt, không tạo ảnh / video.',
  `Nếu muốn làm đúng yêu cầu mà cần một trong các việc đó – tạo, sửa, lưu hoặc xuất file (Word, Excel, PDF, ảnh…), đọc file chưa được đính kèm, mở trang web hay link, tra thông tin mới / thời sự / giá cả hiện tại, chạy lệnh, điều khiển máy, tạo ảnh / video, hoặc người dùng gọi skill – thì chỉ trả lời đúng một dòng: ${ESCALATE_MARK} và không viết gì thêm. Không bao giờ trả lời rằng bạn không có công cụ, chưa thể làm trong phiên / chế độ này hay sẽ làm khi có công cụ: những lúc đó chỉ ghi đúng dòng trên (app tự chuyển sang chế độ có công cụ).`,
  'Ảnh đính kèm: đọc trực tiếp. Dịch, tóm tắt, viết lại, soạn thảo, giải thích, tính toán, trả lời câu hỏi: trả lời luôn.',
  FOCUS_RULE,
].join('\n');
const NO_TOOL_HOLD = 160; // số chữ đầu cần có để biết câu mở đầu "Mình / Em…" có phải lời "không có công cụ" không
const FAST_FIRST_BYTE_MS = Number(process.env.VP_FAST_FIRST_BYTE_MS) || 45000; // chờ Gateway / model bắt đầu phản hồi
const FAST_IDLE_MS = Number(process.env.VP_FAST_IDLE_MS) || 60000; // đang trả lời mà im lặng quá lâu
// model chat chuyên vẽ ảnh (vd muse-image-chat): vẽ xong mới trả về → im lặng lâu là bình thường
const IMAGE_CHAT = /image|muse/i;
const IMAGE_WAIT_MS = Number(process.env.VP_IMAGE_WAIT_MS) || 240000;
// gửi kèm ảnh: model đọc ảnh lâu hơn → chờ thêm 12 giây / ảnh (tối đa 3 phút)
const firstByteWait = (nImg) => Math.min(180000, FAST_FIRST_BYTE_MS + 12000 * Math.max(0, nImg));
const MAX_IMAGES = 10;
// đang stream: ghi đệm đoạn chat ra đĩa mỗi 4 giây (trước là 1,5 giây). Ghi file là việc đồng bộ ở tiến trình chính –
// đoạn chat dài (vài MB) ghi dày quá làm khựng cả giao diện. Lúc xong, lúc thoát app, lúc cập nhật đều ghi ngay nên không mất.
const SAVE_EVERY_MS = 4000;
const IMG_MAX_SIDE = 1568;     // cạnh dài tối đa model đọc rõ – lớn hơn chỉ làm chậm (ảnh bị thu nhỏ phía máy chủ)
const IMG_MAX_BYTES = 1.2e6;
// ảnh chụp / infographic gốc thường 3–8MB, 3000–5000px: gửi nguyên 7 ảnh → yêu cầu hàng chục MB, model đọc rất lâu → quá 45 giây.
// Thu nhỏ về ≤1568px (JPEG 85) trước khi gửi – chữ trên ảnh vẫn đọc rõ; giữ bản gốc của người dùng. Lỗi gì thì dùng ảnh gốc.
function shrinkImage(file) {
  try {
    const st = fs.statSync(file);
    let nativeImage; try { ({ nativeImage } = require('electron')); } catch { return file; }
    if (!nativeImage || typeof nativeImage.createFromPath !== 'function') return file;
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return file;
    const { width, height } = img.getSize();
    const side = Math.max(width, height);
    if (side <= IMG_MAX_SIDE && st.size <= IMG_MAX_BYTES) return file;
    const dir = path.join(os.tmpdir(), 'vpai-img'); fs.mkdirSync(dir, { recursive: true });
    const key = require('crypto').createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
    const out = path.join(dir, key + '.jpg');
    if (fs.existsSync(out)) return out;
    const k = Math.min(1, IMG_MAX_SIDE / side);
    const small = k < 1 ? img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' }) : img;
    fs.writeFileSync(out, small.toJPEG(85));
    return out;
  } catch { return file; }
}
// báo cho công cụ tạo ảnh (image_generate) biết model chat người dùng ĐANG chọn → ảnh đi theo đúng hãng (GPT / Gemini…)
// 📊 lượt có công cụ: tách thời gian AI ngoài công cụ / công cụ, mức suy nghĩ thực tế (Codex ghi trong phiên), số đo công cụ ảnh
const NON_TOOL_STEP = new Set(['think', 'plan']);
function turnTiming(t, msg) {
  const steps = (msg.blocks || []).filter((b) => b.kind === 'step' && !NON_TOOL_STEP.has(b.sk) && Number.isFinite(b.ms));
  if (!steps.length && !msg.effortSent && !msg.effortActual && !(msg.media && msg.media.length)) return {};
  const toolMs = steps.reduce((n, b) => n + b.ms, 0);
  return {
    effortChat: t.effort || '', effortSent: msg.effortSent || null, effortActual: msg.effortActual || null,
    ...(msg.startMs !== undefined ? { startMs: msg.startMs } : {}),
    toolMs, aiMs: Math.max(0, (msg.ms || 0) - toolMs),
    ...(msg.imageStats ? { image: msg.imageStats } : {}),
    ...(msg.media && msg.media.length ? { media: msg.media.length, previewShownMs: msg.previewShownMs ?? null } : {}),
  };
}
// mức suy nghĩ Codex THỰC SỰ dùng cho lượt (turn_context.effort trong file phiên) – có thể khác mức app gửi
const rolloutCache = new Map();
function rolloutEffort(threadId) {
  if (!threadId) return null;
  try {
    let file = rolloutCache.get(threadId);
    if (!file || !fs.existsSync(file)) {
      file = null;
      const root = path.join(codexHome(), 'sessions');
      for (let d = 0; d < 45 && !file; d++) {
        const day = new Date(Date.now() - d * 86400000);
        const dir = path.join(root, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
        let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
        const hit = names.find((n) => n.endsWith(threadId + '.jsonl'));
        if (hit) file = path.join(dir, hit);
      }
      if (!file) return null;
      rolloutCache.set(threadId, file);
    }
    const size = fs.statSync(file).size; const len = Math.min(size, 1024 * 1024);
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n').filter((l) => l.includes('"turn_context"'));
    for (let i = lines.length - 1; i >= 0; i--) {
      try { const p = JSON.parse(lines[i]).payload || {}; return p.effort || (p.collaboration_mode && p.collaboration_mode.settings && p.collaboration_mode.settings.reasoning_effort) || null; } catch { /* dòng bị cắt */ }
    }
  } catch { /* phụ */ }
  return null;
}

// 🖼️ yêu cầu ảnh rõ ràng (tạo / sửa ảnh): model chỉ cần gọi image_generate với prompt tốt → lượt đó suy nghĩ "low"
// khi người dùng chưa tự chọn mức suy nghĩ, mức mặc định của model cao hơn low và model có mức low (danh sách model).
// turn/start của Codex giữ mức suy nghĩ cho các lượt sau → lượt kế tiếp không phải việc ảnh thì đặt lại mức mặc định.
const IMAGE_ASK = /(tạo|vẽ|thiết kế|làm|xuất|sửa|chỉnh|đổi màu|đổi nền|thay nền|xo[aá] nền|tách nền|xo[aá] chữ|làm nét|phục chế|retouch|outpaint)[^\n.?!]{0,60}(ảnh|hình|banner|poster|logo|thumbnail|bìa|avatar|sticker)/i;
const IMAGE_EDIT_ASK = /(đổi màu|đổi nền|thay nền|xo[aá] nền|tách nền|xo[aá] chữ|làm nét|retouch|^\s*(sửa|chỉnh))/i;
const NOT_IMAGE_ASK = /(báo cáo|bảng tính|excel|word|slide|thuyết trình|kế hoạch|phân tích|nghiên cứu|so sánh|hợp đồng|code|website|trang web|video|phim)/i;
function isImageAsk(text, atts = []) {
  const s = String(text || '').trim();
  if (!s || s.length > 400 || NOT_IMAGE_ASK.test(s)) return false;
  return IMAGE_ASK.test(s) || (atts.some((a) => a && a.image) && IMAGE_EDIT_ASK.test(s));
}
const EFFORT_RANK = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
function modelEffort(model) {
  const cfg = simi.readCodexConfig();
  let entry = null;
  try {
    const file = cfg.catalogPath || path.join(process.env.CODEX_HOME || path.join(require('os').homedir(), '.codex'), 'ltn-model-catalog.json');
    const cat = JSON.parse(fs.readFileSync(file, 'utf8'));
    entry = (Array.isArray(cat) ? cat : (cat && cat.models) || []).find((x) => x && x.slug === model) || null;
  } catch { entry = null; }
  const levels = entry && Array.isArray(entry.supported_reasoning_levels) ? entry.supported_reasoning_levels.map((l) => (l && l.effort) || l) : [];
  return { def: cfg.effort || (entry && entry.default_reasoning_level) || '', levels };
}
function turnEffort(t, chosen, model, text, atts) {
  if (chosen) return { effort: chosen, light: false };
  const { def, levels } = modelEffort(model);
  if (isImageAsk(text, atts) && levels.includes('low') && EFFORT_RANK.indexOf(def) > EFFORT_RANK.indexOf('low')) return { effort: 'low', light: true };
  if (t.lightEffort) return { effort: def || null, light: false };
  return { effort: null, light: false };
}

function noteChatModel(model) {
  if (!model) return;
  try {
    const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'ltn-chat-model.json'), JSON.stringify({ model, at: Date.now() }));
  } catch { /* không ghi được thì công cụ ảnh tự đoán như cũ */ }
}
const { routeTurn, isLight, saysNoTool, NO_TOOL_START } = require('./chat-route');
const { classifyError, explainError } = require('./chat-errors');
const FAST_FILE_OK = /\.(png|jpe?g|webp|gif)$/i;
// gọi skill: $simi-tao-anh (cách app chèn) hoặc /simi-tao-anh
const SKILL_CALL = /(^|\s)[/$][a-z][a-z0-9-]{1,40}(\s|$)/i;

// phân loại nhanh / công cụ: xem src/chat-route.js (12/2026 – thay regex 1 tầng cũ)
// đủ điều kiện trả lời nhanh – tự quyết định, user không phải chỉnh gì. Trả về true/false như cũ; lý do ghi vào
// lastRoute (→ _turns.log "route") để biết lượt nào bị xếp sai.
function routeOf(t, text, atts, ments) {
  // đoạn chat mở từ ChatGPT Work: luôn ghi vào cùng phiên Codex để hai bên khớp nhau – trừ câu nhẹ (chào, cảm ơn…),
  // câu đó trả lời nhanh, không cần dựng Codex; lượt Codex sau vẫn được kèm trao đổi này (withFastHistory)
  if (t.origin === 'codex' && !(isLight(text) && !atts.length && !ments.length)) return { fast: false, reason: 'đoạn chat của ChatGPT Work' };
  const r = routeTurn(t, text, atts, ments, { skillCall: SKILL_CALL.test(text), fileOk: (a) => FAST_FILE_OK.test(a.path) });
  if (!r.fast) return r;
  const okImages = atts.filter((a) => a.image).every((a) => { try { return fs.statSync(a.path).size < 8e6; } catch { return false; } });
  return okImages ? r : { fast: false, reason: 'ảnh lớn' };
}
function fastEligible(t, text, atts, ments) {
  return routeOf(t, text, atts, ments).fast;
}

// model của tài khoản riêng lưu dạng "nguồn::model" (vd "claude-cli::opus", "codex-cli::gpt-5.6-sol"); model SIMI giữ nguyên tên
const EXT_SOURCES = new Set(['codex-cli', 'claude-cli', 'antigravity-cli', 'gemini-cli', 'ollama', 'anthropic-api', 'openai-api', 'gemini-api']);
function parseModel(v) {
  const m = /^([a-z-]+)::(.*)$/.exec(String(v || ''));
  return m && EXT_SOURCES.has(m[1]) ? { source: m[1], model: m[2] } : null;
}
const EXT_GUIDE = 'Bạn là trợ lý AI trong app Văn Phòng AI, đang trò chuyện với nhân viên văn phòng. Trả lời bằng tiếng Việt (trừ khi được hỏi bằng ngôn ngữ khác), rõ ràng, đúng trọng tâm; dùng Markdown (tiêu đề, danh sách, bảng) khi giúp dễ đọc. Đọc đoạn hội thoại trước đó để giữ mạch, chỉ trả lời tin nhắn mới.';

const blockText = (m) => (m.role === 'user' ? m.text || '' : (m.blocks || []).filter((b) => b.kind === 'text').map((b) => b.text).join('\n')).trim();

// 🧠 Ghi nhớ gọn: đoạn chat dài → phần cũ được AI tóm thành "ghi nhớ" (sản phẩm, số liệu, quyết định, giọng văn, việc dở),
// mỗi lượt chỉ gửi ghi nhớ + vài lượt gần nhất nguyên văn → nhanh hơn mà không quên. Tóm chạy ngầm sau khi trả lời xong.
const MEMO_KEEP = 8;            // số tin gần nhất luôn gửi nguyên văn
const MEMO_MIN_CHARS = 6000;    // phần cũ chưa tóm đủ dài mới tóm
const MEMO_MIN_MSGS = 6;
const MEMO_CHUNK_CHARS = 60000; // mỗi lần tóm tối đa chừng này chữ hội thoại
// phiên Codex lớn hơn chừng này (mỗi bước) → lượt sau mở phiên gọn (Ghi nhớ + vài tin gần nhất ≈ 15–25 nghìn token).
// 12/2026: 80k → 40k – mục tiêu mỗi bước dưới ~35 nghìn token; Gateway đã bỏ bớt công cụ nên phần cố định chỉ còn ~10–15 nghìn.
const ROLL_TOKENS = 40000;
const PROJECT_CTX_CHARS = 7000;  // bối cảnh dự án kèm theo lượt đầu của đoạn chat mới
const PROJECT_SUMMARY_GAP_MS = 2 * 60 * 1000; // tóm tắt dự án cập nhật tối đa 2 phút / lần (trừ khi có nhiều nội dung mới)
const PROJECT_GUIDE = [
  'Bạn cập nhật TÓM TẮT SỐNG của một dự án. Đoạn chat MỚI trong dự án chỉ được đọc bản tóm tắt này (không đọc lại các đoạn cũ), nên phải đủ để làm tiếp đúng.',
  'Gộp TÓM TẮT HIỆN CÓ với thông tin mới từ đoạn chat. Giữ đúng 5 mục, gạch đầu dòng ngắn:',
  '## Mục tiêu – dự án / sản phẩm nhằm làm gì, cho ai.',
  '## Quyết định đã chốt – giữ nguyên văn số liệu, tên, giá, quy tắc, câu chữ đã duyệt; quyết định mới thay quyết định cũ thì chỉ giữ bản mới.',
  '## Trạng thái hiện tại – đã làm xong gì (kèm tên file / đường dẫn), đang ở bước nào.',
  '## Việc đang chờ – việc người dùng dặn mà chắc chắn chưa làm; lỗi chưa xử lý xong.',
  '## Tệp và đường dẫn quan trọng – đường dẫn đầy đủ.',
  'Không bịa, bỏ chào hỏi và chi tiết vụn. Tiếng Việt, tối đa khoảng 600 từ. Chỉ trả về bản tóm tắt mới.',
].join('\n');
const memoOf = (t) => (t.memo && t.memo.text && t.memo.upTo >= 0 && t.memo.upTo <= t.messages.length ? t.memo : null);
const memoBlock = (t) => { const m = memoOf(t); return m ? `GHI NHỚ CỦA ĐOẠN CHAT NÀY (${m.upTo ? `tóm gọn ${m.upTo} tin trước đó` : 'người dùng ghi sẵn'} – coi như bạn đã biết, dùng khi liên quan; việc trong đó đã xử lý, không tự làm lại):\n${m.text}` : ''; };
// các tin chưa tóm, không gồm lượt đang chạy
const sinceMemo = (t) => t.messages.slice(memoOf(t) ? t.memo.upTo : 0, -2).filter((m) => m.role === 'user' || m.status === 'done');
const MEMO_GUIDE = [
  'Bạn cập nhật GHI NHỚ của một đoạn chat công việc. Ghi nhớ này được dùng THAY cho phần hội thoại cũ, nên phải giữ đủ những gì cần để làm tiếp:',
  '- Thông tin sản phẩm / khách hàng / dự án: tên, thông số, giá, số liệu, ngày, link, tên file, tên người.',
  '- Quyết định đã chốt, nội dung đã duyệt (câu chữ, slogan, thông điệp chính – giữ nguyên văn nếu ngắn).',
  '- Yêu cầu về giọng văn, định dạng, độ dài, điều không được nói.',
  '- Việc ĐÃ LÀM XONG: ghi ngắn trong mục "Đã xong (không làm lại)" kèm tên file kết quả – để lượt sau không làm lại.',
  '- Mục "Còn dở" chỉ ghi việc người dùng dặn mà chắc chắn CHƯA làm; việc đã xong thì không bao giờ để ở đây.',
  '- Đường dẫn đầy đủ của file / thư mục / trang web đã dùng hoặc đã tạo (giữ nguyên văn).',
  '- Lỗi CHƯA xử lý xong (thông báo lỗi chính, đã thử gì) – lỗi đã sửa xong thì bỏ.',
  '- Sở thích của người dùng.',
  'Bỏ chào hỏi, câu thử, nội dung đã bị thay bằng bản mới. Không bịa. Viết tiếng Việt, gạch đầu dòng ngắn, chia mục, tối đa khoảng 1200 từ.',
  'Chỉ trả về nội dung ghi nhớ mới (đã gộp ghi nhớ cũ với phần hội thoại mới).',
].join('\n');

function fastRequest(t, model, text, atts, persona, extra = '') {
  const input = []; let budget = 60000;
  const past = sinceMemo(t).slice(-24);
  for (const m of past.reverse()) {
    const txt = blockText(m).slice(0, 8000);
    if (!txt) continue;
    if ((budget -= txt.length) < 0) break;
    input.unshift(m.role === 'user' ? { role: 'user', content: [{ type: 'input_text', text: txt }] } : { role: 'assistant', content: [{ type: 'output_text', text: txt }] });
  }
  const content = [{ type: 'input_text', text }];
  for (const a of atts.filter((x) => x.image).slice(0, MAX_IMAGES)) {
    const p = shrinkImage(a.path);
    const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
    content.push({ type: 'input_image', image_url: `data:image/${ext};base64,${fs.readFileSync(p).toString('base64')}` });
  }
  input.push({ role: 'user', content });
  const memo = memoBlock(t);
  // để "Mặc định" mà chỉ là câu ngắn, không kèm ảnh (viết lại, hỏi nhanh) → suy nghĩ mức thấp cho nhanh
  const effort = t.effort || (text.length < 600 && !atts.length ? 'low' : '');
  return { model, instructions: FAST_GUIDE + (persona ? `\n\n${persona}` : '') + (memo ? `\n\n${memo}` : '') + (extra ? `\n\n${extra}` : ''), input, stream: true, store: false, prompt_cache_key: `vp-fast-${t.id}`, ...(effort ? { reasoning: { effort } } : {}) };
}

// trao đổi nhanh sau lượt Codex cuối cùng → kèm vào lời nhắn gửi Codex
function withFastHistory(t, prompt) {
  const msgs = t.messages.slice(0, -2);
  let lastCodex = -1;
  msgs.forEach((m, i) => { if (m.role === 'assistant' && !m.fast) lastCodex = i; });
  const extra = msgs.slice(lastCodex + 1).filter((m) => m.role === 'user' || m.fast);
  if (!extra.some((m) => m.fast)) return prompt;
  const lines = extra.map((m) => `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${blockText(m).slice(0, 3000)}`).join('\n\n').slice(-12000);
  return `(Trao đổi gần đây trong đoạn chat này – đã trả lời xong, chỉ để hiểu bối cảnh:)\n${lines}\n\n---\n\n${prompt}`;
}

// sau khi sửa tin nhắn mà không cắt được lịch sử phiên Codex cũ → phiên mới, kèm bản tóm lược hội thoại đã giữ lại
function withTranscript(t, prompt) {
  const msgs = sinceMemo(t);
  const memo = memoBlock(t);
  if (!msgs.length) return memo ? `${memo}\n\n---\n\n${prompt}` : prompt;
  const lines = msgs.map((m) => `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${blockText(m).slice(0, 3000)}`).join('\n\n').slice(-16000);
  return `${memo ? memo + '\n\n' : ''}(Lịch sử đoạn chat này – các yêu cầu trong đó đã xử lý xong, chỉ để hiểu bối cảnh:)\n${lines}\n\n---\n\n${prompt}`;
}

function buildPrompt(t, text, atts, persona) {
  let prompt = text;
  const files = atts.filter((a) => !a.image);
  if (files.length) prompt += `\n\nTệp đính kèm (đọc trực tiếp từ đường dẫn):\n${files.map((a) => `- ${a.path}`).join('\n')}`;
  if (persona) prompt = `${persona}\n\n---\n\n${prompt}`;
  if (t.codexThread) return prompt; // phiên cũ đã có hướng dẫn chung
  return prompt + '\n\n(Trả lời bằng tiếng Việt, trừ khi người dùng yêu cầu khác. Nếu tạo file, lưu vào thư mục làm việc hiện tại và nêu đường dẫn.)';
}

// file kết quả: mới / vừa sửa trong thư mục dự án, file Codex báo đã sửa, file được nhắc tới trong câu trả lời
// file nháp của AI / file tạm của Office → không hiện thành file kết quả
function isScratch(p, base) {
  const r = path.resolve(p);
  if (SCRATCH_NAME.test(path.basename(r)) || underPath(SCRATCH, r)) return true;
  if (!base || !underPath(base, r)) return false;
  return SCRATCH_DIR.test(path.sep + path.relative(base, r)); // chỉ xét thư mục con trong thư mục làm việc
}

// file kết quả AI nhắc tới trong câu trả lời (đường dẫn tuyệt đối có đuôi tài liệu / ảnh) nhưng không có trên máy
const ABS_FILE = /(?<![\w:/.\\])(?:[A-Za-z]:[\\/]|\/)[^\s"'`<>|*?()[\]]*?\.(?:png|jpe?g|webp|svg|pdf|docx?|xlsx?|pptx?|csv|html?|zip|mp3|mp4|txt|md)\b/gi;
function missingFiles(dir, blocks) {
  const txt = blocks.filter((b) => b.kind === 'text').slice(-2).map((b) => b.text || '').join('\n');
  const out = new Set();
  for (const raw of txt.match(ABS_FILE) || []) {
    const p = raw.replace(/[.,;:]+$/, '');
    try { fs.statSync(p); } catch { out.add(p); }
  }
  return [...out].slice(0, 5);
}
const RETRY_WAIT_MS = Number(process.env.VP_TURN_RETRY_MS) || 1500;
const RETRY_TEXT = '(Lượt vừa rồi bị ngắt do lỗi kết nối tới máy chủ AI trước khi làm được gì – làm lại đúng yêu cầu gần nhất của người dùng ở trên, không hỏi lại.)';

function collectFiles(dir, before, t0, blocks) {
  const files = new Set();
  if (before) for (const [p, m] of snapshot(dir)) if ((!before.has(p) || before.get(p) < m) && m >= t0 - 2000) files.add(p);
  const add = (f) => { const p = path.resolve(dir, f); try { if (fs.statSync(p).isFile()) files.add(p); } catch { /* không tồn tại */ } };
  for (const b of blocks) if (b.files) b.files.forEach(add);
  const txt = blocks.filter((b) => b.kind === 'text').map((b) => b.text).join('\n');
  (txt.match(MENTIONED_FILE) || []).forEach(add);
  return [...files].filter((p) => !isScratch(p, dir)).slice(0, 24).map((p) => ({ path: p, name: path.basename(p), image: IMG_EXT.test(p) }));
}

// ---------- lịch sử từ Codex (ChatGPT Work) ----------
const PERSONA_SPLIT = '\n\n---\n\n';
const OUR_HINT = /\n\n\(Trả lời bằng tiếng Việt, trừ khi người dùng yêu cầu khác\.[^)]*\)\s*$/;
// bỏ phần vai trò + hướng dẫn mà app tự chèn vào tin nhắn đầu
function cleanUserText(text) {
  let t = String(text || '').replace(OUR_HINT, '').replace(/\n\n\(Người dùng (?:chọn|gọi) [^)]*\)\s*$/, '');
  if (/^Bạn là .+ trong Văn Phòng AI\./.test(t) && t.includes(PERSONA_SPLIT)) t = t.slice(t.indexOf(PERSONA_SPLIT) + PERSONA_SPLIT.length);
  // ChatGPT Work gửi kèm file: "# Files mentioned by the user: … ## My request: <yêu cầu>" → chỉ giữ yêu cầu
  const fm = t.match(/^# Files mentioned by the user:[\s\S]*?\n## My request(?: for Codex)?:\s*\n([\s\S]*)$/);
  if (fm) t = fm[1];
  return t.replace(/\n\nTệp đính kèm \(đọc trực tiếp từ đường dẫn\):\n(- .+\n?)+$/, '').trim();
}

const normPath = (p) => { const r = path.resolve(String(p || '')).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? r.toLowerCase() : r; };
const samePath = (a, b) => normPath(a) === normPath(b);
const underPath = (base, p) => normPath(p) === normPath(base) || normPath(p).startsWith(normPath(base) + path.sep);

// ---- dự án & đoạn chat ghim của ChatGPT Work (Codex desktop) – để danh sách chat trong app chia nhóm giống Codex ----
const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
let uiCache = { at: 0, mtime: -1, v: null };
function codexUiState() {
  const file = path.join(codexHome(), '.codex-global-state.json');
  let st = null; try { st = fs.statSync(file); } catch { /* chưa có Codex desktop */ }
  if (uiCache.v && (st ? st.mtimeMs : 0) === uiCache.mtime) return uiCache.v;
  const v = { ok: false, projects: [], pinned: new Set() };
  let j = null;
  try { j = st ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; } catch { j = null; }
  if (j && typeof j === 'object') {
    v.ok = true;
    const lp = j['local-projects'];
    if (lp && typeof lp === 'object') { // bản mới: { id: { name, rootPaths } } + project-order
      const order = Array.isArray(j['project-order']) ? j['project-order'].filter((id) => lp[id]) : [];
      for (const id of [...order, ...Object.keys(lp).filter((id) => !order.includes(id))]) {
        const p = lp[id] || {}; const roots = (Array.isArray(p.rootPaths) ? p.rootPaths : []).filter((x) => typeof x === 'string' && x);
        if (roots.length) v.projects.push({ name: String(p.name || path.basename(roots[0])).slice(0, 80), dir: roots[0], roots });
      }
    }
    if (!v.projects.length) { // bản cũ: danh sách thư mục đã mở
      const labels = j['electron-workspace-root-labels'] && typeof j['electron-workspace-root-labels'] === 'object' ? j['electron-workspace-root-labels'] : {};
      const roots = [...(Array.isArray(j['electron-saved-workspace-roots']) ? j['electron-saved-workspace-roots'] : []), ...(Array.isArray(j['active-workspace-roots']) ? j['active-workspace-roots'] : [])];
      for (const r of roots) if (typeof r === 'string' && r && !v.projects.some((p) => samePath(p.dir, r))) v.projects.push({ name: String(labels[r] || path.basename(r)).slice(0, 80), dir: r, roots: [r] });
    }
    // đoạn chat ghim: tên khoá khác nhau giữa các bản → nhận mọi khoá có chữ "pinned" chứa id đoạn chat
    for (const [k, val] of Object.entries(j)) {
      if (!/pinned/i.test(k)) continue;
      const ids = Array.isArray(val) ? val : val && typeof val === 'object' ? Object.keys(val).filter((x) => val[x]) : [];
      for (const x of ids) if (typeof x === 'string' && /^[0-9a-f-]{16,}$/i.test(x)) v.pinned.add(x.toLowerCase());
    }
  }
  uiCache = { at: Date.now(), mtime: st ? st.mtimeMs : 0, v };
  return v;
}
// thư mục nháp Codex tự tạo cho đoạn chat không thuộc dự án (Documents\Codex\<ngày>\…, ~/.codex, thư mục tạm)
const codexScratch = (cwd) => !cwd || underPath(path.join(os.homedir(), 'Documents', 'Codex'), cwd) || underPath(codexHome(), cwd) || underPath(os.tmpdir(), cwd) || /[\\/]Codex[\\/]\d{4}-\d{2}-\d{2}(?:[\\/]|$)/i.test(String(cwd));

function threadTitle(th) {
  const t = th.name || cleanUserText(th.preview).replace(/\s+/g, ' ').trim();
  return (t || 'Đoạn chat').slice(0, 80);
}

// lượt hội thoại của app-server → tin nhắn dạng của tab Chat
function messagesFromThread(th, saveDataImage) {
  const msgs = [];
  for (const turn of th.turns || []) {
    let bot = null;
    const ts = (turn.startedAt || th.updatedAt) * 1000;
    const assistant = () => bot || (bot = { role: 'assistant', model: th.model || '', blocks: [], files: [], ts, status: turn.status === 'failed' ? 'error' : 'done', ms: turn.durationMs || 0 });
    for (const it of turn.items || []) {
      if (it.type === 'userMessage') {
        const parts = it.content || [];
        const pm = parts.filter((c) => c.type === 'mention' && /^plugin:\/\//.test(c.path || '')).map((c) => ({ kind: 'plugin', id: c.path.slice(9), name: c.name }));
        const text = cleanUserText(parts.map((c) => (c.type === 'text' ? c.text : c.type === 'skill' ? `$${c.name}` : c.type === 'mention' ? (/^plugin:/.test(c.path || '') ? '' : `$${c.name}`) : '')).filter(Boolean).join(' '));
        const attachments = [];
        for (const c of parts) {
          if (c.type === 'localImage' && c.path) attachments.push({ path: c.path, name: path.basename(c.path), image: true });
          else if (c.type === 'image' && /^data:image\//.test(c.url || '')) { const p = saveDataImage(c.url); if (p) attachments.push({ path: p, name: path.basename(p), image: true }); }
          else if (c.type === 'localAudio' && c.path) attachments.push({ path: c.path, name: path.basename(c.path), image: false });
        }
        msgs.push({ role: 'user', text: pm.length ? `${pm.map((m) => '@' + m.name).join(' ')} ${text}`.trim() : text, attachments, ts, ...(pm.length ? { mentions: pm } : {}) });
      } else if (it.type === 'agentMessage') {
        if (it.text) assistant().blocks.push({ kind: 'text', text: it.text });
      } else {
        const st = stepFromItem(it);
        if (st) assistant().blocks.push({ ...st, id: it.id, kind: 'step' });
      }
    }
    if (bot) {
      if (turn.error && turn.error.message) bot.error = turn.error.message;
      bot.files = collectFiles(th.cwd, null, 0, bot.blocks);
      msgs.push(bot);
    }
  }
  return msgs;
}

function wasBlocked(stderr, blocks) {
  const failed = (b) => b.status === 'failed' || (b.exit !== undefined && b.exit !== null && b.exit !== 0);
  return BLOCKED.test(stderr) || blocks.some((b) => b.kind === 'step' && b.output && failed(b) && BLOCKED.test(b.output));
}

// ---------- hỏi quyền (yêu cầu từ Codex app-server) → khối "ask" hiện trong đoạn chat ----------
// Legacy Computer Use/browser MCP names; Windows @oai/sky runs through node_repl.
const isCU = (n) => /^(computer[-_]use|cua[-_]repl)$/i.test(String(n || ''));
const VPC = 'vp_computer'; // công cụ điều khiển máy tính của Văn Phòng AI (src/computer/mcp.js)
const VPC_READONLY = new Set(['screenshot', 'wait', 'list_windows']);
// người dùng muốn MỞ link trong trình duyệt (khác với chỉ dán link để hỏi nhanh)
const OPEN_ASK = /trình duyệt|browser|truy cập|(mở|vào|xem)\s+(giúp\s+|giùm\s+|cho\s+\S+\s+)?(link|trang|web|đường dẫn|https?:)/i;
const TOOL_SHORT = { vp_browser: 'Trình duyệt SIMI', 'computer-use': 'Computer Use', cua_repl: 'Computer Use', simi_browser: 'Công cụ SIMI', vp_computer: 'Điều khiển máy' };
const SERVER_NAME = { vp_browser: 'Trình duyệt SIMI (cạnh khung chat)', 'computer-use': 'Computer Use (điều khiển máy tính)', cua_repl: 'Computer Use (điều khiển máy tính)', simi_browser: 'Công cụ SIMI', vp_computer: 'Điều khiển máy tính' };
const serverName = (n) => SERVER_NAME[n] || n || 'Công cụ';
const ALLOW = { id: 'accept', label: 'Cho phép', done: '✓ Đã cho phép', style: 'primary' };
const DECLINE = { id: 'decline', label: 'Từ chối', done: '✕ Đã từ chối', style: 'ghost' };
const SESSION = { id: 'session', label: 'Luôn cho phép trong đoạn chat này', done: '✓ Luôn cho phép trong đoạn chat này' };
const ALWAYS = { id: 'always', label: 'Luôn cho phép', done: '✓ Luôn cho phép (đã lưu)' };
// chuyển đoạn chat sang "Tự cho phép mọi lệnh" (danger-full-access) và nhớ cho các đoạn chat sau → không hỏi nữa
const ALL = { id: 'all', label: 'Luôn cho phép, không hỏi nữa', done: '✓ Từ giờ tự cho phép mọi lệnh', title: 'Chuyển sang "Tự cho phép mọi lệnh" – đổi lại ở ô quyền dưới ô nhập' };
const FULL = 'danger-full-access';
// các yêu cầu tự đồng ý khi đoạn chat ở chế độ "Tự cho phép mọi lệnh" (không gồm điều khiển chuột/bàn phím, plugin)
const AUTO_OK = new Set(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/permissions/requestApproval']);

// chương trình chính của 1 lệnh: bỏ lớp powershell/bash bọc ngoài, "& 'C:\…\node.exe' x.mjs" → node
function cmdProgram(c) {
  let s = shownCmd(c).trim().replace(/^&\s*/, '');
  const m = s.match(/^(['"])(.*?)\1/) || s.match(/^(\S+)/);
  if (!m) return '';
  s = (m[2] !== undefined ? m[2] : m[1]).replace(/\\\\/g, '\\'); // chuỗi có thể còn \\ kép
  return (s.split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '').slice(0, 60);
}

// câu hỏi dạng form (MCP elicitation / request_user_input) → các ô nhập đơn giản
function schemaFields(schema) {
  const props = (schema && schema.properties) || {};
  const req = new Set((schema && schema.required) || []);
  return Object.entries(props).slice(0, 8).map(([name, f]) => {
    const opts = f.enum || (f.oneOf || f.anyOf || []).map((o) => o.const).filter((x) => x !== undefined);
    const labels = f.enumNames || (f.oneOf || f.anyOf || []).map((o) => o.title || o.const);
    return { name, label: f.title || name, hint: f.description || '', type: f.type === 'boolean' ? 'bool' : opts.length ? 'choice' : f.type === 'number' || f.type === 'integer' ? 'number' : 'text', options: opts.map((v, i) => ({ value: v, label: labels[i] || v })), required: req.has(name), value: f.default ?? '' };
  });
}

function askFrom(method, p) {
  switch (method) {
    case 'item/commandExecution/requestApproval': {
      const net = p.networkApprovalContext && p.networkApprovalContext.host;
      const prog = !net && cmdProgram(p.command);
      const sess = prog ? { ...SESSION, label: `Luôn cho phép lệnh ${prog} trong đoạn chat này`, done: `✓ Luôn cho phép lệnh ${prog} trong đoạn chat này` } : SESSION;
      return { icon: '⌘', title: net ? `Cho phép truy cập mạng tới ${net}?` : 'Cho phép chạy lệnh này?', text: p.reason || 'Lệnh cần quyền ngoài phạm vi đang cho phép.', detail: p.command || '', options: [ALLOW, sess, ALL, DECLINE] };
    }
    case 'item/fileChange/requestApproval':
      return { icon: '📝', title: 'Cho phép sửa file?', text: p.reason || 'Codex muốn tạo/sửa file ngoài thư mục dự án.', detail: p.grantRoot || '', options: [ALLOW, SESSION, ALL, DECLINE] };
    case 'item/permissions/requestApproval': {
      const pm = p.permissions || {};
      const parts = [];
      if (pm.network && pm.network.enabled) parts.push('Truy cập mạng');
      const fsx = pm.fileSystem || {};
      for (const w of fsx.write || []) parts.push('Ghi: ' + w);
      for (const r of fsx.read || []) parts.push('Đọc: ' + r);
      return { icon: '🔐', title: 'Cho phép thêm quyền?', text: p.reason || 'Codex cần thêm quyền để làm tiếp.', detail: parts.join('\n'), options: [ALLOW, SESSION, ALL, DECLINE] };
    }
    case 'mcpServer/elicitation/request': {
      const meta = p._meta || {};
      if (meta.codex_approval_kind === 'mcp_tool_call') {
        const tool = (String(p.message || '').match(/tool "([^"]+)"/) || [])[1] || '';
        const disp = meta.tool_params_display || [];
        const params = disp.map((x) => `${x.display_name || x.name}: ${typeof x.value === 'string' ? x.value : JSON.stringify(x.value)}`).join('\n');
        const persist = meta.persist || [];
        const opts = [ALLOW, ...(persist.includes('session') ? [SESSION] : []), ...(persist.includes('always') ? [ALWAYS] : []), DECLINE];
        if (p.serverName === VPC) {
          const tool = (String(p.message || '').match(/tool "([^"]+)"/) || [])[1] || '';
          const args = Object.fromEntries(disp.map((x) => [x.name, x.value]));
          return { icon: '🖱️', title: 'AI muốn điều khiển chuột & bàn phím trên máy bạn', text: `Bước đầu tiên: ${vpcLabel(tool, args)}. Bạn bấm "Dừng" bất cứ lúc nào để AI dừng lại.`, detail: '', options: [{ ...SESSION, label: 'Cho phép trong đoạn chat này', style: 'primary' }, { ...ALLOW, label: 'Chỉ bước này', style: '' }, DECLINE] };
        }
        if (isCU(p.serverName)) {
          // Computer Use xin quyền điều khiển 1 app cụ thể (Chrome, Excel, Zalo…)
          const appName = (disp.find((x) => /^app/i.test(x.name || x.display_name || '')) || {}).value;
          return { icon: '🖥️', title: appName ? `Computer Use muốn điều khiển ${appName}` : 'Computer Use muốn điều khiển máy tính', text: appName ? 'AI sẽ nhìn màn hình, bấm và gõ trong app này.' : (p.message || meta.tool_description || ''), detail: appName ? '' : params, options: opts };
        }
        return { icon: '🧩', title: tool ? `${serverName(p.serverName)} muốn dùng "${tool}"` : `${serverName(p.serverName)} xin phép`, text: meta.tool_description || (tool ? '' : p.message || ''), detail: params, options: opts };
      }
      if (p.mode === 'url') return { icon: '🔗', title: `${serverName(p.serverName)} cần bạn mở trang`, text: p.message, url: p.url, options: [{ id: 'accept', label: 'Mở trang & tiếp tục', done: '✓ Đã mở trang', style: 'primary', open: p.url }, DECLINE] };
      const fields = schemaFields(p.requestedSchema);
      return { icon: '❓', title: `${serverName(p.serverName)} hỏi`, text: p.message || '', fields, options: [{ ...ALLOW, label: fields.length ? 'Gửi' : 'Đồng ý', done: '✓ Đã trả lời' }, DECLINE] };
    }
    case 'item/tool/requestUserInput':
      return {
        icon: '❓', title: 'Codex cần bạn trả lời', text: '',
        fields: (p.questions || []).map((q) => ({ name: q.id, label: q.header || q.question, hint: q.header ? q.question : '', type: q.options && q.options.length ? 'choice' : 'text', secret: !!q.isSecret, other: !!q.isOther, options: (q.options || []).map((o) => ({ value: o.label, label: o.label, hint: o.description })), required: true, value: '' })),
        options: [{ id: 'accept', label: 'Gửi', done: '✓ Đã trả lời', style: 'primary' }, { id: 'decline', label: 'Bỏ qua', done: 'Đã bỏ qua', style: 'ghost' }],
      };
    default:
      return null;
  }
}

// khóa nhớ "luôn cho phép trong đoạn chat này" (đúng công cụ / đúng lệnh)
function askKey(method, p) {
  if (method === 'mcpServer/elicitation/request') {
    const meta = p._meta || {};
    if (meta.codex_approval_kind !== 'mcp_tool_call') return null;
    if (p.serverName === VPC) return `mcp:${VPC}:*`; // cho phép 1 lần cho mọi thao tác chuột/bàn phím trong đoạn chat
    return `mcp:${p.serverName}:${(String(p.message || '').match(/tool "([^"]+)"/) || [])[1] || ''}`;
  }
  if (method === 'item/commandExecution/requestApproval') {
    if (p.networkApprovalContext) return `net:${p.networkApprovalContext.host}`;
    const prog = cmdProgram(p.command); // cho phép theo chương trình (node, python, git…), không theo nguyên câu lệnh
    return prog ? `prog:${prog}` : p.command ? `cmd:${String(p.command).slice(0, 400)}` : null;
  }
  if (method === 'item/fileChange/requestApproval') return `file:${p.grantRoot || ''}`;
  if (method === 'item/permissions/requestApproval') return `perm:${JSON.stringify(p.permissions || {}).slice(0, 400)}`;
  return null;
}

function declineFor(method) {
  if (/commandExecution|fileChange/.test(method)) return { decision: 'decline' };
  if (method === 'mcpServer/elicitation/request') return { action: 'decline' };
  if (method === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' };
  if (method === 'item/tool/requestUserInput') return { answers: {} };
  if (method === 'execCommandApproval' || method === 'applyPatchApproval') return { decision: 'denied' };
  return null;
}

function responseFor(method, p, choice, block) {
  const ok = choice !== 'decline';
  if (!ok) return declineFor(method);
  const values = block.values || {};
  switch (method) {
    case 'item/commandExecution/requestApproval':
    case 'item/fileChange/requestApproval':
      return { decision: choice === 'session' || choice === 'all' ? 'acceptForSession' : 'accept' };
    case 'item/permissions/requestApproval':
      return { permissions: p.permissions || {}, scope: choice === 'session' || choice === 'all' ? 'session' : 'turn' };
    case 'mcpServer/elicitation/request': {
      const r = { action: 'accept', content: {} };
      if (choice === 'session' || choice === 'always') r._meta = { persist: choice };
      for (const f of block.fields || []) {
        const v = values[f.name];
        if (v === undefined || v === '') continue;
        r.content[f.name] = f.type === 'bool' ? v === true || v === 'true' : f.type === 'number' ? Number(v) : v;
      }
      return r;
    }
    case 'item/tool/requestUserInput': {
      const answers = {};
      for (const f of block.fields || []) if (values[f.name] !== undefined && values[f.name] !== '') answers[f.name] = { answers: [String(values[f.name])] };
      return { answers };
    }
    default:
      return declineFor(method);
  }
}

class ChatEngine {
  constructor({ userData, getConfig, emit, defaultDir, hiddenDirs = () => [], codex, extraConfig = () => ({}), getSecret = () => '', openUrl = null, media = null }) {
    this.media = media; // kho ảnh Gateway (media-cache.js): xem trước có xác thực, tải bản gốc / bản nhẹ khi bấm
    this.openUrl = openUrl; // mở link ở trình duyệt cạnh khung chat (app tự mở ngay, không chờ model)
    this.extraConfig = extraConfig; // cấu hình Codex thêm cho mỗi phiên (MCP điều khiển máy tính)
    this.getSecret = getSecret;     // API key người dùng nhập (Claude / OpenAI / Gemini API)
    this.store = new ChatStore(userData);
    this.getConfig = getConfig;
    this.emit = emit;
    this.defaultDir = defaultDir;
    this.hiddenDirs = hiddenDirs; // thư mục mà Codex chạy cho việc khác (khu làm việc của văn phòng) – không hiện
    this.codex = codex;           // CodexAppServer: chạy lượt chat + đọc lịch sử ChatGPT Work
    // dòng lỗi / cảnh báo trên stderr của Codex (MCP không khởi động được, lỗi stream…) → _codex.log cạnh _turns.log
    if (codex && typeof codex.on === 'function') codex.on('stderr', (line) => this.store.codexLog(line));
    this.running = new Map();     // threadId -> lượt đang chạy
    this.asks = new Map();        // yêu cầu xin quyền đang chờ người dùng
    this.askSeq = 0;
    codex.on('request', (r) => this._onServerRequest(r));
  }

  // ---------- liên thông với ChatGPT Work / Codex Desktop ----------
  // đoạn chat của Codex chưa có trong app (đã có thì hiện như đoạn chat bình thường)
  // thư mục làm việc của Codex → dự án hiển thị trong app: dự án của ChatGPT Work / dự án đã lưu trong app; còn lại là đoạn chat thường
  projectFor(cwd) {
    if (!cwd || samePath(cwd, this.defaultDir())) return '';
    const ui = codexUiState();
    const cx = ui.projects.find((p) => p.roots.some((r) => underPath(r, cwd)));
    if (cx) return cx.dir;
    const pr = (this.getConfig().chatProjects || []).find((p) => underPath(p.dir, cwd));
    if (pr) return pr.dir;
    return ui.ok || codexScratch(cwd) ? '' : cwd; // có danh sách dự án của Codex → đi theo Codex; không có thì giữ thư mục thật
  }

  codexProjects() { return codexUiState().projects.map((p) => ({ name: p.name, dir: p.dir })); }

  async listExternal() {
    const linked = new Set(this.store.list().map((t) => t.codexThread).filter(Boolean));
    const hidden = this.store.hidden();
    const skip = this.hiddenDirs();
    const pinned = codexUiState().pinned;
    const threads = await this.codex.listThreads();
    return threads
      .filter((th) => !linked.has(th.id) && !hidden.has(th.id) && !th.parentThreadId && !skip.some((d) => underPath(d, th.cwd)))
      .map((th) => ({ id: 'cx' + th.id.replace(/-/g, ''), codexId: th.id, title: threadTitle(th), project: this.projectFor(th.cwd), updatedAt: th.updatedAt * 1000, external: true, model: th.model || '', ...(pinned.has(String(th.id).toLowerCase()) ? { pinned: true } : {}) }));
  }

  // mở 1 đoạn chat của Codex trong app: nạp toàn bộ hội thoại, liên kết để chat tiếp bằng `codex exec resume`
  async importExternal(codexId) {
    const existing = this.store.list().find((t) => t.codexThread === codexId);
    if (existing) return this.sync(existing.id);
    const th = await this.codex.readThread(codexId);
    const t = this.create({ project: this.projectFor(th.cwd), model: th.model || '', title: threadTitle(th) });
    Object.assign(t, { codexThread: th.id, origin: 'codex', cwd: th.cwd || '', ...(codexUiState().pinned.has(String(th.id).toLowerCase()) ? { pinned: true } : {}), messages: messagesFromThread(th, (u) => this._saveDataImage(t.id, u)), codexUpdatedAt: th.updatedAt });
    return this.store.save(t);
  }

  // đoạn chat đã liên kết: bên ChatGPT Work có lượt mới thì NỐI phần mới vào cuối.
  // Không bao giờ thay cả lịch sử bằng bản của Codex: lượt "trả lời nhanh" (⚡) và lượt bằng tài khoản riêng
  // (Claude, Gemini, Ollama…) chỉ nằm trong app, Codex không có → thay toàn bộ là mất chúng (lỗi "mất đoạn chat vừa chat / chat cũ").
  async sync(id) {
    const t = this.store.get(id);
    if (!t || !t.codexThread || this.running.has(id)) return t;
    const local = t.messages || [];
    const userTurns = local.filter((m) => m.role === 'user').length;
    // đang có nội dung thì lỗi đọc Codex bỏ qua (giữ bản đang có); đang rỗng thì báo lỗi để người dùng biết
    const meta = await this.codex.readThread(t.codexThread, false).catch((e) => { if (userTurns > 0) return null; throw e; });
    // Codex chưa đổi gì kể từ lần đọc trước – trừ khi lần trước đọc ra rỗng (bản Codex khác / lỗi đọc) thì đọc lại
    if (!meta || (meta.updatedAt === t.codexUpdatedAt && userTurns > 0)) return t;
    const th = await this.codex.readThread(t.codexThread);
    t.codexUpdatedAt = th.updatedAt;
    const remote = messagesFromThread(th, (u) => this._saveDataImage(t.id, u));
    if (!userTurns) {
      t.messages = remote; // đoạn chat còn rỗng (mới mở từ ChatGPT Work / lỡ lưu rỗng) → nạp đủ
    } else {
      const tail = remoteTail(local, remote);
      if (tail.length) { this.store.backup(t); t.messages = local.concat(tail); }
    }
    if (th.name && t.origin === 'codex') t.title = th.name.slice(0, 80);
    return this.store.save(t);
  }

  // mở đoạn chat: câu trả lời còn "đang chạy" nhưng không có lượt nào chạy thật (app tắt / treo giữa chừng) → đánh dấu dừng,
  // giữ nguyên phần đã trả lời
  open(id) {
    const t = this.store.get(id);
    if (!t || this.running.has(id)) return t;
    const stale = (t.messages || []).filter((m) => m.role === 'assistant' && m.status === 'running');
    if (!stale.length) return t;
    for (const m of stale) { m.status = 'stopped'; m.error = m.error || 'App đã tắt giữa chừng – phần trả lời phía trên đã được giữ lại.'; }
    return this.store.save(t, { why: 'stale-running' });
  }

  // app sắp tắt (Cmd+Q, cập nhật, tắt máy): ghi ngay mọi lượt đang chạy xuống đĩa
  flushRunning() {
    for (const run of this.running.values()) {
      if (!run || !run.t || !run.msg) continue;
      if (run.msg.status === 'running') { run.msg.status = 'stopped'; run.msg.error = 'App đã tắt giữa chừng – phần trả lời phía trên đã được giữ lại.'; }
      this._safeSave(run.t);
    }
  }

  // ✏️ sửa một tin đã gửi rồi gửi lại: bỏ tin đó cùng mọi trao đổi phía sau, cắt lịch sử phiên Codex về đúng chỗ, rồi gửi bản mới
  async edit(id, index, payload = {}) {
    const t = this.store.get(id); if (!t) throw new Error('Không tìm thấy đoạn chat');
    if (this.running.has(id)) throw new Error('Đoạn chat này đang trả lời, chờ chút hoặc bấm Dừng');
    const m = t.messages[index];
    if (!m || m.role !== 'user') throw new Error('Không tìm thấy tin nhắn cần sửa');
    const text = String(payload.text == null ? m.text : payload.text).trim();
    const attachments = Array.isArray(payload.attachments) ? payload.attachments : (m.attachments || []);
    if (!text && !attachments.length) throw new Error('Tin nhắn đang trống');
    this.store.backup(t); // giữ bản cũ phòng khi cần xem lại
    const kept = t.messages.slice(0, index);
    const cut = viaCodex(t.messages.slice(index)); // các lượt sắp bỏ đã đi qua Codex
    if (t.codexThread && cut.length) {
      const ok = await this._codexRevert(t, viaCodex(kept).length, cut[0].text).catch((e) => {
        if (/active writer/i.test(e.message)) throw new Error('Đoạn chat này đang mở và chạy trong ChatGPT Work. Chờ bên đó xong (hoặc đóng đoạn chat bên đó) rồi sửa lại.');
        return false;
      });
      if (!ok) {
        // bản Codex không cắt được lịch sử → bỏ phiên cũ (ẩn khỏi danh sách liên thông), lượt tới mở phiên mới kèm lịch sử đã giữ
        this.store.hide(t.codexThread);
        t.codexThread = null; t.codexUpdatedAt = null; t.carryHistory = true;
      }
    }
    t.messages = kept;
    if (t.memo && t.memo.upTo > kept.length) t.memo = null; // ghi nhớ gồm cả phần vừa bỏ → bỏ ghi nhớ, tóm lại sau
    this.store.save(t, { why: 'edit' });
    this.emit({ type: 'chat', threadId: id, ev: 'truncate', length: kept.length });
    return this.send(id, { ...payload, text, attachments, mentions: Array.isArray(payload.mentions) ? payload.mentions : (m.mentions || []) });
  }

  // cắt phiên Codex về trước lượt thứ k (đếm các lượt đi qua Codex); true = đã cắt hoặc không cần cắt
  async _codexRevert(t, k, oldText) {
    const th = await this.codex.readThread(t.codexThread);
    const turns = (th && th.turns) || [];
    if (k >= turns.length) return true;
    const userOf = (turn) => ((messagesFromThread({ turns: [turn] }, () => null).find((x) => x.role === 'user') || {}).text || '');
    const key = normText(oldText || '').slice(0, 80);
    let j = k;
    if (key && !normText(userOf(turns[k])).includes(key)) {
      j = -1;
      for (let i = turns.length - 1; i >= 0; i--) if (normText(userOf(turns[i])).includes(key)) { j = i; break; }
      if (j < 0) return false;
    }
    if (!turns[j].id) return false;
    // Codex chỉ cắt được phiên đang nạp → nạp (không kèm lượt), cắt, rồi nhả ra cho ChatGPT Work dùng tiếp
    await this.codex.request('thread/resume', { threadId: t.codexThread, excludeTurns: true }, 60000);
    try {
      await this.codex.request('thread/revert', { threadId: t.codexThread, beforeTurnId: turns[j].id }, 60000);
    } finally {
      this.codex.loaded.delete(t.codexThread);
      this.codex.request('thread/unsubscribe', { threadId: t.codexThread }).catch(() => { /* đã đóng */ });
    }
    const meta = await this.codex.readThread(t.codexThread, false).catch(() => null);
    t.codexUpdatedAt = meta ? meta.updatedAt : null;
    return true;
  }

  // xóa đoạn chat; everywhere = xóa luôn phiên Codex (mất cả trong ChatGPT Work, không khôi phục được)
  async remove(id, { everywhere = false } = {}) {
    const t = this.store.get(id);
    this.stop(id);
    if (t && t.codexThread) {
      this.store.hide(t.codexThread); // không để nó hiện lại thành đoạn chat của ChatGPT Work
      if (everywhere) await this._codexDelete(t.codexThread);
    }
    this.store.remove(id);
    return true;
  }

  async _codexDelete(codexId) {
    try { await this.codex.request('thread/delete', { threadId: codexId }, 60000); } catch (e) {
      if (!/not found|no rollout|no such|does not exist|unknown thread/i.test(e.message)) throw new Error('Không xóa được trong ChatGPT Work: ' + e.message);
    }
  }

  // lưu trữ / bỏ lưu trữ: ẩn khỏi danh sách, đồng bộ sang ChatGPT Work (Codex) nếu đoạn chat liên thông
  async archive(id, on = true) {
    const t = this.store.get(id); if (!t) throw new Error('Không tìm thấy đoạn chat');
    if (on && this.running.has(id)) throw new Error('Đoạn chat đang trả lời – chờ xong rồi lưu trữ');
    t.archived = !!on;
    if (t.codexThread) await this.codex.request(on ? 'thread/archive' : 'thread/unarchive', { threadId: t.codexThread }, 60000).catch(() => { /* phiên Codex đã mất – vẫn lưu trữ trong app */ });
    return this.store.save(t);
  }

  // đoạn chat của ChatGPT Work chưa mở trong app
  async archiveExternal(codexId, on = true) {
    await this.codex.request(on ? 'thread/archive' : 'thread/unarchive', { threadId: codexId }, 60000);
    return true;
  }

  async deleteExternal(codexId) {
    await this._codexDelete(codexId);
    this.store.hide(codexId);
    return true;
  }

  // danh sách đã lưu trữ: của app + của ChatGPT Work
  async listArchived() {
    const mine = this.store.list().filter((t) => t.archived);
    const linked = new Set(this.store.list().map((t) => t.codexThread).filter(Boolean));
    const hidden = this.store.hidden();
    const skip = this.hiddenDirs();
    let ext = []; let error = '';
    try {
      ext = (await this.codex.listThreads(300, true))
        .filter((th) => !linked.has(th.id) && !hidden.has(th.id) && !th.parentThreadId && !skip.some((d) => underPath(d, th.cwd)))
        .map((th) => ({ id: 'cx' + th.id.replace(/-/g, ''), codexId: th.id, title: threadTitle(th), project: samePath(th.cwd, this.defaultDir()) ? '' : th.cwd, updatedAt: th.updatedAt * 1000, external: true, archived: true }));
    } catch (e) { error = e.message; }
    return { threads: [...mine, ...ext].sort((a, b) => b.updatedAt - a.updatedAt), error };
  }

  _saveDataImage(threadId, url) {
    const m = String(url).match(/^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/);
    if (!m || m[2].length > 20 * 1024 * 1024) return null;
    return this.saveUpload(threadId, 'anh.' + m[1].replace('jpeg', 'jpg'), Buffer.from(m[2], 'base64'));
  }

  create({ project, model, agentId, title, effort, sandbox, mode }) {
    const t = {
      id: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: title || 'Đoạn chat mới', project: project || '', model: model || '', effort: effort || '', sandbox: sandbox || 'workspace-write',
      agentId: agentId || null, codexThread: null, createdAt: Date.now(), messages: [], mode: mode === 'tools' ? 'tools' : 'auto',
    };
    return this.store.save(t);
  }

  // đoạn chat từ SIMI cho Chrome (cùng máy, qua chrome-link.js): mỗi lần extension trả lời xong gửi cả đoạn → cập nhật bản ở đây.
  // Người dùng đã chat tiếp đoạn đó trong app thì không ghi đè nữa: phần extension gửi sau vào 1 đoạn chat mới.
  importChrome(c) {
    const toMsg = (m) => (m.role === 'user'
      ? { role: 'user', text: m.text, attachments: [], ts: m.ts, chrome: true }
      : { role: 'assistant', model: c.model, agentId: null, blocks: m.text ? [{ kind: 'text', text: m.text }] : [], files: [], ts: m.ts, status: m.err && !m.text ? 'error' : 'done', chrome: true, ...(m.err ? { error: m.err } : {}) });
    const mine = this.store.list().filter((x) => x.origin === 'chrome' && x.chromeId === c.id).map((x) => this.store.get(x.id)).filter(Boolean);
    // dự án người dùng chọn trên extension: chỉ nhận dự án app đang biết (không cho extension chỉ thư mục tuỳ ý)
    let project = null;
    if (typeof c.project === 'string') {
      if (!c.project) project = '';
      else { const p = this.knownProjects().find((x) => samePath(x.dir, c.project)); if (p) project = p.dir; }
    }
    // tin nào là tin nào: theo giờ tạo (ts) – extension chỉ giữ 40 tin gần nhất nên không đếm theo vị trí
    const lastTs = mine.reduce((n, t) => Math.max(n, t.chromeLastTs || 0), 0);
    let t = mine.filter((x) => !x.archived && (x.messages || []).length <= (x.chromeN || 0)).sort((x, y) => (y.chromeFrom || 0) - (x.chromeFrom || 0))[0];
    let incoming;
    if (t) incoming = c.msgs.filter((m) => m.ts >= (t.chromeFrom || 0));
    else {
      // chưa có, hoặc người dùng đã chat tiếp đoạn cũ trong app → phần extension nói thêm vào 1 đoạn chat mới
      incoming = mine.length ? c.msgs.filter((m) => m.ts > lastTs) : c.msgs;
      if (!incoming.length) return mine[0] || null;
      t = this.create({ title: c.title || titleFrom((incoming.find((m) => m.role === 'user') || {}).text || '') || 'Chat trên Chrome', model: c.model });
      Object.assign(t, { origin: 'chrome', chromeId: c.id, chromeFrom: incoming[0].ts });
      if (mine.length) t.title = t.title.replace(/( \(tiếp\))?$/, ' (tiếp)');
    }
    if (!incoming.length) return t;
    const first = incoming[0].ts;
    const created = !(t.messages || []).length;
    t.messages = [...(t.messages || []).filter((m) => (m.ts || 0) < first), ...incoming.map(toMsg)];
    t.chromeN = t.messages.length;
    t.chromeLastTs = Math.max(t.chromeLastTs || 0, incoming[incoming.length - 1].ts);
    if (c.title && created) t.title = c.title + (mine.length ? ' (tiếp)' : '');
    if (c.url) t.chromeUrl = c.url;
    if (project !== null) t.project = project;
    t.codexThread = null; t.carryHistory = true; // chat tiếp trong app: Codex mở phiên mới, kèm lịch sử ở trên
    this.store.save(t, { why: 'chrome' });
    this.emit({ type: 'chrome-chat', threadId: t.id, title: t.title, created });
    return t;
  }

  update(id, patch) {
    const t = this.store.get(id); if (!t) throw new Error('Không tìm thấy đoạn chat');
    for (const k of ['title', 'model', 'effort', 'sandbox', 'pinned', 'project', 'agentId', 'mode']) if (k in patch) t[k] = patch[k];
    if ('project' in patch) t.codexThread = null; // đổi thư mục → bắt đầu phiên Codex mới
    return this.store.save(t);
  }

  dirOf(t) {
    // đoạn chat mở từ ChatGPT Work chạy tiếp đúng thư mục cũ của nó (kể cả thư mục nháp Codex tự tạo)
    const d = t.cwd && fs.existsSync(t.cwd) ? t.cwd : t.project && fs.existsSync(t.project) ? t.project : this.defaultDir();
    fs.mkdirSync(d, { recursive: true });
    return d;
  }

  // lưu ảnh dán từ clipboard / kéo thả không có đường dẫn
  saveUpload(threadId, name, bytes) {
    const dir = path.join(this.store.files, String(threadId || 'chung').replace(/[^a-z0-9]/gi, ''));
    fs.mkdirSync(dir, { recursive: true });
    const safe = (String(name || 'anh.png').replace(/[^\w.\-]+/g, '_').slice(-60)) || 'anh.png';
    const p = path.join(dir, Date.now().toString(36) + '-' + safe);
    fs.writeFileSync(p, Buffer.from(bytes));
    return p;
  }

  // chỉ cho xem/mở file trong thư mục chat, dự án đã thêm, hoặc file đã xuất hiện trong một đoạn chat
  canAccess(p) {
    const r = path.resolve(String(p || ''));
    const within = (base) => { const rel = path.relative(base, r); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
    if (within(this.store.files) || within(this.defaultDir())) return true;
    if ((this.getConfig().chatProjects || []).some((pr) => pr.dir && within(pr.dir))) return true;
    return this._knownFiles().has(r);
  }

  _knownFiles() {
    if (this._known && Date.now() - this._known.t < 5000) return this._known.set;
    const set = new Set();
    for (const f of fs.readdirSync(this.store.dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        for (const m of JSON.parse(fs.readFileSync(path.join(this.store.dir, f), 'utf8')).messages || []) {
          for (const a of [...(m.attachments || []), ...(m.files || [])]) set.add(path.resolve(a.path));
        }
      } catch { /* bỏ file hỏng */ }
    }
    this._known = { t: Date.now(), set };
    return set;
  }

  // Dừng: xin Codex ngắt lượt; Codex đang kẹt (chờ công cụ điều khiển máy, chờ mạng thử lại, chờ người dùng cho phép…)
  // thì không bao giờ báo "đã ngắt" → trước đây nút Dừng không ăn, phải tắt app. Giờ: trả lời từ chối mọi câu hỏi quyền
  // đang treo, chờ tối đa STOP_GRACE_MS rồi tự kết thúc lượt; bấm Dừng lần 2 là dừng ngay.
  stop(id) {
    const r = this.running.get(id); if (!r) return false;
    const again = r.stopped;
    r.stopped = true;
    this._expireAsks(r);
    if (again || !r.turnId) { r.abort(STOPPED); return true; }
    this.codex.request('turn/interrupt', { threadId: r.codexId, turnId: r.turnId }, STOP_GRACE_MS).catch(() => r.abort(STOPPED));
    clearTimeout(r.stopTimer);
    r.stopTimer = setTimeout(() => r.abort(STOPPED), STOP_GRACE_MS);
    return true;
  }

  // ---------- hỏi quyền: Codex xin phép → hộp "Cho phép / Từ chối" trong đoạn chat ----------
  _onServerRequest({ id, method, params }) {
    const run = [...this.running.values()].find((r) => r.codexId && r.codexId === params.threadId);
    const ask = run && askFrom(method, params);
    if (!ask) {
      // lượt không thuộc app (hoặc loại yêu cầu chưa hỗ trợ) → từ chối an toàn để Codex không bị treo
      const d = declineFor(method);
      return d ? this.codex.respond(id, d) : this.codex.respondError(id, 'Văn Phòng AI chưa hỗ trợ yêu cầu ' + method);
    }
    // đoạn chat ở chế độ "Tự cho phép mọi lệnh" → đồng ý luôn, không hỏi
    if (AUTO_OK.has(method) && this._autoAll(run)) return this.codex.respond(id, responseFor(method, params, 'all', { fields: [] }));
    // "Tự cho phép mọi lệnh" cũng tự cho phép công cụ MCP (trừ điều khiển chuột / bàn phím thật: vẫn hỏi 1 lần mỗi đoạn chat)
    const meta = (params && params._meta) || {};
    if (method === 'mcpServer/elicitation/request' && meta.codex_approval_kind === 'mcp_tool_call' && params.serverName !== VPC && !isCU(params.serverName) && this._autoAll(run)) {
      return this.codex.respond(id, responseFor(method, params, 'session', { fields: [] }));
    }
    // đã chọn "Luôn cho phép trong đoạn chat này" cho đúng việc này → tự đồng ý
    const key = askKey(method, params);
    if (key && (run.t.allow || []).includes(key)) return this.codex.respond(id, responseFor(method, params, 'session', { fields: [] }));
    const rid = 'a' + (++this.askSeq);
    const block = { kind: 'ask', id: rid, ...ask, answer: null };
    this.asks.set(rid, { srvId: id, method, params, run, block });
    run.msg.blocks.push(block);
    run.emitBlocks(true);
    this.emit({ type: 'chat-ask', threadId: run.threadId, title: run.title, ask: block });
  }

  // chế độ quyền mới nhất của đoạn chat (người dùng có thể đổi ở ô quyền trong lúc AI đang chạy)
  _autoAll(run) {
    const f = this.store.get(run.threadId);
    const sb = f ? f.sandbox : run.t.sandbox;
    if (f && run.t.sandbox !== sb) run.t.sandbox = sb;
    return sb === FULL;
  }

  _computer(run, active) {
    if (!!run.computer === active) return;
    run.computer = active;
    this.emit({ type: 'chat-computer', threadId: run.threadId, active });
  }

  answer(threadId, rid, choice, values) {
    const a = this.asks.get(rid);
    if (!a || a.run.threadId !== threadId) throw new Error('Yêu cầu này đã hết hạn');
    this.asks.delete(rid);
    const opt = a.block.options.find((o) => o.id === choice) || a.block.options.find((o) => o.id === 'decline');
    if (values && typeof values === 'object') a.block.values = Object.fromEntries(Object.entries(values).slice(0, 12).map(([k, v]) => [String(k), typeof v === 'boolean' ? v : String(v).slice(0, 4000)]));
    a.block.answer = opt.done;
    const key = opt.id === 'session' && askKey(a.method, a.params);
    if (key) { const t = a.run.t; t.allow = [...new Set([...(t.allow || []), key])].slice(-60); this.store.save(t); }
    this.codex.respond(a.srvId, responseFor(a.method, a.params, opt.id, a.block));
    if (opt.id === 'all') {
      // "Luôn cho phép, không hỏi nữa": đoạn chat chuyển sang Tự cho phép mọi lệnh; các câu đang chờ cũng đồng ý luôn
      const t = a.run.t; t.sandbox = FULL; this.store.save(t);
      this.emit({ type: 'chat-sandbox', threadId, sandbox: FULL });
      for (const [rid2, b] of [...this.asks]) {
        if (b.run !== a.run || !AUTO_OK.has(b.method)) continue;
        this.asks.delete(rid2); b.block.answer = ALL.done;
        this.codex.respond(b.srvId, responseFor(b.method, b.params, 'all', b.block));
      }
    }
    if (opt.id !== 'decline' && a.params.serverName === VPC) setTimeout(() => { if (this.running.get(threadId) === a.run) this._computer(a.run, true); }, 200);
    a.run.emitBlocks(true);
    return true;
  }

  // Codex tự hủy yêu cầu (lượt bị dừng…) → đánh dấu để nút bấm không còn tác dụng
  _onResolved(params) {
    for (const [rid, a] of this.asks) {
      if (a.srvId === params.requestId && a.params.threadId === params.threadId) {
        this.asks.delete(rid);
        if (!a.block.answer) { a.block.answer = 'Đã hủy'; a.run.emitBlocks(true); }
      }
    }
  }

  // lượt kết thúc / bị dừng: câu hỏi quyền còn treo → trả lời "từ chối" cho Codex (không trả lời là Codex chờ mãi, lượt kẹt)
  _expireAsks(run) {
    for (const [rid, a] of this.asks) {
      if (a.run !== run) continue;
      this.asks.delete(rid);
      if (a.block.answer) continue;
      a.block.answer = 'Đã hủy';
      try { const d = declineFor(a.method); if (d) this.codex.respond(a.srvId, d); else this.codex.respondError(a.srvId, 'Đã dừng'); } catch { /* Codex đã tắt */ }
    }
  }

  // agentId + persona: nhân sự phụ trách đoạn chat (vai trò được nhắc lại mỗi khi đổi người)
  async send(id, { text, attachments = [], model, effort, persona, agentId, mentions = [] }) {
    if (this._computerUseSetup) throw new Error('Đang thiết lập Computer Use. Chờ hoàn tất rồi gửi tin nhắn.');
    const t = this.store.get(id); if (!t) throw new Error('Không tìm thấy đoạn chat');
    if (this.running.has(id)) throw new Error('Đoạn chat này đang trả lời, chờ chút hoặc bấm Dừng');
    text = String(text || '').trim();
    if (!text && !attachments.length) throw new Error('Tin nhắn đang trống');
    if (model !== undefined) t.model = model;
    if (effort !== undefined) t.effort = effort;
    if (agentId !== undefined) t.agentId = agentId || null;
    const dir = this.dirOf(t);
    const atts = attachments.filter((a) => a && a.path && fs.existsSync(a.path)).map((a) => ({ path: a.path, name: a.name || path.basename(a.path), image: IMG_EXT.test(a.path) }));

    // @Máy tính, @Trình duyệt SIMI, @plugin – giống gõ @ trong ChatGPT Work
    const ments = (Array.isArray(mentions) ? mentions : []).filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string' && /^(tool|plugin)$/.test(m.kind))
      .slice(0, 8).map((m) => ({ kind: m.kind, id: m.id.slice(0, 120), name: m.name.slice(0, 60) }));
    const user = { role: 'user', text, attachments: atts, ts: Date.now(), ...(ments.length ? { mentions: ments } : {}) };
    const msg = { role: 'assistant', model: t.model, agentId: t.agentId || null, blocks: [], files: [], ts: Date.now(), status: 'running' };
    t.messages.push(user, msg);
    if (t.title === 'Đoạn chat mới' && text) t.title = titleFrom(text);
    this.store.save(t);

    const needPersona = !!persona && t.personaFor !== (t.agentId || null);
    const hints = ments.map((m) => (m.kind === 'tool' ? TOOL_HINT[m.id] : PLUGIN_HINT(m))).filter(Boolean);
    // "vào trình duyệt mở <link>": app mở link ngay ở trình duyệt cạnh khung chat – người dùng thấy trang liền, model đọc / thao tác tiếp tại đó
    const link = (String(text || '').match(/https?:\/\/[^\s<>"')\]]+/) || [])[0];
    if (link && this.openUrl && OPEN_ASK.test(text)) {
      let opened = false;
      try { opened = !!this.openUrl(link); } catch { opened = false; }
      if (opened) hints.push('App đã mở sẵn link trên ở trình duyệt cạnh khung chat (vp_browser). Đọc / thao tác tiếp ngay tại đó bằng vp_browser – browser_snapshot, browser_read, browser_act; link tài liệu Excel / Word / PowerPoint thì browser_doc. Không dùng web_fetch hay lệnh tải file cho link này.');
    }
    // trao đổi "trả lời nhanh" trước đó chưa có trong phiên Codex → kèm vào để AI không mất mạch
    const base = buildPrompt(t, hints.length ? `${text}\n\n(${hints.join(' ')})` : text, atts, needPersona ? persona : '');
    let prompt = t.carryHistory && !t.codexThread ? withTranscript(t, base) : withFastHistory(t, base);
    // 📁 đoạn chat mới trong dự án: kèm tóm tắt các đoạn chat trước của dự án để AI nắm bối cảnh, khỏi hỏi lại
    const pctx = !t.codexThread && t.messages.length <= 2 ? this.projectContext(t) : '';
    if (pctx) prompt = `${pctx}\n\n---\n\n${prompt}`;
    if (needPersona) t.personaFor = t.agentId || null;
    simi.refreshEnv();
    const t0 = Date.now();
    const emit = (ev) => this.emit({ type: 'chat', threadId: id, ...ev });
    emit({ ev: 'start', message: msg, user });
    // giữ chỗ ngay từ đầu: bấm Dừng thật nhanh (trước khi lượt kịp bắt đầu) vẫn ăn
    const pre = { threadId: id, t, msg, stopped: false, pending: true };
    pre.abort = () => { pre.stopped = true; };
    this.running.set(id, pre);

    // ⚡ Trả lời nhanh: việc không cần công cụ gửi thẳng tới model qua Gateway (chữ hiện dần, 1 lần gọi),
    // không qua vòng lặp nhiều bước của Codex. Model báo cần công cụ → chuyển sang Codex ngay, người dùng không phải làm gì.
    // model của tài khoản riêng (Claude, Gemini, Ollama, API key…) → chạy bằng chính công cụ / API của tài khoản đó
    const ext = parseModel(t.model);
    if (ext && ext.source !== 'codex-cli') return this._sendExternal({ t, msg, text: hints.length ? `${text}\n\n(${hints.join(' ')})` : text, atts, persona: needPersona ? persona : '', emit, t0, pre, ext });
    const route = ext ? null : routeOf(t, text, atts, ments);
    if (route) msg.route = route.reason;
    if (route && route.fast) {
      const r = await this._sendFast({ t, msg, text, atts, persona: needPersona ? persona : '', emit, t0, pre }).catch(() => ESCALATE);
      if (r !== ESCALATE) return r;
      msg.blocks = []; msg.fast = false;
      emit({ ev: 'blocks', blocks: msg.blocks });
    }
    if (pre.stopped) {
      this.running.delete(id);
      return new Promise((resolve) => this._finish(t, msg, { error: STOPPED, ms: Date.now() - t0 }, emit, resolve));
    }
    const before = snapshot(dir);

    const srv = this.codex;
    return new Promise((resolve) => {
      let done = false; let lastSave = 0; let emitTimer = null;
      const items = new Map(); // id bước của Codex → block
      const run = { threadId: id, title: t.title, t, msg, codexId: null, turnId: null, stopped: false, emit, dirKey: dirKey(dir) };
      this._watchLive();
      const emitBlocks = (now) => {
        const go = () => { emitTimer = null; emit({ ev: 'blocks', blocks: msg.blocks }); if (Date.now() - lastSave > SAVE_EVERY_MS) { lastSave = Date.now(); this._safeSave(t); } };
        if (now) { clearTimeout(emitTimer); go(); } else if (!emitTimer) emitTimer = setTimeout(go, msg.blocks.length > 40 ? 300 : 60);
      };
      run.emitBlocks = emitBlocks;
      const finish = (error) => {
        if (done) return; done = true;
        clearTimeout(emitTimer); clearTimeout(run.stopTimer);
        srv.off('notification', onNote); srv.off('exit', onExit);
        // Đoạn chat của app (không phải mở từ ChatGPT Work), lượt xong bình thường: GIỮ Codex chạy sẵn + phiên đang nạp
        // (tự tắt sau CodexAppServer IDLE_MS không dùng). Trước đây tắt Codex sau MỌI lượt → lượt sau phải khởi động lại Codex,
        // đọc plugin, bật lại mọi MCP (trình duyệt, điều khiển máy…) và nạp lại phiên: mất 6–11 giây trước khi gọi model.
        // Đoạn chat mở từ ChatGPT Work: vẫn nhả phiên sau mỗi lượt để ChatGPT Work chat tiếp được (Codex chỉ cho 1 nơi ghi 1 lúc).
        const keep = !error && t.origin !== 'codex' && !run.stopped && !!run.codexId && srv.gen === run.gen;
        if (run.codexId && !keep) srv.loaded.delete(run.codexId);
        srv.release();
        if (keep) { /* Codex tự tắt khi rảnh đủ lâu */ }
        else if (!srv.active) srv.stop();
        else if (run.codexId) srv.request('thread/unsubscribe', { threadId: run.codexId }).catch(() => { /* đã đóng */ });
        this._expireAsks(run);
        this._computer(run, false);
        this.running.delete(id);
        msg.files = collectFiles(dir, before, t0, msg.blocks);
        // chống "báo xong giả": câu trả lời nhắc tới file kết quả mà trên máy không có → báo rõ cho người dùng
        const missing = !error && !run.stopped ? missingFiles(dir, msg.blocks) : [];
        if (missing.length) {
          msg.missingFiles = missing;
          msg.blocks.push({ kind: 'note', text: `Câu trả lời nhắc tới ${missing.length > 1 ? 'các file' : 'file'} ${missing.map((p) => path.basename(p)).join(', ')} nhưng trên máy không có – có thể AI chưa tạo / lưu xong. Bảo em "kiểm tra lại file" hoặc gửi lại yêu cầu.` });
        }
        msg.effortActual = rolloutEffort(run.codexId);
        if (msg.blocks.some((b) => b.kind === 'step' && isCU(b.server) && BROWSER_HOST.test(b.output || ''))) {
          msg.blocks.push({ kind: 'note', text: 'Công cụ trình duyệt báo thiếu browser access host. Lỗi này không chứng minh plugin Windows Computer Use bị hỏng. Kiểm tra runtime OpenAI trong 🧰 Công cụ; thao tác cửa sổ Windows dùng node_repl + @oai/sky, chỉ đọc trang có thể dùng Trình duyệt SIMI.' });
        }
        if (t.sandbox === 'read-only' && wasBlocked('', msg.blocks)) {
          msg.blocks.push({ kind: 'note', text: 'Có lệnh bị chặn vì đoạn chat đang ở chế độ "🔒 Chỉ đọc". Đổi quyền ở dưới ô chat rồi gửi lại nếu cần tạo/sửa file.' });
        }
        this._finish(t, msg, { error: run.stopped ? STOPPED : error, ms: Date.now() - t0 }, emit, resolve);
      };
      run.abort = finish;

      const upsert = (it) => {
        if (it.type === 'userMessage') return;
        let block;
        if (it.type === 'agentMessage') block = { kind: 'text', id: it.id, text: it.text || (items.get(it.id) || {}).text || '' };
        else {
          const st = stepFromItem(it); if (!st) return;
          block = { ...st, id: it.id, kind: 'step' };
          if (it.type === 'mcpToolCall' && it.tool === 'image_generate') run.imageBusy = it.status === 'inProgress';
          if (it.type === 'mcpToolCall' && it.status !== 'inProgress') this._toolResult(t.id, it, block);
          if (block.media) this._addMedia(run, block.media);
          if (block.imageStats) msg.imageStats = block.imageStats;
        }
        const old = items.get(it.id);
        // đo thời gian từng bước (lúc bắt đầu → lúc xong) để biết 1 lượt chậm vì công cụ nào hay vì model nghĩ lâu
        block.at = (old && old.at) || Date.now();
        if (block.kind === 'step' && block.status !== 'in_progress') block.ms = old && old.ms !== undefined ? old.ms : (old ? Date.now() - block.at : undefined);
        if (old) msg.blocks[msg.blocks.indexOf(old)] = block; else msg.blocks.push(block);
        items.set(it.id, block);
        emitBlocks();
      };
      const onNote = (method, p) => {
        if (!run.codexId || p.threadId !== run.codexId) { if (method === 'serverRequest/resolved') this._onResolved(p); return; }
        if (msg.startMs === undefined) msg.startMs = Date.now() - t0; // app gửi → Codex báo sự kiện đầu tiên (mở phiên, MCP…)
        if (run.turnId && p.turnId && p.turnId !== run.turnId) return;
        switch (method) {
          case 'item/started': case 'item/completed':
            upsert(p.item);
            // AI bắt đầu cầm chuột (đã được cho phép) → báo để thu nhỏ cửa sổ app cho khỏi che màn hình
            if (method === 'item/started' && p.item.type === 'mcpToolCall' && p.item.server === VPC && !VPC_READONLY.has(p.item.tool)) {
              setTimeout(() => { if (!done && ![...this.asks.values()].some((a) => a.run === run)) this._computer(run, true); }, 300);
            }
            break;
          case 'item/agentMessage/delta': {
            const b = items.get(p.itemId);
            if (b) b.text += p.delta || ''; else upsert({ type: 'agentMessage', id: p.itemId, text: p.delta || '' });
            emitBlocks(); break;
          }
          case 'serverRequest/resolved': this._onResolved(p); break;
          case 'error':
            if (!p.willRetry && p.error && !NOISE.test(p.error.message || '')) msg.error = p.error.message;
            break;
          case 'thread/tokenUsage/updated': {
            // Codex báo token sau MỖI lần gọi model → đếm được số request của lượt này (hiện dưới câu trả lời + ghi _turns.log)
            const last = (p.tokenUsage && p.tokenUsage.last) || null;
            msg.usage = last;
            if (last && (!p.turnId || !run.turnId || p.turnId === run.turnId)) {
              msg.requests = (msg.requests || 0) + 1;
              msg.tokensIn = (msg.tokensIn || 0) + (last.inputTokens || 0);
              msg.tokensCached = (msg.tokensCached || 0) + (last.cachedInputTokens || 0);
              msg.tokensOut = (msg.tokensOut || 0) + (last.outputTokens || 0);
            }
            break;
          }
          case 'turn/completed': {
            const tr = p.turn || {};
            for (const it of tr.items || []) upsert(it);
            if (tr.status === 'failed' && run.restart && !run.stopped && !run.retried) {
              const raw = (tr.error && tr.error.message) || msg.error || '';
              const toolSteps = msg.blocks.some((b) => b.kind === 'step' && !NON_TOOL_STEP.has(b.sk));
              const wrote = msg.blocks.some((b) => b.kind === 'text' && String(b.text || '').trim());
              if (classifyError(raw) === 'transient' && !toolSteps && !wrote) {
                run.retried = true; msg.retried = 1; msg.error = '';
                msg.blocks.push({ kind: 'note', id: 'auto-retry', text: 'Kết nối tới máy chủ AI bị ngắt trước khi kịp làm gì – app đang tự thử lại 1 lần…' });
                emitBlocks(true);
                this.emit({ type: 'log', level: 'info', text: `Lượt bị ngắt (${String(raw).slice(0, 120)}) → tự thử lại 1 lần` });
                run.restart().catch((e) => finish(friendlyTurnError(e.message, t.model, msg.trace)));
                break;
              }
            }
            if (msg.retried && tr.status === 'completed') msg.blocks = msg.blocks.filter((b) => b.id !== 'auto-retry');
            if (tr.status === 'failed') msg.errorKind = classifyError((tr.error && tr.error.message) || msg.error || '');
            const err = tr.status === 'failed' ? friendlyTurnError((tr.error && tr.error.message) || msg.error || 'Lượt trả lời thất bại', t.model, msg.trace) : tr.status === 'interrupted' ? STOPPED : '';
            finish(err || (msg.blocks.some((b) => b.kind === 'text') ? '' : friendlyTurnError(msg.error || '', t.model, msg.trace)));
            break;
          }
          default:
        }
      };
      const onExit = (e) => finish(e && /Không tìm thấy Codex/.test(e.message) ? NO_CODEX : 'Codex dừng đột ngột: ' + (e ? e.message : ''));
      this.running.set(id, run);
      srv.hold();
      srv.on('notification', onNote);
      srv.on('exit', onExit);

      (async () => {
        const extModel = parseModel(t.model); // "codex-cli::<model>" = tài khoản ChatGPT riêng (provider openai của Codex)
        const set = simi.chatSettings({ model: extModel ? extModel.model : t.model, effort: t.effort, sandbox: t.sandbox, compactTokens: this.getConfig().chatCompactTokens });
        if (extModel) set.modelProvider = 'openai';
        let gen = await srv.start();
        run.gen = gen;
        let ask = prompt; // phiên cũ mở không được → đổi sang phiên mới kèm lịch sử
        const cu = await this.computerUse();
        try { fs.mkdirSync(SCRATCH, { recursive: true }); } catch { /* bỏ qua */ }
        const guide = CHAT_GUIDE + (playwrightOn(this.getConfig()) ? '\n' + PLAYWRIGHT_GUIDE : '') + (camofoxOn(this.getConfig()) ? '\n' + CAMOFOX_GUIDE : '') + (/claude|opus|sonnet|haiku/i.test(set.model || '') ? '\n' + CLAUDE_DESIGN : '') + '\n' + docGuide(vietFonts()) + '\n' + computerGuide({ native: !!(cu && cu.native), enabled: this.getConfig().computerControl !== false });
        // Codex báo hỏng file danh sách model (thiếu trường bản Codex trên máy đòi) → tự bổ sung rồi thử lại 1 lần
        const req = async (method, params) => {
          try { return await srv.request(method, params, 60000); } catch (e) {
            if (/model_catalog_json/.test(e.message) && simi.repairCatalog().fixed) return srv.request(method, params, 60000);
            if (/model_catalog_json/.test(e.message)) throw new Error('Danh sách model của Codex trên máy bị hỏng (' + e.message.slice(0, 160) + '). Mở 🔌 Kết nối → Cài lại / cập nhật SIMI để tải lại.');
            throw e;
          }
        };
        const threadOpts = { cwd: dir, model: set.model, modelProvider: set.modelProvider, approvalPolicy: set.approvalPolicy, sandbox: set.sandbox, config: { ...set.config, ...this.extraConfig() }, developerInstructions: guide };
        // phiên đang nạp sẵn (giữ giữa các lượt) mà lời dặn / cấu hình đã đổi (đổi model Claude ↔ GPT, bật tắt trình duyệt,
        // điều khiển máy, thư mục…) → nhả rồi nạp lại với cấu hình mới
        const optsSig = require('crypto').createHash('sha1').update(JSON.stringify([threadOpts.cwd, threadOpts.modelProvider, threadOpts.sandbox, threadOpts.config, threadOpts.developerInstructions])).digest('hex');
        srv.loadedSig = srv.loadedSig || new Map();
        if (t.codexThread && srv.loaded.has(t.codexThread) && srv.loadedSig.get(t.codexThread) !== optsSig) {
          srv.loaded.delete(t.codexThread);
          await srv.request('thread/unsubscribe', { threadId: t.codexThread }).catch(() => { /* chưa nạp */ });
        }
        const markLoaded = (threadId) => { if (srv.gen === gen) { srv.loaded.add(threadId); srv.loadedSig.set(threadId, optsSig); } };
        if (t.codexThread && !srv.loaded.has(t.codexThread)) {
          try {
            await req('thread/resume', { ...threadOpts, threadId: t.codexThread, excludeTurns: true });
            markLoaded(t.codexThread);
          } catch (e) {
            if (/active writer/i.test(e.message)) throw new Error('Đoạn chat này đang mở và chạy trong ChatGPT Work. Chờ bên đó trả lời xong (hoặc đóng đoạn chat bên đó) rồi gửi lại.');
            let gone = /not found|no rollout|no such|unknown thread|does not exist|không tìm thấy/i.test(e.message);
            let reopened = false;
            if (!gone && /không phản hồi/.test(e.message)) {
              // Codex kẹt khi mở lại phiên cũ (vừa khởi động bị treo, file lịch sử quá lớn / hỏng, máy chậm…):
              // không có lượt nào khác đang chạy → khởi động lại Codex, mở lại 1 lần; vẫn kẹt → mở phiên mới kèm lịch sử đã hiện
              let ok = false;
              if (srv.active <= 1 && !run.stopped) {
                srv.stop();
                gen = await srv.start();
                run.gen = gen;
                try {
                  await srv.request('thread/resume', { ...threadOpts, threadId: t.codexThread, excludeTurns: true }, 30000);
                  markLoaded(t.codexThread);
                  ok = true; reopened = true;
                } catch (e2) { if (/active writer/i.test(e2.message)) throw new Error('Đoạn chat này đang mở và chạy trong ChatGPT Work. Chờ bên đó trả lời xong (hoặc đóng đoạn chat bên đó) rồi gửi lại.'); }
              }
              if (!ok) { this.store.hide(t.codexThread); gone = true; ask = withTranscript(t, base); }
            }
            if (!gone && !reopened) throw e;
            if (gone) t.codexThread = null; // phiên Codex cũ đã bị xóa / không mở được → phiên mới, giữ nguyên lịch sử hiển thị
          }
        }
        if (!t.codexThread) {
          const r = await req('thread/start', threadOpts);
          t.codexThread = r.thread.id;
          delete t.carryHistory;
          markLoaded(t.codexThread);
          this.store.save(t);
        }
        run.codexId = t.codexThread;
        if (run.stopped) return finish(STOPPED);
        const input = [{ type: 'text', text: ask, text_elements: [] }, ...atts.filter((a) => a.image).map((a) => ({ type: 'localImage', path: shrinkImage(a.path) })),
          ...ments.filter((m) => m.kind === 'plugin').map((m) => ({ type: 'mention', name: m.name, path: `plugin://${m.id}` }))];
        noteChatModel(set.model);
        const te = turnEffort(t, set.effort, set.model, text, atts);
        msg.effortSent = te.effort || set.effort || null;
        const r = await req('turn/start', { threadId: t.codexThread, input, cwd: dir, model: set.model, effort: te.effort, approvalPolicy: set.approvalPolicy, sandboxPolicy: set.sandboxPolicy });
        if (!!t.lightEffort !== te.light) { t.lightEffort = te.light; this.store.save(t); }
        run.turnId = r.turn && r.turn.id;
        // mã truy vết = "<phiên Codex>.<lượt>" – Codex gửi đúng 2 mã này lên Gateway (x-codex-turn-metadata) → log 2 bên khớp nhau
        msg.trace = `${t.codexThread}.${run.turnId || ''}`;
        // lượt bị ngắt vì lỗi tạm thời (mạng / máy chủ AI quá tải) trước khi kịp dùng công cụ nào → tự gửi lại 1 lần, cùng phiên
        run.restart = async () => {
          await new Promise((ok) => setTimeout(ok, RETRY_WAIT_MS));
          if (run.stopped) return finish(STOPPED);
          run.turnId = null; // nhận sự kiện của lượt mới ngay từ đầu
          const r2 = await req('turn/start', { threadId: t.codexThread, input: [{ type: 'text', text: RETRY_TEXT, text_elements: [] }], cwd: dir, model: set.model, effort: te.effort, approvalPolicy: set.approvalPolicy, sandboxPolicy: set.sandboxPolicy });
          run.turnId = r2.turn && r2.turn.id;
          msg.trace = `${t.codexThread}.${run.turnId || ''}`;
        };
        if (run.stopped && run.turnId) srv.request('turn/interrupt', { threadId: run.codexId, turnId: run.turnId }).catch(() => finish(STOPPED));
      })().catch((e) => finish(/Không tìm thấy Codex|ENOENT/.test(e.message) ? NO_CODEX : e.message));
    });
  }

  // ---------- ⚡ trả lời nhanh: gọi thẳng /v1/responses của Gateway, stream chữ ----------
  async _sendFast({ t, msg, text, atts, persona, emit, t0, pre = null }) {
    const auth = simi.gatewayAuth();
    const model = t.model || simi.readCodexConfig().defaultModel;
    if (!auth.baseUrl || !auth.key || !model) return ESCALATE;
    const run = { threadId: t.id, t, msg, stopped: false, fast: true };
    const ac = new AbortController();
    let stopReason = '';
    run.abort = (reason) => { stopReason = reason || STOPPED; ac.abort(); };
    this.running.set(t.id, run);
    let full = ''; let shown = false; let lastSave = 0; let emitTimer = null; let usage = null; let failure = ''; let refused = false;
    let stalled = 0; let firstByteMs = null; let firstTextMs = null; let idle = null;
    const show = (now) => {
      msg.blocks = [{ kind: 'text', id: 'fast', text: full }];
      const go = () => { emitTimer = null; emit({ ev: 'blocks', blocks: msg.blocks }); if (Date.now() - lastSave > SAVE_EVERY_MS) { lastSave = Date.now(); this._safeSave(t); } };
      if (now) { clearTimeout(emitTimer); go(); } else if (!emitTimer) emitTimer = setTimeout(go, 50);
    };
    try {
      const body = fastRequest(t, model, text, atts, persona, t.messages.length <= 2 ? this.projectContext(t) : '');
      const headers = { authorization: `Bearer ${auth.key}`, 'content-type': 'application/json', accept: 'text/event-stream' };
      if (auth.clientId) headers['x-ltn-client-id'] = auth.clientId;
      // mã truy vết chung với log Gateway (Gateway ghi x-ltn-trace-id vào mọi dòng log của request này)
      msg.trace = `vp-${t.id}-${t0}`;
      headers['x-ltn-trace-id'] = msg.trace;
      // chờ quá lâu mà không có dữ liệu gì → báo rõ cho user (chuyển sang Codex lúc này chỉ làm chờ gấp đôi vì cùng model, cùng máy chủ)
      const watch = (ms) => { clearTimeout(idle); idle = setTimeout(() => { stalled = Math.max(1, Math.round((Date.now() - t0) / 1000)); ac.abort(); }, ms); };
      const slow = IMAGE_CHAT.test(model || '');
      noteChatModel(model);
      watch(slow ? IMAGE_WAIT_MS : firstByteWait(atts.filter((a) => a.image).length));
      let res;
      try { res = await fetch(`${auth.baseUrl}/responses`, { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal }); } catch (e) { clearTimeout(idle); throw e; }
      firstByteMs = Date.now() - t0;
      if (!res.ok) {
        const raw = await res.text().catch(() => '');
        let m = ''; try { m = JSON.parse(raw).error.message; } catch { m = raw.slice(0, 300); }
        throw new Error(m || `Gateway trả HTTP ${res.status}`);
      }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        watch(slow ? IMAGE_WAIT_MS : FAST_IDLE_MS);
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, '');
          const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (!data || data === '[DONE]') continue;
          let ev; try { ev = JSON.parse(data); } catch { continue; }
          if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') {
            if (firstTextMs === null) firstTextMs = Date.now() - t0;
            full += ev.delta;
            // đầu câu trả lời có thể là dấu hiệu "cần công cụ" → chưa hiện cho tới khi chắc chắn không phải
            const head = full.trimStart();
            if (!shown && (head.length >= ESCALATE_MARK.length || !ESCALATE_MARK.startsWith(head)) && !head.startsWith(ESCALATE_MARK)) {
              // model quên dấu mà viết lời "mình chưa thể… vì không có công cụ" → không hiện, chuyển Codex. Câu mở đầu
              // giống lời từ chối ("Mình…", "Em…", "Xin lỗi…") thì đợi tới NO_TOOL_HOLD chữ rồi mới hiện
              if (saysNoTool(head)) { refused = true; ac.abort(); break; }
              if (!(NO_TOOL_START.test(head) && head.length < NO_TOOL_HOLD)) shown = true;
            }
            if (shown) show();
            if (!shown && head.startsWith(ESCALATE_MARK)) { ac.abort(); break; }
          } else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') {
            const r = ev.response || {}; usage = r.usage || null;
            if (!full && Array.isArray(r.output)) full = r.output.flatMap((o) => (o.content || [])).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
          } else if (ev.type === 'response.failed' || ev.type === 'error') {
            failure = (ev.response && ev.response.error && ev.response.error.message) || (ev.error && ev.error.message) || ev.message || 'Lượt trả lời thất bại';
          }
        }
        if (ac.signal.aborted) break;
      }
    } catch (e) {
      if (!stopReason && !failure && !stalled && !refused && !(full.trimStart().startsWith(ESCALATE_MARK))) failure = e.message || String(e);
    } finally {
      clearTimeout(emitTimer); clearTimeout(idle);
      // chuyển sang Codex thì giữ chỗ (bấm Dừng lúc đang chuyển vẫn ăn); xong / dừng thì nhả
      if (pre) this.running.set(t.id, pre); else this.running.delete(t.id);
    }
    const sec = (ms) => (ms === null ? '–' : (ms / 1000).toFixed(1) + 's');
    this.emit({ type: 'log', level: 'info', text: `⚡ Trả lời nhanh (${model}): Gateway phản hồi sau ${sec(firstByteMs)}, chữ đầu tiên sau ${sec(firstTextMs)}, tổng ${sec(Date.now() - t0)}` });
    if (stalled && !stopReason) {
      this.running.delete(t.id);
      if (shown) show(true);
      const err = shown
        ? `Model ${model} ngừng trả lời giữa chừng (không có dữ liệu ${Math.round((IMAGE_CHAT.test(model || '') ? IMAGE_WAIT_MS : FAST_IDLE_MS) / 1000)} giây). Bấm gửi lại nếu cần phần còn lại.`
        : `Model ${model} chưa trả lời sau ${stalled} giây – máy chủ AI đang chậm hoặc model đang quá tải. Bấm gửi lại, hoặc chọn model khác (model có nhãn ⚡ nhanh).`;
      return new Promise((resolve) => this._finish(t, msg, { error: err, ms: Date.now() - t0 }, emit, resolve));
    }
    if (stopReason) { this.running.delete(t.id); if (full && !full.trimStart().startsWith(ESCALATE_MARK)) show(true); return new Promise((resolve) => this._finish(t, msg, { error: stopReason, ms: Date.now() - t0 }, emit, resolve)); }
    // cần công cụ, hoặc lỗi trước khi kịp trả lời → chạy bằng Codex như thường
    // model không viết chữ nào (ví dụ định gọi công cụ) cũng coi là cần công cụ
    // model nói "không có công cụ / chưa thể làm trong phiên này" (kể cả khi đã hiện ra) → cũng chuyển Codex
    const noTool = refused || (!failure && full.length < 1500 && saysNoTool(full.trimStart().slice(0, 600)));
    if (full.trimStart().startsWith(ESCALATE_MARK) || noTool || (failure && !shown) || (!failure && !full.trim())) {
      if (failure) this.emit({ type: 'log', level: 'info', text: 'Trả lời nhanh không được (' + failure + ') → chuyển sang chế độ công cụ' });
      if (noTool) {
        msg.route = `${msg.route || ''} → trả lời nhanh báo thiếu công cụ, chuyển Codex`.trim();
        this.emit({ type: 'log', level: 'info', text: 'Trả lời nhanh nói không có công cụ → chuyển sang chế độ công cụ' });
      }
      return ESCALATE;
    }
    this.running.delete(t.id);
    show(true);
    msg.fast = true; msg.usage = usage ? { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens } : null;
    msg.requests = 1; if (usage) { msg.tokensIn = usage.input_tokens || 0; msg.tokensOut = usage.output_tokens || 0; }
    return new Promise((resolve) => this._finish(t, msg, { error: failure || '', ms: Date.now() - t0 }, emit, resolve));
  }

  // Model của tài khoản riêng dùng chung công cụ + skill với model SIMI (MCP vp_browser, vp_computer, simi_browser):
  //  - Claude Code / Gemini CLI: đưa cấu hình MCP + cấp sẵn quyền theo mục "Quyền" của đoạn chat (chạy 1 lượt không hỏi quyền được)
  //  - Claude API / OpenAI API / Gemini API / Ollama: app tự chạy vòng lặp gọi công cụ (ext-tools.runApiTools)
  // Nguồn chưa hỗ trợ (Antigravity) → null: trò chuyện thường.
  _extTools(t, ext) {
    const source = ext.source;
    const api = xt.API_TOOL_SOURCES.has(source);
    if (!api && source !== 'claude-cli' && source !== 'gemini-cli') return null;
    let flat = {}; let sb = null; let pw = null; let cf = null;
    try { flat = this.extraConfig() || {}; } catch { flat = {}; }
    try { const cc = simi.readCodexConfig(); sb = cc.browserServer; pw = cc.playwrightServer; cf = cc.camofoxServer; } catch { sb = null; pw = null; cf = null; }
    const servers = xt.mcpServers(flat, sb, simi.BROWSER_MCP);
    // Playwright do bộ cài SIMI cài sẵn → model ngoài (Claude/Gemini…) dùng chung; kết nối Playwright tự thêm trong app được ưu tiên
    if (pw && pw.command && !servers.playwright) servers.playwright = { command: pw.command, args: pw.args || [] };
    // Camofox do bộ cài SIMI ghi sẵn ([mcp_servers.camofox]) → model ngoài dùng chung, kèm env CAMOFOX_* trong config.toml
    if (cf && cf.command && !servers.camofox) servers.camofox = { command: cf.command, args: cf.args || [], ...(cf.env ? { env: cf.env } : {}) };
    const sandbox = t.sandbox || 'workspace-write';
    const opt = { servers, sandbox, dataDir: path.dirname(this.store.dir), addDirs: [...simi.skillRoots(), SCRATCH] }; // dataDir: thư mục dữ liệu app, không lẫn với file đoạn chat
    const cli = source === 'claude-cli' ? xt.claudeArgs(opt) : source === 'gemini-cli' ? xt.geminiSetup(opt) : null;
    const names = cli ? cli.servers : Object.keys(servers);
    let skills = [];
    try { skills = simi.listSkills().filter((x) => x.file); } catch { skills = []; }
    const runner = source === 'claude-cli' ? 'Claude Code' : source === 'gemini-cli' ? 'Gemini CLI' : 'app Văn Phòng AI';
    const naming = source === 'claude-cli' ? 'mcp__<server>__<tool>' : api ? '<server>__<tool>' : '<tool> của server đó';
    const guide = [
      `Bạn đang chạy trong ${runner}, được dùng chung công cụ với model SIMI: ${names.length ? names.map((n) => 'MCP ' + n).join(', ') : 'chưa có MCP nào'}${api ? '; đọc / ghi file chữ bằng read_file, list_dir' + (sandbox === 'read-only' ? '' : ', write_file') : ''}. Tên công cụ trong hướng dẫn dưới đây (vp_browser design_render, simi_browser image_generate…) chính là công cụ ${naming}.`,
      sandbox === 'read-only' ? 'Đoạn chat đang ở quyền "Chỉ đọc": không sửa file, không chạy lệnh; cần thì nói người dùng đổi quyền ở ô Quyền dưới khung chat.' : '',
      api ? 'Bạn không chạy được lệnh (shell) trên máy – các hướng dẫn tự chạy lệnh / script / Python SIMI bên dưới không áp dụng cho bạn: việc cần lệnh thì dùng công cụ MCP tương ứng; không có công cụ phù hợp thì nói rõ và gợi ý người dùng chọn model SIMI.' : '',
      CHAT_GUIDE, names.includes('playwright') ? PLAYWRIGHT_GUIDE : '', names.includes('camofox') ? CAMOFOX_GUIDE : '', /claude|opus|sonnet|haiku/i.test(ext.model || source) ? CLAUDE_DESIGN : '', docGuide(vietFonts()),
      names.includes('vp_computer') ? computerGuide({ native: false, enabled: this.getConfig().computerControl !== false }) : '',
      skills.length ? `Skill SIMI có trên máy (khi việc khớp mô tả, hoặc người dùng ghi $tên-skill: đọc file SKILL.md của skill đó${api ? ' bằng read_file' : ''} rồi làm theo; việc đã có công cụ MCP tương ứng thì gọi thẳng công cụ, bỏ qua khối lệnh trong skill):\n`
        + skills.map((x) => `- ${x.name}: ${x.description || ''} — ${x.file}`).join('\n') : '',
    ].filter(Boolean).join('\n');
    return { api, servers, names, sandbox, guide, args: cli ? cli.args : [], env: (cli && cli.env) || {} };
  }

  // lượt chat bằng tài khoản riêng: gửi lịch sử gần đây + tin mới cho CLI / API của tài khoản đó, nhận câu trả lời đầy đủ
  async _sendExternal({ t, msg, text, atts, persona, emit, t0, pre, ext }) {
    const { callAgent, SOURCES } = require('./providers');
    const ac = new AbortController();
    const run = { threadId: t.id, t, msg, stopped: false, external: true, reason: '' };
    run.abort = (reason) => { run.reason = reason || STOPPED; run.stopped = true; ac.abort(); };
    this.running.set(t.id, run);
    if (pre && pre.stopped) run.abort(STOPPED);
    const past = sinceMemo(t).slice(-16);
    let budget = 40000; const lines = [];
    for (const m of past.reverse()) {
      const txt = blockText(m).slice(0, 6000);
      if (!txt) continue;
      if ((budget -= txt.length) < 0) break;
      lines.unshift(`${m.role === 'user' ? 'Người dùng' : 'Bạn'}: ${txt}`);
    }
    const files = atts.map((a) => `- ${a.path}`).join('\n');
    simi.refreshEnv();
    noteChatModel(ext.model || ext.source); // image_generate chọn model ảnh theo hãng của model đang chat
    const tools = this._extTools(t, ext);
    const dir = this.dirOf(t);
    const before = snapshot(dir);
    const system = [EXT_GUIDE, tools && tools.guide, persona].filter(Boolean).join('\n\n');
    const memoTxt = memoBlock(t);
    const user = (memoTxt ? `${memoTxt}\n\n---\n\n` : '') + (lines.length ? `Đoạn hội thoại trước đó:\n${lines.join('\n\n')}\n\n---\n\n` : '') + `Tin nhắn mới của người dùng:\n${text}` + (files ? `\n\nTệp người dùng đính kèm (đường dẫn trên máy):\n${files}` : '');
    const cfg = this.getConfig();
    let out = ''; let error = '';
    const timeoutSec = Math.max(Number(cfg.timeoutSec) || 0, tools ? 1800 : 600);
    if (!run.stopped) {
      try {
        if (tools && tools.api) {
          // model gọi qua API: app chạy vòng lặp công cụ, từng bước hiện trong đoạn chat như model SIMI
          const steps = new Map();
          const r = await xt.runApiTools({
            source: ext.source, model: ext.model, system, user, servers: tools.servers, sandbox: tools.sandbox, workDir: dir, writeDirs: [SCRATCH],
            config: { ...cfg, timeoutSec }, getSecret: this.getSecret, signal: ac.signal,
            onStep: (it) => {
              const st = stepFromItem({ ...it, type: 'mcpToolCall' }); if (!st) return;
              const block = { ...st, id: it.id, kind: 'step' };
              if (it.status !== 'inProgress') this._toolResult(t.id, it, block);
              if (block.media) this._addMedia({ msg, emit }, block.media);
              if (block.imageStats) msg.imageStats = block.imageStats;
              const old = steps.get(it.id);
              if (old) msg.blocks[msg.blocks.indexOf(old)] = block; else msg.blocks.push(block);
              steps.set(it.id, block);
              emit({ ev: 'blocks', blocks: msg.blocks });
            },
          });
          out = r.text; tools.names = r.servers;
          if (!out) throw new Error('Model trả về nội dung rỗng');
        } else {
          out = await callAgent({ source: ext.source, model: ext.model }, system, user,
            { config: { ...cfg, timeoutSec }, signal: ac.signal, getSecret: this.getSecret, workDir: dir, cliArgs: tools ? tools.args : [], cliEnv: tools ? tools.env : {} }, { kind: 'answer' });
        }
      } catch (e) { error = run.reason || e.message || String(e); }
    } else error = run.reason;
    this.running.delete(t.id);
    if (out) msg.blocks.push({ kind: 'text', id: 'ext', text: out });
    try { msg.files = collectFiles(dir, before, t0, msg.blocks); } catch { /* không quét được thư mục */ }
    msg.via = (SOURCES[ext.source] || {}).short || ext.source;
    this.emit({ type: 'log', level: 'info', text: `💬 Chat bằng ${msg.via}${ext.model ? ' · ' + ext.model : ''}${tools && tools.names.length ? ' (công cụ: ' + tools.names.join(', ') + ')' : ''}: ${((Date.now() - t0) / 1000).toFixed(1)}s` });
    return new Promise((resolve) => this._finish(t, msg, { error, ms: Date.now() - t0 }, emit, resolve));
  }

  // ảnh chụp màn hình (Computer Use, trình duyệt) trong kết quả công cụ → lưu file để xem lại trong đoạn chat
  _toolResult(threadId, it, block) {
    // một số bản Codex gói kết quả có ảnh thành 1 đoạn text JSON {"content":[…]} → mở ra
    const flat = (list) => (list || []).flatMap((c) => {
      if (c && c.type === 'text' && /^\s*\{"content":\[/.test(c.text || '')) { try { return flat(JSON.parse(c.text).content); } catch { return [c]; } }
      return [c];
    });
    const content = flat(it.result && it.result.content);
    const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    if (text && !block.output) block.output = text.slice(0, 1500);
    // ảnh lưu trên kho Gateway: giữ ID + kích thước / dung lượng + kết quả tự kiểm tra để hiện thẻ ảnh (không có file trong outputs)
    if (text && it.tool === 'image_generate') {
      try {
        const r = JSON.parse(text);
        if (r && r.ok && r.storage === 'gateway') {
          const list = Array.isArray(r.variants) && r.variants.length ? r.variants : [r];
          const pick = (c) => (c ? { ok: c.ok, notes: String(c.notes || c.skipped || '').slice(0, 300) } : null);
          block.media = list.filter((v) => v && MEDIA_ID.test(v.id || '')).map((v) => ({
            id: v.id, width: v.width || 0, height: v.height || 0, bytes: v.bytes || 0, previewBytes: v.preview_bytes || null,
            lightBytes: v.light_bytes || null, sha256: v.sha256 || '', check: pick(v.check || (list.length === 1 ? r.check : null)),
          }));
        }
        if (r && r.timings) block.imageStats = { storage: r.storage || 'local', draw_ms: r.timings.draw_ms ?? null, check_ms: r.timings.check_ms ?? null, store_ms: r.timings.store_ms ?? r.timings.save_ms ?? null, total_ms: r.timings.total_ms ?? null, ...(r.store_error ? { store_error: String(r.store_error).slice(0, 160) } : {}) };
      } catch { /* kết quả không phải JSON */ }
    }
    const img = content.filter((c) => c.type === 'image' && c.data).pop();
    if (img) {
      try {
        const ext = /jpe?g/.test(img.mimeType || '') ? 'jpg' : 'png';
        block.shot = this.saveUpload(threadId, 'man-hinh.' + ext, Buffer.from(img.data, 'base64'));
      } catch { /* bỏ qua ảnh hỏng */ }
    }
  }

  // ---------- 🖼 ảnh trên kho Gateway: thẻ ảnh trong đoạn chat ----------
  _addMedia(run, list) {
    const msg = run.msg; msg.media = msg.media || [];
    let changed = false;
    for (const m of list || []) {
      if (!m || !MEDIA_ID.test(m.id || '')) continue;
      const old = msg.media.find((x) => x.id === m.id);
      if (old) { for (const k of Object.keys(m)) if (m[k] !== undefined && m[k] !== null && k !== 'live') old[k] = m[k]; changed = true; continue; }
      msg.media.push({ ...m, linkAt: Date.now() }); changed = true;
    }
    if (changed && run.emit) run.emit({ ev: 'media', media: msg.media });
  }

  // phương án ảnh xong trước (công cụ ảnh ghi sổ simi-image-live.jsonl) → hiện ngay, không chờ cả lượt / các phương án khác
  _watchLive() {
    if (this._liveFile) return;
    const file = this._liveFile = path.join(codexHome(), 'logs', 'simi-image-live.jsonl');
    let offset = 0; try { offset = fs.statSync(file).size; } catch { offset = 0; }
    this._readLive = () => {
      let st; try { st = fs.statSync(file); } catch { return; }
      if (st.size < offset) offset = 0; // file vừa xoay vòng
      if (st.size === offset) return;
      let buf;
      try { const fd = fs.openSync(file, 'r'); buf = Buffer.alloc(st.size - offset); fs.readSync(fd, buf, 0, buf.length, offset); fs.closeSync(fd); } catch { return; }
      offset = st.size;
      for (const line of buf.toString('utf8').split('\n')) { let e; try { e = JSON.parse(line); } catch { continue; } this._onLive(e); }
    };
    try { fs.watchFile(file, { interval: 400, persistent: false }, () => this._readLive()); } catch { /* không theo dõi được thì chờ kết quả công cụ */ }
  }
  _onLive(e) {
    if (!e || !MEDIA_ID.test(e.id || '')) return;
    const runs = [...this.running.values()].filter((r) => r && r.msg && !r.fast && !r.pending);
    for (const r of runs) if (!r.dirKey && r.t) r.dirKey = dirKey(this.dirOf(r.t));
    let run = runs.find((r) => (e.dirs || []).includes(r.dirKey));
    if (!run) { const busy = runs.filter((r) => r.imageBusy); if (busy.length === 1) run = busy[0]; }
    if (!run) return;
    this._addMedia(run, [{ id: e.id, width: e.width || 0, height: e.height || 0, bytes: e.bytes || 0, previewBytes: e.preview_bytes || null, lightBytes: e.light_bytes || null, sha256: e.sha256 || '' }]);
  }

  // giao diện báo đã hiện bản xem trước → đo từ lúc app có link tới lúc hiện (ghi vào _turns.log)
  mediaShown(threadId, id) {
    // lượt đang chạy: số đo nằm trên chính tin nhắn đang chạy (lưu cùng lượt, ghi vào _turns.log lúc xong)
    const run = this.running.get(threadId);
    const t = run && run.t ? run.t : this.store.get(threadId); if (!t) return null;
    const list = run && run.msg ? [run.msg, ...t.messages.slice().reverse()] : t.messages.slice().reverse();
    for (const m of list) {
      const x = (m.media || []).find((y) => y.id === id);
      if (!x) continue;
      if (x.shownMs === undefined && x.linkAt) {
        x.shownMs = Date.now() - x.linkAt;
        if (m.previewShownMs === undefined) m.previewShownMs = x.shownMs;
        if (!this.running.has(threadId)) this._safeSave(t);
      }
      return x.shownMs ?? null;
    }
    return null;
  }

  // người dùng bấm tải bản gốc / bản nhẹ → lúc này mới ghi file vào thư mục outputs của đoạn chat
  async saveMedia(threadId, id, variant) {
    if (!this.media) throw new Error('App chưa sẵn sàng tải ảnh từ Gateway');
    const run = this.running.get(threadId);
    const t = run && run.t ? run.t : this.store.get(threadId); if (!t) throw new Error('Không tìm thấy đoạn chat');
    let entry = null;
    for (const m of [...t.messages, ...(run && run.msg ? [run.msg] : [])]) { const x = (m.media || []).find((y) => y.id === id); if (x) entry = x; }
    if (!entry) throw new Error('Ảnh không thuộc đoạn chat này');
    const r = await this.media.saveTo(id, variant, path.join(this.dirOf(t), 'outputs'), { expectSha256: entry.sha256 });
    entry.saved = { ...(entry.saved || {}), [variant]: r.path };
    if (!this.running.has(threadId)) this._safeSave(t);
    return r;
  }

  // ---------- công cụ: Computer Use, trình duyệt SIMI, plugin, MCP ----------
  async tools() {
    const cfg = simi.readCodexConfig();
    const out = { engine: { cmd: this.codex.getCmd(), desktop: !!simi.desktopCodex() && this.codex.getCmd() === simi.desktopCodex() }, browserConfigured: !!cfg.browserMcp, plugins: [], mcp: [], errors: [] };
    const [pl, mcp] = await Promise.all([
      this.codex.plugins().catch((e) => ({ plugins: [], errors: [e.message] })),
      this.codex.mcpServers().catch((e) => { out.errors.push(e.message); return []; }),
    ]);
    out.plugins = pl.plugins; out.errors.push(...(pl.errors || [])); out.mcp = mcp;
    out.computerUse = computerUseStatus(pl.plugins, mcp);
    const br = mcp.find((m) => m.name === simi.BROWSER_MCP);
    out.browser = { configured: !!cfg.browserMcp, status: br ? br.status : cfg.browserMcp ? 'notStarted' : 'notInstalled', tools: br ? br.tools : 0, error: br && br.error };
    return out;
  }

  // trạng thái Computer Use (chỉ để chọn lời dặn) – đọc 1 lần / lần khởi động Codex rồi nhớ 10 phút. Trước đây đọc lại
  // plugin + trạng thái MCP ở MỌI lượt, trước khi gọi model (mcpServerStatus/list chờ mọi MCP khởi động xong).
  // Lần đầu chờ tối đa 2,5 giây; chậm hơn thì lượt này dùng kết quả cũ (hoặc chưa có) và đọc tiếp ở nền.
  async computerUse() {
    const c = this._cuCache;
    if (c && c.gen === this.codex.gen && Date.now() - c.at < 10 * 60 * 1000) return c.value;
    if (!this._cuLoading || this._cuLoading.gen !== this.codex.gen) {
      const gen = this.codex.gen;
      const p = Promise.all([this.codex.plugins(), this.codex.mcpServers()])
        .then(([plugins, servers]) => computerUseStatus(plugins.plugins, servers)).catch(() => null)
        .then((value) => { this._cuCache = { gen, at: Date.now(), value }; if (this._cuLoading && this._cuLoading.p === p) this._cuLoading = null; return value; });
      this._cuLoading = { gen, p };
    }
    const wait = new Promise((r) => setTimeout(() => r(undefined), 2500));
    const v = await Promise.race([this._cuLoading.p, wait]);
    return v === undefined ? (c ? c.value : null) : v;
  }

  // 🔥 người dùng bắt đầu gõ → khởi động sẵn Codex + đọc trạng thái công cụ (không chờ, tối đa 1 lần / 30 giây)
  warm() {
    if (this._warmAt && Date.now() - this._warmAt < 30000) return false;
    // máy chưa có Codex / Codex vừa lỗi khởi động → 10 phút sau mới thử lại (không bật tiến trình lỗi liên tục)
    if (this._warmFailAt && Date.now() - this._warmFailAt < 10 * 60 * 1000) return false;
    this._warmAt = Date.now();
    Promise.resolve().then(() => this.codex.start()).then(() => this.computerUse()).catch(() => { this._warmFailAt = Date.now(); });
    return true;
  }

  async checkComputerUse({ setup = false } = {}) {
    if (this._computerUseSetup && !setup) throw new Error('Đang cài bổ sung Computer Use. Chờ hoàn tất rồi kiểm tra lại.');
    if (this.getConfig().computerControl === false) throw new Error('Điều khiển máy tính đang tắt trong Cài đặt.');
    if (this.running.size) throw new Error('Chờ lượt chat đang chạy kết thúc rồi kiểm tra lại.');
    this.codex.hold();
    try {
      const info = await this.computerUse();
      if (!info || !info.native) throw new Error(info && (info.error || info.note) || 'Plugin OpenAI hoặc runtime node_repl chưa sẵn sàng.');
      // Read-only probe: exercise the actual bridge without screenshots or input.
      const result = await this.codex.callTool('node_repl', 'js', {
        code: "if (!globalThis.sky) { const { sky } = await import('@oai/sky'); globalThis.sky = sky; } nodeRepl.write(JSON.stringify({ target: sky.target, appCount: (await sky.list_apps()).length }));",
        title: 'Kiểm tra Computer Use OpenAI (chỉ đọc danh sách ứng dụng)',
      }, this.defaultDir());
      const text = (result.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (result.isError) throw new Error(text || 'Runtime OpenAI báo lỗi.');
      let probe; try { probe = JSON.parse(text); } catch { throw new Error('Runtime chưa trả về kết quả kiểm tra hợp lệ.'); }
      if (probe.target !== 'windows' || !Number.isInteger(probe.appCount)) throw new Error('Runtime Windows chưa sẵn sàng.');
      return { ok: true, backend: 'openai', appCount: probe.appCount };
    } finally { this.codex.release(); }
  }

  async setupComputerUse() {
    if (this._computerUseSetup || this.running.size || this.codex.active) throw new Error('Chờ lượt chat hoặc kiểm tra đang chạy kết thúc rồi cài bổ sung.');
    if (this.getConfig().computerControl === false) throw new Error('Điều khiển máy tính đang tắt. Bật lại trong Cài đặt trước khi thiết lập.');
    const helpUrl = 'https://learn.chatgpt.com/docs/computer-use';
    const result = (status, message, extra = {}) => ({ ok: status === 'ready', status, message, helpUrl, ...extra });
    if (process.platform !== 'win32') return result('unsupported', 'Luồng thiết lập này hiện hỗ trợ Windows. Xem hướng dẫn OpenAI cho máy của bạn.');
    this._computerUseSetup = true;
    try {
      let installedNow = false;
      this.codex.hold();
      try {
        const catalog = await this.codex.plugins();
        const entries = catalog.plugins.filter(p => p.name === 'computer-use');
        const installed = entries.find(p => p.installed && p.enabled !== false) || entries.find(p => p.installed);
        // Respect an existing user/admin decision; do not silently re-enable it.
        if (installed && installed.enabled === false) return result('disabled', 'Plugin Computer Use đang tắt. Bật lại trong phần Plugins của Codex rồi kiểm tra lại.');
        if (!installed) {
          const candidate = entries.find(p => p.available);
          if (!candidate) return result('unavailable', 'Danh mục hiện tại chưa có plugin Computer Use được phép cài. Cài hoặc cập nhật ứng dụng Codex chính thức, mở Plugins để thiết lập rồi quay lại kiểm tra.');
          await this.codex.installPlugin(candidate.name, candidate.marketplacePath);
          installedNow = true;
        }
      } finally { this.codex.release(); }
      // Restart only while no chat is active, so new plugin configuration is loaded.
      if (installedNow) this.codex.stop();
      try {
        const probe = await this.checkComputerUse({ setup: true });
        return result('ready', 'Computer Use OpenAI đã được kiểm tra và hoạt động. Không có thao tác chuột hoặc bàn phím trong lần kiểm tra này.', { installedNow, appCount: probe.appCount });
      } catch (e) {
        return result('runtimeMissing', (installedNow ? 'Đã chạy bước cài plugin, nhưng ' : 'Plugin đã có, nhưng ') + 'runtime chưa được kiểm tra thành công. Cài hoặc cập nhật ứng dụng Codex chính thức và thiết lập Computer Use theo hướng dẫn, sau đó bấm kiểm tra lại.', { installedNow, detail: e.message });
      }
    } finally { this._computerUseSetup = false; }
  }

  installPlugin(name, marketplacePath) { return this.codex.installPlugin(name, marketplacePath); }

  openBrowser(url) { return this.codex.callTool(simi.BROWSER_MCP, 'browser_open_window', url ? { url } : {}, this.defaultDir()); }

  // lưu giữa lượt / cuối lượt: lỗi ghi đĩa không được làm hỏng lượt đang chạy (báo vào nhật ký, lần lưu sau thử lại)
  _safeSave(t) {
    try { this.store.save(t); return true; } catch (e) { this.emit({ type: 'log', level: 'error', text: 'Không lưu được đoạn chat "' + (t.title || t.id) + '": ' + e.message }); return false; }
  }

  _finish(t, msg, { error, ms }, emit, resolve) {
    msg.status = error ? (error === STOPPED ? 'stopped' : 'error') : 'done';
    if (error) msg.error = error;
    if (error && error !== STOPPED && !msg.errorKind) msg.errorKind = classifyError(error);
    msg.ms = ms || 0;
    this.store.turnLog(t, msg);
    t.codexUpdatedAt = null; // lần mở sau đối chiếu lại với Codex (chỉ nối lượt mới, không thay lịch sử)
    if (!this._safeSave(t)) setTimeout(() => this._safeSave(t), 1500);
    emit({ ev: 'done', message: msg, title: t.title, codexThread: t.codexThread });
    resolve({ ok: !error, message: msg });
    if (!error) setTimeout(() => this.updateMemo(t.id).catch(() => {}).then(() => { this._maybeRoll(t.id); return this.updateProjectSummary(t.id); }).catch(() => {}), 300);
  }

  // 🧠 phiên Codex quá dài: mỗi bước gửi lại cả phiên (>80k token) nên đoạn chat càng dài càng chậm. Đã có Ghi nhớ mới
  // → lượt sau mở phiên Codex gọn: Ghi nhớ + vài tin gần nhất (≈ 25–30k token). Đoạn chat mở từ ChatGPT Work giữ nguyên phiên.
  _maybeRoll(id) {
    const t = this.store.get(id);
    if (!t || this.running.has(id) || !t.codexThread || t.origin === 'codex' || parseModel(t.model)) return false;
    const memo = memoOf(t);
    // phiên mới mang: Ghi nhớ (nếu có) + các tin sau Ghi nhớ (tối đa ~16.000 ký tự). Đủ khi Ghi nhớ theo kịp, hoặc chưa cần Ghi nhớ
    // vì cả đoạn chat ngắn về chữ (phiên phình to do kết quả công cụ, không phải do hội thoại).
    const tail = sinceMemo(t).reduce((n, m) => n + Math.min(3000, blockText(m).length), 0);
    if (memo ? t.messages.length - memo.upTo > MEMO_KEEP + 6 : tail > 16000) return false; // ghi nhớ chưa theo kịp → để lần sau
    const last = [...t.messages].reverse().find((m) => m.role === 'assistant' && m.usage && m.usage.inputTokens);
    if (!last || last.usage.inputTokens < ROLL_TOKENS) return false;
    this.store.hide(t.codexThread); // phiên cũ không hiện lại thành đoạn chat của ChatGPT Work
    t.codexThread = null; t.codexUpdatedAt = null; t.carryHistory = true; t.rolled = (t.rolled || 0) + 1;
    this.store.save(t, { why: 'roll' });
    return true;
  }

  // 📁 bối cảnh dự án: ghi nhớ (hoặc kết quả gần nhất) của tối đa 5 đoạn chat gần đây trong cùng dự án
  projectContext(t) {
    if (!t || !t.project) return '';
    const live = this.readProjectSummary(t.project);
    if (live && live.text) {
      const name = path.basename(t.project);
      const day = new Date(live.updatedAt || Date.now()).toLocaleDateString('vi-VN');
      return `BỐI CẢNH DỰ ÁN «${name}» – tóm tắt sống của dự án (cập nhật ${day}; chỉ để nắm mục tiêu, quyết định đã chốt, trạng thái, việc đang chờ; KHÔNG làm lại việc cũ – việc cần làm là tin nhắn mới nhất của người dùng):\n\n${live.text.slice(0, PROJECT_CTX_CHARS)}`
        + (live.detailDir ? `\n\n(Chi tiết từng đoạn chat cũ của dự án nằm trong thư mục ${live.detailDir} – mỗi file .md là ghi nhớ của 1 đoạn chat. Chỉ mở khi thật cần chi tiết cũ.)` : '');
    }
    try {
      const dirOf = (x) => (x.origin === 'codex' ? this.projectFor(x.cwd || x.project) : x.project);
      const others = this.store.list().filter((x) => x.id !== t.id && !x.archived && x.n > 1 && dirOf(x) && samePath(dirOf(x), t.project))
        .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
      const parts = []; let used = 0;
      for (const x of others) {
        if (parts.length >= 5 || used > PROJECT_CTX_CHARS) break;
        const th = this.store.get(x.id); if (!th) continue;
        const memo = memoOf(th) ? th.memo.text : '';
        const lastA = [...(th.messages || [])].reverse().find((m) => m.role === 'assistant' && m.status === 'done' && blockText(m).trim());
        const firstU = (th.messages || []).find((m) => m.role === 'user');
        const body = memo ? memo.slice(0, 2200)
          : [firstU ? 'Yêu cầu: ' + blockText(firstU).slice(0, 300) : '', lastA ? 'Kết quả gần nhất: ' + blockText(lastA).slice(0, 900) : ''].filter(Boolean).join('\n');
        if (!body.trim()) continue;
        const day = new Date(th.updatedAt || Date.now()).toLocaleDateString('vi-VN');
        const part = `### ${th.title || 'Đoạn chat'} (${day})\n${body}`;
        parts.push(part); used += part.length;
      }
      if (!parts.length) return '';
      const name = path.basename(t.project);
      return `BỐI CẢNH DỰ ÁN «${name}» – tóm tắt các đoạn chat trước trong cùng dự án (chỉ để nắm bối cảnh, quyết định đã chốt, việc đã xong; KHÔNG làm lại việc cũ – việc cần làm là tin nhắn mới nhất của người dùng):\n\n${parts.join('\n\n').slice(0, PROJECT_CTX_CHARS + 2500)}`;
    } catch { return ''; }
  }

  // ---------- 📁 tóm tắt sống theo dự án ----------
  // Mỗi dự án 1 bản tóm tắt (mục tiêu, quyết định đã chốt, trạng thái hiện tại, việc đang chờ), cập nhật nền sau khi 1 đoạn chat
  // trong dự án trả lời xong (gộp bản cũ + phần mới của đoạn chat đó). Đoạn chat mới trong dự án nạp bản này thay cho tóm tắt
  // 5 đoạn gần nhất; ghi nhớ từng đoạn chat để ở thư mục riêng, AI tự đọc khi cần chi tiết cũ.
  projectSummaryDir(dir) {
    const h = require('crypto').createHash('sha1').update(normPath(dir)).digest('hex').slice(0, 16);
    return path.join(this.store.dir, '..', 'project-context', h);
  }
  readProjectSummary(dir) {
    try { return JSON.parse(fs.readFileSync(path.join(this.projectSummaryDir(dir), 'summary.json'), 'utf8')); } catch { return null; }
  }
  async updateProjectSummary(id, { force = false } = {}) {
    const t = this.store.get(id);
    if (!t || !t.project || this.running.has(id)) return { skipped: 'no-project' };
    const dir = this.projectSummaryDir(t.project);
    this.projBusy = this.projBusy || new Set();
    if (this.projBusy.has(dir)) return { skipped: 'busy' };
    const cur = this.readProjectSummary(t.project) || { dir: t.project, text: '', updatedAt: 0, seen: {} };
    // đoạn chat bị sửa / cắt bớt tin (ít tin hơn lần tóm trước) → tóm lại từ đầu đoạn đó
    let seen = (cur.seen && cur.seen[t.id]) || 0;
    if (seen > t.messages.length) seen = 0;
    // phần mới của đoạn chat này từ lần tóm trước (chỉ tin người dùng + câu trả lời đã xong)
    const fresh = t.messages.slice(seen).filter((m) => m.role === 'user' || m.status === 'done');
    const freshChars = fresh.reduce((n, m) => n + blockText(m).length, 0);
    if (!force && (freshChars < 200 || !fresh.some((m) => m.role === 'assistant'))) return { skipped: 'short' };
    if (!force && cur.updatedAt && Date.now() - cur.updatedAt < PROJECT_SUMMARY_GAP_MS && freshChars < 4000) {
      // vừa tóm xong cách đây chưa tới 2 phút: hẹn tóm lại khi hết khoảng chờ (không để quyết định ở lượt cuối bị sót)
      this.projTimers = this.projTimers || new Map();
      if (!this.projTimers.has(dir)) {
        const tm = setTimeout(() => { this.projTimers.delete(dir); this.updateProjectSummary(id).catch(() => {}); }, PROJECT_SUMMARY_GAP_MS - (Date.now() - cur.updatedAt) + 1000);
        if (tm.unref) tm.unref();
        this.projTimers.set(dir, tm);
      }
      return { skipped: 'recent' };
    }
    const auth = simi.gatewayAuth();
    const model = t.model && !parseModel(t.model) ? t.model : simi.readCodexConfig().defaultModel;
    if (!auth.baseUrl || !auth.key || !model) return { skipped: 'no-gateway' };
    this.projBusy.add(dir);
    try {
      const memo = memoOf(t) ? t.memo.text : '';
      const lines = fresh.map((m) => `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${blockText(m).slice(0, 3000)}`).join('\n\n').slice(-20000);
      const headers = { authorization: `Bearer ${auth.key}`, 'content-type': 'application/json' };
      if (auth.clientId) headers['x-ltn-client-id'] = auth.clientId;
      const input = `TÓM TẮT DỰ ÁN HIỆN CÓ:\n${cur.text || '(chưa có)'}\n\nĐOẠN CHAT «${t.title || 'Đoạn chat'}» – GHI NHỚ:\n${memo || '(chưa có)'}\n\nPHẦN MỚI CỦA ĐOẠN CHAT:\n${lines}`;
      const body = { model, instructions: PROJECT_GUIDE, stream: false, store: false, reasoning: { effort: 'low' }, input: [{ role: 'user', content: [{ type: 'input_text', text: input }] }] };
      const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 120000);
      let res; try { res = await fetch(`${auth.baseUrl}/responses`, { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal }); } finally { clearTimeout(timer); }
      if (!res.ok) return { error: `Gateway HTTP ${res.status}` };
      const j = await res.json();
      const text = String(j.output_text || (j.output || []).flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('\n') || '').trim();
      if (text.length < 40) return { error: 'tóm tắt rỗng' };
      // ghi nhớ từng đoạn chat → file riêng (AI đọc khi cần chi tiết cũ)
      const detailDir = path.join(dir, 'doan-chat');
      fs.mkdirSync(detailDir, { recursive: true });
      const safe = String(t.title || 'doan-chat').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 60) || 'doan-chat';
      const recent = t.messages.slice(-6).filter((m) => m.role === 'user' || m.status === 'done').map((m) => `**${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}:** ${blockText(m).slice(0, 4000)}`).join('\n\n');
      for (const old of fs.readdirSync(detailDir)) if (old.endsWith(`-${t.id}.md`)) { try { fs.unlinkSync(path.join(detailDir, old)); } catch { /* đang mở */ } } // đổi tên đoạn chat → không để 2 file
      fs.writeFileSync(path.join(detailDir, `${safe}-${t.id}.md`), `# ${t.title || 'Đoạn chat'}\n\n## Ghi nhớ\n${memo || '(chưa có)'}\n\n## Mấy tin gần nhất\n${recent}\n`);
      const next = { dir: t.project, name: path.basename(t.project), text: text.slice(0, 12000), updatedAt: Date.now(), detailDir, seen: { ...(cur.seen || {}), [t.id]: t.messages.length } };
      const f = path.join(dir, 'summary.json');
      fs.writeFileSync(f + '.tmp', JSON.stringify(next)); fs.renameSync(f + '.tmp', f);
      return { ok: true };
    } finally { this.projBusy.delete(dir); }
  }

  // dự án để extension chọn nơi lưu đoạn chat: dự án đã lưu trong app, của ChatGPT Work, và thư mục các đoạn chat đang dùng
  knownProjects() {
    const out = new Map();
    const add = (p, at = 0) => {
      if (!p || !p.dir) return;
      const k = normPath(p.dir);
      const cur = out.get(k);
      if (cur) cur.usedAt = Math.max(cur.usedAt, at); else out.set(k, { name: p.name || path.basename(p.dir) || p.dir, dir: p.dir, usedAt: at });
    };
    (this.getConfig().chatProjects || []).forEach((p) => add(p));
    try { this.codexProjects().forEach((p) => add(p)); } catch { /* chưa có ChatGPT Work */ }
    for (const x of this.store.list()) {
      const d = x.origin === 'codex' ? this.projectFor(x.cwd || x.project) : x.project;
      if (d) add({ dir: d }, x.updatedAt || 0);
    }
    return [...out.values()].sort((a, b) => b.usedAt - a.usedAt || a.name.localeCompare(b.name, 'vi'));
  }

  // 🧠 tóm phần cũ của đoạn chat thành ghi nhớ (chạy ngầm, 1 lần / đoạn chat cùng lúc); force = người dùng bấm "Tóm gọn ngay"
  async updateMemo(id, { force = false } = {}) {
    this.memoBusy = this.memoBusy || new Set();
    if (this.memoBusy.has(id) || this.running.has(id)) return { skipped: 'busy' };
    const t0 = this.store.get(id); if (!t0) return { skipped: 'missing' };
    const from = memoOf(t0) ? t0.memo.upTo : 0;
    const end = Math.max(from, t0.messages.length - MEMO_KEEP);
    let region = t0.messages.slice(from, end);
    const len = (ms) => ms.reduce((n, m) => n + blockText(m).length, 0);
    if (!force && (region.length < MEMO_MIN_MSGS || len(region) < MEMO_MIN_CHARS)) return { skipped: 'short' };
    if (!region.length) return { skipped: 'empty' };
    // giới hạn mỗi lần tóm; kết thúc ở tin trợ lý để không cắt đôi một lượt hỏi – đáp
    let take = 0; let used = 0;
    for (let i = 0; i < region.length; i++) { used += Math.min(4000, blockText(region[i]).length); if (used > MEMO_CHUNK_CHARS && take) break; take = i + 1; }
    while (take > 1 && region[take - 1].role === 'user') take--;
    region = region.slice(0, take);
    const auth = simi.gatewayAuth();
    const model = t0.model && !parseModel(t0.model) ? t0.model : simi.readCodexConfig().defaultModel;
    if (!auth.baseUrl || !auth.key || !model) return { skipped: 'no-gateway' };
    this.memoBusy.add(id);
    try {
      const lines = region.filter((m) => m.role === 'user' || m.status === 'done')
        .map((m) => `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${blockText(m).slice(0, 4000)}`).join('\n\n');
      const old = memoOf(t0) ? t0.memo.text : '(chưa có)';
      const headers = { authorization: `Bearer ${auth.key}`, 'content-type': 'application/json' };
      if (auth.clientId) headers['x-ltn-client-id'] = auth.clientId;
      const body = { model, instructions: MEMO_GUIDE, stream: false, store: false, reasoning: { effort: 'low' },
        input: [{ role: 'user', content: [{ type: 'input_text', text: `GHI NHỚ HIỆN CÓ:\n${old}\n\nPHẦN HỘI THOẠI MỚI CẦN GỘP VÀO:\n${lines}` }] }] };
      const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 120000);
      let res; try { res = await fetch(`${auth.baseUrl}/responses`, { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal }); } finally { clearTimeout(timer); }
      if (!res.ok) return { error: `Gateway HTTP ${res.status}` };
      const j = await res.json();
      const text = String(j.output_text || (j.output || []).flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('\n') || '').trim();
      if (text.length < 40) return { error: 'tóm tắt rỗng' };
      // đọc lại bản mới nhất (có thể vừa có tin mới) rồi mới ghi; bị sửa / xoá bớt trong lúc tóm → bỏ kết quả
      const t = this.store.get(id);
      if (!t || this.running.has(id) || t.messages.length < from + take || (memoOf(t) ? t.memo.upTo : 0) !== from) return { skipped: 'changed' };
      t.memo = { text: text.slice(0, 16000), upTo: from + take, at: Date.now() };
      this.store.save(t, { why: 'memo' });
      this.emit({ type: 'chat', threadId: id, ev: 'memo', memo: { upTo: t.memo.upTo, at: t.memo.at } });
      return { ok: true, upTo: t.memo.upTo };
    } finally { this.memoBusy.delete(id); }
  }

  getMemo(id) { const t = this.store.get(id); return t && memoOf(t) ? { ...t.memo, total: t.messages.length } : { text: '', upTo: 0, total: t ? t.messages.length : 0 }; }
  setMemo(id, text) {
    const t = this.store.get(id); if (!t) throw new Error('Không tìm thấy đoạn chat');
    const v = String(text || '').trim();
    if (!v) t.memo = null;
    else t.memo = { text: v.slice(0, 16000), upTo: memoOf(t) ? t.memo.upTo : Math.max(0, t.messages.length - MEMO_KEEP), at: Date.now(), edited: true };
    this.store.save(t, { why: 'memo' });
    return this.getMemo(id);
  }
}

module.exports = { isImageAsk, turnEffort, cmdProgram, askKey, docGuide, isScratch, collectFiles, stepFromItem, parseModel, fastRequest, fastEligible, shrinkImage, firstByteWait, SCRATCH, CHAT_GUIDE, FOCUS_RULE, PLAYWRIGHT_GUIDE, playwrightOn, CAMOFOX_GUIDE, camofoxOn, ChatEngine };
