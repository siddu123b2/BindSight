// Sweep of the behaviour the earlier verify scripts covered, re-checked against the private
// routes: menu, Escape, the retired /source bookmark, logout, draft restoration, the viewer,
// the PDF export, reduced motion and a WebGL failure.
import {chromium} from '@playwright/test'
import {writeFileSync, existsSync, statSync, mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const BASE = process.env.BINDSIGHT_TEST_URL || 'http://127.0.0.1:5175'
const OUT = process.env.OUT || 'tests/evidence'
const out = {}
const browser = await chromium.launch()

async function signedIn(options = {}) {
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}, ...options})
  const page = await context.newPage()
  await page.goto(BASE + '/', {waitUntil: 'networkidle'})
  await page.locator('#account-mode').click()
  await page.locator('#login-email').fill(`reg${Date.now()}${Math.random().toString(36).slice(2, 6)}@bindsight.test`)
  await page.locator('#login-password').fill('a-long-test-password-123')
  await page.locator('#login-submit').click()
  await page.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 20000})
  return {context, page}
}

const {context, page} = await signedIn()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => {if (m.type() === 'error') errors.push('console: ' + m.text())})

// Menu opens, traps focus, closes on Escape and returns focus to the toggle.
await page.locator('#menu-toggle').click()
await page.waitForTimeout(800)
out.menuOpen = await page.locator('#menu').isVisible()
out.menuFocus = await page.evaluate(() => document.activeElement?.textContent?.trim())
await page.keyboard.press('Escape')
await page.waitForTimeout(700)
out.menuClosed = !(await page.locator('#menu').isVisible())
out.focusReturned = await page.evaluate(() => document.activeElement?.id)

// Every route reachable while signed in, in both directions.
const visited = []
for (const path of ['/project', '/about', '/account', '/', '/about', '/project', '/']) {
  await page.goto(BASE + path, {waitUntil: 'networkidle'})
  await page.waitForTimeout(900)
  visited.push(`${path} -> ${new URL(page.url()).pathname} (${(await page.title()).split(' ·')[0]})`)
}
out.routes = visited

// The retired /source bookmark still lands on the Sources section.
await page.goto(BASE + '/source', {waitUntil: 'networkidle'})
await page.waitForTimeout(1200)
out.sourceBookmark = new URL(page.url()).pathname + new URL(page.url()).hash
out.sourcesVisible = await page.locator('#sources h2').isVisible().catch(() => false)

// A draft typed on Project survives a trip to another route, and a browser reload.
await page.goto(BASE + '/project', {waitUntil: 'networkidle'})
await page.waitForTimeout(800)
await page.locator('#smiles').fill('CCOc1ccccc1')
await page.locator('header nav a[href="/about"]').click()       // in-app navigation
await page.waitForTimeout(1600)
await page.locator('header nav a[href="/project"]').click()
await page.waitForTimeout(1600)
out.draftAfterNavigation = await page.locator('#smiles').inputValue()
await page.locator('#smiles').fill('CC(C)Cc1ccccc1')
await page.waitForTimeout(300)
await page.reload({waitUntil: 'networkidle'})                   // a stray refresh
await page.waitForTimeout(1600)
out.draftAfterReload = await page.locator('#smiles').inputValue()

// Logging out lives on the account page now: the login screen has no session controls, and
// a signed-in visitor who asks for it is handed to /account instead.
await page.goto(BASE + '/login', {waitUntil: 'networkidle'})
await page.waitForTimeout(1200)
out.loginWhileSignedInGoesTo = new URL(page.url()).pathname
out.accountEmailShown = (await page.locator('#account-email').innerText().catch(() => '')).trim()
await page.locator('#logout').click()
await page.waitForTimeout(1500)
out.afterLogoutFormVisible = await page.locator('#login-form').isVisible()
await page.goto(BASE + '/project', {waitUntil: 'networkidle'})
await page.waitForTimeout(1000)
out.afterLogoutProjectGoesTo = new URL(page.url()).pathname
await context.close()

