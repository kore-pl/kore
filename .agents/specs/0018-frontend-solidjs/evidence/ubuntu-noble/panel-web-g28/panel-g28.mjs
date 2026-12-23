// G-28 panel-web 双端截图：真实 Chromium，桌面 1440x900 / 手机 390x844 独立 context。
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:18893'
const ENTRY = BASE + '/plugin-assets/panel-web@0.1.0/index.html'
const PW = process.env.KORE_ADMIN_PW
const OUT = process.env.SHOT_DIR || '/home/kore/shots'
const STAMP = '20261223'
const PAGES = [
  ['dashboard', '#/dashboard/dashboard'],
  ['store', '#/store/store'],
  ['plugins', '#/store/plugins'],
  ['settings', '#/settings/settings?section=settings'],
  ['sites', '#/sites/sites?section=sites'],
  ['files', '#/files/files'],
  ['db', '#/db/db?section=db'],
  ['monitor', '#/monitor/monitor?section=monitor'],
  ['terminal', '#/terminal/terminal'],
  ['security', '#/security/network?section=firewall'],
]

fs.mkdirSync(OUT, { recursive: true })

function attach(page, rec, name) {
  let cur = name
  page.on('console', (m) => {
    if (m.type() === 'error' && cur) rec[cur].console.push(m.text())
  })
  page.on('pageerror', (e) => {
    if (cur) rec[cur].pageerror.push(String(e))
  })
  page.on('requestfailed', (r) => {
    if (cur) rec[cur].failed.push({ url: r.url(), error: r.failure()?.errorText || '' })
  })
  page.on('response', (r) => {
    if (cur && r.status() >= 400) rec[cur].httpErrors.push({ url: r.url(), status: r.status() })
  })
  return (next) => { cur = next }
}

function start(rec, name) {
  rec[name] = { console: [], pageerror: [], failed: [], httpErrors: [] }
  return name
}

async function waitReady(page) {
  await page.waitForFunction(() => {
    const v = document.querySelector('#app-view .app-view')
    if (!v || v.children.length === 0) return false
    if (v.querySelector('[aria-busy="true"]')) return false
    return true
  }, null, { timeout: 180000 })
}

async function runContext(browser, label, contextOpts) {
  const ctx = await browser.newContext(contextOpts)
  const page = await ctx.newPage()
  const rec = {}
  const setCur = attach(page, rec, null)

  // 登录前探测：面板入口需要会话（未登录应 401）。
  const preLoginEntry = await ctx.request.get(ENTRY)
  rec.preLoginEntry = { status: preLoginEntry.status() }

  // 登录页在主壳 /（面板资产未登录不可达，见报告说明）。
  setCur(start(rec, 'login'))
  const loginResp = await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  rec.login.httpStatus = loginResp ? loginResp.status() : null
  await page.waitForSelector('#kore-username', { timeout: 120000 })
  await page.waitForTimeout(600)
  rec.login.title = await page.title()
  await page.screenshot({ path: path.join(OUT, `panel-web-login-${label}-${STAMP}.png`), fullPage: label === 'desktop' })

  await page.fill('#kore-username', 'admin')
  await page.fill('#kore-password', PW)
  setCur('login')
  await page.click('button[type=submit]')
  await page.waitForSelector('#app-view', { timeout: 180000 })
  await page.waitForTimeout(1000)
  rec.login.authed = (await page.evaluate(() => document.cookie.includes('kore_csrf'))) || (await page.evaluate(() => !!document.querySelector('#app-view')))

  for (const [name, route] of PAGES) {
    setCur(start(rec, name))
    await page.goto('about:blank')
    await page.goto(ENTRY + route, { waitUntil: 'domcontentloaded' })
    await waitReady(page)
    await page.waitForTimeout(500)
    rec[name].viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, docHeight: document.documentElement.scrollHeight }))
    rec[name].hash = await page.evaluate(() => location.hash)
    rec[name].title = await page.title()
    await page.screenshot({ path: path.join(OUT, `panel-web-${name}-${label}-${STAMP}.png`), fullPage: label === 'desktop' })
    setCur(null)
  }
  await ctx.close()
  return rec
}

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const out = { base: BASE, entry: ENTRY, time: new Date().toISOString(), desktop: null, mobile: null }
out.desktop = await runContext(browser, 'desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
out.mobile = await runContext(browser, 'mobile', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
await browser.close()
fs.writeFileSync(path.join(OUT, 'console-network.json'), JSON.stringify(out, null, 2))
console.log('G28_PLAYWRIGHT_OK')
