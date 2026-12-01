/* kore 主壳 · 数据库迁移页签（web/migrate-db.js）——零框架 / 零 CDN / 无外链。
   自包含模块：window.KoreMigrateDB.mount(el) → { destroy }。
   不依赖、不修改 web/migrate.js：主壳只要在「配置迁移」页里给一个容器并调用 mount 即可
   （接线方式见 .agents/verify/mig-db.md）。

   能力：
     1) 填源面板元数据库路径（宝塔 /www/server/panel/data/default.db、1Panel /opt/1panel/db/1Panel.db）
        → 预览：逐库给「能不能搬 + 为什么 + 怎么办」，并显示目标插件/连接状态；
     2) 勾选可搬的库 → 页面内二次确认 → 应用（建库 / 建账号 / 授权 / 回读）；
     3) 结果按步骤展示：建了什么、跳过了什么、回滚了什么、回读是否真的存在；
     4) 口令红线：源库口令不读取，界面只显示「需重置口令」，绝不让用户以为拿到了旧口令。

   接口（服务端见 internal/core/httpapi/handlers_migrate_db.go）：
     POST /api/v1/migrate/db/preview  {path,panel,instance}
     POST /api/v1/migrate/db/apply    {path,panel,instance,databases:[{name,engine}]}
   两个端点都要 system:admin；CSRF 走 kore_csrf cookie + X-Kore-CSRF 头（与主壳其它模块一致）。 */
