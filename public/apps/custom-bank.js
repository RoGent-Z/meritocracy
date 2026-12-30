/* Generic module factory for any imported youji-bank-v1 course (strictly 3 tabs, isolated progress, PC mouse & mobile dock) */
(function () {
  'use strict';

  var OBJECTIVE_TYPES = ['single', 'multi', 'judge'];
  var WHEEL_COOLDOWN_MS = 220;
  var ARC_LEN = Math.PI * 62;
  var RING_C = 2 * Math.PI * 50;

  var TYPE_LABEL = {
    single: '单选题',
    multi: '多选题',
    judge: '判断题',
    fill: '填空题',
    essay: '简答题',
  };

  var TYPE_SHORT = {
    single: '单选',
    multi: '多选',
    judge: '判断',
  };

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function renderBlankSentence(Core, title, slotText, slotClass) {
    var esc = Core.escapeHtml(title);
    var slot = slotText
      ? '<span class="blank-slot ' + (slotClass || '') + '">' + Core.escapeHtml(slotText) + '</span>'
      : '<span class="blank-slot">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>';
    return esc.replace(/_{2,}/, slot);
  }

  function createCustomBankModule(bankRecord) {
    var Core = window.QuizCore;
    var Icons = window.QuizIcons;
    var BankStore = window.YoujiBankStore;

    var BANK_KEY = bankRecord.key;
    var META = bankRecord.meta || {};
    var QUIZ_SIZE = Math.max(5, Math.min(200, Math.floor(Number(META.quizSize) || 50)));
    var UNIT_LABEL = META.unitLabel || (META.materialMode === 'vocab' ? '分组' : '章节');
    var MATERIAL_MODE = META.materialMode === 'vocab' ? 'vocab' : 'concept';
    var QUESTIONS = Array.isArray(bankRecord.questions) ? bankRecord.questions : [];
    var OBJECTIVE_POOL = QUESTIONS.filter(function (q) {
      return OBJECTIVE_TYPES.indexOf(q.type) !== -1;
    });
    var BY_ID = Object.create(null);
    QUESTIONS.forEach(function (q) { BY_ID[q.id] = q; });

    var PRESENT_OBJ_TYPES = OBJECTIVE_TYPES.filter(function (t) {
      return OBJECTIVE_POOL.some(function (q) { return q.type === t; });
    });

    var RAW_UNITS = Array.isArray(bankRecord.units) ? bankRecord.units : [];
    var UNIT_ORDER = RAW_UNITS.map(function (u) { return u.id; });
    var UNIT_TICKS = RAW_UNITS.map(function (u) { return u.tick || u.label || u.id; });
    var UNIT_LABEL_MAP = Object.create(null);
    RAW_UNITS.forEach(function (u) { UNIT_LABEL_MAP[u.id] = u.label || u.id; });
    QUESTIONS.forEach(function (q) {
      if (q.unitId && !UNIT_LABEL_MAP[q.unitId]) {
        UNIT_LABEL_MAP[q.unitId] = q.unit || q.unitId;
        UNIT_ORDER.push(q.unitId);
        UNIT_TICKS.push(q.unitId);
      }
    });

    var MASTERY_POOL = OBJECTIVE_POOL.length ? OBJECTIVE_POOL : QUESTIONS;
    var MASTERY_UNIT_IDS = UNIT_ORDER.filter(function (id) {
      return MASTERY_POOL.some(function (q) { return q.unitId === id; });
    });
    var MASTERY_TICKS = MASTERY_UNIT_IDS.map(function (id) {
      var idx = UNIT_ORDER.indexOf(id);
      return idx >= 0 ? UNIT_TICKS[idx] : id;
    });

    var typeCountMap = {};
    PRESENT_OBJ_TYPES.forEach(function (t) {
      typeCountMap[t] = OBJECTIVE_POOL.filter(function (q) { return q.type === t; }).length;
    });
    var EFFECTIVE_SIZE = Math.min(QUIZ_SIZE, OBJECTIVE_POOL.length);
    var TYPE_ALLOC = OBJECTIVE_POOL.length
      ? Core.allocateByTypeProportion(typeCountMap, EFFECTIVE_SIZE)
      : {};
    var TYPE_SPECS = PRESENT_OBJ_TYPES.map(function (t) {
      var prior = t === 'multi' ? 0.1 : (t === 'judge' ? 0.5 : 0.25);
      var weightSum = PRESENT_OBJ_TYPES.reduce(function (acc, k) { return acc + (TYPE_ALLOC[k] || 0); }, 0) || 1;
      return {
        type: t,
        label: TYPE_LABEL[t],
        maxScore: Math.round(((TYPE_ALLOC[t] || 0) / weightSum) * 100 * 10) / 10,
        prior: prior,
      };
    });
    if (TYPE_SPECS.length === 1) {
      TYPE_SPECS[0].maxScore = 100;
    } else if (TYPE_SPECS.length > 1) {
      var sumMax = 0;
      TYPE_SPECS.forEach(function (sp, idx) {
        if (idx < TYPE_SPECS.length - 1) {
          sp.maxScore = (TYPE_ALLOC[sp.type] || 0) * 2;
          sumMax += sp.maxScore;
        } else {
          sp.maxScore = Math.max(0, EFFECTIVE_SIZE * 2 - sumMax);
        }
      });
    }

    var store = Core.loadStore(BANK_KEY);
    var appEl = null;
    var hostCtx = null;
    var mounted = false;
    var lastNotifiedView = null;
    var lastWheelAt = 0;
    var pendingViewEnter = false;

    var ui = {
      view: 'home',
      navOpen: false,
      session: null,
      lastResult: null,
      wrong: { search: '', showAnswers: true },
      browse: { search: '', type: 'all', unit: 'all', showAnswers: true, page: 1, pageSize: 25 },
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
        bandSvg =
          '<path class="score-arc-band" d="' + trackD + '" ' +
            'stroke-dasharray="' + Math.max(0, (high - low) * ARC_LEN).toFixed(2) + ' ' + lenStr + '" ' +
            'stroke-dashoffset="' + (-(low * ARC_LEN)).toFixed(2) + '" />';
      }
      var metaText = typeof margin === 'number' ? '±' + margin.toFixed(1) + ' / 100' : '/ 100';
      return (
        '<div class="score-arc-wrap">' +
          '<svg class="score-arc-svg" viewBox="0 0 160 92" aria-hidden="true">' +
            '<path class="score-arc-track" d="' + trackD + '" />' +
            bandSvg +
            '<path class="score-arc-fill" d="' + trackD + '" stroke-dasharray="' + valLen.toFixed(2) + ' ' + lenStr + '" />' +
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
      if (!MASTERY_UNIT_IDS.length) return '';
      var rows = Core.computeGroupMastery(MASTERY_POOL, store && store.stats, 'unitId', 'unit', MASTERY_UNIT_IDS);
      var seenUnits = 0;
      var cols = rows.map(function (item, idx) {
        if (item.practiced > 0) seenUnits += 1;
        var label = item.label || item.id;
        var parts = [];
        if (item.wrong > 0) parts.push('错 ' + item.wrong);
        if (item.right > 0) parts.push('对 ' + item.right);
        var tip = label + (parts.length ? ' · ' + parts.join(' ') : '');
        return (
          '<button type="button" class="mastery-col" data-jump-unit="' + Core.escapeHtml(item.id) + '" title="' + Core.escapeHtml(tip) + '" aria-label="' + Core.escapeHtml(tip) + '">' +
            '<div class="mastery-bar-slot">' +
              (item.unseen > 0 ? '<span class="mastery-seg is-unseen" style="flex:' + item.unseen + ' 1 0"></span>' : '') +
              (item.wrong > 0 ? '<span class="mastery-seg is-bad" style="flex:' + item.wrong + ' 1 0"></span>' : '') +
              (item.right > 0 ? '<span class="mastery-seg is-ok" style="flex:' + item.right + ' 1 0"></span>' : '') +
            '</div>' +
            '<span class="mastery-tick">' + Core.escapeHtml(MASTERY_TICKS[idx] || '') + '</span>' +
          '</button>'
        );
      }).join('');
      var gridStyle = rows.length > 0 ? ' style="grid-template-columns:repeat(' + rows.length + ', minmax(0, 1fr))"' : '';
      return (
        '<div class="mastery-block">' +
          '<div class="mastery-head">' +
            '<span class="mastery-title">' + Core.escapeHtml(UNIT_LABEL) + '掌握（已涉 ' + seenUnits + ' / ' + MASTERY_UNIT_IDS.length + '）</span>' +
            '<span class="mastery-legend">' +
              '<span><i style="background:var(--surface-muted);border:1px solid var(--border-strong)"></i>未做</span>' +
              '<span><i style="background:var(--bad)"></i>错</span>' +
              '<span><i style="background:var(--ok)"></i>对</span>' +
            '</span>' +
          '</div>' +
          '<div class="mastery-strip is-tall is-dynamic"' + gridStyle + '>' + cols + '</div>' +
        '</div>'
      );
    }

    function renderResultRing(accuracy, correct, total) {
      var pct = clamp(accuracy, 0, 100);
      var arcLen = (pct / 100) * RING_C;
      return (
        '<div class="result-ring-wrap ' + (pct >= 60 ? 'is-pass' : 'is-fail') + '">' +
          '<svg class="result-ring-svg" viewBox="0 0 120 120" aria-hidden="true">' +
            '<circle class="result-ring-track" cx="60" cy="60" r="50" />' +
            '<circle class="result-ring-fill" cx="60" cy="60" r="50" stroke-dasharray="' + arcLen.toFixed(2) + ' ' + RING_C.toFixed(2) + '" />' +
          '</svg>' +
          '<div class="result-ring-readout">' +
            '<span class="result-ring-num tabular">' + pct + '%</span>' +
            '<span class="result-ring-den tabular">' + correct + ' / ' + total + '</span>' +
          '</div>' +
        '</div>'
      );
    }

    function startRandomRound() {
      if (!OBJECTIVE_POOL.length) {
        showToast('该课程暂无客观题，请前往题库浏览');
        return;
      }
      var roundId = Core.advanceRound(store);
      var built = Core.buildProportionalQuiz(
        OBJECTIVE_POOL,
        store.stats,
        PRESENT_OBJ_TYPES,
        EFFECTIVE_SIZE,
        Math.random,
        { now: Date.now(), currentRound: roundId, groupField: 'unitId', materialMode: MATERIAL_MODE, profile: Core.loadProfile() }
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
      var list = (items || []).filter(function (q) { return q && OBJECTIVE_TYPES.indexOf(q.type) !== -1; });
      if (!list.length) {
        showToast('当前没有可刷的客观错题');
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
      if (!store.activeSession || !Array.isArray(store.activeSession.itemIds) || !store.activeSession.itemIds.length) {
        startRandomRound();
        return;
      }
      var validIds = store.activeSession.itemIds.filter(function (id) { return Boolean(BY_ID[id]); });
      if (!validIds.length) {
        store.activeSession = null;
        persist();
        startRandomRound();
        return;
      }
      ui.session = {
        mode: store.activeSession.mode || 'random',
        title: store.activeSession.title || '随机刷题',
        itemIds: validIds,
        index: Math.min(store.activeSession.index || 0, validIds.length - 1),
        drafts: store.activeSession.drafts || {},
        results: store.activeSession.results || {},
        optionOrders: store.activeSession.optionOrders && typeof store.activeSession.optionOrders === 'object' ? store.activeSession.optionOrders : {},
      };
      ui.navOpen = false;
      ui.view = 'quiz';
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    function submitAnswer(q, rawAnswer) {
      if (!ui.session || ui.session.results[q.id]) return;
      var graded = Core.gradeQuestion(q, rawAnswer);
      Core.recordAnswer(store, q.id, graded.isCorrect);
      ui.session.drafts[q.id] = q.type === 'multi' ? graded.normalizedUser.split('') : graded.normalizedUser;
      ui.session.results[q.id] = {
        userAnswer: graded.normalizedUser,
        expected: graded.expected,
        isCorrect: graded.isCorrect,
      };
      saveActiveSession();
      render();
    }

    function submitCurrentMulti() {
      if (!ui.session) return;
      var q = BY_ID[ui.session.itemIds[ui.session.index]];
      if (!q || q.type !== 'multi' || ui.session.results[q.id]) return;
      var draft = ui.session.drafts[q.id];
      var arr = Array.isArray(draft) ? draft : [];
      if (!arr.length) {
        showToast('请先选择至少一个选项');
        return;
      }
      submitAnswer(q, arr);
    }

    function moveQuestion(delta) {
      if (!ui.session) return;
      var next = ui.session.index + delta;
      if (next < 0 || next >= ui.session.itemIds.length) return;
      ui.session.index = next;
      ui.navOpen = false;
      saveActiveSession();
      render();
    }

    function finishRound() {
      var sess = ui.session;
      if (!sess) return;
      var items = sess.itemIds.map(function (id) { return BY_ID[id]; }).filter(Boolean);
      var correctCount = 0;
      var answeredCount = 0;
      var wrongItems = [];
      items.forEach(function (q) {
        var r = sess.results[q.id];
        if (r) {
          answeredCount += 1;
          if (r.isCorrect) correctCount += 1;
          else wrongItems.push(q);
        } else {
          wrongItems.push(q);
        }
      });
      ui.lastResult = {
        title: sess.title,
        total: items.length,
        answered: answeredCount,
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
        '<nav class="subnav-bar" aria-label="' + Core.escapeHtml(META.title || BANK_KEY) + '功能分页">' +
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

    function renderTypeStatsSection(bd) {
      if (!bd.rows.length) return '';
      var isSingleType = bd.rows.length === 1;
      var renderRow = function (r, isTotal) {
        var accText = r.accuracy === null ? '—' : r.accuracy.toFixed(1) + '%';
        var estText = r.estimatedScore === null
          ? '—'
          : '<strong>' + r.estimatedScore.toFixed(1) + '</strong> ' +
            '<span class="score-den">' + (isTotal && r.scoreMargin !== null ? '± ' + r.scoreMargin.toFixed(1) + ' ' : '') + '/ ' + r.maxScore + '</span>';
        return (
          '<tr class="' + (isTotal ? 'is-total-row' : '') + '">' +
            '<td>' + Core.escapeHtml(r.label) + '</td>' +
            '<td class="cov-cell">' +
              '<div class="cov-top tabular"><span>' + r.practiced + ' / ' + r.total + '</span><span>' + r.coverage.toFixed(1) + '%</span></div>' +
              '<div class="cov-bar"><div class="cov-fill" style="width:' + Math.min(100, r.coverage) + '%"></div></div>' +
            '</td>' +
            '<td class="tabular">' + accText + '</td>' +
            '<td class="tabular">' + estText + '</td>' +
          '</tr>'
        );
      };
      return (
        '<div class="folio-section">' +
          '<div class="folio-section-head"><span>' + (isSingleType ? '题型统计' : '分题型统计') + '</span></div>' +
          '<div class="table-wrap"><table class="data-table">' +
            '<thead><tr><th>题型</th><th>总覆盖率</th><th>正确率</th><th>加权推测得分</th></tr></thead>' +
            '<tbody>' +
              (isSingleType
                ? renderRow(bd.rows[0], true)
                : bd.rows.map(function (r) { return renderRow(r, false); }).join('') +
                  renderRow(Object.assign({ label: '总计' }, bd.total), true)) +
            '</tbody>' +
          '</table></div>' +
        '</div>'
      );
    }

    function renderHome() {
      var pool = OBJECTIVE_POOL.length ? OBJECTIVE_POOL : QUESTIONS;
      var ov = Core.computeOverview(pool, store);
      var bd = PRESENT_OBJ_TYPES.length
        ? Core.computeTypeBreakdown(OBJECTIVE_POOL, TYPE_SPECS, store)
        : { rows: [], total: { estimatedScore: null, scoreMargin: null } };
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
                '<h1 class="folio-title">' + Core.escapeHtml(META.title || BANK_KEY) + '</h1>' +
                '<div class="folio-actions">' +
                  (OBJECTIVE_POOL.length
                    ? (saved
                        ? '<button type="button" class="btn btn-primary btn-lg" data-action="resume">继续上次（' + ((saved.index || 0) + 1) + ' / ' + saved.itemIds.length + '）</button>' +
                          '<button type="button" class="btn btn-secondary btn-lg" data-action="startRandom">新抽 ' + EFFECTIVE_SIZE + ' 题</button>'
                        : '<button type="button" class="btn btn-primary btn-lg" data-action="startRandom">开始随机刷题（' + EFFECTIVE_SIZE + ' 题）</button>')
                    : '<button type="button" class="btn btn-primary btn-lg" data-nav="browse">打开题库</button>') +
                '</div>' +
                (saved && OBJECTIVE_POOL.length ? '<div class="folio-resume-note tabular">还剩 ' + savedLeft + ' 题未答</div>' : '') +
              '</div>' +
              '<div class="folio-hero-gauge">' +
                renderScoreArc(bd.total.estimatedScore, bd.total.scoreMargin) +
              '</div>' +
            '</div>' +

            '<div class="folio-inline-stats">' +
              '<div class="folio-stat"><span class="stat-label">已练题量</span><span class="folio-stat-val tabular">' + ov.practiced + ' / ' + ov.total + '</span></div>' +
              '<div class="folio-stat"><span class="stat-label">未练题量</span><span class="folio-stat-val tabular">' + ov.unpracticed + '</span></div>' +
              '<div class="folio-stat"><span class="stat-label">累计正确率</span><span class="folio-stat-val tabular">' + accText + '</span></div>' +
              '<div class="folio-stat"><span class="stat-label">错题本</span><span class="folio-stat-val tabular">' + ov.wrongCount + '</span></div>' +
            '</div>' +

            renderTypeStatsSection(bd) +

            (MASTERY_UNIT_IDS.length ? '<div class="folio-section">' + renderMasteryStrip() + '</div>' : '') +

            '<div class="folio-section custom-bank-ops">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-action="exportBank">导出 JSON</button>' +
              '<button type="button" class="btn btn-danger btn-sm" data-action="deleteBank">移除课程</button>' +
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
      var isMulti = q.type === 'multi';
      var selectedArr = Array.isArray(draft) ? draft : (draft ? [draft] : []);
      var optionKeys = Core.getOptionOrder(q, sess.optionOrders);
      var answeredCount = Object.keys(sess.results).length;
      var isLast = sess.index === sess.itemIds.length - 1;
      var isBlank = /_{2,}/.test(q.title);

      var optionsHtml = '<div class="options-list">' +
        optionKeys.map(function (key, pos) {
          var displayKey = String.fromCharCode(65 + pos);
          var isSelected = selectedArr.indexOf(key) !== -1;
          var cls = 'option-btn';
          var disabled = '';
          if (res) {
            disabled = ' disabled';
            var isCorrectOpt = q.answer.indexOf(key) !== -1;
            if (isSelected && isCorrectOpt) cls += ' is-correct';
            else if (isSelected && !isCorrectOpt) cls += ' is-wrong';
            else if (!isSelected && isCorrectOpt) cls += ' is-missed';
          } else if (isSelected) {
            cls += ' is-selected';
          }
          return (
            '<button type="button" class="' + cls + '" data-option="' + key + '"' + disabled + '>' +
              '<span class="option-key ' + (isMulti ? 'is-multi' : 'is-single') + '">' + displayKey + '</span>' +
              '<span class="option-text">' + Core.escapeHtml(q.options[key]) + '</span>' +
            '</button>'
          );
        }).join('') +
      '</div>';

      var multiSubmitHtml = isMulti && !res
        ? '<div class="multi-bar">' +
            '<button type="button" class="btn btn-primary" data-action="submitMulti" ' + (selectedArr.length === 0 ? 'disabled' : '') + '>确认答案（' + selectedArr.length + '）</button>' +
          '</div>'
        : '';

      var feedbackHtml = '';
      if (res) {
        var displayAns = Core.mapCanonicalKeysToDisplay(q.answer, optionKeys);
        var displayAnsTexts = displayAns.split('').map(function (dk) {
          var orig = optionKeys[dk.charCodeAt(0) - 65];
          return orig ? q.options[orig] : '';
        }).filter(Boolean).join('；');
        var ansLabel = q.type === 'judge'
          ? (q.options[q.answer] || q.answer)
          : (q.term && q.meaning
              ? q.term + ' — ' + q.meaning
              : displayAns + (q.optionCount > 0 ? '（' + displayAnsTexts + '）' : ''));
        feedbackHtml =
          '<div class="feedback-box ' + (res.isCorrect ? 'is-ok' : 'is-bad') + '">' +
            '<div class="feedback-head"><span>' + (res.isCorrect ? '回答正确' : '回答有误') + '</span></div>' +
            '<div class="feedback-body">正确答案：<strong>' + Core.escapeHtml(ansLabel) + '</strong>' +
              (q.explanation && !(q.term && q.meaning) ? '<div style="margin-top:4px">' + Core.escapeHtml(q.explanation) + '</div>' : '') +
            '</div>' +
          '</div>';
      }

      var navDots = sess.itemIds.map(function (id, idx) {
        var cls = 'nav-dot';
        if (idx === sess.index) cls += ' is-current';
        if (sess.results[id]) cls += sess.results[id].isCorrect ? ' is-ok' : ' is-bad';
        return '<button type="button" class="' + cls + '" data-jump="' + idx + '">' + (idx + 1) + '</button>';
      }).join('');

      var stemHtml = isBlank
        ? renderBlankSentence(Core, q.title, res ? (q.answerText || q.options[q.answer] || '') : '', res ? (res.isCorrect ? 'is-ok' : 'is-bad') : '')
        : Core.escapeHtml(q.title);

      var dockRight = isMulti && !res
        ? '<button type="button" class="btn btn-primary" data-action="submitMulti" ' + (selectedArr.length === 0 ? 'disabled' : '') + '>确认（' + selectedArr.length + '）</button>'
        : (isLast
            ? '<button type="button" class="btn btn-primary" data-action="finish">看结果</button>'
            : '<button type="button" class="btn btn-primary" data-action="nextQ">下一题' + Icons.icon('chevronRight', { size: 15 }) + '</button>');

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
              '<div class="browse-item-head"><div class="browse-tags">' +
                '<span class="status-chip">' + (TYPE_LABEL[q.type] || q.type) + '</span>' +
                '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.unit || '') + '</span>' +
              '</div></div>' +
              '<div class="question-stem' + (MATERIAL_MODE === 'vocab' ? ' en-sentence' : ' is-serif') + '">' + stemHtml + '</div>' +
              optionsHtml + multiSubmitHtml + feedbackHtml +
              '<div class="quiz-footer">' +
                '<button type="button" class="btn btn-secondary" data-action="prevQ" ' + (sess.index === 0 ? 'disabled' : '') + '>' + Icons.icon('chevronLeft', { size: 16 }) + '上一题</button>' +
                (isLast
                  ? '<button type="button" class="btn btn-primary" data-action="finish">查看本轮结果</button>'
                  : '<button type="button" class="btn btn-primary" data-action="nextQ">下一题' + Icons.icon('chevronRight', { size: 16 }) + '</button>') +
              '</div>' +
            '</section>' +
            '<div class="nav-sheet-backdrop' + (ui.navOpen ? ' is-open' : '') + '" data-action="closeNavSheet"></div>' +
            '<aside class="quiz-sidebar' + (ui.navOpen ? ' is-open' : '') + '">' +
              '<div class="sidebar-head"><span>题号</span><span class="tabular">' + answeredCount + ' / ' + sess.itemIds.length + '</span>' +
                '<button type="button" class="icon-btn nav-sheet-close" data-action="closeNavSheet" aria-label="关闭题号">' + Icons.icon('x', { size: 16 }) + '</button>' +
              '</div>' +
              '<div class="nav-grid">' + navDots + '</div>' +
            '</aside>' +
          '</div>' +
          '<div class="quiz-dock">' +
            '<button type="button" class="btn btn-secondary" data-action="prevQ" ' + (sess.index === 0 ? 'disabled' : '') + '>' + Icons.icon('chevronLeft', { size: 15 }) + '上一题</button>' +
            '<button type="button" class="quiz-dock-nav-btn tabular" data-action="toggleNavSheet" aria-expanded="' + (ui.navOpen ? 'true' : 'false') + '">题号 ' + (sess.index + 1) + '/' + sess.itemIds.length + '</button>' +
            dockRight +
          '</div>' +
        '</main>'
      );
    }

    function renderResult() {
      var r = ui.lastResult;
      if (!r) return renderHome();
      var wrongHtml = r.wrongItems.length
        ? '<div class="list-stack">' + r.wrongItems.map(function (q) {
            var ansStr = q.type === 'judge'
              ? (q.options[q.answer] || q.answer)
              : (q.term && q.meaning ? q.term + ' — ' + q.meaning : q.answer);
            return '<div class="browse-item">' +
              '<div class="browse-item-head"><div class="browse-tags">' +
                '<span class="status-chip">' + (TYPE_LABEL[q.type] || q.type) + '</span>' +
                '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.unit || '') + '</span>' +
              '</div></div>' +
              '<div class="browse-stem">' + Core.escapeHtml(q.title) + '</div>' +
              '<div class="browse-answer-bar">答案：<strong>' + Core.escapeHtml(ansStr) + '</strong></div>' +
            '</div>';
          }).join('') + '</div>'
        : '<div class="panel empty-state"><div class="empty-state-title">本轮全部答对</div></div>';

      return (
        '<main class="app-main is-narrow">' +
          '<section class="panel result-hero">' +
            renderResultRing(r.accuracy, r.correct, r.total) +
            '<div>' +
              '<h1 class="hero-heading" style="font-size:24px;margin:0 0 var(--space-3)">答对 ' + r.correct + ' / ' + r.total + ' 题</h1>' +
              '<div class="hero-actions">' +
                (r.wrongItems.length ? '<button type="button" class="btn btn-primary" data-action="retryResultWrongs">重练这 ' + r.wrongItems.length + ' 题</button>' : '') +
                '<button type="button" class="btn btn-secondary" data-action="startRandom">再来 ' + EFFECTIVE_SIZE + ' 题</button>' +
                '<button type="button" class="btn btn-ghost" data-nav="home">返回</button>' +
              '</div>' +
            '</div>' +
          '</section>' +
          '<section><h2 class="section-title">错题与未答（' + r.wrongItems.length + '）</h2>' + wrongHtml + '</section>' +
        '</main>'
      );
    }

    function renderWrong() {
      var kw = ui.wrong.search.trim().toLowerCase();
      var allWrong = store.wrongIds.map(function (id) { return BY_ID[id]; }).filter(Boolean);
      var filtered = kw
        ? allWrong.filter(function (q) {
            return (q.title + ' ' + q.answer + ' ' + (q.term || '') + ' ' + (q.meaning || '') + ' ' + Object.values(q.options || {}).join(' ')).toLowerCase().indexOf(kw) !== -1;
          })
        : allWrong;

      var listHtml = filtered.length
        ? '<div class="list-stack">' + filtered.map(function (q) {
            var s = store.stats[q.id] || {};
            var ansStr = q.type === 'judge'
              ? (q.options[q.answer] || q.answer)
              : (q.term && q.meaning ? q.term + ' — ' + q.meaning : (q.optionCount > 0 ? q.answer + ' · ' + q.answer.split('').map(function (k) { return q.options[k]; }).join('；') : q.answer));
            return (
              '<div class="browse-item">' +
                '<div class="browse-item-head">' +
                  '<div class="browse-tags">' +
                    '<span class="status-chip">' + (TYPE_LABEL[q.type] || q.type) + '</span>' +
                    '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.unit || '') + '</span>' +
                    '<span class="stat-meta tabular">错 ' + (s.wrongCount || 0) + ' · 对 ' + (s.correctCount || 0) + '</span>' +
                  '</div>' +
                  '<div class="hero-actions">' +
                    (OBJECTIVE_TYPES.indexOf(q.type) !== -1 ? '<button type="button" class="btn btn-secondary btn-sm" data-practice-one="' + Core.escapeHtml(q.id) + '">练习</button>' : '') +
                    '<button type="button" class="btn btn-ghost btn-sm" data-remove-wrong="' + Core.escapeHtml(q.id) + '">移出</button>' +
                  '</div>' +
                '</div>' +
                '<div class="browse-stem">' + Core.escapeHtml(q.title) + '</div>' +
                (ui.wrong.showAnswers ? '<div class="browse-answer-bar">答案：<strong>' + Core.escapeHtml(ansStr) + '</strong></div>' : '') +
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
              '<input type="search" class="text-input" id="wrongSearch" placeholder="搜索错题…" value="' + Core.escapeHtml(ui.wrong.search) + '" />' +
            '</div>' +
            '<label class="toggle-switch"><input type="checkbox" id="wrongShowAns" ' + (ui.wrong.showAnswers ? 'checked' : '') + ' /><span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span><span>显示答案</span></label>' +
          '</div>' +
          listHtml +
        '</main>'
      );
    }

    function renderBrowse() {
      var kw = ui.browse.search.trim().toLowerCase();
      var unitFiltered = ui.browse.unit === 'all'
        ? QUESTIONS
        : QUESTIONS.filter(function (q) { return q.unitId === ui.browse.unit; });
      var allTypesPresent = ['single', 'multi', 'judge', 'fill', 'essay'].filter(function (t) {
        return QUESTIONS.some(function (q) { return q.type === t; });
      });
      var unitTypeCounts = { all: unitFiltered.length, single: 0, multi: 0, judge: 0, fill: 0, essay: 0 };
      unitFiltered.forEach(function (q) {
        if (unitTypeCounts[q.type] !== undefined) unitTypeCounts[q.type] += 1;
      });
      var filtered = unitFiltered.filter(function (q) {
        if (ui.browse.type !== 'all' && q.type !== ui.browse.type) return false;
        if (kw) {
          var hay = (q.title + ' ' + q.answer + ' ' + (q.term || '') + ' ' + (q.meaning || '') + ' ' + Object.values(q.options || {}).join(' ')).toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      });
      var totalPages = Math.max(1, Math.ceil(filtered.length / ui.browse.pageSize));
      ui.browse.page = Math.min(Math.max(1, ui.browse.page), totalPages);
      var start = (ui.browse.page - 1) * ui.browse.pageSize;
      var slice = filtered.slice(start, start + ui.browse.pageSize);

      var segHtml = allTypesPresent.length > 1
        ? '<div class="seg-filter">' + [{ id: 'all', label: '全部', count: unitTypeCounts.all }].concat(
            allTypesPresent.map(function (t) { return { id: t, label: TYPE_LABEL[t].replace('题', ''), count: unitTypeCounts[t] }; })
          ).map(function (c) {
            var pct = c.id === 'all' ? 100 : (unitTypeCounts.all > 0 && c.count > 0 ? Math.max(2, Math.round((c.count / unitTypeCounts.all) * 100)) : 0);
            return '<button type="button" class="seg-tab ' + (ui.browse.type === c.id ? 'is-active' : '') + '" data-browse-type="' + c.id + '">' +
              '<span class="seg-tab-row">' + c.label + ' <span class="seg-count tabular">' + c.count + '</span></span>' +
              '<span class="seg-share" aria-hidden="true"><span class="seg-share-fill" style="width:' + pct + '%"></span></span>' +
            '</button>';
          }).join('') + '</div>'
        : '';

      var unitJumpHtml = UNIT_ORDER.length > 1
        ? '<div class="chapter-jump-row" role="group" aria-label="按' + Core.escapeHtml(UNIT_LABEL) + '筛选">' +
            '<button type="button" class="chapter-jump-btn' + (ui.browse.unit === 'all' ? ' is-active' : '') + '" data-browse-unit="all">全部</button>' +
            UNIT_ORDER.map(function (id, idx) {
              var active = ui.browse.unit === id;
              return '<button type="button" class="chapter-jump-btn' + (active ? ' is-active' : '') + '" data-browse-unit="' + Core.escapeHtml(id) + '" title="' + Core.escapeHtml(UNIT_LABEL_MAP[id] || id) + '">' + Core.escapeHtml(UNIT_TICKS[idx] || id) + '</button>';
            }).join('') +
            (ui.browse.unit !== 'all' ? '<span class="chapter-jump-label">' + Core.escapeHtml(UNIT_LABEL_MAP[ui.browse.unit] || ui.browse.unit) + '</span>' : '') +
          '</div>'
        : '';

      var rows = slice.length
        ? slice.map(function (q) {
            var optsHtml = q.optionCount > 0
              ? '<div class="browse-options">' + Object.keys(q.options).map(function (k) {
                  var isAns = ui.browse.showAnswers && q.answer.indexOf(k) !== -1;
                  return '<div class="browse-opt ' + (isAns ? 'is-answer' : '') + '">' + k + '. ' + Core.escapeHtml(q.options[k]) + '</div>';
                }).join('') + '</div>'
              : '';
            var ansHtml = '';
            if (ui.browse.showAnswers) {
              if (q.type === 'essay') {
                var ep = Core.splitEssayPoints(q.answer);
                ansHtml = '<div class="browse-answer-bar">' +
                  (ep.intro ? '<div style="margin-bottom:6px;font-weight:600">' + Core.escapeHtml(ep.intro) + '</div>' : '') +
                  '<ul class="essay-points">' + ep.points.map(function (pt) { return '<li>' + Core.escapeHtml(pt) + '</li>'; }).join('') + '</ul>' +
                '</div>';
              } else {
                var aText = q.type === 'judge'
                  ? (q.options[q.answer] || q.answer)
                  : (q.meaning && q.term ? q.term + ' — ' + q.meaning : (q.acceptedAnswers ? q.acceptedAnswers.join(' / ') : q.answer));
                ansHtml = '<div class="browse-answer-bar">答案：<strong>' + Core.escapeHtml(aText) + '</strong>' +
                  (q.explanation && !(q.meaning && q.term) ? ' · ' + Core.escapeHtml(q.explanation) : '') +
                '</div>';
              }
            }
            var stem = /_{2,}/.test(q.title) && ui.browse.showAnswers
              ? renderBlankSentence(Core, q.title, q.answerText || q.options[q.answer] || '', 'is-ok')
              : Core.escapeHtml(q.title);
            return (
              '<div class="browse-item">' +
                '<div class="browse-item-head"><div class="browse-tags">' +
                  '<span class="status-chip">' + (TYPE_LABEL[q.type] || q.type) + '</span>' +
                  '<span class="quiz-tag quiz-tag-muted">' + Core.escapeHtml(q.unit || '') + '</span>' +
                '</div></div>' +
                '<div class="browse-stem">' + stem + '</div>' +
                optsHtml + ansHtml +
              '</div>'
            );
          }).join('')
        : '<div class="panel empty-state"><div class="empty-state-title">没有匹配题目</div></div>';

      return (
        '<main class="app-main">' +
          '<div class="section-row">' +
            '<h1 class="section-title" style="font-size:22px">题库（' + filtered.length + ' / ' + QUESTIONS.length + '）</h1>' +
            '<label class="toggle-switch"><input type="checkbox" id="browseShowAns" ' + (ui.browse.showAnswers ? 'checked' : '') + ' /><span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span><span>显示答案</span></label>' +
          '</div>' +
          segHtml + unitJumpHtml +
          '<div class="toolbar"><div class="search-wrap">' + Icons.icon('search', { size: 16 }) +
            '<input type="search" class="text-input" id="browseSearch" placeholder="搜索题干、选项或答案…" value="' + Core.escapeHtml(ui.browse.search) + '" />' +
          '</div></div>' +
          '<div class="list-stack">' + rows + '</div>' +
          (totalPages > 1
            ? '<div class="pager"><button type="button" class="btn btn-secondary btn-sm" data-page="-1" ' + (ui.browse.page <= 1 ? 'disabled' : '') + '>上一页</button><span>第 ' + ui.browse.page + ' / ' + totalPages + ' 页</span><button type="button" class="btn btn-secondary btn-sm" data-page="1" ' + (ui.browse.page >= totalPages ? 'disabled' : '') + '>下一页</button></div>'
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
      var ws = document.getElementById('wrongSearch');
      if (ws) ws.addEventListener('input', function (e) {
        var pos = e.target.selectionStart;
        ui.wrong.search = e.target.value;
        render();
        var n = document.getElementById('wrongSearch');
        if (n) { n.focus(); n.setSelectionRange(pos, pos); }
      });
      var wa = document.getElementById('wrongShowAns');
      if (wa) wa.addEventListener('change', function (e) { ui.wrong.showAnswers = e.target.checked; render(); });
      var bs = document.getElementById('browseSearch');
      if (bs) bs.addEventListener('input', function (e) {
        var pos = e.target.selectionStart;
        ui.browse.search = e.target.value;
        ui.browse.page = 1;
        render();
        var n = document.getElementById('browseSearch');
        if (n) { n.focus(); n.setSelectionRange(pos, pos); }
      });
      var ba = document.getElementById('browseShowAns');
      if (ba) ba.addEventListener('change', function (e) { ui.browse.showAnswers = e.target.checked; render(); });
    }

    function exportCurrentBank() {
      var payload = JSON.stringify({
        schema: BankStore.SCHEMA_ID,
        meta: bankRecord.meta,
        units: bankRecord.units,
        questions: bankRecord.questions,
      }, null, 2);
      var blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = BANK_KEY + '.youji-bank.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('已导出 ' + BANK_KEY + '.youji-bank.json');
    }

    function onClick(e) {
      var col = e.target.closest('.mastery-col');
      if (col) {
        var uId = col.getAttribute('data-jump-unit');
        if (uId && UNIT_LABEL_MAP[uId]) {
          ui.browse.unit = uId;
          ui.browse.type = 'all';
          ui.browse.search = '';
          ui.browse.page = 1;
          pendingViewEnter = true;
          ui.view = 'browse';
          render();
          showToast('已筛选：' + UNIT_LABEL_MAP[uId]);
          window.scrollTo({ top: 0, behavior: 'instant' });
          return;
        }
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
        var key = optBtn.getAttribute('data-option');
        if (q.type === 'multi') {
          var arr = Array.isArray(ui.session.drafts[q.id]) ? ui.session.drafts[q.id].slice() : [];
          var idx = arr.indexOf(key);
          if (idx === -1) arr.push(key);
          else arr.splice(idx, 1);
          ui.session.drafts[q.id] = arr.sort();
          saveActiveSession();
          render();
        } else {
          submitAnswer(q, key);
        }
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
      var browseType = e.target.closest('[data-browse-type]');
      if (browseType) {
        ui.browse.type = browseType.getAttribute('data-browse-type');
        ui.browse.page = 1;
        render();
        return;
      }
      var browseUnit = e.target.closest('[data-browse-unit]');
      if (browseUnit) {
        var nextU = browseUnit.getAttribute('data-browse-unit');
        ui.browse.unit = nextU;
        if (nextU !== 'all' && ui.browse.type !== 'all') {
          var hasMatch = QUESTIONS.some(function (q) { return q.unitId === nextU && q.type === ui.browse.type; });
          if (!hasMatch) ui.browse.type = 'all';
        }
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
      else if (act === 'backHome') { saveActiveSession(); ui.navOpen = false; ui.view = 'home'; render(); }
      else if (act === 'prevQ') moveQuestion(-1);
      else if (act === 'nextQ') moveQuestion(1);
      else if (act === 'submitMulti') submitCurrentMulti();
      else if (act === 'toggleNavSheet') { ui.navOpen = !ui.navOpen; render(); }
      else if (act === 'closeNavSheet') { if (ui.navOpen) { ui.navOpen = false; render(); } }
      else if (act === 'finish') finishRound();
      else if (act === 'retryResultWrongs') { if (ui.lastResult && ui.lastResult.wrongItems.length) startWrongRound(ui.lastResult.wrongItems); }
      else if (act === 'startWrongAll') startWrongRound(store.wrongIds.map(function (id) { return BY_ID[id]; }));
      else if (act === 'clearWrong') {
        if (window.confirm('确定清空「' + (META.title || BANK_KEY) + '」错题本吗？')) {
          store.wrongIds = [];
          persist();
          showToast('错题本已清空');
          render();
        }
      } else if (act === 'exportBank') {
        exportCurrentBank();
      } else if (act === 'deleteBank') {
        if (window.confirm('确定移除自定义课程「' + (META.title || BANK_KEY) + '」吗？（进度记录会保留，重新导入同标识可恢复）')) {
          if (hostCtx && hostCtx.removeCustomBank) hostCtx.removeCustomBank(BANK_KEY);
        }
      }
    }

    function onContextMenu(e) {
      if (!mounted || ui.view !== 'quiz' || !ui.session) return;
      var q = BY_ID[ui.session.itemIds[ui.session.index]];
      if (!q || q.type !== 'multi' || ui.session.results[q.id]) return;
      if (!e.target.closest('#questionCard')) return;
      e.preventDefault();
      submitCurrentMulti();
    }

    function onWheel(e) {
      if (!mounted || ui.view !== 'quiz' || !ui.session) return;
      if (Math.abs(e.deltaY) < 8) return;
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
      if (e.key === 'Escape' && ui.navOpen) { e.preventDefault(); ui.navOpen = false; render(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); moveQuestion(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); moveQuestion(1); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (q.type === 'multi' && !ui.session.results[q.id]) submitCurrentMulti();
        else moveQuestion(1);
        return;
      }
      if (!ui.session.results[q.id]) {
        var keys = Core.getOptionOrder(q, ui.session.optionOrders);
        var k = e.key.toUpperCase();
        var idx = /^[1-6]$/.test(k) ? Number(k) - 1 : (/^[A-F]$/.test(k) ? k.charCodeAt(0) - 65 : -1);
        if (idx >= 0 && idx < keys.length) {
          e.preventDefault();
          var origKey = keys[idx];
          if (q.type === 'multi') {
            var arr = Array.isArray(ui.session.drafts[q.id]) ? ui.session.drafts[q.id].slice() : [];
            var p = arr.indexOf(origKey);
            if (p === -1) arr.push(origKey);
            else arr.splice(p, 1);
            ui.session.drafts[q.id] = arr.sort();
            saveActiveSession();
            render();
          } else {
            submitAnswer(q, origKey);
          }
        }
      }
    }

    function mount(container, ctx) {
      appEl = container;
      hostCtx = ctx || {};
      mounted = true;
      store = Core.loadStore(BANK_KEY);
      lastNotifiedView = null;
      appEl.addEventListener('click', onClick);
      appEl.addEventListener('contextmenu', onContextMenu);
      window.addEventListener('wheel', onWheel, { passive: false });
      document.addEventListener('keydown', onKeyDown);
      if (ctx && ctx.initialView === 'start') { startRandomRound(); return; }
      if (ctx && ctx.initialView === 'resume' && store.activeSession) { resumeSession(); return; }
      if (ctx && ctx.initialUnit && UNIT_LABEL_MAP[ctx.initialUnit]) {
        ui.browse.unit = ctx.initialUnit;
        ui.browse.type = 'all';
        ui.browse.search = '';
        ui.browse.page = 1;
      }
      var valid = ['home', 'wrong', 'browse'];
      if (ctx && ctx.initialView && valid.indexOf(ctx.initialView) !== -1) ui.view = ctx.initialView;
      else if (ui.view === 'quiz' && !ui.session) ui.view = 'home';
      render();
    }

    function unmount() {
      if (!mounted) return;
      if (ui.view === 'quiz' && ui.session) saveActiveSession();
      ui.navOpen = false;
      if (document.body && document.body.classList) document.body.classList.remove('has-quiz-dock');
      if (appEl) {
        appEl.removeEventListener('click', onClick);
        appEl.removeEventListener('contextmenu', onContextMenu);
      }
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
      if (opts && opts.unit && UNIT_LABEL_MAP[opts.unit]) {
        ui.browse.unit = opts.unit;
        ui.browse.type = 'all';
        ui.browse.search = '';
        ui.browse.page = 1;
      }
      pendingViewEnter = viewName !== ui.view;
      ui.view = viewName;
      render();
    }

    return { mount: mount, unmount: unmount, setView: setView };
  }

  window.YoujiCustomBank = { create: createCustomBankModule };
})();
