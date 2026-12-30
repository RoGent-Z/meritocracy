import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const corePath = path.resolve(__dirname, '..', 'public', 'shared', 'quiz-core.js');
const ctx = { globalThis: {} };
ctx.window = ctx.globalThis;
vm.runInNewContext(fs.readFileSync(corePath, 'utf8'), ctx, { filename: 'quiz-core.js' });
const Core = ctx.globalThis.QuizCore;

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('single, judge, and multi-choice (including ABCDE) grading rules', () => {
  const single = { id: '1', type: 'single', answer: 'B' };
  assert.equal(Core.gradeQuestion(single, 'b').isCorrect, true);
  assert.equal(Core.gradeQuestion(single, 'A').isCorrect, false);

  const judge = { id: '2', type: 'judge', answer: 'A' };
  assert.equal(Core.gradeQuestion(judge, 'A').isCorrect, true);
  assert.equal(Core.gradeQuestion(judge, 'B').isCorrect, false);

  const multi = { id: '3', type: 'multi', answer: 'BCDE' };
  assert.equal(Core.gradeQuestion(multi, 'EDBC').isCorrect, true);
  assert.equal(Core.gradeQuestion(multi, ['e', 'b', 'd', 'c']).isCorrect, true);
  assert.equal(Core.gradeQuestion(multi, 'BCD').isCorrect, false);
  assert.equal(Core.gradeQuestion(multi, 'ABCDE').isCorrect, false);
  assert.equal(Core.gradeQuestion(multi, '').isCorrect, false);
});

test('exact probability rule: unpracticed=1p, first wrong=6p (once, highest priority), right*0.9, wrong*1.1 capped at 6p', () => {
  const storage = makeMemoryStorage();
  const s = Core.loadStore('maogai', storage);

  // Unpracticed -> 1p
  assert.equal(Core.computeQuestionWeight(null), 1);

  // Correct first: 1 -> 0.9 -> 0.81 (boost still NOT used!)
  Core.recordAnswer(s, 'q1', true, 100);
  assert.equal(s.stats.q1.weight, 0.9);
  assert.equal(s.stats.q1.wrongBoostUsed, false);

  Core.recordAnswer(s, 'q1', true, 200);
  assert.equal(s.stats.q1.weight, 0.81);
  assert.equal(s.stats.q1.wrongBoostUsed, false);

  // First-ever wrong overrides current weight and jumps to 6p (once per question, highest priority!)
  Core.recordAnswer(s, 'q1', false, 300);
  assert.equal(s.stats.q1.weight, 6);
  assert.equal(s.stats.q1.wrongBoostUsed, true);
  assert.deepEqual(Array.from(s.wrongIds), ['q1']);

  // Correct once after 6p: 6 * 0.9 = 5.4
  Core.recordAnswer(s, 'q1', true, 400);
  assert.equal(s.stats.q1.weight, 5.4);

  // Second wrong (boost already used!): 5.4 * 1.1 = 5.94 (NOT jumped back to 6 directly unless cap reached)
  Core.recordAnswer(s, 'q1', false, 500);
  assert.equal(s.stats.q1.weight, 5.94);

  // Third wrong: min(6, 5.94 * 1.1 = 6.534) = 6 (capped at 6p!)
  Core.recordAnswer(s, 'q1', false, 600);
  assert.equal(s.stats.q1.weight, 6);

  // Further correct lowers cleanly: 6 * 0.9 = 5.4 -> 4.86
  Core.recordAnswer(s, 'q1', true, 700);
  assert.equal(s.stats.q1.weight, 5.4);
  Core.recordAnswer(s, 'q1', true, 800);
  assert.equal(s.stats.q1.weight, 4.86);

  // Question wrong on very first attempt also jumps to 6p immediately
  Core.recordAnswer(s, 'q2', false, 900);
  assert.equal(s.stats.q2.weight, 6);
  assert.equal(s.stats.q2.wrongBoostUsed, true);
});

test('proportional 50-question allocation for Maogai splits single/multi/judge accurately', () => {
  const alloc = Core.allocateByTypeProportion({ single: 586, multi: 399, judge: 293 }, 50);
  assert.equal(alloc.single, 23);
  assert.equal(alloc.multi, 16);
  assert.equal(alloc.judge, 11);
  assert.equal(alloc.single + alloc.multi + alloc.judge, 50);

  // Build actual pool and verify exact returned counts and uniqueness
  const pool = [];
  for (let i = 0; i < 586; i++) pool.push({ id: `s-${i}`, type: 'single' });
  for (let i = 0; i < 399; i++) pool.push({ id: `m-${i}`, type: 'multi' });
  for (let i = 0; i < 293; i++) pool.push({ id: `j-${i}`, type: 'judge' });

  const built = Core.buildProportionalQuiz(pool, {}, ['single', 'multi', 'judge'], 50);
  assert.equal(built.items.length, 50);
  assert.equal(new Set(built.items.map((x) => x.id)).size, 50);
  assert.equal(built.items.filter((x) => x.type === 'single').length, 23);
  assert.equal(built.items.filter((x) => x.type === 'multi').length, 16);
  assert.equal(built.items.filter((x) => x.type === 'judge').length, 11);
});

test('single-type bank (English 475) draws exactly 50 unique weighted questions', () => {
  const pool = Array.from({ length: 475 }, (_, i) => ({ id: `en-${i}`, type: 'single' }));
  const stats = { 'en-0': { practiceCount: 1, wrongCount: 1, correctCount: 0, weight: 6, wrongBoostUsed: true } };
  const built = Core.buildProportionalQuiz(pool, stats, ['single'], 50);
  assert.equal(built.items.length, 50);
  assert.equal(new Set(built.items.map((x) => x.id)).size, 50);
});

