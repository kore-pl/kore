/* kore 主壳 · Redis 管理（web/redis.js）——零框架 / 零 CDN / 无外链。
   调用形态：POST /api/v1/invoke/redis/redis.<action>（插件 id 与业务域名一致，
   方法段写完整限定名；裸动词只是插件侧兼容，不得依赖）。
   数据：redis.instances / redis.info
        + 逻辑库与分类型键管理（redis 0.7.0）：dbList / dbSelect / keyScan / keyValue /
          keySet / keyDelete / keyTtl / keyRename
        + 运维四方法 redis.persistence / redis.memory / redis.slowlog / redis.keyInfo。
   交互：顶部 DB0–DB15 逻辑库选择器（带各库键数）→ 键表按库 + 类型过滤 + 分页；
   点键打开「键详情」：分类型结构化表格（string/hash/list/set/zset），可直接改值并
   整体保存（keySet replace），TTL 一键 1h/1d/7d/永久；批量删除走 keyDelete。
   与旧版差异：键空间相关调用一律显式带 db，不再依赖连接配置里的默认库。
   本视图新增样式（redis-ops-* / redis-detail-* / redis-slow-*）随视图注入，
   不改 style.css；界面只把键名/类型/值写 textContent，不拼 HTML。 */
(function () {
  'use strict';
  var API = '/api/v1/invoke/redis/', DISCOVER = '/api/v1/invoke/discover/', TIMEOUT_MS = 15000;
  function fresh() {
    return { root: null, instances: [], selected: '', loadError: '', info: null, infoError: '',
      keys: [], pattern: '*', limit: 200, scanned: 0, truncated: false, keysLoaded: false, keysError: '',
      shown: 50, step: 50, totalKeys: 0, loadingMore: false,
      activeKey: null, value: null, valueError: '', valueAsked: false, checked: Object.create(null), notice: '',
      persist: null, persistError: '', memory: null, memoryError: '',
      slowlog: null, slowlogError: '', slowlogLoaded: false, keyInfo: null, keyInfoError: '',
      busy: false, destroyed: false, discoveryState: 'loading', discovery: null, discoveryError: '',
      autoNotice: null, autoPending: false,
      // 逻辑库（DB0–DB15）：dbs 是各库键数，db 是当前选中的库；键空间调用都显式带 db。
      dbs: [], db: 0, dbLoading: false, dbError: '', dbTotalKeys: 0, dbConfigured: 0, dbPanel: null, dbHost: null,
      // 键表：类型过滤 + 分页（keyScan 的 page/page_size），totalInDB 是该库 DBSIZE 总数。
      keyTypeFilter: '', page: 1, pageSize: 50, totalInDB: 0, hasMore: false,
      // 结构化值编辑（keySet）：编辑态数据 + 保存态反馈。
      edit: null, editBusy: false, editError: '', editNotice: '',
      // 清库（redis.dbFlush）：confirm 勾选 + 逐字短语 + 审计说明。
      flushPanel: null, flushHost: null, flushConfirm: false, flushText: '', flushNote: '',
      flushBusy: false, flushError: '', flushNotice: '',
      // 写入键（redis.set）：类型/键/文本/行数据/TTL 预设；值按类型由 buildSetValue 组装。
      setKey: '', setType: 'string', setText: '', setTTL: 0, setBusy: false, setError: '', setNotice: '',
      setFormHost: null, setResultHost: null, writePanel: null,
      // 服务端配置（redis.serverConfig.get/set）：三个白名单参数。
      cfg: null, cfgError: '', cfgBusy: false, cfgNotice: '', cfgHost: null, cfgPanel: null, bgBusy: false,
      // 键管理（redis.rename / redis.move / redis.copy）：目标键 / 目标库 / 覆盖确认由人显式给出。
      keyMgrOp: 'rename', keyMgrTarget: '', keyMgrDB: 1, keyMgrReplace: false, keyMgrConfirm: false,
      keyMgrBusy: false, keyMgrError: '', keyMgrNotice: '', keyMgrHost: null };
  }
  var S = fresh();
  function el(tag, cls, text) {
    var n = document.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text); return n;
  }
  function add(p, c) { p.appendChild(c); return c; }
  function on(n, fn) { n.addEventListener('click', fn); return n; }
  // 本地化（ADR-0021）：切英文后本页用户可见文案走 en-US 表；语言包未就绪/缺键时
  // i18n.t 返回键名本身，这里以 hit !== key 拦截并回退到原中文，中文态零影响、不露裸键。
  function tr(key, fallback, params) {
    var i18n = window.KoreI18n;
    if (i18n && typeof i18n.t === 'function') {
      var hit = i18n.t(key, params);
      if (hit && hit !== key) return hit;
    }
    var out = fallback === undefined || fallback === null ? key : String(fallback);
    if (params) {
      for (var k in params) {
        if (Object.prototype.hasOwnProperty.call(params, k)) out = out.split('{' + k + '}').join(String(params[k]));
      }
    }
    return out;
  }
  function cookie(name) {
    var parts = document.cookie ? document.cookie.split(';') : [];
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].trim(); if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    } return '';
  }
  function invokeAt(base, method, params) {
    var token = cookie('kore_csrf'); if (!token) return Promise.reject(new Error(tr('redis.err.noCsrf', '缺少 CSRF 令牌，请刷新页面或重新登录')));
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var init = { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token }, body: JSON.stringify(params || {}) };
    if (ctrl) init.signal = ctrl.signal;
    return fetch(base + method, init).then(function (res) {
      return res.text().then(function (raw) {
        if (timer !== null) clearTimeout(timer);
        var data = {}; if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (res.ok) return data;
        var err = new Error((data.code ? data.code + '：' : '') + (data.message || ('请求失败（HTTP ' + res.status + '）')));
        err.code = data.code || ''; throw err;
      });
    }, function (err) {
      if (timer !== null) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error(tr('redis.err.timeoutPrefix', '请求超时（') + (TIMEOUT_MS / 1000) + ' 秒）');
      throw err;
    });
  }
  function invoke(method, params) { return invokeAt(API, method, params); }
  function fmtInt(n) { return typeof n === 'number' && isFinite(n) ? n.toLocaleString('zh-CN') : '—'; }
  function fmtUptime(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '—';
    var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    if (d) return d + ' 天 ' + h + ' 小时'; return h ? h + ' 小时 ' + m + ' 分' : m + ' 分';
  }
  function fmtTTL(sec) {
    if (sec === -1) return tr('redis.ttl.never', '永不过期');
    if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '—';
    if (sec < 60) return sec + ' 秒'; if (sec < 3600) return Math.floor(sec / 60) + ' 分';
    if (sec < 86400) return Math.floor(sec / 3600) + ' 小时'; return Math.floor(sec / 86400) + ' 天';
  }
  function fmtBytes(n) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0) return '—';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'], v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (i ? v.toFixed(v < 10 ? 2 : 1) : String(v)) + ' ' + units[i];
  }
  function fmtDurUS(us) {
    if (typeof us !== 'number' || !isFinite(us) || us < 0) return '—';
    if (us < 1000) return us + ' µs';
    if (us < 1000000) return (us / 1000).toFixed(us < 10000 ? 2 : 1) + ' ms';
    return (us / 1000000).toFixed(2) + ' s';
  }
  function fmtClock(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return '—';
    var d = new Date(sec * 1000);
    return d.toLocaleDateString('zh-CN') + ' ' + d.toLocaleTimeString('zh-CN', { hour12: false });
  }
  function fmtAgo(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return '—';
    var diff = Math.max(0, Math.floor(Date.now() / 1000) - sec);
    if (diff < 90) return diff + ' 秒前';
    if (diff < 90000) return Math.floor(diff / 60) + ' 分前';
    return Math.floor(diff / 86400) + ' 天前';
  }
  function chip(tone, text) {
    var c = el('span', 'chip chip-' + tone), dot = el('span', 'dot');
    dot.classList.add(tone); c.appendChild(dot); c.appendChild(el('span', null, text)); return c; }
  function notice(text, ok) {
    var n = el('div', 'db-notice' + (ok ? ' redis-notice-ok' : ''), text); n.setAttribute('role', 'alert'); return n; }
  function panel(title, metaText) {
    var p = el('section', 'panel'), h = add(p, el('div', 'panel-head'));
    add(h, el('span', 'panel-title', title));
    return { panel: p, head: h, meta: add(h, el('span', 'panel-meta', metaText || '')) }; }
  function dbLabel(svc) { return svc && svc.id === 'redis' ? 'Redis' : 'Redis'; }
  function shortVersion(version) { return String(version || '').split(/[-~+]/)[0]; }
  function svcPort(svc) { return svc && svc.port ? svc.port : 6379; }
  // 与 db.js 同一口径：0.2.0 起用 client_version / server_version / version_source，
  // 0.1.0 只有 version（客户端 `--version` 输出）。旧字段按客户端版本归一，绝不当服务端；
  // 旧版发现到运行中的服务却没有版本时降级为 client（空版本），不误判成「未检测到」。
  function normalizeService(svc) {
    if (!svc) return null;
    if (!svc.version_source) {
      if (svc.version) {
        svc.client_version = svc.version;
        svc.version_source = 'client';
      } else if (svc.found && svc.running) {
        svc.version_source = 'client';
      } else {
        svc.version_source = 'unknown';
      }
    }
    return svc;
  }
  // 三态优先级：server（真实服务端版本）→ found && running（可能只有客户端版本）→ 空态。
  function pickService(list) {
    var candidates = (list || []).map(normalizeService).filter(function (s) {
      return s && s.id === 'redis';
    });
    var server = candidates.filter(function (s) { return s.version_source === 'server'; });
    if (server.length) return server[0];
    var running = candidates.filter(function (s) { return s.found && s.running; });
    return running.length ? running[0] : null;
  }
  // 已连通的实例：instances 的 reachable=true 表示"用配置里的凭据真实连上服务端"，
  // 它的 version 就是服务端版本：优先级 已连通实例 > discover.server_version > discover.client_version。
  function connectedInstance() {
    for (var i = 0; i < S.instances.length; i++) {
      if (S.instances[i] && S.instances[i].reachable) return S.instances[i];
    }
    return null;
  }
  // hintFor 把后端 error 原文翻译成「怎么办」；NOAUTH 直接给出 requirepass 位置。
  function hintFor(text) {
    var msg = String(text || '');
    if (/NOAUTH|WRONGPASS|AUTH|invalid password|认证/i.test(msg)) {
      return tr('redis.hint.auth', '请确认 Redis 密码，可在 /etc/redis/redis.conf 的 requirepass 查看；') +
        tr('redis.hint.authDocker', 'Docker 启动的 Redis 看容器命令里的 --requirepass 或 REDIS_PASSWORD 环境变量。');
    }
    if (/refused|连接.*失败|dial tcp/i.test(msg)) {
      return tr('redis.hint.refused', 'Redis 未在目标端口监听：确认服务已启动（systemctl status redis-server），') +
        tr('redis.hint.dockerPort', 'Docker 用 docker ps 核对端口映射。');
    }
    if (/no such host|Name or service not known/i.test(msg)) {
      return tr('redis.hint.host', '主机名无法解析：本机 Redis 请填 127.0.0.1，远程服务请填可解析的 IP 或域名。');
    }
    return tr('redis.hint.generic', '检查地址、端口和密码，确认 Redis 已启动并允许从本机连接，然后重试。');
  }
  function autoBanner() {
    if (!S.bannerHost) return;
    var host = S.bannerHost;
    host.textContent = '';
    var box = add(host, el('section', 'db-autodetect'));
    box.setAttribute('role', 'status');
    var main = add(box, el('div', 'db-auto-main'));
    var actions = add(box, el('div', 'db-auto-actions'));
    function badge(text) { add(main, el('span', 'db-auto-badge', text)); }
    function title(text) { add(main, el('p', 'db-auto-title', text)); }
    function text(value) { add(main, el('p', 'db-auto-text', value)); }
    function act(cls, label, fn) { add(actions, btn(cls, label, fn)); }

    // 优先级①：实例已连通时以实例的服务端版本为准，避免"横幅说没连上、实例卡说可达"。
    var conn = connectedInstance();
    if (conn) {
      var connVersion = shortVersion(conn.version);
      badge(tr('redis.badge.connected', '已连接'));
      title('已连接 Redis' + (connVersion ? ' ' + connVersion : '') +
        '（' + (conn.host || '127.0.0.1') + ':' + (conn.port || 6379) + '）');
      text(tr('redis.detect.connTrust1', '服务端版本来自已连通的连接（用配置里的凭据真实连上服务端），比本机自动检测更可信；') +
        tr('redis.detect.connTrust2', '自动检测只探到客户端版本时以这里为准。连接信息可在右上角「设置」里修改。'));
      if (S.autoNotice) {
        add(main, el('p', 'db-auto-result ' + (S.autoNotice.tone || 'ok'), S.autoNotice.text));
      }
      act('btn-primary', tr('redis.btn.editConn', '修改连接'), function () { openSettings(false); });
      act('btn-ghost', tr('redis.btn.redetect', '重新检测'), detect);
      return;
    }

    if (S.discoveryState === 'loading') {
      badge(tr('redis.badge.detect', '自动检测'));
      title(tr('redis.detect.loading', '正在检测本机 Redis…'));
      text(tr('redis.detect.readonly', '检测只读本机命令与监听端口，不会安装或启动任何服务。'));
      return;
    }
    if (S.discoveryState === 'error') {
      box.classList.add('is-none');
      badge(tr('redis.badge.detectFail', '自动检测不可用'));
      title(tr('redis.detect.failed', '未能完成自动检测'));
      text(tr('redis.label.reason', '原因：') + S.discoveryError + '。可以手动填写连接信息，或点“重新检测”。');
      act('btn-ghost', tr('redis.btn.redetect', '重新检测'), detect);
      act('btn-primary', tr('redis.btn.manualConfig', '手动配置'), function () { openSettings(false); });
      return;
    }
    var svc = S.discovery;
    if (!svc) {
      box.classList.add('is-none');
      badge(tr('redis.badge.detect', '自动检测'));
      title(tr('redis.detect.notFound', '未检测到本机 Redis'));
      text(tr('redis.detect.install1', '安装服务后刷新本页会自动识别。Debian/Ubuntu：sudo apt install redis-server；') +
        tr('redis.detect.install2', 'RHEL：sudo dnf install redis。已有远程 Redis 可直接手动配置。'));
      act('btn-ghost', tr('redis.btn.redetect', '重新检测'), detect);
      act('btn-primary', tr('redis.btn.manualConfig', '手动配置'), function () { openSettings(false); });
      return;
    }
    if (svc.version_source !== 'server' && svc.version_source !== 'client') {
      // unknown：不显示横幅，回落到空态（detect 已把 unknown 置空，这里只作收口）。
      S.discovery = null;
      autoBanner();
      return;
    }
    if (!svc.running) {
      box.classList.add('is-none');
      badge(tr('redis.badge.detect', '自动检测'));
      var stopped = shortVersion(svc.server_version || svc.client_version);
      title('检测到本机 Redis' + (stopped ? ' ' + stopped : '') + tr('redis.detect.notRunningSuffix', '，但服务未运行'));
      text(tr('redis.detect.startHint', '启动服务后再点“重新检测”：systemctl start redis-server（或 redis）。'));
      act('btn-ghost', tr('redis.btn.redetect', '重新检测'), detect);
      act('btn-primary', tr('redis.btn.manualConfig', '手动配置'), function () { openSettings(false); });
      return;
    }
    if (svc.version_source === 'server') {
      // server：版本来自真实服务端 INFO（可能带密码），可以放心展示。
      var serverVersion = shortVersion(svc.server_version);
      badge(tr('redis.badge.detect', '自动检测'));
      title('检测到本机 Redis' + (serverVersion ? ' ' + serverVersion : '') +
        '（127.0.0.1:' + svcPort(svc) + '）');
      text(S.autoNotice && S.autoNotice.tone === 'ok'
        ? tr('redis.detect.autoOk', '已自动填入主机、端口并连接成功；可在右上角「设置」里修改连接信息。')
        : tr('redis.detect.autoClient', '已自动填入主机、端口；点“一键连接”后只需填写密码。'));
      if (S.autoNotice) {
        add(main, el('p', 'db-auto-result ' + (S.autoNotice.tone || 'ok'), S.autoNotice.text));
      }
      act('btn-primary', tr('redis.btn.oneClick', '一键连接'), function () { openSettings(true); });
      act('btn-ghost', tr('redis.btn.redetect', '重新检测'), detect);
      return;
    }
    // client：只拿到客户端版本，服务端不可达/需要密码——绝不把 client_version 当服务端版本。
    var clientVersion = String(svc.client_version || '').trim();
    badge(tr('redis.badge.detect', '自动检测'));
    title(tr('redis.detect.clientOnly', '检测到本机 Redis 客户端（未连上服务端，需要密码）'));
    text('本机只探测到' + (clientVersion ? '客户端版本 ' + clientVersion : tr('redis.detect.clientNoVer', '客户端，未拿到版本号')) +
      tr('redis.detect.clientSuffix', '，没有连上服务端；连上真实服务端后这里会显示服务端版本。') +
      tr('redis.detect.autoClient', '已自动填入主机、端口；点“一键连接”后只需填写密码。'));
    if (S.autoNotice) {
      add(main, el('p', 'db-auto-result ' + (S.autoNotice.tone || 'ok'), S.autoNotice.text));
    }
    act('btn-primary', tr('redis.btn.oneClick', '一键连接'), function () { openSettings(true); });
    act('btn-ghost', tr('redis.btn.redetect', '重新检测'), detect);
  }
  function btn(cls, label, fn) {
    var b = el('button', 'btn ' + cls, label); b.type = 'button';
    if (fn) on(b, fn);
    return b;
  }
  function paintNotice() {
    if (!S.noticeHost) return;
    S.noticeHost.textContent = ''; if (S.notice) S.noticeHost.appendChild(notice(S.notice, true)); }
  function paintInstances() {
    if (!S.instBody) return;
    S.instBody.textContent = ''; S.instCount.textContent = S.instances.length ? S.instances.length + ' 个连接' : '';
    if (S.loadError) {
      var fail = add(S.instBody, el('div', 'empty-state'));
      add(fail, el('p', 'empty-state-title', tr('redis.empty.loadFail', '读取连接失败')));
      add(fail, el('p', 'empty-state-text', S.loadError));
      add(fail, el('p', 'empty-state-text', tr('redis.label.howto', '怎么办：') + hintFor(S.loadError)));
      var retry = add(fail, el('button', 'btn btn-primary', tr('redis.btn.reload', '重新读取')));
      retry.type = 'button'; on(retry, function () { loadInstances(false); });
      return;
    }
    if (!S.instances.length) {
      var empty = add(S.instBody, el('div', 'empty-state'));
      add(empty, el('p', 'empty-state-title', tr('redis.empty.noConn', '还没有 Redis 连接')));
      var svc = S.discovery, why;
      if (S.discoveryState === 'loading') {
        why = tr('redis.detect.loadingInline', '正在检测本机 Redis…检测完成后这里会出现一键连接入口。');
      } else if (svc && svc.running) {
        var detected = svc.version_source === 'server'
          ? ' ' + shortVersion(svc.server_version)
          : ' 客户端（未连上服务端，需要密码）';
        why = tr('redis.empty.detected', '已检测到本机 Redis') + detected + tr('redis.empty.detectedSuffix', '。点上方“一键连接”，只需填写密码即可。');
      } else if (svc) {
        why = tr('redis.empty.notRunningLong', '检测到本机 Redis，但服务未运行。启动服务后点上方“重新检测”。');
      } else {
        why = tr('redis.empty.notFoundLong', '未检测到本机 Redis。安装后刷新本页会自动识别：Debian/Ubuntu 用 sudo apt install redis-server，RHEL 用 sudo dnf install redis。');
      }
      add(empty, el('p', 'empty-state-text', why));
      var ops = add(empty, el('div', 'db-auto-actions'));
      if (svc && svc.running) {
        var one = add(ops, el('button', 'btn btn-primary', tr('redis.btn.oneClick', '一键连接'))); one.type = 'button';
        on(one, function () { openSettings(true); });
      }
      var addBtn = add(ops, el('button', 'btn btn-primary', tr('redis.btn.manualConfig', '手动配置')));
      addBtn.type = 'button'; on(addBtn, function () { openSettings(false); });
      var re = add(ops, el('button', 'btn btn-ghost', tr('redis.btn.redetect', '重新检测'))); re.type = 'button'; on(re, detect);
      return;
    }
    var grid = add(S.instBody, el('div', 'redis-instances'));
    S.instances.forEach(function (inst) {
      var active = inst.name === S.selected, card = add(grid, el('button', 'redis-instance' + (active ? ' is-active' : '')));
      card.type = 'button'; card.setAttribute('aria-pressed', active ? 'true' : 'false');
      var top = add(card, el('div', 'redis-inst-head')); add(top, el('span', 'redis-inst-name', inst.name === 'default' ? tr('redis.label.defaultConn', '默认连接') : inst.name));
      top.appendChild(chip(inst.reachable ? 'ok' : 'fail', inst.reachable ? tr('redis.badge.reachable', '可达') : tr('redis.badge.unreachable', '不可达')));
      add(card, el('div', 'redis-inst-meta', (inst.host || '—') + ':' + (inst.port || 6379)));
      if (inst.reachable) add(card, el('div', 'redis-inst-version', (inst.version || tr('redis.label.verUnknown', '版本未知')) + ' · 运行 ' + fmtUptime(inst.uptime_s)));
      else {
        add(card, el('div', 'redis-inst-error', tr('redis.label.connFail', '连接失败：') + (inst.error || tr('redis.label.reasonUnknown', '原因未知')))).title = inst.error || '';
        add(card, el('div', 'db-inst-hint', tr('redis.label.howto', '怎么办：') + hintFor(inst.error)));
      }
      on(card, function () { selectInstance(inst.name); });
    });
  }
  // keyspaceTotal 汇总 INFO keyspace 各 db 的键数：分页的「共 N 个键」用它，
  // 不用 SCAN 返回的 scanned（那是本次扫描到的条数，不是键空间总量）。
  function keyspaceTotal(info) {
    var ks = (info && info.keyspace) || {}, total = 0, found = false;
    Object.keys(ks).forEach(function (name) {
      var m = /keys=(\d+)/.exec(String(ks[name] || ''));
      if (!m) return;
      total += parseInt(m[1], 10) || 0;
      found = true;
    });
    return found ? total : 0;
  }
  function paintInfo() {
    if (!S.infoHost) return;
    S.totalKeys = keyspaceTotal(S.info);
    paintKeyFooter();
    S.infoPanel.hidden = !S.selected; S.infoHost.textContent = '';
    if (!S.selected) return;
    if (S.infoError) { S.infoHost.appendChild(notice(tr('redis.err.infoFail', '信息读取失败：') + S.infoError)); return; }
    if (!S.info) { add(S.infoHost, el('div', 'muted redis-loading', tr('redis.status.infoLoading', '正在读取连接信息…'))); return; }
    var info = S.info, server = info.server || {}, clients = info.clients || {}, memory = info.memory || {}, stats = info.stats || {};
    var hits = stats.keyspace_hits || 0, misses = stats.keyspace_misses || 0, total = hits + misses;
    var grid = add(S.infoHost, el('div', 'redis-stats'));
    [[tr('redis.stat.version', '服务版本'), server.version || '—'], [tr('redis.stat.uptime', '运行时长'), fmtUptime(server.uptime_s)], [tr('redis.stat.clients', '客户端连接'), fmtInt(clients.connected)],
      [tr('redis.stat.tcpPort', 'TCP 端口'), fmtInt(server.tcp_port)], [tr('redis.stat.memUsed', '内存使用'), memory.used_memory_human || '—'],
      [tr('redis.stat.memPeak', '内存峰值'), memory.used_memory_peak_human || '—'], [tr('redis.stat.maxMem', '最大内存'), memory.maxmemory_human || tr('redis.stat.unlimited', '不限制')],
      [tr('redis.stat.hitRate', '命中率'), total ? (hits / total * 100).toFixed(1) + '%' : '—']
    ].forEach(function (item) {
      var cell = add(grid, el('div', 'redis-stat'));
      add(cell, el('span', 'redis-stat-label', item[0])); add(cell, el('span', 'redis-stat-value', item[1]));
    });
    var ks = info.keyspace || {}, names = Object.keys(ks).sort(), ksRow = add(S.infoHost, el('div', 'redis-keyspace'));
    add(ksRow, el('span', 'redis-stat-label', 'keyspace'));
    if (!names.length) { add(ksRow, el('span', 'muted', tr('redis.keyspace.none', '没有任何键'))); return; }
    names.forEach(function (name) {
      var m = /keys=(\d+)/.exec(String(ks[name] || ''));
      add(ksRow, el('span', 'redis-ks-chip', name + ' · ' + (m ? m[1] : '?') + tr('redis.delete.keys', ' 个键')));
    });
  }
  function checkedKeys() {
    var out = [];
    for (var i = 0; i < S.keys.length; i++) if (S.checked[S.keys[i].key]) out.push(S.keys[i].key);
    return out; }
  function paintDeleteBtn() {
    var n = checkedKeys().length; if (!S.delBtn) return;
    S.delBtn.disabled = S.busy || !n;
    S.delBtn.textContent = n ? tr('redis.btn.deleteSelPrefix', '删除选中（') + n + '）' : tr('redis.btn.deleteSel', '删除选中');
  }
  // paintKeyFooter 渲染服务端分页条：后端 keyScan 返回一页 + total(DBSIZE)，这里只做翻页。
  function paintKeyFooter() {
    if (!S.keysMoreHost) return;
    S.keysMoreHost.textContent = '';
    if (!S.keysLoaded || S.keysError) return;
    var row = add(S.keysMoreHost, el('div', 'db-auto-actions redis-key-more'));
    var total = S.totalInDB;
    add(row, el('span', 'muted', tr('redis.footer.page', '第 ') + S.page + tr('redis.footer.pageOf', ' 页 · DB') + S.db +
      ' 共 ' + fmtInt(total) + tr('redis.delete.keys', ' 个键') +
      (S.keyTypeFilter ? tr('redis.footer.filtered', '（已按类型过滤：') + S.keyTypeFilter + '）' : '')));
    var prev = add(row, el('button', 'btn btn-ghost', tr('redis.btn.prevPage', '上一页')));
    prev.type = 'button'; prev.disabled = S.page <= 1;
    on(prev, function () { if (S.page > 1) { S.page--; loadKeys(); } });
    var next = add(row, el('button', 'btn btn-ghost', tr('redis.btn.nextPage', '下一页')));
    next.type = 'button';
    // hasMore 由后端给：本页已满且库里还有更多键；空页或未满即到底。
    next.disabled = !S.hasMore && S.keys.length < S.pageSize;
    on(next, function () { if (!next.disabled) { S.page++; loadKeys(); } });
    if (S.truncated) add(row, el('span', 'muted', tr('redis.footer.scanLimit', '（本次扫描已达上限，可缩小匹配模式）')));
  }
  // ── 逻辑库（DB0–DB15）选择器 ───────────────────────────────────────────────
  // 后端是无状态短连接，「选库」不是一个会话状态，而是后续每个键空间调用显式携带 db。
  // 因此这里只维护前端的 S.db，并在切换时重新拉 dbSelect / keyScan。
  function loadDBs() {
    var name = S.selected; if (!name) return;
    S.dbLoading = true; S.dbError = ''; paintDBBar();
    invoke('redis.dbList', { instance: name }).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.dbLoading = false;
      S.dbs = data.databases || [];
      S.dbTotalKeys = data.total_keys || 0;
      S.dbConfigured = data.configured_databases || 0;
      // 首次加载：默认落到配置里的库（服务端返回的 default_db），没有就 0。
      if (typeof data.default_db === 'number' && data.default_db >= 0 && data.default_db <= 15) {
        if (!S.dbTouched) S.db = data.default_db;
      }
      // 默认库可能刚被改（首次加载落到配置的 db）：清库面板文案与键表都要跟着换库，
      // 否则「清空 DB0」会指向一个不是当前选中库的目标——这是危险动作，必须同源。
      paintDBBar(); paintDBFlush();
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.dbLoading = false; S.dbError = err.message; paintDBBar();
    });
  }
  function dbKeyCount(index) {
    for (var i = 0; i < S.dbs.length; i++) if (S.dbs[i] && S.dbs[i].index === index) return S.dbs[i].keys || 0;
    return null;
  }
  function paintDBBar() {
    var host = S.dbHost; if (!host) return;
    S.dbPanel.hidden = !S.selected;
    host.textContent = '';
    if (!S.selected) return;
    var bar = add(host, el('div', 'redis-dbbar'));
    add(bar, el('span', 'redis-db-label', tr('redis.db.label', '逻辑库')));
    var list = add(bar, el('div', 'redis-db-list'));
    list.setAttribute('role', 'tablist');
    for (var index = 0; index <= 15; index++) {
      (function (db) {
        var active = db === S.db, count = dbKeyCount(db);
        var chip = el('button', 'redis-db-chip' + (active ? ' is-active' : ''), 'DB' + db);
        chip.type = 'button';
        chip.setAttribute('role', 'tab');
        chip.setAttribute('aria-selected', active ? 'true' : 'false');
        // 键数作为副标题：让人一眼看出哪个库有数据，不必逐个点开试。
        if (count !== null) chip.appendChild(el('span', 'redis-db-count', ' · ' + fmtInt(count)));
        var aria = 'DB' + db + (count === null ? '' : ' · ' + fmtInt(count) + tr('redis.delete.keys', ' 个键'));
        chip.setAttribute('aria-label', aria);
        if (count !== null) chip.title = aria;
        on(chip, function () { selectDB(db); });
        list.appendChild(chip);
      })(index);
    }
    if (S.dbLoading) add(bar, el('span', 'muted', tr('redis.db.loading', '正在读取各库键数…')));
    else if (S.dbError) add(bar, el('span', 'redis-db-error', tr('redis.db.fail', '读取库信息失败：') + S.dbError));
    else {
      var tail = tr('redis.db.summary', '共 ') + fmtInt(S.dbTotalKeys) + tr('redis.db.summaryKeys', ' 个键');
      if (S.dbConfigured > 0 && S.dbConfigured !== 16) {
        tail += tr('redis.db.configured', '（服务端 databases=') + S.dbConfigured + '）';
      }
      add(bar, el('span', 'redis-db-summary', tail));
    }
  }
  function selectDB(db) {
    if (!S.selected || db === S.db) return;
    S.db = db; S.dbTouched = true;
    S.keys = []; S.keysLoaded = false; S.keysError = ''; S.checked = Object.create(null);
    S.activeKey = null; S.keyInfo = null; S.value = null; S.valueAsked = false;
    S.edit = null; S.editError = ''; S.editNotice = '';
    S.page = 1; S.totalInDB = 0; S.hasMore = false;
    paintDBBar(); paintKeys(); paintKeyDetail(); paintValue(); paintDBFlush();
    loadKeys();
  }

  function paintKeys() {
    if (!S.keysHost) return;
    S.keysHost.textContent = '';
    S.keyCount.textContent = S.keysLoaded ? (tr('redis.key.loaded', '已加载 ') + fmtInt(S.keys.length) + ' 个') : '';
    if (S.truncated) S.keyCount.appendChild(el('span', 'db-truncated', tr('redis.key.truncated', '（结果被截断）')));
    paintDeleteBtn();
    if (S.keysError) { S.keysHost.appendChild(notice(tr('redis.err.scanFail', '扫描键失败：') + S.keysError)); paintKeyFooter(); return; }
    if (!S.keysLoaded) { add(S.keysHost, el('div', 'muted redis-loading', tr('redis.status.keysScanning', '正在扫描键…'))); paintKeyFooter(); return; }
    if (!S.keys.length) {
      S.keysHost.appendChild(window.KoreUI.emptyBlock({
        title: S.pattern ? tr('redis.empty.noMatch', '没有匹配的键') : tr('redis.empty.dbEmpty', '这个库是空的'),
        text: S.pattern ? tr('redis.empty.matchPrefix', '当前匹配「') + S.pattern + tr('redis.empty.matchSuffix', '」没有命中；换个通配符，或清空匹配看全部键。') : tr('redis.empty.dbEmptyText', '当前 DB 里一个键也没有；写入数据后这里会自动出现。'),
        label: tr('redis.btn.reloadKeys', '重新读取键列表'), onClick: loadKeys
      }));
      paintKeyFooter();
      return;
    }
    // 服务端已分页：这里只渲染当前这一页（≤ pageSize 行），不做客户端截断。
    var rows = S.keys;
    var scroll = add(S.keysHost, el('div', 'redis-key-host')), table = add(scroll, el('table', 'redis-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    var checkAll = add(add(htr, el('th', 'redis-check-cell')), el('input', 'redis-check'));
    checkAll.type = 'checkbox'; checkAll.setAttribute('aria-label', tr('redis.key.selectAll', '全选当前页键'));
    checkAll.checked = rows.length > 0 && rows.every(function (e) { return !!S.checked[e.key]; });
    checkAll.addEventListener('change', function () {
      rows.forEach(function (e) {
        if (checkAll.checked) S.checked[e.key] = true; else delete S.checked[e.key];
      });
      paintKeys();
    });
    [tr('redis.col.key', '键名'), tr('redis.col.type', '类型'), tr('redis.col.ttl', 'TTL')].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    rows.forEach(function (entry) {
      var active = S.activeKey && S.activeKey.key === entry.key;
      var row = add(tbody, el('tr', 'redis-row' + (active ? ' is-active' : ''))); row.tabIndex = 0;
      if (active) row.setAttribute('aria-current', 'true');
      var box = add(add(row, el('td', 'redis-check-cell')), el('input', 'redis-check'));
      box.type = 'checkbox'; box.checked = !!S.checked[entry.key]; box.setAttribute('aria-label', tr('redis.key.select', '选择键 {key}', { key: entry.key }));
      box.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (box.checked) S.checked[entry.key] = true; else delete S.checked[entry.key];
        row.classList.toggle('is-selected', box.checked); paintDeleteBtn();
      });
      // data-label：<640px 转卡片后列名靠 td::before 复原（style.css「手机体验专项」），
      // 不补的话手机上只剩值、看不出哪格是类型/哪格是 TTL。
      add(row, el('td', 'redis-key', entry.key)).dataset.label = tr('redis.col.key', '键名');
      add(row, el('td', 'redis-type', entry.type || '—')).dataset.label = tr('redis.col.type', '类型');
      add(row, el('td', 'redis-ttl', fmtTTL(entry.ttl_s))).dataset.label = tr('redis.col.ttl', 'TTL');
      on(row, function () { loadKeyDetail(entry); });
      row.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); loadKeyDetail(entry); } });
    });
    paintKeyFooter();
  }
  // ── 运维面板：4 张指标卡（persistence/memory/slowlog）+ 慢查询表 + 键详情侧栏 ──
  var OPS_SLOWLOG_WINDOW_S = 86400; // 指标卡口径：最近 24h 慢查询条数
  function paintOpsCards() {
    if (!S.opsHost) return;
    S.opsHost.hidden = !S.selected;
    S.opsHost.textContent = '';
    if (!S.selected) return;
    var grid = add(S.opsHost, el('div', 'redis-ops-grid'));
    // 卡 1：内存用量（进度条 + used/maxmemory）
    var memCard = add(grid, el('div', 'redis-ops-card'));
    add(memCard, el('span', 'redis-ops-label', tr('redis.ops.memUsed', '内存用量')));
    if (S.memoryError) {
      var errV = add(memCard, el('div', 'redis-ops-value', '—'));
      errV.title = S.memoryError; add(memCard, el('div', 'redis-ops-sub', tr('redis.label.readFail', '读取失败')));
    } else if (!S.memory) {
      add(memCard, el('div', 'redis-ops-value', '…'));
    } else {
      var used = S.memory.used, max = S.memory.maxmemory, pct = max > 0 ? Math.min(100, used / max * 100) : 0;
      var big = add(memCard, el('div', 'redis-ops-value', fmtBytes(used)));
      if (S.memory.maxmemory_policy) big.title = tr('redis.ops.evictPolicy', '淘汰策略：') + S.memory.maxmemory_policy;
      var fill = add(add(memCard, el('div', 'redis-ops-bar')), el('div', 'redis-ops-bar-fill' + (max > 0 && pct >= 80 ? ' is-hot' : '')));
      if (max > 0) fill.style.width = pct.toFixed(1) + '%'; else fill.classList.add('is-none');
      add(memCard, el('div', 'redis-ops-sub', max > 0
        ? fmtBytes(used) + ' / ' + fmtBytes(max) + '（' + pct.toFixed(1) + '%）'
        : tr('redis.ops.noMax', '未设上限（maxmemory=0）') + (S.memory.maxmemory_policy ? ' · ' + S.memory.maxmemory_policy : '')));
    }
    // 卡 2：碎片率（mem_fragmentation_ratio；≥1.5 提示关注）
    var fragCard = add(grid, el('div', 'redis-ops-card'));
    add(fragCard, el('span', 'redis-ops-label', tr('redis.ops.frag', '内存碎片率')));
    if (S.memoryError) { fragV(fragCard, '—', tr('redis.label.readFail', '读取失败'), S.memoryError); }
    else if (!S.memory) { add(fragCard, el('div', 'redis-ops-value', '…')); }
    else if (S.memory.fragmentation_ratio > 0) {
      var ratio = S.memory.fragmentation_ratio;
      var fv = add(fragCard, el('div', 'redis-ops-value', ratio.toFixed(2)));
      fv.classList.add(ratio >= 1.5 ? 'is-warn' : 'is-ok');
      add(fragCard, el('div', 'redis-ops-sub', ratio >= 1.5 ? tr('redis.ops.fragHigh', '偏高（≥1.5），关注淘汰与内存交换') : tr('redis.ops.fragNormal', '正常（<1.5）')));
    } else fragV(fragCard, '—', tr('redis.ops.fragNone', '服务端未返回碎片率'), '');
    // 卡 3：AOF / RDB 状态点
    var persCard = add(grid, el('div', 'redis-ops-card'));
    add(persCard, el('span', 'redis-ops-label', tr('redis.ops.aofRdb', 'AOF / RDB')));
    if (S.persistError) { fragV(persCard, '—', tr('redis.label.readFail', '读取失败'), S.persistError); }
    else if (!S.persist) { add(persCard, el('div', 'redis-ops-value', '…')); }
    else {
      var dots = add(persCard, el('div', 'redis-ops-dots'));
      var aofOn = S.persist.aof_enabled, aofOK = S.persist.aof_last_write_status === 'ok';
      dots.appendChild(opDot(aofOn ? (aofOK ? 'ok' : 'fail') : 'na',
        'AOF ' + (aofOn ? (aofOK ? tr('redis.ops.aofOk', '开启 · 写入正常') : tr('redis.ops.aofBad', '开启 · 写入异常')) : tr('redis.ops.aofOff', '关闭')),
        aofOn && !aofOK ? tr('redis.ops.aofWarn', 'AOF 最近一次写入状态异常，可能丢数据') : ''));
      if (S.persist.rdb_bgsave_in_progress) dots.appendChild(opDot('warn', tr('redis.ops.bgsaving', 'RDB BGSAVE 进行中'), ''));
      else dots.appendChild(opDot('ok', tr('redis.ops.rdbLast', 'RDB 上次保存 ') + fmtAgo(S.persist.rdb_last_save_time), tr('redis.ops.rdbTime', '上次保存时刻 ') + fmtClock(S.persist.rdb_last_save_time)));
      add(persCard, el('div', 'redis-ops-sub', tr('redis.ops.unsaved', '未落盘变更 ') + fmtInt(S.persist.rdb_changes_since_save) + tr('redis.delete.keys', ' 个键')));
      var saveNow = add(persCard, el('button', 'btn btn-ghost redis-ops-action', S.bgBusy ? tr('redis.btn.bgsaving', '触发中…') : tr('redis.btn.bgsave', '立即落盘（BGSAVE）')));
      saveNow.type = 'button'; saveNow.disabled = !!S.bgBusy; on(saveNow, runBgsave);
    }
    // 卡 4：慢查询（24h）
    var slowCard = add(grid, el('div', 'redis-ops-card'));
    add(slowCard, el('span', 'redis-ops-label', tr('redis.ops.slow24h', '慢查询（24h）')));
    if (S.slowlogError) { fragV(slowCard, '—', tr('redis.label.readFail', '读取失败'), S.slowlogError); }
    else if (!S.slowlogLoaded) { add(slowCard, el('div', 'redis-ops-value', '…')); }
    else {
      var cutoff = Math.floor(Date.now() / 1000) - OPS_SLOWLOG_WINDOW_S;
      var recent = (S.slowlog.entries || []).filter(function (e) { return e && e.ts >= cutoff; }).length;
      var sv = add(slowCard, el('div', 'redis-ops-value', fmtInt(recent)));
      sv.classList.add(recent > 0 ? 'is-warn' : 'is-ok');
      add(slowCard, el('div', 'redis-ops-sub', tr('redis.ops.slowBuf', '缓冲区共 ') + fmtInt(S.slowlog.count || 0) + tr('redis.ops.slowDetail', ' 条 · 明细见下方「慢查询」')));
    }
  }
  function fragV(card, text, sub, title) {
    var v = add(card, el('div', 'redis-ops-value', text));
    if (title) v.title = title;
    add(card, el('div', 'redis-ops-sub', sub));
  }
  function opDot(tone, text, title) {
    var row = el('div', 'redis-ops-dot-row');
    if (title) row.title = title;
    var dot = add(row, el('span', 'dot ' + tone));
    if (tone === 'na') dot.classList.add('dot-na'); // 注入样式补灰色（style.css 的 dot 无 na 档）
    add(row, el('span', null, text));
    return row;
  }
  function paintSlowlog() {
    if (!S.slowHost) return;
    S.slowPanel.hidden = !S.selected; S.slowHost.textContent = '';
    if (!S.selected) return;
    add(S.slowHost, el('p', 'redis-slow-note',
      tr('redis.slow.note', '仅记录执行时间超过 slowlog-log-slower-than（默认 10000µs = 10ms）的命令；缓冲区上限 slowlog-max-len（默认 128）条，读取时可能被截断。本页只读，不改动慢日志配置。')));
    if (S.slowlogError) { S.slowHost.appendChild(notice(tr('redis.err.slowFail', '慢查询读取失败：') + S.slowlogError)); return; }
    if (!S.slowlogLoaded) { add(S.slowHost, el('div', 'muted redis-loading', tr('redis.status.slowLoading', '正在读取慢查询…'))); return; }
    var entries = S.slowlog.entries || [];
    if (!entries.length) { add(S.slowHost, el('div', 'panel-empty', tr('redis.slow.empty', '暂无慢查询记录——所有命令都在阈值之内。'))); return; }
    var scroll = add(S.slowHost, el('div', 'redis-key-host'));
    var table = add(scroll, el('table', 'redis-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    ['#', tr('redis.col.time', '时间'), tr('redis.col.duration', '耗时'), tr('redis.col.command', '命令 / 参数')].forEach(function (t) { add(htr, el('th', null, t)); });
    var tbody = add(table, el('tbody'));
    entries.forEach(function (entry) {
      var row = add(tbody, el('tr'));
      add(row, el('td', 'redis-slow-id', fmtInt(entry.id)));
      add(row, el('td', 'redis-slow-time', fmtClock(entry.ts)));
      add(row, el('td', 'redis-slow-dur', fmtDurUS(entry.duration_us)));
      var full = entry.command + (entry.args_summary ? ' ' + entry.args_summary : '');
      var cmd = add(row, el('td', 'redis-slow-cmd', full));
      cmd.title = full; cmd.setAttribute('title', full);
    });
  }
  function loadOps() {
    var name = S.selected; if (!name) return;
    S.persist = null; S.persistError = ''; S.memory = null; S.memoryError = '';
    S.slowlog = null; S.slowlogError = ''; S.slowlogLoaded = false;
    paintOpsCards(); paintSlowlog(); loadServerConfig();
    invoke('redis.persistence', { instance: name }).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.persist = data; paintOpsCards();
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.persistError = err.message; paintOpsCards();
    });
    invoke('redis.memory', { instance: name }).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.memory = data; paintOpsCards();
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.memoryError = err.message; paintOpsCards();
    });
    invoke('redis.slowlog', { instance: name, limit: 128 }).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.slowlog = data; S.slowlogLoaded = true; paintOpsCards(); paintSlowlog();
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.slowlogError = err.message; S.slowlogLoaded = true; paintOpsCards(); paintSlowlog();
    });
  }
  // loadKeyDetail：键行点开 → 键详情（redis.keyInfo，O(1)），值改为显式点「读取值」。
  function loadKeyDetail(entry) {
    if (!S.selected) return;
    S.activeKey = entry; S.keyInfo = null; S.keyInfoError = '';
    S.value = null; S.valueError = ''; S.valueAsked = false;
    S.edit = null; S.editError = ''; S.editNotice = ''; S.editBusy = false;
    S.keyMgrTarget = ''; S.keyMgrError = ''; S.keyMgrNotice = ''; S.keyMgrConfirm = false;
    paintKeys(); paintKeyDetail(); paintValue();
    var name = S.selected;
    invoke('redis.keyInfo', { instance: name, key: entry.key }).then(function (data) {
      if (S.destroyed || S.selected !== name || !S.activeKey || S.activeKey.key !== entry.key) return;
      S.keyInfo = data; paintKeyDetail();
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.keyInfoError = err.message; paintKeyDetail();
    });
    // 结构化值随详情一起加载：分类型面板要拿到真实数据才能渲染表格/编辑行。
    loadStructuredValue(entry.key);
  }
  // loadStructuredValue 走 redis.keyValue（带 db）：返回分类型结构化值，用于表格化展示。
  function loadStructuredValue(key) {
    var name = S.selected; if (!name || !key) return;
    S.valueAsked = true; S.value = null; S.valueError = ''; S.edit = null; paintValue();
    invoke('redis.keyValue', { instance: name, db: S.db, key: key }).then(function (data) {
      if (S.destroyed || S.selected !== name || !S.activeKey || S.activeKey.key !== key) return;
      S.value = data; S.edit = buildEditModel(data); paintValue();
    }, function (err) {
      if (!S.destroyed && S.selected === name) { S.valueError = err.message; paintValue(); }
    });
  }
  // buildEditModel 把结构化值转成可编辑模型：string→text，hash/zset→键值行，list/set→元素行。
  function buildEditModel(value) {
    if (!value) return null;
    var model = { type: value.type, text: '', rows: [] };
    if (value.type === 'string') { model.text = value.string_value === null || value.string_value === undefined ? '' : String(value.string_value); return model; }
    if (value.type === 'hash') {
      (value.hash || []).forEach(function (f) { model.rows.push({ left: f.field, right: f.value }); });
      return model;
    }
    if (value.type === 'zset') {
      (value.zset || []).forEach(function (z) { model.rows.push({ left: z.member, right: z.score }); });
      return model;
    }
    (value.list || value.set || []).forEach(function (item) { model.rows.push({ left: item, right: '' }); });
    return model;
  }
  function paintKeyDetail() {
    if (!S.detailHost) return;
    S.detailPanel.hidden = !S.activeKey; S.detailHost.textContent = '';
    if (!S.activeKey) return;
    S.detailMeta.textContent = S.activeKey.key;
    if (S.keyInfoError) {
      S.detailHost.appendChild(notice(tr('redis.err.keyInfoFail', '键详情读取失败：') + S.keyInfoError + '。怎么办：' + hintFor(S.keyInfoError)));
      return;
    }
    if (!S.keyInfo) { add(S.detailHost, el('div', 'muted redis-loading', tr('redis.status.keyInfoLoading', '正在读取键详情…'))); return; }
    var ki = S.keyInfo, grid = add(S.detailHost, el('div', 'redis-detail-kv'));
    [[tr('redis.col.type', '类型'), ki.type || '—'], [tr('redis.detail.encoding', '编码'), ki.encoding || tr('redis.detail.noEncoding', '（服务端未返回）')], [tr('redis.col.ttl', 'TTL'), fmtTTL(ki.ttl_s)],
      [tr('redis.detail.mem', '内存占用'), ki.memory_bytes > 0 ? fmtBytes(ki.memory_bytes) : '—']].forEach(function (item) {
      add(grid, el('span', 'redis-detail-label', item[0]));
      add(grid, el('span', 'redis-detail-value', item[1]));
    });
    add(S.detailHost, el('div', 'redis-detail-hint', ki.memory_bytes > 0
      ? tr('redis.detail.memHint', '内存占用含键与值的结构与数据（MEMORY USAGE 采样估算）。')
      : tr('redis.detail.memNone', '服务端未返回内存占用（MEMORY USAGE 需 Redis ≥ 4.0）。')));
    var actions = add(S.detailHost, el('div', 'redis-actions'));
    actions.appendChild(btn(S.value ? 'btn-ghost' : 'btn-primary', S.value ? tr('redis.btn.rereadValue', '重新读取值') : tr('redis.btn.readValue', '读取值'), function () { loadValue(S.activeKey); }));
    // TTL 预设：1h / 1d / 7d + 清除过期（persist）；不让人填任意秒数。
    var ttlOps = add(S.detailHost, el('div', 'redis-actions redis-ttl-ops'));
    add(ttlOps, el('span', 'redis-detail-label', tr('redis.label.ttl', '过期时间')));
    [[3600, tr('redis.ttl.1h', '1 小时')], [86400, tr('redis.ttl.1d', '1 天')], [604800, tr('redis.ttl.7d', '7 天')]].forEach(function (item) {
      ttlOps.appendChild(btn('btn-ghost', item[1], function () { runKeyTTL(item[0]); }));
    });
    ttlOps.appendChild(btn('btn-ghost', tr('redis.ttl.persist', '永久（清除过期）'), runKeyPersist));
    add(S.detailHost, el('div', 'redis-detail-note', S.valueAsked ? '' : tr('redis.detail.valueNote', '读取值可能带来大对象传输，默认不自动执行。')));
    paintKeyManage();
  }
  // 键管理：把后端 redis.rename / redis.move / redis.copy 三个方法接成用户能点的表单。
  // 目标键 / 目标库 / 覆盖确认一律由人显式给出；覆盖与迁移默认禁止，confirm 复选框仅在需要时出现。
  var KEY_MGR_OPS = [
    { value: 'rename', label: tr('redis.mgr.rename', '重命名') },
    { value: 'move', label: tr('redis.mgr.move', '迁移到其它库') },
    { value: 'copy', label: tr('redis.mgr.copy', '复制') }
  ];
  function paintKeyManage() {
    if (!S.keyMgrHost) return;
    S.keyMgrHost.textContent = '';
    S.keyMgrHost.hidden = !S.activeKey;
    if (!S.activeKey) return;
    var src = S.activeKey.key;
    var box = add(S.keyMgrHost, el('div', 'redis-mgr'));
    add(box, el('span', 'redis-detail-label', tr('redis.mgr.title', '键管理 · 重命名 / 迁移 / 复制')));
    add(box, el('div', 'redis-mgr-src', tr('redis.mgr.src', '源键：') + src));
    // 操作类型三选一：切换即清空错误与提示，避免上一操作的反馈误导。
    var ops = add(box, el('div', 'redis-actions redis-mgr-ops'));
    KEY_MGR_OPS.forEach(function (item) {
      var active = S.keyMgrOp === item.value;
      var b = btn(active ? 'btn-primary' : 'btn-ghost', item.label, function () {
        S.keyMgrOp = item.value; S.keyMgrError = ''; S.keyMgrNotice = '';
        S.keyMgrConfirm = false; S.keyMgrReplace = false; paintKeyManage();
      });
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      ops.appendChild(b);
    });
    var grid = add(box, el('div', 'redis-mgr-grid'));
    if (S.keyMgrOp === 'move') {
      var dbWrap = add(grid, el('label', 'redis-field'));
      add(dbWrap, el('span', 'redis-label', tr('redis.mgr.dbLabel', '目标库编号')));
      var dbInput = add(dbWrap, el('input', 'redis-input'));
      dbInput.type = 'number'; dbInput.min = '0'; dbInput.max = '1024';
      dbInput.value = String(S.keyMgrDB);
      dbInput.setAttribute('aria-label', tr('redis.mgr.dbLabel', '目标库编号'));
      dbInput.addEventListener('input', function () { S.keyMgrDB = parseInt(dbInput.value, 10); });
    } else {
      var targetWrap = add(grid, el('label', 'redis-field'));
      add(targetWrap, el('span', 'redis-label', S.keyMgrOp === 'rename' ? tr('redis.mgr.newKey', '新键名') : tr('redis.mgr.destKey', '复制目标键名')));
      var target = add(targetWrap, el('input', 'redis-input'));
      target.value = S.keyMgrTarget;
      target.placeholder = S.keyMgrOp === 'rename' ? tr('redis.mgr.newKeyPlaceholder', '例如 kore:demo:renamed') : tr('redis.mgr.destPlaceholder', '例如 kore:demo:copy');
      target.spellcheck = false;
      target.setAttribute('aria-label', S.keyMgrOp === 'rename' ? tr('redis.mgr.newKey', '新键名') : tr('redis.mgr.destKey', '复制目标键名'));
      target.addEventListener('input', function () { S.keyMgrTarget = target.value; });
      if (S.keyMgrOp === 'copy') {
        var copyDB = add(grid, el('label', 'redis-field'));
        add(copyDB, el('span', 'redis-label', tr('redis.mgr.copyDBLabel', '目标库（留空 = 同库）')));
        var dbOpt = add(copyDB, el('input', 'redis-input'));
        dbOpt.type = 'number'; dbOpt.min = '0'; dbOpt.max = '1024';
        dbOpt.placeholder = tr('redis.mgr.copyDBPlaceholder', '例如 1');
        dbOpt.setAttribute('aria-label', tr('redis.mgr.copyDBLabel', '目标库（留空 = 同库）'));
        dbOpt.addEventListener('input', function () { S.keyMgrCopyDB = dbOpt.value; });
      }
      // 覆盖确认：默认不覆盖（安全）；勾选后 rename 传 nx:false，copy 传 replace:true，都强制带 confirm:true。
      var chkWrap = add(box, el('label', 'redis-mgr-check'));
      var chk = add(chkWrap, el('input', 'redis-check'));
      chk.type = 'checkbox'; chk.checked = !!S.keyMgrConfirm;
      chk.addEventListener('change', function () { S.keyMgrConfirm = chk.checked; paintKeyManage(); });
      add(chkWrap, el('span', null, tr('redis.mgr.confirmOverwrite', '目标键已存在时允许覆盖（不可恢复，需再次确认）')));
    }
    // 大键（>8 MiB）后端会要求 confirm；本表单的“允许覆盖”复选框同时承担该确认（后端 gate 仍独立生效）。
    var submit = btn('btn-primary', S.keyMgrBusy ? tr('redis.btn.loading', '处理中…') : tr('redis.mgr.submit', '执行'), runKeyManage);
    submit.disabled = !!S.keyMgrBusy || !S.selected;
    add(box, submit);
    add(box, el('p', 'redis-set-note',
      S.keyMgrOp === 'move'
        ? tr('redis.mgr.moveNote', '把键从当前库移到目标库；目标库已有同名键时不会覆盖，只提示未迁移。')
        : (S.keyMgrOp === 'rename'
          ? tr('redis.mgr.renameNote', '默认不覆盖已有键；重命名是 O(1) 操作。')
          : tr('redis.mgr.copyNote', '默认不覆盖已有键；复制整个键值，大键可能阻塞主线程，请谨慎。'))));
    if (S.keyMgrError) box.appendChild(notice(tr('redis.mgr.fail', '操作失败：') + S.keyMgrError + '。怎么办：' + redisWriteHint(S.keyMgrError)));
    if (S.keyMgrNotice) box.appendChild(notice(S.keyMgrNotice, true));
  }
  function runKeyManage() {
    if (!S.selected || !S.activeKey || S.keyMgrBusy) return;
    var key = S.activeKey.key, params = { instance: S.selected, key: key }, method;
    if (S.keyMgrOp === 'move') {
      var db = parseInt(S.keyMgrDB, 10);
      if (!isFinite(db) || db < 0 || db > 1024) {
        S.keyMgrError = tr('redis.mgr.dbInvalid', '目标库编号必须是 0–1024 的整数'); S.keyMgrNotice = ''; paintKeyManage(); return;
      }
      method = 'redis.move'; params.db = db;
    } else {
      var target = String(S.keyMgrTarget || '').trim();
      if (!target) {
        S.keyMgrError = tr('redis.mgr.targetEmpty', '目标键名不能为空'); S.keyMgrNotice = ''; paintKeyManage(); return;
      }
      if (target === key) {
        S.keyMgrError = tr('redis.mgr.targetSame', '目标键不能与源键相同'); S.keyMgrNotice = ''; paintKeyManage(); return;
      }
      if (S.keyMgrOp === 'rename') {
        // 同库重命名走 keyRename（显式 db，与键表所选库一致）；跨库仍用 move。
        method = 'redis.keyRename'; params.db = S.db; params.new_key = target;
        if (S.keyMgrConfirm) { params.nx = false; params.confirm = true; }
      } else {
        method = 'redis.copy'; params.dest = target;
        if (S.keyMgrCopyDB !== undefined && String(S.keyMgrCopyDB).trim() !== '') {
          var destDB = parseInt(S.keyMgrCopyDB, 10);
          if (!isFinite(destDB) || destDB < 0 || destDB > 1024) {
            S.keyMgrError = tr('redis.mgr.dbInvalid', '目标库编号必须是 0–1024 的整数'); S.keyMgrNotice = ''; paintKeyManage(); return;
          }
          params.db = destDB;
        }
        if (S.keyMgrConfirm) { params.replace = true; params.confirm = true; }
      }
    }
    S.keyMgrError = ''; S.keyMgrNotice = ''; S.keyMgrBusy = true; paintKeyManage();
    var name = S.selected;
    invoke(method, params).then(function (data) {
      if (S.destroyed) return;
      S.keyMgrBusy = false;
      var done = data && (data.renamed || data.moved || data.copied);
      var why = data && data.hint ? '（' + data.hint + '）' : '';
      if (done) {
        S.keyMgrNotice = tr('redis.mgr.done', '操作完成：') + method.replace('redis.', '') + ' ' + key + ' → ' +
          (data.new_key || data.dest || ('db ' + data.db)) + why;
        var nextKey = data.new_key || data.dest;
        S.activeKey = nextKey ? { key: nextKey } : null;
        S.keyMgrTarget = ''; S.keyMgrCopyDB = ''; S.keyMgrConfirm = false;
        S.value = null; S.valueAsked = false; S.keyInfo = null;
        loadKeys(); loadInfo();
      } else {
        S.keyMgrNotice = tr('redis.mgr.notDone', '未执行（目标已存在或源键不存在，未覆盖）：') + why;
      }
      paintKeys(); paintKeyDetail(); paintValue(); paintKeyManage();
    }, function (err) {
      if (S.destroyed) return;
      S.keyMgrBusy = false; S.keyMgrError = (err && err.message) || String(err);
      paintKeyManage();
    });
  }
  function valueTable(headers, rows) {
    var table = el('table', 'redis-value-table'), htr = add(add(table, el('thead')), el('tr'));
    headers.forEach(function (h) { add(htr, el('th', null, h)); });
    var tbody = add(table, el('tbody'));
    rows.forEach(function (row) {
      var rowNode = add(tbody, el('tr'));
      row.forEach(function (cell) { add(rowNode, el('td', null, cell)); });
    });
    return table;
  }
  // paintValue 渲染分类型结构化键面板：表格化（不是一段 raw 文本）+ 行内新增/删除 + 整体保存。
  // 保存走 redis.keySet（带 db + replace:true），语义是「用当前表格内容整体替换该键」。
  function paintValue() {
    if (!S.valueHost) return;
    S.valueHost.textContent = '';
    if (!S.activeKey) return;
    if (!S.valueAsked) { add(S.valueHost, el('div', 'muted redis-loading', tr('redis.value.notRead', '正在读取键值…'))); return; }
    if (S.valueError) { S.valueHost.appendChild(notice(tr('redis.err.valueFail', '读取值失败：') + S.valueError + '。怎么办：' + hintFor(S.valueError))); return; }
    if (!S.value) { add(S.valueHost, el('div', 'muted redis-loading', tr('redis.status.valueLoading', '正在读取值…'))); return; }
    var v = S.value, edit = S.edit;
    var head = add(S.valueHost, el('div', 'redis-val-head'));
    add(head, el('span', 'redis-val-type', v.type));
    add(head, el('span', 'redis-val-meta', tr('redis.value.length', '共 ') + fmtInt(v.length) + tr('redis.value.items', ' 项') +
      ' · ' + (v.persistent ? tr('redis.ttl.never', '永不过期') : tr('redis.value.ttl', 'TTL ') + fmtTTL(v.ttl_s))));
    if (v.truncated) add(head, el('span', 'db-truncated', tr('redis.value.truncated', '集合类最多显示前 100 项')));

    if (!edit) { add(S.valueHost, el('div', 'muted', tr('redis.value.noEdit', '该类型暂不支持可视化编辑，仅展示。'))); return; }

    if (v.type === 'string') {
      var wrap = add(S.valueHost, el('label', 'redis-field redis-val-string'));
      add(wrap, el('span', 'redis-label', tr('redis.value.stringLabel', '字符串值')));
      var area = add(wrap, el('textarea', 'redis-input redis-set-text'));
      area.rows = 4; area.spellcheck = false; area.value = edit.text;
      area.addEventListener('input', function () { edit.text = area.value; });
    } else {
      paintEditTable(v.type, edit);
    }
    var ops = add(S.valueHost, el('div', 'redis-actions'));
    if (v.type !== 'string') {
      var addRow = add(ops, el('button', 'btn btn-ghost', tr('redis.value.addRow', '＋ 新增一行')));
      addRow.type = 'button';
      on(addRow, function () {
        edit.rows.push({ left: '', right: v.type === 'zset' ? '0' : '' });
        paintValue();
      });
    }
    var save = add(ops, el('button', 'btn btn-primary', S.editBusy ? tr('redis.btn.saving', '保存中…') : tr('redis.value.save', '保存修改')));
    save.type = 'button'; save.disabled = !!S.editBusy;
    on(save, saveStructuredValue);
    add(S.valueHost, el('p', 'redis-set-note', tr('redis.value.saveNote', '保存会用表格内容整体替换该键（先删后建），不做增量合并。')));
    if (S.editError) S.valueHost.appendChild(notice(tr('redis.err.writeFail', '保存失败：') + S.editError + '。怎么办：' + redisWriteHint(S.editError)));
    if (S.editNotice) S.valueHost.appendChild(notice(S.editNotice, true));
  }
  // paintEditTable 按类型渲染可编辑表格：hash/zset 两列，list/set 单列 + 序号。
  function paintEditTable(type, edit) {
    var labels = {
      hash: [tr('redis.col.field', '字段'), tr('redis.col.value', '值')],
      zset: [tr('redis.col.member', '成员'), tr('redis.col.score', '分值')],
      list: ['#', tr('redis.col.value', '值')],
      set: ['#', tr('redis.col.member', '成员')]
    }[type] || ['', ''];
    var scroll = add(S.valueHost, el('div', 'redis-key-host'));
    var table = add(scroll, el('table', 'redis-table redis-edit-table'));
    var htr = add(add(table, el('thead')), el('tr'));
    add(htr, el('th', null, labels[0]));
    add(htr, el('th', null, labels[1]));
    add(htr, el('th', 'redis-edit-ops', tr('redis.col.actions', '操作')));
    var tbody = add(table, el('tbody'));
    if (!edit.rows.length) {
      var empty = add(tbody, el('tr')), cell = add(empty, el('td', 'panel-empty', tr('redis.value.emptyRows', '（空）点「＋ 新增一行」开始编辑')));
      cell.colSpan = 3;
      return;
    }
    edit.rows.forEach(function (row, index) {
      var tr_ = add(tbody, el('tr'));
      var leftCell = add(tr_, el('td'));
      if (type === 'list' || type === 'set') add(leftCell, el('span', 'redis-edit-index', index + 1));
      else {
        var leftInput = add(leftCell, el('input', 'redis-input redis-edit-input'));
        leftInput.value = row.left; leftInput.spellcheck = false;
        leftInput.setAttribute('aria-label', labels[0] + ' ' + (index + 1));
        leftInput.addEventListener('input', function () { row.left = leftInput.value; });
      }
      var rightCell = add(tr_, el('td'));
      if (type === 'list' || type === 'set') {
        var valInput = add(rightCell, el('input', 'redis-input redis-edit-input'));
        valInput.value = row.left; valInput.spellcheck = false;
        valInput.setAttribute('aria-label', labels[1] + ' ' + (index + 1));
        valInput.addEventListener('input', function () { row.left = valInput.value; });
      } else {
        var rightInput = add(rightCell, el('input', 'redis-input redis-edit-input'));
        rightInput.value = row.right; rightInput.spellcheck = false;
        rightInput.setAttribute('aria-label', labels[1] + ' ' + (index + 1));
        rightInput.addEventListener('input', function () { row.right = rightInput.value; });
      }
      var del = add(add(tr_, el('td', 'redis-edit-ops')), el('button', 'btn btn-ghost redis-edit-del', tr('redis.btn.remove', '删除')));
      del.type = 'button';
      on(del, function () { edit.rows.splice(index, 1); paintValue(); });
    });
  }
  // saveStructuredValue 把编辑模型组装成 redis.keySet 的 value 形状并整体替换。
  function saveStructuredValue() {
    if (!S.selected || !S.activeKey || !S.edit || S.editBusy) return;
    var type = S.edit.type, edit = S.edit, built = buildEditPayload(type, edit);
    S.editError = ''; S.editNotice = '';
    if (!built.ok) { S.editError = built.error; paintValue(); return; }
    S.editBusy = true; paintValue();
    var name = S.selected, key = S.activeKey.key;
    invoke('redis.keySet', { instance: name, db: S.db, key: key, type: type, value: built.value, replace: true }).then(function (data) {
      if (S.destroyed) return;
      S.editBusy = false;
      S.editNotice = tr('redis.value.saved', '已保存 ') + (data.key || key) + '（' + (data.type || type) + '，' + fmtInt(data.written) + tr('redis.value.written', ' 项写入）');
      paintValue(); loadStructuredValue(key); loadKeys();
    }, function (err) {
      if (S.destroyed) return;
      S.editBusy = false; S.editError = (err && err.message) || String(err);
      paintValue();
    });
  }
  // buildEditPayload 把表格内容转成后端 value：string=文本、hash/zset=对象数组、list/set=字符串数组。
  function buildEditPayload(type, edit) {
    if (type === 'string') return { ok: true, value: edit.text };
    var rows = (edit.rows || []).filter(function (row) { return (row.left !== '' || row.right !== ''); });
    if (!rows.length) return { ok: false, error: tr('redis.err.needElement', '至少填一个元素（每行一个）') };
    if (type === 'hash') {
      for (var i = 0; i < rows.length; i++) {
        if (!String(rows[i].left).trim()) return { ok: false, error: '第 ' + (i + 1) + tr('redis.err.fieldEmpty', ' 行的字段名不能为空') };
      }
      return { ok: true, value: rows.map(function (row) { return { field: row.left, value: row.right }; }) };
    }
    if (type === 'zset') {
      for (var j = 0; j < rows.length; j++) {
        if (!String(rows[j].left).trim()) return { ok: false, error: '第 ' + (j + 1) + tr('redis.err.memberEmpty', ' 行的成员不能为空') };
        if (!isFinite(Number(rows[j].right)) || String(rows[j].right).trim() === '') {
          return { ok: false, error: '第 ' + (j + 1) + tr('redis.err.badScore', ' 个分值不是数字：zset 的分值必须是数字') };
        }
      }
      return { ok: true, value: rows.map(function (row) { return { member: row.left, score: row.right }; }) };
    }
    var items = rows.map(function (row) { return row.left; });
    for (var k = 0; k < items.length; k++) {
      if (items[k] === '') return { ok: false, error: '第 ' + (k + 1) + tr('redis.err.itemEmpty', ' 行的值不能为空') };
    }
    return { ok: true, value: items };
  }
  // ── 写入键 / TTL / 持久化 / 服务端配置 ──────────────────────────────────────
  // 前端只做「类型 + 数据」表单：类型决定 value 形状，绝不让人直接拼 Redis 命令。
  // 后端（redis 0.5.0）负责 RESET/覆盖语义、元素数与字节上限校验。
  var REDIS_SET_TYPES = [
    { value: 'string', label: tr('redis.type.string', '字符串 string'), hint: tr('redis.type.stringHint', '整段文本，写入即 SET（覆盖原值）') },
    { value: 'hash', label: tr('redis.type.hash', '哈希 hash'), hint: tr('redis.type.hashHint', '每行「字段=值」，写入 HSET') },
    { value: 'list', label: tr('redis.type.list', '列表 list'), hint: tr('redis.type.listHint', '每行一个元素，追加到 RPUSH 尾部') },
    { value: 'set', label: tr('redis.type.set', '集合 set'), hint: tr('redis.type.setHint', '每行一个成员，SADD') },
    { value: 'zset', label: tr('redis.type.zset', '有序集合 zset'), hint: tr('redis.type.zsetHint', '每行「成员=分值」，分值必须是数字') }
  ];
  var REDIS_TTL_PRESETS = [
    { value: 0, label: tr('redis.ttl.none', '不设置过期') }, { value: 3600, label: tr('redis.ttl.1h', '1 小时') },
    { value: 86400, label: tr('redis.ttl.1d', '1 天') }, { value: 604800, label: tr('redis.ttl.7d', '7 天') }
  ];
  // splitPairs 把 textarea 的「A=B」行拆成二元组；任一行缺分隔符即报错（不静默丢行）。
  function splitPairs(text) {
    var lines = String(text || '').split('\n'), pairs = [], bad = 0;
    lines.forEach(function (line, index) {
      if (!line.trim()) return;
      var at = line.indexOf('=');
      if (at <= 0) { bad = index + 1; return; }
      pairs.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    });
    return { pairs: pairs, badLine: bad };
  }
  // buildSetValue 按当前类型把表单内容组装成后端 value 形状。
  function buildSetValue() {
    var type = S.setType;
    if (type === 'string') return { ok: true, value: S.setText };
    if (type === 'list' || type === 'set') {
      var items = String(S.setText || '').split('\n').filter(function (line) { return line.length > 0; });
      if (!items.length) return { ok: false, error: tr('redis.err.needElement', '至少填一个元素（每行一个）') };
      return { ok: true, value: items };
    }
    var parsed = splitPairs(S.setText);
    if (parsed.badLine) return { ok: false, error: '第 ' + parsed.badLine + tr('redis.err.badPair', ' 行缺少「=」：格式是「字段=值」') };
    if (!parsed.pairs.length) return { ok: false, error: type === 'zset' ? tr('redis.err.needMemberScore', '至少填一个「成员=分值」') : tr('redis.err.needFieldValue', '至少填一个「字段=值」') };
    if (type === 'hash') {
      return { ok: true, value: parsed.pairs.map(function (pair) { return { field: pair[0], value: pair[1] }; }) };
    }
    for (var i = 0; i < parsed.pairs.length; i++) {
      if (!isFinite(Number(parsed.pairs[i][1])) || String(parsed.pairs[i][1]).trim() === '') {
        return { ok: false, error: '第 ' + (i + 1) + tr('redis.err.badScore', ' 个分值不是数字：zset 的「成员=分值」右侧必须是数字') };
      }
    }
    return { ok: true, value: parsed.pairs.map(function (pair) { return { member: pair[0], score: pair[1] }; }) };
  }
  function setTypeMeta(type) {
    for (var i = 0; i < REDIS_SET_TYPES.length; i++) if (REDIS_SET_TYPES[i].value === type) return REDIS_SET_TYPES[i];
    return REDIS_SET_TYPES[0];
  }
  function paintSetForm() {
    var host = S.setFormHost, result = S.setResultHost;
    if (!host) return;
    S.writePanel.hidden = !S.selected;
    host.textContent = ''; result.textContent = ''; result.hidden = true;
    if (!S.selected) return;
    var grid = add(host, el('div', 'redis-set-grid'));
    // 键名
    var keyWrap = add(grid, el('label', 'redis-field'));
    add(keyWrap, el('span', 'redis-label', tr('redis.col.key', '键名')));
    var keyInput = add(keyWrap, el('input', 'redis-input'));
    keyInput.value = S.setKey; keyInput.spellcheck = false; keyInput.placeholder = tr('redis.set.keyPlaceholder', '例如 kore:demo:cache');
    keyInput.addEventListener('input', function () { S.setKey = keyInput.value; });
    // 类型：五档预设下拉
    var typeWrap = add(grid, el('label', 'redis-field'));
    add(typeWrap, el('span', 'redis-label', tr('redis.col.type', '类型')));
    var typeSel = add(typeWrap, el('select', 'redis-input'));
    REDIS_SET_TYPES.forEach(function (item) {
      var opt = add(typeSel, el('option', null, item.label)); opt.value = item.value;
      if (item.value === S.setType) opt.selected = true;
    });
    typeSel.addEventListener('change', function () {
      S.setType = typeSel.value; S.setError = ''; paintSetForm();
    });
    // TTL 预设
    var ttlWrap = add(grid, el('label', 'redis-field'));
    add(ttlWrap, el('span', 'redis-label', tr('redis.label.ttl', '过期时间')));
    var ttlSel = add(ttlWrap, el('select', 'redis-input'));
    REDIS_TTL_PRESETS.forEach(function (item) {
      var opt = add(ttlSel, el('option', null, item.label)); opt.value = String(item.value);
      if (item.value === S.setTTL) opt.selected = true;
    });
    ttlSel.addEventListener('change', function () { S.setTTL = parseInt(ttlSel.value, 10) || 0; });
    // 值：单行提示随类型变化（USABILITY：不解释命令，只解释数据形状）
    var valueWrap = add(host, el('label', 'redis-field redis-set-value'));
    add(valueWrap, el('span', 'redis-label', tr('redis.set.valueLabel', '值 · ') + setTypeMeta(S.setType).hint));
    var area = add(valueWrap, el('textarea', 'redis-input redis-set-text'));
    area.rows = 4; area.spellcheck = false;
    area.value = S.setText;
    area.placeholder = S.setType === 'string' ? tr('redis.set.placeholderString', '任意文本')
      : (S.setType === 'hash' ? 'name=alice\nage=30'
      : (S.setType === 'zset' ? 'alice=1\nbob=2'
      : tr('redis.set.placeholderEach', '每行一个元素')));
    area.addEventListener('input', function () { S.setText = area.value; });
    var ops = add(host, el('div', 'redis-actions'));
    var submit = add(ops, el('button', 'btn btn-primary', S.setBusy ? tr('redis.btn.writing', '写入中…') : tr('redis.btn.write', '写入')));
    submit.type = 'button'; submit.disabled = !!S.setBusy || !S.selected;
    on(submit, runSet);
    add(host, el('p', 'redis-set-note',
      tr('redis.set.note', '写入会覆盖同键的旧值（字符串 SET / 集合增量写）；一次写入的元素数与单值字节由后端上限约束。') +
      (S.setTTL > 0 ? tr('redis.set.ttlApplied', ' 写入后设置过期：') + fmtTTL(S.setTTL) + '。' : '')));
    result.hidden = !(S.setError || S.setNotice);
    if (S.setError) result.appendChild(notice(tr('redis.err.writeFail', '写入失败：') + S.setError + '。怎么办：' + redisWriteHint(S.setError)));
    if (S.setNotice) result.appendChild(notice(S.setNotice, true));
  }
  // redisWriteHint 把写方法的错误翻成下一步（不展示 E_* 码）。
  function redisWriteHint(text) {
    var msg = String(text || '');
    if (/READONLY/i.test(msg)) return tr('redis.hint.readonly', '当前连到的是只读副本（replica）：请切换到主节点再写');
    if (/NOAUTH|WRONGPASS|NO_PERM|ACL/i.test(msg)) return tr('redis.hint.noPerm', '当前账号没有写权限：请用有 SET/HSET/RPUSH/SADD/ZADD 权限的账号连接');
    if (/OOM|maxmemory/i.test(msg)) return tr('redis.hint.oom', 'Redis 内存已满（maxmemory）：先扩容或在「服务端配置」里调整淘汰策略');
    if (/E_INVALID|非法|不得为空|超过上限/i.test(msg)) return tr('redis.hint.invalid', '键名或值不合法：键名不能为空，元素数与单值字节需在后端上限内');
    return hintFor(msg);
  }
  function runSet() {
    if (!S.selected || S.setBusy) return;
    var key = String(S.setKey || '').trim();
    S.setError = ''; S.setNotice = '';
    if (!key) { S.setError = tr('redis.err.keyEmpty', '键名不能为空'); paintSetForm(); return; }
    var built = buildSetValue();
    if (!built.ok) { S.setError = built.error; paintSetForm(); return; }
    var params = { instance: S.selected, key: key, type: S.setType, value: built.value };
    if (S.setTTL > 0) params.ttl_s = S.setTTL;
    S.setBusy = true; paintSetForm();
    invoke('redis.set', params).then(function (data) {
      if (S.destroyed) return;
      S.setBusy = false;
      S.setNotice = tr('redis.set.done', '已写入 ') + (data.key || key) + '（' + (data.type || S.setType) + '，TTL ' + fmtTTL(data.ttl_s) + '）';
      paintSetForm(); loadKeys(); loadInfo();
      if (S.activeKey && S.activeKey.key === key) loadKeyDetail({ key: key });
    }, function (err) {
      if (S.destroyed) return;
      S.setBusy = false; S.setError = (err && err.message) || String(err);
      paintSetForm();
    });
    paintSetForm();
  }
  // runKeyTTL 改 TTL（expire）或清除过期（persist），成功后刷新键详情。
  function runKeyTTL(seconds) {
    if (!S.selected || !S.activeKey) return;
    var key = S.activeKey.key;
    invoke('redis.keyTtl', { instance: S.selected, db: S.db, key: key, seconds: seconds }).then(function () {
      if (S.destroyed) return;
      S.notice = '键「' + key + '」过期时间已设为 ' + fmtTTL(seconds);
      paintNotice(); loadKeyDetail({ key: key }); loadInfo();
    }, function (err) {
      if (S.destroyed) return;
      S.noticeHost.appendChild(notice(tr('redis.err.ttlFail', '设置过期失败：') + err.message + '。怎么办：' + redisWriteHint(err.message)));
    });
  }
  function runKeyPersist() {
    if (!S.selected || !S.activeKey) return;
    var key = S.activeKey.key;
    invoke('redis.keyTtl', { instance: S.selected, db: S.db, key: key, seconds: -1 }).then(function (data) {
      if (S.destroyed) return;
      S.notice = data.cleared ? '键「' + key + '」已清除过期（永久保留）' : '键「' + key + '」本来就没有过期时间';
      paintNotice(); loadKeyDetail({ key: key }); loadInfo();
    }, function (err) {
      if (S.destroyed) return;
      S.noticeHost.appendChild(notice(tr('redis.err.persistFail', '清除过期失败：') + err.message + '。怎么办：' + redisWriteHint(err.message)));
    });
  }
  // runBgsave 触发后台 RDB 落盘，随后回读 persistence（bgsave 是异步的，稍后再刷一次）。
  function runBgsave() {
    if (!S.selected || S.bgBusy) return;
    S.bgBusy = true; paintOpsCards();
    invoke('redis.bgsave', { instance: S.selected }).then(function (data) {
      if (S.destroyed) return;
      S.bgBusy = false;
      S.notice = tr('redis.bgsave.done', '已触发 BGSAVE：') + (data.message || tr('redis.bgsave.started', '后台落盘已开始')) + tr('redis.bgsave.note', '（完成状态见 AOF/RDB 卡片）');
      paintNotice(); loadOps();
      setTimeout(function () { if (!S.destroyed) loadOps(); }, 1500);
    }, function (err) {
      if (S.destroyed) return;
      S.bgBusy = false; paintOpsCards();
      S.noticeHost.appendChild(notice(tr('redis.err.bgsaveFail', '触发 BGSAVE 失败：') + err.message + '。怎么办：' + redisWriteHint(err.message)));
    });
  }
  // ── 服务端配置面板（maxmemory / maxmemory_policy / timeout）──
  var REDIS_MAXMEMORY_POLICIES = ['volatile-lru', 'allkeys-lru', 'volatile-lfu', 'allkeys-lfu',
    'volatile-random', 'allkeys-random', 'volatile-ttl', 'noeviction'];
  function loadServerConfig() {
    var name = S.selected; if (!name) return;
    S.cfg = null; S.cfgError = ''; S.cfgNotice = ''; paintServerConfig();
    invoke('redis.serverConfig.get', { instance: name }).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.cfg = data; paintServerConfig();
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.cfgError = err.message; paintServerConfig();
    });
  }
  // cfgHint 把 CONFIG 相关错误翻成「怎么办」，重点回答「为什么这个参数改不了」。
  function cfgHint(text) {
    var msg = String(text || '');
    if (/E_UNSUPPORTED/.test(msg) || /redis\.conf|不支持的参数|危险/.test(msg)) {
      return tr('redis.hint.cfgUnsupported1', '该参数需改 redis.conf：本页只允许热改 maxmemory / maxmemory_policy / timeout，') +
        tr('redis.hint.cfgUnsupported2', 'dir / appendonly / requirepass / save 等必须写配置文件并重启 Redis');
    }
    if (/E_INVALID/.test(msg)) {
      return tr('redis.hint.cfgInvalid1', '值不合法：maxmemory 只接受字节整数或 kb/mb/gb 后缀（0 = 不限制），策略必须是 8 种之一，') +
        tr('redis.hint.cfgInvalid2', 'timeout 必须是非负整数秒（0 = 不断开空闲连接）');
    }
    if (/CONFIG|disabled|rename-command|unknown command/i.test(msg)) {
      return tr('redis.hint.cfgDisabled1', 'Redis 禁用了 CONFIG 命令（rename-command 或 ACL）：请在 redis.conf 里启用 CONFIG，') +
        tr('redis.hint.cfgDisabled2', '或改用允许 CONFIG 的管理账号');
    }
    return hintFor(msg);
  }
  // paintDBFlush 渲染清库面板：显示目标库、当前键数、两级确认控件与审计说明。
  function paintDBFlush() {
    var host = S.flushHost; if (!host) return;
    S.flushPanel.hidden = !S.selected;
    host.textContent = '';
    if (!S.selected) return;
    var expected = 'FLUSHDB ' + S.db;
    var keys = dbKeyCount(S.db);
    var box = add(host, el('div', 'redis-flush-box'));
    add(box, el('p', 'redis-flush-warn',
      tr('redis.flush.warn1', '将清空 DB') + S.db + tr('redis.flush.warn2', '（当前 ') +
      (keys === null ? tr('redis.label.unknown', '未知') : fmtInt(keys)) +
      tr('redis.flush.warn3', ' 个键），操作不可恢复。请确认目标库无误后再继续。')));
    var chkWrap = add(box, el('label', 'redis-mgr-check'));
    var chk = add(chkWrap, el('input', 'redis-check'));
    chk.type = 'checkbox'; chk.checked = !!S.flushConfirm;
    chk.addEventListener('change', function () { S.flushConfirm = chk.checked; paintDBFlush(); });
    add(chkWrap, el('span', null, tr('redis.flush.confirmLabel', '我已确认要清空这个逻辑库（第一级确认）')));
    var textWrap = add(box, el('label', 'redis-field'));
    add(textWrap, el('span', 'redis-label', tr('redis.flush.textLabel', '请逐字输入「' + expected + '」（第二级确认）')));
    var textInput = add(textWrap, el('input', 'redis-input'));
    textInput.value = S.flushText; textInput.spellcheck = false; textInput.placeholder = expected;
    textInput.addEventListener('input', function () { S.flushText = textInput.value; });
    var noteWrap = add(box, el('label', 'redis-field'));
    add(noteWrap, el('span', 'redis-label', tr('redis.flush.noteLabel', '审计说明（为什么清空，会写入操作审计）')));
    var noteInput = add(noteWrap, el('input', 'redis-input'));
    noteInput.value = S.flushNote; noteInput.spellcheck = false;
    noteInput.placeholder = tr('redis.flush.notePlaceholder', '例：清理压测残留数据');
    noteInput.addEventListener('input', function () { S.flushNote = noteInput.value; });
    var ops = add(box, el('div', 'redis-actions'));
    var run = add(ops, el('button', 'btn redis-danger', S.flushBusy ? tr('redis.btn.flushing', '清空中…') : tr('redis.flush.submit', '清空 DB' + S.db)));
    run.type = 'button';
    var ready = S.flushConfirm && S.flushText.trim() === expected && S.flushNote.trim().length >= 2;
    run.disabled = !!S.flushBusy || !ready;
    on(run, runDBFlush);
    add(box, el('p', 'redis-set-note', tr('redis.flush.note', '清库走 FLUSHDB ASYNC（异步释放，不阻塞主线程）；仅清空当前选中的逻辑库，不影响其它库。')));
    if (S.flushError) box.appendChild(notice(tr('redis.flush.fail', '清空失败：') + S.flushError + '。怎么办：' + redisWriteHint(S.flushError)));
    if (S.flushNotice) box.appendChild(notice(S.flushNotice, true));
  }
  function runDBFlush() {
    if (!S.selected || S.flushBusy) return;
    var expected = 'FLUSHDB ' + S.db;
    S.flushError = ''; S.flushNotice = '';
    if (!S.flushConfirm) { S.flushError = tr('redis.flush.needConfirm', '请先勾选第一级确认'); paintDBFlush(); return; }
    if (S.flushText.trim() !== expected) { S.flushError = tr('redis.flush.textMismatch', '第二级确认短语不匹配，必须逐字输入「') + expected + '」'; paintDBFlush(); return; }
    if (S.flushNote.trim().length < 2) { S.flushError = tr('redis.flush.needNote', '请填写审计说明（至少 2 个字符）'); paintDBFlush(); return; }
    S.flushBusy = true; paintDBFlush();
    var name = S.selected, db = S.db;
    invoke('redis.dbFlush', { instance: name, db: db, confirm: true, confirm_text: expected, audit_note: S.flushNote.trim() }).then(function (data) {
      if (S.destroyed) return;
      S.flushBusy = false;
      S.flushNotice = tr('redis.flush.done', '已清空 DB') + (data.db === undefined ? db : data.db) + '：' + (data.message || '');
      S.flushConfirm = false; S.flushText = ''; S.flushNote = '';
      paintDBFlush(); loadDBs(); S.page = 1; loadKeys();
    }, function (err) {
      if (S.destroyed) return;
      S.flushBusy = false; S.flushError = (err && err.message) || String(err);
      paintDBFlush();
    });
  }

  function paintServerConfig() {
    var host = S.cfgHost;
    if (!host) return;
    S.cfgPanel.hidden = !S.selected;
    host.textContent = '';
    if (!S.selected) return;
    if (S.cfgError) {
      add(host, el('div', 'db-notice', tr('redis.err.cfgFail', '服务端配置读取失败：') + S.cfgError + '。怎么办：' + cfgHint(S.cfgError)));
      return;
    }
    if (!S.cfg) { add(host, el('div', 'muted redis-loading', tr('redis.status.cfgLoading', '正在读取服务端配置…'))); return; }
    var cfg = S.cfg.config || {};
    var grid = add(host, el('div', 'redis-cfg-grid'));
    function cfgField(labelText, helpText, control) {
      var wrap = add(grid, el('label', 'redis-field'));
      add(wrap, el('span', 'redis-label', labelText));
      add(wrap, control);
      add(wrap, el('span', 'redis-set-note', helpText));
      return control;
    }
    var maxInput = el('input', 'redis-input');
    maxInput.value = cfg.maxmemory || '';
    maxInput.placeholder = tr('redis.cfg.maxPlaceholder', '例如 256mb 或 268435456；0 = 不限制');
    cfgField(tr('redis.cfg.maxLabel', '最大内存 maxmemory'), tr('redis.cfg.maxHelp', '写入后立即生效（CONFIG SET maxmemory）'), maxInput);
    var policySel = el('select', 'redis-input');
    REDIS_MAXMEMORY_POLICIES.forEach(function (name) {
      var opt = add(policySel, el('option', null, name)); opt.value = name;
      if (name === cfg.maxmemory_policy) opt.selected = true;
    });
    cfgField(tr('redis.cfg.policyLabel', '淘汰策略 maxmemory-policy'), tr('redis.cfg.policyHelp', '内存达到上限时按该策略淘汰键'), policySel);
    var timeoutInput = el('input', 'redis-input');
    timeoutInput.value = cfg.timeout || '';
    timeoutInput.placeholder = tr('redis.cfg.timeoutPlaceholder', '空闲连接超时秒数；0 = 不断开');
    cfgField(tr('redis.cfg.timeoutLabel', '空闲超时 timeout'), tr('redis.cfg.timeoutHelp', '客户端空闲多少秒后断开；0 = 不断开'), timeoutInput);
    var ops = add(host, el('div', 'redis-actions'));
    var save = add(ops, el('button', 'btn btn-primary', S.cfgBusy ? tr('redis.btn.saving', '保存中…') : tr('redis.btn.saveCfg', '保存配置')));
    save.type = 'button'; save.disabled = !!S.cfgBusy;
    on(save, function () { saveServerConfig(maxInput.value, policySel.value, timeoutInput.value); });
    if (S.cfgNotice) add(host, el('div', 'db-notice redis-notice-ok', S.cfgNotice));
    add(host, el('p', 'redis-set-note',
      tr('redis.cfg.note1', '只热改三个白名单参数；其它参数请改 redis.conf 并重启。maxmemory 需带单位或字节数，') +
      tr('redis.cfg.note2', '策略见下拉，timeout 为秒。')));
  }
  function saveServerConfig(maxmemory, policy, timeout) {
    if (!S.selected || S.cfgBusy) return;
    S.cfgNotice = '';
    var patch = { instance: S.selected };
    if (!/^[0-9]+(kb|mb|gb)?$/i.test(String(maxmemory || '').trim())) {
      S.cfgError = ''; paintServerConfig();
      S.cfgHost.appendChild(notice(tr('redis.err.maxFormat', 'maxmemory 格式不对：只允许字节整数或 kb/mb/gb 后缀（0 表示不限制）')));
      return;
    }
    patch.maxmemory = String(maxmemory).trim();
    patch.maxmemory_policy = policy;
    if (!/^[0-9]+$/.test(String(timeout || '').trim())) {
      S.cfgHost.appendChild(notice(tr('redis.err.timeoutFormat', 'timeout 必须是 0 或正整数秒')));
      return;
    }
    patch.timeout = String(timeout).trim();
    S.cfgBusy = true; paintServerConfig();
    invoke('redis.serverConfig.set', patch).then(function (data) {
      if (S.destroyed) return;
      S.cfgBusy = false;
      S.cfg = { instance: data.instance, config: data.config };
      S.cfgNotice = tr('redis.cfg.saved', '已保存：') + ((data.changed || []).join(' / ') || tr('redis.cfg.noChange', '无变化')) + tr('redis.cfg.verified', '（已回读生效值）');
      paintServerConfig(); loadOps();
    }, function (err) {
      if (S.destroyed) return;
      S.cfgBusy = false; S.cfgError = (err && err.message) || String(err);
      paintServerConfig();
      S.cfgHost.appendChild(notice(tr('redis.err.saveFail', '保存失败：') + S.cfgError + '。怎么办：' + cfgHint(S.cfgError)));
    });
  }

  function selectInstance(name) {
    if (!name || S.selected === name) return;
    S.selected = name; S.info = null; S.infoError = ''; S.keys = []; S.keysLoaded = false;
    S.keysError = ''; S.activeKey = null; S.value = null; S.valueError = ''; S.valueAsked = false;
    S.keyInfo = null; S.keyInfoError = '';
    S.persist = null; S.persistError = ''; S.memory = null; S.memoryError = '';
    S.slowlog = null; S.slowlogError = ''; S.slowlogLoaded = false;
    S.notice = ''; S.truncated = false; S.scanned = 0;
    S.totalKeys = 0; S.page = 1; S.totalInDB = 0; S.hasMore = false;
    S.keyTypeFilter = ''; S.db = 0; S.dbTouched = false; S.dbs = []; S.dbError = ''; S.dbLoading = false;
    S.checked = Object.create(null);
    S.setKey = ''; S.setText = ''; S.setTTL = 0; S.setError = ''; S.setNotice = ''; S.setBusy = false;
    S.cfg = null; S.cfgError = ''; S.cfgNotice = ''; S.cfgBusy = false;
    S.keyMgrOp = 'rename'; S.keyMgrTarget = ''; S.keyMgrDB = 1; S.keyMgrCopyDB = '';
    S.keyMgrError = ''; S.keyMgrNotice = ''; S.keyMgrBusy = false; S.keyMgrConfirm = false;
    paintInstances(); paintNotice(); paintInfo(); paintDBBar(); paintKeys(); paintKeyDetail(); paintValue(); paintOpsCards(); paintSlowlog(); paintSetForm(); paintDBFlush(); paintServerConfig();
    loadInfo(); loadDBs(); loadKeys(); loadOps();
  }  function loadInstances(reset) {
    if (reset) { S.selected = ''; S.info = null; S.keys = []; S.keysLoaded = false; S.autoNotice = null; }
    S.loadError = ''; paintInstances();
    invoke('redis.instances', {}).then(function (data) {
      if (S.destroyed) return;
      S.instances = data.instances || [];
      if (S.autoPending) {
        S.autoPending = false;
        var pick = S.instances.length ? S.instances[0] : null;
        for (var k = 0; k < S.instances.length; k++) {
          if (S.instances[k].reachable) { pick = S.instances[k]; break; }
        }
        if (pick && pick.reachable) {
          S.autoNotice = { tone: 'ok', text: '已连接「' + (pick.name === 'default' ? tr('redis.label.defaultConn', '默认连接') : pick.name) + '」' +
            (pick.version ? ' · Redis ' + pick.version : '') + '（' + pick.host + ':' + pick.port + '）' };
        } else if (pick) {
          S.autoNotice = { tone: 'warn', text: tr('redis.auto.connFail', '保存成功，但连接失败：') + (pick.error || tr('redis.label.reasonUnknown', '原因未知')) +
            '。怎么办：' + hintFor(pick.error) };
        } else {
          S.autoNotice = { tone: 'warn', text: tr('redis.auto.noConn', '保存成功，但没有可用的连接；请检查设置后重试。') };
        }
        autoBanner();
      }
      paintInstances();
      // 实例结果可能晚于 discover 到达：重绘横幅，让"已连通的服务端版本"按优先级立刻接管。
      autoBanner();
      if (!S.selected && S.instances.length) {
        var first = S.instances[0];
        for (var i = 0; i < S.instances.length; i++) if (S.instances[i].reachable) { first = S.instances[i]; break; }
        selectInstance(first.name);
      }
    }, function (err) { if (!S.destroyed) { S.loadError = err.message; paintInstances(); } });
  }
  function loadInfo() {
    var name = S.selected; if (!name) return;
    S.info = null; S.infoError = ''; paintInfo();
    invoke('redis.info', { instance: name }).then(function (data) {
      if (!S.destroyed && S.selected === name) { S.info = data; paintInfo(); }
    }, function (err) { if (!S.destroyed && S.selected === name) { S.infoError = err.message; paintInfo(); } });
  }
  // loadKeys 走 redis.keyScan：显式带 db + 类型过滤 + 服务端分页（page/page_size）。
  // 不再用旧的 redis.keys（那个方法作用于配置里的默认库、没有类型过滤与页码）。
  function loadKeys() {
    var name = S.selected; if (!name) return;
    S.keysLoaded = false; S.keysError = ''; S.truncated = false; S.scanned = 0;
    paintKeys();
    var params = { instance: name, db: S.db, pattern: S.pattern, page: S.page, page_size: S.pageSize };
    if (S.keyTypeFilter) params.type = S.keyTypeFilter;
    invoke('redis.keyScan', params).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.keys = data.keys || []; S.scanned = data.scanned || 0; S.truncated = !!data.truncated;
      S.totalInDB = data.total || 0; S.hasMore = !!data.has_more; S.keysLoaded = true;
      var next = Object.create(null);
      for (var i = 0; i < S.keys.length; i++) if (S.checked[S.keys[i].key]) next[S.keys[i].key] = true;
      S.checked = next; paintKeys(); loadDBs();
    }, function (err) {
      if (!S.destroyed && S.selected === name) { S.keysError = err.message; S.keysLoaded = true; paintKeys(); }
    });
  }
  // loadValue 保留为「重新读取结构化值」的入口（历史按钮语义），实现走 keyValue。
  function loadValue(entry) {
    if (!S.selected || !entry) return;
    loadStructuredValue(entry.key);
  }
  function askDelete() {
    var keys = checkedKeys(); if (!keys.length) return;
    S.confirmHost.textContent = '';
    var box = add(S.confirmHost, el('div', 'redis-confirm'));
    add(box, el('p', 'redis-confirm-title', tr('redis.confirm.delTitle1', '将删除以下 ') + keys.length + tr('redis.confirm.delTitle2', ' 个键，操作不可恢复：')));
    var list = add(box, el('ul', 'redis-confirm-list'));
    keys.forEach(function (key) { add(list, el('li', null, key)); });
    var ops = add(box, el('div', 'redis-actions'));
    var ok = add(ops, el('button', 'btn redis-danger', tr('redis.btn.confirmDel', '确认删除'))), cancel = add(ops, el('button', 'btn btn-ghost', tr('redis.btn.cancel', '取消')));
    ok.type = 'button'; cancel.type = 'button';
    on(cancel, function () { S.confirmHost.textContent = ''; }); on(ok, function () { doDelete(keys, ok); }); ok.focus();
  }
  function doDelete(keys, btn) {
    if (S.busy) return;
    S.busy = true; btn.disabled = true; paintDeleteBtn();
    invoke('redis.keyDelete', { instance: S.selected, db: S.db, keys: keys }).then(function (data) {
      if (S.destroyed) return;
      S.busy = false; S.confirmHost.textContent = ''; S.checked = Object.create(null);
      S.notice = tr('redis.delete.done', '已删除 ') + fmtInt(data.deleted || 0) + tr('redis.delete.keys', ' 个键');
      if (S.activeKey && keys.indexOf(S.activeKey.key) >= 0) { S.activeKey = null; S.value = null; S.valueAsked = false; S.keyInfo = null; }
      paintNotice(); paintKeys(); paintKeyDetail(); paintValue(); loadInfo(); loadKeys(); loadOps();
    }, function (err) {
      if (S.destroyed) return;
      S.busy = false; S.notice = ''; paintDeleteBtn(); S.confirmHost.textContent = '';
      S.confirmHost.appendChild(notice(tr('redis.err.delFail', '删除失败：') + err.message));
    });
  }
  function detect() {
    S.discoveryState = 'loading'; S.discoveryError = '';
    autoBanner(); paintInstances();
    invokeAt(DISCOVER, 'discover.services', {}).then(function (data) {
      if (S.destroyed) return;
      S.discovery = pickService(data);
      // version_source=unknown：没有任何可信版本来源 → 不显示横幅，走空态。
      if (S.discovery && S.discovery.version_source === 'unknown') S.discovery = null;
      S.discoveryState = 'ready';
      autoBanner(); paintInstances();
    }, function (err) {
      if (S.destroyed) return;
      S.discovery = null; S.discoveryState = 'error'; S.discoveryError = err.message;
      autoBanner(); paintInstances();
    });
  }
  function openSettings(fromDiscovery) {
    if (!S.root) return;
    var svc = S.discovery;
    var opts = { title: tr('redis.title.conn', 'Redis 连接'), focusKey: 'password' };
    if (fromDiscovery && svc && svc.running) {
      opts.prefill = { host: '127.0.0.1', port: svcPort(svc) };
      opts.autoKeys = { host: true, port: true };
      opts.autoNote = tr('redis.cfg.autoNote', '已从本机检测结果自动填入主机、端口（标“已自动填入”），只需填写密码。');
    }
    opts.onSaved = function () {
      S.autoPending = true; S.autoNotice = null;
      loadInstances(true);
    };
    if (window.KoreShell && typeof window.KoreShell.openConfig === 'function') window.KoreShell.openConfig(S.root, 'redis', opts);
    else if (window.KoreConfig && typeof window.KoreConfig.open === 'function') window.KoreConfig.open(S.root, 'redis', opts);
    else S.noticeHost.appendChild(notice(tr('redis.err.cfgUnavailable', '配置面板不可用，请刷新页面重试'))); }
  function field(label, input, extraCls) {
    var f = el('label', 'redis-field' + (extraCls || ''));
    add(f, el('span', 'redis-label', label)); add(f, input); return f;
  }
  function render(container) {
    if (!container) return null;
    S = fresh(); container.textContent = '';
    S.root = add(container, el('section', 'redis'));
    var head = add(S.root, el('header', 'view-head'));
    add(head, el('h2', 'view-title', 'Redis')); add(head, el('p', 'view-sub', tr('redis.subtitle', '连接一个已有的 Redis 服务：查看连接与内存、浏览键、读取值、批量删除。')));
    S.noticeHost = add(S.root, el('div', 'redis-notice-host'));
    S.bannerHost = add(S.root, el('div', 'db-banner-host'));
    var inst = panel(tr('redis.title.conn', 'Redis 连接'), ''); add(S.root, inst.panel); S.instCount = add(inst.meta, el('span', null, ''));
    var gear = add(inst.meta, el('button', 'btn btn-ghost', tr('redis.btn.settings', '设置'))); gear.type = 'button'; on(gear, function () { openSettings(false); });
    S.instBody = add(inst.panel, el('div', 'redis-instance-body'));
    // 逻辑库选择器（DB0–DB15）：放在连接面板之后、键浏览之前，是「看哪个库」的第一入口。
    var dbPanel = panel(tr('redis.panel.dbs', '逻辑库（DB0–DB15）'), tr('redis.panel.dbsMeta', '各库键数 · 点选切换'));
    S.dbPanel = dbPanel.panel; S.dbPanel.hidden = true; add(S.root, S.dbPanel);
    S.dbHost = add(S.dbPanel, el('div', 'redis-dbbar-host'));
    var info = panel(tr('redis.panel.info', '连接信息'), tr('redis.panel.infoMeta', '内存 / 连接 / 命中率 / keyspace'));
    S.infoPanel = info.panel; S.infoPanel.hidden = true; add(S.root, S.infoPanel); S.infoHost = add(S.infoPanel, el('div', 'redis-info'));
    // 运维指标卡：内存用量 / 碎片率 / AOF·RDB / 慢查询（选中实例后加载）。
    S.opsHost = add(S.root, el('div', 'redis-ops-host')); S.opsHost.hidden = true;
    var keys = panel(tr('redis.panel.keys', '键浏览'), '');
    var value = panel('键详情', '');
    var columns = add(S.root, el('div', 'redis-columns'));
    add(columns, keys.panel); S.keyCount = add(keys.meta, el('span', null, ''));
    S.delBtn = add(keys.meta, el('button', 'btn redis-danger', tr('redis.btn.deleteSel', '删除选中')));
    S.delBtn.type = 'button'; S.delBtn.disabled = true; on(S.delBtn, askDelete);
    var bar = add(keys.panel, el('div', 'redis-toolbar'));
    S.patternInput = el('input', 'redis-input'); S.patternInput.value = '*'; S.patternInput.spellcheck = false;
    S.patternInput.setAttribute('aria-label', tr('redis.aria.pattern', '键匹配模式')); add(bar, field(tr('redis.label.pattern', '匹配模式'), S.patternInput));
    // 类型过滤：后端 keyScan 的 type 参数（SCAN 本身没有类型参数，过滤在服务端 TYPE 后执行）。
    S.typeInput = el('select', 'redis-input redis-type-input');
    [['', tr('redis.type.all', '全部类型')], ['string', 'string'], ['hash', 'hash'], ['list', 'list'],
      ['set', 'set'], ['zset', 'zset'], ['stream', 'stream']].forEach(function (item) {
      var opt = add(S.typeInput, el('option', null, item[1])); opt.value = item[0];
    });
    S.typeInput.setAttribute('aria-label', tr('redis.aria.type', '按类型过滤'));
    add(bar, field(tr('redis.label.type', '类型'), S.typeInput, ' redis-type'));
    S.limitInput = el('input', 'redis-input redis-limit-input'); S.limitInput.type = 'number';
    S.limitInput.min = '1'; S.limitInput.max = '200'; S.limitInput.value = '50'; S.limitInput.setAttribute('aria-label', tr('redis.aria.pageSize', '每页条数'));
    add(bar, field(tr('redis.label.pageSize', '每页'), S.limitInput, ' redis-limit'));
    var query = add(bar, el('button', 'btn btn-primary', tr('redis.btn.query', '查询'))); query.type = 'button';
    function runSearch() {
      var pattern = S.patternInput.value.trim() || '*', size = Math.trunc(Number(S.limitInput.value));
      if (!isFinite(size) || size < 1 || size > 200) { S.keysError = tr('redis.err.pageSizeRange', '每页条数必须是 1–200 的整数'); S.keysLoaded = true; paintKeys(); return; }
      S.pattern = pattern; S.pageSize = size; S.page = 1;
      S.keyTypeFilter = S.typeInput.value || '';
      loadKeys();
    }
    on(query, runSearch);
    S.patternInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') runSearch(); });
    S.keysHost = add(keys.panel, el('div', 'redis-keys')); S.keysMoreHost = add(keys.panel, el('div', 'redis-keys-more')); S.confirmHost = add(keys.panel, el('div', 'redis-confirm-host'));
    // 键详情侧栏：keyInfo（类型/编码/TTL/内存）+ 显式「读取值」；替代旧的行点击即盲取值。
    S.detailPanel = value.panel; S.detailPanel.hidden = true; add(columns, S.detailPanel);
    S.detailMeta = add(value.meta, el('span', null, ''));
    S.detailHost = add(S.detailPanel, el('div', 'redis-detail'));
    S.keyMgrHost = add(S.detailPanel, el('div', 'redis-key-mgr'));
    S.keyMgrHost.hidden = true;
    S.valueHost = add(S.detailPanel, el('div', 'redis-value'));
    var slow = panel(tr('redis.panel.slow', '慢查询'), 'SLOWLOG');
    S.slowPanel = slow.panel; S.slowPanel.hidden = true; add(S.root, slow.panel);
    S.slowHost = add(slow.panel, el('div', 'redis-slowlog'));
    // 写入键：类型下拉 + 对应数据形状 + TTL 预设（不暴露 Redis 命令）。
    var write = panel(tr('redis.panel.write', '写入键'), tr('redis.panel.writeMeta', 'SET / HSET / RPUSH / SADD / ZADD'));
    S.writePanel = write.panel; S.writePanel.hidden = true; add(S.root, write.panel);
    S.setFormHost = add(write.panel, el('div', 'redis-set-form'));
    S.setResultHost = add(write.panel, el('div', 'redis-set-result'));
    // 清空逻辑库（redis.dbFlush）：两级确认 + 审计说明，默认折叠在危险区。
    var flushPanel = panel(tr('redis.panel.flush', '清空逻辑库（危险）'), tr('redis.panel.flushMeta', 'DB{db} · 两级确认 + 审计'.split('{db}').join('')));
    S.flushPanel = flushPanel.panel; S.flushPanel.hidden = true; add(S.root, flushPanel.panel);
    S.flushHost = add(flushPanel.panel, el('div', 'redis-flush'));
    // 服务端配置：三个白名单参数（其余需改 redis.conf）。
    var cfgPanel = panel(tr('redis.panel.cfg', '服务端配置'), tr('redis.panel.cfgMeta', 'maxmemory / maxmemory-policy / timeout'));
    S.cfgPanel = cfgPanel.panel; S.cfgPanel.hidden = true; add(S.root, cfgPanel.panel);
    S.cfgHost = add(cfgPanel.panel, el('div', 'redis-cfg'));
    injectStyles();
    autoBanner();
    detect();
    paintInstances(); paintInfo(); paintDBBar(); paintKeys(); paintKeyDetail(); paintValue(); paintOpsCards(); paintSlowlog(); paintSetForm(); paintDBFlush(); paintServerConfig(); loadInstances();
    return { destroy: function () { S.destroyed = true; } };
  }
  // injectStyles 把本视图新增样式随视图注入 S.root；不改 web/style.css。
  function injectStyles() {
    if (!S.root) return;
    var css = [
      '.redis-ops-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--kore-space-3);padding:var(--kore-space-3) var(--kore-space-4)}',
      '.redis-ops-card{display:flex;flex-direction:column;gap:var(--kore-space-1);padding:var(--kore-space-3);border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-control)}',
      '.redis-ops-label{color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      '.redis-ops-value{font-size:18px;font-weight:600;font-variant-numeric:tabular-nums;word-break:break-word}',
      '.redis-ops-value.is-ok{color:var(--kore-success)}',
      '.redis-ops-value.is-warn{color:var(--kore-warning)}',
      '.redis-ops-sub{color:var(--kore-text-3);font-size:var(--kore-font-12);word-break:break-word}',
      '.redis-ops-bar{height:6px;margin-top:2px;background:var(--kore-bg-2);border-radius:3px;overflow:hidden}',
      '.redis-ops-bar-fill{height:100%;background:var(--kore-info);transition:width .3s ease}',
      '.redis-ops-bar-fill.is-hot{background:var(--kore-danger)}',
      '.redis-ops-bar-fill.is-none{width:100%;background:var(--kore-text-3);opacity:.25}',
      '.redis-ops-dots{display:flex;flex-direction:column;gap:6px;margin-top:2px}',
      '.redis-ops-dot-row{display:flex;align-items:center;gap:6px;font-size:var(--kore-font-12);color:var(--kore-text-2)}',
      '.redis .dot.na{background:var(--kore-text-3)}',
      '.redis-ops-host[hidden]{display:none}',
      '.redis-columns{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:var(--kore-space-3);align-items:start}',
      '.redis-columns > .panel:last-child{position:sticky;top:var(--kore-space-3)}',
      '.redis-detail{padding:var(--kore-space-3) var(--kore-space-4) 0}',
      '.redis-detail-kv{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;font-size:var(--kore-font-13)}',
      '.redis-detail-label{color:var(--kore-text-3)}',
      '.redis-detail-value{font-variant-numeric:tabular-nums;word-break:break-word;text-align:right}',
      '.redis-detail-hint{margin-top:var(--kore-space-2);color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      '.redis-detail-note{margin-top:var(--kore-space-2);color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      '.redis-detail .redis-actions{margin-top:var(--kore-space-2);display:flex;gap:var(--kore-space-2)}',
      '.redis-key-mgr[hidden]{display:none}',
      '.redis-key-mgr{padding:0 var(--kore-space-4) var(--kore-space-3)}',
      '.redis-mgr{margin-top:var(--kore-space-2);padding:var(--kore-space-3);border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-control)}',
      '.redis-mgr-src{margin:4px 0;color:var(--kore-text-2);font-size:var(--kore-font-12);word-break:break-all}',
      '.redis-mgr-ops{flex-wrap:wrap;margin-top:var(--kore-space-2)}',
      '.redis-mgr-grid{display:grid;grid-template-columns:1fr 1fr;gap:var(--kore-space-2);margin-top:var(--kore-space-2)}',
      '.redis-mgr-check{display:flex;align-items:flex-start;gap:8px;margin-top:var(--kore-space-2);font-size:var(--kore-font-12);color:var(--kore-text-2)}',
      '.redis-mgr .btn{margin-top:var(--kore-space-2)}',
      '.redis-mgr .redis-mgr-grid .redis-input{min-height:44px}',
      '.redis-value{padding:var(--kore-space-3) var(--kore-space-4) var(--kore-space-4)}',
      '.redis-slow-note{margin:0;padding:var(--kore-space-3) var(--kore-space-4) 0;color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      '.redis-slow-id{font-variant-numeric:tabular-nums}',
      '.redis-slow-time{font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.redis-slow-dur{font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.redis-slow-cmd{word-break:break-all;max-width:520px}',
      '.redis-set-form{padding:var(--kore-space-3) var(--kore-space-4) 0}',
      '.redis-set-grid{display:grid;grid-template-columns:minmax(0,1fr) 180px 160px;gap:var(--kore-space-2);align-items:end}',
      '.redis-set-value{margin-top:var(--kore-space-2)}',
      '.redis-set-text{width:100%;resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
      '.redis-set-note{margin:var(--kore-space-1) 0 0;color:var(--kore-text-3);font-size:var(--kore-font-12);line-height:1.5}',
      '.redis-set-result{padding:0 var(--kore-space-4) var(--kore-space-3)}',
      '.redis-cfg{padding:var(--kore-space-3) var(--kore-space-4)}',
      '.redis-cfg-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--kore-space-3)}',
      '.redis-ops-action{margin-top:var(--kore-space-2);align-self:flex-start}',
      // 逻辑库选择器：DB0–DB15 横向 chip，手机端两行滚动；每个触摸目标 ≥44px。
      '.redis-dbbar-host{padding:var(--kore-space-3) var(--kore-space-4)}',
      '.redis-dbbar{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2)}',
      '.redis-db-label{color:var(--kore-text-3);font-size:var(--kore-font-12);min-width:48px}',
      '.redis-db-list{display:flex;flex-wrap:wrap;gap:6px}',
      '.redis-db-chip{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:52px;min-height:44px;padding:4px 8px;border:1px solid var(--kore-border-2);border-radius:var(--kore-radius-control);background:var(--kore-bg-1);color:var(--kore-text-2);font-size:var(--kore-font-12);font-variant-numeric:tabular-nums;cursor:pointer}',
      '.redis-db-chip.is-active{border-color:var(--kore-primary);color:var(--kore-primary);background:var(--kore-bg-2)}',
      '.redis-db-chip:focus-visible{outline:2px solid var(--kore-primary);outline-offset:2px}',
      '.redis-db-count{color:var(--kore-text-3);font-size:11px}',
      '.redis-db-summary{color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      '.redis-db-error{color:var(--kore-danger);font-size:var(--kore-font-12)}',
      // 结构化值面板：类型徽标 + 可编辑表格 + 行内删除。
      '.redis-val-head{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);margin-bottom:var(--kore-space-2)}',
      '.redis-val-type{padding:1px 8px;border-radius:10px;background:var(--kore-bg-2);color:var(--kore-primary);font-size:var(--kore-font-12)}',
      '.redis-val-meta{color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      '.redis-edit-table .redis-edit-input{width:100%;min-height:44px}',
      '.redis-edit-ops{white-space:nowrap;text-align:right}',
      '.redis-edit-del{min-height:44px}',
      '.redis-edit-index{display:inline-block;min-width:24px;color:var(--kore-text-3);font-variant-numeric:tabular-nums}',
      '.redis-val-string{margin-top:var(--kore-space-2)}',
      // 清库面板：危险动作与说明分块，触摸目标 ≥44px。
      '.redis-flush{padding:var(--kore-space-3) var(--kore-space-4)}',
      '.redis-flush-box{display:flex;flex-direction:column;gap:var(--kore-space-2)}',
      '.redis-flush-warn{margin:0;padding:var(--kore-space-2);border-left:3px solid var(--kore-danger);background:var(--kore-bg-2);color:var(--kore-text-2);font-size:var(--kore-font-12);line-height:1.6}',
      '.redis-flush .redis-input{min-height:44px}',
      '@media (max-width:960px){',
      '  .redis-set-grid{grid-template-columns:1fr 1fr}',
      '  .redis-cfg-grid{grid-template-columns:1fr}',
      '  .redis-ops-grid{grid-template-columns:repeat(2,minmax(0,1fr));padding:var(--kore-space-3)}',
      '  .redis-columns{grid-template-columns:1fr}',
      '  .redis-columns > .panel:last-child{position:static}',
      '  .redis-slow-cmd{max-width:none}',
      '  .redis-mgr-grid{grid-template-columns:1fr}',
      '  .redis-mgr-ops .btn{min-height:var(--kore-touch,44px)}',
      // 手机端：DB chip 单行 8 个换行成 2 行；编辑表格横向可滚但不撑破视口。
      '  .redis-db-chip{min-width:48px;min-height:44px}',
      '  .redis-dbbar{flex-direction:column;align-items:stretch}',
      '  .redis-db-label{min-width:0}',
      '  .redis-edit-table{min-width:0}',
      '  .redis-flush .redis-actions .btn{min-height:44px;width:100%}',
      '}'
    ].join('\n');
    var style = document.createElement('style');
    style.setAttribute('data-kore-view', 'redis');
    style.textContent = css;
    add(S.root, style);
  }
  window.KoreRedis = { render: render };
})();
