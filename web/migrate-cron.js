/* kore 主壳 · 计划任务迁移（web/migrate-cron.js）——零框架 / 零 CDN / 无外链。
   window.KoreMigrateCron.mount(el) → { destroy }，由主壳懒加载（不进首屏预算）。

   【这个页签解决什么】
   从宝塔面板 / 1Panel 换到 Kore 时，计划任务要一条条手抄周期和命令，最容易抄错的就是
   「每 N 分钟 / 每周几 / 每月几号」。本页签只读解析对方面板的任务库 → 一次看清哪些能搬、
   周期会翻成什么 cron 表达式、哪些不能搬（为什么 + 怎么办）→ 勾选后逐条写入本机 crontab
   并回读确认。

   【边界（为什么这样切）】
   · 只读：预览只调 GET /api/v1/migrate/cron/preview，后端只读源库，不写源面板一个字节；
   · 写走受控通道：本页只提交「选中哪几条」，命令与周期由服务端重新解析——请求体里带命令
     的写法一律不做（防篡改请求往 crontab 塞任意命令）；
   · 目标面板已装同命令任务时跳过（幂等），不重复执行同一件事；
   · 不猜：周期对不上 cron 五段语法的，前端只展示原始周期与原因，不代用户拍一个近似值；
   · 危险操作可逆性优先：写 crontab 前必须过一次页面内二次确认。
   后端 DTO 见 internal/core/httpapi/handlers_migrate_cron.go（G-24 显式字段）。 */
