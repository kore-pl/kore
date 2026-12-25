#!/usr/bin/env bash
# panel.ui.v1 静态契约校验：JSON 可解析、必填字段、IA ⊆ 视图注册表、
# 文案键与 zh-CN.ts 一致、api-map 路径真实存在。
# 只读：不改任何文件，不跑项目构建。
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[FAIL] 需要 python3 解析 JSON / TS 源文件" >&2
  exit 2
fi

exec python3 - "$ROOT" "$HERE" <<'PY'
import json
import os
import re
import sys

ROOT, HERE = sys.argv[1], sys.argv[2]
failures = []


def ok(msg):
    print(f"[OK]   {msg}")


def fail(msg):
    failures.append(msg)
    print(f"[FAIL] {msg}")


def load(name):
    path = os.path.join(HERE, name)
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception as exc:  # noqa: BLE001 - 校验脚本要报告任意解析错误
        fail(f"{name} 不可解析: {exc}")
        return None


def require(obj, fields, where):
    for field in fields:
        if not isinstance(obj, dict) or field not in obj:
            fail(f"{where} 缺必填字段 {field}")


# ---------------------------------------------------------------- 解析源 --
def read(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()


registry = read('web/src/views/registry.tsx')
block = registry.split('export const VIEW_KEYS = [', 1)[1].split('] as const', 1)[0]
VIEW_KEYS = re.findall(r"'([^']+)'", block)

zh_ts = read('web/src/i18n/zh-CN.ts')
ZH_KEYS = set(re.findall(r"^\s*['\"]([^'\"]+)['\"]\s*:", zh_ts, re.M))

# HTTP 路由：server.go 是入口，routes() 与独立注册组分在 httpapi 其它文件。
httpapi_dir = os.path.join(ROOT, 'internal/core/httpapi')
go_sources = {}
for fname in sorted(os.listdir(httpapi_dir)):
    if fname.endswith('.go') and not fname.endswith('_test.go'):
        go_sources[fname] = read(os.path.join('internal/core/httpapi', fname))
if 'server.go' not in go_sources:
    fail('缺少 internal/core/httpapi/server.go')

raw_consts = {}
for text in go_sources.values():
    for name, expr in re.findall(r'\b(\w+)\s*=\s*([^\n]+)', text):
        expr = expr.strip().rstrip(';')
        if re.fullmatch(r'[\w".\s+/{}\-@:$]+', expr) and ('"' in expr or '+' in expr):
            raw_consts.setdefault(name, expr)


def resolve_expr(expr, seen=()):
    out = ''
    for part in [p.strip() for p in expr.split('+')]:
        if part.startswith('"') and part.endswith('"'):
            out += part[1:-1]
        elif part in raw_consts and part not in seen:
            out += resolve_expr(raw_consts[part], seen + (part,))
        else:
            out += '{?}'
    return out


routes = []  # (method or None, path, source file)
for fname, text in go_sources.items():
    for expr in re.findall(r'HandleFunc\(([^)]*?),\s*(?:s|server)\.\w+\)', text):
        resolved = resolve_expr(expr)
        bits = resolved.split(' ', 1)
        if len(bits) == 2 and bits[0] in {'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'}:
            routes.append((bits[0], bits[1], fname))
        else:
            routes.append((None, resolved, fname))

if not any(fname == 'server.go' for _, _, fname in routes):
    fail('server.go 里没有解析到任何路由注册')

# ---------------------------------------------------------------- 通用 ----
FILES = ['ia.json', 'tokens.json', 'api-map.json', 'page-states.json', 'unsupported.json',
         'messages/zh-CN.json', 'messages/en-US.json']
docs = {}
for name in FILES:
    doc = load(name)
    if doc is not None:
        docs[name] = doc

for name, doc in docs.items():
    if doc.get('contract') != 'panel.ui.v1':
        fail(f"{name} contract 必须是 panel.ui.v1，实际 {doc.get('contract')!r}")
if docs:
    ok(f"{len(docs)} 个 JSON 可解析且 contract=panel.ui.v1")

# G-24：禁止 object / any 类型逃逸
for name, doc in docs.items():
    blob = json.dumps(doc, ensure_ascii=False)
    for bad in ('"type": "object"', '"type":"object"', '"type": "any"', '"type":"any"'):
        if bad in blob:
            fail(f"{name} 出现禁止的类型 {bad}")

# ------------------------------------------------------------------ IA ----
ia = docs.get('ia.json')
if ia:
    require(ia, ['contract', 'kind', 'capabilityLevels', 'hubs', 'pages'], 'ia.json')
    hubs, pages = ia.get('hubs', []), ia.get('pages', [])
    if len(hubs) != 10:
        fail(f"ia.json 一级导航应为 10 个，实际 {len(hubs)}")
    if len(pages) != 45:
        fail(f"ia.json 页面应为 45 个，实际 {len(pages)}")
    hub_ids = [h.get('id') for h in hubs]
    if len(hub_ids) != len(set(hub_ids)):
        fail('ia.json hub id 重复')
    tab_pairs = {(h.get('id'), t.get('id')) for h in hubs for t in h.get('tabs', [])}
    page_ids = [p.get('id') for p in pages]
    if len(page_ids) != len(set(page_ids)):
        fail('ia.json page id 重复')
    extra = sorted(set(page_ids) - set(VIEW_KEYS))
    missing = sorted(set(VIEW_KEYS) - set(page_ids))
    if extra:
        fail(f"ia.json 页面 id 不在 registry VIEW_KEYS: {extra}")
    if missing:
        fail(f"registry VIEW_KEYS 未在 ia.json 覆盖: {missing}")
    caps = set(ia.get('capabilityLevels', {}))
    for page in pages:
        require(page, ['id', 'order', 'hub', 'tab', 'section', 'titleKey', 'titleFallback',
                       'legacySub', 'minCapability', 'apis'], f"ia.json page {page.get('id')}")
        if (page.get('hub'), page.get('tab')) not in tab_pairs:
            fail(f"ia.json page {page.get('id')} 指向不存在的 hub/tab {page.get('hub')}/{page.get('tab')}")
        if page.get('section') is not None and page.get('section') != page.get('id'):
            fail(f"ia.json page {page.get('id')} section 必须等于页面 id 或 null")
        if page.get('minCapability') not in caps:
            fail(f"ia.json page {page.get('id')} minCapability 非法")
        if not page.get('titleKey'):
            fail(f"ia.json page {page.get('id')} titleKey 为空")
        for api in page.get('apis', []):
            require(api, ['method', 'path', 'kind', 'plugin', 'pluginCandidates', 'methods', 'source'],
                    f"ia.json page {page.get('id')} api")
            if api.get('method') not in {'GET', 'POST', 'PUT', 'PATCH', 'DELETE'}:
                fail(f"ia.json page {page.get('id')} API method 非法: {api.get('method')}")
            if not str(api.get('path', '')).startswith('/'):
                fail(f"ia.json page {page.get('id')} API path 必须以 / 开头")
    orders = sorted(p.get('order') for p in pages)
    if orders != list(range(1, 46)):
        fail('ia.json page order 必须是 1..45 且不重复')

    # ia invoke 声明必须在对应插件仓的 Go 方法白名单中真实存在（只读兄弟仓源码）。
    go_roots = os.path.dirname(ROOT)
    whitelist_re = re.compile(
        r'func (?:businessVerb|cronVerb|normalizeMethod)\([^)]*\)\s*\([^)]*\)\s*\{'
        r'|var (?:verbRegistry|methodTable|dottedMethods|lifecycleMethods)\s*=\s*map\[[^\]]+\][^{]+\{'
        r'|var (?:businessVerbs|terminalVerbs)\s*=\s*\[\]string\{'
        r'|func Methods\(\)\s*\[\]string\s*\{'
    )
    go_cache = {}

    def go_methods(pid):
        if pid in go_cache:
            return go_cache[pid]
        root = os.path.join(go_roots, 'kore-plugin-' + pid)
        verbs = set()
        if os.path.isdir(root):
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = [d for d in dirnames
                               if d not in {'.git', 'web', 'tests', 'dist', 'node_modules'}]
                for fname in filenames:
                    if not fname.endswith('.go') or fname.endswith('_test.go'):
                        continue
                    text = open(os.path.join(dirpath, fname), encoding='utf-8').read()
                    for m in whitelist_re.finditer(text):
                        start, end = m.end(), text.find('\n}', m.end())
                        if end < 0:
                            continue
                        for verb in re.findall(r'"([A-Za-z][A-Za-z0-9_.-]*)"', text[start:end]):
                            if verb.startswith(pid + '.'):
                                verb = verb[len(pid) + 1:]
                            if verb and not verb.startswith('kore.') and not verb.endswith('.'):
                                verbs.add(verb)
                    for verb in re.findall(r'case\s+(?:cfg\.)?id\s*\+\s*"\.([A-Za-z][A-Za-z0-9_.-]*)"', text):
                        verbs.add(verb)
        go_cache[pid] = verbs
        return verbs

    invoke_checked = 0
    dynamic_entries = 0
    for page in pages:
        for api in page.get('apis', []):
            if api.get('kind') != 'invoke':
                continue
            candidates = [api['plugin']] if api.get('plugin') else list(api.get('pluginCandidates') or [])
            if not candidates:
                dynamic_entries += 1
                continue
            for method in api.get('methods', []):
                invoke_checked += 1
                if not any(method in go_methods(pid) for pid in candidates):
                    fail(f"ia.json page {page.get('id')} invoke 方法不在插件 Go 白名单: "
                         f"{api.get('path')} method={method} candidates={candidates}")
    if not failures:
        ok(f"ia.json invoke：{invoke_checked} 条 (plugin,method) 声明全部命中插件仓 Go 方法白名单"
           f"（另 {dynamic_entries} 条无候选插件的动态探测跳过）")
    if not failures:
        ok(f"ia.json：10 个一级导航 / {len(pages)} 页 / {sum(len(p['apis']) for p in pages)} 条 API 引用 / 全部页面 id ⊆ registry VIEW_KEYS")

# -------------------------------------------------------------- tokens ----
tokens = docs.get('tokens.json')
if tokens:
    require(tokens, ['contract', 'kind', 'sources', 'color', 'space', 'fontSize', 'lineHeight',
                     'radius', 'shadow', 'metrics', 'layer', 'motion', 'notes'], 'tokens.json')
    dark = set(tokens.get('color', {}).get('dark', {}))
    light = set(tokens.get('color', {}).get('light', {}))
    if dark != light:
        fail(f"tokens.json 深浅两套颜色键不一致: {sorted(dark ^ light)}")
    for group in ('space', 'fontSize', 'radius', 'metrics', 'layer'):
        for key in tokens.get(group, {}):
            if not key.startswith('--'):
                fail(f"tokens.json {group} 键名必须保留原 CSS 变量名: {key}")
    for theme, values in tokens.get('color', {}).items():
        for key in values:
            if not key.startswith('--kore-'):
                fail(f"tokens.json color.{theme} 键名必须是 --kore-*: {key}")
    for key in tokens.get('layer', {}):
        if not key.startswith('--z-'):
            fail(f"tokens.json layer 键名必须是 --z-*: {key}")
    for name, entry in tokens.get('lineHeight', {}).items():
        require(entry, ['value', 'token', 'source'], f"tokens.json lineHeight.{name}")
    for name, entry in tokens.get('motion', {}).items():
        require(entry, ['value', 'easing', 'token', 'source'], f"tokens.json motion.{name}")
    if not failures:
        ok(f"tokens.json：颜色 {len(dark)}×2 套 / 间距 {len(tokens['space'])} / 字号 {len(tokens['fontSize'])} / 层级 {len(tokens['layer'])} / 动效 {len(tokens['motion'])}")

# -------------------------------------------------------------- api-map ---
api_map = docs.get('api-map.json')
if api_map:
    require(api_map, ['contract', 'kind', 'baseUrl', 'csrf', 'auth', 'errorEnvelope', 'invoke',
                      'endpoints'], 'api-map.json')
    require(api_map.get('csrf', {}), ['cookie', 'header', 'exemptPaths', 'failureStatus', 'failureCode'],
            'api-map.json csrf')
    require(api_map.get('invoke', {}), ['method', 'path', 'methodFormat', 'csrf'], 'api-map.json invoke')
    require(api_map.get('errorEnvelope', {}), ['type', 'fields'], 'api-map.json errorEnvelope')

    def to_regex(pattern):
        out = []
        for seg in pattern.split('/'):
            if seg.startswith('{') and seg.endswith('}'):
                out.append('[^/]+')
            else:
                out.append(re.escape(seg))
        return re.compile('^' + '/'.join(out) + '$')

    checks = 0
    for ep in api_map.get('endpoints', []):
        where = f"api-map.json {ep.get('method')} {ep.get('path')}"
        require(ep, ['method', 'path', 'handler', 'requestType', 'responseType', 'errorCodes',
                     'csrf', 'auth', 'usedBy'], where)
        if ep.get('auth') not in {'public', 'session'}:
            fail(f"{where} auth 非法: {ep.get('auth')}")
        if ep.get('method') in {'GET', 'HEAD', 'OPTIONS'} and ep.get('csrf'):
            fail(f"{where} 安全方法不应要求 CSRF")
        if ep.get('method') not in {'GET', 'HEAD', 'OPTIONS'} and ep.get('method') != 'POST' and not ep.get('csrf'):
            fail(f"{where} 写方法必须要求 CSRF")
        path = ep.get('path', '')
        if path.startswith('/plugin-assets/'):
            if not any(rp.startswith('/plugin-assets/') for _, rp, _ in routes):
                fail(f"{where} 前缀在 httpapi 路由中不存在")
            checks += 1
            continue
        def route_matches(rp, want):
            if rp == '/{$}':
                return want == '/'
            if rp.endswith('/'):
                return want.startswith(rp)
            return bool(to_regex(rp).match(want))

        matched = any(
            (rm is None or rm == ep.get('method')) and route_matches(rp, path)
            for rm, rp, _ in routes
        )
        if not matched:
            fail(f"{where} 在 httpapi 路由注册中不存在")
        checks += 1
    if not failures:
        ok(f"api-map.json：{len(api_map['endpoints'])} 个端点，{checks}/{checks} 方法+路径可在 server.go + httpapi/*.go 的真实注册中对上")

# -------------------------------------------------------------- messages --
msg = docs.get('messages/zh-CN.json')
if msg:
    require(msg, ['contract', 'locale', 'direction', 'fallback', 'source', 'entries'], 'messages/zh-CN.json')
    entries = msg.get('entries', {})
    if set(entries) != ZH_KEYS:
        fail(f"messages/zh-CN.json 与 zh-CN.ts 键集合不一致: 多 {sorted(set(entries) - ZH_KEYS)} 少 {sorted(ZH_KEYS - set(entries))}")
    if any(not isinstance(v, str) or not v for v in entries.values()):
        fail('messages/zh-CN.json 存在空文案')
    en = docs.get('messages/en-US.json')
    if en and set(en.get('entries', {})) != set(entries):
        fail('messages/en-US.json 与 zh-CN.json 键集合不一致')
    if not failures:
        ok(f"messages：{len(entries)} 个键与 web/src/i18n/zh-CN.ts 完全一致（en-US 同键集合）")

# ------------------------------------------------------------ page-states -
ps = docs.get('page-states.json')
if ps:
    require(ps, ['contract', 'kind', 'stateNames', 'appliesTo', 'defaults', 'specialCases'], 'page-states.json')
    if sorted(ps.get('stateNames', [])) != sorted(['loading', 'empty', 'error', 'denied', 'success']):
        fail('page-states.json stateNames 必须是 loading/empty/error/denied/success')
    for state in ('loading', 'empty', 'error', 'denied', 'success'):
        if state not in ps.get('defaults', {}):
            fail(f"page-states.json defaults 缺 {state}")
    if sorted(ps.get('appliesTo', [])) != sorted(VIEW_KEYS):
        fail('page-states.json appliesTo 必须覆盖 ia 全部页面 id')
    for case in ps.get('specialCases', []):
        require(case, ['pageId', 'state', 'override'], 'page-states.json specialCase')
        if case.get('pageId') not in VIEW_KEYS:
            fail(f"page-states.json 特例页面不存在: {case.get('pageId')}")
        if case.get('state') not in ps.get('stateNames', []):
            fail(f"page-states.json 特例状态非法: {case.get('state')}")
    if not failures:
        ok(f"page-states.json：五态默认 + {len(ps.get('specialCases', []))} 条页面特例，覆盖 45 页")

# ------------------------------------------------------------ unsupported -
us = docs.get('unsupported.json')
if us:
    require(us, ['contract', 'kind', 'platform', 'subsetVersion', 'authority',
                 'supportedPageIds', 'supportedActivities', 'reasonCatalog',
                 'unsupported', 'webFallback'], 'unsupported.json')
    supported = us.get('supportedPageIds', [])
    unsupported = [u.get('id') for u in us.get('unsupported', [])]
    if sorted(set(supported) | set(unsupported)) != sorted(VIEW_KEYS):
        fail('unsupported.json supported ∪ unsupported 必须等于 45 个页面 id')
    if set(supported) & set(unsupported):
        fail('unsupported.json supported 与 unsupported 有交集')
    for item in us.get('unsupported', []):
        require(item, ['id', 'titleKey', 'titleFallback', 'reasons', 'reasonText', 'webPath'],
                f"unsupported.json {item.get('id')}")
        if not item.get('reasons'):
            fail(f"unsupported.json {item.get('id')} 没有原因")
        if any(r not in us.get('reasonCatalog', {}) for r in item.get('reasons', [])):
            fail(f"unsupported.json {item.get('id')} 原因不在 reasonCatalog")
    if not failures:
        ok(f"unsupported.json：桌面支持 {len(supported)} 页 / 不支持 {len(unsupported)} 页（有原因 + Web 回退链接）")

# ---------------------------------------------------------------- 文档 ----
acceptance = os.path.join(HERE, 'acceptance.md')
if not os.path.isfile(acceptance):
    fail('缺少 acceptance.md')
else:
    text = open(acceptance, encoding='utf-8').read()
    for needle in ('G-28', '390×844', '键盘', '1440×900'):
        if needle not in text:
            fail(f"acceptance.md 缺少 {needle}")
    rows = re.findall(r'^\| \d+ \| `([^`]+)`', text, re.M)
    if sorted(rows) != sorted(VIEW_KEYS):
        fail('acceptance.md 页面表没有覆盖 45 个页面 id')
    if not failures:
        ok(f"acceptance.md：{len(rows)} 页清单模板，含 G-28 双端截图 / 手机会话 / 键盘可达")

readme = os.path.join(HERE, 'README.md')
if not os.path.isfile(readme):
    fail('缺少 README.md')
else:
    text = open(readme, encoding='utf-8').read()
    for needle in ('panel.ui.v1', 'tokens.css', 'tokens.slint', 'validate.sh'):
        if needle not in text:
            fail(f"README.md 缺少 {needle}")
    if not failures:
        ok('README.md：契约版本 / 字段 / 生成规则 / 版本策略 / 校验方式')

# ---------------------------------------------------------------- 汇总 ----
print()
if failures:
    print(f"[FAIL] panel.ui.v1 校验失败：{len(failures)} 项")
    sys.exit(1)
print('[OK] panel.ui.v1 契约校验全部通过')
PY
