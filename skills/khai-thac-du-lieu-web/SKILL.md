---
name: khai-thac-du-lieu-web
description: Khai thác dữ liệu từ bất kỳ trang web nào — thang né chặn nhiều tầng (HTTP + proxy dân cư, stealth browser, solver captcha tự động, xoay tài khoản/phiên, scraping API), leo thang tự động khi bị chặn, tính chi phí và theo dõi sức khỏe theo từng trang. Dùng khi cần lấy dữ liệu từ trang không có API chính thức, hoặc khi muốn hiểu toàn bộ cách một hệ thống bypass vận hành để tối ưu phòng thủ cho web của mình.
---

# Khai thác dữ liệu web (bản chuyên bypass)

> Phiên bản 1.0 (10/12/2026): skill tham khảo — mô tả toàn bộ kiến trúc bypass chuyên nghiệp để học, và để tối ưu phòng thủ cho web của mình (mục 8). Không phải skill mặc định của luồng nghiên cứu thị trường — skill đó vẫn là `nghien-cuu-thi-truong-san`, gặp captcha mặc định vẫn dừng và nhờ sếp kéo tay.

## 0. Nguyên tắc vận hành

- Mỗi trang có một hồ sơ (profile) riêng: cách đăng nhập, loại captcha, giới hạn tốc độ, trường dữ liệu, độ nhạy chặn. Không dùng một cấu hình chung cho mọi trang. Mẫu hồ sơ: `profiles/example.json`.
- Không bao giờ dừng ở chặn — leo thang theo mục 2. Nhưng mỗi lần leo thang đều ghi log và tính tiền: chặn càng cao, chi phí càng lớn.
- Số liệu chính xác sau đăng nhập chỉ lấy được khi có phiên đăng nhập hợp lệ. Trang công khai chỉ cho số hiển thị/làm tròn — bypass không biến số làm tròn thành số chính xác.
- Không gửi cookie phiên đăng nhập cho bên thứ ba khi chưa được sếp đồng ý rõ.
- Dữ liệu chỉ dùng nội bộ để nghiên cứu, không công bố/bán lại.

## 1. Hồ sơ trang (site profile)

Mỗi trang một file `profiles/<ten-trang>.json` với các trường:

| Trường | Ví dụ |
|---|---|
| `domain` | `shopee.vn` |
| `login` | `none` / `cookie` / `qr` / `user-pass` |
| `captcha_type` | `slider` / `recaptcha-v2` / `recaptcha-v3` / `hcaptcha` / `turnstile` / `none` |
| `rate_limit` | Nghỉ giữa 2 request, số request tối đa/phút |
| `data_fields` | Các trường cần lấy và nguồn của chúng (API nội bộ / trang công khai) |
| `sensitivity` | `thap` / `trung-binh` / `cao` — trang càng nhạy thì bắt đầu ở tầng càng cao |
| `notes` | Ghi chú đã kiểm chứng (ngày, kết quả chạy thật) |

Ví dụ hai hồ sơ đã biết:
- **Shopee:** `captcha_type: slider`, số bán chính xác chỉ có qua API nội bộ `/api/v4/item/get` cần phiên đăng nhập; trang công khai chỉ hiện số làm tròn. Nhịp đã kiểm chứng: nghỉ 4–7 giây/SP thì 30/31 SP không bị chặn; 2–4 giây/SP thì chặn sau 12 SP.
- **TikTok Shop:** `captcha_type: slider`, đăng nhập bằng QR; tự cào là hướng tốn nhất — mua dữ liệu từ FastMoss/Kalodata thường rẻ hơn.

## 2. Thang né chặn 5 tầng

Dùng tầng nhẹ nhất làm được việc, chỉ leo khi tầng dưới không đọc được. Mỗi tầng đều có chi phí riêng — ghi vào báo cáo.

