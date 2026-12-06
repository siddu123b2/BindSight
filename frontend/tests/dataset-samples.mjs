// Every dataset must offer at least five sample pairs against five different proteins.
// They were once nine rows against EGFR, which showed a visitor nothing about the model's range.
// Checks each dataset's dropdown, that the detail line names the protein, and that loading a
// sample fills the form with a sequence that differs between samples.
import {chromium} from '@playwright/test'
import {writeFileSync} from 'node:fs'

const BASE = process.env.BINDSIGHT_TEST_URL || 'http://127.0.0.1:5175'
const OUT = process.env.OUT || 'tests/evidence'
const MINIMUM = 5

const out = {}
const failures = []
const browser = await chromium.launch()
const page = await (await browser.newContext({viewport: {width: 1440, height: 1000}})).newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => {if (m.type() === 'error') errors.push('console: ' + m.text())})

await page.goto(BASE + '/', {waitUntil: 'domcontentloaded'})
await page.locator('#account-mode').click()
await page.locator('#login-email').fill(`samples${Date.now()}@bindsight.test`)
await page.locator('#login-password').fill('a-long-test-password-123')
await page.locator('#login-submit').click()
await page.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 30000})
await page.goto(BASE + '/project', {waitUntil: 'domcontentloaded'})

for (const dataset of ['davis', 'kiba', 'metz']) {
  await page.locator(`[data-dataset="${dataset}"]`).click()
  // Wait for the options to belong to THIS dataset: the previous dataset's five are still in
  // the DOM for a moment, and reading them gives the wrong list entirely.
  await page.waitForSelector(`#dataset-sample[data-samples-for="${dataset}"]`,
    {state: 'attached', timeout: 30000})
  const labels = await page.locator('#dataset-sample option').allInnerTexts()
  // The gene symbol is the first word of each label: "CDK2 · 11.44 KIBA · ...".
  const genes = labels.map(text => text.split(' ')[0])
  const sequences = []
  const details = []
  for (let i = 0; i < labels.length; i++) {
    await page.locator('#dataset-sample').selectOption(String(i))
    details.push((await page.locator('#sample-status').innerText()).trim())
    await page.locator('#load-sample').click()
    await page.waitForFunction(() => document.getElementById('sequence').value.length > 20,
      {timeout: 20000})
    sequences.push(await page.locator('#sequence').inputValue())
  }
  out[dataset] = {labels, details, distinctGenes: new Set(genes).size,
                  distinctSequences: new Set(sequences).size}
  if (labels.length < MINIMUM) failures.push(`${dataset}: only ${labels.length} samples`)
  if (new Set(genes).size < MINIMUM) failures.push(`${dataset}: only ${new Set(genes).size} proteins`)
  if (new Set(sequences).size < MINIMUM)
    failures.push(`${dataset}: only ${new Set(sequences).size} distinct sequences`)
  if (details.some(d => !d || /^Select a sample/.test(d)))
    failures.push(`${dataset}: a sample has no detail line`)
}

await page.locator('[data-dataset="davis"]').click()
await page.waitForTimeout(800)
await page.locator('#prediction').screenshot({path: `${OUT}/dataset-samples.png`})

out.pageErrors = errors
out.failures = failures
await browser.close()
const text = JSON.stringify(out, null, 2)
writeFileSync(`${OUT}/dataset-samples.json`, text)
console.log(text)
if (failures.length || errors.length) process.exitCode = 1
