/* kore 主壳 · 数据库表数据管理（web/db-tables.js，window.KoreDbTables）
   为什么单独一个文件：后端 db-mysql / db-postgres 0.7.0 已交付 10 个表操作方法
   （tables / tableRows / insertRow / updateRow / deleteRow / describeTable /
     indexes / createIndex / dropIndex / explain），但 web/db.js 对这批方法零调用——
   用户在界面上点不到表数据管理。本模块自包含补齐这条界面，不改 db.js 既有功能。

   域差异（本模块按 dbType 分流，统一对外形态）：
     · 表列表：MySQL tables 返回 [string]；PG 返回 [{schema,name,type,size_bytes,row_estimate}]。
     · 行数据：MySQL 值为 {kind,value}（null/string/number/bool）；PG 值为 {column,value,is_null}。
     · 行定位：MySQL update/delete 用 primary_key:[{column,op,value}]；PG 用 primary_key+key_value 两字段。
     · 过滤：MySQL IS NULL 用 op="=" + value.kind="null" 表达；PG 直接 op="IS NULL" / "IS NOT NULL"。
     · describeTable：MySQL 直接给 primary_key/indexes/foreign_keys/engine；PG 给 columns+constraints
       （主键/外键从 constraints 的 type=p/f 解析）。
     · createIndex 列：MySQL [{column,sub_part}]；PG [string]。
     · explain：MySQL 返回表格 rows；PG 返回 plan 文本行（缩进 + 成本 + 行数）。

   易用性：零框架 / 零 CDN / 零外链 / 零轮询；RPC 走 fetch + CSRF（照搬 db.js 的 invokeAt 形态），
   不打印口令、不拼裸 SQL（标识符都由后端白名单校验，前端只转义展示）。触摸目标 ≥44px，
   手机端表格横向滚动 + 卡片式降级（窄视口自动卡片、可手动切换）。写操作两级确认由后端裁决，
   前端把 code + message 原文与「怎么办」可读呈现，不重写后端校验。
   对外暴露 window.KoreDbTables.render(container)；接口同壳的视图模块（render 契约）。 */
