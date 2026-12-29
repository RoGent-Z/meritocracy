/* Unified single-site shell with Home (#home) + Bank Tabs (#maogai / #english) */
(function () {
  'use strict';

  var Core = window.QuizCore;
  var Icons = window.QuizIcons;
  var BankStore = window.YoujiBankStore;
  var CustomBankFactory = window.YoujiCustomBank;
  var Modules = window.ExamQuizModules || {};
  var STUDIO_URL = './studio/';
  var HIDDEN_BUILTINS_KEY = 'exam-quiz:hidden-builtins:v1';

  var BANK_META = {
    home: { title: '优绩主义 · 首页' },
    maogai: { title: '毛概 · 优绩主义' },
    english: { title: '基础学术英语 · 优绩主义' },
  };

  var THEME_COLOR_MAP = {
    home: { light: '#f4f1ea', dark: '#121210' },
    maogai: { light: '#f5f0e6', dark: '#161311' },
    english: { light: '#f1f4f3', dark: '#0f1515' },
  };

  var customBanks = [];
  var customBankMap = Object.create(null);

  function loadHiddenBuiltins() {
    try {
      var raw = JSON.parse(localStorage.getItem(HIDDEN_BUILTINS_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (k, idx) {
        return (k === 'maogai' || k === 'english') && raw.indexOf(k) === idx;
      });
    } catch (_) {
      return [];
    }
  }

  function saveHiddenBuiltins(list) {
    var clean = (Array.isArray(list) ? list : []).filter(function (k, idx, arr) {
      return (k === 'maogai' || k === 'english') && arr.indexOf(k) === idx;
    });
    try {
      if (clean.length) localStorage.setItem(HIDDEN_BUILTINS_KEY, JSON.stringify(clean));
      else localStorage.removeItem(HIDDEN_BUILTINS_KEY);
    } catch (_) {}
  }

  var hiddenBuiltins = loadHiddenBuiltins();

  function isBuiltinHidden(bankKey) {
    return hiddenBuiltins.indexOf(bankKey) !== -1;
  }

  function syncBuiltinTabs() {
    tabButtons.forEach(function (btn) {
      var key = btn.getAttribute('data-bank-tab');
      if (key === 'maogai' || key === 'english') {
        btn.hidden = isBuiltinHidden(key);
      }
    });
    syncNavIndicator(true);
  }

  function removeBuiltinBank(bankKey) {
    if (bankKey !== 'maogai' && bankKey !== 'english') return;
    if (hiddenBuiltins.indexOf(bankKey) === -1) {
      hiddenBuiltins.push(bankKey);
      saveHiddenBuiltins(hiddenBuiltins);
    }
    syncBuiltinTabs();
    var label = bankKey === 'maogai' ? '毛概' : '基础学术英语';
    showToast('已移除：' + label + '（可在首页底部恢复）');
    switchBank('home', null, { force: true });
  }

  function restoreBuiltinBank(bankKey) {
    if (bankKey !== 'maogai' && bankKey !== 'english') return;
    hiddenBuiltins = hiddenBuiltins.filter(function (k) { return k !== bankKey; });
    saveHiddenBuiltins(hiddenBuiltins);
    syncBuiltinTabs();
    var label = bankKey === 'maogai' ? '毛概' : '基础学术英语';
    showToast('已恢复：' + label);
    switchBank('home', null, { force: true });
  }

  var mountEl = document.getElementById('bankMount');
  var headerImportBtn = document.getElementById('headerImportBtn');
  var headerStudioLink = document.getElementById('headerStudioLink');
  var fsBtn = document.getElementById('fullscreenToggle');
  var themeBtn = document.getElementById('themeToggle');
  var themeColorMeta = document.getElementById('themeColorMeta');
  var importInput = document.getElementById('importJsonInput');
  var switcherEl = document.querySelector('.bank-switcher');
  var navIndicatorEl = document.querySelector('.bank-nav-indicator');
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('nav [data-bank-tab]'));
  var brandBtn = document.querySelector('.site-brand-btn');
  var toastEl = document.getElementById('toast');
  var toastTimer = null;

  var currentTheme = Core.loadTheme();
  Core.saveTheme(currentTheme);

  var activeBank = null;
  var activeModule = null;

  function syncNavIndicator(immediate) {
    if (!switcherEl || !navIndicatorEl) return;
    var activeBtn = null;
    for (var i = 0; i < tabButtons.length; i++) {
      if (tabButtons[i].classList.contains('is-active')) {
        activeBtn = tabButtons[i];
        break;
      }
    }
    if (!activeBtn || typeof activeBtn.offsetWidth !== 'number' || activeBtn.offsetWidth <= 0) {
      switcherEl.classList.remove('has-indicator');
      return;
    }
    if (immediate) {
      navIndicatorEl.style.transition = 'none';
    }
    navIndicatorEl.style.width = activeBtn.offsetWidth + 'px';
    navIndicatorEl.style.transform = 'translateX(' + activeBtn.offsetLeft + 'px)';
    switcherEl.classList.add('has-indicator');
    if (immediate) {
      void navIndicatorEl.offsetWidth;
      navIndicatorEl.style.transition = '';
    }
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2200);
  }

  function renderThemeIcon() {
    themeBtn.innerHTML = Icons.icon(currentTheme === 'dark' ? 'sun' : 'moon', { size: 17 });
  }

  function syncThemeColor() {
    if (!themeColorMeta) return;
    var palette = THEME_COLOR_MAP[activeBank || 'home'] || THEME_COLOR_MAP.home;
    themeColorMeta.setAttribute('content', palette[currentTheme] || palette.light);
  }

  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function renderFullscreenIcon() {
    if (!fsBtn) return;
    var isFs = Boolean(getFullscreenElement());
    fsBtn.innerHTML = Icons.icon(isFs ? 'minimize' : 'maximize', { size: 17 });
    fsBtn.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    fsBtn.setAttribute('aria-label', isFs ? '退出全屏' : '进入全屏');
  }

  function toggleFullscreen() {
    var root = document.documentElement;
    if (getFullscreenElement()) {
      var exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn !== 'function') {
        showToast('无法退出全屏');
        return;
      }
      try {
        var exitPromise = exitFn.call(document);
        if (exitPromise && typeof exitPromise.catch === 'function') {
          exitPromise.catch(function () {
            showToast('无法退出全屏');
          });
        }
      } catch (_) {
        showToast('无法退出全屏');
      }
      return;
    }

    var reqFn = root && (root.requestFullscreen || root.webkitRequestFullscreen);
    var fsEnabled = document.fullscreenEnabled !== false && document.webkitFullscreenEnabled !== false;
    if (typeof reqFn !== 'function' || !fsEnabled) {
      showToast('当前浏览器不支持全屏，可添加到主屏幕');
      return;
    }
    try {
      var reqPromise = reqFn.call(root);
      if (reqPromise && typeof reqPromise.catch === 'function') {
        reqPromise.catch(function () {
          showToast('无法进入全屏');
        });
      }
    } catch (_) {
      showToast('无法进入全屏');
    }
  }

  function buildThemeVarsCss(tokens) {
    return (
      '--bg:' + tokens.bg + ';' +
      '--surface:' + tokens.surface + ';' +
      '--surface-muted:' + tokens.surfaceMuted + ';' +
      '--surface-hover:' + tokens.surfaceHover + ';' +
      '--border:' + tokens.border + ';' +
      '--border-strong:' + tokens.borderStrong + ';' +
      '--text:' + tokens.text + ';' +
      '--text-secondary:' + tokens.textSecondary + ';' +
      '--text-muted:' + tokens.textMuted + ';' +
      '--accent:' + tokens.accent + ';' +
      '--accent-hover:' + tokens.accentHover + ';' +
      '--accent-soft:' + tokens.accentSoft + ';' +
      '--accent-ink:' + tokens.accentInk + ';' +
      '--highlight:' + tokens.highlight + ';'
    );
  }

  function applyCustomBankStylesAndTabs() {
    if (!BankStore) return;
    var styleEl = document.getElementById('customBankTheme');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'customBankTheme';
      document.head.appendChild(styleEl);
    }
    var rules = [];
    customBanks.forEach(function (rec) {
      var key = rec.key;
      var theme = BankStore.resolveBankTheme(rec.meta);
      var l = theme.light;
      var d = theme.dark;
      rules.push('html[data-bank="' + key + '"]{' + buildThemeVarsCss(l) + '}');
      rules.push('html[data-bank="' + key + '"][data-theme="dark"]{' + buildThemeVarsCss(d) + '}');
      rules.push('html[data-bank="' + key + '"] .folio-sheet,html[data-bank="' + key + '"] .question-card,html[data-bank="' + key + '"] .result-hero{border-top:2px solid var(--accent);}');
      rules.push('.dot-custom-' + key + '{background:' + l.accent + ';}');
      rules.push('html[data-theme="dark"] .dot-custom-' + key + '{background:' + d.accent + ';}');
      rules.push('.subject-card.is-custom-' + key + '{border-top:2px solid ' + l.accent + ';--arc-color:' + l.accent + ';}');
      rules.push('html[data-theme="dark"] .subject-card.is-custom-' + key + '{border-top-color:' + d.accent + ';--arc-color:' + d.accent + ';}');
      rules.push('.subject-card.is-custom-' + key + ' .bd-fill{background:' + l.accent + ';}');
      rules.push('html[data-theme="dark"] .subject-card.is-custom-' + key + ' .bd-fill{background:' + d.accent + ';}');
      rules.push('.btn-custom-' + key + '{background:' + l.accent + ';color:' + l.accentInk + ';flex:1;}');
      rules.push('.btn-custom-' + key + ':hover:not(:disabled){background:' + l.accentHover + ';}');
      rules.push('html[data-theme="dark"] .btn-custom-' + key + '{background:' + d.accent + ';color:' + d.accentInk + ';}');
      rules.push('html[data-theme="dark"] .btn-custom-' + key + ':hover:not(:disabled){background:' + d.accentHover + ';}');
      THEME_COLOR_MAP[key] = { light: l.bg, dark: d.bg };
      BANK_META[key] = { title: (rec.meta && rec.meta.title ? rec.meta.title : key) + ' · 优绩主义' };
    });
    styleEl.textContent = rules.join('\n');

    if (switcherEl) {
      Array.prototype.slice.call(switcherEl.querySelectorAll('[data-custom-tab="1"]')).forEach(function (el) {
        el.parentNode.removeChild(el);
      });
      customBanks.forEach(function (rec) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bank-tab';
        btn.setAttribute('data-bank-tab', rec.key);
        btn.setAttribute('data-custom-tab', '1');
        var label = (rec.meta && (rec.meta.shortTitle || rec.meta.title)) || rec.key;
        btn.innerHTML =
          '<span class="bank-dot dot-custom-' + rec.key + '" aria-hidden="true"></span>' +
          '<span class="bank-tab-name" data-label="' + Core.escapeHtml(label) + '">' + Core.escapeHtml(label) + '</span>';
        btn.addEventListener('click', function () {
          switchBank(rec.key, null);
        });
        switcherEl.insertBefore(btn, navIndicatorEl || null);
      });
      switcherEl.classList.toggle('has-many-tabs', customBanks.length > 0);
      tabButtons = Array.prototype.slice.call(document.querySelectorAll('nav [data-bank-tab]'));
      tabButtons.forEach(function (btn) {
        var key = btn.getAttribute('data-bank-tab');
        if (key === 'maogai' || key === 'english') {
          btn.hidden = isBuiltinHidden(key);
        }
        var isActive = key === activeBank;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-current', isActive ? 'page' : 'false');
      });
      syncNavIndicator(true);
    }
  }

  function registerCustomBanks(list) {
    customBanks = Array.isArray(list) ? list : [];
    customBankMap = Object.create(null);
    Object.keys(Modules).forEach(function (k) {
      if (k !== 'home' && k !== 'maogai' && k !== 'english') delete Modules[k];
    });
    if (CustomBankFactory) {
      customBanks.forEach(function (rec) {
        if (!rec || !rec.key || rec.key === 'home' || rec.key === 'maogai' || rec.key === 'english') return;
        customBankMap[rec.key] = rec;
        Modules[rec.key] = CustomBankFactory.create(rec);
      });
    }
    applyCustomBankStylesAndTabs();
  }

  function importBankObject(rawObj, opts) {
    if (!BankStore) {
      showToast('当前环境不支持导入题库');
      return Promise.reject(new Error('NO_BANK_STORE'));
    }
    var check = BankStore.validateAndNormalizeBank(rawObj);
    if (!check.ok) {
      var msg = check.errors[0] || '题库格式校验未通过';
      showToast(msg);
      return Promise.reject(new Error(msg));
    }
    var rec = check.bank;
    return BankStore.saveCustomBank(rec).then(function (saved) {
      return BankStore.listCustomBanks().then(function (all) {
        registerCustomBanks(all);
        if (!(opts && opts.silent)) {
          showToast('已导入：' + saved.meta.title + '（' + saved.total + ' 题）');
        }
        switchBank(saved.key, 'home', { force: true });
        return saved;
      });
    }).catch(function (err) {
      showToast('保存失败：' + (err && err.message ? err.message : '未知错误'));
      throw err;
    });
  }

  function importJsonFile(file) {
    if (!file) return;
    if (typeof file.text !== 'function') {
      var reader = new FileReader();
      reader.onload = function () {
        try { importBankObject(JSON.parse(String(reader.result || ''))); }
        catch (_) { showToast('JSON 文件无法解析'); }
      };
      reader.readAsText(file);
      return;
    }
    file.text().then(function (text) {
      var parsed;
      try { parsed = JSON.parse(text); }
      catch (_) { showToast('JSON 文件无法解析'); return; }
      importBankObject(parsed);
    }).catch(function () {
      showToast('读取文件失败');
    });
  }

  function removeCustomBank(key) {
    if (!BankStore) return Promise.resolve();
    return BankStore.deleteCustomBank(key).then(function () {
      return BankStore.listCustomBanks().then(function (all) {
        registerCustomBanks(all);
        delete THEME_COLOR_MAP[key];
        delete BANK_META[key];
        showToast('已移除课程');
        switchBank('home', null, { force: true });
      });
    }).catch(function () {
      showToast('移除失败');
    });
  }

  function parseHash() {
    var raw = String(window.location.hash || '').replace(/^#\/?/, '').trim();
    if (!raw) return { bank: null, subview: null, importedKey: null };
    var parts = raw.split('/').filter(Boolean);
    if (parts[0] === 'imported' && parts[1]) {
      return { bank: parts[1], subview: 'home', importedKey: parts[1] };
    }
    var known = parts[0] === 'home' || parts[0] === 'maogai' || parts[0] === 'english' || Boolean(Modules[parts[0]]);
    var bank = known ? parts[0] : null;
    var subview = parts[1] || null;
    return { bank: bank, subview: subview, importedKey: null };
  }

  function updateHash(bankKey, subview) {
    var target = '#' + bankKey + (bankKey !== 'home' && subview && subview !== 'home' ? '/' + subview : '');
    if (window.location.hash !== target) {
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', target);
      } else {
        window.location.hash = target;
      }
    }
  }

  function switchBank(bankKey, subview, opts) {
    if (!Modules[bankKey]) return;
    if ((bankKey === 'maogai' || bankKey === 'english') && isBuiltinHidden(bankKey)) {
      bankKey = 'home';
      subview = null;
    }
    if (activeBank === bankKey && !(opts && opts.force)) {
      if (subview && activeModule && activeModule.setView) {
        activeModule.setView(subview, opts);
      }
      return;
    }

    var isInitialSwitch = activeBank === null;

    if (activeModule && activeModule.unmount) {
      activeModule.unmount();
    }

    activeBank = bankKey;
    activeModule = Modules[bankKey];

    document.documentElement.setAttribute('data-bank', bankKey);
    document.title = (BANK_META[bankKey] && BANK_META[bankKey].title) || '优绩主义';
    syncThemeColor();

    tabButtons.forEach(function (btn) {
      var isActive = btn.getAttribute('data-bank-tab') === bankKey;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    });
    syncNavIndicator(isInitialSwitch);

    activeModule.mount(mountEl, {
      initialView: subview || 'home',
      initialChapter: opts && opts.chapter,
      initialGroup: opts && opts.group,
      initialUnit: opts && (opts.unit || opts.chapter || opts.group),
      showToast: showToast,
      studioUrl: STUDIO_URL,
      getCustomBanks: function () { return customBanks.slice(); },
      getHiddenBuiltins: function () { return hiddenBuiltins.slice(); },
      removeBuiltinBank: removeBuiltinBank,
      restoreBuiltinBank: restoreBuiltinBank,
      openImportDialog: function () { if (importInput) { importInput.value = ''; importInput.click(); } },
      importJsonFile: importJsonFile,
      importBankObject: importBankObject,
      removeCustomBank: removeCustomBank,
      switchBank: function (nextBank, nextView, nextOpts) {
        switchBank(nextBank, nextView, nextOpts);
      },
      onViewChange: function (viewName) {
        if (activeBank === bankKey && viewName !== 'quiz' && viewName !== 'result') {
          updateHash(bankKey, viewName);
        }
      },
    });

    if (mountEl && mountEl.classList) {
      mountEl.classList.remove('is-bank-entering');
      if (!isInitialSwitch) {
        void mountEl.offsetWidth;
        mountEl.classList.add('is-bank-entering');
      }
    }

    var hashSub = subview && subview !== 'quiz' && subview !== 'result' && subview !== 'start' && subview !== 'resume' ? subview : null;
    updateHash(bankKey, hashSub);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  tabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      switchBank(btn.getAttribute('data-bank-tab'), null);
    });
  });

  if (brandBtn) {
    brandBtn.addEventListener('click', function () {
      switchBank('home', null);
    });
  }

  themeBtn.addEventListener('click', function () {
    currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
    Core.saveTheme(currentTheme);
    renderThemeIcon();
    syncThemeColor();
  });

  if (headerImportBtn) {
    headerImportBtn.innerHTML = Icons.icon('upload', { size: 17 });
    headerImportBtn.addEventListener('click', function () {
      if (importInput) {
        importInput.value = '';
        importInput.click();
      }
    });
  }
  if (headerStudioLink) {
    headerStudioLink.innerHTML = Icons.icon('external', { size: 17 });
  }
  if (fsBtn) {
    fsBtn.addEventListener('click', toggleFullscreen);
  }
  document.addEventListener('fullscreenchange', renderFullscreenIcon);
  document.addEventListener('webkitfullscreenchange', renderFullscreenIcon);
  window.addEventListener('resize', function () {
    syncNavIndicator(true);
  });
  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
    document.fonts.ready.then(function () {
      syncNavIndicator(true);
    });
  }

  window.addEventListener('hashchange', function () {
    var parsed = parseHash();
    if (!parsed.bank) return;
    if (parsed.importedKey && BankStore && typeof BankStore.listCustomBanks === 'function') {
      BankStore.listCustomBanks().then(function (list) {
        registerCustomBanks(list);
        if (Modules[parsed.importedKey]) {
          var rec = customBankMap[parsed.importedKey];
          switchBank(parsed.importedKey, 'home', { force: true });
          showToast('已从工坊加载：' + (rec && rec.meta ? rec.meta.title : parsed.importedKey));
        } else {
          showToast('未找到导入课程，请改用下载 JSON 导入');
        }
      });
      return;
    }
    if (parsed.bank !== activeBank) {
      switchBank(parsed.bank, parsed.subview);
    } else if (parsed.subview && activeModule && activeModule.setView) {
      activeModule.setView(parsed.subview);
    }
  });

  if (importInput) {
    importInput.addEventListener('change', function (e) {
      var file = e.target && e.target.files && e.target.files[0];
      if (file) importJsonFile(file);
    });
  }

  renderThemeIcon();
  renderFullscreenIcon();
  syncBuiltinTabs();
  var init = parseHash();
  if (init.bank && Modules[init.bank] && !init.importedKey && !isBuiltinHidden(init.bank)) {
    switchBank(init.bank, init.subview, { force: true });
  } else {
    switchBank('home', null, { force: true });
  }

  if (BankStore && typeof BankStore.listCustomBanks === 'function') {
    BankStore.listCustomBanks().then(function (list) {
      if (!list.length && !init.importedKey) return;
      registerCustomBanks(list);
      var target = parseHash();
      if (init.importedKey && Modules[init.importedKey]) {
        var rec = customBankMap[init.importedKey];
        switchBank(init.importedKey, 'home', { force: true });
        showToast('已从工坊加载：' + (rec && rec.meta ? rec.meta.title : init.importedKey));
      } else if (target.bank && Modules[target.bank] && target.bank !== activeBank) {
        switchBank(target.bank, target.subview, { force: true });
      } else if (activeBank === 'home') {
        switchBank('home', null, { force: true });
      }
    });
  }
})();