test('storage namespaces stay strictly isolated and wrong questions persist until manually removed', () => {
  const storage = makeMemoryStorage();
  const mg = Core.loadStore('maogai', storage);
  const en = Core.loadStore('english', storage);

  Core.recordAnswer(mg, 'mg-0000', false, 1000);
  Core.recordAnswer(mg, 'mg-0000', true, 2000);
  Core.recordAnswer(mg, 'mg-0000', true, 3000);
  Core.saveStore('maogai', mg, storage);

  Core.recordAnswer(en, 'en-0000', true, 4000);
  Core.saveStore('english', en, storage);

  const mgReload = Core.loadStore('maogai', storage);
  const enReload = Core.loadStore('english', storage);
  assert.deepEqual(Array.from(mgReload.wrongIds), ['mg-0000']);
  assert.deepEqual(Array.from(enReload.wrongIds), []);
  assert.equal(mgReload.stats['mg-0000'].weight, 4.86);
  assert.equal(enReload.stats['en-0000'].weight, 0.9);

  Core.removeWrong(mgReload, 'mg-0000');
  assert.deepEqual(Array.from(mgReload.wrongIds), []);
});

test('splitEssayPoints formats numbered points cleanly', () => {
  const out = Core.splitEssayPoints('核心观点：中国共产党要始终①代表先进生产力；②代表先进文化；③代表最广大人民的根本利益。');
  assert.equal(out.intro, '核心观点：中国共产党要始终');
  assert.equal(out.points.length, 3);
  assert.ok(out.points[0].startsWith('①'));
  assert.ok(out.points[2].startsWith('③'));
});

test('computeTypeBreakdown uses hierarchical Empirical-Bayes, EWMA recency, Ebbinghaus decay, and shrinking margin', () => {
  const specs = [
    { type: 'single', label: '单选题', maxScore: 46, prior: 0.25 },
    { type: 'multi', label: '多选题', maxScore: 32, prior: 0.1 },
    { type: 'judge', label: '判断题', maxScore: 22, prior: 0.5 },
  ];
  const emptyPool = [
    { id: 's1', type: 'single', chapterId: 'ch1' },
    { id: 's2', type: 'single', chapterId: 'ch1' },
    { id: 'm1', type: 'multi', chapterId: 'ch1' },
    { id: 'j1', type: 'judge', chapterId: 'ch1' },
  ];

  const empty = Core.computeTypeBreakdown(emptyPool, specs, { stats: {} }, 1_000_000);
  assert.equal(empty.total.practiced, 0);
  assert.equal(empty.total.coverage, 0);
  assert.equal(empty.total.accuracy, null);
  assert.equal(empty.total.estimatedScore, null);
  assert.equal(empty.rows[0].estimatedScore, null);

  // Cross-chapter transfer: unpracticed items in a strong chapter (ch1) must predict higher than weak chapter (ch2)
  const twoChPool = [];
  for (let i = 0; i < 10; i++) twoChPool.push({ id: `c1-${i}`, type: 'single', chapterId: 'ch1' });
  for (let i = 0; i < 10; i++) twoChPool.push({ id: `c2-${i}`, type: 'single', chapterId: 'ch2' });
  const now = 1_700_000_000_000;
  const strongOnlyStore = { stats: {} };
  for (let i = 0; i < 5; i++) {
    strongOnlyStore.stats[`c1-${i}`] = {
      practiceCount: 2, correctCount: 2, wrongCount: 0, consecutiveCorrect: 2,
      ewmaAcc: 1, lastAnsweredAt: now, lastResult: 'correct', weight: 0.81, wrongBoostUsed: false,
    };
  }
  const weakOnlyStore = { stats: {} };
  for (let i = 0; i < 5; i++) {
    weakOnlyStore.stats[`c2-${i}`] = {
      practiceCount: 2, correctCount: 0, wrongCount: 2, consecutiveCorrect: 0,
      ewmaAcc: 0, lastAnsweredAt: now, lastResult: 'wrong', weight: 6, wrongBoostUsed: true,
    };
  }
  // Test unpracticed ch1 vs unpracticed ch2 inside same user's bank:
  const mixedStore = { stats: Object.assign({}, strongOnlyStore.stats, weakOnlyStore.stats), wrongIds: [] };
  const unpracticedCh1 = twoChPool.slice(5, 10);
  const unpracticedCh2 = twoChPool.slice(15, 20);
  const bdCh1Mixed = Core.computeTypeBreakdown(twoChPool.slice(0, 10), [specs[0]], mixedStore, now);
  const bdCh2Mixed = Core.computeTypeBreakdown(twoChPool.slice(10), [specs[0]], mixedStore, now);
  assert.ok(bdCh1Mixed.rows[0].estimatedScore > bdCh2Mixed.rows[0].estimatedScore);
  // Check actual unpracticed slice gets higher prior when paired with strong observed siblings
  const ch1OnlyPred = Core.computeTypeBreakdown(unpracticedCh1.concat(twoChPool.slice(0, 5)), [specs[0]], mixedStore, now);
  const ch2OnlyPred = Core.computeTypeBreakdown(unpracticedCh2.concat(twoChPool.slice(10, 15)), [specs[0]], mixedStore, now);
  assert.ok(ch1OnlyPred.rows[0].estimatedScore > ch2OnlyPred.rows[0].estimatedScore);

  // Recency: wrong then 3 consecutive right predicts higher than 3 right then wrong
  const improvingStore = { stats: {}, wrongIds: [] };
  Core.recordAnswer(improvingStore, 's1', false, now);
  Core.recordAnswer(improvingStore, 's1', true, now + 100);
  Core.recordAnswer(improvingStore, 's1', true, now + 200);
  Core.recordAnswer(improvingStore, 's1', true, now + 300);

  const slippingStore = { stats: {}, wrongIds: [] };
  Core.recordAnswer(slippingStore, 's1', true, now);
  Core.recordAnswer(slippingStore, 's1', true, now + 100);
  Core.recordAnswer(slippingStore, 's1', true, now + 200);
  Core.recordAnswer(slippingStore, 's1', false, now + 300);

  const bdImp = Core.computeTypeBreakdown([{ id: 's1', type: 'single', chapterId: 'ch1' }], [specs[0]], improvingStore, now + 400);
  const bdSlip = Core.computeTypeBreakdown([{ id: 's1', type: 'single', chapterId: 'ch1' }], [specs[0]], slippingStore, now + 400);
  assert.ok(bdImp.rows[0].estimatedScore > bdSlip.rows[0].estimatedScore);

  // Ebbinghaus forgetting: 30 days later a streak=1 mastered item decays downward toward prior (never below)
  const freshDecay = Core.computeTypeBreakdown([{ id: 'c1-0', type: 'single', chapterId: 'ch1' }], [specs[0]], strongOnlyStore, now);
  const oldDecay = Core.computeTypeBreakdown([{ id: 'c1-0', type: 'single', chapterId: 'ch1' }], [specs[0]], strongOnlyStore, now + 30 * 86400000);
  assert.ok(oldDecay.rows[0].estimatedScore < freshDecay.rows[0].estimatedScore);

  // Item below random-guess prior must NOT be artificially lifted by forgetting
  const badFresh = Core.computeTypeBreakdown([{ id: 'c2-0', type: 'single', chapterId: 'ch2' }], [specs[0]], weakOnlyStore, now);
  const badOld = Core.computeTypeBreakdown([{ id: 'c2-0', type: 'single', chapterId: 'ch2' }], [specs[0]], weakOnlyStore, now + 30 * 86400000);
  assert.equal(badOld.rows[0].estimatedScore, badFresh.rows[0].estimatedScore);

  // Uncertainty margin narrows as coverage increases (5/20 vs 20/20)
  const fullStore = { stats: {} };
  for (let i = 0; i < 20; i++) {
    fullStore.stats[twoChPool[i].id] = {
      practiceCount: 2, correctCount: i % 5 === 0 ? 0 : 2, wrongCount: i % 5 === 0 ? 2 : 0,
      consecutiveCorrect: i % 5 === 0 ? 0 : 2, ewmaAcc: i % 5 === 0 ? 0 : 1, lastAnsweredAt: now,
    };
  }
  const sparseBd = Core.computeTypeBreakdown(twoChPool, [specs[0]], mixedStore, now);
  const fullBd = Core.computeTypeBreakdown(twoChPool, [specs[0]], fullStore, now);
  assert.ok(fullBd.total.scoreMargin < sparseBd.total.scoreMargin);
});