(function () {
  'use strict';

  var MYSQL = 'db-mysql';
  var PG = 'db-postgres';
  var PAGE_SIZES = [20, 50, 100];

  // 列类型 → 表单控件形态（新增/编辑行时按 describeTable 的 data_type 匹配）。
  var NUMERIC_TYPES = /^(int|integer|bigint|smallint|mediumint|tinyint|numeric|decimal|real|double|float|serial|bigserial|smallserial|money|double precision)/i;
  var DATE_TYPES = /^(date|datetime|timestamp|time)/i;
  var BOOL_TYPES = /^(bool|boolean|tinyint\(1\))/i;
  var TEXT_TYPES = /(text|blob|json|jsonb|xml|enum|set|char|varchar|character|binary|varbinary)/i;

  var CSS = '.kdbx{font-size:var(--kore-font-13)}' +
    '.kdbx-bar{display:flex;align-items:flex-end;gap:var(--kore-space-2);flex-wrap:wrap;' +
    'padding:var(--kore-space-3) var(--kore-space-4)}' +
    '.kdbx-field{display:flex;flex-direction:column;gap:var(--kore-space-1);min-width:140px}' +
    '.kdbx-label{font-size:var(--kore-font-12);color:var(--kore-text-3)}' +
    '.kdbx-field select,.kdbx-field input,.kdbx-field textarea{min-height:var(--kore-touch);' +
    'padding:0 var(--kore-space-2);background:var(--kore-bg-1);border:1px solid var(--kore-border-1);' +
    'border-radius:var(--kore-radius-control);color:var(--kore-text-1);font-size:var(--kore-font-13)}' +
    '.kdbx-field textarea{min-height:80px;padding-top:var(--kore-space-2)}' +
    '.kdbx-bar .btn{min-height:var(--kore-touch);padding:0 var(--kore-space-3)}' +
    '.kdbx-notice{margin:0 var(--kore-space-4) var(--kore-space-2);padding:var(--kore-space-2) var(--kore-space-3);' +
    'border-radius:var(--kore-radius-control);font-size:var(--kore-font-13);word-break:break-word}' +
    '.kdbx-notice.ok{color:var(--kore-success);border:1px solid var(--kore-success)}' +
    '.kdbx-notice.warn{color:var(--kore-danger);border:1px solid var(--kore-danger)}' +
    '.kdbx-notice.info{color:var(--kore-text-2);border:1px solid var(--kore-border-1)}' +
    '.kdbx-empty{padding:var(--kore-space-6);text-align:center;color:var(--kore-text-3)}' +
    '.kdbx-empty .btn{margin-top:var(--kore-space-3)}' +
    '.kdbx-table-list{list-style:none;margin:0;padding:0 var(--kore-space-4)}' +
    '.kdbx-table-list li{display:flex;align-items:center;gap:var(--kore-space-2);min-height:var(--kore-touch);' +
    'padding:0 var(--kore-space-2);border-top:1px solid var(--kore-border-2);cursor:pointer}' +
    '.kdbx-table-list li:first-child{border-top:none}' +
    '.kdbx-table-list li:hover{background:var(--kore-bg-2)}' +
    '.kdbx-table-name{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--kore-text-1);font-weight:600}' +
    '.kdbx-table-meta{color:var(--kore-text-3);font-size:var(--kore-font-12);margin-left:auto}' +
    '.kdbx-tabs{display:flex;gap:var(--kore-space-1);padding:0 var(--kore-space-4);border-bottom:1px solid var(--kore-border-1);overflow-x:auto}' +
    '.kdbx-tab{min-height:var(--kore-touch);padding:0 var(--kore-space-3);border:none;background:none;' +
    'color:var(--kore-text-2);font-size:var(--kore-font-13);cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}' +
    '.kdbx-tab.is-active{color:var(--kore-text-1);border-bottom-color:var(--kore-accent,var(--kore-success));font-weight:600}' +
    '.kdbx-body{padding:var(--kore-space-3) var(--kore-space-4)}' +
    '.kdbx-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control)}' +
    '.kdbx-grid{width:100%;border-collapse:collapse;font-size:var(--kore-font-13)}' +
    '.kdbx-grid th,.kdbx-grid td{padding:var(--kore-space-2);border-bottom:1px solid var(--kore-border-2);text-align:left;white-space:nowrap}' +
    '.kdbx-grid th{color:var(--kore-text-2);font-weight:600;cursor:pointer;user-select:none;position:sticky;top:0;background:var(--kore-bg-1)}' +
    '.kdbx-grid th.sort-asc::after{content:" ▲";font-size:10px}' +
    '.kdbx-grid th.sort-desc::after{content:" ▼";font-size:10px}' +
    '.kdbx-grid tr:hover td{background:var(--kore-bg-2)}' +
    '.kdbx-grid td.cell-null{color:var(--kore-text-3);font-style:italic}' +
    '.kdbx-grid td.cell-num{font-variant-numeric:tabular-nums}' +
    '.kdbx-grid tr.row-changed td{background:rgba(63,185,80,.12)}' +
    '.kdbx-row-ops{display:flex;gap:var(--kore-space-1);flex-wrap:wrap}' +
    '.kdbx-row-ops .btn{min-height:var(--kore-touch);padding:0 var(--kore-space-2)}' +
    '.kdbx-pager{display:flex;align-items:center;gap:var(--kore-space-2);flex-wrap:wrap;margin-top:var(--kore-space-3)}' +
    '.kdbx-pager .btn{min-height:var(--kore-touch);padding:0 var(--kore-space-3)}' +
    '.kdbx-pager select{min-height:var(--kore-touch)}' +
    '.kdbx-filter{margin-bottom:var(--kore-space-3);display:flex;flex-direction:column;gap:var(--kore-space-2)}' +
    '.kdbx-filter-row{display:flex;align-items:center;gap:var(--kore-space-2);flex-wrap:wrap}' +
    '.kdbx-filter-row select,.kdbx-filter-row input{min-height:var(--kore-touch);padding:0 var(--kore-space-2);' +
    'background:var(--kore-bg-1);border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control);color:var(--kore-text-1)}' +
    '.kdbx-filter-row input{flex:1;min-width:120px}' +
    '.kdbx-card{display:grid;gap:var(--kore-space-2)}' +
    '.kdbx-card-row{border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control);padding:var(--kore-space-3)}' +
    '.kdbx-card-row dl{margin:0;display:grid;grid-template-columns:110px 1fr;gap:var(--kore-space-1)}' +
    '.kdbx-card-row dt{color:var(--kore-text-3);font-size:var(--kore-font-12)}' +
    '.kdbx-card-row dd{margin:0;word-break:break-word}' +
    '.kdbx-card-row.row-changed{border-color:var(--kore-success)}' +
    '.kdbx-overlay{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;z-index:200;overflow:auto;padding:var(--kore-space-4)}' +
    '.kdbx-modal{background:var(--kore-bg-1);border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control);' +
    'padding:var(--kore-space-4);width:100%;max-width:640px;box-shadow:0 12px 32px rgba(0,0,0,.4)}' +
    '.kdbx-modal h3{margin:0 0 var(--kore-space-3);font-size:var(--kore-font-16)}' +
    '.kdbx-form{display:grid;gap:var(--kore-space-3)}' +
    '.kdbx-form-row{display:flex;flex-direction:column;gap:var(--kore-space-1)}' +
    '.kdbx-form-row label{font-size:var(--kore-font-12);color:var(--kore-text-2);display:flex;gap:var(--kore-space-2);align-items:center;flex-wrap:wrap}' +
    '.kdbx-form-row input,.kdbx-form-row select,.kdbx-form-row textarea{min-height:var(--kore-touch);padding:0 var(--kore-space-2);' +
    'background:var(--kore-bg-0);border:1px solid var(--kore-border-1);border-radius:var(--kore-radius-control);color:var(--kore-text-1)}' +
    '.kdbx-form-row textarea{min-height:80px;padding-top:var(--kore-space-2)}' +
    '.kdbx-form-row .hint{color:var(--kore-text-3);font-size:var(--kore-font-12)}' +
    '.kdbx-form-actions{display:flex;gap:var(--kore-space-2);justify-content:flex-end;flex-wrap:wrap}' +
    '.kdbx-form-actions .btn{min-height:var(--kore-touch);padding:0 var(--kore-space-3)}' +
    '.kdbx-pk{color:var(--kore-warning,var(--kore-text-2));font-size:var(--kore-font-12)}' +
    '.kdbx-confirm{display:flex;flex-direction:column;gap:var(--kore-space-2);margin-top:var(--kore-space-3)}' +
    '.kdbx-plan{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--kore-font-12);' +
    'white-space:pre;overflow-x:auto;background:var(--kore-bg-0);border:1px solid var(--kore-border-1);' +
    'border-radius:var(--kore-radius-control);padding:var(--kore-space-3);line-height:1.6}' +
    '@media (max-width:640px){.kdbx-bar{padding:var(--kore-space-2)}' +
    '.kdbx-body{padding:var(--kore-space-2)}.kdbx-field{min-width:0;flex:1}}';

  var SEQ = 0;
  function nextId() { SEQ += 1; return 'kdbx' + SEQ; }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function add(parent, child) { parent.appendChild(child); return child; }
  function on(node, fn) { node.addEventListener('click', fn); return node; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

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
      var kv = parts[i].trim();
      if (kv.indexOf(name + '=') === 0) return decodeURIComponent(kv.slice(name.length + 1));
    }
    return '';
  }

  // 域前缀：MySQL → db-mysql.<verb>，PG → db-postgres.<verb>（裸动词后端 E_NOTFOUND）。
  function apiFor(dbType) { return '/api/v1/invoke/' + dbType + '/'; }
  function methodFor(dbType, action) { return dbType + '.' + action; }

  function invoke(dbType, action, params) {
    var token = cookie('kore_csrf');
    if (!token) return Promise.reject(new Error('缺少 CSRF 令牌，请刷新页面或重新登录'));
    return fetch(apiFor(dbType) + methodFor(dbType, action), {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kore-CSRF': token },
      body: JSON.stringify(params || {})
    }).then(function (res) {
      return res.text().then(function (raw) {
        var data = {};
        if (raw) { try { data = JSON.parse(raw); } catch (e) { data = { raw: raw }; } }
        if (!res.ok) {
          var err = new Error((data.code ? data.code + '：' : '') +
            (data.message || ('请求失败（HTTP ' + res.status + '）')));
          err.code = data.code || '';
          throw err;
        }
        return data;
      });
    });
  }

  // 错误 → 可读「怎么办」：E_UNSUPPORTED / E_INVALID / E_UNAUTHORIZED 给下一步。
  function errHint(err) {
    var code = err && err.code ? err.code : '';
    var msg = err && err.message ? err.message : String(err);
    if (code === 'E_UNSUPPORTED') {
      return msg + '。怎么办：请确认数据库服务端已安装可用的命令行客户端（mysql/psql），或在插件设置里指定客户端路径。';
    }
    if (code === 'E_UNAUTHORIZED') {
      return msg + '。怎么办：写操作需要管理员能力，请确认当前账号已授予 system:admin。';
    }
    if (code === 'E_INVALID') return msg + '。怎么办：请按提示修正输入后重试。';
    return msg;
  }

  function fmtBytes(n) {
    if (n === null || n === undefined || typeof n !== 'number' || n < 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KiB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MiB';
    return (n / 1024 / 1024 / 1024).toFixed(2) + ' GiB';
  }

  function cellText(v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'object') {
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }
    return String(v);
  }

  // ── 状态 ──────────────────────────────────────────────────────────────────
  function fresh() {
    return {
      dbType: (function () { try { return localStorage.getItem('kore.db.type') === 'postgres' ? PG : MYSQL; } catch (e) { return MYSQL; } })(),
      instances: [], instHint: '', selected: '', connErr: '',
      dbs: [], selectedDb: '', dbErr: '',
      tables: [], tablesErr: '', tablesBusy: false,
      activeTable: null, // { name, schema }（PG 记录 schema）
      rows: [], columns: [], count: 0, page: 1, pageSize: 20, truncated: false,
      rowsBusy: false, rowsErr: '',
      order: [], where: [],
      schema: null, schemaErr: '', // describeTable 结果
      indexes: null, indexesErr: '',
      plan: null, planErr: '', planBusy: false,
      activeTab: 'rows', // rows | structure | plan
      viewCard: null, // 是否卡片视图（null=按视口自动）
      highlight: {}, // 主键值 → true（操作后高亮）
      destroyed: false,
      hosts: {} // 各区域 DOM 宿主
    };
  }

  function isPg(S) { return S.dbType === PG; }

  // 主键列名列表：MySQL 直接给；PG 从 constraints 解析 type=p。
  function pkColumns(S) {
    if (!S.schema) return [];
    if (S.schema.primary_key && S.schema.primary_key.length) return S.schema.primary_key;
    var pk = [];
    (S.schema.constraints || []).forEach(function (c) {
      if (c.type === 'p' && c.columns) pk = c.columns.split(',').map(function (s) { return s.trim(); });
    });
    return pk;
  }

  // 描述列（PG 与 MySQL 统一成 { name, data_type, nullable, default, comment }）。
  function describeColumns(S) {
    if (!S.schema) return [];
    if (Array.isArray(S.schema.columns)) {
      return S.schema.columns.map(function (c) {
        return {
          name: c.name,
          data_type: c.data_type || c.column_type || '',
          column_type: c.column_type || '',
          nullable: !!c.nullable,
          default: c.default !== undefined && c.default !== null ? c.default : c.default_value,
          // extra：MySQL 的 auto_increment / DEFAULT_GENERATED；PG 的无此字段。
          // 自增列在「新增行」时不能提交值（提交空串会被判 number 非法，提交数字又会顶掉自增）。
          extra: c.extra || '',
          comment: c.comment || ''
        };
      });
    }
    return [];
  }

  // resolveAuto：判断该列是否「数据库自动生成」（MySQL auto_increment / 默认值由库里算）。
  // 这类列在新增行时不提交，编辑行只读——否则空值会被判 number 非法，或顶掉自增值。
  function resolveAuto(c) {
    var extra = String(c.extra || '').toLowerCase();
    if (extra.indexOf('auto_increment') >= 0) return true;
    var dt = String(c.data_type || '').toLowerCase();
    if (dt === 'serial' || dt === 'bigserial' || dt === 'smallserial') return true;
    return false;
  }

  // 索引列归一：MySQL 的 columns 是 [{column,sub_part}]，PG 是字符串，describeTable 可能是字符串。
  // 不归一会让界面直接显示 "[object Object]"（真实缺陷，E2E #19 抓到）。
  function indexColumnText(cols) {
    if (typeof cols === 'string') return cols;
    if (Array.isArray(cols)) {
      return cols.map(function (c) {
        if (c === null || c === undefined) return '';
        if (typeof c === 'string') return c;
        if (typeof c === 'object') return c.column || c.name || '';
        return String(c);
      }).filter(function (x) { return x !== ''; }).join(', ');
    }
    return '';
  }

  // normalizeIndexes 把「indexes 接口返回」与「describeTable.indexes」统一成
  // { name, unique, primary, type, columns(string), definition }。
  // primary 判定：MySQL 的主键索引名恒为 PRIMARY；PG 由 definition/primary 字段给出。
  function normalizeIndexes(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (ix) {
      if (!ix || typeof ix !== 'object') return null;
      var name = ix.name || '';
      if (!name) return null;
      var isPrimary = ix.primary === true || String(name).toUpperCase() === 'PRIMARY';
      return {
        name: name,
        unique: !!ix.unique,
        primary: isPrimary,
        type: ix.type || '',
        columns: indexColumnText(ix.columns),
        definition: ix.definition || ''
      };
    }).filter(Boolean);
  }

  function describeIndexes(S) {
    if (!S.schema) return [];
    return normalizeIndexes(S.schema.indexes);
  }

  // ── 渲染 ──────────────────────────────────────────────────────────────────
  function render(container) {
    injectCss();
    var S = fresh();
    container.classList.add('kdbx');
    container.appendChild(el('div', 'kdbx-bar', '')); // 顶栏
    container.appendChild(el('div', 'kdbx-notice-host'));
    container.appendChild(el('div', 'kdbx-main'));

    S.hosts.bar = container.querySelector('.kdbx-bar');
    S.hosts.notice = container.querySelector('.kdbx-notice-host');
    S.hosts.main = container.querySelector('.kdbx-main');

    paintBar(S);
    loadInstances(S);

    return {
      destroy: function () {
        S.destroyed = true;
        clear(container);
      }
    };
  }

  function injectCss() {
    if (document.getElementById('kdbx-css')) return;
    var st = document.createElement('style');
    st.id = 'kdbx-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function notice(S, text, tone) {
    if (!S.hosts.notice || S.destroyed) return;
    clear(S.hosts.notice);
    S.hosts.notice.appendChild(el('div', 'kdbx-notice ' + (tone || 'info'), text));
  }

  function paintBar(S) {
    var bar = S.hosts.bar;
    clear(bar);

    var typeF = add(bar, el('div', 'kdbx-field'));
    add(typeF, el('span', 'kdbx-label', tr('dbTables.type', '数据库类型')));
    var typeSel = add(typeF, el('select'));
    [MYSQL, PG].forEach(function (t) {
      var o = add(typeSel, el('option', '', t === MYSQL ? 'MySQL' : 'PostgreSQL'));
      o.value = t;
      if (S.dbType === t) o.selected = true;
    });
    typeSel.addEventListener('change', function () {
      S.dbType = typeSel.value;
      try { localStorage.setItem('kore.db.type', typeSel.value === PG ? 'postgres' : 'mysql'); } catch (e) {}
      resetConn(S);
      paintBar(S);
      loadInstances(S);
    });

    var connF = add(bar, el('div', 'kdbx-field'));
    add(connF, el('span', 'kdbx-label', tr('dbTables.conn', '连接')));
    var connSel = add(connF, el('select'));
    connSel.setAttribute('aria-label', tr('dbTables.conn', '连接'));
    add(connSel, el('option', '', tr('dbTables.connHint', '选择连接')));
    S.instances.forEach(function (it) {
      var o = add(connSel, el('option', '', it.name));
      o.value = it.name;
      if (S.selected === it.name) o.selected = true;
    });
    connSel.addEventListener('change', function () {
      S.selected = connSel.value;
      S.dbs = []; S.selectedDb = ''; S.tables = []; S.activeTable = null;
      S.rows = []; S.schema = null; S.indexes = null; S.plan = null;
      paintBar(S); paintMain(S);
      loadDbs(S);
    });

    if (S.dbs.length || S.selected) {
      var dbF = add(bar, el('div', 'kdbx-field'));
      add(dbF, el('span', 'kdbx-label', tr('dbTables.db', '数据库')));
      var dbSel = add(dbF, el('select'));
      dbSel.setAttribute('aria-label', tr('dbTables.db', '数据库'));
      add(dbSel, el('option', '', tr('dbTables.dbHint', '选择数据库')));
      S.dbs.forEach(function (d) {
        var name = typeof d === 'string' ? d : d.name;
        var o = add(dbSel, el('option', '', name));
        o.value = name;
        if (S.selectedDb === name) o.selected = true;
      });
      dbSel.addEventListener('change', function () {
        S.selectedDb = dbSel.value;
        S.tables = []; S.activeTable = null;
        S.rows = []; S.schema = null; S.indexes = null; S.plan = null;
        paintMain(S);
        if (S.selectedDb) loadTables(S);
      });
    }

    var refresh = add(bar, el('button', 'btn btn-ghost', tr('dbTables.refresh', '刷新')));
    refresh.type = 'button';
    refresh.addEventListener('click', function () { loadInstances(S); });
  }

  function resetConn(S) {
    S.instances = []; S.instHint = ''; S.selected = ''; S.connErr = '';
    S.dbs = []; S.selectedDb = ''; S.tables = []; S.activeTable = null;
    S.rows = []; S.schema = null; S.indexes = null; S.plan = null;
  }

  function loadInstances(S) {
    notice(S, tr('dbTables.loadingConn', '正在加载…'), 'info');
    invoke(S.dbType, 'instances', {}).then(function (data) {
      if (S.destroyed) return;
      S.instances = data.instances || [];
      S.instHint = data.hint || '';
      notice(S, '');
      if (S.instances.length) {
        S.selected = S.instances[0].name;
        paintBar(S);
        loadDbs(S);
      } else {
        paintBar(S);
        paintMain(S);
      }
    }, function (err) {
      if (S.destroyed) return;
      S.connErr = errHint(err);
      notice(S, S.connErr, 'warn');
      paintBar(S);
      paintMain(S);
    });
  }

  // loadDbs 拉库列表；用发起时的 selected 做竞态守卫，用户快速切换连接时丢弃旧响应。
  function loadDbs(S) {
    var name = S.selected;
    if (!name) return;
    invoke(S.dbType, 'databases', { instance: name }).then(function (data) {
      if (S.destroyed || S.selected !== name) return;
      S.dbs = (data.databases || []).filter(function (d) { return typeof d === 'string' ? !!d : !!d.name; });
      paintBar(S);
      paintMain(S);
    }, function (err) {
      if (S.destroyed || S.selected !== name) return;
      S.dbErr = errHint(err);
      notice(S, S.dbErr, 'warn');
      paintBar(S);
      paintMain(S);
    });
  }

  function loadTables(S) {
    S.tablesBusy = true;
    paintMain(S);
    var params = { instance: S.selected, database: S.selectedDb };
    if (isPg(S)) params.schema = '';
    invoke(S.dbType, 'tables', params).then(function (data) {
      if (S.destroyed) return;
      S.tablesBusy = false;
      S.tables = isPg(S) ? (data.tables || []) : (data.tables || []).map(function (n) { return { name: n }; });
      paintMain(S);
    }, function (err) {
      if (S.destroyed) return;
      S.tablesBusy = false;
      S.tablesErr = errHint(err);
      notice(S, S.tablesErr, 'warn');
      paintMain(S);
    });
  }

  function openTable(S, t) {
    S.activeTable = { name: t.name, schema: isPg(S) ? (t.schema || 'public') : '' };
    S.rows = []; S.columns = []; S.count = 0; S.page = 1;
    S.order = []; S.where = [];
    S.schema = null; S.indexes = null; S.plan = null;
    S.highlight = {};
    S.activeTab = 'rows';
    paintMain(S);
    loadSchema(S);
    loadRows(S);
    loadIndexes(S);
  }

  function loadSchema(S) {
    if (!S.activeTable) return;
    var params = { instance: S.selected, database: S.selectedDb, table: S.activeTable.name };
    if (isPg(S)) params.schema = S.activeTable.schema;
    invoke(S.dbType, 'describeTable', params).then(function (data) {
      if (S.destroyed || !S.activeTable || S.activeTable.name !== params.table) return;
      S.schema = data;
      paintMain(S);
    }, function (err) {
      if (S.destroyed) return;
      S.schemaErr = errHint(err);
      paintMain(S);
    });
  }

  function loadRows(S) {
    if (!S.activeTable) return;
    S.rowsBusy = true;
    S.rowsErr = '';
    var params = {
      instance: S.selected, database: S.selectedDb, table: S.activeTable.name,
      page: S.page, page_size: S.pageSize
    };
    if (isPg(S)) params.schema = S.activeTable.schema;
    if (S.where.length) params.where = toWhereParams(S);
    if (S.order.length) params.order = S.order.slice();
    repaintRowsBody(S);
    invoke(S.dbType, 'tableRows', params).then(function (data) {
      if (S.destroyed || !S.activeTable || S.activeTable.name !== params.table) return;
      S.rowsBusy = false;
      S.columns = data.columns || [];
      S.rows = data.rows || [];
      S.count = typeof data.count === 'number' ? data.count : 0;
      S.page = data.page || S.page;
      S.pageSize = data.page_size || S.pageSize;
      S.truncated = !!data.truncated;
      repaintRows(S);
    }, function (err) {
      if (S.destroyed) return;
      S.rowsBusy = false;
      S.rowsErr = errHint(err);
      repaintRows(S);
    });
  }

  // repaintRowsBody 只重绘「表格/卡片 + 分页」区，不动筛选器（输入焦点不丢）。
  function repaintRowsBody(S) {
    if (!S.hosts.rowsHost || !S.hosts.rowsHost.isConnected) return;
    clear(S.hosts.rowsHost);
    paintFilter(S, S.hosts.rowsHost);
    paintRowsBody(S, S.hosts.rowsHost);
  }

  // 过滤条件 → 域相关入参。
  function toWhereParams(S) {
    if (isPg(S)) {
      return S.where.map(function (w) {
        if (w.op === 'IS NULL' || w.op === 'IS NOT NULL') return { column: w.column, op: w.op };
        return { column: w.column, op: w.op, value: w.value };
      });
    }
    return S.where.map(function (w) {
      if (w.op === 'IS NULL') return { column: w.column, op: '=', value: { kind: 'null', value: '' } };
      if (w.op === 'IS NOT NULL') return { column: w.column, op: '!=', value: { kind: 'null', value: '' } };
      return { column: w.column, op: w.op, value: kindedValue(w.value, colTypeOf(S, w.column)) };
    });
  }

  function colTypeOf(S, col) {
    var cols = describeColumns(S);
    for (var i = 0; i < cols.length; i++) if (cols[i].name === col) return cols[i].data_type;
    return '';
  }

  // 把编辑输入值转成域相关行值。
  function kindedValue(text, dataType) {
    if (NUMERIC_TYPES.test(dataType)) return { kind: 'number', value: String(text).trim() };
    if (BOOL_TYPES.test(dataType)) {
      var b = String(text).trim();
      return { kind: 'bool', value: (b === 'true' || b === '1' || b === '1') ? 'true' : 'false' };
    }
    return { kind: 'string', value: String(text) };
  }

  function loadIndexes(S) {
    if (!S.activeTable) return;
    var params = { instance: S.selected, database: S.selectedDb, table: S.activeTable.name };
    if (isPg(S)) params.schema = S.activeTable.schema;
    invoke(S.dbType, 'indexes', params).then(function (data) {
      if (S.destroyed || !S.activeTable) return;
      S.indexes = data.indexes || [];
      paintMain(S);
    }, function (err) {
      if (S.destroyed) return;
      S.indexesErr = errHint(err);
      paintMain(S);
    });
  }

  // ── 主区 ──────────────────────────────────────────────────────────────────
  function paintMain(S) {
    if (!S.hosts.main || S.destroyed) return;
    var main = S.hosts.main;
    clear(main);
    if (!S.selected) {
      main.appendChild(emptyState(S, tr('dbTables.noConn', '尚未选择数据库连接'),
        tr('dbTables.noConnHint', '请先选择连接与数据库，再管理表数据。')));
      return;
    }
    if (!S.selectedDb) {
      main.appendChild(emptyState(S, tr('dbTables.noDb', '尚未选择数据库'),
        tr('dbTables.noDbHint', '请在上方选择一个数据库。')));
      return;
    }
    if (!S.activeTable) {
      paintTableList(S, main);
      return;
    }
    // 表详情：标题 + tab 条 + 内容。
    var title = add(main, el('div', 'kdbx-title', ''));
    add(title, el('span', 'kdbx-table-name', S.activeTable.name));
    if (S.activeTable.schema) add(title, el('span', 'kdbx-table-meta', S.activeTable.schema));
    var back = add(title, el('button', 'btn btn-ghost', tr('dbTables.back', '← 表列表')));
    back.type = 'button';
    back.addEventListener('click', function () {
      S.activeTable = null; S.rows = []; S.schema = null; S.indexes = null; S.plan = null;
      paintMain(S);
    });

    var tabs = add(main, el('div', 'kdbx-tabs'));
    ['rows', 'structure', 'plan'].forEach(function (k) {
      var b = add(tabs, el('button', 'kdbx-tab' + (S.activeTab === k ? ' is-active' : ''),
        tr('dbTables.tab.' + k, { rows: '数据', structure: '结构', plan: '执行计划' }[k])));
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', S.activeTab === k ? 'true' : 'false');
      b.addEventListener('click', function () {
        S.activeTab = k;
        paintMain(S);
      });
    });

    var body = add(main, el('div', 'kdbx-body'));
    if (S.activeTab === 'rows') paintRows(S, body);
    else if (S.activeTab === 'structure') paintStructure(S, body);
    else paintPlan(S, body);
  }

  // 空状态必须带下一步动作（USABILITY 原则 ④）：默认动作是滚回顶部选连接/库，
  // 并聚焦对应下拉，让用户知道「然后该点哪」。
  function emptyState(S, title, hint, actionLabel, actionFn) {
    var d = el('div', 'empty-state kdbx-empty');
    add(d, el('p', '', title));
    if (hint) add(d, el('p', 'muted', hint));
    var b = add(d, el('button', 'btn btn-primary', actionLabel || tr('dbTables.pickConn', '去选择连接 / 数据库')));
    b.type = 'button';
    b.addEventListener('click', function () {
      if (typeof actionFn === 'function') { actionFn(); return; }
      if (S.hosts.bar && S.hosts.bar.scrollIntoView) {
        S.hosts.bar.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      var sel = S.hosts.bar && S.hosts.bar.querySelector('select');
      if (sel && sel.focus) sel.focus();
    });
    return d;
  }

  function paintTableList(S, host) {
    if (S.tablesBusy) {
      host.appendChild(el('div', 'kdbx-empty', tr('dbTables.loadingTables', '正在加载表列表…')));
      return;
    }
    if (S.tablesErr) {
      var e = el('div', 'kdbx-empty');
      add(e, el('p', '', S.tablesErr));
      host.appendChild(e);
      return;
    }
    if (!S.tables.length) {
      host.appendChild(emptyState(S, tr('dbTables.noTable', '该数据库暂无表'),
        tr('dbTables.noTableHint', '可先在「SQL 写入」页建表，再回到本页管理数据。'),
        tr('dbTables.reloadTables', '重新加载表列表'), function () { loadTables(S); }));
      return;
    }
    var ul = add(host, el('ul', 'kdbx-table-list'));
    S.tables.forEach(function (t) {
      var li = add(ul, el('li'));
      var nm = add(li, el('span', 'kdbx-table-name', t.name));
      var meta = [];
      if (isPg(S)) {
        if (t.type) meta.push(t.type);
        if (typeof t.row_estimate === 'number' && t.row_estimate >= 0) meta.push(tr('dbTables.rowsEst', '约 {x} 行', { x: t.row_estimate }));
      }
      var m = add(li, el('span', 'kdbx-table-meta', meta.join(' · ')));
      li.addEventListener('click', function () { openTable(S, t); });
    });
  }

  // ── 数据 tab ─────────────────────────────────────────────────────────────
  // 分区宿主：paintRows 只建一次容器，后续刷新清空并重建内部（避免重复堆叠 DOM）。
  function paintRows(S, host) {
    S.hosts.rowsBodyHost = null; // 换表/换 tab 重建时丢弃旧子容器引用
    S.hosts.rowsHost = add(host, el('div', 'kdbx-rows'));
    repaintRows(S);
  }

  function repaintRows(S) {
    var host = S.hosts.rowsHost;
    if (!host || S.destroyed || !host.isConnected) return;
    clear(host);
    // 视图切换按钮
    var toolbar = add(host, el('div', 'kdbx-filter-row'));
    var cardNow = S.viewCard === null ? isNarrow() : S.viewCard;
    var viewBtn = add(toolbar, el('button', 'btn btn-ghost',
      cardNow ? tr('dbTables.viewTable', '表格视图') : tr('dbTables.viewCard', '卡片视图')));
    viewBtn.type = 'button';
    viewBtn.addEventListener('click', function () {
      S.viewCard = !(S.viewCard === null ? isNarrow() : S.viewCard);
      repaintRows(S);
    });

    paintFilter(S, host);
    paintRowsBody(S, host);
  }

  function isNarrow() {
    return typeof window.matchMedia === 'function' && window.matchMedia('(max-width:640px)').matches;
  }

  function paintFilter(S, host) {
    var wrap = add(host, el('div', 'kdbx-filter'));
    var head = add(wrap, el('div', 'kdbx-filter-row'));
    var addBtn = add(head, el('button', 'btn btn-ghost', tr('dbTables.addFilter', '+ 筛选条件')));
    addBtn.type = 'button';
    addBtn.addEventListener('click', function () {
      S.where.push({ column: (S.columns[0] || ''), op: '=', value: '' });
      repaintRows(S);
    });
    if (S.where.length) {
      var apply = add(head, el('button', 'btn btn-primary', tr('dbTables.apply', '应用筛选')));
      apply.type = 'button';
      apply.addEventListener('click', function () { S.page = 1; loadRows(S); });
      var clearAll = add(head, el('button', 'btn btn-ghost', tr('dbTables.clearFilter', '清空')));
      clearAll.type = 'button';
      clearAll.addEventListener('click', function () { S.where = []; S.page = 1; loadRows(S); });
    }

    S.where.forEach(function (w, i) {
      var row = add(wrap, el('div', 'kdbx-filter-row'));
      var colSel = add(row, el('select'));
      S.columns.forEach(function (c) {
        var o = add(colSel, el('option', '', c));
        o.value = c;
        if (w.column === c) o.selected = true;
      });
      colSel.addEventListener('change', function () { w.column = colSel.value; });

      var opSel = add(row, el('select'));
      ['=', '!=', '>', '>=', '<', '<=', 'LIKE', 'IS NULL', 'IS NOT NULL'].forEach(function (op) {
        var o = add(opSel, el('option', '', op));
        o.value = op;
        if (w.op === op) o.selected = true;
      });
      opSel.addEventListener('change', function () { w.op = opSel.value; repaintRows(S); });

      if (w.op !== 'IS NULL' && w.op !== 'IS NOT NULL') {
        var inp = add(row, el('input'));
        inp.value = w.value;
        inp.placeholder = tr('dbTables.filterValue', '值');
        inp.addEventListener('input', function () { w.value = inp.value; });
      }

      var rm = add(row, el('button', 'btn btn-ghost', '✕'));
      rm.type = 'button';
      rm.setAttribute('aria-label', tr('dbTables.removeFilter', '移除条件'));
      rm.addEventListener('click', function () { S.where.splice(i, 1); repaintRows(S); });
    });
  }

  // paintRowsBody 把「表格/卡片 + 分页条」画进 host 的专属子容器；可反复调用不叠加。
  function paintRowsBody(S, host) {
    if (!S.hosts.rowsBodyHost || !S.hosts.rowsBodyHost.isConnected) {
      S.hosts.rowsBodyHost = add(host, el('div', 'kdbx-rows-body'));
    }
    var body = S.hosts.rowsBodyHost;
    clear(body);
    if (S.rowsBusy) {
      add(body, el('div', 'kdbx-empty', tr('dbTables.loadingRows', '正在加载数据…')));
      return;
    }
    if (S.rowsErr) {
      var e = el('div', 'kdbx-empty');
      add(e, el('p', '', S.rowsErr));
      body.appendChild(e);
      return;
    }
    var cardView = S.viewCard === null ? isNarrow() : S.viewCard;
    var pk = pkColumns(S);

    if (cardView) {
      paintRowsCards(S, body, pk);
    } else {
      paintRowsGrid(S, body, pk);
    }

    // 分页
    var totalPages = Math.max(1, Math.ceil(S.count / S.pageSize));
    var pager = add(body, el('div', 'kdbx-pager'));
    add(pager, el('span', 'muted', tr('dbTables.total', '共 {x} 行', { x: S.count }) +
      (S.truncated ? ' · ' + tr('dbTables.more', '还有更多') : '')));
    var prev = add(pager, el('button', 'btn btn-ghost', '‹ ' + tr('dbTables.prev', '上一页')));
    prev.type = 'button'; prev.disabled = S.page <= 1;
    prev.addEventListener('click', function () { S.page -= 1; loadRows(S); });
    var next = add(pager, el('button', 'btn btn-ghost', tr('dbTables.next', '下一页') + ' ›'));
    next.type = 'button'; next.disabled = S.page >= totalPages;
    next.addEventListener('click', function () { S.page += 1; loadRows(S); });
    var ps = add(pager, el('select'));
    ps.setAttribute('aria-label', tr('dbTables.perPage', '每页 {x} 行', { x: S.pageSize }));
    PAGE_SIZES.forEach(function (n) {
      var o = add(ps, el('option', '', tr('dbTables.perPage', '每页 {x} 行', { x: n })));
      o.value = String(n);
      if (S.pageSize === n) o.selected = true;
    });
    ps.addEventListener('change', function () { S.pageSize = parseInt(ps.value, 10); S.page = 1; loadRows(S); });
    add(pager, el('span', 'muted', S.page + ' / ' + totalPages));
  }

  function pkValueOf(row, pk) {
    if (!pk || !pk.length) return '';
    var parts = [];
    for (var i = 0; i < pk.length; i++) parts.push(cellText(row[pk[i]]));
    return parts.join('|');
  }

  function paintRowsGrid(S, host, pk) {
    var wrap = add(host, el('div', 'kdbx-wrap'));
    var table = add(wrap, el('table', 'kdbx-grid'));
    var thead = add(table, el('thead'));
    var trHead = add(thead, el('tr'));
    add(trHead, el('th', '', '#')); // 操作列
    S.columns.forEach(function (c) {
      var th = add(trHead, el('th', '', c));
      var dir = '';
      S.order.forEach(function (o) { if (o.column === c) dir = o.direction; });
      if (dir === 'asc') th.className += ' sort-asc';
      if (dir === 'desc') th.className += ' sort-desc';
      th.addEventListener('click', function () {
        var existing = S.order.filter(function (o) { return o.column === c; })[0];
        if (!existing) S.order = [{ column: c, direction: 'asc' }];
        else if (existing.direction === 'asc') existing.direction = 'desc';
        else S.order = [];
        S.page = 1;
        loadRows(S);
      });
    });

    var tbody = add(table, el('tbody'));
    S.rows.forEach(function (row) {
      var key = pkValueOf(row, pk);
      var trRow = add(tbody, el('tr', S.highlight[key] ? 'row-changed' : ''));
      var ops = add(trRow, el('td', 'kdbx-row-ops'));
      var edit = add(ops, el('button', 'btn btn-ghost', tr('dbTables.edit', '编辑')));
      edit.type = 'button';
      edit.addEventListener('click', function () { openRowForm(S, row, 'edit'); });
      var del = add(ops, el('button', 'btn btn-ghost btn-danger', tr('dbTables.delete', '删除')));
      del.type = 'button';
      del.addEventListener('click', function () { confirmDelete(S, row, key); });
      S.columns.forEach(function (c) {
        var v = row[c];
        var td = add(trRow, el('td'));
        if (v === null || v === undefined) td.className = 'cell-null';
        else if (typeof v === 'number') td.className = 'cell-num';
        td.textContent = cellText(v);
      });
    });

    // 新增行按钮
    var opsRow = add(host, el('div', 'kdbx-row-ops'));
    opsRow.style.marginTop = 'var(--kore-space-3)';
    var addBtn = add(opsRow, el('button', 'btn btn-primary', tr('dbTables.addRow', '+ 新增行')));
    addBtn.type = 'button';
    addBtn.addEventListener('click', function () { openRowForm(S, null, 'insert'); });
  }

  function paintRowsCards(S, host, pk) {
    var cards = add(host, el('div', 'kdbx-card'));
    S.rows.forEach(function (row) {
      var key = pkValueOf(row, pk);
      var card = add(cards, el('div', 'kdbx-card-row' + (S.highlight[key] ? ' row-changed' : '')));
      var dl = add(card, el('dl'));
      S.columns.forEach(function (c) {
        add(dl, el('dt', '', c));
        var dd = add(dl, el('dd', '', cellText(row[c])));
        if (row[c] === null || row[c] === undefined) dd.className = 'cell-null';
      });
      var ops = add(card, el('div', 'kdbx-row-ops'));
      var edit = add(ops, el('button', 'btn btn-ghost', tr('dbTables.edit', '编辑')));
      edit.type = 'button';
      edit.addEventListener('click', function () { openRowForm(S, row, 'edit'); });
      var del = add(ops, el('button', 'btn btn-ghost btn-danger', tr('dbTables.delete', '删除')));
      del.type = 'button';
      del.addEventListener('click', function () { confirmDelete(S, row, key); });
    });
    var opsRow = add(host, el('div', 'kdbx-row-ops'));
    opsRow.style.marginTop = 'var(--kore-space-3)';
    var addBtn = add(opsRow, el('button', 'btn btn-primary', tr('dbTables.addRow', '+ 新增行')));
    addBtn.type = 'button';
    addBtn.addEventListener('click', function () { openRowForm(S, null, 'insert'); });
  }

  // ── 行编辑表单 ───────────────────────────────────────────────────────────
  function openRowForm(S, row, mode) {
    var cols = describeColumns(S);
    if (!cols.length) {
      notice(S, tr('dbTables.needSchema', '尚未读到表结构，请稍后重试。'), 'warn');
      loadSchema(S);
      return;
    }
    var pk = pkColumns(S);
    var overlay = add(document.body, el('div', 'kdbx-overlay'));
    var modal = add(overlay, el('div', 'kdbx-modal'));
    add(modal, el('h3', '', mode === 'insert' ? tr('dbTables.addRowTitle', '新增行')
      : tr('dbTables.editRowTitle', '编辑行')));
    var form = add(modal, el('div', 'kdbx-form'));
    var inputs = {}; // col → { input, nullBox }

    cols.forEach(function (c) {
      var isPk = pk.indexOf(c.name) >= 0;
      var row0 = add(form, el('div', 'kdbx-form-row'));
      var label = add(row0, el('label', '', c.name));
      if (isPk) add(label, el('span', 'kdbx-pk', tr('dbTables.pkBadge', '主键')));
      var val = row ? row[c.name] : '';
      var control;
      if (resolveAuto(c)) {
        // 自增列：新增行不提交（让数据库生成），编辑行只读。
        control = add(row0, el('input'));
        control.type = 'text';
        control.value = val !== null && val !== undefined ? cellText(val) : '';
        control.disabled = true;
        control.placeholder = tr('dbTables.autoGen', '自动生成');
      } else if (DATE_TYPES.test(c.data_type)) {
        control = add(row0, el('input'));
        var dt = String(c.data_type).toLowerCase();
        if (dt.indexOf('time') === 0) {
          control.type = 'text'; // time 列：保留 HH:MM:SS
        } else if (dt.indexOf('timestamp') === 0 || dt.indexOf('datetime') === 0) {
          // datetime/timestamp 必须保留时间部分：只取前 10 位会把 14:43:03 截成 00:00:00。
          control.type = 'text';
          if (val !== null && val !== undefined) control.value = String(val).replace('T', ' ').slice(0, 19);
        } else {
          control.type = 'date';
          if (val !== null && val !== undefined) control.value = String(val).slice(0, 10);
        }
      } else if (BOOL_TYPES.test(c.data_type)) {
        control = add(row0, el('select'));
        ['true', 'false'].forEach(function (b) {
          var o = add(control, el('option', '', b));
          o.value = b;
          if (val === true || val === 'true' || val === 1 || val === '1') o.selected = b === 'true';
          else if (val === false || val === 'false' || val === 0 || val === '0') o.selected = b === 'false';
        });
      } else if (TEXT_TYPES.test(c.data_type) && String(c.data_type).indexOf('text') >= 0) {
        control = add(row0, el('textarea'));
        if (val !== null && val !== undefined) control.value = cellText(val);
      } else {
        control = add(row0, el('input'));
        control.type = NUMERIC_TYPES.test(c.data_type) ? 'number' : 'text';
        if (val !== null && val !== undefined) control.value = cellText(val);
      }
      if (isPk && mode === 'edit') control.disabled = true; // 主键编辑时只读

      var nullWrap = add(row0, el('label', ''));
      var nullBox = add(nullWrap, el('input'));
      nullBox.type = 'checkbox';
      nullBox.checked = (row && (row[c.name] === null || row[c.name] === undefined)) || false;
      add(nullWrap, el('span', '', tr('dbTables.setNull', '置空(NULL)')));
      if (!c.nullable && !isPk) nullBox.disabled = false; // 非空列仍允许尝试，后端会拒绝
      nullBox.addEventListener('change', function () { control.disabled = nullBox.checked; });

      if (c.default !== undefined && c.default !== null && c.default !== '') {
        add(row0, el('span', 'hint', tr('dbTables.defaultOf', '默认：{x}', { x: cellText(c.default) })));
      }
      inputs[c.name] = { input: control, nullBox: nullBox, data_type: c.data_type };
    });

    var actions = add(modal, el('div', 'kdbx-form-actions'));
    var cancel = add(actions, el('button', 'btn btn-ghost', tr('common.cancel', '取消')));
    cancel.type = 'button';
    cancel.addEventListener('click', function () { overlay.remove(); });
    var submit = add(actions, el('button', 'btn btn-primary', tr('common.confirm', '确定')));
    submit.type = 'button';
    submit.addEventListener('click', function () {
      submit.disabled = true;
      submit.textContent = tr('dbTables.saving', '提交中…');
      doSaveRow(S, mode, row, cols, pk, inputs, overlay);
    });

    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  }

  function doSaveRow(S, mode, row, cols, pk, inputs, overlay) {
    var params = { instance: S.selected, database: S.selectedDb, table: S.activeTable.name, confirm: true };
    if (isPg(S)) {
      params.schema = S.activeTable.schema;
      params.audit_note = mode === 'insert' ? '界面新增行' : '界面修改行';
      var values = [];
      cols.forEach(function (c) {
        var it = inputs[c.name];
        var isNull = it.nullBox.checked;
        var val = it.input.value;
        // 主键编辑时 disabled，跳过（不提交主键列，避免改主键）
        if (mode === 'edit' && pk.indexOf(c.name) >= 0) return;
        // 自增列不提交（让数据库生成；空串会被判 number 非法）
        if (resolveAuto(c)) return;
        // 新增行：留空且未勾 NULL → 整列不提交，让数据库套用自己的默认值
        // （否则会把 '' 写进 timestamp/numeric 列，MySQL 直接 ERROR 1292）。
        if (mode === 'insert' && !isNull && String(val) === '') return;
        values.push({ column: c.name, value: isNull ? '' : val, is_null: isNull });
      });
      if (mode === 'insert') {
        params.values = values;
      } else {
        params.values = values;
        params.primary_key = pk[0];
        params.key_value = cellText(row[pk[0]]);
      }
    } else {
      // MySQL
      var columns = [], mvalues = [];
      cols.forEach(function (c) {
        var it = inputs[c.name];
        var isNull = it.nullBox.checked;
        if (mode === 'edit' && pk.indexOf(c.name) >= 0) return;
        if (resolveAuto(c)) return; // 自增列不提交
        // 新增行：留空且未勾 NULL → 整列不提交，交回数据库默认值（CURRENT_TIMESTAMP 等）
        if (mode === 'insert' && !isNull && String(it.input.value) === '') return;
        columns.push(c.name);
        if (isNull) mvalues.push({ kind: 'null', value: '' });
        else mvalues.push(kindedValue(it.input.value, c.data_type));
      });
      params.columns = columns;
      params.values = mvalues;
      if (mode === 'edit') {
        params.primary_key = [{ column: pk[0], op: '=', value: kindedValue(cellText(row[pk[0]]), colTypeOf(S, pk[0])) }];
      }
    }

    var action = mode === 'insert' ? 'insertRow' : 'updateRow';
    invoke(S.dbType, action, params).then(function () {
      overlay.remove();
      var key = mode === 'edit' ? pkValueOf(row, pk) : '';
      if (mode === 'insert') {
        // 插入后：清高亮，跳到最后一页附近以显示新行（自增主键通常最大）。
        S.page = Math.max(1, Math.ceil((S.count + 1) / S.pageSize));
      }
      S.highlight = {};
      if (mode === 'edit') S.highlight[key] = true;
      loadRows(S);
      notice(S, tr('dbTables.saved', '已保存。'), 'ok');
    }, function (err) {
      submitRestore(overlay, err);
      notice(S, errHint(err), 'warn');
    });
  }

  function submitRestore(overlay, err) {
    var submit = overlay.querySelector('.kdbx-form-actions .btn-primary');
    if (submit) { submit.disabled = false; submit.textContent = tr('common.confirm', '确定'); }
  }

  function confirmDelete(S, row, key) {
    var pk = pkColumns(S);
    if (!pk.length) { notice(S, tr('dbTables.noPk', '该表没有主键，无法安全删除单行。'), 'warn'); return; }
    // 两级确认：第一次弹确认框，第二次要求输入 DELETE 短语（对齐后端 confirm 语义）。
    var overlay = add(document.body, el('div', 'kdbx-overlay'));
    var modal = add(overlay, el('div', 'kdbx-modal'));
    add(modal, el('h3', '', tr('dbTables.delTitle', '删除这一行？')));
    add(modal, el('p', '', tr('dbTables.delDesc', '将按主键 {x}={y} 删除，不可恢复。', { x: pk[0], y: cellText(row[pk[0]]) })));
    var confirmWrap = add(modal, el('div', 'kdbx-confirm'));
    add(confirmWrap, el('span', '', tr('dbTables.delPhrase', '请输入 DELETE 以确认删除')));
    var inp = add(confirmWrap, el('input'));
    inp.placeholder = 'DELETE';
    var actions = add(modal, el('div', 'kdbx-form-actions'));
    var cancel = add(actions, el('button', 'btn btn-ghost', tr('common.cancel', '取消')));
    cancel.type = 'button';
    cancel.addEventListener('click', function () { overlay.remove(); });
    var ok = add(actions, el('button', 'btn btn-danger', tr('common.confirm', '确定删除')));
    ok.type = 'button'; ok.disabled = true;
    inp.addEventListener('input', function () { ok.disabled = inp.value.trim() !== 'DELETE'; });
    ok.addEventListener('click', function () {
      if (inp.value.trim() !== 'DELETE') return;
      ok.disabled = true;
      var params = { instance: S.selected, database: S.selectedDb, table: S.activeTable.name, confirm: true };
      if (isPg(S)) {
        params.schema = S.activeTable.schema;
        params.audit_note = '界面删除行';
        params.primary_key = pk[0];
        params.key_value = cellText(row[pk[0]]);
      } else {
        params.primary_key = [{ column: pk[0], op: '=', value: kindedValue(cellText(row[pk[0]]), colTypeOf(S, pk[0])) }];
      }
      invoke(S.dbType, 'deleteRow', params).then(function () {
        overlay.remove();
        S.highlight = {};
        if (S.rows.length === 1 && S.page > 1) S.page -= 1;
        loadRows(S);
        notice(S, tr('dbTables.deleted', '已删除。'), 'ok');
      }, function (err) {
        submitRestore(overlay, err);
        notice(S, errHint(err), 'warn');
      });
    });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  }

  // ── 结构 tab ─────────────────────────────────────────────────────────────
  function paintStructure(S, host) {
    if (!S.schema) {
      add(host, el('div', 'kdbx-empty', tr('dbTables.loadingSchema', '正在读取表结构…')));
      if (S.schemaErr) { clear(host); add(host, el('div', 'kdbx-empty', S.schemaErr)); }
      return;
    }
    var cols = describeColumns(S);
    var pk = pkColumns(S);
    // 列清单
    add(host, el('h4', '', tr('dbTables.cols', '列')));
    if (!cols.length) {
      add(host, el('div', 'kdbx-empty', tr('dbTables.noCols', '未读到列信息')));
    } else {
      var wrap = add(host, el('div', 'kdbx-wrap'));
      var table = add(wrap, el('table', 'kdbx-grid'));
      var thead = add(table, el('thead'));
      var trH = add(thead, el('tr'));
      [tr('dbTables.colName', '名称'), tr('dbTables.colType', '类型'), tr('dbTables.colNullable', '可空'),
        tr('dbTables.colDefault', '默认值'), tr('dbTables.colComment', '注释')].forEach(function (h) {
        add(trH, el('th', '', h));
      });
      var tbody = add(table, el('tbody'));
      cols.forEach(function (c) {
        var trC = add(tbody, el('tr'));
        var nm = add(trC, el('td'));
        add(nm, el('span', 'kdbx-table-name', c.name));
        // 主键用文字标记而不是纯 emoji：读屏与自动化都能识别，颜色之外有语义。
        if (pk.indexOf(c.name) >= 0) add(nm, el('span', 'kdbx-pk', ' ' + tr('dbTables.pkBadge', '主键')));
        add(trC, el('td', '', c.data_type || ''));
        add(trC, el('td', '', c.nullable ? tr('dbTables.yes', '是') : tr('dbTables.no', '否')));
        add(trC, el('td', '', c.default === null || c.default === undefined || c.default === '' ? 'NULL' : cellText(c.default)));
        add(trC, el('td', '', c.comment || ''));
      });
    }

    // 索引
    add(host, el('h4', '', tr('dbTables.indexes', '索引')));
    paintIndexList(S, host);

    // 外键
    var fks = [];
    if (Array.isArray(S.schema.foreign_keys)) fks = S.schema.foreign_keys;
    else if (Array.isArray(S.schema.constraints)) {
      S.schema.constraints.forEach(function (c) { if (c.type === 'f') fks.push(c); });
    }
    if (fks.length) {
      add(host, el('h4', '', tr('dbTables.fks', '外键')));
      var fkw = add(host, el('div', 'kdbx-wrap'));
      var fkt = add(fkw, el('table', 'kdbx-grid'));
      var fth = add(fkt, el('thead'));
      var ftr = add(fth, el('tr'));
      [tr('dbTables.fkCols', '本表列'), tr('dbTables.fkTarget', '引用表'), tr('dbTables.fkTargetCols', '引用列')].forEach(function (h) {
        add(ftr, el('th', '', h));
      });
      var ftb = add(fkt, el('tbody'));
      fks.forEach(function (fk) {
        var r = add(ftb, el('tr'));
        add(r, el('td', '', fk.columns || ''));
        add(r, el('td', '', (fk.foreign_table || fk.referenced_table || '')));
        add(r, el('td', '', (fk.foreign_columns || fk.referenced_columns || '')));
      });
    }
  }

  function paintIndexList(S, host) {
    var list = (S.indexes && S.indexes.length) ? normalizeIndexes(S.indexes) : describeIndexes(S);
    if (!list.length) {
      add(host, el('div', 'kdbx-empty', tr('dbTables.noIndex', '暂无索引')));
    } else {
      var wrap = add(host, el('div', 'kdbx-wrap'));
      var table = add(wrap, el('table', 'kdbx-grid'));
      var thead = add(table, el('thead'));
      var trH = add(thead, el('tr'));
      [tr('dbTables.ixHeaderName', '名称'), tr('dbTables.ixType', '类型'), tr('dbTables.ixHeaderCols', '列'), ''].forEach(function (h) {
        add(trH, el('th', '', h));
      });
      var tbody = add(table, el('tbody'));
      list.forEach(function (ix) {
        var trI = add(tbody, el('tr'));
        add(trI, el('td', 'kdbx-table-name', ix.name));
        var typeLabel = ix.primary ? tr('dbTables.ixPrimary', '主键')
          : ix.unique ? tr('dbTables.ixUnique', '唯一') : tr('dbTables.ixNormal', '普通');
        add(trI, el('td', '', typeLabel));
        add(trI, el('td', '', ix.columns || ''));
        var delTd = add(trI, el('td'));
        var del = add(delTd, el('button', 'btn btn-ghost btn-danger', tr('dbTables.dropIndex', '删索引')));
        del.type = 'button';
        del.addEventListener('click', function () { confirmDropIndex(S, ix.name); });
      });
    }
    // 建索引表单
    var buildWrap = add(host, el('div', 'kdbx-form'));
    buildWrap.style.marginTop = 'var(--kore-space-3)';
    add(buildWrap, el('h4', '', tr('dbTables.createIndex', '建索引')));
    var cols = describeColumns(S);
    var nameRow = add(buildWrap, el('div', 'kdbx-form-row'));
    add(nameRow, el('label', '', tr('dbTables.ixName', '索引名')));
    var nameInp = add(nameRow, el('input'));
    nameInp.placeholder = tr('dbTables.ixNameHint', '如 idx_' + (S.activeTable ? S.activeTable.name : 'table') + '_col');
    var colsRow = add(buildWrap, el('div', 'kdbx-form-row'));
    add(colsRow, el('label', '', tr('dbTables.ixCols', '列（多选）')));
    var colBoxes = add(colsRow, el('div', 'kdbx-row-ops'));
    cols.forEach(function (c) {
      var lab = add(colBoxes, el('label', ''));
      var box = add(lab, el('input'));
      box.type = 'checkbox';
      box.value = c.name;
      add(lab, el('span', '', c.name));
    });
    var uniqueRow = add(buildWrap, el('div', 'kdbx-form-row'));
    var uniqueLab = add(uniqueRow, el('label', ''));
    var uniqueBox = add(uniqueLab, el('input'));
    uniqueBox.type = 'checkbox';
    add(uniqueLab, el('span', '', tr('dbTables.ixUniqueOpt', '唯一索引')));
    var actRow = add(buildWrap, el('div', 'kdbx-form-actions'));
    var buildBtn = add(actRow, el('button', 'btn btn-primary', tr('dbTables.buildIndex', '创建索引')));
    buildBtn.type = 'button';
    buildBtn.addEventListener('click', function () {
      var selected = [];
      colBoxes.querySelectorAll('input:checked').forEach(function (b) { selected.push(b.value); });
      if (!nameInp.value.trim()) { notice(S, tr('dbTables.needIndexName', '请填写索引名。'), 'warn'); return; }
      if (!selected.length) { notice(S, tr('dbTables.needIndexCols', '请至少选一列。'), 'warn'); return; }
      doCreateIndex(S, nameInp.value.trim(), selected, uniqueBox.checked);
    });
  }

  function doCreateIndex(S, name, cols, unique) {
    var params = { instance: S.selected, database: S.selectedDb, table: S.activeTable.name, name: name, unique: unique, confirm: true };
    if (isPg(S)) {
      params.schema = S.activeTable.schema;
      params.columns = cols;
      params.method = 'btree';
      params.confirm_text = unique ? 'CREATE UNIQUE INDEX' : 'CREATE INDEX';
      params.audit_note = '界面创建索引';
    } else {
      params.columns = cols.map(function (c) { return { column: c, sub_part: 0 }; });
      params.confirm_text = 'CREATE INDEX';
    }
    invoke(S.dbType, 'createIndex', params).then(function () {
      notice(S, tr('dbTables.indexCreated', '索引已创建。'), 'ok');
      loadIndexes(S);
      loadSchema(S);
    }, function (err) {
      notice(S, errHint(err), 'warn');
    });
  }

  function confirmDropIndex(S, name) {
    var overlay = add(document.body, el('div', 'kdbx-overlay'));
    var modal = add(overlay, el('div', 'kdbx-modal'));
    add(modal, el('h3', '', tr('dbTables.dropIndexTitle', '删除索引 {x}？', { x: name })));
    var confirmWrap = add(modal, el('div', 'kdbx-confirm'));
    add(confirmWrap, el('span', '', tr('dbTables.dropIndexPhrase', '请输入 DROP INDEX 以确认')));
    var inp = add(confirmWrap, el('input'));
    inp.placeholder = 'DROP INDEX';
    var actions = add(modal, el('div', 'kdbx-form-actions'));
    var cancel = add(actions, el('button', 'btn btn-ghost', tr('common.cancel', '取消')));
    cancel.type = 'button';
    cancel.addEventListener('click', function () { overlay.remove(); });
    var ok = add(actions, el('button', 'btn btn-danger', tr('common.confirm', '确定删除')));
    ok.type = 'button'; ok.disabled = true;
    inp.addEventListener('input', function () { ok.disabled = inp.value.trim() !== 'DROP INDEX'; });
    ok.addEventListener('click', function () {
      if (inp.value.trim() !== 'DROP INDEX') return;
      ok.disabled = true;
      var params = { instance: S.selected, database: S.selectedDb, name: name, confirm: true };
      if (isPg(S)) {
        params.schema = S.activeTable.schema;
        params.confirm_text = 'DROP INDEX';
        params.audit_note = '界面删除索引';
      } else {
        params.table = S.activeTable.name;
        params.confirm_text = 'DROP INDEX';
      }
      invoke(S.dbType, 'dropIndex', params).then(function () {
        overlay.remove();
        notice(S, tr('dbTables.indexDropped', '索引已删除。'), 'ok');
        loadIndexes(S);
        loadSchema(S);
      }, function (err) {
        submitRestore(overlay, err);
        notice(S, errHint(err), 'warn');
      });
    });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  }

  // ── 执行计划 tab ─────────────────────────────────────────────────────────
  // 与数据 tab 同构：表单只建一次，结果区单独重绘（避免每次分析都叠一层表单）。
  function paintPlan(S, host) {
    var wrap = add(host, el('div', 'kdbx-plan-pane'));
    var form = add(wrap, el('div', 'kdbx-filter'));
    var sqlRow = add(form, el('div', 'kdbx-filter-row'));
    var inp = add(sqlRow, el('input'));
    inp.style.flex = '1';
    inp.setAttribute('aria-label', tr('dbTables.planPlaceholder', '要分析的 SQL'));
    inp.placeholder = 'SELECT * FROM ' + (S.activeTable ? S.activeTable.name : 'table') + ' WHERE …';
    var analyzeLab = add(sqlRow, el('label', ''));
    var analyzeBox = add(analyzeLab, el('input'));
    analyzeBox.type = 'checkbox';
    add(analyzeLab, el('span', '', tr('dbTables.planAnalyze', 'ANALYZE')));
    var runBtn = add(sqlRow, el('button', 'btn btn-primary', tr('dbTables.planRun', '分析')));
    runBtn.type = 'button';
    S.hosts.planResultHost = add(wrap, el('div', 'kdbx-plan-result'));
    runBtn.addEventListener('click', function () {
      var sql = inp.value.trim();
      if (!sql) { notice(S, tr('dbTables.planNeedSql', '请输入要分析的 SQL。'), 'warn'); return; }
      S.planBusy = true;
      S.planErr = '';
      repaintPlanResult(S);
      var params = { instance: S.selected, sql: sql };
      if (isPg(S)) {
        params.database = S.selectedDb;
        params.analyze = analyzeBox.checked;
      } else {
        params.database = S.selectedDb;
      }
      invoke(S.dbType, 'explain', params).then(function (data) {
        if (S.destroyed) return;
        S.planBusy = false;
        S.plan = data;
        S.planErr = '';
        repaintPlanResult(S);
      }, function (err) {
        if (S.destroyed) return;
        S.planBusy = false;
        S.planErr = errHint(err);
        S.plan = null;
        repaintPlanResult(S);
      });
    });
    repaintPlanResult(S);
  }

  function repaintPlanResult(S) {
    var host = S.hosts.planResultHost;
    if (!host || S.destroyed || !host.isConnected) return;
    clear(host);
    if (S.planBusy) {
      add(host, el('div', 'kdbx-empty', tr('dbTables.loadingPlan', '正在分析执行计划…')));
      return;
    }
    if (S.planErr) {
      add(host, el('div', 'kdbx-empty', S.planErr));
      return;
    }
    if (!S.plan) {
      add(host, el('div', 'kdbx-empty', tr('dbTables.planHint', '输入 SELECT 语句后点「分析」，这里会显示执行计划（缩进 + 成本 + 行数）。')));
      return;
    }
    add(host, el('div', 'kdbx-plan-meta', isPg(S)
      ? tr('dbTables.planPgMeta', 'PostgreSQL 文本计划：cost=估算成本、rows=估算行数、actual=真实耗时与行数')
      : tr('dbTables.planMyMeta', 'MySQL EXPLAIN 表格：rows=扫描行数、type=访问方式、key=用到的索引')));
    var pre = add(host, el('pre', 'kdbx-plan'));
    if (Array.isArray(S.plan.plan)) {
      pre.textContent = S.plan.plan.join('\n'); // PG：文本计划，缩进已在行内
    } else if (Array.isArray(S.plan.rows) && Array.isArray(S.plan.columns)) {
      pre.textContent = mysqlPlanText(S.plan);
    } else {
      pre.textContent = JSON.stringify(S.plan, null, 2);
    }
  }

  function mysqlPlanText(plan) {
    var lines = [];
    var head = (plan.columns || []).join('\t');
    lines.push(head);
    (plan.rows || []).forEach(function (r) {
      lines.push((plan.columns || []).map(function (c) { return cellText(r[c]); }).join('\t'));
    });
    return lines.join('\n');
  }

  window.KoreDbTables = { render: render };
})();
