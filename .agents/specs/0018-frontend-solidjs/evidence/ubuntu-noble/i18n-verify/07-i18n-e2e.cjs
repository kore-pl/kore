// i18n 懒加载验证：a) 首次中文登录页 b) 切 en-US c) 存 en-US 后整页重载启动即英文 d) 切回中文
// 用法: node i18n-e2e.cjs <baseURL> <adminPwFile> <outDir>
const { chromium } = require('/tmp/pw/node_modules/playwright')
const fs = require('fs')
const path = require('path')

const BASE = process.argv[2] || 'http://127.0.0.1:18893/'
const PW_FILE = process.argv[3] || '/tmp/kore-i18nv/admin.pw'
const OUT = process.argv[4] || '/tmp/kore-i18nv/shots'
fs.mkdirSync(OUT, { recursive: true })
const PW = fs.readFileSync(PW_FILE, 'utf8').trim()

const KEY_RE = /^[a-z][a-zA-Z0-9-]*(\.[a-zA-Z0-9_-]+)+$/
const ZH_NAV = ['概览', '网站', '数据库', '文件管理', '软件商店', '监控', '计划任务', '安全', '终端', '设置']
const EN_NAV = ['Overview', 'Websites', 'Databases', 'Files', 'App Store', 'Monitoring', 'Scheduled Tasks', 'Security', 'Terminal', 'Settings']

const result = { base: BASE, out: OUT, steps: {}, consoleErrors: [], pageErrors: [], failedRequests: [], bareKeys: [], assertions: [] }

function assert(name, cond, detail) {
  result.assertions.push({ name, pass: !!cond, detail })
  if (!cond) console.log('ASSERT_FAIL ' + name + ' :: ' + JSON.stringify(detail))
}

async function navLabels(page) {
  return page.$$eval('nav.app-nav .app-nav-label', els => els.map(e => e.textContent.trim()))
}