test('smart scheduler applies spacing decay and round cooldown while preserving exact stored base weight', () => {
  const now = 1_700_000_000_000;
  const recentCorrect = { practiceCount: 1, correctCount: 1, wrongCount: 0, consecutiveCorrect: 1, weight: 0.9, lastAnsweredAt: now, lastRoundId: 4 };
  const oldCorrect = { practiceCount: 1, correctCount: 1, wrongCount: 0, consecutiveCorrect: 1, weight: 0.9, lastAnsweredAt: now - 14 * 86400000, lastRoundId: 1 };

  // Stored base weight stays exact 0.9p for both
  assert.equal(Core.computeQuestionWeight(recentCorrect), 0.9);
  assert.equal(Core.computeQuestionWeight(oldCorrect), 0.9);

  // Draw weight boosts older forgotten item and cools down just-seen item
  const recentDraw = Core.computeDrawWeight(recentCorrect, { now, currentRound: 5 });
  const oldDraw = Core.computeDrawWeight(oldCorrect, { now, currentRound: 5 });
  assert.ok(oldDraw > 0.9);
  assert.ok(recentDraw < 0.9);
  assert.ok(oldDraw > recentDraw);

  // Draw weight never exceeds 6p cap
  const maxed = { practiceCount: 2, correctCount: 0, wrongCount: 2, consecutiveCorrect: 0, weight: 6, lastAnsweredAt: now - 30 * 86400000, lastRoundId: 0 };
  assert.equal(Core.computeDrawWeight(maxed, { now, currentRound: 5 }), 6);

  // Soft diversity spreads a draw across chapters instead of clustering into one
  const pool = [];
  for (let i = 0; i < 10; i++) pool.push({ id: `a-${i}`, type: 'single', chapterId: 'chA' });
  for (let i = 0; i < 10; i++) pool.push({ id: `b-${i}`, type: 'single', chapterId: 'chB' });
  let seed = 42;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const picked = Core.pickWeightedQuestions(pool, {}, 10, rng, { now, currentRound: 1, groupField: 'chapterId' });
  const chACount = picked.filter((q) => q.chapterId === 'chA').length;
  assert.ok(chACount >= 3 && chACount <= 7, `Expected balanced draw, got chA=${chACount}`);
});

