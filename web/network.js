/* kore 主壳 · 网络管理（web/network.js）——零框架 / 零 CDN / 无外链。
   调用形态（硬约束，docs/FRONTEND.md §业务方法调用形态）：POST /api/v1/invoke/network/network.<action>，
   方法名必须带域前缀。

   读：ifaceList / routeList / dnsGet / portListen / netStatus / changes
   写：ifaceSet / ifaceUp / ifaceDown / routeAdd / routeDelete / dnsSet
       —— 当前版本写动作只产出「执行计划」（原值→新值→备份→应用→回读→回滚），
       不自动执行：kore 内核 root-action 形状表（ADR-0022）不含 ip/nmcli/netplan。
       前端必须把这件事**说清楚**，不能把计划渲染成"已生效"。

   断网保护（硬约束）：iface down / 改管理网卡 IP / 删默认路由时，
   必须先展示风险 + 要求显式勾选确认，才允许提交 confirm 令牌。

   本页不轮询：进页与用户点刷新各查一次，切走时 destroy。 */
(function () {
  'use strict';
  var API = '/api/v1/invoke/network/', VALIDATE = '/api/v1/network/validate', TIMEOUT_MS = 15000;

  // 写后端（info.json 的 method_capabilities 与之对应）。
  var WRITE_METHODS = ['ifaceSet', 'ifaceUp', 'ifaceDown', 'routeAdd', 'routeDelete', 'dnsSet'];

  function fresh() {
    return {
      root: null, destroyed: false,
      ifaces: [], ifaceMeta: null, ifaceError: '', ifaceCode: '', ifaceHint: '', ifacesLoaded: false,
      backend: '', backendDetail: '', managementIface: '', managementSource: '',
      routes: [], routesMeta: null, routesError: '', routesCode: '', routesHint: '', routesLoaded: false,
      dns: null, dnsError: '', dnsCode: '', dnsHint: '', dnsLoaded: false,
      ports: [], portsMeta: null, portsError: '', portsCode: '', portsHint: '', portsLoaded: false,
      status: null, statusError: '', statusCode: '', statusHint: '', statusLoaded: false,
      changes: [], changesLoaded: false, changesError: '', journalPath: '',
      // 写操作共享状态：conf 是待提交的参数，plan 是返回的计划，busy 防重复提交。
      wKind: '', wBusy: false, wMsg: '', wTone: '', wPlan: null, wConfirmChecked: false,
      // 表单字段。
      editIface: '', editAddress: '', editGateway: '', editDNS: '',
      routeDst: '', routeGateway: '', routeDev: '', routeMetric: '', routePersist: false,
      dnsServers: '', dnsSearch: '',
      selTab: 'ifaces',
      busy: false
    };
  }
  var S = fresh();

  // ---- DOM 小工具（与 dns.js 同风格）----
  function el(tag, cls, text) {
    var n = document.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text); return n;
  }
  function add(p, c) { p.appendChild(c); return c; }
  function on(n, fn, type) { n.addEventListener(type || 'click', fn); return n; }
  function cookie(name) {
    var parts = document.cookie ? document.cookie.split(';') : [];
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].trim(); if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    } return '';
  }

  // ---- 网络请求 ----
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
        var err = new Error(data.message || ('请求失败（HTTP ' + res.status + '），请刷新页面后重试'));
        err.code = data.code || ''; err.detail = data.detail || ''; err.hint = data.hint || ''; err.status = res.status;
        throw err;
      });
    }, function (err) {
      if (timer !== null) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('请求超时（' + (TIMEOUT_MS / 1000) + ' 秒），请点「刷新」重试');
      throw err;
    });
  }

  // 后端权威校验（CIDR / 网卡名 / DNS / 网关同网段）。
  function validate(kind, value, extra) {
    var token = cookie('kore_csrf');
    var body = { kind: kind, value: value || '', values: [], address: '' };
    if (kind === 'dns') { body.values = (value || '').split(/[,\s]+/).filter(Boolean); }
    if (extra && extra.address) body.address = extra.address;
    return fetch(VALIDATE, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token || '' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.text().then(function (raw) {
        var data = {}; if (raw) { try { data = JSON.parse(raw); } catch (e) { data = {}; } }
        if (res.ok) return data;
        var err = new Error(data.message || '参数校验失败'); err.code = data.code || ''; throw err;
      });
    });
  }

  // ---- 文案 ----
  function backendText(id) {
    if (id === 'netplan') return 'netplan';
    if (id === 'networkmanager') return 'NetworkManager';
    if (id === 'systemd-networkd') return 'systemd-networkd';
    if (id === 'iproute2') return '仅 iproute2（不持久化）';
    return '未检测到网络管理栈';
  }
  function stateText(state, oper) {
    if (state === 'up') return '已连接';
    if (state === 'down') return '未连接';
    return oper ? ('状态未知（' + oper + '）') : '状态未知';
  }
  function riskText(level) {
    if (level === 'high') return '高风险 · 可能断网';
    if (level === 'medium') return '有影响';
    if (level === 'low') return '低风险';
    return '无风险';
  }
  function riskClass(level) {
    if (level === 'high') return 'net-risk net-risk-high';
    if (level === 'medium') return 'net-risk net-risk-med';
    return 'net-risk net-risk-low';
  }
  function bytesText(value) {
    if (value === null || value === undefined) return '—';
    var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'], index = 0, number = Number(value);
    if (!isFinite(number)) return '—';
    while (number >= 1024 && index < units.length - 1) { number /= 1024; index++; }
    return (index === 0 ? String(number) : number.toFixed(1)) + ' ' + units[index];
  }
  // 错误文案唯一来源是主壳 KoreUI.failureOf；未收录的 code 回退本视图通用文案。
  function errorView(err) {
    var f = window.KoreUI && window.KoreUI.failureOf ? window.KoreUI.failureOf(err) : null;
    if (!f || !f.mapped) {
      return { mapped: false, title: '', action: '', detail: String((err && err.message) || err || '') };
    }
    return f;
  }
  function notice(host, err, fallback) {
    host.textContent = '';
    var view = errorView(err);
    var box = add(host, el('div', 'net-notice net-notice-error'));
    var detail = add(box, el('p', 'net-notice-text', view.mapped ? view.title : (fallback || '操作失败')));
    var extra = view.mapped ? view.action : view.detail;
    if (extra) add(box, el('p', 'net-notice-hint', extra));
    var hint = err && err.hint;
    if (hint) add(box, el('p', 'net-notice-hint', hint));
    var code = err && err.code;
    if (code) add(box, el('p', 'net-notice-code', '错误码：' + code));
  }
  function ok(host, text) {
    host.textContent = '';
    add(host, el('p', 'net-notice net-notice-ok', text));
  }

  // ---- 面板骨架 ----
  function panel(title, metaText) {
    var p = el('section', 'panel'), h = add(p, el('div', 'panel-head'));
    add(h, el('span', 'panel-title', title));
    return { panel: p, head: h, meta: add(h, el('span', 'panel-meta', metaText || '')) };
  }
  function table(headers) {
    var wrap = el('div', 'net-table-wrap');
    var t = add(wrap, el('table', 'net-table'));
    var thead = add(t, el('thead')), row = add(thead, el('tr'));
    headers.forEach(function (h) { add(row, el('th', null, h)); });
    return { wrap: wrap, table: t, body: add(t, el('tbody')) };
  }
  function emptyRow(tbody, colspan, text) {
    var tr = add(tbody, el('tr'));
    var td = add(tr, el('td', 'net-empty', text)); td.colSpan = colspan;
    return tr;
  }

  // ---- 渲染：网卡卡片 ----
  function paintIfaces() {
    if (!S.ifaceHost) return;
    S.ifaceHost.textContent = '';
    if (S.ifaceError) { notice(S.ifaceHost, { message: S.ifaceError, code: S.ifaceCode, hint: S.ifaceHint }, '读取网卡失败'); return; }
    if (!S.ifacesLoaded) { add(S.ifaceHost, el('p', 'net-empty', '正在读取网卡…')); return; }
    if (!S.ifaces.length) {
      var box = add(S.ifaceHost, el('div', 'net-empty'));
      add(box, el('p', null, '没有检测到网卡。'));
      add(box, el('p', 'net-empty-hint', '如果是容器或精简系统，请确认已安装 iproute2 并且 /sys/class/net 可读。'));
      return;
    }
    var grid = add(S.ifaceHost, el('div', 'net-iface-grid'));
    S.ifaces.forEach(function (iface) {
      var card = add(grid, el('article', 'net-iface-card'));
      if (iface.management) card.className += ' net-iface-mgmt';
      var head = add(card, el('div', 'net-iface-head'));
      add(head, el('span', 'net-iface-name', iface.name));
      var stateClass = iface.state === 'up' ? 'net-badge net-badge-up'
        : (iface.state === 'down' ? 'net-badge net-badge-down' : 'net-badge net-badge-unknown');
      add(head, el('span', stateClass, stateText(iface.state, iface.oper_state)));
      if (iface.management) add(head, el('span', 'net-badge net-badge-mgmt', '当前管理网卡'));
      if (iface.loopback) add(head, el('span', 'net-badge', '回环'));

      var meta = add(card, el('dl', 'net-kv'));
      function kv(label, value) {
        add(meta, el('dt', null, label));
        add(meta, el('dd', null, value));
      }
      kv('MAC', iface.mac || '—');
      kv('MTU', String(iface.mtu));
      kv('IPv4', iface.ipv4 && iface.ipv4.length ? iface.ipv4.join('、') : '—');
      kv('IPv6', iface.ipv6 && iface.ipv6.length ? iface.ipv6.join('、') : '—');
      kv('网关', iface.gateway || (iface.default_route ? '（默认路由但无网关）' : '—'));
      if (iface.traffic) {
        kv('流量', '收 ' + bytesText(iface.traffic.rx_bytes) + ' / 发 ' + bytesText(iface.traffic.tx_bytes));
        if (iface.traffic.rx_errors || iface.traffic.tx_errors) {
          kv('错误包', '收 ' + iface.traffic.rx_errors + ' / 发 ' + iface.traffic.tx_errors);
        }
      } else {
        kv('流量', '不可读（sysfs 无权限或非 Linux）');
      }

      var ops = add(card, el('div', 'net-iface-ops'));
      var cfgBtn = add(ops, el('button', 'btn btn-ghost', '配置 IP'));
      cfgBtn.type = 'button';
      on(cfgBtn, function () { pickIface(iface); });

      var upBtn = add(ops, el('button', 'btn btn-ghost', iface.state === 'up' ? '停用' : '启用'));
      upBtn.type = 'button';
      on(upBtn, function () {
        if (iface.state === 'up') submitIfaceSwitch(iface, false);
        else submitIfaceSwitch(iface, true);
      });
    });
  }

  // ---- 渲染：路由表 ----
  function paintRoutes() {
    if (!S.routesHost) return;
    S.routesHost.textContent = '';
    if (S.routesError) { notice(S.routesHost, { message: S.routesError, code: S.routesCode, hint: S.routesHint }, '读取路由表失败'); return; }
    if (!S.routesLoaded) { add(S.routesHost, el('p', 'net-empty', '正在读取路由表…')); return; }
    var t = table(['目标', '网关', '出接口', 'metric', '来源', '类型', '操作']);
    add(S.routesHost, t.wrap);
    if (!S.routes.length) {
      emptyRow(t.body, 7, '没有路由记录。');
      return;
    }
    S.routes.forEach(function (route) {
      var tr = add(t.body, el('tr'));
      if (route.default) tr.className = 'net-row-important';
      add(tr, el('td', 'net-mono', route.dst));
      add(tr, el('td', 'net-mono', route.gateway || '直连'));
      add(tr, el('td', 'net-mono', route.dev || '—'));
      add(tr, el('td', null, String(route.metric)));
      add(tr, el('td', null, route.protocol || '—'));
      add(tr, el('td', null, route.default ? '默认路由' : (route.type || 'unicast')));
      var td = add(tr, el('td'));
      var del = add(td, el('button', 'btn btn-ghost btn-sm', '删除'));
      del.type = 'button';
      on(del, function () { submitRouteDelete(route); });
    });
    if (S.routesMeta) {
      S.routesMeta.textContent = '共 ' + S.routesMeta.count + ' 条' +
        (S.routesMeta.truncated ? '（已截断，仅显示前 2000 条）' : '') +
        (S.routesMeta.defaults && S.routesMeta.defaults.length ? ' · 默认路由 ' + S.routesMeta.defaults.length + ' 条' : '');
    }
  }

  // ---- 渲染：DNS ----
  function paintDNS() {
    if (!S.dnsHost) return;
    S.dnsHost.textContent = '';
    if (S.dnsError) { notice(S.dnsHost, { message: S.dnsError, code: S.dnsCode, hint: S.dnsHint }, '读取 DNS 配置失败'); return; }
    if (!S.dnsLoaded || !S.dns) { add(S.dnsHost, el('p', 'net-empty', '正在读取 DNS 配置…')); return; }
    var state = S.dns.state || {};
    var box = add(S.dnsHost, el('div', 'net-dns'));
    var dl = add(box, el('dl', 'net-kv'));
    function kv(label, value) { add(dl, el('dt', null, label)); add(dl, el('dd', null, value)); }
    kv('解析方式', state.source === 'systemd-resolved' ? 'systemd-resolved（stub）'
      : (state.source === 'static' ? '静态 /etc/resolv.conf' : '未知'));
    kv('配置文件', state.resolv_conf_path || '—');
    kv('nameserver', state.nameservers && state.nameservers.length ? state.nameservers.join('、') : '—');
    kv('search 域', state.search && state.search.length ? state.search.join(' ') : '—');
    kv('options', state.options && state.options.length ? state.options.join(' ') : '—');
    if (state.resolved_upstreams && state.resolved_upstreams.length) {
      var rows = [];
      state.resolved_upstreams.forEach(function (up) {
        if (!up.servers || !up.servers.length) return;
        rows.push(up.link + '：' + up.servers.join(' '));
      });
      if (rows.length) kv('真实上游', rows.join('\n'));
    }
    if (state.warnings && state.warnings.length) {
      var warnBox = add(box, el('div', 'net-warn'));
      state.warnings.forEach(function (w) { add(warnBox, el('p', 'net-warn-text', w)); });
    }
  }

  // ---- 渲染：监听端口 ----
  function paintPorts() {
    if (!S.portsHost) return;
    S.portsHost.textContent = '';
    if (S.portsError) { notice(S.portsHost, { message: S.portsError, code: S.portsCode, hint: S.portsHint }, '读取监听端口失败'); return; }
    if (!S.portsLoaded) { add(S.portsHost, el('p', 'net-empty', '正在读取监听端口…')); return; }
    var meta = S.portsMeta || {};
    var bar = add(S.portsHost, el('div', 'net-port-summary'));
    add(bar, el('span', 'net-port-stat', '监听总数 ' + (meta.count || 0)));
    add(bar, el('span', 'net-port-stat net-port-exposed', '对外暴露 ' + (meta.exposed_count || 0)));
    if (meta.attributable === false) {
      add(bar, el('span', 'net-port-hint',
        '进程列不完整：低权下只能看到同 uid 的进程（这是 ss 的限制，不代表端口无人监听）'));
    }
    var t = table(['端口', '协议', '监听地址', '暴露面', '归属网卡', '进程', 'PID', '防火墙']);
    add(S.portsHost, t.wrap);
    if (!S.ports.length) {
      emptyRow(t.body, 8, '没有监听端口。');
      return;
    }
    S.ports.forEach(function (port) {
      var tr = add(t.body, el('tr'));
      if (port.exposed) tr.className = 'net-row-important';
      add(tr, el('td', 'net-mono', String(port.port)));
      add(tr, el('td', null, port.proto.toUpperCase()));
      add(tr, el('td', 'net-mono', port.address || '—'));
      add(tr, el('td', null, port.exposed ? '对外' : (port.scope === 'loopback' ? '仅本机' : '指定地址')));
      add(tr, el('td', 'net-mono', port.iface || '—'));
      add(tr, el('td', null, port.process || '—'));
      add(tr, el('td', 'net-mono', port.pid ? String(port.pid) : '—'));
      // 防火墙联动：跳转到防火墙视图核对放行状态（本页不重复读防火墙，避免双请求与口径漂移）。
      var td = add(tr, el('td'));
      var link = add(td, el('button', 'btn btn-ghost btn-sm', '核对放行'));
      link.type = 'button';
      on(link, function () { gotoFirewall(port); });
    });
  }

  // ---- 渲染：连通性 ----
  function paintStatus() {
    if (!S.statusHost) return;
    S.statusHost.textContent = '';
    if (S.statusError) { notice(S.statusHost, { message: S.statusError, code: S.statusCode, hint: S.statusHint }, '连通性自检失败'); return; }
    if (!S.statusLoaded || !S.status) { add(S.statusHost, el('p', 'net-empty', '正在自检…')); return; }
    var status = S.status;
    var head = add(S.statusHost, el('div', 'net-status-head'));
    var okAll = status.failed === 0;
    add(head, el('span', okAll ? 'net-badge net-badge-up' : 'net-badge net-badge-warn',
      okAll ? '全部正常' : (status.failed + ' 项异常')));
    add(head, el('p', 'net-status-summary', status.summary || ''));
    var list = add(S.statusHost, el('ul', 'net-checks'));
    (status.checks || []).forEach(function (check) {
      var li = add(list, el('li', 'net-check' + (check.ok ? ' net-check-ok' : ' net-check-fail')));
      add(li, el('span', 'net-check-mark', check.ok ? '✓' : '✗'));
      var body = add(li, el('div', 'net-check-body'));
      add(body, el('span', 'net-check-label', check.label));
      add(body, el('span', 'net-check-detail', check.detail || ''));
      var extra = check.target || '';
      if (check.method) extra += (extra ? ' · ' : '') + '方式 ' + methodText(check.method);
      if (typeof check.latency_ms === 'number' && check.latency_ms >= 0) extra += ' · ' + check.latency_ms + ' ms';
      if (extra) add(body, el('span', 'net-check-meta', extra));
    });
  }
  function methodText(method) {
    if (method === 'neighbor') return '邻居表（不需要 root）';
    if (method === 'tcp') return 'TCP 连接';
    if (method === 'dns') return '系统解析器';
    if (method === 'icmp') return 'ICMP';
    return '未探测';
  }

  // ---- 渲染：变更计划 ----
  function paintPlan() {
    if (!S.planHost) return;
    S.planHost.textContent = '';
    var plan = S.wPlan;
    if (!plan) return;
    var box = add(S.planHost, el('div', 'net-plan'));
    var head = add(box, el('div', 'net-plan-head'));
    add(head, el('span', 'panel-title', '执行计划'));
    add(head, el('span', riskClass(plan.risk), riskText(plan.risk)));
    if (plan.breaks_management) add(head, el('span', 'net-badge net-badge-warn', '会切断当前管理连接'));
    if (plan.blocked) add(head, el('span', 'net-badge net-badge-warn', '不会自动执行'));

    // 最重要的一段：说清楚"为什么不会自动执行"。
    if (plan.blocked) {
      var blocked = add(box, el('div', 'net-notice net-notice-warn'));
      add(blocked, el('p', 'net-notice-text', '这一步不会由面板自动执行。原因：' + (plan.blocked_reason || '内核提权通道缺少对应命令')));
      if (plan.unblock_hint) add(blocked, el('p', 'net-notice-hint', '怎么才能打通：' + plan.unblock_hint));
      add(blocked, el('p', 'net-notice-hint',
        '下面的每一步都可以直接复制到宿主机终端执行（需要 root），完成后请按「回读校验」确认真的生效。'));
    }

    var dl = add(box, el('dl', 'net-kv'));
    function kv(label, value) { add(dl, el('dt', null, label)); add(dl, el('dd', null, value)); }
    kv('后端', backendText(plan.backend));
    kv('对象', plan.target || '—');
    kv('原值', plan.before || '—');
    kv('新值', plan.after || '—');
    if (plan.backup_path) kv('备份到', plan.backup_path);
    if (plan.host_paths && plan.host_paths.length) kv('会改写的宿主路径', plan.host_paths.join('\n'));
    if (plan.risk_reason) kv('风险说明', plan.risk_reason);
    kv('回滚命令', plan.rollback_command || '—');

    if (plan.steps && plan.steps.length) {
      var steps = add(box, el('ol', 'net-steps'));
      plan.steps.forEach(function (step) {
        var li = add(steps, el('li', 'net-step net-step-' + step.phase));
        var stepHead = add(li, el('div', 'net-step-head'));
        add(stepHead, el('span', 'net-step-phase', phaseText(step.phase)));
        if (step.needs_root) add(stepHead, el('span', 'net-badge', '需 root'));
        var code = add(li, el('code', 'net-step-cmd', step.command));
        code.title = step.command;
        if (step.note) add(li, el('p', 'net-step-note', step.note));
      });
    }
  }
  function phaseText(phase) {
    if (phase === 'backup') return '① 备份';
    if (phase === 'apply') return '② 应用';
    if (phase === 'verify') return '③ 回读校验';
    if (phase === 'rollback') return '④ 回滚';
    return phase;
  }

  // ---- 写操作 ----
  function writeResult(kind, result) {
    S.wBusy = false;
    S.wPlan = result.plan || null;
    S.wKind = kind;
    S.wTone = 'ok';
    S.wMsg = result.plan && result.plan.blocked
      ? '计划已生成（未自动执行）。请按下面的步骤在宿主机执行并回读校验。'
      : '操作已完成。';
    if (result.journal_recorded) S.wMsg += ' 已记入变更账本。';
    if (result.journal_error) S.wMsg += ' 但账本写入失败：' + result.journal_error;
    if (result.warnings && result.warnings.length) {
      S.wMsg += ' 提示：' + result.warnings.join('；');
    }
    paintWrite();
    paintPlan();
    loadChanges();
  }
  function writeError(err) {
    S.wBusy = false;
    S.wPlan = null;
    S.wTone = 'error';
    var view = errorView(err);
    S.wMsg = (view.mapped ? view.title : ((err && err.message) || '操作失败'));
    if (view.mapped && view.action) S.wMsg += ' · ' + view.action;
    if (err && err.hint) S.wMsg += ' ' + err.hint;
    paintWrite();
    paintPlan();
  }
  function paintWrite() {
    if (!S.wMsgHost) return;
    S.wMsgHost.textContent = '';
    if (!S.wMsg) return;
    add(S.wMsgHost, el('p', 'net-notice net-notice-' + (S.wTone === 'error' ? 'error' : 'ok'), S.wMsg));
    if (S.wSubmit) S.wSubmit.disabled = S.wBusy;
  }

  function pickIface(iface) {
    S.editIface = iface.name;
    S.editAddress = iface.ipv4 && iface.ipv4.length ? iface.ipv4[0] : '';
    S.editGateway = iface.gateway || '';
    S.editDNS = '';
    S.wPlan = null; S.wMsg = ''; S.wKind = 'ifaceSet'; S.wConfirmChecked = false;
    syncForms();
    paintPlan();
    paintWrite();
    if (S.ifaceFormPanel && S.ifaceFormPanel.scrollIntoView) {
      try { S.ifaceFormPanel.scrollIntoView({ block: 'nearest' }); } catch (e) { /* 老浏览器忽略 */ }
    }
  }

  function submitIfaceSet() {
    if (S.wBusy) return;
    var iface = S.editIface;
    if (!iface) { S.wTone = 'error'; S.wMsg = '请先选择一张网卡（点上方网卡卡片的「配置 IP」）。'; paintWrite(); return; }
    if (!S.editAddress) { S.wTone = 'error'; S.wMsg = '请填写 IP 地址（含前缀，如 192.168.1.50/24）。'; paintWrite(); return; }
    var risky = requiresRiskConfirm('ifaceSet', iface);
    if (risky && !S.wConfirmChecked) {
      S.wTone = 'error';
      S.wMsg = '改这张网卡可能切断当前管理连接，请先勾选下方的风险确认。';
      paintWrite();
      return;
    }
    S.wBusy = true; paintWrite();
    // 先做后端权威校验，把明显错误挡在提交前。
    validate('cidr', S.editAddress).then(function () {
      if (S.editGateway) return validate('gateway', S.editGateway, { address: S.editAddress });
      return null;
    }).then(function (gatewayResult) {
      if (gatewayResult && gatewayResult.same_subnet === false) {
        throw new Error('网关 ' + S.editGateway + ' 与地址 ' + S.editAddress + ' 不在同一网段，这样配置后该网卡不可达。');
      }
      var params = { iface: iface, address: S.editAddress };
      if (S.editGateway) params.gateway = S.editGateway;
      var dns = (S.editDNS || '').split(/[,\s]+/).filter(Boolean);
      if (dns.length) params.dns = dns;
      if (risky) params.confirm = 'ui-confirm';
      return invoke('network.ifaceSet', params);
    }).then(function (result) {
      writeResult('ifaceSet', result);
    }, writeError);
  }

  function submitIfaceSwitch(iface, up) {
    if (S.wBusy) return;
    var method = up ? 'network.ifaceUp' : 'network.ifaceDown';
    // 停用是高风险动作：必须显式确认（前端二次确认，后端还会再验一次 confirm）。
    if (!up) {
      var risky = requiresRiskConfirm('ifaceDown', iface.name);
      var message = risky
        ? '停用「' + iface.name + '」可能切断当前管理连接（这张网卡可能承载你正在用的 SSH / 面板会话）。\n\n' +
          '确认要继续吗？继续后如果失联，需要到机器前或用带外管理恢复。'
        : '停用「' + iface.name + '」会中断经由它的所有连接。\n\n确认继续吗？';
      if (typeof window.confirm === 'function' && !window.confirm(message)) return;
    }
    S.wBusy = true;
    var params = { iface: iface.name };
    if (!up) { params.confirm = 'ui-confirm'; params.force = true; }
    S.wKind = up ? 'ifaceUp' : 'ifaceDown';
    paintWrite();
    invoke(method, params).then(function (result) {
      writeResult(S.wKind, result);
      refreshAll();
    }, writeError);
  }

  function submitRouteDelete(route) {
    if (S.wBusy) return;
    var params = { dst: route.dst };
    if (route.gateway) params.gateway = route.gateway;
    if (route.dev) params.dev = route.dev;
    if (route.metric) params.metric = route.metric;
    var risky = !!route.default;
    if (risky) {
      var message = '删除默认路由会让这台机器立即失去所有非本网段出口（远程连接会中断，且无法从网络侧恢复）。\n\n' +
        '确认要删除 ' + route.dst + (route.gateway ? ' via ' + route.gateway : '') + ' 吗？';
      if (typeof window.confirm === 'function' && !window.confirm(message)) return;
      params.confirm = 'ui-confirm';
    }
    S.wBusy = true; S.wKind = 'routeDelete'; paintWrite();
    invoke('network.routeDelete', params).then(function (result) {
      writeResult('routeDelete', result);
    }, writeError);
  }

  function submitRouteAdd() {
    if (S.wBusy) return;
    if (!S.routeDst || !S.routeDev) {
      S.wTone = 'error'; S.wMsg = '请填写目标网段与出接口。'; paintWrite(); return;
    }
    var params = { dst: S.routeDst, dev: S.routeDev, persistent: !!S.routePersist };
    if (S.routeGateway) params.gateway = S.routeGateway;
    if (S.routeMetric) params.metric = parseInt(S.routeMetric, 10) || 0;
    if (S.routeDst === 'default' || S.routeDst === '0.0.0.0/0' || S.routeDst === '::/0') params.confirm = 'ui-confirm';
    S.wBusy = true; S.wKind = 'routeAdd'; paintWrite();
    validate('cidr', S.routeDst === 'default' ? '0.0.0.0/0' : S.routeDst).then(function () {
      return invoke('network.routeAdd', params);
    }).then(function (result) { writeResult('routeAdd', result); }, writeError);
  }

  function submitDNSSet() {
    if (S.wBusy) return;
    var servers = (S.dnsServers || '').split(/[,\s]+/).filter(Boolean);
    if (!servers.length) { S.wTone = 'error'; S.wMsg = '请填写至少一个 DNS 服务器地址。'; paintWrite(); return; }
    var search = (S.dnsSearch || '').split(/[,\s]+/).filter(Boolean);
    S.wBusy = true; S.wKind = 'dnsSet'; paintWrite();
    validate('dns', servers.join(' ')).then(function () {
      var params = { servers: servers };
      if (search.length) params.search = search;
      return invoke('network.dnsSet', params);
    }).then(function (result) { writeResult('dnsSet', result); }, writeError);
  }

  // requiresRiskConfirm 判断某动作是否需要前端强确认（与后端判定口径一致）。
  function requiresRiskConfirm(kind, ifaceName) {
    if (kind === 'ifaceDown' || kind === 'ifaceSet') {
      // 判不出管理网卡时按"可能是管理口"处理（与后端一致：不放宽）。
      if (!S.managementIface) return kind === 'ifaceDown';
      return ifaceName === S.managementIface;
    }
    return false;
  }

  // gotoFirewall 跳到防火墙视图核对放行状态（跨视图联动，不重复请求）。
  function gotoFirewall(port) {
    try {
      window.location.hash = '#/security/network?section=firewall&port=' + port.port;
    } catch (e) { /* 老浏览器忽略 */ }
  }

  // ---- 加载 ----
  function loadIfaces() {
    return invoke('network.ifaceList', {}).then(function (data) {
      S.ifaceError = ''; S.ifaceCode = ''; S.ifaceHint = '';
      S.ifaces = data.ifaces || [];
      S.backend = data.backend || '';
      S.backendDetail = data.backend_detail || '';
      S.managementIface = data.management_iface || '';
      S.managementSource = data.management_source || '';
      S.ifacesLoaded = true;
      if (data.available === false) {
        S.ifaceError = data.error || '网卡探测不可用';
        S.ifaceCode = data.error_code || '';
        S.ifaceHint = data.hint || '';
      }
      if (S.backendMeta) {
        S.backendMeta.textContent = backendText(S.backend) + (S.managementIface
          ? ' · 管理网卡 ' + S.managementIface + '（' + sourceText(S.managementSource) + '）'
          : ' · 管理网卡未能判定（改地址/停用会按更高风险处理）');
      }
      paintIfaces();
      syncForms();
    }, function (err) {
      S.ifacesLoaded = true; S.ifaces = [];
      S.ifaceError = (err && err.message) || '读取网卡失败';
      S.ifaceCode = (err && err.code) || ''; S.ifaceHint = (err && err.hint) || '';
      paintIfaces();
    });
  }
  function sourceText(source) {
    if (source === 'ssh_connection') return 'SSH 连接反推或显式指认';
    if (source === 'default_route') return '默认路由推断';
    return '未判定';
  }
  function loadRoutes() {
    return invoke('network.routeList', {}).then(function (data) {
      S.routes = data.routes || [];
      S.routesMeta = data;
      S.routesError = ''; S.routesCode = ''; S.routesHint = '';
      S.routesLoaded = true;
      if (data.available === false) {
        S.routesError = data.error || '路由表不可用';
        S.routesCode = data.error_code || '';
        S.routesHint = data.hint || '';
      }
      paintRoutes();
    }, function (err) {
      S.routesLoaded = true; S.routes = [];
      S.routesError = (err && err.message) || '读取路由表失败';
      S.routesCode = (err && err.code) || ''; S.routesHint = (err && err.hint) || '';
      paintRoutes();
    });
  }
  function loadDNS() {
    return invoke('network.dnsGet', {}).then(function (data) {
      S.dns = data;
      S.dnsError = ''; S.dnsCode = ''; S.dnsHint = '';
      S.dnsLoaded = true;
      if (data.available === false) {
        S.dnsError = data.error || 'DNS 配置不可用';
        S.dnsCode = data.error_code || '';
        S.dnsHint = data.hint || '';
      } else if (data.state) {
        // 预填表单：让"改 DNS"从"看到现状"开始，不用手抄。
        var servers = (data.state.resolved_upstreams || []).reduce(function (acc, up) {
          (up.servers || []).forEach(function (s) { if (acc.indexOf(s) < 0) acc.push(s); });
          return acc;
        }, []);
        if (!servers.length) servers = data.state.nameservers || [];
        if (servers.length && !S.dnsServers) S.dnsServers = servers.slice(0, 4).join(', ');
        if (!S.dnsSearch && data.state.search && data.state.search.length) {
          S.dnsSearch = data.state.search.filter(function (s) { return s !== '.'; }).join(' ');
        }
      }
      paintDNS();
      syncForms();
    }, function (err) {
      S.dnsLoaded = true;
      S.dnsError = (err && err.message) || '读取 DNS 配置失败';
      S.dnsCode = (err && err.code) || ''; S.dnsHint = (err && err.hint) || '';
      paintDNS();
    });
  }
  function loadPorts() {
    return invoke('network.portListen', {}).then(function (data) {
      S.ports = data.listeners || [];
      S.portsMeta = data;
      S.portsError = ''; S.portsCode = ''; S.portsHint = '';
      S.portsLoaded = true;
      if (data.available === false) {
        S.portsError = data.error || '监听端口不可用';
        S.portsCode = data.error_code || '';
        S.portsHint = data.hint || '';
      }
      paintPorts();
    }, function (err) {
      S.portsLoaded = true; S.ports = [];
      S.portsError = (err && err.message) || '读取监听端口失败';
      S.portsCode = (err && err.code) || ''; S.portsHint = (err && err.hint) || '';
      paintPorts();
    });
  }
  function loadStatus() {
    return invoke('network.netStatus', {}).then(function (data) {
      S.status = data; S.statusError = ''; S.statusCode = ''; S.statusHint = '';
      S.statusLoaded = true;
      if (data.available === false) {
        S.statusError = data.error || '连通性自检不可用';
        S.statusCode = data.error_code || '';
        S.statusHint = data.hint || '';
      }
      paintStatus();
    }, function (err) {
      S.statusLoaded = true;
      S.statusError = (err && err.message) || '连通性自检失败';
      S.statusCode = (err && err.code) || ''; S.statusHint = (err && err.hint) || '';
      paintStatus();
    });
  }
  function loadChanges() {
    return invoke('network.changes', { limit: 20 }).then(function (data) {
      S.changes = data.entries || [];
      S.journalPath = data.journal_path || '';
      S.changesLoaded = true; S.changesError = '';
      paintChanges(data);
    }, function (err) {
      S.changesLoaded = true; S.changes = [];
      S.changesError = (err && err.message) || '读取变更账本失败';
      paintChanges(null);
    });
  }
  function paintChanges(meta) {
    if (!S.changesHost) return;
    S.changesHost.textContent = '';
    if (S.changesError) { notice(S.changesHost, { message: S.changesError }, '读取变更账本失败'); return; }
    if (!S.changes.length) {
      add(S.changesHost, el('p', 'net-empty',
        '还没有记录。每次生成网络配置计划（勾选「记入变更账本」）都会在这里留一条，含原值、新值与回滚命令。'));
      return;
    }
    if (meta && meta.note) {
      var note = add(S.changesHost, el('p', 'net-field-hint', meta.note));
      note.setAttribute('role', 'note');
    }
    var t = table(['时间', '摘要', '对象', '原值', '新值', '状态', '回滚命令']);
    add(S.changesHost, t.wrap);
    S.changes.forEach(function (entry) {
      var tr = add(t.body, el('tr'));
      add(tr, el('td', 'net-mono', (entry.ts || '').replace('T', ' ').slice(0, 19)));
      add(tr, el('td', null, entry.summary || entry.action || '—'));
      add(tr, el('td', 'net-mono', entry.target || '—'));
      add(tr, el('td', 'net-mono', entry.before || '—'));
      add(tr, el('td', 'net-mono', entry.after || '—'));
      add(tr, el('td', null, entry.state === 'planned' ? '计划（未执行）' : (entry.state || '—')));
      add(tr, el('td', 'net-mono', entry.rollback_command || '—'));
    });
    if (S.journalPath) {
      add(S.changesHost, el('p', 'net-field-hint', '账本位置：' + S.journalPath));
    }
  }

  function refreshAll() {
    if (S.destroyed) return;
    S.busy = true;
    Promise.all([loadIfaces(), loadRoutes(), loadDNS(), loadPorts(), loadStatus(), loadChanges()])
      .then(function () { S.busy = false; }, function () { S.busy = false; });
  }

  // ---- 表单状态同步 ----
  function syncForms() {
    if (S.editIfaceInput) S.editIfaceInput.value = S.editIface;
    if (S.editAddrInput) S.editAddrInput.value = S.editAddress;
    if (S.editGwInput) S.editGwInput.value = S.editGateway;
    if (S.editDNSInput) S.editDNSInput.value = S.editDNS;
    if (S.routeDstInput) S.routeDstInput.value = S.routeDst;
    if (S.routeGwInput) S.routeGwInput.value = S.routeGateway;
    if (S.routeDevInput) S.routeDevInput.value = S.routeDev;
    if (S.routeMetricInput) S.routeMetricInput.value = S.routeMetric;
    if (S.routePersistInput) S.routePersistInput.checked = !!S.routePersist;
    if (S.dnsServersInput) S.dnsServersInput.value = S.dnsServers;
    if (S.dnsSearchInput) S.dnsSearchInput.value = S.dnsSearch;
    // 风险确认区：只在"目标是管理网卡"时显示。
    if (S.riskHost) {
      S.riskHost.textContent = '';
      var iface = S.editIface;
      if (iface && requiresRiskConfirm('ifaceSet', iface)) {
        var box = add(S.riskHost, el('div', 'net-risk-box'));
        add(box, el('p', 'net-risk-title', '⚠ 你正在改「当前管理网卡」的 IP'));
        add(box, el('p', 'net-risk-text',
          '新地址生效的瞬间，现有 SSH / 面板会话会中断。如果新配置有误（网段、网关、前缀写错），' +
          '你将无法远程回连，只能到机器前或用带外管理恢复。'));
        add(box, el('p', 'net-risk-text',
          '提交后面板会给出完整执行计划（含备份与回滚命令），但**不会自动执行**——' +
          '你可以先核对计划，再决定是否手工执行。'));
        var label = add(box, el('label', 'net-check-label-row'));
        var check = add(label, el('input'));
        check.type = 'checkbox';
        check.checked = !!S.wConfirmChecked;
        on(check, function () { S.wConfirmChecked = check.checked; }, 'change');
        add(label, el('span', null, '我已知悉风险，并准备好带外/本地恢复手段'));
      }
    }
  }

  // ---- 主渲染 ----
  function render(container) {
    if (!container) return null;
    S = fresh(); container.textContent = '';
    injectCSS();
    S.root = add(container, el('section', 'network'));

    var head = add(S.root, el('header', 'view-head'));
    add(head, el('h2', 'view-title', '网络管理'));
    add(head, el('p', 'view-sub',
      '查看本机网卡、地址、路由、DNS 与监听端口，并对网络配置生成可复核的变更计划（含备份、回读校验与回滚）。'));

    // ① 概览条：后端 + 管理网卡 + 刷新
    var summary = panel('概览', '');
    add(S.root, summary.panel);
    S.backendMeta = add(summary.meta, el('span', null, '正在探测…'));
    var summaryOps = add(summary.panel, el('div', 'actions'));
    var refreshBtn = add(summaryOps, el('button', 'btn btn-ghost', '刷新'));
    refreshBtn.type = 'button'; on(refreshBtn, refreshAll);

    // ② 连通性自检（放前面：进页第一眼要知道"网络通不通"）
    var statusPanel = panel('连通性自检', '默认网关 / DNS 解析 / 外网连通');
    add(S.root, statusPanel.panel);
    S.statusHost = add(statusPanel.panel, el('div', 'net-status'));

    // ③ 网卡
    var ifacePanel = panel('网卡', '点击「配置 IP」把该网卡带入下方表单');
    add(S.root, ifacePanel.panel);
    S.ifaceHost = add(ifacePanel.panel, el('div', 'net-ifaces'));

    // ④ IP 配置表单
    var formPanel = panel('配置网卡地址', '生成执行计划 · 不会自动执行');
    add(S.root, formPanel.panel);
    S.ifaceFormPanel = formPanel.panel;
    var form = add(formPanel.panel, el('div', 'net-form'));
    S.editIfaceInput = el('input', 'field-input'); S.editIfaceInput.type = 'text';
    S.editIfaceInput.placeholder = '点上方网卡卡片的「配置 IP」自动填入';
    S.editIfaceInput.setAttribute('autocomplete', 'off');
    var ifaceField = add(form, el('label', 'field'));
    add(ifaceField, el('span', 'field-label', '网卡')); add(ifaceField, S.editIfaceInput);
    on(S.editIfaceInput, function () { S.editIface = S.editIfaceInput.value.trim(); S.wConfirmChecked = false; syncForms(); }, 'input');

    S.editAddrInput = el('input', 'field-input'); S.editAddrInput.type = 'text';
    S.editAddrInput.placeholder = '192.168.1.50/24';
    S.editAddrInput.setAttribute('autocomplete', 'off');
    var addrField = add(form, el('label', 'field'));
    add(addrField, el('span', 'field-label', 'IP 地址（含前缀）')); add(addrField, S.editAddrInput);
    add(addrField, el('span', 'field-hint', '例如 192.168.1.50/24；只写地址时按单主机处理（/32）'));
    on(S.editAddrInput, function () { S.editAddress = S.editAddrInput.value.trim(); S.wConfirmChecked = false; syncForms(); }, 'input');

    S.editGwInput = el('input', 'field-input'); S.editGwInput.type = 'text';
    S.editGwInput.placeholder = '192.168.1.1（可留空）';
    S.editGwInput.setAttribute('autocomplete', 'off');
    var gwField = add(form, el('label', 'field'));
    add(gwField, el('span', 'field-label', '默认网关')); add(gwField, S.editGwInput);
    add(gwField, el('span', 'field-hint', '必须与上面的 IP 同网段，否则该网卡配完不可达'));
    on(S.editGwInput, function () { S.editGateway = S.editGwInput.value.trim(); syncForms(); }, 'input');

    S.editDNSInput = el('input', 'field-input'); S.editDNSInput.type = 'text';
    S.editDNSInput.placeholder = '223.5.5.5, 223.6.6.6（可留空 = 不改 DNS）';
    S.editDNSInput.setAttribute('autocomplete', 'off');
    var dnsField = add(form, el('label', 'field'));
    add(dnsField, el('span', 'field-label', 'DNS（随网卡下发，可选）')); add(dnsField, S.editDNSInput);
    on(S.editDNSInput, function () { S.editDNS = S.editDNSInput.value.trim(); syncForms(); }, 'input');

    S.riskHost = add(formPanel.panel, el('div', 'net-risk-zone'));
    var formOps = add(formPanel.panel, el('div', 'net-form-ops'));
    S.wSubmit = add(formOps, el('button', 'btn btn-primary', '生成配置计划'));
    S.wSubmit.type = 'button'; on(S.wSubmit, submitIfaceSet);
    S.wMsgHost = add(formPanel.panel, el('div', 'net-write-msg'));
    S.planHost = add(formPanel.panel, el('div', 'net-plan-host'));

    // ⑤ 路由
    var routePanel = panel('路由表', '');
    add(S.root, routePanel.panel);
    S.routesMeta = el('span', null, '');
    S.routesHost = add(routePanel.panel, el('div', 'net-routes'));

    var addRoute = add(routePanel.panel, el('div', 'net-form net-form-inline'));
    S.routeDstInput = el('input', 'field-input'); S.routeDstInput.type = 'text';
    S.routeDstInput.placeholder = '目标网段，如 10.0.0.0/8 或 default';
    S.routeDstInput.setAttribute('autocomplete', 'off');
    var dstField = add(addRoute, el('label', 'field'));
    add(dstField, el('span', 'field-label', '目标')); add(dstField, S.routeDstInput);
    on(S.routeDstInput, function () { S.routeDst = S.routeDstInput.value.trim(); }, 'input');

    S.routeGwInput = el('input', 'field-input'); S.routeGwInput.type = 'text';
    S.routeGwInput.placeholder = '下一跳（直连路由可留空）';
    S.routeGwInput.setAttribute('autocomplete', 'off');
    var rgwField = add(addRoute, el('label', 'field'));
    add(rgwField, el('span', 'field-label', '网关')); add(rgwField, S.routeGwInput);
    on(S.routeGwInput, function () { S.routeGateway = S.routeGwInput.value.trim(); }, 'input');

    S.routeDevInput = el('input', 'field-input'); S.routeDevInput.type = 'text';
    S.routeDevInput.placeholder = '出接口，如 enp5s0';
    S.routeDevInput.setAttribute('autocomplete', 'off');
    var devField = add(addRoute, el('label', 'field'));
    add(devField, el('span', 'field-label', '出接口')); add(devField, S.routeDevInput);
    on(S.routeDevInput, function () { S.routeDev = S.routeDevInput.value.trim(); }, 'input');

    S.routeMetricInput = el('input', 'field-input'); S.routeMetricInput.type = 'number';
    S.routeMetricInput.min = '0'; S.routeMetricInput.placeholder = '留空 = 默认';
    var metricField = add(addRoute, el('label', 'field'));
    add(metricField, el('span', 'field-label', 'metric')); add(metricField, S.routeMetricInput);
    on(S.routeMetricInput, function () { S.routeMetric = S.routeMetricInput.value; }, 'input');

    var persistLabel = add(addRoute, el('label', 'net-check-label-row'));
    S.routePersistInput = add(persistLabel, el('input')); S.routePersistInput.type = 'checkbox';
    on(S.routePersistInput, function () { S.routePersist = S.routePersistInput.checked; }, 'change');
    add(persistLabel, el('span', null, '重启后保留（计划里附持久化写法）'));

    var routeOps = add(routePanel.panel, el('div', 'net-form-ops'));
    var addBtn = add(routeOps, el('button', 'btn btn-ghost', '生成添加计划'));
    addBtn.type = 'button'; on(addBtn, submitRouteAdd);

    // ⑥ DNS 配置
    var dnsSetPanel = panel('修改系统 DNS', '生成执行计划 · 不会自动执行');
    add(S.root, dnsSetPanel.panel);
    var dnsForm = add(dnsSetPanel.panel, el('div', 'net-form'));
    S.dnsServersInput = el('input', 'field-input'); S.dnsServersInput.type = 'text';
    S.dnsServersInput.placeholder = '223.5.5.5, 223.6.6.6';
    S.dnsServersInput.setAttribute('autocomplete', 'off');
    var dsField = add(dnsForm, el('label', 'field'));
    add(dsField, el('span', 'field-label', 'DNS 服务器（最多 4 个）')); add(dsField, S.dnsServersInput);
    add(dsField, el('span', 'field-hint', '只接受 IPv4/IPv6 地址；主机名会形成解析循环，会被拒绝'));
    on(S.dnsServersInput, function () { S.dnsServers = S.dnsServersInput.value; }, 'input');

    S.dnsSearchInput = el('input', 'field-input'); S.dnsSearchInput.type = 'text';
    S.dnsSearchInput.placeholder = 'corp.example.com（可留空）';
    S.dnsSearchInput.setAttribute('autocomplete', 'off');
    var dsearchField = add(dnsForm, el('label', 'field'));
    add(dsearchField, el('span', 'field-label', 'search 域（可选）')); add(dsearchField, S.dnsSearchInput);
    on(S.dnsSearchInput, function () { S.dnsSearch = S.dnsSearchInput.value; }, 'input');

    var dnsOps = add(dnsSetPanel.panel, el('div', 'net-form-ops'));
    var dnsBtn = add(dnsOps, el('button', 'btn btn-ghost', '生成 DNS 变更计划'));
    dnsBtn.type = 'button'; on(dnsBtn, submitDNSSet);
    S.dnsHost = add(dnsSetPanel.panel, el('div', 'net-dns-state'));

    // ⑦ 监听端口
    var portPanel = panel('监听端口', '点「核对放行」跳到防火墙视图');
    add(S.root, portPanel.panel);
    S.portsHost = add(portPanel.panel, el('div', 'net-ports'));

    // ⑧ 变更账本
    var changesPanel = panel('变更记录', '每次生成计划都会留痕，含回滚命令');
    add(S.root, changesPanel.panel);
    S.changesHost = add(changesPanel.panel, el('div', 'net-changes'));

    syncForms();
    paintIfaces(); paintRoutes(); paintDNS(); paintPorts(); paintStatus(); paintPlan(); paintWrite();
    refreshAll();
    return { destroy: function () { S.destroyed = true; } };
  }

  // ---- 样式（本视图局部，不污染全局）----
  function injectCSS() {
    if (document.getElementById('kore-network-css')) return;
    var css = document.createElement('style');
    css.id = 'kore-network-css';
    css.textContent = [
      '.network .net-iface-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;}',
      '.network .net-iface-card{border:1px solid var(--kore-border,#ddd);border-radius:8px;padding:12px;background:var(--kore-card,#fff);}',
      '.network .net-iface-card.net-iface-mgmt{border-color:#d98b00;box-shadow:0 0 0 1px #d98b0033 inset;}',
      '.network .net-iface-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;}',
      '.network .net-iface-name{font-weight:600;font-family:ui-monospace,monospace;}',
      '.network .net-badge{font-size:12px;padding:2px 8px;border-radius:999px;background:#eee;color:#444;white-space:nowrap;}',
      '.network .net-badge-up{background:#e6f7e9;color:#1a7f37;}',
      '.network .net-badge-down{background:#fdecec;color:#b42318;}',
      '.network .net-badge-unknown{background:#fff4e5;color:#8a5300;}',
      '.network .net-badge-warn{background:#fff4e5;color:#8a5300;}',
      '.network .net-badge-mgmt{background:#fff1d6;color:#8a5300;font-weight:600;}',
      '.network .net-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:0;font-size:13px;}',
      '.network .net-kv dt{color:#666;}',
      '.network .net-kv dd{margin:0;word-break:break-all;white-space:pre-wrap;}',
      '.network .net-iface-ops{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;}',
      '.network .net-table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;}',
      '.network .net-table{width:100%;border-collapse:collapse;font-size:13px;min-width:640px;}',
      '.network .net-table th,.network .net-table td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--kore-border,#eee);vertical-align:top;}',
      '.network .net-table th{color:#666;font-weight:600;white-space:nowrap;}',
      '.network .net-row-important{background:#fff8e6;}',
      '.network .net-mono{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;}',
      '.network .net-empty{color:#777;padding:10px 0;}',
      '.network .net-empty-hint{color:#888;font-size:13px;}',
      '.network .net-notice{border-radius:8px;padding:10px 12px;margin:8px 0;font-size:13px;}',
      '.network .net-notice-error{background:#fdecec;border:1px solid #f5c2c0;}',
      '.network .net-notice-ok{background:#e6f7e9;border:1px solid #b7e4c0;}',
      '.network .net-notice-warn{background:#fff4e5;border:1px solid #ffd79a;}',
      '.network .net-notice-text{margin:0 0 4px;font-weight:600;}',
      '.network .net-notice-hint{margin:2px 0 0;color:#555;}',
      '.network .net-notice-code{margin:4px 0 0;color:#888;font-family:ui-monospace,monospace;font-size:12px;}',
      '.network .net-warn{background:#fff4e5;border-radius:8px;padding:8px 10px;margin-top:8px;}',
      '.network .net-warn-text{margin:2px 0;font-size:13px;color:#8a5300;}',
      '.network .net-form{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;align-items:end;}',
      '.network .net-form-inline{margin-top:12px;}',
      '.network .net-form-ops{display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap;}',
      '.network .net-field-hint{color:#888;font-size:12px;}',
      '.network .net-risk-zone:empty{display:none;}',
      '.network .net-risk-box{border:2px solid #d92d20;border-radius:8px;padding:12px;margin:10px 0;background:#fff5f5;}',
      '.network .net-risk-title{margin:0 0 6px;font-weight:700;color:#b42318;}',
      '.network .net-risk-text{margin:4px 0;font-size:13px;color:#7a271a;}',
      '.network .net-risk{font-size:12px;padding:2px 8px;border-radius:999px;white-space:nowrap;}',
      '.network .net-risk-high{background:#fdecec;color:#b42318;font-weight:600;}',
      '.network .net-risk-med{background:#fff4e5;color:#8a5300;}',
      '.network .net-risk-low{background:#eef2f6;color:#475467;}',
      '.network .net-plan{border:1px solid var(--kore-border,#ddd);border-radius:8px;padding:12px;margin-top:12px;}',
      '.network .net-plan-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;}',
      '.network .net-steps{margin:10px 0 0;padding-left:0;list-style:none;}',
      '.network .net-step{border-left:3px solid #ccc;padding:6px 0 6px 10px;margin-bottom:8px;}',
      '.network .net-step-backup{border-left-color:#8a5300;}',
      '.network .net-step-apply{border-left-color:#1a7f37;}',
      '.network .net-step-verify{border-left-color:#0b6bcb;}',
      '.network .net-step-rollback{border-left-color:#b42318;}',
      '.network .net-step-head{display:flex;gap:6px;align-items:center;margin-bottom:4px;}',
      '.network .net-step-phase{font-weight:600;font-size:13px;}',
      '.network .net-step-cmd{display:block;background:#f5f7fa;border-radius:6px;padding:6px 8px;font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;white-space:pre-wrap;}',
      '.network .net-step-note{margin:4px 0 0;font-size:12px;color:#666;}',
      '.network .net-status-head{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px;}',
      '.network .net-status-summary{margin:0;font-size:14px;}',
      '.network .net-checks{list-style:none;margin:0;padding:0;}',
      '.network .net-check{display:flex;gap:8px;padding:6px 0;border-bottom:1px solid #f0f0f0;}',
      '.network .net-check-mark{font-weight:700;width:16px;flex:0 0 16px;}',
      '.network .net-check-ok .net-check-mark{color:#1a7f37;}',
      '.network .net-check-fail .net-check-mark{color:#b42318;}',
      '.network .net-check-body{display:flex;flex-direction:column;gap:2px;font-size:13px;}',
      '.network .net-check-label{font-weight:600;}',
      '.network .net-check-detail{color:#555;}',
      '.network .net-check-meta{color:#888;font-size:12px;}',
      '.network .net-port-summary{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:8px;font-size:13px;}',
      '.network .net-port-stat{font-weight:600;}',
      '.network .net-port-exposed{color:#b42318;}',
      '.network .net-port-hint{color:#8a5300;background:#fff4e5;padding:2px 8px;border-radius:999px;font-size:12px;}',
      '.network .net-check-label-row{display:flex;gap:8px;align-items:center;font-size:13px;margin-top:8px;min-height:44px;}',
      '.network .net-check-label-row input{width:20px;height:20px;}',
      '.network .btn-sm{padding:4px 10px;font-size:12px;min-height:44px;min-width:44px;}',
      // 触摸目标 ≥44px（G-28 / 裁决41）。
      '.network .btn,.network .btn-sm,.network .field-input{min-height:44px;}',
      // 手机适配：窄屏单列 + 表格横向滚动（不压缩内容）。
      '@media (max-width:560px){',
      '  .network .net-iface-grid{grid-template-columns:1fr;}',
      '  .network .net-form{grid-template-columns:1fr;}',
      '  .network .net-kv{grid-template-columns:1fr;}',
      '  .network .net-kv dt{margin-top:6px;font-size:12px;}',
      '}'
    ].join('\n');
    document.head.appendChild(css);
  }

  window.KoreNetwork = { render: render };
})();
