/* kore 主壳 · 监控视图（web/monitor.js）——零框架 / 零 CDN / 零外链 / 零定时器。
   数据源优先级：monitor 插件（真实读 /proc 与 /sys）→ 内核 /api/v1/system/metrics 降级。
   插件未安装或调用失败时**不报错、不白屏**：降级渲染内核基础指标并在顶部标一条灰字提示。
   调用形态：POST /api/v1/invoke/monitor/monitor.<method>（方法段写完整限定名）。
   阈值：启动时 monitor.config.get 读后端持久化值（cpu/memory/disk_threshold），
   「⚙ 阈值设置」复用通用配置面板写回 monitor.config.set，保存后立即重读并重绘；
   读不到配置时沿用默认值，历史曲线仍由后端 60 点环形缓冲（history.json）接续。
   刷新：仅手动「刷新」按钮（G-19 禁止轮询：本文件不含 setInterval / 轮询定时器）；
   唯一的 setTimeout 是 100ms 的 resize 防抖，唯一的时间驱动是单帧 requestAnimationFrame。
   渲染构件在 web/monitor-cards.js，进入本视图时才注入，不进首屏。
   window.KoreMonitor.render(container) → {destroy}。
   图表：自研 Canvas 折线（零图表库 / 零动画），hover 与手机 tap 都出读数面板（时间 +
   数值 + 单位）；生命周期统一走本文件的 charts 注册表，验收断言入口
   window.__koreMonitorChart = {count, dispose}。 */