test('FSRS power-law retention satisfies R(dt = S) === 0.90 and difficulty rises on lapses', () => {
  const now = 1_700_000_000_000;
  const st = {
    practiceCount: 2, correctCount: 2, wrongCount: 0, consecutiveCorrect: 2,
    stabilityDays: 10, difficulty: 0.4, lastAnsweredAt: now - 10 * 86400000, lastResult: 'correct',
  };
  const rAtS = Core.estimateRetention(st, now);
  assert.ok(Math.abs(rAtS - 0.9) < 1e-6, `Expected R(S)=0.90, got ${rAtS}`);

  const s = Core.createEmptyStore('maogai');
  Core.recordAnswer(s, 'd1', false, now);
  const diffAfterWrong = s.stats.d1.difficulty;
  const stabAfterWrong = s.stats.d1.stabilityDays;
  assert.ok(diffAfterWrong > 0.5);
  assert.ok(stabAfterWrong < 1);

  Core.recordAnswer(s, 'd1', true, now + 86400000);
  assert.ok(s.stats.d1.difficulty < diffAfterWrong);
  assert.ok(s.stats.d1.stabilityDays > stabAfterWrong);

  // Easy question (no lapses) has higher stability than lapsed question at same streak=1
  Core.recordAnswer(s, 'd2', true, now);
  assert.ok(s.stats.d2.stabilityDays > s.stats.d1.stabilityDays);
  assert.ok(s.stats.d2.difficulty < s.stats.d1.difficulty);
});

test('dailyLog tracks 7-day activity and getWeakestGroups ranks lowest chapters first', () => {
  const now = Date.UTC(2026, 11, 27, 8, 0, 0);
  const s = Core.createEmptyStore('maogai');
  Core.recordAnswer(s, 'c1-0', true, now);
  Core.recordAnswer(s, 'c1-1', true, now);
  Core.recordAnswer(s, 'c2-0', false, now - 86400000);
  Core.recordAnswer(s, 'c2-1', false, now - 86400000);

  const days = Core.getRecentDailyActivity(s, 7, now);
  assert.equal(days.length, 7);
  assert.equal(days[6].label, '今日');
  assert.equal(days[6].count, 2);
  assert.equal(days[5].count, 2);

  const pool = [
    { id: 'c1-0', type: 'single', chapterId: 'ch1', chapter: '第一章 毛泽东思想' },
    { id: 'c1-1', type: 'single', chapterId: 'ch1', chapter: '第一章 毛泽东思想' },
    { id: 'c2-0', type: 'single', chapterId: 'ch2', chapter: '第二章 新民主主义' },
    { id: 'c2-1', type: 'single', chapterId: 'ch2', chapter: '第二章 新民主主义' },
  ];
  const weak = Core.getWeakestGroups(pool, s, 'chapterId', 'chapter', 2);
  assert.equal(weak.length, 2);
  assert.equal(weak[0].id, 'ch2');
  assert.equal(weak[0].accuracy, 0);
  assert.equal(weak[1].id, 'ch1');
  assert.equal(weak[1].accuracy, 100);

  // Weak boost prioritizes ch2 over ch1
  const boosts = Core.computeGroupWeakBoosts(pool, s.stats, 'chapterId');
  assert.ok(boosts.ch2 > boosts.ch1);
});

test('wider chapter coverage narrows 3PL-Rasch uncertainty margin faster than single-chapter grinding', () => {
  const specs = [{ type: 'single', label: '单选题', maxScore: 46, prior: 0.25 }];
  const pool = [];
  for (let c = 1; c <= 4; c++) {
    for (let i = 0; i < 10; i++) {
      pool.push({ id: `c${c}-${i}`, type: 'single', chapterId: `ch${c}` });
    }
  }
  const now = 1_700_000_000_000;
  const oneCh = { stats: {} };
  const fourCh = { stats: {} };
  for (let i = 0; i < 8; i++) {
    oneCh.stats[`c1-${i}`] = { practiceCount: 1, correctCount: i < 6 ? 1 : 0, wrongCount: i < 6 ? 0 : 1, ewmaAcc: i < 6 ? 1 : 0, lastAnsweredAt: now };
    const ch = (i % 4) + 1;
    fourCh.stats[`c${ch}-${Math.floor(i / 4)}`] = { practiceCount: 1, correctCount: i < 6 ? 1 : 0, wrongCount: i < 6 ? 0 : 1, ewmaAcc: i < 6 ? 1 : 0, lastAnsweredAt: now };
  }
  const b1 = Core.computeTypeBreakdown(pool, specs, oneCh, now);
  const b4 = Core.computeTypeBreakdown(pool, specs, fourCh, now);
  assert.ok(b4.total.scoreMargin < b1.total.scoreMargin, `Expected spread margin (${b4.total.scoreMargin}) < single-ch (${b1.total.scoreMargin})`);
});

test('profile helpers persist exam-quiz:profile:v1 independently, sanitize invalid values, and format en-dash codes', () => {
  const storage = makeMemoryStorage();
  assert.equal(Core.PROFILE_KEY, 'exam-quiz:profile:v1');

  const def = Core.loadProfile(storage);
  assert.deepEqual({ ...def }, { version: 1, ei: 0, sn: 0, tf: 0, jp: 0 });
  assert.equal(Core.formatProfileCode(def), '默认');

  const saved = Core.saveProfile({ ei: 1, sn: 0, tf: 0, jp: -1 }, storage);
  assert.deepEqual({ ...saved }, { version: 1, ei: 1, sn: 0, tf: 0, jp: -1 });
  assert.equal(Core.formatProfileCode(saved), 'I\u2013\u2013J');
  assert.deepEqual({ ...Core.loadProfile(storage) }, { ...saved });
  assert.equal(Core.formatProfileCode({ ei: 1, sn: 1, tf: -1, jp: -1 }), 'INTJ');
  assert.equal(Core.formatProfileCode({ ei: -1, sn: -1, tf: 1, jp: 1 }), 'ESFP');

  // Out-of-range or corrupt JSON safely falls back to neutral axes
  const dirty = Core.saveProfile({ ei: 99, sn: 'bad', tf: -1, jp: 2 }, storage);
  assert.deepEqual({ ...dirty }, { version: 1, ei: 0, sn: 0, tf: -1, jp: 0 });
  assert.equal(Core.formatProfileCode(dirty), '\u2013\u2013T\u2013');
  storage.setItem(Core.PROFILE_KEY, '{broken json');
  assert.deepEqual({ ...Core.loadProfile(storage) }, { version: 1, ei: 0, sn: 0, tf: 0, jp: 0 });

  // Isolated from bank namespaces
  const mg = Core.loadStore('maogai', storage);
  Core.recordAnswer(mg, 'mg-1', false, 1000);
  Core.saveStore('maogai', mg, storage);
  assert.equal(Core.loadProfile(storage).ei, 0);
  assert.equal(storage.getItem(Core.getStorageKey('english')), null);
});

