// Trang trí Giáng sinh tự bật trong tháng 12 (tới hết 1/1); dùng chung cài đặt «Trang trí lễ hội» với Tết: Luôn bật / Tắt thắng ngày.
// Góc xoay chuẩn: kéo xoay xong camera về 0°, 45° hoặc 90° (góc lẻ làm căn phòng trông méo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { xmasOn } from '../src/office3d/xmas.js';

test('tự động: bật từ 1/12 tới hết 1/1, còn lại tắt', () => {
  assert.equal(xmasOn('auto', new Date(2026, 11, 1)), true);
  assert.equal(xmasOn(undefined, new Date(2026, 11, 25)), true);
  assert.equal(xmasOn('auto', new Date(2027, 0, 1)), true);
  assert.equal(xmasOn('auto', new Date(2027, 0, 2)), false);
  assert.equal(xmasOn('auto', new Date(2026, 10, 30)), false);
});
test('Luôn bật / Tắt thắng ngày', () => {
  assert.equal(xmasOn('on', new Date(2026, 6, 1)), true);
  assert.equal(xmasOn('off', new Date(2026, 11, 24)), false);
});
test('Sảnh và Văn phòng: góc mặc định 45°, xoay xong về góc chuẩn', () => {
  for (const f of ['lobby3d.js', 'office3d.js']) {
    const src = readFileSync(new URL(`../src/office3d/${f}`, import.meta.url), 'utf8');
    assert.match(src, /const ISO_AZ = Math\.PI \/ 4;/, f);
    assert.match(src, /snapAz\(this\.goal\.az\)/, f);
    assert.doesNotMatch(src, /az: 0\.72/, f);
  }
});
