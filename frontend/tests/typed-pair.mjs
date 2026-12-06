// Does the interface answer for a pair typed by hand, rather than only the built-in example?
// Types imatinib against CDK2 - a pair the app has no example for - runs it, asks Assist about
// the result, and checks it reaches the notebook.
import {chromium} from '@playwright/test'
import {writeFileSync} from 'node:fs'

const BASE = process.env.BINDSIGHT_TEST_URL || 'http://127.0.0.1:5175'
const OUT = process.env.OUT || 'tests/evidence'
const IMATINIB = 'Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1'
const CDK2 = 'MENFQKVEKIGEGTYGVVYKARNKLTGEVVALKKIRLDTETEGVPSTAIREISLLKELNHPNIVKLLDVIHTENKLYLVFE' +
  'FLHQDLKKFMDASALTGIPLPLIKSYLFQLLQGLAFCHSHRVLHRDLKPQNLLINTEGAIKLADFGLARAFGVPVRTYTHEVVTLWYRAPEILLGCKYYS' +
  'TAVDIWSLGCIFAEMVTRRALFPGDSEIDQLFRIFRTLGTPDEVVWPGVTSMPDYKPSFPKWARQDFSKVVPPLDEDGRSLLSQMLHYDPNKRISAKAAL' +
  'AHPFFQDVTKPVPHLRL'

const out = {}
const browser = await chromium.launch()
const page = await (await browser.newContext({viewport: {width: 1440, height: 1000}})).newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => {if (m.type() === 'error') errors.push('console: ' + m.text())})

await page.goto(BASE + '/', {waitUntil: 'networkidle'})
await page.locator('#account-mode').click()
await page.locator('#login-email').fill(`typed${Date.now()}@bindsight.test`)
await page.locator('#login-password').fill('a-long-test-password-123')
await page.locator('#login-submit').click()
await page.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 20000})

await page.goto(BASE + '/project', {waitUntil: 'networkidle'})
await page.waitForTimeout(1000)
await page.locator('[data-dataset="kiba"]').click()
await page.locator('#smiles').fill(IMATINIB)
await page.locator('#sequence').fill(CDK2)
await page.locator('#predict').click()
await page.waitForFunction(() => /\d/.test(document.getElementById('score')?.textContent || ''),
  {timeout: 240000})
out.typedPairScore = (await page.locator('#score').innerText()).trim()
out.typedPairBand = await page.locator('.binding-category strong').innerText().catch(() => '')
out.datasetEchoed = await page.locator('#score-details').innerText().catch(() => '')
out.datasetEchoed = out.datasetEchoed.split('\n')[0]

// Assist should hold a conversation about this result: an answer, then a follow-up that only
// makes sense if the exchange before it was remembered.
const assist = page.locator("#assist")
const settled = count => page.waitForFunction(
  n => document.querySelectorAll("#thread .bubble.model:not(.thinking):not(.failed)").length >= n,
  count, {timeout: 120000}).catch(() => {})
if (await assist.count()) {
  const replies = page.locator("#thread .bubble.model")
  await page.locator("#question").fill("Is this a strong result, and how much should I trust it?")
  await assist.click()
  await settled(1)
  out.assistAnswer = (await replies.first().innerText().catch(() => "")).slice(0, 260)

  await page.locator("#question").fill("Why does that matter for a beginner like me?")
  await assist.click()
  await settled(2)
  out.assistFollowUp = (await replies.last().innerText().catch(() => "")).slice(0, 260)
  out.assistBubbles = await page.locator("#thread .bubble").count()
  out.assistStartersHidden = await page.locator("#starters").isHidden()
}
out.structureStatus = (await page.locator('#job-status').innerText()).trim()
await page.screenshot({path: `${OUT}/typed-pair.png`, fullPage: false})

// A second, different pair must give a different answer, not a cached one.
await page.locator('[data-dataset="davis"]').click()
await page.locator('#smiles').fill('Cn1cnc2c1c(=O)n(C)c(=O)n2C')   // caffeine
await page.locator('#predict').click()
await page.waitForFunction(previous => {
  const now = document.getElementById('score')?.textContent || ''
  return /\d/.test(now) && now.trim() !== previous
}, out.typedPairScore, {timeout: 240000})
out.secondPairScore = (await page.locator('#score').innerText()).trim()
out.threadClearedOnNewPair = await page.locator("#thread .bubble").count()

await page.goto(BASE + '/account', {waitUntil: 'networkidle'})
await page.waitForTimeout(2500)
out.notebookEntries = await page.locator('.history-entry').count()
out.notebookScores = await page.locator('.history-entry .history-score').allInnerTexts()
out.notebookDatasets = await page.locator('.history-entry h3').allInnerTexts()

out.pageErrors = errors
await browser.close()
const text = JSON.stringify(out, null, 2)
writeFileSync(`${OUT}/arbitrary-input.json`, text)
console.log(text)