test('resolveSchedulerParams matches neutral defaults, materialMode vocab/concept, MBTI spot-checks, and clamps', () => {
  const neutralConcept = Core.resolveSchedulerParams(null, { materialMode: 'concept' });
  const neutralVocab = Core.resolveSchedulerParams(null, { materialMode: 'vocab' });
  assert.equal(neutralConcept.rTarget, 0.82);
  assert.equal(neutralConcept.interleaveStrength, 0.6);
  assert.equal(neutralVocab.interleaveStrength, -0.25);

  const intj = Core.resolveSchedulerParams({ ei: 1, sn: 1, tf: -1, jp: -1 }, { materialMode: 'concept' });
  assert.equal(intj.rTarget, 0.76);
  assert.equal(intj.alphaRpl, 0.47);
  assert.equal(intj.peBoost, 0.42);
  assert.equal(intj.noveltyGamma, 0.43);
  assert.equal(intj.interleaveStrength, 0.7);
  assert.equal(intj.typeMix, 0.25);
  assert.equal(intj.warmupSlots, 2);
  assert.equal(intj.minHardGap, 1);
  assert.equal(intj.cooldown1, 0.55);
  assert.equal(intj.endStrong, false);

  const esfp = Core.resolveSchedulerParams({ ei: -1, sn: -1, tf: 1, jp: 1 }, { materialMode: 'concept' });
  assert.equal(esfp.rTarget, 0.88);
  assert.equal(esfp.alphaRpl, 0.27);
  assert.equal(esfp.peBoost, 0.38);
  assert.equal(esfp.noveltyGamma, 0.33);
  assert.equal(esfp.interleaveStrength, 0.4);
  assert.equal(esfp.typeMix, 0.8);
  assert.equal(esfp.warmupSlots, 4);
  assert.equal(esfp.minHardGap, 3);
  assert.equal(esfp.endStrong, true);

  assert.equal(Core.resolveSchedulerParams({ sn: -1 }, { materialMode: 'vocab' }).interleaveStrength, -0.7);
  assert.equal(Core.resolveSchedulerParams({ sn: 1 }, { materialMode: 'vocab' }).interleaveStrength, 0.1);

  // All 81 axis combinations stay within documented safe clamps
  const vals = [-1, 0, 1];
  for (const mode of ['concept', 'vocab']) {
    for (const ei of vals) {
      for (const sn of vals) {
        for (const tf of vals) {
          for (const jp of vals) {
            const p = Core.resolveSchedulerParams({ ei, sn, tf, jp }, { materialMode: mode });
            assert.ok(p.rTarget >= 0.75 && p.rTarget <= 0.88);
            assert.ok(p.alphaRpl >= 0.20 && p.alphaRpl <= 0.55);
            assert.ok(p.peBoost >= 0.15 && p.peBoost <= 0.50);
            assert.ok(p.noveltyGamma >= 0.10 && p.noveltyGamma <= 0.50);
            assert.ok(p.divPenalty >= 0.12 && p.divPenalty <= 0.45);
            assert.ok(p.cooldown1 >= 0.50 && p.cooldown1 <= 0.65);
            assert.ok(p.interleaveStrength >= -0.80 && p.interleaveStrength <= 1.00);
            assert.ok(p.typeMix >= 0.15 && p.typeMix <= 0.90);
            assert.ok(p.warmupSlots >= 0 && p.warmupSlots <= 4);
            assert.ok(p.minHardGap >= 1 && p.minHardGap <= 3);
            assert.ok(p.jitter >= 0.10 && p.jitter <= 0.30);
          }
        }
      }
    }
  }
});

