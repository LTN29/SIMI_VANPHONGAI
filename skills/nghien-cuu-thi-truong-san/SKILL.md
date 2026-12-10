---
name: nghien-cuu-thi-truong-san
description: Nghiên cứu thị trường trên Shopee và TikTok Shop – lấy số bán (lũy kế, ~30 ngày), giá, đánh giá, tồn kho của từng sản phẩm trong shop đối thủ bằng Trình duyệt SIMI đã đăng nhập, rồi tính doanh thu ước tính, xếp hạng SKU và xuất Excel/báo cáo. Dùng khi sếp gửi link shop Shopee/TikTok Shop, hỏi "shop này bán được bao nhiêu", so sánh đối thủ, theo dõi doanh số theo tháng.
---

# Nghiên cứu thị trường Shopee & TikTok Shop

Cách làm đã chạy thật ngày 03/12/2026: **Bravio 30/31 SP, không bị chặn** (nghỉ 4–7 giây/SP); **UNIQ Official 12/15 SP** rồi bị chặn (nghỉ 2–4 giây/SP – quá nhanh).

> Phiên bản 1.2 (10/12/2026): thêm mục 6 thang trình duyệt (web_fetch → Playwright → Camofox) để đọc trang công khai; ScrapingBee (mục 5) lùi thành dự phòng sau thang trình duyệt. Các mục 0–4 và script giữ nguyên.

## 0. Nguyên tắc an toàn (đọc trước)

- **Chỉ dùng Trình duyệt SIMI** (tab shopee.vn đã đăng nhập) cho API nội bộ. Không gọi API nội bộ từ PowerShell/curl/web_fetch: API cần phiên đăng nhập, Shopee trả 403 hoặc lỗi `90309999`. web_fetch chỉ dùng để đọc trang công khai (mục 6).
- **Tốc độ: nghỉ 4–7 giây giữa 2 sản phẩm.** Không chạy song song nhiều tab. Nghỉ 1–2 phút giữa 2 shop.
- **Gặp lỗi `90309999` hoặc trang `/verify/captcha` / `/verify/traffic`:** DỪNG NGAY. Nhờ sếp tự kéo captcha trong khung trình duyệt; không tự giải, không thử lại liên tục. Sau khi sếp báo xong thì chạy tiếp (script tự bỏ qua SP đã lấy).
- Không bấm sắp xếp "Bán chạy"/"Top Sales" hàng loạt (dễ kích hoạt captcha `crawler_item`).
- Tài khoản ltn1029 là tài khoản chính → khuyên sếp dùng tài khoản phụ nếu quét nhiều shop.
- Dữ liệu chỉ dùng nội bộ để nghiên cứu, không công bố/bán lại.

## 1. Shopee – quy trình chuẩn

### Bước 1. Mở shop, lấy shopid
- Link dài có affiliate (`?affiliate_id=...&utm_...`) → bỏ hết phần sau dấu `?`, chỉ giữ `https://shopee.vn/<tên-shop>`.
- `browser_open` link shop. Shopid nằm trong link sản phẩm: `...-i.<shopid>.<itemid>`.

### Bước 2. Liệt kê toàn bộ sản phẩm
- Shop ít SP (≤ ~60): ở trang shop, `browser_act` cuộn xuống cuối 2 lần (chờ 2–3 giây mỗi lần) là hiện đủ.
- Shop nhiều SP: mở `https://shopee.vn/shop/<shopid>/search` → cuộn hết trang → sang trang kế (`?page=1`, `?page=2`…). Chỉ cần **top 30–50 SP** nếu shop rất lớn (thường chiếm 80–90% doanh thu).
- Đếm số SP hiển thị ở đầu trang shop ("Products: 31") để biết đã đủ chưa.

### Bước 3. Thu thập số liệu
Dán nội dung `scripts/shopee_collect.js` vào `browser_js` (1 lần cho mỗi tab), rồi gọi:

```js
// Lấy itemid từ trang đang mở và thu thập (tự nghỉ 4–7s, tự dừng khi bị chặn)
return await shopeeCollect({ shopid: 1765704481 });
```

