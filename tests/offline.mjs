import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 430, height: 932 } })
  page.setDefaultTimeout(12000)
  const url = process.env.TEST_URL || 'http://127.0.0.1:4173/'
  await page.goto(url)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  for (const offline of [false, true]) {
    if (offline) {
      await page.context().setOffline(true)
      await page.reload()
    }
    await page.click('#match')
    await page.evaluate(() => document.getElementById('pick').click())
    await page.setInputFiles('#files', 'public/coast.jpg')
    await page.waitForFunction(() => document.querySelector('#score').textContent === '100')
    const entries = await page.evaluate(async () => {
      const cache = await caches.open((await caches.keys())[0])
      return (await cache.keys()).map((req) => req.url)
    })
    assert.ok(entries.some((u) => u.endsWith('/vision/pose.task')))
    assert.ok(entries.every((u) => u.startsWith(url)))
    console.log(offline ? '✓ Offline reload and inference' : '✓ Online load and caching')
  }
} finally {
  await browser.close()
}
