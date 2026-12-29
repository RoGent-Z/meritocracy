import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, relPath), 'utf8'));
}

function loadGlobalBank(relPath, key) {
  const code = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(code, ctx);
  return ctx.window.EXAM_QUIZ_BANKS[key];
}

test('Maogai bank preserves all 1,344 source items without loss or duplication', () => {
  const raw = readJson('source/毛概题库.json');
  const built = readJson('public/data/maogai.json');
  const jsBank = loadGlobalBank('public/data/maogai.js', 'maogai');

  assert.equal(raw.length, 1344);
  assert.equal(built.total, 1344);
  assert.equal(built.questions.length, 1344);
  assert.deepEqual(JSON.parse(JSON.stringify(jsBank)), built);

  const ids = new Set(built.questions.map((q) => q.id));
  assert.equal(ids.size, 1344);

  const chapterTotal = built.chapters.reduce((sum, c) => sum + c.total, 0);
  assert.equal(chapterTotal, 1344);

  assert.deepEqual(built.typeCounts, {
    single: 586,
    multi: 399,
    judge: 293,
    fill: 40,
    essay: 26,
  });

  // Verify every single question matches raw title, options, and answer exactly
  built.questions.forEach((q, idx) => {
    const src = raw[idx];
    assert.equal(q.id, `mg-${String(idx).padStart(4, '0')}`);
    assert.equal(q.order, idx + 1);
    assert.equal(q.title, src.title.trim());
    assert.equal(q.optionCount, src.options.length);
    if (src.options.length > 0) {
      src.options.forEach((opt, oi) => {
        const letter = String.fromCharCode(65 + oi);
        assert.equal(q.options[letter], opt.trim());
      });
      const expected = src.answer.trim().toUpperCase().split('').sort().join('');
      assert.equal(q.answer, expected);
      for (const ch of q.answer) {
        assert.ok(ch in q.options, `Answer letter ${ch} missing from options at ${q.id}`);
      }
    } else {
      assert.equal(q.answer, src.answer.trim());
      if (q.type === 'fill') {
        assert.ok(Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length >= 1);
      }
    }
  });
});

test('Maogai includes 5-option single and multi-choice items with E selectable', () => {
  const built = readJson('public/data/maogai.json');
  const fiveOpts = built.questions.filter((q) => q.optionCount === 5);
  assert.equal(fiveOpts.length, 20);
  assert.ok(fiveOpts.some((q) => q.answer.includes('E')));
  fiveOpts.forEach((q) => assert.ok('E' in q.options));
});

test('English bank preserves all 475 source items with blanks, terms, and meanings', () => {
  const raw = readJson('source/英语课文词汇填空题库.json');
  const built = readJson('public/data/english.json');
  const jsBank = loadGlobalBank('public/data/english.js', 'english');

  assert.equal(raw.length, 475);
  assert.equal(built.total, 475);
  assert.equal(built.questions.length, 475);
  assert.deepEqual(JSON.parse(JSON.stringify(jsBank)), built);

  const ids = new Set(built.questions.map((q) => q.id));
  assert.equal(ids.size, 475);

  const groupTotal = built.groups.reduce((sum, g) => sum + g.total, 0);
  assert.equal(groupTotal, 475);
  assert.equal(built.groups.length, 10);

  built.questions.forEach((q, idx) => {
    const src = raw[idx];
    assert.equal(q.id, `en-${String(idx).padStart(4, '0')}`);
    assert.equal(q.title, src.title.trim());
    assert.ok(q.title.includes('______'), `Missing blank at ${q.id}`);
    assert.equal(q.optionCount, 4);
    assert.equal(q.answer, src.answer.trim().toUpperCase());
    assert.equal(q.answerText, q.options[q.answer]);
    assert.ok(q.term.length > 0, `Empty term at ${q.id}`);
    assert.ok(q.meaning.length > 0, `Empty meaning at ${q.id}`);
    assert.equal(q.explanation, src.explanation.trim());
  });
});
