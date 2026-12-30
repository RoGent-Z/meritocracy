/* Shared core engine for Exam Quiz Hub (works in browsers via classic <script> and Node.js via vm) */
(function (root) {
  'use strict';

  var STORAGE_PREFIX = 'exam-quiz:';
  var THEME_KEY = 'exam-quiz:theme:v1';
  var PROFILE_KEY = 'exam-quiz:profile:v1';
  var BASE_WEIGHT = 1; // p
  var MAX_WEIGHT = 6;  // 6p
  var CORRECT_FACTOR = 0.9;
  var WRONG_FACTOR = 1.1;
  var MS_PER_DAY = 86400000;
  var EWMA_ALPHA = 0.45;
  var FSRS_FACTOR = 19 / 81; // R(dt = S) = 0.90 exactly
  var FSRS_DECAY = -0.5;
  var COOLDOWN_ROUND_1 = 0.6;
  var COOLDOWN_ROUND_2 = 0.85;
  var DIVERSITY_PENALTY = 0.25;
  var RPL_SIGMA = 0.22;
  var MAX_DAILY_DAYS = 30;

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function roundTo(val, digits) {
    var factor = Math.pow(10, digits);
    return Math.round(val * factor) / factor;
  }

  function roundWeight(val) {
    return roundTo(val, 6);
  }

  function sigmoid(z) {
    if (z >= 20) return 1;
    if (z <= -20) return 0;
    return 1 / (1 + Math.exp(-z));
  }

  function logit(p) {
    var safe = clamp(p, 0.02, 0.98);
    return Math.log(safe / (1 - safe));
  }

  function probToSkillLogit(p, guessFloor) {
    var g = clamp(guessFloor, 0, 0.8);
    var u = clamp((p - g) / (1 - g), 0.02, 0.98);
    return Math.log(u / (1 - u));
  }

  function skillLogitToProb(theta, guessFloor) {
    var g = clamp(guessFloor, 0, 0.8);
    return g + (1 - g) * sigmoid(theta);
  }

  function toDayKey(ms) {
    var d = new Date(Number(ms) || Date.now());
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function getStorageKey(bankKey) {
    return STORAGE_PREFIX + String(bankKey) + ':v1';
  }

  function createEmptyStore(bankKey) {
    return {
      version: 4,
      bankKey: bankKey,
      roundCount: 0,
      stats: {},
      wrongIds: [],
      dailyLog: {},
      activeSession: null,
    };
  }

  function safeStorage(storage) {
    if (storage) return storage;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function uniqueStrings(arr) {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var val = String(arr[i] == null ? '' : arr[i]);
      if (val && !seen[val]) {
        seen[val] = true;
        out.push(val);
      }
    }
    return out;
  }

  function loadStore(bankKey, storage) {
    var st = safeStorage(storage);
    var empty = createEmptyStore(bankKey);
    if (!st) return empty;
    try {
      var raw = st.getItem(getStorageKey(bankKey));
      if (!raw) return empty;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return empty;
      return {
        version: 4,
        bankKey: bankKey,
        roundCount: Math.max(0, Math.floor(Number(parsed.roundCount) || 0)),
        stats: parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {},
        wrongIds: Array.isArray(parsed.wrongIds) ? uniqueStrings(parsed.wrongIds) : [],
        dailyLog: parsed.dailyLog && typeof parsed.dailyLog === 'object' ? parsed.dailyLog : {},
        activeSession: parsed.activeSession && typeof parsed.activeSession === 'object' ? parsed.activeSession : null,
      };
    } catch (_) {
      return empty;
    }
  }

  function saveStore(bankKey, store, storage) {
    var st = safeStorage(storage);
    if (!st) return false;
    try {
      st.setItem(getStorageKey(bankKey), JSON.stringify(store));
      return true;
    } catch (_) {
      return false;
    }
  }

  function advanceRound(store) {
    store.roundCount = Math.max(0, Math.floor(Number(store.roundCount) || 0)) + 1;
    return store.roundCount;
  }

  function pruneDailyLog(dailyLog, nowMs) {
    var keys = Object.keys(dailyLog || {}).sort();
    if (keys.length <= MAX_DAILY_DAYS) return dailyLog;
    var cutoffKey = toDayKey((nowMs || Date.now()) - MAX_DAILY_DAYS * MS_PER_DAY);
    var out = {};
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] >= cutoffKey) out[keys[i]] = dailyLog[keys[i]];
    }
    return out;
  }

  function getRecentDailyActivity(store, days, nowMs) {
    var count = Math.max(1, Number(days) || 7);
    var base = typeof nowMs === 'number' ? nowMs : Date.now();
    var log = (store && store.dailyLog) || {};
    var out = [];
    for (var i = count - 1; i >= 0; i--) {
      var ts = base - i * MS_PER_DAY;
      var d = new Date(ts);
      var key = toDayKey(ts);
      out.push({
        date: key,
        label: i === 0 ? '今日' : (d.getMonth() + 1) + '/' + d.getDate(),
        count: Math.max(0, Math.floor(Number(log[key]) || 0)),
      });
    }
    return out;
  }

  function loadTheme(storage) {
    var st = safeStorage(storage);
    if (st) {
      try {
        var saved = st.getItem(THEME_KEY);
        if (saved === 'dark' || saved === 'light') return saved;
      } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  }

  function saveTheme(theme, storage) {
    var st = safeStorage(storage);
    var next = theme === 'dark' ? 'dark' : 'light';
    if (st) {
      try {
        st.setItem(THEME_KEY, next);
      } catch (_) {}
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme', next);
    }
    return next;
  }

  function normalizeAxisVal(val) {
    var num = Number(val);
    if (num === -1) return -1;
    if (num === 1) return 1;
    return 0;
  }

  function createDefaultProfile() {
    return { version: 1, ei: 0, sn: 0, tf: 0, jp: 0 };
  }

  function normalizeProfile(raw) {
    if (!raw || typeof raw !== 'object') return createDefaultProfile();
    return {
      version: 1,
      ei: normalizeAxisVal(raw.ei),
      sn: normalizeAxisVal(raw.sn),
      tf: normalizeAxisVal(raw.tf),
      jp: normalizeAxisVal(raw.jp),
    };
  }

  function loadProfile(storage) {
    var st = safeStorage(storage);
    if (!st) return createDefaultProfile();
    try {
      var raw = st.getItem(PROFILE_KEY);
      if (!raw) return createDefaultProfile();
      return normalizeProfile(JSON.parse(raw));
    } catch (_) {
      return createDefaultProfile();
    }
  }

  function saveProfile(profile, storage) {
    var st = safeStorage(storage);
    var next = normalizeProfile(profile);
    if (st) {
      try {
        st.setItem(PROFILE_KEY, JSON.stringify(next));
      } catch (_) {}
    }
    return next;
  }

  function formatProfileCode(profile) {
    var p = normalizeProfile(profile);
    if (p.ei === 0 && p.sn === 0 && p.tf === 0 && p.jp === 0) return '默认';
    var c1 = p.ei === -1 ? 'E' : (p.ei === 1 ? 'I' : '\u2013');
    var c2 = p.sn === -1 ? 'S' : (p.sn === 1 ? 'N' : '\u2013');
    var c3 = p.tf === -1 ? 'T' : (p.tf === 1 ? 'F' : '\u2013');
    var c4 = p.jp === -1 ? 'J' : (p.jp === 1 ? 'P' : '\u2013');
    return c1 + c2 + c3 + c4;
  }

  /**
   * Maps independent MBTI preference axes ({ei, sn, tf, jp} in {-1, 0, +1})
   * onto bounded scheduling/sequencing parameters. Never touches stored weights,
   * memory dynamics (D/S/FSRS), type ratios, or Beta-Binomial score prediction.
   */
  function resolveSchedulerParams(profile, opts) {
    var p = normalizeProfile(profile);
    var materialMode = opts && opts.materialMode === 'vocab' ? 'vocab' : 'concept';

    var rTarget = 0.82;
    var alphaRpl = 0.35;
    var peBoost = 0.30;
    var noveltyGamma = 0.25;
    var divPenalty = DIVERSITY_PENALTY;
    var cooldown1 = COOLDOWN_ROUND_1;
    var interleaveStrength = materialMode === 'vocab' ? -0.25 : 0.60;
    var typeMix = 0.50;
    var warmupSlots = 2;
    var minHardGap = 2;
    var jitter = 0.15;
    var endStrong = false;

    if (p.ei === -1) {
      typeMix += 0.30;
      interleaveStrength += 0.25;
      divPenalty += 0.08;
      noveltyGamma += 0.06;
    } else if (p.ei === 1) {
      typeMix -= 0.25;
      interleaveStrength -= 0.25;
      divPenalty -= 0.06;
      warmupSlots += 1;
    }

    if (p.sn === -1) {
      noveltyGamma -= 0.10;
      interleaveStrength -= 0.45;
      rTarget += 0.03;
      peBoost += 0.08;
    } else if (p.sn === 1) {
      noveltyGamma += 0.18;
      interleaveStrength += 0.35;
      rTarget -= 0.04;
    }

    if (p.tf === -1) {
      warmupSlots -= 2;
      peBoost += 0.12;
      rTarget -= 0.02;
      minHardGap -= 1;
      endStrong = false;
    } else if (p.tf === 1) {
      warmupSlots += 2;
      rTarget += 0.03;
      minHardGap += 1;
      endStrong = true;
    }

    if (p.jp === -1) {
      alphaRpl += 0.12;
      divPenalty += 0.10;
      warmupSlots += 1;
      cooldown1 -= 0.05;
    } else if (p.jp === 1) {
      noveltyGamma += 0.12;
      alphaRpl -= 0.08;
      jitter += 0.12;
    }

    return {
      materialMode: materialMode,
      rTarget: roundTo(clamp(rTarget, 0.75, 0.88), 4),
      alphaRpl: roundTo(clamp(alphaRpl, 0.20, 0.55), 4),
      peBoost: roundTo(clamp(peBoost, 0.15, 0.50), 4),
      noveltyGamma: roundTo(clamp(noveltyGamma, 0.10, 0.50), 4),
      divPenalty: roundTo(clamp(divPenalty, 0.12, 0.45), 4),
      cooldown1: roundTo(clamp(cooldown1, 0.50, 0.65), 4),
      interleaveStrength: roundTo(clamp(interleaveStrength, -0.80, 1.00), 4),
      typeMix: roundTo(clamp(typeMix, 0.15, 0.90), 4),
      warmupSlots: Math.round(clamp(warmupSlots, 0, 4)),
      minHardGap: Math.round(clamp(minHardGap, 1, 3)),
      jitter: roundTo(clamp(jitter, 0.10, 0.30), 4),
      endStrong: endStrong,
    };
  }

  function normalizeAnswerLetters(value) {
    var str = Array.isArray(value) ? value.join('') : String(value == null ? '' : value);
    var letters = str.toUpperCase().replace(/[^A-Z]/g, '').split('');
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < letters.length; i++) {
      if (!seen[letters[i]]) {
        seen[letters[i]] = true;
        out.push(letters[i]);
      }
    }
    return out.sort().join('');
  }

  function gradeQuestion(question, userAnswer) {
    if (!question) return { isCorrect: false, normalizedUser: '', expected: '' };
    var expected = normalizeAnswerLetters(question.answer);
    var actual = normalizeAnswerLetters(userAnswer);
    return {
      isCorrect: Boolean(actual) && actual === expected,
      normalizedUser: actual,
      expected: expected,
    };
  }

  /**
   * Exact stored base probability weight (in units of p):
   * - Unpracticed: 1p
   * - First-ever wrong answer (highest priority, once per question): jump to 6p
   * - Every correct answer: current * 0.9
   * - Every subsequent wrong answer: min(6p, current * 1.1)
   */
  function computeQuestionWeight(stat) {
    if (!stat || !stat.practiceCount) return BASE_WEIGHT;
    if (typeof stat.weight === 'number' && isFinite(stat.weight) && stat.weight > 0) {
      return roundWeight(Math.min(MAX_WEIGHT, stat.weight));
    }
    var wrongCount = stat.wrongCount || 0;
    var correctCount = stat.correctCount || 0;
    if (wrongCount > 0) {
      var migrated = MAX_WEIGHT * Math.pow(WRONG_FACTOR, Math.max(0, wrongCount - 1)) * Math.pow(CORRECT_FACTOR, correctCount);
      return roundWeight(Math.min(MAX_WEIGHT, migrated));
    }
    return roundWeight(Math.max(1e-6, BASE_WEIGHT * Math.pow(CORRECT_FACTOR, correctCount)));
  }

  function getItemDifficulty(stat) {
    if (!stat || !stat.practiceCount) return 0.5;
    if (typeof stat.difficulty === 'number' && isFinite(stat.difficulty)) {
      return clamp(stat.difficulty, 0.25, 1.0);
    }
    var errRate = (stat.wrongCount || 0) / stat.practiceCount;
    return clamp(0.35 + 0.55 * errRate, 0.25, 1.0);
  }

  function getItemStability(stat) {
    if (!stat || !stat.practiceCount) return 0;
    if (typeof stat.stabilityDays === 'number' && isFinite(stat.stabilityDays) && stat.stabilityDays > 0) {
      return clamp(stat.stabilityDays, 0.25, 180);
    }
    if (stat.lastResult === 'wrong') return 0.5;
    var streak = Math.max(0, Number(stat.consecutiveCorrect) || 0);
    return clamp(1.5 * Math.pow(1.9, Math.min(streak, 5)), 0.5, 180);
  }

  /**
   * FSRS-style power-law forgetting curve: R(dt = S) === 0.90.
   */
  function estimateRetention(stat, nowMs) {
    if (!stat || !stat.practiceCount) return 0;
    var ts = Number(stat.lastAnsweredAt) || 0;
    if (!ts || !nowMs || nowMs <= ts) return 1;
    var days = (nowMs - ts) / MS_PER_DAY;
    var stability = getItemStability(stat);
    return Math.pow(1 + FSRS_FACTOR * (days / stability), FSRS_DECAY);
  }

  function getObservedMastery(stat) {
    if (!stat || !stat.practiceCount) return null;
    var pc = stat.practiceCount || 0;
    var cc = stat.correctCount || 0;
    var emp = cc / pc;
    var ewma;
    if (typeof stat.ewmaAcc === 'number' && isFinite(stat.ewmaAcc)) {
      ewma = clamp(stat.ewmaAcc, 0, 1);
    } else if (stat.lastResult === 'correct') {
      ewma = Math.min(1, emp * 0.7 + 0.3);
    } else if (stat.lastResult === 'wrong') {
      ewma = emp * 0.7;
    } else {
      ewma = emp;
    }
    return 0.55 * ewma + 0.45 * emp;
  }

  function computeSchedulingFactors(stat, opts, params) {
    var base = computeQuestionWeight(stat);
    if (!stat || !stat.practiceCount) {
      return { base: base, mSpace: 1, mPE: 1, mCool: 1 };
    }
    var p = params || resolveSchedulerParams(opts && opts.profile, opts);
    var mSpace = 1;
    var mPE = 1;
    var mCool = 1;

    if (opts && typeof opts.now === 'number' && opts.now > 0) {
      var retention = estimateRetention(stat, opts.now);
      var difficulty = getItemDifficulty(stat);
      var gDue = clamp((0.96 - retention) / 0.10, 0, 1);
      var diffR = retention - p.rTarget;
      var kRpl = Math.exp(-(diffR * diffR) / (2 * RPL_SIGMA * RPL_SIGMA));
      mSpace = 1 + (0.35 + 0.12 * difficulty) * (1 - retention) + p.alphaRpl * gDue * kRpl;
    }

    var hasGap = opts && typeof opts.currentRound === 'number' && opts.currentRound > 0 && typeof stat.lastRoundId === 'number';
    var gap = hasGap ? (opts.currentRound - stat.lastRoundId) : Infinity;
    if (gap <= 1) mCool = p.cooldown1;
    else if (gap === 2) mCool = COOLDOWN_ROUND_2;

    if (stat.lastResult === 'wrong' && gap >= 2) {
      var pe = (typeof stat.lastPE === 'number' && isFinite(stat.lastPE))
        ? stat.lastPE
        : (-0.35 * ((stat.correctCount || 0) / Math.max(1, stat.practiceCount || 1)));
      mPE = 1 + p.peBoost * Math.max(0, -pe);
    }

    return { base: base, mSpace: mSpace, mPE: mPE, mCool: mCool };
  }

  /**
   * Effective scheduling weight at draw time:
   * preserves exact baseWeight (1p / 6p / 0.9x / 1.1x cap 6p) while applying:
   * - FSRS forgetting floor + due-gated RPL challenge-window Gaussian kernel
   * - Prediction-error re-check boost after cooldown (gap >= 2)
   * - 2-round graduated cooldown (cooldown1 last round, 0.85x two rounds ago)
   * - optional chapter weakness multiplier (opts.weakBoost in [0.85, 1.30])
   * - optional anti-starvation novelty multiplier (opts.noveltyBoost in [0.90, 1.45])
   * Always bounded to MAX_WEIGHT (6p).
   */
  function computeDrawWeight(stat, opts) {
    var base = computeQuestionWeight(stat);
    if (!opts) return base;

    var factors = computeSchedulingFactors(stat, opts, opts.params);
    var effective = factors.base * factors.mSpace * factors.mPE * factors.mCool;

    if (typeof opts.weakBoost === 'number' && isFinite(opts.weakBoost)) {
      effective *= clamp(opts.weakBoost, 0.85, 1.3);
    }
    if (typeof opts.noveltyBoost === 'number' && isFinite(opts.noveltyBoost)) {
      effective *= clamp(opts.noveltyBoost, 0.90, 1.45);
    }

    return roundWeight(Math.min(MAX_WEIGHT, Math.max(1e-6, effective)));
  }

  function recordAnswer(store, questionId, isCorrect, now) {
    var ts = typeof now === 'number' ? now : Date.now();
    var prev = store.stats[questionId];
    var currentWeight = computeQuestionWeight(prev);
    var boostUsed = Boolean(prev && (prev.wrongBoostUsed || (typeof prev.weight !== 'number' && (prev.wrongCount || 0) > 0)));
    var nextWeight;

    if (!isCorrect) {
      if (!boostUsed) {
        nextWeight = MAX_WEIGHT;
        boostUsed = true;
      } else {
        nextWeight = Math.min(MAX_WEIGHT, currentWeight * WRONG_FACTOR);
      }
    } else {
      nextWeight = currentWeight * CORRECT_FACTOR;
    }

    var y = isCorrect ? 1 : 0;
    var prevEwma = prev && typeof prev.ewmaAcc === 'number' && isFinite(prev.ewmaAcc)
      ? prev.ewmaAcc
      : (prev && prev.practiceCount ? (prev.correctCount || 0) / prev.practiceCount : y);
    var nextEwma = prev && prev.practiceCount
      ? EWMA_ALPHA * y + (1 - EWMA_ALPHA) * prevEwma
      : y;

    var prevStreak = prev && typeof prev.consecutiveCorrect === 'number' ? prev.consecutiveCorrect : 0;
    var nextStreak = isCorrect ? prevStreak + 1 : 0;

    // Signed prediction error & lapse count captured against pre-update state
    var priorR = prev && prev.practiceCount ? estimateRetention(prev, ts) : 1;
    var prevObs = prev && prev.practiceCount ? getObservedMastery(prev) : null;
    var pHat = (!prev || !prev.practiceCount)
      ? 0.50
      : clamp(priorR * (prevObs == null ? 0.5 : prevObs), 0.05, 0.98);
    var lastPE = roundTo(y - pHat, 4);
    var prevLapses = prev && typeof prev.lapseCount === 'number' && isFinite(prev.lapseCount)
      ? Math.max(0, Math.floor(prev.lapseCount))
      : 0;
    var nextLapses = (!isCorrect && prev && prev.practiceCount >= 1 && prev.lastResult === 'correct')
      ? prevLapses + 1
      : prevLapses;

    // FSRS-inspired dynamic difficulty & memory stability update
    var prevDiff = getItemDifficulty(prev);
    var nextDiff = isCorrect
      ? clamp(prevDiff - 0.08 * prevDiff, 0.25, 1.0)
      : clamp(prevDiff + 0.14 * (1 - prevDiff) + 0.04, 0.25, 1.0);

    var prevStab = getItemStability(prev);
    var nextStab;
    if (!prev || !prev.practiceCount) {
      nextStab = isCorrect ? 1.5 : 0.45;
    } else if (isCorrect) {
      var growth = (1.6 - 0.7 * nextDiff) * (1 + 0.8 * (1 - priorR));
      nextStab = clamp(prevStab * (1 + growth), 0.5, 180);
    } else {
      nextStab = clamp(0.45 * Math.sqrt(Math.max(0.25, prevStab)) * (1.2 - 0.5 * nextDiff), 0.25, 30);
    }

    var nextStat = {
      practiceCount: (prev && prev.practiceCount ? prev.practiceCount : 0) + 1,
      correctCount: (prev && prev.correctCount ? prev.correctCount : 0) + (isCorrect ? 1 : 0),
      wrongCount: (prev && prev.wrongCount ? prev.wrongCount : 0) + (isCorrect ? 0 : 1),
      consecutiveCorrect: nextStreak,
      lapseCount: nextLapses,
      lastPE: lastPE,
      ewmaAcc: roundTo(nextEwma, 4),
      difficulty: roundTo(nextDiff, 4),
      stabilityDays: roundTo(nextStab, 3),
      weight: roundWeight(nextWeight),
      wrongBoostUsed: boostUsed,
      lastAnsweredAt: ts,
      lastRoundId: Math.max(0, Math.floor(Number(store.roundCount) || 0)),
      lastResult: isCorrect ? 'correct' : 'wrong',
    };
    store.stats[questionId] = nextStat;

    if (!store.dailyLog || typeof store.dailyLog !== 'object') store.dailyLog = {};
    var dayKey = toDayKey(ts);
    store.dailyLog[dayKey] = (store.dailyLog[dayKey] || 0) + 1;
    store.dailyLog = pruneDailyLog(store.dailyLog, ts);

    if (!isCorrect && Array.isArray(store.wrongIds) && store.wrongIds.indexOf(questionId) === -1) {
      store.wrongIds.unshift(questionId);
    }
    return nextStat;
  }

  function removeWrong(store, questionId) {
    store.wrongIds = store.wrongIds.filter(function (id) { return id !== questionId; });
  }

  /**
   * Compute per-group soft weakness boosts (1.0 neutral, up to 1.30x for weak chapters, down to 0.85x for mastered).
   */
  function computeGroupWeakBoosts(pool, stats, groupField) {
    var boosts = Object.create(null);
    if (!groupField) return boosts;
    var statMap = stats || {};
    var agg = Object.create(null);
    var totalObs = 0;
    var totalN = 0;

    for (var i = 0; i < pool.length; i++) {
      var q = pool[i];
      var g = q[groupField];
      if (!g) continue;
      if (!agg[g]) agg[g] = { n: 0, obs: 0 };
      var s = statMap[q.id];
      if (s && s.practiceCount > 0) {
        var o = getObservedMastery(s);
        agg[g].n += 1;
        agg[g].obs += o;
        totalN += 1;
        totalObs += o;
      }
    }
    if (totalN === 0) return boosts;
    var globalMean = totalObs / totalN;
    var keys = Object.keys(agg);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      var gMean = (agg[key].obs + 4 * globalMean) / (agg[key].n + 4);
      boosts[key] = clamp(1 + 0.5 * (globalMean - gMean), 0.85, 1.3);
    }
    return boosts;
  }

  function pickWeightedQuestions(pool, stats, count, rng, opts) {
    var rand = typeof rng === 'function' ? rng : Math.random;
    var limit = Math.max(0, Math.min(count == null ? pool.length : count, pool.length));
    var candidates = pool.slice();
    var picked = [];
    var statMap = stats || {};
    var groupField = opts && opts.groupField ? opts.groupField : null;
    var groupPicked = Object.create(null);
    var weakBoosts = groupField ? computeGroupWeakBoosts(pool, statMap, groupField) : null;
    var params = opts ? (opts.params || resolveSchedulerParams(opts.profile, opts)) : null;

    var noveltyMult = 1;
    if (opts && pool.length > 0) {
      var highCount = 0;
      var unseenCount = 0;
      for (var p = 0; p < pool.length; p++) {
        var ps = statMap[pool[p].id];
        if (!ps || !ps.practiceCount) unseenCount += 1;
        else if (computeQuestionWeight(ps) >= 4) highCount += 1;
      }
      var highWeightRatio = highCount / pool.length;
      var unseenRatio = unseenCount / pool.length;
      noveltyMult = clamp(1 + params.noveltyGamma * (0.5 * highWeightRatio + 0.5 * unseenRatio), 0.90, 1.45);
    }

    while (picked.length < limit && candidates.length > 0) {
      var totalWeight = 0;
      var weights = new Array(candidates.length);
      for (var i = 0; i < candidates.length; i++) {
        var item = candidates[i];
        var st = statMap[item.id];
        var w;
        if (opts) {
          var isUnseen = !st || !st.practiceCount;
          var itemWeak = weakBoosts && item[groupField] ? weakBoosts[item[groupField]] : 1;
          var factors = computeSchedulingFactors(st, opts, params);
          var effective = factors.base * factors.mSpace * factors.mPE * factors.mCool;
          if (typeof itemWeak === 'number' && isFinite(itemWeak)) {
            effective *= clamp(itemWeak, 0.85, 1.3);
          }
          if (isUnseen) {
            effective *= clamp(noveltyMult, 0.90, 1.45);
          }
          w = roundWeight(Math.min(MAX_WEIGHT, Math.max(1e-6, effective)));
          // Sub-cap 6p tie-break only inside sampling lottery (computeDrawWeight stays <= 6p)
          if (factors.base >= 5.99) {
            w *= 1 + 0.25 * (factors.mSpace - 1) + 0.35 * (factors.mPE - 1);
          }
          if (groupField && item[groupField]) {
            var seenInRound = groupPicked[item[groupField]] || 0;
            if (seenInRound > 0) {
              w *= 1 / (1 + params.divPenalty * seenInRound);
            }
          }
        } else {
          w = computeQuestionWeight(st);
        }
        weights[i] = w;
        totalWeight += w;
      }
      var r = rand() * totalWeight;
      var chosenIdx = candidates.length - 1;
      for (var j = 0; j < candidates.length; j++) {
        r -= weights[j];
        if (r <= 0) {
          chosenIdx = j;
          break;
        }
      }
      var chosen = candidates[chosenIdx];
      picked.push(chosen);
      if (groupField && chosen[groupField]) {
        groupPicked[chosen[groupField]] = (groupPicked[chosen[groupField]] || 0) + 1;
      }
      candidates.splice(chosenIdx, 1);
    }
    return picked;
  }

  /**
   * Stage 2 within-round ordering (order-only; never changes drawn set or type counts).
   * Applies warmup/endStrong readiness targets, material-moderated interleaving vs
   * mini-blocking, multi-type mixing, and hard-item spacing.
   */
  function sequenceQuizItems(items, stats, opts) {
    if (!Array.isArray(items) || items.length <= 1) {
      return Array.isArray(items) ? items.slice() : [];
    }
    var rand = opts && typeof opts.rng === 'function' ? opts.rng : Math.random;
    var params = opts && opts.params ? opts.params : resolveSchedulerParams(opts && opts.profile, opts);
    var statMap = stats || {};
    var now = opts && typeof opts.now === 'number' && opts.now > 0 ? opts.now : 0;
    var groupField = opts && opts.groupField ? opts.groupField : null;
    var n = items.length;

    var typeSet = Object.create(null);
    var typeCount = 0;
    var remaining = new Array(n);
    for (var i = 0; i < n; i++) {
      var item = items[i];
      var st = statMap[item.id];
      var practiced = Boolean(st && st.practiceCount > 0);
      var base = computeQuestionWeight(st);
      var retention = practiced ? (now > 0 ? estimateRetention(st, now) : 1) : 0;
      var obs = practiced ? getObservedMastery(st) : 0;
      var diff = getItemDifficulty(st);
      var ease = practiced ? (0.55 * retention + 0.45 * (obs == null ? 0.5 : obs)) : 0.50;
      var isHard = practiced && (base >= 4 || st.lastResult === 'wrong' || diff >= 0.72);
      var group = groupField ? (item[groupField] || null) : (item.chapterId || item.groupId || null);
      var type = item.type || '';
      if (type && !typeSet[type]) {
        typeSet[type] = true;
        typeCount += 1;
      }
      remaining[i] = { item: item, ease: ease, isHard: isHard, group: group, type: type };
    }
    var hasMultiTypes = typeCount > 1;
    var ordered = new Array(n);
    var orderedMeta = new Array(n);

    var warmupCount = Math.min(params.warmupSlots, Math.max(0, n - 1));
    var tailCount = (params.endStrong && n >= warmupCount + 4) ? 2 : 0;
    var reservedTail = [];

    // Helper: pick highest-scoring candidate from a list given current slot context
    function pickBest(poolList, slotIdx, eTarget, hardDeficit) {
      var bestIdx = 0;
      var bestScore = -Infinity;
      for (var c = 0; c < poolList.length; c++) {
        var meta = poolList[c];
        var score = -0.8 * Math.abs(meta.ease - eTarget);

        if (meta.group && slotIdx > 0) {
          var s = params.interleaveStrength;
          if (s > 0) {
            if (orderedMeta[slotIdx - 1].group === meta.group) score -= 2.0 * s;
            if (slotIdx >= 2 && orderedMeta[slotIdx - 2].group === meta.group) score -= 0.9 * s;
            if (slotIdx >= 3 && orderedMeta[slotIdx - 3].group === meta.group) score -= 0.3 * s;
          } else if (s < 0) {
            var b = -s;
            var miniBlockMax = s <= -0.55 ? 3 : 2;
            var gRun = 0;
            for (var gr = slotIdx - 1; gr >= 0 && orderedMeta[gr].group === meta.group; gr--) {
              gRun += 1;
            }
            if (gRun >= 1 && gRun < miniBlockMax) score += 1.2 * b;
            else if (gRun >= miniBlockMax) score -= 2.2 * b;
          }
        }

        if (hasMultiTypes && meta.type && slotIdx > 0) {
          var tRun = 0;
          for (var tr = slotIdx - 1; tr >= 0 && orderedMeta[tr].type === meta.type; tr--) {
            tRun += 1;
          }
          if (tRun >= 2) score -= 1.4 * params.typeMix;
          else if (tRun === 1) score -= 0.7 * params.typeMix;
        }

        if (meta.isHard && slotIdx > 0) {
          for (var hg = 1; hg <= params.minHardGap && hg <= slotIdx; hg++) {
            if (orderedMeta[slotIdx - hg].isHard) {
              score -= 1.1 * (1 - hg / (params.minHardGap + 1));
              break;
            }
          }
        }

        // Ratio-paced hard balancing in middle body prevents hoarding hard items into a tail cliff
        if (hardDeficit !== null) {
          var clampedDef = clamp(hardDeficit, -1.5, 1.5);
          score += meta.isHard ? 1.4 * clampedDef : -0.6 * clampedDef;
        }

        score += rand() * params.jitter;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = c;
        }
      }
      return poolList.splice(bestIdx, 1)[0];
    }

    // Phase 1: warmup slots (prefer easy confident items, avoiding hard-item penalty distortion)
    for (var wk = 0; wk < warmupCount; wk++) {
      var wChosen = pickBest(remaining, wk, 0.85, null);
      ordered[wk] = wChosen.item;
      orderedMeta[wk] = wChosen;
    }

    // Phase 2: reserve confident non-hard items for endStrong tail so body spacing cannot starve them
    if (tailCount > 0) {
      for (var t = 0; t < tailCount; t++) {
        var rIdx = -1;
        var rScore = -Infinity;
        for (var ri = 0; ri < remaining.length; ri++) {
          var rm = remaining[ri];
          var candScore = rm.ease - (rm.isHard ? 1.0 : 0);
          if (candScore > rScore) {
            rScore = candScore;
            rIdx = ri;
          }
        }
        if (rIdx >= 0) reservedTail.push(remaining.splice(rIdx, 1)[0]);
      }
    }

    // Phase 3: middle body with ratio-paced hard balancing
    var bodyLen = remaining.length;
    var hardTotalBody = 0;
    for (var hb = 0; hb < bodyLen; hb++) {
      if (remaining[hb].isHard) hardTotalBody += 1;
    }
    var hardPlacedBody = 0;
    for (var bk = 0; bk < bodyLen; bk++) {
      var slotIdx = warmupCount + bk;
      var hExpected = bodyLen > 0 ? (hardTotalBody * (bk + 1)) / bodyLen : 0;
      var deficit = hardTotalBody > 0 && hardTotalBody < bodyLen ? (hExpected - hardPlacedBody) : null;
      var bChosen = pickBest(remaining, slotIdx, 0.62, deficit);
      if (bChosen.isHard) hardPlacedBody += 1;
      ordered[slotIdx] = bChosen.item;
      orderedMeta[slotIdx] = bChosen;
    }

    // Phase 4: append reserved endStrong tail
    var tailSlot = warmupCount + bodyLen;
    while (reservedTail.length > 0) {
      var tChosen = pickBest(reservedTail, tailSlot, 0.78, null);
      ordered[tailSlot] = tChosen.item;
      orderedMeta[tailSlot] = tChosen;
      tailSlot += 1;
    }

    return ordered;
  }

  function allocateByTypeProportion(typeCounts, targetCount) {
    var keys = Object.keys(typeCounts).filter(function (k) { return typeCounts[k] > 0; });
    var totalPool = keys.reduce(function (sum, k) { return sum + typeCounts[k]; }, 0);
    var allocation = {};
    if (!totalPool || targetCount <= 0) return allocation;

    var actualTarget = Math.min(targetCount, totalPool);
    var rows = keys.map(function (k) {
      var exact = (typeCounts[k] / totalPool) * actualTarget;
      var base = Math.min(typeCounts[k], Math.floor(exact));
      return { key: k, cap: typeCounts[k], base: base, rem: exact - Math.floor(exact) };
    });

    var used = rows.reduce(function (sum, r) { return sum + r.base; }, 0);
    var remaining = actualTarget - used;
    rows.sort(function (a, b) {
      if (b.rem !== a.rem) return b.rem - a.rem;
      return b.cap - a.cap;
    });
    for (var i = 0; i < rows.length && remaining > 0; i++) {
      if (rows[i].base < rows[i].cap) {
        rows[i].base += 1;
        remaining -= 1;
      }
    }
    keys.forEach(function (k) {
      var found = rows.find(function (r) { return r.key === k; });
      allocation[k] = found ? found.base : 0;
    });
    return allocation;
  }

  function buildProportionalQuiz(pool, stats, typeOrder, targetCount, rng, opts) {
    var presentTypes = [];
    var typeCounts = {};
    for (var i = 0; i < typeOrder.length; i++) {
      var t = typeOrder[i];
      var items = pool.filter(function (q) { return q.type === t; });
      if (items.length > 0) {
        presentTypes.push(t);
        typeCounts[t] = items.length;
      }
    }
    var rand = typeof rng === 'function' ? rng : Math.random;
    var params = opts ? (opts.params || resolveSchedulerParams(opts.profile, opts)) : null;
    var drawOpts = opts
      ? Object.assign({}, opts, { params: params })
      : null;

    if (presentTypes.length <= 1) {
      var alloc = {};
      if (presentTypes.length === 1) alloc[presentTypes[0]] = Math.min(targetCount, pool.length);
      var singleItems = pickWeightedQuestions(pool, stats, targetCount, rand, drawOpts);
      if (drawOpts && drawOpts.sequence !== false) {
        singleItems = sequenceQuizItems(singleItems, stats, {
          now: drawOpts.now,
          groupField: drawOpts.groupField,
          params: params,
          rng: rand,
        });
      }
      return {
        allocation: alloc,
        items: singleItems,
      };
    }

    var allocation = allocateByTypeProportion(typeCounts, targetCount);
    var selected = [];
    presentTypes.forEach(function (t) {
      var group = pool.filter(function (q) { return q.type === t; });
      var chosen = pickWeightedQuestions(group, stats, allocation[t], rand, drawOpts);
      for (var j = 0; j < chosen.length; j++) {
        selected.push(chosen[j]);
      }
    });
    if (drawOpts && drawOpts.sequence !== false) {
      selected = sequenceQuizItems(selected, stats, {
        now: drawOpts.now,
        groupField: drawOpts.groupField,
        params: params,
        rng: rand,
      });
    }
    return { allocation: allocation, items: selected };
  }

  function computeOverview(questions, store) {
    var total = questions.length;
    var practiced = 0;
    var totalAttempts = 0;
    var totalCorrect = 0;
    var stats = (store && store.stats) || {};
    var validSet = Object.create(null);

    for (var i = 0; i < total; i++) {
      var id = questions[i].id;
      validSet[id] = true;
      var s = stats[id];
      if (s && s.practiceCount > 0) {
        practiced += 1;
        totalAttempts += s.practiceCount || 0;
        totalCorrect += s.correctCount || 0;
      }
    }

    var wrongCount = (store && Array.isArray(store.wrongIds) ? store.wrongIds : [])
      .filter(function (id) { return validSet[id]; }).length;

    return {
      total: total,
      practiced: practiced,
      unpracticed: total - practiced,
      wrongCount: wrongCount,
      totalAttempts: totalAttempts,
      totalCorrect: totalCorrect,
      accuracy: totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0,
    };
  }

  /**
   * Calibrated Pooled Beta-Binomial Hierarchical Empirical-Bayes + EWMA Recency + FSRS Retention:
   * - Eliminates Jensen bias (never transforms single 0/1 outcomes through clipped logit before averaging)
   * - Eliminates optional-stopping bias from 6p error resampling (pools raw correctCount/practiceCount counts
   *   at Global -> Type -> Chapter levels rather than averaging per-item c/n ratios!)
   * - Blends pooled chapter prior with item-level EWMA recency (0.35 weight) for learning responsiveness
   * - Decays above-guess mastery via FSRS power-law retention R_i(dt) (never lifting items already below g)
   * - Calibrated ~80% uncertainty half-width narrowing with both item coverage and chapter coverage.
   */
  function computeTypeBreakdown(pool, typeSpecs, store, nowMs) {
    var stats = (store && store.stats) || {};
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var K_GLOBAL = 2;
    var K_TYPE = 3;
    var K_GROUP = 6;
    var ITEM_W = 0.35;
    var CI_MULT = 1.65;

    // Level 0: unbiased pooled cross-type skill above each type's guessing floor g(t)
    var globC = 0;
    var globA = 0;
    var globG = 0;
    for (var sIdx = 0; sIdx < typeSpecs.length; sIdx++) {
      var sp0 = typeSpecs[sIdx];
      for (var pIdx = 0; pIdx < pool.length; pIdx++) {
        var pq = pool[pIdx];
        if (pq.type !== sp0.type) continue;
        var ps = stats[pq.id];
        if (ps && ps.practiceCount > 0) {
          globC += ps.correctCount || 0;
          globA += ps.practiceCount || 0;
          globG += clamp(sp0.prior, 0, 0.8) * (ps.practiceCount || 0);
        }
      }
    }
    var meanRaw = globA > 0 ? globC / globA : 0.55;
    var meanG = globA > 0 ? globG / globA : 0.25;
    var uRawGlobal = clamp((meanRaw - meanG) / Math.max(0.2, 1 - meanG), 0, 1);
    var uGlobal = (globA * uRawGlobal + K_GLOBAL * 0.55) / (globA + K_GLOBAL);

    var rows = [];
    var totalQuestions = 0;
    var totalPracticed = 0;
    var totalAttempts = 0;
    var totalCorrect = 0;
    var totalMaxScore = 0;
    var totalEstScore = 0;
    var totalVariance = 0;

    for (var i = 0; i < typeSpecs.length; i++) {
      var spec = typeSpecs[i];
      var g = clamp(spec.prior, 0, 0.8);
      var typePrior = g + (1 - g) * uGlobal;
      var items = pool.filter(function (q) { return q.type === spec.type; });
      var practiced = 0;
      var attempts = 0;
      var correct = 0;
      var groupAgg = Object.create(null);

      for (var j = 0; j < items.length; j++) {
        var q = items[j];
        var gKey = q.chapterId || q.groupId || '__all__';
        if (!groupAgg[gKey]) groupAgg[gKey] = { nU: 0, c: 0, a: 0 };

        var s = stats[q.id];
        if (s && s.practiceCount > 0) {
          practiced += 1;
          var pc = s.practiceCount || 0;
          var cc = s.correctCount || 0;
          attempts += pc;
          correct += cc;
          groupAgg[gKey].nU += 1;
          groupAgg[gKey].c += cc;
          groupAgg[gKey].a += pc;
        }
      }

      // Level 1: pooled Beta-Binomial type mean (zero optional-stopping bias)
      var muType = (correct + K_TYPE * typePrior) / (attempts + K_TYPE);

      // Level 2: pooled chapter/group mean shrunk toward muType
      var muGroup = Object.create(null);
      var gKeys = Object.keys(groupAgg);
      var seenGroups = 0;
      for (var gk = 0; gk < gKeys.length; gk++) {
        var key = gKeys[gk];
        if (groupAgg[key].nU > 0) seenGroups += 1;
        muGroup[key] = (groupAgg[key].c + K_GROUP * muType) / (groupAgg[key].a + K_GROUP);
      }

      // Level 3: full-pool expectation with light EWMA item responsiveness + FSRS power-law retention
      var expectedSum = 0;
      for (var m = 0; m < items.length; m++) {
        var item = items[m];
        var igKey = item.chapterId || item.groupId || '__all__';
        var priorForItem = muGroup[igKey] != null ? muGroup[igKey] : muType;
        var st = stats[item.id];
        if (st && st.practiceCount > 0) {
          var obsM = getObservedMastery(st);
          var pNow = ITEM_W * obsM + (1 - ITEM_W) * priorForItem;
          var retention = estimateRetention(st, now);
          var pFinal = pNow > g ? g + (pNow - g) * retention : pNow;
          expectedSum += pFinal;
        } else {
          expectedSum += priorForItem;
        }
      }

      var estRate = items.length > 0 ? expectedSum / items.length : typePrior;
      var coverageRatio = items.length > 0 ? practiced / items.length : 0;
      var groupCovRatio = gKeys.length > 0 ? seenGroups / gKeys.length : 0;
      var coverage = roundTo(coverageRatio * 100, 1);
      var accuracy = attempts > 0 ? roundTo((correct / attempts) * 100, 1) : null;
      var estScore = roundTo(estRate * spec.maxScore, 1);

      var typeSe = spec.maxScore
        * Math.sqrt((estRate * (1 - estRate)) / (attempts + K_TYPE))
        * (0.45 + 0.35 * (1 - coverageRatio) + 0.2 * (1 - groupCovRatio));
      var margin = roundTo(CI_MULT * typeSe, 1);

      rows.push({
        type: spec.type,
        label: spec.label,
        total: items.length,
        practiced: practiced,
        coverage: coverage,
        attempts: attempts,
        correct: correct,
        accuracy: accuracy,
        maxScore: spec.maxScore,
        estimatedRate: estRate,
        estimatedScore: practiced > 0 ? estScore : null,
        scoreMargin: practiced > 0 ? margin : null,
      });

      totalQuestions += items.length;
      totalPracticed += practiced;
      totalAttempts += attempts;
      totalCorrect += correct;
      totalMaxScore += spec.maxScore;
      totalEstScore += estRate * spec.maxScore;
      totalVariance += typeSe * typeSe;
    }

    var totalMargin = roundTo(CI_MULT * Math.sqrt(totalVariance), 1);

    return {
      rows: rows,
      total: {
        total: totalQuestions,
        practiced: totalPracticed,
        coverage: totalQuestions > 0 ? roundTo((totalPracticed / totalQuestions) * 100, 1) : 0,
        attempts: totalAttempts,
        correct: totalCorrect,
        accuracy: totalAttempts > 0 ? roundTo((totalCorrect / totalAttempts) * 100, 1) : null,
        maxScore: totalMaxScore,
        estimatedScore: totalPracticed > 0 ? roundTo(totalEstScore, 1) : null,
        scoreMargin: totalPracticed > 0 ? totalMargin : null,
      },
    };
  }

  /**
   * Returns practiced chapters/groups sorted from lowest accuracy to highest (for Home weak-spot badges).
   */
  function getWeakestGroups(pool, store, groupField, labelField, limit) {
    var stats = (store && store.stats) || {};
    var agg = Object.create(null);
    for (var i = 0; i < pool.length; i++) {
      var q = pool[i];
      var key = q[groupField];
      if (!key) continue;
      var s = statLookup(stats, q.id);
      if (!s) continue;
      if (!agg[key]) agg[key] = { id: key, label: q[labelField] || key, attempts: 0, correct: 0, practiced: 0 };
      agg[key].practiced += 1;
      agg[key].attempts += s.practiceCount || 0;
      agg[key].correct += s.correctCount || 0;
    }
    var list = Object.keys(agg).map(function (k) {
      var item = agg[k];
      var acc = item.attempts > 0 ? Math.round((item.correct / item.attempts) * 100) : 0;
      return { id: item.id, label: item.label, attempts: item.attempts, practiced: item.practiced, accuracy: acc };
    });
    list.sort(function (a, b) {
      if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
      return b.attempts - a.attempts;
    });
    return list.slice(0, limit || 3);
  }

  function statLookup(stats, id) {
    var s = stats[id];
    return s && s.practiceCount > 0 ? s : null;
  }

  function shuffleArray(items, rng) {
    var rand = typeof rng === 'function' ? rng : Math.random;
    var arr = items.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function splitEssayPoints(text) {
    var raw = String(text || '').trim();
    if (!raw) return { intro: '', points: [] };
    var markers = /[①②③④⑤⑥⑦⑧⑨⑩]/;
    if (!markers.test(raw)) return { intro: '', points: [raw] };
    var parts = raw.split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/);
    var intro = '';
    var points = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      if (markers.test(p.charAt(0))) points.push(p);
      else intro = intro ? intro + ' ' + p : p;
    }
    return { intro: intro, points: points };
  }

  function computeGroupMastery(pool, stats, groupField, labelField, order) {
    var statMap = stats || {};
    var agg = Object.create(null);
    var out = [];
    var i;
    for (i = 0; i < order.length; i++) {
      var id = order[i];
      var entry = { id: id, label: '', total: 0, unseen: 0, wrong: 0, right: 0, practiced: 0 };
      agg[id] = entry;
      out.push(entry);
    }
    for (i = 0; i < pool.length; i++) {
      var q = pool[i];
      var key = q[groupField];
      var bucket = agg[key];
      if (!bucket) continue;
      if (!bucket.label) bucket.label = q[labelField] || key;
      bucket.total += 1;
      var s = statMap[q.id];
      if (!s || !s.practiceCount) {
        bucket.unseen += 1;
      } else {
        bucket.practiced += 1;
        var last = s.lastResult;
        if (last !== 'correct' && last !== 'wrong') {
          last = (s.correctCount || 0) >= (s.wrongCount || 0) ? 'correct' : 'wrong';
        }
        if (last === 'wrong') bucket.wrong += 1;
        else bucket.right += 1;
      }
    }
    return out;
  }

  function formatWeight(w) {
    var val = Number(w);
    if (!isFinite(val) || val <= 0) return '1p';
    return roundTo(val, 2) + 'p';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var DISPLAY_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var ORDER_SENSITIVE_OPTION_RE = /(?:以上(?:都|均|全|选项|各项|说法|表述|答案)|上述(?:都|均|全|各项|说法|表述)|均(?:正确|错误|不对|不是|为)|都(?:正确|错误|不对|不是)|全部(?:正确|错误|不对)|皆(?:正确|是|非|不对)|[A-F]\s*[和与及、\/]\s*[A-F]|前[一二三两]项|后[一二三两]项|仅[A-F](?:项|选项)?)/;

  function shouldShuffleOptions(q) {
    if (!q || (q.type !== 'single' && q.type !== 'multi')) return false;
    var keys = Object.keys(q.options || {});
    if (keys.length < 2) return false;
    for (var i = 0; i < keys.length; i++) {
      var text = String(q.options[keys[i]] == null ? '' : q.options[keys[i]]);
      if (ORDER_SENSITIVE_OPTION_RE.test(text)) return false;
    }
    return true;
  }

  function buildOptionOrders(items, rng) {
    var orders = {};
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      if (!q || !q.id) continue;
      if (shouldShuffleOptions(q)) {
        orders[q.id] = shuffleArray(Object.keys(q.options || {}), rng);
      }
    }
    return orders;
  }

  function getOptionOrder(q, optionOrders) {
    var canonical = Object.keys((q && q.options) || {});
    var saved = optionOrders && q && optionOrders[q.id];
    if (!Array.isArray(saved) || saved.length !== canonical.length) return canonical;
    var seen = Object.create(null);
    for (var i = 0; i < saved.length; i++) {
      var k = saved[i];
      if (!q.options || !Object.prototype.hasOwnProperty.call(q.options, k) || seen[k]) {
        return canonical;
      }
      seen[k] = true;
    }
    return saved;
  }

  function mapCanonicalKeysToDisplay(canonicalKeys, optionOrder) {
    var raw = normalizeAnswerLetters(canonicalKeys);
    if (!raw) return '';
    var order = Array.isArray(optionOrder) ? optionOrder : [];
    var mapped = [];
    for (var i = 0; i < raw.length; i++) {
      var idx = order.indexOf(raw[i]);
      if (idx !== -1 && idx < DISPLAY_LETTERS.length) {
        mapped.push(DISPLAY_LETTERS[idx]);
      } else {
        mapped.push(raw[i]);
      }
    }
    mapped.sort();
    return mapped.join('');
  }

  var api = {
    STORAGE_PREFIX: STORAGE_PREFIX,
    THEME_KEY: THEME_KEY,
    PROFILE_KEY: PROFILE_KEY,
    BASE_WEIGHT: BASE_WEIGHT,
    MAX_WEIGHT: MAX_WEIGHT,
    CORRECT_FACTOR: CORRECT_FACTOR,
    WRONG_FACTOR: WRONG_FACTOR,
    sigmoid: sigmoid,
    logit: logit,
    toDayKey: toDayKey,
    getStorageKey: getStorageKey,
    createEmptyStore: createEmptyStore,
    loadStore: loadStore,
    saveStore: saveStore,
    advanceRound: advanceRound,
    getRecentDailyActivity: getRecentDailyActivity,
    loadTheme: loadTheme,
    saveTheme: saveTheme,
    createDefaultProfile: createDefaultProfile,
    normalizeProfile: normalizeProfile,
    loadProfile: loadProfile,
    saveProfile: saveProfile,
    formatProfileCode: formatProfileCode,
    resolveSchedulerParams: resolveSchedulerParams,
    normalizeAnswerLetters: normalizeAnswerLetters,
    gradeQuestion: gradeQuestion,
    computeQuestionWeight: computeQuestionWeight,
    getItemDifficulty: getItemDifficulty,
    getItemStability: getItemStability,
    getObservedMastery: getObservedMastery,
    estimateRetention: estimateRetention,
    computeDrawWeight: computeDrawWeight,
    recordAnswer: recordAnswer,
    removeWrong: removeWrong,
    computeGroupWeakBoosts: computeGroupWeakBoosts,
    pickWeightedQuestions: pickWeightedQuestions,
    sequenceQuizItems: sequenceQuizItems,
    allocateByTypeProportion: allocateByTypeProportion,
    buildProportionalQuiz: buildProportionalQuiz,
    computeOverview: computeOverview,
    computeTypeBreakdown: computeTypeBreakdown,
    computeGroupMastery: computeGroupMastery,
    getWeakestGroups: getWeakestGroups,
    shuffleArray: shuffleArray,
    shouldShuffleOptions: shouldShuffleOptions,
    buildOptionOrders: buildOptionOrders,
    getOptionOrder: getOptionOrder,
    mapCanonicalKeysToDisplay: mapCanonicalKeysToDisplay,
    splitEssayPoints: splitEssayPoints,
    formatWeight: formatWeight,
    escapeHtml: escapeHtml,
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.QuizCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
