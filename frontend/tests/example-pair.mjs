// End-to-end check of the private workspace: register, run a Davis dataset sample with the
// docking route, then confirm it was saved to the signed-in notebook.
import {chromium} from '@playwright/test'
import {writeFileSync} from 'node:fs'

const BASE = process.env.BINDSIGHT_TEST_URL || 'http://127.0.0.1:5175'
const OUT = process.env.OUT || 'tests/evidence'
const out = {}
const browser = await chromium.launch()
const page = await (await browser.newContext({viewport: {width: 1440, height: 1000}})).newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))

await page.goto(BASE + '/', {waitUntil: 'networkidle'})
await page.locator('#account-mode').click()
const email = `flow${Date.now()}@bindsight.test`
await page.locator('#login-email').fill(email)
await page.locator('#login-password').fill('a-long-test-password-123')
await page.locator('#login-submit').click()
await page.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 20000})
out.landedOn = new URL(page.url()).pathname

await page.goto(BASE + '/project', {waitUntil: 'networkidle'})
await page.waitForTimeout(1200)
out.stillOnProject = new URL(page.url()).pathname
await page.locator('[data-dataset="davis"]').click()
await page.waitForFunction(() => !document.getElementById('load-sample')?.disabled, {timeout: 20000})
await page.locator('#load-sample').click()
await page.waitForTimeout(600)
out.smilesLoaded = (await page.locator('#smiles').inputValue()).slice(0, 36)
out.sequenceLength = (await page.locator('#sequence').inputValue()).length
await page.locator('#predict').click()
await page.waitForFunction(() => {
  const score = document.getElementById('score')
  return score && /\d/.test(score.textContent)
}, {timeout: 240000})
out.score = (await page.locator('#score').innerText()).trim()
out.band = await page.locator('.binding-category strong').innerText().catch(() => '')
await page.waitForTimeout(12000)
out.structureStatus = (await page.locator('#job-status').innerText()).trim()
await page.screenshot({path: `${OUT}/project-result.png`})

await page.goto(BASE + '/account', {waitUntil: 'networkidle'})
await page.waitForTimeout(2500)
out.notebookStatus = (await page.locator('#history-status').innerText()).trim()
out.notebookEntries = await page.locator('.history-entry').count()
out.notebookFirstScore = await page.locator('.history-entry .history-score').first().innerText().catch(() => '')
await page.screenshot({path: `${OUT}/account.png`})

out.pageErrors = errors
await browser.close()
const text = JSON.stringify(out, null, 2)
writeFileSync(`${OUT}/signed-in-flow.json`, text)
console.log(text)
