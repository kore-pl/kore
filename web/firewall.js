/* kore 主壳 · 防火墙（web/firewall.js）——零框架 / 零 CDN / 无外链。
   调用形态：POST /api/v1/invoke/firewall/firewall.<action>（插件 id 与业务域名一致）。
   只读：firewall.status / firewall.rules；写：allowPort / denyPort / deleteRule / enable / disable。
   写操作两步走：先 dry_run=true 预览真实 argv，确认后再 dry_run=false 执行；
   available=false（非系统管理员）时真实写按钮禁用，但保留只读状态与可操作降级提示。
   一键启用/停用带 SSH 放行强校验：默认入站非放行且未放行 SSH 端口时，启用前强警告并要求确认，
   防止把自己锁在外面；SSH 保护同时在前端提示与服务端拦截两层生效。
   0.5.0 起补齐产品形态：端口转发（forwardList/Add/Delete，含环检测与目标校验）、
   规则测试（ruleTest，模拟源 IP+端口→命中链，不改真实防火墙）、导入导出与差异同步
   （rulesExport/rulesImport/rulesSync，import 增量合并 + 冲突逐条列出，sync 只报不改）。
   IP 名单自 0.3.x 起支持 IPv4 与 IPv6（v4 → allow4/deny4 + ip saddr，v6 → allow6/deny6 + ip6 saddr）：
   预览前先做本地语法校验，并尝试主壳 POST /api/v1/firewall/ip/validate 拿权威归一化值
   （端点未接线时静默退回本地校验，插件仍是最终裁决者）。 */
