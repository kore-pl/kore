/* kore 主壳 · Web 应用防火墙（web/waf.js）——零框架 / 零 CDN / 无外链。
   调用形态（硬约束，docs/FRONTEND.md §业务方法调用形态）：POST /api/v1/invoke/waf/waf.<action>，
   方法名必须带域前缀，裸动词只有插件兼容层才认。
   读：waf.status / waf.rules / waf.bans / waf.logs；写：waf.toggle（模式 + 防护等级）/ waf.ban / waf.unban；
   HTTP 层（nginx）：waf.l7.status / enable / disable（CC 限流，单文件）与
   waf.l7.p1Status / p1Enable / p1Disable（流量规则 P1：UA / 目录扫描 / 防盗链，两文件事务）。
   配置：waf.config.get/set 经内核通用配置面板（KoreShell.openConfig）打开。
   两个平面分开呈现：引擎平面（宿主已装的 modsecurity/naxsi/coraza/crowdsec，只读探测）与
   kore 自有的 nft 数据面（封禁集合 + 基础防护规则，可写、经 root-action 通道）。
   降级原则（USABILITY ④ + ADR-0018）：引擎没装只影响 HTTP 层规则，IP 封禁照常可用；
   没装 nftables / kored 非 root / 无提权通道时一律给出「怎么办」并把写操作整体禁用，
   不允许"能填、点提交才报错"。本页不轮询（无 timer），刷新由用户点击触发。 */
