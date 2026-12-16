// Yêu cầu ảnh rõ ràng: lượt đó suy nghĩ "low" (model chỉ cần gọi image_generate) khi người dùng chưa tự chọn mức suy nghĩ;
// lượt sau không phải việc ảnh thì trả lại mức mặc định (turn/start của Codex giữ mức cho các lượt sau).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-img-effort-'));
process.env.CODEX_HOME = home;
fs.writeFileSync(path.join(home, 'ltn-model-catalog.json'), JSON.stringify({ models: [
  { slug: 'cc/claude-opus-5-5', default_reasoning_level: 'medium', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }] },
  { slug: 'cx/gpt-6.1-sol', default_reasoning_level: null, supported_reasoning_levels: [] },
] }));
const { isImageAsk, turnEffort } = require('../src/chat');

test('nhận diện yêu cầu ảnh rõ ràng', () => {
  for (const s of ['Tạo ảnh banner Tết cho cửa hàng', 'vẽ hình con mèo đeo kính', 'Đổi màu thân máy sang đỏ trong ảnh này', 'thiết kế poster khai trương có chữ "GIẢM 30%"', 'tách nền ảnh sản phẩm này'])
    assert.equal(isImageAsk(s), true, s);
  assert.equal(isImageAsk('đổi màu thân máy sang đỏ, phần đen thành trắng', [{ image: true }]), true, 'kèm ảnh + đổi màu');
  for (const s of ['Soạn báo cáo tháng 10 có hình minh hoạ', 'tạo file excel danh sách ảnh sản phẩm', 'so sánh 2 ảnh này', 'alo', 'tạo video quảng cáo từ ảnh này', 'đổi màu chữ trong file word'])
    assert.equal(isImageAsk(s), false, s);
  assert.equal(isImageAsk('sửa lại đoạn văn này'), false, 'sửa chữ, không kèm ảnh');
});

test('lượt ảnh: low khi chưa chọn mức + mặc định cao hơn low + model có low; lượt sau trả lại mặc định', () => {
  const t = {};
  const a = turnEffort(t, null, 'cc/claude-opus-5-5', 'Tạo ảnh banner Tết', []);
  assert.deepEqual(a, { effort: 'low', light: true });
  t.lightEffort = a.light;
  assert.deepEqual(turnEffort(t, null, 'cc/claude-opus-5-5', 'viết giúp anh email cảm ơn khách', []), { effort: 'medium', light: false }, 'đặt lại mặc định');
  t.lightEffort = false;
  assert.deepEqual(turnEffort(t, null, 'cc/claude-opus-5-5', 'viết giúp anh email', []), { effort: null, light: false }, 'bình thường không đụng');
  assert.deepEqual(turnEffort({}, 'high', 'cc/claude-opus-5-5', 'Tạo ảnh banner Tết', []), { effort: 'high', light: false }, 'người dùng tự chọn mức → giữ');
  assert.deepEqual(turnEffort({}, null, 'cx/gpt-6.1-sol', 'Tạo ảnh banner Tết', []), { effort: null, light: false }, 'model không khai mức low → không đổi');
});

test('cấu hình chung đã thấp (model_reasoning_effort = "none") → không nâng lên low', () => {
  fs.writeFileSync(path.join(home, 'config.toml'), 'model_reasoning_effort = "none"\n');
  try {
    assert.deepEqual(turnEffort({}, null, 'cc/claude-opus-5-5', 'Tạo ảnh banner Tết', []), { effort: null, light: false });
  } finally { fs.unlinkSync(path.join(home, 'config.toml')); }
});