test('due-gated RPL kernel peaks near target retention, captures lapse/PE, and keeps legacy stores safe', () => {
  const now = 1_700_000_000_000;
  const daysForR = (stabilityDays, targetR) => stabilityDays * ((Math.pow(targetR, -2) - 1) / (19 / 81));
  const mk = (R) => ({
    practiceCount: 2, correctCount: 2, wrongCount: 0, consecutiveCorrect: 2,
    difficulty: 0.5, stabilityDays: 10, weight: 1,
    lastAnsweredAt: now - daysForR(10, R) * 86400000, lastRoundId: 1, lastResult: 'correct',
  });

  const wFresh = Core.computeDrawWeight(mk(1.0), { now, currentRound: 5 });
  const wTarget = Core.computeDrawWeight(mk(0.82), { now, currentRound: 5 });
  const wLow = Core.computeDrawWeight(mk(0.20), { now, currentRound: 5 });
  assert.ok(Math.abs(wFresh - 1.0) < 1e-3, `Expected ~1.0 at R=1.0, got ${wFresh}`);
  assert.ok(Math.abs(wTarget - 1.4238) < 1e-2, `Expected ~1.424 at R=0.82, got ${wTarget}`);
  assert.ok(wTarget > wLow && wLow > wFresh, `Expected RPL peak: target=${wTarget}, low=${wLow}, fresh=${wFresh}`);

  // Unpracticed item stays exact 1p without noveltyBoost
  assert.equal(Core.computeDrawWeight(null, { now, currentRound: 5 }), 1);

  // Prediction error & lapseCount transitions
  const store = Core.createEmptyStore('maogai');
  store.roundCount = 1;
  const firstWrong = Core.recordAnswer(store, 'w1', false, now);
  assert.equal(firstWrong.lapseCount, 0);
  assert.ok(Math.abs(firstWrong.lastPE - (-0.5)) < 1e-4);
  const secondWrong = Core.recordAnswer(store, 'w1', false, now + 1000);
  assert.equal(secondWrong.lapseCount, 0); // wrong->wrong is not a new lapse

  Core.recordAnswer(store, 's1', true, now);
  Core.recordAnswer(store, 's1', true, now + 1000);
  const lapse = Core.recordAnswer(store, 's1', false, now + 2000);
  assert.equal(lapse.lapseCount, 1);
  assert.ok(lapse.lastPE < -0.8, `Expected large negative PE on surprise lapse, got ${lapse.lastPE}`);
  const afterRecover = Core.recordAnswer(store, 's1', true, now + 3000);
  assert.equal(afterRecover.lapseCount, 1); // preserved after recovery

  // M_PE applies post-cooldown (gap >= 2), not during cooldown (gap <= 1)
  const peCool = Core.computeDrawWeight(
    { practiceCount: 2, correctCount: 1, wrongCount: 1, weight: 2, lastResult: 'wrong', lastPE: -0.9, lastRoundId: 4, lastAnsweredAt: now },
    { now, currentRound: 5 }
  );
  const pePost = Core.computeDrawWeight(
    { practiceCount: 2, correctCount: 1, wrongCount: 1, weight: 2, lastResult: 'wrong', lastPE: -0.9, lastRoundId: 2, lastAnsweredAt: now },
    { now, currentRound: 5 }
  );
  const routinePost = Core.computeDrawWeight(
    { practiceCount: 2, correctCount: 1, wrongCount: 1, weight: 2, lastResult: 'wrong', lastPE: -0.1, lastRoundId: 2, lastAnsweredAt: now },
    { now, currentRound: 5 }
  );
  assert.ok(peCool < 2 && pePost > routinePost && routinePost > 2);

  // Legacy record missing lastPE & lapseCount never produces NaN
  const legacyW = Core.computeDrawWeight(
    { practiceCount: 4, correctCount: 3, wrongCount: 1, weight: 3, lastResult: 'wrong', lastAnsweredAt: now - 86400000 },
    { now, currentRound: 5 }
  );
  assert.ok(Number.isFinite(legacyW) && legacyW > 3 && legacyW <= 6);
});

test('pickWeightedQuestions applies adaptive novelty anti-starvation and sub-cap 6p tie-break', () => {
  const now = 1_700_000_000_000;
  let seed = 1337;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // 10 unseen vs 10 maxed 6p items: novelty gate boosts unseen above pure 1:6 (~14.3%) expectation
  const novPool = [];
  const novStats = {};
  for (let i = 0; i < 10; i++) novPool.push({ id: `u-${i}`, type: 'single' });
  for (let i = 0; i < 10; i++) {
    novPool.push({ id: `h-${i}`, type: 'single' });
    novStats[`h-${i}`] = {
      practiceCount: 2, correctCount: 0, wrongCount: 2, consecutiveCorrect: 0,
      weight: 6, wrongBoostUsed: true, difficulty: 0.7, stabilityDays: 0.5,
      lastPE: -0.1, lastAnsweredAt: now, lastRoundId: 1, lastResult: 'wrong',
    };
  }
  let baseUnseen = 0;
  let schedUnseen = 0;
  for (let t = 0; t < 400; t++) {
    baseUnseen += Core.pickWeightedQuestions(novPool, novStats, 1, rng).filter((q) => q.id.startsWith('u-')).length;
    schedUnseen += Core.pickWeightedQuestions(novPool, novStats, 1, rng, { now, currentRound: 5, profile: { sn: 1 } }).filter((q) => q.id.startsWith('u-')).length;
  }
  assert.ok(schedUnseen > baseUnseen, `Expected novelty-gated unseen hits (${schedUnseen}) > base (${baseUnseen})`);

  // Sub-cap 6p tie-break: surprising due lapse outranks routine 6p wrong while computeDrawWeight stays <= 6
  const tiePool = [{ id: 'surprise', type: 'single' }, { id: 'routine', type: 'single' }];
  const tieStats = {
    surprise: {
      practiceCount: 5, correctCount: 4, wrongCount: 1, weight: 6, wrongBoostUsed: true,
      difficulty: 0.5, stabilityDays: 5, lastPE: -0.9, lastAnsweredAt: now - 5 * 86400000,
      lastRoundId: 1, lastResult: 'wrong',
    },
    routine: {
      practiceCount: 5, correctCount: 0, wrongCount: 5, weight: 6, wrongBoostUsed: true,
      difficulty: 0.9, stabilityDays: 0.5, lastPE: -0.05, lastAnsweredAt: now,
      lastRoundId: 1, lastResult: 'wrong',
    },
  };
  assert.equal(Core.computeQuestionWeight(tieStats.surprise), 6);
  assert.equal(Core.computeQuestionWeight(tieStats.routine), 6);
  assert.equal(Core.computeDrawWeight(tieStats.surprise, { now, currentRound: 5 }), 6);
  assert.equal(Core.computeDrawWeight(tieStats.routine, { now, currentRound: 5 }), 6);

  let surpriseWins = 0;
  for (let t = 0; t < 1200; t++) {
    if (Core.pickWeightedQuestions(tiePool, tieStats, 1, rng, { now, currentRound: 5 })[0].id === 'surprise') {
      surpriseWins += 1;
    }
  }
  // Exact analytical tie-break ratio is ~1.154:1.005 (~53.4%), so expect comfortably >600/1200
  assert.ok(surpriseWins > 600, `Expected surprise due lapse to outrank routine (>600/1200), got ${surpriseWins}`);
});

