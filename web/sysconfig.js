/* kore 主壳 · 系统设置（web/sysconfig.js）——零框架 / 零 CDN / 无外链。
   调用形态：POST /api/v1/invoke/sysconfig/sysconfig.<verb>（方法名必须带域前缀）。
   只读（全部真实）：overview / hostname.get / timezone.get / swap.get / hosts.get /
     sysctl.get / disk.list / capabilities。
   写入（参数校验完整、执行受宿主协议层限制，见 plugin README）：hostname.set /
     timezone.set / swap.set / hosts.set / sysctl.set / sysctl.persist / disk.mount / disk.umount。
   降级口径：写操作当前一律不可用（E_UNSUPPORTED），本页据 capabilities 的 blockers
   把写控件从一开始就禁用并标注原因——不把「没实现」渲染成「可用后失败」。
   数据来源：sysconfig.overview 一次拉全概览；各页签按需 invoke 对应 get。
   零轮询（G-19）、手机适配触摸目标 ≥44px、不引框架、不放宽首屏预算。 */
(function () {
  'use strict';
  var API = '/api/v1/invoke/sysconfig/sysconfig.';
  var TIMEOUT_MS = 15000;
  var LS_CAPS = 'kore.sysconfig.capabilities.v1';

  function fresh() {
    return {
      root: null, tab: 'overview', caps: null, capsError: '',
      overview: null, ovError: '',
      host: null, hostError: '', tz: null, tzError: '',
      swap: null, swapError: '', hosts: null, hostsError: '', hostsRaw: false,
      sysctl: null, sysctlError: '', disk: null, diskError: '',
      // 写操作（当前一律禁用，只读展示 + 原因）
      writable: {}, blockers: [],
      // 表单态（供通道就绪后启用，当前只读）
      hostForm: '', tzForm: '', swapAction: 'create', swapSize: '', swapPath: '',
      sysctlEdit: {}, hostsDraft: [],
      // 危险操作二次确认
      confirmAction: null, confirmMsg: '',
      busy: false, msg: '', tone: '', destroyed: false
    };
  }
  var S = fresh();

  function el(tag, cls, text) {
    var n = document.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text); return n;
  }
  function add(p, c) { p.appendChild(c); return c; }
  function tr(key, fallback, params) {
    var i18n = window.KoreI18n;
    if (i18n && typeof i18n.t === 'function') { var hit = i18n.t(key, params); if (hit && hit !== key) return hit; }
    var out = fallback === undefined || fallback === null ? key : String(fallback);
    if (params) for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) out = out.split('{' + k + '}').join(String(params[k]));
    return out;
  }
  function on(n, fn, type) { n.addEventListener(type || 'click', fn); return n; }
  function cookie(name) {
    var parts = document.cookie ? document.cookie.split(';') : [];
    for (var i = 0; i < parts.length; i++) { var kv = parts[i].trim(); if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1)); }
    return '';
  }
  function csrf() { return cookie('kore_csrf'); }
  function request(url, body, method) {
    var token = csrf();
    if (!token) return Promise.reject(new Error(tr('sysconfig.err.noCsrf', '缺少 CSRF 令牌，请刷新页面或重新登录')));
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var init = { method: method || 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token },
      body: body === undefined ? undefined : JSON.stringify(body || {}) };
    if (ctrl) init.signal = ctrl.signal;
    return fetch(url, init).then(function (res) {
      return res.text().then(function (raw) {
        if (timer !== null) clearTimeout(timer);
        var data = {}; if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (res.ok) return data;
        var err = new Error(data.message || (tr('sysconfig.err.http', '请求失败（HTTP ') + res.status + '）'));
        err.code = data.code || ''; err.detail = data.detail || ''; err.hint = data.hint || ''; err.status = res.status; throw err;
      });
    }, function (err) {
      if (timer !== null) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error(tr('sysconfig.err.timeout', '请求超时（15 秒）'));
      throw err;
    });
  }
  function invoke(verb, params) { return request(API + verb, params || {}); }

  function fmtBytes(b) {
    if (b === undefined || b === null || isNaN(b) || b < 0) return '—';
    var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    var i = 0; var v = b;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i];
  }
  function fmtPct(p) { return (p === undefined || p === null || isNaN(p)) ? '—' : p.toFixed(1) + '%'; }
  function fmtUptime(seconds) {
    if (!seconds || seconds <= 0) return '—';
    var d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
    if (d > 0) return d + ' 天 ' + h + ' 小时';
    if (h > 0) return h + ' 小时 ' + m + ' 分';
    return m + ' 分';
  }

  function setMsg(text, tone) { S.msg = text || ''; S.tone = tone || ''; var h = S.root && S.root.querySelector('.kore-msg'); if (h) { h.textContent = S.msg; h.className = 'kore-msg' + (S.tone ? ' kore-msg-' + S.tone : ''); } }

  function render(box) {
    S = fresh(); S.root = box;
    box.classList.add('kore-sysconfig');
    var hd = add(box, el('div', 'kore-view-head'));
    add(hd, el('h2', 'kore-view-title', tr('sysconfig.title', '系统设置')));
    add(hd, el('p', 'kore-view-sub', tr('sysconfig.sub', '主机名 / 时区 / Swap / hosts / 内核参数 / 磁盘挂载')));
    add(box, el('div', 'kore-msg'));

    var tabs = add(box, el('div', 'kore-hub-tabs'));
    tabs.setAttribute('role', 'tablist');
    var TAB_DEFS = [
      ['overview', tr('sysconfig.tab.overview', '概览')],
      ['hostname', tr('sysconfig.tab.hostname', '主机名 / 时区')],
      ['swap', tr('sysconfig.tab.swap', 'Swap')],
      ['hosts', tr('sysconfig.tab.hosts', 'hosts')],
      ['sysctl', tr('sysconfig.tab.sysctl', '内核参数')],
      ['disk', tr('sysconfig.tab.disk', '磁盘挂载')]
    ];
    TAB_DEFS.forEach(function (def) {
      var b = add(tabs, el('button', 'kore-hub-tab' + (S.tab === def[0] ? ' is-active' : ''), def[1]));
      b.type = 'button'; b.dataset.tab = def[0];
      on(b, function () { S.tab = def[0]; Array.prototype.forEach.call(tabs.children, function (c) { c.classList.toggle('active', c.dataset.tab === def[0]); }); paintTab(); });
    });
    S.body = add(box, el('div', 'kore-sysconfig-body'));

    loadCaps().then(function () { paintTab(); });
  }

  function loadCaps() {
    return invoke('capabilities').then(function (d) {
      if (S.destroyed) return;
      S.caps = d;
      S.blockers = (d && d.blockers) || [];
      S.writable = {};
      (d && d.methods || []).forEach(function (m) { S.writable[m.method] = m; });
      try { localStorage.setItem(LS_CAPS, JSON.stringify(d)); } catch (e) {}
    }).catch(function (err) {
      if (S.destroyed) return;
      // capabilities 失败时回退本地缓存；仍不可得则假定全只读。
      try { var cached = JSON.parse(localStorage.getItem(LS_CAPS) || 'null'); if (cached) { S.caps = cached; S.blockers = cached.blockers || []; S.writable = {}; (cached.methods || []).forEach(function (m) { S.writable[m.method] = m; }); } } catch (e) {}
      S.capsError = err.message || 'capabilities 加载失败';
    });
  }

  function writeReason(method) {
    var cap = S.writable[method];
    if (cap && cap.reason) return cap.reason;
    return tr('sysconfig.blocked', '写操作当前不可用：宿主协议层未提供受控通道（详见「能力」说明）');
  }
  function isWritable(method) { var cap = S.writable[method]; return !!(cap && cap.available); }

  // 写操作：统一入口。成功后就地刷新对应数据并给成功提示；失败按错误码给可读原因。
  // 不伪装成功——插件侧已做执行后回读校验，这里只负责把结论如实呈现。
  function submitWrite(method, params, okText, reload) {
    if (S.busy) return Promise.resolve();
    S.busy = true;
    setMsg(tr('sysconfig.write.running', '正在执行…'), 'info');
    return invoke(method, params).then(function (data) {
      S.busy = false;
      setMsg(okText, 'ok');
      if (typeof reload === 'function') reload(data);
      return data;
    }).catch(function (err) {
      S.busy = false;
      var why = err.message || tr('sysconfig.write.failed', '执行失败');
      if (err.code === 'E_UNSUPPORTED' || err.code === 'E_NEED_ROOT') {
        why += ' ' + tr('sysconfig.write.blocked', '宿主未开放受控提权通道，请按「能力」页的说明补齐。');
      } else if (err.code === 'E_UPSTREAM') {
        why += ' ' + tr('sysconfig.write.upstream', '命令已执行但回读校验未通过，配置可能未生效。');
      }
      setMsg(why, 'err');
      throw err;
    });
  }
  // 提交按钮：不可写时禁用并挂原因（不是点了才报错）。
  function writeButton(label, method, onClick) {
    var btn = el('button', 'btn btn-primary', label);
    btn.type = 'button';
    if (!isWritable(method)) {
      btn.disabled = true;
      btn.title = writeReason(method);
    } else {
      btn.addEventListener('click', function () { if (!S.busy) onClick(); });
    }
    return btn;
  }

  function paintTab() {
    var body = S.body; if (!body) return;
    body.innerHTML = '';
    switch (S.tab) {
      case 'overview': paintOverview(body); break;
      case 'hostname': paintHostname(body); break;
      case 'swap': paintSwap(body); break;
      case 'hosts': paintHosts(body); break;
      case 'sysctl': paintSysctl(body); break;
      case 'disk': paintDisk(body); break;
    }
    if (S.capsError) setMsg(S.capsError, 'warn');
  }

  // ── 概览 ────────────────────────────────────────────────────────────
  function paintOverview(body) {
    add(body, banner());
    var grid = add(body, el('div', 'kore-sysconfig-grid'));
    var ovCard = add(grid, el('section', 'panel kore-card'));
    add(ovCard, el('h3', 'panel-title', tr('sysconfig.ov.title', '系统概览')));
    var ovBody = add(ovCard, el('div', 'kore-card-body'));
    if (S.ovError) { add(ovBody, el('p', 'kore-empty', S.ovError)); return; }
    if (!S.overview) { add(ovBody, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); loadOverview(); return; }
    var o = S.overview;
    var rows = [
      [tr('sysconfig.hostname', '主机名'), o.host && o.host.hostname || '—'],
      [tr('sysconfig.os', '操作系统'), o.host && o.host.os_name || '—'],
      [tr('sysconfig.kernel', '内核'), o.host && o.host.kernel || '—'],
      [tr('sysconfig.arch', '架构'), o.host && o.host.arch || '—'],
      [tr('sysconfig.uptime', '运行时长'), fmtUptime(o.host && o.host.uptime_s)],
      [tr('sysconfig.cpu', 'CPU'), (o.cpu && o.cpu.model ? o.cpu.model + ' · ' : '') + (o.cpu && o.cpu.cores ? o.cpu.cores + ' 核' : '—')],
      [tr('sysconfig.load', '负载'), o.load ? (o.load.load1 + ' / ' + o.load.load5 + ' / ' + o.load.load15) : '—']
    ];
    add(ovBody, kvTable(rows));

    // 内存条
    add(ovBody, el('h4', 'kore-sub', tr('sysconfig.mem', '内存')));
    add(ovBody, meter(o.memory && o.memory.used_percent, fmtBytes(o.memory && o.memory.used_bytes) + ' / ' + fmtBytes(o.memory && o.memory.total_bytes)));
    add(ovBody, el('h4', 'kore-sub', tr('sysconfig.swap', 'Swap')));
    add(ovBody, meter(o.memory && o.memory.swap_used_percent, fmtBytes(o.memory && o.memory.swap_used_bytes) + ' / ' + fmtBytes(o.memory && o.memory.swap_total_bytes)));

    // 磁盘
    add(ovBody, el('h4', 'kore-sub', tr('sysconfig.disks', '磁盘')));
    var diskTable = add(ovBody, el('table', 'kore-table'));
    var thead = add(diskTable, el('thead'));
    var hr = add(thead, el('tr'));
    ['挂载点', '文件系统', '用量', '可用'].forEach(function (h) { add(hr, el('th', null, h)); });
    var tbody = add(diskTable, el('tbody'));
    (o.disks || []).filter(function (d) { return d.stats_available; }).slice(0, 12).forEach(function (d) {
      var r = add(tbody, el('tr'));
      add(r, el('td', null, d.mount_point));
      add(r, el('td', null, d.fstype));
      add(r, el('td', null, d.used_percent !== undefined && d.used_percent !== null ? d.used_percent.toFixed(1) + '%' : '—'));
      add(r, el('td', null, fmtBytes(d.available_bytes)));
    });
  }
  function loadOverview() {
    invoke('overview').then(function (d) { if (S.destroyed) return; S.overview = d; S.ovError = ''; paintTab(); },
      function (err) { if (S.destroyed) return; S.ovError = err.message || '加载失败'; paintTab(); });
  }
  function banner() {
    var b = el('div', 'kore-sysconfig-banner');
    if (!S.blockers || S.blockers.length === 0) return b;
    add(b, el('strong', null, tr('sysconfig.banner.title', '部分写入不可用')));
    add(b, el('p', null, tr('sysconfig.banner.body', '读写能力按宿主实际条件判定：7 类写入（主机名 / 时区 / sysctl / swap / 挂载 / 卸载 / 受控块写）在受控提权通道就绪时可直接执行并回读校验；通道缺失的项如实拒绝，不伪装成功。') + ' ' + tr('sysconfig.banner.readonly', '下方不可用的写控件已禁用并标注原因。')));
    return b;
  }

  // ── 主机名 / 时区 ────────────────────────────────────────────────────
  function paintHostname(body) {
    add(body, banner());
    var grid = add(body, el('div', 'kore-sysconfig-grid'));
    var hCard = add(grid, el('section', 'panel kore-card'));
    add(hCard, el('h3', 'panel-title', tr('sysconfig.hostname', '主机名')));
    var hb = add(hCard, el('div', 'kore-card-body'));
    if (!S.host) { invoke('hostname.get').then(function (d) { S.host = d; paintTab(); }, function (e) { S.hostError = e.message; paintTab(); }); add(hb, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); }
    else {
      add(hb, kvTable([[tr('sysconfig.hostname', '主机名'), S.host.hostname || '—'], [tr('sysconfig.fqdn', 'FQDN'), S.host.fqdn || '—']]));
      var input = add(hb, el('input', 'kore-input')); input.type = 'text'; input.value = S.host.hostname || ''; input.disabled = !isWritable('sysconfig.hostname.set');
      input.placeholder = tr('sysconfig.hostname.ph', '新主机名（如 web-01）');
      var hRow = add(hb, el('div', 'kore-write-row'));
      add(hRow, writeButton(tr('sysconfig.hostname.apply', '修改主机名'), 'sysconfig.hostname.set', function () {
        var v = (input.value || '').trim();
        if (!v) { setMsg(tr('sysconfig.hostname.empty', '请先填写新主机名。'), 'err'); return; }
        if (v === S.host.hostname) { setMsg(tr('sysconfig.nochange', '与当前值相同，无需提交。'), 'info'); return; }
        submitWrite('sysconfig.hostname.set', { hostname: v }, tr('sysconfig.hostname.done', '主机名已修改并回读校验通过。'), function () {
          S.host = null; paintTab();
        });
      }));
      if (!isWritable('sysconfig.hostname.set')) add(hb, el('p', 'kore-hint', writeReason('sysconfig.hostname.set')));
    }

    var tCard = add(grid, el('section', 'panel kore-card'));
    add(tCard, el('h3', 'panel-title', tr('sysconfig.timezone', '时区')));
    var tb = add(tCard, el('div', 'kore-card-body'));
    if (!S.tz) { invoke('timezone.get').then(function (d) { S.tz = d; paintTab(); }, function (e) { S.tzError = e.message; paintTab(); }); add(tb, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); }
    else {
      add(tb, kvTable([[tr('sysconfig.timezone', '时区'), S.tz.timezone || '—'], [tr('sysconfig.utc_offset', 'UTC 偏移'), S.tz.utc_offset || '—'], [tr('sysconfig.ntp', 'NTP'), ntpLabel(S.tz.ntp_synchronized)]]));
      var sel = add(tb, el('select', 'kore-input')); sel.disabled = !isWritable('sysconfig.timezone.set');
      (S.tz.timezones || []).forEach(function (zone) { var o = add(sel, el('option', null, zone)); o.value = zone; if (zone === S.tz.timezone) o.selected = true; });
      var tRow = add(tb, el('div', 'kore-write-row'));
      add(tRow, writeButton(tr('sysconfig.timezone.apply', '修改时区'), 'sysconfig.timezone.set', function () {
        var v = sel.value;
        if (!v) { setMsg(tr('sysconfig.timezone.empty', '请先选择时区。'), 'err'); return; }
        if (v === S.tz.timezone) { setMsg(tr('sysconfig.nochange', '与当前值相同，无需提交。'), 'info'); return; }
        submitWrite('sysconfig.timezone.set', { timezone: v }, tr('sysconfig.timezone.done', '时区已修改并回读校验通过。'), function () {
          S.tz = null; paintTab();
        });
      }));
      if (!isWritable('sysconfig.timezone.set')) add(tb, el('p', 'kore-hint', writeReason('sysconfig.timezone.set')));
    }
  }
  function ntpLabel(state) { return state === 'true' ? tr('sysconfig.ntp.synced', '已同步') : state === 'false' ? tr('sysconfig.ntp.desync', '未同步') : tr('sysconfig.ntp.unknown', '未知'); }

  // ── Swap ─────────────────────────────────────────────────────────────
  function paintSwap(body) {
    add(body, banner());
    var card = add(body, el('section', 'panel kore-card'));
    add(card, el('h3', 'panel-title', tr('sysconfig.swap', 'Swap')));
    var b = add(card, el('div', 'kore-card-body'));
    if (!S.swap) { invoke('swap.get').then(function (d) { S.swap = d; paintTab(); }, function (e) { S.swapError = e.message; paintTab(); }); add(b, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); return; }
    var sw = S.swap;
    add(b, kvTable([
      [tr('sysconfig.swappiness', 'swappiness'), sw.swappiness >= 0 ? sw.swappiness : '—'],
      [tr('sysconfig.swap.total', '总量'), fmtBytes(sw.total_bytes)],
      [tr('sysconfig.swap.used', '已用'), fmtBytes(sw.used_bytes)],
      [tr('sysconfig.swap.max', '单文件上限'), fmtBytes(sw.max_file_bytes)],
      [tr('sysconfig.swap.root', '数据目录'), sw.data_root || '—']
    ]));
    if ((sw.entries || []).length) {
      add(b, el('h4', 'kore-sub', tr('sysconfig.swap.entries', '当前 Swap 清单')));
      var table = add(b, el('table', 'kore-table'));
      var thead = add(table, el('thead')); var hr = add(thead, el('tr'));
      ['路径', '类型', '大小', '已用', '优先级'].forEach(function (h) { add(hr, el('th', null, h)); });
      var tbody = add(table, el('tbody'));
      sw.entries.forEach(function (e) {
        var r = add(tbody, el('tr'));
        add(r, el('td', null, e.path)); add(r, el('td', null, e.type));
        add(r, el('td', null, fmtBytes(e.size_bytes))); add(r, el('td', null, fmtBytes(e.used_bytes)));
        add(r, el('td', null, String(e.priority)));
      });
    }
    if (!isWritable('sysconfig.swap.set')) add(b, el('p', 'kore-hint', writeReason('sysconfig.swap.set')));
  }

  // ── hosts ────────────────────────────────────────────────────────────
  function paintHosts(body) {
    add(body, banner());
    var card = add(body, el('section', 'panel kore-card'));
    add(card, el('h3', 'panel-title', tr('sysconfig.hosts', 'hosts 条目')));
    var b = add(card, el('div', 'kore-card-body'));
    if (!S.hosts) { invoke('hosts.get').then(function (d) { S.hosts = d; paintTab(); }, function (e) { S.hostsError = e.message; paintTab(); }); add(b, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); return; }
    var hs = S.hosts;
    add(b, kvTable([[tr('sysconfig.hosts.path', '路径'), hs.path || '—'], [tr('sysconfig.hosts.total', '条目'), hs.total || 0], [tr('sysconfig.hosts.managed', '受控块条目'), hs.managed_count || 0]]));
    if ((hs.entries || []).length) {
      var table = add(b, el('table', 'kore-table'));
      var thead = add(table, el('thead')); var hr = add(thead, el('tr'));
      ['#', 'IP', '主机名', '注释'].forEach(function (h) { add(hr, el('th', null, h)); });
      var tbody = add(table, el('tbody'));
      hs.entries.forEach(function (e) {
        var r = add(tbody, el('tr', e.managed ? 'kore-managed' : ''));
        add(r, el('td', null, String(e.line)));
        add(r, el('td', null, e.ip));
        add(r, el('td', null, (e.hostnames || []).join(', ')));
        add(r, el('td', null, e.comment || ''));
      });
    }
    if (!isWritable('sysconfig.hosts.set')) add(b, el('p', 'kore-hint', writeReason('sysconfig.hosts.set')));
  }

  // ── sysctl ───────────────────────────────────────────────────────────
  function paintSysctl(body) {
    add(body, banner());
    var card = add(body, el('section', 'panel kore-card'));
    add(card, el('h3', 'panel-title', tr('sysconfig.sysctl', '内核参数')));
    var b = add(card, el('div', 'kore-card-body'));
    if (!S.sysctl) { invoke('sysctl.get').then(function (d) { S.sysctl = d; paintTab(); }, function (e) { S.sysctlError = e.message; paintTab(); }); add(b, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); return; }
    var sc = S.sysctl;
    add(b, kvTable([[tr('sysconfig.sysctl.persist', '持久化目录'), sc.persist_dir || '—'], [tr('sysconfig.sysctl.allowlist', '可写白名单'), sc.allowlist ? sc.allowlist.length + ' 项' : '—']]));
    var table = add(b, el('table', 'kore-table'));
    var thead = add(table, el('thead')); var hr = add(thead, el('tr'));
    ['参数', '当前值', '可写', '说明'].forEach(function (h) { add(hr, el('th', null, h)); });
    var tbody = add(table, el('tbody'));
    (sc.params || []).forEach(function (p) {
      var r = add(tbody, el('tr'));
      add(r, el('td', 'kore-mono', p.key));
      add(r, el('td', 'kore-mono', p.value || '—'));
      add(r, el('td', null, p.writable ? tr('sysconfig.yes', '是') : tr('sysconfig.no', '否')));
      add(r, el('td', null, p.description || ''));
    });
    if (!isWritable('sysconfig.sysctl.set')) add(b, el('p', 'kore-hint', writeReason('sysconfig.sysctl.set')));
  }

  // ── 磁盘 ─────────────────────────────────────────────────────────────
  function paintDisk(body) {
    add(body, banner());
    var card = add(body, el('section', 'panel kore-card'));
    add(card, el('h3', 'panel-title', tr('sysconfig.disk', '磁盘挂载')));
    var b = add(card, el('div', 'kore-card-body'));
    if (!S.disk) { invoke('disk.list').then(function (d) { S.disk = d; paintTab(); }, function (e) { S.diskError = e.message; paintTab(); }); add(b, el('p', 'kore-empty', tr('sysconfig.loading', '加载中…'))); return; }
    var dk = S.disk;
    add(b, kvTable([[tr('sysconfig.disk.fstab', 'fstab'), dk.fstab_path || '—']]));
    add(b, el('h4', 'kore-sub', tr('sysconfig.disk.mounts', '当前挂载')));
    var table = add(b, el('table', 'kore-table'));
    var thead = add(table, el('thead')); var hr = add(thead, el('tr'));
    ['设备', '挂载点', '类型', '只读', '选项', '操作'].forEach(function (h) { add(hr, el('th', null, h)); });
    var tbody = add(table, el('tbody'));
    (dk.mounts || []).forEach(function (m) {
      var r = add(tbody, el('tr'));
      add(r, el('td', 'kore-mono', m.device || '—'));
      add(r, el('td', 'kore-mono', m.mount_point || '—'));
      add(r, el('td', null, m.fstype || '—'));
      add(r, el('td', null, m.read_only ? tr('sysconfig.yes', '是') : tr('sysconfig.no', '否')));
      add(r, el('td', null, (m.mount_options || []).join(',')));
      var actCell = add(r, el('td'));
      // 卸载是危险操作：二次确认后再提交（插件侧另有系统关键挂载点拒绝）。
      var btn = writeButton(tr('sysconfig.disk.umount', '卸载'), 'sysconfig.disk.umount', function () {
        if (!window.confirm(tr('sysconfig.disk.umount.confirm', '确定卸载 ') + (m.mount_point || '') +
            tr('sysconfig.disk.umount.confirm2', ' ？正在使用该挂载点的进程会受影响。'))) return;
        submitWrite('sysconfig.disk.umount', { mount_point: m.mount_point },
          tr('sysconfig.disk.umount.done', '已卸载并回读校验通过。'),
          function () { S.disk = null; paintTab(); });
      });
      add(actCell, btn);
    });
    if ((dk.candidates || []).length) {
      add(b, el('h4', 'kore-sub', tr('sysconfig.disk.candidates', '未挂载分区')));
      var ctable = add(b, el('table', 'kore-table'));
      var cthead = add(ctable, el('thead')); var chr = add(cthead, el('tr'));
      ['设备', '大小', '文件系统', '挂载'].forEach(function (h) { add(chr, el('th', null, h)); });
      var ctbody = add(ctable, el('tbody'));
      dk.candidates.forEach(function (c) {
        var r = add(ctbody, el('tr'));
        add(r, el('td', 'kore-mono', c.device)); add(r, el('td', null, fmtBytes(c.size_bytes))); add(r, el('td', null, c.fstype || '—'));
        var mpCell = add(r, el('td'));
        var mp = add(mpCell, el('input', 'kore-input')); mp.type = 'text'; mp.placeholder = tr('sysconfig.disk.mp.ph', '挂载点，如 /mnt/data');
        mp.disabled = !isWritable('sysconfig.disk.mount');
        var mRow = add(mpCell, el('div', 'kore-write-row'));
        add(mRow, writeButton(tr('sysconfig.disk.mount', '挂载'), 'sysconfig.disk.mount', function () {
          var target = (mp.value || '').trim();
          if (!target) { setMsg(tr('sysconfig.disk.mp.empty', '请先填写挂载点。'), 'err'); return; }
          submitWrite('sysconfig.disk.mount', { device: c.device, mount_point: target },
            tr('sysconfig.disk.mount.done', '已挂载并回读校验通过。'),
            function () { S.disk = null; paintTab(); });
        }));
      });
    }
    if (!isWritable('sysconfig.disk.mount')) add(b, el('p', 'kore-hint', writeReason('sysconfig.disk.mount')));
  }

  // ── 通用渲染 ─────────────────────────────────────────────────────────
  function kvTable(rows) {
    var table = el('table', 'kore-kv');
    var tbody = add(table, el('tbody'));
    rows.forEach(function (row) {
      var r = add(tbody, el('tr'));
      add(r, el('th', null, row[0])); add(r, el('td', null, row[1]));
    });
    return table;
  }
  function meter(pct, label) {
    var wrap = el('div', 'kore-meter');
    var track = add(wrap, el('div', 'kore-meter-track'));
    var fill = add(track, el('div', 'kore-meter-fill'));
    var p = (pct === undefined || pct === null || isNaN(pct)) ? 0 : Math.max(0, Math.min(100, pct));
    fill.style.width = p.toFixed(1) + '%';
    if (p > 85) fill.classList.add('kore-meter-high');
    var txt = add(wrap, el('span', 'kore-meter-label', label));
    return wrap;
  }

  window.KoreSysconfig = { render: render };
})();
