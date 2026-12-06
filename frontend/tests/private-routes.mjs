import {chromium} from '@playwright/test'
import {writeFileSync} from 'node:fs'

const BASE = process.env.BINDSIGHT_TEST_URL || 'http://127.0.0.1:5175'
const OUT = process.env.OUT || 'tests/evidence'
const results = {}
const browser = await chromium.launch()
const context = await browser.newContext({viewport: {width: 1440, height: 950}})
const page = await context.newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => {if (m.type() === 'error') errors.push('console: ' + m.text())})

// 1. Every route must bounce a signed-out visitor to the login screen.
const gated = {}
for (const path of ['/', '/project', '/about', '/account', '/notebook', '/notepad']) {
  await page.goto(BASE + path, {waitUntil: 'networkidle'})
  await page.waitForTimeout(600)
  gated[path] = new URL(page.url()).pathname
}
results.redirectsWhenSignedOut = gated
results.loginFormVisible = await page.locator('#login-form').isVisible()
results.guestLinkIsLink = await page.locator('a.guest-link').count()

// 2. Register a fresh account and confirm it lands on Home.
const email = `check${Date.now()}@bindsight.test`
await page.locator('#account-mode').click()
await page.locator('#login-email').fill(email)
await page.locator('#login-password').fill('a-long-test-password-123')
await page.locator('#login-submit').click()
// Registration, the session check and the route transition together take a couple of seconds.
await page.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 20000}).catch(() => {})
await page.waitForTimeout(1200)
results.afterRegister = new URL(page.url()).pathname
results.signedInBodyClass = await page.evaluate(() => document.body.classList.contains('signed-in'))
results.homeHeadline = (await page.locator('.fluid-headline').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim()

// 3. Home scene: a WebGL canvas with real colour, reacting to the cursor.
await page.waitForTimeout(1500)
const canvas = page.locator('#background canvas')
results.canvasPresent = await canvas.count()
const sample = async () => (await canvas.screenshot()).toString('base64')
const before = await sample()
await page.mouse.move(300, 300); await page.waitForTimeout(400)
await page.mouse.move(1200, 700); await page.waitForTimeout(900)
const after = await sample()
results.sceneRespondsToCursor = before !== after
// The hero now carries nothing but the copy: no caption block, no element key, no ribbons.
results.heroExtras = await page.locator('.compound-caption, .atom-legend').count()
if (OUT) await page.screenshot({path: OUT + '/home.png'})

// Count distinct colours in the rendered scene, to prove it is not a single flat tone.
results.distinctSceneColours = await page.evaluate(() => {
  const c = document.querySelector('#background canvas')
  const copy = document.createElement('canvas'); copy.width = 320; copy.height = 200
  copy.getContext('2d').drawImage(c, 0, 0, 320, 200)
  const d = copy.getContext('2d').getImageData(0, 0, 320, 200).data, seen = new Set()
  for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`)
  return seen.size
})

// 4. Navigation wording and the renamed notebook route.
results.menuLinks = await page.evaluate(async () => {
  document.querySelector('#menu-toggle').click()
  await new Promise(r => setTimeout(r, 700))
  return [...document.querySelectorAll('#menu nav a')].map(a => a.textContent.trim() + ' → ' + a.getAttribute('href'))
})
await page.keyboard.press('Escape'); await page.waitForTimeout(500)
await page.goto(BASE + '/notepad', {waitUntil: 'networkidle'}); await page.waitForTimeout(900)
results.oldNotepadUrlGoesTo = new URL(page.url()).pathname
results.notebookHeading = await page.locator('.history-toolbar h2').innerText().catch(() => '')
results.notebookTitle = await page.title()
// The account page carries the session: the address signed in, and the only way out.
results.accountEmail = (await page.locator('#account-email').innerText().catch(() => '')).trim()
results.accountLogoutButtons = await page.locator('#logout').count()

// 5. About: point-wise content with live figures from the backend.
await page.goto(BASE + '/about', {waitUntil: 'networkidle'}); await page.waitForTimeout(1800)
results.aboutSections = await page.locator('.guide-chapters h2').allTextContents()
await page.waitForFunction(() => document.querySelectorAll('#model-table tbody tr').length === 3)
results.modelTableRows = await page.locator('#model-table tbody tr').count()
results.modelTableSample = await page.locator('#model-table tbody tr').first().innerText()
// The comparison chart is drawn from /api/models, not typed into the page, so a backend that
// stops reporting its baseline or published reference figures has to show up as a failure here.
await page.waitForFunction(() => document.querySelectorAll('.bw-cmprow').length === 3,
  null, {timeout: 15000})
results.comparisonRows = await page.locator('.bw-cmprow').count()
results.comparisonBars = await page.locator('.bw-cmprow').first().locator('.bw-cmpbar').count()
results.comparisonSample = (await page.locator('.bw-cmprow').first().innerText())
  .split(String.fromCharCode(10)).join(' | ')
results.checkpointDrops = await page.locator('.bw-cut').allInnerTexts()
await page.getByRole('link', {name:'Choosing a dataset', exact:true}).click()
if (new URL(page.url()).hash !== '#datasets') throw Error('Dataset section link failed')
await page.locator('#metrics summary').focus()
await page.keyboard.press('Enter')
if (!await page.locator('#metrics details').evaluate(d => d.open)) throw Error('Accuracy explanation did not open')
await page.evaluate(() => scrollTo(0,0))
if (OUT) {
  await page.screenshot({path: OUT + '/about-top.png'})
  await page.locator('#datasets').scrollIntoViewIfNeeded(); await page.waitForTimeout(700)
  await page.screenshot({path: OUT + '/about-datasets.png'})
  await page.locator('#metrics').scrollIntoViewIfNeeded(); await page.waitForTimeout(700)
  await page.screenshot({path: OUT + '/about-metrics.png'})
}

// 6. Mobile layout of the new home.
const phone = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true})
const small = await phone.newPage()
await small.goto(BASE + '/', {waitUntil: 'networkidle'}); await small.waitForTimeout(1500)
results.mobileLandsOn = new URL(small.url()).pathname
results.mobileOverflow = await small.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
if (OUT) await small.screenshot({path: OUT + '/mobile-login.png'})
await phone.close()

results.pageErrors = errors
await browser.close()
const text = JSON.stringify(results, null, 2)
if (OUT) writeFileSync(OUT + '/results.json', text)
console.log(text)
