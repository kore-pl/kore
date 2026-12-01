/* kore 主壳 · 伪静态迁移页签（web/migrate-rewrite.js）——零框架 / 零 CDN / 无外链。
   自包含模块：window.KoreMigrateRewrite = { render(el), mount(el) } → { destroy }。
   主壳懒加载契约要求 render(el)；mount 是给页签范式保留的别名（与 migrate-db 同源）。

   【这个页签解决什么】
   从宝塔 / 1Panel 换到 Kore 时，站点的手写伪静态（rewrite）要一条条抄。本页签只读解析
   源面板的 rewrite 目录 → 逐站点给「能不能搬 / 为什么不能搬 / 目标站点在不在 / 会不会覆盖
   现有规则」→ 勾选后走 site.rewrite.set 受控写入，再 get 回读比对；不一致自动回滚原规则。

   【边界（为什么这样切）】
   · 只读：预览只调 GET /api/v1/migrate/rewrite/preview，后端不写源面板一个字节；
   · 写走受控通道：本页只提交「迁移哪些域名」+「是否确认覆盖」，规则正文由服务端重新解析，
     请求体里带规则正文的写法一律不做（防篡改请求往 vhost 塞任意规则）；
   · 白名单预检与服务端同口径：危险指令（include / proxy_pass / 绝对路径 / .. / ${} 等）
     在预览就标红并给行号，不让人勾选后才失败；
   · 覆盖必须二次确认：目标已有规则的站点单独标黄，确认后才发送 overwrite=true；
   · 回读不一致由后端回滚并如实报告（本页不把「写了」当「生效」）。
   后端 DTO 见 internal/core/httpapi/handlers_migrate_rewrite.go（G-24 显式字段）。 */