- Kết quả trả về `{done, total, stop, rows}`. Nếu `stop` khác `null` → bị chặn → làm theo mục 0.
- Chạy lại cùng lệnh để tiếp tục; dữ liệu cũ giữ trong `localStorage` (khóa `shopee_collect_<shopid>`).
- `browser_js` có timeout: đặt `timeout_ms` = số SP × 7000 + 20000 (tối đa ~240000 → chia đợt bằng `limit: 30`).
- Xem dữ liệu đã có: `return shopeeDump(1765704481)`.

### Bước 4. Ý nghĩa các trường (API `/api/v4/item/get`)
| Trường | Ý nghĩa |
|---|---|
| `historical_sold` | Đã bán lũy kế từ khi đăng SP |
| `sold` | Bán ~30 ngày gần nhất (Shopee tự tính, **không phải tháng dương lịch**) |
| `price_min` / `price_max` | Giá hiện tại, **chia 100.000** ra VND |
| `item_rating.rating_count[0]` | Tổng số đánh giá |
| `item_rating.rating_star` | Điểm sao |
| `stock` | Tồn kho đang hiển thị |

Trang shop chỉ hiện số làm tròn ("6k+ sold") → luôn lấy qua API để có số chính xác.

### Bước 5. Tính toán & báo cáo
- **Doanh thu 30 ngày ước tính = sold × price_min** (cận dưới; chưa trừ voucher, SP nhiều phân loại có thể bán ở giá cao hơn). Có thể ghi thêm cận trên = sold × price_max.
- **Doanh số đúng tháng:** lưu `historical_sold` vào ngày 1 mỗi tháng → tháng N = lũy kế đầu tháng N+1 − đầu tháng N. Lưu file `snapshot_<shop>_<YYYY-MM-DD>.json`.
- Không ước tính doanh số từ số đánh giá (lệch 2,3–3,8 lần).
- Xuất Excel bằng `document_create` (.xlsx), sắp xếp theo doanh thu 30 ngày giảm dần, dòng TỔNG cuối bảng, ghi chú ngày lấy + SP còn thiếu.
- Cột chuẩn: Item ID | Tên SP | Đã bán lũy kế | Bán ~30 ngày | Giá min | Giá max | Số đánh giá | Sao | Tồn kho | Doanh thu 30 ngày ước tính.
- Nhận xét cần có: SP gánh doanh thu (% tổng), nhóm giá kéo đơn vs nhóm giá cao, tồn kho bất thường (tồn/bán tháng > 12), SP hết hàng, so sánh với shop đối thủ đã lấy trước đó, ảnh hưởng mùa sale (9.9, 10.10, 11.11, 12.12…).

## 2. TikTok Shop

Kết quả chạy thử 03/12/2026:
- **Tự đọc trên TikTok:** `shop.tiktok.com/vn` hiện captcha kéo mảnh ghép rồi chuyển sang trang đăng nhập bằng QR. Không có tài khoản TikTok đăng nhập trong Trình duyệt SIMI thì không đọc được.
- **FastMoss (fastmoss.com/vi) chưa đăng nhập:** vẫn xem được tổng quan shop, nhưng danh sách sản phẩm chỉ hiện top 5 (phải đăng ký mới mở hết).

### Hướng A – FastMoss (đã kiểm chứng, nên dùng)
1. Mở `https://www.fastmoss.com/vi/shop-marketing/search?words=<tên shop>&region=VN`.
2. Lấy bảng kết quả bằng `browser_js`: đọc `thead th` và `tbody tr` (chờ khoảng 1,5 giây cho bảng tải xong). Các cột gồm: bán 7 ngày, doanh thu 7 ngày, tổng lượt bán, tổng doanh thu, số SP đang bán, số người bán hộ (affiliate).
3. Mở link `/vi/shop-marketing/detail/<id>`, cuộn xuống cuối trang rồi `browser_read`. Trang này có xếp hạng, số phiên LIVE, số video, số người sáng tạo, top SP 28 ngày, danh sách KOC.
4. **Cẩn thận số liệu:** cùng một shop mà trang tìm kiếm và trang chi tiết có thể lệch nhau (tổng doanh thu, số SP). Luôn ghi rõ nguồn + ngày cập nhật, và coi đây là ước tính.
5. Muốn xem hết sản phẩm, doanh số theo ngày, livestream, video: đăng ký FastMoss (sếp tự đăng ký/đăng nhập trong khung trình duyệt) hoặc mua gói trả phí. Kalodata, EchoTik, Metric.vn cũng là các lựa chọn tương đương.