(function () {
  'use strict';
  var API = '/api/v1/invoke/waf/', TIMEOUT_MS = 15000;
  // 提权说明锚点：docs/RUNBOOK.md §5「以 root 启动 kored 与提权通道（ADR-0018）」。
  var RUNBOOK_PRIV = 'docs/RUNBOOK.md#5-以-root-启动-kored-与提权通道adr-0018';

  // 三档模式的用户语言（不出现 observe/enforce/off 这类内部术语）。
  var MODES = [
    { id: 'observe', title: '只记录不拦截', desc: '命中规则只计数和记日志，请求照常放行。用来先观察规则有没有误伤。' },
    { id: 'enforce', title: '直接拦截', desc: '命中规则直接丢包：封禁名单、扫描限速、并发上限全部生效。' },
    { id: 'off', title: '关闭防护', desc: '清空规则，封禁名单保留但不再生效。' }
  ];
  // 封禁时长预设（秒）：预设优先，不让人填秒数。
  var TTL_PRESETS = [
    { value: 3600, label: '1 小时' }, { value: 86400, label: '1 天' },
    { value: 604800, label: '7 天' }, { value: 0, label: '永久（手动解封）' }
  ];

  function fresh() {
    return { root: null, status: null, statusError: '', statusCode: '', statusHint: '',
      count: 0, rules: [], rulesLoaded: false, rulesError: '', rulesCount: 0,
      bans: [], bansLoaded: false, bansError: '', bansCode: '', bansHint: '',
      logs: [], logSources: [], logsLoaded: false, logsError: '',
      canWrite: false, locked: true, rootMissing: false, busy: false, notice: '', noticeTone: '',
      confirmOff: false, confirmMode: '', modeMsg: '', modeTone: '', banMsg: '', banTone: '',
      // 防护等级（0.5.0+）：值从 status.backend.level 或链上内置规则推断。
      level: '', levelBusy: false, levelMsg: '', levelTone: '',
      // 命中分析：独立于「最近记录」列表，按时间范围拉更多记录后在前端聚合。
      hitSince: '24h', hitLogs: [], hitLoaded: false, hitError: '', hitMsg: '', hitTone: '',
      // CC 限流（nginx HTTP 层，waf.l7.*）：与 nft 数据面独立，状态 / 表单 / 确认 / 结果各自一套。
      // l7Step 是待确认的动作（'' | 'enable' | 'disable'）；l7Touched 防止状态刷新覆盖用户输入。
      l7: null, l7Loaded: false, l7Error: '', l7ErrCode: '', l7ErrHint: '',
      l7Busy: false, l7Step: '', l7Touched: false,
      // l7Pending 是确认条打开时冻结的动作与参数：确认文案与提交请求体共用同一份快照，
      // 避免确认期间改表单造成「文案写 503、实际提交 429」。
      l7Pending: null,
      // 流量规则 P1（nginx HTTP 层，waf.l7.p1*）：两文件事务（声明面 + 执行面），
      // 状态 / 表单 / 二次确认 / 三字段结果各自一套。p1Pending 与 l7Pending 同口径：
      // 确认文案与提交请求体共用打开时的参数快照。p1Touched 与 l7Touched 同口径：
      // 用户改过表单后，状态刷新带回的 rules 不再覆盖输入；p1Backfilled 只用于提示。
      p1: null, p1Loaded: false, p1Error: '', p1ErrCode: '', p1ErrHint: '',
      p1Busy: false, p1Step: '', p1Pending: null, p1Touched: false, p1Backfilled: false,
      notInstalled: false, destroyed: false };
  }
  var S = fresh();

  function el(tag, cls, text) {
    var n = document.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text); return n;
  }
  function add(p, c) { p.appendChild(c); return c; }
  function on(n, fn) { n.addEventListener('click', fn); return n; }
  function cookie(name) {
    var parts = document.cookie ? document.cookie.split(';') : [];
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].trim(); if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    } return '';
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
        var data = {}; if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (res.ok) return data;
        var err = new Error((data.code ? data.code + '：' : '') + (data.message || ('请求失败（HTTP ' + res.status + '）')));
        err.code = data.code || ''; err.detail = data.detail || ''; err.hint = data.hint || ''; err.status = res.status; throw err;
      });
    }, function (err) {
      if (timer !== null) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('请求超时（' + (TIMEOUT_MS / 1000) + ' 秒）');
      throw err;
    });
  }

  // ---- 文案与格式化 ----
  function modeText(mode) {
    if (mode === 'observe') return '只记录不拦截';
    if (mode === 'enforce') return '直接拦截';
    if (mode === 'off') return '已关闭';
    return '未知';
  }
  function setText(set) {
    if (set === 'banned4') return 'IPv4 封禁';
    if (set === 'banned6') return 'IPv6 封禁';
    return set || '—';
  }
  function fmtRemain(item) {
    if (!item || !item.expires_s) return (item && item.timeout_s ? '即将到期' : '永久');
    var left = item.expires_s, out = [];
    if (left >= 86400) { out.push(Math.floor(left / 86400) + ' 天'); left = left % 86400; }
    if (left >= 3600) { out.push(Math.floor(left / 3600) + ' 小时'); left = left % 3600; }
    if (left >= 60 && out.length < 2) { out.push(Math.floor(left / 60) + ' 分钟'); }
    return out.length ? out.join(' ') + '后到期' : '不到 1 分钟后到期';
  }
  // rulePurpose：把 nft 表达式翻译成一句人能懂的话（原表达式仍保留在第二行，便于核对）。
  function rulePurpose(summary) {
    var text = String(summary || '');
    if (text.indexOf('@banned4') >= 0) return '封禁名单（IPv4）命中即丢包';
    if (text.indexOf('@banned6') >= 0) return '封禁名单（IPv6）命中即丢包';
    if (text.indexOf('meter') >= 0 || text.indexOf('limit rate') >= 0) return '单 IP 扫描限速：SYN 过多即丢包';
    if (text.indexOf('ct count') >= 0) return '单 IP 并发连接上限：超过即丢包';
    return text || '—';
  }
  function fmtBytes(v) {
    var n = Number(v) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KiB';
    return (n / 1048576).toFixed(1) + ' MiB';
  }
  function chip(tone, text) {
    var c = el('span', 'chip chip-' + tone), dot = el('span', 'dot');
    dot.classList.add(tone); c.appendChild(dot); c.appendChild(el('span', null, text)); return c;
  }
  function notice(text, tone) {
    var cls = 'notice' + (tone === 'ok' ? ' redis-notice-ok' : '');
    var n = el('div', cls, text); n.setAttribute('role', 'alert'); return n;
  }
  function panel(title, metaText) {
    var p = el('section', 'panel'), h = add(p, el('div', 'panel-head'));
    add(h, el('span', 'panel-title', title));
    return { panel: p, head: h, meta: add(h, el('span', 'panel-meta', metaText || '')) };
  }
  // 错误文案唯一来源是主壳 KoreUI.failureOf（web/app.js 的 ERROR_VIEW 映射表）。
  // 未收录的 code 原样回退本视图既有通用文案，保证映射表没跟上时不会空白 / undefined。
  function errorView(err) {
    var f = window.KoreUI && window.KoreUI.failureOf ? window.KoreUI.failureOf(err) : null;
    if (!f || !f.mapped) {
      return { mapped: false, title: '', action: '', detail: String((err && err.message) || err || '') };
    }
    return f;
  }
  function failureText(err, verb) {
    if (!err) return verb + '失败';
    var f = errorView(err);
    if (f.mapped) return f.title; // 同一 code 在任何页面都是这一句
    return verb + '失败：' + (err.message || '原因未知') + (err.hint ? '（' + err.hint + '）' : '');
  }
  // failureBlock：状态 / 列表级错误卡片（统一标题 + 可执行下一步 + 原始错误折叠）。
  function failureBlock(err, cmd) {
    var f = errorView(err), box = el('div', 'waf-callout waf-callout-warn');
    box.setAttribute('role', 'status');
    add(box, el('div', 'waf-callout-title', f.mapped ? f.title : '操作失败'));
    add(box, el('p', 'waf-callout-text', f.mapped
      ? f.action
      : '原因：' + ((err && err.message) || '原因未知') + (err && err.hint ? '（' + err.hint + '）' : '')));
    if (cmd) add(box, el('pre', 'waf-cmd', cmd));
    var raw = (err && err.message) ? String(err.message) : '';
    if (raw) {
      var details = add(box, el('details', 'waf-details'));
      add(details, el('summary', null, '查看原始错误'));
      add(details, el('pre', null, raw));
    }
    var link = add(box, el('p', 'waf-callout-text'));
    var a = add(link, el('a', 'waf-link', '查看运行手册'));
    a.href = RUNBOOK_PRIV; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return box;
  }
  // guideFor：把后端原因翻译成「怎么办」的黄底块（引擎 / nftables / 通道 / 表未初始化）。
  function guideFor(title, lines, commands, hint) {
    var box = el('div', 'waf-callout waf-callout-warn');
    box.setAttribute('role', 'status');
    add(box, el('div', 'waf-callout-title', title));
    lines.forEach(function (line) { add(box, el('p', 'waf-callout-text', line)); });
    (commands || []).forEach(function (cmd) { add(box, el('pre', 'waf-cmd', cmd)); });
    if (hint) {
      // 后端 hint 往往是一长串安装建议：默认收起，避免把状态卡撑成说明书。
      var details = add(box, el('details', 'waf-details'));
      add(details, el('summary', null, '查看后端原始提示'));
      add(details, el('p', 'waf-callout-text', hint));
    }
    return box;
  }
  function emptyBlock(text, actionLabel, action) {
    // 注意 add() 返回的是**子节点**：容器要先 createElement 再 append，否则样式类丢在游离节点上。
    var box = el('div', 'waf-empty');
    add(box, el('span', null, text));
    if (actionLabel) {
      var btn = add(box, el('button', 'btn btn-ghost', actionLabel));
      btn.type = 'button'; if (action) on(btn, action);
    }
    return box;
  }
  function goStore() {
    if (window.KoreShell && typeof window.KoreShell.navigate === 'function') window.KoreShell.navigate('store');
    else window.location.hash = '#/store';
  }

  // ---- 状态卡片 ----
  function paintStatus() {
    if (!S.statusHost) return;
    S.statusHost.textContent = '';
    if (S.statusError) {
      if (S.statusCode === 'E_NOTFOUND') {
        // 插件未安装：只留一张「怎么装」的空态卡，隐藏其余面板——
        // 四个相同的 404 红条不是信息，是噪音。标题与下一步同样取自映射表。
        S.notInstalled = true;
        hidePanels();
        var missing = errorView({ code: S.statusCode, message: S.statusError, hint: S.statusHint });
        S.statusHost.appendChild(emptyBlock(missing.mapped ? missing.title + '：' + missing.action
          : '还没有安装 WAF 插件（页面先把「怎么装」给你，不留空白）。',
          '去软件商店安装', goStore));
      } else {
        S.statusHost.appendChild(failureBlock({ code: S.statusCode, message: S.statusError, hint: S.statusHint },
          S.statusCode === 'E_NEED_ROOT' ? 'sudo systemctl restart kore' : ''));
      }
      setLocked(true); return;
    }
    if (S.notInstalled) {
      S.notInstalled = false;
      hidePanels(false);
    }
    if (!S.status) { add(S.statusHost, el('div', 'waf-loading', '正在读取防护状态…')); return; }
    var st = S.status, be = st.backend || {};
    var engineReady = !!st.available;
    // 通道存在 ≠ 有 root：kored 非 root 启动时通道会把动作拒成 E_NEED_ROOT，
    // 插件把原因写在 backend.reason 里。先按它判定，避免"能填、提交才报错"。
    var rootMissing = /E_NEED_ROOT/.test(String(be.reason || '')) || /E_NEED_ROOT/.test(String(st.hint || ''));
    S.rootMissing = rootMissing;
    var backendReady = !!(be.available && be.channel) && !rootMissing;
    S.canWrite = backendReady;
    var top = add(S.statusHost, el('div', 'waf-status-top'));
    top.appendChild(chip(engineReady ? 'ok' : 'na', engineReady ? '引擎已就绪' : '未装 WAF 引擎'));
    top.appendChild(chip(be.present && be.mode !== 'off' ? 'ok' : 'warn',
      be.present ? '数据面：' + modeText(be.mode) : '数据面未初始化'));
    var grid = add(S.statusHost, el('div', 'waf-grid'));
    [
      ['防护引擎', engineReady ? ((st.engine || '—') + (st.version ? ' · ' + st.version : '')) : '未检测到'],
      ['引擎规则', engineReady ? (Number(st.rules_count) || 0) + ' 条' : '—'],
      ['IP 封禁数', be.present ? String(Number(be.banned_count) || 0) : '—'],
      ['已装防护规则', be.present ? String(Number(be.rules_count) || 0) : '—'],
      ['防护模式', modeText(be.mode)],
      ['防护等级', be.present ? levelText(be.level || levelFromChain()) : '—'],
      ['数据面后端', (be.tool || 'nft') + (be.table ? ' · ' + be.table + '/' + (be.chain || 'input') : '')]
    ].forEach(function (item) {
      var cell = add(grid, el('div', 'waf-cell'));
      add(cell, el('span', 'waf-cell-label', item[0]));
      add(cell, el('span', 'waf-cell-value', item[1]));
    });
    // 降级指引：按「引擎 → nftables → 提权通道 → 表状态」顺序只给最该看的那一条。
    if (!engineReady) {
      var engineBox = guideFor('HTTP 层规则没有引擎在管（不影响 IP 封禁）',
        ['kore 不内置 WAF 引擎：装了本插件也只做「IP 封禁 + SYN 扫描限速 + 并发上限」这类网络层防护。' +
        '需要按 URL/参数拦截 SQL 注入、XSS 之类，请另装 ModSecurity 或 Naxsi 并启用对应 nginx 模块。'],
        ['sudo apt install libmodsecurity3', 'apt install nginx-module-modsecurity   # 以发行版包名为准'],
        st.hint || '');
      S.statusHost.appendChild(engineBox);
    }
    if (!be.available) {
      S.statusHost.appendChild(guideFor('本机没有 nftables，IP 封禁与基础防护用不了',
        ['封禁与防护规则落在 kore 自有的 nft 表里（不改宿主既有规则）。装上 nftables 后刷新本页即可。'],
        ['sudo apt install nftables      # Debian / Ubuntu', 'sudo dnf install nftables      # RHEL / Fedora'],
        be.hint || be.reason || ''));
    } else if (rootMissing || !be.channel) {
      S.statusHost.appendChild(failureBlock({ code: 'E_NEED_ROOT', message: be.hint || be.reason || '', hint: be.hint || '' },
        'sudo systemctl restart kore'));
    } else if (!be.present) {
      S.statusHost.appendChild(guideFor('数据面还没初始化（正常，第一次启用时自动建表）',
        ['点下面「只记录不拦截」或「直接拦截」会自动建 kore 自有 nft 表与封禁集合；也可以先加一个封禁 IP。'], [], ''));
    }
    if (S.notice) S.statusHost.parentNode.insertBefore(notice(S.notice, S.noticeTone === 'ok' ? 'ok' : 'fail'),
      S.statusHost.parentNode.firstChild);
    S.level = be.level || S.level;
    paintLevel(); paintModes(); setLocked(!S.canWrite);
  }

  // hidePanels：插件未安装时把「模式/名单/添加/规则/日志」面板整体收起。
  function hidePanels(hidden) {
    var flag = hidden === undefined ? true : !!hidden;
    [S.modePanel, S.levelPanel, S.l7Panel, S.p1Panel, S.hitPanel, S.bansPanel, S.formPanel, S.rulesPanel, S.addRulePanel, S.logsPanel].forEach(function (p) {
      if (p) p.hidden = flag;
    });
  }

  // ---- 模式切换 ----
  function paintModes() {
    if (!S.modeHost) return;
    var current = S.status && S.status.backend ? S.status.backend.mode : 'off';
    S.modeHost.textContent = '';
    var wrap = add(S.modeHost, el('div', 'waf-modes'));
    MODES.forEach(function (m) {
      var b = add(wrap, el('button', 'waf-mode'));
      b.type = 'button';
      b.setAttribute('aria-pressed', current === m.id ? 'true' : 'false');
      b.disabled = S.locked || S.busy;
      if (S.locked) b.title = '当前没有可用的提权通道：按状态卡片里的说明重启 kored 后即可切换';
      add(b, el('span', 'waf-mode-title', m.title));
      add(b, el('span', 'waf-mode-desc', m.desc));
      on(b, function () { chooseMode(m.id); });
    });
    if (S.modeMsg) add(S.modeHost, el('div', 'waf-mode-tip waf-msg' + (S.modeTone === 'fail' ? ' is-fail' : (S.modeTone === 'ok' ? ' is-ok' : '')), S.modeMsg));
    if (S.confirmOff) {
      var box = add(S.modeHost, el('div', 'waf-confirm'));
      box.setAttribute('role', 'alertdialog');
      add(box, el('span', null,
        '关闭后封禁名单仍在但不生效，服务器会重新暴露在扫描与暴力破解下。确定关闭防护？'));
      var yes = add(box, el('button', 'btn waf-danger', '确认关闭防护')); yes.type = 'button';
      var no = add(box, el('button', 'btn btn-ghost', '取消')); no.type = 'button';
      on(no, function () { S.confirmOff = false; paintModes(); });
      on(yes, function () { S.confirmOff = false; applyMode('off', true, yes); });
    }
    // 模式切换也要确认：observe → enforce 会立刻开始丢包，enforce → observe 会停止拦截，
    // 两种都会改变线上行为，不允许「点一下就直接生效」。
    if (S.confirmMode) {
      var mbox = add(S.modeHost, el('div', 'waf-confirm'));
      mbox.setAttribute('role', 'alertdialog');
      var mtext = S.confirmMode === 'enforce'
        ? '切换到「直接拦截」后，命中封禁名单 / 扫描限速 / 并发上限的请求会被直接丢弃（客户端看到连接中断）。'
        : '切换到「只记录不拦截」后，命中规则的请求不再被丢弃，服务器会重新暴露在扫描与暴力破解下（只留日志）。';
      add(mbox, el('span', null, mtext + '确定切换？'));
      var myes = add(mbox, el('button', 'btn btn-primary', '确认切换到「' + modeText(S.confirmMode) + '」'));
      myes.type = 'button';
      var mno = add(mbox, el('button', 'btn btn-ghost', '取消')); mno.type = 'button';
      on(mno, function () { S.confirmMode = ''; paintModes(); });
      on(myes, function () {
        var target = S.confirmMode; S.confirmMode = ''; applyMode(target, false, myes);
      });
    }
  }
  function chooseMode(mode) {
    if (S.busy || S.locked) return;
    if (mode === currentMode()) { S.modeMsg = '当前已是「' + modeText(mode) + '」，无需切换。'; S.modeTone = ''; paintModes(); return; }
    S.modeMsg = ''; S.confirmOff = false; S.confirmMode = '';
    if (mode === 'off') { S.confirmOff = true; paintModes(); return; }
    // 观察 ↔ 拦截都是线上行为变化：先给明确提示与确认按钮，再下发。
    S.confirmMode = mode; paintModes();
  }
  function applyMode(mode, confirmOff, btn) {
    if (S.busy) return;
    S.busy = true; S.modeMsg = '正在下发规则并回读校验…'; S.modeTone = ''; paintModes();
    if (btn) btn.disabled = true;
    var params = { mode: mode };
    if (confirmOff) params.confirm = true;
    invoke('waf.toggle', params).then(function (data) {
      if (S.destroyed) return;
      S.busy = false;
      var verified = !!(data && data.applied && data.verified);
      if (verified) {
        S.modeMsg = '已切换为「' + modeText(mode) + '」：规则已下发并回读确认（' +
          ((data.rules || []).length) + ' 条）。';
        S.modeTone = 'ok';
      } else if (data && data.applied) {
        S.modeMsg = '规则已下发，但没有通过回读校验' + (data.hint ? '：' + data.hint : '（建议再点一次或检查 nft 版本）');
        S.modeTone = 'fail';
      } else {
        S.modeMsg = '没有生效' + (data && data.hint ? '：' + data.hint : '（请查看状态卡的提示）');
        S.modeTone = 'fail';
      }
      paintModes(); refreshAll();
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false;
      S.modeMsg = failureText(err, '切换防护模式');
      S.modeTone = 'fail';
      if (err && err.code === 'E_NEED_ROOT') { S.locked = true; }
      paintModes(); setLocked(S.locked);
      if (err && err.code === 'E_NEED_ROOT') paintStatus();
    });
  }

  // ---- 封禁名单 ----
  function paintBans() {
    if (S.notInstalled) { if (S.bansHost) S.bansHost.textContent = ''; return; }
    if (!S.bansHost) return;
    S.bansHost.textContent = '';
    S.banCount.textContent = S.bansLoaded ? S.bans.length + ' 个' : '';
    if (S.bansError) {
      if (S.bansCode === 'E_NEED_ROOT') {
        S.rootMissing = true; S.canWrite = false; S.locked = true;
      }
      S.bansHost.appendChild(failureBlock({ code: S.bansCode, message: S.bansError, hint: S.bansHint },
        S.bansCode === 'E_NEED_ROOT' ? 'sudo systemctl restart kore' : ''));
      if (S.bansCode === 'E_NEED_ROOT' && S.statusHost) paintStatus();
      return;
    }
    if (!S.bansLoaded) { add(S.bansHost, el('div', 'waf-loading', '正在读取封禁名单…')); return; }
    if (!S.bans.length) {
      S.bansHost.appendChild(emptyBlock('还没有封禁任何 IP。下面「添加封禁」填一个地址即可，封禁会写进 kore 自有的 nft 集合。'));
      return;
    }
    var scroll = add(S.bansHost, el('div', 'waf-table-wrap'));
    var table = add(scroll, el('table', 'waf-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    ['IP 地址', '所属集合', '剩余时间', '操作'].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    S.bans.forEach(function (item) {
      var tr = add(tbody, el('tr'));
      add(tr, el('td', 'waf-num', item.ip)).setAttribute('data-label', 'IP 地址');
      add(tr, el('td', null, setText(item.set))).setAttribute('data-label', '所属集合');
      add(tr, el('td', null, fmtRemain(item))).setAttribute('data-label', '剩余时间');
      var ops = add(tr, el('td', 'waf-ops')); ops.setAttribute('data-label', '操作');
      var btn = add(ops, el('button', 'btn waf-unban', '解封')); btn.type = 'button';
      btn.disabled = !S.canWrite || S.busy;
      btn.title = S.canWrite ? '把这个地址从封禁集合移除' : '需要 root 权限（当前没有提权通道）';
      on(btn, function () { unban(item.ip, btn); });
    });
  }
  function unban(ip, btn) {
    if (!S.canWrite || S.busy) return;
    S.busy = true; btn.disabled = true; S.banMsg = '正在解封 ' + ip + '…'; S.banTone = ''; paintBanMsg();
    invoke('waf.unban', { ip: ip }).then(function (data) {
      if (S.destroyed) return;
      S.busy = false;
      S.banMsg = data && data.removed ? '已解封 ' + ip + '。' : (ip + ' 本来就不在封禁名单里。');
      S.banTone = 'ok';
      paintBanMsg(); loadBans(); loadStatus(); loadRules();
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false; S.banMsg = failureText(err, '解封'); S.banTone = 'fail';
      if (err && err.code === 'E_NEED_ROOT') setLocked(true);
      paintBanMsg(); paintBans();
    });
  }
  function paintBanMsg() {
    if (!S.banMsgHost) return;
    S.banMsgHost.textContent = S.banMsg || '';
    S.banMsgHost.className = 'waf-msg' + (S.banTone === 'fail' ? ' is-fail' : (S.banTone === 'ok' ? ' is-ok' : ''));
  }
  function checkIP(raw) {
    var value = String(raw || '').trim();
    if (!value) return '请填一个 IP 地址（例如 203.0.113.7）';
    if (!/^[0-9A-Fa-f:.]{2,45}(\/(\d{1,3}))?$/.test(value)) return '格式看起来不对：只接受 IPv4/IPv6 地址或网段（如 203.0.113.0/24）';
    var parts = value.split('/');
    if (parts.length === 2 && (Number(parts[1]) < 0 || Number(parts[1]) > 128)) return '网段前缀必须在 0–128 之间';
    return '';
  }
  function submitBan() {
    if (!S.canWrite || S.busy) return;
    var ip = S.ipInput.value.trim(), ttl = Number(S.ttlSel.value), reason = S.reasonInput.value.trim();
    var bad = checkIP(ip);
    if (bad) { S.banMsg = bad; S.banTone = 'fail'; paintBanMsg(); S.ipInput.focus(); return; }
    S.busy = true; S.banBtn.disabled = true;
    S.banMsg = '正在封禁 ' + ip + '…'; S.banTone = ''; paintBanMsg();
    var params = { ip: ip, ttl_s: ttl };
    if (reason) params.reason = reason;
    invoke('waf.ban', params).then(function (data) {
      if (S.destroyed) return;
      S.busy = false; S.banBtn.disabled = !S.canWrite;
      if (data && data.banned) {
        S.banMsg = '已封禁 ' + (data.ip || ip) + '（' + setText(data.set) + '，' +
          (data.ttl_s ? fmtRemain({ expires_s: data.ttl_s }) : '永久') + '）。';
        S.banTone = 'ok';
        S.ipInput.value = ''; S.reasonInput.value = '';
      } else {
        S.banMsg = '没有确认到封禁结果' + (data && data.hint ? '：' + data.hint : '（请刷新名单核对）');
        S.banTone = 'fail';
      }
      paintBanMsg(); loadBans(); loadStatus(); loadRules();
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false; S.banBtn.disabled = !S.canWrite;
      S.banMsg = failureText(err, '封禁'); S.banTone = 'fail';
      if (err && err.code === 'E_NEED_ROOT') { setLocked(true); paintStatus(); }
      paintBanMsg();
    });
  }

  // ---- 防护等级（宽松 / 标准 / 严格）----
  // 等级是数据面事实：从后端 level 字段读，老版本插件没有该字段时按链上内置规则推断。
  var LEVELS = [
    { id: 'loose', title: '宽松', desc: '只保留 IP 封禁名单，不做扫描限速与并发限制。排障或活动期间临时放宽时用。' },
    { id: 'standard', title: '标准', desc: '封禁名单 + SYN 扫描限速（每源 60 次/秒）+ 单 IP 并发上限 200。日常推荐。' },
    { id: 'strict', title: '严格', desc: '在标准之上再加：丢弃畸形连接、限制 SSH 暴力破解（每源 10 次/分钟）。对外服务推荐。' }
  ];
  function levelText(id) {
    if (id === 'loose') return '宽松';
    if (id === 'standard') return '标准';
    if (id === 'strict') return '严格';
    return '未启用';
  }
  // levelFromChain：老版本插件不给 level 字段时的前端兜底推断（内置规则名判定）。
  function levelFromChain() {
    var has = {}, any = false;
    (S.chain || []).forEach(function (r) {
      if (!r || !r.builtin || !r.name) return;
      any = true; has[r.name] = true;
    });
    if (!any) return '';
    if (has['invalid-state'] || has['ssh-rate']) return 'strict';
    if (has['syn-rate'] || has['conn-rate']) return 'standard';
    return 'loose';
  }
  function currentMode() { return (S.status && S.status.backend && S.status.backend.mode) || 'off'; }
  function currentLevel() {
    var be = (S.status && S.status.backend) || {};
    return be.level || levelFromChain() || S.level || '';
  }
  function applyLevel(level) {
    if (S.levelBusy || S.busy) return;
    var mode = currentMode();
    if (mode === 'off') { return; }
    if (level === currentLevel()) { return; }
    S.levelBusy = true; S.levelMsg = '正在把防护等级切到「' + levelText(level) + '」并回读校验…'; S.levelTone = '';
    paintLevel();
    invoke('waf.toggle', { mode: mode, level: level }).then(function (data) {
      if (S.destroyed) return;
      S.levelBusy = false;
      var applied = !!(data && data.applied && data.verified);
      S.level = (data && data.level) || level;
      S.levelMsg = applied
        ? '已切换为「' + levelText(level) + '」：' + levelText(level) + '等级已生效（' +
          ((data.rules || []).length) + ' 条内置规则，已回读确认）。'
        : '等级没有确认生效' + (data && data.hint ? '：' + data.hint : '（请刷新后再看当前等级）');
      S.levelTone = applied ? 'ok' : 'fail';
      paintLevel(); refreshAll();
    }, function (err) {
      if (S.destroyed) return;
      S.levelBusy = false;
      S.levelMsg = failureText(err, '切换防护等级'); S.levelTone = 'fail';
      if (err && err.code === 'E_NEED_ROOT') setLocked(true);
      paintLevel();
    });
  }
  function paintLevel() {
    if (!S.levelHost) return;
    S.levelHost.textContent = '';
    var level = currentLevel(), mode = currentMode();
    var wrap = add(S.levelHost, el('div', 'waf-levels'));
    LEVELS.forEach(function (item) {
      var b = add(wrap, el('button', 'waf-level'));
      b.type = 'button';
      b.setAttribute('aria-pressed', level === item.id ? 'true' : 'false');
      b.disabled = S.locked || S.busy || S.levelBusy || mode === 'off';
      if (mode === 'off') b.title = '先选择一种防护模式（只记录或直接拦截），等级才会生效';
      else if (S.locked) b.title = '需要 root 提权通道（见状态卡）';
      add(b, el('span', 'waf-level-title', item.title));
      add(b, el('span', 'waf-level-desc', item.desc));
      on(b, function () { applyLevel(item.id); });
    });
    if (mode === 'off') {
      add(S.levelHost, el('p', 'field-hint', '当前防护已关闭：开启「只记录不拦截」或「直接拦截」后再选等级。'));
    }
    if (S.levelMsg) {
      add(S.levelHost, el('div', 'waf-msg' + (S.levelTone === 'fail' ? ' is-fail' : (S.levelTone === 'ok' ? ' is-ok' : '')), S.levelMsg));
    }
  }

  // ---- CC 限流（nginx HTTP 层，waf.l7.*）----
  // 与上面的 nft 数据面完全独立：只写 /etc/nginx/conf.d/kore-waf-cc.conf 一个片段，
  // 经内核受控写 + nginx -t / -T（确认 include 生效）+ reload 四道门；任一步失败按操作前内容回滚。
  // 状态是「片段存在 + nginx -T 含 marker」同时成立才算生效，不把「文件写了」当「已生效」。
  // 状态、表单、确认、错误映射各自一套：错误必须带下一步，不允许"能填、点提交才报错"。
  var L7_STATUS_OPTIONS = [
    { v: '429', label: '429 请求过多（Too Many Requests）' },
    { v: '503', label: '503 服务不可用（默认）' }
  ];
  function l7Fragment() { return (S.l7 && S.l7.fragment) || {}; }
  function l7Dump() { return (S.l7 && S.l7.dump) || {}; }
  function l7ErrorCode() { return (S.l7 && S.l7.error_code) || ''; }
  function l7Enabled() { return !!(S.l7 && S.l7.enabled); }
  // 只有 root-action 通道 + nginx 可执行文件都就绪（available=true）且没有降级 code 时才允许写。
  function l7Writable() {
    return !!(S.l7Loaded && S.l7 && S.l7.available && !l7ErrorCode() && !S.l7Busy && !S.destroyed);
  }
  function l7StatusText(code) {
    var n = Number(code);
    if (n === 429) return '429 请求过多';
    if (n === 503) return '503 服务不可用';
    return '—';
  }
  // l7Detail 解析协议错误 detail（HTTP 层是 JSON 字符串）：hint / rolled_back / steps。
  function l7Detail(err) {
    var detail = err && err.detail;
    if (detail && typeof detail === 'object') return detail;
    if (typeof detail === 'string' && detail) {
      try { return JSON.parse(detail) || {}; } catch (e) { return {}; }
    }
    return {};
  }
  // l7StepsBlock：把后端 steps 渲染成可展开的回滚步骤（enable / disable 失败共用）。
  function l7StepsBlock(steps) {
    if (!steps.length) return null;
    var det = el('details', 'waf-details');
    add(det, el('summary', null, '查看回滚步骤'));
    steps.forEach(function (step) {
      add(det, el('p', 'waf-callout-text',
        (step && step.ok ? '✓ ' : '✗ ') + String((step && step.action) || '') +
        (step && step.detail ? '：' + step.detail : '')));
    });
    return det;
  }
  // l7FailureBlock：把 l7.* 的错误码翻成「原因 + 怎么办」，E_UPSTREAM / E_UNSUPPORTED 额外给 nginx 首行、回滚状态与步骤。
  function l7FailureBlock(err) {
    var code = (err && err.code) || '';
    var detail = l7Detail(err);
    var first = String((err && err.message) || '');
    var hint = detail.hint || (err && err.hint) || '';
    // 状态侧会把同一个 st.hint 同时当 message 与 hint 传进来；同源文案只渲染一次。
    if (first && hint === first) hint = '';
    var steps = Array.isArray(detail.steps) ? detail.steps : [];
    if (code === 'E_NEED_ROOT') {
      return guideFor('需要以 root 运行的 kore 服务（提权通道不可用）', [
        first ? '后端返回：' + first : '',
        'CC 限流要写 /etc/nginx/conf.d/kore-waf-cc.conf，并执行 nginx -t / -T / -s reload；这些动作只能由以 root 运行的 kore 内核经 root-action 通道执行，插件进程自身不提权。',
        '若宿主机还没装 nginx，先安装；然后把 kore 配置成 systemd 服务（unit 内 User=root）并重启，刷新本页后重试。'
      ].filter(Boolean), [
        'sudo apt install nginx   # Debian/Ubuntu；RHEL 用 sudo dnf install nginx',
        'sudo systemctl restart kore   # kore.service 以 root 运行'
      ], hint);
    }
    if (code === 'E_UNSUPPORTED') {
      var unsup = guideFor('宿主机 nginx 不满足 CC 限流的写入 / 生效条件', [
        first ? '后端返回：' + first : '',
        detail.rolled_back === true
          ? '已按操作前的片段内容回滚（原来没有片段则删除新写入的），运行中的 nginx 仍是旧配置——没有把「命令执行过」当成「防护已生效」。'
          : (detail.rolled_back === false
            ? '回滚后 nginx -t 仍未通过（回滚未完成）：请按后端提示，用内核 changes.jsonl 里本次动作的备份恢复 /etc/nginx/conf.d/kore-waf-cc.conf，再执行 nginx -t。'
            : ''),
        '常见原因：nginx 未安装；或 /etc/nginx/conf.d 没有被 include 在 http 上下文——片段写进去了也不会生效。',
        '先安装或修好 nginx 配置：确认 nginx.conf 的 http {} 里有 include /etc/nginx/conf.d/*.conf; 且 nginx -t 通过，再重试。'
      ].filter(Boolean), [
        'nginx -v',
        "grep -n 'conf.d/\\*.conf' /etc/nginx/nginx.conf",
        'sudo nginx -t'
      ], hint);
      var unsupSteps = l7StepsBlock(steps);
      if (unsupSteps) add(unsup, unsupSteps);
      return unsup;
    }
    if (code === 'E_UPSTREAM') {
      var box = guideFor('nginx 执行失败，本次变更已回滚', [
        'nginx 首行错误：' + (first || '无输出'),
        detail.rolled_back === true
          ? '已按操作前的片段内容回滚（原来没有片段则删除新写入的），运行中的 nginx 仍是旧配置——没有把「命令执行过」当成「防护已生效」。'
          : '回滚未完成：请按后端提示，用内核 changes.jsonl 里本次动作的备份恢复 /etc/nginx/conf.d/kore-waf-cc.conf，再执行 nginx -t。',
        '修复 nginx 配置后重试；不要手工编辑 kore-waf-cc.conf，下次启停会被覆盖。'
      ], ['sudo nginx -t', 'sudo systemctl status nginx'], hint);
      var det = l7StepsBlock(steps);
      if (det) add(box, det);
      return box;
    }
    if (code === 'E_NOTFOUND') {
      return guideFor('当前安装的 WAF 插件还没有 CC 限流（waf.l7.*）', [
        'CC 限流从 WAF 插件 0.7.0 起提供；当前版本没有这个方法，页面上其它 nft 防护不受影响。',
        '到「软件商店 → 插件管理」把 WAF 升级到 0.7.x（或更高），刷新本页后即可配置。'
      ], [], hint);
    }
    return failureBlock(err, '');
  }
  function showL7Result(text, tone) {
    if (!S.l7ResultHost) return;
    S.l7ResultHost.textContent = '';
    S.l7ResultHost.appendChild(notice(text, tone === 'ok' ? 'ok' : 'fail'));
  }
  function showL7Error(err) {
    if (!S.l7ResultHost) return;
    S.l7ResultHost.textContent = '';
    S.l7ResultHost.appendChild(l7FailureBlock(err));
  }
  function syncL7Inputs() {
    if (S.l7Touched) return;
    var frag = l7Fragment();
    if (!S.l7Rate || !S.l7Burst || !S.l7StatusSel) return;
    if (frag.rate) S.l7Rate.value = String(frag.rate);
    S.l7Burst.value = frag.burst ? String(frag.burst) : '';
    S.l7StatusSel.value = String(frag.status || 503);
  }
  function loadL7Status() {
    if (!S.l7Host) return;
    S.l7Loaded = false; S.l7Error = ''; S.l7ErrCode = ''; S.l7ErrHint = '';
    paintL7();
    invoke('waf.l7.status', {}).then(function (data) {
      if (S.destroyed) return;
      S.l7 = data || {}; S.l7Loaded = true; paintL7();
    }, function (err) {
      if (S.destroyed) return;
      S.l7 = null; S.l7Loaded = true;
      S.l7Error = failureText(err, '读取 CC 限流状态');
      S.l7ErrCode = (err && err.code) || ''; S.l7ErrHint = (err && err.hint) || '';
      paintL7();
    });
  }
  function readL7Params() {
    var rateText = String(S.l7Rate.value || '').trim();
    var rate = Number(rateText);
    if (!/^\d+$/.test(rateText) || rate < 1 || rate > 1000) {
      return { err: '限速速率要填 1–1000 之间的整数（例：10 表示每个 IP 每秒最多 10 个请求）' };
    }
    var burstText = String(S.l7Burst.value || '').trim();
    var burst = 0;
    if (burstText) {
      burst = Number(burstText);
      if (!/^\d+$/.test(burstText) || burst < 1 || burst > 1000) {
        return { err: '突发额度留空表示不加突发；要填就填 1–1000 之间的整数（例：20）' };
      }
    }
    var status = Number(S.l7StatusSel.value);
    if (status !== 429 && status !== 503) return { err: '超限返回码只能选 429 或 503' };
    return { rate: rate, burst: burst, status: status };
  }
  function paintL7() {
    if (!S.l7Host) return;
    S.l7Host.textContent = '';
    if (S.notInstalled) { paintL7Form(); return; }
    if (S.l7Error) {
      S.l7Host.appendChild(l7FailureBlock({ code: S.l7ErrCode, message: S.l7Error, hint: S.l7ErrHint }));
      if (S.l7ErrCode === 'E_NOTFOUND') {
        S.l7Host.appendChild(emptyBlock('去软件商店把 WAF 升级到 0.7.x 后刷新本页。', '打开软件商店', goStore));
      }
      paintL7Form();
      return;
    }
    if (!S.l7Loaded) {
      add(S.l7Host, el('div', 'waf-loading', '正在读取 CC 限流状态…'));
      paintL7Form();
      return;
    }
    var st = S.l7 || {}, frag = l7Fragment(), dump = l7Dump(), code = l7ErrorCode();
    var enabled = l7Enabled();
    syncL7Inputs();
    var top = add(S.l7Host, el('div', 'waf-status-top'));
    top.appendChild(chip(enabled ? 'ok' : 'na',
      enabled ? 'CC 限流已生效' : (frag.exists ? '片段已写入，未确认生效' : 'CC 限流未启用')));
    top.appendChild(chip(st.available ? 'ok' : 'warn', st.available ? 'nginx 已就绪' : 'nginx 不可用'));
    var grid = add(S.l7Host, el('div', 'waf-grid'));
    [
      ['限速速率', frag.rate ? frag.rate + ' 请求/秒/IP' : '—'],
      ['突发额度', frag.burst ? frag.burst + ' 个请求' : (frag.exists ? '未设置（不额外放行突发）' : '—')],
      ['超限返回', frag.status ? l7StatusText(frag.status) : '—'],
      ['片段大小', frag.exists ? fmtBytes(frag.size) : '未写入'],
      ['片段摘要', frag.sha256 ? String(frag.sha256).slice(0, 12) + '…' : '—'],
      ['生效性检查', dump.checked
        ? (dump.ok ? (dump.contains_marker ? 'nginx -T 已包含片段' : 'nginx -T 未包含片段') : 'nginx -T 未通过')
        : '未执行']
    ].forEach(function (item) {
      var cell = add(grid, el('div', 'waf-cell'));
      add(cell, el('span', 'waf-cell-label', item[0]));
      add(cell, el('span', 'waf-cell-value', item[1]));
    });
    add(S.l7Host, el('p', 'waf-l7-path',
      '片段：' + (frag.path || '/etc/nginx/conf.d/kore-waf-cc.conf') +
      (frag.exists ? '（' + (frag.marker_present ? 'marker 正常' : 'marker 缺失，可能被手工改过') + '）' : '（尚未写入）')));
    if (st.hint && !code) add(S.l7Host, el('p', 'field-hint', st.hint));
    if (code === 'E_NEED_ROOT') {
      S.l7Host.appendChild(l7FailureBlock({ code: code, message: st.hint || '', hint: st.hint || '' }));
    } else if (code === 'E_UNSUPPORTED') {
      S.l7Host.appendChild(l7FailureBlock({ code: code, message: st.hint || '', hint: st.hint || '' }));
      if (dump.detail) {
        var det = add(S.l7Host, el('details', 'waf-details'));
        add(det, el('summary', null, '查看 nginx -T 首行错误'));
        add(det, el('pre', null, dump.detail));
      }
    } else if (code === 'E_NOTFOUND') {
      S.l7Host.appendChild(l7FailureBlock({ code: code, message: st.hint || '', hint: st.hint || '' }));
      S.l7Host.appendChild(emptyBlock('去软件商店把 WAF 升级到 0.7.x 后刷新本页。', '打开软件商店', goStore));
    } else if (code) {
      S.l7Host.appendChild(failureBlock({ code: code, message: st.hint || '读取 CC 限流状态失败', hint: st.hint || '' }, ''));
    } else if (!frag.exists) {
      S.l7Host.appendChild(emptyBlock(
        'CC 限流尚未启用：在下面设置「每 IP 每秒请求数」后点「启用 CC 限流」（会先弹二次确认）。'));
    } else if (!dump.contains_marker) {
      S.l7Host.appendChild(guideFor('片段已写入，但 nginx -T 里没有它（写了但没生效）', [
        '最常见原因是 /etc/nginx/conf.d 没有被 include 在 http 上下文。',
        '确认 nginx.conf 的 http {} 含 include /etc/nginx/conf.d/*.conf; 后刷新本页；必要时先停用再重新启用一次。'
      ], [
        "grep -n 'conf.d/\\*.conf' /etc/nginx/nginx.conf",
        'sudo nginx -T | grep kore-waf-cc'
      ], st.hint || ''));
    }
    paintL7Form();
  }
  function paintL7Form() {
    if (!S.l7FormHost) return;
    var can = l7Writable();
    // 确认条打开期间锁住表单：确认文案与提交请求体都用打开时冻结的 l7Pending 快照，
    // 从源头消除「文案写 503、实际提交 429」。
    var editable = can && !S.l7Step;
    [S.l7Rate, S.l7Burst, S.l7StatusSel].forEach(function (n) { if (n) n.disabled = !editable; });
    if (S.l7EnableBtn) {
      S.l7EnableBtn.disabled = !editable;
      S.l7EnableBtn.textContent = l7Enabled() ? '更新限流参数' : '启用 CC 限流';
      S.l7EnableBtn.title = can
        ? (S.l7Step ? '请先在上方确认条里点「确认」或「取消」' : '')
        : '当前 nginx / root 通道不可写（原因见上方状态卡）';
    }
    if (S.l7DisableBtn) {
      S.l7DisableBtn.hidden = !l7Fragment().exists;
      S.l7DisableBtn.disabled = !editable;
      S.l7DisableBtn.title = can
        ? (S.l7Step ? '请先在上方确认条里点「确认」或「取消」' : '')
        : '当前 nginx / root 通道不可写（原因见上方状态卡）';
    }
    if (S.l7Hint) {
      if (S.l7Busy) S.l7Hint.textContent = '正在执行：写入片段 → nginx -t → nginx -T → nginx -s reload（任一步失败会回滚，不会假成功）。';
      else if (S.l7Step) S.l7Hint.textContent = '请在上方确认条里点「确认」或「取消」；确认期间表单已锁定，确认文案与提交参数一致。';
      else if (can) S.l7Hint.textContent = '启用 / 更新与关闭都会先弹二次确认；提交后按 nginx -t → nginx -T（确认片段被 include）→ nginx -s reload 顺序执行，任一步失败自动回滚到操作前内容。';
      else if (!S.l7Loaded) S.l7Hint.textContent = '正在读取 CC 限流状态…';
      else S.l7Hint.textContent = '当前不能写入：上方状态卡给出了原因与下一步（root 服务 / nginx 安装或 conf.d include）。';
    }
    paintL7Confirm();
  }
  function paintL7Confirm() {
    if (!S.l7ConfirmHost) return;
    S.l7ConfirmHost.textContent = '';
    if (!S.l7Step) return;
    var pending = S.l7Pending;
    if (!pending || pending.step !== S.l7Step) { S.l7Step = ''; S.l7Pending = null; return; }
    var isEnable = pending.step === 'enable';
    var box = add(S.l7ConfirmHost, el('div', 'waf-confirm'));
    box.setAttribute('role', 'alertdialog');
    var codeText = isEnable && pending.params && Number(pending.params.status) === 429 ? '429' : '503';
    var text = isEnable
      ? (l7Enabled()
        ? '更新会重写 /etc/nginx/conf.d/kore-waf-cc.conf 并 reload nginx：全站按客户端 IP 限速，超限请求返回 ' + codeText + '。确定更新？'
        : '启用会写入 /etc/nginx/conf.d/kore-waf-cc.conf，依次执行 nginx -t / -T 并在全部通过后 reload nginx；全站按客户端 IP 限速，超限请求返回 ' + codeText + '。确定启用？')
      : '关闭会删除 CC 限流片段并 reload nginx，限速立即失效（上方 nft 数据面的封禁 / 防护不受影响）。确定关闭？';
    add(box, el('span', null, text));
    var yes = add(box, el('button', 'btn ' + (isEnable ? 'btn-primary' : 'waf-danger'),
      isEnable ? (l7Enabled() ? '确认更新' : '确认启用') : '确认关闭'));
    yes.type = 'button';
    var no = add(box, el('button', 'btn btn-ghost', '取消')); no.type = 'button';
    on(no, function () { S.l7Step = ''; S.l7Pending = null; paintL7Form(); });
    on(yes, function () {
      var action = S.l7Pending;
      S.l7Step = ''; S.l7Pending = null; paintL7Confirm();
      applyL7(action, yes);
    });
  }
  function beginL7(step) {
    if (!l7Writable()) return;
    S.l7Step = ''; S.l7Pending = null;
    S.l7ResultHost && (S.l7ResultHost.textContent = '');
    if (step === 'enable') {
      var p = readL7Params();
      if (p.err) { showL7Result(p.err, 'fail'); return; }
      // 打开确认时冻结参数；之后即使表单被改（脚本 / 自动化），文案与提交也只用这份快照。
      S.l7Pending = { step: 'enable', params: { rate: p.rate, burst: p.burst, status: p.status } };
    } else {
      S.l7Pending = { step: 'disable', params: null };
    }
    S.l7Step = step;
    paintL7Form();
  }
  function applyL7(action, btn) {
    if (!l7Writable()) return;
    if (!action || (action.step !== 'enable' && action.step !== 'disable')) return;
    var disable = action.step === 'disable';
    var params = { confirm: true }, label = '', done = '';
    if (disable) {
      label = '正在删除 CC 限流片段并执行 nginx -t / reload…';
    } else {
      var p = action.params;
      if (!p) { showL7Result('确认信息已失效，请重新设置参数后再试', 'fail'); return; }
      // 参数在 beginL7 已校验并快照；这里不再读表单，保证确认文案 = 实际请求体。
      params.rate = p.rate; params.burst = p.burst; params.status = p.status;
      label = '正在写入 CC 限流片段并执行 nginx -t / -T / reload…';
      done = '每 IP 每秒 ' + p.rate + ' 个请求' + (p.burst ? '（突发 ' + p.burst + '）' : '') +
        '，超限返回 ' + p.status;
    }
    S.l7Busy = true;
    if (S.l7Hint) S.l7Hint.textContent = label;
    if (btn) btn.disabled = true;
    paintL7Form();
    invoke(disable ? 'waf.l7.disable' : 'waf.l7.enable', params).then(function (data) {
      if (S.destroyed) return;
      S.l7Busy = false;
      S.l7Step = '';
      // 幂等关闭：片段本就不存在时后端返回 applied=false / verified=true / already_disabled=true，
      // 这是成功（没有状态要改），不能报成「没有确认到状态改变」。
      var ok = !!(data && data.verified && (data.applied || (disable && data.already_disabled)));
      if (ok) {
        S.l7Touched = false;
        if (disable && !data.applied && data.already_disabled) {
          showL7Result('CC 限流本来就是关闭状态（片段原本就不存在），未执行任何提权动作；已刷新上方状态。', 'ok');
        } else {
          showL7Result(disable
            ? 'CC 限流已关闭：片段已删除并 reload nginx（nginx -t / reload 均通过）；上方 nft 数据面的防护不受影响。'
            : 'CC 限流已生效：' + done + '；nginx -t / -T / reload 全部通过，片段已回读确认。', 'ok');
        }
      } else if (data && data.applied) {
        showL7Result('操作已下发，但没有通过最终校验' +
          (data.hint ? '：' + data.hint : '（请刷新状态核对片段与 nginx -T）'), 'fail');
      } else {
        showL7Result('没有确认到 CC 限流状态改变' +
          (data && data.hint ? '：' + data.hint : '（请刷新状态核对）'), 'fail');
      }
      loadL7Status();
    }, function (err) {
      if (S.destroyed) return;
      S.l7Busy = false; S.l7Step = ''; S.l7Pending = null;
      showL7Error(err);
      paintL7(); paintL7Form();
      if (err && (err.code === 'E_NEED_ROOT' || err.code === 'E_UNSUPPORTED')) loadL7Status();
    });
  }

  // ---- 流量规则 P1（nginx HTTP 层，waf.l7.p1*）----
  // P1 与 CC 限流同属 nginx HTTP 层，但是**两文件事务**（ADR-0068 §3.9/§3.10）：
  //   声明面 /etc/nginx/conf.d/kore-waf-p1-maps.conf（http map 折叠布尔）
  // + 执行面 /etc/nginx/conf.d/kore-waf-p1-server.inc（server 内 if/return + valid_referers），
  // 执行面由 site 在每个 server{} 内固定 include（glob kore-waf-*.inc）。
  // 状态只在「两文件都在 + 两 marker 都进 nginx -T + map 唯一 + 覆盖度完整」时才算生效；
  // 失败结果把 reverted / config_valid / verified 三个字段分开呈现，不合并成一个「已回滚」。
  // 表单每次启用时整份重写；状态卡只展示片段摘要，不回读具体规则（后端 status 不返回规则内容）。
  var P1_MAX_PATTERN_BYTES = 128;
  var P1_MAX_ENTRIES = 128;
  var P1_MAX_UNANCHORED = 8;
  var P1_MAX_REFERERS = 32;
  var P1_PAIR_TEXT = {
    both: '两文件齐备（声明面 + 执行面）',
    declaration_only: '只有声明面（map 已定义但没有 if 消费，流量不变）',
    server_only: '只有执行面（server 引用未定义变量，配置可能不合法）',
    none: '两文件都不存在'
  };
  function p1Data() { return S.p1 || {}; }
  function p1Fragment(name) { return p1Data()[name] || {}; }
  function p1Coverage() { return p1Data().coverage || {}; }
  function p1Marker() { return p1Data().marker || {}; }
  function p1ErrorCode() { return p1Data().error_code || ''; }
  function p1Enabled() { return !!p1Data().enabled; }
  function p1PairText(pair) { return P1_PAIR_TEXT[pair] || ('未知配对状态（' + (pair || '空') + '）'); }
  function p1YesNo(value) { return value === true ? '是' : (value === false ? '否' : '未返回'); }
  function p1Bytes(text) {
    var s = String(text || '');
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(s).length;
    return s.length;
  }
  function p1ShortSHA(sum) {
    var text = String(sum || '');
    return text ? text.slice(0, 12) + '…' : '—';
  }
  // 只有 root-action 通道 + nginx 可执行文件都就绪、且没有降级 code 时才允许写。
  function p1Writable() {
    return !!(S.p1Loaded && p1Data().available && !p1ErrorCode() && !S.p1Busy && !S.destroyed);
  }
  // 关闭是「先删执行面」的修复动作：通道可用且至少有一份片段存在就允许，
  // 即便状态是 server_only / nginx -T 不通过（这正是要关掉重来的场景）。
  function p1CanDisable() {
    var maps = p1Fragment('maps'), server = p1Fragment('server');
    var code = p1ErrorCode();
    if (code === 'E_NEED_ROOT' || code === 'E_NOTFOUND') return false;
    return !!(S.p1Loaded && p1Data().available && (maps.exists || server.exists) && !S.p1Busy && !S.destroyed);
  }
  // p1RollbackSentence：文案必须与 reverted 字段一致，不能「字段说没回滚、正文说已还原」。
  function p1RollbackSentence(detail) {
    if (detail && detail.reverted === false) {
      return '回滚动作未完成：运行中的 nginx 可能已读到新片段，请按「回滚动作完成=否」与内核 changes.jsonl 的备份立即处置，再执行 nginx -t。';
    }
    return '本次变更已按操作前内容还原，运行中的 nginx 仍是旧配置（未 reload）；没有把「命令执行过」当成「防护已生效」。';
  }
  // 状态侧降级：只读查询不返回协议错误，把 error_code/hint 翻成「原因 + 怎么办」。
  function p1StatusFailure(st) {
    var code = st.error_code || '';
    var message = st.summary || '';
    var hint = st.hint || '';
    if (code === 'E_NEED_ROOT') {
      return guideFor('P1 状态未检测：需要以 root 运行的 kore 服务', [
        message ? '后端返回：' + message : '',
        'P1 要写 /etc/nginx/conf.d 下的两份片段，并执行 nginx -t / -T / -s reload；这些动作只能由以 root 运行的 kore 内核经 root-action 通道执行，插件进程自身不提权。',
        '把 kore 配置成 systemd 服务（unit 内 User=root）并重启，刷新本页后重试。'
      ].filter(Boolean), [
        'sudo apt install nginx   # Debian/Ubuntu；RHEL 用 sudo dnf install nginx',
        'sudo systemctl restart kore   # kore.service 以 root 运行'
      ], hint);
    }
    if (code === 'E_UNSUPPORTED') {
      return guideFor('P1 状态未检测：宿主机 nginx 不可用或配置不合法', [
        message || 'nginx -T 未通过，P1 规则不会生效。',
        '常见原因：宿主机没装 nginx；/etc/nginx/conf.d 没有被 include 在 http 上下文；或 nginx 配置本身有错。',
        '这不是 P1 规则内容的问题：先修好 nginx 配置（nginx -t 通过）再刷新本页。'
      ].filter(Boolean), [
        'nginx -v',
        "grep -n 'conf.d/\\*.conf' /etc/nginx/nginx.conf",
        'sudo nginx -t'
      ], hint);
    }
    return failureBlock({ code: code, message: message || '读取 P1 状态失败', hint: hint }, '');
  }
  // p1FieldsBlock：reverted / config_valid / verified 三个字段分开渲染（ADR-0068 §3.10）。
  function p1FieldsBlock(box, detail) {
    add(box, el('div', 'waf-p1-fields-title', '结果核对（三个字段分开，不合并成一个「已回滚」）'));
    var grid = add(box, el('div', 'waf-p1-fields'));
    [['回滚动作完成', detail.reverted], ['回滚后配置合法', detail.config_valid], ['四道门全绿', detail.verified]].forEach(function (item) {
      var cell = add(grid, el('div', 'waf-p1-field'));
      add(cell, el('span', 'waf-p1-field-label', item[0]));
      add(cell, el('span', 'waf-p1-field-value', p1YesNo(item[1])));
    });
    return grid;
  }
  function p1CoverageText(coverage) {
    var cov = coverage || {};
    if (cov.expected === undefined && cov.actual === undefined) return '';
    return '覆盖度：期望 ' + (Number(cov.expected) || 0) + ' 个 server 块，实际 ' + (Number(cov.actual) || 0) +
      ' 个执行面 include' + (cov.matched ? '（完整）' : '（不完整）') + '。';
  }
  // p1FailureBlock：E_CONFLICT / E_UNSUPPORTED / E_UPSTREAM / E_NEED_ROOT 四类白话下一步；
  // 写操作失败时把三字段、覆盖度与回滚步骤一起展开，错误原文收进折叠区。
  function p1FailureBlock(err) {
    var code = (err && err.code) || '';
    var detail = l7Detail(err);
    var first = String((err && err.message) || '');
    var hint = detail.hint || (err && err.hint) || '';
    if (first && hint === first) hint = '';
    // p1Failure 已把 hint 拼进 message（summary：detail（hint）），不要再当独立提示重复一遍。
    var extraHint = hint && first.indexOf(hint) < 0 ? hint : '';
    var steps = Array.isArray(detail.steps) ? detail.steps : [];
    var coverageText = p1CoverageText(detail.coverage);
    if (code === 'E_NEED_ROOT') {
      return guideFor('需要以 root 运行的 kore 服务（提权通道不可用）', [
        first ? '后端返回：' + first : '',
        'P1 要写 /etc/nginx/conf.d/kore-waf-p1-maps.conf 与 kore-waf-p1-server.inc，并执行 nginx -t / -T / -s reload；只能由以 root 运行的 kore 内核经 root-action 通道执行。',
        '把 kore 配置成 systemd 服务（unit 内 User=root）并重启，刷新本页后重试。'
      ].filter(Boolean), [
        'sudo apt install nginx   # 缺 nginx 时先安装',
        'sudo systemctl restart kore   # kore.service 以 root 运行'
      ], extraHint);
    }
    if (code === 'E_CONFLICT') {
      var conflict = guideFor('检测到规则冲突或覆盖缺口，本次变更已回滚', [
        first ? '后端返回：' + first : '',
        p1RollbackSentence(detail),
        '常见原因：其它片段重复定义了 $kore_waf_ua_block / $kore_waf_scan_block（后写者覆盖先写者，nginx -t 不会报错）；或 site 只重渲染了部分 vhost，执行面没有覆盖每个 server{}。',
        '怎么办：先升级 site 到 0.10.0 并重渲染全部 vhost；确认 $kore_waf_* 的 map 定义只有一份后再重试。',
        coverageText
      ].filter(Boolean), [
        "sudo nginx -T | grep -n 'kore_waf_ua_block\\|kore_waf_scan_block'",
        "sudo nginx -T | grep -c 'kore-waf-p1-server.inc'"
      ], extraHint);
      p1FieldsBlock(conflict, detail);
      var conflictSteps = l7StepsBlock(steps);
      if (conflictSteps) add(conflict, conflictSteps);
      return conflict;
    }
    if (code === 'E_UNSUPPORTED') {
      var unsupported = guideFor('宿主机 nginx 不满足 P1 的写入 / 生效条件', [
        first ? '后端返回：' + first : '',
        p1RollbackSentence(detail),
        '最常见原因：site 还没升级到 0.10.0，或升级后没有重渲染全部 vhost——执行面没有被任何 server{} include；也可能是 nginx -T 本身失败。',
        '怎么办：先升级 site 到 0.10.0 并重渲染全部 vhost，确认 nginx -t 通过后再重试。',
        coverageText
      ].filter(Boolean), [
        'sudo nginx -t',
        "sudo nginx -T | grep -c 'kore-waf-p1-server.inc'"
      ], extraHint);
      p1FieldsBlock(unsupported, detail);
      var unsupportedSteps = l7StepsBlock(steps);
      if (unsupportedSteps) add(unsupported, unsupportedSteps);
      return unsupported;
    }
    if (code === 'E_UPSTREAM') {
      var upstreamBox = guideFor('nginx 执行失败，本次变更已回滚', [
        first ? 'nginx 首行错误：' + first : '',
        '已按操作前内容还原（原来没有片段则删除新写入的），运行中的 nginx 仍是旧配置（未 reload）。',
        '修复 nginx 配置后重试；不要手工编辑 kore-waf-p1-*.conf / .inc，下次启停会被覆盖。',
        '若「回滚动作完成」为「否」，请用内核 changes.jsonl 里本次动作的备份恢复两份片段，再执行 nginx -t。'
      ].filter(Boolean), [
        'sudo nginx -t',
        'sudo systemctl status nginx'
      ], extraHint);
      p1FieldsBlock(upstreamBox, detail);
      var upstreamSteps = l7StepsBlock(steps);
      if (upstreamSteps) add(upstreamBox, upstreamSteps);
      return upstreamBox;
    }
    if (code === 'E_INVALID') {
      return guideFor('规则内容不合法，未写入宿主 nginx', [
        first || '后端拒绝了这份规则内容。',
        '按提示修正后重试；UA 规则只能是不含空白的产品 token（如 sqlmap），不能粘贴整段 UA；防盗链不能单独启用。'
      ], [], '');
    }
    return failureBlock(err, '');
  }
  function showP1Result(text, tone) {
    if (!S.p1ResultHost) return;
    S.p1ResultHost.textContent = '';
    S.p1ResultHost.appendChild(notice(text, tone === 'ok' ? 'ok' : 'fail'));
  }
  function showP1Error(err) {
    if (!S.p1ResultHost) return;
    S.p1ResultHost.textContent = '';
    S.p1ResultHost.appendChild(p1FailureBlock(err));
  }
  // readP1UA：多行字面量；空行忽略，其余行禁空白、单条 ≤128B、同名去重、无锚定 ≤8 条。
  function readP1UA(raw, out) {
    var lines = String(raw || '').split(/\r?\n/), seen = {}, unanchored = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var no = i + 1;
      if (line !== line.trim()) {
        return 'UA 黑名单第 ' + no + ' 行首尾有空白：UA 规则只能是单个产品 token（如 sqlmap），空行才会被忽略';
      }
      if (/\s/.test(line)) {
        return 'UA 黑名单第 ' + no + ' 行包含空白字符：UA 规则不能带空格（不支持粘贴整段 UA；请填 sqlmap 这类 token）';
      }
      var bytes = p1Bytes(line);
      if (bytes > P1_MAX_PATTERN_BYTES) {
        return 'UA 黑名单第 ' + no + ' 行是 ' + bytes + ' 字节，超过 ' + P1_MAX_PATTERN_BYTES + ' 字节上限（例：sqlmap）';
      }
      if (seen[line]) {
        return 'UA 黑名单第 ' + no + ' 行与第 ' + seen[line] + ' 行重复（同一规则只写一次）';
      }
      seen[line] = no;
      if (line.charAt(0) !== '^') {
        unanchored++;
        if (unanchored > P1_MAX_UNANCHORED) {
          return 'UA 黑名单里不以 ^ 开头的规则超过 ' + P1_MAX_UNANCHORED +
            ' 条：无锚定规则会扫描整个 UA，请给规则加 ^ 锚定（例：^sqlmap）';
        }
      }
      out.push(line);
    }
    return '';
  }
  // readP1Scan：目录扫描前缀（/ 开头、/ 结尾、单层 ASCII 路径字符、长度 4–64）。
  function readP1Scan(raw, out) {
    var lines = String(raw || '').split(/\r?\n/), seen = {};
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var no = i + 1;
      if (line !== line.trim() || /\s/.test(line)) {
        return '目录扫描第 ' + no + ' 行包含空白字符：目录前缀不能带空格（例：/.git/）';
      }
      var bytes = p1Bytes(line);
      if (bytes < 4) return '目录扫描第 ' + no + ' 行太短：目录前缀至少 4 个字符（例：/.git/）';
      if (bytes > 64) return '目录扫描第 ' + no + ' 行是 ' + bytes + ' 字节，超过 64 字节上限';
      if (line.charAt(0) !== '/' || line.charAt(line.length - 1) !== '/') {
        return '目录扫描第 ' + no + ' 行必须以 / 开头且以 / 结尾（例：/.git/、/wp-admin/）';
      }
      if (line.indexOf('//') >= 0) return '目录扫描第 ' + no + ' 行不能包含空路径段（//）';
      if (!/^[A-Za-z0-9._~/-]+$/.test(line)) {
        return '目录扫描第 ' + no + ' 行只允许 ASCII 路径字符 / . _ ~ - 与字母数字（例：/.git/）';
      }
      if (seen[line]) return '目录扫描第 ' + no + ' 行与第 ' + seen[line] + ' 行重复（同一前缀只写一次）';
      seen[line] = no;
      out.push(line);
    }
    return '';
  }
  // readP1Referer：多行归一（去首尾空白 + 转小写 + 去重），只收主机名或 *. 前缀主机名。
  function readP1Referer(raw, out) {
    var lines = String(raw || '').split(/\r?\n/), seen = {};
    var hostPattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var no = i + 1;
      if (/\s/.test(line.trim())) {
        return '防盗链第 ' + no + ' 行包含空白字符：每行只填一个域名（例：example.com）';
      }
      var domain = line.trim().toLowerCase();
      var host = domain.indexOf('*.') === 0 ? domain.slice(2) : domain;
      if (!hostPattern.test(host)) {
        return '防盗链第 ' + no + ' 行不是合法域名：只允许全小写主机名或 *. 前缀（例：example.com、*.example.com；不支持 IP / 端口 / 路径 / 正则）';
      }
      var labels = host.split('.');
      if (labels.every(function (label) { return /^\d+$/.test(label); })) {
        return '防盗链第 ' + no + ' 行是 IP 地址：valid_referers 只接受主机名（例：example.com）';
      }
      for (var j = 0; j < labels.length; j++) {
        if (labels[j].length > 63) return '防盗链第 ' + no + ' 行的域名标签超过 63 个字符';
      }
      if (seen[domain]) return '防盗链第 ' + no + ' 行与第 ' + seen[domain] + ' 行重复（归一后同名只写一次）';
      seen[domain] = no;
      out.push(domain);
    }
    return '';
  }
  // readP1Params：客户端先做与后端同源的低成本校验；任何一条不合法都不发请求。
  function readP1Params() {
    var ua = [], scan = [], referer = [];
    var err = readP1UA(S.p1UA.value, ua) || readP1Referer(S.p1Referer.value, referer);
    if (err) return { err: err };
    if (S.p1ScanToggle.checked) {
      err = readP1Scan(S.p1Scanners.value, scan);
      if (err) return { err: err };
      if (!scan.length) {
        return { err: '已打开目录扫描拦截，但没有填任何目录前缀：请至少填一条（例：/.git/），或取消勾选' };
      }
    } else if (S.p1Scanners.value.trim()) {
      return { err: '目录扫描前缀已填写，但「启用目录扫描拦截」没有勾选；勾选后才会随 P1 一起下发，或清空前缀' };
    }
    if (!ua.length && !scan.length) {
      return { err: '至少需要一条 UA 规则或目录扫描规则：防盗链不能单独启用（声明面必须有 map 块）' };
    }
    if (ua.length + scan.length > P1_MAX_ENTRIES) {
      return { err: 'UA 规则 + 目录扫描合计 ' + (ua.length + scan.length) + ' 条，超过 ' + P1_MAX_ENTRIES + ' 条上限' };
    }
    if (referer.length > P1_MAX_REFERERS) {
      return { err: '防盗链域名 ' + referer.length + ' 个，超过 ' + P1_MAX_REFERERS + ' 个上限' };
    }
    return { uaPatterns: ua, blockScanners: scan, refererAllow: referer };
  }
  // p1RulesOf：把 p1Status.rules 归一成三个数组；旧版插件没有 rules 时返回 null（不回填）。
  function p1RulesOf(st) {
    var rules = st && st.rules;
    if (!rules || typeof rules !== 'object') return null;
    return {
      ua: Array.isArray(rules.uaPatterns) ? rules.uaPatterns : [],
      scan: Array.isArray(rules.blockScanners) ? rules.blockScanners : [],
      referer: Array.isArray(rules.refererAllow) ? rules.refererAllow : []
    };
  }
  // syncP1Inputs：加载状态时按已落盘规则回填表单；用户改过（p1Touched）就绝不覆盖。
  // rules 三个列表都为空（未启用 / 解析失败）时不回填，保留用户当前输入。
  function syncP1Inputs() {
    if (S.p1Touched || !S.p1Loaded) return;
    if (!S.p1UA || !S.p1Scanners || !S.p1Referer || !S.p1ScanToggle) return;
    var rules = p1RulesOf(S.p1);
    if (!rules) return;
    if (!rules.ua.length && !rules.scan.length && !rules.referer.length) {
      S.p1Backfilled = false;
      return;
    }
    S.p1UA.value = rules.ua.join('\n');
    S.p1Referer.value = rules.referer.join('\n');
    S.p1ScanToggle.checked = rules.scan.length > 0;
    S.p1Scanners.value = rules.scan.join('\n');
    S.p1Backfilled = true;
  }
  function loadP1Status() {
    if (!S.p1Host) return;
    S.p1Loaded = false; S.p1Error = ''; S.p1ErrCode = ''; S.p1ErrHint = '';
    paintP1();
    invoke('waf.l7.p1Status', {}).then(function (data) {
      if (S.destroyed) return;
      S.p1 = data || {}; S.p1Loaded = true; paintP1();
    }, function (err) {
      if (S.destroyed) return;
      S.p1 = null; S.p1Loaded = true;
      S.p1Error = failureText(err, '读取 P1 流量规则状态');
      S.p1ErrCode = (err && err.code) || ''; S.p1ErrHint = (err && err.hint) || '';
      paintP1();
    });
  }
  function paintP1() {
    if (!S.p1Host) return;
    S.p1Host.textContent = '';
    if (S.notInstalled) { paintP1Form(); return; }
    if (S.p1Error) {
      S.p1Host.appendChild(failureBlock({ code: S.p1ErrCode, message: S.p1Error, hint: S.p1ErrHint }, ''));
      if (S.p1ErrCode === 'E_NOTFOUND') {
        S.p1Host.appendChild(emptyBlock('去软件商店把 WAF 升级到 0.8.0 后刷新本页。', '打开软件商店', goStore));
      }
      paintP1Form();
      return;
    }
    if (!S.p1Loaded) {
      add(S.p1Host, el('div', 'waf-loading', '正在读取 P1 流量规则状态…'));
      paintP1Form();
      return;
    }
    var st = p1Data(), code = p1ErrorCode(), cov = p1Coverage(), marker = p1Marker();
    var maps = p1Fragment('maps'), server = p1Fragment('server');
    var enabled = p1Enabled();
    syncP1Inputs();
    var top = add(S.p1Host, el('div', 'waf-status-top'));
    top.appendChild(chip(enabled ? 'ok' : 'na', enabled ? 'P1 已生效' : 'P1 未生效'));
    top.appendChild(chip(st.pair === 'both' ? 'ok' : 'warn', '配对：' + p1PairText(st.pair)));
    top.appendChild(chip(cov.matched ? 'ok' : 'warn', '覆盖 ' + (Number(cov.expected) || 0) + ' / ' + (Number(cov.actual) || 0)));
    if (st.config_valid) top.appendChild(chip('ok', 'nginx 配置可解析'));
    var grid = add(S.p1Host, el('div', 'waf-grid'));
    [
      ['启用状态', enabled ? '已生效（规则正在拦截）' : (st.pair === 'none' ? '未启用' : '未生效（按下方原因处理）')],
      ['两文件配对', p1PairText(st.pair)],
      ['覆盖度（期望/实际）', (Number(cov.expected) || 0) + ' / ' + (Number(cov.actual) || 0) + (cov.matched ? '（完整）' : '（不完整）')],
      ['声明面', maps.exists ? fmtBytes(maps.size) + ' · ' + p1ShortSHA(maps.sha256) : '未写入'],
      ['执行面', server.exists ? fmtBytes(server.size) + ' · ' + p1ShortSHA(server.sha256) : '未写入'],
      ['nginx -T marker', '声明面 ' + (marker.maps ? '命中' : '未命中') + ' / 执行面 ' + (marker.server ? '命中' : '未命中')]
    ].forEach(function (item) {
      var cell = add(grid, el('div', 'waf-cell'));
      add(cell, el('span', 'waf-cell-label', item[0]));
      add(cell, el('span', 'waf-cell-value', item[1]));
      // pair 的协议原值只进 title，避免把 both / declaration_only 这类内部枚举露在正文里。
      if (item[0] === '两文件配对') cell.title = 'pair=' + (st.pair || '');
    });
    add(S.p1Host, el('p', 'waf-p1-path',
      '声明面：' + (maps.path || '/etc/nginx/conf.d/kore-waf-p1-maps.conf') +
      '（' + (maps.exists ? (maps.marker_present ? 'marker 正常' : 'marker 缺失，可能被手工改过') : '尚未写入') + '）'));
    add(S.p1Host, el('p', 'waf-p1-path',
      '执行面：' + (server.path || '/etc/nginx/conf.d/kore-waf-p1-server.inc') +
      '（' + (server.exists ? (server.marker_present ? 'marker 正常' : 'marker 缺失，可能被手工改过') : '尚未写入') + '）'));
    if (st.summary) add(S.p1Host, el('p', 'waf-p1-summary', st.summary));
    if (st.rules_error) {
      // 解析失败只提示、不回填：把不可信内容写回表单会诱导用户整份覆盖宿主配置。
      S.p1Host.appendChild(notice('已落盘规则解析失败，表单未回填：' + st.rules_error, 'fail'));
    } else if (S.p1Backfilled && !S.p1Touched) {
      add(S.p1Host, el('p', 'field-hint',
        '表单已按当前落盘规则回填（改过的内容不会被状态刷新覆盖）；修改后点「更新流量规则」会整份重写两份片段。'));
    }
    if (code) S.p1Host.appendChild(p1StatusFailure(st));
    if (!enabled) {
      var pair = st.pair || 'none';
      if (pair === 'declaration_only' || pair === 'server_only') {
        S.p1Host.appendChild(guideFor('两文件不完整：P1 尚未生效', [
          '当前：' + p1PairText(pair) + '。',
          pair === 'server_only'
            ? '只有执行面时 nginx 会因 $kore_waf_ua_block / $kore_waf_scan_block 未定义而拒绝配置；建议先点「关闭流量规则」清理，再重新启用。'
            : '只有声明面时规则是惰性的（没有 if 消费），流量不变；重新启用即可补齐执行面。',
          '执行面要真正生效，site 必须在每个 server{} 内固定 include /etc/nginx/conf.d/kore-waf-*.inc：先升级 site 到 0.10.0，并重渲染全部已管理 vhost，再回来重新启用。'
        ], [], st.hint || ''));
      } else if (!code && pair === 'both') {
        S.p1Host.appendChild(guideFor('两文件都在，但 nginx 没有确认规则生效', [
          st.summary || '',
          p1CoverageText(cov),
          '常见原因：site 未升级到 0.10.0 / 只重渲染了部分 vhost（执行面没有被每个 server 引入），或 $kore_waf_* map 被其它片段重复定义。',
          '怎么办：先升级 site 到 0.10.0 并重渲染全部 vhost；确认 map 定义唯一后再启用。'
        ].filter(Boolean), [
          "sudo nginx -T | grep -c 'kore-waf-p1-server.inc'",
          "sudo nginx -T | grep -n 'kore_waf_ua_block\\|kore_waf_scan_block'"
        ], st.hint || ''));
      } else if (!code && pair === 'none') {
        S.p1Host.appendChild(emptyBlock(
          'P1 流量规则尚未启用：在下面填写 UA 黑名单 / 目录扫描 / 防盗链后点「启用流量规则」（会先弹二次确认）。'));
      }
    } else if (st.hint) {
      add(S.p1Host, el('p', 'field-hint', st.hint));
    }
    paintP1Form();
  }
  function paintP1Form() {
    if (!S.p1FormHost) return;
    var can = p1Writable(), canOff = p1CanDisable();
    var editable = can && !S.p1Step;
    [S.p1UA, S.p1Referer].forEach(function (n) { if (n) n.disabled = !editable; });
    if (S.p1ScanToggle) S.p1ScanToggle.disabled = !editable;
    if (S.p1Scanners) S.p1Scanners.disabled = !editable || !S.p1ScanToggle.checked;
    if (S.p1EnableBtn) {
      S.p1EnableBtn.disabled = !editable;
      S.p1EnableBtn.textContent = p1Enabled() ? '更新流量规则' : '启用流量规则';
      S.p1EnableBtn.title = can
        ? (S.p1Step ? '请先在上方确认条里点「确认」或「取消」' : '')
        : '当前 root 通道 / nginx 不可写（原因见上方状态卡）';
    }
    if (S.p1DisableBtn) {
      S.p1DisableBtn.hidden = !(p1Fragment('maps').exists || p1Fragment('server').exists);
      S.p1DisableBtn.disabled = !(canOff && !S.p1Step);
      S.p1DisableBtn.title = S.p1Step
        ? '请先在上方确认条里点「确认」或「取消」'
        : (canOff ? '' : '当前没有可用的 root 通道（原因见上方状态卡）');
    }
    if (S.p1Hint) {
      if (S.p1Busy) {
        S.p1Hint.textContent = '正在执行：写声明面 → 写执行面 → nginx -t → nginx -T（marker / 唯一性 / 覆盖度）→ reload；任一步失败会按操作前内容回滚，不会假成功。';
      } else if (S.p1Step) {
        S.p1Hint.textContent = '请在上方确认条里点「确认」或「取消」；确认期间表单已锁定，确认文案与提交参数一致。';
      } else if (can) {
        S.p1Hint.textContent = '启用 / 更新与关闭都会先弹二次确认；启停在两文件事务中执行，失败会自动回滚且不 reload nginx。加载状态时会按已落盘规则回填表单，你改过的内容不会被自动覆盖。';
      } else if (!S.p1Loaded) {
        S.p1Hint.textContent = '正在读取 P1 流量规则状态…';
      } else {
        S.p1Hint.textContent = '当前不能写入：上方状态卡给出了原因与下一步（root 服务 / nginx 安装或配置 / site 升级）。';
      }
    }
    paintP1Confirm();
  }
  function paintP1Confirm() {
    if (!S.p1ConfirmHost) return;
    S.p1ConfirmHost.textContent = '';
    if (!S.p1Step) return;
    var pending = S.p1Pending;
    if (!pending || pending.step !== S.p1Step) { S.p1Step = ''; S.p1Pending = null; return; }
    var isEnable = pending.step === 'enable';
    var box = add(S.p1ConfirmHost, el('div', 'waf-confirm'));
    box.setAttribute('role', 'alertdialog');
    var ruleText = '';
    if (isEnable && pending.params) {
      ruleText = '将写入 ' + pending.params.uaPatterns.length + ' 条 UA 规则、' +
        pending.params.blockScanners.length + ' 条目录扫描规则、' +
        pending.params.refererAllow.length + ' 个防盗链允许域名。';
    }
    var text = isEnable
      ? (p1Enabled()
        ? '更新会重写两份片段（声明面 kore-waf-p1-maps.conf / 执行面 kore-waf-p1-server.inc）并 reload nginx；' + ruleText + 'P1 对 site 管理的每个 server 生效，可能拦截 ACME 验证与健康检查。确定更新？'
        : '启用会先写声明面 kore-waf-p1-maps.conf、再写执行面 kore-waf-p1-server.inc，随后依次执行 nginx -t / nginx -T / reload；任一步失败会回滚且不 reload。' + ruleText + 'P1 对 site 管理的每个 server 生效，可能拦截 ACME 验证与健康检查。确定启用？')
      : '关闭会先删执行面（立即停止拦截）、再删声明面，然后 nginx -t / -T / reload；手写 vhost 不受影响。确定关闭？';
    add(box, el('span', null, text));
    var yes = add(box, el('button', 'btn ' + (isEnable ? 'btn-primary' : 'waf-danger'),
      isEnable ? (p1Enabled() ? '确认更新' : '确认启用') : '确认关闭'));
    yes.type = 'button';
    var no = add(box, el('button', 'btn btn-ghost', '取消')); no.type = 'button';
    on(no, function () { S.p1Step = ''; S.p1Pending = null; paintP1Form(); });
    on(yes, function () {
      var action = S.p1Pending;
      S.p1Step = ''; S.p1Pending = null; paintP1Confirm();
      applyP1(action, yes);
    });
  }
  function beginP1(step) {
    if (step === 'enable' && !p1Writable()) return;
    if (step === 'disable' && !p1CanDisable()) return;
    S.p1Step = ''; S.p1Pending = null;
    if (S.p1ResultHost) S.p1ResultHost.textContent = '';
    if (step === 'enable') {
      var p = readP1Params();
      if (p.err) { showP1Result(p.err, 'fail'); return; }
      // 打开确认时冻结规则；确认文案与请求体都只用这份快照，确认期间改表单不漂移。
      S.p1Pending = {
        step: 'enable',
        params: { uaPatterns: p.uaPatterns, blockScanners: p.blockScanners, refererAllow: p.refererAllow }
      };
    } else {
      S.p1Pending = { step: 'disable', params: null };
    }
    S.p1Step = step;
    paintP1Form();
  }
  function showP1Apply(data, disable) {
    if (!S.p1ResultHost) return;
    S.p1ResultHost.textContent = '';
    var box = add(S.p1ResultHost, el('div', 'waf-p1-result'));
    var ok = !!(data && data.verified && (data.applied || (disable && data.already_disabled)));
    var text;
    if (ok) {
      if (disable && !data.applied && data.already_disabled) {
        text = 'P1 流量规则本来就是关闭状态（两份片段原本都不存在），未执行任何提权动作；已刷新上方状态。';
      } else if (disable) {
        text = 'P1 流量规则已关闭：先删执行面再删声明面，nginx -t / -T / reload 均通过（手写 vhost 不受影响）。';
      } else {
        text = 'P1 流量规则已生效：两份片段已写入并回读确认，nginx -t / -T / reload 全部通过。';
      }
    } else if (data && data.applied) {
      text = '操作已下发，但没有通过最终校验' + (data.hint ? '：' + data.hint : '（请刷新状态核对片段与 nginx -T）');
    } else {
      text = '没有确认到 P1 状态改变' + (data && data.hint ? '：' + data.hint : '（请刷新状态核对）');
    }
    add(box, notice(text, ok ? 'ok' : 'fail'));
    var cov = data && data.coverage;
    if (cov && (cov.expected !== undefined || cov.actual !== undefined)) {
      add(box, el('p', 'waf-callout-text', p1CoverageText(cov)));
    }
    p1FieldsBlock(box, data || {});
    var steps = Array.isArray(data && data.steps) ? data.steps : [];
    var stepBlock = l7StepsBlock(steps);
    if (stepBlock) add(box, stepBlock);
  }
  function applyP1(action, btn) {
    if (!action || (action.step !== 'enable' && action.step !== 'disable')) return;
    var disable = action.step === 'disable';
    if (disable ? !p1CanDisable() : !p1Writable()) return;
    var params = { confirm: true };
    if (!disable) {
      var p = action.params;
      if (!p) { showP1Result('确认信息已失效，请重新填写规则后再试', 'fail'); return; }
      params.uaPatterns = p.uaPatterns; params.blockScanners = p.blockScanners; params.refererAllow = p.refererAllow;
    }
    S.p1Busy = true;
    if (S.p1Hint) {
      S.p1Hint.textContent = disable
        ? '正在删除两份片段并执行 nginx -t / -T / reload…'
        : '正在写入两份片段并执行 nginx -t / -T / reload…';
    }
    if (btn) btn.disabled = true;
    paintP1Form();
    invoke(disable ? 'waf.l7.p1Disable' : 'waf.l7.p1Enable', params).then(function (data) {
      if (S.destroyed) return;
      S.p1Busy = false; S.p1Step = ''; S.p1Pending = null;
      // 写成功（status 200 且 verified）后以磁盘为准：允许下一次状态刷新把回读规则同步回表单。
      S.p1Touched = false;
      showP1Apply(data || {}, disable);
      loadP1Status();
    }, function (err) {
      if (S.destroyed) return;
      S.p1Busy = false; S.p1Step = ''; S.p1Pending = null;
      showP1Error(err);
      paintP1(); paintP1Form();
      if (err && (err.code === 'E_NEED_ROOT' || err.code === 'E_UNSUPPORTED')) loadP1Status();
    });
  }

  // ---- 命中分析（Top 来源 IP / Top 命中规则 + 一键封禁）----
  // 图表口径（G-32）：这里只用静态 CSS 条，不引入图表库、不建实例、无定时器；
  // 每个条同时给出数值文本与 title（hover/tap 可读），单位「次」写在值里。
  var HIT_RANGES = [
    { v: '1h', label: '最近 1 小时' }, { v: '24h', label: '最近 24 小时' }, { v: '7d', label: '最近 7 天' }
  ];
  function loadHits() {
    if (!S.hitHost) return;
    S.hitLoaded = false; S.hitError = ''; S.hitMsg = ''; paintHits();
    invoke('waf.logs', { limit: 200, since: S.hitSince }).then(function (data) {
      if (S.destroyed) return;
      S.hitLogs = (data && data.entries) || [];
      S.hitLoaded = true; paintHits();
    }, function (err) {
      if (S.destroyed) return;
      S.hitError = failureText(err, '读取命中记录'); S.hitLoaded = true; paintHits();
    });
  }
  function aggregateHits(entries) {
    var ips = {}, rules = {};
    (entries || []).forEach(function (entry) {
      var blocked = entry && entry.action === 'blocked';
      var ip = String((entry && entry.ip) || '').trim();
      if (ip) {
        if (!ips[ip]) ips[ip] = { ip: ip, count: 0, blocked: 0, last: '' };
        ips[ip].count++; if (blocked) ips[ip].blocked++;
        if (!ips[ip].last && entry.time) ips[ip].last = entry.time;
      }
      var rule = String((entry && entry.rule_id) || '').trim() || '（未标注规则）';
      if (!rules[rule]) rules[rule] = { id: rule, count: 0, blocked: 0 };
      rules[rule].count++; if (blocked) rules[rule].blocked++;
    });
    var ipList = [], ruleList = [];
    for (var k in ips) if (Object.prototype.hasOwnProperty.call(ips, k)) ipList.push(ips[k]);
    for (var r in rules) if (Object.prototype.hasOwnProperty.call(rules, r)) ruleList.push(rules[r]);
    ipList.sort(function (a, b) { return b.count - a.count || (a.ip < b.ip ? -1 : 1); });
    ruleList.sort(function (a, b) { return b.count - a.count || (a.id < b.id ? -1 : 1); });
    return { ips: ipList, rules: ruleList };
  }
  // hitBar 返回 { row, line }：line 是「进度条 + 操作按钮」那一行，调用方可往里放按钮。
  function hitBar(label, count, max, detail) {
    var row = el('div', 'waf-hit-row');
    var head = add(row, el('div', 'waf-hit-head'));
    add(head, el('span', 'waf-hit-label', label));
    add(head, el('span', 'waf-hit-value', count + ' 次'));
    var line = add(row, el('div', 'waf-hit-line'));
    var track = add(line, el('div', 'waf-hit-track'));
    var bar = add(track, el('span', 'waf-hit-bar'));
    bar.style.width = (max > 0 ? Math.max(2, Math.round(count / max * 100)) : 0) + '%';
    bar.title = label + '：命中 ' + count + ' 次' + (detail ? '（' + detail + '）' : '');
    if (detail) add(row, el('span', 'waf-hit-detail', detail));
    return { row: row, line: line };
  }
  function isBanned(ip) {
    for (var i = 0; i < S.bans.length; i++) if (S.bans[i] && S.bans[i].ip === ip) return true;
    return false;
  }
  function banFromHit(ip, btn) {
    if (!S.canWrite || S.busy) return;
    S.busy = true; if (btn) { btn.disabled = true; btn.textContent = '封禁中…'; }
    S.hitMsg = '正在把 ' + ip + ' 加入封禁名单（1 天）…'; S.hitTone = ''; paintHits();
    invoke('waf.ban', { ip: ip, ttl_s: 86400, reason: '命中分析：一键封禁' }).then(function (data) {
      if (S.destroyed) return;
      S.busy = false;
      if (data && data.banned) {
        S.hitMsg = '已封禁 ' + (data.ip || ip) + '（' + setText(data.set) + '，1 天后自动解封；封禁名单里可手动解封）。';
        S.hitTone = 'ok'; loadBans(); loadHits();
      } else {
        S.hitMsg = '没有确认到封禁结果' + (data && data.hint ? '：' + data.hint : '（请刷新封禁名单核对）');
        S.hitTone = 'fail'; paintHits();
      }
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false;
      S.hitMsg = failureText(err, '一键封禁'); S.hitTone = 'fail';
      if (err && err.code === 'E_NEED_ROOT') setLocked(true);
      paintHits();
    });
  }
  function paintHits() {
    if (S.notInstalled) { if (S.hitHost) S.hitHost.textContent = ''; return; }
    if (!S.hitHost) return;
    S.hitHost.textContent = '';
    if (S.hitMeta) S.hitMeta.textContent = S.hitLoaded ? (S.hitLogs.length + ' 条记录') : '';
    if (S.hitMsg) {
      add(S.hitHost, el('div', 'waf-msg' + (S.hitTone === 'fail' ? ' is-fail' : (S.hitTone === 'ok' ? ' is-ok' : '')), S.hitMsg));
    }
    if (S.hitError) { S.hitHost.appendChild(notice(S.hitError, 'fail')); return; }
    if (!S.hitLoaded) { add(S.hitHost, el('div', 'waf-loading', '正在统计命中记录…')); return; }
    var agg = aggregateHits(S.hitLogs);
    var blocked = 0;
    S.hitLogs.forEach(function (entry) { if (entry && entry.action === 'blocked') blocked++; });
    var summary = add(S.hitHost, el('div', 'waf-hit-summary'));
    [
      ['记录数', S.hitLogs.length + ' 条'],
      ['已拦截', blocked + ' 条'],
      ['仅记录', (S.hitLogs.length - blocked) + ' 条'],
      ['独立来源 IP', agg.ips.length + ' 个']
    ].forEach(function (item) {
      var cell = add(summary, el('div', 'waf-cell'));
      add(cell, el('span', 'waf-cell-label', item[0]));
      add(cell, el('span', 'waf-cell-value', item[1]));
    });
    if (!S.hitLogs.length) {
      var sev = S.logSources.filter(function (s) { return s.existing !== false && s.exists !== false; });
      var text = sev.length
        ? '这个时间范围内没有命中记录：可以换个时间范围，或确认引擎的审计日志已开启（SecAuditEngine RelevantOnly）。'
        : '没有可统计的引擎日志：装好 ModSecurity / Naxsi 并启用审计日志后，这里会按来源 IP 与命中规则聚合。' +
          'kore 自有的 nft 防护是网络层丢包，只记计数器——命中包数在上方「防护规则」表里看。';
      S.hitHost.appendChild(emptyBlock(text));
      return;
    }
    var topIps = agg.ips.slice(0, 8), topRules = agg.rules.slice(0, 8);
    var maxIp = topIps.length ? topIps[0].count : 1;
    var maxRule = topRules.length ? topRules[0].count : 1;

    var ipsPanel = add(S.hitHost, el('div', 'waf-hit-block'));
    add(ipsPanel, el('div', 'waf-hit-title', 'Top 来源 IP'));
    topIps.forEach(function (item) {
      var bar = hitBar(item.ip, item.count, maxIp,
        '拦截 ' + item.blocked + ' 次 · 仅记录 ' + (item.count - item.blocked) + ' 次' + (item.last ? ' · 最近 ' + item.last : ''));
      var ops = add(bar.line, el('span', 'waf-hit-ops'));
      if (isBanned(item.ip)) {
        add(ops, el('span', 'chip chip-na', '已在封禁名单'));
      } else {
        var btn = add(ops, el('button', 'btn btn-ghost waf-hit-ban', '一键封禁 1 天'));
        btn.type = 'button';
        btn.disabled = !S.canWrite || S.busy;
        btn.title = S.canWrite ? '把这个来源 IP 写进 kore 自有 nft 封禁集合（1 天后自动解封）'
          : '需要 root 提权通道（见状态卡）';
        on(btn, function () { banFromHit(item.ip, btn); });
      }
      ipsPanel.appendChild(bar.row);
    });

    var rulesPanel = add(S.hitHost, el('div', 'waf-hit-block'));
    add(rulesPanel, el('div', 'waf-hit-title', 'Top 命中规则'));
    topRules.forEach(function (item) {
      rulesPanel.appendChild(hitBar(item.id, item.count, maxRule, '拦截 ' + item.blocked + ' 次').row);
    });
    add(S.hitHost, el('p', 'field-hint',
      '统计来自引擎审计日志；kore 自有 nft 规则（封禁 / 限速 / 并发）只记计数器，其命中在「防护规则」表的「命中包数」列。' +
      '「一键封禁」写进 kore 自有的 nft 封禁集合，不改宿主已有防火墙；封禁会与「封禁名单」面板同一份数据。'));
  }

  // ---- 防护规则（内置只可启停；自定义可增删启停）----
  // 后端契约（waf 0.4.1+）：waf.rules 额外返回 chain[]（name/expr/action/enabled/builtin/handle）；
  // rule.add 只收 {name, expr, action}，expr 必须命中受控匹配器白名单（不接受自由 nft 语法）；
  // rule.remove 对内置规则一律 E_INVALID（只能 rule.toggle enabled=false）。
  var MATCHERS = [
    { v: 'ip saddr', label: '来源 IPv4（ip saddr）', hint: 'IPv4 或网段，如 203.0.113.7 / 203.0.113.0/24', need: true },
    { v: 'ip6 saddr', label: '来源 IPv6（ip6 saddr）', hint: 'IPv6 或网段，如 2001:db8::1 / 2001:db8::/32', need: true },
    { v: 'tcp dport', label: 'TCP 端口（tcp dport）', hint: '端口或逗号列表，如 22 或 80,443', need: true },
    { v: 'udp dport', label: 'UDP 端口（udp dport）', hint: '端口或逗号列表，如 53 或 53,123', need: true },
    { v: 'ct state', label: '连接状态（ct state）', hint: 'new / established / related / invalid，可逗号组合', need: true },
    { v: 'tcp flags syn', label: 'SYN 扫描（tcp flags syn）', hint: '这个匹配器不需要值', need: false }
  ];
  // 规则模板：把「用户想干什么」放在前面，匹配器/动作由模板带出（预设优先，仍可改）。
  var RULE_PRESETS = [
    { id: 'ip-block', label: '封禁来源 IP（黑名单）', matcher: 'ip saddr', action: 'drop', hint: '203.0.113.7 或 203.0.113.0/24' },
    { id: 'port-block', label: '限制端口', matcher: 'tcp dport', action: 'drop', hint: '22 或 8080' },
    { id: 'invalid-drop', label: '丢弃畸形连接', matcher: 'ct state', action: 'drop', value: 'invalid' },
    { id: 'ip-allow', label: '放行办公 IP（白名单）', matcher: 'ip saddr', action: 'accept', hint: '198.51.100.7' }
  ];
  function applyPreset(preset) {
    if (!S.mMatcher || !S.mAction || !S.mValue) return;
    S.mMatcher.value = preset.matcher;
    S.mAction.value = preset.action;
    var def = matcherDef(preset.matcher);
    S.mValue.disabled = !def.need;
    S.mValue.placeholder = preset.hint || def.hint;
    S.mValue.value = preset.value || '';
    if (def.need && !preset.value) S.mValue.focus();
  }
  function matcherDef(v) {
    for (var i = 0; i < MATCHERS.length; i++) if (MATCHERS[i].v === v) return MATCHERS[i];
    return MATCHERS[0];
  }
  function ruleFailure(err, verb) {
    var msg = (err && err.message) || '';
    if (err && err.code === 'E_UNSUPPORTED' && /匹配器|白名单|不受控|expr/i.test(msg)) {
      return '这个匹配条件暂不支持：' + msg + '。可用的是：ip saddr / ip6 saddr / tcp dport / udp dport / ct state / tcp flags syn。';
    }
    if (/内置/.test(msg)) return '内置规则只能停用不能删除（用「停用」按钮）。';
    return failureText(err, verb);
  }
  function toggleRule(name, enabled, btn) {
    if (S.rBusy) return;
    S.rBusy = true; if (btn) btn.disabled = true;
    S.rMsg = (enabled ? '正在启用 ' : '正在停用 ') + name + '…'; S.rTone = ''; paintRuleMsg();
    invoke('waf.rule.toggle', { name: name, enabled: enabled }).then(function (d) {
      if (S.destroyed) return;
      S.rBusy = false;
      S.rMsg = (enabled ? '已启用 ' : '已停用 ') + name + (d && d.verified ? '（已回读确认）' : '（未回读确认，请刷新核对）');
      S.rTone = d && d.verified ? 'ok' : 'warn';
      paintRuleMsg(); loadRules(); loadStatus();
    }, function (err) {
      if (S.destroyed) return;
      S.rBusy = false; S.rMsg = ruleFailure(err, enabled ? '启用' : '停用'); S.rTone = 'fail';
      paintRuleMsg(); paintRules();
    });
  }
  function removeRule(name, btn) {
    if (S.rBusy) return;
    S.rBusy = true; if (btn) btn.disabled = true;
    S.rMsg = '正在删除 ' + name + '…'; S.rTone = ''; paintRuleMsg();
    invoke('waf.rule.remove', { name: name }).then(function (d) {
      if (S.destroyed) return;
      S.rBusy = false;
      S.rMsg = '已删除 ' + name + (d && d.verified ? '（已回读确认）' : '');
      S.rTone = 'ok'; paintRuleMsg(); loadRules();
    }, function (err) {
      if (S.destroyed) return;
      S.rBusy = false; S.rMsg = ruleFailure(err, '删除'); S.rTone = 'fail';
      paintRuleMsg(); paintRules();
    });
  }
  function submitRule() {
    if (S.rBusy || S.locked) return;
    var name = (S.mName.value || '').trim();
    var def = matcherDef(S.mMatcher.value);
    var value = (S.mValue.value || '').trim();
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(name)) {
      S.rMsg = '规则名要小写字母开头，只用小写字母、数字和连字符（2–31 位），例如 allow-office'; S.rTone = 'fail';
      paintRuleMsg(); S.mName.focus(); return;
    }
    if (def.need && !value) { S.rMsg = '请填「' + def.label + '」的值：' + def.hint; S.rTone = 'fail'; paintRuleMsg(); S.mValue.focus(); return; }
    var expr = def.need ? (def.v + ' ' + value) : def.v;
    var action = S.mAction.value;
    S.rBusy = true; S.mBtn.disabled = true;
    S.rMsg = '正在新增规则 ' + name + '…'; S.rTone = ''; paintRuleMsg();
    invoke('waf.rule.add', { name: name, expr: expr, action: action }).then(function (d) {
      if (S.destroyed) return;
      S.rBusy = false; S.mBtn.disabled = false;
      if (d && d.verified) {
        S.rMsg = '已新增规则 ' + name + '（' + expr + ' → ' + action + '），已回读确认。';
        S.rTone = 'ok'; S.mName.value = ''; S.mValue.value = '';
      } else {
        S.rMsg = '规则已提交，但没有通过回读校验' + (d && d.hint ? '：' + d.hint : '（请刷新核对）');
        S.rTone = 'warn';
      }
      paintRuleMsg(); loadRules(); loadStatus();
    }, function (err) {
      if (S.destroyed) return;
      S.rBusy = false; S.mBtn.disabled = false;
      S.rMsg = ruleFailure(err, '新增规则'); S.rTone = 'fail';
      paintRuleMsg(); paintRules();
    });
  }
  function paintRuleMsg() {
    if (!S.rMsgHost) return;
    S.rMsgHost.textContent = S.rMsg || '';
    S.rMsgHost.className = 'waf-msg' + (S.rTone === 'fail' ? ' is-fail' : (S.rTone === 'ok' ? ' is-ok' : ''));
  }
  function paintRules() {
    if (S.notInstalled) { if (S.rulesHost) S.rulesHost.textContent = ''; return; }
    if (!S.rulesHost) return;
    S.rulesHost.textContent = '';
    S.rulesMeta.textContent = S.rulesLoaded ? (S.chain.length ? (S.chain.length + ' 条（' + S.chain.filter(function (r) { return r.builtin; }).length + ' 内置）') : (S.rulesCount + ' 条规则')) : '';
    if (S.rulesError) { S.rulesHost.appendChild(notice('规则读取失败：' + S.rulesError, 'fail')); return; }
    if (!S.rulesLoaded) { add(S.rulesHost, el('div', 'waf-loading', '正在读取规则…')); return; }
    if (S.rulesErrorText) S.rulesHost.appendChild(notice(S.rulesErrorText, 'fail'));
    if (S.chain.length) {
      var wrap = add(S.rulesHost, el('div', 'plugin-table-wrap'));
      var table = add(wrap, el('table', 'plugin-table waf-table'));
      var htr = add(add(table, el('thead')), el('tr'));
      ['规则名', '匹配条件', '动作', '类型', '状态', '操作'].forEach(function (t) { add(htr, el('th', null, t)); });
      var tbody = add(table, el('tbody'));
      S.chain.forEach(function (r) {
        var tr = add(tbody, el('tr'));
        add(tr, el('td', 'waf-rule-text', r.name || '—')).setAttribute('data-label', '规则名');
        add(tr, el('td', 'waf-rule-text', r.expr || '—')).setAttribute('data-label', '匹配条件');
        add(tr, el('td', null, r.action === 'drop' ? '拦截' : (r.action === 'accept' ? '放行' : (r.action || '—')))).setAttribute('data-label', '动作');
        var typeTd = add(tr, el('td', null)); typeTd.setAttribute('data-label', '类型');
        typeTd.appendChild(chip(r.builtin ? 'na' : 'ok', r.builtin ? '内置' : '自定义'));
        add(tr, el('td', null, r.enabled === false ? '已停用' : '启用中')).setAttribute('data-label', '状态');
        var ops = add(tr, el('td', 'waf-ops cell-ops')); ops.setAttribute('data-label', '操作');
        var tb = add(ops, el('button', 'btn btn-ghost', r.enabled === false ? '启用' : '停用')); tb.type = 'button';
        tb.disabled = S.rBusy || S.locked;
        if (S.locked) tb.title = '需要 root 提权通道（见状态卡）';
        on(tb, function () { toggleRule(r.name, r.enabled === false, tb); });
        var db = add(ops, el('button', 'btn waf-danger', '删除')); db.type = 'button';
        db.disabled = !!r.builtin || S.rBusy || S.locked;
        db.title = r.builtin ? '内置规则只能停用不能删除' : (S.locked ? '需要 root 提权通道（见状态卡）' : '删除这条自定义规则');
        on(db, function () { removeRule(r.name, db); });
      });
      add(S.rulesHost, el('p', 'field-hint', '内置规则是基础防护（封禁名单 / SYN 限速 / 并发上限），只能停用不能删除；自定义规则可删可启停。'));
      return;
    }
    if (!S.rules.length) {
      S.rulesHost.appendChild(emptyBlock('当前没有装载任何规则。切到「只记录不拦截」或「直接拦截」后会装载 4 条内置基础规则。'));
      return;
    }
    var scroll2 = add(S.rulesHost, el('div', 'waf-table-wrap'));
    var t2 = add(scroll2, el('table', 'waf-table'));
    var h2 = add(add(t2, el('thead')), el('tr'));
    ['#', '规则内容', '动作', '命中包数', '字节数'].forEach(function (t) { add(h2, el('th', null, t)); });
    var b2 = add(t2, el('tbody'));
    S.rules.forEach(function (rule) {
      var tr = add(b2, el('tr'));
      add(tr, el('td', 'waf-num', '#' + (rule.handle || '?'))).setAttribute('data-label', '序号');
      var ruleCell = add(tr, el('td', 'waf-rule-text'));
      ruleCell.setAttribute('data-label', '规则内容');
      add(ruleCell, el('div', null, rulePurpose(rule.summary)));
      add(ruleCell, el('code', 'waf-rule-raw', rule.summary || ''));
      add(tr, el('td', null, rule.verdict === 'drop' ? '拦截' : (rule.verdict === 'accept' ? '放行' : '只记录'))).setAttribute('data-label', '动作');
      add(tr, el('td', 'waf-num', String(Number(rule.packets) || 0))).setAttribute('data-label', '命中包数');
      add(tr, el('td', 'waf-num', fmtBytes(rule.bytes))).setAttribute('data-label', '字节数');
    });
  }

  // ---- 拦截日志（引擎平面，只读）----
  function paintLogs() {
    if (S.notInstalled) { if (S.logsHost) S.logsHost.textContent = ''; return; }
    if (!S.logsHost) return;
    S.logsHost.textContent = '';
    if (S.logsError) { S.logsHost.appendChild(notice('日志读取失败：' + S.logsError, 'fail')); return; }
    if (!S.logsLoaded) { add(S.logsHost, el('div', 'waf-loading', '正在读取拦截日志…')); return; }
    if (!S.logs.length) {
      var sources = S.logSources.filter(function (s) { return s.existing !== false && s.exists !== false; });
      var text = sources.length
        ? '最近没有拦截记录（已扫描 ' + sources.length + ' 个日志文件）。'
        : '没有可读的引擎日志：装好 ModSecurity / Naxsi 后这里会显示拦截记录。';
      S.logsHost.appendChild(emptyBlock(text));
      return;
    }
    var scroll = add(S.logsHost, el('div', 'waf-table-wrap'));
    var table = add(scroll, el('table', 'waf-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    ['时间', '来源 IP', '请求路径', '命中规则', '结果'].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    S.logs.forEach(function (entry) {
      var tr = add(tbody, el('tr'));
      add(tr, el('td', 'waf-num', entry.time || '—')).setAttribute('data-label', '时间');
      add(tr, el('td', 'waf-num', entry.ip || '—')).setAttribute('data-label', '来源 IP');
      add(tr, el('td', 'waf-rule-text', entry.uri || '—')).setAttribute('data-label', '请求路径');
      add(tr, el('td', 'waf-num', entry.rule_id || '—')).setAttribute('data-label', '命中规则');
      add(tr, el('td', null, entry.action === 'blocked' ? '已拦截' : '仅记录')).setAttribute('data-label', '结果');
    });
  }

  // ---- 表单可用性 ----
  function setLocked(locked) {
    S.locked = !!locked;
    [S.ipInput, S.ttlSel, S.reasonInput].forEach(function (n) { if (n) n.disabled = S.locked || S.busy; });
    if (S.banBtn) S.banBtn.disabled = S.locked || S.busy;
    if (S.banHint) {
      S.banHint.textContent = S.locked
        ? '当前没有可用的提权通道：表单已禁用，仍可查看状态与名单。按状态卡片里的说明重启 kored 后即可编辑。'
        : '封禁写进 kore 自有的 nft 集合，不影响宿主已有防火墙规则；永久封禁需手动解封。';
    }
    if (S.logsRefresh) S.logsRefresh.disabled = false;
    if (S.mBtn) S.mBtn.disabled = S.locked || S.rBusy;
    if (S.ruleHint) {
      S.ruleHint.textContent = S.locked
        ? '规则增删/启停需要 root 提权通道；当前没有，表单已禁用。按状态卡片里的说明启动 kored 后即可编辑。'
        : '后端只接受上面 6 种匹配器，值不合法会被拒绝；提交后会回读 nft 链确认生效。';
    }
    [S.mName, S.mMatcher, S.mValue, S.mAction].forEach(function (n) { if (n) n.disabled = S.locked || S.rBusy; });
    // 解锁后必须重画模式/等级/命中按钮：它们的 disabled 由各自 paint 读 S.locked 决定，
    // 只改 S.locked 不重画会留下「按钮一直灰着」的死状态（真机截图抓到）。
    if (S.modeHost) paintModes();
    if (S.levelHost) paintLevel();
    if (S.hitHost && S.hitLoaded) paintHits();
  }

  // ---- 数据加载 ----
  function loadStatus() {
    S.statusError = ''; S.statusCode = ''; S.statusHint = ''; paintStatus();
    invoke('waf.status', {}).then(function (data) {
      if (S.destroyed) return; S.status = data; paintStatus();
    }, function (err) {
      if (S.destroyed) return;
      S.statusError = err.message; S.statusCode = err.code || ''; S.statusHint = err.hint || '';
      paintStatus();
    });
  }
  function loadBans() {
    S.bansLoaded = false; S.bansError = ''; S.bansCode = ''; S.bansHint = ''; paintBans();
    invoke('waf.bans', {}).then(function (data) {
      if (S.destroyed) return;
      S.bans = (data && data.bans) || []; S.bansLoaded = true; paintBans();
    }, function (err) {
      if (S.destroyed) return;
      S.bansError = err.message; S.bansCode = err.code || ''; S.bansHint = err.hint || ''; S.bansLoaded = true; paintBans();
    });
  }
  function loadRules() {
    S.rulesLoaded = false; S.rulesError = ''; paintRules();
    invoke('waf.rules', {}).then(function (data) {
      if (S.destroyed) return;
      var nft = (data && data.nft) || {};
      S.rules = nft.rules || []; S.rulesCount = Number(nft.rules_count) || S.rules.length;
      S.chain = (data && data.chain) || [];
      S.rulesLoaded = true; paintRules();
    }, function (err) {
      if (S.destroyed) return;
      S.rulesError = err.message; S.rulesLoaded = true; paintRules();
    });
  }
  function loadLogs() {
    S.logsLoaded = false; S.logsError = ''; paintLogs();
    invoke('waf.logs', { limit: 20 }).then(function (data) {
      if (S.destroyed) return;
      S.logs = (data && data.entries) || []; S.logSources = (data && data.sources) || [];
      S.logsLoaded = true; paintLogs();
    }, function (err) {
      if (S.destroyed) return;
      S.logsError = err.message; S.logsLoaded = true; paintLogs();
    });
  }
  function refreshAll() { loadStatus(); loadBans(); loadRules(); loadLogs(); loadHits(); loadL7Status(); loadP1Status(); }

  function injectCSS() {
    if (document.getElementById('kore-waf-css')) return;
    var css = [
      '.waf-status{padding:0 var(--kore-space-4) var(--kore-space-4);}',
      '.waf-loading{padding:var(--kore-space-3) 0;color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-status-top{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);padding-top:var(--kore-space-3);}',
      '.waf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--kore-space-2);padding-top:var(--kore-space-3);}',
      '.waf-cell{display:flex;flex-direction:column;gap:2px;min-width:0;padding:var(--kore-space-2) var(--kore-space-3);border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-control);}',
      '.waf-cell-label{color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-cell-value{font-size:var(--kore-font-14);word-break:break-word;}',
      '.waf-callout{margin-top:var(--kore-space-3);padding:var(--kore-space-3);border-radius:var(--kore-radius-control);}',
      '.waf-callout-warn{color:var(--kore-text-1);background:var(--kore-warning-bg);border:1px solid var(--kore-warning);border-left:3px solid var(--kore-warning);}',
      '.waf-callout-title{margin-bottom:var(--kore-space-1);color:var(--kore-warning);font-weight:600;font-size:var(--kore-font-13);}',
      '.waf-callout-text{margin:0 0 var(--kore-space-1);color:var(--kore-text-2);font-size:var(--kore-font-13);word-break:break-word;}',
      '.waf-details{margin-top:var(--kore-space-2);color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-details summary{cursor:pointer;}',
      '.waf-details pre{margin:var(--kore-space-2) 0 0;overflow:auto;white-space:pre-wrap;word-break:break-all;color:var(--kore-text-2);}',
      '.waf-cmd{margin:var(--kore-space-1) 0;padding:var(--kore-space-2) var(--kore-space-3);overflow-x:auto;color:var(--kore-term-cyan);background:var(--kore-bg-0);border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-control);white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--kore-font-12);}',
      '.waf-link{color:var(--kore-info);}',
      '.waf-modes{display:flex;flex-wrap:wrap;gap:var(--kore-space-2);padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-mode{display:flex;flex-direction:column;gap:2px;flex:1 1 200px;min-height:var(--kore-touch);padding:var(--kore-space-2) var(--kore-space-3);text-align:left;color:var(--kore-text-1);background:var(--kore-bg-0);border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control);cursor:pointer;}',
      '.waf-mode[aria-pressed="true"]{border-color:var(--kore-info);background:var(--kore-bg-2);}',
      '.waf-mode:disabled{cursor:not-allowed;opacity:.6;}',
      '.waf-mode-title{font-weight:600;font-size:var(--kore-font-13);}',
      '.waf-mode-desc{color:var(--kore-text-3);font-size:var(--kore-font-12);line-height:1.5;}',
      '.waf-mode-tip{padding:0 var(--kore-space-4) var(--kore-space-3);color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-confirm{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);margin:0 var(--kore-space-4) var(--kore-space-3);padding:var(--kore-space-3);background:var(--kore-warning-bg);border:1px solid var(--kore-warning);border-radius:var(--kore-radius-control);font-size:var(--kore-font-12);}',
      '.waf-confirm span{flex:1 1 220px;color:var(--kore-text-2);}',
      '.waf-table-wrap{overflow-x:auto;}',
      '.waf-table{width:100%;border-collapse:collapse;font-size:var(--kore-font-13);}',
      '.waf-table thead th{text-align:left;padding:var(--kore-space-2) var(--kore-space-3);color:var(--kore-text-2);font-size:var(--kore-font-12);font-weight:400;border-bottom:1px solid var(--kore-border-2);white-space:nowrap;}',
      '.waf-table tbody tr + tr{border-top:1px solid var(--kore-border-2);}',
      '.waf-table td{padding:var(--kore-space-2) var(--kore-space-3);vertical-align:middle;word-break:break-word;}',
      '.waf-num{font-variant-numeric:tabular-nums;white-space:nowrap;}',
      '.waf-rule-text{font-size:var(--kore-font-13);word-break:break-word;}',
      '.waf-rule-raw{display:block;margin-top:2px;color:var(--kore-text-3);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--kore-font-12);word-break:break-all;}',
      '.waf-ops{display:flex;flex-wrap:wrap;gap:var(--kore-space-2);}',
      '.waf-danger{color:var(--kore-danger);border-color:var(--kore-danger);}',
      // P2 danger 治理：解封=从封禁集合移除（可逆，可再次封禁）→ 中性灰；关闭防护仍红（高风险语境）。
      '.waf-unban{color:var(--kore-text-2);border-color:var(--kore-border-1);}',
      '.waf-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--kore-space-3);padding:0 var(--kore-space-4) var(--kore-space-4);}',
      '.waf-form-ops{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);}',
      '.waf-msg{min-height:18px;color:var(--kore-text-3);font-size:var(--kore-font-12);word-break:break-word;}',
      '.waf-msg.is-fail{color:var(--kore-danger);}',
      '.waf-msg.is-ok{color:var(--kore-success);}',
      '.waf-empty{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);padding:var(--kore-space-4);color:var(--kore-text-3);font-size:var(--kore-font-13);}',
      '.waf-level-host{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-levels{display:flex;flex-wrap:wrap;gap:var(--kore-space-2);}',
      '.waf-level{display:flex;flex-direction:column;gap:2px;flex:1 1 220px;min-height:var(--kore-touch);padding:var(--kore-space-2) var(--kore-space-3);text-align:left;color:var(--kore-text-1);background:var(--kore-bg-0);border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control);cursor:pointer;}',
      '.waf-level[aria-pressed="true"]{border-color:var(--kore-info);background:var(--kore-bg-2);}',
      '.waf-level:disabled{cursor:not-allowed;opacity:.6;}',
      '.waf-level-title{font-weight:600;font-size:var(--kore-font-13);}',
      '.waf-level-desc{color:var(--kore-text-3);font-size:var(--kore-font-12);line-height:1.5;}',
      '.waf-l7-status{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-l7-path{margin:0 0 var(--kore-space-1);color:var(--kore-text-3);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--kore-font-12);word-break:break-all;}',
      '.waf-l7-hint{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-l7-result{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-l7-result:empty{display:none;}',
      '.waf-l7-confirm:empty{display:none;}',
      // 流量规则 P1：说明块 / 状态 / 表单 / 三字段结果 / 二次确认。
      '.waf-callout-info{color:var(--kore-text-1);background:var(--kore-bg-2);border:1px solid var(--kore-border-1);border-left:3px solid var(--kore-info);}',
      '.waf-callout-info .waf-callout-title{color:var(--kore-info);}',
      '.waf-p1-note{margin:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-p1-status{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-p1-summary{margin:var(--kore-space-2) 0 0;color:var(--kore-text-2);font-size:var(--kore-font-13);}',
      '.waf-p1-path{margin:0 0 var(--kore-space-1);color:var(--kore-text-3);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--kore-font-12);word-break:break-all;}',
      '.waf-p1-form{grid-template-columns:1fr;}',
      '.waf-p1-field-full{grid-column:1/-1;}',
      '.waf-p1-textarea{min-height:96px;padding:var(--kore-space-2) var(--kore-space-3);overflow:auto;resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--kore-font-13);line-height:1.6;}',
      '.waf-p1-check{display:flex;align-items:center;gap:var(--kore-space-2);grid-column:1/-1;min-height:var(--kore-touch);color:var(--kore-text-1);font-size:var(--kore-font-13);}',
      '.waf-p1-check input{flex:0 0 auto;width:20px;height:20px;accent-color:var(--kore-info);}',
      '.waf-p1-hint{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-p1-confirm:empty{display:none;}',
      '.waf-p1-result-host{padding:0 var(--kore-space-4) var(--kore-space-3);}',
      '.waf-p1-result-host:empty{display:none;}',
      '.waf-p1-result .notice{margin-bottom:var(--kore-space-2);}',
      '.waf-p1-fields-title{margin:var(--kore-space-2) 0 0;color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-p1-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--kore-space-2);margin-top:var(--kore-space-2);}',
      '.waf-p1-field{display:flex;flex-direction:column;gap:2px;min-width:0;padding:var(--kore-space-2) var(--kore-space-3);border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-control);}',
      '.waf-p1-field-label{color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-p1-field-value{font-size:var(--kore-font-14);font-variant-numeric:tabular-nums;}',
      '.waf-hits{display:flex;flex-direction:column;gap:var(--kore-space-3);padding:0 var(--kore-space-4) var(--kore-space-4);}',
      '.waf-hit-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--kore-space-2);}',
      '.waf-hit-block{display:flex;flex-direction:column;gap:var(--kore-space-2);}',
      '.waf-hit-title{color:var(--kore-text-2);font-weight:600;font-size:var(--kore-font-13);}',
      '.waf-hit-row{display:flex;flex-direction:column;gap:2px;min-width:0;}',
      '.waf-hit-head{display:flex;justify-content:space-between;gap:var(--kore-space-2);font-size:var(--kore-font-12);}',
      '.waf-hit-label{color:var(--kore-text-2);word-break:break-all;}',
      '.waf-hit-value{font-variant-numeric:tabular-nums;white-space:nowrap;}',
      '.waf-hit-line{display:flex;align-items:center;gap:var(--kore-space-2);}',
      '.waf-hit-track{flex:1 1 auto;height:6px;overflow:hidden;background:var(--kore-bg-2);border-radius:3px;}',
      '.waf-hit-bar{display:block;height:100%;background:var(--kore-info);border-radius:3px;}',
      '.waf-hit-ops{flex:0 0 auto;display:flex;gap:var(--kore-space-1);}',
      '.waf-hit-detail{color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-hit-ban{min-height:32px;padding:var(--kore-space-1) var(--kore-space-2);font-size:var(--kore-font-12);}',
      '.waf-hit-range{min-height:32px;padding:var(--kore-space-1) var(--kore-space-2);font-size:var(--kore-font-12);}',
      '.waf-empty span{flex:1 1 260px;}',
      '@media (max-width:639px){',
      '.waf-grid{grid-template-columns:1fr;}',
      '.waf-form{grid-template-columns:1fr;}',
      '.waf-mode{flex:1 1 100%;}',
      '.waf-level{flex:1 1 100%;}',
      '.waf-hit-summary{grid-template-columns:repeat(2,minmax(0,1fr));}',
      '.waf-hit-ban{min-height:44px;}',
      '.waf-l7-form .btn{min-height:var(--kore-touch);}',
      '.waf-p1-form .btn{min-height:var(--kore-touch);}',
      '.waf-p1-textarea{min-height:120px;font-size:16px;}',
      '.waf-p1-fields{grid-template-columns:1fr;}',
      '.waf-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);}',
      '.waf-table,.waf-table tbody,.waf-table tr,.waf-table td{display:block;width:100%;}',
      '.waf-table tr{padding:var(--kore-space-2) 0 var(--kore-space-3);border-top:1px solid var(--kore-border-2);}',
      '.waf-table td{display:flex;gap:var(--kore-space-3);align-items:center;padding:var(--kore-space-1) var(--kore-space-4);}',
      '.waf-table td::before{content:attr(data-label);flex:0 0 84px;color:var(--kore-text-3);font-size:var(--kore-font-12);}',
      '.waf-table td.waf-ops{flex-wrap:wrap;}',
      '.waf-table td.waf-ops::before{flex:0 0 84px;}',
      '}'
    ].join('\n');
    var style = el('style', null, css); style.id = 'kore-waf-css';
    document.head.appendChild(style);
  }

  function render(container) {
    if (!container) return null;
    S = fresh(); container.textContent = '';
    injectCSS();
    S.root = add(container, el('section', 'waf'));
    var head = add(S.root, el('header', 'view-head'));
    add(head, el('h2', 'view-title', 'Web 应用防火墙'));
    add(head, el('p', 'view-sub',
      '两层防护：引擎层按 URL/参数拦请求（跟随宿主已装的 WAF 引擎），网络层由 kore 自己封 IP、限扫描、限并发。'));

    // ① 状态
    var status = panel('运行状态', '');
    add(S.root, status.panel);
    var sBtns = add(status.meta, el('div', 'actions'));
    var configBtn = add(sBtns, el('button', 'btn btn-ghost', '插件设置')); configBtn.type = 'button';
    on(configBtn, function () {
      if (window.KoreShell && typeof window.KoreShell.openConfig === 'function') {
        window.KoreShell.openConfig(S.root, 'waf', { title: 'WAF 设置', onSaved: refreshAll });
      } else {
        S.notice = '配置面板未加载，请刷新页面后重试'; S.noticeTone = 'fail'; paintStatus();
      }
    });
    var refresh = add(sBtns, el('button', 'btn btn-ghost', '刷新')); refresh.type = 'button';
    on(refresh, refreshAll);
    S.statusHost = add(status.panel, el('div', 'waf-status'));

    // ② 模式
    var modeP = panel('防护模式', '切换后自动回读校验');
    add(S.root, modeP.panel); S.modePanel = modeP.panel;
    S.modeHost = add(modeP.panel, el('div', 'waf-mode-host'));

    // ②b 防护等级（在模式之下：先有模式，等级才有落点）
    var levelP = panel('防护等级', '宽松 / 标准 / 严格');
    add(S.root, levelP.panel); S.levelPanel = levelP.panel;
    S.levelHost = add(levelP.panel, el('div', 'waf-level-host'));

    // ②c CC 限流（nginx HTTP 层）：独立面板；状态 / 表单 / 二次确认 / 结果都在这里。
    var l7p = panel('CC 限流', '按客户端 IP 限速');
    add(S.root, l7p.panel); S.l7Panel = l7p.panel;
    var l7Refresh = add(l7p.meta, el('button', 'btn btn-ghost', '刷新')); l7Refresh.type = 'button';
    on(l7Refresh, loadL7Status);
    S.l7Host = add(l7p.panel, el('div', 'waf-l7-status'));
    S.l7FormHost = add(l7p.panel, el('div', 'waf-form waf-l7-form'));
    S.l7Rate = el('input', 'field-input');
    S.l7Rate.type = 'number'; S.l7Rate.min = '1'; S.l7Rate.max = '1000'; S.l7Rate.step = '1';
    S.l7Rate.value = '10'; S.l7Rate.placeholder = '10';
    S.l7Rate.setAttribute('autocomplete', 'off');
    S.l7Burst = el('input', 'field-input');
    S.l7Burst.type = 'number'; S.l7Burst.min = '1'; S.l7Burst.max = '1000'; S.l7Burst.step = '1';
    S.l7Burst.placeholder = '20（留空表示不加突发）';
    S.l7Burst.setAttribute('autocomplete', 'off');
    S.l7StatusSel = el('select', 'field-input');
    L7_STATUS_OPTIONS.forEach(function (item) {
      var opt = el('option', null, item.label); opt.value = item.v;
      if (item.v === '503') opt.selected = true;
      S.l7StatusSel.appendChild(opt);
    });
    [['每 IP 每秒请求数（必填，1–1000）', S.l7Rate], ['突发额度（可选，1–1000）', S.l7Burst],
      ['超限返回码', S.l7StatusSel]].forEach(function (f) {
      var field = add(S.l7FormHost, el('label', 'field'));
      add(field, el('span', 'field-label', f[0])); add(field, f[1]);
    });
    var l7Ops = add(S.l7FormHost, el('div', 'waf-form-ops'));
    S.l7EnableBtn = add(l7Ops, el('button', 'btn btn-primary', '启用 CC 限流')); S.l7EnableBtn.type = 'button';
    on(S.l7EnableBtn, function () { beginL7('enable'); });
    S.l7DisableBtn = add(l7Ops, el('button', 'btn waf-danger', '关闭 CC 限流')); S.l7DisableBtn.type = 'button';
    S.l7DisableBtn.hidden = true;
    on(S.l7DisableBtn, function () { beginL7('disable'); });
    S.l7Hint = add(l7p.panel, el('p', 'field-hint waf-l7-hint', ''));
    S.l7ConfirmHost = add(l7p.panel, el('div', 'waf-l7-confirm'));
    S.l7ResultHost = add(l7p.panel, el('div', 'waf-l7-result'));
    [S.l7Rate, S.l7Burst].forEach(function (n) {
      n.addEventListener('input', function () { S.l7Touched = true; });
    });
    S.l7StatusSel.addEventListener('change', function () { S.l7Touched = true; });

    // ②d 流量规则（P1）：UA 黑名单 / 目录扫描 / 防盗链；两文件事务 + 四道门。
    // 固定语义说明必须常驻可见：全站按 server 生效、ACME / 健康检查可能误伤。
    var p1p = panel('流量规则（P1）', 'UA 黑名单 / 目录扫描 / 防盗链 · 全站按 server 生效');
    add(S.root, p1p.panel); S.p1Panel = p1p.panel;
    var p1Refresh = add(p1p.meta, el('button', 'btn btn-ghost', '刷新')); p1Refresh.type = 'button';
    on(p1Refresh, loadP1Status);
    var p1Note = add(p1p.panel, el('div', 'waf-callout waf-callout-info waf-p1-note'));
    add(p1Note, el('div', 'waf-callout-title', '生效范围与误伤说明'));
    add(p1Note, el('p', 'waf-callout-text',
      'P1 规则写进 nginx 的 http/server 片段，对 site 插件管理的每个 server{} 生效（全站），不是只对某一个站点；手写 vhost 与不由 site 管理的 server 不在覆盖内。'));
    add(p1Note, el('p', 'waf-callout-text',
      'UA 黑名单只匹配不含空白的产品 token（如 sqlmap、nikto），不支持粘贴整段 UA；目录扫描按 URI 前缀拦截（如 /.git/，命中返回 444）。'));
    add(p1Note, el('p', 'waf-callout-text',
      'ACME 证书验证（HTTP-01）与监控健康检查可能被 UA 黑名单或目录扫描误伤：请把对应 token / 路径从规则里排除，或临时关闭 P1。'));
    S.p1Host = add(p1p.panel, el('div', 'waf-p1-status'));
    S.p1FormHost = add(p1p.panel, el('div', 'waf-form waf-p1-form'));
    S.p1UA = el('textarea', 'field-input waf-p1-textarea waf-p1-ua');
    S.p1UA.rows = 4;
    S.p1UA.placeholder = 'sqlmap\nnikto\nnmap';
    S.p1UA.setAttribute('autocomplete', 'off');
    S.p1UA.setAttribute('spellcheck', 'false');
    var p1UAField = add(S.p1FormHost, el('label', 'field waf-p1-field-full'));
    add(p1UAField, el('span', 'field-label', 'UA 黑名单（每行一个 token，禁空白、单条 ≤128 字节；不支持的整段 UA 会被拒绝）'));
    add(p1UAField, S.p1UA);
    S.p1ScanToggle = el('input', 'waf-p1-scan-toggle');
    S.p1ScanToggle.type = 'checkbox';
    S.p1ScanToggle.checked = false;
    var p1ToggleLabel = add(S.p1FormHost, el('label', 'waf-p1-check'));
    add(p1ToggleLabel, S.p1ScanToggle);
    add(p1ToggleLabel, el('span', null, '启用目录扫描拦截（按 URI 前缀，命中返回 444）'));
    S.p1Scanners = el('textarea', 'field-input waf-p1-textarea waf-p1-scan');
    S.p1Scanners.rows = 3;
    S.p1Scanners.placeholder = '/.git/\n/wp-admin/\n/.svn/';
    S.p1Scanners.setAttribute('autocomplete', 'off');
    S.p1Scanners.setAttribute('spellcheck', 'false');
    var p1ScanField = add(S.p1FormHost, el('label', 'field waf-p1-field-full'));
    add(p1ScanField, el('span', 'field-label', '目录扫描前缀（每行一个，/ 开头且 / 结尾，例：/.git/；只有勾选上面的开关才会随 P1 下发）'));
    add(p1ScanField, S.p1Scanners);
    S.p1Referer = el('textarea', 'field-input waf-p1-textarea waf-p1-referer');
    S.p1Referer.rows = 3;
    S.p1Referer.placeholder = 'example.com\n*.example.com';
    S.p1Referer.setAttribute('autocomplete', 'off');
    S.p1Referer.setAttribute('spellcheck', 'false');
    var p1RefField = add(S.p1FormHost, el('label', 'field waf-p1-field-full'));
    add(p1RefField, el('span', 'field-label', '防盗链允许域名（每行一个，自动去首尾空白并转小写；留空 = 不做防盗链）'));
    add(p1RefField, S.p1Referer);
    var p1Ops = add(S.p1FormHost, el('div', 'waf-form-ops'));
    S.p1EnableBtn = add(p1Ops, el('button', 'btn btn-primary waf-p1-enable', '启用流量规则')); S.p1EnableBtn.type = 'button';
    on(S.p1EnableBtn, function () { beginP1('enable'); });
    S.p1DisableBtn = add(p1Ops, el('button', 'btn waf-danger waf-p1-disable', '关闭流量规则')); S.p1DisableBtn.type = 'button';
    S.p1DisableBtn.hidden = true;
    on(S.p1DisableBtn, function () { beginP1('disable'); });
    S.p1Hint = add(p1p.panel, el('p', 'field-hint waf-p1-hint', ''));
    S.p1ConfirmHost = add(p1p.panel, el('div', 'waf-p1-confirm'));
    S.p1ResultHost = add(p1p.panel, el('div', 'waf-p1-result-host'));
    [S.p1UA, S.p1Scanners, S.p1Referer].forEach(function (n) {
      n.addEventListener('input', function () {
        S.p1Touched = true;
        if (S.p1ResultHost) S.p1ResultHost.textContent = '';
      });
    });
    S.p1ScanToggle.addEventListener('change', function () { S.p1Touched = true; paintP1Form(); });

    // ③ 封禁名单
    var bans = panel('封禁名单', ''); add(S.root, bans.panel); S.bansPanel = bans.panel;
    S.banCount = add(bans.meta, el('span', null, ''));
    S.bansHost = add(bans.panel, el('div', 'waf-bans'));

    // ④ 添加封禁
    var form = panel('添加封禁', '写入 kore 自有 nft 集合');
    add(S.root, form.panel); S.formPanel = form.panel;
    var grid = add(form.panel, el('div', 'waf-form'));
    S.ipInput = el('input', 'field-input'); S.ipInput.type = 'text'; S.ipInput.placeholder = '203.0.113.7 或 203.0.113.0/24';
    S.ipInput.setAttribute('autocomplete', 'off'); S.ipInput.maxLength = 64;
    S.ttlSel = el('select', 'field-input');
    TTL_PRESETS.forEach(function (p) { var o = el('option', null, p.label); o.value = String(p.value); S.ttlSel.appendChild(o); });
    S.reasonInput = el('input', 'field-input'); S.reasonInput.type = 'text';
    S.reasonInput.placeholder = '例如：扫描器 / 暴力破解（可留空）'; S.reasonInput.maxLength = 200;
    [['IP 地址', S.ipInput], ['封禁时长', S.ttlSel], ['原因（可选）', S.reasonInput]].forEach(function (f) {
      var label = add(grid, el('label', 'field'));
      add(label, el('span', 'field-label', f[0])); add(label, f[1]);
    });
    var ops = add(grid, el('div', 'waf-form-ops'));
    S.banBtn = add(ops, el('button', 'btn btn-primary', '封禁这个 IP')); S.banBtn.type = 'button';
    on(S.banBtn, submitBan);
    S.banMsgHost = add(ops, el('span', 'waf-msg', ''));
    S.banHint = add(form.panel, el('p', 'field-hint', ''));

    // ⑤ 规则（只读）
    var rules = panel('防护规则', '内置只可停用；自定义可增删启停'); add(S.root, rules.panel); S.rulesPanel = rules.panel;
    S.rulesMeta = add(rules.meta, el('span', null, ''));
    S.rulesHost = add(rules.panel, el('div', 'waf-rules'));

    // 新增规则：匹配器只给下拉（后端只收白名单表达式），值按匹配器给提示，动作只有 drop/accept。
    var addRule = panel('新增规则', '只支持受控匹配器，不支持自由表达式'); add(S.root, addRule.panel); S.addRulePanel = addRule.panel;
    var rform = add(addRule.panel, el('div', 'waf-form'));
    S.mName = el('input', 'field-input'); S.mName.type = 'text'; S.mName.placeholder = '例如 allow-office';
    S.mName.setAttribute('autocomplete', 'off'); S.mName.maxLength = 31;
    S.mMatcher = el('select', 'field-input');
    MATCHERS.forEach(function (m) { var o = el('option', null, m.label); o.value = m.v; S.mMatcher.appendChild(o); });
    S.mValue = el('input', 'field-input'); S.mValue.type = 'text';
    S.mValue.placeholder = matcherDef('ip saddr').hint; S.mValue.setAttribute('autocomplete', 'off');
    S.mAction = el('select', 'field-input');
    [['drop', '拦截（drop）'], ['accept', '放行（accept）']].forEach(function (a) { var o = el('option', null, a[1]); o.value = a[0]; S.mAction.appendChild(o); });
    var presetSel = el('select', 'field-input');
    RULE_PRESETS.forEach(function (preset) {
      var opt = el('option', null, preset.label); opt.value = preset.id; presetSel.appendChild(opt);
    });
    var pf = add(rform, el('label', 'field'));
    add(pf, el('span', 'field-label', '规则模板')); add(pf, presetSel);
    on(presetSel, function () {
      var picked = null;
      RULE_PRESETS.forEach(function (preset) { if (preset.id === presetSel.value) picked = preset; });
      if (picked) applyPreset(picked);
    }, 'change');
    var nf = add(rform, el('label', 'field')); add(nf, el('span', 'field-label', '规则名')); add(nf, S.mName);
    var mf = add(rform, el('label', 'field')); add(mf, el('span', 'field-label', '匹配条件')); add(mf, S.mMatcher);
    var vf = add(rform, el('label', 'field')); add(vf, el('span', 'field-label', '匹配值')); add(vf, S.mValue);
    var af = add(rform, el('label', 'field')); add(af, el('span', 'field-label', '动作')); add(af, S.mAction);
    var rops = add(rform, el('div', 'waf-form-ops'));
    S.mBtn = add(rops, el('button', 'btn btn-primary', '新增规则')); S.mBtn.type = 'button'; on(S.mBtn, submitRule);
    S.rMsgHost = add(rops, el('span', 'waf-msg', ''));
    S.ruleHint = add(addRule.panel, el('p', 'field-hint', ''));
    add(addRule.panel, el('p', 'field-hint',
      '按 URL 路径 / User-Agent 拦截属于 HTTP 层规则，需要宿主装 ModSecurity / Naxsi 并启用其规则文件——' +
      'kore 只写自己 kore_waf 表里的网络层规则，不改宿主的 nginx / Apache 配置。'));
    on(S.mMatcher, function () {
      var def = matcherDef(S.mMatcher.value);
      S.mValue.placeholder = def.hint;
      S.mValue.disabled = !def.need;
      if (!def.need) S.mValue.value = '';
    }, 'change');

    // ⑤b 命中分析（Top IP / Top 规则 + 一键封禁）
    var hits = panel('命中分析', '引擎审计日志聚合 · 一键封禁可疑 IP');
    add(S.root, hits.panel); S.hitPanel = hits.panel;
    S.hitMeta = add(hits.meta, el('span', null, ''));
    var hitCtl = add(hits.meta, el('div', 'actions'));
    var rangeSel = add(hitCtl, el('select', 'field-input waf-hit-range'));
    HIT_RANGES.forEach(function (item) {
      var opt = el('option', null, item.label); opt.value = item.v;
      if (item.v === S.hitSince) opt.selected = true;
      rangeSel.appendChild(opt);
    });
    on(rangeSel, function () { S.hitSince = rangeSel.value; loadHits(); }, 'change');
    var hitRefresh = add(hitCtl, el('button', 'btn btn-ghost', '刷新')); hitRefresh.type = 'button';
    on(hitRefresh, loadHits);
    S.hitHost = add(hits.panel, el('div', 'waf-hits'));

    // ⑥ 拦截日志
    var logs = panel('最近拦截记录', '引擎平面，只读'); add(S.root, logs.panel); S.logsPanel = logs.panel;
    S.logsRefresh = add(logs.meta, el('button', 'btn btn-ghost', '刷新')); S.logsRefresh.type = 'button';
    on(S.logsRefresh, loadLogs);
    S.logsHost = add(logs.panel, el('div', 'waf-logs'));

    // fail-closed：状态回来前先锁表单，避免"打开就能填、提交才知道没权限"。
    setLocked(true); paintStatus(); paintModes(); paintLevel(); paintL7(); paintP1(); paintBans(); paintRules(); paintHits(); paintLogs();
    refreshAll();
    return { destroy: function () { S.destroyed = true; } };
  }
  window.KoreWaf = { render: render };
})();