(function () {
  'use strict';
  var API = '/api/v1/invoke/firewall/', TIMEOUT_MS = 15000;
  // 提权说明锚点：docs/RUNBOOK.md §5「以 root 启动 kored 与提权通道（ADR-0018）」。
  var RUNBOOK_PRIV = 'docs/RUNBOOK.md#5-以-root-启动-kored-与提权通道adr-0018';
  function fresh() {
    return { root: null, status: null, statusError: '', statusCode: '', statusHint: '',
      rules: [], rulesError: '', rulesErrorCode: '', rulesErrorHint: '',
      rulesLoaded: false, canWrite: false, previewable: false, formLocked: true, preview: null, pending: null, previewError: '', busy: false,
      deletePreview: null, deleteTarget: null, deleteError: '', notice: '', destroyed: false,
      switchPreview: null, switchError: '', switchBusy: false, switchRiskAck: false, switchEnable: false,
      // IP 名单与防爆破（竞品条目 5）
      ipRules: [], ipLoaded: false, ipError: '', ipBusy: false,
      ipPreview: null, ipPending: null, ipErrorText: '', ipRemoveTarget: null,
      brute: { enabled: false, threshold: 5, ban_min: 10 }, bruteDirty: false, bruteMsg: '',
      // 端口转发（F4）：列表 / 新增 / 删除 + 目标校验提示
      fwdRules: [], fwdLoaded: false, fwdError: '', fwdBusy: false,
      fwdPlane: { ready: false, backend: 'nft', reason: '' }, fwdLocalAddrs: [],
      fwdPreview: null, fwdPending: null, fwdErrorText: '', fwdRemove: null, fwdNotice: '',
      // 规则测试：源 IP + 端口 → 命中链
      testSrc: '203.0.113.7', testPort: '', testProto: 'tcp', testBusy: false,
      testResult: null, testError: '',
      // 导入导出 / 差异同步
      ioBundle: '', ioBusy: false, ioResult: null, ioError: '',
      syncResult: null, syncBusy: false, syncError: '' };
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
    var token = cookie('kore_csrf'); if (!token) return Promise.reject(new Error('缺少 CSRF 令牌，请刷新页面或重新登录'));
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var init = { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token }, body: JSON.stringify(params || {}) };
    if (ctrl) init.signal = ctrl.signal;
    return fetch(API + method, init).then(function (res) {
      return res.text().then(function (raw) {
        if (timer !== null) clearTimeout(timer);
        var data = {}; if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (res.ok) return data;
        var err = new Error((data.code ? data.code + '：' : '') + (data.message || ('请求失败（HTTP ' + res.status + '），请点「刷新」重试；反复失败时检查系统管理员权限或查看运行手册')));
        err.code = data.code || ''; err.detail = data.detail || ''; err.hint = data.hint || ''; err.status = res.status; throw err;
      });
    }, function (err) {
      if (timer !== null) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('请求超时（' + (TIMEOUT_MS / 1000) + ' 秒），请检查网络后点「刷新」重试');
      throw err;
    });
  }
  function chip(tone, text) {
    var c = el('span', 'chip chip-' + tone), dot = el('span', 'dot');
    dot.classList.add(tone); c.appendChild(dot); c.appendChild(el('span', null, text)); return c;
  }
  function notice(text, ok) {
    var n = el('div', 'db-notice' + (ok ? ' redis-notice-ok' : ''), text);
    n.setAttribute('role', 'alert'); return n;
  }
  function panel(title, metaText) {
    var p = el('section', 'panel'), h = add(p, el('div', 'panel-head'));
    add(h, el('span', 'panel-title', title));
    return { panel: p, head: h, meta: add(h, el('span', 'panel-meta', metaText || '')) };
  }
  // 错误文案唯一来源是主壳 KoreUI.errorText（web/app.js）：归一成「什么错了。怎么办：动作」白话单行串。
  // 它内部走 failureOf 的 ERROR_VIEW 映射表，未收录 code 回退通用「怎么办」——不会出现空白 / undefined，
  // 也不会把内部 err.message / detail 裸铺首屏。KoreUI 未挂载（独立测试）时回退本地白话串。
  function failureText(err, verb) {
    if (window.KoreUI && typeof window.KoreUI.errorText === 'function') {
      return window.KoreUI.errorText(err, verb + '失败');
    }
    var msg = String((err && err.message) || '原因未知').replace(/^E_[A-Z_]+[:：]\s*/, '');
    var hint = err && err.hint ? String(err.hint) : '';
    return (msg || verb + '失败') + '。怎么办：' + (hint || '请点「刷新」重试，反复失败时检查系统管理员权限或查看运行手册') + '。';
  }
  // failureBlock：状态 / 列表级错误卡片（统一标题 + 可执行下一步 + 原始错误折叠）。
  // 管理员权限缺失只给一条指引，不把原始英文错误铺在首屏；detail 只进折叠区，不直接上屏。
  function failureBlock(err, cmd) {
    var f = window.KoreUI && typeof window.KoreUI.failureOf === 'function'
      ? window.KoreUI.failureOf(err) : { mapped: false };
    var box = el('div', 'fw-callout-warn fw-root-guide');
    box.setAttribute('role', 'status');
    add(box, el('div', 'fw-callout-title', f.mapped ? f.title : '操作失败'));
    add(box, el('p', 'fw-callout-text', f.mapped ? f.action : failureText(err, '读取')));
    if (cmd) add(box, el('pre', 'fw-cmd', cmd));
    var raw = (err && err.message) ? String(err.message) : '';
    if (raw) {
      var details = add(box, el('details', 'fw-details'));
      add(details, el('summary', null, '查看原始错误'));
      add(details, el('pre', null, raw));
    }
    var p = add(box, el('p', 'fw-callout-text'));
    var a = add(p, el('a', 'fw-perm-link', '查看运行手册'));
    a.href = RUNBOOK_PRIV; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return box;
  }
  function fmtPort(v) { return v === '' || v === null || v === undefined ? 'any' : String(v); }
  function actionKls(a) { return a === 'allow' ? 'is-allow' : (a === 'deny' ? 'is-deny' : 'is-reject'); }
  // 防火墙工具的技术标识（内部值 ufw/none）→ 用户白话，只在状态徽标展示。
  function backendText(id) { return id === 'ufw' ? 'UFW（系统防火墙工具）' : (id || '未检测到'); }
  function paintNotice() {
    if (!S.noticeHost) return;
    S.noticeHost.textContent = ''; if (S.notice) S.noticeHost.appendChild(notice(S.notice, true));
  }
  // 表单权限门控：没有系统管理员权限（available=false）或防火墙工具不受支持时，输入控件也必须禁用，
  // 只保留只读展示 + 提权指引——不允许"能填、点提交才报错"。
  function setFormLocked(locked) {
    S.formLocked = !!locked;
    [S.actionSel, S.portInput, S.protoSel, S.fromInput, S.commentInput].forEach(function (n) {
      if (n) n.disabled = S.formLocked;
    });
    if (S.previewBtn) S.previewBtn.disabled = S.formLocked || !S.previewable;
    if (S.previewNote) {
      S.previewNote.textContent = S.formLocked
        ? (S.canWrite ? '当前系统防火墙工具不可用：表单已禁用，仅保留只读展示。'
          : '没有系统管理员权限：表单已禁用，仅保留只读展示；以管理员身份运行后刷新本页即可编辑。')
        : '预览只构造命令，确认后才真正执行。';
    }
  }
  function paintStatus() {
    if (!S.statusHost) return;
    S.statusHost.textContent = '';
    if (S.statusError) {
      S.statusHost.appendChild(failureBlock({ code: S.statusCode, message: S.statusError, hint: S.statusHint },
        S.statusCode === 'E_NEED_ROOT' ? 'sudo systemctl restart kore' : ''));
      return;
    }
    if (!S.status) { add(S.statusHost, el('div', 'muted fw-loading', '正在检测当前系统防火墙工具…')); return; }
    var st = S.status; S.canWrite = !!(st.available && st.backend === 'ufw'); S.previewable = st.backend === 'ufw';
    var box = add(S.statusHost, el('div', 'fw-status-body'));
    var top = add(box, el('div', 'fw-status-top'));
    add(top, el('span', 'fw-backend', backendText(st.backend)));
    top.appendChild(chip(st.available ? 'ok' : 'warn', st.available ? '状态可读' : '只读降级'));
    var grid = add(box, el('div', 'fw-stats'));
    [['启用状态', st.available ? (st.enabled ? '已启用' : '未启用') : '不可读'],
      ['默认入站', st.available ? (st.default_in || '—') : '不可读'],
      ['规则数', st.available ? String(st.rules_count) : '不可读']].forEach(function (item) {
      var cell = add(grid, el('div', 'fw-stat'));
      add(cell, el('span', 'fw-stat-label', item[0])); add(cell, el('span', 'fw-stat-value', item[1]));
    });
    // 一键启用/停用（firewall.enable / firewall.disable，0.2.6 已提供，system:admin）。
    // 两步走：点按钮先 dry_run=true 预览真实命令，确认后才 dry_run=false 执行。
    // SSH 保护：默认入站为拒绝且未检测到 SSH 放行规则时，启用前给强警告并要求勾选确认。
    if (st.available && st.backend === 'ufw') {
      var sw = add(box, el('div', 'fw-callout-warn fw-switch'));
      add(sw, el('div', 'fw-callout-title', st.enabled ? '防火墙已启用' : '防火墙未启用，规则不会生效'));
      add(sw, el('p', 'fw-callout-text', st.enabled
        ? '停用会失去全机包过滤保护。确认要停用请点下面的按钮，先看命令预览再决定是否执行。'
        : '启用会让规则开始生效。启用前必须确认 SSH 端口（默认 22/tcp）已放行，否则可能把你锁在外面、无法再连接服务器。'));
      var swOps = add(sw, el('div', 'fw-ops'));
      var swBtn = add(swOps, el('button', 'btn ' + (st.enabled ? 'fw-danger' : 'btn-primary'),
        st.enabled ? '一键停用防火墙' : '一键启用防火墙'));
      swBtn.type = 'button';
      swBtn.disabled = !S.canWrite || S.switchBusy;
      swBtn.title = S.canWrite ? '先预览命令，确认后才真正执行'
        : '需要系统管理员权限；下方有提权的可操作提示';
      on(swBtn, function () { startSwitch(!st.enabled); });
      if (!S.canWrite) {
        add(sw, el('p', 'fw-callout-text', '当前没有系统管理员权限，开关按钮已禁用；按下方提示提权后刷新即可使用。'));
      }
    }
    if (!st.available) {
      S.statusHost.appendChild(failureBlock({ code: st.error_code, message: st.error, hint: st.hint },
        st.error_code === 'E_NEED_ROOT' ? 'sudo systemctl restart kore' : ''));
      // 已知边界（ADR-0018）：非 root 且无 root-action 通道时状态不可读。不报缺口，给可操作降级提示。
      var down = add(S.statusHost, el('div', 'fw-callout-warn'));
      add(down, el('div', 'fw-callout-title', '只读降级：无法读取防火墙状态'));
      add(down, el('p', 'fw-callout-text', st.hint
        ? st.hint + ' 完成提权后点面板右上角「刷新」，即可读取状态并使用一键开关。'
        : '以管理员身份（root）运行 Kore 后，点面板右上角「刷新」即可读取状态并使用一键开关。'));
    }
    var can = S.canWrite;
    // 状态说了算：能写才解锁表单，否则一律禁用（权限不足时不再让用户白填一遍）。
    setFormLocked(!can);
    if (S.previewBtn) {
      S.previewBtn.disabled = !S.previewable || !can;
      S.previewNote.textContent = S.formLocked
        ? (can ? '当前系统防火墙工具不可用：表单已禁用，仅保留只读展示。'
          : '没有系统管理员权限：表单已禁用，仅保留只读展示；以管理员身份运行后刷新本页即可编辑。')
        : (can ? '预览只构造命令，确认后才真正执行。' : '没有系统管理员权限：可以预览命令，但无法真正执行；以管理员身份运行后可编辑。');
    }
  }
  function paintRules() {
    if (!S.rulesHost) return;
    S.rulesHost.textContent = ''; S.rulesCount.textContent = S.rulesLoaded ? S.rules.length + ' 条' : '';
    if (S.rulesError) {
      S.rulesHost.appendChild(failureBlock({ code: S.rulesErrorCode, message: S.rulesError, hint: S.rulesErrorHint },
        S.rulesErrorCode === 'E_NEED_ROOT' ? 'sudo systemctl restart kore' : ''));
      return;
    }
    if (!S.rulesLoaded) { add(S.rulesHost, el('div', 'muted fw-loading', '正在读取规则…')); return; }
    if (!S.rules.length) {
      S.rulesHost.appendChild(window.KoreUI.emptyBlock({
        title: '当前没有防火墙规则',
        text: '还没有读取到防火墙规则；可能是规则被清空，或防火墙还没初始化。点下面的按钮重新读取就能确认。',
        label: '重新读取规则', onClick: loadRules
      }));
      return;
    }
    var scroll = add(S.rulesHost, el('div', 'fw-rules-scroll'));
    var table = add(scroll, el('table', 'fw-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    ['编号', '动作', '方向', '协议', '端口', '来源', '备注', '操作'].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    S.rules.forEach(function (rule) {
      var tr = add(tbody, el('tr'));
      // data-label：<640px 表格转卡片时由 CSS ::before 复原列名（裁决41，与 files/sites/tasks 同口径）
      function cell(label, cls, text) {
        var c = add(tr, el('td', cls, text));
        c.dataset.label = label;
        return c;
      }
      cell('编号', 'fw-index', '#' + rule.index);
      cell('动作', 'fw-action ' + actionKls(rule.action), rule.action || '—');
      cell('方向', null, rule.direction || 'in');
      cell('协议', null, rule.proto || 'any');
      cell('端口', 'fw-port', fmtPort(rule.port));
      cell('来源', 'fw-from', rule.from || '0.0.0.0/0');
      cell('备注', 'fw-comment', rule.comment || '');
      var td = cell('操作', 'fw-ops');
      var del = add(td, el('button', 'btn fw-danger', '删除')); del.type = 'button';
      del.disabled = !S.canWrite;
      del.title = S.canWrite ? '先预览命令，确认后再删除' : '需要系统管理员权限，且当前防火墙工具受支持';
      on(del, function () { startDelete(rule); });
    });
    paintDeleteConfirm();
  }
  function paintDeleteConfirm() {
    if (!S.deleteHost) return;
    S.deleteHost.textContent = '';
    if (S.deleteError) S.deleteHost.appendChild(notice(S.deleteError));
    if (!S.deletePreview) return;
    var r = S.deleteTarget || {}, box = add(S.deleteHost, el('div', 'fw-preview fw-delete-confirm'));
    add(box, el('div', 'fw-preview-title', '将删除规则 #' + (r.index || '?') + '：' +
      (r.action || '') + ' ' + (r.direction || 'in') + ' ' + (r.proto || 'any') + '/' + fmtPort(r.port) +
      ' from ' + (r.from || '0.0.0.0/0')));
    add(box, el('pre', 'fw-cmd', (S.deletePreview.command || []).join(' ')));
    add(box, el('p', 'fw-preview-note', S.canWrite ? '预览模式，确认后执行删除；SSH 放行规则会被防火墙工具拒绝。'
      : '当前没有系统管理员权限，只能预览，无法执行删除；请联系管理员或点「查看运行手册」了解提权步骤。'));
    var ops = add(box, el('div', 'fw-ops'));
    var ok = add(ops, el('button', 'btn fw-danger', '确认删除')); ok.type = 'button'; ok.disabled = !S.canWrite;
    var cancel = add(ops, el('button', 'btn btn-ghost', '取消')); cancel.type = 'button';
    on(cancel, function () { S.deletePreview = null; S.deleteTarget = null; S.deleteError = ''; paintDeleteConfirm(); });
    on(ok, function () { execDelete(ok); });
  }
  function startDelete(rule) {
    if (!S.canWrite) return;
    S.deleteError = ''; S.deletePreview = null; S.deleteTarget = rule;
    invoke('firewall.deleteRule', { index: rule.index, dry_run: true }).then(function (data) {
      if (S.destroyed) return;
      S.deletePreview = data; paintDeleteConfirm();
    }, function (err) {
      if (S.destroyed) return;
      S.deleteError = failureText(err, '删除'); paintDeleteConfirm();
    });
  }
  function execDelete(btn) {
    if (!S.canWrite || S.busy) return;
    S.busy = true; btn.disabled = true;
    invoke('firewall.deleteRule', { index: S.deleteTarget.index, dry_run: false }).then(function (data) {
      if (S.destroyed) return;
      S.busy = false; S.notice = '已删除规则 #' + (S.deleteTarget ? S.deleteTarget.index : '') +
        '：' + (data.command || []).join(' ');
      S.deletePreview = null; S.deleteTarget = null; S.deleteError = '';
      paintNotice(); paintDeleteConfirm(); loadStatus(); loadRules();
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false; S.deleteError = failureText(err, '删除'); paintDeleteConfirm();
    });
  }
  function formParams(dryRun) {
    var method = S.actionSel.value === 'deny' ? 'firewall.denyPort' : 'firewall.allowPort';
    var params = { port: Math.trunc(Number(S.portInput.value)), proto: S.protoSel.value,
      from: S.fromInput.value.trim() || 'any', dry_run: dryRun };
    if (method === 'firewall.allowPort') params.comment = S.commentInput.value.trim();
    return { method: method, params: params };
  }
  function paintPreview() {
    if (!S.previewHost) return;
    S.previewHost.textContent = '';
    if (S.previewError) S.previewHost.appendChild(notice(S.previewError));
    if (!S.preview) return;
    var box = add(S.previewHost, el('div', 'fw-preview'));
    add(box, el('div', 'fw-preview-title', '将执行的命令（预览，尚未执行）'));
    add(box, el('pre', 'fw-cmd', (S.preview.command || []).join(' ')));
    add(box, el('p', 'fw-preview-note', S.canWrite ? '确认后立即执行；如果执行被拒绝，原因会显示在这里。'
      : '当前没有系统管理员权限，只能预览，无法执行；请联系管理员或点「查看运行手册」了解提权步骤。'));
    var ops = add(box, el('div', 'fw-ops'));
    var ok = add(ops, el('button', 'btn btn-primary', '确认执行')); ok.type = 'button'; ok.disabled = !S.canWrite;
    var cancel = add(ops, el('button', 'btn btn-ghost', '取消')); cancel.type = 'button';
    on(cancel, function () { S.preview = null; S.pending = null; S.previewError = ''; paintPreview(); });
    on(ok, function () { execPreview(ok); });
  }
  function previewRule() {
    if (S.formLocked) return;
    var port = Math.trunc(Number(S.portInput.value));
    if (!isFinite(port) || port < 1 || port > 65535) { S.previewError = '端口必须是 1–65535 的整数'; S.preview = null; paintPreview(); return; }
    var req = formParams(true);
    S.previewError = ''; S.preview = null; S.pending = { method: req.method, params: formParams(false).params };
    invoke(req.method, req.params).then(function (data) {
      if (S.destroyed) return;
      S.preview = data; paintPreview();
    }, function (err) {
      if (S.destroyed) return;
      S.previewError = failureText(err, '预览'); S.pending = null; paintPreview();
    });
  }
  function execPreview(btn) {
    if (!S.canWrite || !S.pending || S.busy) return;
    S.busy = true; btn.disabled = true;
    invoke(S.pending.method, S.pending.params).then(function (data) {
      if (S.destroyed) return;
      S.busy = false; S.notice = '已执行：' + (data.command || []).join(' ');
      S.preview = null; S.pending = null; S.previewError = '';
      paintNotice(); paintPreview(); loadStatus(); loadRules();
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false; S.previewError = failureText(err, '执行'); paintPreview();
    });
  }
  function updateSSH() {
    var port = Math.trunc(Number(S.portInput.value));
    S.sshWarn.hidden = port !== 22;
  }
  // 检测 SSH 是否在规则里放行：22/tcp，或服务端 KORE_SSH_PORT 配置的端口。
  // 放行判定只看当前已读到的规则（in + allow + tcp + 端口覆盖 22）；读不到规则时按"未确认放行"处理（fail-closed）。
  function sshAllowed() {
    if (!S.rulesLoaded || S.rulesError) return false;
    return S.rules.some(function (r) {
      if (r.action !== 'allow' || r.direction === 'out') return false;
      if (r.proto && r.proto !== 'tcp' && r.proto !== 'any') return false;
      var raw = String(r.port === null || r.port === undefined ? '' : r.port).trim();
      if (raw === '' || raw === 'any') return true; // 全端口放行覆盖 22
      return raw.split(',').some(function (piece) {
        piece = piece.trim(); var range = piece.split(':');
        if (range.length === 2) { var lo = Number(range[0]), hi = Number(range[1]); return 22 >= lo && 22 <= hi; }
        return Number(piece) === 22;
      });
    });
  }
  // 一键开关：先 dry_run=true 预览真实 argv，展示给用户看，确认后才 dry_run=false 真执行。
  function startSwitch(enable) {
    if (!S.canWrite || S.switchBusy) return;
    S.switchError = ''; S.switchPreview = null; S.switchEnable = !!enable; S.switchRiskAck = false;
    paintSwitch();
    invoke(enable ? 'firewall.enable' : 'firewall.disable', { dry_run: true }).then(function (data) {
      if (S.destroyed) return;
      S.switchPreview = data; paintSwitch();
    }, function (err) {
      if (S.destroyed) return;
      S.switchError = failureText(err, enable ? '启用预览' : '停用预览'); paintSwitch();
    });
  }
  // 启用前的 SSH 强警告：默认入站非 allow 且未确认放行 22 时，必须勾选确认才能继续。
  function switchRisky() {
    return S.switchEnable && !!S.status && S.status.available && S.status.default_in !== 'allow' && !sshAllowed();
  }
  function paintSwitch() {
    if (!S.switchHost) return;
    S.switchHost.textContent = '';
    if (S.switchError) S.switchHost.appendChild(notice(S.switchError));
    if (!S.switchPreview) return;
    var enable = S.switchEnable;
    var box = add(S.switchHost, el('div', 'fw-preview ' + (enable ? '' : 'fw-delete-confirm')));
    add(box, el('div', 'fw-preview-title', (enable ? '一键启用' : '一键停用') + '：将执行的命令（预览，尚未执行）'));
    add(box, el('pre', 'fw-cmd', (S.switchPreview.command || []).join(' ')));
    if (enable) {
      if (switchRisky()) {
        var warn = add(box, el('div', 'fw-callout-warn'));
        add(warn, el('div', 'fw-callout-title', '高风险：SSH 端口可能未放行'));
        add(warn, el('p', 'fw-callout-text',
          '当前默认入站为「' + (S.status.default_in || '拒绝') + '」，且规则里未确认放行 SSH 端口（22/tcp）。' +
          '此时启用防火墙，很可能把你锁在服务器外面、远程连接立刻断开。强烈建议先在「添加规则」放行 22/tcp，再来启用。'));
        var lab = add(warn, el('label', 'field-check'));
        var ack = add(lab, el('input')); ack.type = 'checkbox'; ack.checked = S.switchRiskAck;
        add(lab, el('span', null, '我确认已有其它登录方式（如服务器控制台），仍要启用'));
        ack.addEventListener('change', function () {
          S.switchRiskAck = ack.checked;
          if (ok) ok.disabled = !S.canWrite || S.switchBusy || switchRisky();
        });
      } else {
        add(box, el('p', 'fw-preview-note', '已确认 SSH 端口放行，或默认入站为放行；启用后远程连接应保持可用。'));
      }
    } else {
      add(box, el('p', 'fw-preview-note', '停用会失去全机包过滤保护；确认后才执行。'));
    }
    var ops = add(box, el('div', 'fw-ops'));
    var ok = add(ops, el('button', 'btn ' + (enable ? 'btn-primary' : 'fw-danger'),
      enable ? '确认启用' : '确认停用'));
    ok.type = 'button'; ok.disabled = !S.canWrite || S.switchBusy || switchRisky();
    var cancel = add(ops, el('button', 'btn btn-ghost', '取消'));
    cancel.type = 'button';
    on(cancel, function () { S.switchPreview = null; S.switchError = ''; S.switchRiskAck = false; paintSwitch(); });
    on(ok, function () { execSwitch(ok); });
  }
  function execSwitch(btn) {
    if (!S.canWrite || S.switchBusy || !S.switchPreview) return;
    if (switchRisky() && !S.switchRiskAck) return;
    S.switchBusy = true; btn.disabled = true; paintStatus();
    var enable = S.switchEnable, method = enable ? 'firewall.enable' : 'firewall.disable';
    invoke(method, { dry_run: false }).then(function (data) {
      if (S.destroyed) return;
      S.switchBusy = false;
      S.notice = (enable ? '已启用防火墙' : '已停用防火墙') + '：' + (data.command || []).join(' ');
      S.switchPreview = null; S.switchError = ''; S.switchRiskAck = false;
      paintNotice(); paintSwitch(); loadStatus(); loadRules();
    }, function (err) {
      if (S.destroyed) return;
      S.switchBusy = false;
      S.switchError = failureText(err, enable ? '启用' : '停用');
      paintSwitch(); paintStatus();
    });
  }
  function loadStatus() {
    S.statusError = ''; S.statusCode = ''; S.statusHint = ''; paintStatus();
    invoke('firewall.status', {}).then(function (data) {
      if (S.destroyed) return;
      S.status = data; paintStatus();
    }, function (err) {
      if (S.destroyed) return;
      S.statusError = err.message; S.statusCode = err.code || ''; S.statusHint = err.hint || ''; paintStatus();
    });
  }
  function loadRules() {
    S.rulesLoaded = false; S.rulesError = ''; S.rulesErrorCode = ''; S.rulesErrorHint = ''; paintRules();
    invoke('firewall.rules', {}).then(function (data) {
      if (S.destroyed) return;
      S.rules = data.rules || []; S.rulesLoaded = true; paintRules(); paintSwitch();
    }, function (err) {
      if (S.destroyed) return;
      S.rulesError = err.message; S.rulesErrorCode = err.code || ''; S.rulesErrorHint = err.hint || '';
      S.rulesLoaded = true; paintRules(); paintSwitch();
    });
  }

  // ==== IP 白名单/黑名单 与 防爆破（竞品清单条目 5）====
  // 用户流程（≤3 点击）：选预设或填 IP → 预览命令 → 确认执行；防爆破一次表单直接保存。
  // IPv4 / IPv6 同权：地址族由主壳端点（权威）或本地语法校验判定，前端只做提示不替后端裁决。
  var IP_VALIDATE_PATH = '/api/v1/firewall/ip/validate';
  function isDottedQuad(value) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
    if (!m) return false;
    for (var i = 1; i <= 4; i++) { if (Number(m[i]) > 255) return false; }
    return true;
  }
  // parseIPv6 借浏览器自身的 IPv6 解析（URL 的 host 里 [] 包裹必须是合法 v6）：
  // 比自己写正则可靠（压缩写法、组数、前缀都按标准判定），返回规范化地址或 null。
  function parseIPv6(value) {
    if (value.indexOf(':') < 0 || !/^[0-9A-Fa-f:.]+$/.test(value)) return null;
    try {
      var host = new URL('http://[' + value + ']/').hostname;
      return host.replace(/^\[/, '').replace(/\]$/, '');
    } catch (e) { return null; }
  }
  // localIPCheck 是前端预校验：非法输入在「预览」前就给出可操作提示，不发请求。
  function localIPCheck(raw) {
    var value = String(raw || '').trim();
    if (!value) return { ok: false, message: '请先填写 IP 或网段（IPv4 如 203.0.113.7、IPv6 如 2001:db8::1）' };
    if (value.length > 64) return { ok: false, message: 'IP 不能超过 64 个字符，请检查是否误把备注填进了地址栏' };
    var slash = value.indexOf('/');
    var address = slash >= 0 ? value.slice(0, slash) : value;
    var prefix = slash >= 0 ? value.slice(slash + 1) : '';
    if (!/^[0-9A-Fa-f:.]+$/.test(address)) {
      return { ok: false, message: 'IP 只能包含数字、字母 a-f、点、冒号与斜杠：不支持主机名或 IPv6 zone id（如 fe80::1%eth0）' };
    }
    var mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(address);
    if (mapped && slash >= 0) {
      return { ok: false, message: 'IPv4-mapped IPv6 网段请改写为 IPv4 网段（如 10.0.0.0/8）' };
    }
    var family = '', normalized = '';
    if (address.indexOf(':') >= 0) {
      if (mapped) { family = 'ipv4'; normalized = mapped[1]; } else { family = 'ipv6'; normalized = parseIPv6(address); }
    } else if (isDottedQuad(address)) {
      family = 'ipv4'; normalized = address;
    }
    if (!family || !normalized) {
      return { ok: false, message: address.indexOf(':') >= 0
        ? 'IPv6 地址不合法（如 2001:db8::1 / 2001:db8::/32）'
        : 'IPv4 地址不合法（如 203.0.113.7 / 10.0.0.0/8）' };
    }
    if (slash >= 0) {
      var max = family === 'ipv6' ? 128 : 32;
      if (!/^\d{1,3}$/.test(prefix)) return { ok: false, message: '网段前缀必须是 0-' + max + ' 的整数' };
      var bits = Number(prefix);
      if (bits > max) return { ok: false, message: '网段前缀越界：' + family + ' 最多 /' + max };
      return { ok: true, family: family, normalized: normalized + '/' + bits, cidr: true };
    }
    return { ok: true, family: family, normalized: normalized, cidr: false };
  }
  // remoteIPCheck 请求主壳权威校验（handlers_firewall_v6.go）；端点未接线（404）或
  // 网络失败返回 null，由调用方退回本地结果——预览流程不被未接线端点卡死。
  function remoteIPCheck(ip) {
    var init = { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': cookie('kore_csrf') },
      body: JSON.stringify({ ip: ip }) };
    return fetch(IP_VALIDATE_PATH, init).then(function (res) {
      return res.text().then(function (raw) {
        var data = {}; if (raw) { try { data = JSON.parse(raw); } catch (e) { data = {}; } }
        if (res.ok && data && data.family) return data;
        if (res.status === 404) return null;
        if (!res.ok && data && data.message) {
          var err = new Error(data.message); err.code = data.code || ''; err.hint = data.hint || ''; err.status = res.status; throw err;
        }
        return null;
      });
    }, function () { return null; });
  }
  function ipModeText(mode) { return mode === 'allow' ? '白名单' : (mode === 'deny' ? '黑名单' : '临时封禁'); }
  function ipModeKls(mode) { return mode === 'allow' ? 'is-allow' : (mode === 'deny' ? 'is-deny' : 'is-reject'); }
  function paintIPNotice() {
    if (!S.ipNoticeHost) return;
    S.ipNoticeHost.textContent = '';
    if (S.bruteMsg) S.ipNoticeHost.appendChild(notice(S.bruteMsg, true));
  }
  function loadIPList() {
    S.ipLoaded = false; S.ipError = ''; paintIPRules();
    invoke('firewall.ipList', {}).then(function (data) {
      if (S.destroyed) return;
      S.ipRules = data.rules || []; S.ipLoaded = true;
      if (data.brute) S.brute = data.brute;
      S.bruteDirty = false;
      paintIPRules(); paintBrute();
    }, function (err) {
      if (S.destroyed) return;
      S.ipError = failureText(err, '读取 IP 名单'); S.ipLoaded = true;
      paintIPRules();
    });
  }
  function paintIPRules() {
    if (!S.ipRulesHost) return;
    S.ipRulesHost.textContent = '';
    if (S.ipError) { S.ipRulesHost.appendChild(notice(S.ipError)); return; }
    if (!S.ipLoaded) { add(S.ipRulesHost, el('div', 'muted fw-loading', '正在读取 IP 名单…')); return; }
    if (!S.ipRules.length) {
      S.ipRulesHost.appendChild(window.KoreUI.emptyBlock({
        title: '还没有 IP 规则',
        text: '可以一键添加常用规则，或在下面填写 IP 后点「预览命令」。防爆破开启后，达到失败阈值的来源 IP 会自动出现在临时封禁里。',
        label: '重新读取 IP 名单', onClick: loadIPList
      }));
      return;
    }
    var scroll = add(S.ipRulesHost, el('div', 'fw-rules-scroll'));
    var table = add(scroll, el('table', 'fw-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    ['编号', '类型', 'IP / 网段', '来源', '到期', '备注', '操作'].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    S.ipRules.forEach(function (rule, idx) {
      var tr = add(tbody, el('tr'));
      function cell(label, cls, text) { var c = add(tr, el('td', cls || null, text)); c.dataset.label = label; return c; }
      cell('编号', 'fw-index', '#' + (idx + 1));
      cell('类型', 'fw-action ' + ipModeKls(rule.mode), ipModeText(rule.mode) + (rule.expired ? '（已过期）' : ''));
      var ipCell = cell('IP / 网段', 'fw-from', rule.ip);
      if (String(rule.ip || '').indexOf(':') >= 0) {
        var v6Tag = chip('na', 'IPv6'); v6Tag.style.marginLeft = '6px'; v6Tag.title = 'IPv6 规则：写入 allow6/deny6 集合，链规则用 ip6 saddr 匹配';
        ipCell.appendChild(v6Tag);
      }
      cell('来源', null, rule.comment || '手工添加');
      cell('到期', 'fw-port', rule.expires_at ? String(rule.expires_at).replace('T', ' ').slice(0, 19) : '长期');
      cell('备注', 'fw-comment', rule.comment || '');
      var td = cell('操作', 'fw-ops');
      var del = add(td, el('button', 'btn fw-danger', '删除')); del.type = 'button';
      del.disabled = S.ipBusy;
      del.title = S.canWrite ? '从名单和防火墙规则中移除' : '需要 root 运行 kored 才能真正下发，后端会给出原因';
      on(del, function () { startIPRemove(rule); });
    });
    paintIPRemove();
  }
  function ipPreviewBox(host, title, cmd, note, canConfirm, onConfirm, onCancel) {
    host.textContent = '';
    var box = add(host, el('div', 'fw-preview'));
    add(box, el('div', 'fw-preview-title', title));
    add(box, el('pre', 'fw-cmd', (cmd || []).join(' ') || '（无命令：仅保存配置）'));
    add(box, el('p', 'fw-preview-note', note));
    var ops = add(box, el('div', 'fw-ops'));
    if (canConfirm) {
      var ok = add(ops, el('button', 'btn btn-primary', '确认执行')); ok.type = 'button';
      on(ok, function () { onConfirm(ok); });
    }
    var cancel = add(ops, el('button', 'btn btn-ghost', '取消')); cancel.type = 'button';
    on(cancel, onCancel);
  }
  function startIPAdd(mode) {
    // IP 名单的预览只是构造 argv（dry_run），不需要 root：非 root 也要能看到命令。
    // 权限不足时把「确认执行」放行到后端，由后端回 E_NEED_ROOT + 指引（fail-closed 且可操作）。
    if (S.ipBusy) return;
    var raw = String(S.ipInput.value || '').trim();
    var local = localIPCheck(raw);
    if (!local.ok) {
      S.ipErrorText = local.message; S.ipPreview = null; S.ipPending = null; paintIPPreview(); return;
    }
    S.ipErrorText = ''; S.ipPreview = null; S.ipPending = null;
    var comment = String(S.ipComment.value || '').trim();
    S.ipBusy = true;
    remoteIPCheck(raw).then(function (server) {
      if (S.destroyed) return;
      S.ipBusy = false;
      // 主壳端点可用时以它为准（归一化值与地址族），否则用本地结果；插件仍会再校验一次。
      previewIPAdd(mode, (server && server.normalized) || local.normalized,
        (server && server.family) || local.family, comment);
    }, function (err) {
      if (S.destroyed) return;
      S.ipBusy = false;
      S.ipErrorText = failureText(err, '校验'); paintIPPreview();
    });
  }
  function previewIPAdd(mode, ip, family, comment) {
    invoke('firewall.ip' + (mode === 'allow' ? 'Allow' : 'Deny'),
      { ip: ip, comment: comment, dry_run: true }).then(function (data) {
      if (S.destroyed) return;
      S.ipPreview = data; S.ipPending = { mode: mode, ip: ip, comment: comment, family: family };
      paintIPPreview();
    }, function (err) {
      if (S.destroyed) return;
      S.ipErrorText = failureText(err, '预览'); paintIPPreview();
    });
  }
  function execIPAdd(btn) {
    // 同 startIPAdd：执行权限由后端裁决（非 root 会回 E_NEED_ROOT + 指引），前端不提前挡掉，
    // 否则用户只看到一个「点了没反应」的按钮。
    if (!S.ipPending || S.ipBusy) return;
    S.ipBusy = true; btn.disabled = true;
    var p = S.ipPending, method = 'firewall.ip' + (p.mode === 'allow' ? 'Allow' : 'Deny');
    invoke(method, { ip: p.ip, comment: p.comment, dry_run: false }).then(function () {
      if (S.destroyed) return;
      S.ipBusy = false; S.bruteMsg = '已添加 IP ' + p.ip + ' 到' + ipModeText(p.mode);
      S.ipPreview = null; S.ipPending = null; S.ipErrorText = '';
      S.ipInput.value = ''; S.ipComment.value = '';
      paintIPNotice(); paintIPPreview(); loadIPList();
    }, function (err) {
      if (S.destroyed) return;
      S.ipBusy = false; S.ipErrorText = failureText(err, '执行'); paintIPPreview();
    });
  }
  function paintIPPreview() {
    if (!S.ipPreviewHost) return;
    S.ipPreviewHost.textContent = '';
    // 顺序不能反：ipPreviewBox 会清空宿主，先渲染命令再把错误追加在后面，
    // 否则「确认执行」失败的提示会被预览块整块擦掉（用户只看得到命令、看不到拒绝原因）。
    if (!S.ipPreview) {
      if (S.ipErrorText) S.ipPreviewHost.appendChild(notice(S.ipErrorText));
      return;
    }
    var familyNote = S.ipPending && S.ipPending.family === 'ipv6'
      ? 'IPv6 规则：写入 allow6/deny6 集合，链规则用 ip6 saddr 匹配。'
      : 'IPv4 规则：写入 allow4/deny4 集合，链规则用 ip saddr 匹配。';
    ipPreviewBox(S.ipPreviewHost, '将执行的命令（预览，尚未执行）', S.ipPreview.command,
      familyNote + (S.canWrite ? '确认后才会真正下发到防火墙。'
        : '确认后会尝试下发；当前 kored 非 root，预计会被拒绝并给出开启方式（需以 root 运行 kored）。'),
      true, execIPAdd, function () { S.ipPreview = null; S.ipPending = null; S.ipErrorText = ''; paintIPPreview(); });
    if (S.ipErrorText) S.ipPreviewHost.appendChild(notice(S.ipErrorText));
  }
  function startIPRemove(rule) {
    if (S.ipBusy) return;
    S.ipError = '';
    invoke('firewall.ipRemove', { id: rule.id, dry_run: true }).then(function (data) {
      if (S.destroyed) return;
      S.ipRemoveTarget = { rule: rule, preview: data }; paintIPRemove();
    }, function (err) {
      if (S.destroyed) return;
      S.ipError = failureText(err, '删除预览'); paintIPRules();
    });
  }
  function paintIPRemove() {
    if (!S.ipRemoveHost) return;
    S.ipRemoveHost.textContent = '';
    if (!S.ipRemoveTarget) return;
    var r = S.ipRemoveTarget.rule;
    ipPreviewBox(S.ipRemoveHost, '将移除 ' + r.ip + ' 的' + ipModeText(r.mode) + '规则（预览，尚未执行）',
      (S.ipRemoveTarget.preview || {}).command,
      '确认后会从名单与防火墙规则中同时移除；非 root 时后端会回拒绝原因与开启方式。', !S.ipBusy,
      function (btn) {
        S.ipBusy = true; btn.disabled = true;
        invoke('firewall.ipRemove', { id: r.id, dry_run: false }).then(function () {
          if (S.destroyed) return;
          S.ipBusy = false; S.bruteMsg = '已移除规则 ' + r.ip;
          S.ipRemoveTarget = null; paintIPRemove(); paintIPNotice(); loadIPList();
        }, function (err) {
          if (S.destroyed) return;
          S.ipBusy = false; S.ipError = failureText(err, '执行删除'); paintIPRules();
        });
      },
      function () { S.ipRemoveTarget = null; paintIPRemove(); });
  }
  function applyPreset(name) {
    if (!S.ipInput || !S.ipComment) return;
    if (name === 'office') { S.ipInput.value = '10.0.0.0/8'; S.ipComment.value = '公司内网'; }
    if (name === 'home') { S.ipInput.value = '192.168.1.0/24'; S.ipComment.value = '家庭内网'; }
    if (name === 'example') { S.ipInput.value = '203.0.113.7'; S.ipComment.value = '示例 IP'; }
    if (name === 'example6') { S.ipInput.value = '2001:db8::1'; S.ipComment.value = '示例 IPv6'; }
  }
  function paintBrute() {
    if (!S.bruteThreshold || !S.bruteBanMin || !S.bruteEnabled) return;
    S.bruteThreshold.value = String(S.brute.threshold);
    S.bruteBanMin.value = String(S.brute.ban_min);
    S.bruteEnabled.checked = !!S.brute.enabled;
    if (S.bruteState) S.bruteState.textContent = S.brute.enabled
      ? '已开启：失败 ' + S.brute.threshold + ' 次后封禁 ' + S.brute.ban_min + ' 分钟（到期自动解封）'
      : '未开启：登录失败不会触发封禁';
  }
  function saveBrute(btn) {
    var threshold = Math.trunc(Number(S.bruteThreshold.value));
    var banMin = Math.trunc(Number(S.bruteBanMin.value));
    if (!isFinite(threshold) || threshold < 1 || threshold > 1000) { S.bruteMsg = '失败次数须为 1–1000 的整数'; paintIPNotice(); return; }
    if (!isFinite(banMin) || banMin < 1 || banMin > 1440) { S.bruteMsg = '封禁时长须为 1–1440 分钟'; paintIPNotice(); return; }
    S.ipBusy = true; btn.disabled = true;
    invoke('firewall.bruteSet', { enabled: S.bruteEnabled.checked, threshold: threshold, ban_min: banMin }).then(function (data) {
      if (S.destroyed) return;
      S.ipBusy = false; S.brute = data; S.bruteDirty = true;
      S.bruteMsg = '已保存并设置成功：' + (data.enabled ? '开启，失败 ' + data.threshold + ' 次封禁 ' + data.ban_min + ' 分钟' : '已关闭');
      paintIPNotice(); paintBrute(); loadIPList();
    }, function (err) {
      if (S.destroyed) return;
      S.ipBusy = false; S.bruteMsg = failureText(err, '保存防爆破配置'); paintIPNotice();
    });
  }

  // ==== 端口转发（F4）：本机端口 → 目标地址:端口 ====
  // 用户流程（≤3 点击）：填本地端口 + 目标 → 预览命令 → 确认执行。
  // 目标校验在**发请求前**做一遍本地预校验（回环/未指定/组播/带端口写法），
  // 服务端仍会再校验一次（插件是最终裁决者）；数据面未就绪时如实展示原因。
  function isLoopbackOrInvalidTarget(raw) {
    var value = String(raw || '').trim();
    if (!value) return '请填写目标 IP（如 10.0.0.5 / 2001:db8::5）：不支持主机名';
    if (/^127\./.test(value)) return '目标不能是本机回环地址 127.x：请填写目标机器的真实地址';
    if (value === '::1') return '目标不能是本机回环地址 ::1：请填写目标机器的真实地址';
    if (value === '0.0.0.0' || value === '::') return '目标不能是未指定地址，请填写真实地址';
    if (value.indexOf(':') < 0 && !isDottedQuad(value)) return '目标必须是 IP 字面量（如 10.0.0.5），不支持主机名';
    if (value.indexOf(':') >= 0 && value.split(':').length === 2 && value.indexOf('.') >= 0) {
      return '目标不要带端口（如 10.0.0.5:80），端口请填在「目标端口」里';
    }
    if (value.indexOf(':') >= 0 && !parseIPv6(value)) return 'IPv6 地址不合法（如 2001:db8::5）';
    return '';
  }
  function paintFwdPlane() {
    if (!S.fwdPlaneHost) return;
    S.fwdPlaneHost.textContent = '';
    var plane = S.fwdPlane || {};
    if (plane.ready) {
      var okBox = add(S.fwdPlaneHost, el('div', 'fw-callout-text'));
      okBox.textContent = '数据面就绪：规则将写入 kore 自有 nat 表 kore_fw_nat（只管理 kore: 注释段，不动宿主其它转发规则）。';
      return;
    }
    var box = add(S.fwdPlaneHost, el('div', 'fw-callout-warn fw-root-guide'));
    add(box, el('div', 'fw-callout-title', '端口转发当前不可执行'));
    add(box, el('p', 'fw-callout-text', plane.reason ||
      '数据面未就绪：端口转发需要以 root 运行 kored 且本机有 nftables。'));
    var p2 = add(box, el('p', 'fw-callout-text'));
    var link = add(p2, el('a', 'fw-perm-link', '查看运行手册'));
    link.href = RUNBOOK_PRIV; link.target = '_blank'; link.rel = 'noopener noreferrer';
    add(p2, el('span', null, ' 了解提权与 nat 链约束。'));
  }
  function fwdTargetHint() {
    if (!S.fwdTargetHint) return;
    var message = isLoopbackOrInvalidTarget(S.fwdTarget ? S.fwdTarget.value : '');
    if (!message) {
      var local = (S.fwdLocalAddrs || []);
      var value = String((S.fwdTarget ? S.fwdTarget.value : '') || '').trim();
      message = local.indexOf(value) >= 0
        ? '注意：该地址是本机地址，转发会把流量打回本机；若目标端口与本地端口相同会成环，服务端会拒绝。'
        : '';
    }
    S.fwdTargetHint.textContent = message;
    S.fwdTargetHint.className = 'fw-preview-hint' + (message && message.indexOf('注意') !== 0 ? ' fw-hint-bad' : '');
  }
  function loadForward() {
    S.fwdLoaded = false; S.fwdError = ''; paintForward();
    invoke('firewall.forwardList', {}).then(function (data) {
      if (S.destroyed) return;
      S.fwdRules = data.rules || []; S.fwdPlane = data.data_plane || S.fwdPlane;
      S.fwdLocalAddrs = data.local_addrs || []; S.fwdLoaded = true;
      paintForward(); paintFwdPlane(); fwdTargetHint();
    }, function (err) {
      if (S.destroyed) return;
      S.fwdError = failureText(err, '读取端口转发'); S.fwdLoaded = true; paintForward();
    });
  }
  function paintForward() {
    if (!S.fwdHost) return;
    S.fwdHost.textContent = '';
    if (S.fwdError) { S.fwdHost.appendChild(notice(S.fwdError)); return; }
    if (!S.fwdLoaded) { add(S.fwdHost, el('div', 'muted fw-loading', '正在读取端口转发…')); return; }
    if (!S.fwdRules.length) {
      S.fwdHost.appendChild(window.KoreUI.emptyBlock({
        title: '还没有端口转发规则',
        text: '端口转发把本机的一个端口映射到另一台机器的端口（如把公网 8080 转到内网 10.0.0.5:80）。填好上面的表单，先预览命令再确认执行。',
        label: '重新读取转发规则', onClick: loadForward
      }));
      return;
    }
    var scroll = add(S.fwdHost, el('div', 'fw-rules-scroll'));
    var table = add(scroll, el('table', 'fw-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    ['序号', '本机端口', '协议', '转发到', '备注', '创建时间', '操作'].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    S.fwdRules.forEach(function (rule, idx) {
      var tr = add(tbody, el('tr'));
      function cell(label, cls, text) { var c = add(tr, el('td', cls || null, text)); c.dataset.label = label; return c; }
      cell('序号', 'fw-index', '#' + (idx + 1));
      cell('本机端口', 'fw-port', String(rule.local_port));
      cell('协议', null, rule.proto || 'tcp');
      cell('转发到', 'fw-from', (rule.target_addr || '') + ':' + (rule.target_port || ''));
      cell('备注', 'fw-comment', rule.comment || '');
      cell('创建时间', 'fw-port', String(rule.created_at || '').replace('T', ' ').slice(0, 19));
      var td = cell('操作', 'fw-ops');
      var del = add(td, el('button', 'btn fw-danger', '删除')); del.type = 'button';
      del.disabled = S.fwdBusy;
      on(del, function () { startFwdRemove(rule); });
    });
    paintFwdRemove();
  }
  function startFwdAdd() {
    if (S.fwdBusy) return;
    var localPort = Math.trunc(Number(S.fwdLocalPort.value));
    var targetPort = Math.trunc(Number(S.fwdTargetPort.value));
    var target = String(S.fwdTarget.value || '').trim();
    if (!isFinite(localPort) || localPort < 1 || localPort > 65535) {
      S.fwdErrorText = '本机端口必须是 1–65535 的整数'; S.fwdPreview = null; S.fwdPending = null; paintFwdPreview(); return;
    }
    if (!isFinite(targetPort) || targetPort < 1 || targetPort > 65535) {
      S.fwdErrorText = '目标端口必须是 1–65535 的整数'; S.fwdPreview = null; S.fwdPending = null; paintFwdPreview(); return;
    }
    var bad = isLoopbackOrInvalidTarget(target);
    if (bad) { S.fwdErrorText = bad; S.fwdPreview = null; S.fwdPending = null; paintFwdPreview(); return; }
    S.fwdErrorText = ''; S.fwdPreview = null; S.fwdPending = null; S.fwdBusy = true;
    var params = { local_port: localPort, proto: S.fwdProto.value, target_addr: target,
      target_port: targetPort, comment: String(S.fwdComment.value || '').trim(), dry_run: true };
    invoke('firewall.forwardAdd', params).then(function (data) {
      if (S.destroyed) return;
      S.fwdBusy = false;
      if (data.applied === false && data.note) {
        // 幂等命中：同目标规则已存在，直接告知，不再走确认。
        S.fwdNotice = data.note; paintFwdNotice(); paintFwdPreview(); return;
      }
      S.fwdPreview = data; S.fwdPending = params; paintFwdPreview();
    }, function (err) {
      if (S.destroyed) return;
      S.fwdBusy = false; S.fwdErrorText = failureText(err, '预览'); paintFwdPreview();
    });
  }
  function paintFwdPreview() {
    if (!S.fwdPreviewHost) return;
    S.fwdPreviewHost.textContent = '';
    if (!S.fwdPreview) {
      if (S.fwdErrorText) S.fwdPreviewHost.appendChild(notice(S.fwdErrorText));
      return;
    }
    var box = add(S.fwdPreviewHost, el('div', 'fw-preview'));
    add(box, el('div', 'fw-preview-title', '将执行的命令（预览，尚未执行）'));
    add(box, el('pre', 'fw-cmd', (S.fwdPreview.command || []).join(' ') || '（无命令）'));
    add(box, el('p', 'fw-preview-note', '确认后才会真正下发到 kore 自有 nat 表；只管理 kore: 注释段，不动宿主其它转发规则。'));
    if ((S.fwdPreview.data_plane || {}).reason) {
      add(box, el('p', 'fw-preview-note', S.fwdPreview.data_plane.reason));
    }
    var ops = add(box, el('div', 'fw-ops'));
    var ok = add(ops, el('button', 'btn btn-primary', '确认执行')); ok.type = 'button';
    var cancel = add(ops, el('button', 'btn btn-ghost', '取消')); cancel.type = 'button';
    on(ok, function () { execFwdAdd(ok); });
    on(cancel, function () { S.fwdPreview = null; S.fwdPending = null; S.fwdErrorText = ''; paintFwdPreview(); });
    if (S.fwdErrorText) S.fwdPreviewHost.appendChild(notice(S.fwdErrorText));
  }
  function execFwdAdd(btn) {
    if (!S.fwdPending || S.fwdBusy) return;
    S.fwdBusy = true; btn.disabled = true;
    var params = {}; Object.keys(S.fwdPending).forEach(function (key) { params[key] = S.fwdPending[key]; });
    params.dry_run = false; params.confirm = 'confirm';  // 两级确认：预览之后显式回填
    invoke('firewall.forwardAdd', params).then(function (data) {
      if (S.destroyed) return;
      S.fwdBusy = false;
      S.fwdNotice = data.note || ('已添加转发 ' + (data.rule ? (data.rule.proto + '/' + data.rule.local_port +
        ' → ' + data.rule.target_addr + ':' + data.rule.target_port) : ''));
      S.fwdPreview = null; S.fwdPending = null; S.fwdErrorText = '';
      paintFwdNotice(); paintFwdPreview(); loadForward();
    }, function (err) {
      if (S.destroyed) return;
      S.fwdBusy = false; S.fwdErrorText = failureText(err, '执行'); paintFwdPreview();
    });
  }
  function startFwdRemove(rule) {
    if (S.fwdBusy) return;
    S.fwdErrorText = '';
    invoke('firewall.forwardDelete', { id: rule.id, dry_run: true }).then(function (data) {
      if (S.destroyed) return;
      S.fwdRemove = { rule: rule, preview: data }; paintFwdRemove();
    }, function (err) {
      if (S.destroyed) return;
      S.fwdErrorText = failureText(err, '删除预览'); paintFwdPreview();
    });
  }
  function paintFwdRemove() {
    if (!S.fwdRemoveHost) return;
    S.fwdRemoveHost.textContent = '';
    if (!S.fwdRemove) return;
    var rule = S.fwdRemove.rule, box = add(S.fwdRemoveHost, el('div', 'fw-preview fw-delete-confirm'));
    add(box, el('div', 'fw-preview-title', '将删除转发：本机 ' + rule.proto + '/' + rule.local_port +
      ' → ' + rule.target_addr + ':' + rule.target_port));
    add(box, el('p', 'fw-preview-note', (S.fwdRemove.preview || {}).note || '确认后按 kore: 注释在宿主 nat 表定位并删除。'));
    var ops = add(box, el('div', 'fw-ops'));
    var ok = add(ops, el('button', 'btn fw-danger', '确认删除')); ok.type = 'button';
    var cancel = add(ops, el('button', 'btn btn-ghost', '取消')); cancel.type = 'button';
    on(cancel, function () { S.fwdRemove = null; paintFwdRemove(); });
    on(ok, function () {
      S.fwdBusy = true; ok.disabled = true;
      invoke('firewall.forwardDelete', { id: rule.id, dry_run: false, confirm: 'confirm' }).then(function () {
        if (S.destroyed) return;
        S.fwdBusy = false; S.fwdNotice = '已删除转发 ' + rule.proto + '/' + rule.local_port;
        S.fwdRemove = null; paintFwdRemove(); paintFwdNotice(); loadForward();
      }, function (err) {
        if (S.destroyed) return;
        S.fwdBusy = false; S.fwdErrorText = failureText(err, '执行删除'); paintFwdPreview();
      });
    });
  }
  function paintFwdNotice() {
    if (!S.fwdNoticeHost) return;
    S.fwdNoticeHost.textContent = '';
    if (S.fwdNotice) S.fwdNoticeHost.appendChild(notice(S.fwdNotice, true));
  }

  // ==== 规则测试（ruleTest）：源 IP + 目标端口 → 命中哪条规则 ====
  // 纯推演：后端只读规则并按真实数据面顺序判定（kore 名单 → 宿主端口规则 → 默认策略），
  // 不执行任何写命令。前端把命中链逐步展开，让用户看清"为什么放行/拒绝"。
  function runRuleTest() {
    if (S.testBusy) return;
    var sourceIP = String(S.testSource.value || '').trim();
    var port = Math.trunc(Number(S.testPort.value));
    var local = localIPCheck(sourceIP);
    if (!local.ok) { S.testError = local.message; S.testResult = null; paintRuleTest(); return; }
    if (!isFinite(port) || port < 1 || port > 65535) {
      S.testError = '目标端口必须是 1–65535 的整数'; S.testResult = null; paintRuleTest(); return;
    }
    S.testBusy = true; S.testError = ''; paintRuleTest();
    invoke('firewall.ruleTest', { source_ip: local.normalized, target_port: port, proto: S.testProto.value })
      .then(function (data) {
        if (S.destroyed) return;
        S.testBusy = false; S.testResult = data; paintRuleTest();
      }, function (err) {
        if (S.destroyed) return;
        S.testBusy = false; S.testError = failureText(err, '规则测试'); paintRuleTest();
      });
  }
  function decisionTone(decision) {
    if (decision === 'allow') return 'ok';
    if (decision === 'deny' || decision === 'reject') return 'warn';
    return 'na';
  }
  function decisionText(decision) {
    if (decision === 'allow') return '放行';
    if (decision === 'deny') return '拒绝';
    if (decision === 'reject') return '拒绝（回应不可达）';
    return '无法判定';
  }
  function paintRuleTest() {
    if (!S.testHost) return;
    S.testHost.textContent = '';
    if (S.testError) { S.testHost.appendChild(notice(S.testError)); return; }
    if (S.testBusy) { add(S.testHost, el('div', 'muted fw-loading', '正在推演判定…')); return; }
    if (!S.testResult) {
      add(S.testHost, el('p', 'fw-callout-text',
        '填写来源 IP 与目标端口，点「开始测试」看会命中哪条规则。测试只读取规则做推演，不会改动真实防火墙。'));
      return;
    }
    var r = S.testResult;
    var summary = add(S.testHost, el('div', 'fw-status-body'));
    var top = add(summary, el('div', 'fw-status-top'));
    add(top, el('span', 'fw-backend', '判定结果'));
    top.appendChild(chip(decisionTone(r.decision), decisionText(r.decision)));
    var grid = add(summary, el('div', 'fw-stats'));
    [['判定阶段', r.stage || '—'], ['命中规则', r.matched_rule || '（无规则命中）'],
      ['默认入站策略', r.default_in || '不可读'], ['已求值规则', String(r.evaluated || 0)]].forEach(function (item) {
      var cell = add(grid, el('div', 'fw-stat'));
      add(cell, el('span', 'fw-stat-label', item[0])); add(cell, el('span', 'fw-stat-value', item[1]));
    });
    if ((r.notes || []).length) {
      var notes = add(S.testHost, el('ul', 'fw-test-notes'));
      r.notes.forEach(function (text) { add(notes, el('li', null, text)); });
    }
    var chain = r.chain || [];
    if (chain.length) {
      var scroll = add(S.testHost, el('div', 'fw-rules-scroll'));
      var table = add(scroll, el('table', 'fw-table'));
      var htr = add(add(table, el('thead')), el('tr'));
      ['阶段', '序号', '规则', '动作', '是否命中', '说明'].forEach(function (t) { add(htr, el('th', null, t)); });
      var tbody = add(table, el('tbody'));
      chain.forEach(function (step) {
        var tr = add(tbody, el('tr'));
        function cell(label, cls, text) { var c = add(tr, el('td', cls || null, text)); c.dataset.label = label; return c; }
        cell('阶段', 'fw-index', step.stage === 'kore_iplist' ? 'kore 名单' : '宿主规则');
        cell('序号', 'fw-index', step.index ? '#' + step.index : '—');
        cell('规则', 'fw-from', step.rule || '');
        cell('动作', 'fw-action ' + actionKls(step.action), step.action || '');
        cell('是否命中', null, step.matched ? '命中' : '未命中');
        cell('说明', 'fw-comment', step.reason || '');
      });
    }
    add(S.testHost, el('p', 'fw-preview-hint',
      '推演口径：kore 白/黑名单（nft 表，优先级先于宿主规则）→ 宿主端口规则首条命中即终止 → 默认入站策略。' +
      '不确定的字段按「不匹配」处理并在说明里写明，不会把拿不准当成放行。'));
  }

  // ==== 导入 / 导出 / 差异同步（F6）====
  function doExport(format) {
    if (S.ioBusy) return;
    S.ioBusy = true; S.ioError = ''; paintIO();
    invoke('firewall.rulesExport', { format: format || 'json' }).then(function (data) {
      if (S.destroyed) return;
      S.ioBusy = false; S.ioResult = data;
      S.ioBundle = format === 'text' ? (data.text || '') : (data.json || '');
      paintIO();
    }, function (err) {
      if (S.destroyed) return;
      S.ioBusy = false; S.ioError = failureText(err, '导出'); paintIO();
    });
  }
  function doImport(dryRun) {
    if (S.ioBusy) return;
    var bundle = String(S.ioBundleArea.value || '').trim();
    if (!bundle) { S.ioError = '请先把导出的 JSON 粘贴到下面的文本框'; paintIO(); return; }
    S.ioBusy = true; S.ioError = ''; paintIO();
    var params = { bundle: bundle, dry_run: !!dryRun };
    if (!dryRun) params.confirm = 'confirm';  // 两级确认：先 dry_run 看冲突，再确认执行
    invoke('firewall.rulesImport', params).then(function (data) {
      if (S.destroyed) return;
      S.ioBusy = false; S.ioResult = data; paintIO();
      if (data.applied) { loadForward(); loadIPList(); loadRules(); }
    }, function (err) {
      if (S.destroyed) return;
      S.ioBusy = false; S.ioError = failureText(err, dryRun ? '校验导入' : '执行导入'); paintIO();
    });
  }
  function doSync() {
    if (S.syncBusy) return;
    S.syncBusy = true; S.syncError = '';
    if (S.syncHost) S.syncHost.textContent = '';
    paintSync();
    invoke('firewall.rulesSync', {}).then(function (data) {
      if (S.destroyed) return;
      S.syncBusy = false; S.syncResult = data; paintSync();
    }, function (err) {
      if (S.destroyed) return;
      S.syncBusy = false; S.syncError = failureText(err, '差异比对'); paintSync();
    });
  }
  function paintIO() {
    if (!S.ioHost) return;
    S.ioHost.textContent = '';
    if (S.ioError) S.ioHost.appendChild(notice(S.ioError));
    var r = S.ioResult;
    if (!r) return;
    if (r.imported !== undefined) {
      // 导入结果
      var box = add(S.ioHost, el('div', 'fw-status-body'));
      var top = add(box, el('div', 'fw-status-top'));
      add(top, el('span', 'fw-backend', r.dry_run ? '导入校验（未执行）' : '导入结果'));
      top.appendChild(chip(r.dry_run ? 'na' : 'ok', r.dry_run ? '仅校验' : (r.applied ? '已写入' : '无变更')));
      var grid = add(box, el('div', 'fw-stats'));
      [['待导入/已导入', String(r.imported || 0)], ['已跳过（已存在）', String(r.skipped || 0)],
        ['冲突', String((r.conflicts || []).length)]].forEach(function (item) {
        var cell = add(grid, el('div', 'fw-stat'));
        add(cell, el('span', 'fw-stat-label', item[0])); add(cell, el('span', 'fw-stat-value', item[1]));
      });
      var conflicts = r.conflicts || [];
      if (conflicts.length) {
        var scroll = add(S.ioHost, el('div', 'fw-rules-scroll'));
        var table = add(scroll, el('table', 'fw-table'));
        var htr = add(add(table, el('thead')), el('tr'));
        ['类型', '条目', '原因'].forEach(function (t) { add(htr, el('th', null, t)); });
        var tbody = add(table, el('tbody'));
        conflicts.forEach(function (item) {
          var tr = add(tbody, el('tr'));
          function cell(label, cls, text) { var c = add(tr, el('td', cls || null, text)); c.dataset.label = label; return c; }
          cell('类型', 'fw-index', item.kind || '');
          cell('条目', 'fw-from', item.item || '');
          cell('原因', 'fw-comment', item.reason || '');
        });
      }
      (r.notes || []).forEach(function (text) { add(S.ioHost, el('p', 'fw-preview-hint', text)); });
      return;
    }
    // 导出结果
    var out = add(S.ioHost, el('div', 'fw-status-body'));
    var head = add(out, el('div', 'fw-status-top'));
    add(head, el('span', 'fw-backend', '导出结果'));
    head.appendChild(chip('ok', '共 ' + ((r.stats || {}).total || 0) + ' 条'));
    var stats = add(out, el('div', 'fw-stats'));
    [['端口规则', String((r.stats || {}).port_rules || 0)], ['IP 规则', String((r.stats || {}).ip_rules || 0)],
      ['端口转发', String((r.stats || {}).forward_rules || 0)]].forEach(function (item) {
      var cell = add(stats, el('div', 'fw-stat'));
      add(cell, el('span', 'fw-stat-label', item[0])); add(cell, el('span', 'fw-stat-value', item[1]));
    });
    add(S.ioHost, el('p', 'fw-preview-hint', '导出只包含 kore 管理的规则段（kore: 注释），不含宿主自有规则。'));
    (r.notes || []).forEach(function (text) { add(S.ioHost, el('p', 'fw-preview-hint', text)); });
  }
  function paintSync() {
    if (!S.syncHost) return;
    S.syncHost.textContent = '';
    if (S.syncError) { S.syncHost.appendChild(notice(S.syncError)); return; }
    if (S.syncBusy) { add(S.syncHost, el('div', 'muted fw-loading', '正在比对差异…')); return; }
    var r = S.syncResult;
    if (!r) {
      add(S.syncHost, el('p', 'fw-callout-text',
        '把 kore 记录的规则与宿主实际规则做差异比对。差异只报告、不自动修改，避免误改线上规则。'));
      return;
    }
    var box = add(S.syncHost, el('div', 'fw-status-body'));
    var top = add(box, el('div', 'fw-status-top'));
    add(top, el('span', 'fw-backend', '差异比对结果'));
    top.appendChild(chip(r.consistent ? 'ok' : 'warn', r.consistent ? '一致' : (r.diffs || []).length + ' 处差异'));
    var grid = add(box, el('div', 'fw-stats'));
    [['缺失（kore 有、宿主无）', String((r.counts || {}).missing || 0)],
      ['孤儿（宿主有、kore 无）', String((r.counts || {}).orphan || 0)],
      ['漂移（两边不一致）', String((r.counts || {}).drift || 0)]].forEach(function (item) {
      var cell = add(grid, el('div', 'fw-stat'));
      add(cell, el('span', 'fw-stat-label', item[0])); add(cell, el('span', 'fw-stat-value', item[1]));
    });
    var diffs = r.diffs || [];
    if (diffs.length) {
      var scroll = add(S.syncHost, el('div', 'fw-rules-scroll'));
      var table = add(scroll, el('table', 'fw-table'));
      var htr = add(add(table, el('thead')), el('tr'));
      ['类型', '段', '条目', '期望值', '实际值', '说明'].forEach(function (t) { add(htr, el('th', null, t)); });
      var tbody = add(table, el('tbody'));
      diffs.forEach(function (item) {
        var tr = add(tbody, el('tr'));
        function cell(label, cls, text) { var c = add(tr, el('td', cls || null, text)); c.dataset.label = label; return c; }
        cell('类型', 'fw-index', item.kind || '');
        cell('段', null, item.segment || '');
        cell('条目', 'fw-from', item.item || '');
        cell('期望值', 'fw-comment', item.declared || '—');
        cell('实际值', 'fw-comment', item.actual || '—');
        cell('说明', 'fw-comment', item.detail || '');
      });
    }
    (r.notes || []).forEach(function (text) { add(S.syncHost, el('p', 'fw-preview-hint', text)); });
    add(S.syncHost, el('p', 'fw-preview-hint', '本面板只读：不会修改宿主规则。要修复差异请手工调整对应规则。'));
  }

  function render(container) {
    if (!container) return null;
    S = fresh(); container.textContent = '';
    S.root = add(container, el('section', 'fw'));
    var head = add(S.root, el('header', 'view-head'));
    add(head, el('h2', 'view-title', '防火墙'));
    add(head, el('p', 'view-sub', '查看防火墙工具与规则；放行/拒绝端口先预览真实命令，确认后再执行。'));
    S.noticeHost = add(S.root, el('div', 'redis-notice-host'));
    var status = panel('状态', ''); add(S.root, status.panel);
    var refresh = add(status.meta, el('button', 'btn btn-ghost', '刷新')); refresh.type = 'button';
    on(refresh, function () { loadStatus(); loadRules(); });
    S.statusHost = add(status.panel, el('div', 'fw-status'));
    S.switchHost = add(status.panel, el('div', 'fw-switch-host'));
    var rules = panel('规则（只读）', ''); add(S.root, rules.panel); S.rulesCount = add(rules.meta, el('span', null, ''));
    S.rulesHost = add(rules.panel, el('div', 'fw-rules')); S.deleteHost = add(rules.panel, el('div', 'fw-delete-host'));
    var formP = panel('添加规则', '先预览，再执行'); add(S.root, formP.panel);
    var form = add(formP.panel, el('div', 'fw-form'));
    S.actionSel = el('select', 'fw-select'); [['allow', '放行 (allow)'], ['deny', '拒绝 (deny)']].forEach(function (o) {
      var opt = el('option', null, o[1]); opt.value = o[0]; S.actionSel.appendChild(opt);
    });
    S.portInput = el('input', 'fw-input'); S.portInput.type = 'number'; S.portInput.min = '1'; S.portInput.max = '65535';
    S.portInput.placeholder = '18080'; S.protoSel = el('select', 'fw-select');
    [['tcp', 'tcp'], ['udp', 'udp']].forEach(function (o) { var opt = el('option', null, o[1]); opt.value = o[0]; S.protoSel.appendChild(opt); });
    S.fromInput = el('input', 'fw-input'); S.fromInput.value = 'any'; S.fromInput.placeholder = 'any / 10.0.0.0/8';
    S.commentInput = el('input', 'fw-input'); S.commentInput.placeholder = 'kore-web'; S.commentInput.maxLength = 64;
    [['动作', S.actionSel], ['端口', S.portInput], ['协议', S.protoSel], ['来源', S.fromInput], ['备注', S.commentInput]].forEach(function (f) {
      var label = el('label', 'fw-field'); add(label, el('span', 'fw-label', f[0])); add(label, f[1]); add(form, label);
    });
    S.sshWarn = add(form, el('div', 'fw-ssh-warn'));
    S.sshWarn.hidden = true;
    S.sshWarn.textContent = '屏蔽 SSH 端口会导致无法连接服务器，系统会阻止此操作。';
    S.portInput.addEventListener('input', updateSSH); S.actionSel.addEventListener('change', updateSSH);
    var ops = add(formP.panel, el('div', 'fw-form-ops'));
    S.previewBtn = add(ops, el('button', 'btn btn-primary', '预览命令')); S.previewBtn.type = 'button';
    on(S.previewBtn, previewRule);
    S.previewNote = add(ops, el('span', 'fw-preview-hint', '预览只构造命令，确认后才真正执行。'));
    S.previewHost = add(formP.panel, el('div', 'fw-preview-host'));

    // IP 名单与防爆破面板（竞品条目 5）。
    var ipP = panel('IP 白名单 / 黑名单 与 防爆破', 'IPv4 / IPv6 来源，白名单优先'); add(S.root, ipP.panel);
    S.ipNoticeHost = add(ipP.panel, el('div', 'redis-notice-host'));
    var ipDesc = add(ipP.panel, el('p', 'fw-callout-text',
      '允许/拒绝指定来源 IPv4 / IPv6 地址或网段（IPv6 写入 allow6/deny6，规则用 ip6 saddr 匹配）；登录失败达到阈值自动临时封禁。所有变更先预览命令，确认后才执行。',));
    ipDesc.style.padding = '12px 16px 0';
    // 预设（USABILITY §1）：常用内网网段一键填入，高级项折叠为手工填写。
    var presetOps = add(ipP.panel, el('div', 'fw-ops')); presetOps.style.padding = '8px 16px';
    [['公司内网', '10.0.0.0/8', 'office'], ['家庭内网', '192.168.1.0/24', 'home'],
      ['示例 IP', '203.0.113.7', 'example'], ['示例 IPv6', '2001:db8::1', 'example6']].forEach(function (p) {
      var b = add(presetOps, el('button', 'btn btn-ghost', p[0])); b.type = 'button';
      b.title = '一键填入 ' + p[1];
      on(b, function () { applyPreset(p[2]); });
    });
    var ipForm = add(ipP.panel, el('div', 'fw-form'));
    S.ipInput = el('input', 'fw-input'); S.ipInput.type = 'text';
    S.ipInput.placeholder = '203.0.113.7 / 10.0.0.0/8 / 2001:db8::1'; S.ipInput.maxLength = 64;
    S.ipComment = el('input', 'fw-input'); S.ipComment.type = 'text';
    S.ipComment.placeholder = '备注（可选）'; S.ipComment.maxLength = 64;
    var ipFormHint = el('span', 'fw-preview-hint', '填写 IPv4 或 IPv6 地址/网段（如 203.0.113.7、2001:db8::1 或 2001:db8::/32）→ 点下方「预览白名单/黑名单」→ 确认执行。');
    [['IP / 网段（必填）', S.ipInput], ['备注（可选）', S.ipComment]].forEach(function (f) {
      var label = add(ipForm, el('label', 'fw-field'));
      add(label, el('span', 'fw-label', f[0])); add(label, f[1]);
    });
    add(ipForm, ipFormHint);
    var ipOps = add(ipP.panel, el('div', 'fw-form-ops'));
    var allowBtn = add(ipOps, el('button', 'btn btn-primary', '预览白名单')); allowBtn.type = 'button';
    var denyBtn = add(ipOps, el('button', 'btn fw-danger', '预览黑名单')); denyBtn.type = 'button';
    on(allowBtn, function () { startIPAdd('allow'); });
    on(denyBtn, function () { startIPAdd('deny'); });
    S.ipPreviewHost = add(ipP.panel, el('div', 'fw-preview-host'));
    S.ipRemoveHost = add(ipP.panel, el('div', 'fw-delete-host'));
    var bruteBox = add(ipP.panel, el('div', 'fw-callout-warn')); bruteBox.style.margin = '0 16px 12px';
    add(bruteBox, el('div', 'fw-callout-title', '防爆破（登录失败自动封禁）'));
    add(bruteBox, el('p', 'fw-callout-text', '开启后，来自同一 IP 的登录失败累计达到阈值就临时封禁；到期自动解封，无需手工清理。默认失败 5 次封禁 10 分钟。',));
    var bruteForm = add(bruteBox, el('div', 'fw-form')); bruteForm.style.padding = '8px 0 0';
    var enabledLabel = add(bruteForm, el('label', 'field-check'));
    S.bruteEnabled = add(enabledLabel, el('input')); S.bruteEnabled.type = 'checkbox';
    add(enabledLabel, el('span', null, '开启防爆破'));
    S.bruteThreshold = el('input', 'fw-input'); S.bruteThreshold.type = 'number';
    S.bruteThreshold.min = '1'; S.bruteThreshold.max = '1000'; S.bruteThreshold.value = '5';
    S.bruteBanMin = el('input', 'fw-input'); S.bruteBanMin.type = 'number';
    S.bruteBanMin.min = '1'; S.bruteBanMin.max = '1440'; S.bruteBanMin.value = '10';
    [['失败几次后封禁（1–1000）', S.bruteThreshold], ['封禁时长（分钟，1–1440）', S.bruteBanMin]].forEach(function (f) {
      var label = add(bruteForm, el('label', 'fw-field'));
      add(label, el('span', 'fw-label', f[0])); add(label, f[1]);
    });
    S.bruteState = add(bruteBox, el('p', 'fw-callout-text', ''));
    var bruteOps = add(bruteBox, el('div', 'fw-ops')); bruteOps.style.marginTop = '8px';
    var bruteSave = add(bruteOps, el('button', 'btn btn-primary', '保存防爆破设置')); bruteSave.type = 'button';
    on(bruteSave, function () { saveBrute(bruteSave); });
    add(bruteOps, el('span', 'fw-preview-hint', '保存即生效，无需重启。',));
    var ipRulesPanel = panel('当前 IP 规则', ''); add(S.root, ipRulesPanel.panel);
    S.ipRulesHost = add(ipRulesPanel.panel, el('div', 'fw-rules'));
    // ---- 端口转发（F4）----
    var fwdP = panel('端口转发', '本机端口 → 目标地址:端口'); add(S.root, fwdP.panel);
    S.fwdNoticeHost = add(fwdP.panel, el('div', 'redis-notice-host'));
    add(fwdP.panel, el('p', 'fw-callout-text',
      '把本机的一个端口映射到另一台机器的端口（TCP/UDP）。规则写入 kore 自有 nat 表，只管理 kore: 注释段，不动宿主其它转发。' +
      '目标禁止回环与本机自身端口成环。'));
    S.fwdPlaneHost = add(fwdP.panel, el('div'));
    var fwdForm = add(fwdP.panel, el('div', 'fw-form'));
    S.fwdLocalPort = el('input', 'fw-input'); S.fwdLocalPort.type = 'number';
    S.fwdLocalPort.min = '1'; S.fwdLocalPort.max = '65535'; S.fwdLocalPort.placeholder = '8080';
    S.fwdProto = el('select', 'fw-select');
    [['tcp', 'tcp'], ['udp', 'udp']].forEach(function (o) {
      var opt = el('option', null, o[1]); opt.value = o[0]; S.fwdProto.appendChild(opt);
    });
    S.fwdTarget = el('input', 'fw-input'); S.fwdTarget.type = 'text';
    S.fwdTarget.placeholder = '10.0.0.5（目标 IP，不支持主机名）'; S.fwdTarget.maxLength = 64;
    S.fwdTargetPort = el('input', 'fw-input'); S.fwdTargetPort.type = 'number';
    S.fwdTargetPort.min = '1'; S.fwdTargetPort.max = '65535'; S.fwdTargetPort.placeholder = '80';
    S.fwdComment = el('input', 'fw-input'); S.fwdComment.type = 'text';
    S.fwdComment.placeholder = '备注（可选，如 web）'; S.fwdComment.maxLength = 64;
    [['本机端口', S.fwdLocalPort], ['协议', S.fwdProto], ['目标 IP', S.fwdTarget],
      ['目标端口', S.fwdTargetPort], ['备注（可选）', S.fwdComment]].forEach(function (f) {
      var label = add(fwdForm, el('label', 'fw-field'));
      add(label, el('span', 'fw-label', f[0])); add(label, f[1]);
    });
    S.fwdTargetHint = add(fwdForm, el('span', 'fw-preview-hint', ''));
    S.fwdTarget.addEventListener('input', fwdTargetHint);
    var fwdOps = add(fwdP.panel, el('div', 'fw-form-ops'));
    var fwdPreviewBtn = add(fwdOps, el('button', 'btn btn-primary', '预览命令')); fwdPreviewBtn.type = 'button';
    on(fwdPreviewBtn, startFwdAdd);
    add(fwdOps, el('span', 'fw-preview-hint', '预览只构造命令，确认后才真正下发。'));
    S.fwdPreviewHost = add(fwdP.panel, el('div', 'fw-preview-host'));
    S.fwdRemoveHost = add(fwdP.panel, el('div', 'fw-delete-host'));
    var fwdListPanel = panel('当前转发规则', ''); add(S.root, fwdListPanel.panel);
    var fwdRefresh = add(fwdListPanel.meta, el('button', 'btn btn-ghost', '刷新')); fwdRefresh.type = 'button';
    on(fwdRefresh, loadForward);
    S.fwdHost = add(fwdListPanel.panel, el('div', 'fw-rules'));

    // ---- 规则测试（ruleTest）----
    var testP = panel('规则测试', '模拟源 IP + 端口 → 命中判定'); add(S.root, testP.panel);
    add(testP.panel, el('p', 'fw-callout-text',
      '给定来源 IP 与目标端口，看会命中哪条规则、最终放行还是拒绝，并列出完整命中链。' +
      '测试只读取规则做推演，不会执行任何写命令、不改真实防火墙。'));
    var testForm = add(testP.panel, el('div', 'fw-form'));
    S.testSource = el('input', 'fw-input'); S.testSource.type = 'text';
    S.testSource.placeholder = '203.0.113.7'; S.testSource.maxLength = 64; S.testSource.value = '203.0.113.7';
    S.testPort = el('input', 'fw-input'); S.testPort.type = 'number';
    S.testPort.min = '1'; S.testPort.max = '65535'; S.testPort.placeholder = '22';
    S.testProto = el('select', 'fw-select');
    [['tcp', 'tcp'], ['udp', 'udp']].forEach(function (o) {
      var opt = el('option', null, o[1]); opt.value = o[0]; S.testProto.appendChild(opt);
    });
    [['来源 IP', S.testSource], ['目标端口', S.testPort], ['协议', S.testProto]].forEach(function (f) {
      var label = add(testForm, el('label', 'fw-field'));
      add(label, el('span', 'fw-label', f[0])); add(label, f[1]);
    });
    var testOps = add(testP.panel, el('div', 'fw-form-ops'));
    var testBtn = add(testOps, el('button', 'btn btn-primary', '开始测试')); testBtn.type = 'button';
    on(testBtn, runRuleTest);
    add(testOps, el('span', 'fw-preview-hint', '只推演，不改规则。'));
    S.testHost = add(testP.panel, el('div', 'fw-test-host'));

    // ---- 导入 / 导出 / 差异同步（F6）----
    var ioP = panel('规则导入 / 导出 / 差异比对', '只导出 kore 段；导入增量合并；同步只报不改');
    add(S.root, ioP.panel);
    add(ioP.panel, el('p', 'fw-callout-text',
      '导出把 kore 管理的规则段（端口规则、IP 名单、端口转发）打包成 JSON，便于备份或迁移到另一台机器。' +
      '导入只新增缺失项、不覆盖已有规则，冲突会逐条列出。差异比对用于发现「界面有、宿主没有」的分叉。'));
    var ioOps = add(ioP.panel, el('div', 'fw-ops')); ioOps.style.padding = '8px 16px';
    var exportJSON = add(ioOps, el('button', 'btn btn-primary', '导出 JSON')); exportJSON.type = 'button';
    on(exportJSON, function () { doExport('json'); });
    var exportText = add(ioOps, el('button', 'btn btn-ghost', '导出文本')); exportText.type = 'button';
    on(exportText, function () { doExport('text'); });
    var importCheck = add(ioOps, el('button', 'btn btn-ghost', '校验导入（不改）')); importCheck.type = 'button';
    on(importCheck, function () { doImport(true); });
    var importRun = add(ioOps, el('button', 'btn fw-danger', '确认导入')); importRun.type = 'button';
    on(importRun, function () { doImport(false); });
    var syncBtn = add(ioOps, el('button', 'btn btn-ghost', '比对差异')); syncBtn.type = 'button';
    on(syncBtn, doSync);
    S.ioBundleArea = el('textarea', 'fw-input fw-bundle'); S.ioBundleArea.rows = 6;
    S.ioBundleArea.placeholder = '导出后 JSON 会填到这里；从别的机器迁移时把对方的 JSON 粘贴进来，再点「校验导入」';
    var ioLabel = add(ioP.panel, el('label', 'fw-field')); ioLabel.style.padding = '0 16px';
    add(ioLabel, el('span', 'fw-label', '规则包（JSON）')); add(ioLabel, S.ioBundleArea);
    S.ioHost = add(ioP.panel, el('div', 'fw-io-host'));
    S.syncHost = add(ioP.panel, el('div', 'fw-sync-host'));

    // fail-closed：状态回来前先禁用表单，避免"打开就能填、点提交才知道没权限"。
    setFormLocked(true);
    paintStatus(); paintRules(); paintPreview(); paintSwitch(); loadStatus(); loadRules();
    paintBrute(); paintIPRules(); paintIPPreview(); paintIPRemove(); paintIPNotice(); loadIPList();
    // 0.5.0 新面板：首屏即可见（转发列表 / 规则测试说明 / 导入导出说明），
    // 数据在渲染后异步拉取，避免阻塞首屏。
    paintForward(); paintFwdPreview(); paintFwdRemove(); paintFwdNotice(); paintFwdPlane();
    paintRuleTest(); paintIO(); paintSync(); loadForward();
    return { destroy: function () { S.destroyed = true; } };
  }
  window.KoreFirewall = { render: render };
})();