### Hướng B – Tự đọc trên TikTok Shop (cần sếp đăng nhập TikTok)
1. Sếp đăng nhập TikTok trong Trình duyệt SIMI (quét QR) và tự qua captcha.
2. Mở trang SP, đọc "Đã bán X" (số lũy kế, có thể bị làm tròn), giá và số đánh giá. Nghỉ ít nhất 5 giây giữa các SP; gặp captcha thì dừng.
3. TikTok không có sẵn số bán 30 ngày, nên phải chụp số lũy kế định kỳ rồi trừ nhau.

### Mốc TikTok đã có (theo FastMoss, cập nhật 23/11/2026)
| Shop TikTok | ID FastMoss | Bán 7 ngày | DT 7 ngày | Tổng lượt bán | Tổng DT | SP đang bán | Affiliate |
|---|---|---|---|---|---|---|---|
| UNIQ Vietnam | 7495406272087754945 | 369 | 319,86 tr | 47,70k | 71,20 tỷ | 50 | 2.229 |
| Bravio Vietnam | 7494472957763356507 | 358 | 102,34 tr | 10,39k | 3,60 tỷ | 22 | 861 |

## 3. Quy trình cho đợt nghiên cứu nhiều shop

1. Hỏi sếp mục tiêu (thị phần, khoảng giá, SP bán chạy, xu hướng) và danh sách shop.
2. Chạy từng shop theo mục 1/2, mỗi shop 1 file `<San>_<TenShop>.xlsx` trong thư mục làm việc.
3. Tổng hợp file `Tong_hop_doi_thu_<YYYY-MM>.xlsx`: mỗi shop 1 dòng (số SP, bán 30 ngày, doanh thu ước tính, SP chủ lực, giá trung bình) + sheet top SKU toàn ngành.
4. Báo cáo ngắn trong chat: bảng xếp hạng shop, 3–5 nhận xét, rủi ro số liệu, bước tiếp theo.

## 4. Mốc tham chiếu đã có (03/12/2026)

| Shop | shopid | SP lấy được | Bán ~30 ngày | DT 30 ngày ước tính |
|---|---|---|---|---|
| UNIQ Official | 240713286 | 12/15 | 14.765 | ~33,2 tỷ |
| Bravio | 1765704481 | 30/31 | 5.158 | ~2,08 tỷ |

Shopid khác đã biết: UNIQ by SimiGO 280494219, CRENOT Official 373509318, Dodoto 879757530, Masuto 209360619, PerySmith 1059744737, Kärcher 45544299, Ecovacs 752342657, Ulike 1102922100, Lixibox/Halio 88052476, Kitimop 76219330, Parroti 205948917, Rowanto 920326408.

## 5. Hướng C – ScrapingBee (dự phòng, trả phí, chỉ trang công khai)

Kết quả kiểm chứng 10/12/2026, từ bài ScrapingBee anh gửi và bảng giá công khai của hãng:

