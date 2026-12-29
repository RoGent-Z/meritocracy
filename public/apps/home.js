/* 统一首页仪表盘 — 汇总毛概与基础学术英语两套独立进度与模型预测 */
(function () {
  'use strict';

  var Core = window.QuizCore;
  var Icons = window.QuizIcons;
  var MG_BANK = window.EXAM_QUIZ_BANKS.maogai;
  var EN_BANK = window.EXAM_QUIZ_BANKS.english;
  var MG_OBJ_TYPES = ['single', 'multi', 'judge'];
  var MG_OBJ_POOL = MG_BANK.questions.filter(function (q) {
    return MG_OBJ_TYPES.indexOf(q.type) !== -1;
  });

  var MG_ALLOC = Core.allocateByTypeProportion({
    single: MG_OBJ_POOL.filter(function (q) { return q.type === 'single'; }).length,
    multi: MG_OBJ_POOL.filter(function (q) { return q.type === 'multi'; }).length,
    judge: MG_OBJ_POOL.filter(function (q) { return q.type === 'judge'; }).length,
  }, 50);

  var MG_SPECS = [
    { type: 'single', label: '单选题', maxScore: MG_ALLOC.single * 2, prior: 0.25 },
    { type: 'multi', label: '多选题', maxScore: MG_ALLOC.multi * 2, prior: 0.1 },
    { type: 'judge', label: '判断题', maxScore: MG_ALLOC.judge * 2, prior: 0.5 },
  ];

  var EN_SPECS = [
    { type: 'single', label: '词汇填空', maxScore: 100, prior: 0.25 },
  ];

  var MG_CHAPTER_ORDER = ['intro', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8', 'review'];
  var MG_CHAPTER_TICKS = ['导', '一', '二', '三', '四', '五', '六', '七', '八', '综'];
  var EN_GROUP_ORDER = ['g01', 'g02', 'g03', 'g04', 'g05', 'g06', 'g07', 'g08', 'g09', 'g10'];
  var EN_GROUP_TICKS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

  var PROFILE_AXES = [
    { key: 'ei', left: { val: -1, code: 'E', tip: 'E 外向 · 偏好切换' }, right: { val: 1, code: 'I', tip: 'I 内向 · 偏好连贯' } },
    { key: 'sn', left: { val: -1, code: 'S', tip: 'S 实感 · 偏好巩固' }, right: { val: 1, code: 'N', tip: 'N 直觉 · 偏好拓展' } },
    { key: 'tf', left: { val: -1, code: 'T', tip: 'T 理性 · 直面错题' }, right: { val: 1, code: 'F', tip: 'F 感性 · 先易后难' } },
    { key: 'jp', left: { val: -1, code: 'J', tip: 'J 计划 · 按序推进' }, right: { val: 1, code: 'P', tip: 'P 随性 · 灵活穿插' } },
  ];

  var ARC_LEN = Math.PI * 62;

  var appEl = null;
  var hostCtx = null;
  var mounted = false;

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function shortLabel(str) {
    var text = String(str || '').trim();
    var groupMatch = text.match(/^第\s*\d+\s*组/);
    if (groupMatch) return groupMatch[0].replace(/\s+/g, ' ');
    var parenIdx = text.indexOf('（');
    if (parenIdx > 0) text = text.slice(0, parenIdx).trim();
    var chMatch = text.match(/^(第[^ ]+章)/);
    if (chMatch) return chMatch[1];
    return text;
  }

  function renderScoreArc(estScore, margin, opts) {
    var isCompact = opts && opts.compact;
    var wrapCls = 'score-arc-wrap' + (isCompact ? ' is-compact' : '');
    var trackD = 'M 18 80 A 62 62 0 0 1 142 80';
    var lenStr = ARC_LEN.toFixed(2);

    if (estScore === null) {
      return (
        '<div class="subject-gauge-col">' +
          '<div class="' + wrapCls + '">' +
            '<svg class="score-arc-svg" viewBox="0 0 160 92" aria-hidden="true">' +
              '<path class="score-arc-track is-empty" d="' + trackD + '" />' +
            '</svg>' +
            '<div class="score-arc-readout">' +
              '<span class="score-arc-val tabular">—</span>' +
              '<span class="score-arc-meta tabular">/ 100</span>' +
            '</div>' +
          '</div>' +
          '<span class="score-arc-caption">暂无估分</span>' +
        '</div>'
      );
    }

    var score = clamp(estScore, 0, 100);
    var valLen = (score / 100) * ARC_LEN;
    var bandSvg = '';
    if (typeof margin === 'number' && margin > 0) {
      var low = clamp(score - margin, 0, 100) / 100;
      var high = clamp(score + margin, 0, 100) / 100;
      var bandStart = low * ARC_LEN;
      var bandLen = Math.max(0, (high - low) * ARC_LEN);
      bandSvg =
        '<path class="score-arc-band" d="' + trackD + '" ' +
          'stroke-dasharray="' + bandLen.toFixed(2) + ' ' + lenStr + '" ' +
          'stroke-dashoffset="' + (-bandStart).toFixed(2) + '" />';
    }

    var metaText = typeof margin === 'number' ? '±' + margin.toFixed(1) + ' / 100' : '/ 100';
    return (
      '<div class="subject-gauge-col">' +
        '<div class="' + wrapCls + '">' +
          '<svg class="score-arc-svg" viewBox="0 0 160 92" aria-hidden="true">' +
            '<path class="score-arc-track" d="' + trackD + '" />' +
            bandSvg +
            '<path class="score-arc-fill" d="' + trackD + '" ' +
              'stroke-dasharray="' + valLen.toFixed(2) + ' ' + lenStr + '" />' +
          '</svg>' +
          '<div class="score-arc-readout">' +
            '<span class="score-arc-val tabular">' + score.toFixed(1) + '</span>' +
            '<span class="score-arc-meta tabular">' + metaText + '</span>' +
          '</div>' +
        '</div>' +
        '<span class="score-arc-caption">推测得分</span>' +
      '</div>'
    );
  }

  function renderMasteryStrip(bankKey, pool, groupField, labelField, order, ticks, store, titleText) {
    var rows = Core.computeGroupMastery(pool, store && store.stats, groupField, labelField, order);
    var seenUnits = 0;
    var cols = rows.map(function (item, idx) {
      if (item.practiced > 0) seenUnits += 1;
      var label = item.label || item.id;
      var parts = [];
      if (item.wrong > 0) parts.push('错 ' + item.wrong);
      if (item.right > 0) parts.push('对 ' + item.right);
      var tip = label + (parts.length ? ' · ' + parts.join(' ') : '');
      return (
        '<button type="button" class="mastery-col" data-jump-bank="' + bankKey + '" data-jump-unit="' + item.id + '" data-jump-label="' + Core.escapeHtml(label) + '" title="' + Core.escapeHtml(tip) + '" aria-label="' + Core.escapeHtml(tip) + '">' +
          '<div class="mastery-bar-slot">' +
            (item.unseen > 0 ? '<span class="mastery-seg is-unseen" style="flex:' + item.unseen + ' 1 0"></span>' : '') +
            (item.wrong > 0 ? '<span class="mastery-seg is-bad" style="flex:' + item.wrong + ' 1 0"></span>' : '') +
            (item.right > 0 ? '<span class="mastery-seg is-ok" style="flex:' + item.right + ' 1 0"></span>' : '') +
          '</div>' +
          '<span class="mastery-tick">' + Core.escapeHtml(ticks[idx] || '') + '</span>' +
        '</button>'
      );
    }).join('');

    var stripStyle = rows.length > 0 ? ' style="grid-template-columns:repeat(' + rows.length + ', minmax(0, 1fr))"' : '';
    return (
      '<div class="mastery-block">' +
        '<div class="mastery-head">' +
          '<span class="mastery-title">' + Core.escapeHtml(titleText) + '</span>' +
          '<span class="mastery-head-meta">' +
            '<span class="mastery-legend">' +
              '<span><i style="background:var(--surface-muted);border:1px solid var(--border-strong)"></i>未做</span>' +
              '<span><i style="background:var(--bad)"></i>错</span>' +
              '<span><i style="background:var(--ok)"></i>对</span>' +
            '</span>' +
            '<span class="tabular">已涉 ' + seenUnits + ' / ' + order.length + '</span>' +
          '</span>' +
        '</div>' +
        '<div class="mastery-strip"' + stripStyle + '>' + cols + '</div>' +
      '</div>'
    );
  }

  function renderProfileStrip() {
    var profile = Core.loadProfile();
    var codeText = Core.formatProfileCode(profile);
    var hasAny = Boolean(profile.ei || profile.sn || profile.tf || profile.jp);
    var pairsHtml = PROFILE_AXES.map(function (axis) {
      var cur = profile[axis.key] || 0;
      var btns = [axis.left, axis.right].map(function (pole) {
        var active = cur === pole.val;
        return (
          '<button type="button" class="axis-btn' + (active ? ' is-active' : '') + '" ' +
            'data-axis="' + axis.key + '" data-val="' + pole.val + '" ' +
            'aria-pressed="' + (active ? 'true' : 'false') + '" ' +
            'title="' + Core.escapeHtml(pole.tip) + '" ' +
            'aria-label="' + Core.escapeHtml(pole.tip) + '">' + pole.code + '</button>'
        );
      }).join('');
      return '<div class="axis-pair" role="group" aria-label="' + axis.left.code + '/' + axis.right.code + '">' + btns + '</div>';
    }).join('');

    return (
      '<section class="profile-strip" aria-label="MBTI 作答偏好">' +
        '<div class="profile-strip-head">' +
          '<span class="profile-label">MBTI</span>' +
          '<span class="profile-code tabular">' + Core.escapeHtml(codeText) + '</span>' +
          (hasAny ? '<button type="button" class="profile-reset-btn" data-profile-reset="1">重置</button>' : '') +
        '</div>' +
        '<div class="profile-axes">' + pairsHtml + '</div>' +
      '</section>'
    );
  }

  function renderWeakLine(list) {
    var low = (list || []).filter(function (item) { return item.accuracy < 60; });
    if (!low.length) return '';
    var worst = low[0];
    return '<div class="subject-weak-line tabular">最弱：' + Core.escapeHtml(shortLabel(worst.label)) + ' ' + worst.accuracy + '%</div>';
  }

  function renderFooterTools(hiddenBuiltins) {
    var items = [];
    if (hiddenBuiltins.indexOf('maogai') !== -1) {
      items.push('<button type="button" class="footer-tool-btn" data-restore-bank="maogai">恢复毛概</button>');
    }
    if (hiddenBuiltins.indexOf('english') !== -1) {
      items.push('<button type="button" class="footer-tool-btn" data-restore-bank="english">恢复基础学术英语</button>');
    }
    if (!items.length) return '';
    return '<div class="home-footer-tools">' + items.join('<span class="footer-tool-sep" aria-hidden="true">·</span>') + '</div>';
  }

  function renderActivity(mgStore, enStore, customItems, nowMs, showMg, showEn) {
    var mgDays = Core.getRecentDailyActivity(mgStore, 7, nowMs);
    var enDays = Core.getRecentDailyActivity(enStore, 7, nowMs);
    var extraDaysList = (customItems || []).map(function (c) {
      return { color: c.accent, days: Core.getRecentDailyActivity(c.store, 7, nowMs) };
    });
    var maxTotal = 1;
    var weekTotal = 0;
    var merged = mgDays.map(function (d, i) {
      var mgC = showMg ? d.count : 0;
      var enC = showEn ? enDays[i].count : 0;
      var extraSum = 0;
      extraDaysList.forEach(function (ex) { extraSum += ex.days[i].count; });
      var sum = mgC + enC + extraSum;
      weekTotal += sum;
      if (sum > maxTotal) maxTotal = sum;
      return { date: d.date, label: d.label, mg: mgC, en: enC, extra: extraSum, total: sum, isToday: i === mgDays.length - 1 };
    });

    var legendParts = [];
    if (showMg) legendParts.push('<span><i style="background:var(--home-mg)"></i>毛概</span>');
    if (showEn) legendParts.push('<span><i style="background:var(--home-en)"></i>英语</span>');
    if (extraDaysList.length) legendParts.push('<span><i style="background:var(--border-strong)"></i>其他</span>');

    return (
      '<div class="activity-panel">' +
        '<div class="activity-head">' +
          '<div class="activity-title-group">' +
            '<h2 class="activity-title">近 7 日刷题量</h2>' +
            '<span class="activity-total tabular">近 7 日共 ' + weekTotal + ' 次</span>' +
          '</div>' +
          '<div class="activity-legend">' + legendParts.join('') + '</div>' +
        '</div>' +
        '<div class="activity-chart">' +
          merged.map(function (col) {
            var mgH = col.mg > 0 ? Math.max(4, Math.round((col.mg / maxTotal) * 100)) : 0;
            var enH = col.en > 0 ? Math.max(4, Math.round((col.en / maxTotal) * 100)) : 0;
            var exH = col.extra > 0 ? Math.max(4, Math.round((col.extra / maxTotal) * 100)) : 0;
            var tipParts = [];
            if (showMg) tipParts.push('毛概 ' + col.mg);
            if (showEn) tipParts.push('英语 ' + col.en);
            if (col.extra > 0) tipParts.push('其他 ' + col.extra);
            var tip = col.date + (tipParts.length ? '：' + tipParts.join(' / ') : '');
            return (
              '<div class="act-col' + (col.isToday ? ' is-today' : '') + '" title="' + Core.escapeHtml(tip) + '">' +
                '<span class="act-count tabular">' + (col.total > 0 ? col.total : '') + '</span>' +
                '<div class="act-bar-track">' +
                  (exH > 0 ? '<div class="act-seg-extra" style="height:' + exH + '%"></div>' : '') +
                  (enH > 0 ? '<div class="act-seg-en" style="height:' + enH + '%"></div>' : '') +
                  (mgH > 0 ? '<div class="act-seg-mg" style="height:' + mgH + '%"></div>' : '') +
                '</div>' +
                '<span class="act-day">' + col.label + '</span>' +
              '</div>'
            );
          }).join('') +
        '</div>' +
      '</div>'
    );
  }

  function renderSubjectCard(opts) {
    var bd = opts.breakdown;
    var ov = opts.overview;
    var tot = bd.total;
    var accText = tot.accuracy === null ? '—' : tot.accuracy.toFixed(1) + '%';
    var saved = opts.saved;
    var savedDone = saved ? Object.keys(saved.results || {}).length : 0;
    var savedLeft = saved ? Math.max(0, saved.itemIds.length - savedDone) : 0;
    var primaryLabel = saved
      ? '继续第 ' + ((saved.index || 0) + 1) + ' / ' + saved.itemIds.length + ' 题'
      : '开始 50 题';

    var bdHtml = '';
    if (bd.rows.length > 1) {
      bdHtml = '<div class="subject-breakdown">' + bd.rows.map(function (r) {
        var ra = r.accuracy === null ? '—' : r.accuracy.toFixed(0) + '%';
        var rs = r.estimatedScore === null ? '—' : '<strong>' + r.estimatedScore.toFixed(1) + '</strong>/' + r.maxScore;
        return (
          '<div class="bd-row">' +
            '<span class="bd-label">' + r.label.replace('题', '') + '</span>' +
            '<div class="bd-bar"><div class="bd-fill" style="width:' + Math.min(100, r.coverage) + '%"></div></div>' +
            '<span class="bd-acc tabular">' + ra + '</span>' +
            '<span class="bd-score tabular">' + rs + '</span>' +
          '</div>'
        );
      }).join('') + '</div>';
    }

    return (
      '<article class="panel subject-card ' + opts.variantClass + '">' +
        '<div class="subject-head">' +
          '<h2 class="subject-title">' + Core.escapeHtml(opts.title) + '</h2>' +
          (opts.countMeta ? '<span class="subject-count-meta tabular">' + Core.escapeHtml(opts.countMeta) + '</span>' : '') +
        '</div>' +

        '<div class="subject-score-row">' +
          renderScoreArc(tot.estimatedScore, tot.scoreMargin, { compact: true }) +
          '<div class="subject-mini-stats">' +
            '<div class="subject-mini"><span class="stat-label">覆盖率</span><span class="subject-mini-val tabular">' + tot.coverage.toFixed(1) + '%</span></div>' +
            '<div class="subject-mini"><span class="stat-label">正确率</span><span class="subject-mini-val tabular">' + accText + '</span></div>' +
            '<div class="subject-mini"><span class="stat-label">错题本</span><span class="subject-mini-val tabular">' + ov.wrongCount + '</span></div>' +
          '</div>' +
        '</div>' +

        bdHtml +

        renderMasteryStrip(
          opts.bankKey,
          opts.pool,
          opts.groupField,
          opts.labelField,
          opts.order,
          opts.ticks,
          opts.store,
          opts.stripTitle
        ) +

        renderWeakLine(opts.weak) +

        '<div class="subject-actions">' +
          '<button type="button" class="btn ' + opts.btnClass + '" data-go-bank="' + opts.bankKey + '" data-go-view="' + (saved ? 'resume' : 'start') + '">' +
            primaryLabel + Icons.icon('arrowRight', { size: 15 }) +
          '</button>' +
          '<button type="button" class="btn btn-secondary" data-go-bank="' + opts.bankKey + '" data-go-view="home">详情</button>' +
        '</div>' +
        (saved ? '<div class="subject-resume-sub tabular">还剩 ' + savedLeft + ' 题</div>' : '') +
      '</article>'
    );
  }

  function render() {
    if (!mounted || !appEl) return;
    var nowMs = Date.now();
    var mgStore = Core.loadStore('maogai');
    var enStore = Core.loadStore('english');

    var mgOv = Core.computeOverview(MG_OBJ_POOL, mgStore);
    var enOv = Core.computeOverview(EN_BANK.questions, enStore);
    var mgBd = Core.computeTypeBreakdown(MG_OBJ_POOL, MG_SPECS, mgStore, nowMs);
    var enBd = Core.computeTypeBreakdown(EN_BANK.questions, EN_SPECS, enStore, nowMs);

    var customList = (hostCtx && hostCtx.getCustomBanks) ? hostCtx.getCustomBanks() : [];
    var OBJ_TYPES = ['single', 'multi', 'judge'];
    var customItems = customList.map(function (rec) {
      var cStore = Core.loadStore(rec.key);
      var qs = Array.isArray(rec.questions) ? rec.questions : [];
      var objPool = qs.filter(function (q) { return OBJ_TYPES.indexOf(q.type) !== -1; });
      var pool = objPool.length ? objPool : qs;
      var presentTypes = OBJ_TYPES.filter(function (t) { return objPool.some(function (q) { return q.type === t; }); });
      var qSize = Math.min(Math.max(5, Math.min(200, Math.floor(Number(rec.meta && rec.meta.quizSize) || 50))), objPool.length || 50);
      var countMap = {};
      presentTypes.forEach(function (t) { countMap[t] = objPool.filter(function (q) { return q.type === t; }).length; });
      var alloc = objPool.length ? Core.allocateByTypeProportion(countMap, qSize) : {};
      var labelMap = { single: '单选题', multi: '多选题', judge: '判断题' };
      var specs = presentTypes.map(function (t, idx) {
        var prior = t === 'multi' ? 0.1 : (t === 'judge' ? 0.5 : 0.25);
        return { type: t, label: labelMap[t], maxScore: presentTypes.length === 1 ? 100 : (alloc[t] || 0) * 2, prior: prior };
      });
      if (specs.length > 1) {
        var sum = specs.slice(0, -1).reduce(function (a, b) { return a + b.maxScore; }, 0);
        specs[specs.length - 1].maxScore = Math.max(0, qSize * 2 - sum);
      }
      var ov = Core.computeOverview(pool, cStore);
      var bd = specs.length ? Core.computeTypeBreakdown(objPool, specs, cStore, nowMs) : { rows: [], total: { coverage: ov.total ? (ov.practiced / ov.total * 100) : 0, accuracy: null, estimatedScore: null, scoreMargin: null } };
      var units = (Array.isArray(rec.units) ? rec.units : []).filter(function (u) {
        return pool.some(function (q) { return q.unitId === u.id; });
      });
      var order = units.map(function (u) { return u.id; });
      var ticks = units.map(function (u) { return u.tick || u.label || u.id; });
      var today = Core.getRecentDailyActivity(cStore, 1, nowMs)[0].count;
      var saved = cStore.activeSession && Array.isArray(cStore.activeSession.itemIds) && cStore.activeSession.itemIds.length ? cStore.activeSession : null;
      var themeObj = window.YoujiBankStore ? window.YoujiBankStore.resolveBankTheme(rec.meta) : null;
      return {
        rec: rec,
        store: cStore,
        pool: pool,
        ov: ov,
        bd: bd,
        today: today,
        saved: saved,
        order: order,
        ticks: ticks,
        accent: themeObj ? themeObj.light.accent : '#2b437a',
      };
    });

    var customToday = customItems.reduce(function (a, c) { return a + c.today; }, 0);
    var customTotal = customItems.reduce(function (a, c) { return a + c.ov.total; }, 0);
    var customPracticed = customItems.reduce(function (a, c) { return a + c.ov.practiced; }, 0);
    var customWrong = customItems.reduce(function (a, c) { return a + c.ov.wrongCount; }, 0);
    var customAttempts = customItems.reduce(function (a, c) { return a + c.ov.totalAttempts; }, 0);

    var hiddenBuiltins = (hostCtx && hostCtx.getHiddenBuiltins) ? hostCtx.getHiddenBuiltins() : [];
    var showMg = hiddenBuiltins.indexOf('maogai') === -1;
    var showEn = hiddenBuiltins.indexOf('english') === -1;

    var mgToday = showMg ? Core.getRecentDailyActivity(mgStore, 1, nowMs)[0].count : 0;
    var enToday = showEn ? Core.getRecentDailyActivity(enStore, 1, nowMs)[0].count : 0;
    var todayTotal = mgToday + enToday + customToday;
    var totalPool = (showMg ? mgOv.total : 0) + (showEn ? enOv.total : 0) + customTotal;
    var totalPracticed = (showMg ? mgOv.practiced : 0) + (showEn ? enOv.practiced : 0) + customPracticed;
    var totalCovPct = totalPool > 0 ? (totalPracticed / totalPool * 100).toFixed(1) : '0.0';
    var totalWrong = (showMg ? mgOv.wrongCount : 0) + (showEn ? enOv.wrongCount : 0) + customWrong;
    var totalAttempts = (showMg ? mgOv.totalAttempts : 0) + (showEn ? enOv.totalAttempts : 0) + customAttempts;

    var todayParts = [];
    if (showMg) todayParts.push('毛概 ' + mgToday);
    if (showEn) todayParts.push('英语 ' + enToday);
    if (customToday > 0) todayParts.push('其他 ' + customToday);

    var wrongParts = [];
    if (showMg) wrongParts.push('毛概 ' + mgOv.wrongCount);
    if (showEn) wrongParts.push('英语 ' + enOv.wrongCount);
    if (customWrong > 0) wrongParts.push('其他 ' + customWrong);

    var mgWeak = Core.getWeakestGroups(MG_OBJ_POOL, mgStore, 'chapterId', 'chapter', 10);
    var enWeak = Core.getWeakestGroups(EN_BANK.questions, enStore, 'groupId', 'group', 10);

    var mgSaved = mgStore.activeSession && Array.isArray(mgStore.activeSession.itemIds) && mgStore.activeSession.itemIds.length
      ? mgStore.activeSession
      : null;
    var enSaved = enStore.activeSession && Array.isArray(enStore.activeSession.itemIds) && enStore.activeSession.itemIds.length
      ? enStore.activeSession
      : null;

    var customCardsHtml = customItems.length
      ? '<section class="home-custom-grid">' + customItems.map(function (c) {
          var meta = c.rec.meta || {};
          return renderSubjectCard({
            bankKey: c.rec.key,
            variantClass: 'is-custom-' + c.rec.key,
            btnClass: 'btn-custom-' + c.rec.key,
            title: meta.title || c.rec.key,
            countMeta: c.ov.total.toLocaleString('en-US') + ' 题',
            pool: c.pool,
            groupField: 'unitId',
            labelField: 'unit',
            order: c.order,
            ticks: c.ticks,
            stripTitle: (meta.unitLabel || '单元') + '掌握',
            store: c.store,
            overview: c.ov,
            breakdown: c.bd,
            weak: Core.getWeakestGroups(c.pool, c.store, 'unitId', 'unit', 10),
            saved: c.saved,
          });
        }).join('') + '</section>'
      : '';

    var builtinCards = [];
    if (showMg) {
      builtinCards.push(renderSubjectCard({
        bankKey: 'maogai',
        variantClass: 'is-mg',
        btnClass: 'btn-mg',
        title: '毛概',
        countMeta: MG_OBJ_POOL.length.toLocaleString('en-US') + ' 客观题',
        pool: MG_OBJ_POOL,
        groupField: 'chapterId',
        labelField: 'chapter',
        order: MG_CHAPTER_ORDER,
        ticks: MG_CHAPTER_TICKS,
        stripTitle: '章节掌握',
        store: mgStore,
        overview: mgOv,
        breakdown: mgBd,
        weak: mgWeak,
        saved: mgSaved,
      }));
    }
    if (showEn) {
      builtinCards.push(renderSubjectCard({
        bankKey: 'english',
        variantClass: 'is-en',
        btnClass: 'btn-en',
        title: '基础学术英语',
        countMeta: '',
        pool: EN_BANK.questions,
        groupField: 'groupId',
        labelField: 'group',
        order: EN_GROUP_ORDER,
        ticks: EN_GROUP_TICKS,
        stripTitle: '分组掌握',
        store: enStore,
        overview: enOv,
        breakdown: enBd,
        weak: enWeak,
        saved: enSaved,
      }));
    }
    var builtinGridHtml = builtinCards.length
      ? '<section class="home-cards-grid' + (builtinCards.length === 1 ? ' is-single' : '') + (customCardsHtml ? ' has-custom-courses' : '') + '">' + builtinCards.join('') + '</section>'
      : '';
    var hasAnyCourse = builtinCards.length > 0 || customItems.length > 0;
    var emptyHtml = !hasAnyCourse
      ? '<section class="panel home-empty-state">暂无课程，可导入 JSON 或在下方恢复内置课程</section>'
      : '';

    appEl.innerHTML =
      '<main class="app-main">' +
        builtinGridHtml +
        customCardsHtml +
        emptyHtml +

        '<section class="panel home-ledger-band">' +
          '<div class="ledger-today">' +
            '<div class="ledger-today-top">' +
              '<span class="ledger-today-label">今日已刷</span>' +
              '<span class="ledger-today-val tabular">' + todayTotal + '</span>' +
              '<span class="ledger-today-sub">' + (todayTotal === 0 ? '今日还没刷' : todayParts.join(' · ')) + '</span>' +
            '</div>' +
            '<div class="ledger-mini-list">' +
              '<div class="ledger-mini-row">' +
                '<span class="ledger-mini-label">总覆盖率</span>' +
                '<span class="ledger-mini-right">' +
                  '<span class="ledger-mini-sub tabular">已练 ' + totalPracticed + ' / ' + totalPool + '</span>' +
                  '<span class="ledger-mini-val tabular">' + totalCovPct + '%</span>' +
                '</span>' +
              '</div>' +
              '<div class="ledger-mini-row">' +
                '<span class="ledger-mini-label">累计作答</span>' +
                '<span class="ledger-mini-right">' +
                  '<span class="ledger-mini-val tabular">' + totalAttempts + '</span>' +
                '</span>' +
              '</div>' +
              '<div class="ledger-mini-row">' +
                '<span class="ledger-mini-label">待清错题</span>' +
                '<span class="ledger-mini-right">' +
                  (wrongParts.length ? '<span class="ledger-mini-sub tabular">' + wrongParts.join(' · ') + '</span>' : '') +
                  '<span class="ledger-mini-val tabular">' + totalWrong + '</span>' +
                '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          renderActivity(mgStore, enStore, customItems, nowMs, showMg, showEn) +
        '</section>' +

        renderProfileStrip() +
        renderFooterTools(hiddenBuiltins) +
      '</main>';
  }

  function onClick(e) {
    var axisBtn = e.target.closest('.axis-btn[data-axis]');
    if (axisBtn) {
      var axis = axisBtn.getAttribute('data-axis');
      var val = Number(axisBtn.getAttribute('data-val'));
      var next = Core.loadProfile();
      next[axis] = next[axis] === val ? 0 : val;
      Core.saveProfile(next);
      var nextCode = Core.formatProfileCode(next);
      render();
      if (hostCtx && hostCtx.showToast) {
        hostCtx.showToast(nextCode === '默认' ? '已恢复默认 · 下轮生效' : '已设为 ' + nextCode + ' · 下轮生效');
      }
      return;
    }
    var resetBtn = e.target.closest('.profile-reset-btn');
    if (resetBtn) {
      Core.saveProfile({ version: 1, ei: 0, sn: 0, tf: 0, jp: 0 });
      render();
      if (hostCtx && hostCtx.showToast) hostCtx.showToast('已恢复默认 · 下轮生效');
      return;
    }
    var restoreBtn = e.target.closest('[data-restore-bank]');
    if (restoreBtn && hostCtx && hostCtx.restoreBuiltinBank) {
      hostCtx.restoreBuiltinBank(restoreBtn.getAttribute('data-restore-bank'));
      return;
    }
    var act = e.target.closest('[data-action="importJson"]');
    if (act && hostCtx && hostCtx.openImportDialog) {
      hostCtx.openImportDialog();
      return;
    }
    var col = e.target.closest('.mastery-col');
    if (col) {
      var bank = col.getAttribute('data-jump-bank');
      var unit = col.getAttribute('data-jump-unit');
      var label = col.getAttribute('data-jump-label');
      if (bank && unit && hostCtx && hostCtx.switchBank) {
        var opts = bank === 'maogai' ? { chapter: unit } : (bank === 'english' ? { group: unit } : { unit: unit });
        var toastFn = hostCtx.showToast;
        hostCtx.switchBank(bank, 'browse', opts);
        if (toastFn && label) toastFn('已筛选：' + label);
        return;
      }
      var tip = col.getAttribute('title');
      if (tip && hostCtx && hostCtx.showToast) hostCtx.showToast(tip);
      return;
    }
    var go = e.target.closest('[data-go-bank]');
    if (!go || !hostCtx || !hostCtx.switchBank) return;
    hostCtx.switchBank(go.getAttribute('data-go-bank'), go.getAttribute('data-go-view') || 'home');
  }

  function onDragOver(e) {
    if (!mounted || !appEl) return;
    e.preventDefault();
    appEl.classList.add('is-drop-active');
  }

  function onDragLeave(e) {
    if (!mounted || !appEl) return;
    if (e.target === appEl) appEl.classList.remove('is-drop-active');
  }

  function onDrop(e) {
    if (!mounted || !appEl) return;
    e.preventDefault();
    appEl.classList.remove('is-drop-active');
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file && hostCtx && hostCtx.importJsonFile) hostCtx.importJsonFile(file);
  }

  function mount(container, ctx) {
    appEl = container;
    hostCtx = ctx || {};
    mounted = true;
    appEl.addEventListener('click', onClick);
    appEl.addEventListener('dragover', onDragOver);
    appEl.addEventListener('dragleave', onDragLeave);
    appEl.addEventListener('drop', onDrop);
    render();
  }

  function unmount() {
    if (!mounted) return;
    if (appEl) {
      appEl.removeEventListener('click', onClick);
      appEl.removeEventListener('dragover', onDragOver);
      appEl.removeEventListener('dragleave', onDragLeave);
      appEl.removeEventListener('drop', onDrop);
      appEl.classList.remove('is-drop-active');
    }
    mounted = false;
    appEl = null;
    hostCtx = null;
  }

  window.ExamQuizModules = window.ExamQuizModules || {};
  window.ExamQuizModules.home = { mount: mount, unmount: unmount };
})();