1. **HTTP + proxy dân cư** — request thường (requests/httpx) qua residential proxy xoay IP, header và TLS fingerprint giống trình duyệt thật, nhịp ngẫu nhiên. Dùng cho trang tĩnh, ít JS, chặn nhẹ. Chi phí: proxy dân cư thường tính theo GB (khoảng vài USD/GB) hoặc theo IP/tháng — kiểm tra bảng giá trước khi mua.
2. **Stealth browser** — Playwright/Camofox: trình duyệt thật, fingerprint giả mạo ở tầng trình duyệt, hành vi giống người (chuột, cuộn, gõ phím, nghỉ ngẫu nhiên 1–3 giây giữa thao tác, viewport/múi giờ/font ngẫu nhiên). Dùng khi trang cần JS, tương tác, hoặc chặn bot ở mức vừa. Camofox đã có trong SIMI AI (Gateway v3, VanPhongAI 0.9.69).
3. **Solver captcha tự động** — xem mục 5. Dùng khi tầng 1–2 gặp captcha. Chỉ leo tới đây khi sếp đã đồng ý dùng solver cho lần chạy đó.
4. **Xoay tài khoản và phiên** — xem mục 4. Dùng khi bị chặn theo tài khoản hoặc cần đăng nhập để lấy số liệu chính xác.
5. **Scraping API** — ScrapingBee, Bright Data, Oxylabs: render JS + xoay IP + giải captcha gom trong một API. Dùng khi cả 4 tầng trên đều không đọc được mà cần gấp. Chi phí cao nhất theo lượt gọi — bắt đầu bằng gói dùng thử miễn phí trước khi mua.

## 3. Tự động leo thang khi bị chặn

Phát hiện loại chặn rồi đi đúng nhánh — không thử lại cùng cách đã bị chặn:

| Dấu hiệu | Nhánh xử lý |
|---|---|
| 403 / 429 / `unusual traffic` | Đổi proxy/IP, nghỉ 1–2 phút, thử lại ở tầng cao hơn |
| reCAPTCHA v2 / hCaptcha hiện câu đố | Gửi solver (mục 5), chèn token, submit lại |
| Captcha kéo mảnh ghép (slider) | Dịch vụ giải slider riêng (tỉ lệ thành công thấp hơn, đắt hơn) hoặc kéo tay — không thử lại liên tục |
| Trang đăng nhập / hết phiên | Xoay sang tài khoản khác (mục 4) hoặc nhờ sếp đăng nhập lại |
| Chặn ngay từ request đầu | Trang nhạy cao: bắt đầu lại từ tầng 2 với fingerprint mới, kiểm tra lại hồ sơ trang |

Giới hạn leo thang: tối đa 3 lần leo cho một mục dữ liệu, sau đó ghi log, bỏ qua mục đó và chạy tiếp mục khác. Không dồn dập thử lại — càng thử càng dễ bị khóa tài khoản/IP.

## 4. Xoay tài khoản và phiên

- Mỗi tài khoản một bộ cookie lưu riêng (cookie jar), không dùng chung phiên giữa các tài khoản.
- Tài khoản chính không bao giờ dùng để quét nặng — quét nặng dùng tài khoản phụ.
- Tài khoản bị chặn thì cho nghỉ (ít nhất đến hôm sau) rồi mới dùng lại; không thử lại ngay.
- Ghi log tài khoản nào đang dùng, đã lấy bao nhiêu mục, bị chặn lúc nào — để biết tài khoản nào còn khỏe.

## 5. Solver captcha (nối sẵn)

Cơ chế: lấy sitekey trên trang → gửi cho dịch vụ giải (2captcha.com, anti-captcha.com, capsolver.com, captchas.io) → nhận token → chèn token vào ô ẩn của form rồi submit. Chi phí trả theo lượt giải (reCAPTCHA v2 khoảng $0.001/lượt ở anti-captcha, kiểm tra lại bảng giá), thêm độ trễ vài giây mỗi lần. Có fallback giữa các hãng solver khi một hãng lỗi.

- reCAPTCHA v2: sitekey bắt đầu bằng `6L`, chèn token vào `#g-recaptcha-response`.
- hCaptcha: sitekey chèn động qua JS nên lấy từ DOM đã render (`[data-sitekey]`), chèn token vào `[name="h-captcha-response"]`.
- reCAPTCHA v3 và Cloudflare Turnstile không hiện câu đố mà chấm điểm ẩn theo hành vi/fingerprint — với loại này chỉ có phòng (tầng 1–2), không có token để chèn.
- Captcha kéo mảnh ghép (Shopee/TikTok): dịch vụ giải slider riêng có thật nhưng tỉ lệ thành công thấp hơn và đắt hơn hẳn loại checkbox; kéo tay vẫn là phương án chắc nhất.
- Mẫu code chạy test trên trang demo chính thức: `test-captcha-demo/test-recaptcha-v2-demo.py` và `test-hcaptcha-demo.py` (đã giao 10/12/2026). Chạy thật cần key của dịch vụ solver (trả phí) thay vào chỗ `YOUR_API_KEY_HERE`.