- ScrapingBee là API scraping trả phí: tự render JS, xoay IP dân cư, có tham số giải reCAPTCHA v2 (`solve_recaptcha`), phát hiện v3 (`detect_recaptcha`), chạy kịch bản JS (`js_scenario`), và có thể truyền cookie phiên.
- Giá (kiểm chứng tháng 11/2026, kiểm tra lại trên trang giá của hãng trước khi mua): dùng thử 1.000 credits miễn phí, không cần thẻ; gói Hobby 19 USD/tháng = 75.000 credits; Freelance 49 USD/tháng = 250.000 credits. Tính theo credits: trang thường 1 credit, render JS 5 credits (mặc định bật), premium proxy + JS 25 credits, stealth + JS 75 credits. Credits hết hạn theo tháng, không cộng dồn.
- **Giới hạn quan trọng:**
  - Captcha của Shopee là dạng kéo mảnh ghép (slider), KHÔNG phải reCAPTCHA/hCaptcha — nên tính năng giải reCAPTCHA của ScrapingBee không giải trực tiếp captcha Shopee. Gặp `/verify/captcha` vẫn dừng và nhờ sếp tự kéo như mục 0.
  - Số bán chính xác lấy từ API nội bộ `/api/v4/item/get`, vốn cần phiên đăng nhập của sếp. ScrapingBee có hỗ trợ truyền cookie phiên, nhưng **không truyền cookie đăng nhập Shopee của sếp cho bên thứ ba** khi chưa được sếp đồng ý rõ — cookie đó đăng nhập được tài khoản của sếp.
  - Vì vậy ScrapingBee KHÔNG thay được tuyến trong tab đã đăng nhập (mục 1). Nó chỉ là dự phòng cho **trang công khai không cần đăng nhập** (ví dụ đọc trang shop công khai, trang FastMoss khi bị chặn IP) — và chỉ dùng sau khi thang trình duyệt ở mục 6 đều không đọc được.
- **Khi nào dùng:** chỉ khi thang trình duyệt ở mục 6 đều không đọc được trang công khai mà cần gấp; bắt đầu bằng 1.000 credits miễn phí, không mua gói trước khi thử. Ghi rõ nguồn là ScrapingBee + ngày lấy trong báo cáo.
- **Camofox (đang triển khai trong SIMI AI, Gateway v3, VanPhongAI 0.9.69):** trình duyệt stealth chạy trên server, giả mạo fingerprint ở tầng trình duyệt nên ít kích hoạt captcha hơn — đây là bước 3 trong thang trình duyệt ở mục 6, là hướng chính để đọc trang công khai khi bị chặn, chứ không phải ScrapingBee.

## 6. Đọc trang công khai bằng thang trình duyệt (web_fetch → Playwright → Camofox)

Dùng khi cần đọc trang KHÔNG cần đăng nhập: trang shop công khai, trang sản phẩm (giá hiển thị, số đánh giá, số bán làm tròn), trang FastMoss, trang TikTok công khai. Số liệu ở đây chỉ là số hiển thị (thường làm tròn, vd "6k+ sold") — số bán chính xác vẫn chỉ lấy qua API nội bộ ở mục 1.

Thang leo dần — dùng tool nhẹ nhất làm được việc, chỉ leo khi tool dưới không đọc được:

1. **web_fetch** — đọc nhanh trang tĩnh/ít JS. Không chạy JS nhiều, không đăng nhập, không bấm/cuộn.
2. **Playwright** — trình duyệt thật: mở trang, cuộn, bấm, điền form, chạy JS. Dùng khi web_fetch trả rỗng/lỗi hoặc trang cần tương tác.
3. **Camofox** — trình duyệt stealth chạy trên server (VanPhongAI 0.9.69, qua Gateway). Dùng khi Playwright bị chặn bot (Cloudflare, "unusual traffic", 403). Tool: `camofox_create_tab`, `camofox_navigate`, `camofox_snapshot`, `camofox_scroll`, `camofox_evaluate`, `camofox_close_tab`. Nhớ đóng tab khi xong (`camofox_close_tab`) để khỏi nặng server.
4. **ScrapingBee (mục 5)** — chỉ khi cả 3 tool trên đều không đọc được trang công khai mà cần gấp.

Nguyên tắc khi leo thang:
- Gặp captcha (`/verify/captcha`, kéo mảnh ghép) hoặc 403 liên tục: DỪNG như mục 0, nhờ sếp tự qua — không tự giải, không đổi tool để lách.
- Không quét hàng loạt trang công khai liên tục; đọc từng trang, nghỉ vài giây giữa các trang.
- Ghi rõ nguồn + ngày lấy; số bán trên trang công khai thường làm tròn nên chỉ dùng để tham khảo, không thay số API ở mục 1.
