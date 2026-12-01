// web/plugins-view.js — 已装插件管理视图（懒加载，不进首屏六件套）。
// 挂载点：「软件商店」hub 的第二 tab（HUB_DEFS 的 store/plugins），以及壳缺席时的降级单页。
// 实现从 app.js 整段搬来（residentText … renderPluginUis 之间除三个计数/文案函数外的全部代码），
// 逻辑不变、只换加载时机：首次进该 tab 才由 app.js 的 ensureModule 注入 /assets/plugins-view.js，
// 首屏 gzip 不再随插件管理逻辑增长（FRONTEND §7：d(首屏)/d(视图数)=0）。
// 对外只暴露 window.KorePluginsView.render(container) / renderLegacy(container)；
// 主壳能力（请求 / CSRF / 状态 / 渲染构件）由 window.KoreCtx 提供，本文件不复制第二套。
// 调用形态：管理面写请求走 POST|DELETE /api/v1/plugins/{id}[/enable|/disable]；
// 插件业务方法走 POST /api/v1/invoke/<plugin-id>/<plugin-id>.<action>（完整限定名，禁裸动词）。
(function () {
  'use strict';

  var C = window.KoreCtx;
  if (!C) throw new Error('KoreCtx 缺失：主壳 app.js 未初始化，插件管理视图无法挂载');
  var el = C.el, fmtInt = C.fmtInt, readCookie = C.readCookie, errText = C.errText,
    request = C.request, describeError = C.describeError, failureOf = C.failureOf,
    failureReason = C.failureReason, ensureCsrf = C.ensureCsrf, writeJson = C.writeJson,
    statusTag = C.statusTag, row = C.row, panel = C.panel, emptyState = C.emptyState,
    replaceNode = C.replaceNode, noticeBar = C.noticeBar, viewNotice = C.viewNotice,
    renderLogin = C.renderLogin, renderDashboard = C.renderDashboard,
    loadDashboard = C.loadDashboard, refreshPluginsView = C.refreshPluginsView,
    buildOverviewInto = C.buildOverviewInto, pluginCounts = C.pluginCounts,
    residentText = C.residentText, humanWarnings = C.humanWarnings;
  var state = C.state, ENDPOINTS = C.ENDPOINTS, REQUEST_TIMEOUT_MS = C.REQUEST_TIMEOUT_MS,
    upgradeBatch = C.upgradeBatch;

  // humanWarnings 把技术字符串翻成人话；原始细节留在 title，供排查时展开。
  function renderInfoPanel() {
    var data = state.info || {};
    var sup = data.supervisor && typeof data.supervisor === 'object' ? data.supervisor : {};
    var rows = [];
    rows.push(row('版本', data.version || '—'));
    rows.push(row('常驻插件', residentText(sup)));
    rows.push(row('插件总数', fmtInt(state.plugins.length)));
    var platform = [data.os, data.arch].filter(Boolean).join(' · ');
    rows.push(row('平台', platform || '—'));
    rows.push(row('cgroup', data.cgroup_mode || '—'));
    if (Array.isArray(data.warnings) && data.warnings.length) {
      rows.push(row('降级告警', humanWarnings(data)));
    }
    var box = panel('系统信息', rows);
    box.id = 'kore-info-panel';
    // 重启计数是历史累计，留在监控页；概览只在非零时给一条黄色小字提示。
    var restarts = typeof sup.restarts === 'number' && isFinite(sup.restarts) ? sup.restarts : 0;
    if (restarts > 0) {
      var note = el('p', 'info-note-warn', '累计重启 ' + restarts + ' 次');
      note.title = '自进程启动以来的累计重启，不代表当前正在抖动';
      box.appendChild(note);
    }
    return box;
  }

  function cell(label, value) {
    var td = el('td');
    td.setAttribute('data-label', label);
    if (value && value.nodeType === 1) td.appendChild(value);
    else td.textContent = value === undefined || value === null || value === '' ? '—' : String(value);
    return td;
  }

  // 插件枚举值白话化（USABILITY §4 / G-33 A4）：内部英文值不直出，未知值保留原值 + 提示，绝不空白。
  var DEPTH_LABELS = { production: '生产级', basic: '基础级' };
  var LIFECYCLE_LABELS = { resident: '常驻', lazy: '按需启动', oneshot: '一次性' };
  function depthLabel(v) {
    return DEPTH_LABELS[v] || ((v ? String(v) : '') + '（未知深度）');
  }
  function lifecycleLabel(v) {
    return LIFECYCLE_LABELS[v] || ((v ? String(v) : '') + '（未知运行方式）');
  }

  function pingState(id) {
    if (!state.ping[id]) state.ping[id] = { supported: true, result: '', error: '' };
    return state.ping[id];
  }

  // 语义化版本比较（MAJOR.MINOR.PATCH）；内核只给原始 latest_version，方向由前端判定。
  function cmpVer(left, right) {
    var a = String(left || '').split('.'), b = String(right || '').split('.');
    for (var i = 0; i < 3; i++) {
      var x = parseInt(a[i], 10), y = parseInt(b[i], 10);
      if (!isFinite(x)) x = 0;
      if (!isFinite(y)) y = 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }

  // 大版本号：0.x → 1.x 这类跨大版本升级对插件行为/配置项影响最大，必须在升级前说清。
  function majorOf(v) { var n = parseInt(String(v || '').split('.')[0], 10); return isFinite(n) ? n : 0; }
  function isMajorJump(from, to) { return majorOf(to) > majorOf(from); }
  // 更新说明：索引里若带 changelog / release_notes / update_notes / notes 就展示，
  // 没有就如实说「未提供」——不编造版本变化（诚实原则，宁缺毋假）。
  function noteItems(plugin) {
    var raw = plugin && (plugin.changelog || plugin.release_notes || plugin.update_notes || plugin.notes);
    if (!raw) return [];
    if (typeof raw === 'string') raw = raw.split(/\r?\n/);
    if (!Array.isArray(raw)) return [];
    var out = [];
    raw.forEach(function (item) {
      if (item === null || item === undefined) return;
      var line = '';
      if (typeof item === 'string') line = item;
      else if (typeof item === 'object') {
        var body = item.items || item.notes || item.changes;
        if (Array.isArray(body)) line = body.join('；');
        else line = item.text || item.summary || item.title || '';
      } else { line = String(item); }
      line = String(line).replace(/^\s*[-*·]\s*/, '').trim();
      if (line) out.push(line);
    });
    return out.slice(0, 12);
  }
  // 升级中心样式：写域不含 style.css（多人并行），参照外壳做法注入一次 scoped 样式，
  // 只引用设计令牌（无硬编码色值），<640px 触摸目标走 --kore-touch。
  function ensurePluginUpgradeStyle() {
    if (document.getElementById('kore-plugin-upgrade-css')) return;
    var css = [
      '.ver-cell{display:flex;flex-direction:column;gap:var(--kore-space-1);min-width:0}',
      '.plugin-ver{white-space:nowrap}',
      '.plugin-major{display:inline-flex;align-items:center;align-self:flex-start;min-height:20px;' +
        'padding:0 var(--kore-space-2);font-size:var(--kore-font-12);font-weight:600;' +
        'color:var(--kore-warning);border:1px solid var(--kore-warning);border-radius:var(--kore-radius-control);' +
        'white-space:nowrap}',
      '.plugin-notes{margin-top:var(--kore-space-1);font-size:var(--kore-font-12)}',
      '.plugin-notes>summary{display:flex;align-items:center;min-height:28px;cursor:pointer;color:var(--kore-info)}',
      '.plugin-notes>summary:focus-visible{outline:2px solid var(--kore-info);outline-offset:2px}',
      '.plugin-notes-list{max-height:140px;overflow:auto;margin:0;padding-left:16px;color:var(--kore-text-2)}',
      '.plugin-notes-list li{margin:2px 0;overflow-wrap:anywhere}',
      '.plugin-notes-empty{margin:0;color:var(--kore-text-3);overflow-wrap:anywhere}',
      '.plugin-risk{margin:2px 0;color:var(--kore-text-2);overflow-wrap:anywhere}',
      '.plugin-risk.is-major{color:var(--kore-warning);font-weight:600}',
      // P2 §2.5：行内只留「启停 + 详情」，其余操作进行下详情区；勾选进表头后才出现批量条。
      '.plugin-pick-cb{width:16px;height:16px;margin:0 var(--kore-space-2) 0 0;flex:0 0 auto;' +
        'accent-color:var(--kore-info);cursor:pointer;vertical-align:middle}',
      '.plugin-detail-row>td{padding:0}',
      '.plugin-detail{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);' +
        'padding:var(--kore-space-2) var(--kore-space-3);background:var(--kore-bg-2);' +
        'border-top:1px solid var(--kore-border-1)}',
      '.plugin-detail[hidden]{display:none}',
      '.plugin-detail .row-note{flex:1 1 100%;margin-top:var(--kore-space-1)}',
      // 崩溃计数（crashes）：只统计 ready 后异常退出（ADR-0071 §7.3），≥1 才渲染。
      // 徽标塞进状态格而不新增列/表头，移动端继续走 data-label 卡片，不破响应式。
      '.plugin-state-cell{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-1);min-width:0}',
      '.plugin-crash-tag{color:var(--kore-warning);border-color:var(--kore-warning);white-space:nowrap}',
      '.plugin-crash-note{color:var(--kore-warning)}',
      '.plugin-batch-bar{display:flex;flex-wrap:wrap;align-items:center;gap:var(--kore-space-2);' +
        'padding:var(--kore-space-2) var(--kore-space-3);margin-bottom:var(--kore-space-2);' +
        'background:var(--kore-bg-2);border:1px solid var(--kore-border-1);' +
        'border-radius:var(--kore-radius-control)}',
      '.plugin-batch-bar[hidden]{display:none}',
      '.plugin-batch-count{color:var(--kore-text-2);font-size:var(--kore-font-12)}',
      '.plugin-batch-status{color:var(--kore-text-3);font-size:var(--kore-font-12)}',
      // 升级结果区：失败原因逐条铺开（一行一条），不只留一个失败计数。
      '.store-upgrade-fails{flex:1 1 100%;margin-top:var(--kore-space-1);font-size:var(--kore-font-12);' +
        'color:var(--kore-danger);overflow-wrap:anywhere}',
      '.store-upgrade-fail{margin:2px 0;line-height:1.5}',
      '@media (max-width:639px){',
      '.plugin-notes>summary{min-height:var(--kore-touch)}',
      '.plugin-notes-list{max-height:none}',
      '.plugin-detail{flex-direction:column;align-items:stretch}',
      '.plugin-detail .btn,.plugin-batch-bar .btn{min-height:var(--kore-touch)}',
      '.plugin-pick-cb{width:22px;height:22px}',
      '}'
    ].join('');
    var st = document.createElement('style');
    st.id = 'kore-plugin-upgrade-css';
    st.textContent = css;
    document.head.appendChild(st);
  }

  // 安装状态：latest（最新）/ upgradable（可升级）/ unindexed（索引未收录）/
  // unknown（老内核未返回 latest_version，不臆造可升级）。
  function pluginUpgradeState(plugin) {
    var latest = plugin && plugin.latest_version ? String(plugin.latest_version) : '';
    if (!latest) return 'unindexed';
    var cmp = cmpVer(latest, plugin.version);
    if (cmp > 0) return 'upgradable';
    if (cmp === 0) return 'latest';
    return 'unindexed';
  }

  function upgradablePlugins() {
    return state.plugins.filter(function (p) {
      return p && p.id && pluginUpgradeState(p) === 'upgradable';
    });
  }

  // 失败文案：后端 message 之外按错误码补一条可执行提示。
  function upgradeErrorText(res) {
    var msg = describeError(res);
    var code = res && res.data && res.data.code ? String(res.data.code) : '';
    if (code === 'E_CONFLICT') msg += '（可先点「重装」再试）';
    else if (code === 'E_UPSTREAM') msg += '（检查网络或镜像后重试）';
    else if (code === 'E_UNAUTHORIZED') msg += '（索引刚更新时需重启 kored）';
    return msg;
  }

  function pluginById(id) {
    for (var i = 0; i < state.plugins.length; i++) {
      var p = state.plugins[i];
      if (p && p.id === id) return p;
    }
    return null;
  }

  // 当前可升级目标：以刷新过的最新 state 为准，不用批量开始时固化的清单快照——
  // 索引可能在队列执行期间又被发布，快照里的 latest_version 会立刻过期。
  function currentUpgradeTarget(id) {
    var p = pluginById(id);
    if (!p || pluginUpgradeState(p) !== 'upgradable') return '';
    return String(p.latest_version || '');
  }

  // 索引 + 插件列表刷新：POST /store/refresh 重读并验签索引，再拉一次已装列表，
  // 让 latest_version 与索引在同一时刻对齐。批量升级前必须先走这一步——否则会拿旧
  // latest_version 去请求新索引，后端 findEntry 直接回「索引版本为 X，请求 Y」。
  // 并发去重：同一时刻只发一轮刷新，重复调用共享同一个 Promise。
  var storeRefreshInFlight = null;
  function refreshStoreState() {
    if (storeRefreshInFlight) return storeRefreshInFlight;
    var p = writeJson('/api/v1/store/refresh', {}, 20000).then(function (res) {
      return res.ok === true;
    }, function () { return false; }).then(function (indexOk) {
      return request(ENDPOINTS.plugins).then(function (res) {
        if (res.status === 401) {
          state.authed = false;
          renderLogin('会话已过期，请重新登录');
          return { ok: false, status: 401, indexOk: indexOk };
        }
        if (!res.ok || !res.data) return { ok: false, status: res.status, indexOk: indexOk, res: res };
        state.plugins = Array.isArray(res.data.plugins) ? res.data.plugins : [];
        return { ok: true, indexOk: indexOk };
      }, function (err) {
        return { ok: false, status: 0, indexOk: indexOk, err: err };
      });
    });
    storeRefreshInFlight = p.then(function (out) {
      storeRefreshInFlight = null;
      return out;
    }, function (err) {
      storeRefreshInFlight = null;
      throw err;
    });
    return storeRefreshInFlight;
  }

  function refreshFailText(r) {
    if (r && r.status === 401) return '登录已过期，请重新登录';
    if (r && r.res) return describeError(r.res);
    if (r && r.err) return errText(r.err);
    return '插件列表不可用';
  }

  // 单个升级：download=true + force=true；后端保留 desired_state 并重载。
  // 失败时带上错误码与后端原文，供上层判定「版本漂移/冲突」并决定是否刷新重试。
  function runPluginUpgrade(id, target) {
    return writeJson('/api/v1/store/install', {
      id: id, version: target, download: true, force: true
    }, 120000).then(function (res) {
      if (res.status === 401) {
        return { ok: false, code: 'E_UNAUTHORIZED', raw: '', message: '登录已过期，请重新登录' };
      }
      if (!res.ok) {
        return { ok: false, code: res.data && res.data.code ? String(res.data.code) : '',
          raw: describeError(res), message: upgradeErrorText(res) };
      }
      return { ok: true, message: '已升级到 v' + target };
    }, function (err) {
      return { ok: false, code: '', raw: '', message: errText(err) };
    });
  }

  // 版本漂移判据：后端索引与请求版本不一致（findEntry 原文「索引版本为 X，请求 Y」），
  // 或安装/启动竞态 E_CONFLICT——两种都靠「刷新一次再用当前最新版本重试」收敛。
  function isStaleVersionFailure(res) {
    if (!res || res.ok) return false;
    if (res.code === 'E_CONFLICT') return true;
    return /索引版本为[^，,]*[，,]\s*请求/.test(String(res.raw || res.message || ''));
  }

  // 从后端原文里取「索引版本为 X」的 X：刷新拿不到列表时用它兜底，不臆造版本。
  function indexVersionFrom(res) {
    var m = /索引版本为\s*([0-9A-Za-z.+-]+)/.exec(String((res && res.raw) || ''));
    return m ? m[1] : '';
  }

  // 重试仍失败：把「做了什么、现在最新是什么、下一步怎么办」一次说清（G-33 可用性④）。
  function staleFailText(res, freshLatest, sameTarget) {
    var msg = res && res.message ? res.message : '升级失败';
    var tail = '已刷新索引';
    if (freshLatest) {
      tail += sameTarget ? '，索引最新仍为 v' + freshLatest + '（与请求版本一致）'
        : '，最新 v' + freshLatest;
    } else {
      tail += '，但没能取到最新版本';
    }
    tail += '；请确认商店索引已更新、升级包已发布且未缺失（资产缺失时无法安装），然后重试。';
    return msg + '；' + tail;
  }

  // 升级单个插件：失败含索引版本漂移/E_CONFLICT 时刷新一次，用最新版本重试一次；
  // 仍失败返回带最新版本与可操作下一步的文案。批量队列据此继续跑下一个，不中断。
  function upgradePluginWithRetry(id, target) {
    return runPluginUpgrade(id, target).then(function (res) {
      if (res.ok || !isStaleVersionFailure(res)) return res;
      return refreshStoreState().then(function () {
        var fresh = pluginById(id);
        var freshLatest = fresh && fresh.latest_version ? String(fresh.latest_version) : '';
        var installed = fresh && fresh.version ? String(fresh.version) : '';
        var told = indexVersionFrom(res);
        // 重试目标取「刷新后 latest_version」与「后端原文报的索引版本」里更高的那个：
        // 列表仍显旧值而后端已指出新版本时，以后端在本次拒绝里看到的事实为准。
        var seen = [], retryTarget = '';
        if (freshLatest) seen.push(freshLatest);
        if (told && told !== freshLatest) seen.push(told);
        for (var i = 0; i < seen.length; i++) {
          if (installed && cmpVer(seen[i], installed) <= 0) continue;
          if (!retryTarget || cmpVer(seen[i], retryTarget) > 0) retryTarget = seen[i];
        }
        // 刷新后已是最新：目标版本已不在索引里，按完成处理，不重装同版本。
        if (!retryTarget && installed && (freshLatest || told)) {
          return { ok: true, alreadyLatest: true, freshLatest: freshLatest || told,
            message: '索引已刷新，v' + installed + ' 已是最新，无需升级' };
        }
        if (!retryTarget) {
          return { ok: false, code: res.code, stale: true, freshLatest: '',
            message: staleFailText(res, '') };
        }
        var same = retryTarget === String(target);
        // 同一目标版本再发一次只会得到同一个拒绝；E_CONFLICT 属瞬时竞态，允许重试一次。
        if (same && res.code !== 'E_CONFLICT') {
          return { ok: false, code: res.code, stale: true, freshLatest: retryTarget,
            message: staleFailText(res, retryTarget, true) };
        }
        return runPluginUpgrade(id, retryTarget).then(function (again) {
          if (again.ok) {
            again.retried = true;
            again.freshLatest = retryTarget;
            again.message = '已升级到 v' + retryTarget + '（索引刷新后重试成功）';
            return again;
          }
          return { ok: false, code: again.code, stale: true, retried: true,
            freshLatest: retryTarget, message: staleFailText(again, retryTarget) };
        }, function (err) {
          return { ok: false, code: '', stale: true, retried: true, freshLatest: retryTarget,
            message: staleFailText({ message: errText(err) }, retryTarget) };
        });
      });
    });
  }

  // 失败行：原因 + 刷新后最新版本（没有刷新过时给当前索引最新版本），供结果区逐条展示。
  function upgradeFailLine(id, res) {
    var line = id + '：' + (res.message || '升级失败');
    var p = pluginById(id);
    var latest = p && p.latest_version ? String(p.latest_version) : '';
    if (!res.stale && latest) line += '（当前索引最新 v' + latest + '）';
    return line;
  }

  // P2 §2.5：行内勾选只影响批量条，不触发请求；勾选态保存在模块级，重绘后回填。
  var picked = Object.create(null);
  var openDetail = Object.create(null);
  // 勾选批量升级的最近一次结果：批量条会被整表重绘替换，结果要跨重绘保留才看得到。
  var pickedNotice = '';
  function pickedIds() {
    return state.plugins.filter(function (p) { return p && p.id && picked[p.id]; })
      .map(function (p) { return p.id; });
  }
  function syncBatchBar() {
    var bar = document.getElementById('kore-plugin-batch-bar');
    if (!bar) return;
    var ids = pickedIds();
    bar.hidden = ids.length === 0;
    var count = document.getElementById('kore-plugin-batch-count');
    if (count) count.textContent = '已选 ' + ids.length + ' 个插件';
    var upBtn = document.getElementById('kore-plugin-batch-upgrade');
    if (upBtn) {
      var upgradable = ids.filter(function (id) {
        var p = state.plugins.filter(function (x) { return x && x.id === id; })[0];
        return p && pluginUpgradeState(p) === 'upgradable';
      });
      upBtn.disabled = !upgradable.length;
      upBtn.title = upgradable.length ? '升级选中的可升级插件（逐个确认后串行执行）' : '所选插件均已是最新';
    }
    var enableBtn = document.getElementById('kore-plugin-batch-enable');
    var disableBtn = document.getElementById('kore-plugin-batch-disable');
    var anyOff = ids.some(function (id) {
      var p = state.plugins.filter(function (x) { return x && x.id === id; })[0];
      return p && p.enabled !== true;
    });
    var anyOn = ids.some(function (id) {
      var p = state.plugins.filter(function (x) { return x && x.id === id; })[0];
      return p && p.enabled === true;
    });
    if (enableBtn) enableBtn.disabled = !anyOff;
    if (disableBtn) disableBtn.disabled = !anyOn;
  }

  function pluginRow(plugin) {
    var id = plugin.id || '';
    var tr = el('tr', 'plugin-row');
    tr.id = 'kore-row-' + id;
    tr.setAttribute('data-plugin-id', id);

    var idCell = el('div', 'plugin-id');
    // 表头勾选框：勾选后出现批量操作条（§2.5）；点复选框不触发展开详情。
    var pick = el('input', 'plugin-pick-cb');
    pick.type = 'checkbox'; pick.checked = !!picked[id];
    pick.setAttribute('data-plugin-id', id);
    pick.setAttribute('aria-label', '选择插件 ' + (plugin.name || id) + '（勾选后可批量操作）');
    pick.addEventListener('click', function (ev) { ev.stopPropagation(); });
    pick.addEventListener('change', function () {
      if (pick.checked) picked[id] = true; else delete picked[id];
      syncBatchBar();
    });
    idCell.appendChild(pick);
    idCell.appendChild(el('span', 'plugin-id-name', id));
    if (plugin.name && plugin.name !== id) idCell.appendChild(el('span', 'plugin-id-alias', plugin.name));

    var upState = pluginUpgradeState(plugin);

    tr.appendChild(cell('插件', idCell));
    var verCell = cell('版本', plugin.version);
    verCell.className = 'plugin-ver'; // 版本号不折行（0.4.4 不能被挤成两行）
    tr.appendChild(verCell);
    tr.appendChild(cell('最新版本', latestCell(plugin, upState)));
    tr.appendChild(cell('深度', depthLabel(plugin.depth_level)));
    tr.appendChild(cell('运行方式', lifecycleLabel(plugin.lifecycle)));
    var stateTag = statusTag(pluginStateTag(plugin));
    var crash = crashBadge(plugin);
    if (crash) {
      // 徽标塞进状态格而不是新增列：列数/表头/移动端 data-label 全不变。
      var stateWrap = el('div', 'plugin-state-cell');
      stateWrap.appendChild(stateTag);
      stateWrap.appendChild(crash);
      stateTag = stateWrap;
    }
    tr.appendChild(cell('状态', stateTag));

    var enabled = plugin.enabled === true;
    var action = enabled ? 'disable' : 'enable';
    var ping = pingState(id);
    var note = el('div', 'row-note');

    var ops = el('td', 'cell-ops');
    ops.setAttribute('data-label', '操作');

    // P2 §2.5：行内只留两个主操作——启停（高频）+ 详情（展开次级操作区）。
    var actionBtn = el('button', 'btn plugin-lifecycle-btn', enabled ? '停用' : '启用');
    actionBtn.type = 'button';
    actionBtn.setAttribute('data-action', action);
    actionBtn.title = enabled ? '停用插件（可随时再启用）' : '启用插件';
    actionBtn.addEventListener('click', function () {
      lifecycle(plugin, action, tr, actionBtn);
    });
    ops.appendChild(actionBtn);

    var detailBtn = el('button', 'btn btn-ghost plugin-detail-btn', '详情');
    detailBtn.type = 'button';
    detailBtn.setAttribute('data-action', 'detail');
    detailBtn.setAttribute('aria-expanded', openDetail[id] ? 'true' : 'false');
    detailBtn.title = '展开设置 / 升级 / 卸载 / 调用 ping（危险操作需二次确认）';
    ops.appendChild(detailBtn);
    tr.appendChild(ops);

    // 次级操作区：紧跟在主行下方独立一行（抽屉语义，不是「⋯」菜单），所有原行内操作全量可达。
    var detailRow = el('tr', 'plugin-detail-row');
    detailRow.id = 'kore-detail-row-' + id;
    var detailCell = el('td');
    detailCell.colSpan = colsCount();
    var detail = el('div', 'plugin-detail');
    detail.id = 'kore-detail-' + id;
    detail.hidden = !openDetail[id];

    // 设置复用 KoreShell.openConfig 通用面板；不另造表单。
    var settingBtn = el('button', 'btn plugin-setting-btn', '设置');
    settingBtn.type = 'button';
    settingBtn.title = '打开「' + (plugin.name || id) + '」的设置，保存后立即生效';
    settingBtn.addEventListener('click', function () {
      var host = document.getElementById('kore-plugins-panel');
      if (!host || !window.KoreShell || typeof window.KoreShell.openConfig !== 'function') return;
      window.KoreShell.openConfig(host, id, { title: (plugin.name || id) + ' 设置' });
    });
    detail.appendChild(settingBtn);

    // 可升级才显示升级入口；状态标记（「最新版本」列的 v当前 → v最新）仍留在主行。
    if (upState === 'upgradable') {
      var upgradeBtn = el('button', 'btn btn-primary plugin-upgrade-btn', '升级');
      upgradeBtn.type = 'button';
      upgradeBtn.title = '升级到 v' + plugin.latest_version + '（会重启该插件，配置与启用状态保留）';
      upgradeBtn.addEventListener('click', function () {
        confirmRowUpgrade(plugin, tr, note, upgradeBtn);
      });
      detail.appendChild(upgradeBtn);
    }

    // 卸载不可逆：保留红色 + 二次确认（C7 危险色只给不可逆/故障）。
    var uninstallBtn = el('button', 'btn plugin-uninstall-btn', '卸载');
    uninstallBtn.type = 'button';
    uninstallBtn.style.color = 'var(--kore-danger)';
    uninstallBtn.style.borderColor = 'var(--kore-danger)';
    if (state.pluginsUninstallOff === true) {
      uninstallBtn.disabled = true;
      uninstallBtn.title = '当前内核版本不支持卸载插件';
    } else {
      uninstallBtn.title = '卸载插件：停止进程并删除程序文件，业务数据保留（需二次确认，不可撤销）';
      uninstallBtn.addEventListener('click', function () {
        confirmRowUninstall(plugin, tr, note, uninstallBtn);
      });
      if (state.pluginsUninstallOff === undefined) probeRowUninstall();
    }
    detail.appendChild(uninstallBtn);

    var pingBtn = el('button', 'btn plugin-ping-btn', '调用 ping');
    pingBtn.type = 'button';
    if (!enabled || plugin.state !== 'ready' || !ping.supported) {
      pingBtn.disabled = true;
      pingBtn.title = !enabled ? '插件已停用，先点「启用」'
        : (plugin.state !== 'ready' ? '插件当前空闲（lazy 按需启动，未驻留进程）'
          : '该插件不支持 ping 方法');
    }
    pingBtn.addEventListener('click', function () { invokePing(plugin, pingBtn, note); });
    detail.appendChild(pingBtn);

    // ≥1 次崩溃才在详情里解释口径；0 次不占位，正常插件详情保持原样。
    var crashNote = crashDetailNote(plugin);
    if (crashNote) detail.appendChild(crashNote);

    detailBtn.addEventListener('click', function () {
      var open = !detail.hidden;
      detail.hidden = open;
      openDetail[id] = !open;
      detailBtn.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
    var noteTextValue = noteText(plugin, ping, enabled);
    if (noteTextValue) note.appendChild(document.createTextNode(noteTextValue));
    detail.appendChild(note);
    detailCell.appendChild(detail);
    detailRow.appendChild(detailCell);
    // 两行同级：主行 + 详情行。用 DocumentFragment 保证 appendChild / replaceNode 两处接线都不变
    // （replaceChild 收到 fragment 时会自动展开为两个子节点，不会丢详情行）。
    var frag = document.createDocumentFragment();
    frag.appendChild(tr);
    frag.appendChild(detailRow);
    return frag;
  }

  // 主行与详情行的列数一致（插件/版本/最新版本/深度/运行方式/状态/操作）。
  function colsCount() { return 7; }

  function noteText(plugin, ping, enabled) {
    if (!ping.supported) return '该插件不支持 ping 方法';
    if (ping.error) return 'ping 失败：' + ping.error;
    if (ping.result) return 'ping → ' + ping.result;
    if (!enabled) return '已停用（可点「启用」）';
    if (plugin.state !== 'ready') {
      return String(plugin.lifecycle || '') === 'lazy' ? '空闲（按需启动）' : '状态 ' + (plugin.state || '未知');
    }
    return '';
  }

  // 「最新版本」列：可升级黄字 v当前 → v最新；最新灰字；索引未收录淡灰提示。
  function latestCell(plugin, upState) {
    if (upState === 'upgradable') {
      // 可升级项：版本箭头 + 跨大版本徽标 + 可展开的更新说明（无说明时如实写「未提供」）。
      var wrap = el('div', 'ver-cell');
      var arrow = el('span', 'ver-upgradable', plugin.version + ' → ' + plugin.latest_version);
      arrow.title = '可升级：当前 v' + plugin.version + '，索引 v' + plugin.latest_version;
      wrap.appendChild(arrow);
      if (isMajorJump(plugin.version, plugin.latest_version)) {
        var major = el('span', 'plugin-major', '跨大版本');
        major.title = '这次升级跨越大版本（如 0.x → 1.x），功能与配置项可能有变化';
        wrap.appendChild(major);
      }
      wrap.appendChild(buildNoteDetails(plugin));
      return wrap;
    }
    if (upState === 'latest') return el('span', 'ver-latest', plugin.latest_version);
    var latest = plugin.latest_version ? String(plugin.latest_version) : '';
    var muted = el('span', 'ver-muted', '索引未收录');
    muted.title = latest ? '索引版本 v' + latest + ' 不高于已装版本' : '商店索引未收录该插件';
    return muted;
  }

  // 更新说明折叠：原生 details（键盘可达），索引没有说明时如实写「未提供」。
  function buildNoteDetails(plugin) {
    var notes = el('details', 'plugin-notes');
    notes.appendChild(el('summary', null, '更新说明（v' + plugin.latest_version + '）'));
    var body = el('div', 'plugin-notes-body');
    var items = noteItems(plugin);
    if (!items.length) {
      body.appendChild(el('p', 'plugin-notes-empty',
        '该插件未提供更新说明（商店索引只记录了版本号）。升级后可在插件日志里查看实际变化。'));
    } else {
      var ul = el('ul', 'plugin-notes-list');
      items.forEach(function (line) { ul.appendChild(el('li', null, line)); });
      body.appendChild(ul);
    }
    notes.appendChild(body);
    return notes;
  }

  // 行内升级确认：先说明重启风险与跨大版本影响，确认后才发请求。
  function confirmRowUpgrade(plugin, tr, note, btn) {
    btn.disabled = true;
    note.className = 'row-note row-note-warn';
    note.textContent = '';
    note.appendChild(el('div', 'plugin-risk', '当前 v' + plugin.version + ' → 新 v' +
      plugin.latest_version + '；升级会重启该插件，重启期间可能短暂不可用（通常几秒到几十秒）；' +
      '配置与启用状态会保留。'));
    if (isMajorJump(plugin.version, plugin.latest_version)) {
      note.appendChild(el('div', 'plugin-risk is-major',
        '这是一次跨大版本升级（v' + plugin.version + ' → v' + plugin.latest_version +
        '）：功能与配置项可能有变化，建议先展开「更新说明」确认后再升级。'));
    }
    var ok = el('button', 'btn btn-primary', '确认升级');
    ok.type = 'button';
    var cancel = el('button', 'btn btn-ghost', '取消');
    cancel.type = 'button';
    ok.addEventListener('click', function () {
      note.className = 'row-note';
      note.textContent = '升级中…';
      ok.disabled = true; cancel.disabled = true;
      upgradePluginWithRetry(plugin.id, plugin.latest_version).then(function (res) {
        if (!res.ok) {
          note.className = 'row-note row-note-fail';
          note.textContent = '升级失败：' + res.message;
          ok.disabled = false; cancel.disabled = false; btn.disabled = false;
          return;
        }
        state.pendingNotice = '插件 ' + plugin.id + ' ' + res.message +
          (plugin.enabled === true ? ' · 已重新启用' : ' · 保持停用');
        loadDashboard();
      });
    });
    cancel.addEventListener('click', function () { replaceRow(plugin); });
    note.appendChild(ok);
    note.appendChild(cancel);
  }

  // 卸载能力一次性探测（G-19：无定时器、无轮询）：用永不存在的 id 探 DELETE，
  // 老内核 404/405/501 → 之后所有行内按钮直接禁用。新内核回 200 already_absent，无副作用。
  var uninstallProbing = false;
  function probeRowUninstall() {
    if (uninstallProbing) return Promise.resolve();
    uninstallProbing = true;
    return ensureCsrf().then(function (token) {
      return request(ENDPOINTS.plugins + '/kore-uninstall-probe',
        { method: 'DELETE', headers: { 'X-Kore-CSRF': token } });
    }).then(function (res) {
      uninstallProbing = false;
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        state.pluginsUninstallOff = true;
        renderDashboard();
        return;
      }
      state.pluginsUninstallOff = false;
    }, function () { uninstallProbing = false; });
  }

  // 行内卸载：与商店同一份确认文案、同一 API；成功即移除该行并刷新一次列表。
  function confirmRowUninstall(plugin, tr, note, btn) {
    btn.disabled = true;
    note.className = 'row-note row-note-warn';
    note.textContent = '';
    var head = el('strong', null, '确认卸载 ' + (plugin.name || plugin.id));
    head.style.display = 'block';
    note.appendChild(head);
    note.appendChild(document.createTextNode('将停止该插件并删除其程序文件（data/plugins/' +
      plugin.id + '/ 下所有版本）。插件业务数据（安装目录外）不受影响。此操作不可撤销。 '));
    var ok = el('button', 'btn plugin-uninstall-ok', '确认卸载');
    ok.type = 'button';
    ok.style.color = 'var(--kore-danger)';
    ok.style.borderColor = 'var(--kore-danger)';
    var cancel = el('button', 'btn btn-ghost', '取消');
    cancel.type = 'button';
    ok.addEventListener('click', function () {
      note.className = 'row-note';
      note.textContent = '卸载中…';
      ok.disabled = true; cancel.disabled = true;
      uninstallRowPlugin(plugin).then(function (r) {
        if (!r.ok) {
          if (r.unsupported) { renderDashboard(); return; } // 已降级：整表重绘后按钮为禁用态
          note.className = 'row-note row-note-fail';
          note.textContent = r.message;
          ok.disabled = false; cancel.disabled = false; btn.disabled = false;
          return;
        }
        // 成功：主行 + 详情行一起移除 + 一次列表刷新（复用既有 refresh 入口，不新增轮询）。
        var detail = document.getElementById('kore-detail-row-' + plugin.id);
        if (detail && detail.parentNode) detail.parentNode.removeChild(detail);
        if (tr.parentNode) tr.parentNode.removeChild(tr);
        delete picked[plugin.id];
        delete openDetail[plugin.id];
        state.plugins = state.plugins.filter(function (x) { return !x || x.id !== plugin.id; });
        state.notice = r.message;
        refreshPluginsView();
      });
    });
    cancel.addEventListener('click', function () { replaceRow(plugin); });
    note.appendChild(ok);
    note.appendChild(cancel);
  }

  // DELETE 卸载（不做 POST 伪装）；结果按状态码给六种人话，与商店页同一口径。
  function uninstallRowPlugin(plugin) {
    return ensureCsrf().then(function (token) {
      if (!token) return { ok: false, message: '缺少 CSRF 令牌（kore_csrf），请刷新页面或重新登录后重试' };
      return request(ENDPOINTS.plugins + '/' + encodeURIComponent(plugin.id),
        { method: 'DELETE', headers: { 'X-Kore-CSRF': token } }).then(function (res) {
        var d = res.data || {};
        if (res.status === 200 && res.ok) {
          return { ok: true, message: d.already_absent === true ? '该插件已不在，列表已同步'
            : '已卸载 ' + (plugin.name || plugin.id) };
        }
        if (res.status === 404 || res.status === 405) {
          state.pluginsUninstallOff = true;
          return { ok: false, unsupported: true, message: '当前内核版本不支持卸载插件' };
        }
        if (res.status === 409) return { ok: false, message: '插件停不下来，未做任何删除；请查看插件日志或稍后重试' };
        if (res.status === 503) return { ok: false, message: '审计写入失败，操作已整体回滚，插件仍完好' };
        if (res.status === 501) {
          state.pluginsUninstallOff = true;
          return { ok: false, unsupported: true, message: '当前内核版本不支持卸载' };
        }
        if (res.status === 401) {
          state.authed = false;
          renderLogin('会话已过期，请重新登录');
          return { ok: false, message: '会话已过期，请重新登录' };
        }
        return { ok: false, message: '卸载失败：' + describeError(res) };
      });
    }, function (err) {
      return { ok: false, message: '卸载失败：' + (err && err.message ? err.message : '网络错误') };
    });
  }

  // lazy 语义：lifecycle=lazy 的插件按需拉起、空闲退出以省资源，stopped 是正常空闲而非故障。
  var LAZY_IDLE_TIP = '按需启动（lazy）：收到请求才拉起，空闲时退出以省资源；这是正常状态，不是故障。';

  // 四态：运行中（绿）/ 空闲（蓝，lazy+已启用+未运行）/ 已停用（灰，期望停用）/ 异常（红）。
  function pluginStateTag(plugin) {
    // 缺 state 时按"未运行"处理：宁可显示空闲/已停用，也不无证据地宣称运行中。
    var st = String(plugin.state || 'stopped');
    var desired = String(plugin.desired || (plugin.enabled === true ? 'enabled' : 'disabled'));
    var lazy = String(plugin.lifecycle || '') === 'lazy';
    if (st === 'ready' || st === 'running') {
      return { cls: 'ok', text: '运行中', title: '进程已就绪，可处理请求。' };
    }
    if (st === 'stopped' && desired === 'disabled') {
      return { cls: 'na', text: '已停用', title: '用户已停用：不会处理请求，点行内「启用」后生效。' };
    }
    if (st === 'stopped' && desired === 'enabled' && lazy) {
      return { cls: 'na', info: true, text: '空闲', title: LAZY_IDLE_TIP };
    }
    if (st === 'starting' || st === 'draining') {
      // 过渡态：既非空闲也非故障，用黄色提示，避免把 1–2 秒的启停瞬间误报成异常。
      return { cls: 'warn', text: st === 'starting' ? '启动中' : '停止中',
        title: '插件正在' + (st === 'starting' ? '启动' : '停止') + '，稍后刷新即可。' };
    }
    if (st === 'failed') {
      return { cls: 'fail', text: '异常', title: '插件进程异常退出（failed），请查看日志或重启内核。' };
    }
    return { cls: 'fail', text: '异常', title: '非预期状态：state=' + st + '，期望 ' + desired + '；请查看日志。' };
  }

  // crashes 是 supervisor 本次内核会话内的内存计数：ready 后进程异常退出才 +1，
  // 主动停用与启动失败不计（ADR-0071 §7.3），kored 重启后归零。0 不渲染，避免噪声。
  function crashCount(plugin) {
    var n = plugin && typeof plugin.crashes === 'number' && isFinite(plugin.crashes) ? plugin.crashes : 0;
    return n > 0 ? n : 0;
  }

  // 状态格内的「崩溃 N 次」徽标：不新增列，移动端卡片布局不变。
  function crashBadge(plugin) {
    var n = crashCount(plugin);
    if (!n) return null;
    var badge = el('span', 'tag tag-muted plugin-crash-tag', '崩溃 ' + fmtInt(n) + ' 次');
    badge.title = '本次内核会话内累计崩溃 ' + fmtInt(n) + ' 次：仅进程异常退出计入，主动停用/启动失败不计';
    return badge;
  }

  // 详情抽屉的口径说明：避免把崩溃次数误读成重启次数。
  function crashDetailNote(plugin) {
    var n = crashCount(plugin);
    if (!n) return null;
    return el('p', 'row-note plugin-crash-note',
      '崩溃 ' + fmtInt(n) + ' 次（本次内核会话内累计，仅进程异常退出计入；主动停用与启动失败不计，内核重启后从 0 开始）');
  }

  function replaceRow(plugin) {
    for (var i = 0; i < state.plugins.length; i++) {
      if (state.plugins[i] && state.plugins[i].id === plugin.id) {
        state.plugins[i] = plugin;
        break;
      }
    }
    var oldRow = document.getElementById('kore-row-' + plugin.id);
    if (!oldRow) return;
    // 主行 + 详情行成对替换：先摘掉旧详情行，避免重绘后残留第二份操作区。
    var oldDetail = document.getElementById('kore-detail-row-' + plugin.id);
    if (oldDetail && oldDetail.parentNode) oldDetail.parentNode.removeChild(oldDetail);
    replaceNode(oldRow, pluginRow(plugin));
    syncBatchBar();
  }

  function lifecycle(plugin, action, tr, btn) {
    var url = ENDPOINTS.plugins + '/' + encodeURIComponent(plugin.id) + '/' + action;
    btn.disabled = true;
    btn.textContent = action === 'enable' ? '启用中…' : '停用中…';

    writeJson(url, {}).then(function (res) {
      if (res.status === 401) {
        state.authed = false;
        renderLogin('会话已过期，请重新登录');
        return;
      }
      if (!res.ok) {
        btn.disabled = false;
        btn.textContent = action === 'enable' ? '启用' : '停用';
        state.notice = '插件 ' + plugin.id + ' ' + (action === 'enable' ? '启用' : '停用') + '失败：' + describeError(res);
        var panelNode = document.getElementById('kore-plugins-panel');
        if (panelNode) {
          var old = document.getElementById('kore-notice');
          var bar = noticeBar(state.notice);
          bar.id = 'kore-notice';
          if (old) replaceNode(old, bar);
          else if (panelNode.parentNode) panelNode.parentNode.insertBefore(bar, panelNode);
        }
        return;
      }
      // 服务端在启停响应里回读单插件视图 → 局部刷新该行，不重排整表。
      var updated = res.data && res.data.id ? res.data : null;
      if (updated) replaceRow(updated);
      else loadDashboard();
      refreshInfo();
    }, function (err) {
      btn.disabled = false;
      btn.textContent = action === 'enable' ? '启用' : '停用';
      state.notice = '插件 ' + plugin.id + ' ' + (action === 'enable' ? '启用' : '停用') + '请求失败：' + errText(err);
      var host = document.getElementById('kore-plugins-panel');
      var existing = document.getElementById('kore-notice');
      var bar = noticeBar(state.notice);
      bar.id = 'kore-notice';
      if (existing) replaceNode(existing, bar);
      else if (host && host.parentNode) host.parentNode.insertBefore(bar, host);
    });
  }

  // 静默刷新系统信息（常驻数/重启计数），只重绘概览（或降级页的信息面板），不动其它节点。
  function refreshInfo() {
    request(ENDPOINTS.info).then(function (res) {
      if (!res.ok) return;
      state.info = res.data || {};
      var overview = document.getElementById('kore-overview');
      if (overview && overview.isConnected) {
        overview.textContent = '';
        buildOverviewInto(overview);
        return;
      }
      var legacy = document.getElementById('kore-info-panel');
      if (legacy) replaceNode(legacy, renderInfoPanel());
    }, function () { /* 静默：失败不打断当前视图，下次操作或「重新检测」会重试 */ });
  }

  // ping：真实方法调用，成功显示服务端原样结果；方法不存在则把该行 ping 标记为不支持。
  // 调用形态：POST /api/v1/invoke/<id>/<id>.<action>——方法段写完整限定名（echo → echo.ping），
  // 裸动词 ping 只有插件的兼容层才认，协议 §7.2 要求 <plugin>.<verb>。
  function invokePing(plugin, btn, note) {
    var url = '/api/v1/invoke/' + encodeURIComponent(plugin.id) + '/' +
      encodeURIComponent(plugin.id + '.ping');
    var entry = pingState(plugin.id);
    btn.disabled = true;
    btn.textContent = '调用中…';

    writeJson(url, {}).then(function (res) {
      btn.textContent = '调用 ping';
      if (res.status === 401) {
        state.authed = false;
        renderLogin('会话已过期，请重新登录');
        return;
      }
      if (res.ok) {
        entry.supported = true;
        entry.error = '';
        entry.result = JSON.stringify(res.data);
        note.className = 'row-note row-note-ok';
        note.textContent = 'ping → ' + entry.result;
        btn.disabled = false;
        return;
      }
      var code = res.data && res.data.code ? String(res.data.code) : '';
      if (code === 'E_NOTFOUND') {
        entry.supported = false;
        entry.result = '';
        entry.error = '';
        note.className = 'row-note';
        note.textContent = '该插件不支持 ping 方法';
        btn.disabled = true;
        btn.title = '该插件不支持 ping 方法';
        return;
      }
      var body = (res && res.data) || {};
      var view = failureOf({ code: code, message: describeError(res), detail: body.detail, hint: body.hint });
      entry.error = view.mapped ? view.title + '：' + view.action : describeError(res);
      note.className = 'row-note row-note-fail';
      note.textContent = 'ping 失败：' + entry.error;
      btn.disabled = false;
    }, function (err) {
      btn.textContent = '调用 ping';
      btn.disabled = false;
      entry.error = errText(err);
      note.className = 'row-note row-note-fail';
      note.textContent = 'ping 失败：' + entry.error;
    });
  }

  function renderPluginsPanel() {
    var box = el('section', 'panel');
    box.id = 'kore-plugins-panel';
    var head = el('div', 'panel-head');
    head.appendChild(el('span', 'panel-title', '插件'));
    var reload = el('button', 'btn btn-ghost', '刷新列表');
    reload.type = 'button';
    reload.addEventListener('click', loadDashboard);
    head.appendChild(reload);
    box.appendChild(head);

    if (!state.plugins.length) {
      box.appendChild(emptyState('暂无已安装插件，去软件商店安装。', 'store', '去软件商店'));
      return box;
    }

    box.appendChild(upgradeSummaryPanel());
    box.appendChild(renderBatchBar());

    var table = el('table', 'plugin-table');
    var thead = el('thead');
    var headRow = el('tr');
    var cols = ['插件', '版本', '最新版本', '深度', '运行方式', '状态', '操作'];
    for (var c = 0; c < cols.length; c++) {
      var th = el('th', null, cols[c]);
      // P2 §2.5：表头勾选联动全选（只影响批量条，不触发请求）。
      if (c === 0) {
        var allBox = el('input', 'plugin-pick-cb plugin-pick-all');
        allBox.type = 'checkbox';
        allBox.id = 'kore-plugin-pick-all';
        allBox.setAttribute('aria-label', '全选/取消全选插件（勾选后出现批量操作）');
        allBox.addEventListener('click', function (ev) { ev.stopPropagation(); });
        allBox.addEventListener('change', function () {
          state.plugins.forEach(function (p) {
            if (!p || !p.id) return;
            if (allBox.checked) picked[p.id] = true; else delete picked[p.id];
          });
          // 重绘让每行复选框与全选态一致（只换 DOM，不发请求）。
          var panelNode = document.getElementById('kore-plugins-panel');
          if (panelNode && panelNode.parentNode) {
            var fresh = renderPluginsPanel();
            fresh.id = 'kore-plugins-panel';
            replaceNode(panelNode, fresh);
          }
          syncBatchBar();
        });
        th.insertBefore(allBox, th.firstChild);
      }
      // 状态列表头带 lazy 语义说明：绿=运行中 / 蓝=空闲（正常）/ 灰=已停用 / 红=异常。
      if (cols[c] === '状态') {
        th.title = '运行中=进程就绪；空闲=已启用的 lazy 插件按需启动、空闲退出以省资源（正常）；' +
          '已停用=用户主动停用（正常，不是故障）；异常=启动失败或非预期退出。';
      }
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = el('tbody');
    // 清理已不在列表里的勾选，避免批量条显示幽灵项。
    var live = Object.create(null);
    for (var i = 0; i < state.plugins.length; i++) {
      var plugin = state.plugins[i];
      if (!plugin || !plugin.id) continue;
      live[plugin.id] = true;
      tbody.appendChild(pluginRow(plugin));
    }
    Object.keys(picked).forEach(function (id) { if (!live[id]) delete picked[id]; });
    table.appendChild(tbody);
    box.appendChild(table);
    return box;
  }

  // 表头勾选后才出现的批量操作条：批量升级 / 批量启用 / 批量停用。
  // 批量停用可逆（随时再启用）→ 中性灰；批量升级走既有逐个确认流程，不新增后端。
  function renderBatchBar() {
    var bar = el('div', 'plugin-batch-bar');
    bar.id = 'kore-plugin-batch-bar';
    bar.hidden = true;
    var label = el('span', 'plugin-batch-count', '已选 0 个插件');
    label.id = 'kore-plugin-batch-count';
    bar.appendChild(label);

    var upBtn = el('button', 'btn', '批量升级');
    upBtn.type = 'button'; upBtn.id = 'kore-plugin-batch-upgrade';
    upBtn.setAttribute('data-batch-op', 'upgrade');
    upBtn.disabled = true;
    var pickedUpgrading = false;
    upBtn.addEventListener('click', function () {
      if (pickedUpgrading) return;
      pickedUpgrading = true;
      pickedNotice = '';
      upBtn.disabled = true;
      var status = document.getElementById('kore-plugin-batch-status');
      if (status) status.textContent = '正在刷新索引与插件列表…';
      // 与「一键全部升级」同一口径：先刷新再重算清单，每个插件用当前 latest_version；
      // 单条失败（含版本漂移）不中断队列，最终在批量条里列失败原因与最新版本。
      refreshStoreState().then(function (r) {
        if (!r.ok) {
          pickedUpgrading = false;
          pickedNotice = '刷新插件列表失败，批量升级未开始：' + refreshFailText(r);
          if (status) status.textContent = pickedNotice;
          syncBatchBar();
          return;
        }
        var ids = pickedIds().filter(function (id) { return !!currentUpgradeTarget(id); });
        if (!ids.length) {
          pickedUpgrading = false;
          pickedNotice = '所选插件均已是最新，无需升级';
          if (status) status.textContent = pickedNotice;
          syncBatchBar();
          return;
        }
        var index = 0, okCount = 0, failed = [];
        function step() {
          if (index >= ids.length) {
            pickedUpgrading = false;
            var summary = '批量升级完成：成功 ' + okCount + ' 个' +
              (failed.length ? '，失败 ' + failed.length + ' 个（原因与索引最新版本：' + failed.join('；') + '）' : '');
            pickedNotice = summary; // 重绘后回填，结果不随批量条重建丢失
            if (status) status.textContent = summary;
            // 只有失败才升顶部横幅；成功走批量条的绿色结果，避免「操作未完成」和「成功」同屏。
            state.pendingNotice = failed.length ? summary : '';
            loadDashboard();
            return;
          }
          var id = ids[index];
          var target = currentUpgradeTarget(id);
          if (!target) { index++; step(); return; }
          if (status) status.textContent = '正在升级 ' + (index + 1) + '/' + ids.length + ' · ' + id + '…';
          upgradePluginWithRetry(id, target).then(function (res) {
            if (res.ok) okCount++;
            else failed.push(upgradeFailLine(id, res));
            index++;
            step();
          });
        }
        step();
      });
    });
    bar.appendChild(upBtn);

    var enableBtn = el('button', 'btn', '批量启用');
    enableBtn.type = 'button'; enableBtn.id = 'kore-plugin-batch-enable';
    enableBtn.setAttribute('data-batch-op', 'enable');
    enableBtn.disabled = true;
    enableBtn.addEventListener('click', function () { batchLifecycle('enable'); });
    bar.appendChild(enableBtn);

    var disableBtn = el('button', 'btn plugin-batch-muted', '批量停用');
    disableBtn.type = 'button'; disableBtn.id = 'kore-plugin-batch-disable';
    disableBtn.setAttribute('data-batch-op', 'disable');
    disableBtn.title = '批量停用（可随时再启用）';
    disableBtn.disabled = true;
    disableBtn.addEventListener('click', function () { batchLifecycle('disable'); });
    bar.appendChild(disableBtn);

    var status = el('span', 'plugin-batch-status', '');
    status.id = 'kore-plugin-batch-status';
    status.setAttribute('role', 'status');
    if (pickedNotice) status.textContent = pickedNotice;
    bar.appendChild(status);
    return bar;
  }

  // 批量启停逐条发既有 enable/disable 请求，单条失败不中断其余；完成后刷新一次。
  function batchLifecycle(action) {
    var ids = pickedIds().filter(function (id) {
      var p = state.plugins.filter(function (x) { return x && x.id === id; })[0];
      return p && (action === 'enable' ? p.enabled !== true : p.enabled === true);
    });
    if (!ids.length) return;
    var status = document.getElementById('kore-plugin-batch-status');
    var done = 0, failed = [];
    ids.forEach(function (id) {
      var p = state.plugins.filter(function (x) { return x && x.id === id; })[0];
      writeJson(ENDPOINTS.plugins + '/' + encodeURIComponent(id) + '/' + action, {}).then(function (res) {
        done++;
        if (!res.ok) failed.push(id + '：' + describeError(res));
        if (done === ids.length) {
          if (status) status.textContent = '批量' + (action === 'enable' ? '启用' : '停用') + '完成：成功 ' +
            (ids.length - failed.length) + ' 个' + (failed.length ? '，失败 ' + failed.length + ' 个（' + failed.join('、') + '）' : '');
          loadDashboard();
        }
      }, function (err) {
        done++;
        failed.push(id + '：' + errText(err));
        if (done === ids.length) {
          if (status) status.textContent = '批量操作完成：成功 ' + (ids.length - failed.length) + ' 个，失败 ' + failed.length + ' 个';
          loadDashboard();
        }
      });
    });
  }

  // 插件状态计数：四态口径与 pluginStateTag 一致，汇总条与行内标签永远同一本账。
  // 顶部汇总条：已启用 N · 运行中 M · 空闲 K · 已停用 J —— 蓝色"空闲"不再被读成故障。
  function summaryBarText() {
    var c = pluginCounts();
    return '已启用 ' + fmtInt(c.enabled) + ' · 运行中 ' + fmtInt(c.running) +
      ' · 空闲 ' + fmtInt(c.idle) + ' · 已停用 ' + fmtInt(c.disabled);
  }

  // 顶部汇总条：N 个已安装 / M 个可升级 + 一键全部升级 + 批量进度。
  function upgradeSummaryPanel() {
    var up = upgradablePlugins();
    var box = el('div', 'store-upgrade-summary panel-upgrade-summary');
    box.id = 'kore-upgrade-summary';
    box.appendChild(el('span', 'store-upgrade-text',
      summaryBarText() + ' · 共 ' + fmtInt(state.plugins.length) + ' 个已安装，' + up.length + ' 个可升级'));
    var btn = el('button', 'btn btn-primary', '一键全部升级');
    btn.type = 'button';
    btn.id = 'kore-upgrade-all';
    if (upgradeBatch.running) btn.textContent = '升级中…';
    else if (!up.length) btn.textContent = '全部已是最新';
    btn.disabled = upgradeBatch.running || up.length === 0;
    btn.title = '逐个升级可升级插件（失败项会列出，不中断剩余升级）';
    btn.addEventListener('click', upgradeAll);
    box.appendChild(btn);

    var status = el('span', 'store-upgrade-status', '');
    status.id = 'kore-upgrade-status';
    status.setAttribute('role', 'status');
    if (upgradeBatch.running) {
      status.textContent = '正在升级 ' + Math.min(upgradeBatch.done + 1, upgradeBatch.total) +
        '/' + upgradeBatch.total + '…';
    } else if (upgradeBatch.message) {
      status.textContent = upgradeBatch.message;
      status.className = 'store-upgrade-status ' +
        (upgradeBatch.failed.length ? 'is-fail' : 'is-ok');
    }
    box.appendChild(status);
    // 结果区：失败项逐条列「原因 + 刷新后最新版本」，不只给一个失败数字。
    if (!upgradeBatch.running && upgradeBatch.failed.length) {
      var fails = el('div', 'store-upgrade-fails');
      fails.id = 'kore-upgrade-fails';
      fails.setAttribute('role', 'list');
      upgradeBatch.failed.forEach(function (line) {
        var item = el('div', 'store-upgrade-fail', line);
        item.setAttribute('role', 'listitem');
        fails.appendChild(item);
      });
      box.appendChild(fails);
    }
    return box;
  }

  function setUpgradeStatus(text) {
    var node = document.getElementById('kore-upgrade-status');
    if (node) node.textContent = text;
  }

  // 一键全部升级：先强制刷新索引 + 插件列表并重算可升级清单，再逐个串行升级。
  // 每个插件升级前取当前 latest_version（不用点击时的快照）；版本漂移/冲突刷新后重试一次；
  // 失败收集「原因 + 刷新后最新版本」后继续下一个，不中断队列。
  function upgradeAll() {
    if (upgradeBatch.running) return;
    upgradeBatch = { running: true, done: 0, total: 0, failed: [], skipped: [], retried: 0, message: '' };
    var allBtn = document.getElementById('kore-upgrade-all');
    if (allBtn) { allBtn.disabled = true; allBtn.textContent = '刷新中…'; }
    setUpgradeStatus('正在刷新索引与插件列表…');
    refreshStoreState().then(function (r) {
      if (!r.ok) {
        upgradeBatch.running = false;
        upgradeBatch.message = '刷新插件列表失败，批量升级未开始：' + refreshFailText(r);
        state.pendingNotice = upgradeBatch.message;
        loadDashboard();
        return;
      }
      var ids = upgradablePlugins().map(function (p) { return p.id; });
      upgradeBatch.total = ids.length;
      if (!ids.length) {
        upgradeBatch.running = false;
        upgradeBatch.message = '索引已刷新：当前没有可升级的插件（全部已是最新）。';
        state.pendingNotice = ''; // 非失败：顶部红色「操作未完成」横幅不该出现
        loadDashboard();
        return;
      }
      var index = 0;
      function finish() {
        upgradeBatch.running = false;
        upgradeBatch.message = '批量升级完成：成功 ' + upgradeBatch.done + ' 个' +
          (upgradeBatch.retried ? '（其中 ' + upgradeBatch.retried + ' 个经索引刷新后重试成功）' : '') +
          (upgradeBatch.skipped.length ? '，跳过 ' + upgradeBatch.skipped.length + ' 个（刷新后已是最新）' : '') +
          (upgradeBatch.failed.length ? '，失败 ' + upgradeBatch.failed.length + ' 个（原因见下方）' : '');
        // 只有失败才升顶部横幅；成功走汇总条绿色状态，避免「操作未完成」和「成功」同屏。
        state.pendingNotice = upgradeBatch.failed.length ? upgradeBatch.message : '';
        loadDashboard();
      }
      function step() {
        if (index >= ids.length) { finish(); return; }
        var id = ids[index];
        var target = currentUpgradeTarget(id);
        var plugin = pluginById(id);
        if (!target) {
          // 队列执行期间该插件已被升级/索引降级：跳过，不阻塞后面的插件。
          upgradeBatch.skipped.push(id);
          index++;
          step();
          return;
        }
        setUpgradeStatus('正在升级 ' + (index + 1) + '/' + upgradeBatch.total + ' · ' +
          id + '（v' + plugin.version + ' → v' + target + '）');
        upgradePluginWithRetry(id, target).then(function (res) {
          if (res.ok) {
            if (res.alreadyLatest) upgradeBatch.skipped.push(id);
            else {
              upgradeBatch.done++;
              if (res.retried) upgradeBatch.retried++;
            }
          } else {
            upgradeBatch.failed.push(upgradeFailLine(id, res));
          }
          index++;
          step();
        });
      }
      step();
    });
  }

  /* ===================== 插件 UI 桥（裁决40 / 41） =====================
     顶层设计：插件 UI 不进主壳 realm。生产环境 asset 必须独立 origin：
       frame.src = 'https://<asset-origin>/plugin-assets/<id>@<ver>/index.html'
       sandbox   = 'allow-scripts'（绝不授予同源沙箱许可，否则子帧可自行摘沙箱）
     本地 file:// 无法真跨站，故用 srcdoc + sandbox 模拟隔离边界：srcdoc 的
     origin 是 opaque 'null'，event.source 校验仍按 iframe.contentWindow 做。
     管理 API（/api/v1/plugins/* 等）永不进桥白名单——显式 method 白名单 +
     拒绝分支双保险；服务端 bus 的能力校验是权威，本桥只是兜底。 */
  var PluginBridge = (function () {
    'use strict';

    // 业务方法语法：单段、点分多段，或插件协议标准 <plugin-id>:<action>（冒号形态）。
    // 冒号分支必须放行——FRONTEND §4.3 与 PLUGIN-PROTOCOL 的标准调用形态即 echo:ping；
    // 后端 methodPattern 只认点分，HTTP 转发时由 forward() 把冒号转点分。
    var METHOD_RE = /^[a-z][a-z0-9_-]*(?:(?:\.|:)[a-z][a-z0-9_-]*)*$/;
    // 管理面形态一律拒绝：路径式 /api/...、plugins 段、生命周期动词。
    var ADMIN_RE = /^\/?(?:api(?:\/v\d+)?\/)?plugins(?:\/|$)|^\/?api\/|(?:^|[.:/])(?:enable|disable|install|uninstall|upgrade|remove)(?:$|[.:/])/i;
    var sessions = Object.create(null);
    var listening = false;

    function newId(prefix) {
      var bytes = new Uint8Array(16);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      var hex = '';
      for (var j = 0; j < bytes.length; j++) hex += ('0' + bytes[j].toString(16)).slice(-2);
      return prefix + '-' + hex;
    }

    function readCookie(name) {
      var parts = document.cookie ? document.cookie.split(';') : [];
      for (var i = 0; i < parts.length; i++) {
        var kv = parts[i].trim();
        if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
      }
      return '';
    }

    // <plugin-id>:<action> 或 <plugin-id>.<action> → 所需 capability。
    function requiredCapability(pluginId, method) {
      var sep = method.indexOf(':') >= 0 ? ':' : '.';
      var parts = method.split(sep);
      if (parts.length !== 2 || parts[0] !== pluginId) return null;
      return pluginId + ':' + parts[1];
    }

    function capabilityForDisplay(pluginId, grantedCapabilities) {
      for (var i = 0; i < grantedCapabilities.length; i++) {
        var value = grantedCapabilities[i];
        var parts = value.split(':');
        if (parts.length === 2 && parts[0] === pluginId && parts[1] !== '*') return value;
      }
      return '';
    }

    // 白名单 + 拒绝分支：只转发 <plugin-id>:<action>，且必须命中已授予能力。
    function methodAllowed(pluginId, method, grantedCapabilities) {
      if (typeof method !== 'string' || !METHOD_RE.test(method)) return false;
      if (ADMIN_RE.test(method)) return false;
      if (method.indexOf('kore.') === 0) return false; // 协议保留方法不对桥开放
      var cap = requiredCapability(pluginId, method);
      if (!cap) return false;
      var wildcard = pluginId + ':*';
      for (var i = 0; i < grantedCapabilities.length; i++) {
        if (grantedCapabilities[i] === cap || grantedCapabilities[i] === wildcard) return true;
      }
      return false;
    }

    // srcdoc 内的 RPC shim：暴露唯一入口 window.kore.invoke(method, params)。
    // 生产环境改为 asset 独立 origin 文档时，此 shim 由主壳在帧加载后注入。
    function srcdocFor(sessionId, demoMethod) {
      var sid = JSON.stringify(sessionId);
      var method = JSON.stringify(demoMethod);
      return [
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<title>plugin ui</title>',
        '<style>body{font:13px system-ui,sans-serif;padding:16px}button{min-height:44px;min-width:44px}</style>',
        '</head><body>',
        '<div>插件 UI 沙箱容器（独立 origin 边界模拟）</div>',
        '<button id="kore-probe" type="button">调用 ' + demoMethod + '</button>',
        '<div id="kore-out" role="status"></div>',
        '<script>(function(){',
        'var SID=' + sid + ';var seq=0;var pending={};',
        'window.kore={',
        'invoke:function(m,p){return new Promise(function(resolve,reject){',
        'var reqId="req-"+(++seq);pending[reqId]={resolve:resolve,reject:reject};',
        'var payload=p===undefined||p===null?{}:p;',
        'parent.postMessage({type:"kore:invoke",kind:"kore.invoke",sessionId:SID,reqId:reqId,req_id:reqId,method:m,params:payload,params_json:JSON.stringify(payload)},"*");',
        '});},',
        'onEvent:function(topic,fn){return function(){};}',
        '};',
        'window.addEventListener("message",function(ev){',
        'var d=ev.data;if(!d||typeof d!=="object")return;',
        'if(d.type!=="kore:response"&&d.kind!=="kore.result")return;',
        'var id=d.reqId||d.req_id;var p=pending[id];if(!p)return;delete pending[id];',
        'if(d.ok){p.resolve(d.result!==undefined?d.result:(d.result_json?JSON.parse(d.result_json):{}));}',
        'else{p.reject(new Error(d.error&&d.error.message?d.error.message:"invoke failed"));}',
        '});',
        'var probe=document.getElementById("kore-probe");',
        'probe.addEventListener("click",function(){',
        'window.kore.invoke(' + method + ',{}).then(function(r){',
        'document.getElementById("kore-out").textContent="OK "+JSON.stringify(r);',
        '},function(e){document.getElementById("kore-out").textContent="ERR "+e.message;});',
        '});',
        '})();<\/script>',
        '</body></html>'
      ].join('\n');
    }

    // 主壳经现有 HTTP bus 转发：写请求在主壳 realm 贴 CSRF 头与 cookie。
    function forward(session, method, params) {
      var httpMethod = method.replace(':', '.'); // echo:ping → echo.ping（后端 methodPattern 接受点分）
      var url = '/api/v1/invoke/' + encodeURIComponent(session.pluginId) + '/' + encodeURIComponent(httpMethod);
      var csrf = readCookie('kore_csrf');
      var init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(params)
      };
      if (csrf) init.headers['X-Kore-CSRF'] = csrf;
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, REQUEST_TIMEOUT_MS) : null;
      if (ctrl) init.signal = ctrl.signal;

      return fetch(url, init).then(function (res) {
        return res.text().then(function (raw) {
          if (timer !== null) clearTimeout(timer);
          if (!res.ok) {
            // 不把错误体压成字符串：code / detail.reason / hint 是插件 UI 分流渲染的依据，
            // 丢掉它们只能按 message 猜（E_NEED_ROOT 与 docker_missing 就会混成一句）。
            var errBody = {};
            try { errBody = raw ? JSON.parse(raw) : {}; } catch (e) { errBody = {}; }
            var invokeErr = new Error(errBody.message ? String(errBody.message) : ('HTTP ' + res.status + ' ' + raw.slice(0, 200)));
            invokeErr.code = errBody.code ? String(errBody.code) : '';
            invokeErr.detail = errBody.detail || '';
            invokeErr.hint = errBody.hint || '';
            invokeErr.reason = failureReason(invokeErr);
            invokeErr.status = res.status;
            throw invokeErr;
          }
          if (!raw) return {};
          try { return JSON.parse(raw); } catch (e) { return { raw: raw }; }
        });
      }, function (err) {
        if (timer !== null) clearTimeout(timer);
        throw err;
      });
    }

    function respond(session, reqId, method, params) {
      function reply(ok, result, error) {
        if (!session.frame) return;
        // 双写兼容：派发单 type/kore:response + FRONTEND §4.3 kind/kore.result。
        var body = { type: 'kore:response', kind: 'kore.result', reqId: reqId, req_id: reqId, ok: ok };
        if (ok) {
          body.result = result === undefined ? {} : result;
          body.result_json = JSON.stringify(body.result);
        } else {
          body.error = { code: error.code, message: error.message };
          if (error.detail) body.error.detail = error.detail;
          if (error.hint) body.error.hint = error.hint;
          if (error.reason) body.error.reason = error.reason;
        }
        session.frame.contentWindow.postMessage(body, '*');
      }

      if (!methodAllowed(session.pluginId, method, session.grantedCapabilities)) {
        reply(false, null, {
          code: 'E_UNAUTHORIZED',
          message: '方法 ' + String(method) + ' 不在桥白名单或未授予能力'
        });
        return;
      }
      forward(session, method, params || {}).then(
        function (result) { reply(true, result, null); },
        function (err) {
          // 后端错误码原样透传；只有真正的网络/桥错误才落到 E_INVOKE。
          reply(false, null, {
            code: (err && err.code) || 'E_INVOKE',
            message: err && err.message ? err.message : '调用失败',
            detail: err && err.detail ? err.detail : '',
            hint: err && err.hint ? err.hint : '',
            reason: err && err.reason ? err.reason : ''
          });
        }
      );
    }

    // 全局唯一 message 监听：source / origin / sessionId 三关全过才处理。
    function onMessage(event) {
      var data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type !== 'kore:invoke' && data.kind !== 'kore.invoke') return;
      var session = data.sessionId ? sessions[data.sessionId] : null;
      if (!session) return;
      if (!session.frame || event.source !== session.frame.contentWindow) return;
      // srcdoc 的 origin 为 'null'；生产 asset 独立 origin 时必须精确相等。
      if (session.assetOrigin === 'null') {
        if (event.origin !== 'null') return;
      } else if (event.origin !== session.assetOrigin) {
        return;
      }
      var reqId = data.reqId || data.req_id;
      if (typeof reqId !== 'string' || !reqId) return;
      var params = data.params;
      if (params === undefined && typeof data.params_json === 'string') {
        try { params = JSON.parse(data.params_json); } catch (e) { params = {}; }
      }
      respond(session, reqId, data.method, params);
    }

    function attach(host, spec) {
      if (!host || !spec || typeof spec.pluginId !== 'string' || !spec.pluginId) return null;
      var sessionId = newId('kore-s');
      var granted = Array.isArray(spec.grantedCapabilities) ? spec.grantedCapabilities.slice() : [];
      var demoMethod = capabilityForDisplay(spec.pluginId, granted);
      var frame = document.createElement('iframe');
      // 沙箱只给脚本能力，绝不授予同源许可（子帧不可自行摘沙箱）。
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('title', '插件 UI · ' + spec.pluginId);
      frame.className = 'plugin-frame';
      frame.setAttribute('srcdoc', srcdocFor(sessionId, demoMethod));

      sessions[sessionId] = {
        pluginId: spec.pluginId,
        version: spec.version || '',
        grantedCapabilities: granted,
        assetOrigin: 'null', // 生产环境 asset 独立 origin 时改为实际 origin
        frame: frame,
        sessionId: sessionId
      };
      if (!listening) {
        window.addEventListener('message', onMessage, false);
        listening = true;
      }
      host.appendChild(frame);
      return sessionId;
    }

    // 卸载顺序：移除帧 → 清 sessionId 映射与 source 引用，不留闭包（FRONTEND §4.5）。
    function teardown(sessionId) {
      var session = sessions[sessionId];
      if (!session) return;
      if (session.frame && session.frame.parentNode) {
        session.frame.parentNode.removeChild(session.frame);
      }
      session.frame = null;
      delete sessions[sessionId];
    }

    return { attach: attach, teardown: teardown, methodAllowed: methodAllowed };
  })();

  function renderPluginUis(content, pluginsResult) {
    var box = el('section', 'panel plugin-panel');
    var head = el('div', 'panel-head');
    head.appendChild(el('span', 'panel-title', '插件 UI（独立沙箱）'));
    box.appendChild(head);
    var list = el('div', 'plugin-ui-list');
    box.appendChild(list);

    if (!pluginsResult || pluginsResult.status !== 'fulfilled') {
      list.appendChild(el('div', 'notice-hint', '插件列表不可达，未挂载任何插件 UI。'));
      content.appendChild(box);
      return;
    }
    var data = pluginsResult.value || {};
    var items = Array.isArray(data.plugins) ? data.plugins : [];
    var mounted = 0;
    for (var i = 0; i < items.length; i++) {
      var plugin = items[i];
      // fail-closed：当前后端不返回 web / granted_capabilities；
      // 未显式声明 UI 入口和已授予能力的插件一律不建帧，首屏零注入。
      if (!plugin || plugin.enabled !== true || !plugin.web || typeof plugin.web.entry !== 'string') continue;
      var card = el('div', 'plugin-ui-card');
      card.appendChild(el('div', 'plugin-ui-title', (plugin.name || plugin.id) + ' · ' + plugin.id));
      var sessionId = PluginBridge.attach(card, {
        pluginId: plugin.id,
        version: plugin.version || '',
        grantedCapabilities: Array.isArray(plugin.granted_capabilities) ? plugin.granted_capabilities : []
      });
      if (!sessionId) {
        card.appendChild(el('div', 'notice-hint', 'UI 挂载失败'));
      } else {
        mounted++;
        var close = el('button', 'plugin-ui-close', '卸载 UI');
        close.type = 'button';
        close.addEventListener('click', (function (id, node) {
          return function () {
            PluginBridge.teardown(id);
            if (node.parentNode) node.parentNode.removeChild(node);
          };
        })(sessionId, card));
        card.appendChild(close);
      }
      list.appendChild(card);
    }
    if (mounted === 0) {
      list.appendChild(el('div', 'notice-hint', '暂无可展示的插件界面；插件界面会在需要时加载，不影响首屏速度。'));
    }
    content.appendChild(box);
  }

  function renderPluginsView(box) {
    ensurePluginUpgradeStyle();
    viewNotice(box);
    box.appendChild(renderPluginsPanel());
    // 插件 UI 面板按需出现：只有真有插件声明了 web.entry 才建区块。
    // 24 个 info.json 当前无一声明 web 字段 → 该面板此前是「永远空的死面板」，
    // 不删代码（桥接仍是 v1.1 的接入点），但也不再对用户展示一块永远没内容的区域。
    if (hasPluginWebUi()) {
      renderPluginUis(box, { status: 'fulfilled', value: { plugins: state.plugins } });
    }
    refreshPluginsView();
  }

  function hasPluginWebUi() {
    for (var i = 0; i < state.plugins.length; i++) {
      var p = state.plugins[i];
      if (p && p.enabled === true && p.web && typeof p.web.entry === 'string') return true;
    }
    return false;
  }

  // 壳缺席的降级单页：系统信息卡 → 插件表 → 插件 UI 面板，顺序与重构前一致。
  function renderLegacy(box) {
    ensurePluginUpgradeStyle();
    box.appendChild(renderInfoPanel());
    box.appendChild(renderPluginsPanel());
    renderPluginUis(box, { status: 'fulfilled', value: { plugins: state.plugins } });
  }

  window.KorePluginsView = { render: renderPluginsView, renderLegacy: renderLegacy };
})();
