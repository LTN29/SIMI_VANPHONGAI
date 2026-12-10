// Lệnh cài Claude trên Windows: bộ cài PowerShell chính thức (PowerShell 5.1 không hiểu "&&" của lệnh CMD cũ),
// cài xong tự thêm %USERPROFILE%\.local\bin vào PATH để gõ "claude" được ngay.
const test = require('node:test');
const assert = require('node:assert/strict');

test('Windows: cài Claude bằng PowerShell, có thêm .local\\bin vào PATH, không có "&&"', () => {
  const real = process.platform;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    for (const k of Object.keys(require.cache)) if (/src[\\/](accounts|sys|simi)\.js$/.test(k)) delete require.cache[k];
    const a = require('../src/accounts');
    const cmd = a.commandText('claude-install');
    assert.equal(a.commandShell('claude-install'), 'powershell');
    assert.match(cmd, /^irm https:\/\/claude\.ai\/install\.ps1 \| iex;/);
    assert.doesNotMatch(cmd, /&&/);
    assert.match(cmd, /\$env:USERPROFILE\\\.local\\bin/);
    assert.match(cmd, /SetEnvironmentVariable\('Path'/);
    assert.match(cmd, /"\$u"\.TrimEnd/);
    assert.match(cmd, /claude --version$/);
    // install.cmd của Antigravity tự chặn khi dòng lệnh cmd.exe có & | ; → dùng install.ps1 trong PowerShell
    const agy = a.commandText('antigravity-install');
    assert.equal(a.commandShell('antigravity-install'), 'powershell');
    assert.match(agy, /^irm https:\/\/antigravity\.google\/cli\/install\.ps1 \| iex;/);
    assert.match(agy, /\$env:LOCALAPPDATA\\agy\\bin/);
    assert.match(agy, /agy --version$/);
    assert.doesNotMatch(agy, /&&|install\.cmd/);
    assert.equal(a.commandShell('codex-login'), 'cmd');
  } finally {
    Object.defineProperty(process, 'platform', { value: real });
    for (const k of Object.keys(require.cache)) if (/src[\\/](accounts|sys|simi)\.js$/.test(k)) delete require.cache[k];
  }
});

test('Mac: lệnh cài Claude / Antigravity giữ nguyên install.sh', () => {
  const real = process.platform;
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  try {
    for (const k of Object.keys(require.cache)) if (/src[\\/](accounts|sys|simi)\.js$/.test(k)) delete require.cache[k];
    const a = require('../src/accounts');
    assert.equal(a.commandText('claude-install'), 'curl -fsSL https://claude.ai/install.sh | bash');
    assert.equal(a.commandShell('claude-install'), 'terminal');
    assert.equal(a.commandText('antigravity-install'), 'curl -fsSL https://antigravity.google/cli/install.sh | bash');
  } finally {
    Object.defineProperty(process, 'platform', { value: real });
    for (const k of Object.keys(require.cache)) if (/src[\\/](accounts|sys|simi)\.js$/.test(k)) delete require.cache[k];
  }
});
