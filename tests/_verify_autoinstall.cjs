// 直接运行前端下载逻辑，不启动安装助手、访问网盘或发送统计。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const start = source.indexOf('/* ---------- 下载方式 ---------- */');
const end = source.indexOf('/* ---------- 渲染：主卡片');
assert.ok(start >= 0 && end > start, '找不到前端下载逻辑');
const script = new vm.Script(source.slice(start, end));
const direct = 'https://example.org/demo.zip';
const cloud = 'https://example.org/cloud';

function download(downloadMode, overrides = {}, blocked = false) {
  const opened = [], logged = [], copied = [], notices = [];
  const env = {
    URL, siteConfig: {}, files: [{ name: '示例', installType: 'parts', installUrl: direct, link: cloud, pwd: 1, ...overrides }],
    window: {
      isSecureContext: true, addEventListener() {},
      open(url) { opened.push(url); return blocked ? null : {}; }
    },
    localStorage: { getItem: () => JSON.stringify({ downloadMode }) },
    navigator: { clipboard: { writeText: async value => { copied.push(value); } } },
    logDownload: index => logged.push(index), toast: msg => notices.push(msg)
  };
  script.runInNewContext(env);
  const label = env.getDownloadLabel(env.files[0]);
  env.window.handleModDownload(0);
  env.window.handleModDownload(0);
  return { opened, logged, copied, notices, label };
}

test('默认、直链和旧版自动安装设置只打开一次直链', () => {
  for (const mode of [undefined, 'direct', 'auto']) {
    const result = download(mode);
    assert.equal(result.label, '直链下载');
    assert.deepEqual(result.opened, [direct]);
    assert.deepEqual(result.logged, [0]);
    assert.deepEqual(result.copied, []);
  }
});

test('蓝奏云及旧版手动下载只对标注的资源复制提取码', () => {
  for (const mode of ['lanzou', 'manual']) {
    const result = download(mode);
    assert.equal(result.label, '蓝奏云下载');
    assert.deepEqual(result.opened, [cloud]);
    assert.deepEqual(result.copied, ['afs']);
    assert.deepEqual(download(mode, { pwd: 0 }).copied, []);
  }
});

test('缺少直链时使用蓝奏云，弹窗被拦截时不计下载次数', () => {
  const fallback = download('direct', { installUrl: '' });
  assert.equal(fallback.label, '蓝奏云下载');
  assert.deepEqual(fallback.opened, [cloud]);
  assert.deepEqual(fallback.copied, ['afs']);
  assert.deepEqual(download('direct', {}, true).logged, []);
});
