import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

function read(rel) {
  return fs.readFileSync(path.join(publicDir, rel), 'utf8');
}

test('single-site index and legacy redirect pages use only relative local asset references', () => {
  const pages = ['index.html', 'maogai/index.html', 'english/index.html'];
  for (const page of pages) {
    const html = read(page);
    const dir = path.dirname(path.join(publicDir, page));
    assert.ok(!/https?:\/\/(fonts\.googleapis|cdn\.|unpkg\.|cdnjs\.)/i.test(html), `External CDN found in ${page}`);

    const attrRegex = /(?:href|src)="([^"]+)"/g;
    let m;
    while ((m = attrRegex.exec(html)) !== null) {
      const ref = m[1];
      if (/^(https?:|mailto:|data:|#)/i.test(ref)) continue;
      assert.ok(!ref.startsWith('/'), `Root-absolute path "${ref}" in ${page} breaks GitHub Pages subpath`);
      const target = path.resolve(dir, ref.split('?')[0].split('#')[0]);
      assert.ok(fs.existsSync(target), `Missing local asset "${ref}" referenced from ${page}`);
    }
  }
});

test('all browser JS scripts parse without syntax errors', () => {
  const scripts = [
    'shared/quiz-core.js',
    'shared/bank-store.js',
    'shared/icons.js',
    'shared/shell.js',
    'data/maogai.js',
    'data/english.js',
    'apps/custom-bank.js',
    'apps/home.js',
    'apps/maogai.js',
    'apps/english.js',
  ];
  for (const rel of scripts) {
    const code = read(rel);
    assert.doesNotThrow(() => new vm.Script(code, { filename: rel }), `Syntax error in ${rel}`);
  }
});

test('Maogai and English modules are strictly minimal (3 tabs), isolated, and support PC mouse controls', () => {
  const mg = read('apps/maogai.js');
  const en = read('apps/english.js');

  assert.ok(mg.includes("var BANK_KEY = 'maogai';"));
  assert.ok(!mg.includes("'english'"));
  assert.ok(en.includes("var BANK_KEY = 'english';"));
  assert.ok(!en.includes("'maogai'"));
  assert.ok(mg.includes("window.ExamQuizModules['maogai']"));
  assert.ok(en.includes("window.ExamQuizModules['english']"));

  // Wheel navigation & cleanup
  assert.ok(mg.includes("window.addEventListener('wheel', onWheel"));
  assert.ok(mg.includes("window.removeEventListener('wheel', onWheel)"));
  assert.ok(en.includes("window.addEventListener('wheel', onWheel"));
  assert.ok(en.includes("window.removeEventListener('wheel', onWheel)"));

  // Right-click confirm for Maogai multi-choice
  assert.ok(mg.includes("addEventListener('contextmenu', onContextMenu)"));
  assert.ok(mg.includes("removeEventListener('contextmenu', onContextMenu)"));

  // Unwanted legacy tabs, rule strip, and noisy card badges removed
  for (const forbidden of ['收藏夹', '简答背诵', '词汇卡', '拼写默写', '标准模拟卷', '答题历史', 'rule-strip', '抽题权重', 'PC 操作', 'weight-chip', 'weight-delta', '滚轮切题', '右键确认', '每轮 \' + QUIZ_SIZE + \' 题']) {
    assert.ok(!mg.includes(forbidden), `Unexpected legacy feature "${forbidden}" in maogai.js`);
    assert.ok(!en.includes(forbidden), `Unexpected legacy feature "${forbidden}" in english.js`);
  }
  assert.ok(mg.includes('分题型统计') && mg.includes('加权推测得分') && mg.includes('q.chapter'));
  assert.ok(en.includes('题型统计') && en.includes('加权推测得分') && en.includes('q.group'));
});

test('single-site index contains both bank switcher tabs, loads both modules, and pins ?v= to package version', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
  const html = read('index.html');
  assert.ok(html.includes('data-bank-tab="home"'));
  assert.ok(html.includes('data-bank-tab="maogai"'));
  assert.ok(html.includes('data-bank-tab="english"'));
  assert.ok(html.includes(`./apps/home.js?v=${pkg.version}`));
  assert.ok(html.includes(`./apps/home.css?v=${pkg.version}`));
  assert.ok(html.includes(`./apps/maogai.js?v=${pkg.version}`));
  assert.ok(html.includes(`./apps/english.js?v=${pkg.version}`));
  assert.ok(html.includes(`./shared/shell.js?v=${pkg.version}`));
  assert.ok(html.includes(`./shared/tokens.css?v=${pkg.version}`));
  assert.ok(html.includes(`./shared/quiz-core.js?v=${pkg.version}`));
  assert.ok(html.includes(`./shared/bank-store.js?v=${pkg.version}`));
  assert.ok(html.includes(`./apps/custom-bank.js?v=${pkg.version}`));
});
