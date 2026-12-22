> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# tsc 错误逐文件清单（272 条 / 48 个文件）

> 来源：VM 内 `pnpm -C web run build`（`tsc -b && vite build`）于快照工作树；路径相对 `web/`。
> 每条格式：`行:列 错误码 消息` + 详情缩进行 + `源码:` 为该行原文（截断）。

## src/views/redis/useRedis.ts（86 条）

- `L394:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('notice', { tone, text })`
  - 涉及符号: `setState()`
- `L416:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('plugin', 'checking')`
  - 涉及符号: `setState()`
- `L417:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('pluginError', '')`
  - 涉及符号: `setState()`
- `L422:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('plugin', availability)`
  - 涉及符号: `setState()`
- `L426:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('plugin', 'error')`
  - 涉及符号: `setState()`
- `L427:31` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('pluginError', errText(err))`
  - 涉及符号: `setState()`
- `L438:32` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discoveryState', 'loading')`
  - 涉及符号: `setState()`
- `L439:32` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discoveryError', '')`
  - 涉及符号: `setState()`
- `L445:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discovery', svc && svc.version_source !== 'unknown' ? svc : null)`
  - 涉及符号: `setState()`
- `L446:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discoveryState', 'ready')`
  - 涉及符号: `setState()`
- `L449:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discovery', null)`
  - 涉及符号: `setState()`
- `L450:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discoveryState', 'error')`
  - 涉及符号: `setState()`
- `L451:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('discoveryError', errText(err))`
  - 涉及符号: `setState()`
- `L471:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('loadError', '')`
  - 涉及符号: `setState()`
- `L472:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('instancesLoaded', false)`
  - 涉及符号: `setState()`
- `L477:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('instances', list)`
  - 涉及符号: `setState()`
