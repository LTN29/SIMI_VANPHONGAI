// Test giao diện: file âm thanh trong câu trả lời (vd mp3 công cụ đọc văn bản tạo ra) có nút "▶ Nghe" → trình phát ngay trong khung chat.
// File chỉ nạp khi bấm (đoạn chat dài không bị chậm); file không thuộc đoạn chat thì không đọc được.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { _electron: electron } = require('playwright');
const { check, finish, run, ROOT, SHOTS } = require('./helpers');

// 2 giây mp3 thật (ffmpeg) – không có ffmpeg thì ghép khung MPEG-2 Layer III 24 kHz im lặng
function makeMp3(file) {
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', file]); return; } catch { /* không có ffmpeg */ }
  const frame = Buffer.alloc(144, 0); frame[0] = 0xff; frame[1] = 0xf3; frame[2] = 0x64; frame[3] = 0xc4;
  fs.writeFileSync(file, Buffer.concat(Array.from({ length: 84 }, () => frame)));
}

run(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-ud-'));
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-out-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vpai-audio-'));
  const mp3 = path.join(work, 'outputs', 'ky-nang-ban-hang.mp3');
  fs.mkdirSync(path.dirname(mp3), { recursive: true }); makeMp3(mp3);
  const secret = path.join(work, 'khac.mp3'); makeMp3(secret);
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ outputDir, lobbyEnabled: false }));
  fs.mkdirSync(path.join(userData, 'chats'), { recursive: true });
  const id = 'kaudio1';
  fs.writeFileSync(path.join(userData, 'chats', id + '.json'), JSON.stringify({
    id, title: 'Đọc tài liệu thành mp3', project: '', model: '', effort: '', sandbox: 'workspace-write', agentId: null, codexThread: null,
    createdAt: Date.now() - 60000, updatedAt: Date.now() - 50000, mode: 'auto', cwd: work,
    messages: [
      { role: 'user', text: 'Chuyển file ky-nang-ban-hang.docx thành MP3 giọng nữ', attachments: [], ts: Date.now() - 60000 },
      { role: 'assistant', model: 'cx/gpt-6.1-sol', agentId: null, status: 'done', ts: Date.now() - 50000, ms: 28100,
        blocks: [{ kind: 'text', text: `Đã tạo file giọng đọc dài 0 phút 02 giây: ${mp3}` }],
        files: [{ path: mp3, name: path.basename(mp3), image: false }] },
    ],
  }));
  fs.mkdirSync(SHOTS, { recursive: true });
  const app = await electron.launch({ args: ['.', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'], cwd: ROOT, executablePath: require('electron'), env: { ...process.env, VPAI_USER_DATA: userData } });
  const win = await app.firstWindow();
  const errors = [];
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  win.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await win.waitForSelector('.welcome', { timeout: 20000 });
  await win.click('.sheet footer .linkbtn');
  await win.click('.viewtabs button[data-v="chat"]');
  await win.locator('.ch-item', { hasText: 'Đọc tài liệu thành mp3' }).first().click();
  await win.waitForSelector('.cmsg.bot .mfile.audio', { timeout: 15000 });
  check(await win.locator('.cmsg.bot .mfile.audio .fic').textContent() === 'MP3', 'thẻ file âm thanh ghi đuôi MP3');
  check(await win.locator('.cmsg.bot .mfile.audio audio').count() === 0, 'chưa nạp file trước khi bấm Nghe');
  await win.screenshot({ path: path.join(SHOTS, 'audio-01-card.png') });
  await win.click('.cmsg.bot .mfile.audio .aplay');
  await win.waitForSelector('.cmsg.bot .mfile.audio audio.aplayer', { timeout: 10000 });
  const info = await win.waitForFunction(() => {
    const a = document.querySelector('.cmsg.bot .mfile.audio audio');
    return a && a.readyState >= 1 && Number.isFinite(a.duration) && a.duration > 0 ? { src: a.src, duration: a.duration, controls: a.controls } : null;
  }, null, { timeout: 10000 }).then((h) => h.jsonValue());
  check(info.src.startsWith('blob:'), 'trình phát dùng blob (không lộ đường dẫn file ra trang)');
  check(info.controls, 'có nút phát / tua');
  check(Math.abs(info.duration - 2) < 0.6, `đọc đúng thời lượng (${info.duration.toFixed(2)} giây)`);
  await win.screenshot({ path: path.join(SHOTS, 'audio-02-player.png') });
  // file không thuộc đoạn chat nào → không cho đọc byte
  const denied = await win.evaluate((p) => window.vp.chat.audioBytes(p).then(() => 'ok', (e) => String(e.message || e)), secret);
  check(/Không được phép/.test(denied), 'file ngoài đoạn chat bị chặn');
  const notAudio = await win.evaluate((p) => window.vp.chat.audioBytes(p).then(() => 'ok', (e) => String(e.message || e)), path.join(userData, 'config.json'));
  check(/Không được phép/.test(notAudio), 'file không phải âm thanh bị chặn');
  await finish(app, errors.filter((e) => !/Failed to load resource/.test(e)));
});