(function () {
  'use strict';
  var PREVIEW_URL = '/api/v1/migrate/cron/preview';
  var APPLY_URL = '/api/v1/migrate/cron/apply';
  var CSS_ID = 'kore-migrate-cron-css';

  var S = {
    root: null, gen: 0, destroyed: false,
    panel: 'auto', sourceRoot: '',
    preview: null, previewing: false,
    selected: {}, applying: false, confirmOpen: false,
    result: null, msgText: '', msgTone: '', msgEl: null
  };

  // ── 小工具（与 migrate.js / site-migrate.js 同风格：只建 DOM，不写 innerHTML）──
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

  // ── 样式（只注入一次；移动端 44px 触摸目标）──
  function injectCSS() {
    if (document.getElementById(CSS_ID)) return;
    var style = document.createElement('style');
    style.id = CSS_ID;
    style.textContent = [
      '.kmc-wrap{display:flex;flex-direction:column;gap:14px}',
      '.kmc-card{border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:14px;background:var(--panel,#fff)}',
      '.kmc-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.kmc-title{font-size:15px;font-weight:600;margin:0}',
      '.kmc-hint{color:var(--muted,#6b7280);font-size:12px;line-height:1.6;margin:4px 0 0}',
      '.kmc-row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}',
      '.kmc-field{display:flex;flex-direction:column;gap:4px;min-width:180px;flex:1 1 200px}',
      '.kmc-field label{font-size:12px;color:var(--muted,#6b7280)}',
      '.kmc-field input,.kmc-field select{min-height:44px;padding:8px 10px;border:1px solid var(--line,#e3e6ea);border-radius:8px;background:var(--panel,#fff);color:inherit;font-size:14px}',
      '.kmc-btn{min-height:44px;padding:8px 16px;border:1px solid var(--line,#e3e6ea);border-radius:8px;background:var(--panel,#fff);color:inherit;cursor:pointer;font-size:14px}',
      '.kmc-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.kmc-btn.primary{background:#2b6cb0;border-color:#2b6cb0;color:#fff}',
      '.kmc-btn.danger{background:#c53030;border-color:#c53030;color:#fff}',
      '.kmc-kpis{display:flex;gap:10px;flex-wrap:wrap}',
      '.kmc-kpi{border:1px solid var(--line,#e3e6ea);border-radius:8px;padding:8px 12px;font-size:12px;min-width:104px}',
      '.kmc-kpi b{display:block;font-size:18px;line-height:1.3}',
      '.kmc-list{display:flex;flex-direction:column;gap:8px}',
      '.kmc-task{border:1px solid var(--line,#e3e6ea);border-radius:8px;padding:10px 12px;display:flex;gap:10px;align-items:flex-start}',
      '.kmc-task.no{opacity:.78}',
      '.kmc-check{width:24px;height:24px;margin-top:2px;flex:0 0 24px;accent-color:#2b6cb0}',
      '.kmc-task-main{flex:1 1 auto;min-width:0}',
      '.kmc-task-name{font-weight:600;font-size:14px;word-break:break-all}',
      '.kmc-task-cmd{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;word-break:break-all;white-space:pre-wrap;margin-top:4px;color:var(--text,#1f2937)}',
      '.kmc-tag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:11px;margin-right:6px;border:1px solid var(--line,#e3e6ea)}',
      '.kmc-tag.ok{border-color:#2f855a;color:#2f855a}',
      '.kmc-tag.skip{border-color:#b7791f;color:#b7791f}',
      '.kmc-tag.bad{border-color:#c53030;color:#c53030}',
      '.kmc-task-note{font-size:12px;color:var(--muted,#6b7280);line-height:1.6;margin-top:4px}',
      '.kmc-task-note.warn{color:#b7791f}',
      '.kmc-task-note.bad{color:#c53030}',
      '.kmc-bar{height:10px;border-radius:999px;background:var(--line,#e3e6ea);overflow:hidden}',
      '.kmc-bar > i{display:block;height:100%;width:0;background:#2b6cb0;transition:width .2s ease}',
      '.kmc-bar.indet > i{width:38%;animation:kmc-slide 1.1s ease-in-out infinite}',
      '@keyframes kmc-slide{0%{margin-left:-38%}100%{margin-left:100%}}',
      '.kmc-msg{font-size:13px;line-height:1.6;padding:8px 10px;border-radius:8px;border:1px solid var(--line,#e3e6ea)}',
      '.kmc-msg.ok{border-color:#2f855a;color:#2f855a}',
      '.kmc-msg.bad{border-color:#c53030;color:#c53030}',
      '.kmc-msg.warn{border-color:#b7791f;color:#b7791f}',
      '.kmc-empty{text-align:center;padding:18px 10px;color:var(--muted,#6b7280);font-size:13px;line-height:1.8}',
      '.kmc-summary{font-size:13px;color:var(--muted,#6b7280)}',
      '@media (max-width:560px){',
      '.kmc-field{flex-basis:100%;min-width:0}',
      '.kmc-btn,.kmc-field input,.kmc-field select{width:100%}',
      '.kmc-row > .kmc-btn{width:auto;flex:1 1 100%}',
      '.kmc-task{padding:10px}',
      '.kmc-kpi{flex:1 1 46%}',
      '}'
    ].join('');
    document.head.appendChild(style);
  }

  // ── 渲染：外壳 ──────────────────────────────────────────────────────────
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

    root.textContent = '';
    var wrap = add(root, el('div', 'kmc-wrap'));

    var head = add(wrap, el('div', 'kmc-card'));
    var headRow = add(head, el('div', 'kmc-head'));
    add(headRow, el('h3', 'kmc-title', '从宝塔 / 1Panel 迁移计划任务'));
    add(head, el('p', 'kmc-hint',
      '只读解析源面板的任务库：先看清「哪些能搬、周期会变成什么、为什么搬不了」，再逐条写入本机 crontab 并回读确认。' +
      '源面板不会被改动；本机已有的同命令任务会自动跳过，不会重复执行。'));

    var ctrl = add(head, el('div', 'kmc-row'));
    ctrl.style.marginTop = '10px';
    var panelField = add(ctrl, el('div', 'kmc-field'));
    add(panelField, el('label', null, '源面板'));
    var panelSel = add(panelField, el('select'));
    [['auto', '自动检测'], ['bt', '宝塔面板'], ['1panel', '1Panel']].forEach(function (item) {
      var opt = add(panelSel, el('option', null, item[1]));
      opt.value = item[0];
    });
    panelSel.value = S.panel;
    var rootField = add(ctrl, el('div', 'kmc-field'));
    add(rootField, el('label', null, '面板目录或任务库文件（留空自动检测）'));
    var rootInput = add(rootField, el('input'));
    rootInput.type = 'text';
    rootInput.placeholder = '例：/www/server/panel 或 /opt/1panel';
    rootInput.value = S.sourceRoot;
    button(ctrl, '扫描任务', 'primary', function () {
      S.panel = panelSel.value;
      S.sourceRoot = rootInput.value.trim();
      preview(gen, false);
    });

    var body = add(wrap, el('div'));
    var msgHost = add(wrap, el('div'));
    var foot = add(wrap, el('div', 'kmc-card'));
    foot.style.display = 'none';
    var listHost = add(body, el('div'));

    function rerender() {
      if (!alive(gen)) return;
      renderBody(listHost, foot, gen);
    }

    // 首次渲染空状态；用户点「扫描任务」才发起只读请求（不自动扫，避免无谓读取源库）。
    renderEmpty(listHost, foot);
    S._rerender = rerender;
    S._msg = function (text, tone) { showMsg(msgHost, text, tone); };
    S._panelSel = panelSel;
    S._rootInput = rootInput;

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

  // ── 预览请求 ────────────────────────────────────────────────────────────
  function preview(gen, keepResult) {
    if (S.previewing) return;
    S.previewing = true;
    if (!keepResult) S.result = null;
    S.confirmOpen = false;
    if (S._rerender) S._rerender();
    var url = PREVIEW_URL + '?panel=' + encodeURIComponent(S.panel || 'auto');
    if (S.sourceRoot) url += '&root=' + encodeURIComponent(S.sourceRoot);
    if (S._msg) S._msg('正在只读解析源面板的任务库…', 'warn');
    request(url, 'GET').then(function (data) {
      if (!alive(gen)) return;
      S.previewing = false;
      S.preview = data;
      S.selected = {};
      for (var i = 0; i < (data.tasks || []).length; i++) {
        var t = data.tasks[i];
        if (t.importable) S.selected[t.id] = true; // 默认可搬迁的全选，用户可取消
      }
      if (S._panelSel && data.panel && data.panel !== 'none') S._panelSel.value = data.panel;
      if (S._msg) S._msg(previewHeadline(data), data.panel === 'none' ? 'warn' : 'ok');
      if (S._rerender) S._rerender();
    }).catch(function (err) {
      if (!alive(gen)) return;
      S.previewing = false;
      S.preview = { tasks: [], warnings: [], note: err.message };
      if (S._msg) S._msg('扫描失败：' + err.message + (err.detail ? '（' + err.detail + '）' : ''), 'bad');
      if (S._rerender) S._rerender();
    });
  }

  function previewHeadline(data) {
    if (!data || data.panel === 'none') return data && data.note ? data.note : '没有检测到源面板的任务库';
    return '解析完成：共 ' + (data.total || 0) + ' 条任务，其中 ' + (data.importable || 0) +
      ' 条可迁移；本机 crontab 现有 ' + (data.existing_count || 0) + ' 条任务。';
  }

  function showMsg(host, text, tone) {
    if (!host) return;
    host.textContent = '';
    if (!text) return;
    add(host, el('div', 'kmc-card')).appendChild(el('div', 'kmc-msg ' + (tone || ''), text));
  }

  // ── 渲染：空 / 扫描中 / 结果 ────────────────────────────────────────────
  function renderEmpty(listHost, foot) {
    listHost.textContent = '';
    var card = add(listHost, el('div', 'kmc-card'));
    var empty = add(card, el('div', 'kmc-empty'));
    add(empty, el('div', null, '还没有扫描。点上面的「扫描任务」，Kore 会只读打开源面板的任务库。'));
    add(empty, el('p', 'kmc-hint', '支持：宝塔面板（data/db/crontab.db 或 data/default.db 的 crontab 表）、' +
      '1Panel（db/1Panel.db 的 cronjobs 表）。'));
    foot.style.display = 'none';
  }

  function renderScanning(listHost, foot) {
    listHost.textContent = '';
    var card = add(listHost, el('div', 'kmc-card'));
    add(card, el('p', 'kmc-hint', '正在只读解析…（大库可能需要几秒）'));
    var bar = add(card, el('div', 'kmc-bar indet'));
    add(bar, el('i'));
    foot.style.display = 'none';
  }

  function renderBody(listHost, foot, gen) {
    listHost.textContent = '';
    foot.textContent = '';
    if (S.previewing) { renderScanning(listHost, foot); return; }
    var data = S.preview;
    if (!data) { renderEmpty(listHost, foot); return; }

    var warnings = (data.warnings || []).concat(data.cron_note ? [data.cron_note] : []);

    // 面板探测结果 + 汇总
    var summaryCard = add(listHost, el('div', 'kmc-card'));
    var kpis = add(summaryCard, el('div', 'kmc-kpis'));
    kpi(kpis, '源任务', data.total || 0);
    kpi(kpis, '可迁移', data.importable || 0);
    kpi(kpis, '本机已有同命令', duplicateCount(data));
    kpi(kpis, '已勾选', selectedCount());
    add(summaryCard, el('p', 'kmc-hint',
      'cron 插件：' + (data.cron_ready ? '可用（能读本机 crontab，导入后可回读校验）' :
        '不可用或未装配——此时可以预览，但导入会被拒绝（不会半写）')));
    for (var w = 0; w < warnings.length; w++) {
      add(summaryCard, el('p', 'kmc-task-note warn', warnings[w]));
    }

    var tasks = data.tasks || [];
    if (!tasks.length) {
      var emptyCard = add(listHost, el('div', 'kmc-card'));
      add(emptyCard, el('div', 'kmc-empty', data.note || '源面板的任务库是空的，没有可迁移的任务。'));
      foot.style.display = 'none';
      return;
    }

    // 任务列表（逐条：勾选 + 周期 + 命令 + 状态/原因）
    var listCard = add(listHost, el('div', 'kmc-card'));
    var listHead = add(listCard, el('div', 'kmc-head'));
    add(listHead, el('h3', 'kmc-title', '任务列表（' + tasks.length + ' 条）'));
    var ops = add(listHead, el('div', 'kmc-row'));
    button(ops, '全选可迁移', '', function () {
      var all = true;
      for (var i = 0; i < tasks.length; i++) {
        if (tasks[i].importable && !S.selected[tasks[i].id]) all = false;
      }
      for (var j = 0; j < tasks.length; j++) {
        if (tasks[j].importable) S.selected[tasks[j].id] = all;
      }
      if (S._rerender) S._rerender();
    });
    button(ops, '全不选', '', function () {
      S.selected = {};
      if (S._rerender) S._rerender();
    });

    var list = add(listCard, el('div', 'kmc-list'));
    for (var i = 0; i < tasks.length; i++) add(list, taskCard(tasks[i], gen));

    renderFooter(foot, gen);
  }

  function kpi(host, label, value) {
    var box = add(host, el('div', 'kmc-kpi'));
    add(box, el('b', null, value));
    add(box, el('span', null, label));
  }

  function duplicateCount(data) {
    var n = 0;
    var tasks = (data && data.tasks) || [];
    for (var i = 0; i < tasks.length; i++) if (tasks[i].duplicate) n++;
    return n;
  }

  function selectedCount() {
    var n = 0;
    for (var k in S.selected) if (S.selected[k]) n++;
    return n;
  }

  function taskCard(task, gen) {
    var card = el('div', 'kmc-task' + (task.importable ? '' : ' no'));
    var box = add(card, el('input', 'kmc-check'));
    box.type = 'checkbox';
    box.disabled = !task.importable || S.applying;
    box.checked = !!S.selected[task.id];
    box.addEventListener('change', function () {
      if (box.checked) S.selected[task.id] = true; else delete S.selected[task.id];
      if (S._rerender) S._rerender();
    });
    if (!task.importable) box.checked = false;

    var main = add(card, el('div', 'kmc-task-main'));
    var nameRow = add(main, el('div', 'kmc-task-name'));
    add(nameRow, el('span', null, task.name || '（未命名任务）'));
    if (task.importable) add(nameRow, el('span', 'kmc-tag ok', '可迁移'));
    else add(nameRow, el('span', 'kmc-tag bad', '不能迁移'));
    if (task.duplicate) add(nameRow, el('span', 'kmc-tag skip', '本机已有，会跳过'));
    if (!task.enabled) add(nameRow, el('span', 'kmc-tag', '源侧停用'));

    var sched = task.schedule_ok
      ? (task.schedule_text || '') + '（cron：' + task.schedule + '）'
      : '周期无法直接映射：' + (task.schedule_text || '（未知）');
    add(main, el('div', 'kmc-task-note', '周期：' + sched));
    if (task.schedule_note) add(main, el('div', 'kmc-task-note', task.schedule_note));

    if (task.command) {
      add(main, el('div', 'kmc-task-cmd', task.command));
    } else {
      add(main, el('div', 'kmc-task-note warn', '（源面板没有记录命令正文）'));
    }
    if (task.reason) add(main, el('div', 'kmc-task-note bad', '为什么不能迁移：' + task.reason));
    if (task.hint) add(main, el('div', 'kmc-task-note', '怎么办：' + task.hint));
    if (task.log_note) add(main, el('div', 'kmc-task-note', '日志：' + task.log_note));
    var risks = task.risks || [];
    for (var i = 0; i < risks.length; i++) add(main, el('div', 'kmc-task-note warn', '风险提示：' + risks[i]));
    return card;
  }

  // ── 底部：导入按钮 / 二次确认 / 进度 / 结果 ─────────────────────────────
  function renderFooter(foot, gen) {
    foot.style.display = 'block';
    foot.textContent = '';
    if (S.applying) {
      add(foot, el('h3', 'kmc-title', '正在写入本机 crontab'));
      add(foot, el('p', 'kmc-hint', '写入期间请勿关闭页面；写完后会自动回读确认。已提交 ' + Math.max(selectedCount(), 1) + ' 条。'));
      var bar = add(foot, el('div', 'kmc-bar indet'));
      add(bar, el('i'));
      return;
    }
    if (S.result) { renderResult(foot); return; }

    var n = selectedCount();
    if (S.confirmOpen) {
      add(foot, el('h3', 'kmc-title', '确认导入 ' + n + ' 条任务？'));
      add(foot, el('p', 'kmc-hint',
        '将往本机 crontab 写入这 ' + n + ' 条命令，并按周期开始执行。命令会原样执行（和原面板一样）；' +
        '写入前 cron 插件会自己备份一份 crontab。'));
      var row = add(foot, el('div', 'kmc-row'));
      button(row, '确认导入', 'primary', function () { apply(gen); });
      button(row, '再看一眼', '', function () {
        S.confirmOpen = false;
        if (S._rerender) S._rerender();
      });
      return;
    }
    add(foot, el('p', 'kmc-summary', '已勾选 ' + n + ' 条可迁移任务（不能迁移的不会写入）。'));
    var row2 = add(foot, el('div', 'kmc-row'));
    var go = button(row2, '开始导入', 'primary', function () {
      if (selectedCount() === 0) {
        if (S._msg) S._msg('还没有勾选任务：请在上面的列表里勾选要迁移的任务。', 'warn');
        return;
      }
      S.confirmOpen = true;
      if (S._rerender) S._rerender();
    });
    go.disabled = n === 0;
  }

  function apply(gen) {
    if (S.applying) return;
    S.confirmOpen = false;
    S.applying = true;
    S.result = null;
    var ids = [];
    for (var k in S.selected) if (S.selected[k]) ids.push(k);
    if (S._msg) S._msg('正在写入 ' + ids.length + ' 条任务…', 'warn');
    if (S._rerender) S._rerender();
    request(APPLY_URL, 'POST', { root: S.sourceRoot, panel: S.panel || 'auto', ids: ids })
      .then(function (data) {
        if (!alive(gen)) return;
        S.applying = false;
        S.result = data;
        if (S._msg) {
          S._msg(data.message || '导入完成', data.failed > 0 ? 'bad' : 'ok');
        }
        // 导入后重新扫描一次（保留本次导入结果）：列表里的「本机已有」状态才是最新的。
        preview(gen, true);
      })
      .catch(function (err) {
        if (!alive(gen)) return;
        S.applying = false;
        S.result = {
          applied: false, message: '导入失败：' + err.message + (err.detail ? '（' + err.detail + '）' : ''),
          total: 0, added: 0, skipped: 0, failed: 0, items: [], readback: '', warnings: []
        };
        if (S._msg) S._msg(S.result.message, 'bad');
        if (S._rerender) S._rerender();
      });
  }

  function renderResult(foot) {
    var r = S.result || {};
    add(foot, el('h3', 'kmc-title', '导入结果'));
    var kpis = add(foot, el('div', 'kmc-kpis'));
    kpi(kpis, '新增', r.added || 0);
    kpi(kpis, '跳过（已有）', r.skipped || 0);
    kpi(kpis, '失败', r.failed || 0);
    add(foot, el('p', 'kmc-summary', r.message || ''));
    if (r.readback) add(foot, el('p', 'kmc-hint', '回读：' + r.readback));
    var items = r.items || [];
    if (items.length) {
      var list = add(foot, el('div', 'kmc-list'));
      list.style.marginTop = '10px';
      for (var i = 0; i < items.length; i++) list.appendChild(resultRow(items[i]));
    }
    var warns = r.warnings || [];
    for (var w = 0; w < warns.length; w++) add(foot, el('p', 'kmc-task-note warn', warns[w]));
    var row = add(foot, el('div', 'kmc-row'));
    row.style.marginTop = '10px';
    button(row, '再导入一批', '', function () {
      S.result = null;
      if (S._rerender) S._rerender();
    });
    button(row, '去计划任务页看看', 'primary', function () {
      if (window.KoreShell && typeof window.KoreShell.navigate === 'function') {
        window.KoreShell.navigate('tasks');
      } else {
        window.location.hash = '#/tasks';
      }
    });
  }

  function resultRow(item) {
    var ok = item.action === 'added';
    var row = el('div', 'kmc-task' + (ok ? '' : ' no'));
    var main = add(row, el('div', 'kmc-task-main'));
    var head = add(main, el('div', 'kmc-task-name'));
    add(head, el('span', null, item.name || item.id));
    add(head, el('span', 'kmc-tag ' + (ok ? 'ok' : item.action === 'skipped' ? 'skip' : 'bad'),
      ok ? '已写入' : item.action === 'skipped' ? '已跳过' : '失败'));
    if (ok) {
      add(head, el('span', 'kmc-tag ' + (item.verified ? 'ok' : 'bad'),
        item.verified ? '回读命中' : '未校验'));
    }
    if (ok && item.index >= 0) add(main, el('div', 'kmc-task-note', 'crontab 第 ' + item.index + ' 条'));
    if (item.reason) add(main, el('div', 'kmc-task-note bad', item.reason));
    if (item.hint) add(main, el('div', 'kmc-task-note', '怎么办：' + item.hint));
    if (item.note) add(main, el('div', 'kmc-task-note warn', item.note));
    return row;
  }

  window.KoreMigrateCron = { mount: mount };
})();