(function () {
  'use strict';

  var API = '/api/v1/invoke/monitor/monitor.';
  var ALERTS_API = '/api/v1/alerts';
  var METRICS = '/api/v1/system/metrics';
  var CARDS_URL = '/assets/monitor-cards.js';
  var STYLE_ID = 'kore-mon-style';
  var FALLBACK_NOTE = '当前使用内核基础指标，安装 monitor 插件可获得磁盘/网络/温度详情';
  /* monitor 0.3.0：system 返回 history（列式数组）与 alerts；阈值随调用传入（0 关闭）。
     config.get 失败（插件未装 / 权限不足）时用这三个默认值继续渲染，不白屏（与后端代码默认值一致）。 */
  var DEFAULT_THRESHOLDS = { cpu_percent: 90, memory_percent: 90, disk_percent: 90 };
  var THRESHOLDS = { cpu_percent: DEFAULT_THRESHOLDS.cpu_percent,
    memory_percent: DEFAULT_THRESHOLDS.memory_percent, disk_percent: DEFAULT_THRESHOLDS.disk_percent };
  /* 四条曲线：CPU / 内存 / 负载 / 磁盘（负载不是百分比，按核数换算参照线）。
     ink 是主题色变量名（布局时只读一次 computedStyle），thr 指明参照线来源。 */
  var SERIES = [
    { key: 'cpu_percent', label: 'CPU', unit: '%', swatch: 'mon-swatch-cpu', ink: '--kore-info',
      pct: true, thr: 'cpu_percent' },
    { key: 'memory_percent', label: '内存', unit: '%', swatch: 'mon-swatch-mem', ink: '--kore-success',
      pct: true, thr: 'memory_percent' },
    { key: 'load1', label: '负载', unit: '', swatch: 'mon-swatch-load', ink: '--kore-text-3',
      pct: false, thr: 'cores' },
    /* 后端 history 一直返回 disk_percent，早先没画；磁盘占用是时序量，补成第 4 条曲线。 */
    { key: 'disk_percent', label: '磁盘', unit: '%', swatch: 'mon-swatch-disk', ink: '--kore-warning',
      pct: true, thr: 'disk_percent' }
  ];
  /* 单序列点数硬上限；超出尾部截断（保留最近 MAX_POINTS 点），后端预聚合待办。 */
  var MAX_POINTS = 1000;
  /* 时间范围：昨天 / 今天 / 7天 / 自定义。分桶点数硬上限与后端 history 容量（720）一致；
     每桶取末值（不造伪均值），避免"30 天跨度 + 分钟粒度"两者不可兼得时偷改原始采样值。 */
  var MAX_BUCKETS = 720;
  var DAY_MS = 24 * 60 * 60 * 1000;
  var BUCKET_5MIN = 5 * 60 * 1000;
  var BUCKET_1H = 60 * 60 * 1000;
  var RANGE_OPTIONS = [
    { id: 'today', label: '今天' },
    { id: 'yesterday', label: '昨天' },
    { id: 'week', label: '7天' },
    { id: 'custom', label: '自定义' }
  ];
  /* 一键开启采样的预填（lead 裁决：仅导航 + 预填，不新增页面 / 不自动创建任务）：
     推荐 A 档与 scheduler 周期相等——每小时一次 + 历史间隔 3600s，避免"采了但不落点"。 */
  var SAMPLE_DRAFT = {
    type: 'plugin', plugin: 'monitor', method: 'monitor.sample',
    schedule: '0 * * * *', comment: '监控连续采样（每小时）',
    params: { history_points: 720, history_interval_s: 3600 }
  };
  /* 少于该点数时直接在点上标数值（G-32 §13 第 11 条：数据点少时标注比 tooltip 更直观）。 */
  var SMALL_POINTS = 12;
  var CHART_PAD = 22;
  var RESIZE_DEBOUNCE_MS = 100;
  var METRIC_LABEL = { cpu: 'CPU', memory: '内存', disk: '磁盘' };
  var S = { box: null, gen: 0, mode: '', sort: 'cpu', C: null, cardsReady: null,
    procs: null, procErr: '', refresh: null, src: null, tsEl: null, notice: null, pluginSource: '',
    cards: null, panels: null, warn: null, procBody: null, sortCpu: null, sortMem: null, gear: null,
    /* 历史时间范围：mode + 自定义两端（YYYY-MM-DD）。切换只重算数据、复用 canvas。 */
    range: 'today', rangeFrom: '', rangeTo: '', rangeBtns: [], rangeCustom: null,
    lastHistory: null, rangeNote: null, rangePanel: null, lastCores: null };
  /* 图表注册表（模块级，唯一真源）：charts 里的实例即 window.__koreMonitorChart.count()；
     chartPanelEl 是持久面板节点，刷新时复用同一个 canvas，不重建 DOM；
     resize 只在有实例时绑定一个监听（100ms 防抖），实例清零即解绑。 */
  var charts = [];
  var chartPanelEl = null;
  var legendTextEl = null;
  var resizeBound = false;
  var resizeTimer = 0;
  /* 读数面板的「点外部收起」监听全模块只绑一次。 */
  var tipOutsideBound = false;

  /* 本视图样式随模块注入（不修改 style.css）：卡片网格复用 .monitor-*，表格独立命名。 */
  var CSS = [
    '.mon-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px}',
    '.mon-h2{margin:0;font-size:20px;font-weight:600}',
    '.mon-ts{font-size:12px;color:var(--kore-text-3);font-variant-numeric:tabular-nums}',
    '.mon-head .btn{margin-left:auto;min-height:44px}',
    '.mon-head .btn + .btn{margin-left:0}',
    '.mon-notice{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--kore-text-3)}',
    '.mon-notice:empty{display:none}',
    '.mon-fail{color:var(--kore-danger)}',
    '.mon-panels{display:flex;flex-direction:column;gap:16px}',
    '.mon-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}',
    '.mon-table{width:100%;min-width:520px;border-collapse:collapse;font-size:13px}',
    '.mon-table th{text-align:left;padding:8px 12px;font-weight:400;font-size:12px;color:var(--kore-text-2);border-bottom:1px solid var(--kore-border-2);white-space:nowrap}',
    '.mon-table td{padding:10px 12px;border-top:1px solid var(--kore-border-2);white-space:nowrap}',
    '.mon-table tbody tr:first-child td{border-top:0}',
    '.mon-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
    '.mon-barcell{display:flex;align-items:center;gap:8px;min-width:150px}',
    '.mon-bar{position:relative;flex:1;height:6px;min-width:90px;background:var(--kore-bg-0);border-radius:3px;overflow:hidden}',
    '.mon-bar-fill{height:100%;background:var(--kore-success)}',
    '.mon-bar-warn{background:var(--kore-warning)}',
    '.mon-bar-fail{background:var(--kore-danger)}',
    '.mon-pct{font-size:12px;color:var(--kore-text-2);font-variant-numeric:tabular-nums}',
    '.mon-temp{display:flex;flex-wrap:wrap;gap:8px;padding:12px 16px}',
    '.mon-proc-head{display:flex;gap:8px}',
    '.mon-sort{min-height:44px;padding:0 12px;font-size:12px}',
    '.mon-sort[aria-pressed="true"]{border-color:var(--kore-info);color:var(--kore-text-1)}',
    '.mon-proc-meta{padding:8px 12px;border-top:1px solid var(--kore-border-2);font-size:12px;color:var(--kore-text-3)}',
    '.mon-chart-body{padding:8px 16px 12px}',
    /* 时间范围控件：四个按钮 + 自定义两个日期框，触摸目标 ≥44px（裁决41）。 */
    '.mon-range{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:6px 0 2px}',
    '.mon-range-btn{min-height:44px;padding:0 12px;font-size:12px}',
    '.mon-range-btn[aria-pressed="true"]{border-color:var(--kore-info);color:var(--kore-text-1)}',
    '.mon-range-custom{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--kore-text-2)}',
    '.mon-range-custom input{min-height:44px;padding:0 8px;font-size:12px;max-width:150px}',
    '.mon-range-note{font-size:12px;color:var(--kore-text-3);padding:2px 0 6px}',
    '.mon-chart-box{position:relative;display:block;padding-top:6px}',
    '.mon-chart{display:block;width:100%;height:132px;touch-action:pan-y}',
    '.mon-chart:focus-visible{outline:2px solid var(--kore-info);outline-offset:2px}',
    /* 读数面板（tooltip）：hover / tap 显示该 x 位置的时间与数值，pointer-events:none 不挡手势 */
    '.mon-tip{position:absolute;z-index:2;min-width:88px;padding:6px 8px;border-radius:6px;border:1px solid var(--kore-border-2);background:var(--kore-bg-1);box-shadow:0 4px 14px rgba(0,0,0,.28);font-size:12px;line-height:1.5;color:var(--kore-text-1);pointer-events:none;font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.mon-tip[hidden]{display:none}',
    '.mon-tip-time{color:var(--kore-text-3);font-size:11px}',
    '.mon-tip-row{display:flex;align-items:center;gap:6px}',
    '.mon-tip-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none}',
    '.mon-tip-val{color:var(--kore-text-1)}',
    '.mon-mini{padding:10px 16px 4px}',
    '.mon-mini-head{display:flex;align-items:baseline;gap:8px;font-size:13px;color:var(--kore-text-2)}',
    '.mon-mini-val{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--kore-text-1)}',
    '.mon-all{display:inline-block;min-height:44px;line-height:44px;padding:0 4px;color:var(--kore-info)}',
    '.mon-lock{margin-left:4px;font-size:11px;color:var(--kore-text-3)}',
    '.mon-empty-state{padding:0 16px 12px}',
    '@media (max-width:640px){.mon-chart{height:96px}.mon-mini{padding:8px 12px 2px}}',
    '.mon-legend{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;font-size:12px;color:var(--kore-text-2);padding-top:8px}',
    '.mon-legend i{display:inline-block;width:10px;height:3px;margin-right:6px;vertical-align:middle;border-radius:2px}',
    '.mon-swatch-cpu{background:var(--kore-info)}',
    '.mon-swatch-mem{background:var(--kore-success)}',
    '.mon-swatch-load{background:var(--kore-text-3)}',
    '.mon-swatch-disk{background:var(--kore-warning)}',
    '.mon-legend-note{color:var(--kore-text-3)}',
    '.mon-alert-body{padding:8px 16px 12px;display:flex;flex-direction:column;gap:8px}',
    '.mon-alert{padding:10px 12px;border-left:3px solid var(--kore-warning);background:var(--kore-bg-0);border-radius:4px}',
    '.mon-alert-critical{border-left-color:var(--kore-danger)}',
    '.mon-alert-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.mon-alert-val{margin-left:auto;font-size:13px;font-variant-numeric:tabular-nums}',
    '.mon-alert-hint{margin:6px 0 0;font-size:12px;line-height:1.6;color:var(--kore-text-2)}',
    /* 告警工作流（通道 / 规则 / 事件 / 留存）：四块面板共用同一套表单与表格骨架。 */
    '.mon-wf-body{padding:10px 16px 14px;display:flex;flex-direction:column;gap:12px}',
    '.mon-wf-note{margin:0;font-size:12px;line-height:1.6;color:var(--kore-text-3)}',
    '.mon-wf-row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 12px}',
    '.mon-wf-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--kore-text-2);min-width:104px}',
    '.mon-wf-field > span{white-space:nowrap}',
    '.mon-wf-field input,.mon-wf-field select{min-height:44px;padding:0 10px;font-size:13px;box-sizing:border-box}',
    '.mon-wf-field input[type="checkbox"]{min-height:0;width:20px;height:20px}',
    '.mon-wf-actions{display:flex;flex-wrap:wrap;gap:8px}',
    '.mon-wf-actions .btn{min-height:44px}',
    '.mon-wf-table{width:100%;min-width:640px;border-collapse:collapse;font-size:13px}',
    '.mon-wf-table th{text-align:left;padding:8px 10px;font-weight:400;font-size:12px;color:var(--kore-text-2);border-bottom:1px solid var(--kore-border-2);white-space:nowrap}',
    '.mon-wf-table td{padding:8px 10px;border-top:1px solid var(--kore-border-2);vertical-align:middle}',
    '.mon-wf-table tbody tr:first-child td{border-top:0}',
    '.mon-wf-table .btn{min-height:44px;padding:0 12px;font-size:12px}',
    '.mon-wf-tag{display:inline-block;padding:2px 8px;border-radius:10px;font-size:11px;border:1px solid var(--kore-border-2)}',
    '.mon-wf-tag.on{border-color:var(--kore-success);color:var(--kore-success)}',
    '.mon-wf-tag.off{color:var(--kore-text-3)}',
    '.mon-wf-tag.warn{border-color:var(--kore-warning);color:var(--kore-warning)}',
    '.mon-wf-tag.fail{border-color:var(--kore-danger);color:var(--kore-danger)}',
    '.mon-wf-tag.ok{border-color:var(--kore-success);color:var(--kore-success)}',
    '.mon-wf-msg{margin:0;font-size:12px;line-height:1.6;border-radius:4px;padding:8px 10px;background:var(--kore-bg-0)}',
    '.mon-wf-msg.err{color:var(--kore-danger);border-left:3px solid var(--kore-danger)}',
    '.mon-wf-msg.ok{color:var(--kore-success);border-left:3px solid var(--kore-success)}',
    '.mon-wf-msg:empty{display:none}',
    '@media (max-width:640px){.mon-wf-field{min-width:0;flex:1 1 46%}.mon-wf-field input,.mon-wf-field select{width:100%}}'
  ].join('\n');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function add(parent, child) { parent.appendChild(child); return child; }
  function on(node, fn) { node.addEventListener('click', fn); return node; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function stale(gen) { return gen !== S.gen || !S.box; }

  function cookie(name) {
    var parts = document.cookie ? document.cookie.split(';') : [], i, kv;
    for (i = 0; i < parts.length; i++) {
      kv = parts[i].trim();
      if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    }
    return '';
  }

  /* invoke：POST /api/v1/invoke/monitor/monitor.<method>；错误带 code/status 供降级判定。 */
  function invoke(method, params) {
    var token = cookie('kore_csrf');
    if (!token) return Promise.reject(new Error('缺少 CSRF 令牌，请刷新页面或重新登录'));
    return fetch(API + method, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token },
      body: JSON.stringify(params || {})
    }).then(function (res) {
      return res.text().then(function (raw) {
        var data = {};
        if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (!res.ok) {
          var err = new Error((data.code ? data.code + '：' : '') + (data.message || ('HTTP ' + res.status)));
          err.code = data.code || ''; err.status = res.status; throw err;
        }
        return data;
      });
    });
  }

  /* 阈值告警桥接（ADR-0054）：monitor.system 返回的 alerts[] 只在本函数里按
     「用户手动刷新/首次进入」的事件驱动写一条站内告警（POST /api/v1/alerts，
     system:admin + X-Kore-CSRF 双提交），内核 recordAlertView 统一落库并按
     「来源 + 级别」派发到用户显式启用的通知通道。
     纪律：无定时器（触发点只在 loadAll 的 manual invoke 回调）、无新外发目标、
     无遥测（detail 只有指标/阈值/处置建议）、凭据不落前端日志（只用页面可读 CSRF cookie），
     5 分钟同 title+source 由持久层合并，不会刷库。
     任何失败只静默（告警是旁路，不能破坏监控页渲染），不向用户伪造成功。 */
  function bridgeAlerts(alerts) {
    if (!Array.isArray(alerts) || !alerts.length) return;
    var token = cookie('kore_csrf');
    if (!token) return;
    alerts.forEach(function (a) {
      if (!a || typeof a !== 'object') return;
      var severity = a.level === 'critical' || a.level === 'warning' ? a.level : '';
      if (!severity) return;
      var metric = a.metric ? String(a.metric).slice(0, 40) : 'resource';
      var label = METRIC_LABEL[metric] || metric;
      var current = num(a.current) === null ? '-' : a.current.toFixed(2);
      var threshold = num(a.threshold) === null ? '-' : a.threshold;
      var title = (label + ' 使用率超过阈值（' + current + '% / ' + threshold + '%）').slice(0, 200);
      var detail = ('来源：monitor 插件阈值告警；指标：' + label + '；当前 ' + current +
        '%，阈值 ' + threshold + '%；' + (a.hint || '')).slice(0, 512);
      fetch(ALERTS_API, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token },
        body: JSON.stringify({ severity: severity, source: 'resource', title: title, detail: detail })
      }).catch(function () { /* 告警旁路失败不打断监控页 */ });
    });
  }

  function getJSON(url) {
    return fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) {
        return res.text().then(function (raw) {
          var data = null;
          if (raw) { try { data = JSON.parse(raw); } catch (e) { data = null; } }
          return { ok: res.ok, status: res.status, data: data };
        });
      });
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = el('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function chip(toneName, text) {
    var c = el('span', 'chip chip-' + toneName), dot = el('span', 'dot');
    if (toneName === 'ok' || toneName === 'warn' || toneName === 'fail') dot.classList.add(toneName);
    add(c, dot); add(c, el('span', null, text));
    return c;
  }

  /* 渲染构件按需注入：同一会话只插一次，失败给出可重试错误而不是白屏。 */
  function ensureCards() {
    if (window.KoreMonitorCards) { S.C = window.KoreMonitorCards; return Promise.resolve(S.C); }
    if (S.cardsReady) return S.cardsReady;
    S.cardsReady = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = CARDS_URL; s.defer = true;
      s.onload = function () {
        if (window.KoreMonitorCards) { S.C = window.KoreMonitorCards; resolve(S.C); return; }
        S.cardsReady = null;
        reject(new Error('monitor-cards.js 未导出 KoreMonitorCards'));
      };
      s.onerror = function () { S.cardsReady = null; reject(new Error('monitor-cards.js 加载失败')); };
      document.head.appendChild(s);
    });
    return S.cardsReady;
  }

  function setSource() {
    if (!S.src) return;
    S.src.textContent = '';
    if (S.mode !== 'plugin') {
      S.src.appendChild(chip('na', '数据来源：内核基础指标'));
      return;
    }
    // 真实来源从插件结果体读：Linux 报 /proc；macOS 报 sysctl/ps；Windows 报 PowerShell/WMI。
    var source = S.pluginSource || '';
    var label = source === 'sysctl/ps' ? 'macOS 系统命令'
      : source === 'powershell/wmi' ? 'Windows 系统信息'
        : source === 'proc' ? 'Linux 系统文件' : 'monitor 插件';
    S.src.appendChild(chip('ok', '数据来源：monitor 插件 · ' + label));
  }

  function notice(lines, fail) {
    if (!S.notice) return;
    S.notice.textContent = '';
    S.notice.classList.toggle('mon-fail', !!fail);
    (lines || []).forEach(function (line) { add(S.notice, line); });
  }

  function stamp() {
    if (S.tsEl) S.tsEl.textContent = '最后更新 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
  }

  function setBusy(busy) {
    if (!S.refresh) return;
    S.refresh.disabled = busy;
    S.refresh.textContent = busy ? '刷新中…' : '刷新';
    if (S.gear) S.gear.disabled = busy;
  }

  /* 阈值唯一真源：monitor 插件的 config.get（config.json > 环境变量 > 代码默认值）。
     插件未装 / 读不到时保留上一次成功的值（初次即 DEFAULT_THRESHOLDS），继续渲染不白屏。
     values 里三个键分别是 cpu_threshold / memory_threshold / disk_threshold（0..100）。 */
  function loadThresholds() {
    return invoke('config.get', {}).then(function (d) {
      var values = (d && d.values) || {};
      var map = { cpu_percent: values.cpu_threshold, memory_percent: values.memory_threshold,
        disk_percent: values.disk_threshold };
      var next = {};
      for (var key in map) {
        if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
        var v = num(map[key]);
        if (v !== null && v >= 0 && v <= 100) next[key] = v;
      }
      if (Object.keys(next).length === 3) THRESHOLDS = next;
      return THRESHOLDS;
    }, function () { return THRESHOLDS; });
  }

  /* 设置入口复用内核通用配置面板（KoreShell.openConfig → config-panel.js 的 schema 表单），
     监控页只挂一个齿轮按钮，不重复实现表单控件；保存成功后立即重读阈值并刷新本页。 */
  function openConfig() {
    if (!S.box) return;
    if (!window.KoreShell || typeof window.KoreShell.openConfig !== 'function') {
      notice([el('span', 'mon-degraded', '设置面板未加载，请刷新页面后重试')], true);
      return;
    }
    window.KoreShell.openConfig(S.box, 'monitor', {
      title: '监控阈值设置',
      onSaved: function () { loadThresholds().then(function () { loadAll(); }); }
    });
  }

  /* 温度单独走 monitor.temperature：system 结果不含 thermal zone。 */
  function loadTemperature(host) {
    var gen = S.gen;
    invoke('temperature', {}).then(function (d) {
      if (stale(gen) || S.mode !== 'plugin') return;
      S.C.tempContent(host, d);
    }, function () {
      if (stale(gen) || S.mode !== 'plugin') return;
      host.textContent = '';
      add(host, el('span', 'muted', '温度读取失败（monitor.temperature）'));
    });
  }

  function paintSort() {
    if (!S.sortCpu || !S.sortMem) return;
    S.sortCpu.setAttribute('aria-pressed', S.sort === 'cpu' ? 'true' : 'false');
    S.sortMem.setAttribute('aria-pressed', S.sort === 'mem' ? 'true' : 'false');
  }

  function setSort(sort) {
    if (S.sort === sort) return;
    S.sort = sort; paintSort(); loadProcs();
  }

  function loadProcs() {
    if (S.mode !== 'plugin' || !S.box || !S.C) return;
    var gen = S.gen;
    S.procs = null; S.procErr = '';
    S.C.procTable(S.procBody, S.procs, S.procErr, { allHref: '#/process' });
    invoke('processes', { limit: 10, sort: S.sort }).then(function (d) {
      if (stale(gen) || S.mode !== 'plugin') return;
      S.procs = d || {};
      S.C.procTable(S.procBody, S.procs, '', { allHref: '#/process' });
    }, function (err) {
      if (stale(gen) || S.mode !== 'plugin') return;
      S.procs = null; S.procErr = err.message || '未知错误';
      S.C.procTable(S.procBody, S.procs, S.procErr, { allHref: '#/process' });
    });
  }

  /* ---------- 历史时间范围：窗口 + ts 分桶（纯函数，可 Node 断言） ----------
     数据仍是后端列式 history；分桶只做筛选 + 取末值，不改原始采样点语义。
     桶数硬上限 720（与后端容量一致），超出按跨度自动放大 bucketMs 再分桶。 */

  /* 本地日期起点（00:00:00.000）。自定义端点 YYYY-MM-DD 按本地时区解释（用户看到的是本地日历）。 */
  function dayStart(ms) {
    var d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  function parseDateInput(text) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text || ''))) return null;
    var parts = String(text).split('-');
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 0, 0, 0, 0);
    return isNaN(d.getTime()) ? null : d.getTime();
  }

  /* rangeWindow 返回 [start,end]（闭区间）。今天=今日 00:00 → 现在；昨天=前一日全天；
     7天=最近 7×24h → 现在；自定义=from 00:00 → to 次日 00:00（含结束日全天）。
     now 可注入，便于纯函数断言（不引入定时器）。 */
  function rangeWindow(range, from, to, now) {
    var t = typeof now === 'number' ? now : Date.now();
    var today = dayStart(t);
    if (range === 'yesterday') return [today - DAY_MS, today];
    if (range === 'week') return [t - 7 * DAY_MS, t];
    if (range === 'custom') {
      var a = parseDateInput(from), b = parseDateInput(to);
      if (a === null || b === null) return null;
      if (b < a) { var swap = a; a = b; b = swap; }
      return [a, b + DAY_MS];
    }
    return [today, t]; // today（默认）
  }

  /* bucketHistory：按窗口筛选原始点，按 bucketMs 分桶，每桶取末值（时间戳用桶首，
     让 X 轴落在时间刻度上）。返回 {ts, columns, rawCount, bucketMs, start, end}，
     columns 是 { cpu_percent: [], memory_percent: [], load1: [], disk_percent: [] }。
     上限 720 桶：桶数会超时把 bucketMs 放大到 ceil(span/720)，不丢末值语义。 */
  function bucketHistory(history, range, from, to, now) {
    var win = rangeWindow(range, from, to, now);
    var ts = Array.isArray(history && history.timestamps) ? history.timestamps : [];
    var empty = { ts: [], columns: {}, rawCount: 0, bucketMs: 0, start: win ? win[0] : 0, end: win ? win[1] : 0 };
    SERIES.forEach(function (s) { empty.columns[s.key] = []; });
    if (!win) return empty;

    var inWindow = [];
    for (var i = 0; i < ts.length; i++) {
      var t = num(ts[i]);
      if (t !== null && t >= win[0] && t <= win[1]) inWindow.push(i);
    }
    empty.rawCount = inWindow.length;
    if (!inWindow.length) return empty;

    var span = Math.max(1, win[1] - win[0]);
    var bucketMs = range === 'yesterday' || range === 'today' ? BUCKET_5MIN : BUCKET_1H;
    if (range === 'custom') bucketMs = Math.max(60 * 1000, Math.ceil(span / MAX_BUCKETS / 60000) * 60000);
    if (Math.ceil(span / bucketMs) > MAX_BUCKETS) bucketMs = Math.ceil(span / MAX_BUCKETS);
    empty.bucketMs = bucketMs;

    var lastByBucket = {}; // bucketStart → 原始下标（该桶内最后一个点）
    inWindow.forEach(function (idx) {
      var key = Math.floor(num(ts[idx]) / bucketMs) * bucketMs;
      lastByBucket[key] = idx; // ts 单调递增，后写覆盖即末值
    });
    var keys = Object.keys(lastByBucket).map(Number).sort(function (a, b) { return a - b; });
    keys.forEach(function (key) {
      var idx = lastByBucket[key];
      empty.ts.push(key);
      SERIES.forEach(function (s) {
        var col = Array.isArray(history[s.key]) ? history[s.key] : [];
        empty.columns[s.key].push(num(col[idx]) === null ? 0 : col[idx]);
      });
    });
    return empty;
  }

  /* 空态下一步：仅导航 + 预填，不自动建任务、不新增页面。
     draft 存 sessionStorage（纯前端态，不碰运行态文件 G-29/G-31），tasks.js 的 render 消费一次即删；
     tasks.js 缺席时回退 hash 导航，绝不写假成功。 */
  function goEnableSampling() {
    try {
      if (window.sessionStorage) {
        window.sessionStorage.setItem('kore:task-draft:v1', JSON.stringify(SAMPLE_DRAFT));
      }
    } catch (e) { /* 隐私模式下存储不可用：仍导航，用户可手工填 */ }
    if (window.KoreShell && typeof window.KoreShell.navigate === 'function') window.KoreShell.navigate('tasks');
    else window.location.hash = '#/tasks';
  }

  /* ---------- 自研 Canvas 时序曲线（零图表库 / 零动画 / 有 hover+tap 读数面板） ----------
     数据契约：monitor.system.history 是**列式数组**——history.timestamps（ms，单调递增）
     与 history.cpu_percent / history.memory_percent / history.load1 等长；
     cpu/memory 为 0–100 的百分比，load1 是核归一负载（>100 也合法，纵轴按核数放大）。
     前端只保最近 MAX_POINTS 点（尾部截断）；点数超过可视宽度像素数时用 LTTB 抽样，
     单帧绘制点数 ≤ min(可视宽度, 1000)。后端预聚合待办：当前 60s 一点时 1000 点约 16.7 小时窗口。
     布局（量尺寸 / 取主题色 / 铺网格）只在创建与 resize 防抖后做；刷新只重绘数据层。 */

  /* LTTB（Largest Triangle Three Buckets）：纯函数、无 DOM 依赖。
     入参 xs/ys 等长且按 x 递增，target 为目标点数；返回保留点的下标数组，
     首点与尾点必然保留（曲线两端不会被抽样吃掉）。 */
  function lttbSample(xs, ys, target) {
    var n = ys.length, out = [], every, a = 0, i, j;
    if (n === 0 || target <= 0) return out;
    if (target >= n || target < 3) {
      for (i = 0; i < n; i++) out.push(i);
      return out;
    }
    every = (n - 2) / (target - 2);
    out.push(0);
    for (i = 0; i < target - 2; i++) {
      var c0 = Math.floor(i * every) + 1;
      var c1 = Math.max(c0 + 1, Math.min(Math.floor((i + 1) * every) + 1, n - 1));
      var n0 = Math.floor((i + 1) * every) + 1;
      var n1 = Math.max(n0 + 1, Math.min(Math.floor((i + 2) * every) + 1, n));
      var ax = 0, ay = 0, cnt = n1 - n0, best = -1, pick = c0;
      for (j = n0; j < n1; j++) { ax += xs[j]; ay += ys[j]; }
      if (cnt > 0) { ax /= cnt; ay /= cnt; } else { ax = xs[n - 1]; ay = ys[n - 1]; }
      for (j = c0; j < c1; j++) {
        var area = Math.abs((xs[a] - ax) * (ys[j] - ys[a]) - (xs[a] - xs[j]) * (ay - ys[a]));
        if (area > best) { best = area; pick = j; }
      }
      out.push(pick);
      a = pick;
    }
    out.push(n - 1);
    return out;
  }

  function cssVar(cs, name, fallback) {
    var v = cs && cs.getPropertyValue ? cs.getPropertyValue(name) : '';
    v = v && v.trim();
    return v || fallback;
  }

  /* 布局：量一次 CSS 尺寸，按 devicePixelRatio 放大像素缓冲（CSS 尺寸与像素尺寸分离），
     把静态网格预渲染到离屏 canvas。只在创建与 resize 防抖后调用，刷新路径不量布局。 */
  function layoutChart(c) {
    if (!c.canvas) return;
    var rect = c.canvas.getBoundingClientRect();
    var w = Math.round(rect.width) || c.canvas.clientWidth || c.box.clientWidth || 320;
    var h = Math.round(rect.height) || 132;
    if (w < 40) w = 40;
    if (h < 40) h = 40;
    var dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    if (w === c.w && h === c.h && dpr === c.dpr && c.grid) return;
    c.w = w; c.h = h; c.dpr = dpr;
    c.canvas.width = Math.round(w * dpr);
    c.canvas.height = Math.round(h * dpr);
    var cs = window.getComputedStyle(c.canvas);
    c.ink = cssVar(cs, c.series.ink, '#4c8dff');
    c.gridInk = cssVar(cs, '--kore-border-2', 'rgba(148,163,184,.35)');
    c.refInk = cssVar(cs, '--kore-danger', '#e5484d');
    c.crossInk = cssVar(cs, '--kore-text-3', 'rgba(148,163,184,.75)');
    c.grid = document.createElement('canvas');
    c.grid.width = c.canvas.width;
    c.grid.height = c.canvas.height;
    var g = c.grid.getContext('2d');
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.strokeStyle = c.gridInk;
      g.lineWidth = 1;
      var plot = Math.max(10, h - 2 * CHART_PAD), i, y;
      for (i = 0; i <= 2; i++) {
        y = Math.round(h - CHART_PAD - plot * (i / 2)) + 0.5;
        g.beginPath(); g.moveTo(CHART_PAD, y); g.lineTo(w - CHART_PAD, y); g.stroke();
      }
    }
    scheduleChart(c);
  }

  /* 坐标轴刻度数值：Y 轴带单位缩写（% / M / k），负载类无单位给纯数字。 */
  function axisFmt(v, unit) {
    var s = Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k'
      : (Math.abs(v) >= 10 ? Math.round(v).toString() : v.toFixed(1));
    var u = (unit || '').trim();
    return s + (u ? u.charAt(0) : '');
  }

  /* 坐标轴刻度（用户反馈"图表没有下标"）：Y 轴数值+单位贴三条网格线，X 轴时间刻度在图底。
     画在数据层（依赖 c.max / c.xs），窄屏抽稀 X 刻度防重叠；刻度落在 CHART_PAD 留白内，不压折线。 */
  function drawAxes(c, g) {
    var plot = Math.max(10, c.h - 2 * CHART_PAD), i, val, ty, n;
    g.font = '10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = c.crossInk;
    for (i = 0; i <= 2; i++) {
      val = c.max * (i / 2);
      ty = Math.round(c.h - CHART_PAD - plot * (i / 2));
      g.fillText(axisFmt(val, c.series.unit), 2, ty);
    }
    n = c.xs.length;
    if (n < 2) return;
    g.textBaseline = 'bottom';
    var ticks = c.w < 360 ? 2 : (c.w < 640 ? 3 : 4), frac, idx, tx, t;
    for (i = 0; i < ticks; i++) {
      frac = ticks === 1 ? 0 : i / (ticks - 1);
      idx = Math.round(frac * (n - 1));
      tx = CHART_PAD + (c.w - 2 * CHART_PAD) * frac;
      g.textAlign = i === 0 ? 'left' : (i === ticks - 1 ? 'right' : 'center');
      t = clockText(c.xs[idx]);
      g.fillText(t ? t.slice(0, 5) : '—', tx, c.h - 2);
    }
  }

  /* 数据层重绘：clearRect + 贴离屏网格 + 画一条折线。不新建任何 DOM / canvas。 */
  function drawChart(c) {
    c.raf = 0;
    var g = c.ctx;
    if (!g || !c.w || !c.h) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.canvas.width, c.canvas.height);
    if (c.grid) g.drawImage(c.grid, 0, 0);
    g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    drawAxes(c, g);
    var n = c.ys.length, plot = Math.max(10, c.h - 2 * CHART_PAD), i, idx;
    if (c.ref !== null && c.ref > 0) {
      var ty = Math.round(c.h - CHART_PAD - plot * Math.min(1, c.ref / c.max)) + 0.5;
      g.strokeStyle = c.refInk;
      g.lineWidth = 1;
      g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(CHART_PAD, ty); g.lineTo(c.w - CHART_PAD, ty); g.stroke();
      g.setLineDash([]);
    }
    if (n < 2) return;
    /* 目标点数 = 可视宽度像素数，硬上限 MAX_POINTS；超出才抽样。 */
    var target = Math.min(MAX_POINTS, Math.max(2, Math.round(c.w)));
    var picks = n > target ? lttbSample(c.xs, c.ys, target) : null;
    g.strokeStyle = c.ink;
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    for (i = 0; i < (picks ? picks.length : n); i++) {
      idx = picks ? picks[i] : i;
      var x = CHART_PAD + (c.w - 2 * CHART_PAD) * idx / Math.max(1, n - 1);
      var y = c.h - CHART_PAD - plot * Math.max(0, Math.min(c.max, c.ys[idx])) / c.max;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
    /* 少点图直接把数值标在点上：不用悬停也能读出每个点（G-32 §13 第 11 条）。 */
    if (!picks && n > 0 && n <= SMALL_POINTS) {
      g.font = '10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      g.fillStyle = c.ink;
      for (i = 0; i < n; i++) {
        var lx = CHART_PAD + (c.w - 2 * CHART_PAD) * i / Math.max(1, n - 1);
        var ly = c.h - CHART_PAD - plot * Math.max(0, Math.min(c.max, c.ys[i])) / c.max;
        g.fillText(c.ys[i].toFixed(1) + (c.series.unit || ''), lx, Math.max(8, ly - 4));
      }
    }
    /* 悬停 / 点按读数：竖向准线 + 命中点实心圆；数值面板由 showTipAt 同步更新。 */
    if (c.hover !== null && c.hover >= 0 && c.hover < n) {
      var hx = CHART_PAD + (c.w - 2 * CHART_PAD) * c.hover / Math.max(1, n - 1);
      var hy = c.h - CHART_PAD - plot * Math.max(0, Math.min(c.max, c.ys[c.hover])) / c.max;
      g.strokeStyle = c.crossInk;
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(hx, CHART_PAD); g.lineTo(hx, c.h - CHART_PAD); g.stroke();
      g.setLineDash([]);
      g.fillStyle = c.ink;
      g.beginPath(); g.arc(hx, hy, 3.2, 0, Math.PI * 2); g.fill();
    }
  }

  /* 单帧调度：同一实例同时最多一个待绘制帧，避免刷新连点时堆帧。 */
  function scheduleChart(c) {
    if (c.raf) return;
    if (!window.requestAnimationFrame) { drawChart(c); return; }
    c.raf = window.requestAnimationFrame(function () { drawChart(c); });
  }

  /* 时间戳 → HH:MM:SS；非数字回退空串，避免面板出现 "NaN"。 */
  function clockText(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    function p2(v) { return v < 10 ? '0' + v : String(v); }
    return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
  }

  /* 指针 x → 最近数据点下标（按绘制区映射，边界夹取）。 */
  function indexAt(c, clientX) {
    var n = c.ys.length;
    if (!n) return -1;
    var rect = c.canvas.getBoundingClientRect();
    var plot = Math.max(1, c.w - 2 * CHART_PAD);
    var t = (clientX - rect.left - CHART_PAD) / plot;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    return Math.round(t * (n - 1));
  }

  /* 显示读数面板：时间 + 系列名 + 数值 + 单位（单位来自 SERIES，如 %）。 */
  function showTipAt(c, idx, clientX) {
    if (!c.tip || idx < 0 || idx >= c.ys.length) return;
    c.hover = idx;
    var v = c.ys[idx];
    c.tipTime.textContent = clockText(c.xs[idx]);
    c.tipVal.textContent = v.toFixed(1) + (c.series.unit || '');
    c.tip.hidden = false;
    var plot = Math.max(10, c.h - 2 * CHART_PAD);
    var py = c.h - CHART_PAD - plot * Math.max(0, Math.min(c.max, v)) / c.max;
    var bw = c.box.clientWidth || c.w, tw = c.tip.offsetWidth || 96, th = c.tip.offsetHeight || 34;
    var x = clientX - c.canvas.getBoundingClientRect().left;
    var left = x + 14;
    if (left + tw > bw) left = Math.max(0, x - tw - 14);
    c.tip.style.left = Math.round(left) + 'px';
    c.tip.style.top = Math.round(Math.max(0, Math.min(c.h - th, py - th - 8))) + 'px';
    scheduleChart(c);
  }

  function hideTip(c) {
    c.pinned = false;
    c.hover = null;
    if (c.tip) c.tip.hidden = true;
    scheduleChart(c);
  }

  /* pointermove = 鼠标悬停；pointerdown = 手机 tap（tap 后钉住，点别处才收起）。 */
  function tipMove(c, ev, pin) {
    if (!c.ys.length) return;
    if (pin) c.pinned = true;
    showTipAt(c, indexAt(c, ev.clientX), ev.clientX);
  }

  /* 点在图表外 → 收起所有钉住的面板（每实例不各绑一份，模块级唯一监听）。 */
  function onOutsidePointer(ev) {
    for (var i = 0; i < charts.length; i++) {
      if (charts[i].canvas !== ev.target && charts[i].pinned) hideTip(charts[i]);
    }
  }

  function bindTip(c) {
    if (!c.tip || !c.canvas) return;
    c.canvas.addEventListener('pointermove', function (ev) { tipMove(c, ev, false); });
    c.canvas.addEventListener('pointerdown', function (ev) { tipMove(c, ev, true); });
    c.canvas.addEventListener('pointerleave', function () { if (!c.pinned) hideTip(c); });
    c.canvas.addEventListener('pointercancel', function () { if (!c.pinned) hideTip(c); });
    c.canvas.addEventListener('blur', function () { hideTip(c); });
    c.canvas.addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      var n = c.ys.length;
      if (!n) return;
      ev.preventDefault();
      var idx = c.hover === null ? n - 1 : c.hover + (ev.key === 'ArrowRight' ? 1 : -1);
      idx = Math.max(0, Math.min(n - 1, idx));
      c.pinned = true;
      var rect = c.canvas.getBoundingClientRect();
      var plot = Math.max(1, c.w - 2 * CHART_PAD);
      showTipAt(c, idx, rect.left + CHART_PAD + plot * idx / Math.max(1, n - 1));
    });
    if (!tipOutsideBound) {
      document.addEventListener('pointerdown', onOutsidePointer, true);
      tipOutsideBound = true;
    }
  }

  /* 读数三条通道：图注文本、aria-label 摘要、hover/tap 读数面板（缺一不可，G-32 §13-11）。 */
  function chartSummary(c, latest, intervalS) {
    var n = c.ys.length, lo = null, hi = null, i;
    for (i = 0; i < n; i++) {
      if (lo === null || c.ys[i] < lo) lo = c.ys[i];
      if (hi === null || c.ys[i] > hi) hi = c.ys[i];
    }
    var span = lo === null ? '暂无数据'
      : lo.toFixed(1) + c.series.unit + ' ~ ' + hi.toFixed(1) + c.series.unit;
    return c.series.label + ' 历史曲线：' + n + ' 个点，区间 ' + span + '，最近 ' +
      (latest === null ? '—' : latest.toFixed(1) + c.series.unit) +
      (num(intervalS) === null ? '' : '，采样间隔 ' + intervalS + ' 秒') +
      '；悬停或点按曲线可读出该点时间与数值';
  }

  /* 刷新路径：只换数据 + 更新图注/aria，然后一帧内重绘数据层；不重建 canvas/DOM。 */
  function setChartData(c, ts, values, cores, intervalS) {
    if (!c.w) layoutChart(c);
    var n = Math.min(ts.length, values.length);
    var start = Math.max(0, n - MAX_POINTS);
    var xs = [], ys = [], i, v;
    for (i = start; i < n; i++) {
      v = num(values[i]);
      if (v === null) continue;
      xs.push(num(ts[i]) === null ? i : num(ts[i]));
      ys.push(v);
    }
    c.xs = xs; c.ys = ys;
    var latest = ys.length ? ys[ys.length - 1] : null;
    c.ref = c.series.thr === 'cores' ? (num(cores) || null) : THRESHOLDS[c.series.thr];
    c.max = c.series.pct ? 100
      : Math.max(1, (num(cores) || 1) * 1.5, latest === null ? 0 : latest * 1.2);
    c.valEl.textContent = latest === null ? '—' : latest.toFixed(1) + c.series.unit;
    c.noteEl.textContent = c.ref === null ? ''
      : (c.series.pct ? '阈值 ' + c.ref + '%' : '阈值 ' + c.ref + '（' + cores + ' 核）');
    c.canvas.setAttribute('aria-label', chartSummary(c, latest, intervalS));
    if (c.hover !== null && c.hover >= c.ys.length) {
      hideTip(c);
    } else if (c.hover !== null && c.tip && !c.tip.hidden) {
      /* 刷新时面板留在同一指针位置，只更新读数，不跳位。 */
      c.tipTime.textContent = clockText(c.xs[c.hover]);
      c.tipVal.textContent = c.ys[c.hover].toFixed(1) + (c.series.unit || '');
    }
    scheduleChart(c);
  }

  function makeChart(host, series) {
    var wrap = add(host, el('div', 'mon-mini'));
    var head = add(wrap, el('div', 'mon-mini-head'));
    add(head, el('span', null, series.label));
    var noteEl = add(head, el('span', 'muted'));
    var valEl = add(head, el('span', 'mon-mini-val', '—'));
    var box = add(wrap, el('div', 'mon-chart-box'));
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', series.label + ' 历史曲线');
    var canvas = add(box, el('canvas', 'mon-chart'));
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label', series.label + ' 历史曲线：等待数据');
    /* 读数面板：时间 + 该点数值（带单位）。appended 在 canvas 之后，不参与画布尺寸。 */
    var tip = add(box, el('div', 'mon-tip'));
    tip.hidden = true;
    var tipTime = add(tip, el('div', 'mon-tip-time'));
    var tipRow = add(tip, el('div', 'mon-tip-row'));
    var tipDot = add(tipRow, el('i', 'mon-tip-dot'));
    tipDot.style.background = 'var(' + series.ink + ')';
    add(tipRow, el('span', 'muted', series.label));
    var tipVal = add(tipRow, el('span', 'mon-tip-val', '—'));
    var inst = { series: series, wrap: wrap, box: box, canvas: canvas,
      ctx: canvas.getContext('2d'), grid: null, w: 0, h: 0, dpr: 0,
      ink: '', gridInk: '', refInk: '', crossInk: '', xs: [], ys: [], max: 1, ref: null,
      raf: 0, noteEl: noteEl, valEl: valEl,
      hover: null, pinned: false, tip: tip, tipTime: tipTime, tipVal: tipVal };
    bindTip(inst);
    charts.push(inst);
    return inst;
  }

  function buildCharts(host) {
    charts.length = 0;
    bindResize();
    SERIES.forEach(function (series) { makeChart(host, series); });
  }

  function updateCharts(bucketed, cores) {
    var ts = bucketed.ts;
    charts.forEach(function (c) {
      setChartData(c, ts, bucketed.columns[c.series.key] || [], cores, bucketed.bucketMs / 1000);
    });
  }

  function legendText(bucketed, history) {
    var iv = num(history && history.interval_s);
    var cap = num(history && history.capacity);
    return '范围 ' + S.range + '：原始 ' + bucketed.rawCount + ' 点 → 显示 ' + bucketed.ts.length +
      ' 桶（末值）· 间隔 ' + (iv === null ? '—' : iv) + 's · 后端保留 ' +
      (cap === null ? '—' : cap) + ' 点（重启接续）· 悬停/点按读数 · 无动画';
  }

  /* 范围切换：只改状态 + 重算已有数据，不重新请求。
     有数据态之间切换复用同一批 canvas/实例（G-32）；跨「有数据↔空态」时替换面板节点，
     并把新面板插回原位置——这是范围驱动的空态/恢复闭环，不是重建图表实例。 */
  function setRange(range, from, to) {
    if (range === S.range && from === S.rangeFrom && to === S.rangeTo) return;
    S.range = range; S.rangeFrom = from || ''; S.rangeTo = to || '';
    paintRangeButtons();
    if (!S.lastHistory || !S.panels) return;
    var old = S.rangePanel;
    var panel = renderHistory(S.lastHistory);
    S.rangePanel = panel;
    if (old && old !== panel && old.parentNode === S.panels) {
      S.panels.replaceChild(panel, old);
    }
  }

  function rangeHint(bucketed, history) {
    if (!bucketed.rawCount) return '该时间段没有采样点，可切换范围或开启连续采样。';
    var spanDays = (bucketed.end - bucketed.start) / DAY_MS;
    var keptDays = (num(history.capacity) || 0) * (num(history.interval_s) || 0) / DAY_MS;
    var parts = [];
    if (bucketed.ts.length < bucketed.rawCount) parts.push('密集采样已按每桶末值合并显示。');
    if (keptDays > 0 && spanDays > keptDays) parts.push('当前只保留 ' + history.capacity + ' 点（约 ' +
      keptDays.toFixed(1) + ' 天），调大历史间隔可看更久。');
    return parts.join('');
  }

  function renderHistory(history) {
    var bucketed = bucketHistory(history, S.range, S.rangeFrom, S.rangeTo, Date.now());
    var note = rangeHint(bucketed, history);
    if (bucketed.ts.length < 2) {
      /* 空态：有范围控件 + 差异化文案 + 「一键开启采样」下一步；不建 canvas、不白屏。 */
      disposeCharts();
      var p0 = S.C.panel('历史曲线', null, 'mon-chart-body');
      rangeControl(p0.body);
      S.rangeNote = add(p0.body, el('div', 'mon-range-note', note));
      var hasPoints = Array.isArray(history.timestamps) && history.timestamps.length >= 2;
      var empty = window.KoreUI.emptyBlock({
        title: hasPoints ? '这个时间段没有采样点' : '监控数据还在收集中',
        text: hasPoints
          ? (S.range === 'today' || S.range === 'yesterday'
            ? '当前保留的历史点不在这一天；可以切换范围看更早的数据，或开启每小时连续采样积累跨天曲线。'
            : '当前保留的历史点不到这段跨度；可以收窄范围，或开启每小时连续采样慢慢积累。')
          : '还差采样点才画得出曲线；手动刷新会按历史间隔追加一个点，开启连续采样后会自动积累跨天数据。',
        hint: '离线安装后，请先到「软件商店 → 插件管理」启用监控插件，再回来建采样任务；直接建任务会失败。',
        label: '一键开启连续采样',
        onClick: goEnableSampling
      });
      empty.classList.add('mon-empty-state');
      add(p0.body, empty);
      return p0;
    }
    if (!chartPanelEl) {
      chartPanelEl = S.C.panel('历史曲线', null, 'mon-chart-body');
      rangeControl(chartPanelEl.body);
      S.rangeNote = add(chartPanelEl.body, el('div', 'mon-range-note'));
      buildCharts(chartPanelEl.body);
      var legend = add(chartPanelEl.body, el('div', 'mon-legend'));
      SERIES.forEach(function (s) {
        var item = add(legend, el('span'));
        add(item, el('i', s.swatch));
        add(item, el('span', null, s.label));
      });
      legendTextEl = add(legend, el('span', 'mon-legend-note'));
    }
    S.rangeNote.textContent = note;
    updateCharts(bucketed, S.lastCores);
    if (legendTextEl) legendTextEl.textContent = legendText(bucketed, history);
    return chartPanelEl;
  }

  /* 时间范围控件构建：四个预设按钮 + 自定义两日期框。挂到当前面板 body（空态/有数据态都可见）。 */
  function rangeControl(host) {
    var row = add(host, el('div', 'mon-range'));
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', '历史曲线时间范围');
    S.rangeBtns = [];
    RANGE_OPTIONS.forEach(function (opt) {
      var btn = on(el('button', 'btn btn-ghost mon-range-btn', opt.label), function () {
        if (opt.id === 'custom') {
          setRange('custom', S.rangeFrom || new Date(Date.now() - 7 * DAY_MS).toISOString().slice(0, 10),
            S.rangeTo || new Date().toISOString().slice(0, 10));
        } else {
          setRange(opt.id, '', '');
        }
      });
      btn.type = 'button';
      S.rangeBtns.push({ id: opt.id, node: btn });
      add(row, btn);
    });
    S.rangeCustom = add(row, el('div', 'mon-range-custom'));
    var fromInput = add(S.rangeCustom, el('input', 'mon-range-from'));
    fromInput.type = 'date'; fromInput.value = S.rangeFrom;
    fromInput.setAttribute('aria-label', '开始日期');
    fromInput.addEventListener('change', function () { setRange('custom', fromInput.value, S.rangeTo); });
    add(S.rangeCustom, el('span', null, '至'));
    var toInput = add(S.rangeCustom, el('input', 'mon-range-to'));
    toInput.type = 'date'; toInput.value = S.rangeTo;
    toInput.setAttribute('aria-label', '结束日期');
    toInput.addEventListener('change', function () { setRange('custom', S.rangeFrom, toInput.value); });
    paintRangeButtons();
    return row;
  }

  function paintRangeButtons() {
    S.rangeBtns.forEach(function (item) {
      item.node.setAttribute('aria-pressed', item.id === S.range ? 'true' : 'false');
    });
  }

  /* 视图切走 / 卸载：取消待绘制帧 + 清引用 + 解绑唯一 resize 监听。幂等。 */
  function disposeCharts() {
    charts.forEach(function (c) {
      if (c.raf) {
        if (window.cancelAnimationFrame) window.cancelAnimationFrame(c.raf);
        c.raf = 0;
      }
      c.ctx = null;
      c.grid = null;
      c.xs = [];
      c.ys = [];
      c.hover = null;
      c.pinned = false;
      if (c.tip) c.tip.hidden = true;
      if (c.canvas) { c.canvas.width = 0; c.canvas.height = 0; }
    });
    charts.length = 0;
    if (tipOutsideBound) {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      tipOutsideBound = false;
    }
    chartPanelEl = null;
    legendTextEl = null;
    S.rangeNote = null;
    S.rangeBtns = [];
    S.rangeCustom = null;
    unbindResize();
  }

  /* resize：模块内唯一监听 + 100ms 防抖；实例清零时解绑（切视图不残留监听）。 */
  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      resizeTimer = 0;
      charts.forEach(layoutChart);
    }, RESIZE_DEBOUNCE_MS);
  }
  function bindResize() {
    if (resizeBound) return;
    resizeBound = true;
    window.addEventListener('resize', onResize);
  }
  function unbindResize() {
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = 0; }
    if (!resizeBound) return;
    resizeBound = false;
    window.removeEventListener('resize', onResize);
  }

  /* 历史面板：renderHistory 是唯一入口（含范围控件 / 分桶 / 空态 / 灌数），
     返回挂到 S.panels 的面板节点；刷新只换数据，不重建实例（G-32）。 */

  /* 阈值告警：alerts 由后端按本次 thresholds 计算；级别色 + 人话 + 怎么办。 */
  function alertPanel(d) {
    var alerts = Array.isArray(d.alerts) ? d.alerts : [];
    var p = S.C.panel('阈值告警', null, 'mon-alert-body');
    if (!alerts.length) {
      var ok = add(p.body, el('div', 'mon-alert-head'));
      add(ok, S.C.chip('ok', '全部正常'));
      add(ok, el('span', 'muted', 'CPU / 内存 / 磁盘均低于 ' + THRESHOLDS.cpu_percent + '% / ' +
        THRESHOLDS.memory_percent + '% / ' + THRESHOLDS.disk_percent + '%；超过阈值时这里会出现告警与处理建议'));
      return p;
    }
    /* UI 明示边界（ADR-0054 判据 6）：告知用户告警会写入站内告警中心，
       并只在用户显式启用通知通道后才向该地址出站。 */
    add(p.body, el('p', 'mon-alert-hint',
      '以下告警会记入告警中心；只有你在「设置 → 通知通道」显式启用后，才会向你配置的地址推送。'));
    alerts.forEach(function (a) {
      var critical = a.level === 'critical';
      var row = el('div', 'mon-alert' + (critical ? ' mon-alert-critical' : ''));
      var head = add(row, el('div', 'mon-alert-head'));
      add(head, S.C.chip(critical ? 'fail' : 'warn',
        (critical ? '严重' : '警告') + ' · ' + (METRIC_LABEL[a.metric] || a.metric || '指标')));
      add(head, el('span', 'mon-alert-val',
        (num(a.current) === null ? '—' : a.current.toFixed(1)) + '% / 阈值 ' +
        (num(a.threshold) === null ? '—' : a.threshold) + '%'));
      add(row, el('p', 'mon-alert-hint', a.hint ? '怎么办：' + a.hint : '超过阈值，请检查对应资源占用'));
      add(p.body, row);
    });
    return p;
  }

  /* ---------- 告警工作流：通道 / 规则 / 事件 / 留存（monitor 0.7.0） ----------
     四块面板都是「读一次 → 渲染 → 用户动作后再读一次」，不引入轮询（G-19）。
     每个写动作失败都在面板内给「怎么办」，不弹 alert、不静默吞错。
     凭据只显示 has_credential 徽标：后端从不回显，前端也不缓存用户输入。 */

  /* 通用小工具：字段容器（label + input/select）。 */
  function wfField(label, control) {
    var box = el('label', 'mon-wf-field');
    add(box, el('span', null, label));
    add(box, control);
    return box;
  }
  function wfInput(type, value, placeholder) {
    var input = el('input');
    input.type = type || 'text';
    if (value !== undefined && value !== null) input.value = String(value);
    if (placeholder) input.placeholder = placeholder;
    return input;
  }
  function wfSelect(options, value) {
    var select = el('select');
    options.forEach(function (opt) {
      var node = add(select, el('option', null, opt.label));
      node.value = opt.value;
      if (opt.value === value) node.selected = true;
    });
    return select;
  }
  function wfTag(text, tone) {
    var tag = el('span', 'mon-wf-tag' + (tone ? ' ' + tone : ''));
    tag.textContent = text;
    return tag;
  }
  /* 面板内提示条：ok / err 两种；空文本即隐藏（CSS :empty）。 */
  function wfSay(host, text, tone) {
    host.textContent = text || '';
    host.className = 'mon-wf-msg' + (tone ? ' ' + tone : '');
  }
  function wfError(err, action) {
    var message = err && err.message ? err.message : '未知错误';
    return action + '失败：' + message + '。请点「重新加载」重试；若提示状态目录未设置，请由内核启动插件后再试。';
  }

  /* ---------- 通知通道面板 ---------- */
  function channelPanel() {
    var panel = S.C.panel('通知通道', null, 'mon-wf-body');
    var body = panel.body;
    add(body, el('p', 'mon-wf-note',
      '只有你在这里配置并启用后，告警触发时才会向该地址推送一条消息；未启用时零对外连接。' +
      '地址与密钥只存本机（文件权限 0600），页面只显示脱敏后的主机名。'));

    var form = add(body, el('div', 'mon-wf-row'));
    var kind = wfSelect([
      { value: 'webhook', label: 'Webhook' },
      { value: 'email', label: '邮件（SMTP）' },
      { value: 'wecom', label: '企业微信机器人' },
      { value: 'dingtalk', label: '钉钉机器人' },
      { value: 'feishu', label: '飞书机器人' }
    ], 'webhook');
    var name = wfInput('text', '', '例如：运维群机器人');
    var url = wfInput('url', '', 'https://…');
    var host = wfInput('text', '', 'smtp.example.com');
    var port = wfInput('number', '', '465');
    var from = wfInput('email', '', 'ops@example.com');
    var to = wfInput('text', '', 'a@example.com,b@example.com');
    var secret = wfInput('password', '', '密钥/授权码（不回显）');
    add(form, wfField('类型', kind));
    add(form, wfField('名称', name));
    var urlField = add(form, wfField('Webhook 地址', url));
    var hostField = add(form, wfField('SMTP 主机', host));
    var portField = add(form, wfField('端口', port));
    var fromField = add(form, wfField('发件人', from));
    var toField = add(form, wfField('收件人', to));
    var secretField = add(form, wfField('凭据', secret));

    /* 类型切换：Webhook 类只显示地址与凭据；邮件显示 SMTP 五项。 */
    function paintForm() {
      var isEmail = kind.value === 'email';
      [urlField, secretField].forEach(function (node) { node.hidden = isEmail; });
      [hostField, portField, fromField, toField].forEach(function (node) { node.hidden = !isEmail; });
      secretField.hidden = isEmail;
    }
    kind.addEventListener('change', paintForm);
    paintForm();

    var actions = add(body, el('div', 'mon-wf-actions'));
    var saveBtn = add(actions, el('button', 'btn', '保存通道'));
    saveBtn.type = 'button';
    var msg = add(body, el('p', 'mon-wf-msg'));
    var listBox = add(body, el('div', 'mon-scroll'));
    var table = add(listBox, el('table', 'mon-wf-table'));
    var thead = add(table, el('thead'));
    var headRow = add(thead, el('tr'));
    ['名称', '类型', '地址', '状态', '凭据', '操作'].forEach(function (title) {
      add(headRow, el('th', null, title));
    });
    var tbody = add(table, el('tbody'));

    function reload() {
      invoke('notifyChannelList', {}).then(function (d) {
        var rows = Array.isArray(d && d.channels) ? d.channels : [];
        tbody.textContent = '';
        if (!rows.length) {
          var emptyRow = add(tbody, el('tr'));
          var cell = add(emptyRow, el('td'));
          cell.colSpan = 6;
          add(cell, el('p', 'mon-wf-note',
            '还没有通知通道。选一种类型、填好地址后点「保存通道」，再用「发送测试」确认能收到——收不到就先别启用。'));
          return;
        }
        rows.forEach(function (row) {
          var tr = add(tbody, el('tr'));
          add(add(tr, el('td')), el('span', null, row.name || row.id));
          add(add(tr, el('td')), el('span', 'mon-mono', row.kind));
          add(add(tr, el('td')), el('span', 'mon-mono', row.masked_url || (row.host ? row.host + ':' + row.port : '—')));
          var stateCell = add(tr, el('td'));
          add(stateCell, wfTag(row.enabled ? '已启用' : '未启用', row.enabled ? 'on' : 'off'));
          var credCell = add(tr, el('td'));
          add(credCell, wfTag(row.has_credential ? '已配置凭据' : '无凭据', row.has_credential ? 'ok' : 'off'));
          var opCell = add(tr, el('td'));
          var ops = add(opCell, el('div', 'mon-wf-actions'));
          var testBtn = add(ops, el('button', 'btn btn-ghost', '发送测试'));
          testBtn.type = 'button';
          on(testBtn, function () { testChannel(row.id, testBtn, msg); });
          var toggleBtn = add(ops, el('button', 'btn btn-ghost', row.enabled ? '停用' : '启用'));
          toggleBtn.type = 'button';
          on(toggleBtn, function () { toggleChannel(row, toggleBtn, msg, reload); });
        });
      }, function (err) {
        wfSay(msg, wfError(err, '读取通知通道'), 'err');
      });
    }

    function testChannel(id, button, say) {
      button.disabled = true;
      button.textContent = '发送中…';
      wfSay(say, '');
      invoke('notifyTest', { id: id }).then(function (d) {
        button.disabled = false; button.textContent = '发送测试';
        var delivery = (d && d.delivery) || {};
        if (delivery.sent) {
          wfSay(say, '测试消息已发出（第 ' + delivery.attempts + ' 次尝试成功）。没收到就看垃圾箱或群机器人是否被移出群。', 'ok');
          return;
        }
        var reason = delivery.reason || '未给出原因';
        wfSay(say, (delivery.skipped ? '已跳过：' : '发送失败：') + reason, delivery.skipped ? '' : 'err');
      }, function (err) {
        button.disabled = false; button.textContent = '发送测试';
        wfSay(say, wfError(err, '发送测试'), 'err');
      });
    }

    function toggleChannel(row, button, say, after) {
      button.disabled = true;
      invoke('notifyChannelSet', { id: row.id, enabled: !row.enabled }).then(function () {
        after();
      }, function (err) {
        button.disabled = false;
        wfSay(say, wfError(err, row.enabled ? '停用通道' : '启用通道'), 'err');
      });
    }

    on(saveBtn, function () {
      var isEmail = kind.value === 'email';
      var params = { kind: kind.value };
      if (name.value.trim()) params.name = name.value.trim();
      if (isEmail) {
        params.host = host.value.trim();
        var portValue = parseInt(port.value, 10);
        if (isFinite(portValue)) params.port = portValue;
        params.from = from.value.trim();
        params.to = to.value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
        if (secret.value) params.secret = secret.value;
      } else {
        params.url = url.value.trim();
        if (secret.value) params.secret = secret.value;
      }
      saveBtn.disabled = true;
      invoke('notifyChannelSet', params).then(function (d) {
        saveBtn.disabled = false;
        secret.value = '';
        var warn = d && Array.isArray(d.warnings) && d.warnings.length ? ' ' + d.warnings[0] : '';
        wfSay(msg, (d && d.created ? '通道已创建。' : '通道已保存。') + warn, 'ok');
        reload();
      }, function (err) {
        saveBtn.disabled = false;
        wfSay(msg, wfError(err, '保存通道'), 'err');
      });
    });

    reload();
    return panel;
  }

  /* ---------- 告警规则面板 ---------- */
  function rulePanel() {
    var panel = S.C.panel('告警规则', null, 'mon-wf-body');
    var body = panel.body;
    add(body, el('p', 'mon-wf-note',
      '规则按「监控项 + 比较符 + 阈值」判定；持续时长内只触发一次（去抖），静默期内不重复提醒。' +
      '每次进入监控页刷新时评估一次，不需要常驻定时器。'));

    var form = add(body, el('div', 'mon-wf-row'));
    var name = wfInput('text', '', '例如：CPU 持续偏高');
    var metric = wfSelect([
      { value: 'cpu', label: 'CPU 使用率' },
      { value: 'mem', label: '内存使用率' },
      { value: 'disk', label: '磁盘使用率' },
      { value: 'load', label: '负载（load1）' }
    ], 'cpu');
    var operator = wfSelect([
      { value: '>=', label: '≥ 大于等于' },
      { value: '>', label: '> 大于' },
      { value: '<=', label: '≤ 小于等于' },
      { value: '<', label: '< 小于' },
      { value: '==', label: '= 等于' }
    ], '>=');
    var threshold = wfInput('number', '90', '90');
    var duration = wfInput('number', '0', '0');
    var silence = wfInput('number', '300', '300');
    add(form, wfField('规则名称', name));
    add(form, wfField('监控项', metric));
    add(form, wfField('比较符', operator));
    add(form, wfField('阈值', threshold));
    add(form, wfField('持续时长（秒）', duration));
    add(form, wfField('静默期（秒）', silence));

    var actions = add(body, el('div', 'mon-wf-actions'));
    var saveBtn = add(actions, el('button', 'btn', '保存规则'));
    saveBtn.type = 'button';
    add(actions, el('span', 'mon-wf-note', '持续时长 0 = 命中即触发；静默期表示触发后多久内不再重复提醒。'));
    var msg = add(body, el('p', 'mon-wf-msg'));
    var listBox = add(body, el('div', 'mon-scroll'));
    var table = add(listBox, el('table', 'mon-wf-table'));
    var headRow = add(add(table, el('thead')), el('tr'));
    ['名称', '条件', '持续/静默', '状态', '操作'].forEach(function (title) {
      add(headRow, el('th', null, title));
    });
    var tbody = add(table, el('tbody'));

    function reload() {
      invoke('alertRuleList', {}).then(function (d) {
        var rows = Array.isArray(d && d.rules) ? d.rules : [];
        tbody.textContent = '';
        if (!rows.length) {
          var cell = add(add(tbody, el('tr')), el('td'));
          cell.colSpan = 5;
          add(cell, el('p', 'mon-wf-note',
            '还没有告警规则。选一个监控项、填一个阈值（比如 CPU ≥ 90）后点「保存规则」，Kore 就会在超过阈值时记一条告警事件。'));
          return;
        }
        rows.forEach(function (row) {
          var tr = add(tbody, el('tr'));
          add(add(tr, el('td')), el('span', null, row.name || row.id));
          add(add(tr, el('td')), el('span', 'mon-mono',
            (METRIC_LABEL[row.metric] || row.metric) + ' ' + row.operator + ' ' + row.threshold));
          add(add(tr, el('td')), el('span', null,
            (row.duration_s || 0) + 's / ' + (row.silence_s || 0) + 's'));
          var stateCell = add(tr, el('td'));
          add(stateCell, wfTag(row.enabled ? '已启用' : '已停用', row.enabled ? 'on' : 'off'));
          var opCell = add(tr, el('td'));
          var ops = add(opCell, el('div', 'mon-wf-actions'));
          var toggle = add(ops, el('button', 'btn btn-ghost', row.enabled ? '停用' : '启用'));
          toggle.type = 'button';
          on(toggle, function () {
            toggle.disabled = true;
            invoke('alertRuleSet', { id: row.id, metric: row.metric, enabled: !row.enabled }).then(reload, function (err) {
              toggle.disabled = false;
              wfSay(msg, wfError(err, '切换规则状态'), 'err');
            });
          });
          var del = add(ops, el('button', 'btn btn-ghost', '删除'));
          del.type = 'button';
          on(del, function () {
            del.disabled = true;
            invoke('alertRuleDelete', { id: row.id }).then(function () {
              reload();
              wfSay(msg, '规则已删除，对应历史事件仍保留在「告警事件」里。', 'ok');
            }, function (err) {
              del.disabled = false;
              wfSay(msg, wfError(err, '删除规则'), 'err');
            });
          });
        });
      }, function (err) {
        wfSay(msg, wfError(err, '读取告警规则'), 'err');
      });
    }

    on(saveBtn, function () {
      var params = { metric: metric.value, operator: operator.value, enabled: true };
      if (name.value.trim()) params.name = name.value.trim();
      var thr = parseFloat(threshold.value);
      if (!isFinite(thr)) { wfSay(msg, '阈值请填一个数字，例如 90。', 'err'); return; }
      params.threshold = thr;
      var dur = parseInt(duration.value, 10);
      params.duration_s = isFinite(dur) && dur >= 0 ? dur : 0;
      var sil = parseInt(silence.value, 10);
      params.silence_s = isFinite(sil) && sil >= 0 ? sil : 0;
      saveBtn.disabled = true;
      invoke('alertRuleSet', params).then(function (d) {
        saveBtn.disabled = false;
        var warn = d && Array.isArray(d.warnings) && d.warnings.length ? ' ' + d.warnings[0] : '';
        name.value = ''; 
        wfSay(msg, '规则已保存。' + warn, 'ok');
        reload();
      }, function (err) {
        saveBtn.disabled = false;
        wfSay(msg, wfError(err, '保存规则'), 'err');
      });
    });

    reload();
    return panel;
  }

  /* ---------- 告警事件面板 ---------- */
  function eventPanel() {
    var panel = S.C.panel('告警事件', null, 'mon-wf-body');
    var body = panel.body;
    add(body, el('p', 'mon-wf-note',
      '这里保留最近的事件（触发值 / 时间 / 状态 / 处置），超过上限自动丢弃最旧的。' +
      '「确认」表示这条已经有人看过：同一规则在恢复前不会再重复提醒。'));

    var actions = add(body, el('div', 'mon-wf-actions'));
    var statusFilter = wfSelect([
      { value: '', label: '全部状态' },
      { value: 'firing', label: '未处理（firing）' },
      { value: 'acked', label: '已确认（acked）' },
      { value: 'failed', label: '通知失败（failed）' }
    ], '');
    actions.appendChild(wfField('筛选', statusFilter));
    var reloadBtn = add(actions, el('button', 'btn btn-ghost', '重新加载'));
    reloadBtn.type = 'button';
    var msg = add(body, el('p', 'mon-wf-msg'));
    var listBox = add(body, el('div', 'mon-scroll'));
    var table = add(listBox, el('table', 'mon-wf-table'));
    var headRow = add(add(table, el('thead')), el('tr'));
    ['时间', '规则 / 通道', '触发值', '状态', '处置', '操作'].forEach(function (title) {
      add(headRow, el('th', null, title));
    });
    var tbody = add(table, el('tbody'));

    var STATUS_LABEL = { firing: '未处理', acked: '已确认', resolved: '已恢复', failed: '通知失败' };
    var STATUS_TONE = { firing: 'warn', acked: 'ok', resolved: 'ok', failed: 'fail' };

    function reload() {
      invoke('alertEventList', { limit: 50, status: statusFilter.value || undefined }).then(function (d) {
        var rows = Array.isArray(d && d.events) ? d.events : [];
        tbody.textContent = '';
        if (!rows.length) {
          var cell = add(add(tbody, el('tr')), el('td'));
          cell.colSpan = 6;
          add(cell, el('p', 'mon-wf-note',
            '还没有告警事件。配好规则后，资源持续超过阈值时这里会出现一条记录；' +
            '通知发送失败也会记在这里（状态为「通知失败」），并附可读原因。'));
          return;
        }
        rows.forEach(function (row) {
          var tr = add(tbody, el('tr'));
          add(add(tr, el('td')), el('span', 'mon-ts', row.at || '—'));
          add(add(tr, el('td')), el('span', null, row.rule_name || row.rule_id || '—'));
          add(add(tr, el('td')), el('span', 'mon-mono',
            row.metric === 'notify' ? (row.reason || '—') : (row.value + ' / ' + row.operator + ' ' + row.threshold)));
          add(add(tr, el('td')), wfTag(STATUS_LABEL[row.status] || row.status, STATUS_TONE[row.status] || ''));
          add(add(tr, el('td')), el('span', 'mon-wf-note',
            row.acked_at ? ('已确认于 ' + row.acked_at + (row.silence_s ? '，静默 ' + row.silence_s + ' 秒' : '')) : '—'));
          var opCell = add(tr, el('td'));
          if (row.status === 'firing') {
            var ack = add(opCell, el('button', 'btn btn-ghost', '确认'));
            ack.type = 'button';
            on(ack, function () {
              ack.disabled = true;
              invoke('alertAck', { event_id: row.id, silence_s: 300 }).then(function () {
                reload();
                wfSay(msg, '已确认这条告警，5 分钟内同一规则不再重复提醒。', 'ok');
              }, function (err) {
                ack.disabled = false;
                wfSay(msg, wfError(err, '确认告警'), 'err');
              });
            });
          } else {
            add(opCell, el('span', 'mon-wf-note', '—'));
          }
        });
      }, function (err) {
        wfSay(msg, wfError(err, '读取告警事件'), 'err');
      });
    }

    statusFilter.addEventListener('change', reload);
    on(reloadBtn, reload);
    reload();
    return panel;
  }

  /* ---------- 留存设置面板 ---------- */
  function retentionPanel() {
    var panel = S.C.panel('留存设置', null, 'mon-wf-body');
    var body = panel.body;
    add(body, el('p', 'mon-wf-note',
      '历史曲线是固定点数的环形缓冲（上限 720 点）：采样间隔 × 点数决定能回看多久。' +
      '要留更久就调大采样间隔或调小频率，保存后会告诉你实际能留多少小时。'));

    var form = add(body, el('div', 'mon-wf-row'));
    var interval = wfInput('number', '', '60');
    var days = wfInput('number', '', '1');
    add(form, wfField('采样间隔（秒）', interval));
    add(form, wfField('保留天数', days));
    var actions = add(body, el('div', 'mon-wf-actions'));
    var saveBtn = add(actions, el('button', 'btn', '保存留存设置'));
    saveBtn.type = 'button';
    var msg = add(body, el('p', 'mon-wf-msg'));
    var summary = add(body, el('p', 'mon-wf-note', ''));
    var advice = add(body, el('p', 'mon-wf-note mon-wf-advice', ''));

    function paint(d) {
      var settings = (d && d.settings) || {};
      var estimate = (d && d.estimate) || {};
      var usage = (d && d.usage) || {};
      interval.value = settings.sample_interval_s || '';
      days.value = settings.retention_days || '';
      summary.textContent =
        '按当前设置：每 ' + (settings.sample_interval_s || '-') + ' 秒采样，保留 ' +
        (settings.retention_days || '-') + ' 天，环形缓冲 ' + (settings.effective_points || '-') +
        ' 点，约 ' + (estimate.estimated_human || '-') + '，实际可回看约 ' +
        (typeof estimate.actual_kept_hours === 'number' ? estimate.actual_kept_hours.toFixed(1) : '-') + ' 小时。' +
        ' 当前已占用：历史 ' + (usage.history_human || '0 B') + '（' + (usage.history_points || 0) + ' 点）、' +
        '告警文件 ' + (usage.alerts_human || '0 B') + '（' + (usage.alert_events || 0) + ' 条事件），' +
        '合计 ' + (usage.total_human || '0 B') + '。' +
        (usage.state_dir_writable === false ? ' 注意：状态目录不可写，设置无法保存。' : '');
      advice.textContent = estimate.advice || '';
      advice.className = 'mon-wf-advice ' + (estimate.truncated ? 'mon-wf-msg' : 'mon-wf-note');
    }

    function reload() {
      invoke('retentionGet', {}).then(paint, function (err) {
        wfSay(msg, wfError(err, '读取留存设置'), 'err');
      });
    }

    on(saveBtn, function () {
      var params = {};
      var iv = parseInt(interval.value, 10);
      var dd = parseInt(days.value, 10);
      if (isFinite(iv)) params.sample_interval_s = iv;
      if (isFinite(dd)) params.retention_days = dd;
      if (!params.sample_interval_s && !params.retention_days) {
        wfSay(msg, '请至少填采样间隔或保留天数再保存。', 'err');
        return;
      }
      saveBtn.disabled = true;
      invoke('retentionSet', params).then(function (d) {
        saveBtn.disabled = false;
        paint(d);
        wfSay(msg, '留存设置已保存，下一次采样起生效。', 'ok');
      }, function (err) {
        saveBtn.disabled = false;
        wfSay(msg, wfError(err, '保存留存设置'), 'err');
      });
    });

    reload();
    return panel;
  }

  /* 本跳触发的规则事件在顶部提示（不弹窗、不自动滚动到事件面板：
     用户可能正在拖曲线，抢焦点是坏体验）。通知失败也在同一行说明可去看事件列表。 */
  function noteWorkflow(workflow) {
    if (!workflow) return null;
    var fired = Array.isArray(workflow.fired) ? workflow.fired : [];
    var deliveries = Array.isArray(workflow.deliveries) ? workflow.deliveries : [];
    if (!fired.length) return null;
    var failed = deliveries.filter(function (d) { return d && !d.sent && !d.skipped; }).length;
    var text = '本次刷新触发 ' + fired.length + ' 条告警规则（已记入「告警事件」面板）';
    if (deliveries.length) {
      text += '，通知成功 ' + (deliveries.length - failed) + ' 条';
      if (failed) text += '、失败 ' + failed + ' 条（失败原因见事件列表）';
    } else {
      text += '；这些规则未绑定已启用的通知通道，因此没有对外推送';
    }
    return el('span', failed ? 'mon-fail' : 'mon-degraded', text);
  }

  /* ---------- 插件数据：全部卡片 + 磁盘/网络/温度/进程 ---------- */
  function paintPlugin(d) {
    var C = S.C;
    S.cards.textContent = '';
    C.systemCards(d || {}).forEach(function (node) { S.cards.appendChild(node); });

    S.panels.textContent = '';
    S.panels.appendChild(alertPanel(d || {}));
    /* 先记录数据/核数，再挂载面板：canvas 必须在已连接状态下量一次尺寸。
       renderHistory 内部按 S.range 分桶后灌数；刷新复用同一批实例（G-32）。 */
    S.lastHistory = (d && d.history) || {};
    S.lastCores = d && d.cpu && d.cpu.cores;
    S.rangePanel = renderHistory(S.lastHistory);
    S.panels.appendChild(S.rangePanel);
    S.panels.appendChild(C.diskPanel(d || {}));
    S.panels.appendChild(C.netPanel(d || {}));
    /* 告警工作流四块面板：只在插件模式下挂载（降级态没有这些方法可调）。 */
    S.panels.appendChild(rulePanel());
    S.panels.appendChild(eventPanel());
    S.panels.appendChild(channelPanel());
    S.panels.appendChild(retentionPanel());
    var temp = C.panel('温度', null, 'mon-temp');
    S.panels.appendChild(temp);

    var procHead = el('div', 'mon-proc-head');
    S.sortCpu = on(el('button', 'btn mon-sort', '按 CPU'), function () { setSort('cpu'); });
    S.sortMem = on(el('button', 'btn mon-sort', '按内存'), function () { setSort('mem'); });
    add(procHead, S.sortCpu); add(procHead, S.sortMem);
    var procPanel = C.panel('进程 Top10', procHead, 'mon-proc-body');
    S.panels.appendChild(procPanel);
    S.procBody = procPanel.body;
    paintSort();

    S.procs = null; S.procErr = '';
    C.procTable(S.procBody, S.procs, S.procErr, { allHref: '#/process' });
    loadTemperature(temp.body);
    C.warnings(S.warn, Array.isArray(d.warnings) ? d.warnings : []);
  }

  /* ---------- 内核降级数据：只用 /api/v1/system/metrics 字段 ---------- */
  function paintKernel(m) {
    var C = S.C;
    S.cards.textContent = '';
    C.kernelCards(m || {}).forEach(function (node) { S.cards.appendChild(node); });
    S.panels.textContent = '';
    /* 降级态没有 history：销毁图表实例，别让隐藏 canvas 计入活动实例数。 */
    disposeCharts();
    var p = C.panel('插件详情不可用', null, 'mon-temp');
    // 这是「没有监控插件」的空态：下面那半页数据不存在，给出去处而不是让用户干瞪眼。
    var empty = window.KoreUI.emptyBlock({
      title: '还没有安装监控插件',
      text: '上面是内核自带的基础指标；磁盘明细、网络收发、温度与进程 Top10 由 monitor 插件提供，装好并启用后这里会自动出现。',
      label: '去软件商店安装',
      onClick: function () {
        if (window.KoreShell && typeof window.KoreShell.navigate === 'function') window.KoreShell.navigate('store');
        else window.location.hash = '#/store';
      }
    });
    empty.classList.add('mon-empty-state');
    p.body.appendChild(empty);
    S.panels.appendChild(p);
    C.warnings(S.warn, []);
  }

  /* ---------- 加载流程 ---------- */
  function finish(gen) {
    if (stale(gen)) return;
    setBusy(false); stamp();
  }

  function failBoth(gen, message) {
    if (stale(gen)) return;
    S.cards.textContent = ''; S.panels.textContent = '';
    disposeCharts();
    var wrap = el('div', 'panel'), msg = add(wrap, el('p', 'panel-empty', message));
    msg.style.lineHeight = '1.7';
    add(S.panels, wrap);
    add(S.panels, el('p', 'panel-empty', '点右上角「刷新」重试；若会话过期请重新登录。'));
    notice([el('span', null, '监控数据读取失败')], true);
    setBusy(false);
  }

  function loadKernel(gen, pluginErr) {
    getJSON(METRICS).then(function (res) {
      if (stale(gen)) return;
      if (res.status === 401) { failBoth(gen, '会话已过期，请重新登录后刷新页面'); return; }
      if (!res.ok || !res.data) {
        failBoth(gen, '监控数据读取失败：' +
          (res.data && res.data.message ? res.data.message : 'HTTP ' + res.status));
        return;
      }
      S.mode = 'kernel';
      setSource();
      notice([
        el('span', 'mon-degraded', FALLBACK_NOTE),
        el('span', null, '降级原因：' + (pluginErr && pluginErr.message ? pluginErr.message : 'monitor 插件不可用'))
      ]);
      paintKernel(res.data);
      finish(gen);
    }, function () { failBoth(gen, '监控数据读取失败：接口不可达'); });
  }

  function loadAll() {
    if (!S.box) return;
    var gen = ++S.gen;
    setBusy(true);
    /* 先取后端持久化阈值（不可用时沿用当前值），再拉数据；两条请求串行且不引入定时器（G-19）。 */
    loadThresholds().then(function () {
      if (stale(gen)) return;
      ensureCards().then(function () {
        if (stale(gen)) return;
        // 先试插件：成功即全量渲染；任何失败（未安装 / E_* / 超时 / 网络）都走内核降级。
        // history_points 不传：由后端 config 决定环容量（默认 60），重启接续 history.json。
        invoke('system', { per_cpu: false, thresholds: THRESHOLDS }).then(function (d) {
          if (stale(gen)) return;
          S.mode = 'plugin';
          S.pluginSource = d && d.source ? String(d.source) : '';
          /* 阈值告警桥接：只在本次真实 invoke 成功时写站内告警（事件驱动、无轮询），
             失败静默；随后照常渲染告警面板，用户仍能在页面上看到同一批告警。 */
          bridgeAlerts(d && d.alerts);
          setSource();
          /* 顶部提示条合并三件事：本跳触发的告警、降级项、部分指标不可用。
             合并成一次 notice() 调用，避免后写的覆盖先写的（用户看不到触发摘要）。 */
          var lines = [];
          var firedLine = noteWorkflow(d && d.workflow);
          if (firedLine) lines.push(firedLine);
          var degraded = Array.isArray(d && d.warnings) ? d.warnings : [];
          if (degraded.length) lines.push(el('span', 'mon-degraded', '部分指标不可用：' + degraded[0]));
          notice(lines);
          paintPlugin(d || {});
          finish(gen);
          loadProcs();
        }, function (err) {
          if (stale(gen)) return;
          if (err && err.status === 401) { failBoth(gen, '会话已过期，请重新登录后刷新页面'); return; }
          loadKernel(gen, err);
        });
      }, function (err) {
        if (stale(gen)) return;
        failBoth(gen, '监控组件加载失败：' + (err && err.message ? err.message : '未知错误'));
      });
    });
  }

  /* 视图卸载：先停图表（cancelAnimationFrame + 清引用 + 解绑 resize），再放弃容器。 */
  function teardown() {
    S.gen++;
    disposeCharts();
    S.box = null; S.procs = null; S.procErr = ''; S.pluginSource = '';
    S.refresh = null; S.gear = null; S.tsEl = null; S.notice = null; S.cards = null; S.panels = null;
    S.warn = null; S.procBody = null; S.sortCpu = null; S.sortMem = null; S.src = null;
    S.C = null; S.cardsReady = null; S.mode = '';
    S.lastHistory = null; S.lastCores = null; S.rangeNote = null; S.rangeBtns = []; S.rangeCustom = null; S.rangePanel = null;
  }

  function render(container) {
    if (!container || typeof container.appendChild !== 'function') return null;
    ensureStyle();
    teardown();
    S.box = container;
    container.classList.add('kore-monitor');
    container.textContent = '';

    var head = add(container, el('div', 'mon-head'));
    add(head, el('h2', 'mon-h2', '系统监控'));
    S.src = add(head, el('span', 'mon-src'));
    S.tsEl = add(head, el('span', 'mon-ts', '尚未刷新'));
    S.tsEl.setAttribute('aria-live', 'polite');
    S.refresh = add(head, el('button', 'btn', '刷新'));
    S.refresh.type = 'button';
    on(S.refresh, loadAll);
    /* 阈值设置入口：复用通用配置面板，只加一个齿轮，不自建任何表单控件。 */
    S.gear = add(head, el('button', 'btn btn-ghost', '⚙ 阈值设置'));
    S.gear.type = 'button';
    S.gear.setAttribute('aria-label', '监控阈值设置');
    on(S.gear, openConfig);

    S.notice = add(container, el('div', 'mon-notice'));
    S.cards = add(container, el('div', 'monitor-grid'));
    S.panels = add(container, el('div', 'mon-panels'));
    S.warn = add(container, el('div', 'monitor-mode'));

    loadAll();
    return { destroy: teardown };
  }

  window.KoreMonitor = {
    render: render,
    destroy: teardown,
    endpoints: { invoke: API, metrics: METRICS, cards: CARDS_URL },
    fallbackNote: FALLBACK_NOTE
  };

  /* 验收断言入口（G-32 / FRONTEND §13）：切走视图后 count() 必须为 0；
     连续刷新不增长（实例只在首次渲染时创建，刷新复用同一批 canvas）。
     dispose() 供冒烟脚本主动清场，正常路径由 teardown() 调用。 */
  window.__koreMonitorChart = {
    count: function () { return charts.length; },
    dispose: function () { disposeCharts(); },
    /* 纯函数断言入口（零副作用，不碰 DOM / 网络）：供 Node 与浏览器 mock 验证分桶与窗口。 */
    _bucket: bucketHistory,
    _rangeWindow: rangeWindow,
    _seriesKeys: function () { return SERIES.map(function (s) { return s.key; }); }
  };
})();
