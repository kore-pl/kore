/* kore 主壳 · 服务管理（web/service.js）——零框架 / 零 CDN / 无外链。
   调用形态：POST /api/v1/invoke/<id>/<id>.<action>（本例 /api/v1/invoke/service/service.list）；
   方法段一律写完整限定名 service.*，裸动词只是插件侧兼容，不得依赖。

   window.KoreService.render(container) → { destroy }。

   **权限口径（ADR-0018，UI 必须诚实）**：服务启停 / 自启开关 / drop-in 写入需要宿主 root，
   而内核受控命令形状表只开放 systemctl 只读子命令，插件无法声明这些动作，也不得自行提权。
   因此：
     · 写按钮**渲染为禁用态 + 可见原因**，不是「点了以后弹个错」——不让用户白点；
     · 危险操作（stop/disable 关键服务）的**二次确认对话框照常实现**，作为未来通道打开
       时的既定交互，但确认后仍会拿到 E_UNSUPPORTED，前端如实展示、绝不假装成功；
     · 页面顶部常驻一条「当前只读」口径条，说明为什么、以及去哪个页面看真实状态。
   判据：本页任何按钮都不允许把「没执行」渲染成「已执行」。 */
(function () {
  'use strict';
  var API = '/api/v1/invoke/service/';
  var TIMEOUT_MS = 15000;
  // 列表分批渲染（默认 30 行 + 加载更多），避免几百个单元一次铺开。
  var PAGE_SIZE = 30;
  var FILTERS = [
    ['all', '全部'], ['running', '运行中'], ['stopped', '已停止'], ['failed', '失败']
  ];
  // 日志时间窗（与插件侧白名单同口径，前端不发明新值）。
  var SINCE_OPTIONS = [['-1h', '最近 1 小时'], ['-6h', '最近 6 小时'],
    ['-24h', '最近 24 小时'], ['-7d', '最近 7 天'], ['-30d', '最近 30 天']];
  var LOG_LIMIT = 200;

  function fresh() {
    return {
      root: null, destroyed: false,
      env: null, envError: '', envMsg: null,
      items: [], total: 0, filter: 'all', shown: PAGE_SIZE,
      listError: '', listCode: '', loading: false, listHost: null, countHost: null, noteHost: null,
      moreBtn: null,
      detail: null, detailUnit: '', detailHost: null, detailError: '', detailCode: '',
      detailTab: 'status', logs: null, logsError: '', logsSince: '-24h', logsHost: null,
      config: null, configError: '', configHost: null,
      // 危险操作二次确认（两级：先确认意图，关键单元再要求输入单元名）
      confirm: null, confirmHost: null, confirmMsg: null, confirmInput: '', confirmNeedType: false,
      startup: null, startupError: '', startupHost: null,
      protectedList: null, protectedHost: null,
      writeNotice: ''
    };
  }
  var S = fresh();

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function add(p, c) { p.appendChild(c); return c; }
  function on(n, fn) { n.addEventListener('click', fn); return n; }
  function cookie(name) {
    var parts = document.cookie ? document.cookie.split(';') : [];
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].trim();
      if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    }
    return '';
  }
  function invoke(method, params) {
    var token = cookie('kore_csrf');
    if (!token) return Promise.reject(new Error('缺少 CSRF 令牌，请刷新页面或重新登录'));
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var init = { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token },
      body: JSON.stringify(params || {}) };
    if (ctrl) init.signal = ctrl.signal;
    return fetch(API + method, init).then(function (res) {
      return res.text().then(function (raw) {
        if (timer !== null) clearTimeout(timer);
        var data = {};
        if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (!res.ok) {
          var err = new Error(data.message || ('请求失败（HTTP ' + res.status + '）'));
          err.code = data.code || ''; err.detail = data.detail || null; throw err;
        }
        return data;
      });
    }, function (cause) {
      if (timer !== null) clearTimeout(timer);
      var err = new Error(cause && cause.name === 'AbortError'
        ? '请求超时（' + (TIMEOUT_MS / 1000) + ' 秒）：服务管理插件可能未启动'
        : '请求失败：' + ((cause && cause.message) || '网络错误'));
      err.code = 'E_TIMEOUT';
      throw err;
    });
  }
  function fmtMem(bytes) {
    // -1 = 无数据（systemd 对部分单元不报 MemoryCurrent），显示「—」而不是 0。
    if (typeof bytes !== 'number' || bytes < 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KiB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MiB';
    return (bytes / 1073741824).toFixed(2) + ' GiB';
  }
  function fmtUptime(seconds) {
    if (typeof seconds !== 'number' || seconds < 0) return '—';
    var d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    if (d > 0) return d + ' 天 ' + h + ' 小时';
    if (h > 0) return h + ' 小时 ' + m + ' 分';
    return m + ' 分';
  }
  /* 状态色标：与主壳既有语义一致（active=绿 / failed=红 / 其它=灰）。 */
  function stateTone(activeState) {
    if (activeState === 'active') return 'ok';
    if (activeState === 'failed') return 'bad';
    if (activeState === 'activating' || activeState === 'deactivating') return 'warn';
    return 'idle';
  }
  function stateLabel(activeState, subState) {
    if (activeState === 'active') return '运行中' + (subState && subState !== 'running' ? '（' + subState + '）' : '');
    if (activeState === 'failed') return '失败';
    if (activeState === 'inactive') return '已停止';
    if (activeState === 'activating') return '启动中';
    if (activeState === 'deactivating') return '停止中';
    return activeState || '未知';
  }
  function enabledLabel(enabled) {
    if (enabled === 'enabled') return '开机自启';
    if (enabled === 'disabled') return '未自启';
    if (enabled === 'static') return '静态（无自启概念）';
    if (enabled === 'masked') return '已屏蔽';
    return '未知';
  }
  /* 写动作被结构性禁用：按钮统一禁用 + title 说明原因，不让用户白点。 */
  function writeBlocked() {
    return !S.env || !S.env.can_control;
  }
  function writeBlockedReason() {
    if (!S.env) return '正在检测宿主环境…';
    return S.env.control_reason || '服务启停需要宿主 root 权限，当前受控提权通道未开放 systemctl 写动词。';
  }
  function writeHint() {
    return (S.env && S.env.control_hint) || '请在宿主终端执行 systemctl 命令；本页可查看状态、日志与配置。';
  }
  function injectCSS() {
    if (document.getElementById('kore-service-css')) return;
    var style = document.createElement('style');
    style.id = 'kore-service-css';
    style.textContent = [
      '.svc{margin:0;padding:0;font-size:14px;color:var(--kore-text,#1f2329)}',
      '.svc-banner{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;margin:0 0 12px;',
      'border-left:4px solid var(--kore-warn,#d97706);background:var(--kore-warn-bg,rgba(217,119,6,.08));',
      'border-radius:var(--kore-radius-container,8px);line-height:1.6}',
      '.svc-banner b{font-weight:600}',
      '.svc-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px}',
      '.svc-chip{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;',
      'border:1px solid var(--kore-border-2,#d0d5dd);border-radius:999px;background:transparent;',
      'cursor:pointer;font-size:13px;color:inherit;line-height:1}',
      '.svc-chip[aria-pressed="true"]{background:var(--kore-accent,#2563eb);color:#fff;border-color:transparent}',
      '.svc-chip .n{opacity:.75;font-variant-numeric:tabular-nums}',
      '.svc-search{flex:1 1 200px;min-height:44px;padding:0 12px;border:1px solid var(--kore-border-2,#d0d5dd);',
      'border-radius:8px;background:var(--kore-bg,#fff);color:inherit;font-size:14px}',
      '.svc-table{width:100%;border-collapse:collapse;font-size:13px}',
      '.svc-table th{text-align:left;font-weight:600;padding:10px 8px;border-bottom:1px solid var(--kore-border-2,#d0d5dd);',
      'white-space:nowrap;font-size:12px;text-transform:none;opacity:.8}',
      '.svc-table td{padding:10px 8px;border-bottom:1px solid var(--kore-border-1,#eaecf0);vertical-align:middle}',
      '.svc-table tbody tr:hover{background:var(--kore-hover,rgba(37,99,235,.04))}',
      '.svc-name{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}',
      '.svc-desc{opacity:.72;font-size:12px;margin-top:2px;max-width:420px;overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap}',
      '.svc-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle}',
      '.svc-dot.ok{background:#16a34a}.svc-dot.bad{background:#dc2626}',
      '.svc-dot.warn{background:#d97706}.svc-dot.idle{background:#9ca3af}',
      '.svc-actions{display:flex;gap:6px;flex-wrap:wrap}',
      '.svc-btn{min-height:44px;min-width:44px;padding:0 12px;border:1px solid var(--kore-border-2,#d0d5dd);',
      'border-radius:8px;background:transparent;color:inherit;cursor:pointer;font-size:13px}',
      '.svc-btn:hover:not(:disabled){background:var(--kore-hover,rgba(37,99,235,.08))}',
      '.svc-btn:disabled{opacity:.45;cursor:not-allowed}',
      '.svc-btn.primary{background:var(--kore-accent,#2563eb);color:#fff;border-color:transparent}',
      '.svc-empty{padding:32px 16px;text-align:center;opacity:.75;line-height:1.8}',
      '.svc-err{padding:12px;border-radius:8px;background:rgba(220,38,38,.08);',
      'border-left:4px solid #dc2626;margin:0 0 12px;line-height:1.7}',
      '.svc-more{display:flex;justify-content:center;padding:12px 0}',
      '.svc-drawer{position:fixed;top:0;right:0;bottom:0;width:min(560px,100%);z-index:60;',
      'background:var(--kore-bg,#fff);border-left:1px solid var(--kore-border-2,#d0d5dd);',
      'display:flex;flex-direction:column;box-shadow:-8px 0 32px rgba(0,0,0,.18)}',
      '.svc-drawer-h{display:flex;align-items:center;gap:10px;padding:14px 16px;',
      'border-bottom:1px solid var(--kore-border-1,#eaecf0)}',
      '.svc-drawer-h h3{margin:0;font-size:15px;font-family:ui-monospace,monospace}',
      '.svc-drawer-x{margin-left:auto;min-height:44px;min-width:44px;border:0;background:transparent;',
      'cursor:pointer;font-size:18px;color:inherit}',
      '.svc-tabs{display:flex;gap:4px;padding:0 16px;border-bottom:1px solid var(--kore-border-1,#eaecf0)}',
      '.svc-tab{min-height:44px;padding:0 14px;border:0;background:transparent;cursor:pointer;',
      'font-size:13px;color:inherit;border-bottom:2px solid transparent}',
      '.svc-tab[aria-selected="true"]{border-bottom-color:var(--kore-accent,#2563eb);font-weight:600}',
      '.svc-drawer-b{flex:1;overflow:auto;padding:16px;line-height:1.7}',
      '.svc-kv{display:grid;grid-template-columns:112px 1fr;gap:8px 12px;font-size:13px}',
      '.svc-kv dt{opacity:.7}.svc-kv dd{margin:0;word-break:break-all}',
      '.svc-pre{margin:0;padding:12px;border-radius:8px;background:var(--kore-code-bg,rgba(0,0,0,.04));',
      'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.6;',
      'white-space:pre-wrap;word-break:break-word;max-height:46vh;overflow:auto}',
      '.svc-log{margin:0;padding:0;list-style:none;font-family:ui-monospace,monospace;font-size:12px}',
      '.svc-log li{padding:3px 0;border-bottom:1px solid var(--kore-border-1,#eaecf0);word-break:break-all}',
      '.svc-mask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:70}',
      '.svc-dialog{position:fixed;z-index:71;top:50%;left:50%;transform:translate(-50%,-50%);',
      'width:min(440px,calc(100% - 32px));background:var(--kore-bg,#fff);border-radius:12px;',
      'padding:20px;box-shadow:0 24px 64px rgba(0,0,0,.28)}',
      '.svc-dialog h4{margin:0 0 8px;font-size:15px}',
      '.svc-dialog p{margin:0 0 12px;font-size:13px;line-height:1.7;opacity:.85}',
      '.svc-dialog input{width:100%;min-height:44px;padding:0 12px;border-radius:8px;',
      'border:1px solid var(--kore-border-2,#d0d5dd);background:var(--kore-bg,#fff);color:inherit;font-size:14px}',
      '.svc-dialog-f{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}',
      '.svc-guard{padding:8px 10px;border-radius:8px;background:rgba(220,38,38,.08);',
      'border-left:3px solid #dc2626;font-size:12.5px;margin:0 0 12px;line-height:1.6}',
      /* 手机：表格转卡片、抽屉全屏、触摸目标 ≥44px（裁决41 硬约束）。 */
      '@media (max-width:640px){',
      '.svc-table thead{display:none}',
      '.svc-table tbody tr{display:block;border:1px solid var(--kore-border-1,#eaecf0);',
      'border-radius:10px;margin-bottom:10px;padding:10px}',
      '.svc-table td{display:flex;justify-content:space-between;gap:12px;border:0;padding:5px 0}',
      '.svc-table td::before{content:attr(data-label);opacity:.65;font-size:12px;flex:0 0 auto}',
      '.svc-drawer{width:100%;top:0;border-left:0}',
      '.svc-dialog{width:calc(100% - 24px);padding:16px}',
      '.svc-desc{max-width:100%;white-space:normal}',
      '}'
    ].join('');
    document.head.appendChild(style);
  }

  /* ── 列表 ─────────────────────────────────────────────────────────── */
  function loadEnv() {
    return invoke('service.environment', {}).then(function (data) {
      S.env = data;
      if (!data.available) {
        S.envError = data.reason || '宿主未提供 systemd';
        S.envMsg = data.hint || '';
      } else {
        S.envError = '';
        S.envMsg = '';
      }
      renderBanner();
      return data;
    }).catch(function (err) {
      S.envError = err.message || '环境探测失败';
      S.envMsg = (err.detail && err.detail.hint) || '';
      S.env = { available: false, can_control: false, control_reason: S.envError,
        control_hint: S.envMsg || '请确认服务管理插件已安装并运行。' };
      renderBanner();
      return null;
    });
  }
  function renderBanner() {
    if (!S.bannerHost) return;
    S.bannerHost.textContent = '';
    if (!S.env) {
      add(S.bannerHost, el('div', 'svc-banner', '正在检测宿主 systemd 环境…'));
      return;
    }
    if (!S.env.available) {
      var bad = add(S.bannerHost, el('div', 'svc-banner'));
      add(bad, el('b', null, '本机无法使用服务管理：'));
      add(bad, el('span', null, S.envError || '未检测到 systemd'));
      if (S.envMsg) add(bad, el('span', null, '　' + S.envMsg));
      return;
    }
    // 只读口径条常驻：写动作结构性不可用必须"写在脸上"，不能只靠按钮禁用态暗示。
    var banner = add(S.bannerHost, el('div', 'svc-banner'));
    add(banner, el('b', null, '当前为只读视图：'));
    add(banner, el('span', null, '服务启停与开机自启需要宿主 root 权限，而受控提权通道尚未开放 systemctl 写动词，因此本页不提供启停能力。'));
    if (S.env.control_hint) add(banner, el('span', null, '　' + S.env.control_hint));
  }
  function loadList(reset) {
    if (S.destroyed) return;
    S.loading = true; renderListNote();
    return invoke('service.list', { filter: S.filter }).then(function (data) {
      S.loading = false;
      S.items = data.items || [];
      S.total = data.total || 0;
      S.listError = ''; S.listCode = '';
      if (reset) S.shown = PAGE_SIZE;
      renderList();
    }).catch(function (err) {
      S.loading = false;
      S.listError = err.message || '加载失败';
      S.listCode = err.code || '';
      if (err.code === 'E_UNSUPPORTED') {
        S.listError = ((err.detail && err.detail.reason) || err.message) + ' ' +
          ((err.detail && err.detail.hint) || '');
      }
      renderList();
    });
  }
  function renderListNote() {
    if (!S.noteHost) return;
    S.noteHost.textContent = S.loading ? '正在读取服务列表…' : '';
  }
  function matchSearch(item, q) {
    if (!q) return true;
    var needle = q.toLowerCase();
    return (item.name || '').toLowerCase().indexOf(needle) >= 0 ||
      (item.description || '').toLowerCase().indexOf(needle) >= 0;
  }
  function visibleItems() {
    var q = S.searchInput ? S.searchInput.value.trim() : '';
    var out = [];
    for (var i = 0; i < S.items.length; i++) {
      if (matchSearch(S.items[i], q)) out.push(S.items[i]);
    }
    return out;
  }
  function renderList() {
    if (!S.listHost) return;
    S.listHost.textContent = '';
    if (S.listError) {
      var box = add(S.listHost, el('div', 'svc-err'));
      add(box, el('div', null, S.listError));
      var retry = add(box, el('button', 'svc-btn', '重试'));
      retry.style.marginTop = '10px';
      on(retry, function () { loadList(true); });
      renderCount(0);
      return;
    }
    var items = visibleItems();
    if (!items.length) {
      var empty = add(S.listHost, el('div', 'svc-empty'));
      if (S.items.length && S.searchInput && S.searchInput.value.trim()) {
        add(empty, el('div', null, '没有匹配「' + S.searchInput.value.trim() + '」的服务。'));
        var clear = add(empty, el('button', 'svc-btn', '清空搜索'));
        on(clear, function () { S.searchInput.value = ''; renderList(); });
      } else if (S.filter === 'all') {
        add(empty, el('div', null, '这台机器上还没有可管理的 systemd 服务。'));
        add(empty, el('div', null, '装一个服务（例如 nginx）后回到本页刷新即可看到。'));
        var refresh = add(empty, el('button', 'svc-btn', '刷新'));
        on(refresh, function () { loadList(true); });
      } else {
        add(empty, el('div', null, '当前筛选下没有服务。'));
        var toAll = add(empty, el('button', 'svc-btn', '查看全部服务'));
        on(toAll, function () { setFilter('all'); });
      }
      renderCount(0);
      return;
    }
    var table = add(S.listHost, el('table', 'svc-table'));
    var thead = add(table, el('thead'));
    var hrow = add(thead, el('tr'));
    ['服务', '状态', '开机自启', 'PID', '内存', '操作'].forEach(function (label) {
      add(hrow, el('th', null, label));
    });
    var tbody = add(table, el('tbody'));
    var shown = Math.min(S.shown, items.length);
    for (var i = 0; i < shown; i++) {
      tbody.appendChild(rowFor(items[i]));
    }
    renderCount(items.length);
    renderMore(shown, items.length);
  }
  function rowFor(item) {
    var tr = el('tr');
    var tdName = add(tr, el('td'));
    tdName.setAttribute('data-label', '服务');
    var nameWrap = add(tdName, el('div', 'svc-name', item.name));
    if (item.description) add(tdName, el('div', 'svc-desc', item.description));
    var tdState = add(tr, el('td'));
    tdState.setAttribute('data-label', '状态');
    var dot = add(tdState, el('span', 'svc-dot ' + stateTone(item.active_state)));
    dot.setAttribute('aria-hidden', 'true');
    add(tdState, el('span', null, stateLabel(item.active_state, item.sub_state)));
    var tdEnabled = add(tr, el('td', null, enabledLabel(item.enabled)));
    tdEnabled.setAttribute('data-label', '开机自启');
    var tdPid = add(tr, el('td', null, item.main_pid > 0 ? String(item.main_pid) : '—'));
    tdPid.setAttribute('data-label', 'PID');
    var tdMem = add(tr, el('td', null, fmtMem(item.memory_bytes)));
    tdMem.setAttribute('data-label', '内存');
    var tdAct = add(tr, el('td'));
    tdAct.setAttribute('data-label', '操作');
    var acts = add(tdAct, el('div', 'svc-actions'));
    var detailBtn = add(acts, el('button', 'svc-btn', '详情'));
    on(detailBtn, function () { openDetail(item.name); });
    var startBtn = add(acts, el('button', 'svc-btn', '启动'));
    applyWriteGuard(startBtn, '启动');
    on(startBtn, function () { attemptWrite('start', item.name, false); });
    var restartBtn = add(acts, el('button', 'svc-btn', '重启'));
    applyWriteGuard(restartBtn, '重启');
    on(restartBtn, function () { attemptWrite('restart', item.name, false); });
    var stopBtn = add(acts, el('button', 'svc-btn', '停止'));
    applyWriteGuard(stopBtn, '停止');
    // 停止是危险操作：先用 detail 拿到 protection 再决定要不要二级确认。
    on(stopBtn, function () { openDangerConfirm('stop', item); });
    return tr;
  }
  /* 写按钮统一护栏：禁用 + title 说明，而不是点了才报错。 */
  function applyWriteGuard(button, label) {
    if (writeBlocked()) {
      button.disabled = true;
      button.title = label + '需要宿主 root 权限：' + writeBlockedReason();
    }
  }
  function renderCount(visible) {
    if (!S.countHost) return;
    S.countHost.textContent = '共 ' + S.total + ' 个服务' +
      (visible !== S.total ? '，当前显示 ' + visible + ' 个' : '');
  }
  function renderMore(shown, total) {
    if (!S.moreHost) return;
    S.moreHost.textContent = '';
    if (shown >= total) return;
    var wrap = add(S.moreHost, el('div', 'svc-more'));
    var more = add(wrap, el('button', 'svc-btn', '加载更多（还有 ' + (total - shown) + ' 个）'));
    on(more, function () { S.shown += PAGE_SIZE; renderList(); });
  }
  function setFilter(next) {
    S.filter = next; S.shown = PAGE_SIZE;
    if (S.filterHost) {
      var chips = S.filterHost.querySelectorAll('.svc-chip');
      for (var i = 0; i < chips.length; i++) {
        chips[i].setAttribute('aria-pressed', chips[i].getAttribute('data-filter') === next ? 'true' : 'false');
      }
    }
    loadList(true);
  }

  /* ── 详情抽屉 ─────────────────────────────────────────────────────── */
  function openDetail(unit) {
    S.detailUnit = unit; S.detail = null; S.detailError = ''; S.detailCode = '';
    S.detailTab = 'status'; S.logs = null; S.logsError = ''; S.config = null; S.configError = '';
    renderDetail();
    loadDetail();
  }
  function loadDetail() {
    return invoke('service.status', { unit: S.detailUnit }).then(function (data) {
      S.detail = data; S.detailError = ''; renderDetail();
    }).catch(function (err) {
      S.detailError = err.message || '读取详情失败';
      S.detailCode = err.code || '';
      renderDetail();
    });
  }
  function closeDetail() {
    S.detail = null; S.detailUnit = ''; S.detailError = ''; S.logs = null; S.config = null;
    if (S.drawerMask) { S.drawerMask.remove(); S.drawerMask = null; }
    if (S.drawerEl) { S.drawerEl.remove(); S.drawerEl = null; }
  }
  function renderDetail() {
    if (S.drawerEl) { S.drawerEl.remove(); S.drawerEl = null; }
    if (S.drawerMask) { S.drawerMask.remove(); S.drawerMask = null; }
    if (!S.detailUnit) return;
    var mask = document.createElement('div');
    mask.className = 'svc-mask';
    on(mask, closeDetail);
    document.body.appendChild(mask);
    S.drawerMask = mask;
    var drawer = document.createElement('aside');
    drawer.className = 'svc-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', '服务详情 ' + S.detailUnit);
    document.body.appendChild(drawer);
    S.drawerEl = drawer;
    var head = add(drawer, el('div', 'svc-drawer-h'));
    add(head, el('h3', null, S.detailUnit));
    var close = add(head, el('button', 'svc-drawer-x', '×'));
    close.setAttribute('aria-label', '关闭详情');
    on(close, closeDetail);
    var tabs = add(drawer, el('div', 'svc-tabs'));
    [['status', '状态'], ['logs', '日志'], ['config', '配置']].forEach(function (pair) {
      var tab = add(tabs, el('button', 'svc-tab', pair[1]));
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', S.detailTab === pair[0] ? 'true' : 'false');
      on(tab, function () {
        S.detailTab = pair[0];
        // 切页签时按需加载：日志/配置不随详情首屏一起拉，避免一次开抽屉发三个请求。
        if (S.detailTab === 'logs' && S.logs === null) { renderDetail(); loadLogs(); return; }
        if (S.detailTab === 'config' && S.config === null) { renderDetail(); loadConfig(); return; }
        renderDetail();
      });
    });
    var body = add(drawer, el('div', 'svc-drawer-b'));
    if (S.detailError) {
      var errBox = add(body, el('div', 'svc-err'));
      add(errBox, el('div', null, S.detailError));
      var retry = add(errBox, el('button', 'svc-btn', '重试'));
      on(retry, loadDetail);
      return;
    }
    if (!S.detail) { add(body, el('div', 'svc-empty', '正在读取…')); return; }
    if (S.detailTab === 'status') renderDetailStatus(body);
    else if (S.detailTab === 'logs') renderDetailLogs(body);
    else renderDetailConfig(body);
  }
  function renderDetailStatus(body) {
    var d = S.detail;
    if (d.protection && d.protection.protected) {
      var guard = add(body, el('div', 'svc-guard'));
      add(guard, el('b', null, '受保护服务：'));
      add(guard, el('span', null, d.protection.reason));
    }
    var dl = add(body, el('dl', 'svc-kv'));
    function kv(key, value) {
      add(dl, el('dt', null, key));
      add(dl, el('dd', null, value));
    }
    kv('状态', stateLabel(d.active_state, d.sub_state));
    kv('开机自启', enabledLabel(d.enabled));
    kv('主进程 PID', d.main_pid > 0 ? String(d.main_pid) : '—');
    kv('内存占用', fmtMem(d.memory_bytes));
    kv('启动时间', d.started_at || '—');
    kv('已运行', fmtUptime(d.uptime_s));
    kv('重启次数', typeof d.n_restarts === 'number' ? String(d.n_restarts) : '—');
    kv('最近日志', d.log_lines >= 0 ? d.log_lines + ' 行（24 小时内）' : '—');
    kv('单元文件', d.unit_file || '—');
    kv('硬依赖', (d.requires && d.requires.length) ? d.requires.join('、') : '—');
    kv('弱依赖', (d.wants && d.wants.length) ? d.wants.join('、') : '—');
    var acts = add(body, el('div', 'svc-actions'));
    acts.style.marginTop = '16px';
    [['start', '启动'], ['restart', '重启'], ['stop', '停止'], ['reload', '重载']].forEach(function (pair) {
      var button = add(acts, el('button', 'svc-btn', pair[1]));
      applyWriteGuard(button, pair[1]);
      on(button, function () {
        var dangerous = pair[0] === 'stop' || pair[0] === 'restart';
        if (dangerous) openDangerConfirm(pair[0], { name: S.detailUnit, protection: d.protection });
        else attemptWrite(pair[0], S.detailUnit, false);
      });
    });
    var toggle = add(acts, el('button', 'svc-btn', d.enabled === 'enabled' ? '关闭自启' : '开启自启'));
    applyWriteGuard(toggle, '开机自启开关');
    on(toggle, function () {
      var verb = d.enabled === 'enabled' ? 'disable' : 'enable';
      if (verb === 'disable' && d.protection && d.protection.protected) {
        openDangerConfirm(verb, { name: S.detailUnit, protection: d.protection });
      } else {
        attemptWrite(verb, S.detailUnit, false);
      }
    });
    if (!writeBlocked()) return;
    var why = add(body, el('div', 'svc-banner'));
    why.style.marginTop = '16px';
    add(why, el('b', null, '为什么不能直接操作：'));
    add(why, el('span', null, writeBlockedReason() + '　' + writeHint()));
  }
  function renderDetailLogs(body) {
    var bar = add(body, el('div', 'svc-toolbar'));
    var select = document.createElement('select');
    select.className = 'svc-search';
    select.style.flex = '0 0 auto';
    select.style.minWidth = '150px';
    select.setAttribute('aria-label', '日志时间范围');
    SINCE_OPTIONS.forEach(function (pair) {
      var option = document.createElement('option');
      option.value = pair[0]; option.textContent = pair[1];
      if (S.logsSince === pair[0]) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener('change', function () {
      S.logsSince = select.value; loadLogs();
    });
    bar.appendChild(select);
    var reload = add(bar, el('button', 'svc-btn', '刷新日志'));
    on(reload, loadLogs);
    if (S.logsError) {
      var errBox = add(body, el('div', 'svc-err'));
      add(errBox, el('div', null, S.logsError));
      return;
    }
    if (!S.logs) { add(body, el('div', 'svc-empty', '正在读取日志…')); return; }
    if (!S.logs.length) {
      add(body, el('div', 'svc-empty', '这个时间范围内没有日志。换个时间范围再试。'));
      return;
    }
    var list = add(body, el('ul', 'svc-log'));
    S.logs.forEach(function (line) { add(list, el('li', null, line)); });
    add(body, el('div', 'svc-desc', '仅显示最近 ' + S.logs.length + ' 行（上限 ' + LOG_LIMIT + '）。'));
  }
  function loadLogs() {
    S.logsError = '';
    return invoke('service.logs', { unit: S.detailUnit, limit: LOG_LIMIT, since: S.logsSince })
      .then(function (data) {
        S.logs = data.lines || [];
        renderDetail();
      }).catch(function (err) {
        S.logsError = err.message || '读取日志失败';
        renderDetail();
      });
  }
  function renderDetailConfig(body) {
    if (S.configError) {
      var errBox = add(body, el('div', 'svc-err'));
      add(errBox, el('div', null, S.configError));
      return;
    }
    if (!S.config) { add(body, el('div', 'svc-empty', '正在读取配置…')); return; }
    var dl = add(body, el('dl', 'svc-kv'));
    add(dl, el('dt', null, '单元文件'));
    add(dl, el('dd', null, S.config.unit_file || '—'));
    var pre = add(body, el('pre', 'svc-pre', S.config.content || '（空）'));
    pre.style.marginTop = '12px';
    var note = add(body, el('div', 'svc-banner'));
    note.style.marginTop = '12px';
    add(note, el('b', null, '只读：'));
    add(note, el('span', null, S.config.write_reason ||
      '写入配置需要宿主 root 权限，当前通道未开放，因此这里只展示不修改。'));
  }
  function loadConfig() {
    S.configError = '';
    return invoke('service.config.get', { unit: S.detailUnit }).then(function (data) {
      S.config = data; renderDetail();
    }).catch(function (err) {
      S.configError = err.message || '读取配置失败';
      renderDetail();
    });
  }

  /* ── 危险操作二次确认（两级）─────────────────────────────────────── */
  function openDangerConfirm(verb, item) {
    var protection = item.protection || null;
    var needsGuard = !!(protection && protection.protected);
    S.confirm = { verb: verb, unit: item.name, protection: protection };
    // 关键服务（stop/disable + 保护名单）：要求输入单元名做第二级确认。
    S.confirmNeedType = needsGuard && (verb === 'stop' || verb === 'disable');
    S.confirmInput = '';
    S.confirmMsg = '';
    renderConfirm();
  }
  function renderConfirm() {
    if (S.confirmHost) { S.confirmHost.remove(); S.confirmHost = null; }
    if (S.confirmMask) { S.confirmMask.remove(); S.confirmMask = null; }
    if (!S.confirm) return;
    var mask = document.createElement('div');
    mask.className = 'svc-mask';
    on(mask, closeConfirm);
    document.body.appendChild(mask);
    S.confirmMask = mask;
    var dialog = document.createElement('div');
    dialog.className = 'svc-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    S.confirmHost = dialog;
    var verbLabel = { stop: '停止', restart: '重启', disable: '关闭开机自启', enable: '开启开机自启' }[S.confirm.verb] || S.confirm.verb;
    add(dialog, el('h4', null, '确认' + verbLabel + ' ' + S.confirm.unit + '？'));
    if (S.confirm.protection && S.confirm.protection.protected) {
      var guard = add(dialog, el('div', 'svc-guard'));
      add(guard, el('b', null, '这是关键服务：'));
      add(guard, el('span', null, S.confirm.protection.reason));
    }
    var desc = add(dialog, el('p'));
    if (S.confirm.verb === 'stop') {
      desc.textContent = '停止后该服务不再对外提供能力，依赖它的站点与应用可能立刻报错。';
    } else if (S.confirm.verb === 'disable') {
      desc.textContent = '关闭自启后，下次开机不会自动拉起该服务。';
    } else if (S.confirm.verb === 'restart') {
      desc.textContent = '重启会短暂中断服务，正在处理的请求可能失败。';
    } else {
      desc.textContent = '该操作会改变服务的开机行为。';
    }
    var input = null;
    if (S.confirmNeedType) {
      var tip = add(dialog, el('p', null, '为避免误操作，请手动输入服务名 ' + S.confirm.unit + ' 确认：'));
      tip.style.fontSize = '12.5px';
      input = document.createElement('input');
      input.type = 'text';
      input.setAttribute('aria-label', '输入服务名确认');
      input.placeholder = S.confirm.unit;
      input.value = S.confirmInput;
      input.addEventListener('input', function () {
        S.confirmInput = input.value;
        syncConfirmButtons();
      });
      add(dialog, input);
    }
    // 写通道未开放时，如实说明「确认后仍会失败」，而不是让用户点完才发现。
    var blocked = add(dialog, el('div', 'svc-guard'));
    blocked.style.background = 'rgba(217,119,6,.10)';
    blocked.style.borderLeftColor = '#d97706';
    add(blocked, el('b', null, '注意：'));
    add(blocked, el('span', null, writeBlocked()
      ? '当前版本没有插入启停能力（需要宿主 root，受控通道未开放 systemctl 写动词）。确认后请求会被明确拒绝并展示原因，不会真正执行。'
      : '该操作会立即执行并记入操作审计。'));
    if (S.confirmMsg) {
      var msgBox = add(dialog, el('div', 'svc-err'));
      add(msgBox, el('div', null, S.confirmMsg));
    }
    var footer = add(dialog, el('div', 'svc-dialog-f'));
    var cancel = add(footer, el('button', 'svc-btn', '取消'));
    on(cancel, closeConfirm);
    var ok = add(footer, el('button', 'svc-btn primary', '确认' + verbLabel));
    on(ok, function () { submitConfirm(); });
    S.confirmOk = ok;
    syncConfirmButtons();
  }
  function syncConfirmButtons() {
    if (!S.confirmOk) return;
    if (S.confirmNeedType) {
      S.confirmOk.disabled = S.confirmInput.trim() !== S.confirm.unit;
    } else {
      S.confirmOk.disabled = false;
    }
  }
  function closeConfirm() {
    S.confirm = null; S.confirmMsg = ''; S.confirmInput = ''; S.confirmNeedType = false;
    if (S.confirmHost) { S.confirmHost.remove(); S.confirmHost = null; }
    if (S.confirmMask) { S.confirmMask.remove(); S.confirmMask = null; }
  }
  function submitConfirm() {
    if (!S.confirm) return;
    var verb = S.confirm.verb, unit = S.confirm.unit;
    S.confirmMsg = '';
    attemptWrite(verb, unit, true);
  }
  /* attemptWrite：真正发请求。失败一律如实展示，绝不把那句「没执行」渲染成成功。 */
  function attemptWrite(verb, unit, fromConfirm) {
    if (writeBlocked()) {
      // 按钮本该是禁用的；若仍被触发（例如详情面板），直接给可读原因，不发请求。
      S.confirmMsg = writeBlockedReason() + ' ' + writeHint();
      if (fromConfirm) renderConfirm();
      return;
    }
    invoke('service.' + verb, { unit: unit }).then(function () {
      closeConfirm();
      loadList(true);
      if (S.detailUnit === unit) loadDetail();
    }).catch(function (err) {
      var detail = err.detail || {};
      S.confirmMsg = (err.code ? err.code + '：' : '') + (err.message || '操作失败') +
        (detail.hint ? ' ' + detail.hint : '');
      if (fromConfirm) renderConfirm();
      else {
        closeDetail();
        S.listError = S.confirmMsg;
        renderList();
      }
    });
  }

  /* ── 开机启动项 / 保护名单 ────────────────────────────────────────── */
  function loadStartup() {
    return invoke('service.startup.list', {}).then(function (data) {
      S.startup = data; S.startupError = ''; renderStartup();
    }).catch(function (err) {
      S.startupError = err.message || '读取开机启动项失败';
      renderStartup();
    });
  }
  function renderStartup() {
    if (!S.startupHost) return;
    S.startupHost.textContent = '';
    if (S.startupError) {
      var errBox = add(S.startupHost, el('div', 'svc-err'));
      add(errBox, el('div', null, S.startupError));
      return;
    }
    if (!S.startup) { add(S.startupHost, el('div', 'svc-empty', '正在读取开机启动项…')); return; }
    var items = S.startup.items || [];
    if (!items.length) {
      add(S.startupHost, el('div', 'svc-empty', '没有设置为开机自启的服务。'));
      return;
    }
    add(S.startupHost, el('div', 'svc-desc',
      '共 ' + S.startup.total + ' 个自启服务' + (S.startup.failed ? '，其中 ' + S.startup.failed + ' 个当前失败' : '') + '。'));
    var table = add(S.startupHost, el('table', 'svc-table'));
    var thead = add(table, el('thead'));
    var hrow = add(thead, el('tr'));
    ['服务', '自启', '当前状态', '说明'].forEach(function (label) { add(hrow, el('th', null, label)); });
    var tbody = add(table, el('tbody'));
    items.forEach(function (entry) {
      var tr = el('tr');
      var tdName = add(tr, el('td'));
      tdName.setAttribute('data-label', '服务');
      add(tdName, el('span', 'svc-name', entry.name));
      var tdEnabled = add(tr, el('td', null, enabledLabel(entry.enabled)));
      tdEnabled.setAttribute('data-label', '自启');
      var tdState = add(tr, el('td'));
      tdState.setAttribute('data-label', '当前状态');
      add(tdState, el('span', 'svc-dot ' + (entry.failed ? 'bad' : stateTone(entry.active_state))));
      add(tdState, el('span', null, entry.failed ? '失败（自启但起不来）' : stateLabel(entry.active_state, '')));
      var tdDesc = add(tr, el('td', 'svc-desc', entry.description || '—'));
      tdDesc.setAttribute('data-label', '说明');
      tbody.appendChild(tr);
    });
  }
  function loadProtected() {
    return invoke('service.protected', {}).then(function (data) {
      S.protectedList = data.units || []; renderProtected();
    }).catch(function () { S.protectedList = null; renderProtected(); });
  }
  function renderProtected() {
    if (!S.protectedHost) return;
    S.protectedHost.textContent = '';
    if (!S.protectedList) { add(S.protectedHost, el('div', 'svc-empty', '正在读取保护名单…')); return; }
    add(S.protectedHost, el('div', 'svc-desc',
      '以下服务被列为关键服务：对它们的停止 / 关闭自启需要额外的二次确认（输入服务名）。清单是产品策略，真正的安全边界是写动作本就不存在。'));
    var list = add(S.protectedHost, el('ul', 'svc-log'));
    S.protectedList.forEach(function (entry) {
      var li = add(list, el('li'));
      add(li, el('span', 'svc-name', entry.unit));
      add(li, el('span', null, '　' + entry.reason));
    });
  }

  /* ── 骨架 ─────────────────────────────────────────────────────────── */
  function build(root) {
    var banner = add(root, el('div'));
    S.bannerHost = banner;
    var toolbar = add(root, el('div', 'svc-toolbar'));
    var filters = add(toolbar, el('div', 'svc-toolbar'));
    filters.style.margin = '0';
    S.filterHost = filters;
    FILTERS.forEach(function (pair) {
      var chip = add(filters, el('button', 'svc-chip'));
      chip.setAttribute('data-filter', pair[0]);
      chip.setAttribute('aria-pressed', pair[0] === S.filter ? 'true' : 'false');
      add(chip, el('span', null, pair[1]));
      on(chip, function () { setFilter(pair[0]); });
    });
    var search = document.createElement('input');
    search.className = 'svc-search';
    search.type = 'search';
    search.placeholder = '搜索服务名或说明…';
    search.setAttribute('aria-label', '搜索服务');
    S.searchInput = search;
    search.addEventListener('input', function () { S.shown = PAGE_SIZE; renderList(); });
    toolbar.appendChild(search);
    var refresh = add(toolbar, el('button', 'svc-btn', '刷新'));
    on(refresh, function () { loadEnv().then(function () { loadList(true); }); });

    S.noteHost = add(root, el('div', 'svc-desc'));
    S.noteHost.style.marginBottom = '8px';
    S.listHost = add(root, el('div'));
    S.moreHost = add(root, el('div'));
    S.countHost = add(root, el('div', 'svc-desc'));
    S.countHost.style.marginTop = '8px';

    // 开机启动项与保护名单：折叠区，按需加载（不拖慢首屏）。
    S.startupHost = add(root, el('details'));
    S.startupHost.style.marginTop = '20px';
    var startupSummary = document.createElement('summary');
    startupSummary.textContent = '开机启动项总览';
    startupSummary.style.cssText = 'cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600';
    S.startupHost.appendChild(startupSummary);
    S.startupHost.addEventListener('toggle', function () {
      if (S.startupHost.open && !S.startup) loadStartup();
    });

    S.protectedHost = add(root, el('details'));
    S.protectedHost.style.marginTop = '8px';
    var protectedSummary = document.createElement('summary');
    protectedSummary.textContent = '关键服务保护名单';
    protectedSummary.style.cssText = 'cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600';
    S.protectedHost.appendChild(protectedSummary);
    S.protectedHost.addEventListener('toggle', function () {
      if (S.protectedHost.open && !S.protectedList) loadProtected();
    });
  }

  function render(container) {
    if (!container) return null;
    S = fresh();
    container.textContent = '';
    injectCSS();
    var root = add(container, el('section', 'svc'));
    build(root);
    loadEnv().then(function (data) {
      if (!data || !data.available) { renderList(); return; }
      return loadList(true);
    });
    return {
      destroy: function () {
        S.destroyed = true;
        closeConfirm();
        closeDetail();
        if (S.drawerEl) { S.drawerEl.remove(); S.drawerEl = null; }
      }
    };
  }
  /* 验收钩子（同 files.js 的 __koreFilesList）：count() = 已渲染行数，total() = 后端返回总数。 */
  window.__koreServiceList = {
    count: function () {
      return S.listHost ? S.listHost.querySelectorAll('.svc-table tbody tr').length : 0;
    },
    total: function () { return S.items.length; },
    page: PAGE_SIZE,
    filter: function () { return S.filter; }
  };
  window.KoreService = { render: render };
})();