test('sequenceQuizItems is order-only and enforces warmup, concept interleaving, vocab mini-blocking, and hard spacing', () => {
  const now = 1_700_000_000_000;
  const makeRng = (s0) => {
    let seed = s0 >>> 0;
    return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  };

  // Full Maogai-shaped pool: exact 23/16/11 preserved and types mixed when opts passed
  const mgPool = [];
  const mgStats = {};
  for (let i = 0; i < 586; i++) mgPool.push({ id: `s-${i}`, type: 'single', chapterId: `ch${(i % 8) + 1}` });
  for (let i = 0; i < 399; i++) mgPool.push({ id: `m-${i}`, type: 'multi', chapterId: `ch${(i % 8) + 1}` });
  for (let i = 0; i < 293; i++) mgPool.push({ id: `j-${i}`, type: 'judge', chapterId: `ch${(i % 8) + 1}` });

  const builtLegacy = Core.buildProportionalQuiz(mgPool, mgStats, ['single', 'multi', 'judge'], 50, makeRng(7));
  const builtV5 = Core.buildProportionalQuiz(mgPool, mgStats, ['single', 'multi', 'judge'], 50, makeRng(7), {
    now, currentRound: 1, groupField: 'chapterId', materialMode: 'concept',
  });
  assert.equal(builtLegacy.items.length, 50);
  assert.equal(builtV5.items.length, 50);
  assert.equal(new Set(builtV5.items.map((q) => q.id)).size, 50);
  assert.equal(builtV5.items.filter((q) => q.type === 'single').length, 23);
  assert.equal(builtV5.items.filter((q) => q.type === 'multi').length, 16);
  assert.equal(builtV5.items.filter((q) => q.type === 'judge').length, 11);

  const countTypeRuns = (arr) => arr.reduce((acc, q, idx) => acc + (idx === 0 || q.type !== arr[idx - 1].type ? 1 : 0), 0);
  assert.equal(countTypeRuns(builtLegacy.items), 3);
  assert.ok(countTypeRuns(builtV5.items) > 15, `Expected mixed type runs, got ${countTypeRuns(builtV5.items)}`);

  // Vocab + S produces higher same-group adjacency (mini-blocks) than Vocab + N
  const enItems = [];
  for (let g = 0; g < 6; g++) {
    for (let k = 0; k < 5; k++) enItems.push({ id: `v-${g}-${k}`, type: 'single', groupId: `u${g}` });
  }
  const adjSameGroup = (arr) => arr.slice(1).filter((q, idx) => q.groupId === arr[idx].groupId).length;
  const seqS = Core.sequenceQuizItems(enItems, {}, { groupField: 'groupId', materialMode: 'vocab', profile: { sn: -1 }, rng: makeRng(11) });
  const seqN = Core.sequenceQuizItems(enItems, {}, { groupField: 'groupId', materialMode: 'vocab', profile: { sn: 1 }, rng: makeRng(11) });
  assert.equal(seqS.length, enItems.length);
  assert.equal(new Set(seqS.map((q) => q.id)).size, enItems.length);
  assert.ok(adjSameGroup(seqS) > adjSameGroup(seqN), `Expected vocab+S adjacency (${adjSameGroup(seqS)}) > vocab+N (${adjSameGroup(seqN)})`);

  // Warmup / endStrong / hard spacing under F vs T on identical realistic 24-item pool
  const mixItems = [];
  const mixStats = {};
  for (let i = 0; i < 24; i++) {
    const id = `q-${i}`;
    mixItems.push({ id, type: 'single', chapterId: `ch${(i % 6) + 1}` });
    if (i < 10) {
      mixStats[id] = {
        practiceCount: 4, correctCount: 4, wrongCount: 0, consecutiveCorrect: 4,
        ewmaAcc: 0.98, difficulty: 0.3, stabilityDays: 20, weight: 0.65,
        lastAnsweredAt: now - 86400000, lastResult: 'correct',
      };
    } else if (i < 18) {
      mixStats[id] = {
        practiceCount: 4, correctCount: 0, wrongCount: 4, consecutiveCorrect: 0,
        ewmaAcc: 0.05, difficulty: 0.9, stabilityDays: 0.5, weight: 6,
        lastAnsweredAt: now - 86400000, lastResult: 'wrong',
      };
    }
  }
  const seqF = Core.sequenceQuizItems(mixItems, mixStats, { now, groupField: 'chapterId', profile: { tf: 1 }, rng: makeRng(23) });
  const seqT = Core.sequenceQuizItems(mixItems, mixStats, { now, groupField: 'chapterId', profile: { tf: -1 }, rng: makeRng(23) });
  const isEasy = (q) => Number(q.id.split('-')[1]) < 10;
  const isHard = (q) => { const n = Number(q.id.split('-')[1]); return n >= 10 && n < 18; };
  assert.ok(isEasy(seqF[0]) && isEasy(seqF[1]), 'F profile should warm up with easy items');
  assert.ok(isEasy(seqF[seqF.length - 1]), 'F profile should finish strong with an easy item');
  const maxHardStreak = (arr) => {
    let cur = 0; let best = 0;
    for (const q of arr) { if (isHard(q)) { cur++; if (cur > best) best = cur; } else cur = 0; }
    return best;
  };
  assert.ok(maxHardStreak(seqF) <= maxHardStreak(seqT), `Expected F hard streak (${maxHardStreak(seqF)}) <= T (${maxHardStreak(seqT)})`);

  // No tail cliff on a full 50-item round (20 hard, 15 unseen, 15 easy)
  const cliffItems = [];
  const cliffStats = {};
  for (let i = 0; i < 50; i++) {
    const id = `c-${i}`;
    cliffItems.push({ id, type: i < 23 ? 'single' : (i < 39 ? 'multi' : 'judge'), chapterId: `ch${(i % 8) + 1}` });
    if (i < 15) {
      cliffStats[id] = {
        practiceCount: 4, correctCount: 4, wrongCount: 0, consecutiveCorrect: 4,
        ewmaAcc: 0.96, difficulty: 0.3, stabilityDays: 18, weight: 0.65,
        lastAnsweredAt: now - 86400000, lastResult: 'correct',
      };
    } else if (i < 35) {
      cliffStats[id] = {
        practiceCount: 3, correctCount: 0, wrongCount: 3, consecutiveCorrect: 0,
        ewmaAcc: 0.05, difficulty: 0.88, stabilityDays: 0.5, weight: 6,
        lastAnsweredAt: now - 86400000, lastResult: 'wrong',
      };
    }
  }
  const cliffIsHard = (q) => { const n = Number(q.id.split('-')[1]); return n >= 15 && n < 35; };
  const cliffIsEasy = (q) => Number(q.id.split('-')[1]) < 15;
  const cliffMaxStreak = (arr) => {
    let cur = 0; let best = 0;
    for (const q of arr) { if (cliffIsHard(q)) { cur++; if (cur > best) best = cur; } else cur = 0; }
    return best;
  };
  const seqCliffF = Core.sequenceQuizItems(cliffItems, cliffStats, { now, groupField: 'chapterId', profile: { ei: -1, sn: -1, tf: 1, jp: 1 }, rng: makeRng(31) });
  const seqCliffN = Core.sequenceQuizItems(cliffItems, cliffStats, { now, groupField: 'chapterId', profile: {}, rng: makeRng(31) });
  assert.ok(cliffIsEasy(seqCliffF[0]) && cliffIsEasy(seqCliffF[49]) && cliffIsEasy(seqCliffF[48]), 'ESFP should warm up and finish strong with easy items');
  assert.ok(cliffMaxStreak(seqCliffF) <= 3, `Expected ESFP max hard streak <= 3, got ${cliffMaxStreak(seqCliffF)}`);
  assert.ok(cliffMaxStreak(seqCliffN) <= 3, `Expected neutral max hard streak <= 3, got ${cliffMaxStreak(seqCliffN)}`);
});