- `L478:35` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('instancesLoaded', true)`
  - 涉及符号: `setState()`
- `L480:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('autoPending', false)`
  - 涉及符号: `setState()`
- `L483:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('autoNotice', {`
  - 涉及符号: `setState()`
- `L488:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('autoNotice', {`
  - 涉及符号: `setState()`
- `L493:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('autoNotice', { tone: 'warn', text: '保存成功，但没有可用的连接；请检查设置后重试。' })`
  - 涉及符号: `setState()`
- `L502:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('loadError', errText(err))`
  - 涉及符号: `setState()`
- `L503:35` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('instancesLoaded', true)`
  - 涉及符号: `setState()`
- `L596:22` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('info', null)`
  - 涉及符号: `setState()`
- `L597:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('infoError', '')`
  - 涉及符号: `setState()`
- `L598:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('infoLoaded', false)`
  - 涉及符号: `setState()`
- `L602:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('info', data)`
  - 涉及符号: `setState()`
- `L603:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('infoLoaded', true)`
  - 涉及符号: `setState()`
- `L606:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('infoError', errText(err))`
  - 涉及符号: `setState()`
- `L607:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('infoLoaded', true)`
  - 涉及符号: `setState()`
- `L616:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('dbLoading', true)`
  - 涉及符号: `setState()`
- `L617:25` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('dbError', '')`
  - 涉及符号: `setState()`
- `L635:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('dbLoading', false)`
  - 涉及符号: `setState()`
- `L636:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('dbError', errText(err))`
  - 涉及符号: `setState()`
- `L719:25` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('pattern', value)`
  - 涉及符号: `setState()`
- `L723:31` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyTypeFilter', value)`
  - 涉及符号: `setState()`
- `L727:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('pageSize', value)`
  - 涉及符号: `setState()`
- `L751:22` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('page', page)`
  - 涉及符号: `setState()`
- `L758:22` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('page', page)`
  - 涉及符号: `setState()`
- `L804:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('deleteBusy', true)`
  - 涉及符号: `setState()`
- `L805:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('deleteError', '')`
  - 涉及符号: `setState()`
- `L828:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('deleteBusy', false)`
  - 涉及符号: `setState()`
- `L829:31` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('deleteError', errText(err))`
  - 涉及符号: `setState()`
- `L858:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyInfo', data)`
  - 涉及符号: `setState()`
- `L862:34` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyInfoError', errText(err))`
  - 涉及符号: `setState()`
- `L887:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('valueError', errText(err))`
  - 涉及符号: `setState()`
- `L929:29` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('editError', built.error)`
  - 涉及符号: `setState()`
- `L932:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('editBusy', true)`
  - 涉及符号: `setState()`
- `L996:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('bgBusy', true)`
  - 涉及符号: `setState()`
- `L1000:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('bgBusy', false)`
  - 涉及符号: `setState()`
- `L1010:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('bgBusy', false)`
  - 涉及符号: `setState()`
- `L1034:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('persist', data)`
  - 涉及符号: `setState()`
- `L1037:32` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('persistError', errText(err))`
  - 涉及符号: `setState()`
- `L1042:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('memory', data)`
  - 涉及符号: `setState()`
- `L1045:31` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('memoryError', errText(err))`
  - 涉及符号: `setState()`
- `L1050:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('slowlog', data)`
  - 涉及符号: `setState()`
- `L1051:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('slowlogLoaded', true)`
  - 涉及符号: `setState()`
- `L1054:32` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('slowlogError', errText(err))`
  - 涉及符号: `setState()`
- `L1055:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('slowlogLoaded', true)`
  - 涉及符号: `setState()`
- `L1070:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrTarget', value)`
  - 涉及符号: `setState()`
- `L1074:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrDB', value)`
  - 涉及符号: `setState()`
- `L1078:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrCopyDB', value)`
  - 涉及符号: `setState()`
- `L1082:31` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrConfirm', value)`
  - 涉及符号: `setState()`
- `L1094:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrError', '目标库编号无效：请输入 0–1024 的整数')`
  - 涉及符号: `setState()`
- `L1102:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrError', '请填写目标键名，不能为空')`
  - 涉及符号: `setState()`
- `L1106:33` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrError', '目标键不能与源键相同，请换一个目标键名')`
  - 涉及符号: `setState()`
- `L1123:37` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('keyMgrError', '目标库编号无效：请输入 0–1024 的整数')`
  - 涉及符号: `setState()`
- `L1179:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('setKey', value)`
  - 涉及符号: `setState()`
- `L1190:25` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('setText', value)`
  - 涉及符号: `setState()`
- `L1194:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('setTTL', value)`
  - 涉及符号: `setState()`
- `L1232:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('setError', '请填写键名，不能为空')`
  - 涉及符号: `setState()`
- `L1237:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('setError', built.error)`
  - 涉及符号: `setState()`
- `L1242:25` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('setBusy', true)`
  - 涉及符号: `setState()`
- `L1264:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushConfirm', value)`
  - 涉及符号: `setState()`
- `L1268:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushText', value)`
  - 涉及符号: `setState()`
- `L1272:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushNote', value)`
  - 涉及符号: `setState()`
- `L1283:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushError', '请先勾选第一级确认')`
  - 涉及符号: `setState()`
- `L1287:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushError', `第二级确认短语不匹配：请逐字输入「${expected}」`)`
  - 涉及符号: `setState()`
- `L1291:30` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushError', '请填写审计说明（至少 2 个字符）')`
  - 涉及符号: `setState()`
- `L1296:27` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('flushBusy', true)`
  - 涉及符号: `setState()`
- `L1350:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('cfgError', errText(err))`
  - 涉及符号: `setState()`
- `L1370:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('cfgError', 'maxmemory 格式不对：请填字节整数或 kb/mb/gb 后缀（0 表示不限制）')`
  - 涉及符号: `setState()`
- `L1374:28` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('cfgError', 'timeout 无效：请填 0 或正整数秒')`
  - 涉及符号: `setState()`
- `L1377:25` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('cfgBusy', true)`
  - 涉及符号: `setState()`
- `L1420:26` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('connOpen', false)`
  - 涉及符号: `setState()`
- `L1432:24` **TS2554** Expected 1 arguments, but got 2.
  - 源码: `setState('notice', null)`
  - 涉及符号: `setState()`

## src/views/db-tables/useTables.ts（51 条）

- `L4:29` **TS2307** Cannot find module 'solid-js/store' or its corresponding type declarations.
  - 源码: `import { createStore } from 'solid-js/store'`
  - 涉及符号: `solid-js/store`
- `L205:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L229:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L234:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L243:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L250:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L262:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L270:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L291:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L303:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L316:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L322:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L328:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L337:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L357:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L370:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L377:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L386:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L408:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L437:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L444:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L458:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L471:29` **TS7006** Parameter 'filter' implicitly has an 'any' type.
  - 源码: `return S.filters.map((filter) =>`
  - 涉及符号: `filter`
- `L477:27` **TS7006** Parameter 'filter' implicitly has an 'any' type.
  - 源码: `return S.filters.map((filter) => {`
  - 涉及符号: `filter`
- `L494:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L501:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L513:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L522:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L530:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L540:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L546:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L547:34` **TS7006** Parameter 'item' implicitly has an 'any' type.
  - 源码: `s.filters = s.filters.map((item, i) => (i === index ? { ...item, ...patch } : item))`
  - 涉及符号: `item`
- `L547:40` **TS7006** Parameter 'i' implicitly has an 'any' type.
  - 源码: `s.filters = s.filters.map((item, i) => (i === index ? { ...item, ...patch } : item))`
  - 涉及符号: `i`
- `L552:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L553:37` **TS7006** Parameter '_' implicitly has an 'any' type.
  - 源码: `s.filters = s.filters.filter((_, i) => i !== index)`
  - 涉及符号: `_`
- `L553:40` **TS7006** Parameter 'i' implicitly has an 'any' type.
  - 源码: `s.filters = s.filters.filter((_, i) => i !== index)`
  - 涉及符号: `i`
- `L558:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L566:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L575:36` **TS7006** Parameter 'item' implicitly has an 'any' type.
  - 源码: `const existing = S.order.find((item) => item.column === column)`
  - 涉及符号: `item`
- `L576:26` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `if (!existing) setS((s) => { s.order = [{ column, direction: 'asc' }] })`
  - 涉及符号: `s`
- `L577:50` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `else if (existing.direction === 'asc') setS((s) => { s.order = [{ column, direction: 'desc' }] })`
  - 涉及符号: `s`
- `L578:16` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `else setS((s) => { s.order = [] })`
  - 涉及符号: `s`
- `L579:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L609:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L684:52` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `if (S.rows.length === 1 && S.page > 1) setS((s) => { s.page -= 1 })`
  - 涉及符号: `s`
- `L744:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L755:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L763:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L775:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L784:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L849:32` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `dismissNotice: () => setS((s) => { s.notice = null }),`
  - 涉及符号: `s`

## src/views/db/useDb.ts（39 条）

- `L5:29` **TS2307** Cannot find module 'solid-js/store' or its corresponding type declarations.
  - 源码: `import { createStore } from 'solid-js/store'`
  - 涉及符号: `solid-js/store`
- `L233:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L254:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L259:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L269:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L279:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L287:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L295:17` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L322:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L332:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L341:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L348:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L358:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L406:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L413:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L424:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L433:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L440:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L450:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L477:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L488:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L498:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L505:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L514:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L536:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L553:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L560:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L572:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L583:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L591:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L600:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L608:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L616:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L624:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L635:46` **TS7006** Parameter 'item' implicitly has an 'any' type.
  - 源码: `currentInstance: () => S.instances.find((item) => item.name === S.selected),`
  - 涉及符号: `item`
- `L679:37` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setSlowSchema: (value) => setS((s) => { s.slowSchema = value }),`
  - 涉及符号: `s`
- `L680:36` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setSlowMinMs: (value) => setS((s) => { s.slowMinMs = value }),`
  - 涉及符号: `s`
- `L681:36` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setSlowLimit: (value) => setS((s) => { s.slowLimit = value }),`
  - 涉及符号: `s`
- `L686:32` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `dismissNotice: () => setS((s) => { s.notice = null }),`
  - 涉及符号: `s`

## src/views/slowquery/useSlowQuery.ts（23 条）

- `L4:29` **TS2307** Cannot find module 'solid-js/store' or its corresponding type declarations.
  - 源码: `import { createStore } from 'solid-js/store'`
  - 涉及符号: `solid-js/store`
- `L106:16` **TS7006** Parameter 'row' implicitly has an 'any' type.
  - 源码: `.filter((row) => withinRange(row, range()))`
  - 涉及符号: `row`
- `L108:14` **TS7006** Parameter 'a' implicitly has an 'any' type.
  - 源码: `.sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0))`
  - 涉及符号: `a`
- `L108:17` **TS7006** Parameter 'b' implicitly has an 'any' type.
  - 源码: `.sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0))`
  - 涉及符号: `b`
- `L117:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L130:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L137:40` **TS7006** Parameter 'inst' implicitly has an 'any' type.
  - 源码: `const chosen = S.instances.filter((inst) => S.picked[instanceKey(inst)] && inst.reachable)`
  - 涉及符号: `inst`
- `L139:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L145:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L155:30` **TS7006** Parameter 'inst' implicitly has an 'any' type.
  - 源码: `const jobs = chosen.map((inst) =>`
  - 涉及符号: `inst`
- `L195:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L206:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L217:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L229:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L236:15` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L249:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L260:13` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L267:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L274:11` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setS((s) => {`
  - 涉及符号: `s`
- `L300:30` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setRange: (key) => setS((s) => { s.rangeKey = key }),`
  - 涉及符号: `s`
- `L301:30` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setTop: (value) => setS((s) => { s.top = value }),`
  - 涉及符号: `s`
- `L302:32` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setMinMs: (value) => setS((s) => { s.minMs = value }),`
  - 涉及符号: `s`
- `L303:29` **TS7006** Parameter 's' implicitly has an 'any' type.
  - 源码: `setSort: (key) => setS((s) => { s.sortKey = key }),`
  - 涉及符号: `s`

## src/views/files/useFiles.ts（10 条）

- `L469:17` **TS2304** Cannot find name 'formatSize'.
  - 源码: `size: formatSize(bytes.length),`
  - 涉及符号: `formatSize`
- `L495:65` **TS2304** Cannot find name 'formatSize'.
  - 源码: `setStatusLine(tr('files.edit.saved', '已保存（{size}）', { size: formatSize(result.size) }), 'ok')`
  - 涉及符号: `formatSize`
- `L563:17` **TS2304** Cannot find name 'formatSize'.
  - 源码: `size: formatSize(entry.size),`
  - 涉及符号: `formatSize`
- `L589:17` **TS2304** Cannot find name 'formatSize'.
  - 源码: `size: formatSize(data.size_bytes),`
  - 涉及符号: `formatSize`
- `L637:17` **TS2304** Cannot find name 'formatSize'.
  - 源码: `done: formatSize(offset),`
  - 涉及符号: `formatSize`
- `L638:18` **TS2304** Cannot find name 'formatSize'.
  - 源码: `total: formatSize(file.size),`
  - 涉及符号: `formatSize`
- `L709:23` **TS2304** Cannot find name 'formatSize'.
  - 源码: `size: formatSize(state.received),`
  - 涉及符号: `formatSize`
- `L1177:15` **TS2304** Cannot find name 'formatSize'.
  - 源码: `size: formatSize(result.size_bytes),`
  - 涉及符号: `formatSize`
- `L1198:15` **TS2304** Cannot find name 'formatSize'.
  - 源码: `size: formatSize(result.bytes),`
  - 涉及符号: `formatSize`
- `L1242:65` **TS2304** Cannot find name 'formatSize'.
  - 源码: `detail: result.kind === 'dir' ? `${result.entries} 项` : formatSize(result.bytes),`
  - 涉及符号: `formatSize`

## src/views/integrity/OverviewPanel.tsx（4 条）

- `L61:28` **TS2339** Property 'message' does not exist on type 'true'.
  - 源码: `message={err().message}`
  - 涉及符号: `message`
- `L62:25` **TS2339** Property 'hint' does not exist on type 'true'.
  - 源码: `hint={err().hint ?? '请确认 kore 服务在运行，然后重试。'}`
  - 涉及符号: `hint`
- `L63:25` **TS2339** Property 'code' does not exist on type 'true'.
  - 源码: `code={err().code}`
  - 涉及符号: `code`
- `L166:16` **TS2322** Type '{ type: "button"; class: string; disabled: boolean; "aria-busy": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; disabled: boolean; "aria-busy": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-busy"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-busy"`

## src/views/ssl/DeployPanel.tsx（4 条）

- `L49:29` **TS2551** Property 'steps' does not exist on type 'DeployRecord'. Did you mean 'sites'?
  - 源码: `<Show when={props.rec.steps && props.rec.steps.length > 0}>`
  - 涉及符号: `steps`
- `L49:48` **TS2551** Property 'steps' does not exist on type 'DeployRecord'. Did you mean 'sites'?
  - 源码: `<Show when={props.rec.steps && props.rec.steps.length > 0}>`
  - 涉及符号: `steps`
- `L51:35` **TS2551** Property 'steps' does not exist on type 'DeployRecord'. Did you mean 'sites'?
  - 源码: `<summary>待执行 {props.rec.steps.length} 步（经 site 受控通道）</summary>`
  - 涉及符号: `steps`
- `L53:34` **TS2551** Property 'steps' does not exist on type 'DeployRecord'. Did you mean 'sites'?
  - 源码: `<For each={props.rec.steps}>`
  - 涉及符号: `steps`

## src/views/alert-rules/index.tsx（3 条）

- `L229:8` **TS2745** This JSX tag's 'children' prop expects type 'never' which requires multiple children, but only a single child was provided.
  - 源码: `<Show when={formOpen() ? formKey() : 0} keyed>`
  - 涉及符号: `s `
- `L229:8` **TS2769** No overload matches this call.
  - The last overload gave the following error.
  - This JSX tag's 'children' prop expects type 'never' which requires multiple children, but only a single child was provided.
  - 源码: `<Show when={formOpen() ? formKey() : 0} keyed>`
- `L229:47` **TS2769** No overload matches this call.
  - The last overload gave the following error.
  - Type 'true' is not assignable to type 'false'.
  - 源码: `<Show when={formOpen() ? formKey() : 0} keyed>`

## src/views/discover/CatalogPanel.tsx（3 条）

- `L222:76` **TS2531** Object is possibly 'null'.
  - 源码: `title={row().container ? `运行时长来自容器状态：${row().container.status}` : undefined}`
  - 涉及符号: `null`
- `L231:58` **TS2531** Object is possibly 'null'.
  - 源码: `? `常驻内存 ${fmtMem(row().proc.rss_kib)} · CPU ${fmtCPU(row().proc.cpu_pct)}（process.list 采样）``
  - 涉及符号: `null`
- `L231:94` **TS2531** Object is possibly 'null'.
  - 源码: `? `常驻内存 ${fmtMem(row().proc.rss_kib)} · CPU ${fmtCPU(row().proc.cpu_pct)}（process.list 采样）``
  - 涉及符号: `null`

## src/views/log-alerts/index.tsx（3 条）

- `L339:8` **TS2745** This JSX tag's 'children' prop expects type 'never' which requires multiple children, but only a single child was provided.
  - 源码: `<Show when={formOpen() ? formKey() : 0} keyed>`
  - 涉及符号: `s `
- `L339:8` **TS2769** No overload matches this call.
  - The last overload gave the following error.
  - This JSX tag's 'children' prop expects type 'never' which requires multiple children, but only a single child was provided.
  - 源码: `<Show when={formOpen() ? formKey() : 0} keyed>`
- `L339:47` **TS2769** No overload matches this call.
  - The last overload gave the following error.
  - Type 'true' is not assignable to type 'false'.
  - 源码: `<Show when={formOpen() ? formKey() : 0} keyed>`

## src/views/container/EngineTab.tsx（2 条）

- `L147:66` **TS2345** Argument of type 'string | boolean' is not assignable to parameter of type 'string'.
  - Type 'boolean' is not assignable to type 'string'.
  - 源码: `{ action: props.engine.actionLabel(confirm()) },`
  - 涉及符号: `string | boolean`
- `L160:66` **TS2345** Argument of type 'string | boolean' is not assignable to parameter of type 'string'.
  - Type 'boolean' is not assignable to type 'string'.
  - 源码: `action: props.engine.actionLabel(confirm()),`
  - 涉及符号: `string | boolean`

## src/views/db-tables/index.tsx（2 条）

- `L41:12` **TS2322** Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button type="button" class="btn" aria-pressed={c.dbType() === 'mysql'} onClick={() => c.switchType('mysql')}>`
  - 涉及符号: `"aria-pressed"`
- `L44:12` **TS2322** Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/db/AutoBanner.tsx（2 条）

- `L104:56` **TS2345** Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
  - Type 'undefined' is not assignable to type 'string'.
  - 源码: `version: versionText(svc().server_version || svc().client_version),`
  - 涉及符号: `string | undefined`
- `L116:56` **TS2345** Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
  - Type 'undefined' is not assignable to type 'string'.
  - 源码: `version: versionText(svc().server_version),`
  - 涉及符号: `string | undefined`

## src/views/db/index.tsx（2 条）

- `L48:14` **TS2322** Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`
- `L56:14` **TS2322** Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/fault-drill/index.tsx（2 条）

- `L99:44` **TS2769** No overload matches this call.
  - The last overload gave the following error.
  - Type 'string | undefined' is not assignable to type 'string'.
  - Type 'undefined' is not assignable to type 'string'.
  - 源码: `setRunResult({ scenarioName: scn.name, targetName: target.name, result, recoverMs })`
  - 涉及符号: `setRunResult()`
- `L106:9` **TS2322** Type 'string | undefined' is not assignable to type 'string'.
  - Type 'undefined' is not assignable to type 'string'.
  - 源码: `targetName: target.name,`
  - 涉及符号: `string | undefined`

## src/views/sites/index.tsx（2 条）

- `L293:12` **TS2322** Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => boolean; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => boolean; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-expanded"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-expanded"`
- `L425:20` **TS2322** Type '{ type: "button"; class: (string | { 'is-active': boolean; })[]; "aria-pressed": boolean; onClick: () => "all" | "off" | "on"; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: (string | { 'is-active': boolean; })[]; "aria-pressed": boolean; onClick: () => "all" | "off" | "on"; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/store/index.tsx（2 条）

- `L193:16` **TS2322** Type '{ type: "button"; class: string; "data-scope": string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "data-scope": string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`
- `L208:16` **TS2322** Type '{ type: "button"; class: string; "data-cat": string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "data-cat": string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/terminal/index.tsx（2 条）

- `L120:34` **TS2322** Type 'Tab[]' is not assignable to type 'void'.
  - 源码: `const updateTabs = (): void => setTabs((prev) => prev.slice())`
  - 涉及符号: `Tab[]`
- `L1066:20` **TS2322** Type '{ type: "button"; role: "tab"; "aria-selected": boolean; class: (string | { 'is-active': boolean; })[]; title: string; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; role: "tab"; "aria-selected": boolean; class: (string | { 'is-active': boolean; })[]; title: string; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-selected"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-selected"`

## src/views/appdeploy/ProgressBar.tsx（1 条）

- `L8:8` **TS2322** Type '{ class: string[]; role: "status"; "aria-live": "polite"; "aria-busy": boolean; children: Element[]; }' is not assignable to type 'HTMLAttributes<HTMLDivElement> & Properties<HTMLDivElement>'.
  - Type '{ class: string[]; role: "status"; "aria-live": "polite"; "aria-busy": boolean; children: Element[]; }' is not assignable to type 'HTMLAttributes<HTMLDivElement>'.
  - Types of property '"aria-busy"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<div`
  - 涉及符号: `"aria-busy"`

## src/views/appdeploy/TemplatesPanel.tsx（1 条）

- `L55:18` **TS2322** Type '{ type: "button"; class: (string | { active: boolean; })[]; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: (string | { active: boolean; })[]; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/batch/ExecutionPanel.tsx（1 条）

- `L82:8` **TS2322** Type '{ class: string; role: "log"; "aria-live": "polite"; "aria-busy": boolean; "aria-label": string; children: Element; }' is not assignable to type 'HTMLAttributes<HTMLDivElement> & Properties<HTMLDivElement>'.
  - Type '{ class: string; role: "log"; "aria-live": "polite"; "aria-busy": boolean; "aria-label": string; children: Element; }' is not assignable to type 'HTMLAttributes<HTMLDivElement>'.
  - Types of property '"aria-busy"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<div`
  - 涉及符号: `"aria-busy"`

## src/views/batch/TargetPicker.tsx（1 条）

- `L57:14` **TS2322** Type '{ type: "button"; class: (string | { 'is-active': boolean; })[]; "data-action": string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: (string | { 'is-active': boolean; })[]; "data-action": string; "aria-pressed": boolean; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/container/useDrawer.ts（1 条）

- `L106:13` **TS2345** Argument of type 'ExecState' is not assignable to parameter of type '(state: ExecState) => void | ExecState'.
  - Type 'ExecState' provides no match for the signature '(state: ExecState): void | ExecState'.
  - 源码: `setExec(freshExec())`
  - 涉及符号: `setExec()`

## src/views/db/DatabasesPanel.tsx（1 条）

- `L208:24` **TS2322** Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/db/ExecPanel.tsx（1 条）

- `L157:8` **TS2322** Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => boolean; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => boolean; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-expanded"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-expanded"`

## src/views/db/InstancesPanel.tsx（1 条）

- `L71:20` **TS2322** Type '{ type: "button"; role: "listitem"; class: (string | { 'is-active': boolean; })[]; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; role: "listitem"; class: (string | { 'is-active': boolean; })[]; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/db/SqlConsole.tsx（1 条）

- `L45:10` **TS2322** Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => void; children: (string | number)[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => void; children: (string | number)[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-expanded"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-expanded"`

## src/views/db/TableStructurePanel.tsx（1 条）

- `L59:24` **TS2322** Type '{ type: "button"; class: (string | { 'is-active': boolean; })[]; "aria-pressed": boolean; title: string; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: (string | { 'is-active': boolean; })[]; "aria-pressed": boolean; title: string; onClick: () => void; children: string; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/db/UsersPanel.tsx（1 条）

- `L233:8` **TS2322** Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-expanded"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button type="button" class="dbv-collapse-head" aria-expanded={open()} onClick={toggleOpen}>`
  - 涉及符号: `"aria-expanded"`

## src/views/disk-analysis/DiskRing.tsx（1 条）

- `L99:15` **TS17001** JSX elements cannot have multiple attributes with the same name.
  - 源码: `class={{ 'is-active': active() === arc.index }}`

## src/views/files/Dialogs.tsx（1 条）

- `L514:9` **TS2304** Cannot find name 'setFinished'.
  - 源码: `setFinished(true)`
  - 涉及符号: `setFinished`

## src/views/integrity/Dialogs.tsx（1 条）

- `L102:14` **TS2322** Type '{ type: "button"; class: (string | { 'is-on': boolean; })[]; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: (string | { 'is-on': boolean; })[]; "aria-pressed": boolean; onClick: () => void; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-pressed"' are incompatible.
  - Type 'boolean' is not assignable to type '"mixed" | EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-pressed"`

## src/views/logs/MaintenanceDrawer.tsx（1 条）

- `L74:62` **TS2322** Type 'string | undefined' is not assignable to type 'string | number'.
  - Type 'undefined' is not assignable to type 'string | number'.
  - 源码: `? tt('maint.quarantine', ' · 回收区：{dir}', { dir: result().quarantine_dir })`
  - 涉及符号: `string | undefined`

## src/views/logs/api.ts（1 条）

- `L438:26` **TS2322** Type 'Uint8Array<ArrayBufferLike>' is not assignable to type 'BlobPart'.
  - Type 'Uint8Array<ArrayBufferLike>' is not assignable to type 'ArrayBufferView<ArrayBuffer>'.
  - Types of property 'buffer' are incompatible.
  - Type 'ArrayBufferLike' is not assignable to type 'ArrayBuffer'.
  - Type 'SharedArrayBuffer' is not assignable to type 'ArrayBuffer'.
  - Types of property '[Symbol.toStringTag]' are incompatible.
  - Type '"SharedArrayBuffer"' is not assignable to type '"ArrayBuffer"'.
  - 源码: `const blob = new Blob([base64ToBytes(data.data_base64)], { type: 'text/plain' })`
  - 涉及符号: `buffer`

## src/views/migrate/index.tsx（1 条）

- `L366:15` **TS2322** Type '{ id: string; ref: (el: HTMLInputElement) => HTMLInputElement; class: string; type: "file"; accept: string; tabIndex: number; onChange: (event: Event & { ...; }) => void; }' is not assignable to type 'InputHTMLAttributes<HTMLInputElement> & Properties<HTMLInputElement>'.
  - Property 'tabIndex' does not exist on type 'InputHTMLAttributes<HTMLInputElement> & Properties<HTMLInputElement>'. Did you mean 'tabindex'?
  - 源码: `tabIndex={-1}`
  - 涉及符号: `{ id: string; ref: (el: HTMLInputElement) => HTMLInputElement; class: string; type: "file"; accept: string; tabIndex: number; onChange: (event: Event & { ...; }) => void; }`

## src/views/monitor/cards.tsx（1 条）

- `L253:19` **TS17001** JSX elements cannot have multiple attributes with the same name.
  - 源码: `class={{ 'is-warn': item.tone === 'warn', 'is-fail': item.tone === 'fail', 'is-alt': item.tone === 'alt' }}`

## src/views/monitor/history.tsx（1 条）

- `L455:20` **TS2367** This comparison appears to be unintentional because the types '2 | 3 | 4' and '1' have no overlap.
  - 源码: `const frac = ticks === 1 ? 0 : i / (ticks - 1)`
  - 涉及符号: `2 | 3 | 4`

## src/views/process/TrendChart.tsx（1 条）

- `L180:20` **TS2367** This comparison appears to be unintentional because the types '2 | 3 | 4' and '1' have no overlap.
  - 源码: `const frac = ticks === 1 ? 0 : i / (ticks - 1)`
  - 涉及符号: `2 | 3 | 4`

## src/views/runtimes/VersionsPanel.tsx（1 条）

- `L110:22` **TS2322** Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: (event: MouseEvent & { currentTarget: HTMLButtonElement; target: Element; }) => void; children: (string | Element)[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  - Type '{ type: "button"; class: string; "aria-expanded": boolean; onClick: (event: MouseEvent & { currentTarget: HTMLButtonElement; target: Element; }) => void; children: (string | Element)[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
  - Types of property '"aria-expanded"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<button`
  - 涉及符号: `"aria-expanded"`

## src/views/runtimes/controller.ts（1 条）

- `L16:46` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `import type { PluginAvailability, RuntimeId, RuntimeTab } from './types'`
  - 涉及符号: `RuntimeTab`

## src/views/runtimes/useDoctor.ts（1 条）

- `L7:42` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `import type { DoctorCheck, DoctorResult, RuntimeTab } from './types'`
  - 涉及符号: `RuntimeTab`

## src/views/runtimes/useExt.ts（1 条）

- `L11:77` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `import type { ExtInstallResult, ExtListResult, ExtPackage, ExtRemoveResult, RuntimeTab } from './types'`
  - 涉及符号: `RuntimeTab`

## src/views/runtimes/useGuard.ts（1 条）

- `L18:3` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `RuntimeTab,`
  - 涉及符号: `RuntimeTab`

## src/views/runtimes/useProjects.ts（1 条）

- `L8:45` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `import type { ProjectEntry, ProjectsResult, RuntimeTab } from './types'`
  - 涉及符号: `RuntimeTab`

## src/views/runtimes/useVenv.ts（1 条）

- `L14:3` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `RuntimeTab,`
  - 涉及符号: `RuntimeTab`

## src/views/runtimes/useVersions.ts（1 条）

- `L9:15` **TS2305** Module '"./types"' has no exported member 'RuntimeTab'.
  - 源码: `import type { RuntimeTab, RuntimeInfo, RuntimeVersion, UseResult, VersionsResult } from './types'`
  - 涉及符号: `RuntimeTab`

## src/views/sites/TrafficPanel.tsx（1 条）

- `L95:42` **TS2532** Object is possibly 'undefined'.
  - 源码: `<Show when={r().tried && r().tried.length > 0}>`
  - 涉及符号: `undefined`

## src/views/store/StoreCard.tsx（1 条）

- `L20:6` **TS2322** Type '{ class: (string | { 'is-installed': true; })[]; "data-plugin-id": string; "aria-busy": boolean; children: Element[]; }' is not assignable to type 'HTMLAttributes<HTMLElement> & Properties<HTMLElement>'.
  - Type '{ class: (string | { 'is-installed': true; })[]; "data-plugin-id": string; "aria-busy": boolean; children: Element[]; }' is not assignable to type 'HTMLAttributes<HTMLElement>'.
  - Types of property '"aria-busy"' are incompatible.
  - Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
  - 源码: `<article`
  - 涉及符号: `"aria-busy"`