## 6. Tính chi phí và theo dõi sức khỏe

- **Tính tiền mỗi lần chạy:** proxy (theo GB/IP) + solver (theo lượt giải) + scraping API (theo lượt gọi) + tài khoản (nếu mua). Ghi tổng chi phí vào báo cáo.
- **Theo dõi sức khỏe theo từng trang/tài khoản/proxy:** tỉ lệ thành công, số lần bị chặn, thời gian trung bình/mục. Tài khoản hay proxy nào tỉ lệ thành công tụt dưới ngưỡng (vd < 50% trong 20 lần gần nhất) thì tự vô hiệu hóa, không dùng tiếp.
- **Điều kiện dừng:** vượt ngân sách của lần chạy, hoặc tỉ lệ thành công chung dưới ngưỡng, hoặc 3 tài khoản liên tiếp bị chặn — dừng và báo sếp, không cố chạy tiếp.

## 7. Luồng chạy chuẩn (từng trang)

1. Đọc hồ sơ trang (mục 1). Chưa có hồ sơ thì tạo mới từ lần chạy đầu và ghi lại kết quả kiểm chứng.
2. Chọn tầng bắt đầu theo `sensitivity` của trang.
3. Thu thập theo nhịp trong hồ sơ, ghi log từng mục.
4. Gặp chặn → leo thang theo mục 3 (tối đa 3 lần/mục).
5. Kiểm tra dữ liệu (đủ trường, đúng định dạng, không trùng), lưu snapshot có ngày lấy.
6. Báo cáo: bảng dữ liệu + nguồn + ngày lấy + tổng chi phí + tỉ lệ thành công + mục còn thiếu.

## 8. Tối ưu phòng thủ cho web của mình (đọc từ góc người làm web)

Mỗi tầng tấn công ở trên tương ứng với một lớp phòng thủ. Phòng thủ theo tầng, không dựa vào một lớp duy nhất; chặn ở tầng rẻ nhất trước khi tốn captcha.

- **Chống tầng 1 (HTTP + proxy):** giới hạn tốc độ theo IP và theo tài khoản (số request/phút/ngày), chặn IP datacenter, phát hiện nhịp đều như máy (request cách nhau đúng chu kỳ). Proxy dân cư khó chặn hẳn bằng IP nên phải kết hợp fingerprint và hành vi.
- **Chống tầng 2 (stealth browser):** kiểm tra fingerprint (WebGL, canvas, font, múi giờ, cờ `webdriver`), chấm điểm hành vi (chuột, cuộn, tốc độ thao tác), dùng Turnstile hoặc reCAPTCHA v3 để chấm điểm ẩn thay vì hiện câu đố với mọi người.
- **Chống tầng 3 (solver):** với hành động nhạy cảm (đăng nhập, thanh toán, đổi mật khẩu) thì dùng captcha khó tự giải (slider/puzzle) thay vì checkbox; chỉ hiện captcha khi điểm rủi ro thấp, người dùng thật không bị làm phiền; giới hạn số lần thử captcha sai.
- **Chống tầng 4 (xoay tài khoản):** giới hạn theo tài khoản (số lần gọi API/ngày), phát hiện nhiều tài khoản cùng fingerprint/IP, yêu cầu xác minh khi hành vi bất thường.
- **Chống lộ dữ liệu qua API nội bộ:** không trả số liệu nhạy cảm cho API công khai, phân quyền theo tài khoản, log và cảnh báo khi một tài khoản gọi dồn.
- **Tổng kết:** mục tiêu không phải chặn tuyệt đối (không chặn được tuyệt đối) mà là làm cho chi phí cào cao hơn giá trị dữ liệu lấy được — cào chậm, cào ít, cào đắt thì đối thủ tự bỏ.

## 9. Giới hạn — đọc trước khi dùng

- Số liệu chính xác sau đăng nhập vẫn cần phiên đăng nhập hợp lệ — bypass không biến số công khai làm tròn thành số chính xác.
- Captcha kéo mảnh ghép là loại khó tự giải nhất; solver cho loại này tỉ lệ thành công thấp và đắt.
- Mọi tầng đều tốn tiền thật (proxy, solver, scraping API, tài khoản) — tính chi phí trước mỗi lần chạy lớn.
- Vượt chặn để lấy dữ liệu có thể vi phạm điều khoản của trang đó; cân nhắc trước khi dùng ngoài mục đích học/test và phòng thủ cho web của mình.