(function () {
  'use strict';
  var PREVIEW_URL = '/api/v1/migrate/rewrite/preview';
  var APPLY_URL = '/api/v1/migrate/rewrite/apply';
  var CSS_ID = 'kore-migrate-rewrite-css';

  var S = {
    root: null, gen: 0, destroyed: false,
    panel: 'auto', sourceRoot: '',
    preview: null, previewing: false,
    selected: {}, applying: false, confirmOpen: false,
    result: null, msgEl: null
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function add(parent, child) { parent.appendChild(child); return child; }
  function button(parent, label, cls, fn) {
    var b = add(parent, el('button', 'btn' + (cls ? ' ' + cls : ''), label));
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  }
  function cookie(name) {
    var parts = document.cookie ? document.cookie.split('; ') : [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].indexOf(name + '=') === 0) return decodeURIComponent(parts[i].slice(name.length + 1));
    }
    return '';
  }
  function request(url, method, body) {
    var token = cookie('kore_csrf');
    if (!token) return Promise.reject(new Error('缺少 CSRF 令牌，请刷新页面或重新登录'));
    var init = {
      method: method || 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', 'X-Kore-CSRF': token }
    };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetch(url, init).then(function (res) {
      return res.text().then(function (raw) {
        var data = {};
        if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (!res.ok) {
          var err = new Error(data.message || ('请求失败（HTTP ' + res.status + '）'));
          err.code = data.code || '';
          err.detail = data.detail || '';
          throw err;
        }
        return data;
      });
    });
  }
  function alive(gen) { return !S.destroyed && S.gen === gen; }

  function injectCSS() {
    if (document.getElementById(CSS_ID)) return;
    var style = document.createElement('style');
    style.id = CSS_ID;
    style.textContent = [
      '.kmrw-wrap{display:flex;flex-direction:column;gap:14px}',
      '.kmrw-card{border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:14px;background:var(--panel,#fff)}',
      '.kmrw-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.kmrw-title{font-size:15px;font-weight:600;margin:0}',
      '.kmrw-hint{color:var(--muted,#6b7280);font-size:12px;line-height:1.7;margin:4px 0 0}',
      '.kmrw-row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}',
      '.kmrw-field{display:flex;flex-direction:column;gap:4px;min-width:180px;flex:1 1 200px}',
      '.kmrw-field label{font-size:12px;color:var(--muted,#6b7280)}',
      '.kmrw-field input,.kmrw-field select{min-height:44px;padding:8px 10px;border:1px solid var(--line,#e3e6ea);border-radius:8px;background:var(--panel,#fff);color:inherit;font-size:14px}',
      '.kmrw-btn{min-height:44px;padding:8px 16px;border:1px solid var(--line,#e3e6ea);border-radius:8px;background:var(--panel,#fff);color:inherit;cursor:pointer;font-size:14px}',
      '.kmrw-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.kmrw-btn.primary{background:#2b6cb0;border-color:#2b6cb0;color:#fff}',
      '.kmrw-btn.warn{background:#b7791f;border-color:#b7791f;color:#fff}',
      '.kmrw-kpis{display:flex;gap:10px;flex-wrap:wrap}',
      '.kmrw-kpi{border:1px solid var(--line,#e3e6ea);border-radius:8px;padding:8px 12px;font-size:12px;min-width:104px}',
      '.kmrw-kpi b{display:block;font-size:18px;line-height:1.3}',
      '.kmrw-list{display:flex;flex-direction:column;gap:8px}',
      '.kmrw-site{border:1px solid var(--line,#e3e6ea);border-radius:8px;padding:10px 12px;display:flex;gap:10px;align-items:flex-start}',
      '.kmrw-site.no{opacity:.8}',
      '.kmrw-check{width:24px;height:24px;margin-top:2px;flex:0 0 24px;accent-color:#2b6cb0}',
      '.kmrw-main{flex:1 1 auto;min-width:0}',
      '.kmrw-domain{font-weight:600;font-size:14px;word-break:break-all}',
      '.kmrw-meta{font-size:12px;color:var(--muted,#6b7280);line-height:1.6;margin-top:4px;word-break:break-all}',
      '.kmrw-tag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:11px;margin-right:6px;border:1px solid var(--line,#e3e6ea);white-space:nowrap}',
      '.kmrw-tag.ok{border-color:#2f855a;color:#2f855a}',
      '.kmrw-tag.warn{border-color:#b7791f;color:#b7791f}',
      '.kmrw-tag.bad{border-color:#c53030;color:#c53030}',
      '.kmrw-tag.muted{color:var(--muted,#6b7280)}',
      '.kmrw-note{font-size:12px;color:var(--muted,#6b7280);line-height:1.6;margin-top:4px}',
      '.kmrw-note.warn{color:#b7791f}',
      '.kmrw-note.bad{color:#c53030}',
      '.kmrw-code{margin:6px 0 0;padding:8px 10px;background:var(--bg,#f8f9fa);border-radius:8px;',
      'font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-all;max-height:260px;overflow:auto}',
      '.kmrw-details{margin-top:6px;font-size:12px}',
      '.kmrw-details summary{cursor:pointer;color:var(--muted,#6b7280);min-height:32px;line-height:32px}',
      '.kmrw-msg{font-size:13px;line-height:1.6;padding:8px 10px;border-radius:8px;border:1px solid var(--line,#e3e6ea)}',
      '.kmrw-msg.ok{border-color:#2f855a;color:#2f855a}',
      '.kmrw-msg.bad{border-color:#c53030;color:#c53030}',
      '.kmrw-msg.warn{border-color:#b7791f;color:#b7791f}',
      '.kmrw-empty{text-align:center;padding:18px 10px;color:var(--muted,#6b7280);font-size:13px;line-height:1.8}',
      '.kmrw-summary{font-size:13px;color:var(--muted,#6b7280)}',
      '.kmrw-bar{height:10px;border-radius:999px;background:var(--line,#e3e6ea);overflow:hidden}',
      '.kmrw-bar.indet > i{display:block;height:100%;width:38%;background:#2b6cb0;animation:kmrw-slide 1.1s ease-in-out infinite}',
      '@keyframes kmrw-slide{0%{margin-left:-38%}100%{margin-left:100%}}',
      '@media (max-width:560px){',
      '.kmrw-field{flex-basis:100%;min-width:0}',
      '.kmrw-btn,.kmrw-field input,.kmrw-field select{width:100%}',
      '.kmrw-row > .kmrw-btn{width:auto;flex:1 1 100%}',
      '.kmrw-site{padding:10px}',
      '.kmrw-kpi{flex:1 1 46%}',
      '}'
    ].join('');
    document.head.appendChild(style);
  }

  // ── 挂载 ────────────────────────────────────────────────────────────────
  function mount(root) {
    if (!root) return { destroy: function () {} };
    injectCSS();
    var gen = ++S.gen;
    S.root = root;
    S.destroyed = false;
    S.preview = null;
    S.selected = {};
    S.result = null;
    S.confirmOpen = false;
    S.previewing = false;
    S.applying = false;

    root.textContent = '';
    var wrap = add(root, el('div', 'kmrw-wrap'));

    var head = add(wrap, el('div', 'kmrw-card'));
    var headRow = add(head, el('div', 'kmrw-head'));
    add(headRow, el('h3', 'kmrw-title', '从宝塔 / 1Panel 迁移伪静态'));
    add(head, el('p', 'kmrw-hint',
      '只读解析源面板的 rewrite 目录：先看清「哪些能搬、为什么不能搬、目标站点在不在、会不会覆盖现有规则」，' +
      '再逐站点写入并回读校验。源面板不会被改动；目标已有规则时必须确认覆盖，回读不一致会自动回滚。'));

    var ctrl = add(head, el('div', 'kmrw-row'));
    ctrl.style.marginTop = '10px';
    var panelField = add(ctrl, el('div', 'kmrw-field'));
    add(panelField, el('label', null, '源面板'));
    var panelSel = add(panelField, el('select'));
    [['auto', '自动检测'], ['bt', '宝塔面板'], ['1panel', '1Panel']].forEach(function (item) {
      var opt = add(panelSel, el('option', null, item[1]));
      opt.value = item[0];
    });
    panelSel.value = S.panel;
    var rootField = add(ctrl, el('div', 'kmrw-field'));
    add(rootField, el('label', null, '面板目录或 rewrite 目录（留空自动检测）'));
    var rootInput = add(rootField, el('input'));
    rootInput.type = 'text';
    rootInput.placeholder = '例：/www/server/panel 或 /opt/1panel';
    rootInput.value = S.sourceRoot;
    button(ctrl, '扫描伪静态', 'primary', function () {
      S.panel = panelSel.value;
      S.sourceRoot = rootInput.value.trim();
      preview(gen);
    });

    var body = add(wrap, el('div'));
    var msgHost = add(wrap, el('div'));
    var foot = add(wrap, el('div', 'kmrw-card'));
    foot.style.display = 'none';

    function rerender() { if (alive(gen)) renderBody(body, foot, gen); }
    S._rerender = rerender;
    S._msg = function (text, tone) {
      msgHost.textContent = '';
      if (!text) return;
      add(add(msgHost, el('div', 'kmrw-card')), el('div', 'kmrw-msg ' + (tone || ''), text));
    };
    S._panelSel = panelSel;
    S._rootInput = rootInput;

    renderBody(body, foot, gen);
    return {
      destroy: function () {
        S.destroyed = true;
        S.gen++;
        S._rerender = null;
        S._msg = null;
        if (root) root.textContent = '';
      }
    };
  }

  // ── 预览 ────────────────────────────────────────────────────────────────
  function preview(gen) {
    if (S.previewing) return;
    S.previewing = true;
    S.result = null;
    S.confirmOpen = false;
    if (S._rerender) S._rerender();
    var url = PREVIEW_URL + '?panel=' + encodeURIComponent(S.panel || 'auto');
    if (S.sourceRoot) url += '&root=' + encodeURIComponent(S.sourceRoot);
    if (S._msg) S._msg('正在只读解析源面板的伪静态目录…', 'warn');
    request(url, 'GET').then(function (data) {
      if (!alive(gen)) return;
      S.previewing = false;
      S.preview = data;
      S.selected = {};
      var sites = data.sites || [];
      for (var i = 0; i < sites.length; i++) {
        // 默认可搬且无需覆盖确认的全选；覆盖项必须用户自己勾。
        if (sites[i].importable && !sites[i].overwrite_required) S.selected[sites[i].domain] = true;
      }
      if (S._panelSel && data.panel && data.panel !== 'none') S._panelSel.value = data.panel;
      if (S._msg) S._msg(previewHeadline(data), data.panel === 'none' ? 'warn' : 'ok');
      if (S._rerender) S._rerender();
    }).catch(function (err) {
      if (!alive(gen)) return;
      S.previewing = false;
      S.preview = { sites: [], warnings: [], note: err.message };
      if (S._msg) S._msg('扫描失败：' + err.message + (err.detail ? '（' + err.detail + '）' : ''), 'bad');
      if (S._rerender) S._rerender();
    });
  }

  function previewHeadline(data) {
    if (!data || data.panel === 'none') return data && data.note ? data.note : '没有检测到源面板的伪静态目录';
    var text = '解析完成：共 ' + (data.total || 0) + ' 个站点，其中 ' + (data.importable || 0) + ' 个可迁移';
    if (data.overwrite_count) text += '，' + data.overwrite_count + ' 个会覆盖目标现有规则';
    if (data.site_missing_count) text += '，' + data.site_missing_count + ' 个目标站点不存在';
    if (data.danger_count) text += '，' + data.danger_count + ' 个含危险或非法指令';
    return text + '。';
  }

  // ── 渲染 ────────────────────────────────────────────────────────────────
  function renderBody(body, foot, gen) {
    body.textContent = '';
    foot.textContent = '';
    if (S.previewing) {
      var scanning = add(body, el('div', 'kmrw-card'));
      add(scanning, el('p', 'kmrw-hint', '正在只读解析…（rewrite 目录通常很快）'));
      add(add(scanning, el('div', 'kmrw-bar indet')), el('i'));
      foot.style.display = 'none';
      return;
    }
    var data = S.preview;
    if (!data) {
      var empty = add(body, el('div', 'kmrw-card'));
      var box = add(empty, el('div', 'kmrw-empty'));
      add(box, el('div', null, '还没有扫描。点上面的「扫描伪静态」，Kore 会只读打开源面板的 rewrite 目录。'));
      add(box, el('p', 'kmrw-hint',
        '支持：宝塔面板（vhost/rewrite/<域名>.conf）、1Panel（apps/openresty/openresty/conf/rewrite 或 www/sites/<域名>/rewrite）。'));
      foot.style.display = 'none';
      return;
    }

    var summary = add(body, el('div', 'kmrw-card'));
    var kpis = add(summary, el('div', 'kmrw-kpis'));
    kpi(kpis, '源站点', data.total || 0);
    kpi(kpis, '可迁移', data.importable || 0);
    kpi(kpis, '需确认覆盖', data.overwrite_count || 0);
    kpi(kpis, '已勾选', selectedCount());
    add(summary, el('p', 'kmrw-hint',
      'site 插件：' + (data.plugin_ready ? '可用（能读目标现有规则，迁移后回读校验）' :
        '不可用或未装配——此时可以预览，但迁移会被拒绝（不会半写）')));
    if (data.plugin_note) add(summary, el('p', 'kmrw-note warn', data.plugin_note));
    var warnings = data.warnings || [];
    for (var w = 0; w < warnings.length; w++) add(summary, el('p', 'kmrw-note warn', warnings[w]));

    var sites = data.sites || [];
    if (!sites.length) {
      var none = add(body, el('div', 'kmrw-card'));
      add(none, el('div', 'kmrw-empty', data.note || '源面板没有伪静态规则可迁移。'));
      foot.style.display = 'none';
      return;
    }

    var listCard = add(body, el('div', 'kmrw-card'));
    var listHead = add(listCard, el('div', 'kmrw-head'));
    add(listHead, el('h3', 'kmrw-title', '站点列表（' + sites.length + ' 个）'));
    var ops = add(listHead, el('div', 'kmrw-row'));
    button(ops, '全选可迁移', '', function () {
      for (var i = 0; i < sites.length; i++) {
        if (sites[i].importable) S.selected[sites[i].domain] = true;
      }
      if (S._rerender) S._rerender();
    });
    button(ops, '全不选', '', function () {
      S.selected = {};
      if (S._rerender) S._rerender();
    });
    var list = add(listCard, el('div', 'kmrw-list'));
    for (var i = 0; i < sites.length; i++) add(list, siteCard(sites[i]));
    renderFooter(foot, gen);
  }

  function kpi(host, label, value) {
    var box = add(host, el('div', 'kmrw-kpi'));
    add(box, el('b', null, value));
    add(box, el('span', null, label));
  }

  function selectedCount() {
    var n = 0;
    for (var k in S.selected) if (S.selected[k]) n++;
    return n;
  }

  function statusTone(status) {
    if (status === 'can') return 'ok';
    if (status === 'overwrite' || status === 'up_to_date') return 'warn';
    if (status === 'danger' || status === 'site_missing' || status === 'target_disabled' ||
        status === 'target_error' || status === 'plugin_unavailable') return 'bad';
    return 'muted';
  }

  function siteCard(site) {
    var card = el('div', 'kmrw-site' + (site.importable ? '' : ' no'));
    var box = add(card, el('input', 'kmrw-check'));
    box.type = 'checkbox';
    box.disabled = !site.importable || S.applying;
    box.checked = !!S.selected[site.domain];
    box.addEventListener('change', function () {
      if (box.checked) S.selected[site.domain] = true; else delete S.selected[site.domain];
      if (S._rerender) S._rerender();
    });

    var main = add(card, el('div', 'kmrw-main'));
    var title = add(main, el('div', 'kmrw-domain'));
    add(title, el('span', null, site.domain));
    add(title, el('span', 'kmrw-tag ' + statusTone(site.status), site.status_label || site.status));
    if (site.overwrite_required) add(title, el('span', 'kmrw-tag warn', '覆盖需确认'));

    add(main, el('div', 'kmrw-meta', '源文件：' + (site.conf_path || '—') + ' · ' +
      (site.lines || 0) + ' 行 / ' + (site.bytes || 0) + ' 字节'));
    if (site.target_exists) {
      add(main, el('div', 'kmrw-meta', '目标 vhost：' + (site.target_vhost || '—') +
        ' · 现有规则 ' + (site.target_lines || 0) + ' 行'));
    }

    if (site.text) {
      var details = add(main, el('details', 'kmrw-details'));
      add(details, el('summary', null, '查看源规则'));
      add(details, el('pre', 'kmrw-code', site.text));
    }
    if (site.overwrite_required && site.target_text) {
      var old = add(main, el('details', 'kmrw-details'));
      add(old, el('summary', null, '查看目标现有规则（会被整体覆盖）'));
      add(old, el('pre', 'kmrw-code', site.target_text));
    }
    var issues = site.issues || [];
    for (var i = 0; i < issues.length; i++) {
      var line = issues[i].line ? '第 ' + issues[i].line + ' 行：' : '';
      add(main, el('div', 'kmrw-note bad', '为什么不能迁移：' + line + issues[i].reason));
      if (issues[i].hint) add(main, el('div', 'kmrw-note', '怎么办：' + issues[i].hint));
    }
    var notes = site.notes || [];
    for (var j = 0; j < notes.length; j++) add(main, el('div', 'kmrw-note', notes[j]));
    return card;
  }

  // ── 底部：迁移 / 覆盖确认 / 结果 ────────────────────────────────────────
  function renderFooter(foot, gen) {
    foot.style.display = 'block';
    foot.textContent = '';
    if (S.applying) {
      add(foot, el('h3', 'kmrw-title', '正在写入目标站点'));
      add(foot, el('p', 'kmrw-hint',
        '迁移期间请勿关闭页面；每个站点写完都会自动回读，回读不一致会自动回滚。已提交 ' +
        Math.max(selectedCount(), 1) + ' 个站点。'));
      add(add(foot, el('div', 'kmrw-bar indet')), el('i'));
      return;
    }
    if (S.result) { renderResult(foot, gen); return; }

    var n = selectedCount();
    var overwriteCount = selectedOverwriteCount();
    if (S.confirmOpen) {
      add(foot, el('h3', 'kmrw-title', '确认迁移 ' + n + ' 个站点的伪静态？'));
      if (overwriteCount > 0) {
        add(foot, el('p', 'kmrw-note warn',
          '其中 ' + overwriteCount + ' 个目标站点已有规则，将被整体覆盖；回读不一致时会自动回滚原规则。'));
      } else {
        add(foot, el('p', 'kmrw-hint', '将写入目标站点 vhost 的内联受管块，写入后自动回读校验。'));
      }
      var row = add(foot, el('div', 'kmrw-row'));
      button(row, overwriteCount > 0 ? '确认覆盖并迁移' : '确认迁移', 'primary', function () { apply(gen); });
      button(row, '再看一眼', '', function () {
        S.confirmOpen = false;
        if (S._rerender) S._rerender();
      });
      return;
    }
    add(foot, el('p', 'kmrw-summary', '已勾选 ' + n + ' 个可迁移站点。'));
    var row2 = add(foot, el('div', 'kmrw-row'));
    var go = button(row2, '开始迁移', 'primary', function () {
      if (selectedCount() === 0) {
        if (S._msg) S._msg('还没有勾选站点：请在上面的列表里勾选要迁移的伪静态。', 'warn');
        return;
      }
      S.confirmOpen = true;
      if (S._rerender) S._rerender();
    });
    go.disabled = n === 0;
  }

  function selectedOverwriteCount() {
    var n = 0;
    var sites = (S.preview && S.preview.sites) || [];
    for (var i = 0; i < sites.length; i++) {
      if (sites[i].overwrite_required && S.selected[sites[i].domain]) n++;
    }
    return n;
  }

  function apply(gen) {
    if (S.applying) return;
    S.confirmOpen = false;
    S.applying = true;
    S.result = null;
    var domains = [];
    for (var k in S.selected) if (S.selected[k]) domains.push(k);
    if (S._msg) S._msg('正在迁移 ' + domains.length + ' 个站点的伪静态…', 'warn');
    if (S._rerender) S._rerender();
    request(APPLY_URL, 'POST', {
      root: S.sourceRoot, panel: S.panel || 'auto',
      domains: domains, overwrite: selectedOverwriteCount() > 0
    }).then(function (data) {
      if (!alive(gen)) return;
      S.applying = false;
      S.result = data;
      if (S._msg) S._msg(data.message || '迁移完成', data.failed > 0 || data.rolled_back > 0 ? 'bad' : 'ok');
      if (S._rerender) S._rerender();
    }).catch(function (err) {
      if (!alive(gen)) return;
      S.applying = false;
      S.result = {
        applied: false, message: '迁移失败：' + err.message + (err.detail ? '（' + err.detail + '）' : ''),
        total: 0, succeeded: 0, overwritten: 0, up_to_date: 0, rolled_back: 0, failed: 0,
        items: [], warnings: []
      };
      if (S._msg) S._msg(S.result.message, 'bad');
      if (S._rerender) S._rerender();
    });
  }

  function renderResult(foot, gen) {
    var r = S.result || {};
    add(foot, el('h3', 'kmrw-title', '迁移结果'));
    var kpis = add(foot, el('div', 'kmrw-kpis'));
    kpi(kpis, '成功', r.succeeded || 0);
    kpi(kpis, '其中覆盖', r.overwritten || 0);
    kpi(kpis, '跳过（已一致）', r.up_to_date || 0);
    kpi(kpis, '回滚', r.rolled_back || 0);
    kpi(kpis, '失败', r.failed || 0);
    add(foot, el('p', 'kmrw-summary', r.message || ''));
    var items = r.items || [];
    if (items.length) {
      var list = add(foot, el('div', 'kmrw-list'));
      list.style.marginTop = '10px';
      for (var i = 0; i < items.length; i++) list.appendChild(resultRow(items[i]));
    }
    var warns = r.warnings || [];
    for (var w = 0; w < warns.length; w++) add(foot, el('p', 'kmrw-note warn', warns[w]));
    var row = add(foot, el('div', 'kmrw-row'));
    row.style.marginTop = '10px';
    button(row, '重新扫描', '', function () {
      S.result = null;
      preview(gen);
    });
    button(row, '去网站页看看', 'primary', function () {
      if (window.KoreShell && typeof window.KoreShell.navigate === 'function') {
        window.KoreShell.navigate('sites');
      } else {
        window.location.hash = '#/sites';
      }
    });
  }

  function resultRow(item) {
    var ok = item.action === 'applied' || item.action === 'overwritten' || item.action === 'up_to_date';
    var row = el('div', 'kmrw-site' + (ok ? '' : ' no'));
    var main = add(row, el('div', 'kmrw-main'));
    var head = add(main, el('div', 'kmrw-domain'));
    add(head, el('span', null, item.domain));
    var label = item.action === 'applied' ? '已写入' :
      item.action === 'overwritten' ? '已覆盖' :
        item.action === 'up_to_date' ? '已一致，跳过' :
          item.action === 'rolled_back' ? '已回滚' : '失败';
    var tone = ok ? (item.action === 'overwritten' ? 'warn' : 'ok') : 'bad';
    add(head, el('span', 'kmrw-tag ' + tone, label));
    if (item.action === 'applied' || item.action === 'overwritten') {
      add(head, el('span', 'kmrw-tag ' + (item.verified ? 'ok' : 'bad'),
        item.verified ? '回读命中' : '未校验'));
    }
    if (item.vhost_path) add(main, el('div', 'kmrw-meta', '落点：' + item.vhost_path));
    if (item.lines) add(main, el('div', 'kmrw-meta', '规则 ' + item.lines + ' 行'));
    if (item.reason) add(main, el('div', 'kmrw-note bad', item.reason));
    if (item.hint) add(main, el('div', 'kmrw-note', '怎么办：' + item.hint));
    if (item.note) add(main, el('div', 'kmrw-note warn', item.note));
    return row;
  }

  // render 是主壳 KoreShell.view 懒加载工厂调用的方法名；mount 与它同一实现。
  window.KoreMigrateRewrite = { render: mount, mount: mount };
})();
