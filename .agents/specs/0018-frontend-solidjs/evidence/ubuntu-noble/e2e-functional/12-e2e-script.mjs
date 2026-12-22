import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:18893';
const PW = fs.readFileSync('/home/kore/e2e/admin.pw', 'utf8').trim();
const SHOT_DIR = process.env.SHOT_DIR || '/home/kore/e2e/shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = { scenarios: {}, errors: [] };

async function login(page, mobile) {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.fill('#kore-password', PW);
  await page.locator('button', { hasText: '登录' }).first().click();
  await page.waitForSelector('#app-view .app-view', { timeout: 20000 });
  await page.waitForTimeout(800);
}

async function newPage(browser, mobile) {
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => results.errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') { const l = m.location(); results.errors.push(`console: ${m.text().slice(0, 200)} url=${l.url || ''}`); } });
  page.on('response', r => { if (r.status() >= 400) (results.httpErrors ||= []).push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  await login(page, mobile);
  return page;
}

async function shot(page, name, mobile) {
  const p = `${SHOT_DIR}/${name}-${mobile ? 'mobile' : 'desktop'}-20261223.png`;
  await page.screenshot({ path: p, fullPage: !mobile });
  return p;
}

async function bodyText(page) { return (await page.locator('body').innerText()).replace(/\n{3,}/g, '\n\n'); }
async function goto(page, route) {
  await page.goto(BASE + '/#/' + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
}
async function clickText(page, text, opts = {}) {
  const loc = page.locator('button:visible, [role=button]:visible, a:visible').filter({ hasText: text });
  const n = await loc.count();
  if (!n) throw new Error(`button not found: ${text}`);
  await loc.nth(opts.nth ?? 0).click();
  await page.waitForTimeout(opts.wait ?? 1200);
}
function clip(s, n = 3000) { return (s || '').slice(0, n); }

const scenarios = {
  async site(page) {
    const out = { steps: [] };
    const ensureSite = async (domain) => {
      await goto(page, 'sites/sites?section=sites');
      if (await page.locator(`li[data-site="${domain}"]`).count()) return false;
      await page.fill('input[placeholder="demo.kore.test"]', domain);
      await clickText(page, '一键创建站点', { wait: 4000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      return true;
    };
    // 1) two real sites: one stays, one is toggled + deleted
    const createdA = await ensureSite('e2e2.kore.test');
    let t = await bodyText(page);
    out.steps.push({ action: 'create e2e2.kore.test', ok: (await page.locator('li[data-site="e2e2.kore.test"]').count()) > 0, createdNow: createdA, text: clip(t, 1000) });
    const createdB = await ensureSite('e2e-del.kore.test');
    out.steps.push({ action: 'create e2e-del.kore.test', ok: (await page.locator('li[data-site="e2e-del.kore.test"]').count()) > 0, createdNow: createdB });
    const target = 'e2e-del.kore.test';
    // 2) disable
    await page.locator(`li[data-site="${target}"] button`, { hasText: '停用' }).first().click();
    await page.waitForTimeout(2500);
    t = await bodyText(page);
    out.steps.push({ action: 'disable ' + target, ok: /已停用/.test(t), text: clip(t, 900) });
    // 3) enable again
    await page.locator(`li[data-site="${target}"] button`, { hasText: '启用' }).first().click();
    await page.waitForTimeout(2500);
    t = await bodyText(page);
    out.steps.push({ action: 'enable ' + target, ok: /已启用/.test(t), text: clip(t, 700) });
    // 4) delete through confirm dialog
    await page.locator(`li[data-site="${target}"] button.sites-danger`).first().click();
    await page.waitForTimeout(800);
    const dlg = page.locator('[role=dialog]:visible, dialog:visible, .kore-dialog:visible, .modal:visible').first();
    const btns = await dlg.locator('button').allInnerTexts();
    await dlg.locator('button', { hasText: /删除|确认|确定/ }).last().click();
    await page.waitForTimeout(3000);
    t = await bodyText(page);
    out.steps.push({ action: 'delete ' + target, ok: /已处理删除/.test(t) && (await page.locator(`li[data-site="${target}"]`).count()) === 0, buttons: btns, text: clip(t, 900) });
    // 5) survivor still listed
    out.steps.push({ action: 'e2e2 still listed', ok: (await page.locator('li[data-site="e2e2.kore.test"]').count()) > 0 });
    out.desktopShot = await shot(page, 'site-functional', false);
    return out;
  },

  async file(page) {
    const out = { steps: [] };
    await goto(page, 'files/files');
    // enter /tmp/e2e-files
    await page.locator('tr.files-row', { hasText: 'tmp/' }).first().locator('.files-name-text').click();
    await page.waitForTimeout(1200);
    await page.locator('tr.files-row', { hasText: 'e2e-files/' }).first().locator('.files-name-text').click();
    await page.waitForTimeout(1200);
    const hasRow = async name => page.locator('tr.files-row', { hasText: name }).count();
    // 1) new directory
    if (!(await hasRow('demo-dir/'))) {
      await clickText(page, '新建');
      await clickText(page, '新建目录');
      const dlg = page.locator('[role=dialog]:visible, .kore-dialog:visible, dialog:visible').first();
      await dlg.locator('input').first().fill('demo-dir');
      await dlg.locator('button', { hasText: '创建' }).click();
      await page.waitForTimeout(2000);
    }
    let t = await bodyText(page);
    out.steps.push({ action: 'mkdir demo-dir', ok: (await hasRow('demo-dir/')) > 0, row: await hasRow('demo-dir/') });
    // 2) new file
    if (!(await hasRow('note.txt'))) {
      await clickText(page, '新建');
      await clickText(page, '新建文件');
      const dlg = page.locator('[role=dialog]:visible, .kore-dialog:visible, dialog:visible').first();
      await dlg.locator('input').first().fill('note.txt');
      await dlg.locator('button', { hasText: '创建' }).click();
      await page.waitForTimeout(2000);
    }
    out.steps.push({ action: 'create note.txt', ok: (await hasRow('note.txt')) > 0 });
    // 3) open file and edit
    await page.locator('tr.files-row', { hasText: 'note.txt' }).first().locator('.files-name-text').click();
    await page.waitForTimeout(1500);
    t = await bodyText(page);
    out.steps.push({ action: 'select note.txt', ok: /note\.txt/.test(t), buttons: (await page.locator('button:visible').allInnerTexts()).filter(x => /编辑|预览|下载|删除/.test(x)) });
    await page.locator('button:visible', { hasText: '编辑' }).first().click();
    await page.waitForTimeout(2000);
    const taCount = await page.locator('textarea:visible').count();
    const ta = page.locator('textarea:visible').first();
    const content = 'kore e2e functional 20261223';
    out.debugEdit = {
      editorPane: await page.locator('.files-editor-pane').count(),
      saveOps: await page.locator('.files-save-ops button').allInnerTexts().catch(() => []),
      saveNoteText: await page.locator('.files-save-note').innerText().catch(() => ''),
      taAria: await ta.getAttribute('aria-label').catch(() => ''),
    };
    if (taCount) await ta.fill(content);
    out.debugEdit.saveButtons = (await page.locator('button:visible').allInnerTexts()).filter(x => /保存/.test(x));
    await page.locator('.files-save-ops button', { hasText: '保存' }).first().click();
    await page.waitForTimeout(3000);
    const taGone = (await page.locator('textarea:visible').count()) === 0;
    const saveNote = await page.locator('.files-save-note').innerText().catch(() => '');
    out.debugEdit.after = { taGone, saveNote, editorPane: await page.locator('.files-editor-pane').count() };
    t = await bodyText(page);
    const editorPaneAfter = await page.locator('.files-editor-pane').count();
    out.steps.push({ action: 'edit+save note.txt', ok: editorPaneAfter === 0, taCount, taGone, saveNote, editorPaneAfter, text: clip(t, 600) });
    // 4) delete to trash
    const row = page.locator('tr.files-row', { hasText: 'note.txt' }).first();
    await row.locator('button.files-more, button[aria-label^="更多操作"]').first().click();
    await page.waitForTimeout(600);
    await page.locator('.files-ops-menu button', { hasText: '删除（进回收站）' }).first().click();
    await page.waitForTimeout(800);
    const dlg2 = page.locator('[role=dialog]:visible, .kore-dialog:visible, dialog:visible').first();
    const dbtns = await dlg2.locator('button').allInnerTexts().catch(() => []);
    if (dbtns.length) await dlg2.locator('button', { hasText: /移入回收站/ }).last().click();
    await page.waitForTimeout(2500);
    t = await bodyText(page);
    out.steps.push({ action: 'delete note.txt to trash', ok: (await hasRow('note.txt')) === 0, buttons: dbtns, text: clip(t, 700) });
    // 5) trash tab shows it
    await page.locator('button.files-tab', { hasText: '回收站' }).first().click();
    await page.waitForTimeout(2000);
    t = await bodyText(page);
    out.steps.push({ action: 'trash lists note.txt', ok: /note\.txt/.test(t), text: clip(t, 900) });
    out.desktopShot = await shot(page, 'file-functional', false);
    return out;
  },

  async backup(page) {
    const out = { steps: [] };
    await goto(page, 'files/backup');
    await page.fill('input[placeholder="site-20261222"]', 'e2e-backup');
    const src = page.locator('#bkv-create-paths');
    await src.fill('/var/www/html');
    await clickText(page, '创建备份', { wait: 1500 });
    // wait for the job to finish (status text or list row)
    let done = false, t = '';
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(2000);
      t = await bodyText(page);
      if (/备份完成|已完成|成功/.test(t) && /e2e-backup/.test(t)) { done = true; break; }
      if (/失败|错误/.test(t) && /e2e-backup/.test(t)) break;
    }
    out.steps.push({ action: 'create+run backup e2e-backup', ok: done, text: clip(t, 2200) });
    out.desktopShot = await shot(page, 'backup-functional', false);
    // delete via list row
    const row = page.locator('tr, li, .bkv-item, .bkv-row').filter({ hasText: 'e2e-backup' }).first();
    out.rowCount = await page.locator('tr, li, .bkv-item, .bkv-row').filter({ hasText: 'e2e-backup' }).count();
    const delBtn = page.locator('button:visible', { hasText: '删除' }).first();
    if (await delBtn.count()) {
      await delBtn.click();
      await page.waitForTimeout(800);
      const dlg = page.locator('[role=dialog]:visible, .kore-dialog:visible, dialog:visible').first();
      const btns = await dlg.locator('button').allInnerTexts().catch(() => []);
      if (btns.length) await dlg.locator('button', { hasText: /确认删除|删除/ }).last().click();
      await page.waitForTimeout(2500);
      t = await bodyText(page);
      out.steps.push({ action: 'delete backup', ok: /已删除备份/.test(t), buttons: btns, text: clip(t, 1200) });
    } else {
      out.steps.push({ action: 'delete backup', ok: false, text: 'delete button not found' });
    }
    return out;
  },

  async db(page) {
    const out = { steps: [] };
    const pw = process.env.KORE_DB_PW || '';
    await goto(page, 'db/db?section=db');
    const cfgBtn = page.locator('button:visible').filter({ hasText: /配置连接|修改连接/ }).first();
    await cfgBtn.click();
    await page.waitForTimeout(1200);
    await page.locator('#kore-field-cl-5').fill('kore');
    await page.locator('#kore-field-cl-6').fill(pw);
    await clickText(page, '保存并连接', { wait: 3000 });
    let t = await bodyText(page);
    out.steps.push({ action: 'connect MySQL 127.0.0.1:3306 as kore', ok: !/还没有数据库连接/.test(t), text: clip(t, 1400) });
    // choose database kore_e2e
    const dbBtn = page.locator('button:visible', { hasText: 'kore_e2e' }).first();
    if (await dbBtn.count()) { await dbBtn.click(); await page.waitForTimeout(2000); }
    t = await bodyText(page);
    out.steps.push({ action: 'open database kore_e2e', ok: (await dbBtn.count()) > 0, text: clip(t, 1000) });
    // run query
    const ta = page.locator('textarea[aria-label="SQL 输入"]').first();
    await ta.fill('SELECT * FROM kore_e2e.demo LIMIT 20');
    await clickText(page, '执行', { wait: 3000 });
    t = await bodyText(page);
    out.steps.push({ action: 'run SELECT * FROM demo', ok: /alpha/.test(t) && /beta/.test(t), text: clip(t, 1600) });
    out.desktopShot = await shot(page, 'db-functional', false);
    return out;
  },

  async monitor(page) {
    const out = { steps: [] };
    await goto(page, 'monitor/monitor?section=monitor');
    let t = await bodyText(page);
    const cpu = (t.match(/CPU 使用率\s*\n?\s*正常\s*\n?\s*([\d.]+)/) || [])[1];
    const mem = (t.match(/内存\s*\n?\s*正常\s*\n?\s*([\d.]+ MiB)/) || [])[1];
    out.steps.push({ action: 'monitor overview real data', ok: /数据来源：monitor 插件/.test(t) && /CPU 使用率/.test(t), cpu, mem, text: clip(t, 1200) });
    await goto(page, 'monitor/process');
    t = await bodyText(page);
    const rows = await page.locator('table tbody tr').count();
    out.steps.push({ action: 'process list real rows', ok: rows > 0 && /共 \d+ 个进程/.test(t), rows, text: clip(t, 700) });
    const firstRow = page.locator('table tbody tr').first();
    await firstRow.click();
    await page.waitForTimeout(1500);
    t = await bodyText(page);
    out.steps.push({ action: 'process detail', ok: /PID/.test(t) && /RSS/.test(t), text: clip(t, 900) });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(500);
    out.desktopShot = await shot(page, 'monitor-functional', false);
    return out;
  },

  async logs(page) {
    const out = { steps: [] };
    await goto(page, 'monitor/logs');
    if (await page.locator('button:visible', { hasText: '添加来源' }).count()) {
      await clickText(page, '添加来源', { wait: 1000 });
      const ta = page.locator('[role=dialog]:visible textarea, .kore-dialog:visible textarea, dialog:visible textarea').first();
      await ta.fill('app=/tmp/e2e-log/app.log');
      await clickText(page, '保存并生效', { wait: 2500 });
    }
    let t = await bodyText(page);
    out.steps.push({ action: 'add log source app=/tmp/e2e-log/app.log', ok: /app/.test(t), text: clip(t, 1200) });
    // select source in left list
    const srcBtn = page.locator('button.logs-src').filter({ hasText: 'app' }).first();
    if (await srcBtn.count()) { await srcBtn.click(); await page.waitForTimeout(1500); }
    const refreshBtn = page.locator('button:visible', { hasText: '刷新' }).first();
    if (await refreshBtn.count()) { await refreshBtn.click(); await page.waitForTimeout(2000); }
    t = await bodyText(page);
    out.steps.push({ action: 'open source app', ok: /line one/.test(t), text: clip(t, 1500) });
    // search keyword
    const search = page.locator('input:visible').filter({ hasNot: page.locator('[type=checkbox]') }).first();
    const inputs = await page.locator('input:visible').all();
    out.inputCount = inputs.length;
    const kw = page.locator('input[aria-label="搜索关键字"]').first();
    if (await kw.count()) {
      await kw.fill('warning');
      await page.waitForTimeout(2000);
      t = await bodyText(page);
      out.steps.push({ action: 'search keyword warning', ok: /warning line two/.test(t) && !/line one/.test(t), text: clip(t, 1000) });
    } else {
      out.steps.push({ action: 'search keyword', ok: false, text: 'search input not found' });
    }
    out.desktopShot = await shot(page, 'logs-functional', false);
    return out;
  },
};

function merge(target, src) { for (const [k, v] of Object.entries(src)) target[k] = v; }

const browser = await chromium.launch();
const only = process.argv.slice(2);
for (const [name, fn] of Object.entries(scenarios)) {
  if (only.length && !only.includes(name)) continue;
  results.scenarios[name] = {};
  const page = await newPage(browser, false);
  try {
    merge(results.scenarios[name], { status: 'ok', ...(await fn(page)) });
  } catch (e) {
    merge(results.scenarios[name], { status: 'FAILED', error: String(e).slice(0, 1500) });
  }
  await page.context().close();
  // mobile screenshot of the same route as the scenario's last page
  try {
    const mp = await newPage(browser, true);
    const lastUrl = page.url();
    await mp.goto(lastUrl || BASE + '/', { waitUntil: 'domcontentloaded' });
    await mp.waitForTimeout(2000);
    results.scenarios[name].mobileShot = await shot(mp, `${name}-functional`, true);
    await mp.context().close();
  } catch (e) {
    results.scenarios[name].mobileError = String(e).slice(0, 800);
  }
}
await browser.close();
fs.writeFileSync('/tmp/e2e-results.json', JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2).slice(0, 8000));