(function () {
  'use strict';

  var PREVIEW_URL = '/api/v1/migrate/db/preview';
  var APPLY_URL = '/api/v1/migrate/db/apply';
  var CSS_ID = 'kore-migrate-db-css';

  var S = {
    root: null, destroyed: false, busy: false,
    preview: null, selected: {}, msg: null, msgTone: '',
    form: null, panelSel: null, pathInput: null, instanceInput: null,
    targetsHost: null, tableHost: null, confirmHost: null, resultHost: null,
    confirm: false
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
    var parts = document.cookie ? document.cookie.split(';') : [];
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].trim();
      if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    }
    return '';
  }
  function request(url, body) {
    var token = cookie('kore_csrf');
    if (!token) return Promise.reject(new Error('缺少 CSRF 令牌，请刷新页面或重新登录'));
    return fetch(url, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: {
        Accept: 'application/json', 'Content-Type': 'application/json',
        'X-Kore-CSRF': token
      },
      body: JSON.stringify(body || {})
    }).then(function (res) {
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
  function setMsg(text, tone) {
    if (!S.msg) return;
    S.msg.textContent = text || '';
    S.msg.className = 'migdb-msg ' +
      (tone === 'fail' ? 'migdb-fail' : tone === 'ok' ? 'migdb-ok' : 'migdb-muted');
  }
  function clear(node) { if (node) node.textContent = ''; }

  function injectCSS() {
    if (document.getElementById(CSS_ID)) return;
    var style = el('style');
    style.id = CSS_ID;
    style.textContent = [
      '.migdb-wrap{display:grid;grid-template-columns:1fr;gap:var(--kore-space-3,12px);padding:var(--kore-space-4,16px);}',
      '.migdb-h2{margin:0;font-size:var(--kore-font-16,16px);font-weight:600;}',
      '.migdb-sub{margin:0;color:var(--kore-text-2);font-size:var(--kore-font-12,12px);line-height:1.7;}',
      '.migdb-msg{min-height:20px;font-size:var(--kore-font-12,12px);word-break:break-word;}',
      '.migdb-muted{color:var(--kore-text-2);}.migdb-ok{color:var(--kore-success,#2f9e44);}',
      '.migdb-fail{color:var(--kore-danger,#e03131);}',
      '.migdb-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:var(--kore-space-2,8px);align-items:end;}',
      '.migdb-field{display:grid;gap:4px;font-size:var(--kore-font-12,12px);}',
      '.migdb-field label{color:var(--kore-text-2);}',
      '.migdb-field input,.migdb-field select{min-height:44px;padding:8px 10px;border:1px solid var(--kore-border-2);',
      'border-radius:var(--kore-radius-container,8px);background:var(--kore-bg-1,#fff);color:var(--kore-text-1);font-size:14px;}',
      '.migdb-ops{display:flex;flex-wrap:wrap;gap:var(--kore-space-2,8px);align-items:center;}',
      '.migdb-ops .btn{min-height:44px;padding:8px 16px;touch-action:manipulation;}',
      '.migdb-warn{margin:6px 0;padding:8px 12px;background:var(--kore-warning-bg,#fff4e6);',
      'border-radius:var(--kore-radius-container,8px);font-size:var(--kore-font-12,12px);line-height:1.6;}',
      '.migdb-note{margin:6px 0;padding:8px 12px;background:var(--kore-bg-2,#f8f9fa);',
      'border-radius:var(--kore-radius-container,8px);font-size:var(--kore-font-12,12px);line-height:1.6;color:var(--kore-text-2);}',
      '.migdb-table-host{overflow-x:auto;}',
      '.migdb-table{width:100%;min-width:720px;border-collapse:collapse;font-size:var(--kore-font-13,13px);}',
      '.migdb-table th{text-align:left;padding:8px 12px;color:var(--kore-text-2);font-size:var(--kore-font-12,12px);',
      'font-weight:400;white-space:nowrap;border-bottom:1px solid var(--kore-border-2);}',
      '.migdb-table td{padding:8px 12px;vertical-align:top;word-break:break-word;border-top:1px solid var(--kore-border-2);}',
      '.migdb-table tr:first-child td{border-top:0;}',
      '.migdb-check{min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;}',
      '.migdb-badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;white-space:nowrap;}',
      '.migdb-badge-ready{background:var(--kore-success-bg,#e6fcf5);color:var(--kore-success,#2f9e44);}',
      '.migdb-badge-exists{background:var(--kore-bg-2,#f1f3f5);color:var(--kore-text-2);}',
      '.migdb-badge-blocked{background:var(--kore-danger-bg,#fff5f5);color:var(--kore-danger,#e03131);}',
      '.migdb-badge-done{background:var(--kore-success-bg,#e6fcf5);color:var(--kore-success,#2f9e44);}',
      '.migdb-badge-skip{background:var(--kore-bg-2,#f1f3f5);color:var(--kore-text-2);}',
      '.migdb-badge-fail{background:var(--kore-danger-bg,#fff5f5);color:var(--kore-danger,#e03131);}',
      '.migdb-badge-reset{background:var(--kore-warning-bg,#fff4e6);color:var(--kore-warning,#e8590c);}',
      '.migdb-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;word-break:break-all;}',
      '.migdb-target{border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-container,8px);padding:8px 12px;',
      'font-size:var(--kore-font-12,12px);line-height:1.7;}',
      '.migdb-target + .migdb-target{margin-top:8px;}',
      '.migdb-users{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none;}',
      '.migdb-user{background:var(--kore-bg-2,#f8f9fa);border-radius:999px;padding:2px 8px;font-size:11px;}',
      '.migdb-kv{display:grid;grid-template-columns:120px 1fr;gap:6px 12px;margin:0;font-size:var(--kore-font-12,12px);word-break:break-word;}',
      '.migdb-kv dt{color:var(--kore-text-3);}.migdb-kv dd{margin:0;}',
      '.migdb-progress{height:6px;border-radius:999px;background:var(--kore-bg-2,#f1f3f5);overflow:hidden;}',
      '.migdb-progress i{display:block;height:100%;width:35%;background:var(--kore-primary,#1c7ed6);',
      'animation:migdb-slide 1.1s ease-in-out infinite;border-radius:999px;}',
      '@keyframes migdb-slide{0%{transform:translateX(-100%);}100%{transform:translateX(320%);}}',
      '@media (max-width:639px){.migdb-kv{grid-template-columns:1fr;}',
      '.migdb-kv dt{margin-top:6px;}.migdb-table{min-width:560px;}}'
    ].join('');
    document.head.appendChild(style);
  }

  // panel(parent, title, meta)：建面板并挂到 parent；全部调用点都是三参形态，
  // 早期实现漏了 parent 形参，导致表单/结果区挂在游离节点上（接线后整页只剩标题）。
  function panel(parent, title, meta) {
    var host = el('section', 'panel');
    var head = add(host, el('div', 'panel-head'));
    add(head, el('span', 'panel-title', title));
    if (meta) add(head, el('span', 'panel-meta', meta));
    if (parent) parent.appendChild(host);
    return host;
  }

  function badge(text, kind) {
    return el('span', 'migdb-badge migdb-badge-' + kind, text);
  }

  function statusBadge(status) {
    if (status === 'ready') return badge('可搬', 'ready');
    if (status === 'exists') return badge('已存在·跳过', 'exists');
    return badge('不可搬', 'blocked');
  }

  // ── 表单 ────────────────────────────────────────────────────────────────
  function buildForm(wrap) {
    var box = panel(wrap, '源与目标', '只读解析源库 · 目标端只读预检');
    var form = add(box, el('div', 'migdb-form'));
    S.form = form;

    var pathField = add(form, el('div', 'migdb-field'));
    add(pathField, el('label', null, '源面板元数据库（绝对路径）'));
    S.pathInput = add(pathField, el('input'));
    S.pathInput.type = 'text';
    S.pathInput.spellcheck = false;
    S.pathInput.placeholder = '/www/server/panel/data/default.db 或 /opt/1panel/db/1Panel.db';
    S.pathInput.setAttribute('aria-label', '源面板元数据库绝对路径');

    var panelField = add(form, el('div', 'migdb-field'));
    add(panelField, el('label', null, '来源面板'));
    S.panelSel = add(panelField, el('select'));
    S.panelSel.setAttribute('aria-label', '来源面板');
    [['auto', '自动识别'], ['bt', '宝塔面板'], ['1panel', '1Panel']].forEach(function (item) {
      var opt = el('option', null, item[1]);
      opt.value = item[0];
      S.panelSel.appendChild(opt);
    });

    var instanceField = add(form, el('div', 'migdb-field'));
    add(instanceField, el('label', null, '目标连接名（可留空，默认用 default 连接）'));
    S.instanceInput = add(instanceField, el('input'));
    S.instanceInput.type = 'text';
    S.instanceInput.placeholder = '留空 = 使用插件里的 default 连接或第一个可用连接';
    S.instanceInput.setAttribute('aria-label', '目标数据库连接名（插件内的连接标识）');
    add(instanceField, el('p', 'migdb-note',
      '连接名来自目标数据库插件的连接配置，通常是 default；留空时自动用 default，' +
      '没有 default 时用第一个可用连接。已有连接名可在「数据库」页查看。'));

    var ops = add(box, el('div', 'migdb-ops'));
    button(ops, '预览能否迁移', 'btn-primary', doPreview);
    add(box, el('p', 'migdb-sub',
      '只读：本页不会修改源面板文件；预览只读取目标端现有库列表。宝塔的库与账号在 data/default.db，' +
      '1Panel 在 db/1Panel.db。若面板装在别处，填它的 .db 绝对路径即可。' +
      '口令不会被读取——迁移后账号需要重置口令才能登录。'));
  }

  // ── 预览 ────────────────────────────────────────────────────────────────
  function doPreview() {
    if (S.busy) return;
    var path = (S.pathInput && S.pathInput.value || '').trim();
    if (!path) { setMsg('请先填写源面板元数据库的绝对路径', 'fail'); return; }
    S.busy = true; S.preview = null; S.selected = {}; S.confirm = false;
    clear(S.targetsHost); clear(S.tableHost); clear(S.confirmHost); clear(S.resultHost);
    setMsg('正在只读解析源库并读取目标端现有库…');
    request(PREVIEW_URL, {
      path: path, panel: S.panelSel ? S.panelSel.value : 'auto',
      instance: (S.instanceInput && S.instanceInput.value || '').trim()
    }).then(function (body) {
      if (S.destroyed) return;
      S.preview = body;
      (body.databases || []).forEach(function (item) {
        if (item.status === 'ready') S.selected[keyOf(item)] = true;
      });
      paintTargets();
      paintTable();
      paintConfirm();
      var ready = body.ready_count || 0;
      if (ready === 0) {
        setMsg('没有可直接迁移的库：请按下方每个库的「为什么 / 怎么办」处理后重新预览', 'fail');
      } else {
        setMsg('识别到 ' + (body.databases || []).length + ' 个库，其中 ' + ready +
          ' 个可直接迁移；已默认勾选可搬的库', 'ok');
      }
    }, function (err) {
      if (S.destroyed) return;
      setMsg('预览失败：' + err.message + (err.detail ? '（' + err.detail + '）' : '') +
        '。怎么办：确认路径指向面板的 .db 文件、且当前账号有读权限', 'fail');
    }).then(function () { S.busy = false; });
  }

  function keyOf(item) { return item.engine + '|' + item.name; }

  function paintTargets() {
    clear(S.targetsHost);
    if (!S.preview) return;
    var box = panel(S.targetsHost, '目标端状态', '插件 / 连接 / 连通性');
    var targets = S.preview.targets || [];
    if (!targets.length) {
      add(box, el('p', 'migdb-note', '源库里没有识别到数据库记录，因此没有目标端可检查。'));
      return;
    }
    targets.forEach(function (t) {
      var row = add(box, el('div', 'migdb-target'));
      var dl = add(row, el('dl', 'migdb-kv'));
      kv(dl, '目标插件', t.plugin || '—');
      kv(dl, '安装 / 启用', (t.installed ? '已安装' : '未安装') + ' / ' + (t.enabled ? '已启用' : '未启用'));
      kv(dl, '连接', t.instance || '—');
      kv(dl, '连通性', t.reachable ? '可达' : '不可达');
      kv(dl, '已有库', String((t.existing || []).length) + ' 个');
      if (t.reason) add(row, el('p', 'migdb-warn', '状态：' + t.reason));
      if (t.hint) add(row, el('p', 'migdb-note', '怎么办：' + t.hint));
    });
    var src = S.preview.source || {};
    (src.warnings || []).forEach(function (w) { add(box, el('p', 'migdb-warn', '· ' + w)); });
    if (S.preview.note) add(box, el('p', 'migdb-note', S.preview.note));
  }

  function kv(parent, label, value) {
    add(parent, el('dt', null, label));
    add(parent, el('dd', null, value === undefined || value === null || value === '' ? '—' : value));
  }

  function paintTable() {
    clear(S.tableHost);
    if (!S.preview) return;
    var dbs = S.preview.databases || [];
    var box = panel(S.tableHost, '预览：逐库判定', '勾选要迁移的库');
    if (!dbs.length) {
      add(box, el('p', 'migdb-note', '源库里没有可识别的数据库记录。请确认 .db 路径是否正确，或换用面板类型后重试。'));
      return;
    }
    var scroll = add(box, el('div', 'migdb-table-host'));
    var table = add(scroll, el('table', 'migdb-table'));
    table.setAttribute('aria-label', '数据库迁移预览');
    var head = add(add(table, el('thead')), el('tr'));
    ['迁移', '库名', '引擎', '字符集', '状态', '为什么 / 怎么办', '账号'].forEach(function (h) {
      add(head, el('th', null, h));
    });
    var body = add(table, el('tbody'));
    dbs.forEach(function (item) {
      var tr = add(body, el('tr'));
      var checkCell = add(tr, el('td', 'migdb-check'));
      var input = add(checkCell, el('input'));
      input.type = 'checkbox';
      input.checked = !!S.selected[keyOf(item)];
      input.disabled = item.status !== 'ready';
      input.setAttribute('aria-label', '迁移库 ' + item.name);
      input.addEventListener('change', function () {
        S.selected[keyOf(item)] = input.checked;
        S.confirm = false;
        paintConfirm();
      });
      add(tr, el('td', 'migdb-code', item.name));
      add(tr, el('td', null, item.engine_label || item.engine));
      add(tr, el('td', null, item.charset || '默认'));
      add(tr, el('td', null, '')).appendChild(statusBadge(item.status));
      var why = add(tr, el('td'));
      add(why, el('div', null, item.reason || ''));
      if (item.hint) add(why, el('div', 'migdb-muted', '怎么办：' + item.hint));
      var usersCell = add(tr, el('td'));
      var list = add(usersCell, el('ul', 'migdb-users'));
      var users = item.users || [];
      if (!users.length) {
        add(list, el('li', 'migdb-user', '无账号记录'));
      } else {
        users.forEach(function (u) {
          var li = add(list, el('li', 'migdb-user'));
          li.appendChild(el('span', null, u.name + (u.host ? '@' + u.host : '')));
          if (u.password_reset) {
            li.appendChild(document.createTextNode(' '));
            li.appendChild(badge('需重置口令', 'reset'));
          }
          if (u.status === 'blocked') {
            li.appendChild(document.createTextNode(' '));
            li.appendChild(badge('不可建', 'fail'));
          }
        });
      }
      (users || []).forEach(function (u) {
        if (u.status === 'blocked') add(usersCell, el('p', 'migdb-warn', u.name + '：' + (u.reason || '') + ' 怎么办：' + (u.hint || '')));
      });
    });
    var ops = add(box, el('div', 'migdb-ops'));
    button(ops, '应用勾选的库', 'btn-primary', function () {
      var count = selectedCount();
      if (!count) { setMsg('请先勾选至少一个「可搬」的库', 'fail'); return; }
      S.confirm = true;
      paintConfirm();
    });
    add(box, el('p', 'migdb-sub',
      '只迁移库、账号与授权，不迁移表数据（表数据用数据库插件的导出 / 导入）。' +
      '已存在的同名库会被跳过且不改动；本次新建的对象在失败时会按逆序回滚。'));
  }

  function selectedCount() {
    var n = 0;
    var dbs = (S.preview && S.preview.databases) || [];
    dbs.forEach(function (item) { if (S.selected[keyOf(item)]) n++; });
    return n;
  }

  function paintConfirm() {
    clear(S.confirmHost);
    if (!S.confirm || !S.preview) return;
    var count = selectedCount();
    if (!count) return;
    var box = panel(S.confirmHost, '确认导入', '二次确认 · 页面内');
    var names = [];
    (S.preview.databases || []).forEach(function (item) {
      if (S.selected[keyOf(item)]) names.push(item.name + '（' + (item.engine_label || item.engine) + '）');
    });
    add(box, el('p', 'migdb-warn',
      '即将建 ' + count + ' 个库：' + names.join('、') + '。' +
      '账号会用一次性临时口令创建（不回显，之后必须到「数据库」页重置）；' +
      '已存在的同名库跳过；中途失败会回滚本次新建的库与账号。'));
    var ops = add(box, el('div', 'migdb-ops'));
    button(ops, '取消', 'btn-ghost', function () { S.confirm = false; paintConfirm(); });
    button(ops, '确认导入', 'btn-primary', doApply);
  }

  // ── 应用 ────────────────────────────────────────────────────────────────
  function doApply() {
    if (S.busy || !S.preview) return;
    var databases = [];
    (S.preview.databases || []).forEach(function (item) {
      if (S.selected[keyOf(item)]) databases.push({ name: item.name, engine: item.engine });
    });
    if (!databases.length) { setMsg('请先勾选要迁移的库', 'fail'); return; }
    S.busy = true; S.confirm = false;
    paintConfirm();
    clear(S.resultHost);
    var progress = panel(S.resultHost, '导入进行中', '建库 → 建账号 → 授权 → 回读');
    var bar = add(progress, el('div', 'migdb-progress'));
    add(bar, el('i'));
    add(progress, el('p', 'migdb-sub', '正在执行，请勿关闭页面；失败会自动回滚本次新建的对象。'));
    setMsg('正在导入 ' + databases.length + ' 个库…');
    request(APPLY_URL, {
      path: (S.pathInput && S.pathInput.value || '').trim(),
      panel: S.panelSel ? S.panelSel.value : 'auto',
      instance: (S.instanceInput && S.instanceInput.value || '').trim(),
      databases: databases
    }).then(function (body) {
      if (S.destroyed) return;
      paintResult(body);
      if (body.applied) {
        setMsg(body.message + '；' + (body.manual_steps || []).length + ' 项需要你后续处理', 'ok');
        // 结果已落地：勾选态清零，避免重复提交。
        S.selected = {};
        S.confirm = false;
      } else {
        setMsg('导入失败并已回滚：' + body.message, 'fail');
      }
    }, function (err) {
      if (S.destroyed) return;
      clear(S.resultHost);
      setMsg('导入失败：' + err.message + (err.detail ? '（' + err.detail + '）' : '') +
        '。怎么办：先修正上面的原因再重试；若已开始写入，请到「数据库」页核对是否有残留对象', 'fail');
    }).then(function () { S.busy = false; });
  }

  function paintResult(body) {
    clear(S.resultHost);
    var box = panel(S.resultHost, body.applied ? '导入结果' : '导入失败（已回滚）',
      body.applied ? '逐条回读' : '回滚记录');
    var dl = add(box, el('dl', 'migdb-kv'));
    kv(dl, '状态', body.applied ? '已应用' : '未应用');
    kv(dl, '说明', body.message);
    kv(dl, '新建库', (body.created_databases || []).length + ' 个' +
      (body.created_databases && body.created_databases.length ? '（' + body.created_databases.join('、') + '）' : ''));
    kv(dl, '新建账号', (body.created_users || []).length + ' 个' +
      (body.created_users && body.created_users.length ? '（' + body.created_users.join('、') + '）' : ''));
    kv(dl, '跳过', (body.skipped || []).length + ' 个' +
      (body.skipped && body.skipped.length ? '（' + body.skipped.join('、') + '）' : ''));
    kv(dl, '回滚对象', String(body.rolled_back || 0) + ' 个');

    (body.manual_steps || []).forEach(function (step) {
      add(box, el('p', 'migdb-warn', '· ' + step));
    });
    (body.warnings || []).forEach(function (w) {
      add(box, el('p', 'migdb-warn', '· ' + w));
    });

    var steps = body.steps || [];
    if (!steps.length) return;
    var scroll = add(box, el('div', 'migdb-table-host'));
    var table = add(scroll, el('table', 'migdb-table'));
    table.setAttribute('aria-label', '导入步骤与回读结果');
    var head = add(add(table, el('thead')), el('tr'));
    ['步骤', '对象', '结果', '说明', '回读'].forEach(function (h) { add(head, el('th', null, h)); });
    var tbody = add(table, el('tbody'));
    steps.forEach(function (step) {
      var tr = add(tbody, el('tr'));
      add(tr, el('td', null, kindLabel(step.kind) + ' / ' + actionLabel(step.action)));
      add(tr, el('td', 'migdb-code', step.target + (step.engine ? '（' + step.engine + '）' : '')));
      var resultCell = add(tr, el('td'));
      if (step.kind === 'rollback') {
        resultCell.appendChild(badge(step.ok ? '已回滚' : '回滚失败', step.ok ? 'skip' : 'fail'));
      } else if (step.action === 'skip') {
        resultCell.appendChild(badge('跳过', 'skip'));
      } else {
        resultCell.appendChild(badge(step.ok ? '完成' : '失败', step.ok ? 'done' : 'fail'));
      }
      add(tr, el('td', null, step.message || ''));
      var readback = add(tr, el('td'));
      if (step.readback === 'exists') readback.appendChild(badge('回读：存在', 'done'));
      else if (step.readback === 'missing') readback.appendChild(badge('回读：未找到', 'fail'));
      else readback.textContent = '—';
    });
  }

  function kindLabel(kind) {
    var map = { database: '库', user: '账号', grant: '授权', readback: '回读', rollback: '回滚' };
    return map[kind] || kind || '—';
  }
  function actionLabel(action) {
    var map = { create: '新建', skip: '跳过', grant: '授权', verify: '核对', rollback: '删除' };
    return map[action] || action || '—';
  }

  // ── 挂载 ────────────────────────────────────────────────────────────────
  function mount(container) {
    if (!container) throw new Error('KoreMigrateDB.mount 需要一个容器元素');
    S.destroyed = false; S.busy = false; S.preview = null; S.selected = {}; S.confirm = false;
    S.root = container;
    injectCSS();
    container.textContent = '';
    var wrap = add(container, el('div', 'migdb-wrap'));
    add(wrap, el('h2', 'migdb-h2', '数据库迁移'));
    add(wrap, el('p', 'migdb-sub',
      '从宝塔 / 1Panel 的元数据库里只读解析 MySQL / PostgreSQL 的库与账号，先预览「能不能搬、为什么、怎么办」，' +
      '确认后再经数据库插件建库、建账号、授权，并逐库回读核对。'));
    S.msg = add(wrap, el('div', 'migdb-msg migdb-muted'));
    buildForm(wrap);
    S.targetsHost = add(wrap, el('div'));
    S.tableHost = add(wrap, el('div'));
    S.confirmHost = add(wrap, el('div'));
    S.resultHost = add(wrap, el('div'));
    setMsg('填好源库路径后点「预览能否迁移」；本页不会修改源面板，也不会读取源库口令。');
    return {
      destroy: function () {
        S.destroyed = true; S.busy = false;
        S.root = null; S.preview = null; S.selected = {}; S.confirm = false;
        S.msg = null; S.form = null; S.panelSel = null; S.pathInput = null; S.instanceInput = null;
        S.targetsHost = null; S.tableHost = null; S.confirmHost = null; S.resultHost = null;
        if (container) container.textContent = '';
      }
    };
  }

  // mount 是本模块的对外契约；render 是主壳 KoreShell.view 懒加载工厂调用的方法名，
  // 两者同一实现，接线时不需要在壳里加特判。
  window.KoreMigrateDB = { mount: mount, render: mount };
})();
