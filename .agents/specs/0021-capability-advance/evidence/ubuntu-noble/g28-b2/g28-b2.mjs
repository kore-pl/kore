// G-28 批次2 双端截图：真实 Chromium；桌面 1440x900 full-page / 手机 390x844 独立 context。
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:18891'
const PW = process.env.KORE_ADMIN_PW
const OUT = process.env.SHOT_DIR || '/home/kore/shots'
const STAMP = '20261226'
const LOG = process.env.LOG_FILE || '/home/kore/g28-b2-console-network.json'
const SCENARIOS = (process.env.SCENARIOS || '').split(',').filter(Boolean).map((s) => {
  const i = s.indexOf('=')
  const name = s.slice(0, i)
  let rest = s.slice(i + 1)
  let click = ''
  const bar = rest.indexOf('|click=')
  if (bar >= 0) { click = rest.slice(bar + 7); rest = rest.slice(0, bar) }
  return [name, rest, click]
})

fs.mkdirSync(OUT, { recursive: true })

function attach(page, rec) {
  let cur = null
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

async function waitReady(page) {
  await page.waitForFunction(() => {
    const v = document.querySelector('#app-view .app-view')
    if (!v || v.children.length === 0) return false
    if (v.querySelector('[aria-busy="true"]')) return false
    return (v.textContent || '').trim().length > 20
  }, null, { timeout: 90000 })
}

async function runContext(browser, label, contextOpts) {
  const ctx = await browser.newContext(contextOpts)
  const page = await ctx.newPage()
  const rec = {}
  const setCur = attach(page, rec)

  setCur('login')
  rec.login = { console: [], pageerror: [], failed: [], httpErrors: [] }
  const loginResp = await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  rec.login.httpStatus = loginResp ? loginResp.status() : null
  await page.waitForSelector('#kore-username', { timeout: 60000 })
  await page.fill('#kore-username', 'admin')
  await page.fill('#kore-password', PW)
  await page.click('button[type=submit]')
  await page.waitForSelector('#app-view', { timeout: 90000 })
  await page.waitForTimeout(800)
  rec.login.authed = await page.evaluate(() => !!document.querySelector('#app-view .app-view'))

  for (const [name, route, click] of SCENARIOS) {
    rec[name] = { console: [], pageerror: [], failed: [], httpErrors: [] }
    setCur(name)
    await page.goto(BASE + '/' + route, { waitUntil: 'domcontentloaded' })
    await waitReady(page)
    for (const step of click ? click.split('>') : []) {
      const tab = page.getByRole('tab', { name: step, exact: true })
      if (await tab.count()) await tab.click()
      else await page.getByRole('button', { name: step, exact: true }).click()
      await page.waitForTimeout(700)
    }
    await page.waitForTimeout(1400)
    rec[name].route = route
    rec[name].click = click
    rec[name].hash = await page.evaluate(() => location.hash)
    rec[name].viewport = await page.evaluate(() => ({
      width: innerWidth, height: innerHeight,
      docHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: innerWidth,
      textLen: (document.querySelector('#app-view .app-view')?.textContent || '').trim().length,
    }))
    rec[name].title = await page.title()
    await page.screenshot({
      path: path.join(OUT, `${name}-${label}-${STAMP}.png`),
      fullPage: label === 'desktop',
    })
    setCur(null)
  }
  await ctx.close()
  return rec
}

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const out = { base: BASE, time: new Date().toISOString(), scenarios: SCENARIOS, desktop: null, mobile: null }
try {
  out.desktop = await runContext(browser, 'desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  out.mobile = await runContext(browser, 'mobile', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
} finally {
  await browser.close()
  fs.writeFileSync(LOG, JSON.stringify(out, null, 2))
}
console.log('G28_B2_PLAYWRIGHT_OK', SCENARIOS.map((s) => s[0]).join(','))
