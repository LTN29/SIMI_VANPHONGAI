// Đợt 3.1: việc nhẹ ("alo", "cảm ơn", hỏi ngắn) giao Trưởng phòng → trả lời luôn bằng 1 lần gọi, không lập kế hoạch / chia việc / kiểm tra.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { runTask, isLightTask } = require('../src/orchestrator');
const { DEFAULT_CONFIG } = require('../src/store');

test('nhận diện việc nhẹ / việc thật', () => {
  for (const t of ['alo', 'Chào em', 'cảm ơn nhé', 'ok', 'Em là ai?', 'Hôm nay mấy giờ họp?']) assert.equal(isLightTask({ text: t }), true, t);
  for (const t of ['Soạn báo cáo tháng 10', 'So sánh giá 3 nhà cung cấp?', 'Lập kế hoạch Tết', 'alo\nviết giúp anh bài đăng', 'Tính tổng doanh thu?',
    'ok, soạn giúp anh báo cáo tháng 10', 'Chào em, lập giúp anh kế hoạch Tết', 'cảm ơn, giờ làm tiếp phần chi phí']) assert.equal(isLightTask({ text: t }), false, t);
  for (const t of ['ok em', 'Chào cả nhà!', 'cảm ơn nhé']) assert.equal(isLightTask({ text: t }), true, t);
  assert.equal(isLightTask({ text: 'alo', fileName: 'bao-cao.xlsx' }), false, 'đã chọn file kết quả → việc thật');
});

test('"alo" giao Trưởng phòng: 1 lần gọi, không lập kế hoạch, không kiểm tra', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-orch-light-'));
  const config = structuredClone(DEFAULT_CONFIG);
  const events = [];
  const r = await runTask({ id: 't-alo', title: 'alo', text: 'alo', targetId: 'truong_phong' }, {
    config, signal: new AbortController().signal, getSecret: () => '', workDir: out, outputDir: out, simSpeed: 0.02, emit: (e) => events.push(e),
  });
  assert.ok(r.content && r.content.length > 0);
  assert.ok(!events.some((e) => e.type === 'say' && e.kind === 'plan'), 'không lập kế hoạch');
  assert.ok(!events.some((e) => e.type === 'say' && e.kind === 'review'), 'không kiểm tra');
  assert.equal(events.filter((e) => e.type === 'agent' && e.state === 'working').length, 1, 'chỉ 1 lần gọi model');
});