// Reduced motion must still render and navigate.
{
  const {context: c, page: p} = await signedIn({reducedMotion: 'reduce'})
  await p.goto(BASE + '/', {waitUntil: 'networkidle'})
  await p.waitForTimeout(1200)
  out.reducedMotionHeadline = await p.locator('.fluid-headline').first().isVisible()
  await p.goto(BASE + '/about', {waitUntil: 'networkidle'})
  await p.waitForTimeout(1000)
  out.reducedMotionAbout = await p.locator('.guide-chapters h2').count()
  await c.close()
}

// With WebGL refused the page must still work and say so.
{
  const c = await browser.newContext({viewport: {width: 1280, height: 800}})
  await c.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = function () { return null }
  })
  const p = await c.newPage()
  await p.goto(BASE + '/', {waitUntil: 'networkidle'})
  await p.locator('#account-mode').click()
  await p.locator('#login-email').fill(`gl${Date.now()}@bindsight.test`)
  await p.locator('#login-password').fill('a-long-test-password-123')
  await p.locator('#login-submit').click()
  await p.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 20000}).catch(() => {})
  await p.waitForTimeout(1200)
  out.noWebglRoute = new URL(p.url()).pathname
  out.noWebglHeadline = await p.locator('.fluid-headline').first().isVisible().catch(() => false)
  out.noWebglFallbackFlag = await p.locator('#background[data-fallback=true]').count()
  await p.screenshot({path: `${OUT}/no-webgl.png`})
  await c.close()
}

// The viewer and the PDF export, on the first Davis dataset sample.
{
  const downloads = mkdtempSync(join(tmpdir(), 'bindsight-'))
  const c = await browser.newContext({viewport: {width: 1440, height: 1000}, acceptDownloads: true})
  const p = await c.newPage()
  await p.goto(BASE + '/', {waitUntil: 'networkidle'})
  await p.locator('#account-mode').click()
  await p.locator('#login-email').fill(`pdf${Date.now()}@bindsight.test`)
  await p.locator('#login-password').fill('a-long-test-password-123')
  await p.locator('#login-submit').click()
  await p.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 20000})
  await p.goto(BASE + '/project', {waitUntil: 'networkidle'})
  await p.waitForTimeout(900)
  await p.waitForFunction(() => !document.getElementById('load-sample')?.disabled, {timeout: 20000})
  await p.locator('#load-sample').click()
  await p.locator('#predict').click()
  await p.waitForFunction(() => /\d/.test(document.getElementById('score')?.textContent || ''),
    {timeout: 240000})
  await p.waitForFunction(() => /available|unavailable/i.test(document.getElementById('job-status')?.textContent || ''),
    {timeout: 600000})
  await p.waitForTimeout(2000)
  out.viewerStatus = (await p.locator('#job-status').innerText()).trim()
  out.viewerCanvas = await p.locator('.viewer-canvas canvas').count()
  out.contactButtons = await p.locator('.contact-list button').count()
  if (out.contactButtons) {
    await p.locator('.contact-list button').first().click()
    await p.waitForTimeout(700)
    out.contactSelected = (await p.locator('#legend, .legend').first().innerText().catch(() => '')).slice(0, 110)
  }
  const report = p.locator('#report, #download-report, button:has-text("PDF")').first()
  if (await report.count()) {
    const wait = p.waitForEvent('download', {timeout: 90000}).catch(() => null)
    await report.click()
    const download = await wait
    if (download) {
      const path = join(downloads, download.suggestedFilename())
      await download.saveAs(path)
      out.pdf = existsSync(path) ? `${download.suggestedFilename()} (${Math.round(statSync(path).size / 1024)} kB)` : 'not saved'
    } else out.pdf = 'no download event'
  } else out.pdf = 'no report button found'
  await p.screenshot({path: `${OUT}/viewer.png`})
  await c.close()
}

out.pageErrors = errors
await browser.close()
const text = JSON.stringify(out, null, 2)
writeFileSync(`${OUT}/regression.json`, text)
console.log(text)
