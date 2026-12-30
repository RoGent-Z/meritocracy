/* 基础学术英语分页：仅保留 随机刷题（50 题）/ 错题本 / 题库 */
(function () {
  'use strict';

  var BANK_KEY = 'english';
  var QUIZ_SIZE = 50;
  var WHEEL_COOLDOWN_MS = 220;

  var Core = window.QuizCore;
  var Icons = window.QuizIcons;
  var BANK = window.EXAM_QUIZ_BANKS[BANK_KEY];
  var QUESTIONS = BANK.questions;
  var BY_ID = Object.create(null);
  QUESTIONS.forEach(function (q) { BY_ID[q.id] = q; });

  var store = Core.loadStore(BANK_KEY);
  var appEl = null;
  var hostCtx = null;
  var mounted = false;
  var lastNotifiedView = null;
  var lastWheelAt = 0;
  var pendingViewEnter = false;

  var GROUP_ORDER = ['g01', 'g02', 'g03', 'g04', 'g05', 'g06', 'g07', 'g08', 'g09', 'g10'];
  var GROUP_TICKS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  var GROUP_LABEL_MAP = Object.create(null);
  QUESTIONS.forEach(function (q) {
    if (q.groupId && !GROUP_LABEL_MAP[q.groupId]) GROUP_LABEL_MAP[q.groupId] = q.group || q.groupId;
  });
  var ARC_LEN = Math.PI * 62;
  var RING_C = 2 * Math.PI * 50;

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function renderScoreArc(estScore, margin) {
    var trackD = 'M 18 80 A 62 62 0 0 1 142 80';
    var lenStr = ARC_LEN.toFixed(2);
    if (estScore === null) {
      return (
        '<div class="score-arc-wrap">' +
          '<svg class="score-arc-svg" viewBox="0 0 160 92" aria-hidden="true">' +
            '<path class="score-arc-track is-empty" d="' + trackD + '" />' +
          '</svg>' +
          '<div class="score-arc-readout">' +
            '<span class="score-arc-val tabular">—</span>' +
            '<span class="score-arc-meta tabular">/ 100</span>' +
          '</div>' +
        '</div>' +
        '<span class="score-arc-caption">暂无估分</span>'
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
      '<div class="score-arc-wrap">' +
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
      '<span class="score-arc-caption">推测得分</span>'
    );
  }

  function renderMasteryStrip() {
    var rows = Core.computeGroupMastery(QUESTIONS, store && store.stats, 'groupId', 'group', GROUP_ORDER);
    var seenUnits = 0;
    var cols = rows.map(function (item, idx) {
      if (item.practiced > 0) seenUnits += 1;
      var label = item.label || item.id;
      var parts = [];
      if (item.wrong > 0) parts.push('错 ' + item.wrong);
      if (item.right > 0) parts.push('对 ' + item.right);
      var tip = label + (parts.length ? ' · ' + parts.join(' ') : '');
      return (
        '<button type="button" class="mastery-col" data-jump-group="' + item.id + '" title="' + Core.escapeHtml(tip) + '" aria-label="' + Core.escapeHtml(tip) + '">' +
          '<div class="mastery-bar-slot">' +
            (item.unseen > 0 ? '<span class="mastery-seg is-unseen" style="flex:' + item.unseen + ' 1 0"></span>' : '') +
            (item.wrong > 0 ? '<span class="mastery-seg is-bad" style="flex:' + item.wrong + ' 1 0"></span>' : '') +
            (item.right > 0 ? '<span class="mastery-seg is-ok" style="flex:' + item.right + ' 1 0"></span>' : '') +
          '</div>' +
          '<span class="mastery-tick">' + Core.escapeHtml(GROUP_TICKS[idx] || '') + '</span>' +
        '</button>'
      );
    }).join('');
    return (
      '<div class="mastery-block">' +
        '<div class="mastery-head">' +
          '<span class="mastery-title">分组掌握（已涉 ' + seenUnits + ' / ' + GROUP_ORDER.length + '）</span>' +
          '<span class="mastery-legend">' +
            '<span><i style="background:var(--surface-muted);border:1px solid var(--border-strong)"></i>未做</span>' +
            '<span><i style="background:var(--bad)"></i>错</span>' +
            '<span><i style="background:var(--ok)"></i>对</span>' +
          '</span>' +
        '</div>' +
        '<div class="mastery-strip is-tall">' + cols + '</div>' +
      '</div>'
    );
  }

  function renderResultRing(accuracy, correct, total) {
    var pct = clamp(accuracy, 0, 100);
    var arcLen = (pct / 100) * RING_C;
    var stateCls = pct >= 60 ? 'is-pass' : 'is-fail';
    return (
      '<div class="result-ring-wrap ' + stateCls + '">' +
        '<svg class="result-ring-svg" viewBox="0 0 120 120" aria-hidden="true">' +
          '<circle class="result-ring-track" cx="60" cy="60" r="50" />' +
          '<circle class="result-ring-fill" cx="60" cy="60" r="50" ' +
            'stroke-dasharray="' + arcLen.toFixed(2) + ' ' + RING_C.toFixed(2) + '" />' +
        '</svg>' +
        '<div class="result-ring-readout">' +
          '<span class="result-ring-num tabular">' + pct + '%</span>' +
          '<span class="result-ring-den tabular">' + correct + ' / ' + total + '</span>' +
        '</div>' +
      '</div>'
    );
  }

  var ui = {
    view: 'home', // home | quiz | result | wrong | browse
    navOpen: false,
    session: null,
    lastResult: null,
    wrong: {
      search: '',
      showAnswers: true,
    },
    browse: {
      search: '',
      group: 'all',
      showAnswers: true,
      page: 1,
      pageSize: 25,
    },
  };

  function showToast(msg) {
    if (hostCtx && hostCtx.showToast) hostCtx.showToast(msg);
  }

  function persist() {
    Core.saveStore(BANK_KEY, store);
  }

  function saveActiveSession() {
    if (!ui.session) {
      store.activeSession = null;
    } else {
      store.activeSession = {
        mode: ui.session.mode,
        title: ui.session.title,
        itemIds: ui.session.itemIds.slice(),
        index: ui.session.index,
        drafts: ui.session.drafts,
        results: ui.session.results,
        optionOrders: ui.session.optionOrders || {},
      };
    }
    persist();
  }

  function renderBlankSentence(title, slotText, slotClass) {
    var esc = Core.escapeHtml(title);
    var slot = slotText
      ? '<span class="blank-slot ' + (slotClass || '') + '">' + Core.escapeHtml(slotText) + '</span>'
      : '<span class="blank-slot">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>';
    return esc.replace(/_{2,}/, slot);
  }

  function startRandomRound() {
    var roundId = Core.advanceRound(store);
    var built = Core.buildProportionalQuiz(
      QUESTIONS,
      store.stats,
      ['single'],
      QUIZ_SIZE,
      Math.random,
      { now: Date.now(), currentRound: roundId, groupField: 'groupId', materialMode: 'vocab', profile: Core.loadProfile() }
    );
    ui.session = {
      mode: 'random',
      title: '随机刷题',
      itemIds: built.items.map(function (q) { return q.id; }),
      index: 0,
      drafts: {},
      results: {},
      optionOrders: Core.buildOptionOrders(built.items, Math.random),
    };
    saveActiveSession();
    ui.navOpen = false;
    ui.view = 'quiz';
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function startWrongRound(items) {
    var list = (items || []).filter(Boolean);
    if (!list.length) {
      showToast('当前没有错题');
      return;
    }
    ui.session = {
      mode: 'wrong',
      title: '错题重练',
      itemIds: Core.shuffleArray(list).map(function (q) { return q.id; }),
      index: 0,
      drafts: {},
      results: {},
      optionOrders: Core.buildOptionOrders(list, Math.random),
    };
    saveActiveSession();
    ui.navOpen = false;
    ui.view = 'quiz';
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function resumeSession() {
    var saved = store.activeSession;
    if (!saved || !Array.isArray(saved.itemIds) || !saved.itemIds.length) return;
    var validIds = saved.itemIds.filter(function (id) { return Boolean(BY_ID[id]); });
    if (!validIds.length) {
      store.activeSession = null;
      persist();
      return;
    }
    ui.session = {
      mode: saved.mode || 'random',
      title: saved.title || '随机刷题',
      itemIds: validIds,
      index: Math.min(Math.max(0, saved.index || 0), validIds.length - 1),
      drafts: saved.drafts || {},
      results: saved.results || {},
      optionOrders: saved.optionOrders && typeof saved.optionOrders === 'object' ? saved.optionOrders : {},
    };
    ui.navOpen = false;
    ui.view = 'quiz';
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function submitAnswer(q, userAnswer) {
    var sess = ui.session;
    if (!sess || sess.results[q.id]) return;
    var prevWeight = Core.computeQuestionWeight(store.stats[q.id]);
    var graded = Core.gradeQuestion(q, userAnswer);
    var nextStat = Core.recordAnswer(store, q.id, graded.isCorrect);
    sess.drafts[q.id] = userAnswer;
    sess.results[q.id] = {
      answered: true,
      isCorrect: graded.isCorrect,
      userAnswer: graded.normalizedUser,
      expected: graded.expected,
      prevWeight: prevWeight,
      nextWeight: nextStat.weight,
    };
    saveActiveSession();
    render();
  }

  function moveQuestion(delta) {
    var sess = ui.session;
    if (!sess) return false;
    var next = sess.index + delta;
    if (next < 0 || next >= sess.itemIds.length) return false;
    sess.index = next;
    saveActiveSession();
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return true;
  }

  function finishRound() {
    var sess = ui.session;
    if (!sess) return;
    var items = sess.itemIds.map(function (id) { return BY_ID[id]; }).filter(Boolean);
    var correctCount = 0;
    var wrongItems = [];
    items.forEach(function (q) {
      var res = sess.results[q.id];
      if (res && res.isCorrect) correctCount += 1;
      else wrongItems.push(q);
    });

    ui.lastResult = {
      title: sess.title,
      total: items.length,
      answered: Object.keys(sess.results).length,
      correct: correctCount,
      accuracy: items.length ? Math.round((correctCount / items.length) * 100) : 0,
      wrongItems: wrongItems,
      results: sess.results,
    };

    ui.session = null;
    ui.navOpen = false;
    store.activeSession = null;
    persist();
    ui.view = 'result';
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderSubnav() {
    var wrongCount = store.wrongIds.filter(function (id) { return Boolean(BY_ID[id]); }).length;
    var tabs = [
      { id: 'home', label: '随机刷题' },
      { id: 'wrong', label: '错题本', badge: wrongCount },
      { id: 'browse', label: '题库', badge: QUESTIONS.length },
    ];
    return (
      '<nav class="subnav-bar" aria-label="基础学术英语功能分页">' +
        '<div class="subnav-inner">' +
          tabs.map(function (t) {
            var active = ui.view === t.id || ((ui.view === 'quiz' || ui.view === 'result') && t.id === 'home');
            return '<button type="button" class="subnav-tab ' + (active ? 'is-active' : '') + '" data-nav="' + t.id + '">' +
              '<span class="bank-tab-name" data-label="' + t.label + '">' + t.label + '</span>' +
              (typeof t.badge === 'number' && t.badge > 0 ? '<span class="tab-badge">' + t.badge + '</span>' : '') +
            '</button>';
          }).join('') +
        '</div>' +
      '</nav>'
    );
  }

  var TYPE_SPECS = [
    { type: 'single', label: '词汇填空', maxScore: 100, prior: 0.25 },
  ];

  function renderTypeStatsSection(bd) {
    var r = bd.rows[0];
    var accText = r.accuracy === null ? '—' : r.accuracy.toFixed(1) + '%';
    var estText = r.estimatedScore === null
      ? '—'
      : '<strong>' + r.estimatedScore.toFixed(1) + '</strong> ' +
        '<span class="score-den">' + (r.scoreMargin !== null ? '± ' + r.scoreMargin.toFixed(1) + ' ' : '') + '/ ' + r.maxScore + '</span>';
    return (
      '<div class="folio-section">' +
        '<div class="folio-section-head"><span>题型统计</span></div>' +
        '<div class="table-wrap"><table class="data-table">' +
          '<thead><tr><th>题型</th><th>总覆盖率</th><th>正确率</th><th>加权推测得分</th></tr></thead>' +
          '<tbody>' +
            '<tr class="is-total-row">' +
              '<td>' + r.label + '</td>' +
              '<td class="cov-cell">' +
                '<div class="cov-top tabular"><span>' + r.practiced + ' / ' + r.total + '</span><span>' + r.coverage.toFixed(1) + '%</span></div>' +
                '<div class="cov-bar"><div class="cov-fill" style="width:' + Math.min(100, r.coverage) + '%"></div></div>' +
              '</td>' +
              '<td class="tabular">' + accText + '</td>' +
              '<td class="tabular">' + estText + '</td>' +
            '</tr>' +
          '</tbody>' +
        '</table></div>' +
      '</div>'
    );
  }

  function renderHome() {
    var ov = Core.computeOverview(QUESTIONS, store);
    var bd = Core.computeTypeBreakdown(QUESTIONS, TYPE_SPECS, store);
    var accText = ov.totalAttempts > 0 ? ov.accuracy + '%' : '—';
    var saved = store.activeSession && Array.isArray(store.activeSession.itemIds) && store.activeSession.itemIds.length
      ? store.activeSession
      : null;
    var savedDone = saved ? Object.keys(saved.results || {}).length : 0;
    var savedLeft = saved ? Math.max(0, saved.itemIds.length - savedDone) : 0;

    return (
      '<main class="app-main is-narrow">' +
        '<section class="panel folio-sheet">' +
          '<div class="folio-hero">' +
            '<div class="folio-hero-main">' +
              '<h1 class="folio-title">基础学术英语</h1>' +
              '<div class="folio-actions">' +
                (saved
                  ? '<button type="button" class="btn btn-primary btn-lg" data-action="resume">' +
                      '继续上次（' + ((saved.index || 0) + 1) + ' / ' + saved.itemIds.length + '）</button>' +
                    '<button type="button" class="btn btn-secondary btn-lg" data-action="startRandom">新抽 ' + QUIZ_SIZE + ' 题</button>'
                  : '<button type="button" class="btn btn-primary btn-lg" data-action="startRandom">' +
                      '开始随机刷题（' + QUIZ_SIZE + ' 题）</button>') +
              '</div>' +
              (saved ? '<div class="folio-resume-note tabular">还剩 ' + savedLeft + ' 题未答</div>' : '') +
            '</div>' +
            '<div class="folio-hero-gauge">' +
              renderScoreArc(bd.rows[0].estimatedScore, bd.rows[0].scoreMargin) +
            '</div>' +
          '</div>' +

          '<div class="folio-inline-stats">' +
            '<div class="folio-stat"><span class="stat-label">已练题量</span><span class="folio-stat-val tabular">' + ov.practiced + ' / ' + ov.total + '</span></div>' +
            '<div class="folio-stat"><span class="stat-label">未练题量</span><span class="folio-stat-val tabular">' + ov.unpracticed + '</span></div>' +
            '<div class="folio-stat"><span class="stat-label">累计正确率</span><span class="folio-stat-val tabular">' + accText + '</span></div>' +
            '<div class="folio-stat"><span class="stat-label">错题本</span><span class="folio-stat-val tabular">' + ov.wrongCount + '</span></div>' +
          '</div>' +

          renderTypeStatsSection(bd) +

          '<div class="folio-section">' +
            renderMasteryStrip() +
          '</div>' +

          '<div class="folio-section custom-bank-ops">' +
            '<button type="button" class="btn btn-danger btn-sm" data-action="removeBuiltin">移除课程</button>' +
          '</div>' +
        '</section>' +
      '</main>'
    );
  }

  function renderQuiz() {
    var sess = ui.session;
    if (!sess) return renderHome();
    var q = BY_ID[sess.itemIds[sess.index]];
    if (!q) return renderHome();

    var res = sess.results[q.id] || null;
    var draft = sess.drafts[q.id];
    var optionKeys = Core.getOptionOrder(q, sess.optionOrders);
    var answeredCount = Object.keys(sess.results).length;
    var isLast = sess.index === sess.itemIds.length - 1;

    var optionsHtml = '<div class="options-list">' +
      optionKeys.map(function (key, pos) {
        var displayKey = String.fromCharCode(65 + pos);
        var isSelected = draft === key;
        var cls = 'option-btn';
        var disabled = '';
        if (res) {
          disabled = ' disabled';
          var isCorrectOpt = key === q.answer;
          if (isSelected && isCorrectOpt) cls += ' is-correct';
          else if (isSelected && !isCorrectOpt) cls += ' is-wrong';
          else if (!isSelected && isCorrectOpt) cls += ' is-missed';
        }
        return (
          '<button type="button" class="' + cls + '" data-option="' + key + '"' + disabled + '>' +
            '<span class="option-key is-single">' + displayKey + '</span>' +
            '<span class="option-text en-option-word">' + Core.escapeHtml(q.options[key]) + '</span>' +
          '</button>'
        );
      }).join('') +
    '</div>';

    var feedbackHtml = '';
    if (res) {
      feedbackHtml =
        '<div class="feedback-box ' + (res.isCorrect ? 'is-ok' : 'is-bad') + '">' +
          '<div class="feedback-head">' +
            '<span>' + (res.isCorrect ? '回答正确' : '回答有误') + '</span>' +
          '</div>' +
          '<div class="feedback-body"><strong>' + Core.escapeHtml(q.term) + '</strong> — ' + Core.escapeHtml(q.meaning) + '</div>' +
        '</div>';
    }

    var navDots = sess.itemIds.map(function (id, idx) {
      var cls = 'nav-dot';
      if (idx === sess.index) cls += ' is-current';
      if (sess.results[id]) cls += sess.results[id].isCorrect ? ' is-ok' : ' is-bad';
      return '<button type="button" class="' + cls + '" data-jump="' + idx + '">' + (idx + 1) + '</button>';
    }).join('');

    return (
      '<main class="app-main">' +
        '<div class="quiz-topbar">' +
          '<div class="quiz-meta-left">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="backHome">' + Icons.icon('arrowLeft', { size: 15 }) + '返回</button>' +
            (sess.mode === 'wrong' ? '<span class="quiz-tag">' + Core.escapeHtml(sess.title) + '</span>' : '') +
            '<span class="quiz-counter tabular">' + (sess.index + 1) + ' / ' + sess.itemIds.length + '</span>' +
          '</div>' +
          '<div class="quiz-meta-left">' +
            '<span class="stat-meta tabular">已答 ' + answeredCount + ' / ' + sess.itemIds.length + '</span>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="finish">结束本轮</button>' +
          '</div>' +
        '</div>' +

        '<div class="progress-track" style="margin-bottom:var(--space-4)"><div class="progress-fill" style="width:' + Math.round((answeredCount / sess.itemIds.length) * 100) + '%"></div></div>' +

        '<div class="quiz-layout">' +
          '<section class="panel question-card" id="questionCard">' +
            '<div class="browse-item-head">' +
              '<div class="browse-tags">' +
                '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.group) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="question-stem en-sentence">' +
              renderBlankSentence(q.title, res ? q.answerText : '', res ? (res.isCorrect ? 'is-ok' : 'is-bad') : '') +
            '</div>' +
            optionsHtml +
            feedbackHtml +
            '<div class="quiz-footer">' +
              '<button type="button" class="btn btn-secondary" data-action="prevQ" ' + (sess.index === 0 ? 'disabled' : '') + '>' + Icons.icon('chevronLeft', { size: 16 }) + '上一题</button>' +
              (isLast
                ? '<button type="button" class="btn btn-primary" data-action="finish">查看本轮结果</button>'
                : '<button type="button" class="btn btn-primary" data-action="nextQ">下一题' + Icons.icon('chevronRight', { size: 16 }) + '</button>') +
            '</div>' +
          '</section>' +

          '<div class="nav-sheet-backdrop' + (ui.navOpen ? ' is-open' : '') + '" data-action="closeNavSheet"></div>' +
          '<aside class="quiz-sidebar' + (ui.navOpen ? ' is-open' : '') + '">' +
            '<div class="sidebar-head">' +
              '<span>题号</span>' +
              '<span class="tabular">' + answeredCount + ' / ' + sess.itemIds.length + '</span>' +
              '<button type="button" class="icon-btn nav-sheet-close" data-action="closeNavSheet" aria-label="关闭题号">' + Icons.icon('x', { size: 16 }) + '</button>' +
            '</div>' +
            '<div class="nav-grid">' + navDots + '</div>' +
          '</aside>' +
        '</div>' +
        '<nav class="quiz-dock" aria-label="刷题操作">' +
          '<button type="button" class="btn btn-secondary" data-action="prevQ" ' + (sess.index === 0 ? 'disabled' : '') + '>' + Icons.icon('chevronLeft', { size: 16 }) + '上一题</button>' +
          '<button type="button" class="btn btn-ghost quiz-dock-nav-btn tabular" data-action="toggleNavSheet" aria-expanded="' + (ui.navOpen ? 'true' : 'false') + '">题号 ' + (sess.index + 1) + '/' + sess.itemIds.length + '</button>' +
          (isLast
            ? '<button type="button" class="btn btn-primary" data-action="finish">看结果</button>'
            : '<button type="button" class="btn btn-primary" data-action="nextQ">下一题' + Icons.icon('chevronRight', { size: 16 }) + '</button>') +
        '</nav>' +
      '</main>'
    );
  }

  function renderResult() {
    var r = ui.lastResult;
    if (!r) return renderHome();

    var resultHeading = r.wrongItems.length === 0
      ? '本轮全对'
      : (r.answered < r.total
          ? '错题与未答 ' + r.wrongItems.length + ' 题'
          : '错 ' + r.wrongItems.length + ' 题，已入错题本');

    var wrongHtml = r.wrongItems.length
      ? '<div class="list-stack">' + r.wrongItems.map(function (q) {
          var res = r.results[q.id] || {};
          var userStr = res.answered ? res.userAnswer + ' (' + (q.options[res.userAnswer] || '') + ')' : '未作答';
          return (
            '<div class="browse-item">' +
              '<div class="browse-item-head">' +
                '<div class="browse-tags">' +
                  '<span class="en-word-tag">' + Core.escapeHtml(q.term) + '</span>' +
                  '<span class="stat-meta">' + Core.escapeHtml(q.meaning) + '</span>' +
                '</div>' +
              '</div>' +
              '<div class="browse-stem" style="font-family:Georgia,serif">' + renderBlankSentence(q.title, q.answerText, 'is-ok') + '</div>' +
              '<div class="browse-answer-bar">' +
                '你的作答：<strong style="color:var(--bad)">' + Core.escapeHtml(userStr) + '</strong> &nbsp;·&nbsp; ' +
                '正确词汇：<strong style="color:var(--ok)">' + Core.escapeHtml(q.answerText) + '</strong>' +
              '</div>' +
            '</div>'
          );
        }).join('') + '</div>'
      : '<div class="panel empty-state"><div class="empty-state-title">本轮全对</div></div>';

    return (
      '<main class="app-main is-narrow">' +
        '<section class="panel result-hero">' +
          renderResultRing(r.accuracy, r.correct, r.total) +
          '<div>' +
            '<h1 class="hero-heading" style="font-size:24px;margin:0 0 var(--space-3)">' + Core.escapeHtml(resultHeading) + '</h1>' +
            '<div class="hero-actions">' +
              (r.wrongItems.length ? '<button type="button" class="btn btn-primary" data-action="retryResultWrongs">重练这 ' + r.wrongItems.length + ' 题</button>' : '') +
              '<button type="button" class="btn btn-secondary" data-action="startRandom">再来 ' + QUIZ_SIZE + ' 题</button>' +
              '<button type="button" class="btn btn-ghost" data-nav="home">返回</button>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section>' +
          '<h2 class="section-title">错题与未答（' + r.wrongItems.length + '）</h2>' +
          wrongHtml +
        '</section>' +
      '</main>'
    );
  }

  function renderWrong() {
    var kw = ui.wrong.search.trim().toLowerCase();
    var allWrong = store.wrongIds.map(function (id) { return BY_ID[id]; }).filter(Boolean);
    var filtered = kw
      ? allWrong.filter(function (q) {
          return (q.term + ' ' + q.meaning + ' ' + q.title).toLowerCase().indexOf(kw) !== -1;
        })
      : allWrong;

    var listHtml = filtered.length
      ? '<div class="list-stack">' + filtered.map(function (q) {
          var s = store.stats[q.id] || {};
          return (
            '<div class="browse-item">' +
              '<div class="browse-item-head">' +
                '<div class="browse-tags">' +
                  '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.group) + '</span>' +
                  '<span class="stat-meta tabular">错 ' + (s.wrongCount || 0) + ' · 对 ' + (s.correctCount || 0) + '</span>' +
                '</div>' +
                '<div class="hero-actions">' +
                  '<button type="button" class="btn btn-secondary btn-sm" data-practice-one="' + q.id + '">练习</button>' +
                  '<button type="button" class="btn btn-ghost btn-sm" data-remove-wrong="' + q.id + '">移出</button>' +
                '</div>' +
              '</div>' +
              '<div class="browse-stem" style="font-family:Georgia,serif">' +
                (ui.wrong.showAnswers ? renderBlankSentence(q.title, q.answerText, 'is-ok') : Core.escapeHtml(q.title)) +
              '</div>' +
              (ui.wrong.showAnswers ? '<div class="browse-answer-bar"><strong class="en-word-tag">' + Core.escapeHtml(q.term) + '</strong> — ' + Core.escapeHtml(q.meaning) + '</div>' : '') +
            '</div>'
          );
        }).join('') + '</div>'
      : '<div class="panel empty-state"><div class="empty-state-title">' + (allWrong.length ? '无匹配错题' : '目前没有待清错题') + '</div></div>';

    return (
      '<main class="app-main is-narrow">' +
        '<div class="section-row">' +
          '<h1 class="section-title" style="font-size:22px">错题本（' + allWrong.length + '）</h1>' +
          '<div class="hero-actions">' +
            (filtered.length ? '<button type="button" class="btn btn-primary btn-sm" data-action="startWrongAll">重练错题</button>' : '') +
            (allWrong.length ? '<button type="button" class="btn btn-danger btn-sm" data-action="clearWrong">清空</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="toolbar">' +
          '<div class="search-wrap">' + Icons.icon('search', { size: 16 }) +
            '<input type="search" class="text-input" id="wrongSearch" placeholder="搜索英文词汇、例句或中文释义…" value="' + Core.escapeHtml(ui.wrong.search) + '" />' +
          '</div>' +
          '<label class="toggle-switch">' +
            '<input type="checkbox" id="wrongShowAns" ' + (ui.wrong.showAnswers ? 'checked' : '') + ' />' +
            '<span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span>' +
            '<span>显示答案</span>' +
          '</label>' +
        '</div>' +
        listHtml +
      '</main>'
    );
  }

  function renderBrowse() {
    var kw = ui.browse.search.trim().toLowerCase();
    var grpFiltered = ui.browse.group === 'all'
      ? QUESTIONS
      : QUESTIONS.filter(function (q) { return q.groupId === ui.browse.group; });
    var filtered = grpFiltered.filter(function (q) {
      if (!kw) return true;
      var hay = (q.term + ' ' + q.meaning + ' ' + q.title + ' ' + Object.values(q.options || {}).join(' ')).toLowerCase();
      return hay.indexOf(kw) !== -1;
    });
    var totalPages = Math.max(1, Math.ceil(filtered.length / ui.browse.pageSize));
    ui.browse.page = Math.min(Math.max(1, ui.browse.page), totalPages);
    var start = (ui.browse.page - 1) * ui.browse.pageSize;
    var slice = filtered.slice(start, start + ui.browse.pageSize);

    var groupJumpHtml =
      '<div class="chapter-jump-row" role="group" aria-label="按分组筛选">' +
        '<button type="button" class="chapter-jump-btn' + (ui.browse.group === 'all' ? ' is-active' : '') + '" data-browse-group="all" title="全部分组">全部</button>' +
        GROUP_ORDER.map(function (id, idx) {
          var active = ui.browse.group === id;
          var fullLabel = GROUP_LABEL_MAP[id] || GROUP_TICKS[idx];
          return '<button type="button" class="chapter-jump-btn' + (active ? ' is-active' : '') + '" data-browse-group="' + id + '" title="' + Core.escapeHtml(fullLabel) + '">' + GROUP_TICKS[idx] + '</button>';
        }).join('') +
        (ui.browse.group !== 'all'
          ? '<span class="chapter-jump-label">' + Core.escapeHtml(GROUP_LABEL_MAP[ui.browse.group] || ui.browse.group) + '</span>'
          : '') +
      '</div>';

    var rows = slice.length
      ? slice.map(function (q) {
          var optsHtml = '<div class="browse-options">' + Object.keys(q.options).map(function (k) {
            var isAns = ui.browse.showAnswers && k === q.answer;
            return '<div class="browse-opt ' + (isAns ? 'is-answer' : '') + '">' + k + '. ' + Core.escapeHtml(q.options[k]) + '</div>';
          }).join('') + '</div>';
          return (
            '<div class="browse-item">' +
              '<div class="browse-item-head">' +
                '<div class="browse-tags">' +
                  '<span class="en-word-tag">' + (ui.browse.showAnswers ? Core.escapeHtml(q.term) : '••••') + '</span>' +
                  '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.group) + '</span>' +
                '</div>' +
              '</div>' +
              '<div class="browse-stem" style="font-family:Georgia,serif">' + (ui.browse.showAnswers ? renderBlankSentence(q.title, q.answerText, 'is-ok') : Core.escapeHtml(q.title)) + '</div>' +
              optsHtml +
              (ui.browse.showAnswers ? '<div class="browse-answer-bar">释义：<strong>' + Core.escapeHtml(q.meaning) + '</strong></div>' : '') +
            '</div>'
          );
        }).join('')
      : '<div class="panel empty-state"><div class="empty-state-title">没有匹配词汇</div></div>';

    return (
      '<main class="app-main">' +
        '<div class="section-row">' +
          '<h1 class="section-title" style="font-size:22px">题库（' + filtered.length + ' / ' + QUESTIONS.length + '）</h1>' +
          '<label class="toggle-switch">' +
            '<input type="checkbox" id="browseShowAns" ' + (ui.browse.showAnswers ? 'checked' : '') + ' />' +
            '<span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span>' +
            '<span>显示答案</span>' +
          '</label>' +
        '</div>' +
        groupJumpHtml +
        '<div class="toolbar">' +
          '<div class="search-wrap">' + Icons.icon('search', { size: 16 }) +
            '<input type="search" class="text-input" id="browseSearch" placeholder="搜索英文词汇、例句或中文释义…" value="' + Core.escapeHtml(ui.browse.search) + '" />' +
          '</div>' +
        '</div>' +
        '<div class="list-stack">' + rows + '</div>' +
        (totalPages > 1
          ? '<div class="pager">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-page="-1" ' + (ui.browse.page <= 1 ? 'disabled' : '') + '>上一页</button>' +
              '<span>第 ' + ui.browse.page + ' / ' + totalPages + ' 页</span>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-page="1" ' + (ui.browse.page >= totalPages ? 'disabled' : '') + '>下一页</button>' +
            '</div>'
          : '') +
      '</main>'
    );
  }

  function render() {
    if (!mounted || !appEl) return;
    if (hostCtx && hostCtx.onViewChange && ui.view !== lastNotifiedView) {
      lastNotifiedView = ui.view;
      hostCtx.onViewChange(ui.view);
    }
    var body;
    if (ui.view === 'quiz') body = renderQuiz();
    else if (ui.view === 'result') body = renderResult();
    else if (ui.view === 'wrong') body = renderWrong();
    else if (ui.view === 'browse') body = renderBrowse();
    else body = renderHome();

    if (document.body && document.body.classList) {
      document.body.classList.toggle('has-quiz-dock', mounted && ui.view === 'quiz' && Boolean(ui.session));
    }
    if (pendingViewEnter) {
      body = body.replace(/^<main class="app-main([^"]*)"/, '<main class="app-main$1 is-view-entering"');
      pendingViewEnter = false;
    }
    appEl.innerHTML = renderSubnav() + body;
    bindInputs();
  }

  function bindInputs() {
    var wrongSearch = document.getElementById('wrongSearch');
    if (wrongSearch) {
      wrongSearch.addEventListener('input', function (e) {
        var pos = e.target.selectionStart;
        ui.wrong.search = e.target.value;
        render();
        var next = document.getElementById('wrongSearch');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }
    var wrongShowAns = document.getElementById('wrongShowAns');
    if (wrongShowAns) {
      wrongShowAns.addEventListener('change', function (e) {
        ui.wrong.showAnswers = e.target.checked;
        render();
      });
    }

    var browseSearch = document.getElementById('browseSearch');
    if (browseSearch) {
      browseSearch.addEventListener('input', function (e) {
        var pos = e.target.selectionStart;
        ui.browse.search = e.target.value;
        ui.browse.page = 1;
        render();
        var next = document.getElementById('browseSearch');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }
    var browseShowAns = document.getElementById('browseShowAns');
    if (browseShowAns) {
      browseShowAns.addEventListener('change', function (e) {
        ui.browse.showAnswers = e.target.checked;
        render();
      });
    }
  }

  function onClick(e) {
    var col = e.target.closest('.mastery-col');
    if (col) {
      var grpId = col.getAttribute('data-jump-group');
      if (grpId && GROUP_LABEL_MAP[grpId]) {
        ui.browse.group = grpId;
        ui.browse.search = '';
        ui.browse.page = 1;
        pendingViewEnter = true;
        ui.view = 'browse';
        render();
        showToast('已筛选：' + GROUP_LABEL_MAP[grpId]);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      var tip = col.getAttribute('title');
      if (tip) showToast(tip);
      return;
    }

    var navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      e.preventDefault();
      var targetNav = navBtn.getAttribute('data-nav');
      if (ui.view === 'quiz' && ui.session) saveActiveSession();
      ui.navOpen = false;
      pendingViewEnter = targetNav !== ui.view;
      ui.view = targetNav;
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    var optBtn = e.target.closest('[data-option]');
    if (optBtn && ui.session) {
      var q = BY_ID[ui.session.itemIds[ui.session.index]];
      if (!q || ui.session.results[q.id]) return;
      submitAnswer(q, optBtn.getAttribute('data-option'));
      return;
    }

    var jumpBtn = e.target.closest('[data-jump]');
    if (jumpBtn && ui.session) {
      ui.session.index = Number(jumpBtn.getAttribute('data-jump'));
      ui.navOpen = false;
      saveActiveSession();
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    var rmWrong = e.target.closest('[data-remove-wrong]');
    if (rmWrong) {
      Core.removeWrong(store, rmWrong.getAttribute('data-remove-wrong'));
      persist();
      showToast('已移出错题本');
      render();
      return;
    }

    var practiceOne = e.target.closest('[data-practice-one]');
    if (practiceOne) {
      var item = BY_ID[practiceOne.getAttribute('data-practice-one')];
      if (item) startWrongRound([item]);
      return;
    }

    var browseGroup = e.target.closest('[data-browse-group]');
    if (browseGroup) {
      ui.browse.group = browseGroup.getAttribute('data-browse-group');
      ui.browse.page = 1;
      render();
      return;
    }

    var pageBtn = e.target.closest('[data-page]');
    if (pageBtn) {
      ui.browse.page += Number(pageBtn.getAttribute('data-page'));
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    var actBtn = e.target.closest('[data-action]');
    if (!actBtn) return;
    var act = actBtn.getAttribute('data-action');
    if (act === 'startRandom') startRandomRound();
    else if (act === 'resume') resumeSession();
    else if (act === 'backHome') {
      saveActiveSession();
      ui.navOpen = false;
      ui.view = 'home';
      render();
    } else if (act === 'toggleNavSheet') {
      ui.navOpen = !ui.navOpen;
      render();
    } else if (act === 'closeNavSheet') {
      if (ui.navOpen) {
        ui.navOpen = false;
        render();
      }
    } else if (act === 'prevQ') moveQuestion(-1);
    else if (act === 'nextQ') moveQuestion(1);
    else if (act === 'finish') finishRound();
    else if (act === 'retryResultWrongs' && ui.lastResult) startWrongRound(ui.lastResult.wrongItems);
    else if (act === 'startWrongAll') {
      var allW = store.wrongIds.map(function (id) { return BY_ID[id]; }).filter(Boolean);
      startWrongRound(allW);
    } else if (act === 'clearWrong') {
      if (window.confirm('确定清空英语错题本吗？')) {
        store.wrongIds = [];
        persist();
        render();
      }
    } else if (act === 'removeBuiltin') {
      if (window.confirm('确定移除「基础学术英语」吗？（进度记录会保留，可在首页底部随时恢复）')) {
        if (hostCtx && hostCtx.removeBuiltinBank) hostCtx.removeBuiltinBank('english');
      }
    }
  }

  function onWheel(e) {
    if (!mounted || ui.view !== 'quiz' || !ui.session) return;
    if (Math.abs(e.deltaY) < 12) return;
    var navGrid = e.target.closest && e.target.closest('.nav-grid');
    if (navGrid && navGrid.scrollHeight > navGrid.clientHeight) return;
    e.preventDefault();
    var now = Date.now();
    if (now - lastWheelAt < WHEEL_COOLDOWN_MS) return;
    lastWheelAt = now;
    moveQuestion(e.deltaY > 0 ? 1 : -1);
  }

  function onKeyDown(e) {
    if (!mounted || ui.view !== 'quiz' || !ui.session) return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    var q = BY_ID[ui.session.itemIds[ui.session.index]];
    if (!q) return;

    if (e.key === 'Escape' && ui.navOpen) {
      e.preventDefault();
      ui.navOpen = false;
      render();
      return;
    }
    if (e.key === 'ArrowLeft') { e.preventDefault(); moveQuestion(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); moveQuestion(1); return; }
    if (e.key === 'Enter') { e.preventDefault(); moveQuestion(1); return; }
    if (!ui.session.results[q.id]) {
      var keys = Core.getOptionOrder(q, ui.session.optionOrders);
      var k = e.key.toUpperCase();
      var idx = /^[1-4]$/.test(k) ? Number(k) - 1 : (/^[A-D]$/.test(k) ? k.charCodeAt(0) - 65 : -1);
      if (idx >= 0 && idx < keys.length) {
        e.preventDefault();
        submitAnswer(q, keys[idx]);
      }
    }
  }

  function mount(container, ctx) {
    appEl = container;
    hostCtx = ctx || {};
    mounted = true;
    store = Core.loadStore(BANK_KEY);
    lastNotifiedView = null;
    if (ctx && ctx.initialView === 'start') {
      appEl.addEventListener('click', onClick);
      window.addEventListener('wheel', onWheel, { passive: false });
      document.addEventListener('keydown', onKeyDown);
      startRandomRound();
      return;
    }
    if (ctx && ctx.initialView === 'resume' && store.activeSession) {
      appEl.addEventListener('click', onClick);
      window.addEventListener('wheel', onWheel, { passive: false });
      document.addEventListener('keydown', onKeyDown);
      resumeSession();
      return;
    }
    var valid = ['home', 'wrong', 'browse'];
    if (ctx && ctx.initialGroup && GROUP_LABEL_MAP[ctx.initialGroup]) {
      ui.browse.group = ctx.initialGroup;
      ui.browse.search = '';
      ui.browse.page = 1;
    }
    if (ctx && ctx.initialView && valid.indexOf(ctx.initialView) !== -1) {
      ui.view = ctx.initialView;
    } else if (ui.view === 'quiz' && !ui.session) {
      ui.view = 'home';
    }
    appEl.addEventListener('click', onClick);
    window.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('keydown', onKeyDown);
    render();
  }

  function unmount() {
    if (!mounted) return;
    if (ui.view === 'quiz' && ui.session) saveActiveSession();
    ui.navOpen = false;
    if (document.body && document.body.classList) {
      document.body.classList.remove('has-quiz-dock');
    }
    if (appEl) appEl.removeEventListener('click', onClick);
    window.removeEventListener('wheel', onWheel);
    document.removeEventListener('keydown', onKeyDown);
    mounted = false;
    appEl = null;
    hostCtx = null;
  }

  function setView(viewName, opts) {
    if (!mounted) return;
    var valid = ['home', 'wrong', 'browse'];
    if (valid.indexOf(viewName) === -1) return;
    if (ui.view === 'quiz' && ui.session) saveActiveSession();
    ui.navOpen = false;
    if (opts && opts.group && GROUP_LABEL_MAP[opts.group]) {
      ui.browse.group = opts.group;
      ui.browse.search = '';
      ui.browse.page = 1;
    }
    pendingViewEnter = viewName !== ui.view;
    ui.view = viewName;
    render();
  }

  window.ExamQuizModules = window.ExamQuizModules || {};
  window.ExamQuizModules['english'] = { mount: mount, unmount: unmount, setView: setView };
})();