async function shoot(page, name) {
  const file = path.join(OUT, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

async function visibleTexts(page) {
  return page.$$eval('nav.app-nav, .app-topbar-title, .app-hub-tabs, .app-section-tabs',
    els => els.map(e => e.innerText.trim()).join('\n').split('\n').map(s => s.trim()).filter(Boolean))
}

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error') result.consoleErrors.push(m.text()) })
  page.on('pageerror', e => result.pageErrors.push(String(e)))
  page.on('requestfailed', r => result.failedRequests.push(r.url() + ' :: ' + (r.failure() && r.failure().errorText)))

  // ---------- a) 首次中文登录页 ----------
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.login-card', { timeout: 20000 })
  const loginSub = (await page.textContent('.login-sub')) || ''
  const loginPlaceholders = await page.$$eval('.login-card input', els => els.map(e => e.getAttribute('placeholder')))
  const loginBtnText = (await page.textContent('.login-card button[type=submit]')) || ''
  result.steps.a = {
    htmlLang: await page.evaluate(() => document.documentElement.lang),
    storedLocale: await page.evaluate(() => localStorage.getItem('kore_locale')),
    loginSub, loginPlaceholders, loginBtnText,
    hasChinese: /管理员登录|账号|口令|登录/.test(loginSub + loginBtnText + loginPlaceholders.join('')),
  }
  assert('a.登录页中文', result.steps.a.hasChinese, result.steps.a)
  await shoot(page, 'a-login-zh-desktop.png')

  // 登录
  await page.fill('#kore-password', PW)
  await page.click('.login-card button[type=submit]')
  await page.waitForSelector('nav.app-nav', { timeout: 30000 })
  await page.waitForFunction(() => document.querySelectorAll('nav.app-nav .app-nav-label').length > 0, null, { timeout: 30000 })
  const zhNav = await navLabels(page)
  result.steps.a.navAfterLogin = zhNav
  result.steps.a.topbarTitle = (await page.textContent('.app-topbar-title')) || ''
  result.steps.a.localeBtnText = (await page.textContent('.app-locale-btn .app-locale-text')) || ''
  assert('a.登录后中文导航', ZH_NAV.every(x => zhNav.includes(x)), zhNav)

  // ---------- b) 点顶栏语言切换 → en-US ----------
  await page.click('.app-locale-btn')
  await page.waitForFunction(() => {
    const ls = [...document.querySelectorAll('nav.app-nav .app-nav-label')].map(e => e.textContent.trim())
    return ls.includes('Overview') && !ls.includes('概览')
  }, null, { timeout: 20000 })
  const enNav = await navLabels(page)
  const enTexts = await visibleTexts(page)
  const enBare = enTexts.filter(s => KEY_RE.test(s))
  result.bareKeys.push(...enBare.map(k => 'b:' + k))
  result.steps.b = {
    nav: enNav,
    topbarTitle: (await page.textContent('.app-topbar-title')) || '',
    htmlLang: await page.evaluate(() => document.documentElement.lang),
    storedLocale: await page.evaluate(() => localStorage.getItem('kore_locale')),
    bareKeys: enBare,
    enChunkLoaded: await page.evaluate(() => performance.getEntriesByType('resource').some(e => /\/index3\.js$/.test(e.name))),
    screenshot: await shoot(page, 'en-desktop.png'),
  }
  assert('b.导航变英文', EN_NAV.every(x => enNav.includes(x)), enNav)
  assert('b.无裸键名', enBare.length === 0, enBare)
  assert('b.html lang=en-US', result.steps.b.htmlLang === 'en-US', result.steps.b.htmlLang)
  assert('b.en-US chunk 已加载', result.steps.b.enChunkLoaded, null)

  // ---------- c) 存 en-US → 整页重载，启动即英文（boot 路径） ----------
  await page.evaluate(() => localStorage.setItem('kore_locale', 'en-US'))
  await page.addInitScript(() => {
    window.__bootProbe = { firstNav: null, langAtStart: null, navSnapshots: [] }
    const grab = () => {
      const nav = document.querySelector('nav.app-nav')
      if (!nav) return
      const labels = [...nav.querySelectorAll('.app-nav-label')].map(e => e.textContent.trim())
      if (!labels.length) return
      if (!window.__bootProbe.firstNav) window.__bootProbe.firstNav = { labels, t: performance.now() }
      const last = window.__bootProbe.navSnapshots[window.__bootProbe.navSnapshots.length - 1]
      if (!last || last.labels.join('|') !== labels.join('|')) {
        window.__bootProbe.navSnapshots.push({ labels, t: performance.now() })
      }
    }
    document.addEventListener('DOMContentLoaded', () => {
      window.__bootProbe.langAtStart = document.documentElement.lang
      new MutationObserver(grab).observe(document.documentElement, { childList: true, subtree: true })
      grab()
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('nav.app-nav', { timeout: 30000 })
  await page.waitForFunction(() => document.querySelectorAll('nav.app-nav .app-nav-label').length > 0, null, { timeout: 30000 })
  const boot = await page.evaluate(() => window.__bootProbe)
  const bootResources = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => /\/index\d*\.js$/.test(e.name)).map(e => e.name.split('/').pop()))
  result.steps.c = {
    firstNav: boot.firstNav,
    langAtStart: boot.langAtStart,
    navSnapshots: boot.navSnapshots,
    enChunkEntries: bootResources.filter(n => n === 'index3.js'),
    navNow: await navLabels(page),
    screenshot: await (async () => { await page.waitForTimeout(900); return shoot(page, 'en-boot-desktop.png') })(),
  }
  const first = (boot.firstNav && boot.firstNav.labels) || []
  assert('c.首帧导航即英文（无中文闪烁）', first.includes('Overview') && !first.some(x => ZH_NAV.includes(x)), first)
  assert('c.启动时 html lang=en-US', boot.langAtStart === 'en-US', boot.langAtStart)
  assert('c.重载时先取 en-US chunk', bootResources.includes('index3.js'), bootResources.slice(0, 6))
  assert('c.导航序列无中文→英文翻转', !boot.navSnapshots.some(s => s.labels.some(x => ZH_NAV.includes(x))), boot.navSnapshots)

  // ---------- d) 切回中文 ----------
  await page.click('.app-locale-btn')
  await page.waitForFunction(() => {
    const ls = [...document.querySelectorAll('nav.app-nav .app-nav-label')].map(e => e.textContent.trim())
    return ls.includes('概览') && !ls.includes('Overview')
  }, null, { timeout: 20000 })
  result.steps.d = {
    nav: await navLabels(page),
    htmlLang: await page.evaluate(() => document.documentElement.lang),
    storedLocale: await page.evaluate(() => localStorage.getItem('kore_locale')),
    screenshot: await shoot(page, 'zh-back-desktop.png'),
  }
  assert('d.切回中文导航', ZH_NAV.every(x => result.steps.d.nav.includes(x)), result.steps.d.nav)
  assert('d.存储回到 zh-CN', result.steps.d.storedLocale === 'zh-CN', result.steps.d.storedLocale)

  result.browserVersion = browser.version()
  result.summary = {
    assertions: result.assertions.length,
    passed: result.assertions.filter(a => a.pass).length,
    failed: result.assertions.filter(a => !a.pass).map(a => a.name),
    pageErrors: result.pageErrors.length,
    failedRequests: result.failedRequests.length,
    consoleErrors: result.consoleErrors.length,
  }
  fs.writeFileSync(path.join(OUT, '..', 'e2e-result.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result.summary, null, 2))
  if (result.summary.failed.length) process.exitCode = 1
  await browser.close()
})().catch(e => { console.error('E2E_CRASH', e); process.exit(2) })
