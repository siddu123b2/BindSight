// Does Assist hold a conversation, rather than answering one question at a time?
// Runs a dataset sample, then asks three questions in a row: one that needs both general
// knowledge and this pose's own contacts, one that only makes sense as a follow-up, and one
// about trust. Sends with Enter, and photographs the thread.
import {chromium} from '@playwright/test'

const BASE = process.env.BINDSIGHT_TEST_URL || 'http://127.0.0.1:5175'
const OUT = process.env.OUT || 'tests/evidence'
const QUESTIONS = [
  'What is EGFR, and what do the contacts in this pose tell me?',
  'Explain that last part more simply, I am a beginner.',
  'Should I trust this more than a lab measurement?',
]

const browser = await chromium.launch({args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']})
const page = await (await browser.newContext({viewport: {width: 1440, height: 1100}})).newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => {if (m.type() === 'error') errors.push('console: ' + m.text())})

await page.goto(BASE + '/', {waitUntil: 'domcontentloaded'})
await page.locator('#account-mode').click()
await page.locator('#login-email').fill(`chat${Date.now()}@bindsight.test`)
await page.locator('#login-password').fill('a-long-test-password-123')
await page.locator('#login-submit').click()
await page.waitForURL(url => new URL(url).pathname !== '/login', {timeout: 30000})

await page.goto(BASE + '/project', {waitUntil: 'domcontentloaded'})
await page.locator('#load-sample').click({timeout: 60000})
await page.waitForFunction(() => document.getElementById('smiles').value.length > 5, {timeout: 60000})
await page.locator('#predict').click()
await page.waitForFunction(() => /\d/.test(document.getElementById('score')?.textContent || ''),
  {timeout: 300000})
await page.waitForTimeout(8000)   // let the pose and its contacts arrive

const transcript = []
for (const [i, question] of QUESTIONS.entries()) {
  await page.locator('#question').fill(question)
  await page.locator('#question').press('Enter')      // Enter must send
  await page.waitForFunction(n =>
    document.querySelectorAll('#thread .bubble.model:not(.thinking):not(.failed)').length >= n,
    i + 1, {timeout: 150000}).catch(() => {})
  transcript.push({question, answer: (await page.locator('#thread .bubble.model').last()
    .innerText().catch(() => '(no reply)'))})
}

await page.locator('.assist').scrollIntoViewIfNeeded()
await page.waitForTimeout(600)
await page.locator('.assist').screenshot({path: `${OUT}/assist-chat.png`})
console.log(JSON.stringify({
  score: (await page.locator('#score').innerText()).trim(),
  pose: (await page.locator('#job-status').innerText()).trim(),
  bubbles: await page.locator('#thread .bubble').count(),
  resetVisible: await page.locator('#chat-reset').isVisible(),
  transcript, errors,
}, null, 2))
await browser.close()
