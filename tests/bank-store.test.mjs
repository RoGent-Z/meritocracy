import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadBankStore() {
  const code = fs.readFileSync(path.join(rootDir, 'public/shared/bank-store.js'), 'utf8');
  const ctx = { console, Math, Date, JSON, Object, Array, Number, String, Boolean, RegExp, Error, Promise };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'bank-store.js' });
  return ctx.YoujiBankStore;
}

test('youji-bank-v1 validates mixed types, preserves explicit units, and generates deterministic IDs', () => {
  const Store = loadBankStore();
  const sample = {
    schema: 'youji-bank-v1',
    meta: { key: 'mayuan', title: '马克思主义基本原理', shortTitle: '马原', palette: 'indigo', materialMode: 'concept', quizSize: 40 },
    questions: [
      { type: 'single', unitId: 'ch1', unit: '第一章 物质观', title: '物质的唯一特性是（）', options: { A: '运动', B: '客观实在性' }, answer: 'B' },
      { type: 'multi', unitId: 'ch1', unit: '第一章 物质观', title: '辩证法三大规律包括（）', options: { A: '对立统一', B: '量变质变', C: '否定之否定', D: '机械决定' }, answer: 'cba' },
      { type: 'judge', unitId: 'ch2', unit: '第二章 认识论', title: '实践是检验真理的唯一标准。', answer: '对' },
      { type: 'essay', unitId: 'ch2', unit: '第二章 认识论', title: '简述矛盾的普遍性与特殊性', answer: '矛盾存在于一切事物中。' },
    ],
  };
  const r1 = Store.validateAndNormalizeBank(sample);
  const r2 = Store.validateAndNormalizeBank(sample);
  assert.equal(r1.ok, true);
  assert.equal(r1.bank.key, 'mayuan');
  assert.equal(r1.bank.total, 4);
  assert.equal(r1.bank.questions[1].answer, 'ABC');
  assert.equal(r1.bank.questions[2].answer, 'A');
  assert.equal(r1.bank.questions[0].id, r2.bank.questions[0].id, 'Hash ID must be deterministic');
  assert.equal(r1.bank.units.length, 2);
});

test('youji-bank-v1 auto-groups by 50 when units omitted and guards reserved keys', () => {
  const Store = loadBankStore();
  const questions = Array.from({ length: 65 }, (_, i) => ({
    type: 'single',
    title: `Sentence ${i + 1} with ______ blank.`,
    options: ['alpha', 'beta', 'gamma', 'delta'],
    answer: 'B',
  }));
  const res = Store.validateAndNormalizeBank({ meta: { key: 'maogai', title: '测试课程' }, questions });
  assert.equal(res.ok, true);
  assert.equal(res.bank.key, 'custom-maogai');
  assert.equal(res.bank.units.length, 2);
  assert.equal(res.bank.units[0].total, 50);
  assert.equal(res.bank.units[1].total, 15);
  assert.equal(res.bank.questions[0].answerText, 'beta');
});

test('youji-bank-v1 rejects invalid questions cleanly and catches duplicate warnings', () => {
  const Store = loadBankStore();
  const bad = Store.validateAndNormalizeBank({
    questions: [
      { type: 'single', title: '选项不足', options: { A: '只有一项' }, answer: 'A' },
      { type: 'single', title: '答案越界', options: { A: '一', B: '二' }, answer: 'C' },
      { type: 'single', title: '单选多答案', options: { A: '一', B: '二' }, answer: 'AB' },
    ],
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 3);

  const dup = Store.validateAndNormalizeBank({
    questions: [
      { type: 'single', title: '重复题干', options: { A: '1', B: '2' }, answer: 'A' },
      { type: 'single', title: '重复题干', options: { A: '1', B: '2' }, answer: 'A' },
    ],
  });
  assert.equal(dup.ok, true);
  assert.ok(dup.warnings.some((w) => w.includes('疑似重复')));
});

test('custom WCAG theme derivation produces readable inks and dark mode tokens', () => {
  const Store = loadBankStore();
  const light = Store.deriveCustomTheme({ bg: '#f4f1ea', surface: '#ffffff', accent: '#2b437a' });
  assert.equal(light.checks.passText, true);
  assert.equal(light.checks.passAccentInk, true);
  assert.ok(Store.contrastRatio(light.dark.surface, light.dark.text) >= 10);
  assert.ok(Store.contrastRatio(light.dark.accent, light.dark.accentInk) >= 4.5);

  const badAccent = Store.deriveCustomTheme({ bg: '#ffffff', surface: '#ffffff', accent: '#fffaaa' });
  assert.equal(badAccent.light.accentInk, '#141210');
});

test('existing built-in maogai.json & english.json pass unified schema validation', () => {
  const Store = loadBankStore();
  const mg = JSON.parse(fs.readFileSync(path.join(rootDir, 'public/data/maogai.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(rootDir, 'public/data/english.json'), 'utf8'));
  const rMg = Store.validateAndNormalizeBank(mg, { allowReservedKey: true });
  const rEn = Store.validateAndNormalizeBank(en, { allowReservedKey: true });
  assert.equal(rMg.ok, true, rMg.errors.join('; '));
  assert.equal(rMg.bank.total, 1344);
  assert.equal(rEn.ok, true, rEn.errors.join('; '));
  assert.equal(rEn.bank.total, 475);
});