test('option shuffling applies to single and multi, skips judge and order-sensitive options, and maps display letters accurately', () => {
  const makeRng = (seed) => {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
  };
  const qSingle = { id: 's1', type: 'single', options: { A: '甲', B: '乙', C: '丙', D: '丁' }, answer: 'C' };
  const qMulti5 = { id: 'm1', type: 'multi', options: { A: '一', B: '二', C: '三', D: '四', E: '五' }, answer: 'CE' };
  const qJudge = { id: 'j1', type: 'judge', options: { A: '正确', B: '错误' }, answer: 'A' };
  const qAbove = { id: 's2', type: 'single', options: { A: '一', B: '二', C: '三', D: '以上都对' }, answer: 'D' };
  const qRef = { id: 's3', type: 'single', options: { A: '一', B: '二', C: 'A和B', D: '均不对' }, answer: 'C' };
  const qPercent = { id: 'm2', type: 'multi', options: { A: '反对外来', B: '民族独立', C: '民族风格', D: '为90%以上的工农服务' }, answer: 'BC' };

  assert.equal(Core.shouldShuffleOptions(qSingle), true);
  assert.equal(Core.shouldShuffleOptions(qMulti5), true);
  assert.equal(Core.shouldShuffleOptions(qPercent), true, '90%以上的 should still shuffle');
  assert.equal(Core.shouldShuffleOptions(qJudge), false, 'Judge must keep A=正确, B=错误');
  assert.equal(Core.shouldShuffleOptions(qAbove), false, '以上都对 must stay unshuffled');
  assert.equal(Core.shouldShuffleOptions(qRef), false, 'A和B/均不对 must stay unshuffled');

  const orders = Core.buildOptionOrders([qSingle, qMulti5, qJudge, qAbove, qRef, qPercent], makeRng(7));
  assert.ok(Array.isArray(orders.s1) && orders.s1.length === 4);
  assert.deepEqual([...orders.s1].sort(), ['A', 'B', 'C', 'D']);
  assert.ok(Array.isArray(orders.m1) && orders.m1.length === 5);
  assert.deepEqual([...orders.m1].sort(), ['A', 'B', 'C', 'D', 'E']);
  assert.equal(orders.j1, undefined);
  assert.equal(orders.s2, undefined);
  assert.equal(orders.s3, undefined);

  // Confirm shuffling actually changes order across seeds
  const ordersAlt = Core.buildOptionOrders([qSingle], makeRng(42));
  assert.ok(orders.s1.join('') !== 'ABCD' || ordersAlt.s1.join('') !== 'ABCD', 'Options must shuffle away from canonical ABCD');

  // Legacy / corrupt saved orders safely fall back to canonical order
  assert.deepEqual([...Core.getOptionOrder(qSingle, null)], ['A', 'B', 'C', 'D']);
  assert.deepEqual([...Core.getOptionOrder(qSingle, { s1: ['A', 'A', 'B', 'C'] })], ['A', 'B', 'C', 'D']);
  assert.deepEqual([...Core.getOptionOrder(qSingle, { s1: ['A', 'B'] })], ['A', 'B', 'C', 'D']);

  // Canonical answer maps cleanly to displayed letters
  const fixedOrder = ['C', 'E', 'A', 'B', 'D'];
  assert.equal(Core.mapCanonicalKeysToDisplay('CE', fixedOrder), 'AB');
  assert.equal(Core.mapCanonicalKeysToDisplay('DA', fixedOrder), 'CE');
  assert.equal(Core.mapCanonicalKeysToDisplay('B', ['C', 'A', 'D', 'B']), 'D');
});
